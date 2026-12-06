// main.js — the shell.
//
// This module owns everything the game is around the simulation: the canvas
// and its resize, keyboard and mouse input, the screen state machine
// (title, menu, play, upgrades, codex, pause, summary, end, credits, lost),
// the single animation loop (one update, one draw, dt capped), the audio
// wiring and the save wiring — and the staged frames: ?shot=cover, play,
// combat, end and vis, each staged from a fixed seed with exact coordinates
// and then redrawn every animation frame, because headless Chrome captures
// after load, not at the instant of a single draw (ARTSPEC section 6).

import { Game } from 'game';
import * as ui from 'ui';
import { drawPlanetBody } from 'draw';
import { Audio } from 'audio';
import { loadSave, saveProgress } from 'save';
import { UPGRADES, SECTOR_WORDS, BODY_KINDS, rngFromString } from 'core';

const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const STAGED = Boolean(shot);

const save = loadSave();
const game = new Game({
  seed: 'drift-sample',
  sectorIndex: 0,
  upgrades: (save && save.upgrades) || {}
});
if (save && save.samples) game.samples = save.samples;

const SHOT_W = 1600;
const SHOT_H = 900;

const audio = new Audio();
let screen = 'title';
let screenLost = false;
let buttons = [];
let lastTime = 0;
let lastCharted = 0;
let lastClaimed = 0;
let lastHull = game.ship.hull;
let scanWasOn = false;
let muted = false;

const input = { thrustX: 0, thrustY: 0, scan: false, fire: false };

// ---------------------------------------------------------------------------
// Sizing
// ---------------------------------------------------------------------------

function resize() {
  if (STAGED) {
    // staged frames compose in exact 1600x900 screen space
    canvas.width = SHOT_W;
    canvas.height = SHOT_H;
    game.setView(SHOT_W, SHOT_H);
    return;
  }
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  game.setView(canvas.width, canvas.height);
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

const KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight']
};

function keyOn(code, list) {
  return list.some((k) => held[k]);
}
const held = {};

