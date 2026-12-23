// 온라인 순위: Firebase fruits-13d91 / Firestore scores (firestore.rules 의 형식 그대로)
(() => {
  const DB = "projects/fruits-13d91/databases/(default)/documents";
  const BASE = window.FP_RANK_BASE || "https://firestore.googleapis.com/v1/";
  const call = async (path, body) => {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 7000);
    try {
      const r = await fetch(BASE + DB + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ac.signal });
      if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status });
      return await r.json();
    } finally { clearTimeout(t); }
  };
  let cache = null, at = 0;
  window.FP_RANK = {
    async top(force) {
      if (!force && cache && Date.now() - at < 60000) return cache;
      const rows = await call(":runQuery", { structuredQuery: { from: [{ collectionId: "scores" }], orderBy: [{ field: { fieldPath: "score" }, direction: "DESCENDING" }], limit: 50 } });
      const seen = new Set(), out = [];
      for (const r of rows) {
        const f = r.document && r.document.fields; if (!f) continue;
        const n = f.nickname.stringValue; if (seen.has(n)) continue; seen.add(n); // 닉네임마다 최고 기록 하나
        out.push({ n, s: +f.score.integerValue, w: +f.watermelons.integerValue });
      }
      at = Date.now(); return cache = out.slice(0, 10);
    },
    async send(nickname, score, watermelons) {
      const u = new Uint8Array(10); crypto.getRandomValues(u);
      const id = Array.from(u, b => b.toString(16).padStart(2, "0")).join("");
      await call(":commit", { writes: [{
        update: { name: `${DB}/scores/${id}`, fields: { nickname: { stringValue: nickname }, score: { integerValue: String(score) }, watermelons: { integerValue: String(watermelons) } } },
        updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }], currentDocument: { exists: false } }] });
      cache = null;
    }
  };
})();
