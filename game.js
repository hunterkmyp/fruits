// 과일팡 본체. 길이 단위는 상자 안쪽 420×580 (y 는 아래로), 물리는 planck.js(Box2D)
(() => {
"use strict";
const TIERS = [
  { name: "체리", r: 15, pts: 2, juice: ["#d3123a", "#8c0626"] },
  { name: "딸기", r: 20, pts: 4, juice: ["#f5334a", "#ffd76a"] },
  { name: "포도", r: 25, pts: 8, juice: ["#8b4fd6", "#c9a2f5"], light: 1 },
  { name: "귤", r: 31, pts: 16, juice: ["#ffa31f", "#ffd08a"] },
  { name: "감", r: 37, pts: 24, juice: ["#ff7a1c", "#ffb072"] },
  { name: "사과", r: 44, pts: 36, juice: ["#e92f36", "#fff0c9"] },
  { name: "배", r: 51, pts: 50, juice: ["#f0c364", "#fffbe6"] },
  { name: "복숭아", r: 58, pts: 70, juice: ["#ff9aa3", "#ffe3c4"] },
  { name: "파인애플", r: 66, pts: 96, juice: ["#ffc72e", "#fff1a3"] },
  { name: "멜론", r: 74, pts: 128, juice: ["#a9d86e", "#f0f6c0"] },
  { name: "수박", r: 84, pts: 200, juice: ["#ff4b55", "#5fc04e"], light: 1 }
];
const TOP = TIERS.length - 1, SPAWN = 5;            // 체리~감까지만 떨어뜨림
const W = 420, H = 580, LINE = 92, DROP_Y = 46, LIMIT = 3; // 경계선 위에 3초 머물면 끝
const VX = -40, VY = -62, VW = 500, VH = 752;       // 캔버스에 보이는 범위
const S = 30, DT = 1 / 60;                          // 30px = 1m
const pl = planck, V = pl.Vec2;
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};
const BEST = "fruit_merge_best_v1", RANKS = "fruit_merge_top5_v1", SAVE = "fruit_pop_save_v2", OPT = "fruit_pop_opt_v2";
const opt = Object.assign({ m: .5, s: .8, song: "calm", vib: 1, nick: "" }, store.get(OPT, {}));
const saveOpt = () => store.set(OPT, opt);
const snd = window.FP_SOUND, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const buzz = p => { if (opt.vib && navigator.vibrate) try { navigator.vibrate(p); } catch {} };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const num = n => Number(n).toLocaleString("ko-KR");

/* ---------- 상태 ---------- */
let world, fruits = [], ghosts = [], drops = [], rings = [], pops = [];
let g;                       // 한 판의 값
let mode = "menu";           // menu | play | pause | ending | end
let aim = W / 2, aimShown = W / 2, clock = 0, quake = 0, picking = false, keys = {}, holding = false;
const newGame = () => ({ score: 0, melons: 0, swap: 2, shake: 2, pick: 1, cur: rnd(), next: rnd(), cool: 0, danger: 0, combo: 0, comboT: 0, best: 0, drops: 0, maxCombo: 0 });
function rnd() { return Math.floor(Math.random() * SPAWN); }

/* ---------- 물리 ---------- */
function makeWorld() {
  world = new pl.World({ gravity: V(0, 50), allowSleep: true });
  const wall = world.createBody(), f = { friction: .35, restitution: .05 };
  // 벽은 두꺼운 상자 → 뚫고 나가지 않음
  wall.createFixture(pl.Box(20, 5, V(W / 2 / S, H / S + 5)), f);
  wall.createFixture(pl.Box(5, 40, V(-5, H / 2 / S)), { friction: .1, restitution: .05 });
  wall.createFixture(pl.Box(5, 40, V(W / S + 5, H / 2 / S)), { friction: .1, restitution: .05 });
  world.on("post-solve", (c, imp) => {
    const n = imp.normalImpulses[0]; if (!n) return;
    for (const b of [c.getFixtureA().getBody(), c.getFixtureB().getBody()]) {
      const o = b.getUserData(); if (!o) continue;
      const k = n / b.getMass();
      if (k > 7) { o.wow = Math.max(o.wow, .28); o.sq = Math.max(o.sq, Math.min(.1, k * .005)); }
      if (k > 9 && clock - o.hitT > .18) { o.hitT = clock; snd.fx("thud", o.t, k * .01); }
    }
  });
}
function shape(o, r) {
  if (o.fx) o.body.destroyFixture(o.fx);
  o.fx = o.body.createFixture(pl.Circle(r / S), { density: 1, friction: .3, restitution: .12 }); o.cr = r;
}
function addFruit(t, x, y, a = 0, vx = 0, vy = 0, grow = false) {
  const body = world.createBody({ type: "dynamic", position: V(x / S, y / S), angle: a, linearVelocity: V(vx, vy), angularDamping: .6, linearDamping: .05 });
  const o = { t, body, x, y, a, px: x, py: y, pa: a, age: 0, wow: 0, sq: 0, hitT: 0, blink: Math.random() * 4, grow: grow ? 0 : 1, over: false, fx: null };
  body.setUserData(o); shape(o, TIERS[t].r * (grow ? .72 : 1)); fruits.push(o); return o;
}
function kill(o) { o.dead = true; world.destroyBody(o.body); }

function step() {
  clock += DT;
  if (g.cool > 0) g.cool -= DT;
  if (g.comboT > 0 && (g.comboT -= DT) <= 0) g.combo = 0;
  for (const o of fruits) {
    o.px = o.x; o.py = o.y; o.pa = o.a; o.age += DT;
    if (o.wow > 0) o.wow -= DT; o.sq *= .86;
    if (o.grow < 1) { o.grow = Math.min(1, o.grow + DT / .14); shape(o, TIERS[o.t].r * (.72 + .28 * o.grow)); }
  }
  world.step(DT, 10, 8);
  for (const o of fruits) { const p = o.body.getPosition(); o.x = p.x * S; o.y = p.y * S; o.a = o.body.getAngle(); }
  mergeAll();
  if (mode !== "play") return;
  let over = false;
  for (const o of fruits) { o.over = o.age > 1.2 && o.y - TIERS[o.t].r < LINE; over = over || o.over; }
  const before = g.danger;
  g.danger = over ? g.danger + DT : Math.max(0, g.danger - DT * 3);
  if (over && Math.floor(before * 2) !== Math.floor(g.danger * 2) && g.danger > .4) snd.fx("tick");
  if (g.danger >= LIMIT) finish();
}
function mergeAll() {
  let any = false;
  for (let c = world.getContactList(); c; c = c.getNext()) {
    if (!c.isTouching()) continue;
    const a = c.getFixtureA().getBody().getUserData(), b = c.getFixtureB().getBody().getUserData();
    if (!a || !b || a.dead || b.dead || a.t !== b.t || a.mate || b.mate || a.grow < .6 || b.grow < .6) continue;
    a.mate = b; b.mate = a; any = true;
  }
  if (!any || mode !== "play") { for (const o of fruits) o.mate = null; return; }
  for (const a of fruits.slice()) {
    const b = a.mate; if (!b || a.dead) continue;
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, va = a.body.getLinearVelocity(), vb = b.body.getLinearVelocity(), t = a.t;
    const vx = (va.x + vb.x) / 4, vy = (va.y + vb.y) / 4;
    ghosts.push({ t, x: a.x, y: a.y, a: a.a, tx: x, ty: y, k: 0 }, { t, x: b.x, y: b.y, a: b.a, tx: x, ty: y, k: 0 });
    kill(a); kill(b);
    g.combo++; g.comboT = 1.25; g.maxCombo = Math.max(g.maxCombo, g.combo); const mul = Math.min(g.combo, 5);
    if (t === TOP) { // 수박 + 수박: 둘 다 사라지고 큰 보너스
      g.score += 500; bonus(); splash(x, y, t, 60); ring(x, y, 150, "#ffd23f"); pop(x, y, "수박 두 통! +500", 34); quake = 14; snd.fx("melon"); buzz([40, 40, 80]); continue;
    }
    const n = t + 1, R = TIERS[n].r, o = addFruit(n, Math.max(R * .8, Math.min(W - R * .8, x)), Math.min(H - R * .74, y), 0, vx, vy - 2.2, true);
    o.a = o.pa = 0; o.wow = .5; o.sq = .14; o.age = Math.min(a.age, b.age, .9);
    const got = TIERS[n].pts * mul; g.score += got; if (n > g.best) { g.best = n; g.bestT = clock; }
    splash(x, y, n, 10 + n * 2); ring(x, y, R * 1.7, TIERS[n].juice[0]);
    pop(x, y - R * .3, "+" + got, 22 + n * 1.2); if (mul > 1) pop(x, y - R * .3 - 26, mul + "연속!", 22, "#ffd23f");
    if (n === TOP) { g.melons++; bonus(); quake = 11; pop(x, y - 70, "수박 완성!", 38, "#ffd23f"); snd.fx("melon"); buzz([30, 30, 60]); }
    else { snd.fx("merge", n, mul - 1); if (n > 4) buzz(12); if (n > 6) quake = Math.max(quake, 4); }
  }
  fruits = fruits.filter(o => !o.dead); ui();
}
const bonus = () => { g.swap++; g.shake++; g.pick++; };

/* ---------- 연출 ---------- */
function splash(x, y, t, n) { const c = TIERS[t].juice, r = TIERS[t].r; for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = 60 + Math.random() * 210; drops.push({ x: x + Math.cos(a) * r * .5, y: y + Math.sin(a) * r * .5, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90, r: 2.5 + Math.random() * 4.5, k: 1, c: c[i % c.length] }); } if (drops.length > 240) drops.splice(0, drops.length - 240); }
const ring = (x, y, R, c) => rings.push({ x, y, R, c, k: 0 });
const pop = (x, y, s, z, c = "#fff") => pops.push({ x: Math.max(60, Math.min(W - 60, x)), y: Math.max(40, y), s, z, c, k: 0 });

