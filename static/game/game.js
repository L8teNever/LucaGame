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
      if (st.turn === e) st.turn = nextTurn(st, e);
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
      if (spawn) st.pieces.push({ id: `villager-${e}`, kind: "villager", owner: e, col: spawn.col, row: spawn.row });
    }
    // Reihenfolge immer nach Ecke (Rot, Blau, Grün, Gelb)
    st.order.sort((a, b) => st.players[a].slot - st.players[b].slot);
    if (!st.turn || !st.players[st.turn]) st.turn = st.order[0] || null;
  }

  const dist = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);

  function nextTurn(st, from) {
    if (!st.order.length) return null;
    const i = st.order.indexOf(from);
    const next = st.order[(i + 1) % st.order.length];
    if (i === st.order.length - 1 || i < 0) st.round += 1;
    return next;
  }

  // Zug prüfen und ausführen. Gibt eine Fehlermeldung oder null zurück.
  function applyMove(board, st, who, { id, col, row }) {
    if (st.turn !== who) return "Du bist nicht am Zug.";
    const p = st.pieces.find((x) => x.id === id);
    if (!p || p.owner !== who || p.kind !== "villager") return "Das ist nicht dein Dorfbewohner.";
    if (!reachable(board, st, p).some((c) => c.col === col && c.row === row)) return "Dahin kann er nicht laufen.";
    p.col = col;
    p.row = row;
    st.turn = nextTurn(st, who);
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
      root.append(info, turnBar);

      let st = null;        // Spielstand (beim Host die Wahrheit, sonst die letzte Kopie)
      let picked = null;    // ausgewählter eigener Dorfbewohner (id)
      const drawn = new Set();

      const nameOf = (email) => ctx.players.find((p) => p.email === email)?.name || email;
      const slotOf = (email) => SLOTS[st.players[email]?.slot ?? 0];

      function render() {
        for (const id of drawn) board.remove(id);
        drawn.clear();
        if (!st) {
          turnBar.textContent = "Spielstand wird geladen …";
          return;
        }
        for (const p of st.pieces) {
          const g = board.place(board.cell(p.col, p.row), ART[p.kind](slotOf(p.owner)), p.id);
          g.insertAdjacentHTML("afterbegin", `<title>${LABEL[p.kind]} von ${nameOf(p.owner)}</title>`);
          drawn.add(p.id);
        }
        const mine = st.turn === ctx.me.email;
        const slot = st.turn ? slotOf(st.turn) : null;
        const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
        turnBar.classList.toggle("lg-mine", mine);
        turnBar.style.setProperty("--turn", slot ? slot.color : "#999");
        const head = !st.turn ? "" : mine
          ? `<b>Du bist am Zug</b> · klick deinen Dorfbewohner an`
          : `<b>${esc(nameOf(st.turn))}</b> ist am Zug · warte, bis du dran bist`;
        const chips = st.order.map((e) => {
          const s = slotOf(e);
          const me = e === ctx.me.email ? " (du)" : "";
          return `<span class="lg-chip${e === st.turn ? " lg-now" : ""}" style="--c:${s.color}">${esc(nameOf(e))}${me}</span>`;
        }).join("");
        turnBar.innerHTML = `<div class="lg-turn-head">${head}<span class="lg-round">Runde ${st.round}</span></div>`
          + `<div class="lg-chips">${chips}</div>`;

        // Auswahl nur halten, solange sie noch gilt
        const p = picked && st.pieces.find((x) => x.id === picked);
        if (!p || !mine) {
          picked = null;
          board.highlight([], "lg-reach");
        } else {
          board.highlight(reachable(board, st, p), "lg-reach");
        }
      }

      // Host: Stand an alle (oder einen) schicken
      const broadcast = (to) => ctx.send({ t: "state", state: st }, to);

      function hostInit() {
        if (!st) st = { players: {}, order: [], pieces: [], turn: null, round: 1 };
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
          st = data.state;
          render();
        } else if (data.t === "error") {
          info.textContent = data.message;
        }
      });

      const offPlayers = ctx.onPlayers(() => {
        if (ctx.isHost) hostInit();
        else render();
      });

      function tryMove(cell) {
        const move = { id: picked, col: cell.col, row: cell.row };
        picked = null;
        board.select(null);
        info.textContent = "";
        if (ctx.isHost) {
          const err = applyMove(board, st, ctx.me.email, move);
          if (err) info.textContent = err;
          render();
          broadcast();
        } else {
          ctx.send({ t: "move", ...move }, ctx.host);
        }
      }

      board.on("click", (c) => {
        if (!st) return;
        const p = pieceAt(st, c.col, c.row);
        const myTurn = st.turn === ctx.me.email;

        // Zielfeld für den ausgewählten Dorfbewohner?
        if (picked && myTurn && !p) {
          const me = st.pieces.find((x) => x.id === picked);
          if (me && reachable(board, st, me).includes(c)) return tryMove(c);
        }

        // Nicht am Zug: eigene Figuren sind gesperrt
        if (p && p.owner === ctx.me.email && !myTurn) {
          picked = null;
          board.select(null);
          info.textContent = st.turn ? `${nameOf(st.turn)} ist am Zug – du kannst gerade nichts bewegen.` : "";
          render();
          return;
        }

        // Eigenen Dorfbewohner anklicken = auswählen (nochmal = abwählen)
        if (p && p.kind === "villager" && p.owner === ctx.me.email && myTurn && picked !== p.id) {
          picked = p.id;
          board.select(c);
          info.textContent = "Dorfbewohner: wähle ein blau markiertes Feld";
          render();
          return;
        }

        picked = null;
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
      };
    },
  };
})();
