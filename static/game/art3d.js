// 3D-Grafiken für den Spielmodus „Simon“: Felder und Figuren wie kleine Dioramen,
// leicht von schräg oben gesehen, Licht von oben links.
// Felder: gleiches Format wie TILE_ART in board.js (base, edge, art) plus gemeinsame <defs>.
// Figuren: (slot) => SVG-String um (0,0), Größe wie ART in game.js (viewBox -20 -20 40 40).
(function () {
  "use strict";

  // ---------- Hilfen ----------
  const f = (n) => +n.toFixed(2);
  // Farbe aufhellen (k > 0) oder abdunkeln (k < 0)
  function mix(hex, k) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const v = parseInt(m[1], 16);
    const ch = [v >> 16, (v >> 8) & 255, v & 255].map((c) => Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k)));
    return "#" + ch.map((c) => c.toString(16).padStart(2, "0")).join("");
  }
  const poly = (pts, fill, extra = "") => `<polygon points="${pts.map((p) => p.map(f).join(",")).join(" ")}" fill="${fill}" ${extra}/>`;

  // ---------- Gemeinsame Verläufe (einmal in defs, keine Filter) ----------
  const rg = (id, c0, c1, c2) => `<radialGradient id="${id}" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="${c0}"/><stop offset=".55" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient>`;
  const lg = (id, c0, c1, x2 = 1, y2 = 0) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${c0}"/><stop offset="1" stop-color="${c1}"/></linearGradient>`;
  const DEFS =
    rg("lg3d-leaf", "#a6e06a", "#4a9a2e", "#1d5a1c") +
    rg("lg3d-wool", "#ffffff", "#f1f1ec", "#c3c6c0") +
    rg("lg3d-coal", "#5b6068", "#1c1e22", "#07080a") +
    rg("lg3d-grass", "#b4dd6c", "#8fbf4a", "#5f9a30") +
    rg("lg3d-wheat", "#f0cf5e", "#dba92e", "#a97a14") +
    rg("lg3d-clay", "#c9784a", "#a65f37", "#6d3a1e") +
    rg("lg3d-rock", "#9b9d9e", "#797b7d", "#4f5153") +
    rg("lg3d-iron", "#575c63", "#3b3e44", "#1c1e22") +
    rg("lg3d-coalg", "#3b3633", "#26221f", "#0f0d0c") +
    rg("lg3d-sand", "#f5e2ac", "#ecd59a", "#cfb072") +
    rg("lg3d-hay", "#f4d76e", "#e0b23c", "#b0801a") +
    lg("lg3d-trunk", "#8a5a2e", "#4a2c14") +
    lg("lg3d-dune", "#f8e8b8", "#d9b972", 0.3, 1) +
    lg("lg3d-duneS", "#d4b26a", "#b8944c", 0.3, 1) +
    lg("lg3d-cact", "#8bc05a", "#3f7a2a") +
    lg("lg3d-steel", "#e8ecf0", "#7d858e", 0.4, 1) +
    lg("lg3d-pit", "#4a2812", "#8a4a28", 0, 1) +
    // Age-of-Empires Umgebung: tiefes Meer, sonnige Wiese, Klippen
    rg("lg3d-sea", "#3780ad", "#245d87", "#163d5c") +
    rg("lg3d-meadow", "#96bf5c", "#7ba648", "#5f8834") +
    lg("lg3d-cliff", "#876f52", "#4e3f2d", 0, 1) +
    lg("lg3d-river", "#7bcaf0", "#3a8fc2", 0, 1);

  // ---------- Felder ----------
  const shadow = (x, y, rx, ry, o = 0.3) => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}" fill="#000" opacity="${o}"/>`;

  // Rundbaum mit Stamm und Schatten (aufrecht für 3D-Ansicht)
  function tree(x, y, s) {
    return `${shadow(x + 0.1 * s, y + 0.02 * s, 0.26 * s, 0.08 * s, 0.35)}
      <rect x="${f(x - 0.045 * s)}" y="${f(y - 0.14 * s)}" width="${f(0.09 * s)}" height="${f(0.17 * s)}" fill="url(#lg3d-trunk)"/>
      <circle cx="${f(x)}" cy="${f(y - 0.3 * s)}" r="${f(0.27 * s)}" fill="url(#lg3d-leaf)"/>
      <circle cx="${f(x - 0.1 * s)}" cy="${f(y - 0.42 * s)}" r="${f(0.17 * s)}" fill="url(#lg3d-leaf)"/>
      <circle cx="${f(x + 0.1 * s)}" cy="${f(y - 0.26 * s)}" r="${f(0.15 * s)}" fill="#1d5a1c" opacity=".25"/>`;
  }

  // Höherer, aufrechter 3D-Baum für die schräge AoE-Karte (ragt über das Feld hinaus)
  function isoTree(x, y, s) {
    return `${shadow(x + 0.12 * s, y + 0.03 * s, 0.28 * s, 0.09 * s, 0.32)}
      <rect x="${f(x - 0.05 * s)}" y="${f(y - 0.24 * s)}" width="${f(0.1 * s)}" height="${f(0.28 * s)}" rx="${f(0.02 * s)}" fill="url(#lg3d-trunk)"/>
      <circle cx="${f(x - 0.13 * s)}" cy="${f(y - 0.38 * s)}" r="${f(0.22 * s)}" fill="url(#lg3d-leaf)"/>
      <circle cx="${f(x + 0.13 * s)}" cy="${f(y - 0.36 * s)}" r="${f(0.21 * s)}" fill="#2b6e22"/>
      <circle cx="${f(x)}" cy="${f(y - 0.48 * s)}" r="${f(0.27 * s)}" fill="url(#lg3d-leaf)"/>
      <circle cx="${f(x - 0.08 * s)}" cy="${f(y - 0.6 * s)}" r="${f(0.17 * s)}" fill="url(#lg3d-leaf)"/>`;
  }

  function sheep(x, y, dir, s = 1) {
    return `<g transform="translate(${x} ${y}) scale(${dir * s} ${s})">
      ${shadow(0.03, 0.17, 0.3, 0.07, 0.3)}
      <rect x="-.14" y=".08" width=".055" height=".1" rx=".02" fill="#3a3330"/><rect x=".08" y=".08" width=".055" height=".1" rx=".02" fill="#3a3330"/>
      <rect x="-.06" y=".09" width=".05" height=".09" rx=".02" fill="#25201e"/><rect x=".16" y=".09" width=".05" height=".09" rx=".02" fill="#25201e"/>
      <circle cx="-.12" cy="0" r=".13" fill="url(#lg3d-wool)"/><circle cx=".1" cy="0" r=".14" fill="url(#lg3d-wool)"/>
      <circle cx="-.02" cy="-.08" r=".14" fill="url(#lg3d-wool)"/><circle cx="-.02" cy=".05" r=".13" fill="url(#lg3d-wool)"/>
      <circle cx=".2" cy="-.03" r=".1" fill="url(#lg3d-wool)"/>
      <ellipse cx=".3" cy="-.03" rx=".075" ry=".085" fill="#4a423d"/>
      <ellipse cx=".26" cy="-.09" rx=".035" ry=".02" fill="#332d29" transform="rotate(-30 .26 -.09)"/>
      <circle cx=".32" cy="-.05" r=".015" fill="#fff"/>
    </g>`;
  }

  // Würfel/Ziegel mit Oberseite, Front und Seite (Tiefe d nach rechts oben)
  function slab(x, y, w, h, d, c) {
    const dy = d * 0.5;
    return poly([[x, y], [x + w, y], [x + w + d, y - dy], [x + d, y - dy]], mix(c, 0.25)) +
      poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], c) +
      poly([[x + w, y], [x + w + d, y - dy], [x + w + d, y + h - dy], [x + w, y + h]], mix(c, -0.3));
  }

  // Felsbrocken mit Facetten
  function rock(cx, cy, r, c, sh = true) {
    const P = [[-1, 0.1], [-0.4, -0.8], [0.5, -0.7], [1, 0.1], [0.4, 0.8], [-0.6, 0.7]].map(([a, b]) => [cx + a * r, cy + b * r]);
    const O = [cx - 0.05 * r, cy - 0.05 * r];
    const k = [0.1, 0.32, -0.05, -0.32, -0.2, 0.0];
    let s = sh ? shadow(cx + 0.15 * r, cy + 0.75 * r, r * 1.05, r * 0.25, 0.3) : "";
    for (let i = 0; i < 6; i++) s += poly([P[i], P[(i + 1) % 6], O], mix(c, k[i]));
    return s;
  }

  // Mineneingang mit Holzbalken
  const mineDoor = (x, y, w, wood) => `
    <path d="M${x - w} ${y} V${y - w * 0.8} Q${x} ${y - w * 1.7} ${x + w} ${y - w * 0.8} V${y} Z" fill="#0c0c0e"/>
    <path d="M${x - w} ${y} V${y - w * 0.8} Q${x} ${y - w * 1.7} ${x + w} ${y - w * 0.8} V${y}" fill="none" stroke="${wood}" stroke-width=".07" stroke-linejoin="round"/>
    <path d="M${x - w - 0.04} ${y - w * 0.85} H${x + w + 0.04}" stroke="${mix(wood, 0.25)}" stroke-width=".06" stroke-linecap="round"/>`;

  function wheatRows(rows = [[-0.42, 0.14, 0.9], [-0.15, 0.17, 0.95], [0.14, 0.2, 1], [0.44, 0.24, 1.05]], n = 8, span = 1.9) {
    let s = "";
    rows.forEach(([y, h, sc], ri) => {
      for (let i = 0; i < n; i++) {
        const x = -span / 2 + (i + (ri % 2) * 0.45) * (span / (n - 1));
        const top = y - h * 2.2 * sc;
        s += `<path d="M${f(x)} ${f(y + 0.12)} Q${f(x + 0.015)} ${f(y - 0.1)} ${f(x + 0.03)} ${f(top)}" stroke="#9c7414" stroke-width="${f(0.04 * sc)}" fill="none"/>`;
        for (let g = 0; g < 4; g++)
          s += `<ellipse cx="${f(x + 0.03 + (g % 2 ? 0.035 : 0) * sc)}" cy="${f(top - g * 0.065 * sc + 0.03)}" rx="${f(0.045 * sc)}" ry="${f(0.07 * sc)}" fill="${g % 2 ? "#f6dc7a" : "#e6bb45"}" transform="rotate(${g % 2 ? 22 : -18} ${f(x + 0.03)} ${f(top - g * 0.065)})"/>`;
        s += `<path d="M${f(x + 0.03)} ${f(top - 0.2 * sc)} v-.1" stroke="#d9b13e" stroke-width=".015"/>`;
      }
    });
    return s;
  }

  const coalChunks = (list) => list.sort((a, b) => a[1] - b[1]).map(([x, y, r]) => {
    const P = [[-1, .1], [-.4, -.85], [.5, -.75], [1, .05], [.45, .8], [-.6, .75]].map(([a, b]) => [x + a * r, y + b * r]);
    const O = [x - .05 * r, y - .05 * r];
    const c = ["#4d535c", "#33373d", "#16181c", "#0a0b0d", "#0d0e10", "#1f2227"];
    let s = shadow(x + .12 * r, y + .75 * r, r, r * .25, .4);
    for (let i = 0; i < 6; i++) s += poly([P[i], P[(i + 1) % 6], O], c[i]);
    s += poly([P[1], P[2], [x + .1 * r, y - .45 * r], [x - .35 * r, y - .4 * r]], "#aab4c4", 'opacity=".55"');
    s += `<circle cx="${f(x - .35 * r)}" cy="${f(y - .15 * r)}" r="${f(.1 * r)}" fill="#fff" opacity=".7"/>`;
    return s;
  }).join("");

  const tiles = {
    wueste: {
      base: "url(#lg3d-sand)", edge: "#9c7f43", rim: "#b59555",
      ground: `<path d="M-1 .1 Q-.5 -.25 .1 -.05 T1 -.1 V1 H-1 Z" fill="url(#lg3d-dune)"/>
            <path d="M-1 .1 Q-.5 -.25 .1 -.05 T1 -.1 L1 .08 Q.5 .15 .1 .2 T-1 .3 Z" fill="url(#lg3d-duneS)" opacity=".7"/>
            <path d="M-1 .55 Q-.4 .25 .3 .5 T1 .4 V1 H-1 Z" fill="url(#lg3d-dune)"/>
            <path d="M-1 .55 Q-.4 .25 .3 .5 T1 .4 L1 .55 Q.4 .7 .3 .66 T-1 .75 Z" fill="url(#lg3d-duneS)" opacity=".7"/>
            <path d="M-.7 -.4 q.15 -.07 .3 0 M-.3 -.55 q.15 -.07 .3 0 M.1 -.45 q.15 -.07 .3 0 M-.55 .85 q.15 -.06 .3 0 M.2 .82 q.15 -.06 .3 0" stroke="#c8a55c" stroke-width=".03" fill="none" stroke-linecap="round"/>`,
      prop: `${shadow(.46, .16, .22, .06, .3)}
            <path d="M.34 .14 V-.48 Q.34 -.56 .42 -.56 Q.5 -.56 .5 -.48 V.14 Z" fill="url(#lg3d-cact)"/>
            <path d="M.34 -.14 Q.16 -.14 .16 -.3 V-.38 Q.16 -.44 .22 -.44 Q.27 -.44 .27 -.38 V-.26 Q.27 -.21 .34 -.21 Z" fill="url(#lg3d-cact)"/>
            <path d="M.5 -.2 Q.68 -.2 .68 -.36 V-.45 Q.68 -.5 .62 -.5 Q.57 -.5 .57 -.45 V-.32 Q.57 -.27 .5 -.27 Z" fill="url(#lg3d-cact)"/>
            <path d="M.41 .12 V-.48" stroke="#2f5f1f" stroke-width=".018" opacity=".55"/>
            ${rock(-.46, .26, .12, "#b59a68")}${rock(-.2, -.12, .08, "#b59a68")}`,
      art: `<path d="M-1 .1 Q-.5 -.25 .1 -.05 T1 -.1 V1 H-1 Z" fill="url(#lg3d-dune)"/>
            <path d="M-1 .1 Q-.5 -.25 .1 -.05 T1 -.1 L1 .08 Q.5 .15 .1 .2 T-1 .3 Z" fill="url(#lg3d-duneS)" opacity=".7"/>
            <path d="M-1 .55 Q-.4 .25 .3 .5 T1 .4 V1 H-1 Z" fill="url(#lg3d-dune)"/>
            <path d="M-1 .55 Q-.4 .25 .3 .5 T1 .4 L1 .55 Q.4 .7 .3 .66 T-1 .75 Z" fill="url(#lg3d-duneS)" opacity=".7"/>
            <path d="M-.7 -.4 q.15 -.07 .3 0 M-.3 -.55 q.15 -.07 .3 0 M.1 -.45 q.15 -.07 .3 0 M-.55 .85 q.15 -.06 .3 0 M.2 .82 q.15 -.06 .3 0" stroke="#c8a55c" stroke-width=".03" fill="none" stroke-linecap="round"/>
            ${shadow(.5, .24, .2, .05, .3)}
            <path d="M.4 .22 V-.3 Q.4 -.38 .47 -.38 Q.54 -.38 .54 -.3 V.22 Z" fill="url(#lg3d-cact)"/>
            <path d="M.4 0 Q.25 0 .25 -.15 V-.22 Q.25 -.27 .3 -.27 Q.34 -.27 .34 -.22 V-.12 Q.34 -.07 .4 -.07 Z" fill="url(#lg3d-cact)"/>
            <path d="M.54 -.06 Q.7 -.06 .7 -.2 V-.28 Q.7 -.33 .65 -.33 Q.6 -.33 .6 -.28 V-.17 Q.6 -.12 .54 -.12 Z" fill="url(#lg3d-cact)"/>
            <path d="M.46 .2 V-.32" stroke="#2f5f1f" stroke-width=".015" opacity=".6"/>
            ${rock(-.5, .55, .1, "#b59a68")}${rock(-.18, -.2, .07, "#b59a68")}`,
    },
    weizen: {
      base: "url(#lg3d-wheat)", edge: "#8d6a12", rim: "#8f6c16",
      ground: `<path d="M-1 -1 H1 V1 H-1 Z" fill="#cfa12c"/>
            <path d="M-1 -.5 H1 M-1 -.2 H1 M-1 .1 H1 M-1 .4 H1 M-1 .7 H1" stroke="#9e7214" stroke-width=".06" opacity=".55"/>`,
      prop: `${wheatRows([[-0.22, 0.14, 0.88], [0.02, 0.16, 0.94], [0.26, 0.18, 1.0]], 7, 1.25)}
            ${shadow(-.38, .36, .28, .08, .32)}
            <path d="M-.64 .36 Q-.64 -.12 -.38 -.18 Q-.12 -.12 -.12 .36 Z" fill="url(#lg3d-hay)"/>
            <path d="M-.64 .36 Q-.64 -.12 -.38 -.18 Q-.12 -.12 -.12 .36 Z" fill="none" stroke="#a97a14" stroke-width=".022"/>
            <path d="M-.56 .16 Q-.38 .08 -.2 .16 M-.6 .27 Q-.38 .19 -.16 .27" stroke="#b0801a" stroke-width=".025" fill="none"/>`,
      art: `<path d="M-1 -1 H1 V1 H-1 Z" fill="#d9ad38"/>
            <path d="M-1 -.5 H1 M-1 -.2 H1 M-1 .1 H1 M-1 .4 H1 M-1 .7 H1" stroke="#a97a14" stroke-width=".05" opacity=".5"/>
            ${wheatRows()}
            ${shadow(-.45, .78, .28, .06, .3)}
            <path d="M-.7 .78 Q-.7 .35 -.45 .3 Q-.2 .35 -.2 .78 Z" fill="url(#lg3d-hay)"/>
            <path d="M-.7 .78 Q-.7 .35 -.45 .3 Q-.2 .35 -.2 .78 Z" fill="none" stroke="#a97a14" stroke-width=".02"/>
            <path d="M-.62 .6 Q-.45 .52 -.28 .6 M-.66 .7 Q-.45 .62 -.24 .7" stroke="#b0801a" stroke-width=".025" fill="none"/>`,
    },
    holz: {
      base: "url(#lg3d-grass)", edge: "#2f6b22", rim: "#366122",
      ground: `<path d="M-1 -1 H1 V1 H-1Z" fill="#4f852a"/>
            <ellipse cx="-.05" cy=".05" rx=".88" ry=".62" fill="#6aa036" opacity=".65"/>
            <ellipse cx=".12" cy=".18" rx=".65" ry=".38" fill="#2f5e1c" opacity=".32"/>`,
      prop: `${[[-0.45, -0.22, 0.82], [0.42, -0.25, 0.78], [0.0, -0.15, 0.96], [-0.52, 0.14, 0.92], [0.18, 0.12, 1.0], [0.54, 0.18, 0.86], [-0.18, 0.38, 1.04], [0.3, 0.4, 0.94]]
              .sort((a, b) => a[1] - b[1]).map(([x, y, s]) => isoTree(x, y, s)).join("")}`,
      art: `<path d="M-1 -1 H1 V1 H-1Z" fill="#5f9a30"/>
            <ellipse cx="-.1" cy=".1" rx=".9" ry=".6" fill="#77ad3c" opacity=".6"/>
            ${[[-0.62, -0.35, 0.75], [0.55, -0.4, 0.7], [-0.15, -0.3, 0.9], [-0.7, 0.2, 0.9], [0.2, 0.15, 1], [0.7, 0.25, 0.85], [-0.3, 0.7, 1.05], [0.35, 0.78, 0.95]]
              .sort((a, b) => a[1] - b[1]).map(([x, y, s]) => tree(x, y + 0.2, s)).join("")}`,
    },
    schafe: {
      base: "url(#lg3d-grass)", edge: "#5d8a26", rim: "#567d26",
      ground: `<ellipse cx="-.3" cy="-.3" rx=".58" ry=".24" fill="#c4e682" opacity=".55"/>
            <ellipse cx=".35" cy=".35" rx=".55" ry=".22" fill="#6fa832" opacity=".48"/>
            <circle cx=".62" cy="-.2" r=".05" fill="#fff"/><circle cx="-.6" cy=".35" r=".045" fill="#ffe36a"/><circle cx=".1" cy="-.42" r=".04" fill="#fff"/>`,
      prop: `${sheep(-0.32, -0.16, 1, 1.15)}${sheep(0.36, 0.04, -1, 1.2)}${sheep(-0.08, 0.28, 1, 1.25)}`,
      art: `<ellipse cx="-.4" cy="-.5" rx=".5" ry=".14" fill="#c4e682" opacity=".5"/>
            <ellipse cx=".5" cy=".6" rx=".5" ry=".12" fill="#6fa832" opacity=".5"/>
            <path d="M-.9 .05 l.04 -.1 l.04 .1 M.1 -.65 l.04 -.1 l.04 .1 M.8 .3 l.04 -.1 l.04 .1 M-.2 .9 l.04 -.1 l.04 .1" stroke="#4f8a24" stroke-width=".03" fill="none"/>
            <circle cx=".75" cy="-.35" r=".05" fill="#fff"/><circle cx="-.75" cy=".6" r=".04" fill="#ffe36a"/><circle cx=".15" cy=".05" r=".04" fill="#fff"/>
            ${sheep(-0.35, -0.12, 1, 1.15)}${sheep(0.42, 0.18, -1, 1.2)}${sheep(-0.1, 0.62, 1, 1.25)}`,
    },
    lehm: {
      base: "url(#lg3d-clay)", edge: "#5d341f", rim: "#63351d",
      ground: `<ellipse cx="-.08" cy="-.18" rx=".76" ry=".38" fill="url(#lg3d-pit)"/>
            <ellipse cx="-.15" cy="-.22" rx=".54" ry=".25" fill="#5c3017"/>
            <ellipse cx="-.26" cy="-.28" rx=".24" ry=".09" fill="#7a4526" opacity=".8"/>
            <path d="M-.84 .04 Q-.08 .32 .68 .04" stroke="#d98d5e" stroke-width=".045" fill="none" opacity=".7"/>`,
      prop: `${shadow(.06, .42, .72, .14, .32)}
            ${[-.55, -.18, .19].map((x) => slab(x - 0.06, 0.26, 0.35, 0.14, 0.14, "#c9774a")).join("")}
            ${[-.37, 0].map((x) => slab(x - 0.06, 0.11, 0.35, 0.14, 0.14, "#d1805a")).join("")}
            ${slab(-.19, -.04, .35, .14, .14, "#dc8f64")}
            ${slab(.46, -.02, .26, .11, .11, "#c9774a")}${slab(.49, -.13, .26, .11, .11, "#d1805a")}`,
      art: `<ellipse cx="-.1" cy="-.3" rx=".8" ry=".3" fill="url(#lg3d-pit)"/>
            <ellipse cx="-.18" cy="-.34" rx=".58" ry=".2" fill="#5c3017"/>
            <ellipse cx="-.3" cy="-.4" rx=".25" ry=".07" fill="#7a4526" opacity=".8"/>
            <path d="M-.9 -.12 Q-.1 .12 .7 -.12" stroke="#d98d5e" stroke-width=".04" fill="none" opacity=".7"/>
            ${shadow(.12, .86, .8, .1, .3)}
            ${[-.7, -.3, .1, .5].map((x) => slab(x - 0.06, 0.72, 0.36, 0.14, 0.14, "#c9774a")).join("")}
            ${[-.5, -.1, .3].map((x) => slab(x - 0.06, 0.57, 0.36, 0.14, 0.14, "#d1805a")).join("")}
            ${[-.3, .1].map((x) => slab(x - 0.06, 0.42, 0.36, 0.14, 0.14, "#c9774a")).join("")}
            ${slab(-.1, .27, .36, .14, .14, "#d78a60")}
            ${slab(.62, .1, .3, .12, .12, "#c9774a")}${slab(.66, -.03, .3, .12, .12, "#d1805a")}`,
    },
    stein: {
      base: "url(#lg3d-rock)", edge: "#4a4c4d", rim: "#4d4f52",
      ground: `<rect x="-1" y="-1" width="2" height="2" fill="#7c7e80"/>
            <ellipse cx="0" cy=".1" rx=".84" ry=".52" fill="#5f6265" opacity=".55"/>`,
      prop: `${shadow(.08, .34, .88, .18, .34)}
            ${poly([[-.86, .34], [-.52, -.38], [-.28, -.92], [.08, -.46], [.24, .34]], "#b4b7b9")}
            ${poly([[-.28, -.92], [.08, -.46], [-.1, -.14], [-.38, -.34]], "#dee1e3")}
            ${poly([[-.52, -.38], [-.38, -.34], [-.1, -.14], [-.18, .34], [-.86, .34]], "#9fa2a4")}
            ${poly([[.08, -.46], [.24, .34], [-.1, .34], [-.1, -.14]], "#828587")}
            ${poly([[.12, .34], [.36, -1.04], [.62, -.52], [.9, .34]], "#9a9d9f")}
            ${poly([[.36, -1.04], [.62, -.52], [.48, -.3], [.28, -.64]], "#e4e7e9")}
            ${poly([[.62, -.52], [.9, .34], [.68, .34], [.48, -.3]], "#66696b")}
            ${mineDoor(-.08, .34, .22, "#7a5a3a")}
            ${rock(-.62, .3, .16, "#b0b3b5")}${rock(.58, .32, .14, "#9a9d9f")}`,
      art: `<rect x="-1" y="-1" width="2" height="2" fill="#7e8082"/>
            ${shadow(.1, .78, .95, .14, .3)}
            ${poly([[-1, .8], [-.55, -.1], [-.3, -.62], [.05, -.2], [.2, .8]], "#b4b7b9")}
            ${poly([[-.3, -.62], [.05, -.2], [-.12, .1], [-.4, -.1]], "#d5d8da")}
            ${poly([[-.55, -.1], [-.4, -.1], [-.12, .1], [-.2, .8], [-1, .8]], "#a1a4a6")}
            ${poly([[.05, -.2], [.2, .8], [-.12, .8], [-.12, .1]], "#8a8d8f")}
            ${poly([[.15, .8], [.35, -.75], [.62, -.3], [1, .8]], "#9a9d9f")}
            ${poly([[.35, -.75], [.62, -.3], [.5, -.12], [.28, -.4]], "#e0e3e5")}
            ${poly([[.62, -.3], [1, .8], [.75, .8], [.5, -.12]], "#6d7072")}
            ${mineDoor(-.1, .8, .22, "#7a5a3a")}
            ${rock(-.72, .72, .17, "#b0b3b5")}${rock(.62, .78, .14, "#9a9d9f")}${rock(.3, .88, .09, "#c0c3c5")}`,
    },
    kohle: {
      base: "url(#lg3d-coalg)", edge: "#0d0b0a", rim: "#141210",
      ground: `<path d="M-1 .3 Q-.4 .1 .1 .28 T1 .2 V1 H-1 Z" fill="#3a332f"/>
            <ellipse cx="0" cy=".05" rx=".86" ry=".52" fill="#17140f" opacity=".68"/>`,
      prop: coalChunks([[-.45, -.22, .25], [.32, -.28, .23], [-.1, -.04, .32], [.52, .02, .24], [-.5, .16, .25], [.16, .18, .3], [-.18, .36, .24], [.42, .34, .22]]),
      art: `<path d="M-1 .5 Q-.4 .25 .1 .45 T1 .35 V1 H-1 Z" fill="#3a332f"/>
            <ellipse cx="0" cy=".05" rx=".9" ry=".5" fill="#17140f" opacity=".6"/>
            ${coalChunks([[-.55, -.3, .24], [.35, -.38, .22], [-.15, -.1, .3], [.6, .0, .24], [-.62, .2, .26], [.15, .22, .3], [-.25, .6, .26], [.5, .58, .25]])}`,
    },
    eisen: {
      base: "url(#lg3d-iron)", edge: "#17181a", rim: "#1e2024",
      ground: `<rect x="-1" y="-1" width="2" height="2" fill="#3b3f45"/>
            <ellipse cx="0" cy=".1" rx=".84" ry=".52" fill="#25282c" opacity=".62"/>`,
      prop: `${shadow(.08, .34, .88, .18, .38)}
            ${poly([[-.86, .34], [-.48, -.38], [-.26, -.96], [.1, -.46], [.24, .34]], "#6d7279")}
            ${poly([[-.26, -.96], [.1, -.46], [-.08, -.14], [-.36, -.34]], "#9ea5ad")}
            ${poly([[.1, -.46], [.24, .34], [-.08, .34], [-.08, -.14]], "#4f545a")}
            ${poly([[.16, .34], [.38, -1.0], [.64, -.52], [.9, .34]], "#5f646b")}
            ${poly([[.38, -1.0], [.64, -.52], [.5, -.3], [.3, -.62]], "#abb2ba")}
            ${poly([[.64, -.52], [.9, .34], [.7, .34], [.5, -.3]], "#3b3f45")}
            <path d="M-.64 .04 L-.4 -.26 L-.33 -.16 L-.55 .14Z M.5 -.08 L.7 -.34 L.77 -.24 L.6 .02Z M-.18 -.62 L-.08 -.78 L.02 -.7 L-.08 -.54Z M.42 -.76 l.08 -.08 l.06 .07 l-.08 .09Z" fill="#c8683a"/>
            <path d="M-.64 .04 L-.4 -.26 L-.35 -.22 L-.58 .08Z M.5 -.08 L.7 -.34 L.73 -.3 L.55 -.04Z" fill="#f0a06c"/>
            ${mineDoor(-.05, .34, .21, "#6b4a2e")}
            ${slab(.36, .28, .28, .11, .11, "#aeb4bb")}${slab(.41, .17, .28, .11, .11, "#c4cad0")}${slab(-.78, .3, .28, .11, .11, "#aeb4bb")}`,
      art: `<rect x="-1" y="-1" width="2" height="2" fill="#3d4147"/>
            ${shadow(.1, .78, .95, .14, .35)}
            ${poly([[-1, .8], [-.5, -.1], [-.28, -.65], [.1, -.2], [.25, .8]], "#6d7279")}
            ${poly([[-.28, -.65], [.1, -.2], [-.1, .1], [-.38, -.1]], "#9aa1a9")}
            ${poly([[.1, -.2], [.25, .8], [-.1, .8], [-.1, .1]], "#50555b")}
            ${poly([[.2, .8], [.4, -.7], [.65, -.3], [1, .8]], "#5f646b")}
            ${poly([[.4, -.7], [.65, -.3], [.52, -.1], [.32, -.38]], "#a4abb3")}
            ${poly([[.65, -.3], [1, .8], [.78, .8], [.52, -.1]], "#3d4147")}
            <path d="M-.7 .4 L-.45 .1 L-.38 .2 L-.6 .5Z M.55 .25 L.75 .0 L.82 .1 L.65 .35Z M-.2 -.3 L-.1 -.45 L0 -.38 L-.1 -.22Z M.45 -.5 l.08 -.08 l.06 .07 l-.08 .09Z" fill="#c8683a"/>
            <path d="M-.7 .4 L-.45 .1 L-.4 .14 L-.64 .44Z M.55 .25 L.75 0 L.78 .04 L.6 .3Z" fill="#e89a6a"/>
            ${mineDoor(-.05, .8, .2, "#6b4a2e")}
            ${slab(.45, .72, .3, .12, .12, "#aeb4bb")}${slab(.5, .6, .3, .12, .12, "#c4cad0")}${slab(-.9, .74, .3, .12, .12, "#aeb4bb")}
            ${rock(.82, .9, .08, "#7a5a4a")}`,
    },
  };

  // ---------- Figuren ----------
  const STONE = "#cfc8b8";
  const ground = (s) => `
    <ellipse cx="1.5" cy="14.5" rx="17" ry="6.2" fill="#000" opacity=".3"/>
    <ellipse cx="0" cy="13" rx="16.5" ry="6.4" fill="${mix(s.color, -0.45)}"/>
    <ellipse cx="0" cy="11.8" rx="16.5" ry="6.4" fill="${s.color}"/>
    <ellipse cx="-.5" cy="11.3" rx="14.3" ry="5.3" fill="${mix(s.color, 0.28)}"/>
    <ellipse cx="0" cy="11.8" rx="16.5" ry="6.4" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".7"/>`;

  // Quader: Front (x..x+w), Seitenwand rechts, Oberseite. y = Unterkante vorne.
  function box(x, y, w, h, d, c, top = true) {
    const dy = d * 0.5;
    return poly([[x + w, y], [x + w + d, y - dy], [x + w + d, y - h - dy], [x + w, y - h]], mix(c, -0.32)) +
      poly([[x, y], [x + w, y], [x + w, y - h], [x, y - h]], c) +
      poly([[x, y], [x + w, y], [x + w, y - h], [x, y - h]], "url(#lg3d-shade)") +
      (top ? poly([[x, y - h], [x + w, y - h], [x + w + d, y - h - dy], [x + d, y - h - dy]], mix(c, 0.28)) : "");
  }
  // Satteldach (Firstrichtung links-rechts): Vorderhang in Spielerfarbe, Giebelseite rechts
  function roof(x, y, w, d, rh, c, wall = STONE) {
    const dy = d * 0.5, o = 1.2;
    const ry = y - dy / 2 - rh; // Firsthöhe (Mitte der Tiefe)
    return poly([[x + w, y], [x + w + d, y - dy], [x + w + d / 2, ry]], mix(wall, -0.32)) +
      poly([[x - o, y + 0.8], [x + w + o, y + 0.8], [x + w + o + d / 2, ry], [x - o + d / 2, ry]], c) +
      poly([[x - o, y + 0.8], [x + w + o, y + 0.8], [x + w + o + d / 2, ry], [x - o + d / 2, ry]], "url(#lg3d-roofl)") +
      poly([[x + w + o, y + 0.8], [x + w + o + d / 2, ry], [x + w + o + d / 2 + 0.6, ry + 0.4], [x + w + o + 0.6, y + 1.2]], mix(c, -0.4));
  }
  const door = (x, y, w, h, c = "#5a3a1e") => `<path d="M${x} ${y} V${y - h + w / 2} Q${x + w / 2} ${y - h - w / 4} ${x + w} ${y - h + w / 2} V${y} Z" fill="${c}"/><path d="M${x + w * .5} ${y} V${y - h + .5}" stroke="${mix(c, -.4)}" stroke-width=".4"/>`;
  const win = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx=".5" fill="#ffe9a8" stroke="#6b5a3a" stroke-width=".5"/><path d="M${x + w / 2} ${y}V${y + h}M${x} ${y + h / 2}H${x + w}" stroke="#6b5a3a" stroke-width=".35"/>`;
  const flag = (x, y, c) => `<path d="M${x} ${y} V${y - 8}" stroke="#4a3a2a" stroke-width=".8"/><path d="M${x} ${y - 8} L${x + 6} ${y - 6.2} L${x} ${y - 4.4} Z" fill="${c}" stroke="${mix(c, -.4)}" stroke-width=".4"/>`;
  // Zylinderturm mit optionalem Kegeldach
  function tower(cx, y, r, h, c, cone = 0, roofc = "#888") {
    const ry = r * 0.45;
    let s = `<path d="M${f(cx - r)} ${f(y)} V${f(y - h)} H${f(cx + r)} V${f(y)} A${f(r)} ${f(ry)} 0 0 1 ${f(cx - r)} ${f(y)} Z" fill="${c}"/>
      <path d="M${f(cx - r)} ${f(y)} V${f(y - h)} H${f(cx + r)} V${f(y)} A${f(r)} ${f(ry)} 0 0 1 ${f(cx - r)} ${f(y)} Z" fill="url(#lg3d-cyl)"/>`;
    if (cone) {
      s += `<path d="M${f(cx - r - .8)} ${f(y - h)} L${f(cx)} ${f(y - h - cone)} L${f(cx + r + .8)} ${f(y - h)} A${f(r + .8)} ${f(ry + .4)} 0 0 1 ${f(cx - r - .8)} ${f(y - h)} Z" fill="${roofc}"/>
        <path d="M${f(cx - r - .8)} ${f(y - h)} L${f(cx)} ${f(y - h - cone)} L${f(cx + r + .8)} ${f(y - h)} A${f(r + .8)} ${f(ry + .4)} 0 0 1 ${f(cx - r - .8)} ${f(y - h)} Z" fill="url(#lg3d-cyl)"/>`;
    } else {
      s += `<ellipse cx="${f(cx)}" cy="${f(y - h)}" rx="${f(r)}" ry="${f(ry)}" fill="${mix(c, .3)}"/>
        <ellipse cx="${f(cx)}" cy="${f(y - h + .4)}" rx="${f(r * .75)}" ry="${f(ry * .7)}" fill="${mix(c, -.3)}"/>`;
    }
    return s;
  }
  // Zinnen auf einer Quaderoberseite (vorne)
  const crenel = (x, y, w, c, n = 4) => {
    let s = "";
    const cw = w / (n * 2 - 1);
    for (let i = 0; i < n; i++) s += poly([[x + i * 2 * cw, y], [x + (i * 2 + 1) * cw, y], [x + (i * 2 + 1) * cw, y - 2.2], [x + i * 2 * cw, y - 2.2]], c) +
      poly([[x + i * 2 * cw, y - 2.2], [x + (i * 2 + 1) * cw, y - 2.2], [x + (i * 2 + 1) * cw + 1, y - 2.8], [x + i * 2 * cw + 1, y - 2.8]], mix(c, .3));
    return s;
  };
  const bricks = (x, y, w, h) => {
    let s = "";
    for (let yy = y - h + 2.2, r = 0; yy < y; yy += 2.2, r++) {
      s += `<path d="M${x} ${f(yy)}H${x + w}" stroke="#000" stroke-opacity=".13" stroke-width=".35"/>`;
      for (let xx = x + (r % 2 ? 1.8 : 0.2); xx < x + w; xx += 3.6) s += `<path d="M${f(xx)} ${f(yy)}v-2.2" stroke="#000" stroke-opacity=".1" stroke-width=".3"/>`;
    }
    return s;
  };

  const pieces = {
    hut: (s) => `${ground(s)}
      ${box(-7.5, 10, 12, 8, 6, "#e8d8b8")}
      ${roof(-7.5, 2, 12, 6, 6, s.color, "#e8d8b8")}
      ${door(-3, 10, 3.6, 5.4)}${win(.8, 4.4, 2.6, 2.6)}`,
    village: (s) => `${ground(s)}
      ${box(-12, 8.5, 9, 7, 5, "#e8d8b8")}${roof(-12, 1.5, 9, 5, 5, mix(s.color, .1), "#e8d8b8")}${door(-9, 8.5, 3, 4.6)}
      ${box(0, 11, 12, 9, 6, "#efe2c6")}${roof(0, 2, 12, 6, 7, s.color, "#efe2c6")}${door(2.5, 11, 3.6, 5.6)}${win(7.6, 5.4, 2.6, 2.6)}
      ${flag(10, 0, s.color)}`,
    barracks: (s) => `${ground(s)}
      ${box(-10, 10.5, 20, 13, 6, STONE)}${bricks(-10, 10.5, 20, 13)}
      ${crenel(-10, -2.5, 20, STONE, 5)}
      ${door(-2.6, 10.5, 5.2, 7.5, "#4a3320")}
      <path d="M-8 -.5 H8" stroke="${s.color}" stroke-width="2.4"/>
      ${flag(8, -5, s.color)}`,
    marketplace: (s) => {
      let stripes = "";
      for (let i = 0; i < 6; i++) stripes += poly([[-11 + i * 3.7, -3], [-11 + (i + 1) * 3.7, -3], [-10 + (i + 1) * 3.7, -9], [-10 + i * 3.7, -9]], i % 2 ? "#fff6e8" : s.color);
      return `${ground(s)}
      ${box(-9, 10, 18, 5, 5, "#a8764a")}
      <path d="M-8.5 5 V-3 M8.5 5 V-3" stroke="#6b4a2e" stroke-width="1.4"/>
      ${stripes}
      <path d="M-11 -3 Q-9 -.5 -7.3 -3 Q-5.4 -.5 -3.6 -3 Q-1.7 -.5 0 -3 Q1.9 -.5 3.7 -3 Q5.6 -.5 7.4 -3 Q9 -.5 11.1 -3 Z" fill="${mix(s.color, .1)}" stroke="${mix(s.color, -.4)}" stroke-width=".4"/>
      <circle cx="-5" cy="3" r="1.9" fill="#d94a30"/><circle cx="-1.5" cy="3.4" r="1.9" fill="#f2b630"/><circle cx="2" cy="3" r="1.9" fill="#7cc04a"/>
      <circle cx="-5.6" cy="2.4" r=".6" fill="#fff" opacity=".7"/><circle cx="-2.1" cy="2.8" r=".6" fill="#fff" opacity=".7"/>
      <rect x="5" y="1.5" width="3.4" height="3.2" fill="#a8764a" stroke="#6b4a2e" stroke-width=".4"/>`;
    },
    wall: (s) => `${ground(s)}
      ${box(-11, 10, 22, 11, 5, STONE)}${bricks(-11, 10, 22, 11)}
      ${crenel(-11, -1, 22, STONE, 5)}
      <path d="M-11 4 H11" stroke="${s.color}" stroke-width="1.6"/>`,
    wall2: (s) => `${ground(s)}
      ${box(-11, 10, 22, 17, 5, mix(STONE, -.05))}${bricks(-11, 10, 22, 17)}
      ${crenel(-11, -7, 22, mix(STONE, -.05), 5)}
      <path d="M-11 -.5 H11 M-11 4.5 H11" stroke="${s.color}" stroke-width="1.6"/>
      <path d="M-1.6 10 V6 Q0 3.6 1.6 6 V10Z" fill="#2e2a26"/>`,
    city: (s) => `${ground(s)}
      ${tower(-8, 10, 3.8, 11, STONE, 6, s.color)}
      ${tower(8, 10, 3.8, 11, STONE, 6, s.color)}
      ${box(-8, 10, 16, 8, 4, mix(STONE, .05))}${bricks(-8, 10, 16, 8)}
      ${tower(0, 9, 4.6, 17, mix(STONE, .04), 8, s.color)}
      ${door(-1.8, 10, 3.6, 5, "#4a3320")}
      <path d="M0 -16.5 V-21" stroke="#4a3a2a" stroke-width=".7"/><path d="M0 -21 L4.5 -19.6 L0 -18.2Z" fill="${s.color}"/>
      ${win(-.9, -2, 1.8, 2.6)}`,
    castle: (s) => `${ground(s)}
      ${box(-12, 10.5, 24, 9, 5, STONE)}${bricks(-12, 10.5, 24, 9)}${crenel(-12, 1.5, 24, STONE, 6)}
      ${tower(-11, 11, 3.4, 15, mix(STONE, -.04), 0)}${tower(11, 11, 3.4, 15, mix(STONE, -.04), 0)}
      ${box(-5, 6, 10, 15, 5, mix(STONE, .06))}${bricks(-5, 6, 10, 15)}${crenel(-5, -9, 10, mix(STONE, .06), 3)}
      ${door(-2.4, 10.6, 4.8, 7, "#3d2a18")}
      <path d="M-2.2 8 V4 M-.7 8 V4 M.8 8 V4 M2.2 8V4" stroke="#8a8f95" stroke-width=".4"/>
      <path d="M0 -12 V-18" stroke="#4a3a2a" stroke-width=".8"/><path d="M0 -18 L6 -16.2 L0 -14.4Z" fill="${s.color}" stroke="${mix(s.color, -.4)}" stroke-width=".4"/>`,
    factory: (s) => `${ground(s)}
      ${box(-12, 10.5, 18, 10, 6, "#b9806a")}${bricks(-12, 10.5, 18, 10)}
      ${[0, 1, 2].map((i) => {
        const x = -12 + i * 6;
        return poly([[x, .5], [x + 6, .5], [x + 6, -4], [x, .5]], s.color) + poly([[x, .5], [x + 6, -4], [x + 6 + 3, -4 - 1.5], [x + 3, .5 - 1.5]], mix(s.color, .25)) + poly([[x + 6, .5], [x + 6, -4], [x + 9, -5.5], [x + 9, -1.5 + 0]], "url(#lg3d-roofl)", 'opacity=".0"');
      }).join("")}
      ${win(-10, 3.2, 3, 3)}${win(-5.6, 3.2, 3, 3)}${win(-1.2, 3.2, 3, 3)}
      ${tower(9.5, 10.5, 2.6, 20, "#a86a52", 0)}
      <ellipse cx="9.5" cy="-9.6" rx="2.8" ry="1.2" fill="#222"/>
      <circle cx="10.5" cy="-12.5" r="2.4" fill="#e6e8ec" opacity=".85"/><circle cx="13" cy="-15.5" r="2.9" fill="#d9dce2" opacity=".7"/><circle cx="11" cy="-18" r="2.6" fill="#cfd3da" opacity=".5"/>
      <path d="M-.5 10.5 V6.5 H4.5 V10.5Z" fill="#3a2a22"/>`,
    arsenal: (s) => `${ground(s)}
      ${box(-10, 10.5, 18, 10, 7, "#8a8f98")}${bricks(-10, 10.5, 18, 10)}
      ${roof(-10, .5, 18, 7, 5, s.color, "#8a8f98")}
      <path d="M-4.5 10.5 V4 H2.5 V10.5Z" fill="#3b2a1a"/><path d="M-4.5 4 L2.5 10.5 M2.5 4 L-4.5 10.5" stroke="#6b4a2e" stroke-width=".6"/>
      ${[[-8, 9.5], [-6.2, 9.7], [-7.1, 8]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.3" fill="#3a3d42"/><circle cx="${x - .4}" cy="${y - .4}" r=".45" fill="#9aa0a8"/>`).join("")}
      <path d="M7 12 L12 7" stroke="#2e3136" stroke-width="2.2" stroke-linecap="round"/>`,
    church: (s) => `${ground(s)}
      ${box(-12, 10.5, 12, 9, 7, "#f0ead8")}${roof(-12, 1.5, 12, 7, 5, s.color, "#f0ead8")}
      ${box(-1, 10.5, 8, 22, 5, "#ece4d0")}${bricks(-1, 10.5, 8, 22)}
      <path d="M-2 -11.5 L3 -20 L8 -11.5 Z" fill="${s.color}"/><path d="M3 -20 L8 -11.5 L9 -12 L4 -20.6Z" fill="${mix(s.color, -.4)}"/>
      <path d="M3 -20 V-26 M.8 -23.4 H5.2" stroke="#f2d25a" stroke-width="1.1" stroke-linecap="round"/>
      <path d="M1.6 -7 V-9 Q3 -11 4.4 -9 V-7Z" fill="#3a2a1a"/>
      ${door(1, 10.5, 4, 6, "#5a3a1e")}
      <circle cx="-6" cy="6.5" r="1.8" fill="#9ccaf2" stroke="#6b5a3a" stroke-width=".5"/>`,
    outpost: (s) => `${ground(s)}
      ${tower(0, 10, 5, 22, STONE, 0)}
      ${bricks(-5, 10, 10, 22)}
      <path d="M-6.4 -12 V-16 H-3.6 V-14 H-1.4 V-16 H1.4 V-14 H3.6 V-16 H6.4 V-12 A6.4 2.6 0 0 1 -6.4 -12Z" fill="${mix(STONE, .05)}"/>
      <path d="M-6.4 -12 A6.4 2.6 0 0 0 6.4 -12" fill="none" stroke="${s.color}" stroke-width="1.6"/>
      <path d="M-.8 -3 V2.5" stroke="#1c1a18" stroke-width="1.6" stroke-linecap="round"/>
      ${door(-1.6, 10.5, 3.2, 4, "#3d2a18")}
      <path d="M0 -16 V-21" stroke="#4a3a2a" stroke-width=".7"/><path d="M0 -21 L4.5 -19.6 L0 -18.2Z" fill="${s.color}"/>`,
    bank: (s) => `${ground(s)}
      ${box(-11, 10.5, 22, 2.5, 6, "#d8d2c4")}
      ${box(-9.5, 8, 19, 12, 5, "#efe9db", false)}
      ${[-7.5, -2.5, 2.5, 7.5].map((x) => `<rect x="${x - 1.1}" y="-3.5" width="2.2" height="11.5" fill="#fbf8f0"/><rect x="${x + .3}" y="-3.5" width=".8" height="11.5" fill="#000" opacity=".12"/><rect x="${x - 1.6}" y="-4.6" width="3.2" height="1.2" fill="#fbf8f0"/>`).join("")}
      ${poly([[-11, -4.6], [11, -4.6], [0, -11.5]], s.color)}${poly([[-11, -4.6], [11, -4.6], [11.8, -3.6], [-11.8, -3.6]], mix(s.color, -.3))}
      ${poly([[0, -11.5], [11, -4.6], [8, -4.6], [0, -9.6]], mix(s.color, -.3), 'opacity=".5"')}
      <circle cx="0" cy="-6.6" r="1.7" fill="#f2c94a" stroke="#a97a14" stroke-width=".4"/>
      <path d="M-1.6 8 V3 Q0 .8 1.6 3 V8Z" fill="#3a3028"/>`,
    cannon: (s) => `${ground(s)}
      <path d="M-9 7.5 L-6 2 H4 L7 7.5Z" fill="#8a5a30"/><path d="M-6 2 H4 L5 3.6 H-7Z" fill="#b0773f"/>
      <g transform="rotate(-22 -1 1)"><path d="M-8 -2.4 H8 Q10 -2.4 10 -.4 V1.6 Q10 3.6 8 3.6 H-8 Q-10 3.6 -10 1.6 V-.4 Q-10 -2.4 -8 -2.4Z" fill="#3a3d44"/>
        <path d="M-8 -2.4 H8 Q10 -2.4 10 -.4 H-10 Q-10 -2.4 -8 -2.4Z" fill="#8a929c"/>
        <rect x="-4" y="-2.7" width="1.4" height="6.6" fill="#6b727c"/><rect x="2.5" y="-2.7" width="1.4" height="6.6" fill="#6b727c"/>
        <ellipse cx="10" cy=".6" rx="1.2" ry="2.1" fill="#0d0e10"/></g>
      <circle cx="-3" cy="8" r="5.4" fill="#6b4220"/><circle cx="-3" cy="8" r="4.2" fill="#8a5a30"/><circle cx="-3" cy="8" r="1.4" fill="#2e2018"/>
      <path d="M-3 3.8 V12.2 M-7.2 8 H1.2 M-6 5 L0 11 M0 5 L-6 11" stroke="#5a3818" stroke-width=".8"/>
      <circle cx="-3" cy="8" r="5.4" fill="none" stroke="#3a3d44" stroke-width=".9"/>
      <circle cx="10" cy="11" r="1.9" fill="#2e3136"/><circle cx="9.5" cy="10.4" r=".6" fill="#9aa0a8"/><circle cx="12.7" cy="12" r="1.9" fill="#2e3136"/>`,
    villager: (s) => `${ground(s)}
      <ellipse cx="0" cy="10.5" rx="6" ry="2" fill="#000" opacity=".25"/>
      <path d="M-6 10.5 Q-5.5 -.5 0 -1 Q5.5 -.5 6 10.5 Q0 12.5 -6 10.5Z" fill="${s.color}"/>
      <path d="M0 -1 Q5.5 -.5 6 10.5 Q3 11.8 0 11.5Z" fill="#000" opacity=".25"/>
      <path d="M-4 1.5 Q-3 -.2 -1 -.5 L-1.5 6 Q-4 4 -4 1.5Z" fill="#fff" opacity=".28"/>
      <path d="M-5.5 8 H5.5" stroke="#5a3a1e" stroke-width="1.2"/>
      <circle cx="0" cy="-5.5" r="4.6" fill="#f2c7a0"/><circle cx="1.3" cy="-4.5" r="3.4" fill="#d9a67c" opacity=".35"/>
      <circle cx="-1.4" cy="-6.8" r="1.6" fill="#fff" opacity=".3"/>
      <circle cx="-1.6" cy="-5.6" r=".6" fill="#2e2018"/><circle cx="1.6" cy="-5.6" r=".6" fill="#2e2018"/>
      <path d="M-7.5 -7 H7.5 Q5 -8 3.5 -10.5 Q0 -12.5 -3.5 -10.5 Q-5 -8 -7.5 -7Z" fill="#e0b85a"/>
      <path d="M-7.5 -7 H7.5 L7 -6 H-7Z" fill="#a97a14"/><path d="M-3.5 -10.5 Q0 -12.5 3.5 -10.5 Q0 -11.2 -3.5 -10.5Z" fill="#fff" opacity=".4"/>`,
    soldier: (s) => `${ground(s)}
      <ellipse cx="0" cy="10.5" rx="6" ry="2" fill="#000" opacity=".25"/>
      <path d="M8 11 V-11" stroke="#6b4a2e" stroke-width="1.1" stroke-linecap="round"/>
      <path d="M8 -11 L6.6 -7.8 H9.4Z" fill="#dde2e8"/><path d="M8 -11 L9.4 -7.8 H8Z" fill="#8a929c"/>
      <path d="M-5.5 10.5 Q-5 -.5 0 -1 Q5 -.5 5.5 10.5 Q0 12.5 -5.5 10.5Z" fill="#8a929c"/>
      <path d="M-5.5 10.5 Q-5 -.5 0 -1 Q5 -.5 5.5 10.5 Q0 12.5 -5.5 10.5Z" fill="url(#lg3d-cyl)"/>
      <path d="M-5 5 H5 L5.3 7 H-5.3Z" fill="${s.color}"/>
      <circle cx="0" cy="-5" r="4.2" fill="#f2c7a0"/><circle cx="1.2" cy="-4" r="3" fill="#d9a67c" opacity=".3"/>
      <path d="M-4.7 -5 Q-5 -11.6 0 -11.6 Q5 -11.6 4.7 -5 L3 -5.4 H-3 Z" fill="#aab2bc"/>
      <path d="M-4.7 -5 Q-5 -11.6 0 -11.6 Q-3 -9 -3 -5.4Z" fill="#e4e8ee" opacity=".7"/>
      <path d="M0 -11.6 Q0 -14 2.6 -14.4 Q1.4 -12.6 .8 -11.5Z" fill="${s.color}"/>
      <path d="M-1.6 -4.8 V-3" stroke="#2e2018" stroke-width=".6"/><path d="M1.6 -4.8 V-3" stroke="#2e2018" stroke-width=".6"/>
      <path d="M-10.2 1.2 H-2.4 V6 Q-6.3 11 -10.2 6Z" fill="${s.color}" stroke="${mix(s.color, -.5)}" stroke-width=".8"/>
      <path d="M-10.2 1.2 H-6.3 V9 Q-8.5 8 -10.2 6Z" fill="#fff" opacity=".28"/>
      <circle cx="-6.3" cy="4.4" r="1.1" fill="#f2d25a"/>`,
  };

  // Gemeinsame Schattierungs-Verläufe für Figuren (Licht links oben)
  const SHADE = `<linearGradient id="lg3d-shade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".15"/></linearGradient>
    <linearGradient id="lg3d-cyl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".38"/></linearGradient>
    <linearGradient id="lg3d-roofl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></linearGradient>`;
  // Einzelteile für zusammenhängende Felder (ein großer Wald, eine Weide, ein Weizenfeld):
  // board.js verteilt sie über die ganze Gruppe statt je Feld dasselbe Muster
  const items = {
    tree: isoTree(0, 0, 1),
    sheep: sheep(0, 0, 1, 1.15),
    sheepL: sheep(0, 0, -1, 1.15),
    wheat: wheatRows([[0, 0.16, 1]], 3, 0.26),
    hay: `<g transform="translate(.38 -.36)">${shadow(-.38, .36, .28, .08, .32)}
            <path d="M-.64 .36 Q-.64 -.12 -.38 -.18 Q-.12 -.12 -.12 .36 Z" fill="url(#lg3d-hay)"/>
            <path d="M-.64 .36 Q-.64 -.12 -.38 -.18 Q-.12 -.12 -.12 .36 Z" fill="none" stroke="#a97a14" stroke-width=".022"/>
            <path d="M-.56 .16 Q-.38 .08 -.2 .16 M-.6 .27 Q-.38 .19 -.16 .27" stroke="#b0801a" stroke-width=".025" fill="none"/></g>`,
  };
  // Mauer-Verbindung: Wandstück von der Mauer-Mitte zur Feldkante Richtung Nachbar-Mauer
  // (vx, vy = halber Abstand zum Nachbarn, in Pixeln der Figuren-Gruppe). Wird hinter die
  // Mauer gezeichnet; der Nachbar zeichnet die andere Hälfte, so treffen sich beide.
  function wallLink(s, vx, vy, lvl2) {
    const base = 7, h = (lvl2 ? 17 : 11) * 1.1, w = 8;
    const len = Math.hypot(vx, vy) || 1;
    let nx = -vy / len * w / 2, ny = vx / len * w / 2;
    if (ny < 0 || (Math.abs(ny) < 1e-6 && nx < 0)) { nx = -nx; ny = -ny; } // n zeigt nach vorn (zur Kamera)
    const A = [0, base], B = [vx * 1.04, vy * 1.04 + base];
    const g = [[A[0] + nx, A[1] + ny], [B[0] + nx, B[1] + ny], [B[0] - nx, B[1] - ny], [A[0] - nx, A[1] - ny]];
    const up = (p, k = h) => [p[0], p[1] - k];
    const pts = (a) => a.map((p) => p.map((v) => v.toFixed(2)).join(",")).join(" ");
    // Umriss des ganzen Blocks (konvexe Hülle aus Boden und Krone)
    const all = [...g, ...g.map((p) => up(p))].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const p of all) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of [...all].reverse()) { while (hi.length > 1 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    const hull = [...lo.slice(0, -1), ...hi.slice(0, -1)];
    const stone = lvl2 ? mix(STONE, -0.05) : STONE;
    const front = Math.abs(ny) > 1;
    const mid = (k) => `M${up(g[0], k).map((v) => v.toFixed(2)).join(" ")} L${up(g[1], k).map((v) => v.toFixed(2)).join(" ")}`;
    return `<g class="lg-wall-link">
      <polygon points="${pts(hull)}" fill="${mix(stone, -0.3)}"/>
      ${front ? `<polygon points="${pts([g[0], g[1], up(g[1]), up(g[0])])}" fill="${stone}"/>
      <path d="${mid(h * 0.3)} ${mid(h * 0.62)}" stroke="${mix(stone, -0.18)}" stroke-width=".5"/>
      <path d="${mid(h * (lvl2 ? 0.75 : 0.55))}" stroke="${s.color}" stroke-width="1.6"/>` : ""}
      <polygon points="${pts(g.map((p) => up(p)))}" fill="${mix(stone, 0.28)}"/>
      <path d="M${up(A, h + 1.4).map((v) => v.toFixed(2)).join(" ")} L${up(B, h + 1.4).map((v) => v.toFixed(2)).join(" ")}" stroke="${mix(stone, 0.12)}" stroke-width="${w * 0.8}" stroke-dasharray="2.4 2"/>
    </g>`;
  }

  window.LucaArt3D = { defs: DEFS + SHADE, tiles, pieces, items, wallLink };
})();
