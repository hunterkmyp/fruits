// 과일팡 소리: 파일 없이 WebAudio 로 연주
(() => {
  const MIDI = n => 440 * 2 ** ((n - 69) / 12);
  const N = s => { // "C4" → MIDI 번호
    const m = /^([A-G])(#|b)?(\d)$/.exec(s);
    return { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + 12 * (+m[3] + 1);
  };
  // 한 칸 = 8분음표, "-" 쉼. 마디마다 [화음(낮은음 먼저), 가락 8칸]
  const SONGS = {
    calm: { bpm: 84, bars: [
      ["C3 E4 G4 B4", "G5 - E5 - D5 E5 - -"], ["A2 E4 G4 C5", "C5 - D5 E5 - - A4 -"],
      ["F2 E4 A4 C5", "A4 - C5 - E5 - D5 C5"], ["G2 F4 B4 D5", "D5 - - B4 - - G4 -"],
      ["E3 D4 G4 B4", "G5 - A5 G5 - E5 - -"], ["A2 E4 G4 C5", "E5 - D5 - C5 - A4 -"],
      ["D3 F4 A4 C5", "F5 - E5 D5 - C5 - A4"], ["G2 F4 B4 D5", "B4 - D5 - G5 - - -"],
      ["F2 E4 A4 C5", "A5 - G5 - E5 - C5 -"], ["E3 D4 G4 B4", "G5 - E5 - B4 - - -"],
      ["D3 F4 A4 C5", "C5 D5 - F5 - E5 D5 -"], ["C3 E4 G4 B4", "E5 - - - C5 - - -"]] },
    upbeat: { bpm: 122, bars: [
      ["C3 E4 G4 C5", "E5 G5 - G5 A5 G5 E5 -"], ["F2 F4 A4 C5", "F5 A5 - A5 C6 A5 F5 -"],
      ["C3 E4 G4 C5", "E5 G5 - E5 C5 - D5 E5"], ["G2 F4 B4 D5", "D5 - B4 D5 G5 - - -"],
      ["A2 E4 A4 C5", "A5 - G5 E5 - C5 E5 -"], ["F2 F4 A4 C5", "F5 - E5 F5 A5 - F5 -"],
      ["D3 F4 A4 C5", "D5 F5 A5 - G5 F5 E5 D5"], ["G2 F4 B4 D5", "G5 - G5 A5 B5 - G5 -"]] }
  };
  class Sound {
    constructor() { this.m = .5; this.s = .8; this.song = "calm"; this.on = false; }
    unlock() {
      if (!this.c) {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        const c = this.c = new AC(), out = c.createDynamicsCompressor(); out.connect(c.destination);
        this.gm = c.createGain(); this.gs = c.createGain(); this.gm.connect(out); this.gs.connect(out);
        const len = c.sampleRate * 1.4, b = c.createBuffer(2, len, c.sampleRate);
        for (let k = 0; k < 2; k++) { const d = b.getChannelData(k); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
        const rv = c.createConvolver(); rv.buffer = b; const w = c.createGain(); w.gain.value = .22; rv.connect(w); w.connect(this.gm); this.rv = rv;
        const nb = this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
        this.vol(this.m, this.s); this.pos = 0; this.next = c.currentTime + .15;
        setInterval(() => this.tick(), 60);
      }
      if (this.c.state !== "running") this.c.resume().catch(() => {}); // 아이폰은 "interrupted" 상태도 있음
    }
    vol(m, s) { this.m = m; this.s = s; if (this.c) { this.gm.gain.setTargetAtTime(m * .55, this.c.currentTime, .03); this.gs.gain.setTargetAtTime(s, this.c.currentTime, .03); } }
    play(on) { if (on && !this.on && this.c) this.next = this.c.currentTime + .1; this.on = on; }
    setSong(k) { if (SONGS[k] && k !== this.song) { this.song = k; this.pos = 0; } }
    tick() {
      if (!this.on || this.m <= 0 || this.c.state !== "running") return;
      if (this.next < this.c.currentTime) this.next = this.c.currentTime + .05;
      while (this.next < this.c.currentTime + .2) {
        const S = SONGS[this.song], q = 30 / S.bpm, bar = S.bars[(this.pos >> 3) % S.bars.length], i = this.pos & 7, t = this.next, up = this.song === "upbeat";
        const ch = bar[0].split(" ").map(N), mel = bar[1].split(" ")[i];
        if (mel !== "-") this.bell(MIDI(N(mel)), t, up ? .32 : .75, up ? .16 : .19);
        if (up) { if (i % 4 === 0) this.bass(MIDI(ch[0]), t, q * 1.6); if (i === 3 || i === 6) this.bass(MIDI(ch[0] + 7), t, q); if (i % 2) for (const n of ch.slice(1)) this.bell(MIDI(n), t, .14, .045); this.hat(t, i % 2 ? .035 : .016); }
        else { if (i === 0) this.bass(MIDI(ch[0]), t, q * 6); this.bell(MIDI(ch[1 + [0, 1, 2, 1, 0, 1, 2, 1][i]]), t, .5, .055); }
        this.pos++; this.next += q * (up ? 1 : (i % 2 ? .94 : 1.06));
      }
    }
    env(g, t, a, v, d) { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + d); }
    osc(type, f, t, d, v, dst, f2, a = .006) { const o = this.c.createOscillator(), g = this.c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d * .7); this.env(g, t, a, v, d); o.connect(g); g.connect(dst); o.start(t); o.stop(t + d + .02); return g; }
    bell(f, t, d, v) { this.osc("sine", f, t, d + .25, v, this.gm).connect(this.rv); this.osc("sine", f * 4, t, d * .25, v * .22, this.gm); this.osc("triangle", f, t, d * .5, v * .3, this.gm); }
    bass(f, t, d) { this.osc("triangle", f, t, d, .24, this.gm, 0, .015); }
    hat(t, v) { this.nz(t, .04, v, 7000, "highpass", this.gm); }
    nz(t, d, v, f, type, dst) { const s = this.c.createBufferSource(), q = this.c.createBiquadFilter(), g = this.c.createGain(); s.buffer = this.noise; q.type = type; q.frequency.value = f; this.env(g, t, .004, v, d); s.connect(q); q.connect(g); g.connect(dst); s.start(t, Math.random() * .5, d + .05); }
    fx(name, a = 0, b = 0) {
      if (!this.c || this.c.state !== "running" || this.s <= 0) return;
      const t = this.c.currentTime, o = this.gs;
      switch (name) {
        case "drop": this.osc("sine", 420, t, .11, .22, o, 210); break;
        case "thud": this.osc("sine", 150 - a * 7, t, .12, Math.min(.3, b), o, 60); break;
        case "merge": { // 과일이 클수록 낮고 묵직한 '뽁', 콤보일수록 높은 화음
          const f = 640 - a * 38; this.osc("sine", f, t, .16, .4, o, f * 1.9); this.nz(t, .07, .12, 1400, "bandpass", o);
          const st = [0, 2, 4, 7, 9][Math.min(4, b)], r = 72 + st; [0, 4, 7].slice(0, 1 + Math.min(2, b)).forEach((k, i) => this.osc("triangle", MIDI(r + k), t + .05 + i * .045, .3, .13, o)); break; }
        case "melon": [72, 76, 79, 84, 88, 91].forEach((n, i) => { this.osc("triangle", MIDI(n), t + i * .08, .5, .22, o); this.osc("sine", MIDI(n - 12), t + i * .08, .4, .14, o); }); this.nz(t, .5, .1, 3000, "highpass", o); break;
        case "tick": this.osc("square", 780, t, .06, .07, o); break;
        case "ui": this.osc("sine", 660, t, .07, .14, o, 880); break;
        case "swap": this.osc("sine", 440, t, .1, .2, o, 660); this.osc("sine", 660, t + .08, .1, .2, o, 440); break;
        case "shake": for (let i = 0; i < 5; i++) { this.nz(t + i * .08, .08, .3, 260, "lowpass", o); this.osc("sine", 120, t + i * .08, .07, .16, o, 70); } break;
        case "pick": this.osc("sine", 300, t, .2, .28, o, 1100); break;
        case "over": [67, 65, 64, 60].forEach((n, i) => this.osc("triangle", MIDI(n), t + i * .2, .45, .2, o)); break;
      }
    }
  }
  window.FP_SOUND = new Sound();
})();
