// 坦克对决 — 纯逻辑层（无 DOM / 无 window / 无 localStorage）
// 所有函数直接修改传入的 state，并返回本次发生的事件，方便视图层播放特效。

import { levelFactor } from './progression.js';

export const COLS = 20;
export const ROWS = 14;
export const MAX_HP = 3;
export const BULLET_SPEED = 0.18; // 格 / 毫秒
export const FIRE_COOLDOWN = 420; // 毫秒
export const MAX_BULLETS = 32;

export const DIRS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const cellKey = (x, y) => `${x},${y}`;

function wallSetOf(state) {
  if (state._wallSet instanceof Set) return state._wallSet;
  const set = new Set(state.walls.map((w) => cellKey(w.x, w.y)));
  state._wallSet = set;
  return set;
}

export function inBounds(x, y) {
  return x >= 0 && x < COLS && y >= 0 && y < ROWS;
}

export function isWall(state, x, y) {
  return wallSetOf(state).has(cellKey(x, y));
}

/** 单元格是否不可进入（越界 / 墙 / 其他存活坦克）。ignorePlayer 用于忽略自己。 */
export function isBlocked(state, x, y, ignorePlayer = -1) {
  if (!inBounds(x, y)) return true;
  if (isWall(state, x, y)) return true;
  return state.tanks.some((t, i) => i !== ignorePlayer && t.alive && t.x === x && t.y === y);
}

/**
 * 生成左右/上下镜像对称的墙体。
 * 中央十字形屏障（双层）带四个缺口，另加四重对称的随机掩体。
 * level 越高，额外掩体越多（仍保持对称与出生通道畅通）。
 */
export function createWalls(rng = Math.random, level = 1) {
  const used = new Set();
  const walls = [];
  const add = (x, y) => {
    if (!inBounds(x, y)) return;
    const k = cellKey(x, y);
    if (used.has(k)) return;
    used.add(k);
    walls.push({ x, y });
  };

  // 中央纵向屏障 x=9,10；缺口在上下两端（y=1,2,11,12）
  const verticalGaps = new Set([1, 2, 11, 12]);
  for (let y = 0; y < ROWS; y += 1) {
    if (verticalGaps.has(y)) continue;
    add(9, y);
    add(10, y);
  }

  // 中央横向屏障 y=6,7；缺口在左右两侧（x=3,4,15,16）
  const horizontalGaps = new Set([3, 4, 15, 16]);
  for (let x = 0; x < COLS; x += 1) {
    if (horizontalGaps.has(x)) continue;
    add(x, 6);
    add(x, 7);
  }

  // 四重对称掩体：避开出生列与中央十字区，保证双方路径对称且畅通
  const candidates = [];
  for (let y = 2; y <= 5; y += 1) {
    for (let x = 2; x <= 8; x += 1) {
      if (x === 3 || x === 4) continue; // 留出出生通道
      candidates.push({ x, y });
    }
  }
  const mirrorY = ROWS - 1;
  const mirrorX = COLS - 1;
  const extra = Math.min(3, Math.floor((Math.max(1, level) - 1) / 4));
  const target = 5 + extra;
  let placed = 0;
  let attempts = 0;
  while (placed < target && attempts < 240 && candidates.length) {
    attempts += 1;
    const pick = candidates[Math.floor(rng() * candidates.length) % candidates.length];
    const variants = [
      [pick.x, pick.y],
      [mirrorX - pick.x, pick.y],
      [pick.x, mirrorY - pick.y],
      [mirrorX - pick.x, mirrorY - pick.y],
    ];
    if (variants.some(([x, y]) => used.has(cellKey(x, y)))) continue;
    variants.forEach(([x, y]) => add(x, y));
    placed += 1;
  }

  return walls;
}

/** 敌方坦克随关卡提升的血量上限（每 4 关 +1，封顶 MAX_HP+4）。 */
export function enemyHpForLevel(level = 1) {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  return Math.min(MAX_HP + 4, MAX_HP + Math.floor((n - 1) / 4));
}

export function createGame(mode = 'solo', rng = Math.random, level = 1) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  const walls = createWalls(rng, lv);
  const enemyHp = enemyHpForLevel(lv);
  return {
    mode,
    level: lv,
    maxHp: [MAX_HP, enemyHp],
    tanks: [
      { x: 3, y: 6, dir: 'right', alive: true, cooldown: 0, hp: MAX_HP },
      { x: 16, y: 6, dir: 'left', alive: true, cooldown: 0, hp: enemyHp },
    ],
    bullets: [],
    walls,
    _wallSet: new Set(walls.map((w) => cellKey(w.x, w.y))),
    over: false,
    winner: 0,
    hits: [0, 0],
  };
}

/** 仅改变朝向，不移动。用于鼠标瞄准的即时反馈。 */
export function face(state, player, dir) {
  const tank = state.tanks[player];
  if (!tank || !tank.alive || state.over || !DIRS[dir]) return false;
  if (tank.dir === dir) return false;
  tank.dir = dir;
  return true;
}

