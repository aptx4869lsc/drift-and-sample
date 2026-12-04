[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/aptx4869lsc/drift-and-sample/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/aptx4869lsc/drift-and-sample/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

# Drift & Sample

A survey game in deep space. You fly a small survey craft through a quiet
shelf of unclaimed worlds, chart them before three rival drones do, and bring
the samples home through a relay that pays in fuel.

Built for the [make.fun](https://make.fun) bounty
[Make the best space exploration game](https://make.fun/bounty/best-space-exploration-game-20261204-1200).

## Run it

```
node main.ts
```

Then open http://127.0.0.1:8080 . Node 22, standard library only, no network at
run time, no build step.

## How it plays

- Chart six bodies per sector: fly close, hold, and the survey fills.
- Three rival agents claim the same bodies; a claim you scan through is yours.
- Samples are worth fuel. Fuel is range. Range is the next sector.
- Chain kills and clean scans both pay; the relay takes its cut either way.

Controls: W A S D or the arrow keys to fly, Space to fire, Enter to dock and
sell, Escape for the sector chart. Progress saves to local storage.

## Screenshots

`screenshots/1-cover.jpg` through `screenshots/4-end.jpg`, rendered by the game
itself at 1600x900 and scaled to 1280x720.

MIT licensed. See LICENSE.
