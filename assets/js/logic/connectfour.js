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

// 简单 AI：先赢、再堵、否则按靠近中心的启发式选择（rng 提供可重复性）。
export function chooseMove(board, player, rng = Math.random) {
  const valid = validColumns(board);
  if (!valid.length) return -1;
  const opponent = player === 1 ? 2 : 1;
  const random = typeof rng === 'function' ? rng : Math.random;

  function winningColumn(who) {
    for (const col of valid) {
      const row = landingRow(board, col);
      if (row < 0) continue;
      const copy = board.map((r) => r.slice());
      copy[row][col] = who;
      if (checkWin(copy) === who) return col;
    }
    return -1;
  }

  const win = winningColumn(player);
  if (win >= 0) return win;
  const block = winningColumn(opponent);
  if (block >= 0) return block;

  const center = (COLS - 1) / 2;
  let best = -1;
  let bestScore = -Infinity;
  for (const col of valid) {
    const score = center - Math.abs(col - center) + random() * 0.9;
    if (score > bestScore) {
      bestScore = score;
      best = col;
    }
  }
  return best;
}
