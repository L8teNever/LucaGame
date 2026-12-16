// Das Spiel. Die Lobby ruft window.LucaGame.mount(root, ctx) auf, sobald der
// Host das Spiel startet, und die zurückgegebene Funktion, wenn es endet.
//
// ctx:
//   me        { email, name }               – du
//   players   [{ email, name, online }]     – alle Mitspieler (inkl. dir)
//   host      E-Mail des Hosts
//   isHost    true, wenn du Host bist
//   lobbyId   ID der Lobby
//   send(data, to?)   beliebiges JSON an alle anderen (oder nur an E-Mail `to`)
//   onMessage(cb)     cb(data, fromEmail) bei Nachrichten anderer; gibt "abmelden" zurück
//   onPlayers(cb)     cb(players), wenn jemand dazukommt oder geht
//
// Das Spielfeld (Raster, Plättchen, Zoom, Klicks) steckt in board.js.
//
// Ablauf: Der Host hält den Spielstand und prüft jeden Zug. Die anderen
// schicken ihm ihre Züge ({ t: "move" }) und bekommen danach den ganzen
// Stand ({ t: "state" }). Wer neu dazukommt, fragt mit { t: "hello" } nach.
(() => {
  const { COLS, ROWS, R, NAMES, hexPoints } = window.LucaBoard;

  // Höchstens 4 Spieler, jeder in einer Ecke. Die ersten beiden sitzen
  // schräg gegenüber.
  const SLOTS = [
    { corner: [0, 0], color: "#d93030", light: "#fde8e8", name: "Rot" },
    { corner: [COLS - 1, ROWS - 1], color: "#2563eb", light: "#e3ecfd", name: "Blau" },
    { corner: [COLS - 1, 0], color: "#16a34a", light: "#e3f6e9", name: "Grün" },
    { corner: [0, ROWS - 1], color: "#d99a06", light: "#fdf3d8", name: "Gelb" },
  ];

  // ---------- Figuren-Bilder (um 0,0 gezeichnet, Größe ~ ein Feld) ----------
  const frame = (slot) =>
    `<polygon points="${hexPoints(0, 0, R * 0.86)}" fill="${slot.light}" stroke="${slot.color}" stroke-width="${R * 0.14}" stroke-linejoin="round"/>
     <polygon points="${hexPoints(0, 0, R * 0.74)}" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="${R * 0.04}"/>`;

  const ART = {
    hut: (slot) => `${frame(slot)}
      <g transform="scale(${R / 20})" fill="none" stroke="${slot.color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
        <path d="M-9 -1 L0 -9 L9 -1" />
        <path d="M-6.5 -3 V8 H6.5 V-3" fill="${slot.light}"/>
        <path d="M-2.5 8 V2.5 H2.5 V8" fill="#fff"/>
      </g>`,
    villager: (slot) => `${frame(slot)}
      <g transform="scale(${R / 20})" stroke="${slot.color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">
        <path d="M-8.5 9 Q-8.5 0 0 0 Q8.5 0 8.5 9 Z" fill="${slot.light}"/>
        <circle cx="0" cy="-5" r="3.6" fill="#fff"/>
        <path d="M-3.8 -6.2 Q0 -11 3.8 -6.2 Z" fill="${slot.color}"/>
        <path d="M-6 -6.2 H6" fill="none"/>
      </g>`,
  };
  const LABEL = { hut: "Hütte", villager: "Dorfbewohner" };

  // ---------- Spielregeln (laufen beim Host, Anzeige bei allen) ----------
  const pieceAt = (st, col, row) => st.pieces.find((p) => p.col === col && p.row === row) || null;

  // Begehbar: nur leere Felder ohne Gebäude/Figur. Rohstoff-Plättchen, Markt
  // und graue Felder sind gesperrt.
  function walkable(board, st, col, row) {
    const c = board.cell(col, row);
    return !!c && c.kind === "empty" && !pieceAt(st, col, row);
  }

  function reachable(board, st, piece) {
    return board.neighbors(board.cell(piece.col, piece.row)).filter((c) => walkable(board, st, c.col, c.row));
  }

  // Spieler hinzufügen/entfernen, sodass der Stand zur Lobby passt.
  function syncPlayers(board, st, members) {
    const emails = members.map((m) => m.email);
    const removed = st.order.filter((e) => !emails.includes(e));
    for (const e of removed) {
      if (st.turn === e) startTurn(st, nextTurn(st, e));
      delete st.inv?.[e];
      st.order = st.order.filter((x) => x !== e);
      st.pieces = st.pieces.filter((p) => p.owner !== e);
      delete st.players[e];
    }
    for (const e of emails) {
      if (st.players[e]) continue;
      const used = Object.values(st.players).map((p) => p.slot);
      const slot = SLOTS.findIndex((_, i) => !used.includes(i));
      if (slot < 0) continue; // voll
      st.players[e] = { slot };
      st.order.push(e);
      const [hc, hr] = SLOTS[slot].corner;
      st.pieces.push({ id: `hut-${e}`, kind: "hut", owner: e, col: hc, row: hr });
      // Dorfbewohner direkt neben die Hütte, auf das freie Feld Richtung Mitte
      const mid = board.center(board.cell((COLS - 1) / 2, (ROWS - 1) / 2) || board.cell(12, 12));
      const spawn = board.neighbors(board.cell(hc, hr))
        .filter((c) => walkable(board, st, c.col, c.row))
        .sort((a, b) => dist(board.center(a), mid) - dist(board.center(b), mid))[0];
      if (spawn) st.pieces.push({ id: `villager-${e}-0`, kind: "villager", owner: e, col: spawn.col, row: spawn.row });
    }
    // Reihenfolge immer nach Ecke (Rot, Blau, Grün, Gelb)
    st.order.sort((a, b) => st.players[a].slot - st.players[b].slot);
    if (!st.turn || !st.players[st.turn]) startTurn(st, st.order[0] || null);
    normalize(st);
  }

  const dist = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);

  function nextTurn(st, from) {
    if (!st.order.length) return null;
    const i = st.order.indexOf(from);
    const next = st.order[(i + 1) % st.order.length];
    if (i === st.order.length - 1 || i < 0) st.round += 1;
    return next;
  }

  const ACTIONS = 5;           // Aktionen pro Zug
  const BUY_COST = { schafe: 1 }; // neuer Dorfbewohner kostet 1 Fleisch
  const RES = ["weizen", "holz", "schafe", "lehm", "stein", "eisen"];
  const RES_NAME = { weizen: "Weizen", holz: "Holz", schafe: "Fleisch", lehm: "Lehm", stein: "Stein", eisen: "Eisen" };

  // Fehlende Felder in alten Spielständen ergänzen
  function normalize(st) {
    st.actions ??= ACTIONS;
    st.used ??= [];
    st.inv ??= {};
    st.nextId ??= 1;
    for (const e of st.order) {
      st.inv[e] ??= {};
      for (const r of RES) st.inv[e][r] ??= 0;
    }
    return st;
  }

  function startTurn(st, who) {
    st.turn = who;
    st.actions = ACTIONS;
    st.used = [];
  }

  // Rohstoff-Plättchen, die direkt an der Figur liegen
  function collectable(board, piece) {
    return board.neighbors(board.cell(piece.col, piece.row)).filter((c) => c.kind === "tile");
  }

  // Freie Felder rund um die eigene Hütte (dort kommt ein gekaufter Dorfbewohner hin)
  function spawnCells(board, st, who) {
    const hut = st.pieces.find((p) => p.kind === "hut" && p.owner === who);
    return hut ? board.neighbors(board.cell(hut.col, hut.row)).filter((c) => walkable(board, st, c.col, c.row)) : [];
  }

  const canAfford = (inv, cost) => Object.entries(cost).every(([r, n]) => (inv?.[r] || 0) >= n);
  const has = (list, col, row) => list.some((c) => c.col === col && c.row === row);

  // Aktion prüfen und ausführen. Gibt eine Fehlermeldung oder null zurück.
  //   { a: "walk",    id, col, row }   Dorfbewohner ein Feld weit laufen lassen
  //   { a: "collect", id, col, row }   Rohstoff von einem Nachbar-Plättchen einsammeln
  //   { a: "buy",     col, row }       Dorfbewohner kaufen, an der Hütte absetzen
  //   { a: "end" }                     Zug beenden
  function applyMove(board, st, who, m) {
    if (st.turn !== who) return "Du bist nicht am Zug.";
    if (m.a === "end") {
      startTurn(st, nextTurn(st, who));
      return null;
    }
    if (st.actions <= 0) return "Du hast keine Aktionen mehr.";

    if (m.a === "buy") {
      if (!canAfford(st.inv[who], BUY_COST)) return "Dafür brauchst du 1 Fleisch.";
      if (!has(spawnCells(board, st, who), m.col, m.row)) return "Dort kann er nicht hin.";
      for (const [r, n] of Object.entries(BUY_COST)) st.inv[who][r] -= n;
      const id = `villager-${who}-${st.nextId++}`;
      st.pieces.push({ id, kind: "villager", owner: who, col: m.col, row: m.row });
      st.used.push(id); // der Neue ist erst im nächsten Zug dran
    } else {
      const p = st.pieces.find((x) => x.id === m.id);
      if (!p || p.owner !== who || p.kind !== "villager") return "Das ist nicht dein Dorfbewohner.";
      if (st.used.includes(p.id)) return "Dieser Dorfbewohner war in diesem Zug schon dran.";
      if (m.a === "walk") {
        if (!has(reachable(board, st, p), m.col, m.row)) return "Dahin kann er nicht laufen.";
        p.col = m.col;
        p.row = m.row;
      } else if (m.a === "collect") {
        const c = board.cell(m.col, m.row);
        if (!c || !has(collectable(board, p), m.col, m.row)) return "Das Feld liegt nicht direkt neben ihm.";
        st.inv[who][c.type] = (st.inv[who][c.type] || 0) + 1;
      } else return "Unbekannte Aktion.";
      st.used.push(p.id);
    }

    st.actions -= 1;
    if (st.actions <= 0) startTurn(st, nextTurn(st, who));
    return null;
  }

  // ---------- Einbinden ----------
  window.LucaGame = {
    mount(root, ctx) {
      const board = window.LucaBoard.create(root);
      const KIND = { market: "Markt", mark: "Graues Feld", empty: "Leeres Feld" };

      const info = document.createElement("div");
      info.className = "lg-cell-info";
      const turnBar = document.createElement("div");
      turnBar.className = "lg-turn";
      const hud = document.createElement("div");
      hud.className = "lg-hud";
      root.append(info, turnBar, hud);

      let st = null;        // Spielstand (beim Host die Wahrheit, sonst die letzte Kopie)
      let picked = null;    // ausgewählter eigener Dorfbewohner (id)
      let buying = false;   // Feld für neuen Dorfbewohner wird gewählt
      const drawn = new Set();

      const nameOf = (email) => ctx.players.find((p) => p.email === email)?.name || email;
      const slotOf = (email) => SLOTS[st.players[email]?.slot ?? 0];
      const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
      const myTurn = () => !!st && st.turn === ctx.me.email;
      const canAct = () => myTurn() && st.actions > 0;
      const isUsed = (id) => !!st && st.used.includes(id);

      function clearPick() {
        picked = null;
        buying = false;
        board.select(null);
      }

      function render() {
        for (const id of drawn) board.remove(id);
        drawn.clear();
        if (!st) {
          turnBar.textContent = "Spielstand wird geladen …";
          hud.innerHTML = "";
          return;
        }
        for (const p of st.pieces) {
          const g = board.place(board.cell(p.col, p.row), ART[p.kind](slotOf(p.owner)), p.id);
          const used = p.kind === "villager" && p.owner === st.turn && isUsed(p.id);
          if (used) g.classList.add("lg-used");
          g.insertAdjacentHTML("afterbegin", `<title>${LABEL[p.kind]} von ${esc(nameOf(p.owner))}${used ? " (in diesem Zug schon dran)" : ""}</title>`);
          drawn.add(p.id);
        }
        const mine = myTurn();
        const slot = st.turn ? slotOf(st.turn) : null;
        turnBar.classList.toggle("lg-mine", mine);
        turnBar.style.setProperty("--turn", slot ? slot.color : "#999");
        const left = `<span class="lg-actions">${"●".repeat(st.actions)}<i>${"●".repeat(ACTIONS - st.actions)}</i> ${st.actions}/${ACTIONS} Aktionen</span>`;
        const head = !st.turn ? "" : mine
          ? `<b>Du bist am Zug</b> ${left}`
          : `<b>${esc(nameOf(st.turn))}</b> ist am Zug ${left}`;
        const chips = st.order.map((e) => {
          const s = slotOf(e);
          const me = e === ctx.me.email ? " (du)" : "";
          return `<span class="lg-chip${e === st.turn ? " lg-now" : ""}" style="--c:${s.color}">${esc(nameOf(e))}${me}</span>`;
        }).join("");
        turnBar.innerHTML = `<div class="lg-turn-head">${head}<span class="lg-round">Runde ${st.round}</span></div>`
          + `<div class="lg-chips">${chips}</div>`;

        // Inventar und Knöpfe unten
        const inv = st.inv[ctx.me.email] || {};
        const items = RES.map((r) => `<span class="lg-res${inv[r] ? "" : " lg-zero"}" title="${RES_NAME[r]}">`
          + `<svg viewBox="-1.15 -1.15 2.4 2.4"><use href="#lg-tile-${r}"/></svg><b>${inv[r] || 0}</b><small>${RES_NAME[r]}</small></span>`).join("");
        const afford = canAfford(inv, BUY_COST);
        hud.innerHTML = `<div class="lg-inv">${items}</div>`
          + `<div class="lg-btns">`
          + `<button class="lg-btn lg-buy${buying ? " lg-on" : ""}" ${canAct() && afford ? "" : "disabled"} title="Neuer Dorfbewohner an deiner Hütte">+ Dorfbewohner <small>1 Fleisch</small></button>`
          + `<button class="lg-btn lg-end" ${mine ? "" : "disabled"}>Zug beenden</button>`
          + `</div>`;
        hud.querySelector(".lg-buy").onclick = startBuy;
        hud.querySelector(".lg-end").onclick = () => send({ a: "end" });

        // Hervorhebungen nur halten, solange sie noch gelten
        const p = picked && st.pieces.find((x) => x.id === picked);
        if (!canAct() || (picked && (!p || isUsed(p.id)))) picked = null;
        if (!canAct() || !afford) buying = false;
        board.highlight(picked ? reachable(board, st, p) : [], "lg-reach");
        board.highlight(picked ? collectable(board, p) : [], "lg-collect");
        board.highlight(buying ? spawnCells(board, st, ctx.me.email) : [], "lg-spawn");
        if (!picked && !buying && board.selected && pieceAt(st, board.selected.col, board.selected.row)?.owner === ctx.me.email) board.select(null);
      }

      function startBuy() {
        if (!canAct()) return;
        if (!canAfford(st.inv[ctx.me.email], BUY_COST)) { info.textContent = "Dafür brauchst du 1 Fleisch."; return; }
        const free = spawnCells(board, st, ctx.me.email);
        if (!free.length) { info.textContent = "Rund um deine Hütte ist kein Feld frei."; return; }
        picked = null;
        buying = !buying;
        const hut = st.pieces.find((x) => x.kind === "hut" && x.owner === ctx.me.email);
        board.select(buying ? board.cell(hut.col, hut.row) : null);
        info.textContent = buying ? "Neuer Dorfbewohner: wähle ein grün markiertes Feld an deiner Hütte" : "";
        render();
      }

      // Host: Stand an alle (oder einen) schicken
      const broadcast = (to) => ctx.send({ t: "state", state: st }, to);

      function hostInit() {
        if (!st) st = { players: {}, order: [], pieces: [], turn: null, round: 1 };
        normalize(st);
        syncPlayers(board, st, ctx.players);
        render();
        broadcast();
      }

      const offMsg = ctx.onMessage((data, from) => {
        if (!data || typeof data !== "object") return;
        if (ctx.isHost) {
          if (data.t === "hello") broadcast(from);
          else if (data.t === "move" && st) {
            const err = applyMove(board, st, from, data);
            if (err) ctx.send({ t: "error", message: err }, from);
            render();
            broadcast();
          } else if (data.t === "state" && !st) {
            // Host gewechselt: letzten Stand übernehmen
            st = data.state;
            hostInit();
          }
        } else if (data.t === "state" && from === ctx.host) {
          st = normalize(data.state);
          render();
        } else if (data.t === "error") {
          info.textContent = data.message;
        }
      });

      const offPlayers = ctx.onPlayers(() => {
        if (ctx.isHost) hostInit();
        else render();
      });

      // Aktion ausführen (Host) bzw. an den Host schicken
      function send(move) {
        clearPick();
        info.textContent = "";
        if (ctx.isHost) {
          const err = applyMove(board, st, ctx.me.email, move);
          if (err) info.textContent = err;
          render();
          broadcast();
        } else {
          ctx.send({ t: "move", ...move }, ctx.host);
          render();
        }
      }

      board.on("click", (c) => {
        if (!st) return;
        const p = pieceAt(st, c.col, c.row);
        const mine = myTurn();

        // Feld für den gekauften Dorfbewohner?
        if (buying && canAct()) {
          if (has(spawnCells(board, st, ctx.me.email), c.col, c.row)) return send({ a: "buy", col: c.col, row: c.row });
          if (!(p && p.kind === "hut" && p.owner === ctx.me.email)) { buying = false; }
        }

        // Ziel für den ausgewählten Dorfbewohner: laufen oder einsammeln
        if (picked && canAct()) {
          const me = st.pieces.find((x) => x.id === picked);
          if (me && !p && has(reachable(board, st, me), c.col, c.row)) return send({ a: "walk", id: picked, col: c.col, row: c.row });
          if (me && has(collectable(board, me), c.col, c.row)) return send({ a: "collect", id: picked, col: c.col, row: c.row });
        }

        // Nicht am Zug: eigene Figuren sind gesperrt
        if (p && p.owner === ctx.me.email && !mine) {
          clearPick();
          info.textContent = st.turn ? `${nameOf(st.turn)} ist am Zug – du kannst gerade nichts machen.` : "";
          render();
          return;
        }

        // Eigene Hütte anklicken = Dorfbewohner kaufen
        if (p && p.kind === "hut" && p.owner === ctx.me.email && mine) return startBuy();

        // Eigenen Dorfbewohner anklicken = auswählen (nochmal = abwählen)
        if (p && p.kind === "villager" && p.owner === ctx.me.email && mine && picked !== p.id) {
          buying = false;
          if (st.actions <= 0) info.textContent = "Du hast keine Aktionen mehr – beende deinen Zug.";
          else if (isUsed(p.id)) info.textContent = "Dieser Dorfbewohner war in diesem Zug schon dran.";
          else {
            picked = p.id;
            board.select(c);
            info.textContent = "Dorfbewohner: blau = laufen, gold = einsammeln";
          }
          render();
          return;
        }

        clearPick();
        const same = board.selected === c;
        board.select(same ? null : c);
        info.textContent = same ? ""
          : p ? `${LABEL[p.kind]} von ${nameOf(p.owner)}`
          : c.kind === "tile" ? NAMES[c.type] : KIND[c.kind];
        render();
      });

      if (ctx.isHost) hostInit();
      else {
        render();
        ctx.send({ t: "hello" }, ctx.host);
      }

      return () => {
        offMsg();
        offPlayers();
        board.destroy();
        info.remove();
        turnBar.remove();
        hud.remove();
      };
    },
  };
})();