window.addEventListener('keydown', (e) => {
  audio.unlock();
  held[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  if (e.code === 'Escape') {
    onEscape();
    return;
  }
  if (e.code === 'KeyM') {
    muted = !muted;
    audio.setMuted(muted);
    return;
  }
  if (screen === 'title') {
    screen = 'menu';
    return;
  }
  if (screen !== 'play') return;
  if (e.code === 'KeyE') input.scan = true;
  if (e.code === 'Space' || e.code === 'KeyF') input.fire = true;
});

window.addEventListener('keyup', (e) => {
  held[e.code] = false;
  if (e.code === 'KeyE') input.scan = false;
  if (e.code === 'Space' || e.code === 'KeyF') input.fire = false;
});

canvas.addEventListener('mousedown', (e) => {
  audio.unlock();
  if (screen === 'title') {
    screen = 'menu';
    return;
  }
  if (screen === 'play') {
    if (e.button === 0) input.scan = true;
    if (e.button === 2) input.fire = true;
  } else {
    const b = hitButton(e.offsetX, e.offsetY);
    if (b) b.action();
  }
});
canvas.addEventListener('mouseup', (e) => {
  if (e.button === 0) input.scan = false;
  if (e.button === 2) input.fire = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function onEscape() {
  if (screen === 'play') {
    screen = 'pause';
    audio.sweep(false);
  } else if (screen === 'pause') {
    screen = 'play';
  } else if (screen !== 'title') {
    screen = 'menu';
    audio.pad(false);
  }
}

function hitButton(x, y) {
  return buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

function addButton(label, x, y, w, h, action, opts = {}) {
  buttons.push({ label, x, y, w, h, action, ...opts });
}

function menuButtons(w, h) {
  buttons = [];
  const cx = w / 2;
  const labels = [
    ['CONTINUE SURVEY', () => { screen = 'play'; }],
    ['SALVAGE LOCKER', () => { screen = 'upgrades'; }],
    ['BODY CODEX', () => { screen = 'codex'; }],
    ['CREDITS', () => { screen = 'credits'; }]
  ];
  labels.forEach(([label, action], i) => {
    addButton(label, cx - 150, h * 0.4 + i * 56, 300, 44, action);
  });
}

function upgradeButtons(w, h, game) {
  buttons = [];
  // rows mirror ui.drawUpgrades geometry so clicks land where rows are drawn
  UPGRADES.forEach((up, i) => {
    const y = 110 + i * 58;
    const level = game.upgrades[up.id] || 0;
    const maxed = level >= up.max;
    if (maxed) return;
    const cost = up.cost[level];
    addButton(game.samples >= cost ? 'BUY' : 'LOCKED', 90, y, w - 180, 50, () => {
      if (game.samples < cost) return;
      game.upgrades[up.id] = level + 1;
      game.refreshStats();
      game.samples -= cost;
      audio.chime();
      saveProgress(game);
    }, { dim: game.samples < cost });
  });
  addButton('BACK', 90, h - 60, 140, 36, () => { screen = 'menu'; }, { dim: true });
}

function pauseButtons(w, h) {
  buttons = [];
  addButton('RESUME', w / 2 - 150, h * 0.45, 300, 44, () => { screen = 'play'; });
  addButton('ABANDON RUN', w / 2 - 150, h * 0.45 + 56, 300, 44, () => {
    screen = 'menu';
    audio.pad(false);
  }, { dim: true });
}

function summaryButtons(w, h, game) {
  buttons = [];
  const next = game.sectorIndex < 2;
  if (screenLost) {
    addButton('BACK TO CONSOLE', w / 2 - 160, h * 0.72, 320, 46, () => { screen = 'menu'; });
    return;
  }
  if (next) {
    addButton('JUMP TO NEXT SECTOR', w / 2 - 200, h * 0.72, 400, 46, () => {
      const nextIndex = game.sectorIndex + 1;
      game.startSector(nextIndex, { jump: true });
      screen = 'play';
      audio.whoosh();
      saveProgress(game);
    });
  } else {
    addButton('CLOSE THE CHART', w / 2 - 200, h * 0.72, 400, 46, () => {
      screen = 'end';
      saveProgress(game);
    });
  }
  addButton('CONSOLE', w / 2 - 90, h * 0.72 + 60, 180, 40, () => { screen = 'menu'; }, { dim: true });
}

// ---------------------------------------------------------------------------
// The loop
// ---------------------------------------------------------------------------

function frame(t) {
  const dt = Math.min(0.05, Math.max(0.001, (t - lastTime) / 1000 || 0.016));
  lastTime = t;

  if (STAGED) {
    // a staged shot freezes game.time: the banner, its shockwave and the
    // hitstop stay on the frame instead of expiring while it is drawn
    drawStaged();
  } else {
    update(dt);
    draw();
  }
  requestAnimationFrame(frame);
}

function update(dt) {
  // input vector
  input.thrustX = (keyOn('right', KEYS.right) ? 1 : 0) + (keyOn('left', KEYS.left) ? -1 : 0);
  input.thrustY = (keyOn('down', KEYS.down) ? 1 : 0) + (keyOn('up', KEYS.up) ? -1 : 0);

  if (screen === 'play') {
    if (game.ship.dead) {
      screen = 'lost';
      screenLost = true;
      audio.sweep(false);
      audio.pad(false);
      return;
    }
    game.update(dt, input);

    // relay delivery is the only way forward
    if (game.quotaMet && !game.delivered) {
      const d = Math.hypot(game.ship.x - game.relay.x, game.ship.y - game.relay.y);
      if (d < game.relay.r + SHIP_R) {
        const res = game.deliver();
        if (res) {
          audio.chime();
          screen = 'summary';
          saveProgress(game);
        }
      }
    }
  }

  // audio: the pad breathes under the title, the sweep follows the scan
  const scanning = screen === 'play' && input.scan && Boolean(game.scanTarget());
  if (scanning !== scanWasOn) {
    audio.sweep(scanning);
    scanWasOn = scanning;
  }
  audio.pad(screen === 'title');

  // audio events polled from state changes
  if (game.chartedCount > lastCharted) audio.chime();
  lastCharted = game.chartedCount;
  if (game.claimedCount < lastClaimed) audio.claimLost();
  lastClaimed = game.claimedCount;
  if (game.ship.hull < lastHull - 0.5) audio.thump();
  lastHull = game.ship.hull;
}

const SHIP_R = 12;

function draw() {
  const w = canvas.width;
  const h = canvas.height;
  buttons = [];

  if (screen === 'title') {
    ui.drawTitle(ctx, w, h, game);
    return;
  }
  if (screen === 'menu') {
    menuButtons(w, h);
    ui.drawMenu(ctx, w, h, game, buttons);
    return;
  }
  if (screen === 'upgrades') {
    upgradeButtons(w, h, game);
    ui.drawUpgrades(ctx, w, h, game, buttons);
    return;
  }
  if (screen === 'codex') {
    ui.drawCodex(ctx, w, h, game);
    return;
  }
  if (screen === 'credits') {
    ui.drawCredits(ctx, w, h);
    return;
  }
  if (screen === 'pause') {
    game.draw(ctx);
    drawConsolePanels();
    pauseButtons(w, h);
    ui.drawPause(ctx, w, h, buttons);
    return;
  }
  if (screen === 'summary' || screen === 'end' || screen === 'lost') {
    game.draw(ctx);
    drawSummaryScreen(w, h);
    return;
  }
  // play
  game.draw(ctx);
  drawConsolePanels();
}

function drawConsolePanels() {
  const w = canvas.width;
  const h = canvas.height;
  ui.drawChart(ctx, game, 1560 - 230, 20, 230, 150);
  // the SURVEY LOCK panel under the chart
  ui.drawSurveyLock(ctx, game, 1560 - 230, 186, 230, 126);
  // the AGENTS panel and the compass moved down so nothing overlaps
  ui.drawAgents(ctx, game, 1560 - 240, 328, 240, 250);
  const cam = game.camera;
  ctx.save();
  ctx.translate(w / 2 - cam.x * cam.zoom, h / 2 - cam.y * cam.zoom);
  ctx.scale(cam.zoom, cam.zoom);
  ui.drawCompass(ctx, game);
  ctx.restore();
  // the relay label in screen space: staged frames park it clear of every
  // body at (700,250); live play floats it above the ship
  const shipSx = w / 2 + (game.ship.x - cam.x) * cam.zoom;
  const shipSy = h / 2 + (game.ship.y - cam.y) * cam.zoom;
  ui.drawRelayLabel(
    ctx, game,
    STAGED ? 700 : shipSx + 24,
    STAGED ? 250 : shipSy - 66
  );
  ui.drawSubtitle(ctx, game, w, h);
}

function drawSummaryScreen(w, h) {
  if (screen === 'end') {
    summaryButtons(w, h, game);
    ui.drawEndSummary(ctx, w, h, game, buttons, true);
    return;
  }
  if (screen === 'lost') {
    summaryButtons(w, h, game);
    ui.drawEndSummary(ctx, w, h, game, buttons, false);
    ctx.fillStyle = '#e8665a';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`RUN LOST · ${game.ship.dead}`, w / 2, h * 0.56);
    return;
  }
  summaryButtons(w, h, game);
  ui.drawEndSummary(ctx, w, h, game, buttons, false);
}

// ---------------------------------------------------------------------------
// Staged frames (ARTSPEC section 5)
// ---------------------------------------------------------------------------

function drawStaged() {
  const w = canvas.width;
  const h = canvas.height;
  if (shot === 'cover') {
    buttons = [];
    // the cover is a flat tactical survey chart — no world render
    ui.drawCoverChart(ctx, w, h);
    return;
  }
  if (shot === 'play') {
    buttons = [];
    game.draw(ctx);
    drawConsolePanels();
    // the sector chart fills the left of the frame: top edge y 300, height 320,
    // so its title clears the grown status card and its bottom stays above
    // the log lines at y 800
    ui.drawSectorPanel(ctx, game, 20, 300, 560, 320);
    return;
  }
  if (shot === 'combat') {
    buttons = [];
    game.draw(ctx);
    drawConsolePanels();
    game.battle.drawScreen(ctx, w, h);
    return;
  }
  if (shot === 'end') {
    buttons = [];
    // no in-run HUD card on the end screen
    game.noHud = true;
    // the run summary straight onto the main context, same as the cover
    // branch: world first, then the full summary over it, every frame
    game.draw(ctx);
    // the lower-right corner: the distant giant plus a seeded scatter of
    // dust motes and brighter stars so the corner reads as depth, not dead space
    if (game.distant) drawPlanetBody(ctx, game.distant, game.time);
    const rng = rngFromString('end-corner');
    for (let i = 0; i < 15; i++) {
      const mx = 1025 + rng() * 525;
      const my = 700 + rng() * 175;
      ctx.fillStyle = `rgba(190,205,230,${0.25 + rng() * 0.35})`;
      ctx.beginPath();
      ctx.arc(mx, my, 0.8 + rng() * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 8; i++) {
      const sx = 1025 + rng() * 525;
      const sy = 700 + rng() * 175;
      ctx.fillStyle = `rgba(220,235,255,${0.4 + rng() * 0.2})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 1.1 + rng() * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ui.drawEndSummary(ctx, w, h, game, buttons, true);
    return;
  }
  // vis
  buttons = [];
  game.draw(ctx);
}

function stageCover(g) {
  const giant = g.bodies.find((b) => b.kind === 'gas') || g.bodies[0];
  giant.x = 1010; giant.y = 486; giant.r = 150; giant.ring = true;
  giant.moon = null; // no stray ellipse beside the disc

  // RUSTWELL clear of the HUD panel (which ends at x 360, y 172), label below
  const rustwell = g.bodies.find((b) => b.name === 'Rustwell') || g.bodies.find((b) => b.kind === 'rock') || g.bodies[1];
  rustwell.x = 430; rustwell.y = 330; rustwell.r = 56;
  rustwell.labelBelow = true;
  rustwell.moon = { angle: 0.9, dist: 56 * 1.9, r: 56 * 0.22 };
  // SALT HALO at (420,620); its moon at 1.5 radii, clear of the log lines
  const saltHalo = g.bodies.find((b) => b.name === 'Salt Halo') || g.bodies.find((b) => b.kind === 'ice') || g.bodies[2];
  saltHalo.x = 420; saltHalo.y = 620; saltHalo.r = 80;
  saltHalo.moon = { angle: -0.6, dist: 80 * 1.5, r: 80 * 0.22 };
  const far = saltHalo;
  // the green body sits clear of every panel
  const green = g.bodies.find((b) => b.kind === 'oasis');
  if (green) {
    green.x = 1150; green.y = 700; green.r = 60;
    green.moon = { angle: 1.9, dist: 60 * 1.9, r: 60 * 0.22 };
  }

  // ship low-left of centre, thrust lit, facing right
  g.ship.x = 700; g.ship.y = 552; g.ship.angle = 0;
  g.ship.vx = 60; g.ship.vy = -6;
  g.ship.fuel = 96; g.ship.hull = 100;
  g.ship.thrusting = true;
  g.ship.kills = 0;
  g.samples = 0;

  // charted three: the giant, the far body, one more
  giant.scanned = true;
  far.scanned = true;
  g.bodies.filter((b) => b !== giant && b !== rustwell && b !== far && b !== green).slice(0, 1).forEach((b) => { b.scanned = true; });

  // every other body parked outside the frame
  g.bodies.forEach((b, i) => {
    if ([giant, rustwell, far, green].includes(b)) return;
    if (b.scanned) return;
    b.x = 2500 + (i % 5) * 240;
    b.y = 150 + ((i * 137) % 620);
  });

  // rivals at their exact coordinates, the third parked outside
  const rivals = g.battle.rivals;
  if (rivals[0]) { rivals[0].x = 1288; rivals[0].y = 716; rivals[0].dead = false; rivals[0].hp = rivals[0].maxHp; }
  if (rivals[1]) { rivals[1].x = 596; rivals[1].y = 318; rivals[1].dead = false; rivals[1].hp = rivals[1].maxHp; }
  if (rivals[2]) { rivals[2].x = 3400; rivals[2].y = 2100; }
  g.battle.drones = [];
  g.battle.bolts = [];

  // the log of what was found
  g.log = [
    { text: 'logged Rustwell · brine core', t: 0 },
    { text: 'ORION-3 charted Cinder Bright', t: 0 },
    { text: 'scooped ice · +32 fuel', t: 0 }
  ];
  g.agentEvents = [
    { text: 'charted Nine Fathoms', colour: rivals[1].colour, t: 0 },
    { text: 'charted Cinder Bright', colour: rivals[0].colour, t: 0 },
    { text: 'drone scavenged', colour: '#8fa3b8', t: 0 },
    { text: 'hull cleared', colour: rivals[0].colour, t: 0 }
  ];

  // one lance burst landing on the giant's limb with sparks
  const bx = giant.x - giant.r * 0.62;
  const by = giant.y + giant.r * 0.38;
  g.battle.bolts.push({
    x: bx, y: by, vx: 0, vy: 0, life: 0.05,
    friendly: true, damage: 17
  });
  g.emit(bx, by, { count: 16, colour: '#bfe6ff', speed: 90, life: 0.5, size: 2 });

  // the relay staged clear of the chart panel: its station rings and diamond
  // must never spill under the widget
  g.relay.x = 1000; g.relay.y = 1750;
  // the cover draws no world-space text at all: no body names, no status
  // lines, no agent tags — the bodies, ships, rings and pickups still render
  g.bodies.forEach((b) => { b.silent = true; });
  g.battle.rivals.forEach((r) => { r.silent = true; });
  g.snap(790, 480);
}

function stagePlay(g) {
  // the run state the play frame shows: 4:41 of window left, 79 s of clock
  // used, so the WINDOW row and the end logbook agree with one run
  g.window = 281;
  g.time = 79;
  // UNDERTOW clear of the sector chart panel (x 20-580, y 190-620)
  const planet = g.bodies.find((b) => b.kind === 'gas') || g.bodies[0];
  planet.x = 1150; planet.y = 300; planet.r = 150; planet.ring = true;
  planet.progress = 0.62;
  planet.panelStatus = true; // its SURVEYING label lives inside the chart panel
  planet.moon = {
    // parked at screen (760,700) = world (1760,1210), clear of the CHART panel
    angle: Math.atan2(1210 - planet.y, 1760 - planet.x),
    dist: Math.hypot(1760 - planet.x, 1210 - planet.y),
    r: 150 * 0.22
  };

  g.ship.x = 1000; g.ship.y = 510; g.ship.angle = -0.14;
  g.ship.vx = 0; g.ship.vy = 0;
  g.ship.fuel = 78; g.ship.hull = 92;
  g.ship.thrusting = false;
  g.ship.kills = 1;
  // the scan lock sits on the big planet, so the SURVEY LOCK panel reads it
  g.target = planet;

  // six bodies in frame, clear of the chart panel (x 20-580, y 190-620),
  // every body at least 46 px radius
  const others = g.bodies.filter((b) => b !== planet);
  const a = others.find((b) => b.kind === 'rock'); if (a) { a.x = 1250; a.y = 770; a.r = 46; }
  const b = others.find((b) => b.kind === 'ember'); if (b) { b.x = 1330; b.y = 230; b.r = 55; }
  const c = others.find((b) => b.kind === 'ice'); if (c) { c.x = 900; c.y = 800; c.r = 46; }
  const d = others.find((b) => b.kind === 'oasis'); if (d) { d.x = 1250; d.y = 560; d.r = 50; }
  const e = others.find((b) => b.kind === 'wreck'); if (e) { e.x = 950; e.y = 220; e.r = 46; }
  // charted 3 of 10: three bodies scanned
  g.sites = 10;
  [planet, a, b].forEach((bd) => { if (bd) bd.scanned = true; });
  g.bodies.forEach((bd, i) => {
    if ([planet, a, b, c, d, e].includes(bd)) return;
    bd.x = 2600 + i * 200;
    bd.y = 200 + (i * 173) % 600;
  });
  g.battle.rivals.forEach((r, i) => { r.x = 3200 + i * 300; r.y = 2000 + i * 200; r.dead = false; });
  g.battle.drones = [];
  g.battle.bolts = [];
  // any body (or its moon) whose screen position falls inside the CHART panel
  // region x 1320-1560, y 0-320 is parked away, so no grey disc overlaps it
  const snapX = 1000;
  const snapY = 510;
  const inChartRegion = (wx, wy) =>
    wx - snapX > 1320 && wx - snapX < 1560 && wy - snapY > 0 && wy - snapY < 320;
  const spots = [{ x: 700, y: 760 }, { x: 300, y: 700 }];
  let spotIdx = 0;
  g.bodies.forEach((bd) => {
    if (bd === planet) return;
    if (inChartRegion(bd.x, bd.y)) {
      const spot = spots[spotIdx % spots.length];
      spotIdx += 1;
      bd.x = spot.x;
      bd.y = spot.y;
      return;
    }
    if (bd.moon) {
      const ma = Math.atan2(650 - planet.y, 922 - planet.x);
      const md = Math.hypot(922 - planet.x, 650 - planet.y);
      const mx = bd.x + Math.cos(ma) * md;
      const my = bd.y + Math.sin(ma) * md;
      if (inChartRegion(mx, my)) {
        const spot = spots[spotIdx % spots.length];
        spotIdx += 1;
        bd.x = spot.x;
        bd.y = spot.y;
      }
    }
  });
  g.samples = 214;
  g.log = [
    { text: 'logged Thin Veil · salt geode', t: 0 },
    { text: 'scooped ice · +33 fuel', t: 0 }
  ];
  g.agentEvents = [];
  g.snap(1000, 510);
}

function stageCombat(g) {
  g.ship.x = 700; g.ship.y = 520; g.ship.angle = 0.105;
  g.ship.vx = 0; g.ship.vy = 0;
  g.ship.fuel = 54; g.ship.hull = 74;
  g.ship.thrusting = true;
  g.ship.kills = 2;
  g.samples = 380;

  // three rivals in frame, two drones, a claim tag
  const rivals = g.battle.rivals;
  if (rivals[0]) { rivals[0].x = 1150; rivals[0].y = 620; rivals[0].dead = false; rivals[0].hp = 66; rivals[0].target = null; }
  if (rivals[1]) { rivals[1].x = 500; rivals[1].y = 300; rivals[1].dead = false; rivals[1].hp = rivals[1].maxHp; }
  if (rivals[2]) { rivals[2].x = 960; rivals[2].y = 180; rivals[2].dead = false; rivals[2].hp = 40; }
  g.battle.drones = [
    { id: 'd1', x: 830, y: 700, vx: 0, vy: 0, angle: 2.4, hp: 2, fireCd: 0.5, dead: false },
    { id: 'd2', x: 1300, y: 300, vx: 0, vy: 0, angle: 3.6, hp: 1, fireCd: 0.9, dead: false }
  ];
  // one RUSTWELL only: the naturally-named body becomes it, any duplicate is
  // renamed so the name never appears twice in the frame
  let rustwell = g.bodies.find((b) => b.name === 'Rustwell');
  if (!rustwell) rustwell = g.bodies.find((b) => b.kind === 'rock') || g.bodies[3];
  const spare = SECTOR_WORDS['quiet-shelf'].find((w) => !g.bodies.some((b) => b.name === w && b !== rustwell));
  g.bodies.forEach((b) => {
    if (b !== rustwell && b.name === 'Rustwell') b.name = spare || 'HALFWAY';
  });
  if (rustwell) {
    rustwell.name = 'RUSTWELL';
    rustwell.x = 258; rustwell.y = 480; rustwell.r = 70;
    rustwell.labelBelow = true;
    rustwell.scanned = false;
    rustwell.claimedBy = null;
    rustwell.progress = 0;
    rustwell.moon = { angle: 0.9, dist: 70 * 1.5, r: 70 * 0.22 };
  }
  // the green LONG SHOAL body clear of the AGENTS panel, label below it
  const green = g.bodies.find((b) => b.kind === 'oasis');
  if (green) {
    green.x = 1060; green.y = 745; green.r = 60;
    green.labelBelow = true;
    green.moon = { angle: 1.9, dist: 60 * 1.9, r: 60 * 0.22 };
    green.scanned = false;
    green.claimedBy = null;
    green.progress = 0;
  }
  // the chain fires: hitstop glow behind the banner
  g.hitStop = 0.2;
  // tracers from the ship's nose
  const a = g.ship.angle;
  for (let i = 0; i < 3; i++) {
    g.battle.bolts.push({
      x: g.ship.x + Math.cos(a) * (30 + i * 55),
      y: g.ship.y + Math.sin(a) * (30 + i * 55) + (i - 1) * 8,
      vx: Math.cos(a) * 1250, vy: Math.sin(a) * 1250,
      life: 0.12, friendly: true, damage: 17
    });
  }
  // a claim tag on a body near the fight
  const claimed = g.bodies.find((b) => b.kind === 'wreck') || g.bodies[3];
  if (claimed) {
    claimed.x = 1000; claimed.y = 620; claimed.r = 42;
    claimed.claimedBy = rivals[0];
    claimed.scanned = false;
  }
  // every other body parked outside the frame
  g.bodies.forEach((b, i) => {
    if ([rustwell, claimed, green].includes(b)) return;
    b.x = 2500 + (i % 5) * 240;
    b.y = 150 + ((i * 137) % 620);
  });
  // charted 7 of 10: seven bodies charted in the combat frame
  g.sites = 10;
  const combatScanned = g.bodies.filter((b) => ![rustwell, claimed, green].includes(b)).slice(0, 7);
  combatScanned.forEach((b) => { b.scanned = true; });
  // the chain banner and its shockwave
  g.battle.banner = { text: '×3 CHAIN / HULLS CLEARED', t: g.time - 0.5, colour: '#e8665a' };
  g.battle.shockwaves = [{ x: 1150, y: 620, t: 0.25 }];
  g.battle.kills = [g.time - 1, g.time - 0.5, g.time];
  g.log = [
    { text: 'VEGA-9 down · 2 claims dropped · +14 fuel', t: 0 },
    { text: 'drone scavenged · +6 fuel', t: 0 },
    { text: 'chain kill · +10 fuel from the relay', t: 0 }
  ];
  g.agentEvents = [
    { text: 'hull cleared', colour: rivals[0].colour, t: 0 },
    { text: 'charted Ashfall Nine', colour: rivals[1].colour, t: 0 },
    { text: 'respawned', colour: rivals[2].colour, t: 0 }
  ];
  g.snap(820, 480);
}

if (STAGED) {
  game.shipScale = 1.0; // the craft reads 34-44 px at zoom 1.0
  if (shot === 'cover') stageCover(game);
  else if (shot === 'play') stagePlay(game);
  else if (shot === 'combat') stageCombat(game);
  else if (shot === 'end') {
    // the run summary over the last sector: the relay, charted bodies,
    // one rival still working a claim
    game.startSector(2, { fresh: false });
    game.battle.startSector();
    const giant = game.bodies.find((b) => b.kind === 'gas');
    if (giant) { giant.x = 1150; giant.y = 1250; giant.r = 240; giant.ring = true; }
    const ember = game.bodies.find((b) => b.kind === 'ember');
    if (ember) { ember.x = 1850; ember.y = 700; ember.r = 56; }
    const oasis = game.bodies.find((b) => b.kind === 'oasis');
    if (oasis) { oasis.x = 1650; oasis.y = 1350; oasis.r = 52; }
    const wreck = game.bodies.find((b) => b.kind === 'wreck');
    if (wreck) { wreck.x = 1900; wreck.y = 880; wreck.r = 44; wreck.claimedBy = game.battle.rivals[0]; }
    // Hush staged clear of the footer line and every neighbouring label
    const hush = game.bodies.find((b) => b.name === 'Hush');
    if (hush) { hush.x = 1900; hush.y = 1500; hush.labelBelow = true; }
    // charted 9 of 10: scan the first nine bodies that are not the wreck
    game.sites = 10;
    // the run's clock: 5:16 used, so the logbook reads WINDOW USED 5:16 OF 6:00
    game.time = 316;
    let scanned = 0;
    for (const b of game.bodies) {
      if (scanned >= 9) break;
      if (b === wreck) continue;
      b.scanned = true;
      scanned += 1;
    }
    // nothing within 20 px of the stats block that ends at x 1180, and clear
    // of the logbook box (screen x 1230..1560): park every non-giant body
    // on the left half of the frame
    const edgePark = [
      { x: 300, y: 1300 },
      { x: 900, y: 1650 },
      { x: 500, y: 1750 },
      { x: 1100, y: 1500 }
    ];
    game.bodies.forEach((b, i) => {
      if (b === giant) return;
      const spot = edgePark[i % edgePark.length];
      b.x = spot.x;
      b.y = spot.y;
    });
    game.relay.x = 1950; game.relay.y = 1140;
    // the relay keeps exactly one line: "RELAY - CHART COMPLETE" at
    // screen (1010, 640) = world (1710, 540)
    game.relay.singleLine = 'RELAY - CHART COMPLETE';
    game.relay.labelX = 1710;
    game.relay.labelY = 540;
    // ship parked at the relay with its engine glow
    game.ship.x = 1950; game.ship.y = 1180;
    game.ship.angle = 2.6;
    game.ship.thrusting = true;
    game.ship.fuel = 31; game.ship.hull = 66;
    game.ship.kills = 2; // consistent with the combat frame's HOSTILES
    game.samples = 486;
    game.score = 786;
    game.delivered = true;
    // the logbook's five lines, reading like a real run
    game.log = [
      { text: 'logged Rustwell ﾷ brine core', t: 0 },
      { text: 'ORION-3 charted Cinder Bright', t: 0 },
      { text: 'scooped ice ﾷ +32 fuel', t: 0 },
      { text: 'hull cleared ﾷ VEGA-9 down', t: 0 },
      { text: 'relay settled ﾷ +96 samples', t: 0 }
    ];
    if (game.battle.rivals[0]) { game.battle.rivals[0].x = 2600; game.battle.rivals[0].y = 1600; }
    if (game.battle.rivals[1]) { game.battle.rivals[1].x = 2500; game.battle.rivals[1].y = 300; }
    if (game.battle.rivals[2]) { game.battle.rivals[2].x = 2900; game.battle.rivals[2].y = 1200; }
    // the hero planet stays readable behind the summary: no dim, full shading
    game.distant = {
      x: 2120, y: 1560, r: 85,
      kind: 'gas', def: BODY_KINDS.gas, ring: false, scanned: true, claimedBy: null,
      progress: 0, moon: null, labelBelow: false, blinkPh: 0
    };
    game.snap(1500, 1000);
  } else if (shot === 'vis') {
    stageVis(game);
  }
  // one synchronous draw of the full composition so the frame exists even
  // if the first rAF tick lands after the capture; the loop keeps redrawing
  // the same settled frame every frame
  drawStaged();
}

// ---------------------------------------------------------------------------
// The vis frame (pass 3, kept)
// ---------------------------------------------------------------------------

function stageVis(g) {
  const giant = g.bodies.find((b) => b.kind === 'gas') || g.bodies[0];
  const others = g.bodies.filter((b) => b !== giant);
  others.slice(0, 3).forEach((b) => { b.scanned = true; });

  giant.x = 1010;
  giant.y = 470;
  giant.r = 150;
  giant.ring = true;
  giant.moon = { angle: 2.2, dist: 285, r: 33 };

  const ice = others.find((b) => b.kind === 'ice') || others[0];
  ice.x = 430; ice.y = 300; ice.r = 32; ice.scanned = true;
  const rock = others.find((b) => b.kind === 'rock') || others[1];
  rock.x = 350; rock.y = 700; rock.r = 26; rock.progress = 0.35;
  const ember = others.find((b) => b.kind === 'ember') || others[2];
  ember.x = 640; ember.y = 200; ember.r = 52;
  const wreck = others.find((b) => b.kind === 'wreck');
  if (wreck) { wreck.x = 880; wreck.y = 770; wreck.r = 40; }
  const oasis = others.find((b) => b.kind === 'oasis');
  if (oasis) { oasis.x = 1150; oasis.y = 780; oasis.r = 48; }

  g.ship.x = 760;
  g.ship.y = 560;
  g.ship.angle = 0;
  g.ship.vx = 55;
  g.ship.vy = -8;
  g.ship.fuel = 78;
  g.ship.hull = 92;
  g.ship.thrusting = true;
  g.samples = 214;

  g.log = [
    { text: 'logged Rustwell · brine core', t: 0 },
    { text: 'ORION-3 charted Cinder Bright', t: 0 },
    { text: 'scooped ice · +32 fuel', t: 0 }
  ];

  g.relay.x = 1250;
  g.relay.y = 150;
  g.snap(880, 520);
}

requestAnimationFrame(frame);
