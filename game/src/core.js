// core.js — the design document.
//
// This module owns every number and every word a designer tunes: the sector
// table (size, body count, quota, fuel, ice, radiation, debris, drones, and the
// per-sector body-kind weights), the six body kinds with their codex entries,
// the curated name lists (three sector word lists for bodies, a fourteen-name
// sample list, twenty star names for host suns), the upgrade table, the rival
// definitions, and all simulation tuning the rest of the game reads (ship
// physics, combat, hazards, palette). It also owns the seeded RNG and the
// colour helpers. Nothing here touches the DOM, the canvas, or the save file:
// it is pure data and pure functions, so any module can import it and any
// number in the game has exactly one home.

// ---------------------------------------------------------------------------
// Sectors
// ---------------------------------------------------------------------------

// One run is three sectors in sequence. Each entry is the whole brief for
// that rectangle of space: geometry, quota, starting fuel, and how mean the
// sector is. `weights` are relative body-kind weights (they are normalised at
// generation); `ice` is a generosity index (12 = famously easy refills on the
// Shelf, 9 = the Long Dark's scarcity) from which the generator derives the
// ice body count; `radiation`/`debris` are zone counts; `drones` is how many
// scavenger drones patrol. `mood` nudges the nebula tint and star colour so
// each sector reads differently on screen.

export const SECTORS = [
  {
    id: 'quiet-shelf',
    name: 'The Quiet Shelf',
    size: [3400, 2200],
    bodies: 10,
    quota: 6,
    fuel: 100,
    ice: 12,
    radiation: 0,
    debris: 0,
    drones: 1,
    weights: { gas: 2, rock: 4, ice: 3, ember: 1, oasis: 1, wreck: 1 },
    mood: { nebula: '#3a5c98', star: '#cfe0ff' },
    note: 'The teaching sector. Fuel is the route; ice refills it; a rival will beat you to one body.'
  },
  {
    id: 'cinder-reach',
    name: 'Cinder Reach',
    size: [3800, 2400],
    bodies: 12,
    quota: 7,
    fuel: 96,
    radiation: 3,
    debris: 0,
    drones: 2,
    weights: { gas: 2, rock: 3, ice: 2, ember: 3, oasis: 1, wreck: 2 },
    mood: { nebula: '#804090', star: '#ffd9b0' },
    note: 'Radiation leaks fuel while you are inside it. Bodies are farther apart: the first real routing puzzle.'
  },
  {
    id: 'long-dark',
    name: 'The Long Dark',
    size: [4200, 2600],
    bodies: 14,
    quota: 8,
    fuel: 92,
    radiation: 4,
    debris: 9,
    drones: 4,
    weights: { gas: 2, rock: 4, ice: 1, ember: 2, oasis: 1, wreck: 4 },
    mood: { nebula: '#285870', star: '#a8c4e8' },
    note: 'Debris fields crack the hull, ice is scarce, and the quota is most of the sector.'
  }
];

export const SECTOR_BY_ID = Object.fromEntries(SECTORS.map((s) => [s.id, s]));

// ---------------------------------------------------------------------------
// Body kinds
// ---------------------------------------------------------------------------

// Six kinds. Each carries its draw colours (used by game.js), its size and
// scan/payout ranges (rolled by the generator), and a codex entry that reads
// like a survey note rather than a stat block. `ringChance` is the odds a gas
// giant wears a ring; `upgradeChance` is the odds a wreck's salvage locker is
// still shut (free upgrade). `oasis` is capped at one per sector by the
// generator — a rare living world is not a fixture.

