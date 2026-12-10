import * as logic from '../logic/minefield.js';

const ROWS = 9;
const COLS = 9;
const MINES = 10;
const LONG_PRESS_MS = 450;

export function createMinefieldView(ctx) {
  let grid = null;
  let cells = [];
  let started = false;
  let over = false;
  let won = false;
  let flags = 0;
  let turn = 0;
  let scores = [0, 0];
  let cursor = { r: 0, c: 0 };
  let first = null;
  let pressTimer = 0;
  let longPressed = false;
  let pressedCell = null;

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
        node.style.outline = '';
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
        let state = '未翻开';
        if (cell.flagged) state = '已标记';
        else if (cell.revealed) state = cell.adj ? `周围 ${cell.adj} 雷` : '安全';
        node.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列 ${state}`);
        if (cursor.r === r && cursor.c === c) {
          node.style.outline = '2px solid var(--cyan)';
          node.style.outlineOffset = '-2px';
        }
      }
    }
  }

  function updateHud() {
    if (ctx.mode === 'duo') {
      ctx.hud.setScore(`${scores[0]} : ${scores[1]}`);
      ctx.hud.setExtra(`玩家 ${turn + 1} · 旗 ${MINES - flags}`);
    } else {
      ctx.hud.setScore(scores[0]);
      ctx.hud.setExtra(`剩余 ${MINES - flags} 雷`);
    }
  }

  function finish(title, desc) {
    over = true;
    clearTimeout(pressTimer);
    ctx.fx.shake();
    ctx.hud.saveBest(Math.max(...scores));
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
  }

  function scoreSafe(opened) {
    let gained = 0;
    let index = 0;
    for (const item of opened) {
      if (item.adj === undefined) continue; // the boomed mine is not a safe cell
      gained += Math.max(10, Math.round(100 / (1 + 0.35 * index)));
      index += 1;
    }
    return gained;
  }

  function applyResult(result, origin) {
    grid = result.grid;
    if (!result.opened.length) return false;
    const gained = scoreSafe(result.opened);
    scores[turn] += gained;
    if (gained) ctx.fx.float(50, 40, `+${gained}`, '#34d399');
    render(origin);
    if (result.boom) {
      const title = ctx.mode === 'duo' ? `玩家 ${turn + 1} 踩雷，玩家 ${2 - turn} 获胜` : '踩雷了';
      finish(title, `比分 ${scores[0]} : ${scores[1]}`);
      return true;
    }
    if (result.won) {
      won = true;
      finish(ctx.mode === 'duo' ? `玩家 ${turn + 1} 获胜` : '排雷成功', `得分 ${scores[0]} : ${scores[1]}`);
      return true;
    }
    if (ctx.mode === 'duo') turn = turn === 0 ? 1 : 0;
    updateHud();
    return false;
  }

  function doReveal(r, c) {
    if (over) return;
    const target = grid[r][c];
    if (!started) {
      first = { r, c };
      grid = logic.createMines(ROWS, COLS, MINES, first);
      started = true;
      applyResult(logic.reveal(grid, r, c), { r, c });
      return;
    }
    if (target.revealed && !target.mine && target.adj) {
      applyResult(logic.chord(grid, r, c), { r, c });
      return;
    }
    applyResult(logic.reveal(grid, r, c), { r, c });
  }

  function doFlag(r, c) {
    if (over || !started) return;
    const cell = grid[r] && grid[r][c];
    if (!cell || cell.revealed) return;
    if (!cell.flagged && flags >= MINES) {
      ctx.toast('旗子已用完');
      return;
    }
    const result = logic.toggleFlag(grid, r, c);
    if (!result.delta) return;
    grid = result.grid;
    flags += result.delta;
    render(null);
    if (ctx.mode === 'duo') turn = turn === 0 ? 1 : 0;
    updateHud();
  }

  function cellFromEvent(event) {
    const node = event.target && event.target.closest ? event.target.closest('.field-cell') : null;
    if (!node || !ctx.board.contains(node)) return null;
    const r = Number(node.dataset.r);
    const c = Number(node.dataset.c);
    return Number.isInteger(r) && Number.isInteger(c) && grid && grid[r] && grid[r][c] ? { r, c } : null;
  }

  function onDown(event) {
    if (over) return;
    const hit = cellFromEvent(event);
    if (!hit) return;
    event.preventDefault();
    pressedCell = hit;
    longPressed = false;
    cursor = { ...hit };
    render(null);
    if (event.button === 2) {
      doFlag(hit.r, hit.c);
      pressedCell = null;
      return;
    }
    clearTimeout(pressTimer);
    pressTimer = window.setTimeout(() => {
      if (pressedCell && pressedCell.r === hit.r && pressedCell.c === hit.c) {
        longPressed = true;
        doFlag(hit.r, hit.c);
      }
    }, LONG_PRESS_MS);
  }

  function onUp(event) {
    clearTimeout(pressTimer);
    const hit = cellFromEvent(event);
    if (!pressedCell) return;
    const cancelled = !hit || hit.r !== pressedCell.r || hit.c !== pressedCell.c;
    pressedCell = null;
    if (cancelled || longPressed || event.button === 2) return;
    doReveal(hit.r, hit.c);
  }

  function onWindowUp() {
    // Releasing outside the board must never reveal the cell that was pressed.
    clearTimeout(pressTimer);
    pressedCell = null;
  }

  function onKey(event) {
    const table = {
      ArrowUp: [-1, 0], KeyW: [-1, 0], ArrowDown: [1, 0], KeyS: [1, 0],
      ArrowLeft: [0, -1], KeyA: [0, -1], ArrowRight: [0, 1], KeyD: [0, 1],
    };
    const move = table[event.code];
    if (move) {
      event.preventDefault();
      cursor = {
        r: Math.max(0, Math.min(ROWS - 1, cursor.r + move[0])),
        c: Math.max(0, Math.min(COLS - 1, cursor.c + move[1])),
      };
      render(null);
      return;
    }
    if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault();
      if (!event.repeat && !over) doReveal(cursor.r, cursor.c);
    } else if (event.code === 'KeyF') {
      event.preventDefault();
      if (!event.repeat) doFlag(cursor.r, cursor.c);
    }
  }

  function reset() {
    over = false;
    won = false;
    started = false;
    flags = 0;
    turn = 0;
    scores = [0, 0];
    cursor = { r: 0, c: 0 };
    first = null;
    clearTimeout(pressTimer);
    longPressed = false;
    pressedCell = null;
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
      ctx.listen(ctx.board, 'pointerdown', onDown);
      ctx.listen(ctx.board, 'pointerup', onUp);
      ctx.listen(window, 'pointerup', onWindowUp);
      ctx.listen(document, 'keydown', onKey);
    },
    restart() { reset(); },
    pause() {},
    resume() {},
    destroy() { clearTimeout(pressTimer); },
    handleInput() {
      // Pointer uses DOM listeners for exact hit-testing; keyboard uses onKey for F/Space.
    },
  };
}
