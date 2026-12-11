const PREFIX = 'tywgame:';
const registry = new Map();

let els = null;
let currentDef = null;
let currentCtrl = null;
let cleanups = [];
let toastTimer = 0;
let paused = false;
let overlayAction = null;
let overlayFocusBefore = null;
let homeScrollY = 0;
let lastRouteId = null;

const state = { mode: 'solo' };
const gyro = { active: false, base: null, lastAt: 0, lastDir: '' };

// 双人同时游玩需要横屏且宽度足够；竖屏或窄横屏只能轮流，
// 否则两块手柄 + 双人对战画面在手机上显示不全。
const SIMUL_MIN_W = 760;
let currentLayout = 'normal';
let turnSession = null;
let activePlayer = 1;

const $ = (id) => document.getElementById(id);

export function canPlaySimultaneously() {
  if (typeof matchMedia !== 'function') return true;
  if (!matchMedia('(pointer: coarse)').matches) return true; // 桌面键盘无需遮挡空间
  if (matchMedia('(orientation: portrait)').matches) return false;
  return (window.innerWidth || 0) >= SIMUL_MIN_W;
}

function resolveLayout(mode, def) {
  if (mode !== 'duo') return { layout: 'normal', ctxMode: mode };
  // 一张图游戏（共用同一棋盘/战场，棋类按内部回合、实时类双方同场）：
  // 无论横竖屏都直接双人同玩，玩家身份由棋子/单位区分，无需「换人」或轮流交接。
  if (canPlaySimultaneously() || (def && def.duoLive)) return { layout: 'normal', ctxMode: 'duo' };
  // 棋类遗留的交接制（如海战棋布阵阶段）保留共用棋盘换人。
  if (def && def.turnStyle === 'shared') return { layout: 'shared', ctxMode: 'duo' };
  // 纯分数/关卡类无法同场：竖屏改为各自玩一局再比拼分数。
  return { layout: 'turn', ctxMode: 'solo' };
}

export function registerGame(def) {
  registry.set(def.id, def);
}

export function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const storage = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // 隐私模式下 localStorage 不可写，静默降级
    }
  },
};

export function createLoop(onFrame) {
  let raf = 0;
  let running = false;
  let last = 0;
  const tick = (now) => {
    if (!running) return;
    const dt = Math.min(64, now - last || 16);
    last = now;
    onFrame(dt, now);
    raf = requestAnimationFrame(tick);
  };
  return {
    play() {
      if (running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    },
    pause() {
      running = false;
      cancelAnimationFrame(raf);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    get running() {
      return running;
    },
  };
}

function initDom() {
  els = {
    home: $('home'),
    stage: $('stage'),
    grid: $('game-grid'),
    board: $('board'),
    fx: $('fx-layer'),
    title: $('stage-title'),
    subtitle: $('stage-subtitle'),
    help: $('stage-help'),
    score: $('hud-score'),
    best: $('hud-best'),
    extra: $('hud-extra'),
    status: $('hud-status'),
    overlay: $('overlay'),
    overlayTitle: $('overlay-title'),
    overlayDesc: $('overlay-desc'),
    overlayAction: $('overlay-action'),
    back: $('btn-back'),
    gyro: $('btn-gyro'),
    turnBadge: $('turn-badge'),
    swap: $('btn-swap'),
    pause: document.querySelector('[data-act="pause"]'),
    restart: document.querySelector('[data-act="restart"]'),
    modes: Array.from(document.querySelectorAll('[data-mode]')),
    pads: Array.from(document.querySelectorAll('.pad__side')),
    pad: $('pad'),
    toast: $('toast'),
  };
}

function renderHome() {
  els.grid.innerHTML = '';
  let i = 0;
  for (const def of registry.values()) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'game-card';
    card.style.setProperty('--i', String(i++));
    card.style.setProperty('--accent', def.accent);
    card.dataset.game = def.id;
    card.innerHTML = `
      <span class="game-card__go" aria-hidden="true">→</span>
      <span class="game-card__icon" aria-hidden="true">${def.icon}</span>
      <span class="game-card__title">${def.name}</span>
      <span class="game-card__en">${def.en}</span>
      <span class="game-card__desc">${def.desc}</span>
      <span class="game-card__tags">${def.tags.map((t) => `<span class="game-card__tag">${t}</span>`).join('')}</span>
    `;
    card.addEventListener('click', () => {
      location.hash = `#/${def.id}`;
    });
    els.grid.appendChild(card);
  }
}

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  if (!raw) return { id: '', mode: 'solo' };
  const [id, mode] = raw.split('/');
  return { id, mode: mode === 'duo' ? 'duo' : 'solo' };
}

