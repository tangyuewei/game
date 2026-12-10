import * as logic from '../logic/checkers.js';

const SIZE = logic.SIZE;
const DIRS = {
  up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1],
};

export function createCheckersView(ctx) {
  let game = logic.createGame();
  let cells = [];
  let cursors = [{ r: 5, c: 0 }, { r: 2, c: 1 }];
  let selected = { 1: null, 2: null };
  let targets = { 1: [], 2: [] };
  let wins = 0;
  let losses = 0;
  let duoWins = [0, 0];
  let aiTimer = null;
  let aiPending = false;
  let paused = false;
  let over = false;

  function clearAiTimer() {
    if (aiTimer !== null) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
  }

  function firstDarkRow(player) {
    return player === 1 ? SIZE - 2 : 1;
  }

  function build() {
    ctx.board.innerHTML = '';
    cells = [];
    for (let r = 0; r < SIZE; r += 1) {
      cells[r] = [];
      for (let c = 0; c < SIZE; c += 1) {
        const cell = document.createElement('div');
        cell.className = 'checkers-cell';
        cell.dataset.r = String(r);
        cell.dataset.c = String(c);
        cell.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列`);
        ctx.board.appendChild(cell);
        cells[r][c] = cell;
      }
    }
  }

  function render() {
    const hint1 = new Set(targets[1].map((m) => `${m.to.r},${m.to.c}`));
    const hint2 = new Set(targets[2].map((m) => `${m.to.r},${m.to.c}`));
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        const node = cells[r][c];
        if (!node) continue;
        const value = game.board[r][c];
        let cls = 'checkers-cell';
        if ((r + c) % 2 === 1) cls += ' checkers-cell--dark';
        else cls += ' checkers-cell--light';
        if (value === '1' || value === '1K') cls += ' checkers-cell--red';
        if (value === '1K' || value === '2K') cls += ' checkers-cell--king';
        if (value === '2' || value === '2K') cls += ' checkers-cell--white';
        if (hint1.has(`${r},${c}`)) cls += ' checkers-cell--hint1';
        if (hint2.has(`${r},${c}`)) cls += ' checkers-cell--hint2';
        const s1 = selected[1];
        if (s1 && s1.r === r && s1.c === c) cls += ' checkers-cell--selected1';
        const s2 = selected[2];
        if (s2 && s2.r === r && s2.c === c) cls += ' checkers-cell--selected2';
        if (cursors[0].r === r && cursors[0].c === c) cls += ' checkers-cell--cursor1';
        if (ctx.mode === 'duo' && cursors[1].r === r && cursors[1].c === c) cls += ' checkers-cell--cursor2';
        node.className = cls;
      }
    }
  }

  function updateHud() {
    if (ctx.mode === 'duo') {
      ctx.hud.setScore(`${duoWins[0]} : ${duoWins[1]}`);
      if (over) ctx.hud.setExtra('对局结束');
      else ctx.hud.setExtra(`轮到玩家 ${game.current}（${game.current === 1 ? '红' : '白'}）${game.mustJump ? ' · 必须吃子' : ''}`);
      return;
    }
    ctx.hud.setScore(`${wins} : ${losses}`);
    if (over) ctx.hud.setExtra('对局结束');
    else if (game.current === 1) ctx.hud.setExtra(`你的回合（红）${game.mustJump ? ' · 必须吃子' : ''}`);
    else ctx.hud.setExtra('电脑思考中（白）…');
  }

  function finish() {
    if (over) return;
    over = true;
    clearAiTimer();
    const w = game.winner;
    if (ctx.mode === 'solo') {
      if (w === 1) {
        wins += 1;
        ctx.hud.saveBest(wins);
      } else if (w === 2) losses += 1;
    } else if (w === 1 || w === 2) duoWins[w - 1] += 1;
    const title = w === 0
      ? '平局'
      : ctx.mode === 'duo'
        ? `玩家 ${w} 获胜`
        : (w === 1 ? '你赢了！' : '电脑获胜');
    const desc = ctx.mode === 'solo'
      ? `本次 session：${wins} 胜 ${losses} 负`
      : `累计 ${duoWins[0]} : ${duoWins[1]}`;
    ctx.fx.burst(50, 50, '#fb7185', 24);
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
    updateHud();
  }

  function refreshTargets(player) {
    const sel = selected[player];
    targets[player] = !over && sel
      ? logic.legalMoves(game.board, player).filter((m) => m.from.r === sel.r && m.from.c === sel.c)
      : [];
  }

  function applyMoveResult(result, move, player) {
    game = result.game;
    over = result.over;
    selected[1] = null;
    selected[2] = null;
    targets[1] = [];
    targets[2] = [];
    cursors[player - 1] = { r: move.to.r, c: move.to.c };
    if (move.captures.length) {
      const x = ((move.to.c + 0.5) / SIZE) * 100;
      const y = ((move.to.r + 0.5) / SIZE) * 100;
      ctx.fx.burst(x, y, player === 1 ? '#fb7185' : '#f8fafc', 12);
      ctx.fx.float(x, y, `吃 ${move.captures.length}`, '#fbbf24');
      ctx.fx.shake();
    }
    render();
    updateHud();
    if (over) {
      finish();
      return;
    }
    handleTurn();
  }

  function scheduleAi() {
    clearAiTimer();
    aiTimer = setTimeout(() => {
      aiTimer = null;
      if (over || paused) {
        aiPending = true;
        return;
      }
      if (game.current !== 2) return;
      const move = logic.chooseMove(game.board, 2);
      if (!move) {
        finish();
        return;
      }
      const result = logic.applyMove(game, move);
      if (!result.valid) return;
      applyMoveResult(result, move, 2);
    }, 300);
  }

  function handleTurn() {
    if (over) {
      finish();
      return;
    }
    if (ctx.mode === 'solo' && game.current === 2) scheduleAi();
    else updateHud();
  }

  function tryMove(r, c, player) {
    if (over || paused || game.current !== player) return;
    const sel = selected[player];
    const move = targets[player].find((m) => m.to.r === r && m.to.c === c);
    if (sel && move) {
      const result = logic.applyMove(game, move);
      if (result.valid) applyMoveResult(result, move, player);
      return;
    }
    const piece = game.board[r][c];
    if ((piece === '1' || piece === '1K') && player === 1
      || (piece === '2' || piece === '2K') && player === 2) {
      selected[player] = { r, c };
      refreshTargets(player);
      cursors[player - 1] = { r, c };
      render();
      return;
    }
    selected[player] = null;
    targets[player] = [];
    render();
  }

  function reset() {
    clearAiTimer();
    aiPending = false;
    paused = false;
    over = false;
    game = logic.createGame();
    selected = { 1: null, 2: null };
    targets = { 1: [], 2: [] };
    cursors = [
      { r: firstDarkRow(1), c: 0 },
      { r: firstDarkRow(2), c: 1 },
    ];
    ctx.hud.hideOverlay();
    build();
    render();
    updateHud();
    handleTurn();
  }

  return {
    start() {
      reset();
      ctx.setPad(false);
    },
    restart() { reset(); },
    pause() {
      paused = true;
      if (aiTimer !== null) {
        clearAiTimer();
        aiPending = true;
      }
    },
    resume() {
      paused = false;
      if (aiPending && !over && ctx.mode === 'solo' && game.current === 2) {
        aiPending = false;
        handleTurn();
      }
    },
    destroy() { clearAiTimer(); },
    handleInput(type, payload) {
      if (over || paused) return;
      if (type === 'pointer') {
        if (payload.phase !== 'down') return;
        const r = Math.max(0, Math.min(SIZE - 1, Math.floor((payload.y / 100) * SIZE)));
        const c = Math.max(0, Math.min(SIZE - 1, Math.floor((payload.x / 100) * SIZE)));
        const player = ctx.mode === 'duo' && payload.player === 2 ? 2 : 1;
        tryMove(r, c, player);
        return;
      }
      if (type === 'key') {
        const player = payload.player === 2 ? 2 : 1;
        const cursor = cursors[player - 1];
        if (payload.dir && DIRS[payload.dir]) {
          const [dr, dc] = DIRS[payload.dir];
          cursor.r = Math.max(0, Math.min(SIZE - 1, cursor.r + dr));
          cursor.c = Math.max(0, Math.min(SIZE - 1, cursor.c + dc));
          render();
        }
        if (payload.action) tryMove(cursor.r, cursor.c, player);
      }
    },
  };
}
