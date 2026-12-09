import * as logic from '../logic/paddle.js';

const TRAIL_COUNT = 6;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function createPaddleView(ctx) {
  let games = [];
  let turn = 0;
  let targets = [logic.WIDTH / 2, logic.WIDTH / 2];
  let loop = null;
  let renderedKey = '';
  let brickNodes = new Map();
  let paddleNode = null;
  let ballNode = null;
  let trailNodes = [];
  let trail = [];
  let finished = false;

  function active() {
    return games[turn];
  }

  function ensureRender() {
    const game = active();
    const key = `${turn}:${game.level}`;
    if (key === renderedKey) return;
    renderedKey = key;
    ctx.board.innerHTML = '';
    brickNodes = new Map();
    game.bricks.forEach((brick) => {
      const node = document.createElement('div');
      node.className = 'pball-brick';
      node.style.setProperty('--r', brick.r);
      node.style.setProperty('--c', brick.c);
      node.style.setProperty('--c1', brick.color);
      ctx.board.appendChild(node);
      brickNodes.set(`${brick.r},${brick.c}`, node);
    });
    paddleNode = document.createElement('div');
    paddleNode.className = 'pball-paddle';
    ballNode = document.createElement('div');
    ballNode.className = 'pball-ball';
    ctx.board.appendChild(paddleNode);
    ctx.board.appendChild(ballNode);
    trailNodes = [];
    for (let i = 0; i < TRAIL_COUNT; i += 1) {
      const node = document.createElement('div');
      node.className = 'pball-trail';
      node.style.opacity = String(0.22 - i * 0.03);
      ctx.board.appendChild(node);
      trailNodes.push(node);
    }
    trail = [];
    sync();
  }

  function sync() {
    const game = active();
    if (!paddleNode || !ballNode) return;
    paddleNode.style.setProperty('--px', `${(game.paddle.x / logic.WIDTH) * 100}%`);
    ballNode.style.setProperty('--x', (game.ball.x / logic.WIDTH) * 100);
    ballNode.style.setProperty('--y', (game.ball.y / logic.HEIGHT) * 100);
    trailNodes.forEach((node, index) => {
      const point = trail[index];
      if (!point) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      node.style.setProperty('--x', (point.x / logic.WIDTH) * 100);
      node.style.setProperty('--y', (point.y / logic.HEIGHT) * 100);
    });
  }

  function updateHud() {
    const game = active();
    const lives = '●'.repeat(Math.max(0, game.lives));
    if (ctx.mode === 'duo') {
      ctx.hud.setScore(games.map((item) => item.score).join(' : '));
      ctx.hud.setExtra(`玩家 ${turn + 1} · ${lives}`);
    } else {
      ctx.hud.setScore(game.score);
      ctx.hud.setExtra(`${lives} · 第 ${game.level} 关`);
    }
  }

  function finish() {
    finished = true;
    loop.pause();
    ctx.fx.shake();
    const scores = games.map((game) => game.score);
    ctx.hud.saveBest(Math.max(...scores));
    const title = ctx.mode === 'duo'
      ? (scores[0] === scores[1] ? '平局' : scores[0] > scores[1] ? '玩家 1 获胜' : '玩家 2 获胜')
      : '游戏结束';
    ctx.hud.overlay(title, `比分 ${scores.join(' : ')}`);
    ctx.announce(title);
  }

  function handleEvents(events, game) {
    if (events.hitBrick) {
      const brick = events.hitBrick;
      const node = brickNodes.get(`${brick.r},${brick.c}`);
      if (node && !node.classList.contains('is-break')) {
        node.classList.add('is-break');
        const rect = logic.brickRect(brick.r, brick.c);
        ctx.fx.burst(((rect.x + rect.w / 2) / logic.WIDTH) * 100, ((rect.y + rect.h / 2) / logic.HEIGHT) * 100, brick.color, 6);
      }
    }
    if (events.hitPaddle && paddleNode) {
      paddleNode.classList.remove('is-hit');
      void paddleNode.offsetWidth;
      paddleNode.classList.add('is-hit');
      paddleNode.addEventListener('animationend', () => paddleNode.classList.remove('is-hit'), { once: true });
    }
    if (events.lostLife) {
      ctx.fx.shake();
      if (game.lives <= 0) {
        if (ctx.mode === 'duo' && games.some((item, index) => index !== turn && item.lives > 0)) {
          turn = turn === 0 ? 1 : 0;
          renderedKey = '';
          ensureRender();
          ctx.hud.announce(`轮到玩家 ${turn + 1}`);
        } else {
          finish();
        }
      }
    }
    if (events.cleared) {
      const next = logic.createGame(game.level + 1);
      next.lives = game.lives;
      next.score = game.score;
      games[turn] = next;
      renderedKey = '';
      ensureRender();
      ctx.fx.flash();
      ctx.fx.float(50, 50, `第 ${next.level} 关`, '#fbbf24');
    }
  }

  loop = ctx.loop((dt) => {
    if (finished) return;
    const game = active();
    const result = logic.advance(game, dt, targets[turn]);
    game.ball = result.ball;
    game.paddle = result.paddle;
    game.bricks = result.bricks;
    game.score = result.score;
    game.lives = result.lives;
    game.level = result.level;
    trail.unshift({ x: game.ball.x, y: game.ball.y });
    if (trail.length > TRAIL_COUNT) trail.pop();
    ensureRender();
    sync();
    handleEvents(result.events, game);
    updateHud();
  });

  function reset() {
    finished = false;
    turn = 0;
    targets = [logic.WIDTH / 2, logic.WIDTH / 2];
    games = ctx.mode === 'duo' ? [logic.createGame(1), logic.createGame(1)] : [logic.createGame(1)];
    renderedKey = '';
    ctx.hud.hideOverlay();
    ensureRender();
    updateHud();
  }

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
    pause() { loop.pause(); },
    resume() { if (!finished) loop.play(); },
    destroy() { loop.stop(); },
    handleInput(type, payload) {
      if (finished) return;
      const player = ctx.mode === 'duo' ? clamp((payload.player || 1) - 1, 0, 1) : 0;
      if (type === 'pointer') {
        if (payload.phase === 'down' || payload.phase === 'move') {
          targets[player] = clamp((payload.x / 100) * logic.WIDTH, 0, logic.WIDTH);
        }
        return;
      }
      if (type === 'tiltmove') {
        targets[0] = clamp(logic.WIDTH / 2 + (payload.gamma || 0) * 8, 0, logic.WIDTH);
        return;
      }
      if (payload.dir === 'left') targets[player] = clamp(targets[player] - 38, 0, logic.WIDTH);
      else if (payload.dir === 'right') targets[player] = clamp(targets[player] + 38, 0, logic.WIDTH);
    },
  };
}
