import * as logic from '../logic/airhockey.js';
import { difficultyForLevel } from '../logic/progression.js';

const MALLET_SPEED = 0.55; // 单位/毫秒，与逻辑层速度上限一致
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// 键盘方向对应的单位向量：P1 = WASD，P2 = 方向键。
const KEY_VECTORS = {
  KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0],
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
};

export function createAirHockeyView(ctx) {
  let game = null;
  let loop = null;
  let over = false;
  let bestMargin = 0;
  let level = 1;
  let p1Target = { x: 15, y: logic.H / 2 };
  let p2Target = { x: 85, y: logic.H / 2 };
  const held = new Set();
  let malletNodes = [];
  let puckNode = null;
  let goalNodes = [];
  let centerNode = null;

  function build() {
    ctx.board.innerHTML = '';

    // 球场线条（中线、中圈）。
    centerNode = document.createElement('div');
    centerNode.className = 'ah-center';
    ctx.board.appendChild(centerNode);

    // 两侧球门缺口。
    goalNodes = [1, 2].map((side) => {
      const node = document.createElement('div');
      node.className = `ah-goal ah-goal--${side}`;
      ctx.board.appendChild(node);
      return node;
    });

    // 球槌与冰球。
    malletNodes = [1, 2].map((side) => {
      const node = document.createElement('div');
      node.className = `ah-mallet ah-mallet--${side}`;
      ctx.board.appendChild(node);
      return node;
    });
    puckNode = document.createElement('div');
    puckNode.className = 'ah-puck';
    ctx.board.appendChild(puckNode);
  }

  function position(node, entity) {
    node.style.left = `${(entity.x / logic.W) * 100}%`;
    node.style.top = `${(entity.y / logic.H) * 100}%`;
  }

  function sync() {
    if (!game || !puckNode) return;
    position(malletNodes[0], game.p1);
    position(malletNodes[1], game.p2);
    position(puckNode, game.puck);
    // 球门闪烁提示最近失分的一侧。
    if (game.lastGoal) {
      const idx = game.lastGoal === 1 ? 0 : 1;
      goalNodes.forEach((node, i) => node.classList.toggle('is-flash', i === idx));
    }
  }

  function updateHud() {
    if (!game) return;
    ctx.hud.setScore(`${game.p1.score} : ${game.p2.score}`);
    ctx.hud.setExtra(ctx.mode === 'solo' ? `第 ${level} 关 · 先到 ${logic.WIN_SCORE} 分` : `先到 ${logic.WIN_SCORE} 分`);
  }

  function flashGoal(scorer) {
    const idx = scorer === 1 ? 0 : 1;
    const node = goalNodes[idx];
    node.classList.remove('is-flash');
    void node.offsetWidth;
    node.classList.add('is-flash');
    node.addEventListener('animationend', () => node.classList.remove('is-flash'), { once: true });
    const x = scorer === 1 ? 96 : 4;
    ctx.fx.burst(x, 50, '#60a5fa', 10);
    ctx.fx.float(50, 30, scorer === 1 ? '玩家 1 得分' : (ctx.mode === 'duo' ? '玩家 2 得分' : '电脑得分'), '#fbbf24');
  }

  function finish() {
    over = true;
    loop.pause();
    held.clear();
    ctx.fx.shake();
    const winner = game.winner;
    const margin = Math.abs(game.p1.score - game.p2.score);
    if (margin > bestMargin) bestMargin = margin;
    ctx.hud.saveBest(bestMargin);
    const title = ctx.mode === 'duo'
      ? `玩家 ${winner} 获胜`
      : (winner === 1 ? '你赢了！' : '电脑获胜');
    const desc = `比分 ${game.p1.score} : ${game.p2.score}`;
    if (ctx.mode === 'solo') {
      if (winner === 1) {
        level += 1;
        ctx.storage.set('level:airhockey', level);
        ctx.hud.overlay(title, `${desc} · 进入第 ${level} 关`, {
          actionLabel: '下一关', onAction: () => { reset(); loop.play(); },
        });
      } else {
        level = 1;
        ctx.storage.set('level:airhockey', level);
        ctx.hud.overlay(title, desc, { actionLabel: '再来一局', onAction: () => { reset(); loop.play(); } });
      }
    } else {
      ctx.hud.overlay(title, desc);
    }
    ctx.announce(title);
  }

  function reset() {
    game = logic.createGame();
    over = false;
    bestMargin = 0;
    if (ctx.mode === 'solo') {
      const saved = ctx.storage.get('level:airhockey', 1);
      level = Number.isFinite(saved) && saved >= 1 ? Math.floor(saved) : 1;
    }
    p1Target = { x: 15, y: logic.H / 2 };
    p2Target = { x: 85, y: logic.H / 2 };
    held.clear();
    build();
    ctx.hud.hideOverlay();
    sync();
    updateHud();
  }

  // 每帧由按住的键推导目标位置增量（速度 × 时间）。
  function applyKeyboard(dt) {
    const step = MALLET_SPEED * clamp(dt, 0, logic.MAX_DT);
    let dx1 = 0; let dy1 = 0;
    let dx2 = 0; let dy2 = 0;
    for (const code of held) {
      const vec = KEY_VECTORS[code];
      if (!vec) continue;
      // 单人时方向键与 WASD 一样控制 P1（此前会被误当作 P2 输入）。
      const isP2 = ctx.mode === 'duo' && code.startsWith('Arrow');
      if (isP2) {
        dx2 += vec[0] * step;
        dy2 += vec[1] * step;
      } else {
        dx1 += vec[0] * step;
        dy1 += vec[1] * step;
      }
    }
    p1Target.x = clamp(p1Target.x + dx1, logic.MALLET_R, logic.W / 2);
    p1Target.y = clamp(p1Target.y + dy1, logic.MALLET_R, logic.H - logic.MALLET_R);
    if (ctx.mode === 'duo') {
      p2Target.x = clamp(p2Target.x + dx2, logic.W / 2, logic.W - logic.MALLET_R);
      p2Target.y = clamp(p2Target.y + dy2, logic.MALLET_R, logic.H - logic.MALLET_R);
    }
  }

  function onKeyDown(event) {
    if (KEY_VECTORS[event.code]) {
      if (event.code.startsWith('Arrow')) event.preventDefault();
      held.add(event.code);
    }
  }

  function onKeyUp(event) {
    held.delete(event.code);
  }

  ctx.listen(document, 'keydown', onKeyDown);
  ctx.listen(document, 'keyup', onKeyUp);

  loop = ctx.loop((dt) => {
    if (over || !game) return;
    const slice = clamp(dt, 0, logic.MAX_DT);
    applyKeyboard(slice);
    const targets = {
      p1: p1Target,
      p2: ctx.mode === 'duo' ? p2Target : logic.aiTarget(game, 'p2', difficultyForLevel(level)),
    };
    const events = logic.step(game, slice, targets);

    if (events.goal) {
      flashGoal(events.goal);
      ctx.fx.flash();
    } else {
      if (events.hit) {
        ctx.fx.burst((game.puck.x / logic.W) * 100, (game.puck.y / logic.H) * 100, '#93c5fd', 6);
      }
      if (events.wall) {
        ctx.fx.burst((game.puck.x / logic.W) * 100, game.puck.y < 3 ? 2 : 98, '#60a5fa', 3);
      }
    }

    const margin = Math.abs(game.p1.score - game.p2.score);
    if (margin > bestMargin) bestMargin = margin;

    sync();
    updateHud();
    if (game.over) finish();
  });

  return {
    start() {
      reset();
      loop.play();
    },
    restart() {
      reset();
      loop.play();
    },
    pause() {
      loop.pause();
      held.clear();
    },
    resume() {
      if (!over) loop.play();
    },
    destroy() {
      loop.stop();
      held.clear();
    },
    handleInput(type, payload) {
      if (over || !game || type !== 'pointer') return;
      if (payload.phase !== 'down' && payload.phase !== 'move') return;
      // 单人：鼠标 / 触摸控制 P1（球槌限制在本方半场）。
      // 双人：core 已按棋盘 X 中点分配 player，左半场控 P1、右半场控 P2。
      const player = ctx.mode === 'duo' ? (payload.player === 2 ? 2 : 1) : 1;
      // core 的 payload.x/y 都是棋盘宽/高的百分比（0..100），而逻辑层场地是
      // 100x60 单位。X 恰好同尺度，Y 必须按 H/100 换算，否则指针移到中线
      // (50%) 会被当成 50 单位（场地 83% 高度），球槌永远追不到冰球。
      const x = clamp(payload.x, player === 1 ? logic.MALLET_R : logic.W / 2,
        player === 1 ? logic.W / 2 : logic.W - logic.MALLET_R);
      const y = clamp((payload.y / 100) * logic.H, logic.MALLET_R, logic.H - logic.MALLET_R);
      if (player === 1) p1Target = { x, y };
      else p2Target = { x, y };
    },
  };
}
