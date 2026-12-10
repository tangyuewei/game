const cellKey = (r, c) => `${r},${c}`;

export function createMines(rows, cols, mines, first, rng = Math.random) {
  const grid = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => ({ r, c, mine: false, adj: 0, revealed: false, flagged: false })),
  );
  const banned = new Set();
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) banned.add(cellKey(first.r + dr, first.c + dc));
  }
  const candidates = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (!banned.has(cellKey(r, c))) candidates.push([r, c]);
    }
  }
  for (let i = candidates.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1)) % (i + 1);
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const total = Math.min(mines, candidates.length);
  for (let i = 0; i < total; i += 1) {
    const [r, c] = candidates[i];
    grid[r][c].mine = true;
  }
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      let adj = 0;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (!dr && !dc) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && grid[nr][nc].mine) adj += 1;
        }
      }
      grid[r][c].adj = adj;
    }
  }
  return grid;
}

function cloneGrid(grid) {
  return grid.map((row) => row.map((cell) => ({ ...cell })));
}

export function reveal(grid, r, c) {
  const next = cloneGrid(grid);
  if (r < 0 || c < 0 || r >= next.length || c >= next[0].length) {
    return { grid: next, opened: [], boom: false, won: false };
  }
  const start = next[r][c];
  if (start.revealed || start.flagged) return { grid: next, opened: [], boom: false, won: false };
  if (start.mine) {
    start.revealed = true;
    return { grid: next, opened: [{ r, c }], boom: true, won: false };
  }
  const opened = [];
  const queue = [[r, c]];
  const seen = new Set();
  while (queue.length) {
    const [cr, cc] = queue.shift();
    const k = cellKey(cr, cc);
    if (seen.has(k)) continue;
    seen.add(k);
    const cell = next[cr][cc];
    if (cell.revealed || cell.flagged || cell.mine) continue;
    cell.revealed = true;
    opened.push({ r: cr, c: cc, adj: cell.adj });
    if (cell.adj === 0) {
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const nr = cr + dr;
          const nc = cc + dc;
          if (nr >= 0 && nr < next.length && nc >= 0 && nc < next[0].length) queue.push([nr, nc]);
        }
      }
    }
  }
  const won = next.every((row) => row.every((cell) => cell.mine || cell.revealed));
  return { grid: next, opened, boom: false, won };
}

export function toggleFlag(grid, r, c) {
  const next = cloneGrid(grid);
  const cell = next[r] && next[r][c];
  if (!cell || cell.revealed) return { grid: next, delta: 0 };
  cell.flagged = !cell.flagged;
  return { grid: next, delta: cell.flagged ? 1 : -1 };
}

export function countFlags(grid) {
  return grid.reduce((sum, row) => sum + row.filter((cell) => cell.flagged).length, 0);
}

// Open every hidden neighbour of a revealed numbered cell once enough flags surround it.
export function chord(grid, r, c) {
  const base = cloneGrid(grid);
  const cell = base[r] && base[r][c];
  if (!cell || !cell.revealed || cell.mine || !cell.adj) {
    return { grid: base, opened: [], boom: false, won: false };
  }
  const neighbours = [];
  let flagged = 0;
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (!dr && !dc) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= base.length || nc < 0 || nc >= base[0].length) continue;
      const other = base[nr][nc];
      if (other.flagged) flagged += 1;
      else if (!other.revealed) neighbours.push([nr, nc]);
    }
  }
  if (!neighbours.length || flagged < cell.adj) {
    return { grid: base, opened: [], boom: false, won: false };
  }
  let next = base;
  const opened = [];
  let boom = false;
  for (const [nr, nc] of neighbours) {
    const result = reveal(next, nr, nc);
    next = result.grid;
    opened.push(...result.opened);
    if (result.boom) { boom = true; break; }
  }
  const won = !boom && next.every((row) => row.every((item) => item.mine || item.revealed));
  return { grid: next, opened, boom, won };
}
