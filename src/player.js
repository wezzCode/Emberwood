// The survivor: movement, gathering, attacking, eating and stats.
// Player holds the inventory; gathering/attack targeting lives here too.

import {
  PLAYER_SPEED, PLAYER_RADIUS, GATHER_RANGE, ATTACK_RANGE,
  HITS_TREE_HAND, HITS_TREE_AXE, HITS_ROCK_HAND, HITS_ROCK_AXE,
  HITS_BUSH, HITS_HERB, YIELD_WOOD, YIELD_STONE, YIELD_BERRIES,
  YIELD_FIBER, YIELD_HERB, YIELD_MEAT, SCORE,
  HUNGER_DRAIN, WARMTH_NIGHT_DRAIN, WARMTH_NIGHT_DRAIN_TORCH,
  WARMTH_FIRE_REGEN, WARMTH_DAY_REGEN, HP_DRAIN_STARVING,
  HP_DRAIN_FREEZING, HP_REGEN,
  CAMPFIRE_WARM_RADIUS,
} from './config.js';
import { clamp, dist, addTrauma, setHitstop } from './random.js';
import { skyState, inPond } from './world.js';
import { addScore, scoreKill } from './score.js';

export function makePlayer(world) {
  return {
    x: world.startX,
    y: world.startY,
    r: PLAYER_RADIUS,
    vx: 0, vy: 0,
    face: 1, // 1 right, -1 left
    moving: false,
    walkPhase: 0,
    hp: 100, hunger: 100, warmth: 100,
    wood: 0, stone: 0, fiber: 0, berry: 0, herb: 0, meat: 0, cooked: 0, bandage: 0,
    axe: false, spear: false, torch: false, torchOn: false,
    gatherTarget: null, gatherKind: null, gatherProg: 0,
    attackCd: 0, hurtCd: 0, eatCd: 0,
    swing: 0, // swing animation timer (0..1)
  };
}

export function attackDamage(p) {
  if (p.spear) return 14;
  if (p.axe) return 8;
  return 4;
}

// Colliders the player bumps into: trees, rocks, walls, campfires, pond edge.
export function collideCircle(G, e) {
  const push = (cx, cy, cr) => {
    const dx = e.x - cx;
    const dy = e.y - cy;
    const d = Math.sqrt(dx * dx + dy * dy);
    const min = cr + e.r;
    if (d > 0.001 && d < min) {
      e.x = cx + (dx / d) * min;
      e.y = cy + (dy / d) * min;
    }
  };
  // Felled trees and broken rocks (hp < 0) are not drawn any more,
  // so they must not keep blocking movement as invisible obstacles.
  for (const t of G.world.trees) if (t.hp >= 0) push(t.x, t.y, t.r * 0.8);
  for (const r of G.world.rocks) if (r.hp >= 0) push(r.x, r.y, r.r * 0.85);
  for (const b of G.buildings) {
    if (b.kind === 'wall') push(b.x, b.y, b.r);
    else if (b.kind === 'campfire') push(b.x, b.y, b.r * 0.7);
  }
  e.x = clamp(e.x, 40, G.world.W - 40);
  e.y = clamp(e.y, 40, G.world.H - 40);
  if (inPond(G.world, e.x, e.y)) {
    // Slide out of the pond along the shortest exit.
    const dx = e.x - G.world.pond.x;
    const dy = e.y - G.world.pond.y;
    const a = Math.atan2(dy, dx);
    e.x = G.world.pond.x + Math.cos(a) * (G.world.pond.rx + e.r + 2);
    e.y = G.world.pond.y + Math.sin(a) * (G.world.pond.ry + e.r + 2);
  }
}

// Nearest gatherable node within range, preferring the one the mouse
// points at (aim assist: nodes near the mouse ray count double-close).
export function pickGatherTarget(G, mx, my) {
  const p = G.player;
  let best = null;
  let bestScore = Infinity;
  const consider = (node, kind) => {
    if (node.hp <= 0 && node.maxHp > 0) return; // spent, regrowing
    if (kind === 'bush' && node.berries <= 0) return;
    if (kind === 'herb' && node.hp < 0) return;
    const d = dist(p.x, p.y, node.x, node.y);
    if (d > GATHER_RANGE + node.r) return;
    const aim = dist(mx, my, node.x, node.y);
    const score = d + aim * 0.55;
    if (score < bestScore) {
      bestScore = score;
      best = { node, kind };
    }
  };
  for (const t of G.world.trees) consider(t, 'tree');
  for (const r of G.world.rocks) consider(r, 'rock');
  for (const b of G.world.bushes) consider(b, 'bush');
  for (const h of G.world.herbs) consider(h, 'herb');
  return best;
}

