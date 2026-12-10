import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const coreSrc = readFileSync(new URL('../assets/js/core.js', import.meta.url), 'utf8');
const tankSrc = readFileSync(new URL('../assets/js/games/tank-view.js', import.meta.url), 'utf8');
const paddleSrc = readFileSync(new URL('../assets/js/games/paddle-view.js', import.meta.url), 'utf8');
const cssSrc = readFileSync(new URL('../assets/css/base.css', import.meta.url), 'utf8');
const gamesCssSrc = readFileSync(new URL('../assets/css/games.css', import.meta.url), 'utf8');
const minefieldSrc = readFileSync(new URL('../assets/js/games/minefield-view.js', import.meta.url), 'utf8');

describe('触控方向键按住语义', () => {
  it('core 用 pointerdown 按下方向键并捕获指针', () => {
    expect(coreSrc).toContain("side.addEventListener('pointerdown'");
    expect(coreSrc).toContain("button.setPointerCapture?.(event.pointerId)");
    expect(coreSrc).toContain("dispatch('keydown'");
  });

  it('core 松开/取消时释放方向键', () => {
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      expect(coreSrc).toContain(`side.addEventListener('${type}'`);
    }
    expect(coreSrc).toContain("dispatch('keyup'");
  });

  it('按住语义由视图能力标记开启，一次性游戏仍走 click', () => {
    expect(coreSrc).toContain('currentCtrl?.supportsHeldDir');
    expect(tankSrc).toContain('supportsHeldDir: true');
    expect(paddleSrc).toContain('supportsHeldDir: true');
    expect(coreSrc).toContain("side.addEventListener('click'");
  });

  it('action 键仍为单次点击，且过滤键盘重复', () => {
    expect(coreSrc).toMatch(/button\.dataset\.dir === 'action'[^\n]*return/);
    expect(coreSrc).toContain('event.repeat');
  });

  it('tank 与 paddle 视图处理 keydown/keyup 释放状态', () => {
    expect(tankSrc).toContain("type === 'keydown'");
    expect(tankSrc).toContain("type === 'keyup'");
    expect(paddleSrc).toContain("type === 'keydown'");
    expect(paddleSrc).toContain("type === 'keyup'");
  });

  it('触控按钮至少 44px 且带按下反馈', () => {
    expect(cssSrc).toContain('min-height: 46px');
    expect(cssSrc).toContain('.pad__side button.is-held');
    expect(cssSrc).toContain('env(safe-area-inset-bottom)');
  });
});

