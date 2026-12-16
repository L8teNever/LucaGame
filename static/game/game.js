// Platzhalter für das eigentliche Spiel.
//
// Schnittstelle: Die Lobby ruft window.LucaGame.mount(root, ctx) auf, sobald der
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
window.LucaGame = {
  mount(root, ctx) {
    root.innerHTML = `
      <div style="height:100%;display:grid;place-items:center;text-align:center;color:#8b91a7">
        <div>
          <div style="font-size:64px">🕹️</div>
          <h2 style="color:#e8eaf2;margin:8px 0">Hier kommt das Spiel hin</h2>
          <p>${ctx.players.length} Spieler verbunden. Test: Klick schickt allen ein 👋.</p>
          <button class="btn primary" id="wave">👋 Winken</button>
          <ul id="log" style="list-style:none;padding:0;margin-top:18px"></ul>
        </div>
      </div>`;
    const log = root.querySelector("#log");
    const name = (email) => ctx.players.find((p) => p.email === email)?.name || email;
    const add = (t) => { const li = document.createElement("li"); li.textContent = t; log.prepend(li); };

    root.querySelector("#wave").onclick = () => {
      ctx.send({ kind: "wave" });
      add("Du hast gewunken");
    };
    const off = ctx.onMessage((data, from) => {
      if (data.kind === "wave") add(`${name(from)} winkt dir 👋`);
    });
    return () => off();
  },
};
