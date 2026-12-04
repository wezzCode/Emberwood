// Staged screenshot mode: ?shot=start|play|dusk|night|end&seed=N
// Each mode builds one fixed, reproducible scene from the game's own
// state (no special-case rendering), freezes the simulation so the frame
// is stable, and raises window.__shotReady once it has been drawn.
// Written from scratch for Emberwood; the ?shot + __shotReady idea is
// the kit starter's staging convention.

import { CAMPFIRE_FUEL_MAX } from './config.js';
import { clamp } from './random.js';

function addCampfire(G, x, y, fuel) {
  G.buildings.push({
    kind: 'campfire', x, y, r: 26, hp: 100,
    fuel: fuel ?? CAMPFIRE_FUEL_MAX, lit: true, flame: 1.2,
  });
}

function addWall(G, x, y) {
  G.buildings.push({ kind: 'wall', x, y, r: 24, hp: 60, fuel: 0, lit: false, flame: 0 });
}

function addSpikes(G, x, y) {
  G.buildings.push({ kind: 'spikes', x, y, r: 24, hp: 100, fuel: 0, lit: false, flame: 0 });
}

function addWolf(G, x, y, alpha, hp) {
  G.wolves.push({
    x, y, r: alpha ? 22 : 16,
    hp: hp ?? (alpha ? 90 : 30), maxHp: alpha ? 90 : 30,
    speed: 0, alpha: !!alpha, atkCd: 0, biteCd: 0, flash: 0,
    paceDir: 1, paceT: 0, face: x < G.player.x ? 1 : -1,
    walkPhase: 1.2, howled: true, kx: 0, ky: 0,
  });
}

// Place the player and the camera so the staged scene is well framed.
function stagePlayer(G, x, y) {
  G.player.x = x;
  G.player.y = y;
  G.player.moving = false;
  G.player.walkPhase = 0.6;
  G.player.face = 1;
}

export function parseShot() {
  const q = new URLSearchParams(window.location.search);
  const shot = q.get('shot');
  const seed = parseInt(q.get('seed') || '20261201', 10);
  if (!shot) return null;
  return { shot, seed: Number.isFinite(seed) ? seed : 20261201 };
}