/* ---------- 그리기 ---------- */
const cv = $("cv"); let ctx = cv.getContext("2d");
const img = {}; let ready = false, scale = 1, sprites = [], dark = [], shadeImg;
const load = (k, src) => new Promise(ok => { const i = new Image(); i.onload = i.onerror = () => ok(); i.src = src; img[k] = i; });
function layout() {
  const tall = innerWidth / innerHeight < .82; document.body.classList.toggle("tall", tall);
  const st = $("stage"), box = $("game"), cs = getComputedStyle(box);
  cv.style.width = cv.style.height = "0px";
  let h = tall ? st.clientHeight : innerHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  let w = tall ? innerWidth - 4 : innerWidth - 2 * 150 - 90;
  if (innerHeight <= 560 && !tall) w = innerWidth - 390;
  const k = Math.max(.2, Math.min(w / VW, h / VH)), dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  cv.style.width = VW * k + "px"; cv.style.height = VH * k + "px"; cv.width = Math.round(VW * k * dpr); cv.height = Math.round(VH * k * dpr); scale = cv.width / VW;
  // 과일 그림을 화면 크기에 맞춰 미리 줄여 둠
  sprites = TIERS.map((t, i) => { const n = Math.ceil(t.r * 3.12 * scale), c = document.createElement("canvas"); c.width = c.height = n; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; if (img[i].naturalWidth) x.drawImage(img[i], 0, 0, n, n); return c; });
  dark = sprites.map(s => { const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"); x.drawImage(s, 0, 0, 128, 128); x.globalCompositeOperation = "source-in"; x.fillRect(0, 0, 128, 128); return c; });
  shadeImg = document.createElement("canvas"); shadeImg.width = shadeImg.height = 256; const q = shadeImg.getContext("2d");
  let r = q.createRadialGradient(100, 84, 40, 128, 128, 128); r.addColorStop(0, "rgba(40,10,40,0)"); r.addColorStop(.62, "rgba(40,10,40,0)"); r.addColorStop(.97, "rgba(40,10,40,.26)"); r.addColorStop(1, "rgba(40,10,40,0)");
  q.fillStyle = r; q.fillRect(0, 0, 256, 256);
  q.translate(84, 66); q.rotate(-.6); q.scale(1.5, 1); r = q.createRadialGradient(0, 0, 2, 0, 0, 26); r.addColorStop(0, "rgba(255,255,255,.85)"); r.addColorStop(.45, "rgba(255,255,255,.5)"); r.addColorStop(1, "rgba(255,255,255,0)"); q.fillStyle = r; q.fillRect(-40, -40, 80, 80);
}
/* 얼굴: 과일마다 성격이 다름. m = 0 평소, 1 기쁨, 2 걱정, 3 어질, 4 두근(들려 있을 때), 5 설렘(짝이 가까이) */
const LOOK = [
  { glow: "#c4485c", mouth: "o" },                 // 체리: 아기
  { glow: "#d8567a", mouth: "w", lash: 1 },        // 딸기: 새침한 고양이 입
  { glow: "#8f66d8", mouth: "smile", lid: .2 },   // 포도: 졸림
  { glow: "#c9722a", mouth: "w", fang: 1 },        // 귤: 개구쟁이
  { glow: "#b85a2c", mouth: "wave", brow: -1 },    // 감: 수줍음
  { glow: "#b8483a", mouth: "tongue" },            // 사과: 메롱
  { glow: "#a87a2c", mouth: "smile", glasses: 1 }, // 배: 안경 모범생
  { glow: "#e0688c", mouth: "kiss", lash: 1, heart: 1 }, // 복숭아: 사랑둥이
  { glow: "#a8741c", mouth: "smirk", brow: 1, fang: 1 }, // 파인애플: 자신만만
  { glow: "#5e8f3a", mouth: "smile", zen: 1 },     // 멜론: 느긋하게 눈 감음
  { glow: "#4c9a4a", mouth: "grin", star: 1 }      // 수박: 대장, 활짝
];
const INK = "#33150f";
const oval = (x, y, a, b, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, a, b, 0, 0, 7); ctx.fill(); };
function heart(x, y, z, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(x, y + z * .9); ctx.bezierCurveTo(x - z * 1.5, y - z * .1, x - z * .75, y - z * 1.1, x, y - z * .35); ctx.bezierCurveTo(x + z * .75, y - z * 1.1, x + z * 1.5, y - z * .1, x, y + z * .9); ctx.fill(); }
function star4(x, y, z) { ctx.fillStyle = "#fff"; ctx.beginPath(); for (let i = 0; i < 8; i++) { const q = i % 2 ? z * .38 : z, w = i * Math.PI / 4; ctx.lineTo(x + Math.sin(w) * q, y - Math.cos(w) * q); } ctx.fill(); }
function face(t, r, m, blink, gx = 0, gy = 0) {
  const F = LOOK[t], small = r < 28 ? 1.18 : 1, er = r * .178 * small, ex = r * .365, lw = Math.max(1.3, r * .05), halo = TIERS[t].light;
  ctx.save(); ctx.translate(gx * r * .07, r * .07 + gy * r * .06); ctx.scale(1.2, 1.2); ctx.lineCap = ctx.lineJoin = "round";
  // 볼
  for (const q of [-1, 1]) {
    const x = q * r * .6, y = r * .215;
    if (F.heart) heart(x, y, r * .1, "rgba(255,70,110,.75)");
    else { oval(x, y, r * .135, r * .085, m === 1 || m === 5 ? "rgba(255,70,100,.7)" : "rgba(255,85,110,.5)"); if (r > 28) { ctx.strokeStyle = "rgba(225,45,80,.6)"; ctx.lineWidth = lw * .55; ctx.beginPath(); for (const d of [-.045, .02]) { ctx.moveTo(x + r * (d + .035), y - r * .035); ctx.lineTo(x + r * d, y + r * .035); } ctx.stroke(); } }
  }
  const stroke = f => { if (halo) { ctx.strokeStyle = "rgba(255,250,238,.95)"; ctx.lineWidth = lw * 2.7; ctx.beginPath(); f(); ctx.stroke(); } ctx.strokeStyle = INK; ctx.lineWidth = lw * 1.15; ctx.beginPath(); f(); ctx.stroke(); };
  // 눈
  const closed = m === 1 ? "happy" : m === 3 ? "spin" : blink ? "line" : F.zen && m === 0 ? "zen" : "";
  for (const q of [-1, 1]) {
    const x = q * ex, h = er * 1.22;
    if (closed === "happy" && t % 3 === 0) stroke(() => { ctx.moveTo(x - q * er * -.8, -er * .75); ctx.lineTo(x - q * er * .75, 0); ctx.lineTo(x - q * er * -.8, er * .75); }); // > <
    else if (closed === "happy") stroke(() => ctx.arc(x, er * .55, er * .95, Math.PI * 1.08, Math.PI * 1.92));
    else if (closed === "spin") stroke(() => { for (let i = 0; i <= 22; i++) { const w = i * .62 + clock * 6 * q, z = er * 1.05 * i / 22; ctx.lineTo(x + Math.cos(w) * z, Math.sin(w) * z); } });
    else if (closed) { stroke(() => ctx.arc(x, -er * .35, er * .9, Math.PI * .12, Math.PI * .88)); if (F.lash || F.zen) stroke(() => { ctx.moveTo(x + q * er * .75, er * .15); ctx.lineTo(x + q * er * 1.2, er * .4); }); }
    else {
      const big = m === 5 || m === 4 ? 1.12 : m === 2 ? 1.08 : 1, a = er * big, b = h * big;
      if (halo) oval(x, 0, a + lw * .8, b + lw * .8, "rgba(255,250,238,.95)");
      oval(x, 0, a, b, INK);
      ctx.save(); ctx.beginPath(); ctx.ellipse(x, 0, a * .86, b * .88, 0, 0, 7); ctx.clip(); oval(x, b * .72, a * .95, b * .72, F.glow); oval(x, -b * .02, a * .5, b * .5, INK); ctx.restore(); // 눈망울 아래쪽 빛
      if (F.star || m === 5) star4(x - a * .26, -b * .34, a * .62); else oval(x - a * .3, -b * .4, a * .38, b * .34, "#fff");
      oval(x + a * .36, b * .34, a * .19, a * .19, "rgba(255,255,255,.95)");
      if (m === 2) oval(x - a * .3, b * .5, a * .26, a * .2, "rgba(255,255,255,.9)"); // 글썽
      if (F.lid && m === 0) { ctx.save(); ctx.beginPath(); ctx.ellipse(x, 0, a + lw * .4, b + lw * .4, 0, 0, 7); ctx.clip(); ctx.fillStyle = "#8a55d2"; ctx.fillRect(x - a * 1.3, -b * 1.3, a * 2.6, b * (.7 + F.lid * 2)); ctx.restore(); ctx.strokeStyle = INK; ctx.lineWidth = lw * 1.3; ctx.beginPath(); ctx.moveTo(x - a * .98, -b * (.6 - F.lid * 2)); ctx.lineTo(x + a * .98, -b * (.6 - F.lid * 2)); ctx.stroke(); }
      if (F.lash) stroke(() => { ctx.moveTo(x + q * a * .72, -b * .72); ctx.lineTo(x + q * a * 1.35, -b * 1.08); ctx.moveTo(x + q * a * .95, -b * .3); ctx.lineTo(x + q * a * 1.55, -b * .5); });
    }
    const bw = m === 2 ? -1 : m === 3 || closed === "happy" ? 0 : F.brow; // 눈썹: 1 당당, -1 울상
    if (bw) stroke(() => { ctx.moveTo(q * (ex - er * .85), -h * 1.6 + (bw > 0 ? er * .38 : -er * .38)); ctx.lineTo(q * (ex + er * .75), -h * 1.6 + (bw > 0 ? -er * .3 : er * .3)); });
    if (F.glasses) { ctx.strokeStyle = "#7a3b2a"; ctx.lineWidth = lw * .95; ctx.beginPath(); ctx.arc(x, er * .05, er * 1.62, 0, 7); ctx.stroke(); ctx.fillStyle = "rgba(255,255,255,.16)"; ctx.fill(); }
  }
  if (F.glasses) { ctx.beginPath(); ctx.arc(0, er * .15, ex - er * 1.6, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); }
  // 입
  const y = r * .215, open = (w, h, tongue = 1) => {
    if (halo) { ctx.strokeStyle = "rgba(255,250,238,.95)"; ctx.lineWidth = lw * 2.4; ctx.beginPath(); ctx.ellipse(0, y, w, h, 0, 0, Math.PI); ctx.closePath(); ctx.stroke(); }
    ctx.save(); ctx.beginPath(); ctx.ellipse(0, y, w, h, 0, 0, Math.PI); ctx.closePath(); ctx.fillStyle = "#7d1620"; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke(); ctx.clip();
    if (tongue) oval(0, y + h * .95, w * .62, h * .5, "#ff7d8c"); if (F.fang || F.star) { ctx.fillStyle = "#fff"; if (F.star) ctx.fillRect(-w * .6, y, w * 1.2, h * .22); else { ctx.beginPath(); ctx.moveTo(w * .25, y); ctx.lineTo(w * .65, y); ctx.lineTo(w * .45, y + h * .45); ctx.fill(); } } ctx.restore();
  };
  const k = m === 0 ? F.mouth : m === 1 ? "laugh" : m === 2 ? "cry" : m === 3 ? "o" : m === 4 ? (F.star ? "grin" : "o") : "yay";
  if (k === "laugh") open(r * .2, r * .25); else if (k === "grin") open(r * .19, r * .19); else if (k === "yay") open(r * .14, r * .17);
  else if (k === "o") { if (halo) oval(0, y + r * .05, r * .1, r * .115, "rgba(255,250,238,.95)"); oval(0, y + r * .05, r * .062 * small, r * .078 * small, "#7d1620"); ctx.strokeStyle = INK; ctx.lineWidth = lw * .7; ctx.stroke(); }
  else if (k === "cry") stroke(() => { for (let i = 0; i <= 12; i++) ctx.lineTo(r * (-.13 + .26 * i / 12), y + r * .07 + Math.sin(i * 1.57 + clock * 9) * r * .022); });
  else if (k === "wave") stroke(() => { ctx.moveTo(-r * .1, y + r * .02); ctx.bezierCurveTo(-r * .04, y - r * .05, r * .03, y + r * .1, r * .1, y + r * .02); });
  else if (k === "kiss") { heart(0, y + r * .03, r * .062, "#d92b56"); }
  else if (k === "smirk") { stroke(() => { ctx.moveTo(-r * .11, y + r * .03); ctx.quadraticCurveTo(r * .04, y + r * .13, r * .15, y - r * .03); }); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(r * .05, y + r * .07); ctx.lineTo(r * .115, y + r * .035); ctx.lineTo(r * .095, y + r * .13); ctx.fill(); }
  else if (k === "w") { stroke(() => { ctx.arc(-r * .062, y, r * .062, Math.PI * .95, Math.PI * .02, true); ctx.arc(r * .062, y, r * .062, Math.PI * .98, Math.PI * .05, true); }); if (F.fang) { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(r * .035, y + r * .062); ctx.lineTo(r * .09, y + r * .06); ctx.lineTo(r * .063, y + r * .125); ctx.fill(); } }
  else { if (k === "tongue") { ctx.fillStyle = "#ff7084"; ctx.strokeStyle = INK; ctx.lineWidth = lw * .8; ctx.beginPath(); ctx.ellipse(r * .035, y + r * .085, r * .06, r * .085, -.15, 0, Math.PI); ctx.closePath(); ctx.fill(); ctx.stroke(); } stroke(() => ctx.arc(0, y - r * .02, r * .115, Math.PI * .12, Math.PI * .88)); }
  // 땀방울
  if (m === 2 && r > 18) { const x = r * .55, z = -r * .38 + (clock * .9 % 1) * r * .14; ctx.fillStyle = "#8fd4ff"; ctx.strokeStyle = "#fff"; ctx.lineWidth = lw * .6; ctx.beginPath(); ctx.moveTo(x, z - r * .15); ctx.quadraticCurveTo(x + r * .13, z + r * .04, x, z + r * .07); ctx.quadraticCurveTo(x - r * .13, z + r * .04, x, z - r * .15); ctx.fill(); ctx.stroke(); }
  ctx.restore();
}
function fruit(t, x, y, a, k = 1, m = 0, blink = false, sq = 0, gx = 0, gy = 0) {
  const r = TIERS[t].r * k; if (r < 1) return;
  ctx.save(); ctx.translate(x, y); if (sq > .005) { const w = 1 + sq * Math.cos(clock * 30) * .6; ctx.scale(w, 2 - w); }
  ctx.save(); ctx.rotate(a); const n = r * 3.12; ctx.drawImage(sprites[t], -n / 2, -n / 2, n, n); ctx.restore();
  const q = t === 1 ? .9 : t === 3 || t === 4 ? .95 : .99; ctx.drawImage(shadeImg, -r * q, -r * q, r * 2 * q, r * 2 * q); // 빛은 굴러도 늘 왼쪽 위
  const c = Math.cos(a), q2 = Math.sin(a); ctx.rotate(a); face(t, r, m, blink, gx * c + gy * q2, gy * c - gx * q2); ctx.restore();
}
const bar = (sx, sy, sw, sh) => ctx.drawImage(img.crate, (sx + 40) * 2, (sy + 20) * 2, sw * 2, sh * 2, sx, sy, sw, sh);
const clampAim = t => { const r = TIERS[t].r + 1; return Math.max(r, Math.min(W - r, aim)); };
function landing(x, r) { let y = H - r; for (const o of fruits) { const R = TIERS[o.t].r + r, dx = o.x - x; if (Math.abs(dx) < R && o.age > .3) y = Math.min(y, o.y - Math.sqrt(R * R - dx * dx)); } return y; }

function draw(al, dt) {
  ctx.setTransform(scale, 0, 0, scale, -VX * scale, -VY * scale); ctx.clearRect(VX, VY, VW, VH);
  if (quake > .2) { if (!calm) ctx.translate((Math.random() - .5) * quake, (Math.random() - .5) * quake); quake *= Math.pow(.0015, dt); }
  if (img.crate.naturalWidth) ctx.drawImage(img.crate, -40, -20, 500, 710);
  // 경계선
  const d = g.danger, hot = d > .3;
  ctx.setLineDash([12, 9]); ctx.lineWidth = hot ? 5 : 3; ctx.strokeStyle = hot ? `rgba(214,32,32,${.65 + .35 * Math.sin(clock * 14)})` : "rgba(198,42,32,.38)"; ctx.beginPath(); ctx.moveTo(4, LINE); ctx.lineTo(W - 4, LINE); ctx.stroke(); ctx.setLineDash([]);
  const live = mode === "play" || mode === "pause";
  // 떨어질 자리
  aimShown += (clampAim(g.cur) - aimShown) * Math.min(1, dt * 28);
  const swing = Math.max(0, g.cool / .45), cr = TIERS[g.cur].r;
  if (live && !picking && g.cool <= 0) {
    const ly = landing(aimShown, cr);
    ctx.setLineDash([3, 11]); ctx.lineCap = "round"; ctx.lineWidth = 4; ctx.strokeStyle = "rgba(31,75,110,.42)"; ctx.beginPath(); ctx.moveTo(aimShown, DROP_Y + cr); ctx.lineTo(aimShown, Math.max(DROP_Y + cr, ly)); ctx.stroke(); ctx.setLineDash([]);
    ctx.lineWidth = 2.5; ctx.strokeStyle = "rgba(31,75,110,.38)"; ctx.beginPath(); ctx.arc(aimShown, ly, cr, 0, 7); ctx.stroke();
  }
  // 그림자 → 과일
  ctx.fillStyle = "rgba(35,55,95,.16)"; for (const o of fruits) { const r = TIERS[o.t].r; ctx.beginPath(); ctx.arc(o.px + (o.x - o.px) * al + r * .1, o.py + (o.y - o.py) * al + r * .14, r, 0, 7); ctx.fill(); }
  for (const q of ghosts) { q.k += dt / .1; const k = Math.min(1, q.k); fruit(q.t, q.x + (q.tx - q.x) * k, q.y + (q.ty - q.y) * k, q.a, 1 - .45 * k, 1); }
  ghosts = ghosts.filter(q => q.k < 1);
  for (const o of fruits) {
    // 짝이 가까우면 짝을, 아니면 들고 있는 과일을 바라봄
    let pal = null, bd = 1e9; if (live) for (const p of fruits) if (p !== o && p.t === o.t) { const w = Math.hypot(p.x - o.x, p.y - o.y) - TIERS[o.t].r * 2; if (w < bd) { bd = w; pal = p; } }
    if (bd > 26) pal = null; const lx = (pal ? pal.x : aimShown) - o.x, ly = (pal ? pal.y : DROP_Y) - o.y, ll = Math.hypot(lx, ly) || 1, ease = Math.min(1, dt * 6), far = live && !o.dizzy ? 1 : 0;
    o.gx = (o.gx || 0) + (lx / ll * far - (o.gx || 0)) * ease; o.gy = (o.gy || 0) + (ly / ll * far - (o.gy || 0)) * ease;
    const m = o.dizzy ? 3 : o.wow > 0 ? 1 : o.over || (hot && o.y - TIERS[o.t].r < LINE + 60) ? 2 : pal ? 5 : 0, e = 1 - (1 - o.grow) ** 2;
    fruit(o.t, o.px + (o.x - o.px) * al, o.py + (o.y - o.py) * al, o.pa + (o.a - o.pa) * al, o.grow < 1 ? .6 + .46 * e : 1, m, (clock + o.blink) % 4 < .13, o.sq, o.gx, o.gy);
    if (picking && live) { ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.setLineDash([6, 6]); ctx.lineDashOffset = -clock * 20; ctx.beginPath(); ctx.arc(o.x, o.y, TIERS[o.t].r + 2, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
  }
  if (live && !picking) fruit(g.cur, aimShown, DROP_Y - swing * swing * 70 + (calm ? 0 : Math.sin(clock * 3) * 1.5), 0, 1 - swing * .5, 4, clock % 3.7 < .12);
  // 앞 기둥 · 앞판
  if (img.crate.naturalWidth) { bar(-40, -20, 40, 710); bar(420, -20, 40, 710); bar(-40, 580, 500, 110); }
  plank();
  for (const q of rings) { q.k += dt / .42; const k = 1 - (1 - Math.min(1, q.k)) ** 3; ctx.globalAlpha = Math.max(0, 1 - q.k); ctx.strokeStyle = q.c; ctx.lineWidth = 9 * (1 - k) + 1; ctx.beginPath(); ctx.arc(q.x, q.y, q.R * (.35 + .65 * k), 0, 7); ctx.stroke(); }
  rings = rings.filter(q => q.k < 1);
  for (const p of drops) { p.vy += 620 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.k -= dt * 1.5; ctx.globalAlpha = Math.max(0, Math.min(1, p.k * 2)); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (.5 + .5 * Math.max(0, p.k)), 0, 7); ctx.fill(); }
  drops = drops.filter(p => p.k > 0); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  for (const p of pops) { p.k += dt / 1; const s = p.k < .12 ? .5 + p.k / .12 * .6 : 1 + Math.max(0, .1 - (p.k - .12)); ctx.globalAlpha = Math.min(1, (1 - p.k) * 3); label(p.s, p.x, p.y - 34 * p.k, p.z * s, p.c); }
  pops = pops.filter(p => p.k < 1); ctx.globalAlpha = 1;
  if (hot && live) { const left = Math.max(0, LIMIT - d); label("넘치기 직전! " + left.toFixed(1), W / 2, LINE + 40, 32, "#ffd23f", "#a3160e"); }
}
function label(s, x, y, z, c, o = "#2b1a10") { ctx.font = `${z}px DoHyeon, "Malgun Gothic", sans-serif`; ctx.lineWidth = z * .24; ctx.strokeStyle = o; ctx.strokeText(s, x, y); ctx.fillStyle = c; ctx.fillText(s, x, y); }
function portrait(c, t, m) { // 화면 글자 쪽 그림(다음 과일, 제목)
  const x = c.getContext("2d"), n = c.width, back = ctx, r = n * .325; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, n, n); x.imageSmoothingQuality = "high";
  x.translate(n / 2, n * .525); x.drawImage(img[t], -r * 1.5, -r * 1.5, r * 3, r * 3); ctx = x; try { face(t, r, m, false); } finally { ctx = back; }
}
function preview() { if (ready) portrait($("nextImg"), g.next, 0); }
function plank() { // 앞판에 과일 순서. 이번 판에 만든 과일까지 색이 켜짐
  const R = [10, 11.5, 12.5, 13.5, 14.5, 15.5, 16.5, 17.5, 18.5, 19.5, 22], total = R.reduce((a, b) => a + b * 2, 0), gap = (464 - total) / 10; let x = -22;
  const seen = Math.max(g.best, SPAWN - 1);
  for (let i = 0; i <= TOP; i++) {
    const r = R[i], on = i <= seen, b = g.bestT && i === g.best ? Math.max(0, 1 - (clock - g.bestT) / .5) : 0; x += r;
    const n = r * 3.12 * (1 + b * .5), y = 634 - b * 10;
    ctx.globalAlpha = on ? 1 : .34; ctx.drawImage(on ? sprites[i] : dark[i], x - n / 2, y - n / 2, n, n); ctx.globalAlpha = 1; if (on) { ctx.save(); ctx.translate(x, y); ctx.scale(1 + b * .5, 1 + b * .5); face(i, r, b ? 1 : 0, false); ctx.restore(); }
    x += r + gap;
  }
}

/* ---------- 화면 글자 ---------- */
let shown = 0;
const bestSoFar = () => Math.max(Number(store.get(BEST, 0)) || 0, g.score);
function ui() {
  $("best").textContent = num(bestSoFar()); $("melons").textContent = g.melons;
  preview(); $("nextName").textContent = TIERS[g.next].name;
  for (const k of ["swap", "shake", "pick"]) { $(k + "N").textContent = g[k]; $(k + "Btn").disabled = g[k] <= 0 || mode !== "play"; }
  $("pickBtn").setAttribute("aria-pressed", picking); $("stage").classList.toggle("pick", picking); $("pauseBtn").disabled = mode !== "play";
  hint(picking ? "꺼낼 과일을 누르세요" : mode === "play" && !store.get("fruit_pop_seen", 0) && g.drops < 2 ? (matchMedia("(pointer:coarse)").matches ? "좌우로 밀고 손을 떼면 떨어져요" : "마우스로 겨누고 누르면 떨어져요") : "");
}
const hint = s => { $("hint").textContent = s; $("hint").hidden = !s; };
function show(id) { for (const p of ["pStart", "pPause", "pEnd"]) $(p).hidden = p !== id; $("veil").hidden = !id; if (id) $(id).scrollTop = 0; }

/* ---------- 순위 ---------- */
let tab = "net";
const local = () => { const l = store.get(RANKS, []); return Array.isArray(l) ? l : []; };
const boards = () => [$("startRank"), $("endRank"), $("sideRank")];
function list(rows, none) { return rows.length ? "<ol>" + rows.map((r, i) => `<li class="${r.me ? "me" : ""}"><span>${i + 1}</span><span>${esc(r.n)}</span><span>${num(r.s)}</span></li>`).join("") + "</ol>" : `<p class="empty">${none}</p>`; }
async function ranks(force) {
  const paint = body => boards().forEach(el => { el.innerHTML = `<div class="tabs"><button data-tab="net" aria-pressed="${tab === "net"}">온라인 순위</button><button data-tab="me" aria-pressed="${tab === "me"}">내 기록</button></div>` + body; });
  const mine = () => list(local().slice(0, 10).map(r => ({ n: `수박 ${r.wm || 0}통`, s: r.score })), "아직 기록이 없어요. 한 판 끝내면 여기에 남아요.");
  if (tab === "me") return paint(mine());
  paint('<p class="empty">순위를 불러오는 중</p>');
  try { const t = await FP_RANK.top(force); if (tab === "net") paint(list(t.map(r => ({ ...r, me: r.n === opt.nick })), "아직 올라온 점수가 없어요. 첫 기록을 남겨 보세요.")); }
  catch { if (tab === "net") paint('<p class="empty">인터넷에 연결되지 않아 온라인 순위를 볼 수 없어요. 게임은 그대로 할 수 있어요.</p>'); }
}
document.addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; ranks(); } });

