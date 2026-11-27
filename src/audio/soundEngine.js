/**
 * Procedural Web Audio API synthesizer.
 * Generates all sound effects in code so zero external audio files are needed.
 */
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  /** Unlocks or resumes the browser AudioContext on user gesture. */
  unlock() {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
    } catch {
      // Ignore browser audio policy blocks until next user interaction
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    document.querySelectorAll('.mute-icon').forEach((el) => {
      el.textContent = this.muted ? '🔇' : '🔊';
    });
  }

  /** Helper to create a filtered noise burst source. */
  _playFilteredNoise({ duration, sampleFn, filterFreqStart, filterFreqEnd, q, gainStart }) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bufSize = Math.floor(this.ctx.sampleRate * duration);
    const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = sampleFn(i, bufSize);
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreqStart, now);
    if (filterFreqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(filterFreqEnd, now + Math.max(0.02, duration - 0.02));
    }
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainStart, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter).connect(gain).connect(this.ctx.destination);
    noise.start(now);
  }

  /** Helper to play a single oscillator envelope. */
  _playTone({ type = 'sine', startFreq, endFreq, peakGain, duration, startOffset = 0 }) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + startOffset;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, t);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
    }

    gain.gain.setValueAtTime(peakGain, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playTick(pitch = 420) {
    this._playTone({
      type: 'triangle',
      startFreq: pitch,
      endFreq: pitch * 0.5,
      peakGain: 0.22,
      duration: 0.09
    });
  }

  playDrawBell() {
    if (this.muted || !this.ctx) return;
    [880, 1320, 1760, 2480].forEach((freq, idx) => {
      this._playTone({
        type: idx % 2 === 0 ? 'sine' : 'triangle',
        startFreq: freq,
        peakGain: 0.18 / (idx + 1),
        duration: 0.95
      });
    });
  }

  playHolsterDrawAndCock() {
    this._playFilteredNoise({
      duration: 0.16,
      sampleFn: (i, n) => (Math.random() * 2 - 1) * Math.sin((i / n) * Math.PI),
      filterFreqStart: 520,
      filterFreqEnd: 2400,
      q: 1.4,
      gainStart: 0.32
    });

    [0.055, 0.095].forEach((offset, idx) => {
      this._playTone({
        type: 'square',
        startFreq: idx === 0 ? 1850 : 2550,
        endFreq: 620,
        peakGain: 0.16,
        duration: 0.028,
        startOffset: offset
      });
    });
  }

  playBulletWhiz() {
    this._playFilteredNoise({
      duration: 0.34,
      sampleFn: (i, n) => (Math.random() * 2 - 1) * Math.sin((i / n) * Math.PI),
      filterFreqStart: 2200,
      filterFreqEnd: 380,
      q: 3.2,
      gainStart: 0.28
    });

    this._playTone({
      type: 'sine',
      startFreq: 1150,
      endFreq: 360,
      peakGain: 0.09,
      duration: 0.28
    });
  }

  playRicochetMiss() {
    this._playTone({
      type: 'triangle',
      startFreq: 1780,
      endFreq: 420,
      peakGain: 0.22,
      duration: 0.26
    });
  }

  playGunshot(isHeavy = false) {
    this._playFilteredNoise({
      duration: 0.3,
      sampleFn: (i, n) => (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.22)),
      filterFreqStart: isHeavy ? 620 : 1220,
      q: 0.7,
      gainStart: isHeavy ? 0.65 : 0.48
    });

    this._playTone({
      type: 'sawtooth',
      startFreq: isHeavy ? 145 : 210,
      endFreq: 32,
      peakGain: isHeavy ? 0.52 : 0.38,
      duration: 0.24
    });
  }

  playJamClick() {
    [0, 0.08].forEach((delay, idx) => {
      this._playTone({
        type: 'square',
        startFreq: idx === 0 ? 1050 : 720,
        endFreq: 220,
        peakGain: 0.24,
        duration: 0.05,
        startOffset: delay
      });
    });
  }

  playSlowMoDrop(isTransition = false) {
    this._playTone({
      type: 'sine',
      startFreq: isTransition ? 240 : 160,
      endFreq: isTransition ? 62 : 36,
      peakGain: isTransition ? 0.26 : 0.44,
      duration: isTransition ? 0.45 : 0.9
    });
  }

  playMetalClang(isClash = false) {
    if (this.muted || !this.ctx) return;
    const freqs = isClash ? [1420, 2180, 3140, 420] : [920, 1480, 2110];
    freqs.forEach((f, idx) => {
      this._playTone({
        type: idx === 3 ? 'sawtooth' : 'sine',
        startFreq: f,
        endFreq: f * 0.92,
        peakGain: isClash ? 0.25 : 0.18,
        duration: isClash ? 0.65 : 0.42
      });
    });
  }

  playHitThud() {
    this._playTone({
      type: 'sine',
      startFreq: 145,
      endFreq: 36,
      peakGain: 0.45,
      duration: 0.18
    });
  }

  playVictory(won) {
    if (this.muted || !this.ctx) return;
    this._playTone({
      type: 'sine',
      startFreq: won ? 784 : 330,
      peakGain: 0.24,
      duration: 1.1
    });

    const notes = won ? [392, 493.88, 587.33, 783.99] : [329.63, 293.66, 246.94, 196.0];
    notes.forEach((freq, i) => {
      this._playTone({
        type: 'triangle',
        startFreq: freq,
        peakGain: 0.2,
        duration: 0.55,
        startOffset: i * 0.13
      });
    });
  }
}

export const sfx = new SoundEngine();
