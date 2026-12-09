export const SIZE = 4;

export function emptyGrid() {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
}

function lineIndices(dir, k) {
  const list = [];
  for (let i = 0; i < SIZE; i += 1) {
    if (dir === 'left') list.push([k, i]);
    else if (dir === 'right') list.push([k, SIZE - 1 - i]);
    else if (dir === 'up') list.push([i, k]);
    else list.push([SIZE - 1 - i, k]);
  }
  return list;
}

export function addTile(grid, rng = Math.random) {
  const free = [];
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (!grid[r][c]) free.push({ r, c });
    }
  }
  if (!free.length) return { grid, spawn: null };
  const cell = free[Math.floor(rng() * free.length) % free.length];
  const value = rng() < 0.9 ? 2 : 4;
  const next = grid.map((row) => row.slice());
  next[cell.r][cell.c] = value;
  return { grid: next, spawn: { ...cell, value } };
}

export function createGame(rng = Math.random) {
  let grid = emptyGrid();
  let result = addTile(grid, rng);
  grid = result.grid;
  const first = result.spawn;
  result = addTile(grid, rng);
  return { grid: result.grid, spawns: [first, result.spawn].filter(Boolean) };
}

export function move(grid, dir) {
  if (!['left', 'right', 'up', 'down'].includes(dir)) {
    return { grid: grid.map((row) => row.slice()), score: 0, merges: [], moved: false, won: false };
  }
  const next = grid.map((row) => row.slice());
  const merges = [];
  let score = 0;
  for (let k = 0; k < SIZE; k += 1) {
    const indices = lineIndices(dir, k);
    const values = indices.map(([r, c]) => grid[r][c]).filter((v) => v !== 0);
    const out = [];
    const flags = [];
    for (let i = 0; i < values.length; i += 1) {
      if (i + 1 < values.length && values[i] === values[i + 1]) {
        const merged = values[i] * 2;
        out.push(merged);
        flags.push(true);
        score += merged;
        i += 1;
      } else {
        out.push(values[i]);
        flags.push(false);
      }
    }
    while (out.length < SIZE) {
      out.push(0);
      flags.push(false);
    }
    indices.forEach(([r, c], i) => {
      next[r][c] = out[i];
      if (flags[i]) merges.push({ r, c, value: out[i] });
    });
  }
  const moved = next.some((row, r) => row.some((v, c) => v !== grid[r][c]));
  const won = next.some((row) => row.includes(2048));
  return { grid: next, score, merges, moved, won };
}

export function canMove(grid) {
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (!grid[r][c]) return true;
      if (c + 1 < SIZE && grid[r][c] === grid[r][c + 1]) return true;
      if (r + 1 < SIZE && grid[r][c] === grid[r + 1][c]) return true;
    }
  }
  return false;
}