export const BODY_KINDS = {
  gas: {
    id: 'gas',
    label: 'Gas Giant',
    base: '#a8b7d6',
    glow: '#96c8ff',
    radius: [92, 148],
    scanTime: [6.0, 8.0],
    payout: [90, 130],
    ringChance: 0.55,
    codex: 'Held atmosphere, held loosely. The bands run thousands of kilometres per hour at the equator and still the whole thing turns like a slow wheel. The storm is older than the survey company; do not chart it at close range, and do not chart it at any range if the tank is light.'
  },
  rock: {
    id: 'rock',
    label: 'Rock',
    base: '#7d7468',
    glow: '#d8cbb8',
    radius: [22, 40],
    scanTime: [1.6, 2.4],
    payout: [18, 30],
    ringChance: 0,
    codex: 'Nothing to recommend it and nothing to fear. Regolith fines, low gravity, a scan that finishes while you are still deciding whether to bother. Cheap samples, honest ones. The company pays for coverage, not for wonder.'
  },
  ice: {
    id: 'ice',
    label: 'Ice',
    base: '#dfe9f2',
    glow: '#9fd4ff',
    radius: [26, 44],
    scanTime: [2.2, 3.2],
    payout: [12, 20],
    ringChance: 0,
    codex: 'A shell of frost over salt water. The refinery here is the best in the sector: chart it and the tank fills. The water is not for drinking. The company does not say what it is for. Neither do we.'
  },
  ember: {
    id: 'ember',
    label: 'Ember',
    base: '#3a2a26',
    glow: '#ff9050',
    radius: [40, 64],
    scanTime: [3.4, 4.6],
    payout: [55, 85],
    ringChance: 0,
    codex: 'Crust still ticking from the last melt. The surface runs eight hundred kelvin at the seams and the seams are the whole point. Samples come out hot and they pay for hot. Mind the heat bleed into your hull.'
  },
  oasis: {
    id: 'oasis',
    label: 'Oasis',
    base: '#4f7d5a',
    glow: '#7fe0a0',
    radius: [46, 66],
    scanTime: [4.5, 6.0],
    payout: [120, 160],
    ringChance: 0,
    codex: 'Living. Do not use that word in a report; the company lawyers prefer "biologically active". Mottled green, a shoreline that moves with the tide, and the best sample weights in the sector. Chart it slowly. It is worth the fuel, and it is worth the caution.'
  },
  wreck: {
    id: 'wreck',
    label: 'Wreck',
    base: '#5a5f6a',
    glow: '#8fa3b8',
    radius: [30, 52],
    scanTime: [2.6, 3.6],
    payout: [40, 60],
    ringChance: 0,
    upgradeChance: 0.35,
    codex: 'A station, or a ship, or several things that were once both. The structural scan reads honest debris. Sometimes the salvage locker is still shut — chart it and check. The company does not ask how you open it.'
  }
};

export const KIND_IDS = ['gas', 'rock', 'ice', 'ember', 'oasis', 'wreck'];

// ---------------------------------------------------------------------------
// Curated name lists
// ---------------------------------------------------------------------------

// Body names come from these three lists — twenty per sector, so nothing is
// generic and no two playthroughs read the same. Sample names are the short
// mineral/biological tags that go in the log after the body name. Star names
// are the host suns the sectors are charted around; they appear in the sector
// header and in the codex, never on a body.

export const SECTOR_WORDS = {
  'quiet-shelf': [
    'Thin Veil', 'Salt Halo', 'Nine Fathoms', 'Rustwell', 'Low Lantern',
    'Grey Meridian', 'Driftmark', 'Halfway', 'Still Bank', 'Long Shoal',
    'Pale Index', 'Undertow', 'Quiet Anchor', 'Slack Tide', 'Copper Shelf',
    'Widewater', 'Slow Harbor', 'Ninepins', 'Mudline', 'Ebbrest'
  ],
  'cinder-reach': [
    'Cinder Bright', 'Ashfall Nine', 'The Kiln', 'Emberline', 'Slag Crown',
    'Bright Ruin', 'Pyre', 'Hot Meridian', 'Scoria', 'Flare Mouth',
    'Cinder Veil', 'White Ash', 'Brunt Kiln', 'Ember Watch', 'Slag Halo',
    'Burn Line', 'Hot Ash', 'Cinder Row', 'Furnace Bank', 'Red Meridian'
  ],
  'long-dark': [
    'Vesper Nine', 'Cold Meridian', 'Hush', 'Deepwatch', 'Last Lamp',
    'The Nadir', 'Grimoire', 'Pale Meridian', 'Still Dark', 'Hollow Star',
    'Knife Edge', 'Vigil', 'Blackline', 'Dead Calm', 'Nine Bells',
    'The Widow', 'Long Watch', 'Quietstar', 'Fathom Deep', 'The Empty'
  ]
};

export const SAMPLE_NAMES = [
  'brine core', 'ion leaf', 'ash bloom', 'salt geode', 'frost fern',
  'ember thread', 'void moss', 'tide glass', 'mica fan', 'rust well',
  'pale lichen', 'cold seed', 'band flake', 'hollow shell'
];

export const STAR_NAMES = [
  'Anselm', 'Bray', 'Corvid', 'Dole', 'Esker', 'Fen', 'Gable', 'Hark',
  'Ingram', 'Joss', 'Kettle', 'Lorn', 'Marrow', 'Nye', 'Osten', 'Pell',
  'Quill', 'Rook', 'Sedge', 'Tarn'
];

// ---------------------------------------------------------------------------
// Upgrade table
// ---------------------------------------------------------------------------

