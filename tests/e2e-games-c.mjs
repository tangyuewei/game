/**
 * 棋类三款（井字棋 / 四子棋 / 五子棋）真人模拟玩一遍验证。
 *
 * 覆盖：
 *  1) 3 款 × solo/duo × 8 种分辨率：真实加载 + measureLayout + checkCommonLayout + 专属几何；
 *  2) PC 鼠标 click / 手机真实 CDP touch：真实落子、AI 应手、重力堆叠、胜负判定、不可覆盖；
 *  3) 收集 pageerror，断言 DOM/HUD/overlay 真实变化。
 *
 * 运行：node tests/e2e-games-c.mjs   （端口 8823）
 */
import { chromium } from 'playwright-core';
import {
  Checker, VIEWS, startServer, waitForServer, openGame, newContext,
  tap, measureLayout, checkCommonLayout,
} from './helpers/browser.mjs';

const PORT = 8823;
const { base, stop } = startServer(PORT);
const c = new Checker();
let browser;

/* ---------------- 通用工具 ---------------- */

async function boardBox(page) {
  return page.evaluate(() => {
    const r = document.getElementById('board').getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
}

async function tapElement(ctx, page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`元素不可见: ${selector}`);
  await tap(ctx, page, box.x + box.width / 2, box.y + box.height / 2);
}

async function clickAt(page, x, y, useTap, ctx) {
  if (useTap) await tap(ctx, page, x, y);
  else await page.mouse.click(x, y);
}

function checkLayout(c, m, label) {
  // 通用检查（棋盘内部溢出改由下面按 10px 容差判定）
  checkCommonLayout(c, m, label, { allowBoardOverflow: true });
  // 棋盘内部 2~8px 动画溢出不算问题，>10px 才算真问题。
  const ow = m.boardScroll.w - m.boardScroll.cw;
  const oh = m.boardScroll.h - m.boardScroll.ch;
  c.expect(ow <= 10 && oh <= 10,
    `${label}: 棋盘内部溢出超过 10px（scroll ${m.boardScroll.w}x${m.boardScroll.h} / client ${m.boardScroll.cw}x${m.boardScroll.ch}）`);
}

/* ---------------- 井字棋 ---------------- */

async function tttGeometry(page) {
  return page.evaluate(() => {
    const board = document.getElementById('board');
    const br = board.getBoundingClientRect();
    const cells = [...board.querySelectorAll('.ttt-cell')].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        idx: Number(el.dataset.index),
        x: r.left - br.left, y: r.top - br.top, w: r.width, h: r.height,
        fontPx: parseFloat(getComputedStyle(el.querySelector('.ttt-cell__mark')).fontSize),
      };
    });
    return { board: { w: br.width, h: br.height }, cells };
  });
}

function checkTttGeometry(g, label) {
  c.expect(g.cells.length === 9, `${label}: 应有 9 个格子（实际 ${g.cells.length}）`);
  // CSS grid 有 padding/gap，用格子间距推算期望位置，而非假设从棋盘左上角 0 开始。
  const byIndex = (i) => g.cells.find((cell) => cell.idx === i);
  const stepX = (byIndex(1).x - byIndex(0).x);
  const stepY = (byIndex(3).y - byIndex(0).y);
  const originX = byIndex(0).x;
  const originY = byIndex(0).y;
  for (const cell of g.cells) {
    const er = Math.floor(cell.idx / 3);
    const ec = cell.idx % 3;
    const expectX = originX + ec * stepX;
    const expectY = originY + er * stepY;
    c.expect(Math.abs(cell.x - expectX) <= 3 && Math.abs(cell.y - expectY) <= 3,
      `${label}: 格子 ${cell.idx} 应对齐 3x3 网格（实际 ${cell.x.toFixed(1)},${cell.y.toFixed(1)} / 期望 ${expectX.toFixed(1)},${expectY.toFixed(1)}）`);
    c.expect(cell.w >= 40 && cell.h >= 40, `${label}: 格子 ${cell.idx} 应足够大可点（${cell.w.toFixed(1)}x${cell.h.toFixed(1)}）`);
    c.expect(cell.fontPx >= 28, `${label}: 棋子字号应清晰可读（实际 ${cell.fontPx}px）`);
  }
}

async function tttClick(page, idx, useTap, ctx) {
  if (useTap) {
    await tapElement(ctx, page, `.ttt-cell[data-index="${idx}"]`);
  } else {
    await page.locator(`.ttt-cell[data-index="${idx}"]`).click();
  }
}

