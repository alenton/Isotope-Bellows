/**
 * G1135 — Isotope Bellows
 * Level manifest and sector configuration module (Phase 1 scaffold).
 *
 * Playable cyclotron sector definitions are added in later phases.
 */

export const LEVEL_MANIFEST = Object.freeze([
  Object.freeze({
    id: 1,
    code: '01',
    name: 'Calibration Ring',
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
