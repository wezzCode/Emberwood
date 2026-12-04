// Crafting: one data table drives the menu, the costs and the effects.
// Recipes are the "trade one resource for another" choices the game is
// built around: wood is fuel, walls and torches all at once.

import { SCORE } from './config.js';
import { addScore } from './score.js';

export const RECIPES = [
  {
    id: 'axe', name: '石斧', icon: '🪓',
    cost: { wood: 3, stone: 2 },
    desc: '砍树采石 2 下搞定，攻击 +8',
    once: true,
  },
  {
    id: 'torch', name: '火把', icon: '🔥',
    cost: { wood: 1, fiber: 1 },
    desc: '随身光：夜里看得远，体温掉得慢',
    once: true,
  },
  {
    id: 'spear', name: '长矛', icon: '🗡️',
    cost: { wood: 2, stone: 1 },
    desc: '攻击 +14，打狼的主力',
    once: true,
  },
  {
    id: 'bandage', name: '绷带', icon: '🩹',
    cost: { fiber: 1, herb: 1 },
    desc: '按 3 使用，恢复 30 血',
    once: false,
  },
  {
    id: 'cooked', name: '烤肉', icon: '🍖',
    cost: { meat: 1 },
    desc: '需靠近营火：+38 饱食，+10 血',
    once: false, needsFire: true,
  },
];

const COST_LABEL = { wood: '木头', stone: '石头', fiber: '纤维', berry: '浆果', herb: '草药', meat: '生肉' };

export function costText(recipe) {
  return Object.entries(recipe.cost)
    .map(([k, v]) => `${v} ${COST_LABEL[k]}`)
    .join(' + ');
}

export function canCraft(G, recipe) {
  const p = G.player;
  if (recipe.once && p[recipe.id]) return false;
  if (recipe.needsFire) {
    let near = false;
    for (const b of G.buildings) {
      if (b.kind === 'campfire' && b.lit) {
        const dx = p.x - b.x;
        const dy = p.y - b.y;
        if (dx * dx + dy * dy < 260 * 260) { near = true; break; }
      }
    }
    if (!near) return false;
  }
  return Object.entries(recipe.cost).every(([k, v]) => p[k] >= v);
}

export function craft(G, recipe) {
  const p = G.player;
  if (!canCraft(G, recipe)) return false;
  for (const [k, v] of Object.entries(recipe.cost)) p[k] -= v;
  if (recipe.id === 'bandage') p.bandage += 1;
  else if (recipe.id === 'cooked') p.cooked += 1;
  else p[recipe.id] = true;
  G.stats.crafted += 1;
  addScore(G, SCORE.craft, 'craft', p.x, p.y);
  G.audio.craft();
  G.toast(`做出了${recipe.name}！`);
  G.floaters.push({ x: p.x, y: p.y - 34, text: `${recipe.name} ✓`, life: 1.2, color: '#a8e08a' });
  return true;
}
