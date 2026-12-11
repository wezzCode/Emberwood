// Scoring (v3): every good deed is worth points, and the night's
// tally shows where they came from. Kill streaks double the kill
// score from the third consecutive kill; one bite resets the streak.

import { SCORE } from './config.js';

// Add n points, tracked by kind for the night tally, with a gold
// "+N" floater at (x, y). kind is 'kill' | 'gather' | 'craft' | 'build'
// or null (night bonuses, which the tally computes separately).
export function addScore(G, n, kind, x, y, label) {
  if (!n) return;
  G.score = (G.score || 0) + n;
  G.nightScore = (G.nightScore || 0) + n;
  if (kind && G.nightBreak) G.nightBreak[kind] = (G.nightBreak[kind] || 0) + n;
  const text = label ? `+${n} ${label}` : `+${n}`;
  G.floaters.push({ x, y: y - 44, text, life: 1, color: '#ffd23e' });
}

// Score a wolf kill, with the streak multiplier. Call once per kill,
// from whichever path killed it (player attack or spike trap).
export function scoreKill(G, wolf) {
  G.streak = (G.streak || 0) + 1;
  G.nightKills = (G.nightKills || 0) + 1;
  const base = wolf.alpha ? SCORE.alpha : SCORE.wolf;
  const mult = G.streak >= 3 ? 2 : 1;
  addScore(G, base * mult, 'kill', wolf.x, wolf.y, mult > 1 ? '×2连击' : '');
}

// Build the night-end tally at dawn (nights 1-5; the 5th night's tally shows on the win screen), award the night
// bonuses, and reset the night's counters. Returns the tally or null.
export function endNight(G, night) {
  const b = G.nightBreak || { kill: 0, gather: 0, craft: 0, build: 0 };
  const flawless = !G.nightDamage;
  const bonus = SCORE.nightSurvive + (flawless ? SCORE.flawlessNight : 0);
  G.score = (G.score || 0) + bonus;
  const kills = G.nightKills || 0;
  const lines = [
    { label: `击杀 ×${kills}`, value: b.kill },
    { label: '采集', value: b.gather },
    { label: '制作', value: b.craft },
    { label: '建造', value: b.build },
    { label: '无伤奖励', value: flawless ? SCORE.flawlessNight : 0 },
    { label: '过夜', value: SCORE.nightSurvive },
  ];
  const total = b.kill + b.gather + b.craft + b.build + bonus;
  const tally = { night, lines, total, until: G.elapsed + 6 };
  G.tally = tally;
  G.nightScore = 0;
  G.nightBreak = { kill: 0, gather: 0, craft: 0, build: 0 };
  G.nightKills = 0;
  G.streak = 0;
  G.nightDamage = false;
  G.floaters.push({
    x: G.player.x, y: G.player.y - 44,
    text: `过夜 +${bonus}`, life: 1.4, color: '#ffd23e',
  });
  return tally;
}
