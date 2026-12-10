const PREFIX = 'tywgame:';
const registry = new Map();

let els = null;
let currentDef = null;
let currentCtrl = null;
let cleanups = [];
let toastTimer = 0;
let paused = false;
let overlayAction = null;

const state = { mode: 'solo' };
const gyro = { active: false, base: null, lastAt: 0, lastDir: '' };

const $ = (id) => document.getElementById(id);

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

function buildCtx(def, mode) {
  const board = els.board;
  board.className = `board board--${def.id}`;
  board.removeAttribute('style');
  board.innerHTML = '';
  board.classList.remove('is-shaking', 'is-flash');
  els.fx.innerHTML = '';
  els.overlay.hidden = true;
  overlayAction = null;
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
      els.overlay.hidden = false;
    },
    hideOverlay() {
      els.overlay.hidden = true;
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
      els.pads[0].hidden = false;
      els.pads[1].hidden = mode !== 'duo';
    },
    dispatch(type, payload) {
      dispatch(type, payload);
    },
  };
}

function dispatch(type, payload) {
  if (!currentCtrl) return;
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
    destroyCurrent();
    els.home.hidden = false;
    els.stage.hidden = true;
    renderHome();
    return;
  }
  const def = registry.get(id);
  if (!def) {
    location.replace('#/');
    return;
  }
  destroyCurrent();
  state.mode = mode;
  els.home.hidden = true;
  els.stage.hidden = false;
  els.title.textContent = def.name;
  els.subtitle.textContent = def.en;
  els.gyro.hidden = !def.gyro;
  for (const btn of els.modes) {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  const ctx = buildCtx(def, mode);
  currentDef = def;
  currentCtrl = def.create(ctx);
  currentCtrl.start();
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
  for (const side of els.pads) {
    side.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-dir]');
      if (!button) return;
      const player = Number(side.dataset.player);
      const dir = button.dataset.dir;
      dispatch(dir === 'action' ? 'key' : 'key', { dir, action: dir === 'action', player });
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && currentCtrl && !paused) togglePause();
  });
  window.addEventListener('hashchange', route);
}

export function boot() {
  initDom();
  renderHome();
  attachGlobalEvents();
  route();
}
