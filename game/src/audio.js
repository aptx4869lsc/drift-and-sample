// audio.js — synthesis only.
//
// This module owns sound and nothing else: a small WebAudio layer that
// synthesises every effect the game has — a low pad under the title, a
// rising sweep while a scan is in progress, a two-note chime when a body
// charts, a descending tone when a claim is lost, a thump on hull damage
// and a whoosh on a jump between sectors. There are no audio files; every
// sound is oscillators, envelopes and filtered noise. Nothing starts until
// the first input unlocks the context, because browsers block audio before
// that. The game never calls the DOM from here either: it is driven by
// main.js, which knows when events happen.

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.padOn = false;
    this.sweepOn = false;
    this._padNodes = null;
    this._sweepNodes = null;
    this._noise = null;
  }

  // Browsers block audio until a user gesture; every input handler in
  // main.js calls this first.
  unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch {
        this.ctx = null;
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (muted) {
      this.pad(false);
      this.sweep(false);
    }
  }

  _noiseBuffer() {
    if (this._noise) return this._noise;
    const len = this.ctx.sampleRate * 1;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this._noise = buf;
    return buf;
  }

  // one enveloped oscillator
  tone(freq, dur, opts = {}) {
    if (!this.ctx || this.muted) return;
    const {
      type = 'sine', peak = 0.12, slideTo = null, delay = 0, filter = null
    } = opts;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let head = osc;
    if (filter) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = filter.type || 'lowpass';
      lp.frequency.value = filter.freq || 800;
      osc.connect(lp);
      head = lp;
    }
    head.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noise(dur, opts = {}) {
    if (!this.ctx || this.muted) return;
    const { peak = 0.2, delay = 0, from = 400, to = 2400 } = opts;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer();
    src.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(from, t0);
    bp.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    bp.Q.value = 1.2;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  // a low pad under the title
  pad(on) {
    if (!this.ctx || this.muted) return;
    if (on && !this.padOn) {
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.05, this.ctx.currentTime + 1.5);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 240;
      g.connect(lp);
      lp.connect(this.ctx.destination);
      [55, 55.5, 110.3].forEach((f, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        osc.connect(g);
        osc.start();
        if (i === 0) this._padNodes = { g, oscs: [osc] };
        else this._padNodes.oscs.push(osc);
      });
      this._padNodes.g = g;
      this.padOn = true;
    } else if (!on && this.padOn) {
      const g = this._padNodes.g;
      g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.6);
      this._padNodes.oscs.forEach((osc) => osc.stop(this.ctx.currentTime + 0.7));
      this._padNodes = null;
      this.padOn = false;
    }
  }

  // a rising sweep while a scan is in progress
  sweep(on) {
    if (!this.ctx || this.muted) return;
    if (on && !this.sweepOn) {
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.045, this.ctx.currentTime + 0.1);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      g.connect(lp);
      lp.connect(this.ctx.destination);
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(920, this.ctx.currentTime + 1.4);
      osc.connect(g);
      osc.start();
      this._sweepNodes = { g, osc };
      this.sweepOn = true;
    } else if (!on && this.sweepOn) {
      const n = this._sweepNodes;
      n.g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.12);
      n.osc.stop(this.ctx.currentTime + 0.15);
      this._sweepNodes = null;
      this.sweepOn = false;
    }
  }

  // two-note chime when a body charts
  chime() {
    this.tone(660, 0.14, { peak: 0.10 });
    this.tone(880, 0.3, { peak: 0.12, delay: 0.11 });
    this.tone(1320, 0.4, { peak: 0.05, delay: 0.11 });
  }

  // descending tone on a claim lost
  claimLost() {
    this.tone(440, 0.5, { type: 'triangle', peak: 0.14, slideTo: 160 });
  }

  // thump on hull damage
  thump() {
    this.tone(90, 0.22, { peak: 0.3, slideTo: 38 });
    this.noise(0.1, { peak: 0.08, from: 200, to: 80 });
  }

  // whoosh on a jump between sectors
  whoosh() {
    this.noise(0.55, { peak: 0.22, from: 300, to: 2600 });
    this.tone(120, 0.5, { type: 'sine', peak: 0.08, slideTo: 600 });
  }
}