describe('移动端布局与路由滚动', () => {
  it('粗指针小屏将触控区固定在底部并压缩留白', () => {
    expect(cssSrc).toMatch(/@media \(max-width: 820px\) and \(pointer: coarse\)/);
    expect(cssSrc).toMatch(/\.pad \{[\s\S]*?position: sticky;[\s\S]*?bottom: 0;/);
    expect(cssSrc).toContain('grid-template-columns: repeat(3, 46px)');
  });

  it('进入游戏时回到顶部，返回首页时恢复之前的滚动位置', () => {
    expect(coreSrc).toContain('homeScrollY = window.scrollY');
    expect(coreSrc).toContain('window.scrollTo(0, 0)');
    expect(coreSrc).toContain('window.scrollTo(0, restoreScroll)');
  });

  it('棋盘向辅助技术声明名称', () => {
    expect(coreSrc).toContain("board.setAttribute('role', 'group')");
    expect(coreSrc).toContain("board.setAttribute('aria-label'");
  });

  it('结果弹层具备对话框语义并管理键盘焦点', () => {
    const htmlSrc = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(htmlSrc).toMatch(/id="overlay"[^>]*role="dialog"/);
    expect(htmlSrc).toMatch(/aria-modal="true"/);
    expect(coreSrc).toContain('overlayFocusBefore = document.activeElement');
    expect(coreSrc).toContain('els.overlayAction.focus({ preventScroll: true })');
  });

  it('粗指针下压缩 app 留白，落块棋盘缩小以适配手机屏', () => {
    expect(cssSrc).toMatch(/\.app \{ padding-top: 6px; padding-bottom: max\(12px, env\(safe-area-inset-bottom\)\)/);
    expect(gamesCssSrc).toContain('.board--falling { --cell: clamp(12px, 3.6vw, 30px); }');
  });

  it('雷区键盘操作可完成首次翻开，不被 started 状态挡住', () => {
    expect(minefieldSrc).toContain('if (!event.repeat && !over) doReveal(cursor.r, cursor.c);');
  });
});

describe('视图切换的 DOM 生命周期', () => {
  const fallingSrc = readFileSync(new URL('../assets/js/games/falling-view.js', import.meta.url), 'utf8');

  it('落块消行在棋盘外注入的预览节点必须登记销毁清理', () => {
    expect(fallingSrc).toContain('wrap.insertBefore(preview, ctx.board)');
    expect(fallingSrc).toMatch(/ctx\.onDestroy\(\(\) => preview\.remove\(\)\)/);
  });

  it('核心在重建上下文时兜底清除棋盘容器外的遗留节点', () => {
    expect(coreSrc).toContain('const wrap = board.parentElement;');
    expect(coreSrc).toMatch(/child !== board && child !== els\.fx && child !== els\.overlay/);
    expect(coreSrc).toContain('child.remove()');
  });

  it('全游戏浏览器回归脚本覆盖所有 16 款游戏的单/双人切换', () => {
    const e2eSrc = readFileSync(new URL('./e2e-cleanup.mjs', import.meta.url), 'utf8');
    expect(e2eSrc).toContain("'crawl', 'merge', 'falling'");
    expect(e2eSrc).toContain("['solo', 'duo']");
    expect(e2eSrc).toContain('falling-next, .falling-cell');
  });
});

describe('双人对战手机端开局与身份', () => {
  const snakeLogic = readFileSync(new URL('../assets/js/logic/snakeduel.js', import.meta.url), 'utf8');
  const snakeView = readFileSync(new URL('../assets/js/games/snakeduel-view.js', import.meta.url), 'utf8');
  const crawlLogic = readFileSync(new URL('../assets/js/logic/crawl.js', import.meta.url), 'utf8');
  const crawlView = readFileSync(new URL('../assets/js/games/crawl-view.js', import.meta.url), 'utf8');
  const pongView = readFileSync(new URL('../assets/js/games/pong-view.js', import.meta.url), 'utf8');
  const duoCss = readFileSync(new URL('../assets/css/games-snakeduel.css', import.meta.url), 'utf8');

  it('贪吃蛇与贪吃路径双蛇初始错开行，避免开局对头相撞', () => {
    expect(snakeLogic).toMatch(/\{ x: 6, y: 5 \}/);
    expect(snakeLogic).toMatch(/\{ x: 17, y: 10 \}/);
    expect(crawlLogic).toMatch(/\{ x: 6, y: 6 \}/);
    expect(crawlLogic).toMatch(/\{ x: 13, y: 13 \}/);
  });

  it('蛇头在双人模式标注玩家编号', () => {
    expect(snakeView).toContain("node.dataset.owner = String(player + 1)");
    expect(crawlView).toContain("node.dataset.owner = String(player + 1)");
    expect(duoCss).toContain('content: attr(data-owner)');
  });

  it('手柄 P1/P2 用不同强调色区分', () => {
    expect(cssSrc).toContain('--pad-accent: var(--cyan)');
    expect(cssSrc).toContain('--pad-accent: var(--violet)');
    expect(cssSrc).toContain('color: var(--pad-accent)');
  });

  it('pong 双人模式启用手柄并支持按住方向输入', () => {
    expect(pongView).toContain("ctx.setPad(ctx.mode === 'duo')");
    expect(pongView).toContain('supportsHeldDir: true');
    expect(pongView).toContain("type === 'keydown' || type === 'keyup'");
  });
});

describe('竖屏轮流与横屏同时的双人布局', () => {
  const appSrc = readFileSync(new URL('../assets/js/app.js', import.meta.url), 'utf8');
  const htmlSrc = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const duoE2e = readFileSync(new URL('./e2e-duo-mobile.mjs', import.meta.url), 'utf8');

  it('按触屏方向与屏幕宽度决定是否允许同时双人', () => {
    expect(coreSrc).toContain('export function canPlaySimultaneously()');
    expect(coreSrc).toContain("matchMedia('(orientation: portrait)')");
    expect(coreSrc).toContain('SIMUL_MIN_W');
    expect(coreSrc).toContain("window.addEventListener('orientationchange', onViewportChange)");
  });

  it('竖屏分流为轮流对战与轮流落子，过关浮层不触发交接', () => {
    expect(coreSrc).toContain("def.turnStyle === 'shared'");
    expect(coreSrc).toContain("realOverlay('玩家 1 本轮结束'");
    expect(coreSrc).toContain('isProgressOverlay');
    expect(appSrc.match(/turnStyle: 'shared'/g) || []).toHaveLength(6);
  });

  it('界面提供轮流徽标与换人按钮', () => {
    expect(htmlSrc).toContain('id="turn-badge"');
    expect(htmlSrc).toContain('id="btn-swap"');
    expect(cssSrc).toContain('.turn-badge');
  });

  it('e2e 同时覆盖竖屏轮流交接、换人和横屏恢复', () => {
    expect(duoE2e).toContain('width: 667, height: 375');
    expect(duoE2e).toContain('width: 844, height: 390');
    expect(duoE2e).toContain('轮到玩家 2');
    expect(duoE2e).toContain('轮流落子');
  });
});

describe('手柄按屏幕比例布局，不遮挡棋盘', () => {
  const padE2e = readFileSync(new URL('./e2e-pad-layout.mjs', import.meta.url), 'utf8');

  it('触屏手柄不再吸底悬浮覆盖棋盘', () => {
    expect(cssSrc).toContain('@media (pointer: coarse) {');
    expect(cssSrc).toContain('position: static;');
  });

  it('横屏手柄分列棋盘左右两侧', () => {
    expect(cssSrc).toContain('@media (pointer: coarse) and (orientation: landscape)');
    expect(cssSrc).toContain('grid-template-areas:');
    expect(cssSrc).toContain('.pad { display: contents; }');
    expect(cssSrc).toContain('.pad__side--p1 { grid-area: p1; }');
    expect(cssSrc).toContain('.pad__side--p2 { grid-area: p2; }');
    expect(cssSrc).toContain('max-width: calc(100vw - 340px)');
  });

  it('竖屏手柄留在文档流，辅助区域紧凑让位棋盘', () => {
    expect(cssSrc).toContain('@media (pointer: coarse) and (orientation: portrait) {');
    expect(cssSrc).toContain('height: calc(100dvh - 48px)');
    expect(cssSrc).toContain('.stage__controls .stage__help { display: none; }');
  });

  it('e2e 覆盖四种屏幕比例与几何约束', () => {
    expect(padE2e).toContain('w: 360, h: 640');
    expect(padE2e).toContain('w: 844, h: 390');
    expect(padE2e).toContain('w: 667, h: 375');
    expect(padE2e).toContain('手柄应可见');
    expect(padE2e).toContain('遮挡棋盘');
    expect(padE2e).toContain('可玩高度');
  });
});
