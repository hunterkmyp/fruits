// 배틀 통신 · 서버컴 대전 서버 판. net.js(Firestore 대기실 + WebRTC) 와 같은 FP_NET 모양을 그대로 씀.
//   서버가 켜져 있으면: 대기실 = 서버 "lobby" 방, 경기 = 서버 경기 방 (상태를 0.11초마다 보내고 서버가 묶어서 돌려줌)
//   서버가 꺼져 있거나 주소가 비어 있으면: 예전 net.js 를 그대로 씀
(() => {
  // 서버컴 대전 서버 주소. Cloudflare Tunnel 등을 연 뒤 적는다 (예: "wss://game.example.com"). 비어 있으면 Firestore 판만 씀
  const GAME_SERVER = window.FP_GAME_SERVER !== undefined ? window.FP_GAME_SERVER : "";
  const FB = window.FP_NET, GN = window.GameNet; if (!FB) return;
  const id = FB.id, sleep = ms => new Promise(r => setTimeout(r, ms));
  let via = FB; // 지금 쓰는 판 (대기실에 들어갈 때 정함)

  async function up() { return !!(GAME_SERVER && GN && await GN.check(GAME_SERVER, 2000)); }
  const clean = o => { const d = {}; for (const k of ["r", "s", "inv", "go", "pl"]) if (o[k] !== undefined) d[k] = o[k]; return d; };

  /* ---------- 대기실: 서버 "lobby" 방. 자리 정보 = 예전 on/{id} 문서와 같은 칸 */
  const S = { net: null, last: null, me: null, run: 0, cb: null, fail: null };
  const list = room => room.players.map(p => ({ id: (p.data || {}).id, n: p.nick, r: p.data.r || "", s: p.data.s | 0, inv: p.data.inv || "", go: +p.data.go || 0, pl: p.data.pl || "" }))
    .filter(p => /^[0-9a-f]{16}$/.test(p.id || "") && p.s >= 0);
  async function open(my) {
    const net = await GN.connect({ url: GAME_SERVER, game: "fruits", nick: S.me.n });
    if (my !== S.run) { net.close(); return; }
    S.net = S.last = net;
    net.on("room", r => { if (my === S.run && S.cb) S.cb(list(r)); });
    net.on("down", () => { if (my !== S.run) return; S.net = null; if (S.fail) S.fail(new Error("down")); again(my); });
    await net.enter("lobby");
    net.data({ id, ...clean(S.me) });
  }
  async function again(my) { // 끊기면 3초마다 다시 붙음
    while (my === S.run) { await sleep(3000); if (my !== S.run) return; try { await open(my); return; } catch (e) { /* 다시 */ } }
  }
  const srvLobby = {
    async enter(n, cb, fail) {
      const my = ++S.run; S.me = { n, r: "", s: 0, inv: "", go: 0, pl: "" }; S.cb = cb; S.fail = fail;
      try { await open(my); } catch (e) { if (my === S.run) { S.run++; S.me = null; } throw e; }
    },
    set(o) { if (!S.me) return; Object.assign(S.me, o); if (S.net) S.net.data(clean(o)); },
    poke() { if (S.me && S.net) S.net.data(clean(S.me)); },
    get me() { return S.me; },
    leave() { if (!S.me) return; S.run++; S.me = null; if (S.net) S.net.close(); S.net = null; }
  };

  /* ---------- 경기: 경기 번호로 이름 방에 모여 상태를 주고받음 */
  function srvMatch(mid, peers, state, onState) {
    let dead = false, net = null, last = "";
    const name = ("m" + mid).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48), want = new Set(peers);
    const who = slot => { const p = net && net.room && net.room.players.find(q => q.slot === +slot); return p && p.data && p.data.id; };
    (async () => {
      for (let i = 0; i < 4 && !dead; i++) {
        try {
          net = await GN.connect({ url: GAME_SERVER, game: "fruits", nick: (S.me && S.me.n) || "" });
          if (dead) return net.close();
          net.on("snap", s => { for (const k in s) { const p = who(k); if (!p || !want.has(p)) continue; try { const o = JSON.parse(s[k]); if (o && typeof o === "object") onState(p, o, 1); } catch {} } });
          net.on("down", () => { net = null; });
          await net.enter(name); net.data({ id }); return;
        } catch (e) { net = null; await sleep(800); }
      }
    })();
    const tick = setInterval(() => { if (!net || !net.room) return; try { last = state(); net.state(last); } catch {} }, 110);
    return {
      get direct() { return net && net.room ? net.room.players.filter(p => p.data && want.has(p.data.id)).length : 0; },
      close() { // 마지막 상태를 한 번 더 보내고 닫음
        if (dead) return; dead = true; clearInterval(tick);
        if (net) { try { net.state(state()); } catch {} const n = net; setTimeout(() => n.close(), 800); }
      }
    };
  }

  /* ---------- 앞에 끼우기: 대기실에 들어갈 때 서버가 켜져 있으면 서버 판 */
  const lobby = {
    async enter(n, cb, fail) {
      if (await up()) { try { await srvLobby.enter(n, cb, fail); via = "srv"; return; } catch (e) { /* 서버가 막 꺼졌으면 예전 판 */ } }
      via = FB; return FB.lobby.enter(n, cb, fail);
    },
    set(o) { return via === "srv" ? srvLobby.set(o) : FB.lobby.set(o); },
    poke() { return via === "srv" ? srvLobby.poke() : FB.lobby.poke(); },
    get me() { return via === "srv" ? srvLobby.me : FB.lobby.me; },
    leave() { return via === "srv" ? srvLobby.leave() : FB.lobby.leave(); }
  };
  window.FP_NET = {
    id,
    now: () => (via === "srv" && S.last ? S.last.now() : FB.now()), // 서버 시계 (잠깐 끊겨도 마지막으로 맞춘 시계)
    lobby,
    match: (mid, peers, state, onState) => (via === "srv" ? srvMatch(mid, peers, state, onState) : FB.match(mid, peers, state, onState)),
    get via() { return via === "srv" ? "server" : "firebase"; }
  };
})();
