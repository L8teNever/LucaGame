//! Zentrale Spiellogik: wer ist online, Lobbys, Einladungen, Weiterleitung von Spielnachrichten.
//!
//! Alles laeuft unter einem Mutex ohne `await`; Nachrichten gehen ueber
//! ungebundene Kanaele an die WebSocket-Verbindungen.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use axum::extract::ws::Message;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::mpsc::UnboundedSender;

use crate::db::{now, Db, GameRow};

// ---------- Protokoll ----------

#[derive(Deserialize, Debug)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMsg {
    SetName { name: String },
    CreateLobby { name: Option<String> },
    Invite { email: String },
    CancelInvite { email: String },
    AcceptInvite { lobby_id: String },
    DeclineInvite { lobby_id: String },
    LeaveLobby,
    Kick { email: String },
    StartGame,
    EndGame,
    /// Freie Nachricht fuer das spaetere Spiel; geht an alle anderen Mitspieler
    /// oder nur an `to`.
    GameMsg { data: Value, to: Option<String> },
    /// Host sichert den aktuellen Spielstand auf dem Server.
    SaveState { state: Value },
    /// Gesicherten Spielstand anfordern (z. B. nach dem Neuladen der Seite).
    LoadState,
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMsg {
    Hello { me: UserView, min_players: usize },
    Users { users: Vec<UserView> },
    Lobby { lobby: Option<LobbyView> },
    Invites { invites: Vec<InviteView> },
    GameMsg { from: String, data: Value },
    GameState { game_id: Option<String>, state: Option<Value> },
    Info { message: String },
    Error { message: String },
}

#[derive(Serialize, Clone)]
pub struct UserView {
    pub email: String,
    pub name: String,
    pub online: bool,
    /// "idle" | "lobby" | "playing"
    pub status: &'static str,
    pub last_seen: i64,
}

#[derive(Serialize)]
pub struct LobbyView {
    pub id: String,
    pub name: String,
    pub host: String,
    /// "waiting" | "running"
    pub status: &'static str,
    /// Eindeutige ID des laufenden Spiels (steht in der URL)
    pub game_id: Option<String>,
    pub members: Vec<UserView>,
    pub invited: Vec<UserView>,
}

#[derive(Serialize)]
pub struct InviteView {
    pub lobby_id: String,
    pub lobby_name: String,
    pub from_email: String,
    pub from_name: String,
    pub members: usize,
    pub running: bool,
}

// ---------- Zustand ----------

#[derive(PartialEq, Clone, Copy)]
enum Status {
    Waiting,
    Running,
}

struct Lobby {
    id: String,
    name: String,
    host: String,
    members: Vec<String>,
    invited: Vec<String>,
    /// eingeladene Mail -> wer eingeladen hat
    invited_by: HashMap<String, String>,
    status: Status,
    game_id: Option<String>,
    /// Letzter vom Host gesicherter Spielstand
    state: Option<Value>,
}

struct UserRec {
    name: String,
    last_seen: i64,
}

struct Conn {
    id: u64,
    tx: UnboundedSender<Message>,
}

#[derive(Default)]
struct Inner {
    users: HashMap<String, UserRec>,
    conns: HashMap<String, Vec<Conn>>,
    lobbies: HashMap<String, Lobby>,
    user_lobby: HashMap<String, String>,
    next_conn: u64,
}

/// Höchstens 8 Spieler (Simon-Karte hat bis zu 8 Basen, Klassisch nutzt nur die ersten 4).
pub const MAX_PLAYERS: usize = 8;
/// Groesster Spielstand, den der Server sichert
const MAX_STATE_BYTES: usize = 512 * 1024;

pub struct Hub {
    inner: Mutex<Inner>,
    db: Arc<Db>,
    min_players: usize,
}

