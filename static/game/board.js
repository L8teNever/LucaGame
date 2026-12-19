// Spielfeld: Sechseck-Raster (flache Sechsecke, jede zweite Spalte um ein
// halbes Feld versetzt) mit den Rohstoff-Feldern, Zoom, Verschieben und Klicks.
//
// Nutzung:
//   const board = LucaBoard.create(root);
//   board.on("click", (cell, e) => ...)   // Feld angeklickt (linke Taste, ohne Ziehen)
//   board.on("hover", (cell|null) => ...) // Maus über anderem Feld
//   board.on("context", (cell, e) => ...) // Rechtsklick auf Feld
//   board.cell(col, row)                  // Feld-Objekt { col, row, key, kind, type }
//   board.select(cell|null)               // Feld markieren
//   board.highlight(cells, cls)           // mehrere Felder einfärben (cls = CSS-Klasse)
//   board.place(cell, svgString, id?)     // Figur/Gebäude auf ein Feld setzen
//   board.layer("pieces")                 // SVG-Gruppe für eigene Elemente
//   board.destroy();
//
// Felder ("cell"): kind = "tile" (Rohstoff, type = weizen/holz/...), "market",
// "mark" (graue Felder) oder "empty". Der Spielzustand pro Feld kann in
// cell.data abgelegt werden.
(() => {
  const SVG = "http://www.w3.org/2000/svg";

  // ---------- Aufbau ----------
  const R = 20;                    // Radius eines Feldes (Mitte -> Ecke)
  const H = Math.sqrt(3) * R;      // Höhe eines Feldes
  const COLS = 24;
  const ROWS = 25;

  // Spalten mit geradem Index liegen ein halbes Feld tiefer.
  const center = (col, row) => [col * 1.5 * R, row * H + (col % 2 === 0 ? H / 2 : 0)];

  // Rohstoff-Felder (Kürzel -> Art). Die Bilder stehen unten in TILE_ART.
  const TYPES = { W: "weizen", H: "holz", S: "schafe", L: "eisen", St: "stein", E: "eisen", K: "kohle" };
  const NAMES = {
    weizen: "Weizen", holz: "Holz (Wald)", schafe: "Schafe (Fleisch)",
    stein: "Steinmine", eisen: "Eisenmine", kohle: "Kohlemine",
  };

  const CLASSIC_SIZE = { cols: COLS, rows: ROWS };
  // Je Reihe 5 Felder links und 5 rechts, dazwischen je ein leeres Feld.
  // In der Mitte bleiben 3 Spalten frei für den Markt.
  const LEFT_COLS = [2, 4, 6, 8, 10];
  const RIGHT_COLS = [13, 15, 17, 19, 21];
  const LAYOUT = [
    // Rasterzeile, links, rechts (Kürzel durch Leerzeichen getrennt) – exakt nach dem Regelwerk-Bild
    [2, "S H E K E", "S St H S W"],      // 12
    [4, "St H E H S", "St E S E St"],    // 11
    [6, "W S St E H", "E H W H St"],     // 10
    [8, "E St H E S", "H St K S E"],     // 9
    [10, "St H S St H", "St S H St H"],  // 8
    [14, "H St H S St", "H St S H St"],  // 6
    [16, "E S K St H", "S E H St E"],    // 5
    [18, "St H W H E", "H E St S W"],    // 4
    [20, "St E S E St", "S H E H St"],   // 3
    [22, "W S H St S", "E K E H S"],     // 2
  ];

  // Mitte: 3 Spalten Markt zwischen links und rechts
  const RED = [[12, 11], [12, 12], [11, 12], [11, 13]];
  const MARKS = [];      // graue Felder

  function classicTiles() {
    const out = [];
    for (const [row, left, right] of LAYOUT) {
      left.split(" ").forEach((t, i) => out.push({ col: LEFT_COLS[i], row, type: TYPES[t] }));
      right.split(" ").forEach((t, i) => out.push({ col: RIGHT_COLS[i], row, type: TYPES[t] }));
    }
    return out;
  }
  const CLASSIC = { id: "classic", cols: COLS, rows: ROWS, tiles: classicTiles(), red: RED, marks: MARKS };

  // Modus „Simon“: große Insel mit welligem Rand, Flüssen und See, bei jedem Spiel neu
  // ausgewürfelt (der Seed steht im Spielstand, damit alle dieselbe Karte bauen).
  // Fair durch Drehung: Die Basen liegen als regelmäßiges Vieleck gleich weit von der
  // Inselmitte, und jede Rohstoff-Gruppe wird für alle Basen um denselben Winkel gedreht
  // gesetzt. Passt sie nicht bei allen hin, bekommt sie keiner. Flüsse laufen zwischen den
  // Basen vom See zur Küste.
  // Rohstoff, Anzahl Felder, Abstand Basis -> Mitte der Gruppe (in Feldern)
  const SIMON_KIT = [
    ["holz", 6, 4.5], ["weizen", 8, 6.5], ["eisen", 5, 9], ["schafe", 6, 10], ["stein", 5, 12],
    ["holz", 7, 14], ["weizen", 10, 16], ["eisen", 5, 18], ["schafe", 5, 19], ["kohle", 4, 20],
    ["stein", 6, 22], ["eisen", 5, 23], ["holz", 6, 25], ["weizen", 7, 26],
  ];
  // Gruppen zur Mitte hin, für jeden Spieler gleich: Rohstoff, Felder, Abstand zur Inselmitte
  // (Anteil des Basis-Abstands), Winkel (0 = Richtung eigene Basis, 1 = genau zwischen zwei Basen)
  const SIMON_MIDDLE = [
    ["eisen", 7, 0.32, 1], ["kohle", 6, 0.6, 1], ["stein", 6, 0.5, 0], ["stein", 5, 0.72, 0.5],
  ];
  // Kartengrößen (Spalten, Zeilen) und Rohstoff-Mengen für die Lobby
  const SIMON_SIZES = { normal: [110, 72], gross: [140, 92], riesig: [170, 112] };
  const SIMON_RES = { wenig: 0.65, normal: 1, viel: 1.45 };
  function simonMap(o = {}) {
    const [C, Rw] = SIMON_SIZES[o.size] || SIMON_SIZES.normal;
    const sc = C / 110;
    const N = Math.max(2, Math.min(8, (o.players | 0) || 4));
    const resF = SIMON_RES[o.res] || 1;
    let seed = (o.seed ?? 20261217) | 0;
    const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const key = (c, r) => `${c},${r}`;
    const px = (c, r) => center(c, r);
    const TAU = Math.PI * 2;
    // Inselmitte, Halbachsen (Pixel) und welliger Rand (Form je Spiel zufällig)
    const X0 = (C - 1) * 0.75 * R, Y0 = ((Rw - 1) * H + H / 2) / 2;
    const A = X0 - R * 0.5, B = Y0 - H * 0.3;
    const ph = [0, 0, 0, 0].map(() => rnd() * TAU);
    const edge = (t) => (0.94 + 0.04 * Math.cos(2 * t + ph[0]) + 0.035 * Math.sin(3 * t + ph[1])
      + 0.03 * Math.cos(5 * t + ph[2]) + 0.02 * Math.sin(7 * t + ph[3])) / 1.07;
    const polar = (x, y) => { const u = (x - X0) / A, v = (y - Y0) / B; return [Math.hypot(u, v), Math.atan2(v, u)]; };
    const inside = (x, y, margin = 0) => { const [d, t] = polar(x, y); return d <= edge(t) - margin; };
    const land = new Set();
    for (let c = 0; c < C; c++) for (let r = 0; r < Rw; r++) if (inside(...px(c, r))) land.add(key(c, r));
    const on = (c, r) => land.has(key(c, r));
    const size = { cols: C, rows: Rw, on };
    const nb = (c, r) => neighbors(c, r, size);
    const all = [...land].map((k) => k.split(",").map(Number));
    const dist = (q, x, y) => { const [a, b] = px(...q); return Math.hypot(a - x, b - y); };

    // Basen auf einem Kreis um die Mitte: Radius = kürzester Weg zur Küste minus Rand
    let coastMin = Infinity;
    for (let i = 0; i < 180; i++) {
      const a = (i / 180) * TAU;
      let r = 0;
      while (inside(X0 + Math.cos(a) * r, Y0 + Math.sin(a) * r)) r += H / 4;
      coastMin = Math.min(coastMin, r);
    }
    const rho = coastMin - 4 * H;
    const th0 = rnd() * TAU;
    // Reihenfolge der Plätze: jeder neue Spieler so weit weg wie möglich von den bisherigen
    // (bei 2 Spielern sitzen sie sich gegenüber)
    const ring = Array.from({ length: N }, (_, i) => th0 + (TAU * i) / N);
    const angles = [ring[0]];
    while (angles.length < N) {
      const gap = (a) => Math.min(...angles.map((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))));
      angles.push(ring.filter((a) => !angles.includes(a)).reduce((b, a) => (gap(a) > gap(b) + 1e-9 ? a : b)));
    }
    const bp = angles.map((a) => [X0 + Math.cos(a) * rho, Y0 + Math.sin(a) * rho]);

    // Deko: runder See in der Mitte, Flüsse schlängeln sich von dort zwischen den Basen zur Küste
    const lr = (2.2 + rnd() * 0.6) * H * Math.sqrt(sc);
    const lakes = [[X0, Y0, lr * 1.15, lr]];
    const rivers = [];
    const amp = Math.min(0.6, (0.85 * Math.PI) / N);
    for (let i = 0; i < N; i++) {
      const base = ring[i] + Math.PI / N + (rnd() * 2 - 1) * 0.15 * (Math.PI / N);
      const p1 = rnd() * 6, p2 = rnd() * 6;
      let x = X0 + Math.cos(base) * lr * 0.9, y = Y0 + Math.sin(base) * lr * 0.9;
      const pts = [[x, y]];
      for (let s = 0; s < 400 * sc; s++) {
        const h = base + amp * Math.sin(s * 0.11 + p1) + amp * 0.55 * Math.sin(s * 0.29 + p2);
        x += Math.cos(h) * 0.5 * H; y += Math.sin(h) * 0.5 * H;
        pts.push([x, y]);
        if (!inside(x, y, -0.01)) break;
      }
      rivers.push(pts);
    }

    // Fluss und See auf das Sechseck-Raster legen: der See besteht aus ganzen Feldern,
    // jeder Fluss ist eine Kette benachbarter Felder (Mitte -> Mitte, durch die Kantenmitte),
    // dadurch schließen die Wasser-Texturen zweier Nachbarfelder immer nahtlos aneinander an.
    const lakeSet = new Set();
    for (const [c, r] of all) {
      const [x, y] = px(c, r);
      if (lakes.some(([lx, ly, rx, ry]) => ((x - lx) / rx) ** 2 + ((y - ly) / ry) ** 2 <= 1)) lakeSet.add(key(c, r));
    }
    const isNb = (a, b) => nb(...a).some(([c, r]) => c === b[0] && r === b[1]);
    const riverCells = new Set();
    const riverPaths = rivers.map((pts) => {
      let chain = [];
      const add = (q) => {
        const k = key(...q);
        if (lakeSet.has(k)) { chain = [q]; return; } // Fluss beginnt am letzten See-Feld
        const at = chain.findIndex((x) => key(...x) === k);
        if (at >= 0) { chain.length = at + 1; return; } // Schleife abschneiden
        const last = chain[chain.length - 1];
        if (last && !isNb(last, q)) {
          // Lücke: gemeinsamen Nachbarn einfügen, der am nächsten an der Linie liegt
          const mx = (px(...last)[0] + px(...q)[0]) / 2, my = (px(...last)[1] + px(...q)[1]) / 2;
          const mid = nb(...last).filter((x) => isNb(x, q)).sort((a, b) => dist(a, mx, my) - dist(b, mx, my))[0];
          if (mid && !lakeSet.has(key(...mid))) chain.push(mid);
        }
        chain.push(q);
      };
      for (let i = 0; i + 1 < pts.length; i++) {
        for (let k = 0; k < 4; k++) {
          const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k / 4, y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k / 4;
          if (!inside(x, y)) continue;
          const q = cellAt(x, y, size);
          if (q && (!chain.length || key(...q) !== key(...chain[chain.length - 1]))) add(q);
        }
      }
      for (const q of chain) if (!lakeSet.has(key(...q))) riverCells.add(key(...q));
      // Linie: Feldmitten + ein Punkt draußen im Meer, damit der Fluss in die See mündet
      const line = chain.map((q) => px(...q));
      const [ex, ey] = line[line.length - 1], [ox, oy] = pts[pts.length - 1];
      const d = Math.hypot(ox - ex, oy - ey) || 1;
      line.push([ex + (ox - ex) / d * 2 * H, ey + (oy - ey) / d * 2 * H]);
      return { cells: chain, line };
    });

    // Felder unter Fluss und See bleiben frei von Rohstoffen (Deko soll nichts verdecken)
    const wet = new Set([...lakeSet, ...riverCells]);

    // Basis-Feld: das nächste trockene Feld (auch die Nachbarn trocken) am Zielpunkt
    const dry = (q) => !wet.has(key(...q)) && nb(...q).every((n) => !wet.has(key(...n)));
    const starts = bp.map(([x, y]) => all.filter(dry).reduce((b, q) => (dist(q, x, y) < dist(b, x, y) ? q : b)));
    const sp = starts.map((s) => px(...s));

    const used = new Map();
    const near = (c, r) => nb(c, r).some(([a, b]) => used.has(key(a, b)));
    const free = (c, r) => !wet.has(key(c, r)) && !used.has(key(c, r)) && !near(c, r) && sp.every(([x, y]) => Math.hypot(px(c, r)[0] - x, px(c, r)[1] - y) > 2.5 * H);
    // Runde Gruppe um (x, y): die n nächsten freien Felder, nur wenn sie kompakt bleibt
    function find(n, x, y) {
      if (!inside(x, y, (2.5 * H) / B)) return null;
      const maxD = (Math.sqrt(n) + 1.2) * H;
      const got = all.map((q) => [q, dist(q, x, y)])
        .filter(([, d]) => d <= maxD).sort((a, b) => a[1] - b[1])
        .filter(([q]) => free(...q)).slice(0, n);
      return got.length < n ? null : got.map(([q]) => q);
    }
    // Eine Gruppe für alle Spieler zugleich: pick(p, versuch) liefert je Spieler einen Ort.
    // Jeder Spieler sucht für sich (eigene Richtung, gleicher Abstand); findet einer keinen
    // Platz, wird die Gruppe bei allen zurückgenommen – so bleibt es fair, sieht aber nicht gleich aus
    function placeAll(type, n, pick, tries) {
      const done = [];
      for (let p = 0; p < N; p++) {
        let got = null;
        for (let i = 0; i < tries && !got; i++) got = find(n, ...pick(p, i));
        if (!got) { for (const g of done) for (const q of g) used.delete(key(...q)); return false; }
        // Nachbarn innerhalb der Gruppe zählen nicht als „zu nah“: erst prüfen, dann setzen
        for (const q of got) used.set(key(...q), type);
        done.push(got);
      }
      return true;
    }
    const amount = (n) => Math.max(2, Math.round(n * resF * (1 + (sc - 1) * 0.3)));
    // Mitte: gleicher Abstand zur Inselmitte, Winkel je Spieler leicht verschoben
    const jit = Math.min(0.35, Math.PI / N / 2);
    for (const [type, n, f, w] of SIMON_MIDDLE) {
      placeAll(type, amount(n), (p, i) => {
        const a = angles[p] + w * (Math.PI / N) + (rnd() * 2 - 1) * jit;
        const ff = f + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.03;
        return [X0 + Math.cos(a) * rho * ff, Y0 + Math.sin(a) * rho * ff];
      }, 14);
    }
    // Jede Basis: gleiche Gruppen im gleichen Abstand, die Richtung würfelt jede Basis selbst
    // Größere Karten: mehr Gruppen (Fläche wächst mit sc²), die weiteren Runden etwas weiter verteilt
    const dScale = 1 + (sc - 1) * 0.6;
    const passes = Math.max(1, Math.round(sc * sc));
    for (let pass = 0; pass < passes; pass++) for (const [type, n, d0] of SIMON_KIT) {
      const d = (pass ? d0 * (0.75 + 0.3 * pass) + 2 : d0) * dScale * H;
      placeAll(type, amount(n), (p, i) => {
        const h = angles[p] + Math.PI + (rnd() * 2 - 1) * (i < 20 ? 1.9 : 1.35); // grob Richtung Inselmitte
        return [bp[p][0] + Math.cos(h) * d, bp[p][1] + Math.sin(h) * d];
      }, 40);
    }

    const coast = Array.from({ length: 160 }, (_, i) => {
      const a = (i / 160) * TAU;
      const e = edge(a);
      return [X0 + Math.cos(a) * (e * A + R * 1.15), Y0 + Math.sin(a) * (e * B + R * 1.15)];
    });
    const tiles = [...used].map(([k, type]) => { const [col, row] = k.split(",").map(Number); return { col, row, type }; });
    return { id: "simon", cols: C, rows: Rw, on, tiles, red: [], marks: starts, starts, deco: { rivers: riverPaths.map((p) => p.line), riverCells: [...riverCells].map((k) => k.split(",").map(Number)), lakeCells: [...lakeSet].map((k) => k.split(",").map(Number)), coast, wet } };
  }

  // Alle Felder des Rasters als Objekte, Schlüssel "col,row"
  const keyOf = (col, row) => `${col},${row}`;
  function buildCells(m) {
    const cells = new Map();
    for (let c = 0; c < m.cols; c++)
      for (let r = 0; r < m.rows; r++)
        if (!m.on || m.on(c, r)) cells.set(keyOf(c, r), { col: c, row: r, key: keyOf(c, r), kind: "empty", type: null, data: {} });
    for (const [c, r] of m.red) { const cl = cells.get(keyOf(c, r)); if (m.id === "classic") Object.assign(cl, { kind: "tile", type: "weizen", spawn: true }); else cl.kind = "market"; }
    for (const [c, r] of m.marks) cells.get(keyOf(c, r)).kind = "mark";
    for (const t of m.tiles) Object.assign(cells.get(keyOf(t.col, t.row)), { kind: "tile", type: t.type });
    return cells;
  }

  // Nachbarn eines Feldes (6 Richtungen, versetzte Spalten)
  function neighbors(col, row, m = CLASSIC_SIZE) {
    const down = col % 2 === 0; // gerade Spalten liegen ein halbes Feld tiefer
    const d = down ? [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]]
                   : [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]];
    return d.map(([dc, dr]) => [col + dc, row + dr])
      .filter(([c, r]) => c >= 0 && r >= 0 && c < m.cols && r < m.rows && (!m.on || m.on(c, r)));
  }

  // Welt-Koordinate -> Feld (nächster Mittelpunkt = richtiges Sechseck)
  function cellAt(x, y, m = CLASSIC_SIZE) {
    const c0 = Math.round(x / (1.5 * R));
    let best = null, bestD = Infinity;
    for (let c = c0 - 1; c <= c0 + 1; c++) {
      if (c < 0 || c >= m.cols) continue;
      const r0 = Math.round((y - (c % 2 === 0 ? H / 2 : 0)) / H);
      for (let r = r0 - 1; r <= r0 + 1; r++) {
        if (r < 0 || r >= m.rows || (m.on && !m.on(c, r))) continue;
        const [cx, cy] = center(c, r);
        const d = (cx - x) ** 2 + (cy - y) ** 2;
        if (d < bestD) { bestD = d; best = [c, r]; }
      }
    }
    return best && bestD <= R * R ? best : null;
  }

  // ---------- Zeichnen ----------
  const ISO_TILT = 0.58; // Age-of-Empires-Kamerawinkel (schräg liegende 3D-Karte)
  const hexPoints = (cx, cy, r, t = 1) =>
    Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 3) * i;
      return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * t * Math.sin(a)).toFixed(2)}`;
    }).join(" ");

  const UNIT_HEX = hexPoints(0, 0, 1);

  // Mineneingang (für Stein- und Eisenmine)
  const mine = (wood) => `
    <path d="M-.32 .75 L-.32 .2 Q0 -.12 .32 .2 L.32 .75 Z" fill="#141414"/>
    <path d="M-.4 .75 L-.4 .16 M.4 .75 L.4 .16 M-.46 .14 L.46 .14" stroke="${wood}" stroke-width=".11" stroke-linecap="round"/>`;

  // Bilder der Felder im Einheits-Sechseck (Radius 1), werden pro Feld skaliert.
  const TILE_ART = {
    // Stil wie im Brettspiel-Klassiker: farbige Landschaft pro Feld, Licht von links oben,
    // helle Seite / dunkle Seite an jedem Motiv. Alles im Einheits-Sechseck (Radius 1).
    // Wüste: Dünen, Sonne und Kaktus
    wueste: {
      base: "#f2d896", edge: "#b8934a",
      art: `<defs><linearGradient id="cw-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2c8"/><stop offset="1" stop-color="#eccb82"/></linearGradient></defs>
            <rect x="-1" y="-1" width="2" height="2" fill="url(#cw-bg)"/>
            <circle cx="-.5" cy="-.5" r=".24" fill="#ffd45a"/><circle cx="-.5" cy="-.5" r=".34" fill="#ffd45a" opacity=".3"/>
            <path d="M-1 .15 Q-.4 -.15 .25 .1 T1 -.05 V1 H-1 Z" fill="#e8c27a"/>
            <path d="M-1 .45 Q-.2 .15 .5 .4 T1 .3 V1 H-1 Z" fill="#d9ae62"/>
            <path d="M-1 .75 Q-.3 .55 .4 .72 T1 .66 V1 H-1 Z" fill="#c99a52"/>
            <g transform="translate(.36 -.02)"><rect x="-.07" y="-.4" width=".14" height=".66" rx=".07" fill="#3f8f4f"/><rect x="-.32" y="-.12" width=".1" height=".3" rx=".05" fill="#3f8f4f"/><rect x="-.32" y=".08" width=".3" height=".1" rx=".05" fill="#3f8f4f"/><rect x=".22" y="-.26" width=".1" height=".3" rx=".05" fill="#3f8f4f"/><rect x=".02" y="-.02" width=".3" height=".1" rx=".05" fill="#3f8f4f"/><rect x="-.07" y="-.4" width=".06" height=".66" rx=".03" fill="#5fb06c"/></g>`,
    },
    // Weizen: goldene Felder mit Furchen und Ähren
    weizen: {
      base: "#f1bf3a", edge: "#b67f12",
      art: (() => {
        const ear = (x, y, sc) => {
          let g = `<path d="M0 .5 V-.45" stroke="#a8691a" stroke-width=".06" stroke-linecap="round"/>`;
          for (let k = 0; k < 4; k++) {
            const yy = -.36 + k * .17;
            g += `<ellipse cx="-.1" cy="${yy}" rx=".06" ry=".12" fill="#fff0a6" stroke="#b8791e" stroke-width=".02" transform="rotate(-38 -.1 ${yy})"/><ellipse cx=".1" cy="${yy}" rx=".06" ry=".12" fill="#fff0a6" stroke="#b8791e" stroke-width=".02" transform="rotate(38 .1 ${yy})"/>`;
          }
          return `<g transform="translate(${x} ${y}) scale(${sc})">${g}<ellipse cx="0" cy="-.55" rx=".06" ry=".13" fill="#fff0a6" stroke="#b8791e" stroke-width=".02"/></g>`;
        };
        let rows = "";
        [[-.18, .5, [-.7, -.35, 0, .35, .7]], [.14, .68, [-.55, -.18, .18, .55]], [.5, .9, [-.6, 0, .6]]].forEach(([y, sc, xs]) => { xs.forEach((x) => { rows += ear(x, y, sc * .72); }); });
        return `<defs><linearGradient id="cf-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe58a"/><stop offset="1" stop-color="#e09f26"/></linearGradient></defs>
          <rect x="-1" y="-1" width="2" height="2" fill="url(#cf-bg)"/>
          <circle cx=".6" cy="-.55" r=".28" fill="#fff6cf" opacity=".75"/>
          <path d="M-1 -.05 Q0 -.2 1 -.05 M-1 .3 Q0 .12 1 .3 M-1 .65 Q0 .5 1 .65" stroke="#d0932a" stroke-width=".05" fill="none"/>${rows}`;
      })(),
    },
    // Holz: dichter Tannenwald
    holz: {
      base: "#2f8a43", edge: "#17572a",
      art: (() => {
        const tree = (x, y, sc, dark) => `<g transform="translate(${x} ${y}) scale(${sc})">
          <rect x="-.06" y=".4" width=".12" height=".26" fill="#6e4524"/>
          <polygon points="0,-.72 -.34,-.18 0,-.18" fill="${dark ? "#2c8a4b" : "#3fa85e"}"/><polygon points="0,-.72 .34,-.18 0,-.18" fill="${dark ? "#17602f" : "#238045"}"/>
          <polygon points="0,-.4 -.46,.2 0,.2" fill="${dark ? "#2c8a4b" : "#3fa85e"}"/><polygon points="0,-.4 .46,.2 0,.2" fill="${dark ? "#17602f" : "#238045"}"/>
          <polygon points="0,-.08 -.56,.54 0,.54" fill="${dark ? "#2c8a4b" : "#3fa85e"}"/><polygon points="0,-.08 .56,.54 0,.54" fill="${dark ? "#17602f" : "#238045"}"/></g>`;
        return `<defs><linearGradient id="ch-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#58b66a"/><stop offset="1" stop-color="#216b36"/></linearGradient></defs>
          <rect x="-1" y="-1" width="2" height="2" fill="url(#ch-bg)"/>
          <ellipse cx="0" cy=".78" rx="1.1" ry=".35" fill="#1f6a35"/>
          ${tree(-.62, -.08, .5, true)}${tree(.62, -.08, .5, true)}${tree(0, -.18, .6, true)}${tree(-.36, .2, .62, false)}${tree(.4, .22, .62, false)}`;
      })(),
    },
    // Fleisch/Schafe: Weide mit Hügeln, Zaun und Schafen
    schafe: {
      base: "#8fd25a", edge: "#4d8f24",
      art: (() => {
        const sheep = (x, y, sc, dir) => `<g transform="translate(${x} ${y}) scale(${sc * dir} ${sc})">
          <rect x="-.2" y=".12" width=".06" height=".2" rx=".03" fill="#3a3a44"/><rect x=".13" y=".12" width=".06" height=".2" rx=".03" fill="#3a3a44"/>
          <circle cx="-.24" cy=".0" r=".2" fill="#e4e8ee"/><circle cx="-.06" cy="-.16" r=".24" fill="#fff"/><circle cx=".16" cy="-.06" r=".24" fill="#fff"/><circle cx="-.02" cy=".08" r=".24" fill="#f3f5f8"/>
          <ellipse cx=".4" cy="-.02" rx=".14" ry=".17" fill="#3a3a44"/><circle cx=".44" cy="-.06" r=".025" fill="#fff"/></g>`;
        return `<defs><linearGradient id="cs-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfeaff"/><stop offset=".42" stop-color="#e4f5d0"/><stop offset=".43" stop-color="#9edb64"/><stop offset="1" stop-color="#5fb33a"/></linearGradient></defs>
          <rect x="-1" y="-1" width="2" height="2" fill="url(#cs-bg)"/>
          <ellipse cx="-.45" cy="-.5" rx=".22" ry=".08" fill="#fff"/><ellipse cx="-.3" cy="-.55" rx=".16" ry=".08" fill="#fff"/>
          <path d="M-1 -.05 Q-.4 -.3 .2 -.08 T1 -.12 V1 H-1 Z" fill="#86cc4f"/>
          <path d="M-1 .3 Q-.2 .08 .6 .3 T1 .25 V1 H-1 Z" fill="#6fbf3d"/>
          <path d="M-.9 .12 H-.45 M-.82 .02 V.2 M-.62 .02 V.2 M-.9 .08 H-.45" stroke="#a9763a" stroke-width=".04"/>
          ${sheep(-.38, .3, .8, 1)}${sheep(.5, .55, .5, 1)}
          <circle cx="-.7" cy=".6" r=".03" fill="#fff"/><circle cx=".1" cy=".72" r=".03" fill="#ffd54a"/><circle cx=".82" cy=".25" r=".03" fill="#fff"/>`;
      })(),
    },
    // Stein: orange Felshügel mit Brocken
    stein: {
      base: "#f0963f", edge: "#a8530f",
      art: `<defs><linearGradient id="cst-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd9a6"/><stop offset="1" stop-color="#e57f2c"/></linearGradient></defs>
            <rect x="-1" y="-1" width="2" height="2" fill="url(#cst-bg)"/>
            <polygon points="-1,.2 -.7,-.35 -.45,-.1 -.2,-.5 .1,.05 .35,-.25 .65,-.05 1,.2 1,1 -1,1" fill="#d9772a"/>
            <polygon points="-1,.2 -.7,-.35 -.55,-.12 -.8,.25" fill="#f2a255"/><polygon points="-.2,-.5 -.05,-.2 -.35,-.05 -.45,-.1" fill="#f2a255"/>
            <ellipse cx="0" cy=".78" rx="1" ry=".26" fill="#c2631b"/>
            ${[[-.42, .32, .4], [.4, .38, .32], [.0, .08, .42]].map(([x, y, r]) =>
              `<polygon points="${x - r},${y + r * .35} ${x - r * .75},${y - r * .5} ${x - r * .1},${y - r} ${x + r * .65},${y - r * .6} ${x + r},${y + r * .3} ${x + r * .45},${y + r * .8} ${x - r * .6},${y + r * .8}" fill="#c4651a"/>
               <polygon points="${x - r * .75},${y - r * .5} ${x - r * .1},${y - r} ${x + r * .65},${y - r * .6} ${x + r * .05},${y - r * .05} ${x - r * .6},${y}" fill="#ffd0a0"/>
               <polygon points="${x + r * .05},${y - r * .05} ${x + r * .65},${y - r * .6} ${x + r},${y + r * .3} ${x + r * .45},${y + r * .8} ${x + r * .15},${y + r * .45}" fill="#92440c"/>`).join("")}`,
    },
    // Eisen: silberne Berge mit Schneekappen und Barren
    eisen: {
      base: "#93a0b2", edge: "#566274",
      art: (() => {
        const bar = (x, y) => `<polygon points="${x - .3},${y + .24} ${x - .24},${y + .04} ${x + .24},${y + .04} ${x + .3},${y + .24}" fill="#dfe5ec"/>
          <polygon points="${x - .3},${y + .24} ${x - .27},${y + .15} ${x + .27},${y + .15} ${x + .3},${y + .24}" fill="#a3aebc"/>
          <polygon points="${x - .24},${y + .04} ${x - .15},${y - .1} ${x + .15},${y - .1} ${x + .24},${y + .04}" fill="#fff"/>`;
        return `<defs><linearGradient id="ce-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9d6e8"/><stop offset="1" stop-color="#7c8aa0"/></linearGradient></defs>
          <rect x="-1" y="-1" width="2" height="2" fill="url(#ce-bg)"/>
          <polygon points="-1,.5 -.6,-.3 -.25,.1 .1,-.55 .55,.2 .8,-.1 1,.5 1,1 -1,1" fill="#8e9bb0"/>
          <polygon points="-.6,-.3 -.25,.1 -.45,.2 -.8,.1" fill="#b9c5d6"/>
          <polygon points=".1,-.55 .55,.2 .25,.28 -.1,-.1" fill="#6c7a90"/><polygon points=".1,-.55 -.1,-.1 -.42,.18 -.25,.1" fill="#c3cede"/>
          <polygon points=".1,-.55 .22,-.33 .1,-.28 .0,-.36 -.1,-.3 -.02,-.4" fill="#fff"/><polygon points="-.6,-.3 -.5,-.14 -.6,-.18 -.7,-.14" fill="#fff"/>
          <path d="M-1 .62 Q-.3 .45 .5 .62 T1 .58 V1 H-1 Z" fill="#6d7b90"/>
          <g transform="translate(0 .12) scale(1)">${bar(-.3, .26)}${bar(.3, .26)}${bar(0, .06)}</g>
          <path d="M.62 -.38 l.05 .1 l.1 .05 l-.1 .05 l-.05 .1 l-.05 -.1 l-.1 -.05 l.1 -.05 Z" fill="#fff"/>`;
      })(),
    },
    // Kohle: schwarze Hügel und glänzender Kohlehaufen
    kohle: {
      base: "#17171c", edge: "#000000",
      art: `<defs><linearGradient id="ck-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4a58"/><stop offset="1" stop-color="#0b0b0e"/></linearGradient></defs>
            <rect x="-1" y="-1" width="2" height="2" fill="url(#ck-bg)"/>
            <polygon points="-1,.3 -.65,-.35 -.3,.0 .05,-.5 .5,.1 .8,-.2 1,.3 1,1 -1,1" fill="#1d1d24"/>
            <polygon points="-.65,-.35 -.3,.0 -.5,.1 -.85,.0" fill="#3c3c4a"/><polygon points=".05,-.5 .5,.1 .3,.15 -.05,-.2" fill="#2a2a34"/><polygon points=".05,-.5 -.05,-.2 -.3,.0 -.15,-.12" fill="#4d4d5e"/>
            <ellipse cx="0" cy=".8" rx="1" ry=".26" fill="#050507"/>
            ${[[-.46, .38, .36], [.46, .42, .3], [.0, .16, .42], [-.12, .56, .22], [.22, .55, .2]].map(([x, y, r]) =>
              `<polygon points="${x - r},${y + r * .3} ${x - r * .7},${y - r * .6} ${x + r * .1},${y - r} ${x + r * .8},${y - r * .5} ${x + r},${y + r * .4} ${x + r * .3},${y + r * .85} ${x - r * .6},${y + r * .8}" fill="#101014" stroke="#464656" stroke-width=".03"/>
               <polygon points="${x - r * .7},${y - r * .6} ${x + r * .1},${y - r} ${x + r * .8},${y - r * .5} ${x + r * .1},${y - r * .1}" fill="#7c7c92"/>
               <path d="M${x - r * .3} ${y + r * .15} l${r * .3} ${r * .3}" stroke="#d8dcf0" stroke-width=".04" stroke-linecap="round"/>`).join("")}`,
    },
  };

  function sheep(x, y, dir) {
    return `<g transform="translate(${x} ${y}) scale(${dir} 1)">
      <rect x="-.12" y=".08" width=".05" height=".14" fill="#333"/><rect x=".08" y=".08" width=".05" height=".14" fill="#333"/>
      <ellipse cx="0" cy="0" rx=".24" ry=".16" fill="#fafafa" stroke="#cfcfcf" stroke-width=".02"/>
      <ellipse cx=".24" cy="-.06" rx=".09" ry=".07" fill="#333"/>
    </g>`;
  }

  function defs(mapId, iso) {
    const a3 = mapId === "simon" && window.LucaArt3D ? window.LucaArt3D : null; // 3D-Grafik nur im Simon-Modus
    const tileArt = a3 ? a3.tiles : TILE_ART;
    const t = iso ? ISO_TILT : 1;
    const isoHex = hexPoints(0, 0, 1, t);
    let d = `<clipPath id="lg-hex"><polygon points="${UNIT_HEX}"/></clipPath>
      ${iso ? `<clipPath id="lg-hex-iso"><polygon points="${isoHex}"/></clipPath>` : ""}
      <radialGradient id="lg-shine" cx="35%" cy="25%" r="80%">
        <stop offset="0" stop-color="#fff" stop-opacity=".25"/>
        <stop offset=".6" stop-color="#fff" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity=".2"/>
      </radialGradient>${a3 ? a3.defs : ""}`;
    for (const [name, tile] of Object.entries(tileArt)) {
      // 1:1-Kachel (für Klassisch, 2D-Ansicht und Rohstoff-Icons im Seitenpanel)
      d += `<g id="lg-tile-${name}">
          <polygon points="${UNIT_HEX}" transform="translate(.06 .1)" fill="#000" opacity=".25"/>
          <g clip-path="url(#lg-hex)">
            <polygon points="${UNIT_HEX}" fill="${tile.base}"/>
            ${tile.art}
            <polygon points="${UNIT_HEX}" fill="url(#lg-shine)"/>
          </g>
          <polygon points="${UNIT_HEX}" fill="none" stroke="${tile.edge}" stroke-width=".09"/>
        </g>`;
      // Simon: randlose Varianten, damit gleiche Nachbarfelder zu einer Fläche verschmelzen
      // (den Rand zeichnet dann jedes Feld nur an Kanten zu anderen Feldern)
      if (a3) {
        d += `<g id="lg-tilej-${name}"><g clip-path="url(#lg-hex)">
            <polygon points="${UNIT_HEX}" fill="${tile.base}"/>${tile.art}</g></g>`;
        if (iso) d += `<g id="lg-iso-groundj-${name}">
            <polygon points="${isoHex}" transform="translate(0 .09)" fill="${tile.rim || tile.edge}"/>
            <g clip-path="url(#lg-hex-iso)">
              <polygon points="${isoHex}" fill="${tile.base}"/>
              <g transform="scale(1 ${t})">${tile.ground || tile.art}</g>
            </g></g>`;
      }
      // Schräg liegende 3D-Kachel (Boden) + aufrechte 3D-Objekte (Bäume, Berge, Schafe …)
      if (iso && a3) {
        d += `<g id="lg-iso-ground-${name}">
            <polygon points="${isoHex}" transform="translate(.04 .14)" fill="#000" opacity=".22"/>
            <polygon points="${isoHex}" transform="translate(0 .09)" fill="${tile.rim || tile.edge}"/>
            <g clip-path="url(#lg-hex-iso)">
              <polygon points="${isoHex}" fill="${tile.base}"/>
              <g transform="scale(1 ${t})">${tile.ground || tile.art}</g>
              <polygon points="${isoHex}" fill="url(#lg-shine)"/>
            </g>
            <polygon points="${isoHex}" fill="none" stroke="${tile.edge}" stroke-width=".065"/>
          </g>
          <g id="lg-iso-prop-${name}">${tile.prop || ""}</g>`;
      }
      for (const [k, art] of Object.entries(window.LucaArt3D.items || {})) d += `<g id="lg-iso-item-${k}">${art}</g>`;
    }
    return `<defs>${d}</defs>`;
  }

  // Ausmaße inkl. Rand (mit optionaler vertikaler Neigung t)
  const PAD = R * 0.8;
  const boundsOf = (m, t = 1) => m.id === "classic"
    // Klassisch: genau der Ausschnitt wie im Regelwerk-Bild (links Platz für die Reihenzahlen,
    // oben/unten knapp, die versetzten Randfelder werden angeschnitten)
    ? { x: -R, y: -H * 0.22, w: (m.cols - 1) * 1.5 * R + 2 * R, h: H * 24.5 }
    : {
      x: -R - PAD,
      y: (-H / 2 - PAD) * t - (t < 1 ? R * 1.4 : 0),
      w: (m.cols - 1) * 1.5 * R + 2 * R + 2 * PAD,
      h: (m.rows * H + H / 2 + 2 * PAD) * t + (t < 1 ? R * 2.4 : 0),
    };

  // Zusammenhängende Felder einer Sorte bekommen eine gemeinsame 3D-Ansicht:
  // Berge und Kohle ein großes Objekt, Wald/Weide/Weizen werden über die ganze Fläche verteilt
  const BIG_PROPS = new Set(["stein", "eisen", "kohle"]);
  // Sorte -> Rasterabstand (x, y in R), Wahrscheinlichkeit, Größe, Einzelteile
  const SPREAD_PROPS = {
    holz: { dx: 0.6, dy: 0.5, p: 0.95, s: [0.95, 1.3], items: ["tree"] },
    weizen: { dx: 0.42, dy: 0.36, p: 1, s: [0.9, 1.05], items: ["wheat"], extra: "hay" },
    schafe: { dx: 0.85, dy: 0.72, p: 0.7, s: [0.95, 1.1], items: ["sheep", "sheepL"] },
  };
  // fester Zufall je Punkt (alle Spieler sehen dasselbe)
  const hash01 = (a, b, k = 0) => { let h = Math.imul(a * 73856093 ^ b * 19349663 ^ k * 83492791, 0x27d4eb2d); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
  function boardSvg(m, iso) {
    const t = iso ? ISO_TILT : 1;
    const isSimonMap = m.id === "simon";
    const useIso3d = iso && isSimonMap && !!window.LucaArt3D;
    const pos = (c, r) => { const [x, y] = center(c, r); return [x, y * t]; };

    // Leeres Raster: ein Pfad je Block aus 8×8 Feldern. Ein einziger Riesenpfad über die ganze
    // Karte musste bei jedem Verschieben komplett neu verarbeitet werden, auch nah rangezoomt;
    // Blöcke außerhalb des Bildes überspringt der Browser
    const gridParts = [];
    for (let c0 = 0; c0 < m.cols; c0 += 8)
      for (let r0 = 0; r0 < m.rows; r0 += 8) {
        let d = "";
        for (let c = c0; c < Math.min(c0 + 8, m.cols); c++)
          for (let r = r0; r < Math.min(r0 + 8, m.rows); r++) if (!m.on || m.on(c, r)) d += `M${hexPoints(...pos(c, r), R, t)}Z`;
        if (d) gridParts.push(d);
      }

    const solid = (list, fill, stroke) =>
      list.map(([c, r]) => `<polygon points="${hexPoints(...pos(c, r), R, t)}" fill="${fill}" stroke="${stroke}" vector-effect="non-scaling-stroke"/>`).join("");

    // Simon: Felder derselben Sorte hängen zusammen (randlos, Rand nur an Außenkanten)
    const joinTiles = isSimonMap && !!window.LucaArt3D;
    const typeAt = new Map(m.tiles.map((x) => [x.col + "," + x.row, x.type]));
    const tileEdges = (col, row, type) => {
      const [cx, cy] = center(col, row);
      let d = "";
      for (let i = 0; i < 6; i++) {
        const a0 = i * Math.PI / 3, a1 = a0 + Math.PI / 3, am = a0 + Math.PI / 6;
        const n = type && cellAt(cx + Math.cos(am) * H, cy + Math.sin(am) * H, m);
        if (n && typeAt.get(n.join(",")) === type) continue;
        d += `M${Math.cos(a0).toFixed(3)} ${(Math.sin(a0) * t).toFixed(3)}L${Math.cos(a1).toFixed(3)} ${(Math.sin(a1) * t).toFixed(3)}`;
      }
      return d;
    };
    const tileEls = joinTiles
      ? [...m.tiles]
          .sort((a, b) => center(a.col, a.row)[1] - center(b.col, b.row)[1])
          .map(({ col, row, type }) => {
            const [x, y] = pos(col, row);
            const href = useIso3d ? `#lg-iso-groundj-${type}` : `#lg-tilej-${type}`;
            const art = (window.LucaArt3D.tiles || {})[type] || {};
            return `<g class="lg-tile" data-key="${col},${row}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${(R * 1.015).toFixed(2)})"><title>${NAMES[type]}</title>`
              + `<use href="${href}"/><path class="lg-tile-edge" d="${tileEdges(col, row, type)}" data-full="${tileEdges(col, row, null)}" fill="none" stroke="${art.edge || "#333"}" stroke-width="${iso ? ".065" : ".08"}" stroke-linecap="round"/></g>`;
          })
          .join("")
      : m.tiles
      .map(({ col, row, type }) => {
        const [x, y] = pos(col, row);
        const href = useIso3d ? `#lg-iso-ground-${type}` : `#lg-tile-${type}`;
        const sc = useIso3d ? R * 0.96 : R * 0.93;
        return `<use class="lg-tile" data-key="${col},${row}" href="${href}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${sc.toFixed(2)})"><title>${NAMES[type]}</title></use>`;
      })
      .join("");

    // Aufrechte 3D-Objekte der Rohstoff-Felder (nach Y sortiert für echte Tiefenwirkung)
    // Zusammenhängende Berge (Stein, Eisen) werden ein großer Berg statt vieler kleiner:
    // ein vergrößertes 3D-Objekt in der Mitte der Gruppe, nur ganz außen bleiben kleine Ausläufer
    const bigs = [], under = new Map(); // under: Feld -> Index des großen Bergs
    if (useIso3d) {
      const seen = new Set();
      for (const tile of m.tiles) {
        const k0 = tile.col + "," + tile.row;
        if (!(BIG_PROPS.has(tile.type) || SPREAD_PROPS[tile.type]) || seen.has(k0)) continue;
        const group = [], todo = [[tile.col, tile.row]];
        seen.add(k0);
        while (todo.length) {
          const q = todo.pop();
          group.push(q);
          for (const n of neighbors(q[0], q[1], m)) {
            const k = n.join(",");
            if (!seen.has(k) && typeAt.get(k) === tile.type) { seen.add(k); todo.push(n); }
          }
        }
        if (group.length < 2) continue;
        const pts = group.map((q) => pos(...q));
        const x = pts.reduce((a, p) => a + p[0], 0) / pts.length, y = pts.reduce((a, p) => a + p[1], 0) / pts.length;
        const i = bigs.length;
        const cellKeys = group.map((q) => q.join(","));
        const spread = SPREAD_PROPS[tile.type];
        if (spread) {
          // Einzelteile auf einem durchgehenden Raster (in Kartenkoordinaten), damit Bäume, Halme
          // und Schafe über die Feldgrenzen weiterlaufen; nur dort, wo ringsum dieselbe Sorte ist
          const inG = new Set(cellKeys);
          const isIn = (wx, wy) => { const q = cellAt(wx, wy, m); return !!q && inG.has(q.join(",")); };
          const xs = group.map((q) => center(...q)[0]), ys = group.map((q) => center(...q)[1]);
          const gx = spread.dx * R, gy = spread.dy * R, pad = R * 0.2;
          let items = [];
          for (let iy = Math.floor((Math.min(...ys) - H) / gy); iy * gy <= Math.max(...ys) + H; iy++) {
            for (let ix = Math.floor((Math.min(...xs) - R) / gx); ix * gx <= Math.max(...xs) + R; ix++) {
              if (hash01(ix, iy, 1) > spread.p) continue;
              const wx = (ix + (iy % 2 ? 0.5 : 0) + (hash01(ix, iy, 2) - 0.5) * 0.6) * gx;
              const wy = (iy + (hash01(ix, iy, 3) - 0.5) * 0.6) * gy;
              if (![[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]].every(([a, b]) => isIn(wx + a, wy + b))) continue;
              const sc = spread.s[0] + (spread.s[1] - spread.s[0]) * hash01(ix, iy, 4);
              const it = spread.items[Math.floor(hash01(ix, iy, 5) * spread.items.length)];
              items.push([wx, wy * t, sc, it]);
            }
          }
          // Heuballen: etwa einer auf vier Felder, auf einem Feld der Gruppe
          if (spread.extra) group.forEach((q, j) => {
            if (j % 4 !== 1) return;
            const [wx, wy] = center(...q);
            items = items.filter(([a, b]) => Math.hypot(a - wx, (b - wy * t) / t) > R * 0.5);
            items.push([wx, wy * t, 1, spread.extra]);
          });
          items.sort((a, b) => a[1] - b[1]);
          bigs.push({ type: tile.type, x, y, cells: cellKeys, items });
          cellKeys.forEach((k) => under.set(k, i));
          continue;
        }
        const f = Math.min(2.8, 0.55 + 0.6 * Math.sqrt(group.length));
        bigs.push({ type: tile.type, x, y, f, cells: cellKeys });
        group.forEach((q, j) => {
          const [px, py] = pts[j];
          if (Math.hypot(px - x, (py - y) / t) < f * R * 0.8) under.set(q.join(","), i);
        });
      }
    }
    const propEls = useIso3d
      ? [
          ...m.tiles.map((tile) => ({ ...tile, p: pos(tile.col, tile.row) })),
          ...bigs.map((b, i) => ({ big: i, type: b.type, p: [b.x, b.y] })),
        ]
          .sort((a, b) => a.p[1] - b.p[1])
          .map(({ col, row, type, big, p: [x, y] }) => {
            if (big != null) {
              const b = bigs[big];
              if (b.items) {
                const sc = R * 0.96;
                return `<g class="lg-tile-prop lg-big-prop" data-big="${big}" data-href="#lg-iso-prop-${type}" data-cells="${b.cells.join(" ")}" data-y="${y.toFixed(2)}" pointer-events="none"><title>${NAMES[type]}</title>`
                  + b.items.map(([ix, iy, s, it]) => `<use href="#lg-iso-item-${it}" transform="translate(${ix.toFixed(1)} ${iy.toFixed(1)}) scale(${(sc * s).toFixed(2)})"/>`).join("") + `</g>`;
              }
              return `<use class="lg-tile-prop lg-big-prop" data-big="${big}" data-href="#lg-iso-prop-${type}" data-cells="${b.cells.join(" ")}" data-y="${y.toFixed(2)}" href="#lg-iso-prop-${type}" transform="translate(${x.toFixed(2)} ${(y - 0.3 * R * (b.f - 1) * t).toFixed(2)}) scale(${(R * 0.96 * b.f).toFixed(2)})" pointer-events="none"><title>${NAMES[type]}</title></use>`;
            }
            const k = col + "," + row;
            const hide = under.has(k) ? ` display="none" data-under="${under.get(k)}"` : "";
            return `<use class="lg-tile-prop" data-key="${k}"${hide} data-y="${y.toFixed(2)}" href="#lg-iso-prop-${type}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${(R * 0.96).toFixed(2)})" pointer-events="none"><title>${NAMES[type]}</title></use>`;
          })
          .join("")
      : "";

    // Deko (nur Simon): tiefes Meer, 3D-Inselklippe mit Strand und Wiese, See und Flüsse
    let sea = "", island = "", water = "";
    if (m.on && isSimonMap) {
      const b = boundsOf(m, t);
      sea = `<rect x="${b.x - 4500}" y="${b.y - 4500}" width="${b.w + 9000}" height="${b.h + 9000}" fill="${isSimonMap && window.LucaArt3D ? "url(#lg3d-sea)" : "#cfe6f5"}"/>`;
    }
    if (m.deco?.coast && isSimonMap) {
      const pts = m.deco.coast.map(([x, y]) => `${x.toFixed(1)},${(y * t).toFixed(1)}`).join(" ");
      const cliffD = iso ? 16 : 5;
      const shoreD = iso ? 8 : 3;
      island = `<g class="lg-island" pointer-events="none">
        <polygon points="${pts}" fill="none" stroke="#4ba6cf" stroke-width="${iso ? 46 : 36}" stroke-linejoin="round" opacity=".38"/>
        <polygon points="${pts}" fill="none" stroke="#bfe8fa" stroke-width="${iso ? 16 : 12}" stroke-linejoin="round" opacity=".48"/>
        <polygon points="${pts}" transform="translate(0 ${cliffD + 6})" fill="#10293d" opacity=".42"/>
        <polygon points="${pts}" transform="translate(0 ${cliffD})" fill="url(#lg3d-cliff)" stroke="#4c3d2c" stroke-width="2" stroke-linejoin="round"/>
        <polygon points="${pts}" transform="translate(0 ${shoreD})" fill="#c9b478" stroke="#9e8a52" stroke-width="2" stroke-linejoin="round"/>
        <polygon points="${pts}" fill="#dcc98e" stroke="#b9a164" stroke-width="5" stroke-linejoin="round"/>
        <polygon points="${pts}" fill="url(#lg3d-meadow)" stroke="#68913a" stroke-width="1.5" stroke-linejoin="round"/>
      </g>`;
    }
    if (m.deco) {
      const line = (pts) => "M" + pts.map(([x, y]) => `${x.toFixed(1)} ${(y * t).toFixed(1)}`).join("L");
      // See = ganze Sechsecke, zu einer Fläche verschmolzen: Füllung über alle Felder,
      // Uferlinie nur an den Außenkanten (Kante, hinter der kein See-Feld liegt)
      const hexes = (list, rad) => list.map(([c, r]) => `M${hexPoints(...pos(c, r), R * rad, t)}Z`).join("");
      const lakeC = m.deco.lakeCells || [];
      const lakeK = new Set(lakeC.map(([c, r]) => c + "," + r));
      let shore = "";
      for (const [c, r] of lakeC) {
        const [cx, cy] = center(c, r);
        for (let i = 0; i < 6; i++) {
          const a0 = i * Math.PI / 3, a1 = a0 + Math.PI / 3, am = a0 + Math.PI / 6;
          const nbc = cellAt(cx + Math.cos(am) * H, cy + Math.sin(am) * H, m);
          if (nbc && lakeK.has(nbc.join(","))) continue;
          shore += `M${(cx + Math.cos(a0) * R).toFixed(1)} ${((cy + Math.sin(a0) * R) * t).toFixed(1)}L${(cx + Math.cos(a1) * R).toFixed(1)} ${((cy + Math.sin(a1) * R) * t).toFixed(1)}`;
        }
      }
      const riv = m.deco.rivers.map(line).join("");
      const bankShift = iso ? -2.8 : -1.5;
      const rl = `fill="none" stroke-linecap="round" stroke-linejoin="round"`;
      // Fluss-Felder bekommen einen feuchten, dunkleren Wiesenboden: so sieht man,
      // welche Sechsecke zum Fluss gehören; der Wasserlauf verbindet die Kantenmitten
      const riverGround = `<path d="${hexes(m.deco.riverCells || [], 1.02)}" fill="#3f6a22" opacity=".42"/>`;
      water = `<g class="lg-deco" pointer-events="none">
        ${riverGround}
        <g transform="translate(0 ${bankShift})" opacity=".55">
          <path d="${shore}" ${rl} stroke="#3f6224" stroke-width="${R * 0.4}"/>
          <path d="${riv}" ${rl} stroke="#3f6224" stroke-width="${R * 0.92}"/>
        </g>
        <path d="${riv}" ${rl} stroke="#3689bd" stroke-width="${R * 0.78}"/>
        <path d="${riv}" ${rl} stroke="#6dc2ec" stroke-width="${R * 0.44}"/>
        <path d="${riv}" ${rl} stroke="#c3ecff" stroke-width="${R * 0.14}" opacity=".55"/>
        <path d="${hexes(lakeC, 1.04)}" fill="#6dc2ec"/>
        <path d="${hexes(lakeC, 0.55)}" fill="#8fd3f2" opacity=".35"/>
        <path d="${shore}" ${rl} stroke="#3689bd" stroke-width="${R * 0.26}"/>
      </g>`;
    }

    const gridFill = isSimonMap ? "rgba(255,255,255,.02)" : "#fff";
    const gridStroke = isSimonMap ? "rgba(26,52,12,.22)" : "#c9cdd3";
    const markFill = isSimonMap ? "#c8ba8e" : "#cfd6de";
    const markStroke = isSimonMap ? "#9a8c62" : "#b3bcc7";

    return `${defs(m.id, iso)}
      ${sea}
      ${island}
      <g class="lg-grid" fill="${gridFill}" stroke="${gridStroke}" stroke-width="1">${gridParts.map((d) => `<path d="${d}" vector-effect="non-scaling-stroke"/>`).join("")}</g>
      ${water}
      ${solid(m.marks, markFill, markStroke)}
      ${solid(m.red, "#ff3b3b", "#e02a2a")}
      <g class="lg-layer-tiles">${tileEls}</g>
      <g class="lg-layer-highlight"></g>
      <polygon class="lg-hover" points="${hexPoints(0, 0, R, t)}" vector-effect="non-scaling-stroke" visibility="hidden"/>
      <polygon class="lg-selected" points="${hexPoints(0, 0, R, t)}" vector-effect="non-scaling-stroke" visibility="hidden"/>
      <g class="lg-layer-fog">
        <path class="lg-fog-shroud" pointer-events="none"/>
        <path class="lg-fog-unseen" pointer-events="none"/>
      </g>
      <g class="lg-layer-pieces">${propEls}</g>
      <g class="lg-layer-overlay"></g>`;
  }

  // Farben der Rohstoffe auf der Minimap
  const MINI_COL = {
    weizen: "#e8c244", holz: "#2b6b20", schafe: "#a8dc64",
    stein: "#f0963f", eisen: "#93a0b2", kohle: "#17171c", wueste: "#d8bf84",
  };

  // ---------- Ansicht + Zoom ----------
  // mapId: "classic" (25×25 mit Markt) oder "simon" (große 3D-Insel, Age-of-Empires-Ansicht)
  // opts (nur Simon): { seed, size, players, res } aus dem Spielstand
  function create(root, mapId = "classic", opts) {
    const m = mapId === "simon" ? simonFor(opts) : CLASSIC;
    const isSimonMap = m.id === "simon";
    let iso = false;
    if (isSimonMap) {
      iso = true;
      try { if (localStorage.getItem("lg-simon-3d") === "0") iso = false; } catch {}
    }
    const tilt = () => (iso ? ISO_TILT : 1);
    const pos = (col, row) => { const [x, y] = center(col, row); return [x, y * tilt()]; };
    let BOUNDS = boundsOf(m, tilt());

    root.classList.add("lg-board-root");
    if (isSimonMap) root.classList.add("lg-simon-board");
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "lg-board");
    const hint = document.createElement("div");
    hint.className = "lg-zoom-hint";
    root.append(svg, hint);

    const cells = buildCells(m);
    const cell = (col, row) => cells.get(keyOf(col, row)) || null;
    const listeners = { click: [], hover: [], context: [], view: [], home: [] };
    const emit = (type, ...a) => listeners[type].forEach((cb) => { try { cb(...a); } catch (err) { console.error(err); } });

    let layers = {}, hoverEl = null, selEl = null, shroudEl = null, unseenEl = null;
    const tileEls = new Map();
    const propEls = new Map();
    let bigEls = [];
    const hexPaths = new Map(); // key -> "M...Z" für blitzschnellen Nebel-Neuaufbau
    const pieces = new Map();
    let selected = null;
    let hovered = null;
    let lastFog = null;

    // ---------- Leistung (nur Simon): große Karte ohne Ruckeln ----------
    // Nah dran: echte 3D-Vektorgrafik, aber nur die Felder im Bild (Rest display:none).
    // Weiter weg: Insel, Raster, Wasser und Rohstoffe als EIN fertiges Bild (wird nur verschoben).
    // Das Bild entsteht aus dem aktuellen SVG-Stand (inkl. Nebel) und wird bei Änderungen neu gebacken.
    const raster = { el: null, url: null, gen: 0, res: 1, ready: false, dirty: true, busy: false, on: false, failed: false, timer: 0 };
    let cullList = [];
    const rasterRect = () => ({ x: BOUNDS.x - 60, y: BOUNDS.y - 60, w: BOUNDS.w + 120, h: BOUNDS.h + 120 });

    function scheduleBake(ms) {
      clearTimeout(raster.timer);
      raster.timer = setTimeout(bakeRaster, ms);
    }
    function markDirty() {
      raster.dirty = true;
      if (raster.on) scheduleBake(250);
    }
    function bakeRaster() {
      if (!raster.el || raster.failed) return;
      if (raster.busy) { raster.dirty = true; return; }
      raster.busy = true;
      raster.dirty = false;
      const gen = raster.gen;
      const r = rasterRect();
      const pw = Math.round(r.w * raster.res), ph = Math.round(r.h * raster.res);
      const parts = [...svg.querySelectorAll(":scope > defs, .lg-island, .lg-grid, .lg-deco, .lg-layer-tiles")].map((e) => e.outerHTML).join("");
      const props = [...layers.pieces.querySelectorAll(".lg-tile-prop")].map((e) => e.outerHTML).join("");
      const markup = `<svg xmlns="${SVG}" width="${pw}" height="${ph}" viewBox="${r.x} ${r.y} ${r.w} ${r.h}">${parts}<g>${props}</g></svg>`
        .replace(/<title>[^<]*<\/title>/g, "");
      const src = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
      const fail = () => { URL.revokeObjectURL(src); raster.busy = false; raster.failed = true; updateLod(); };
      const img = new Image();
      img.onerror = fail;
      img.onload = () => {
        URL.revokeObjectURL(src);
        if (gen !== raster.gen) { raster.busy = false; return; }
        try {
          const cv = document.createElement("canvas");
          cv.width = pw; cv.height = ph;
          cv.getContext("2d").drawImage(img, 0, 0, pw, ph);
          cv.toBlob((b) => {
            raster.busy = false;
            if (!b || gen !== raster.gen) return;
            if (raster.url) URL.revokeObjectURL(raster.url);
            raster.url = URL.createObjectURL(b);
            raster.el.setAttribute("href", raster.url);
            raster.ready = true;
            updateLod();
            if (raster.dirty && raster.on) scheduleBake(250);
          }, "image/webp", 0.92);
        } catch { fail(); }
      };
      img.src = src;
    }
    // Nur Felder im sichtbaren Ausschnitt (plus Rand) zeichnen
    function cull() {
      const vw = W / view.scale, vh = Hpx / view.scale, mg = R * 3;
      const x0 = view.cx - vw / 2 - mg, x1 = view.cx + vw / 2 + mg;
      const y0 = view.cy - vh / 2 - mg, y1 = view.cy + vh / 2 + mg * 1.5;
      for (const it of cullList) {
        const r = it.r || 0;
        const on = it.x > x0 - r && it.x < x1 + r && it.y > y0 - r && it.y < y1 + r;
        if (on !== it.on) { it.on = on; it.el.classList.toggle("lg-cull", !on); }
      }
    }
    // Je nach Zoom: Bild (weit weg) oder Vektor (nah dran)
    function updateLod() {
      if (!isSimonMap || !raster.el) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const want = !raster.failed && view.scale * dpr < raster.res * 1.05;
      if (want && (raster.dirty || !raster.ready) && !raster.busy) scheduleBake(raster.ready ? 250 : 0);
      const on = want && raster.ready;
      if (on !== raster.on) {
        raster.on = on;
        svg.classList.toggle("lg-rastered", on);
        raster.el.setAttribute("visibility", on ? "visible" : "hidden");
      }
      if (!on) cull();
    }

    function rebuildSvg() {
      BOUNDS = boundsOf(m, tilt());
      svg.innerHTML = boardSvg(m, iso);
      svg.classList.toggle("lg-iso", iso);
      const $ = (sel) => svg.querySelector(sel);
      layers = {
        tiles: $(".lg-layer-tiles"),
        highlight: $(".lg-layer-highlight"),
        pieces: $(".lg-layer-pieces"),
        overlay: $(".lg-layer-overlay"),
      };
      hoverEl = $(".lg-hover");
      selEl = $(".lg-selected");
      shroudEl = $(".lg-fog-shroud");
      unseenEl = $(".lg-fog-unseen");
      tileEls.clear();
      propEls.clear();
      pieces.clear();
      layers.tiles.querySelectorAll(".lg-tile").forEach((el) => tileEls.set(el.dataset.key, el));
      bigEls = [...layers.pieces.querySelectorAll(".lg-big-prop")];
      layers.pieces.querySelectorAll(".lg-tile-prop:not(.lg-big-prop)").forEach((el) => propEls.set(el.dataset.key, el));
      hexPaths.clear();
      const t = tilt();
      for (const c of cells.values()) {
        hexPaths.set(c.key, `M${hexPoints(...pos(c.col, c.row), R + 1.2, t)}Z`); // etwas größer, damit ohne Rand keine Ritzen bleiben
      }
      if (selected) moveTo(selEl, selected);
      if (hovered) moveTo(hoverEl, hovered);
      // Leistung: Bild-Ebene anlegen und Liste fürs Ausblenden außerhalb des Bildes
      raster.gen++;
      raster.ready = false; raster.dirty = true; raster.on = false; raster.busy = false;
      svg.classList.remove("lg-rastered");
      raster.el = null;
      cullList = [];
      if (isSimonMap) {
        const r = rasterRect();
        raster.res = Math.min(1.5, 4096 / r.w, 4096 / r.h);
        const im = document.createElementNS(SVG, "image");
        for (const [k, v] of [["class", "lg-raster"], ["x", r.x], ["y", r.y], ["width", r.w], ["height", r.h],
          ["preserveAspectRatio", "none"], ["visibility", "hidden"], ["pointer-events", "none"]]) im.setAttribute(k, v);
        svg.insertBefore(im, $(".lg-island") || $(".lg-grid"));
        raster.el = im;
        for (const [k, el] of [...tileEls, ...propEls]) {
          const c = cells.get(k);
          if (c) { const [x, y] = pos(c.col, c.row); cullList.push({ el, x, y, on: true }); }
        }
        // große Berge: Mittelpunkt der Gruppe (Kamera-Koordinaten ohne Neigung)
        for (const el of bigEls) {
          const ks = el.dataset.cells.split(" ").map((k) => cells.get(k)).filter(Boolean);
          const x = ks.reduce((a, c) => a + pos(c.col, c.row)[0], 0) / ks.length;
          const y = ks.reduce((a, c) => a + pos(c.col, c.row)[1], 0) / ks.length;
          // große Flächen: erst ausblenden, wenn die ganze Gruppe draußen ist
          const r = Math.max(0, ...ks.map((c) => Math.hypot(pos(c.col, c.row)[0] - x, pos(c.col, c.row)[1] - y)));
          cullList.push({ el, x, y, r, on: true });
        }
        scheduleBake(800); // im Voraus backen, damit Rauszoomen sofort flüssig ist
      }
    }

    const moveTo = (el, c) => {
      if (!el) return;
      if (!c) return el.setAttribute("visibility", "hidden");
      const [x, y] = pos(c.col, c.row);
      el.setAttribute("transform", `translate(${x} ${y})`);
      el.setAttribute("visibility", "visible");
    };

    const MAX_ZOOM = 6 * Math.max(1, boundsOf(m, 1).w / boundsOf(CLASSIC, 1).w);
    const MIN_ZOOM = 0.45;
    let W = 1, Hpx = 1, fit = 1;
    const view = { cx: BOUNDS.x + BOUNDS.w / 2, cy: BOUNDS.y + BOUNDS.h / 2, scale: 1 };

    function clamp() {
      view.scale = Math.min(fit * MAX_ZOOM, Math.max(fit * MIN_ZOOM, view.scale));
      for (const [k, start, size, px] of [["cx", BOUNDS.x, BOUNDS.w, W], ["cy", BOUNDS.y, BOUNDS.h, Hpx]]) {
        const half = px / view.scale / 2;
        const over = half * 1.1; // Brett darf weit über den Rand hinaus verschoben werden
        const a = start + half - over, b = start + size - half + over;
        view[k] = Math.min(Math.max(a, b), Math.max(Math.min(a, b), view[k]));
      }
    }

    // ---------- Minimap & Kamera-Leiste (nur Simon) ----------
    let miniWrap = null, miniCanvas = null, miniCtx = null, miniOff = null, miniOffCtx = null, camBar = null, isoBtn = null;
    const MINI_W = 192, MINI_H = 124;
    let miniReady = false;
    const flatBounds = boundsOf(m, 1);

    function drawMiniViewport() {
      if (!miniCtx || !miniReady) return;
      miniCtx.clearRect(0, 0, MINI_W, MINI_H);
      miniCtx.drawImage(miniOff, 0, 0);
      const t = tilt();
      const vw = W / view.scale, vh = Hpx / view.scale;
      const x0 = view.cx - vw / 2, y0 = (view.cy - vh / 2) / t;
      const fw = vw, fh = vh / t;
      const sx = MINI_W / flatBounds.w, sy = MINI_H / flatBounds.h;
      const rx = (x0 - flatBounds.x) * sx, ry = (y0 - flatBounds.y) * sy;
      const rw = fw * sx, rh = fh * sy;
      miniCtx.strokeStyle = "rgba(255,255,255,0.92)";
      miniCtx.lineWidth = 1.5;
      miniCtx.strokeRect(rx, ry, rw, rh);
    }

    function panFromMini(e) {
      if (!miniCanvas) return;
      const rect = miniCanvas.getBoundingClientRect();
      const fx = flatBounds.x + ((e.clientX - rect.left) / rect.width) * flatBounds.w;
      const fy = flatBounds.y + ((e.clientY - rect.top) / rect.height) * flatBounds.h;
      view.cx = fx;
      view.cy = fy * tilt();
      apply();
    }

    let miniDrag = false;
    if (isSimonMap) {
      miniWrap = document.createElement("div");
      miniWrap.className = "lg-minimap-wrap";
      miniWrap.innerHTML = `<div class="lg-minimap-head"><span>Karte</span><button type="button" class="lg-minimap-tog" title="Minimap ein-/ausklappen">−</button></div>`;
      miniCanvas = document.createElement("canvas");
      miniCanvas.className = "lg-minimap";
      miniCanvas.width = MINI_W;
      miniCanvas.height = MINI_H;
      miniCtx = miniCanvas.getContext("2d");
      miniOff = document.createElement("canvas");
      miniOff.width = MINI_W;
      miniOff.height = MINI_H;
      miniOffCtx = miniOff.getContext("2d");
      miniWrap.append(miniCanvas);
      miniWrap.querySelector(".lg-minimap-tog").onclick = () => {
        const closed = miniWrap.classList.toggle("lg-mini-closed");
        miniWrap.querySelector(".lg-minimap-tog").textContent = closed ? "+" : "−";
      };
      miniCanvas.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        miniDrag = true;
        try { miniCanvas.setPointerCapture(e.pointerId); } catch {}
        panFromMini(e);
      });
      miniCanvas.addEventListener("pointermove", (e) => {
        if (!miniDrag) return;
        e.stopPropagation();
        panFromMini(e);
      });
      const stopMini = () => { miniDrag = false; };
      miniCanvas.addEventListener("pointerup", stopMini);
      miniCanvas.addEventListener("pointercancel", stopMini);

      camBar = document.createElement("div");
      camBar.className = "lg-cam-bar";
      camBar.innerHTML = `<button type="button" class="lg-cam-btn lg-cam-iso" title="Zwischen schräger 3D-Ansicht (Age of Empires) und Draufsicht wechseln"></button>`
        + `<button type="button" class="lg-cam-btn lg-cam-home" title="Zur eigenen Basis springen (Taste H)">Basis</button>`
        + `<button type="button" class="lg-cam-btn lg-cam-out" title="Rauszoomen">−</button>`
        + `<button type="button" class="lg-cam-btn lg-cam-in" title="Reinzoomen">+</button>`;
      isoBtn = camBar.querySelector(".lg-cam-iso");
      isoBtn.onclick = () => setIso(!iso);
      camBar.querySelector(".lg-cam-home").onclick = () => emit("home");
      camBar.querySelector(".lg-cam-out").onclick = () => { view.scale /= 1.35; apply(); };
      camBar.querySelector(".lg-cam-in").onclick = () => { view.scale *= 1.35; apply(); };
      root.append(miniWrap, camBar);
    }

    function updateCamButtons() {
      if (!isoBtn) return;
      isoBtn.textContent = iso ? "3D-Ansicht" : "Draufsicht";
      isoBtn.classList.toggle("on", iso);
    }

    function apply() {
      clamp();
      const vw = W / view.scale, vh = Hpx / view.scale;
      svg.setAttribute("viewBox", `${view.cx - vw / 2} ${view.cy - vh / 2} ${vw} ${vh}`);
      hint.textContent = isSimonMap
        ? `${Math.round((view.scale / fit) * 100)} % · ${iso ? "3D" : "2D"} · Mausrad zoomen, ziehen/Pfeile bewegen, H = Basis`
        : `${Math.round((view.scale / fit) * 100)} % · Mausrad zum Zoomen, ziehen zum Verschieben, klicken zum Auswählen`;
      drawMiniViewport();
      updateLod();
    }

    function resize() {
      const rect = root.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const rel = fit ? view.scale / fit : 1;
      W = rect.width; Hpx = rect.height;
      fit = Math.min(W / BOUNDS.w, Hpx / BOUNDS.h);
      view.scale = fit * rel;
      apply();
    }

    function setIso(on) {
      if (!isSimonMap) return;
      const next = !!on;
      if (next === iso) return;
      const oldT = tilt();
      iso = next;
      try { localStorage.setItem("lg-simon-3d", iso ? "1" : "0"); } catch {}
      const newT = tilt();
      const rel = fit ? view.scale / fit : 1;
      view.cy = (view.cy / oldT) * newT;
      rebuildSvg();
      fit = Math.min(W / BOUNDS.w, Hpx / BOUNDS.h);
      view.scale = fit * rel;
      updateCamButtons();
      apply();
      if (lastFog) applyFog(lastFog);
      emit("view", { iso, tilt: newT });
    }

    function onWheel(e) {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * Hpx : e.deltaY;
      const rect = svg.getBoundingClientRect();
      const mx = e.clientX - rect.left - W / 2, my = e.clientY - rect.top - Hpx / 2;
      const px = view.cx + mx / view.scale, py = view.cy + my / view.scale;
      view.scale *= Math.exp(-dy * 0.0015);
      clamp();
      view.cx = px - mx / view.scale;
      view.cy = py - my / view.scale;
      apply();
    }

    // Bildschirm -> Welt -> flaches Sechseck-Raster (auch bei 3D-Neigung pixelgenau)
    function cellFromEvent(e) {
      const rect = svg.getBoundingClientRect();
      const x = view.cx + (e.clientX - rect.left - W / 2) / view.scale;
      const y = view.cy + (e.clientY - rect.top - Hpx / 2) / view.scale;
      const cr = cellAt(x, y / tilt(), m);
      return cr ? cell(cr[0], cr[1]) : null;
    }

    function setHover(c) {
      if (c === hovered) return;
      hovered = c;
      moveTo(hoverEl, c);
      emit("hover", c);
    }

    // Ziehen: Klasse an der Karte und am <html> (dort für die Glas-Optik, ohne teures :has())
    function setDragging(on) {
      svg.classList.toggle("dragging", on);
      document.documentElement.classList.toggle("lg-dragging", on);
    }
    const DRAG_PX = 5;
    let drag = null, noCtx = false; // noCtx: nach Rechtsklick-Ziehen kein Kontext-Klick
    function onDown(e) {
      if (e.button > 2) return;
      e.preventDefault();
      drag = { id: e.pointerId, button: e.button, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: e.button === 1 };
      try { svg.setPointerCapture(e.pointerId); } catch {}
      if (drag.moved) setDragging(true);
    }
    function onMove(e) {
      if (!drag || e.pointerId !== drag.id) {
        if (e.pointerType === "mouse") setHover(cellFromEvent(e));
        return;
      }
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_PX) return;
      if (!drag.moved) { drag.moved = true; setDragging(true); setHover(null); }
      view.cx -= (e.clientX - drag.x) / view.scale;
      view.cy -= (e.clientY - drag.y) / view.scale;
      drag.x = e.clientX; drag.y = e.clientY;
      apply();
    }
    function onUp(e) {
      if (!drag || e.pointerId !== drag.id) return;
      const wasClick = e.type === "pointerup" && drag.button === 0 && !drag.moved;
      if (drag.button === 2 && drag.moved) { noCtx = true; setTimeout(() => { noCtx = false; }, 150); }
      drag = null;
      setDragging(false);
      const c = cellFromEvent(e);
      if (e.pointerType === "mouse") setHover(c);
      if (wasClick && c) emit("click", c, e);
    }
    const onLeave = () => { if (!drag) setHover(null); };
    function onContext(e) {
      e.preventDefault();
      if (noCtx) return;
      const c = cellFromEvent(e);
      if (c) emit("context", c, e);
    }
    const noAuto = (e) => { if (e.button === 1) e.preventDefault(); };

    // Pfeiltasten verschieben die Kamera, H springt zur Basis (nur Simon)
    function onKeyNav(e) {
      if (!isSimonMap) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const step = Math.max(90, W * 0.16) / view.scale;
      if (e.key === "ArrowLeft") { e.preventDefault(); view.cx -= step; apply(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); view.cx += step; apply(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); view.cy -= step; apply(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); view.cy += step; apply(); }
      else if (e.key.toLowerCase() === "h") { e.preventDefault(); emit("home"); }
    }

    function applyFog(visArr) {
      const same = visArr && lastFog && visArr.length === lastFog.length && visArr.every((v, i) => v === lastFog[i]);
      lastFog = visArr ? [...visArr] : null;
      if (!same) markDirty();
      if (!shroudEl || !unseenEl) return;
      if (!visArr) {
        shroudEl.setAttribute("d", "");
        unseenEl.setAttribute("d", "");
        for (const el of tileEls.values()) { el.style.display = ""; el.classList.remove("lg-shrouded"); }
        for (const el of propEls.values()) { el.style.display = ""; el.classList.remove("lg-shrouded"); }
        for (const el of bigEls) { el.style.display = ""; el.classList.remove("lg-shrouded"); }
        return;
      }
      const unseen = [], shroud = [];
      const rows = m.rows;
      for (const c of cells.values()) {
        const v = visArr[c.col * rows + c.row];
        if (v === 0) unseen.push(hexPaths.get(c.key));
        else if (v === 1) shroud.push(hexPaths.get(c.key));
      }
      unseenEl.setAttribute("d", unseen.join(""));
      shroudEl.setAttribute("d", shroud.join(""));
      for (const [k, el] of tileEls) {
        const c = cells.get(k);
        const v = visArr[c.col * rows + c.row];
        el.style.display = v === 0 ? "none" : "";
        el.classList.toggle("lg-shrouded", v === 1);
      }
      for (const [k, el] of propEls) {
        const c = cells.get(k);
        const v = visArr[c.col * rows + c.row];
        el.style.display = v === 0 ? "none" : "";
        el.classList.toggle("lg-shrouded", v === 1);
      }
      // Gemeinsame Ansicht (großer Berg, Wald, Weizenfeld …): nur, wenn die ganze Gruppe aufgedeckt
      // ist; hell, sobald ein Feld gerade gesehen wird. Teilweise aufgedeckt: die einzelnen Felder
      // zeigen, damit nichts in den Nebel hineinragt
      for (const el of bigEls) {
        let best = 0, worst = 2;
        const ks = el.dataset.cells.split(" ");
        for (const k of ks) {
          const c = cells.get(k);
          if (c) { const v = visArr[c.col * rows + c.row]; best = Math.max(best, v); worst = Math.min(worst, v); }
        }
        const whole = worst > 0;
        el.style.display = whole ? "" : "none";
        el.classList.toggle("lg-shrouded", best === 1);
        for (const k of ks) {
          const p = propEls.get(k);
          if (!p || p.dataset.under == null) continue;
          const c = cells.get(k);
          // inline-Stil schlägt das display-Attribut, mit dem die Einzelteile sonst versteckt sind
          if (!whole && c && visArr[c.col * rows + c.row] > 0) p.style.display = "inline";
        }
      }
    }

    // Binäre Einfügung nach Y für korrekte 3D-Überdeckung (Maler-Algorithmus)
    function insertSorted(parent, node, y) {
      node.dataset.y = y.toFixed(2);
      const kids = parent.children;
      let lo = 0, hi = kids.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const my = parseFloat(kids[mid].dataset.y);
        if (Number.isNaN(my) || my <= y) lo = mid + 1;
        else hi = mid;
      }
      if (lo < kids.length) parent.insertBefore(node, kids[lo]);
      else parent.append(node);
    }

    rebuildSvg();
    updateCamButtons();
    svg.addEventListener("wheel", onWheel, { passive: false });
    svg.addEventListener("pointerdown", onDown);
    svg.addEventListener("pointermove", onMove);
    svg.addEventListener("pointerup", onUp);
    svg.addEventListener("pointercancel", onUp);
    svg.addEventListener("pointerleave", onLeave);
    svg.addEventListener("contextmenu", onContext);
    svg.addEventListener("mousedown", noAuto);
    svg.addEventListener("auxclick", noAuto);
    document.addEventListener("keydown", onKeyNav);
    const ro = new ResizeObserver(resize);
    ro.observe(root);
    resize();

    return {
      svg,
      cells,
      cell,
      mapId: m.id,
      mapKey: m.key || m.id,
      starts: m.starts || null,
      cols: m.cols,
      rows: m.rows,
      get iso() { return iso; },
      get tilt() { return tilt(); },
      setIso,
      neighbors: (c) => neighbors(c.col, c.row, m).map(([cc, rr]) => cell(cc, rr)),
      center: (c) => pos(c.col, c.row),
      layer: (name) => layers[name],
      // Ansicht auf ein Feld richten (rel = Zoom relativ zur Gesamtansicht)
      focus(c, rel = 4.5) {
        [view.cx, view.cy] = pos(c.col, c.row);
        view.scale = fit * rel;
        apply();
      },
      on(type, cb) {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(cb);
        return () => { listeners[type] = listeners[type].filter((f) => f !== cb); };
      },
      get selected() { return selected; },
      select(c) { selected = c || null; moveTo(selEl, selected); },
      // Felder mit einer CSS-Klasse einfärben; ohne cells werden die der Klasse entfernt
      highlight(list, cls = "lg-hl") {
        layers.highlight.querySelectorAll(`.${cls}`).forEach((el) => el.remove());
        const t = tilt();
        for (const c of list || []) {
          const p = document.createElementNS(SVG, "polygon");
          p.setAttribute("class", cls);
          p.setAttribute("points", hexPoints(...pos(c.col, c.row), R, t));
          p.setAttribute("vector-effect", "non-scaling-stroke");
          layers.highlight.append(p);
        }
      },
      // Element (SVG-Markup, im Feld-Mittelpunkt bei 0,0 gezeichnet, Radius ~R) aufs Feld setzen
      place(c, markup, id = c.key, opts = null) {
        pieces.get(id)?.remove();
        const g = document.createElementNS(SVG, "g");
        g.setAttribute("class", opts?.shrouded ? "lg-piece lg-shrouded" : "lg-piece");
        g.dataset.id = id;
        const [px, py] = pos(c.col, c.row);
        const yOff = iso ? -R * 0.42 : 0;
        g.setAttribute("transform", `translate(${px.toFixed(2)} ${(py + yOff).toFixed(2)})`);
        g.innerHTML = markup;
        if (iso) insertSorted(layers.pieces, g, py + 0.15);
        else layers.pieces.append(g);
        pieces.set(id, g);
        return g;
      },
      remove(id) { pieces.get(id)?.remove(); pieces.delete(id); },
      // Bild eines Rohstoff-Felds tauschen (z. B. "wueste"), null = Original
      retile(c, type) {
        const t = type || c.type;
        const useIso3d = iso && isSimonMap && !!window.LucaArt3D;
        const el = tileEls.get(c.key);
        if (el) {
          const joined = el.tagName.toLowerCase() === "g";
          const u = joined ? el.querySelector("use") : el;
          const href = joined ? (useIso3d ? `#lg-iso-groundj-${t}` : `#lg-tilej-${t}`) : (useIso3d ? `#lg-iso-ground-${t}` : `#lg-tile-${t}`);
          if (u.getAttribute("href") !== href) {
            u.setAttribute("href", href); markDirty();
            // umgewandeltes Feld (z. B. Wüste) gehört nicht mehr zur Gruppe: voller Rand
            const e = joined && el.querySelector(".lg-tile-edge");
            if (e) {
              e.dataset.join ??= e.getAttribute("d");
              e.setAttribute("d", t === c.type ? e.dataset.join : e.dataset.full);
              const col = ((window.LucaArt3D || {}).tiles || {})[t]?.edge;
              if (col) e.setAttribute("stroke", col);
            }
          }
          const title = el.querySelector("title");
          if (title) title.textContent = t === "wueste" ? "Wüste (abgeerntet)" : (NAMES[t] || NAMES[c.type]);
        }
        const pr = propEls.get(c.key);
        if (pr) {
          const href = `#lg-iso-prop-${t}`;
          if (pr.getAttribute("href") !== href) {
            pr.setAttribute("href", href); markDirty();
            // Großer Berg: ist ein Feld der Gruppe abgebaut, zerfällt er wieder in einzelne Berge
            const big = bigEls.find((b) => b.dataset.cells.split(" ").includes(c.key));
            if (big) {
              const ks = big.dataset.cells.split(" ");
              const whole = ks.every((k) => propEls.get(k)?.getAttribute("href") === big.dataset.href);
              big.setAttribute("display", whole ? "inline" : "none");
              for (const k of ks) {
                const p = propEls.get(k);
                if (p && p.dataset.under != null) { if (whole) p.setAttribute("display", "none"); else p.removeAttribute("display"); }
              }
            }
          }
          const title = pr.querySelector("title");
          if (title) title.textContent = t === "wueste" ? "Wüste (abgeerntet)" : (NAMES[t] || NAMES[c.type]);
        }
      },
      setFog: applyFog,
      // Minimap (nur Simon): terrain + Nebel + Figuren neu zeichnen
      updateMinimap(info) {
        if (!miniOffCtx) return;
        const ctx = miniOffCtx;
        const sx = MINI_W / flatBounds.w, sy = MINI_H / flatBounds.h;
        ctx.fillStyle = "#163d5c";
        ctx.fillRect(0, 0, MINI_W, MINI_H);
        const vis = info?.vis || null;
        const tileType = info?.tileType || null;
        const wet = m.deco?.wet;
        const rows = m.rows;
        const cw = Math.max(1.8, 1.5 * R * sx + 0.5);
        const ch = Math.max(1.8, H * sy + 0.5);
        for (const c of cells.values()) {
          const v = vis ? vis[c.col * rows + c.row] : 2;
          const [fx, fy] = center(c.col, c.row);
          const mx = (fx - flatBounds.x) * sx - cw / 2;
          const my = (fy - flatBounds.y) * sy - ch / 2;
          if (v === 0) {
            ctx.fillStyle = "#0e141d";
          } else {
            let col = wet?.has(c.key) ? "#3b92c7" : "#6f9b41";
            if (c.kind === "tile") {
              const tt = tileType ? tileType(c, v) : c.type;
              col = MINI_COL[tt] || col;
            }
            ctx.fillStyle = col;
          }
          ctx.fillRect(mx, my, cw, ch);
          if (v === 1) {
            ctx.fillStyle = "rgba(12, 18, 28, 0.52)";
            ctx.fillRect(mx, my, cw, ch);
          }
        }
        // Figuren & Gebäude als Punkte
        for (const dot of info?.dots || []) {
          const [fx, fy] = center(dot.col, dot.row);
          const mx = (fx - flatBounds.x) * sx;
          const my = (fy - flatBounds.y) * sy;
          ctx.globalAlpha = dot.shrouded ? 0.55 : 1;
          ctx.fillStyle = dot.color;
          ctx.beginPath();
          ctx.arc(mx, my, dot.big ? 2.8 : 2.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        miniReady = true;
        drawMiniViewport();
      },
      destroy() {
        ro.disconnect();
        document.documentElement.classList.remove("lg-dragging");
        svg.removeEventListener("wheel", onWheel);
        svg.removeEventListener("pointerdown", onDown);
        svg.removeEventListener("pointermove", onMove);
        svg.removeEventListener("pointerup", onUp);
        svg.removeEventListener("pointercancel", onUp);
        svg.removeEventListener("pointerleave", onLeave);
        svg.removeEventListener("contextmenu", onContext);
        svg.removeEventListener("mousedown", noAuto);
        svg.removeEventListener("auxclick", noAuto);
        document.removeEventListener("keydown", onKeyNav);
        root.classList.remove("lg-board-root", "lg-simon-board");
        svg.remove();
        hint.remove();
        miniWrap?.remove();
        camBar?.remove();
      },
    };
  }

  // Karten erst bei Bedarf bauen (Simon-Karte einmal ausrechnen)
  let maps = null;
  // Simon-Karten je Einstellung (Seed, Größe, Spieler, Rohstoffe) zwischenspeichern
  const simonCache = new Map();
  function simonFor(o = {}) {
    const k = [o.seed ?? "", o.size || "normal", o.players || 4, o.res || "normal"].join(":");
    if (!simonCache.has(k)) {
      if (simonCache.size > 3) simonCache.delete(simonCache.keys().next().value);
      simonCache.set(k, { ...simonMap(o), key: k });
    }
    return simonCache.get(k);
  }
  const MAPS = () => (maps ??= { classic: CLASSIC, get simon() { return simonFor(); } });

  // Klassisches Brett für die 3D-Ansicht: alle Felder des Rasters, rote Mitte als Rohstofffelder
  const classicFor = () => ({ ...CLASSIC, on: () => true, key: "classic", starts: null, deco: null });
  window.LucaBoard = { create, simonFor, classicFor, SIMON_SIZES, SIMON_RES, center, cellAt, hexPoints, neighbors, MAPS, COLS, ROWS, R, NAMES };
})();
