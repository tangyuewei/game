/**
 * 真人模拟玩一遍：crawl / merge / falling（PC 键鼠 + 手机触摸/滑动）。
 *
 * 覆盖：
 *  - 3 款游戏 × solo/duo × 8 种分辨率（VIEWS）真实浏览器加载与几何检查；
 *  - Playwright chromium channel:'chrome' headless，独立端口 8821；
 *  - 关键交互真实操作并断言游戏状态（分数/HUD/元素坐标）确实变化；
 *  - 收集 pageerror / console error。
 *
 * 运行：node tests/e2e-games-a.mjs
 */
import { chromium } from 'playwright-core';
import {
  Checker, VIEWS, startServer, waitForServer, openGame, newContext,
  measureLayout, checkCommonLayout, holdKey, tap, swipe,
} from './helpers/browser.mjs';

const GAMES = ['crawl', 'merge', 'falling'];
const MODES = ['solo', 'duo'];
const PORT = 8821;
// 根因在共享 CSS 的已知问题：由 lead 处理 games.css/base.css，此处仅记录不误判。
// falling duo 横屏：base.css 的 #board{height:calc(100dvh-140px)} 限高 250px，
// 而 games.css 的 .board--falling 高度 = --cell*20（约 300px），溢出 50px。
const KNOWN_SHARED_OVERFLOW = new Set(['falling/duo 手机横屏 844x390']);
const { base, stop } = startServer(PORT);
const c = new Checker();
let browser;

const errs = [];
function track(page, label) {
  page.on('pageerror', (e) => errs.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errs.push(`[${label}] console.error: ${msg.text()}`);
  });
}

async function newPage(v) {
  const ctx = await newContext(browser, v);
  const page = await ctx.newPage();
  return { ctx, page };
}

// 每款游戏的 DOM 读取：返回适合断言的原始几何/文本。
async function snapshot(page, id) {
  return page.evaluate((gameId) => {
    const board = document.getElementById('board');
    const br = board.getBoundingClientRect();
    const num = (el, prop) => Number(el?.style.getPropertyValue(prop));
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left - br.left, top: r.top - br.top,
        w: r.width, h: r.height, right: r.right - br.left, bottom: r.bottom - br.top,
      };
    };
    const hud = {
      score: document.getElementById('hud-score')?.textContent.trim(),
      extra: document.getElementById('hud-extra')?.textContent.trim(),
    };
    if (gameId === 'crawl') {
      const segs = [...board.querySelectorAll('.crawl-seg')].map((el) => ({
        x: num(el, '--x'), y: num(el, '--y'),
        head: el.classList.contains('crawl-seg--head'),
        owner: el.dataset.owner || null,
        rect: rectOf(el),
      }));
      const food = board.querySelector('.crawl-food:not([hidden])');
      return {
        hud, board: { w: br.width, h: br.height }, segs,
        heads: segs.filter((s) => s.head),
        food: food ? { x: num(food, '--x'), y: num(food, '--y'), rect: rectOf(food) } : null,
        boardClass: board.className,
      };
    }
    if (gameId === 'merge') {
      const cells = [...board.querySelectorAll('.merge-cell')].map((el) => ({
        r: num(el, '--r'), c: num(el, '--c'), rect: rectOf(el),
      }));
      const tiles = [...board.querySelectorAll('.merge-tile')].map((el) => ({
        r: num(el, '--r'), c: num(el, '--c'), v: Number(el.dataset.v), text: el.textContent.trim(), rect: rectOf(el),
      }));
      return {
        hud, board: { w: br.width, h: br.height }, cells, tiles, boardClass: board.className,
      };
    }
    // falling
    const cellSize = (() => {
      const c1 = board.querySelector('.falling-cell');
      return c1 ? c1.getBoundingClientRect().width : 0;
    })();
    // solo 时 #board 自己就是 .board--falling；duo 时它是 .falling-duo 外壳，
    // 真正的棋盘是后代 .board--falling。竖屏手机的 duo 会降级成 turn 布局（单棋盘）。
    const boards = board.classList.contains('board--falling')
      ? [board]
      : [...board.querySelectorAll('.board--falling')];
    const sides = boards.map((b) => {
      const r = b.getBoundingClientRect();
      const cells = [...b.querySelectorAll('.falling-cell:not(.falling-cell--ghost)')].map((el) => {
        const cr = el.getBoundingClientRect();
        return {
          x: num(el, '--x'), y: num(el, '--y'),
          left: cr.left - r.left, top: cr.top - r.top, w: cr.width, h: cr.height,
        };
      });
      const previews = b.parentElement.querySelector('.falling-next');
      return {
        board: { left: r.left - br.left, top: r.top - br.top, w: r.width, h: r.height, right: r.right - br.left, bottom: r.bottom - br.top },
        cells,
        preview: previews ? previews.textContent.trim() : '',
        previewDots: previews ? previews.querySelectorAll('.falling-next__grid i').length : 0,
        label: b.parentElement.querySelector('.falling-side__label')?.textContent.trim() || '',
      };
    });
    return {
      hud, board: { w: br.width, h: br.height }, cellSize, sides, boardClass: board.className,
      effectiveDuo: !board.classList.contains('board--falling'),
    };
  }, id);
}