async function tttState(page) {
  return page.evaluate(() => ({
    marks: [...document.querySelectorAll('.ttt-cell')].map((cell) => ({
      mark: cell.querySelector('.ttt-cell__mark').textContent,
      x: cell.classList.contains('is-x'),
      o: cell.classList.contains('is-o'),
      win: cell.classList.contains('is-win'),
    })),
    overlay: !document.getElementById('overlay').hidden,
    title: document.getElementById('overlay-title').textContent,
    extra: document.getElementById('hud-extra').textContent,
    score: document.getElementById('hud-score').textContent,
    status: document.getElementById('hud-status').textContent,
  }));
}

async function playTttGame(page, ctx, useTap, mode) {
  const seq = [0, 4, 2, 6, 1, 3, 5, 7, 8];
  let moves = 0;
  for (const idx of seq) {
    const before = await tttState(page);
    if (before.overlay) break;
    const occupied = before.marks[idx].mark !== '';
    if (occupied) continue;
    await tttClick(page, idx, useTap, ctx);
    moves += 1;
    await page.waitForTimeout(40);
    let after = await tttState(page);
    // 校验刚落的 X（solo）或 X/O（duo）真的出现
    const expectMark = mode === 'solo' ? '✕' : (moves % 2 === 1 ? '✕' : '○');
    c.expect(after.marks[idx].mark === expectMark,
      `${mode} 井字棋[${useTap ? '触摸' : '鼠标'}]: 第 ${moves} 手应在格 ${idx} 显示 ${expectMark}（实际 ${after.marks[idx].mark || '空'}）`);
    if (mode === 'solo' && !after.overlay) {
      // 等 AI 应手（AI_DELAY=260ms）
      await page.waitForTimeout(420);
      after = await tttState(page);
      const oCount = after.marks.filter((m) => m.mark === '○').length;
      c.expect(oCount >= 1, `${mode} 井字棋[${useTap ? '触摸' : '鼠标'}]: AI 应手后应至少有一个 ○（实际 ${oCount}）`);
    }
    if (after.overlay) break;
  }
  const final = await tttState(page);
  c.expect(final.overlay, `井字棋 ${mode}[${useTap ? '触摸' : '鼠标'}]: 走完一局应弹出胜负/平局浮层（title=${final.title}）`);
  const wins = final.marks.filter((m) => m.win).length;
  if (final.title.includes('获胜') || final.title.includes('你赢') || final.title.includes('AI')) {
    c.expect(wins === 3, `井字棋 ${mode}: 获胜时恰好 3 格高亮（实际 ${wins}）`);
  }
  // 不可覆盖：浮层打开时点击已落子格不应改变标记
  test: {
    const before = await tttState(page);
    const occupiedIdx = before.marks.findIndex((m) => m.mark !== '');
    if (occupiedIdx >= 0 && !before.overlay) {
      await tttClick(page, occupiedIdx, useTap, ctx);
      const after = await tttState(page);
      c.expect(after.marks[occupiedIdx].mark === before.marks[occupiedIdx].mark,
        '井字棋: 已落子格不可被覆盖');
    }
  }
  return final;
}

/* ---------------- 四子棋 ---------------- */

async function cfGeometry(page) {
  return page.evaluate(() => {
    const board = document.getElementById('board');
    const br = board.getBoundingClientRect();
    const cells = [...board.querySelectorAll('.cf-cell')].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        c: Number(el.dataset.col),
        r: Number(el.style.getPropertyValue('--r')),
        x: r.left - br.left, y: r.top - br.top, w: r.width, h: r.height,
      };
    });
    return { board: { w: br.width, h: br.height }, cells };
  });
}

function checkCfGeometry(g, label) {
  c.expect(g.cells.length === 42, `${label}: 应有 42 个格子（7x6，实际 ${g.cells.length}）`);
  // CSS grid 有 padding/gap：以 (r0,c0) 为原点、相邻格间距为步长推算网格。
  const at = (r, col) => g.cells.find((cell) => cell.r === r && cell.c === col);
  const origin = at(0, 0);
  const stepX = at(0, 1).x - origin.x;
  const stepY = at(1, 0).y - origin.y;
  for (const cell of g.cells) {
    const expectX = origin.x + cell.c * stepX;
    const expectY = origin.y + cell.r * stepY;
    c.expect(Math.abs(cell.x - expectX) <= 3 && Math.abs(cell.y - expectY) <= 3,
      `${label}: 格子(r${cell.r},c${cell.c}) 应对齐 7x6 网格（实际 ${cell.x.toFixed(1)},${cell.y.toFixed(1)} / 期望 ${expectX.toFixed(1)},${expectY.toFixed(1)}）`);
    c.expect(cell.w >= 14 && cell.h >= 14, `${label}: 格子应足够大（${cell.w.toFixed(1)}x${cell.h.toFixed(1)}）`);
  }
}

