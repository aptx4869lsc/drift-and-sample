// battle.js — the combat layer.
//
// This module owns everything that shoots: the three rival surveyors (each
// with its name, colour, speed, scan rate and temperament driving its routing),
// the scavenger drones, the player's lance and every enemy bolt, the claim
// system that locks a body until the claimant is destroyed, hull damage and
// kills, rival respawn, the chain-kill banner with its shockwave and hitstop,
// taunts, and the combat effect layer (bolts, sparks, banners, rings). It
// never reads the DOM and holds no canvas: it mutates the game handed to it
// and draws through the two draw hooks the game calls.

import { RIVAL_DEFS, COMBAT, SHIP } from 'core';

const SCAN_REACH = 90;
const RIVAL_FIRE_RANGE = 720;
const DRONE_FIRE_RANGE = 520;
const RIVAL_HULL = { aggressive: 110, cautious: 130, reckless: 85 };
const TAUNTS = [
  "body's mine now, surveyor.",
  'keep drifting, cutter.',
  'the company will hear about this.',
  'your chart is late, little ship.'
];

function pairKey(a, b) {
  return [a, b].sort().join(':');
}

export class Battle {
  constructor(game) {
    this.game = game;
    this.rivals = [];
    this.drones = [];
    this.bolts = [];
    this.shockwaves = [];
    this.kills = [];
    this.banner = null;
    this.pairCd = new Map();
  }

  startSector() {
    const g = this.game;
    this.rivals = RIVAL_DEFS.map((def) => ({
      ...def,
      hp: RIVAL_HULL[def.temperament],
      maxHp: RIVAL_HULL[def.temperament],
      x: 0, y: 0, vx: 0, vy: 0, angle: 0,
      target: null,
      claims: [],
      dead: false,
      respawn: 0,
      fireCd: 0,
      claiming: false
    }));
    // jump-in points around the sector, away from the player's start
    const w = g.sector.size[0];
    const h = g.sector.size[1];
    const pts = [
      { x: w * 0.5, y: 120 },
      { x: w * 0.5, y: h - 120 },
      { x: 120, y: h * 0.5 }
    ];
    this.rivals.forEach((r, i) => {
      const p = pts[i % pts.length];
      r.x = p.x;
      r.y = p.y;
    });
    this.drones = [];
    for (let i = 0; i < g.sector.drones; i++) this.spawnDrone();
    this.bolts = [];
    this.kills = [];
    this.banner = null;
    this.shockwaves = [];
    this.pairCd.clear();
  }

  spawnDrone() {
    const g = this.game;
    const w = g.sector.size[0];
    const h = g.sector.size[1];
    const rng = g.rng;
    for (let attempt = 0; attempt < 100; attempt++) {
      const x = rng.range(200, w - 200);
      const y = rng.range(200, h - 200);
      if (Math.hypot(x - g.ship.x, y - g.ship.y) > 700) {
        this.drones.push({
          id: `drone-${this.drones.length}-${Math.floor(rng() * 1e6).toString(36)}`,
          x, y, vx: 0, vy: 0, angle: 0,
          hp: COMBAT.drone.hp, fireCd: 1, dead: false
        });
        return;
      }
    }
    this.drones.push({
      id: `drone-${this.drones.length}`,
      x: 200, y: 200, vx: 0, vy: 0, angle: 0,
      hp: COMBAT.drone.hp, fireCd: 1, dead: false
    });
  }

  // ---- simulation ----------------------------------------------------------

  update(dt, input) {
    const g = this.game;
    const ship = g.ship;
    this.updateRivals(dt, ship);
    this.updateDrones(dt, ship);
    this.updateBolts(dt, ship);
    this.updateEffects(dt);

    // the player's lance
    if (!ship.dead && input.fire && ship.fireCd <= 0) {
      ship.fireCd = g.stats.lanceCooldown;
      const a = ship.angle;
      this.bolts.push({
        x: ship.x + Math.cos(a) * 16,
        y: ship.y + Math.sin(a) * 16,
        vx: Math.cos(a) * COMBAT.lance.speed,
        vy: Math.sin(a) * COMBAT.lance.speed,
        life: COMBAT.lance.life,
        friendly: true,
        damage: g.stats.lanceDamage
      });
      g.emit(ship.x + Math.cos(a) * 18, ship.y + Math.sin(a) * 18, {
        count: 3, colour: '#bfe6ff', speed: 60, life: 0.15, size: 1.6
      });
    }
    if (ship.fireCd > 0) ship.fireCd -= dt;
  }