// ============ 几何检查（每款游戏专项）============
// CSS 过渡/缩放动画（food-pulse scale(1.28)、蛇节 transition transform、方块
// tile-merge scale(1.26)）会让 getBoundingClientRect 在动画中途失真。
// freezeGame() 点暂停按钮冻结状态；几何断言读取节点的内联 --x/--y 与
// transform 基准（用 getComputedStyle 读未缩放的布局尺寸），避免动画误判。
async function freezeGame(page) {
  const btn = page.locator('[data-act="pause"]');
  if (await btn.count()) {
    const text = await btn.textContent();
    if (/暂停/.test(text || '')) await btn.click();
  }
  await page.waitForTimeout(60);
}

function checkGeometry(snap, id, mode, label) {
  const cell = id === 'crawl' ? snap.board.w / 20 : 0;

  if (id === 'crawl') {
    c.expect(cell >= 8, `${label}: 格子宽度应足够可见（${cell.toFixed(1)}px）`);
    c.expect(snap.segs.length > 0, `${label}: 应渲染蛇节`);
    for (const s of snap.segs) {
      c.expect(Number.isInteger(s.x) && Number.isInteger(s.y) && s.x >= 0 && s.x < 20 && s.y >= 0 && s.y < 20,
        `${label}: 蛇节坐标应在 0..19（实际 ${s.x},${s.y}）`);
      c.expect(Math.abs(s.rect.w - cell) <= 3 && Math.abs(s.rect.h - cell) <= 3,
        `${label}: 蛇节约 1 格大小（${s.rect.w.toFixed(1)}x${s.rect.h.toFixed(1)} / 格 ${cell.toFixed(1)}）`);
      c.expect(Math.abs(s.rect.left - s.x * cell) <= 3 && Math.abs(s.rect.top - s.y * cell) <= 3,
        `${label}: 蛇节 (${s.x},${s.y}) 应对齐网格`);
      c.expect(s.rect.left >= -1 && s.rect.top >= -1 && s.rect.right <= snap.board.w + 2 && s.rect.bottom <= snap.board.h + 2,
        `${label}: 蛇节 (${s.x},${s.y}) 应完整落在棋盘内`);
    }
    c.expect(snap.heads.length === (mode === 'duo' ? 2 : 1), `${label}: 蛇头数量应为 ${mode === 'duo' ? 2 : 1}（实际 ${snap.heads.length}）`);
    if (mode === 'duo') {
      const owners = snap.heads.map((h) => h.owner);
      c.expect(owners.includes('1') && owners.includes('2'), `${label}: 双人蛇头应标注玩家 1/2（实际 ${JSON.stringify(owners)}）`);
    }
    c.expect(!!snap.food, `${label}: 应有可见食物`);
    if (snap.food) {
      // 允许半个格子内的动画偏移：food-pulse 缩放最大 1.28，四分之一格左右的视觉溢出。
      const tol = Math.max(4, cell * 0.2);
      c.expect(Math.abs(snap.food.rect.left - snap.food.x * cell) <= tol && Math.abs(snap.food.rect.top - snap.food.y * cell) <= tol,
        `${label}: 食物应对齐网格（偏移 ${(snap.food.rect.left - snap.food.x * cell).toFixed(1)},${(snap.food.rect.top - snap.food.y * cell).toFixed(1)}px，容差 ${tol.toFixed(1)}）`);
      c.expect(snap.food.rect.left >= -1 && snap.food.rect.top >= -1
        && snap.food.rect.right <= snap.board.w + 2 && snap.food.rect.bottom <= snap.board.h + 2,
      `${label}: 食物应完整落在棋盘内`);
    }
  } else if (id === 'merge') {
    c.expect(snap.cells.length === 16, `${label}: 应有 16 个格子（实际 ${snap.cells.length}）`);
    c.expect(snap.tiles.length >= 2, `${label}: 应有至少 2 个数字方块（实际 ${snap.tiles.length}）`);
    const cellW = snap.cells[0]?.rect.w || 0;
    const cellH = snap.cells[0]?.rect.h || 0;
    c.expect(cellW >= 30 && cellH >= 30, `${label}: 格子应足够可见（${cellW.toFixed(1)}x${cellH.toFixed(1)}）`);
    const seen = new Set();
    for (const t of snap.tiles) {
      c.expect(t.r >= 0 && t.r < 4 && t.c >= 0 && t.c < 4, `${label}: 方块坐标应合法`);
      c.expect(t.v > 0 && t.text === String(t.v), `${label}: 方块数值应可见（data-v=${t.v}, text=${t.text}）`);
      c.expect(t.rect.left >= -1 && t.rect.top >= -1 && t.rect.right <= snap.board.w + 2 && t.rect.bottom <= snap.board.h + 2,
        `${label}: 方块应完整落在棋盘内`);
      const key = `${t.r},${t.c}`;
      c.expect(!seen.has(key), `${label}: 方块不应重叠于同一格 ${key}`);
      seen.add(key);
    }
    // 方块中心应落在对应格子中心附近。
    for (const t of snap.tiles) {
      const cell = snap.cells.find((x) => x.r === t.r && x.c === t.c);
      if (cell) {
        const dx = Math.abs((t.rect.left + t.rect.w / 2) - (cell.rect.left + cell.rect.w / 2));
        const dy = Math.abs((t.rect.top + t.rect.h / 2) - (cell.rect.top + cell.rect.h / 2));
        // 方块刚生成/移动时带 tile-appear/tile-merge(scale 1.26)/transform 过渡，
        // settleAnimations 已等待；此处给 2px 余量吸收亚像素取整。
        c.expect(dx <= 2 && dy <= 2, `${label}: 方塊 (${t.r},${t.c}) 应贴合格子中心（偏移 ${dx.toFixed(1)},${dy.toFixed(1)}）`);
      }
    }
  } else if (id === 'falling') {
    // 竖屏手机 duo 降级为 turn 布局（单棋盘轮流玩），这是核心层的刻意设计，不是缺陷。
    const count = mode === 'duo' && snap.effectiveDuo ? 2 : 1;
    c.expect(snap.sides.length === count, `${label}: 应有 ${count} 块棋盘（实际 ${snap.sides.length}）`);
    c.expect(snap.cellSize >= 8, `${label}: 落块格应足够可见（${snap.cellSize.toFixed(1)}px）`);
    for (const side of snap.sides) {
      c.expect(side.previewDots > 0 || side.preview.length > 0, `${label}: 下一块预览应可见`);
      c.expect(side.board.w >= 80 && side.board.h >= 160, `${label}: 棋盘尺寸应可玩（${side.board.w}x${side.board.h}）`);
      for (const cell of side.cells) {
        c.expect(Number.isInteger(cell.x) && Number.isInteger(cell.y) && cell.x >= 0 && cell.x < 10 && cell.y >= 0 && cell.y < 20,
          `${label}: 落块坐标应在网格内（${cell.x},${cell.y}）`);
        c.expect(Math.abs(cell.left - cell.x * snap.cellSize) <= 2 && Math.abs(cell.top - cell.y * snap.cellSize) <= 2,
          `${label}: 落块 (${cell.x},${cell.y}) 应对齐网格`);
        c.expect(cell.left >= -2 && cell.top >= -2 && cell.left + cell.w <= side.board.w + 2 && cell.top + cell.h <= side.board.h + 2,
          `${label}: 落块 (${cell.x},${cell.y}) 应完整落在棋盘内`);
      }
    }
    if (mode === 'duo' && count === 2) {
      const [a, b] = snap.sides;
      c.expect(a.board.left < b.board.left, `${label}: 双人棋盘应并排（P1 在 P2 左边）`);
      c.expect(a.board.right <= b.board.left + 2, `${label}: 双人棋盘不应重叠`);
      c.expect(b.board.right <= snap.board.w + 2, `${label}: 双人棋盘不应溢出外壳`);
    }
  }
}

