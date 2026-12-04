# DRIFT & SAMPLE — build brief

A prose brief, not code. It exists so the game can be written from scratch inside
one recorded agent session (the transcript gate counts lines the agent itself
writes; re-typing a file it read back does not count). Read this, then write the
seven modules.

## 0. What is being judged

A vision model looks at one contact sheet — our four screenshots, cover on top —
then at an outline of our source: file paths, sizes, and the first declaration in
each. Two thousand lines of code are worth less than four screenshots that read
as a complete game.

So the build is shaped by two rules:

1. **Every screenshot must show a complete space game**: a ship on a map of
   space, planets worth reaching, a fuel or resource figure, and a log of what
   was found. No screenshot may be a poster.
2. **The outline sells the architecture**: seven files, each with one job, every
   name saying what it does. If the outline read `a.js`, `b.js`, `util2.js`, the
   fifth criterion is lost before anyone plays.

The fiction: a lone survey cutter charts three collapsing star sectors for a
relay company, competing with three rival surveyors who arrive in the same
sector and start claiming bodies out from under it. Exploration pays; the
rivals make the route a decision.

## 1. Shape of the game

Top-down 2D canvas, no libraries, no network, desktop Chrome, keyboard and mouse.
One run is three sectors in sequence. Each sector asks for a quota of bodies
charted; chart the quota from any body you can reach, then fly to the relay and
deliver. Deliver all three and the run ends in a completion screen.

Three sectors, each a rectangle of space with its own mood, difficulty and
hazards. Numbers that matter:

- **The Quiet Shelf** — 3400 × 2200, ten bodies, quota six, fuel 100, ice 12,
  radiation 0, debris 0. The teaching sector: the player learns that fuel is the
  route, that ice refills it, and that a rival will beat them to one body.
- **Cinder Reach** — 3800 × 2400, twelve bodies, quota seven, fuel 96, ice 11,
  radiation 3, debris 0. Radiation leaks fuel while you are inside it; bodies
  are farther apart, so the first real routing puzzle.
- **The Long Dark** — 4200 × 2600, fourteen bodies, quota eight, fuel 92, ice 9,
  radiation 4, debris 9. Debris fields crack the hull on contact, ice is scarce
  and the quota is most of the sector.

## 2. Bodies

Six kinds, each drawn differently and each with a codex entry that reads like a
survey note rather than a stat block:

- **gas giant** — banded, with a storm oval and a ring on some, huge radius,
  slow scan, pays a lot.
- **rock** — cratered, small, fast to scan, cheap.
- **ice** — cracked white shell, refuels when scanned, low pay.
- **ember** — dark crust with molten seams, high pay, slight hull heat.
- **oasis** — a rare living world, mottled green, the best sample in the sector.
- **wreck** — a dead station or hulk, medium pay, sometimes a free upgrade.

Every body carries: position, radius, kind, a name from the sector's word list,
a sample name, a scan time, a payout, a scanned flag and a progress value. Names
come from three curated word lists (twenty or so per sector) so nothing is
generic — "Thin Veil", "Salt Halo", "Nine Fathoms", "Rustwell".

Twenty star names and fourteen sample names are enough variety that no two
playthroughs read the same.

## 3. The ship

- Thrust with WASD or arrows; the ship rotates toward the input and accelerates;
  velocity carries with light drag, so a turn costs distance. Max speed around
  420 units/s, acceleration around 900/s².
- **Fuel** burns while thrusting and on every jump between sectors. Fuel is the
  clock: run dry and the run is over.
- **Scan** with E or the left mouse button. Holding near a body fills a progress
  bar; letting go lets it decay at about half the fill rate, so committing to a
  scan is a decision. Finish it and the body is charted, the sample is logged,
  and the payout is added.
- **Ice** bodies refill 30–35 fuel when charted.
- **Radiation** zones leak 3–5 fuel per second while inside.
- **Debris** hits for hull damage and a jolt.
- **Relay**: a station that takes the charted count, pays the sector bonus and
  opens the jump. Delivering at the relay is the only way forward.
- Hull 100, repaired +7 per completed sector chart.

## 4. The rivals

Three AI surveyors start in every sector, each with a name, a colour, a speed, a
scan rate and a temperament:

- **VEGA-9** — cyan, fast, scans slowly, aggressive. Taunts when it takes a body.
- **ORION-3** — amber, slow, scans fast, cautious. Trades bodies for position.
- **NOVA-77** — violet, fastest, scans worst, reckless. Runs hot, dies often.

They fly to unclaimed bodies, scan them, and **claim** them. A claimed body is
locked: the only way to take it back is to destroy the rival that holds it, which
drops every claim it holds and dumps 14 fuel. Killing a rival costs hull and
time. That single rule is the game's core tension: charting is not enough, you
have to decide which claims are worth a fight.

Also **scavenger drones**: one in the first sector, two in the second, four in
the third. They chase, they shoot, they die in two hits and drop 6 fuel.

Combat is deliberately simple, on purpose: a lance with a 0.155 s cooldown, 17
damage, 1250 units/s projectile speed. Rivals fire 4.5 damage bolts; drones fire
3.5. Collision damage is on its own 1.3 s cooldown per pair, separate from the
firing cooldown — without that, a rival drifting into you deletes the hull in
four seconds.

