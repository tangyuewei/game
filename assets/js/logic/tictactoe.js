// 井字棋纯逻辑：无 DOM、无副作用，便于单测。
export const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

export function createGame() {
  return {
    board: Array(9).fill(null),
    current: 'X',
    winner: null,
    line: null,
    over: false,
  };
}

export function getWinner(board) {
  if (!board || board.length < 9) return null;
  for (const line of LINES) {
    const [a, b, c] = line;
    const mark = board[a];
    if (mark && mark === board[b] && mark === board[c]) return { winner: mark, line: line.slice() };
  }
  return null;
}

export function availableMoves(board) {
  const result = [];
  if (!board) return result;
  for (let i = 0; i < 9; i += 1) {
    if (!board[i]) result.push(i);
  }
  return result;
}

export function move(game, index) {
  const result = { game, valid: false, winner: null, line: null, draw: false };
  if (!game || game.over || !Number.isInteger(index) || index < 0 || index > 8) return result;
  if (game.board[index]) return result;

  const board = game.board.slice();
  board[index] = game.current;
  const next = {
    board,
    current: game.current === 'X' ? 'O' : 'X',
    winner: null,
    line: null,
    over: false,
  };
  const win = getWinner(board);
  if (win) {
    next.winner = win.winner;
    next.line = win.line;
    next.over = true;
    return { game: next, valid: true, winner: win.winner, line: win.line, draw: false };
  }
  if (availableMoves(board).length === 0) {
    next.over = true;
    return { game: next, valid: true, winner: null, line: null, draw: true };
  }
  return { game: next, valid: true, winner: null, line: null, draw: false };
}

// 先赢再堵，其余按中心 > 角 > 边优先；rng 决定同级随机，便于复现。
export function chooseMove(board, player, rng = Math.random) {
  const moves = availableMoves(board);
  if (!moves.length) return null;
  const opponent = player === 'X' ? 'O' : 'X';

  for (const i of moves) {
    const trial = board.slice();
    trial[i] = player;
    const win = getWinner(trial);
    if (win && win.winner === player) return i;
  }
  for (const i of moves) {
    const trial = board.slice();
    trial[i] = opponent;
    const win = getWinner(trial);
    if (win && win.winner === opponent) return i;
  }

  const rank = (i) => (i === 4 ? 3 : i % 2 === 0 ? 2 : 1);
  const best = Math.max(...moves.map(rank));
  const pool = moves.filter((i) => rank(i) === best);
  return pool[Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)))];
}
