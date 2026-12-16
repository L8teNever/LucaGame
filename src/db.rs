//! Persistente Nutzerliste (SQLite). Lobbys leben im Speicher, laufende Spiele
//! (Lobby + Spielstand) werden zusaetzlich gesichert und nach einem Neustart wiederhergestellt.

use std::{path::Path, sync::Mutex};

use anyhow::Result;
use rusqlite::{params, Connection};

pub struct UserRow {
    pub email: String,
    pub name: String,
    pub last_seen: i64,
}

/// Gesichertes laufendes Spiel
pub struct GameRow {
    pub lobby_id: String,
    pub game_id: String,
    pub name: String,
    pub host: String,
    pub members: Vec<String>,
    pub state: Option<String>,
}

pub struct Db {
    conn: Mutex<Connection>,
}

pub fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

impl Db {
    pub fn open(path: &Path) -> Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             CREATE TABLE IF NOT EXISTS users (
                 email      TEXT PRIMARY KEY,
                 name       TEXT NOT NULL,
                 created_at INTEGER NOT NULL,
                 last_seen  INTEGER NOT NULL
             );
             CREATE TABLE IF NOT EXISTS games (
                 lobby_id   TEXT PRIMARY KEY,
                 game_id    TEXT NOT NULL,
                 name       TEXT NOT NULL,
                 host       TEXT NOT NULL,
                 members    TEXT NOT NULL,
                 state      TEXT,
                 updated_at INTEGER NOT NULL
             );",
        )?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    pub fn all_users(&self) -> Result<Vec<UserRow>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT email, name, last_seen FROM users")?;
        let rows = stmt
            .query_map([], |r| {
                Ok(UserRow { email: r.get(0)?, name: r.get(1)?, last_seen: r.get(2)? })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Legt den Nutzer beim ersten Besuch an und gibt seinen Anzeigenamen zurueck.
    pub fn touch_user(&self, email: &str, default_name: &str) -> Result<String> {
        let conn = self.conn.lock().unwrap();
        let t = now();
        conn.execute(
            "INSERT INTO users (email, name, created_at, last_seen) VALUES (?1, ?2, ?3, ?3)
             ON CONFLICT(email) DO UPDATE SET last_seen = excluded.last_seen",
            params![email, default_name, t],
        )?;
        let name = conn.query_row("SELECT name FROM users WHERE email = ?1", [email], |r| r.get(0))?;
        Ok(name)
    }

    /// Legt einen Account vorab an, falls es ihn noch nicht gibt (Name bleibt sonst unveraendert).
    pub fn seed_user(&self, email: &str, name: &str) -> Result<bool> {
        let conn = self.conn.lock().unwrap();
        let n = conn.execute(
            "INSERT INTO users (email, name, created_at, last_seen) VALUES (?1, ?2, ?3, 0)
             ON CONFLICT(email) DO NOTHING",
            params![email, name, now()],
        )?;
        Ok(n > 0)
    }

    pub fn set_name(&self, email: &str, name: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("UPDATE users SET name = ?2 WHERE email = ?1", params![email, name])?;
        Ok(())
    }

    pub fn set_last_seen(&self, email: &str, t: i64) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("UPDATE users SET last_seen = ?2 WHERE email = ?1", params![email, t])?;
        Ok(())
    }

    pub fn all_games(&self) -> Result<Vec<GameRow>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT lobby_id, game_id, name, host, members, state FROM games")?;
        let rows = stmt
            .query_map([], |r| {
                let members: String = r.get(4)?;
                Ok(GameRow {
                    lobby_id: r.get(0)?,
                    game_id: r.get(1)?,
                    name: r.get(2)?,
                    host: r.get(3)?,
                    members: serde_json::from_str(&members).unwrap_or_default(),
                    state: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn save_game(&self, g: &GameRow) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO games (lobby_id, game_id, name, host, members, state, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(lobby_id) DO UPDATE SET game_id = excluded.game_id, name = excluded.name,
                 host = excluded.host, members = excluded.members, state = excluded.state,
                 updated_at = excluded.updated_at",
            params![g.lobby_id, g.game_id, g.name, g.host, serde_json::to_string(&g.members)?, g.state, now()],
        )?;
        Ok(())
    }

    pub fn delete_game(&self, lobby_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM games WHERE lobby_id = ?1", [lobby_id])?;
        Ok(())
    }
}