async function cfColClick(page, col, useTap, ctx) {
  const cell = page.locator(`.cf-cell[data-col="${col}"]`).last(); // 底行
  if (useTap) await tapElement(ctx, page, `.cf-cell[data-col="${col}"]:nth-last-child(1)`);
  else await cell.click();
}

async function cfClickByCoord(page, col, useTap, ctx) {
  // 真人点击底部行的列中心
  const b = await boardBox(page);
  const x = b.x + (col + 0.5) / 7 * b.w;
  const y = b.y + (5 + 0.5) / 6 * b.h;
  await clickAt(page, x, y, useTap, ctx);
}

async function cfState(page) {
  return page.evaluate(() => {
    const rows = [];
    for (let r = 0; r < 6; r += 1) {
      const row = [];
      for (let col = 0; col < 7; col += 1) {
        const el = document.querySelector(`.cf-cell[data-col="${col}"][style*="--r: ${r}"]`);
        row.push(el ? (el.classList.contains('is-p1') ? 1 : el.classList.contains('is-p2') ? 2 : 0) : -1);
      }
      rows.push(row);
    }
    return {
      rows,
      pieces: rows.flat().filter((v) => v === 1 || v === 2).length,
      overlay: !document.getElementById('overlay').hidden,
      title: document.getElementById('overlay-title').textContent,
      extra: document.getElementById('hud-extra').textContent,
      winning: document.querySelectorAll('.cf-cell.is-winning').length,
    };
  });
}

async function playCfGame(page, ctx, useTap, mode) {
  const seq = [0, 1, 0, 1, 0, 1, 0, 2, 3, 2, 3, 2, 3, 4, 5, 4, 5, 4, 5, 6, 2, 3, 4, 5, 1, 2, 3, 4];
  let moves = 0;
  for (const col of seq) {
    const before = await cfState(page);
    if (before.overlay) break;
    await cfClickByCoord(page, col, useTap, ctx);
    moves += 1;
    await page.waitForTimeout(50);
    let after = await cfState(page);
    // 验证重力：落子后该列最低空行应被填充，且下方所有行都有棋子
    const filled = [];
    for (let r = 5; r >= 0; r -= 1) if (after.rows[r][col] !== 0) filled.push(r);
    c.expect(filled.length >= 1, `四子棋 ${mode}[${useTap ? '触摸' : '鼠标'}]: 第 ${moves} 手列 ${col} 应有棋子落下`);
    for (let i = 1; i < filled.length; i += 1) {
      c.expect(filled[i] === filled[i - 1] - 1, `四子棋列 ${col} 棋子应连续堆叠（行 ${JSON.stringify(filled)}）`);
    }
    if (mode === 'solo' && !after.overlay) {
      await page.waitForTimeout(430); // AI_DELAY=280ms
      after = await cfState(page);
      c.expect(after.pieces > before.pieces + 1,
        `四子棋 solo: AI 应手后棋子数应增加 2（${before.pieces} → ${after.pieces}）`);
    }
    if (after.overlay) break;
  }
  const final = await cfState(page);
  c.expect(final.overlay, `四子棋 ${mode}[${useTap ? '触摸' : '鼠标'}]: 多手后应弹出胜负/平局浮层（title=${final.title}）`);
  if (final.title.includes('获胜') || final.title.includes('你赢')) {
    c.expect(final.winning >= 4, `四子棋获胜时应至少 4 格高亮（实际 ${final.winning}）`);
  }
  return final;
}

/* ---------------- 五子棋 ---------------- */

async function gomokuGeom(page) {
  return page.evaluate(() => {
    const board = document.getElementById('board');
    const br = board.getBoundingClientRect();
    const grid = board.querySelector('.gmk-grid');
    const cells = [...board.querySelectorAll('.gmk-cell')].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left - br.left, y: r.top - br.top, w: r.width, h: r.height };
    });
    const cursor = board.querySelector('.gmk-cursor:not([hidden])');
    const cr = cursor && cursor.getBoundingClientRect();
    return {
      board: { w: br.width, h: br.height },
      grid: !!grid,
      cells,
      cursor: cr ? { w: cr.width, h: cr.height, x: cr.left - br.left, y: cr.top - br.top } : null,
    };
  });
}

