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

    // 1. Base chamber fill & state-tinted ambient illumination
    ctx.fillStyle = '#070a0d';
    ctx.fillRect(0, 0, width, height);

    const bgGrad = ctx.createRadialGradient(
      cx,
      cy,
      outerRadius * 0.08,
      cx,
      cy,
      Math.max(width, height) * 0.64,
    );
    bgGrad.addColorStop(
      0,
      `rgba(${palette.primary}, ${(palette.glowAlpha * (0.65 + pulse * 0.35)).toFixed(3)})`,
    );
    bgGrad.addColorStop(0.45, 'rgba(13, 22, 31, 0.54)');
    bgGrad.addColorStop(1, 'rgba(7, 10, 13, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // 2. Cached static cyclotron geometry layer (direct fallback if no DOM)
    if (ring) {
      this._drawStaticGeometry(ctx, metrics, ring);
    }

    // 3. Dynamic alignment overlays, conduit pulse pips, and center core
    ctx.save();
    ctx.translate(cx, cy);

    if (ring) {
      this._drawConduitPulses(ctx, metrics, ring, palette.secondary, stateElapsed, state, reducedMotion);
    }

    this._drawDynamicCalibrationArcs(ctx, outerRadius, palette.primary, palette.secondary, pulse);

    if (state === 'PLAYING') {
      this._drawActiveCoreReticle(ctx, metrics, palette.primary, world.cycleTime, pulse);
    } else {
      this._drawStandbyCore(ctx, metrics.coreRadiusPx * 0.66, palette.primary, pulse);
    }

    ctx.restore();

    // 4. Interactive polar snap reticle during active play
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

  _drawActiveCoreReticle(ctx, metrics, primaryRgb, cycleTime, pulse) {
    const coreR = metrics.coreRadiusPx * 0.74;

    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, TWO_PI);
    ctx.fillStyle = `rgba(${primaryRgb}, ${(0.08 + pulse * 0.07).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${primaryRgb}, 0.75)`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const titleSize = Math.max(9, Math.min(11, Math.round(metrics.outerRadius * 0.042)));
    ctx.font = `700 ${titleSize}px ${MONO_FONT}`;
    ctx.fillStyle = 'rgba(230, 239, 246, 0.92)';
    ctx.fillText('RING ACTIVE', 0, -7);

    ctx.font = `500 ${Math.max(8, titleSize - 1)}px ${MONO_FONT}`;
    ctx.fillStyle = `rgba(${primaryRgb}, 0.88)`;
    ctx.fillText(`T+${cycleTime.toFixed(1)}S`, 0, 8);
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
}
