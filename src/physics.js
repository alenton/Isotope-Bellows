/**
 * G1135 — Isotope Bellows
 * Physics simulation module (Phase 1 scaffold).
 *
 * Half-life pressure decay, thermal cycles, and airflow routing
 * are implemented in Block A (Phases 2–6).
 */

export const PHYSICS_CONSTANTS = Object.freeze({
  FIXED_DT: 1 / 60,
  MAX_DT: 0.05,
  MAX_ACCUMULATED_DT: 0.25,
});

/**
 * Advance simulation physics by one fixed timestep.
 * @param {object} world
 * @param {number} dt Fixed delta time in seconds.
 */
export function stepPhysics(world, dt) {
  world.cycleTime += dt;
}
