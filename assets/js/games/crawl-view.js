import * as logic from '../logic/crawl.js';
import { scaleForLevel } from '../logic/progression.js';

const DIRS = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 },
  left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
};

export function createCrawlView(ctx) {
  let state = null;
  let loop = null;
  let accumulator = 0;
  let interval = 150;
  let level = 1;
  let turboUntil = 0;
  let nextTurboAt = 0;
  let over = false;
  let paused = false;
  let pending = [[], []]; // up to 2 buffered directions per player
  const segNodes = [[], []];
  let foodNode = null;

  function ensureFood() {
    if (foodNode) return;
    foodNode = document.createElement('div');
    foodNode.className = 'crawl-food';
    ctx.board.appendChild(foodNode);
  }

  function sync() {
    state.crawls.forEach((crawl, player) => {
      const nodes = segNodes[player];
      while (nodes.length < crawl.body.length) {
        const node = document.createElement('div');
        node.className = 'crawl-seg';
        ctx.board.appendChild(node);
        nodes.push(node);
      }
      while (nodes.length > crawl.body.length) nodes.pop().remove();
      crawl.body.forEach((seg, index) => {
        const node = nodes[index];
        const isHead = index === 0;
        node.className = `crawl-seg${isHead ? ' crawl-seg--head' : ''}${player === 1 ? ' crawl-seg--duo' : ''}`;
        // 双人模式蛇头标注玩家编号，手机端可一眼辨认自己
        if (isHead && ctx.mode === 'duo') node.dataset.owner = String(player + 1);
        else if (isHead) node.removeAttribute('data-owner');
        node.style.setProperty('--x', seg.x);
        node.style.setProperty('--y', seg.y);
      });
    });
    ensureFood();
    if (state.food) {
      foodNode.hidden = false;
      foodNode.style.setProperty('--x', state.food.x);
      foodNode.style.setProperty('--y', state.food.y);
    } else {
      foodNode.hidden = true;
    }
  }

  function updateHud() {
    const levelText = `等级 ${level}`;
    if (ctx.mode === 'duo') {
      ctx.hud.setScore(state.crawls.map((s) => s.score).join(' : '));
      ctx.hud.setExtra(`${levelText} · ${state.crawls[0].alive ? '存活' : '淘汰'} / ${state.crawls[1].alive ? '存活' : '淘汰'}`);
    } else {
      ctx.hud.setScore(state.crawls[0].score);
      ctx.hud.setExtra(`${levelText} · ${state.crawls[0].body.length} 格`);
    }
  }

  function applyLevel() {
    interval = Math.round(scaleForLevel(level, 150, 85, true));
  }

  function finish() {
    over = true;
    loop.pause();
    ctx.fx.shake();
    const ranked = logic.ranking(state);
    const best = Math.max(...state.crawls.map((s) => s.score));
    ctx.hud.saveBest(best);
    let title = '游戏结束';
    let desc = `本次得分 ${best}`;
    if (ctx.mode === 'duo') {
      const [first, second] = ranked;
      title = first.score === second.score && first.deathStep === second.deathStep
        ? '平局'
        : `玩家 ${first.index + 1} 获胜`;
      desc = `存活 ${first.alive ? '至终局' : `${first.deathStep} 步`} · 比分 ${state.crawls[0].score} : ${state.crawls[1].score}`;
    }
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
  }

  function tick() {
    if (over) return;
    const dirs = state.crawls.map((crawl, index) => pending[index].shift() || crawl.dir);
    const next = logic.step(state, dirs);
    pending = [[], []];
    const grew = next.crawls.some((crawl, index) => crawl.alive && crawl.body.length > state.crawls[index].body.length);
    if (grew) {
      level += 1;
      ctx.storage.set('crawl:level', level);
      applyLevel();
      ctx.fx.burst(50, 50, '#f87171', 10);
      ctx.hud.announce('吃到食物');
    }
    state = next;
    sync();
    updateHud();
    if (next.food && grew) {
      foodNode.classList.remove('crawl-food--spawn');
      void foodNode.offsetWidth;
      foodNode.classList.add('crawl-food--spawn');
    }
    if (next.over) finish();
  }

  function reset() {
    over = false;
    paused = false;
    accumulator = 0;
    level = Math.max(1, Math.min(30, Number(ctx.storage.get('crawl:level', 1)) || 1));
    applyLevel();
    turboUntil = 0;
    nextTurboAt = 0;
    pending = [[], []];
    state = logic.createState(ctx.mode);
    state.food = logic.placeFood(state);
    segNodes.forEach((nodes) => nodes.forEach((node) => node.remove()));
    segNodes[0] = [];
    segNodes[1] = [];
    if (foodNode) { foodNode.remove(); foodNode = null; }
    ctx.hud.hideOverlay();
    sync();
    updateHud();
  }

  loop = ctx.loop((dt) => {
    if (over) return;
    accumulator += dt;
    const stepTime = performance.now() < turboUntil ? Math.max(55, Math.round(interval * 0.6)) : interval;
    if (accumulator >= stepTime) {
      accumulator = 0;
      tick();
    }
  });

  return {
    start() {
      reset();
      ctx.setPad(true);
      loop.play();
    },
    restart() {
      reset();
      loop.play();
    },
    pause() { paused = true; loop.pause(); },
    resume() { if (!over) { paused = false; loop.play(); } },
    destroy() { loop.stop(); },
    handleInput(type, payload) {
      if (over || paused) return;
      const player = Math.max(0, Math.min(1, (payload.player || 1) - 1));
      if (payload.action) {
        // One short burst per press; holding/dragging cannot re-arm it.
        const now = performance.now();
        if (now >= nextTurboAt) {
          turboUntil = now + 420;
          nextTurboAt = now + 840;
        }
        return;
      }
      const dir = DIRS[payload.dir];
      if (!dir) return;
      const queue = pending[player];
      const last = queue.length ? queue[queue.length - 1] : state.crawls[player].dir;
      if ((dir.x === -last.x && dir.y === -last.y) || (dir.x === last.x && dir.y === last.y)) return;
      if (queue.length < 2) queue.push(dir);
    },
  };
}
