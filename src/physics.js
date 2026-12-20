/**
 * G1135 — Isotope Bellows
 * Core physics simulation module (Phase 3 — Half-Life Decay Physics).
 *
 * Implements exact exponential half-life decay:
 *   P(t) = P_0 * (0.5)^(t / t_{1/2})
 */

export const PHYSICS_CONSTANTS = Object.freeze({
  FIXED_DT: 1 / 60,
  MAX_DT: 0.05,
  MAX_ACCUMULATED_DT: 0.25,
  MIN_HALF_LIFE_SEC: 0.05,
});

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
 * Because (0.5)^(a/h) * (0.5)^(b/h) === (0.5)^((a+b)/h), fixed-step
 * application matches closed-form decay P(t) = P_0 * (0.5)^(t / t_{1/2}).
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
 * Advance simulation physics by one fixed timestep.
 * @param {object} world
 * @param {number} dt Fixed delta time in seconds.
 */
export function stepPhysics(world, dt) {
  world.cycleTime += dt;

  if (Array.isArray(world.bellows)) {
    for (const bellows of world.bellows) {
      bellows.step(dt);
    }
  }
}
