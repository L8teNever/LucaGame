// Simon 2: dieselbe Karte und Spiellogik wie Simon, aber echtes 3D mit Three.js.
// Stellt dieselbe Schnittstelle bereit wie LucaBoard.create (cells, place, highlight, setFog, …),
// damit game.js unverändert weiterspielt. Gerechnet wird alles im Browser (WebGL).
(() => {
  const LB = window.LucaBoard;
  const { R, center, cellAt, neighbors: nbOf, simonFor, NAMES } = LB;
  const S = 1 / R;            // Welt: Feldradius = 1
  const SQ3 = Math.sqrt(3);
  const keyOf = (c, r) => `${c},${r}`;
  const hash01 = (a, b, k = 0) => { let h = Math.imul(a * 73856093 ^ b * 19349663 ^ k * 83492791, 0x27d4eb2d); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; return (h >>> 0) / 4294967296; };

  // Three.js nur laden, wenn Simon 2 gespielt wird
  let threeP = null;
  const loadThree = () => (threeP ??= window.THREE ? Promise.resolve(window.THREE) : new Promise((ok, bad) => {
    const s = document.createElement("script");
    s.src = "/vendor/three.min.js";
    s.onload = () => ok(window.THREE);
    s.onerror = () => { threeP = null; bad(new Error("three.js fehlt")); };
    document.head.append(s);
  }));

  // ---------- Grafik-Einstellungen ----------
  const PRESETS = {
    niedrig: { name: "Niedrig", pr: 0.75, shadows: false, deko: 0.35, anim: false, sicht: 0.7, water: false },
    mittel: { name: "Mittel", pr: 1, shadows: false, deko: 0.7, anim: true, sicht: 0.9, water: true },
    hoch: { name: "Hoch", pr: 1.25, shadows: true, deko: 1, anim: true, sicht: 1.1, water: true },
    ultra: { name: "Ultra", pr: 2, shadows: true, deko: 1.4, anim: true, sicht: 1.4, water: true },
  };
  const GFX_KEY = "lg-s2-gfx", HW_KEY = "lg-s2-hw";
  const loadJson = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
  const saveJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  // ---------- Farben ----------
  const GROUND = {
    gras: 0x5f8f37, sand: 0xd9c48a, weizen: 0xc9a43a, holz: 0x3f7a2c, schafe: 0x8cc152, lehm: 0xa65f37,
    stein: 0x8a8c8d, eisen: 0x6b6560, kohle: 0x3a3532, wueste: 0xe3cc8e, mark: 0xb9b2a2, bett: 0x4f7f8c,
  };
  const HEIGHT = {
    gras: 0.25, sand: 0.16, weizen: 0.27, holz: 0.3, schafe: 0.28, lehm: 0.29, stein: 0.42, eisen: 0.5,
    kohle: 0.38, wueste: 0.22, mark: 0.32, bett: -0.32,
  };
  const HL = {
    "lg-reach": [0x3b82f6, 0.28], "lg-reach-far": [0x93b4f5, 0.13], "lg-path": [0x1d4ed8, 0.38],
    "lg-collect": [0xfbbf24, 0.32], "lg-spawn": [0x22c55e, 0.3], "lg-attack": [0xef4444, 0.34],
    "lg-group-sel": [0xffb300, 0.28], "lg-hl": [0x1f6feb, 0.25],
  };

  function create(root, opts) {
    const m = simonFor(opts);
    const cells = new Map();
    for (let c = 0; c < m.cols; c++) for (let r = 0; r < m.rows; r++)
      if (m.on(c, r)) cells.set(keyOf(c, r), { col: c, row: r, key: keyOf(c, r), kind: "empty", type: null, data: {} });
    for (const [c, r] of m.marks) cells.get(keyOf(c, r)).kind = "mark";
    for (const t of m.tiles) Object.assign(cells.get(keyOf(t.col, t.row)), { kind: "tile", type: t.type });
    const cell = (col, row) => cells.get(keyOf(col, row)) || null;
    const nbCells = (c) => nbOf(c.col, c.row, m).map(([a, b]) => cell(a, b));
    const wet = m.deco?.wet || new Set();
    const coastal = new Set();
    for (const c of cells.values()) if (nbOf(c.col, c.row, m).length < 6) coastal.add(c.key);
    const wpos = (col, row) => { const [x, y] = center(col, row); return [x * S, y * S]; };
    const [maxX, maxZ] = wpos(m.cols - 1, m.rows - 1);
    const MID = [maxX / 2, maxZ / 2];

    const listeners = { click: [], hover: [], context: [], view: [], home: [] };
    const emit = (type, ...a) => (listeners[type] || []).forEach((cb) => { try { cb(...a); } catch (err) { console.error(err); } });

    // Spielstand (wird gesammelt, auch wenn Three.js noch lädt)
    const shown = new Map();         // key -> aktuell gezeigter Feldtyp
    let fogArr = null;
    const pieceData = new Map();     // id -> { cell, sig, info, el, title }
    const hlData = new Map();        // Klasse -> [cells]
    let selected = null, hovered = null, pathGoal = null, pathN = 0;
    let dead = false;

    // Feld -> Bodenart & Höhe
    const groundOf = (c) => {
      if (wet.has(c.key)) return "bett";
      if (c.kind === "mark") return "mark";
      if (c.kind === "tile") return shown.get(c.key) || c.type;
      return coastal.has(c.key) ? "sand" : "gras";
    };
    const heightOf = (c) => HEIGHT[groundOf(c)];
    const visOf = (c) => (fogArr ? fogArr[c.col * m.rows + c.row] : 2);

    // ---------- DOM ----------
    root.classList.add("lg-board-root", "lg-simon-board", "lg3-root");
    const wrap = document.createElement("div");
    wrap.className = "lg3-view";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); // Platzhalter für alte Aufrufe
    const hint = document.createElement("div");
    hint.className = "lg-zoom-hint";
    hint.textContent = "3D wird geladen …";
    const tip = document.createElement("div");
    tip.className = "lg3-tip";
    tip.hidden = true;
    const toastBox = document.createElement("div");
    toastBox.className = "lg3-toasts";
    root.append(wrap, hint, tip, toastBox);
    const toast = (txt) => {
      const t = document.createElement("div");
      t.className = "lg3-toast";
      t.textContent = txt;
      toastBox.append(t);
      setTimeout(() => t.classList.add("out"), 3200);
      setTimeout(() => t.remove(), 3800);
    };

    // Minimap (wie Simon)
    const MINI_W = 192, MINI_H = 124;
    const miniWrap = document.createElement("div");
    miniWrap.className = "lg-minimap-wrap";
    miniWrap.innerHTML = `<div class="lg-minimap-head"><span>Karte</span><button type="button" class="lg-minimap-tog" title="Minimap ein-/ausklappen">−</button></div>`;
    const miniCanvas = document.createElement("canvas");
    miniCanvas.className = "lg-minimap";
    miniCanvas.width = MINI_W; miniCanvas.height = MINI_H;
    const miniCtx = miniCanvas.getContext("2d");
    const miniOff = document.createElement("canvas");
    miniOff.width = MINI_W; miniOff.height = MINI_H;
    const miniOffCtx = miniOff.getContext("2d");
    miniWrap.append(miniCanvas);
    miniWrap.querySelector(".lg-minimap-tog").onclick = () => {
      const closed = miniWrap.classList.toggle("lg-mini-closed");
      miniWrap.querySelector(".lg-minimap-tog").textContent = closed ? "+" : "−";
    };
    const mPad = 1.5;
    const mB = { x: -mPad, z: -mPad, w: maxX + mPad * 2, h: maxZ + mPad * 2 };
    let miniReady = false;

    // Kamera-Leiste: Iso / Nah / Oben / Basis / − / + / Grafik
    const camBar = document.createElement("div");
    camBar.className = "lg-cam-bar";
    camBar.innerHTML = `<button type="button" class="lg-cam-btn" data-v="iso" title="Schräge Ansicht">Iso</button>`
      + `<button type="button" class="lg-cam-btn" data-v="nah" title="Nah ran">Nah</button>`
      + `<button type="button" class="lg-cam-btn" data-v="oben" title="Von oben">Oben</button>`
      + `<button type="button" class="lg-cam-btn" data-v="home" title="Zur eigenen Basis (Taste H)">Basis</button>`
      + `<button type="button" class="lg-cam-btn" data-v="out" title="Rauszoomen">−</button>`
      + `<button type="button" class="lg-cam-btn" data-v="in" title="Reinzoomen">+</button>`
      + `<button type="button" class="lg-cam-btn" data-v="gfx" title="Grafik-Einstellungen">⚙</button>`;
    const gfxPanel = document.createElement("div");
    gfxPanel.className = "lg3-gfx";
    gfxPanel.hidden = true;
    root.append(miniWrap, camBar, gfxPanel);

    // ---------- Kamera (Orbit) ----------
    const cam = { tx: MID[0], tz: MID[1], dist: 26, yaw: 0, pitch: 0.95 };
    const goal = { ...cam };
    const VIEWS = { iso: { pitch: 0.95, dist: 22 }, nah: { pitch: 0.55, dist: 9 }, oben: { pitch: 1.5, dist: 34 } };
    const clampCam = () => {
      goal.pitch = Math.max(0.3, Math.min(1.53, goal.pitch));
      goal.dist = Math.max(4, Math.min(70 * gfx.sicht, goal.dist));
      goal.tx = Math.max(0, Math.min(maxX, goal.tx));
      goal.tz = Math.max(0, Math.min(maxZ, goal.tz));
    };

    // ---------- Grafik ----------
    let hw = loadJson(HW_KEY);
    let gfxCfg = loadJson(GFX_KEY) || { preset: "auto" };
    let gfx = { ...PRESETS.hoch };
    const resolveGfx = () => {
      const base = PRESETS[gfxCfg.preset === "auto" ? (hw?.preset || "mittel") : gfxCfg.preset] || PRESETS.mittel;
      gfx = { ...base, ...(gfxCfg.custom || {}) };
    };
    resolveGfx();

    // Alles Three.js-spezifische entsteht erst nach dem Laden
    let T = null, renderer = null, scene, camera, sun, hemi, water, seabed, terrain = [], props = new Map(), sparks = null;
    let hlGroup, pieceGroup, hoverMesh, selMesh, goalMesh, pathSprite = null;
    const uTime = { value: 0 }, uWave = { value: 1 };
    let needTerrain = true, needColors = true, needProps = true, needHl = new Set(), needPieces = true, needRender = true;
    let raf = 0, last = 0;
    const W = { w: 1, h: 1 };

    // ---------- Geometrie-Helfer ----------
    // Mehrere Teile zu einer Geometrie mit Vertex-Farben zusammenfügen (ein Draw-Call pro Modell)
    function merge(parts) {
      let n = 0;
      const ps = parts.map(([g, col, mtx]) => {
        const ng = g.index ? g.toNonIndexed() : g.clone();
        if (mtx) ng.applyMatrix4(mtx);
        n += ng.attributes.position.count;
        return [ng, new T.Color(col)];
      });
      const pos = new Float32Array(n * 3), colA = new Float32Array(n * 3);
      let o = 0;
      for (const [g, c] of ps) {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++, o++) {
          pos[o * 3] = p.getX(i); pos[o * 3 + 1] = p.getY(i); pos[o * 3 + 2] = p.getZ(i);
          colA[o * 3] = c.r; colA[o * 3 + 1] = c.g; colA[o * 3 + 2] = c.b;
        }
        g.dispose();
      }
      const out = new T.BufferGeometry();
      out.setAttribute("position", new T.BufferAttribute(pos, 3));
      out.setAttribute("color", new T.BufferAttribute(colA, 3));
      out.computeVertexNormals();
      return out;
    }
    const M4 = (x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => {
      const mt = new T.Matrix4();
      mt.compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz));
      return mt;
    };
    // Wind / Wippen per Shader: kostet keine CPU, auch bei tausenden Bäumen
    function animMat(kind, extra = {}) {
      const mat = new T.MeshLambertMaterial({ vertexColors: true, ...extra });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = uTime;
        sh.vertexShader = "uniform float uTime;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #else
            vec3 ip = vec3(0.0);
          #endif
          float ph = ip.x * 0.7 + ip.z * 0.53;
          ${kind === "wind" ? "float w = max(position.y, 0.0); transformed.x += sin(uTime * 1.6 + ph) * 0.07 * w * w; transformed.z += cos(uTime * 1.3 + ph) * 0.04 * w * w;" : ""}
          ${kind === "sheep" ? "transformed.y += abs(sin(uTime * 2.2 + ph * 3.0)) * 0.035; transformed.x += sin(uTime * 0.4 + ph) * 0.05;" : ""}
          ${kind === "flicker" ? "transformed *= 0.85 + 0.25 * abs(sin(uTime * 9.0 + ph * 5.0) * sin(uTime * 3.1 + ph));" : ""}`);
      };
      mat.customProgramCacheKey = () => `lg3-${kind}`; // sonst teilen sich alle Varianten ein Shader-Programm
      return mat;
    }

    // ---------- Gelände ----------
    // Chunks aus 16×16 Feldern. Gleiche Nachbarn verschmelzen nahtlos, Kanten zu anderen
    // Böden bekommen eine Fase und eine dunkle Seitenwand.
    const CH = 16;
    const chunkOf = (c) => `${Math.floor(c.col / CH)},${Math.floor(c.row / CH)}`;
    const chunks = new Map(); // id -> { cells:[], mesh, vcell:Int32Array, base:Float32Array, dirty }
    for (const c of cells.values()) {
      const id = chunkOf(c);
      if (!chunks.has(id)) chunks.set(id, { cells: [], mesh: null, dirty: true });
      chunks.get(id).cells.push(c);
    }
    const cellIdx = new Map([...cells.values()].map((c, i) => [c.key, i]));
    const cellList = [...cells.values()];
    const CORN = Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)]);
    // Kante i (Ecke i -> i+1) zeigt zu welchem Nachbarn? (Mittelpunkt-Richtung)
    function edgeNeighbor(c, i) {
      const [x, z] = wpos(c.col, c.row);
      const mx = (CORN[i][0] + CORN[(i + 1) % 6][0]) / 2, mz = (CORN[i][1] + CORN[(i + 1) % 6][1]) / 2;
      const p = cellAt((x + mx * 1.6) * R, (z + mz * 1.6) * R, m);
      return p ? cell(p[0], p[1]) : null;
    }
    const edgeNb = new Map();
    for (const c of cells.values()) edgeNb.set(c.key, Array.from({ length: 6 }, (_, i) => edgeNeighbor(c, i)));

    function buildChunk(ch) {
      const pos = [], col = [], vc = [];
      const tmp = new T.Color();
      const push = (x, y, z, color, ci) => { pos.push(x, y, z); col.push(color.r, color.g, color.b); vc.push(ci); };
      for (const c of ch.cells) {
        const ci = cellIdx.get(c.key);
        const g = groundOf(c), h = heightOf(c);
        const [x, z] = wpos(c.col, c.row);
        const jit = 0.97 + hash01(c.col, c.row, 3) * 0.05;
        const top = new T.Color(GROUND[g]).multiplyScalar(jit);
        const rim = top.clone().multiplyScalar(0.78);
        const side = top.clone().multiplyScalar(0.5);
        const earth = new T.Color(0x4a3524);
        const nb = edgeNb.get(c.key);
        const same = nb.map((n) => n && groundOf(n) === g && Math.abs(heightOf(n) - h) < 0.06);
        const IN = 0.9, BEV = 0.07;
        // Höhe der Außenecke: tief nur, wenn eine der beiden Kanten dort nicht verschmilzt
        const cornerH = CORN.map((_, j) => (same[j] && same[(j + 5) % 6] ? h : h - BEV));
        for (let i = 0; i < 6; i++) {
          const j = (i + 1) % 6;
          const [ax, az] = CORN[i], [bx, bz] = CORN[j];
          // Deckel
          push(x, h, z, top, ci); push(x + bx * IN, h, z + bz * IN, top, ci); push(x + ax * IN, h, z + az * IN, top, ci);
          // Ring (Fase oder nahtlos)
          const ca = same[i] && same[(i + 5) % 6] ? top : rim, cb = same[i] && same[j] ? top : rim;
          const ha = cornerH[i], hb = cornerH[j];
          push(x + ax * IN, h, z + az * IN, top, ci); push(x + bx * IN, h, z + bz * IN, top, ci); push(x + bx, hb, z + bz, cb, ci);
          push(x + ax * IN, h, z + az * IN, top, ci); push(x + bx, hb, z + bz, cb, ci); push(x + ax, ha, z + az, ca, ci);
          // Seitenwand runter zum tieferen Nachbarn bzw. ins Meer
          const n = nb[i];
          const nh = n ? heightOf(n) - BEV : -1.6;
          if (nh < Math.min(ha, hb) - 0.005) {
            const bot = n ? side : earth;
            tmp.copy(side);
            push(x + ax, ha, z + az, tmp, ci); push(x + bx, hb, z + bz, tmp, ci); push(x + bx, nh, z + bz, bot, ci);
            push(x + ax, ha, z + az, tmp, ci); push(x + bx, nh, z + bz, bot, ci); push(x + ax, nh, z + az, bot, ci);
          }
        }
      }
      // Dreiecke so drehen, dass sie nach oben/außen zeigen (Reihenfolge oben: im Uhrzeigersinn von oben gesehen)
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      const base = new Float32Array(col);
      geo.setAttribute("color", new T.Float32BufferAttribute(col, 3));
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      if (ch.mesh) { ch.mesh.geometry.dispose(); ch.mesh.geometry = geo; }
      else {
        ch.mesh = new T.Mesh(geo, terrainMat);
        ch.mesh.receiveShadow = true;
        scene.add(ch.mesh);
      }
      ch.base = base;
      ch.vcell = Int32Array.from(vc);
      ch.dirty = false;
      colorChunk(ch);
    }
    // Nebel in die Vertex-Farben backen: unerkundet = fast schwarz, im Nebel = abgedunkelt & entsättigt
    function colorChunk(ch) {
      const a = ch.mesh.geometry.attributes.color, base = ch.base, vcl = ch.vcell;
      for (let i = 0; i < vcl.length; i++) {
        const v = visOf(cellList[vcl[i]]);
        let r = base[i * 3], g = base[i * 3 + 1], b = base[i * 3 + 2];
        if (v === 0) { r = 0.06; g = 0.08; b = 0.11; }
        else if (v === 1) { const l = (r + g + b) / 3; r = (r * 0.45 + l * 0.55) * 0.55; g = (g * 0.45 + l * 0.55) * 0.55; b = (b * 0.45 + l * 0.55) * 0.6; }
        a.array[i * 3] = r; a.array[i * 3 + 1] = g; a.array[i * 3 + 2] = b;
      }
      a.needsUpdate = true;
    }

    // ---------- Deko (Instanzen) ----------
    let terrainMat;
    const MODELS = {};
    function buildModels() {
      const cone = (r, h, s = 7) => new T.ConeGeometry(r, h, s);
      const cyl = (a, b, h, s = 7) => new T.CylinderGeometry(a, b, h, s);
      const box = (w, h, d) => new T.BoxGeometry(w, h, d);
      const ball = (r, d = 0) => new T.IcosahedronGeometry(r, d);
      const wind = animMat("wind"), still = animMat("none"), sheepM = animMat("sheep");
      const glow = new T.MeshBasicMaterial({ vertexColors: true });
      const fl = animMat("flicker");
      glow.onBeforeCompile = fl.onBeforeCompile;
      glow.customProgramCacheKey = () => "lg3-glow";
      MODELS.tree = { mat: wind, geo: merge([[cyl(0.05, 0.07, 0.3), 0x6b4a2b, M4(0, 0.15)], [cone(0.32, 0.45), 0x2f6b22, M4(0, 0.45)], [cone(0.25, 0.38), 0x3c8a2c, M4(0, 0.68)], [cone(0.16, 0.3), 0x4ea336, M4(0, 0.88)]]) };
      MODELS.bush = { mat: wind, geo: merge([[ball(0.16), 0x4f8f34, M4(0, 0.12, 0, 1, 0.8, 1)], [ball(0.11), 0x5ea23e, M4(0.1, 0.1, 0.05)]]) };
      MODELS.stalk = { mat: wind, geo: merge([[box(0.025, 0.32, 0.025), 0xd9b44a, M4(0, 0.16)], [box(0.05, 0.09, 0.05), 0xf0cd5c, M4(0, 0.34)]]) };
      MODELS.hay = { mat: still, geo: merge([[cyl(0.2, 0.22, 0.22, 9), 0xe0b955, M4(0, 0.11)], [cone(0.22, 0.2, 9), 0xd2a843, M4(0, 0.32)]]) };
      MODELS.sheep = { mat: sheepM, geo: merge([[box(0.26, 0.17, 0.16), 0xf4f1ea, M4(0, 0.17)], [box(0.1, 0.1, 0.1), 0x2b2522, M4(0.16, 0.23)], [box(0.04, 0.1, 0.04), 0x2b2522, M4(0.08, 0.05, 0.05)], [box(0.04, 0.1, 0.04), 0x2b2522, M4(-0.08, 0.05, -0.05)], [box(0.04, 0.1, 0.04), 0x2b2522, M4(0.08, 0.05, -0.05)], [box(0.04, 0.1, 0.04), 0x2b2522, M4(-0.08, 0.05, 0.05)]]) };
      MODELS.mountain = { mat: still, geo: merge([[cone(0.62, 0.95, 6), 0x7d746b, M4(0, 0.47)], [cone(0.27, 0.32, 6), 0xf4f7fa, M4(0, 0.8)], [cone(0.38, 0.55, 5), 0x6d655e, M4(0.35, 0.27, 0.2)], [box(0.18, 0.2, 0.06), 0x1a1512, M4(0.12, 0.1, 0.5)], [box(0.24, 0.04, 0.08), 0x6b4a2b, M4(0.12, 0.22, 0.52)]]) };
      MODELS.lantern = { mat: glow, geo: merge([[ball(0.04, 1), 0xffc861, M4(0)]]) };
      MODELS.peak = { mat: still, geo: merge([[cone(0.38, 0.6, 5), 0x9a9c9e, M4(0, 0.3)], [cone(0.22, 0.4, 5), 0x8a8c8f, M4(0.3, 0.2, -0.15)]]) };
      MODELS.boulder = { mat: still, geo: merge([[ball(0.14), 0xa3a5a7, M4(0, 0.08, 0, 1, 0.7, 1)]]) };
      MODELS.coal = { mat: still, geo: merge([[ball(0.16), 0x1f1b19, M4(0, 0.09, 0, 1, 0.75, 1)], [ball(0.1), 0x2d2724, M4(0.15, 0.06, 0.06)]]) };
      MODELS.minecart = { mat: still, geo: merge([[box(0.2, 0.1, 0.13), 0x5a4030, M4(0, 0.09)], [box(0.16, 0.05, 0.1), 0x111111, M4(0, 0.16)]]) };
      MODELS.bricks = { mat: still, geo: merge([[box(0.3, 0.08, 0.18), 0xb3653c, M4(0, 0.04)], [box(0.26, 0.08, 0.16), 0xa15a34, M4(0, 0.12)], [box(0.2, 0.08, 0.14), 0xbd7146, M4(0, 0.2)]]) };
      MODELS.pit = { mat: still, geo: merge([[cyl(0.28, 0.22, 0.03, 8), 0x7a4126, M4(0, 0.01)]]) };
      MODELS.dry = { mat: wind, geo: merge([[cone(0.08, 0.18, 5), 0xa58a52, M4(0, 0.09)]]) };
      MODELS.flower = { mat: wind, geo: merge([[box(0.02, 0.12, 0.02), 0x3d7a2a, M4(0, 0.06)], [ball(0.035), 0xf3e37a, M4(0, 0.13)]]) };
      for (const [k, md] of Object.entries(MODELS)) md.key = k;
    }
    // Was wächst auf welchem Boden (Position je Feld fest, damit nichts springt)
    function propsFor(c, g, d) {
      const out = [];
      const [x, z] = wpos(c.col, c.row);
      const h = heightOf(c);
      const rnd = (k) => hash01(c.col, c.row, k);
      const spot = (k, rad = 0.6) => { const a = rnd(k) * Math.PI * 2, r = Math.sqrt(rnd(k + 50)) * rad; return [x + Math.cos(a) * r, z + Math.sin(a) * r]; };
      const add = (model, px, pz, s = 1, ry = rnd(99) * 6.28) => out.push([model, px, h, pz, s, ry]);
      const n = (base) => Math.max(0, Math.round(base * d + (rnd(77) - 0.5)));
      if (g === "holz") { for (let i = 0, k = n(4) || 1; i < k; i++) { const [a, b] = spot(i * 3); add("tree", a, b, 0.8 + rnd(i + 20) * 0.5); } }
      else if (g === "weizen") {
        const k = n(16);
        for (let i = 0; i < k; i++) { const [a, b] = spot(i * 3 + 1, 0.72); add("stalk", a, b, 0.8 + rnd(i + 40) * 0.4); }
        if (rnd(5) < 0.55) { const [a, b] = spot(200, 0.35); add("hay", a, b, 0.9); }
      } else if (g === "schafe") {
        for (let i = 0, k = Math.max(1, n(2.3)); i < k; i++) { const [a, b] = spot(i * 5 + 2, 0.55); add("sheep", a, b, 1); }
        if (d > 0.6) { const [a, b] = spot(300); add("flower", a, b); }
      } else if (g === "eisen") {
        add("mountain", x, z, 1, rnd(1) * 0.6 - 0.3);
        out.push(["lantern", x + 0.24, h + 0.3, z + 0.52, 1, 0]);
      } else if (g === "stein") {
        add("peak", x, z, 0.9 + rnd(3) * 0.3);
        for (let i = 0, k = n(3); i < k; i++) { const [a, b] = spot(i * 7 + 4, 0.65); add("boulder", a, b, 0.7 + rnd(i) * 0.6); }
      } else if (g === "kohle") {
        for (let i = 0, k = Math.max(1, n(4)); i < k; i++) { const [a, b] = spot(i * 7 + 5, 0.55); add("coal", a, b, 0.8 + rnd(i) * 0.6); }
        if (d > 0.5) { const [a, b] = spot(400, 0.4); add("minecart", a, b); }
      } else if (g === "lehm") {
        add("pit", x - 0.15, z + 0.1, 1);
        for (let i = 0, k = Math.max(1, n(2)); i < k; i++) { const [a, b] = spot(i * 9 + 6, 0.5); add("bricks", a, b, 0.9); }
      } else if (g === "wueste") {
        for (let i = 0, k = n(2); i < k; i++) { const [a, b] = spot(i * 11 + 8); add("dry", a, b); }
      } else if (g === "gras") {
        if (rnd(31) < 0.22 * d) { const [a, b] = spot(500); add("tree", a, b, 0.55 + rnd(32) * 0.3); }
        if (rnd(33) < 0.35 * d) { const [a, b] = spot(600); add("bush", a, b, 0.8 + rnd(34) * 0.4); }
        if (rnd(35) < 0.3 * d) { const [a, b] = spot(700); add("flower", a, b); }
      }
      return out;
    }
    const propCache = new Map();
    function rebuildProps() {
      if (propCache.size > cells.size * 3) propCache.clear();
      const lists = Object.fromEntries(Object.keys(MODELS).map((k) => [k, []]));
      const occupied = new Set([...pieceData.values()].map((p) => p.cell.key));
      for (const c of cells.values()) {
        const v = visOf(c);
        if (v === 0) continue;
        const g = groundOf(c);
        // Unter Gebäuden keine Bäume (Schafe und Felder dürfen bleiben)
        const ck = `${c.key}|${g}|${gfx.deko}`;
        let ps = propCache.get(ck);
        if (!ps) { ps = propsFor(c, g, gfx.deko); propCache.set(ck, ps); }
        if (occupied.has(c.key)) ps = ps.filter((p) => p[0] === "stalk" || p[0] === "pit").map((p) => [...p.slice(0, 4), p[4] * 0.6, p[5]]);
        for (const p of ps) lists[p[0]].push([...p, v]);
      }
      const mt = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), sc = new T.Vector3(), ps = new T.Vector3();
      const dim = new T.Color(0.45, 0.45, 0.5), full = new T.Color(1, 1, 1);
      for (const [k, list] of Object.entries(lists)) {
        let im = props.get(k);
        if (!im || im.instanceMatrix.count < list.length) {
          if (im) { scene.remove(im); im.dispose?.(); }
          im = new T.InstancedMesh(MODELS[k].geo, MODELS[k].mat, Math.max(16, Math.ceil(list.length * 1.3)));
          im.frustumCulled = false;
          im.setColorAt(0, full); // alle Deko-Meshes brauchen Instanz-Farben (geteilte Materialien)
          im.castShadow = k !== "flower" && k !== "stalk" && k !== "pit" && k !== "lantern";
          im.receiveShadow = true;
          scene.add(im);
          props.set(k, im);
        }
        list.forEach(([, x, y, z, s, ry, v], i) => {
          mt.compose(ps.set(x, y, z), q.setFromEuler(e.set(0, ry, 0)), sc.set(s, s, s));
          im.setMatrixAt(i, mt);
          im.setColorAt(i, v === 1 ? dim : full);
        });
        im.count = list.length;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
      // Glitzern auf Flüssen
      if (sparks) { scene.remove(sparks); sparks.geometry.dispose(); sparks = null; }
      if (gfx.anim && gfx.water) {
        const pts = [];
        for (const c of cells.values()) {
          if (!wet.has(c.key) || visOf(c) !== 2 || hash01(c.col, c.row, 61) > 0.5 * gfx.deko) continue;
          const [x, z] = wpos(c.col, c.row);
          pts.push(x + (hash01(c.col, c.row, 62) - 0.5), -0.05, z + (hash01(c.col, c.row, 63) - 0.5), hash01(c.col, c.row, 64) * 6.28);
        }
        if (pts.length) {
          const geo = new T.BufferGeometry();
          const p3 = [], ph = [];
          for (let i = 0; i < pts.length; i += 4) { p3.push(pts[i], pts[i + 1], pts[i + 2]); ph.push(pts[i + 3]); }
          geo.setAttribute("position", new T.Float32BufferAttribute(p3, 3));
          geo.setAttribute("phase", new T.Float32BufferAttribute(ph, 1));
          const mat = new T.ShaderMaterial({
            transparent: true, depthWrite: false, uniforms: { uTime },
            vertexShader: "attribute float phase; uniform float uTime; varying float vA; void main(){ vec3 p = position; float t = fract(uTime*0.25 + phase); p.x += sin(t*6.28+phase)*0.35; p.y += t*0.25; vA = sin(t*3.14); vec4 mv = modelViewMatrix*vec4(p,1.0); gl_PointSize = 60.0/-mv.z; gl_Position = projectionMatrix*mv; }",
            fragmentShader: "varying float vA; void main(){ vec2 d = gl_PointCoord-0.5; float a = smoothstep(0.5,0.0,length(d))*vA*0.8; gl_FragColor = vec4(0.85,0.95,1.0,a); }",
          });
          sparks = new T.Points(geo, mat);
          sparks.frustumCulled = false;
          scene.add(sparks);
        }
      }
    }

    // ---------- Figuren ----------
    const matCache = new Map();
    function mat(hex, dim = 0, extra) {
      const k = `${hex}|${dim}|${extra || ""}`;
      if (!matCache.has(k)) {
        const c = new T.Color(hex);
        if (dim) { const l = (c.r + c.g + c.b) / 3; c.lerp(new T.Color(l, l, l), dim === 1 ? 0.6 : 0.5).multiplyScalar(dim === 1 ? 0.85 : 0.5); }
        const mm = extra === "glow" ? new T.MeshBasicMaterial({ color: c }) : new T.MeshLambertMaterial({ color: c });
        if (dim === 1) { mm.transparent = true; mm.opacity = 0.75; }
        matCache.set(k, mm);
      }
      return matCache.get(k);
    }
    const G = {};
    function geos() {
      G.box = new T.BoxGeometry(1, 1, 1);
      G.cyl = new T.CylinderGeometry(1, 1, 1, 12);
      G.cyl6 = new T.CylinderGeometry(1, 1, 1, 6);
      G.cone4 = new T.ConeGeometry(1, 1, 4);
      G.cone8 = new T.ConeGeometry(1, 1, 10);
      G.ball = new T.SphereGeometry(1, 12, 8);
      G.half = new T.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      G.torus = new T.TorusGeometry(1, 0.22, 6, 14);
    }
    function buildPiece(info, flags) {
      const grp = new T.Group();
      const dim = flags.shrouded ? 2 : flags.used || flags.idle ? 1 : 0;
      const P = info.color || "#d93030";
      const add = (geo, color, x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0, glow) => {
        const me = new T.Mesh(G[geo], mat(color, dim, glow));
        me.position.set(x, y, z); me.scale.set(sx, sy, sz); me.rotation.set(rx, ry, rz);
        me.castShadow = !glow; me.receiveShadow = true;
        grp.add(me);
        return me;
      };
      const base = () => add("cyl", P, 0, 0.03, 0, 0.42, 0.06, 0.42);
      const house = (x, z, w, h, d, roof, ry = 0) => {
        add("box", 0xe8dcc2, x, h / 2, z, w, h, d, ry);
        add("cone4", roof, x, h + 0.14, z, w * 0.78, 0.3, d * 0.78, ry + Math.PI / 4);
        add("box", 0x6b4a2b, x + Math.sin(ry) * (d / 2 + 0.005), h * 0.28, z + Math.cos(ry) * (d / 2 + 0.005), w * 0.25, h * 0.5, 0.02, ry);
      };
      const flag = (x, y, z) => { add("cyl", 0x5b4636, x, y + 0.2, z, 0.012, 0.4, 0.012); add("box", P, x + 0.08, y + 0.33, z, 0.15, 0.1, 0.01); };
      const plinth = () => add("cyl6", P, 0, 0.025, 0, 0.74, 0.05, 0.74, Math.PI / 6);
      const tower = (x, z, r, h, top = 0x7c7f86) => {
        add("cyl", 0xa8a49b, x, h / 2, z, r, h, r);
        for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; add("box", 0xa8a49b, x + Math.cos(a) * r * 0.85, h + 0.04, z + Math.sin(a) * r * 0.85, 0.07, 0.08, 0.07, -a); }
        if (top) add("cone8", top, x, h + 0.2, z, r * 1.05, 0.32, r * 1.05);
      };
      const k = info.kind;
      if (k === "villager") {
        base();
        add("cyl", P, 0, 0.24, 0, 0.11, 0.3, 0.11);
        add("ball", 0xf1c9a5, 0, 0.47, 0, 0.09, 0.09, 0.09);
        add("cyl", 0xe8c65a, 0, 0.55, 0, 0.17, 0.02, 0.17);
        add("cone8", 0xd9b04a, 0, 0.61, 0, 0.1, 0.12, 0.1);
      } else if (k === "soldier") {
        base();
        add("cyl", P, 0, 0.25, 0, 0.12, 0.32, 0.12);
        add("ball", 0xf1c9a5, 0, 0.49, 0, 0.09, 0.09, 0.09);
        add("half", 0x8d939c, 0, 0.52, 0, 0.1, 0.09, 0.1);
        add("cyl", 0x5b4636, 0.16, 0.38, 0, 0.012, 0.7, 0.012);
        add("cone4", 0xc9ced6, 0.16, 0.77, 0, 0.03, 0.09, 0.03);
        add("box", P, -0.13, 0.26, 0.04, 0.03, 0.22, 0.17);
      } else if (k === "cannon") {
        base();
        add("box", 0x5b4636, 0, 0.12, 0, 0.32, 0.08, 0.18);
        add("cyl", 0x2b2d31, 0.05, 0.2, 0, 0.065, 0.42, 0.065, 0, 0, Math.PI / 2 - 0.25);
        add("torus", 0x3d2b1f, 0, 0.11, 0.12, 0.09, 0.09, 0.09);
        add("torus", 0x3d2b1f, 0, 0.11, -0.12, 0.09, 0.09, 0.09);
        add("box", P, -0.12, 0.2, 0, 0.06, 0.06, 0.2);
      } else if (k === "hut") {
        plinth(); house(0, 0, 0.5, 0.32, 0.45, P); flag(0.28, 0.05, -0.2);
      } else if (k === "village") {
        plinth(); house(-0.22, -0.1, 0.42, 0.3, 0.38, P, 0.3); house(0.26, 0.18, 0.34, 0.24, 0.3, 0xb84f2c, -0.4); flag(0.05, 0.05, -0.4);
      } else if (k === "city") {
        plinth(); house(-0.3, 0.2, 0.32, 0.28, 0.3, 0xb84f2c, 0.2); house(0.3, 0.22, 0.3, 0.32, 0.3, P, -0.2); house(-0.25, -0.3, 0.3, 0.26, 0.28, 0xb84f2c, 0.5);
        tower(0.18, -0.2, 0.16, 0.7, P); flag(0.18, 0.9, -0.2);
      } else if (k === "barracks") {
        plinth(); add("box", 0x9c8d74, -0.15, 0.17, 0.12, 0.6, 0.34, 0.42); add("box", P, -0.15, 0.36, 0.12, 0.62, 0.05, 0.44); tower(0.32, -0.25, 0.14, 0.55, P); flag(0.32, 0.75, -0.25);
      } else if (k === "marketplace") {
        plinth();
        for (const [x, z] of [[-0.25, -0.15], [0.25, 0.15]]) {
          add("box", 0x8a6a45, x, 0.12, z, 0.32, 0.2, 0.22);
          add("box", P, x, 0.36, z, 0.4, 0.03, 0.3);
          add("box", 0xffffff, x, 0.38, z, 0.4, 0.02, 0.1);
          for (const [dx, dz] of [[-0.18, -0.13], [0.18, -0.13], [-0.18, 0.13], [0.18, 0.13]]) add("cyl", 0x5b4636, x + dx, 0.18, z + dz, 0.012, 0.36, 0.012);
        }
        add("box", 0xc8963e, 0.25, 0.06, -0.3, 0.12, 0.12, 0.12); add("box", 0xa97a2f, 0.36, 0.06, -0.26, 0.1, 0.1, 0.1);
      } else if (k === "wall") {
        const lv2 = info.level === 2, h = lv2 ? 0.55 : 0.4, w = lv2 ? 0.28 : 0.22;
        const stone = lv2 ? 0x9a978f : 0xb3aea2;
        add("cyl6", stone, 0, h / 2, 0, 0.24, h, 0.24, Math.PI / 6);
        add("cyl6", P, 0, h + 0.02, 0, 0.26, 0.04, 0.26, Math.PI / 6);
        for (const n of info.links || []) {
          const [x0, z0] = wpos(flags.cell.col, flags.cell.row), [x1, z1] = wpos(n.col, n.row);
          const dx = (x1 - x0) / 2, dz = (z1 - z0) / 2, len = Math.hypot(dx, dz), a = Math.atan2(dx, dz);
          add("box", stone, dx / 2, h * 0.45, dz / 2, w, h * 0.9, len, a);
          if (lv2) for (let i = 1; i < 4; i += 2) add("box", stone, (dx * i) / 4, h * 0.9 + 0.04, (dz * i) / 4, w * 0.8, 0.08, 0.1, a);
          add("box", P, dx / 2, h * 0.9 + 0.005, dz / 2, w * 0.4, 0.01, len, a);
        }
      } else if (k === "castle") {
        plinth(); add("box", 0xa8a49b, 0, 0.2, 0, 0.8, 0.4, 0.8);
        for (const [x, z] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]]) tower(x, z, 0.13, 0.55, P);
        add("box", 0xbab6ad, 0, 0.5, 0, 0.38, 0.6, 0.38); add("cone4", P, 0, 0.95, 0, 0.3, 0.3, 0.3, Math.PI / 4); flag(0, 1.1, 0);
      } else if (k === "factory") {
        plinth(); add("box", 0x8b5a3c, -0.05, 0.2, 0, 0.7, 0.4, 0.5);
        for (let i = 0; i < 3; i++) add("box", 0x6f4a33, -0.3 + i * 0.23, 0.46, 0, 0.2, 0.12, 0.5, 0, 0, 0.5);
        add("cyl", 0x5d4a3f, 0.33, 0.5, -0.15, 0.07, 1, 0.07); add("cyl", P, 0.33, 0.95, -0.15, 0.08, 0.06, 0.08);
        add("ball", 0xcfd2d6, 0.33, 1.12, -0.15, 0.1, 0.08, 0.1).userData.smoke = 0;
        add("ball", 0xe2e4e7, 0.38, 1.3, -0.12, 0.13, 0.1, 0.13).userData.smoke = 1;
      } else if (k === "arsenal") {
        plinth(); add("box", 0x7d7a73, 0, 0.18, 0, 0.7, 0.36, 0.55); add("box", P, 0, 0.38, 0, 0.72, 0.04, 0.57);
        add("cyl", 0x2b2d31, 0.05, 0.47, 0, 0.06, 0.45, 0.06, 0, 0, Math.PI / 2 - 0.3);
        add("ball", 0x222222, -0.25, 0.46, 0.15, 0.05, 0.05, 0.05); add("ball", 0x222222, -0.18, 0.46, 0.18, 0.05, 0.05, 0.05);
      } else if (k === "church") {
        plinth(); add("box", 0xf0ece2, -0.1, 0.2, 0, 0.6, 0.4, 0.36); add("cone4", P, -0.1, 0.52, 0, 0.36, 0.25, 0.45, Math.PI / 4, 0, 0);
        add("box", 0xf0ece2, 0.3, 0.38, 0, 0.2, 0.76, 0.2); add("cone4", P, 0.3, 0.95, 0, 0.16, 0.38, 0.16, Math.PI / 4);
        add("box", 0xe7c25a, 0.3, 1.22, 0, 0.02, 0.16, 0.02); add("box", 0xe7c25a, 0.3, 1.24, 0, 0.1, 0.02, 0.02);
      } else if (k === "outpost") {
        plinth();
        for (const [x, z] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) add("cyl", 0x6b4a2b, x, 0.42, z, 0.025, 0.84, 0.025);
        add("box", 0x8a6a45, 0, 0.86, 0, 0.44, 0.06, 0.44); add("box", P, 0, 0.98, 0, 0.44, 0.18, 0.44); add("cone4", 0x5b4636, 0, 1.2, 0, 0.36, 0.22, 0.36, Math.PI / 4); flag(0, 1.25, 0);
      } else if (k === "bank") {
        plinth(); add("box", 0xe9e4d6, 0, 0.06, 0, 0.75, 0.08, 0.55); add("box", 0xe9e4d6, 0, 0.26, -0.05, 0.65, 0.34, 0.4);
        for (let i = 0; i < 4; i++) add("cyl", 0xf6f2e8, -0.27 + i * 0.18, 0.26, 0.2, 0.035, 0.34, 0.035);
        add("cone4", P, 0, 0.5, 0, 0.5, 0.18, 0.4, Math.PI / 4); add("cyl", 0xf2c94c, 0, 0.66, 0, 0.08, 0.03, 0.08, 0, Math.PI / 2);
      } else { base(); add("box", P, 0, 0.3, 0, 0.3, 0.5, 0.3); }
      // Haltbarkeit über Gebäuden
      if (info.max && info.hp < info.max) grp.add(hpSprite(info.hp, info.max, grp));
      if (info.shield) {
        const sh = new T.Mesh(G.ball, new T.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.22, depthWrite: false }));
        sh.scale.set(0.5, 0.55, 0.5); sh.position.y = 0.25; sh.userData.shield = true;
        grp.add(sh);
      }
      return grp;
    }
    function hpSprite(hp, max, grp) {
      const cv = document.createElement("canvas");
      cv.width = 128; cv.height = 20;
      const x = cv.getContext("2d"), f = hp / max;
      x.fillStyle = "#1b1f27"; x.fillRect(0, 0, 128, 20);
      x.fillStyle = f > 0.5 ? "#22c55e" : f > 0.25 ? "#f59e0b" : "#ef4444"; x.fillRect(3, 3, 122 * f, 14);
      const sp = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(cv), depthTest: false }));
      const bb = new T.Box3().setFromObject(grp);
      sp.position.y = Math.max(0.6, bb.max.y + 0.15);
      sp.scale.set(0.7, 0.11, 1);
      sp.renderOrder = 10;
      return sp;
    }
    function disposeGroup(g) {
      g.traverse((o) => { if (o.isSprite) { o.material.map?.dispose(); o.material.dispose(); } else if (o.userData.shield) o.material.dispose(); });
    }
    function syncPieces() {
      for (const [id, p] of pieceData) {
        if (p.gone) {
          if (p.obj) { pieceGroup.remove(p.obj); disposeGroup(p.obj); }
          pieceData.delete(id);
          needProps = true; // Bäume dürfen auf dem Feld wieder wachsen
          continue;
        }
        const flags = { cell: p.cell, used: p.el.classList.contains("lg-used"), idle: p.el.classList.contains("lg-idle"), shrouded: !!p.shrouded };
        const sig = JSON.stringify([p.cell.key, p.info, flags.used, flags.idle, flags.shrouded, groundOf(p.cell)]);
        if (p.obj && p.sig === sig) continue;
        if (p.obj) { pieceGroup.remove(p.obj); disposeGroup(p.obj); }
        p.obj = buildPiece(p.info, flags);
        const [x, z] = wpos(p.cell.col, p.cell.row);
        p.obj.position.set(x, heightOf(p.cell), z);
        p.obj.rotation.y = p.info.kind === "wall" ? 0 : -0.5 + hash01(p.cell.col, p.cell.row, 11) * 0.4;
        p.obj.userData.unit = ["villager", "soldier", "cannon"].includes(p.info.kind);
        p.obj.userData.ph = hash01(p.cell.col, p.cell.row, 12) * 6.28;
        p.sig = sig;
        pieceGroup.add(p.obj);
      }
    }

    // ---------- Markierungen ----------
    let hexFillGeo, hexRingGeo, dotGeo;
    function hexGeos() {
      const shape = new T.Shape();
      CORN.forEach(([x, z], i) => (i ? shape.lineTo(x * 0.96, z * 0.96) : shape.moveTo(x * 0.96, z * 0.96)));
      hexFillGeo = new T.ShapeGeometry(shape);
      hexFillGeo.rotateX(Math.PI / 2);
      const ring = new T.Shape();
      CORN.forEach(([x, z], i) => (i ? ring.lineTo(x * 0.98, z * 0.98) : ring.moveTo(x * 0.98, z * 0.98)));
      const hole = new T.Path();
      CORN.forEach(([x, z], i) => (i ? hole.lineTo(x * 0.84, z * 0.84) : hole.moveTo(x * 0.84, z * 0.84)));
      ring.holes.push(hole);
      hexRingGeo = new T.ShapeGeometry(ring);
      hexRingGeo.rotateX(Math.PI / 2);
      dotGeo = new T.SphereGeometry(0.09, 10, 8);
    }
    function overlayMat(color, opacity) {
      return new T.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
    }
    function syncHl(cls) {
      const old = hlGroup.getObjectByName(cls);
      if (old) { hlGroup.remove(old); old.children.forEach((o) => { o.dispose?.(); o.material.dispose(); }); }
      const list = (hlData.get(cls) || []).filter(Boolean);
      if (!list.length) return;
      const [color, op] = HL[cls] || HL["lg-hl"];
      const g = new T.Group();
      g.name = cls;
      const mt = new T.Matrix4();
      const mk = (geo, material, lift) => {
        const im = new T.InstancedMesh(geo, material, list.length);
        im.frustumCulled = false;
        im.renderOrder = 5;
        list.forEach((c, i) => { const [x, z] = wpos(c.col, c.row); mt.makeTranslation(x, heightOf(c) + lift, z); im.setMatrixAt(i, mt); });
        g.add(im);
      };
      if (cls === "lg-path") {
        mk(dotGeo, new T.MeshBasicMaterial({ color: 0x60a5fa }), 0.12);
      } else {
        mk(hexFillGeo, overlayMat(color, op), 0.03);
        mk(hexRingGeo, overlayMat(color, Math.min(1, op * 2.6)), 0.035);
      }
      hlGroup.add(g);
    }
    function moveMarker(mesh, c) {
      mesh.visible = !!c;
      if (!c) return;
      const [x, z] = wpos(c.col, c.row);
      mesh.position.set(x, heightOf(c) + 0.04, z);
    }
    function labelSprite(n) {
      const cv = document.createElement("canvas");
      cv.width = cv.height = 64;
      const x = cv.getContext("2d");
      x.fillStyle = "#1d4ed8"; x.strokeStyle = "#fff"; x.lineWidth = 5;
      x.beginPath(); x.arc(32, 32, 26, 0, Math.PI * 2); x.fill(); x.stroke();
      x.fillStyle = "#fff"; x.font = "bold 30px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
      x.fillText(String(n), 32, 34);
      const sp = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(cv), depthTest: false }));
      sp.scale.set(0.6, 0.6, 1);
      sp.renderOrder = 20;
      return sp;
    }
    function syncPath() {
      if (pathSprite) { scene.remove(pathSprite); pathSprite.material.map.dispose(); pathSprite.material.dispose(); pathSprite = null; }
      moveMarker(goalMesh, pathGoal);
      if (!pathGoal) return;
      pathSprite = labelSprite(pathN);
      const [x, z] = wpos(pathGoal.col, pathGoal.row);
      pathSprite.position.set(x, heightOf(pathGoal) + 0.9, z);
      scene.add(pathSprite);
    }

    // ---------- Minimap ----------
    const MINI_COL = { weizen: "#e8c244", holz: "#2b6b20", schafe: "#a8dc64", lehm: "#c46d3d", stein: "#9aa0a6", eisen: "#626a75", kohle: "#2b2a2e", wueste: "#d8bf84" };
    const toMini = (x, z) => [((x - mB.x) / mB.w) * MINI_W, ((z - mB.z) / mB.h) * MINI_H];
    function drawMini() {
      if (!miniReady) return;
      miniCtx.clearRect(0, 0, MINI_W, MINI_H);
      miniCtx.drawImage(miniOff, 0, 0);
      if (!camera) return;
      // Sichtfeld: Bildschirmecken auf den Boden projizieren
      const ray = new T.Raycaster(), plane = new T.Plane(new T.Vector3(0, 1, 0), -0.25), hit = new T.Vector3();
      const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
        ray.setFromCamera({ x: u, y: v }, camera);
        if (!ray.ray.intersectPlane(plane, hit)) { const d = ray.ray.direction; hit.copy(camera.position).addScaledVector(new T.Vector3(d.x, 0, d.z).normalize(), 200); }
        return toMini(hit.x, hit.z);
      });
      miniCtx.strokeStyle = "rgba(255,255,255,.92)"; miniCtx.lineWidth = 1.5;
      miniCtx.beginPath(); pts.forEach(([a, b], i) => (i ? miniCtx.lineTo(a, b) : miniCtx.moveTo(a, b))); miniCtx.closePath(); miniCtx.stroke();
    }
    let miniDrag = false;
    const panFromMini = (e) => {
      const r = miniCanvas.getBoundingClientRect();
      goal.tx = mB.x + ((e.clientX - r.left) / r.width) * mB.w;
      goal.tz = mB.z + ((e.clientY - r.top) / r.height) * mB.h;
      clampCam();
    };
    miniCanvas.addEventListener("pointerdown", (e) => { if (e.button) return; e.stopPropagation(); miniDrag = true; try { miniCanvas.setPointerCapture(e.pointerId); } catch {} panFromMini(e); });
    miniCanvas.addEventListener("pointermove", (e) => { if (miniDrag) { e.stopPropagation(); panFromMini(e); } });
    miniCanvas.addEventListener("pointerup", () => { miniDrag = false; });
    miniCanvas.addEventListener("pointercancel", () => { miniDrag = false; });

    // ---------- Szene aufbauen ----------
    function applyGfx(first) {
      if (!renderer) return;
      renderer.setPixelRatio(Math.min((window.devicePixelRatio || 1) * gfx.pr, 2.5));
      renderer.shadowMap.enabled = gfx.shadows;
      sun.castShadow = gfx.shadows;
      const sz = gfx.pr >= 2 ? 2048 : 1024;
      if (sun.shadow.mapSize.x !== sz) { sun.shadow.mapSize.set(sz, sz); sun.shadow.map?.dispose(); sun.shadow.map = null; }
      scene.fog.near = 30 * gfx.sicht; scene.fog.far = 95 * gfx.sicht;
      camera.far = 140 * gfx.sicht; camera.updateProjectionMatrix();
      uWave.value = gfx.water ? 1 : 0;
      if (!first) { matCache.forEach((mm) => (mm.needsUpdate = true)); terrainMat.needsUpdate = true; Object.values(MODELS).forEach((md) => (md.mat.needsUpdate = true)); }
      needProps = true;
      resize();
      clampCam();
      needRender = true;
    }
    function initScene(THREE) {
      T = THREE;
      try {
        renderer = new T.WebGLRenderer({ antialias: gfx.pr >= 1, powerPreference: "high-performance" });
      } catch (err) {
        hint.textContent = "3D geht auf diesem Gerät nicht (kein WebGL).";
        return;
      }
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      renderer.domElement.className = "lg3-canvas";
      wrap.append(renderer.domElement);
      scene = new T.Scene();
      scene.background = new T.Color(0x9cc9e6);
      scene.fog = new T.Fog(0x9cc9e6, 30, 95);
      camera = new T.PerspectiveCamera(40, 1, 0.1, 140);
      hemi = new T.HemisphereLight(0xdfefff, 0x4a5a32, 0.55);
      scene.add(hemi);
      sun = new T.DirectionalLight(0xfff1d6, 0.7);
      sun.shadow.camera.left = sun.shadow.camera.bottom = -18;
      sun.shadow.camera.right = sun.shadow.camera.top = 18;
      sun.shadow.camera.near = 1; sun.shadow.camera.far = 80;
      sun.shadow.bias = -0.0008;
      scene.add(sun, sun.target);
      terrainMat = new T.MeshLambertMaterial({ vertexColors: true });
      // Meer + Meeresgrund (Flüsse und Seen liegen tiefer und füllen sich mit demselben Wasser)
      const span = Math.max(maxX, maxZ) + 80;
      seabed = new T.Mesh(new T.PlaneGeometry(span, span), new T.MeshLambertMaterial({ color: 0x1c4b6a }));
      seabed.rotation.x = -Math.PI / 2; seabed.position.set(MID[0], -1.6, MID[1]);
      scene.add(seabed);
      const wg = new T.PlaneGeometry(span, span, 160, 160);
      const wm = new T.MeshPhongMaterial({ color: 0x2f86c0, transparent: true, opacity: 0.78, shininess: 90, specular: 0x9fd8ff, flatShading: true });
      wm.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = uTime; sh.uniforms.uWave = uWave;
        sh.vertexShader = "uniform float uTime; uniform float uWave;\n" + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
          transformed.z += uWave * (sin(position.x * 0.9 + uTime * 1.2) + cos(position.y * 0.7 + uTime * 0.9)) * 0.035;`);
      };
      water = new T.Mesh(wg, wm);
      water.rotation.x = -Math.PI / 2; water.position.set(MID[0], -0.1, MID[1]);
      water.receiveShadow = true;
      scene.add(water);
      buildModels(); geos(); hexGeos();
      hlGroup = new T.Group(); pieceGroup = new T.Group();
      scene.add(hlGroup, pieceGroup);
      hoverMesh = new T.Mesh(hexRingGeo, overlayMat(0xffffff, 0.85)); hoverMesh.visible = false; hoverMesh.renderOrder = 6;
      selMesh = new T.Mesh(hexRingGeo, overlayMat(0xffc107, 0.95)); selMesh.visible = false; selMesh.renderOrder = 7;
      goalMesh = new T.Mesh(new T.TorusGeometry(0.55, 0.06, 6, 32), new T.MeshBasicMaterial({ color: 0x60a5fa }));
      goalMesh.geometry.rotateX(Math.PI / 2); goalMesh.visible = false;
      scene.add(hoverMesh, selMesh, goalMesh);
      applyGfx(true);
      hint.textContent = "Ziehen = bewegen · Rechts ziehen = drehen · Mausrad = zoomen · H = Basis";
      for (const c of hlData.keys()) needHl.add(c);
      needTerrain = needProps = needPieces = true;
      const el = renderer.domElement;
      el.addEventListener("pointerdown", onDown);
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onUp);
      el.addEventListener("pointercancel", onUp);
      el.addEventListener("pointerleave", onLeave);
      el.addEventListener("wheel", onWheel, { passive: false });
      el.addEventListener("contextmenu", (e) => e.preventDefault());
      el.addEventListener("auxclick", (e) => e.preventDefault());
      raf = requestAnimationFrame(frame);
      if (!hw) setTimeout(() => runHwTest(true), 600);
    }

    // ---------- Hardware-Test ----------
    function gpuName() {
      try {
        const gl = renderer.getContext();
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      } catch { return "unbekannt"; }
    }
    function runHwTest(auto) {
      if (!renderer || dead) return;
      const gpu = String(gpuName());
      const cores = navigator.hardwareConcurrency || 4, memGb = navigator.deviceMemory || 4;
      const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
      // Messen mit hohen Einstellungen: echte Renderzeit inkl. GPU (gl.finish wartet auf die Grafikkarte)
      const keep = gfx;
      gfx = { ...PRESETS.hoch };
      applyGfx();
      sync();
      const gl = renderer.getContext();
      const times = [];
      for (let i = 0; i < 14; i++) {
        uTime.value += 0.016;
        const t0 = performance.now();
        renderer.render(scene, camera);
        gl.finish();
        if (i >= 4) times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const ms = times[Math.floor(times.length / 2)];
      let preset = ms < 5 ? "ultra" : ms < 11 ? "hoch" : ms < 22 ? "mittel" : "niedrig";
      if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) preset = "niedrig";
      if ((mobile || memGb <= 2 || cores <= 2) && (preset === "ultra" || preset === "hoch")) preset = "mittel";
      if (preset === "ultra" && (cores < 6 || /intel|uhd|iris|mali|adreno|powervr/i.test(gpu))) preset = "hoch";
      hw = { preset, ms: Math.round(ms * 10) / 10, gpu, cores, memGb, at: Date.now() };
      saveJson(HW_KEY, hw);
      gfx = keep;
      resolveGfx();
      applyGfx();
      if (!gfxPanel.hidden) renderGfxPanel();
      toast(`Hardware-Test: ${PRESETS[preset].name}${gfxCfg.preset === "auto" ? " eingestellt" : " empfohlen"} (${hw.ms} ms pro Bild)`);
    }

    // ---------- Grafik-Panel ----------
    function renderGfxPanel() {
      const cur = gfxCfg.custom || {};
      const val = (k) => (k in cur ? cur[k] : gfx[k]);
      gfxPanel.innerHTML = `<div class="lg3-gfx-head"><b>Grafik</b><button type="button" class="lg-minimap-tog" data-x>×</button></div>
        <label class="lg3-row">Qualität <select data-k="preset">
          <option value="auto">Automatisch${hw ? ` (${PRESETS[hw.preset].name})` : ""}</option>
          ${Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">${p.name}</option>`).join("")}
        </select></label>
        <label class="lg3-row">Schatten <input type="checkbox" data-k="shadows" ${val("shadows") ? "checked" : ""}></label>
        <label class="lg3-row">Animationen <input type="checkbox" data-k="anim" ${val("anim") ? "checked" : ""}></label>
        <label class="lg3-row">Wasser-Effekte <input type="checkbox" data-k="water" ${val("water") ? "checked" : ""}></label>
        <label class="lg3-row">Auflösung <span>${Math.round(val("pr") * 100)} %</span><input type="range" min="0.5" max="2" step="0.25" data-k="pr" value="${val("pr")}"></label>
        <label class="lg3-row">Deko-Dichte <span>${Math.round(val("deko") * 100)} %</span><input type="range" min="0" max="1.6" step="0.1" data-k="deko" value="${val("deko")}"></label>
        <label class="lg3-row">Sichtweite <span>${Math.round(val("sicht") * 100)} %</span><input type="range" min="0.5" max="1.6" step="0.1" data-k="sicht" value="${val("sicht")}"></label>
        <div class="lg3-hw">${hw ? `${esc(hw.gpu)}<br>${hw.cores} Kerne · ${hw.memGb} GB · ${hw.ms} ms/Bild` : "Noch kein Hardware-Test"}</div>
        <div class="lg3-btns"><button type="button" class="lg-cam-btn" data-test>Hardware testen</button><button type="button" class="lg-cam-btn" data-reset>Zurücksetzen</button></div>`;
      gfxPanel.querySelector("[data-k=preset]").value = gfxCfg.preset || "auto";
      gfxPanel.querySelector("[data-x]").onclick = () => { gfxPanel.hidden = true; };
      gfxPanel.querySelector("[data-test]").onclick = () => runHwTest(false);
      gfxPanel.querySelector("[data-reset]").onclick = () => { gfxCfg = { preset: "auto" }; saveJson(GFX_KEY, gfxCfg); resolveGfx(); applyGfx(); renderGfxPanel(); };
      gfxPanel.querySelectorAll("[data-k]").forEach((inp) => {
        inp.oninput = inp.onchange = (e) => {
          const k = inp.dataset.k;
          if (k === "preset") { gfxCfg = { preset: inp.value }; }
          else {
            gfxCfg.custom ??= {};
            gfxCfg.custom[k] = inp.type === "checkbox" ? inp.checked : Number(inp.value);
            const span = inp.parentElement.querySelector("span");
            if (span) span.textContent = `${Math.round(Number(inp.value) * 100)} %`;
            if (e.type === "input" && inp.type === "range") return; // erst beim Loslassen neu aufbauen
          }
          saveJson(GFX_KEY, gfxCfg);
          resolveGfx();
          applyGfx();
          if (k === "preset") renderGfxPanel();
        };
      });
    }
    const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

    camBar.addEventListener("click", (e) => {
      const v = e.target.closest("[data-v]")?.dataset.v;
      if (!v) return;
      if (VIEWS[v]) Object.assign(goal, VIEWS[v]);
      else if (v === "home") emit("home");
      else if (v === "out") goal.dist *= 1.35;
      else if (v === "in") goal.dist /= 1.35;
      else if (v === "gfx") { gfxPanel.hidden = !gfxPanel.hidden; if (!gfxPanel.hidden) renderGfxPanel(); }
      clampCam();
    });

    // ---------- Eingabe ----------
    const ptrs = new Map();
    let drag = null, pinch = null;
    const raycaster = { r: null };
    function cellFromXY(cx, cy) {
      if (!camera) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      const r = (raycaster.r ??= new T.Raycaster());
      r.setFromCamera({ x: ((cx - rect.left) / rect.width) * 2 - 1, y: -((cy - rect.top) / rect.height) * 2 + 1 }, camera);
      // erst grob auf Bodenhöhe, dann mit der echten Feldhöhe nachbessern
      let hit = new T.Vector3(), c = null;
      for (const y of [0.28, null]) {
        const h = y ?? (c ? heightOf(c) : 0.28);
        if (!r.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -h), hit)) return null;
        const p = cellAt(hit.x * R, hit.z * R, m);
        c = p ? cell(p[0], p[1]) : null;
        if (!c) return null;
      }
      return c;
    }
    function setHover(c) {
      if (c === hovered) return;
      hovered = c;
      if (hoverMesh) { moveMarker(hoverMesh, c); needRender = true; }
      emit("hover", c);
    }
    function showTip(e, c) {
      const p = c && [...pieceData.values()].find((x) => !x.gone && x.cell === c);
      const t = p?.title || (c && c.kind === "tile" && visOf(c) ? (shown.get(c.key) === "wueste" ? "Wüste (abgeerntet)" : NAMES[shown.get(c.key) || c.type]) : "");
      tip.hidden = !t;
      if (!t) return;
      tip.textContent = t;
      const o = root.getBoundingClientRect();
      tip.style.left = `${e.clientX - o.left + 14}px`;
      tip.style.top = `${e.clientY - o.top + 14}px`;
    }
    function onDown(e) {
      renderer.domElement.setPointerCapture?.(e.pointerId);
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: goal.dist, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        drag = null;
        return;
      }
      drag = { x: e.clientX, y: e.clientY, btn: e.button, moved: false, rot: e.button === 2 || e.button === 1 || e.shiftKey };
    }
    function onMove(e) {
      if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        goal.dist = pinch.dist * (pinch.d / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)));
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        panBy(mx - pinch.mx, my - pinch.my);
        pinch.mx = mx; pinch.my = my;
        clampCam();
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 5) return;
        if (!drag.moved) { drag.moved = true; document.documentElement.classList.add("lg-dragging"); tip.hidden = true; }
        drag.x = e.clientX; drag.y = e.clientY;
        if (drag.rot) { goal.yaw -= dx * 0.008; goal.pitch += dy * 0.006; cam.yaw = goal.yaw; }
        else { panBy(dx, dy); cam.tx = goal.tx; cam.tz = goal.tz; }
        clampCam();
        return;
      }
      const c = cellFromXY(e.clientX, e.clientY);
      setHover(c);
      if (e.pointerType === "mouse") showTip(e, c);
    }
    function panBy(dx, dy) {
      const k = (goal.dist * 0.0021) * (900 / Math.max(400, W.h));
      const s = Math.sin(goal.yaw), co = Math.cos(goal.yaw);
      goal.tx -= (dx * co + dy * s * 1) * k;
      goal.tz -= (-dx * s + dy * co) * k;
    }
    function onUp(e) {
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      document.documentElement.classList.remove("lg-dragging");
      const d = drag;
      drag = null;
      if (!d || d.moved) return;
      const c = cellFromXY(e.clientX, e.clientY);
      if (!c) return;
      if (d.btn === 2) emit("context", c, e);
      else if (d.btn === 0) emit("click", c, e);
    }
    function onLeave() { if (!drag) { setHover(null); tip.hidden = true; } }
    function onWheel(e) {
      e.preventDefault();
      goal.dist *= Math.pow(1.0018, e.deltaY * (e.deltaMode === 1 ? 30 : 1));
      clampCam();
    }
    function onKey(e) {
      if (!root.isConnected || e.target.closest?.("input, textarea, select, [contenteditable]") || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      // Das Spiel nutzt Pfeile/WASD/Q/E zum Gruppen-Bewegen: nur reagieren, wenn es die Taste nicht nimmt
      setTimeout(() => {
        if (e.defaultPrevented) return;
        const step = 45;
        if (k === "arrowleft") panBy(step, 0); else if (k === "arrowright") panBy(-step, 0);
        else if (k === "arrowup") panBy(0, step); else if (k === "arrowdown") panBy(0, -step);
        else if (k === "q") goal.yaw += 0.35; else if (k === "e") goal.yaw -= 0.35;
        else if (k === "h") emit("home");
        else return;
        clampCam();
      });
    }
    document.addEventListener("keydown", onKey);

    // ---------- Schleife ----------
    function resize() {
      if (!renderer) return;
      const r = wrap.getBoundingClientRect();
      if (!r.width || !r.height) return;
      W.w = r.width; W.h = r.height;
      renderer.setSize(r.width, r.height, false);
      camera.aspect = r.width / r.height;
      camera.updateProjectionMatrix();
      needRender = true;
    }
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    function sync() {
      if (needTerrain) { for (const ch of chunks.values()) if (ch.dirty || !ch.mesh) buildChunk(ch); needTerrain = false; needColors = false; needRender = true; }
      if (needColors) { for (const ch of chunks.values()) if (ch.mesh) colorChunk(ch); needColors = false; needRender = true; }
      if (needPieces) { syncPieces(); needPieces = false; needRender = true; }
      if (needProps) { rebuildProps(); needProps = false; needRender = true; }
      if (needHl.size) { for (const c of needHl) syncHl(c); needHl.clear(); needRender = true; }
      if (pathDirty) { syncPath(); pathDirty = false; needRender = true; }
      if (selDirty) { moveMarker(selMesh, selected); selDirty = false; needRender = true; }
    }
    let pathDirty = false, selDirty = false, miniTick = 0;
    function frame(t) {
      if (dead) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (t - (last || t)) / 1000);
      last = t;
      sync();
      // weich zur Wunschkamera gleiten
      const f = 1 - Math.pow(0.0001, dt);
      let moving = false;
      for (const k of ["tx", "tz", "dist", "yaw", "pitch"]) {
        const d = goal[k] - cam[k];
        if (Math.abs(d) > 1e-4) { cam[k] += d * f; moving = true; } else cam[k] = goal[k];
      }
      if (gfx.anim) { uTime.value += dt; needRender = true; }
      if (!moving && !needRender) return;
      const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
      camera.position.set(cam.tx + Math.sin(cam.yaw) * cp * cam.dist, 0.3 + sp * cam.dist, cam.tz + Math.cos(cam.yaw) * cp * cam.dist);
      camera.lookAt(cam.tx, 0.3, cam.tz);
      // Sonne folgt dem Blickpunkt, damit der Schatten-Ausschnitt immer passt
      const sr = Math.max(12, Math.min(40, cam.dist * 0.9));
      sun.position.set(cam.tx + 14, 26, cam.tz + 8);
      sun.target.position.set(cam.tx, 0, cam.tz);
      if (sun.shadow.camera.right !== sr) {
        sun.shadow.camera.left = sun.shadow.camera.bottom = -sr;
        sun.shadow.camera.right = sun.shadow.camera.top = sr;
        sun.shadow.camera.updateProjectionMatrix();
      }
      selMesh.scale.setScalar(1 + Math.sin(t / 220) * 0.04);
      goalMesh.rotation.y = t / 900;
      if (gfx.anim) {
        for (const g of pieceGroup.children) {
          if (g.userData.unit) g.position.y = (g.userData.y0 ??= g.position.y) + Math.abs(Math.sin(uTime.value * 2 + g.userData.ph)) * 0.025;
          g.traverse((o) => {
            if (o.userData.smoke !== undefined) { const s = (uTime.value * 0.4 + o.userData.smoke * 0.5) % 1; o.position.y = 1.05 + s * 0.6; o.scale.setScalar(0.08 + s * 0.12); }
            if (o.userData.shield) o.rotation.y = uTime.value;
          });
        }
      }
      renderer.render(scene, camera);
      needRender = false;
      if (++miniTick % 6 === 0 || moving) drawMini();
      if (menuWatch) menuWatch();
    }
    let menuWatch = null;

    loadThree().then((THREE) => { if (!dead) { initScene(THREE); resize(); } }).catch(() => { hint.textContent = "3D konnte nicht geladen werden."; });

    const fakeLayer = document.createElementNS("http://www.w3.org/2000/svg", "g");
    return {
      is3d: true,
      svg,
      cells,
      cell,
      mapId: "simon",
      mapKey: `${m.key}:3d`,
      starts: m.starts || null,
      cols: m.cols,
      rows: m.rows,
      iso: true,
      tilt: 0.58,
      setIso() {},
      neighbors: nbCells,
      center: (c) => center(c.col, c.row),
      layer: () => fakeLayer,
      focus(c, rel = 4.5) {
        if (!c) return;
        [goal.tx, goal.tz] = wpos(c.col, c.row);
        goal.dist = Math.max(8, 60 / rel);
        clampCam();
      },
      on(type, cb) {
        (listeners[type] ??= []).push(cb);
        return () => { listeners[type] = listeners[type].filter((x) => x !== cb); };
      },
      get selected() { return selected; },
      select(c) { if (selected !== (c || null)) { selected = c || null; selDirty = true; } },
      highlight(list, cls = "lg-hl") {
        const prev = hlData.get(cls) || [];
        const next = list || [];
        if (prev.length === next.length && prev.every((x, i) => x === next[i])) return;
        hlData.set(cls, [...next]);
        needHl.add(cls);
      },
      pathLabel(c, n) {
        if (c === pathGoal && n === pathN) return;
        pathGoal = c || null; pathN = n || 0; pathDirty = true;
      },
      // Bildschirm-Rechteck einer Figur (für das Gebäude-Menü)
      rectOf(id) {
        const p = pieceData.get(id);
        if (!p || !camera) return null;
        const [x, z] = wpos(p.cell.col, p.cell.row);
        const v = new T.Vector3(x, heightOf(p.cell) + 0.4, z).project(camera);
        const r = renderer.domElement.getBoundingClientRect();
        const sx = r.left + ((v.x + 1) / 2) * r.width, sy = r.top + ((1 - v.y) / 2) * r.height;
        const s = Math.max(18, 600 / cam.dist);
        return { left: sx - s, right: sx + s, top: sy - s, bottom: sy + s, width: s * 2, height: s * 2 };
      },
      // Figuren: game.js räumt jedes Mal ab und stellt neu hin – gebaut wird nur, was sich wirklich ändert
      place(c, markup, id = c.key, opts = null) {
        const el = document.createElementNS("http://www.w3.org/2000/svg", "g");
        const title = /<title>([\s\S]*?)<\/title>/.exec(markup || "")?.[1]?.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"') || "";
        const info = { ...(opts?.piece || { kind: "hut" }) };
        if (info.links) info.links = info.links.map((n) => ({ col: n.col, row: n.row }));
        const old = pieceData.get(id);
        const occ = !old || old.cell !== c;
        pieceData.set(id, { ...(old || {}), cell: c, info, el, title, shrouded: !!opts?.shrouded, gone: false });
        if (occ) needProps = true;
        needPieces = true;
        return el;
      },
      remove(id) {
        const p = pieceData.get(id);
        if (p) { p.gone = true; needPieces = true; }
      },
      retile(c, type) {
        const t = type || c.type;
        if ((shown.get(c.key) || c.type) === t) return;
        shown.set(c.key, t);
        const ch = chunks.get(chunkOf(c));
        ch.dirty = true;
        // Nachbar-Chunks wegen gemeinsamer Kanten mit neu bauen
        for (const n of nbCells(c)) chunks.get(chunkOf(n)).dirty = true;
        needTerrain = needProps = true;
      },
      setFog(vis) {
        const a = vis ? Uint8Array.from(vis) : null;
        if ((!a && !fogArr) || (a && fogArr && a.length === fogArr.length && a.every((v, i) => v === fogArr[i]))) return;
        fogArr = a;
        needColors = needProps = true;
      },
      updateMinimap(info) {
        const ctx = miniOffCtx;
        ctx.fillStyle = "#163d5c";
        ctx.fillRect(0, 0, MINI_W, MINI_H);
        const vis = info?.vis || null, tileType = info?.tileType || null;
        const cw = Math.max(1.8, (1.5 / mB.w) * MINI_W + 0.5), chh = Math.max(1.8, (SQ3 / mB.h) * MINI_H + 0.5);
        for (const c of cells.values()) {
          const v = vis ? vis[c.col * m.rows + c.row] : 2;
          const [x, z] = wpos(c.col, c.row);
          const [mx, my] = toMini(x, z);
          if (v === 0) ctx.fillStyle = "#0e141d";
          else {
            let col = wet.has(c.key) ? "#3b92c7" : "#6f9b41";
            if (c.kind === "tile") col = MINI_COL[tileType ? tileType(c, v) : c.type] || col;
            ctx.fillStyle = col;
          }
          ctx.fillRect(mx - cw / 2, my - chh / 2, cw, chh);
          if (v === 1) { ctx.fillStyle = "rgba(12,18,28,.52)"; ctx.fillRect(mx - cw / 2, my - chh / 2, cw, chh); }
        }
        for (const d of info?.dots || []) {
          const [x, z] = wpos(d.col, d.row);
          const [mx, my] = toMini(x, z);
          ctx.globalAlpha = d.shrouded ? 0.55 : 1;
          ctx.fillStyle = d.color;
          ctx.beginPath(); ctx.arc(mx, my, d.big ? 2.8 : 2, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#fff"; ctx.lineWidth = 0.7; ctx.stroke();
        }
        ctx.globalAlpha = 1;
        miniReady = true;
        drawMini();
      },
      destroy() {
        dead = true;
        cancelAnimationFrame(raf);
        ro.disconnect();
        document.removeEventListener("keydown", onKey);
        document.documentElement.classList.remove("lg-dragging");
        if (renderer) {
          scene.traverse((o) => { o.geometry?.dispose?.(); });
          matCache.forEach((mm) => mm.dispose());
          renderer.dispose();
          renderer.forceContextLoss?.();
        }
        root.classList.remove("lg-board-root", "lg-simon-board", "lg3-root");
        wrap.remove(); hint.remove(); tip.remove(); toastBox.remove(); miniWrap.remove(); camBar.remove(); gfxPanel.remove();
      },
    };
  }

  window.LucaBoard3D = { create };
})();
