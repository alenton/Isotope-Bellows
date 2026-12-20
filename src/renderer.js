/**
 * G1135 — Isotope Bellows
 * HTML5 Canvas 2D cyclotron renderer (Phase 1 foundation).
 *
 * Draws a responsive, DPR-scaled industrial cyclotron containment ring
 * backdrop reflecting the active state machine status.
 */

const STATE_PALETTES = Object.freeze({
  MENU: {
    primary: '57, 208, 255',
    secondary: '122, 168, 200',
    glowAlpha: 0.14,
    label: 'STANDBY // AWAITING ENGAGEMENT',
  },
  PLAYING: {
    primary: '255, 170, 43',
    secondary: '57, 208, 255',
    glowAlpha: 0.18,
    label: 'CONTAINMENT RING ONLINE',
  },
  LEVEL_CLEAR: {
    primary: '46, 230, 155',
    secondary: '57, 208, 255',
    glowAlpha: 0.2,
    label: 'THERMAL LOCK VERIFIED',
  },
  GAME_OVER: {
    primary: '255, 71, 87',
    secondary: '255, 130, 90',
    glowAlpha: 0.22,
    label: 'CONTAINMENT BREACH',
  },
});

const CARDINAL_LABELS = Object.freeze([
  { angle: -Math.PI / 2, text: '000°' },
  { angle: 0, text: '090°' },
  { angle: Math.PI / 2, text: '180°' },
  { angle: Math.PI, text: '270°' },
]);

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
  }

  /**
   * Render a single frame of the cyclotron containment chamber.
   * @param {object} frameState
   * @param {string} frameState.state Current FSM state.
   * @param {object} frameState.world World state object.
   * @param {number} frameState.dt Frame delta time in seconds.
   * @param {number} frameState.stateElapsed Elapsed time in current state.
   * @param {boolean} frameState.reducedMotion Whether reduced motion is active.
   */
  render({ state, world, dt, stateElapsed, reducedMotion }) {
    const ctx = this.ctx;
    const { width, height } = this;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minDim = Math.min(width, height);
    const outerRadius = Math.max(90, minDim * 0.4);
    const palette = STATE_PALETTES[state] || STATE_PALETTES.MENU;

    // Advance slow ambient rotation when motion is permitted
    if (!reducedMotion) {
      const speed = state === 'PLAYING' ? 0.14 : state === 'GAME_OVER' ? 0.03 : 0.065;
      this.ambientAngle = (this.ambientAngle + dt * speed) % (Math.PI * 2);
    }

    const pulse = reducedMotion ? 0.65 : 0.5 + 0.5 * Math.sin(stateElapsed * (state === 'GAME_OVER' ? 4.4 : 1.7));

    // 1. Background chamber fill & radial ambient light
    ctx.fillStyle = '#070a0d';
    ctx.fillRect(0, 0, width, height);

    const bgGrad = ctx.createRadialGradient(cx, cy, outerRadius * 0.1, cx, cy, Math.max(width, height) * 0.62);
    bgGrad.addColorStop(0, `rgba(${palette.primary}, ${(palette.glowAlpha * (0.65 + pulse * 0.35)).toFixed(3)})`);
    bgGrad.addColorStop(0.45, 'rgba(13, 22, 31, 0.52)');
    bgGrad.addColorStop(1, 'rgba(7, 10, 13, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // 2. Subtle engineering blueprint grid
    this._drawBackgroundGrid(ctx, width, height, cx, cy);

    // 3. Concentric machined containment rings
    ctx.save();
    ctx.translate(cx, cy);

    // Outer recessed casing ring
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius * 1.07, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(39, 55, 71, 0.55)';
    ctx.lineWidth = Math.max(1, outerRadius * 0.015);
    ctx.stroke();

    // Primary containment track
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${palette.primary}, 0.28)`;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner track wall
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius * 0.72, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(60, 86, 110, 0.48)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Core chamber ring
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius * 0.36, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${palette.secondary}, 0.32)`;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Subtle track channel fill
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius * 0.86, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(18, 28, 38, 0.72)';
    ctx.lineWidth = outerRadius * 0.24;
    ctx.stroke();

    // Radial crosshairs
    ctx.strokeStyle = 'rgba(60, 86, 110, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-outerRadius * 1.18, 0);
    ctx.lineTo(outerRadius * 1.18, 0);
    ctx.moveTo(0, -outerRadius * 1.18);
    ctx.lineTo(0, outerRadius * 1.18);
    ctx.stroke();

    // Graduated angular tick marks
    this._drawTickRing(ctx, outerRadius, palette.primary);

    // Rotating segmented alignment arcs
    this._drawAlignmentArcs(ctx, outerRadius, palette.primary, palette.secondary, pulse);

    // Cardinal degree readouts
    this._drawCardinalLabels(ctx, outerRadius * 1.14);

    // Phase 1 active chamber center reticle (only unobstructed during PLAYING)
    if (state === 'PLAYING') {
      this._drawCoreReticle(ctx, outerRadius, palette.primary, world.cycleTime, pulse);
    } else {
      this._drawStandbyCore(ctx, outerRadius * 0.2, palette.primary, pulse);
    }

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

  _drawTickRing(ctx, outerRadius, primaryRgb) {
    const tickCount = 72;
    for (let i = 0; i < tickCount; i += 1) {
      const angle = (i / tickCount) * Math.PI * 2;
      const isMajor = i % 6 === 0;
      const isMid = i % 3 === 0;
      const rIn = outerRadius * (isMajor ? 0.915 : isMid ? 0.945 : 0.968);
      const rOut = outerRadius * 0.995;

      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * rIn, Math.sin(angle) * rIn);
      ctx.lineTo(Math.cos(angle) * rOut, Math.sin(angle) * rOut);
      ctx.strokeStyle = isMajor
        ? `rgba(${primaryRgb}, 0.55)`
        : 'rgba(90, 112, 133, 0.32)';
      ctx.lineWidth = isMajor ? 1.5 : 1;
      ctx.stroke();
    }
  }

  _drawAlignmentArcs(ctx, outerRadius, primaryRgb, secondaryRgb, pulse) {
    ctx.save();
    ctx.rotate(this.ambientAngle);

    ctx.strokeStyle = `rgba(${primaryRgb}, ${(0.42 + pulse * 0.25).toFixed(3)})`;
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 4; i += 1) {
      const start = i * (Math.PI / 2) + 0.14;
      const end = start + 0.42;
      ctx.beginPath();
      ctx.arc(0, 0, outerRadius * 0.86, start, end);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.rotate(-this.ambientAngle * 1.35);
    ctx.strokeStyle = `rgba(${secondaryRgb}, 0.34)`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 12]);
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius * 0.54, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  _drawCardinalLabels(ctx, radius) {
    ctx.font = '600 10px "Cascadia Mono", "Consolas", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(142, 164, 184, 0.58)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const label of CARDINAL_LABELS) {
      const x = Math.cos(label.angle) * radius;
      const y = Math.sin(label.angle) * radius;
      ctx.fillText(label.text, x, y);
    }
  }

  _drawStandbyCore(ctx, radius, primaryRgb, pulse) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${primaryRgb}, ${(0.06 + pulse * 0.06).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${primaryRgb}, 0.45)`;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  _drawCoreReticle(ctx, outerRadius, primaryRgb, cycleTime, pulse) {
    const coreR = outerRadius * 0.19;

    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${primaryRgb}, ${(0.08 + pulse * 0.07).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${primaryRgb}, 0.72)`;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Small phase diagnostic stamps inside the core
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 12px "Cascadia Mono", "Consolas", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(230, 239, 246, 0.92)';
    ctx.fillText('RING ACTIVE', 0, -9);

    ctx.font = '500 10px "Cascadia Mono", "Consolas", ui-monospace, monospace';
    ctx.fillStyle = `rgba(${primaryRgb}, 0.85)`;
    ctx.fillText(`T+${cycleTime.toFixed(1)}S`, 0, 9);
  }
}
