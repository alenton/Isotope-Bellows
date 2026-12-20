/**
 * G1135 — Isotope Bellows
 * Procedural Web Audio synthesizer module (Phase 1 scaffold).
 *
 * Pneumatic bellows, valve, and thermal alarm synthesis are added in later phases.
 */

export class AudioEngine {
  constructor() {
    this._muted = false;
    this._unlocked = false;
  }

  /**
   * Prepare audio context after first user gesture (no-op in Phase 1).
   */
  unlock() {
    this._unlocked = true;
  }

  /**
   * @param {boolean} muted
   */
  setMuted(muted) {
    this._muted = Boolean(muted);
  }

  /**
   * @returns {boolean}
   */
  isMuted() {
    return this._muted;
  }

  /**
   * Release audio resources on teardown.
   */
  dispose() {
    this._unlocked = false;
  }
}