function checkGomokuGeom(g, label) {
  c.expect(g.grid, `${label}: 应有 .gmk-grid`);
  c.expect(g.cells.length === 169, `${label}: 应有 169 个交叉点（13x13，实际 ${g.cells.length}）`);
  const cellW = g.board.w / 13;
  const cellH = g.board.h / 13;
  c.expect(cellW >= 12 && cellH >= 12, `${label}: 格子应足够大可点（${cellW.toFixed(1)}x${cellH.toFixed(1)}）`);
  for (let i = 0; i < g.cells.length; i += 1) {
    const r = Math.floor(i / 13);
    const col = i % 13;
    const cell = g.cells[i];
    c.expect(Math.abs(cell.x - col * cellW) <= 3 && Math.abs(cell.y - r * cellH) <= 3,
      `${label}: 交叉点(${r},${col}) 应对齐 13x13 网格（实际 ${cell.x.toFixed(1)},${cell.y.toFixed(1)}）`);
    c.expect(Math.abs(cell.w - cellW) <= 3 && Math.abs(cell.h - cellH) <= 3,
      `${label}: 交叉点(${r},${col}) 尺寸应约为一格（${cell.w.toFixed(1)}x${cell.h.toFixed(1)} / 格 ${cellW.toFixed(1)}x${cellH.toFixed(1)}）`);
  }
  // 光标环应约为一个交叉点大小，不能覆盖整个棋盘
  if (g.cursor) {
    c.expect(g.cursor.w <= cellW * 2 && g.cursor.h <= cellH * 2,
      `${label}: 光标环应约为一个格子大小（实际 ${g.cursor.w.toFixed(1)}x${g.cursor.h.toFixed(1)} / 格 ${cellW.toFixed(1)}x${cellH.toFixed(1)}）`);
  }
}

async function gmkClick(page, r, col, useTap, ctx) {
  const b = await boardBox(page);
  const x = b.x + (col + 0.5) / 13 * b.w;
  const y = b.y + (r + 0.5) / 13 * b.h;
  await clickAt(page, x, y, useTap, ctx);
}

async function gmkState(page) {
  return page.evaluate(() => ({
    stones: [...document.querySelectorAll('.gmk-stone')].map((s) => ({
      p: s.classList.contains('gmk-stone--1') ? 1 : s.classList.contains('gmk-stone--2') ? 2 : 0,
      cell: (() => {
        const cell = s.parentElement;
        const all = [...document.querySelectorAll('.gmk-cell')];
        return all.indexOf(cell);
      })(),
    })),
    overlay: !document.getElementById('overlay').hidden,
    title: document.getElementById('overlay-title').textContent,
    extra: document.getElementById('hud-extra').textContent,
  }));
}

async function playGomokuMoves(page, ctx, useTap, mode, count) {
  // 沿中心附近落子，避免 AI 太快结束；验证棋子交替、不重复。
  // AI 落点不确定，动态选一个仍为空的交叉点，避免撞到 AI 已占的位置。
  const spots = [[6, 6], [6, 7], [7, 6], [7, 7], [6, 5], [5, 6], [5, 5], [7, 5], [5, 7], [8, 8], [4, 4], [8, 4]];
  for (let i = 0; i < count; i += 1) {
    const before = await gmkState(page);
    if (before.overlay) break;
    const occupied = new Set(before.stones.map((s) => s.cell));
    const spot = spots.find(([r, col]) => !occupied.has(r * 13 + col)) || [6 + (i % 3), 5 + (i % 5)];
    const [r, col] = spot;
    await gmkClick(page, r, col, useTap, ctx);
    await page.waitForTimeout(50);
    let after = await gmkState(page);
    c.expect(after.stones.length > before.stones.length,
      `五子棋 ${mode}[${useTap ? '触摸' : '鼠标'}]: 第 ${i + 1} 手应新增棋子（${before.stones.length} → ${after.stones.length}）`);
    const idx = r * 13 + col;
    const placed = after.stones.find((s) => s.cell === idx);
    c.expect(!!placed, `五子棋: 第 ${i + 1} 手应在 (${r},${col}) 落子`);
    if (mode === 'solo') {
      await page.waitForTimeout(430); // AI_DELAY=260ms
      after = await gmkState(page);
      c.expect(after.stones.length >= before.stones.length + 2,
        `五子棋 solo: AI 应手后应新增 2 枚棋子（${before.stones.length} → ${after.stones.length}）`);
    } else {
      const expectedPlayer = (i % 2) + 1;
      c.expect(placed && placed.p === expectedPlayer,
        `五子棋 duo: 第 ${i + 1} 手应为玩家 ${expectedPlayer}（实际 ${placed && placed.p}）`);
    }
  }
  // 不可重复落子：第二次点击同一格不应新增棋子
  const before = await gmkState(page);
  if (!before.overlay) {
    await gmkClick(page, 0, 0, useTap, ctx);
    await page.waitForTimeout(50);
    if (mode === 'solo') await page.waitForTimeout(430);
    const after = await gmkState(page);
    await gmkClick(page, 0, 0, useTap, ctx);
    await page.waitForTimeout(50);
    if (mode === 'solo') await page.waitForTimeout(430);
    const after2 = await gmkState(page);
    c.expect(after2.stones.length === after.stones.length,
      '五子棋: 同一交叉点重复点击不应新增棋子');
  }
  return gmkState(page);
}

