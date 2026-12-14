/**
 * game B 组（minefield / paddle / match）真人模拟玩一遍回归。
 *
 * 覆盖：
 *  - 3 款游戏 solo/duo 在 8 种分辨率真实 Chrome 加载 + 通用几何检查；
 *  - PC 鼠标/键盘、手机 CDP touch/手柄，均验证状态真实变化；
 *  - 棋盘内部元素不越界、卡片/格子排列整齐、不重叠；
 *  - 收集 pageerror / console.error。
 *
 * 运行：node tests/e2e-games-b.mjs
 */
import { chromium } from 'playwright-core';
import {
  ROOT, VIEWS, Checker, startServer, waitForServer, openGame,
  newContext, tap, swipe, holdKey, measureLayout, checkCommonLayout,
} from './helpers/browser.mjs';

const PORT = 8822;
const { base, server, stop } = startServer(PORT);

let browser;
const consoleErrors = [];

function attachErrors(page, label, c) {
  page.on('pageerror', (e) => c.expect(false, `[${label}] 脚本错误: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(`[${label}] console.error: ${msg.text()}`);
      c.expect(false, `[${label}] console.error: ${msg.text()}`);
    }
  });
}

// 读取棋盘内元素相对棋盘的几何，验证不越界/排列整齐。
async function geometry(page, selector) {
  return page.evaluate((sel) => {
    const board = document.getElementById('board');
    const br = board.getBoundingClientRect();
    const nodes = [...board.querySelectorAll(sel)].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left - br.left, top: r.top - br.top,
        w: r.width, h: r.height,
        right: r.right - br.left, bottom: r.bottom - br.top,
        text: el.textContent.trim(),
      };
    });
    return { boardW: br.width, boardH: br.height, nodes };
  }, selector);
}

function checkInside(c, g, label, tol = 2) {
  for (const [i, n] of g.nodes.entries()) {
    c.expect(n.left >= -tol && n.top >= -tol && n.right <= g.boardW + tol && n.bottom <= g.boardH + tol,
      `${label}: 元素 #${i} 应完整落在棋盘内（${JSON.stringify(n)} / board ${g.boardW}x${g.boardH}）`);
  }
}

const readHud = (page) => page.evaluate(() => ({
  score: document.getElementById('hud-score')?.textContent.trim() ?? '',
  extra: document.getElementById('hud-extra')?.textContent.trim() ?? '',
  overlay: document.getElementById('overlay')?.hidden === false
    ? document.getElementById('overlay').textContent.trim() : '',
}));

function uniquePairs(cards) {
  const pairs = new Map();
  cards.forEach((f, idx) => {
    if (!pairs.has(f)) pairs.set(f, []);
    pairs.get(f).push(idx);
  });
  return [...pairs.values()].filter((p) => p.length >= 2).map((p) => [p[0], p[1]]);
}

async function layoutSweep(ctxChecker, gameId, modes) {
  for (const mode of modes) {
    for (const v of VIEWS) {
      const label = `${gameId}/${mode} ${v.label}`;
      const ctx = await newContext(browser, v);
      const page = await ctx.newPage();
      attachErrors(page, label, ctxChecker);
      await openGame(page, base, gameId, mode, v);
      // paddle 砖块入场动画最长约 1.05s，动画期间砖块会短暂上浮（board overflow:hidden，
      // 属无害视觉溢出）；等动画结束后再测静止几何。
      if (gameId === 'paddle') await page.waitForTimeout(1300);
      const m = await measureLayout(page);
      checkCommonLayout(ctxChecker, m, label);
      if (gameId === 'minefield') {
        const g = await geometry(page, '.field-cell');
        ctxChecker.expect(g.nodes.length === 81, `${label}: 应有 81 个格子（实际 ${g.nodes.length}）`);
        checkInside(ctxChecker, g, label);
        const unique = new Set(g.nodes.map((n) => `${n.left.toFixed(1)},${n.top.toFixed(1)}`));
        ctxChecker.expect(unique.size === 81, `${label}: 格子不应重叠（位置唯一 ${unique.size}）`);
      } else if (gameId === 'paddle') {
        const g = await geometry(page, '.pball-brick');
        ctxChecker.expect(g.nodes.length === 60, `${label}: 应有 60 块砖（实际 ${g.nodes.length}）`);
        checkInside(ctxChecker, g, label);
        const pg = await geometry(page, '.pball-paddle');
        const bg = await geometry(page, '.pball-ball');
        checkInside(ctxChecker, pg, `${label} 挡板`);
        checkInside(ctxChecker, bg, `${label} 小球`);
        if (v.mobile) {
          ctxChecker.expect(m.padVisible, `${label}: 手机端应显示手柄`);
        } else {
          ctxChecker.expect(!m.padVisible, `${label}: PC 端不应显示手柄`);
        }
      } else if (gameId === 'match') {
        const g = await geometry(page, '.match-card');
        ctxChecker.expect(g.nodes.length === 12 || g.nodes.length === 16,
          `${label}: 卡片数应为 12/16（实际 ${g.nodes.length}）`);
        checkInside(ctxChecker, g, label);
        const unique = new Set(g.nodes.map((n) => `${n.left.toFixed(1)},${n.top.toFixed(1)}`));
        ctxChecker.expect(unique.size === g.nodes.length, `${label}: 卡片 4x4/3x4 排列不应重叠`);
        ctxChecker.expect(g.nodes.every((n) => n.text.length > 0),
          `${label}: 卡片图案应可见`);
        const cols = await page.evaluate(() => {
          const b = document.getElementById('board');
          return getComputedStyle(b).gridTemplateColumns.split(' ').length;
        });
        ctxChecker.expect(cols === 3 || cols === 4, `${label}: 卡片应为 3/4 列（实际 ${cols}）`);
      }
      await ctx.close();
    }
  }
}

// ========== minefield 交互 ==========
async function minefieldInteractions(c) {
  // PC 鼠标：点击翻开 + 首击安全 + 数字/翻开状态 + 右键插旗。
  {
    const v = VIEWS[0];
    const ctx = await newContext(browser, v);
    const page = await ctx.newPage();
    attachErrors(page, 'minefield/PC', c);
    await openGame(page, base, 'minefield', 'solo', v);
    const first = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.field-cell')];
      const i = cells.findIndex((el) => !el.classList.contains('is-open'));
      return i >= 0 ? i : 0;
    });
    const cells = page.locator('.field-cell');
    await cells.nth(first).click();
    await page.waitForTimeout(120);
    const afterReveal = await page.evaluate(() => ({
      opened: document.querySelectorAll('.field-cell.is-open').length,
      numbers: [...document.querySelectorAll('.field-cell.is-open')].filter((el) => el.dataset.n).length,
      hud: document.getElementById('hud-extra')?.textContent.trim(),
    }));
    c.expect(afterReveal.opened >= 1, `minefield PC: 点击应翻开格子（实际 ${afterReveal.opened}）`);
    c.expect(!afterReveal.hud?.includes('爆炸') && !afterReveal.hud?.includes('失败'),
      `minefield PC: 首击应安全（HUD ${afterReveal.hud}）`);
    c.expect(afterReveal.numbers >= 1, `minefield PC: 翻开后应显示数字（实际 ${afterReveal.numbers}）`);
    // 右键插旗（未翻开格）。
    const flagIdx = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.field-cell')];
      return cells.findIndex((el) => !el.classList.contains('is-open') && !el.classList.contains('is-flagged'));
    });
    c.expect(flagIdx >= 0, 'minefield PC: 应有未翻开格子可插旗');
    if (flagIdx >= 0) {
      const before = await page.evaluate(() => document.querySelectorAll('.field-cell.is-flag').length);
      await cells.nth(flagIdx).click({ button: 'right' });
      await page.waitForTimeout(80);
      const after = await page.evaluate(() => ({
        flags: document.querySelectorAll('.field-cell.is-flag').length,
        hud: document.getElementById('hud-extra')?.textContent.trim(),
      }));
      c.expect(after.flags === before + 1, `minefield PC: 右键应插旗（${before} → ${after.flags}）`);
      c.expect(after.hud?.includes('雷'), `minefield PC: 插旗应更新 HUD 剩余雷数（${after.hud}）`);
    }
    await ctx.close();
  }

  // 手机触摸：tap 翻开 + 长按插旗（首击安全后再长按）。
  {
    const v = VIEWS[2];
    const ctx = await newContext(browser, v);
    const page = await ctx.newPage();
    attachErrors(page, 'minefield/mobile', c);
    await openGame(page, base, 'minefield', 'solo', v);
    const bbox = await page.locator('#board').boundingBox();
    const cellBox = await page.locator('.field-cell').first().boundingBox();
    // 先 tap 中间区域格子触发首击安全。
    const cx = Math.round(bbox.x + bbox.width * 0.5);
    const cy = Math.round(bbox.y + bbox.height * 0.5);
    await tap(ctx, page, cx, cy);
    await page.waitForTimeout(120);
    const opened = await page.evaluate(() => document.querySelectorAll('.field-cell.is-open').length);
    c.expect(opened >= 1, `minefield 手机: tap 应翻开格子（实际 ${opened}）`);
    // 找一个未翻开格子长按插旗。
    const target = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.field-cell')];
      const i = cells.findIndex((el) => !el.classList.contains('is-open'));
      return i;
    });
    c.expect(target >= 0, 'minefield 手机: 应有未翻开格子可长按插旗');
    if (target >= 0) {
      const r = await page.locator('.field-cell').nth(target).boundingBox();
      const tx = Math.round(r.x + r.width / 2), ty = Math.round(r.y + r.height / 2);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty, id: 1 }] });
      await page.waitForTimeout(620);
      const during = await page.evaluate(() => document.querySelectorAll('.field-cell.is-flag').length);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
      await page.waitForTimeout(80);
      const after = await page.evaluate(() => document.querySelectorAll('.field-cell.is-flag').length);
      c.expect(during >= 1 && after >= 1, `minefield 手机: 长按应插旗（按住 ${during} / 松开 ${after}）`);
    }
    await ctx.close();
  }

  // duo 轮流：两人点击后 HUD 切换玩家标记 + swap。
  let duoSwapped = false;
  for (let attempt = 0; attempt < 6 && !duoSwapped; attempt += 1) {
    const v = VIEWS[0];
    const ctx = await newContext(browser, v);
    const page = await ctx.newPage();
    attachErrors(page, 'minefield/duo', c);
    await openGame(page, base, 'minefield', 'duo', v);
    await waitForDuoBadge(page);
    const hud0 = await readHud(page);
    c.expect(hud0.extra.includes('玩家 1'), `minefield duo: 起始应为玩家 1（${hud0.extra}）`);
    const idx1 = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.field-cell')];
      // 选一个零邻雷的安全格：点击后会 BFS 翻开一大片，避免首击一次性翻完全盘。
      return cells.findIndex((el) => !el.classList.contains('is-open')
        && !el.dataset.n && el.classList.contains('is-open') === false);
    });
    await page.locator('.field-cell').nth(idx1 >= 0 ? idx1 : 0).click();
    await page.waitForTimeout(120);
    const hud1 = await readHud(page);
    c.expect(hud1.extra.includes('玩家 2'), `minefield duo: 玩家 1 点击后应切换到玩家 2（${hud1.extra}）`);
    // 玩家 2 点另一个格子。
    const idx2 = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.field-cell')];
      return cells.findIndex((el) => !el.classList.contains('is-open'));
    });
    if (idx2 >= 0) {
      await page.locator('.field-cell').nth(idx2).click();
      await page.waitForTimeout(120);
      const hud2 = await readHud(page);
      duoSwapped = hud2.extra.includes('玩家 1');
      if (duoSwapped) {
        c.expect(true, `minefield duo: 玩家 2 点击后切回玩家 1（${hud2.extra}）`);
        c.expect(hud2.score !== '0 : 0', `minefield duo: 计分应更新（${hud2.score}）`);
      }
    }
    await ctx.close();
  }
  c.expect(duoSwapped, 'minefield duo: 两次点击后应完成一次完整轮流（玩家 1 → 玩家 2 → 玩家 1）');
}

