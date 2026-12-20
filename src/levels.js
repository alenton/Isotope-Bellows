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

const SECTOR_01_HEARTHS = Object.freeze([
  Object.freeze({
    id: 'H1',
    laneIndex: 0,
    bearingDeg: 0,
    linkedBellowsIds: Object.freeze(['B1']),
    initialTemp: 585,
    safeMin: 480,
    safeMax: 720,
    thermalMass: 1.15,
    coolingCoeff: 0.22,
  }),
  Object.freeze({
    id: 'H2',
    laneIndex: 0,
    bearingDeg: 90,
    linkedBellowsIds: Object.freeze(['B2']),
    initialTemp: 560,
    safeMin: 460,
    safeMax: 700,
    thermalMass: 1.0,
    coolingCoeff: 0.22,
  }),
  Object.freeze({
    id: 'H3',
    laneIndex: 0,
    bearingDeg: 180,
    linkedBellowsIds: Object.freeze(['B3']),
    initialTemp: 615,
    safeMin: 500,
    safeMax: 740,
    thermalMass: 1.28,
    coolingCoeff: 0.22,
  }),
  Object.freeze({
    id: 'H4',
    laneIndex: 0,
    bearingDeg: 270,
    linkedBellowsIds: Object.freeze(['B4']),
    initialTemp: 575,
    safeMin: 470,
    safeMax: 710,
    thermalMass: 0.96,
    coolingCoeff: 0.22,
  }),
]);

const SECTOR_01_EMITTERS = Object.freeze([
  Object.freeze({
    id: 'E1',
    laneIndex: 1,
    bearingDeg: 45,
    orbitSpeedDegPerSec: 15,
    spawnIntervalSec: 0.42,
    segmentArcDeg: 13,
    halfLifeSec: 2.0,
    blockingThreshold: 0.25,
    expireThreshold: 0.08,
  }),
  Object.freeze({
    id: 'E2',
    laneIndex: 1,
    bearingDeg: 225,
    orbitSpeedDegPerSec: 15,
    spawnIntervalSec: 0.42,
    segmentArcDeg: 13,
    halfLifeSec: 2.0,
    blockingThreshold: 0.25,
    expireThreshold: 0.08,
  }),
]);

export const LEVEL_MANIFEST = Object.freeze([
  Object.freeze({
    id: 1,
    code: '01',
    name: 'Calibration Ring',
    stabilization: Object.freeze({
      targetSec: 10.0,
      decayRate: 0.55,
    }),
    ambientCycle: Object.freeze({
      waveform: 'sine',
      periodSec: 16.0,
      baseTemp: 220,
      amplitude: 220,
      minTemp: 0,
      maxTemp: 900,
      phaseOffset: 0,
      warningWindowSec: 2.0,
    }),
    ring: Object.freeze({
      coreRadiusNorm: DEFAULT_CORE_RADIUS_NORM,
      sectorCount: DEFAULT_SECTOR_COUNT,
      snapStepDeg: DEFAULT_SNAP_STEP_DEG,
      lanes: DEFAULT_RING_LANES,
      conduits: SECTOR_01_CONDUITS,
    }),
    bellows: SECTOR_01_BELLOWS,
    hearths: SECTOR_01_HEARTHS,
    emitters: SECTOR_01_EMITTERS,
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
