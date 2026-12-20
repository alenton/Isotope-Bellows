/**
 * G1135 — Isotope Bellows
 * Core physics simulation module (Phase 4 — Thermodynamic Transfer).
 *
 * Implements:
 * - Exact exponential half-life decay: P(t) = P_0 * (0.5)^(t / t_{1/2})
 * - Aligned bellows -> hearth line-of-sight airflow coupling with core occlusion
 * - Closed-form Newton cooling/heating thermal integrator with inertia:
 *     C * dT/dt = Q_airflow - k_cool * (T - T_amb)
 */

export const PHYSICS_CONSTANTS = Object.freeze({
  FIXED_DT: 1 / 60,
  MAX_DT: 0.05,
  MAX_ACCUMULATED_DT: 0.25,
  MIN_HALF_LIFE_SEC: 0.05,
});

export const THERMAL_CONSTANTS = Object.freeze({
  MIN_TEMP: 0,
  MAX_TEMP: 1000,
  BASE_AMBIENT_TEMP: 180,
  SAFE_MIN_DEFAULT: 480,
  SAFE_MAX_DEFAULT: 720,
  INITIAL_TEMP_DEFAULT: 580,
  DEFAULT_THERMAL_MASS: 1.15,
  DEFAULT_COOLING_COEFF: 0.22,
  HEAT_GAIN_COEFF: 1.72,
  ALIGNMENT_FULL_ANGLE_DEG: 5,
  ALIGNMENT_HALF_ANGLE_DEG: 20,
  MIN_ACTIVE_PRESSURE: 0.25,
  REFERENCE_DISTANCE_NORM: 0.48,
});

export const AMBIENT_CONSTANTS = Object.freeze({
  DEFAULT_WAVEFORM: 'sine',
  DEFAULT_PERIOD_SEC: 16.0,
  DEFAULT_BASE_TEMP: 220,
  DEFAULT_AMPLITUDE: 220,
  MIN_AMBIENT_TEMP: 0,
  MAX_AMBIENT_TEMP: 900,
  WARNING_WINDOW_SEC: 2.0,
});

export const HAZARD_CONSTANTS = Object.freeze({
  DEFAULT_HALF_LIFE_SEC: 2.0,
  BLOCKING_THRESHOLD: 0.25,
  EXPIRE_THRESHOLD: 0.08,
  RAY_HIT_PAD_RAD: 1.5 * (Math.PI / 180),
  MAX_PARTICLES: 64,
});

export const STABILIZATION_CONSTANTS = Object.freeze({
  DEFAULT_TARGET_SEC: 10.0,
  DEFAULT_DECAY_RATE: 0.55,
});

const DEG_TO_RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;

/**
 * Clamp a numeric value cleanly between `min` and `max`.
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Signed shortest angular distance in [-π, π].
 * @param {number} fromRad
 * @param {number} toRad
 * @returns {number}
 */
function signedAngleDelta(fromRad, toRad) {
  let diff = (toRad - fromRad) % TWO_PI;
  if (diff > Math.PI) diff -= TWO_PI;
  if (diff < -Math.PI) diff += TWO_PI;
  return diff;
}

/**
 * Compute the dimensionless decay factor (0.5)^(dt / halfLifeSec).
 * @param {number} dt Elapsed time in seconds.
 * @param {number} halfLifeSec Half-life duration t_{1/2} in seconds.
 * @returns {number} Multiplier in [0, 1].
 */
export function halfLifeFactor(dt, halfLifeSec) {
  if (!Number.isFinite(dt) || dt <= 0) return 1;
  if (!Number.isFinite(halfLifeSec) || halfLifeSec <= 0) return 0;
  return Math.pow(0.5, dt / Math.max(PHYSICS_CONSTANTS.MIN_HALF_LIFE_SEC, halfLifeSec));
}

/**
 * Apply exact exponential half-life decay to a scalar quantity.
 * @param {number} value Initial quantity P_0.
 * @param {number} dt Elapsed time t in seconds.
 * @param {number} halfLifeSec Half-life t_{1/2} in seconds.
 * @returns {number} Decayed quantity P(t).
 */
export function applyHalfLifeDecay(value, dt, halfLifeSec) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value * halfLifeFactor(dt, halfLifeSec);
}

