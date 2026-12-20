/**
 * G1135 — Isotope Bellows
 * HTML5 Canvas 2D cyclotron renderer (Phase 2 — Containment Ring Geometry).
 *
 * Renders a DPR-scaled concentric cyclotron containment ring with an offscreen
 * cached static structural layer (lanes, bolted casing, radial conduits, polar
 * grid, mounting sockets) plus lightweight per-frame ambient FX and a live
 * polar snap reticle for placement alignment.
 */

import {
  DEG_TO_RAD,
  TWO_PI,
  angularDistance,
  bearingDegToRad,
  computeRingMetrics,
  polarToCartesian,
} from './entities.js';

const STATE_PALETTES = Object.freeze({
  MENU: {
    primary: '57, 208, 255',
    secondary: '122, 168, 200',
    glowAlpha: 0.14,
  },
  PLAYING: {
    primary: '255, 170, 43',
    secondary: '57, 208, 255',
    glowAlpha: 0.16,
  },
  LEVEL_CLEAR: {
    primary: '46, 230, 155',
    secondary: '57, 208, 255',
    glowAlpha: 0.2,
  },
  GAME_OVER: {
    primary: '255, 71, 87',
    secondary: '255, 130, 90',
    glowAlpha: 0.22,
  },
});

const BEARING_LABELS = Object.freeze([
  { deg: 0, text: '000°', major: true },
  { deg: 45, text: '045°', major: false },
  { deg: 90, text: '090°', major: true },
  { deg: 135, text: '135°', major: false },
  { deg: 180, text: '180°', major: true },
  { deg: 225, text: '225°', major: false },
  { deg: 270, text: '270°', major: true },
  { deg: 315, text: '315°', major: false },
]);

const MONO_FONT = '"Cascadia Mono", "Consolas", ui-monospace, monospace';
const MAX_SHOCKWAVES = 16;
const MAX_EMBERS = 120;

