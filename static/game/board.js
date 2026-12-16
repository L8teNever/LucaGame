// Spielfeld: Sechseck-Raster (flache Sechsecke, jede zweite Spalte um ein
// halbes Feld versetzt) mit den Startplättchen. Nur Anzeige + Zoom per Mausrad.
//
// Nutzung: const board = LucaBoard.create(root); ... board.destroy();
(() => {
  const SVG = "http://www.w3.org/2000/svg";

  // ---------- Aufbau ----------
  const R = 20;                    // Radius eines Feldes (Mitte -> Ecke)
  const H = Math.sqrt(3) * R;      // Höhe eines Feldes
  const COLS = 24;
  const ROWS = 25;

  // Spalten mit geradem Index liegen ein halbes Feld tiefer.
  const center = (col, row) => [col * 1.5 * R, row * H + (col % 2 === 0 ? H / 2 : 0)];

  // Plättchen-Arten (Kürzel -> Name). Die Bilder stehen unten in TILE_ART.
  const TYPES = { F: "wald", G: "stein", B: "lehm", S: "wiese", Y: "gold", K: "kohle" };

  // Reihen 12..2 (7 ist die Mitte). Links 5 Plättchen in den Spalten 2,4,6,8,10,
  // rechts 5 in den Spalten 13,15,17,19,21 – rechts sitzen sie ein halbes Feld höher.
  const LAYOUT = [
    // Zahl, Rasterzeile, links, rechts
    [12, 2, "SFBKB", "SGFSY"],
    [11, 4, "GFBFS", "GBSBG"],
    [10, 6, "YSGBF", "BFYFG"],
    [9, 8, "BGFBS", "FGKSB"],
    [8, 10, "GFSGF", "GSFGF"],
    [6, 14, "FGFSG", "FGSFG"],
    [5, 16, "BSKGF", "SBFGB"],
    [4, 18, "GFYFB", "FBGSY"],
    [3, 20, "GBSBG", "SFBFG"],
    [2, 22, "YSFGS", "BKBFS"],
  ];
  const LEFT_COLS = [2, 4, 6, 8, 10];
  const RIGHT_COLS = [13, 15, 17, 19, 21];

  const RED = [[11, 12], [11, 13], [12, 11], [12, 12]];     // Mitte
  const MARKS = [[0, 0], [23, 24], [6, 12], [17, 12]];      // graue Felder

  function tiles() {
    const out = [];
    for (const [, row, left, right] of LAYOUT) {
      [...left].forEach((t, i) => out.push({ col: LEFT_COLS[i], row, type: TYPES[t] }));
      [...right].forEach((t, i) => out.push({ col: RIGHT_COLS[i], row, type: TYPES[t] }));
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

  // Bilder der Plättchen im Einheits-Sechseck (Radius 1), werden pro Feld skaliert.
  const TILE_ART = {
    wald: { base: "#2f6b22", edge: "#5fd34c", art: trees() },
    stein: {
      base: "#7b7d7e", edge: "#4a4c4d",
      art: `<polygon points="-.75,.25 -.35,-.35 .05,-.05 .2,.45 -.4,.6" fill="#a4a6a6"/>
            <polygon points="-.1,-.2 .3,-.62 .78,-.1 .55,.35 .15,.25" fill="#909293"/>
            <polygon points="-.35,-.35 .05,-.05 -.1,-.2 .3,-.62 -.1,-.78 -.55,-.6" fill="#b5b7b7"/>
            <polygon points=".2,.45 .55,.35 .8,.2 .5,.75 .05,.8" fill="#626465"/>`,
    },
    lehm: {
      base: "#9a5833", edge: "#5d341f",
      art: [-0.7, -0.35, 0, 0.35, 0.7]
        .map((y) => `<path d="M-1 ${y + 0.12} Q0 ${y - 0.12} 1 ${y + 0.12}" stroke="#7a4325" stroke-width=".13" fill="none"/>
                     <path d="M-1 ${y - 0.02} Q0 ${y - 0.26} 1 ${y - 0.02}" stroke="#bd7a45" stroke-width=".07" fill="none"/>`)
        .join(""),
    },
    wiese: {
      base: "#a5b244", edge: "#6d7a29",
      art: `<rect x="-1" y="-1" width="2" height=".62" fill="#e8875a"/>
            <rect x="-1" y="-.42" width="2" height=".08" fill="#d0dc63"/>
            ${grass()}`,
    },
    gold: {
      base: "#dfb63a", edge: "#a07e17",
      art: `<ellipse cx="0" cy=".3" rx=".7" ry=".28" fill="#c79a22"/>
            <ellipse cx="0" cy=".05" rx=".55" ry=".25" fill="#f0cf55"/>
            <ellipse cx="0" cy="-.22" rx=".4" ry=".2" fill="#f8e07a"/>
            <ellipse cx="0" cy="-.44" rx=".22" ry=".12" fill="#fdf0a8"/>`,
    },
    kohle: {
      base: "#2e3032", edge: "#17181a",
      art: `<polygon points="-.6,.1 -.2,-.4 .2,-.1 0,.4 -.45,.5" fill="#45484b"/>
            <polygon points=".15,-.5 .6,-.3 .55,.2 .2,-.05" fill="#3b3e41"/>
            <polygon points=".05,.45 .45,.3 .6,.65 .15,.75" fill="#4d5054"/>
            <polygon points="-.2,-.4 .05,-.48 .2,-.1" fill="#7a8086"/>`,
    },
  };

  function trees() {
    const pos = [[-.45, -.45], [.15, -.55], [.55, -.1], [-.6, .15], [-.05, .05], [.4, .5], [-.3, .6]];
    return pos
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".3" fill="#3f8a28"/>
                        <circle cx="${x - .07}" cy="${y - .08}" r=".18" fill="#6cbb3c"/>`)
      .join("");
  }

  function grass() {
    let s = "";
    for (let i = 0; i < 14; i++) {
      const x = -0.85 + (i % 7) * 0.28 + (i > 6 ? 0.14 : 0);
      const y = i > 6 ? 0.55 : 0.1;
      s += `<path d="M${x} ${y} l.05 -.2 M${x + .06} ${y} l-.04 -.17" stroke="#7f8d2c" stroke-width=".05"/>`;
    }
    return s;
  }

  function defs() {
    let d = `<clipPath id="lg-hex"><polygon points="${UNIT_HEX}"/></clipPath>
      <radialGradient id="lg-shine" cx="35%" cy="25%" r="80%">
        <stop offset="0" stop-color="#fff" stop-opacity=".28"/>
        <stop offset=".6" stop-color="#fff" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity=".22"/>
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
        return `<use href="#lg-tile-${type}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${R * 0.93})"><title>${type}</title></use>`;
      })
      .join("");

    // Reihen-Zahlen links, mittig zwischen linker und rechter Plättchenhöhe
    const labels = LAYOUT.map(([n, row]) =>
      `<text x="${-1.5 * R}" y="${(row * H + H / 4).toFixed(2)}" class="lg-label">${n}</text>`).join("");

    return `${defs()}
      <path d="${grid}" fill="#fff" stroke="#c9cdd3" stroke-width="1" vector-effect="non-scaling-stroke"/>
      ${solid(MARKS, "#cfd6de", "#b3bcc7")}
      ${solid(RED, "#ff3b3b", "#e02a2a")}
      <g>${tileEls}</g>
      <g>${labels}</g>`;
  }

  // Ausmaße inkl. Rand und Zahlen
  const PAD = R * 0.8;
  const BOUNDS = {
    x: -2.4 * R - PAD,
    y: -H / 2 - PAD,
    w: (COLS - 1) * 1.5 * R + R + 2.4 * R + 2 * PAD,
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

  window.LucaBoard = { create, center, COLS, ROWS, R };
})();
