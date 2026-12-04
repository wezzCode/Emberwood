// Seeded random numbers (mulberry32) so the world and every staged
// screenshot are reproducible from a single seed. No Math.random() in
// gameplay code — everything flows through one Rng instance.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  constructor(seed) {
    this.next = mulberry32(seed);
  }
  // Float in [0, 1).
  f() {
    return this.next();
  }
  // Float in [min, max).
  range(min, max) {
    return min + this.next() * (max - min);
  }
  // Integer in [min, max] inclusive.
  int(min, max) {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p) {
    return this.next() < p;
  }
}

// Deterministic 2D hash for per-tile decoration (stable across runs).
export function hash2(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function dist(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.sqrt(dx * dx + dy * dy);
}

// --- Game feel helpers (trauma shake / hit-stop) ---
// Trauma (0..1) replaces a raw shake value: small hits barely move the
// camera, big hits do, because the visible offset scales with trauma^2.
// The offset itself is smooth deterministic 3-sine noise, never
// Math.random(), so a staged frame is reproducible.

// Add trauma with a ceiling so repeated hits stay readable.
export function addTrauma(G, amount, ceiling = 1) {
  G.trauma = Math.min(ceiling, (G.trauma || 0) + amount);
}

// Freeze the world for `frames` fixed steps (rendering continues).
export function setHitstop(G, frames) {
  G.hitstop = Math.max(G.hitstop || 0, frames);
}

// Smooth pseudo-noise in [-1, 1] for the camera shake offset.
export function shakeNoise(t) {
  const x = (Math.sin(t * 12.9) + Math.sin(t * 7.3 + 1.7) + Math.sin(t * 4.1 + 4.2)) / 3;
  const y = (Math.sin(t * 11.1 + 2.3) + Math.sin(t * 6.7 + 0.4) + Math.sin(t * 8.9 + 3.1)) / 3;
  return { x, y };
}
