import * as logic from '../logic/tictactoe.js';
import { levelFactor } from '../logic/progression.js';

const MARKS = { X: '✕', O: '○' };
const AI_DELAY = 260;
const WINS_KEY = 'wins:tictactoe';
const STREAK_KEY = 'streak:tictactoe';
const LEVEL_KEY = 'level:tictactoe';

export function createTicTacToeView(ctx) {
  let game = logic.createGame();
  let cells = [];
  let marks = [];
  let lastMarks = Array(9).fill(null);
  let cursors = [4, 0];
  let wins = [0, 0];
  let over = false;
  let paused = false;
  let thinking = false;
  let aiTimer = null;
  let soloLevel = 1;

  function readNum(key, fallback = 0) {
    const value = ctx.storage.get(key, fallback);
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  // 连胜/关卡越高，AI 难度越强：普通 → 中等 → 不可战胜。
  function difficulty() {
    if (ctx.mode === 'duo') return 'normal';
    const f = levelFactor(soloLevel);
    if (f >= 0.5) return 'hard';
    if (f >= 0.2) return 'medium';
    return 'normal';
  }

  function difficultyLabel() {
    const d = difficulty();
    return d === 'hard' ? '困难' : d === 'medium' ? '中等' : '普通';
  }

  function clearAiTimer() {
    if (aiTimer !== null) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    thinking = false;
  }

  function cellCenter(index) {
    return { x: ((index % 3) + 0.5) * (100 / 3), y: (Math.floor(index / 3) + 0.5) * (100 / 3) };
  }

  function build() {
    ctx.board.innerHTML = '';
    cells = [];
    marks = [];
    lastMarks = Array(9).fill(null);
    for (let i = 0; i < 9; i += 1) {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'ttt-cell';
      cell.dataset.index = String(i);
      const mark = document.createElement('span');
      mark.className = 'ttt-cell__mark';
      cell.appendChild(mark);
      cell.setAttribute('aria-label', `第 ${Math.floor(i / 3) + 1} 行第 ${(i % 3) + 1} 列，空`);
      ctx.board.appendChild(cell);
      cells.push(cell);
      marks.push(mark);
    }
  }

  function render() {
    cells.forEach((cell, i) => {
      const mark = game.board[i];
      if (mark !== lastMarks[i]) {
        marks[i].textContent = mark ? MARKS[mark] : '';
        if (mark) {
          marks[i].classList.remove('is-pop');
          void marks[i].offsetWidth;
          marks[i].classList.add('is-pop');
        }
        lastMarks[i] = mark;
      }
      cell.classList.toggle('is-x', mark === 'X');
      cell.classList.toggle('is-o', mark === 'O');
      cell.classList.toggle('is-win', Boolean(game.line && game.line.includes(i)));
      cell.classList.toggle('is-cursor-1', cursors[0] === i);
      cell.classList.toggle('is-cursor-2', ctx.mode === 'duo' && cursors[1] === i);
      cell.setAttribute('aria-label', mark
        ? `第 ${Math.floor(i / 3) + 1} 行第 ${(i % 3) + 1} 列，${mark === 'X' ? '玩家一' : '玩家二'}`
        : `第 ${Math.floor(i / 3) + 1} 行第 ${(i % 3) + 1} 列，空`);
    });
    ctx.board.classList.toggle('is-over', over);
    ctx.board.classList.toggle('is-thinking', thinking);
  }

  function updateHud() {
    ctx.hud.setScore(`${wins[0]} : ${wins[1]}`);
    if (over) {
      ctx.hud.setExtra('');
    } else if (ctx.mode === 'solo') {
      ctx.hud.setExtra(`第 ${soloLevel} 关 · ${difficultyLabel()} · ${game.current === 'X' ? '你的回合' : 'AI 思考中'}`);
    } else {
      ctx.hud.setExtra(game.current === 'X' ? '玩家 1 回合 · X' : '玩家 2 回合 · O');
    }
  }

  function finish(result) {
    over = true;
    clearAiTimer();
    if (result.winner) {
      const winnerIndex = result.winner === 'X' ? 0 : 1;
      wins[winnerIndex] += 1;
      const winCell = result.line ? result.line[1] : 4;
      const center = cellCenter(winCell);
      const color = result.winner === 'X' ? '#38bdf8' : '#a78bfa';
      ctx.fx.burst(center.x, center.y, color, 16);
      ctx.fx.float(center.x, center.y, result.winner === 'X' ? 'X 获胜' : 'O 获胜', color);
      if (ctx.mode === 'solo' && result.winner === 'X') {
        wins[0] = readNum(WINS_KEY) + 1;
        const streak = readNum(STREAK_KEY) + 1;
        const nextLevel = Math.max(soloLevel + 1, readNum(LEVEL_KEY, 1) + 1);
        ctx.storage.set(WINS_KEY, wins[0]);
        ctx.storage.set(STREAK_KEY, streak);
        ctx.storage.set(LEVEL_KEY, nextLevel);
        ctx.hud.saveBest(wins[0]);
        ctx.hud.overlay('你赢了！', `累计 ${wins[0]} 胜 · 连胜 ${streak} · 难度升至${difficultyLabel()}`, {
          actionLabel: '下一关',
          onAction: () => {
            soloLevel = nextLevel;
            resetLevel();
          },
        });
        ctx.announce('你赢了');
      } else if (ctx.mode === 'solo') {
        ctx.storage.set(STREAK_KEY, 0);
        ctx.hud.saveBest(wins[0]);
        ctx.hud.overlay('AI 获胜', `战绩 ${wins[0]} : ${wins[1]}`, { actionLabel: '再来一局', onAction: resetLevel });
        ctx.announce('AI 获胜');
      } else {
        const title = result.winner === 'X' ? '玩家 1 获胜' : '玩家 2 获胜';
        ctx.hud.overlay(title, `比分 ${wins[0]} : ${wins[1]}`);
        ctx.announce(title);
      }
    } else {
      ctx.hud.overlay('平局', `比分 ${wins[0]} : ${wins[1]}`);
      ctx.announce('平局');
    }
    render();
    updateHud();
  }

  function applyMove(index) {
    if (over || paused || thinking || game.over) return;
    const result = logic.move(game, index);
    if (!result.valid) return;
    game = result.game;
    if (result.winner || result.draw) {
      finish({ winner: result.winner, line: result.line });
    } else {
      render();
      updateHud();
      scheduleAi();
    }
  }

  function scheduleAi() {
    if (ctx.mode !== 'solo' || paused || over || game.over || game.current !== 'O') return;
    clearAiTimer();
    thinking = true;
    render();
    aiTimer = setTimeout(() => {
      aiTimer = null;
      thinking = false;
      if (paused || over || game.over || game.current !== 'O') return;
      const index = logic.chooseMove(game.board, 'O', Math.random, difficulty());
      if (index === null || index === undefined) return;
      applyMove(index);
    }, AI_DELAY);
  }

  function resetLevel() {
    clearAiTimer();
    game = logic.createGame();
    cursors = [4, 0];
    over = false;
    paused = false;
    build();
    render();
    ctx.hud.hideOverlay();
    updateHud();
  }

  function reset() {
    wins = [0, 0];
    if (ctx.mode === 'solo') {
      soloLevel = Math.max(1, readNum(LEVEL_KEY, 1));
      wins[0] = readNum(WINS_KEY);
    }
    resetLevel();
  }

  function moveCursor(player, dir) {
    const index = cursors[player - 1];
    let r = Math.floor(index / 3);
    let c = index % 3;
    if (dir === 'up') r = Math.max(0, r - 1);
    else if (dir === 'down') r = Math.min(2, r + 1);
    else if (dir === 'left') c = Math.max(0, c - 1);
    else if (dir === 'right') c = Math.min(2, c + 1);
    cursors[player - 1] = r * 3 + c;
    render();
  }

  ctx.onDestroy(() => clearAiTimer());

  return {
    start() {
      reset();
      ctx.setPad(false);
    },
    restart() { reset(); },
    pause() {
      paused = true;
      clearAiTimer();
      render();
    },
    resume() {
      paused = false;
      scheduleAi();
      render();
    },
    destroy() { clearAiTimer(); },
    handleInput(type, payload) {
      if (over || paused) return;
      if (type === 'pointer') {
        if (payload.phase !== 'down' || thinking) return;
        if (ctx.mode === 'solo' && game.current !== 'X') return;
        // 优先用 event.target 命中的格子（忽略 gap/padding），回退到百分比换算。
        const target = payload.event && payload.event.target;
        const cell = target && target.closest ? target.closest('.ttt-cell') : null;
        let index = cell ? Number(cell.dataset.index) : -1;
        if (!Number.isInteger(index) || index < 0 || index > 8) {
          const c = Math.max(0, Math.min(2, Math.floor((payload.x / 100) * 3)));
          const r = Math.max(0, Math.min(2, Math.floor((payload.y / 100) * 3)));
          index = r * 3 + c;
        }
        cursors[0] = index;
        applyMove(index);
        return;
      }
      if (type !== 'key') return;
      const player = ctx.mode === 'duo' && payload.player === 2 ? 2 : 1;
      if (payload.action) {
        if (thinking) return;
        if (ctx.mode === 'solo' && player !== 1) return;
        if (ctx.mode === 'duo' && ((player === 1 && game.current !== 'X') || (player === 2 && game.current !== 'O'))) return;
        applyMove(cursors[player - 1]);
      } else if (payload.dir) {
        moveCursor(player, payload.dir);
      }
    },
  };
}
