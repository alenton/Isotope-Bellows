/**
 * G1135 — Isotope Bellows
 * Zero-asset procedural Web Audio API synthesizer (Phase 9).
 *
 * Generates:
 * - Pneumatic air bladder hiss & striker thump
 * - Continuous cyclotron hearth thermal hum (modulated by temp & ambient phase)
 * - Geiger-Müller clicks scaled by radioactive trail density, blockages & hover proximity
 * - Phase-shift horn alarm & pre-flip warning ticks
 * - Stabilization win chime & meltdown / flameout failure chimes
 */

export class AudioEngine {
  constructor() {
    this._ctx = null;
    this._masterGain = null;
    this._compressor = null;
    this._noiseBuffer = null;

    // Continuous thermal hum bus nodes
    this._humGain = null;
    this._humFilter = null;
    this._humOscMain = null;
    this._humOscSub = null;
    this._humLfo = null;
    this._humLfoGain = null;

    this._muted = false;
    this._unlocked = false;
    this._geigerTimer = 0.25;
    this._lastPumpAt = new Map();
    this._lastWarningBucket = -1;
    this._masterVolume = 0.42;
  }

  /**
   * Initialize and resume AudioContext strictly after a user gesture.
   */
  unlock() {
    this._unlocked = true;
    if (this._ctx) {
      if (this._ctx.state === 'suspended' && typeof this._ctx.resume === 'function') {
        this._ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = typeof window !== 'undefined'
      ? (window.AudioContext || window.webkitAudioContext)
      : null;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.14;

      const master = ctx.createGain();
      master.gain.value = this._muted ? 0 : this._masterVolume;

      master.connect(compressor);
      compressor.connect(ctx.destination);

      this._ctx = ctx;
      this._masterGain = master;
      this._compressor = compressor;
      this._noiseBuffer = this._createNoiseBuffer(ctx, 2.0);
      this._setupThermalHum(ctx, master);

      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        ctx.resume().catch(() => {});
      }
    } catch {
      this._ctx = null;
    }
  }

  /**
   * Toggle mute state smoothly without speaker clicks.
   * @param {boolean} muted
   */
  setMuted(muted) {
    this._muted = Boolean(muted);
    if (!this._ctx || !this._masterGain) return;
    const now = this._ctx.currentTime;
    const target = this._muted ? 0 : this._masterVolume;
    this._masterGain.gain.cancelScheduledValues(now);
    this._masterGain.gain.setTargetAtTime(target, now, 0.025);
  }

  /**
   * @returns {boolean}
   */
  isMuted() {
    return this._muted;
  }

  /**
   * Reset transient per-run audio timers (call on sector start/reset).
   */
  resetRunState() {
    this._lastWarningBucket = -1;
    this._geigerTimer = 0.25;
    this._lastPumpAt.clear();
  }

  /**
   * Trigger pneumatic air bladder compression hiss + mechanical striker thump.
   * @param {number} [intensity=0.8] Normalized stroke intensity [0, 1].
   * @param {string} [sourceId='default'] Bellows ID for anti-spam cooldown.
   */
  playBellowsPump(intensity = 0.8, sourceId = 'default') {
    if (this._muted || !this._isReady()) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;

    // 85ms cooldown per rig keeps rapid clicks crisp without clipping
    const prev = this._lastPumpAt.get(sourceId) ?? -Infinity;
    if (now - prev < 0.085) return;
    this._lastPumpAt.set(sourceId, now);

    const amt = Math.max(0.15, Math.min(1, intensity));
    const dur = 0.16 + amt * 0.12;

    // 1. Filtered noise air blast
    if (this._noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600 + amt * 700, now);
      filter.frequency.exponentialRampToValueAtTime(520, now + dur);
      filter.Q.setValueAtTime(1.1 + amt * 0.6, now);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.24 * amt, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(filter);
      filter.connect(env);
      env.connect(this._masterGain);

      const maxOffset = Math.max(0, this._noiseBuffer.duration - dur - 0.05);
      const offset = Math.random() * maxOffset;
      src.start(now, offset, dur + 0.02);
    }

    // 2. Low mechanical piston thump
    const thump = ctx.createOscillator();
    const thumpEnv = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(115, now);
    thump.frequency.exponentialRampToValueAtTime(46, now + 0.075);