/**
 * Check whether the line segment (x1, y1) -> (x2, y2) is occluded by a disk
 * centered at the origin with radius `occluderRadius`.
 * @returns {boolean} True if blocked by the central reactor core.
 */
export function isSegmentBlockedByOriginDisk(x1, y1, x2, y2, occluderRadius) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return false;

  const t = clamp(-(x1 * dx + y1 * dy) / lenSq, 0, 1);
  const nearestX = x1 + dx * t;
  const nearestY = y1 + dy * t;
  return nearestX * nearestX + nearestY * nearestY < occluderRadius * occluderRadius;
}

/**
 * Advance a thermal node temperature using exact closed-form integration
 * for Newton cooling plus constant incoming heat flux Q_in over step `dt`:
 *   C * dT/dt = Q_in - k_cool * (T - T_amb)
 *
 * @param {number} temp Current temperature (°K).
 * @param {number} incomingHeatRate Incoming heat flux Q_in (°K / s).
 * @param {number} ambientTemp Ambient sink temperature T_amb (°K).
 * @param {number} coolingCoeff Cooling coefficient k_cool (1 / s).
 * @param {number} thermalMass Thermal inertia C (> 0).
 * @param {number} dt Step duration in seconds.
 * @param {number} [minTemp=THERMAL_CONSTANTS.MIN_TEMP]
 * @param {number} [maxTemp=THERMAL_CONSTANTS.MAX_TEMP]
 * @returns {number} Updated temperature clamped to [minTemp, maxTemp].
 */
export function integrateTemperature(
  temp,
  incomingHeatRate,
  ambientTemp,
  coolingCoeff,
  thermalMass,
  dt,
  minTemp = THERMAL_CONSTANTS.MIN_TEMP,
  maxTemp = THERMAL_CONSTANTS.MAX_TEMP,
) {
  if (!Number.isFinite(dt) || dt <= 0) return clamp(temp, minTemp, maxTemp);
  const safeMass = Math.max(0.05, thermalMass);
  const safeCool = Math.max(0, coolingCoeff);

  if (safeCool < 1e-6) {
    return clamp(temp + (incomingHeatRate / safeMass) * dt, minTemp, maxTemp);
  }

  const equilibrium = ambientTemp + incomingHeatRate / safeCool;
  const nextTemp = equilibrium + (temp - equilibrium) * Math.exp(-(safeCool / safeMass) * dt);
  return clamp(nextTemp, minTemp, maxTemp);
}

/**
 * Evaluate normalized airflow alignment and transfer efficiency between a
 * bellows nozzle and a hearth in normalized cyclotron ring coordinates.
 * @param {object} bellows
 * @param {object} hearth
 * @param {number} coreRadiusNorm Central reactor core occlusion radius.
 */
export function evaluateAirflowAlignment(bellows, hearth, coreRadiusNorm) {
  // Nozzle pivot sits slightly inward from the bellows lane centerline
  const pivotR = bellows.radiusNorm - bellows.laneWidthNorm * 0.27;
  const fromX = Math.cos(bellows.angleRad) * pivotR;
  const fromY = Math.sin(bellows.angleRad) * pivotR;

  const toX = Math.cos(hearth.angleRad) * hearth.radiusNorm;
  const toY = Math.sin(hearth.angleRad) * hearth.radiusNorm;

  const dx = toX - fromX;
  const dy = toY - fromY;
  const distNorm = Math.hypot(dx, dy);
  if (distNorm < 1e-4) return null;

  // Reject paths blocked by the solid central reactor core well
  if (isSegmentBlockedByOriginDisk(fromX, fromY, toX, toY, coreRadiusNorm * 0.94)) {
    return null;
  }

  const targetAngle = Math.atan2(dy, dx);
  const absDeltaDeg = Math.abs(signedAngleDelta(bellows.nozzleAngleRad, targetAngle)) / DEG_TO_RAD;
  const halfCone = THERMAL_CONSTANTS.ALIGNMENT_HALF_ANGLE_DEG;
  if (absDeltaDeg >= halfCone) return null;

  const fullAngle = THERMAL_CONSTANTS.ALIGNMENT_FULL_ANGLE_DEG;
  let alignment = 1;
  if (absDeltaDeg > fullAngle) {
    const t = (absDeltaDeg - fullAngle) / Math.max(1e-3, halfCone - fullAngle);
    // Smooth cosine taper from 1.0 (dead-on) to 0.0 (cone edge)
    alignment = Math.cos(t * Math.PI * 0.5);
    alignment *= alignment;
  }

  // Gentle distance falloff: straight conduit (~0.48) => 1.0; adjacent cross-feed (~0.98) => ~0.79
  const distExcess = Math.max(0, distNorm - THERMAL_CONSTANTS.REFERENCE_DISTANCE_NORM);
  const distanceFactor = clamp(1 / (1 + distExcess * 0.54), 0.45, 1.0);

  return {
    alignment,
    distanceFactor,
    distNorm,
    absDeltaDeg,
    fromNorm: { x: fromX, y: fromY },
    toNorm: { x: toX, y: toY },
  };
}

