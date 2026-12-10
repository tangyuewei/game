/**
 * 浏览器端视图切换残留回归测试（手机视口）。
 *
 * 覆盖：16 款游戏 × 单人/双人模式两两切换 + 返回首页再进入。
 * 断言：切换到目标游戏后，.board-wrap 内不应残留任何视图注入的 DOM，
 *       棋盘内也不应残留上一款游戏的专有元素（尤其是落块消行的预览/方块）。
 *
 * 运行：node tests/e2e-cleanup.mjs
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8766;
const BASE = `http://127.0.0.1:${PORT}/`;

const GAMES = [
  'crawl', 'merge', 'falling', 'minefield', 'paddle', 'match', 'tictactoe', 'connectfour',
  'gomoku', 'reversi', 'pong', 'tank', 'checkers', 'snakeduel', 'airhockey', 'battleship',
];

// .board-wrap 中允许存在的固定子元素
const ALLOWED_WRAP_IDS = ['board', 'fx-layer', 'overlay'];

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

async function openGame(page, id, mode) {
  await page.goto(`${BASE}#/${id}/${mode}`, { waitUntil: 'domcontentloaded' });
  // 等待 hashchange → route() 真正完成：棋盘类名已切换到目标游戏
  await page.waitForFunction((target) => {
    const board = document.getElementById('board');
    if (!board || !board.children.length) return false;
    if (target === 'falling') {
      return board.classList.contains('board--falling') || board.classList.contains('falling-duo');
    }
    return board.classList.contains(`board--${target}`);
  }, id, { timeout: 5000 });
}

async function playSome(page) {
  // 手机端触控：用真实点击（detail=1）触发 P1 的 action 键，制造落块/棋盘变化
  const action = page.locator('[data-player="1"] [data-dir="action"]').first();
  for (let i = 0; i < 4; i += 1) {
    try {
      await action.click({ timeout: 800, force: true });
    } catch {
      // 部分游戏隐藏触控区，跳过即可
    }
    await page.waitForTimeout(30);
  }
}

async function checkClean(page, label, targetId) {
  checks += 1;
  const result = await page.evaluate((allowed) => {
    const wrap = document.querySelector('.board-wrap');
    const extras = Array.from(wrap.children)
      .filter((el) => !allowed.includes(el.id))
      .map((el) => `${el.tagName.toLowerCase()}.${el.className}`);
    const fallingBits = document.querySelectorAll('.falling-next, .falling-cell').length;
    const board = document.getElementById('board');
    return { extras, fallingBits, boardClass: board.className, boardKids: board.children.length };
  }, ALLOWED_WRAP_IDS);

  const isFalling = targetId === 'falling';
  // 目标就是落块消行时，预览/方块属于它自己的正常画面，不算残留
  if (!isFalling && result.extras.length) {
    problems.push(`${label}: 棋盘容器残留额外节点 [${result.extras.join(', ')}]`);
  }
  if (!isFalling && result.fallingBits > 0) {
    problems.push(`${label}: 残留落块消行元素 ${result.fallingBits} 个`);
  }
  // 目标游戏会附加自身状态类（is-place / is-p1 / is-duo），只校验游戏标识类
  const classOk = result.boardClass.split(/\s+/).includes(`board--${targetId}`)
    || (isFalling && result.boardClass.includes('falling-duo'));
  if (!classOk) {
    problems.push(`${label}: 棋盘类名异常 "${result.boardClass}"（期望包含 board--${targetId}）`);
  }
  return result;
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

  // 1) 重点路径：落块消行 → 其余 15 款游戏（单人 + 双人）
  for (const mode of ['solo', 'duo']) {
    for (const to of GAMES) {
      if (to === 'falling') continue;
      await openGame(page, 'falling', mode);
      await playSome(page);
      await openGame(page, to, mode);
      await checkClean(page, `falling(${mode}) -> ${to}(${mode})`, to);
    }
  }

  // 2) 全量两两相邻切换（单人 + 双人）
  for (const mode of ['solo', 'duo']) {
    for (let i = 0; i < GAMES.length; i += 1) {
      const from = GAMES[i];
      const to = GAMES[(i + 1) % GAMES.length];
      await openGame(page, from, mode);
      await playSome(page);
      await openGame(page, to, mode);
      await checkClean(page, `${from}(${mode}) -> ${to}(${mode})`, to);
    }
  }

  // 3) 进入游戏后返回首页，再次进入另一款游戏
  for (const mode of ['solo', 'duo']) {
    await openGame(page, 'falling', mode);
    await playSome(page);
    await page.goto(`${BASE}#/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#home:not([hidden])');
    await openGame(page, 'tictactoe', mode);
    await checkClean(page, `falling(${mode}) -> 首页 -> tictactoe(${mode})`, 'tictactoe');
  }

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

console.log(`\nE2E 检查完成：${checks} 次切换，发现问题 ${problems.length} 项`);
if (problems.length) {
  for (const p of problems) console.log(`  ✗ ${p}`);
  process.exitCode = 1;
} else {
  console.log('  ✓ 全部游戏在手机视口单/双人模式下切换均无残留画面');
}