  updateRivals(dt, ship) {
    const g = this.game;
    for (const r of this.rivals) {
      if (r.dead) {
        r.respawn -= dt;
        if (r.respawn <= 0) this.reviveRival(r);
        continue;
      }
      this.steerRival(r, dt, ship);
      this.scanRival(r, dt);
      this.fireRival(r, dt, ship);
    }
  }

  steerRival(r, dt, ship) {
    const g = this.game;
    const w = g.sector.size[0];
    const h = g.sector.size[1];
    let tx;
    let ty;
    const dPlayer = Math.hypot(ship.x - r.x, ship.y - r.y);

    if (r.temperament === 'reckless' && !ship.dead) {
      // charges the player, ignores bodies while hull is hot
      tx = ship.x;
      ty = ship.y;
    } else if (r.temperament === 'aggressive' && dPlayer < 650 && !ship.dead) {
      tx = ship.x;
      ty = ship.y;
    } else if (r.temperament === 'cautious' && dPlayer < 550 && r.claims.length > 0 && !ship.dead) {
      // trades bodies for position: retreats rather than fights over them
      const a = Math.atan2(r.y - ship.y, r.x - ship.x);
      tx = r.x + Math.cos(a) * 300;
      ty = r.y + Math.sin(a) * 300;
    } else {
      if (!r.target || r.target.scanned || r.target.claimedBy) {
        r.target = this.nearestBody(r);
        r.claiming = false;
      }
      if (r.target) {
        tx = r.target.x;
        ty = r.target.y;
      } else {
        tx = w * 0.5;
        ty = h * 0.5;
      }
    }

    const dx = tx - r.x;
    const dy = ty - r.y;
    const d = Math.hypot(dx, dy) || 1;
    const desiredVx = (dx / d) * r.speed;
    const desiredVy = (dy / d) * r.speed;
    const k = 1 - Math.exp(-3 * dt);
    r.vx += (desiredVx - r.vx) * k;
    r.vy += (desiredVy - r.vy) * k;
    r.angle = Math.atan2(r.vy, r.vx);
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    r.x = Math.max(40, Math.min(w - 40, r.x));
    r.y = Math.max(40, Math.min(h - 40, r.y));
  }