/**
 * Test a normalized line segment (fromNorm -> toNorm) against all currently
 * blocking radioactive particle trail segments on concentric ring lanes.
 * Uses exact ray-circle intersection against each segment's lane radius.
 *
 * @param {{ x: number, y: number }} fromNorm
 * @param {{ x: number, y: number }} toNorm
 * @param {object[]} particles
 * @returns {{ t: number, pointNorm: { x: number, y: number }, particle: object } | null}
 */
export function findAirflowParticleBlocker(fromNorm, toNorm, particles) {
  if (!Array.isArray(particles) || particles.length === 0) return null;

  const x1 = fromNorm.x;
  const y1 = fromNorm.y;
  const dx = toNorm.x - x1;
  const dy = toNorm.y - y1;
  const a = dx * dx + dy * dy;
  if (a < 1e-8) return null;

  const b = 2 * (x1 * dx + y1 * dy);
  const padRad = HAZARD_CONSTANTS.RAY_HIT_PAD_RAD;
  let earliest = null;

  for (const particle of particles) {
    if (!particle.isBlocking()) continue;

    const r = particle.radiusNorm;
    const c = x1 * x1 + y1 * y1 - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) continue;

    const sqrtDisc = Math.sqrt(disc);
    const inv2a = 0.5 / a;
    const t0 = (-b - sqrtDisc) * inv2a;
    const t1 = (-b + sqrtDisc) * inv2a;

    // Check up to two roots in ascending order along the ray
    for (let k = 0; k < 2; k += 1) {
      const t = k === 0 ? t0 : t1;
      if (t <= 0.001 || t >= 0.999) continue;
      if (earliest && t >= earliest.t) continue;

      const hx = x1 + dx * t;
      const hy = y1 + dy * t;
      const hitAngle = Math.atan2(hy, hx);
      const delta = Math.abs(signedAngleDelta(hitAngle, particle.angleRad));
      if (delta <= particle.halfArcRad + padRad) {
        earliest = {
          t,
          pointNorm: { x: hx, y: hy },
          particle,
        };
      }
    }
  }

  return earliest;
}

/**
 * Advance particle emitters, decay active trail segments exponentially,
 * and remove expired segments in-place.
 * @param {object} world
 * @param {number} dt Fixed timestep in seconds.
 */
export function stepParticles(world, dt) {
  const particles = world.particles;
  const emitters = world.emitters;
  if (!Array.isArray(particles)) return;

  // 1. Decay & drift active particle segments
  let writeIdx = 0;
  for (let i = 0; i < particles.length; i += 1) {
    const p = particles[i];
    p.step(dt);
    if (!p.isExpired()) {
      particles[writeIdx] = p;
      writeIdx += 1;
    }
  }
  particles.length = writeIdx;

  // 2. Orbit emitters and emit new decaying trail segments
  if (Array.isArray(emitters)) {
    for (const emitter of emitters) {
      const spawned = emitter.step(dt);
      if (spawned) {
        if (particles.length >= HAZARD_CONSTANTS.MAX_PARTICLES) {
          particles.shift();
        }
        particles.push(spawned);
      }
    }
  }
}

/**
 * Compute thermodynamic airflow heat transfers from all active bellows
 * into aligned hearths and advance hearth temperatures.
 * @param {object} world
 * @param {number} dt Fixed delta time in seconds.
 */
