/* 공용 실시간 대전 서버 클라이언트 (브라우저용, 다른 파일 필요 없음)
 * 쓰는 법은 docs/새-게임-붙이기.md 참고.
 *
 *   const ok = await GameNet.check(URL);            // 서버가 켜져 있나 (false 면 예전 방식이나 "서버 꺼짐" 표시)
 *   const net = await GameNet.connect({ url: URL, game: "mygame", nick: "홍길동" });
 *   await net.create({ meta: { map: 2 } });         // 번호 방 만들기 → net.room.code
 *   await net.join("1234");                          // 번호로 들어가기
 *   await net.enter("lobby");                        // 이름 방 (없으면 만들어짐)
 *   net.state(obj);   // 자주 보내는 상태 (위치 등). 서버가 마지막 것만 모아 tick 마다 돌려줌
 *   net.data(obj);    // 내 자리 정보 (배 종류, 기록 등). 바뀔 때만
 *   net.event(obj);   // 한 번짜리 알림 (도착, 한마디)
 *   net.meta(obj); net.start();                      // 방장만
 *   net.on("room", r => ...); net.on("snap", (states, now) => ...); net.on("event", (d, fromSlot) => ...);
 *   net.on("down", why => ...);                      // 서버와 끊김
 */
(function () {
  "use strict";
  const httpOf = (url) => String(url).replace(/^ws(s?):\/\//, "http$1://").replace(/\/+$/, "");
  const wsOf = (url) => String(url).replace(/^http(s?):\/\//, "ws$1://").replace(/\/+$/, "");

  async function check(url, ms) {
    if (!url) return false;
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms || 2500);
    try { const r = await fetch(httpOf(url) + "/health", { cache: "no-store", signal: ac.signal }); if (!r.ok) return false; const j = await r.json(); return !!(j && j.ok); }
    catch (e) { return false; }
    finally { clearTimeout(t); }
  }

  function connect(o) {
    return new Promise((resolve, reject) => {
      if (!o || !o.url || !o.game) return reject(new Error("url 과 game 이 필요합니다"));
      let ws; try { ws = new WebSocket(wsOf(o.url)); } catch (e) { return reject(e); }
      const hs = {}, waits = [];
      let off = 0, best = 1e9, done = false, pingT = 0, closed = false, refN = 0;
      const emit = (k, ...a) => { (hs[k] || []).slice().forEach((f) => { try { f(...a); } catch (e) { console.error(e); } }); };
      const tx = (m) => { if (ws.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; };
      const ping = () => tx({ t: "ping", a: Date.now() });
      const timer = setTimeout(() => { if (!done) { done = true; try { ws.close(); } catch (e) { /* 무시 */ } reject(new Error("서버 응답 없음")); } }, o.timeout || 6000);

      const net = {
        id: "", game: o.game, room: null, slot: -1, states: {}, alive: true,
        now: () => Date.now() + off,                     // 서버 시각 (모든 사람이 같은 시계)
        on(k, f) { (hs[k] = hs[k] || []).push(f); return net; },
        off(k, f) { hs[k] = (hs[k] || []).filter((x) => x !== f); return net; },
        // 방 들어가기: 성공하면 방 정보, 실패하면 Error(code)
        create: (x) => ask({ t: "create", meta: x && x.meta, max: x && x.max, open: x && x.open }),
        join: (code) => ask({ t: "join", code: String(code) }),
        enter: (name, x) => ask({ t: "enter", name, max: x && x.max }),
        quick: (x) => ask({ t: "quick", meta: x && x.meta, max: x && x.max }),
        leave() { net.room = null; net.slot = -1; net.states = {}; tx({ t: "leave" }); },
        meta: (d) => tx({ t: "meta", d }),
        start: () => tx({ t: "start" }),
        data: (d) => tx({ t: "data", d }),
        state: (d) => tx({ t: "state", d }),
        event: (d, to) => tx({ t: "event", d, to }),
        nick: (n) => tx({ t: "nick", nick: n }),
        get isHost() { return !!net.room && net.room.host === net.slot; },
        close() { closed = true; net.alive = false; clearInterval(pingT); try { ws.close(1000); } catch (e) { /* 무시 */ } },
      };
      function ask(m) {
        return new Promise((ok, bad) => {
          m.ref = ++refN; const w = { ok, bad, ref: m.ref, t: setTimeout(() => { remove(); bad(Object.assign(new Error("응답 없음"), { code: "timeout" })); }, 6000) };
          const remove = () => { const i = waits.indexOf(w); if (i >= 0) waits.splice(i, 1); clearTimeout(w.t); };
          w.remove = remove; waits.push(w);
          if (!tx(m)) { remove(); bad(Object.assign(new Error("서버와 끊김"), { code: "down" })); }
        });
      }

      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.t === "welcome") { net.id = m.id; off = m.now - Date.now(); done = true; clearTimeout(timer); ping(); setTimeout(ping, 400); pingT = setInterval(ping, 5000); resolve(net); }
        else if (m.t === "pong") { const t = Date.now(), rtt = t - m.a; if (rtt <= best + 30) { best = Math.min(best, rtt); off = m.now - (m.a + t) / 2; } net.rtt = rtt; }
        else if (m.t === "joined") { net.room = m.room; net.slot = m.slot; net.states = {}; const i = waits.findIndex((w) => w.ref === m.ref), w = waits[i >= 0 ? i : 0]; if (w) { w.remove(); w.ok(m.room); } emit("room", m.room); }
        else if (m.t === "room") { if (!net.room) return; net.room = m.room; for (const k in net.states) if (!m.room.players.some((p) => String(p.slot) === k)) delete net.states[k]; emit("room", m.room); }
        else if (m.t === "snap") { Object.assign(net.states, m.s); emit("snap", m.s, m.now); }
        else if (m.t === "event") emit("event", m.d, m.from);
        else if (m.t === "left") { net.room = null; net.slot = -1; }
        else if (m.t === "error") { const e = Object.assign(new Error(m.msg || m.code), { code: m.code }); const i = m.ref != null ? waits.findIndex((w) => w.ref === m.ref) : -1; if (i >= 0) { const w = waits[i]; w.remove(); w.bad(e); } else emit("error", e); }
        else if (m.t === "bye") emit("down", "shutdown");
      };
      ws.onopen = () => tx({ t: "hello", game: o.game, nick: o.nick || "" });
      ws.onerror = () => { /* onclose 가 뒤따름 */ };
      ws.onclose = (ev) => {
        clearInterval(pingT); net.alive = false;
        waits.splice(0).forEach((w) => { clearTimeout(w.t); w.bad(Object.assign(new Error("서버와 끊김"), { code: "down" })); });
        if (!done) { done = true; clearTimeout(timer); return reject(new Error("서버에 연결할 수 없습니다")); }
        if (!closed) emit("down", ev.reason || "closed");
      };
    });
  }

  const api = { check, connect, version: "1.0.0" };
  if (typeof window !== "undefined") window.GameNet = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
