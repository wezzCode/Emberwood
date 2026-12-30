// Buildings: campfire (warmth + light + cooking), wooden wall (blocks
// wolves and the player), spike trap (hurts wolves that step on it).
// One data table drives the build menu; placement validates cost and space.

import { CAMPFIRE_FUEL_MAX, SCORE } from './config.js';
import { dist } from './random.js';
import { addScore } from './score.js';

export const BUILDINGS = [
  {
    id: 'campfire', name: '营火', icon: '🔥',
    cost: { wood: 5, stone: 3 },
    desc: '光与暖：夜里站它旁边不掉体温，还能烤肉',
    r: 26,
  },
  {
    id: 'wall', name: '木墙', icon: '🪵',
    cost: { wood: 3 },
    desc: '挡住狼和你的去路，围出安全区',
    r: 24,
  },
  {
    id: 'spikes', name: '尖刺陷阱', icon: '⚠️',
    cost: { wood: 2, stone: 1 },
    desc: '踩上的狼掉血，摆在墙外最好',
    r: 24,
  },
];

const COST_LABEL = { wood: '木头', stone: '石头', fiber: '纤维' };

export function buildCostText(b) {
  return Object.entries(b.cost)
    .map(([k, v]) => `${v} ${COST_LABEL[k]}`)
    .join(' + ');
}

export function canAfford(G, def) {
  const p = G.player;
  return Object.entries(def.cost).every(([k, v]) => p[k] >= v);
}

// Is (x, y) a legal spot for this building? Not on trees, rocks, bushes,
// herbs, pond, other buildings, or the player.
export function placementOk(G, def, x, y) {
  if (x < 60 || y < 60 || x > G.world.W - 60 || y > G.world.H - 60) return false;
  const { pond } = G.world;
  const pdx = (x - pond.x) / pond.rx;
  const pdy = (y - pond.y) / pond.ry;
  if (pdx * pdx + pdy * pdy < 1.2) return false;
  // Felled trees and broken rocks (hp < 0) are gone for good and not
  // drawn, so their spot is buildable — clearing land for a base is
  // the point of chopping it. Bushes and herbs below still block:
  // they regrow, and a wall on top would bury them.
  for (const t of G.world.trees) if (t.hp >= 0 && dist(x, y, t.x, t.y) < t.r + def.r) return false;
  for (const r of G.world.rocks) if (r.hp >= 0 && dist(x, y, r.x, r.y) < r.r + def.r) return false;
  for (const b of G.world.bushes) if (dist(x, y, b.x, b.y) < b.r + def.r) return false;
  for (const h of G.world.herbs) if (dist(x, y, h.x, h.y) < h.r + def.r) return false;
  for (const b of G.buildings) if (dist(x, y, b.x, b.y) < b.r + def.r + 6) return false;
  if (dist(x, y, G.player.x, G.player.y) < G.player.r + def.r + 8) return false;
  return true;
}

export function placeBuilding(G, def, x, y) {
  const p = G.player;
  if (!canAfford(G, def) || !placementOk(G, def, x, y)) return false;
  for (const [k, v] of Object.entries(def.cost)) p[k] -= v;
  const b = {
    kind: def.id, x, y, r: def.r,
    hp: def.id === 'wall' ? 60 : 100,
    fuel: def.id === 'campfire' ? CAMPFIRE_FUEL_MAX : 0,
    lit: def.id === 'campfire',
    flame: 0,
  };
  G.buildings.push(b);
  G.stats.built += 1;
  addScore(G, SCORE.build, 'build', x, y);
  G.audio.build();
  G.toast(`建好了${def.name}！`);
  return true;
}

// Campfire fuel burns down; an unlit fire can be relit with wood (E key).
export function updateBuildings(G, dt) {
  for (const b of G.buildings) {
    if (b.kind !== 'campfire') continue;
    b.flame += dt * 9;
    if (b.lit) {
      b.fuel -= dt;
      if (b.fuel <= 0) {
        b.fuel = 0;
        b.lit = false;
        G.toast('营火灭了！靠近它按 E 加木头重新点燃。');
      }
      if (Math.random() < dt * 8) {
        G.particles.push({
          x: b.x + (Math.random() - 0.5) * 16,
          y: b.y - 6,
          vx: (Math.random() - 0.5) * 12,
          vy: -34 - Math.random() * 26,
          life: 0.5 + Math.random() * 0.5, maxLife: 1,
          size: 1.5 + Math.random() * 2.5,
          color: Math.random() < 0.5 ? '#ff8c2e' : '#ffd23e', grav: -40,
        });
      }
      if (Math.random() < dt * 2) {
        G.particles.push({
          x: b.x + (Math.random() - 0.5) * 10,
          y: b.y - 14,
          vx: 6 + Math.random() * 10, vy: -26 - Math.random() * 18,
          life: 1.6, maxLife: 1.6,
          size: 3 + Math.random() * 3, color: '#8a8a8a', grav: -14,
        });
      }
      // Campfire embers (v3): one glowing orange mote every ~0.4s,
      // re-drawn bright above the night darkness in render.js.
      if (Math.random() < dt * 2.5) {
        G.particles.push({
          x: b.x + (Math.random() - 0.5) * 10,
          y: b.y - 10,
          vx: (Math.random() - 0.5) * 10, vy: -50,
          life: 0.8, maxLife: 0.8,
          size: 2, color: '#ffb36b', grav: -20, ember: true,
        });
      }
    }
  }
}

// Press E near a campfire: add one wood as fuel, or relight it.
// Tends the nearest campfire in range, not the first one built:
// with two fires nearby, an older full fire used to swallow the
// E press ("燃料已满") while the unlit fire at the player's feet
// stayed dark.
export function tendFire(G) {
  const p = G.player;
  let b = null;
  let best = Infinity;
  for (const f of G.buildings) {
    if (f.kind !== 'campfire') continue;
    const d = dist(p.x, p.y, f.x, f.y);
    if (d <= 120 && d < best) { best = d; b = f; }
  }
  if (!b) return false;
  if (!b.lit) {
    if (p.wood < 1) { G.toast('没有木头，点不着火。'); return true; }
    p.wood -= 1;
    b.lit = true;
    b.fuel = 40;
    G.audio.build();
    G.toast('营火重新燃起来了！');
    return true;
  }
  if (b.fuel >= CAMPFIRE_FUEL_MAX) { G.toast('营火燃料已满。'); return true; }
  if (p.wood < 1) { G.toast('没有木头可加。'); return true; }
  p.wood -= 1;
  b.fuel = Math.min(CAMPFIRE_FUEL_MAX, b.fuel + 35);
  G.audio.build();
  G.toast('往营火里添了一根木头。');
  return true;
}