/** 转向并尝试向该方向移动一格。返回本次移动结果。 */
export function move(state, player, dir) {
  const tank = state.tanks[player];
  if (!tank || !tank.alive || state.over || !DIRS[dir]) {
    return { moved: false, dir: tank ? tank.dir : dir, blocked: true };
  }
  tank.dir = dir; // 先转向，即使被挡住也更新朝向
  const d = DIRS[dir];
  const nx = tank.x + d.x;
  const ny = tank.y + d.y;
  if (isBlocked(state, nx, ny, player)) {
    return { moved: false, dir, blocked: true, x: tank.x, y: tank.y };
  }
  tank.x = nx;
  tank.y = ny;
  return { moved: true, dir, blocked: false, x: nx, y: ny };
}

/** 按当前朝向发射子弹；冷却中或游戏结束时不开火。 */
export function shoot(state, player) {
  const tank = state.tanks[player];
  if (!tank || !tank.alive || state.over) return { fired: false, reason: 'dead' };
  if (tank.cooldown > 0) return { fired: false, reason: 'cooldown' };
  if (state.bullets.length >= MAX_BULLETS) return { fired: false, reason: 'full' };
  const d = DIRS[tank.dir] || DIRS.right;
  const bullet = { x: tank.x, y: tank.y, dir: tank.dir, player };
  state.bullets.push(bullet);
  tank.cooldown = FIRE_COOLDOWN;
  return { fired: true, bullet };
}

/** 两名玩家之间是否同行/同列且无墙阻挡（供 AI 判断开火时机）。 */
export function hasLineOfSight(state, player, target) {
  const from = state.tanks[player];
  const to = state.tanks[target];
  if (!from || !to || !from.alive || !to.alive) return false;
  if (from.x !== to.x && from.y !== to.y) return false;
  const dx = Math.sign(to.x - from.x);
  const dy = Math.sign(to.y - from.y);
  let x = from.x + dx;
  let y = from.y + dy;
  let guard = Math.max(COLS, ROWS) + 2;
  while ((x !== to.x || y !== to.y) && guard > 0) {
    if (isWall(state, x, y)) return false;
    x += dx;
    y += dy;
    guard -= 1;
  }
  return x === to.x && y === to.y;
}

/** 当前所有飞行中子弹即将经过的格子集合（AI 规避用）。 */
export function dangerCells(state, horizon = 10) {
  const set = new Set();
  for (const bullet of state.bullets) {
    const d = DIRS[bullet.dir] || DIRS.right;
    let x = bullet.x;
    let y = bullet.y;
    for (let i = 0; i < horizon; i += 1) {
      x += d.x;
      y += d.y;
      const cx = Math.round(x);
      const cy = Math.round(y);
      if (!inBounds(cx, cy) || isWall(state, cx, cy)) break;
      set.add(cellKey(cx, cy));
    }
  }
  return set;
}

/** BFS 求朝目标前进的第一步方向；优先绕开危险格，无路时退化为忽略危险。 */
function bfsNextDir(state, player, targetPlayer, danger) {
  const from = state.tanks[player];
  const target = state.tanks[targetPlayer];
  if (!from || !target) return null;
  const order = ['up', 'right', 'down', 'left'];
  const run = (avoidDanger) => {
    const queue = [{ x: from.x, y: from.y, first: null }];
    const seen = new Set([cellKey(from.x, from.y)]);
    for (let head = 0; head < queue.length; head += 1) {
      const cur = queue[head];
      for (const dir of order) {
        const nx = cur.x + DIRS[dir].x;
        const ny = cur.y + DIRS[dir].y;
        if (nx === target.x && ny === target.y) return cur.first || dir;
        const k = cellKey(nx, ny);
        if (seen.has(k)) continue;
        if (avoidDanger && danger.has(k)) continue;
        if (isBlocked(state, nx, ny, player)) continue;
        seen.add(k);
        queue.push({ x: nx, y: ny, first: cur.first || dir });
      }
    }
    return null;
  };
  return run(true) || run(false);
}

/** 难度档位 + 关卡对 AI 参数的综合影响。 */
export function aiConfig(difficulty = 'normal', level = 1) {
  const presets = {
    easy: { reaction: 520, accuracy: 0.42, dodge: 0.1 },
    normal: { reaction: 360, accuracy: 0.66, dodge: 0.34 },
    hard: { reaction: 250, accuracy: 0.84, dodge: 0.58 },
    expert: { reaction: 170, accuracy: 0.95, dodge: 0.8 },
  };
  const base = presets[difficulty] || presets.normal;
  const f = levelFactor(level);
  return {
    reaction: Math.round(base.reaction * (1 - 0.5 * f)),
    accuracy: Math.min(0.99, base.accuracy + 0.3 * f),
    dodge: Math.min(0.97, base.dodge + 0.35 * f),
  };
}

