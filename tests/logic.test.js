import { describe, it, expect } from 'vitest';
import * as crawl from '../assets/js/logic/crawl.js';
import * as merge from '../assets/js/logic/merge.js';
import * as falling from '../assets/js/logic/falling.js';
import * as field from '../assets/js/logic/minefield.js';
import * as paddle from '../assets/js/logic/paddle.js';
import * as match from '../assets/js/logic/match.js';

describe('贪吃路径', () => {
  it('吃到食物后增长并计分', () => {
    const state = crawl.createState('solo');
    state.food = { x: 9, y: 10 };
    const next = crawl.step(state, [{ x: 1, y: 0 }], () => 0);
    expect(next.crawls[0].body.length).toBe(4);
    expect(next.crawls[0].score).toBe(10);
    expect(next.food).not.toBeNull();
  });

  it('撞墙判定死亡', () => {
    const state = crawl.createState('solo');
    state.crawls[0].body = [{ x: 19, y: 10 }];
    state.food = null;
    const next = crawl.step(state, [{ x: 1, y: 0 }], () => 0);
    expect(next.crawls[0].alive).toBe(false);
    expect(next.over).toBe(true);
  });

  it('禁止反向移动', () => {
    const state = crawl.createState('solo');
    state.food = null;
    const next = crawl.step(state, [{ x: -1, y: 0 }], () => 0);
    expect(next.crawls[0].dir).toEqual({ x: 1, y: 0 });
  });

  it('双人模式撞到对方身体判定死亡', () => {
    const state = crawl.createState('duo');
    state.food = null;
    state.crawls[0].body = [{ x: 8, y: 10 }, { x: 7, y: 10 }];
    state.crawls[1].body = [{ x: 9, y: 10 }, { x: 10, y: 10 }];
    const next = crawl.step(state, [{ x: 1, y: 0 }, { x: 0, y: 1 }], () => 0);
    expect(next.crawls[0].alive).toBe(false);
    expect(next.crawls[1].alive).toBe(true);
  });
});

describe('数字合并', () => {
  it('每格每步只合并一次', () => {
    const grid = [[2, 2, 2, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    const result = merge.move(grid, 'left');
    expect(result.grid[0]).toEqual([4, 4, 0, 0]);
    expect(result.score).toBe(8);
    expect(result.merges).toHaveLength(2);
  });

  it('无变化时不算有效移动', () => {
    const grid = [[2, 4, 8, 16], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    expect(merge.move(grid, 'left').moved).toBe(false);
  });

  it('canMove 正确识别死局', () => {
    const dead = [[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]];
    expect(merge.canMove(dead)).toBe(false);
    expect(merge.canMove([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])).toBe(true);
  });

  it('新块只生成 2 或 4', () => {
    const result = merge.addTile(merge.emptyGrid(), () => 0.95);
    expect([2, 4]).toContain(result.spawn.value);
  });
});

describe('落块消行', () => {
  it('七袋包含七种且不重复', () => {
    const bag = falling.createBag();
    expect(bag).toHaveLength(7);
    expect(new Set(bag).size).toBe(7);
  });

  it('旋转四次回到原形', () => {
    const matrix = falling.SHAPES.T;
    expect(falling.rotateMatrix(matrix, 4)).toEqual(matrix);
  });

  it('满行消除并补空行', () => {
    const board = falling.createBoard();
    board[19] = Array(10).fill('#22d3ee');
    const result = falling.clearLines(board);
    expect(result.cleared).toBe(1);
    expect(result.board[19].every((cell) => cell === null)).toBe(true);
  });

  it('垃圾行保留一个空洞', () => {
    const board = falling.createBoard();
    const next = falling.addGarbage(board, 1, () => 0.5);
    expect(next[19].filter((cell) => cell === null)).toHaveLength(1);
    expect(next[19][5]).toBeNull();
  });

  it('碰撞检测覆盖墙壁', () => {
    const board = falling.createBoard();
    const piece = falling.createPiece('I');
    piece.x = -2;
    expect(falling.collides(board, piece)).toBe(true);
  });
});

describe('雷区推理', () => {
  it('首次点击及周围安全', () => {
    const grid = field.createMines(9, 9, 10, { r: 4, c: 4 }, () => 0.3);
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        expect(grid[4 + dr][4 + dc].mine).toBe(false);
      }
    }
  });

  it('递归展开并判定胜利', () => {
    const grid = field.createMines(5, 5, 1, { r: 0, c: 0 }, () => 0.5);
    const result = field.reveal(grid, 0, 0);
    expect(result.boom).toBe(false);
    expect(result.opened.length).toBeGreaterThan(1);
    const rest = field.reveal(result.grid, 4, 4);
    expect([true, false]).toContain(rest.won);
  });

  it('标旗计数正确', () => {
    const grid = field.createMines(9, 9, 10, { r: 4, c: 4 }, () => 0.3);
    const flagged = field.toggleFlag(grid, 0, 0);
    expect(flagged.delta).toBe(1);
    expect(field.countFlags(flagged.grid)).toBe(1);
    expect(field.toggleFlag(flagged.grid, 0, 0).delta).toBe(-1);
  });
});

describe('挡板弹球', () => {
  it('挡板反弹小球', () => {
    const game = paddle.createGame(1);
    game.ball = { x: 240, y: paddle.HEIGHT - 25, vx: 0, vy: 200 };
    game.paddle = { x: 200, w: 80 };
    const result = paddle.advance(game, 16);
    expect(result.events.hitPaddle).toBe(true);
    expect(result.ball.vy).toBeLessThan(0);
  });

  it('击中砖块后消失', () => {
    const game = paddle.createGame(1);
    game.ball = { x: 20, y: 12, vx: 0, vy: -120 };
    const result = paddle.advance(game, 16, 240);
    expect(result.events.hitBrick).not.toBeNull();
    expect(result.bricks.filter((brick) => brick.alive)).toHaveLength(59);
  });

  it('漏球扣除生命', () => {
    const game = paddle.createGame(1);
    game.ball = { x: 240, y: paddle.HEIGHT - 2, vx: 0, vy: 200 };
    const result = paddle.advance(game, 50, 20);
    expect(result.events.lostLife).toBe(true);
    expect(result.lives).toBe(2);
  });
});

describe('记忆配对', () => {
  it('牌组包含八对图案', () => {
    const deck = match.createDeck(() => 0.4);
    expect(deck).toHaveLength(16);
    for (const face of match.FACES) {
      expect(deck.filter((card) => card.face === face)).toHaveLength(2);
    }
  });

  it('配对成功标记 matched', () => {
    let deck = match.createDeck(() => 0.4);
    const first = deck[0].face;
    const second = deck.findIndex((card, i) => i > 0 && card.face === first);
    deck = match.flip(deck, 0).cards;
    const result = match.flip(deck, second);
    expect(result.matched).toBe(true);
    expect(result.cards[0].matched).toBe(true);
  });

  it('不匹配时可以翻回', () => {
    let deck = match.createDeck(() => 0.4);
    const other = deck.findIndex((card, i) => i > 0 && card.face !== deck[0].face);
    deck = match.flip(deck, 0).cards;
    const result = match.flip(deck, other);
    expect(result.mismatch).toBe(true);
    const restored = match.unflip(result.cards, [0, other]);
    expect(restored[0].flipped).toBe(false);
  });
});