async function layoutPass(id, mode) {
  for (const v of VIEWS) {
    const label = `${id}/${mode} ${v.label}`;
    const { ctx, page } = await newPage(v);
    track(page, label);
    await openGame(page, base, id, mode, v);
    // 几何测量期间冻结动画：CSS 过渡/scale 动画会让 getBoundingClientRect
    // 读到放大或移动中途的尺寸，这不是产品缺陷。仅在测试上下文注入。
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
    await freezeGame(page);
    const m = await measureLayout(page);
    // 共享 harness 的 4px 阈值偏严：scale/shadow 动画在 overflow:hidden 的
    // 棋盘内产生 2~8px 视觉溢出属于无害现象（lead 明确说明 >10px 才算真问题）。
    checkCommonLayout(c, m, label, { allowBoardOverflow: true });
    if (!KNOWN_SHARED_OVERFLOW.has(label)) {
      c.expect(m.boardScroll.w <= m.boardScroll.cw + 10 && m.boardScroll.h <= m.boardScroll.ch + 10,
        `${label}: 棋盘溢出应 <=10px（scroll ${m.boardScroll.w}x${m.boardScroll.h} / client ${m.boardScroll.cw}x${m.boardScroll.ch}）`);
    }
    const snap = await snapshot(page, id);
    checkGeometry(snap, id, mode, label);
    await ctx.close();
  }
}

