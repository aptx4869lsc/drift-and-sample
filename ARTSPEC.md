# ART SPEC — how each thing must be drawn

Numbers, order and blend modes, not adjectives. Implement exactly; the model that
judges us sees four screenshots before it sees a line of code.

## 1. The sky (behind everything, every screen)

1. **Base**: vertical gradient `#04060c` → `#0a1020` → `#05070d`.
2. **Nebula wash**: three radial gradients, drawn additively at low alpha, at fixed
   positions for the sector seed: radius 900–1400 px, colours
   `rgba(58,92,152,0.10)`, `rgba(128,64,148,0.07)`, `rgba(40,120,120,0.06)`.
   Two more at radius 500 with alpha 0.05 for depth.
3. **Stars, three layers**: 260 stars at speed 0.15, radius 0.5–0.9, alpha 0.30;
   140 at speed 0.35, radius 0.8–1.3, alpha 0.55; 70 at speed 0.60, radius 1.2–1.9,
   alpha 0.85. The near layer twinkles on a per-star phase. Positions from the
   sector seed, wrapped to the parallax tile.
4. **Vignette**: radial gradient from centre, transparent to `rgba(0,0,0,0.45)` at
   the corners, drawn last over the sky but under the UI.

## 2. A body, in this order

Light comes from the upper left: `lx = cx - r*0.38, ly = cy - r*0.42`.

1. **Ambient glow**: radial gradient, inner `r*0.9` → outer `r*2.4`, colour by kind
   (`rgba(150,200,255,…)`, `rgba(255,180,120,…)`, …) at alpha 0.14 at the centre,
   0 at the edge.
2. **Base disc** (clipped to the circle from here on): radial gradient centred at
   the light point, radius `r*1.55`; stops 0 → base colour lightened 35 %, 0.45 →
   base, 0.80 → base darkened 25 %, 1 → base darkened 55 %.
3. **Surface**, by kind:
   - *gas*: 9–13 horizontal bands, each an arc-filled band of the disc at
     `y = cy + (i - n/2) * r*0.15`, height `r*0.15`, alternating alpha 0.08/0.14,
     colour shifted ±8 % in lightness; one storm oval at `(cx - r*0.2, cy + r*0.25)`,
     `rx = r*0.22, ry = r*0.14`, lighter, alpha 0.20, plus a darker inner ellipse.
   - *rock*: 14 craters at seeded polar positions inside `r*0.85`; each a dark
     ellipse (alpha 0.22) with a light rim arc on the light side (alpha 0.12).
   - *ice*: 7–9 cracks: polylines from a seeded point outward, stroke
     `rgba(210,240,255,0.28)`, width 1.2, plus a white cap arc at the top-left.
   - *ember*: a dark crust and 5 molten seams: quadratic curves stroked twice,
     `rgba(255,120,50,0.55)` width 2.2 and `rgba(255,200,120,0.35)` width 5.
   - *oasis*: 3 mottled patches (radial gradients, green, alpha 0.18) and a thin
     blue shoreline ring.
   - *wreck*: two dark polygons as broken hull plates, a ring of debris dots, and
     one slow-blinking red light.
4. **Terminator**: a linear gradient across the disc from the light side
   (transparent at 40 % of the way) to `rgba(0,0,0,0.55)` at the far limb.
5. **Rim light**: stroke the lit limb — an arc of 120° facing the light — width
   2.5, colour `rgba(190,225,255,0.85)`, `shadowBlur = 10`, `shadowColor` same.
6. **Atmosphere**: radial gradient ring from `r*1.00` to `r*1.28`, colour of the
   body at alpha 0.20 → 0.
7. **Ring**, if present: `save`, translate to centre, rotate −0.5 rad,
   `scale(1, 0.38)`: three circles of radius `r*1.34 / 1.44 / 1.58`, lineWidth
   10 / 5 / 2, stroke `rgba(200,210,235,0.18 / 0.26 / 0.45)`; plus a white core
   circle at `1.40`, width 1.2, alpha 0.5. Draw the back half before the disc and
   the front half after it, by clipping to `y < 0` and `y > 0` in ring space.
8. **Satellite**: one small moon at `r*1.9` with its own light and a shadow wedge.

Every body is drawn in local space; the camera translates once.

## 3. The ship

