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
//
// Das Spielfeld (Raster, Plättchen, Zoom, Klicks) steckt in board.js.
window.LucaGame = {
  mount(root, ctx) {
    const board = window.LucaBoard.create(root);
    const { NAMES } = window.LucaBoard;
    const KIND = { market: "Markt", mark: "Graues Feld", empty: "Leeres Feld" };
    const label = (c) => (c.kind === "tile" ? NAMES[c.type] : KIND[c.kind]);

    // Infozeile oben links: zeigt das ausgewählte Feld
    const info = document.createElement("div");
    info.className = "lg-cell-info";
    root.append(info);

    // Feld anklicken = auswählen, nochmal klicken = abwählen.
    // Hier kommt später die Spiellogik dran (bauen, setzen, handeln ...).
    board.on("click", (c) => {
      const next = board.selected === c ? null : c;
      board.select(next);
      info.textContent = next ? label(next) : "";
    });

    return () => {
      board.destroy();
      info.remove();
    };
  },
};
