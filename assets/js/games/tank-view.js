import * as logic from '../logic/tank.js';
import { difficultyForLevel, scaleForLevel } from '../logic/progression.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const KEY_DIR = {
  KeyW: { player: 0, dir: 'up' }, KeyS: { player: 0, dir: 'down' },
  KeyA: { player: 0, dir: 'left' }, KeyD: { player: 0, dir: 'right' },
  // 方向键与 WASD 一样支持按住/松开语义；此前只有 keydown 经 core 的 'key'
  // 事件压栈、keyup 未映射，导致松开后 P2 坦克一直移动。
  ArrowUp: { player: 1, dir: 'up' }, ArrowDown: { player: 1, dir: 'down' },
  ArrowLeft: { player: 1, dir: 'left' }, ArrowRight: { player: 1, dir: 'right' },
};
const KEY_FIRE = { Space: 0, Enter: 1 };

// 鼠标瞄准：死区 + 迟滞 + 转向冷却 + 指数平滑，避免轻微抖动就掉头。
const AIM_DEADZONE = 8; // 百分比，距离坦克小于该值不转向
const AIM_HYSTERESIS = 1.35; // 新方向须比当前方向强 35% 才切换
const TURN_COOLDOWN = 110; // 毫秒，两次转向最小间隔
const AIM_SMOOTH = 0.28; // 目标角度的指数平滑系数
const AIM_DECAY = 560; // 毫秒，停止移动后鼠标瞄准的保持时间
const MOVE_INTERVAL = 120; // 毫秒，坦克每格移动节拍；防止逐帧(60Hz)瞬移

function angleToDir(angle) {
  if (angle >= -Math.PI / 4 && angle < Math.PI / 4) return 'right';
  if (angle >= Math.PI / 4 && angle < 3 * Math.PI / 4) return 'down';
  if (angle >= -3 * Math.PI / 4 && angle < -Math.PI / 4) return 'up';
  return 'left';
}