function buildCtx(def, mode, layout) {
  const board = els.board;
  board.className = `board board--${def.id}`;
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', `${def.name} 游戏区域`);
  board.removeAttribute('style');
  board.innerHTML = '';
  board.classList.remove('is-shaking', 'is-flash');
  // 兜底防线：移除上一款游戏在棋盘容器外注入的任何 DOM。
  // 视图层若把节点挂到 .board-wrap，单靠 board.innerHTML 清理不到，会残留画面。
  const wrap = board.parentElement;
  if (wrap) {
    for (const child of Array.from(wrap.children)) {
      if (child !== board && child !== els.fx && child !== els.overlay) child.remove();
    }
  }
  els.fx.innerHTML = '';
  els.overlay.hidden = true;
  overlayAction = null;
  overlayFocusBefore = null;
  els.overlayAction.textContent = '再来一局';
  els.score.textContent = '0';
  els.best.textContent = String(storage.get(`best:${def.id}`, 0));
  els.extra.hidden = true;
  els.extra.textContent = '';
  els.status.textContent = '';
  els.help.textContent = def.help || '';
  els.pause.textContent = 'Ⅱ 暂停';
  paused = false;

  cleanups = [];
  const listen = (target, type, fn, options) => {
    target.addEventListener(type, fn, options);
    cleanups.push(() => target.removeEventListener(type, fn, options));
  };

  const hud = {
    setScore(value) {
      els.score.textContent = String(value);
    },
    setExtra(text) {
      els.extra.hidden = !text;
      els.extra.textContent = text || '';
    },
    announce(text) {
      els.status.textContent = text;
    },
    bestOf() {
      return storage.get(`best:${def.id}`, 0);
    },
    saveBest(score) {
      const best = hud.bestOf();
      if (Number(score) > best) {
        storage.set(`best:${def.id}`, Number(score));
        els.best.textContent = String(score);
        return true;
      }
      return false;
    },
    overlay(title, desc, options) {
      els.overlayTitle.textContent = title;
      els.overlayDesc.textContent = desc || '';
      const label = options && options.actionLabel ? options.actionLabel : '再来一局';
      els.overlayAction.textContent = label;
      overlayAction = options && typeof options.onAction === 'function' ? options.onAction : null;
      if (els.overlay.hidden) overlayFocusBefore = document.activeElement;
      els.overlay.hidden = false;
      els.overlayAction.focus({ preventScroll: true });
    },
    hideOverlay() {
      els.overlay.hidden = true;
      overlayAction = null;
      if (overlayFocusBefore && document.contains(overlayFocusBefore)) {
        overlayFocusBefore.focus({ preventScroll: true });
      }
      overlayFocusBefore = null;
    },
  };

  const fx = {
    burst(x, y, color = '#38bdf8', count = 8) {
      if (prefersReducedMotion()) return;
      const total = Math.min(count, 40);
      for (let i = 0; i < total; i += 1) {
        const p = document.createElement('span');
        p.className = 'particle';
        const angle = (Math.PI * 2 * i) / total + Math.random() * 0.4;
        const dist = 26 + Math.random() * 46;
        p.style.setProperty('--c', color);
        p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
        p.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
        p.style.left = `${x}%`;
        p.style.top = `${y}%`;
        els.fx.appendChild(p);
        p.addEventListener('animationend', () => p.remove(), { once: true });
      }
    },
    float(x, y, text, color = '#fbbf24') {
      if (prefersReducedMotion()) return;
      const node = document.createElement('span');
      node.className = 'float-text';
      node.textContent = String(text);
      node.style.setProperty('--c', color);
      node.style.left = `${x}%`;
      node.style.top = `${y}%`;
      els.fx.appendChild(node);
      node.addEventListener('animationend', () => node.remove(), { once: true });
    },
    shake() {
      if (prefersReducedMotion()) return;
      board.classList.remove('is-shaking');
      void board.offsetWidth;
      board.classList.add('is-shaking');
      board.addEventListener('animationend', () => board.classList.remove('is-shaking'), { once: true });
    },
    flash() {
      if (prefersReducedMotion()) return;
      board.classList.remove('is-flash');
      void board.offsetWidth;
      board.classList.add('is-flash');
      board.addEventListener('animationend', () => board.classList.remove('is-flash'), { once: true });
    },
  };

  return {
    board,
    fxLayer: els.fx,
    mode,
    layout,
    hud,
    fx,
    storage,
    loop: createLoop,
    listen,
    onDestroy(fn) {
      cleanups.push(fn);
    },
    toast: showToast,
    announce: hud.announce,
    setPad(visible) {
      els.pad.hidden = !visible;
      // 手柄隐藏的点击类游戏：标记舞台，让 CSS 收回给手柄预留的空白、放大棋盘。
      els.stage.classList.toggle('stage--no-pad', !visible);
      els.pads[0].hidden = false;
      els.pads[1].hidden = mode !== 'duo';
      if (layout === 'shared') updateSharedPad();
    },
    dispatch(type, payload) {
      dispatch(type, payload);
    },
  };
}