export function stepThermalTransfer(world, dt) {
  const hearths = world.hearths;
  const bellowsList = world.bellows;
  if (!Array.isArray(hearths) || hearths.length === 0) return;

  const ambientTemp = Number.isFinite(world.ambientTemp)
    ? world.ambientTemp
    : THERMAL_CONSTANTS.BASE_AMBIENT_TEMP;
  const coreRadiusNorm = world.ring?.coreRadiusNorm ?? 0.24;
  const particles = world.particles || [];

  // Reset per-step accumulators
  for (const hearth of hearths) {
    hearth.beginThermalStep();
  }
  if (!Array.isArray(world.transfers)) {
    world.transfers = [];
  } else {
    world.transfers.length = 0;
  }
  if (!Array.isArray(world.blockedTransfers)) {
    world.blockedTransfers = [];
  } else {
    world.blockedTransfers.length = 0;
  }
  if (!Array.isArray(world.couplerFlows)) {
    world.couplerFlows = [];
  } else {
    world.couplerFlows.length = 0;
  }

  // Route pressurized bellows airflow onto aligned, unoccluded, unblocked hearths
  if (Array.isArray(bellowsList)) {
    for (const bellows of bellowsList) {
      if (bellows.pressure < THERMAL_CONSTANTS.MIN_ACTIVE_PRESSURE) continue;

      const candidates = [];
      let totalWeight = 0;
      const pressureRatio = bellows.getPressureRatio();

      for (const hearth of hearths) {
        const hit = evaluateAirflowAlignment(bellows, hearth, coreRadiusNorm);
        if (!hit || hit.alignment < 0.02) continue;

        const blocker = findAirflowParticleBlocker(hit.fromNorm, hit.toNorm, particles);
        if (blocker) {
          world.blockedTransfers.push({
            bellowsId: bellows.id,
            hearthId: hearth.id,
            alignment: hit.alignment,
            pressureRatio,
            flowStrength: clamp(pressureRatio * hit.alignment, 0, 1),
            fromNorm: hit.fromNorm,
            blockedAtNorm: blocker.pointNorm,
            blockerId: blocker.particle.id,
            blockerIntensity: blocker.particle.intensity,
          });
          continue;
        }

        candidates.push({ hearth, hit });
        totalWeight += hit.alignment;
      }

      if (candidates.length === 0) continue;

      // Normalize across multiple simultaneous targets so energy is conserved
      const splitScale = totalWeight > 1 ? 1 / totalWeight : 1;

      for (const { hearth, hit } of candidates) {
        const effectiveShare = hit.alignment * splitScale;
        const heatRate =
          bellows.pressure *
          THERMAL_CONSTANTS.HEAT_GAIN_COEFF *
          effectiveShare *
          hit.distanceFactor *
          hearth.absorbCoeff;

        const flowStrength = clamp(pressureRatio * effectiveShare * hit.distanceFactor, 0, 1);
        const isPrimaryLink = hearth.linkedBellowsIds.includes(bellows.id);

        hearth.addHeatInput(heatRate, flowStrength, bellows.id);

        world.transfers.push({
          bellowsId: bellows.id,
          hearthId: hearth.id,
          alignment: hit.alignment,
          distanceFactor: hit.distanceFactor,
          heatRate,
          flowStrength,
          pressureRatio,
          isPrimaryLink,
          fromNorm: hit.fromNorm,
          toNorm: hit.toNorm,
        });
      }
    }
  }

  // Apply cross-ring thermal bridge couplers (e.g. 35% of Hearth A direct heat bleeds into Hearth B)
  const couplers = world.couplers;
  if (Array.isArray(couplers) && couplers.length > 0) {
    const hearthById = new Map();
    const directHeatById = new Map();
    for (const hearth of hearths) {
      hearthById.set(hearth.id, hearth);
      directHeatById.set(hearth.id, hearth.incomingHeatRate);
    }

    for (const coupler of couplers) {
      const fromH = hearthById.get(coupler.fromHearthId);
      const toH = hearthById.get(coupler.toHearthId);
      if (!fromH || !toH) continue;

      const srcDirect = directHeatById.get(fromH.id) || 0;
      if (srcDirect > 0.05) {
        const bleedHeat = srcDirect * coupler.bleedRatio;
        const strength = clamp(bleedHeat / 80, 0, 1);
        toH.addCoupledHeat(bleedHeat, strength, fromH.id);
        world.couplerFlows.push({
          id: coupler.id,
          fromHearthId: fromH.id,
          toHearthId: toH.id,
          bleedRatio: coupler.bleedRatio,
          heatRate: bleedHeat,
          strength,
          fromAngleRad: fromH.angleRad,
          toAngleRad: toH.angleRad,
          radiusNorm: (fromH.radiusNorm + toH.radiusNorm) * 0.5,
          bidirectional: Boolean(coupler.bidirectional),
        });
      } else {
        world.couplerFlows.push({
          id: coupler.id,
          fromHearthId: fromH.id,
          toHearthId: toH.id,
          bleedRatio: coupler.bleedRatio,
          heatRate: 0,
          strength: 0,
          fromAngleRad: fromH.angleRad,
          toAngleRad: toH.angleRad,
          radiusNorm: (fromH.radiusNorm + toH.radiusNorm) * 0.5,
          bidirectional: Boolean(coupler.bidirectional),
        });
      }

      if (coupler.bidirectional) {
        const revDirect = directHeatById.get(toH.id) || 0;
        if (revDirect > 0.05) {
          const revBleed = revDirect * coupler.bleedRatio;
          const revStrength = clamp(revBleed / 80, 0, 1);
          fromH.addCoupledHeat(revBleed, revStrength, toH.id);
          world.couplerFlows.push({
            id: `${coupler.id}-rev`,
            fromHearthId: toH.id,
            toHearthId: fromH.id,
            bleedRatio: coupler.bleedRatio,
            heatRate: revBleed,
            strength: revStrength,
            fromAngleRad: toH.angleRad,
            toAngleRad: fromH.angleRad,
            radiusNorm: (fromH.radiusNorm + toH.radiusNorm) * 0.5,
            bidirectional: true,
          });
        }
      }
    }
  }

  // Integrate every hearth with exact exponential cooling/heating + thermal inertia
  for (const hearth of hearths) {
    hearth.step(dt, ambientTemp);
  }
}

