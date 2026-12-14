// A small upbeat soundtrack made live in the browser with the Web Audio API.
// No audio files, so nothing to license: every note is synthesized here.
// It starts only after a tap (browsers block autoplay) and can be muted.

const BPM = 116;
const STEP = 60 / BPM / 4; // 16th note
// I–V–vi–IV in C major, a bright, happy loop.
const CHORDS = [
  [48, 52, 55, 60], // C
  [43, 47, 50, 55], // G
  [45, 48, 52, 57], // Am
  [41, 45, 48, 53], // F
];
const MELODY = [
  [72, 0, 76, 0, 79, 0, 76, 74, 72, 0, 74, 76, 0, 0, 79, 0],
  [74, 0, 79, 0, 83, 0, 79, 77, 74, 0, 76, 79, 0, 0, 74, 0],
  [76, 0, 72, 0, 76, 0, 81, 79, 76, 0, 74, 72, 0, 0, 76, 0],
  [77, 0, 81, 0, 84, 0, 81, 79, 77, 0, 76, 74, 0, 72, 0, 0],
];
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

class Soundtrack {
  constructor() {
    this.ctx = null;
    this.on = false;
    this.muted = localStorage.getItem('hu-muted') === '1';
    this.step = 0;
    this.next = 0;
    this.timer = null;
    this.energy = 1; // 0 calm, 1 normal, 2 hype
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    // short reverb-ish echo for the melody
    this.echo = ctx.createDelay();
    this.echo.delayTime.value = STEP * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.echo.connect(fb).connect(this.echo);
    this.echo.connect(wet).connect(this.master);
    // noise buffer for hats and claps
    const len = ctx.sampleRate * 0.5;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  start() {
    this.init();
    if (!this.ctx) return;
    this.ctx.resume();
    if (this.on) return;
    this.on = true;
    this.step = 0;
    this.next = this.ctx.currentTime + 0.08;
    this.fade(this.muted ? 0 : 0.55, 0.8);
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stop() {
    if (!this.on) return;
    this.on = false;
    this.fade(0, 0.6);
    setTimeout(() => !this.on && clearInterval(this.timer), 700);
  }

  setMuted(m) {
    this.muted = m;
    localStorage.setItem('hu-muted', m ? '1' : '0');
    if (this.on) this.fade(m ? 0 : 0.55, 0.25);
  }

  fade(to, t) {
    const g = this.master.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(to, now + t);
  }

  // a sparkle for big moments (wins, the reveal)
  sparkle() {
    if (!this.on || this.muted) return;
    const t = this.ctx.currentTime;
    [84, 88, 91, 96].forEach((m, i) => this.pluck(hz(m), t + i * 0.06, 0.25, 0.09, 'triangle', true));
  }

  // a soft whoosh between slides
  whoosh() {
    if (!this.on || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(3200, t + 0.28);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 0.35);
  }

  schedule() {
    while (this.next < this.ctx.currentTime + 0.12) {
      this.play(this.step, this.next);
      this.next += STEP;
      this.step = (this.step + 1) % 64;
    }
  }

  play(s, t) {
    const bar = Math.floor(s / 16), b = s % 16;
    const chord = CHORDS[bar];
    const e = this.energy;
    // drums
    if (b % 4 === 0) this.kick(t);
    if (e > 0 && (b === 4 || b === 12)) this.clap(t);
    if (e > 0 && b % 2 === 1) this.hat(t, b % 4 === 3 ? 0.06 : 0.035);
    // bass: root on off-beats for bounce
    if ([0, 3, 6, 8, 11, 14].includes(b)) this.pluck(hz(chord[0] - 12), t, STEP * 1.6, 0.22, 'sawtooth', false, 420);
    // chord stabs
    if (e > 0 && (b === 2 || b === 10)) chord.slice(1).forEach((m) => this.pluck(hz(m + 12), t, STEP * 1.2, 0.045, 'square', false, 2200));
    // pad underneath
    if (b === 0) chord.forEach((m) => this.pad(hz(m + 12), t, STEP * 16));
    // melody
    const n = MELODY[bar][b];
    if (n && e > 0) this.pluck(hz(n), t, STEP * 1.8, 0.08, 'triangle', true);
  }

  kick(t) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(0.55, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.26);
  }

  hat(t, v) {
    const ctx = this.ctx, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    f.type = 'highpass';
    f.frequency.value = 7000;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.3);
    src.stop(t + 0.06);
  }

  clap(t) {
    const ctx = this.ctx, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    f.type = 'bandpass';
    f.frequency.value = 1500;
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.3);
    src.stop(t + 0.18);
  }

  pluck(freq, t, dur, vol, type, echo = false, cutoff = 4000) {
    const ctx = this.ctx, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(200, cutoff / 4), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.master);
    if (echo) g.connect(this.echo);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  pad(freq, t, dur) {
    const ctx = this.ctx, g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1200;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.02, t + 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    [-6, 6].forEach((det) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.detune.value = det;
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.05);
    });
    f.connect(g).connect(this.master);
  }
}

export const soundtrack = new Soundtrack();
