import * as logic from '../logic/paddle.js';

const TRAIL_COUNT = 6;
const SERVE_MS = 800;
const KEY_SPEED = 380; // px/s：键盘持续按住的速度
const POINTER_SPEED = 900; // px/s：指针目标最大跟随速度
const BEST_KEY = 'best-level:paddle';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function createPaddleView(ctx) {
  let games = [];
  let turn = 0;
  let targets = [logic.WIDTH / 2, logic.WIDTH / 2];
  let keyDirs = [0, 0];
  let loop = null;
  let renderedKey = '';
  let brickNodes = new Map();
  let paddleNode = null;
  let ballNode = null;
  let trailNodes = [];
  let trail = [];
  let finished = false;
  let paused = false;
  let serveUntil = 0;
  let level = 1;
  let eliminated = [false, false];
  let launched = false;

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
      ctx.hud.setExtra(`${lives} · 第 ${level} 关`);
      if (serving() && !finished) ctx.hud.setExtra(`准备发球 · 第 ${level} 关`);
    }
  }

  function finish(title = null) {
    finished = true;
    loop.pause();
    ctx.fx.shake();
    const scores = games.map((game) => game.score);
    ctx.hud.saveBest(Math.max(...scores));
    const result = title || (ctx.mode === 'duo'
      ? (scores[0] === scores[1] ? '平局' : scores[0] > scores[1] ? '玩家 1 获胜' : '玩家 2 获胜')
      : '游戏结束');
    if (ctx.mode === 'solo') {
      const best = ctx.storage.get(BEST_KEY, 0);
      if (level > best) ctx.storage.set(BEST_KEY, level);
    }
    ctx.hud.overlay(result, `比分 ${scores.join(' : ')}`);
    ctx.announce(result);
  }

  function nextLevel() {
    finished = false;
    level += 1;
    games[0] = logic.createGame(level);
    targets[0] = logic.WIDTH / 2;
    keyDirs[0] = 0;
    renderedKey = '';
    beginServe();
    ensureRender();
    updateHud();
    loop.play();
  }

  function beginServe() {
    serveUntil = performance.now() + SERVE_MS;
    launched = false;
    trail = [];
  }

  function serving() {
    return performance.now() < serveUntil;
  }

  function launch() {
    const game = active();
    const rand = Math.random;
    // 随机化发球角度：水平 ±(18°~62°)，速度随关卡封顶系数。
    const angle = (18 + rand() * 44) * (Math.PI / 180) * (rand() < 0.5 ? -1 : 1);
    const speed = logic.speedFactor(game.level) * 142;
    games[turn] = logic.serveBall(game, Math.sin(angle) * speed, -Math.cos(angle) * speed);
    launched = true;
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
        if (ctx.mode === 'duo' && eliminated.some((value, index) => index !== turn && !value)) {
          eliminated[turn] = true;
          turn = turn === 0 ? 1 : 0;
          renderedKey = '';
          ensureRender();
          beginServe();
          ctx.hud.announce(`玩家 ${turn + 1} 出局`);
        } else {
          const title = ctx.mode === 'duo'
            ? `玩家 ${turn + 1} 获胜`
            : '游戏结束';
          finish(title);
        }
      } else {
        beginServe();
      }
    }
    if (events.cleared) {
      if (ctx.mode === 'solo') {
        finished = true;
        loop.pause();
        ctx.fx.flash();
        const next = level + 1;
        ctx.hud.overlay('过关！', `第 ${level} 关完成，进入第 ${next} 关`, {
          actionLabel: '下一关',
          onAction: nextLevel,
        });
        ctx.announce('过关');
      } else {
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
  }

  loop = ctx.loop((dt) => {
    if (finished || paused) return;
    const game = active();
    if (serving()) {
      // 发球倒计时期间挡板仍可移动，球保持静止，倒计时结束随机角度发球。
      const moveStep = (keyDirs[turn] * KEY_SPEED * Math.min(dt, 50)) / 1000;
      targets[turn] = clamp(targets[turn] + moveStep, 0, logic.WIDTH);
      const moved = logic.setPaddle(game, targets[turn]);
      game.paddle = moved.paddle;
      ensureRender();
      sync();
      updateHud();
      return;
    }
    if (!launched) launch();
    // 键盘按住 → 速度推进目标；指针目标限速追随。
    if (keyDirs[turn]) {
      targets[turn] = clamp(targets[turn] + (keyDirs[turn] * KEY_SPEED * Math.min(dt, 50)) / 1000, 0, logic.WIDTH);
    }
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

  function onKeyUp(event) {
    if (event.code === 'KeyA' || event.code === 'KeyD') keyDirs[0] = 0;
    if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') keyDirs[1] = 0;
  }

  ctx.listen(document, 'keyup', onKeyUp);

  function reset() {
    finished = false;
    paused = false;
    turn = 0;
    eliminated = [false, false];
    targets = [logic.WIDTH / 2, logic.WIDTH / 2];
    keyDirs = [0, 0];
    level = 1;
    games = ctx.mode === 'duo' ? [logic.createGame(1), logic.createGame(1)] : [logic.createGame(1)];
    renderedKey = '';
    ctx.hud.hideOverlay();
    beginServe();
    ensureRender();
    updateHud();
  }

  return {
    supportsHeldDir: true,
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
      paused = true;
      loop.pause();
    },
    resume() {
      paused = false;
      if (!finished) loop.play();
    },
    destroy() { loop.stop(); },
    handleInput(type, payload) {
      if (finished || paused) return;
      const player = ctx.mode === 'duo' ? clamp((payload.player || 1) - 1, 0, 1) : 0;
      if (type === 'pointer') {
        if (payload.phase === 'down' || payload.phase === 'move') {
          const desired = clamp((payload.x / 100) * logic.WIDTH, 0, logic.WIDTH);
          // 限速：每帧最多追随 POINTER_SPEED，避免瞬移。
          const diff = desired - targets[player];
          const maxStep = (POINTER_SPEED * 16) / 1000;
          targets[player] = clamp(targets[player] + clamp(diff, -maxStep, maxStep), 0, logic.WIDTH);
          keyDirs[player] = 0;
        }
        return;
      }
      if (type === 'tiltmove') {
        const desired = clamp(logic.WIDTH / 2 + (payload.gamma || 0) * 8, 0, logic.WIDTH);
        targets[0] = clamp(desired, targets[0] - 24, targets[0] + 24);
        return;
      }
      if (type === 'keydown') {
        if (payload.dir === 'left') keyDirs[player] = -1;
        else if (payload.dir === 'right') keyDirs[player] = 1;
        return;
      }
      if (type === 'keyup') {
        if (payload.dir === 'left' && keyDirs[player] < 0) keyDirs[player] = 0;
        else if (payload.dir === 'right' && keyDirs[player] > 0) keyDirs[player] = 0;
        return;
      }
      if (type === 'key') {
        if (payload.dir === 'left') keyDirs[player] = -1;
        else if (payload.dir === 'right') keyDirs[player] = 1;
        else if (payload.action) keyDirs[player] = 0;
      }
    },
  };
}