/**
 * Sample a normalized oscillation waveform in [-1, +1] at phase progress [0, 1).
 * First half [0, 0.5) represents Expansion (>= 0); second half [0.5, 1) Contraction (< 0).
 * @param {'sine' | 'square'} waveform
 * @param {number} phaseProgress Normalized position within one full period [0, 1).
 * @returns {number}
 */
export function sampleAmbientWave(waveform, phaseProgress) {
  const u = ((phaseProgress % 1) + 1) % 1;
  if (waveform === 'square') {
    return u < 0.5 ? 1 : -1;
  }
  return Math.sin(u * TWO_PI);
}

/**
 * Create a clean ambient Expansion/Contraction cycle state object.
 * @param {object | null} [config]
 */
export function createAmbientCycleState(config = null) {
  const waveform = config?.waveform === 'square' ? 'square' : 'sine';
  const periodSec = Math.max(1, config?.periodSec ?? AMBIENT_CONSTANTS.DEFAULT_PERIOD_SEC);
  const baseTemp = config?.baseTemp ?? AMBIENT_CONSTANTS.DEFAULT_BASE_TEMP;
  const amplitude = Math.max(0, config?.amplitude ?? AMBIENT_CONSTANTS.DEFAULT_AMPLITUDE);
  const minTemp = config?.minTemp ?? AMBIENT_CONSTANTS.MIN_AMBIENT_TEMP;
  const maxTemp = Math.max(minTemp, config?.maxTemp ?? AMBIENT_CONSTANTS.MAX_AMBIENT_TEMP);
  const phaseOffset = (((config?.phaseOffset ?? 0) % 1) + 1) % 1;
  const warningWindowSec = Math.max(0, config?.warningWindowSec ?? AMBIENT_CONSTANTS.WARNING_WINDOW_SEC);
  const rawInv = config?.inversionPulse || null;
  const inversionPulse = rawInv
    ? {
        intervalSec: Math.max(3, rawInv.intervalSec ?? 12.0),
        durationSec: Math.max(0.5, rawInv.durationSec ?? 2.1),
        warningSec: Math.max(0.3, rawInv.warningSec ?? 1.4),
        flashTemp: rawInv.flashTemp ?? minTemp,
        backlashThreshold: clamp(rawInv.backlashThreshold ?? 0.72, 0.3, 0.98),
        pressurePenalty: clamp(rawInv.pressurePenalty ?? 0.38, 0.05, 0.9),
        volumePenalty: clamp(rawInv.volumePenalty ?? 0.22, 0, 0.8),
        nextAtSec: Math.max(1, rawInv.firstAtSec ?? rawInv.intervalSec ?? 4.0),
        remainingSec: 0,
      }
    : null;

  const state = {
    waveform,
    periodSec,
    baseTemp,
    amplitude,
    minTemp,
    maxTemp,
    phaseOffset,
    warningWindowSec,
    inversionPulse,
    elapsed: 0,
    phaseProgress: phaseOffset,
    waveValue: 0,
    phase: 'EXPANSION',
    phaseProgressLocal: 0,
    ambientTemp: baseTemp,
    timeToNextPhase: periodSec * 0.5,
    isWarning: false,
    phaseFlipped: false,
    isInverted: false,
    inversionWarning: false,
    inversionTriggered: false,
    inversionCount: 0,
    cycleIndex: 0,
  };

  _syncAmbientCycleDerived(state, false);
  return state;
}

