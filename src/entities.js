/**
 * G1135 — Isotope Bellows
 * Entity models, cyclotron ring topology, and polar coordinate utilities.
 *
 * Angle convention:
 * - Internal math angles (`angleRad`) use standard Canvas radians [0, 2π),
 *   where 0 rad points East (+X) and increases clockwise.
 * - Cyclotron bearings (`bearingDeg`) use compass degrees [0, 360),
 *   where 0° points North (-Y / 12 o'clock) and increases clockwise.
 */

import {
  HAZARD_CONSTANTS,
  THERMAL_CONSTANTS,
  applyHalfLifeDecay,
  clamp,
  createAmbientCycleState,
  createStabilizationState,
  integrateTemperature,
} from './physics.js';

export const TWO_PI = Math.PI * 2;
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

/**
 * Default concentric ring lane definitions (fractions of `outerRadius`).
 * Kept separated by machined bulkhead gaps so conduits and flanges read cleanly.
 */
export const DEFAULT_RING_LANES = Object.freeze([
  Object.freeze({
    index: 0,
    id: 'hearth',
    code: 'L0',
    label: 'HEARTH',
    radiusNorm: 0.43,
    widthNorm: 0.145,
    accentRgb: '255, 148, 66',
  }),
  Object.freeze({
    index: 1,
    id: 'flow',
    code: 'L1',
    label: 'FLOW',
    radiusNorm: 0.67,
    widthNorm: 0.155,
    accentRgb: '57, 208, 255',
  }),
  Object.freeze({
    index: 2,
    id: 'bellows',
    code: 'L2',
    label: 'BELLOWS',
    radiusNorm: 0.91,
    widthNorm: 0.135,
    accentRgb: '138, 198, 232',
  }),
]);

export const DEFAULT_CORE_RADIUS_NORM = 0.24;
export const DEFAULT_SNAP_STEP_DEG = 15;
export const DEFAULT_SECTOR_COUNT = 12;

/**
 * Normalize an angle in radians into [0, 2π).
 * @param {number} angleRad
 * @returns {number}
 */
export function normalizeAngle(angleRad) {
  const mod = angleRad % TWO_PI;
  return mod < 0 ? mod + TWO_PI : mod;
}

/**
 * Normalize an angle in degrees into [0, 360).
 * @param {number} deg
 * @returns {number}
 */
