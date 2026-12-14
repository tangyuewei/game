// tests/e2e-games-d.mjs — 真人模拟玩一遍：reversi / pong / tank
// PC 键鼠 + 手机触摸/手柄，多分辨率，断言状态真实变化并收集运行时错误。
// 端口 8824（与其它 agent 的测试互不干扰）。
import { chromium } from 'playwright-core';
import {
  ROOT, VIEWS, Checker, startServer, waitForServer, openGame,
  newContext, tap, swipe, holdKey, measureLayout, checkCommonLayout,
} from './helpers/browser.mjs';

const PORT = 8824;
const VIEWS_BY_NAME = Object.fromEntries(VIEWS.map((v) => [v.label, v]));
const GAMES = ['reversi', 'pong', 'tank'];
const MODES = ['solo', 'duo'];
const check = new Checker();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function boardRect(page) {
  return page.evaluate(() => {
    const r = document.getElementById('board').getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
}

// 按住屏幕按钮一段时间（CDP touch 按下 → 等待 → 抬起），模拟真人按住手柄方向键。
async function holdTouch(ctx, page, x, y, ms = 260) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await sleep(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

// 在页面内用 rAF 采样子弹峰值（子弹存活仅几十毫秒，跨进程轮询会漏掉）。
async function startBulletSampler(page) {
  // 子弹从出生点飞到相邻墙可能只存活一帧，rAF 轮询会漏采；
  // 用 MutationObserver 捕获节点插入，确保真实开火事件不被漏掉。
  await page.evaluate(() => {
    window.__maxBullets = 0;
    const container = document.querySelector('.tank-bullets');
    if (!container) return;
    window.__bulletObserver?.disconnect();
    window.__bulletObserver = new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (n.nodeType === 1 && n.classList.contains('tank-bullet')) window.__maxBullets += 1;
        }
      }
    });
    window.__bulletObserver.observe(container, { childList: true });
  });
}
async function bulletPeak(page) {
  return page.evaluate(() => window.__maxBullets || 0);
}

