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
  const COLS = 25;
  const ROWS = 25;

  // Spalten mit geradem Index liegen ein halbes Feld tiefer.
  const center = (col, row) => [col * 1.5 * R, row * H + (col % 2 === 0 ? H / 2 : 0)];

  // Rohstoff-Felder (Kürzel -> Art). Die Bilder stehen unten in TILE_ART.
  const TYPES = { W: "weizen", H: "holz", S: "schafe", L: "lehm", St: "stein", E: "eisen", K: "kohle" };
  const NAMES = {
    weizen: "Weizen", holz: "Holz (Wald)", schafe: "Schafe (Fleisch)",
    lehm: "Lehm", stein: "Steinmine", eisen: "Eisenmine", kohle: "Kohlemine",
  };

  const CLASSIC_SIZE = { cols: COLS, rows: ROWS };
  // Je Reihe 5 Felder links und 5 rechts, dazwischen je ein leeres Feld.
  // In der Mitte bleiben 3 Spalten frei für den Markt.
  const LEFT_COLS = [2, 4, 6, 8, 10];
  const RIGHT_COLS = [14, 16, 18, 20, 22];
  const LAYOUT = [
    // Rasterzeile, links, rechts (Kürzel durch Leerzeichen getrennt)
    [2, "S H L E L", "S St H S W"],
    [4, "K H L H S", "St L S L K"],
    [6, "W S St L H", "L H W H St"],
    [8, "L St H L S", "H St E S L"],
    [10, "St H S St H", "St S H St H"],
    [14, "H St H S St", "H St S H St"],
    [16, "L S E St H", "S L H St L"],
    [18, "St H W H L", "H L St S W"],
    [20, "K L S L St", "S H L H K"],
    [22, "W S H St S", "L E L H S"],
  ];

  // Mitte: 3 Spalten Markt zwischen links und rechts
  const RED = [[11, 12], [11, 13], [12, 11], [12, 12], [12, 13], [13, 12], [13, 13]];
  const MARKS = [[0, 0], [24, 24], [6, 12], [18, 12]];      // graue Felder

  function classicTiles() {
    const out = [];
    for (const [row, left, right] of LAYOUT) {
      left.split(" ").forEach((t, i) => out.push({ col: LEFT_COLS[i], row, type: TYPES[t] }));
      right.split(" ").forEach((t, i) => out.push({ col: RIGHT_COLS[i], row, type: TYPES[t] }));
    }
    return out;
  }
  const CLASSIC = { id: "classic", cols: COLS, rows: ROWS, tiles: classicTiles(), red: RED, marks: MARKS };

  // Modus „Simon“: sehr große Insel mit welligem Rand, ohne Markt, mit Flüssen und einem
  // See als Deko (begehbar, ändern nichts). Fairness ohne Spiegelung: Jede Basis bekommt
  // dieselben Rohstoff-Gruppen im selben Abstand, nur in eigenen Richtungen. Die Gruppen in
  // der Mitte liegen gleich weit von Spieler 1 und 2 (und von 3 und 4) entfernt.
  // Rohstoff, Anzahl Felder, Abstand Basis -> Mitte der Gruppe (in Feldern)
  const SIMON_KIT = [
    ["holz", 6, 6], ["weizen", 8, 7], ["lehm", 5, 9], ["schafe", 6, 10], ["stein", 5, 12],
    ["holz", 7, 14], ["weizen", 10, 16], ["eisen", 5, 18], ["schafe", 5, 19], ["kohle", 4, 20],
    ["stein", 6, 22], ["lehm", 5, 23], ["holz", 6, 25], ["weizen", 7, 26],
  ];
  // Gruppen in der Mitte: Lage relativ zur Inselmitte (Anteil der Halbachsen)
  const SIMON_MIDDLE = [
    ["eisen", 8, 0, -0.4], ["eisen", 8, 0, 0.4], ["kohle", 7, -0.3, 0], ["kohle", 7, 0.3, 0],
    ["stein", 7, -0.4, -0.5], ["stein", 7, 0.4, -0.5], ["stein", 7, -0.4, 0.5], ["stein", 7, 0.4, 0.5],
  ];
  function simonMap() {
    const C = 110, Rw = 72;
    let seed = 20261217; // fester Zufall: alle Spieler bekommen dieselbe Karte
    const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const key = (c, r) => `${c},${r}`;
    const px = (c, r) => center(c, r);
    // Inselmitte, Halbachsen (Pixel) und welliger Rand
    const X0 = (C - 1) * 0.75 * R, Y0 = ((Rw - 1) * H + H / 2) / 2;
    const A = X0 - R * 0.5, B = Y0 - H * 0.3;
    const edge = (t) => (0.94 + 0.04 * Math.cos(2 * t + 0.9) + 0.035 * Math.sin(3 * t + 0.4)
      + 0.03 * Math.cos(5 * t + 1.1) + 0.02 * Math.sin(7 * t + 2.3)) / 1.07;
    const polar = (x, y) => { const u = (x - X0) / A, v = (y - Y0) / B; return [Math.hypot(u, v), Math.atan2(v, u)]; };
    const inside = (x, y, margin = 0) => { const [d, t] = polar(x, y); return d <= edge(t) - margin; };
    const land = new Set();
    for (let c = 0; c < C; c++) for (let r = 0; r < Rw; r++) if (inside(...px(c, r))) land.add(key(c, r));
    const on = (c, r) => land.has(key(c, r));
    const size = { cols: C, rows: Rw, on };
    const nb = (c, r) => neighbors(c, r, size);
    const all = [...land].map((k) => k.split(",").map(Number));
    const nearest = (x, y) => all.reduce((b, q) => (Math.hypot(px(...q)[0] - x, px(...q)[1] - y) < Math.hypot(px(...b)[0] - x, px(...b)[1] - y) ? q : b));

    // Basen: links/rechts (1, 2) und oben/unten (3, 4), je gleich weit von der Mitte
    const dx = Math.min(edge(0), edge(Math.PI)) * A - 4 * H, dy = Math.min(edge(Math.PI / 2), edge(-Math.PI / 2)) * B - 4 * H;
    const starts = [nearest(X0 - dx, Y0), nearest(X0 + dx, Y0), nearest(X0, Y0 - dy), nearest(X0, Y0 + dy)];
    const sp = starts.map((s) => px(...s));

    const used = new Map();
    const near = (c, r) => nb(c, r).some(([a, b]) => used.has(key(a, b)));
    const free = (c, r) => !used.has(key(c, r)) && !near(c, r) && sp.every(([x, y]) => Math.hypot(px(c, r)[0] - x, px(c, r)[1] - y) > 4 * H);
    // Runde Gruppe um (x, y): die n nächsten freien Felder, nur wenn sie kompakt bleibt
    function blob(type, n, x, y) {
      if (!inside(x, y, (2.5 * H) / B)) return false;
      const maxD = (Math.sqrt(n) + 1.2) * H;
      const got = all.map((q) => [q, Math.hypot(px(...q)[0] - x, px(...q)[1] - y)])
        .filter(([, d]) => d <= maxD).sort((a, b) => a[1] - b[1])
        .filter(([q]) => free(...q)).slice(0, n);
      if (got.length < n) return false;
      // Nachbarn innerhalb der Gruppe zählen nicht als „zu nah“: erst prüfen, dann setzen
      for (const [q] of got) used.set(key(...q), type);
      return true;
    }
    for (const [type, n, u, v] of SIMON_MIDDLE) blob(type, n, X0 + u * A, Y0 + v * B);
    // Jede Basis: gleiche Gruppen im gleichen Abstand, Richtung je Basis eigen (Richtung Inselmitte gestreut)
    for (const [type, n, d] of SIMON_KIT) {
      for (let p = 0; p < 4; p++) {
        const [sx, sy] = sp[p], toMid = Math.atan2(Y0 - sy, X0 - sx);
        const a0 = toMid + (rnd() * 2 - 1) * 1.35;
        let ok = false;
        for (let i = 0; i < 40 && !ok; i++) {
          const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.13;
          ok = blob(type, n, sx + Math.cos(a) * d * H, sy + Math.sin(a) * d * H);
        }
      }
    }

    // Deko: See in der Mitte, Flüsse schlängeln sich von dort schräg zur Küste
    const lakes = [[X0, Y0, 2.6 * H, 1.9 * H]];
    const rivers = [];
    for (const base of [-0.65, 0.62, Math.PI - 0.6, Math.PI + 0.66]) {
      const ph = rnd() * 6, ph2 = rnd() * 6;
      let x = X0 + Math.cos(base) * 2.2 * H, y = Y0 + Math.sin(base) * 1.6 * H;
      const pts = [[x, y]];
      for (let s = 0; s < 400; s++) {
        const h = base + 0.45 * Math.sin(s * 0.11 + ph) + 0.25 * Math.sin(s * 0.29 + ph2);
        x += Math.cos(h) * 0.5 * H; y += Math.sin(h) * 0.5 * H;
        pts.push([x, y]);
        if (!inside(x, y, -0.01)) break;
      }
      rivers.push(pts);
    }

    const tiles = [...used].map(([k, type]) => { const [col, row] = k.split(",").map(Number); return { col, row, type }; });
    return { id: "simon", cols: C, rows: Rw, on, tiles, red: [], marks: starts, starts, deco: { rivers, lakes } };
  }

  // Alle Felder des Rasters als Objekte, Schlüssel "col,row"
  const keyOf = (col, row) => `${col},${row}`;
  function buildCells(m) {
    const cells = new Map();
    for (let c = 0; c < m.cols; c++)
      for (let r = 0; r < m.rows; r++)
        if (!m.on || m.on(c, r)) cells.set(keyOf(c, r), { col: c, row: r, key: keyOf(c, r), kind: "empty", type: null, data: {} });
    for (const [c, r] of m.red) cells.get(keyOf(c, r)).kind = "market";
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
  const hexPoints = (cx, cy, r) =>
    Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 3) * i;
      return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
    }).join(" ");

  const UNIT_HEX = hexPoints(0, 0, 1);

  // Mineneingang (für Stein- und Eisenmine)
  const mine = (wood) => `
    <path d="M-.32 .75 L-.32 .2 Q0 -.12 .32 .2 L.32 .75 Z" fill="#141414"/>
    <path d="M-.4 .75 L-.4 .16 M.4 .75 L.4 .16 M-.46 .14 L.46 .14" stroke="${wood}" stroke-width=".11" stroke-linecap="round"/>`;

  // Bilder der Felder im Einheits-Sechseck (Radius 1), werden pro Feld skaliert.
  const TILE_ART = {
    // Abgeerntetes Feld: Sand mit Dünen und Kaktus
    wueste: {
      base: "#ecd59a", edge: "#b8995a",
      art: `<path d="M-1 .35 Q-.5 .05 0 .3 T1 .25 V1 H-1 Z" fill="#dcbf78"/>
            <path d="M-1 .7 Q-.4 .45 .2 .68 T1 .62 V1 H-1 Z" fill="#cfae63"/>
            <path d="M.38 .3 V-.38 M.38 -.05 Q.6 -.05 .6 -.28 M.38 .1 Q.18 .1 .18 -.12" stroke="#5c8a3a" stroke-width=".12" stroke-linecap="round" fill="none"/>
            <path d="M-.55 -.35 q.1 -.06 .2 0 M-.2 -.5 q.1 -.06 .2 0" stroke="#c9a85e" stroke-width=".04" fill="none"/>`,
    },
    weizen: {
      base: "#e2b93c", edge: "#a07e17",
      art: (() => {
        let s = "";
        for (let i = 0; i < 9; i++) {
          const x = -0.8 + i * 0.2;
          s += `<path d="M${x} .85 Q${x + .03} .1 ${x + .06} -.35" stroke="#b88d1c" stroke-width=".05" fill="none"/>
                <ellipse cx="${x + .06}" cy="-.45" rx=".07" ry=".16" fill="#f7d96a"/>`;
        }
        return `<rect x="-1" y=".4" width="2" height=".6" fill="#c99d26"/>${s}`;
      })(),
    },
    holz: {
      base: "#2f6b22", edge: "#5fd34c",
      art: [[-.5, -.15], [.05, -.35], [.5, -.05], [-.25, .4], [.3, .45]]
        .map(([x, y]) => `<rect x="${x - .05}" y="${y + .2}" width=".1" height=".18" fill="#5b3a1e"/>
                          <polygon points="${x},${y - .42} ${x - .3},${y + .22} ${x + .3},${y + .22}" fill="#3f8a28"/>
                          <polygon points="${x},${y - .42} ${x - .14},${y - .1} ${x + .16},${y - .12}" fill="#6cbb3c"/>`)
        .join(""),
    },
    schafe: {
      base: "#8fbf4a", edge: "#5d8a26",
      art: `<rect x="-1" y="-1" width="2" height=".45" fill="#b7dd72"/>
            ${[[-.38, -.05, 1], [.35, .2, -1], [-.1, .55, 1]].map(([x, y, d]) => sheep(x, y, d)).join("")}`,
    },
    lehm: {
      base: "#a65f37", edge: "#5d341f",
      art: (() => {
        let s = "";
        const rows = [[.45, [-.6, -.2, .2]], [.18, [-.4, 0]], [-.09, [-.2]]];
        for (const [y, xs] of rows)
          for (const x of xs)
            s += `<rect x="${x}" y="${y}" width=".38" height=".24" rx=".03" fill="#c9774a" stroke="#7a3f20" stroke-width=".04"/>`;
        return `<path d="M-1 .75 Q0 .55 1 .75 L1 1 L-1 1Z" fill="#7d4426"/>${s}`;
      })(),
    },
    stein: {
      base: "#8a8c8d", edge: "#4a4c4d",
      art: `<polygon points="-1,.8 -.35,-.65 .05,-.2 .35,-.7 1,.8" fill="#a3a5a6"/>
            <polygon points="-.35,-.65 -.15,-.2 .05,-.2" fill="#c4c6c6"/>
            <polygon points=".35,-.7 .55,-.25 .2,-.35" fill="#c4c6c6"/>
            ${mine("#7a5a3a")}
            <circle cx="-.62" cy=".62" r=".13" fill="#b9bbbb"/><circle cx=".6" cy=".64" r=".11" fill="#9a9c9d"/>`,
    },
    kohle: {
      base: "#2a2522", edge: "#0d0b0a",
      art: `<path d="M-1 .55 Q-.4 .3 .1 .5 T1 .4 V1 H-1 Z" fill="#4a3f38"/>
            ${[[-.45, .2, .26], [.1, .05, .32], [.5, .3, .22], [-.1, .55, .24], [.42, -.3, .18], [-.5, -.3, .2]]
              .map(([x, y, r]) => `<polygon points="${x - r},${y} ${x - r * .4},${y - r * .8} ${x + r * .6},${y - r * .7} ${x + r},${y + r * .1} ${x + r * .3},${y + r * .8} ${x - r * .7},${y + r * .6}" fill="#151312" stroke="#5a504a" stroke-width=".035"/>`).join("")}
            <path d="M.02 -.05 l.12 -.1 M-.5 .12 l.1 -.07" stroke="#8a8f99" stroke-width=".04" stroke-linecap="round"/>`,
    },
    eisen: {
      base: "#3a3c3f", edge: "#17181a",
      art: `<polygon points="-1,.8 -.4,-.6 .0,-.25 .38,-.72 1,.8" fill="#55595d"/>
            <circle cx="-.55" cy=".05" r=".07" fill="#c0643a"/><circle cx=".55" cy=".1" r=".08" fill="#c0643a"/>
            <circle cx="-.2" cy="-.3" r=".06" fill="#d9dde2"/><circle cx=".3" cy="-.35" r=".05" fill="#d9dde2"/>
            ${mine("#6b4a2e")}
            <rect x="-.75" y=".55" width=".3" height=".18" fill="#8a8f95"/><rect x=".45" y=".58" width=".3" height=".16" fill="#8a8f95"/>`,
    },
  };

  function sheep(x, y, dir) {
    return `<g transform="translate(${x} ${y}) scale(${dir} 1)">
      <rect x="-.12" y=".08" width=".05" height=".14" fill="#333"/><rect x=".08" y=".08" width=".05" height=".14" fill="#333"/>
      <ellipse cx="0" cy="0" rx=".24" ry=".16" fill="#fafafa" stroke="#cfcfcf" stroke-width=".02"/>
      <ellipse cx=".24" cy="-.06" rx=".09" ry=".07" fill="#333"/>
    </g>`;
  }

  function defs() {
    let d = `<clipPath id="lg-hex"><polygon points="${UNIT_HEX}"/></clipPath>
      <radialGradient id="lg-shine" cx="35%" cy="25%" r="80%">
        <stop offset="0" stop-color="#fff" stop-opacity=".25"/>
        <stop offset=".6" stop-color="#fff" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity=".2"/>
      </radialGradient>`;
    for (const [name, t] of Object.entries(TILE_ART)) {
      d += `<g id="lg-tile-${name}">
          <polygon points="${UNIT_HEX}" transform="translate(.06 .1)" fill="#000" opacity=".25"/>
          <g clip-path="url(#lg-hex)">
            <polygon points="${UNIT_HEX}" fill="${t.base}"/>
            ${t.art}
            <polygon points="${UNIT_HEX}" fill="url(#lg-shine)"/>
          </g>
          <polygon points="${UNIT_HEX}" fill="none" stroke="${t.edge}" stroke-width=".09"/>
        </g>`;
    }
    return `<defs>${d}</defs>`;
  }

  function boardSvg(m) {
    // Leeres Raster als ein einziger Pfad (schnell, auch bei vielen Feldern)
    let grid = "";
    for (let c = 0; c < m.cols; c++)
      for (let r = 0; r < m.rows; r++) if (!m.on || m.on(c, r)) grid += `M${hexPoints(...center(c, r), R)}Z`;

    const solid = (list, fill, stroke) =>
      list.map(([c, r]) => `<polygon points="${hexPoints(...center(c, r), R)}" fill="${fill}" stroke="${stroke}" vector-effect="non-scaling-stroke"/>`).join("");

    const tileEls = m.tiles
      .map(({ col, row, type }) => {
        const [x, y] = center(col, row);
        return `<use class="lg-tile" data-key="${col},${row}" href="#lg-tile-${type}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${R * 0.93})"><title>${NAMES[type]}</title></use>`;
      })
      .join("");

    // Deko (nur Simon): Meer rund um die Insel, See und Flüsse unter den Rohstoffen
    let sea = "", water = "";
    if (m.on) {
      const b = boundsOf(m);
      sea = `<rect x="${b.x - 4000}" y="${b.y - 4000}" width="${b.w + 8000}" height="${b.h + 8000}" fill="#cfe6f5"/>`;
    }
    if (m.deco) {
      const line = (pts) => "M" + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L");
      const ell = (pad) => m.deco.lakes.map(([x, y, rx, ry]) => `<ellipse cx="${x}" cy="${y}" rx="${rx + pad}" ry="${ry + pad}"/>`).join("");
      const riv = m.deco.rivers.map(line).join("");
      water = `<g class="lg-deco" pointer-events="none">
        <g fill="#8cc7ec">${ell(R * 0.25)}</g>
        <path d="${riv}" fill="none" stroke="#8cc7ec" stroke-width="${R * 0.8}" stroke-linecap="round" stroke-linejoin="round"/>
        <g fill="#b9e0f8">${ell(0)}</g>
        <path d="${riv}" fill="none" stroke="#b9e0f8" stroke-width="${R * 0.45}" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`;
    }

    return `${defs()}
      ${sea}
      <path d="${grid}" fill="#fff" stroke="#c9cdd3" stroke-width="1" vector-effect="non-scaling-stroke"/>
      ${water}
      ${solid(m.marks, "#cfd6de", "#b3bcc7")}
      ${solid(m.red, "#ff3b3b", "#e02a2a")}
      <g class="lg-layer-tiles">${tileEls}</g>
      <g class="lg-layer-highlight"></g>
      <g class="lg-layer-pieces"></g>
      <polygon class="lg-hover" points="${hexPoints(0, 0, R)}" vector-effect="non-scaling-stroke" visibility="hidden"/>
      <polygon class="lg-selected" points="${hexPoints(0, 0, R)}" vector-effect="non-scaling-stroke" visibility="hidden"/>
      <g class="lg-layer-overlay"></g>`;
  }

  // Ausmaße inkl. Rand
  const PAD = R * 0.8;
  const boundsOf = (m) => ({
    x: -R - PAD,
    y: -H / 2 - PAD,
    w: (m.cols - 1) * 1.5 * R + 2 * R + 2 * PAD,
    h: m.rows * H + H / 2 + 2 * PAD,
  });

  // ---------- Ansicht + Zoom ----------
  // mapId: "classic" (25×25 mit Markt) oder "simon" (ovale Insel, Rohstoffe in Gruppen)
  function create(root, mapId = "classic") {
    const m = MAPS()[mapId] || CLASSIC;
    const BOUNDS = boundsOf(m);
    root.classList.add("lg-board-root");
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "lg-board");
    svg.innerHTML = boardSvg(m);
    const hint = document.createElement("div");
    hint.className = "lg-zoom-hint";
    root.append(svg, hint);

    const cells = buildCells(m);
    const cell = (col, row) => cells.get(keyOf(col, row)) || null;
    const $ = (sel) => svg.querySelector(sel);
    const layers = {
      tiles: $(".lg-layer-tiles"), highlight: $(".lg-layer-highlight"), pieces: $(".lg-layer-pieces"), overlay: $(".lg-layer-overlay"),
    };
    const hoverEl = $(".lg-hover"), selEl = $(".lg-selected");
    const listeners = { click: [], hover: [], context: [] };
    const emit = (type, ...a) => listeners[type].forEach((cb) => { try { cb(...a); } catch (err) { console.error(err); } });
    const moveTo = (el, c) => {
      if (!c) return el.setAttribute("visibility", "hidden");
      const [x, y] = center(c.col, c.row);
      el.setAttribute("transform", `translate(${x} ${y})`);
      el.setAttribute("visibility", "visible");
    };

    const MAX_ZOOM = 6 * Math.max(1, BOUNDS.w / boundsOf(CLASSIC).w); // große Karten: weiter reinzoomen
    const MIN_ZOOM = 0.4; // so weit rauszoomen, dass rundherum Platz ist
    let W = 1, Hpx = 1, fit = 1;
    const view = { cx: BOUNDS.x + BOUNDS.w / 2, cy: BOUNDS.y + BOUNDS.h / 2, scale: 1 };

    function clamp() {
      view.scale = Math.min(fit * MAX_ZOOM, Math.max(fit * MIN_ZOOM, view.scale));
      // Spielfeld bleibt immer im Bild: reingezoomt bis an den Rand,
      // rausgezoomt frei verschiebbar, solange es ganz sichtbar ist
      for (const [k, start, size, px] of [["cx", BOUNDS.x, BOUNDS.w, W], ["cy", BOUNDS.y, BOUNDS.h, Hpx]]) {
        const half = px / view.scale / 2;
        const a = start + half, b = start + size - half;
        view[k] = Math.min(Math.max(a, b), Math.max(Math.min(a, b), view[k]));
      }
    }

    function apply() {
      clamp();
      const vw = W / view.scale, vh = Hpx / view.scale;
      svg.setAttribute("viewBox", `${view.cx - vw / 2} ${view.cy - vh / 2} ${vw} ${vh}`);
      hint.textContent = `${Math.round((view.scale / fit) * 100)} % · Mausrad zum Zoomen, ziehen zum Verschieben, klicken zum Auswählen`;
    }

    function resize() {
      const rect = root.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const rel = view.scale / fit;
      W = rect.width; Hpx = rect.height;
      fit = Math.min(W / BOUNDS.w, Hpx / BOUNDS.h);
      view.scale = fit * rel;
      apply();
    }

    function onWheel(e) {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * Hpx : e.deltaY;
      const rect = svg.getBoundingClientRect();
      const mx = e.clientX - rect.left - W / 2, my = e.clientY - rect.top - Hpx / 2;
      // Punkt unter der Maus bleibt beim Zoomen an seiner Stelle
      const px = view.cx + mx / view.scale, py = view.cy + my / view.scale;
      view.scale *= Math.exp(-dy * 0.0015);
      clamp();
      view.cx = px - mx / view.scale;
      view.cy = py - my / view.scale;
      apply();
    }

    // Bildschirm -> Welt -> Feld
    function cellFromEvent(e) {
      const rect = svg.getBoundingClientRect();
      const x = view.cx + (e.clientX - rect.left - W / 2) / view.scale;
      const y = view.cy + (e.clientY - rect.top - Hpx / 2) / view.scale;
      const cr = cellAt(x, y, m);
      return cr ? cell(cr[0], cr[1]) : null;
    }

    let hovered = null;
    function setHover(c) {
      if (c === hovered) return;
      hovered = c;
      moveTo(hoverEl, c);
      emit("hover", c);
    }

    // Linke Taste: kurz klicken = Feld anklicken, gedrückt ziehen = verschieben.
    // Mittlere Taste: immer verschieben. Erst ab ein paar Pixeln gilt es als Ziehen.
    const DRAG_PX = 5;
    let drag = null;
    function onDown(e) {
      if (e.button !== 0 && e.button !== 1) return;
      e.preventDefault(); // verhindert Auto-Scroll bei der mittleren Taste
      drag = { id: e.pointerId, button: e.button, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: e.button === 1 };
      try { svg.setPointerCapture(e.pointerId); } catch { /* z. B. Zeiger schon weg */ }
      if (drag.moved) svg.classList.add("dragging");
    }
    function onMove(e) {
      if (!drag || e.pointerId !== drag.id) {
        if (e.pointerType === "mouse") setHover(cellFromEvent(e));
        return;
      }
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_PX) return;
      if (!drag.moved) { drag.moved = true; svg.classList.add("dragging"); setHover(null); }
      view.cx -= (e.clientX - drag.x) / view.scale;
      view.cy -= (e.clientY - drag.y) / view.scale;
      drag.x = e.clientX; drag.y = e.clientY;
      apply();
    }
    function onUp(e) {
      if (!drag || e.pointerId !== drag.id) return;
      const wasClick = e.type === "pointerup" && drag.button === 0 && !drag.moved;
      drag = null;
      svg.classList.remove("dragging");
      const c = cellFromEvent(e);
      if (e.pointerType === "mouse") setHover(c);
      if (wasClick && c) emit("click", c, e);
    }
    const onLeave = () => { if (!drag) setHover(null); };
    function onContext(e) {
      e.preventDefault();
      const c = cellFromEvent(e);
      if (c) emit("context", c, e);
    }
    const noAuto = (e) => { if (e.button === 1) e.preventDefault(); };

    svg.addEventListener("wheel", onWheel, { passive: false });
    svg.addEventListener("pointerdown", onDown);
    svg.addEventListener("pointermove", onMove);
    svg.addEventListener("pointerup", onUp);
    svg.addEventListener("pointercancel", onUp);
    svg.addEventListener("pointerleave", onLeave);
    svg.addEventListener("contextmenu", onContext);
    svg.addEventListener("mousedown", noAuto);
    svg.addEventListener("auxclick", noAuto);
    const ro = new ResizeObserver(resize);
    ro.observe(root);
    resize();

    const pieces = new Map();
    let selected = null;

    return {
      svg,
      cells,
      cell,
      mapId: m.id,
      starts: m.starts || null,
      cols: m.cols,
      rows: m.rows,
      neighbors: (c) => neighbors(c.col, c.row, m).map(([cc, rr]) => cell(cc, rr)),
      center: (c) => center(c.col, c.row),
      layer: (name) => layers[name],
      // Ansicht auf ein Feld richten (rel = Zoom relativ zur Gesamtansicht)
      focus(c, rel = 4) {
        [view.cx, view.cy] = center(c.col, c.row);
        view.scale = fit * rel;
        apply();
      },
      on(type, cb) {
        listeners[type].push(cb);
        return () => { listeners[type] = listeners[type].filter((f) => f !== cb); };
      },
      get selected() { return selected; },
      select(c) { selected = c || null; moveTo(selEl, selected); },
      // Felder mit einer CSS-Klasse einfärben; ohne cells werden die der Klasse entfernt
      highlight(list, cls = "lg-hl") {
        layers.highlight.querySelectorAll(`.${cls}`).forEach((el) => el.remove());
        for (const c of list || []) {
          const p = document.createElementNS(SVG, "polygon");
          p.setAttribute("class", cls);
          p.setAttribute("points", hexPoints(...center(c.col, c.row), R));
          p.setAttribute("vector-effect", "non-scaling-stroke");
          layers.highlight.append(p);
        }
      },
      // Element (SVG-Markup, im Feld-Mittelpunkt bei 0,0 gezeichnet, Radius ~R) aufs Feld setzen
      place(c, markup, id = c.key) {
        pieces.get(id)?.remove();
        const g = document.createElementNS(SVG, "g");
        g.setAttribute("class", "lg-piece");
        g.dataset.id = id;
        g.setAttribute("transform", `translate(${center(c.col, c.row).join(" ")})`);
        g.innerHTML = markup;
        layers.pieces.append(g);
        pieces.set(id, g);
        return g;
      },
      remove(id) { pieces.get(id)?.remove(); pieces.delete(id); },
      // Bild eines Rohstoff-Felds tauschen (z. B. "wueste"), null = Original
      retile(c, type) {
        const el = layers.tiles?.querySelector(`[data-key="${c.col},${c.row}"]`);
        if (!el) return;
        const t = type || c.type;
        if (el.getAttribute("href") !== `#lg-tile-${t}`) el.setAttribute("href", `#lg-tile-${t}`);
        const title = el.querySelector("title");
        if (title) title.textContent = type === "wueste" ? "Wüste (abgeerntet)" : NAMES[c.type];
      },
      destroy() {
        ro.disconnect();
        svg.removeEventListener("wheel", onWheel);
        svg.removeEventListener("pointerdown", onDown);
        svg.removeEventListener("pointermove", onMove);
        svg.removeEventListener("pointerup", onUp);
        svg.removeEventListener("pointercancel", onUp);
        svg.removeEventListener("pointerleave", onLeave);
        svg.removeEventListener("contextmenu", onContext);
        svg.removeEventListener("mousedown", noAuto);
        svg.removeEventListener("auxclick", noAuto);
        root.classList.remove("lg-board-root");
        svg.remove();
        hint.remove();
      },
    };
  }

  // Karten erst bei Bedarf bauen (Simon-Karte einmal ausrechnen)
  let maps = null;
  const MAPS = () => (maps ??= { classic: CLASSIC, simon: simonMap() });

  window.LucaBoard = { create, center, cellAt, hexPoints, neighbors, MAPS, COLS, ROWS, R, NAMES };
})();
