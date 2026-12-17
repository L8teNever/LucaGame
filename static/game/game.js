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
  const icon = (slot, inner, w = 1.6) => `${frame(slot)}
      <g transform="scale(${R / 20})" fill="none" stroke="${slot.color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round">${inner}</g>`;

  const ART = {
    hut: (s) => icon(s, `
        <path d="M-9 -1 L0 -9 L9 -1" />
        <path d="M-6.5 -3 V8 H6.5 V-3" fill="${s.light}"/>
        <path d="M-2.5 8 V2.5 H2.5 V8" fill="#fff"/>`),
    // Dorf: zwei Häuser, das hintere größer
    village: (s) => icon(s, `
        <path d="M-10 0 L-3 -8 L4 0" />
        <path d="M-8 -1.5 V8 H2 V-1.5" fill="${s.light}"/>
        <path d="M-4.5 8 V3.5 H-1.5 V8" fill="#fff"/>
        <path d="M1 3 L5.5 -2 L10 3" />
        <path d="M2.5 2 V8 H8.5 V2" fill="${s.color}" fill-opacity=".25"/>
        <path d="M0 -12 V-8 M0 -12 L3 -11 L0 -10" stroke-width="1.2"/>`, 1.5),
    // Kaserne: Turm mit Zinnen und gekreuzten Schwertern
    barracks: (s) => icon(s, `
        <path d="M-8 8 V-6 H-5 V-3 H-2 V-6 H2 V-3 H5 V-6 H8 V8 Z" fill="${s.light}"/>
        <path d="M-2.5 8 V3 Q0 0 2.5 3 V8" fill="#fff"/>
        <path d="M-5 -1 L5 -11 M5 -1 L-5 -11" stroke-width="1.3"/>`, 1.5),
    // Marktplatz: Stand mit gestreiftem Dach
    marketplace: (s) => icon(s, `
        <path d="M-9.5 -3 L-7.5 -9 H7.5 L9.5 -3 Z" fill="${s.color}" fill-opacity=".3"/>
        <path d="M-3.5 -9 L-4 -3 M0 -9 V-3 M3.5 -9 L4 -3" stroke-width="1.2"/>
        <path d="M-7.5 -3 V8 M7.5 -3 V8"/>
        <path d="M-9.5 3 H9.5 V8 H-9.5 Z" fill="${s.light}"/>
        <circle cx="-3" cy="0.5" r="1.6" fill="${s.color}"/><circle cx="1.5" cy="0.5" r="1.6" fill="#fff"/>`, 1.5),
    // Mauer: Steinreihen mit Zinnen
    wall: (s) => icon(s, `
        <path d="M-10 -4 H-6.5 V-8 H-2 V-4 H2 V-8 H6.5 V-4 H10 V8 H-10 Z" fill="${s.light}"/>
        <path d="M-10 0 H10 M-10 4 H10 M-4 -4 V0 M4 -4 V0 M0 0 V4 M-6.5 4 V8 M6.5 4 V8" stroke-width="1.1"/>`, 1.5),
    // Stadt: drei Türme
    city: (s) => icon(s, `
        <path d="M-10 8 V-2 H-8.5 V-4 H-6.5 V-2 H-4 V8" fill="${s.light}"/>
        <path d="M-4 8 V-8 H-2.5 V-10.5 H2.5 V-8 H4 V8" fill="${s.color}" fill-opacity=".3"/>
        <path d="M4 8 V-2 H6.5 V-4 H8.5 V-2 H10 V8" fill="${s.light}"/>
        <path d="M-1.3 8 V4 Q0 2.4 1.3 4 V8" fill="#fff"/>
        <path d="M0 -10.5 V-13 L3 -12 L0 -11" stroke-width="1.1"/>`, 1.5),
    villager: (s) => icon(s, `
        <path d="M-8.5 9 Q-8.5 0 0 0 Q8.5 0 8.5 9 Z" fill="${s.light}"/>
        <circle cx="0" cy="-5" r="3.6" fill="#fff"/>
        <path d="M-3.8 -6.2 Q0 -11 3.8 -6.2 Z" fill="${s.color}"/>
        <path d="M-6 -6.2 H6" fill="none"/>`, 1.5),
    // Fußsoldat: Helm, Schild und Schwert
    soldier: (s) => icon(s, `
        <path d="M-7.5 9 Q-7.5 0 0 0 Q7.5 0 7.5 9 Z" fill="${s.light}"/>
        <circle cx="0" cy="-5" r="3.6" fill="#fff"/>
        <path d="M-4.2 -5 Q-4.2 -10.5 0 -10.5 Q4.2 -10.5 4.2 -5 Z" fill="${s.color}"/>
        <path d="M0 -10.5 V-12.5"/>
        <path d="M-9.5 1.5 H-3.5 V6 Q-6.5 9.5 -9.5 6 Z" fill="${s.color}" fill-opacity=".35"/>
        <path d="M7 -9 V5 M5 3 H9" stroke-width="1.4"/>`, 1.5),
  };
  const LABEL = {
    hut: "Hütte", village: "Dorf", barracks: "Kaserne", marketplace: "Marktplatz", wall: "Mauer", city: "Stadt",
    villager: "Dorfbewohner", soldier: "Fußsoldat",
  };

  // ---------- Regeln ----------
  const ACTIONS = 5; // Aktionen pro Zug
  const AUTO_END = 10; // Sekunden, bis ein Zug ohne mögliche Aktion von selbst endet
  const RES = ["weizen", "holz", "schafe", "lehm", "stein", "eisen"];
  const RES_NAME = { weizen: "Weizen", holz: "Holz", schafe: "Fleisch", lehm: "Lehm", stein: "Stein", eisen: "Eisen" };
  const AGES = ["Hüttenzeitalter", "Dörferzeitalter", "Städtezeitalter"];

  // Gebäude: ein Dorfbewohner baut sie auf ein freies Feld neben sich.
  // Bauen kostet nur Rohstoffe, keine Aktion. age = nötiges Zeitalter,
  // once = höchstens eins, hp = Haltbarkeit (jeder Treffer eines Fußsoldaten zieht 1 ab).
  const BUILDINGS = {
    village: { cost: { holz: 2, stein: 1 }, age: 0, once: true, hp: 6 },
    barracks: { cost: { holz: 2, stein: 1, lehm: 1, eisen: 1 }, age: 1, hp: 5 },
    marketplace: { cost: { holz: 2, stein: 1, lehm: 1, eisen: 1 }, age: 1, once: true, hp: 4 },
    wall: { cost: { stein: 2 }, age: 1, hp: 8 },
    city: { cost: { holz: 4, stein: 2, eisen: 2 }, age: 1, once: true, hp: 10 },
  };
  const HP = { hut: 5, ...Object.fromEntries(Object.entries(BUILDINGS).map(([k, b]) => [k, b.hp])) };
  // Einheiten: werden neben einem passenden eigenen Gebäude gekauft.
  // Kaufen kostet nur Rohstoffe, keine Aktion. Neue Einheiten sind erst im nächsten Zug dran.
  const UNITS = {
    villager: { cost: { schafe: 1 }, from: ["hut", "village", "city"] },
    soldier: { cost: { schafe: 1, eisen: 1 }, from: ["barracks"] },
  };
  // Karten gibt es am Marktplatz. Noch ohne Wirkung (Platzhalter für spätere Boosts).
  const CARD = { cost: { eisen: 2, lehm: 1 } };
  const costText = (cost) => Object.entries(cost).map(([r, n]) => `${n} ${RES_NAME[r]}`).join(" · ");

  const pieceAt = (st, col, row) => st.pieces.find((p) => p.col === col && p.row === row) || null;
  const has = (list, col, row) => list.some((c) => c.col === col && c.row === row);
  const canAfford = (inv, cost) => Object.entries(cost).every(([r, n]) => (inv?.[r] || 0) >= n);
  const pay = (inv, cost) => { for (const [r, n] of Object.entries(cost)) inv[r] -= n; };
  const isUnit = (p) => p.kind === "villager" || p.kind === "soldier";
  const isBuilding = (p) => p.kind in HP;

  // Das Zeitalter hängt an den stehenden Gebäuden: Stadt -> Städte, Dorf -> Dörfer, sonst Hütten.
  // Wird das Dorf zerstört, fällt man zurück: Kaserne, Marktplatz und Karten ruhen, bis wieder eins steht.
  function ageOf(st, who) {
    const own = st.pieces.filter((p) => p.owner === who);
    return own.some((p) => p.kind === "city") ? 2 : own.some((p) => p.kind === "village") ? 1 : 0;
  }
  // Arbeitet das Gebäude gerade (Kaserne/Marktplatz nur mit Dorf)?
  // Mauern stehen einfach und halten auch ohne Dorf.
  const works = (st, b) => b.kind === "wall" || ageOf(st, b.owner) >= (BUILDINGS[b.kind]?.age || 0);
  const needAge = (age) => (age >= 2 ? "Dafür brauchst du eine Stadt." : "Dafür brauchst du ein Dorf.");

  // Wüste: ein abgeerntetes Rohstoff-Plättchen. Man kann darüber laufen,
  // aber dort nichts bauen oder hinstellen und nichts mehr einsammeln.
  const isDesert = (st, c) => !!c && c.kind === "tile" && (st.desert || []).includes(`${c.col},${c.row}`);

  // Begehbar: leere Felder und Wüste ohne Gebäude/Figur. Rohstoff-Plättchen,
  // Markt und graue Felder sind gesperrt.
  function walkable(board, st, col, row) {
    const c = board.cell(col, row);
    return !!c && (c.kind === "empty" || isDesert(st, c)) && !pieceAt(st, col, row);
  }
  // Bebaubar: nur leere Felder ohne Gebäude/Figur (keine Wüste)
  function placeable(board, st, col, row) {
    const c = board.cell(col, row);
    return !!c && c.kind === "empty" && !pieceAt(st, col, row);
  }
  const around = (board, p, ok) => board.neighbors(board.cell(p.col, p.row)).filter(ok);
  const freeAround = (board, st, p) => around(board, p, (c) => walkable(board, st, c.col, c.row));
  const placeAround = (board, st, p) => around(board, p, (c) => placeable(board, st, c.col, c.row));

  // Was eine Figur in diesem Zug noch darf
  const canWalk = (st, p) => isUnit(p) && !st.used.includes(p.id) && !st.moved.includes(p.id);
  const reachable = (board, st, p) => (canWalk(st, p) ? freeAround(board, st, p) : []);
  const collectable = (board, st, p) =>
    p.kind === "villager" && canWalk(st, p) ? board.neighbors(board.cell(p.col, p.row)).filter((c) => c.kind === "tile" && !isDesert(st, c)) : [];
  // Gegnerische Dorfbewohner und Gebäude direkt neben einem Fußsoldaten
  function targets(board, st, p) {
    if (p.kind !== "soldier" || st.used.includes(p.id)) return [];
    return board.neighbors(board.cell(p.col, p.row))
      .map((c) => pieceAt(st, c.col, c.row))
      .filter((t) => t && t.owner !== p.owner && (t.kind === "villager" || isBuilding(t)));
  }

  // Freie Felder, auf die eine gekaufte Einheit kann
  function spawnCells(board, st, who, unit) {
    const out = [];
    for (const b of st.pieces) {
      if (b.owner !== who || !UNITS[unit].from.includes(b.kind) || !works(st, b)) continue;
      for (const c of placeAround(board, st, b)) if (!out.includes(c)) out.push(c);
    }
    return out;
  }

  function buildable(st, who, kind) {
    const b = BUILDINGS[kind];
    if (ageOf(st, who) < b.age) return `Erst im ${AGES[b.age]}. ${needAge(b.age)}`;
    if (b.once && st.pieces.some((p) => p.owner === who && p.kind === kind)) return `Du hast schon ${kind === "marketplace" ? "einen" : kind === "city" ? "eine" : "ein"} ${LABEL[kind]}.`;
    return null;
  }
  function buyable(st, who, unit) {
    const from = st.pieces.filter((p) => p.owner === who && UNITS[unit].from.includes(p.kind));
    if (!from.length) return unit === "soldier" ? "Dafür brauchst du eine Kaserne." : "Dafür brauchst du eine Hütte oder ein Dorf.";
    if (!from.some((b) => works(st, b))) return "Ohne Dorf bildet die Kaserne nicht aus.";
    return null;
  }
  function cardable(st, who) {
    const m = st.pieces.filter((p) => p.owner === who && p.kind === "marketplace");
    if (!m.length) return "Dafür brauchst du einen Marktplatz.";
    if (!m.some((b) => works(st, b))) return "Ohne Dorf hat der Marktplatz zu.";
    return null;
  }

  // Fehlende Felder in alten Spielständen ergänzen
  function normalize(st) {
    st.actions ??= ACTIONS;
    st.used ??= [];
    st.moved ??= [];
    st.inv ??= {};
    st.nextId ??= 1;
    st.news ??= { n: 0, text: "" };
    st.desert ??= [];
    st.turnNo ??= 1;
    st.stuck ??= null;
    st.cards ??= {};
    for (const e of st.order) {
      st.cards[e] ??= [];
      st.inv[e] ??= {};
      for (const r of RES) st.inv[e][r] ??= 0;
    }
    for (const p of st.pieces) {
      if (p.kind === "villager" && !/-\d+$/.test(p.id)) p.id += "-0";
      if (isBuilding(p)) p.hp ??= HP[p.kind];
    }
    return st;
  }

  function startTurn(st, who) {
    st.turn = who;
    st.turnNo = (st.turnNo || 0) + 1;
    st.actions = ACTIONS;
    st.used = [];
    st.moved = [];
  }

  // Spieler hinzufügen/entfernen, sodass der Stand zur Lobby passt.
  function syncPlayers(board, st, members) {
    const emails = members.map((m) => m.email);
    const removed = st.order.filter((e) => !emails.includes(e));
    for (const e of removed) {
      if (st.turn === e) startTurn(st, nextTurn(st, e));
      st.order = st.order.filter((x) => x !== e);
      st.pieces = st.pieces.filter((p) => p.owner !== e);
      delete st.players[e];
      delete st.inv?.[e];
      delete st.cards?.[e];
    }
    for (const e of emails) {
      if (st.players[e]) continue;
      const used = Object.values(st.players).map((p) => p.slot);
      const slot = SLOTS.findIndex((_, i) => !used.includes(i));
      if (slot < 0) continue; // voll
      st.players[e] = { slot };
      st.order.push(e);
      const [hc, hr] = SLOTS[slot].corner;
      st.pieces.push({ id: `hut-${e}`, kind: "hut", owner: e, col: hc, row: hr, hp: HP.hut });
      // Dorfbewohner direkt neben die Hütte, auf das freie Feld Richtung Mitte
      const mid = board.center(board.cell((COLS - 1) / 2, (ROWS - 1) / 2) || board.cell(12, 12));
      const spawn = board.neighbors(board.cell(hc, hr))
        .filter((c) => placeable(board, st, c.col, c.row))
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

  // Ereignis, das alle als Meldung sehen
  function news(st, text) {
    st.news = { n: (st.news?.n || 0) + 1, text };
  }

  // Fußsoldat greift an: Dorfbewohner sterben sofort, Gebäude verlieren 1 Haltbarkeit
  function hit(st, soldier, t) {
    st.used.push(soldier.id);
    st.actions -= 1;
    const by = st.names?.[soldier.owner] || soldier.owner, of = st.names?.[t.owner] || t.owner;
    if (!isBuilding(t)) {
      st.pieces = st.pieces.filter((x) => x.id !== t.id);
      news(st, `${LABEL.soldier} von ${by} hat einen ${LABEL.villager} von ${of} getötet.`);
      return;
    }
    t.hp = (t.hp ?? HP[t.kind]) - 1;
    if (t.hp > 0) return news(st, `${by} greift ${LABEL[t.kind]} von ${of} an – Haltbarkeit noch ${t.hp}/${HP[t.kind]}.`);
    const before = ageOf(st, t.owner);
    st.pieces = st.pieces.filter((x) => x.id !== t.id);
    const age = ageOf(st, t.owner);
    news(st, `${LABEL[t.kind]} von ${of} wurde zerstört!` + (age < before
      ? ` ${of} ist zurück im ${AGES[age]}${age < 1 ? " – Kaserne, Marktplatz und Karten ruhen, bis wieder ein Dorf steht" : ""}.`
      : ""));
  }

  // ---------- Richtungen (Sechseck, Spalten versetzt) ----------
  // Reihenfolge: oben, unten, links oben, links unten, rechts oben, rechts unten
  const DIRS = {
    even: [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]],
    odd: [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]],
  };
  const DIR_NAME = ["nach oben", "nach unten", "nach links oben", "nach links unten", "nach rechts oben", "nach rechts unten"];
  const DIR_DEG = [0, 180, -60, -120, 60, 120]; // Pfeil-Drehung je Richtung
  const stepCell = (board, p, d) => {
    const [dc, dr] = (p.col % 2 === 0 ? DIRS.even : DIRS.odd)[d];
    return board.cell(p.col + dc, p.row + dr) || null;
  };
  const dirOf = (board, p, c) => [0, 1, 2, 3, 4, 5].find((d) => stepCell(board, p, d) === c) ?? -1;
  // Welche der Figuren kann in Richtung d einen Schritt gehen (vordere zuerst)?
  function groupOrder(board, st, units, d) {
    const mid = board.cell(12, 12), n = stepCell(board, mid, d);
    const [mx, my] = board.center(mid), [nx, ny] = board.center(n);
    const dot = (p) => { const [x, y] = board.center(board.cell(p.col, p.row)); return x * (nx - mx) + y * (ny - my); };
    return [...units].sort((a, b) => dot(b) - dot(a));
  }
  // Einfache Vorschau ohne Kettenbewegung (für die Knöpfe)
  const groupCanGo = (board, st, units, d) =>
    units.some((p) => { const t = stepCell(board, p, d); return t && has(reachable(board, st, p), t.col, t.row); })
    || units.some((p) => { const t = stepCell(board, p, d); return t && units.some((u) => u.col === t.col && u.row === t.row) && canWalk(st, p); });

  // Figur einen Schritt laufen lassen (Prüfung vorher). Fußsoldaten greifen danach ggf. an.
  function walkStep(board, st, p, col, row) {
    // Letzte Absicherung: nur ein Schritt auf ein direkt benachbartes, freies, begehbares Feld
    if (!canWalk(st, p) || !has(freeAround(board, st, p), col, row)) return false;
    p.col = col;
    p.row = row;
    st.actions -= 1;
    if (p.kind === "soldier") {
      // Nach dem Laufen schaut er sich um: genau ein Gegner -> sofort angreifen,
      // mehrere -> der Spieler wählt, keiner -> fertig
      const t = targets(board, st, p);
      if (t.length === 1 && st.actions > 0) hit(st, p, t[0]);
      else if (t.length > 1 && st.actions > 0) st.moved.push(p.id);
      else st.used.push(p.id);
    } else st.used.push(p.id);
    return true;
  }

  // Kann der Spieler in diesem Zug überhaupt noch etwas machen?
  // (laufen, einsammeln, angreifen, kaufen oder bauen)
  function canAct(board, st, who) {
    if (!who || st.turn !== who || !st.players[who]) return false;
    const inv = st.inv[who] || {};
    const own = st.pieces.filter((p) => p.owner === who);
    if (st.actions > 0 && own.some((p) => reachable(board, st, p).length || collectable(board, st, p).length || targets(board, st, p).length))
      return true;
    for (const [u, def] of Object.entries(UNITS))
      if (!buyable(st, who, u) && canAfford(inv, def.cost) && spawnCells(board, st, who, u).length) return true;
    if (!cardable(st, who) && canAfford(inv, CARD.cost)) return true;
    for (const [k, def] of Object.entries(BUILDINGS))
      if (!buildable(st, who, k) && canAfford(inv, def.cost) && own.some((p) => p.kind === "villager" && placeAround(board, st, p).length)) return true;
    return false;
  }

  // Aktion prüfen und ausführen. Gibt eine Fehlermeldung oder null zurück.
  //   { a: "walk",    id, col, row }        Figur ein Feld weit laufen lassen (1 Aktion)
  //   { a: "collect", id, col, row }        Dorfbewohner sammelt vom Nachbar-Plättchen (1 Aktion)
  //   { a: "attack",  id, target }          Fußsoldat tötet einen Dorfbewohner daneben (1 Aktion)
  //   { a: "buy",     unit, col, row }      Einheit kaufen (keine Aktion)
  //   { a: "build",   kind, id, col, row }  Dorfbewohner baut daneben ein Gebäude (keine Aktion)
  //   { a: "group",   ids, dir }            mehrere Figuren je einen Schritt in Richtung dir (je 1 Aktion)
  //   { a: "card",    id }                  am Marktplatz id eine Karte kaufen (keine Aktion)
  //   { a: "end" }                          Zug beenden
  function applyMove(board, st, who, m) {
    if (st.turn !== who) return "Du bist nicht am Zug.";
    const inv = st.inv[who];

    if (m.a === "end") {
      startTurn(st, nextTurn(st, who));
      return null;
    }

    if (m.a === "buy") {
      const u = UNITS[m.unit];
      if (!u) return "Unbekannte Einheit.";
      const why = buyable(st, who, m.unit);
      if (why) return why;
      if (!canAfford(inv, u.cost)) return `Dafür brauchst du ${costText(u.cost)}.`;
      if (!has(spawnCells(board, st, who, m.unit), m.col, m.row)) return "Dort kann er nicht hin.";
      pay(inv, u.cost);
      const id = `${m.unit}-${who}-${st.nextId++}`;
      st.pieces.push({ id, kind: m.unit, owner: who, col: m.col, row: m.row });
      st.used.push(id); // der Neue ist erst im nächsten Zug dran
      return null;
    }

    if (m.a === "card") {
      const b = st.pieces.find((x) => x.id === m.id);
      if (!b || b.owner !== who || b.kind !== "marketplace") return "Das ist nicht dein Marktplatz.";
      if (!works(st, b)) return "Ohne Dorf hat der Marktplatz zu.";
      if (!canAfford(inv, CARD.cost)) return `Dafür brauchst du ${costText(CARD.cost)}.`;
      pay(inv, CARD.cost);
      st.cards[who].push({ id: `card-${st.nextId++}` });
      return null;
    }

    if (m.a === "group") {
      if (!Number.isInteger(m.dir) || m.dir < 0 || m.dir > 5) return "Unbekannte Richtung.";
      const units = [...new Set(Array.isArray(m.ids) ? m.ids : [])]
        .map((id) => st.pieces.find((x) => x.id === id))
        .filter((x) => x && x.owner === who && isUnit(x));
      if (!units.length) return "Keine eigenen Figuren ausgewählt.";
      if (st.actions <= 0) return "Du hast keine Aktionen mehr.";
      let moved = 0;
      for (const p of groupOrder(board, st, units, m.dir)) {
        if (st.actions <= 0) break;
        const t = stepCell(board, p, m.dir);
        if (t && has(reachable(board, st, p), t.col, t.row)) { if (walkStep(board, st, p, t.col, t.row)) moved++; }
      }
      if (!moved) return `Keine der Figuren kann ${DIR_NAME[m.dir]} laufen.`;
      if (st.actions <= 0) startTurn(st, nextTurn(st, who));
      return null;
    }

    const p = st.pieces.find((x) => x.id === m.id);
    if (!p || p.owner !== who || !isUnit(p)) return "Das ist nicht deine Figur.";

    if (m.a === "build") {
      const b = BUILDINGS[m.kind];
      if (!b) return "Unbekanntes Gebäude.";
      if (p.kind !== "villager") return "Nur Dorfbewohner können bauen.";
      const why = buildable(st, who, m.kind);
      if (why) return why;
      if (!canAfford(inv, b.cost)) return `Dafür brauchst du ${costText(b.cost)}.`;
      if (!has(placeAround(board, st, p), m.col, m.row)) return "Bauen geht nur auf ein freies Feld direkt neben dem Dorfbewohner (nicht auf Wüste).";
      pay(inv, b.cost);
      const before = ageOf(st, who);
      st.pieces.push({ id: `${m.kind}-${who}-${st.nextId++}`, kind: m.kind, owner: who, col: m.col, row: m.row, hp: b.hp });
      const age = ageOf(st, who);
      if (age > before) news(st, `${st.names?.[who] || who} ist jetzt im ${AGES[age]}!`);
      return null;
    }

    // Ab hier kostet alles eine Aktion
    if (st.actions <= 0) return "Du hast keine Aktionen mehr.";
    if (st.used.includes(p.id)) return `Dieser ${LABEL[p.kind]} war in diesem Zug schon dran.`;

    if (m.a === "walk") {
      if (!has(reachable(board, st, p), m.col, m.row)) return "Dahin kann er nicht laufen.";
      if (!walkStep(board, st, p, m.col, m.row)) return "Dahin kann er nicht laufen.";
    } else if (m.a === "collect") {
      const c = board.cell(m.col, m.row);
      if (!c || !has(collectable(board, st, p), m.col, m.row)) return "Das Feld liegt nicht direkt neben ihm.";
      inv[c.type] = (inv[c.type] || 0) + 1;
      st.desert.push(`${c.col},${c.row}`); // abgeerntet -> Wüste
      st.used.push(p.id);
      st.actions -= 1;
    } else if (m.a === "attack") {
      const t = targets(board, st, p).find((x) => x.id === m.target);
      if (!t) return "Da ist kein Gegner direkt neben ihm.";
      hit(st, p, t);
    } else return "Unbekannte Aktion.";

    if (st.actions <= 0) startTurn(st, nextTurn(st, who));
    return null;
  }

  // ---------- Einbinden ----------
  window.LucaGame = {
    // Regeln ohne Oberfläche (für Tests)
    rules: { applyMove, syncPlayers, normalize, targets, reachable, spawnCells, freeAround, placeAround, collectable, canAct, stepCell, dirOf, ageOf, works },
    mount(root, ctx) {
      // Links das Spielfeld, rechts das Seitenpanel (Zug, Spieler, Rohstoffe, Bauen)
      root.classList.add("lg-wrap");
      const stage = document.createElement("div");
      const side = document.createElement("aside");
      side.className = "lg-side";
      root.append(stage, side);
      const board = window.LucaBoard.create(stage);
      const KIND = { market: "Markt", mark: "Graues Feld", empty: "Leeres Feld" };

      const info = document.createElement("div");
      info.className = "lg-cell-info";
      const turnBar = document.createElement("div");
      turnBar.className = "lg-turn";
      const hud = document.createElement("div");
      hud.className = "lg-hud";
      const menu = document.createElement("div");
      menu.className = "lg-menu";
      menu.hidden = true;
      stage.append(info, menu);
      side.append(turnBar, hud);

      let st = null;        // Spielstand (beim Host die Wahrheit, sonst die letzte Kopie)
      let picked = null;    // ausgewählte eigene Figur (id)
      let placing = null;   // { a: "buy"|"build", kind, from? } – Feld wird gerade gewählt
      let menuFor = null;   // id des Gebäudes, dessen Menü offen ist
      let group = [];       // Mehrfachauswahl (Strg+Klick): ids eigener Figuren
      let seenNews = -1;  // -1: alte Meldungen beim Laden nicht zeigen
      let stuckTimer = null, stuckKey = null; // Host: Timer fürs automatische Zugende
      const deadlines = new Map(); // Zugnummer -> Zeitpunkt (lokale Uhr), wann der Zug endet
      const drawn = new Set();
      const me = ctx.me.email;

      const nameOf = (email) => ctx.players.find((p) => p.email === email)?.name || email;
      const slotOf = (email) => SLOTS[st.players[email]?.slot ?? 0];
      const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
      const myTurn = () => !!st && st.turn === me;
      const pickedPiece = () => (picked && st?.pieces.find((x) => x.id === picked)) || null;

      function placeCells() {
        if (!placing) return [];
        if (placing.a === "buy") {
          // Aus dem angeklickten Gebäude, sonst aus irgendeinem passenden
          const b = placing.from && st.pieces.find((x) => x.id === placing.from);
          return b ? placeAround(board, st, b) : spawnCells(board, st, me, placing.kind);
        }
        const v = pickedPiece();
        return v ? placeAround(board, st, v) : [];
      }

      const groupPieces = () => group.map((id) => st?.pieces.find((x) => x.id === id)).filter(Boolean);

      function clearPick() {
        picked = null;
        placing = null;
        group = [];
        board.select(null);
      }

      const icon = (n, extra) => window.Icon?.(n, extra) || "";
      // Kosten als kleine Rohstoff-Symbole; fehlende rot
      const costIcons = (cost, inv = {}) => `<span class="lg-cost" title="${esc(costText(cost))}">`
        + Object.entries(cost).map(([r, n]) => `<span class="lg-c${(inv[r] || 0) < n ? " lg-short" : ""}">`
          + `<svg viewBox="-1.15 -1.15 2.4 2.4"><use href="#lg-tile-${r}"/></svg>${n}</span>`).join("") + "</span>";
      const button = (cls, label, cost, ok, lock, inv) =>
        `<button class="lg-btn lg-act ${cls}${placing && cls.split(" ")[1] === placing.kind ? " lg-on" : ""}" ${ok ? "" : "disabled"}${lock ? ` title="${esc(lock)}"` : ""}>`
        + `<span class="lg-act-ic">${icon(lock ? "lock" : "hammer")}</span><span class="lg-act-txt">${label}${cost ? costIcons(cost, inv) : ""}</span></button>`;

      function render() {
        for (const id of drawn) board.remove(id);
        drawn.clear();
        if (!st) {
          turnBar.innerHTML = `<div class="lg-sec-title">Spiel</div><div class="lg-muted">Spielstand wird geladen …</div>`;
          hud.innerHTML = "";
          return;
        }
        // Namen für Meldungen (der Host kennt sie aus der Lobby)
        if (ctx.isHost) st.names = Object.fromEntries(ctx.players.map((p) => [p.email, p.name]));
        if (seenNews < 0) seenNews = st.news?.n || 0;
        else if (st.news?.n > seenNews) {
          if (seenNews >= 0) info.textContent = st.news.text;
          seenNews = st.news.n;
        }

        // Abgeerntete Plättchen als Wüste zeichnen
        for (const c of board.cells.values()) if (c.kind === "tile") board.retile(c, isDesert(st, c) ? "wueste" : null);

        const mine = myTurn();
        // Auswahl nur halten, solange sie gilt
        const pp = pickedPiece();
        if (!mine || !pp || pp.owner !== me) picked = null;
        if (!mine) placing = null;
        if (placing?.a === "build" && !picked) placing = null;
        group = mine ? group.filter((id) => { const x = st.pieces.find((y) => y.id === id); return x && x.owner === me && canWalk(st, x); }) : [];

        for (const p of st.pieces) {
          const used = isUnit(p) && p.owner === st.turn && st.used.includes(p.id);
          let extra = used ? " (in diesem Zug schon dran)" : "", bar = "";
          const idle = isBuilding(p) && !works(st, p);
          if (isBuilding(p)) {
            const max = HP[p.kind], hp = p.hp ?? max;
            extra = ` · Haltbarkeit ${hp}/${max}` + (idle ? " · ruht (kein Dorf)" : "");
            if (hp < max) {
              const w = R * 1.3, f = hp / max;
              bar = `<g class="lg-hp"><rect x="${-w / 2}" y="${R * 0.58}" width="${w}" height="${R * 0.2}" rx="${R * 0.1}" fill="#1b1f27" stroke="#fff" stroke-width="${R * 0.04}"/>`
                + `<rect x="${-w / 2 + R * 0.04}" y="${R * 0.62}" width="${(w - R * 0.08) * f}" height="${R * 0.12}" rx="${R * 0.06}" fill="${f > 0.5 ? "#22c55e" : f > 0.25 ? "#f59e0b" : "#ef4444"}"/></g>`;
            }
          }
          const title = `<title>${LABEL[p.kind]} von ${esc(nameOf(p.owner))}${extra}</title>`;
          const g = board.place(board.cell(p.col, p.row), title + ART[p.kind](slotOf(p.owner)) + bar, p.id);
          if (used) g.classList.add("lg-used");
          if (idle) g.classList.add("lg-idle");
          drawn.add(p.id);
        }

        const slot = st.turn ? slotOf(st.turn) : null;
        turnBar.classList.toggle("lg-mine", mine);
        turnBar.style.setProperty("--turn", slot ? slot.color : "#999");
        const n = Math.max(0, st.actions);
        const pips = `<div class="lg-pips">${Array.from({ length: ACTIONS }, (_, i) => `<i${i < n ? " class=\"on\"" : ""}></i>`).join("")}</div>`;
        const head = !st.turn ? "" : mine ? "Du bist am Zug" : `${esc(nameOf(st.turn))} ist am Zug`;
        const rows = st.order.map((e) => {
          const s = slotOf(e);
          const now = e === st.turn;
          return `<li class="lg-pl${now ? " lg-now" : ""}" style="--c:${s.color}"><span class="lg-pl-dot"></span>`
            + `<span class="lg-pl-name">${esc(nameOf(e))}${e === me ? " <small>(du)</small>" : ""}</span>`
            + `<span class="lg-pl-age">${AGES[ageOf(st, e)]}</span></li>`;
        }).join("");
        const stuck = st.turn && st.stuck === st.turnNo;
        if (stuck && !deadlines.has(st.stuck)) deadlines.set(st.stuck, Date.now() + AUTO_END * 1000);
        turnBar.innerHTML = `<div class="lg-sec lg-turnbox">`
          + `<div class="lg-sec-title"><span>Runde ${st.round}</span><span>${n}/${ACTIONS} Aktionen</span></div>`
          + `<div class="lg-turn-who">${head}</div>${pips}`
          + (stuck ? `<div class="lg-auto">${icon("clock")}<span>${mine ? "Du kannst nichts mehr machen" : "Keine Aktion mehr möglich"} – Zug endet in <b class="lg-count"></b></span></div>` : "")
          + `</div><div class="lg-sec"><div class="lg-sec-title"><span>Spieler</span></div><ul class="lg-players">${rows}</ul></div>`;
        tick();

        // Inventar und Knöpfe unten
        const inv = st.inv[me] || {};
        const items = RES.map((r) => `<div class="lg-res${inv[r] ? "" : " lg-zero"}" title="${RES_NAME[r]}">`
          + `<svg viewBox="-1.15 -1.15 2.4 2.4"><use href="#lg-tile-${r}"/></svg><span><b>${inv[r] || 0}</b><small>${RES_NAME[r]}</small></span></div>`).join("");
        const bLock = (k) => (st.players[me] ? buildable(st, me, k) : "");
        const uLock = (k) => (st.players[me] ? buyable(st, me, k) : "");
        const ok = (cost, lock) => mine && !lock && canAfford(inv, cost);
        // Einmal-Gebäude verschwinden, solange eins steht
        const btns = Object.entries(BUILDINGS)
          .filter(([k, b]) => !(b.once && st.pieces.some((p) => p.owner === me && p.kind === k)))
          .map(([k, b]) => button(`lg-build ${k}`, BUILD_LABEL[k], b.cost, ok(b.cost, bLock(k)), bLock(k), inv));
        const cards = st.cards?.[me] || [];
        const cardSec = `<div class="lg-sec"><div class="lg-sec-title"><span>Karten</span><span>${cards.length}</span></div>`
          + (cards.length
            ? `<div class="lg-cards">${cards.map(() => `<div class="lg-card${ageOf(st, me) < 1 ? " lg-off" : ""}" title="Karte – Wirkung kommt später">${icon("card")}</div>`).join("")}</div>`
              + (ageOf(st, me) < 1 ? `<p class="lg-tip">Ohne Dorf wirken deine Karten nicht.</p>` : "")
            : `<p class="lg-tip">Karten kaufst du am Marktplatz.</p>`) + `</div>`;
        const endBtn = `<button class="lg-btn lg-end" ${mine ? "" : "disabled"}>${icon("skip")}Zug beenden</button>`;
        // Gruppe: Richtungsknöpfe
        const gp = groupPieces();
        const gBar = gp.length > 1
          ? `<div class="lg-sec lg-group"><div class="lg-sec-title"><span>${gp.length} Figuren ausgewählt</span>`
            + `<button class="lg-ungroup" title="Auswahl aufheben (Esc)">${icon("x")}</button></div><div class="lg-dirs">${[2, 0, 4, 3, 1, 5]
            .map((d) => `<button class="lg-btn lg-dir" data-dir="${d}" title="Alle ${DIR_NAME[d]} (Taste ${"WSQAED"[d]})" ${mine && st.actions > 0 && groupCanGo(board, st, gp, d) ? "" : "disabled"}>`
              + `${icon("arrow", ` style="transform:rotate(${DIR_DEG[d]}deg)"`)}</button>`).join("")}</div></div>`
          : "";
        hud.innerHTML = gBar
          + `<div class="lg-sec"><div class="lg-sec-title"><span>Rohstoffe</span></div><div class="lg-inv">${items}</div></div>`
          + `<div class="lg-sec"><div class="lg-sec-title"><span>Bauen</span></div><div class="lg-btns">${btns.join("")}</div>`
          + `<p class="lg-tip">Einheiten und Karten kaufst du per Klick auf deine Gebäude.</p></div>`
          + cardSec
          + `<div class="lg-foot">${endBtn}</div>`;
        hud.querySelectorAll(".lg-build").forEach((b) => { b.onclick = () => startPlace("build", b.classList[2]); });
        hud.querySelector(".lg-end").onclick = () => send({ a: "end" });
        hud.querySelectorAll(".lg-dir").forEach((b) => { b.onclick = () => groupMove(+b.dataset.dir); });
        const ug = hud.querySelector(".lg-ungroup");
        if (ug) ug.onclick = () => { group = []; info.textContent = ""; render(); };

        // Hervorhebungen
        const p = pickedPiece();
        const acts = mine && st.actions > 0;
        board.select(placing?.a === "buy" ? null : p ? board.cell(p.col, p.row) : board.selected && pieceAt(st, board.selected.col, board.selected.row)?.owner === me ? null : board.selected);
        const reach = gp.length > 1 && acts ? gp.flatMap((x) => reachable(board, st, x)) : p && acts && !placing ? reachable(board, st, p) : [];
        board.highlight(reach, "lg-reach");
        board.highlight(gp.length > 1 ? gp.map((x) => board.cell(x.col, x.row)) : [], "lg-group-sel");
        board.highlight(p && acts && !placing ? collectable(board, st, p) : [], "lg-collect");
        board.highlight(p && acts && !placing ? targets(board, st, p).map((t) => board.cell(t.col, t.row)) : [], "lg-attack");
        board.highlight(placeCells(), "lg-spawn");
        renderMenu();
      }

      // Alle ausgewählten Figuren einen Schritt in Richtung d
      function groupMove(d) {
        const gp = groupPieces();
        if (!myTurn() || gp.length < 2) return;
        if (!groupCanGo(board, st, gp, d)) { info.textContent = `Keine der Figuren kann ${DIR_NAME[d]} laufen.`; return; }
        group = [];
        send({ a: "group", ids: gp.map((x) => x.id), dir: d });
      }

      // Tastatur für die Gruppe: W/↑ oben, S/↓ unten, Q/A links oben/unten, E/D rechts oben/unten, Esc abwählen
      const KEYS = { w: 0, arrowup: 0, s: 1, arrowdown: 1, q: 2, a: 3, e: 4, d: 5 };
      function onKey(e) {
        if (e.target.closest?.("input, textarea, [contenteditable]") || e.ctrlKey || e.metaKey || e.altKey) return;
        if (!root.isConnected || groupPieces().length < 2) return;
        const k = e.key.toLowerCase();
        if (k === "escape") { group = []; info.textContent = ""; render(); return; }
        if (k in KEYS) { e.preventDefault(); groupMove(KEYS[k]); }
      }
      document.addEventListener("keydown", onKey);

      // ---------- Gebäude-Menü (Hütte/Dorf: Dorfbewohner, Kaserne: Fußsoldat) ----------
      const MENU = { hut: ["villager"], village: ["villager"], city: ["villager"], barracks: ["soldier"], marketplace: ["card"], wall: [] };
      const BUY_LABEL = { villager: "Dorfbewohner kaufen", soldier: "Fußsoldat ausbilden", card: "Karte kaufen" };
      const BUILD_LABEL = { village: "Dorf bauen", barracks: "Kaserne bauen", marketplace: "Marktplatz bauen", wall: "Mauer bauen", city: "Stadt bauen" };

      function openMenu(b) {
        menuFor = b.id;
        placing = null;
        picked = null;
        render();
      }
      function closeMenu() {
        if (!menuFor) return;
        menuFor = null;
        menu.hidden = true;
      }

      function renderMenu() {
        const b = menuFor && st?.pieces.find((x) => x.id === menuFor);
        if (!b || !myTurn() || b.owner !== me) { menuFor = null; menu.hidden = true; return; }
        const inv = st.inv[me] || {};
        const free = placeAround(board, st, b).length;
        const on = works(st, b);
        const rows = MENU[b.kind].map((u) => {
          const card = u === "card";
          const cost = card ? CARD.cost : UNITS[u].cost;
          const why = !on ? needAge(BUILDINGS[b.kind].age) : !canAfford(inv, cost) ? `Dafür brauchst du ${costText(cost)}.` : !card && !free ? "Rundherum ist kein Feld frei." : "";
          return `<button class="lg-btn lg-menu-buy" data-unit="${u}" ${why ? "disabled" : ""} title="${esc(why)}">`
            + (card ? `<span class="lg-menu-card">${icon("card")}</span>` : `<svg viewBox="-20 -20 40 40">${ART[u](slotOf(me))}</svg>`)
            + `<span>${BUY_LABEL[u]}${costIcons(cost, inv)}</span></button>`;
        }).join("");
        const max = HP[b.kind], hp = b.hp ?? max;
        const hpRow = `<div class="lg-menu-hp" title="Haltbarkeit">${icon("shield")}<div class="lg-hpbar"><i style="width:${(100 * hp) / max}%"></i></div><b>${hp}/${max}</b></div>`;
        const note = !on ? `<p class="lg-menu-note">${icon("lock")}Ruht, bis du wieder ein Dorf hast.</p>`
          : b.kind === "wall" ? `<p class="lg-menu-note">Hält Angreifer auf. Jeder Treffer kostet 1 Haltbarkeit.</p>`
          : b.kind === "marketplace" ? `<p class="lg-menu-note">Karten bringen später Boosts. Noch ohne Wirkung.</p>` : "";
        menu.innerHTML = `<div class="lg-menu-head" style="--c:${slotOf(me).color}">${LABEL[b.kind]}<button class="lg-menu-x" title="Schließen">${icon("x")}</button></div>${hpRow}${rows}${note}`;
        menu.querySelector(".lg-menu-x").onclick = () => { closeMenu(); render(); };
        menu.querySelectorAll(".lg-menu-buy").forEach((btn) => {
          btn.onclick = () => {
            const u = btn.dataset.unit;
            if (u === "card") return send({ a: "card", id: b.id }, true);
            menuFor = null;
            startPlace("buy", u, b.id);
          };
        });
        menu.hidden = false;
        placeMenu();
      }

      // Menü neben dem Gebäude halten (auch beim Zoomen/Verschieben)
      function placeMenu() {
        if (menu.hidden || !menuFor) return;
        const el = board.svg.querySelector(`[data-id="${CSS.escape(menuFor)}"]`);
        if (!el) return;
        const r = el.getBoundingClientRect(), o = root.getBoundingClientRect();
        const w = menu.offsetWidth, h = menu.offsetHeight;
        let x = r.right - o.left + 8, y = r.top - o.top + r.height / 2 - h / 2;
        if (x + w > o.width - 8) x = r.left - o.left - w - 8;
        menu.style.left = `${Math.max(8, Math.min(o.width - w - 8, x))}px`;
        menu.style.top = `${Math.max(8, Math.min(o.height - h - 8, y))}px`;
      }
      let raf = 0;
      const follow = () => { placeMenu(); raf = requestAnimationFrame(follow); };
      raf = requestAnimationFrame(follow);

      // Countdown in der Zuganzeige weiterzählen
      function tick() {
        const el = turnBar.querySelector(".lg-count");
        if (!el || !st) return;
        const left = Math.max(0, Math.ceil(((deadlines.get(st.stuck) || Date.now()) - Date.now()) / 1000));
        el.textContent = `${left} s`;
      }
      const ticker = setInterval(tick, 250);

      // Host: Kann der Spieler am Zug nichts mehr machen, endet sein Zug nach AUTO_END Sekunden.
      function checkStuck() {
        const stuck = !!st?.turn && !canAct(board, st, st.turn);
        if (!stuck) {
          st && (st.stuck = null);
          clearTimeout(stuckTimer);
          stuckTimer = stuckKey = null;
          return;
        }
        if (st.stuck !== st.turnNo) st.stuck = st.turnNo;
        if (stuckKey === st.stuck) return; // Timer läuft schon
        clearTimeout(stuckTimer);
        stuckKey = st.stuck;
        const left = deadlines.has(stuckKey) ? Math.max(0, deadlines.get(stuckKey) - Date.now()) : AUTO_END * 1000;
        stuckTimer = setTimeout(() => {
          stuckTimer = stuckKey = null;
          if (!st || st.stuck !== st.turnNo || canAct(board, st, st.turn)) return hostUpdate();
          news(st, `Zug von ${nameOf(st.turn)} automatisch beendet – keine Aktion mehr möglich.`);
          startTurn(st, nextTurn(st, st.turn));
          hostUpdate();
        }, left);
      }

      function startPlace(a, kind, from = null) {
        if (!myTurn()) return;
        closeMenu();
        if (placing && placing.a === a && placing.kind === kind && placing.from === from) { placing = null; render(); return; }
        const inv = st.inv[me];
        const cost = a === "buy" ? UNITS[kind].cost : BUILDINGS[kind].cost;
        const lock = a === "buy" ? buyable(st, me, kind) : buildable(st, me, kind);
        if (lock) { info.textContent = lock; return; }
        if (!canAfford(inv, cost)) { info.textContent = `Dafür brauchst du ${costText(cost)}.`; return; }
        if (a === "build" && pickedPiece()?.kind !== "villager") {
          picked = null;
          placing = { a, kind };
          info.textContent = `${LABEL[kind]}: klick erst den Dorfbewohner an, der bauen soll`;
          render();
          return;
        }
        placing = { a, kind, from };
        if (!placeCells().length) {
          placing = null;
          info.textContent = a === "buy" ? "Rundherum ist kein Feld frei." : "Neben diesem Dorfbewohner ist kein Feld frei.";
          render();
          return;
        }
        info.textContent = a === "buy"
          ? `Neuer ${LABEL[kind]}: wähle ein grün markiertes Feld neben ${{ hut: "der Hütte", village: "dem Dorf", city: "der Stadt", barracks: "der Kaserne" }[st.pieces.find((x) => x.id === from)?.kind] || "deinem Gebäude"}`
          : `${LABEL[kind]}: wähle ein grün markiertes Feld neben dem Dorfbewohner`;
        render();
      }

      // Host: Stand an alle (oder einen) schicken
      const broadcast = (to) => ctx.send({ t: "state", state: st }, to);
      function hostUpdate() {
        checkStuck();
        render();
        broadcast();
        ctx.save?.(st); // auf dem Server sichern: Neuladen/Neustart macht hier weiter
      }

      // Beim Start holt der Host den gesicherten Stand vom Server (z. B. nach dem Neuladen)
      let loading = false;
      async function hostStart() {
        if (!st && ctx.load) {
          loading = true;
          const saved = await ctx.load().catch(() => null);
          loading = false;
          if (!alive) return;
          if (saved && !st) st = saved;
        }
        hostInit();
      }

      function hostInit() {
        if (loading) return;
        if (!st) st = { players: {}, order: [], pieces: [], turn: null, round: 1 };
        normalize(st);
        syncPlayers(board, st, ctx.players);
        hostUpdate();
      }

      const offMsg = ctx.onMessage((data, from) => {
        if (!data || typeof data !== "object") return;
        if (ctx.isHost) {
          if (data.t === "hello") { if (st) broadcast(from); } // sonst kommt der Stand nach dem Laden
          else if (data.t === "move" && st) {
            const err = applyMove(board, st, from, data);
            if (err) ctx.send({ t: "error", message: err }, from);
            hostUpdate();
          } else if (data.t === "state" && !st) {
            // Host gewechselt: letzten Stand übernehmen
            st = data.state;
            hostInit();
          }
        } else if (data.t === "state" && data.state && from === ctx.host) {
          st = normalize(data.state);
          render();
        } else if (data.t === "error") {
          info.textContent = data.message;
        }
      });

      const offPlayers = ctx.onPlayers(() => {
        if (ctx.isHost) (st ? hostInit() : hostStart());
        else render();
      });

      // Aktion ausführen (Host) bzw. an den Host schicken.
      // keep: Figur bleibt ausgewählt (Fußsoldat, der danach noch angreifen kann)
      function send(move, keep = false) {
        if (!keep) picked = null;
        placing = null;
        info.textContent = "";
        if (ctx.isHost) {
          const err = applyMove(board, st, me, move);
          if (err) info.textContent = err;
          hostUpdate();
        } else {
          ctx.send({ t: "move", ...move }, ctx.host);
          render();
        }
      }

      board.on("click", (c, e) => {
        if (!st) return;
        const hadMenu = menuFor;
        closeMenu();
        const p = pieceAt(st, c.col, c.row);
        const mine = myTurn();
        const sel = pickedPiece();

        // Strg/⌘/Shift + Klick: eigene Figuren zur Gruppe hinzufügen/entfernen
        if (mine && (e?.ctrlKey || e?.metaKey || e?.shiftKey) && p && p.owner === me && isUnit(p)) {
          placing = null;
          if (!canWalk(st, p)) { info.textContent = `Dieser ${LABEL[p.kind]} war in diesem Zug schon dran.`; return; }
          if (sel && !group.includes(sel.id) && canWalk(st, sel)) group.push(sel.id);
          group = group.includes(p.id) ? group.filter((id) => id !== p.id) : [...group, p.id];
          picked = group.length === 1 ? group[0] : null;
          if (group.length < 2) group = [];
          board.select(null);
          info.textContent = group.length > 1
            ? `${group.length} Figuren: blau anklicken oder Pfeil rechts wählen – alle laufen einen Schritt in die Richtung`
            : "";
          render();
          return;
        }

        // Gruppe: Klick auf ein blaues Feld = alle in diese Richtung
        const gp = mine ? groupPieces() : [];
        if (gp.length > 1) {
          // nur echte blaue Felder zählen, nicht Rohstoffe oder Gebäude daneben
          const from = gp.find((x) => has(reachable(board, st, x), c.col, c.row));
          if (from && !p) return groupMove(dirOf(board, from, c));
          group = [];
        }

        if (mine) {
          // Feld zum Bauen/Kaufen?
          if (placing && has(placeCells(), c.col, c.row)) {
            return placing.a === "buy"
              ? send({ a: "buy", unit: placing.kind, col: c.col, row: c.row })
              : send({ a: "build", kind: placing.kind, id: picked, col: c.col, row: c.row });
          }
          // Bauen: Dorfbewohner wählen, der bauen soll
          if (placing?.a === "build" && p?.kind === "villager" && p.owner === me) {
            picked = p.id;
            return startPlace("build", placing.kind);
          }
          // Ausgewählte Figur: angreifen, laufen, einsammeln
          if (sel && !placing && st.actions > 0) {
            if (p && targets(board, st, sel).includes(p)) return send({ a: "attack", id: sel.id, target: p.id });
            if (has(reachable(board, st, sel), c.col, c.row)) return send({ a: "walk", id: sel.id, col: c.col, row: c.row }, sel.kind === "soldier");
            if (has(collectable(board, st, sel), c.col, c.row)) return send({ a: "collect", id: sel.id, col: c.col, row: c.row });
          }
        }

        // Nicht am Zug: eigene Figuren sind gesperrt
        if (p && p.owner === me && !mine) {
          clearPick();
          info.textContent = st.turn ? `${nameOf(st.turn)} ist am Zug – du kannst gerade nichts machen.` : "";
          render();
          return;
        }

        if (p && p.owner === me && mine) {
          // Gebäude: Menü öffnen (Kaufen, Haltbarkeit) (nochmal klicken = zu)
          if (MENU[p.kind]) {
            if (hadMenu === p.id) { render(); return; }
            return openMenu(p);
          }
          // Eigene Figur anklicken = auswählen (nochmal = abwählen)
          placing = null;
          if (picked === p.id) {
            clearPick();
            info.textContent = "";
          } else {
            picked = p.id;
            const done = st.used.includes(p.id);
            info.textContent = st.actions <= 0 ? "Du hast keine Aktionen mehr – beende deinen Zug."
              : p.kind === "soldier"
                ? (done ? "Dieser Fußsoldat war in diesem Zug schon dran."
                  : st.moved.includes(p.id) ? "Fußsoldat: wähle den Gegner (rot), den er angreift"
                  : "Fußsoldat: blau = laufen, rot = angreifen")
                : done ? "Schon dran gewesen – er kann aber noch bauen (rechts unter „Bauen“)"
                : "Dorfbewohner: blau = laufen, gold = einsammeln, rechts bauen";
          }
          render();
          return;
        }

        clearPick();
        const same = board.selected === c;
        board.select(same ? null : c);
        info.textContent = same ? ""
          : p ? `${LABEL[p.kind]} von ${nameOf(p.owner)}`
          : isDesert(st, c) ? `Wüste (abgeerntet ${NAMES[c.type]}) – begehbar, nicht bebaubar`
          : c.kind === "tile" ? NAMES[c.type] : KIND[c.kind];
        render();
        board.select(same ? null : c);
      });

      let alive = true;
      if (ctx.isHost) hostStart();
      else {
        render();
        ctx.send({ t: "hello" }, ctx.host);
      }

      return () => {
        alive = false;
        offMsg();
        offPlayers();
        clearInterval(ticker);
        document.removeEventListener("keydown", onKey);
        cancelAnimationFrame(raf);
        menu.remove();
        clearTimeout(stuckTimer);
        board.destroy();
        info.remove();
        turnBar.remove();
        hud.remove();
      };
    },
  };
})();
