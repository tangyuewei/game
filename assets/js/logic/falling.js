export const COLS = 10;
export const ROWS = 20;
export const LINE_SCORE = [0, 100, 300, 500, 800];
export const LOCK_DELAY = 500;
export const HARD_DROP_PER_CELL = 2;

export const SHAPES = {
  I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
  O: [[1, 1], [1, 1]],
  T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
  S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
  Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
  J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
  L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
};

export const COLORS = {
  I: '#22d3ee', O: '#fbbf24', T: '#a78bfa',
  S: '#34d399', Z: '#f87171', J: '#60a5fa', L: '#fb923c',
};

export function createBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}

export function createBag(rng = Math.random) {
  const bag = Object.keys(SHAPES);
  for (let i = bag.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1)) % (i + 1);
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

export function rotateMatrix(matrix, times = 1) {
  let result = matrix.map((row) => row.slice());
  for (let t = 0; t < ((times % 4) + 4) % 4; t += 1) {
    result = result[0].map((_, c) => result.map((row) => row[c]).reverse());
  }
  return result;
}

export function createPiece(type) {
  return { type, matrix: SHAPES[type].map((row) => row.slice()), x: 3, y: 0 };
}

export function collides(board, piece, dx = 0, dy = 0, matrix = piece.matrix) {
  for (let r = 0; r < matrix.length; r += 1) {
    for (let c = 0; c < matrix[r].length; c += 1) {
      if (!matrix[r][c]) continue;
      const x = piece.x + c + dx;
      const y = piece.y + r + dy;
      if (x < 0 || x >= COLS || y >= ROWS) return true;
      if (y >= 0 && board[y][x]) return true;
    }
  }
  return false;
}

// Simple wall kick: try small horizontal/vertical offsets in a fixed order.
export function tryRotate(board, piece, matrix) {
  const offsets = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [-1, -1], [1, -1]];
  for (const [dx, dy] of offsets) {
    if (!collides(board, piece, dx, dy, matrix)) {
      return { ...piece, matrix, x: piece.x + dx, y: piece.y + dy };
    }
  }
  return null;
}

export function dropDistance(board, piece) {
  let drop = 0;
  while (!collides(board, piece, 0, drop + 1)) drop += 1;
  return drop;
}

export function merge(board, piece) {
  const next = board.map((row) => row.slice());
  for (let r = 0; r < piece.matrix.length; r += 1) {
    for (let c = 0; c < piece.matrix[r].length; c += 1) {
      if (!piece.matrix[r][c]) continue;
      const x = piece.x + c;
      const y = piece.y + r;
      if (y >= 0 && y < ROWS && x >= 0 && x < COLS) next[y][x] = COLORS[piece.type];
    }
  }
  return next;
}

export function clearLines(board) {
  const kept = board.filter((row) => row.some((cell) => !cell));
  const cleared = ROWS - kept.length;
  const next = Array.from({ length: cleared }, () => Array(COLS).fill(null)).concat(kept);
  return { board: next, cleared, rows: cleared };
}

export function addGarbage(board, count, rng = Math.random) {
  let next = board;
  for (let i = 0; i < count; i += 1) {
    const hole = Math.floor(rng() * COLS) % COLS;
    const row = Array.from({ length: COLS }, (_, c) => (c === hole ? null : '#64748b'));
    next = [row, ...next.slice(0, ROWS - 1)];
  }
  return next;
}

export function levelSpeed(level) {
  return Math.max(90, 720 - (level - 1) * 65);
}