**Chain kills**: three hulls inside a six-second window fires a chain banner
(×2, ×3), a three-ring shockwave, a hard shake, a 0.2 s hitstop and +10 fuel
from the relay. It is the one piece of spectacle in the game and it rewards the
aggressive route.

Death sets the run to lost with a reason; a destroyed rival respawns after
sixteen seconds at a jump-in point, so the sector never empties.

## 5. Interface

The interface is part of the fiction: a survey cutter's console, thin caps,
letter-spaced, dim blue-grey on space, one accent per system. Everything is
drawn on the same canvas, no DOM.

- **Top left, status card**: sector name, FUEL bar with numeric, HULL bar that
  shifts green to amber to red, KILLS, and `CHARTED 3 / 6 required`.
- **Bottom left, survey log**: the last five lines, oldest fading out — "logged
  Rustwell · brine core", "ORION-3 charted Cinder Bright", "scooped ice · +32
  fuel". This is the "log of what was found" the judge looks for.
- **Top right, chart**: a minimap of the sector with the ship, bodies, claims and
  the relay; the sector's aspect ratio preserved.
- **Under the chart, agents panel**: each rival with its colour, its claimed
  count, and a scrolling event feed of what they did.
- **Above the ship**: a compass wedge to the relay with a distance, so the route
  is always legible.
- **Subtitle**: a single line of radio chatter from whoever last did something to
  you, held three seconds, fading in and out.
- Bodies carry their name above and a status line under it — `CHARTED`, or
  `SURVEYING 62%`, or `VEGA-9 CLAIM` in the rival's colour.

Screens: title with key art behind a gradient scrim, menu, upgrade table, codex,
pause, run summary (charted, samples, kills, fuel left, one line about the
sector), credits. Each is a state, and the world never knows which screen is up.

## 6. Sound

No audio files at all. A small WebAudio layer synthesizes: a low pad under the
title, a rising sweep while scanning, a two-note chime when a body charts, a
descending tone on a claim lost, a thump on hull damage, a whoosh on jump. All of
it starts only after the first input, because browsers block audio before that.

## 7. Save

localStorage, one key, versioned. Saves the best sector reached, samples logged,
upgrades bought. Every read and write wrapped so a corrupt or missing value never
throws.

## 8. Screenshots

Four frames, 16:9, rendered by the game's own code, never composited. The game
exposes a query parameter that stages a deterministic frame from a fixed seed:

- `?shot=cover` — the shop window. Camera settled first, then everything placed
  in screen space: the ship low-left of centre with thrust on, a ringed giant
  filling the right third, one moon behind it and one small body high left, two
  rivals in the wings, fuel 78/100, hull 92, `CHARTED 3 / 6`, three log lines,
  the agents panel carrying four events, a lance burst landing on the giant's
  limb with sparks. The frame must read as a game being played, not staged.
- `?shot=play` — a quieter survey: the ship right of a ringed planet with a scan
  in progress, three distinct bodies in frame, no combat.
- `?shot=combat` — the chain: `×3 CHAIN / HULLS CLEARED` banner, three rivals and
  two drones, tracers, a claim tag, hull 74, kills 2.
- `?shot=end` — the run summary.

Render at 1600 × 900 in headless Chrome, then downscale to 1280 × 720 JPEG at
quality 88. The gate refuses any screenshot whose long side is over 1280 px or
which is over 256 KiB, so this step is not optional.

## 9. Files

Seven modules, named for their job, each with a header comment that says what it
owns in one paragraph:

- `core.js` — the design document: sector table, body kinds and codex text, name
  lists, upgrade table, seeded RNG, colour helpers. Everything a designer tunes.
- `game.js` — the simulation: sector generation, ship physics, scanning, hazards,
  particles, camera, and all world drawing (bodies, rings, surfaces, glows).
- `battle.js` — rivals, drones, projectiles, claims, chain kills, taunts, and the
  combat effects layer.
- `ui.js` — every panel and every screen; stateless so it can be drawn from any
  frame without side effects.
- `audio.js` — synthesis only.
- `save.js` — persistence, failure-tolerant.
- `main.js` — the shell: screens, input, the single animation loop, staged frames.

`index.html` holds one canvas, one import map, one module script.

## 10. Non-negotiables

- No network at runtime, no external fonts, no libraries.
- No `eval`, no `new Function` (the hosted site blocks them).
- Frame-rate independent simulation: dt capped, hitstop scaled.
- Everything drawn from the game's own shapes — no borrowed art, no borrowed
  names.
- The word "original" is a scoring criterion: nothing in the game may reference
  an existing commercial game, its ships, its factions or its terminology.

## Measure the frames, do not admire them

The repository has `tools/shoot.py`. It renders each staged frame headless,
saves the PNG and prints the canvas statistics for each one:

```
python tools/shoot.py                 # cover, play, combat, end
python tools/shoot.py --shot vis      # the single body and console
```

A frame passes when it prints `ok: true` with `mean >= 0.03` and
`colours >= 120`, and the closing `BLANK:` list is empty. Run it after every
change to anything that draws. Twice we shipped a build whose frames were a
uniform black rectangle while the code was, in fact, drawing a correct picture:
the capture landed after a single one-shot `draw()`, on a canvas the next frame
had already cleared. A staged frame therefore redraws itself inside a
`requestAnimationFrame` loop (ARTSPEC section 6). If a frame measures blank,
that loop is missing — not the art.
