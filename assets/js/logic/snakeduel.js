// 贪吃蛇对战 — 纯逻辑（无 DOM / 无 window / 无 localStorage）
// 网格 24 x 16，坐标 0 起始，原点在左上角。

export const COLS = 24;
export const ROWS = 16;

const DIRS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const ALL_DIRS = [DIRS.up, DIRS.down, DIRS.left, DIRS.right];
const keyOf = (p) => `${p.x},${p.y}`;
const sameCell = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y;
const opposite = (a, b) => !!a && !!b && a.x === -b.x && a.y === -b.y;
const inBounds = (p) => p.x >= 0 && p.y >= 0 && p.x < COLS && p.y < ROWS;

// 在蛇身之外随机取一格作为食物（纯函数，不修改入参）
export function spawnFood(snakes, rng = Math.random) {
  const occupied = new Set();
  for (const snake of snakes) {
    if (!snake) continue;
    for (const seg of snake.body) occupied.add(keyOf(seg));
  }
  const free = [];
  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < COLS; x += 1) {
      if (!occupied.has(`${x},${y}`)) free.push({ x, y });
    }
  }
  if (!free.length) return null;
  const pick = Math.floor(rng() * free.length) % free.length;
  return free[pick];
}

// 创建初始对局。两条蛇左右分置、错开行，绝不重叠，也不会开局即相向对撞。
export function createGame(mode = 'solo') {
  const snakes = [
    {
      body: [{ x: 6, y: 5 }, { x: 5, y: 5 }, { x: 4, y: 5 }],
      dir: { x: 1, y: 0 }, grow: 0, alive: true, score: 0,
    },
    {
      body: [{ x: 17, y: 10 }, { x: 18, y: 10 }, { x: 19, y: 10 }],
      dir: { x: -1, y: 0 }, grow: 0, alive: true, score: 0,
    },
  ];
  const game = {
    mode,
    snakes,
    food: [],
    over: false,
    winner: 0,
    tick: 0,
  };
  while (game.food.length < 3 && fillFood(game, Math.random)) { /* 补满 3 颗 */ }
  return game;
}

// 把已有食物也视为占用，避免确定性 rng 反复抽到同一格导致死循环
function fillFood(game, rng) {
  const blockers = game.snakes.concat(game.food.map((f) => ({ body: [f] })));
  const spot = spawnFood(blockers, rng);
  if (!spot) return false;
  game.food.push(spot);
  return true;
}

// 各难度对应的「安全意识」：越高越重视死胡同与对头风险。
const AI_SKILL = { easy: 0.2, normal: 0.6, hard: 0.85, expert: 1 };

// 从给定头部出发做洪水填充，估算走这一步后还能到达多少空格。
function reachableCells(game, index, snake, next, occupied) {
  const blocked = new Set(occupied);
  blocked.add(keyOf(next));
  const seen = new Set([keyOf(next)]);
  const queue = [next];
  let count = 0;
  while (queue.length) {
    const cell = queue.shift();
    for (const dir of ALL_DIRS) {
      const p = { x: cell.x + dir.x, y: cell.y + dir.y };
      const key = keyOf(p);
      if (!inBounds(p) || blocked.has(key) || seen.has(key)) continue;
      // 对方可能移动到其头周围一格，计入风险但不当作绝对墙体
      seen.add(key);
      count += 1;
      queue.push(p);
    }
  }
  return count;
}