export function normalizeDegrees(deg) {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

/**
 * Convert a cyclotron bearing (0° = top, clockwise) to Canvas radians.
 * @param {number} bearingDeg
 * @returns {number}
 */
export function bearingDegToRad(bearingDeg) {
  return normalizeAngle((bearingDeg - 90) * DEG_TO_RAD);
}

/**
 * Convert Canvas radians to cyclotron bearing degrees [0, 360).
 * @param {number} angleRad
 * @returns {number}
 */
export function radToBearingDeg(angleRad) {
  return normalizeDegrees(angleRad * RAD_TO_DEG + 90);
}

/**
 * Signed shortest angular distance from `fromRad` to `toRad` in [-π, π].
 * @param {number} fromRad
 * @param {number} toRad
 * @returns {number}
 */
export function angularDistance(fromRad, toRad) {
  let diff = (toRad - fromRad) % TWO_PI;
  if (diff > Math.PI) diff -= TWO_PI;
  if (diff < -Math.PI) diff += TWO_PI;
  return diff;
}

/**
 * Compute responsive pixel metrics for the cyclotron containment ring.
 * @param {number} width Logical viewport width in CSS pixels.
 * @param {number} height Logical viewport height in CSS pixels.
 * @param {number} [coreRadiusNorm=DEFAULT_CORE_RADIUS_NORM]
 */
export function computeRingMetrics(width, height, coreRadiusNorm = DEFAULT_CORE_RADIUS_NORM) {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const minDim = Math.min(width, height);
  // Reserve headroom around the ring for outer casing, bellows pressure arcs, and bearing labels
  const outerRadius = Math.max(92, minDim * 0.39);
  return {
    width,
    height,
    cx,
    cy,
    outerRadius,
    casingRadius: outerRadius * 1.045,
    labelRadius: outerRadius * 1.17,
    coreRadiusNorm,
    coreRadiusPx: outerRadius * coreRadiusNorm,
  };
}

/**
 * Build a validated ring topology object from a level config.
 * @param {object | null} levelRingConfig
 */
export function createRingGeometry(levelRingConfig = null) {
  const lanes = (levelRingConfig?.lanes || DEFAULT_RING_LANES).map((lane, idx) => ({
    index: idx,
    id: lane.id,
    code: lane.code,
    label: lane.label,
    radiusNorm: lane.radiusNorm,
    widthNorm: lane.widthNorm,
    innerNorm: lane.radiusNorm - lane.widthNorm * 0.5,
    outerNorm: lane.radiusNorm + lane.widthNorm * 0.5,
    accentRgb: lane.accentRgb,
  }));

  const maxLaneIdx = Math.max(0, lanes.length - 1);
  const rawConduits = levelRingConfig?.conduits || [];
  const conduits = rawConduits.map((conduit, idx) => {
    const startLane = Math.max(0, Math.min(conduit.startLane ?? 0, maxLaneIdx));
    const endLane = Math.max(startLane, Math.min(conduit.endLane ?? maxLaneIdx, maxLaneIdx));
    const bearingDeg = normalizeDegrees(conduit.bearingDeg);
    return {
      id: conduit.id || `conduit-${idx}`,
      bearingDeg,
      angleRad: bearingDegToRad(bearingDeg),
      startLane,
      endLane,
      connectsCore: Boolean(conduit.connectsCore),
      kind: conduit.kind === 'primary' ? 'primary' : 'secondary',
    };
  });

  return {
    coreRadiusNorm: levelRingConfig?.coreRadiusNorm ?? DEFAULT_CORE_RADIUS_NORM,
    sectorCount: levelRingConfig?.sectorCount ?? DEFAULT_SECTOR_COUNT,
    snapStepDeg: levelRingConfig?.snapStepDeg ?? DEFAULT_SNAP_STEP_DEG,
    lanes,
    conduits,
  };
}

/**
 * Convert normalized polar coordinates to logical Canvas Cartesian coordinates.
 * @param {object} metrics Output of `computeRingMetrics`.
 * @param {number} radiusNorm Radius as a fraction of `metrics.outerRadius`.
 * @param {number} angleRad Canvas angle in radians.
 */
export function polarToCartesian(metrics, radiusNorm, angleRad) {
  const r = radiusNorm * metrics.outerRadius;
  return {
    x: metrics.cx + Math.cos(angleRad) * r,
    y: metrics.cy + Math.sin(angleRad) * r,
  };
}

/**
 * Convert logical Canvas Cartesian coordinates into cyclotron polar coordinates.
 * @param {object} metrics Output of `computeRingMetrics`.
 * @param {number} x Logical CSS X coordinate.
 * @param {number} y Logical CSS Y coordinate.
 */
export function cartesianToPolar(metrics, x, y) {
  const dx = x - metrics.cx;
  const dy = y - metrics.cy;
  const radiusPx = Math.hypot(dx, dy);
  const angleRad = normalizeAngle(Math.atan2(dy, dx));
  return {
    radiusPx,
    radiusNorm: metrics.outerRadius > 0 ? radiusPx / metrics.outerRadius : 0,
    angleRad,
    bearingDeg: radToBearingDeg(angleRad),
  };
}

/**
 * Retrieve a lane definition by index.
 * @param {object} ring
 * @param {number} index
 */
export function getLaneByIndex(ring, index) {
  return ring.lanes[index] || null;
}

/**
 * Retrieve a lane definition by string id (e.g. 'hearth', 'flow', 'bellows').
 * @param {object} ring
 * @param {string} id
 */
export function getLaneById(ring, id) {
  return ring.lanes.find((lane) => lane.id === id) || null;
}

/**
 * Find the concentric lane whose centerline is closest to `radiusNorm`.
 * @param {object} ring
 * @param {number} radiusNorm
 */
export function getNearestLane(ring, radiusNorm) {
  let bestLane = ring.lanes[0];
  let bestDist = Infinity;

  for (const lane of ring.lanes) {
    const dist = Math.abs(radiusNorm - lane.radiusNorm);
    if (dist < bestDist) {
      bestDist = dist;
      bestLane = lane;
    }
  }

  return {
    lane: bestLane,
    index: bestLane.index,
    distanceNorm: bestDist,
  };
}

/**
 * Snap a Canvas angle in radians to the nearest bearing step in degrees.
 * @param {number} angleRad
 * @param {number} [stepDeg=DEFAULT_SNAP_STEP_DEG]
 */
export function snapAngleToStep(angleRad, stepDeg = DEFAULT_SNAP_STEP_DEG) {
  const bearing = radToBearingDeg(angleRad);
  const slotCount = Math.max(1, Math.round(360 / stepDeg));
  const rawSlot = Math.round(bearing / stepDeg);
  const slotIndex = ((rawSlot % slotCount) + slotCount) % slotCount;
  const snappedBearing = normalizeDegrees(slotIndex * stepDeg);

  return {
    slotIndex,
    bearingDeg: snappedBearing,
    angleRad: bearingDegToRad(snappedBearing),
  };
}

/**
 * Snap arbitrary screen coordinates onto the nearest containment ring lane and angular slot.
 * @param {object} metrics Output of `computeRingMetrics`.
 * @param {object} ring Output of `createRingGeometry`.
 * @param {number} x Logical CSS X coordinate.
 * @param {number} y Logical CSS Y coordinate.
 * @param {object} [options]
 * @param {boolean} [options.conduitsOnly=false] Restrict angular snap to conduit ports touching the lane.
 * @param {number} [options.stepDeg] Override angular snap increment in degrees.
 */
export function snapToRingGrid(metrics, ring, x, y, options = {}) {
  const polar = cartesianToPolar(metrics, x, y);
  const minTrackNorm = ring.coreRadiusNorm + 0.03;
  const maxTrackNorm = ring.lanes[ring.lanes.length - 1].outerNorm + 0.08;
  const inBounds = polar.radiusNorm >= minTrackNorm && polar.radiusNorm <= maxTrackNorm;

  const { lane, index: laneIndex, distanceNorm } = getNearestLane(ring, polar.radiusNorm);

  let snappedBearing;
  let snappedAngleRad;
  let slotIndex = -1;
  let onConduit = false;

  if (options.conduitsOnly) {
    const eligible = ring.conduits.filter(
      (c) => laneIndex >= c.startLane && laneIndex <= c.endLane,
    );
    let bestConduit = null;
    let bestAbsDiff = Infinity;

    for (const conduit of eligible) {
      const absDiff = Math.abs(angularDistance(polar.angleRad, conduit.angleRad));
      if (absDiff < bestAbsDiff) {
        bestAbsDiff = absDiff;
        bestConduit = conduit;
      }
    }

    if (bestConduit) {
      snappedBearing = bestConduit.bearingDeg;
      snappedAngleRad = bestConduit.angleRad;
      onConduit = true;
    }
  }

  if (snappedAngleRad === undefined) {
    const stepDeg = options.stepDeg ?? ring.snapStepDeg;
    const snapped = snapAngleToStep(polar.angleRad, stepDeg);
    snappedBearing = snapped.bearingDeg;
    snappedAngleRad = snapped.angleRad;
    slotIndex = snapped.slotIndex;
    onConduit = ring.conduits.some(
      (c) =>
        laneIndex >= c.startLane &&
        laneIndex <= c.endLane &&
        Math.abs(angularDistance(snappedAngleRad, c.angleRad)) < 0.001,
    );
  }

  const pos = polarToCartesian(metrics, lane.radiusNorm, snappedAngleRad);

  return {
    laneIndex,
    laneId: lane.id,
    laneCode: lane.code,
    laneLabel: lane.label,
    radiusNorm: lane.radiusNorm,
    angleRad: snappedAngleRad,
    bearingDeg: snappedBearing,
    slotIndex,
    onConduit,
    distanceNorm,
    inBounds,
    x: pos.x,
    y: pos.y,
    rawRadiusNorm: polar.radiusNorm,
    rawAngleRad: polar.angleRad,
  };
}

/**
 * Compute pixel arc length between two angles on a normalized ring radius.
 * @param {object} metrics
 * @param {number} radiusNorm
 * @param {number} fromRad
 * @param {number} toRad
 * @returns {number} Unsigned pixel arc length along the shortest path.
 */
export function getArcLengthPx(metrics, radiusNorm, fromRad, toRad) {
  return Math.abs(angularDistance(fromRad, toRad)) * radiusNorm * metrics.outerRadius;
}

/**
 * Half-life bellows rig mounted on a concentric cyclotron ring lane.
 *
 * Compressing the air bladder expels stored volume into pressure spikes;
 * passive holding at full compression stops expelling air while pressure
 * decays exponentially according to P(t) = P_0 * (0.5)^(t / t_{1/2}).
 */
export class Bellows {
  /**
   * @param {object} config
   * @param {string} config.id Unique rig identifier (e.g. 'B1').
   * @param {number} [config.keyIndex] Keyboard binding slot (1–6).
   * @param {object} ring Validated ring geometry from `createRingGeometry`.
   * @param {number} [config.laneIndex=2] Ring lane index (defaults to outer L2:BELLOWS).
   * @param {number} config.bearingDeg Mount bearing in degrees [0, 360).
   * @param {number} [config.maxVolume=1] Normalized air bladder capacity.
   * @param {number} [config.maxPressure=100] Maximum internal chamber pressure.
   * @param {number} [config.halfLifeSec=2.2] Pressure half-life t_{1/2} in seconds.
   * @param {number} [config.intakeRate=0.62] Refill rate (volume/sec) when releasing.
   * @param {number} [config.compressionSpeed=4.8] Piston compression stroke speed (1/sec).
   * @param {number} [config.releaseSpeed=3.4] Piston spring-return speed (1/sec).
   * @param {number} [config.pressurePerVolume=62] Pressure impulse added per unit expelled volume.
   * @param {number} [config.nozzleOffsetDeg=0] Initial gimbal offset relative to inward radial.
   * @param {number} [config.maxNozzleOffsetDeg=45] Maximum +/- nozzle swivel in degrees.
   * @param {number} [config.nozzleSlewDegPerSec=260] Nozzle rotation smoothing rate.
   * @param {number} [config.expulsionRatio=0.88] Fraction of bladder capacity expelled per full stroke.
   */
  constructor(config, ring) {
    const laneIdx = clamp(config.laneIndex ?? ring.lanes.length - 1, 0, ring.lanes.length - 1);
    const lane = ring.lanes[laneIdx];

    this.id = config.id;
    this.keyIndex = config.keyIndex ?? null;
    this.profileLabel = config.profileLabel ?? null;
    this.laneIndex = lane.index;
    this.laneId = lane.id;
    this.laneCode = lane.code;
    this.laneWidthNorm = lane.widthNorm;
    this.radiusNorm = lane.radiusNorm;
    this.bearingDeg = normalizeDegrees(config.bearingDeg ?? 0);
    this.angleRad = bearingDegToRad(this.bearingDeg);
    this.inwardAngleRad = normalizeAngle(this.angleRad + Math.PI);

    // Bladder volume & mechanical stroke parameters
    this.maxVolume = Math.max(0.1, config.maxVolume ?? 1.0);
    this.volume = this.maxVolume;
    this.compression = 0;
    this.intakeRate = Math.max(0.05, config.intakeRate ?? 0.62);
    this.compressionSpeed = Math.max(0.5, config.compressionSpeed ?? 4.8);
    this.releaseSpeed = Math.max(0.5, config.releaseSpeed ?? 3.4);
    this.expulsionRatio = clamp(config.expulsionRatio ?? 0.88, 0.1, 1.0);

    // Half-life pressure parameters
    this.maxPressure = Math.max(1, config.maxPressure ?? 100);
    this.pressure = 0;
    this.halfLifeSec = Math.max(0.25, config.halfLifeSec ?? 2.2);
    this.pressurePerVolume = Math.max(1, config.pressurePerVolume ?? 62);
    this.decayAgeSec = 0;
    this.lastOutputFlow = 0;
    this.strokePulse = 0;

    // Input state
    this.isPointerHeld = false;
    this.heldKeys = new Set();
    this.clickPulseTimer = 0;
    this.rotationInput = 0; // -1 CCW (Q/A), 0 idle, +1 CW (E/D)
    this.isSelected = false;
    this.isHovered = false;
    this.isDraggingNozzle = false;

    // Nozzle gimbal alignment (0° points straight toward core along radial conduit)
    this.maxNozzleOffsetDeg = clamp(config.maxNozzleOffsetDeg ?? 45, 0, 75);
    const initialOffset = clamp(config.nozzleOffsetDeg ?? 0, -this.maxNozzleOffsetDeg, this.maxNozzleOffsetDeg);
    this.nozzleOffsetDeg = initialOffset;
    this.nozzleTargetOffsetDeg = initialOffset;
    this.nozzleSlewDegPerSec = Math.max(30, config.nozzleSlewDegPerSec ?? 260);
    this.keyboardRotateSpeedDeg = Math.max(20, config.keyboardRotateSpeedDeg ?? 115);
    this.nozzleAngleRad = normalizeAngle(this.inwardAngleRad + initialOffset * DEG_TO_RAD);
  }

  /**
   * True when actively driven by mouse hold, keyboard hold, or tap impulse.
   * @returns {boolean}
   */
  isCompressing() {
    return this.isPointerHeld || this.heldKeys.size > 0 || this.clickPulseTimer > 0;
  }

  /**
   * Set pointer hold compression state.
   * @param {boolean} active
   */
  setPointerHeld(active) {
    this.isPointerHeld = Boolean(active);
  }

  /**
   * Track a held keyboard binding identifier (e.g. 'Digit1', 'Space').
   * @param {string} code
   * @param {boolean} active
   */
  setKeyHeld(code, active) {
    if (active) {
      this.heldKeys.add(code);
    } else {
      this.heldKeys.delete(code);
    }
  }

  /**
   * Immediately release all active holds (e.g. on blur, visibility loss, or reset).
   */
  releaseAllInputs() {
    this.isPointerHeld = false;
    this.heldKeys.clear();
    this.clickPulseTimer = 0;
    this.rotationInput = 0;
    this.isDraggingNozzle = false;
  }

  /**
   * Set continuous keyboard gimbal rotation direction (-1 CCW, 0 idle, +1 CW).
   * @param {number} direction
   */
  setRotationInput(direction) {
    if (!Number.isFinite(direction) || direction === 0) {
      this.rotationInput = 0;
      return;
    }
    this.rotationInput = direction < 0 ? -1 : 1;
  }

  /**
   * True when nozzle angle is actively being adjusted by drag or keyboard.
   * @returns {boolean}
   */
  isAiming() {
    return this.isDraggingNozzle || this.rotationInput !== 0;
  }

  /**
   * Queue a crisp compression stroke pulse for quick mouse clicks or key taps.
   * @param {number} [durationSec=0.16]
   */
  triggerClickPulse(durationSec = 0.16) {
    this.clickPulseTimer = Math.max(this.clickPulseTimer, Math.max(0, durationSec));
  }

  /**
   * Set target nozzle gimbal offset in degrees relative to inward radial.
   * @param {number} offsetDeg
   */
  setNozzleTargetOffsetDeg(offsetDeg) {
    this.nozzleTargetOffsetDeg = clamp(
      offsetDeg,
      -this.maxNozzleOffsetDeg,
      this.maxNozzleOffsetDeg,
    );
  }

  /**
   * Snap nozzle offset immediately (used by tests or scripted setups).
   * @param {number} offsetDeg
   */
  setNozzleOffsetDeg(offsetDeg) {
    const clamped = clamp(offsetDeg, -this.maxNozzleOffsetDeg, this.maxNozzleOffsetDeg);
    this.nozzleOffsetDeg = clamped;
    this.nozzleTargetOffsetDeg = clamped;
    this.nozzleAngleRad = normalizeAngle(this.inwardAngleRad + clamped * DEG_TO_RAD);
  }

  /**
   * Aim the gimbal nozzle toward a logical Canvas point `(x, y)`, clamped to
   * the bellows' mechanical swivel limits around its inward radial axis.
   * @param {object} metrics Output of `computeRingMetrics`.
   * @param {number} x Logical CSS X coordinate.
   * @param {number} y Logical CSS Y coordinate.
   */
  aimNozzleTowardPoint(metrics, x, y) {
    const pos = this.getWorldPosition(metrics);
    const dx = x - pos.x;
    const dy = y - pos.y;
    if (Math.hypot(dx, dy) < 1e-3) return;

    const aimAngle = normalizeAngle(Math.atan2(dy, dx));
    const signedOffsetDeg = angularDistance(this.inwardAngleRad, aimAngle) * RAD_TO_DEG;
    // Ignore extreme back-side drags to avoid ±max flip-flopping behind the mount
    if (Math.abs(signedOffsetDeg) > 125) return;
    this.setNozzleTargetOffsetDeg(signedOffsetDeg);
  }

  /**
   * Check whether the nozzle points within tolerance of a target world angle.
   * @param {number} targetAngleRad
   * @param {number} [toleranceDeg=8]
   * @returns {boolean}
   */
  isNozzleAlignedWithAngle(targetAngleRad, toleranceDeg = 8) {
    return Math.abs(angularDistance(this.nozzleAngleRad, targetAngleRad)) <= toleranceDeg * DEG_TO_RAD;
  }

  /**
   * Advance compression mechanics, bladder intake refill, nozzle slew,
   * and exact exponential half-life pressure decay.
   * @param {number} dt Fixed delta time in seconds.
   */
  step(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;

    if (this.clickPulseTimer > 0) {
      this.clickPulseTimer = Math.max(0, this.clickPulseTimer - dt);
    }

    const compressing = this.isCompressing();
    let expelledVolume = 0;

    if (compressing) {
      const prevCompression = this.compression;
      this.compression = Math.min(1, this.compression + this.compressionSpeed * dt);
      const deltaStroke = this.compression - prevCompression;

      // Only active piston travel expels air; holding at full compression stops output
      if (deltaStroke > 0 && this.volume > 0) {
        const requested = deltaStroke * this.maxVolume * this.expulsionRatio;
        expelledVolume = Math.min(this.volume, requested);
        this.volume = Math.max(0, this.volume - expelledVolume);

        const pressureGain = expelledVolume * this.pressurePerVolume;
        this.pressure = clamp(this.pressure + pressureGain, 0, this.maxPressure);
        this.decayAgeSec = 0;
        this.strokePulse = Math.min(1, this.strokePulse + deltaStroke * 2.4);
      } else {
        this.decayAgeSec += dt;
      }
    } else {
      // Spring return opens piston and draws fresh air back into the bladder
      this.compression = Math.max(0, this.compression - this.releaseSpeed * dt);
      this.volume = Math.min(this.maxVolume, this.volume + this.intakeRate * dt);
      this.decayAgeSec += dt;
    }

    // Exponential half-life decay applies continuously: P(t) = P_0 * 0.5^(t / t_{1/2})
    this.pressure = applyHalfLifeDecay(this.pressure, dt, this.halfLifeSec);
    if (this.pressure < 0.05) {
      this.pressure = 0;
      this.decayAgeSec = 0;
    }

    // Smooth visual pulse & instantaneous flow readout
    this.lastOutputFlow = expelledVolume / dt;
    this.strokePulse = applyHalfLifeDecay(this.strokePulse, dt, 0.14);
    if (this.strokePulse < 0.01) this.strokePulse = 0;

    // Apply continuous keyboard rotation before slewing nozzle smoothly
    if (this.rotationInput !== 0) {
      this.setNozzleTargetOffsetDeg(
        this.nozzleTargetOffsetDeg + this.rotationInput * this.keyboardRotateSpeedDeg * dt,
      );
    }

    // Slew nozzle angle cleanly toward target gimbal offset
    const offsetDelta = this.nozzleTargetOffsetDeg - this.nozzleOffsetDeg;
    if (Math.abs(offsetDelta) > 0.05) {
      const maxStep = this.nozzleSlewDegPerSec * dt;
      this.nozzleOffsetDeg += clamp(offsetDelta, -maxStep, maxStep);
    } else {
      this.nozzleOffsetDeg = this.nozzleTargetOffsetDeg;
    }
    this.nozzleAngleRad = normalizeAngle(this.inwardAngleRad + this.nozzleOffsetDeg * DEG_TO_RAD);
  }

  /**
   * Normalized pressure ratio [0, 1].
   */
  getPressureRatio() {
    return clamp(this.pressure / this.maxPressure, 0, 1);
  }

  /**
   * Normalized bladder fill ratio [0, 1].
   */
  getVolumeRatio() {
    return clamp(this.volume / this.maxVolume, 0, 1);
  }

  /**
   * Predict remaining pressure after `seconds` with no additional pumping.
   * @param {number} seconds
   * @returns {number}
   */
  getPredictedPressureAfter(seconds) {
    return applyHalfLifeDecay(this.pressure, seconds, this.halfLifeSec);
  }

  /**
   * Logical Canvas mount position on the cyclotron ring lane.
   * @param {object} metrics Output of `computeRingMetrics`.
   */
  getWorldPosition(metrics) {
    return polarToCartesian(metrics, this.radiusNorm, this.angleRad);
  }

  /**
   * Logical Canvas radius used for rendering & hit testing.
   * @param {object} metrics
   * @returns {number}
   */
  getHitRadiusPx(metrics) {
    return Math.max(18, this.laneWidthNorm * metrics.outerRadius * 0.62);
  }

  /**
   * Test whether logical Canvas coordinates hit this bellows rig.
   * @param {object} metrics
   * @param {number} x
   * @param {number} y
   * @param {number} [extraMarginPx=8]
   * @returns {boolean}
   */
  hitTest(metrics, x, y, extraMarginPx = 8) {
    const pos = this.getWorldPosition(metrics);
    const hitR = this.getHitRadiusPx(metrics) + extraMarginPx;
    return Math.hypot(x - pos.x, y - pos.y) <= hitR;
  }

  /**
   * Return a plain diagnostic snapshot for HUD telemetry.
   */
  getSnapshot() {
    return {
      id: this.id,
      keyIndex: this.keyIndex,
      bearingDeg: this.bearingDeg,
      pressure: this.pressure,
      pressureRatio: this.getPressureRatio(),
      volume: this.volume,
      volumeRatio: this.getVolumeRatio(),
      compression: this.compression,
      halfLifeSec: this.halfLifeSec,
      nozzleOffsetDeg: this.nozzleOffsetDeg,
      decayAgeSec: this.decayAgeSec,
      isCompressing: this.isCompressing(),
    };
  }
}

/**
 * Volatile isotope hearth mounted on an inner cyclotron ring lane.
 *
 * Receives pressurized thermal airflow from aligned bellows nozzles and
 * exchanges heat with the ambient chamber temperature according to its
 * thermal inertia (mass) and Newton cooling coefficient.
 */
export class Hearth {
  /**
   * @param {object} config
   * @param {string} config.id Unique hearth identifier (e.g. 'H1').
   * @param {object} ring Validated ring geometry from `createRingGeometry`.
   * @param {number} [config.laneIndex=0] Ring lane index (defaults to L0:HEARTH).
   * @param {number} config.bearingDeg Mount bearing in degrees [0, 360).
   * @param {string[]} [config.linkedBellowsIds=[]] Primary linked conduit bellows IDs.
   * @param {number} [config.initialTemp=580] Starting temperature (°K).
   * @param {number} [config.minTemp=0] Flameout floor (°K).
   * @param {number} [config.maxTemp=1000] Critical overload ceiling (°K).
   * @param {number} [config.safeMin=480] Lower safe target band (°K).
   * @param {number} [config.safeMax=720] Upper safe target band (°K).
   * @param {number} [config.thermalMass=1.15] Thermal inertia C (> 0).
   * @param {number} [config.coolingCoeff=0.22] Newton cooling coefficient k_cool (1/s).
   * @param {number} [config.absorbCoeff=1.0] Heat absorption multiplier.
   */
  constructor(config, ring) {
    const laneIdx = clamp(config.laneIndex ?? 0, 0, ring.lanes.length - 1);
    const lane = ring.lanes[laneIdx];

    this.id = config.id;
    this.laneIndex = lane.index;
    this.laneId = lane.id;
    this.laneCode = lane.code;
    this.laneWidthNorm = lane.widthNorm;
    this.radiusNorm = lane.radiusNorm;
    this.bearingDeg = normalizeDegrees(config.bearingDeg ?? 0);
    this.angleRad = bearingDegToRad(this.bearingDeg);
    this.linkedBellowsIds = Array.isArray(config.linkedBellowsIds)
      ? [...config.linkedBellowsIds]
      : [];

    // Thermal limits & target band
    this.minTemp = config.minTemp ?? THERMAL_CONSTANTS.MIN_TEMP;
    this.maxTemp = Math.max(this.minTemp + 1, config.maxTemp ?? THERMAL_CONSTANTS.MAX_TEMP);
    this.safeMin = clamp(config.safeMin ?? THERMAL_CONSTANTS.SAFE_MIN_DEFAULT, this.minTemp, this.maxTemp);
    this.safeMax = clamp(config.safeMax ?? THERMAL_CONSTANTS.SAFE_MAX_DEFAULT, this.safeMin, this.maxTemp);
    this.temp = clamp(config.initialTemp ?? THERMAL_CONSTANTS.INITIAL_TEMP_DEFAULT, this.minTemp, this.maxTemp);

    // Thermal inertia & exchange parameters
    this.thermalMass = Math.max(0.1, config.thermalMass ?? THERMAL_CONSTANTS.DEFAULT_THERMAL_MASS);
    this.coolingCoeff = Math.max(0, config.coolingCoeff ?? THERMAL_CONSTANTS.DEFAULT_COOLING_COEFF);
    this.absorbCoeff = Math.max(0.1, config.absorbCoeff ?? 1.0);

    // Per-step thermodynamic accumulators
    this.incomingHeatRate = 0;
    this.coupledHeatRate = 0;
    this.incomingFlowRate = 0;
    this.heatRateNet = 0;
    this.activeSources = [];
    this.isHovered = false;
  }

  /**
   * Clear per-step heat transfer accumulators before routing bellows airflow.
   */
  beginThermalStep() {
    this.incomingHeatRate = 0;
    this.coupledHeatRate = 0;
    this.incomingFlowRate = 0;
    this.activeSources.length = 0;
  }

  /**
   * Accumulate heat transfer from one aligned bellows nozzle.
   * @param {number} heatRate Heat flux Q (°K / s).
   * @param {number} flowStrength Normalized visual stream strength [0, 1].
   * @param {string} sourceId Bellows ID.
   */
  addHeatInput(heatRate, flowStrength, sourceId) {
    if (!Number.isFinite(heatRate) || heatRate <= 0) return;
    this.incomingHeatRate += heatRate;
    this.incomingFlowRate = Math.min(1, this.incomingFlowRate + Math.max(0, flowStrength));
    if (sourceId && !this.activeSources.includes(sourceId)) {
      this.activeSources.push(sourceId);
    }
  }

  /**
   * Accumulate secondary bleed heat received through a thermal bridge coupler pipe.
   * @param {number} heatRate Bled heat flux (°K / s).
   * @param {number} flowStrength Normalized visual strength [0, 1].
   * @param {string} sourceHearthId Upstream hearth ID.
   */
  addCoupledHeat(heatRate, flowStrength, sourceHearthId) {
    if (!Number.isFinite(heatRate) || heatRate <= 0) return;
    this.coupledHeatRate += heatRate;
    this.incomingHeatRate += heatRate;
    this.incomingFlowRate = Math.min(1, this.incomingFlowRate + Math.max(0, flowStrength) * 0.65);
    const label = `COUPLE:${sourceHearthId}`;
    if (sourceHearthId && !this.activeSources.includes(label)) {
      this.activeSources.push(label);
    }
  }

  /**
   * Integrate hearth temperature for one fixed timestep.
   * @param {number} dt Fixed timestep in seconds.
   * @param {number} ambientTemp Ambient chamber temperature (°K).
   */
  step(dt, ambientTemp) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const prevTemp = this.temp;
    this.temp = integrateTemperature(
      prevTemp,
      this.incomingHeatRate,
      ambientTemp,
      this.coolingCoeff,
      this.thermalMass,
      dt,
      this.minTemp,
      this.maxTemp,
    );
    this.heatRateNet = (this.temp - prevTemp) / dt;
  }

  /**
   * Normalized current temperature [0, 1].
   */
  getTempRatio() {
    return clamp((this.temp - this.minTemp) / (this.maxTemp - this.minTemp), 0, 1);
  }

  /**
   * Normalized safe band bounds [0, 1].
   */
  getSafeRangeRatios() {
    const span = this.maxTemp - this.minTemp;
    return {
      min: clamp((this.safeMin - this.minTemp) / span, 0, 1),
      max: clamp((this.safeMax - this.minTemp) / span, 0, 1),
    };
  }

  isInSafeZone() {
    return this.temp >= this.safeMin && this.temp <= this.safeMax;
  }

  isUnderheated() {
    return this.temp < this.safeMin;
  }

  isOverheated() {
    return this.temp > this.safeMax;
  }

  isFlameout() {
    return this.temp <= this.minTemp + 1e-4;
  }

  isMeltdown() {
    return this.temp >= this.maxTemp - 1e-4;
  }

  /**
   * Categorical status string for telemetry & rendering.
   * @returns {'FLAMEOUT' | 'COLD' | 'SAFE' | 'HOT' | 'MELTDOWN'}
   */
  getThermalState() {
    if (this.isFlameout()) return 'FLAMEOUT';
    if (this.isMeltdown()) return 'MELTDOWN';
    if (this.temp < this.safeMin) return 'COLD';
    if (this.temp > this.safeMax) return 'HOT';
    return 'SAFE';
  }

  /**
   * Logical Canvas position on the cyclotron ring lane.
   * @param {object} metrics
   */
  getWorldPosition(metrics) {
    return polarToCartesian(metrics, this.radiusNorm, this.angleRad);
  }

  /**
   * Visual & hit-test radius in logical CSS pixels.
   * @param {object} metrics
   * @returns {number}
   */
  getHitRadiusPx(metrics) {
    return Math.max(16, this.laneWidthNorm * metrics.outerRadius * 0.56);
  }

  /**
   * Test whether logical Canvas coordinates hit this hearth.
   * @param {object} metrics
   * @param {number} x
   * @param {number} y
   * @param {number} [extraMarginPx=6]
   * @returns {boolean}
   */
  hitTest(metrics, x, y, extraMarginPx = 6) {
    const pos = this.getWorldPosition(metrics);
    return Math.hypot(x - pos.x, y - pos.y) <= this.getHitRadiusPx(metrics) + extraMarginPx;
  }

  /**
   * Compact telemetry snapshot.
   */
  getSnapshot() {
    return {
      id: this.id,
      bearingDeg: this.bearingDeg,
      temp: this.temp,
      tempRatio: this.getTempRatio(),
      safeMin: this.safeMin,
      safeMax: this.safeMax,
      thermalMass: this.thermalMass,
      incomingHeatRate: this.incomingHeatRate,
      heatRateNet: this.heatRateNet,
      activeSources: [...this.activeSources],
      state: this.getThermalState(),
    };
  }
}

