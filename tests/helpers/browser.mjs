/**
 * 真人模拟浏览器测试共享工具。
 * 提供：静态服务、多分辨率视口、真实键盘/触摸/滑动输入、通用几何检查。
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** 覆盖 PC + 手机竖屏（小/中/大）+ 手机横屏 + 平板。 */
export const VIEWS = [
  { label: 'PC 1440x900', w: 1440, h: 900, mobile: false },
  { label: 'PC 1024x700', w: 1024, h: 700, mobile: false },
  { label: '手机竖屏 390x844', w: 390, h: 844, mobile: true },
  { label: '手机竖屏 360x640', w: 360, h: 640, mobile: true },
  { label: '手机竖屏 320x568', w: 320, h: 568, mobile: true },
  { label: '手机横屏 844x390', w: 844, h: 390, mobile: true },
  { label: '手机横屏 667x375', w: 667, h: 375, mobile: true },
  { label: '平板 768x1024', w: 768, h: 1024, mobile: true },
];

export class Checker {
  constructor() { this.problems = []; this.checks = 0; }
  expect(cond, msg) { this.checks += 1; if (!cond) this.problems.push(msg); }
  report(title) {
    console.log(`\n${title}：${this.checks} 项断言，问题 ${this.problems.length} 项`);
    if (this.problems.length) for (const p of this.problems) console.log(`  ✗ ${p}`);
    else console.log('  ✓ 全部通过');
    if (this.problems.length) process.exitCode = 1;
  }
}

export function startServer(port) {
  const base = `http://127.0.0.1:${port}/`;
  const server = spawn('python3', ['-m', 'http.server', String(port), '--directory', ROOT], { stdio: 'ignore' });
  return { base, server, stop: () => server.kill('SIGTERM') };
}

export async function waitForServer(base) {
  for (let i = 0; i < 80; i += 1) {
    try { if ((await fetch(base)).ok) return; } catch { /* 等待启动 */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('本地静态服务启动超时');
}

export async function openGame(page, base, id, mode, v, waitFor = null) {
  await page.setViewportSize({ width: v.w, height: v.h });
  await page.goto(`${base}#/${id}/${mode}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction((gameId) => {
    const board = document.getElementById('board');
    return board && board.children.length > 0
      && (board.classList.contains(`board--${gameId}`)
        || (gameId === 'falling' && board.classList.contains('falling-duo')));
  }, id, { timeout: 6000 });
  if (waitFor) await page.waitForFunction(waitFor, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(80);
}

/** 真实按键（持续按下一段时间），返回按下前后读取状态的机会由调用方负责。 */
export async function holdKey(page, key, ms = 350) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

/** 真实 CDP touch 点击。 */
export async function tap(ctx, page, x, y) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** 真实 CDP touch 滑动。 */
export async function swipe(ctx, page, from, to) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to.x, y: to.y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

export function newContext(browser, v) {
  return browser.newContext({
    viewport: { width: v.w, height: v.h },
    isMobile: v.mobile,
    hasTouch: v.mobile,
    deviceScaleFactor: v.mobile ? 2 : 1,
  });
}

/**
 * 通用布局检查：棋盘可见、尺寸合理、完整落在视口内、控制按钮不被手柄遮挡。
 * 返回测量数据供专项断言使用。
 */
export async function measureLayout(page) {
  return page.evaluate(() => {
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const visible = (el) => !!el && !el.hidden && getComputedStyle(el).display !== 'none';
    const board = document.getElementById('board');
    const br = rect(board);
    const pad = document.getElementById('pad');
    const padVisible = visible(pad);
    const padRects = padVisible
      ? [...pad.querySelectorAll('.pad__side')].filter(visible).map(rect) : [];
    const intersects = (a, b) => !!a && !!b
      && !(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y);
    const restart = rect(document.querySelector('[data-act="restart"]'));
    const pause = rect(document.querySelector('[data-act="pause"]'));
    const vw = window.innerWidth, vh = window.innerHeight;
    return {
      vw, vh, board: br, padVisible, padRects,
      childCount: board.children.length,
      boardInViewport: !!br && br.x >= -2 && br.y >= -2 && br.right <= vw + 2 && br.bottom <= vh + 2,
      controlsInViewport: [restart, pause].filter(Boolean).every((r) => r.y >= -2 && r.bottom <= vh + 2),
      overlapControls: padRects.some((p) => intersects(p, restart) || intersects(p, pause)),
      boardScroll: { w: board.scrollWidth, h: board.scrollHeight, cw: board.clientWidth, ch: board.clientHeight },
      restart, pause,
    };
  });
}

export function checkCommonLayout(c, m, label, { allowBoardOverflow = false } = {}) {
  c.expect(m.childCount > 0, `${label}: 棋盘应有可见内容`);
  c.expect(!!m.board && m.board.w > 40 && m.board.h > 40, `${label}: 棋盘应有可玩尺寸`);
  c.expect(m.boardInViewport, `${label}: 棋盘应完整落在视口内（board ${JSON.stringify(m.board)} / viewport ${m.vw}x${m.vh}）`);
  if (!allowBoardOverflow) {
    // 允许 8px：棋盘有 1px 边框；贪吃路径食物有 scale:1.28 脉冲动画，位于边缘时
    // scrollWidth 会多出 ~28% × 格宽（PC 约 6px / 手机约 4px）。棋盘 overflow:hidden，
    // 这类 transform 溢出完全不可见、不影响体验；真正被裁切的问题会远超 8px。
    c.expect(m.boardScroll.w <= m.boardScroll.cw + 8 && m.boardScroll.h <= m.boardScroll.ch + 8,
      `${label}: 棋盘内部不应溢出（scroll ${m.boardScroll.w}x${m.boardScroll.h} / client ${m.boardScroll.cw}x${m.boardScroll.ch}）`);
  }
  c.expect(m.controlsInViewport, `${label}: 暂停/重新开始按钮应完整落在视口内`);
  c.expect(!m.overlapControls, `${label}: 手柄不应遮挡暂停/重新开始按钮`);
}