/* ---------- 흐름 ---------- */
function clearAll() { fruits = []; ghosts = []; drops = []; rings = []; pops = []; quake = 0; picking = false; holding = false; makeWorld(); }
function start(saved) {
  clearAll(); g = newGame(); shown = 0;
  if (saved) { Object.assign(g, saved.g); g.bestT = 0; for (const [t, x, y, a] of saved.f) addFruit(t, x, y, a).age = 1; shown = g.score; }
  mode = "play"; snd.unlock(); snd.play(true); show(null); ui(); keep();
}
function keep() { if (mode === "play" || mode === "pause") store.set(SAVE, { g, f: fruits.map(o => [o.t, +o.x.toFixed(1), +o.y.toFixed(1), +o.a.toFixed(2)]) }); }
function validSave() { const s = store.get(SAVE, null); return s && s.g && Number.isInteger(s.g.score) && TIERS[s.g.cur] && TIERS[s.g.next] && Array.isArray(s.f) && s.f.length && s.f.every(q => Array.isArray(q) && TIERS[q[0]] && q.every(Number.isFinite)) ? s : null; }
function pause() { if (mode !== "play") return; mode = "pause"; picking = false; holding = false; keep(); snd.play(false); $("againBtn").textContent = "처음부터 다시"; show("pPause"); ui(); }
function resume() { if (mode !== "pause") return; mode = "play"; snd.unlock(); snd.play(true); show(null); ui(); }
function drop() {
  if (mode !== "play" || g.cool > 0 || picking) return;
  snd.unlock(); aimShown = clampAim(g.cur); addFruit(g.cur, aimShown, DROP_Y, 0, 0, 3); snd.fx("drop");
  g.cur = g.next; g.next = rnd(); g.cool = .45; g.drops++; if (g.drops === 2) store.set("fruit_pop_seen", 1);
  ui(); if (g.drops % 3 === 0) keep();
}
let endQueue = 0;
function finish() {
  mode = "ending"; store.del(SAVE); picking = false; holding = false; snd.play(false); snd.fx("over"); buzz([60, 60, 60]); g.danger = 0;
  for (const o of fruits) { o.dizzy = true; o.over = false; } endQueue = 1.5; ui();
}
function endScreen() {
  mode = "end"; const prev = Number(store.get(BEST, 0)) || 0, rec = g.score > prev; if (rec) store.set(BEST, g.score);
  const l = local(); l.push({ score: g.score, wm: g.melons }); l.sort((a, b) => b.score - a.score); store.set(RANKS, l.slice(0, 10));
  $("endTitle").textContent = rec ? "새 최고 기록!" : "상자가 넘쳤어요"; $("endScore").textContent = num(g.score);
  $("endInfo").textContent = `수박 ${g.melons}통, 가장 큰 과일은 ${TIERS[Math.max(g.best, 0)].name}, 최고 ${Math.max(1, g.maxCombo)}연속` + (rec ? "" : `. 최고 기록은 ${num(prev)}점`);
  $("nick").value = opt.nick; $("sendMsg").textContent = ""; $("sendForm").hidden = g.score < 1; $("sendBtn").disabled = false; $("sendBtn").textContent = "순위에 올리기";
  show("pEnd"); ui(); ranks(true);
}

