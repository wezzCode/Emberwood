// HUD and screens: survival bars, day clock, inventory, hotbar, toasts,
// build bar, craft menu, title / pause / game-over / victory overlays.
// drawHud records the clickable rects of the current frame into
// G.clickables so main.js can hit-test mouse clicks.

import { VIEW_W, VIEW_H, PALETTE } from './config.js';
import { clamp, dist } from './random.js';
import { skyState, clockLabel } from './world.js';
import { RECIPES, costText, canCraft } from './crafting.js';
import { BUILDINGS, buildCostText, canAfford } from './building.js';

function panel(ctx, x, y, w, h, alpha) {
  ctx.fillStyle = alpha ? `rgba(16, 24, 14, ${alpha})` : PALETTE.hudPanel;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(242, 230, 201, 0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function bar(ctx, x, y, w, h, frac, color, label, value) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x + 1, y + 1, Math.max(0, (w - 2) * clamp(frac, 0, 1)), h - 2, 3);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(label, x + 6, y + h - 4);
  ctx.textAlign = 'right';
  ctx.fillText(String(Math.ceil(value)), x + w - 6, y + h - 4);
  ctx.textAlign = 'left';
}

export function drawHud(G, ctx) {
  const p = G.player;
  G.clickables = [];
  const sky = skyState(G.time);

  if (G.state === 'title') {
    drawTitle(G, ctx);
    return;
  }

  // ---- Top-left: survival bars. HP changes color with its value:
  // green while healthy, amber when hurt, red only when critical.
  panel(ctx, 14, 14, 244, 96, 0.82);
  const hpColor = p.hp > 50 ? PALETTE.hpGreen : p.hp >= 25 ? PALETTE.hpAmber : PALETTE.hp;
  bar(ctx, 26, 26, 220, 20, p.hp / 100, hpColor, '生命', p.hp);
  bar(ctx, 26, 52, 220, 20, p.hunger / 100, PALETTE.hunger, '饱食', p.hunger);
  bar(ctx, 26, 78, 220, 20, p.warmth / 100, PALETTE.warmth, '体温', p.warmth);

  // ---- Top-center: day + clock arc.
  panel(ctx, VIEW_W / 2 - 150, 14, 300, 64, 0.82);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`第 ${G.day} 天 / 共 5 天`, VIEW_W / 2, 36);
  // Sun/moon arc.
  const cx = VIEW_W / 2;
  const cy = 66;
  ctx.strokeStyle = 'rgba(242,230,201,0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 26, Math.PI, 0);
  ctx.stroke();
  const a = Math.PI * (1 - sky.sunArc);
  const sx = cx + Math.cos(a) * 26;
  const sy = cy - Math.sin(a) * 26;
  if (sky.phase === 'night') {
    ctx.fillStyle = '#e8eef2';
    ctx.beginPath(); ctx.arc(sx, sy, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#b8c4cc';
    ctx.beginPath(); ctx.arc(sx - 2, sy - 1, 2, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = sky.phase === 'dusk' ? '#ff8c2e' : '#ffd23e';
    ctx.beginPath(); ctx.arc(sx, sy, 8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = PALETTE.hudMuted;
  ctx.font = '13px monospace';
  ctx.fillText(clockLabel(G.time) + (sky.phase === 'night' ? ' · 夜' : sky.phase === 'dusk' ? ' · 黄昏' : sky.phase === 'dawn' ? ' · 黎明' : ' · 白天'), cx, 74);

  // Current tutorial objective (day 1 only): one line, no popups.
  let curObjective = null;
  if (G.state === 'play' && G.day === 1 && G.objectives) {
    for (const o of G.objectives) {
      if (!o.done(G)) { curObjective = o; break; }
    }
  }

  // Wolf warning. The alpha gets its own banner.
  // During a wave warning the banner takes this slot instead.
  const waveWarn = G.wave && G.wave.phase === 'warn';
  if (waveWarn) {
    const pulse = 0.6 + 0.4 * Math.sin(G.elapsed * 6);
    ctx.fillStyle = `rgba(255, 80, 60, ${pulse})`;
    ctx.font = 'bold 16px monospace';
    const wv = G.wave;
    const alphaWave = wv.alphaNight && wv.index === wv.total - 1;
    ctx.fillText(
      `⚠ 第 ${wv.index + 1} 波来袭！${alphaWave ? '头狼在里面！' : ''}`,
      VIEW_W / 2, curObjective ? 134 : 112,
    );
  } else if (G.wolves.length > 0) {
    const pulse = 0.6 + 0.4 * Math.sin(G.elapsed * 6);
    ctx.fillStyle = `rgba(255, 80, 60, ${pulse})`;
    ctx.font = 'bold 16px monospace';
    const hasAlpha = G.wolves.some((w) => w.alpha);
    ctx.fillText(
      hasAlpha ? '⚠ 头狼来了！皮厚、咬人更疼' : `⚠ 狼群 ${G.wolves.length} 只正在接近！`,
      VIEW_W / 2, curObjective ? 134 : 112,
    );
  }
  if (curObjective) {
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`▸ ${curObjective.text}`, VIEW_W / 2, 112);
    ctx.textAlign = 'left';
  }

  // Wave progress under the clock (night only, v3).
  if (sky.phase === 'night' && G.wave) {
    ctx.fillStyle = '#ffd23e';
    ctx.font = '13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`第 ${G.wave.index + 1} / ${G.wave.total} 波`, VIEW_W / 2, 90);
    ctx.textAlign = 'left';
  }

  // ---- Top-right: gathered resources.
  const res = [
    ['木', p.wood], ['石', p.stone], ['纤', p.fiber],
    ['莓', p.berry], ['药', p.herb], ['肉', p.meat + p.cooked],
  ];
  panel(ctx, VIEW_W - 258, 14, 244, 40, 0.82);
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'left';
  let rx = VIEW_W - 246;
  for (const [label, n] of res) {
    ctx.fillStyle = n > 0 ? PALETTE.hudText : PALETTE.hudMuted;
    ctx.fillText(`${label}${n}`, rx, 40);
    rx += 40;
  }
  // Score line under the resource panel (v3).
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(`得分 ${G.score || 0}`, VIEW_W - 246, 66);

  // ---- Bottom-center: hotbar (5 slots).
  const slotW = 58;
  const slotH = 58;
  const hx0 = VIEW_W / 2 - (slotW * 5 + 8 * 4) / 2;
  const hy0 = VIEW_H - slotH - 14;
  // usable mirrors eatItem's refusals (as the bandage slot already
  // did): a berry at full hunger and cooked meat at full hunger and
  // hp do nothing when pressed, so their slots must not light up.
  const slots = [
    { key: '1', icon: '莓', name: '浆果', n: p.berry, usable: p.berry > 0 && p.hunger < 100 },
    { key: '2', icon: '肉', name: '烤肉', n: p.cooked, usable: p.cooked > 0 && (p.hunger < 100 || p.hp < 100) },
    { key: '3', icon: '绷', name: '绷带', n: p.bandage, usable: p.bandage > 0 && p.hp < 100 },
    { key: '4', icon: '火', name: '火把', n: p.torch ? 1 : 0, on: p.torchOn, usable: p.torch },
    { key: '5', icon: '矛', name: '长矛', n: p.spear ? 1 : 0, on: false, usable: p.spear },
  ];
  slots.forEach((s, i) => {
    const x = hx0 + i * (slotW + 8);
    ctx.fillStyle = s.on ? 'rgba(255, 210, 62, 0.25)' : PALETTE.hudPanel;
    ctx.beginPath();
    ctx.roundRect(x, hy0, slotW, slotH, 6);
    ctx.fill();
    ctx.strokeStyle = s.usable ? 'rgba(242,230,201,0.55)' : 'rgba(242,230,201,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = s.usable || s.on ? PALETTE.hudText : PALETTE.hudMuted;
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(s.icon, x + slotW / 2, hy0 + 26);
    ctx.font = '11px monospace';
    ctx.fillText(s.name + (s.n > 1 ? ` ×${s.n}` : s.n === 1 && (s.key === '4' || s.key === '5') ? ' ✓' : s.n === 1 ? ' ×1' : ''), x + slotW / 2, hy0 + 44);
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(s.key, x + 5, hy0 + 12);
  });
  ctx.textAlign = 'left';

  // ---- Bottom-left: toasts.
  ctx.font = '13px monospace';
  let ty = VIEW_H - 30;
  for (let i = G.toasts.length - 1; i >= 0; i--) {
    const t = G.toasts[i];
    ctx.globalAlpha = clamp(t.life / 1.5, 0, 1);
    ctx.fillStyle = '#1a2416';
    ctx.fillText(t.text, 17, ty + 1);
    ctx.fillStyle = PALETTE.hudText;
    ctx.fillText(t.text, 16, ty);
    ty -= 20;
  }
  ctx.globalAlpha = 1;

  // ---- Bottom-right: controls hint.
  ctx.fillStyle = PALETTE.hudMuted;
  ctx.font = '12px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('WASD 移动 · 点击 采集/攻击 · E 制作 · B 建造 · P 暂停 · M 静音', VIEW_W - 16, VIEW_H - 16);
  ctx.textAlign = 'left';

  // ---- Low-stat warnings.
  const warns = [];
  if (p.hp < 25) warns.push('生命危急！');
  else if (p.hunger < 20) warns.push('快饿坏了，吃点东西！');
  else if (p.warmth < 20) warns.push('快冻僵了，靠近营火！');
  if (warns.length) {
    const pulse = 0.6 + 0.4 * Math.sin(G.elapsed * 7);
    ctx.fillStyle = `rgba(255, 80, 60, ${pulse})`;
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(warns[0], VIEW_W / 2, 160);
    ctx.textAlign = 'left';
  }

  // ---- Off-screen wolf arrows (nearest 2 only).
  drawThreatArrows(G, ctx);

  // ---- Incoming-wave arrows: one per spawn direction, ×N when a
  // direction carries more than one wolf (v3).
  drawIncomingArrows(G, ctx);

  
  // ---- Build bar.
  if (G.buildMode) drawBuildBar(G, ctx);

  // ---- Craft menu.
  if (G.craftOpen) drawCraftMenu(G, ctx);

  // ---- Damage flash.
  if (G.flash > 0) {
    ctx.fillStyle = `rgba(255, 40, 30, ${G.flash * 0.45})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  // ---- Danger vignette: a wolf is close by, or HP is critical.
  // Red stays for danger only, so a red edge reads at a glance.
  let nearestWolf = Infinity;
  for (const w of G.wolves) nearestWolf = Math.min(nearestWolf, dist(w.x, w.y, p.x, p.y));
  if (nearestWolf < 120 || p.hp < 30) {
    const pulse = 0.5 + 0.5 * Math.sin(G.elapsed * 6);
    const strength = 0.15 + 0.15 * pulse;
    const dv = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.35, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.78);
    dv.addColorStop(0, 'rgba(255, 40, 30, 0)');
    dv.addColorStop(1, `rgba(255, 40, 30, ${strength.toFixed(3)})`);
    ctx.fillStyle = dv;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  // ---- Pause / end screens.
  if (G.state === 'over') drawEndScreen(G, ctx, false);
  else if (G.state === 'win') drawEndScreen(G, ctx, true);
  else if (G.paused) {
    ctx.fillStyle = 'rgba(8, 12, 8, 0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = 'bold 44px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('已暂停', VIEW_W / 2, VIEW_H / 2 - 10);
    ctx.font = '16px monospace';
    ctx.fillText('按 P 继续 · 按 R 重新开始', VIEW_W / 2, VIEW_H / 2 + 30);
    ctx.textAlign = 'left';
  }

  // ---- Night-end tally panel (v3): 6 seconds, then it fades away.
  // On the win screen the 5th night's tally still shows — below the
  // victory text, so it never covers it.
  if (G.tally && (G.state === 'play' || G.state === 'win')) {
    drawTally(G, ctx, G.state === 'win' ? 430 : 150);
  }
}

// Off-screen wolves point at the screen edge: project each wolf's
// offset from the screen center onto the frame (clamped to a margin),
// nearest two only. Drawn in screen space, above the world.
function drawThreatArrows(G, ctx) {
  const p = G.player;
  const margin = 40;
  const hw = VIEW_W / 2;
  const hh = VIEW_H / 2;
  const off = [];
  for (const w of G.wolves) {
    const sx = w.x - G.cam.x;
    const sy = w.y - G.cam.y;
    if (sx > -20 && sx < VIEW_W + 20 && sy > -20 && sy < VIEW_H + 20) continue;
    off.push({ w, sx, sy, d: dist(w.x, w.y, p.x, p.y) });
  }
  off.sort((a, b) => a.d - b.d);
  G._threatArrows = 0;
  for (const o of off.slice(0, 2)) {
    const dx = o.sx - hw;
    const dy = o.sy - hh;
    const t = Math.min(
      (hw - margin) / Math.max(Math.abs(dx), 1),
      (hh - margin) / Math.max(Math.abs(dy), 1),
    );
    const ax = hw + dx * t;
    const ay = hh + dy * t;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.globalAlpha = clamp(1.15 - o.d / 900, 0.4, 1);
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.fillStyle = '#ff5040';
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(-10, -10);
    ctx.lineTo(-10, 10);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    G._threatArrows += 1;
  }
}

// Incoming-wave arrows (v3): while a wave warns, each spawn direction
// gets one edge arrow — same projection math as drawThreatArrows, so an
// arrow lands on the frame edge in the direction the wolves come from.
// Spawn points sharing a 45-degree sector merge into one arrow with
// a ×N count. Disappears the moment the wave spawns.
function drawIncomingArrows(G, ctx) {
  const wv = G.wave;
  G._incomingArrows = 0;
  if (!wv || wv.phase !== 'warn' || !wv.incoming || wv.incoming.length === 0) return;
  const margin = 40;
  const hw = VIEW_W / 2;
  const hh = VIEW_H / 2;
  // Group spawn points into 8 sectors around the screen center.
  const sectors = new Map();
  for (const pt of wv.incoming) {
    const sx = pt.x - G.cam.x;
    const sy = pt.y - G.cam.y;
    const ang = Math.atan2(sy - hh, sx - hw);
    const key = Math.round(ang / (Math.PI / 4));
    if (!sectors.has(key)) sectors.set(key, { sx, sy, n: 0 });
    sectors.get(key).n += 1;
  }
  for (const { sx, sy, n } of sectors.values()) {
    const dx = sx - hw;
    const dy = sy - hh;
    const t = Math.min(
      (hw - margin) / Math.max(Math.abs(dx), 1),
      (hh - margin) / Math.max(Math.abs(dy), 1),
    );
    const ax = hw + dx * t;
    const ay = hh + dy * t;
    const ang = Math.atan2(dy, dx);
    const pulse = 0.6 + 0.4 * Math.sin(G.elapsed * 6);
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.fillStyle = '#ff5040';
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-11, -11);
    ctx.lineTo(-11, 11);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    if (n > 1) {
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#ff5040';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`×${n}`, ax, ay - 16);
      ctx.restore();
    }
    G._incomingArrows += 1;
  }
}

// Night-end tally (v3): the night's score broken down, center screen.
// Never pauses the game; fades out after 6 seconds (main.js clears it).
function drawTally(G, ctx, y = 150) {
  const t = G.tally;
  const fade = clamp(t.until - G.elapsed, 0, 1);
  const w = 440;
  const h = 56 + t.lines.length * 24 + 40;
  const x = VIEW_W / 2 - w / 2;
  ctx.save();
  ctx.globalAlpha = fade;
  panel(ctx, x, y, w, h, 0.92);
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 19px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`第 ${t.night} 夜结算`, VIEW_W / 2, y + 32);
  ctx.font = '15px monospace';
  let ly = y + 62;
  for (const ln of t.lines) {
    ctx.fillStyle = PALETTE.hudText;
    ctx.textAlign = 'left';
    ctx.fillText(ln.label, x + 24, ly);
    ctx.textAlign = 'right';
    ctx.fillText(`+${ln.value}`, x + w - 24, ly);
    ly += 24;
  }
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'left';
  ctx.fillText('本夜总分', x + 24, ly + 8);
  ctx.textAlign = 'right';
  ctx.fillText(`${t.total}`, x + w - 24, ly + 8);
  ctx.restore();
  ctx.textAlign = 'left';
}

function drawBuildBar(G, ctx) {
  const w = 560;
  const h = 84;
  const x = VIEW_W / 2 - w / 2;
  const y = VIEW_H - 172;
  panel(ctx, x, y, w, h, 0.92);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = 'bold 14px monospace';
  ctx.fillText('建造模式：点选建筑，再点地面放置（B / Esc 退出）', x + 14, y + 22);
  BUILDINGS.forEach((b, i) => {
    const bx = x + 14 + i * 178;
    const by = y + 32;
    const sel = G.buildSel === i;
    const afford = canAfford(G, b);
    ctx.fillStyle = sel ? 'rgba(255, 210, 62, 0.25)' : 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.roundRect(bx, by, 168, 42, 6);
    ctx.fill();
    ctx.strokeStyle = sel ? '#ffd23e' : 'rgba(242,230,201,0.3)';
    ctx.stroke();
    ctx.fillStyle = afford ? PALETTE.hudText : PALETTE.hudMuted;
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`${b.icon} ${b.name}`, bx + 8, by + 18);
    ctx.font = '12px monospace';
    ctx.fillText(buildCostText(b), bx + 8, by + 34);
    G.clickables.push({ x: bx, y: by, w: 168, h: 42, action: `buildsel:${i}` });
  });
}

function drawCraftMenu(G, ctx) {
  const w = 560;
  const rowH = 58;
  const h = 64 + RECIPES.length * (rowH + 8) + 16;
  const x = VIEW_W / 2 - w / 2;
  const y = VIEW_H / 2 - h / 2;
  ctx.fillStyle = 'rgba(8, 12, 8, 0.5)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(ctx, x, y, w, h, 0.95);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = 'bold 19px monospace';
  ctx.fillText('制作（E 关闭）', x + 18, y + 34);
  ctx.fillStyle = PALETTE.hudMuted;
  ctx.font = '12px monospace';
  ctx.fillText('木头既是燃料也是建材，想好再花。', x + 200, y + 33);
  RECIPES.forEach((r, i) => {
    const ry = y + 52 + i * (rowH + 8);
    const ok = canCraft(G, r);
    const owned = r.once && G.player[r.id];
    ctx.fillStyle = ok ? 'rgba(168, 224, 138, 0.14)' : 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.roundRect(x + 16, ry, w - 32, rowH, 6);
    ctx.fill();
    ctx.strokeStyle = ok ? 'rgba(168,224,138,0.6)' : 'rgba(242,230,201,0.2)';
    ctx.stroke();
    ctx.fillStyle = owned ? PALETTE.hudMuted : PALETTE.hudText;
    ctx.font = 'bold 16px monospace';
    ctx.fillText(`${r.icon} ${r.name}${owned ? '（已拥有）' : ''}`, x + 28, ry + 24);
    ctx.font = '12px monospace';
    ctx.fillStyle = PALETTE.hudMuted;
    ctx.fillText(r.desc, x + 28, ry + 44);
    ctx.textAlign = 'right';
    ctx.fillStyle = ok ? '#a8e08a' : '#ff9d8a';
    ctx.font = 'bold 13px monospace';
    ctx.fillText(costText(r), x + w - 28, ry + 24);
    ctx.textAlign = 'left';
    if (ok) G.clickables.push({ x: x + 16, y: ry, w: w - 32, h: rowH, action: `craft:${r.id}` });
  });
  // Close button.
  const cx = x + w - 40;
  const cy = y + 12;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath(); ctx.roundRect(cx, cy, 26, 26, 4); ctx.fill();
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('✕', cx + 13, cy + 19);
  ctx.textAlign = 'left';
  G.clickables.push({ x: cx, y: cy, w: 26, h: 26, action: 'closeCraft' });
}

function drawTitle(G, ctx) {
  ctx.fillStyle = '#0e1a0c';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // Faint forest silhouette.
  ctx.fillStyle = '#16290f';
  for (let i = 0; i < 24; i++) {
    const tx = 20 + i * 54;
    const th = 120 + ((i * 37) % 90);
    ctx.beginPath();
    ctx.moveTo(tx, VIEW_H);
    ctx.lineTo(tx + 27, VIEW_H - th);
    ctx.lineTo(tx + 54, VIEW_H);
    ctx.closePath();
    ctx.fill();
  }
  // Fire glow.
  const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H - 180, 10, VIEW_W / 2, VIEW_H - 180, 260);
  g.addColorStop(0, 'rgba(255, 140, 46, 0.5)');
  g.addColorStop(1, 'rgba(255, 140, 46, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 84px monospace';
  ctx.fillText('余 烬 林', VIEW_W / 2, 210);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = 'bold 22px monospace';
  ctx.fillText('E M B E R W O O D', VIEW_W / 2, 248);
  ctx.fillStyle = PALETTE.hudMuted;
  ctx.font = '16px monospace';
  ctx.fillText('独自流落在松林山谷的拾荒者，活过 5 个夜晚。', VIEW_W / 2, 292);
  ctx.fillText('白天采集、制作、建造；夜里守火，狼群逐夜变多。', VIEW_W / 2, 320);

  panel(ctx, VIEW_W / 2 - 260, 352, 520, 128, 0.85);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = '15px monospace';
  ctx.fillText('WASD / 方向键 — 移动', VIEW_W / 2, 384);
  ctx.fillText('鼠标点击 — 砍树 / 采石 / 攻击', VIEW_W / 2, 410);
  ctx.fillText('E — 制作（石斧 / 火把 / 长矛 / 绷带 / 烤肉）', VIEW_W / 2, 436);
  ctx.fillText('B — 建造（营火 / 木墙 / 尖刺）· 1–5 — 使用物品', VIEW_W / 2, 462);

  const pulse = 0.65 + 0.35 * Math.sin(G.elapsed * 3);
  ctx.fillStyle = `rgba(255, 210, 62, ${pulse})`;
  ctx.font = 'bold 26px monospace';
  ctx.fillText('▶  点击开始，或按 Enter', VIEW_W / 2, 552);
  ctx.fillStyle = PALETTE.hudMuted;
  ctx.font = '13px monospace';
  ctx.fillText('夜里离营火太远会冻伤，饿着肚子也会掉血——先做石斧，再点营火。', VIEW_W / 2, 592);
  ctx.textAlign = 'left';
  G.clickables.push({ x: 0, y: 0, w: VIEW_W, h: VIEW_H, action: 'start' });
}

function drawEndScreen(G, ctx, win) {
  ctx.fillStyle = win ? 'rgba(20, 40, 16, 0.45)' : 'rgba(30, 8, 6, 0.72)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = win ? '#ffd23e' : '#ff6b5e';
  ctx.font = 'bold 52px monospace';
  ctx.fillText(win ? '活过了 5 个夜晚！' : '你倒下了……', VIEW_W / 2, 250);
  ctx.fillStyle = PALETTE.hudText;
  ctx.font = '17px monospace';
  if (win) ctx.fillText('黎明升起，余烬未熄。山谷记住了这个拾荒者的名字。', VIEW_W / 2, 296);
  else ctx.fillText(`在第 ${G.day} 天的夜里，寒冷与狼群带走了你。`, VIEW_W / 2, 296);
  ctx.font = '15px monospace';
  ctx.fillStyle = PALETTE.hudMuted;
  const s = G.stats;
  ctx.fillText(`采集 ${s.gathered} 份资源 · 制作 ${s.crafted} 件 · 建造 ${s.built} 座 · 击败 ${s.wolvesSlain} 只狼`, VIEW_W / 2, 340);
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(`总分 ${G.score || 0}`, VIEW_W / 2, 368);
  const pulse = 0.65 + 0.35 * Math.sin(G.elapsed * 3);
  ctx.fillStyle = `rgba(255, 210, 62, ${pulse})`;
  ctx.font = 'bold 22px monospace';
  ctx.fillText('按 R 重新开始', VIEW_W / 2, 400);
  ctx.textAlign = 'left';
  G.clickables.push({ x: 0, y: 0, w: VIEW_W, h: VIEW_H, action: 'restart' });
}