/**
 * Decaying radioactive isotope trail segment riding on a cyclotron ring lane.
 * Physically blocks bellows airflow crossing its lane arc until its intensity
 * decays below `blockingThreshold` via exponential half-life decay.
 */
export class ParticleTrailSegment {
  /**
   * @param {object} config
   */
  constructor(config) {
    this.id = config.id;
    this.emitterId = config.emitterId ?? null;
    this.laneIndex = config.laneIndex ?? 1;
    this.radiusNorm = config.radiusNorm;
    this.laneWidthNorm = config.laneWidthNorm ?? 0.155;
    this.angleRad = normalizeAngle(config.angleRad ?? 0);
    this.halfArcRad = Math.max(0.02, (config.segmentArcDeg ?? 13) * 0.5 * DEG_TO_RAD);
    this.intensity = clamp(config.intensity ?? 1.0, 0, 1);
    this.halfLifeSec = Math.max(0.25, config.halfLifeSec ?? HAZARD_CONSTANTS.DEFAULT_HALF_LIFE_SEC);
    this.blockingThreshold = clamp(
      config.blockingThreshold ?? HAZARD_CONSTANTS.BLOCKING_THRESHOLD,
      0.01,
      0.95,
    );
    this.expireThreshold = clamp(
      config.expireThreshold ?? HAZARD_CONSTANTS.EXPIRE_THRESHOLD,
      0.005,
      this.blockingThreshold,
    );
    this.driftSpeedRadPerSec = (config.driftSpeedDegPerSec ?? 0) * DEG_TO_RAD;
    this.ageSec = 0;
    this.seed = config.seed ?? 0.5;
  }

