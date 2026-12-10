/**
 * 手柄布局回归测试：手柄显示随屏幕比例调整，绝不遮挡游戏界面。
 *
 * 判定标准（真实浏览器矩形测量）：
 *  1. 需要触控手柄的游戏，手柄必须可见；
 *  2. 手柄矩形与棋盘矩形不相交（不遮挡）；
 *  3. 手柄完整落在视口内（不用滚动就能操作）；
 *  4. 棋盘完整落在视口内（不被手柄挤出屏幕）；
 *  5. 手柄按钮触控尺寸 ≥ 40px。
 *
 * 覆盖竖屏标准/小屏、横屏大屏/小屏四种比例 × snakeduel/falling/paddle。
 * 运行：node tests/e2e-pad-layout.mjs
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8768;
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
      // 服务尚未就绪
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('本地静态服务启动超时');
}

const VIEWPORTS = [
  { w: 390, h: 844, label: '竖屏标准' },
  { w: 360, h: 640, label: '竖屏小屏' },
  { w: 844, h: 390, label: '横屏大屏' },
  { w: 667, h: 375, label: '横屏小屏' },
];
const GAMES = ['snakeduel', 'falling', 'paddle'];

const problems = [];
let checks = 0;
let browser;

function expect(cond, msg) {
  checks += 1;
  if (!cond) problems.push(msg);
}

function intersects(a, b) {
  if (!a || !b) return false;
  return !(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y);
}

function withinViewport(r, h) {
  return Boolean(r) && r.y >= -1 && r.bottom <= h + 1;
}

function measure(page) {
  return page.evaluate(() => {
    const rect = (target) => {
      const el = typeof target === 'string' ? document.querySelector(target) : target;
      if (!el || el.hidden || getComputedStyle(el).display === 'none') return null;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      return {
        x: Math.round(r.x), y: Math.round(r.y),
        w: Math.round(r.width), h: Math.round(r.height),
        right: Math.round(r.right), bottom: Math.round(r.bottom),
      };
    };
    const pad = document.getElementById('pad');
    // 横屏手柄用 display:contents 分列棋盘两侧，pad 容器本身无矩形；
    // 逐个测量可见的 pad__side 才能反映真实显示位置。
    const padSides = !pad || pad.hidden
      ? []
      : [...pad.querySelectorAll('.pad__side:not([hidden])')]
        .map(rect)
        .filter(Boolean);
    const buttons = [...document.querySelectorAll('.pad__side:not([hidden]) button')]
      .map((el) => {
        const r = el.getBoundingClientRect();
        return Math.round(Math.min(r.width, r.height));
      });
    return {
      board: rect('#board'),
      pads: padSides,
      back: rect('#btn-back'),
      minBtn: buttons.length ? Math.min(...buttons) : 0,
      vh: window.innerHeight,
    };
  });
}

async function openGame(page, id) {
  await page.goto(`${BASE}#/${id}/duo`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction((target) => {
    const board = document.getElementById('board');
    return board && board.children.length > 0
      && (board.classList.contains(`board--${target}`) || board.classList.contains('falling-duo'));
  }, id, { timeout: 5000 });
  await page.waitForTimeout(120);
}

(async () => {
  await waitForServer();
  browser = await chromium.launch({ channel: 'chrome', headless: true });

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.w, height: vp.h },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    for (const id of GAMES) {
      await openGame(page, id);
      const d = await measure(page);
      const tag = `${vp.label}(${vp.w}x${vp.h}) ${id}`;
      expect(d.pads.length > 0, `${tag}: 手柄应可见`);
      d.pads.forEach((side, idx) => {
        expect(!intersects(d.board, side),
          `${tag}: 手柄${idx + 1}遮挡棋盘 board=${JSON.stringify(d.board)} side=${JSON.stringify(side)}`);
        expect(withinViewport(side, vp.h),
          `${tag}: 手柄${idx + 1}应完整在视口内 side=${JSON.stringify(side)}`);
      });
      expect(Boolean(d.board) && d.board.h >= 120,
        `${tag}: 棋盘应有可玩高度（≥120px），实际 ${d.board ? d.board.h : '无棋盘'}`);
      if (vp.w > vp.h) {
        expect(withinViewport(d.board, vp.h),
          `${tag}: 横屏棋盘应完整在视口内 board=${JSON.stringify(d.board)}`);
      }
      expect(d.minBtn >= 40, `${tag}: 手柄按钮应 ≥40px，实际 ${d.minBtn}px`);
      expect(Boolean(d.back) && d.back.h <= 48,
        `${tag}: 返回按钮不应换行成多行，实际高度 ${d.back ? d.back.h : '无'}`);
    }
    await context.close();
  }
})().finally(async () => {
  if (browser) await browser.close();
  server.kill();
  if (problems.length) {
    console.log(`\n[RED] 手柄布局测试失败：${problems.length}/${checks} 项\n`);
    problems.forEach((p, i) => console.log(`${String(i + 1).padStart(2)}. ${p}`));
    process.exitCode = 1;
  } else {
    console.log(`[GREEN] 手柄布局测试全部通过：${checks}/${checks}`);
  }
});
