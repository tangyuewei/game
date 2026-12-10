import { describe, it, expect } from 'vitest';
import * as tank from '../assets/js/logic/tank.js';
import { levelFactor, difficultyForLevel, scaleForLevel } from '../assets/js/logic/progression.js';

const fixed = () => 0.42;

describe('坦克对决：关卡与 AI 改进', () => {
  it('createGame 接受关卡并提升敌方血量', () => {
    expect(tank.enemyHpForLevel(1)).toBe(tank.MAX_HP);
    expect(tank.enemyHpForLevel(9)).toBeGreaterThan(tank.MAX_HP);
    const s = tank.createGame('solo', fixed, 9);
    expect(s.tanks[1].hp).toBe(tank.enemyHpForLevel(9));
    expect(s.level).toBe(9);
  });

  it('face 只改变朝向不移动坦克', () => {
    const s = tank.createGame('duo', fixed);
    const { x, y } = s.tanks[0];
    expect(tank.face(s, 0, 'up')).toBe(true);
    expect(s.tanks[0].dir).toBe('up');
    expect(s.tanks[0].x).toBe(x);
    expect(s.tanks[0].y).toBe(y);
  });

  it('dangerCells 标记来袭子弹路径', () => {
    const s = tank.createGame('duo', fixed);
    s.walls = [];
    s._wallSet = new Set();
    s.bullets.push({ x: 2, y: 10, dir: 'right', player: 1 });
    const danger = tank.dangerCells(s, 4);
    expect(danger.has('3,10')).toBe(true);
    expect(danger.has('5,10')).toBe(true);
  });

  it('aiPlan 在共处一行时选择开火或走位', () => {
    const s = tank.createGame('duo', fixed);
    s.walls = [];
    s._wallSet = new Set();
    s.tanks[0].x = 4;
    s.tanks[0].y = 10;
    s.tanks[1].x = 16;
    s.tanks[1].y = 10;
    const plan = tank.aiPlan(s, 1, { difficulty: 'expert', level: 20, rng: () => 0 });
    expect(plan).not.toBeNull();
    expect(['engage', 'dodge', 'strafe']).toContain(plan.reason);
  });

  it('aiPlan 在无直线视野时通过 BFS 逼近', () => {
    const s = tank.createGame('duo', fixed);
    s.tanks[0].x = 2;
    s.tanks[0].y = 12;
    s.tanks[1].x = 17;
    s.tanks[1].y = 12;
    s._wallSet = null;
    s.walls = [];
    s._wallSet = new Set();
    const plan = tank.aiPlan(s, 1, { difficulty: 'normal', level: 1, rng: () => 0.99 });
    expect(plan).not.toBeNull();
    expect(['approach', 'engage', 'hold']).toContain(plan.reason);
  });

  it('难度随关卡提升：反应更快、精度更高', () => {
    const easy = tank.aiConfig('easy', 1);
    const hard = tank.aiConfig('hard', 30);
    expect(hard.reaction).toBeLessThan(easy.reaction);
    expect(hard.accuracy).toBeGreaterThan(easy.accuracy);
    expect(hard.dodge).toBeGreaterThan(easy.dodge);
  });
});

describe('通用关卡进度工具', () => {
  it('levelFactor 从 0 平滑增长到 1', () => {
    expect(levelFactor(1)).toBe(0);
    expect(levelFactor(30)).toBe(1);
    expect(levelFactor(100)).toBe(1);
    expect(levelFactor(15)).toBeGreaterThan(levelFactor(5));
  });

  it('difficultyForLevel 映射四档难度', () => {
    expect(difficultyForLevel(1)).toBe('easy');
    expect(difficultyForLevel(10)).toBe('normal');
    expect(difficultyForLevel(20)).toBe('hard');
    expect(difficultyForLevel(30)).toBe('expert');
  });

  it('scaleForLevel 在 base 与 cap 之间插值', () => {
    expect(scaleForLevel(1, 10, 20)).toBe(10);
    expect(scaleForLevel(30, 10, 20)).toBeCloseTo(20);
    expect(scaleForLevel(15, 10, 20)).toBeGreaterThan(10);
    expect(scaleForLevel(15, 10, 20)).toBeLessThan(20);
  });
});
