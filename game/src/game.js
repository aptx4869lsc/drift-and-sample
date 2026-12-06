// game.js — the simulation.
//
// This module owns the world: sector generation from a seed (bodies, names,
// relay, radiation zones, debris fields), the ship (thrust, drift, fuel burn,
// hull), scanning with its decay, ice refuel, radiation leak, debris damage,
// relay delivery, the camera, and the particle layer. It also draws the world
// — for now bodies and ship are plain circles; the full art pass (bands, craters,
// rings, glows) lands here later. Everything is deterministic from the seed,
// every frame is a pure function of state, and nothing here touches the DOM:
// main.js feeds it input, ui.js reads it.

import {
  SECTORS, SECTOR_WORDS, SAMPLE_NAMES, STAR_NAMES,
  BODY_KINDS, KIND_IDS, UPGRADES,
  rngFromString,
  SHIP, HAZARDS, RELAY, PALETTE, COMBAT
} from 'core';
import { makeSky, drawSky, drawPlanetBody, drawShipSilhouette, drawStatusCard, drawLog, drawRelay, drawParticles, resetLabelPlacer, setLabelBodies } from 'draw';
import { Battle } from 'battle';

const SCAN_RANGE = 96;        // extra reach past a body's limb
const BODY_MARGIN = 140;      // keep bodies off the sector edges
const BODY_MIN_DIST = 260;    // minimum spacing between bodies
const RELAY_CLEAR = 340;      // minimum distance from bodies to the relay
const FIELD_MIN_DIST = 220;   // minimum spacing between hazard fields

function rotateToward(current, target, maxStep) {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  if (Math.abs(d) <= maxStep) return target;
  return current + Math.sign(d) * maxStep;
}

export class Game {
  constructor({ seed = 'drift-sample', sectorIndex = 0, upgrades = {} } = {}) {
    this.seed = seed;
    this.upgrades = upgrades;
    this.stats = computeStats(upgrades);
    this.time = 0;
    this.particles = [];
    this.log = [];
    this.samples = 0;
    this.pendingUpgrade = null;
    this.hitStop = 0;
    this.subtitle = null;
    this.agentEvents = [];
    this.ship = {
      x: 0, y: 0, vx: 0, vy: 0, angle: 0,
      fuel: 0, hull: 0, thrusting: false, dead: null, kills: 0, fireCd: 0
    };
    this.camera = { x: 0, y: 0, viewW: 1600, viewH: 900, zoom: 1 };
    this.shipScale = 1; // staged frames enlarge the ship for legibility
    this.battle = new Battle(this);
    // the run window: 6:00 of flight time that costs something — at 0 the
    // relay fee is cut
    this.window = 360;
    this.windowMax = 360;
    this.late = false;
    this.target = null; // plotted route target
    this.startSector(sectorIndex, { fresh: true });
  }

  // ---- the priced leg ------------------------------------------------------
  // Honest pricing from the same numbers the game flies with: km = dist / 100
  // (the sector chart prints km that way, so the panels agree), sec = dist /
  // max speed, fuel = sec * burn rate. No rounding inside; round when drawing.

  legPrice() {
    // a staged frame can pin the target; live play falls back to the scan
    const target = this.target || this.scanTarget();
    if (!target) return null;
    return this.legFor(target);
  }

  // the same maths as legPrice(), for any body passed in. km = dist / 10 so
  // the panel and the sector chart print the same distance for the same body
  legFor(body) {
    if (!body) return null;
    const dist = Math.hypot(body.x - this.ship.x, body.y - this.ship.y);
    const km = dist / 10;
    const sec = dist / SHIP.maxSpeed;
    const fuel = sec * SHIP.fuel.burn;
    return { body, km, sec, fuel, pct: body.progress || 0 };
  }

  // ---- upgrades -> effective stats -----------------------------------------
  // One place where the upgrade table meets the simulation: battle.js and
  // ui.js read game.stats, never the raw table. computeStats lives at the
  // bottom of this file. Call refreshStats after any purchase.