function hitsNeeded(p, kind) {
  if (kind === 'tree') return p.axe ? HITS_TREE_AXE : HITS_TREE_HAND;
  if (kind === 'rock') return p.axe ? HITS_ROCK_AXE : HITS_ROCK_HAND;
  if (kind === 'bush') return HITS_BUSH;
  return HITS_HERB;
}

function harvest(G, kind, node) {
  const p = G.player;
  if (kind === 'tree') {
    p.wood += YIELD_WOOD;
    addScore(G, YIELD_WOOD * SCORE.gatherWood, 'gather', node.x, node.y);
    G.floaters.push({ x: node.x, y: node.y - 30, text: `+${YIELD_WOOD} 木头`, life: 1.2, color: '#ffd23e' });
    node.hp = -1; // felled; stays down (stump)
    node.maxHp = 1; // marks it spent so it is never targeted again
    G.stats.gathered += YIELD_WOOD;
    G.particles.push(...burst(node.x, node.y, '#3a7d3a', 10));
  } else if (kind === 'rock') {
    p.stone += YIELD_STONE;
    addScore(G, YIELD_STONE * SCORE.gatherStone, 'gather', node.x, node.y);
    G.floaters.push({ x: node.x, y: node.y - 26, text: `+${YIELD_STONE} 石头`, life: 1.2, color: '#e8eef2' });
    node.hp = -1;
    node.maxHp = 1; // marks it spent so it is never targeted again
    G.stats.gathered += YIELD_STONE;
    G.particles.push(...burst(node.x, node.y, '#8d8d94', 10));
  } else if (kind === 'bush') {
    p.berry += YIELD_BERRIES;
    p.fiber += YIELD_FIBER;
    addScore(G, YIELD_BERRIES * SCORE.gatherBerry + YIELD_FIBER * SCORE.gatherFiber, 'gather', node.x, node.y);
    G.floaters.push({ x: node.x, y: node.y - 26, text: `+${YIELD_BERRIES} 浆果  +${YIELD_FIBER} 纤维`, life: 1.4, color: '#ff9db4' });
    node.berries = 0;
    node.regrow = 40;
    // Clear the chop bar like the other nodes: without this the bush
    // keeps hp=0.01/maxHp=need, and the empty progress bar is still
    // drawn over it after the berries regrow.
    node.hp = 0;
    node.maxHp = 0;
    G.stats.gathered += YIELD_BERRIES + YIELD_FIBER;
    G.particles.push(...burst(node.x, node.y, '#c94f6d', 8));
  } else if (kind === 'herb') {
    p.herb += YIELD_HERB;
    addScore(G, YIELD_HERB * SCORE.gatherHerb, 'gather', node.x, node.y);
    G.floaters.push({ x: node.x, y: node.y - 22, text: `+${YIELD_HERB} 草药`, life: 1.2, color: '#a8e08a' });
    node.hp = -1;
    node.regrow = 60;
    G.stats.gathered += YIELD_HERB;
    G.particles.push(...burst(node.x, node.y, '#7fb069', 6));
  }
}

// Clear the chop progress bar from the node being gathered. Called when
// gathering is abandoned or the target switches: otherwise the bar stays
// on the tree/rock forever, since nothing else resets node hp/maxHp
// (render draws the bar whenever hp > 0 && maxHp > 0).
// Exported: a wolf bite can also kill mid-gather (enemies.js), and that
// death path must clear the bar the same way.
export function clearGatherBar(p) {
  if (p.gatherTarget) {
    p.gatherTarget.hp = 0;
    p.gatherTarget.maxHp = 0;
  }
}

export function burst(x, y, color, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 30 + Math.random() * 70;
    out.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30,
      life: 0.5 + Math.random() * 0.4, maxLife: 0.9,
      size: 2 + Math.random() * 3, color, grav: 220,
    });
  }
  return out;
}

