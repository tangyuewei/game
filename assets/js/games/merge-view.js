import * as logic from '../logic/merge.js';

const DIRS = { up: 'up', down: 'down', left: 'left', right: 'right' };

export function createMergeView(ctx) {
  let grid = [];
  let tiles = [];
  let nextId = 1;
  let scores = [0, 0];
  let turn = 0;
  let over = false;
  let won = false;

  function buildCells() {
    for (let r = 0; r < logic.SIZE; r += 1) {
      for (let c = 0; c < logic.SIZE; c += 1) {
        const cell = document.createElement('div');
        cell.className = 'merge-cell';
        cell.style.setProperty('--r', r);
        cell.style.setProperty('--c', c);
        ctx.board.appendChild(cell);
      }
    }
  }

  function makeTile(value, r, c, isNew = false) {
    const node = document.createElement('div');
    node.className = `merge-tile${isNew ? ' is-new' : ''}`;
    node.style.setProperty('--r', r);
    node.style.setProperty('--c', c);
    node.dataset.v = String(value);
    node.textContent = String(value);
    ctx.board.appendChild(node);
    return { id: nextId++, value, r, c, node };
  }

  function updateHud() {
    ctx.hud.setScore(ctx.mode === 'duo' ? `${scores[0]} : ${scores[1]}` : scores[0]);
    ctx.hud.setExtra(ctx.mode === 'duo' ? `轮到玩家 ${turn + 1}` : `最大 ${Math.max(...grid.flat())}`);
  }

  function applyGrid(nextGrid, merges, spawn) {
    const old = tiles.slice();
    const used = new Set();
    const result = [];
    for (let r = 0; r < logic.SIZE; r += 1) {
      for (let c = 0; c < logic.SIZE; c += 1) {
        const value = nextGrid[r][c];
        if (!value) continue;
        let tile = old.find((item) => !used.has(item.id) && item.value === value);
        const isSpawn = spawn && spawn.r === r && spawn.c === c;
        const isMerge = merges.some((m) => m.r === r && m.c === c);
        if (!tile) {
          tile = makeTile(value, r, c, isSpawn || isMerge);
        } else {
          used.add(tile.id);
          tile.r = r;
          tile.c = c;
          tile.node.style.setProperty('--r', r);
          tile.node.style.setProperty('--c', c);
          if (isMerge) {
            tile.node.classList.remove('is-merged');
            void tile.node.offsetWidth;
            tile.node.classList.add('is-merged');
          }
        }
        result.push(tile);
      }
    }
    old.forEach((item) => {
      if (!used.has(item.id) && !result.includes(item)) item.node.remove();
    });
    tiles = result;
  }

  function reset() {
    over = false;
    won = false;
    scores = [0, 0];
    turn = 0;
    tiles.forEach((tile) => tile.node.remove());
    tiles = [];
    ctx.board.innerHTML = '';
    buildCells();
    const created = logic.createGame();
    grid = created.grid;
    created.spawns.forEach((s) => {
      tiles.push(makeTile(s.value, s.r, s.c, true));
    });
    ctx.hud.hideOverlay();
    updateHud();
  }

  function finish() {
    over = true;
    ctx.fx.flash();
    ctx.hud.saveBest(Math.max(scores[0], scores[1]));
    let title = over ? '无路可走' : '达成 2048';
    let desc = ctx.mode === 'duo'
      ? `比分 ${scores[0]} : ${scores[1]}`
      : `得分 ${scores[0]}`;
    if (ctx.mode === 'duo') {
      title = scores[0] === scores[1] ? '平局' : scores[0] > scores[1] ? '玩家 1 获胜' : '玩家 2 获胜';
    } else if (won) {
      desc += ' · 可继续挑战';
    }
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
  }

  function doMove(dir) {
    if (over) return;
    const result = logic.move(grid, dir);
    if (!result.moved) return;
    const gained = result.score;
    scores[turn] += gained;
    if (gained) ctx.fx.float(50, 50, `+${gained}`);
    grid = result.grid;
    const spawned = logic.addTile(grid);
    grid = spawned.grid;
    applyGrid(grid, result.merges, spawned.spawn);
    if (result.won && !won) {
      won = true;
      ctx.fx.burst(50, 50, '#fbbf24', 18);
    }
    if (!logic.canMove(grid)) {
      over = true;
      finish();
      return;
    }
    if (ctx.mode === 'duo') {
      turn = turn === 0 ? 1 : 0;
    }
    updateHud();
  }

  return {
    start() {
      reset();
      ctx.setPad(true);
    },
    restart() { reset(); },
    pause() {},
    resume() {},
    destroy() {},
    handleInput(type, payload) {
      if (payload.action) return;
      const dir = DIRS[payload.dir];
      if (!dir) return;
      if (ctx.mode === 'duo' && payload.player !== turn + 1) return;
      doMove(dir);
    },
  };
}
