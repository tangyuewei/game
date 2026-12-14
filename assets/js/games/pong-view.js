import * as logic from '../logic/pong.js';
import { difficultyForLevel, scaleForLevel } from '../logic/progression.js';

const TRAIL_COUNT = 5;
const PADDLE_SPEED = 0.06; // 单位/毫秒
const POINTER_RATE = 0.35; // 指针目标每毫秒最大位移（防止瞬移点球）
const SERVE_MS = 900; // 发球倒计时
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function createPongView(ctx) {
  let game = null;
  let loop = null;
  let over = false;
  let bestRally = 0;
  let p1Target = (logic.H - logic.PADDLE_H) / 2;
  let p2Target = (logic.H - logic.PADDLE_H) / 2;
  let level = 1;
  let wins = 0;
  const held = new Set();
  const paddleNodes = [];
  let ballNode = null;
  let netNode = null;
  let serveNode = null;
  const trailNodes = [];
  let trail = [];
  let aiOptions = { difficulty: 'easy', reactionMs: 340 };

  function configureAi() {
    aiOptions = {
      difficulty: difficultyForLevel(level),
      reactionMs: scaleForLevel(level, 360, 90, true),
    };
  }

  function build() {
    ctx.board.innerHTML = '';
    paddleNodes.length = 0;
    trailNodes.length = 0;

    netNode = document.createElement('div');
    netNode.className = 'pong-net';
    ctx.board.appendChild(netNode);

    for (let i = 0; i < 2; i += 1) {
      const node = document.createElement('div');
      node.className = `pong-paddle pong-paddle--${i + 1}`;
      ctx.board.appendChild(node);
      paddleNodes.push(node);
    }

    for (let i = 0; i < TRAIL_COUNT; i += 1) {
      const node = document.createElement('div');
      node.className = 'pong-trail';
      node.style.opacity = String(0.2 - i * 0.035);
      ctx.board.appendChild(node);
      trailNodes.push(node);
    }

    ballNode = document.createElement('div');
    ballNode.className = 'pong-ball';
    ctx.board.appendChild(ballNode);

    serveNode = document.createElement('div');
    serveNode.className = 'pong-serve';
    serveNode.hidden = true;
    ctx.board.appendChild(serveNode);
  }

  function sync() {
    if (!game) return;
    paddleNodes[0].style.top = `${(game.p1.y / logic.H) * 100}%`;
    paddleNodes[1].style.top = `${(game.p2.y / logic.H) * 100}%`;
    ballNode.style.left = `${(game.ball.x / logic.W) * 100}%`;
    ballNode.style.top = `${(game.ball.y / logic.H) * 100}%`;
    trailNodes.forEach((node, index) => {
      const point = trail[index];
      if (!point) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      node.style.left = `${(point.x / logic.W) * 100}%`;
      node.style.top = `${(point.y / logic.H) * 100}%`;
    });
    if (serveNode) {
      serveNode.hidden = !game.serving;
      if (game.serving) {
        const left = Math.ceil(Math.max(0, SERVE_MS - game.serveTimer) / 1000);
        serveNode.textContent = String(left);
      }
    }
  }

  function updateHud() {
    if (!game) return;
    ctx.hud.setScore(`${game.p1.score} : ${game.p2.score}`);
    ctx.hud.setExtra(ctx.mode === 'solo'
      ? `第 ${level} 关 · 回合 ${game.rally}`
      : `回合 ${game.rally}`);
  }

  function finish() {
    over = true;
    game.running = false;
    loop.pause();
    held.clear();
    ctx.fx.shake();
    ctx.hud.saveBest(bestRally);
    const winner = game.p1.score >= game.p2.score ? 1 : 2;
    const title = ctx.mode === 'duo'
      ? `玩家 ${winner} 获胜`
      : (winner === 1 ? '你赢了！' : '电脑获胜');
    const desc = `比分 ${game.p1.score} : ${game.p2.score} · 最长回合 ${bestRally}`;
    if (ctx.mode === 'solo' && winner === 1 && game.p2.score < logic.WIN_SCORE) {
      wins += 1;
      const nextLevel = level + 1;
      ctx.hud.overlay(title, `第 ${level} 关通过！${desc}`, {
        actionLabel: `进入第 ${nextLevel} 关 →`,
        onAction: () => {
          level = nextLevel;
          configureAi();
          reset();
          loop.play();
        },
      });
    } else {
      ctx.hud.overlay(title, desc, ctx.mode === 'solo' ? {
        actionLabel: `重试第 ${level} 关`,
        onAction: () => { reset(); loop.play(); },
      } : undefined);
    }
    ctx.announce(title);
  }

  function reset() {
    game = logic.createGame();
    over = false;
    bestRally = 0;
    p1Target = (logic.H - logic.PADDLE_H) / 2;
    p2Target = (logic.H - logic.PADDLE_H) / 2;
    held.clear();
    trail = [];
    configureAi();
    build();
    ctx.hud.hideOverlay();
    sync();
    updateHud();
  }

  // 键盘：P1 用 W/S，P2 用 ↑/↓；记录按住状态，暂停时清空。
  function onKeyDown(event) {
    if (event.code === 'KeyW' || event.code === 'KeyS' ||
        event.code === 'ArrowUp' || event.code === 'ArrowDown') {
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
    const slice = clamp(dt, 0, 50);
    const step = PADDLE_SPEED * slice;

    if (held.has('KeyW')) p1Target -= step;
    if (held.has('KeyS')) p1Target += step;
    if (ctx.mode === 'duo') {
      if (held.has('ArrowUp')) p2Target -= step;
      if (held.has('ArrowDown')) p2Target += step;
    }
    p1Target = clamp(p1Target, 0, logic.H - logic.PADDLE_H);
    p2Target = clamp(p2Target, 0, logic.H - logic.PADDLE_H);

    const targets = { p1: p1Target };
    if (ctx.mode === 'duo') targets.p2 = p2Target;
    else targets.ai = aiOptions;

    // 发球倒计时结束前冻结球，但仍允许移动挡板。
    if (game.serving && game.serveTimer >= SERVE_MS) logic.beginServe(game);
    const events = logic.step(game, slice, targets);

    if (game.rally > bestRally) bestRally = game.rally;
    trail.unshift({ x: game.ball.x, y: game.ball.y });
    if (trail.length > TRAIL_COUNT) trail.pop();

    if (events.hit) {
      const side = game.ball.vx > 0 ? 1 : 2;
      ctx.fx.burst(side === 1 ? 6 : 94, (game.ball.y / logic.H) * 100, '#22d3ee', 5);
    }
    if (events.wall) {
      ctx.fx.burst((game.ball.x / logic.W) * 100, game.ball.y < 2 ? 2 : 98, '#22d3ee', 3);
    }
    if (events.scored) {
      ctx.fx.flash();
      ctx.hud.announce(events.scored === 1 ? '玩家 1 得分' : (ctx.mode === 'duo' ? '玩家 2 得分' : '电脑得分'));
    }

    sync();
    updateHud();

    if (game.p1.score >= logic.WIN_SCORE || game.p2.score >= logic.WIN_SCORE) finish();
  });

  return {
    start() {
      level = 1;
      wins = 0;
      reset();
      // 双人对战显示两侧手柄；单人模式用指针/触摸控制左挡板，无需手柄
      ctx.setPad(ctx.mode === 'duo');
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
    supportsHeldDir: true,
    handleInput(type, payload) {
      if (over || !game) return;
      // 手机触摸滑动：core 在 touchend 派发 swipe，直接给对应球拍一个目标位移。
      // 此前只处理 pointer move，而真实 touch 滑动的 pointerdown 会被指针限速吃掉，
      // 导致快速滑动后球拍几乎不动。
      if (type === 'swipe') {
        if (!payload || !payload.dir) return;
        const player = ctx.mode === 'duo' && payload.player === 2 ? 1 : 0;
        const delta = (payload.dir === 'up' ? -1 : payload.dir === 'down' ? 1 : 0) * logic.H * 0.32;
        if (!delta) return;
        if (player === 1 && ctx.mode === 'duo') p2Target = clamp(p2Target + delta, 0, logic.H - logic.PADDLE_H);
        else p1Target = clamp(p1Target + delta, 0, logic.H - logic.PADDLE_H);
        return;
      }
      // 手机手柄：core 对手柄方向键派发 keydown/keyup（按住移动、松开停止）
      if (type === 'keydown' || type === 'keyup') {
        const up = payload.dir === 'up', down = payload.dir === 'down';
        if (!up && !down) return;
        const code = payload.player === 2
          ? (up ? 'ArrowUp' : 'ArrowDown')
          : (up ? 'KeyW' : 'KeyS');
        if (type === 'keydown') held.add(code);
        else held.delete(code);
        return;
      }
      if (type !== 'pointer') return;
      if (payload.phase !== 'down' && payload.phase !== 'move') return;
      const y = clamp((payload.y / 100) * logic.H - logic.PADDLE_H / 2, 0, logic.H - logic.PADDLE_H);
      const current = ctx.mode === 'duo' && payload.player === 2 ? p2Target : p1Target;
      // 指针目标限速：快速甩动/点球不会把挡板瞬移到触点。
      const rate = POINTER_RATE * 16;
      const next = clamp(current + clamp(y - current, -rate, rate), 0, logic.H - logic.PADDLE_H);
      if (ctx.mode === 'duo' && payload.player === 2) p2Target = next;
      else p1Target = next;
    },
  };
}
