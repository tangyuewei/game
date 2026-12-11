/**
 * TDD 回归测试（RED → GREEN）：
 *  1. 无需手柄的点击类游戏：手柄隐藏 + 棋盘尺寸放大（消除给手柄预留的空白）；
 *  2. 暂停/重新开始按钮不被手柄遮挡（各视口矩形不相交）；
 *  3. 一张图双人游戏（棋类/坦克对战等）竖屏也直接同时玩：无换人按钮、无轮流徽标，
 *     点击棋盘任意位置都能按内部回合落子（玩家身份由棋子区分）。
 *
 * 运行：node tests/e2e-padless-live.mjs
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8769;
const BASE = `http://127.0.0.1:${PORT}/`;

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', ROOT], {
  stdio: 'ignore',
});

async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(BASE);
      if (res.ok) return;
    } catch {
      // 服务未就绪
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('本地静态服务启动超时');
}

const problems = [];
let checks = 0;
let browser;

function expect(cond, msg) {
  checks += 1;
  if (!cond) problems.push(msg);
}

async function openGame(page, id, mode = 'duo', viewport) {
  if (viewport) await page.setViewportSize(viewport);
  await page.goto(`${BASE}#/${id}/${mode}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction((target) => {
    const board = document.getElementById('board');
    return board && board.children.length > 0
      && (board.classList.contains(`board--${target}`) || board.classList.contains('falling-duo'));
  }, id, { timeout: 5000 });
  await page.waitForTimeout(90);
}

// 手柄隐藏的点击/棋盘类游戏（靠棋盘操作，无需方向手柄）
const PADLESS = ['minefield', 'match', 'tictactoe', 'connectfour', 'gomoku', 'reversi',
  'checkers', 'battleship'];
// 一张图双人游戏：竖屏也应直接同时玩
const LIVE_BOARD = ['gomoku', 'tictactoe', 'connectfour', 'reversi', 'checkers', 'tank'];

async function measure(page) {
  return page.evaluate(() => {
    const rect = (el) => {
      if (!el || el.hidden || getComputedStyle(el).display === 'none') return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const intersects = (a, b) => !!a && !!b
      && !(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y);
    const pad = document.getElementById('pad');
    const p1 = document.querySelector('.pad__side--p1');
    const p2 = document.querySelector('.pad__side--p2');
    const restart = document.querySelector('[data-act="restart"]');
    const pause = document.querySelector('[data-act="pause"]');
    const padVis = !!pad && !pad.hidden && getComputedStyle(pad).display !== 'none';
    const p1r = padVis ? rect(p1) : null;
    const p2r = padVis ? rect(p2) : null;
    return {
      board: rect(document.getElementById('board')),
      padVisible: padVis,
      pad: rect(pad),
      p1: p1r,
      p2: p2r,
      restart: rect(restart),
      pause: rect(pause),
      overlapRestart: intersects(rect(restart), p1r) || intersects(rect(restart), p2r),
      overlapPause: intersects(rect(pause), p1r) || intersects(rect(pause), p2r),
      badge: (() => {
        const b = document.getElementById('turn-badge');
        return b && !b.hidden ? b.textContent : '';
      })(),
      swap: (() => {
        const s = document.getElementById('btn-swap');
        return !!s && !s.hidden;
      })(),
      vh: window.innerHeight,
      vw: window.innerWidth,
    };
  });
}

async function main() {
  await waitForServer();
  browser = await chromium.launch({ channel: 'chrome', headless: true });

  const views = [
    { w: 390, h: 844, label: '竖屏' },
    { w: 844, h: 390, label: '横屏' },
  ];
  const c = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  const p = await c.newPage();
  p.on('pageerror', (err) => problems.push(`页面脚本错误: ${err.message}`));

  // ===== 1) 无需手柄的游戏：手柄隐藏 + 棋盘放大 =====
  for (const vp of views) {
    for (const id of PADLESS) {
      await openGame(p, id, 'duo', { width: vp.w, height: vp.h });
      const m = await measure(p);
      expect(!m.padVisible, `${vp.label} ${id}: 点击类游戏应隐藏手柄`);
      expect(!!m.board && m.board.w > 0 && m.board.h > 0,
        `${vp.label} ${id}: 棋盘应有可玩尺寸`);
      // 记忆配对自身用 min(80vw,420px) 的网格布局，属设计约束，不纳入满宽断言。
      if (vp.label === '竖屏' && id !== 'match') {
        expect(m.board.w >= vp.w - 40,
          `${vp.label} ${id}: 手柄隐藏后棋盘应接近满宽（实际 ${Math.round(m.board.w)}px / ${vp.w}px）`);
      }
    }
  }

  // ===== 2) 暂停/重新开始按钮不被手柄遮挡 =====
  const PAD_GAMES = ['crawl', 'merge', 'falling', 'paddle', 'tank', 'snakeduel', 'airhockey', 'pong'];
  for (const vp of views) {
    for (const id of PAD_GAMES) {
      await openGame(p, id, 'duo', { width: vp.w, height: vp.h });
      const m = await measure(p);
      if (m.padVisible) {
        expect(!m.overlapRestart, `${vp.label} ${id}: 手柄不应遮挡「重新开始」按钮`);
        expect(!m.overlapPause, `${vp.label} ${id}: 手柄不应遮挡「暂停」按钮`);
        expect(m.restart && m.restart.y + m.restart.h <= m.vh,
          `${vp.label} ${id}: 「重新开始」按钮应在视口内`);
      }
    }
  }

  // ===== 3) 一张图双人：竖屏也直接同时玩，无换人/轮流 =====
  for (const id of LIVE_BOARD) {
    await openGame(p, id, 'duo', { width: 390, height: 844 });
    const m = await measure(p);
    expect(!m.swap, `竖屏 ${id}: 一张图双人不应显示「换人」按钮`);
    expect(!m.badge.includes('轮流') && !m.badge.includes('当前玩家'),
      `竖屏 ${id}: 一张图双人不应显示轮流徽标，实际 "${m.badge}"`);
  }

  // 棋盘类：点击棋盘任意位置都能按内部回合落子，自动交替玩家
  const BOARD_SEL = {
    gomoku: { cell: '.gmk-cell', stone: '.gmk-stone' },
    tictactoe: { cell: '.ttt-cell', stone: '.ttt-cell.is-x, .ttt-cell.is-o' },
    reversi: { cell: '.reversi-cell', stone: '.reversi-cell--black, .reversi-cell--white' },
    checkers: { cell: '.checkers-cell', stone: '.checkers-cell:not([aria-label*="空位"])' },
  };
  for (const id of Object.keys(BOARD_SEL)) {
    await openGame(p, id, 'duo', { width: 390, height: 844 });
    const sel = BOARD_SEL[id];
    const count = await p.locator(sel.cell).count();
    expect(count > 1, `${id}: 棋盘应有可点击格子`);
    if (count > 1) {
      await p.locator(sel.cell).first().click({ force: true });
      await p.waitForTimeout(120);
      await p.locator(sel.cell).nth(count - 1).click({ force: true });
      await p.waitForTimeout(120);
      const stones = await p.evaluate((selector) => document.querySelectorAll(selector).length, sel.stone);
      expect(stones >= 2,
        `${id}: 连续点击两处应自动交替落子（无需换人），实际棋子数=${stones}`);
    }
  }

  // 坦克：竖屏双人两辆坦克同时在场（不是轮流各玩一局）
  await openGame(p, 'tank', 'duo', { width: 390, height: 844 });
  const tank = await p.evaluate(() => ({
    units: document.querySelectorAll('.tank-unit').length,
    badge: (() => { const b = document.getElementById('turn-badge'); return b && !b.hidden ? b.textContent : ''; })(),
  }));
  expect(tank.units === 2, `竖屏坦克双人应同屏两辆坦克，实际 ${tank.units}`);
  expect(!tank.badge.includes('轮流'), `竖屏坦克不应显示轮流徽标，实际 "${tank.badge}"`);

  await browser.close();
  browser = null;
}

try {
  await main();
} catch (err) {
  problems.push(`测试执行异常: ${err.stack || err.message}`);
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}

console.log(`\n手柄隐藏/按钮遮挡/一张图同玩检查：${checks} 项断言，问题 ${problems.length} 项`);
if (problems.length) {
  for (const item of problems) console.log(`  ✗ ${item}`);
  process.exitCode = 1;
} else {
  console.log('  ✓ 点击类隐藏手柄并放大棋盘、按钮不被遮挡、一张图双人竖屏同玩均正常');
}