impl Hub {
    pub fn new(db: Arc<Db>, min_players: usize) -> anyhow::Result<Self> {
        let mut inner = Inner::default();
        for u in db.all_users()? {
            inner.users.insert(u.email, UserRec { name: u.name, last_seen: u.last_seen });
        }
        // Laufende Spiele nach einem Neustart wiederherstellen
        for row in db.all_games()? {
            let members: Vec<String> = row
                .members
                .into_iter()
                .filter(|m| !inner.user_lobby.contains_key(m))
                .collect();
            if members.is_empty() {
                let _ = db.delete_game(&row.lobby_id);
                continue;
            }
            let host = if members.contains(&row.host) { row.host } else { members[0].clone() };
            for m in &members {
                inner.user_lobby.insert(m.clone(), row.lobby_id.clone());
            }
            tracing::info!("Spiel {} wiederhergestellt ({} Spieler)", row.game_id, members.len());
            inner.lobbies.insert(
                row.lobby_id.clone(),
                Lobby {
                    id: row.lobby_id,
                    name: row.name,
                    host,
                    members,
                    invited: vec![],
                    invited_by: HashMap::new(),
                    status: Status::Running,
                    game_id: Some(row.game_id),
                    state: row.state.and_then(|s| serde_json::from_str(&s).ok()),
                },
            );
        }
        Ok(Self { inner: Mutex::new(inner), db, min_players })
    }

    /// Alle Spieler aus wiederhergestellten Spielen (fuer die Schonfrist nach dem Start).
    pub fn lobby_members(&self) -> Vec<String> {
        let g = self.inner.lock().unwrap();
        g.user_lobby.keys().cloned().collect()
    }

    /// Laufendes Spiel der Lobby sichern bzw. aus der Sicherung loeschen.
    fn persist(&self, g: &Inner, lid: &str) {
        let res = match g.lobbies.get(lid) {
            Some(l) if l.status == Status::Running => self.db.save_game(&GameRow {
                lobby_id: l.id.clone(),
                game_id: l.game_id.clone().unwrap_or_default(),
                name: l.name.clone(),
                host: l.host.clone(),
                members: l.members.clone(),
                state: l.state.as_ref().map(|v| v.to_string()),
            }),
            _ => self.db.delete_game(lid),
        };
        if let Err(e) = res {
            tracing::error!("Spiel {lid} nicht gesichert: {e}");
        }
    }

    /// Nutzer anlegen bzw. "zuletzt gesehen" aktualisieren.
    pub fn touch_user(&self, email: &str) -> anyhow::Result<String> {
        let name = self.db.touch_user(email, &crate::auth::default_name(email))?;
        let mut g = self.inner.lock().unwrap();
        let is_new = !g.users.contains_key(email);
        g.users.insert(email.to_string(), UserRec { name: name.clone(), last_seen: now() });
        if is_new {
            broadcast_users(&g);
        }
        Ok(name)
    }

    pub fn me(&self, email: &str) -> Option<UserView> {
        let g = self.inner.lock().unwrap();
        g.users.contains_key(email).then(|| user_view(&g, email))
    }

    // ----- Verbindungen -----

    pub fn connect(&self, email: &str, tx: UnboundedSender<Message>) -> u64 {
        let mut g = self.inner.lock().unwrap();
        g.next_conn += 1;
        let id = g.next_conn;
        let first = g.conns.get(email).map_or(true, |c| c.is_empty());
        g.conns.entry(email.to_string()).or_default().push(Conn { id, tx });

        let hello = ServerMsg::Hello { me: user_view(&g, email), min_players: self.min_players };
        send_conn(&g, email, id, &hello);
        if first {
            broadcast_users(&g);
        } else {
            send_conn(&g, email, id, &ServerMsg::Users { users: users_list(&g) });
        }
        let lobby = g.user_lobby.get(email).and_then(|l| lobby_view(&g, l));
        send_conn(&g, email, id, &ServerMsg::Lobby { lobby });
        send_conn(&g, email, id, &ServerMsg::Invites { invites: invites_for(&g, email) });
        id
    }

    /// Gibt `true` zurueck, wenn das die letzte Verbindung des Nutzers war.
    pub fn disconnect(&self, email: &str, id: u64) -> bool {
        let mut g = self.inner.lock().unwrap();
        let last = match g.conns.get_mut(email) {
            Some(list) => {
                list.retain(|c| c.id != id);
                list.is_empty()
            }
            None => true,
        };
        if last {
            g.conns.remove(email);
            let t = now();
            if let Some(u) = g.users.get_mut(email) {
                u.last_seen = t;
            }
            let _ = self.db.set_last_seen(email, t);
            broadcast_users(&g);
        }
        last
    }