export function setupShot(G, mode) {
  const p = G.player;
  const cx = G.world.startX;
  const cy = G.world.startY;
  G.state = 'play';
  G.paused = false;
  G.craftOpen = false;
  G.buildMode = null;
  G.frozen = true; // simulation frozen; flames/particles still animate

  if (mode === 'start') {
    // Cover: bright morning, gathering in progress, campfire already built,
    // full HUD, a wolf at the edge of the frame (the threat).
    G.day = 1;
    G.time = 0.24;
    stagePlayer(G, cx - 40, cy + 40);
    p.wood = 8; p.stone = 4; p.fiber = 3; p.berry = 5; p.herb = 2;
    p.axe = true;
    p.hp = 100; p.hunger = 82; p.warmth = 100;
    addCampfire(G, cx + 150, cy - 60, 120);
    addWall(G, cx + 230, cy + 40);
    addSpikes(G, cx + 260, cy - 40);
    // A tree right in front of the player, mid-chop.
    const tree = nearestTree(G, p.x + 70, p.y - 10);
    if (tree) {
      tree.hp = 1;
      tree.maxHp = 2;
      p.gatherTarget = tree;
      p.gatherKind = 'tree';
      p.gatherProg = 0.55;
      p.swing = 0.7;
    }
    G.floaters.push({ x: p.x + 90, y: p.y - 60, text: '+2 木头', life: 99, color: '#ffd23e' });
    // The threat must read clearly in the cover: put the wolf in open
    // grass, not behind a tree, close enough to the center to survive
    // the thumbnail shrink.
    addWolf(G, cx + 280, cy - 100, false);
    G.world.trees = G.world.trees.filter((t) => {
      const dx = t.x - (cx + 280);
      const dy = t.y - (cy - 100);
      return dx * dx + dy * dy > 130 * 130;
    });
    G.stats.gathered = 14;
    G.stats.built = 3;
  } else if (mode === 'play' || mode === 'dusk') {
    // Dusk: the camp ring is up — walls and spikes around the fire.
    G.day = 2;
    G.time = 0.75;
    stagePlayer(G, cx - 120, cy + 120);
    p.wood = 14; p.stone = 8; p.fiber = 4; p.berry = 3; p.herb = 1; p.meat = 2;
    p.axe = true; p.torch = true; p.torchOn = true;
    p.hp = 96; p.hunger = 74; p.warmth = 92;
    addCampfire(G, cx, cy, 130);
    addWall(G, cx - 110, cy - 80);
    addWall(G, cx + 110, cy - 80);
    addWall(G, cx - 110, cy + 90);
    addWall(G, cx + 110, cy + 90);
    addSpikes(G, cx - 150, cy);
    addSpikes(G, cx + 150, cy);
    addSpikes(G, cx, cy - 130);
    // One wolf pacing at the treeline: dusk is the only shot that had
    // no threat in v1. Kept low and clear of the resource panel so the
    // body reads, not just the eye glow.
    addWolf(G, cx + 320, cy - 120, false);
    G.world.trees = G.world.trees.filter((t) => {
      const dx = t.x - (cx + 320);
      const dy = t.y - (cy - 120);
      return dx * dx + dy * dy > 110 * 110;
    });
    G.stats.gathered = 38;
    G.stats.built = 7;
    G.stats.crafted = 2;
    G.toast('黄昏了，回到营火旁。');
  } else if (mode === 'night') {
    // Night: wolves close in, firelight is the only safe ground.
    G.day = 3;
    G.time = 0.86;
    stagePlayer(G, cx, cy + 30);
    p.wood = 6; p.stone = 3; p.fiber = 2; p.berry = 2; p.herb = 1; p.meat = 1; p.cooked = 1; p.bandage = 1;
    p.axe = true; p.spear = true; p.torch = true; p.torchOn = true;
    p.hp = 62; p.hunger = 55; p.warmth = 48;
    addCampfire(G, cx - 40, cy - 90, 95);
    addWall(G, cx - 160, cy - 40);
    addWall(G, cx + 150, cy - 60);
    addSpikes(G, cx + 190, cy + 30);
    // Wave 3 in progress (v3): 2 wolves inside the firelight ring —
    // the alpha front-right closest to the player, one hurt wolf at
    // half HP so its red bar shows the fight — plus 2 more wolves
    // 620px out, off-screen, so only their edge arrows show.
    const fx = cx - 40;
    const fy = cy - 90;
    addWolf(G, fx + 96, fy + 115, true);
    addWolf(G, fx - 131, fy - 48, false, 15);
    // Keep trees from covering a wolf.
    G.world.trees = G.world.trees.filter((t) => G.wolves.every((w) => {
      const dx = t.x - w.x;
      const dy = t.y - w.y;
      return dx * dx + dy * dy > 90 * 90;
    }));
    // The wave director, frozen mid-warning: wave 3 of 3, with two
    // incoming spawn points 620px out in two directions — the arrows
    // at the frame edge are the evidence. The wolves themselves are
    // not placed (in real play they do not exist yet during a warning).
    const px = G.player.x;
    const py = G.player.y;
    G.wave = {
      night: 3, total: 3, index: 2, sizes: [2, 1, 1],
      alphaNight: true, phase: 'warn', timer: 3, waveT: 0,
      alive: 0, queue: [],
      incoming: [
        { x: px - 620, y: py - 120, alpha: false },
        { x: px + 500, y: py - 420, alpha: true },
      ],
    };
    G.score = 285;
    G.stats.gathered = 61;
    G.stats.built = 6;
    G.stats.crafted = 3;
    G.stats.wolvesSlain = 2;
    G.trauma = 0;
  } else if (mode === 'end') {
    // Dawn of day 5: survived — the victory screen over a sunrise world.
    G.day = 5;
    G.time = 0.995;
    stagePlayer(G, cx, cy + 40);
    p.wood = 11; p.stone = 6; p.fiber = 3; p.berry = 4; p.herb = 2; p.meat = 2; p.cooked = 2; p.bandage = 1;
    p.axe = true; p.spear = true; p.torch = true; p.torchOn = false;
    p.hp = 88; p.hunger = 70; p.warmth = 100;
    addCampfire(G, cx - 60, cy - 70, 60);
    addWall(G, cx - 130, cy - 60);
    addWall(G, cx + 120, cy - 80);
    addSpikes(G, cx + 170, cy + 10);
    // A slab of dropped meat by the fire: proof a fight happened here.
    // Kept clear of the victory text, lower right in open grass.
    G.items.push({ x: cx + 230, y: cy + 130, kind: 'meat', amount: 2 });
    G.stats.gathered = 96;
    G.stats.built = 9;
    G.stats.crafted = 5;
    G.stats.wolvesSlain = 9;
    G.score = 1240; // the victory screen's total-score line must read
    G.state = 'win';
  }

  // Camera: keep the player slightly left of center so the scene reads.
  G.cam.x = clamp(p.x - 640 + 60, 0, G.world.W - 1280);
  G.cam.y = clamp(p.y - 360, 0, G.world.H - 720);
}

function nearestTree(G, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const t of G.world.trees) {
    const dx = t.x - x;
    const dy = t.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}