async function waitForDuoBadge(page) {
  await page.waitForTimeout(80);
}

// ========== paddle 交互 ==========
async function pointerMove(page, ctx, from, to) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to.x, y: to.y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function paddleInteractions(c) {
  // PC：A/D + ←/→ 移动挡板，接球/击砖得分，小球不穿墙。
  {
    const v = VIEWS[0];
    const ctx = await newContext(browser, v);
    const page = await ctx.newPage();
    attachErrors(page, 'paddle/PC', c);
    await openGame(page, base, 'paddle', 'solo', v);
    const px = () => page.evaluate(() => parseFloat(document.querySelector('.pball-paddle').style.getPropertyValue('--px')));
    const p0 = await px();
    await holdKey(page, 'a', 400);
    const p1 = await px();
    c.expect(p1 < p0 - 3, `paddle PC: 按 A 应左移挡板（${p0} → ${p1}）`);
    await holdKey(page, 'd', 800);
    const p2 = await px();
    c.expect(p2 > p1 + 3, `paddle PC: 按 D 应右移挡板（${p1} → ${p2}）`);
    await holdKey(page, 'ArrowLeft', 300);
    const p3 = await px();
    c.expect(p3 < p2 - 3, `paddle PC: 按 ← 应左移挡板（${p2} → ${p3}）`);
    await holdKey(page, 'ArrowRight', 300);
    const p4 = await px();
    c.expect(p4 > p3 + 3, `paddle PC: 按 → 应右移挡板（${p3} → ${p4}）`);
    // 运行一段时间，验证砖块被击碎、分数变化、小球不出界。
    await page.waitForTimeout(4500);
    const state = await page.evaluate(() => ({
      score: document.getElementById('hud-score')?.textContent.trim(),
      bricks: document.querySelectorAll('.pball-brick:not(.is-break)').length,
      ballX: parseFloat(document.querySelector('.pball-ball').style.getPropertyValue('--x')),
      ballY: parseFloat(document.querySelector('.pball-ball').style.getPropertyValue('--y')),
    }));
    c.expect(Number(state.score) > 0, `paddle PC: 应击碎砖块得分（score=${state.score}）`);
    c.expect(state.bricks < 60, `paddle PC: 砖块应减少（剩余 ${state.bricks}）`);
    c.expect(state.ballX >= 0 && state.ballX <= 100 && state.ballY >= 0 && state.ballY <= 100,
      `paddle PC: 小球不应飞出棋盘（x=${state.ballX}, y=${state.ballY}）`);
    await ctx.close();
  }

  // 手机：手柄 tap + 滑动移动挡板。
  {
    const v = VIEWS[2];
    const ctx = await newContext(browser, v);
    const page = await ctx.newPage();
    attachErrors(page, 'paddle/mobile', c);
    await openGame(page, base, 'paddle', 'solo', v);
    const px = () => page.evaluate(() => parseFloat(document.querySelector('.pball-paddle').style.getPropertyValue('--px')));
    const before = await px();
    const left = page.locator('.pad__side button[data-dir="left"]').first();
    // 手柄按住才会持续移动；用真实 CDP touch，避免合成 pointerdown 触发 setPointerCapture 报错。
    const lb = await left.boundingBox();
    const lx = Math.round(lb.x + lb.width / 2), ly = Math.round(lb.y + lb.height / 2);
    const cdpPad = await ctx.newCDPSession(page);
    await cdpPad.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: lx, y: ly, id: 2 }] });
    await page.waitForTimeout(520);
    await cdpPad.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdpPad.detach();
    const afterTap = await px();
    c.expect(afterTap < before - 1, `paddle 手机: 手柄左键应移动挡板（${before} → ${afterTap}）`);
    // 滑动棋盘：从中间向右滑，挡板应跟随。
    const bbox = await page.locator('#board').boundingBox();
    const sx = Math.round(bbox.x + bbox.width * 0.5);
    const sy = Math.round(bbox.y + bbox.height * 0.7);
    await pointerMove(page, ctx, { x: sx, y: sy }, { x: Math.round(sx + 40), y: sy });
    await page.waitForTimeout(180);
    const afterSwipe = await px();
    c.expect(afterSwipe > afterTap, `paddle 手机: 滑动应移动挡板（${afterTap} → ${afterSwipe}）`);
    await ctx.close();
  }

  // duo：双人各自挡板 + 轮流比分。
  {
    const v = VIEWS[0];
    const ctx = await newContext(browser, v);
    const page = await ctx.newPage();
    attachErrors(page, 'paddle/duo', c);
    await openGame(page, base, 'paddle', 'duo', v);
    const hud = await readHud(page);
    c.expect(hud.extra.includes('玩家 1') || hud.extra.includes('●'), `paddle duo: HUD 应显示玩家信息（${hud.extra}）`);
    const px = () => page.evaluate(() => parseFloat(document.querySelector('.pball-paddle').style.getPropertyValue('--px')));
    const p0 = await px();
    await holdKey(page, 'a', 400);
    const p1 = await px();
    c.expect(p1 < p0 - 3, `paddle duo: 玩家 1 键盘应移动挡板（${p0} → ${p1}）`);
    await ctx.close();
  }
}