    /// Nach der Schonfrist: ist der Nutzer immer noch weg, verlaesst er seine Lobby.
    pub fn offline_timeout(&self, email: &str) {
        let mut g = self.inner.lock().unwrap();
        if is_online(&g, email) {
            return;
        }
        if let Some(lid) = g.user_lobby.get(email).cloned() {
            leave_lobby(&mut g, email, Some("war zu lange offline"));
            self.persist(&g, &lid);
        }
    }

    // ----- Nachrichten vom Client -----

    pub fn handle(&self, email: &str, conn: u64, msg: ClientMsg) {
        let mut g = self.inner.lock().unwrap();
        // Spielnachrichten aendern nichts an der Lobby, alles andere wird gesichert
        let changes = !matches!(msg, ClientMsg::GameMsg { .. } | ClientMsg::LoadState);
        let before = g.user_lobby.get(email).cloned();
        if let ClientMsg::LoadState = msg {
            let lobby = before.as_ref().and_then(|l| g.lobbies.get(l));
            let reply = ServerMsg::GameState {
                game_id: lobby.and_then(|l| l.game_id.clone()),
                state: lobby.and_then(|l| l.state.clone()),
            };
            send_conn(&g, email, conn, &reply);
            return;
        }
        if let Err(message) = self.apply(&mut g, email, msg) {
            send_conn(&g, email, conn, &ServerMsg::Error { message });
        }
        if changes {
            let after = g.user_lobby.get(email).cloned();
            for lid in [before, after].into_iter().flatten() {
                self.persist(&g, &lid);
            }
        }
    }

    pub fn send_error(&self, email: &str, conn: u64, message: String) {
        let g = self.inner.lock().unwrap();
        send_conn(&g, email, conn, &ServerMsg::Error { message });
    }