Body: a narrow dart, 26 px long, points `(14,0) (-9,-8) (-5,0) (-9,8)`; fill with
a vertical gradient `#dfe9f5` → `#7f93aa`; a darker cockpit wedge near the nose.
Engine: when thrusting, two additive triangles from `(-6,±3)` to `(-22,0)` in
`rgba(150,215,255,0.75)` and a soft round glow at the nozzle, radius 9, alpha 0.35.
When drifting, a thin vapour trail of 6 fading dots. The ship never scales with
zoom.

## 4. Interface

Fonts: system sans, uppercase, letter-spacing 0.12 em for labels, 0.02 em for
values. Colours: text `#9fb4cc`, dim `#5d718c`, accent per system (fuel `#63b8e8`,
hull green `#6fd39a` → amber `#e8b45a` → red `#e8665a`).

- **Status card**: x 20, y 20, w 340, h 150, fill `rgba(8,14,24,0.55)`, 1 px
  border `rgba(120,160,200,0.18)`, 8 px radius. Sector name 11 px letterspaced at
  the top; three rows: FUEL bar (h 6, rounded), HULL bar, then `KILLS n` and
  `CHARTED 3 / 6 REQUIRED`.
- **Survey log**: x 20, bottom −20, w 500, five lines, 11 px, the newest at the
  bottom, older lines fading to alpha 0.35. No box, just the text over a soft
  gradient scrim so it never collides with a planet.
- **Chart**: top right, 230 × 150, sector aspect preserved, dots for bodies, a ring
  for the ship, a diamond for the relay, a small square for a claim in the
  claimant's colour.
- **Agents panel**: below the chart, 230 wide; each rival as a colour chip, its
  name, `n CLAIMED`, and under it one dim line of what it is doing.
- **Compass**: above the ship, a small wedge pointing to the relay with the
  distance in km-style units.
- **Body label**: name in 10 px letterspaced above the body, status line 9 px
  below it (`CHARTED`, `SURVEYING 62%`, `VEGA-9 CLAIM`), never overlapping.

## 5. The four frames

They are staged, not captured mid-play. A staged frame settles the camera first
and then places objects in screen space, so the composition is exact:

- **cover**: giant at (1010, 486) r150 with ring; moon at (278, 612) r62; distant
  body at (470, 250) r42; ship at (700, 552) facing right, thrust lit; rivals at
  (1288, 716) and (596, 318); every other body parked outside the frame; fuel 78,
  hull 92, charted 3, four log lines, four agent events, one lance burst landing
  on the giant's limb with sparks.
- **play**: ship right of a ringed planet, one scan at 62 %, three bodies in frame,
  no combat, fuel 68.
- **combat**: the ×3 chain banner, three rivals, two drones, tracers from the
  ship's nose, hull 74, kills 2.
- **end**: the run summary.

The frame must never be mostly black: if a staged frame leaves more than a third
of the canvas empty, move a body into it.


## 6. How a staged frame is captured (both of these broke us twice)

Headless Chrome runs with `--virtual-time-budget`, so it takes the picture after
the page has loaded, not at the instant of the draw. Two rules follow:

1. **A staged frame must keep redrawing itself.** Enter a requestAnimationFrame
   loop that redraws the same settled frame every frame. A single `draw()` call
   at load time is captured as pure black, even though the canvas holds a correct
   image — we lost two rehearsals to exactly this, 6303-byte black PNGs.
2. **Never trust your own eyes on a screenshot you did not measure.** Before
   claiming a frame is done, run `python tools/shoot.py --shot vis` (or no
   `--shot` for all four) and read the numbers it prints. The frame passes when
   `ok: true`, `mean >= 0.03` and `colours >= 120`. `BLANK:` must be empty.

## 7. Legibility at contact-sheet size

The judge does not see the frames full size. All four are pasted into a 768-wide
sheet, so every pixel of type is halved. Text that only reads at 1600 wide is
invisible there.

- Status card labels and values: at least 18 px, bold, on a dark panel with a
  1 px light border; value column right-aligned so `78` and `92` line up.
- Survey log: at least 17 px, colour `#cfe3f2` at 0.85 alpha, one line per entry,
  the newest at the bottom; the oldest entry may fade but not below 0.55.
- Planet and sample names: at least 16 px, letter-spaced, never inside the limb.
- One number per resource that reads at a glance: `FUEL 78`, `HULL 92`,
  `CHARTED 3`.
- Keep the top-left card and the bottom-left log in every in-game frame; they are
  what makes the sheet read as a game rather than a wallpaper.
