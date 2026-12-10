import { describe, it, expect } from 'vitest';
import * as ttt from '../assets/js/logic/tictactoe.js';
import * as cf from '../assets/js/logic/connectfour.js';
import * as gomoku from '../assets/js/logic/gomoku.js';
import * as reversi from '../assets/js/logic/reversi.js';
import * as pong from '../assets/js/logic/pong.js';
import * as tank from '../assets/js/logic/tank.js';
import * as checkers from '../assets/js/logic/checkers.js';
import * as snake from '../assets/js/logic/snakeduel.js';
import * as air from '../assets/js/logic/airhockey.js';
import * as battle from '../assets/js/logic/battleship.js';

const fixed = () => 0.42;

describe('井字棋 tictactoe', () => {
  it('初始状态正确', () => {
    const g = ttt.createGame();
    expect(g.board).toHaveLength(9);
    expect(g.board.every((c) => c === null)).toBe(true);
    expect(g.current).toBe('X');
    expect(g.over).toBe(false);
  });
  it('落子后切换玩家', () => {
    const r = ttt.move(ttt.createGame(), 0);
    expect(r.valid).toBe(true);
    expect(r.game.current).toBe('O');
    expect(r.game.board[0]).toBe('X');
  });
  it('检测横向胜利', () => {
    const b = Array(9).fill(null);
    b[0] = b[1] = b[2] = 'X';
    const w = ttt.getWinner(b);
    expect(w && w.winner).toBe('X');
  });
  it('检测对角线胜利', () => {
    const b = Array(9).fill(null);
    b[0] = b[4] = b[8] = 'O';
    const w = ttt.getWinner(b);
    expect(w && w.winner).toBe('O');
  });
  it('可用落点数量正确', () => {
    expect(ttt.availableMoves(Array(9).fill(null))).toHaveLength(9);
  });
  it('AI 会封堵对手即将连线', () => {
    const b = Array(9).fill(null);
    b[0] = b[1] = 'X';
    const m = ttt.chooseMove(b, 'O', fixed);
    expect([2]).toContain(m);
  });
});

describe('四子棋 connectfour', () => {
  it('维度与初始状态', () => {
    const g = cf.createGame();
    expect(cf.COLS).toBe(7);
    expect(cf.ROWS).toBe(6);
    expect(g.board).toHaveLength(6);
    expect(g.board[0]).toHaveLength(7);
    expect(g.current).toBe(1);
  });
  it('竖四连判胜', () => {
    const b = Array.from({ length: 6 }, () => Array(7).fill(null));
    b[5][0] = b[4][0] = b[3][0] = b[2][0] = 1;
    expect(cf.checkWin(b)).toBe(1);
  });
  it('落子堆叠且不修改入参', () => {
    const g = cf.createGame();
    const r = cf.drop(g, 3);
    expect(r.valid).toBe(true);
    expect(g.board[5][3]).toBeNull();
    expect(r.game.board[5][3]).toBe(1);
  });
  it('有效列数量', () => {
    expect(cf.validColumns(cf.createGame().board)).toHaveLength(7);
  });
});

describe('五子棋 gomoku', () => {
  it('棋盘尺寸与初始状态', () => {
    expect(gomoku.SIZE).toBe(13);
    const g = gomoku.createGame();
    expect(g.board).toHaveLength(13);
    expect(g.current).toBe(1);
  });
  it('横五连判胜', () => {
    const b = Array.from({ length: 13 }, () => Array(13).fill(0));
    for (let c = 2; c <= 6; c += 1) b[5][c] = 1;
    expect(gomoku.checkWin(b, 5, 4)).toBe(1);
  });
  it('重复落子无效', () => {
    const g = gomoku.createGame();
    const r = gomoku.place(g, 5, 5);
    expect(r.valid).toBe(true);
    expect(gomoku.place(r.game, 5, 5).valid).toBe(false);
  });
  it('AI 返回合法坐标', () => {
    const g = gomoku.createGame();
    const m = gomoku.chooseMove(g.board, 2, fixed);
    expect(m.r).toBeGreaterThanOrEqual(0);
    expect(m.r).toBeLessThan(13);
    expect(m.c).toBeGreaterThanOrEqual(0);
    expect(m.c).toBeLessThan(13);
  });
});

describe('翻转棋 reversi', () => {
  it('初始四子与合法着', () => {
    const g = reversi.createGame();
    const d = reversi.countDiscs(g.board);
    expect(d[1]).toBe(2);
    expect(d[2]).toBe(2);
    const moves = reversi.legalMoves(g.board, 1);
    expect(moves.length).toBeGreaterThan(0);
  });
  it('落子翻转对手棋子', () => {
    const g = reversi.createGame();
    const legal = reversi.legalMoves(g.board, 1)[0];
    const r = reversi.play(g, legal.r, legal.c);
    expect(r.valid).toBe(true);
    const d = reversi.countDiscs(r.game.board);
    expect(d[1]).toBeGreaterThan(2);
  });
  it('非法着被拒', () => {
    const g = reversi.createGame();
    expect(reversi.play(g, 0, 0).valid).toBe(false);
  });
});

describe('弹球对战 pong', () => {
  it('初始比分与球速', () => {
    const g = pong.createGame(fixed);
    expect(g.p1.score).toBe(0);
    expect(g.p2.score).toBe(0);
    expect(Math.abs(g.ball.vx)).toBeGreaterThan(0);
  });
  it('step 不越界', () => {
    const g = pong.createGame(fixed);
    for (let i = 0; i < 5000; i += 1) {
      pong.step(g, 16, {}, fixed);
      expect(g.ball.y).toBeGreaterThanOrEqual(0);
      expect(g.ball.y).toBeLessThanOrEqual(pong.H);
    }
  });
  it('AI 目标合法', () => {
    const g = pong.createGame(fixed);
    const t = pong.aiTarget(g, 'normal');
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThanOrEqual(pong.H - pong.PADDLE_H);
  });
});

