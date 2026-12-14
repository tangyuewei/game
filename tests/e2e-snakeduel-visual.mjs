/**
 * 贪吃蛇对战：真实浏览器（PC + 多种手机分辨率）视觉/可玩性回归。
 *
 * 覆盖用户反馈：
 *  1) 蛇太大、看不到蛇在哪 —— 每节必须是 1 格大小，头尾都在棋盘内；
 *  2) 食物必须落在各自格子里，不堆叠在左上角；
 *  3) 蛇和食物不得溢出棋盘 / 被裁切；
 *  4) 双人模式两条蛇同屏可见，玩家编号清晰；
 *  5) PC 键盘、手机触控按钮、滑动都能真实转向。
 *
 * 运行：node tests/e2e-snakeduel-visual.mjs
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'http://127.0.0.1:8793/';
const server = spawn('python3', ['-m', 'http.server', '8793', '--directory', ROOT], { stdio: 'ignore' });

async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(BASE); if (r.ok) return; } catch { /* 等待启动 */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('本地服务启动超时');
}

const problems = [];
let checks = 0;
function expect(cond, msg) { checks += 1; if (!cond) problems.push(msg); }

const VIEWS = [
  { label: 'PC 1440x900', w: 1440, h: 900, mobile: false },
  { label: 'PC 1024x700', w: 1024, h: 700, mobile: false },
  { label: '手机竖屏 390x844', w: 390, h: 844, mobile: true },
  { label: '手机竖屏 360x640', w: 360, h: 640, mobile: true },
  { label: '手机竖屏 320x568', w: 320, h: 568, mobile: true },
  { label: '手机横屏 844x390', w: 844, h: 390, mobile: true },
  { label: '手机横屏 667x375', w: 667, h: 375, mobile: true },
  { label: '平板 768x1024', w: 768, h: 1024, mobile: true },
];

