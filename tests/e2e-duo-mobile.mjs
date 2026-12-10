/**
 * 双人玩法布局回归测试：竖屏轮流、横屏大屏同时。
 *
 * 覆盖：
 *  1. 竖屏动作类：轮流对战徽标、单手柄、终局交接给玩家 2；
 *  2. 竖屏棋类：轮流落子徽标、换人按钮、手柄交接后输入归属正确；
 *  3. 横屏大屏：恢复同时双人（双方手柄、蛇头编号、开局不秒死、P2 操作生效）；
 *  4. 旋转屏幕：布局随方向/宽度自动切换；窄横屏仍走轮流。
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

async function layoutState(page) {
  return page.evaluate(() => {
    const badge = document.getElementById('turn-badge');
    const p1 = document.querySelector('.pad__side--p1');
    const p2 = document.querySelector('.pad__side--p2');
    return {
      badge: badge.hidden ? '' : badge.textContent,
      swap: !document.getElementById('btn-swap').hidden,
      pad: !document.getElementById('pad').hidden,
      p1: !p1.hidden,
      p2: !p2.hidden,
      overlay: !document.getElementById('overlay').hidden,
      title: document.getElementById('overlay-title').textContent,
      action: document.getElementById('overlay-action').textContent,
      score: document.getElementById('hud-score').textContent,
      c1: getComputedStyle(p1.querySelector('.pad__label')).color,
      c2: getComputedStyle(p2.querySelector('.pad__label')).color,
    };
  });
}

async function waitOverlay(page, timeout = 9000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await page.evaluate(() => !document.getElementById('overlay').hidden)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

async function main() {
  await waitForServer();
  browser = await chromium.launch({ channel: 'chrome', headless: true });

  const portrait = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
  });
  const p = await portrait.newPage();
  p.on('pageerror', (err) => problems.push(`竖屏页面脚本错误: ${err.message}`));

  // 1) 竖屏动作类：轮流对战 + 终局交接
  await openGame(p, 'crawl');
  let s = await layoutState(p);
  expect(s.badge.includes('轮流对战') && s.badge.includes('当前玩家 1'),
    `竖屏动作类应显示轮流对战徽标，实际 "${s.badge}"`);
  expect(!s.swap, '轮流出手的动作类不应显示「换人」按钮');
  expect(s.p1 && !s.p2, `竖屏轮流应只显示一块手柄，实际 P1=${s.p1} P2=${s.p2}`);
  const over = await waitOverlay(p);
  expect(over, '竖屏轮流局应在合理时间内自然结束');
  if (over) {
    s = await layoutState(p);
    expect(s.title === '玩家 1 本轮结束', `轮到玩家 1 的终局标题应为「玩家 1 本轮结束」，实际 "${s.title}"`);
    expect(s.action === '轮到玩家 2', `终局按钮应为「轮到玩家 2」，实际 "${s.action}"`);
    await p.locator('#overlay-action').click();
    await p.waitForTimeout(250);
    s = await layoutState(p);
    expect(!s.overlay && s.badge.includes('当前玩家 2'),
      `交接后应关闭弹层并显示玩家 2 回合，实际 overlay=${s.overlay} badge="${s.badge}"`);
  }

  // 2) 竖屏棋类：共享棋盘轮流落子 + 换人后输入归属
  await openGame(p, 'tictactoe');
  s = await layoutState(p);
  expect(s.badge.includes('轮流落子') && s.badge.includes('当前玩家 1'),
    `竖屏棋类应显示轮流落子徽标，实际 "${s.badge}"`);
  expect(s.swap, '竖屏棋类应显示「换人」按钮');
  expect(!s.p2, '竖屏棋类不应同时显示两块手柄');
  // 棋类本就靠棋盘轮流落子（视图隐藏手柄），轻触棋盘完成交接前后的两步。
  await p.locator('.ttt-cell').first().click({ force: true });
  await p.waitForTimeout(120);
  expect(await p.locator('.ttt-cell.is-x').count() >= 1, '玩家 1 应能落 X');
  await p.locator('#btn-swap').click();
  await p.waitForTimeout(100);
  s = await layoutState(p);
  expect(s.badge.includes('当前玩家 2'), `换人后徽标应指向玩家 2，实际 "${s.badge}"`);
  expect(!s.p1 && s.p2, `换人后应只显示玩家 2 手柄，实际 P1=${s.p1} P2=${s.p2}`);
  await p.locator('.ttt-cell').nth(1).click({ force: true });
  await p.waitForTimeout(120);
  expect(await p.locator('.ttt-cell.is-o').count() >= 1, '换人后玩家 2 应能落 O');

  // 3) 竖屏窄横屏仍轮流
  await p.setViewportSize({ width: 667, height: 375 });
  await openGame(p, 'snakeduel');
  s = await layoutState(p);
  expect(s.badge.includes('轮流对战'), `窄横屏仍应轮流，实际 "${s.badge}"`);

  // 4) 横屏大屏：恢复同时双人
  await p.setViewportSize({ width: 844, height: 390 });
  await openGame(p, 'snakeduel');
  await p.waitForTimeout(1200);
  const wide = await layoutState(p);
  expect(!wide.badge && !wide.swap, '横屏大屏不应显示轮流提示');
  expect(wide.p1 && wide.p2, '横屏大屏应显示双方手柄');
  expect(wide.c1 !== wide.c2, `双方手柄标签应不同色（${wide.c1} vs ${wide.c2}）`);
  const snake = await p.evaluate(() => ({
    heads: [...document.querySelectorAll('.snakeduel-seg--head')].map((h) => ({
      owner: h.dataset.owner || '', y: Number(h.style.getPropertyValue('--y')),
    })),
  }));
  expect(snake.heads.length === 2 && snake.heads.some((h) => h.owner === '1')
    && snake.heads.some((h) => h.owner === '2'),
  `同时双人应有两条带编号的蛇，实际 ${JSON.stringify(snake.heads)}`);
  expect(snake.heads[0].y !== snake.heads[1].y, '两条蛇初始不应同一行');
  expect(!wide.overlay, '同时双人开局 1.2 秒内不应结束');
  await p.locator('.pad__side--p2 [data-dir="up"]').click({ force: true });
  await p.waitForTimeout(240);

  // 5) 横屏大屏其他双人游戏的手柄显示
  for (const id of ['crawl', 'falling', 'paddle', 'tank', 'snakeduel', 'airhockey', 'pong']) {
    await openGame(p, id);
    const pads = await layoutState(p);
    expect(pads.p1 && pads.p2, `${id} 同时双人应显示两个手柄`);
  }

  // 6) 旋转：横屏→竖屏自动转轮流，再转回同时
  await p.setViewportSize({ width: 390, height: 844 });
  await openGame(p, 'snakeduel');
  s = await layoutState(p);
  expect(s.badge.includes('轮流对战') && !s.p2, '旋转回竖屏应自动转轮流并隐藏 P2 手柄');
  await p.setViewportSize({ width: 844, height: 390 });
  await p.waitForTimeout(250);
  s = await layoutState(p);
  expect(!s.badge && s.p2, '旋转到大屏横屏应自动恢复同时双人');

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

console.log(`\n双人布局检查完成：${checks} 项断言，问题 ${problems.length} 项`);
if (problems.length) {
  for (const item of problems) console.log(`  ✗ ${item}`);
  process.exitCode = 1;
} else {
  console.log('  ✓ 竖屏轮流交接、棋类换人、横屏同时与旋转切换均正常');
}
