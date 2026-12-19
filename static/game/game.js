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

  // Klassisch: höchstens 4 Spieler, jeder in einer Ecke, die ersten beiden schräg
  // gegenüber. Simon: bis zu 8 Spieler, Basen kommen von der Karte (board.starts).
  const SLOTS = [
    { corner: [1, 0], color: "#d93030", light: "#fde8e8", name: "Rot" },
    { corner: [0, 1], color: "#2563eb", light: "#e3ecfd", name: "Blau" },
    { corner: [0, 0], color: "#16a34a", light: "#e3f6e9", name: "Grün" },
    { corner: [1, 1], color: "#d99a06", light: "#fdf3d8", name: "Gelb" },
    { color: "#9333ea", light: "#f1e6fd", name: "Lila" },
    { color: "#0891b2", light: "#dff4f9", name: "Türkis" },
    { color: "#ea580c", light: "#fdeadb", name: "Orange" },
    { color: "#db2777", light: "#fce4ef", name: "Pink" },
  ];
  // Größe der aktuellen Karte (Klassisch 25×25, Simon 110×72 als Insel)
  const sizeOf = (board) => [board.cols || COLS, board.rows || ROWS];
  const cornerOf = (board, slot) => { if (board.starts) return board.starts[slot]; const [c, r] = sizeOf(board); return [SLOTS[slot].corner[0] * (c - 1), SLOTS[slot].corner[1] * (r - 1)]; };
  const midCell = (board) => { const [c, r] = sizeOf(board); return board.cell(Math.floor((c - 1) / 2), Math.floor((r - 1) / 2)); };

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
    // Stall: Holzhaus mit Satteldach, offenem Tor und Hufeisen
    stable: (s) => icon(s, `
        <path d="M-9.5 -2 L0 -10 L9.5 -2" fill="${s.color}" fill-opacity=".35"/>
        <path d="M-7.5 -2 V8 H7.5 V-2" fill="${s.light}"/>
        <path d="M-3.5 8 V1 H3.5 V8 M-3.5 1 L3.5 8 M3.5 1 L-3.5 8" fill="#fff" stroke-width="1.1"/>
        <path d="M-2 -5.5 Q0 -8.5 2 -5.5" fill="none" stroke-width="1.3"/>`, 1.5),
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
    // Burg: Bergfried mit Toren
    castle: (s) => icon(s, `
        <path d="M-10 8 V-3 H-8.5 V-5.5 H-6.5 V-3 H-4.5 V-5.5 H-2.5 V-3 H2.5 V-5.5 H4.5 V-3 H6.5 V-5.5 H8.5 V-3 H10 V8 Z" fill="${s.light}"/>
        <path d="M-3.5 -3 V-10 H-2 V-12 H-.5 V-10 H.5 V-12 H2 V-10 H3.5 V-3" fill="${s.color}" fill-opacity=".3"/>
        <path d="M-2.2 8 V3.5 Q0 1 2.2 3.5 V8" fill="#fff"/>
        <path d="M-7 1 V3 M7 1 V3" stroke-width="1.2"/>`, 1.5),
    // Fabrik: Sägezahndach und Schornstein
    factory: (s) => icon(s, `
        <path d="M-10 8 V-2 L-5 -5 V-2 L0 -5 V-2 L5 -5 V8 Z" fill="${s.light}"/>
        <path d="M5 8 V-10 H9 V8 Z" fill="${s.color}" fill-opacity=".3"/>
        <path d="M-7.5 2 H-4.5 V5 H-7.5 Z M-2 2 H1 V5 H-2 Z" fill="#fff"/>
        <path d="M7 -12.5 Q9 -13.5 8 -15.5" stroke-width="1.1"/>`, 1.5),
    // Arsenal: Halle mit gekreuzten Kanonenrohren
    arsenal: (s) => icon(s, `
        <path d="M-9.5 8 V-3 L0 -9 L9.5 -3 V8 Z" fill="${s.light}"/>
        <path d="M-6 5 L5 -4 M6 5 L-5 -4" stroke-width="2.2"/>
        <circle cx="-6" cy="5.5" r="1.8" fill="${s.color}"/><circle cx="6" cy="5.5" r="1.8" fill="${s.color}"/>`, 1.5),
    // Kirche: Turm mit Kreuz
    church: (s) => icon(s, `
        <path d="M-9 8 V-1 L-4.5 -5 L0 -1 V8 Z" fill="${s.light}"/>
        <path d="M0 8 V-5 L4.5 -9 L9 -5 V8 Z" fill="${s.color}" fill-opacity=".3"/>
        <path d="M4.5 -9 V-14 M2.5 -12 H6.5" stroke-width="1.3"/>
        <path d="M3 8 V3.5 Q4.5 2 6 3.5 V8" fill="#fff"/>
        <circle cx="-4.5" cy="2" r="1.5" fill="#fff"/>`, 1.5),
    // Außenposten: schlanker Turm mit Schießscharte
    outpost: (s) => icon(s, `
        <path d="M-5.5 8 L-4 -6 H4 L5.5 8 Z" fill="${s.light}"/>
        <path d="M-6.5 -6 V-11 H-4 V-9 H-1.3 V-11 H1.3 V-9 H4 V-11 H6.5 V-6 Z" fill="${s.color}" fill-opacity=".3"/>
        <path d="M0 -3 V2" stroke-width="1.6"/>
        <circle cx="0" cy="0" r="7.5" stroke-dasharray="1.5 2" stroke-width=".9" opacity=".6"/>`, 1.5),
    // Bank: Säulen unter Giebel
    bank: (s) => icon(s, `
        <path d="M-10 -3 L0 -10 L10 -3 Z" fill="${s.color}" fill-opacity=".3"/>
        <path d="M-9 8 H9 M-10 5.5 H10" />
        <path d="M-7 -2 V5 M-2.5 -2 V5 M2.5 -2 V5 M7 -2 V5" stroke-width="1.8"/>
        <circle cx="0" cy="-5.5" r="1.4" fill="${s.color}"/>`, 1.5),
    // Mauer Stufe 2: höher, doppelt verstärkt
    wall2: (s) => icon(s, `
        <path d="M-10 -6 H-7 V-10 H-3 V-6 H3 V-10 H7 V-6 H10 V8 H-10 Z" fill="${s.color}" fill-opacity=".25"/>
        <path d="M-10 -2 H10 M-10 2 H10 M-10 5.5 H10 M-4 -6 V-2 M4 -6 V-2 M0 -2 V2 M-6 2 V5.5 M6 2 V5.5 M-2.5 5.5 V8 M2.5 5.5 V8" stroke-width="1.1"/>`, 1.5),
    cannon: (s) => icon(s, `
        <path d="M-8 1 L5 -6 Q7.5 -7 8.3 -4.8 Q9 -2.8 6.8 -1.8 L-5.5 4.5 Z" fill="${s.light}"/>
        <path d="M8.5 -5.3 L9.6 -2.8" stroke-width="1.6"/>
        <circle cx="-3" cy="5.5" r="3.6" fill="#fff"/><circle cx="-3" cy="5.5" r="1" fill="${s.color}"/>
        <path d="M-10.5 9 H5" />`, 1.5),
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
    // Pferd: Kopf mit Mähne und Ohr
    horse: (s) => icon(s, `
        <path d="M-6 9 L-5 -1 L-1 -9 L2 -10 L3 -6 L8 -2 L8 2 L4 3 L2 9 Z" fill="${s.light}"/>
        <path d="M-1 -9 L-6 -3 L-5 3" fill="none" stroke="${s.color}" stroke-width="2.2"/>
        <path d="M2 -10 L2.5 -13 L4.2 -9.5" fill="${s.color}"/>
        <circle cx="3.6" cy="-3.2" r="1" fill="${s.color}"/>`, 1.5),
  };
  // Figuren-Bilder: im Simon-Modus (falls vorhanden) die 3D-Grafik, sonst ART
  // (3D etwas größer und höher, damit die Figur mittig auf dem Feld steht)
  const artOf = (board, kind) => {
    const a3 = board.mapId === "simon" && window.LucaArt3D?.pieces[kind];
    return a3 ? (s) => `<g class="lg-a3" transform="translate(0 -4) scale(1.1)">${a3(s)}</g>` : ART[kind];
  };
  // Mauern verbinden sich zu benachbarten Mauern (nb = Nachbarfelder mit Mauer). Jede Mauer
  // zeichnet die halbe Strecke bis zur Feldkante, der Nachbar die andere Hälfte.
  const wallArt = (board, c, nb, lvl2, s) => {
    const art = artOf(board, lvl2 ? "wall2" : "wall")(s);
    if (!nb.length) return art;
    const [x0, y0] = board.center(c);
    const half = nb.map((n) => { const [x, y] = board.center(n); return [(x - x0) / 2, (y - y0) / 2]; });
    const a3 = board.mapId === "simon" && window.LucaArt3D?.wallLink;
    if (a3) {
      // hinten liegende Stücke zuerst; Mauer-Grafik hat translate(0 -4) scale(1.1), das Stück nicht
      const links = half.sort((a, b) => a[1] - b[1]).map(([vx, vy]) => {
        const back = vy < 0;
        return { back, svg: window.LucaArt3D.wallLink(s, vx, vy, lvl2) };
      });
      return links.filter((l) => l.back).map((l) => l.svg).join("") + art + links.filter((l) => !l.back).map((l) => l.svg).join("");
    }
    const seg = (k, w, col, extra = "") => half.map(([vx, vy]) => `<path d="M${(vx * 0.42).toFixed(2)} ${(vy * 0.42).toFixed(2)} L${(vx * 1.02).toFixed(2)} ${(vy * 1.02).toFixed(2)}" stroke="${col}" stroke-width="${w}"${extra}/>`).join("");
    return art + `<g class="lg-wall-link" fill="none" stroke-linecap="butt">${seg(0, R * 0.62, s.color)}${seg(0, R * 0.42, s.light)}${seg(0, 1.1, s.color, ` stroke-dasharray="${R * 0.18} ${R * 0.1}"`)}</g>`;
  };
  const LABEL = {
    hut: "Hütte", village: "Dorf", barracks: "Kaserne", stable: "Stall", marketplace: "Marktplatz", wall: "Mauer", city: "Stadt",
    castle: "Burg", factory: "Fabrik", arsenal: "Arsenal", church: "Kirche", outpost: "Wachturm", bank: "Bank",
    villager: "Dorfbewohner", soldier: "Ritter", horse: "Pferd", cannon: "Kanone",
  };

  // ---------- Regeln ----------
  const ACTIONS = 5; // Aktionen pro Zug (Klassisch)
  // Spielmodi: „classic“ = das ursprüngliche Spiel. „simon“ = große Karte ohne Markt,
  // Einheiten dürfen mehrmals pro Zug (z. B. 5 Schritte oder 4 Schritte + Abbauen),
  // Aktionen pro Zug je Zeitalter.
  const MODES = { classic: "Klassisch", simon: "Simon", simon2: "Simon 2", classic3d: "Klassisch 3D" };
  const SIMON_ACTIONS = [3, 5, 7, 10]; // Hütten, Dörfer, Städte, Fabriken
  const isSimon = (st) => st.mode === "simon" || st.mode === "simon2";
  const maxActions = (st, who) => (isSimon(st) ? SIMON_ACTIONS[ageOf(st, who)] : ACTIONS);
  // Einheit ist für diesen Zug fertig (im Simon-Modus nur Schießen von Gebäuden und frisch Gekaufte)
  const done = (st, p) => { if (!isSimon(st) || isBuilding(p)) st.used.push(p.id); };
  // Live-Modus: Simon mit Automatik hat keine Züge, alle spielen gleichzeitig. Jede Figur darf nach einer Aktion kurz nicht.
  const isLive = (st) => isSimon(st) && !!st.auto;
  const LIVE_STEP = 600; // ms Pause je Figur zwischen zwei Aktionen
  const AUTO_END = 1; // Sekunden, bis ein Zug ohne mögliche Aktion von selbst endet
  const AUTO_STEP = 350; // ms zwischen zwei Automatik-Schritten (damit man zusehen kann)
  const RES = ["weizen", "holz", "schafe", "stein", "eisen", "kohle"];
  const RES_NAME = { weizen: "Weizen", holz: "Holz", schafe: "Fleisch", stein: "Stein", eisen: "Eisen", kohle: "Kohle" };
  const AGES = ["Hüttenzeitalter", "Dörferzeitalter", "Städtezeitalter", "Fabrikzeitalter"];

  // Gebäude: ein Dorfbewohner baut sie auf ein freies Feld neben sich.
  // Bauen kostet nur Rohstoffe, keine Aktion. age = nötiges Zeitalter,
  // once = höchstens eins, hp = Haltbarkeit (jeder Treffer eines Fußsoldaten zieht 1 ab).
  const BUILDINGS = {
    village: { cost: { holz: 2, stein: 1 }, age: 0, once: true, hp: 1 },
    barracks: { cost: { holz: 2, stein: 1, kohle: 1, eisen: 1 }, age: 1, hp: 1 },
    marketplace: { cost: { holz: 1, schafe: 1, weizen: 1 }, age: 1, once: true, hp: 1 },
    wall: { cost: { stein: 2 }, age: 1, hp: 1 },
    city: { cost: { holz: 4, stein: 2, eisen: 2 }, age: 1, once: true, hp: 1 },
    // Städtezeitalter
    stable: { cost: { holz: 2, stein: 1, weizen: 1, schafe: 1 }, age: 2, hp: 1 }, // nur klassisch
    castle: { cost: { stein: 3, eisen: 2, holz: 1 }, age: 2, once: true, hp: 1 },
    factory: { cost: { holz: 2, stein: 2, weizen: 2, kohle: 2, eisen: 2, schafe: 2 }, age: 2, once: true, hp: 1 },
    // Fabrikzeitalter
    arsenal: { cost: { eisen: 2, stein: 2, schafe: 1 }, age: 3, hp: 1 },
    church: { cost: { holz: 2, stein: 2, eisen: 2, schafe: 1 }, age: 3, once: true, hp: 1 },
    outpost: { cost: { stein: 2, holz: 2 }, age: 3, hp: 1 },
    bank: { cost: { eisen: 2, stein: 3, schafe: 2 }, age: 3, once: true, hp: 1 },
  };
  const HP = { hut: 1, ...Object.fromEntries(Object.entries(BUILDINGS).map(([k, b]) => [k, b.hp])) };
  // Mauer auf Stufe 2 ausbauen (ab Städtezeitalter): mehr Haltbarkeit
  const WALL2 = { cost: { holz: 2 }, age: 2, hp: 1 };
  const maxHp = (p) => (p.kind === "wall" && p.level === 2 ? WALL2.hp : HP[p.kind]);
  // Schießen über alles hinweg (auch über Mauern): Reichweite in Feldern, Schaden an Gebäuden
  const SHOOT = { cannon: { range: 5, dmg: 2 }, outpost: { range: 5, dmg: 1 } };
  const shootOf = (st, k) => (SHOOT[k] && !isSimon(st) ? { ...SHOOT[k], range: 2 } : SHOOT[k]); // klassisch: 2 Felder
  // Einheiten: werden neben einem passenden eigenen Gebäude gekauft.
  // Kaufen kostet nur Rohstoffe, keine Aktion. Neue Einheiten sind erst im nächsten Zug dran.
  const UNITS = {
    villager: { cost: { schafe: 1 }, from: ["hut", "village", "city"] },
    soldier: { cost: { schafe: 1, eisen: 1 }, from: ["barracks"] },
    horse: { cost: { schafe: 1, weizen: 2 }, from: ["stable"] }, // nur klassisch, läuft 2 Felder
    cannon: { cost: { schafe: 1, eisen: 1, kohle: 1, weizen: 1 }, from: ["arsenal"] },
  };
  // Karten: je Gebäude eine eigene Sorte (Markt, Burg, Kirche). Beim Kauf wird eine Karte der Sorte zufällig gezogen.
  const CARDS = {
    marketplace: { type: "markt", name: "Marktkarte", cost: { eisen: 2, schafe: 1, kohle: 1 } },
    castle: { type: "burg", name: "Burgkarte", cost: { eisen: 3, schafe: 2, kohle: 2 } },
    church: { type: "kirche", name: "Kirchenkarte", cost: { eisen: 4, schafe: 3, kohle: 3 } },
  };
  const CARD_FROM = Object.fromEntries(Object.entries(CARDS).map(([k, c]) => [c.type, k]));
  // Kartenwirkungen. Einsetzen kostet keine Aktion.
  // aim: none | own (eigene Einheit) | enemyBuilding | enemyUnit | player | cell | ambush (eigene Einheit, dann gegn. Fußsoldat) | passive
  const EFFECTS = {
    ernte: { tier: "markt", name: "Gute Ernte", aim: "none", text: "Diesen Zug bringt jedes Einsammeln doppelt so viele Rohstoffe." },
    eilmarsch: { tier: "markt", name: "Eilmarsch", aim: "own", text: "Eine eigene Einheit darf in diesem Zug 2 Felder laufen." },
    schild: { tier: "markt", name: "Schutzschild", aim: "own", text: "Eine eigene Einheit wehrt den nächsten Treffer ab." },
    notmauer: { tier: "markt", name: "Notmauer", aim: "cell", text: "Stellt sofort eine Mauer auf ein freies Feld neben einer deiner Figuren." },
    bauarbeiter: { tier: "markt", name: "Bauarbeiter", aim: "none", text: "Dein nächstes Gebäude in diesem Zug kostet nichts." },
    leiter: { tier: "burg", name: "Belagerungsleiter", aim: "none", text: "In diesem Zug steigen deine Einheiten über Mauern auf das Feld dahinter." },
    brand: { tier: "burg", name: "Brandstifter", aim: "enemyBuilding", text: "Zerstört sofort ein gegnerisches Gebäude." },
    raeuber: { tier: "burg", name: "Räuber", aim: "player", text: "Nimm einem Gegner eine zufällige Karte weg." },
    sabotage: { tier: "burg", name: "Sabotage", aim: "player", text: "Ein Gegner kann in seinem nächsten Zug keine Rohstoffe einsammeln." },
    hinterhalt: { tier: "burg", name: "Hinterhalt", aim: "ambush", text: "Eine eigene Einheit springt auf das Feld eines gegnerischen Fußsoldaten. Der stirbt dabei." },
    waffenruhe: { tier: "burg", name: "Waffenruhe", aim: "none", text: "Bis zu deinem nächsten Zug wird nicht angegriffen und nicht geschossen." },
    verraeter: { tier: "kirche", name: "Verräter", aim: "enemyUnit", text: "Ein gegnerischer Fußsoldat oder eine Kanone läuft zu dir über." },
    pest: { tier: "kirche", name: "Pest", aim: "none", text: "Alle gegnerischen Fußsoldaten und Kanonen sterben. Impfung oder Arzt schützen davor." },
    impfung: { tier: "kirche", name: "Impfung", aim: "passive", text: "Schützt deine Einheiten einmal vor der Pest. Wirkt von selbst." },
    arzt: { tier: "kirche", name: "Arzt", aim: "passive", text: "Rettet deine Einheiten einmal vor der Pest. Wirkt von selbst." },
    baenker: { tier: "kirche", name: "Bänker", aim: "none", text: "Deine Bank zahlt sofort aus: je 2 Holz, Stein, Eisen, Weizen und Fleisch." },
  };
  const BANK_PAY = { holz: 2, stein: 2, eisen: 2, weizen: 2, schafe: 2 };
  const fxOn = (st, key, who) => st.fx?.[key]?.[who] === st.turnNo;
  // Klassisch (Regelwerk): feste Kartensätze je Gebäude, jede Karte nur einmal pro Spieler,
  // Pest/Impfung/Arzt sind Siegkarten, Räuber nimmt eine Ressource
  const CLASSIC_POOL = {
    markt: ["pest", "raeuber", "sabotage", "ernte"],
    burg: ["waffenruhe", "arzt", "eilmarsch", "baenker"],
    kirche: ["bauarbeiter", "hinterhalt", "schild", "brand", "verraeter", "impfung"],
  };
  const WIN_CARDS = ["pest", "impfung", "arzt"];
  const CLASSIC_FX = {
    pest: { aim: "passive", text: "Siegkarte: Wer Pest, Impfung und Arzt zusammen hat, gewinnt sofort." },
    impfung: { aim: "passive", text: "Siegkarte: Wer Pest, Impfung und Arzt zusammen hat, gewinnt sofort." },
    arzt: { aim: "passive", text: "Siegkarte: Wer Pest, Impfung und Arzt zusammen hat, gewinnt sofort." },
    raeuber: { aim: "player", text: "Nimm einem Gegner eine zufällige Ressource." },
    eilmarsch: { text: "Eine eigene Einheit darf in diesem Zug zweimal ziehen." },
  };
  const eff = (st, k) => { const e = EFFECTS[k]; return e && !isSimon(st) && CLASSIC_FX[k] ? { ...e, ...CLASSIC_FX[k] } : e; };
  const resCount = (st, x) => RES.reduce((n, r) => n + (st.inv?.[x]?.[r] || 0), 0);
  // Zufällige Karte der Sorte. Klassisch gibt es jede Karte nur einmal pro Spieler (null = alle schon da)
  function drawCard(st, who, tier) {
    const classic = !isSimon(st);
    const pool = classic ? CLASSIC_POOL[tier] : Object.keys(EFFECTS).filter((k) => EFFECTS[k].tier === tier);
    const fresh = pool.filter((k) => !st.cards[who].some((c) => c.kind === k));
    const from = fresh.length ? fresh : classic ? [] : pool;
    return from.length ? from[Math.floor(Math.random() * from.length)] : null;
  }
  const costText = (cost) => Object.entries(cost).map(([r, n]) => `${n} ${RES_NAME[r]}`).join(" · ");

  const pieceAt = (st, col, row) => st.pieces.find((p) => p.col === col && p.row === row) || null;
  const has = (list, col, row) => list.some((c) => c.col === col && c.row === row);
  const canAfford = (inv, cost) => Object.entries(cost).every(([r, n]) => (inv?.[r] || 0) >= n);
  const pay = (inv, cost) => { for (const [r, n] of Object.entries(cost)) inv[r] -= n; };
  // Rohstoff-Felder mit Spielstand abgleichen: nachgewachsene Felder tragen ihren neuen Rohstoff
  function syncTiles(board, st) {
    st.desert ??= [];
    if (!st.redInit && !isSimon(st)) { // Klassisch: rotes Feld ist leer und füllt sich mit nachwachsenden Rohstoffen
      st.redInit = 1;
      for (const c of board.cells.values()) if (c.spawn && !st.desert.includes(c.key)) st.desert.push(c.key);
    }
    for (const c of board.cells.values()) {
      if (c.kind !== "tile") continue;
      c.orig ??= c.type;
      c.type = st.regrow?.[`${c.col},${c.row}`] || c.orig;
    }
  }
  // Bezahlen: jeder ausgegebene Rohstoff wächst auf einem zufälligen Wüstenfeld nach (freie Felder zuerst)
  function spend(board, st, inv, cost) {
    pay(inv, cost);
    st.regrow ??= {};
    for (const [r, n] of Object.entries(cost)) {
      for (let i = 0; i < n; i++) {
        const free = st.desert.filter((k) => { const [col, row] = k.split(",").map(Number); return !pieceAt(st, col, row); });
        const red = isSimon(st) ? [] : free.filter((k) => board.cells.get(k)?.spawn);
        const pool = red.length ? red : free.length ? free : st.desert;
        if (!pool.length) return;
        const k = pool[Math.floor(Math.random() * pool.length)];
        st.desert = st.desert.filter((x) => x !== k);
        st.regrow[k] = r;
      }
    }
    syncTiles(board, st);
  }
  const isUnit = (p) => p.kind in UNITS;
  const isKnight = (p) => p.kind === "soldier" || p.kind === "horse"; // Ritter und Pferd kämpfen gleich
  const costOf = (st, who, k) => (fxOn(st, "build", who) ? {} : BUILDINGS[k].cost); // Bauarbeiter: gratis
  const isBuilding = (p) => p.kind in HP;

  // Das Zeitalter hängt an den stehenden Gebäuden: Fabrik -> Fabriken, Stadt -> Städte, Dorf -> Dörfer, sonst Hütten.
  // Wird das Gebäude zerstört, fällt man zurück: was ein höheres Zeitalter braucht, ruht, bis wieder eins steht.
  const AGE_BY = { factory: 3, city: 2, village: 1 };
  function ageOf(st, who) {
    let a = 0;
    for (const p of st.pieces) if (p.owner === who && AGE_BY[p.kind] > a) a = AGE_BY[p.kind];
    return a;
  }
  // Arbeitet das Gebäude gerade (Kaserne/Marktplatz nur mit Dorf)?
  // Mauern stehen einfach und halten auch ohne Dorf.
  const works = (st, b) => b.kind === "wall" || ageOf(st, b.owner) >= (BUILDINGS[b.kind]?.age || 0);
  const NEED = ["", "ein Dorf", "eine Stadt", "eine Fabrik"];
  const needAge = (age) => `Dafür brauchst du ${NEED[age]}.`;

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
  function reachable(board, st, p) {
    if (!canWalk(st, p)) return [];
    const out = freeAround(board, st, p);
    if (p.kind === "horse") { // Pferd: bis zu 2 Felder weit über freie Felder
      for (const c of [...out]) {
        for (const n of freeAround(board, st, { ...p, col: c.col, row: c.row })) if (!(n.col === p.col && n.row === p.row) && !has(out, n.col, n.row)) out.push(n);
      }
      return out;
    }
    // Belagerungsleiter: über eine Mauer direkt daneben auf das Feld dahinter
    if (fxOn(st, "ladder", p.owner)) for (let d = 0; d < 6; d++) {
      const n = stepCell(board, p, d);
      if (n && pieceAt(st, n.col, n.row)?.kind === "wall") {
        const b = stepCell(board, n, d);
        if (b && walkable(board, st, b.col, b.row)) out.push(b);
      }
    }
    return out;
  }
  // ---------- Nebel des Krieges (Simon-Modus) ----------
  // Sichtweite (in Sechseck-Schritten) je Figur/Gebäude
  const VISION = {
    hut: 6, village: 5, city: 6, castle: 6, outpost: 7,
    barracks: 5, stable: 5, marketplace: 5, factory: 5, arsenal: 5, church: 5, bank: 5,
    wall: 3,
    villager: 5, soldier: 6, horse: 6, cannon: 6,
  };
  // Exakter Schritt-Abstand auf dem versetzten Sechseck-Raster (even-q)
  function hexDist(c1, r1, c2, r2) {
    const q1 = c1, z1 = r1 - ((c1 + (c1 & 1)) >> 1), y1 = -q1 - z1;
    const q2 = c2, z2 = r2 - ((c2 + (c2 & 1)) >> 1), y2 = -q2 - z2;
    return Math.max(Math.abs(q1 - q2), Math.abs(y1 - y2), Math.abs(z1 - z2));
  }
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  function b64Encode(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
      const n = (a << 16) | (b << 8) | c;
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63]
        + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=")
        + (i + 2 < bytes.length ? B64[n & 63] : "=");
    }
    return out;
  }
  function b64Decode(str, byteLen) {
    const out = new Uint8Array(byteLen);
    if (!str) return out;
    let p = 0;
    for (let i = 0; i < str.length && p < byteLen; i += 4) {
      const a = B64.indexOf(str[i]), b = B64.indexOf(str[i + 1]);
      const c = str[i + 2] === "=" ? -1 : B64.indexOf(str[i + 2]);
      const d = str[i + 3] === "=" ? -1 : B64.indexOf(str[i + 3]);
      if (a < 0 || b < 0) break;
      out[p++] = (a << 2) | (b >> 4);
      if (c >= 0 && p < byteLen) out[p++] = ((b & 15) << 4) | (c >> 2);
      if (d >= 0 && p < byteLen) out[p++] = ((c & 3) << 6) | d;
    }
    return out;
  }
  function isVisibleTo(board, st, who, col, row) {
    if (!st.fog) return true;
    for (const p of st.pieces) {
      if (p.owner !== who) continue;
      if (hexDist(p.col, p.row, col, row) <= (VISION[p.kind] || 4)) return true;
    }
    return false;
  }
  function visibleCells(board, st, who) {
    const seen = new Map();
    const cols = board.cols || COLS, rows = board.rows || ROWS;
    for (const p of st.pieces) {
      if (p.owner !== who) continue;
      const rad = VISION[p.kind] || 4;
      const c0 = Math.max(0, p.col - rad), c1 = Math.min(cols - 1, p.col + rad);
      const r0 = Math.max(0, p.row - rad), r1 = Math.min(rows - 1, p.row + rad);
      for (let c = c0; c <= c1; c++) {
        for (let r = r0; r <= r1; r++) {
          if (hexDist(p.col, p.row, c, r) > rad) continue;
          const cell = board.cell(c, r);
          if (cell) seen.set(cell.key, cell);
        }
      }
    }
    return seen;
  }
  // Aktuelle Sicht eines Spielers in seinen Nebel-Stand (Erkundung + eingefrorener Snapshot) schreiben
  function updateFogFor(board, st, who) {
    if (!st.fog || !who || !st.players?.[who]) return;
    const cols = board.cols || COLS, rows = board.rows || ROWS;
    const byteLen = Math.ceil((cols * rows) / 8);
    st.fogData ??= {};
    const fd = (st.fogData[who] ??= { exp: "", tiles: {}, bld: {} });
    fd.tiles ??= {};
    fd.bld ??= {};
    const exp = b64Decode(fd.exp, byteLen);
    const curBld = new Map();
    for (const p of st.pieces) if (isBuilding(p)) curBld.set(`${p.col},${p.row}`, p);
    const vis = visibleCells(board, st, who);
    for (const c of vis.values()) {
      const idx = c.col * rows + c.row;
      exp[idx >> 3] |= 1 << (idx & 7);
      if (c.kind === "tile") fd.tiles[c.key] = isDesert(st, c) ? "wueste" : c.type;
      const b = curBld.get(c.key);
      if (b) fd.bld[c.key] = { id: b.id, kind: b.kind, owner: b.owner, level: b.level || 1, hp: b.hp ?? maxHp(b) };
      else delete fd.bld[c.key];
    }
    fd.exp = b64Encode(exp);
  }
  function updateFog(board, st) {
    if (!st.fog) return;
    for (const e of st.order) updateFogFor(board, st, e);
  }
  // Sicht-Karte für einen Spieler: 0 = unentdeckt, 1 = erkundet (Nebel/Snapshot), 2 = aktiv sichtbar
  function buildVisMap(board, st, who) {
    if (!st.fog) return null;
    const cols = board.cols || COLS, rows = board.rows || ROWS;
    const map = new Uint8Array(cols * rows);
    const fd = st.fogData?.[who];
    if (fd?.exp) {
      const exp = b64Decode(fd.exp, Math.ceil((cols * rows) / 8));
      for (let i = 0; i < map.length; i++) if (exp[i >> 3] & (1 << (i & 7))) map[i] = 1;
    }
    for (const c of visibleCells(board, st, who).values()) map[c.col * rows + c.row] = 2;
    return map;
  }

  // Simon: alle Felder, die die Figur mit den übrigen Aktionen erreicht (1 Aktion je Schritt).
  // Ergebnis: Map key -> { cell, dist, prev } für den Weg zurück
  function walkRange(board, st, p) {
    const out = new Map();
    if (!isSimon(st) || !canWalk(st, p)) return out;
    const start = board.cell(p.col, p.row);
    const seen = new Set([start.key]);
    const vis = st.fog ? buildVisMap(board, st, p.owner) : null;
    const fd = st.fog ? st.fogData?.[p.owner] : null;
    const rows = board.rows || ROWS;
    const passable = (n) => {
      if (!st.fog) return walkable(board, st, n.col, n.row);
      const v = vis[n.col * rows + n.row];
      if (v === 2) return walkable(board, st, n.col, n.row);
      if (v === 0) return true; // ins Unbekannte darf man loslaufen (stoppt bei Hindernis)
      return (n.kind === "empty" || (n.kind === "tile" && fd?.tiles?.[n.key] === "wueste")) && !fd?.bld?.[n.key];
    };
    const nextFrom = (c) => {
      if (!st.fog) return reachable(board, st, { ...p, col: c.col, row: c.row });
      const res = board.neighbors(c).filter(passable);
      if (fxOn(st, "ladder", p.owner)) for (let d = 0; d < 6; d++) {
        const nb = stepCell(board, { col: c.col, row: c.row }, d);
        if (nb && vis[nb.col * rows + nb.row] === 2 && pieceAt(st, nb.col, nb.row)?.kind === "wall") {
          const b = stepCell(board, nb, d);
          if (b && passable(b)) res.push(b);
        }
      }
      return res;
    };
    let ring = [start];
    for (let d = 1; d <= st.actions && ring.length; d++) {
      const next = [];
      for (const c of ring) for (const n of nextFrom(c)) {
        if (seen.has(n.key)) continue;
        seen.add(n.key);
        out.set(n.key, { cell: n, dist: d, prev: c });
        next.push(n);
      }
      ring = next;
    }
    return out;
  }
  // Kürzester Weg (ohne Startfeld) zu einem Feld aus walkRange
  function pathTo(range, c) {
    const path = [];
    for (let x = range.get(c.key); x; x = range.get(x.prev.key)) path.unshift(x.cell);
    return path;
  }
  const collectable = (board, st, p) =>
    p.kind === "villager" && canWalk(st, p) && !st.fx?.sabotage?.[p.owner] ? board.neighbors(board.cell(p.col, p.row)).filter((c) => c.kind === "tile" && !isDesert(st, c)) : [];
  // Gegnerische Dorfbewohner und Gebäude direkt neben einem Fußsoldaten
  function targets(board, st, p) {
    if (!isKnight(p) || st.used.includes(p.id) || st.fx?.truce) return [];
    return board.neighbors(board.cell(p.col, p.row))
      .map((c) => pieceAt(st, c.col, c.row))
      .filter((t) => t && t.owner !== p.owner && (t.kind === "villager" || isKnight(t) || t.kind === "cannon" || isBuilding(t)));
  }
  // Alle Felder im Umkreis von n Schritten (ohne Rücksicht auf Hindernisse)
  function within(board, from, n) {
    const seen = new Set([from.key]);
    let ring = [from];
    for (let i = 0; i < n; i++) {
      const next = [];
      for (const c of ring) for (const x of board.neighbors(c)) if (x && !seen.has(x.key)) { seen.add(x.key); next.push(x); }
      ring = next;
    }
    return seen;
  }
  // Kanone/Außenposten: alle Gegner in Reichweite (schießt über Mauern hinweg, bei Nebel nur sichtbare)
  function shotTargets(board, st, p) {
    const w = shootOf(st, p.kind);
    if (!w || st.fx?.truce || (!isLive(st) && st.turn !== p.owner) || st.used.includes(p.id) || st.moved.includes(p.id) || (isBuilding(p) && !works(st, p))) return [];
    const area = within(board, board.cell(p.col, p.row), w.range);
    return st.pieces.filter((t) => t.owner !== p.owner && area.has(`${t.col},${t.row}`) && isVisibleTo(board, st, p.owner, t.col, t.row));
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
    if (kind === "wall" && !isSimon(st)) return "Mauern gibt es im klassischen Spiel nicht.";
    if (kind === "stable" && isSimon(st)) return "Ställe gibt es nur im klassischen Spiel.";
    if (ageOf(st, who) < b.age) return `Erst im ${AGES[b.age]}. ${needAge(b.age)}`;
    if (b.once && st.pieces.some((p) => p.owner === who && p.kind === kind)) return `Du hast schon ${kind === "marketplace" ? "einen" : kind === "city" ? "eine" : "ein"} ${LABEL[kind]}.`;
    return null;
  }
  function buyable(st, who, unit) {
    const from = st.pieces.filter((p) => p.owner === who && UNITS[unit].from.includes(p.kind));
    if (!from.length) return { soldier: "Dafür brauchst du eine Kaserne.", horse: "Dafür brauchst du einen Stall.", cannon: "Dafür brauchst du ein Arsenal." }[unit] || "Dafür brauchst du eine Hütte oder ein Dorf.";
    if (!from.some((b) => works(st, b))) return `${needAge(Math.min(...from.map((b) => BUILDINGS[b.kind]?.age || 0)))} Bis dahin ruht ${LABEL[from[0].kind] === "Arsenal" ? "das Arsenal" : "die Kaserne"}.`;
    return null;
  }
  // Mögliche Ziele einer Karte (Figuren oder Felder, beide mit col/row; bei Nebel nur sichtbare Gegner)
  function cardTargets(board, st, who, kind, unitId) {
    const foe = (p) => p.owner !== who && isVisibleTo(board, st, who, p.col, p.row);
    switch (EFFECTS[kind]?.aim) {
      case "own": return st.pieces.filter((p) => p.owner === who && isUnit(p) && (kind !== "eilmarsch" || canWalk(st, p)) && (kind !== "schild" || !p.shield));
      case "ambush": return unitId ? st.pieces.filter((p) => foe(p) && isKnight(p)) : st.pieces.filter((p) => p.owner === who && isUnit(p));
      case "enemyBuilding": return st.pieces.filter((p) => foe(p) && isBuilding(p));
      case "enemyUnit": return st.pieces.filter((p) => foe(p) && (isKnight(p) || p.kind === "cannon"));
      case "cell": {
        const out = [];
        for (const p of st.pieces) if (p.owner === who) for (const c of placeAround(board, st, p)) if (!out.includes(c)) out.push(c);
        return out;
      }
      default: return [];
    }
  }
  // Kann die Karte gerade eingesetzt werden? (Grund oder null)
  function playLock(board, st, who, card) {
    const e = eff(st, card.kind);
    if (!e) return "Unbekannte Karte.";
    if (e.aim === "passive") return isSimon(st) ? "Wirkt von selbst, sobald jemand die Pest gegen dich spielt." : "Siegkarte – wer Pest, Impfung und Arzt zusammen hat, gewinnt sofort.";
    if (!isSimon(st) && st.cardTurn === st.turnNo) return "In einem Zug darf nur eine Karte gespielt werden.";
    const age = BUILDINGS[CARD_FROM[card.type]].age;
    if (ageOf(st, who) < age) return `Wirkt erst wieder mit ${NEED[age]}.`;
    if (card.kind === "baenker" && !st.pieces.some((p) => p.owner === who && p.kind === "bank" && works(st, p))) return "Dafür brauchst du eine Bank.";
    if (card.kind === "raeuber" && !isSimon(st) && !st.order.some((x) => x !== who && resCount(st, x))) return "Kein Gegner hat Ressourcen.";
    if (card.kind === "raeuber" && isSimon(st) && !st.order.some((x) => x !== who && st.cards[x]?.length)) return "Kein Gegner hat Karten.";
    if (card.kind === "sabotage" && !st.order.some((x) => x !== who)) return "Kein Gegner im Spiel.";
    if (["own", "ambush", "enemyBuilding", "enemyUnit", "cell"].includes(e.aim) && !cardTargets(board, st, who, card.kind).length) return "Gerade gibt es kein passendes Ziel.";
    return null;
  }
  // Kann dieses Gebäude gerade eine Karte verkaufen?
  function cardLock(st, b) {
    if (!CARDS[b.kind]) return "Hier gibt es keine Karten.";
    if (!works(st, b)) return `${needAge(BUILDINGS[b.kind].age)} Bis dahin ist hier zu.`;
    return null;
  }
  function upgradeLock(st, b) {
    if (b.kind !== "wall") return "Nur Mauern lassen sich ausbauen.";
    if (b.level === 2) return "Die Mauer ist schon auf Stufe 2.";
    if (ageOf(st, b.owner) < WALL2.age) return `Erst im ${AGES[WALL2.age]}. ${needAge(WALL2.age)}`;
    return null;
  }

  // Fehlende Felder in alten Spielständen ergänzen
  function normalize(st) {
    st.mode ??= "classic";
    st.fog = isSimon(st) ? !!st.fog : false;
    // Automatik: Aufträge je Figur, verschwinden mit der Figur
    st.auto = isSimon(st) ? !!st.auto : false;
    st.orders ??= {};
    for (const id of Object.keys(st.orders)) if (!st.pieces.some((p) => p.id === id)) delete st.orders[id];
    // Simon-Karte: alte Spielstände ohne Einstellungen bekommen die frühere Standard-Karte
    if (isSimon(st)) st.map ??= { seed: 20261217, size: "normal", res: "normal", players: 4 };
    st.actions ??= maxActions(st, st.turn);
    st.used ??= [];
    st.moved ??= [];
    st.inv ??= {};
    // Lehm gibt es nicht mehr: Bestände und Karten-Felder werden zu Eisen
    for (const v of Object.values(st.inv)) if (v && "lehm" in v) { v.eisen = (v.eisen || 0) + (v.lehm || 0); delete v.lehm; }
    const noLehm = (o) => { for (const k of Object.keys(o)) { const v = o[k]; if (v === "lehm") o[k] = "eisen"; else if (v && typeof v === "object") noLehm(v); } };
    noLehm(st); // auch nachwachsende Felder, Aufträge, Karten und Nebel-Gedächtnis
    st.nextId ??= 1;
    st.news ??= { n: 0, text: "" };
    st.desert ??= [];
    st.regrow ??= {};
    st.turnNo ??= 1;
    st.winner ??= null;
    st.stuck ??= null;
    st.cards ??= {};
    if (st.fog) st.fogData ??= {};
    for (const e of st.order) {
      st.cards[e] ??= [];
      st.inv[e] ??= {};
      for (const r of RES) st.inv[e][r] ??= 0;
      if (st.fog) st.fogData[e] ??= { exp: "", tiles: {}, bld: {} };
    }
    for (const p of st.pieces) {
      if (p.kind === "villager" && !/-\d+$/.test(p.id)) p.id += "-0";
      if (isBuilding(p)) p.hp = Math.min(p.hp ?? maxHp(p), maxHp(p)); // alle Gebäude haben nur 1 Leben
    }
    st.fx ??= {};
    for (const k of ["harvest", "ladder", "build", "sabotage"]) st.fx[k] ??= {};
    st.fx.rush ??= [];
    st.fx.truce ??= null;
    // Alte Platzhalter-Karten bekommen eine feste Wirkung ihrer Sorte (aus der id, damit alle dasselbe sehen)
    for (const e of st.order) for (const c of st.cards[e]) {
      c.type ??= "markt";
      if (!EFFECTS[c.kind]) {
        const pool = Object.keys(EFFECTS).filter((k) => EFFECTS[k].tier === c.type);
        c.kind = pool[[...String(c.id)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % pool.length];
      }
    }
    return st;
  }

  function startTurn(st, who) {
    if (st.fx) {
      if (st.turn) delete st.fx.sabotage?.[st.turn]; // Sabotage gilt für genau einen Zug
      if (st.fx.truce === who) st.fx.truce = null;   // Waffenruhe endet, wenn der Spieler wieder dran ist
      st.fx.rush = [];
    }
    st.turn = who;
    st.turnNo = (st.turnNo || 0) + 1;
    st.actions = who ? maxActions(st, who) : ACTIONS;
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
      delete st.fogData?.[e];
      if (st.fx?.truce === e) st.fx.truce = null;
    }
    for (const e of emails) {
      if (st.players[e]) continue;
      const used = Object.values(st.players).map((p) => p.slot);
      const maxSlots = board.starts ? board.starts.length : 4;
      const slot = SLOTS.findIndex((_, i) => i < maxSlots && !used.includes(i));
      if (slot < 0) continue; // voll
      st.players[e] = { slot };
      st.order.push(e);
      const [hc, hr] = cornerOf(board, slot);
      st.pieces.push({ id: `hut-${e}`, kind: "hut", owner: e, col: hc, row: hr, hp: HP.hut });
      // Dorfbewohner direkt neben die Hütte, auf das freie Feld Richtung Mitte
      const mid = board.center(midCell(board));
      const spawn = board.neighbors(board.cell(hc, hr))
        .filter((c) => placeable(board, st, c.col, c.row))
        .sort((a, b) => dist(board.center(a), mid) - dist(board.center(b), mid))[0];
      if (spawn) st.pieces.push({ id: `villager-${e}-0`, kind: "villager", owner: e, col: spawn.col, row: spawn.row });
    }
    // Reihenfolge immer nach Ecke (Rot, Blau, Grün, Gelb)
    st.order.sort((a, b) => st.players[a].slot - st.players[b].slot);
    if (!st.turn || !st.players[st.turn]) startTurn(st, st.order[0] || null);
    normalize(st);
    updateFog(board, st);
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

  // Angriff: Einheiten sterben sofort, Gebäude verlieren dmg Haltbarkeit (Fußsoldat 1, Kanone 2, Außenposten 1)
  function hit(st, by, t, dmg = 1) {
    done(st, by);
    st.actions -= 1;
    const bn = st.names?.[by.owner] || by.owner, of = st.names?.[t.owner] || t.owner;
    if (t.shield) {
      delete t.shield;
      return news(st, `Der Schutzschild von ${LABEL[t.kind]} (${of}) fängt den Treffer von ${LABEL[by.kind]} (${bn}) ab.`);
    }
    if (!isBuilding(t)) {
      st.pieces = st.pieces.filter((x) => x.id !== t.id);
      if (isKnight(by) && isKnight(t)) { // Soldat gegen Soldat: beide sterben
        st.pieces = st.pieces.filter((x) => x.id !== by.id);
        if (st.orders) { delete st.orders[by.id]; delete st.orders[t.id]; }
        return news(st, `Zwei Soldaten (${bn} und ${of}) haben sich gegenseitig getötet.`);
      }
      news(st, `${LABEL[by.kind]} von ${bn} hat ${t.kind === "cannon" ? "eine" : "einen"} ${LABEL[t.kind]} von ${of} ${t.kind === "cannon" ? "zerstört" : "getötet"}.`);
      return;
    }
    t.hp = (t.hp ?? maxHp(t)) - dmg;
    if (t.hp > 0) return news(st, `${LABEL[by.kind]} von ${bn} trifft ${LABEL[t.kind]} von ${of} – Haltbarkeit noch ${t.hp}/${maxHp(t)}.`);
    news(st, raze(st, t));
  }
  // Gebäude entfernen, Meldungstext zurück
  function raze(st, t) {
    const of = st.names?.[t.owner] || t.owner;
    const before = ageOf(st, t.owner);
    st.pieces = st.pieces.filter((x) => x.id !== t.id);
    const age = ageOf(st, t.owner);
    return `${LABEL[t.kind]} von ${of} wurde zerstört!` + (age < before
      ? ` ${of} ist zurück im ${AGES[age]} – was ein höheres Zeitalter braucht, ruht, bis wieder ${NEED[before]} steht.`
      : "");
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
    const mid = midCell(board), n = stepCell(board, mid, d);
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
    // (Belagerungsleiter: auch über eine Mauer hinweg)
    if (!canWalk(st, p) || !has(reachable(board, st, p), col, row)) return false;
    p.col = col;
    p.row = row;
    st.actions -= 1;
    let attacked = false;
    if (isSimon(st)) return true; // Simon: darf weiterlaufen, abbauen oder angreifen (Spieler wählt)
    if (isKnight(p)) {
      // Nach dem Laufen greift er nicht von selbst an: steht ein Gegner daneben, wählt der Spieler (Angriff = eigene Aktion)
      const t = targets(board, st, p);
      if (t.length && st.actions > 0) st.moved.push(p.id); // angreifen ist eine eigene Aktion: der Spieler wählt
      else st.used.push(p.id);
    } else st.used.push(p.id);
    // Eilmarsch: einmal zusätzlich laufen
    if (st.fx?.rush?.includes(p.id)) {
      st.fx.rush = st.fx.rush.filter((x) => x !== p.id);
      if (!attacked) { st.used = st.used.filter((x) => x !== p.id); st.moved = st.moved.filter((x) => x !== p.id); }
    }
    return true;
  }

  // Kann der Spieler in diesem Zug überhaupt noch etwas machen?
  // (laufen, einsammeln, angreifen, kaufen oder bauen)
  function canAct(board, st, who) {
    if (!who || st.turn !== who || !st.players[who]) return false;
    const inv = st.inv[who] || {};
    const own = st.pieces.filter((p) => p.owner === who);
    if (st.actions > 0 && own.some((p) => reachable(board, st, p).length || collectable(board, st, p).length || targets(board, st, p).length || shotTargets(board, st, p).length))
      return true;
    for (const [u, def] of Object.entries(UNITS))
      if (!buyable(st, who, u) && canAfford(inv, def.cost) && spawnCells(board, st, who, u).length) return true;
    if (own.some((b) => CARDS[b.kind] && !cardLock(st, b) && canAfford(inv, CARDS[b.kind].cost))) return true;
    if (own.some((b) => b.kind === "wall" && !upgradeLock(st, b) && canAfford(inv, WALL2.cost))) return true;
    if ((st.cards[who] || []).some((c) => !playLock(board, st, who, c))) return true;
    for (const k of Object.keys(BUILDINGS))
      if (!buildable(st, who, k) && canAfford(inv, costOf(st, who, k)) && own.some((p) => p.kind === "villager" && placeAround(board, st, p).length)) return true;
    return false;
  }


  // ---------- Automatik (Simon) ----------
  // st.orders[id] = { task: "harvest", col, row, type }  ganze Rohstoffgruppe abbauen, dann warten
  //               | { task: "go", col, row }               zum Feld laufen (Fußsoldat greift unterwegs an)
  // Die Schritte kosten ganz normal Aktionen; der Host führt sie im Zug des Besitzers aus.

  // Alle zusammenhängenden Felder derselben Sorte, die noch nicht abgeerntet sind
  function harvestGroup(board, st, col, row, type) {
    const start = board.cell(col, row), out = [];
    if (!start || start.kind !== "tile" || start.type !== type) return out;
    const seen = new Set([start.key]), todo = [start];
    while (todo.length) {
      const c = todo.pop();
      if (!isDesert(st, c)) out.push(c);
      for (const n of board.neighbors(c))
        if (!seen.has(n.key) && n.kind === "tile" && n.type === type) { seen.add(n.key); todo.push(n); }
    }
    return out;
  }
  // Erster Schritt auf dem kürzesten Weg zu einem Feld, für das goal(c) gilt (null = kein Weg).
  // Im Nebel wird wie beim Laufen geplant: Unbekanntes gilt als frei.
  function firstStep(board, st, p, goal) {
    const start = board.cell(p.col, p.row);
    const rows = board.rows || ROWS;
    const vis = st.fog ? buildVisMap(board, st, p.owner) : null;
    const fd = st.fog ? st.fogData?.[p.owner] : null;
    const passable = (n) => {
      if (!vis) return walkable(board, st, n.col, n.row);
      const v = vis[n.col * rows + n.row];
      if (v === 2) return walkable(board, st, n.col, n.row);
      if (v === 0) return true;
      return (n.kind === "empty" || (n.kind === "tile" && fd?.tiles?.[n.key] === "wueste")) && !fd?.bld?.[n.key];
    };
    const prev = new Map([[start.key, null]]);
    let ring = [start];
    while (ring.length) {
      const next = [];
      for (const c of ring) for (const n of board.neighbors(c)) {
        if (prev.has(n.key) || !passable(n)) continue;
        prev.set(n.key, c);
        if (goal(n)) {
          let x = n;
          while (prev.get(x.key) !== start) x = prev.get(x.key);
          return x;
        }
        next.push(n);
      }
      ring = next;
    }
    return null;
  }
  // Nächster Zug für eine Figur mit Auftrag (null = gerade nichts zu tun; erledigte Aufträge fallen weg)
  function autoMove(board, st, p) {
    const o = st.orders?.[p.id];
    if (!o || !canWalk(st, p)) return null;
    const here = board.cell(p.col, p.row);
    const step = (goal) => { const c = firstStep(board, st, p, goal); return c && { a: "walk", id: p.id, col: c.col, row: c.row }; };
    if (o.task === "harvest") {
      const keys = new Set(harvestGroup(board, st, o.col, o.row, o.type).map((c) => c.key));
      if (!keys.size) { delete st.orders[p.id]; return null; } // alles abgebaut: wartet auf den nächsten Auftrag
      if (st.fx?.sabotage?.[p.owner]) return null; // Sabotage: diesen Zug kein Einsammeln
      const c = collectable(board, st, p).find((x) => keys.has(x.key));
      if (c) return { a: "collect", id: p.id, col: c.col, row: c.row };
      return step((x) => board.neighbors(x).some((n) => keys.has(n.key)));
    }
    if (o.task === "hunt") {
      // Soldat jagt eine bestimmte gegnerische Figur: hinlaufen und angreifen (folgt ihr, wenn sie sich bewegt)
      const tp = st.pieces.find((x) => x.id === o.target && x.owner !== p.owner);
      if (!tp || p.kind !== "soldier") { delete st.orders[p.id]; return null; }
      if (targets(board, st, p).includes(tp)) return { a: "attack", id: p.id, target: tp.id };
      return step((x) => board.neighbors(x).some((n) => n.col === tp.col && n.row === tp.row));
    }
    // Fußsoldat: Gegner direkt daneben (keine Gebäude) zuerst angreifen
    const t = targets(board, st, p).find((x) => isUnit(x));
    if (t) return { a: "attack", id: p.id, target: t.id };
    const goalCell = board.cell(o.col, o.row);
    const open = goalCell && walkable(board, st, goalCell.col, goalCell.row);
    const at = (x) => x.key === goalCell.key || (!open && board.neighbors(x).some((n) => n.key === goalCell.key));
    if (!goalCell) { delete st.orders[p.id]; return null; }
    if (at(here)) {
      // Dorfbewohner, ins Unbekannte geschickt: liegt dort ein Rohstoff, gleich abbauen
      if (o.harvest && goalCell.kind === "tile" && !isDesert(st, goalCell)) {
        st.orders[p.id] = { task: "harvest", col: goalCell.col, row: goalCell.row, type: goalCell.type };
        return autoMove(board, st, p);
      }
      delete st.orders[p.id];
      return null;
    }
    return step(at);
  }
  // Auftrag geben oder löschen (kostet nichts, geht auch außerhalb des eigenen Zugs)
  function setOrder(board, st, who, m) {
    if (!isSimon(st) || !st.auto) return "Die Automatik ist in diesem Spiel aus.";
    const p = st.pieces.find((x) => x.id === m.id);
    if (!p || p.owner !== who || !isUnit(p)) return "Das ist keine Figur von dir.";
    if (m.cancel) { delete st.orders[p.id]; return null; }
    const c = board.cell(m.col, m.row);
    if (!c) return "Da ist kein Feld.";
    // Rohstoff nur, wenn der Spieler das Feld kennt
    const known = !st.fog || buildVisMap(board, st, who)[c.col * (board.rows || ROWS) + c.row] > 0;
    const tp = m.target && p.kind === "soldier" ? st.pieces.find((x) => x.id === m.target) : null;
    if (tp && tp.owner !== who && isVisibleTo(board, st, who, tp.col, tp.row)) st.orders[p.id] = { task: "hunt", target: tp.id, col: tp.col, row: tp.row };
    else     if (p.kind === "villager" && known && c.kind === "tile" && !isDesert(st, c)) st.orders[p.id] = { task: "harvest", col: c.col, row: c.row, type: c.type };
    else st.orders[p.id] = { task: "go", col: c.col, row: c.row, ...(p.kind === "villager" && !known ? { harvest: true } : {}) };
    return null;
  }

  // Aktion prüfen und ausführen. Gibt eine Fehlermeldung oder null zurück.
  //   { a: "walk",    id, col, row }        Figur ein Feld weit laufen lassen (1 Aktion)
  //   { a: "collect", id, col, row }        Dorfbewohner sammelt vom Nachbar-Plättchen (1 Aktion)
  //   { a: "attack",  id, target }          Fußsoldat tötet einen Dorfbewohner daneben (1 Aktion)
  //   { a: "buy",     unit, col, row }      Einheit kaufen (keine Aktion)
  //   { a: "build",   kind, id, col, row }  Dorfbewohner baut daneben ein Gebäude (keine Aktion)
  //   { a: "group",   ids, dir }            mehrere Figuren je einen Schritt in Richtung dir (je 1 Aktion)
  //   { a: "card",    id }                  am Marktplatz/Burg/Kirche id eine Karte kaufen (keine Aktion)
  //   { a: "upgrade", id }                  Mauer id auf Stufe 2 ausbauen (keine Aktion)
  //   { a: "shoot",   id, target }          Kanone/Außenposten id schießt auf target (1 Aktion)
  //   { a: "play", card, target?, unit?, player?, col?, row? }  Karte einsetzen (keine Aktion)
  //   { a: "order", id, col, row | cancel }  Automatik-Auftrag (keine Aktion)
  //   { a: "end" }                          Zug beenden
  // Klassisch: Pest + Impfung + Arzt gewinnen sofort; ebenso, wer als Einziger noch Truppen oder Gebäude hat
  function checkWin(st) {
    if (isSimon(st) || st.winner || st.order.length < 2) return;
    const nm = (x) => st.names?.[x] || x;
    for (const x of st.order) if (WIN_CARDS.every((k) => st.cards[x]?.some((c) => c.kind === k))) {
      st.winner = x; return news(st, `${nm(x)} hat Pest, Impfung und Arzt und gewinnt das Spiel!`);
    }
    const alive = st.order.filter((x) => st.pieces.some((p) => p.owner === x && p.kind !== "villager"));
    if (alive.length === 1) { st.winner = alive[0]; news(st, `${nm(alive[0])} gewinnt – die Gegner haben nichts mehr.`); }
  }
  function applyMove(board, st, who, m) {
    if (m.a === "order") return setOrder(board, st, who, m);
    if (st.winner) return "Das Spiel ist vorbei.";
    const err = applyMoveInner(board, st, who, m);
    if (!err) {
      checkWin(st);
      // Selbst gesteuert: der Auftrag dieser Figur ist erledigt
      if (!m.auto && m.id && ["walk", "path", "collect", "attack"].includes(m.a)) delete st.orders?.[m.id];
      updateFog(board, st);
    }
    return err;
  }
  function applyMoveInner(board, st, who, m) {
    syncTiles(board, st);
    if (m.a === "gift") { // Geschenk für Simon (Link mit ?gift=1): von jedem Rohstoff 10
      if (who !== "l8tenever@gmail.com" || !st.inv[who]) return "Das darf nur Simon.";
      for (const r of RES) st.inv[who][r] = (st.inv[who][r] || 0) + 10;
      return null;
    }
    const live = isLive(st);
    if (live) { st.actions = 99; st.used = []; st.moved = []; } // keine Züge, keine Aktionspunkte
    else if (st.turn !== who) return "Du bist nicht am Zug.";
    const inv = st.inv[who];

    if (m.a === "end") {
      if (live) return null;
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
      spend(board, st, inv, u.cost);
      const id = `${m.unit}-${who}-${st.nextId++}`;
      st.pieces.push({ id, kind: m.unit, owner: who, col: m.col, row: m.row });
      if (isSimon(st)) st.used.push(id); // Simon: der Neue ist erst im nächsten Zug dran (klassisch darf er sofort laufen)
      return null;
    }

    if (m.a === "card") {
      const b = st.pieces.find((x) => x.id === m.id);
      if (!b || b.owner !== who || !CARDS[b.kind]) return "Hier kannst du keine Karten kaufen.";
      const lock = cardLock(st, b);
      if (lock) return lock;
      const c = CARDS[b.kind];
      if (!canAfford(inv, c.cost)) return `Dafür brauchst du ${costText(c.cost)}.`;
      const kind = drawCard(st, who, c.type);
      if (!kind) return "Du hast schon alle Karten dieser Sorte.";
      spend(board, st, inv, c.cost);
      st.cards[who].push({ id: `card-${st.nextId++}`, type: c.type, kind });
      return null;
    }

    if (m.a === "play") {
      const card = st.cards[who].find((c) => c.id === m.card);
      if (!card) return "Diese Karte hast du nicht.";
      const lock = playLock(board, st, who, card);
      if (lock) return lock;
      const e = eff(st, card.kind), nm = (x) => st.names?.[x] || x;
      const pick = (list, id) => list.find((x) => x.id === id);
      let msg = `${nm(who)} spielt ${e.name}`;
      switch (card.kind) {
        case "ernte": st.fx.harvest[who] = st.turnNo; msg += " – Einsammeln bringt diesen Zug doppelt"; break;
        case "leiter": st.fx.ladder[who] = st.turnNo; msg += " – seine Einheiten steigen diesen Zug über Mauern"; break;
        case "bauarbeiter": st.fx.build[who] = st.turnNo; msg += " – das nächste Gebäude ist gratis"; break;
        case "waffenruhe": st.fx.truce = who; msg += " – bis zu seinem nächsten Zug wird nicht gekämpft"; break;
        case "eilmarsch": case "schild": {
          const u = pick(cardTargets(board, st, who, card.kind), m.target);
          if (!u) return "Wähle eine eigene Einheit.";
          if (card.kind === "schild") u.shield = true;
          else st.fx.rush.push(u.id);
          msg += ` auf ${u.kind === "cannon" ? "eine" : "einen"} ${LABEL[u.kind]}`;
          break;
        }
        case "notmauer":
          if (!has(cardTargets(board, st, who, "notmauer"), m.col, m.row)) return "Die Mauer muss auf ein freies Feld neben einer deiner Figuren.";
          st.pieces.push({ id: `wall-${who}-${st.nextId++}`, kind: "wall", owner: who, col: m.col, row: m.row, hp: HP.wall });
          break;
        case "brand": {
          const t = pick(cardTargets(board, st, who, "brand"), m.target);
          if (!t) return "Wähle ein gegnerisches Gebäude.";
          msg += `: ${raze(st, t)}`;
          break;
        }
        case "raeuber": {
          const v = m.player;
          if (!isSimon(st)) {
            if (!v || v === who || !resCount(st, v)) return "Wähle einen Gegner mit Ressourcen.";
            const bag = RES.flatMap((r) => Array(st.inv[v][r] || 0).fill(r));
            const r = bag[Math.floor(Math.random() * bag.length)];
            st.inv[v][r]--; inv[r] = (inv[r] || 0) + 1;
            msg += ` und nimmt ${nm(v)} 1 ${RES_NAME[r]} weg`;
            break;
          }
          if (!v || v === who || !st.cards[v]?.length) return "Wähle einen Gegner mit Karten.";
          const [c] = st.cards[v].splice(Math.floor(Math.random() * st.cards[v].length), 1);
          st.cards[who].push(c);
          msg += ` und nimmt ${nm(v)} eine Karte weg`;
          break;
        }
        case "sabotage": {
          const v = m.player;
          if (!v || v === who || !st.players[v]) return "Wähle einen Gegner.";
          st.fx.sabotage[v] = true;
          msg += ` gegen ${nm(v)} – im nächsten Zug keine Rohstoffe`;
          break;
        }
        case "hinterhalt": {
          const u = pick(cardTargets(board, st, who, "hinterhalt"), m.unit);
          const t = u && pick(cardTargets(board, st, who, "hinterhalt", u.id), m.target);
          if (!u || !t) return "Wähle eine eigene Einheit und einen gegnerischen Fußsoldaten.";
          if (t.shield) { delete t.shield; msg += `, aber der Schutzschild des Fußsoldaten von ${nm(t.owner)} hält`; break; }
          st.pieces = st.pieces.filter((x) => x !== t);
          u.col = t.col;
          u.row = t.row;
          msg += `: ein Fußsoldat von ${nm(t.owner)} stirbt`;
          break;
        }
        case "verraeter": {
          const t = pick(cardTargets(board, st, who, "verraeter"), m.target);
          if (!t) return "Wähle einen gegnerischen Fußsoldaten oder eine Kanone.";
          const was = t.owner;
          t.owner = who;
          if (!st.used.includes(t.id)) st.used.push(t.id); // ist erst im nächsten Zug dran
          msg += `: ${t.kind === "cannon" ? "eine Kanone" : "ein Fußsoldat"} von ${nm(was)} läuft über`;
          break;
        }
        case "pest": {
          let dead = 0;
          const saved = [];
          for (const x of st.order) {
            if (x === who) continue;
            const units = st.pieces.filter((p) => p.owner === x && (isKnight(p) || p.kind === "cannon"));
            if (!units.length) continue;
            const k = st.cards[x].findIndex((c) => c.kind === "impfung" || c.kind === "arzt");
            if (k >= 0) { const [c] = st.cards[x].splice(k, 1); saved.push(`${nm(x)} (${EFFECTS[c.kind].name})`); continue; }
            for (const u of units) {
              if (u.shield) { delete u.shield; continue; }
              st.pieces = st.pieces.filter((y) => y !== u);
              dead++;
            }
          }
          msg += `: ${dead} ${dead === 1 ? "Einheit stirbt" : "Einheiten sterben"}` + (saved.length ? ` – geschützt: ${saved.join(", ")}` : "");
          break;
        }
        case "baenker":
          for (const [r, n] of Object.entries(BANK_PAY)) inv[r] = (inv[r] || 0) + n;
          msg += `: die Bank zahlt ${costText(BANK_PAY)} aus`;
          break;
        default: return "Diese Karte kann man nicht einsetzen.";
      }
      st.cards[who] = st.cards[who].filter((c) => c.id !== card.id);
      st.cardTurn = st.turnNo;
      news(st, /[.!]$/.test(msg) ? msg : msg + ".");
      return null;
    }

    if (m.a === "upgrade") {
      const b = st.pieces.find((x) => x.id === m.id);
      if (!b || b.owner !== who) return "Das ist nicht deine Mauer.";
      const lock = upgradeLock(st, b);
      if (lock) return lock;
      if (!canAfford(inv, WALL2.cost)) return `Dafür brauchst du ${costText(WALL2.cost)}.`;
      spend(board, st, inv, WALL2.cost);
      b.hp = (b.hp ?? HP.wall) + (WALL2.hp - HP.wall);
      b.level = 2;
      return null;
    }

    if (m.a === "shoot") {
      const b = st.pieces.find((x) => x.id === m.id);
      if (!b || b.owner !== who || !SHOOT[b.kind]) return "Damit kannst du nicht schießen.";
      if (st.actions <= 0) return "Du hast keine Aktionen mehr.";
      if (isBuilding(b) && !works(st, b)) return `${needAge(BUILDINGS[b.kind].age)} Bis dahin schießt er nicht.`;
      if (st.used.includes(b.id) || st.moved.includes(b.id)) return `${LABEL[b.kind]} war in diesem Zug schon dran.`;
      const t = shotTargets(board, st, b).find((x) => x.id === m.target);
      if (!t) return `Kein Gegner in Reichweite (${shootOf(st, b.kind).range} Felder).`;
      if (isLive(st)) { if ((b.cd || 0) > Date.now()) return "Noch einen Moment …"; b.cd = Date.now() + LIVE_STEP * 3; }
      hit(st, b, t, SHOOT[b.kind].dmg);
      if (st.actions <= 0) startTurn(st, nextTurn(st, who));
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
        if (isLive(st)) { if ((p.cd || 0) > Date.now()) continue; p.cd = Date.now() + LIVE_STEP; }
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
      const cost = costOf(st, who, m.kind);
      if (!canAfford(inv, cost)) return `Dafür brauchst du ${costText(cost)}.`;
      if (!has(placeAround(board, st, p), m.col, m.row)) return "Bauen geht nur auf ein freies Feld direkt neben dem Dorfbewohner (nicht auf Wüste).";
      if (fxOn(st, "build", who)) delete st.fx.build[who]; // Bauarbeiter verbraucht
      else spend(board, st, inv, cost);
      const before = ageOf(st, who);
      st.pieces.push({ id: `${m.kind}-${who}-${st.nextId++}`, kind: m.kind, owner: who, col: m.col, row: m.row, hp: b.hp });
      const age = ageOf(st, who);
      if (age > before) {
        news(st, `${st.names?.[who] || who} ist jetzt im ${AGES[age]}!`);
        if (isSimon(st)) st.actions += SIMON_ACTIONS[age] - SIMON_ACTIONS[before]; // mehr Aktionen schon in diesem Zug
      }
      return null;
    }

    // Ab hier kostet alles eine Aktion
    if (live && (p.cd || 0) > Date.now()) return "Noch einen Moment …";
    if (st.actions <= 0) return "Du hast keine Aktionen mehr.";
    if (st.used.includes(p.id)) return `Dieser ${LABEL[p.kind]} war in diesem Zug schon dran.`;

    if (m.a === "path") {
      // Simon: mehrere Schritte auf einmal, je Schritt eine Aktion
      if (!isSimon(st)) return "Das geht nur im Simon-Modus.";
      const steps = (Array.isArray(m.steps) ? m.steps : []).slice(0, live ? 1 : 99);
      if (!steps.length || steps.length > st.actions) return "So weit kommt er mit deinen Aktionen nicht.";
      if (st.fog) {
        // Im Nebel Schritt für Schritt laufen: deckt unterwegs auf und hält vor unerwartetem Hindernis an
        let moved = 0;
        for (const [c, r] of steps) {
          if (!has(reachable(board, st, p), c, r)) break;
          if (!walkStep(board, st, p, c, r)) break;
          moved++;
          updateFogFor(board, st, who);
        }
        if (!moved) return "Dahin kann er nicht laufen.";
      } else {
        // Erst den ganzen Weg prüfen (Figur probeweise mitbewegen), dann wirklich laufen
        const oc = p.col, or = p.row;
        let ok = true;
        for (const [c, r] of steps) {
          if (!has(reachable(board, st, p), c, r)) { ok = false; break; }
          p.col = c; p.row = r;
        }
        p.col = oc; p.row = or;
        if (!ok) return "Dahin kann er nicht laufen.";
        for (const [c, r] of steps) walkStep(board, st, p, c, r);
      }
    } else if (m.a === "walk") {
      if (!has(reachable(board, st, p), m.col, m.row)) return "Dahin kann er nicht laufen.";
      if (!walkStep(board, st, p, m.col, m.row)) return "Dahin kann er nicht laufen.";
    } else if (m.a === "collect") {
      const c = board.cell(m.col, m.row);
      if (!c || !has(collectable(board, st, p), m.col, m.row)) return "Das Feld liegt nicht direkt neben ihm.";
      inv[c.type] = (inv[c.type] || 0) + (fxOn(st, "harvest", who) ? 2 : 1); // Gute Ernte: doppelt
      st.desert.push(`${c.col},${c.row}`); // abgeerntet -> Wüste
      done(st, p);
      st.actions -= 1;
    } else if (m.a === "attack") {
      const t = targets(board, st, p).find((x) => x.id === m.target);
      if (!t) return "Da ist kein Gegner direkt neben ihm.";
      hit(st, p, t);
    } else return "Unbekannte Aktion.";

    // Automatik: Zug nicht sofort beenden, man darf danach noch kaufen/bauen (endet sonst nach AUTO_END)
    if (live) { p.cd = Date.now() + LIVE_STEP; st.actions = 99; }
    else if (st.actions <= 0 && !m.auto) startTurn(st, nextTurn(st, who));
    return null;
  }

  // ---------- Einbinden ----------
  window.LucaGame = {
    // Regeln ohne Oberfläche (für Tests)
    rules: { autoMove, harvestGroup, applyMove, syncPlayers, normalize, targets, shotTargets, reachable, walkRange, pathTo, spawnCells, freeAround, placeAround, collectable, canAct, stepCell, dirOf, ageOf, works, cardTargets, playLock, maxActions, updateFog, buildVisMap, isVisibleTo, hexDist, VISION, EFFECTS, MODES },
    mount(root, ctx) {
      // Links das Spielfeld, rechts das Seitenpanel (Zug, Spieler, Rohstoffe, Bauen)
      root.classList.add("lg-wrap");
      const stage = document.createElement("div");
      const side = document.createElement("aside");
      side.className = "lg-side";
      const buildSide = document.createElement("aside"); // „Bauen“ steht links neben dem Spielfeld
      buildSide.className = "lg-buildside";
      root.append(stage, side);
      root.append(buildSide); // Bauen & Baupreise: immer sichtbar links auf dem Spielfeld
      // Mittlere Maustaste gedrückt halten und ziehen: Bauen-Karte frei verschieben
      buildSide.addEventListener("mousedown", (e) => {
        if (e.button !== 1) return;
        e.preventDefault();
        const rr = root.getBoundingClientRect(), br = buildSide.getBoundingClientRect();
        const dx = e.clientX - br.left, dy = e.clientY - br.top;
        buildSide.style.bottom = "auto"; buildSide.style.maxHeight = (rr.height - 20) + "px";
        const mv = (ev) => {
          const x = Math.max(0, Math.min(rr.width - 60, ev.clientX - rr.left - dx));
          const y = Math.max(0, Math.min(rr.height - 40, ev.clientY - rr.top - dy));
          buildSide.style.left = x + "px"; buildSide.style.top = y + "px";
        };
        const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); };
        addEventListener("mousemove", mv); addEventListener("mouseup", up);
      });
      buildSide.addEventListener("auxclick", (e) => { if (e.button === 1) e.preventDefault(); });
      let board = window.LucaBoard.create(stage, "classic");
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
      const banner = document.createElement("div");
      banner.className = "lg-banner";
      banner.hidden = true;
      let bannerKey = "", bannerTimer = 0;
      stage.append(info, menu, banner);
      side.append(turnBar, hud);
      // „Spiel beenden“ / „Verlassen“ aus der oberen Leiste ins Seitenmenü, erst aufklappen
      const gameMenu = document.createElement("details");
      gameMenu.className = "lg-sec lg-gamemenu";
      gameMenu.innerHTML = `<summary class="lg-sec-title"><span>Spiel</span><span class="lg-gm-chev">▾</span></summary>`;
      const gameActions = document.querySelector(".game-actions");
      const gameActionsHome = gameActions?.parentNode;
      if (gameActions) gameMenu.append(gameActions);
      // Dunkelmodus fürs Brett (Standard an, wird gemerkt)
      const darkBtn = document.createElement("button");
      darkBtn.className = "btn lg-darkbtn";
      const setDark = (on) => {
        stage.classList.toggle("lg-dark", on);
        darkBtn.textContent = on ? "Heller Modus" : "Dunkler Modus";
        try { localStorage.setItem("lg-dark", on ? "1" : "0"); } catch {}
      };
      let darkOn = true;
      try { darkOn = localStorage.getItem("lg-dark") !== "0"; } catch {}
      setDark(darkOn);
      darkBtn.onclick = () => { darkOn = !darkOn; setDark(darkOn); };
      gameMenu.append(darkBtn);
      side.append(gameMenu);

      let buildShut = false; // Bauen-Karte eingeklappt?
      let st = null;        // Spielstand (beim Host die Wahrheit, sonst die letzte Kopie)
      let picked = null;    // ausgewählte eigene Figur (id)
      let placing = null;   // { a: "buy"|"build", kind, from? } – Feld wird gerade gewählt
      let focused = false;
      let range = new Map();   // Simon: erreichbare Felder der gewählten Figur
      let hoverCell = null;  // Simon-Karte schon auf die eigene Hütte gerichtet?
      let menuFor = null;   // id des Gebäudes, dessen Menü offen ist
      let group = [];       // Mehrfachauswahl (Strg+Klick): ids eigener Figuren
      let cardSel = null;   // aufgeklappte Karte (id)
      let playing = null;   // { card, kind, unit? } – Karte wartet auf ein Ziel auf dem Brett
      let seenNews = -1;  // -1: alte Meldungen beim Laden nicht zeigen
      let stuckTimer = null, stuckKey = null; // Host: Timer fürs automatische Zugende
      const deadlines = new Map(); // Zugnummer -> Zeitpunkt (lokale Uhr), wann der Zug endet
      const drawn = new Set();
      const me = ctx.me.email;

      const nameOf = (email) => ctx.players.find((p) => p.email === email)?.name || email;
      const slotOf = (email) => SLOTS[st.players[email]?.slot ?? 0];
      let accentCol = null;
      const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
      const myTurn = () => !!st && (isLive(st) ? !!st.players[me] : st.turn === me);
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

      const playCells = () => (playing && st ? cardTargets(board, st, me, playing.kind, playing.unit) : []);
      const ENEMY_AIM = (k, unit) => k === "brand" || k === "verraeter" || (k === "hinterhalt" && !!unit);
      const AIM_TEXT = {
        eilmarsch: "Eilmarsch: klick die eigene Einheit an, die 2 Felder laufen soll",
        schild: "Schutzschild: klick die eigene Einheit an, die geschützt werden soll",
        notmauer: "Notmauer: wähle ein grünes Feld für die Mauer",
        brand: "Brandstifter: klick das gegnerische Gebäude (rot) an",
        verraeter: "Verräter: klick den gegnerischen Fußsoldaten oder die Kanone (rot) an",
        hinterhalt: "Hinterhalt: erst die eigene Einheit (grün) wählen",
      };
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
          + `<svg viewBox="-1.15 -1.15 2.4 2.4"><use href="#lg-tile-${r}"/></svg><b>${n}</b><i>${RES_NAME[r]}</i></span>`).join("") + "</span>";
      const button = (cls, label, cost, ok, lock, inv) =>
        `<button class="lg-btn lg-act ${cls}${placing && cls.split(" ")[1] === placing.kind ? " lg-on" : ""}" ${ok ? "" : "disabled"}${lock ? ` title="${esc(lock)}"` : ""}>`
        + `<span class="lg-act-ic">${icon(lock ? "lock" : "hammer")}</span><span class="lg-act-txt">${label}${cost ? costIcons(cost, inv) : ""}</span></button>`;

      function render() {
        focusHome();
        for (const id of drawn) board.remove(id);
        drawn.clear();
        if (!st) {
          turnBar.innerHTML = `<div class="lg-sec-title">Spiel</div><div class="lg-muted">Spielstand wird geladen …</div>`;
          hud.innerHTML = "";
          buildSide.innerHTML = "";
          return;
        }
        // Namen für Meldungen (der Host kennt sie aus der Lobby)
        if (ctx.isHost) st.names = Object.fromEntries(ctx.players.map((p) => [p.email, p.name]));
        if (seenNews < 0) seenNews = st.news?.n || 0;
        else if (st.news?.n > seenNews) {
          if (seenNews >= 0) info.textContent = st.news.text;
          seenNews = st.news.n;
        }

        // Nebel des Krieges (falls aktiv): Sichtkarte für mich berechnen
        syncTiles(board, st);
        const visMap = st.fog ? buildVisMap(board, st, me) : null;
        const fd = st.fog ? st.fogData?.[me] : null;
        const bRows = board.rows || ROWS;

        // Rohstoff-Felder: aktiv sichtbar = echter Stand, im Nebel = zuletzt gesehener Snapshot
        for (const c of board.cells.values()) {
          if (c.kind !== "tile") continue;
          if (visMap) {
            const v = visMap[c.col * bRows + c.row];
            if (v === 2) board.retile(c, isDesert(st, c) ? "wueste" : c.type);
            else if (v === 1) board.retile(c, fd?.tiles?.[c.key] || c.orig);
          } else {
            board.retile(c, isDesert(st, c) ? "wueste" : null);
          }
        }
        board.setFog?.(visMap);

        const mine = myTurn();
        // Auswahl nur halten, solange sie gilt
        const pp = pickedPiece();
        // Automatik: eigene Figur bleibt auch außerhalb des Zugs gewählt (zum Auftrag geben)
        if ((!mine && !(st.auto && pp && isUnit(pp))) || !pp || pp.owner !== me) picked = null;
        if (!mine) placing = playing = null;
        if (cardSel && !(st.cards?.[me] || []).some((c) => c.id === cardSel)) cardSel = playing = null;
        if (placing?.a === "build" && !picked) placing = null;
        group = mine ? group.filter((id) => { const x = st.pieces.find((y) => y.id === id); return x && x.owner === me && canWalk(st, x); }) : [];

        const hpBar = (hp, max) => {
          const w = R * 1.3, f = hp / max;
          return `<g class="lg-hp"><rect x="${-w / 2}" y="${R * 0.58}" width="${w}" height="${R * 0.2}" rx="${R * 0.1}" fill="#1b1f27" stroke="#fff" stroke-width="${R * 0.04}"/>`
            + `<rect x="${-w / 2 + R * 0.04}" y="${R * 0.62}" width="${(w - R * 0.08) * f}" height="${R * 0.12}" rx="${R * 0.06}" fill="${f > 0.5 ? "#22c55e" : f > 0.25 ? "#f59e0b" : "#ef4444"}"/></g>`;
        };
        const miniDots = [];

        for (const p of st.pieces) {
          if (visMap && p.owner !== me && visMap[p.col * bRows + p.row] !== 2) continue;
          const used = (isUnit(p) || SHOOT[p.kind]) && p.owner === st.turn && (st.used.includes(p.id) || st.moved.includes(p.id) && p.kind === "cannon");
          let extra = used ? " (in diesem Zug schon dran)" : "", bar = "";
          const idle = isBuilding(p) && !works(st, p);
          if (isBuilding(p)) {
            const max = maxHp(p), hp = p.hp ?? max;
            extra = `${p.level === 2 ? " (Stufe 2)" : ""} · Haltbarkeit ${hp}/${max}` + (idle ? ` · ruht (${needAge(BUILDINGS[p.kind].age).replace("Dafür brauchst du ", "braucht ").replace(".", "")})` : "") + (used ? " · hat geschossen" : "");
            if (hp < max) bar = hpBar(hp, max);
          }
          if (p.shield) {
            extra += " · Schutzschild";
            bar += board.iso
              ? `<ellipse class="lg-shield" cy="${R * 0.56}" rx="${R * 0.86}" ry="${R * 0.86 * board.tilt}" fill="none" stroke="#60a5fa" stroke-width="${R * 0.09}" stroke-dasharray="${R * 0.3} ${R * 0.15}"/>`
              : `<circle class="lg-shield" r="${R * 0.82}" fill="none" stroke="#60a5fa" stroke-width="${R * 0.09}" stroke-dasharray="${R * 0.3} ${R * 0.15}"/>`;
          }
          const title = `<title>${LABEL[p.kind]} von ${esc(nameOf(p.owner))}${extra}</title>`;
          const pc = board.cell(p.col, p.row);
          const links = p.kind === "wall" ? board.neighbors(pc).filter((n) => {
            const q = pieceAt(st, n.col, n.row);
            return q?.kind === "wall" && q.owner === p.owner && (!visMap || q.owner === me || visMap[n.col * bRows + n.row] === 2);
          }) : [];
          // 3D-Brett (Simon 2) baut die Figur selbst aus diesen Angaben
          const info3d = board.is3d ? { piece: { kind: p.kind, color: slotOf(p.owner).color, level: p.level || 1, links, hp: isBuilding(p) ? p.hp ?? maxHp(p) : 0, max: isBuilding(p) ? maxHp(p) : 0, shield: !!p.shield, mine: p.owner === me } } : null;
          const art = board.is3d ? "" : p.kind === "wall"
            ? wallArt(board, pc, links, p.level === 2, slotOf(p.owner))
            : artOf(board, p.kind)(slotOf(p.owner));
          const g = board.place(pc, title + art + bar, p.id, info3d);
          g.classList.toggle("lg-p3d", !!g.querySelector(".lg-a3"));
          if (used) g.classList.add("lg-used");
          if (idle) g.classList.add("lg-idle");
          drawn.add(p.id);
          miniDots.push({ col: p.col, row: p.row, color: slotOf(p.owner).color, big: isBuilding(p), shrouded: false });
        }

        // Im Nebel (erkundet, aber gerade niemand dort): zuletzt gesehene Gebäude eingefroren zeigen
        if (visMap && fd?.bld) {
          for (const [k, b] of Object.entries(fd.bld)) {
            const [col, row] = k.split(",").map(Number);
            if (visMap[col * bRows + row] !== 1) continue;
            const c = board.cell(col, row);
            if (!c) continue;
            const max = maxHp(b), hp = b.hp ?? max;
            const bar = hp < max ? hpBar(hp, max) : "";
            const title = `<title>${LABEL[b.kind]} von ${esc(nameOf(b.owner))}${b.level === 2 ? " (Stufe 2)" : ""} · zuletzt gesehen (im Nebel)</title>`;
            const id = `fog-${k}`;
            const links = b.kind === "wall" ? board.neighbors(c).filter((n) => {
              const q = fd.bld[n.key];
              return q?.kind === "wall" && q.owner === b.owner && visMap[n.col * bRows + n.row] === 1;
            }) : [];
            const art = board.is3d ? "" : b.kind === "wall"
              ? wallArt(board, c, links, b.level === 2, slotOf(b.owner))
              : artOf(board, b.kind)(slotOf(b.owner));
            board.place(c, title + art + bar, id, { shrouded: true, piece: board.is3d ? { kind: b.kind, color: slotOf(b.owner).color, level: b.level || 1, links, hp, max } : null });
            drawn.add(id);
            miniDots.push({ col, row, color: slotOf(b.owner).color, big: true, shrouded: true });
          }
        }

        if (board.mapId === "simon" && board.updateMinimap) {
          board.updateMinimap({
            vis: visMap,
            tileType: (c, v) => (visMap && v === 1 ? (fd?.tiles?.[c.key] || c.orig) : (isDesert(st, c) ? "wueste" : c.type)),
            dots: miniDots,
          });
        }

        const slot = st.turn ? slotOf(st.turn) : null;
        turnBar.classList.toggle("lg-mine", mine);
        {
          // Banner mittig als Animation bei jedem Zugwechsel, verschwindet nach kurzer Zeit, dazu ein kleiner Ton
          const key = `${st.turn}|${st.turnNo}`;
          if (isLive(st) || !st.turn || !st.players[st.turn]) bannerKey = "";
          else if (key !== bannerKey) {
            bannerKey = key;
            clearTimeout(bannerTimer);
            banner.style.setProperty("--c", slot ? slot.color : "#999");
            banner.className = "lg-banner " + (mine ? "lg-banner-me" : "lg-banner-other");
            banner.textContent = mine ? "Du bist dran" : `${nameOf(st.turn)} ist dran`;
            banner.hidden = false;
            void banner.offsetWidth;
            banner.classList.add("lg-banner-show");
            bannerTimer = setTimeout(() => { banner.hidden = true; banner.classList.remove("lg-banner-show"); }, 2200);
            try {
              const ac = (window.__lgAudio ||= new (window.AudioContext || window.webkitAudioContext)());
              if (ac.state === "suspended") ac.resume();
              (mine ? [660, 880] : [520]).forEach((f, i) => {
                const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.13;
                o.type = "sine"; o.frequency.value = f;
                g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
                o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.3);
              });
            } catch {}
          }
        }
        turnBar.style.setProperty("--turn", slot ? slot.color : "#999");
        // Glas-Design: Akzente in der eigenen Spielerfarbe
        const myCol = st.players[me] ? slotOf(me).color : null;
        if (myCol !== accentCol) {
          accentCol = myCol;
          const rs = document.documentElement.style;
          if (myCol) {
            rs.setProperty("--accent", myCol);
            rs.setProperty("--accent2", `color-mix(in srgb, ${myCol} 72%, #fff)`);
          } else { rs.removeProperty("--accent"); rs.removeProperty("--accent2"); }
        }
        const n = Math.max(0, st.actions);
        const pips = `<div class="lg-pips">${Array.from({ length: Math.max(maxActions(st, st.turn), n) }, (_, i) => `<i${i < n ? " class=\"on\"" : ""}></i>`).join("")}</div>`;
        const head = st.winner ? `${esc(nameOf(st.winner))} hat gewonnen!` : isLive(st) ? "Live – alle gleichzeitig" : !st.turn ? "" : mine ? "Du bist am Zug" : `${esc(nameOf(st.turn))} ist am Zug`;
        const rows = st.order.map((e) => {
          const s = slotOf(e);
          const now = e === st.turn;
          return `<li class="lg-pl${now ? " lg-now" : ""}" style="--c:${s.color}"><span class="lg-pl-dot"></span>`
            + `<span class="lg-pl-name">${esc(nameOf(e))}${e === me ? " <small>(du)</small>" : ""}</span>`
            + `<span class="lg-pl-age">${AGES[ageOf(st, e)]}</span></li>`;
        }).join("");
        const stuck = st.turn && st.stuck === st.turnNo;
        if (stuck && !deadlines.has(st.stuck)) deadlines.set(st.stuck, Date.now() + AUTO_END * 1000);
        // Spieler-Liste nur beim Drüberfahren (am Handy: antippen)
        turnBar.innerHTML = `<div class="lg-sec lg-turnbox" tabindex="0" title="">`
          + `<div class="lg-sec-title"><span>Runde ${st.round}${isSimon(st) ? (st.fog ? " · Simon · Nebel" : " · Modus Simon") + (st.auto ? " · Auto" : "") : ""}</span><span>${isLive(st) ? "" : `${n}/${maxActions(st, st.turn)} Aktionen`}</span></div>`
          + `<div class="lg-turn-who">${head}</div>${isLive(st) ? "" : pips}`
          + (stuck ? `<div class="lg-auto">${icon("clock")}<span>${st.auto && st.actions <= 0 ? (mine ? "Keine Aktionen mehr – noch kaufen/bauen oder" : "Keine Aktionen mehr –") : mine ? "Du kannst nichts mehr machen" : "Keine Aktion mehr möglich"} – Zug endet in <b class="lg-count"></b></span></div>` : "")
          + `<div class="lg-pl-pop"><div class="lg-sec-title"><span>Spieler</span><span>${st.order.length}</span></div><ul class="lg-players">${rows}</ul></div></div>`;
        tick();

        // Inventar und Knöpfe unten
        const inv = st.inv[me] || {};
        const items = RES.map((r) => `<div class="lg-res${inv[r] ? "" : " lg-zero"}" title="${RES_NAME[r]}">`
          + `<svg viewBox="-1.15 -1.15 2.4 2.4"><use href="#lg-tile-${r}"/></svg><span><b>${inv[r] || 0}</b><small>${RES_NAME[r]}</small></span></div>`).join("");
        const bLock = (k) => (st.players[me] ? buildable(st, me, k) : "");
        const uLock = (k) => (st.players[me] ? buyable(st, me, k) : "");
        const ok = (cost, lock) => mine && !lock && canAfford(inv, cost);
        // Einmal-Gebäude verschwinden, solange eins steht
        const bAll = Object.entries(BUILDINGS)
          .filter(([k, b]) => !(b.once && st.pieces.some((p) => p.owner === me && p.kind === k)) && (k !== "wall" || isSimon(st)) && (k !== "stable" || !isSimon(st)));
        // nach Zeitalter gruppiert, jede Gruppe mit eigener Farbe
        const btns = [];
        AGES.forEach((an, ai) => {
          const grp = bAll.filter(([, b]) => (b.age || 0) === ai);
          if (!grp.length) return;
          btns.push(`<div class="lg-agehead lg-ag${ai}">${an}</div>`);
          grp.forEach(([k]) => btns.push(button(`lg-build ${k}`, BUILD_LABEL[k], costOf(st, me, k), ok(costOf(st, me, k), bLock(k)), bLock(k), inv).replace('class="', `class="lg-ag${ai} `)));
        });
        const cards = st.cards?.[me] || [];
        // Karten nach Sorte; wirken nur, solange das Zeitalter des Gebäudes erreicht ist
        const myAge = ageOf(st, me);
        const cardOff = (c) => myAge < BUILDINGS[CARD_FROM[c.type] || "marketplace"].age;
        const others = st.order.filter((e) => e !== me);
        const cardRow = (c) => {
          const e = eff(st, c.kind) || { name: CARDS[CARD_FROM[c.type]].name, text: "" };
          const lock = st.players[me] ? playLock(board, st, me, c) : "";
          const open = cardSel === c.id;
          let body = "";
          if (open) {
            const act = !mine ? `<p class="lg-tip">Einsetzen kannst du, wenn du am Zug bist.</p>`
              : lock ? `<p class="lg-tip">${icon("lock")} ${esc(lock)}</p>`
              : e.aim === "player" ? `<div class="lg-card-pls">${others.map((o) => {
                  const n = c.kind === "raeuber" && !isSimon(st) ? resCount(st, o) : st.cards[o]?.length || 0, off = c.kind === "raeuber" && !n;
                  return `<button class="lg-btn lg-play-pl" data-pl="${esc(o)}" style="--c:${slotOf(o).color}" ${off ? "disabled" : ""}>${esc(nameOf(o))}${c.kind === "raeuber" ? ` <small>(${n} ${isSimon(st) ? "Karten" : "Ressourcen"})</small>` : ""}</button>`;
                }).join("")}</div>`
              : `<button class="lg-btn lg-play${playing?.card === c.id ? " lg-on" : ""}">${playing?.card === c.id ? "Abbrechen" : "Einsetzen"}</button>`;
            body = `<div class="lg-card-body"><p>${esc(e.text)}</p>${act}</div>`;
          }
          return `<div class="lg-card lg-card-${c.type}${cardOff(c) ? " lg-off" : ""}${open ? " lg-open" : ""}" data-card="${c.id}">`
            + `<button class="lg-card-head" title="${esc(e.text)}">${icon("card")}<span>${esc(e.name)}</span><small>${{ markt: "Markt", burg: "Burg", kirche: "Kirche" }[c.type]}</small></button>${body}</div>`;
        };
        const cardSec = `<div class="lg-sec"><div class="lg-sec-title"><span>Karten</span><span>${cards.length}</span></div>`
          + (cards.length
            ? `<div class="lg-cards">${["markt", "burg", "kirche"].flatMap((t) => cards.filter((c) => c.type === t)).map(cardRow).join("")}</div>`
              + (cards.some(cardOff) ? `<p class="lg-tip">Graue Karten wirken gerade nicht, dir fehlt das Zeitalter.</p>` : "")
            : `<p class="lg-tip">Karten kaufst du am Marktplatz, später an Burg und Kirche.</p>`) + `</div>`;
        // Laufende Kartenwirkungen
        const fx = st.fx || {};
        const fxList = [
          fx.truce && `Waffenruhe von ${esc(nameOf(fx.truce))}: kein Kampf`,
          fx.sabotage?.[me] && "Sabotage: du kannst in deinem nächsten Zug nichts einsammeln",
          fxOn(st, "harvest", me) && "Gute Ernte: Einsammeln bringt doppelt",
          fxOn(st, "ladder", me) && "Belagerungsleiter: über Mauern steigen",
          fxOn(st, "build", me) && "Bauarbeiter: nächstes Gebäude gratis",
          mine && fx.rush?.length && "Eilmarsch: eine Einheit darf 2 Felder laufen",
        ].filter(Boolean);
        const fxSec = fxList.length ? `<div class="lg-sec lg-fx"><div class="lg-sec-title"><span>Aktive Karten</span></div>${fxList.map((t) => `<p>${icon("card")}${t}</p>`).join("")}</div>` : "";
        const endBtn = isLive(st) ? `<button class="lg-btn lg-end" hidden></button>` : `<button class="lg-btn lg-end" ${mine ? "" : "disabled"}>${icon("skip")}Zug beenden</button>`;
        // Gruppe: Richtungsknöpfe
        const gp = groupPieces();
        const gBar = gp.length > 1
          ? `<div class="lg-sec lg-group"><div class="lg-sec-title"><span>${gp.length} Figuren ausgewählt</span>`
            + `<button class="lg-ungroup" title="Auswahl aufheben (Esc)">${icon("x")}</button></div><div class="lg-dirs">${[2, 0, 4, 3, 1, 5]
            .map((d) => `<button class="lg-btn lg-dir" data-dir="${d}" title="Alle ${DIR_NAME[d]} (Taste ${"WSQAED"[d]})" ${mine && st.actions > 0 && groupCanGo(board, st, gp, d) ? "" : "disabled"}>`
              + `${icon("arrow", ` style="transform:rotate(${DIR_DEG[d]}deg)"`)}</button>`).join("")}</div></div>`
          : "";
        // Automatik: laufende Aufträge (x = abbrechen, Klick = Figur zeigen)
        const myOrders = st.auto ? st.pieces.filter((p) => p.owner === me && st.orders?.[p.id]) : [];
        const orderSec = st.auto
          ? `<div class="lg-sec lg-orders"><div class="lg-sec-title"><span>Aufträge</span><span>${myOrders.length}</span></div>`
            + (myOrders.length
              ? `<ul>${myOrders.map((p) => {
                const o = st.orders[p.id];
                const what = o.task === "harvest"
                  ? `baut ${RES_NAME[o.type] || o.type} ab · noch ${harvestGroup(board, st, o.col, o.row, o.type).length}`
                  : "läuft zum Ziel";
                return `<li data-id="${esc(p.id)}"><span><b>${LABEL[p.kind]}</b> ${what}</span><button class="lg-ord-x" title="Auftrag abbrechen">${icon("x")}</button></li>`;
              }).join("")}</ul>`
              : `<p class="lg-tip">Figur wählen, dann Rohstoff oder fernes Feld anklicken.</p>`)
            + `</div>`
          : "";
        hud.innerHTML = gBar + orderSec
          + `<div class="lg-sec"><div class="lg-sec-title"><span>Rohstoffe</span></div><div class="lg-inv">${items}</div></div>`
          + fxSec + cardSec
          + `<div class="lg-foot">${endBtn}</div>`;
        buildSide.innerHTML = `<div class="lg-sec${buildShut ? " lg-shut" : ""}"><button class="lg-sec-title lg-bs-head" type="button"><span>Bauen &amp; Baupreise</span><span class="lg-gm-chev">▾</span></button><div class="lg-btns">${btns.join("")}</div>`
          + `<p class="lg-tip">Einheiten und Karten kaufst du per Klick auf deine Gebäude.</p></div>`;
        buildSide.querySelector(".lg-bs-head").onclick = () => { buildShut = !buildShut; buildSide.firstElementChild.classList.toggle("lg-shut", buildShut); };
        buildSide.querySelectorAll(".lg-build").forEach((b) => { b.onclick = () => startPlace("build", [...b.classList].find((c) => BUILDINGS[c])); });
        hud.querySelector(".lg-end").onclick = () => send({ a: "end" });
        hud.querySelectorAll(".lg-orders li").forEach((li) => {
          const id = li.dataset.id;
          li.querySelector(".lg-ord-x").onclick = (e) => { e.stopPropagation(); send({ a: "order", id, cancel: true }, true); };
          li.onclick = () => {
            const p = st.pieces.find((x) => x.id === id);
            if (!p) return;
            if (myTurn()) picked = id;
            board.focus(board.cell(p.col, p.row));
            render();
          };
        });
        hud.querySelectorAll(".lg-card").forEach((el) => {
          const id = el.dataset.card, c = cards.find((x) => x.id === id);
          el.querySelector(".lg-card-head").onclick = () => {
            cardSel = cardSel === id ? null : id;
            if (playing && playing.card !== cardSel) { playing = null; info.textContent = ""; }
            render();
          };
          const play = el.querySelector(".lg-play");
          if (play) play.onclick = () => {
            if (playing?.card === id) { playing = null; info.textContent = ""; return render(); }
            if (EFFECTS[c.kind].aim === "none") { cardSel = null; return send({ a: "play", card: id }); }
            picked = null; placing = null; group = []; closeMenu();
            playing = { card: id, kind: c.kind, unit: null };
            info.textContent = AIM_TEXT[c.kind] || "";
            render();
          };
          el.querySelectorAll(".lg-play-pl").forEach((b) => { b.onclick = () => { cardSel = null; send({ a: "play", card: id, player: b.dataset.pl }); }; });
        });
        hud.querySelectorAll(".lg-dir").forEach((b) => { b.onclick = () => groupMove(+b.dataset.dir); });
        const ug = hud.querySelector(".lg-ungroup");
        if (ug) ug.onclick = () => { group = []; info.textContent = ""; render(); };

        // Hervorhebungen
        const p = pickedPiece();
        const acts = mine && st.actions > 0;
        board.select(placing?.a === "buy" ? null : p ? board.cell(p.col, p.row) : board.selected && pieceAt(st, board.selected.col, board.selected.row)?.owner === me ? null : board.selected);
        const reach = gp.length > 1 && acts ? gp.flatMap((x) => reachable(board, st, x)) : p && acts && !placing ? reachable(board, st, p) : [];
        board.highlight(reach, "lg-reach");
        // Simon: weiter entfernte Felder (mehrere Schritte) heller, Weg erst beim Drüberfahren
        range = gp.length <= 1 && p && acts && !placing && !playing ? walkRange(board, st, p) : new Map();
        board.highlight([...range.values()].filter((x) => x.dist > 1).map((x) => x.cell), "lg-reach-far");
        showPath(hoverCell);
        board.highlight(gp.length > 1 ? gp.map((x) => board.cell(x.col, x.row)) : [], "lg-group-sel");
        board.highlight(p && acts && !placing ? collectable(board, st, p) : [], "lg-collect");
        board.highlight(p && acts && !placing ? [...targets(board, st, p), ...shotTargets(board, st, p)].map((t) => board.cell(t.col, t.row)) : [], "lg-attack");
        board.highlight(placeCells(), "lg-spawn");
        if (playing) {
          const pc = playCells();
          board.highlight([], "lg-reach");
          board.highlight([], "lg-collect");
          board.highlight(ENEMY_AIM(playing.kind, playing.unit) ? pc : [], "lg-attack");
          board.highlight(ENEMY_AIM(playing.kind, playing.unit) ? [] : pc, "lg-spawn");
        }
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
      const MENU = {
        hut: ["villager"], village: ["villager"], city: ["villager"], barracks: ["soldier"], stable: ["horse"], arsenal: ["cannon"],
        marketplace: ["card"], castle: ["card"], church: ["card"], wall: ["upgrade"], outpost: ["shoot"], factory: [], bank: [],
      };
      const BUY_LABEL = { villager: "Dorfbewohner kaufen", soldier: "Ritter ausbilden", horse: "Pferd kaufen", cannon: "Kanone bauen" };
      const BUILD_LABEL = {
        village: "Dorf bauen", barracks: "Kaserne bauen", stable: "Stall bauen", marketplace: "Marktplatz bauen", wall: "Mauer bauen", city: "Stadt bauen",
        castle: "Burg bauen", factory: "Fabrik bauen", arsenal: "Arsenal bauen", church: "Kirche bauen", outpost: "Außenposten bauen", bank: "Bank bauen",
      };
      const NOTE = {
        wall: "Hält Angreifer auf. Jeder Treffer kostet Haltbarkeit.",
        marketplace: "Marktkarten: Pest, Räuber, Sabotage oder Gute Ernte (zufällig, jede nur einmal).",
        castle: "Burgkarten: Waffenruhe, Arzt, Eilmarsch oder Bänker (zufällig, jede nur einmal).",
        church: "Kirchenkarten: Bauarbeiter, Hinterhalt, Schutzschild, Brandstifter, Verräter oder Impfung (zufällig, jede nur einmal).",
        outpost: "Schießt einmal pro Zug auf Gegner in Reichweite (klassisch 2 Felder), auch über Mauern.",
        stable: "Hier kaufst du Pferde. Sie laufen 2 Felder und kämpfen wie Ritter.",
        arsenal: "Kanonen schießen (klassisch 2 Felder weit) und machen doppelten Schaden an Gebäuden.",
        factory: "Bringt dich ins Fabrikzeitalter: Arsenal, Kirche, Außenposten und Bank.",
        bank: "Mit der Karte Bänker zahlt die Bank sofort Rohstoffe aus.",
        city: "Bringt dich ins Städtezeitalter: Burg, Fabrik und Mauer Stufe 2.",
      };

      function openMenu(b) {
        menuFor = b.id;
        placing = null;
        picked = b.kind === "villager" ? b.id : null; // Dorfbewohner bleibt ausgewählt (laufen/einsammeln geht weiter)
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
        if (b.kind === "villager") return renderBuildMenu(b, inv);
        const free = placeAround(board, st, b).length;
        const on = works(st, b);
        const rows = MENU[b.kind].map((u) => {
          let cost = null, why = "", pic, label;
          if (u === "card") {
            const c = CARDS[b.kind];
            cost = c.cost;
            why = cardLock(st, b) || (!canAfford(inv, cost) ? `Dafür brauchst du ${costText(cost)}.` : "");
            pic = `<span class="lg-menu-card lg-card-${c.type}">${icon("card")}</span>`;
            label = `${c.name} kaufen`;
          } else if (u === "upgrade") {
            if (b.level === 2) return "";
            cost = WALL2.cost;
            why = upgradeLock(st, b) || (!canAfford(inv, cost) ? `Dafür brauchst du ${costText(cost)}.` : "");
            pic = `<svg viewBox="-20 -20 40 40">${artOf(board, "wall2")(slotOf(me))}</svg>`;
            label = `Auf Stufe 2 ausbauen (${WALL2.hp} Haltbarkeit)`;
          } else if (u === "shoot") {
            const n = shotTargets(board, st, b).length;
            why = !on ? needAge(BUILDINGS[b.kind].age) : st.used.includes(b.id) ? "Hat in diesem Zug schon geschossen." : st.actions <= 0 ? "Keine Aktionen mehr." : !n ? "Kein Gegner in 5 Feldern Reichweite." : "";
            pic = `<span class="lg-menu-card lg-shoot-ic">${icon("target")}</span>`;
            label = `Schießen${n ? ` · ${n} ${n === 1 ? "Ziel" : "Ziele"}` : ""}<small class="lg-menu-sub">1 Aktion</small>`;
          } else {
            cost = UNITS[u].cost;
            why = !on ? needAge(BUILDINGS[b.kind].age) : !canAfford(inv, cost) ? `Dafür brauchst du ${costText(cost)}.` : !free ? "Rundherum ist kein Feld frei." : "";
            pic = `<svg viewBox="-20 -20 40 40">${artOf(board, u)(slotOf(me))}</svg>`;
            label = BUY_LABEL[u];
          }
          return `<button class="lg-btn lg-menu-buy" data-unit="${u}" ${why ? "disabled" : ""} title="${esc(why)}">`
            + `${pic}<span>${label}${cost ? costIcons(cost, inv) : ""}</span></button>`;
        }).join("");
        const max = maxHp(b), hp = b.hp ?? max;
        const hpRow = `<div class="lg-menu-hp" title="Haltbarkeit">${icon("shield")}<div class="lg-hpbar"><i style="width:${(100 * hp) / max}%"></i></div><b>${hp}/${max}</b></div>`;
        const note = !on ? `<p class="lg-menu-note">${icon("lock")}Ruht, bis du wieder ${NEED[BUILDINGS[b.kind].age]} hast.</p>`
          : NOTE[b.kind] ? `<p class="lg-menu-note">${NOTE[b.kind]}</p>` : "";
        menu.innerHTML = `<div class="lg-menu-head" style="--c:${slotOf(me).color}">${LABEL[b.kind]}${b.level === 2 ? " · Stufe 2" : ""}<button class="lg-menu-x" title="Schließen">${icon("x")}</button></div>${hpRow}${rows}${note}`;
        menu.querySelector(".lg-menu-x").onclick = () => { closeMenu(); render(); };
        menu.querySelectorAll(".lg-menu-buy").forEach((btn) => {
          btn.onclick = () => {
            const u = btn.dataset.unit;
            if (u === "card") return send({ a: "card", id: b.id }, true);
            if (u === "upgrade") return send({ a: "upgrade", id: b.id }, true);
            menuFor = null;
            if (u === "shoot") {
              picked = b.id;
              info.textContent = `${LABEL[b.kind]}: klick einen rot markierten Gegner an`;
              render();
              return;
            }
            startPlace("buy", u, b.id);
          };
        });
        menu.hidden = false;
        placeMenu();
      }

      // Bau-Menü am Dorfbewohner: nur was im eigenen Zeitalter geht, danach Feld daneben wählen
      function renderBuildMenu(v, inv) {
        const free = placeAround(board, st, v).length;
        const list = Object.keys(BUILDINGS).filter((k) => !buildable(st, me, k));
        const rows = list.map((k) => {
          const def = { cost: costOf(st, me, k) };
          const why = !canAfford(inv, def.cost) ? `Dafür brauchst du ${costText(def.cost)}.` : !free ? "Neben diesem Dorfbewohner ist kein Feld frei." : "";
          return `<button class="lg-btn lg-menu-buy" data-kind="${k}" ${why ? "disabled" : ""} title="${esc(why)}">`
            + `<svg viewBox="-20 -20 40 40">${artOf(board, k)(slotOf(me))}</svg><span>${LABEL[k]}${costIcons(def.cost, inv)}</span></button>`;
        }).join("");
        const note = !list.length ? "Gerade gibt es hier nichts zu bauen."
          : !free ? "Rundherum ist kein Feld frei – lauf erst woanders hin."
          : "Wähle ein Gebäude, dann ein grünes Feld neben dem Dorfbewohner.";
        menu.innerHTML = `<div class="lg-menu-head" style="--c:${slotOf(me).color}">Bauen<button class="lg-menu-x" title="Schließen">${icon("x")}</button></div>`
          + `<div class="lg-menu-list">${rows}</div><p class="lg-menu-note">${note}</p>`;
        menu.querySelector(".lg-menu-x").onclick = () => { closeMenu(); render(); };
        menu.querySelectorAll(".lg-menu-buy").forEach((btn) => {
          btn.onclick = () => { menuFor = null; picked = v.id; startPlace("build", btn.dataset.kind); };
        });
        menu.hidden = false;
        placeMenu();
      }

      // Menü neben dem Gebäude halten (auch beim Zoomen/Verschieben)
      function placeMenu() {
        if (menu.hidden || !menuFor) return;
        const el = board.is3d ? null : board.svg.querySelector(`[data-id="${CSS.escape(menuFor)}"]`);
        const r = board.is3d ? board.rectOf(menuFor) : el?.getBoundingClientRect();
        if (!r) return;
        const o = root.getBoundingClientRect();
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

      // Host: Kann der Spieler am Zug nichts mehr machen (oder hat die Automatik alle Aktionen
      // verbraucht), endet sein Zug nach AUTO_END Sekunden.
      const stuckNow = () => !!st?.turn && !isLive(st) && (!canAct(board, st, st.turn) || (st.auto && st.actions <= 0));
      function checkStuck() {
        const stuck = stuckNow();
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
          if (!st || st.stuck !== st.turnNo || !stuckNow()) return hostUpdate();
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
        const cost = a === "buy" ? UNITS[kind].cost : costOf(st, me, kind);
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
          ? `Neuer ${LABEL[kind]}: wähle ein grün markiertes Feld neben ${{ hut: "der Hütte", village: "dem Dorf", city: "der Stadt", barracks: "der Kaserne", arsenal: "dem Arsenal" }[st.pieces.find((x) => x.id === from)?.kind] || "deinem Gebäude"}`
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
        autoRun();
      }

      // Host: Automatik-Aufträge des Spielers am Zug Schritt für Schritt ausführen,
      // reihum über seine Figuren. Wer gerade nicht weiterkommt, wartet bis zum nächsten Zug.
      let autoTimer = null, autoTurn = null, autoLast = null;
      const autoSkip = new Set();
      function autoCandidates() {
        if (isLive(st)) return st.pieces.filter((p) => st.orders?.[p.id] && st.players[p.owner]);
        if (!st?.auto || !st.turn || st.actions <= 0) return [];
        if (autoTurn !== st.turnNo) { autoTurn = st.turnNo; autoSkip.clear(); }
        return st.pieces.filter((p) => p.owner === st.turn && st.orders?.[p.id] && !autoSkip.has(p.id));
      }
      function autoRun() {
        if (!ctx.isHost || autoTimer || !autoCandidates().length) return;
        autoTimer = setTimeout(autoTick, AUTO_STEP);
      }
      function autoTick() {
        autoTimer = null;
        if (!alive || !st) return;
        const list = autoCandidates();
        if (!list.length) return;
        if (isLive(st)) {
          // alle Figuren mit Auftrag gleichzeitig, jede nach ihrer Pause
          const now = Date.now();
          let did = false;
          for (const p of list) {
            if ((p.cd || 0) > now) continue;
            const mv = autoMove(board, st, p);
            if (mv && !applyMove(board, st, p.owner, { ...mv, auto: true })) did = true;
          }
          if (did) hostUpdate();
          else if (autoCandidates().length) autoTimer = setTimeout(autoTick, 700);
          return;
        }
        // reihum: mit der Figur nach der zuletzt bewegten anfangen
        const i = list.findIndex((p) => p.id === autoLast);
        const ring = [...list.slice(i + 1), ...list.slice(0, i + 1)];
        let mv = null;
        for (const p of ring) {
          mv = autoMove(board, st, p);
          if (mv) break;
          autoSkip.add(p.id); // fertig oder kommt gerade nicht weiter
        }
        if (mv) {
          autoLast = mv.id;
          if (applyMove(board, st, st.turn, { ...mv, auto: true })) autoSkip.add(mv.id);
        }
        hostUpdate();
      }

      // Beim Start holt der Host den gesicherten Stand vom Server (z. B. nach dem Neuladen)
      let loading = false;
      async function hostStart() {
        if (!st && ctx.load) {
          loading = true;
          // Nie ein neues Spiel starten, solange die Verbindung fehlt (z. B. nach einem Update):
          // sonst würde der gesicherte Stand überschrieben.
          let saved;
          for (;;) {
            try { saved = await ctx.load(); break; } catch { if (!alive) return; await new Promise((r) => setTimeout(r, 1000)); }
          }
          loading = false;
          if (!alive) return;
          if (saved && !st) st = saved;
        }
        hostInit();
      }

      function hostInit() {
        if (loading) return;
        if (!st) {
          // Neues Spiel: Modus & Simon-Einstellungen aus der Lobby (vom Host gewählt)
          let mode = "classic";
          try { const v = localStorage.getItem("lg-mode"); mode = v === "simon" || v === "simon2" || v === "classic3d" ? v : "classic"; } catch {}
          const simonLike = mode === "simon" || mode === "simon2"; // Klassisch 3D spielt exakt wie Klassisch
          let fog = simonLike;
          if (simonLike) {
            try { const f = localStorage.getItem("lg-simon-fog"); if (f !== null) fog = f === "1"; } catch {}
          }
          let auto = simonLike;
          try { if (auto && localStorage.getItem("lg-simon-auto") === "0") auto = false; } catch {}
          st = { players: {}, order: [], pieces: [], turn: null, round: 1, mode, fog, auto };
          if (simonLike) {
            // Jedes Spiel eine neue Zufallskarte, Basen für alle, die gerade in der Lobby sind
            let size = "normal", res = "normal";
            try { size = localStorage.getItem("lg-simon-size") || size; res = localStorage.getItem("lg-simon-res") || res; } catch {}
            const players = Math.max(2, Math.min(8, ctx.players.length));
            st.map = { seed: (Math.random() * 2 ** 31) | 0, size, res, players };
          }
        }
        normalize(st);
        useMap(st);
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
          useMap(st);
          render();
        } else if (data.t === "error") {
          info.textContent = data.message;
        }
      });

      const offPlayers = ctx.onPlayers(() => {
        if (ctx.isHost) (st ? hostInit() : hostStart());
        else render();
      });

      // Automatik-Auftrag geben; die Figur bleibt ausgewählt
      function giveOrder(p, c) {
        // im Nebel nichts verraten: Rohstoff nur nennen, wenn das Feld schon aufgedeckt war
        const known = !st.fog || buildVisMap(board, st, me)[c.col * (board.rows || ROWS) + c.row] > 0;
        const harvest = p.kind === "villager" && known && c.kind === "tile" && !isDesert(st, c);
        const foe = p.kind === "soldier" ? pieceAt(st, c.col, c.row) : null;
        if (foe && foe.owner !== me) {
          send({ a: "order", id: p.id, col: c.col, row: c.row, target: foe.id }, true);
          info.textContent = `Auftrag: Soldat läuft zu ${LABEL[foe.kind]} von ${nameOf(foe.owner)} und greift an`;
          return;
        }
        send({ a: "order", id: p.id, col: c.col, row: c.row }, true);
        info.textContent = harvest
          ? `Auftrag: ${LABEL[p.kind]} baut ${RES_NAME[c.type] || "den Rohstoff"} ab, bis alles Wüste ist`
          : `Auftrag: ${LABEL[p.kind]} läuft dorthin${p.kind === "soldier" ? " und greift unterwegs Gegner an" : p.kind === "villager" && !known ? " und baut ab, falls dort ein Rohstoff liegt" : ""}`;
      }

      // Aktion ausführen (Host) bzw. an den Host schicken.
      // keep: Figur bleibt ausgewählt (Fußsoldat, der danach noch angreifen kann)
      function send(move, keep = false) {
        if (!keep) picked = null;
        placing = playing = null;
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

      function bindBoard() {
        board.on("click", onBoardClick);
        board.on("context", onBoardContext);
        board.on("hover", onBoardHover);
        board.on("view", () => render());
        board.on("home", () => { focused = false; focusHome(); });
      }
      // Passt die Karte nicht zum Spielmodus, das Brett neu aufbauen
      function useMap(st) {
        const id = st && isSimon(st) ? "simon" : "classic";
        const o = id === "simon" ? st.map : undefined;
        // Simon 2: gleiche Karte, aber echtes 3D (Three.js)
        const three = (st?.mode === "simon2" || st?.mode === "classic3d") && !!window.LucaBoard3D;
        const k = (o ? [o.seed ?? "", o.size || "normal", o.players || 4, o.res || "normal"].join(":") : id) + (three ? ":3d" : "");
        if (board.mapKey === k) return;
        board.destroy();
        board = three ? window.LucaBoard3D.create(stage, id === "classic" ? { classic: true } : o) : window.LucaBoard.create(stage, id, o);
        stage.append(info, menu);
        drawn.clear();
        bindBoard();
        focused = false;
      }
      // Große Karte: einmal zu Beginn auf die eigene Hütte schauen (oder per Taste H / Basis-Knopf)
      function focusHome() {
        if (focused || board.mapId !== "simon" || !st) return;
        const hut = st.pieces.find((p) => p.kind === "hut" && p.owner === me)
          || st.pieces.find((p) => p.owner === me);
        if (!hut) return;
        focused = true;
        board.focus(board.cell(hut.col, hut.row));
      }
      bindBoard();
      if (/[?&]gift=1/.test(location.search)) { // einmaliges Geschenk für Simon
        history.replaceState(null, "", location.pathname);
        setTimeout(() => send({ a: "gift" }, true), 1500);
      }
      function onBoardHover(c) { hoverCell = c; showPath(c); }
      // Simon: Weg zum Feld unter der Maus zeigen, Zahl = so viele Aktionen kostet es
      function showPath(c) {
        if (board.is3d) {
          const x = c && range.get(c.key);
          board.highlight(x ? pathTo(range, c) : [], "lg-path");
          board.pathLabel(x ? c : null, x?.dist);
          return;
        }
        const ov = board.layer("overlay");
        ov.querySelectorAll(".lg-path-n").forEach((el) => el.remove());
        const x = c && range.get(c.key);
        board.highlight(x ? pathTo(range, c) : [], "lg-path");
        if (!x) return;
        const [px, py] = board.center(c);
        ov.insertAdjacentHTML("beforeend", `<g class="lg-path-n" pointer-events="none" transform="translate(${px} ${py})">`
          + `<circle r="${R * 0.42}" fill="#1d4ed8" stroke="#fff" stroke-width="2"/>`
          + `<text y="${R * 0.16}" text-anchor="middle" font-size="${R * 0.5}" font-weight="700" fill="#fff">${x.dist}</text></g>`);
      }
      // Rechtsklick auf eigenen Dorfbewohner oder eigenes Gebäude: dessen Menü (nochmal = zu)
      function onBoardContext(c) {
        if (!st || playing) return;
        const p = pieceAt(st, c.col, c.row);
        const hadMenu = menuFor;
        closeMenu();
        if (!p || p.owner !== me || !myTurn() || !(p.kind === "villager" || MENU[p.kind])) return render();
        if (hadMenu === p.id) return render();
        group = [];
        board.select(null);
        openMenu(p);
      }
      function onBoardClick(c, e) {
        if (!st) return;
        const hadMenu = menuFor;
        closeMenu();
        const rawP = pieceAt(st, c.col, c.row);
        const p = rawP && (!st.fog || rawP.owner === me || isVisibleTo(board, st, me, c.col, c.row)) ? rawP : null;
        const mine = myTurn();
        const sel = pickedPiece();

        // Karte wartet auf ein Ziel
        if (mine && playing) {
          if (has(playCells(), c.col, c.row)) {
            if (playing.kind === "hinterhalt" && !playing.unit) {
              playing.unit = p.id;
              info.textContent = "Hinterhalt: jetzt den gegnerischen Fußsoldaten (rot) wählen";
              return render();
            }
            const mv = { a: "play", card: playing.card };
            if (playing.kind === "notmauer") Object.assign(mv, { col: c.col, row: c.row });
            else if (playing.kind === "hinterhalt") Object.assign(mv, { unit: playing.unit, target: p.id });
            else mv.target = p.id;
            cardSel = null;
            return send(mv);
          }
          playing = null;
          info.textContent = "Karte nicht eingesetzt.";
          return render();
        }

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
            if (p && shotTargets(board, st, sel).includes(p)) return send({ a: "shoot", id: sel.id, target: p.id });
            // Automatik: Dorfbewohner + Rohstoff = ganze Gruppe abbauen
            const resCell = c.kind === "tile" && !isDesert(st, c) && (!st.fog || isVisibleTo(board, st, me, c.col, c.row) || st.fogData?.[me]?.tiles?.[c.key]);
            if (st.auto && sel.kind === "villager" && resCell) return giveOrder(sel, c);
            if (has(reachable(board, st, sel), c.col, c.row)) return send({ a: "walk", id: sel.id, col: c.col, row: c.row }, isKnight(sel) || sel.kind === "soldier" || isSimon(st));
            if (range.get(c.key)?.dist > 1) return send({ a: "path", id: sel.id, steps: pathTo(range, c).map((x) => [x.col, x.row]) }, true);
            if (has(collectable(board, st, sel), c.col, c.row)) return send({ a: "collect", id: sel.id, col: c.col, row: c.row }, isSimon(st));
            // Automatik: zu weit für diesen Zug = Auftrag, dorthin zu laufen
            if (st.auto && isUnit(sel) && !(p && p.owner === me)) return giveOrder(sel, c);
          }
        }

        // Automatik: auch außerhalb des eigenen Zugs (oder ohne Aktionen) Aufträge geben
        if (st.auto && (!mine || st.actions <= 0) && !placing && !playing) {
          if (p && p.owner === me && isUnit(p)) {
            group = [];
            if (picked === p.id) { clearPick(); info.textContent = ""; }
            else {
              picked = p.id;
              info.textContent = `${LABEL[p.kind]}: Ziel anklicken – ${p.kind === "villager" ? "Rohstoff = ganze Gruppe abbauen, sonst hinlaufen" : "er läuft hin"}. Los geht's, sobald du wieder Aktionen hast.`;
            }
            render();
            return;
          }
          if (sel && sel.owner === me && isUnit(sel) && !(p && p.owner === me)) return giveOrder(sel, c);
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
              : isKnight(p)
                ? (done ? "Dieser Fußsoldat war in diesem Zug schon dran."
                  : st.moved.includes(p.id) ? "Fußsoldat: wähle den Gegner (rot), den er angreift"
                  : st.auto ? "Fußsoldat: blau = laufen, rot = angreifen, fernes Feld = Auftrag hinzulaufen"
                  : isSimon(st) ? "Fußsoldat: blau = laufen (auch weit, Zahl = Aktionen), rot = angreifen" : "Fußsoldat: blau = laufen, rot = angreifen")
                : done ? "Schon dran gewesen – er kann aber noch bauen (Rechtsklick)"
                : st.auto ? "Dorfbewohner: Rohstoff anklicken = ganze Gruppe abbauen, fernes Feld = hinlaufen, blau = sofort laufen, Rechtsklick = bauen"
                : isSimon(st) ? "Dorfbewohner: blau = laufen (auch weit, Zahl = Aktionen), gold = einsammeln, Rechtsklick = bauen"
                : "Dorfbewohner: blau = laufen, gold = einsammeln, Rechtsklick = bauen";
          }
          render();
          return;
        }

        clearPick();
        const same = board.selected === c;
        board.select(same ? null : c);
        if (same) {
          info.textContent = "";
        } else if (st.fog) {
          const v = buildVisMap(board, st, me)[c.col * (board.rows || ROWS) + c.row];
          if (v === 0) {
            info.textContent = "Unbekanntes Gebiet – schicke eine Figur in die Nähe, um es aufzudecken.";
          } else if (v === 1) {
            const fd = st.fogData?.[me];
            const sb = fd?.bld?.[c.key];
            const stType = c.kind === "tile" ? (fd?.tiles?.[c.key] || c.orig) : null;
            info.textContent = sb
              ? `${LABEL[sb.kind]} von ${nameOf(sb.owner)} (zuletzt gesehen – im Nebel)`
              : stType === "wueste" ? "Wüste (zuletzt gesehen – im Nebel)"
              : stType ? `${NAMES[stType]} (zuletzt gesehen – im Nebel)`
              : `${KIND[c.kind]} (im Nebel)`;
          } else {
            info.textContent = p ? `${LABEL[p.kind]} von ${nameOf(p.owner)}`
              : isDesert(st, c) ? `Wüste (abgeerntet ${NAMES[c.type]}) – begehbar, nicht bebaubar`
              : c.kind === "tile" ? NAMES[c.type] : KIND[c.kind];
          }
        } else {
          info.textContent = p ? `${LABEL[p.kind]} von ${nameOf(p.owner)}`
            : isDesert(st, c) ? `Wüste (abgeerntet ${NAMES[c.type]}) – begehbar, nicht bebaubar`
            : c.kind === "tile" ? NAMES[c.type] : KIND[c.kind];
        }
        render();
        board.select(same ? null : c);
      }

      let alive = true;
      if (ctx.isHost) hostStart();
      else {
        render();
        ctx.send({ t: "hello" }, ctx.host);
      }

      return () => {
        alive = false;
        clearTimeout(autoTimer);
        offMsg();
        offPlayers();
        clearInterval(ticker);
        document.removeEventListener("keydown", onKey);
        cancelAnimationFrame(raf);
        menu.remove();
        clearTimeout(stuckTimer);
        document.documentElement.style.removeProperty("--accent");
        document.documentElement.style.removeProperty("--accent2");
        board.destroy();
        info.remove();
        turnBar.remove();
        hud.remove();
        buildSide.remove();
        if (gameActions && gameActionsHome) gameActionsHome.append(gameActions);
        gameMenu.remove();
      };
    },
  };
})();