  /**
   * True while radioactive concentration is dense enough to block airflow.
   * @returns {boolean}
   */
  isBlocking() {
    return this.intensity >= this.blockingThreshold;
  }

  /**
   * True once intensity has decayed below visual & physical retention floor.
   * @returns {boolean}
   */
  isExpired() {
    return this.intensity < this.expireThreshold;
  }

  /**
   * Reduce intensity (hook ready for future purge actions).
   * @param {number} [amount=1]
   */
  purge(amount = 1) {
    this.intensity = Math.max(0, this.intensity - Math.max(0, amount));
  }

  /**
   * Remaining seconds until this segment stops blocking airflow (0 if already permeable).
   * @returns {number}
   */
  getTimeUntilClear() {
    if (!this.isBlocking()) return 0;
    return this.halfLifeSec * Math.log2(this.intensity / this.blockingThreshold);
  }

  /**
   * Advance half-life decay and optional angular drift.
   * @param {number} dt Fixed timestep in seconds.
   */
  step(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.ageSec += dt;
    this.intensity = applyHalfLifeDecay(this.intensity, dt, this.halfLifeSec);
    if (this.driftSpeedRadPerSec !== 0) {
      this.angleRad = normalizeAngle(this.angleRad + this.driftSpeedRadPerSec * dt);
    }
  }
}

