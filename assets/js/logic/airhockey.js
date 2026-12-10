// 空气曲棍球 / Air Hockey — 纯逻辑层（无 DOM、无 window）。
// 坐标系：x 0..100，y 0..60；所有速度单位为「单位/毫秒」。

export const W = 100;
export const H = 60;
export const PUCK_R = 2.5;
export const MALLET_R = 4;
export const GOAL_TOP = 22;
export const GOAL_BOTTOM = 38;
export const WIN_SCORE = 7;

const MALLET_SPEED = 0.55; // 球槌最大移动速度（单位/毫秒）
const FRICTION = 0.998; // 冰球每毫秒保留的速度比例
const SERVE_SPEED = 0.34; // 发球初速
const MAX_PUCK_SPEED = 1.2; // 冰球速度上限
const RESTITUTION = 1.0; // 碰撞恢复系数
const MALLET_PUSH = 0.35; // 球槌速度附加推动比例
export const MAX_DT = 64;
const SUBSTEP = 8; // 子步长，避免高速穿模

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// 把 y 按上下墙反弹折回场内（供 AI 预判使用）。
function reflectY(y) {
  const low = MALLET_R;
  const high = H - MALLET_R;
  const span = high - low;
  let v = (y - low) % (2 * span);
  if (v < 0) v += 2 * span;
  if (v > span) v = 2 * span - v;
  return v + low;
}

export function createGame() {
  return {
    puck: { x: W / 2, y: H / 2, vx: 0, vy: 0 },
    p1: { x: 15, y: H / 2, vx: 0, vy: 0, score: 0 },
    p2: { x: 85, y: H / 2, vx: 0, vy: 0, score: 0 },
    over: false,
    winner: 0,
    lastGoal: 0,
  };
}

// 球槌朝目标移动，受最大速度限制，并记录自身速度供碰撞使用。
function moveMallet(mallet, target, slice) {
  const tx = target && Number.isFinite(target.x) ? target.x : mallet.x;
  const ty = target && Number.isFinite(target.y) ? target.y : mallet.y;
  const dx = tx - mallet.x;
  const dy = ty - mallet.y;
  const dist = Math.hypot(dx, dy);
  let mx = 0;
  let my = 0;
  if (dist > 1e-6) {
    const ratio = Math.min(1, (MALLET_SPEED * slice) / dist);
    mx = dx * ratio;
    my = dy * ratio;
  }
  const nextX = clamp(mallet.x + mx, MALLET_R, W - MALLET_R);
  const nextY = clamp(mallet.y + my, MALLET_R, H - MALLET_R);
  // 先算速度再落盘新位置，使碰撞用的是本帧真实位移。
  mallet.vx = (nextX - mallet.x) / slice;
  mallet.vy = (nextY - mallet.y) / slice;
  mallet.x = nextX;
  mallet.y = nextY;
}

// 冰球与球槌碰撞：沿法线反射相对速度并分离位置，附带球槌推力。
function collidePuckMallet(game, events) {
  const puck = game.puck;
  const mallets = [game.p1, game.p2];
  const minDist = PUCK_R + MALLET_R;
  for (const mallet of mallets) {
    let dx = puck.x - mallet.x;
    let dy = puck.y - mallet.y;
    let dist = Math.hypot(dx, dy);
    if (dist >= minDist) continue;
    if (dist < 1e-6) {
      dx = 1;
      dy = 0;
      dist = 1;
    }
    const nx = dx / dist;
    const ny = dy / dist;

    // 位置分离，避免粘连。
    const overlap = minDist - dist;
    puck.x += nx * overlap;
    puck.y += ny * overlap;
    puck.y = clamp(puck.y, PUCK_R, H - PUCK_R);

    // 相对速度沿法线反射；再叠加一部分球槌速度形成「合力击球」。
    const rvx = puck.vx - mallet.vx;
    const rvy = puck.vy - mallet.vy;
    const vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      const impulse = (1 + RESTITUTION) * vn;
      puck.vx = rvx - impulse * nx + mallet.vx * (1 + MALLET_PUSH);
      puck.vy = rvy - impulse * ny + mallet.vy * (1 + MALLET_PUSH);
    } else {
      puck.vx += mallet.vx * MALLET_PUSH;
      puck.vy += mallet.vy * MALLET_PUSH;
    }

    const speed = Math.hypot(puck.vx, puck.vy);
    if (speed > MAX_PUCK_SPEED) {
      puck.vx = (puck.vx / speed) * MAX_PUCK_SPEED;
      puck.vy = (puck.vy / speed) * MAX_PUCK_SPEED;
    }
    events.hit = true;
  }
}