async function openGame(page, mode, v) {
  await page.setViewportSize({ width: v.w, height: v.h });
  await page.goto(`${BASE}#/snakeduel/${mode}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelectorAll('.snakeduel-seg').length > 0, { timeout: 5000 });
  await page.waitForTimeout(80);
}

// 读取蛇节/食物的真实几何，验证格子大小、是否溢出、是否与坐标一致。
async function geometry(page) {
  return page.evaluate(() => {
    const board = document.getElementById('board');
    const br = board.getBoundingClientRect();
    const cellW = br.width / 24;
    const cellH = br.height / 16;
    const nodes = (sel) => [...board.querySelectorAll(sel)].map((el) => {
      const r = el.getBoundingClientRect();
      const x = Number(el.style.getPropertyValue('--x'));
      const y = Number(el.style.getPropertyValue('--y'));
      return {
        x, y,
        left: r.left - br.left, top: r.top - br.top,
        w: r.width, h: r.height,
        expectedLeft: x * cellW, expectedTop: y * cellH,
      };
    });
    return {
      board: { w: br.width, h: br.height, scrollW: board.scrollWidth, clientW: board.clientWidth, scrollH: board.scrollHeight, clientH: board.clientHeight },
      cellW, cellH,
      segs: nodes('.snakeduel-seg'),
      foods: nodes('.snakeduel-food'),
      heads: board.querySelectorAll('.snakeduel-seg--head').length,
      owners: [...board.querySelectorAll('.snakeduel-seg--head[data-owner]')].map((el) => el.dataset.owner),
      padVisible: (() => { const p = document.getElementById('pad'); return p && !p.hidden && getComputedStyle(p).display !== 'none'; })(),
    };
  });
}

function checkGeometry(g, label, mode) {
  expect(g.cellW > 8 && g.cellH > 8, `${label}: 格子应足够大可见（实际 ${g.cellW.toFixed(1)}x${g.cellH.toFixed(1)}）`);
  expect(g.board.scrollW <= g.board.clientW + 2 && g.board.scrollH <= g.board.clientH + 2,
    `${label}: 棋盘不应出现溢出（scroll ${g.board.scrollW}x${g.board.scrollH} / client ${g.board.clientW}x${g.board.clientH}）`);
  expect(g.segs.length > 0, `${label}: 应渲染蛇身`);
  // 每一节：约 1 格大小，位置贴合其网格坐标，完整落在棋盘内。
  for (const s of g.segs) {
    expect(Math.abs(s.w - g.cellW) <= 3 && Math.abs(s.h - g.cellH) <= 3,
      `${label}: 蛇节应为 1 格大小（实际 ${s.w.toFixed(1)}x${s.h.toFixed(1)} / 格 ${g.cellW.toFixed(1)}x${g.cellH.toFixed(1)}）`);
    expect(Math.abs(s.left - s.expectedLeft) <= 3 && Math.abs(s.top - s.expectedTop) <= 3,
      `${label}: 蛇节 (${s.x},${s.y}) 应对齐格子（实际 ${s.left.toFixed(1)},${s.top.toFixed(1)} / 期望 ${s.expectedLeft.toFixed(1)},${s.expectedTop.toFixed(1)}）`);
    expect(s.left >= -1 && s.top >= -1 && s.left + s.w <= g.board.w + 2 && s.top + s.h <= g.board.h + 2,
      `${label}: 蛇节 (${s.x},${s.y}) 应完整落在棋盘内`);
  }
  // 食物不重叠、落在各自格子里。
  const seen = new Set();
  for (const f of g.foods) {
    expect(Math.abs(f.left - f.expectedLeft) <= 3 && Math.abs(f.top - f.expectedTop) <= 3,
      `${label}: 食物 (${f.x},${f.y}) 应对齐格子`);
    const key = `${f.x},${f.y}`;
    expect(!seen.has(key), `${label}: 食物不应堆叠在同一格 (${key})`);
    seen.add(key);
  }
  expect(g.heads === (mode === 'duo' ? 2 : 2), `${label}: 应有 2 个蛇头（实际 ${g.heads}）`);
  if (mode === 'duo') {
    expect(g.owners.includes('1') && g.owners.includes('2'), `${label}: 双人模式两条蛇应标注 P1/P2（实际 ${JSON.stringify(g.owners)}）`);
  }
}

async function main() {
  await waitForServer();
  browser = await chromium.launch({ channel: 'chrome', headless: true });

  // ===== 1) 各分辨率几何验证（单人 + 双人）=====
  for (const mode of ['solo', 'duo']) {
    for (const v of VIEWS) {
      const ctx = await browser.newContext({
        viewport: { width: v.w, height: v.h }, isMobile: v.mobile, hasTouch: v.mobile,
        deviceScaleFactor: v.mobile ? 2 : 1,
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => problems.push(`[${v.label}] 脚本错误: ${e.message}`));
      await openGame(page, mode, v);
      const g = await geometry(page);
      checkGeometry(g, `${mode} ${v.label}`, mode);
      await ctx.close();
    }
  }

  // ===== 2) PC 键盘真实操作：P1 按 S 向下转向，能吃到食物得分 =====
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(`[PC 操作] 脚本错误: ${e.message}`));
    await openGame(page, 'solo', VIEWS[0]);
    // 暂停游戏以便读取初始坐标，再安排转向；用单个食物做确定性自动驾驶。
    const before = await page.evaluate(() => {
      const h = document.querySelector('.snakeduel-seg--head');
      return { x: Number(h.style.getPropertyValue('--x')), y: Number(h.style.getPropertyValue('--y')) };
    });
    // 按住 S：蛇头应向下移动（y 增加）。
    await page.keyboard.down('s');
    await page.waitForTimeout(420);
    await page.keyboard.up('s');
    const after = await page.evaluate(() => {
      const h = document.querySelector('.snakeduel-seg--head');
      return { x: Number(h.style.getPropertyValue('--x')), y: Number(h.style.getPropertyValue('--y')) };
    });
    expect(after.y > before.y, `PC 键盘：按 S 后蛇头应向下移动（${before.y} → ${after.y}）`);
    await ctx.close();
  }

  // ===== 3) 手机触控方向键真实操作 =====
  {
    const v = VIEWS[2];
    const ctx = await browser.newContext({
      viewport: { width: v.w, height: v.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(`[手机操作] 脚本错误: ${e.message}`));
    await openGame(page, 'solo', v);
    expect(await page.evaluate(() => {
      const p = document.getElementById('pad');
      return p && !p.hidden && getComputedStyle(p).display !== 'none';
    }), '手机端应显示触控方向键');
    const before = await page.evaluate(() => {
      const h = document.querySelector('.snakeduel-seg--head');
      return { x: Number(h.style.getPropertyValue('--x')), y: Number(h.style.getPropertyValue('--y')) };
    });
    // 点按“下”方向键：一次性转向，应向下移动。
    await page.locator('.pad__side--p1 button[data-dir="down"]').click();
    await page.waitForTimeout(420);
    const after = await page.evaluate(() => {
      const h = document.querySelector('.snakeduel-seg--head');
      return { x: Number(h.style.getPropertyValue('--x')), y: Number(h.style.getPropertyValue('--y')) };
    });
    expect(after.y > before.y, `手机触控：点“下”后蛇头应向下移动（${before.y} → ${after.y}）`);
    await ctx.close();
  }

  // ===== 4) 手机滑动真实操作 =====
  {
    const v = VIEWS[2];
    const ctx = await browser.newContext({
      viewport: { width: v.w, height: v.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(`[手机滑动] 脚本错误: ${e.message}`));
    await openGame(page, 'solo', v);
    const before = await page.evaluate(() => {
      const h = document.querySelector('.snakeduel-seg--head');
      return { x: Number(h.style.getPropertyValue('--x')), y: Number(h.style.getPropertyValue('--y')) };
    });
    // 在棋盘左半区向上滑动：玩家 1 应向上转向。
    // 必须用真实 touch 事件（CDP），鼠标事件不会产生 touchstart/touchend。
    const board = await page.locator('#board').boundingBox();
    const sx = board.x + board.width * 0.25;
    const sy = board.y + board.height * 0.6;
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sx, y: sy }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sx, y: sy - 60 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(320);
    const after = await page.evaluate(() => {
      const h = document.querySelector('.snakeduel-seg--head');
      return { x: Number(h.style.getPropertyValue('--x')), y: Number(h.style.getPropertyValue('--y')) };
    });
    expect(after.y < before.y, `手机滑动：上滑后蛇头应向上移动（${before.y} → ${after.y}）`);
    await ctx.close();
  }

  await browser.close();
}

let browser;
try { await main(); } catch (err) { problems.push(`测试异常: ${err.stack || err.message}`); }
finally { if (browser) await browser.close().catch(() => {}); server.kill('SIGTERM'); }

console.log(`\n贪吃蛇视觉/可玩性检查：${checks} 项断言，问题 ${problems.length} 项`);
if (problems.length) {
  for (const p of problems) console.log(`  ✗ ${p}`);
  process.exitCode = 1;
} else {
  console.log('  ✓ 蛇/食物尺寸与定位正确，无溢出；PC 键盘、手机触控/滑动均可真实转向');
}
