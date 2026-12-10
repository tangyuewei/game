// 西洋跳棋 / Checkers 纯逻辑：无 DOM / window / localStorage。
// 8x8 棋盘，只有深色格可用；'1' 红方（下方，先行），'2' 白方（上方），'K' 后缀表示王。
export const SIZE = 8;

// 红方向上行（第 0 行升王），白方向下行（第 7 行升王）。
const KING_ROW = { 1: 0, 2: SIZE - 1 };
const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

function opponent(player) {
  return player === 1 ? 2 : 1;
}

function inBounds(r, c) {
  return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

function isDark(r, c) {
  return (r + c) % 2 === 1;
}

function pieceOwner(piece) {
  if (piece === '1' || piece === '1K') return 1;
  if (piece === '2' || piece === '2K') return 2;
  return 0;
}

function isKing(piece) {
  return piece === '1K' || piece === '2K';
}

function kingOf(player) {
  return player === 1 ? '1K' : '2K';
}

// 初始局面：白方占上三行的深色格，红方占下三行的深色格。
export function createGame() {
  const board = Array.from({ length: SIZE }, () => new Array(SIZE).fill(null));
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (!isDark(r, c)) continue;
      if (r <= 2) board[r][c] = '2';
      else if (r >= SIZE - 3) board[r][c] = '1';
    }
  }
  return { board, current: 1, over: false, winner: 0, mustJump: null };
}

// 从 (r,c) 出发的所有连跳序列。captures 记录已吃掉的格子（不会再被吃/落脚）。
// 美式跳棋：兵可向前或向后吃，但只在整步结束后才升王，故序列中棋子身份不变。
function jumpSequences(board, r, c, piece, captured) {
  const results = [];
  for (const [dr, dc] of DIRS) {
    const mr = r + dr;
    const mc = c + dc;
    const lr = r + 2 * dr;
    const lc = c + 2 * dc;
    if (!inBounds(lr, lc)) continue;
    const mid = board[mr][mc];
    if (!mid || pieceOwner(mid) === pieceOwner(piece)) continue;
    if (board[lr][lc] !== null) continue;
    if (captured.some((p) => p.r === lr && p.c === lc)) continue;

    const next = board.map((row) => row.slice());
    next[r][c] = null;
    next[mr][mc] = null;
    next[lr][lc] = piece;
    const nextCaptured = captured.concat([{ r: mr, c: mc }]);
    const sequence = { to: { r: lr, c: lc }, captures: nextCaptured };
    // 兵在连跳途中抵达底线即升王并结束该步（美式规则），不再继续跳。
    if (!isKing(piece) && lr === KING_ROW[pieceOwner(piece)]) {
      results.push(sequence);
      continue;
    }
    const deeper = jumpSequences(next, lr, lc, piece, nextCaptured);
    if (deeper.length) results.push(...deeper);
    else results.push(sequence);
  }
  return results;
}

// 合法走法：只要存在吃子走法，就屏蔽所有非吃子走法（强制吃子）。
// 每项 {from:{r,c}, to:{r,c}, captures:[{r,c}], king:boolean}；
// king 为 true 表示这一步将促成升王（兵抵达对方底线）。
export function legalMoves(board, player) {
  const captures = [];
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const piece = board[r][c];
      if (!piece || pieceOwner(piece) !== player) continue;
      const work = board.map((row) => row.slice());
      const sequences = jumpSequences(work, r, c, piece, []);
      for (const seq of sequences) {
        captures.push({
          from: { r, c },
          to: seq.to,
          captures: seq.captures,
          king: !isKing(piece) && seq.to.r === KING_ROW[player],
        });
      }
    }
  }
  if (captures.length) return captures;

  const steps = [];
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const piece = board[r][c];
      if (!piece || pieceOwner(piece) !== player) continue;
      const dirs = isKing(piece) ? [-1, 1] : [player === 1 ? -1 : 1];
      for (const dr of dirs) {
        for (const dc of [-1, 1]) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc) || board[nr][nc] !== null) continue;
          steps.push({
            from: { r, c },
            to: { r: nr, c: nc },
            captures: [],
            king: !isKing(piece) && nr === KING_ROW[player],
          });
        }
      }
    }
  }
  return steps;
}

function sameMove(a, b) {
  if (!a || !b) return false;
  if (a.from.r !== b.from.r || a.from.c !== b.from.c) return false;
  if (a.to.r !== b.to.r || a.to.c !== b.to.c) return false;
  if (!a.captures || !b.captures || a.captures.length !== b.captures.length) return false;
  for (let i = 0; i < a.captures.length; i += 1) {
    if (a.captures[i].r !== b.captures[i].r || a.captures[i].c !== b.captures[i].c) return false;
  }
  return true;
}

// 在纯棋盘上执行一步，返回新棋盘（供 applyMove 与 AI 评估复用）。
function boardAfterMove(board, move, player) {
  const next = board.map((row) => row.slice());
  const piece = next[move.from.r][move.from.c];
  next[move.from.r][move.from.c] = null;
  for (const cap of move.captures) next[cap.r][cap.c] = null;
  const placed = move.king && !isKing(piece) ? kingOf(player) : piece;
  next[move.to.r][move.to.c] = placed;
  return next;
}

// 执行一步。返回 {game, valid, over, winner}。
export function applyMove(game, move) {
  if (game.over) return { game, valid: false, over: true, winner: game.winner };
  const player = game.current;
  const match = legalMoves(game.board, player).find((m) => sameMove(m, move));
  if (!match) return { game, valid: false, over: false, winner: 0 };

  const board = boardAfterMove(game.board, match, player);
  const nextPlayer = opponent(player);
  const replies = legalMoves(board, nextPlayer);
  const over = replies.length === 0;
  const next = {
    board,
    current: nextPlayer,
    over,
    winner: over ? player : 0,
    mustJump: replies.length ? replies.some((m) => m.captures.length > 0) : false,
  };
  return { game: next, valid: true, over, winner: next.winner };
}

// 简单贪心 AI：优先吃子最多、其次升王，避开会被对手跳吃的落点，rng 做轻微平局打破。
// 给定 rng 时结果确定。
export function chooseMove(board, player, rng = Math.random) {
  const moves = legalMoves(board, player);
  if (!moves.length) return null;
  const other = opponent(player);
  let best = null;
  let bestScore = -Infinity;
  for (const move of moves) {
    const after = boardAfterMove(board, move, player);
    const replies = legalMoves(after, other);
    const replyCaptures = replies.filter((m) => m.captures.length > 0);
    const jumped = replyCaptures.filter((m) => m.captures.some(
      (cap) => cap.r === move.to.r && cap.c === move.to.c,
    )).length;
    let score = move.captures.length * 100;
    if (move.king) score += 45;
    score -= jumped * 35;
    score -= replyCaptures.length * 4;
    score += rng() * 5;
    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }
  return best;
}
