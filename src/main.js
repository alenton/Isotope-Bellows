/**
 * G1135 — Isotope Bellows
 * Entry point, finite state machine, responsive canvas sizing,
 * and 60 FPS delta-time game loop (Phase 1 foundation).
 */

import { AudioEngine } from './audio.js';
import { angularDistance, cartesianToPolar, createEmptyWorldState, snapToRingGrid } from './entities.js';
import { getLevelByIndex, getLevelCount } from './levels.js';
import { PHYSICS_CONSTANTS, stepPhysics } from './physics.js';
import { CyclotronRenderer } from './renderer.js';

export const GAME_STATES = Object.freeze({
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  LEVEL_CLEAR: 'LEVEL_CLEAR',
  GAME_OVER: 'GAME_OVER',
});

const VALID_STATES = new Set(Object.values(GAME_STATES));

/**
 * Resolve required DOM elements once on boot.
 */
function getDomRefs() {
  const app = document.getElementById('app');
  const stageWrap = document.getElementById('stage-wrap');
  const canvas = document.getElementById('game-canvas');

  if (!app || !stageWrap || !(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing required application shell DOM nodes.');
  }

  return {
    app,
    stageWrap,
    canvas,
    stateBadge: document.getElementById('hud-state-badge'),
    cycleText: document.getElementById('hud-cycle'),
    lockText: document.getElementById('hud-lock'),
    sectorText: document.getElementById('hud-sector'),
    fpsText: document.getElementById('hud-fps'),
    dtText: document.getElementById('hud-dt'),
    viewportText: document.getElementById('hud-viewport'),
    polarText: document.getElementById('hud-polar'),
    elapsedText: document.getElementById('hud-elapsed'),
    clearTime: document.getElementById('clear-time'),
    clearSector: document.getElementById('clear-sector'),
    clearSummary: document.getElementById('clear-summary'),
    gameoverReason: document.getElementById('gameover-reason'),
    gameoverTime: document.getElementById('gameover-time'),
    gameoverCause: document.getElementById('gameover-cause'),
    btnStart: document.getElementById('btn-start'),
    btnNextLevel: document.getElementById('btn-next-level'),
    btnPrevSector: document.getElementById('btn-prev-sector'),
    btnNextSector: document.getElementById('btn-next-sector'),
    btnClearMenu: document.getElementById('btn-clear-menu'),
    btnRetry: document.getElementById('btn-retry'),
    btnGameoverMenu: document.getElementById('btn-gameover-menu'),
    btnMute: document.getElementById('btn-mute'),
    debugButtons: Array.from(document.querySelectorAll('[data-set-state]')),
  };
}

class GameApp {
  constructor() {
    this.dom = getDomRefs();
    this.renderer = new CyclotronRenderer(this.dom.canvas);
    this.audio = new AudioEngine();

    this.state = GAME_STATES.MENU;
    this.levelIndex = 0;
    this.world = createEmptyWorldState(getLevelByIndex(this.levelIndex));

    // Timing & fixed-step accumulator state
    this.rafId = 0;
    this.running = false;
    this.lastTimestamp = 0;
    this.accumulator = 0;
    this.stateElapsed = 0;
    this.runElapsed = 0;

    // Telemetry sampling
    this.fpsSampleTime = 0;
    this.fpsFrameCount = 0;
    this.smoothedDtMs = PHYSICS_CONSTANTS.FIXED_DT * 1000;
    this.lastHudClock = '';
    this.lastCycleText = '';
    this.lastLockText = '';

    // Pointer hover & bellows interaction state in logical canvas coordinates
    this.pointer = { active: false, x: 0, y: 0, downX: 0, downY: 0, id: null };
    this.hoverSnap = null;
    this.hoveredBellows = null;
    this.hoveredHearth = null;
    this.hoveredParticle = null;
    this.activeDragBellows = null;
    this.selectedBellowsId = this.world.bellows[0]?.id ?? null;
    this.sharedPumpKeys = new Set();
    this.rotateLeftKeys = new Set();
    this.rotateRightKeys = new Set();
    this.lastPolarText = '';

    // Accessibility motion preference
    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.motionQuery.matches;

    this._resizeObserver = null;
    this._bindHandlers();
    this._handleResize();
    this._applyStateUI(GAME_STATES.MENU);
  }

  _bindHandlers() {
    this._onFrame = this._loop.bind(this);
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onBlur = this._releaseAllInputs.bind(this);
    this._onResize = this._handleResize.bind(this);
    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerLeave = this._handlePointerLeave.bind(this);
    this._onDoubleClick = this._handleDoubleClick.bind(this);
    this._onMotionChange = (event) => {
      this.reducedMotion = event.matches;
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    this.dom.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.dom.canvas.addEventListener('pointermove', this._onPointerMove);
    this.dom.canvas.addEventListener('pointerup', this._onPointerUp);
    this.dom.canvas.addEventListener('pointercancel', this._onPointerUp);
    this.dom.canvas.addEventListener('pointerleave', this._onPointerLeave);
    this.dom.canvas.addEventListener('dblclick', this._onDoubleClick);
    this.motionQuery.addEventListener('change', this._onMotionChange);

    if (typeof ResizeObserver === 'function') {
      this._resizeObserver = new ResizeObserver(this._onResize);
      this._resizeObserver.observe(this.dom.stageWrap);
    }

    // Primary overlay actions
    this.dom.btnStart?.addEventListener('click', () => {
      this.audio.unlock();
      this.startRun();
    });

    this.dom.btnNextLevel?.addEventListener('click', () => {
      this.audio.unlock();
      this.advanceLevel(1);
    });

    this.dom.btnPrevSector?.addEventListener('click', () => {
      this.audio.unlock();
      this.selectLevel(this.levelIndex - 1);
    });

    this.dom.btnNextSector?.addEventListener('click', () => {
      this.audio.unlock();
      this.selectLevel(this.levelIndex + 1);
    });

    this.dom.btnRetry?.addEventListener('click', () => {
      this.audio.unlock();
      this.startRun();
    });

    this.dom.btnClearMenu?.addEventListener('click', () => {
      this.setState(GAME_STATES.MENU);
    });

    this.dom.btnGameoverMenu?.addEventListener('click', () => {
      this.setState(GAME_STATES.MENU);
    });

    this.dom.btnMute?.addEventListener('click', () => {
      this.audio.unlock();
      this._toggleMute();
    });

    // Phase 1 state machine preview controls
    for (const button of this.dom.debugButtons) {
      button.addEventListener('click', () => {
        this.audio.unlock();
        const target = button.dataset.setState;
        if (target === GAME_STATES.PLAYING) {
          this.startRun();
        } else if (target === GAME_STATES.GAME_OVER) {
          this.setState(GAME_STATES.GAME_OVER, {
            cause: 'SIM FAULT',
            reason: 'Manual breach preview triggered via FSM diagnostic strip.',
          });
        } else if (target) {
          this.setState(target);
        }
      });
    }
  }

  /**
   * Jump to a registered sector index (wrapping cleanly) and restart into PLAYING if active.
   * @param {number} index
   */
  selectLevel(index) {
    const count = getLevelCount();
    this.levelIndex = ((index % count) + count) % count;
    if (this.state === GAME_STATES.PLAYING) {
      this.startRun();
    } else {
      this.world = createEmptyWorldState(getLevelByIndex(this.levelIndex));
      this.selectedBellowsId = this.world.bellows[0]?.id ?? null;
      this._applyStateUI(this.state);
    }
  }

  /**
   * Advance to the next sector (wrapping back to Sector 01 after the final sector) and engage.
   * @param {number} [delta=1]
   */
  advanceLevel(delta = 1) {
    const count = getLevelCount();
    this.levelIndex = ((this.levelIndex + delta) % count + count) % count;
    this.startRun();
  }

  /**
   * Reset active sector state and transition into PLAYING.
   */
  startRun() {
    this._releaseAllInputs();
    this.hoveredBellows = null;
    this.hoveredHearth = null;
    this.hoveredParticle = null;
    this.hoverSnap = null;
    this.world = createEmptyWorldState(getLevelByIndex(this.levelIndex));
    this.selectedBellowsId = this.world.bellows[0]?.id ?? null;
    this.audio.resetRunState();
    this.renderer.resetVfx();
    this.accumulator = 0;
    this.runElapsed = 0;
    this.lastHudClock = '';
    this.lastCycleText = '';
    this.lastLockText = '';
    this.setState(GAME_STATES.PLAYING);
    if (this.pointer.active) {
      this._updateHoverState();
    }
  }

  /**
   * Transition the finite state machine to a validated state.
   * @param {string} nextState Target state from GAME_STATES.
   * @param {object} [payload] Optional transition context.
   */
  setState(nextState, payload = {}) {
    if (!VALID_STATES.has(nextState)) {
      throw new Error(`Invalid game state transition target: "${nextState}"`);
    }

    const previousState = this.state;
    this.state = nextState;
    this.stateElapsed = 0;

    if (previousState !== nextState && nextState === GAME_STATES.PLAYING) {
      this.lastTimestamp = performance.now();
    }

    if (nextState !== GAME_STATES.PLAYING) {
      this._releaseAllInputs();
      this.renderer.resetVfx();
      this.hoverSnap = null;
      this.hoveredBellows = null;
      this.hoveredHearth = null;
      this.hoveredParticle = null;
      this._setPolarReadout('POLAR --');
      this._setCycleReadout('STANDBY', 'STANDBY', false);
      this._setLockReadout('0/4 · 0%', 'IDLE');
    } else if (this.pointer.active) {
      this._updateHoverState();
    }

    if (previousState !== nextState) {
      if (nextState === GAME_STATES.LEVEL_CLEAR) {
        this.audio.playLevelClearChime();
      } else if (nextState === GAME_STATES.GAME_OVER) {
        this.audio.playGameOverChime(payload.cause || 'FAULT');
      }
    }

    this._applyStateUI(nextState, payload);
  }

  _applyStateUI(state, payload = {}) {
    const level = getLevelByIndex(this.levelIndex);
    const totalLevels = String(getLevelCount()).padStart(2, '0');

    this.dom.app.dataset.state = state;

    if (this.dom.stateBadge) {
      this.dom.stateBadge.textContent = state;
    }

    if (this.dom.sectorText) {
      this.dom.sectorText.textContent = `${level.code} / ${totalLevels}`;
      if (this.dom.sectorText.setAttribute) {
        this.dom.sectorText.setAttribute('title', level.name);
      }
    }

    if (state !== GAME_STATES.PLAYING) {
      this._setCycleReadout('STANDBY', 'STANDBY', false);
      this._setLockReadout(`0/${this.world.hearths.length} · 0%`, 'IDLE');
    }

    for (const button of this.dom.debugButtons) {
      const isActive = button.dataset.setState === state;
      button.classList.toggle('is-active', isActive);
      button.setAttribute('aria-pressed', String(isActive));
    }

    if (state === GAME_STATES.LEVEL_CLEAR) {
      if (this.dom.clearTime) {
        this.dom.clearTime.textContent = `${this.runElapsed.toFixed(1)}s`;
      }
      if (this.dom.clearSector) {
        this.dom.clearSector.textContent = level.code;
      }
      if (this.dom.clearSummary) {
        this.dom.clearSummary.textContent = `Sector ${level.code} (${level.name}) stabilized within target containment band.`;
      }
      if (this.dom.btnNextLevel) {
        this.dom.btnNextLevel.textContent =
          this.levelIndex < getLevelCount() - 1 ? 'NEXT SECTOR' : 'REPLAY SECTOR 01';
      }
    }

    if (state === GAME_STATES.GAME_OVER) {
      if (this.dom.gameoverTime) {
        this.dom.gameoverTime.textContent = `${this.runElapsed.toFixed(1)}s`;
      }
      if (this.dom.gameoverCause) {
        this.dom.gameoverCause.textContent = payload.cause || 'FAULT';
      }
      if (this.dom.gameoverReason) {
        this.dom.gameoverReason.textContent =
          payload.reason || 'Critical thermal threshold exceeded. Reset rig to retry containment.';
      }
    }
  }

  _handleKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const key = event.key;
    const lower = key.toLowerCase();
    const isButtonFocused = event.target instanceof HTMLButtonElement;

    // Global SFX mute toggle
    if (lower === 'm') {
      event.preventDefault();
      this.audio.unlock();
      this._toggleMute();
      return;
    }

    if (this.state === GAME_STATES.MENU && (key === 'Enter' || key === ' ')) {
      if (isButtonFocused) return;
      event.preventDefault();
      this.audio.unlock();
      this.startRun();
      return;
    }

    if (lower === 'r' && this.state !== GAME_STATES.MENU) {
      event.preventDefault();
      this.audio.unlock();
      this.startRun();
      return;
    }

    if (key === 'Escape' && this.state !== GAME_STATES.MENU) {
      event.preventDefault();
      this.setState(GAME_STATES.MENU);
      return;
    }

    if (this.state !== GAME_STATES.PLAYING) {
      return;
    }

    // Tab cycles selected bellows rig (Shift+Tab cycles backwards)
    if (key === 'Tab') {
      if (this.world.bellows.length > 0) {
        event.preventDefault();
        this.audio.unlock();
        this._cycleSelectedBellows(event.shiftKey ? -1 : 1);
      }
      return;
    }

    // Keys 1-6 select and compress the matching bellows rig
    if (key >= '1' && key <= '6') {
      const keyIndex = Number(key);
      const bellows = this._findBellowsByKey(keyIndex);
      if (bellows) {
        event.preventDefault();
        this.audio.unlock();
        this._selectBellows(bellows);
        const holdCode = event.code || `Digit${keyIndex}`;
        bellows.setKeyHeld(holdCode, true);
        if (!event.repeat) {
          const pumpAmt = Math.max(0.35, bellows.getVolumeRatio());
          bellows.triggerClickPulse(0.16);
          this.audio.playBellowsPump(pumpAmt, bellows.id);
          this.renderer.spawnCompressionShockwave(bellows, pumpAmt);
        }
      }
      return;
    }

    // W or Space compresses the currently selected bellows rig
    if (event.code === 'Space' || key === ' ' || lower === 'w') {
      const sharedCode = event.code === 'Space' || key === ' ' ? 'Space' : 'KeyW';
      const selected = this._getSelectedBellows();
      if (selected) {
        event.preventDefault();
        this.audio.unlock();
        this.sharedPumpKeys.add(sharedCode);
        this._syncSharedRigInputs();
        if (!event.repeat) {
          const pumpAmt = Math.max(0.35, selected.getVolumeRatio());
          selected.triggerClickPulse(0.16);
          this.audio.playBellowsPump(pumpAmt, selected.id);
          this.renderer.spawnCompressionShockwave(selected, pumpAmt);
        }
      }
      return;
    }

    // Q / A rotate selected bellows nozzle counter-clockwise
    if (lower === 'q' || lower === 'a') {
      const rotCode = lower === 'q' ? 'KeyQ' : 'KeyA';
      if (this._getSelectedBellows()) {
        event.preventDefault();
        this.audio.unlock();
        this.rotateLeftKeys.add(rotCode);
        this._syncSharedRigInputs();
      }
      return;
    }

    // E / D rotate selected bellows nozzle clockwise
    if (lower === 'e' || lower === 'd') {
      const rotCode = lower === 'e' ? 'KeyE' : 'KeyD';
      if (this._getSelectedBellows()) {
        event.preventDefault();
        this.audio.unlock();
        this.rotateRightKeys.add(rotCode);
        this._syncSharedRigInputs();
      }
    }
  }

  _handleKeyUp(event) {
    const key = event.key;
    const lower = key.toLowerCase();
    const isSpace = event.code === 'Space' || key === ' ';

    if (isSpace || lower === 'w') {
      const sharedCode = isSpace ? 'Space' : 'KeyW';
      this.sharedPumpKeys.delete(sharedCode);
      this._syncSharedRigInputs();
      return;
    }

    if (lower === 'q' || lower === 'a') {
      this.rotateLeftKeys.delete(lower === 'q' ? 'KeyQ' : 'KeyA');
      this._syncSharedRigInputs();
      return;
    }

    if (lower === 'e' || lower === 'd') {
      this.rotateRightKeys.delete(lower === 'e' ? 'KeyE' : 'KeyD');
      this._syncSharedRigInputs();
      return;
    }

    const keyCode = event.code || (key >= '1' && key <= '6' ? `Digit${key}` : null);
    if (!keyCode) return;

    for (const bellows of this.world.bellows) {
      bellows.setKeyHeld(keyCode, false);
    }
  }

  _handlePointerDown(event) {
    if (this.state !== GAME_STATES.PLAYING) return;
    if (event.button !== undefined && event.button !== 0) return;

    const rect = this.dom.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    this.pointer.active = true;
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.downX = x;
    this.pointer.downY = y;
    this.pointer.id = event.pointerId ?? null;

    const hit = this._hitTestBellows(x, y);
    if (hit) {
      event.preventDefault();
      this.audio.unlock();
      this._selectBellows(hit);
      this.activeDragBellows = hit;
      const pumpAmt = Math.max(0.35, hit.getVolumeRatio());
      hit.setPointerHeld(true);
      hit.triggerClickPulse(0.16);
      this.audio.playBellowsPump(pumpAmt, hit.id);
      this.renderer.spawnCompressionShockwave(hit, pumpAmt);
      this.hoverSnap = null;
      this._setCanvasCursor('grabbing');

      if (typeof this.dom.canvas.setPointerCapture === 'function' && event.pointerId !== undefined) {
        try {
          this.dom.canvas.setPointerCapture(event.pointerId);
        } catch {
          // Ignore synthetic events without an active pointer ID
        }
      }
    }
  }

  _handlePointerUp(event) {
    if (this.activeDragBellows) {
      this.activeDragBellows.setPointerHeld(false);
      this.activeDragBellows.isDraggingNozzle = false;
      this.activeDragBellows = null;
    }

    if (typeof this.dom.canvas.releasePointerCapture === 'function' && event.pointerId !== undefined) {
      try {
        if (this.dom.canvas.hasPointerCapture?.(event.pointerId)) {
          this.dom.canvas.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore synthetic release errors
      }
    }

    this.pointer.id = null;
    if (this.state === GAME_STATES.PLAYING && this.pointer.active) {
      this._updateHoverState();
    }
  }

  _handleDoubleClick(event) {
    if (this.state !== GAME_STATES.PLAYING) return;
    const rect = this.dom.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const hit = this._hitTestBellows(x, y);
    if (hit) {
      event.preventDefault();
      this._selectBellows(hit);
      hit.setNozzleTargetOffsetDeg(0);
    }
  }

  _releaseAllInputs() {
    this.activeDragBellows = null;
    this.pointer.id = null;
    this.sharedPumpKeys.clear();
    this.rotateLeftKeys.clear();
    this.rotateRightKeys.clear();
    for (const bellows of this.world.bellows) {
      bellows.releaseAllInputs();
    }
    this._setCanvasCursor('crosshair');
  }

  _syncSharedRigInputs() {
    const selected = this._getSelectedBellows();
    const rotDir = (this.rotateRightKeys.size > 0 ? 1 : 0) - (this.rotateLeftKeys.size > 0 ? 1 : 0);

    for (const bellows of this.world.bellows) {
      const isActive = bellows === selected;
      bellows.setKeyHeld('Space', isActive && this.sharedPumpKeys.has('Space'));
      bellows.setKeyHeld('KeyW', isActive && this.sharedPumpKeys.has('KeyW'));
      bellows.setRotationInput(isActive ? rotDir : 0);
    }
  }

  _cycleSelectedBellows(step) {
    const list = this.world.bellows;
    if (list.length === 0) return;
    const currentIdx = Math.max(0, list.findIndex((b) => b.id === this.selectedBellowsId));
    const nextIdx = (currentIdx + step + list.length) % list.length;
    this._selectBellows(list[nextIdx]);
    this._updateBellowsTelemetry(list[nextIdx]);
  }

  _findBellowsByKey(keyIndex) {
    return this.world.bellows.find((b) => b.keyIndex === keyIndex) || null;
  }

  _getSelectedBellows() {
    if (this.selectedBellowsId) {
      const match = this.world.bellows.find((b) => b.id === this.selectedBellowsId);
      if (match) return match;
    }
    return this.world.bellows[0] || null;
  }

  _selectBellows(target) {
    this.selectedBellowsId = target.id;
    for (const bellows of this.world.bellows) {
      bellows.isSelected = bellows.id === target.id;
    }
    this._syncSharedRigInputs();
  }

  _toggleMute() {
    const nextMuted = !this.audio.isMuted();
    this.audio.setMuted(nextMuted);
    if (this.dom.btnMute) {
      this.dom.btnMute.textContent = nextMuted ? 'MUTED' : 'SFX ON';
      this.dom.btnMute.classList.toggle('is-muted', nextMuted);
      this.dom.btnMute.setAttribute('aria-pressed', String(nextMuted));
    }
  }

  _setCanvasCursor(cursor) {
    if (this.dom.canvas.style) {
      this.dom.canvas.style.cursor = cursor;
    }
  }

  _hitTestBellows(x, y) {
    const metrics = this.renderer.getRingMetrics();
    for (const bellows of this.world.bellows) {
      if (bellows.hitTest(metrics, x, y, 10)) {
        return bellows;
      }
    }
    return null;
  }

  _hitTestHearth(x, y) {
    const metrics = this.renderer.getRingMetrics();
    for (const hearth of this.world.hearths) {
      if (hearth.hitTest(metrics, x, y, 6)) {
        return hearth;
      }
    }
    return null;
  }

  _hitTestParticle(x, y) {
    const particles = this.world.particles;
    if (!Array.isArray(particles) || particles.length === 0) return null;
    const polar = cartesianToPolar(this.renderer.getRingMetrics(), x, y);
    let best = null;

    for (const p of particles) {
      if (Math.abs(polar.radiusNorm - p.radiusNorm) > p.laneWidthNorm * 0.52) continue;
      if (Math.abs(angularDistance(polar.angleRad, p.angleRad)) > p.halfArcRad + 0.03) continue;
      if (!best || p.intensity > best.intensity) {
        best = p;
      }
    }
    return best;
  }

  _handleResize() {
    const rect = this.dom.stageWrap.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.renderer.resize(width, height, dpr);

    if (this.dom.viewportText) {
      this.dom.viewportText.textContent = `${width} × ${height} @ ${dpr.toFixed(1)}x`;
    }

    if (this.pointer.active && this.state === GAME_STATES.PLAYING) {
      this._updateHoverState();
    }
  }

  _handlePointerMove(event) {
    const rect = this.dom.canvas.getBoundingClientRect();
    this.pointer.active = true;
    this.pointer.x = event.clientX - rect.left;
    this.pointer.y = event.clientY - rect.top;

    if (this.state !== GAME_STATES.PLAYING) return;

    if (this.activeDragBellows) {
      const dragDist = Math.hypot(
        this.pointer.x - this.pointer.downX,
        this.pointer.y - this.pointer.downY,
      );
      if (dragDist >= 6) {
        this.activeDragBellows.isDraggingNozzle = true;
        this.activeDragBellows.aimNozzleTowardPoint(
          this.renderer.getRingMetrics(),
          this.pointer.x,
          this.pointer.y,
        );
      }
      this._setCanvasCursor('grabbing');
      this._updateBellowsTelemetry(this.activeDragBellows);
      return;
    }

    this._updateHoverState();
  }

  _handlePointerLeave() {
    this.pointer.active = false;
    this.hoverSnap = null;
    if (this.hoveredBellows) {
      this.hoveredBellows.isHovered = false;
      this.hoveredBellows = null;
    }
    if (this.hoveredHearth) {
      this.hoveredHearth.isHovered = false;
      this.hoveredHearth = null;
    }
    this.hoveredParticle = null;
    if (!this.activeDragBellows) {
      this._setCanvasCursor('crosshair');
      this._setPolarReadout('POLAR --');
    }
  }

  _updateHoverState() {
    const hitBellows = this._hitTestBellows(this.pointer.x, this.pointer.y);
    for (const bellows of this.world.bellows) {
      bellows.isHovered = bellows === hitBellows;
    }
    this.hoveredBellows = hitBellows;

    if (hitBellows) {
      if (this.hoveredHearth) {
        this.hoveredHearth.isHovered = false;
        this.hoveredHearth = null;
      }
      this.hoveredParticle = null;
      this.hoverSnap = null;
      this._setCanvasCursor('grab');
      this._updateBellowsTelemetry(hitBellows);
      return;
    }
    this._setCanvasCursor('crosshair');

    const hitHearth = this._hitTestHearth(this.pointer.x, this.pointer.y);
    for (const hearth of this.world.hearths) {
      hearth.isHovered = hearth === hitHearth;
    }
    this.hoveredHearth = hitHearth;

    if (hitHearth) {
      this.hoveredParticle = null;
      this.hoverSnap = null;
      this._updateHearthTelemetry(hitHearth);
      return;
    }

    const hitParticle = this._hitTestParticle(this.pointer.x, this.pointer.y);
    this.hoveredParticle = hitParticle;
    if (hitParticle) {
      this.hoverSnap = null;
      this._updateParticleTelemetry(hitParticle);
      return;
    }

    const snap = snapToRingGrid(
      this.renderer.getRingMetrics(),
      this.world.ring,
      this.pointer.x,
      this.pointer.y,
    );
    this.hoverSnap = snap;

    if (snap.inBounds) {
      const deg = String(Math.round(snap.bearingDeg)).padStart(3, '0');
      this._setPolarReadout(`${snap.laneCode}:${snap.laneLabel} · ${deg}°`);
    } else {
      const selected = this._getSelectedBellows();
      if (selected) {
        this._updateBellowsTelemetry(selected);
      } else {
        this._setPolarReadout('POLAR --');
      }
    }
  }

  _updateHearthTelemetry(hearth) {
    const sign = hearth.heatRateNet >= 0.5 ? '+' : '';
    this._setPolarReadout(
      `${hearth.id} ${Math.round(hearth.temp)}°K [${Math.round(hearth.safeMin)}–${Math.round(hearth.safeMax)}] ${sign}${Math.round(hearth.heatRateNet)}°/s ${hearth.getThermalState()}`,
    );
  }

  _updateParticleTelemetry(particle) {
    if (particle.isExpired()) {
      this.hoveredParticle = null;
      return;
    }
    const pct = Math.round(particle.intensity * 100);
    const status = particle.isBlocking()
      ? `BLOCK ${particle.getTimeUntilClear().toFixed(1)}s`
      : 'CLEARING';
    this._setPolarReadout(`LEAK ${particle.emitterId || 'ISO'} ${pct}% ${status}`);
  }

  _updateBellowsTelemetry(bellows) {
    const pPct = Math.round(bellows.getPressureRatio() * 100);
    const vPct = Math.round(bellows.getVolumeRatio() * 100);
    const sign = bellows.nozzleOffsetDeg >= 0.5 ? '+' : '';
    const nozzle = `${sign}${Math.round(bellows.nozzleOffsetDeg)}°`;
    this._setPolarReadout(`${bellows.id} P:${pPct}% V:${vPct}% N:${nozzle} t½:${bellows.halfLifeSec.toFixed(1)}s`);
  }

  _setPolarReadout(text) {
    if (text !== this.lastPolarText && this.dom.polarText) {
      this.lastPolarText = text;
      this.dom.polarText.textContent = text;
    }
  }

  _setCycleReadout(text, phase, isWarning) {
    const el = this.dom.cycleText;
    if (!el) return;
    if (text !== this.lastCycleText) {
      this.lastCycleText = text;
      el.textContent = text;
    }
    el.dataset.phase = phase;
    el.dataset.warning = isWarning ? 'true' : 'false';
  }

  _setLockReadout(text, mode) {
    const el = this.dom.lockText;
    if (!el) return;
    if (text !== this.lastLockText) {
      this.lastLockText = text;
      el.textContent = text;
    }
    el.dataset.lock = mode;
  }

  _handleVisibilityChange() {
    if (document.hidden) {
      this._releaseAllInputs();
    } else {
      this.lastTimestamp = performance.now();
      this.accumulator = 0;
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTimestamp = performance.now();
    this.rafId = window.requestAnimationFrame(this._onFrame);
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this._resizeObserver?.disconnect();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    this.dom.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.dom.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.dom.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.dom.canvas.removeEventListener('pointercancel', this._onPointerUp);
    this.dom.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    this.dom.canvas.removeEventListener('dblclick', this._onDoubleClick);
    this.motionQuery.removeEventListener('change', this._onMotionChange);
    this.audio.dispose();
  }

  _loop(timestamp) {
    if (!this.running) return;

    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;

    // Clamp delta time so tab pauses or hiccups never destabilize simulation
    const dt = Number.isFinite(rawDt) && rawDt > 0
      ? Math.min(rawDt, PHYSICS_CONSTANTS.MAX_DT)
      : PHYSICS_CONSTANTS.FIXED_DT;

    this._update(dt);
    this.audio.updateContinuous(
      this.world,
      dt,
      this.state === GAME_STATES.PLAYING,
      this.hoveredParticle,
    );
    this.renderer.render({
      state: this.state,
      world: this.world,
      dt,
      stateElapsed: this.stateElapsed,
      reducedMotion: this.reducedMotion,
      hoverSnap: this.hoverSnap,
    });
    this._updateTelemetry(rawDt > 0 ? rawDt : dt);

    this.rafId = window.requestAnimationFrame(this._onFrame);
  }

  _update(dt) {
    this.stateElapsed += dt;

    if (this.state !== GAME_STATES.PLAYING) {
      return;
    }

    this.runElapsed += dt;
    this.accumulator = Math.min(
      this.accumulator + dt,
      PHYSICS_CONSTANTS.MAX_ACCUMULATED_DT,
    );

    // Fixed-timestep physics pipeline & win/lose evaluation
    while (this.accumulator >= PHYSICS_CONSTANTS.FIXED_DT) {
      stepPhysics(this.world, PHYSICS_CONSTANTS.FIXED_DT);
      if (this.world.ambientCycle?.phaseFlipped) {
        this.audio.playPhaseShiftAlarm(this.world.ambientCycle.phase);
        this.renderer.triggerPhaseFlipPulse(this.world.ambientCycle.phase);
      }
      if (this.world.ambientCycle?.inversionTriggered && this.world.inversionBacklashIds?.length > 0) {
        for (const id of this.world.inversionBacklashIds) {
          const rig = this.world.bellows.find((b) => b.id === id);
          if (rig) {
            this.renderer.spawnCompressionShockwave(rig, 1.0);
            const rx = Math.cos(rig.angleRad) * rig.radiusNorm;
            const ry = Math.sin(rig.angleRad) * rig.radiusNorm;
            this.renderer.spawnEmberBurst(rx, ry, 8, 'frost', 85);
          }
        }
      }
      this.accumulator -= PHYSICS_CONSTANTS.FIXED_DT;

      if (this._checkEndConditions()) {
        return;
      }
    }

    const formattedClock = `${this.runElapsed.toFixed(1)}s`;
    if (formattedClock !== this.lastHudClock && this.dom.elapsedText) {
      this.lastHudClock = formattedClock;
      this.dom.elapsedText.textContent = formattedClock;
    }

    const cycle = this.world.ambientCycle;
    if (cycle) {
      const code = cycle.isInverted ? 'INV' : cycle.phase === 'EXPANSION' ? 'EXP' : 'CON';
      const uiPhase = cycle.isInverted ? 'INVERSION' : cycle.phase;
      this._setCycleReadout(
        `${code} ${Math.round(cycle.ambientTemp)}°K`,
        uiPhase,
        cycle.isWarning,
      );
    }

    const stab = this.world.stabilization;
    if (stab && stab.totalCount > 0) {
      const pct = Math.round(stab.ratio * 100);
      const mode = stab.allSafe ? 'LOCKED' : stab.isDraining ? 'DRAIN' : 'IDLE';
      this._setLockReadout(`${stab.safeCount}/${stab.totalCount} · ${pct}%`, mode);
    }

    // Keep live bellows, hearth, or leak telemetry fresh while hovered/dragging/idle
    if (this.activeDragBellows || this.hoveredBellows) {
      this._updateBellowsTelemetry(this.activeDragBellows || this.hoveredBellows);
    } else if (this.hoveredHearth) {
      this._updateHearthTelemetry(this.hoveredHearth);
    } else if (this.hoveredParticle) {
      this._updateParticleTelemetry(this.hoveredParticle);
    } else if (!this.hoverSnap?.inBounds) {
      const selected = this._getSelectedBellows();
      if (selected) {
        this._updateBellowsTelemetry(selected);
      }
    }
  }

  _checkEndConditions() {
    if (this.state !== GAME_STATES.PLAYING) return false;

    const hearths = this.world.hearths || [];
    for (const hearth of hearths) {
      if (hearth.isFlameout()) {
        this.setState(GAME_STATES.GAME_OVER, {
          cause: 'FLAMEOUT — 0°K',
          reason: `${hearth.id} lost thermal containment and extinguished at 0°K.`,
        });
        return true;
      }
      if (hearth.isMeltdown()) {
        this.setState(GAME_STATES.GAME_OVER, {
          cause: 'MELTDOWN — 100%',
          reason: `${hearth.id} exceeded critical thermal load (1000°K) and breached.`,
        });
        return true;
      }
    }

    if (this.world.stabilization?.isComplete) {
      this.setState(GAME_STATES.LEVEL_CLEAR);
      return true;
    }

    return false;
  }

  _updateTelemetry(rawDt) {
    this.fpsSampleTime += rawDt;
    this.fpsFrameCount += 1;
    this.smoothedDtMs = this.smoothedDtMs * 0.9 + (rawDt * 1000) * 0.1;

    if (this.fpsSampleTime >= 0.4) {
      const fps = Math.round(this.fpsFrameCount / this.fpsSampleTime);
      if (this.dom.fpsText) {
        this.dom.fpsText.textContent = String(fps);
      }
      if (this.dom.dtText) {
        this.dom.dtText.textContent = `${this.smoothedDtMs.toFixed(1)}ms`;
      }
      this.fpsSampleTime = 0;
      this.fpsFrameCount = 0;
    }
  }
}

const app = new GameApp();
app.start();
