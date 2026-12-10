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

// 难度分档：easy 偏随机；normal 先赢再堵 + 中心/角/边；hard 不可战胜的极小极大。
export const DIFFICULTIES = ['easy', 'normal', 'hard'];

function pick(rng, pool) {
  if (!pool.length) return null;
  const rand = typeof rng === 'function' ? rng : Math.random;
  return pool[Math.min(pool.length - 1, Math.max(0, Math.floor(rand() * pool.length)))];
}

// 极小极大：返回 { score, moves }，score 为 player 视角的胜负分（+1 胜 / -1 负 / 0 平）。
function minimax(board, player, current, depth = 0) {
  const win = getWinner(board);
  if (win) return { score: win.winner === player ? 10 - depth : depth - 10, moves: [] };
  const moves = availableMoves(board);
  if (!moves.length) return { score: 0, moves: [] };
  let best = null;
  for (const i of moves) {
    const next = board.slice();
    next[i] = current;
    const result = minimax(next, player, current === 'X' ? 'O' : 'X', depth + 1);
    if (!best || result.score > best.score) best = { score: result.score, moves: [i, ...result.moves] };
  }
  return best;
}

// 默认 normal 保持旧签名兼容：先赢再堵，其余按中心 > 角 > 边优先。
export function chooseMove(board, player, rng = Math.random, difficulty = 'normal') {
  const moves = availableMoves(board);
  if (!moves.length) return null;
  const opponent = player === 'X' ? 'O' : 'X';
  const rand = typeof rng === 'function' ? rng : Math.random;
  const tier = DIFFICULTIES.includes(difficulty) ? difficulty : 'normal';

  // 任意档位都先抓住立即获胜、封堵对手立即获胜（test 与手感依赖此行为）。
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

  if (tier === 'easy') {
    // 偏随机：多数时候随手，偶尔按中心 > 角 > 边下。
    if (rand() < 0.7) return pick(rand, moves);
  }

  if (tier === 'hard') {
    const best = minimax(board, player, player);
    const top = [];
    let bestScore = -Infinity;
    for (const i of moves) {
      const next = board.slice();
      next[i] = player;
      const score = minimax(next, player, opponent, 1).score;
      if (score > bestScore) {
        bestScore = score;
        top.length = 0;
        top.push(i);
      } else if (score === bestScore) {
        top.push(i);
      }
    }
    if (best && best.moves.length) return best.moves[0];
    return pick(rand, top.length ? top : moves);
  }

  // normal / medium：中心 > 角 > 边，同级随机。
  const rank = (i) => (i === 4 ? 3 : i % 2 === 0 ? 2 : 1);
  const best = Math.max(...moves.map(rank));
  const pool = moves.filter((i) => rank(i) === best);
  return pick(rand, pool);
}
