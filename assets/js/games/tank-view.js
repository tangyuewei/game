import * as logic from '../logic/tank.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const KEY_DIR = {
  KeyW: { player: 0, dir: 'up' }, KeyS: { player: 0, dir: 'down' },
  KeyA: { player: 0, dir: 'left' }, KeyD: { player: 0, dir: 'right' },
  ArrowUp: { player: 1, dir: 'up' }, ArrowDown: { player: 1, dir: 'down' },
  ArrowLeft: { player: 1, dir: 'left' }, ArrowRight: { player: 1, dir: 'right' },
};
const KEY_FIRE = { Space: 0, Enter: 1 };
const AI_COOLDOWN = 320; // 毫秒，AI 两次决策间隔

export function createTankView(ctx) {
  let state = null;
  let loop = null;
  let finished = false;
  let boardBuilt = false;
  let aiTimer = 0;
  let aiFlip = false;

  // 每个玩家维护一个「按下顺序」栈：持续按住时，最后按下的方向优先。
  const dirStacks = [[], []];
  const wallsNode = { current: null };
  const tanksNode = [null, null];
  const hpBarNodes = [null, null];
  const bulletNodes = { current: null };

  function pctX(x) { return ((x + 0.5) / logic.COLS) * 100; }
  function pctY(y) { return ((y + 0.5) / logic.ROWS) * 100; }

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

    const bullets = document.createElement('div');
    bullets.className = 'tank-bullets';
    ctx.board.appendChild(bullets);
    bulletNodes.current = bullets;

    state.walls.forEach((w) => {
      const node = document.createElement('span');
      node.className = 'tank-wall';
      node.style.setProperty('--x', `${(w.x / logic.COLS) * 100}%`);
      node.style.setProperty('--y', `${(w.y / logic.ROWS) * 100}%`);
      wallsNode.current.appendChild(node);
    });

    boardBuilt = true;
  }

  function updateHud() {
    const hp = (p) => '♥'.repeat(Math.max(0, state.tanks[p].hp)) + '♡'.repeat(Math.max(0, logic.MAX_HP - state.tanks[p].hp));
    ctx.hud.setScore(`${state.hits[0]} : ${state.hits[1]}`);
    if (ctx.mode === 'duo') {
      ctx.hud.setExtra(`P1 ${hp(0)} · P2 ${hp(1)}`);
    } else {
      ctx.hud.setExtra(`我方 ${hp(0)} · 敌方 ${hp(1)}`);
    }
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
    const title = ctx.mode === 'duo' ? `${player} 获胜` : winner === 0 ? '你赢了！' : ' AI 获胜';
    const desc = `比分 ${state.hits[0]} : ${state.hits[1]}`;
    if (ctx.mode === 'solo' && winner === 0) ctx.hud.saveBest(state.hits[0]);
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
  }

  function reset() {
    finished = false;
    aiTimer = 0;
    aiFlip = false;
    dirStacks[0].length = 0;
    dirStacks[1].length = 0;
    state = logic.createGame(ctx.mode);
    ctx.hud.hideOverlay();
    if (!boardBuilt) buildBoard();
    else {
      ctx.board.querySelectorAll('.tank-wall').forEach((n) => n.remove());
      state.walls.forEach((w) => {
        const node = document.createElement('span');
        node.className = 'tank-wall';
        node.style.setProperty('--x', `${(w.x / logic.COLS) * 100}%`);
        node.style.setProperty('--y', `${(w.y / logic.ROWS) * 100}%`);
        wallsNode.current.appendChild(node);
      });
    }
    sync();
    updateHud();
  }

  // —— AI：交替轴逼近玩家，共线且冷却就绪时开火 ——
  function aiStep(dt) {
    const ai = state.tanks[1];
    const human = state.tanks[0];
    if (!ai.alive || !human.alive || state.over) return;
    aiTimer -= dt;
    if (aiTimer > 0) return;
    aiTimer = AI_COOLDOWN;
    aiFlip = !aiFlip;

    if (logic.hasLineOfSight(state, 1, 0)) {
      const d = ai.y === human.y
        ? (human.x > ai.x ? 'right' : 'left')
        : (human.y > ai.y ? 'down' : 'up');
      logic.move(state, 1, d);
      logic.shoot(state, 1);
      return;
    }

    const dx = human.x - ai.x;
    const dy = human.y - ai.y;
    const preferred = aiFlip
      ? (dx !== 0 ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'))
      : (dy !== 0 ? (dy > 0 ? 'down' : 'up') : (dx > 0 ? 'right' : 'left'));
    const result = logic.move(state, 1, preferred);
    if (result.blocked) {
      const alternatives = ['up', 'down', 'left', 'right'].filter((d) => d !== preferred && logic.DIRS[d].x !== -logic.DIRS[preferred].x);
      for (const d of alternatives) {
        if (logic.move(state, 1, d).moved) break;
      }
    }
  }

  loop = ctx.loop((dt) => {
    if (finished || state.over) return;
    if (ctx.mode === 'solo') aiStep(dt);

    for (let p = 0; p < 2; p += 1) {
      const dir = dirStacks[p][dirStacks[p].length - 1];
      if (dir) logic.move(state, p, dir);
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
      const player = mapping.player;
      if (ctx.mode === 'solo' && player === 1) return;
      pressDir(player, mapping.dir);
      event.preventDefault();
      return;
    }
    if (Object.prototype.hasOwnProperty.call(KEY_FIRE, event.code)) {
      const player = KEY_FIRE[event.code];
      if (ctx.mode === 'solo' && player === 1) return;
      logic.shoot(state, player);
      sync();
      updateHud();
      event.preventDefault();
    }
  }

  function onKeyUp(event) {
    const mapping = KEY_DIR[event.code];
    if (mapping) releaseDir(mapping.player, mapping.dir);
  }

  ctx.listen(document, 'keydown', onKeyDown);
  ctx.listen(document, 'keyup', onKeyUp);

  return {
    start() {
      reset();
      ctx.setPad(true);
      loop.play();
    },
    restart() {
      clearHeld();
      reset();
      loop.play();
    },
    pause() {
      loop.pause();
      clearHeld();
    },
    resume() {
      clearHeld();
      if (!finished) loop.play();
    },
    destroy() {
      loop.stop();
      clearHeld();
    },
    handleInput(type, payload) {
      if (finished || !state) return;
      const player = clamp((payload.player || 1) - 1, 0, 1);
      if (ctx.mode === 'solo' && player === 1) return;
      if (type === 'key') {
        if (payload.action) {
          logic.shoot(state, player);
          sync();
          updateHud();
        } else if (payload.dir) {
          pressDir(player, payload.dir);
        }
        return;
      }
      if (type === 'pointer' && payload.phase === 'down') {
        // 轻触/点击即开火（触屏与鼠标）；移动方向仍以键盘为主
        logic.shoot(state, player);
        sync();
        updateHud();
      }
    },
  };
}
