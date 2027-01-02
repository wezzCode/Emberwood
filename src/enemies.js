// Wolves: night predators. They chase the survivor, circle outside
// campfire light, and lunge when close. Alpha wolves arrive from night 3.

import {
  WOLF_BASE_SPEED, WOLF_ALPHA_SPEED, WOLF_BITE_DAMAGE,
  WOLF_ALPHA_BITE_DAMAGE, WOLF_BITE_COOLDOWN, CAMPFIRE_LIGHT_RADIUS,
  WAVES_PER_NIGHT, WAVE_TIMEOUT, WAVE_WARN, WAVE_GAP, MAX_LIVE_WOLVES,
} from './config.js';
import { clamp, dist, addTrauma, setHitstop } from './random.js';
import { nearestFire, burst, clearGatherBar } from './player.js';
import { scoreKill } from './score.js';

// --- Night wave director (v3) ---
// Night N's wolves (night + 1 of them) arrive in waves instead of all
// at once. A wave warns for WAVE_WARN seconds (banner + arrows), then
// spawns; the next wave warns WAVE_GAP seconds after the previous one
// clears, or WAVE_TIMEOUT seconds after it spawned — whichever first.
// The alpha (nights >= 3) rides in the last wave, extra, outside the
// wave's headcount. Live wolves cap at MAX_LIVE_WOLVES; overflow waits
// in G.wave.queue and tops up as slots free.

function wolfSpawnPoint(G, angle) {
  const r = 620 + G.rng.range(0, 160);
  return {
    x: clamp(G.player.x + Math.cos(angle) * r, 60, G.world.W - 60),
    y: clamp(G.player.y + Math.sin(angle) * r, 60, G.world.H - 60),
  };
}

function makeWolf(G, pt, isAlpha) {
  return {
    x: pt.x, y: pt.y,
    r: isAlpha ? 22 : 16,
    hp: isAlpha ? 90 : 30,
    maxHp: isAlpha ? 90 : 30,
    speed: isAlpha ? WOLF_ALPHA_SPEED : WOLF_BASE_SPEED + G.rng.range(-8, 14),
    alpha: isAlpha,
    atkCd: 0, biteCd: 0, spikeCd: 0, flash: 0,
    paceDir: G.rng.chance(0.5) ? 1 : -1,
    paceT: 0,
    face: 1,
    walkPhase: G.rng.range(0, 6),
    howled: false,
    kx: 0, ky: 0, // knockback velocity from hits
    wave: G.wave ? G.wave.index : -1, // which wave this wolf belongs to
  };
}

function spawnWolfAt(G, pt, isAlpha) {
  const w = makeWolf(G, pt, isAlpha);
  G.wolves.push(w);
  if (G.wave) G.wave.alive += 1;
  return w;
}

// Work out the spawn points for the current wave and start the warning.
function armWave(G) {
  const wv = G.wave;
  const size = wv.sizes[wv.index];
  const pts = [];
  for (let j = 0; j < size; j++) {
    const a = (j / Math.max(size, 1)) * Math.PI * 2 + G.rng.range(-0.4, 0.4);
    pts.push({ ...wolfSpawnPoint(G, a), alpha: false });
  }
  // Alpha rides in the last wave, extra — outside the headcount.
  if (wv.alphaNight && wv.index === wv.total - 1) {
    const a = G.rng.range(0, Math.PI * 2);
    pts.push({ ...wolfSpawnPoint(G, a), alpha: true });
  }
  wv.incoming = pts;
  wv.phase = 'warn';
  wv.timer = WAVE_WARN;
  wv.waveT = 0;
}

export function startNight(G) {
  const night = G.day; // night N happens on day N
  const total = WAVES_PER_NIGHT[night] || 2;
  const count = night + 1;
  // Split the night's wolves over the waves: first waves take the
  // remainder so every wave has at least one wolf.
  const base = Math.floor(count / total);
  const rem = count % total;
  const sizes = [];
  for (let i = 0; i < total; i++) sizes.push(base + (i < rem ? 1 : 0));
  G.wave = {
    night, total, index: 0, sizes,
    alphaNight: night >= 3,
    phase: 'warn', timer: WAVE_WARN, waveT: 0,
    alive: 0, queue: [], incoming: [],
  };
  armWave(G);
  G.audio.wavehorn();
  G.toast(`夜幕降临……第 1 波要来了！`);
}

function spawnWave(G) {
  const wv = G.wave;
  for (const pt of wv.incoming) {
    if (G.wolves.length < MAX_LIVE_WOLVES) spawnWolfAt(G, pt, pt.alpha);
    else wv.queue.push(pt);
  }
  wv.incoming = [];
  wv.phase = 'active';
  wv.waveT = 0;
  const hasAlpha = G.wolves.some((w) => w.alpha && w.wave === wv.index);
  if (hasAlpha) addTrauma(G, 0.3); // the alpha's arrival rumbles in
  G.audio.howl();
  G.toast(`第 ${wv.index + 1} 波来袭！`);
}