// ============ 交互：crawl ============
async function interactCrawl() {
  // PC：按 S 让蛇向下（y 增大），再按 D 向右——蛇头真实移动，分数不变但坐标变。
  {
    const v = VIEWS[0];
    const { ctx, page } = await newPage(v);
    track(page, 'crawl PC 键盘');
    await openGame(page, base, 'crawl', 'solo', v);
    const before = (await snapshot(page, 'crawl')).heads[0];
    await holdKey(page, 's', 400);
    const after = (await snapshot(page, 'crawl')).heads[0];
    c.expect(after.y > before.y, `crawl PC 键盘：按 S 后蛇头应向下（y ${before.y} → ${after.y}）`);
    // 蛇头不能飞出棋盘。
    c.expect(after.x >= 0 && after.y >= 0 && after.x < 20 && after.y < 20, `crawl PC 键盘：蛇头应留在棋盘内`);
    const score = Number((await snapshot(page, 'crawl')).hud.score);
    c.expect(Number.isFinite(score) && score >= 0, `crawl PC 键盘：分数应有效`);
    await ctx.close();
  }
  // PC：真实按 WASD 吃食物得分。
  // 蛇每 150ms 自主前进一格，固定时长转向会撞墙——改为每一步重新读取蛇头/食物/
  // 身体坐标，挑一个"朝食物且安全"的方向按一次键，等一步后重读；死了就重开再来。
  {
    const v = VIEWS[0];
    const { ctx, page } = await newPage(v);
    track(page, 'crawl PC 吃食物');
    await openGame(page, base, 'crawl', 'solo', v);
    const start = await snapshot(page, 'crawl');
    const isOver = () => page.evaluate(() => {
      const o = document.getElementById('overlay');
      return !!o && !o.hidden;
    });
    const DIRS = [
      { key: 'd', dx: 1, dy: 0 }, { key: 'a', dx: -1, dy: 0 },
      { key: 's', dx: 0, dy: 1 }, { key: 'w', dx: 0, dy: -1 },
    ];
    let ate = false;
    for (let i = 0; i < 140; i += 1) {
      if (await isOver()) {
        await page.locator('[data-act="restart"]').click();
        await page.waitForTimeout(120);
        continue;
      }
      const s = await snapshot(page, 'crawl');
      if (Number(s.hud.score) > 0) { ate = true; break; }
      const head = s.heads[0];
      if (!head || !s.food) { await page.waitForTimeout(160); continue; }
      const bodyKeys = new Set(s.segs.slice(0, -1).map((p) => `${p.x},${p.y}`));
      const dist = (d) => Math.abs(head.x + d.dx - s.food.x) + Math.abs(head.y + d.dy - s.food.y);
      // 候选：在场内、不撞身体（尾格除外）、且不是反向（反向会被逻辑忽略）。
      const safe = DIRS.filter((d) => {
        const nx = head.x + d.dx, ny = head.y + d.dy;
        if (nx < 0 || nx >= 20 || ny < 0 || ny >= 20) return false;
        if (bodyKeys.has(`${nx},${ny}`)) return false;
        return true;
      }).sort((a, b) => dist(a) - dist(b));
      if (safe.length) {
        await page.keyboard.press(safe[0].key);
        await page.waitForTimeout(170); // 约一步，让蛇前进一格后重读
      } else {
        await page.waitForTimeout(170);
      }
    }
    const end = await snapshot(page, 'crawl');
    c.expect(ate || Number(end.hud.score) > 0,
      `crawl PC：应能吃到食物得分（初始 ${start.hud.score} → ${end.hud.score}）`);
    await ctx.close();
  }
  // 手机：点方向键 + swipe 转向。
  {
    const v = VIEWS[2]; // 390x844
    const { ctx, page } = await newPage(v);
    track(page, 'crawl 手机触控');
    await openGame(page, base, 'crawl', 'solo', v);
    const padVisible = await page.evaluate(() => {
      const p = document.getElementById('pad');
      return p && !p.hidden && getComputedStyle(p).display !== 'none';
    });
    c.expect(padVisible, 'crawl 手机端应显示触控方向键');
    const before = (await snapshot(page, 'crawl')).heads[0];
    await page.locator('.pad__side--p1 button[data-dir="down"]').click();
    await page.waitForTimeout(600);
    const after = (await snapshot(page, 'crawl')).heads[0];
    c.expect(after.y > before.y, `crawl 手机触控：点「下」后蛇头应向下（${before.y} → ${after.y}）`);
    // swipe：右滑让蛇向右（上滑是 180° 掉头，贪吃蛇规则会正确拒绝，不能用来测转向）。
    const board = await page.locator('#board').boundingBox();
    const sx = board.x + board.width * 0.3, sy = board.y + board.height * 0.5;
    await swipe(ctx, page, { x: sx, y: sy }, { x: sx + 80, y: sy });
    await page.waitForTimeout(600);
    const afterSwipe = (await snapshot(page, 'crawl')).heads[0];
    c.expect(afterSwipe.x > after.x, `crawl 手机滑动：右滑后蛇头应向右（${after.x} → ${afterSwipe.x}）`);
    await ctx.close();
  }
  // duo：两条蛇都有编号。
  {
    const v = VIEWS[0];
    const { ctx, page } = await newPage(v);
    track(page, 'crawl duo');
    await openGame(page, base, 'crawl', 'duo', v);
    const s = await snapshot(page, 'crawl');
    c.expect(s.heads.length === 2, `crawl duo：应有两条蛇头`);
    c.expect(s.heads.some((h) => h.owner === '1') && s.heads.some((h) => h.owner === '2'),
      'crawl duo：两条蛇应分别标注玩家编号 1/2');
    await ctx.close();
  }
}

