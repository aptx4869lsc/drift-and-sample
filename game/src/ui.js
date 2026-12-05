// ui.js — every panel and every screen.
//
// This module owns the rest of the console (chart, agents panel with its
// event feed, compass wedge, radio subtitle) and every screen: title with
// key art behind a gradient scrim, menu, upgrade table, codex, pause, run
// summary and credits. Every export is a stateless draw function over a
// canvas context: nothing here keeps state, reads the DOM or mutates the
// game. main.js owns which screen is up, the button rectangles (so it can
// hit-test clicks against the same geometry ui.js draws) and calls in here
// once per frame with whatever the screen needs.

import { BODY_KINDS, KIND_IDS, UPGRADES, rgba, rngFromString } from 'core';
import { makeSky, drawSky, drawBody, drawShip } from 'draw';

function text(ctx, str, x, y, opts = {}) {
  const {
    size = 12, colour = '#9fb4cc', alpha = 1, spacing = 0,
    align = 'left', bold = false
  } = opts;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colour;
  ctx.textAlign = align;
  ctx.font = `${bold ? '700 ' : ''}${size}px system-ui, sans-serif`;
  if (spacing) ctx.letterSpacing = `${spacing}em`;
  ctx.fillText(String(str).toUpperCase(), x, y);
  ctx.restore();
}

function panel(ctx, x, y, w, h, accent = 'rgba(120,160,200,0.18)') {
  ctx.fillStyle = 'rgba(8,14,24,0.55)';
  ctx.beginPath();
  const r = 8;
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function button(ctx, b) {
  const { x, y, w, h, label, accent = '#63b8e8', dim = false } = b;
  ctx.fillStyle = dim ? 'rgba(8,14,24,0.4)' : 'rgba(8,14,24,0.7)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = dim ? 'rgba(120,160,200,0.12)' : accent;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  text(ctx, label, x + w / 2, y + h / 2 + 6, {
    size: 15, colour: dim ? '#5d718c' : '#cfe3f2', align: 'center', bold: true
  });
}

