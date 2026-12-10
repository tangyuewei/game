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

function cornerBonus(r, c) {
  const isCorner = (r === 0 || r === SIZE - 1) && (c === 0 || c === SIZE - 1);
  if (isCorner) return 100;
  // 角落旁的两格（X 位 / C 位）通常是坏棋，略作惩罚。
  const nearCorner = (r === 0 || r === 1 || r === SIZE - 1 || r === SIZE - 2)
    && (c === 0 || c === 1 || c === SIZE - 1 || c === SIZE - 2);
  return nearCorner ? -12 : 0;
}

// 简单 AI：贪心吃子最多，兼顾角落偏好；同分时用 rng 打破平局（确定性给定 rng）。
export function chooseMove(board, player, rng = Math.random) {
  const moves = legalMoves(board, player);
  if (!moves.length) return null;
  let best = -Infinity;
  let picks = [];
  for (const move of moves) {
    const score = move.flips.length + cornerBonus(move.r, move.c);
    if (score > best) {
      best = score;
      picks = [move];
    } else if (score === best) {
      picks.push(move);
    }
  }
  const index = Math.floor(rng() * picks.length) % picks.length;
  return picks[index];
}
