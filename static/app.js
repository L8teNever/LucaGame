// LucaGame – Lobby-Oberfläche. Kein Build-Schritt nötig.
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const state = {
    me: null,
    users: [],
    lobby: null,
    invites: [],
    minPlayers: 2,
    search: "",
    ws: null,
    retry: 0,
  };
  let seenInvites = new Set();
  let game = null; // { lobbyId, gameId, unmount, listeners }
  // Spiel-ID aus der URL beim Laden (/spiel/<id>), wird beim ersten Lobby-Stand geprüft
  let linkedGame = (location.pathname.match(/^\/spiel\/([\w-]+)/) || [])[1] || null;
  let firstLobby = true;
  let loadWaiters = []; // offene ctx.load()-Anfragen

  // ---------- Hilfen ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function color(email) {
    let h = 0;
    for (const c of email) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return `hsl(${h % 360} 55% 45%)`;
  }

  function initials(name) {
    const parts = name.replace(/[._-]+/g, " ").trim().split(/\s+/);
    return ((parts[0]?.[0] || "?") + (parts[1]?.[0] || "")).toUpperCase();
  }

  function avatar(u, withDot = true) {
    const dot = withDot ? `<span class="dot ${u.online ? (u.status === "idle" ? "on" : u.status) : ""}"></span>` : "";
    return `<div class="avatar" style="background:${color(u.email)}" title="${esc(u.name)}">${esc(initials(u.name))}${dot}</div>`;
  }

  function ago(ts) {
    if (!ts) return "noch nie";
    const s = Math.max(0, Date.now() / 1000 - ts);
    if (s < 60) return "gerade eben";
    if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`;
    if (s < 86400) return `vor ${Math.floor(s / 3600)} Std.`;
    const d = Math.floor(s / 86400);
    return d === 1 ? "gestern" : `vor ${d} Tagen`;
  }

  function statusText(u) {
    if (!u.online) return u.last_seen ? `zuletzt ${ago(u.last_seen)}` : "Noch nie da";
    return { idle: "Online", lobby: "In einer Lobby", playing: "Spielt gerade" }[u.status] || "Online";
  }

  function toast(text, kind = "") {
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = text;
    $("toasts").appendChild(el);
    setTimeout(() => el.remove(), kind === "error" ? 5000 : 3500);
  }

  function send(msg) {
    if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(msg));
    else toast("Keine Verbindung zum Server.", "error");
  }

  const isHost = () => state.lobby && state.me && state.lobby.host === state.me.email;

  // ---------- Verbindung ----------
  function connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    state.ws = ws;

    ws.onopen = () => {
      state.retry = 0;
      setConn(true);
    };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      onMessage(msg);
    };
    ws.onclose = () => {
      setConn(false);
      const delay = Math.min(10000, 500 * 2 ** state.retry++);
      setTimeout(connect, delay);
    };
  }

  function setConn(on) {
    const el = $("conn-state");
    el.className = `conn ${on ? "conn-on" : "conn-off"}`;
    el.textContent = on ? "Verbunden" : "Getrennt – verbinde neu…";
  }

  function onMessage(msg) {
    switch (msg.type) {
      case "hello":
        state.me = msg.me;
        state.minPlayers = msg.min_players;
        renderMe();
        break;
      case "users":
        state.users = msg.users;
        renderUsers();
        renderLobby(); // Online-Status der Mitspieler
        break;
      case "lobby": {
        const before = state.lobby;
        state.lobby = msg.lobby;
        if (before && !msg.lobby) toast("Du bist nicht mehr in der Lobby.");
        if (firstLobby && linkedGame && msg.lobby?.game_id !== linkedGame)
          toast("Dieses Spiel ist beendet oder du bist nicht mehr dabei.");
        firstLobby = false;
        render();
        break;
      }
      case "invites":
        state.invites = msg.invites;
        renderInvites();
        renderUsers();
        break;
      case "game_state": {
        const w = loadWaiters;
        loadWaiters = [];
        w.forEach((resolve) => resolve(msg.state ?? null));
        break;
      }
      case "game_msg":
        if (game) game.listeners.forEach((cb) => { try { cb(msg.data, msg.from); } catch (e) { console.error(e); } });
        break;
      case "info":
        toast(msg.message);
        break;
      case "error":
        toast(msg.message, "error");
        break;
    }
  }

  // ---------- Rendern ----------
  function render() {
    renderUsers();
    renderLobby();
  }

  function renderMe() {
    const me = state.me;
    if (!me) return;
    $("me-avatar").outerHTML = avatar({ ...me, online: true, status: "idle" }, false).replace('class="avatar"', 'class="avatar" id="me-avatar"');
    $("me-name").textContent = me.name;
    $("me-mail").textContent = me.email;
    $("hero-name").textContent = me.name;
  }

  function renderUsers() {
    const q = state.search.toLowerCase();
    const lobby = state.lobby;
    const canInvite = !!lobby; // jeder im Spiel, auch wenn es schon läuft
    const invited = new Set(lobby ? lobby.invited.map((u) => u.email) : []);
    const members = new Set(lobby ? lobby.members.map((u) => u.email) : []);

    const others = state.users.filter((u) => u.email !== state.me?.email);
    const match = (u) => !q || u.name.toLowerCase().includes(q) || u.email.includes(q);
    const online = others.filter((u) => u.online && match(u));
    const offline = others.filter((u) => !u.online && match(u));

    const item = (u) => {
      let action = "";
      if (members.has(u.email)) action = `<span class="badge">Dabei</span>`;
      else if (canInvite && invited.has(u.email))
        action = `<button class="btn small ghost invite-btn pending" data-cancel="${esc(u.email)}" title="Einladung zurückziehen">Eingeladen ${Icon("x")}</button>`;
      else if (canInvite)
        action = `<button class="btn small primary invite-btn" data-invite="${esc(u.email)}">${Icon("userPlus")}Einladen</button>`;
      return `<li class="user-item ${u.online ? "" : "offline"}">
        ${avatar(u)}
        <div class="user-meta">
          <div class="user-name">${esc(u.name)}</div>
          <div class="user-sub" title="${esc(u.email)}">${esc(statusText(u))}</div>
        </div>
        ${action}
      </li>`;
    };

    $("online-list").innerHTML = online.map(item).join("") || `<li class="user-sub" style="padding:6px 12px">Niemand sonst online</li>`;
    $("offline-list").innerHTML = offline.map(item).join("");
    $("online-count").textContent = others.filter((u) => u.online).length;
    $("offline-count").textContent = others.filter((u) => !u.online).length;
  }

  function renderLobby() {
    const l = state.lobby;
    const view = !l ? "home" : l.status === "running" ? "game" : "lobby";
    for (const v of ["home", "lobby", "game"]) $(`view-${v}`).classList.toggle("hidden", v !== view);
    setUrl(view === "game" && l.game_id ? `/spiel/${l.game_id}` : "/");

    $("app").classList.toggle("in-game", view === "game");
    if (view !== "game") unmountGame();
    if (!l) {
      updateTitle();
      return;
    }

    const host = isHost();
    if (view === "lobby") {
      $("lobby-title").textContent = l.name;
      $("member-count").textContent = l.members.length;
      $("member-list").innerHTML = l.members
        .map((u) => `<li class="player">
          ${avatar(u)}
          <div class="user-meta">
            <div class="user-name">${esc(u.name)}${u.email === state.me?.email ? " (du)" : ""}</div>
            <div class="user-sub">${u.online ? "bereit" : "offline …"}</div>
          </div>
          ${u.email === l.host ? `<span class="badge">${Icon("crown")}Host</span>` : ""}
          ${host && u.email !== l.host ? `<button class="btn small danger" data-kick="${esc(u.email)}">Entfernen</button>` : ""}
        </li>`)
        .join("");

      $("invited-list").innerHTML = l.invited
        .map((u) => `<li class="player">
          ${avatar(u)}
          <div class="user-meta">
            <div class="user-name">${esc(u.name)}</div>
            <div class="user-sub">${u.online ? "wartet auf Antwort" : "offline – sieht es beim nächsten Besuch"}</div>
          </div>
          <span class="badge wait">Eingeladen</span>
          <button class="btn small ghost" data-cancel="${esc(u.email)}" title="Zurückziehen">${Icon("x")}</button>
        </li>`)
        .join("");
      $("invited-empty").classList.toggle("hidden", l.invited.length > 0);

      const start = $("start-btn");
      start.classList.toggle("hidden", !host);
      const enough = l.members.length >= state.minPlayers;
      start.disabled = !enough;
      const mode = $("mode-sel");
      mode.classList.toggle("hidden", !host);
      try { const v = localStorage.getItem("lg-mode"); mode.value = v === "simon" || v === "simon2" || v === "classic3d" ? v : "classic"; } catch {}
      const opts = $("simon-opts");
      if (opts) {
        opts.classList.toggle("hidden", !host || mode.value === "classic" || mode.value === "classic3d");
        try {
          $("opt-fog").checked = localStorage.getItem("lg-simon-fog") !== "0";
          $("opt-3d").checked = localStorage.getItem("lg-simon-3d") !== "0";
          $("opt-auto").checked = localStorage.getItem("lg-simon-auto") !== "0";
          $("opt-size").value = localStorage.getItem("lg-simon-size") || "normal";
          $("opt-res").value = localStorage.getItem("lg-simon-res") || "normal";
        } catch {}
      }
      const hostName = l.members.find((u) => u.email === l.host)?.name || "der Host";
      $("lobby-hint").textContent = host
        ? enough ? "Alle da? Dann los!" : `Mindestens ${state.minPlayers} Spieler nötig – lade jemanden ein.`
        : `Warte, bis ${hostName} das Spiel startet.`;
    }

    if (view === "game") {
      $("game-title").textContent = l.name;
      $("game-players").innerHTML = l.members.map((u) => avatar(u, false)).join("");
      $("end-btn").classList.toggle("hidden", !host);
      mountGame(l);
    }
    updateTitle();
  }

  function renderInvites() {
    const box = $("invites");
    box.innerHTML = state.invites
      .map((i) => `<div class="invite-card">
        <div class="title">${Icon("gamepad")}${esc(i.from_name)} lädt dich ein</div>
        <div class="sub">„${esc(i.lobby_name)}“ · ${i.members} Spieler drin${i.running ? " · läuft schon" : ""}</div>
        <div class="actions">
          <button class="btn small ghost" data-decline="${esc(i.lobby_id)}">Ablehnen</button>
          <button class="btn small primary" data-accept="${esc(i.lobby_id)}">${i.running ? "Einsteigen" : "Annehmen"}</button>
        </div>
      </div>`)
      .join("");

    const now = new Set(state.invites.map((i) => i.lobby_id));
    const fresh = state.invites.filter((i) => !seenInvites.has(i.lobby_id));
    if (fresh.length && document.hidden && "Notification" in window && Notification.permission === "granted") {
      new Notification("LucaGame", { body: `${fresh[0].from_name} lädt dich zu „${fresh[0].lobby_name}“ ein` });
    }
    seenInvites = now;
    updateTitle();
  }

  // Laufendes Spiel steht in der URL, damit Neuladen dort weitermacht
  function setUrl(path) {
    if (location.pathname !== path) history.replaceState(null, "", path + location.search);
  }

  function updateTitle() {
    const n = state.invites.length;
    const base = state.lobby ? `${state.lobby.name} – LucaGame` : "LucaGame";
    document.title = n ? `(${n}) Einladung – ${base}` : base;
  }

  // ---------- Spiel-Schnittstelle ----------
  // Das eigentliche Spiel kommt später in /game/game.js und registriert sich als
  // window.LucaGame = { mount(root, ctx) { ...; return () => aufräumen } }.
  function mountGame(l) {
    if (game && game.lobbyId === l.id && game.gameId === l.game_id) {
      game.ctx.players = l.members;
      game.ctx.host = l.host;
      game.playerListeners.forEach((cb) => { try { cb(l.members); } catch (e) { console.error(e); } });
      return;
    }
    unmountGame();
    const listeners = new Set();
    const playerListeners = new Set();
    const ctx = {
      me: state.me,
      players: l.members,
      host: l.host,
      get isHost() { return isHost(); },
      lobbyId: l.id,
      gameId: l.game_id,
      send: (data, to) => send({ type: "game_msg", data, to: to || null }),
      // Spielstand auf dem Server sichern (nur der Host) bzw. holen, z. B. nach dem Neuladen
      save: (st) => {
        if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: "save_state", state: st }));
      },
      // null = Server hat keinen Stand; Fehler (keine Verbindung / keine Antwort) = später nochmal versuchen
      load: () => new Promise((resolve, reject) => {
        if (state.ws?.readyState !== WebSocket.OPEN) return reject(new Error("offline"));
        loadWaiters.push(resolve);
        state.ws.send(JSON.stringify({ type: "load_state" }));
        setTimeout(() => reject(new Error("timeout")), 6000);
      }),
      onMessage: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
      onPlayers: (cb) => { playerListeners.add(cb); return () => playerListeners.delete(cb); },
    };
    const root = $("game-root");
    root.innerHTML = "";
    let unmount = null;
    try {
      unmount = window.LucaGame?.mount(root, ctx) || null;
    } catch (e) {
      console.error(e);
      root.textContent = "Spiel konnte nicht geladen werden.";
    }
    game = { lobbyId: l.id, gameId: l.game_id, unmount, listeners, playerListeners, ctx };
  }

  function unmountGame() {
    if (!game) return;
    try { game.unmount?.(); } catch (e) { console.error(e); }
    $("game-root").innerHTML = "";
    game = null;
  }

  // ---------- Bedienung ----------
  document.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    const d = t.dataset;
    if (d.invite) send({ type: "invite", email: d.invite });
    else if (d.cancel) send({ type: "cancel_invite", email: d.cancel });
    else if (d.kick) send({ type: "kick", email: d.kick });
    else if (d.accept) send({ type: "accept_invite", lobby_id: d.accept });
    else if (d.decline) send({ type: "decline_invite", lobby_id: d.decline });
  });

  $("create-form").addEventListener("submit", (e) => {
    e.preventDefault();
    send({ type: "create_lobby", name: $("lobby-name").value.trim() || null });
    $("lobby-name").value = "";
    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
  });

  $("start-btn").onclick = () => send({ type: "start_game" });
  // Spielmodus & Simon-Einstellungen merkt sich der Host lokal; das Spiel übernimmt sie beim Start
  $("mode-sel").onchange = (e) => {
    try { localStorage.setItem("lg-mode", e.target.value); } catch {}
    $("simon-opts")?.classList.toggle("hidden", e.target.value === "classic" || e.target.value === "classic3d");
  };
  if ($("opt-auto")) $("opt-auto").onchange = (e) => { try { localStorage.setItem("lg-simon-auto", e.target.checked ? "1" : "0"); } catch {} };
  if ($("opt-fog")) $("opt-fog").onchange = (e) => { try { localStorage.setItem("lg-simon-fog", e.target.checked ? "1" : "0"); } catch {} };
  for (const id of ["size", "res"]) if ($("opt-" + id)) $("opt-" + id).onchange = (e) => { try { localStorage.setItem("lg-simon-" + id, e.target.value); } catch {} };
  if ($("opt-3d")) $("opt-3d").onchange = (e) => { try { localStorage.setItem("lg-simon-3d", e.target.checked ? "1" : "0"); } catch {} };
  // Im Spiel ist die Spielerliste eingeklappt; der Knopf oben links klappt sie auf
  const toggleSide = () => $("app").classList.toggle("side-open");
  $("side-btn").onclick = toggleSide;
  // Klick aufs Spiel klappt die Liste wieder zu
  $("main").addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#side-btn")) $("app").classList.remove("side-open");
  });
  $("end-btn").onclick = () => send({ type: "end_game" });
  $("leave-btn").onclick = () => send({ type: "leave_lobby" });
  $("game-leave-btn").onclick = () => {
    if (confirm("Spiel wirklich verlassen?")) send({ type: "leave_lobby" });
  };

  $("search").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderUsers();
  });

  function openRename() {
    if (!state.me) return;
    $("rename-input").value = state.me.name;
    $("rename-dialog").showModal();
    $("rename-input").select();
  }
  $("rename-btn").onclick = openRename;
  $("me-name").onclick = openRename;
  $("rename-dialog").addEventListener("close", () => {
    if ($("rename-dialog").returnValue !== "ok") return;
    const name = $("rename-input").value.trim();
    if (name && name !== state.me?.name) send({ type: "set_name", name });
  });

  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) || $("rename-dialog").open;
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "n" && !state.lobby) {
      e.preventDefault();
      send({ type: "create_lobby", name: null });
    } else if (e.key === "b" && state.lobby?.status === "running") {
      e.preventDefault();
      toggleSide();
    } else if (e.key === "/") {
      e.preventDefault();
      $("search").focus();
    }
  });

  // "zuletzt online" aktuell halten
  setInterval(renderUsers, 30000);

  connect();
})();
