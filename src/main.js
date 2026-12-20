/**
 * G1135 — Isotope Bellows
 * Entry point, finite state machine, responsive canvas sizing,
 * and 60 FPS delta-time game loop (Phase 1 foundation).
 */

import { AudioEngine } from './audio.js';
import { createEmptyWorldState, snapToRingGrid } from './entities.js';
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
    sectorText: document.getElementById('hud-sector'),
    fpsText: document.getElementById('hud-fps'),
    dtText: document.getElementById('hud-dt'),
    viewportText: document.getElementById('hud-viewport'),
    polarText: document.getElementById('hud-polar'),
    elapsedText: document.getElementById('hud-elapsed'),
    clearTime: document.getElementById('clear-time'),
    clearSector: document.getElementById('clear-sector'),
    gameoverReason: document.getElementById('gameover-reason'),
    gameoverTime: document.getElementById('gameover-time'),
    gameoverCause: document.getElementById('gameover-cause'),
    btnStart: document.getElementById('btn-start'),
    btnNextLevel: document.getElementById('btn-next-level'),
    btnClearMenu: document.getElementById('btn-clear-menu'),
    btnRetry: document.getElementById('btn-retry'),
    btnGameoverMenu: document.getElementById('btn-gameover-menu'),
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

    // Pointer hover state in logical canvas coordinates
    this.pointer = { active: false, x: 0, y: 0 };
    this.hoverSnap = null;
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
    this._onResize = this._handleResize.bind(this);
    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerLeave = this._handlePointerLeave.bind(this);
    this._onMotionChange = (event) => {
      this.reducedMotion = event.matches;
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    this.dom.canvas.addEventListener('pointermove', this._onPointerMove);
    this.dom.canvas.addEventListener('pointerleave', this._onPointerLeave);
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
      this.startRun();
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

    // Phase 1 state machine preview controls
    for (const button of this.dom.debugButtons) {
      button.addEventListener('click', () => {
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
   * Reset active sector state and transition into PLAYING.
   */
  startRun() {
    this.world = createEmptyWorldState(getLevelByIndex(this.levelIndex));
    this.accumulator = 0;
    this.runElapsed = 0;
    this.lastHudClock = '';
    this.setState(GAME_STATES.PLAYING);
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
      this.hoverSnap = null;
      this._setPolarReadout('POLAR --');
    } else if (this.pointer.active) {
      this._updateHoverSnap();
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
    }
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
      this._updateHoverSnap();
    }
  }

  _handlePointerMove(event) {
    const rect = this.dom.canvas.getBoundingClientRect();
    this.pointer.active = true;
    this.pointer.x = event.clientX - rect.left;
    this.pointer.y = event.clientY - rect.top;

    if (this.state === GAME_STATES.PLAYING) {
      this._updateHoverSnap();
    }
  }

  _handlePointerLeave() {
    this.pointer.active = false;
    this.hoverSnap = null;
    this._setPolarReadout('POLAR --');
  }

  _updateHoverSnap() {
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
      this._setPolarReadout('POLAR --');
    }
  }

  _setPolarReadout(text) {
    if (text !== this.lastPolarText && this.dom.polarText) {
      this.lastPolarText = text;
      this.dom.polarText.textContent = text;
    }
  }

  _handleVisibilityChange() {
    if (!document.hidden) {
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
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    this.dom.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.dom.canvas.removeEventListener('pointerleave', this._onPointerLeave);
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

    // Fixed-timestep physics pipeline ready for Phase 2+ mechanics
    while (this.accumulator >= PHYSICS_CONSTANTS.FIXED_DT) {
      stepPhysics(this.world, PHYSICS_CONSTANTS.FIXED_DT);
      this.accumulator -= PHYSICS_CONSTANTS.FIXED_DT;
    }

    const formattedClock = `${this.runElapsed.toFixed(1)}s`;
    if (formattedClock !== this.lastHudClock && this.dom.elapsedText) {
      this.lastHudClock = formattedClock;
      this.dom.elapsedText.textContent = formattedClock;
    }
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
