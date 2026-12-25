/** All sound is synthesised: struck timber, marble and glass, with a little room around it. */
export type Voice = 'wood' | 'stone' | 'glass';
export type SoundKind = 'move' | 'capture' | 'tray' | 'crown' | 'castle' | 'check' | 'end' | 'illegal';

interface Mode { f: number; g: number; d: number }
const BODY: Record<Voice, { modes: Mode[]; click: [number, number, number]; thump: number }> = {
  wood: { modes: [{ f: 310, g: 0.9, d: 0.075 }, { f: 705, g: 0.55, d: 0.05 }, { f: 1480, g: 0.26, d: 0.028 }, { f: 2350, g: 0.1, d: 0.016 }], click: [1900, 1.1, 0.42], thump: 0.55 },
  stone: { modes: [{ f: 860, g: 0.5, d: 0.05 }, { f: 2140, g: 0.5, d: 0.055 }, { f: 3890, g: 0.3, d: 0.04 }, { f: 5600, g: 0.14, d: 0.026 }], click: [4200, 0.9, 0.5], thump: 0.42 },
  glass: { modes: [{ f: 1568, g: 0.34, d: 0.42 }, { f: 2637, g: 0.22, d: 0.55 }, { f: 4186, g: 0.12, d: 0.34 }, { f: 6270, g: 0.06, d: 0.2 }], click: [6200, 1.4, 0.22], thump: 0.2 },
};

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private out!: GainNode; private wet!: GainNode; private noise!: AudioBuffer;
  voice: Voice = 'wood';
  muted = false;
  volume = 0.7;

  /** Must be called from a gesture the first time. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    try {
      const c = (this.ctx = new AudioContext());
      this.out = c.createGain(); this.wet = c.createGain(); this.wet.gain.value = 0.2;
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
      const n = (this.noise = c.createBuffer(1, c.sampleRate * 0.2, c.sampleRate)), nd = n.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      const len = Math.floor(c.sampleRate * 1.1), ir = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < len; i++) { const k = i / len; lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.4 * k); d[i] = lp * Math.pow(1 - k, 3.2); } }
      const room = c.createConvolver(); room.buffer = ir;
      this.out.connect(comp); this.out.connect(room); room.connect(this.wet); this.wet.connect(comp); comp.connect(c.destination);
    } catch { this.ctx = null; }
  }

  private strike(at: number, gain: number, pitch: number, voice = this.voice) {
    const c = this.ctx!, B = BODY[voice], jitter = 1 + (Math.random() - 0.5) * 0.05;
    for (const m of B.modes) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.setValueAtTime(m.f * pitch * jitter * 1.015, at); o.frequency.exponentialRampToValueAtTime(m.f * pitch * jitter, at + 0.02);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(m.g * gain * 0.36, at + 0.0015); g.gain.exponentialRampToValueAtTime(1e-4, at + m.d * 5);
      o.connect(g).connect(this.out); o.start(at); o.stop(at + m.d * 5 + 0.02);
    }
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = B.click[0] * pitch; f.Q.value = B.click[1];
    g.gain.setValueAtTime(B.click[2] * gain, at); g.gain.exponentialRampToValueAtTime(1e-4, at + 0.03);
    s.connect(f).connect(g).connect(this.out); s.start(at, Math.random() * 0.1, 0.05);
    const t = c.createOscillator(), tg = c.createGain();
    t.frequency.setValueAtTime(150 * pitch, at); t.frequency.exponentialRampToValueAtTime(62, at + 0.07);
    tg.gain.setValueAtTime(B.thump * gain * 0.6, at); tg.gain.exponentialRampToValueAtTime(1e-4, at + 0.11);
    t.connect(tg).connect(this.out); t.start(at); t.stop(at + 0.12);
  }
  private bell(at: number, f: number, gain: number, dur: number) {
    const c = this.ctx!;
    for (const [r, g0, d] of [[1, 1, 1], [2.01, 0.42, 0.7], [3.02, 0.2, 0.45], [4.7, 0.08, 0.25]]) {
      const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f * r;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain * g0 * 0.16, at + 0.006); g.gain.exponentialRampToValueAtTime(1e-4, at + dur * d);
      o.connect(g).connect(this.out); o.start(at); o.stop(at + dur * d + 0.02);
    }
  }

  play(kind: SoundKind, weight = 0.7) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.out.gain.value = this.volume;
    const t = this.ctx.currentTime + 0.002, heavy = 1.12 - weight * 0.24;
    switch (kind) {
      case 'move': this.strike(t, 0.42 + weight * 0.3, heavy); break;
      case 'castle': this.strike(t, 0.75, 0.95); break;
      case 'capture': this.strike(t, 0.85 + weight * 0.25, heavy * 0.9); this.strike(t + 0.045, 0.4, heavy * 1.16); break;
      case 'tray': this.strike(t, 0.18 + weight * 0.12, 0.8, this.voice === 'glass' ? 'glass' : 'wood'); break;
      case 'crown': this.strike(t, 0.8, 1); [784, 988, 1175].forEach((f, i) => this.bell(t + 0.05 + i * 0.075, f, 0.5, 1.1)); break;
      case 'check': this.bell(t, 587, 0.7, 1.0); this.bell(t + 0.09, 880, 0.45, 0.9); break;
      case 'end': [392, 494, 587, 784].forEach((f, i) => this.bell(t + i * 0.13, f, 0.7, 2.2)); break;
      case 'illegal': this.strike(t, 0.2, 0.6, 'wood'); break;
    }
  }
}
