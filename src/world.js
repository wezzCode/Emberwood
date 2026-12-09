// World generation and the day/night cycle.
// skyState(t) is a pure function of the time of day: rendering only reads
// what it returns, it never mutates anything.

import {
  WORLD_W, WORLD_H, DUSK_START, NIGHT_START, DAWN_START,
} from './config.js';
import { Rng, hash2, clamp, lerp, smoothstep } from './random.js';

export function makeWorld(seed) {
  const rng = new Rng(seed);
  const world = {
    seed,
    W: WORLD_W,
    H: WORLD_H,
    trees: [],
    rocks: [],
    bushes: [],
    herbs: [],
    flowers: [],
    dirt: [],
    pond: { x: 1980, y: 480, rx: 210, ry: 130 },
    startX: WORLD_W / 2,
    startY: WORLD_H / 2 + 220,
  };

  // Dirt clearings (visual variety, no gameplay effect).
  for (let i = 0; i < 26; i++) {
    world.dirt.push({
      x: rng.range(120, WORLD_W - 120),
      y: rng.range(120, WORLD_H - 120),
      r: rng.range(40, 110),
    });
  }

  const farFrom = (x, y, min) => {
    const dx = x - world.startX;
    const dy = y - world.startY;
    if (dx * dx + dy * dy < min * min) return false;
    const px = x - world.pond.x;
    const py = y - world.pond.y;
    const pondD = (px * px) / (world.pond.rx * world.pond.rx)
      + (py * py) / (world.pond.ry * world.pond.ry);
    return pondD > 1.25;
  };

  // Pine + oak trees, kept out of the spawn clearing and the pond.
  for (let i = 0; i < 150; i++) {
    const x = rng.range(80, WORLD_W - 80);
    const y = rng.range(80, WORLD_H - 80);
    if (!farFrom(x, y, 190)) continue;
    world.trees.push({
      x, y, r: 20,
      kind: rng.chance(0.72) ? 'pine' : 'oak',
      size: rng.range(0.85, 1.3),
      hp: 0, maxHp: 0, // set on first hit (depends on tool)
      phase: rng.range(0, Math.PI * 2),
      sway: rng.range(0.4, 1.0),
    });
  }
  // Rocks.
  for (let i = 0; i < 46; i++) {
    const x = rng.range(80, WORLD_W - 80);
    const y = rng.range(80, WORLD_H - 80);
    if (!farFrom(x, y, 170)) continue;
    world.rocks.push({
      x, y, r: rng.range(15, 24),
      hp: 0, maxHp: 0,
      size: rng.range(0.85, 1.25),
      phase: rng.range(0, Math.PI * 2),
    });
  }
  // Berry bushes.
  for (let i = 0; i < 34; i++) {
    const x = rng.range(80, WORLD_W - 80);
    const y = rng.range(80, WORLD_H - 80);
    if (!farFrom(x, y, 150)) continue;
    world.bushes.push({
      x, y, r: 17,
      hp: 0, maxHp: 0,
      berries: 3, regrow: 0,
      phase: rng.range(0, Math.PI * 2),
    });
  }
  // Herbs.
  for (let i = 0; i < 26; i++) {
    const x = rng.range(80, WORLD_W - 80);
    const y = rng.range(80, WORLD_H - 80);
    if (!farFrom(x, y, 140)) continue;
    world.herbs.push({ x, y, r: 11, hp: 0, maxHp: 0, regrow: 0 });
  }
  // Hand-place one tree, one rock, one bush near spawn: the first 30
  // seconds should teach gathering, not searching. Random nodes are
  // kept clear of them so nothing overlaps.
  const hand = [
    { x: world.startX + 90, y: world.startY - 50, r: 20 },
    { x: world.startX - 100, y: world.startY + 30, r: 19 },
    { x: world.startX + 50, y: world.startY + 110, r: 17 },
  ];
  const farFromHand = (n) => hand.every((h) => {
    const dx = n.x - h.x;
    const dy = n.y - h.y;
    const min = h.r + (n.r || 20) + 6;
    return dx * dx + dy * dy > min * min;
  });
  world.trees = world.trees.filter(farFromHand);
  world.rocks = world.rocks.filter(farFromHand);
  world.bushes = world.bushes.filter(farFromHand);
  world.trees.push({
    x: hand[0].x, y: hand[0].y, r: 20,
    kind: 'oak', size: 1.1, hp: 0, maxHp: 0, phase: 0, sway: 0.7,
  });
  world.rocks.push({
    x: hand[1].x, y: hand[1].y, r: 19, hp: 0, maxHp: 0, size: 1, phase: 0,
  });
  world.bushes.push({
    x: hand[2].x, y: hand[2].y, r: 17,
    hp: 0, maxHp: 0, berries: 3, regrow: 0, phase: 0,
  });
  // Decorative wildflowers.
  for (let i = 0; i < 90; i++) {
    const x = rng.range(60, WORLD_W - 60);
    const y = rng.range(60, WORLD_H - 60);
    if (!farFrom(x, y, 120)) continue;
    world.flowers.push({
      x, y, c: rng.pick(['#e8e06a', '#d97b9a', '#e8eef2', '#e8a13c']),
    });
  }
  return world;
}

// Time of day: t in [0, 1). 0 = dawn (06:00), 0.66 = dusk, 0.78 = night.
export function skyState(t) {
  const dusk = smoothstep(DUSK_START, NIGHT_START, t);
  const dawn = smoothstep(DAWN_START, 1.0, t);
  const darkness = clamp(0.82 * dusk - 0.82 * dawn, 0, 0.82);
  let phase = 'day';
  if (t >= DAWN_START) phase = 'dawn';
  else if (t >= NIGHT_START) phase = 'night';
  else if (t >= DUSK_START) phase = 'dusk';
  return {
    phase,
    darkness,
    // Sun/moon position along its arc, 0 (horizon east) -> 1 (horizon west).
    // At dawn the sun is just rising in the east, so it sits at 0 —
    // the day formula (t / NIGHT_START) would put it past 1 instead.
    sunArc: phase === 'night' ? (t - NIGHT_START) / (DAWN_START - NIGHT_START)
                                                     : phase === 'dawn' ? 0 : t / NIGHT_START,
    // Warm tint strength at dusk / dawn.
    warm: phase === 'dusk' ? 1 - dusk : phase === 'dawn' ? dawn * 0.7 : 0,
  };
}

// Clock label for the HUD: t=0 is 06:00, t=1 is next 06:00.
export function clockLabel(t) {
  const minutes = Math.floor(t * 24 * 60) + 6 * 60;
  const hh = Math.floor(minutes / 60) % 24;
  const mm = minutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function inPond(world, x, y) {
  const dx = (x - world.pond.x) / world.pond.rx;
  const dy = (y - world.pond.y) / world.pond.ry;
  return dx * dx + dy * dy < 1;
}

// Deterministic per-tile grass shade (0, 1 or 2).
export function tileShade(seed, tx, ty) {
  const h = hash2(tx, ty, seed);
  return h < 0.45 ? 0 : h < 0.85 ? 1 : 2;
}