  refreshStats() {
    this.stats = computeStats(this.upgrades);
    this.ship.fuel = Math.min(this.ship.fuel, this.stats.maxFuel);
    this.ship.hull = Math.min(this.ship.hull, this.stats.maxHull);
  }

  // ---- sectors --------------------------------------------------------------

  startSector(index, { fresh = false, jump = false } = {}) {
    const sector = SECTORS[index];
    if (!sector) return false;
    if (jump) this.consumeFuel(SHIP.fuel.jumpCost);
    this.sector = sector;
    this.sectorIndex = index;
    this.delivered = false;
    this.generateSector(sector);
    const ship = this.ship;
    ship.x = BODY_MARGIN + 60;
    ship.y = sector.size[1] * 0.5;
    ship.vx = 0;
    ship.vy = 0;
    ship.angle = 0;
    if (fresh) {
      ship.fuel = Math.min(this.stats.maxFuel, sector.fuel);
      ship.hull = this.stats.maxHull;
    } else {
      // A completed sector chart repairs the hull; the listed fuel is the
      // floor you start the sector with, a full tank carries over.
      ship.hull = Math.min(this.stats.maxHull, ship.hull + SHIP.hull.repairPerSector);
      ship.fuel = Math.min(this.stats.maxFuel, Math.max(ship.fuel, sector.fuel));
    }
    ship.dead = null;
    this.battle.startSector();
    this.camera.x = ship.x;
    this.camera.y = ship.y;
    return true;
  }

