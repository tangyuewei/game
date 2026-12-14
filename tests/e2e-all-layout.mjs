/**
 * 15 款游戏 × 单人/双人 × 8 种分辨率：真人视角通用布局体检。
 * 检查棋盘是否可见/完整落在视口/内部溢出/控制按钮是否被遮挡。
 * 作为快速定位"太大/看不到/被裁切"类问题的第一道网。
 */
import { Checker, VIEWS, startServer, waitForServer, openGame, newContext, measureLayout, checkCommonLayout } from './helpers/browser.mjs';
import { chromium } from 'playwright-core';

const GAMES = [
  'crawl', 'merge', 'falling', 'minefield', 'paddle', 'match', 'tictactoe',
  'connectfour', 'gomoku', 'reversi', 'pong', 'tank', 'checkers', 'airhockey', 'battleship',
];
const PORT = 8801;
const { base, stop } = startServer(PORT);
const c = new Checker();
let browser;

async function main() {
  await waitForServer(base);
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const id of GAMES) {
    for (const mode of ['solo', 'duo']) {
      for (const v of VIEWS) {
        process.stdout.write(`  → ${id}/${mode} ${v.label}\n`);
        const ctx = await newContext(browser, v);
        const page = await ctx.newPage();
        const errs = [];
        page.on('pageerror', (e) => errs.push(e.message));
        await openGame(page, base, id, mode, v);
        const m = await measureLayout(page);
        const label = `${id}/${mode} ${v.label}`;
        checkCommonLayout(c, m, label);
        c.expect(errs.length === 0, `${label}: 脚本错误 ${errs.join('; ')}`);
        await ctx.close();
      }
    }
  }
  await browser.close(); browser = null;
}

try { await main(); }
catch (err) { c.problems.push(`测试异常: ${err.stack || err.message}`); }
finally { if (browser) await browser.close().catch(() => {}); stop(); }
c.report('15 款游戏多分辨率布局体检');
