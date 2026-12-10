/**
 * 手机端双人对战回归测试（开局存活 + 玩家身份可视化 + 手柄映射）。
 *
 * 覆盖：
 *  1. 贪吃蛇/贪吃路径双人开局不会立即对头相撞（给玩家操作时间）；
 *  2. 蛇头带 P1/P2 编号，玩家一眼可辨认；
 *  3. 双人手柄两个都显示且配色区分；
 *  4. pong 双人模式恢复手柄显示；
 *  5. 手柄操作确实控制对应玩家（P2 蛇头方向变化）。
 *
 * 运行：node tests/e2e-duo-mobile.mjs
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8767;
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

const problems = [];
let checks = 0;
let browser;

function expect(cond, msg) {
  checks += 1;
  if (!cond) problems.push(msg);
}

async function openGame(page, id, mode = 'duo') {
  await page.goto(`${BASE}#/${id}/${mode}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction((target) => {
    const board = document.getElementById('board');
    return board && board.children.length > 0
      && (board.classList.contains(`board--${target}`) || board.classList.contains('falling-duo'));
  }, id, { timeout: 5000 });
}

async function main() {
  await waitForServer();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  });
  const page = await context.newPage();
  page.on('pageerror', (err) => problems.push(`页面脚本错误: ${err.message}`));

  // 1) 贪吃蛇双人：开局 1.2 秒内不应结束（原 Bug 是 0.8 秒同归于尽）
  await openGame(page, 'snakeduel');
  await page.waitForTimeout(1200);
  const state = await page.evaluate(() => ({
    overlay: !document.getElementById('overlay').hidden,
    title: document.getElementById('overlay-title').textContent,
    heads: [...document.querySelectorAll('.snakeduel-seg--head')].map((h) => ({
      owner: h.dataset.owner || '', x: Number(h.style.getPropertyValue('--x')), y: Number(h.style.getPropertyValue('--y')),
    })),
  }));
  expect(!state.overlay, `贪吃蛇双人 1.2 秒内不应结束（标题: ${state.title}）`);
  expect(state.heads.length === 2, `贪吃蛇双人应有两条蛇，实际 ${state.heads.length}`);
  expect(state.heads.some((h) => h.owner === '1') && state.heads.some((h) => h.owner === '2'),
    `贪吃蛇双人蛇头应带 1/2 编号，实际 ${JSON.stringify(state.heads.map((h) => h.owner))}`);
  expect(state.heads[0].y !== state.heads[1].y,
    `贪吃蛇双人两条蛇初始不应同一行（y=${state.heads.map((h) => h.y)}）`);

  // 2) 蛇头编号伪元素确实渲染出内容
  const headOwner = await page.evaluate(() => {
    const h = document.querySelector('.snakeduel-seg--head[data-owner="1"]');
    if (!h) return null;
    return getComputedStyle(h, '::before').content;
  });
  expect(headOwner && headOwner.includes('1'), `蛇头编号伪元素应渲染数字，实际 ${headOwner}`);

  // 3) 贪吃路径双人同类检查
  await openGame(page, 'crawl');
  await page.waitForTimeout(1000);
  const crawlState = await page.evaluate(() => ({
    overlay: !document.getElementById('overlay').hidden,
    heads: [...document.querySelectorAll('.crawl-seg--head')].map((h) => h.dataset.owner || ''),
  }));
  expect(!crawlState.overlay, '贪吃路径双人 1 秒内不应结束');
  expect(crawlState.heads.includes('1') && crawlState.heads.includes('2'),
    `贪吃路径双人蛇头应带 1/2 编号，实际 ${JSON.stringify(crawlState.heads)}`);

  // 4) pong 双人手柄恢复
  await openGame(page, 'pong');
  const pongPad = await page.evaluate(() => ({
    pad: !document.getElementById('pad').hidden,
    p2: !document.querySelector('.pad__side--p2').hidden,
  }));
  expect(pongPad.pad && pongPad.p2, 'pong 双人模式应显示双方手柄');

  // 5) 通用：需手柄的双人游戏两个手柄都显示且配色不同
  for (const id of ['crawl', 'falling', 'paddle', 'tank', 'snakeduel', 'airhockey', 'pong']) {
    await openGame(page, id);
    const pads = await page.evaluate(() => {
      const p1 = document.querySelector('.pad__side--p1');
      const p2 = document.querySelector('.pad__side--p2');
      return {
        pad: !document.getElementById('pad').hidden,
        p1: !p1.hidden,
        p2: !p2.hidden,
        c1: getComputedStyle(p1.querySelector('.pad__label')).color,
        c2: getComputedStyle(p2.querySelector('.pad__label')).color,
      };
    });
    expect(pads.pad && pads.p1 && pads.p2, `${id} 双人应显示两个手柄`);
    expect(pads.c1 !== pads.c2, `${id} P1/P2 手柄标签配色应不同（${pads.c1} vs ${pads.c2}）`);
  }

  // 6) 手柄操作：P2 按上键应使 P2 蛇头 y 减小
  await openGame(page, 'snakeduel');
  const p2before = await page.evaluate(() => {
    const h = document.querySelector('.snakeduel-seg--head[data-owner="2"]');
    return Number(h.style.getPropertyValue('--y'));
  });
  await page.locator('[data-player="2"] [data-dir="up"]').click({ force: true });
  await page.waitForTimeout(240);
  const p2after = await page.evaluate(() => {
    const h = document.querySelector('.snakeduel-seg--head[data-owner="2"]');
    return h ? Number(h.style.getPropertyValue('--y')) : null;
  });
  expect(p2after !== null && p2after < p2before,
    `P2 手柄「上」应使 P2 蛇头 y 减小（before=${p2before}, after=${p2after}）`);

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

console.log(`\n双人手机端检查完成：${checks} 项断言，问题 ${problems.length} 项`);
if (problems.length) {
  for (const p of problems) console.log(`  ✗ ${p}`);
  process.exitCode = 1;
} else {
  console.log('  ✓ 双人对战开局、身份标识、手柄显示与操作均正常');
}
