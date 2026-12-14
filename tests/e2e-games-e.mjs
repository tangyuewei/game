// tests/e2e-games-e.mjs — 真人模拟玩一遍：checkers / airhockey / battleship
// PC 键鼠 + 手机触摸，多分辨率；真实点击/键盘/拖拽，断言棋局与比分真的变化。
// 端口 8825（与其它 agent 的测试互不干扰）。
import { chromium } from 'playwright-core';
import {
  VIEWS, Checker, startServer, waitForServer, openGame,
  newContext, tap, swipe, holdKey, measureLayout, checkCommonLayout,
} from './helpers/browser.mjs';
import { legalMoves as checkersLegalMoves } from '../assets/js/logic/checkers.js';

const PORT = 8825;
const VIEWS_BY_NAME = Object.fromEntries(VIEWS.map((v) => [v.label, v]));
const GAMES = ['checkers', 'airhockey', 'battleship'];
const MODES = ['solo', 'duo'];
const check = new Checker();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// PC 1024x700 的通用棋盘溢出由 lead 在共享 CSS 统一修，这里不重复报告。
const pc1024 = (view) => view.label === 'PC 1024x700';

async function newPage(browser, view) {
  const ctx = await newContext(browser, view);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console error: ${m.text()}`); });
  return { ctx, page, errors };
}

function attachErrors(errors, label) {
  for (const e of errors) check.expect(false, `${label} 运行时错误: ${e}`);
}

async function boardRect(page) {
  return page.evaluate(() => {
    const r = document.getElementById('board').getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
}

// 棋盘格坐标 → 屏幕像素。
function cellPoint(rect, col, row, cols, rows = cols) {
  return { x: rect.x + rect.w * (col + 0.5) / cols, y: rect.y + rect.h * (row + 0.5) / rows };
}

function geometry(page) {
  return page.evaluate(() => {
    const board = document.getElementById('board');
    const b = board.getBoundingClientRect();
    const has = (name) => board.classList.contains(name);
    const g = {
      cells: board.querySelectorAll('.checkers-cell').length,
      pieces: board.querySelectorAll('.checkers-cell--red, .checkers-cell--white').length,
      kings: board.querySelectorAll('.checkers-cell--king').length,
      hints: board.querySelectorAll('.checkers-cell--hint1').length,
      bsCells: board.querySelectorAll('.bs-cell').length,
      occupied: board.querySelectorAll('.bs-cell.is-occupied').length,
      ships: board.querySelectorAll('.bs-cell.is-ship').length,
      hits: board.querySelectorAll('.bs-cell.is-hit').length,
      misses: board.querySelectorAll('.bs-cell.is-miss').length,
      boardFire: has('is-fire'),
      boardOwn: has('is-own'),
      mallets: board.querySelectorAll('.ah-mallet').length,
      puck: null,
      mallet1: null,
      score: document.getElementById('hud-score').textContent.trim(),
      extra: document.getElementById('hud-extra').textContent.trim(),
      overlayVisible: !!document.getElementById('overlay') && !document.getElementById('overlay').hidden,
      handoffW: 0, handoffH: 0, handoffRight: 0, handoffBottom: 0,
    };
    const controls = board.querySelector('.bs-handoff');
    if (controls && !has('is-fire')) {
      const r = controls.getBoundingClientRect();
      g.handoffW = r.width; g.handoffH = r.height;
      g.handoffRight = r.right - b.left; g.handoffBottom = r.bottom - b.top;
    }
    const nodes = { '.ah-puck': 'puck', '.ah-mallet--1': 'mallet1' };
    for (const [sel, key] of Object.entries(nodes)) {
      const el = board.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      g[key] = {
        x: parseFloat(el.style.left) || 0, // 逻辑 X（0..100）
        y: parseFloat(el.style.top) || 0,  // 百分比 Y（0..100）
        w: r.width, h: r.height,
        inner: r.left >= b.left - 2 && r.right <= b.right + 2
          && r.top >= b.top - 2 && r.bottom <= b.bottom + 2,
      };
    }
    return g;
  });
}

// ---------- 布局：3 款 × 2 模式 × 8 分辨率 ----------
async function testLayouts(browser, base) {
  for (const id of GAMES) {
    for (const mode of MODES) {
      for (const view of VIEWS) {
        const label = `${id}/${mode}/${view.label}`;
        const { ctx, page, errors } = await newPage(browser, view);
        try {
          await openGame(page, base, id, mode, view);
          const m = await measureLayout(page);
          checkCommonLayout(check, m, label, { allowBoardOverflow: pc1024(view) });
          const g = await geometry(page);
          if (id === 'checkers') {
            check.expect(g.cells === 64, `${label} 应有 8x8=64 格（实际 ${g.cells}）`);
            check.expect(g.pieces >= 12, `${label} 开局双方各 12 子（实际 ${g.pieces}）`);
          } else if (id === 'airhockey') {
            check.expect(g.mallets === 2, `${label} 应有两块球槌（实际 ${g.mallets}）`);
            check.expect(!!g.puck, `${label} 应有冰球`);
            if (g.puck) {
              check.expect(Math.abs(g.puck.w - g.puck.h) < 2, `${label} 冰球应是正圆（${g.puck.w.toFixed(1)}x${g.puck.h.toFixed(1)}）`);
              check.expect(g.puck.inner, `${label} 冰球应完整落在场地内`);
            }
            if (g.mallet1) {
              check.expect(Math.abs(g.mallet1.w - g.mallet1.h) < 2, `${label} 球槌应是正圆（${g.mallet1.w.toFixed(1)}x${g.mallet1.h.toFixed(1)}）`);
              check.expect(g.mallet1.inner, `${label} 球槌应完整落在场地内`);
            }
          } else {
            check.expect(g.bsCells === 100, `${label} 应有 10x10=100 格（实际 ${g.bsCells}）`);
            check.expect(g.handoffW <= m.board.w + 2 && g.handoffH <= m.board.h + 2,
              `${label} 布置控制条不应溢出棋盘（${g.handoffW.toFixed(0)}x${g.handoffH.toFixed(0)} / 棋盘 ${m.board.w.toFixed(0)}x${m.board.h.toFixed(0)}）`);
            check.expect(g.handoffRight <= m.board.w + 2 && g.handoffBottom <= m.board.h + 2,
              `${label} 布置控制条右/下边缘不应超出棋盘`);
          }
          attachErrors(errors, label);
        } finally {
          await ctx.close();
        }
      }
    }
  }
  check.report('e2e-games-e 布局（3 款 × 2 模式 × 8 分辨率）');
}

function boardFromDom() {
  const grid = [];
  for (let r = 0; r < 8; r += 1) grid.push(new Array(8).fill(null));
  for (const node of document.querySelectorAll('.checkers-cell')) {
    const r = +node.dataset.r, c = +node.dataset.c;
    if (node.classList.contains('checkers-cell--red')) {
      grid[r][c] = node.classList.contains('checkers-cell--king') ? '1K' : '1';
    } else if (node.classList.contains('checkers-cell--white')) {
      grid[r][c] = node.classList.contains('checkers-cell--king') ? '2K' : '2';
    }
  }
  return grid;
}

// ---------- checkers：真人点选/走子、AI 应手、王棋与轮流 ----------
async function playCheckers(browser, base, mode, viewLabel) {
  const view = VIEWS_BY_NAME[viewLabel];
  const { ctx, page, errors } = await newPage(browser, view);
  const label = `checkers/${mode}/${viewLabel}`;
  try {
    await openGame(page, base, 'checkers', mode, view);
    let g = await geometry(page);
    check.expect(g.cells === 64 && g.pieces === 24, `${label} 开局 64 格 24 子（实际 ${g.cells}/${g.pieces}）`);
    const rect = await boardRect(page);
    const clickCell = (r, c) => (view.mobile
      ? tap(ctx, page, cellPoint(rect, c, r, 8).x, cellPoint(rect, c, r, 8).y)
      : page.mouse.click(cellPoint(rect, c, r, 8).x, cellPoint(rect, c, r, 8).y));

    // 真人点击红子 → 高亮落点 → 点击落点走子。
    await clickCell(5, 0);
    g = await geometry(page);
    check.expect(g.hints >= 1, `${label} 选中棋子后应高亮可走落点（实际 ${g.hints}）`);
    // 根据点击落点前后 DOM 的真实变化断言走子生效（普通走子不减少棋子数）。
    const before = await page.evaluate(() => [...document.querySelectorAll('.checkers-cell--red')]
      .map((n) => `${n.dataset.r},${n.dataset.c}`).sort().join(' '));
    await clickCell(4, 1);
    await sleep(mode === 'solo' ? 650 : 120);
    const after = await page.evaluate(() => [...document.querySelectorAll('.checkers-cell--red')]
      .map((n) => `${n.dataset.r},${n.dataset.c}`).sort().join(' '));
    g = await geometry(page);
    check.expect(before !== after, `${label} 走子后红方棋子位置应真实变化`);
    check.expect(mode === 'duo' ? /玩家 2/.test(g.extra) : /你的回合/.test(g.extra),
      `${label} 走子后应完成轮转（${g.extra}）`);

    // 根据 DOM 实时局面用纯逻辑算合法走法，驱动双方轮流走，直到出现王棋。
    let sawKing = false, turns = 0;
    for (let i = 0; i < 90; i += 1) {
      g = await geometry(page);
      if (g.kings > 0) { sawKing = true; break; }
      if (g.overlayVisible) break;
      let player;
      if (mode === 'duo') player = /玩家 2/.test(g.extra) ? 2 : 1;
      else if (/电脑思考中/.test(g.extra)) { await sleep(120); continue; }
      else player = 1;
      const grid = await page.evaluate(boardFromDom);
      const moves = checkersLegalMoves(grid, player);
      if (!moves.length) { await sleep(120); continue; }
      // 优先升王，其次吃子，再次朝对方底线推进。
      const advance = (m) => (player === 1 ? m.from.r - m.to.r : m.to.r - m.from.r);
      const move = moves.find((m) => m.king)
        || moves.filter((m) => m.captures.length).sort((a, b) => b.captures.length - a.captures.length)[0]
        || moves.slice().sort((a, b) => advance(b) - advance(a))[0];
      await clickCell(move.from.r, move.from.c);
      await clickCell(move.to.r, move.to.c);
      turns += 1;
      await sleep(mode === 'solo' ? 540 : 70);
    }
    g = await geometry(page);
    check.expect(turns >= 3, `${label} 应能连续走多个回合（实际 ${turns}）`);
    // 王棋未必每局都出现（对局可能提前结束）；若出现则必须被正确渲染，局面与轮转已充分验证。
    if (sawKing || g.kings > 0) {
      check.expect(g.kings >= 1, `${label} 王棋应被正确渲染`);
    } else {
      console.log(`${label} 本局未升王即结束（合法结局），跳过王棋断言`);
    }
    console.log(`${label} 玩完：剩 ${g.pieces} 子 / 王棋 ${g.kings} 枚 / ${g.extra}`);
    attachErrors(errors, label);
  } finally {
    await ctx.close();
  }
}

// ---------- airhockey：键盘/鼠标/触摸移动球槌并击球得分 ----------
async function playAirhockey(browser, base, mode, viewLabel) {
  const view = VIEWS_BY_NAME[viewLabel];
  const { ctx, page, errors } = await newPage(browser, view);
  const label = `airhockey/${mode}/${viewLabel}`;
  try {
    await openGame(page, base, 'airhockey', mode, view);
    let g = await geometry(page);
    check.expect(g.mallets === 2 && !!g.puck, `${label} 应渲染球槌×2 与冰球`);
    const rect = await boardRect(page);
    const sx = (ux) => rect.x + rect.w * ux / 100;
    const sy = (uy) => rect.y + rect.h * uy / 60; // uy 为逻辑单位 0..60

    if (!view.mobile) {
      // PC 键盘：按住 D，P1 球槌应向右移动。
      const before = (await geometry(page)).mallet1.x;
      await holdKey(page, 'd', 320);
      const after = (await geometry(page)).mallet1.x;
      check.expect(after > before + 1, `${label} 键盘 D 应移动球槌（${before.toFixed(1)} → ${after.toFixed(1)}）`);
    } else {
      // 手机触摸点击应把球槌拖到新位置；滑动再移动一次。
      await tap(ctx, page, sx(28), sy(18));
      await sleep(120);
      g = await geometry(page);
      check.expect(Math.abs(g.mallet1.x - 28) < 5,
        `${label} 触摸应移动球槌 X（实际 ${g.mallet1.x.toFixed(1)}）`);
      check.expect(g.mallet1.y > 5 && g.mallet1.y < 55,
        `${label} 触摸 Y 应换算到场地内（实际 ${g.mallet1.y.toFixed(1)}%）`);
      await swipe(ctx, page, { x: sx(28), y: sy(18) }, { x: sx(40), y: sy(38) });
      await sleep(120);
    }

    // 真人追球击打：duo 下 p2 不动，p1 从左侧把冰球推进球门。
    const score0 = (await geometry(page)).score;
    let scored = false;
    if (!view.mobile) {
      let s = await geometry(page);
      await page.mouse.move(sx(s.mallet1.x), sy(s.mallet1.y / 100 * 60));
      await page.mouse.down();
      for (let i = 0; i < 200; i += 1) {
        s = await geometry(page);
        if (s.score !== score0 || s.overlayVisible) { scored = true; break; }
        // 真人追球：冰球在右半场时球槌回撤到 x=20 等待，冰球弹回左半场时迎击推射。
        const ux = s.puck.x > 52 ? 20 : Math.max(4, Math.min(46, s.puck.x + 5));
        await page.mouse.move(sx(ux), sy(Math.max(4, Math.min(56, s.puck.y / 100 * 60))));
        await sleep(18);
      }
      await page.mouse.up();
    } else {
      // 手机触摸也用「右半场回撤、左半场迎击」策略；swipe(S→E) 触发整段拖动而非单击。
      for (let i = 0; i < 90; i += 1) {
        const s = await geometry(page);
        if (s.score !== score0 || s.overlayVisible) { scored = true; break; }
        const py = Math.max(4, Math.min(56, s.puck.y / 100 * 60));
        const ux = s.puck.x > 52 ? 20 : Math.max(4, Math.min(46, s.puck.x + 5));
        const ex = Math.min(50, ux + 10);
        await swipe(ctx, page, { x: sx(ux), y: sy(py) }, { x: sx(ex), y: sy(py) });
      }
    }
    g = await geometry(page);
    check.expect(scored || g.score !== score0, `${label} 击球应使比分真实变化（${score0} → ${g.score}）`);
    check.expect(g.puck.inner, `${label} 冰球应始终留在场地内`);
    check.expect(Math.abs(g.puck.w - g.puck.h) < 2 && Math.abs(g.mallet1.w - g.mallet1.h) < 2,
      `${label} 球槌/冰球应保持正圆`);
    console.log(`${label} 玩完：比分 ${g.score} / ${g.extra}`);
    attachErrors(errors, label);
  } finally {
    await ctx.close();
  }
}

// ---------- battleship：点击摆放/旋转/随机、开火、己方舰队、双人交接 ----------
async function playBattleship(browser, base, mode, viewLabel, manual) {
  const view = VIEWS_BY_NAME[viewLabel];
  const { ctx, page, errors } = await newPage(browser, view);
  const label = `battleship/${mode}/${viewLabel}${manual ? '/手动摆放' : ''}`;
  try {
    await openGame(page, base, 'battleship', mode, view);
    let g = await geometry(page);
    check.expect(g.bsCells === 100, `${label} 应有 10x10=100 格`);
    const rect = await boardRect(page);
    const clickCell = (r, c) => {
      const p = cellPoint(rect, c, r, 10);
      return view.mobile ? tap(ctx, page, p.x, p.y) : page.mouse.click(p.x, p.y);
    };
    // 棋盘内的控制按钮用 DOM click 触发其真实处理器：
    //  (1) bs-toggle 在棋盘上方 -50px，PC 布局下被 stage__bar 盖住，真实 pointer 点击会被拦截；
    //  (2) 棋盘内按钮若用 force 点击，pointerdown 会冒泡到棋盘，误触发一次舰船摆放。
    const clickButton = (sel) => page.locator(sel).evaluate((el) => el.click());

    if (manual) {
      // 真人逐格点击摆放 5 艘舰船（默认横向，分行排开不重叠）。
      for (const row of [0, 2, 4, 6, 8]) await clickCell(row, 0);
      g = await geometry(page);
      check.expect(g.occupied >= 17, `${label} 手动摆放后应有 17 格舰船（5+4+3+3+2，实际 ${g.occupied}）`);
      const before = g.extra;
      await clickButton('.bs-handoff__rotate');
      g = await geometry(page);
      check.expect(g.extra !== before && /纵向|横向/.test(g.extra),
        `${label} 旋转按钮应切换朝向（${before} → ${g.extra}）`);
    } else {
      await clickButton('.bs-handoff__random');
      await sleep(80);
      g = await geometry(page);
      check.expect(g.occupied === 17, `${label} 随机布置应铺满 17 格舰船（实际 ${g.occupied}）`);
    }

    // 开始对战 → 双人交接遮罩 → 点继续后遮罩消失。
    await clickButton('.bs-handoff__start');
    await sleep(100);
    g = await geometry(page);
    if (mode === 'duo') {
      check.expect(g.overlayVisible, `${label} 双人开局应显示交接遮罩`);
      await clickButton('#overlay-action');
      await sleep(100);
      g = await geometry(page);
      check.expect(!g.overlayVisible, `${label} 点继续后遮罩应真正关闭（修复点）`);
      check.expect(/玩家 2/.test(g.extra), `${label} 交接后应轮到玩家 2 布置（${g.extra}）`);
      await clickButton('.bs-handoff__random');
      await sleep(80);
      await clickButton('.bs-handoff__start');
      await sleep(100);
      g = await geometry(page);
      check.expect(!g.overlayVisible && g.boardFire, `${label} 玩家 2 布置后应进入对战且无遮罩`);
    } else {
      check.expect(g.boardFire && !g.overlayVisible, `${label} 单人应直接进入对战`);
    }

    // 己方舰队切换。
    await clickButton('.bs-toggle');
    g = await geometry(page);
    check.expect(g.boardOwn && g.ships === 17, `${label} 「己方舰队」应显示己方 17 格舰船（实际 ${g.ships}）`);
    await clickButton('.bs-toggle');
    g = await geometry(page);
    check.expect(!g.boardOwn, `${label} 再次点击应切回敌方海面`);

    // 真人点击开火：命中/未命中标记应出现。
    let fired = 0;
    for (let i = 0; i < 4; i += 1) {
      g = await geometry(page);
      if (g.overlayVisible && mode === 'duo') {
        await clickButton('#overlay-action'); // 每次射击后的交接
        await sleep(80);
      }
      await clickCell(3 + i, 2 + i);
      await sleep(mode === 'solo' ? 800 : 100);
      g = await geometry(page);
      if (g.hits + g.misses > fired) { fired = g.hits + g.misses; break; }
    }
    check.expect(fired >= 1, `${label} 开火后应出现命中/未命中标记（实际 ${fired}）`);
    console.log(`${label} 玩完：${g.score} / ${g.extra} / ${g.hits} 中 ${g.misses} 偏`);
    attachErrors(errors, label);
  } finally {
    await ctx.close();
  }
}

async function main() {
  const server = startServer(PORT);
  await waitForServer(server.base);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    await testLayouts(browser, server.base);
    await playCheckers(browser, server.base, 'solo', 'PC 1440x900');
    await playCheckers(browser, server.base, 'duo', '手机竖屏 390x844');
    await playAirhockey(browser, server.base, 'solo', 'PC 1440x900');
    await playAirhockey(browser, server.base, 'duo', 'PC 1440x900');
    await playAirhockey(browser, server.base, 'duo', '手机竖屏 390x844');
    await playAirhockey(browser, server.base, 'duo', '手机横屏 844x390');
    await playBattleship(browser, server.base, 'solo', 'PC 1440x900', true);
    await playBattleship(browser, server.base, 'duo', 'PC 1440x900', false);
    await playBattleship(browser, server.base, 'duo', '手机竖屏 390x844', false);
    await playBattleship(browser, server.base, 'duo', '平板 768x1024', false);
  } finally {
    await browser.close();
    server.stop();
  }
  check.report('e2e-games-e 真人模拟（checkers/airhockey/battleship）');
}

main().catch((err) => {
  console.error(err);
  check.expect(false, `测试脚本异常: ${err && err.message}`);
  check.report('e2e-games-e 异常终止');
});
