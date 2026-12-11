import * as logic from '../logic/gomoku.js';
import { difficultyForLevel } from '../logic/progression.js';

const CELL = 100 / logic.SIZE;
const AI_DELAY = 260;
const COLORS = { 1: '#a78bfa', 2: '#fde68a' };

export function createGomokuView(ctx) {
  let game = logic.createGame();
  let grid = null;
  let cells = [];
  let cursors = [];
  let wins = 0;
  let losses = 0;
  let winsDuo = [0, 0];
  let level = 1;
  let over = false;
  let paused = false;
  let pendingAi = false;
  let aiTimer = 0;
  let lastStone = null;

  function cellPercent(r, c) {
    return { x: (c + 0.5) * CELL, y: (r + 0.5) * CELL };
  }

  function cancelAi() {
    if (aiTimer) {
      window.clearTimeout(aiTimer);
      aiTimer = 0;
    }
  }

  function scheduleAi() {
    cancelAi();
    if (over || paused || ctx.mode !== 'solo' || game.over || game.current !== 2) return;
    pendingAi = true;
    aiTimer = window.setTimeout(() => {
      aiTimer = 0;
      pendingAi = false;
      if (paused || over || game.over || game.current !== 2) return;
      const move = logic.chooseMove(game.board, 2, Math.random, difficultyForLevel(level));
      if (move) commit(move.r, move.c, true);
    }, AI_DELAY);
  }

  function build() {
    ctx.board.innerHTML = '';
    grid = document.createElement('div');
    grid.className = 'gmk-grid';
    cells = [];
    for (let r = 0; r < logic.SIZE; r += 1) {
      const row = [];
      for (let c = 0; c < logic.SIZE; c += 1) {
        const cell = document.createElement('div');
        cell.className = 'gmk-cell';
        cell.style.left = `${c * CELL}%`;
        cell.style.top = `${r * CELL}%`;
        cell.style.width = `${CELL}%`;
        cell.style.height = `${CELL}%`;
        cell.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列 空位`);
        grid.appendChild(cell);
        row.push(cell);
      }
      cells.push(row);
    }
    // 星位（天元与四个角星）
    [[3, 3], [3, 9], [6, 6], [9, 3], [9, 9]].forEach(([r, c]) => {
      const star = document.createElement('span');
      star.className = 'gmk-star';
      star.style.left = `${(c + 0.5) * CELL}%`;
      star.style.top = `${(r + 0.5) * CELL}%`;
      grid.appendChild(star);
    });
    cursors = [1, 2].map((player) => {
      const node = document.createElement('span');
      node.className = `gmk-cursor gmk-cursor--${player}`;
      node.style.setProperty('--stone', COLORS[player]);
      node.hidden = true;
      grid.appendChild(node);
      return node;
    });
    ctx.board.appendChild(grid);
    setCursor(1, 6, 6);
    setCursor(2, 6, 6);
    syncCursors();
  }

  function setCursor(player, r, c) {
    const node = cursors[player - 1];
    if (!node) return;
    node.dataset.r = String(r);
    node.dataset.c = String(c);
    node.style.left = `${(c + 0.5) * CELL}%`;
    node.style.top = `${(r + 0.5) * CELL}%`;
  }

  function cursorAt(player) {
    const node = cursors[player - 1];
    return { r: Number(node.dataset.r), c: Number(node.dataset.c) };
  }

  function syncCursors() {
    cursors.forEach((node, index) => {
      const player = index + 1;
      node.hidden = over || paused || game.over || (ctx.mode === 'solo' ? player !== 1 : game.current !== player);
    });
  }

  function updateHud() {
    if (ctx.mode === 'duo') {
      ctx.hud.setScore(`${winsDuo[0]} : ${winsDuo[1]}`);
      ctx.hud.setExtra(game.over ? '对局结束' : `轮到玩家 ${game.current}（${game.current === 1 ? '黑' : '白'}）`);
    } else {
      ctx.hud.setScore(wins);
      ctx.hud.setExtra(game.over ? '对局结束' : `第 ${level} 关 · ${game.current === 1 ? '轮到你（黑）' : 'AI 思考中…'}`);
    }
    syncCursors();
  }

  function finish(winner) {
    over = true;
    cancelAi();
    pendingAi = false;
    let title;
    let desc;
    let won = false;
    if (ctx.mode === 'duo') {
      if (winner) {
        winsDuo[winner - 1] += 1;
        title = `玩家 ${winner} 获胜`;
      } else {
        title = '平局';
      }
      desc = `比分 ${winsDuo[0]} : ${winsDuo[1]}`;
    } else if (winner === 1) {
      wins += 1;
      won = true;
      ctx.hud.saveBest(wins);
      title = '你赢了！';
      desc = `胜 ${wins} · 负 ${losses}`;
    } else if (winner === 2) {
      losses += 1;
      title = 'AI 获胜';
      desc = `胜 ${wins} · 负 ${losses}`;
    } else {
      title = '平局';
      desc = '棋盘已满';
    }
    if (ctx.mode === 'solo' && won) {
      const nextLevel = level + 1;
      ctx.hud.overlay(title, `第 ${level} 关通过！${desc}`, {
        actionLabel: `进入第 ${nextLevel} 关 →`,
        onAction: () => { level = nextLevel; reset(false); },
      });
    } else {
      ctx.hud.overlay(title, desc, ctx.mode === 'solo' ? {
        actionLabel: `重试第 ${level} 关`,
        onAction: () => reset(false),
      } : undefined);
    }
    ctx.announce(title);
    updateHud();
  }

  function commit(r, c, isAi = false) {
    if (over || paused || game.over) return;
    const result = logic.place(game, r, c);
    if (!result.valid) return;
    game = result.game;

    const cell = cells[r][c];
    const stone = document.createElement('span');
    stone.className = `gmk-stone gmk-stone--${game.last.player}`;
    cell.appendChild(stone);
    cell.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列 ${game.last.player === 1 ? '黑子' : '白子'}`);
    if (lastStone) lastStone.classList.remove('is-last');
    stone.classList.add('is-last');
    lastStone = stone;

    const pos = cellPercent(r, c);
    ctx.fx.burst(pos.x, pos.y, COLORS[game.last.player], 12);

    if (result.winner) {
      finish(result.winner);
      return;
    }
    // 棋盘下满且无人获胜
    const full = game.board.every((row) => row.every((v) => v !== null));
    if (full) {
      finish(0);
      return;
    }
    updateHud();
    if (ctx.mode === 'solo' && !isAi && game.current === 2) scheduleAi();
  }

  function humanMove(r, c, player) {
    // 严格回合校验：双人模式下 pointer.player 必须匹配当前回合。
    if (ctx.mode === 'solo' && (game.current !== 1 || pendingAi)) return;
    if (ctx.mode === 'duo' && player !== game.current) {
      ctx.announce(`轮到玩家 ${game.current}，请等待`);
      return;
    }
    if (game.board[r][c] !== null) {
      const pos = cellPercent(r, c);
      ctx.fx.float(pos.x, pos.y, '已有棋子', '#f87171');
      ctx.announce('此处已有棋子');
      return;
    }
    commit(r, c);
  }

  function reset(fullReset = true) {
    cancelAi();
    pendingAi = false;
    over = false;
    paused = false;
    if (fullReset) {
      winsDuo = [0, 0];
      level = 1;
    }
    game = logic.createGame();
    lastStone = null;
    build();
    ctx.hud.hideOverlay();
    updateHud();
  }

  ctx.onDestroy(cancelAi);

  return {
    start() {
      level = 1;
      wins = 0;
      losses = 0;
      reset();
      ctx.setPad(false);
    },
    restart() { reset(); },
    pause() {
      paused = true;
      cancelAi();
      syncCursors();
    },
    resume() {
      if (!paused) return;
      paused = false;
      if (pendingAi) {
        pendingAi = false;
        scheduleAi();
      }
      syncCursors();
    },
    destroy() { cancelAi(); },
    handleInput(type, payload) {
      if (over || paused || game.over) return;
      if (type === 'key') {
        if (ctx.mode === 'solo' && payload.player !== 1) return;
        if (ctx.mode === 'duo' && payload.player !== game.current) return;
        const player = payload.player || 1;
        const cursor = cursorAt(player);
        if (payload.dir) {
          const delta = {
            up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1],
          }[payload.dir];
          if (delta) {
            const r = Math.max(0, Math.min(logic.SIZE - 1, cursor.r + delta[0]));
            const c = Math.max(0, Math.min(logic.SIZE - 1, cursor.c + delta[1]));
            setCursor(player, r, c);
          }
        }
        if (payload.action) humanMove(cursor.r, cursor.c, player);
        return;
      }
      if (type === 'pointer') {
        if (payload.button !== undefined && payload.button !== 0) return;
        const c = Math.max(0, Math.min(logic.SIZE - 1, Math.floor((payload.x / 100) * logic.SIZE)));
        const r = Math.max(0, Math.min(logic.SIZE - 1, Math.floor((payload.y / 100) * logic.SIZE)));
        // 一张图双人：落子归属棋盘内部回合，点任意位置都能落当前玩家的棋子，无需换人。
        const player = ctx.mode === 'duo' ? game.current : (payload.player || 1);
        setCursor(player, r, c);
        if (payload.phase === 'down') humanMove(r, c, player);
      }
    },
  };
}
