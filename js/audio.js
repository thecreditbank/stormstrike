// ============ SYNTHESIZED AUDIO (no external assets) ============
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.noiseBuf = null;
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.42;
    this.master.connect(this.ctx.destination);
    // reusable noise buffer
    const len = this.ctx.sampleRate * 0.6;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
  }
  get t() { return this.ctx.currentTime; }
  noise(dur, vol, filterFreq, filterType = 'lowpass', decay = true) {
    if (!this.ctx || this.muted) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    const now = this.t;
    g.gain.setValueAtTime(vol, now);
    if (decay) g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(now); src.stop(now + dur + 0.02);
  }
  tone(freq, dur, vol, type = 'sine', endFreq = null) {
    if (!this.ctx || this.muted) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const now = this.t;
    o.type = type;
    o.frequency.setValueAtTime(freq, now);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    o.connect(g); g.connect(this.master);
    o.start(now); o.stop(now + dur + 0.02);
  }
  play(name, volumeScale = 1) {
    if (!this.ctx || this.muted) return;
    const v = volumeScale;
    switch (name) {
      case 'rifle':
        this.noise(0.10, 0.45 * v, 1800, 'lowpass');
        this.tone(190, 0.09, 0.24 * v, 'triangle', 65);
        break;
      case 'smg':
        this.noise(0.065, 0.30 * v, 2400, 'lowpass');
        this.tone(240, 0.06, 0.14 * v, 'triangle', 90);
        break;
      case 'shotgun':
        this.noise(0.24, 0.75 * v, 1200, 'lowpass');
        this.tone(120, 0.20, 0.38 * v, 'sawtooth', 42);
        break;
      case 'sniper':
        this.noise(0.34, 0.85 * v, 2400, 'lowpass');
        this.tone(150, 0.30, 0.42 * v, 'sawtooth', 36);
        this.tone(900, 0.12, 0.10 * v, 'sine', 200);
        break;
      case 'pistol':
        this.noise(0.09, 0.34 * v, 2000, 'lowpass');
        this.tone(260, 0.08, 0.18 * v, 'triangle', 80);
        break;
      case 'hit':
        this.tone(1400, 0.045, 0.16 * v, 'sine', 900);
        break;
      case 'hitmarker':
        this.tone(1900, 0.055, 0.20 * v, 'square', 1300);
        break;
      case 'hurt':
        this.noise(0.14, 0.32 * v, 600, 'lowpass');
        this.tone(110, 0.14, 0.2 * v, 'sawtooth', 55);
        break;
      case 'elim':
        this.tone(520, 0.14, 0.22 * v, 'triangle', 780);
        setTimeout(() => this.tone(780, 0.22, 0.20 * v, 'triangle', 1040), 90);
        break;
      case 'pickup':
        this.tone(660, 0.09, 0.16 * v, 'sine', 880);
        break;
      case 'shield':
        this.tone(420, 0.16, 0.20 * v, 'sine', 940);
        this.noise(0.16, 0.14 * v, 3200, 'highpass');
        break;
      case 'heal':
        this.tone(500, 0.22, 0.18 * v, 'sine', 760);
        break;
      case 'reload':
        this.tone(340, 0.05, 0.12 * v, 'square', 220);
        setTimeout(() => this.tone(480, 0.06, 0.13 * v, 'square', 300), 140);
        break;
      case 'empty':
        this.tone(220, 0.035, 0.10 * v, 'square', 140);
        break;
      case 'storm':
        this.noise(0.5, 0.08 * v, 340, 'bandpass', false);
        break;
      case 'victory':
        [523, 659, 784, 1047].forEach((f, i) =>
          setTimeout(() => this.tone(f, 0.45, 0.22 * v, 'triangle'), i * 130));
        break;
      case 'defeat':
        [392, 330, 262].forEach((f, i) =>
          setTimeout(() => this.tone(f, 0.5, 0.2 * v, 'sine'), i * 180));
        break;
      case 'countdown':
        this.tone(880, 0.12, 0.16 * v, 'sine');
        break;
    }
  }
}
export const sound = new SoundEngine();
