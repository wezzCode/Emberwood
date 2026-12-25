// Procedural sound effects with plain WebAudio — no audio files, no
// network. Everything is guarded: in a headless screenshot run there is
// no user gesture and no AudioContext, so every call is a safe no-op.

export function makeAudio() {
  const api = {
    ctx: null,
    muted: false,
    ensure() {
      // Muted means silent even when the context already exists:
      // returning this.ctx here let every tone/noise play anyway,
      // so pressing M after the first sound never actually muted.
      if (this.muted) return null;
      if (this.ctx) return this.ctx;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      } catch {
        this.ctx = null;
      }
      return this.ctx;
    },
    unlock() {
      const ctx = this.ensure();
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },
    tone(freq, dur, type, vol, slideTo) {
      const ctx = this.ensure();
      if (!ctx) return;
      try {
        const t0 = ctx.currentTime;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type || 'sine';
        o.frequency.setValueAtTime(freq, t0);
        if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
        g.gain.setValueAtTime(vol || 0.12, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        o.connect(g).connect(ctx.destination);
        o.start(t0);
        o.stop(t0 + dur + 0.02);
      } catch { /* audio is cosmetic */ }
    },
    noise(dur, vol, lowpass) {
      const ctx = this.ensure();
      if (!ctx) return;
      try {
        const t0 = ctx.currentTime;
        const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol || 0.1, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        let node = src;
        if (lowpass) {
          const f = ctx.createBiquadFilter();
          f.type = 'lowpass';
          f.frequency.value = lowpass;
          src.connect(f);
          node = f;
        }
        node.connect(g).connect(ctx.destination);
        src.start(t0);
      } catch { /* audio is cosmetic */ }
    },
    chop() { this.noise(0.08, 0.14, 900); this.tone(140, 0.07, 'triangle', 0.08, 70); },
    hit() { this.noise(0.1, 0.16, 1400); this.tone(220, 0.08, 'square', 0.07, 90); },
    pickup() { this.tone(660, 0.09, 'sine', 0.1, 990); },
    eat() { this.tone(440, 0.1, 'sine', 0.1, 520); this.tone(520, 0.12, 'sine', 0.08, 660); },
    hurt() { this.tone(110, 0.25, 'sawtooth', 0.14, 55); this.noise(0.18, 0.12, 500); },
    howl() {
      this.tone(420, 0.9, 'sine', 0.05, 640);
      setTimeout(() => this.tone(560, 0.7, 'sine', 0.04, 380), 120);
    },
    craft() { this.tone(520, 0.07, 'triangle', 0.1); setTimeout(() => this.tone(780, 0.1, 'triangle', 0.1), 70); },
    build() { this.noise(0.14, 0.12, 700); this.tone(180, 0.12, 'triangle', 0.09, 120); },
    // v3 wave cues: a low horn warns the next wave, a rising arpeggio
    // pays out a cleared wave.
    wavehorn() { this.tone(110, 0.5, 'sawtooth', 0.12, 55); this.noise(0.4, 0.08, 400); },
    waveclear() { [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, 0.09, 'triangle', 0.1), i * 90)); },
    // v3 kill cue: a short metallic tick when a wolf goes down.
    kill() { this.tone(880, 0.06, 'square', 0.06, 440); this.noise(0.05, 0.08, 2000); },
    win() {
      [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.35, 'triangle', 0.1), i * 140));
    },
  };
  return api;
}