// 进球后重置到中圈，朝失分方发球；达到 7 分则结束。
function scoreGoal(game, scorer, rng) {
  if (scorer === 1) game.p1.score += 1;
  else game.p2.score += 1;
  game.lastGoal = scorer;

  const toward = scorer === 2 ? -1 : 1; // 失分方：左门则向左发球，右门则向右发球
  game.puck.x = W / 2;
  game.puck.y = H / 2;
  game.puck.vx = toward * SERVE_SPEED;
  game.puck.vy = (rng() - 0.5) * 0.16;

  if (game.p1.score >= WIN_SCORE || game.p2.score >= WIN_SCORE) {
    game.over = true;
    game.winner = game.p1.score > game.p2.score ? 1 : 2;
    game.puck.vx = 0;
    game.puck.vy = 0;
  }
}

// 原地推进游戏状态，返回本帧事件 {goal: 1|2|0, hit: bool, wall: bool}。
// targets 为两块球槌的目标中心 {p1:{x,y}, p2:{x,y}}，缺省时保持原位。
export function step(game, dt, targets = {}, rng = Math.random) {
  const events = { goal: 0, hit: false, wall: false };
  if (game.over) return events;

  const total = clamp(Number(dt) || 0, 0, MAX_DT);
  if (total <= 0) return events;
  const random = typeof rng === 'function' ? rng : Math.random;

  let remaining = total;
  while (remaining > 0) {
    const slice = Math.min(remaining, SUBSTEP);
    remaining -= slice;

    moveMallet(game.p1, targets.p1, slice);
    moveMallet(game.p2, targets.p2, slice);

    const puck = game.puck;
    const decay = Math.pow(FRICTION, slice);
    puck.vx *= decay;
    puck.vy *= decay;
    puck.x += puck.vx * slice;
    puck.y += puck.vy * slice;

    // 上下墙反弹。
    if (puck.y - PUCK_R <= 0) {
      puck.y = PUCK_R;
      puck.vy = Math.abs(puck.vy);
      events.wall = true;
    } else if (puck.y + PUCK_R >= H) {
      puck.y = H - PUCK_R;
      puck.vy = -Math.abs(puck.vy);
      events.wall = true;
    }

    collidePuckMallet(game, events);

    // 球门口（y 22..38）允许穿出边界进球；留出冰球半径余量，避免门柱边缘卡球。
    const inMouth = puck.y >= GOAL_TOP - PUCK_R && puck.y <= GOAL_BOTTOM + PUCK_R;
    if (puck.x <= 0 && inMouth) {
      scoreGoal(game, 2, random);
      events.goal = 2;
      break;
    }
    if (puck.x >= W && inMouth) {
      scoreGoal(game, 1, random);
      events.goal = 1;
      break;
    }
    if (!inMouth) {
      if (puck.x - PUCK_R <= 0) {
        puck.x = PUCK_R;
        puck.vx = Math.abs(puck.vx);
        events.wall = true;
      } else if (puck.x + PUCK_R >= W) {
        puck.x = W - PUCK_R;
        puck.vx = -Math.abs(puck.vx);
        events.wall = true;
      }
    }
  }
  return events;
}

// 单人模式电脑目标：纯函数。跟踪冰球 y（含墙面反弹预判），
// 在本方半场主动迎球，其余时间回防，x 限制在本方一侧附近。
export function aiTarget(game, player = 'p2', difficulty = 'normal') {
  const side = player === 'p1' || player === 1 ? 1 : 2;
  const puck = game.puck;
  // 难度越高，预判越准、回防越积极；低难度有更大反应误差。
  const skill = { easy: 0.35, normal: 0.65, hard: 0.85, expert: 1 }[difficulty] ?? 0.65;
  const homeX = side === 1 ? 22 : 78;
  const minX = side === 1 ? MALLET_R : W / 2 - 2;
  const maxX = side === 1 ? W / 2 + 2 : W - MALLET_R;
  const attacking = side === 1 ? puck.x <= W / 2 + 2 : puck.x >= W / 2 - 2;
  const targetX = clamp(attacking ? puck.x : homeX, minX, maxX);

  const dx = targetX - puck.x;
  const towardBall = Math.sign(dx) === Math.sign(puck.vx);
  const eta = towardBall && Math.abs(puck.vx) > 1e-6
    ? Math.min(Math.abs(dx / puck.vx), 220)
    : 0;
  let aimY = reflectY(puck.y + puck.vy * eta * skill);
  // 进攻时略偏向中路，把球射向对方球门。
  aimY += (H / 2 - aimY) * (attacking ? 0.18 * skill : 0.06 * skill);
  const jitter = (1 - skill) * 8 * Math.sin(game.tick ? game.tick * 0.13 : puck.y * 0.37);
  const targetY = clamp(aimY + jitter, MALLET_R, H - MALLET_R);
  return { x: targetX, y: targetY };
}