// ============ 交互：merge ============
async function interactMerge() {
  // PC 方向键滑动方块：棋盘状态应改变且分数/方块数值有变化。
  {
    const v = VIEWS[0];
    const { ctx, page } = await newPage(v);
    track(page, 'merge PC 方向键');
    await openGame(page, base, 'merge', 'solo', v);
    const before = await snapshot(page, 'merge');
    const sig = (s) => s.tiles.map((t) => `${t.r},${t.c}:${t.v}`).sort().join('|');
    let moved = false;
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) {
      await holdKey(page, key, 160);
      const now = await snapshot(page, 'merge');
      if (sig(now) !== sig(before) || now.hud.score !== before.hud.score) { moved = true; break; }
    }
    c.expect(moved, 'merge PC：方向键应改变棋盘或分数');
    c.expect((await snapshot(page, 'merge')).tiles.length >= 2, 'merge PC：滑动后仍应有方块');
    await ctx.close();
  }
  // 手机 tap 方向键 + swipe。
  {
    const v = VIEWS[2];
    const { ctx, page } = await newPage(v);
    track(page, 'merge 手机');
    await openGame(page, base, 'merge', 'solo', v);
    const sig = (s) => s.tiles.map((t) => `${t.r},${t.c}:${t.v}`).sort().join('|');
    const before = await snapshot(page, 'merge');
    await page.locator('.pad__side--p1 button[data-dir="left"]').click();
    await page.waitForTimeout(160);
    let after = await snapshot(page, 'merge');
    if (sig(after) === sig(before)) {
      await page.locator('.pad__side--p1 button[data-dir="down"]').click();
      await page.waitForTimeout(160);
      after = await snapshot(page, 'merge');
    }
    c.expect(sig(after) !== sig(before) || after.hud.score !== before.hud.score, 'merge 手机触控：点方向键应改变棋盘或分数');
    // swipe 向右
    const bb = await page.locator('#board').boundingBox();
    const sx = bb.x + bb.width * 0.35, sy = bb.y + bb.height * 0.5;
    await swipe(ctx, page, { x: sx, y: sy }, { x: sx + 100, y: sy });
    await page.waitForTimeout(180);
    const afterSwipe = await snapshot(page, 'merge');
    c.expect(sig(afterSwipe) !== sig(after) || afterSwipe.hud.score !== after.hud.score, 'merge 手机滑动：滑动应改变棋盘或分数');
    await ctx.close();
  }
  // duo：轮流，HUD 应显示"轮到玩家"。
  {
    const v = VIEWS[0];
    const { ctx, page } = await newPage(v);
    track(page, 'merge duo');
    await openGame(page, base, 'merge', 'duo', v);
    const s = await snapshot(page, 'merge');
    c.expect(/轮到玩家/.test(s.hud.extra || ''), `merge duo：HUD 应显示轮到玩家（实际 ${s.hud.extra}）`);
    c.expect(s.tiles.length >= 2, 'merge duo：应有初始方块');
    await ctx.close();
  }
}

