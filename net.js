// 배틀 통신. 대기실 = Firestore on/{id}, 경기 = 기기끼리 직접(WebRTC), 안 되면 Firestore bt/{id} 로 2초마다
(() => {
  const DB = "projects/fruits-13d91/databases/(default)/documents";
  const BASE = window.FP_RANK_BASE || "https://firestore.googleapis.com/v1/";
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const id = (() => { const u = new Uint8Array(8); crypto.getRandomValues(u); return Array.from(u, b => b.toString(16).padStart(2, "0")).join(""); })(); // 창마다 다른 번호
  let off = 0, rtt = 1e9; const now = () => Date.now() + off; // 서버 시계
  async function call(method, path, body, keepalive) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 7000);
    try {
      const r = await fetch(BASE + DB + path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body), signal: ac.signal, cache: "no-store", keepalive: !!keepalive });
      if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status });
      return await r.json();
    } finally { clearTimeout(t); }
  }
  const enc = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" ? { integerValue: String(v) } : { stringValue: v }]));
  const put = async (path, o, ka) => {
    const a = Date.now(), r = await call("POST", ":commit", { writes: [{ update: { name: `${DB}/${path}`, fields: enc(o) }, updateTransforms: [{ fieldPath: "t", setToServerValue: "REQUEST_TIME" }] }] }, ka), b = Date.now();
    const s = Date.parse(r.commitTime); if (s && b - a < rtt * 1.5) { rtt = Math.min(rtt, b - a); off = s - (a + b) / 2; } // 느린 응답으로 시계가 흔들리지 않게
  };
  const del = path => call("DELETE", "/" + path).catch(() => {});
  const get = async path => { try { return (await call("GET", "/" + path)).fields.d.stringValue; } catch (e) { if (e.status === 404) return ""; throw e; } };
  const q = (op, ms, limit) => call("POST", ":runQuery", { structuredQuery: { from: [{ collectionId: "on" }], where: { fieldFilter: { field: { fieldPath: "t" }, op, value: { timestampValue: new Date(ms).toISOString() } } }, orderBy: [{ field: { fieldPath: "t" }, direction: "DESCENDING" }], limit } });

  /* ---------- 대기실: 내 상태를 알리고 접속한 사람 목록을 받음 ---------- */
  // n 닉네임, r 방(방장 번호), s 0 대기 1 방에 있음 2 경기 중 -1 나감, inv 도전할 사람, go 시작 시각, pl 참가자
  let me = null, dirty = false, sent = 0, wake = null, run = 0;
  const flush = async () => { dirty = false; sent = Date.now(); try { await put("on/" + id, me); } catch (e) { dirty = true; throw e; } };
  const lobby = {
    async enter(n, cb, fail) {
      const my = ++run; me = { n, r: "", s: 0, inv: "", go: 0, pl: "" }; await flush(); // 규칙이 없으면 여기서 403
      q("LESS_THAN", now() - 36e5, 20).then(r => r.forEach(x => x.document && del("on/" + x.document.name.split("/").pop()))).catch(() => {}); // 오래된 흔적 정리
      (async () => {
        let bad = 0, alone = false;
        while (my === run) {
          try {
            if (dirty || Date.now() - sent > 7000) await flush();
            if (me.s < 2) {
              const rows = await q("GREATER_THAN", now() - 20000, 30); if (my !== run) return;
              alone = rows.length < 2; cb(rows.filter(x => x.document).map(x => { const f = x.document.fields; return { id: x.document.name.split("/").pop(), n: f.n.stringValue, r: f.r.stringValue, s: +f.s.integerValue, inv: f.inv.stringValue, go: +f.go.integerValue, pl: f.pl.stringValue }; }).filter(p => p.s >= 0));
            }
            bad = 0;
          } catch (e) { if (my !== run) return; if (++bad > 2) fail(e); }
          await new Promise(r => { const t = setTimeout(r, me.s === 1 ? 1300 : me.s === 2 ? 3000 : alone ? 4000 : 2200); wake = () => { clearTimeout(t); r(); }; }); wake = null;
        }
      })();
    },
    set(o) { if (!me) return; Object.assign(me, o); dirty = true; if (wake) wake(); },
    poke() { if (me) { dirty = true; if (wake) wake(); } }, // 화면으로 돌아오면 바로 다시 알림
    get me() { return me; },
    leave() { if (!me) return; run++; const o = { ...me, r: "", s: -1, inv: "", pl: "" }; me = null; put("on/" + id, o, true).catch(() => {}); }
  };

  /* ---------- 경기: 상태를 통째로 되풀이해 보냄(하나 잃어버려도 다음 것으로 맞춰짐) ---------- */
  function match(mid, peers, state, onState) {
    let dead = false; const links = {}, ICE = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };
    const got = (p, s) => { try { const o = JSON.parse(s); if (o && typeof o === "object") onState(p, o, links[p].open ? 1 : 0); } catch {} };
    const gather = pc => new Promise(ok => { if (pc.iceGatheringState === "complete") return ok(); const t = setTimeout(ok, 2500); pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete") { clearTimeout(t); ok(); } }); });
    const wait = async path => { for (let i = 0; i < 22 && !dead; i++) { try { const d = await get(path); if (d) return d; } catch {} await sleep(900); } return ""; };
    async function link(p) {
      const L = links[p] = { open: false, dc: null, pc: null, at: 0 }; if (!window.RTCPeerConnection || window.FP_NO_RTC) return;
      const mine = `bt/${mid}_${id}_${p}`, his = `bt/${mid}_${p}_${id}`;
      try {
        const pc = L.pc = new RTCPeerConnection(ICE), dc = L.dc = pc.createDataChannel("s", { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
        dc.onopen = () => { L.open = true; del(mine); }; dc.onclose = () => { L.open = false; }; dc.onmessage = e => { L.at = Date.now(); got(p, e.data); };
        if (id < p) { await pc.setLocalDescription(await pc.createOffer()); await gather(pc); if (dead) return; await put(mine, { d: pc.localDescription.sdp }); const d = await wait(his); if (d && !dead) await pc.setRemoteDescription({ type: "answer", sdp: d }); }
        else { const d = await wait(his); if (!d || dead) return; await pc.setRemoteDescription({ type: "offer", sdp: d }); await pc.setLocalDescription(await pc.createAnswer()); await gather(pc); if (!dead) await put(mine, { d: pc.localDescription.sdp }); }
      } catch {}
    }
    peers.forEach(link);
    const fast = setInterval(() => { let s = ""; for (const p of peers) { const L = links[p]; if (L.open && L.dc.readyState === "open" && L.dc.bufferedAmount < 16000) try { L.dc.send(s || (s = state())); } catch {} } }, 110);
    const slowOnes = () => peers.filter(p => !links[p].open || Date.now() - links[p].at > 4000);
    let wrote = false;
    const post = async () => { wrote = true; await put(`bt/${mid}_${id}`, { d: state() }).catch(() => {}); };
    (async () => { await sleep(2500); while (!dead) { const l = slowOnes(); if (l.length) { await post(); await Promise.all(l.map(p => get(`bt/${mid}_${p}`).then(s => s && !dead && got(p, s)).catch(() => {}))); } await sleep(1900); } })();
    return {
      get direct() { return peers.filter(p => links[p].open).length; },
      close() { // 마지막 상태를 한 번 더 보내고 닫음
        if (dead) return; const s = state(); for (const p of peers) if (links[p].open) try { links[p].dc.send(s); } catch {}
        if (slowOnes().length) post(); dead = true; clearInterval(fast);
        setTimeout(() => peers.forEach(p => { if (links[p].pc) links[p].pc.close(); }), 800);
        setTimeout(() => { if (wrote) del(`bt/${mid}_${id}`); peers.forEach(p => del(`bt/${mid}_${id}_${p}`)); }, 25000);
      }
    };
  }
  window.FP_NET = { id, now, lobby, match }; // net-server.js 가 서버컴 대전 서버 판을 앞에 끼움 (서버가 꺼져 있으면 이 판을 씀)
})();
