// 四子棋 / Connect Four —— 纯逻辑，不依赖 DOM 或浏览器 API。
// 棋盘 board[r][c]：r=0 为顶行，r=ROWS-1 为底行；c=0..COLS-1。
// 棋子用 1 / 2 表示，空格为 null。

export const COLS = 7;
export const ROWS = 6;

const WIN = 4;
const DIRECTIONS = [
  [0, 1], // 横向
  [1, 0], // 纵向
  [1, 1], // 主对角线
  [1, -1], // 副对角线
];

export function createGame() {
  const board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  return { board, current: 1, winner: 0, over: false, moves: 0 };
}

// 返回棋子落在 col 列时的行号（最靠下的空行）；列满返回 -1。
function landingRow(board, col) {
  if (col < 0 || col >= COLS || !board) return -1;
  for (let r = ROWS - 1; r >= 0; r -= 1) {
    if (board[r] && board[r][col] == null) return r;
  }
  return -1;
}

export function checkWin(board) {
  if (!board) return 0;
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const player = board[r] && board[r][c];
      if (player == null) continue;
      for (const [dr, dc] of DIRECTIONS) {
        let count = 1;
        for (let i = 1; i < WIN; i += 1) {
          const nr = r + dr * i;
          const nc = c + dc * i;
          if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) break;
          if (!board[nr] || board[nr][nc] !== player) break;
          count += 1;
        }
        if (count >= WIN) return player;
      }
    }
  }
  return 0;
}

export function validColumns(board) {
  const cols = [];
  for (let c = 0; c < COLS; c += 1) {
    if (landingRow(board, c) >= 0) cols.push(c);
  }
  return cols;
}

// 落子：返回新的 game 与结果，不修改传入的 game。
export function drop(game, col) {
  const fail = { game, valid: false, winner: 0, draw: false };
  if (!game || game.over || !game.board) return fail;
  const row = landingRow(game.board, col);
  if (row < 0) return fail;

  const board = game.board.map((r) => r.slice());
  const player = game.current;
  board[row][col] = player;

  const winner = checkWin(board);
  const moves = game.moves + 1;
  const draw = winner === 0 && validColumns(board).length === 0;
  const over = winner !== 0 || draw;
  const next = {
    board,
    current: over ? player : player === 1 ? 2 : 1,
    winner,
    over,
    moves,
  };
  return { game: next, valid: true, winner, draw };
}

// 难度分档：easy 偏随机；normal 一层启发；hard / expert 为 4~6 层极小极大。
export const DIFFICULTIES = ['easy', 'normal', 'hard', 'expert'];

function play(board, col, player) {
  const row = landingRow(board, col);
  if (row < 0) return null;
  const next = board.map((r) => r.slice());
  next[row][col] = player;
  return next;
}

// 窗口评估：统计长度为 4 的窗口内我方/对方棋子与空格数。
function windowScore(window, player) {
  const opponent = player === 1 ? 2 : 1;
  const mine = window.filter((v) => v === player).length;
  const theirs = window.filter((v) => v === opponent).length;
  const empty = window.filter((v) => v == null).length;
  if (theirs) return 0;
  if (mine === 4) return 100000;
  if (mine === 3 && empty === 1) return 120;
  if (mine === 2 && empty === 2) return 12;
  if (mine === 1 && empty === 3) return 1;
  return 0;
}

function evaluate(board, player) {
  const opponent = player === 1 ? 2 : 1;
  let score = 0;
  const center = (COLS - 1) / 2;
  for (let c = 0; c < COLS; c += 1) {
    for (let r = 0; r < ROWS; r += 1) {
      const piece = board[r][c];
      if (piece === player) score += center - Math.abs(c - center);
      else if (piece === opponent) score -= center - Math.abs(c - center);
    }
  }
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      for (const [dr, dc] of DIRECTIONS) {
        const window = [];
        for (let i = 0; i < WIN; i += 1) {
          const nr = r + dr * i;
          const nc = c + dc * i;
          window.push(nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS ? -1 : board[nr][nc]);
        }
        if (window.includes(-1)) continue;
        score += windowScore(window, player);
        score -= windowScore(window, opponent);
      }
    }
  }
  return score;
}

// 带 alpha-beta 剪枝的极小极大；depth 为剩余搜索层数。
function negamax(board, player, current, depth, alpha, beta) {
  const winner = checkWin(board);
  if (winner === player) return 100000 + depth;
  if (winner !== 0) return -100000 - depth;
  const moves = validColumns(board);
  if (!moves.length || depth <= 0) return evaluate(board, player);
  const nextPlayer = current === 1 ? 2 : 1;
  const maximizing = current === player;
  let best = maximizing ? -Infinity : Infinity;
  // 中心列优先，提升剪枝效率。
  const center = (COLS - 1) / 2;
  moves.sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
  for (const col of moves) {
    const next = play(board, col, current);
    const score = negamax(next, player, nextPlayer, depth - 1, alpha, beta);
    if (maximizing) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }
    if (beta <= alpha) break;
  }
  return best;
}

function winningColumn(board, who, valid) {
  for (const col of valid) {
    const next = play(board, col, who);
    if (next && checkWin(next) === who) return col;
  }
  return -1;
}

// 兼容旧签名 chooseMove(board, player, rng)；第四参数 difficulty 可传 'easy'|'normal'|'hard'|'expert'。
export function chooseMove(board, player, rng = Math.random, difficulty = 'normal') {
  const valid = validColumns(board);
  if (!valid.length) return -1;
  const opponent = player === 1 ? 2 : 1;
  const random = typeof rng === 'function' ? rng : Math.random;
  const tier = DIFFICULTIES.includes(difficulty) ? difficulty : 'normal';

  // 抓立即获胜与封堵对手：随难度提升概率，避免低难度过强。
  const smartChance = tier === 'easy' ? 0.25 : tier === 'normal' ? 0.7 : 1;
  const win = winningColumn(board, player, valid);
  if (win >= 0 && random() < smartChance) return win;
  const block = winningColumn(board, opponent, valid);
  if (block >= 0 && random() < smartChance) return block;

  if (tier === 'easy') {
    // 简单档以随机落子为主，仅轻微偏好中心，避免每次都被中心列吸引。
    const center = (COLS - 1) / 2;
    const noise = valid.map((col) => (random() - 0.5) * 4);
    let best = valid[0];
    let bestScore = -Infinity;
    valid.forEach((col, i) => {
      const score = noise[i] - Math.abs(col - center) * 0.25;
      if (score > bestScore) {
        bestScore = score;
        best = col;
      }
    });
    return best;
  }

  const depth = tier === 'expert' ? 6 : tier === 'hard' ? 4 : 2;
  const center = (COLS - 1) / 2;
  const ordered = valid.slice().sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
  let best = ordered[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;
  const ties = [];
  for (const col of ordered) {
    const next = play(board, col, player);
    const score = negamax(next, player, opponent, depth - 1, alpha, beta)
      + random() * (tier === 'normal' ? 6 : 0.01); // 低档加入少量噪声
    if (score > bestScore) {
      bestScore = score;
      best = col;
      ties.length = 0;
      ties.push(col);
    } else if (score === bestScore) {
      ties.push(col);
    }
    alpha = Math.max(alpha, bestScore);
  }
  return best;
}