function nextWave(G, direct) {
  const wv = G.wave;
  if (wv.index + 1 >= wv.total) { G.wave = null; return; }
  wv.index += 1;
  // Survivors of a timed-out wave belong to the previous wave, and
  // noteWolfDead rightly doesn't count their deaths against this one —
  // so the alive count must restart here. Without the reset it never
  // reaches zero again and every later wave waits out the full timeout
  // even after its own wolves are all dead.
  wv.alive = 0;
  if (direct) {
    armWave(G);
    G.audio.wavehorn();
  } else {
    wv.phase = 'gap';
    wv.timer = WAVE_GAP;
    wv.incoming = [];
  }
}

export function updateWaves(G, dt) {
  const wv = G.wave;
  if (!wv) return;
  if (wv.phase === 'gap') {
    wv.timer -= dt;
    if (wv.timer <= 0) {
      armWave(G);
      G.audio.wavehorn();
    }
    return;
  }
  if (wv.phase === 'warn') {
    wv.timer -= dt;
    if (wv.timer <= 0) spawnWave(G);
    return;
  }
  // Active: top the queue up into free slots, then check clear/timeout.
  while (wv.queue.length > 0 && G.wolves.length < MAX_LIVE_WOLVES) {
    const pt = wv.queue.shift();
    spawnWolfAt(G, pt, pt.alpha);
  }
  wv.waveT += dt;
  if (wv.alive <= 0 && wv.queue.length === 0) {
    G.audio.waveclear();
    nextWave(G, false);
    return;
  }
  if (wv.waveT >= WAVE_TIMEOUT) nextWave(G, true);
}

// A wolf of the current wave just died: count it against the wave.
export function noteWolfDead(G, wolf) {
  if (G.wave && wolf.wave === G.wave.index) {
    G.wave.alive = Math.max(0, G.wave.alive - 1);
  }
}