export class CyclotronRenderer {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('Could not initialize 2D canvas context.');
    }
    this.ctx = context;
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.ambientAngle = 0;

    this.metrics = computeRingMetrics(this.width, this.height);
    this._staticCanvas = null;
    this._staticCtx = null;
    this._cachedRingRef = null;
    this._staticDirty = true;

    // Phase 10 pooled cosmetic VFX state (purely visual — never alters physics)
    this._shockwaves = [];
    this._embers = [];
    this._shakeKick = 0;
    this._shakeX = 0;
    this._shakeY = 0;
    this._vfxSpawnAccum = 0;
    this._vfxSeq = 1;
  }

  /**
   * Clear transient shockwaves, embers, and camera shake (call on reset or state exit).
   */
  resetVfx() {
    this._shockwaves.length = 0;
    this._embers.length = 0;
    this._shakeKick = 0;
    this._shakeX = 0;
    this._shakeY = 0;
    this._vfxSpawnAccum = 0;
  }

  /**
   * Spawn a crisp expanding pneumatic compression shockwave at a bellows nozzle.
   * @param {object} bellows
   * @param {number} [intensity=0.85]
   */
  spawnCompressionShockwave(bellows, intensity = 0.85) {
    if (!bellows) return;
    const amt = Math.max(0.25, Math.min(1, intensity));
    const pivotNorm = bellows.radiusNorm - bellows.laneWidthNorm * 0.27;
    const nx = Math.cos(bellows.angleRad) * pivotNorm;
    const ny = Math.sin(bellows.angleRad) * pivotNorm;

    this._pushShockwave({
      xNorm: nx,
      yNorm: ny,
      dirRad: bellows.nozzleAngleRad,
      age: 0,
      life: 0.34 + amt * 0.14,
      startR: 4,
      endR: 28 + amt * 26,
      rgb: '112, 224, 255',
      accentRgb: '255, 200, 102',
      kind: 'nozzle',
      intensity: amt,
    });
    this._shakeKick = Math.min(3.5, this._shakeKick + 0.75 * amt);
  }

  /**
   * Spawn a full-chamber radial wave when the ambient phase flips.
   * @param {'EXPANSION' | 'CONTRACTION'} nextPhase
   */
  triggerPhaseFlipPulse(nextPhase) {
    const isExp = nextPhase === 'EXPANSION';
    this._pushShockwave({
      xNorm: 0,
      yNorm: 0,
      dirRad: 0,
      age: 0,
      life: 0.72,
      startR: this.metrics.coreRadiusPx * 0.78,
      endR: this.metrics.outerRadius * 1.06,
      rgb: isExp ? '255, 146, 52' : '74, 192, 255',
      accentRgb: isExp ? '255, 224, 148' : '202, 240, 255',
      kind: 'ring',
      intensity: 0.9,
    });
    this._shakeKick = Math.min(4.2, this._shakeKick + 2.1);
  }

  /**
   * Spawn an ember, frost, or spark burst centered at normalized ring coords.
   * @param {number} xNorm
   * @param {number} yNorm
   * @param {number} count
   * @param {'ember' | 'frost' | 'spark'} [kind='ember']
   * @param {number} [speedPx=65]
   */
  spawnEmberBurst(xNorm, yNorm, count = 6, kind = 'ember', speedPx = 65) {
    const total = Math.max(1, Math.min(20, Math.round(count)));
    for (let i = 0; i < total; i += 1) {
      this._vfxSeq += 1;
      const r1 = this._pseudoRand(this._vfxSeq * 1.37);
      const r2 = this._pseudoRand(this._vfxSeq * 2.91 + 0.4);
      const r3 = this._pseudoRand(this._vfxSeq * 4.13 + 0.7);
      const angle = r1 * TWO_PI;
      const speed = speedPx * (0.35 + r2 * 0.95);
      const life = kind === 'spark' ? 0.22 + r3 * 0.24 : 0.45 + r3 * 0.55;

      this._pushEmber({
        xNorm,
        yNorm,
        vxPx: Math.cos(angle) * speed,
        vyPx: Math.sin(angle) * speed,
        age: 0,
        life,
        size: kind === 'spark' ? 1.4 + r2 * 1.6 : 1.8 + r2 * 2.6,
        kind,
      });
    }
  }

  _pushShockwave(wave) {
    if (this._shockwaves.length >= MAX_SHOCKWAVES) {
      this._shockwaves.shift();
    }
    this._shockwaves.push(wave);
  }

  _pushEmber(ember) {
    if (this._embers.length >= MAX_EMBERS) {
      this._embers.shift();
    }
    this._embers.push(ember);
  }

  _pseudoRand(seed) {
    const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return s - Math.floor(s);
  }

  _updateVfx(world, dt, state, stateElapsed, reducedMotion) {
    // 1. Decay existing shockwaves
    let swWrite = 0;
    for (let i = 0; i < this._shockwaves.length; i += 1) {
      const w = this._shockwaves[i];
      w.age += dt;
      if (w.age < w.life) {
        this._shockwaves[swWrite] = w;
        swWrite += 1;
      }
    }
    this._shockwaves.length = swWrite;

    // 2. Advance ember / frost / spark trajectories
    const outerR = Math.max(1, this.metrics.outerRadius);
    let emWrite = 0;
    for (let i = 0; i < this._embers.length; i += 1) {
      const p = this._embers[i];
      p.age += dt;
      if (p.age >= p.life) continue;

      const drag = Math.exp(-(p.kind === 'spark' ? 3.8 : 1.6) * dt);
      p.vxPx *= drag;
      p.vyPx *= drag;
      // Embers rise gently (thermal buoyancy); frost drifts slowly downward
      if (p.kind === 'ember') p.vyPx -= 34 * dt;
      else if (p.kind === 'frost') p.vyPx += 22 * dt;

      p.xNorm += (p.vxPx * dt) / outerR;
      p.yNorm += (p.vyPx * dt) / outerR;

      this._embers[emWrite] = p;
      emWrite += 1;
    }
    this._embers.length = emWrite;

    // 3. Emit continuous ambient embers/sparks from hot, freezing, or blocked sites
    let maxHotProximity = 0;
    let maxColdProximity = 0;
    if (state === 'PLAYING' && world) {
      const hearths = world.hearths || [];
      for (const h of hearths) {
        const tr = h.getTempRatio();
        if (tr > 0.72) maxHotProximity = Math.max(maxHotProximity, (tr - 0.72) / 0.28);
        if (tr < 0.28) maxColdProximity = Math.max(maxColdProximity, (0.28 - tr) / 0.28);
      }

      this._vfxSpawnAccum += dt;
      if (this._vfxSpawnAccum >= 0.085) {
        this._vfxSpawnAccum = 0;

        for (const h of hearths) {
          const tr = h.getTempRatio();
          const hx = Math.cos(h.angleRad) * h.radiusNorm;
          const hy = Math.sin(h.angleRad) * h.radiusNorm;

          if (tr >= 0.72) {
            const count = tr >= 0.88 ? 2 : 1;
            this.spawnEmberBurst(hx, hy, count, 'ember', 44 + (tr - 0.72) * 140);
          } else if (tr <= 0.26) {
            this.spawnEmberBurst(hx, hy, 1, 'frost', 26 + (0.26 - tr) * 80);
          } else if (h.incomingFlowRate > 0.35 && this._embers.length < MAX_EMBERS - 16) {
            this.spawnEmberBurst(hx, hy, 1, 'spark', 36);
          }
        }

        const blocked = world.blockedTransfers || [];
        for (const bt of blocked) {
          if (bt.flowStrength > 0.15) {
            this.spawnEmberBurst(bt.blockedAtNorm.x, bt.blockedAtNorm.y, 1, 'spark', 72);
          }
        }
      }
    }

    // 4. Compute camera shake (decays cleanly; disabled under reducedMotion)
    this._shakeKick *= Math.exp(-9.5 * dt);
    if (this._shakeKick < 0.04) this._shakeKick = 0;

    if (reducedMotion || state !== 'PLAYING') {
      this._shakeX = 0;
      this._shakeY = 0;
      return;
    }

    const thermalTremor = Math.max(maxHotProximity, maxColdProximity);
    const tremorAmp = thermalTremor * thermalTremor * 4.2;
    const totalAmp = Math.min(5.5, tremorAmp + this._shakeKick);
    if (totalAmp > 0.05) {
      // Multi-frequency deterministic tremor avoids jagged white-noise jitter
      this._shakeX = (Math.sin(stateElapsed * 47.3) * 0.6 + Math.cos(stateElapsed * 83.1) * 0.4) * totalAmp;
      this._shakeY = (Math.cos(stateElapsed * 53.7) * 0.6 + Math.sin(stateElapsed * 91.9) * 0.4) * totalAmp;
    } else {
      this._shakeX = 0;
      this._shakeY = 0;
    }
  }

  /**
   * Current responsive ring pixel metrics.
   */
  getRingMetrics() {
    return this.metrics;
  }

  /**
   * Resize the backing canvas store for crisp DPR rendering.
   * @param {number} width Logical CSS width.
   * @param {number} height Logical CSS height.
   * @param {number} dpr Clamped device pixel ratio.
   */
  resize(width, height, dpr) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.dpr = Math.max(1, dpr);

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const coreNorm = this._cachedRingRef?.coreRadiusNorm;
    this.metrics = computeRingMetrics(this.width, this.height, coreNorm);
    this._staticDirty = true;
  }

  /**
   * Render a single frame of the cyclotron containment chamber.
   * @param {object} frameState
   * @param {string} frameState.state Current FSM state.
   * @param {object} frameState.world World state object including `world.ring`.
   * @param {number} frameState.dt Frame delta time in seconds.
   * @param {number} frameState.stateElapsed Elapsed time in current state.
   * @param {boolean} frameState.reducedMotion Whether reduced motion is active.
   * @param {object | null} [frameState.hoverSnap] Snapped polar cursor state.
   */
  render({ state, world, dt, stateElapsed, reducedMotion, hoverSnap = null }) {
    const ctx = this.ctx;
    const ring = world.ring;
    const { width, height } = this;

    if (ring && ring !== this._cachedRingRef) {
      this._cachedRingRef = ring;
      this.metrics = computeRingMetrics(width, height, ring.coreRadiusNorm);
      this._staticDirty = true;
    }

    const metrics = this.metrics;
    const { cx, cy, outerRadius } = metrics;
    const palette = STATE_PALETTES[state] || STATE_PALETTES.MENU;

    if (!reducedMotion) {
      const speed = state === 'PLAYING' ? 0.14 : state === 'GAME_OVER' ? 0.03 : 0.065;
      this.ambientAngle = (this.ambientAngle + dt * speed) % TWO_PI;
    }

    const pulse = reducedMotion
      ? 0.65
      : 0.5 + 0.5 * Math.sin(stateElapsed * (state === 'GAME_OVER' ? 4.4 : 1.7));

    // Update cosmetic VFX simulation (embers, shockwaves, heat tremor)
    this._updateVfx(world, dt, state, stateElapsed, reducedMotion);

    // 1. Base chamber fill & state/ambient-cycle-tinted illumination
    ctx.fillStyle = '#070a0d';
    ctx.fillRect(0, 0, width, height);

    const cycle = world.ambientCycle;
    let glowRgb = palette.primary;
    let glowAlpha = palette.glowAlpha * (0.65 + pulse * 0.35);
    if (state === 'PLAYING' && cycle) {
      const waveMag = Math.abs(cycle.waveValue);
      if (cycle.isInverted) {
        glowRgb = '162, 108, 255';
        glowAlpha = 0.24 + pulse * 0.09;
      } else if (cycle.inversionWarning) {
        glowRgb = '186, 128, 255';
        glowAlpha = 0.14 + pulse * 0.1;
      } else {
        glowRgb = cycle.phase === 'EXPANSION' ? '255, 138, 42' : '64, 184, 255';
        glowAlpha = 0.08 + waveMag * 0.14 + (cycle.isWarning ? pulse * 0.06 : 0);
      }
    }

    const bgGrad = ctx.createRadialGradient(
      cx,
      cy,
      outerRadius * 0.08,
      cx,
      cy,
      Math.max(width, height) * 0.64,
    );
    bgGrad.addColorStop(0, `rgba(${glowRgb}, ${glowAlpha.toFixed(3)})`);
    bgGrad.addColorStop(0.45, 'rgba(13, 22, 31, 0.54)');
    bgGrad.addColorStop(1, 'rgba(7, 10, 13, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Apply subtle camera shake strictly to the cyclotron rig (never shaking UI rails!)
    ctx.save();
    ctx.translate(this._shakeX, this._shakeY);

    // 2. Cached static cyclotron geometry layer (direct fallback if no DOM)
    if (ring) {
      this._drawStaticGeometry(ctx, metrics, ring);
    }

    // 3. Dynamic alignment overlays, conduit pulse pips, VFX, and center core
    ctx.save();
    ctx.translate(cx, cy);

    if (ring) {
      this._drawConduitPulses(ctx, metrics, ring, palette.secondary, stateElapsed, state, reducedMotion);
    }

    this._drawDynamicCalibrationArcs(ctx, outerRadius, palette.primary, palette.secondary, pulse);

    // Heat distortion shimmer waves during Expansion or near hot hearths
    if (state === 'PLAYING' && !reducedMotion) {
      this._drawThermalWaves(ctx, metrics, world, stateElapsed);
    }

    if (state === 'PLAYING') {
      this._drawStabilizationRing(ctx, metrics, world.stabilization, pulse);
      this._drawActiveCoreReticle(ctx, metrics, palette.primary, world.ambientCycle, world.ambientTemp, pulse);
    } else {
      this._drawStandbyCore(ctx, metrics.coreRadiusPx * 0.66, palette.primary, pulse);
    }

    // Active pressurized airflow streams between aligned bellows and hearths
    if (Array.isArray(world.transfers) && world.transfers.length > 0) {
      this._drawAirflowTransfers(ctx, metrics, world.transfers, stateElapsed, reducedMotion);
    }

    // Decaying radioactive particle trails riding along ring lanes
    if (Array.isArray(world.particles) && world.particles.length > 0) {
      this._drawParticleTrails(ctx, metrics, world.particles, pulse);
    }

    // Blocked airflow beams clipped sharply at obstructing radioactive trails
    if (Array.isArray(world.blockedTransfers) && world.blockedTransfers.length > 0) {
      this._drawBlockedTransfers(ctx, metrics, world.blockedTransfers, stateElapsed, reducedMotion);
    }

    // Orbiting radioactive leak emitters
    if (Array.isArray(world.emitters) && world.emitters.length > 0) {
      this._drawParticleEmitters(ctx, metrics, world.emitters, pulse);
    }

    // Cross-ring thermal bridge coupler pipes linking hearths
    if (Array.isArray(world.couplers) && world.couplers.length > 0) {
      this._drawThermalCouplers(ctx, metrics, world, stateElapsed, reducedMotion);
    }

    // Linked volatile isotope hearths mounted on L0:HEARTH
    if (Array.isArray(world.hearths) && world.hearths.length > 0) {
      this._drawHearths(ctx, metrics, world.hearths, state, pulse, world.ambientTemp, world.ambientCycle);
    }

    // Half-life bellows assemblies mounted on L2:BELLOWS
    if (Array.isArray(world.bellows) && world.bellows.length > 0) {
      this._drawBellowsAssemblies(ctx, metrics, world.bellows, state);
    }

    // Compression shockwaves & ambient phase flip rings
    if (this._shockwaves.length > 0) {
      this._drawShockwaves(ctx, metrics);
    }

    // Ember bursts, cryo frost shards & deflection sparks
    if (this._embers.length > 0) {
      this._drawEmbers(ctx, metrics);
    }

    ctx.restore();
    ctx.restore();

    // Critical perimeter thermal vignette (crimson heat / ice-blue flameout warning)
    if (state === 'PLAYING' && world.hearths?.length > 0) {
      this._drawThermalVignette(ctx, world.hearths, pulse);
    }

    // 4. Wide-viewport diegetic telemetry side rails (never overlaps ring on narrow screens)
    if (state === 'PLAYING' && width >= 1020 && ring) {
      this._drawTelemetryRails(ctx, world, pulse);
    }

    // 4b. Diegetic tutorial coaching cue for Level 1 (when tutorialMode is active)
    if (state === 'PLAYING' && world.level?.tutorialMode) {
      this._drawTutorialCue(ctx, metrics, world, pulse);
    }

    // 5. Interactive polar snap reticle during active play
    if (state === 'PLAYING' && ring && hoverSnap && hoverSnap.inBounds) {
      this._drawPolarSnapReticle(ctx, metrics, ring, hoverSnap, palette.secondary);
    }
  }

  _drawStaticGeometry(targetCtx, metrics, ring) {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      if (!this._staticCanvas) {
        this._staticCanvas = document.createElement('canvas');
        this._staticCtx = this._staticCanvas.getContext('2d');
      }

      if (this._staticDirty && this._staticCtx) {
        this._staticCanvas.width = Math.round(this.width * this.dpr);
        this._staticCanvas.height = Math.round(this.height * this.dpr);
        this._staticCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this._staticCtx.clearRect(0, 0, this.width, this.height);
        this._renderStaticLayer(this._staticCtx, metrics, ring);
        this._staticDirty = false;
      }

      if (this._staticCtx) {
        targetCtx.drawImage(this._staticCanvas, 0, 0, this.width, this.height);
        return;
      }
    }

    this._renderStaticLayer(targetCtx, metrics, ring);
  }

  _renderStaticLayer(ctx, metrics, ring) {
    const { width, height, cx, cy, outerRadius } = metrics;

    // A. Blueprint background grid
    this._drawBackgroundGrid(ctx, width, height, cx, cy);

    ctx.save();
    ctx.translate(cx, cy);

    // B. Faint polar coordinate sector rays & outer reference circle
    this._drawPolarSectorRays(ctx, metrics, ring);

    // C. Heavy outer steel casing ring & flange bolt studs
    this._drawOuterCasing(ctx, metrics);

    // D. Radial conduits (drawn beneath lane floors so bulkhead joints read sharply)
    this._drawConduitShafts(ctx, metrics, ring);

    // E. Concentric containment ring tracks (L0 HEARTH / L1 FLOW / L2 BELLOWS)
    this._drawRingLanes(ctx, metrics, ring);

    // F. Conduit bulkhead collar plates & lane intersection mounting sockets
    this._drawConduitPorts(ctx, metrics, ring);

    // G. Graduated degree ticks around outer perimeter
    this._drawTickRing(ctx, outerRadius);

    // H. Central vacuum core housing & cooling vanes
    this._drawCoreHousing(ctx, metrics);

    // I. Subtle stencil lane tags & outer bearing labels
    this._drawLaneLabels(ctx, metrics, ring);
    this._drawBearingLabels(ctx, metrics.labelRadius);

    ctx.restore();
  }

  _drawBackgroundGrid(ctx, width, height, cx, cy) {
    const step = 48;
    ctx.strokeStyle = 'rgba(39, 55, 71, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();

    for (let x = cx % step; x < width; x += step) {
      const px = Math.floor(x) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
    }
    for (let y = cy % step; y < height; y += step) {
      const py = Math.floor(y) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(width, py);
    }
    ctx.stroke();
  }

  _drawPolarSectorRays(ctx, metrics, ring) {
    const rInner = metrics.coreRadiusPx * 0.92;
    const rOuter = metrics.outerRadius * 1.075;
    const sectorStep = 360 / ring.sectorCount;

    // Minor snap rays (e.g. 15° increments)
    ctx.strokeStyle = 'rgba(60, 86, 110, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let deg = 0; deg < 360; deg += ring.snapStepDeg) {
      if (deg % sectorStep === 0) continue;
      const angle = bearingDegToRad(deg);
      ctx.moveTo(Math.cos(angle) * rInner, Math.sin(angle) * rInner);
      ctx.lineTo(Math.cos(angle) * rOuter, Math.sin(angle) * rOuter);
    }
    ctx.stroke();

    // Major sector rays (every 30°)
    ctx.strokeStyle = 'rgba(72, 102, 128, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < ring.sectorCount; i += 1) {
      const angle = bearingDegToRad(i * sectorStep);
      ctx.moveTo(Math.cos(angle) * rInner, Math.sin(angle) * rInner);
      ctx.lineTo(Math.cos(angle) * rOuter, Math.sin(angle) * rOuter);
    }
    ctx.stroke();

    // Outer polar boundary hairline
    ctx.beginPath();
    ctx.arc(0, 0, metrics.outerRadius * 1.075, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(60, 86, 110, 0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  _drawOuterCasing(ctx, metrics) {
    const { outerRadius, casingRadius } = metrics;
    const bandWidth = Math.max(4, casingRadius - outerRadius);
    const midR = (outerRadius + casingRadius) * 0.5;

    // Structural steel collar ring
    ctx.beginPath();
    ctx.arc(0, 0, midR, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(18, 27, 36, 0.94)';
    ctx.lineWidth = bandWidth;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, casingRadius, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(60, 86, 110, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, outerRadius, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(92, 126, 156, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Perimeter flange bolts every 15°
    const boltRadius = Math.max(1.3, bandWidth * 0.16);
    for (let deg = 0; deg < 360; deg += 15) {
      const a = bearingDegToRad(deg);
      const bx = Math.cos(a) * midR;
      const by = Math.sin(a) * midR;

      ctx.beginPath();
      ctx.arc(bx, by, boltRadius, 0, TWO_PI);
      ctx.fillStyle = deg % 45 === 0 ? 'rgba(142, 174, 200, 0.6)' : 'rgba(72, 98, 122, 0.52)';
      ctx.fill();
    }
  }

  _drawConduitShafts(ctx, metrics, ring) {
    const { outerRadius, coreRadiusPx } = metrics;

    for (const conduit of ring.conduits) {
      const startLane = ring.lanes[conduit.startLane];
      const endLane = ring.lanes[conduit.endLane];
      const rStart = conduit.connectsCore ? coreRadiusPx * 0.96 : startLane.innerNorm * outerRadius;
      const rEnd = endLane.outerNorm * outerRadius;
      const isPrimary = conduit.kind === 'primary';
      const pipeWidth = Math.max(isPrimary ? 10 : 6, outerRadius * (isPrimary ? 0.068 : 0.038));

      ctx.save();
      ctx.rotate(conduit.angleRad);

      // Outer steel housing walls
      ctx.fillStyle = '#0f1821';
      ctx.fillRect(rStart, -pipeWidth * 0.5, rEnd - rStart, pipeWidth);

      ctx.strokeStyle = isPrimary ? 'rgba(94, 134, 166, 0.7)' : 'rgba(68, 98, 124, 0.55)';
      ctx.lineWidth = isPrimary ? 1.5 : 1.1;
      ctx.strokeRect(rStart, -pipeWidth * 0.5, rEnd - rStart, pipeWidth);

      // Recessed inner flow bore
      const boreWidth = pipeWidth * (isPrimary ? 0.48 : 0.42);
      ctx.fillStyle = 'rgba(6, 11, 16, 0.92)';
      ctx.fillRect(rStart, -boreWidth * 0.5, rEnd - rStart, boreWidth);

      // Faint pressurized channel centerline
      ctx.strokeStyle = isPrimary ? 'rgba(57, 208, 255, 0.28)' : 'rgba(90, 140, 170, 0.2)';
      ctx.lineWidth = isPrimary ? 1.4 : 1;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(rStart, 0);
      ctx.lineTo(rEnd, 0);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.restore();
    }
  }

  _drawRingLanes(ctx, metrics, ring) {
    const { outerRadius } = metrics;

    for (const lane of ring.lanes) {
      const rMid = lane.radiusNorm * outerRadius;
      const rIn = lane.innerNorm * outerRadius;
      const rOut = lane.outerNorm * outerRadius;
      const widthPx = lane.widthNorm * outerRadius;

      // Recessed trough metallic gradient
      const troughGrad = ctx.createRadialGradient(0, 0, rIn, 0, 0, rOut);
      troughGrad.addColorStop(0, 'rgba(6, 10, 15, 0.94)');
      troughGrad.addColorStop(0.18, 'rgba(14, 22, 31, 0.88)');
      troughGrad.addColorStop(0.5, 'rgba(20, 31, 42, 0.86)');
      troughGrad.addColorStop(0.82, 'rgba(14, 22, 31, 0.88)');
      troughGrad.addColorStop(1, 'rgba(6, 10, 15, 0.94)');

      ctx.beginPath();
      ctx.arc(0, 0, rMid, 0, TWO_PI);
      ctx.strokeStyle = troughGrad;
      ctx.lineWidth = widthPx;
      ctx.stroke();

      // Subtle lane centerline guide track
      ctx.beginPath();
      ctx.arc(0, 0, rMid, 0, TWO_PI);
      ctx.strokeStyle = `rgba(${lane.accentRgb}, 0.22)`;
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 8]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Inner retaining wall & accent lip
      ctx.beginPath();
      ctx.arc(0, 0, rIn, 0, TWO_PI);
      ctx.strokeStyle = 'rgba(72, 98, 122, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, rIn + 2.5, 0, TWO_PI);
      ctx.strokeStyle = `rgba(${lane.accentRgb}, 0.28)`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Outer retaining wall & accent lip
      ctx.beginPath();
      ctx.arc(0, 0, rOut, 0, TWO_PI);
      ctx.strokeStyle = 'rgba(72, 98, 122, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, rOut - 2.5, 0, TWO_PI);
      ctx.strokeStyle = `rgba(${lane.accentRgb}, 0.28)`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  _drawConduitPorts(ctx, metrics, ring) {
    const { outerRadius } = metrics;

    for (const conduit of ring.conduits) {
      const isPrimary = conduit.kind === 'primary';
      const flangeHalf = Math.max(isPrimary ? 6 : 4, outerRadius * (isPrimary ? 0.044 : 0.028));
      const flangeThickness = Math.max(3, outerRadius * 0.015);

      ctx.save();
      ctx.rotate(conduit.angleRad);

      for (let i = conduit.startLane; i <= conduit.endLane; i += 1) {
        const lane = ring.lanes[i];
        const rMid = lane.radiusNorm * outerRadius;
        const rIn = lane.innerNorm * outerRadius;
        const rOut = lane.outerNorm * outerRadius;

        // Collar flanges at lane inner/outer walls where radial conduit meets bulkhead
        ctx.fillStyle = '#1b2734';
        ctx.strokeStyle = 'rgba(130, 168, 198, 0.62)';
        ctx.lineWidth = 1;

        ctx.fillRect(rIn - flangeThickness * 0.5, -flangeHalf, flangeThickness, flangeHalf * 2);
        ctx.strokeRect(rIn - flangeThickness * 0.5, -flangeHalf, flangeThickness, flangeHalf * 2);

        if (i < conduit.endLane) {
          ctx.fillRect(rOut - flangeThickness * 0.5, -flangeHalf, flangeThickness, flangeHalf * 2);
          ctx.strokeRect(rOut - flangeThickness * 0.5, -flangeHalf, flangeThickness, flangeHalf * 2);
        }

        // Recessed mounting socket seated directly on lane centerline
        const socketR = Math.max(3.5, Math.min(lane.widthNorm * outerRadius * 0.26, outerRadius * 0.036));
        ctx.beginPath();
        ctx.arc(rMid, 0, socketR, 0, TWO_PI);
        ctx.fillStyle = 'rgba(8, 13, 19, 0.96)';
        ctx.fill();
        ctx.strokeStyle = `rgba(${lane.accentRgb}, ${isPrimary ? 0.7 : 0.44})`;
        ctx.lineWidth = isPrimary ? 1.5 : 1.1;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(rMid, 0, socketR * 0.38, 0, TWO_PI);
        ctx.fillStyle = `rgba(${lane.accentRgb}, ${isPrimary ? 0.58 : 0.34})`;
        ctx.fill();
      }

      ctx.restore();
    }
  }

  _drawTickRing(ctx, outerRadius) {
    const tickCount = 72;
    for (let i = 0; i < tickCount; i += 1) {
      const deg = i * 5;
      const angle = bearingDegToRad(deg);
      const isMajor = deg % 30 === 0;
      const isMid = deg % 15 === 0;
      const rIn = outerRadius * (isMajor ? 0.985 : isMid ? 1.005 : 1.015);
      const rOut = outerRadius * (isMajor ? 1.045 : isMid ? 1.035 : 1.028);

      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * rIn, Math.sin(angle) * rIn);
      ctx.lineTo(Math.cos(angle) * rOut, Math.sin(angle) * rOut);
      ctx.strokeStyle = isMajor ? 'rgba(57, 208, 255, 0.52)' : 'rgba(110, 138, 162, 0.34)';
      ctx.lineWidth = isMajor ? 1.4 : 1;
      ctx.stroke();
    }
  }

  _drawCoreHousing(ctx, metrics) {
    const coreR = metrics.coreRadiusPx;

    // Dark recessed reactor well
    const wellGrad = ctx.createRadialGradient(0, 0, coreR * 0.15, 0, 0, coreR);
    wellGrad.addColorStop(0, '#0a121a');
    wellGrad.addColorStop(0.75, '#0c141d');
    wellGrad.addColorStop(1, '#162330');
    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, TWO_PI);
    ctx.fillStyle = wellGrad;
    ctx.fill();

    // Radial cooling vane ticks around core bezel
    const vaneCount = 24;
    ctx.strokeStyle = 'rgba(90, 122, 150, 0.34)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < vaneCount; i += 1) {
      const a = (i / vaneCount) * TWO_PI;
      ctx.moveTo(Math.cos(a) * coreR * 0.84, Math.sin(a) * coreR * 0.84);
      ctx.lineTo(Math.cos(a) * coreR * 0.98, Math.sin(a) * coreR * 0.98);
    }
    ctx.stroke();

    // Core containment rim
    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(96, 136, 168, 0.6)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  _drawLaneLabels(ctx, metrics, ring) {
    const fontSize = Math.max(8, Math.min(10, Math.round(metrics.outerRadius * 0.036)));
    ctx.font = `700 ${fontSize}px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Positioned in the lower-left inter-conduit gap (202.5° bearing) for clarity
    const labelAngle = bearingDegToRad(202.5);
    for (const lane of ring.lanes) {
      const pt = polarToCartesian(metrics, lane.radiusNorm, labelAngle);
      ctx.save();
      ctx.translate(pt.x - metrics.cx, pt.y - metrics.cy);
      const text = `${lane.code}:${lane.label}`;
      const padX = 4;
      const boxW = ctx.measureText(text).width + padX * 2;
      const boxH = fontSize + 5;

      ctx.fillStyle = 'rgba(7, 11, 16, 0.84)';
      ctx.fillRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH);
      ctx.fillStyle = `rgba(${lane.accentRgb}, 0.72)`;
      ctx.fillText(text, 0, 0.5);
      ctx.restore();
    }
  }

  _drawBearingLabels(ctx, labelRadius) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const label of BEARING_LABELS) {
      const angle = bearingDegToRad(label.deg);
      const x = Math.cos(angle) * labelRadius;
      const y = Math.sin(angle) * labelRadius;
      ctx.font = label.major ? `700 10px ${MONO_FONT}` : `500 9px ${MONO_FONT}`;
      ctx.fillStyle = label.major ? 'rgba(176, 204, 224, 0.76)' : 'rgba(116, 140, 162, 0.5)';
      ctx.fillText(label.text, x, y);
    }
  }

  _drawConduitPulses(ctx, metrics, ring, secondaryRgb, stateElapsed, state, reducedMotion) {
    if (reducedMotion || state === 'GAME_OVER') return;

    const { outerRadius, coreRadiusPx } = metrics;
    const speed = state === 'PLAYING' ? 0.42 : 0.2;
    const phase = (stateElapsed * speed) % 1;

    ctx.fillStyle = `rgba(${secondaryRgb}, ${state === 'PLAYING' ? 0.65 : 0.35})`;
    for (const conduit of ring.conduits) {
      if (conduit.kind !== 'primary') continue;
      const startR = conduit.connectsCore
        ? coreRadiusPx
        : ring.lanes[conduit.startLane].innerNorm * outerRadius;
      const endR = ring.lanes[conduit.endLane].outerNorm * outerRadius;
      // Inward pulse indicating pressurized air heading toward inner hearths
      const r = endR - (endR - startR) * phase;
      const px = Math.cos(conduit.angleRad) * r;
      const py = Math.sin(conduit.angleRad) * r;

      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, TWO_PI);
      ctx.fill();
    }
  }

  _drawDynamicCalibrationArcs(ctx, outerRadius, primaryRgb, secondaryRgb, pulse) {
    // Slow arc sweep nestled inside the outer bulkhead gap (between L1 and L2)
    ctx.save();
    ctx.rotate(this.ambientAngle);
    ctx.strokeStyle = `rgba(${primaryRgb}, ${(0.28 + pulse * 0.2).toFixed(3)})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i += 1) {
      const start = i * (Math.PI / 2) + 0.2;
      ctx.beginPath();
      ctx.arc(0, 0, outerRadius * 0.795, start, start + 0.36);
      ctx.stroke();
    }
    ctx.restore();

    // Inner calibration dash between core and L0 hearth lane
    ctx.save();
    ctx.rotate(-this.ambientAngle * 1.4);
    ctx.strokeStyle = `rgba(${secondaryRgb}, 0.28)`;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([6, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius * 0.305, 0, TWO_PI);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  _drawStandbyCore(ctx, radius, primaryRgb, pulse) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TWO_PI);
    ctx.fillStyle = `rgba(${primaryRgb}, ${(0.07 + pulse * 0.06).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${primaryRgb}, 0.5)`;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  _drawStabilizationRing(ctx, metrics, stab, pulse) {
    if (!stab) return;
    const ringR = metrics.outerRadius * 0.298;
    const startA = -Math.PI * 0.5;
    const accentRgb = stab.allSafe
      ? '46, 230, 155'
      : stab.isDraining
        ? '255, 170, 43'
        : '90, 130, 160';

    // Recessed segmented track ring
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(20, 32, 44, 0.9)';
    ctx.lineWidth = 6.5;
    ctx.stroke();

    // 20 tick notches (5% increments)
    for (let i = 0; i < 20; i += 1) {
      const a = startA + (i / 20) * TWO_PI;
      const major = i % 5 === 0;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (ringR - (major ? 4.2 : 2.6)), Math.sin(a) * (ringR - (major ? 4.2 : 2.6)));
      ctx.lineTo(Math.cos(a) * (ringR + (major ? 4.2 : 2.6)), Math.sin(a) * (ringR + (major ? 4.2 : 2.6)));
      ctx.strokeStyle = major ? 'rgba(130, 170, 198, 0.5)' : 'rgba(72, 100, 124, 0.28)';
      ctx.lineWidth = major ? 1.2 : 0.8;
      ctx.stroke();
    }

    // Active stabilization fill arc
    if (stab.ratio > 0.002) {
      ctx.save();
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.arc(0, 0, ringR, startA, startA + TWO_PI * stab.ratio);
      ctx.strokeStyle = `rgba(${accentRgb}, ${(stab.allSafe ? 0.88 : 0.65 + pulse * 0.2).toFixed(3)})`;
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.restore();
    }

    // Subtle outer emerald shimmer when all hearths hold lock
    if (stab.allSafe) {
      ctx.beginPath();
      ctx.arc(0, 0, ringR + 5.5, 0, TWO_PI);
      ctx.strokeStyle = `rgba(46, 230, 155, ${(0.22 + pulse * 0.34).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  _drawActiveCoreReticle(ctx, metrics, fallbackRgb, cycle, ambientTemp, pulse) {
    const coreR = metrics.coreRadiusPx * 0.78;
    const isExpansion = !cycle || cycle.phase === 'EXPANSION';
    const isInv = Boolean(cycle?.isInverted);
    const isInvWarn = Boolean(cycle?.inversionWarning);
    const phaseRgb = cycle
      ? (isInv ? '176, 122, 255' : isInvWarn ? '210, 148, 255' : isExpansion ? '255, 146, 52' : '74, 192, 255')
      : fallbackRgb;
    const warnAlpha = cycle?.isWarning ? 0.12 + pulse * 0.16 : 0;

    // Subtle warning rim around reactor well before phase flip
    if (cycle?.isWarning) {
      ctx.beginPath();
      ctx.arc(0, 0, coreR + 6, 0, TWO_PI);
      ctx.strokeStyle = `rgba(${phaseRgb}, ${(0.25 + pulse * 0.55).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, TWO_PI);
    ctx.fillStyle = `rgba(${phaseRgb}, ${(0.08 + pulse * 0.05 + warnAlpha).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = 'rgba(54, 78, 100, 0.7)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Phase progress arc tracing elapsed half-cycle around the reactor core
    if (cycle) {
      const startA = -Math.PI * 0.5;
      ctx.beginPath();
      ctx.arc(0, 0, coreR, startA, startA + TWO_PI * cycle.phaseProgressLocal);
      ctx.strokeStyle = `rgba(${phaseRgb}, 0.92)`;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Phase name
    const phaseLabel = cycle
      ? (isInv ? 'INVERSION' : isInvWarn ? 'INV WARN' : isExpansion ? 'EXPANSION' : 'CONTRACTION')
      : 'RING ACTIVE';
    const smallSize = Math.max(7, Math.min(8.5, Math.round(coreR * 0.19)));
    ctx.font = `700 ${smallSize}px ${MONO_FONT}`;
    ctx.fillStyle = `rgba(${phaseRgb}, 0.98)`;
    ctx.fillText(phaseLabel, 0, -coreR * 0.42);

    // Live ambient temperature readout
    const tempSize = Math.max(8, Math.min(11, Math.round(coreR * 0.23)));
    ctx.font = `700 ${tempSize}px ${MONO_FONT}`;
    ctx.fillStyle = 'rgba(234, 242, 248, 0.95)';
    ctx.fillText(`${Math.round(ambientTemp ?? 0)}°K`, 0, -coreR * 0.14);

    // Miniature oscilloscope wave curve (sine or square)
    if (cycle) {
      const oscW = coreR * 1.12;
      const oscH = coreR * 0.26;
      const oscY = coreR * 0.18;
      const leftX = -oscW * 0.5;

      // Zero axis line
      ctx.beginPath();
      ctx.moveTo(leftX, oscY);
      ctx.lineTo(leftX + oscW, oscY);
      ctx.strokeStyle = 'rgba(130, 162, 188, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Waveform path
      ctx.beginPath();
      const samples = 28;
      for (let i = 0; i <= samples; i += 1) {
        const u = i / samples;
        const val = cycle.waveform === 'square' ? (u < 0.5 ? 1 : -1) : Math.sin(u * TWO_PI);
        const px = leftX + u * oscW;
        const py = oscY - val * (oscH * 0.5);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = `rgba(${phaseRgb}, 0.72)`;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Live phase cursor dot
      const dotX = leftX + cycle.phaseProgress * oscW;
      const dotY = oscY - cycle.waveValue * (oscH * 0.5);
      ctx.beginPath();
      ctx.arc(dotX, dotY, 2.4, 0, TWO_PI);
      ctx.fillStyle = '#f6fbff';
      ctx.fill();

      // Countdown to next phase flip
      ctx.font = `600 ${Math.max(6.5, smallSize - 0.5)}px ${MONO_FONT}`;
      ctx.fillStyle = cycle.isWarning ? `rgba(${phaseRgb}, 0.98)` : 'rgba(154, 182, 204, 0.78)';
      ctx.fillText(`FLIP ${cycle.timeToNextPhase.toFixed(1)}S`, 0, coreR * 0.5);
    }
  }

  _drawPolarSnapReticle(ctx, metrics, ring, snap, secondaryRgb) {
    const { cx, cy, outerRadius, coreRadiusPx } = metrics;
    const lane = ring.lanes[snap.laneIndex];
    const colorRgb = snap.onConduit ? '255, 170, 43' : secondaryRgb;
    const halfStepRad = (ring.snapStepDeg * 0.5) * DEG_TO_RAD;
    const rMid = lane.radiusNorm * outerRadius;

    // Subtle radial bearing ray from core to snapped point
    const innerPt = polarToCartesian(metrics, coreRadiusPx / outerRadius, snap.angleRad);
    ctx.beginPath();
    ctx.moveTo(innerPt.x, innerPt.y);
    ctx.lineTo(snap.x, snap.y);
    ctx.strokeStyle = `rgba(${colorRgb}, 0.24)`;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Active snapped lane arc highlight
    ctx.beginPath();
    ctx.arc(cx, cy, rMid, snap.angleRad - halfStepRad, snap.angleRad + halfStepRad);
    ctx.strokeStyle = `rgba(${colorRgb}, 0.62)`;
    ctx.lineWidth = Math.max(2, lane.widthNorm * outerRadius * 0.14);
    ctx.stroke();

    // Target reticle ring & cross ticks
    const targetR = Math.max(9, Math.min(15, lane.widthNorm * outerRadius * 0.42));
    ctx.save();
    ctx.translate(snap.x, snap.y);

    ctx.beginPath();
    ctx.arc(0, 0, targetR, 0, TWO_PI);
    ctx.strokeStyle = `rgba(${colorRgb}, 0.92)`;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, TWO_PI);
    ctx.fillStyle = `rgba(${colorRgb}, 1)`;
    ctx.fill();

    // Corner crosshair ticks
    const tIn = targetR + 2;
    const tOut = targetR + 6;
    ctx.beginPath();
    for (let i = 0; i < 4; i += 1) {
      const a = i * (Math.PI / 2);
      ctx.moveTo(Math.cos(a) * tIn, Math.sin(a) * tIn);
      ctx.lineTo(Math.cos(a) * tOut, Math.sin(a) * tOut);
    }
    ctx.strokeStyle = `rgba(${colorRgb}, 0.85)`;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.restore();

    // Diegetic coordinate pill clamped inside canvas edges
    const degStr = String(Math.round(snap.bearingDeg)).padStart(3, '0');
    const tag = `${snap.laneCode} · ${degStr}°${snap.onConduit ? ' · PORT' : ''}`;
    ctx.font = `700 10px ${MONO_FONT}`;
    const textW = ctx.measureText(tag).width;
    const pillW = textW + 12;
    const pillH = 18;
    const offsetX = snap.x >= cx ? targetR + 10 : -(targetR + 10 + pillW);
    const pillX = Math.max(6, Math.min(this.width - pillW - 6, snap.x + offsetX));
    const pillY = Math.max(6, Math.min(this.height - pillH - 6, snap.y - pillH * 0.5));

    ctx.fillStyle = 'rgba(7, 11, 16, 0.9)';
    ctx.fillRect(pillX, pillY, pillW, pillH);
    ctx.strokeStyle = `rgba(${colorRgb}, 0.65)`;
    ctx.lineWidth = 1;
    ctx.strokeRect(pillX, pillY, pillW, pillH);

    ctx.fillStyle = `rgba(${colorRgb}, 0.98)`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, pillX + 6, pillY + pillH * 0.5 + 0.5);
  }

  _drawBellowsAssemblies(ctx, metrics, bellowsList, state) {
    const { outerRadius } = metrics;
    const isPlaying = state === 'PLAYING';

    for (const bellows of bellowsList) {
      const pressureRatio = bellows.getPressureRatio();
      const volumeRatio = bellows.getVolumeRatio();
      const compressing = bellows.isCompressing();
      const aiming = bellows.isAiming();
      const highlighted = isPlaying && (bellows.isHovered || aiming || bellows.isSelected);

      // 1. Curved outer casing pressure & bladder-volume gauges (with 50% half-life tick)
      this._drawBellowsOuterGauges(ctx, outerRadius, bellows, pressureRatio, volumeRatio, highlighted);

      // 2. Bellows mechanical body centered on L2:BELLOWS, oriented inward (+X -> core)
      const rMid = bellows.radiusNorm * outerRadius;
      const laneW = bellows.laneWidthNorm * outerRadius;
      const bx = Math.cos(bellows.angleRad) * rMid;
      const by = Math.sin(bellows.angleRad) * rMid;
      const halfSpan = Math.max(13, outerRadius * 0.082);
      const frontX = laneW * 0.25;
      const fullDepth = laneW * 0.78;
      const depth = fullDepth * (1 - bellows.compression * 0.54);
      const capX = frontX - depth;

      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(bellows.inwardAngleRad);

      // Selection / hover containment brackets
      if (highlighted) {
        const bracketColor = aiming
          ? 'rgba(255, 170, 43, 0.95)'
          : bellows.isHovered
            ? 'rgba(57, 208, 255, 0.85)'
            : 'rgba(255, 170, 43, 0.52)';
        const pad = 4;
        const left = frontX - fullDepth - pad;
        const right = frontX + laneW * 0.3 + pad;
        const top = -halfSpan - pad;
        const bot = halfSpan + pad;
        const corner = 6;

        ctx.strokeStyle = bracketColor;
        ctx.lineWidth = bellows.isHovered || aiming ? 1.8 : 1.2;
        ctx.beginPath();
        // Top-left
        ctx.moveTo(left, top + corner);
        ctx.lineTo(left, top);
        ctx.lineTo(left + corner, top);
        // Bottom-left
        ctx.moveTo(left, bot - corner);
        ctx.lineTo(left, bot);
        ctx.lineTo(left + corner, bot);
        // Top-right
        ctx.moveTo(right - corner, top);
        ctx.lineTo(right, top);
        ctx.lineTo(right, top + corner);
        // Bottom-right
        ctx.moveTo(right - corner, bot);
        ctx.lineTo(right, bot);
        ctx.lineTo(right, bot - corner);
        ctx.stroke();
      }

      // Stationary inward valve bulkhead collar
      ctx.fillStyle = '#182430';
      ctx.strokeStyle = 'rgba(130, 168, 198, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.fillRect(frontX, -halfSpan * 0.86, 5, halfSpan * 1.72);
      ctx.strokeRect(frontX, -halfSpan * 0.86, 5, halfSpan * 1.72);

      // Accordion pleated air bladder (interior tint shows stored volume ratio)
      const pleats = 4;
      const segW = depth / pleats;
      const innerHalf = halfSpan * 0.72;
      const outerHalf = halfSpan * 0.94;

      ctx.beginPath();
      ctx.moveTo(frontX, -innerHalf);
      for (let i = 0; i < pleats; i += 1) {
        const xMid = frontX - (i + 0.5) * segW;
        const xEnd = frontX - (i + 1) * segW;
        ctx.lineTo(xMid, -outerHalf);
        ctx.lineTo(xEnd, -innerHalf);
      }
      ctx.lineTo(capX, innerHalf);
      for (let i = pleats - 1; i >= 0; i -= 1) {
        const xMid = frontX - (i + 0.5) * segW;
        const xStart = frontX - i * segW;
        ctx.lineTo(xMid, outerHalf);
        ctx.lineTo(xStart, innerHalf);
      }
      ctx.closePath();

      const fillAlpha = 0.14 + volumeRatio * 0.34;
      ctx.fillStyle = compressing
        ? `rgba(255, 170, 43, ${(0.22 + bellows.strokePulse * 0.35).toFixed(3)})`
        : `rgba(57, 208, 255, ${fillAlpha.toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = compressing
        ? 'rgba(255, 196, 96, 0.9)'
        : 'rgba(128, 172, 204, 0.72)';
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Internal pleat ribs
      ctx.strokeStyle = 'rgba(20, 34, 46, 0.75)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < pleats; i += 1) {
        const xRib = frontX - i * segW;
        ctx.moveTo(xRib, -innerHalf + 1);
        ctx.lineTo(xRib, innerHalf - 1);
      }
      ctx.stroke();

      // Movable outer compression striker cap
      const capW = Math.max(6, laneW * 0.16);
      ctx.fillStyle = compressing ? '#3a2710' : '#1b2936';
      ctx.strokeStyle = compressing
        ? 'rgba(255, 170, 43, 0.98)'
        : pressureRatio > 0.75
          ? 'rgba(255, 108, 72, 0.9)'
          : 'rgba(154, 194, 224, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(capX - capW, -halfSpan * 0.95, capW, halfSpan * 1.9);
      ctx.strokeRect(capX - capW, -halfSpan * 0.95, capW, halfSpan * 1.9);

      // Upright key index badge painted on striker cap
      if (bellows.keyIndex !== null) {
        ctx.save();
        ctx.translate(capX - capW * 0.5, 0);
        ctx.rotate(-bellows.inwardAngleRad);
        const badgeR = Math.max(7, capW * 0.72);
        ctx.beginPath();
        ctx.arc(0, 0, badgeR, 0, TWO_PI);
        ctx.fillStyle = compressing ? '#ffaa2b' : '#0b1219';
        ctx.fill();
        ctx.strokeStyle = compressing
          ? '#fff2cf'
          : highlighted
            ? '#39d0ff'
            : 'rgba(142, 174, 200, 0.72)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.font = `700 ${Math.max(8, Math.round(badgeR * 1.15))}px ${MONO_FONT}`;
        ctx.fillStyle = compressing ? '#0b0e12' : '#e6eff6';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(bellows.keyIndex), 0, 0.5);
        ctx.restore();
      }

      // Gimbaled alignment nozzle (rotates around pivot on inward bulkhead)
      const nozzlePivotX = frontX + 4;
      const nozzleLen = Math.max(12, laneW * 0.44);
      const offsetRad = bellows.nozzleOffsetDeg * DEG_TO_RAD;

      // Subtle protractor arc shown while dragging or keyboard-rotating nozzle angle
      if (aiming) {
        const maxRad = bellows.maxNozzleOffsetDeg * DEG_TO_RAD;
        const arcR = nozzleLen + 14;
        ctx.beginPath();
        ctx.arc(nozzlePivotX, 0, arcR, -maxRad, maxRad);
        ctx.strokeStyle = 'rgba(255, 170, 43, 0.48)';
        ctx.lineWidth = 1.25;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.save();
      ctx.translate(nozzlePivotX, 0);
      ctx.rotate(offsetRad);

      // Alignment laser sight line across L1/L0 (intensity follows pressure & focus)
      const guideLen = outerRadius * (aiming ? 0.5 : 0.34);
      const guideAlpha = aiming
        ? 0.8
        : highlighted
          ? 0.38
          : 0.14 + pressureRatio * 0.28;
      ctx.beginPath();
      ctx.moveTo(nozzleLen, 0);
      ctx.lineTo(guideLen, 0);
      ctx.strokeStyle = aiming
        ? `rgba(255, 170, 43, ${guideAlpha.toFixed(3)})`
        : `rgba(57, 208, 255, ${guideAlpha.toFixed(3)})`;
      ctx.lineWidth = aiming ? 1.6 : 1;
      ctx.setLineDash([4, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Nozzle exhaust glow flare (purely nozzle feedback; airflow trails come in Phase 4)
      const flareStrength = Math.max(bellows.strokePulse, pressureRatio * 0.65);
      if (flareStrength > 0.04) {
        const flareR = 4 + flareStrength * 9;
        const grad = ctx.createRadialGradient(nozzleLen + 2, 0, 1, nozzleLen + 2, 0, flareR);
        grad.addColorStop(0, `rgba(255, 224, 150, ${(flareStrength * 0.85).toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(57, 208, 255, ${(flareStrength * 0.45).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(57, 208, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(nozzleLen + 2, 0, flareR, 0, TWO_PI);
        ctx.fill();
      }

      // Tapered steel nozzle barrel
      ctx.beginPath();
      ctx.moveTo(0, -halfSpan * 0.34);
      ctx.lineTo(nozzleLen, -halfSpan * 0.18);
      ctx.lineTo(nozzleLen, halfSpan * 0.18);
      ctx.lineTo(0, halfSpan * 0.34);
      ctx.closePath();
      ctx.fillStyle = '#20303f';
      ctx.fill();
      ctx.strokeStyle = pressureRatio > 0.15 ? 'rgba(255, 194, 96, 0.85)' : 'rgba(130, 168, 198, 0.8)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Pivot bolt
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, TWO_PI);
      ctx.fillStyle = '#39d0ff';
      ctx.fill();

      ctx.restore();
      ctx.restore();

      // Upright nozzle angle badge while actively adjusting gimbal (drag or Q/E, A/D)
      if (aiming) {
        const sign = bellows.nozzleOffsetDeg >= 0.5 ? '+' : '';
        const degText = `${sign}${Math.round(bellows.nozzleOffsetDeg)}°`;
        const tagPt = polarToCartesian(metrics, bellows.radiusNorm - 0.16, bellows.angleRad);
        const tx = tagPt.x - metrics.cx;
        const ty = tagPt.y - metrics.cy;

        ctx.font = `700 10px ${MONO_FONT}`;
        const tw = ctx.measureText(degText).width + 10;
        ctx.fillStyle = 'rgba(7, 11, 16, 0.92)';
        ctx.fillRect(tx - tw * 0.5, ty - 9, tw, 18);
        ctx.strokeStyle = 'rgba(255, 170, 43, 0.8)';
        ctx.lineWidth = 1;
        ctx.strokeRect(tx - tw * 0.5, ty - 9, tw, 18);
        ctx.fillStyle = '#ffcb70';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(degText, tx, ty + 0.5);
      }
    }
  }

  _drawBellowsOuterGauges(ctx, outerRadius, bellows, pressureRatio, volumeRatio, highlighted) {
    const halfSpanRad = 14 * DEG_TO_RAD;
    const startRad = bellows.angleRad - halfSpanRad;
    const endRad = bellows.angleRad + halfSpanRad;
    const spanRad = halfSpanRad * 2;

    // 1. Half-life pressure gauge arc (with 50% t½ reference tick)
    const pRadius = outerRadius * 1.095;
    ctx.beginPath();
    ctx.arc(0, 0, pRadius, startRad, endRad);
    ctx.strokeStyle = 'rgba(24, 36, 48, 0.95)';
    ctx.lineWidth = 5;
    ctx.stroke();

    if (pressureRatio > 0.005) {
      const pColor = pressureRatio > 0.82
        ? 'rgba(255, 71, 87, 0.95)'
        : pressureRatio > 0.45
          ? 'rgba(255, 170, 43, 0.95)'
          : 'rgba(255, 198, 102, 0.78)';
      ctx.beginPath();
      ctx.arc(0, 0, pRadius, startRad, startRad + spanRad * pressureRatio);
      ctx.strokeStyle = pColor;
      ctx.lineWidth = 5;
      ctx.stroke();
    }

    // 50% and 25% exponential half-life marker ticks (1*t½ and 2*t½)
    for (const frac of [0.25, 0.5]) {
      const tickAngle = startRad + spanRad * frac;
      const isHalf = frac === 0.5;
      ctx.beginPath();
      ctx.moveTo(
        Math.cos(tickAngle) * (pRadius - (isHalf ? 4.8 : 3.2)),
        Math.sin(tickAngle) * (pRadius - (isHalf ? 4.8 : 3.2)),
      );
      ctx.lineTo(
        Math.cos(tickAngle) * (pRadius + (isHalf ? 4.8 : 3.2)),
        Math.sin(tickAngle) * (pRadius + (isHalf ? 4.8 : 3.2)),
      );
      ctx.strokeStyle = isHalf ? 'rgba(230, 239, 246, 0.85)' : 'rgba(164, 192, 214, 0.52)';
      ctx.lineWidth = isHalf ? 1.3 : 1;
      ctx.stroke();
    }

    // Predicted 1*t½ future pressure ghost pip (0.5 * current pressure)
    if (pressureRatio > 0.08) {
      const ghostAngle = startRad + spanRad * (pressureRatio * 0.5);
      ctx.beginPath();
      ctx.arc(Math.cos(ghostAngle) * pRadius, Math.sin(ghostAngle) * pRadius, 1.9, 0, TWO_PI);
      ctx.fillStyle = 'rgba(230, 239, 246, 0.72)';
      ctx.fill();
    }

    // 2. Thin bladder air volume refill arc beneath pressure arc
    const vRadius = outerRadius * 1.064;
    ctx.beginPath();
    ctx.arc(0, 0, vRadius, startRad, endRad);
    ctx.strokeStyle = 'rgba(18, 28, 38, 0.9)';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    if (volumeRatio > 0.005) {
      ctx.beginPath();
      ctx.arc(0, 0, vRadius, startRad, startRad + spanRad * volumeRatio);
      ctx.strokeStyle = highlighted ? 'rgba(57, 208, 255, 0.95)' : 'rgba(57, 208, 255, 0.68)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }

    // Compact upright pressure readout tucked just off the gauge centerline
    const pct = Math.round(pressureRatio * 100);
    const labelAngle = bellows.angleRad + 19 * DEG_TO_RAD;
    const labelR = outerRadius * 1.132;
    const lx = Math.cos(labelAngle) * labelR;
    const ly = Math.sin(labelAngle) * labelR;
    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = highlighted ? 'rgba(230, 239, 246, 0.95)' : 'rgba(154, 182, 204, 0.72)';
    ctx.fillText(`${pct}%`, lx, ly);
  }

  _drawAirflowTransfers(ctx, metrics, transfers, stateElapsed, reducedMotion) {
    const { outerRadius } = metrics;

    for (const transfer of transfers) {
      const strength = transfer.flowStrength;
      if (strength < 0.01) continue;

      const x1 = transfer.fromNorm.x * outerRadius;
      const y1 = transfer.fromNorm.y * outerRadius;
      const x2 = transfer.toNorm.x * outerRadius;
      const y2 = transfer.toNorm.y * outerRadius;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const angle = Math.atan2(dy, dx);
      const len = Math.hypot(dx, dy);
      if (len < 2) continue;

      const beamRgb = transfer.isPrimaryLink ? '57, 208, 255' : '255, 194, 92';
      const coreRgb = transfer.isPrimaryLink ? '255, 212, 132' : '255, 224, 146';

      // Soft outer pressurized plume
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = `rgba(${beamRgb}, ${(0.14 + strength * 0.28).toFixed(3)})`;
      ctx.lineWidth = 4 + strength * 10;
      ctx.stroke();

      // Inner bright thermal stream
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = `rgba(${coreRgb}, ${(0.22 + strength * 0.56).toFixed(3)})`;
      ctx.lineWidth = 1.4 + strength * 3;
      ctx.stroke();

      // Animated pressure pulse chevrons flowing from nozzle -> hearth
      if (!reducedMotion) {
        const speed = 0.8 + strength * 2.2;
        const chevronCount = Math.max(2, Math.round(len / 34));
        ctx.translate(x1, y1);
        ctx.rotate(angle);
        ctx.strokeStyle = `rgba(255, 245, 214, ${(0.35 + strength * 0.55).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        for (let i = 0; i < chevronCount; i += 1) {
          const u = ((i / chevronCount) + stateElapsed * speed) % 1;
          const px = u * len;
          const sz = 3 + strength * 3.5;
          ctx.beginPath();
          ctx.moveTo(px - sz, -sz * 0.8);
          ctx.lineTo(px + sz * 0.5, 0);
          ctx.lineTo(px - sz, sz * 0.8);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  _drawHearths(ctx, metrics, hearths, state, pulse, ambientTemp = null, ambientCycle = null) {
    const { outerRadius } = metrics;
    const isPlaying = state === 'PLAYING';
    const arcStart = 135 * DEG_TO_RAD;
    const arcSweep = 270 * DEG_TO_RAD;

    for (const hearth of hearths) {
      const rMid = hearth.radiusNorm * outerRadius;
      const hx = Math.cos(hearth.angleRad) * rMid;
      const hy = Math.sin(hearth.angleRad) * rMid;
      const coreR = Math.max(14, hearth.laneWidthNorm * outerRadius * 0.48);
      const gaugeR = coreR + 5.5;
      const tempRatio = hearth.getTempRatio();
      const safe = hearth.getSafeRangeRatios();
      const thermalState = hearth.getThermalState();

      let stateRgb = '46, 230, 155';
      let coreRgb = '255, 190, 79';
      if (thermalState === 'COLD') {
        stateRgb = '92, 184, 255';
        coreRgb = '64, 148, 224';
      } else if (thermalState === 'FLAMEOUT') {
        stateRgb = '110, 128, 146';
        coreRgb = '42, 56, 70';
      } else if (thermalState === 'HOT') {
        stateRgb = '255, 120, 62';
        coreRgb = '255, 92, 54';
      } else if (thermalState === 'MELTDOWN') {
        stateRgb = '255, 62, 82';
        coreRgb = '255, 58, 72';
      }

      const isAlert = thermalState === 'HOT' || thermalState === 'MELTDOWN' || thermalState === 'COLD';

      ctx.save();
      ctx.translate(hx, hy);

      // Subtle hover / active-intake / out-of-band warning halo
      const nearCritical = tempRatio <= 0.18 || tempRatio >= 0.84;
      if ((isPlaying && hearth.isHovered) || isAlert || hearth.incomingFlowRate > 0.05) {
        const haloR = gaugeR + 6 + (isAlert || hearth.incomingFlowRate > 0.05 ? pulse * (nearCritical ? 4.2 : 2.5) : 0);
        ctx.beginPath();
        ctx.arc(0, 0, haloR, 0, TWO_PI);
        const haloColor = isPlaying && hearth.isHovered
          ? 'rgba(57, 208, 255, 0.85)'
          : isAlert
            ? `rgba(${stateRgb}, ${(0.28 + pulse * (nearCritical ? 0.58 : 0.36)).toFixed(3)})`
            : `rgba(${coreRgb}, ${(0.22 + hearth.incomingFlowRate * 0.42).toFixed(3)})`;
        ctx.strokeStyle = haloColor;
        ctx.lineWidth = (isPlaying && hearth.isHovered) || nearCritical ? 2 : 1.6;
        ctx.stroke();
      }

      // Machined collar base
      ctx.beginPath();
      ctx.arc(0, 0, gaugeR + 2.5, 0, TWO_PI);
      ctx.fillStyle = '#090f15';
      ctx.fill();
      ctx.strokeStyle = isAlert ? `rgba(${stateRgb}, ${(0.55 + pulse * 0.35).toFixed(3)})` : 'rgba(46, 230, 155, 0.48)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Temperature gauge background track (270° arc)
      ctx.beginPath();
      ctx.arc(0, 0, gaugeR, arcStart, arcStart + arcSweep);
      ctx.strokeStyle = 'rgba(26, 38, 50, 0.95)';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Critical Flameout (0-16%) and Meltdown (84-100%) danger endpoint bands
      ctx.beginPath();
      ctx.arc(0, 0, gaugeR, arcStart, arcStart + arcSweep * 0.16);
      ctx.strokeStyle = 'rgba(110, 198, 255, 0.35)';
      ctx.lineWidth = 4.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, gaugeR, arcStart + arcSweep * 0.84, arcStart + arcSweep);
      ctx.strokeStyle = 'rgba(255, 71, 87, 0.44)';
      ctx.lineWidth = 4.5;
      ctx.stroke();

      // Emerald safe target band directly on the arc track
      ctx.beginPath();
      ctx.arc(
        0,
        0,
        gaugeR,
        arcStart + arcSweep * safe.min,
        arcStart + arcSweep * safe.max,
      );
      ctx.strokeStyle = thermalState === 'SAFE' ? 'rgba(46, 230, 155, 0.56)' : 'rgba(46, 230, 155, 0.34)';
      ctx.lineWidth = 6.5;
      ctx.stroke();

      // Projected drift ghost tick (~1.2s forward trend indicator)
      if (Math.abs(hearth.heatRateNet) > 6) {
        const projectedTemp = Math.max(
          hearth.minTemp,
          Math.min(hearth.maxTemp, hearth.temp + hearth.heatRateNet * 1.2),
        );
        const projRatio = (projectedTemp - hearth.minTemp) / (hearth.maxTemp - hearth.minTemp);
        const projAngle = arcStart + arcSweep * projRatio;
        ctx.beginPath();
        ctx.arc(Math.cos(projAngle) * gaugeR, Math.sin(projAngle) * gaugeR, 2.2, 0, TWO_PI);
        ctx.fillStyle = hearth.heatRateNet > 0
          ? 'rgba(255, 200, 102, 0.72)'
          : 'rgba(112, 204, 255, 0.72)';
        ctx.fill();
      }

      // Ambient cycle floor/ceiling pull tick on the temperature arc
      if (Number.isFinite(ambientTemp)) {
        const ambRatio = Math.max(
          0,
          Math.min(1, (ambientTemp - hearth.minTemp) / (hearth.maxTemp - hearth.minTemp)),
        );
        const ambAngle = arcStart + arcSweep * ambRatio;
        const ambRgb = ambientCycle?.phase === 'EXPANSION' ? '255, 146, 52' : '74, 192, 255';
        ctx.beginPath();
        ctx.moveTo(Math.cos(ambAngle) * (gaugeR - 5), Math.sin(ambAngle) * (gaugeR - 5));
        ctx.lineTo(Math.cos(ambAngle) * (gaugeR + 2.5), Math.sin(ambAngle) * (gaugeR + 2.5));
        ctx.strokeStyle = `rgba(${ambRgb}, 0.9)`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Active temperature sweep fill
      if (tempRatio > 0.005) {
        ctx.beginPath();
        ctx.arc(0, 0, gaugeR, arcStart, arcStart + arcSweep * tempRatio);
        ctx.strokeStyle = `rgba(${stateRgb}, 0.95)`;
        ctx.lineWidth = 3.2;
        ctx.stroke();
      }

      // Needle tick marking exact temperature point on the arc
      const needleAngle = arcStart + arcSweep * tempRatio;
      ctx.beginPath();
      ctx.moveTo(Math.cos(needleAngle) * (gaugeR - 4.5), Math.sin(needleAngle) * (gaugeR - 4.5));
      ctx.lineTo(Math.cos(needleAngle) * (gaugeR + 4.5), Math.sin(needleAngle) * (gaugeR + 4.5));
      ctx.strokeStyle = '#f2f7fb';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Incandescent recessed isotope core
      const glowAlpha = 0.18 + tempRatio * 0.56;
      const coreGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, coreR);
      coreGrad.addColorStop(0, `rgba(${coreRgb}, ${Math.min(0.92, glowAlpha + 0.22).toFixed(3)})`);
      coreGrad.addColorStop(0.68, `rgba(${stateRgb}, ${(glowAlpha * 0.65).toFixed(3)})`);
      coreGrad.addColorStop(1, 'rgba(8, 13, 19, 0.94)');
      ctx.beginPath();
      ctx.arc(0, 0, coreR, 0, TWO_PI);
      ctx.fillStyle = coreGrad;
      ctx.fill();
      ctx.strokeStyle = `rgba(${stateRgb}, 0.72)`;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Upright temperature readout & trend chevron
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const numSize = Math.max(8, Math.min(10.5, Math.round(coreR * 0.56)));
      ctx.font = `700 ${numSize}px ${MONO_FONT}`;
      ctx.fillStyle = '#f4f9fc';
      ctx.fillText(`${Math.round(hearth.temp)}°`, 0, -2.5);

      const trend = hearth.heatRateNet;
      const arrow = trend > 4 ? '▲' : trend < -4 ? '▼' : '•';
      const arrowColor = trend > 4 ? '#ffcb70' : trend < -4 ? '#7ad7ff' : 'rgba(200, 224, 240, 0.65)';
      ctx.font = `700 ${Math.max(6.5, numSize - 2.5)}px ${MONO_FONT}`;
      ctx.fillStyle = arrowColor;
      ctx.fillText(arrow, 0, numSize * 0.72);

      // Compact ID badge nestled in the bottom opening of the 270° gauge
      ctx.font = `700 8.5px ${MONO_FONT}`;
      ctx.fillStyle = `rgba(${stateRgb}, 0.92)`;
      ctx.fillText(hearth.id, 0, gaugeR + 1.5);

      ctx.restore();
    }
  }

  _drawParticleTrails(ctx, metrics, particles, pulse) {
    const { outerRadius } = metrics;

    ctx.save();
    ctx.lineCap = 'round';
    for (const p of particles) {
      const r = p.radiusNorm * outerRadius;
      const laneW = p.laneWidthNorm * outerRadius;
      const startA = p.angleRad - p.halfArcRad;
      const endA = p.angleRad + p.halfArcRad;
      const alpha = p.intensity;
      const blocking = p.isBlocking();

      if (blocking) {
        // Luminous radioactive containment haze
        ctx.beginPath();
        ctx.arc(0, 0, r, startA, endA);
        ctx.strokeStyle = `rgba(136, 255, 74, ${(0.16 + alpha * 0.28).toFixed(3)})`;
        ctx.lineWidth = laneW * 0.78;
        ctx.stroke();

        // Dense blocking core band
        ctx.beginPath();
        ctx.arc(0, 0, r, startA, endA);
        ctx.strokeStyle = `rgba(176, 255, 72, ${(0.28 + alpha * 0.62).toFixed(3)})`;
        ctx.lineWidth = laneW * 0.34;
        ctx.stroke();

        // Deterministic radioactive speckle dots (no strobing flicker)
        const dotAngle = p.angleRad + (p.seed - 0.5) * p.halfArcRad * 1.4;
        const dotR = r + (Math.sin(p.seed * 19.3) * laneW * 0.16);
        ctx.beginPath();
        ctx.arc(Math.cos(dotAngle) * dotR, Math.sin(dotAngle) * dotR, 1.5 + alpha * 1.3, 0, TWO_PI);
        ctx.fillStyle = `rgba(232, 255, 178, ${(0.45 + alpha * 0.45 + pulse * 0.1).toFixed(3)})`;
        ctx.fill();
      } else {
        // Permeable decaying residual mist (airflow can now pass through)
        ctx.beginPath();
        ctx.arc(0, 0, r, startA, endA);
        ctx.strokeStyle = `rgba(104, 184, 128, ${(alpha * 0.8).toFixed(3)})`;
        ctx.lineWidth = laneW * 0.22;
        ctx.setLineDash([4, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  _drawParticleEmitters(ctx, metrics, emitters, pulse) {
    const { outerRadius } = metrics;

    for (const emitter of emitters) {
      if (!emitter.active) continue;
      const r = emitter.radiusNorm * outerRadius;
      const ex = Math.cos(emitter.angleRad) * r;
      const ey = Math.sin(emitter.angleRad) * r;
      const nodeR = Math.max(7, emitter.laneWidthNorm * outerRadius * 0.24);

      ctx.save();
      ctx.translate(ex, ey);

      // Pulsing radiation halo
      const haloR = nodeR + 4 + pulse * 4;
      ctx.beginPath();
      ctx.arc(0, 0, haloR, 0, TWO_PI);
      ctx.strokeStyle = `rgba(154, 255, 76, ${(0.28 + pulse * 0.45).toFixed(3)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Machined emitter capsule
      ctx.beginPath();
      ctx.arc(0, 0, nodeR, 0, TWO_PI);
      ctx.fillStyle = '#152414';
      ctx.fill();
      ctx.strokeStyle = '#9dff5a';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Inner isotope glow core
      ctx.beginPath();
      ctx.arc(0, 0, nodeR * 0.45, 0, TWO_PI);
      ctx.fillStyle = '#d4ff7c';
      ctx.fill();

      // Orbital direction chevron showing CW vs CCW sweep trajectory
      if (emitter.orbitSpeedRadPerSec !== 0) {
        const dirSign = emitter.orbitSpeedRadPerSec >= 0 ? 1 : -1;
        const tangentAngle = emitter.angleRad + dirSign * (Math.PI * 0.5);
        const leadDist = nodeR + 6;
        ctx.save();
        ctx.rotate(tangentAngle);
        ctx.beginPath();
        ctx.moveTo(leadDist - 3.5, -3.5);
        ctx.lineTo(leadDist + 2.5, 0);
        ctx.lineTo(leadDist - 3.5, 3.5);
        ctx.strokeStyle = 'rgba(212, 255, 124, 0.88)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }
  }

  _drawBlockedTransfers(ctx, metrics, blockedTransfers, stateElapsed, reducedMotion) {
    const { outerRadius } = metrics;

    for (const bt of blockedTransfers) {
      const strength = bt.flowStrength;
      if (strength < 0.01) continue;

      const x1 = bt.fromNorm.x * outerRadius;
      const y1 = bt.fromNorm.y * outerRadius;
      const x2 = bt.blockedAtNorm.x * outerRadius;
      const y2 = bt.blockedAtNorm.y * outerRadius;

      // Clipped stalled beam terminating at obstruction
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = `rgba(255, 168, 72, ${(0.18 + strength * 0.3).toFixed(3)})`;
      ctx.lineWidth = 3 + strength * 6;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Impact deflection ring & barrier cross at exact hit point
      const sparkR = 5 + strength * 7 + (reducedMotion ? 0 : Math.sin(stateElapsed * 24) * 1.8);
      ctx.translate(x2, y2);
      ctx.beginPath();
      ctx.arc(0, 0, sparkR, 0, TWO_PI);
      ctx.fillStyle = `rgba(196, 255, 92, ${(0.22 + strength * 0.36).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 198, 96, ${(0.65 + strength * 0.35).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Barrier 'X' mark
      const xs = 4 + strength * 2.5;
      ctx.beginPath();
      ctx.moveTo(-xs, -xs);
      ctx.lineTo(xs, xs);
      ctx.moveTo(xs, -xs);
      ctx.lineTo(-xs, xs);
      ctx.strokeStyle = '#ff6b5a';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.restore();
    }
  }

  _drawThermalCouplers(ctx, metrics, world, stateElapsed, reducedMotion) {
    const { outerRadius } = metrics;
    const hearths = world.hearths || [];
    const hearthById = new Map();
    for (const h of hearths) hearthById.set(h.id, h);

    // Build lookup of peak live flow per coupler ID
    const flowById = new Map();
    for (const flow of world.couplerFlows || []) {
      flowById.set(flow.id, flow);
    }

    for (const coupler of world.couplers) {
      const fromH = hearthById.get(coupler.fromHearthId);
      const toH = hearthById.get(coupler.toHearthId);
      if (!fromH || !toH) continue;

      const r = ((fromH.radiusNorm + toH.radiusNorm) * 0.5) * outerRadius;
      const delta = angularDistance(fromH.angleRad, toH.angleRad);
      const startA = fromH.angleRad;
      const endA = fromH.angleRad + delta;
      const ccw = delta < 0;
      const flow = flowById.get(coupler.id);
      const strength = flow?.strength ?? 0;

      // 1. Machined riveted bridge pipe casing along the hearth ring arc
      ctx.save();
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.arc(0, 0, r, startA, endA, ccw);
      ctx.strokeStyle = 'rgba(26, 20, 16, 0.96)';
      ctx.lineWidth = 11;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, r, startA, endA, ccw);
      ctx.strokeStyle = strength > 0.05
        ? `rgba(255, 162, 62, ${(0.52 + strength * 0.4).toFixed(3)})`
        : 'rgba(138, 102, 72, 0.68)';
      ctx.lineWidth = 8.5;
      ctx.stroke();

      // Inner dark thermal bore
      ctx.beginPath();
      ctx.arc(0, 0, r, startA, endA, ccw);
      ctx.strokeStyle = 'rgba(18, 12, 8, 0.9)';
      ctx.lineWidth = 4.6;
      ctx.stroke();

      // 2. Molten bleed stream glow & directional flow chevrons (fromH -> toH)
      if (strength > 0.02) {
        ctx.beginPath();
        ctx.arc(0, 0, r, startA, endA, ccw);
        ctx.strokeStyle = `rgba(255, 134, 42, ${(0.35 + strength * 0.6).toFixed(3)})`;
        ctx.lineWidth = 3 + strength * 2.2;
        ctx.stroke();
      }

      const chevronCount = 4;
      const flowSpeed = strength > 0.02 ? (0.45 + strength * 1.4) : 0;
      const dirSign = delta >= 0 ? 1 : -1;
      for (let i = 0; i < chevronCount; i += 1) {
        const u = reducedMotion || flowSpeed === 0
          ? (i + 0.5) / chevronCount
          : ((i / chevronCount) + stateElapsed * flowSpeed) % 1;
        const angle = startA + delta * u;
        const cx = Math.cos(angle) * r;
        const cy = Math.sin(angle) * r;
        const tangentAngle = angle + dirSign * (Math.PI * 0.5);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tangentAngle);
        ctx.beginPath();
        ctx.moveTo(-3.2, -3.2);
        ctx.lineTo(2.4, 0);
        ctx.lineTo(-3.2, 3.2);
        ctx.strokeStyle = strength > 0.02
          ? `rgba(255, 240, 186, ${(0.55 + strength * 0.45).toFixed(3)})`
          : 'rgba(198, 148, 96, 0.52)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      // 3. Compact midpoint bleed ratio badge (e.g. "35% ->")
      const midA = startA + delta * 0.5;
      const bx = Math.cos(midA) * (r + 16);
      const by = Math.sin(midA) * (r + 16);
      const pct = Math.round(coupler.bleedRatio * 100);
      const badgeText = `${fromH.id}→${toH.id} ${pct}%`;
      ctx.font = `700 8.5px ${MONO_FONT}`;
      const bw = ctx.measureText(badgeText).width + 10;
      ctx.fillStyle = 'rgba(12, 10, 8, 0.92)';
      ctx.fillRect(bx - bw * 0.5, by - 7.5, bw, 15);
      ctx.strokeStyle = strength > 0.05
        ? 'rgba(255, 162, 62, 0.9)'
        : 'rgba(138, 102, 72, 0.72)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx - bw * 0.5, by - 7.5, bw, 15);
      ctx.fillStyle = strength > 0.05 ? '#ffd485' : '#cfa67e';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, bx, by + 0.5);

      ctx.restore();
    }
  }

  _drawTelemetryRails(ctx, world, pulse) {
    const padX = 16;
    const panelW = Math.min(206, Math.floor((this.width - this.metrics.outerRadius * 2.42) * 0.5) - padX);
    if (panelW < 156) return;

    const topY = 20;

    // --- LEFT RAIL: Bellows Half-Life Decay Bars ---
    const bellows = world.bellows || [];
    const rowH = 44;
    const leftH = 30 + bellows.length * rowH + 8;
    this._drawRailFrame(ctx, padX, topY, panelW, leftH, 'BELLOWS // HALF-LIFE');

    for (let i = 0; i < bellows.length; i += 1) {
      const b = bellows[i];
      const ry = topY + 32 + i * rowH;
      const barX = padX + 12;
      const barW = panelW - 24;
      const pRatio = b.getPressureRatio();
      const vRatio = b.getVolumeRatio();

      // Highlight selected rig row
      if (b.isSelected) {
        ctx.fillStyle = 'rgba(57, 208, 255, 0.08)';
        ctx.fillRect(padX + 4, ry - 4, panelW - 8, rowH - 6);
        ctx.fillStyle = '#39d0ff';
        ctx.fillRect(padX + 4, ry - 4, 2.5, rowH - 6);
      }

      // Header row: [1] B1 FAST   t½:1.3s   54%
      ctx.font = `700 10px ${MONO_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = b.isSelected ? '#e8f7ff' : '#9fb8cc';
      const keyLabel = b.keyIndex ? `[${b.keyIndex}] ${b.id}` : b.id;
      const fullLabel = b.profileLabel ? `${keyLabel}·${b.profileLabel}` : keyLabel;
      ctx.fillText(fullLabel, barX, ry);

      ctx.font = `500 9px ${MONO_FONT}`;
      ctx.fillStyle = 'rgba(130, 162, 188, 0.8)';
      ctx.textAlign = 'center';
      ctx.fillText(`t½ ${b.halfLifeSec.toFixed(1)}s`, barX + barW * 0.62, ry + 0.5);

      ctx.font = `700 10px ${MONO_FONT}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = pRatio > 0.82 ? '#ff6270' : pRatio > 0.1 ? '#ffbb55' : '#6c859a';
      ctx.fillText(`${Math.round(pRatio * 100)}%`, barX + barW, ry);

      // Horizontal pressure decay bar + 25% / 50% ticks + 1*t½ ghost dot
      const pY = ry + 15;
      ctx.fillStyle = 'rgba(16, 25, 34, 0.96)';
      ctx.fillRect(barX, pY, barW, 8);
      if (pRatio > 0.005) {
        ctx.fillStyle = pRatio > 0.82 ? '#ff4757' : pRatio > 0.45 ? '#ffaa2b' : '#f2c26b';
        ctx.fillRect(barX, pY, barW * pRatio, 8);
      }
      ctx.strokeStyle = 'rgba(60, 86, 110, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(barX, pY, barW, 8);

      // 25% & 50% half-life marks
      ctx.fillStyle = 'rgba(230, 239, 246, 0.55)';
      ctx.fillRect(barX + barW * 0.25, pY - 1, 1, 10);
      ctx.fillStyle = 'rgba(230, 239, 246, 0.88)';
      ctx.fillRect(barX + barW * 0.5, pY - 1.5, 1.2, 11);

      // Bladder air volume micro-bar underneath
      const vY = pY + 11;
      ctx.fillStyle = 'rgba(14, 22, 30, 0.95)';
      ctx.fillRect(barX, vY, barW, 4);
      if (vRatio > 0.005) {
        ctx.fillStyle = b.isCompressing() ? '#ffca6e' : '#39d0ff';
        ctx.fillRect(barX, vY, barW * vRatio, 4);
      }
    }

    // --- RIGHT RAIL: Hearths, Ambient Waveform, Stabilization Progress ---
    const rightX = this.width - padX - panelW;
    const hearths = world.hearths || [];
    const hearthRowH = 34;
    const hearthsSectionH = 30 + hearths.length * hearthRowH + 8;
    this._drawRailFrame(ctx, rightX, topY, panelW, hearthsSectionH, 'HEARTHS // BANDS');

    for (let i = 0; i < hearths.length; i += 1) {
      const h = hearths[i];
      const ry = topY + 32 + i * hearthRowH;
      const barX = rightX + 12;
      const barW = panelW - 24;
      const tRatio = h.getTempRatio();
      const safe = h.getSafeRangeRatios();
      const ts = h.getThermalState();
      const color = ts === 'SAFE' ? '#2ee69b' : ts === 'COLD' ? '#6bc6ff' : ts === 'HOT' ? '#ff7c45' : '#ff4757';

      ctx.font = `700 10px ${MONO_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#e6eff6';
      ctx.fillText(h.id, barX, ry);

      ctx.font = `600 9px ${MONO_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = color;
      ctx.fillText(ts, barX + barW * 0.44, ry + 0.5);

      const arrow = h.heatRateNet > 4 ? '▲' : h.heatRateNet < -4 ? '▼' : '•';
      ctx.font = `700 10px ${MONO_FONT}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = color;
      ctx.fillText(`${Math.round(h.temp)}° ${arrow}`, barX + barW, ry);

      // Horizontal temperature safe-band bar
      const bY = ry + 15;
      ctx.fillStyle = 'rgba(16, 25, 34, 0.96)';
      ctx.fillRect(barX, bY, barW, 8);
      // Danger tips
      ctx.fillStyle = 'rgba(107, 198, 255, 0.28)';
      ctx.fillRect(barX, bY, barW * 0.16, 8);
      ctx.fillStyle = 'rgba(255, 71, 87, 0.34)';
      ctx.fillRect(barX + barW * 0.84, bY, barW * 0.16, 8);
      // Emerald safe band
      ctx.fillStyle = 'rgba(46, 230, 155, 0.42)';
      ctx.fillRect(barX + barW * safe.min, bY, barW * (safe.max - safe.min), 8);

      // Ambient pull tick
      const ambRatio = Math.max(0, Math.min(1, (world.ambientTemp - h.minTemp) / (h.maxTemp - h.minTemp)));
      ctx.fillStyle = world.ambientCycle?.phase === 'EXPANSION' ? '#ff9234' : '#4ac0ff';
      ctx.fillRect(barX + barW * ambRatio - 0.75, bY - 1.5, 1.5, 11);

      // Live temperature needle
      ctx.fillStyle = '#f4f9fc';
      ctx.fillRect(barX + barW * tRatio - 1.25, bY - 2, 2.5, 12);

      ctx.strokeStyle = 'rgba(60, 86, 110, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(barX, bY, barW, 8);
    }

    // Ambient phase countdown waveform panel below hearths
    const waveY = topY + hearthsSectionH + 12;
    const waveH = 104;
    const cycle = world.ambientCycle;
    if (cycle && waveY + waveH < this.height - 16) {
      const isExp = cycle.phase === 'EXPANSION';
      const phaseRgb = cycle.isInverted
        ? '176, 122, 255'
        : cycle.inversionWarning
          ? '210, 148, 255'
          : isExp
            ? '255, 146, 52'
            : '74, 192, 255';
      this._drawRailFrame(ctx, rightX, waveY, panelW, waveH, 'AMBIENT // WAVEFORM');

      const ox = rightX + 12;
      const oy = waveY + 42;
      const ow = panelW - 24;
      const oh = 30;
      const midY = oy + oh * 0.5;

      // Top readout
      ctx.font = `700 9.5px ${MONO_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = `rgba(${phaseRgb}, 0.98)`;
      ctx.fillText(
        cycle.isInverted ? 'INVERSION!' : cycle.inversionWarning ? 'INV WARN' : cycle.phase,
        ox,
        waveY + 26,
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = '#e6eff6';
      ctx.fillText(`${Math.round(cycle.ambientTemp)}°K`, ox + ow, waveY + 26);

      // Shaded oscilloscope box
      ctx.fillStyle = 'rgba(8, 14, 20, 0.95)';
      ctx.fillRect(ox, oy, ow, oh);

      // Subtle shaded Expansion (+) / Contraction (-) zones
      ctx.fillStyle = 'rgba(255, 146, 52, 0.08)';
      ctx.fillRect(ox, oy, ow, oh * 0.5);
      ctx.fillStyle = 'rgba(74, 192, 255, 0.08)';
      ctx.fillRect(ox, midY, ow, oh * 0.5);

      ctx.strokeStyle = 'rgba(130, 162, 188, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox, midY);
      ctx.lineTo(ox + ow, midY);
      ctx.stroke();

      // Plot 1.5 periods scrolling cleanly relative to current phase
      ctx.beginPath();
      const samples = 48;
      for (let i = 0; i <= samples; i += 1) {
        const u = i / samples;
        const p = ((cycle.phaseProgress + (u - 0.25) * 1.5) % 1 + 1) % 1;
        const val = cycle.waveform === 'square' ? (p < 0.5 ? 1 : -1) : Math.sin(p * TWO_PI);
        const px = ox + u * ow;
        const py = midY - val * (oh * 0.4);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = `rgba(${phaseRgb}, 0.92)`;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Vertical "NOW" cursor & glowing dot at 25% horizontal look-ahead position
      const nowX = ox + ow * 0.25;
      const nowY = midY - cycle.waveValue * (oh * 0.4);
      ctx.strokeStyle = 'rgba(230, 239, 246, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(nowX, oy);
      ctx.lineTo(nowX, oy + oh);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(nowX, nowY, 3, 0, TWO_PI);
      ctx.fillStyle = '#f6fbff';
      ctx.fill();

      ctx.strokeStyle = cycle.isWarning
        ? `rgba(${phaseRgb}, ${(0.45 + pulse * 0.55).toFixed(3)})`
        : 'rgba(60, 86, 110, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox, oy, ow, oh);

      // Half-cycle countdown bar
      const cdY = oy + oh + 9;
      ctx.fillStyle = 'rgba(16, 25, 34, 0.96)';
      ctx.fillRect(ox, cdY, ow, 5);
      ctx.fillStyle = `rgba(${phaseRgb}, 0.9)`;
      ctx.fillRect(ox, cdY, ow * (1 - cycle.phaseProgressLocal), 5);

      ctx.font = `600 8.5px ${MONO_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(154, 182, 204, 0.78)';
      ctx.fillText(cycle.waveform.toUpperCase(), ox, cdY + 8);
      ctx.textAlign = 'right';
      ctx.fillStyle = cycle.isWarning ? `rgba(${phaseRgb}, 0.98)` : 'rgba(200, 224, 240, 0.85)';
      ctx.fillText(`FLIP ${cycle.timeToNextPhase.toFixed(1)}S`, ox + ow, cdY + 8);
    }

    // Stabilization progress bar panel beneath waveform
    const stab = world.stabilization;
    const stabY = waveY + (cycle ? waveH + 12 : 0);
    const stabH = 58;
    if (stab && stabY + stabH < this.height - 16) {
      const stabRgb = stab.allSafe ? '46, 230, 155' : stab.isDraining ? '255, 170, 43' : '118, 154, 182';
      this._drawRailFrame(ctx, rightX, stabY, panelW, stabH, 'STABILIZATION LOCK');

      const sx = rightX + 12;
      const sy = stabY + 28;
      const sw = panelW - 24;

      ctx.font = `700 10px ${MONO_FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = `rgba(${stabRgb}, 0.98)`;
      ctx.fillText(`${stab.safeCount}/${stab.totalCount} BAND`, sx, sy);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#e6eff6';
      ctx.fillText(`${Math.round(stab.ratio * 100)}%`, sx + sw, sy);

      const barY = sy + 14;
      ctx.fillStyle = 'rgba(16, 25, 34, 0.96)';
      ctx.fillRect(sx, barY, sw, 7);
      if (stab.ratio > 0.002) {
        ctx.fillStyle = `rgba(${stabRgb}, 0.92)`;
        ctx.fillRect(sx, barY, sw * stab.ratio, 7);
      }
      ctx.strokeStyle = 'rgba(60, 86, 110, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx, barY, sw, 7);
    }
  }

  _drawRailFrame(ctx, x, y, w, h, title) {
    ctx.fillStyle = 'rgba(9, 14, 20, 0.8)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(54, 78, 100, 0.65)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // Header band
    ctx.fillStyle = 'rgba(18, 28, 38, 0.88)';
    ctx.fillRect(x + 1, y + 1, w - 2, 19);
    ctx.font = `700 8.5px ${MONO_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(142, 178, 206, 0.92)';
    ctx.fillText(title, x + 10, y + 10.5);
  }

  _drawThermalWaves(ctx, metrics, world, stateElapsed) {
    const { outerRadius } = metrics;
    const cycle = world.ambientCycle;

    // A. Global Expansion heat shimmer rings rippling slowly outward from reactor core
    if (cycle && cycle.phase === 'EXPANSION' && cycle.waveValue > 0.25) {
      const intensity = (cycle.waveValue - 0.25) / 0.75;
      ctx.save();
      for (let w = 0; w < 2; w += 1) {
        const phase = (stateElapsed * 0.32 + w * 0.5) % 1;
        const baseR = outerRadius * (0.28 + phase * 0.72);
        const alpha = (1 - phase) * intensity * 0.14;
        ctx.beginPath();
        const segs = 56;
        for (let i = 0; i <= segs; i += 1) {
          const a = (i / segs) * TWO_PI;
          const warp = Math.sin(a * 10 + stateElapsed * 4.5 + w * 2.1) * (2.5 + intensity * 3.5);
          const rx = Math.cos(a) * (baseR + warp);
          const ry = Math.sin(a) * (baseR + warp);
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.strokeStyle = `rgba(255, 162, 68, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.restore();
    }

    // B. Local wavy mirage rings around individual scorching hearths (>72% temp)
    const hearths = world.hearths || [];
    for (const h of hearths) {
      const tr = h.getTempRatio();
      if (tr < 0.72) continue;
      const heatAmt = (tr - 0.72) / 0.28;
      const hx = Math.cos(h.angleRad) * h.radiusNorm * outerRadius;
      const hy = Math.sin(h.angleRad) * h.radiusNorm * outerRadius;
      const baseR = Math.max(18, h.laneWidthNorm * outerRadius * 0.62);

      ctx.save();
      ctx.translate(hx, hy);
      for (let k = 0; k < 2; k += 1) {
        const p = (stateElapsed * (0.9 + heatAmt * 0.8) + k * 0.5) % 1;
        const r = baseR + p * (22 + heatAmt * 20);
        const a = (1 - p) * (0.14 + heatAmt * 0.24);
        ctx.beginPath();
        const segs = 28;
        for (let i = 0; i <= segs; i += 1) {
          const ang = (i / segs) * TWO_PI;
          const distort = Math.sin(ang * 6 + stateElapsed * 8 + k * 1.9) * (1.8 + heatAmt * 2.4);
          const px = Math.cos(ang) * (r + distort);
          const py = Math.sin(ang) * (r + distort);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = tr > 0.88
          ? `rgba(255, 86, 86, ${a.toFixed(3)})`
          : `rgba(255, 168, 72, ${a.toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawShockwaves(ctx, metrics) {
    const { outerRadius } = metrics;

    for (const w of this._shockwaves) {
      const t = Math.max(0, Math.min(1, w.age / w.life));
      const easeOut = 1 - Math.pow(1 - t, 3);
      const radius = w.startR + (w.endR - w.startR) * easeOut;
      const alpha = (1 - t) * (1 - t);
      const cx = w.xNorm * outerRadius;
      const cy = w.yNorm * outerRadius;

      ctx.save();
      ctx.translate(cx, cy);

      if (w.kind === 'ring') {
        // Full-cyclotron phase transition wave
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, TWO_PI);
        ctx.strokeStyle = `rgba(${w.rgb}, ${(alpha * 0.58).toFixed(3)})`;
        ctx.lineWidth = 1.5 + (1 - t) * 5.5;
        ctx.stroke();
      } else {
        // Crisp pneumatic bellows compression shockwave + directional air-cone puff
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, TWO_PI);
        ctx.strokeStyle = `rgba(${w.rgb}, ${(alpha * 0.62 * w.intensity).toFixed(3)})`;
        ctx.lineWidth = 1.2 + (1 - t) * 3.0;
        ctx.stroke();

        ctx.rotate(w.dirRad);
        ctx.beginPath();
        ctx.arc(0, 0, radius * 1.18, -0.45, 0.45);
        ctx.strokeStyle = `rgba(${w.accentRgb}, ${(alpha * 0.85 * w.intensity).toFixed(3)})`;
        ctx.lineWidth = 1.6 + (1 - t) * 2.2;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  _drawEmbers(ctx, metrics) {
    const { outerRadius } = metrics;

    ctx.save();
    for (const p of this._embers) {
      const t = Math.max(0, Math.min(1, p.age / p.life));
      const alpha = 1 - t;
      const x = p.xNorm * outerRadius;
      const y = p.yNorm * outerRadius;

      if (p.kind === 'spark') {
        const vx = p.vxPx * 0.032;
        const vy = p.vyPx * 0.032;
        ctx.beginPath();
        ctx.moveTo(x - vx, y - vy);
        ctx.lineTo(x + vx * 0.4, y + vy * 0.4);
        ctx.strokeStyle = `rgba(255, 232, 148, ${(alpha * 0.92).toFixed(3)})`;
        ctx.lineWidth = Math.max(1, p.size * 0.65);
        ctx.stroke();
      } else if (p.kind === 'frost') {
        ctx.fillStyle = `rgba(170, 228, 255, ${(alpha * 0.82).toFixed(3)})`;
        const s = p.size * (0.7 + (1 - t) * 0.4);
        ctx.fillRect(x - s * 0.5, y - s * 0.5, s, s);
      } else {
        // Cooling ember color shift: bright gold -> orange -> crimson
        const color = t < 0.35
          ? `rgba(255, 230, 142, ${(alpha * 0.95).toFixed(3)})`
          : t < 0.72
            ? `rgba(255, 138, 48, ${(alpha * 0.9).toFixed(3)})`
            : `rgba(255, 68, 76, ${(alpha * 0.78).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(0.9, p.size * (1 - t * 0.45)), 0, TWO_PI);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawThermalVignette(ctx, hearths, pulse) {
    let hotAmt = 0;
    let coldAmt = 0;
    for (const h of hearths) {
      const tr = h.getTempRatio();
      if (tr > 0.74) hotAmt = Math.max(hotAmt, (tr - 0.74) / 0.26);
      if (tr < 0.26) coldAmt = Math.max(coldAmt, (0.26 - tr) / 0.26);
    }
    const peak = Math.max(hotAmt, coldAmt);
    if (peak < 0.04) return;

    const isHot = hotAmt >= coldAmt;
    const rgb = isHot ? '255, 62, 58' : '74, 184, 255';
    const edgeAlpha = peak * (0.18 + pulse * 0.14);
    const { width, height } = this;
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.28,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.68,
    );
    grad.addColorStop(0, `rgba(${rgb}, 0)`);
    grad.addColorStop(1, `rgba(${rgb}, ${edgeAlpha.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  _drawTutorialCue(ctx, metrics, world, pulse) {
    const b1 = world.bellows?.[0];
    const h1 = world.hearths?.[0];
    const stab = world.stabilization;
    if (!b1 || !h1 || !stab) return;

    const absOffset = Math.abs(b1.nozzleOffsetDeg);
    let label = 'HOLD H1 IN GREEN BAND';
    let sub = `${Math.max(0, stab.targetSec - stab.progressSec).toFixed(1)}S REMAINING`;
    let accentRgb = '46, 230, 155';

    if (absOffset > 6) {
      const turnHint = b1.nozzleOffsetDeg > 0 ? 'Q / A' : 'E / D';
      label = `STEP 1 · ALIGN B1 TO H1 (${Math.round(b1.nozzleOffsetDeg)}°)`;
      sub = `DRAG NOZZLE OR HOLD ${turnHint}`;
      accentRgb = '255, 170, 43';
    } else if (b1.pressure < 18 && h1.temp < h1.safeMin + 90) {
      label = 'STEP 2 · PUMP RHYTHMICALLY';
      sub = 'CLICK B1 OR TAP 1 / W / SPACE (RELEASE TO REFILL)';
      accentRgb = '57, 208, 255';
    } else if (!stab.allSafe) {
      if (h1.isUnderheated()) {
        label = 'H1 COOLING BELOW SAFE BAND';
        sub = 'PUMP B1 TO REHEAT INTO 440–760°K';
        accentRgb = '107, 198, 255';
      } else {
        label = 'H1 OVERHEATING ABOVE SAFE BAND';
        sub = 'EASE OFF PUMPING TO LET HALF-LIFE DECAY';
        accentRgb = '255, 120, 62';
      }
    }

    ctx.save();
    ctx.font = `700 10.5px ${MONO_FONT}`;
    const mainW = ctx.measureText(label).width;
    ctx.font = `500 9px ${MONO_FONT}`;
    const subW = ctx.measureText(sub).width;
    const boxW = Math.min(this.width - 28, Math.max(mainW, subW) + 30);
    const boxH = 40;
    const boxX = (this.width - boxW) * 0.5;
    // Place cleanly in the unobstructed lower arc interior of the tutorial ring
    const boxY = Math.min(this.height - 90, metrics.cy + metrics.outerRadius * 0.52);

    ctx.fillStyle = 'rgba(8, 13, 19, 0.88)';
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeStyle = `rgba(${accentRgb}, ${(0.52 + pulse * 0.32).toFixed(3)})`;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxW - 1, boxH - 1);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 10.5px ${MONO_FONT}`;
    ctx.fillStyle = `rgba(${accentRgb}, 0.98)`;
    ctx.fillText(label, this.width * 0.5, boxY + 13);

    ctx.font = `500 9px ${MONO_FONT}`;
    ctx.fillStyle = 'rgba(202, 222, 236, 0.86)';
    ctx.fillText(sub, this.width * 0.5, boxY + 27);
    ctx.restore();
  }
}