/* ---------------- 主流程 ---------------- */

async function layoutSweep(id, geomFn, checkFn) {
  for (const mode of ['solo', 'duo']) {
    for (const v of VIEWS) {
      const ctx = await newContext(browser, v);
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(e.message));
      const label = `${id}/${mode} ${v.label}`;
      try {
        await openGame(page, base, id, mode, v);
        const m = await measureLayout(page);
        checkLayout(c, m, label);
        const g = await geomFn(page);
        checkFn(g, label);
        c.expect(errs.length === 0, `${label}: 脚本错误 ${errs.join('; ')}`);
      } catch (err) {
        c.problems.push(`${label}: 异常 ${err.message}`);
      } finally {
        await ctx.close();
      }
    }
  }
}

async function interaction(id, mode, useTap, v, playFn, label) {
  const ctx = await newContext(browser, v);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  try {
    await openGame(page, base, id, mode, v);
    await playFn(page, ctx, useTap, mode);
    c.expect(errs.length === 0, `${label}: 脚本错误 ${errs.join('; ')}`);
  } catch (err) {
    c.problems.push(`${label}: 异常 ${err.message}`);
  } finally {
    await ctx.close();
  }
}

async function main() {
  await waitForServer(base);
  browser = await chromium.launch({ channel: 'chrome', headless: true });

  // ===== 1) 布局 + 专属几何：3 款 × 2 模式 × 8 分辨率 =====
  await layoutSweep('tictactoe', tttGeometry, checkTttGeometry);
  await layoutSweep('connectfour', cfGeometry, checkCfGeometry);
  await layoutSweep('gomoku', gomokuGeom, checkGomokuGeom);

  // ===== 2) 关键交互：PC 鼠标 + 手机触摸 =====
  const pc = VIEWS[0];    // 1440x900
  const phone = VIEWS[2]; // 390x844

  await interaction('tictactoe', 'solo', false, pc, playTttGame, '井字棋 solo PC鼠标');
  await interaction('tictactoe', 'solo', true, phone, playTttGame, '井字棋 solo 手机触摸');
  await interaction('tictactoe', 'duo', false, pc, playTttGame, '井字棋 duo PC鼠标');
  await interaction('tictactoe', 'duo', true, phone, playTttGame, '井字棋 duo 手机触摸');

  await interaction('connectfour', 'solo', false, pc, playCfGame, '四子棋 solo PC鼠标');
  await interaction('connectfour', 'solo', true, phone, playCfGame, '四子棋 solo 手机触摸');
  await interaction('connectfour', 'duo', false, pc, playCfGame, '四子棋 duo PC鼠标');
  await interaction('connectfour', 'duo', true, phone, playCfGame, '四子棋 duo 手机触摸');

  await interaction('gomoku', 'solo', false, pc, (p, ctx, tapIt, mode) => playGomokuMoves(p, ctx, tapIt, mode, 4), '五子棋 solo PC鼠标');
  await interaction('gomoku', 'solo', true, phone, (p, ctx, tapIt, mode) => playGomokuMoves(p, ctx, tapIt, mode, 4), '五子棋 solo 手机触摸');
  await interaction('gomoku', 'duo', false, pc, (p, ctx, tapIt, mode) => playGomokuMoves(p, ctx, tapIt, mode, 6), '五子棋 duo PC鼠标');
  await interaction('gomoku', 'duo', true, phone, (p, ctx, tapIt, mode) => playGomokuMoves(p, ctx, tapIt, mode, 6), '五子棋 duo 手机触摸');

  await browser.close();
  browser = null;
}

try { await main(); }
catch (err) { c.problems.push(`测试异常: ${err.stack || err.message}`); }
finally { if (browser) await browser.close().catch(() => {}); stop(); }
c.report('棋类三款真人模拟（PC 鼠标 + 手机触摸 × 8 分辨率）');
