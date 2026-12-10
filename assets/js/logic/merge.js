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

// Returns grid plus a per-tile movement map so the view can preserve tile identity.
export function move(grid, dir) {
  if (!['left', 'right', 'up', 'down'].includes(dir)) {
    return { grid: grid.map((row) => row.slice()), score: 0, merges: [], transfers: [], moved: false, won: false };
  }
  const next = grid.map((row) => row.slice());
  const merges = [];
  const transfers = [];
  let score = 0;
  for (let k = 0; k < SIZE; k += 1) {
    const indices = lineIndices(dir, k);
    const items = indices
      .map(([r, c]) => ({ r, c, v: grid[r][c] }))
      .filter((item) => item.v !== 0);
    const out = [];
    for (let i = 0; i < items.length; i += 1) {
      if (i + 1 < items.length && items[i].v === items[i + 1].v) {
        const merged = items[i].v * 2;
        out.push({ value: merged, sources: [items[i], items[i + 1]], merged: true });
        score += merged;
        i += 1;
      } else {
        out.push({ value: items[i].v, sources: [items[i]], merged: false });
      }
    }
    while (out.length < SIZE) out.push({ value: 0, sources: [], merged: false });
    indices.forEach(([r, c], i) => {
      const slot = out[i];
      next[r][c] = slot.value;
      slot.sources.forEach((src, order) => {
        transfers.push({ from: { r: src.r, c: src.c }, to: { r, c }, merged: slot.merged, keep: order === 0 });
      });
      if (slot.merged) merges.push({ r, c, value: slot.value });
    });
  }
  const moved = next.some((row, r) => row.some((v, c) => v !== grid[r][c]));
  const won = next.some((row) => row.includes(2048));
  return { grid: next, score, merges, transfers, moved, won };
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