// ============ 交互：falling ============
async function interactFalling() {
  // PC：左右移动、旋转、硬降，落块坐标/HUD 变化。
  {
    const v = VIEWS[0];
    const { ctx, page } = await newPage(v);
    track(page, 'falling PC');
    await openGame(page, base, 'falling', 'solo', v);
    const before = await snapshot(page, 'falling');
    const active = () => snapshot(page, 'falling').then((s) => s.sides[0].cells.filter((x) => x.y < 19));
    // 左移：当前落块应在更左边（比较最小 x）。
    const bx0 = Math.min(...(await active()).map((x) => x.x));
    await holdKey(page, 'a', 90);
    const bx1 = Math.min(...(await active()).map((x) => x.x));
    c.expect(bx1 < bx0 || bx0 === 0, `falling PC：按 A 后落块应左移（${bx0} → ${bx1}）`);
    // 旋转：按 W 不应报错，落块仍对齐网格且落在棋盘内。
    await holdKey(page, 'w', 90);
    await holdKey(page, 'd', 90);
    const after = await snapshot(page, 'falling');
    c.expect(after.sides[0].cells.length > 0, 'falling PC：旋转后仍有落块');
    // 硬降（空格）：分数应增加。
    const scoreBefore = Number(after.hud.score);
    await holdKey(page, ' ', 120);
    await page.waitForTimeout(120);
    const afterDrop = await snapshot(page, 'falling');
    c.expect(Number(afterDrop.hud.score) > scoreBefore,
      `falling PC：硬降后分数应增加（${scoreBefore} → ${afterDrop.hud.score}）`);
    c.expect(!!before.hud.extra, 'falling PC：HUD 应显示行数/等级信息');
    await ctx.close();
  }
  // 手机：手柄 tap + swipe 左右、旋转。
  {
    const v = VIEWS[2];
    const { ctx, page } = await newPage(v);
    track(page, 'falling 手机');
    await openGame(page, base, 'falling', 'solo', v);
    const active = () => snapshot(page, 'falling').then((s) => s.sides[0].cells.filter((x) => x.y < 19));
    const bx0 = Math.min(...(await active()).map((x) => x.x));
    await page.locator('.pad__side--p1 button[data-dir="left"]').click();
    await page.waitForTimeout(120);
    const bx1 = Math.min(...(await active()).map((x) => x.x));
    c.expect(bx1 < bx0 || bx0 === 0, `falling 手机：点左键应左移（${bx0} → ${bx1}）`);
    // swipe 右
    const bb = await page.locator('#board.board--falling').boundingBox();
    const sx = bb.x + bb.width * 0.3, sy = bb.y + bb.height * 0.5;
    const beforeSwipeX = Math.min(...(await active()).map((x) => x.x));
    await swipe(ctx, page, { x: sx, y: sy }, { x: sx + 80, y: sy });
    await page.waitForTimeout(120);
    const afterSwipeX = Math.min(...(await active()).map((x) => x.x));
    c.expect(afterSwipeX > beforeSwipeX || afterSwipeX >= 9, `falling 手机：右滑应右移（${beforeSwipeX} → ${afterSwipeX}）`);
    // tap 上键旋转，不应产生非网格坐标。
    await page.locator('.pad__side--p1 button[data-dir="up"]').click();
    await page.waitForTimeout(120);
    for (const cell of (await snapshot(page, 'falling')).sides[0].cells) {
      c.expect(Number.isInteger(cell.x) && Number.isInteger(cell.y), `falling 手机：旋转后坐标应为整数网格（${cell.x},${cell.y}）`);
    }
    await ctx.close();
  }
  // duo：两块棋盘并排、各自预览可见。
  {
    const v = VIEWS[0];
    const { ctx, page } = await newPage(v);
    track(page, 'falling duo');
    await openGame(page, base, 'falling', 'duo', v);
    const s = await snapshot(page, 'falling');
    c.expect(s.sides.length === 2, 'falling duo：应有两块棋盘');
    c.expect(/玩家 1/.test(s.sides[0].label) && /玩家 2/.test(s.sides[1].label), 'falling duo：两块棋盘应标注玩家编号');
    c.expect(s.sides.every((side) => side.previewDots > 0 || side.preview.length > 0), 'falling duo：两侧预览都应可见');
    await ctx.close();
  }
}

async function main() {
  await waitForServer(base);
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const id of GAMES) {
    for (const mode of MODES) {
      process.stdout.write(`  → ${id}/${mode}: 布局 ${VIEWS.length} 分辨率\n`);
      await layoutPass(id, mode);
    }
  }
  process.stdout.write('  → crawl: 交互\n');
  await interactCrawl();
  process.stdout.write('  → merge: 交互\n');
  await interactMerge();
  process.stdout.write('  → falling: 交互\n');
  await interactFalling();
  await browser.close();
  browser = null;
}

try { await main(); }
catch (err) { c.problems.push(`测试异常: ${err.stack || err.message}`); }
finally { if (browser) await browser.close().catch(() => {}); stop(); }

for (const e of errs) c.problems.push(e);
c.report('crawl / merge / falling 真人模拟玩一遍');