/**
 * Radioactive leak emitter orbiting along a concentric cyclotron ring lane,
 * periodically spawning decaying `ParticleTrailSegment` hazards behind it.
 */
export class ParticleEmitter {
  /**
   * @param {object} config
   * @param {object} ring
   */
  constructor(config, ring) {
    const laneIdx = clamp(config.laneIndex ?? 1, 0, ring.lanes.length - 1);
    const lane = ring.lanes[laneIdx];

    this.id = config.id;
    this.laneIndex = lane.index;
    this.laneId = lane.id;
    this.laneCode = lane.code;
    this.radiusNorm = lane.radiusNorm;
    this.laneWidthNorm = lane.widthNorm;
    this.bearingDeg = normalizeDegrees(config.bearingDeg ?? 0);
    this.angleRad = bearingDegToRad(this.bearingDeg);
    this.orbitSpeedDegPerSec = config.orbitSpeedDegPerSec ?? 15;
    this.orbitSpeedRadPerSec = this.orbitSpeedDegPerSec * DEG_TO_RAD;
    this.spawnIntervalSec = Math.max(0.12, config.spawnIntervalSec ?? 0.42);
    this.segmentArcDeg = Math.max(4, config.segmentArcDeg ?? 13);
    this.halfLifeSec = Math.max(0.25, config.halfLifeSec ?? HAZARD_CONSTANTS.DEFAULT_HALF_LIFE_SEC);
    this.blockingThreshold = config.blockingThreshold ?? HAZARD_CONSTANTS.BLOCKING_THRESHOLD;
    this.expireThreshold = config.expireThreshold ?? HAZARD_CONSTANTS.EXPIRE_THRESHOLD;
    this.driftSpeedDegPerSec = config.driftSpeedDegPerSec ?? 0;
    this.active = config.active !== false;

    this.spawnTimer = 0;
    this._seq = 0;
  }

