//! Persistente Nutzerliste (SQLite). Lobbys leben nur im Speicher.

use std::{path::Path, sync::Mutex};

use anyhow::Result;
use rusqlite::{params, Connection};

pub struct UserRow {
    pub email: String,
    pub name: String,
    pub last_seen: i64,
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
}
