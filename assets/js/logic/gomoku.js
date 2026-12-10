// 五子棋纯逻辑：无 DOM、无 window、无 localStorage，便于单测。
export const SIZE = 13;

const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const CENTER = (SIZE - 1) / 6;
const MID = (SIZE - 1) / 2;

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

// Immutable 落子；返回 {game, valid, winner}。
export function place(game, r, c, player = game.current) {
  if (game.over || !inBounds(r, c) || game.board[r][c] !== null) {
    return { game, valid: false, winner: game.winner };
  }
  const board = game.board.map((row) => row.slice());
  board[r][c] = player;
  const winner = checkWin(board, r, c);
  const next = {
    board,
    current: winner ? player : (player === 1 ? 2 : 1),
    winner,
    over: Boolean(winner),
    last: { r, c, player },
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

// 在空点落 player 后，四个方向里连续同色数 == n 的方向数量。
function threatCount(board, r, c, player, n) {
  let threats = 0;
  for (const [dr, dc] of DIRS) {
    if (lineCount(board, r, c, dr, dc, player) === n) threats += 1;
  }
  return threats;
}

// 判断落子是否促成双三 / 双四（威胁空间中的必胜形）。
function isDoubleThreat(board, r, c, player) {
  const threes = threatCount(board, r, c, player, 3);
  const fours = threatCount(board, r, c, player, 4);
  return threes >= 2 || fours >= 2;
}

// 是否形成活四（一端或两端可延伸的四连）。
function isOpenFour(board, r, c, player) {
  for (const [dr, dc] of DIRS) {
    if (lineCount(board, r, c, dr, dc, player) !== 4) continue;
    // 至少一端为空且不在 4 连内部（lineCount 已统计两侧）。
    const nr = r + dr;
    const nc = c + dc;
    const pr = r - dr;
    const pc = c - dc;
    const openEnd = (inBounds(nr, nc) && board[nr][nc] === null)
      || (inBounds(pr, pc) && board[pr][pc] === null);
    if (openEnd) return true;
  }
  return false;
}

function candidates(board) {
  const moves = [];
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (board[r][c] !== null) continue;
      let near = false;
      for (let dr = -1; dr <= 1 && !near; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc) && board[nr][nc] !== null) { near = true; break; }
        }
      }
      if (!near) {
        // 空盘/早期：只取天元周围 3 格范围，避免候选爆炸。
        if (Math.abs(r - MID) > 3 || Math.abs(c - MID) > 3) continue;
      }
      moves.push({ r, c });
    }
  }
  return moves;
}

// 威胁空间搜索 AI：胜 → 活四 → 双威胁 → 堵对手 → 己方双三/活三 → 棋型评分。
// difficulty: 'easy' | 'normal' | 'hard' | 'expert'（或数值 0..1）。
// 保留签名 chooseMove(board, player, rng, difficulty)，旧调用仍可用。
export function chooseMove(board, player, rng = Math.random, difficulty = 'normal') {
  const opponent = player === 1 ? 2 : 1;
  const tier = typeof difficulty === 'number'
    ? (difficulty < 0.34 ? 'easy' : difficulty < 0.7 ? 'normal' : 'hard')
    : (['easy', 'normal', 'hard', 'expert'].includes(difficulty) ? difficulty : 'normal');
  const moves = candidates(board);
  if (!moves.length) return { r: MID, c: MID };

  // 1) 自己能直接五连就落子（所有档位）。
  for (const { r, c } of moves) {
    if (threatCount(board, r, c, player, 4) > 0) return { r, c };
  }
  // 2) 对手能直接五连就堵住（所有档位）。
  for (const { r, c } of moves) {
    if (threatCount(board, r, c, opponent, 4) > 0) return { r, c };
  }
  // 中低档到此为止：仅做局部启发，容易漏掉活三/双三。
  if (tier === 'easy') {
    return heuristic(board, player, opponent, rng, moves, 3.5);
  }

  // 3) 自己能造活四 / 双威胁（必胜形），高档优先。
  if (tier !== 'normal') {
    for (const { r, c } of moves) {
      if (isOpenFour(board, r, c, player) || isDoubleThreat(board, r, c, player)) return { r, c };
    }
  }
  // 4) 阻断对手的活四 / 双威胁（威胁空间核心）。
  for (const { r, c } of moves) {
    if (isOpenFour(board, r, c, opponent) || isDoubleThreat(board, r, c, opponent)) return { r, c };
  }
  // 5) 其余按局部棋型评分（活三得分更高）。
  const weight = tier === 'hard' ? 1.6 : 1.2;
  return heuristic(board, player, opponent, rng, moves, weight);
}

function heuristic(board, player, opponent, rng, moves, weight) {
  let best = null;
  let bestScore = -Infinity;
  for (const { r, c } of moves) {
    let score = 0;
    for (const [dr, dc] of DIRS) {
      const mine = lineCount(board, r, c, dr, dc, player);
      const theirs = lineCount(board, r, c, dr, dc, opponent);
      score += mine * mine * 2 * weight + theirs * theirs * 1.2 * weight;
    }
    // 轻微偏好中心，空盘时也会落在天元附近。
    const dist = Math.max(Math.abs(r - MID), Math.abs(c - MID));
    score += (SIZE - dist) * 0.12;
    score += rng() * (weight === 1.6 ? 0.15 : 0.35);
    if (score > bestScore) {
      bestScore = score;
      best = { r, c };
    }
  }
  return best;
}