  generateSector(sector) {
    const rng = rngFromString(`${this.seed}:${sector.id}`);
    this.rng = rng;
    const w = sector.size[0];
    const h = sector.size[1];

    // Bodies: one oasis is guaranteed (a rare living world is not a fixture),
    // the rest are rolled from the sector weights.
    const weights = sector.weights;
    const totalWeight = KIND_IDS.reduce((sum, k) => sum + (weights[k] || 0), 0);
    const pickKind = () => {
      let roll = rng() * totalWeight;
      for (const k of KIND_IDS) {
        roll -= weights[k] || 0;
        if (roll <= 0) return k;
      }
      return KIND_IDS[KIND_IDS.length - 1];
    };

    const bodies = [];
    const place = (kind) => {
      const def = BODY_KINDS[kind];
      for (let attempt = 0; attempt < 500; attempt++) {
        const r = rng.range(def.radius[0], def.radius[1]);
        const x = rng.range(BODY_MARGIN + r, w - BODY_MARGIN - r);
        const y = rng.range(BODY_MARGIN + r, h - BODY_MARGIN - r);
        if (bodies.every((b) => Math.hypot(b.x - x, b.y - y) > BODY_MIN_DIST + (b.r + r) * 0.4)) {
          return { x, y, r };
        }
      }
      return { x: rng.range(200, w - 200), y: rng.range(200, h - 200), r };
    };

    bodies.push(this.makeBody('oasis', rng, place));
    while (bodies.length < sector.bodies) {
      bodies.push(this.makeBody(pickKind(), rng, place));
    }

    // Names: curated word list, shuffled, one per body.
    const names = rng.shuffle(SECTOR_WORDS[sector.id]);
    const samples = rng.shuffle(SAMPLE_NAMES);
    bodies.forEach((body, i) => {
      body.name = names[i % names.length];
      body.sample = samples[i % samples.length];
    });

    // Relay: the candidate farthest from every body.
    let relay = { x: w * 0.5, y: h * 0.5 };
    let best = -1;
    for (let i = 0; i < 24; i++) {
      const cx = rng.range(w * 0.25, w * 0.85);
      const cy = rng.range(h * 0.2, h * 0.8);
      const clearance = Math.min(...bodies.map((b) => Math.hypot(b.x - cx, b.y - cy)));
      if (clearance > best) {
        best = clearance;
        relay = { x: cx, y: cy };
      }
    }
    this.relay = { x: relay.x, y: relay.y, r: RELAY.radius };
    this.starName = rng.pick(STAR_NAMES);

    // Radiation zones and debris fields keep clear of the relay.
    const zones = [];
    for (let i = 0; i < sector.radiation; i++) {
      for (let attempt = 0; attempt < 200; attempt++) {
        const r = rng.range(240, 420);
        const x = rng.range(r + 80, w - r - 80);
        const y = rng.range(r + 80, h - r - 80);
        const okBodies = bodies.every((b) => Math.hypot(b.x - x, b.y - y) > b.r + r * 0.5);
        const okRelay = Math.hypot(this.relay.x - x, this.relay.y - y) > RELAY_CLEAR;
        const okZones = zones.every((z) => Math.hypot(z.x - x, z.y - y) > z.r + r + FIELD_MIN_DIST);
        if (okBodies && okRelay && okZones) {
          zones.push({ x, y, r, leak: rng.range(HAZARDS.radiation.leakMin, HAZARDS.radiation.leakMax) });
          break;
        }
      }
    }
    this.zones = zones;

    const fields = [];
    for (let i = 0; i < sector.debris; i++) {
      for (let attempt = 0; attempt < 200; attempt++) {
        const r = rng.range(170, 300);
        const x = rng.range(r + 80, w - r - 80);
        const y = rng.range(r + 80, h - r - 80);
        const okBodies = bodies.every((b) => Math.hypot(b.x - x, b.y - y) > b.r + r * 0.5);
        const okRelay = Math.hypot(this.relay.x - x, this.relay.y - y) > RELAY_CLEAR;
        const okFields = fields.every((f) => Math.hypot(f.x - x, f.y - y) > f.r + r + FIELD_MIN_DIST);
        if (okBodies && okRelay && okFields) {
          const pieces = [];
          const n = rng.int(18, 30);
          for (let p = 0; p < n; p++) {
            const a = rng() * Math.PI * 2;
            const d = Math.sqrt(rng()) * r * 0.85;
            pieces.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, r: rng.range(1.5, 4.5) });
          }
          fields.push({ x, y, r, pieces, lastHit: -10 });
          break;
        }
      }
    }
    this.debris = fields;
    this.bodies = bodies;
    this.sky = makeSky(rng, w, h);
  }

  makeBody(kind, rng, place) {
    const def = BODY_KINDS[kind];
    const { x, y, r } = place(kind);
    return {
      id: `${kind}-${Math.floor(rng() * 1e9).toString(36)}`,
      kind,
      def,
      x, y, r,
      name: '',
      sample: '',
      scanTime: rng.range(def.scanTime[0], def.scanTime[1]),
      payout: Math.round(rng.range(def.payout[0], def.payout[1])),
      scanned: false,
      progress: 0,
      claimedBy: null,
      ring: def.ringChance > 0 && rng.chance(def.ringChance),
      moon: { angle: rng() * Math.PI * 2, dist: r * 1.9, r: r * 0.22 },
      blinkPh: rng() * Math.PI * 2,
      freeUpgrade: kind === 'wreck' && rng.chance(def.upgradeChance || 0)
    };
  }

  // ---- simulation -----------------------------------------------------------

  update(dt, input) {
    const raw = Math.min(dt, 0.05);
    this.time += dt;
    // the run window ticks with the clock; the first time it reaches 0 the
    // relay fee is cut — exactly one log line, once
    if (this.window > 0) {
      this.window = Math.max(0, this.window - dt);
      if (this.window === 0 && !this.late) {
        this.late = true;
        this.pushLog('WINDOW CLOSED · RELAY FEE CUT');
      }
    }
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      return;
    }
    const ship = this.ship;
    const sector = this.sector;
    if (ship.dead) return;

    // --- thrust, drift, fuel
    const tx = input.thrustX || 0;
    const ty = input.thrustY || 0;
    const tlen = Math.hypot(tx, ty);
    if (tlen > 0.01) {
      const nx = tx / tlen;
      const ny = ty / tlen;
      ship.angle = rotateToward(ship.angle, Math.atan2(ny, nx), SHIP.turnRate * raw);
      ship.vx += nx * SHIP.accel * raw;
      ship.vy += ny * SHIP.accel * raw;
      ship.thrusting = true;
      ship.fuel -= SHIP.fuel.burn * raw;
    } else {
      ship.thrusting = false;
    }
    const dragK = Math.exp(-SHIP.drag * raw);
    ship.vx *= dragK;
    ship.vy *= dragK;
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > SHIP.maxSpeed) {
      ship.vx = (ship.vx / speed) * SHIP.maxSpeed;
      ship.vy = (ship.vy / speed) * SHIP.maxSpeed;
    }
    ship.x += ship.vx * raw;
    ship.y += ship.vy * raw;

    // soft walls at the sector edges
    const pad = SHIP.radius;
    if (ship.x < pad) { ship.x = pad; ship.vx = Math.abs(ship.vx) * 0.4; }
    if (ship.x > sector.size[0] - pad) { ship.x = sector.size[0] - pad; ship.vx = -Math.abs(ship.vx) * 0.4; }
    if (ship.y < pad) { ship.y = pad; ship.vy = Math.abs(ship.vy) * 0.4; }
    if (ship.y > sector.size[1] - pad) { ship.y = sector.size[1] - pad; ship.vy = -Math.abs(ship.vy) * 0.4; }

    // --- radiation leak
    for (const zone of this.zones) {
      if (Math.hypot(ship.x - zone.x, ship.y - zone.y) < zone.r) {
        ship.fuel -= zone.leak * raw;
      }
    }

    // --- debris contact
    for (const field of this.debris) {
      if (this.time - field.lastHit < COMBAT.collision.cooldown) continue;
      if (Math.hypot(ship.x - field.x, ship.y - field.y) < field.r) {
        field.lastHit = this.time;
        this.damageShip(HAZARDS.debris.damage * this.stats.collisionDamage);
        const a = Math.atan2(ship.y - field.y, ship.x - field.x);
        ship.vx += Math.cos(a) * HAZARDS.debris.jolt;
        ship.vy += Math.sin(a) * HAZARDS.debris.jolt;
        this.emit(ship.x, ship.y, { count: 10, colour: '#c8d4e4', speed: 120, life: 0.5 });
      }
    }

    // --- scanning
    const target = this.scanTarget();
    if (target) {
      const fill = (1 / target.scanTime) * this.stats.scanRate;
      if (input.scan) {
        target.progress = Math.min(1, target.progress + fill * raw);
        if (target.progress >= 1) this.chartBody(target);
      } else if (target.progress > 0) {
        target.progress = Math.max(0, target.progress - fill * HAZARDS.scanDecay * this.stats.scanDecay * raw);
      }
    }

    // --- combat
    this.battle.update(raw, input);

    // --- particles, camera
    this.updateParticles(raw);
    this.updateCamera(raw);

    // --- the clock
    if (ship.fuel <= 0) {
      ship.fuel = 0;
      ship.dead = 'out of fuel';
    } else if (ship.hull <= 0) {
      ship.hull = 0;
      ship.dead = 'hull breach';
    }
  }

  scanTarget() {
    const ship = this.ship;
    let best = null;
    let bestD = Infinity;
    for (const body of this.bodies) {
      if (body.scanned || body.claimedBy) continue;
      const d = Math.hypot(body.x - ship.x, body.y - ship.y) - body.r;
      if (d < SCAN_RANGE && d < bestD) {
        best = body;
        bestD = d;
      }
    }
    return best;
  }

  chartBody(body) {
    body.scanned = true;
    body.progress = 1;
    this.addSamples(body.payout);
    if (body.kind === 'ice') {
      const refill = Math.round(this.rng.range(HAZARDS.iceRefill[0], HAZARDS.iceRefill[1])) + this.stats.iceBonus;
      this.addFuel(refill);
      this.pushLog(`scooped ice · +${refill} fuel`);
    } else {
      this.pushLog(`logged ${body.name} · ${body.sample}`);
    }
    if (body.kind === 'oasis') {
      this.pushLog(`${body.name} is alive — best sample in the sector`);
    }
    if (body.freeUpgrade) {
      this.pendingUpgrade = body;
      this.pushLog(`${body.name} salvage locker still shut`);
    }
    this.emit(body.x, body.y, { count: 14, colour: body.def.glow, speed: 90, life: 0.7 });
  }

  consumeFuel(n) {
    this.ship.fuel = Math.max(0, this.ship.fuel - n);
  }

  deliver() {
    if (this.delivered) return null;
    const ship = this.ship;
    const charted = this.chartedCount;
    if (charted < this.sector.quota) return null;
    if (Math.hypot(ship.x - this.relay.x, ship.y - this.relay.y) > this.relay.r + SHIP.radius) return null;
    this.delivered = true;
    const bonus = Math.round((RELAY.bonusBase + RELAY.perCharted * charted) * this.stats.relayBonus);
    this.addSamples(bonus);
    ship.hull = Math.min(this.stats.maxHull, ship.hull + SHIP.hull.repairPerSector);
    this.pushLog(`relay settled · +${bonus} samples · chart complete`);
    this.emit(this.relay.x, this.relay.y, { count: 22, colour: PALETTE.fuel, speed: 140, life: 0.9 });
    return { bonus, charted };
  }

  damageShip(amount) {
    const ship = this.ship;
    ship.hull -= amount;
    this.camera.shake = Math.min(18, (this.camera.shake || 0) + amount * 0.6);
    if (ship.hull <= 0) {
      ship.hull = 0;
      ship.dead = 'hull breach';
    }
  }

  addFuel(n) {
    this.ship.fuel = Math.min(this.stats.maxFuel, this.ship.fuel + n);
  }

  addSamples(n) {
    this.samples = (this.samples || 0) + n;
  }

  pushLog(text) {
    this.log.push({ text, t: this.time });
    if (this.log.length > 10) this.log.shift();
  }

  // radio chatter from whoever last did something to the player, held three
  // seconds; and the rival event feed the agents panel reads.
  pushSubtitle(text, colour) {
    this.subtitle = { text, colour, t: this.time };
  }

  pushAgent(text, colour) {
    this.agentEvents.push({ text, colour, t: this.time });
    if (this.agentEvents.length > 24) this.agentEvents.shift();
  }

  // ---- particles -----------------------------------------------------------

  emit(x, y, { count = 8, colour = '#ffffff', speed = 100, life = 0.6, size = 2 } = {}) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: life * (0.6 + Math.random() * 0.6),
        maxLife: life,
        colour,
        size: size * (0.6 + Math.random() * 0.8)
      });
    }
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-1.4 * dt);
      p.vy *= Math.exp(-1.4 * dt);
    }
  }

  // ---- camera --------------------------------------------------------------

  setView(w, h) {
    this.camera.viewW = w;
    this.camera.viewH = h;
  }

  snap(x, y) {
    this.camera.x = x;
    this.camera.y = y;
    this.camera.shake = 0;
  }

  updateCamera(dt) {
    const cam = this.camera;
    const ship = this.ship;
    const k = 1 - Math.exp(-6 * dt);
    cam.x += (ship.x - cam.x) * k;
    cam.y += (ship.y - cam.y) * k;
    const w = this.sector.size[0];
    const h = this.sector.size[1];
    const halfW = (cam.viewW / 2) / cam.zoom;
    const halfH = (cam.viewH / 2) / cam.zoom;
    cam.x = Math.max(halfW, Math.min(w - halfW, cam.x));
    cam.y = Math.max(halfH, Math.min(h - halfH, cam.y));
    if (w < halfW * 2) cam.x = w * 0.5;
    if (h < halfH * 2) cam.y = h * 0.5;
    cam.shake = Math.max(0, (cam.shake || 0) * Math.exp(-6 * dt));
  }

  // ---- queries -------------------------------------------------------------

  get chartedCount() {
    return this.bodies.reduce((n, b) => n + (b.scanned ? 1 : 0), 0);
  }

  get claimedCount() {
    return this.bodies.reduce((n, b) => n + (b.claimedBy ? 1 : 0), 0);
  }

  get quotaMet() {
    return this.chartedCount >= this.sector.quota;
  }

  bodyAt(x, y, slack = 0) {
    for (const b of this.bodies) {
      if (Math.hypot(b.x - x, b.y - y) < b.r + slack) return b;
    }
    return null;
  }

  // ---- draw ----------------------------------------------------------------

  // One frame: the sky (screen space), then the world under the camera
  // transform (zones, fields, relay, bodies via draw.js's eight-step
  // renderer, ship, particles), then the console panels in screen space.

  draw(ctx) {
    const cam = this.camera;
    drawSky(ctx, cam.viewW, cam.viewH, cam, this.sky, this.time);

    const shakeX = (Math.random() - 0.5) * (cam.shake || 0);
    const shakeY = (Math.random() - 0.5) * (cam.shake || 0);
    ctx.save();
    ctx.translate(
      cam.viewW / 2 - cam.x * cam.zoom + shakeX,
      cam.viewH / 2 - cam.y * cam.zoom + shakeY
    );
    ctx.scale(cam.zoom, cam.zoom);

    // radiation zones
    for (const zone of this.zones) {
      ctx.beginPath();
      ctx.arc(zone.x, zone.y, zone.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(120,60,160,0.07)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(160,90,200,0.16)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // debris fields
    for (const field of this.debris) {
      ctx.beginPath();
      ctx.arc(field.x, field.y, field.r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(140,150,165,0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = 'rgba(150,160,175,0.5)';
      for (const piece of field.pieces) {
        ctx.beginPath();
        ctx.arc(piece.x, piece.y, piece.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // relay
    drawRelay(ctx, this.relay, this.quotaMet, this.time);

    // bodies — the eight-step renderer in draw.js; labels refuse overlaps
    resetLabelPlacer();
    setLabelBodies(this.bodies);
    for (const body of this.bodies) {
      drawPlanetBody(ctx, body, this.time);
    }

    // ship
    if (!this.ship.dead) {
      drawShipSilhouette(ctx, this.ship, this.time, cam.zoom, this.shipScale);
    }

    // combat layer
    this.battle.drawWorld(ctx);

    // particles
    drawParticles(ctx, this.particles);
    ctx.restore();

    // combat layer, screen space (banners)
    this.battle.drawScreen(ctx, cam.viewW, cam.viewH);

    // console, screen space
    if (!this.noHud) {
      drawStatusCard(ctx, this);
      drawLog(ctx, this);
    }
  }
}

// Upgrade table -> one stats object the whole game reads. Multipliers are
// applied per level (scanRate, relayBonus, scanDecay reduction, collision
// reduction, lance coil), flat bonuses are added per level (fuel, hull,
// lance damage, ice refill).

function computeStats(upgrades) {
  const stats = {
    maxFuel: 100,
    maxHull: SHIP.hull.max,
    scanRate: 1,
    scanDecay: 1,
    lanceDamage: COMBAT.lance.damage,
    lanceCooldown: COMBAT.lance.cooldown,
    iceBonus: 0,
    collisionDamage: 1,
    relayBonus: 1
  };
  for (const up of UPGRADES) {
    const level = upgrades[up.id] || 0;
    if (!level) continue;
    for (const [key, value] of Object.entries(up.effect)) {
      if (key === 'scanRate' || key === 'relayBonus') {
        stats[key] *= 1 + value * level;
      } else if (key === 'scanDecay' || key === 'collisionDamage') {
        stats[key] *= 1 - value * level;
      } else if (key === 'lanceCoil') {
        stats.lanceCooldown *= 1 - value * level;
      } else {
        stats[key] += value * level;
      }
    }
  }
  return stats;
}