function _syncAmbientCycleDerived(cycle, detectFlip) {
  const totalPeriods = cycle.elapsed / cycle.periodSec + cycle.phaseOffset;
  const progress = ((totalPeriods % 1) + 1) % 1;
  const baseWave = sampleAmbientWave(cycle.waveform, progress);
  const basePhase = progress < 0.5 ? 'EXPANSION' : 'CONTRACTION';
  const halfProgress = progress < 0.5 ? progress : progress - 0.5;
  const baseTimeToFlip = Math.max(0, (0.5 - halfProgress) * cycle.periodSec);

  const prevPhase = cycle.phase;
  let effectivePhase = basePhase;
  let effectiveWave = baseWave;
  let effectiveTemp = clamp(cycle.baseTemp + baseWave * cycle.amplitude, cycle.minTemp, cycle.maxTemp);
  let effectiveTimeToFlip = baseTimeToFlip;

  cycle.inversionTriggered = false;
  cycle.inversionWarning = false;

  const inv = cycle.inversionPulse;
  if (inv) {
    if (inv.remainingSec > 0) {
      effectivePhase = 'CONTRACTION';
      effectiveWave = -1;
      effectiveTemp = clamp(inv.flashTemp, cycle.minTemp, cycle.maxTemp);
      effectiveTimeToFlip = inv.remainingSec;
      cycle.isInverted = true;
    } else {
      cycle.isInverted = false;
      if (detectFlip && cycle.elapsed >= inv.nextAtSec) {
        if (basePhase === 'EXPANSION') {
          // Trigger sudden Flash-Contraction pulse during Expansion!
          inv.remainingSec = inv.durationSec;
          inv.nextAtSec = cycle.elapsed + inv.intervalSec;
          effectivePhase = 'CONTRACTION';
          effectiveWave = -1;
          effectiveTemp = clamp(inv.flashTemp, cycle.minTemp, cycle.maxTemp);
          effectiveTimeToFlip = inv.durationSec;
          cycle.isInverted = true;
          cycle.inversionTriggered = true;
          cycle.inversionCount += 1;
        } else {
          // Wait quietly until next Expansion window before arming next inversion
          inv.nextAtSec = cycle.elapsed + Math.max(0.25, baseTimeToFlip + 0.8);
        }
      } else if (basePhase === 'EXPANSION') {
        const untilInv = inv.nextAtSec - cycle.elapsed;
        if (untilInv > 0 && untilInv <= inv.warningSec) {
          cycle.inversionWarning = true;
        }
      }
    }
  } else {
    cycle.isInverted = false;
  }

  cycle.phaseFlipped = detectFlip && effectivePhase !== prevPhase;
  cycle.phaseProgress = progress;
  cycle.phaseProgressLocal = clamp(halfProgress * 2, 0, 1);
  cycle.waveValue = effectiveWave;
  cycle.phase = effectivePhase;
  cycle.cycleIndex = Math.floor(totalPeriods);
  cycle.ambientTemp = effectiveTemp;
  cycle.timeToNextPhase = effectiveTimeToFlip;
  cycle.isWarning = cycle.inversionWarning || effectiveTimeToFlip <= cycle.warningWindowSec;
}

