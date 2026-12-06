// draw.js — the visual foundation.
//
// This module owns everything ARTSPEC sections 1–4 describe that is not the
// simulation: the sky (base gradient, additive nebula wash, three parallax
// star layers with a twinkling near layer, vignette), a body drawn in the
// eight-step order (glow, lit disc, per-kind surface, terminator, rim light,
// atmosphere, split ring, satellite), the ship dart with its engine flame, and
// the two console panels — the status card and the survey log. It is a set of
// pure draw functions over a canvas context: no state of its own, no DOM, no
// reading of the game except through the arguments it is handed.

import { rgba, lighten, darken, rngFromString } from 'core';

const TILE_W = 1800;   // parallax tile the star layers wrap to
const TILE_H = 1100;

function wrap(v, m) {
  return ((v % m) + m) % m;
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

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

// ---------------------------------------------------------------------------
// The sky (ARTSPEC 1)
// ---------------------------------------------------------------------------

export function makeSky(rng, w, h) {
  const layerDefs = [
    { n: 260, speed: 0.15, rMin: 0.5, rMax: 0.9, alpha: 0.44, twinkle: false },
    { n: 140, speed: 0.35, rMin: 0.8, rMax: 1.3, alpha: 0.68, twinkle: false },
    { n: 70, speed: 0.60, rMin: 1.2, rMax: 1.9, alpha: 0.96, twinkle: true }
  ];
  const layers = layerDefs.map((def) => ({
    ...def,
    stars: Array.from({ length: def.n }, () => ({
      x: rng() * TILE_W,
      y: rng() * TILE_H,
      r: def.rMin + rng() * (def.rMax - def.rMin),
      tw: def.twinkle ? 1.5 + rng() * 2.5 : 0,
      ph: rng() * Math.PI * 2,
      colour: rng.pick(['#cfe0ff', '#ffffff', '#ffe9c4'])
    }))
  }));
  const nebula = [
    { x: rng.range(0.15, 0.85) * w, y: rng.range(0.1, 0.9) * h, r: rng.range(900, 1400), colour: [58, 92, 152, 0.17] },
    { x: rng.range(0.1, 0.9) * w, y: rng.range(0.15, 0.85) * h, r: rng.range(900, 1400), colour: [128, 64, 148, 0.12] },
    { x: rng.range(0.2, 0.8) * w, y: rng.range(0.2, 0.8) * h, r: rng.range(900, 1400), colour: [40, 120, 120, 0.10] },
    { x: rng.range(0, 1) * w, y: rng.range(0, 1) * h, r: 500, colour: [58, 92, 152, 0.09] },
    { x: rng.range(0, 1) * w, y: rng.range(0, 1) * h, r: 500, colour: [128, 64, 148, 0.09] }
  ];
  return { layers, nebula };
}

export function drawSky(ctx, w, h, cam, sky, time) {
  // 1. base — near black at the top, deep blue toward the bottom
  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#0a1020');
  base.addColorStop(0.45, '#12203c');
  base.addColorStop(1, '#0e1a34');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // 2. nebula wash, additive: one faint warm wash upper left, the seeded ones after
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const warm = ctx.createRadialGradient(w * 0.18, h * 0.14, 20, w * 0.18, h * 0.14, w * 0.42);
  warm.addColorStop(0, 'rgba(210,130,70,0.04)');
  warm.addColorStop(1, 'rgba(210,130,70,0)');
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, w, h);
  for (const n of sky.nebula) {
    const g = ctx.createRadialGradient(n.x, n.y, n.r * 0.08, n.x, n.y, n.r);
    g.addColorStop(0, `rgba(${n.colour[0]},${n.colour[1]},${n.colour[2]},${n.colour[3]})`);
    g.addColorStop(1, `rgba(${n.colour[0]},${n.colour[1]},${n.colour[2]},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // a brighter star glow at the top left
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(w * 0.12, h * 0.08, 4, w * 0.12, h * 0.08, 320);
  glow.addColorStop(0, 'rgba(170,205,255,0.12)');
  glow.addColorStop(0.4, 'rgba(140,175,235,0.05)');
  glow.addColorStop(1, 'rgba(140,175,235,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w * 0.5, h * 0.4);
  ctx.restore();

  // 3. stars, three parallax layers
  for (const layer of sky.layers) {
    for (const s of layer.stars) {
      const sx = wrap(s.x - cam.x * layer.speed, TILE_W);
      const sy = wrap(s.y - cam.y * layer.speed, TILE_H);
      let a = layer.alpha;
      if (s.tw) a *= 0.65 + 0.35 * Math.sin(time * s.tw + s.ph);
      ctx.globalAlpha = a;
      ctx.fillStyle = s.colour;
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // 4. vignette, over the sky, under the UI
  const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) / 2);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(0.55, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
}

// ---------------------------------------------------------------------------
// A body (ARTSPEC 2 — eight steps, in order)
// ---------------------------------------------------------------------------

// One label placer for body names and status tags: keeps a rectangle per
// label and refuses any placement that intersects another label rectangle, a
// body disc, or a chart ring. Name tries below, above, left, then right;
// the tag is dropped entirely when no free slot exists.
const labelRegistry = [];
let labelBodies = [];
export function resetLabelPlacer() {
  labelRegistry.length = 0;
  labelBodies = [];
}
export function setLabelBodies(bodies) {
  labelBodies = bodies || [];
}
function textBox(ctx, str, x, y, size) {
  ctx.save();
  ctx.font = `${size}px ui-monospace, "Cascadia Mono", Consolas, monospace`;
  const w = ctx.measureText(str.toUpperCase()).width * 1.12;
  ctx.restore();
  return { x0: x - w / 2, x1: x + w / 2, y0: y - size, y1: y + size * 0.25, w };
}
function rectHitsCircle(rect, c) {
  const nx = Math.max(rect.x0, Math.min(c.x, rect.x1));
  const ny = Math.max(rect.y0, Math.min(c.y, rect.y1));
  const dx = c.x - nx;
  const dy = c.y - ny;
  return dx * dx + dy * dy <= c.r * c.r;
}
function rectHitsRect(a, b) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}
function placeLabel(ctx, str, cx, cy, ringR, size) {
  if (!str) return null;
  const w = textBox(ctx, str, 0, 0, size).w;
  const cands = [
    { x: cx, y: cy + ringR + 20 + size * 0.6 }, // below
    { x: cx, y: cy - ringR - 18 },               // above
    { x: cx - w / 2 - 12, y: cy },              // left
    { x: cx + w / 2 + 12, y: cy }               // right
  ];
  for (const c of cands) {
    const rect = { x0: c.x - w / 2, x1: c.x + w / 2, y0: c.y - size, y1: c.y + size * 0.25 };
    const hitBody = labelBodies.some((b) =>
      rectHitsCircle(rect, { x: b.x, y: b.y, r: b.r + 6 }));
    const hitLabel = labelRegistry.some((r) => rectHitsRect(rect, r));
    if (!hitBody && !hitLabel) {
      labelRegistry.push(rect);
      return c;
    }
  }
  return null; // dropped: print nothing rather than overlap
}

export function drawPlanetBody(ctx, body, time) {
  const cx = body.x;
  const cy = body.y;
  const r = body.r;
  const def = body.def;

  // 1. ambient glow
  const glow = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 2.4);
  glow.addColorStop(0, rgba(def.glow, 0.14));
  glow.addColorStop(1, rgba(def.glow, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 2.4, 0, Math.PI * 2);
  ctx.fill();

  // light comes from the upper left
  const lx = cx - r * 0.38;
  const ly = cy - r * 0.42;

  // 2–4. disc, clipped
  ctx.save();
  if (body.dim) ctx.globalAlpha = 0.35; // a distant giant reads intentional, not smeared
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  const disc = ctx.createRadialGradient(lx, ly, r * 0.1, lx, ly, r * 1.55);
  if (body.kind === 'gas') {
    // a real terminator: the upper-left limb near RGB 214,220,232, the
    // lower-right limb falling to RGB 96,104,126
    disc.addColorStop(0, '#d6dce8');
    disc.addColorStop(0.45, '#97a6c4');
    disc.addColorStop(0.80, '#5d6a85');
    disc.addColorStop(1, '#78829c');
  } else {
    disc.addColorStop(0, lighten(def.base, 0.58));
    disc.addColorStop(0.45, lighten(def.base, 0.14));
    disc.addColorStop(0.80, darken(def.base, 0.18));
    disc.addColorStop(1, darken(def.base, 0.55));
  }
  ctx.fillStyle = disc;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // 3. surface, by kind
  drawSurface(ctx, body, time);

  // 4. terminator — rocks read flat, so their contrast is twelve percent
  const termAlpha = (body.kind === 'rock' || body.kind === 'ice') ? 0.30 : 0.64;
  const term = ctx.createLinearGradient(lx, ly, 2 * cx - lx, 2 * cy - ly);
  term.addColorStop(0, 'rgba(0,0,0,0)');
  term.addColorStop(0.4, 'rgba(0,0,0,0)');
  term.addColorStop(1, `rgba(0,0,0,${termAlpha})`);
  ctx.fillStyle = term;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
  if (body.dim) ctx.globalAlpha = 1;

  // 5. rim light on the lit limb — gas carries a thin 2 px cool rim,
  // rocks/ice a lower-right one
  const lightAng = Math.atan2(ly - cy, lx - cx);
  ctx.save();
  ctx.shadowBlur = 10;
  ctx.shadowColor = body.kind === 'gas' ? 'rgba(232,242,255,0.75)' : 'rgba(200,232,255,0.98)';
  ctx.strokeStyle = body.kind === 'gas' ? 'rgba(232,242,255,0.75)' : 'rgba(200,232,255,0.98)';
  ctx.lineWidth = body.kind === 'gas' ? 2 : 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1, lightAng - Math.PI / 3, lightAng + Math.PI / 3);
  ctx.stroke();
  ctx.restore();

  // pale bodies also carry a thin rim light on the lower right limb
  if (body.kind === 'rock' || body.kind === 'ice') {
    ctx.strokeStyle = 'rgba(190,225,255,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 1, 0.15, 1.35);
    ctx.stroke();
  }

  // 6. atmosphere: gradient wash plus a 1.5 px rim in the body's hue at 30%
  const atmo = ctx.createRadialGradient(cx, cy, r, cx, cy, r * 1.34);
  atmo.addColorStop(0, rgba(def.base, 0.30));
  atmo.addColorStop(1, rgba(def.base, 0));
  ctx.fillStyle = atmo;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(def.base, 0.30);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 0.75, 0, Math.PI * 2);
  ctx.stroke();

  // 7. ring — one continuous ellipse, clipped outside the disc, with a
  // shadow under the planet
  if (body.ring) drawRing(ctx, body);

  // 8. satellite
  drawMoon(ctx, body, time);

  // scanned ring, progress arc and claim ring
  if (body.scanned) {
    ctx.strokeStyle = 'rgba(111,211,154,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
    ctx.stroke();
  } else if (body.progress > 0) {
    ctx.strokeStyle = 'rgba(159,180,204,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 6, -Math.PI / 2, -Math.PI / 2 + body.progress * Math.PI * 2);
    ctx.stroke();
  }
  if (body.claimedBy) {
    ctx.strokeStyle = body.claimedBy.colour;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(cx, cy, r + 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // status line text, computed before the label block reads it
  let status = '';
  let statusColour = '#9fb4cc';
  if (body.scanned) {
    status = 'CHARTED';
    statusColour = 'rgba(111,211,154,0.95)';
  } else if (body.claimedBy) {
    status = `${body.claimedBy.name} CLAIM`;
    statusColour = body.claimedBy.colour;
  } else if (body.progress > 0) {
    status = `SURVEYING ${Math.round(body.progress * 100)}%`;
    statusColour = '#cfe3f2';
  }

  // body label + status line through the one placer: below, above, left,
  // right — dropped rather than overlapping
  if (!body.silent) {
    const ringR = r + 6;
    const nameSpot = placeLabel(ctx, body.name, cx, cy, ringR, 14);
    if (nameSpot) {
      text(ctx, body.name, nameSpot.x, nameSpot.y, { size: 14, colour: '#cfe3f2', spacing: 0.12, align: 'center' });
    }
    if (status) {
      const tagSpot = placeLabel(ctx, status, cx, cy, ringR, 11);
      if (tagSpot) {
        text(ctx, status, tagSpot.x, tagSpot.y, { size: 11, colour: statusColour, spacing: 0.08, align: 'center' });
      }
    }
  }
}

function drawSurface(ctx, body, time) {
  const cx = body.x;
  const cy = body.y;
  const r = body.r;
  const base = body.def.base;
  const rng = rngFromString(body.id + ':surface');

  if (body.kind === 'gas') {
    // three very faint latitude bands, 6-10 px tall
    for (let i = 0; i < 3; i++) {
      const by = cy + (i - 1) * r * 0.4;
      const bh = r * (0.05 + i * 0.015);
      ctx.fillStyle = `rgba(255,255,255,${0.05 + i * 0.015})`;
      ctx.fillRect(cx - r, by - bh / 2, r * 2, bh);
    }
    // four soft crater pocks in the lower-right quadrant
    for (let i = 0; i < 4; i++) {
      const px = cx + r * (0.2 + 0.2 * ((i * 7) % 3));
      const py = cy + r * (0.25 + 0.18 * ((i * 5) % 3));
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      ctx.beginPath();
      ctx.ellipse(px, py, r * 0.049, r * 0.035, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const n = rng.int(9, 13);
    for (let i = 0; i < n; i++) {
      const y = cy + (i - (n - 1) / 2) * r * 0.15;
      ctx.fillStyle = rgba(shadeShift(base, (i % 2 ? 0.08 : -0.08)), i % 2 ? 0.08 : 0.14);
      ctx.fillRect(cx - r, y - r * 0.075, r * 2, r * 0.15);
    }
    // storm oval + darker inner ellipse
    ctx.fillStyle = rgba(lighten(base, 0.25), 0.20);
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.2, cy + r * 0.25, r * 0.22, r * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rgba(darken(base, 0.3), 0.25);
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.2, cy + r * 0.25, r * 0.12, r * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (body.kind === 'rock') {
    // four latitude bands, clearly visible
    for (let i = 0; i < 4; i++) {
      const by = cy + (i - 1.5) * r * 0.42;
      ctx.fillStyle = `rgba(255,255,255,${0.05 + i * 0.012})`;
      ctx.fillRect(cx - r, by - r * 0.12, r * 2, r * 0.24);
    }
    // darker polar cap at the top
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(cx, cy - r * 0.78, r * 0.42, r * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 14; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * r * 0.85;
      const px = cx + Math.cos(a) * d;
      const py = cy + Math.sin(a) * d;
      const cr = r * (0.06 + rng() * 0.08) * 0.7;
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      ctx.beginPath();
      ctx.ellipse(px, py, cr, cr * 0.75, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px - cr * 0.25, py - cr * 0.2, cr * 0.9, -2.4, -0.8);
      ctx.stroke();
    }
  } else if (body.kind === 'ice') {
    // four latitude bands, clearly visible
    for (let i = 0; i < 4; i++) {
      const by = cy + (i - 1.5) * r * 0.42;
      ctx.fillStyle = `rgba(255,255,255,${0.05 + i * 0.012})`;
      ctx.fillRect(cx - r, by - r * 0.12, r * 2, r * 0.24);
    }
    // darker polar cap at the top
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(cx, cy - r * 0.78, r * 0.42, r * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    const cracks = rng.int(7, 9);
    ctx.strokeStyle = 'rgba(210,240,255,0.28)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < cracks; i++) {
      const sx = cx + (rng() * 2 - 1) * r * 0.4;
      const sy = cy + (rng() * 2 - 1) * r * 0.4;
      let px = sx;
      let py = sy;
      let a = rng() * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      for (let s = 0; s < 4; s++) {
        a += (rng() - 0.5) * 1.2;
        const d = r * (0.2 + 0.2 * (s + 1));
        px = sx + Math.cos(a) * d;
        py = sy + Math.sin(a) * d;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    // white cap arc at the top-left
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = Math.max(2, r * 0.06);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.8, -2.6, -1.5);
    ctx.stroke();
  } else if (body.kind === 'ember') {
    // dark crust
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    // five molten seams, stroked twice
    for (let i = 0; i < 5; i++) {
      const dy = (i - 2) * r * 0.28;
      const off = (rng() - 0.5) * r * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.9, cy + dy);
      ctx.quadraticCurveTo(cx + off, cy + dy + off, cx + r * 0.9, cy + dy + (rng() - 0.5) * r * 0.2);
      ctx.strokeStyle = 'rgba(255,120,50,0.55)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,200,120,0.35)';
      ctx.lineWidth = 5;
      ctx.stroke();
    }
  } else if (body.kind === 'oasis') {
    for (let i = 0; i < 3; i++) {
      const px = cx + (rng() * 2 - 1) * r * 0.4;
      const py = cy + (rng() * 2 - 1) * r * 0.4;
      const g = ctx.createRadialGradient(px, py, r * 0.05, px, py, r * 0.4);
      g.addColorStop(0, 'rgba(110,220,150,0.18)');
      g.addColorStop(1, 'rgba(110,220,150,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(120,180,255,0.30)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
    ctx.stroke();
  } else if (body.kind === 'wreck') {
    // two broken hull plates
    for (let i = 0; i < 2; i++) {
      const px = cx + (rng() * 2 - 1) * r * 0.4;
      const py = cy + (rng() * 2 - 1) * r * 0.4;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + r * 0.5, py - r * 0.2);
      ctx.lineTo(px + r * 0.6, py + r * 0.3);
      ctx.lineTo(px + r * 0.1, py + r * 0.45);
      ctx.closePath();
      ctx.fill();
    }
    // ring of debris dots
    ctx.fillStyle = 'rgba(160,170,185,0.5)';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + rng() * 0.3;
      const d = r * (0.6 + rng() * 0.3);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.5 + rng() * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // slow-blinking red light
    const lx = cx + (rng() * 2 - 1) * r * 0.5;
    const ly = cy + (rng() * 2 - 1) * r * 0.5;
    const blink = 0.35 + 0.35 * Math.sin(time * 2 + (body.blinkPh || 0));
    ctx.fillStyle = `rgba(255,60,50,${blink})`;
    ctx.beginPath();
    ctx.arc(lx, ly, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function shadeShift(hex, amt) {
  return amt >= 0 ? lighten(hex, amt) : darken(hex, -amt);
}

function drawRing(ctx, body) {
  const cx = body.x;
  const cy = body.y;
  const r = body.r;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-18 * Math.PI / 180);
  // clip to outside the disc: no part of the ellipse is drawn inside the body
  ctx.beginPath();
  ctx.rect(-r * 3, -r * 3, r * 6, r * 6);
  ctx.arc(0, 0, r, 0, Math.PI * 2, true);
  ctx.clip('evenodd');
  // two layers with a gap between them
  ctx.strokeStyle = 'rgba(210,188,152,0.50)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.75, r * 0.42, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(226,206,172,0.40)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.52, r * 0.36, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawMoon(ctx, body, time) {
  const m = body.moon;
  if (!m) return;
  const a = m.angle + time * 0.05;
  const mx = body.x + Math.cos(a) * m.dist;
  const my = body.y + Math.sin(a) * m.dist;
  const mr = m.r;
  const lx = mx - mr * 0.38;
  const ly = my - mr * 0.42;
  const g = ctx.createRadialGradient(lx, ly, mr * 0.1, lx, ly, mr * 1.55);
  g.addColorStop(0, lighten(body.def.base, 0.35));
  g.addColorStop(0.45, body.def.base);
  g.addColorStop(1, darken(body.def.base, 0.55));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, Math.PI * 2);
  ctx.fill();
  // shadow wedge on the far side
  const lightAng = Math.atan2(ly - my, lx - mx);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.moveTo(mx, my);
  ctx.arc(mx, my, mr, lightAng + Math.PI / 2, lightAng + (Math.PI * 3) / 2);
  ctx.closePath();
  ctx.fill();
}

// ---------------------------------------------------------------------------
// The ship (ARTSPEC 3)
// ---------------------------------------------------------------------------

// The ship: a readable twin-boom survey craft — two forward booms joined by a
// cross spar, a cockpit block, one dorsal sensor mast, two engine nozzles
// with additive cyan glow and a three-particle trail fading over 0.4 s.
// Drawn 34-44 px at zoom 1.0, with a 1 px dark outline.
export function drawShipSilhouette(ctx, ship, time, zoom, scale = 1) {
  ctx.save();
  ctx.translate(ship.x, ship.y);
  ctx.rotate(ship.angle);
  ctx.scale(scale / zoom, scale / zoom);

  // three-particle trail fading over 0.4 s, alpha .5
  if (ship.thrusting) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const p = ((time * 2.5 + i * 0.133) % 0.4) / 0.4;
      const a = 0.5 * (1 - p);
      const d = -32 - p * 52;
      ctx.fillStyle = `rgba(140,220,255,${a})`;
      ctx.beginPath();
      ctx.arc(d, (i - 1) * 6, 3.2 - p * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    // two nozzle glows #9fd8ff at alpha .85, r 4
    for (const ny of [-18, 18]) {
      const glow = ctx.createRadialGradient(-28, ny, 1, -28, ny, 4);
      glow.addColorStop(0, 'rgba(159,216,255,0.85)');
      glow.addColorStop(1, 'rgba(159,216,255,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(-28, ny, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // hull: 44 px tip to tail (every coordinate x2.0), #d7dfe9, 1 px #0a1220
  ctx.beginPath();
  ctx.moveTo(42, 0);
  ctx.lineTo(-24, -8);
  ctx.lineTo(-24, 8);
  ctx.closePath();
  ctx.fillStyle = '#d7dfe9';
  ctx.fill();
  ctx.strokeStyle = '#0a1220';
  ctx.lineWidth = 1;
  ctx.stroke();

  // twin booms: two 16x6 px pods at +-18 y on the wing line
  ctx.fillStyle = '#d7dfe9';
  ctx.strokeStyle = '#0a1220';
  for (const by of [-18, 18]) {
    ctx.beginPath();
    ctx.rect(0, by - 3, 16, 6);
    ctx.fill();
    ctx.stroke();
  }

  // dorsal mast: 2x14 px
  ctx.fillStyle = '#b9c4d2';
  ctx.fillRect(16, -28, 2, 14);

  // cockpit dot r 3
  ctx.fillStyle = '#7fe3ff';
  ctx.beginPath();
  ctx.arc(24, 0, 3, 0, Math.PI * 2);
  ctx.fill();

  // two engine nozzles at the tail, under the boom pods
  ctx.fillStyle = '#3d4a5c';
  ctx.fillRect(-28, -21, 6, 6);
  ctx.fillRect(-28, 15, 6, 6);

  ctx.restore();
}

// ---------------------------------------------------------------------------
// The console (ARTSPEC 4 + 7)
// ---------------------------------------------------------------------------

export function drawStatusCard(ctx, game) {
  const x = 14;
  const y = 14;
  const w = 396;
  const h = 256; // grown by one row so the WINDOW row never clips
  const ship = game.ship;
  const stats = game.stats;
  const sites = game.sites || (game.bodies || []).length || 10;

  ctx.save();
  ctx.fillStyle = 'rgba(10,17,30,0.70)';
  rr(ctx, x, y, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(130,175,215,0.30)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  text(ctx, game.sector.name, x + 16, y + 24, { size: 15, colour: '#9fb4cc', spacing: 0.12, bold: true });

  // rows: FUEL / HULL / SAMPLES / SCANS / CHARTED / HOSTILES / WINDOW, pitch 30
  const wmm = Math.floor(game.window / 60);
  const wss = String(Math.floor(game.window % 60)).padStart(2, '0');
  const rows = [
    ['FUEL', String(Math.round(ship.fuel)), '#63b8e8'],
    ['HULL', String(Math.round(ship.hull)), hullBarColour(Math.max(0, ship.hull / stats.maxHull))],
    ['SAMPLES', String(game.samples || 0), '#cfe3f2'],
    ['SCANS', String(game.chartedCount || 0), '#cfe3f2'],
    ['CHARTED', `${game.chartedCount || 0}/${sites}`, '#6fd39a'],
    ['HOSTILES', String(ship.kills || 0), '#e8b45a'],
    ['WINDOW', `${wmm}:${wss}`, game.window <= 0 ? '#e8665a' : game.window < 60 ? '#e8a94b' : '#9fb4cc']
  ];
  rows.forEach(([label, value, colour], i) => {
    const ry = y + 46 + i * 30;
    text(ctx, label, x + 16, ry, { size: 18, colour: '#9fb4cc', spacing: 0.12, bold: true });
    text(ctx, value, x + w - 16, ry, { size: 18, colour, bold: true, align: 'right' });
    if (i === 0 || i === 1) {
      bar(ctx, x + 16, ry + 8, w - 32, 4,
        i === 0 ? Math.max(0, ship.fuel / stats.maxFuel) : Math.max(0, ship.hull / stats.maxHull),
        colour);
    }
  });
}

function bar(ctx, x, y, w, h, ratio, colour) {
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  rr(ctx, x, y, w, h, h / 2);
  ctx.fill();
  if (ratio > 0.005) {
    ctx.fillStyle = colour;
    rr(ctx, x, y, Math.max(h, w * ratio), h, h / 2);
    ctx.fill();
  }
}

function hullBarColour(ratio) {
  if (ratio > 0.5) return '#6fd39a';
  if (ratio > 0.25) return '#e8b45a';
  return '#e8665a';
}

export function drawLog(ctx, game) {
  const h = ctx.canvas.height;
  const lines = game.log.slice(-5);
  if (!lines.length) return;
  const lineH = 24;
  const y0 = h - 20 - lines.length * lineH;
  const x = 20;

  // no panel, no rectangle: the lines read straight on space with a soft
  // shadow only, so nothing ever looks like a broken scrim
  const n = lines.length;
  lines.forEach((line, i) => {
    const alpha = n > 1 ? 0.68 + 0.30 * (i / (n - 1)) : 0.85;
    ctx.save();
    ctx.shadowColor = 'rgba(4,6,12,0.9)';
    ctx.shadowBlur = 8;
    text(ctx, line.text, x, y0 + 17 + i * lineH, { size: 18, colour: '#cfe3f2', alpha });
    ctx.restore();
  });
}

// ---------------------------------------------------------------------------
// The relay and particles
// ---------------------------------------------------------------------------

export function drawRelay(ctx, relay, quotaMet, time) {
  const cx = relay.x;
  const cy = relay.y;
  const r = relay.r;

  // soft beacon glow
  const glow = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 2.6);
  glow.addColorStop(0, quotaMet ? 'rgba(99,184,232,0.22)' : 'rgba(99,184,232,0.08)');
  glow.addColorStop(1, 'rgba(99,184,232,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 2.6, 0, Math.PI * 2);
  ctx.fill();

  // station ring
  ctx.strokeStyle = quotaMet ? 'rgba(99,184,232,0.75)' : 'rgba(99,184,232,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(99,184,232,0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.35 + Math.sin(time * 1.5) * 3, 0, Math.PI * 2);
  ctx.stroke();

  // diamond marker
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = quotaMet ? 'rgba(159,180,204,0.95)' : 'rgba(159,180,204,0.7)';
  ctx.fillRect(-9, -9, 18, 18);
  ctx.strokeStyle = 'rgba(207,227,242,0.9)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-9, -9, 18, 18);
  ctx.restore();

  if (relay.singleLine) {
    // the end frame keeps exactly one line at its stated position
    text(ctx, relay.singleLine, relay.labelX, relay.labelY, {
      size: 13, colour: '#6fd39a', spacing: 0.1, align: 'center', bold: true
    });
    return;
  }
  text(ctx, 'RELAY', cx, cy + r + 22, { size: 12, colour: '#9fb4cc', spacing: 0.14, align: 'center' });
  if (quotaMet) {
    text(ctx, 'CHART COMPLETE · DELIVER', cx, cy + r + 38, {
      size: 11, colour: '#6fd39a', spacing: 0.1, align: 'center'
    });
  }
}

export function drawParticles(ctx, particles) {
  for (const p of particles) {
    const a = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.colour;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