  nearestBody(r) {
    const g = this.game;
    let best = null;
    let bestD = Infinity;
    for (const b of g.bodies) {
      if (b.scanned || b.claimedBy) continue;
      const d = Math.hypot(b.x - r.x, b.y - r.y);
      if (d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  scanRival(r, dt) {
    const g = this.game;
    if (!r.target || r.target.scanned || r.target.claimedBy) return;
    const d = Math.hypot(r.target.x - r.x, r.target.y - r.y) - r.target.r;
    if (d > SCAN_REACH) return;
    r.claiming = true;
    r.target.progress = Math.min(1, r.target.progress + (r.scanRate / r.target.scanTime) * dt);
    if (r.target.progress >= 1) {
      this.claimBody(r, r.target);
    }
  }

  claimBody(r, body) {
    const g = this.game;
    body.claimedBy = r;
    body.progress = 0;
    r.claims.push(body);
    g.pushLog(`${r.name} charted ${body.name}`);
    g.pushAgent(`charted ${body.name}`, r.colour);
    if (r.id === 'vega') {
      g.pushSubtitle(`"${TAUNTS[Math.floor(Math.random() * TAUNTS.length)]}"`, r.colour);
    }
    g.emit(body.x, body.y, { count: 10, colour: r.colour, speed: 80, life: 0.6 });
  }

  fireRival(r, dt, ship) {
    const g = this.game;
    if (ship.dead) return;
    if (r.fireCd > 0) {
      r.fireCd -= dt;
      return;
    }
    const d = Math.hypot(ship.x - r.x, ship.y - r.y);
    if (d > RIVAL_FIRE_RANGE) return;
    const a = Math.atan2(ship.y - r.y, ship.x - r.x);
    r.angle = a;
    r.fireCd = COMBAT.rivalBolt.cooldown;
    this.bolts.push({
      x: r.x + Math.cos(a) * 14,
      y: r.y + Math.sin(a) * 14,
      vx: Math.cos(a) * COMBAT.rivalBolt.speed,
      vy: Math.sin(a) * COMBAT.rivalBolt.speed,
      life: 1.6,
      friendly: false,
      damage: COMBAT.rivalBolt.damage,
      colour: r.colour
    });
    g.emit(r.x + Math.cos(a) * 16, r.y + Math.sin(a) * 16, {
      count: 3, colour: r.colour, speed: 50, life: 0.15, size: 1.4
    });
  }

  updateDrones(dt, ship) {
    const g = this.game;
    for (const d of this.drones) {
      if (d.dead) continue;
      const dx = ship.x - d.x;
      const dy = ship.y - d.y;
      const dist = Math.hypot(dx, dy) || 1;
      const speed = 260;
      const k = 1 - Math.exp(-2.5 * dt);
      d.vx += ((dx / dist) * speed - d.vx) * k;
      d.vy += ((dy / dist) * speed - d.vy) * k;
      d.angle = Math.atan2(d.vy, d.vx);
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.fireCd > 0) d.fireCd -= dt;
      if (d.fireCd <= 0 && dist < DRONE_FIRE_RANGE && !ship.dead) {
        d.fireCd = COMBAT.droneBolt.cooldown;
        const a = Math.atan2(ship.y - d.y, ship.x - d.x);
        this.bolts.push({
          x: d.x + Math.cos(a) * 10,
          y: d.y + Math.sin(a) * 10,
          vx: Math.cos(a) * COMBAT.droneBolt.speed,
          vy: Math.sin(a) * COMBAT.droneBolt.speed,
          life: 1.6,
          friendly: false,
          damage: COMBAT.droneBolt.damage,
          colour: '#8fa3b8'
        });
      }
    }
    this.handleCollisions(ship);
  }

  handleCollisions(ship) {
    const g = this.game;
    const enemies = [...this.rivals.filter((r) => !r.dead), ...this.drones.filter((d) => !d.dead)];
    for (const e of enemies) {
      const key = pairKey('ship', e.id);
      const until = this.pairCd.get(key);
      if (until && until > g.time) continue;
      if (Math.hypot(ship.x - e.x, ship.y - e.y) < 20) {
        this.pairCd.set(key, g.time + COMBAT.collision.cooldown);
        if (e.temperament !== undefined) {
          // ramming a rival hurts it too
          this.dealDamage(e, COMBAT.collision.rivalHit, ship.x, ship.y);
          g.damageShip(COMBAT.collision.shipHit * g.stats.collisionDamage);
          const a = Math.atan2(ship.y - e.y, ship.x - e.x);
          ship.vx += Math.cos(a) * 60;
          ship.vy += Math.sin(a) * 60;
        } else {
          this.dealDamage(e, COMBAT.collision.droneHit, ship.x, ship.y);
          g.damageShip(COMBAT.collision.shipHit * g.stats.collisionDamage);
        }
        g.emit((ship.x + e.x) / 2, (ship.y + e.y) / 2, {
          count: 12, colour: '#ffd9a0', speed: 140, life: 0.4
        });
      }
    }
    // expired pair cooldowns fall off
    const now = g.time;
    for (const [key, until] of this.pairCd) {
      if (until <= now) this.pairCd.delete(key);
    }
  }

  updateBolts(dt, ship) {
    const g = this.game;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      let gone = b.life <= 0;
      if (!gone) {
        if (b.friendly) {
          for (const r of this.rivals) {
            if (r.dead) continue;
            if (Math.hypot(r.x - b.x, r.y - b.y) < 16) {
              this.dealDamage(r, b.damage, b.x, b.y);
              gone = true;
              break;
            }
          }
          if (!gone) {
            for (const d of this.drones) {
              if (d.dead) continue;
              if (Math.hypot(d.x - b.x, d.y - b.y) < 12) {
                this.dealDamage(d, b.damage, b.x, b.y);
                gone = true;
                break;
              }
            }
          }
        } else if (!ship.dead && Math.hypot(ship.x - b.x, ship.y - b.y) < SHIP.radius + 4) {
          g.damageShip(b.damage * g.stats.collisionDamage);
          g.emit(b.x, b.y, { count: 8, colour: b.colour || '#ff9a6a', speed: 110, life: 0.35 });
          gone = true;
        }
      }
      if (gone) this.bolts.splice(i, 1);
    }
  }

  dealDamage(ent, amount, hx, hy) {
    const g = this.game;
    ent.hp -= amount;
    g.emit(hx, hy, { count: 6, colour: '#ffd9a0', speed: 90, life: 0.3, size: 1.6 });
    if (ent.hp > 0) return;
    if (ent.temperament !== undefined) {
      this.killRival(ent);
    } else {
      this.killDrone(ent);
    }
  }

  killRival(r) {
    const g = this.game;
    r.dead = true;
    r.respawn = COMBAT.rivalRespawn;
    r.target = null;
    // dropping every claim it holds, and dumping 14 fuel
    for (const b of r.claims) {
      b.claimedBy = null;
    }
    const dropped = r.claims.length;
    r.claims = [];
    g.addFuel(COMBAT.claimDropFuel);
    g.ship.kills = (g.ship.kills || 0) + 1;
    g.pushLog(`${r.name} down · ${dropped} claim${dropped === 1 ? '' : 's'} dropped · +${COMBAT.claimDropFuel} fuel`);
    g.pushAgent('hull cleared', r.colour);
    g.emit(r.x, r.y, { count: 26, colour: r.colour, speed: 180, life: 0.9 });
    g.camera.shake = Math.min(22, (g.camera.shake || 0) + 10);
    this.onKill(r.x, r.y);
  }

  killDrone(d) {
    const g = this.game;
    d.dead = true;
    g.addFuel(COMBAT.drone.dropFuel);
    g.ship.kills = (g.ship.kills || 0) + 1;
    g.pushLog(`drone scavenged · +${COMBAT.drone.dropFuel} fuel`);
    g.emit(d.x, d.y, { count: 14, colour: '#c8d4e4', speed: 120, life: 0.5 });
    this.onKill(d.x, d.y);
  }

  // three hulls inside a six-second window: the one piece of spectacle
  onKill(x, y) {
    const g = this.game;
    this.kills.push(g.time);
    while (this.kills.length && g.time - this.kills[0] > COMBAT.chain.window) {
      this.kills.shift();
    }
    const n = this.kills.length;
    if (n === 2) {
      this.banner = { text: '×2 CHAIN / HULLS CLEARED', t: g.time, colour: '#e8b45a' };
    } else if (n >= 3) {
      this.banner = { text: '×3 CHAIN / HULLS CLEARED', t: g.time, colour: '#e8665a' };
      this.shockwaves.push({ x, y, t: 0 });
      g.camera.shake = Math.min(26, (g.camera.shake || 0) + 18);
      g.hitStop = 0.2;
      g.addFuel(COMBAT.chain.fuel);
      g.pushLog(`chain kill · +${COMBAT.chain.fuel} fuel from the relay`);
      this.kills = [];
    }
  }

  reviveRival(r) {
    const g = this.game;
    const w = g.sector.size[0];
    const h = g.sector.size[1];
    // jump-in point on the edge away from the player
    const sides = [
      { x: 120, y: g.ship.y },
      { x: w - 120, y: g.ship.y },
      { x: r.x, y: 120 },
      { x: r.x, y: h - 120 }
    ];
    let best = sides[0];
    let bestD = -1;
    for (const s of sides) {
      const d = Math.hypot(s.x - g.ship.x, s.y - g.ship.y);
      if (d > bestD) {
        bestD = d;
        best = s;
      }
    }
    r.x = best.x;
    r.y = best.y;
    r.vx = 0;
    r.vy = 0;
    r.hp = r.maxHp;
    r.dead = false;
    r.target = null;
    r.fireCd = 1.5;
    g.pushLog(`${r.name} back in the water`);
    g.pushAgent('respawned', r.colour);
  }

  updateEffects(dt) {
    const g = this.game;
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.t += dt;
      if (s.t > 1.1) this.shockwaves.splice(i, 1);
    }
    if (this.banner && g.time - this.banner.t > 1.8) this.banner = null;
  }