describe('坦克对决 tank', () => {
  it('初始状态与网格', () => {
    expect(tank.COLS).toBe(20);
    expect(tank.ROWS).toBe(14);
    const s = tank.createGame('duo', fixed);
    expect(s.tanks).toHaveLength(2);
    expect(s.tanks[0].hp).toBe(tank.MAX_HP);
    expect(s.over).toBe(false);
  });
  it('墙布局存在', () => {
    const s = tank.createGame('duo', fixed);
    expect(s.walls.length).toBeGreaterThan(0);
  });
  it('开火受冷却限制', () => {
    const s = tank.createGame('duo', fixed);
    expect(tank.shoot(s, 0).fired).toBe(true);
    expect(tank.shoot(s, 0).fired).toBe(false);
  });
});

describe('西洋跳棋 checkers', () => {
  it('初始布局各 12 子', () => {
    const g = checkers.createGame();
    let r = 0; let w = 0;
    g.board.forEach((row) => row.forEach((c) => {
      if (c && String(c).startsWith('1')) r += 1;
      if (c && String(c).startsWith('2')) w += 1;
    }));
    expect(r).toBe(12);
    expect(w).toBe(12);
  });
  it('有合法走法', () => {
    const g = checkers.createGame();
    expect(checkers.legalMoves(g.board, 1).length).toBeGreaterThan(0);
  });
  it('AI 返回合法着', () => {
    const g = checkers.createGame();
    const m = checkers.chooseMove(g.board, 1, fixed);
    expect(m && m.from && m.to).toBeTruthy();
  });
});

describe('游戏平衡与进度回归', () => {
  it('四子棋 easy 档不会必然封堵立即取胜点', () => {
    const b = Array.from({ length: 6 }, () => Array(7).fill(null));
    b[5][0] = b[5][1] = b[5][2] = 1;
    b[5][3] = 2; // 玩家 2 的立即获胜点在列 3
    const moves = Array.from({ length: 20 }, () => cf.chooseMove(b, 2, Math.random, 'easy'));
    expect(moves.some((m) => m !== 3)).toBe(true);
  });
  it('井字棋 AI 难度档位均为合法值', () => {
    for (const d of ['easy', 'normal', 'hard']) {
      const b = Array(9).fill(null);
      expect(ttt.chooseMove(b, 'O', fixed, d)).not.toBeNull();
    }
  });
  it('跳棋无合法着返回空着列表', () => {
    const b = Array.from({ length: 8 }, () => Array(8).fill(0));
    expect(checkers.legalMoves(b, 1)).toEqual([]);
  });
  it('贪吃蛇 AI 不主动撞对手蛇头', () => {
    const g = snake.createGame('duo');
    const me = g.snakes[1];
    me.body = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 5, y: 7 }];
    g.snakes[0].body = [{ x: 4, y: 5 }, { x: 3, y: 5 }, { x: 2, y: 5 }];
    me.dir = { x: 0, y: 1 };
    const d = snake.aiDir(g, 1, fixed, 'expert');
    expect(d).not.toEqual({ x: -1, y: 0 });
  });
});

describe('贪吃蛇对战 snakeduel', () => {
  it('初始双蛇与食物', () => {
    const g = snake.createGame('duo');
    expect(snake.COLS).toBe(24);
    expect(snake.ROWS).toBe(16);
    expect(g.snakes).toHaveLength(2);
    expect(g.food.length).toBeGreaterThan(0);
  });
  it('禁止反向', () => {
    const g = snake.createGame('solo');
    const dir0 = { ...g.snakes[0].dir };
    snake.step(g, [{ x: -dir0.x, y: -dir0.y }, { ...g.snakes[1].dir }], fixed);
    expect(g.snakes[0].dir).toEqual(dir0);
  });
  it('AI 方向合法', () => {
    const g = snake.createGame('solo');
    const d = snake.aiDir(g, 1, fixed);
    expect(Math.abs(d.x) + Math.abs(d.y)).toBe(1);
  });
});

describe('空气曲棍球 airhockey', () => {
  it('初始状态与常量', () => {
    expect(air.W).toBe(100);
    expect(air.H).toBe(60);
    const g = air.createGame();
    expect(g.p1.score).toBe(0);
    expect(g.p2.score).toBe(0);
  });
  it('冰球保持在场内', () => {
    const g = air.createGame();
    for (let i = 0; i < 1000; i += 1) {
      air.step(g, 16, {}, fixed);
      expect(g.puck.y).toBeGreaterThanOrEqual(-6);
      expect(g.puck.y).toBeLessThanOrEqual(air.H + 6);
    }
  });
  it('AI 目标在己方半场', () => {
    const g = air.createGame();
    const t = air.aiTarget(g, 'p2');
    expect(t.x).toBeGreaterThanOrEqual(48);
  });
});

describe('海战棋 battleship', () => {
  it('舰队长度与数量', () => {
    expect(battle.SIZE).toBe(10);
    expect(battle.FLEET).toEqual([5, 4, 3, 3, 2]);
    const g = battle.createGame(fixed);
    expect(g.ships).toHaveLength(5);
  });
  it('开火命中与重复无效', () => {
    const g = battle.createGame(fixed);
    const cell = g.ships[0].cells[0];
    const r = battle.fire(g, cell.r, cell.c);
    expect(r.hit).toBe(true);
    expect(battle.fire(r.game, cell.r, cell.c).valid).toBe(false);
  });
  it('全部击沉判定', () => {
    const g = battle.createGame(fixed);
    expect(battle.allSunk(g)).toBe(false);
  });
});
