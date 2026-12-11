import * as logic from '../logic/connectfour.js';
import { levelFactor } from '../logic/progression.js';

const AMBER = '#fbbf24';
const RED = '#f87171';
const AI_DELAY = 280;
const WINS_KEY = 'wins:connectfour';
const LOSSES_KEY = 'losses:connectfour';
const LEVEL_KEY = 'level:connectfour';

export function createConnectFourView(ctx) {
  let game = null;
  let cells = [];
  let cursor = 3;
  let hoverCol = -1;
  let wins = 0;
  let losses = 0;
  let duoWins = [0, 0];
  let draws = 0;
  let over = false;
  let paused = false;
  let aiTimer = null;
  let aiPending = false; // 人类回合的 AI 等待锁；有锁时禁止任何人类落子
  let destroyed = false;
  let lastWinningCells = [];
  let soloLevel = 1;

  function readNum(key, fallback = 0) {
    const value = ctx.storage.get(key, fallback);
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  // 随连胜/关卡提升 AI 难度：普通 → 困难 → 专家（6 层）。
  function difficulty(level = soloLevel) {
    if (ctx.mode === 'duo') return 'normal';
    const f = levelFactor(level);
    if (f >= 0.5) return 'expert';
    if (f >= 0.2) return 'hard';
    return 'normal';
  }

  function difficultyLabel(level = soloLevel) {
    const d = difficulty(level);
    return d === 'expert' ? '专家' : d === 'hard' ? '困难' : '普通';
  }

  function build() {
    ctx.board.innerHTML = '';
    ctx.board.setAttribute('aria-label', '四子棋棋盘');
    cells = [];
    for (let r = 0; r < logic.ROWS; r += 1) {
      const row = [];
      for (let c = 0; c < logic.COLS; c += 1) {
        const cell = document.createElement('div');
        cell.className = 'cf-cell';
        cell.dataset.col = String(c);
        cell.style.setProperty('--r', r);
        cell.style.setProperty('--c', c);
        cell.innerHTML = '<span class="cf-cell__hole"></span><span class="cf-cell__disc"></span>';
        cell.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列 空位`);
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
        cell.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列 ${piece === 1 ? '玩家一棋子' : piece === 2 ? '玩家二棋子' : '空位'}`);
        if (dropInfo && dropInfo.valid && dropInfo.row === r && dropInfo.col === c) {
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
    if (ctx.mode === 'solo') {
      if (aiPending) return '电脑思考中…';
      return `第 ${soloLevel} 关 · ${difficultyLabel()} · 你的回合`;
    }
    return `玩家 ${game.current} 的回合`;
  }

  function updateHud() {
    if (ctx.mode === 'duo') {
      ctx.hud.setScore(`${duoWins[0]} : ${duoWins[1]}`);
    } else {
      ctx.hud.setScore(wins);
    }
    ctx.hud.setExtra(currentLabel());
  }

  function updateCursor() {
    for (let c = 0; c < logic.COLS; c += 1) {
      const active = c === cursor || c === hoverCol;
      for (let r = 0; r < logic.ROWS; r += 1) {
        cells[r][c].classList.toggle('is-col-active', active);
        cells[r][c].classList.remove('is-cursor');
      }
    }
    ctx.board.style.setProperty('--cf-col', cursor);
  }

  function clearAiTimer() {
    if (aiTimer !== null) clearTimeout(aiTimer);
    aiTimer = null;
    aiPending = false;
  }

  function scheduleAi() {
    if (ctx.mode !== 'solo' || paused || over || !game || game.over || game.current !== 2) return;
    clearAiTimer();
    aiPending = true;
    updateHud();
    aiTimer = setTimeout(() => {
      aiTimer = null;
      if (destroyed || paused || over || !game || game.over) return;
      // AI 回调自行落子：显式指定玩家 2，绝不依赖 game.current。
      const move = logic.chooseMove(game.board, 2, Math.random, difficulty());
      aiPending = false;
      if (move >= 0) apiPerformDrop(move, 2);
      else finish(true);
    }, AI_DELAY);
  }

  function finish(draw) {
    over = true;
    clearAiTimer();
    lastWinningCells = findWinningCells();
    sync();
    updateCursor();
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
      if (game.winner === 1) {
        wins += 1;
        const nextLevel = Math.max(soloLevel + 1, readLevel() + 1);
        ctx.storage.set(WINS_KEY, wins);
        ctx.storage.set(LEVEL_KEY, nextLevel);
        ctx.hud.saveBest(wins);
        title = '你赢了！';
        desc = `累计 ${wins} 胜 · 难度升至 ${difficultyLabel(nextLevel)}`;
        ctx.hud.overlay(title, desc, {
          actionLabel: '下一关',
          onAction: () => {
            soloLevel = nextLevel;
            resetLevel();
          },
        });
      } else {
        losses += 1;
        title = '电脑获胜';
        desc = `战绩 ${wins} 胜 ${losses} 负`;
        ctx.hud.saveBest(wins);
        ctx.hud.overlay(title, desc);
      }
      ctx.announce(title);
      updateHud();
      return;
    } else {
      duoWins[game.winner - 1] += 1;
      title = `玩家 ${game.winner} 获胜`;
      desc = `比分 ${duoWins[0]} : ${duoWins[1]}`;
    }
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
    updateHud();
  }

  function readLevel() {
    const value = ctx.storage.get(LEVEL_KEY, 1);
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(1, value) : 1;
  }

  // 统一的落子入口：直接指定落子玩家；人类路径必须在调用前校验回合与锁。
  function apiPerformDrop(col, player) {
    if (over || paused || !game || game.over) return false;
    let next = game;
    if (next.current !== player) {
      next = { ...next, current: player };
    }
    const result = logic.drop(next, col);
    if (!result.valid) return false;
    const previous = game;
    game = result.game;
    game.lastCol = col;
    let row = -1;
    for (let r = 0; r < logic.ROWS; r += 1) {
      if (game.board[r][col] != null && previous.board[r][col] == null) { row = r; break; }
    }
    game.lastRow = row;
    sync({ valid: true, row, col });
    updateCursor();
    if (result.winner || result.draw) {
      finish(!!result.draw);
      return true;
    }
    updateHud();
    if (ctx.mode === 'solo' && game.current === 2) scheduleAi();
    return true;
  }

  function resetLevel() {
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

  function reset() {
    wins = readNumber(WINS_KEY);
    losses = readNumber(LOSSES_KEY);
    soloLevel = readLevel();
    resetLevel();
  }

  function readNumber(key) {
    const value = ctx.storage.get(key, 0);
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  }

  const api = {
    start() {
      reset();
      ctx.setPad(false);
    },
    restart() { reset(); },
    pause() {
      paused = true;
      clearAiTimer();
      ctx.hud.setExtra('已暂停');
    },
    resume() {
      paused = false;
      updateHud();
      if (ctx.mode === 'solo' && game && !game.over && game.current === 2) scheduleAi();
    },
    destroy() {
      destroyed = true;
      clearAiTimer();
    },
    handleInput(type, payload) {
      if (destroyed || over || paused || !game) return;
      // P0：人类任何输入都必须轮到自己且没有 AI 等待锁。
      // 一张图双人：落子按棋盘内部回合，点任意列即可，无需换人。
      const humanPlayer = ctx.mode === 'solo' ? 1 : game.current;
      if (game.current !== humanPlayer || aiPending) return;
      if (type === 'pointer') {
        if (payload.phase !== 'down') return;
        // 用 DOM 命中确定列，避免 padding/gap 偏移。
        const target = payload.event && payload.event.target;
        const cell = target && target.closest ? target.closest('.cf-cell') : null;
        let col;
        if (cell) {
          col = Number(cell.style.getPropertyValue('--c'));
        } else {
          col = Math.max(0, Math.min(logic.COLS - 1, Math.floor((payload.x / 100) * logic.COLS)));
        }
        if (!Number.isInteger(col) || col < 0 || col >= logic.COLS) return;
        cursor[0] = col;
        apiPerformDrop(col, humanPlayer);
        updateCursor();
        return;
      }
      if (type !== 'key') return;
      if (payload.action || (humanPlayer === 1 && payload.dir === 'up')) {
        apiPerformDrop(cursor[0], humanPlayer);
        return;
      }
      if (payload.dir === 'left' || payload.dir === 'right') {
        const delta = payload.dir === 'left' ? -1 : 1;
        let col = (cursor[0] + delta + logic.COLS) % logic.COLS;
        for (let i = 0; i < logic.COLS && !logic.drop(game, col).valid; i += 1) {
          col = (col + delta + logic.COLS) % logic.COLS;
        }
        cursor[0] = col;
        updateCursor();
      }
    },
  };

  return api;
}
