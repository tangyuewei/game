// 纯逻辑：挡板弹球。速度封顶、挡板随关卡变宽、子步长碰撞防止穿透。
export const WIDTH = 480;
export const HEIGHT = 360;
export const BRICK_ROWS = 5;
export const BRICK_COLS = 12;
const BALL_R = 6;
const PADDLE_Y = HEIGHT - 22;
const PADDLE_H = 10;
const MAX_LEVEL = 30;
const MAX_SPEED_FACTOR = 1.9;
const BASE_VX = 118;
const BASE_VY = 142;
const MAX_PADDLE_W = 132;

// 关卡速度系数：平滑递增并在第 30 关封顶，避免高关卡球速穿透砖块。
export function speedFactor(level = 1) {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  const t = Math.min(1, (n - 1) / (MAX_LEVEL - 1));
  return 1 + (MAX_SPEED_FACTOR - 1) * t;
}

// 挡板宽度随关卡增长，补偿球速提升，但不超过上限。
export function paddleWidth(level = 1) {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  return Math.min(MAX_PADDLE_W, 80 + (n - 1) * 2);
}

export function brickRect(r, c) {
  const cellW = WIDTH / BRICK_COLS;
  const cellH = HEIGHT / 13;
  return { x: c * cellW + 3, y: r * cellH + 4, w: cellW - 6, h: cellH - 5 };
}

export function createBricks(level = 1) {
  const colors = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f87171'];
  return Array.from({ length: BRICK_ROWS }, (_, r) =>
    Array.from({ length: BRICK_COLS }, (_, c) => ({
      r, c, alive: true, color: colors[(r + level - 1) % colors.length],
    })),
  ).flat();
}

export function createGame(level = 1) {
  const speed = speedFactor(level);
  const w = paddleWidth(level);
  return {
    ball: { x: WIDTH / 2, y: HEIGHT - 60, vx: BASE_VX * speed, vy: -BASE_VY * speed },
    paddle: { x: (WIDTH - w) / 2, w },
    lives: 3,
    score: 0,
    level,
    bricks: createBricks(level),
  };
}

export function setPaddle(state, centerX) {
  const w = state.paddle.w;
  const x = Math.max(0, Math.min(WIDTH - w, centerX - w / 2));
  return { ...state, paddle: { ...state.paddle, x } };
}

// 用指定方向和速度发球（角度随机化由视图层生成后传入）。
export function serveBall(state, vx, vy) {
  return { ...state, ball: { ...state.ball, vx, vy } };
}

// 子步长物理：每步移动距离不超过半块砖高度，杜绝高速穿透。
function stepPhysics(game, dtMs, centerX) {
  const seconds = Math.max(0, Math.min(dtMs, 50)) / 1000;
  const moved = setPaddle(game, centerX);
  const ball = { ...moved.ball };
  const bricks = moved.bricks.map((brick) => ({ ...brick }));
  const events = { hitBrick: null, hitPaddle: false, lostLife: false, cleared: false };
  const speed = Math.hypot(ball.vx, ball.vy);
  const brickH = HEIGHT / 13;
  const steps = Math.max(1, Math.ceil((speed * seconds) / (brickH * 0.45)));
  const sub = seconds / steps;

  for (let s = 0; s < steps; s += 1) {
    const prevY = ball.y;
    ball.x += ball.vx * sub;
    ball.y += ball.vy * sub;

    if (ball.x - BALL_R <= 0) {
      ball.x = BALL_R;
      ball.vx = Math.abs(ball.vx);
    } else if (ball.x + BALL_R >= WIDTH) {
      ball.x = WIDTH - BALL_R;
      ball.vx = -Math.abs(ball.vx);
    }
    if (ball.y - BALL_R <= 0) {
      ball.y = BALL_R;
      ball.vy = Math.abs(ball.vy);
    }

    if (ball.vy > 0
      && ball.y + BALL_R >= PADDLE_Y
      && ball.y - BALL_R <= PADDLE_Y + PADDLE_H) {
      const px = moved.paddle.x;
      if (ball.x >= px && ball.x <= px + moved.paddle.w) {
        const offset = (ball.x - (px + moved.paddle.w / 2)) / (moved.paddle.w / 2);
        ball.y = PADDLE_Y - BALL_R;
        ball.vy = -Math.abs(ball.vy);
        ball.vx = offset * 165;
        events.hitPaddle = true;
        continue;
      }
    }

    for (const brick of bricks) {
      if (!brick.alive) continue;
      const rect = brickRect(brick.r, brick.c);
      const overlapX = ball.x + BALL_R > rect.x && ball.x - BALL_R < rect.x + rect.w;
      const overlapY = ball.y + BALL_R > rect.y && ball.y - BALL_R < rect.y + rect.h;
      if (!overlapX || !overlapY) continue;
      const cameFromTop = prevY + BALL_R <= rect.y;
      const cameFromBottom = prevY - BALL_R >= rect.y + rect.h;
      if (cameFromTop || cameFromBottom) {
        ball.vy = -ball.vy;
        ball.y = cameFromTop ? rect.y - BALL_R : rect.y + rect.h + BALL_R;
      } else {
        ball.vx = -ball.vx;
      }
      brick.alive = false;
      events.hitBrick = brick;
      break;
    }

    if (ball.y - BALL_R > HEIGHT) break;
  }

  if (ball.y - BALL_R > HEIGHT) {
    events.lostLife = true;
    ball.x = WIDTH / 2;
    ball.y = HEIGHT - 60;
    const speed = speedFactor(moved.level);
    ball.vx = BASE_VX * speed;
    ball.vy = -BASE_VY * speed;
  }

  const remaining = bricks.filter((brick) => brick.alive).length;
  if (!remaining) events.cleared = true;
  const score = moved.score + (events.hitBrick ? 10 : 0);
  const lives = moved.lives - (events.lostLife ? 1 : 0);
  return { ...moved, ball, bricks, score, lives, events };
}

export function advance(state, dt, centerX) {
  if (!state || !state.bricks) return state;
  const target = typeof centerX === 'number' ? centerX
    : state.paddle.x + state.paddle.w / 2;
  return stepPhysics(state, dt, target);
}