function updateSharedPad() {
  if (!els || !els.pads) return;
  for (const side of els.pads) {
    const player = Number(side.dataset.player);
    side.hidden = player !== activePlayer;
    const label = side.querySelector('.pad__label');
    if (label) label.textContent = `玩家 ${player}${player === activePlayer ? ' · 当前' : ''}`;
  }
}

function updateTurnBadge() {
  if (!els || !els.turnBadge) return;
  const show = currentLayout === 'turn' || currentLayout === 'shared';
  els.turnBadge.hidden = !show;
  if (!show) return;
  if (currentLayout === 'shared') {
    els.turnBadge.textContent = `轮流落子 · 当前玩家 ${activePlayer} · 点「换人」交给对方`;
  } else {
    els.turnBadge.textContent = `轮流对战 · 当前玩家 ${turnSession ? turnSession.player : 1} · 横屏大屏可同时玩`;
  }
}

// 过关/续关不是一局结束，不能触发交接；只有终局浮层才结算。
function isProgressOverlay(title, desc, options) {
  const text = `${title || ''}${desc || ''}${options?.actionLabel || ''}`;
  return /过关|通过|下一关|继续挑战|进入第/.test(text);
}

// 动作/分数类：竖屏下两人各玩一局，结束后交接设备，最后比分。
function installTurnRounds(ctx) {
  const session = { player: 1, scores: [null, null] };
  turnSession = session;
  const realOverlay = ctx.hud.overlay;
  ctx.hud.overlay = (title, desc, options) => {
    if (isProgressOverlay(title, desc, options)) {
      realOverlay(title, desc, options);
      return;
    }
    const scoreText = els.score.textContent.trim();
    const parsed = Number.parseInt(scoreText, 10);
    const score = Number.isFinite(parsed) ? parsed : 0;
    if (session.player === 1) {
      session.scores[0] = score;
      realOverlay('玩家 1 本轮结束', `得分 ${score} · 请把设备交给玩家 2`, {
        actionLabel: '轮到玩家 2',
        onAction: () => handOverTurn(ctx, 2),
      });
      return;
    }
    session.scores[1] = score;
    const a = session.scores[0] || 0;
    const b = score;
    const result = a === b ? '平局' : (a > b ? '玩家 1 获胜' : '玩家 2 获胜');
    realOverlay(result, `玩家 1 ${a} : ${b} 玩家 2`, {
      actionLabel: '再来一局',
      onAction: () => {
        session.scores = [null, null];
        handOverTurn(ctx, 1);
      },
    });
  };
}

