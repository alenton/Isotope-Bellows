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
  // Reserve headroom around the ring for outer flange casing and bearing labels
  const outerRadius = Math.max(96, minDim * 0.405);
  return {
    width,
    height,
    cx,
    cy,
    outerRadius,
    casingRadius: outerRadius * 1.045,
    labelRadius: outerRadius * 1.13,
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
 * Create a clean initial world state container for a level.
 * @param {object | null} levelConfig
 */
export function createEmptyWorldState(levelConfig = null) {
  return {
    level: levelConfig,
    ring: createRingGeometry(levelConfig?.ring || null),
    cycleTime: 0,
    bellows: [],
    nozzles: [],
    hearths: [],
    particles: [],
  };
}
