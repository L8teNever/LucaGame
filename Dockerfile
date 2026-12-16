# --- Build ---
FROM rust:1-bookworm AS build
WORKDIR /app

# Abhaengigkeiten zuerst bauen, damit sie im Cache bleiben
COPY Cargo.toml Cargo.lock* ./
RUN mkdir src && echo "fn main() {}" > src/main.rs \
    && cargo build --release \
    && rm -rf src target/release/deps/lucagame* target/release/lucagame*

COPY src ./src
# touch: sonst haelt Cargo den Platzhalter-Build fuer aktuell (Quelldateien aelter)
RUN touch src/main.rs && cargo build --release

# --- Laufzeit ---
FROM debian:bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd -r -u 10001 -m -d /app lucagame
WORKDIR /app

COPY --from=build /app/target/release/lucagame /app/lucagame
COPY static /app/static

ENV PORT=8080 \
    DATA_DIR=/data \
    STATIC_DIR=/app/static \
    RUST_LOG=lucagame=info,tower_http=warn

RUN mkdir -p /data && chown lucagame /data
VOLUME /data
USER lucagame
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD ["/bin/sh", "-c", "exec 3<>/dev/tcp/127.0.0.1/8080 && printf 'GET /healthz HTTP/1.0\\r\\n\\r\\n' >&3 && grep -q ok <&3"]
CMD ["/app/lucagame"]