    thumpEnv.gain.setValueAtTime(0.0001, now);
    thumpEnv.gain.linearRampToValueAtTime(0.16 * amt, now + 0.006);
    thumpEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);

    thump.connect(thumpEnv);
    thumpEnv.connect(this._masterGain);
    thump.start(now);
    thump.stop(now + 0.095);
  }

  /**
   * Trigger a crisp radioactive Geiger-Müller tube click.
   * @param {number} [intensity=0.6]
   */
  playGeigerClick(intensity = 0.6) {
    if (this._muted || !this._isReady()) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;
    const amt = Math.max(0.2, Math.min(1, intensity));

    if (this._noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2400 + Math.random() * 1400, now);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.11 * amt, now + 0.0012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.0075);

      src.connect(hp);
      hp.connect(env);
      env.connect(this._masterGain);

      const maxOffset = Math.max(0, this._noiseBuffer.duration - 0.05);
      src.start(now, Math.random() * maxOffset, 0.012);
    }

    // Subtle metallic resonant ping for unmistakable Geiger character
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(2900 + Math.random() * 900, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.032 * amt, now + 0.0008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.006);
    osc.connect(g);
    g.connect(this._masterGain);
    osc.start(now);
    osc.stop(now + 0.009);
  }

  /**
   * Trigger dual-pulse industrial alarm when ambient cycle flips phase.
   * @param {'EXPANSION' | 'CONTRACTION'} nextPhase
   */
  playPhaseShiftAlarm(nextPhase) {
    if (this._muted || !this._isReady()) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;
    const isExpansion = nextPhase === 'EXPANSION';
    const startFreq = isExpansion ? 290 : 450;
    const endFreq = isExpansion ? 470 : 210;

    for (let pulse = 0; pulse < 2; pulse += 1) {
      const t0 = now + pulse * 0.21;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();

      osc.type = isExpansion ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(startFreq, t0);
      osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + 0.16);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(isExpansion ? 1350 : 980, t0);

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(0.11, t0 + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this._masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.19);
    }
  }

  /**
   * Quiet pre-flip sonar tick played during the cycle warning window.
   * @param {'EXPANSION' | 'CONTRACTION'} currentPhase
   */
  playPhaseWarningTick(currentPhase) {
    if (this._muted || !this._isReady()) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(currentPhase === 'EXPANSION' ? 760 : 520, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.045, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    osc.connect(env);
    env.connect(this._masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /**
   * Shimmering ascending chord chime on sector stabilization clear.
   */
  playLevelClearChime() {
    if (this._muted || !this._isReady()) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;
    const notes = [261.63, 329.63, 392.0, 493.88, 523.25]; // C4 E4 G4 B4 C5

    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.075;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t0);

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(0.095, t0 + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.85);

      osc.connect(env);
      env.connect(this._masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.9);
    });
  }

  /**
   * Distinct failure chime tailored for Meltdown/Overload vs Flameout.
   * @param {string} [cause='FAULT']
   */
  playGameOverChime(cause = 'FAULT') {
    if (this._muted || !this._isReady()) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;
    const upper = String(cause || '').toUpperCase();

    if (upper.includes('FLAMEOUT')) {
      // Cryo power-down sine drop
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.95);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.18, now + 0.03);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);

      osc.connect(env);
      env.connect(this._masterGain);
      osc.start(now);
      osc.stop(now + 1.05);
      return;
    }

    // Meltdown / critical breach klaxon chord + low boom
    const boom = ctx.createOscillator();
    const boomEnv = ctx.createGain();
    boom.type = 'sawtooth';
    boom.frequency.setValueAtTime(140, now);
    boom.frequency.exponentialRampToValueAtTime(40, now + 0.85);

    const boomFilter = ctx.createBiquadFilter();
    boomFilter.type = 'lowpass';
    boomFilter.frequency.setValueAtTime(520, now);
    boomFilter.frequency.exponentialRampToValueAtTime(140, now + 0.85);

    boomEnv.gain.setValueAtTime(0.0001, now);
    boomEnv.gain.linearRampToValueAtTime(0.19, now + 0.02);
    boomEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);

    boom.connect(boomFilter);
    boomFilter.connect(boomEnv);
    boomEnv.connect(this._masterGain);
    boom.start(now);
    boom.stop(now + 0.95);

    for (let i = 0; i < 2; i += 1) {
      const t0 = now + i * 0.24;
      const alarm = ctx.createOscillator();
      const aEnv = ctx.createGain();
      alarm.type = 'square';
      alarm.frequency.setValueAtTime(520, t0);
      alarm.frequency.exponentialRampToValueAtTime(240, t0 + 0.19);
      aEnv.gain.setValueAtTime(0.0001, t0);
      aEnv.gain.linearRampToValueAtTime(0.07, t0 + 0.015);
      aEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.21);
      alarm.connect(aEnv);
      aEnv.connect(this._masterGain);
      alarm.start(t0);
      alarm.stop(t0 + 0.22);
    }
  }

  /**
   * Update continuous reactor thermal hum, Geiger click rate, and warning ticks.
   * Safe to call every animation frame.
   * @param {object} world
   * @param {number} dt Frame delta time in seconds.
   * @param {boolean} isPlaying True only during active gameplay.
   * @param {object | null} [hoveredParticle=null] Particle trail currently hovered.
   */
  updateContinuous(world, dt, isPlaying, hoveredParticle = null) {
    if (!this._isReady()) return;
    const ctx = this._ctx;
    const now = ctx.currentTime;

    if (!isPlaying || this._muted || !world) {
      if (this._humGain) {
        this._humGain.gain.setTargetAtTime(0, now, 0.08);
      }
      return;
    }

    // 1. Modulate hearth thermal hum
    const hearths = world.hearths || [];
    let avgTempRatio = 0.5;
    let alertHeat = 0;
    if (hearths.length > 0) {
      let sum = 0;
      for (const h of hearths) {
        const tr = h.getTempRatio();
        sum += tr;
        if (tr < 0.2 || tr > 0.82) alertHeat = 1;
      }
      avgTempRatio = sum / hearths.length;
    }

    const isExpansion = world.ambientCycle?.phase === 'EXPANSION';
    const baseFreq = 52 + avgTempRatio * 58;
    const filterCutoff = (isExpansion ? 250 : 170) + avgTempRatio * 340 + alertHeat * 140;
    const humLevel = 0.045 + avgTempRatio * 0.045 + alertHeat * 0.025;

    if (this._humOscMain && this._humOscSub && this._humFilter && this._humGain) {
      this._humOscMain.frequency.setTargetAtTime(baseFreq, now, 0.12);
      this._humOscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.12);
      this._humFilter.frequency.setTargetAtTime(filterCutoff, now, 0.1);
      this._humGain.gain.setTargetAtTime(humLevel, now, 0.08);
    }

    // 2. Pre-flip warning ticks once per second inside the 2s warning window
    const cycle = world.ambientCycle;
    if (cycle && cycle.isWarning) {
      const bucket = Math.ceil(cycle.timeToNextPhase);
      if (bucket !== this._lastWarningBucket && bucket > 0) {
        this._lastWarningBucket = bucket;
        this.playPhaseWarningTick(cycle.phase);
      }
    } else {
      this._lastWarningBucket = -1;
    }

    // 3. Probabilistic Geiger clicks driven by trail blocking density & proximity
    let blockingCount = 0;
    if (Array.isArray(world.particles)) {
      for (const p of world.particles) {
        if (p.isBlocking()) blockingCount += 1;
      }
    }

    const blockedBeams = Array.isArray(world.blockedTransfers) ? world.blockedTransfers.length : 0;
    const hoverBoost = hoveredParticle ? (hoveredParticle.isBlocking() ? 1.0 : 0.35) : 0;

    if (blockingCount > 0 || blockedBeams > 0 || hoverBoost > 0) {
      const rateHz = Math.min(20, 0.4 + blockingCount * 0.08 + blockedBeams * 5.2 + hoverBoost * 8.5);
      this._geigerTimer -= Math.max(0, dt);
      if (this._geigerTimer <= 0) {
        const clickStrength = Math.min(1, 0.32 + blockedBeams * 0.25 + hoverBoost * 0.4);
        this.playGeigerClick(clickStrength);
        // Poisson-like organic variance around 1 / rateHz
        const jitter = 0.35 + Math.random() * 1.3;
        this._geigerTimer = jitter / Math.max(0.2, rateHz);
      }
    }
  }

  /**
   * Release Web Audio graph resources cleanly.
   */
  dispose() {
    const ctx = this._ctx;
    this._ctx = null;
    this._masterGain = null;
    this._compressor = null;
    this._noiseBuffer = null;
    this._humGain = null;
    this._humFilter = null;
    this._humOscMain = null;
    this._humOscSub = null;
    this._humLfo = null;
    this._humLfoGain = null;
    this._unlocked = false;

    if (ctx && typeof ctx.close === 'function') {
      ctx.close().catch(() => {});
    }
  }

  _isReady() {
    return Boolean(this._ctx && this._masterGain && this._ctx.state === 'running');
  }

  _createNoiseBuffer(ctx, durationSec) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _setupThermalHum(ctx, destination) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 240;
    filter.Q.value = 2.0;

    const humGain = ctx.createGain();
    humGain.gain.value = 0;

    const oscMain = ctx.createOscillator();
    oscMain.type = 'sawtooth';
    oscMain.frequency.value = 72;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'triangle';
    oscSub.frequency.value = 36;

    // Gentle cyclotron pulsation LFO
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 2.2;
    lfoGain.gain.value = 22;

    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    oscMain.connect(filter);
    oscSub.connect(filter);
    filter.connect(humGain);
    humGain.connect(destination);

    oscMain.start();
    oscSub.start();
    lfo.start();

    this._humFilter = filter;
    this._humGain = humGain;
    this._humOscMain = oscMain;
    this._humOscSub = oscSub;
    this._humLfo = lfo;
    this._humLfoGain = lfoGain;
  }
}
