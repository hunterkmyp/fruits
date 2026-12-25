// 과일팡 본체. 길이 단위는 상자 안쪽 420×580 (y 는 아래로), 물리는 planck.js(Box2D)
(() => {
"use strict";
const TIERS = [
  { name: "체리", r: 15, pts: 2, juice: ["#d3123a", "#8c0626"] },
  { name: "딸기", r: 20, pts: 4, juice: ["#f5334a", "#ffd76a"] },
  { name: "포도", r: 25, pts: 8, juice: ["#8b4fd6", "#c9a2f5"] },
  { name: "귤", r: 31, pts: 16, juice: ["#ffa31f", "#ffd08a"] },
  { name: "감", r: 37, pts: 24, juice: ["#ff7a1c", "#ffb072"] },
  { name: "사과", r: 44, pts: 36, juice: ["#e92f36", "#fff0c9"] },
  { name: "배", r: 51, pts: 50, juice: ["#f0c364", "#fffbe6"] },
  { name: "복숭아", r: 58, pts: 70, juice: ["#ff9aa3", "#ffe3c4"] },
  { name: "파인애플", r: 66, pts: 96, juice: ["#ffc72e", "#fff1a3"] },
  { name: "멜론", r: 74, pts: 128, juice: ["#a9d86e", "#f0f6c0"] },
  { name: "수박", r: 84, pts: 200, juice: ["#ff4b55", "#5fc04e"] },
  { name: "밤송이", r: 17, pts: 0, juice: ["#b9622f", "#d3cf78"] } // 배틀 공격. 합쳐지지 않고, 옆에서 과일이 합쳐지면 터짐
];
const TOP = 10, BURR = 11, SPAWN = 5;            // 체리~감까지만 떨어뜨림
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
// 저장값이 깨져 있으면 기본값으로 되돌림
for (const [k, d] of [["m", .5], ["s", .8]]) if (!(Number.isFinite(opt[k]) && opt[k] >= 0 && opt[k] <= 1)) opt[k] = d;
if (opt.song !== "calm" && opt.song !== "upbeat") opt.song = "calm";
if (typeof opt.nick !== "string") opt.nick = "";
const saveOpt = () => store.set(OPT, opt);
const snd = window.FP_SOUND, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const buzz = p => { if (opt.vib && navigator.vibrate) try { navigator.vibrate(p); } catch {} };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const num = n => Number(n).toLocaleString("ko-KR");

/* ---------- 상태 ---------- */
let world, fruits = [], ghosts = [], drops = [], rings = [], pops = [];
let g;                       // 한 판의 값
let mode = "menu";           // menu | ready | play | pause | ending | watch | end
let B = null;                // 배틀 한 판 (혼자 할 때는 null)
let aim = W / 2, aimShown = W / 2, clock = 0, quake = 0, picking = false, keys = {}, holding = false;
const newGame = () => ({ score: 0, melons: 0, swap: 2, shake: 2, pick: 1, cur: rnd(), next: rnd(), cool: 0, danger: 0, combo: 0, comboT: 0, best: 0, drops: 0, maxCombo: 0 });
function rnd() { return Math.floor((B ? B.rng() : Math.random()) * SPAWN); } // 배틀은 모두 같은 순서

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
let seq = 0;
function addFruit(t, x, y, a = 0, vx = 0, vy = 0, grow = false) {
  const body = world.createBody({ type: "dynamic", position: V(x / S, y / S), angle: a, linearVelocity: V(vx, vy), angularDamping: .6, linearDamping: .05 });
  const o = { t, id: seq = (seq + 1) % 1296, body, x, y, a, px: x, py: y, pa: a, age: 0, wow: 0, sq: 0, hitT: 0, blink: Math.random() * 4, grow: grow ? 0 : 1, over: false, fx: null };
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
  if (B) burrTick(B, () => elapsed() / 1000, n => { snd.fx("shake"); buzz([30, 30, 30]); quake = Math.max(quake, 5); for (const [x, y] of burrSpots(n)) addFruit(BURR, x, y, Math.random() * 6, 0, 4); });
  if (over && Math.floor(before * 2) !== Math.floor(g.danger * 2) && g.danger > .4) snd.fx("tick");
  if (g.danger >= LIMIT) finish();
}
function mergeAll() {
  let any = false;
  for (let c = world.getContactList(); c; c = c.getNext()) {
    if (!c.isTouching()) continue;
    const a = c.getFixtureA().getBody().getUserData(), b = c.getFixtureB().getBody().getUserData();
    if (!a || !b || a.dead || b.dead || a.t !== b.t || a.t === BURR || a.mate || b.mate || a.grow < .6 || b.grow < .6) continue;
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
      g.score += 500; bonus(); splash(x, y, t, 60); ring(x, y, 150, "#ffd23f"); pop(x, y, "수박 두 통! +500", 34); quake = 14; snd.fx("melon"); buzz([40, 40, 80]); burst(x, y, 170); attack(12, x, y); continue;
    }
    const n = t + 1, R = TIERS[n].r, o = addFruit(n, Math.max(R * .8, Math.min(W - R * .8, x)), Math.min(H - R * .74, y), 0, vx, vy - 2.2, true);
    o.a = o.pa = 0; o.wow = .5; o.sq = .14; o.age = Math.min(a.age, b.age, .9);
    const got = TIERS[n].pts * mul; g.score += got; if (n > g.best) { g.best = n; g.bestT = clock; }
    splash(x, y, n, 10 + n * 2); ring(x, y, R * 1.7, TIERS[n].juice[0]);
    pop(x, y - R * .3, "+" + got, 22 + n * 1.2); if (mul > 1) pop(x, y - R * .3 - 26, mul + "연속!", 22, "#ffd23f");
    if (n === TOP) { g.melons++; bonus(); quake = 11; pop(x, y - 70, "수박 완성!", 38, "#ffd23f"); snd.fx("melon"); buzz([30, 30, 60]); }
    else { snd.fx("merge", n, mul - 1); if (n > 4) buzz(12); if (n > 6) quake = Math.max(quake, 4); }
    burst(x, y, R + 12); attack((ATK[n] || 0) + (g.combo > 2 ? 1 : 0), x, y);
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
const img = {}; let ready = false, scale = 1, sprites = [], faces = [], dark = [], shadeImg;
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
  st.style.width = tall ? "" : VW * k + "px"; // 가운데 칸이 상자보다 좁아져 옆 칸(순위·상대 화면)을 덮지 않게
  // 과일 그림을 화면 크기에 맞춰 미리 줄여 둠
  faces = TIERS.map((t, i) => { const m = img["f" + i], c = document.createElement("canvas"); if (!m.naturalWidth) return c; const w = Math.ceil(t.r * 1.04 * FB.w * scale) + 1; c.width = w * FB.n; c.height = Math.ceil(w * FB.h / FB.w); const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; const q = m.naturalWidth / FB.n; for (let j = 0; j < FB.n; j++) x.drawImage(m, j * q, 0, q, m.naturalHeight, j * w, 0, w, c.height); return c; });
  sprites = TIERS.map((t, i) => { const n = Math.ceil(t.r * 3.12 * scale), c = document.createElement("canvas"); c.width = c.height = n; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; if (img[i].naturalWidth) x.drawImage(img[i], 0, 0, n, n); return c; });
  dark = sprites.map(s => { const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"); x.drawImage(s, 0, 0, 128, 128); x.globalCompositeOperation = "source-in"; x.fillRect(0, 0, 128, 128); return c; });
  shadeImg = document.createElement("canvas"); shadeImg.width = shadeImg.height = 256; const q = shadeImg.getContext("2d");
  let r = q.createRadialGradient(100, 84, 40, 128, 128, 128); r.addColorStop(0, "rgba(40,10,40,0)"); r.addColorStop(.62, "rgba(40,10,40,0)"); r.addColorStop(.97, "rgba(60,15,40,.17)"); r.addColorStop(1, "rgba(40,10,40,0)");
  q.fillStyle = r; q.fillRect(0, 0, 256, 256);
  q.translate(66, 48); q.rotate(-.76); q.scale(1.7, .8); r = q.createRadialGradient(0, 0, 1, 0, 0, 20); r.addColorStop(0, "rgba(255,255,255,.6)"); r.addColorStop(.5, "rgba(255,255,255,.3)"); r.addColorStop(1, "rgba(255,255,255,0)"); q.fillStyle = r; q.fillRect(-40, -40, 80, 80);
}
/* 얼굴: Blender 에서 과일 표면에 붙여 렌더한 조각(가장자리는 투명). 한 장에 표정 7개가 가로로 있음
   m = 0 평소, 1 기쁨, 2 걱정, 3 어질, 4 두근(들려 있을 때), 5 설렘(짝이 가까이), 6 깜빡 */
const FB = { x: -.92, y: -.56, w: 1.84, h: 1.2, n: 7 }; // 조각 자리 (과일 반지름 = 1)
function face(t, u, m, blink, gx = 0, gy = 0, src = faces[t]) { // u = 과일 그림에서 반지름 1 의 길이
  if (!src || !src.width) return; const w = src.width / FB.n, i = blink && (m === 0 || m > 3) ? 6 : m;
  ctx.drawImage(src, i * w, 0, w, src.height, (FB.x + gx * .05) * u, (FB.y + gy * .045) * u, FB.w * u, FB.h * u);
}
function fruit(t, x, y, a, k = 1, m = 0, blink = false, sq = 0, gx = 0, gy = 0) {
  const r = TIERS[t].r * k; if (r < 1) return;
  ctx.save(); ctx.translate(x, y); if (sq > .005) { const w = 1 + sq * Math.cos(clock * 30) * .6; ctx.scale(w, 2 - w); }
  ctx.save(); ctx.rotate(a); const n = r * 3.12; ctx.drawImage(sprites[t], -n / 2, -n / 2, n, n); ctx.restore();
  const c = Math.cos(a), q2 = Math.sin(a); ctx.save(); ctx.rotate(a); face(t, n / 3, m, blink, gx * c + gy * q2, gy * c - gx * q2); ctx.restore();
  const q = t === 1 ? .9 : t === 3 || t === 4 ? .95 : .99; ctx.drawImage(shadeImg, -r * q, -r * q, r * 2 * q, r * 2 * q); ctx.restore(); // 빛은 얼굴 위까지 함께, 굴러도 늘 왼쪽 위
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
  if (B) drawBattle();
  if (hot && live) { const left = Math.max(0, LIMIT - d); label("넘치기 직전! " + left.toFixed(1), W / 2, LINE + 40, 32, "#ffd23f", "#a3160e"); }
}
function label(s, x, y, z, c, o = "#2b1a10") { ctx.font = `${z}px DoHyeon, "Malgun Gothic", sans-serif`; ctx.lineWidth = z * .24; ctx.strokeStyle = o; ctx.strokeText(s, x, y); ctx.fillStyle = c; ctx.fillText(s, x, y); }
function portrait(c, t, m) { // 화면 글자 쪽 그림(다음 과일, 제목)
  if (!img[t] || !img[t].naturalWidth) return;
  const x = c.getContext("2d"), n = c.width, back = ctx, r = n * .325; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, n, n); x.imageSmoothingQuality = "high";
  x.translate(n / 2, n * .525); x.drawImage(img[t], -r * 1.5, -r * 1.5, r * 3, r * 3); ctx = x; try { face(t, r, m, false, 0, 0, img["f" + t]); } finally { ctx = back; }
}
function preview() { if (ready) portrait($("nextImg"), g.next, 0); }
function plank() { // 앞판에 과일 순서. 이번 판에 만든 과일까지 색이 켜짐
  const R = [10, 11.5, 12.5, 13.5, 14.5, 15.5, 16.5, 17.5, 18.5, 19.5, 22], total = R.reduce((a, b) => a + b * 2, 0), gap = (464 - total) / 10; let x = -22;
  const seen = Math.max(g.best, SPAWN - 1);
  for (let i = 0; i <= TOP; i++) {
    const r = R[i], on = i <= seen, b = g.bestT && i === g.best ? Math.max(0, 1 - (clock - g.bestT) / .5) : 0; x += r;
    const n = r * 3.12 * (1 + b * .5), y = 634 - b * 10;
    ctx.globalAlpha = on ? 1 : .34; ctx.drawImage(on ? sprites[i] : dark[i], x - n / 2, y - n / 2, n, n); ctx.globalAlpha = 1; if (on) { ctx.save(); ctx.translate(x, y); ctx.scale(1 + b * .5, 1 + b * .5); face(i, r * 1.04, b ? 1 : 0, false); ctx.restore(); }
    x += r + gap;
  }
}

/* ---------- 화면 글자 ---------- */
let shown = 0;
const bestSoFar = () => Math.max(Number(store.get(BEST, 0)) || 0, B ? 0 : g.score);
function ui() {
  $("best").textContent = num(bestSoFar()); $("melons").textContent = g.melons;
  preview(); $("nextName").textContent = TIERS[g.next].name;
  for (const k of ["swap", "shake", "pick"]) { $(k + "N").textContent = g[k]; $(k + "Btn").disabled = g[k] <= 0 || mode !== "play"; }
  $("pickBtn").setAttribute("aria-pressed", picking); $("stage").classList.toggle("pick", picking); $("pauseBtn").disabled = !B && mode !== "play";
  hint(picking ? "꺼낼 과일을 누르세요" : mode === "play" && !store.get("fruit_pop_seen", 0) && g.drops < 2 ? (matchMedia("(pointer:coarse)").matches ? "좌우로 밀고 손을 떼면 떨어져요" : "마우스로 겨누고 누르면 떨어져요") : "");
}
const hint = s => { $("hint").textContent = s; $("hint").hidden = !s; };
function show(id) { for (const p of ["pStart", "pPause", "pEnd", "pLobby", "pQuit", "pResult"]) $(p).hidden = p !== id; $("veil").hidden = !id; if (id) $(id).scrollTop = 0; }

/* ---------- 순위 ---------- */
let tab = "net";
const local = () => { const l = store.get(RANKS, []); return Array.isArray(l) ? l.filter(r => r && Number.isFinite(r.score)) : []; };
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
function keep() { if (B) return; if (mode === "play" || mode === "pause") store.set(SAVE, { g, f: fruits.map(o => [o.t, +o.x.toFixed(1), +o.y.toFixed(1), +o.a.toFixed(2)]) }); }
function validSave() { const s = store.get(SAVE, null); return s && s.g && Number.isInteger(s.g.score) && TIERS[s.g.cur] && TIERS[s.g.next] && Array.isArray(s.f) && s.f.length && s.f.every(q => Array.isArray(q) && TIERS[q[0]] && q.every(Number.isFinite)) ? s : null; }
function pause() { if (B) return quitAsk(); if (mode !== "play") return; mode = "pause"; picking = false; holding = false; keep(); snd.play(false); $("againBtn").textContent = "처음부터 다시"; show("pPause"); ui(); }
function resume() { if (mode !== "pause") return; mode = "play"; snd.unlock(); snd.play(true); show(null); ui(); }
function drop() {
  if (mode !== "play" || g.cool > 0 || picking) return;
  snd.unlock(); aimShown = clampAim(g.cur); addFruit(g.cur, aimShown + (Math.random() - .5) * 1.6, DROP_Y, 0, 0, 3).body.setAngularVelocity((Math.random() - .5) * 1.2); /* 아주 조금 어긋나게 → 탑처럼 서지 않음 */ snd.fx("drop");
  g.cur = g.next; g.next = rnd(); g.cool = .45; g.drops++; if (g.drops === 2) store.set("fruit_pop_seen", 1);
  ui(); if (g.drops % 3 === 0) keep();
}
let endQueue = 0;
function finish() {
  if (B) battleOut(); else store.del(SAVE);
  mode = "ending"; if (!$("pQuit").hidden) show(null); picking = false; holding = false; snd.play(false); snd.fx("over"); buzz([60, 60, 60]); g.danger = 0;
  for (const o of fruits) { o.dizzy = true; o.over = false; } endQueue = 1.5; ui();
}
function endScreen() {
  if (B) { mode = "watch"; ui(); return; }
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
  if ((k === "KeyP" || k === "Escape") && !e.repeat) { if (picking) { picking = false; ui(); } else if (B) quitAsk(); else mode === "play" ? pause() : resume(); return; }
  if (mode !== "play" || !$("veil").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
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
// 폰에서는 늘 전체 화면. 브라우저는 손가락을 댄 뒤에만 허락하므로, 누를 때마다 풀려 있으면 다시 켬 (아이폰 사파리는 지원하지 않음)
const phone = matchMedia("(pointer:coarse)").matches && window === top;
function goFull(e) {
  const el = document.documentElement;
  if (!phone || document.fullscreenElement || !el.requestFullscreen || (e.target.closest && e.target.closest("input, #fullBtn"))) return;
  el.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
}
addEventListener("pointerup", goFull); addEventListener("click", goFull);
if (!document.documentElement.requestFullscreen || phone) $("fullBtn").hidden = true;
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
document.addEventListener("visibilitychange", () => { if (B) return hiddenInBattle(); if (document.hidden) { pause(); snd.play(false); } }); addEventListener("pagehide", () => { if (mode === "ending" && !B) endScreen(); else keep(); });
addEventListener("resize", () => { if (ready) layout(); });

/* ---------- 배틀 ---------- */
const NET = window.FP_NET, LB = NET.lobby, MAXP = 6;
// 참가자 번호(16자리)를 11자로 줄여 보냄: 서버 규칙의 pl 80자 제한에 6명이 들어가게
const shortId = i => btoa(i.replace(/../g, h => String.fromCharCode(parseInt(h, 16))).toString()).slice(0, 11);
const longId = s => { if (s.length === 16) return s; try { return Array.from(atob(s + "="), c => c.charCodeAt(0).toString(16).padStart(2, "0")).join(""); } catch { return ""; } };
const ATK = { 5: 1, 6: 2, 7: 3, 8: 4, 9: 6, 10: 8 };   // 만든 과일 → 보내는 밤송이 수 (사과부터)
const b36 = (n, w) => Math.max(0, Math.min(36 ** w - 1, Math.round(n))).toString(36).padStart(w, "0");
const elapsed = () => NET.now() - B.t0;
function menuButtons() { const s = validSave(); $("contBtn").hidden = !s; $("startBtn").textContent = s ? "새로 시작하기" : "시작하기"; $("startBtn").className = s ? "lite wide" : "go"; }
function menu() { B = null; clearAll(); g = newGame(); shown = 0; mode = "menu"; awake(false); optUI(); snd.play(false); rivals(); menuButtons(); show("pStart"); ui(); }

// 과일이 합쳐진 자리 가까이의 밤송이를 터뜨림
function burst(x, y, R) { for (const o of fruits) if (o.t === BURR && !o.dead && Math.hypot(o.x - x, o.y - y) < R + TIERS[BURR].r) { splash(o.x, o.y, BURR, 12); ring(o.x, o.y, 34, "#d3cf78"); kill(o); } }
// 공격: 나에게 올 밤송이를 먼저 막고, 남은 것은 살아 있는 상대 한 명에게
function attack(n, x, y) {
  if (!B || B.out || n < 1) return; const block = Math.min(B.queue, n); B.queue -= block; n -= block;
  if (block) pop(x, y + 30, `${block}개 막음`, 22, "#bfe8ff"); if (!n) return;
  const live = [...B.peers.values()].filter(p => !p.out); if (!live.length) return;
  const p = live[Math.floor(Math.random() * live.length)]; if (p.bot) hurt(p.bot, n); else B.atk[p.id] = (B.atk[p.id] || 0) + n; p.hit = 1; fly(n, p, x, y); pop(x, y + 30, `밤송이 ${n}개 발사!`, 24, "#ffe08a"); snd.fx("swap");
}
const frozen = () => !!(B && B.local && !$("pQuit").hidden); // 컴퓨터와 할 때는 나가기 창에서 멈춤
const hurt = (q, n) => { if (q.queue < 1) q.qT = 3; q.queue += n; };
const burrSpots = n => { const w = (W - 50) / n; return Array.from({ length: n }, (_, i) => [25 + w * (i + .15 + Math.random() * .7), 20 - Math.random() * 30]); };
function burrTick(q, sec, fall) { // 받은 밤송이는 3초 뒤부터 떨어짐. 2분이 지나면 저절로도 떨어져 끝이 남
  const s = sec(), gap = s > 360 ? 2.5 : s > 240 ? 5 : s > 120 ? 11 : 0;
  if (gap && (q.auto += DT) > gap) { q.auto = 0; if (q.queue < 1) q.qT = 1.5; q.queue++; }
  if (q.queue < 1 || (q.qT -= DT) > 0) return; const n = Math.min(5, q.queue); q.queue -= n; q.qT = 3; fall(n);
}
// 밤송이가 상대 화면으로(또는 상대 화면에서) 날아감
function fly(n, p, x, y, back) {
  if (calm || !p.cv || !p.cv.animate) return; const a = cv.getBoundingClientRect(), b = p.cv.getBoundingClientRect(), k = a.width / VW;
  const me = [a.left + ((back ? W / 2 : x) - VX) * k, a.top + ((back ? LINE + 24 : y) - VY) * k], it = [b.left + b.width / 2, b.top + b.height * .3], [f, t] = back ? [it, me] : [me, it];
  for (let i = 0; i < Math.min(n, 6); i++) {
    const e = document.createElement("img"); e.src = img[BURR].src; e.className = "fly"; document.body.append(e); const j = (i - 2) * 12;
    const an = e.animate([{ transform: `translate(${f[0]}px,${f[1]}px) scale(.7)` }, { transform: `translate(${(f[0] + t[0]) / 2 + j}px,${Math.min(f[1], t[1]) - 50 + j}px) scale(1.15) rotate(200deg)` }, { transform: `translate(${t[0]}px,${t[1]}px) scale(.45) rotate(400deg)` }], { duration: 520, delay: i * 55, easing: "ease-in-out", fill: "backwards" });
    an.onfinish = an.oncancel = () => e.remove();
  }
}
function hitMe(p, n) { if (!B || B.out || mode === "end") return; hurt(B, n); p.shot = 1; fly(n, p, 0, 0, true); snd.fx("tick"); }
const packState = () => JSON.stringify({ k: ++B.seq, s: g.score, o: B.out ? 1 : 0, ot: B.ot, a: B.atk, q: B.queue, d: g.danger > .3 ? 1 : 0, c: mode === "play" ? g.cur : -1, x: Math.round(aimShown), f: fruits.slice(0, 160).map(o => o.t.toString(36) + b36(o.id, 2) + b36(o.x, 2) + b36(o.y + 200, 2) + b36(((o.a % 6.2832) + 6.2832) % 6.2832 / 6.2832 * 35, 1)).join("") });
function onPeer(id, m) {
  const p = B && B.peers.get(id); if (!p || !Number.isInteger(m.k) || m.k <= p.k || typeof m.f !== "string") return;
  const b4 = p.s + "" + p.ot; p.k = m.k; p.at = Date.now(); p.seen = true; p.s = Math.max(0, Math.min(1e7, m.s | 0)); p.d = m.d ? 1 : 0; p.c = m.c >= 0 && m.c < SPAWN ? m.c : -1; p.x = Math.max(0, Math.min(W, +m.x || 0));
  if (m.o && !p.out) { p.out = true; p.ot = Math.max(1, +m.ot || 0); snd.fx("over"); }
  const mine = Math.min(9999, (m.a && m.a[NET.id]) | 0); if (mine > p.got) { const n = Math.min(40, mine - p.got); p.got = mine; hitMe(p, n); }
  const next = new Map(); for (let i = 0; i + 8 <= m.f.length && i < 1280; i += 8) {
    const t = parseInt(m.f[i], 36), k = m.f.slice(i + 1, i + 3); if (!(t <= BURR)) continue;
    const x = parseInt(m.f.slice(i + 3, i + 5), 36), y = parseInt(m.f.slice(i + 5, i + 7), 36) - 200, a = parseInt(m.f[i + 7], 36) / 35 * 6.2832, o = p.f.get(k); if (!Number.isFinite(x + y + a)) continue;
    next.set(k, o && o.t === t ? Object.assign(o, { tx: x, ty: y, ta: a }) : { t, x, y, a, tx: x, ty: y, ta: a });
  } p.f = next; if (b4 !== p.s + "" + p.ot && !$("pResult").hidden) paintResult();
}
function battleOut() { if (!B || B.out) return; B.out = true; B.ot = Math.max(1, Math.round(elapsed())); B.queue = 0; }
function hiddenInBattle() { if (B.local) { if (document.hidden) { snd.play(false); if ($("pQuit").hidden && !B.done) quitAsk(); } else if (mode === "play") snd.play(true); return; }
  if (document.hidden) { B.hid = Date.now(); snd.play(false); } else { awayCheck(); B.hid = 0; if (mode === "play") snd.play(true); } }
function awayCheck() { if (B && B.hid && !B.out && !B.done && Date.now() - B.hid > 10000) { finish(); B.away = true; } } // 10초 넘게 자리를 비우면 탈락
const gen = mid => { let s = 7; for (const c of mid) s = Math.imul(s ^ c.charCodeAt(0), 16777619) >>> 0; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
function startBattle(mid, t0, list, level) { // list = [{id, n}] 나 포함. level 이 있으면 컴퓨터와
  const local = level !== undefined;
  B = { mid, t0, list, local, level, nick: opt.nick || "나", rng: gen(mid), peers: new Map(), atk: {}, queue: 0, qT: 0, auto: 0, seq: 0, out: false, ot: 0, hid: 0, done: false };
  for (const p of list) if (p.id !== NET.id) B.peers.set(p.id, { id: p.id, n: p.n, k: 0, s: 0, d: 0, c: -1, x: W / 2, f: new Map(), out: false, ot: 0, got: 0, at: Date.now() + Math.max(0, t0 - NET.now()) + 6000, hit: 0, shot: 0, seen: local, bot: local ? makeBot(level, gen(mid)) : null });
  clearAll(); g = newGame(); shown = 0; mode = "ready"; awake(true); snd.setSong("upbeat");
  B.link = local ? { direct: 0, close() {} } : NET.match(mid, [...B.peers.keys()], () => { awayCheck(); return packState(); }, onPeer); const link = B.link; setTimeout(() => { if (B && B.link === link && document.hidden) hiddenInBattle(); }, 0);
  snd.unlock(); show(null); rivals(); ui(); if (ready) layout();
}
// 겨루는 동안 폰 화면이 꺼지지 않게
let lock = null; async function awake(on) { try { if (on && navigator.wakeLock && !document.hidden) { if (!lock || lock.released) { const l = await navigator.wakeLock.request("screen"); if (B) lock = l; else l.release(); } } else if (!on && lock) { lock.release(); lock = null; } } catch {} }

/* 컴퓨터 상대: 같은 규칙의 상자를 하나 더 계산함 */
const LEVELS = [{ n: "쉬움", wait: 2.1, slip: .45, see: 0 }, { n: "보통", wait: 1.45, slip: .15, see: .6 }, { n: "어려움", wait: 1.0, slip: 0, see: 1 }];
const BOTS = ["밤톨이", "도토리", "솔방울", "호두", "은행알"];
function makeBot(level, rng) {
  const L = LEVELS[level], w = new pl.World({ gravity: V(0, 50), allowSleep: true }), wall = w.createBody(), ef = { friction: .1, restitution: .05 }, r5 = () => Math.floor(rng() * SPAWN);
  wall.createFixture(pl.Box(20, 5, V(W / 2 / S, H / S + 5)), { friction: .35, restitution: .05 }); wall.createFixture(pl.Box(5, 40, V(-5, H / 2 / S)), ef); wall.createFixture(pl.Box(5, 40, V(W / S + 5, H / 2 / S)), ef);
  const q = { f: [], score: 0, danger: 0, combo: 0, comboT: 0, cur: r5(), next: r5(), queue: 0, qT: 0, auto: 0, wait: L.wait, x: W / 2, dead: false };
  const set = (o, r) => { if (o.fx) o.body.destroyFixture(o.fx); o.fx = o.body.createFixture(pl.Circle(r / S), { density: 1, friction: .3, restitution: .12 }); };
  const add = (t, x, y, vy, grow) => { const body = w.createBody({ type: "dynamic", position: V(x / S, y / S), linearVelocity: V(0, vy), angularDamping: .6, linearDamping: .05 }), o = { t, body, x, y, a: 0, tx: x, ty: y, ta: 0, age: 0, grow: grow ? 0 : 1 }; body.setUserData(o); set(o, TIERS[t].r * (grow ? .72 : 1)); q.f.push(o); return o; };
  const rest = (x, r) => { let y = H - r, on = null; for (const o of q.f) { const R = TIERS[o.t].r + r, dx = o.x - x; if (Math.abs(dx) < R) { const v = o.y - Math.sqrt(R * R - dx * dx); if (v < y) { y = v; on = o; } } } return [y, on]; };
  function choose() { // 놓을 자리마다 점수를 매김: 같은 과일에 닿으면 좋고, 높으면 나쁨
    const t = q.cur, r = TIERS[t].r; if (Math.random() < L.slip) return r + Math.random() * (W - 2 * r); let bx = W / 2, bs = -1e9;
    for (let i = 0; i <= 28; i++) {
      const x = r + 1 + (W - 2 * r - 2) * i / 28, [y, on] = rest(x, r); let v = y * .35 + Math.random() * 6;
      for (const o of q.f) { const d = Math.hypot(o.x - x, o.y - y) - TIERS[o.t].r - r; if (d > 14) continue; if (o.t === t) v += 130 + (o === on ? 30 : 0); else if (o.t === t + 1) v += 26 * L.see; else if (o.t !== BURR && o.t > t + 2) v -= 5 * L.see; }
      if (on && on.t < t) v -= 34 * L.see; if (y - r < LINE + 20) v -= 200; if (v > bs) { bs = v; bx = x; }
    } return bx;
  }
  q.step = (sec, fire) => {
    if (q.comboT > 0 && (q.comboT -= DT) <= 0) q.combo = 0; w.step(DT, 8, 6);
    for (const o of q.f) { const p = o.body.getPosition(); o.age += DT; o.x = o.tx = p.x * S; o.y = o.ty = p.y * S; o.a = o.ta = o.body.getAngle(); if (o.grow < 1) { o.grow = Math.min(1, o.grow + DT / .14); set(o, TIERS[o.t].r * (.72 + .28 * o.grow)); } }
    const pairs = []; for (let c = w.getContactList(); c; c = c.getNext()) { if (!c.isTouching()) continue; const a = c.getFixtureA().getBody().getUserData(), b = c.getFixtureB().getBody().getUserData(); if (!a || !b || a.used || b.used || a.t !== b.t || a.t === BURR || a.grow < .6 || b.grow < .6) continue; a.used = b.used = true; pairs.push([a, b]); }
    for (const [a, b] of pairs) {
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, n = a.t + 1; q.combo++; q.comboT = 1.25; const R = n > TOP ? 170 : TIERS[n].r; w.destroyBody(a.body); w.destroyBody(b.body);
      for (const o of q.f) if (o.t === BURR && !o.used && Math.hypot(o.x - x, o.y - y) < R + 12 + TIERS[BURR].r) { o.used = true; w.destroyBody(o.body); }
      if (n > TOP) q.score += 500; else { add(n, Math.max(R * .8, Math.min(W - R * .8, x)), Math.min(H - R * .74, y), -2.2, true).age = Math.min(a.age, b.age, .9); q.score += TIERS[n].pts * Math.min(q.combo, 5); }
      let k = n > TOP ? 12 : (ATK[n] || 0) + (q.combo > 2 ? 1 : 0); const cut = Math.min(k, q.queue); q.queue -= cut; k -= cut; if (k) fire(k);
    }
    if (pairs.length) q.f = q.f.filter(o => !o.used);
    burrTick(q, sec, n => { for (const [x, y] of burrSpots(n)) add(BURR, x, y, 4); });
    const over = q.f.some(o => o.age > 1.2 && o.y - TIERS[o.t].r < LINE); q.danger = over ? q.danger + DT : Math.max(0, q.danger - DT * 3); if (q.danger >= LIMIT) { q.dead = true; return; }
    if ((q.wait -= DT) <= .35 && !q.pick) { q.pick = true; q.x = choose(); } if (q.wait <= 0) { add(q.cur, q.x, DROP_Y, 3); q.cur = q.next; q.next = r5(); q.pick = false; q.wait = L.wait * (.8 + Math.random() * .4); }
  };
  return q;
}
let botAcc = 0;
function stepBots(dt) {
  botAcc = Math.min(.2, botAcc + dt); while (botAcc >= DT) { botAcc -= DT;
    for (const p of B.peers.values()) { if (p.out) continue; const q = p.bot;
      q.step(() => elapsed() / 1000, n => { const t = [...B.peers.values()].filter(o => o !== p && !o.out); if (!B.out) t.push(null); if (!t.length) return; const o = t[Math.floor(Math.random() * t.length)]; if (o) { hurt(o.bot, n); o.hit = 1; } else hitMe(p, n); });
      p.s = q.score; p.d = q.danger > .3 ? 1 : 0; p.c = q.cur; p.x = q.x; p.f = q.f; p.at = Date.now(); if (q.dead) { p.out = true; p.ot = Math.max(1, Math.round(elapsed())); p.c = -1; snd.fx("over"); }
    } }
}
function startLocal(n, level) { startBattle("c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), NET.now() + 3300, [{ id: NET.id }, ...BOTS.slice(0, n).map((b, i) => ({ id: "bot" + i, n: b }))], level); }
const standing = () => [{ id: NET.id, n: B.nick, s: g.score, out: B.out, ot: B.ot, me: true }, ...B.peers.values()].sort((a, b) => a.out - b.out || b.ot - a.ot || b.s - a.s);
function battleFrame(dt, gap) {
  if (B.local && !B.done) B.t0 += (gap - (frozen() ? 0 : dt)) * 1000; // 컴퓨터와 할 때 멈춰 있던 시간(나가기 창·다른 앱)은 빼고 셈
  if (frozen()) return drawRivals(0);
  if (B.local && !B.done && mode !== "ready") stepBots(dt);
  if (mode === "ready") { const n = Math.ceil(-elapsed() / 1000); if (n !== B.cnt) { B.cnt = n; if (n > 0 && n < 4) snd.fx("tick"); } if (n <= 0) { mode = "play"; snd.play(true); snd.fx("merge", 6, 1); pop(W / 2, 250, "시작!", 60, "#ffd23f"); ui(); } }
  if (!B.done && mode !== "ready") {
    for (const p of B.peers.values()) if (!p.out && !p.bot && Date.now() - p.at > 15000) { p.out = p.gone = true; p.ot = Math.max(1, Math.round(elapsed())); }
    const alive = [...B.peers.values()].filter(p => !p.out).length;
    if (!B.out && !alive) { B.done = true; mode = "end"; holding = picking = false; snd.play(false); snd.fx("melon"); buzz([40, 40, 80]); for (const o of fruits) { o.wow = 1e9; o.over = false; } for (let i = 0; i < 6; i++) splash(60 + i * 60, 160, i + 3, 16); if (!$("pQuit").hidden) show(null); setTimeout(result, 1500, B); }
    else if (B.out && mode === "watch" && alive < 2) { B.done = true; setTimeout(result, 500, B); }
  }
  drawRivals(dt);
}
function result(b) {
  if (B !== b) return; mode = "end"; setTimeout(() => b.link.close(), 9000); // 늦게 오는 마지막 점수까지 받고 닫음
  if (!b.local && ![...b.peers.values()].every(p => p.gone)) { const w = store.get(WINS, { w: 0, n: 0 }); w.n++; if (!b.out) w.w++; store.set(WINS, w); }
  paintResult(); show("pResult"); ui();
}
function paintResult() {
  const l = standing(), i = l.findIndex(p => p.me);
  $("resTitle").textContent = i === 0 ? "1등! 이겼어요" : `${i + 1}등이에요`; $("resInfo").textContent = B.away ? "자리를 오래 비워서 탈락했어요." : i === 0 && [...B.peers.values()].every(p => p.gone) ? "상대와 연결이 끊겼어요. 전적에는 넣지 않아요." : i === 0 ? "끝까지 버틴 과일 대장!" : "오래 버틴 순서예요. 사과부터 큰 과일을 만들수록 밤송이를 많이 보내요.";
  $("resList").innerHTML = "<ol>" + l.map((p, k) => `<li class="${p.me ? "me" : ""}"><span>${k + 1}</span><span>${esc(p.n)}${p.gone ? " (연결 끊김)" : ""}</span><span>${num(p.s)}</span></li>`).join("") + "</ol>";
}
function quitAsk() { if (!$("pQuit").hidden) return show(null); if (mode === "ready" || mode === "play" || mode === "watch" || mode === "ending") { holding = picking = false; $("quitBtn").textContent = B.out || B.local ? "나가기" : "기권하기"; $("quitInfo").textContent = B.local ? "컴퓨터도 같이 멈춰 있어요." : "배틀은 멈추지 않아요.";  show("pQuit"); } }
function backToRoom() {
  if (B && B.local) { const n = B.peers.size, l = B.level; return startLocal(n, l); }
  if (B && B.link) B.link.close(); menu(); show("pLobby"); LB.set({ s: LB.me && LB.me.r ? 1 : 0, go: LB.me && LB.me.r === NET.id ? LB.me.go : 0 }); paintLobby(); }
function drawBattle() {
  if (mode === "ready") { const n = Math.ceil(-elapsed() / 1000); label(n > 3 ? "준비!" : String(Math.max(1, n)), W / 2, 270, n > 3 ? 70 : 120, "#ffd23f"); }
  if (mode === "watch" && !B.done) { label("구경하는 중", W / 2, 260, 40, "#fff"); label("남은 사람이 겨루고 있어요", W / 2, 302, 22, "#fff"); }
  if (B.queue > 0 && mode === "play") { // 곧 떨어질 밤송이
    const n = Math.min(8, B.queue), hurry = B.qT < 1; for (let i = 0; i < n; i++) fruit(BURR, W / 2 + (i - (n - 1) / 2) * 32, LINE + 24 + (hurry && !calm ? Math.sin(clock * 40 + i) * 2 : 0), 0, .85, 0);
    label(`밤송이 ${B.queue}개, ${Math.max(0, B.qT).toFixed(1)}초`, W / 2, LINE + 56, 22, hurry ? "#ff9a8f" : "#ffe08a");
  }
}
/* 상대 화면(작게) */
function rivals() {
  const el = $("rivals"), on = !!B; document.body.classList.toggle("battle", on); el.hidden = !on; if (!on) { el.innerHTML = ""; if (ready) layout(); return; }
  el.style.setProperty("--n", B.peers.size); el.classList.toggle("many", B.peers.size > 2); el.classList.toggle("lots", B.peers.size > 3); el.innerHTML = [...B.peers.values()].map(p => `<div class="rv" data-id="${esc(p.id)}"><canvas></canvas><p><span>${esc(p.n)}</span><b>0</b></p></div>`).join("");
  for (const d of el.children) { const p = B.peers.get(d.dataset.id); p.el = d; p.cv = d.querySelector("canvas"); p.sc = d.querySelector("b"); }
}
function drawRivals(dt) {
  for (const p of B.peers.values()) {
    const c = p.cv, dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr); if (!w) continue; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const back = ctx, k = w / W, e = 1 - Math.exp(-dt * (Date.now() - p.at > 700 ? 4 : 14)); ctx = c.getContext("2d");
    try {
      ctx.setTransform(k, 0, 0, k, 0, 30 * k); ctx.fillStyle = p.d ? "#f6cfc9" : "#d3e3f5"; ctx.fillRect(0, -30, W, H + 30);
      ctx.fillStyle = "rgba(198,42,32,.5)"; ctx.fillRect(0, LINE - 2, W, 5);
      if (p.c >= 0 && !p.out) { p.sx = (p.sx || p.x) + (p.x - (p.sx || p.x)) * e; fruit(p.c, p.sx, 34, 0, 1, 0); }
      for (const o of p.f.values()) { o.x += (o.tx - o.x) * e; o.y += (o.ty - o.y) * e; let da = o.ta - o.a; da -= Math.round(da / 6.2832) * 6.2832; o.a += da * e; fruit(o.t, o.x, o.y, o.a, 1, p.out ? 3 : p.d ? 2 : 0); }
      if (p.hit > 0) { p.hit -= dt * 1.6; ctx.globalAlpha = Math.max(0, p.hit); ctx.fillStyle = "#ffd23f"; ctx.fillRect(0, -30, W, H + 30); ctx.globalAlpha = 1; }
      if (p.out || !p.seen) { ctx.fillStyle = p.out ? "rgba(43,26,16,.55)" : "rgba(43,26,16,.2)"; ctx.fillRect(0, -30, W, H + 30); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round"; label(p.gone ? "끊김" : p.out ? "탈락" : "연결 중", W / 2, H / 2 - 20, 96, "#fff"); }
    } finally { ctx = back; }
    const s = num(p.s); /* 점수 */ if (p.sc.textContent !== s) p.sc.textContent = s; if (p.shot > 0) p.shot -= dt; p.el.classList.toggle("shot", p.shot > 0); p.el.classList.toggle("bad", !!p.d && !p.out);
  }
}

/* 대기실 */
const WINS = "fruit_pop_battle_v1", HOME = location.protocol === "https:" ? location.origin + location.pathname : "https://hunterkmyp.github.io/fruits/";
let guestOf = (location.hash.match(/^#r=([0-9a-f]{16})$/) || [])[1] || "", guestAt = 0, hostSeen = 0; // 초대 링크로 들어온 방
let people = [], lastGo = 0, invited = null, asked = 0, autoAt = 0, autoKey = "", quick = false, no = {}, joinedAt = 0;
const room = r => people.filter(p => p.r === r && r), mineRoom = () => LB.me && LB.me.r ? room(LB.me.r) : [];
const lobbyMsg = s => { $("lobMsg").textContent = s; };
async function enterLobby(e) {
  e.preventDefault(); const n = $("lobNick").value.replace(/\s+/g, " ").trim(); if (!n) { lobbyMsg("닉네임을 적어 주세요."); $("lobNick").focus(); return; }
  snd.unlock(); opt.nick = n; saveOpt(); $("lobGo").disabled = true; lobbyMsg("접속하는 중");
  try { await LB.enter(n, onLobby, () => lobbyMsg("연결이 불안정해요. 다시 연결하고 있어요.")); lobbyMsg(guestOf ? "초대한 친구의 방을 찾는 중" : ""); guestAt = Date.now(); paintLobby(); }
  catch (x) { LB.leave(); lobbyMsg(x.status === 403 ? "배틀 서버가 아직 열리지 않았어요. Firebase 규칙을 게시해야 합니다." : x.status === 429 ? "오늘 무료 사용량을 다 썼어요. 내일 다시 할 수 있어요." : "연결되지 않았어요. 인터넷을 확인하고 다시 눌러 주세요."); }
  $("lobGo").disabled = false;
}
function joinRoom(r) { joinedAt = hostSeen = Date.now(); guestOf = ""; const h = people.find(p => p.id === r); lastGo = Math.max(lastGo, h ? h.go : 0); invited = null; asked = 0; LB.set({ r, s: 1, inv: "", pl: "" }); paintLobby(); }
function leaveRoom() { quick = false; asked = 0; LB.set({ r: "", s: 0, inv: "", pl: "" }); paintLobby(); }
const openRooms = () => people.filter(p => p.id !== NET.id && p.r === p.id && p.s === 1 && room(p.id).length < MAXP);
function onLobby(list) {
  const me = LB.me; if (!me) return; people = list.filter(p => p.id !== NET.id); people.push({ id: NET.id, ...me }); if ($("lobMsg").textContent.startsWith("연결이 불안정")) lobbyMsg("");
  if (B) return;
  if (guestOf && !me.r) { // 초대한 사람이 잠깐 다른 앱에 가 있을 수 있어 1분 기다림
    const h = people.find(p => p.id === guestOf && p.r === p.id); if (h && h.s === 1 && room(h.id).length < MAXP) { lobbyMsg(""); return joinRoom(h.id); }
    lobbyMsg(h ? "친구가 경기 중이에요. 끝나면 바로 들어갑니다." : "초대한 친구의 방을 찾는 중"); if (h) guestAt = Date.now(); else if (Date.now() - guestAt > 60000) { guestOf = ""; lobbyMsg("초대한 방이 닫혔어요. 다른 사람과 겨뤄 보세요."); }
  }
  if (me.r && me.r !== NET.id) { // 손님: 방장이 시작했는지 봄
    const h = people.find(p => p.id === me.r);
    if (Date.now() - joinedAt < 8000 && room(me.r).length > MAXP) { leaveRoom(); lobbyMsg("방이 가득 찼어요."); return; } // 마지막 자리에 동시에 들어온 경우
    if (h) hostSeen = Date.now(); if (h ? h.r !== h.id && Date.now() - joinedAt > 6000 : Date.now() - hostSeen > 25000) { { leaveRoom(); lobbyMsg("방장이 나가서 방이 닫혔어요."); } }
    else if (h.go > lastGo && Math.abs(NET.now() - h.go) < 12000) { lastGo = h.go; const ids = h.pl.split(",").map(longId); if (ids.includes(NET.id)) return go(h.id, h.go, ids); }
  } else if (me.r) { // 방장: 두 명이 모이면 10초 뒤 저절로 시작
    const m = room(NET.id).filter(p => p.s === 1).slice(0, MAXP), busy = room(NET.id).some(p => p.id !== NET.id && p.s === 2), k = m.map(p => p.id).sort().join() + busy; if (k !== autoKey) { autoKey = k; autoAt = Date.now() + (busy ? 30000 : 10000); } // 아직 결과창을 보는 사람은 30초까지 기다림
    if (m.length > 1) { asked = 0; if (me.inv) LB.set({ inv: "" }); if (Date.now() >= autoAt) return hostStart(); }
    else {
      if (asked) { const x = people.find(p => p.id === me.inv); if (x && x.r === x.id && x.inv === NET.id && x.id < NET.id) return joinRoom(x.id); // 서로 동시에 도전 → 한쪽이 상대 방으로
        if (!x || x.inv === "-" + NET.id || Date.now() - asked > 25000) { leaveRoom(); lobbyMsg(!x || x.inv !== "-" + NET.id ? "상대가 응답하지 않았어요." : `${x.n} 님이 다음에 하자고 했어요.`); return; } }
      if (quick) { const o = openRooms().filter(p => !p.inv && (room(p.id).length > 1 || p.id < NET.id))[0]; if (o) return joinRoom(o.id); } // 둘 다 방을 만들고 기다리는 경우
    }
  } else { const h = people.find(p => p.inv === NET.id && p.r === p.id && p.s === 1 && !(no[p.id] > Date.now())); if (h && (!invited || invited.id !== h.id)) { snd.fx("merge", 5, 2); buzz([40, 40, 40]); } invited = h || null; }
  paintLobby();
}
function hostStart() {
  const m = [{ id: NET.id }, ...room(NET.id).filter(p => p.s === 1 && p.id !== NET.id)].slice(0, MAXP); if (m.length < 2 || B) return;
  const t = Math.round(NET.now()) + 5500, ids = m.map(p => p.id); lastGo = t; autoKey = ""; LB.set({ s: 2, go: t, pl: ids.map(ids.length > 4 ? shortId : i => i).join(), inv: "" }); go(NET.id, t, ids, true);
}
function go(host, t, ids, own) {
  ids = [...new Set(ids)].filter(i => /^[0-9a-f]{16}$/.test(i)).slice(0, MAXP); // 방장이 보낸 목록은 믿지 않음: 번호 모양만 받음 (화면에 그대로 들어가므로)
  quick = false; guestOf = ""; if (!own) LB.set({ s: 2 }); startBattle(host + "x" + t.toString(36), t, ids.map(i => ({ id: i, n: i === NET.id ? opt.nick : (people.find(p => p.id === i) || { n: "손님" }).n }))); }
function paintLobby() {
  const me = LB.me, inn = !!me; $("lobForm").hidden = inn; $("lobIn").hidden = !inn; $("lobRoom").hidden = !inn || !me.r; $("lobAll").hidden = !inn || !!me.r; $("lobInv").hidden = !inn || !invited || !!me.r; if (!inn) return;
  if (invited) $("lobInvText").textContent = `${invited.n} 님이 도전했어요!`;
  if (me.r) {
    const m = mineRoom().sort((a, b) => (b.id === me.r) - (a.id === me.r)), host = me.r === NET.id, n = m.filter(p => p.s === 1).length, left = Math.max(0, Math.ceil((autoAt - Date.now()) / 1000)), x = asked && people.find(p => p.id === me.inv);
    $("lobSlots").innerHTML = Array.from({ length: MAXP }, (_, i) => m[i] ? `<li class="on"><b>${esc(m[i].n)}</b>${m[i].s === 2 ? "경기 중" : m[i].id === me.r ? "방장" : "준비 완료"}</li>` : "<li>빈자리</li>").join("");
    $("lobWait").textContent = !host && m.length && m[0].id === me.r && m[0].s === 2 ? "방장이 경기 중이에요. 끝나면 같이 시작해요." : x ? `${x.n} 님의 대답을 기다리는 중` : n < 2 ? "같이 할 사람을 기다리는 중. 두 명부터 시작해요." : host ? (m.some(p => p.id !== me.r && p.s === 2) ? `아직 돌아오지 않은 사람이 있어요. ${left}초 뒤 시작해요.` : `${left}초 뒤 저절로 시작해요.`) : "방장이 곧 시작해요."; $("lobStart").hidden = !host || n < 2;
  } else {
    const o = people.filter(p => p.id !== NET.id), w = store.get(WINS, null); $("lobCount").textContent = `지금 접속한 사람 ${o.length + 1}명` + (w && w.n ? `, 내 전적 ${w.n}판 ${w.w}승` : "");
    // 방 목록: 줄 전체를 누르면 들어감. 경기 중인 방은 들어가 두면 다음 판부터 함께함
    const rooms = o.filter(p => p.r === p.id).sort((a, b) => a.s - b.s).map(h => { const n = room(h.id).length, full = n >= MAXP; return `<li><button data-join="${h.id}"${full ? " disabled" : ""}><span>${esc(h.n)} 님의 방</span><small>${n}/${MAXP}, ${h.s === 2 ? "경기 중" : full ? "가득 참" : "대기 중"}</small><b>${full ? "" : "들어가기"}</b></button></li>`; }).join("") || '<li class="none">아직 방이 없어요. 방을 만들면 접속한 사람들에게 보여요.</li>';
    const who = o.filter(p => !p.r).map(p => `<li><span>${esc(p.n)}</span><small>${p.s === 2 ? "경기 중" : "대기실"}</small>${p.s === 0 ? `<button class="lite" data-ask="${p.id}">도전</button>` : ""}</li>`).join("");
    for (const [el, html] of [[$("lobRooms"), rooms], [$("lobList"), who]]) if (el._h !== html) { el._h = html; el.innerHTML = html; }
    $("lobWho").hidden = !who;
  }
}
async function invite() {
  if (!LB.me) return; if (!LB.me.r) joinRoom(NET.id); const url = `${HOME}#r=${LB.me.r}`, b = $("lobShare"); let ok = "초대 주소를 복사했어요";
  try { if (navigator.share && matchMedia("(pointer:coarse)").matches) { await navigator.share({ title: "과일팡 배틀", text: `${LB.me.n} 님이 과일팡 배틀에 초대했어요`, url }); ok = "초대를 보냈어요"; } else await navigator.clipboard.writeText(url); }
  catch (e) { if (e && e.name === "AbortError") return; const t = document.createElement("textarea"); t.value = url; document.body.append(t); t.select(); let c = false; try { c = document.execCommand("copy"); } catch {} t.remove(); if (!c) return lobbyMsg("이 주소를 친구에게 보내세요: " + url); }
  b.textContent = ok; setTimeout(() => b.textContent = "친구 초대하기", 1800);
}
click("lobShare", invite); click("lobInvite", invite);
let botN = 1, botL = 1; const segs = () => { document.querySelectorAll("[data-bots]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.bots === botN)); document.querySelectorAll("[data-level]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.level === botL)); };
document.querySelectorAll("[data-bots]").forEach(b => b.addEventListener("click", () => { botN = +b.dataset.bots; segs(); })); document.querySelectorAll("[data-level]").forEach(b => b.addEventListener("click", () => { botL = +b.dataset.level; segs(); })); segs();
click("botGo", () => { const n = $("lobNick").value.replace(/\s+/g, " ").trim(); if (n) { opt.nick = n; saveOpt(); } startLocal(botN, botL); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) { LB.poke(); if (B) awake(true); } });
click("battleBtn", () => { $("lobNick").value = opt.nick; lobbyMsg(""); show("pLobby"); paintLobby(); });
$("lobForm").addEventListener("submit", enterLobby);
click("lobQuick", () => { const o = openRooms().filter(p => !p.inv)[0]; quick = true; lobbyMsg(""); o ? joinRoom(o.id) : joinRoom(NET.id); });
addEventListener("hashchange", () => { if (!B && /^#r=[0-9a-f]{16}$/.test(location.hash)) location.reload(); });
click("lobStart", hostStart); click("lobLeave", leaveRoom); click("lobBack", () => { quick = false; invited = null; guestOf = ""; LB.leave(); show("pStart"); });
click("lobMake", () => { lobbyMsg(""); joinRoom(NET.id); });
$("lobRooms").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if (room(b.dataset.join).length >= MAXP) return lobbyMsg("방이 가득 찼어요."); lobbyMsg(""); joinRoom(b.dataset.join); });
$("lobList").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; lobbyMsg(""); joinRoom(NET.id); asked = Date.now(); LB.set({ inv: b.dataset.ask }); paintLobby(); });
click("lobYes", () => { if (!invited) return; if (room(invited.id).length >= MAXP) return lobbyMsg("방이 가득 찼어요."); joinRoom(invited.id); }); click("lobNo", () => { if (!invited) return; no[invited.id] = Date.now() + 30000; LB.set({ inv: "-" + invited.id }); invited = null; paintLobby(); });
click("stayBtn", () => show(null)); click("quitBtn", () => { if (B.local) return menu(); battleOut(); backToRoom(); }); click("againRoom", backToRoom); click("resHome", () => { if (B && B.link) B.link.close(); LB.leave(); menu(); });
setInterval(() => { if (!$("pLobby").hidden && LB.me && LB.me.r) paintLobby(); }, 500);
addEventListener("pagehide", () => { if (B && !B.out) battleOut(); if (B && B.link) B.link.close(); LB.leave(); });

/* ---------- 반복: 모니터 주사율과 상관없이 1초에 60번 계산 ---------- */
let last = 0, acc = 0;
function frame(now) {
  requestAnimationFrame(frame); const gap = last ? Math.max(0, now - last) / 1000 : 0, dt = Math.min(.1, gap); last = now;
  if (mode === "play") { const v = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0); if (v) aim = clampAim(g.cur) + v * 330 * dt; }
  if ((mode === "play" || mode === "ending") && !frozen()) { acc += dt; while (acc >= DT) { step(); acc -= DT; if (mode !== "play" && mode !== "ending") break; } }
  if (mode === "ending" && (endQueue -= dt) <= 0) endScreen();
  if (B) battleFrame(dt, gap);
  if (shown !== g.score) { shown += Math.ceil((g.score - shown) * Math.min(1, dt * 12)); if (shown > g.score) shown = g.score; } $("score").textContent = num(shown);
  draw(mode === "play" || mode === "ending" ? acc / DT : 1, mode === "pause" ? 0 : dt);
}
(async () => {
  $("how").textContent = matchMedia("(pointer:coarse)").matches ? "좌우로 밀어 겨누고 손을 떼면 떨어집니다. 수박을 만들 때마다 도구가 하나씩 늘어납니다." : "마우스로 겨누고 눌러 떨어뜨립니다. 키보드는 ← → 이동, Space 떨어뜨리기, S 바꾸기, R 흔들기, G 집게, P 멈춤. 수박을 만들 때마다 도구가 하나씩 늘어납니다.";
  g = newGame(); makeWorld(); optUI(); menuButtons(); ui(); ranks();
  await Promise.all([...TIERS.map((_, i) => load(i, `assets/fruits/fruit_${i}.webp?v=4`)), ...TIERS.map((_, i) => load("f" + i, `assets/fruits/face_${i}.webp?v=4`)), load("crate", "assets/crate.webp")]);
  if (guestOf) { history.replaceState(null, "", location.pathname + location.search); $("lobNick").value = opt.nick; show("pLobby"); lobbyMsg("친구가 배틀에 초대했어요! 닉네임을 적고 들어가세요."); paintLobby(); }
  ready = true; layout(); preview(); portrait($("logo"), TOP, 1); requestAnimationFrame(frame);
})();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
if (location.hash === "#test") window.FP_TEST = { get g() { return g; }, get fruits() { return fruits; }, get mode() { return mode; }, add: addFruit, portrait, step, drop, aim: x => aim = x, finish, ui, TIERS, attack: n => attack(n, 210, 300), get B() { return B; }, makeBot, gen, startLocal, hurt };
})();