    fn apply(&self, g: &mut Inner, me: &str, msg: ClientMsg) -> Result<(), String> {
        match msg {
            ClientMsg::SetName { name } => {
                let name: String = name.trim().chars().filter(|c| !c.is_control()).collect();
                let len = name.chars().count();
                if len == 0 || len > 32 {
                    return Err("Der Name muss 1 bis 32 Zeichen lang sein.".into());
                }
                self.db.set_name(me, &name).map_err(|e| e.to_string())?;
                if let Some(u) = g.users.get_mut(me) {
                    u.name = name;
                }
                broadcast_users(g);
                if let Some(l) = g.user_lobby.get(me).cloned() {
                    send_lobby(g, &l);
                    refresh_invitees(g, &l);
                }
                for c in g.conns.get(me).into_iter().flatten() {
                    send(&c.tx, &ServerMsg::Hello { me: user_view(g, me), min_players: self.min_players });
                }
            }

            ClientMsg::CreateLobby { name } => {
                if g.user_lobby.contains_key(me) {
                    leave_lobby(g, me, None);
                }
                let default = format!("Spiel von {}", display_name(g, me));
                let name = name
                    .map(|n| n.trim().chars().take(40).collect::<String>())
                    .filter(|n| !n.is_empty())
                    .unwrap_or(default);
                let id = uuid::Uuid::new_v4().simple().to_string()[..10].to_string();
                g.lobbies.insert(
                    id.clone(),
                    Lobby {
                        id: id.clone(),
                        name,
                        host: me.to_string(),
                        members: vec![me.to_string()],
                        invited: vec![],
                        invited_by: HashMap::new(),
                        status: Status::Waiting,
                        game_id: None,
                        state: None,
                    },
                );
                g.user_lobby.insert(me.to_string(), id.clone());
                send_lobby(g, &id);
                broadcast_users(g);
            }

            ClientMsg::Invite { email } => {
                let target = email.trim().to_lowercase();
                // Jeder im Spiel darf einladen, auch wenn es schon laeuft.
                let lid = g.user_lobby.get(me).cloned().ok_or("Du bist in keinem Spiel.")?;
                if !g.users.contains_key(&target) {
                    return Err("Diesen Nutzer gibt es nicht.".into());
                }
                let lobby = g.lobbies.get_mut(&lid).unwrap();
                if lobby.members.contains(&target) {
                    return Err("Ist schon in deiner Lobby.".into());
                }
                if lobby.invited.contains(&target) {
                    return Err("Ist schon eingeladen.".into());
                }
                if lobby.members.len() >= MAX_PLAYERS {
                    return Err(format!("Das Spiel ist voll (höchstens {MAX_PLAYERS} Spieler)."));
                }
                lobby.invited.push(target.clone());
                lobby.invited_by.insert(target.clone(), me.to_string());
                send_invites(g, &target);
                send_lobby(g, &lid);
            }

            ClientMsg::CancelInvite { email } => {
                let target = email.trim().to_lowercase();
                let lid = g.user_lobby.get(me).cloned().ok_or("Du bist in keinem Spiel.")?;
                let lobby = g.lobbies.get_mut(&lid).unwrap();
                lobby.invited.retain(|e| *e != target);
                lobby.invited_by.remove(&target);
                send_invites(g, &target);
                send_lobby(g, &lid);
            }

            ClientMsg::AcceptInvite { lobby_id } => {
                let lobby = g.lobbies.get(&lobby_id).ok_or("Die Lobby gibt es nicht mehr.")?;
                if !lobby.invited.iter().any(|e| e == me) {
                    return Err("Du bist nicht (mehr) eingeladen.".into());
                }
                if lobby.members.len() >= MAX_PLAYERS {
                    return Err(format!("Das Spiel ist voll (höchstens {MAX_PLAYERS} Spieler)."));
                }
                if g.user_lobby.contains_key(me) {
                    leave_lobby(g, me, None);
                }
                // Die alte Lobby koennte diese gewesen sein und nun geschlossen sein.
                let lobby = g.lobbies.get_mut(&lobby_id).ok_or("Die Lobby gibt es nicht mehr.")?;
                lobby.invited.retain(|e| e != me);
                lobby.invited_by.remove(me);
                lobby.members.push(me.to_string());
                let msg = format!("{} ist dazugekommen.", display_name(g, me));
                for m in g.lobbies[&lobby_id].members.iter().filter(|m| *m != me) {
                    send_user(g, m, &ServerMsg::Info { message: msg.clone() });
                }
                g.user_lobby.insert(me.to_string(), lobby_id.clone());
                send_invites(g, me);
                send_lobby(g, &lobby_id);
                broadcast_users(g);
            }

            ClientMsg::DeclineInvite { lobby_id } => {
                if let Some(lobby) = g.lobbies.get_mut(&lobby_id) {
                    lobby.invited.retain(|e| e != me);
                    let by = lobby.invited_by.remove(me).unwrap_or_else(|| lobby.host.clone());
                    let msg = format!("{} hat die Einladung abgelehnt.", display_name(g, me));
                    send_user(g, &by, &ServerMsg::Info { message: msg });
                    send_lobby(g, &lobby_id);
                }
                send_invites(g, me);
            }

            ClientMsg::LeaveLobby => {
                if g.user_lobby.contains_key(me) {
                    leave_lobby(g, me, None);
                }
            }

            ClientMsg::Kick { email } => {
                let target = email.trim().to_lowercase();
                let lid = host_lobby(g, me)?;
                if target == me {
                    return Err("Du kannst dich nicht selbst entfernen.".into());
                }
                if g.user_lobby.get(&target) != Some(&lid) {
                    return Err("Ist nicht in deiner Lobby.".into());
                }
                leave_lobby(g, &target, Some("wurde vom Host entfernt"));
                send_user(g, &target, &ServerMsg::Info { message: "Du wurdest aus der Lobby entfernt.".into() });
            }

            ClientMsg::StartGame => {
                let lid = host_lobby(g, me)?;
                let lobby = g.lobbies.get_mut(&lid).unwrap();
                if lobby.status == Status::Running {
                    return Err("Das Spiel läuft schon.".into());
                }
                if lobby.members.len() < self.min_players {
                    return Err(format!("Mindestens {} Spieler nötig.", self.min_players));
                }
                lobby.status = Status::Running;
                lobby.game_id = Some(uuid::Uuid::new_v4().simple().to_string()[..12].to_string());
                lobby.state = None;
                // Offene Einladungen bleiben gueltig: man kann spaeter einsteigen.
                refresh_invitees(g, &lid);
                send_lobby(g, &lid);
                broadcast_users(g);
            }

            ClientMsg::EndGame => {
                let lid = host_lobby(g, me)?;
                let lobby = g.lobbies.get_mut(&lid).unwrap();
                lobby.status = Status::Waiting;
                lobby.game_id = None;
                lobby.state = None;
                send_lobby(g, &lid);
                broadcast_users(g);
            }

            ClientMsg::SaveState { state } => {
                let lid = host_lobby(g, me)?;
                let lobby = g.lobbies.get_mut(&lid).unwrap();
                if lobby.status != Status::Running {
                    return Err("Es läuft kein Spiel.".into());
                }
                if state.to_string().len() > MAX_STATE_BYTES {
                    return Err("Spielstand ist zu groß zum Speichern.".into());
                }
                // Schutz: ein aelterer Stand (kleinere Zugnummer) darf einen neueren nie ueberschreiben,
                // z. B. wenn ein Browser nach einem Update versehentlich ein neues Spiel beginnt.
                if let Some(old) = &lobby.state {
                    let turn = |v: &serde_json::Value| v.get("turnNo").and_then(|t| t.as_u64()).unwrap_or(0);
                    if turn(&state) < turn(old) {
                        tracing::warn!("Spielstand von {me} abgelehnt: Zug {} < gespeichert {}", turn(&state), turn(old));
                        return Err("Dein Spielstand ist älter als der gespeicherte – bitte die Seite neu laden (Strg+Shift+R).".into());
                    }
                }
                lobby.state = Some(state);
            }

            ClientMsg::LoadState => {}

            ClientMsg::GameMsg { data, to } => {
                let lid = g.user_lobby.get(me).ok_or("Du bist in keiner Lobby.")?;
                let lobby = &g.lobbies[lid];
                if lobby.status != Status::Running {
                    return Err("Es läuft kein Spiel.".into());
                }
                let msg = ServerMsg::GameMsg { from: me.to_string(), data };
                match to {
                    Some(t) if lobby.members.contains(&t) => send_user(g, &t, &msg),
                    Some(_) => return Err("Empfänger ist nicht im Spiel.".into()),
                    None => {
                        for m in lobby.members.iter().filter(|m| *m != me) {
                            send_user(g, m, &msg);
                        }
                    }
                }
            }
        }
        Ok(())
    }
}

