// Emberwood 《余烬林》— entry point: input, fixed-step loop, state machine.
// The game is plain static files: no network, no build step, no libraries.

import { VIEW_W, VIEW_H, DAY_LENGTH, WIN_DAY, DUSK_START, NIGHT_START } from './config.js';
import { Rng, clamp, shakeNoise } from './random.js';
import { makeWorld, skyState } from './world.js';
import { makePlayer, updatePlayer, eatItem } from './player.js';
import { startNight, updateWolves, updateWaves } from './enemies.js';
import { endNight } from './score.js';
import { RECIPES, craft } from './crafting.js';
import { BUILDINGS, placeBuilding, updateBuildings, tendFire, placementOk, canAfford } from './building.js';
import { drawWorld } from './render.js';
import { drawHud } from './hud.js';
import { makeAudio } from './audio.js';
import { parseShot, setupShot } from './shots.js';

const STEP = 1 / 60;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function makeGame(seed) {
  const world = makeWorld(seed);
  const player = makePlayer(world);
  const G = {
    seed,
    rng: new Rng(seed),
    world,
    player,
    wolves: [],
    buildings: [],
    items: [],
    particles: [],
    floaters: [],
    toasts: [],
    day: 1,
    time: 0.08, // morning of day 1
    state: 'title',
    paused: false,
    craftOpen: false,
    buildMode: null, // BUILDINGS def or null
    buildSel: 0,
    // Start framed on the survivor: cam {0,0} showed the map's NW
    // corner on the title screen, with the player off-screen, and
    // the camera then slid across the map after pressing Enter.
    cam: {
      x: clamp(player.x - VIEW_W / 2, 0, world.W - VIEW_W),
      y: clamp(player.y - VIEW_H / 2, 0, world.H - VIEW_H),
    },
    trauma: 0,
    hitstop: 0,
    flash: 0,
    elapsed: 0,
    frozen: false,
    stats: { gathered: 0, crafted: 0, built: 0, wolvesSlain: 0 },
    // First-30-seconds tutorial: one objective line at a time, no
    // popups, no "tutorial" label. Completing one advances to the next.
    objectives: [
      { text: '砍一棵树', done: (G) => G.stats.gathered > 0 },
      { text: '按 E 做石斧', done: (G) => G.player.axe },
      { text: '按 B 点营火', done: (G) => G.buildings.some((b) => b.kind === 'campfire') },
      { text: '活过第 1 夜', done: (G) => G.day >= 2 },
    ],
    objectiveIdx: 0,
    nightSpawned: false,
    wave: null, // night wave director state (v3), null outside nights
    // Scoring (v3): total, this night's running total and breakdown.
    score: 0,
    nightScore: 0,
    nightBreak: { kill: 0, gather: 0, craft: 0, build: 0 },
    nightKills: 0,
    streak: 0, // consecutive kills this night without being bitten
    nightDamage: false, // bitten at all this night
    tally: null, // night-end tally panel (v3), null when not showing
    clickables: [],
    audio: makeAudio(),
    input: {
      keys: new Set(),
      mouse: { x: 0, y: 0, down: false },
      mouseWorldX: 0,
      mouseWorldY: 0,
    },
  };
  G.toast = (text) => {
    G.toasts.push({ text, life: 3.5 });
    if (G.toasts.length > 4) G.toasts.shift();
  };
  G.placementOkHere = (x, y) => {
    if (!G.buildMode) return false;
    return placementOk(G, G.buildMode, x, y) && canAfford(G, G.buildMode);
  };
  return G;
}

let G = null;
let shotMode = null;
let framesRendered = 0;

function startGame(seed) {
  G = makeGame(seed);
  const shot = parseShot();
  if (shot) {
    shotMode = shot.shot;
    G.seed = shot.seed;
    // Rebuild the world from the shot seed so staging is reproducible.
    G.world = makeWorld(shot.seed);
    G.rng = new Rng(shot.seed);
    G.player = makePlayer(G.world);
    setupShot(G, shotMode);
  }
  window.__game = G;
  return G;
}

function restart() {
  const seed = G ? G.seed : 20261201;
  startGame(seed);
}

// ---------- input ----------

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) / r.width) * VIEW_W,
    y: ((e.clientY - r.top) / r.height) * VIEW_H,
  };
}

function updateMouseWorld() {
  G.input.mouseWorldX = G.input.mouse.x + G.cam.x;
  G.input.mouseWorldY = G.input.mouse.y + G.cam.y;
}

