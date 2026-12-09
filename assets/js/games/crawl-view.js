import * as logic from '../logic/crawl.js';

const DIRS = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 },
  left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
};

export function createCrawlView(ctx) {
  let state = null;
  let loop = null;
  let accumulator = 0;
  let interval = 150;
  let turboUntil = 0;
  let over = false;
  let pending = [null, null];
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
        node.className = `crawl-seg${index === 0 ? ' crawl-seg--head' : ''}${player === 1 ? ' crawl-seg--duo' : ''}`;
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
    if (ctx.mode === 'duo') {
      ctx.hud.setScore(state.crawls.map((s) => s.score).join(' : '));
      ctx.hud.setExtra(`${state.crawls[0].alive ? '存活' : '淘汰'} / ${state.crawls[1].alive ? '存活' : '淘汰'}`);
    } else {
      ctx.hud.setScore(state.crawls[0].score);
      ctx.hud.setExtra(`${state.crawls[0].body.length} 格`);
    }
  }

  function finish() {
    over = true;
    loop.pause();
    ctx.fx.shake();
    const best = Math.max(...state.crawls.map((s) => s.score));
    ctx.hud.saveBest(best);
    let title = '游戏结束';
    let desc = `本次得分 ${best}`;
    if (ctx.mode === 'duo') {
      const a = state.crawls[0].alive;
      const b = state.crawls[1].alive;
      title = a && b ? '平局' : a ? '玩家 1 获胜' : b ? '玩家 2 获胜' : '同归于尽';
      desc = `比分 ${state.crawls[0].score} : ${state.crawls[1].score}`;
    }
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
  }

  function tick() {
    if (over) return;
    const dirs = state.crawls.map((crawl, index) => pending[index] || crawl.dir);
    const next = logic.step(state, dirs);
    pending = [null, null];
    const grew = next.crawls.some((crawl, index) => crawl.alive && crawl.body.length > state.crawls[index].body.length);
    if (grew) {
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
    accumulator = 0;
    interval = 150;
    turboUntil = 0;
    pending = [null, null];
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
    const stepTime = performance.now() < turboUntil ? 70 : interval;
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
    pause() { loop.pause(); },
    resume() { if (!over) loop.play(); },
    destroy() { loop.stop(); },
    handleInput(type, payload) {
      if (over) return;
      const player = Math.max(0, Math.min(1, (payload.player || 1) - 1));
      if (payload.action) {
        turboUntil = performance.now() + 420;
        return;
      }
      const dir = DIRS[payload.dir];
      if (dir) pending[player] = dir;
    },
  };
}