function angleDelta(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function createTankView(ctx) {
  let state = null;
  let loop = null;
  let finished = false;
  let boardBuilt = false;
  let aiTimer = 0;
  let moveTimer = 0;
  let level = 1;
  let paused = false;
  let aim = null;
  const aimNode = { current: null };

  const dirStacks = [[], []];
  const wallsNode = { current: null };
  const tanksNode = [null, null];
  const hpBarNodes = [null, null];
  const bulletNodes = { current: null };

  function pctX(x) { return ((x + 0.5) / logic.COLS) * 100; }
  function pctY(y) { return ((y + 0.5) / logic.ROWS) * 100; }

  function loadLevel() {
    const stored = Number(ctx.storage.get(`tank:level`, 1));
    level = Number.isFinite(stored) && stored >= 1 ? Math.floor(stored) : 1;
  }

  function buildBoard() {
    ctx.board.innerHTML = '';
    ctx.board.classList.add('board--tank');

    const floor = document.createElement('div');
    floor.className = 'tank-floor';
    ctx.board.appendChild(floor);

    wallsNode.current = document.createElement('div');
    wallsNode.current.className = 'tank-walls';
    ctx.board.appendChild(wallsNode.current);

    for (let p = 0; p < 2; p += 1) {
      const tank = document.createElement('div');
      tank.className = `tank-unit tank-unit--p${p + 1}`;
      tank.innerHTML = '<span class="tank-turret"></span><span class="tank-hp"></span>';
      hpBarNodes[p] = tank.querySelector('.tank-hp');
      tanksNode[p] = tank;
      ctx.board.appendChild(tank);
    }

    const aimNodeEl = document.createElement('div');
    aimNodeEl.className = 'tank-aim';
    aimNodeEl.hidden = true;
    aimNode.current = aimNodeEl;
    ctx.board.appendChild(aimNodeEl);

    const bullets = document.createElement('div');
    bullets.className = 'tank-bullets';
    ctx.board.appendChild(bullets);
    bulletNodes.current = bullets;

    renderWalls();
    boardBuilt = true;
  }

  function renderWalls() {
    const container = wallsNode.current;
    if (!container) return;
    container.innerHTML = '';
    state.walls.forEach((w) => {
      const node = document.createElement('span');
      node.className = 'tank-wall';
      node.style.setProperty('--x', `${(w.x / logic.COLS) * 100}%`);
      node.style.setProperty('--y', `${(w.y / logic.ROWS) * 100}%`);
      container.appendChild(node);
    });
  }

  function updateHud() {
    const hpText = (p) => '♥'.repeat(Math.max(0, state.tanks[p].hp))
      + '♡'.repeat(Math.max(0, state.maxHp[p] - state.tanks[p].hp));
    ctx.hud.setScore(`${state.hits[0]} : ${state.hits[1]}`);
    ctx.hud.setExtra(`第 ${level} 关 · ${ctx.mode === 'duo'
      ? `P1 ${hpText(0)} · P2 ${hpText(1)}`
      : `我方 ${hpText(0)} · 敌方 ${hpText(1)}`}`);
  }

  function sync() {
    state.tanks.forEach((t, p) => {
      const node = tanksNode[p];
      if (!node) return;
      node.style.setProperty('--x', `${(t.x / logic.COLS) * 100}%`);
      node.style.setProperty('--y', `${(t.y / logic.ROWS) * 100}%`);
      node.dataset.dir = t.dir;
      node.classList.toggle('is-dead', !t.alive);
      node.classList.toggle('is-ready', t.cooldown <= 0 && t.alive);
      hpBarNodes[p].textContent = '♥'.repeat(Math.max(0, t.hp));
    });

    const container = bulletNodes.current;
    while (container.children.length < state.bullets.length) {
      const node = document.createElement('span');
      node.className = 'tank-bullet';
      container.appendChild(node);
    }
    while (container.children.length > state.bullets.length) {
      container.lastElementChild.remove();
    }
    state.bullets.forEach((b, i) => {
      const node = container.children[i];
      node.className = `tank-bullet tank-bullet--p${b.player + 1}`;
      node.dataset.dir = b.dir;
      node.style.setProperty('--x', pctX(b.x));
      node.style.setProperty('--y', pctY(b.y));
    });

    if (aim && aimNode.current) {
      const t = state.tanks[0];
      aimNode.current.hidden = false;
      aimNode.current.style.setProperty('--x', `${(t.x / logic.COLS) * 100}%`);
      aimNode.current.style.setProperty('--y', `${(t.y / logic.ROWS) * 100}%`);
      aimNode.current.style.setProperty('--aim', `${aim.angle}rad`);
    } else if (aimNode.current) {
      aimNode.current.hidden = true;
    }
  }

  function handleEvents(result) {
    (result.events || []).forEach((event) => {
      if (event.type === 'hit' || event.type === 'explode') {
        ctx.fx.burst(pctX(event.x), pctY(event.y), event.type === 'explode' ? '#f87171' : '#fbbf24', event.type === 'explode' ? 24 : 12);
        ctx.fx.shake();
        const node = tanksNode[event.player];
        if (node) {
          node.classList.remove('is-hit');
          void node.offsetWidth;
          node.classList.add('is-hit');
          node.addEventListener('animationend', () => node.classList.remove('is-hit'), { once: true });
        }
      } else if (event.type === 'wall') {
        ctx.fx.burst(pctX(event.x), pctY(event.y), '#94a3b8', 4);
      } else if (event.type === 'win') {
        finish(event.winner);
      }
    });
  }

  function finish(winner) {
    if (finished) return;
    finished = true;
    loop.pause();
    ctx.fx.flash();
    const player = winner === 0 ? '玩家 1' : '玩家 2';
    const title = ctx.mode === 'duo' ? `${player} 获胜` : winner === 0 ? `第 ${level} 关突破！` : 'AI 获胜';
    const desc = `比分 ${state.hits[0]} : ${state.hits[1]}`;

    if (ctx.mode === 'solo' && winner === 0) {
      const next = level + 1;
      ctx.storage.set('tank:level', next);
      if (next > Number(ctx.storage.get('best:tank', 0))) ctx.hud.saveBest(next);
      ctx.hud.overlay(title, `${desc} · 即将进入第 ${next} 关`, {
        actionLabel: '进入下一关 →',
        onAction: () => {
          level = next;
          reset();
          loop.play();
        },
      });
    } else {
      if (ctx.mode === 'duo') ctx.hud.saveBest(Math.max(state.hits[0], state.hits[1]));
      ctx.hud.overlay(title, desc, { actionLabel: '再来一局' });
    }
    ctx.announce(title);
  }

  function reset() {
    finished = false;
    aiTimer = scaleForLevel(level, 520, 170, true);
    moveTimer = 0;
    aim = null;
    dirStacks[0].length = 0;
    dirStacks[1].length = 0;
    state = logic.createGame(ctx.mode, Math.random, level);
    ctx.hud.hideOverlay();
    if (!boardBuilt) buildBoard();
    else renderWalls();
    sync();
    updateHud();
  }

  // —— AI：使用纯逻辑 aiPlan 做 BFS 绕障 + 火线规避 + 共线预判射击 ——
  function aiStep(dt) {
    const ai = state.tanks[1];
    const human = state.tanks[0];
    if (!ai.alive || !human.alive || state.over) return;
    aiTimer -= dt;
    if (aiTimer > 0) return;
    const tier = difficultyForLevel(level);
    const config = logic.aiConfig(tier, level);
    aiTimer = config.reaction;

    const plan = logic.aiPlan(state, 1, { difficulty: tier, level });
    if (!plan) return;
    if (plan.dir) logic.move(state, 1, plan.dir);
    if (plan.shoot) logic.shoot(state, 1);
  }

  // 鼠标瞄准：百分比坐标 → 相对玩家坦克的角度；死区 + 迟滞 + 冷却 + 平滑。
  function aimAt(xPct, yPct, force = false) {
    const tank = state && state.tanks[0];
    if (!tank || !tank.alive || finished || paused) return;
    const dx = xPct - pctX(tank.x);
    const dy = yPct - pctY(tank.y);
    const dist = Math.hypot(dx, dy);
    if (dist < AIM_DEADZONE && !force) return; // 死区：靠近炮塔时忽略，避免抖动
    const raw = Math.atan2(dy, dx);
    const now = performance.now();
    if (!aim || now - aim.at > AIM_DECAY) {
      aim = { angle: raw, at: now, turnAt: 0 };
    } else if (force) {
      // 点击开火时立即对准，避免平滑滞后导致射向旧方向
      aim.angle = raw;
      aim.at = now;
    } else {
      aim.angle += angleDelta(aim.angle, raw) * AIM_SMOOTH;
      aim.at = now;
    }
    const wanted = angleToDir(aim.angle);
    if (wanted === tank.dir) return;
    if (!force) {
      // 迟滞：新方向必须显著优于当前方向，且两次转向间隔足够长
      if (now - (aim.turnAt || 0) < TURN_COOLDOWN) return;
      const dirStrength = { right: Math.cos(aim.angle), down: Math.sin(aim.angle),
        left: -Math.cos(aim.angle), up: -Math.sin(aim.angle) };
      const currentStrength = dirStrength[tank.dir];
      if (currentStrength > 0 && dirStrength[wanted] < currentStrength * AIM_HYSTERESIS) return;
    }
    aim.turnAt = now;
    logic.face(state, 0, wanted);
    sync();
  }

  loop = ctx.loop((dt) => {
    if (finished || state.over || paused) return;
    if (ctx.mode === 'solo') aiStep(dt);

    moveTimer -= dt;
    if (moveTimer <= 0) {
      moveTimer = MOVE_INTERVAL;
      for (let p = 0; p < 2; p += 1) {
        const dir = dirStacks[p][dirStacks[p].length - 1];
        if (dir) logic.move(state, p, dir);
      }
    }
    const result = logic.step(state, dt);
    handleEvents(result);
    sync();
    updateHud();
  });

  function pressDir(player, dir) {
    const stack = dirStacks[player];
    const i = stack.indexOf(dir);
    if (i >= 0) stack.splice(i, 1);
    stack.push(dir);
  }

  function releaseDir(player, dir) {
    const stack = dirStacks[player];
    const i = stack.indexOf(dir);
    if (i >= 0) stack.splice(i, 1);
  }

  function clearHeld() {
    dirStacks[0].length = 0;
    dirStacks[1].length = 0;
  }

  function onKeyDown(event) {
    if (event.repeat) return;
    const mapping = KEY_DIR[event.code];
    if (mapping) {
      if (ctx.mode === 'solo' && mapping.player === 1) return;
      pressDir(mapping.player, mapping.dir);
      event.preventDefault();
      return;
    }
    if (Object.prototype.hasOwnProperty.call(KEY_FIRE, event.code)) {
      if (ctx.mode === 'solo' && KEY_FIRE[event.code] === 1) return;
      if (paused || finished) return;
      logic.shoot(state, KEY_FIRE[event.code]);
      sync();
      updateHud();
      event.preventDefault();
    }
  }

  function onKeyUp(event) {
    const mapping = KEY_DIR[event.code];
    if (mapping) releaseDir(mapping.player, mapping.dir);
  }

  // 桌面端鼠标悬停瞄准：core 仅在按住按键时转发 move，这里直接监听棋盘以获得
  // 无需按住右键的平滑瞄准体验；点击开火仍走 core 的统一 pointer 分发。
  function onBoardPointer(event) {
    if (ctx.mode !== 'solo') return;
    const rect = ctx.board.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const force = event.type === 'pointerdown';
    aimAt(((event.clientX - rect.left) / rect.width) * 100,
      ((event.clientY - rect.top) / rect.height) * 100, force);
  }
  ctx.listen(ctx.board, 'pointermove', onBoardPointer);
  ctx.listen(ctx.board, 'pointerdown', onBoardPointer);
  ctx.listen(document, 'keydown', onKeyDown);
  ctx.listen(document, 'keyup', onKeyUp);

  return {
    supportsHeldDir: true,
    start() {
      loadLevel();
      reset();
      ctx.setPad(true);
      loop.play();
    },
    restart() {
      loadLevel();
      clearHeld();
      reset();
      loop.play();
    },
    pause() {
      paused = true;
      loop.pause();
      clearHeld();
    },
    resume() {
      paused = false;
      clearHeld();
      if (!finished) loop.play();
    },
    destroy() {
      loop.stop();
      clearHeld();
    },
    handleInput(type, payload) {
      if (finished || !state || paused) return;
      const player = clamp((payload.player || 1) - 1, 0, 1);
      if (ctx.mode === 'solo' && player === 1) return;
      if (type === 'keydown') {
        if (payload.dir) pressDir(player, payload.dir);
        return;
      }
      if (type === 'keyup') {
        if (payload.dir) releaseDir(player, payload.dir);
        return;
      }
      if (type === 'key') {
        if (payload.action) {
          logic.shoot(state, player);
          sync();
          updateHud();
        } else if (payload.dir) {
          // 兼容键盘设备（core 的键盘转 key）；方向键按下即压栈，抬起由 document keyup 处理。
          pressDir(player, payload.dir);
        }
        return;
      }
      if (type === 'pointer') {
        if (player === 0 && (payload.phase === 'move' || payload.phase === 'down')) {
          aimAt(payload.x, payload.y, payload.phase === 'down');
        }
        if (payload.phase === 'down') {
          logic.shoot(state, player);
          sync();
          updateHud();
        }
      }
    },
  };
}