window.addEventListener('keydown', (e) => {
  if (!G) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  G.input.keys.add(e.code);
  G.audio.unlock();

  if (e.code === 'Enter') {
    if (G.state === 'title') { G.state = 'play'; G.audio.unlock(); }
    return;
  }
  if (e.code === 'KeyR') {
    if (G.state === 'over' || G.state === 'win' || G.paused) restart();
    return;
  }
  if (G.state !== 'play') return;
  if (e.code === 'Escape') {
    if (G.craftOpen) G.craftOpen = false;
    else if (G.buildMode) G.buildMode = null;
    else G.paused = !G.paused;
    return;
  }
  if (e.code === 'KeyP') { G.paused = !G.paused; return; }
  if (e.code === 'KeyM') {
    G.audio.muted = !G.audio.muted;
    G.toast(G.audio.muted ? '已静音（M 恢复）' : '声音已开启');
    return;
  }
  if (G.paused) return;
  if (e.code === 'KeyE') {
    if (G.buildMode) { G.buildMode = null; return; }
    if (!G.craftOpen && tendFire(G)) return;
    G.craftOpen = !G.craftOpen;
    return;
  }
  if (e.code === 'KeyB') {
    G.craftOpen = false;
    G.buildMode = G.buildMode ? null : BUILDINGS[G.buildSel];
    return;
  }
  // The craft menu freezes the world (update() returns while it is
  // open), so the hotbar must not act either: without this, pressing
  // 1-3 inside the menu eats and heals while the wolves stand frozen,
  // and 4 toggles the torch. E, B and Escape above still close it.
  if (G.craftOpen) return;
  if (e.code === 'Digit1') eatItem(G, 'berry');
  if (e.code === 'Digit2') eatItem(G, 'cooked');
  if (e.code === 'Digit3') eatItem(G, 'bandage');
  if (e.code === 'Digit4' && G.player.torch) {
    G.player.torchOn = !G.player.torchOn;
    G.toast(G.player.torchOn ? '点亮了火把' : '熄灭了火把');
  }
  if (e.code === 'Digit5' && G.player.spear) {
    G.toast('长矛已装备，随时可以战斗。');
  }
});

window.addEventListener('keyup', (e) => {
  if (G) G.input.keys.delete(e.code);
});

// Alt-tabbing away while holding a key or the mouse button means the
// keyup/mouseup lands in the other window and never reaches this page:
// without this, the survivor keeps walking (or gathering) on return
// until the key is pressed and released again.
window.addEventListener('blur', () => {
  if (!G) return;
  G.input.keys.clear();
  G.input.mouse.down = false;
});

canvas.addEventListener('mousemove', (e) => {
  if (!G) return;
  const p = canvasPos(e);
  G.input.mouse.x = p.x;
  G.input.mouse.y = p.y;
  updateMouseWorld();
});

canvas.addEventListener('mousedown', (e) => {
  if (!G) return;
  const p = canvasPos(e);
  G.input.mouse.x = p.x;
  G.input.mouse.y = p.y;
  G.input.mouse.down = true;
  updateMouseWorld();
  G.audio.unlock();
  handleClick(p.x, p.y);
});

