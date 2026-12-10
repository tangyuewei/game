// 坦克对决 — 纯逻辑层（无 DOM / 无 window / 无 localStorage）
// 所有函数直接修改传入的 state，并返回本次发生的事件，方便视图层播放特效。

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
 * 传入固定 rng 可得到确定性的关卡。
 */
export function createWalls(rng = Math.random) {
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
  let placed = 0;
  let attempts = 0;
  while (placed < 5 && attempts < 120 && candidates.length) {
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

export function createGame(mode = 'solo', rng = Math.random) {
  const walls = createWalls(rng);
  return {
    mode,
    tanks: [
      { x: 3, y: 6, dir: 'right', alive: true, cooldown: 0, hp: MAX_HP },
      { x: 16, y: 6, dir: 'left', alive: true, cooldown: 0, hp: MAX_HP },
    ],
    bullets: [],
    walls,
    _wallSet: new Set(walls.map((w) => cellKey(w.x, w.y))),
    over: false,
    winner: 0,
    hits: [0, 0],
  };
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
