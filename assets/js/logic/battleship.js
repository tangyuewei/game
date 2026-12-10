// 海战棋 / Battleship —— 纯逻辑：10×10 海域，舰长 5/4/3/3/2。
// 坐标 r=0..9 对应 A..J 行，c=0..9 对应 1..10 列；射击记录使用 "r,c" 键。

export const SIZE = 10;
export const FLEET = [5, 4, 3, 3, 2];

export const keyOf = (r, c) => `${r},${c}`;

const DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

// shots 是数组，但额外提供 Set 风格的 has/add（非枚举，不影响数组序列化）。
function createShotSet(values = []) {
  const set = Array.from(values);
  Object.defineProperties(set, {
    has: { value: (key) => set.indexOf(key) !== -1, enumerable: false },
    add: {
      value: (key) => {
        if (!set.includes(key)) set.push(key);
        return set;
      },
      enumerable: false,
    },
  });
  return set;
}

function parseKey(key) {
  const parts = String(key).split(',');
  const r = Number(parts[0]);
  const c = Number(parts[1]);
  if (!Number.isInteger(r) || !Number.isInteger(c)) return null;
  if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return null;
  return { r, c };
}

// 由起点、长度、方向生成舰船占据的格子（越界格子也返回，交给 canPlace 判定）。
export function fleetCells(startR, startC, len, vertical) {
  return Array.from({ length: len }, (_, i) => (
    vertical ? { r: startR + i, c: startC } : { r: startR, c: startC + i }
  ));
}

// 检查一组格子能否放入已有舰队：必须在棋盘内、自身不重复、不与已有舰船重叠。
export function canPlace(fleetSoFar, cells) {
  if (!Array.isArray(cells) || cells.length === 0) return false;
  const seen = new Set();
  for (const cell of cells) {
    if (!cell || !Number.isInteger(cell.r) || !Number.isInteger(cell.c)) return false;
    if (cell.r < 0 || cell.r >= SIZE || cell.c < 0 || cell.c >= SIZE) return false;
    const key = keyOf(cell.r, cell.c);
    if (seen.has(key)) return false;
    seen.add(key);
  }
  for (const ship of fleetSoFar || []) {
    for (const cell of ship.cells || []) {
      if (seen.has(keyOf(cell.r, cell.c))) return false;
    }
  }
  return true;
}

export function allSunk(game) {
  if (!game || !Array.isArray(game.ships) || game.ships.length === 0) return false;
  return game.ships.every((ship) => ship.hits >= ship.len);
}

export function createGame(rng = Math.random) {
  const random = typeof rng === 'function' ? rng : Math.random;
  const randInt = (n) => Math.max(0, Math.min(n - 1, Math.floor(random() * n)));
  const ships = [];

  for (const len of FLEET) {
    let cells = null;
    for (let attempt = 0; attempt < 400 && !cells; attempt += 1) {
      const vertical = randInt(2) === 1;
      const maxR = vertical ? SIZE - len : SIZE - 1;
      const maxC = vertical ? SIZE - 1 : SIZE - len;
      const candidate = fleetCells(randInt(maxR + 1), randInt(maxC + 1), len, vertical);
      if (canPlace(ships, candidate)) cells = candidate;
    }
    // 随机失败时穷举兜底，保证舰队一定能放下。
    if (!cells) {
      search:
      for (const vertical of [false, true]) {
        for (let r = 0; r < SIZE; r += 1) {
          for (let c = 0; c < SIZE; c += 1) {
            const candidate = fleetCells(r, c, len, vertical);
            if (canPlace(ships, candidate)) {
              cells = candidate;
              break search;
            }
          }
        }
      }
    }
    if (cells) ships.push({ cells, hits: 0, len });
  }

  return {
    ships,
    shots: createShotSet(),
    misses: [],
    hits: [],
    over: false,
    sunk: 0,
  };
}

// 开火：纯函数，返回新 game；重复射击 valid=false 且原样返回。
export function fire(game, r, c) {
  const invalid = {
    game,
    valid: false,
    hit: false,
    sunk: false,
    over: game ? !!game.over : false,
    shipLen: 0,
  };
  if (!game || !Number.isInteger(r) || !Number.isInteger(c)) return invalid;
  if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return invalid;

  const key = keyOf(r, c);
  const shots = createShotSet(game.shots || []);
  if (shots.has(key)) return invalid;

  const ships = (game.ships || []).map((ship) => ({
    ...ship,
    cells: ship.cells.map((cell) => ({ r: cell.r, c: cell.c })),
  }));
  const hits = (game.hits || []).slice();
  const misses = (game.misses || []).slice();
  const ship = ships.find((item) => item.cells.some((cell) => cell.r === r && cell.c === c));
  let sunk = game.sunk || 0;
  let isSunk = false;

  shots.add(key);
  if (ship) {
    ship.hits += 1;
    hits.push(key);
    if (ship.hits >= ship.len) {
      sunk += 1;
      isSunk = true;
    }
  } else {
    misses.push(key);
  }

  const next = {
    ...game,
    ships,
    shots,
    hits,
    misses,
    sunk,
    over: allSunk({ ships }),
  };
  return {
    game: next,
    valid: true,
    hit: !!ship,
    sunk: isSunk,
    over: next.over,
    shipLen: ship ? ship.len : 0,
  };
}

// 从可用格子中随机挑一个；available 支持 {r,c} 对象或 "r,c" 字符串。
export function randomTarget(rng, available) {
  const list = Array.isArray(available) ? available : [];
  if (list.length === 0) return null;
  const random = typeof rng === 'function' ? rng : Math.random;
  const index = Math.max(0, Math.min(list.length - 1, Math.floor(random() * list.length)));
  return list[index];
}

// AI：先追击未击沉舰船的相邻格（优先沿命中连线延伸），否则按棋盘奇偶格随机搜索。
export function chooseTarget(game, rng = Math.random) {
  if (!game) return null;
  const shots = createShotSet(game.shots || []);
  const isShot = (r, c) => shots.has(keyOf(r, c));
  const inBounds = (r, c) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;
  const ships = game.ships || [];

  const active = [];
  for (const key of game.hits || []) {
    const cell = parseKey(key);
    if (!cell) continue;
    const ship = ships.find((item) => item.cells.some((c) => c.r === cell.r && c.c === cell.c));
    if (ship && ship.hits < ship.len) active.push(cell);
  }

  let candidates = [];
  if (active.length) {
    const lines = [];
    for (let i = 0; i < active.length; i += 1) {
      for (let j = i + 1; j < active.length; j += 1) {
        const a = active[i];
        const b = active[j];
        if (a.r === b.r) lines.push([0, Math.sign(b.c - a.c)]);
        else if (a.c === b.c) lines.push([Math.sign(b.r - a.r), 0]);
      }
    }
    const seen = new Set();
    const push = (r, c) => {
      const key = keyOf(r, c);
      if (!inBounds(r, c) || isShot(r, c) || seen.has(key)) return;
      seen.add(key);
      candidates.push({ r, c });
    };
    for (const [dr, dc] of lines) {
      for (const cell of active) push(cell.r + dr, cell.c + dc);
    }
    if (candidates.length === 0) {
      for (const cell of active) {
        for (const [dr, dc] of DIRECTIONS) push(cell.r + dr, cell.c + dc);
      }
    }
  }

  if (candidates.length === 0) {
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        if ((r + c) % 2 === 0 && !isShot(r, c)) candidates.push({ r, c });
      }
    }
  }
  if (candidates.length === 0) {
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        if (!isShot(r, c)) candidates.push({ r, c });
      }
    }
  }
  return randomTarget(rng, candidates);
}
