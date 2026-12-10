import * as logic from '../logic/connectfour.js';

const AMBER = '#fbbf24';
const RED = '#f87171';
const AI_DELAY = 280;

export function createConnectFourView(ctx) {
  let game = null;
  let cells = [];
  let cursor = [3, 3];
  let hoverCol = -1;
  let wins = 0;
  let losses = 0;
  let duoWins = [0, 0];
  let draws = 0;
  let over = false;
  let paused = false;
  let aiTimer = null; // { handle, run } —— run 为待执行的 AI 落子
  let destroyed = false;
  let lastWinningCells = [];

  function build() {
    ctx.board.innerHTML = '';
    ctx.board.setAttribute('aria-label', '四子棋棋盘');
    cells = [];
    for (let r = 0; r < logic.ROWS; r += 1) {
      const row = [];
      for (let c = 0; c < logic.COLS; c += 1) {
        const cell = document.createElement('div');
        cell.className = 'cf-cell';
        cell.style.setProperty('--r', r);
        cell.style.setProperty('--c', c);
        cell.innerHTML = '<span class="cf-cell__hole"></span><span class="cf-cell__disc"></span>';
        ctx.board.appendChild(cell);
        row.push(cell);
      }
      cells.push(row);
    }
  }

  function sync(dropInfo = null) {
    for (let r = 0; r < logic.ROWS; r += 1) {
      for (let c = 0; c < logic.COLS; c += 1) {
        const cell = cells[r][c];
        const piece = game.board[r][c];
        cell.classList.toggle('is-p1', piece === 1);
        cell.classList.toggle('is-p2', piece === 2);
        cell.classList.toggle('is-empty', piece == null);
        cell.classList.remove('is-dropping');
        if (dropInfo && dropInfo.valid && dropInfo.row === r && dropInfo.col === c) {
          // 强制重排动画
          void cell.offsetWidth;
          cell.classList.add('is-dropping');
        }
      }
    }
    lastWinningCells.forEach(([r, c]) => cells[r] && cells[r][c] && cells[r][c].classList.add('is-winning'));
  }

  function findWinningCells() {
    if (!game.winner) return [];
    const player = game.winner;
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (let r = 0; r < logic.ROWS; r += 1) {
      for (let c = 0; c < logic.COLS; c += 1) {
        if (game.board[r][c] !== player) continue;
        for (const [dr, dc] of dirs) {
          const line = [];
          for (let i = 0; i < 4; i += 1) {
            const nr = r + dr * i;
            const nc = c + dc * i;
            if (nr < 0 || nr >= logic.ROWS || nc < 0 || nc >= logic.COLS || game.board[nr][nc] !== player) break;
            line.push([nr, nc]);
          }
          if (line.length === 4) return line;
        }
      }
    }
    return [];
  }

  function currentLabel() {
    if (over) return '对局结束';
    if (ctx.mode === 'solo') return game.current === 1 ? '你的回合' : '电脑思考中…';
    return `玩家 ${game.current} 的回合`;
  }

  function updateHud() {
    if (ctx.mode === 'duo') {
      ctx.hud.setScore(`${duoWins[0]} : ${duoWins[1]}`);
      ctx.hud.setExtra(currentLabel());
    } else {
      ctx.hud.setScore(wins);
      ctx.hud.setExtra(currentLabel());
    }
  }

  function updateCursor() {
    for (let r = 0; r < logic.ROWS; r += 1) {
      cells[r].forEach((cell, c) => {
        cell.classList.toggle('is-cursor', c === cursor[0] && r === cursor[1]);
      });
    }
    for (let c = 0; c < logic.COLS; c += 1) {
      const active = c === cursor[0] || c === hoverCol;
      cells[0][c].classList.toggle('is-col-active', active);
    }
    ctx.board.style.setProperty('--cf-col', cursor[0]);
  }

  function clearAiTimer() {
    if (aiTimer && aiTimer.handle != null) clearTimeout(aiTimer.handle);
    aiTimer = null;
  }

  function scheduleAi(run) {
    clearAiTimer();
    aiTimer = { handle: null, run };
    const fire = () => {
      if (destroyed || !aiTimer) return;
      aiTimer.handle = null;
      if (paused) return;
      const pending = aiTimer;
      aiTimer = null;
      pending.run();
    };
    if (paused) return; // resume 时再安排
    aiTimer.handle = window.setTimeout(fire, AI_DELAY);
  }

  function finish(draw) {
    over = true;
    clearAiTimer();
    lastWinningCells = findWinningCells();
    sync();
    const color = game.winner === 1 ? AMBER : RED;
    const x = ((game.lastCol ?? 3) + 0.5) / logic.COLS * 100;
    const y = ((game.lastRow ?? 0) + 0.5) / logic.ROWS * 100;
    ctx.fx.burst(x, y, color, 18);

    let title;
    let desc;
    if (draw) {
      draws += 1;
      title = '平局';
      desc = '棋盘已满，双方平局';
    } else if (ctx.mode === 'solo') {
      if (game.winner === 1) wins += 1;
      else losses += 1;
      title = game.winner === 1 ? '你赢了！' : '电脑获胜';
      desc = `战绩 ${wins} 胜 ${losses} 负`;
      ctx.hud.saveBest(wins);
    } else {
      duoWins[game.winner - 1] += 1;
      title = `玩家 ${game.winner} 获胜`;
      desc = `比分 ${duoWins[0]} : ${duoWins[1]}`;
    }
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
    updateHud();
  }

  function performDrop(col) {
    if (over || paused || !game || game.over) return false;
    const result = logic.drop(game, col);
    if (!result.valid) return false;
    const previous = game;
    game = result.game;
    game.lastCol = col;
    // 找出本次落子的行
    let row = -1;
    for (let r = 0; r < logic.ROWS; r += 1) {
      if (game.board[r][col] != null && previous.board[r][col] == null) { row = r; break; }
    }
    game.lastRow = row;
    sync({ valid: true, row, col });
    if (result.winner || result.draw) {
      finish(!!result.draw);
      return true;
    }
    updateHud();
    if (ctx.mode === 'solo' && game.current === 2) {
      scheduleAi(() => {
        const move = logic.chooseMove(game.board, 2);
        if (move >= 0) performDrop(move);
        else finish(true);
      });
    }
    return true;
  }

  function columnFromPayload(payload) {
    if (!payload || typeof payload.x !== 'number') return -1;
    return Math.max(0, Math.min(logic.COLS - 1, Math.floor((payload.x / 100) * logic.COLS)));
  }

  function reset() {
    clearAiTimer();
    game = logic.createGame();
    over = false;
    lastWinningCells = [];
    hoverCol = -1;
    cursor = [3, 3];
    build();
    sync();
    ctx.hud.hideOverlay();
    updateHud();
    updateCursor();
  }

  return {
    start() {
      reset();
      ctx.setPad(false);
    },
    restart() { reset(); },
    pause() {
      paused = true;
      if (aiTimer && aiTimer.handle != null) {
        clearTimeout(aiTimer.handle);
        aiTimer.handle = null;
      }
      ctx.hud.setExtra('已暂停');
    },
    resume() {
      paused = false;
      if (aiTimer && aiTimer.run && aiTimer.handle == null) {
        aiTimer.handle = window.setTimeout(() => {
          if (destroyed || !aiTimer || paused) return;
          const pending = aiTimer;
          aiTimer = null;
          pending.run();
        }, AI_DELAY);
      }
      updateHud();
    },
    destroy() {
      destroyed = true;
      clearAiTimer();
    },
    handleInput(type, payload) {
      if (destroyed || over || paused || !game) return;
      if (type === 'pointer') {
        const col = columnFromPayload(payload);
        if (payload.phase === 'move') {
          hoverCol = col;
          updateCursor();
        } else if (payload.phase === 'down') {
          cursor[0] = col;
          performDrop(col);
          updateCursor();
        }
        return;
      }
      if (type !== 'key') return;
      const player = payload.player === 2 ? 2 : 1;
      if (ctx.mode === 'solo' && player === 2) return;
      if (ctx.mode === 'duo' && game.current !== player) return;
      // 玩家一：A/D 选列，空格或 W 落子；玩家二：方向键选列，Enter 落子。
      if (payload.action || (player === 1 && payload.dir === 'up')) {
        performDrop(cursor[0]);
        return;
      }
      if (payload.dir === 'left' || payload.dir === 'right') {
        const delta = payload.dir === 'left' ? -1 : 1;
        let col = (cursor[0] + delta + logic.COLS) % logic.COLS;
        // 跳过满列
        for (let i = 0; i < logic.COLS && logic.drop(game, col).valid === false; i += 1) {
          col = (col + delta + logic.COLS) % logic.COLS;
        }
        cursor[0] = col;
        cursor[1] = logic.ROWS - 1;
        updateCursor();
      } else if (payload.dir === 'up' || payload.dir === 'down') {
        cursor[1] = Math.max(0, Math.min(logic.ROWS - 1, cursor[1] + (payload.dir === 'up' ? -1 : 1)));
        updateCursor();
      }
    },
  };
}
