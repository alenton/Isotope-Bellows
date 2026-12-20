/**
 * G1135 — Isotope Bellows
 * Level manifest and sector ring topology configurations.
 *
 * Block C — Escalating Levels (Levels 1–7 authored phase-by-phase).
 */

import {
  DEFAULT_CORE_RADIUS_NORM,
  DEFAULT_RING_LANES,
  DEFAULT_SECTOR_COUNT,
  DEFAULT_SNAP_STEP_DEG,
} from './entities.js';

// Level 1 (Tutorial): Single Ring Calibration
// 1 conduit, 1 bellows rig (initially offset +18° to teach alignment), 1 hearth,
// slow forgiving sine ambient cycle, zero particle trail emitters.
const LEVEL_01_CONDUITS = Object.freeze([
  Object.freeze({
    id: 'N',
    bearingDeg: 0,
    startLane: 0,
    endLane: 2,
    connectsCore: true,
    kind: 'primary',
  }),
]);

const LEVEL_01_BELLOWS = Object.freeze([
  Object.freeze({
    id: 'B1',
    keyIndex: 1,
    laneIndex: 2,
    bearingDeg: 0,
    halfLifeSec: 3.0,
    maxVolume: 1.0,
    intakeRate: 0.72,
    pressurePerVolume: 64,
    nozzleOffsetDeg: 18,
    maxNozzleOffsetDeg: 45,
  }),
]);

const LEVEL_01_HEARTHS = Object.freeze([
  Object.freeze({
    id: 'H1',
    laneIndex: 0,
    bearingDeg: 0,
    linkedBellowsIds: Object.freeze(['B1']),
    initialTemp: 580,
    safeMin: 440,
    safeMax: 760,
    thermalMass: 1.45,
    coolingCoeff: 0.2,
    absorbCoeff: 1.0,
  }),
]);

export const LEVEL_MANIFEST = Object.freeze([
  Object.freeze({
    id: 1,
    code: '01',
    name: 'Single Ring Calibration',
    subtitle: 'Align B1 onto H1 and pump rhythmically to counter half-life decay.',
    tutorialMode: true,
    stabilization: Object.freeze({
      targetSec: 8.0,
      decayRate: 0.35,
    }),
    ambientCycle: Object.freeze({
      waveform: 'sine',
      periodSec: 28.0,
      baseTemp: 240,
      amplitude: 160,
      minTemp: 0,
      maxTemp: 900,
      phaseOffset: 0,
      warningWindowSec: 2.5,
    }),
    ring: Object.freeze({
      coreRadiusNorm: DEFAULT_CORE_RADIUS_NORM,
      sectorCount: DEFAULT_SECTOR_COUNT,
      snapStepDeg: DEFAULT_SNAP_STEP_DEG,
      lanes: DEFAULT_RING_LANES,
      conduits: LEVEL_01_CONDUITS,
    }),
    bellows: LEVEL_01_BELLOWS,
    hearths: LEVEL_01_HEARTHS,
    emitters: Object.freeze([]),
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
