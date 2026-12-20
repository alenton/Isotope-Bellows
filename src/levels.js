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

// ---------------------------------------------------------------------------
// Level 1 (Tutorial): Single Ring Calibration
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// Level 2: Split-Lane Dual Hearths
// Asymmetric 4-lane split geometry:
// - H1 sits on inner L0 (270°) fed by B1 across active radioactive leak lane L1.
// - H2 sits on outer L2 (90°) fed directly by B2 (faster, punchier thermal swing).
// ---------------------------------------------------------------------------
const LEVEL_02_LANES = Object.freeze([
  Object.freeze({
    index: 0,
    id: 'hearth_in',
    code: 'L0',
    label: 'INNER',
    radiusNorm: 0.41,
    widthNorm: 0.116,
    accentRgb: '255, 148, 66',
  }),
  Object.freeze({
    index: 1,
    id: 'flow',
    code: 'L1',
    label: 'FLOW',
    radiusNorm: 0.585,
    widthNorm: 0.11,
    accentRgb: '142, 255, 86',
  }),
  Object.freeze({
    index: 2,
    id: 'hearth_out',
    code: 'L2',
    label: 'OUTER',
    radiusNorm: 0.76,
    widthNorm: 0.116,
    accentRgb: '255, 178, 86',
  }),
  Object.freeze({
    index: 3,
    id: 'bellows',
    code: 'L3',
    label: 'BELLOWS',
    radiusNorm: 0.925,
    widthNorm: 0.11,
    accentRgb: '138, 198, 232',
  }),
]);

const LEVEL_02_CONDUITS = Object.freeze([
  // West full-depth conduit bridging Core -> Inner H1 -> Leak L1 -> Outer L2 -> B1
  Object.freeze({
    id: 'W',
    bearingDeg: 270,
    startLane: 0,
    endLane: 3,
    connectsCore: true,
    kind: 'primary',
  }),
  // East split-outer conduit linking Outer H2 (L2) -> B2 (L3)
  Object.freeze({
    id: 'E',
    bearingDeg: 90,
    startLane: 2,
    endLane: 3,
    connectsCore: false,
    kind: 'primary',
  }),
  // Secondary structural cross-braces for visual symmetry
  Object.freeze({
    id: 'N',
    bearingDeg: 0,
    startLane: 0,
    endLane: 2,
    connectsCore: false,
    kind: 'secondary',
  }),
  Object.freeze({
    id: 'S',
    bearingDeg: 180,
    startLane: 0,
    endLane: 2,
    connectsCore: false,
    kind: 'secondary',
  }),
]);

const LEVEL_02_BELLOWS = Object.freeze([
  Object.freeze({
    id: 'B1',
    keyIndex: 1,
    laneIndex: 3,
    bearingDeg: 270,
    halfLifeSec: 2.3,
    maxVolume: 1.0,
    intakeRate: 0.65,
    pressurePerVolume: 64,
    nozzleOffsetDeg: 0,
    maxNozzleOffsetDeg: 40,
  }),
  Object.freeze({
    id: 'B2',
    keyIndex: 2,
    laneIndex: 3,
    bearingDeg: 90,
    halfLifeSec: 2.1,
    maxVolume: 1.0,
    intakeRate: 0.68,
    pressurePerVolume: 60,
    nozzleOffsetDeg: 0,
    maxNozzleOffsetDeg: 40,
  }),
]);

const LEVEL_02_HEARTHS = Object.freeze([
  Object.freeze({
    id: 'H1',
    laneIndex: 0,
    bearingDeg: 270,
    linkedBellowsIds: Object.freeze(['B1']),
    initialTemp: 590,
    safeMin: 470,
    safeMax: 730,
    thermalMass: 1.3,
    coolingCoeff: 0.21,
    absorbCoeff: 1.05,
  }),
  Object.freeze({
    id: 'H2',
    laneIndex: 2,
    bearingDeg: 90,
    linkedBellowsIds: Object.freeze(['B2']),
    initialTemp: 560,
    safeMin: 480,
    safeMax: 720,
    thermalMass: 1.0,
    coolingCoeff: 0.22,
    absorbCoeff: 0.96,
  }),
]);