  /**
   * Advance emitter orbit and optionally emit a new trail segment.
   * @param {number} dt Fixed timestep in seconds.
   * @returns {ParticleTrailSegment | null}
   */
  step(dt) {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return null;

    if (this.orbitSpeedRadPerSec !== 0) {
      this.angleRad = normalizeAngle(this.angleRad + this.orbitSpeedRadPerSec * dt);
      this.bearingDeg = radToBearingDeg(this.angleRad);
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer += this.spawnIntervalSec;
      this._seq += 1;
      // Deterministic pseudo-random seed per segment for jitter-free stipple rendering
      const seed = ((this._seq * 0.6180339887 + this.angleRad * 0.1591549) % 1 + 1) % 1;
      return new ParticleTrailSegment({
        id: `${this.id}-${this._seq}`,
        emitterId: this.id,
        laneIndex: this.laneIndex,
        radiusNorm: this.radiusNorm,
        laneWidthNorm: this.laneWidthNorm,
        angleRad: this.angleRad,
        segmentArcDeg: this.segmentArcDeg,
        intensity: 1.0,
        halfLifeSec: this.halfLifeSec,
        blockingThreshold: this.blockingThreshold,
        expireThreshold: this.expireThreshold,
        driftSpeedDegPerSec: this.driftSpeedDegPerSec,
        seed,
      });
    }

    return null;
  }

