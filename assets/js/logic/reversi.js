// 翻转棋（黑白棋 / Reversi）纯逻辑，无 DOM / window / localStorage。
export const SIZE = 8;

const DIRECTIONS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];

function emptyBoard() {
  return Array.from({ length: SIZE }, () => new Array(SIZE).fill(0));
}

export function createGame() {
  const board = emptyBoard();
  board[3][3] = 1;
  board[4][4] = 1;
  board[3][4] = 2;
  board[4][3] = 2;
  return { board, current: 1, over: false, winner: 0 };
}

function opponent(player) {
  return player === 1 ? 2 : 1;
}

function inBounds(r, c) {
  return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

// 返回在 (r,c) 落子会翻转的所有格子；无合法落子时返回空数组。
function flipsFor(board, r, c, player) {
  if (!inBounds(r, c) || board[r][c] !== 0) return [];
  const other = opponent(player);
  const flips = [];
  for (const [dr, dc] of DIRECTIONS) {
    const line = [];
    let rr = r + dr;
    let cc = c + dc;
    while (inBounds(rr, cc) && board[rr][cc] === other) {
      line.push([rr, cc]);
      rr += dr;
      cc += dc;
    }
    if (line.length && inBounds(rr, cc) && board[rr][cc] === player) {
      flips.push(...line);
    }
  }
  return flips;
}

export function legalMoves(board, player) {
  const moves = [];
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const flips = flipsFor(board, r, c, player);
      if (flips.length) moves.push({ r, c, flips });
    }
  }
  return moves;
}

export function countDiscs(board) {
  let n1 = 0;
  let n2 = 0;
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (board[r][c] === 1) n1 += 1;
      else if (board[r][c] === 2) n2 += 1;
    }
  }
  return { 1: n1, 2: n2 };
}

function finish(game) {
  const { 1: n1, 2: n2 } = countDiscs(game.board);
  return {
    ...game,
    over: true,
    winner: n1 === n2 ? 0 : n1 > n2 ? 1 : 2,
  };
}

function endIfNoMoves(game) {
  const p1 = legalMoves(game.board, 1).length;
  const p2 = legalMoves(game.board, 2).length;
  if (!p1 && !p2) return finish(game);
  return game;
}

// 走一步。返回 {game, valid, pass, over, winner}。
// pass 为 true 表示当前方无子可下，已自动跳过（换手或结束）。
export function play(game, r, c) {
  if (game.over) {
    return { game, valid: false, pass: false, over: true, winner: game.winner };
  }
  const player = game.current;
  const flips = flipsFor(game.board, r, c, player);
  if (!flips.length) {
    // 该位置非法：检查当前方是否真的无路可走，是则自动 pass。
    if (legalMoves(game.board, player).length) {
      return { game, valid: false, pass: false, over: false, winner: 0 };
    }
    const other = opponent(player);
    if (!legalMoves(game.board, other).length) {
      const ended = finish(game);
      return { game: ended, valid: false, pass: true, over: true, winner: ended.winner };
    }
    const passed = endIfNoMoves({ ...game, current: other });
    return {
      game: passed,
      valid: false,
      pass: true,
      over: passed.over,
      winner: passed.winner,
    };
  }

  const board = game.board.map((row) => row.slice());
  board[r][c] = player;
  for (const [rr, cc] of flips) board[rr][cc] = player;
  const next = endIfNoMoves({ ...game, board, current: opponent(player) });
  return {
    game: next,
    valid: true,
    pass: false,
    over: next.over,
    winner: next.winner,
  };
}

// 位置权重表：角落极稳，角旁 X/C 位危险，边线次之。
const WEIGHTS = [
  [120, -20, 20,  5,  5, 20, -20, 120],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [ 20,  -5, 15,  3,  3, 15,  -5,  20],
  [  5,  -5,  3,  3,  3,  3,  -5,   5],
  [  5,  -5,  3,  3,  3,  3,  -5,   5],
  [ 20,  -5, 15,  3,  3, 15,  -5,  20],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [120, -20, 20,  5,  5, 20, -20, 120],
];

const CORNERS = [[0, 0], [0, SIZE - 1], [SIZE - 1, 0], [SIZE - 1, SIZE - 1]];

function hasStableCorner(board, player) {
  return CORNERS.some(([r, c]) => board[r][c] === player);
}

// 局面评估：行动力（可走步数差）+ 角稳定 + 加权 discs + 终局子数差。
function evaluate(board, player) {
  const other = opponent(player);
  const mine = legalMoves(board, player).length;
  const theirs = legalMoves(board, other).length;
  const total = mine + theirs;
  let positional = 0;
  let d1 = 0; let d2 = 0;
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (board[r][c] === player) { positional += WEIGHTS[r][c]; d1 += 1; }
      else if (board[r][c] === other) { positional -= WEIGHTS[r][c]; d2 += 1; }
    }
  }
  let score = positional;
  // 行动力：中局权重高，能走的一方掌握主动。
  score += (total ? ((mine - theirs) / total) * 60 : 0);
  // 角稳定：角落一旦占据很难被翻，权重很高。
  if (hasStableCorner(board, player)) score += 80;
  if (hasStableCorner(board, other)) score -= 80;
  // 终局（无空格）按子数差决胜。
  const empty = board.reduce((n, row) => n + row.filter((v) => v === 0).length, 0);
  if (empty === 0) score += (d1 - d2) * 5;
  return score;
}

// 极大极小 + alpha-beta；无子可下时自动 pass（换手但棋盘不变）。
function negamax(board, player, depth, alpha, beta) {
  const moves = legalMoves(board, player);
  if (depth === 0) return evaluate(board, player);
  if (!moves.length) {
    if (!legalMoves(board, opponent(player)).length) {
      // 双方均无棋可下：终局评估。
      return evaluate(board, player);
    }
    return -negamax(board, opponent(player), depth - 1, -beta, -alpha);
  }
  let best = -Infinity;
  for (const move of moves) {
    const next = board.map((row) => row.slice());
    next[move.r][move.c] = player;
    for (const [rr, cc] of move.flips) next[rr][cc] = player;
    const score = -negamax(next, opponent(player), depth - 1, -beta, -alpha);
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

// 极大极小 AI，带难度分级。保留签名 chooseMove(board, player, rng)。
// difficulty 可为 'easy'|'normal'|'hard'|'expert' 或 0..1 数值。
export function chooseMove(board, player, rng = Math.random, difficulty = 'normal') {
  const moves = legalMoves(board, player);
  if (!moves.length) return null;
  const tier = typeof difficulty === 'number'
    ? (difficulty < 0.34 ? 'easy' : difficulty < 0.7 ? 'normal' : 'hard')
    : (['easy', 'normal', 'hard', 'expert'].includes(difficulty) ? difficulty : 'normal');
  const depth = { easy: 1, normal: 2, hard: 3, expert: 4 }[tier];
  const noise = tier === 'easy' ? 40 : tier === 'normal' ? 8 : 0;
  const other = opponent(player);
  let bestScore = -Infinity;
  let picks = [];
  for (const move of moves) {
    const next = board.map((row) => row.slice());
    next[move.r][move.c] = player;
    for (const [rr, cc] of move.flips) next[rr][cc] = player;
    let score;
    if (depth <= 1) score = evaluate(next, player);
    else score = -negamax(next, other, depth - 1, -Infinity, Infinity);
    score += rng() * noise;
    if (score > bestScore) {
      bestScore = score;
      picks = [move];
    } else if (score === bestScore) {
      picks.push(move);
    }
  }
  return picks[Math.floor(rng() * picks.length) % picks.length];
}
