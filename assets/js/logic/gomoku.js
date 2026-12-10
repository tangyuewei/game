// 五子棋纯逻辑：无 DOM、无 window、无 localStorage，便于单测。
export const SIZE = 13;

const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const CENTER = (SIZE - 1) / 2;

function inBounds(r, c) {
  return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

export function createGame() {
  const board = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
  return { board, current: 1, winner: 0, over: false, last: null };
}

// 检查 (r,c) 处是否形成五连（含中心点，四个方向），返回获胜方 1/2，否则 0。
export function checkWin(board, r, c) {
  if (!inBounds(r, c)) return 0;
  const player = board[r][c];
  if (!player) return 0;
  for (const [dr, dc] of DIRS) {
    let count = 1;
    for (let s = 1; s < 5; s += 1) {
      const nr = r + dr * s;
      const nc = c + dc * s;
      if (!inBounds(nr, nc) || board[nr][nc] !== player) break;
      count += 1;
    }
    for (let s = 1; s < 5; s += 1) {
      const nr = r - dr * s;
      const nc = c - dc * s;
      if (!inBounds(nr, nc) || board[nr][nc] !== player) break;
      count += 1;
    }
    if (count >= 5) return player;
  }
  return 0;
}

//  Immutable 落子；返回 {game, valid, winner}。
export function place(game, r, c) {
  if (game.over || !inBounds(r, c) || game.board[r][c] !== null) {
    return { game, valid: false, winner: game.winner };
  }
  const board = game.board.map((row) => row.slice());
  board[r][c] = game.current;
  const winner = checkWin(board, r, c);
  const next = {
    board,
    current: winner ? game.current : (game.current === 1 ? 2 : 1),
    winner,
    over: Boolean(winner),
    last: { r, c, player: game.current },
  };
  return { game: next, valid: true, winner };
}

// 从空格 (r,c) 沿方向 (dr,dc) 统计 player 的连续棋子数（最多 4）。
function lineCount(board, r, c, dr, dc, player) {
  let count = 0;
  for (let s = 1; s < 5; s += 1) {
    const nr = r + dr * s;
    const nc = c + dc * s;
    if (!inBounds(nr, nc) || board[nr][nc] !== player) break;
    count += 1;
  }
  for (let s = 1; s < 5; s += 1) {
    const nr = r - dr * s;
    const nc = c - dc * s;
    if (!inBounds(nr, nc) || board[nr][nc] !== player) break;
    count += 1;
  }
  return count;
}

// 启发式 AI：先赢、再堵、再按局部棋型打分；rng 提供轻微随机，给定 rng 时结果确定。
export function chooseMove(board, player, rng = Math.random) {
  const opponent = player === 1 ? 2 : 1;

  // 1) 自己能直接五连就落子
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (board[r][c] !== null) continue;
      for (const [dr, dc] of DIRS) {
        if (lineCount(board, r, c, dr, dc, player) >= 4) return { r, c };
      }
    }
  }

  // 2) 对手能直接五连就堵住
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (board[r][c] !== null) continue;
      for (const [dr, dc] of DIRS) {
        if (lineCount(board, r, c, dr, dc, opponent) >= 4) return { r, c };
      }
    }
  }

  // 3) 局部棋型打分：统计己方/对方在四条线上的连续棋数。
  let best = null;
  let bestScore = -Infinity;
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (board[r][c] !== null) continue;
      let score = 0;
      for (const [dr, dc] of DIRS) {
        const mine = lineCount(board, r, c, dr, dc, player);
        const theirs = lineCount(board, r, c, dr, dc, opponent);
        score += mine * mine * 2 + theirs * theirs * 1.2;
      }
      // 轻微偏好中心，空盘时也会落在天元附近
      const dist = Math.max(Math.abs(r - CENTER), Math.abs(c - CENTER));
      score += (SIZE - dist) * 0.12;
      score += rng() * 0.35;
      if (score > bestScore) {
        bestScore = score;
        best = { r, c };
      }
    }
  }
  return best;
}
