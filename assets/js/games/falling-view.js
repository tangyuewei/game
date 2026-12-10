import * as logic from '../logic/falling.js';

function createSide() {
  return {
    board: logic.createBoard(),
    bag: [],
    piece: null,
    score: 0,
    lines: 0,
    level: 1,
    acc: 0,
    over: false,
  };
}

const SIDE_COUNT = (mode) => (mode === 'duo' ? 2 : 1);

export function createFallingView(ctx) {
  let sides = Array.from({ length: SIDE_COUNT(ctx.mode) }, () => createSide());
  let containers = [];
  let loop = null;
  let dirty = true;
  let finished = false;

  function buildLayout() {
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
        const board = document.createElement('div');
        board.className = 'board board--falling';
        wrap.appendChild(label);
        wrap.appendChild(board);
        ctx.board.appendChild(wrap);
        return board;
      });
    } else {
      containers = [ctx.board];
    }
  }

  function addCell(container, x, y, color, ghost = false) {
    const cell = document.createElement('div');
    cell.className = `falling-cell${ghost ? ' falling-cell--ghost' : ''}`;
    cell.style.setProperty('--x', x);
    cell.style.setProperty('--y', y);
    cell.style.setProperty('--c', color);
    container.appendChild(cell);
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
      if (!side.piece || side.over) return;
      const piece = side.piece;
      let drop = 0;
      while (!logic.collides(side.board, piece, 0, drop + 1)) drop += 1;
      if (drop > 0) {
        piece.matrix.forEach((row, r) => row.forEach((on, c) => {
          if (on) addCell(container, piece.x + c, piece.y + r + drop, logic.COLORS[piece.type], true);
        }));
      }
      piece.matrix.forEach((row, r) => row.forEach((on, c) => {
        if (on) addCell(container, piece.x + c, piece.y + r, logic.COLORS[piece.type]);
      }));
    });
    dirty = false;
  }

  function nextPiece(side) {
    if (!side.bag.length) side.bag = logic.createBag();
    const type = side.bag.shift();
    side.piece = logic.createPiece(type);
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
        const garbage = [0, 1, 2, 4][result.cleared] || 0;
        if (garbage) {
          other.board = logic.addGarbage(other.board, garbage);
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
    else side.piece.y += 1;
    dirty = true;
  }

  function finish() {
    finished = true;
    ctx.fx.shake();
    let title = '游戏结束';
    let desc = `得分 ${sides[0].score}`;
    if (ctx.mode === 'duo') {
      title = sides[0].score === sides[1].score ? '平局' : sides[0].score > sides[1].score ? '玩家 1 获胜' : '玩家 2 获胜';
      desc = `比分 ${sides[0].score} : ${sides[1].score}`;
    }
    ctx.hud.saveBest(Math.max(...sides.map((s) => s.score)));
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
  }

  loop = ctx.loop((dt) => {
    if (sides.every((side) => side.over)) {
      if (!finished) finish();
      return;
    }
    sides.forEach((side, index) => {
      if (side.over) return;
      side.acc += dt;
      if (side.acc >= logic.levelSpeed(side.level)) {
        side.acc = 0;
        gravity(index);
      }
    });
    if (dirty) render();
  });

  function reset() {
    sides = Array.from({ length: SIDE_COUNT(ctx.mode) }, () => createSide());
    finished = false;
    dirty = true;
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
    pause() { loop.pause(); },
    resume() { if (!finished) loop.play(); },
    destroy() { loop.stop(); },
    handleInput(type, payload) {
      const index = ctx.mode === 'duo' ? Math.max(0, Math.min(1, (payload.player || 1) - 1)) : 0;
      const side = sides[index];
      if (!side || side.over || !side.piece || finished) return;
      if (payload.action) {
        while (!logic.collides(side.board, side.piece, 0, 1)) side.piece.y += 1;
        lockPiece(index);
        return;
      }
      if (payload.dir === 'left') {
        if (!logic.collides(side.board, side.piece, -1, 0)) side.piece.x -= 1;
      } else if (payload.dir === 'right') {
        if (!logic.collides(side.board, side.piece, 1, 0)) side.piece.x += 1;
      } else if (payload.dir === 'up') {
        const rotated = logic.rotateMatrix(side.piece.matrix);
        if (!logic.collides(side.board, side.piece, 0, 0, rotated)) side.piece.matrix = rotated;
      } else if (payload.dir === 'down') {
        gravity(index);
        side.score += 1;
      }
      dirty = true;
      updateHud();
    },
  };
}