// The shop. Costs are in samples (the only currency: every charted body logs a
// sample, samples are what upgrades cost). `cost` is per level. `effect` keys
// are consumed by game.js/battle.js; each key is documented in place so the
// contract between the table and the simulation stays readable:
//
//   fuelMax     +max fuel capacity (add to SHIP start)
//   scanRate    +fraction scan fill rate (multiplier 1 + n*value)
//   scanDecay   fraction removed from scan decay rate (multiplier 1 - n*value)
//   lanceDamage +lance damage per level
//   lanceCoil   fraction off lance cooldown per level
//   hullMax     +max hull
//   iceBonus    +fuel from every ice chart
//   collisionDamage  fraction of collision damage taken (multiplier 1 - value)
//   relayBonus  fraction off sector relay bonus (multiplier 1 + value)

export const UPGRADES = [
  {
    id: 'deep-tank', name: 'Deep Tank', max: 3, cost: [40, 70, 110],
    blurb: ' Welded sleeve in the aft bay. +15 fuel capacity.',
    effect: { fuelMax: 15 }
  },
  {
    id: 'resonator', name: 'Survey Resonator', max: 2, cost: [50, 90],
    blurb: 'Hums at the sample instead of shouting at it. +20% scan fill rate.',
    effect: { scanRate: 0.20 }
  },
  {
    id: 'scoop', name: 'Scoop Damps', max: 1, cost: [45],
    blurb: 'The scan holds its place when you let go. Scan decay 40% slower.',
    effect: { scanDecay: 0.40 }
  },
  {
    id: 'lance', name: 'Lance Coil', max: 2, cost: [55, 95],
    blurb: 'Tighter winding, meaner tip. +6 damage, 10% faster cycle.',
    effect: { lanceDamage: 6, lanceCoil: 0.10 }
  },
  {
    id: 'ablative', name: 'Ablative Plating', max: 1, cost: [50],
    blurb: 'Sacrificial skin. +25 hull.',
    effect: { hullMax: 25 }
  },
  {
    id: 'cold-loop', name: 'Cold Loop', max: 1, cost: [60],
    blurb: 'The scoop runs colder than the water. +6 fuel from every ice chart.',
    effect: { iceBonus: 6 }
  },
  {
    id: 'tether', name: 'Tether Damps', max: 1, cost: [35],
    blurb: 'Collision energy goes into the dampers, not the hull. 30% less collision damage.',
    effect: { collisionDamage: 0.30 }
  },
  {
    id: 'beacon', name: 'Relay Beacon', max: 1, cost: [70],
    blurb: 'The relay finds you before you find it. +25% sector bonus.',
    effect: { relayBonus: 0.25 }
  }
];

export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

// ---------------------------------------------------------------------------
// Rivals
// ---------------------------------------------------------------------------

// Three AI surveyors start in every sector. `speed` is their cruise speed
// (units/s), `scanRate` multiplies the player's scan fill rate, `temperament`
// steers their routing in battle.js. Colours are their identity everywhere:
// lance bolts, claim tags, agents panel.

export const RIVAL_DEFS = [
  { id: 'vega', name: 'VEGA-9', colour: '#53d7e8', speed: 380, scanRate: 0.75, temperament: 'aggressive' },
  { id: 'orion', name: 'ORION-3', colour: '#e8a94b', speed: 300, scanRate: 1.50, temperament: 'cautious' },
  { id: 'nova', name: 'NOVA-77', colour: '#a06ae8', speed: 430, scanRate: 0.60, temperament: 'reckless' }
];

// ---------------------------------------------------------------------------
// Ship tuning
// ---------------------------------------------------------------------------

export const SHIP = {
  maxSpeed: 420,        // units/s
  accel: 900,           // units/s^2 while thrusting
  drag: 1.6,            // exponential drag coefficient (light; a turn costs distance)
  turnRate: 7.5,        // rad/s rotation toward input
  radius: 12,
  fuel: {
    burn: 2.4,          // fuel/s while thrusting
    jumpCost: 16        // fuel burned on every jump between sectors
  },
  hull: {
    max: 100,
    repairPerSector: 7  // repaired per completed sector chart
  }
};

// ---------------------------------------------------------------------------
// Combat tuning
// ---------------------------------------------------------------------------

