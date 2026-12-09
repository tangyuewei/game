export const WIDTH = 480;
export const HEIGHT = 360;
export const BRICK_ROWS = 5;
export const BRICK_COLS = 12;
const BALL_R = 6;
const PADDLE_Y = HEIGHT - 22;
const PADDLE_H = 10;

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
  const speed = 1 + (level - 1) * 0.12;
  return {
    ball: { x: WIDTH / 2, y: HEIGHT - 60, vx: 118 * speed, vy: -142 * speed },
    paddle: { x: WIDTH / 2 - 40, w: 80 },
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

export function advance(state, dt, centerX) {
  const current = centerX === undefined ? state.paddle.x + state.paddle.w / 2 : centerX;
  const moved = setPaddle(state, current);
  const ball = { ...moved.ball };
  const seconds = Math.min(dt, 50) / 1000;
  ball.x += ball.vx * seconds;
  ball.y += ball.vy * seconds;

  const events = { hitBrick: null, hitPaddle: false, lostLife: false, cleared: false };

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

  if (ball.vy > 0 && ball.y + BALL_R >= PADDLE_Y && ball.y <= PADDLE_Y + PADDLE_H) {
    const px = moved.paddle.x;
    if (ball.x >= px && ball.x <= px + moved.paddle.w) {
      const offset = (ball.x - (px + moved.paddle.w / 2)) / (moved.paddle.w / 2);
      ball.y = PADDLE_Y - BALL_R;
      ball.vy = -Math.abs(ball.vy);
      ball.vx = offset * 165;
      events.hitPaddle = true;
    }
  }

  const bricks = moved.bricks.map((brick) => ({ ...brick }));
  for (const brick of bricks) {
    if (!brick.alive) continue;
    const rect = brickRect(brick.r, brick.c);
    const overlapX = ball.x + BALL_R > rect.x && ball.x - BALL_R < rect.x + rect.w;
    const overlapY = ball.y + BALL_R > rect.y && ball.y - BALL_R < rect.y + rect.h;
    if (!overlapX || !overlapY) continue;
    const prevX = ball.x - ball.vx * seconds;
    const prevY = ball.y - ball.vy * seconds;
    if (prevY + BALL_R <= rect.y || prevY - BALL_R >= rect.y + rect.h) ball.vy = -ball.vy;
    else ball.vx = -ball.vx;
    brick.alive = false;
    events.hitBrick = brick;
    break;
  }

  if (ball.y - BALL_R > HEIGHT) {
    events.lostLife = true;
    ball.x = WIDTH / 2;
    ball.y = HEIGHT - 60;
    ball.vx = 118 * (1 + (moved.level - 1) * 0.12);
    ball.vy = -142 * (1 + (moved.level - 1) * 0.12);
  }

  const remaining = bricks.filter((brick) => brick.alive).length;
  if (!remaining) events.cleared = true;
  const score = moved.score + (events.hitBrick ? 10 : 0);
  const lives = moved.lives - (events.lostLife ? 1 : 0);
  return { ...moved, ball, bricks, score, lives, events };
}