const LEVEL_02_EMITTERS = Object.freeze([
  Object.freeze({
    id: 'E1',
    laneIndex: 1,
    bearingDeg: 10,
    orbitSpeedDegPerSec: 18,
    spawnIntervalSec: 0.44,
    segmentArcDeg: 13,
    halfLifeSec: 1.8,
    blockingThreshold: 0.25,
    expireThreshold: 0.08,
  }),
  Object.freeze({
    id: 'E2',
    laneIndex: 1,
    bearingDeg: 175,
    orbitSpeedDegPerSec: 18,
    spawnIntervalSec: 0.48,
    segmentArcDeg: 12,
    halfLifeSec: 1.6,
    blockingThreshold: 0.25,
    expireThreshold: 0.08,
  }),
]);

// ---------------------------------------------------------------------------
// Level 3: Cross-Ring Thermal Couplers
// 3-rig symmetric triangle (300° / 60° / 180°). Thermal bridge pipe links
// H1 -> H2 so heating H1 bleeds 35% of its incoming airflow heat into H2.
// ---------------------------------------------------------------------------
const LEVEL_03_CONDUITS = Object.freeze([
  Object.freeze({ id: 'NW', bearingDeg: 300, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'NE', bearingDeg: 60, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'S', bearingDeg: 180, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
]);

const LEVEL_03_BELLOWS = Object.freeze([
  Object.freeze({
    id: 'B1',
    keyIndex: 1,
    laneIndex: 2,
    bearingDeg: 300,
    halfLifeSec: 2.2,
    maxVolume: 1.0,
    intakeRate: 0.66,
    pressurePerVolume: 62,
    nozzleOffsetDeg: 0,
    maxNozzleOffsetDeg: 45,
  }),
  Object.freeze({
    id: 'B2',
    keyIndex: 2,
    laneIndex: 2,
    bearingDeg: 60,
    halfLifeSec: 2.1,
    maxVolume: 1.0,
    intakeRate: 0.66,
    pressurePerVolume: 60,
    nozzleOffsetDeg: 0,
    maxNozzleOffsetDeg: 45,
  }),
  Object.freeze({
    id: 'B3',
    keyIndex: 3,
    laneIndex: 2,
    bearingDeg: 180,
    halfLifeSec: 2.3,
    maxVolume: 1.0,
    intakeRate: 0.66,
    pressurePerVolume: 62,
    nozzleOffsetDeg: 0,
    maxNozzleOffsetDeg: 45,
  }),
]);

const LEVEL_03_HEARTHS = Object.freeze([
  Object.freeze({
    id: 'H1',
    laneIndex: 0,
    bearingDeg: 300,
    linkedBellowsIds: Object.freeze(['B1']),
    initialTemp: 580,
    safeMin: 470,
    safeMax: 730,
    thermalMass: 1.2,
    coolingCoeff: 0.22,
  }),
  Object.freeze({
    id: 'H2',
    laneIndex: 0,
    bearingDeg: 60,
    linkedBellowsIds: Object.freeze(['B2']),
    initialTemp: 540,
    safeMin: 470,
    safeMax: 730,
    thermalMass: 1.15,
    coolingCoeff: 0.22,
  }),
  Object.freeze({
    id: 'H3',
    laneIndex: 0,
    bearingDeg: 180,
    linkedBellowsIds: Object.freeze(['B3']),
    initialTemp: 590,
    safeMin: 480,
    safeMax: 730,
    thermalMass: 1.25,
    coolingCoeff: 0.21,
  }),
]);

const LEVEL_03_COUPLERS = Object.freeze([
  Object.freeze({
    id: 'C1',
    fromHearthId: 'H1',
    toHearthId: 'H2',
    bleedRatio: 0.35,
    bidirectional: false,
  }),
]);

const LEVEL_03_EMITTERS = Object.freeze([
  Object.freeze({
    id: 'E1',
    laneIndex: 1,
    bearingDeg: 0,
    orbitSpeedDegPerSec: 16,
    spawnIntervalSec: 0.44,
    segmentArcDeg: 13,
    halfLifeSec: 1.9,
    blockingThreshold: 0.25,
    expireThreshold: 0.08,
  }),
]);

// ---------------------------------------------------------------------------
// Level 4: Counter-Rotating Particle Sweeps
// 3 symmetric hearths (0° / 120° / 240°) behind two overlapping emitters
// orbiting in opposite directions at slightly asymmetric speeds (+24°/s, -28°/s).
// ---------------------------------------------------------------------------
const LEVEL_04_CONDUITS = Object.freeze([
  Object.freeze({ id: 'N', bearingDeg: 0, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'SE', bearingDeg: 120, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'SW', bearingDeg: 240, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
]);

const LEVEL_04_BELLOWS = Object.freeze([
  Object.freeze({
    id: 'B1',
    keyIndex: 1,
    laneIndex: 2,
    bearingDeg: 0,
    halfLifeSec: 2.1,
    maxVolume: 1.0,
    intakeRate: 0.72,
    pressurePerVolume: 64,
    nozzleOffsetDeg: 0,
    maxNozzleOffsetDeg: 45,
  }),
  Object.freeze({
    id: 'B2',
    keyIndex: 2,
    laneIndex: 2,
    bearingDeg: 120,
    halfLifeSec: 2.0,
    maxVolume: 1.0,
    intakeRate: 0.72,
    pressurePerVolume: 64,
    nozzleOffsetDeg: 0,
    maxNozzleOffsetDeg: 45,
  }),
  Object.freeze({
    id: 'B3',
    keyIndex: 3,
    laneIndex: 2,
    bearingDeg: 240,
    halfLifeSec: 2.1,
    maxVolume: 1.0,
    intakeRate: 0.72,
    pressurePerVolume: 64,
    nozzleOffsetDeg: 0,
    maxNozzleOffsetDeg: 45,
  }),
]);

const LEVEL_04_HEARTHS = Object.freeze([
  Object.freeze({
    id: 'H1',
    laneIndex: 0,
    bearingDeg: 0,
    linkedBellowsIds: Object.freeze(['B1']),
    initialTemp: 580,
    safeMin: 470,
    safeMax: 730,
    thermalMass: 1.25,
    coolingCoeff: 0.21,
  }),
  Object.freeze({
    id: 'H2',
    laneIndex: 0,
    bearingDeg: 120,
    linkedBellowsIds: Object.freeze(['B2']),
    initialTemp: 595,
    safeMin: 475,
    safeMax: 730,
    thermalMass: 1.2,
    coolingCoeff: 0.21,
  }),
  Object.freeze({
    id: 'H3',
    laneIndex: 0,
    bearingDeg: 240,
    linkedBellowsIds: Object.freeze(['B3']),
    initialTemp: 575,
    safeMin: 470,
    safeMax: 725,
    thermalMass: 1.28,
    coolingCoeff: 0.21,
  }),
]);

const LEVEL_04_EMITTERS = Object.freeze([
  Object.freeze({
    id: 'E1',
    laneIndex: 1,
    bearingDeg: 40,
    orbitSpeedDegPerSec: 24,
    spawnIntervalSec: 0.4,
    segmentArcDeg: 13,
    halfLifeSec: 1.75,
    blockingThreshold: 0.25,
    expireThreshold: 0.08,
  }),
  Object.freeze({
    id: 'E2',
    laneIndex: 1,
    bearingDeg: 200,
    orbitSpeedDegPerSec: -28,
    spawnIntervalSec: 0.38,
    segmentArcDeg: 12,
    halfLifeSec: 1.65,
    blockingThreshold: 0.25,
    expireThreshold: 0.08,
  }),
]);

// ---------------------------------------------------------------------------
// Level 5: Asymmetric Half-Life Rigs
// 3 bellows with contrasting half-lives (Fast/High, Balanced, Slow/Low) across
// 4 narrow-band hearths: B1 swivels (+19° / -19°) to feed forked H1 & H2.
// ---------------------------------------------------------------------------
const LEVEL_05_CONDUITS = Object.freeze([
  Object.freeze({ id: 'N', bearingDeg: 0, startLane: 1, endLane: 2, connectsCore: false, kind: 'primary' }),
  Object.freeze({ id: 'NNW', bearingDeg: 335, startLane: 0, endLane: 1, connectsCore: true, kind: 'secondary' }),
  Object.freeze({ id: 'NNE', bearingDeg: 25, startLane: 0, endLane: 1, connectsCore: true, kind: 'secondary' }),
  Object.freeze({ id: 'SE', bearingDeg: 120, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'SW', bearingDeg: 240, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
]);

const LEVEL_05_BELLOWS = Object.freeze([
  Object.freeze({
    id: 'B1',
    keyIndex: 1,
    profileLabel: 'FAST',
    laneIndex: 2,
    bearingDeg: 0,
    halfLifeSec: 1.45,
    maxVolume: 1.0,
    intakeRate: 1.35,
    pressurePerVolume: 105,
    nozzleOffsetDeg: 19,
    maxNozzleOffsetDeg: 45,
    nozzleSlewDegPerSec: 340,
    keyboardRotateSpeedDeg: 165,
  }),
  Object.freeze({
    id: 'B2',
    keyIndex: 2,
    profileLabel: 'MED',
    laneIndex: 2,
    bearingDeg: 120,
    halfLifeSec: 2.3,
    maxVolume: 1.0,
    intakeRate: 0.68,
    pressurePerVolume: 64,
    nozzleOffsetDeg: 0,
    maxNozzleOffsetDeg: 45,
  }),
  Object.freeze({
    id: 'B3',
    keyIndex: 3,
    profileLabel: 'SLOW',
    laneIndex: 2,
    bearingDeg: 240,
    halfLifeSec: 4.5,
    maxVolume: 1.0,
    intakeRate: 0.48,
    pressurePerVolume: 44,
    nozzleOffsetDeg: 0,
    maxNozzleOffsetDeg: 45,
  }),
]);

const LEVEL_05_HEARTHS = Object.freeze([
  Object.freeze({
    id: 'H1',
    laneIndex: 0,
    bearingDeg: 335,
    linkedBellowsIds: Object.freeze(['B1']),
    initialTemp: 600,
    safeMin: 510,
    safeMax: 690,
    thermalMass: 1.5,
    coolingCoeff: 0.14,
    absorbCoeff: 1.55,
  }),
  Object.freeze({
    id: 'H2',
    laneIndex: 0,
    bearingDeg: 25,
    linkedBellowsIds: Object.freeze(['B1']),
    initialTemp: 590,
    safeMin: 500,
    safeMax: 680,
    thermalMass: 1.5,
    coolingCoeff: 0.14,
    absorbCoeff: 1.55,
  }),
  Object.freeze({
    id: 'H3',
    laneIndex: 0,
    bearingDeg: 120,
    linkedBellowsIds: Object.freeze(['B2']),
    initialTemp: 595,
    safeMin: 505,
    safeMax: 685,
    thermalMass: 1.15,
    coolingCoeff: 0.21,
  }),
  Object.freeze({
    id: 'H4',
    laneIndex: 0,
    bearingDeg: 240,
    linkedBellowsIds: Object.freeze(['B3']),
    initialTemp: 585,
    safeMin: 500,
    safeMax: 680,
    thermalMass: 1.25,
    coolingCoeff: 0.2,
  }),
]);

const LEVEL_05_EMITTERS = Object.freeze([
  Object.freeze({
    id: 'E1',
    laneIndex: 1,
    bearingDeg: 180,
    orbitSpeedDegPerSec: 15,
    spawnIntervalSec: 0.46,
    segmentArcDeg: 12,
    halfLifeSec: 1.8,
    blockingThreshold: 0.25,
    expireThreshold: 0.08,
  }),
]);

// ---------------------------------------------------------------------------
// Level 6: Harmonic Phase Inversion
// 4 cardinal hearths behind a fast harmonic sine cycle disrupted by sudden
// Thermal Inversion Pulses (Expansion -> 0°K Flash-Contraction) that vent
// over-compressed bladders (>= 72% pressure or >= 88% compression).
// ---------------------------------------------------------------------------
const LEVEL_06_CONDUITS = Object.freeze([
  Object.freeze({ id: 'N', bearingDeg: 0, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'E', bearingDeg: 90, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'S', bearingDeg: 180, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
  Object.freeze({ id: 'W', bearingDeg: 270, startLane: 0, endLane: 2, connectsCore: true, kind: 'primary' }),
]);

const LEVEL_06_BELLOWS = Object.freeze([
  Object.freeze({ id: 'B1', keyIndex: 1, laneIndex: 2, bearingDeg: 0, halfLifeSec: 2.0, intakeRate: 0.74, pressurePerVolume: 64 }),
  Object.freeze({ id: 'B2', keyIndex: 2, laneIndex: 2, bearingDeg: 90, halfLifeSec: 1.9, intakeRate: 0.74, pressurePerVolume: 64 }),
  Object.freeze({ id: 'B3', keyIndex: 3, laneIndex: 2, bearingDeg: 180, halfLifeSec: 2.2, intakeRate: 0.72, pressurePerVolume: 62 }),
  Object.freeze({ id: 'B4', keyIndex: 4, laneIndex: 2, bearingDeg: 270, halfLifeSec: 1.85, intakeRate: 0.76, pressurePerVolume: 65 }),
]);

const LEVEL_06_HEARTHS = Object.freeze([
  Object.freeze({ id: 'H1', laneIndex: 0, bearingDeg: 0, linkedBellowsIds: Object.freeze(['B1']), initialTemp: 590, safeMin: 475, safeMax: 730, thermalMass: 1.26, coolingCoeff: 0.21 }),
  Object.freeze({ id: 'H2', laneIndex: 0, bearingDeg: 90, linkedBellowsIds: Object.freeze(['B2']), initialTemp: 600, safeMin: 480, safeMax: 735, thermalMass: 1.22, coolingCoeff: 0.21 }),
  Object.freeze({ id: 'H3', laneIndex: 0, bearingDeg: 180, linkedBellowsIds: Object.freeze(['B3']), initialTemp: 585, safeMin: 475, safeMax: 725, thermalMass: 1.3, coolingCoeff: 0.21 }),
  Object.freeze({ id: 'H4', laneIndex: 0, bearingDeg: 270, linkedBellowsIds: Object.freeze(['B4']), initialTemp: 605, safeMin: 485, safeMax: 735, thermalMass: 1.24, coolingCoeff: 0.21 }),
]);

const LEVEL_06_EMITTERS = Object.freeze([
  Object.freeze({
    id: 'E1',
    laneIndex: 1,
    bearingDeg: 45,
    orbitSpeedDegPerSec: 20,
    spawnIntervalSec: 0.44,
    segmentArcDeg: 12,
    halfLifeSec: 1.75,
    blockingThreshold: 0.25,
    expireThreshold: 0.08,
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
  Object.freeze({
    id: 2,
    code: '02',
    name: 'Split-Lane Dual Hearths',
    subtitle: 'Balance inner H1 past sweeping isotope leaks while moderating outer H2.',
    tutorialMode: false,
    stabilization: Object.freeze({
      targetSec: 10.0,
      decayRate: 0.45,
    }),
    ambientCycle: Object.freeze({
      waveform: 'sine',
      periodSec: 18.0,
      baseTemp: 210,
      amplitude: 200,
      minTemp: 0,
      maxTemp: 900,
      phaseOffset: 0,
      warningWindowSec: 2.0,
    }),
    ring: Object.freeze({
      coreRadiusNorm: 0.22,
      sectorCount: DEFAULT_SECTOR_COUNT,
      snapStepDeg: DEFAULT_SNAP_STEP_DEG,
      lanes: LEVEL_02_LANES,
      conduits: LEVEL_02_CONDUITS,
    }),
    bellows: LEVEL_02_BELLOWS,
    hearths: LEVEL_02_HEARTHS,
    emitters: LEVEL_02_EMITTERS,
  }),
  Object.freeze({
    id: 3,
    code: '03',
    name: 'Cross-Ring Thermal Couplers',
    subtitle: 'Heating H1 bleeds 35% into H2 across the bridge pipe — stagger your pumps.',
    tutorialMode: false,
    stabilization: Object.freeze({
      targetSec: 12.0,
      decayRate: 0.45,
    }),
    ambientCycle: Object.freeze({
      waveform: 'sine',
      periodSec: 16.0,
      baseTemp: 210,
      amplitude: 205,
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
      conduits: LEVEL_03_CONDUITS,
    }),
    bellows: LEVEL_03_BELLOWS,
    hearths: LEVEL_03_HEARTHS,
    couplers: LEVEL_03_COUPLERS,
    emitters: LEVEL_03_EMITTERS,
  }),
  Object.freeze({
    id: 4,
    code: '04',
    name: 'Counter-Rotating Sweeps',
    subtitle: 'Opposing radioactive sweeps narrow your pumping windows — time each burst.',
    tutorialMode: false,
    stabilization: Object.freeze({
      targetSec: 12.0,
      decayRate: 0.4,
    }),
    ambientCycle: Object.freeze({
      waveform: 'sine',
      periodSec: 15.0,
      baseTemp: 215,
      amplitude: 210,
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
      conduits: LEVEL_04_CONDUITS,
    }),
    bellows: LEVEL_04_BELLOWS,
    hearths: LEVEL_04_HEARTHS,
    emitters: LEVEL_04_EMITTERS,
  }),
  Object.freeze({
    id: 5,
    code: '05',
    name: 'Asymmetric Half-Life Rigs',
    subtitle: 'Swivel fast-decay B1 across H1/H2 while pacing med B2 and slow flywheel B3.',
    tutorialMode: false,
    stabilization: Object.freeze({
      targetSec: 12.0,
      decayRate: 0.38,
    }),
    ambientCycle: Object.freeze({
      waveform: 'sine',
      periodSec: 18.0,
      baseTemp: 210,
      amplitude: 190,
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
      conduits: LEVEL_05_CONDUITS,
    }),
    bellows: LEVEL_05_BELLOWS,
    hearths: LEVEL_05_HEARTHS,
    emitters: LEVEL_05_EMITTERS,
  }),
  Object.freeze({
    id: 6,
    code: '06',
    name: 'Harmonic Phase Inversion',
    subtitle: 'Watch for INV WARN — sudden Flash-Contraction vents over-compressed bladders.',
    tutorialMode: false,
    stabilization: Object.freeze({
      targetSec: 13.0,
      decayRate: 0.42,
    }),
    ambientCycle: Object.freeze({
      waveform: 'sine',
      periodSec: 14.0,
      baseTemp: 230,
      amplitude: 215,
      minTemp: 0,
      maxTemp: 900,
      phaseOffset: 0,
      warningWindowSec: 2.0,
      inversionPulse: Object.freeze({
        firstAtSec: 4.0,
        intervalSec: 7.0,
        durationSec: 2.1,
        warningSec: 1.4,
        flashTemp: 0,
        backlashThreshold: 0.72,
        pressurePenalty: 0.38,
        volumePenalty: 0.22,
      }),
    }),
    ring: Object.freeze({
      coreRadiusNorm: DEFAULT_CORE_RADIUS_NORM,
      sectorCount: DEFAULT_SECTOR_COUNT,
      snapStepDeg: DEFAULT_SNAP_STEP_DEG,
      lanes: DEFAULT_RING_LANES,
      conduits: LEVEL_06_CONDUITS,
    }),
    bellows: LEVEL_06_BELLOWS,
    hearths: LEVEL_06_HEARTHS,
    emitters: LEVEL_06_EMITTERS,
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
