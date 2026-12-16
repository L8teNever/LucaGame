//! Identifiziert den Nutzer anhand von Cloudflare Zero Trust (Access).
//!
//! Modi (per Umgebungsvariablen):
//! - `CF_ACCESS_TEAM_DOMAIN` + `CF_ACCESS_AUD` gesetzt: das Access-JWT wird
//!   kryptografisch gegen die Schluessel des Teams geprueft (empfohlen).
//! - sonst: der Header `Cf-Access-Authenticated-User-Email` wird vertraut.
//!   Nur sicher, wenn der Container ausschliesslich ueber den Tunnel erreichbar ist.
//! - `DEV_MODE=true`: lokal ohne Cloudflare, E-Mail aus Cookie `dev_user`
//!   (setzbar ueber /dev/login?email=...) oder `DEV_USER_EMAIL`.

use std::time::{Duration, Instant};

use axum::http::HeaderMap;
use jsonwebtoken::{decode, decode_header, jwk::JwkSet, Algorithm, DecodingKey, Validation};
use serde::Deserialize;
use tokio::sync::RwLock;

const EMAIL_HEADER: &str = "cf-access-authenticated-user-email";
const JWT_HEADER: &str = "cf-access-jwt-assertion";
const JWT_COOKIE: &str = "CF_Authorization";
pub const DEV_COOKIE: &str = "dev_user";
const KEY_TTL: Duration = Duration::from_secs(3600);

enum Mode {
    Jwt { team: String, aud: String },
    Header,
    Dev { default: Option<String> },
}

pub struct Auth {
    mode: Mode,
    http: reqwest::Client,
    keys: RwLock<Option<(Instant, JwkSet)>>,
}

#[derive(Deserialize)]
struct Claims {
    email: String,
}

impl Auth {
    pub fn from_env() -> Self {
        let env = |k: &str| std::env::var(k).ok().filter(|v| !v.trim().is_empty());
        let dev = env("DEV_MODE").map(|v| v == "1" || v.eq_ignore_ascii_case("true")).unwrap_or(false);
        let mode = if dev {
            tracing::warn!("DEV_MODE aktiv: keine Cloudflare-Pruefung, nur lokal benutzen!");
            Mode::Dev { default: env("DEV_USER_EMAIL").map(|e| normalize(&e)) }
        } else if let (Some(team), Some(aud)) = (env("CF_ACCESS_TEAM_DOMAIN"), env("CF_ACCESS_AUD")) {
            let team = team.trim_start_matches("https://").trim_end_matches('/').to_string();
            tracing::info!("Auth: Cloudflare-Access-JWT wird geprueft (Team {team})");
            Mode::Jwt { team, aud }
        } else {
            tracing::warn!(
                "Auth: vertraue Header {EMAIL_HEADER}. Fuer echte Pruefung CF_ACCESS_TEAM_DOMAIN und CF_ACCESS_AUD setzen."
            );
            Mode::Header
        };
        Self { mode, http: reqwest::Client::new(), keys: RwLock::new(None) }
    }

    pub fn is_dev(&self) -> bool {
        matches!(self.mode, Mode::Dev { .. })
    }

    /// Liefert die (kleingeschriebene) E-Mail des Nutzers oder `None`.
    pub async fn identify(&self, headers: &HeaderMap) -> Option<String> {
        match &self.mode {
            Mode::Header => header_str(headers, EMAIL_HEADER).map(normalize),
            Mode::Dev { default } => cookie(headers, DEV_COOKIE)
                .map(normalize)
                .or_else(|| header_str(headers, EMAIL_HEADER).map(normalize))
                .or_else(|| default.clone()),
            Mode::Jwt { team, aud } => {
                let token = header_str(headers, JWT_HEADER).or_else(|| cookie(headers, JWT_COOKIE))?;
                match self.verify(token, team, aud).await {
                    Ok(email) => Some(normalize(&email)),
                    Err(e) => {
                        tracing::warn!("Access-JWT abgelehnt: {e}");
                        None
                    }
                }
            }
        }
    }

    async fn verify(&self, token: &str, team: &str, aud: &str) -> anyhow::Result<String> {
        let kid = decode_header(token)?.kid.ok_or_else(|| anyhow::anyhow!("JWT ohne kid"))?;
        let mut validation = Validation::new(Algorithm::RS256);
        validation.set_audience(&[aud]);
        validation.set_issuer(&[format!("https://{team}")]);

        for refresh in [false, true] {
            let set = self.jwks(team, refresh).await?;
            if let Some(jwk) = set.find(&kid) {
                let key = DecodingKey::from_jwk(jwk)?;
                let data = decode::<Claims>(token, &key, &validation)?;
                return Ok(data.claims.email);
            }
        }
        anyhow::bail!("unbekannter Schluessel {kid}")
    }

    async fn jwks(&self, team: &str, force: bool) -> anyhow::Result<JwkSet> {
        if !force {
            if let Some((at, set)) = self.keys.read().await.as_ref() {
                if at.elapsed() < KEY_TTL {
                    return Ok(set.clone());
                }
            }
        }
        let url = format!("https://{team}/cdn-cgi/access/certs");
        let set: JwkSet = self.http.get(&url).send().await?.error_for_status()?.json().await?;
        *self.keys.write().await = Some((Instant::now(), set.clone()));
        Ok(set)
    }
}

fn normalize(email: &str) -> String {
    email.trim().to_lowercase()
}

fn header_str<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name)?.to_str().ok().filter(|s| !s.trim().is_empty())
}

fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get_all(axum::http::header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|p| p.trim().split_once('='))
        .find(|(k, v)| *k == name && !v.is_empty())
        .map(|(_, v)| v)
}

/// Standard-Anzeigename aus der E-Mail: "luca.mueller@x.de" -> "Luca.mueller".
pub fn default_name(email: &str) -> String {
    let local = email.split('@').next().unwrap_or(email);
    let mut chars = local.chars();
    match chars.next() {
        Some(c) => c.to_uppercase().chain(chars).collect(),
        None => email.to_string(),
    }
}