export const COMBAT = {
  lance: {
    cooldown: 0.155,    // s between player shots
    damage: 17,
    speed: 1250,        // units/s
    range: 900,
    life: 0.9           // s before a bolt despawns
  },
  rivalBolt: { damage: 4.5, speed: 700, cooldown: 1.1 },
  droneBolt: { damage: 3.5, speed: 620, cooldown: 1.4 },
  collision: {
    cooldown: 1.3,     // s per pair, separate from the firing cooldown
    shipHit: 12,        // hull damage to the player on contact
    rivalHit: 10,       // hull damage dealt to a rival on ram
    droneHit: 8
  },
  chain: {
    window: 6,         // s window for three hulls
    banners: ['x2', 'x3'],
    fuel: 10            // fuel granted from the relay on a chain
  },
  drone: { hp: 2, dropFuel: 6 },
  rivalRespawn: 16,     // s before a destroyed rival returns at a jump-in point
  claimDropFuel: 14     // fuel dumped when a rival dies, dropping its claims
};

// ---------------------------------------------------------------------------
// Hazards, relays, ice
// ---------------------------------------------------------------------------

export const HAZARDS = {
  radiation: { leakMin: 3, leakMax: 5 },   // fuel/s while inside a zone
  debris: { damage: 10, jolt: 90 },        // hull damage + knock on contact
  iceRefill: [30, 35],                     // fuel restored by an ice chart
  scanDecay: 0.5                           // progress decays at half the fill rate
};

export const RELAY = {
  radius: 46,
  bonusBase: 40,       // flat samples on delivery
  perCharted: 10       // + samples per body charted in the sector
};

// ---------------------------------------------------------------------------
// Palette (ARTSPEC section 4 and 1)
// ---------------------------------------------------------------------------

export const PALETTE = {
  text: '#9fb4cc',
  dim: '#5d718c',
  fuel: '#63b8e8',
  hull: ['#6fd39a', '#e8b45a', '#e8665a'],  // green -> amber -> red
  sky: ['#04060c', '#0a1020', '#05070d'],
  nebula: [
    [58, 92, 152, 0.10],
    [128, 64, 148, 0.07],
    [40, 120, 120, 0.06],
    [58, 92, 152, 0.05],
    [128, 64, 148, 0.05]
  ],
  vignette: 'rgba(0,0,0,0.45)',
  rim: 'rgba(190,225,255,0.85)'
};

// Hull bar colour by ratio: green > 0.5, amber > 0.25, else red.
export function hullColour(ratio) {
  if (ratio > 0.5) return PALETTE.hull[0];
  if (ratio > 0.25) return PALETTE.hull[1];
  return PALETTE.hull[2];
}

// ---------------------------------------------------------------------------
// Seeded RNG
// ---------------------------------------------------------------------------

// mulberry32, wrapped with the small vocabulary the generator needs. The same
// seed always produces the same sector, which is what makes the staged frames
// deterministic.

export function makeRng(seed) {
  let a = seed >>> 0;
  const fn = function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  fn.range = (min, max) => min + fn() * (max - min);
  fn.int = (min, max) => Math.floor(fn.range(min, max + 1));
  fn.pick = (arr) => arr[Math.floor(fn() * arr.length)];
  fn.chance = (p) => fn() < p;
  fn.sign = () => (fn() < 0.5 ? -1 : 1);
  fn.shuffle = (arr) => {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(fn() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  };
  fn.integer = fn.int;
  return fn;
}

// xmur3 string hash, so a run seed can be a word ("drift-sample-7") instead of
// a number. Returns a 32-bit unsigned seed.
export function hashString(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

export function rngFromString(str) {
  return makeRng(hashString(str));
}

// ---------------------------------------------------------------------------
// Colour helpers
// ---------------------------------------------------------------------------

// Everything the drawers need to shift the kind colours: lighten/darken toward
// white/black, signed shade, alpha strings, and mixing. All take and return
// #rrggbb so a designer can read them in the table above.

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(
    h.length === 3
      ? h.split('').map((c) => c + c).join('')
      : h,
    16
  );
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(r, g, b) {
  const to = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + to(r) + to(g) + to(b);
}

// Signed shift: positive lightens toward white, positive-negative darkens
// toward black. `amt` is 0..1.
export function shade(hex, amt) {
  const { r, g, b } = hexToRgb(hex);
  if (amt >= 0) {
    return rgbToHex(
      r + (255 - r) * amt,
      g + (255 - g) * amt,
      b + (255 - b) * amt
    );
  }
  const d = -amt;
  return rgbToHex(r * (1 - d), g * (1 - d), b * (1 - d));
}

export const lighten = (hex, amt) => shade(hex, Math.abs(amt));
export const darken = (hex, amt) => shade(hex, -Math.abs(amt));

export function rgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function mix(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex(
    a.r + (b.r - a.r) * t,
    a.g + (b.g - a.g) * t,
    a.b + (b.b - a.b) * t
  );
}