export function updateWolves(G, dt) {
  const p = G.player;
  // Iterate a copy: wolves can die (spikes) mid-loop.
  for (const w of [...G.wolves]) {
    w.atkCd = Math.max(0, w.atkCd - dt);
    w.biteCd = Math.max(0, w.biteCd - dt);
    w.spikeCd = Math.max(0, (w.spikeCd || 0) - dt);
    w.flash = Math.max(0, w.flash - dt);
    w.walkPhase += dt * 9;
    const d = dist(w.x, w.y, p.x, p.y);
    const fire = nearestFire(G, w.x, w.y, CAMPFIRE_LIGHT_RADIUS + 30);
    const playerNearFire = nearestFire(G, p.x, p.y, CAMPFIRE_LIGHT_RADIUS);

    let vx = 0;
    let vy = 0;
    if (fire && !playerNearFire && d < CAMPFIRE_LIGHT_RADIUS + 90) {
      // Pacing outside the firelight: circle the fire, waiting.
      w.paceT += dt;
      if (w.paceT > 2.2) {
        w.paceT = 0;
        w.paceDir *= -1;
      }
      const a = Math.atan2(w.y - p.y, w.x - p.x) + (Math.PI / 2) * w.paceDir;
      vx = Math.cos(a);
      vy = Math.sin(a);
      // Slowly creep closer, then back off.
      const creep = Math.sin(w.paceT * 1.4) * 0.35;
      vx += Math.cos(Math.atan2(p.y - w.y, p.x - w.x)) * creep;
      vy += Math.sin(Math.atan2(p.y - w.y, p.x - w.x)) * creep;
    } else {
      // Chase the survivor.
      const a = Math.atan2(p.y - w.y, p.x - w.x);
      vx = Math.cos(a);
      vy = Math.sin(a);
      // Lunge when very close.
      if (d < 70 && w.atkCd <= 0) {
        w.atkCd = 0.9;
        vx *= 2.6;
        vy *= 2.6;
      }
    }
    const len = Math.hypot(vx, vy) || 1;
    if (vx !== 0) w.face = vx > 0 ? 1 : -1;
    w.x += (vx / len) * w.speed * dt;
    w.y += (vy / len) * w.speed * dt;
    // Knockback velocity from hits, decaying each fixed step.
    if (w.kx || w.ky) {
      w.x += w.kx * dt;
      w.y += w.ky * dt;
      w.kx *= 0.86;
      w.ky *= 0.86;
      if (Math.abs(w.kx) < 1) w.kx = 0;
      if (Math.abs(w.ky) < 1) w.ky = 0;
    }

    // Walls and trees push wolves out; spikes hurt them.
    let dead = false;
    for (const b of G.buildings) {
      if (b.kind === 'wall') {
        const bd = dist(w.x, w.y, b.x, b.y);
        if (bd < b.r + w.r) {
          const a = Math.atan2(w.y - b.y, w.x - b.x);
          w.x = b.x + Math.cos(a) * (b.r + w.r);
          w.y = b.y + Math.sin(a) * (b.r + w.r);
        }
      } else if (b.kind === 'spikes') {
        // Spike ticks have their own cooldown: sharing biteCd meant a
        // wolf that had just bitten took no spike damage for 1.1s, and
        // a wolf stepping on spikes could not bite for 0.7s.
        if (dist(w.x, w.y, b.x, b.y) < b.r + w.r * 0.5 && w.spikeCd <= 0) {
          w.spikeCd = 0.7;
          w.hp -= 6;
          w.flash = 0.2;
          G.floaters.push({ x: w.x, y: w.y - 22, text: '-6', life: 0.7, color: '#ffd23e' });
          if (w.hp <= 0) {
            const idx = G.wolves.indexOf(w);
            if (idx >= 0) G.wolves.splice(idx, 1);
            G.stats.wolvesSlain += 1;
            noteWolfDead(G, w);
            scoreKill(G, w);
            G.items.push({ x: w.x, y: w.y, kind: 'meat', amount: 2 });
            G.particles.push(...burst(w.x, w.y, w.alpha ? '#ffd23e' : '#7d838e', w.alpha ? 24 : 12));
            if (!w.alpha) G.particles.push(...burst(w.x, w.y, '#ff6b5e', 4));
            addTrauma(G, w.alpha ? 0.6 : 0.25);
            setHitstop(G, w.alpha ? 5 : 2);
            G.audio.kill();
            G.audio.howl();
            // Dead on the spikes: stop here. Without this the loop
            // went on to the bite check below and a wolf killed this
            // very frame could still bite the survivor.
            dead = true;
            break;
          }
        }
      }
    }
    if (dead) continue;
    // Felled trees (hp < 0) are not drawn any more and no longer block
    // the survivor, so they must not keep shoving wolves around as
    // invisible obstacles either.
    for (const t of G.world.trees) {
      if (t.hp < 0) continue;
      const td = dist(w.x, w.y, t.x, t.y);
      if (td < t.r * 0.8 + w.r) {
        const a = Math.atan2(w.y - t.y, w.x - t.x);
        w.x = t.x + Math.cos(a) * (t.r * 0.8 + w.r);
        w.y = t.y + Math.sin(a) * (t.r * 0.8 + w.r);
      }
    }
    // Rocks push wolves out too, like trees above and like they block
    // the survivor: without this wolves walk straight through boulders
    // the player has to go around. Broken rocks (hp < 0) are gone.
    for (const r of G.world.rocks) {
      if (r.hp < 0) continue;
      const rd = dist(w.x, w.y, r.x, r.y);
      if (rd < r.r * 0.85 + w.r) {
        const a = Math.atan2(w.y - r.y, w.x - r.x);
        w.x = r.x + Math.cos(a) * (r.r * 0.85 + w.r);
        w.y = r.y + Math.sin(a) * (r.r * 0.85 + w.r);
      }
    }
    w.x = clamp(w.x, 40, G.world.W - 40);
    w.y = clamp(w.y, 40, G.world.H - 40);

    // Bite when in reach of the survivor. Measure again here: d was
    // taken before this step's movement, so a wolf just knocked out
    // of reach could still bite, and one lunging into reach had its
    // bite delayed a frame.
    const biteD = dist(w.x, w.y, p.x, p.y);
    if (biteD < p.r + w.r + 4 && w.biteCd <= 0 && p.hurtCd <= 0) {
      w.biteCd = WOLF_BITE_COOLDOWN;
      p.hurtCd = 0.6;
      const dmg = w.alpha ? WOLF_ALPHA_BITE_DAMAGE : WOLF_BITE_DAMAGE;
      p.hp = Math.max(0, p.hp - dmg);
      G.streak = 0; // one bite breaks the kill streak
      G.nightDamage = true; // this night is no longer flawless
      addTrauma(G, 0.45);
      setHitstop(G, 3);
      G.flash = 0.35;
      G.audio.hurt();
      G.particles.push(...burst(p.x, p.y, '#ff3b30', 3));
      G.floaters.push({ x: p.x, y: p.y - 34, text: `-${dmg}`, life: 0.9, color: '#ff6b5e' });
      if (p.hp <= 0) {
        p.hp = 0;
        // Dying mid-gather would leave the chop bar frozen on the node
        // behind the game-over screen, same as the drain death in
        // player.js — clear it before switching state.
        clearGatherBar(p);
        p.gatherTarget = null;
        p.gatherProg = 0;
        G.state = 'over';
      }
    }
  }
}
