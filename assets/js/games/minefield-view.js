import * as logic from '../logic/minefield.js';

const ROWS = 9;
const COLS = 9;
const MINES = 10;

export function createMinefieldView(ctx) {
  let grid = null;
  let cells = [];
  let started = false;
  let over = false;
  let won = false;
  let flags = 0;
  let turn = 0;
  let revealedCount = [0, 0];
  let first = null;
  let pressTimer = 0;
  let longPressed = false;

  function cellAt(payload) {
    const c = Math.max(0, Math.min(COLS - 1, Math.floor((payload.x / 100) * COLS)));
    const r = Math.max(0, Math.min(ROWS - 1, Math.floor((payload.y / 100) * ROWS)));
    return { r, c };
  }

  function build() {
    ctx.board.innerHTML = '';
    cells = [];
    for (let r = 0; r < ROWS; r += 1) {
      const row = [];
      for (let c = 0; c < COLS; c += 1) {
        const node = document.createElement('button');
        node.type = 'button';
        node.className = 'field-cell';
        node.dataset.r = String(r);
        node.dataset.c = String(c);
        node.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列`);
        ctx.board.appendChild(node);
        row.push(node);
      }
      cells.push(row);
    }
  }

  function render(origin) {
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        const cell = grid[r][c];
        const node = cells[r][c];
        node.className = 'field-cell';
        node.textContent = '';
        node.removeAttribute('data-n');
        if (origin && cell.revealed && !cell.mine) {
          node.style.setProperty('--d', Math.abs(r - origin.r) + Math.abs(c - origin.c));
        }
        if (cell.flagged) {
          node.classList.add('is-flag');
          node.textContent = '⚑';
        } else if (cell.revealed) {
          node.classList.add('is-open');
          if (cell.mine) {
            node.classList.add('is-boom');
            node.textContent = '✸';
          } else if (cell.adj) {
            node.dataset.n = String(cell.adj);
            node.textContent = String(cell.adj);
          }
        }
      }
    }
  }

  function updateHud() {
    if (ctx.mode === 'duo') {
      ctx.hud.setScore(`${revealedCount[0]} : ${revealedCount[1]}`);
      ctx.hud.setExtra(`玩家 ${turn + 1} · 旗 ${MINES - flags}`);
    } else {
      ctx.hud.setScore(revealedCount[0]);
      ctx.hud.setExtra(`剩余 ${MINES - flags} 雷`);
    }
  }

  function finish(title, desc) {
    over = true;
    ctx.fx.shake();
    ctx.hud.saveBest(Math.max(revealedCount[0], revealedCount[1]));
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
  }

  function doReveal(r, c) {
    if (over) return;
    if (!started) {
      first = { r, c };
      grid = logic.createMines(ROWS, COLS, MINES, first);
      started = true;
    }
    const result = logic.reveal(grid, r, c);
    grid = result.grid;
    if (!result.opened.length) return;
    render({ r, c });
    revealedCount[turn] += result.opened.length;
    if (result.boom) {
      const title = ctx.mode === 'duo' ? `玩家 ${turn + 1} 踩雷，玩家 ${2 - turn} 获胜` : '踩雷了';
      finish(title, `翻开 ${revealedCount[0]} : ${revealedCount[1]}`);
      return;
    }
    if (result.won) {
      won = true;
      finish(ctx.mode === 'duo' ? `玩家 ${turn + 1} 获胜` : '排雷成功', `翻开 ${revealedCount[0]} : ${revealedCount[1]}`);
      return;
    }
    if (ctx.mode === 'duo') turn = turn === 0 ? 1 : 0;
    updateHud();
  }

  function doFlag(r, c) {
    if (over || !started) return;
    const result = logic.toggleFlag(grid, r, c);
    grid = result.grid;
    flags += result.delta;
    render(null);
    updateHud();
  }

  function reset() {
    over = false;
    won = false;
    started = false;
    flags = 0;
    turn = 0;
    first = null;
    revealedCount = [0, 0];
    longPressed = false;
    grid = Array.from({ length: ROWS }, (_, r) =>
      Array.from({ length: COLS }, (_, c) => ({ r, c, mine: false, adj: 0, revealed: false, flagged: false })));
    build();
    render(null);
    ctx.hud.hideOverlay();
    updateHud();
  }

  return {
    start() {
      reset();
      ctx.setPad(false);
    },
    restart() { reset(); },
    pause() {},
    resume() {},
    destroy() { clearTimeout(pressTimer); },
    handleInput(type, payload) {
      if (type !== 'pointer') return;
      const { r, c } = cellAt(payload);
      if (payload.phase === 'down') {
        longPressed = false;
        if (payload.button === 2) {
          doFlag(r, c);
          return;
        }
        clearTimeout(pressTimer);
        pressTimer = window.setTimeout(() => {
          longPressed = true;
          doFlag(r, c);
        }, 450);
      } else if (payload.phase === 'up') {
        clearTimeout(pressTimer);
        if (longPressed || payload.button === 2) return;
        doReveal(r, c);
      }
    },
  };
}