// 安全 AI：避开墙/蛇身，洪水填充防死胡同，躲避对手头部，并按难度分级。
export function aiDir(game, player, rng = Math.random, difficulty = 'normal') {
  const index = Math.max(0, Math.min(1, player | 0));
  const snake = game.snakes[index];
  if (!snake || !snake.alive) return snake ? snake.dir : DIRS.up;
  const skill = AI_SKILL[difficulty] != null ? AI_SKILL[difficulty] : AI_SKILL.normal;
  const random = typeof rng === 'function' ? rng : Math.random;

  const head = snake.body[0];
  const occupied = new Set();
  const heads = [];
  game.snakes.forEach((other, oi) => {
    if (!other) return;
    if (oi !== index) heads.push(other.body[0]);
    other.body.forEach((seg, si) => {
      // 自己不动尾格（不生长时尾巴会腾空），可安全进入
      if (oi === index && si === other.body.length - 1 && snake.grow === 0) return;
      occupied.add(keyOf(seg));
    });
  });

  let target = null;
  let bestDist = Infinity;
  for (const f of game.food) {
    const d = Math.abs(f.x - head.x) + Math.abs(f.y - head.y);
    if (d < bestDist) { bestDist = d; target = f; }
  }

  let best = null;
  let bestScore = -Infinity;
  for (const dir of ALL_DIRS) {
    if (opposite(dir, snake.dir)) continue;
    const next = { x: head.x + dir.x, y: head.y + dir.y };
    if (!inBounds(next) || occupied.has(keyOf(next))) continue;
    // 对手蛇头当前所在格绝不主动冲撞：对头相撞会双杀。
    if (heads.some((h) => h && sameCell(h, next))) continue;
    let score = random() * (0.01 + (1 - skill) * 0.4); // 低难度更随机
    if (target) {
      const dist = Math.abs(target.x - next.x) + Math.abs(target.y - next.y);
      score += (100 - dist) * (0.5 + skill * 0.5);
    }
    // 死胡同保护：可达空间小于自身长度时重罚
    const room = reachableCells(game, index, snake, next, occupied);
    if (room < snake.body.length) score -= 400 * skill;
    else score += Math.min(room, 80) * 0.2 * skill;
    // 对手头部可能进入的格子，避免主动送头
    if (heads.some((h) => h && Math.abs(h.x - next.x) + Math.abs(h.y - next.y) <= 1)) {
      score -= 60 * skill;
    }
    if (score > bestScore) { bestScore = score; best = dir; }
  }
  return best || snake.dir;
}

// 推进一个网格 tick；原地修改 game，并返回本 tick 事件。
export function step(game, dirs = [], rng = Math.random) {
  const deaths = [];
  const ate = [];

  // 1) 计算方向（拒绝立刻掉头）与新蛇头
  const newDirs = game.snakes.map((snake, i) => {
    if (!snake.alive) return { ...snake.dir };
    let dir = dirs[i];
    if (!dir || typeof dir.x !== 'number' || typeof dir.y !== 'number') dir = snake.dir;
    if (opposite(dir, snake.dir)) dir = snake.dir;
    return { x: dir.x, y: dir.y };
  });
  const newHeads = game.snakes.map((snake, i) => ({
    x: snake.body[0].x + newDirs[i].x,
    y: snake.body[0].y + newDirs[i].y,
  }));

  // 2) 吃到食物：先标记，再由新蛇身决定新食物位置
  const eatenFlags = [false, false];
  game.snakes.forEach((snake, i) => {
    if (!snake.alive) return;
    const idx = game.food.findIndex((f) => sameCell(f, newHeads[i]));
    if (idx >= 0) {
      game.food.splice(idx, 1);
      snake.grow += 1;
      snake.score += 10;
      eatenFlags[i] = true;
      ate.push(i);
    }
  });

  // 3) 计算新蛇身（生长则保留尾巴，否则去掉尾巴）
  const newBodies = game.snakes.map((snake, i) => {
    const body = snake.body;
    const keep = snake.grow > 0 ? body.length : Math.max(1, body.length - 1);
    const next = [newHeads[i], ...body.slice(0, keep)];
    if (snake.grow > 0) snake.grow -= 1;
    return next;
  });

  // 4) 判定死亡：撞墙 / 自撞 / 撞到对方（含对头相撞，双方同归于尽）
  const headToHead = game.snakes[0].alive && game.snakes[1].alive
    && sameCell(newHeads[0], newHeads[1]);

  game.snakes.forEach((snake, i) => {
    if (!snake.alive) return;
    const head = newHeads[i];
    let dead = false;
    if (!inBounds(head)) dead = true;
    else if (newBodies[i].slice(1).some((seg) => sameCell(seg, head))) dead = true; // 自撞
    else if (newBodies[1 - i].some((seg) => sameCell(seg, head))) dead = true; // 撞到对方（含对方新头）
    if (headToHead) dead = true;
    if (dead) deaths.push(i);
  });

  // 5) 落盘
  game.snakes.forEach((snake, i) => {
    snake.dir = newDirs[i];
    snake.body = newBodies[i];
    if (deaths.includes(i)) snake.alive = false;
  });
  game.tick += 1;

  // 6) 补足食物数量（约 3 个）
  while (game.food.length < 3 && fillFood(game, rng)) { /* 补满 3 颗 */ }

  // 7) 对局结束：任一方死亡即结束；仅一方存活则该方获胜，同归于尽为平局(0)
  let winner = 0;
  if (deaths.length) {
    const survivors = game.snakes.map((s, i) => (s.alive ? i : -1)).filter((i) => i >= 0);
    winner = survivors.length === 1 ? survivors[0] + 1 : 0;
  }
  game.winner = winner;
  game.over = deaths.length > 0;

  return { deaths, ate, over: game.over, winner };
}