function handOverTurn(ctx, player) {
  turnSession.player = player;
  ctx.hud.hideOverlay();
  updateTurnBadge();
  restart();
}

function dispatch(type, payload) {
  if (!currentCtrl) return;
  // 共享手柄的棋类：手柄/键盘/触屏只代表当前拿设备的人，由核心改写玩家编号。
  if (currentLayout === 'shared' && payload && typeof payload === 'object' && 'player' in payload) {
    payload = { ...payload, player: activePlayer };
  }
  if (typeof currentCtrl.handleInput === 'function') {
    currentCtrl.handleInput(type, payload);
  }
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.toast.classList.remove('is-on'), 2600);
}

function destroyCurrent() {
  if (currentCtrl && typeof currentCtrl.destroy === 'function') currentCtrl.destroy();
  currentCtrl = null;
  currentDef = null;
  for (const fn of cleanups) {
    try {
      fn();
    } catch {
      // 单个清理失败不影响其余清理
    }
  }
  cleanups = [];
  stopGyro();
  setPaused(false);
}

function setPaused(value) {
  paused = value;
  if (els.pause) els.pause.textContent = paused ? '▶ 继续' : 'Ⅱ 暂停';
}

function route() {
  const { id, mode } = parseRoute();
  if (!id) {
    const restoreScroll = lastRouteId ? homeScrollY : null;
    lastRouteId = null;
    destroyCurrent();
    currentLayout = 'normal';
    turnSession = null;
    activePlayer = 1;
    if (els.turnBadge) els.turnBadge.hidden = true;
    if (els.swap) els.swap.hidden = true;
    els.home.hidden = false;
    els.stage.hidden = true;
    renderHome();
    if (restoreScroll !== null) window.scrollTo(0, restoreScroll);
    return;
  }
  const def = registry.get(id);
  if (!def) {
    location.replace('#/');
    return;
  }
  const { layout, ctxMode } = resolveLayout(mode, def);
  if (!lastRouteId) homeScrollY = window.scrollY || window.pageYOffset || 0;
  else if (lastRouteId !== id) homeScrollY = 0;
  lastRouteId = id;
  window.scrollTo(0, 0);
  destroyCurrent();
  state.mode = ctxMode;
  currentLayout = layout;
  turnSession = null;
  activePlayer = 1;
  els.home.hidden = true;
  els.stage.hidden = false;
  els.stage.classList.remove('stage--no-pad');
  els.title.textContent = def.name;
  els.subtitle.textContent = def.en;
  els.gyro.hidden = !def.gyro;
  for (const btn of els.modes) {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  const ctx = buildCtx(def, ctxMode, layout);
  currentDef = def;
  if (layout === 'turn') installTurnRounds(ctx);
  if (layout === 'shared') {
    const baseSetPad = ctx.setPad;
    ctx.setPad = (visible) => {
      baseSetPad(visible);
      updateSharedPad();
    };
  }
  currentCtrl = def.create(ctx);
  currentCtrl.start();
  if (els.swap) els.swap.hidden = layout !== 'shared';
  if (layout === 'shared') updateSharedPad();
  updateTurnBadge();
}

function restart() {
  if (!currentCtrl) return;
  currentCtrl.restart();
  setPaused(false);
}

function togglePause() {
  if (!currentCtrl) return;
  setPaused(!paused);
  if (paused) currentCtrl.pause();
  else currentCtrl.resume();
}

function onKeyDown(event) {
  const tag = event.target && event.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (event.code === 'Escape') {
    event.preventDefault();
    location.hash = '#/';
    return;
  }
  if (!els.overlay.hidden) {
    if (event.code === 'Tab') {
      // 结果弹层打开时把焦点锁在弹层内
      event.preventDefault();
      els.overlayAction.focus({ preventScroll: true });
    }
    // 弹层打开时其余按键不送入游戏
    return;
  }
  if (event.code === 'KeyR') {
    event.preventDefault();
    // 长按 R 时忽略操作系统的连发，避免连续重开
    if (!event.repeat) restart();
    return;
  }
  const table = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  };
  const dir = table[event.code];
  const isAction = event.code === 'Space' || event.code === 'KeyF' || event.code === 'Enter';
  if (!dir && !isAction) return;
  // 方向键/动作键交给视图自行处理按住语义，屏蔽 OS 连发防止约 30 次/秒的误触
  if (event.repeat) return;
  event.preventDefault();
  const player = state.mode === 'duo' && (event.code.startsWith('Arrow') || event.code === 'Enter') ? 2 : 1;
  dispatch('key', { dir, action: isAction, player });
}

