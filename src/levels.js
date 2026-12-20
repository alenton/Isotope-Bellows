/**
 * G1135 — Isotope Bellows
 * Level manifest and sector ring topology configurations.
 */

import {
  DEFAULT_CORE_RADIUS_NORM,
  DEFAULT_RING_LANES,
  DEFAULT_SECTOR_COUNT,
  DEFAULT_SNAP_STEP_DEG,
} from './entities.js';

const SECTOR_01_CONDUITS = Object.freeze([
  // Four primary cardinal conduits bridging Core -> Hearth -> Flow -> Bellows
  Object.freeze({ id: 'N', bearingDeg: 0, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'E', bearingDeg: 90, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'S', bearingDeg: 180, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'W', bearingDeg: 270, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),

  // Four secondary diagonal conduits linking Hearth -> Flow -> Bellows
  Object.freeze({ id: 'NE', bearingDeg: 45, startLane: 0, endLane: 2, connectsCore: false, kind: 'secondary' }),
  Object.freeze({ id: 'SE', bearingDeg: 135, startLane: 0, endLane: 2, connectsCore: false, kind: 'secondary' }),
  Object.freeze({ id: 'SW', bearingDeg: 225, startLane: 0, endLane: 2, connectsCore: false, kind: 'secondary' }),
  Object.freeze({ id: 'NW', bearingDeg: 315, startLane: 0, endLane: 2, connectsCore: false, kind: 'secondary' }),
]);

const SECTOR_01_BELLOWS = Object.freeze([
  Object.freeze({ id: 'B1', keyIndex: 1, laneIndex: 2, bearingDeg: 0, halfLifeSec: 2.4, nozzleOffsetDeg: 0 }),
  Object.freeze({ id: 'B2', keyIndex: 2, laneIndex: 2, bearingDeg: 90, halfLifeSec: 2.0, nozzleOffsetDeg: 0 }),
  Object.freeze({ id: 'B3', keyIndex: 3, laneIndex: 2, bearingDeg: 180, halfLifeSec: 2.4, nozzleOffsetDeg: 0 }),
  Object.freeze({ id: 'B4', keyIndex: 4, laneIndex: 2, bearingDeg: 270, halfLifeSec: 1.8, nozzleOffsetDeg: 0 }),
]);

export const LEVEL_MANIFEST = Object.freeze([
  Object.freeze({
    id: 1,
    code: '01',
    name: 'Calibration Ring',
    ring: Object.freeze({
      coreRadiusNorm: DEFAULT_CORE_RADIUS_NORM,
      sectorCount: DEFAULT_SECTOR_COUNT,
      snapStepDeg: DEFAULT_SNAP_STEP_DEG,
      lanes: DEFAULT_RING_LANES,
      conduits: SECTOR_01_CONDUITS,
    }),
    bellows: SECTOR_01_BELLOWS,
  }),
]);

/**
 * @returns {number} Total registered sectors.
 */
export function getLevelCount() {
  return LEVEL_MANIFEST.length;
}

/**
 * Retrieve a sector definition by zero-based index (clamped).
 * @param {number} index
 */
export function getLevelByIndex(index) {
  const safeIndex = Math.max(0, Math.min(index, LEVEL_MANIFEST.length - 1));
  return LEVEL_MANIFEST[safeIndex];
}