// One fixed step of player logic. `act` is true while the action key /
// mouse button is held.
export function updatePlayer(G, dt, act, mx, my) {
  const p = G.player;
  const k = G.input.keys;

  let dx = 0;
  let dy = 0;
  if (k.has('KeyW') || k.has('ArrowUp')) dy -= 1;
  if (k.has('KeyS') || k.has('ArrowDown')) dy += 1;
  if (k.has('KeyA') || k.has('ArrowLeft')) dx -= 1;
  if (k.has('KeyD') || k.has('ArrowRight')) dx += 1;
  const len = Math.hypot(dx, dy);
  p.moving = len > 0;
  if (p.moving) {
    dx /= len;
    dy /= len;
    p.x += dx * PLAYER_SPEED * dt;
    p.y += dy * PLAYER_SPEED * dt;
    p.walkPhase += dt * 11;
    if (Math.abs(mx - p.x) > 4) p.face = mx >= p.x ? 1 : -1;
  }
  collideCircle(G, p);

  // Timers.
  p.attackCd = Math.max(0, p.attackCd - dt);
  p.hurtCd = Math.max(0, p.hurtCd - dt);
  p.eatCd = Math.max(0, p.eatCd - dt);
  p.swing = Math.max(0, p.swing - dt * 3.2);

  // Regrow bushes and herbs.
  for (const b of G.world.bushes) {
    if (b.berries <= 0) {
      b.regrow -= dt;
      if (b.regrow <= 0) { b.berries = 3; b.regrow = 0; }
    }
  }
  for (const h of G.world.herbs) {
    if (h.hp < 0) {
      h.regrow -= dt;
      if (h.regrow <= 0) { h.hp = 0; h.maxHp = 0; h.regrow = 0; }
    }
  }

  // Survival drains.
  const sky = skyState(G.time);
  const nearFire = nearestFire(G, p.x, p.y, CAMPFIRE_WARM_RADIUS);
  p.hunger = Math.max(0, p.hunger - HUNGER_DRAIN * dt);
  if (sky.phase === 'night' || sky.phase === 'dusk') {
    if (nearFire) p.warmth = Math.min(100, p.warmth + WARMTH_FIRE_REGEN * dt);
    else {
      const drain = p.torchOn ? WARMTH_NIGHT_DRAIN_TORCH : WARMTH_NIGHT_DRAIN;
      p.warmth = Math.max(0, p.warmth - drain * dt);
    }
  } else {
    p.warmth = Math.min(100, p.warmth + WARMTH_DAY_REGEN * dt);
  }
  if (p.hunger <= 0) p.hp -= HP_DRAIN_STARVING * dt;
  if (p.warmth <= 0) p.hp -= HP_DRAIN_FREEZING * dt;
  if (p.hunger > 55 && p.warmth > 55 && p.hp > 0 && p.hp < 100) {
    p.hp = Math.min(100, p.hp + HP_REGEN * dt);
  }
  if (p.hp <= 0) {
    p.hp = 0;
    // Dying mid-gather would leave the chop bar frozen on the node
    // behind the game-over screen, same as abandoning a gather.
    clearGatherBar(p);
    p.gatherTarget = null;
    p.gatherProg = 0;
    G.state = 'over';
    return;
  }

  // Pick up dropped items by walking over them.
  for (let i = G.items.length - 1; i >= 0; i--) {
    const it = G.items[i];
    if (dist(p.x, p.y, it.x, it.y) < p.r + 14) {
      if (it.kind === 'meat') {
        p.meat += it.amount;
        G.floaters.push({ x: p.x, y: p.y - 30, text: `+${it.amount} 生肉`, life: 1.1, color: '#ff9d8a' });
        G.audio.pickup();
      }
      G.items.splice(i, 1);
    }
  }

  if (!act) {
    clearGatherBar(p);
    p.gatherTarget = null;
    p.gatherProg = 0;
    return;
  }

  // Attack wolves first if one is in range toward the mouse.
  const wolf = nearestWolf(G, mx, my);
  if (wolf && p.attackCd <= 0) {
    p.attackCd = 0.42;
    p.swing = 1;
    const dmg = attackDamage(p);
    wolf.hp -= dmg;
    wolf.flash = 0.2;
    G.audio.hit();
    G.floaters.push({ x: wolf.x, y: wolf.y - 24, text: `-${dmg}`, life: 0.8, color: '#ffd23e' });
    G.particles.push(...burst(wolf.x, wolf.y, '#ff6b5e', 6));
    // Knockback velocity (alpha wolves are heavy: 40% of it).
    const a = Math.atan2(wolf.y - p.y, wolf.x - p.x);
    const kb = wolf.alpha ? 64 : 160;
    wolf.kx = (wolf.kx || 0) + Math.cos(a) * kb;
    wolf.ky = (wolf.ky || 0) + Math.sin(a) * kb;
    if (wolf.hp <= 0) killWolf(G, wolf);
    return;
  }

  // Otherwise gather.
  const target = pickGatherTarget(G, mx, my);
  // Mid-fight: a wolf in range with the swing still cooling down means
  // the player is fighting, not gathering — holding the button must not
  // start chopping a nearby tree. Only when the mouse is aimed at the
  // wolf, though: a wolf off to the side while the player aims at a
  // tree must not block gathering.
  if (wolf && (!target || dist(mx, my, wolf.x, wolf.y) <= dist(mx, my, target.node.x, target.node.y))) {
    clearGatherBar(p);
    p.gatherTarget = null;
    p.gatherProg = 0;
    return;
  }
  if (!target) {
    clearGatherBar(p);
    p.gatherTarget = null;
    p.gatherProg = 0;
    return;
  }
  if (p.gatherTarget !== target.node || p.gatherKind !== target.kind) {
    clearGatherBar(p);
    p.gatherTarget = target.node;
    p.gatherKind = target.kind;
    p.gatherProg = 0;
  }
  const need = hitsNeeded(p, target.kind);
  p.gatherProg += dt / (need * 0.34);
  // Show the chop progress on the node's own health bar.
  target.node.maxHp = need;
  target.node.hp = Math.max(0.01, need * (1 - p.gatherProg));
  p.swing = 1;
  if (p.gatherProg >= 1) {
    const node = p.gatherTarget;
    const kind = p.gatherKind;
    p.gatherTarget = null;
    p.gatherProg = 0;
    G.audio.chop();
    harvest(G, kind, node);
  } else if (Math.random() < dt * 6) {
    G.audio.chop();
    // Wood/stone chips fly on every chop tick (v3 feel).
    const chipColor = { tree: '#3a7d3a', rock: '#8d8d94', bush: '#c94f6d', herb: '#7fb069' }[target.kind] || '#8d8d94';
    G.particles.push(...burst(target.node.x, target.node.y, chipColor, 2));
  }
}

