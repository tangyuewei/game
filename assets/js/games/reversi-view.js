import * as logic from '../logic/reversi.js';

const SIZE = logic.SIZE;
const DIRS = {
  up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1],
};

export function createReversiView(ctx) {
  let game = logic.createGame();
  let cells = [];
  let cursors = [{ r: 3, c: 3 }, { r: 4, c: 4 }];
  let aiTimer = null;
  let aiPending = false;
  let paused = false;
  let over = false;
  let finished = false;
  let passMessage = '';

  function clearAiTimer() {
    if (aiTimer !== null) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
  }

  function firstLegal(player) {
    const moves = logic.legalMoves(game.board, player);
    return moves.length ? { r: moves[0].r, c: moves[0].c } : { r: 3, c: 3 };
  }

  function build() {
    ctx.board.innerHTML = '';
    cells = [];
    for (let r = 0; r < SIZE; r += 1) {
      cells[r] = [];
      for (let c = 0; c < SIZE; c += 1) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'reversi-cell';
        cell.dataset.r = String(r);
        cell.dataset.c = String(c);
        cell.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列`);
        ctx.board.appendChild(cell);
        cells[r][c] = cell;
      }
    }
  }

  function isHumanTurn() {
    return ctx.mode === 'duo' || game.current === 1;
  }

  function render() {
    const hints = new Set();
    if (!over && isHumanTurn()) {
      for (const move of logic.legalMoves(game.board, game.current)) {
        hints.add(`${move.r},${move.c}`);
      }
    }
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        const node = cells[r][c];
        if (!node) continue;
        const value = game.board[r][c];
        let cls = 'reversi-cell';
        if (value === 1) cls += ' reversi-cell--black';
        else if (value === 2) cls += ' reversi-cell--white';
        if (hints.has(`${r},${c}`)) cls += ' reversi-cell--hint';
        if (cursors[0].r === r && cursors[0].c === c) cls += ' reversi-cell--cursor1';
        if (ctx.mode === 'duo' && cursors[1].r === r && cursors[1].c === c) cls += ' reversi-cell--cursor2';
        node.className = cls;
        node.tabIndex = -1;
      }
    }
  }

  function updateHud() {
    const count = logic.countDiscs(game.board);
    ctx.hud.setScore(`${count[1]} : ${count[2]}`);
    if (over) {
      ctx.hud.setExtra('对局结束');
    } else if (passMessage) {
      ctx.hud.setExtra(passMessage);
    } else if (ctx.mode === 'duo') {
      ctx.hud.setExtra(`轮到玩家 ${game.current}（${game.current === 1 ? '黑' : '白'}）`);
    } else {
      ctx.hud.setExtra(game.current === 1 ? '你的回合（黑）' : '电脑思考中（白）');
    }
  }

  function finish() {
    if (finished) return;
    finished = true;
    const count = logic.countDiscs(game.board);
    const w = game.winner;
    const title = w === 0
      ? '平局'
      : ctx.mode === 'duo'
        ? `玩家 ${w} 获胜`
        : (w === 1 ? '你赢了！' : '电脑获胜');
    const desc = `黑 ${count[1]} : ${count[2]} 白`;
    if (ctx.mode === 'solo') ctx.hud.saveBest(count[1]);
    ctx.fx.burst(50, 50, '#34d399', 24);
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
    updateHud();
  }

  function applyMoveResult(result, move, player) {
    const before = game.board;
    game = result.game;
    over = result.over;
    passMessage = '';
    if (move) {
      const x = ((move.c + 0.5) / SIZE) * 100;
      const y = ((move.r + 0.5) / SIZE) * 100;
      ctx.fx.float(x, y, `+${move.flips.length}`, player === 1 ? '#0b1220' : '#f8fafc');
    }
    render();
    // 为被翻转（颜色改变）的格子重放翻转动画。
    if (move && before) {
      for (const [r, c] of move.flips) {
        if (before[r][c] !== game.board[r][c]) {
          const node = cells[r] && cells[r][c];
          if (node) {
            node.classList.remove('is-flipping');
            void node.offsetWidth;
            node.classList.add('is-flipping');
          }
        }
      }
    }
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
        handleTurn();
        return;
      }
      const result = logic.play(game, move.r, move.c);
      applyMoveResult(result, move, 2);
    }, 300);
  }

  // 统一处理「轮到谁」：AI 延时落子；无棋可下的一方自动跳过并显示提示。
  function handleTurn() {
    if (over) {
      finish();
      return;
    }
    if (ctx.mode === 'solo' && game.current === 2) {
      if (!logic.legalMoves(game.board, 2).length) {
        passMessage = '白方无棋可下 · 自动跳过';
        const result = logic.play(game, -1, -1);
        game = result.game;
        over = result.over;
        render();
        updateHud();
        handleTurn();
        return;
      }
      scheduleAi();
      return;
    }
    if (!logic.legalMoves(game.board, game.current).length) {
      passMessage = `玩家 ${game.current} 无棋可下 · 自动跳过`;
      const result = logic.play(game, -1, -1);
      game = result.game;
      over = result.over;
      render();
      updateHud();
      handleTurn();
      return;
    }
    updateHud();
  }

  function tryMove(r, c, player) {
    if (over || paused || game.current !== player) return;
    const move = logic.legalMoves(game.board, player).find((m) => m.r === r && m.c === c);
    if (!move) {
      handleTurn();
      return;
    }
    const result = logic.play(game, r, c);
    applyMoveResult(result, move, player);
  }

  function reset() {
    clearAiTimer();
    aiPending = false;
    paused = false;
    over = false;
    finished = false;
    passMessage = '';
    game = logic.createGame();
    cursors = [firstLegal(1), firstLegal(2)];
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
