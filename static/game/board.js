// Spielfeld: Sechseck-Raster (flache Sechsecke, jede zweite Spalte um ein
// halbes Feld versetzt) mit den Rohstoff-Feldern. Nur Anzeige + Zoom per Mausrad.
//
// Nutzung: const board = LucaBoard.create(root); ... board.destroy();
(() => {
  const SVG = "http://www.w3.org/2000/svg";

  // ---------- Aufbau ----------
  const R = 20;                    // Radius eines Feldes (Mitte -> Ecke)
  const H = Math.sqrt(3) * R;      // Höhe eines Feldes
  const COLS = 33;
  const ROWS = 25;

  // Spalten mit geradem Index liegen ein halbes Feld tiefer.
  const center = (col, row) => [col * 1.5 * R, row * H + (col % 2 === 0 ? H / 2 : 0)];

  // Rohstoff-Felder (Kürzel -> Art). Die Bilder stehen unten in TILE_ART.
  const TYPES = { W: "weizen", H: "holz", S: "schafe", L: "lehm", St: "stein", E: "eisen" };
  const NAMES = {
    weizen: "Weizen", holz: "Holz (Wald)", schafe: "Schafe (Fleisch)",
    lehm: "Lehm", stein: "Steinmine", eisen: "Eisenmine",
  };

  // Je Reihe 5 Felder links und 5 rechts, waagerecht alle 3 Spalten.
  // Durch das versetzte Raster liegen sie dabei abwechselnd ein halbes Feld höher.
  const LEFT_COLS = [2, 5, 8, 11, 14];
  const RIGHT_COLS = [18, 21, 24, 27, 30];
  const LAYOUT = [
    // Rasterzeile, links, rechts (Kürzel durch Leerzeichen getrennt)
    [2, "S H L E L", "S St H S W"],
    [4, "St H L H S", "St L S L St"],
    [6, "W S St L H", "L H W H St"],
    [8, "L St H L S", "H St E S L"],
    [10, "St H S St H", "St S H St H"],
    [14, "H St H S St", "H St S H St"],
    [16, "L S E St H", "S L H St L"],
    [18, "St H W H L", "H L St S W"],
    [20, "St L S L St", "S H L H St"],
    [22, "W S H St S", "L E L H S"],
  ];

  // Mitte: 3 Spalten Markt zwischen links und rechts
  const RED = [[15, 12], [15, 13], [16, 11], [16, 12], [16, 13], [17, 12], [17, 13]];
  const MARKS = [[0, 0], [32, 24], [8, 12], [24, 12]];      // graue Felder

  function tiles() {
    const out = [];
    for (const [row, left, right] of LAYOUT) {
      left.split(" ").forEach((t, i) => out.push({ col: LEFT_COLS[i], row, type: TYPES[t] }));
      right.split(" ").forEach((t, i) => out.push({ col: RIGHT_COLS[i], row, type: TYPES[t] }));
    }
    return out;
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

  function boardSvg() {
    // Leeres Raster als ein einziger Pfad (schnell, auch bei vielen Feldern)
    let grid = "";
    for (let c = 0; c < COLS; c++)
      for (let r = 0; r < ROWS; r++) grid += `M${hexPoints(...center(c, r), R)}Z`;

    const solid = (list, fill, stroke) =>
      list.map(([c, r]) => `<polygon points="${hexPoints(...center(c, r), R)}" fill="${fill}" stroke="${stroke}" vector-effect="non-scaling-stroke"/>`).join("");

    const tileEls = tiles()
      .map(({ col, row, type }) => {
        const [x, y] = center(col, row);
        return `<use href="#lg-tile-${type}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${R * 0.93})"><title>${NAMES[type]}</title></use>`;
      })
      .join("");

    return `${defs()}
      <path d="${grid}" fill="#fff" stroke="#c9cdd3" stroke-width="1" vector-effect="non-scaling-stroke"/>
      ${solid(MARKS, "#cfd6de", "#b3bcc7")}
      ${solid(RED, "#ff3b3b", "#e02a2a")}
      <g>${tileEls}</g>`;
  }

  // Ausmaße inkl. Rand
  const PAD = R * 0.8;
  const BOUNDS = {
    x: -R - PAD,
    y: -H / 2 - PAD,
    w: (COLS - 1) * 1.5 * R + 2 * R + 2 * PAD,
    h: ROWS * H + H / 2 + 2 * PAD,
  };

  // ---------- Ansicht + Zoom ----------
  function create(root) {
    root.classList.add("lg-board-root");
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "lg-board");
    svg.innerHTML = boardSvg();
    const hint = document.createElement("div");
    hint.className = "lg-zoom-hint";
    root.append(svg, hint);

    const MAX_ZOOM = 6;
    let W = 1, Hpx = 1, fit = 1;
    const view = { cx: BOUNDS.x + BOUNDS.w / 2, cy: BOUNDS.y + BOUNDS.h / 2, scale: 1 };

    function clamp() {
      view.scale = Math.min(fit * MAX_ZOOM, Math.max(fit, view.scale));
      for (const [k, start, size, px] of [["cx", BOUNDS.x, BOUNDS.w, W], ["cy", BOUNDS.y, BOUNDS.h, Hpx]]) {
        const half = px / view.scale / 2;
        view[k] = size <= 2 * half
          ? start + size / 2
          : Math.min(start + size - half, Math.max(start + half, view[k]));
      }
    }

    function apply() {
      clamp();
      const vw = W / view.scale, vh = Hpx / view.scale;
      svg.setAttribute("viewBox", `${view.cx - vw / 2} ${view.cy - vh / 2} ${vw} ${vh}`);
      hint.textContent = `${Math.round((view.scale / fit) * 100)} % · Mausrad zum Zoomen`;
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

    svg.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(resize);
    ro.observe(root);
    resize();

    return {
      svg,
      destroy() {
        ro.disconnect();
        svg.removeEventListener("wheel", onWheel);
        root.classList.remove("lg-board-root");
        svg.remove();
        hint.remove();
      },
    };
  }

  window.LucaBoard = { create, center, COLS, ROWS, R, NAMES };
})();
