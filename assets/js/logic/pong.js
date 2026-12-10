// 弹球对战 / Pong Duel — 纯逻辑层（无 DOM）。
// 坐标系：x 0..100，y 0..60；paddle 的 y 表示挡板上边缘。

export const W = 100;
export const H = 60;
export const PADDLE_H = 12;
export const PADDLE_W = 2;
export const BALL_R = 1;
export const PADDLE_X1 = 2;
export const PADDLE_X2 = W - 2 - PADDLE_W;
export const WIN_SCORE = 7;

const BASE_SPEED = 0.13; // 单位/毫秒
const SPEED_GROWTH = 1.045; // 每次击中挡板后的加速系数
const MAX_SPEED = 0.24;
const MAX_BOUNCE_ANGLE = 0.92; // 弧度，约 53°
const MAX_DT = 50;
const SUBSTEP = 8; // 子步长，避免高速穿板

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// 把超出上下边界的 y 按墙面反弹折回场内（供 AI 预测使用）。
function reflectY(y) {
  const low = BALL_R;
  const high = H - BALL_R;
  const span = high - low;
  let v = (y - low) % (2 * span);
  if (v < 0) v += 2 * span;
  if (v > span) v = 2 * span - v;
  return v + low;
}

// 失分后重新发球，方向指向失分方（toward: -1 向左，+1 向右）。
function serve(game, toward, rng) {
  game.ball.x = W / 2;
  game.ball.y = H / 2;
  game.ball.vx = BASE_SPEED * toward;
  game.ball.vy = (rng() - 0.5) * 0.05;
  game.rally = 0;
}

export function createGame(rng = Math.random) {
  const game = {
    ball: { x: W / 2, y: H / 2, vx: 0, vy: 0 },
    p1: { y: (H - PADDLE_H) / 2, score: 0 },
    p2: { y: (H - PADDLE_H) / 2, score: 0 },
    running: true,
    rally: 0,
  };
  serve(game, rng() < 0.5 ? -1 : 1, rng);
  return game;
}

// 挡板反弹：根据击中点相对挡板中心的偏移决定出射角，并略微提速。
function bounce(ball, dir, offset) {
  const speed = Math.min(Math.hypot(ball.vx, ball.vy) * SPEED_GROWTH, MAX_SPEED);
  const angle = clamp(offset / (PADDLE_H / 2), -1, 1) * MAX_BOUNCE_ANGLE;
  ball.vx = dir * Math.max(Math.cos(angle) * speed, speed * 0.45);
  ball.vy = Math.sin(angle) * speed;
}

// 原地推进游戏状态，返回本帧事件。targets 为两块挡板的目标上边缘 y。
export function step(game, dtMs, targets = {}, rng = Math.random) {
  const events = { scored: 0, hit: false, wall: false };
  if (!game.running) return events;

  game.p1.y = clamp(targets.p1 === undefined ? game.p1.y : targets.p1, 0, H - PADDLE_H);
  game.p2.y = clamp(targets.p2 === undefined ? game.p2.y : targets.p2, 0, H - PADDLE_H);

  let remaining = clamp(Number(dtMs) || 0, 0, MAX_DT);
  while (remaining > 0 && game.running) {
    const slice = Math.min(remaining, SUBSTEP);
    remaining -= slice;
    const ball = game.ball;
    ball.x += ball.vx * slice;
    ball.y += ball.vy * slice;

    // 上下墙反弹
    if (ball.y - BALL_R <= 0) {
      ball.y = BALL_R;
      ball.vy = Math.abs(ball.vy);
      events.wall = true;
    } else if (ball.y + BALL_R >= H) {
      ball.y = H - BALL_R;
      ball.vy = -Math.abs(ball.vy);
      events.wall = true;
    }

    // 左右挡板反弹
    if (ball.vx < 0 && ball.x - BALL_R <= PADDLE_X1 + PADDLE_W && ball.x + BALL_R >= PADDLE_X1) {
      if (ball.y >= game.p1.y - BALL_R && ball.y <= game.p1.y + PADDLE_H + BALL_R) {
        bounce(ball, 1, ball.y - (game.p1.y + PADDLE_H / 2));
        ball.x = PADDLE_X1 + PADDLE_W + BALL_R;
        events.hit = true;
        game.rally += 1;
      }
    } else if (ball.vx > 0 && ball.x + BALL_R >= PADDLE_X2 && ball.x - BALL_R <= PADDLE_X2 + PADDLE_W) {
      if (ball.y >= game.p2.y - BALL_R && ball.y <= game.p2.y + PADDLE_H + BALL_R) {
        bounce(ball, -1, ball.y - (game.p2.y + PADDLE_H / 2));
        ball.x = PADDLE_X2 - BALL_R;
        events.hit = true;
        game.rally += 1;
      }
    }

    // 越过左右边界即失分，随后向失分方发球
    if (ball.x < -BALL_R) {
      game.p2.score += 1;
      events.scored = 2;
      serve(game, -1, rng);
    } else if (ball.x > W + BALL_R) {
      game.p1.score += 1;
      events.scored = 1;
      serve(game, 1, rng);
    }
  }
  return events;
}

// 单人模式电脑的目标位置：纯函数，仅由当前局面推导（含误差与预判延迟）。
// difficulty 可为 'easy' | 'normal' | 'hard' 或 0..1 的数值。
export function aiTarget(game, difficulty = 'normal') {
  const level = typeof difficulty === 'number'
    ? clamp(difficulty, 0, 1)
    : ({ easy: 0.25, normal: 0.55, hard: 0.85 }[difficulty] ?? 0.55);
  const { ball } = game;
  let aim;

  if (ball.vx > 0) {
    const eta = Math.max(0, (PADDLE_X2 - BALL_R - ball.x) / ball.vx);
    const projected = reflectY(ball.y + ball.vy * eta);
    // 低难度只跟踪球当前位置，高难度更多采用落点预判（即“反应更快”）。
    aim = ball.y + (projected - ball.y) * (0.25 + 0.75 * level);
  } else {
    aim = H / 2 + (ball.y - H / 2) * 0.18 * level;
  }

  // 由局面决定的确定性误差，难度越高越小；无需状态或随机数。
  const error = Math.sin(game.rally * 1.9 + ball.y * 0.43 + ball.x * 0.17) * (1 - level) * 9;
  return clamp(aim + error - PADDLE_H / 2, 0, H - PADDLE_H);
}