function onPointer(event) {
  if (!els.board.contains(event.target)) return;
  const rect = els.board.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = ((event.clientX - rect.left) / rect.width) * 100;
  const y = ((event.clientY - rect.top) / rect.height) * 100;
  const player = state.mode === 'duo' && event.clientX - rect.left > rect.width / 2 ? 2 : 1;
  dispatch('pointer', {
    x, y, player, button: event.button,
    phase: event.type === 'pointerdown' ? 'down' : event.type === 'pointerup' ? 'up' : 'move',
  });
}

let touchStart = null;
function onTouchStart(event) {
  const touch = event.changedTouches[0];
  if (!touch) return;
  const rect = els.board.getBoundingClientRect();
  touchStart = {
    x: touch.clientX, y: touch.clientY,
    player: state.mode === 'duo' && touch.clientX - rect.left > rect.width / 2 ? 2 : 1,
  };
}
function onTouchEnd(event) {
  if (!touchStart) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - touchStart.x;
  const dy = touch.clientY - touchStart.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) >= 24) {
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    dispatch('swipe', { dir, player: touchStart.player });
  }
  touchStart = null;
}

async function toggleGyro() {
  if (gyro.active) {
    stopGyro();
    showToast('体感已关闭');
    return;
  }
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      const result = await DeviceMotionEvent.requestPermission();
      if (result !== 'granted') {
        showToast('未获得体感授权，已回退触屏');
        return;
      }
    }
    if (typeof DeviceOrientationEvent === 'undefined') {
      showToast('当前设备不支持体感，已回退触屏');
      return;
    }
    gyro.active = true;
    gyro.base = null;
    gyro.lastAt = 0;
    gyro.lastDir = '';
    window.addEventListener('deviceorientation', onOrientation);
    els.gyro.setAttribute('aria-pressed', 'true');
    showToast('体感已开启：正向前倾为基准，倾斜超过 18° 触发');
  } catch {
    showToast('体感授权失败，已回退触屏');
  }
}

function onOrientation(event) {
  if (!gyro.active || !currentCtrl) return;
  const gamma = typeof event.gamma === 'number' ? event.gamma : 0;
  const beta = typeof event.beta === 'number' ? event.beta : 0;
  if (!gyro.base) {
    gyro.base = { gamma, beta };
    return;
  }
  const dg = gamma - gyro.base.gamma;
  const db = beta - gyro.base.beta;
  dispatch('tiltmove', { player: 1, gamma: dg, beta: db });
  const now = performance.now();
  if (now - gyro.lastAt < 320) return;
  let dir = '';
  if (Math.abs(dg) >= 18) dir = dg > 0 ? 'right' : 'left';
  else if (Math.abs(db) >= 18) dir = db > 0 ? 'down' : 'up';
  if (!dir) return;
  if (dir === gyro.lastDir && now - gyro.lastAt < 700) return;
  gyro.lastAt = now;
  gyro.lastDir = dir;
  dispatch('tilt', { dir, player: 1 });
}

function stopGyro() {
  if (!gyro.active) return;
  gyro.active = false;
  gyro.base = null;
  window.removeEventListener('deviceorientation', onOrientation);
  if (els && els.gyro) els.gyro.setAttribute('aria-pressed', 'false');
}

