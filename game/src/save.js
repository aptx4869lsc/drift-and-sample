// save.js — persistence, failure-tolerant.
//
// This module owns the save file: one localStorage key, versioned, holding
// the best sector reached, samples logged and the upgrades bought. Every
// read and write is wrapped so a corrupt, missing or hostile storage never
// throws — a run that cannot save still plays, it just does not remember.
// The game never touches localStorage from anywhere else.

const KEY = 'drift-sample-save-v1';
const VERSION = 1;

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    if (data.v !== VERSION) return null;
    return {
      bestSector: Number.isFinite(data.bestSector) ? data.bestSector : 0,
      samples: Number.isFinite(data.samples) ? data.samples : 0,
      upgrades: (data.upgrades && typeof data.upgrades === 'object') ? data.upgrades : {}
    };
  } catch {
    return null;
  }
}

export function writeSave(state) {
  try {
    const payload = {
      v: VERSION,
      bestSector: Number.isFinite(state.bestSector) ? state.bestSector : 0,
      samples: Number.isFinite(state.samples) ? state.samples : 0,
      upgrades: state.upgrades || {}
    };
    localStorage.setItem(KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function saveProgress(game) {
  return writeSave({
    bestSector: game.sectorIndex,
    samples: game.samples,
    upgrades: game.upgrades
  });
}