window.addEventListener('mouseup', () => {
  if (G) G.input.mouse.down = false;
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function handleClick(x, y) {
  // The pause overlay is drawn over the craft/build menus, but their
  // clickables are still registered underneath it — without this guard
  // a click through the overlay crafts (or reselects a building) while
  // the game is paused. End screens are not 'play', so their restart
  // click still works.
  if (G.paused && G.state === 'play') return;
  // Clickable HUD elements first (menus, title, end screens).
  for (const c of G.clickables) {
    if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
      const [kind, arg] = c.action.split(':');
      if (kind === 'start') { G.state = 'play'; G.audio.unlock(); return; }
      if (kind === 'restart') { restart(); return; }
      if (kind === 'closeCraft') { G.craftOpen = false; return; }
      if (kind === 'craft') {
        const r = RECIPES.find((v) => v.id === arg);
        if (r) craft(G, r);
        return;
      }
      if (kind === 'buildsel') {
        G.buildSel = Number(arg);
        G.buildMode = BUILDINGS[G.buildSel];
        return;
      }
    }
  }
  if (G.state !== 'play' || G.paused || G.craftOpen) return;
  if (G.buildMode) {
    const wx = G.input.mouseWorldX;
    const wy = G.input.mouseWorldY;
    if (placeBuilding(G, G.buildMode, wx, wy)) {
      if (!canAfford(G, G.buildMode)) G.buildMode = null;
    }
  }
}

// ---------- update ----------

function update(dt) {
  G.elapsed += dt;
  // Visual-only clocks keep running even when frozen (flames, pulses).
  // In normal play updateBuildings() advances campfire flames; here we
  // only do it while frozen so flames flicker in staged screenshots.
  if (G.frozen) {
    for (const b of G.buildings) if (b.kind === 'campfire' && b.lit) b.flame += dt * 9;
  }
  updateParticles(dt);
  updateFloaters(dt);
  for (const t of G.toasts) t.life -= dt;
  G.toasts = G.toasts.filter((t) => t.life > 0);
  // The night tally fades out on its own after 6 seconds.
  if (G.tally && G.elapsed > G.tally.until) G.tally = null;
  G.trauma = Math.max(0, G.trauma - dt * 1.5);
  G.flash = Math.max(0, G.flash - dt * 1.4);

  if (G.frozen) return;
  // Hit-stop: the world holds still for a few frames (rendering goes on).
  if (G.hitstop > 0) { G.hitstop--; return; }
  if (G.state !== 'play' || G.paused || G.craftOpen) return;

  // Day cycle.
  const prevTime = G.time;
  G.time += dt / DAY_LENGTH;
  if (G.time >= 1) {
    G.time -= 1;
    const endedNight = G.day; // the night that just ended
    G.day += 1;
    G.nightSpawned = false;
    G.wave = null; // any unspawned waves are cancelled at dawn
    // The night that just ended always counts — including the 5th, so
    // its survival bonus lands in the final score on the win screen.
    if (endedNight >= 1 && endedNight <= WIN_DAY) endNight(G, endedNight);
    if (G.day > WIN_DAY) {
      G.state = 'win';
      G.audio.win();
      G.toast('活过了 5 个夜晚！');
    } else {
      G.toast(`第 ${G.day} 天来临了。`);
    }
  }
  // The game can end on the dawn tick (victory after night 5): stop the
  // step here, so the player does not take one more update after the
  // win screen is up — a held action could otherwise finish a gather
  // or a kill and move the final score after victory.
  if (G.state !== 'play') return;
  // Wolves arrive at nightfall — in waves now (v3).
  if (!G.nightSpawned && prevTime < NIGHT_START && G.time >= NIGHT_START) {
    G.nightSpawned = true;
    startNight(G);
  }
  // Advance the wave director while a night is running.
  updateWaves(G, dt);

  // Tutorial objectives: advance past every one that is now done.
  if (G.objectives && G.objectiveIdx < G.objectives.length) {
    let i = G.objectiveIdx;
    while (i < G.objectives.length && G.objectives[i].done(G)) i++;
    if (i > G.objectiveIdx) {
      for (let j = G.objectiveIdx; j < i; j++) G.toast(`✓ ${G.objectives[j].text}`);
      G.objectiveIdx = i;
      G.audio.craft();
    }
  }

  // Build mode is for placing, not gathering: without this, holding
  // Space (or keeping the placement click held down) while the build
  // ghost is up still chops the nearest tree.
  const act = !G.buildMode && (G.input.mouse.down || G.input.keys.has('Space'));
  updatePlayer(G, dt, act, G.input.mouseWorldX, G.input.mouseWorldY);
  if (G.state !== 'play') return;
  updateWolves(G, dt);
  updateBuildings(G, dt);
  updateCamera(dt);
}

function updateParticles(dt) {
  for (const pt of G.particles) {
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += (pt.grav || 0) * dt;
  }
  G.particles = G.particles.filter((pt) => pt.life > 0);
}

function updateFloaters(dt) {
  for (const f of G.floaters) {
    f.life -= dt;
    f.y -= 26 * dt;
  }
  G.floaters = G.floaters.filter((f) => f.life > 0);
}

function updateCamera() {
  const p = G.player;
  const lookX = clamp((G.input.mouseWorldX - p.x) * 0.14, -80, 80);
  const lookY = clamp((G.input.mouseWorldY - p.y) * 0.14, -60, 60);
  const tx = clamp(p.x - VIEW_W / 2 + lookX, 0, G.world.W - VIEW_W);
  const ty = clamp(p.y - VIEW_H / 2 + lookY, 0, G.world.H - VIEW_H);
  G.cam.x += (tx - G.cam.x) * 0.12;
  G.cam.y += (ty - G.cam.y) * 0.12;
  // The mouse's world position depends on the camera, so refresh it
  // whenever the camera moves: with the mouse held still on screen
  // while walking, the aim point (gather/attack targeting and the
  // build ghost) otherwise stays behind at the old world spot.
  updateMouseWorld();  
}

// ---------- render ----------

function render() {
  ctx.save();
  // Trauma shake: offset scales with trauma^2, driven by smooth
  // deterministic 3-sine noise — small hits whisper, big hits roar.
  if (G.trauma > 0.001) {
    const m = G.trauma * G.trauma * 16;
    const n = shakeNoise(G.elapsed);
    ctx.translate(n.x * m, n.y * m);
  }
  drawWorld(G, ctx, G.cam);
  ctx.restore();
  drawHud(G, ctx);
  framesRendered += 1;
  if (shotMode && framesRendered >= 3 && !window.__shotReady) {
    window.__shotReady = true;
  }
}

// ---------- main loop ----------

let last = performance.now();
let acc = 0;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.25) dt = 0.25;
  acc += dt;
  let steps = 0;
  while (acc >= STEP && steps < 5) {
    update(STEP);
    acc -= STEP;
    steps += 1;
  }
  if (steps === 5) acc = 0;
  render();
}

startGame(20261201);
requestAnimationFrame(frame);
