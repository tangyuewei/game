import * as logic from '../logic/falling.js';

function createSide() {
  return {
    board: logic.createBoard(),
    bag: [],
    upcoming: [],
    piece: null,
    score: 0,
    lines: 0,
    level: 1,
    acc: 0,
    lockTimer: 0,
    over: false,
  };
}

const SIDE_COUNT = (mode) => (mode === 'duo' ? 2 : 1);

export function createFallingView(ctx) {
  let sides = Array.from({ length: SIDE_COUNT(ctx.mode) }, () => createSide());
  let containers = [];
  let previewNodes = [];
  let loop = null;
  let dirty = true;
  let finished = false;
  let paused = false;

  function injectStyles() {
    if (document.getElementById('falling-ui-style')) return;
    const style = document.createElement('style');
    style.id = 'falling-ui-style';
    style.textContent = '.falling-next{display:flex;align-items:center;gap:8px;min-height:34px;'
      + 'font:600 11px/1 var(--font, inherit);color:var(--muted);justify-content:center;}'
      + '.falling-next__grid{position:relative;display:inline-block;width:56px;height:56px;}'
      + '.falling-next__grid i{position:absolute;width:11px;height:11px;border-radius:3px;'
      + 'background:var(--c);left:calc(var(--x)*12px);top:calc(var(--y)*12px);}'
      + '.falling-side .falling-next{justify-content:center;}';
    document.head.appendChild(style);
  }

  function buildLayout() {
    injectStyles();
    ctx.board.innerHTML = '';
    if (ctx.mode === 'duo') {
      ctx.board.className = 'falling-duo';
      ctx.board.removeAttribute('style');
      containers = sides.map((side, index) => {
        const wrap = document.createElement('div');
        wrap.className = 'falling-side';
        const label = document.createElement('p');
        label.className = 'falling-side__label';
        label.textContent = `玩家 ${index + 1}`;
        const preview = document.createElement('div');
        preview.className = 'falling-next';
        const board = document.createElement('div');
        board.className = 'board board--falling';
        wrap.appendChild(label);
        wrap.appendChild(preview);
        wrap.appendChild(board);
        ctx.board.appendChild(wrap);
        previewNodes[index] = preview;
        return board;
      });
    } else {
      containers = [ctx.board];
      const wrap = ctx.board.parentElement;
      let preview = wrap && wrap.querySelector('.falling-next');
      if (!preview) {
        preview = document.createElement('div');
        preview.className = 'falling-next';
        wrap.insertBefore(preview, ctx.board);
      }
      // 预览节点注入在棋盘容器之外，buildCtx 的 board.innerHTML 清理不到它。
      // 必须在视图销毁时主动移除，否则切换游戏后其方块图案会残留在新画面上。
      ctx.onDestroy(() => preview.remove());
      previewNodes = [preview];
    }
    previewNodes.forEach((node) => { if (node) node.textContent = ''; });
  }

  function addCell(container, x, y, color, ghost = false) {
    const cell = document.createElement('div');
    cell.className = `falling-cell${ghost ? ' falling-cell--ghost' : ''}`;
    cell.style.setProperty('--x', x);
    cell.style.setProperty('--y', y);
    cell.style.setProperty('--c', color);
    container.appendChild(cell);
  }

  function renderPreview(index) {
    const node = previewNodes[index];
    const side = sides[index];
    if (!node || !side) return;
    node.textContent = '';
    const type = side.upcoming[0];
    if (!type) return;
    const label = document.createElement('span');
    label.textContent = '下一个';
    node.appendChild(label);
    const canvas = document.createElement('span');
    canvas.className = 'falling-next__grid';
    const matrix = logic.SHAPES[type];
    const size = matrix.length;
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!matrix[r][c]) continue;
        const dot = document.createElement('i');
        dot.style.setProperty('--x', c);
        dot.style.setProperty('--y', r);
        dot.style.setProperty('--c', logic.COLORS[type]);
        canvas.appendChild(dot);
      }
    }
    node.appendChild(canvas);
  }

  function render() {
    sides.forEach((side, index) => {
      if (!containers[index]) return;
      const container = containers[index];
      container.innerHTML = '';
      side.board.forEach((row, r) => {
        row.forEach((color, c) => {
          if (color) addCell(container, c, r, color);
        });
      });
      renderPreview(index);
      if (!side.piece || side.over) return;
      const piece = side.piece;
      const ghostDrop = logic.dropDistance(side.board, piece);
      if (ghostDrop > 0) {
        piece.matrix.forEach((row, r) => row.forEach((on, c) => {
          if (on) addCell(container, piece.x + c, piece.y + r + ghostDrop, logic.COLORS[piece.type], true);
        }));
      }
      piece.matrix.forEach((row, r) => row.forEach((on, c) => {
        if (on) addCell(container, piece.x + c, piece.y + r, logic.COLORS[piece.type]);
      }));
    });
    dirty = false;
  }

  function fillQueue(side) {
    while (side.upcoming.length < 1) {
      if (!side.bag.length) side.bag = logic.createBag();
      side.upcoming.push(side.bag.shift());
    }
  }

  function nextPiece(side) {
    fillQueue(side);
    const type = side.upcoming.shift();
    fillQueue(side); // keep one piece queued so the preview always shows the next type
    side.piece = logic.createPiece(type);
    side.lockTimer = 0;
    if (logic.collides(side.board, side.piece)) side.over = true;
  }

  function updateHud() {
    if (ctx.mode === 'duo') {
      ctx.hud.setScore(sides.map((s) => s.score).join(' : '));
      ctx.hud.setExtra(`等级 ${sides[0].level} / ${sides[1].level}`);
    } else {
      ctx.hud.setScore(sides[0].score);
      ctx.hud.setExtra(`${sides[0].lines} 行 · 等级 ${sides[0].level}`);
    }
  }

  function lockPiece(index) {
    const side = sides[index];
    const merged = logic.merge(side.board, side.piece);
    const result = logic.clearLines(merged);
    side.board = result.board;
    side.score += logic.LINE_SCORE[result.cleared] * side.level;
    side.lines += result.cleared;
    side.level = 1 + Math.floor(side.lines / 10);
    if (result.cleared) {
      ctx.fx.flash();
      ctx.fx.float(50, 40, `${result.cleared} 行`, '#34d399');
      if (ctx.mode === 'duo') {
        const other = sides[1 - index];
        const garbage = [0, 1, 2, 4, 6][result.cleared] || 0;
        if (garbage) {
          other.board = logic.addGarbage(other.board, garbage);
          other.lockTimer = 0;
          ctx.fx.float(75, 40, `+${garbage}`, '#f87171');
        }
      }
    }
    nextPiece(side);
    dirty = true;
    updateHud();
  }

  function gravity(index) {
    const side = sides[index];
    if (!side || side.over || !side.piece) return;
    if (logic.collides(side.board, side.piece, 0, 1)) lockPiece(index);
    else {
      side.piece.y += 1;
      side.lockTimer = 0;
    }
    dirty = true;
  }

  function finish() {
    finished = true;
    ctx.fx.shake();
    let title = '游戏结束';
    let desc = `得分 ${sides[0].score}`;
    if (ctx.mode === 'duo') {
      const dead = sides[0].over ? 0 : 1;
      title = `玩家 ${2 - dead} 获胜`;
      desc = `比分 ${sides[0].score} : ${sides[1].score}`;
    }
    ctx.hud.saveBest(Math.max(...sides.map((s) => s.score)));
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
  }

  loop = ctx.loop((dt) => {
    if (sides.some((side) => side.over)) {
      if (!finished) finish();
      return;
    }
    sides.forEach((side, index) => {
      if (side.over) return;
      side.acc += dt;
      if (!logic.collides(side.board, side.piece, 0, 1)) {
        side.lockTimer = 0;
        if (side.acc >= logic.levelSpeed(side.level)) {
          side.acc = 0;
          side.piece.y += 1;
          dirty = true;
        }
      } else {
        side.lockTimer += dt;
        if (side.lockTimer >= logic.LOCK_DELAY) {
          side.lockTimer = 0;
          side.acc = 0;
          lockPiece(index);
        }
      }
    });
    if (dirty) render();
  });

  function reset() {
    sides = Array.from({ length: SIDE_COUNT(ctx.mode) }, () => createSide());
    finished = false;
    paused = false;
    dirty = true;
    // nextPiece fills the preview queue on demand.
    nextPiece(sides[0]);
    if (ctx.mode === 'duo') nextPiece(sides[1]);
    buildLayout();
    ctx.hud.hideOverlay();
    updateHud();
    render();
  }

  return {
    start() {
      reset();
      ctx.setPad(true);
      loop.play();
    },
    restart() {
      reset();
      loop.play();
    },
    pause() { paused = true; loop.pause(); },
    resume() { if (!finished) { paused = false; loop.play(); } },
    destroy() { loop.stop(); },
    handleInput(type, payload) {
      if (paused || finished) return;
      const index = ctx.mode === 'duo' ? Math.max(0, Math.min(1, (payload.player || 1) - 1)) : 0;
      const side = sides[index];
      if (!side || side.over || !side.piece) return;
      if (payload.action) {
        const drop = logic.dropDistance(side.board, side.piece);
        side.score += drop * logic.HARD_DROP_PER_CELL;
        side.piece.y += drop;
        lockPiece(index);
        return;
      }
      if (payload.dir === 'left') {
        if (!logic.collides(side.board, side.piece, -1, 0)) side.piece.x -= 1;
      } else if (payload.dir === 'right') {
        if (!logic.collides(side.board, side.piece, 1, 0)) side.piece.x += 1;
      } else if (payload.dir === 'up') {
        const rotated = logic.rotateMatrix(side.piece.matrix);
        const kicked = logic.tryRotate(side.board, side.piece, rotated);
        if (kicked) side.piece = kicked;
      } else if (payload.dir === 'down') {
        // Soft drop no longer awards points; gravity handles movement.
        if (!logic.collides(side.board, side.piece, 0, 1)) side.piece.y += 1;
      }
      dirty = true;
      updateHud();
    },
  };
}