  // ---- draw ----------------------------------------------------------------

  drawWorld(ctx) {
    for (const r of this.rivals) {
      if (r.dead) continue;
      this.drawRival(ctx, r);
    }
    for (const d of this.drones) {
      if (d.dead) continue;
      this.drawDrone(ctx, d);
    }
    this.drawBolts(ctx);
    this.drawShockwaves(ctx);
  }

  drawScreen(ctx, w, h) {
    if (this.banner) {
      const age = this.game.time - this.banner.t;
      const a = age < 0.2 ? age / 0.2 : Math.max(0, 1 - (age - 0.4) / 1.4);
      const colour = this.banner.colour;
      // the shockwave ring behind the banner, within 160 px of its centre
      for (let ring = 0; ring < 3; ring++) {
        const tr = Math.max(0, age - ring * 0.12);
        const rad = 30 + tr * 130;
        const ra = Math.max(0, 1 - tr / 1.1);
        ctx.strokeStyle = `rgba(232,102,90,${ra * 0.7})`;
        ctx.lineWidth = 3 - ring;
        ctx.beginPath();
        ctx.arc(740, 190, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.save();
      ctx.globalAlpha = Math.min(1, a);
      ctx.translate(740, 190);
      ctx.fillStyle = colour;
      ctx.shadowBlur = 24;
      ctx.shadowColor = colour;
      ctx.textAlign = 'center';
      ctx.font = '700 40px system-ui, sans-serif';
      ctx.fillText(this.banner.text, 0, 0);
      ctx.restore();
    }
  }

  drawRival(ctx, r) {
    const S = 1.6; // rivals read at the same scale as the staged ship
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.angle);
    ctx.scale(S, S);
    // body — the same survey-craft silhouette as the player ship
    const grad = ctx.createLinearGradient(0, -5, 0, 5);
    grad.addColorStop(0, '#e8eef6');
    grad.addColorStop(1, '#5d718c');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(-9, -4);
    ctx.lineTo(-7, 0);
    ctx.lineTo(-9, 4);
    ctx.closePath();
    ctx.fill();
    // swept wings in the rival's colour
    ctx.fillStyle = r.colour;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(3, -2.6);
    ctx.lineTo(-6, -8.5);
    ctx.lineTo(-8, -3.4);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(3, 2.6);
    ctx.lineTo(-6, 8.5);
    ctx.lineTo(-8, 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    // cockpit canopy
    ctx.fillStyle = '#24384a';
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(3.5, -2.2);
    ctx.lineTo(3.5, 2.2);
    ctx.closePath();
    ctx.fill();
    // engine nozzles
    ctx.fillStyle = '#39424f';
    ctx.fillRect(-10, -3, 2.4, 2.4);
    ctx.fillRect(-10, 0.6, 2.4, 2.4);
    // engine wash in the rival's colour
    ctx.fillStyle = r.colour;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(-10, -1.8);
    ctx.lineTo(-17, 0);
    ctx.lineTo(-10, 1.8);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();
    // hp bar when hurt
    if (r.hp < r.maxHp) {
      ctx.fillStyle = 'rgba(8,14,24,0.6)';
      ctx.fillRect(r.x - 20, r.y - 28, 40, 4);
      ctx.fillStyle = r.colour;
      ctx.fillRect(r.x - 20, r.y - 28, 40 * (r.hp / r.maxHp), 4);
    }
    // name tag (the cover silences every world-space word)
    if (!r.silent) {
      ctx.save();
      ctx.fillStyle = r.colour;
      ctx.globalAlpha = 0.85;
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(r.name, r.x, r.y - 36);
      ctx.restore();
    }
  }

  drawDrone(ctx, d) {
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.angle);
    ctx.fillStyle = '#39424f';
    ctx.strokeStyle = '#8fa3b8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-5, -5);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8665a';
    ctx.beginPath();
    ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawBolts(ctx) {
    for (const b of this.bolts) {
      const len = 14;
      const a = Math.atan2(b.vy, b.vx);
      ctx.save();
      ctx.strokeStyle = b.friendly ? '#bfe6ff' : (b.colour || '#ff9a6a');
      ctx.lineWidth = b.friendly ? 2 : 1.6;
      ctx.shadowBlur = 8;
      ctx.shadowColor = ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - Math.cos(a) * len, b.y - Math.sin(a) * len);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawShockwaves(ctx) {
    for (const s of this.shockwaves) {
      for (let ring = 0; ring < 3; ring++) {
        const t = Math.max(0, s.t - ring * 0.12);
        const rad = 40 + t * 420;
        const a = Math.max(0, 1 - t / 1.1);
        ctx.strokeStyle = `rgba(232,180,90,${a * 0.7})`;
        ctx.lineWidth = 3 - ring;
        ctx.beginPath();
        ctx.arc(s.x, s.y, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
}