/* ---------- 도구 ---------- */
function useSwap() { if (mode !== "play" || g.swap < 1 || g.cool > 0) return; g.swap--; [g.cur, g.next] = [g.next, g.cur]; snd.fx("swap"); ui(); }
function useShake() {
  if (mode !== "play" || g.shake < 1 || !fruits.length) return; g.shake--; quake = 10; snd.fx("shake"); buzz([20, 30, 20, 30, 20]);
  for (const o of fruits) { o.body.setAwake(true); o.body.setLinearVelocity(V((Math.random() - .5) * 13, -4 - Math.random() * 6)); o.body.setAngularVelocity((Math.random() - .5) * 8); o.wow = .5; o.age = Math.min(o.age, 0); }
  ui();
}
function usePick() { if (mode !== "play" || g.pick < 1 || !fruits.length) return; picking = !picking; snd.fx("ui"); ui(); }
function pickAt(x, y) {
  let hit = null, bd = 14; for (const o of fruits) { const d = Math.hypot(o.x - x, o.y - y) - TIERS[o.t].r; if (d < bd) { bd = d; hit = o; } }
  picking = false; if (hit) { g.pick--; splash(hit.x, hit.y, hit.t, 16); ring(hit.x, hit.y, TIERS[hit.t].r * 1.5, "#fff"); kill(hit); fruits = fruits.filter(o => !o.dead); for (const o of fruits) o.body.setAwake(true); snd.fx("pick"); } ui();
}

