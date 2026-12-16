mod auth;
mod db;
mod hub;

use std::{net::SocketAddr, path::PathBuf, sync::Arc, time::Duration};

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Query, State,
    },
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Redirect, Response},
    routing::get,
    Json, Router,
};
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tokio::sync::mpsc;
use tower_http::{services::ServeDir, set_header::SetResponseHeaderLayer, trace::TraceLayer};

use crate::{auth::Auth, db::Db, hub::Hub};

/// So lange darf jemand offline sein (Reload, kurzer Netzausfall), bevor er seine Lobby verlaesst.
const OFFLINE_GRACE: Duration = Duration::from_secs(45);
const RESTART_GRACE: Duration = Duration::from_secs(5 * 60);

#[derive(Clone)]
struct AppState {
    auth: Arc<Auth>,
    hub: Arc<Hub>,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "lucagame=info,tower_http=warn".into()),
        )
        .init();

    let env = |k: &str, d: &str| std::env::var(k).unwrap_or_else(|_| d.to_string());
    let data_dir = PathBuf::from(env("DATA_DIR", "./data"));
    let static_dir = PathBuf::from(env("STATIC_DIR", "./static"));
    let port: u16 = env("PORT", "8080").parse()?;
    let min_players: usize = env("MIN_PLAYERS", "2").parse()?;

    std::fs::create_dir_all(&data_dir)?;
    let db = Arc::new(Db::open(&data_dir.join("lucagame.db"))?);
    // SEED_USERS="Simon=simon@example.com,Luca=luca@example.com" legt Accounts vorab an
    for entry in env("SEED_USERS", "").split(',').map(str::trim).filter(|e| !e.is_empty()) {
        let Some((name, email)) = entry.split_once('=') else {
            tracing::warn!("SEED_USERS: ungültiger Eintrag '{entry}' (erwartet Name=mail)");
            continue;
        };
        let (name, email) = (name.trim(), email.trim().to_lowercase());
        if name.is_empty() || !email.contains('@') {
            tracing::warn!("SEED_USERS: ungültiger Eintrag '{entry}'");
            continue;
        }
        if db.seed_user(&email, name)? {
            tracing::info!("Account angelegt: {name} <{email}>");
        }
    }
    let state = AppState { auth: Arc::new(Auth::from_env()), hub: Arc::new(Hub::new(db, min_players)?) };

    // Nach einem Neustart (z. B. Update) haben alle Spieler etwas Zeit, wieder reinzukommen.
    // Wer dann noch offline ist, verlaesst sein Spiel wie sonst auch.
    {
        let hub = state.hub.clone();
        tokio::spawn(async move {
            tokio::time::sleep(RESTART_GRACE).await;
            for email in hub.lobby_members() {
                hub.offline_timeout(&email);
            }
        });
    }

    // index.html mit Versionsnummer an den Skripten ausliefern: Cloudflare cacht .js/.css,
    // mit ?v=<Startzeit> holt jeder Browser nach einem Update die neuen Dateien.
    let version = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_secs().to_string();
    let index: Arc<str> = std::fs::read_to_string(static_dir.join("index.html"))?
        .replace("__V__", &version)
        .into();
    let index_route = get(move || {
        let index = index.clone();
        async move { axum::response::Html(index.to_string()) }
    });

    let app = Router::new()
        .route("/", index_route.clone())
        .route("/index.html", index_route.clone())
        // Direktlink auf ein laufendes Spiel: /spiel/<id>
        .route("/spiel/{id}", index_route)
        .route("/healthz", get(|| async { "ok" }))
        .route("/api/me", get(api_me))
        .route("/ws", get(ws_handler))
        .route("/dev/login", get(dev_login))
        .fallback_service(ServeDir::new(static_dir))
        // Browser soll nach jedem Update die neuen Dateien holen (sonst bleibt alter Spielcode im Cache).
        .layer(SetResponseHeaderLayer::if_not_present(header::CACHE_CONTROL, HeaderValue::from_static("no-cache")))
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    tracing::info!("LucaGame läuft auf http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).with_graceful_shutdown(shutdown()).await?;
    Ok(())
}

async fn shutdown() {
    let ctrl_c = async { tokio::signal::ctrl_c().await.ok(); };
    #[cfg(unix)]
    let term = async {
        if let Ok(mut s) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = term => {} }
}

fn unauthorized() -> Response {
    (StatusCode::UNAUTHORIZED, "Nicht angemeldet (Cloudflare Access fehlt).").into_response()
}

async fn api_me(State(s): State<AppState>, headers: HeaderMap) -> Response {
    let Some(email) = s.auth.identify(&headers).await else { return unauthorized() };
    if let Err(e) = s.hub.touch_user(&email) {
        tracing::error!("DB-Fehler: {e}");
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    Json(s.hub.me(&email)).into_response()
}

async fn ws_handler(State(s): State<AppState>, headers: HeaderMap, ws: WebSocketUpgrade) -> Response {
    let Some(email) = s.auth.identify(&headers).await else { return unauthorized() };
    if let Err(e) = s.hub.touch_user(&email) {
        tracing::error!("DB-Fehler: {e}");
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    ws.on_upgrade(move |socket| handle_socket(s, email, socket))
}

async fn handle_socket(s: AppState, email: String, socket: WebSocket) {
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();

    // Schreiber: leitet Nachrichten weiter und pingt regelmaessig,
    // damit Cloudflare die Verbindung nicht wegen Leerlauf schliesst.
    let writer = tokio::spawn(async move {
        let mut ping = tokio::time::interval(Duration::from_secs(25));
        loop {
            tokio::select! {
                msg = rx.recv() => match msg {
                    Some(m) => if sink.send(m).await.is_err() { break },
                    None => break,
                },
                _ = ping.tick() => if sink.send(Message::Ping(Vec::new().into())).await.is_err() { break },
            }
        }
    });

    let conn = s.hub.connect(&email, tx);
    tracing::info!("{email} verbunden");

    while let Some(Ok(msg)) = stream.next().await {
        match msg {
            Message::Text(text) => match serde_json::from_str::<hub::ClientMsg>(&text) {
                Ok(m) => s.hub.handle(&email, conn, m),
                Err(e) => s.hub.send_error(&email, conn, format!("Ungültige Nachricht: {e}")),
            },
            Message::Close(_) => break,
            _ => {}
        }
    }

    writer.abort();
    if s.hub.disconnect(&email, conn) {
        tracing::info!("{email} offline");
        let hub = s.hub.clone();
        tokio::spawn(async move {
            tokio::time::sleep(OFFLINE_GRACE).await;
            hub.offline_timeout(&email);
        });
    }
}

#[derive(Deserialize)]
struct DevLogin {
    email: String,
}

/// Nur im DEV_MODE: zum lokalen Testen mit mehreren Nutzern.
async fn dev_login(State(s): State<AppState>, Query(q): Query<DevLogin>) -> Response {
    if !s.auth.is_dev() {
        return StatusCode::NOT_FOUND.into_response();
    }
    let email = q.email.trim().to_lowercase();
    if !email.contains('@') || email.contains([';', ',', ' ']) {
        return (StatusCode::BAD_REQUEST, "Ungültige E-Mail").into_response();
    }
    let cookie = format!("{}={email}; Path=/; SameSite=Lax", auth::DEV_COOKIE);
    ([(header::SET_COOKIE, cookie)], Redirect::to("/")).into_response()
}
