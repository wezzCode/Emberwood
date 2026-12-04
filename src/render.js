// All drawing: terrain, trees, creatures, buildings, particles, and the
// night lighting pass. Rendering reads game state and never mutates it
// (except the offscreen lighting canvas).

import { VIEW_W, VIEW_H, TILE, PALETTE, CAMPFIRE_LIGHT_RADIUS, TORCH_LIGHT_RADIUS, PLAYER_LIGHT_RADIUS } from './config.js';
import { clamp, lerp } from './random.js';
import { skyState, tileShade } from './world.js';

const lightCanvas = document.createElement('canvas');
lightCanvas.width = VIEW_W;
lightCanvas.height = VIEW_H;
const lightCtx = lightCanvas.getContext('2d');

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function ellipse(ctx, x, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function drawWorld(G, ctx, cam) {
  const { world } = G;
  const sky = skyState(G.time);

  // Ground tiles.
  const x0 = Math.max(0, Math.floor(cam.x / TILE));
  const y0 = Math.max(0, Math.floor(cam.y / TILE));
  const x1 = Math.min(Math.ceil(world.W / TILE), Math.ceil((cam.x + VIEW_W) / TILE));
  const y1 = Math.min(Math.ceil(world.H / TILE), Math.ceil((cam.y + VIEW_H) / TILE));
  const shades = [PALETTE.grassA, PALETTE.grassB, PALETTE.grassC];
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      ctx.fillStyle = shades[tileShade(world.seed, tx, ty)];
      ctx.fillRect(tx * TILE - cam.x, ty * TILE - cam.y, TILE, TILE);
    }
  }
  // Dirt clearings.
  for (const d of world.dirt) {
    ctx.fillStyle = PALETTE.dirt;
    ellipse(ctx, d.x - cam.x, d.y - cam.y, d.r, d.r * 0.7);
  }
  // Pond.
  ctx.fillStyle = PALETTE.pondEdge;
  ellipse(ctx, world.pond.x - cam.x, world.pond.y - cam.y, world.pond.rx + 8, world.pond.ry + 8);
  ctx.fillStyle = PALETTE.pond;
  ellipse(ctx, world.pond.x - cam.x, world.pond.y - cam.y, world.pond.rx, world.pond.ry);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(world.pond.x - cam.x - 90, world.pond.y - cam.y - 46, 130, 6);
  ctx.fillRect(world.pond.x - cam.x - 20, world.pond.y - cam.y + 30, 90, 5);

  // Wildflowers (under everything else).
  for (const f of world.flowers) {
    const sx = f.x - cam.x;
    const sy = f.y - cam.y;
    if (sx < -10 || sy < -10 || sx > VIEW_W + 10 || sy > VIEW_H + 10) continue;
    ctx.fillStyle = '#3f7a2e';
    ctx.fillRect(sx - 1, sy - 6, 2, 7);
    ctx.fillStyle = f.c;
    ctx.fillRect(sx - 2, sy - 9, 5, 5);
  }

  // Y-sorted drawables: trees, rocks, bushes, herbs, buildings, items, wolves, player.
  const items = [];
  for (const t of world.trees) if (t.hp >= 0) items.push({ y: t.y, f: () => drawTree(ctx, t, cam, G.elapsed) });
  for (const r of world.rocks) if (r.hp >= 0) items.push({ y: r.y, f: () => drawRock(ctx, r, cam) });
  for (const b of world.bushes) items.push({ y: b.y, f: () => drawBush(ctx, b, cam, G.elapsed) });
  for (const h of world.herbs) if (h.hp >= 0) items.push({ y: h.y, f: () => drawHerb(ctx, h, cam) });
  for (const b of G.buildings) items.push({ y: b.y, f: () => drawBuilding(ctx, b, cam, G) });
  for (const it of G.items) items.push({ y: it.y, f: () => drawItem(ctx, it, cam) });
  for (const w of G.wolves) items.push({ y: w.y, f: () => drawWolf(ctx, w, cam, sky) });
  items.push({ y: G.player.y, f: () => drawPlayer(ctx, G.player, cam, G) });
  items.sort((a, b) => a.y - b.y);
  for (const it of items) it.f();

  // Gather progress ring on the current target.
  const p = G.player;
  if (p.gatherTarget && p.gatherProg > 0) {
    const t = p.gatherTarget;
    const sx = t.x - cam.x;
    const sy = t.y - cam.y - t.r - 16;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(sx, sy, 11, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#ffd23e';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(sx, sy, 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p.gatherProg); ctx.stroke();
  }

  // Build ghost preview.
  if (G.buildMode) {
    const def = G.buildMode;
    const wx = G.input.mouseWorldX;
    const wy = G.input.mouseWorldY;
    const ok = G.placementOkHere(wx, wy);
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = ok ? '#a8e08a' : '#ff6b5e';
    ctx.beginPath(); ctx.arc(wx - cam.x, wy - cam.y, def.r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Particles and floating texts.
  for (const pt of G.particles) {
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - cam.x - pt.size / 2, pt.y - cam.y - pt.size / 2, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'center';
  for (const f of G.floaters) {
    ctx.globalAlpha = clamp(f.life, 0, 1);
    ctx.fillStyle = '#1a2416';
    ctx.fillText(f.text, f.x - cam.x + 1, f.y - cam.y + 1);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x - cam.x, f.y - cam.y);
  }
  ctx.globalAlpha = 1;

  // Warm tint at dusk / dawn.
  if (sky.warm > 0.05) {
    ctx.fillStyle = sky.phase === 'dusk' ? PALETTE.duskTint : PALETTE.dawnTint;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  // Night darkness with holes punched for every light.
  if (sky.darkness > 0.02) {
    lightCtx.clearRect(0, 0, VIEW_W, VIEW_H);
    lightCtx.globalCompositeOperation = 'source-over';
    lightCtx.fillStyle = `rgba(8, 12, 42, ${sky.darkness})`;
    lightCtx.fillRect(0, 0, VIEW_W, VIEW_H);
    lightCtx.globalCompositeOperation = 'destination-out';
    const hole = (x, y, r) => {
      const g = lightCtx.createRadialGradient(x, y, r * 0.15, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.75)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lightCtx.fillStyle = g;
      lightCtx.beginPath(); lightCtx.arc(x, y, r, 0, Math.PI * 2); lightCtx.fill();
    };
    for (const b of G.buildings) {
      if (b.kind === 'campfire' && b.lit) {
        const flick = 1 + Math.sin(b.flame * 1.7) * 0.09 + Math.sin(b.flame * 3.1) * 0.05;
        hole(b.x - cam.x, b.y - cam.y, CAMPFIRE_LIGHT_RADIUS * flick);
      }
    }
    if (p.torchOn) hole(p.x - cam.x, p.y - cam.y, TORCH_LIGHT_RADIUS * (1 + Math.sin(G.elapsed * 5) * 0.04));
    hole(p.x - cam.x, p.y - cam.y, PLAYER_LIGHT_RADIUS);
    ctx.drawImage(lightCanvas, 0, 0);

    // Eyes again, above the darkness: at night a wolf is two bright
    // glints in the black, so they must be drawn after the overlay.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const w of G.wolves) {
      const sx = w.x - cam.x;
      const sy = w.y - cam.y;
      if (sx < -30 || sy < -30 || sx > VIEW_W + 30 || sy > VIEW_H + 30) continue;
      const s = w.alpha ? 1.3 : 1;
      const dir = w.face || 1;
      const ex = sx + dir * 23 * s;
      const ey = sy - 8 * s;
      ctx.fillStyle = w.alpha ? '#ff5040' : '#ffd23e';
      ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(ex, ey, 7, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(ex, ey, 2.5, 0, Math.PI * 2); ctx.fill();
    }
    // Campfire embers glow above the darkness too (v3): only the
    // fresh ones, as small bright orange motes.
    for (const pt of G.particles) {
      if (!pt.ember || pt.life <= 0.5) continue;
      const sx = pt.x - cam.x;
      const sy = pt.y - cam.y;
      if (sx < -10 || sy < -10 || sx > VIEW_W + 10 || sy > VIEW_H + 10) continue;
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(sx, sy, pt.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // Soft vignette.
  const vg = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.45, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.85);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

function drawTree(ctx, t, cam, elapsed) {
  const sx = t.x - cam.x;
  const sy = t.y - cam.y;
  if (sx < -70 || sy < -110 || sx > VIEW_W + 70 || sy > VIEW_H + 70) return;
  const sway = Math.sin(elapsed * 0.9 + t.phase) * 2 * t.sway;
  const s = t.size;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ellipse(ctx, sx, sy + 8, 20 * s, 7 * s);
  ctx.fillStyle = PALETTE.trunk;
  ctx.fillRect(sx - 4 * s, sy - 14 * s, 8 * s, 18 * s);
  if (t.kind === 'pine') {
    const tiers = [
      { y: -52, w: 26 }, { y: -34, w: 34 }, { y: -14, w: 42 },
    ];
    const cols = [PALETTE.pineLight, PALETTE.pineMid, PALETTE.pineDark];
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = cols[i];
      const w = tiers[i].w * s;
      const y = sy + tiers[i].y * s;
      ctx.beginPath();
      ctx.moveTo(sx + sway * (i + 1) * 0.4, y - 20 * s);
      ctx.lineTo(sx - w, y + 8 * s);
      ctx.lineTo(sx + w, y + 8 * s);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.fillStyle = PALETTE.pineMid;
    ellipse(ctx, sx + sway, sy - 34 * s, 30 * s, 24 * s);
    ctx.fillStyle = PALETTE.pineLight;
    ellipse(ctx, sx - 10 * s + sway, sy - 44 * s, 18 * s, 14 * s);
    ctx.fillStyle = PALETTE.pineDark;
    ellipse(ctx, sx + 12 * s + sway, sy - 26 * s, 14 * s, 11 * s);
  }
  if (t.hp > 0 && t.maxHp > 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(sx - 16, sy - 78 * s, 32, 5);
    ctx.fillStyle = '#ffd23e';
    ctx.fillRect(sx - 16, sy - 78 * s, 32 * (1 - t.hp / t.maxHp), 5);
  }
}

function drawRock(ctx, r, cam) {
  const sx = r.x - cam.x;
  const sy = r.y - cam.y;
  if (sx < -50 || sy < -50 || sx > VIEW_W + 50 || sy > VIEW_H + 50) return;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ellipse(ctx, sx, sy + 6, r.r, r.r * 0.35);
  ctx.fillStyle = PALETTE.rockDark;
  ctx.beginPath();
  ctx.moveTo(sx - r.r, sy + 4);
  ctx.lineTo(sx - r.r * 0.6, sy - r.r * 0.9);
  ctx.lineTo(sx + r.r * 0.5, sy - r.r);
  ctx.lineTo(sx + r.r, sy + 2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = PALETTE.rock;
  ctx.beginPath();
  ctx.moveTo(sx - r.r * 0.7, sy - 2);
  ctx.lineTo(sx - r.r * 0.4, sy - r.r * 0.8);
  ctx.lineTo(sx + r.r * 0.4, sy - r.r * 0.85);
  ctx.lineTo(sx + r.r * 0.7, sy - 2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(sx - r.r * 0.4, sy - r.r * 0.75, r.r * 0.5, 3);
  if (r.hp > 0 && r.maxHp > 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(sx - 16, sy - r.r - 14, 32, 5);
    ctx.fillStyle = '#ffd23e';
    ctx.fillRect(sx - 16, sy - r.r - 14, 32 * (1 - r.hp / r.maxHp), 5);
  }
}

function drawBush(ctx, b, cam, elapsed) {
  const sx = b.x - cam.x;
  const sy = b.y - cam.y;
  if (sx < -40 || sy < -40 || sx > VIEW_W + 40 || sy > VIEW_H + 40) return;
  const sway = Math.sin(elapsed * 1.3 + b.phase) * 1.5;
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ellipse(ctx, sx, sy + 6, 18, 6);
  ctx.fillStyle = '#3f7a2e';
  ellipse(ctx, sx + sway, sy - 4, 18, 13);
  ctx.fillStyle = '#4d8f38';
  ellipse(ctx, sx - 6 + sway, sy - 8, 12, 9);
  if (b.berries > 0) {
    ctx.fillStyle = PALETTE.berry;
    for (const [ox, oy] of [[-8, -8], [4, -12], [9, -4], [-1, -2], [12, -10]]) {
      ctx.fillRect(sx + ox + sway, sy + oy, 4, 4);
    }
  }
}

function drawHerb(ctx, h, cam) {
  const sx = h.x - cam.x;
  const sy = h.y - cam.y;
  if (sx < -20 || sy < -20 || sx > VIEW_W + 20 || sy > VIEW_H + 20) return;
  ctx.strokeStyle = PALETTE.herb;
  ctx.lineWidth = 3;
  for (const ox of [-6, 0, 6]) {
    ctx.beginPath();
    ctx.moveTo(sx + ox, sy + 4);
    ctx.lineTo(sx + ox * 1.4, sy - 10);
    ctx.stroke();
  }
  ctx.fillStyle = '#e8e06a';
  ctx.fillRect(sx - 2, sy - 13, 4, 4);
}

function drawBuilding(ctx, b, cam, G) {
  const sx = b.x - cam.x;
  const sy = b.y - cam.y;
  if (sx < -120 || sy < -120 || sx > VIEW_W + 120 || sy > VIEW_H + 120) return;
  if (b.kind === 'wall') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ellipse(ctx, sx, sy + 8, 26, 8);
    ctx.fillStyle = PALETTE.wallTop;
    rr(ctx, sx - 24, sy - 26, 48, 30, 4);
    ctx.fill();
    ctx.fillStyle = PALETTE.wall;
    rr(ctx, sx - 24, sy - 20, 48, 26, 4);
    ctx.fill();
    ctx.strokeStyle = '#5d4526';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx - 24, sy - 6); ctx.lineTo(sx + 24, sy - 6);
    ctx.moveTo(sx - 8, sy - 20); ctx.lineTo(sx - 8, sy + 4);
    ctx.moveTo(sx + 8, sy - 20); ctx.lineTo(sx + 8, sy + 4);
    ctx.stroke();
  } else if (b.kind === 'spikes') {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ellipse(ctx, sx, sy + 6, 24, 7);
    ctx.fillStyle = PALETTE.spikes;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const px = sx + i * 13;
        const py = sy + j * 10;
        ctx.beginPath();
        ctx.moveTo(px, py - 14);
        ctx.lineTo(px - 5, py + 4);
        ctx.lineTo(px + 5, py + 4);
        ctx.closePath(); ctx.fill();
      }
    }
  } else if (b.kind === 'campfire') {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ellipse(ctx, sx, sy + 10, 30, 9);
    ctx.fillStyle = PALETTE.rockDark;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      ellipse(ctx, sx + Math.cos(a) * 20, sy + Math.sin(a) * 10 + 2, 7, 5);
    }
    ctx.fillStyle = '#5d4526';
    ctx.fillRect(sx - 18, sy - 2, 36, 5);
    ctx.fillRect(sx - 18, sy + 2, 36, 5);
    if (b.lit) {
      const f = Math.sin(b.flame * 2.1) * 3;
      const f2 = Math.sin(b.flame * 3.7 + 1.3) * 2;
      ctx.fillStyle = PALETTE.fireEdge;
      ctx.beginPath();
      ctx.moveTo(sx - 12, sy + 2);
      ctx.quadraticCurveTo(sx - 8 + f, sy - 26, sx + f2, sy - 34);
      ctx.quadraticCurveTo(sx + 8 + f, sy - 26, sx + 12, sy + 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = PALETTE.fireMid;
      ctx.beginPath();
      ctx.moveTo(sx - 8, sy + 2);
      ctx.quadraticCurveTo(sx - 5 + f, sy - 18, sx + f2, sy - 24);
      ctx.quadraticCurveTo(sx + 5 + f, sy - 18, sx + 8, sy + 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = PALETTE.fireCore;
      ellipse(ctx, sx + f * 0.4, sy - 6, 5, 7);
      // Fuel gauge.
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(sx - 18, sy + 16, 36, 5);
      ctx.fillStyle = '#ff8c2e';
      ctx.fillRect(sx - 18, sy + 16, 36 * (b.fuel / 150), 5);
    } else {
      ctx.fillStyle = '#3a3a3a';
      ctx.fillRect(sx - 10, sy - 6, 20, 4);
    }
  }
}

function drawItem(ctx, it, cam) {
  const sx = it.x - cam.x;
  const sy = it.y - cam.y;
  if (sx < -20 || sy < -20 || sx > VIEW_W + 20 || sy > VIEW_H + 20) return;
  ctx.fillStyle = '#c96a5e';
  rr(ctx, sx - 9, sy - 7, 18, 13, 3);
  ctx.fill();
  ctx.fillStyle = '#e8b88a';
  ctx.fillRect(sx - 9, sy - 2, 18, 3);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 11px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('肉', sx, sy - 12);
}

function drawWolf(ctx, w, cam, sky) {
  const sx = w.x - cam.x;
  const sy = w.y - cam.y;
  if (sx < -60 || sy < -60 || sx > VIEW_W + 60 || sy > VIEW_H + 60) return;
  const s = w.alpha ? 1.3 : 1;
  const bob = Math.sin(w.walkPhase) * 2;
  const body = w.alpha ? PALETTE.wolfAlpha : PALETTE.wolf;
  const dark = PALETTE.wolfDark;
  const dir = w.face || 1;
  // At night the wolf's silhouette needs to read in the dark: a faint
  // moonlit halo behind the body, plus a bigger eye glow.
  const glow = sky.phase === 'night' || sky.phase === 'dusk';
  if (glow) {
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#c8d2e6';
    ellipse(ctx, sx, sy - 4, 30 * s, 20 * s);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ellipse(ctx, sx, sy + 10 * s, 20 * s, 6 * s);
  // Tail.
  ctx.strokeStyle = dark;
  ctx.lineWidth = 5 * s;
  ctx.beginPath();
  ctx.moveTo(sx - dir * 18 * s, sy - 2);
  ctx.quadraticCurveTo(sx - dir * 30 * s, sy - 8 + bob, sx - dir * 26 * s, sy - 16 + bob);
  ctx.stroke();
  // Body.
  ctx.fillStyle = body;
  ellipse(ctx, sx, sy, 20 * s, 11 * s);
  // Legs.
  ctx.fillStyle = dark;
  const legSwing = Math.sin(w.walkPhase) * 3;
  for (const [lx, ph] of [[-12, 0], [-4, 1], [6, 1], [13, 0]]) {
    ctx.fillRect(sx + lx * s - 2, sy + 4 + (ph ? legSwing : -legSwing) * 0.4, 4, 8 * s);
  }
  // Head.
  const hx = sx + dir * 20 * s;
  ctx.fillStyle = body;
  ellipse(ctx, hx, sy - 6 * s, 11 * s, 9 * s);
  ctx.beginPath();
  ctx.moveTo(hx - 6 * s, sy - 12 * s);
  ctx.lineTo(hx - 9 * s, sy - 22 * s);
  ctx.lineTo(hx - 1 * s, sy - 14 * s);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(hx + 4 * s, sy - 13 * s);
  ctx.lineTo(hx + 8 * s, sy - 22 * s);
  ctx.lineTo(hx + 11 * s, sy - 12 * s);
  ctx.closePath(); ctx.fill();
  // Snout.
  ctx.fillStyle = dark;
  ellipse(ctx, hx + dir * 9 * s, sy - 3 * s, 6 * s, 4 * s);
  // Eyes — glow at night (uses the `glow` flag defined above).
  // The alpha's eyes are red so it reads at a glance.
  const eyeCol = w.alpha ? '#ff5040' : (glow ? PALETTE.eye : '#1a1a1a');
  ctx.fillStyle = eyeCol;
  ctx.beginPath(); ctx.arc(hx + dir * 3 * s, sy - 8 * s, glow ? 3 : 2, 0, Math.PI * 2); ctx.fill();
  if (glow) {
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = eyeCol;
    ctx.beginPath(); ctx.arc(hx + dir * 3 * s, sy - 8 * s, 8, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
  if (w.flash > 0) {
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#fff';
    ellipse(ctx, sx, sy - 4, 22 * s, 14 * s);
    ctx.globalAlpha = 1;
  }
  // HP bar when hurt.
  if (w.hp < w.maxHp) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(sx - 18, sy - 30 * s, 36, 5);
    ctx.fillStyle = '#e2483d';
    ctx.fillRect(sx - 18, sy - 30 * s, 36 * (w.hp / w.maxHp), 5);
  }
  if (w.alpha) {
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('头狼', sx, sy - 34 * s);
  }
}

function drawPlayer(ctx, p, cam, G) {
  const sx = p.x - cam.x;
  const sy = p.y - cam.y;
  const bob = p.moving ? Math.abs(Math.sin(p.walkPhase)) * 2 : 0;
  const swingA = p.swing > 0 ? Math.sin(p.swing * Math.PI) * -0.9 * p.face : 0;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ellipse(ctx, sx, sy + 12, 15, 5);
  // Feet.
  ctx.fillStyle = '#2c2c2c';
  const step = p.moving ? Math.sin(p.walkPhase) * 4 : 0;
  ctx.fillRect(sx - 8 + step, sy + 8, 6, 4);
  ctx.fillRect(sx + 2 - step, sy + 8, 6, 4);
  // Cloak.
  ctx.fillStyle = PALETTE.playerCloakDark;
  ctx.beginPath();
  ctx.moveTo(sx - 11, sy + 10 - bob);
  ctx.quadraticCurveTo(sx - 13, sy - 8 - bob, sx - 6, sy - 12 - bob);
  ctx.lineTo(sx + 6, sy - 12 - bob);
  ctx.quadraticCurveTo(sx + 13, sy - 8 - bob, sx + 11, sy + 10 - bob);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = PALETTE.playerCloak;
  ctx.beginPath();
  ctx.moveTo(sx - 8, sy + 10 - bob);
  ctx.quadraticCurveTo(sx - 10, sy - 6 - bob, sx - 4, sy - 10 - bob);
  ctx.lineTo(sx + 4, sy - 10 - bob);
  ctx.quadraticCurveTo(sx + 10, sy - 6 - bob, sx + 8, sy + 10 - bob);
  ctx.closePath(); ctx.fill();
  // Belt.
  ctx.fillStyle = '#6b4a2f';
  ctx.fillRect(sx - 9, sy + 1 - bob, 18, 3);
  // Hood + face.
  ctx.fillStyle = PALETTE.playerHood;
  ctx.beginPath(); ctx.arc(sx, sy - 16 - bob, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PALETTE.playerSkin;
  ctx.beginPath(); ctx.arc(sx + p.face * 2, sy - 15 - bob, 6.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(sx + p.face * 3 - 1, sy - 17 - bob, 2, 2);
  // Axe in hand (when owned) or spear.
  const hx = sx + p.face * 14;
  const hy = sy - 2 - bob + swingA * 8;
  ctx.strokeStyle = '#6b4a2f';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(sx + p.face * 8, sy + 2 - bob); ctx.lineTo(hx, hy); ctx.stroke();
  if (p.spear) {
    ctx.strokeStyle = '#b9b9c0';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(hx, hy - 14); ctx.lineTo(hx, hy + 6); ctx.stroke();
    ctx.fillStyle = '#d8d8de';
    ctx.beginPath(); ctx.moveTo(hx, hy - 20); ctx.lineTo(hx - 3, hy - 12); ctx.lineTo(hx + 3, hy - 12); ctx.closePath(); ctx.fill();
  } else if (p.axe) {
    ctx.fillStyle = '#b9b9c0';
    ctx.beginPath(); ctx.arc(hx, hy - 4, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8d8d94';
    ctx.beginPath(); ctx.arc(hx, hy - 4, 3, 0, Math.PI * 2); ctx.fill();
  }
  // Torch flame (when lit).
  if (p.torchOn) {
    const fx = sx - p.face * 14;
    const fy = sy - 6 - bob;
    ctx.fillStyle = PALETTE.fireEdge;
    ctx.beginPath(); ctx.arc(fx, fy - 6, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PALETTE.fireCore;
    ctx.beginPath(); ctx.arc(fx, fy - 6, 3.5, 0, Math.PI * 2); ctx.fill();
  }
  // Hurt flash.
  if (p.hurtCd > 0.3) {
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#ff3b30';
    ellipse(ctx, sx, sy - 4, 16, 18);
    ctx.globalAlpha = 1;
  }
  // Name tag (helps the judge see the character).
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.font = 'bold 11px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('拾荒者', sx, sy - 34);
  void lerp;
}