function attachGlobalEvents() {
  document.addEventListener('keydown', onKeyDown);
  els.board.addEventListener('pointerdown', onPointer);
  els.board.addEventListener('pointermove', (event) => {
    if (event.buttons) onPointer(event);
  });
  els.board.addEventListener('pointerup', onPointer);
  els.board.addEventListener('contextmenu', (event) => event.preventDefault());
  const blockTouchScroll = (event) => {
    if (event.cancelable) event.preventDefault();
  };
  els.board.addEventListener('touchstart', onTouchStart, { passive: true });
  els.board.addEventListener('touchmove', blockTouchScroll, { passive: false });
  els.board.addEventListener('touchend', onTouchEnd, { passive: true });
  els.pad.addEventListener('touchmove', blockTouchScroll, { passive: false });
  els.back.addEventListener('click', () => {
    location.hash = '#/';
  });
  els.restart.addEventListener('click', restart);
  els.pause.addEventListener('click', togglePause);
  els.gyro.addEventListener('click', toggleGyro);
  els.swap.addEventListener('click', () => {
    if (currentLayout !== 'shared') return;
    activePlayer = activePlayer === 1 ? 2 : 1;
    updateSharedPad();
    updateTurnBadge();
    showToast(`轮到玩家 ${activePlayer}`);
  });
  els.overlayAction.addEventListener('click', () => {
    const action = overlayAction;
    overlayAction = null;
    if (action) action();
    else restart();
  });
  for (const btn of els.modes) {
    btn.addEventListener('click', () => {
      if (state.mode === btn.dataset.mode) return;
      const { id } = parseRoute();
      if (id) location.hash = `#/${id}/${btn.dataset.mode}`;
    });
  }
  // 方向键：按住类游戏（tank/paddle）用 pointer 按下/抬起实现"按住移动、松开停止"；
  // 其余游戏仍走单次 key，避免松开时误触发第二步。
  const clearHeldDir = (player, dir) => dispatch('keyup', { dir, player });
  for (const side of els.pads) {
    side.addEventListener('pointerdown', (event) => {
      const button = event.target.closest('button[data-dir]');
      if (!button || button.dataset.dir === 'action' || event.repeat) return;
      if (!currentCtrl?.supportsHeldDir) return; // 一次性移动游戏：只由 click 处理
      event.preventDefault();
      button.setPointerCapture?.(event.pointerId);
      button.classList.add('is-held');
      dispatch('keydown', { dir: button.dataset.dir, player: Number(side.dataset.player) });
    });
    const release = (event) => {
      const button = event.target.closest('button[data-dir]');
      if (!button || button.dataset.dir === 'action') return;
      if (!button.classList.contains('is-held')) return;
      button.classList.remove('is-held');
      clearHeldDir(Number(side.dataset.player), button.dataset.dir);
    };
    side.addEventListener('pointerup', release);
    side.addEventListener('pointercancel', release);
    side.addEventListener('lostpointercapture', release);
    // 键盘（或辅助技术）触发的方向键 click：单次按下语义；action 键照旧。
    side.addEventListener('keydown', (event) => {
      if (event.repeat) return;
      const button = event.target.closest('button[data-dir]');
      if (!button || (event.code !== 'Space' && event.code !== 'Enter')) return;
      const dir = button.dataset.dir;
      dispatch('key', { dir, action: dir === 'action', player: Number(side.dataset.player) });
    });
    // 一次性移动游戏（merge/crawl/falling/棋盘类）由 click 发单步 key；
    // 持有方向的游戏由 pointerdown/keyup 处理，click 不再重复。
    side.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-dir]');
      if (!button || event.detail === 0) return;
      const dir = button.dataset.dir;
      if (button.dataset.dir === 'action' || !currentCtrl?.supportsHeldDir) {
        dispatch('key', { dir, action: dir === 'action', player: Number(side.dataset.player) });
      }
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && currentCtrl && !paused) togglePause();
  });
  const onViewportChange = () => {
    const { id, mode } = parseRoute();
    if (!id || mode !== 'duo') return;
    const def = registry.get(id);
    if (!def) return;
    const next = resolveLayout(mode, def).layout;
    if (next === currentLayout) return;
    showToast(next === 'normal' ? '已切换为双人同时对战' : '屏幕空间不足，已切换为轮流玩法');
    route();
  };
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('orientationchange', onViewportChange);
  window.addEventListener('hashchange', route);
}

export function boot() {
  initDom();
  renderHome();
  attachGlobalEvents();
  route();
}