// ========== match 交互 ==========
async function matchInteractions(c) {
  // PC：翻两张配对成功、失败状态变化、计分。
  {
    const v = VIEWS[0];
    const ctx = await newContext(browser, v);
    const page = await ctx.newPage();
    attachErrors(page, 'match/PC', c);
    await openGame(page, base, 'match', 'solo', v);
    const faces = await page.evaluate(() => [...document.querySelectorAll('.match-card')].map((el) => el.textContent.trim()));
    const pairs = uniquePairs(faces);
    c.expect(pairs.length >= 1, 'match PC: 应能找到一对相同图案');
    if (pairs.length) {
      const [a, b] = pairs[0];
      await page.locator('.match-card').nth(a).click();
      await page.waitForTimeout(60);
      const flipped1 = await page.evaluate(() => document.querySelectorAll('.match-card.is-flipped').length);
      c.expect(flipped1 === 1, `match PC: 点第一张应翻开（实际 ${flipped1}）`);
      await page.locator('.match-card').nth(b).click();
      await page.waitForTimeout(80);
      const state = await page.evaluate(() => ({
        matched: document.querySelectorAll('.match-card.is-matched').length,
        score: document.getElementById('hud-score')?.textContent.trim(),
      }));
      c.expect(state.matched >= 2, `match PC: 配对成功应标记 matched（实际 ${state.matched}）`);
      c.expect(Number(state.score) > 0, `match PC: 配对成功应得分（${state.score}）`);
    }
    // 不匹配：找两张不同图案、未翻开的卡。
    const idx = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.match-card')];
      const face = (el) => el.textContent.trim();
      const open = cards.map((el, i) => ({ i, el, matched: el.classList.contains('is-matched'), f: face(el) }));
      const available = open.filter((x) => !x.matched);
      for (let i = 0; i < available.length; i += 1) {
        for (let j = i + 1; j < available.length; j += 1) {
          if (available[i].f !== available[j].f) return [available[i].i, available[j].i];
        }
      }
      return null;
    });
    if (idx) {
      await page.locator('.match-card').nth(idx[0]).click();
      await page.waitForTimeout(60);
      await page.locator('.match-card').nth(idx[1]).click();
      await page.waitForTimeout(80);
      const wrong = await page.evaluate(() => document.querySelectorAll('.match-card.is-wrong').length);
      c.expect(wrong >= 2, `match PC: 不匹配应有 is-wrong 反馈（实际 ${wrong}）`);
      await page.waitForTimeout(900);
      const cleared = await page.evaluate(() => document.querySelectorAll('.match-card.is-wrong').length);
      c.expect(cleared === 0, `match PC: 不匹配反馈应在延时后清除（实际 ${cleared}）`);
    }
    await ctx.close();
  }

  // 手机 tap 翻牌 + duo 轮流计分。
  {
    const v = VIEWS[2];
    const ctx = await newContext(browser, v);
    const page = await ctx.newPage();
    attachErrors(page, 'match/mobile', c);
    await openGame(page, base, 'match', 'duo', v);
    const box = await page.locator('.match-card').first().boundingBox();
    const faces = await page.evaluate(() => [...document.querySelectorAll('.match-card')].map((el) => el.textContent.trim()));
    const pairs = uniquePairs(faces);
    c.expect(pairs.length >= 1, 'match 手机: 应有可配对卡片');
    if (pairs.length) {
      const [a, b] = pairs[0];
      const ra = await page.locator('.match-card').nth(a).boundingBox();
      const rb = await page.locator('.match-card').nth(b).boundingBox();
      await tap(ctx, page, Math.round(ra.x + ra.width / 2), Math.round(ra.y + ra.height / 2));
      await page.waitForTimeout(60);
      await tap(ctx, page, Math.round(rb.x + rb.width / 2), Math.round(rb.y + rb.height / 2));
      await page.waitForTimeout(100);
      const state = await page.evaluate(() => ({
        matched: document.querySelectorAll('.match-card.is-matched').length,
        score: document.getElementById('hud-score')?.textContent.trim(),
      }));
      c.expect(state.matched >= 2, `match 手机: tap 配对应成功（实际 ${state.matched}）`);
      c.expect(state.score !== '0 : 0', `match duo: 配对应记分（${state.score}）`);
    }
    await ctx.close();
  }
}

async function main() {
  await waitForServer(base);
  browser = await chromium.launch({ channel: 'chrome', headless: true });

  for (const id of ['minefield', 'paddle', 'match']) {
    const c = new Checker();
    await layoutSweep(c, id, ['solo', 'duo']);
    if (id === 'minefield') await minefieldInteractions(c);
    if (id === 'paddle') await paddleInteractions(c);
    if (id === 'match') await matchInteractions(c);
    c.report(`${id} 真人模拟`);
  }

  const final = new Checker();
  final.expect(consoleErrors.length === 0, `所有页面不应有 console.error（共 ${consoleErrors.length} 条）`);
  final.report('控制台汇总');

  await browser.close();
}

try { await main(); } catch (err) {
  console.error('测试异常:', err.stack || err.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  stop();
}