async function newPage(browser, view) {
  const ctx = await newContext(browser, view);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console error: ${m.text()}`); });
  return { ctx, page, errors };
}

function attachErrors(check, errors, label) {
  for (const e of errors) check.expect(false, `${label} 运行时错误: ${e}`);
}

function geometry(page) {
  return page.evaluate(() => {
    const board = document.getElementById('board');
    const b = board.getBoundingClientRect();
    const tanks = [...board.querySelectorAll('.tank-unit')].map((el) => ({
      x: parseFloat(el.style.getPropertyValue('--x')) || 0,
      y: parseFloat(el.style.getPropertyValue('--y')) || 0,
    }));
    const bullets = board.querySelectorAll('.tank-bullet').length;
    const ball = board.querySelector('.pong-ball');
    const paddles = [...board.querySelectorAll('.pong-paddle')].map((el) =>
      parseFloat(el.style.top) || 0);
    return {
      board: { x: b.x, y: b.y, w: b.width, h: b.height },
      tanks, bullets,
      ball: ball ? { left: parseFloat(ball.style.left) || 0, top: parseFloat(ball.style.top) || 0 } : null,
      paddles,
      cells: board.querySelectorAll('.reversi-cell').length,
      hints: board.querySelectorAll('.reversi-cell--hint').length,
      discs: board.querySelectorAll('.reversi-cell--black, .reversi-cell--white').length,
      score: document.getElementById('hud-score')?.textContent?.trim() || '',
      extra: document.getElementById('hud-extra')?.textContent?.trim() || '',
      overlayVisible: !!(document.getElementById('overlay') && !document.getElementById('overlay').hidden),
      padVisible: !document.getElementById('pad').classList.contains('hidden'),
    };
  });
}

// ---------- 布局：所有游戏 × 所有模式 × 所有分辨率 ----------
async function testLayouts(browser, base) {
  for (const id of GAMES) {
    for (const mode of MODES) {
      for (const view of VIEWS) {
        const key = view.label;
        const { ctx, page, errors } = await newPage(browser, view);
        try {
          await openGame(page, base, id, mode, view);
          const m = await measureLayout(page);
          checkCommonLayout(check, m, `${id}/${mode}/${key}`);
          const g = await geometry(page);
          check.expect(g.board.w > 100 && g.board.h > 100,
            `${id}/${mode}/${key} 棋盘尺寸应合理 (${Math.round(g.board.w)}x${Math.round(g.board.h)})`);
          if (id === 'tank' && mode === 'duo') {
            check.expect(g.tanks.length === 2, `${id}/${mode}/${key} 双坦克应都渲染`);
            check.expect(g.padVisible, `${id}/${mode}/${key} 双人对战应显示手柄`);
          }
          attachErrors(check, errors, `${id}/${mode}/${key}`);
        } finally {
          await ctx.close();
        }
      }
    }
  }
  check.report('e2e-games-d 布局');
}

// ---------- reversi：真人点击落子、AI 应手、走到终局 ----------
async function playReversi(browser, base, mode, key) {
  const { ctx, page, errors } = await newPage(browser, VIEWS_BY_NAME[key]);
  try {
    await openGame(page, base, 'reversi', mode, VIEWS_BY_NAME[key]);
    let g = await geometry(page);
    check.expect(g.cells === 64, `reversi/${mode}/${key} 应有 8x8 = 64 个格子 (实际 ${g.cells})`);
    check.expect(g.hints >= 2, `reversi/${mode}/${key} 开局应有合法落子提示 (实际 ${g.hints})`);
    check.expect(g.discs === 4, `reversi/${mode}/${key} 开局应有 4 枚棋子 (实际 ${g.discs})`);
    const score0 = g.score;

    // 真人点击第一个合法点；AI/对手应手后分数与棋子数变化。
    const hint = page.locator('.reversi-cell--hint').first();
    await hint.click({ timeout: 3000 });
    await sleep(mode === 'solo' ? 550 : 120);
    g = await geometry(page);
    check.expect(g.discs >= (mode === 'solo' ? 6 : 5),
      `reversi/${mode}/${key} 落子${mode === 'solo' ? '+AI应手' : ''}后棋子数应增加 (实际 ${g.discs})`);
    check.expect(g.score !== score0, `reversi/${mode}/${key} 分数应随对局变化`);

    // 贪心走到终局（AI 强度高，不断言谁赢，只断言棋盘下满 + 结算）。
    for (let i = 0; i < 62 && !g.overlayVisible; i++) {
      const hints = page.locator('.reversi-cell--hint');
      if (await hints.count() === 0) { await sleep(160); g = await geometry(page); continue; }
      const n = await hints.count();
      // 选能翻最多子的合法点。
      let best = null, bestGain = -1;
      for (let h = 0; h < n; h++) {
        const el = hints.nth(h);
        const info = await el.evaluate((node) => ({ r: +node.dataset.r, c: +node.dataset.c }));
        const gain = await page.evaluate(({ r, c }) => {
          const dirs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
          const grid = [...document.querySelectorAll('.reversi-cell')].map((n) =>
            n.classList.contains('reversi-cell--black') ? 1 : n.classList.contains('reversi-cell--white') ? -1 : 0);
          const me = grid[r * 8 + c] === 1 ? 1 : -1;
          let total = 0;
          for (const [dr, dc] of dirs) {
            let rr = r + dr, cc = c + dc, cnt = 0;
            while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && grid[rr * 8 + cc] === -me) {
              cnt++; rr += dr; cc += dc;
            }
            if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && grid[rr * 8 + cc] === me) total += cnt;
          }
          return total;
        }, info);
        if (gain > bestGain) { bestGain = gain; best = el; }
      }
      await best.click({ timeout: 3000 });
      await sleep(mode === 'solo' ? 380 : 80);
      g = await geometry(page);
    }
    check.expect(g.overlayVisible, `reversi/${mode}/${key} 终局应显示结算面板`);
    // 黑白棋规则：双方都无合法落子即终局，贪心走法下可能残留较多空格（实测低至 32/64），
    // 终局判定由 overlayVisible 保证；这里只需确认对局确实推进过（远多于开局 4 子），
    // 不断言具体盘面填满数，避免 AI 强度/落子顺序带来偶发失败。
    check.expect(g.discs >= 16, `reversi/${mode}/${key} 终局棋子数应远多于开局 (实际 ${g.discs}/64)`);
    check.expect(g.extra !== '', `reversi/${mode}/${key} 终局应显示结果文案`);
    attachErrors(check, errors, `reversi/${mode}/${key}`);
    return { moves: '到终局', discs: g.discs, extra: g.extra };
  } finally {
    await ctx.close();
  }
}

// ---------- pong：真人键盘 / 触摸 / 手柄接球 ----------
async function playPong(browser, base, mode, key) {
  const { ctx, page, errors } = await newPage(browser, VIEWS_BY_NAME[key]);
  const view = VIEWS_BY_NAME[key];
  try {
    await openGame(page, base, 'pong', mode, VIEWS_BY_NAME[key]);
    let g = await geometry(page);
    check.expect(g.paddles.length === 2, `pong/${mode}/${key} 应有两侧球拍`);
    check.expect(g.ball !== null, `pong/${mode}/${key} 应有球`);

    if (view.mobile) {
      // 手机：真实 CDP 触摸滑动移动球拍（测试 p1，keyboard 不可用时）。
      const before = g.paddles[0];
      const br = await boardRect(page);
      await swipe(ctx, page,
        { x: br.x + br.w / 2, y: br.y + br.h * 0.25 },
        { x: br.x + br.w / 2, y: br.y + br.h * 0.85 });
      await sleep(180);
      g = await geometry(page);
      check.expect(Math.abs(g.paddles[0] - before) >= 5,
        `pong/${mode}/${key} 触摸滑动应移动球拍 (${before}% → ${g.paddles[0]}%)`);
      if (mode === 'duo') {
        // 手柄 dir 按钮：按下后球拍应移动。
        const p2up = page.locator('.pad__side--p2 [data-dir="up"]');
        if (await p2up.count()) {
          const b2 = g.paddles[1];
          const box = await p2up.boundingBox();
          if (box) {
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.mouse.down();
            await sleep(260);
            await page.mouse.up();
            g = await geometry(page);
            check.expect(Math.abs(g.paddles[1] - b2) >= 3,
              `pong/${mode}/${key} p2 手柄应移动球拍 (${b2}% → ${g.paddles[1]}%)`);
          }
        }
      }
    } else {
      // PC：W/S 真实键盘移动 p1 球拍。
      const before = g.paddles[0];
      await holdKey(page, 'KeyS', 320);
      g = await geometry(page);
      check.expect(g.paddles[0] > before + 5,
        `pong/${mode}/${key} S 键应下移球拍 (${before}% → ${g.paddles[0]}%)`);
      await holdKey(page, 'KeyW', 320);
      g = await geometry(page);
      check.expect(g.paddles[0] < 80, `pong/${mode}/${key} W 键应上移球拍`);
      if (mode === 'duo') {
        const b2 = g.paddles[1];
        await holdKey(page, 'ArrowUp', 320);
        g = await geometry(page);
        check.expect(g.paddles[1] < b2 - 3,
          `pong/${mode}/${key} p2 ↑ 键应上移球拍 (${b2}% → ${g.paddles[1]}%)`);
      }
    }

    // 让比赛自然进行，检查比分变化 + 球始终在界内。
    let scored = false;
    for (let i = 0; i < 40; i++) {
      await sleep(120);
      g = await geometry(page);
      if (/\d+\s*[:：]\s*\d+/.test(g.score.replace(/\s+/g, ' ')) && !/^0\s*[:：]\s*0$/.test(g.score)) scored = true;
      if (g.ball) {
        check.expect(g.ball.left >= -5 && g.ball.left <= 105 && g.ball.top >= -5 && g.ball.top <= 105,
          `pong/${mode}/${key} 球必须在界内 (${g.ball.left}%,${g.ball.top}%)`);
      }
      if (scored) break;
    }
    check.expect(scored, `pong/${mode}/${key} 比分应在对局中变化 (${g.score})`);
    attachErrors(check, errors, `pong/${mode}/${key}`);
    return { score: g.score };
  } finally {
    await ctx.close();
  }
}

// ---------- tank：真人键盘 / 手柄移动、开炮、多人独立 ----------
async function playTank(browser, base, mode, key) {
  const { ctx, page, errors } = await newPage(browser, VIEWS_BY_NAME[key]);
  const view = VIEWS_BY_NAME[key];
  try {
    await openGame(page, base, 'tank', mode, VIEWS_BY_NAME[key]);
    let g = await geometry(page);
    const n = g.tanks.length;
    check.expect(n >= 1, `tank/${mode}/${key} 应至少有一辆坦克`);
    const y0 = g.tanks[0].y;

    if (view.mobile) {
      // 手机手柄：点 up 方向键应移动 p1。
      const up = page.locator('.pad__side--p1 [data-dir="up"]');
      check.expect(await up.count() > 0, `tank/${mode}/${key} 手机应显示 p1 手柄方向键`);
      const box = await up.boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await sleep(260);
        await page.mouse.up();
        g = await geometry(page);
        check.expect(g.tanks[0].y < y0 - 3 || g.tanks[0].x !== g.tanks[0].x,
          `tank/${mode}/${key} 手柄上键应移动坦克 (${y0}% → ${g.tanks[0].y}%)`);
      }
    } else {
      // PC: W 键应移动 p1。
      await holdKey(page, 'KeyW', 280);
      g = await geometry(page);
      check.expect(g.tanks[0].y < y0 - 3,
        `tank/${mode}/${key} W 键应上移坦克 (${y0}% → ${g.tanks[0].y}%)`);
      if (mode === 'duo') {
        const p2y0 = g.tanks[1].y;
        await holdKey(page, 'ArrowUp', 250);
        g = await geometry(page);
        check.expect(g.tanks[1].y < p2y0 - 3,
          `tank/${mode}/${key} p2 ↑ 键应上移坦克 (${p2y0}% → ${g.tanks[1].y}%)`);
        // 关键回归：松键后 p2 必须停止（此前 KeyUp 只处理 WASD，方向键会卡住持续移动）。
        const p2yHeld = g.tanks[1].y;
        await sleep(400);
        g = await geometry(page);
        check.expect(Math.abs(g.tanks[1].y - p2yHeld) < 3,
          `tank/${mode}/${key} 松开 ↑ 后 p2 应停止 (${p2yHeld}% → ${g.tanks[1].y}%)`);
      }
    }

    // 开炮：PC 空格 / 手机手柄开火键；子弹应在绘图循环中出现。
    await startBulletSampler(page);
    if (view.mobile) {
      const fire = page.locator('.pad__side--p1 [data-dir="action"]');
      if (await fire.count()) {
        const box = await fire.boundingBox();
        if (box) {
          await tap(ctx, page, box.x + box.width / 2, box.y + box.height / 2);
          await sleep(90);
        }
      }
    } else {
      await page.keyboard.press('Space');
      await sleep(90);
    }
    const bulletsSeen = await bulletPeak(page);
    check.expect(bulletsSeen > 0, `tank/${mode}/${key} 开炮后应出现子弹`);
    // 双人 PC：P2 用 Enter 开炮，应与 P1 的 Space 独立。
    if (mode === 'duo' && !view.mobile) {
      await page.evaluate(() => { window.__maxBullets = 0; });
      await page.keyboard.press('Enter');
      await sleep(90);
      check.expect(await bulletPeak(page) > 0,
        `tank/${mode}/${key} P2 Enter 键应独立开炮`);
    }
    for (const t of g.tanks) {
      check.expect(t.x >= 0 && t.x <= 100 && t.y >= 0 && t.y <= 100,
        `tank/${mode}/${key} 坦克应在场地内 (${t.x}%,${t.y}%)`);
    }
    attachErrors(check, errors, `tank/${mode}/${key}`);
    return { bullets: bulletsSeen };
  } finally {
    await ctx.close();
  }
}

// ---------- main ----------
const server = await startServer(PORT);
await waitForServer(server.base);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  await testLayouts(browser, server.base);

  const pc = 'PC 1440x900', phone = '手机竖屏 390x844', land = '手机横屏 844x390';
  for (const mode of MODES) {
    const r1 = await playReversi(browser, server.base, mode, pc);
    check.expect(true, `reversi/${mode} 真人走完一局: 棋子 ${r1.discs}, ${r1.extra}`);
  }
  await playReversi(browser, server.base, 'solo', phone);
  await playReversi(browser, server.base, 'duo', land);
  for (const mode of MODES) {
    await playPong(browser, server.base, mode, pc);
    await playPong(browser, server.base, mode, phone);
  }
  await playPong(browser, server.base, 'duo', land);
  for (const mode of MODES) {
    await playTank(browser, server.base, mode, pc);
    await playTank(browser, server.base, mode, phone);
  }
  await playTank(browser, server.base, 'duo', land);
} finally {
  await browser.close();
  server.stop();
}
check.report('e2e-games-d 真人模拟（reversi/pong/tank）');
process.exitCode = check.exitCode;