/* ---------- 조작 ---------- */
const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * VW + VX, (e.clientY - r.top) / r.height * VH + VY]; };
const st = $("stage");
st.addEventListener("pointerdown", e => { if (mode !== "play" || e.button) return; e.preventDefault(); snd.unlock(); aim = at(e)[0]; holding = true; try { st.setPointerCapture(e.pointerId); } catch {} });
addEventListener("pointermove", e => { if (mode === "play" && (holding || e.pointerType === "mouse")) aim = at(e)[0]; });
st.addEventListener("pointerup", e => { if (!holding) return; holding = false; const [x, y] = at(e); aim = x; picking ? pickAt(x, y) : drop(); });
st.addEventListener("pointercancel", () => holding = false);
st.addEventListener("contextmenu", e => e.preventDefault());
addEventListener("keydown", e => {
  if (e.target.tagName === "INPUT" && e.target.type !== "range") return;
  const k = e.code;
  if ((k === "KeyP" || k === "Escape") && !e.repeat) { if (picking) { picking = false; ui(); } else mode === "play" ? pause() : resume(); return; }
  if (mode !== "play" || e.ctrlKey || e.metaKey || e.altKey) return;
  if (["Space", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k)) e.preventDefault();
  keys[k] = true; if (e.repeat) return;
  if (k === "Space" || k === "ArrowDown") drop(); else if (k === "KeyS") useSwap(); else if (k === "KeyR") useShake(); else if (k === "KeyG") usePick();
});
addEventListener("keyup", e => { keys[e.code] = false; }); addEventListener("blur", () => { keys = {}; holding = false; });
const click = (id, f) => $(id).addEventListener("click", e => { snd.unlock(); f(e); e.currentTarget.blur(); });
click("swapBtn", useSwap); click("shakeBtn", useShake); click("pickBtn", usePick); click("pauseBtn", pause);
click("startBtn", () => start()); click("contBtn", () => start(validSave())); click("resumeBtn", resume); click("replayBtn", () => start());
click("againBtn", e => { const b = e.currentTarget; if (b.textContent !== "정말 다시 할까요?") { b.textContent = "정말 다시 할까요?"; return; } store.del(SAVE); start(); });
click("fullBtn", () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); });
if (!document.documentElement.requestFullscreen) $("fullBtn").hidden = true;
if (!navigator.vibrate || !matchMedia("(pointer:coarse)").matches) $("vibRow").hidden = true;
click("copyBtn", async () => {
  const s = `과일팡 ${num(g.score)}점, 수박 ${g.melons}통`; let ok = false;
  try { await navigator.clipboard.writeText(s); ok = true; } catch { const t = document.createElement("textarea"); t.value = s; document.body.append(t); t.select(); try { ok = document.execCommand("copy"); } catch {} t.remove(); }
  $("copyBtn").textContent = ok ? "복사했어요" : "복사하지 못했어요"; setTimeout(() => $("copyBtn").textContent = "결과 복사", 1500);
});
function optUI() { $("volM").value = opt.m; $("volS").value = opt.s; document.querySelectorAll("[data-song]").forEach(b => b.setAttribute("aria-pressed", b.dataset.song === opt.song)); document.querySelectorAll("[data-vib]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.vib === +opt.vib)); snd.vol(opt.m, opt.s); snd.setSong(opt.song); }
$("volM").addEventListener("input", e => { opt.m = +e.target.value; snd.vol(opt.m, opt.s); snd.play(true); saveOpt(); });
$("volS").addEventListener("input", e => { opt.s = +e.target.value; snd.vol(opt.m, opt.s); saveOpt(); }); $("volS").addEventListener("change", () => snd.fx("merge", 4, 1));
document.querySelectorAll("[data-song]").forEach(b => b.addEventListener("click", () => { opt.song = b.dataset.song; optUI(); snd.unlock(); snd.play(true); saveOpt(); }));
document.querySelectorAll("[data-vib]").forEach(b => b.addEventListener("click", () => { opt.vib = +b.dataset.vib; optUI(); saveOpt(); buzz(30); }));
$("sendForm").addEventListener("submit", async e => {
  e.preventDefault(); const n = $("nick").value.replace(/\s+/g, " ").trim(), run = g, msg = $("sendMsg");
  if (!n) { msg.textContent = "닉네임을 적어 주세요."; $("nick").focus(); return; }
  opt.nick = n; saveOpt(); $("sendBtn").disabled = true; msg.textContent = "올리는 중";
  try { await FP_RANK.send(n, Math.min(run.score, 1e6), Math.min(run.melons, 500)); if (g !== run) return; $("sendForm").hidden = true; msg.textContent = "순위에 올렸어요."; tab = "net"; ranks(true); }
  catch (x) { if (g !== run) return; $("sendBtn").disabled = false; msg.textContent = x.status === 403 ? "서버가 점수를 받지 않았어요. Firebase 규칙이 게시됐는지 확인해 주세요." : "연결되지 않았어요. 인터넷을 확인하고 다시 눌러 주세요."; }
});
document.addEventListener("visibilitychange", () => { if (document.hidden) { pause(); snd.play(false); } }); addEventListener("pagehide", keep);
addEventListener("resize", () => { if (ready) layout(); });

/* ---------- 반복: 모니터 주사율과 상관없이 1초에 60번 계산 ---------- */
let last = 0, acc = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.1, (now - last) / 1000 || 0); last = now;
  if (mode === "play") { const v = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0); if (v) aim = clampAim(g.cur) + v * 330 * dt; }
  if (mode === "play" || mode === "ending") { acc += dt; while (acc >= DT) { step(); acc -= DT; if (mode !== "play" && mode !== "ending") break; } }
  if (mode === "ending" && (endQueue -= dt) <= 0) endScreen();
  if (shown !== g.score) { shown += Math.ceil((g.score - shown) * Math.min(1, dt * 12)); if (shown > g.score) shown = g.score; } $("score").textContent = num(shown);
  draw(mode === "play" || mode === "ending" ? acc / DT : 1, mode === "pause" ? 0 : dt);
}
(async () => {
  $("how").textContent = matchMedia("(pointer:coarse)").matches ? "좌우로 밀어 겨누고 손을 떼면 떨어집니다. 수박을 만들 때마다 도구가 하나씩 늘어납니다." : "마우스로 겨누고 눌러 떨어뜨립니다. 키보드는 ← → 이동, Space 떨어뜨리기, S 바꾸기, R 흔들기, G 집게, P 멈춤. 수박을 만들 때마다 도구가 하나씩 늘어납니다.";
  $("contBtn").hidden = !validSave(); if (validSave()) { $("startBtn").textContent = "새로 시작하기"; $("startBtn").className = "lite"; $("startBtn").style.width = "100%"; }
  g = newGame(); makeWorld(); optUI(); ui(); ranks();
  await Promise.all([...TIERS.map((_, i) => load(i, `assets/fruits/fruit_${i}.webp`)), load("crate", "assets/crate.webp")]);
  ready = true; layout(); preview(); portrait($("logo"), TOP, 1); requestAnimationFrame(frame);
})();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
if (location.hash === "#test") window.FP_TEST = { get g() { return g; }, get fruits() { return fruits; }, get mode() { return mode; }, add: addFruit, portrait, step, drop, aim: x => aim = x, finish, ui, TIERS };
})();
