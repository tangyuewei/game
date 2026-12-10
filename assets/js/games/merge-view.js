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
  let paused = false;
  let continuation = false;
  let winPending = false;

  function injectStyles() {
    if (document.getElementById('merge-turn-style')) return;
    const style = document.createElement('style');
    style.id = 'merge-turn-style';
    // Duo turn tint; injected here so no index.html/games.css change is needed.
    style.textContent = '.board--merge.is-p1 .merge-cell{background:rgba(56,189,248,.10)}'
      + '.board--merge.is-p2 .merge-cell{background:rgba(251,191,36,.10)}';
    document.head.appendChild(style);
  }

  function buildCells() {
    injectStyles();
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

  function makeTile(id, value, r, c, isNew = false) {
    const node = document.createElement('div');
    node.className = `merge-tile${isNew ? ' is-new' : ''}`;
    node.style.setProperty('--r', r);
    node.style.setProperty('--c', c);
    node.dataset.v = String(value);
    node.textContent = String(value);
    ctx.board.appendChild(node);
    return { id, value, r, c, node };
  }

  function updateHud() {
    ctx.hud.setScore(ctx.mode === 'duo' ? `${scores[0]} : ${scores[1]}` : scores[0]);
    if (ctx.mode === 'duo') {
      ctx.hud.setExtra(`轮到玩家 ${turn + 1}`);
    } else {
      ctx.hud.setExtra(`最大 ${Math.max(...grid.flat())}`);
    }
  }

  function applyGrid(nextGrid, result, spawn) {
    const old = new Map(tiles.map((item) => [`${item.r},${item.c}`, item]));
    const used = new Set();
    const resultTiles = [];
    const mergePositions = new Set((result.merges || []).map((m) => `${m.r},${m.c}`));
    const spawnKey = spawn ? `${spawn.r},${spawn.c}` : '';
    for (let r = 0; r < logic.SIZE; r += 1) {
      for (let c = 0; c < logic.SIZE; c += 1) {
        const value = nextGrid[r][c];
        if (!value) continue;
        const transfers = (result.transfers || []).filter((t) => t.to.r === r && t.to.c === c);
        const keep = transfers.find((t) => t.keep);
        let tile = keep ? old.get(`${keep.from.r},${keep.from.c}`) : null;
        if (tile && used.has(tile.id)) tile = null;
        const isSpawn = spawn && spawn.r === r && spawn.c === c;
        if (!tile) {
          tile = makeTile(nextId++, value, r, c, isSpawn || mergePositions.has(`${r},${c}`));
        } else {
          used.add(tile.id);
          tile.value = value;
          tile.r = r;
          tile.c = c;
          tile.node.style.setProperty('--r', r);
          tile.node.style.setProperty('--c', c);
          tile.node.dataset.v = String(value);
          tile.node.textContent = String(value);
          if (mergePositions.has(`${r},${c}`)) {
            tile.node.classList.remove('is-merged');
            void tile.node.offsetWidth;
            tile.node.classList.add('is-merged');
          }
        }
        resultTiles.push(tile);
      }
    }
    old.forEach((item, pos) => {
      if (!used.has(item.id) && pos !== spawnKey && !resultTiles.includes(item)) item.node.remove();
    });
    tiles = resultTiles;
    if (ctx.mode === 'duo') {
      ctx.board.classList.toggle('is-p1', turn === 0);
      ctx.board.classList.toggle('is-p2', turn === 1);
    }
  }

  function reset() {
    over = false;
    won = false;
    paused = false;
    continuation = false;
    winPending = false;
    scores = [0, 0];
    turn = 0;
    tiles.forEach((tile) => tile.node.remove());
    tiles = [];
    ctx.board.innerHTML = '';
    ctx.board.className = `board board--merge${ctx.mode === 'duo' ? ' is-p1' : ''}`;
    buildCells();
    const created = logic.createGame();
    grid = created.grid;
    created.spawns.forEach((s) => {
      tiles.push(makeTile(nextId++, s.value, s.r, s.c, true));
    });
    ctx.hud.hideOverlay();
    updateHud();
  }

  function finish(overrideTitle) {
    over = true;
    ctx.fx.flash();
    ctx.hud.saveBest(Math.max(scores[0], scores[1]));
    let title = overrideTitle || '无路可走';
    let desc = ctx.mode === 'duo'
      ? `比分 ${scores[0]} : ${scores[1]}`
      : `得分 ${scores[0]}`;
    if (ctx.mode === 'duo') {
      title = scores[0] === scores[1] ? '平局' : scores[0] > scores[1] ? '玩家 1 获胜' : '玩家 2 获胜';
    }
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
  }

  function doMove(dir) {
    if (over || paused) return;
    const result = logic.move(grid, dir);
    if (!result.moved) return;
    const gained = result.score;
    scores[turn] += gained;
    if (gained) ctx.fx.float(50, 50, `+${gained}`);
    const previous = grid;
    grid = result.grid;
    const spawned = logic.addTile(grid);
    grid = spawned.grid;
    applyGrid(grid, result, spawned.spawn);
    if (result.won && !won && !continuation) {
      won = true;
      winPending = true;
      ctx.fx.burst(50, 50, '#fbbf24', 18);
      ctx.hud.saveBest(Math.max(...scores));
      ctx.hud.overlay('达成 2048', `得分 ${scores[0]}${ctx.mode === 'duo' ? ` : ${scores[1]}` : ''} · 点「继续挑战」或按空格结算`, {
        actionLabel: '继续挑战',
        onAction: () => {
          ctx.hud.hideOverlay();
          winPending = false;
          continuation = true;
        },
      });
      ctx.announce('达成 2048');
      return; // freeze the board until the player chooses
    }
    if (!logic.canMove(grid)) {
      finish();
      return;
    }
    if (ctx.mode === 'duo') turn = turn === 0 ? 1 : 0;
    updateHud();
  }

  return {
    start() {
      reset();
      ctx.setPad(true);
    },
    restart() { reset(); },
    pause() { paused = true; },
    resume() { paused = false; },
    destroy() {},
    handleInput(type, payload) {
      if (over || paused) return;
      if (winPending) {
        if (payload.action) {
          // Space/Enter ends the game; the overlay button continues instead.
          ctx.hud.hideOverlay();
          winPending = false;
          finish('达成 2048');
        }
        return;
      }
      if (payload.action) return;
      const dir = DIRS[payload.dir];
      if (!dir) return;
      if (ctx.mode === 'duo' && payload.player !== turn + 1) return;
      doMove(dir);
    },
  };
}