/**
 * Advance the global ambient Expansion/Contraction cycle and synchronize `world.ambientTemp`.
 * Applies bladder backlash punishment when a sudden Thermal Inversion Pulse fires.
 * @param {object} world
 * @param {number} dt Fixed timestep in seconds.
 */
export function stepAmbientCycle(world, dt) {
  const cycle = world.ambientCycle;
  if (!cycle || !Number.isFinite(dt) || dt <= 0) return;

  if (cycle.inversionPulse && cycle.inversionPulse.remainingSec > 0) {
    cycle.inversionPulse.remainingSec = Math.max(0, cycle.inversionPulse.remainingSec - dt);
  }

  cycle.elapsed += dt;
  _syncAmbientCycleDerived(cycle, true);
  world.ambientTemp = cycle.ambientTemp;

  // Thermal Inversion backlash vents over-compressed bladders!
  if (cycle.inversionTriggered && Array.isArray(world.bellows)) {
    const inv = cycle.inversionPulse;
    world.inversionBacklashIds = [];
    for (const bellows of world.bellows) {
      if (bellows.getPressureRatio() >= inv.backlashThreshold || bellows.compression >= 0.88) {
        bellows.pressure *= (1 - inv.pressurePenalty);
        bellows.volume = Math.max(0, bellows.volume - bellows.maxVolume * inv.volumePenalty);
        world.inversionBacklashIds.push(bellows.id);
      }
    }
  } else if (Array.isArray(world.inversionBacklashIds) && world.inversionBacklashIds.length > 0) {
    world.inversionBacklashIds.length = 0;
  }
}

/**
 * Create a clean stabilization lock tracker for the level target timer.
 * @param {object | null} [config]
 */
export function createStabilizationState(config = null) {
  const targetSec = Math.max(1, config?.targetSec ?? STABILIZATION_CONSTANTS.DEFAULT_TARGET_SEC);
  const decayRate = Math.max(0, config?.decayRate ?? STABILIZATION_CONSTANTS.DEFAULT_DECAY_RATE);
  return {
    targetSec,
    decayRate,
    progressSec: 0,
    ratio: 0,
    safeCount: 0,
    totalCount: 0,
    allSafe: false,
    isDraining: false,
    isComplete: false,
  };
}

/**
 * Update stabilization lock progress based on how many hearths hold inside their safe bands.
 * @param {object} world
 * @param {number} dt Fixed timestep in seconds.
 */
export function stepStabilization(world, dt) {
  const stab = world.stabilization;
  const hearths = world.hearths;
  if (!stab || !Array.isArray(hearths) || hearths.length === 0) return;

  let safeCount = 0;
  for (const hearth of hearths) {
    if (hearth.isInSafeZone()) safeCount += 1;
  }

  stab.safeCount = safeCount;
  stab.totalCount = hearths.length;
  stab.allSafe = safeCount === hearths.length;

  if (stab.allSafe) {
    stab.progressSec = Math.min(stab.targetSec, stab.progressSec + dt);
    stab.isDraining = false;
  } else {
    const prev = stab.progressSec;
    stab.progressSec = Math.max(0, stab.progressSec - stab.decayRate * dt);
    stab.isDraining = stab.progressSec < prev;
  }

  stab.ratio = clamp(stab.progressSec / stab.targetSec, 0, 1);
  stab.isComplete = stab.ratio >= 1 - 1e-6;
}

/**
 * Advance simulation physics by one fixed timestep.
 * @param {object} world
 * @param {number} dt Fixed delta time in seconds.
 */
export function stepPhysics(world, dt) {
  world.cycleTime += dt;

  stepAmbientCycle(world, dt);

  if (Array.isArray(world.bellows)) {
    for (const bellows of world.bellows) {
      bellows.step(dt);
    }
  }

  stepParticles(world, dt);
  stepThermalTransfer(world, dt);
  stepStabilization(world, dt);
}