function wrap(ctx, str, maxChars) {
  const words = String(str).split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if ((line + ' ' + word).trim().length > maxChars) {
      lines.push(line.trim());
      line = word;
    } else {
      line += ' ' + word;
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

// ---------------------------------------------------------------------------
// In-game panels
// ---------------------------------------------------------------------------

// Top right: 230 x 150, sector aspect preserved. Dots for bodies, ring for
// the ship, diamond for the relay, small square for a claim in the
// claimant's colour.
export function drawChart(ctx, game, x, y, w, h) {
  panel(ctx, x, y, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // the mini-map box, inset so every element keeps its margin
  const mx = x + 10;
  const my = y + 30;
  const mw = w - 20;
  const mh = h - 44;
  ctx.strokeStyle = 'rgba(120,160,200,0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(mx, my, mw, mh);

  // normalised positions inside the map box
  const sw = game.sector.size[0];
  const sh = game.sector.size[1];
  const nx = (p) => mx + (p.x / sw) * mw;
  const ny = (p) => my + (p.y / sh) * mh;

  // relay diamond
  ctx.save();
  ctx.translate(nx(game.relay), ny(game.relay));
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = game.quotaMet ? 'rgba(99,184,232,0.9)' : 'rgba(99,184,232,0.6)';
  ctx.fillRect(-4, -4, 8, 8);
  ctx.restore();

  // the six nearest bodies as small discs
  const ship = game.ship;
  const six = game.bodies
    .map((b) => ({ b, d: Math.hypot(b.x - ship.x, b.y - ship.y) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 6)
    .map((e) => e.b);
  for (const b of six) {
    ctx.beginPath();
    ctx.arc(nx(b), ny(b), 3, 0, Math.PI * 2);
    ctx.fillStyle = b.scanned ? 'rgba(111,211,154,0.95)' : (b.claimedBy ? b.claimedBy.colour : rgba(b.def.base, 0.95));
    ctx.fill();
  }

  // the ship: a faint ring plus a 4 px arrow in the accent colour
  ctx.beginPath();
  ctx.arc(nx(ship), ny(ship), 7, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(207,227,242,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const sa = Math.atan2(game.relay.y - ship.y, game.relay.x - ship.x);
  ctx.save();
  ctx.translate(nx(ship), ny(ship));
  ctx.rotate(sa);
  ctx.fillStyle = '#63b8e8';
  ctx.beginPath();
  ctx.moveTo(5, 0);
  ctx.lineTo(-3, -3);
  ctx.lineTo(-3, 3);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // the RELAY caption: exactly one, right-aligned inside the box's inner edge
  text(ctx, 'RELAY', x + w - 8, y + h - 18, { size: 10, colour: '#9fb4cc', align: 'right', spacing: 0.1 });
  ctx.restore();

  text(ctx, 'CHART', x + 12, y + 22, { size: 12, colour: '#9fb4cc', spacing: 0.12, bold: true });
}

// Below the chart: each rival as a colour chip, its name, its claimed
// count, and a scrolling event feed of what it did.
export function drawAgents(ctx, game, x, y, w, h) {
  const rivals = game.battle.rivals;
  panel(ctx, x, y, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  text(ctx, 'AGENTS', x + 12, y + 22, { size: 12, colour: '#9fb4cc', spacing: 0.12, bold: true });

  rivals.forEach((r, i) => {
    // fixed 65 px rows: name + claimed value on one baseline, status line
    // 18 px lower in the dimmer colour, a clear gap before the next row
    const ry = y + 34 + i * 65;
    // colour chip
    ctx.fillStyle = r.colour;
    ctx.fillRect(x + 12, ry - 10, 8, 22);
    text(ctx, r.name, x + 30, ry, { size: 13, colour: r.colour, bold: true });
    text(ctx, `${r.claims.length} CLAIMED`, x + w - 12, ry, {
      size: 12, colour: '#cfe3f2', align: 'right'
    });
    text(ctx, rivalActivity(r, game), x + 30, ry + 18, { size: 11, colour: '#5d718c' });
    if (r.dead) {
      const left = Math.max(0, Math.ceil(r.respawn));
      text(ctx, `respawning in ${left}s`, x + w - 12, ry + 18, {
        size: 11, colour: '#5d718c', align: 'right'
      });
    }
  });

  // event feed: its own block below the rows, 14 px spacing, four lines max,
  // anchored under the last row
  const feed = game.agentEvents.slice(-4);
  const feedY = y + 34 + rivals.length * 65 + 8;
  feed.forEach((ev, i) => {
    const a = 0.45 + 0.4 * ((i + 1) / Math.max(1, feed.length));
    ctx.fillStyle = ev.colour;
    ctx.globalAlpha = a;
    ctx.fillRect(x + 12, feedY + i * 14 - 4, 5, 5);
    ctx.globalAlpha = 1;
    text(ctx, ev.text, x + 24, feedY + i * 14, { size: 10, colour: '#8fa3b8', alpha: a });
  });
  ctx.restore();
}

// The sector chart: a 560 x 430 panel listing the six nearest bodies with
// their names, distances in kilometres and states, a mini-map with the ship,
// a thin route line to the nearest uncharted body, and its own compass rose.
// Every label is at least 20 px at 1600 wide so it survives a 768-wide sheet.
export function drawSectorPanel(ctx, game, x, y, w, h) {
  panel(ctx, x, y, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  text(ctx, 'SECTOR CHART', x + 20, y + 34, { size: 22, colour: '#cfe3f2', spacing: 0.1, bold: true });
  const scanning = game.bodies.find((b) => b.progress > 0 && !b.scanned && !b.claimedBy);
  const pct = scanning ? Math.round(scanning.progress * 100) : null;
  const subline = scanning ? '6 BODIES · SURVEYING ' + pct + '%' : '6 BODIES';
  text(ctx, subline, x + 20, y + 56, { size: 13, colour: '#5d718c', spacing: 0.1 });

  // the six nearest bodies to the ship
  const ship = game.ship;
  const six = game.bodies
    .map((b) => ({ b, d: Math.hypot(b.x - ship.x, b.y - ship.y) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 6)
    .map((e) => e.b);
  const target = six.find((b) => !b.scanned && !b.claimedBy) || null;

  // mini-map with the ship, the bodies and the route line
  const mx = x + 20;
  const my = y + 72;
  const mw = w - 40;
  const mh = 148;
  ctx.strokeStyle = 'rgba(120,160,200,0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(mx, my, mw, mh);
  const pts = [ship, ...six];
  const minX = Math.min(...pts.map((p) => p.x)) - 60;
  const maxX = Math.max(...pts.map((p) => p.x)) + 60;
  const minY = Math.min(...pts.map((p) => p.y)) - 60;
  const maxY = Math.max(...pts.map((p) => p.y)) + 60;
  const sx = (p) => mx + ((p.x - minX) / (maxX - minX)) * mw;
  const sy = (p) => my + ((p.y - minY) / (maxY - minY)) * mh;
  if (target) {
    // the thin route line from the ship to the nearest uncharted body
    ctx.strokeStyle = 'rgba(99,184,232,0.8)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(sx(ship), sy(ship));
    ctx.lineTo(sx(target), sy(target));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const b of six) {
    ctx.beginPath();
    ctx.arc(sx(b), sy(b), 7, 0, Math.PI * 2);
    ctx.fillStyle = b.scanned ? 'rgba(111,211,154,0.95)' : (b.claimedBy ? b.claimedBy.colour : rgba(b.def.base, 0.95));
    ctx.fill();
  }
  // the ship
  ctx.beginPath();
  ctx.arc(sx(ship), sy(ship), 9, 0, Math.PI * 2);
  ctx.strokeStyle = '#cfe3f2';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#cfe3f2';
  ctx.beginPath();
  ctx.arc(sx(ship), sy(ship), 3, 0, Math.PI * 2);
  ctx.fill();

  // the list: name, distance in km, state
  six.forEach((b, i) => {
    const ry = y + 238 + i * 24;
    const km = Math.hypot(b.x - ship.x, b.y - ship.y) / 10;
    text(ctx, b.name, x + 20, ry, { size: 20, colour: '#cfe3f2', bold: true });
    text(ctx, `${km.toFixed(1)} KM`, x + w - 20, ry, { size: 16, colour: '#9fb4cc', align: 'right' });
    let state = 'UNCHARTED';
    let stateColour = '#5d718c';
    if (b.scanned) {
      state = 'CHARTED';
      stateColour = '#6fd39a';
    } else if (b.claimedBy) {
      state = `${b.claimedBy.name} CLAIM`;
      stateColour = b.claimedBy.colour;
    }
    text(ctx, state, x + 20, ry + 20, { size: 15, colour: stateColour, spacing: 0.08 });
  });

  // the panel's own compass rose: top-right of the chart box, inset 14 px,
  // shrunk to r 9 so it clears the last list row
  const rx = mx + mw - 14;
  const ry = my + 14;
  ctx.strokeStyle = 'rgba(159,180,204,0.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(rx, ry, 9, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(rx + Math.cos(a) * 4, ry + Math.sin(a) * 4);
    ctx.lineTo(rx + Math.cos(a) * 9, ry + Math.sin(a) * 9);
    ctx.stroke();
  }
  text(ctx, 'N', rx, ry - 16, { size: 11, colour: '#9fb4cc', align: 'center', bold: true });

  // a live scan's status: raised 10 px off the border, 16 px inner padding
  if (pct !== null) {
    text(ctx, `SURVEYING ${pct}%`, x + 20, y + h - 16, {
      size: 15, colour: '#63b8e8', bold: true
    });
  }
  ctx.restore();
}

// The cover scrim: full frame, drawn after the world layer and before the
// HUD cards and the title, so the world reads as a dimmed backdrop.
export function drawCoverScrim(ctx, w, h) {
  ctx.fillStyle = 'rgba(5,9,18,0.62)';
  ctx.fillRect(0, 0, w, h);
}

// The cover lockup: title block only, drawn above the scrim. Canvas
// primitives only, in the same face as the rest of the HUD.
export function drawCoverLockup(ctx, w, h, timeSec) {
  const cx = w / 2;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '60px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.letterSpacing = '0.18em';

  // stronger halo: two blurred dark copies, 3 px and 7 px offsets, before
  // the crisp text
  ctx.fillStyle = 'rgba(4,6,12,0.45)';
  ctx.save();
  ctx.shadowColor = 'rgba(4,6,12,0.45)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 3;
  ctx.fillText('DRIFT & SAMPLE', cx, 292);
  ctx.restore();
  ctx.save();
  ctx.shadowColor = 'rgba(4,6,12,0.45)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetX = 7;
  ctx.shadowOffsetY = 7;
  ctx.fillText('DRIFT & SAMPLE', cx, 297);
  ctx.restore();

  // the crisp wordmark
  ctx.fillStyle = 'rgba(236,244,255,0.95)';
  ctx.fillText('DRIFT & SAMPLE', cx, 290);

  // 1 px rule, centred
  ctx.letterSpacing = '0em';
  ctx.strokeStyle = 'rgba(120,200,190,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 260, 322);
  ctx.lineTo(cx + 260, 322);
  ctx.stroke();

  // subtitle
  ctx.font = '20px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.letterSpacing = '0.08em';
  ctx.fillStyle = 'rgba(207,227,242,0.7)';
  ctx.fillText('a survey run through the quiet shelf', cx, 358);

  // pulsing prompt, 1.6 s between 0.45 and 0.85
  const pulse01 = 0.5 + 0.5 * Math.sin((timeSec / 1.6) * Math.PI * 2);
  ctx.fillStyle = `rgba(207,227,242,${0.45 + 0.4 * pulse01})`;
  ctx.fillText('PRESS SPACE TO DRIFT', cx, 660);
  ctx.restore();
}

// The cover: a flat tactical survey chart for the quiet shelf — pure
// layout, lines, dots and type. No shaded discs, no gradients, no glow.
// Coordinates are 1280x720; the render scales 1.25.
export function drawCoverChart(ctx, w, h) {
  const S = 1.25; // 1280 -> 1600
  const px = (v) => v * S;
  const K = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };

  // background
  ctx.fillStyle = '#05080f';
  ctx.fillRect(0, 0, w, h);

  // two soft nebula washes, overlapping radial gradients
  const neb1 = ctx.createRadialGradient(px(300), px(220), 10, px(300), px(220), px(420));
  neb1.addColorStop(0, 'rgba(42,74,122,1.0)');
  neb1.addColorStop(1, 'rgba(42,74,122,0)');
  ctx.fillStyle = neb1;
  ctx.fillRect(0, 0, w, h);
  const neb2 = ctx.createRadialGradient(px(980), px(560), 10, px(980), px(560), px(380));
  neb2.addColorStop(0, 'rgba(74,47,106,0.85)');
  neb2.addColorStop(1, 'rgba(74,47,106,0)');
  ctx.fillStyle = neb2;
  ctx.fillRect(0, 0, w, h);

  // faint grid every 80 px
  ctx.strokeStyle = K('#1a2740', 0.13);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = px(80); gx < w; gx += px(80)) {
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
  }
  for (let gy = px(80); gy < h; gy += px(80)) {
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
  }
  ctx.stroke();

  // tick marks along the frame edge
  ctx.strokeStyle = K('#7d8ea6', 0.30);
  ctx.beginPath();
  for (let tx = px(80); tx < w; tx += px(80)) {
    ctx.moveTo(tx, 0);
    ctx.lineTo(tx, px(8));
    ctx.moveTo(tx, h);
    ctx.lineTo(tx, h - px(8));
  }
  for (let ty = px(80); ty < h; ty += px(80)) {
    ctx.moveTo(0, ty);
    ctx.lineTo(px(8), ty);
    ctx.moveTo(w, ty);
    ctx.lineTo(w - px(8), ty);
  }
  ctx.stroke();

  // soft vignette at 0.25
  const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) / 2);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);

  // title lockup, top left
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = '700 34px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.letterSpacing = '0.14em';
  ctx.fillStyle = '#eaf2ff';
  ctx.fillText('DRIFT & SAMPLE', px(56), px(44));
  ctx.font = '13px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.letterSpacing = '0.06em';
  ctx.fillStyle = '#7d8ea6';
  ctx.fillText('a survey run through the quiet shelf', px(58), px(92));
  // 2 px mint rule under the subtitle (shortened so the banner clears it)
  ctx.letterSpacing = '0em';
  ctx.strokeStyle = K('#6fe0c8', 0.55);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px(58), px(112));
  ctx.lineTo(px(58) + px(220), px(112));
  ctx.stroke();
  ctx.restore();

  // event banner, top centre-left: a scan-complete notice over the chart
  const bnX = px(470);
  const bnY = px(118);
  const bnW = px(360);
  const bnH = px(46);
  ctx.fillStyle = 'rgba(10,18,32,0.88)';
  ctx.fillRect(bnX, bnY, bnW, bnH);
  ctx.strokeStyle = '#24384f';
  ctx.lineWidth = 1;
  ctx.strokeRect(bnX, bnY, bnW, bnH);
  ctx.fillStyle = '#6fe0c8';
  ctx.fillRect(bnX, bnY, px(3), bnH);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#eaf2ff';
  ctx.font = '700 13px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.fillText('SCAN COMPLETE ﾷ NINE FATHOMS', bnX + px(14), bnY + px(19));
  ctx.fillStyle = '#7d8ea6';
  ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.fillText('SAMPLE LOGGED ﾷ SCORE 1,240', bnX + px(14), bnY + px(35));

  // chart field frame
  const fx = px(56);
  const fy = px(150);
  const fw = px(1180 - 56);
  const fh = px(640 - 150);
  ctx.strokeStyle = K('#7d8ea6', 0.35);
  ctx.lineWidth = 1;
  ctx.strokeRect(fx, fy, fw, fh);

  // starfield: 260 stars clustered toward the chart field, 8 with rings
  const rng = rngFromString('cover-stars');
  const stars = [];
  for (let i = 0; i < 260; i++) {
    // clustered toward the chart field, with a tail across the frame
    const t = Math.pow(rng(), 0.7);
    const nx = fx + rng() * fw * (0.2 + 0.8 * t) + (rng() - 0.5) * px(120);
    const ny = fy + rng() * fh * (0.2 + 0.8 * t) + (rng() - 0.5) * px(90);
    const nr = 1 + rng() * 4;
    const na = 0.35 + rng() * 0.65;
    stars.push({ x: nx, y: ny, r: nr, a: na, ring: rng() < 0.031 });
  }
  stars.forEach((s) => {
    ctx.fillStyle = K('#e8f2ff', s.a);
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * S, 0, Math.PI * 2);
    ctx.fill();
    if (s.ring) {
      ctx.strokeStyle = K('#e8f2ff', Math.min(0.9, s.a + 0.15));
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(s.x, s.y, (s.r + 3) * S, 0, Math.PI * 2);
      ctx.stroke();
    }
  });

  // the flat two-tone planet, lower-left: r 42 at (176,486)
  const plx = px(176);
  const ply = px(486);
  const plr = px(42);
  ctx.fillStyle = '#2c3c55';
  ctx.beginPath();
  ctx.arc(plx, ply, plr, 0, Math.PI * 2);
  ctx.fill();
  // lit crescent on its left, plus a 1 px rim so it separates from the sky
  ctx.save();
  ctx.beginPath();
  ctx.arc(plx, ply, plr, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#a8bfdb';
  ctx.beginPath();
  ctx.arc(plx - plr * 0.55, ply, plr * 1.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(207,224,245,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(plx, ply, plr, 0, Math.PI * 2);
  ctx.stroke();

  // top-right gets type, not art
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.letterSpacing = '0.08em';
  ctx.fillStyle = '#5f7590';
  ctx.fillText('SECTOR 07 ﾷ QUIET SHELF', px(980), px(196));
  ctx.letterSpacing = '0em';
  ctx.strokeStyle = '#1b2a3d';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px(980), px(212));
  ctx.lineTo(px(980) + px(220), px(212));
  ctx.stroke();
  ctx.restore();

  // scan pulse at NINE FATHOMS: three concentric mint circles under the ring,
  // drawn before the waypoints so the ring and label sit on top of it
  const pulseX = px(700);
  const pulseY = px(300);
  ctx.save();
  ctx.lineWidth = 2 * S;
  ctx.strokeStyle = K('#6fe0c8', 0.25);
  ctx.beginPath(); ctx.arc(pulseX, pulseY, px(34), 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = K('#6fe0c8', 0.45);
  ctx.beginPath(); ctx.arc(pulseX, pulseY, px(24), 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = K('#6fe0c8', 0.75);
  ctx.beginPath(); ctx.arc(pulseX, pulseY, px(14), 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = K('#6fe0c8', 0.8);
  ctx.beginPath(); ctx.arc(pulseX, pulseY, px(6), 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // six waypoints threaded left to right; labels flip off any circle
  const wps = [
    [250, 258, 'SALT HALO'],
    [430, 520, 'BRINE CORE'],
    [700, 300, 'NINE FATHOMS'],
    [884, 480, 'CINDER BRIGHT'],
    [1048, 580, 'QUIET SHELF'],
    [1150, 198, 'RELAY']
  ];
  const circles = [
    { x: plx, y: ply, r: plr },
    ...stars.map((s) => ({ x: s.x, y: s.y, r: (s.r + (s.ring ? 3 : 0)) * S + px(2) }))
  ];
  const collisions = [];
  ctx.font = '700 15px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.textAlign = 'left';
  const labelPlacements = [];
  wps.forEach(([x, y, label]) => {
    const wx = px(x);
    const wy = px(y);
    ctx.strokeStyle = '#8fe8d4';
    ctx.lineWidth = 3 * S;
    ctx.beginPath();
    ctx.arc(wx, wy, px(7), 0, Math.PI * 2);
    ctx.stroke();
    // candidate label sides, right first, each at least 10 px clear
    const lw = measureW(ctx, label);
    const cands = [
      [wx + px(17), wy + px(5)],
      [wx - px(17) - lw, wy + px(5)],
      [wx, wy - px(18)],
      [wx, wy + px(24)]
    ];
    let placed = null;
    for (const [lx, ly] of cands) {
      const box = { x0: lx - px(2), x1: lx + lw + px(2), y0: ly - px(15), y1: ly + px(5) };
      const hit = circles.some((c) => rectCircle(box, c));
      if (!hit) {
      placed = [lx, ly];
      break;
      }
    }
    if (!placed) {
      placed = cands[0];
      collisions.push(label);
    }
    labelPlacements.push({ label, x: placed[0], y: placed[1] });
  });
  labelPlacements.forEach(({ label, x, y }) => {
    // 3 px dark shadow so the label never sits on a star
    ctx.save();
    ctx.shadowColor = 'rgba(5,8,15,0.9)';
    ctx.shadowBlur = 3;
    ctx.fillStyle = '#dbe8f8';
    ctx.fillText(label, x, y);
    ctx.restore();
  });

  // route: visited segments (first four) solid mint; the last two dashed amber
  ctx.lineWidth = 2.5 * S;
  ctx.beginPath();
  wps.forEach(([x, y], i) => {
    if (i > 3) return;
    const wx = px(x);
    const wy = px(y);
    if (i === 0) ctx.moveTo(wx, wy);
    else ctx.lineTo(wx, wy);
  });
  ctx.strokeStyle = K('#6fe0c8', 0.7);
  ctx.stroke();
  ctx.setLineDash([px(7), px(7)]);
  ctx.strokeStyle = K('#e8b04b', 0.85);
  ctx.beginPath();
  ctx.moveTo(px(700), px(300));
  ctx.lineTo(px(884), px(480));
  ctx.lineTo(px(1048), px(580));
  ctx.lineTo(px(1150), px(198));
  ctx.stroke();
  ctx.setLineDash([]);

  // ship marker on the QUIET SHELF -> RELAY leg at (1090,400): a flat swept
  // dart with a three-segment engine trail behind it
  const sx = px(1090);
  const sy = px(400);
  const sa = Math.atan2(px(198) - sy, px(1150) - sx);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(sa);
  // three-segment trail, total 46 px, tapering back
  ctx.fillStyle = K('#6fe0c8', 0.14);
  ctx.beginPath(); ctx.moveTo(-15, -2); ctx.lineTo(-38, -0.5); ctx.lineTo(-38, 0.5); ctx.lineTo(-15, 2); ctx.closePath(); ctx.fill();
  ctx.fillStyle = K('#6fe0c8', 0.30);
  ctx.beginPath(); ctx.moveTo(-13, -3.5); ctx.lineTo(-31, -1); ctx.lineTo(-31, 1); ctx.lineTo(-13, 3.5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = K('#6fe0c8', 0.55);
  ctx.beginPath(); ctx.moveTo(-11, -5); ctx.lineTo(-24, -1.6); ctx.lineTo(-24, 1.6); ctx.lineTo(-11, 5); ctx.closePath(); ctx.fill();
  // swept dart body, 30 px, pointing up-right along the leg
  ctx.fillStyle = '#f4f9ff';
  ctx.strokeStyle = '#0b1220';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(15, 0);
  ctx.lineTo(-8, -6);
  ctx.lineTo(-4, 0);
  ctx.lineTo(-8, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // two small wing fins
  ctx.fillStyle = '#d8e6f5';
  ctx.beginPath(); ctx.moveTo(2, -4); ctx.lineTo(-6, -11); ctx.lineTo(-7, -4); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(2, 4); ctx.lineTo(-6, 11); ctx.lineTo(-7, 4); ctx.closePath(); ctx.fill();
  ctx.restore();
  // VEGA-9 beneath, 8 px clear of the trail
  ctx.save();
  ctx.shadowColor = 'rgba(5,8,15,0.9)';
  ctx.shadowBlur = 3;
  ctx.fillStyle = '#dbe8f8';
  ctx.font = '12px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.fillText('VEGA-9', sx - px(20), sy + px(30));
  ctx.restore();

  // floating collect text at (742,268)
  ctx.fillStyle = '#6fe0c8';
  ctx.font = '700 14px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.fillText('+32 FUEL', px(742), px(268));
  ctx.fillStyle = '#8fa3ba';
  ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.fillText('+1 SAMPLE', px(742), px(288));

  // log lines, bottom-left above the strip
  ctx.fillStyle = '#b0c2d8';
  ctx.font = '13px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.fillText('ORION-3 CHARTED NINE FATHOMS', px(56), px(596));
  ctx.fillText('SCOOPED ICE · +32 FUEL', px(56), px(620));

  // status strip along the bottom
  const stripY = px(660);
  const stripH = px(40);
  ctx.fillStyle = 'rgba(10,18,32,0.9)';
  ctx.fillRect(0, stripY, w, stripH);
  ctx.strokeStyle = '#24384f';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, stripY);
  ctx.lineTo(w, stripY);
  ctx.stroke();
  ctx.strokeStyle = '#1b2a3d';
  ctx.lineWidth = 1;
  const cells = [
    ['FUEL', '78'],
    ['HULL', '92'],
    ['SAMPLES', '214'],
    ['SCORE', '1,240'],
    ['CHARTED', '5/6']
  ];
  const cellW = w / cells.length;
  cells.forEach(([label, value], i) => {
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(cellW * i, stripY);
      ctx.lineTo(cellW * i, stripY + stripH);
      ctx.stroke();
    }
    const cx0 = cellW * i + px(20);
    ctx.textAlign = 'left';
    ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = '#8fa3ba';
    ctx.fillText(label, cx0, stripY + px(15));
    ctx.font = '700 18px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = '#f2f8ff';
    ctx.fillText(value, cx0, stripY + px(31));
  });
  if (collisions.length) console.log('cover label collisions:', collisions.join(', '));
}

// label width helper (letter-spacing aware)
function measureW(ctx, str) {
  ctx.save();
  const prev = ctx.letterSpacing;
  ctx.letterSpacing = '0.06em';
  const w0 = ctx.measureText(str).width;
  ctx.restore();
  return w0 * 1.06;
}

// box-circle intersection test for label placement
function rectCircle(box, c) {
  const nx = Math.max(box.x0, Math.min(c.x, box.x1));
  const ny = Math.max(box.y0, Math.min(c.y, box.y1));
  const dx = c.x - nx;
  const dy = c.y - ny;
  return dx * dx + dy * dy <= c.r * c.r;
}

function rivalActivity(r, game) {
  if (r.dead) return '';
  if (r.temperament === 'aggressive' && Math.hypot(game.ship.x - r.x, game.ship.y - r.y) < 650) {
    return 'closing on you';
  }
  if (r.target) return `charting ${r.target.name}`;
  return 'holding position';
}

// Above the ship: a wedge pointing at the relay with the distance, so the
// route is always legible. Drawn in world space.
export function drawCompass(ctx, game) {
  const ship = game.ship;
  const relay = game.relay;
  const a = Math.atan2(relay.y - ship.y, relay.x - ship.x);
  const cx = ship.x;
  const cy = ship.y - 40;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(a);
  ctx.strokeStyle = 'rgba(99,184,232,0.8)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(18, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(11, -4);
  ctx.lineTo(11, 4);
  ctx.closePath();
  ctx.fillStyle = 'rgba(99,184,232,0.8)';
  ctx.fill();
  ctx.restore();
}

// The relay distance label, drawn in screen space so a staged frame can park
// it exactly where it clears every body; live play follows the ship.
export function drawRelayLabel(ctx, game, sx, sy) {
  const d = Math.hypot(game.relay.x - game.ship.x, game.relay.y - game.ship.y) / 10;
  const label = `RELAY ${d.toFixed(1)} KM`;
  // 3 px dark backing so the label reads over stars
  ctx.save();
  ctx.font = '700 11px system-ui, sans-serif';
  const tw = ctx.measureText(label.toUpperCase()).width;
  ctx.fillStyle = 'rgba(4,6,12,0.8)';
  ctx.fillRect(sx - tw / 2 - 3, sy - 11, tw + 6, 16);
  ctx.restore();
  text(ctx, label, sx, sy, {
    size: 11, colour: '#9fb4cc', align: 'center', spacing: 0.1
  });
}

// One line of radio chatter from whoever last did something to the player,
// held three seconds, fading in and out.
export function drawSubtitle(ctx, game, w, h) {
  const sub = game.subtitle;
  if (!sub) return;
  const age = game.time - sub.t;
  if (age > 3) return;
  const a = age < 0.3 ? age / 0.3 : Math.max(0, 1 - (age - 2.4) / 0.6);
  text(ctx, sub.text, w / 2, h - 150, {
    size: 14, colour: sub.colour, alpha: Math.min(1, a), align: 'center'
  });
}

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

// Title: key art behind a gradient scrim. The art is the real renderers
// handing a synthetic scene, so the title screen is the game's own shapes.
export function drawTitle(ctx, w, h, game) {
  const rng = rngFromString('title-art');
  const sky = makeSky(rng, w, h);
  drawSky(ctx, w, h, { x: 0, y: 0 }, sky, game.time);

  const giant = {
    id: 'title', kind: 'gas', def: BODY_KINDS.gas,
    x: w * 0.74, y: h * 0.58, r: Math.min(w, h) * 0.26,
    ring: true, moon: { angle: 1.2, dist: Math.min(w, h) * 0.26 * 1.9, r: Math.min(w, h) * 0.26 * 0.22 },
    scanned: false, progress: 0, claimedBy: null, name: '', sample: '', blinkPh: 0
  };
  drawBody(ctx, giant, game.time);
  const ship = {
    x: w * 0.3, y: h * 0.62, vx: 40, vy: 0, angle: -0.15, thrusting: true
  };
  drawShip(ctx, ship, game.time, 1);

  // scrim, heavier on the left where the type sits
  const scrim = ctx.createLinearGradient(0, 0, w * 0.7, 0);
  scrim.addColorStop(0, 'rgba(4,6,12,0.92)');
  scrim.addColorStop(0.6, 'rgba(4,6,12,0.55)');
  scrim.addColorStop(1, 'rgba(4,6,12,0.1)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, w, h);

  text(ctx, 'DRIFT & SAMPLE', 70, h * 0.34, { size: 64, colour: '#cfe3f2', spacing: 0.06, bold: true });
  text(ctx, 'a survey cutter charts three collapsing sectors', 74, h * 0.34 + 44, {
    size: 16, colour: '#9fb4cc', spacing: 0.08
  });
  text(ctx, 'fuel is the route · ice refills it · rivals claim what you drift past', 74, h * 0.34 + 70, {
    size: 13, colour: '#5d718c', spacing: 0.06
  });
  text(ctx, 'PRESS ANY KEY', 74, h * 0.34 + 130, {
    size: 18, colour: '#63b8e8', spacing: 0.16, bold: true
  });
}

export function drawMenu(ctx, w, h, game, buttons) {
  ctx.fillStyle = 'rgba(4,6,12,0.85)';
  ctx.fillRect(0, 0, w, h);
  text(ctx, 'SURVEY CONSOLE', w / 2, h * 0.22, {
    size: 30, colour: '#cfe3f2', align: 'center', spacing: 0.14, bold: true
  });
  text(ctx, `samples logged: ${game.samples}`, w / 2, h * 0.22 + 34, {
    size: 14, colour: '#63b8e8', align: 'center'
  });
  for (const b of buttons) button(ctx, b);
}

export function drawUpgrades(ctx, w, h, game, buttons) {
  ctx.fillStyle = 'rgba(4,6,12,0.88)';
  ctx.fillRect(0, 0, w, h);
  text(ctx, 'SALVAGE LOCKER', 90, 70, { size: 26, colour: '#cfe3f2', spacing: 0.12, bold: true });
  text(ctx, `samples: ${game.samples}`, w - 90, 70, {
    size: 18, colour: '#63b8e8', align: 'right', bold: true
  });

  UPGRADES.forEach((up, i) => {
    const y = 110 + i * 58;
    const level = game.upgrades[up.id] || 0;
    const maxed = level >= up.max;
    const cost = maxed ? 0 : up.cost[level];
    const afford = game.samples >= cost;

    panel(ctx, 90, y, w - 180, 50, afford ? 'rgba(99,184,232,0.35)' : 'rgba(120,160,200,0.12)');
    text(ctx, up.name, 108, y + 22, { size: 16, colour: '#cfe3f2', bold: true });
    // level pips
    for (let p = 0; p < up.max; p++) {
      ctx.fillStyle = p < level ? '#63b8e8' : 'rgba(120,160,200,0.25)';
      ctx.fillRect(108 + p * 14, y + 32, 10, 4);
    }
    text(ctx, maxed ? 'MAX' : `${cost} samples`, 108, y + 46, {
      size: 11, colour: maxed ? '#6fd39a' : (afford ? '#9fb4cc' : '#5d718c')
    });
    const lines = wrap(ctx, up.blurb, Math.floor((w - 420) / 9));
    lines.slice(0, 2).forEach((ln, li) => {
      text(ctx, ln, 300, y + 22 + li * 15, { size: 12, colour: '#8fa3b8' });
    });
    text(ctx, String(i + 1).padStart(2, '0'), w - 108, y + 22, {
      size: 16, colour: '#5d718c', align: 'right', bold: true
    });
  });
  text(ctx, 'ESC BACK', 90, h - 40, { size: 13, colour: '#5d718c', spacing: 0.1 });
  for (const b of buttons) button(ctx, b);
}

export function drawCodex(ctx, w, h, game) {
  ctx.fillStyle = 'rgba(4,6,12,0.9)';
  ctx.fillRect(0, 0, w, h);
  text(ctx, 'BODY CODEX', 90, 66, { size: 26, colour: '#cfe3f2', spacing: 0.12, bold: true });
  text(ctx, 'survey notes from the chart office', 90, 92, { size: 13, colour: '#5d718c', spacing: 0.08 });

  KIND_IDS.forEach((kind, i) => {
    const def = BODY_KINDS[kind];
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 90 + col * ((w - 220) / 2);
    const y = 130 + row * 210;
    panel(ctx, x, y, (w - 220) / 2 - 20, 190, rgba(def.glow, 0.4));
    text(ctx, def.label, x + 20, y + 28, { size: 17, colour: def.glow, bold: true, spacing: 0.1 });
    const lines = wrap(ctx, def.codex, 46);
    lines.slice(0, 5).forEach((ln, li) => {
      text(ctx, ln, x + 20, y + 54 + li * 17, { size: 12, colour: '#8fa3b8' });
    });
    const range = `${def.scanTime[0].toFixed(1)}–${def.scanTime[1].toFixed(1)}s scan · payout ${def.payout[0]}–${def.payout[1]} · radius ${def.radius[0]}–${def.radius[1]}`;
    text(ctx, range, x + 20, y + 170, { size: 11, colour: '#5d718c' });
  });
  text(ctx, 'ESC BACK', 90, h - 40, { size: 13, colour: '#5d718c', spacing: 0.1 });
}

export function drawPause(ctx, w, h, buttons) {
  ctx.fillStyle = 'rgba(4,6,12,0.7)';
  ctx.fillRect(0, 0, w, h);
  text(ctx, 'PAUSED', w / 2, h * 0.3, {
    size: 34, colour: '#cfe3f2', align: 'center', spacing: 0.16, bold: true
  });
  for (const b of buttons) button(ctx, b);
}

export function drawSummary(ctx, w, h, game, buttons, final = false, opts = {}) {
  const cardOnly = Boolean(opts.cardOnly);
  if (!cardOnly) {
    // a light veil: the sector behind the card must read — planets on their
    // lit limb around RGB 30-45, star dots faintly visible — while the card
    // text keeps its contrast
    ctx.fillStyle = 'rgba(4,6,12,0.58)';
    ctx.fillRect(0, 0, w, h);
  }
  const cx = w / 2;
  const title = final ? 'RUN COMPLETE' : 'SECTOR COMPLETE';
  const rows = [
    ['CHARTED', `${game.chartedCount} / ${game.sector.quota} required`],
    ['SAMPLES', String(game.samples)],
    ['KILLS', String(game.ship.kills || 0)],
    ['FUEL LEFT', String(Math.round(Math.max(0, game.ship.fuel)))]
  ];

  if (cardOnly) {
    // a card over the staged world, not a full scrim
    const cw = 560;
    const ch = 400;
    const x = cx - cw / 2;
    const y = h * 0.5 - ch / 2;
    panel(ctx, x, y, cw, ch, final ? 'rgba(111,211,154,0.5)' : 'rgba(99,184,232,0.4)');
    text(ctx, title, cx, y + 54, {
      size: 24, colour: final ? '#6fd39a' : '#cfe3f2', align: 'center', spacing: 0.12, bold: true
    });
    rows.forEach(([label, value], i) => {
      const y = y0(y, i);
      text(ctx, label, x + 60, y, { size: 17, colour: '#9fb4cc', spacing: 0.12, bold: true });
      text(ctx, value, x + cw - 60, y, { size: 17, colour: '#cfe3f2', bold: true, align: 'right' });
    });
    const lines = wrap(ctx, game.sector.note || '', 40);
    lines.slice(0, 2).forEach((ln, li) => {
      text(ctx, ln, cx, y + ch - 96 + li * 20, { size: 13, colour: '#8fa3b8', align: 'center' });
    });
    return;
  }

  text(ctx, title, cx, h * 0.18, {
    size: 30, colour: final ? '#6fd39a' : '#cfe3f2', align: 'center', spacing: 0.14, bold: true
  });
  rows.forEach(([label, value], i) => {
    const y = h * 0.32 + i * 44;
    text(ctx, label, cx - 200, y, { size: 18, colour: '#9fb4cc', spacing: 0.12, bold: true });
    text(ctx, value, cx + 200, y, { size: 18, colour: '#cfe3f2', bold: true, align: 'right' });
  });

  const lines = wrap(ctx, game.sector.note || '', 52);
  lines.slice(0, 2).forEach((ln, li) => {
    text(ctx, ln, cx, h * 0.62 + li * 20, { size: 14, colour: '#8fa3b8', align: 'center' });
  });

  // footer line, centred under the stats block: monospace 15 px, dim slate
  ctx.save();
  ctx.font = '15px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.letterSpacing = '2px';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#788ca5';
  ctx.fillText('SPACE — FLY AGAIN     R — NEW SECTOR', cx, 625);
  ctx.restore();

  for (const b of buttons) button(ctx, b);
}

function y0(cardY, i) {
  return cardY + 100 + i * 42;
}

export function drawCredits(ctx, w, h) {
  ctx.fillStyle = 'rgba(4,6,12,0.92)';
  ctx.fillRect(0, 0, w, h);
  text(ctx, 'DRIFT & SAMPLE', w / 2, h * 0.3, {
    size: 28, colour: '#cfe3f2', align: 'center', spacing: 0.12, bold: true
  });
  const lines = [
    'design, code and art: the survey office',
    'synthesised audio · no samples were harmed',
    'fuel is the route. chart everything else.'
  ];
  lines.forEach((ln, i) => {
    text(ctx, ln, w / 2, h * 0.42 + i * 26, { size: 14, colour: '#8fa3b8', align: 'center' });
  });
  text(ctx, 'ESC BACK', 90, h - 40, { size: 13, colour: '#5d718c', spacing: 0.1 });
}
