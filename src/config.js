// Emberwood 《余烬林》— all tuning numbers and palettes in one place.
// Nothing here touches the DOM or the network.

export const VIEW_W = 1280;
export const VIEW_H = 720;
export const WORLD_W = 2560;
export const WORLD_H = 1920;
export const TILE = 64;

// One full day (dawn -> night -> dawn) in seconds of play.
export const DAY_LENGTH = 90;
// Day-phase boundaries as fractions of a day: 0 = 06:00 dawn.
export const DUSK_START = 0.66;
export const NIGHT_START = 0.78;
export const DAWN_START = 0.97;
export const WIN_DAY = 5;

export const PLAYER_SPEED = 195;
export const PLAYER_RADIUS = 16;
export const GATHER_RANGE = 86;
export const ATTACK_RANGE = 92;

export const WOLF_BASE_SPEED = 118;
export const WOLF_ALPHA_SPEED = 132;
export const WOLF_BITE_DAMAGE = 9;
export const WOLF_ALPHA_BITE_DAMAGE = 13;
export const WOLF_BITE_COOLDOWN = 1.1;

// Survival drains (per second).
export const HUNGER_DRAIN = 0.45;
export const WARMTH_NIGHT_DRAIN = 2.6;
export const WARMTH_NIGHT_DRAIN_TORCH = 1.3;
export const WARMTH_FIRE_REGEN = 9;
export const WARMTH_DAY_REGEN = 1.2;
export const HP_DRAIN_STARVING = 2.0;
export const HP_DRAIN_FREEZING = 2.4;
export const HP_REGEN = 0.9;

// Gathering: hits needed. Axe cuts every node faster.
export const HITS_TREE_HAND = 3;
export const HITS_TREE_AXE = 2;
export const HITS_ROCK_HAND = 4;
export const HITS_ROCK_AXE = 2;
export const HITS_BUSH = 1;
export const HITS_HERB = 1;

// Yields.
export const YIELD_WOOD = 2;
export const YIELD_STONE = 2;
export const YIELD_BERRIES = 3;
export const YIELD_FIBER = 1;
export const YIELD_HERB = 1;
export const YIELD_MEAT = 2;

export const CAMPFIRE_FUEL_MAX = 150;
export const CAMPFIRE_LIGHT_RADIUS = 185;
export const CAMPFIRE_WARM_RADIUS = 210;
export const TORCH_LIGHT_RADIUS = 105;
export const PLAYER_LIGHT_RADIUS = 55;

// Night waves (v3): waves per night, indexed by night number.
export const WAVES_PER_NIGHT = [0, 2, 2, 3, 3, 4];
export const WAVE_TIMEOUT = 25; // seconds a wave may linger before the next warns
export const WAVE_WARN = 3; // seconds of warning before a wave spawns
export const WAVE_GAP = 6; // seconds after a wave clears before the next warns
export const MAX_LIVE_WOLVES = 8; // live-wolf cap; overflow waits in the queue

// Scoring (v3): points for everything the player does well.
export const SCORE = {
  gatherWood: 2, gatherStone: 2, gatherBerry: 1, gatherFiber: 1, gatherHerb: 1,
  craft: 15, build: 20,
  wolf: 50, alpha: 150,
  nightSurvive: 100, // one night survived
  flawlessNight: 100, // a night without being bitten
};

export const PALETTE = {
  grassA: '#5d8a3d',
  grassB: '#547f38',
  grassC: '#679a45',
  dirt: '#8a6b48',
  dirtDark: '#77593c',
  pond: '#3f7fa8',
  pondEdge: '#6fa8c4',
  pineDark: '#2c6331',
  pineMid: '#3a7d3a',
  pineLight: '#4b9a4a',
  trunk: '#6b4a2f',
  rock: '#8d8d94',
  rockDark: '#6f6f76',
  berry: '#c94f6d',
  herb: '#7fb069',
  wall: '#8a6b48',
  wallTop: '#a5825c',
  spikes: '#b9b9c0',
  fireCore: '#ffd23e',
  fireMid: '#ff8c2e',
  fireEdge: '#e2481f',
  smoke: '#9a9a9a',
  wolf: '#7d838e',
  wolfDark: '#5d636e',
  wolfAlpha: '#4a4f5c',
  eye: '#ffd23e',
  playerCloak: '#3e7a6e',
  playerCloakDark: '#2c5a50',
  playerSkin: '#e8b88a',
  playerHood: '#2e5d54',
  hudPanel: 'rgba(16, 24, 14, 0.82)',
  hudPanelLight: 'rgba(28, 40, 24, 0.9)',
  hudText: '#f2e6c9',
  hudMuted: '#b8c4a4',
  hp: '#e2483d',
  hpGreen: '#58b368',
  hpAmber: '#e8a13c',
  hunger: '#e8a13c',
  warmth: '#4fa8d8',
  night: 'rgba(8, 12, 42, 0.80)',
  duskTint: 'rgba(255, 140, 60, 0.13)',
  dawnTint: 'rgba(255, 190, 120, 0.10)',
};