// ---------- Hilfsfunktionen (unter Lock) ----------

fn host_lobby(g: &Inner, me: &str) -> Result<String, String> {
    let lid = g.user_lobby.get(me).ok_or("Du bist in keiner Lobby.")?;
    if g.lobbies[lid].host != me {
        return Err("Nur der Host darf das.".into());
    }
    Ok(lid.clone())
}

/// Entfernt `email` aus seiner Lobby. Geht der Host, uebernimmt der naechste;
/// ist niemand mehr da, wird die Lobby geschlossen.
fn leave_lobby(g: &mut Inner, email: &str, reason: Option<&str>) {
    let Some(lid) = g.user_lobby.remove(email) else { return };
    let name = display_name(g, email);
    let Some(lobby) = g.lobbies.get_mut(&lid) else { return };
    lobby.members.retain(|m| m != email);
    let empty = lobby.members.is_empty();
    let new_host = if !empty && lobby.host == email {
        lobby.host = lobby.members[0].clone();
        Some(lobby.host.clone())
    } else {
        None
    };

    if empty {
        let lobby = g.lobbies.remove(&lid).unwrap();
        for e in &lobby.invited {
            send_invites(g, e);
        }
    } else {
        let mut note = match reason {
            Some(r) => format!("{name} {r}"),
            None => format!("{name} hat die Lobby verlassen"),
        };
        if let Some(h) = new_host {
            note.push_str(&format!(" – {} ist jetzt Host", display_name(g, &h)));
        }
        for m in &g.lobbies[&lid].members {
            send_user(g, m, &ServerMsg::Info { message: format!("{note}.") });
        }
        send_lobby(g, &lid);
        refresh_invitees(g, &lid);
    }
    send_user(g, email, &ServerMsg::Lobby { lobby: None });
    broadcast_users(g);
}

