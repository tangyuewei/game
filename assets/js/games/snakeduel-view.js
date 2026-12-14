import * as logic from '../logic/snakeduel.js';
import { difficultyForLevel } from '../logic/progression.js';

const DIRS = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 },
  left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
};

const KEY_DIRS = {
  KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
};

const COLORS = ['#4ade80', '#22d3ee'];

export function createSnakeDuelView(ctx) {
  let game = null;
  let loop = null;
  let accumulator = 0;
  let over = false;
  let interval = 140;
  let lastDeaths = [];
  let level = 1;

  // 每个玩家当前方向输入（来自按住的键 / 手柄 / 指针 / 滑动）
  let inputDir = [null, null];
  // 非键盘输入（pad / 指针 / 滑动）只保留一个 tick；滑动期间屏蔽指针方向。
  let transientDir = [null, null];
  let swiping = false;
  // 按住的键栈：最后按下且仍未松开的键优先
  const keyStack = [[], []];
  const segNodes = [[], []];
  const foodNodes = [];

  function cellPercent(player) {
    const snake = game.snakes[player];
    const head = snake.body[0];
    return {
      x: ((head.x + 0.5) / logic.COLS) * 100,
      y: ((head.y + 0.5) / logic.ROWS) * 100,
    };
  }

  function recomputeHeld(player) {
    const stack = keyStack[player];
    inputDir[player] = stack.length ? DIRS[stack[stack.length - 1]] : null;
  }

  function clearInputs() {
    keyStack[0].length = 0;
    keyStack[1].length = 0;
    inputDir = [null, null];
    transientDir = [null, null];
    swiping = false;
  }

  // keyboard：持续按住直到 keyup；其他来源：只保留一个 tick。
  function setDir(player, dirName, transient = false) {
    if (!DIRS[dirName]) return;
    if (transient) {
      transientDir[player] = DIRS[dirName];
      inputDir[player] = DIRS[dirName];
    } else {
      transientDir[player] = null;
      recomputeHeld(player);
    }
  }

  function ensureNodes() {
    game.snakes.forEach((snake, player) => {
      const nodes = segNodes[player];
      while (nodes.length < snake.body.length) {
        const node = document.createElement('div');
        node.className = 'snakeduel-seg';
        ctx.board.appendChild(node);
        nodes.push(node);
      }
      while (nodes.length > snake.body.length) nodes.pop().remove();
    });
    while (foodNodes.length < game.food.length) {
      const node = document.createElement('div');
      node.className = 'snakeduel-food';
      ctx.board.appendChild(node);
      foodNodes.push(node);
    }
    foodNodes.forEach((node, i) => {
      node.hidden = i >= game.food.length;
    });
  }

  function render() {
    ensureNodes();
    game.snakes.forEach((snake, player) => {
      segNodes[player].forEach((node, i) => {
        const seg = snake.body[i];
        const isHead = i === 0;
        node.className = `snakeduel-seg snakeduel-seg--p${player + 1}${isHead ? ' snakeduel-seg--head' : ''}`;
        // 双人模式给蛇头标注玩家编号，手机端可一眼辨认自己控制的蛇
        if (isHead && ctx.mode === 'duo') node.dataset.owner = String(player + 1);
        else if (isHead) node.removeAttribute('data-owner');
        node.style.setProperty('--x', seg.x);
        node.style.setProperty('--y', seg.y);
      });
    });
    game.food.forEach((f, i) => {
      foodNodes[i].style.setProperty('--x', f.x);
      foodNodes[i].style.setProperty('--y', f.y);
    });
  }

  function describeDeath(player, beforeHeads) {
    const snake = game.snakes[player];
    const head = snake.body[0] || beforeHeads[player];
    if (!head || head.x < 0 || head.y < 0 || head.x >= logic.COLS || head.y >= logic.ROWS) return '撞墙';
    const other = game.snakes[1 - player];
    if (head.x === other.body[0].x && head.y === other.body[0].y) return '对头相撞';
    if (snake.body.slice(1).some((s) => s.x === head.x && s.y === head.y)) return '撞到自己';
    return '撞到对手';
  }

  function updateHud(reasonText) {
    ctx.hud.setScore(`${game.snakes[0].score} : ${game.snakes[1].score}`);
    const alive = game.snakes.map((s) => (s.alive ? '存活' : '淘汰'));
    let extra = `P1 ${alive[0]} / P2 ${alive[1]}`;
    if (ctx.mode === 'solo') extra = `第 ${level} 关 · P1 ${alive[0]} / 电脑 ${alive[1]}`;
    if (reasonText) extra += ` · ${reasonText}`;
    ctx.hud.setExtra(extra);
  }

  function finish() {
    over = true;
    clearInputs();
    loop.pause();
    ctx.fx.shake();
    const title = game.winner === 1 ? '玩家 1 获胜' : game.winner === 2 ? '玩家 2 获胜' : '同归于尽';
    const desc = `比分 ${game.snakes[0].score} : ${game.snakes[1].score}`;
    if (ctx.mode === 'solo') {
      ctx.hud.saveBest(game.snakes[0].score);
      const won = game.winner === 1;
      if (won) {
        level += 1;
        ctx.storage.set('level:snakeduel', level);
        ctx.hud.overlay(title, `${desc} · 进入第 ${level} 关`, {
          actionLabel: '下一关',
          onAction: () => { reset(); loop.play(); },
        });
      } else {
        level = 1;
        ctx.storage.set('level:snakeduel', level);
        ctx.hud.overlay(title, desc, { actionLabel: '再来一局', onAction: () => { reset(); loop.play(); } });
      }
    } else {
      ctx.hud.overlay(title, desc);
    }
    ctx.announce(title);
  }

  function tick() {
    if (over) return;
    const beforeHeads = game.snakes.map((s) => ({ ...s.body[0] }));
    const dirs = game.snakes.map((snake, i) => {
      if (!snake.alive) return snake.dir;
      if (ctx.mode === 'solo' && i === 1) {
        return logic.aiDir(game, 1, Math.random, difficultyForLevel(level));
      }
      return inputDir[i] || snake.dir;
    });
    // 非键盘方向输入只作用于本 tick，之后回到按键按住状态（若有）。
    for (let i = 0; i < 2; i += 1) if (transientDir[i]) recomputeHeld(i);
    transientDir = [null, null];
    swiping = false;

    const events = logic.step(game, dirs);
    lastDeaths = events.deaths;

    // 死亡爆点
    events.deaths.forEach((player) => {
      const p = cellPercent(player);
      ctx.fx.burst(p.x, p.y, COLORS[player], 14);
    });
    if (events.ate.length) {
      events.ate.forEach((player) => {
        const p = cellPercent(player);
        ctx.fx.float(p.x, p.y, '+10', COLORS[player]);
      });
    }

    // 速度仅由玩家自己的得分决定（单人跟随关卡提升，双人各自按自己的分数）。
    const ownScore = ctx.mode === 'solo' ? game.snakes[0].score : 0;
    interval = Math.max(80, 140 - ownScore * 0.6);
    render();

    let reason = '';
    if (events.deaths.length) {
      reason = events.deaths.map((p) => `P${p + 1} ${describeDeath(p, beforeHeads)}`).join('，');
    }
    updateHud(reason);
    if (events.over) finish();
  }

  function reset() {
    over = false;
    accumulator = 0;
    interval = 140;
    lastDeaths = [];
    if (ctx.mode === 'solo') {
      const saved = ctx.storage.get('level:snakeduel', 1);
      level = Number.isFinite(saved) && saved >= 1 ? Math.floor(saved) : 1;
    }
    clearInputs();
    game = logic.createGame(ctx.mode);
    segNodes.forEach((nodes) => nodes.forEach((node) => node.remove()));
    segNodes[0] = [];
    segNodes[1] = [];
    foodNodes.forEach((node) => node.remove());
    foodNodes.length = 0;
    ctx.board.querySelectorAll('.snakeduel-seg,.snakeduel-food').forEach((n) => n.remove());
    ctx.hud.hideOverlay();
    render();
    updateHud();
  }

  loop = ctx.loop((dt) => {
    if (over) return;
    accumulator += dt;
    let guard = 0;
    while (accumulator >= interval && !over && guard < 8) {
      accumulator -= interval;
      tick();
      guard += 1;
    }
  });

  // 键盘按住状态：P1 = WASD，P2 = 方向键（最后按下且仍按住的键生效）
  ctx.listen(document, 'keydown', (event) => {
    if (over) return;
    const name = KEY_DIRS[event.code];
    if (!name) return;
    const player = event.code.startsWith('Arrow') ? 1 : 0;
    if (ctx.mode === 'solo' && player === 1) return;
    const stack = keyStack[player];
    const at = stack.indexOf(name);
    if (at >= 0) stack.splice(at, 1);
    stack.push(name);
    recomputeHeld(player);
  });
  ctx.listen(document, 'keyup', (event) => {
    const name = KEY_DIRS[event.code];
    if (!name) return;
    const players = ctx.mode === 'duo' ? [0, 1] : [0];
    players.forEach((player) => {
      const stack = keyStack[player];
      const at = stack.indexOf(name);
      if (at >= 0) stack.splice(at, 1);
      recomputeHeld(player);
    });
  });

  return {
    start() {
      reset();
      ctx.setPad(true);
      loop.play();
    },
    restart() {
      reset();
      loop.play();
    },
    pause() {
      clearInputs();
      loop.pause();
    },
    resume() {
      clearInputs();
      if (!over) loop.play();
    },
    destroy() {
      clearInputs();
      loop.stop();
      ctx.board.querySelectorAll('.snakeduel-seg,.snakeduel-food').forEach((n) => n.remove());
    },
    handleInput(type, payload) {
      if (over || !payload) return;
      const player = Math.max(0, Math.min(1, (payload.player || 1) - 1));
      if (type === 'key') {
        // 键盘已由 document 监听处理；这里主要服务屏幕方向键（pad）
        if (ctx.mode === 'solo' && player === 1) return;
        setDir(player, payload.dir, true);
        return;
      }
      if (type === 'swipe') {
        if (ctx.mode === 'solo' && player === 1) return;
        swiping = true;
        setDir(player, payload.dir, true);
        return;
      }
      if (type === 'pointer') {
        if (ctx.mode === 'solo' && player === 1) return;
        if (swiping) return; // 滑动手势期间忽略指针转向
        // 触摸滑动时 pointerdown 落在起点，方向尚未确定；若据此转向会与真实滑动方向相反。
        // 忽略 down 阶段，交给抬起时（终点，方向正确）与 swipe 事件决定方向。
        if (payload.phase === 'down') return;
        if (!game || !game.snakes[player].alive) return;
        const head = cellPercent(player);
        const dx = payload.x - head.x;
        const dy = payload.y - head.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 3) return;
        setDir(player, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'), true);
      }
    },
  };
}
