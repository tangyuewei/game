import * as logic from '../logic/pong.js';

const TRAIL_COUNT = 5;
const PADDLE_SPEED = 0.06; // 单位/毫秒
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function createPongView(ctx) {
  let game = null;
  let loop = null;
  let over = false;
  let bestRally = 0;
  let p1Target = (logic.H - logic.PADDLE_H) / 2;
  let p2Target = (logic.H - logic.PADDLE_H) / 2;
  const held = new Set();
  const paddleNodes = [];
  let ballNode = null;
  let netNode = null;
  const trailNodes = [];
  let trail = [];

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
  }

  function updateHud() {
    if (!game) return;
    ctx.hud.setScore(`${game.p1.score} : ${game.p2.score}`);
    ctx.hud.setExtra(`回合 ${game.rally}`);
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
    ctx.hud.overlay(title, desc);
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

    const targets = { p1: p1Target, p2: ctx.mode === 'duo' ? p2Target : logic.aiTarget(game, 'normal') };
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
      const y = clamp((payload.y / 100) * logic.H - logic.PADDLE_H / 2, 0, logic.H - logic.PADDLE_H);
      if (ctx.mode === 'duo' && payload.player === 2) {
        p2Target = y;
      } else {
        p1Target = y;
      }
    },
  };
}