export function nearestFire(G, x, y, maxDist) {
  for (const b of G.buildings) {
    if (b.kind === 'campfire' && b.lit && dist(x, y, b.x, b.y) < maxDist) return b;
  }
  return null;
}

export function nearestWolf(G, mx, my) {
  let best = null;
  let bestScore = Infinity;
  for (const w of G.wolves) {
    const d = dist(G.player.x, G.player.y, w.x, w.y);
    if (d > ATTACK_RANGE + w.r) continue;
    const aim = dist(mx, my, w.x, w.y);
    const score = d + aim * 0.6;
    if (score < bestScore) {
      bestScore = score;
      best = w;
    }
  }
  return best;
}

function killWolf(G, wolf) {
  const i = G.wolves.indexOf(wolf);
  if (i >= 0) G.wolves.splice(i, 1);
  G.stats.wolvesSlain += 1;
  if (G.wave && wolf.wave === G.wave.index) G.wave.alive = Math.max(0, G.wave.alive - 1);
  scoreKill(G, wolf);
  G.items.push({ x: wolf.x, y: wolf.y, kind: 'meat', amount: YIELD_MEAT });
  G.particles.push(...burst(wolf.x, wolf.y, wolf.alpha ? '#ffd23e' : '#7d838e', wolf.alpha ? 24 : 14));
  if (!wolf.alpha) G.particles.push(...burst(wolf.x, wolf.y, '#ff6b5e', 4));
  addTrauma(G, wolf.alpha ? 0.6 : 0.25);
  setHitstop(G, wolf.alpha ? 5 : 2);
  G.floaters.push({ x: wolf.x, y: wolf.y - 30, text: wolf.alpha ? '头狼倒下了！' : '狼倒下了', life: 1.4, color: '#ffd23e' });
  G.audio.kill();
  G.audio.howl();
  G.toast(wolf.alpha ? '头狼被击败了！掉落了生肉。' : '狼被击败了，掉落了生肉。');
}

export function eatItem(G, kind) {
  const p = G.player;
  if (p.eatCd > 0) return false;
  if (kind === 'berry' && p.berry > 0) {
    if (p.hunger >= 100) return false; // full: don't waste the berry
    p.berry -= 1;
    p.hunger = Math.min(100, p.hunger + 16);
    p.eatCd = 0.5;
    G.audio.eat();
    G.floaters.push({ x: p.x, y: p.y - 30, text: '浆果 +16 饱食', life: 1, color: '#ff9db4' });
    return true;
  }
  if (kind === 'cooked' && p.cooked > 0) {
    // Still worth eating at full hunger for the +10 hp; only refuse
    // when both bars are full and it would do nothing at all.
    if (p.hunger >= 100 && p.hp >= 100) return false;
    p.cooked -= 1;
    p.hunger = Math.min(100, p.hunger + 38);
    p.hp = Math.min(100, p.hp + 10);
    p.eatCd = 0.5;
    G.audio.eat();
    G.floaters.push({ x: p.x, y: p.y - 30, text: '烤肉 +38 饱食 +10 血', life: 1, color: '#ffb36b' });
    return true;
  }
  if (kind === 'bandage' && p.bandage > 0) {
    if (p.hp >= 100) return false;
    p.bandage -= 1;
    p.hp = Math.min(100, p.hp + 30);
    p.eatCd = 0.5;
    G.audio.eat();
    G.floaters.push({ x: p.x, y: p.y - 30, text: '绷带 +30 血', life: 1, color: '#a8e08a' });
    return true;
  }
  return false;
}
