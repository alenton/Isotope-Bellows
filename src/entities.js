/**
 * G1135 — Isotope Bellows
 * Entity models & world state factory (Phase 1 scaffold).
 *
 * Bellows rigs, alignment nozzles, isotope hearths, and particle
 * trail structures are introduced in Phases 2–6.
 */

/**
 * Create a clean initial world state container for a level.
 * @param {object | null} levelConfig
 */
export function createEmptyWorldState(levelConfig = null) {
  return {
    level: levelConfig,
    cycleTime: 0,
    bellows: [],
    nozzles: [],
    hearths: [],
    particles: [],
  };
}
