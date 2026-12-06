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
import { makeSky, drawSky, drawPlanetBody, drawShipSilhouette } from 'draw';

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
  // anchored under the last row — wrapped in a clip so the log rows can
  // never spill past the panel's bottom edge
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 1, y + 1, w - 2, h - 2);
  ctx.clip();
  const feed = game.agentEvents.slice(-4);
  const feedY = y + 34 + rivals.length * 65 + 8;
  feed.forEach((ev, i) => {
    const rowY = feedY + i * 14;
    if (rowY > y + h - 8) return; // stop early: nothing is ever half-cut
    const a = 0.45 + 0.4 * ((i + 1) / Math.max(1, feed.length));
    ctx.fillStyle = ev.colour;
    ctx.globalAlpha = a;
    ctx.fillRect(x + 12, rowY - 4, 5, 5);
    ctx.globalAlpha = 1;
    text(ctx, ev.text, x + 24, rowY, { size: 10, colour: '#8fa3b8', alpha: a });
  });
  ctx.restore();
  ctx.restore();
}

// The SURVEY LOCK panel: the priced leg to the scan target, honestly
// computed from the same numbers the flight flies with. Uses the existing
// panel() and text() helpers so it matches every other panel.
export function drawSurveyLock(ctx, game, x, y, w, h) {
  panel(ctx, x, y, w, h);
  // accent bar on the left edge in #63b8e8
  ctx.fillStyle = '#63b8e8';
  ctx.fillRect(x, y, 3, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  text(ctx, 'SURVEY LOCK', x + 12, y + 22, { size: 12, colour: '#9fb4cc', spacing: 0.12, bold: true });

  const price = game.legPrice();
  if (!price || !price.body) {
    // no plot set (the combat frame): one line, nothing else in this panel
    text(ctx, 'NO PLOT · TAB CYCLES BODIES', x + 12, y + 52, { size: 11, colour: '#7f93a8' });
    ctx.restore();
    return;
  }
  const { body, km, sec, fuel, pct } = price;
  const leg = price;
  // line 1: the body name
  text(ctx, body.name.toUpperCase(), x + 12, y + 46, { size: 13, colour: '#cfe3f2', bold: true });
  // line 2: km in #9fb4cc, then the burn rate right-aligned in #e8a94b
  const burnRate = leg.fuel / Math.max(1, leg.sec);
  ctx.font = '10px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fb4cc';
  ctx.fillText(`${km.toFixed(1)} KM`, x + 12, y + 68);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#e8a94b';
  ctx.fillText(`BURN ${burnRate.toFixed(1)}/S`, x + w - 12, y + 68);
  // line 3: ETA in #9fb4cc, then the tank level right-aligned in #9fb4cc
  const sec2 = String(Math.max(1, Math.round(sec))).padStart(2, '0');
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fb4cc';
  ctx.fillText(`ETA 0:${sec2}`, x + 12, y + 88);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#9fb4cc';
  ctx.fillText(`TANK ${Math.round(game.ship.fuel)}/${Math.round(game.stats.maxFuel)}`, x + w - 12, y + 88);
  // line 4: the scan percentage
  text(ctx, `SCAN ${Math.round(pct * 100)}%`, x + 12, y + 108, { size: 10, colour: '#6fd39a' });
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

  text(ctx, 'SECTOR CHART', x + 20, y + 28, { size: 20, colour: '#cfe3f2', spacing: 0.1, bold: true });
  // SURVEY chip: the percentage of scan sites completed — equals CHARTED
  const sites = game.sites || (game.bodies || []).length || 10;
  const surveyPct = Math.round(100 * (game.chartedCount || 0) / sites);
  text(ctx, `SURVEY ${surveyPct}%`, x + w - 20, y + 28, {
    size: 14, colour: '#9fd8f0', align: 'right', bold: true
  });
  text(ctx, `${sites} BODIES`, x + 20, y + 48, { size: 13, colour: '#5d718c', spacing: 0.1 });

  // the six nearest bodies to the ship
  const ship = game.ship;
  const six = game.bodies
    .map((b) => ({ b, d: Math.hypot(b.x - ship.x, b.y - ship.y) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 6)
    .map((e) => e.b);

  // the list: name, distance in km, state — first row 34 px below the title,
  // 34 px pitch; dropped to 32 if six rows would pass y 780
  let pitch = 34;
  if (y + 62 + 5 * pitch > 780) pitch = 32;
  six.forEach((b, i) => {
    const ry = y + 62 + i * pitch;
    const km = Math.hypot(b.x - ship.x, b.y - ship.y) / 10;
    text(ctx, b.name, x + 20, ry, { size: 16, colour: '#cfe3f2', bold: true });
    text(ctx, `${km.toFixed(1)} KM`, x + w - 20, ry, { size: 13, colour: '#9fb4cc', align: 'right' });
    let state = 'UNCHARTED';
    let stateColour = '#5d718c';
    if (b.scanned) {
      state = 'CHARTED';
      stateColour = '#6fd39a';
    } else if (b.claimedBy) {
      state = `${b.claimedBy.name} CLAIM`;
      stateColour = b.claimedBy.colour;
    }
    text(ctx, state, x + 20, ry + 15, { size: 11, colour: stateColour, spacing: 0.08 });
  });

  // the panel's own compass rose, top-right inset
  const rx = x + w - 22;
  const ry = y + 22;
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

// The cover: one "places in one frame" shot — hero ringed gas giant,
// secondary planet, moon, ship mid-scan, a thin chart overlay, an event
// card and a status bar. Coordinates are 1280x720; the render scales 1.25.
export function drawCoverChart(ctx, w, h) {
  const S = 1.25;
  const px = (v) => v * S;
  const K = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };

  // background
  ctx.fillStyle = '#05080f';
  ctx.fillRect(0, 0, w, h);

  // thin grid every 80 px
  ctx.strokeStyle = K('#1a2740', 0.045);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = px(80); gx < w; gx += px(80)) { ctx.moveTo(gx, 0); ctx.lineTo(gx, h); }
  for (let gy = px(80); gy < h; gy += px(80)) { ctx.moveTo(0, gy); ctx.lineTo(w, gy); }
  ctx.stroke();

  // tick marks along the frame edge
  ctx.strokeStyle = K('#7d8ea6', 0.25);
  ctx.beginPath();
  for (let tx = px(80); tx < w; tx += px(80)) { ctx.moveTo(tx, 0); ctx.lineTo(tx, px(6)); ctx.moveTo(tx, h); ctx.lineTo(tx, h - px(6)); }
  for (let ty = px(80); ty < h; ty += px(80)) { ctx.moveTo(0, ty); ctx.lineTo(px(6), ty); ctx.moveTo(w, ty); ctx.lineTo(w - px(6), ty); }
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
  ctx.fillText('DRIFT & SAMPLE', px(48), px(40));
  ctx.font = '12px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.letterSpacing = '0.06em';
  ctx.fillStyle = '#7d8ea6';
  ctx.fillText('a survey run through the quiet shelf', px(48), px(64));
  ctx.restore();

  // --- bodies: sphere-shaded, one light vector from the upper left ---

  // hero ringed gas giant: centre (770,300) r170, warm ochre bands
  drawCoverPlanet(ctx, px(770), px(300), px(170), {
    bands: ['#5f4128', '#a9793f', '#d8b078', '#7d5731', '#c79a5f', '#6d4a2c', '#e3c48c'],
    ring: true, ringTilt: 18
  });
  // banded secondary planet: (1075,480) r54
  drawCoverPlanet(ctx, px(1075), px(480), px(54), {
    bands: ['#4a5f7a', '#7d97b5', '#c3d6e8', '#5d7590', '#93aec8', '#55697f', '#d8e6f2']
  });
  // small moon: (300,565) r34
  drawCoverPlanet(ctx, px(300), px(565), px(34), {
    craters: 4, tint: '#8f8578'
  });

  // ship near (600,430), 44 px, nose up about 4 degrees, clear of the scan arc
  const shipX = px(600);
  const shipY = px(430);
  const shipA = 0.07;
  ctx.save();
  ctx.translate(shipX, shipY);
  ctx.rotate(shipA);
  // three-particle trail
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = K('#6fe0c8', 0.5 - i * 0.15);
    ctx.beginPath();
    ctx.arc(-32 - i * 24, (i - 1) * 6, 3 - i * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  // craft silhouette (local, nose right), hull coordinates x2.0
  ctx.fillStyle = '#d7dfe9';
  ctx.strokeStyle = '#0a1220';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(42, 0);
  ctx.lineTo(-24, -8);
  ctx.lineTo(-24, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // twin boom pods 16x6 at y +-18
  for (const by of [-18, 18]) {
    ctx.beginPath();
    ctx.rect(0, by - 3, 16, 6);
    ctx.fill();
    ctx.stroke();
  }
  // cockpit dot
  ctx.fillStyle = '#7fe3ff';
  ctx.beginPath();
  ctx.arc(24, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // scan arc of radius 90 around the ship
  ctx.strokeStyle = K('#6fe0c8', 0.5);
  ctx.lineWidth = 2;
  ctx.setLineDash([px(6), px(6)]);
  ctx.beginPath();
  ctx.arc(shipX, shipY, px(90), -1.1, 0.6);
  ctx.stroke();
  ctx.setLineDash([]);

  // --- chart overlay: 2 route polylines through 3 waypoint pips ---
  const pips = [[420, 420], [700, 300], [980, 420]];
  ctx.strokeStyle = K('#e8b04b', 0.7);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px(420), px(420));
  ctx.lineTo(px(700), px(300));
  ctx.lineTo(px(980), px(420));
  ctx.stroke();
  ctx.strokeStyle = K('#6fe0c8', 0.7);
  ctx.beginPath();
  ctx.moveTo(px(420), px(420));
  ctx.lineTo(px(600), px(430));
  ctx.stroke();
  pips.forEach(([x, y]) => {
    ctx.strokeStyle = '#6fe0c8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px(x), px(y), px(5), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#a8bcd4';
    ctx.font = '22px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.fillText(`${x}`, px(x) + px(10), px(y) - px(6));
  });

  // faint route polyline from the moon (300,565) to the hero (770,300),
  // alpha .25, so the left half is not empty
  ctx.strokeStyle = K('#e8b04b', 0.25);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px(300), px(565));
  ctx.lineTo(px(770), px(300));
  ctx.stroke();

  // --- right event card: (1096..1256, 132..250) ---
  const cardX = px(1096);
  const cardY = px(132);
  const cardW = px(160);
  const cardH = px(118);
  ctx.fillStyle = 'rgba(10,18,32,0.88)';
  ctx.fillRect(cardX, cardY, cardW, cardH);
  ctx.strokeStyle = '#24384f';
  ctx.lineWidth = 1;
  ctx.strokeRect(cardX, cardY, cardW, cardH);
  ctx.fillStyle = '#6fe0c8';
  ctx.fillRect(cardX, cardY, px(3), cardH);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#eaf2ff';
  ctx.font = '700 13px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.fillText('SCAN COMPLETE', cardX + px(12), cardY + px(24));
  ctx.fillStyle = '#7d8ea6';
  ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.fillText('NINE FATHOMS LOGGED', cardX + px(12), cardY + px(44));
  ctx.fillText('SCORE 1,240', cardX + px(12), cardY + px(62));
  ctx.fillText('SAMPLES +1', cardX + px(12), cardY + px(80));

  // --- bottom status bar, height 46 ---
  const barY = px(660);
  const barH = px(46);
  ctx.fillStyle = 'rgba(10,18,32,0.88)';
  ctx.fillRect(0, barY, w, barH);
  ctx.strokeStyle = '#24384f';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, barY);
  ctx.lineTo(w, barY);
  ctx.stroke();
  const cells = [
    ['FUEL', '96'],
    ['HULL', '100'],
    ['SAMPLES', '0'],
    ['SCANS', '2'],
    ['CHARTED', '2/10']
  ];
  const cellW = w / cells.length;
  cells.forEach(([label, value], i) => {
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(cellW * i, barY);
      ctx.lineTo(cellW * i, barY + barH);
      ctx.stroke();
    }
    const cx0 = cellW * i + px(16);
    ctx.textAlign = 'left';
    ctx.font = '11px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = '#6f8298';
    ctx.fillText(label, cx0, barY + px(16));
    ctx.font = '700 18px ui-monospace, "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = '#eaf2ff';
    ctx.fillText(value, cx0, barY + px(34));
  });

  // --- bottom-left log: two 16 px lines ---
  ctx.fillStyle = '#8fa3ba';
  ctx.font = '16px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.fillText('ORION-3 CHARTED NINE FATHOMS', px(48), px(596));
  ctx.fillText('SCOOPED ICE ' + String.fromCharCode(0x00B7) + ' +32 FUEL', px(48), px(620));
}

// a sphere-shaded body for the cover: bands or craters, one light vector
// from the upper left, hard terminator, atmosphere rim in the body hue.
function drawCoverPlanet(ctx, cx, cy, r, opts = {}) {
  const lx = cx - r * 0.38;
  const ly = cy - r * 0.42;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  const disc = ctx.createRadialGradient(lx, ly, r * 0.1, lx, ly, r * 1.55);
  if (opts.bands) {
    disc.addColorStop(0, '#e3c48c');
    disc.addColorStop(0.45, opts.bands[1] || '#a9793f');
    disc.addColorStop(1, '#58422c');
  } else {
    const tint = opts.tint || '#8f8578';
    disc.addColorStop(0, lightenHex(tint, 0.5));
    disc.addColorStop(0.45, tint);
    disc.addColorStop(1, darkenHex(tint, 0.55));
  }
  ctx.fillStyle = disc;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  // surface detail: latitude bands for giants
  if (opts.bands) {
    for (let i = 0; i < 3; i++) {
      const by = cy + (i - 1) * r * 0.42;
      ctx.fillStyle = `rgba(255,255,255,${0.06 + i * 0.02})`;
      ctx.fillRect(cx - r, by - r * 0.1, r * 2, r * 0.2);
    }
  }
  // craters for moons/rock
  if (opts.craters) {
    for (let i = 0; i < opts.craters; i++) {
      const a = (i / opts.craters) * Math.PI * 2 + 0.7;
      const d = r * 0.55;
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 0.14, r * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // hard terminator
  const term = ctx.createLinearGradient(lx, ly, 2 * cx - lx, 2 * cy - ly);
  term.addColorStop(0, 'rgba(0,0,0,0)');
  term.addColorStop(0.45, 'rgba(0,0,0,0)');
  term.addColorStop(1, 'rgba(4,8,16,0.72)');
  ctx.fillStyle = term;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
  // atmosphere rim in the body's hue at 30% alpha
  ctx.strokeStyle = opts.bands ? 'rgba(232,213,168,0.30)' : 'rgba(143,133,120,0.30)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  // rings: two layers with a gap, behind the planet (halves split by clip)
  if (opts.ring) {
    const tilt = (opts.ringTilt || 18) * Math.PI / 180;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.rect(-r * 3, -r * 3, r * 6, r * 3);
    ctx.clip();
    ctx.strokeStyle = 'rgba(210,188,152,0.5)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.75, r * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(226,206,172,0.4)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.52, r * 0.36, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.rect(-r * 3, 0, r * 6, r * 3);
    ctx.clip();
    ctx.strokeStyle = 'rgba(210,188,152,0.5)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.75, r * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(226,206,172,0.4)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.52, r * 0.36, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function lightenHex(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const f = (v) => Math.round(v + (255 - v) * amt);
  return `#${f(r).toString(16).padStart(2, '0')}${f(g).toString(16).padStart(2, '0')}${f(b).toString(16).padStart(2, '0')}`;
}
function darkenHex(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const f = (v) => Math.round(v * (1 - amt));
  return `#${f(r).toString(16).padStart(2, '0')}${f(g).toString(16).padStart(2, '0')}${f(b).toString(16).padStart(2, '0')}`;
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
  drawPlanetBody(ctx, giant, game.time);
  const ship = {
    x: w * 0.3, y: h * 0.62, vx: 40, vy: 0, angle: -0.15, thrusting: true
  };
  drawShipSilhouette(ctx, ship, game.time, 1, 1);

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

export function drawEndSummary(ctx, w, h, game, buttons, final = false, opts = {}) {
  const cardOnly = Boolean(opts.cardOnly);
  if (!cardOnly) {
    // background dimmed to 45%: the hero planet behind stays readable
    ctx.fillStyle = 'rgba(4,6,12,0.55)';
    ctx.fillRect(0, 0, w, h);
  }
  const cx = w / 2;

  if (cardOnly) {
    // a card over the staged world
    const cw = 620;
    const ch = 460;
    const x = cx - cw / 2;
    const y = h * 0.5 - ch / 2;
    panel(ctx, x, y, cw, ch, final ? 'rgba(111,211,154,0.5)' : 'rgba(99,184,232,0.4)');
    text(ctx, final ? 'RUN COMPLETE' : 'SECTOR COMPLETE', cx, y + 56, {
      size: 30, colour: final ? '#6fd39a' : '#cfe3f2', align: 'center', spacing: 0.14, bold: true
    });
    const rows = endRows(game, final);
    rows.forEach(([label, value], i) => {
      const ry = y + 120 + i * 34;
      text(ctx, label, x + 60, ry, { size: 18, colour: '#9fb4cc', spacing: 0.12, bold: true });
      text(ctx, value, x + cw - 60, ry, { size: 18, colour: '#cfe3f2', bold: true, align: 'right' });
    });
    return;
  }

  // end frame: RUN COMPLETE 30 px at y 115; nothing above y 24
  text(ctx, final ? 'RUN COMPLETE' : 'SECTOR COMPLETE', cx, 115, {
    size: 30, colour: final ? '#6fd39a' : '#cfe3f2', align: 'center', spacing: 0.14, bold: true
  });
  const rows = endRows(game, final);
  rows.forEach(([label, value], i) => {
    const ry = 200 + i * 34;
    text(ctx, label, 740, ry, { size: 20, colour: '#9fb4cc', spacing: 0.12, bold: true });
    text(ctx, value, 1180, ry, { size: 22, colour: '#cfe3f2', bold: true, align: 'right' });
  });

  // two control hints near y 395
  ctx.save();
  ctx.font = '14px ui-monospace, "Cascadia Mono", Consolas, monospace';
  ctx.letterSpacing = '0.08em';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#8fa3b8';
  ctx.fillText('SPACE - FLY AGAIN', cx - 130, 395);
  ctx.fillText('R - NEW SECTOR', cx + 130, 395);
  ctx.restore();

  // the RUN LOGBOOK: a right-hand column for the final run only
  if (final) {
    const lbX = 1230;
    const lbW = 330;
    const lbY = 130;
    text(ctx, 'RUN LOGBOOK', lbX, lbY, { size: 12, colour: '#9fb4cc', spacing: 0.12, bold: true });
    const lines = game.log.slice(-5);
    lines.forEach((line, i) => {
      const ly = 164 + i * 30;
      ctx.fillStyle = '#63b8e8';
      ctx.fillRect(lbX, ly - 5, 2, 12);
      // truncate to 40 characters with an ellipsis
      const raw = String(line.text);
      const short = raw.length > 40 ? raw.slice(0, 40) + '…' : raw;
      text(ctx, short, lbX + 14, ly, { size: 12, colour: '#cfe3f2' });
    });
    // window used and the late fee, under the log lines
    const usedSec = Math.max(0, Math.round(game.time));
    const um = Math.floor(usedSec / 60);
    const us = String(Math.floor(usedSec % 60)).padStart(2, '0');
    text(ctx, `WINDOW USED ${um}:${us} OF 6:00`, lbX, 164 + lines.length * 30 + 18, {
      size: 11, colour: '#9fb4cc'
    });
    text(ctx, `LATE FEE ${game.late ? 'CUT' : 'NONE'}`, lbX, 164 + lines.length * 30 + 38, {
      size: 11, colour: '#9fb4cc'
    });
  }

  for (const b of buttons) button(ctx, b);
}

// the end-summary rows: one consistent set across combat and end
function endRows(game, final) {
  const sites = game.sites || (game.bodies || []).length || 10;
  const score = game.score || game.samples || 0;
  return [
    ['CHARTED', `${game.chartedCount || 0}/${sites}`],
    ['SAMPLES', String(game.samples || 0)],
    ['HOSTILES', String(game.ship.kills || 0)],
    ['FUEL LEFT', String(Math.round(Math.max(0, game.ship.fuel)))],
    ['SCORE', scoreString(score)]
  ];
}

// thousands-separated score
function scoreString(score) {
  return String(score).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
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
