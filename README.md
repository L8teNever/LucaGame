# LucaGame

Multiplayer-Lobby im Browser mit Rust-Backend (axum + WebSocket + SQLite).
Login über Cloudflare Zero Trust (Access): Die E-Mail aus Access ist der Account.

- Links: alle Spieler mit Account, getrennt nach online und offline
- Spiel erstellen, Leute einladen, Einladung annehmen oder ablehnen, Spiel starten
- Das eigentliche Spiel kommt in `static/game/game.js` (Schnittstelle steht oben in der Datei)

## Image

GitHub Actions baut bei jedem Push auf `main` das Image
`ghcr.io/l8tenever/lucagame:latest`.

## Auf dem Server

```bash
cp .env.example .env   # CF_ACCESS_TEAM_DOMAIN und CF_ACCESS_AUD eintragen
docker compose up -d
```

Cloudflare:
1. Tunnel: Public Hostname `luca.kulbarts.com` → `http://<server>:8080`
2. Zero Trust → Access → Application (Self-hosted) für `luca.kulbarts.com`,
   Policy mit den erlaubten E-Mails bzw. One-Time-PIN per Mail
3. Den „Application Audience (AUD) Tag“ als `CF_ACCESS_AUD` eintragen

## Umgebungsvariablen

| Variable | Bedeutung |
|---|---|
| `CF_ACCESS_TEAM_DOMAIN` | z. B. `deinteam.cloudflareaccess.com` |
| `CF_ACCESS_AUD` | AUD-Tag der Access-App; mit beiden wird das JWT geprüft |
| `MIN_PLAYERS` | Mindestspieler zum Starten (Standard 2) |
| `PORT`, `DATA_DIR` | Standard 8080 und `/data` |
| `DEV_MODE=1` | Nur lokal: ohne Cloudflare, Login über `/dev/login?email=...` |

Ohne `CF_ACCESS_*` vertraut der Server dem Header `Cf-Access-Authenticated-User-Email`.
Das ist nur sicher, wenn der Port nicht offen erreichbar ist.

## Lokal

```bash
DEV_MODE=1 cargo run
# zweiter Nutzer: anderes Browserprofil, http://localhost:8080/dev/login?email=luca@test.de
```