  /**
   * Logical Canvas position of the emitter node.
   * @param {object} metrics
   */
  getWorldPosition(metrics) {
    return polarToCartesian(metrics, this.radiusNorm, this.angleRad);
  }
}

/**
 * Create a clean initial world state container for a level.
 * @param {object | null} levelConfig
 */
export function createEmptyWorldState(levelConfig = null) {
  const ring = createRingGeometry(levelConfig?.ring || null);
  const bellows = (levelConfig?.bellows || []).map((cfg) => new Bellows(cfg, ring));
  if (bellows.length > 0) {
    bellows[0].isSelected = true;
  }
  const hearths = (levelConfig?.hearths || []).map((cfg) => new Hearth(cfg, ring));
  const emitters = (levelConfig?.emitters || []).map((cfg) => new ParticleEmitter(cfg, ring));
  const couplers = (levelConfig?.couplers || []).map((cfg) => ({
    id: cfg.id,
    fromHearthId: cfg.fromHearthId,
    toHearthId: cfg.toHearthId,
    bleedRatio: clamp(cfg.bleedRatio ?? 0.35, 0, 1),
    bidirectional: Boolean(cfg.bidirectional),
  }));
  const ambientCycle = createAmbientCycleState(levelConfig?.ambientCycle || null);
  const ambientTemp = levelConfig?.ambientCycle
    ? ambientCycle.ambientTemp
    : (levelConfig?.ambientTemp ?? THERMAL_CONSTANTS.BASE_AMBIENT_TEMP);
  const stabilization = createStabilizationState(levelConfig?.stabilization || null);
  stabilization.totalCount = hearths.length;
  stabilization.safeCount = hearths.reduce((acc, h) => acc + (h.isInSafeZone() ? 1 : 0), 0);
  stabilization.allSafe = hearths.length > 0 && stabilization.safeCount === hearths.length;

  return {
    level: levelConfig,
    ring,
    cycleTime: 0,
    ambientCycle,
    ambientTemp,
    stabilization,
    bellows,
    nozzles: [],
    hearths,
    couplers,
    couplerFlows: [],
    emitters,
    transfers: [],
    blockedTransfers: [],
    inversionBacklashIds: [],
    particles: [],
  };
}