/**
 * AI 决策（纯函数，依赖传入 rng 保证可测试）：
 * 1. 身处火线 → 按概率闪避到安全格；
 * 2. 与敌同行/列 → 转向并伺机开火，冷却时按概率横向走位；
 * 3. 否则 BFS 绕障逼近，并尽量避开危险格。
 * 返回 { dir, shoot, reason }，dir 为 null 表示原地待命。
 */
export function aiPlan(state, player = 1, opts = {}) {
  const me = state.tanks[player];
  const foe = state.tanks[1 - player];
  if (!me || !foe || !me.alive || !foe.alive || state.over) return null;
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const difficulty = opts.difficulty || 'normal';
  const level = opts.level || state.level || 1;
  const cfg = aiConfig(difficulty, level);
  const danger = dangerCells(state);

  if (danger.has(cellKey(me.x, me.y)) && rng() < cfg.dodge) {
    const options = ['up', 'down', 'left', 'right'].filter((d) => {
      const nx = me.x + DIRS[d].x;
      const ny = me.y + DIRS[d].y;
      return !isBlocked(state, nx, ny, player) && !danger.has(cellKey(nx, ny));
    });
    if (options.length) {
      return { dir: options[Math.floor(rng() * options.length) % options.length], shoot: false, reason: 'dodge' };
    }
  }

  if (hasLineOfSight(state, player, 1 - player)) {
    const dir = me.y === foe.y
      ? (foe.x > me.x ? 'right' : 'left')
      : (foe.y > me.y ? 'down' : 'up');
    const shoot = me.cooldown <= 0 && rng() < cfg.accuracy;
    if (!shoot && rng() < cfg.dodge) {
      const perp = dir === 'left' || dir === 'right'
        ? (rng() < 0.5 ? 'up' : 'down')
        : (rng() < 0.5 ? 'left' : 'right');
      if (!isBlocked(state, me.x + DIRS[perp].x, me.y + DIRS[perp].y, player)) {
        return { dir: perp, shoot: false, reason: 'strafe' };
      }
    }
    return { dir, shoot, reason: 'engage' };
  }

  const dir = bfsNextDir(state, player, 1 - player, danger);
  if (dir) return { dir, shoot: false, reason: 'approach' };
  return {
    dir: null,
    shoot: me.cooldown <= 0 && rng() < cfg.accuracy * 0.5,
    reason: 'hold',
  };
}

/**
 * 推进一帧：冷却递减、子弹按 BULLET_SPEED 前进、逐格检测碰撞与命中。
 * 返回 { hit, exploded, events, over, winner }。
 * hit 为本帧被击中的玩家序号（0/1）或 null；exploded 表示有人被击毁。
 */
export function step(state, dt = 16) {
  const events = [];
  let hit = null;
  let exploded = false;
  if (state.over) return { hit, exploded, events, over: true, winner: state.winner };

  state.tanks.forEach((t) => {
    if (t.cooldown > 0) t.cooldown = Math.max(0, t.cooldown - dt);
  });

  const survivors = [];
  for (const bullet of state.bullets) {
    if (state.over) {
      survivors.push(bullet);
      continue;
    }
    const d = DIRS[bullet.dir] || DIRS.right;
    let remaining = BULLET_SPEED * dt;
    let dead = false;

    // 细分子步，避免高速子弹穿过墙体或坦克
    const MAX_SUB = 0.25;
    while (remaining > 0 && !dead) {
      const advance = Math.min(remaining, MAX_SUB);
      bullet.x += d.x * advance;
      bullet.y += d.y * advance;
      remaining -= advance;

      const cx = Math.floor(bullet.x + 0.5);
      const cy = Math.floor(bullet.y + 0.5);
      if (!inBounds(cx, cy) || isWall(state, cx, cy)) {
        events.push({ type: 'wall', x: cx, y: cy, player: bullet.player });
        dead = true;
        break;
      }
      for (let p = 0; p < state.tanks.length; p += 1) {
        const target = state.tanks[p];
        if (!target.alive || p === bullet.player) continue; // 子弹不会伤到发射者
        if (target.x !== cx || target.y !== cy) continue;
        target.hp -= 1;
        state.hits[bullet.player] += 1;
        hit = p;
        events.push({ type: 'hit', player: p, by: bullet.player, hp: Math.max(0, target.hp), x: cx, y: cy });
        if (target.hp <= 0) {
          target.alive = false;
          exploded = true;
          state.over = true;
          state.winner = bullet.player;
          events.push({ type: 'explode', player: p, by: bullet.player, x: cx, y: cy });
          events.push({ type: 'win', winner: bullet.player });
        }
        dead = true;
        break;
      }
    }
    if (!dead) survivors.push(bullet);
  }
  state.bullets = survivors;

  return { hit, exploded, events, over: state.over, winner: state.winner };
}