fn is_online(g: &Inner, email: &str) -> bool {
    g.conns.get(email).is_some_and(|c| !c.is_empty())
}

fn display_name(g: &Inner, email: &str) -> String {
    g.users.get(email).map(|u| u.name.clone()).unwrap_or_else(|| email.to_string())
}

fn user_view(g: &Inner, email: &str) -> UserView {
    let status = match g.user_lobby.get(email).and_then(|l| g.lobbies.get(l)) {
        Some(l) if l.status == Status::Running => "playing",
        Some(_) => "lobby",
        None => "idle",
    };
    UserView {
        email: email.to_string(),
        name: display_name(g, email),
        online: is_online(g, email),
        status,
        last_seen: g.users.get(email).map_or(0, |u| u.last_seen),
    }
}

fn users_list(g: &Inner) -> Vec<UserView> {
    let mut list: Vec<UserView> = g.users.keys().map(|e| user_view(g, e)).collect();
    list.sort_by(|a, b| {
        b.online.cmp(&a.online).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    list
}

fn lobby_view(g: &Inner, lid: &str) -> Option<LobbyView> {
    let l = g.lobbies.get(lid)?;
    Some(LobbyView {
        id: l.id.clone(),
        name: l.name.clone(),
        host: l.host.clone(),
        status: if l.status == Status::Running { "running" } else { "waiting" },
        game_id: l.game_id.clone(),
        members: l.members.iter().map(|e| user_view(g, e)).collect(),
        invited: l.invited.iter().map(|e| user_view(g, e)).collect(),
    })
}

fn invites_for(g: &Inner, email: &str) -> Vec<InviteView> {
    g.lobbies
        .values()
        .filter(|l| l.invited.iter().any(|e| e == email))
        .map(|l| {
            let by = l.invited_by.get(email).unwrap_or(&l.host);
            InviteView {
                lobby_id: l.id.clone(),
                lobby_name: l.name.clone(),
                from_email: by.clone(),
                from_name: display_name(g, by),
                members: l.members.len(),
                running: l.status == Status::Running,
            }
        })
        .collect()
}

fn send(tx: &UnboundedSender<Message>, msg: &ServerMsg) {
    if let Ok(text) = serde_json::to_string(msg) {
        let _ = tx.send(Message::Text(text.into()));
    }
}

fn send_conn(g: &Inner, email: &str, id: u64, msg: &ServerMsg) {
    if let Some(c) = g.conns.get(email).and_then(|l| l.iter().find(|c| c.id == id)) {
        send(&c.tx, msg);
    }
}

fn send_user(g: &Inner, email: &str, msg: &ServerMsg) {
    for c in g.conns.get(email).into_iter().flatten() {
        send(&c.tx, msg);
    }
}

fn broadcast_users(g: &Inner) {
    let msg = ServerMsg::Users { users: users_list(g) };
    for c in g.conns.values().flatten() {
        send(&c.tx, &msg);
    }
}

fn send_lobby(g: &Inner, lid: &str) {
    let Some(l) = g.lobbies.get(lid) else { return };
    let view = lobby_view(g, lid);
    if let Ok(text) = serde_json::to_string(&ServerMsg::Lobby { lobby: view }) {
        for m in &l.members {
            for c in g.conns.get(m).into_iter().flatten() {
                let _ = c.tx.send(Message::Text(text.clone().into()));
            }
        }
    }
}

fn send_invites(g: &Inner, email: &str) {
    send_user(g, email, &ServerMsg::Invites { invites: invites_for(g, email) });
}

/// Eingeladene bekommen aktualisierte Einladungen (z. B. neuer Host-Name).
fn refresh_invitees(g: &Inner, lid: &str) {
    if let Some(l) = g.lobbies.get(lid) {
        for e in &l.invited {
            send_invites(g, e);
        }
    }
}
