import * as logic from '../logic/match.js';

const BEST_KEY = 'best-moves:match';
const LEVEL_KEY = 'level:match';

export function createMatchView(ctx) {
  let cards = [];
  let nodes = [];
  let moves = 0;
  let turn = 0;
  let scores = [0, 0];
  let locked = false;
  let over = false;
  let paused = false;
  let timer = 0;
  let level = 1;
  let cols = 4;
  let rows = 4;

  function readNum(key, fallback = 0) {
    const value = ctx.storage.get(key, fallback);
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
  }

  function bestKeyFor(lv) {
    return `${BEST_KEY}:${lv}`;
  }

  function bestMoves() {
    return readNum(ctx.mode === 'duo' ? BEST_KEY : bestKeyFor(level), null);
  }

  function build() {
    ctx.board.innerHTML = '';
    if (ctx.mode === 'solo') {
      const size = logic.deckSizeForLevel(level);
      cols = size.cols;
      rows = size.rows;
      cards = logic.createDeck(Math.random, size.pairs);
    } else {
      cols = 4;
      rows = 4;
      cards = logic.createDeck();
    }
    // 直接设置 grid 列数，避免依赖未加载的 games-match.css。
    ctx.board.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    nodes = cards.map((card) => {
      const node = document.createElement('button');
      node.type = 'button';
      node.className = 'match-card';
      node.setAttribute('aria-label', '翻开卡片');
      node.style.setProperty('--c1', card.c1);
      node.style.setProperty('--c2', card.c2);
      node.innerHTML = '<span class="match-card__inner"><span class="match-card__face match-card__face--front"></span><span class="match-card__face match-card__face--back"></span></span>';
      node.querySelector('.match-card__face--back').textContent = card.face;
      ctx.board.appendChild(node);
      return node;
    });
  }

  function sync() {
    cards.forEach((card, index) => {
      nodes[index].classList.toggle('is-flipped', card.flipped);
      nodes[index].classList.toggle('is-matched', card.matched);
      nodes[index].setAttribute('aria-label', card.matched
        ? `已配对 ${card.face}`
        : card.flipped ? `已翻开 ${card.face}` : '未翻开的卡片');
    });
  }

  function updateHud() {
    ctx.hud.setScore(ctx.mode === 'duo' ? `${scores[0]} : ${scores[1]}` : moves);
    if (ctx.mode === 'duo') {
      ctx.hud.setExtra(`轮到玩家 ${turn + 1}`);
    } else {
      const best = bestMoves();
      ctx.hud.setExtra(`第 ${level} 关 · ${cols}×${rows}${best ? ` · 最少 ${best} 步` : ''}`);
    }
  }

  function finish() {
    over = true;
    const isDuo = ctx.mode === 'duo';
    const title = isDuo
      ? (scores[0] === scores[1] ? '平局' : scores[0] > scores[1] ? '玩家 1 获胜' : '玩家 2 获胜')
      : '全部配对完成';
    ctx.fx.burst(50, 50, '#f472b6', 20);
    let desc = `比分 ${scores.join(' : ')}`;
    if (!isDuo) {
      const prev = bestMoves();
      const isRecord = prev === null || moves < prev;
      if (isRecord) ctx.storage.set(bestKeyFor(level), moves);
      desc = `第 ${level} 关 · 共 ${moves} 步${isRecord ? ' · 新纪录！' : prev ? ` · 最少 ${prev} 步` : ''}`;
      const nextLevel = level + 1;
      ctx.hud.overlay(title, desc, {
        actionLabel: '下一关',
        onAction: () => {
          level = nextLevel;
          ctx.storage.set(LEVEL_KEY, level);
          resetLevel();
        },
      });
      updateHud();
    } else {
      ctx.hud.saveBest(Math.max(scores[0], scores[1]));
      ctx.hud.overlay(title, desc);
    }
    ctx.announce(title);
  }

  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
  }

  function resetLevel() {
    clearTimer();
    locked = false;
    over = false;
    moves = 0;
    turn = 0;
    scores = [0, 0];
    build();
    sync();
    ctx.hud.hideOverlay();
    updateHud();
  }

  function reset() {
    level = ctx.mode === 'solo' ? Math.max(1, readNum(LEVEL_KEY, 1)) : 1;
    resetLevel();
  }

  return {
    start() {
      reset();
      ctx.setPad(false);
    },
    restart() { reset(); },
    pause() {
      paused = true;
      clearTimer();
    },
    resume() {
      paused = false;
      // 暂停时已翻开的错误配对：恢复后重新开始倒计时。
      if (locked && !over) {
        paused = false;
        // 定时器在 pause 时已清除；这里用较短延时翻回。
        timer = window.setTimeout(() => {
          const open = cards.filter((card) => card.flipped && !card.matched).map((card) => card.id);
          cards = logic.unflip(cards, open);
          locked = false;
          nodes.forEach((node) => node.classList.remove('is-wrong'));
          sync();
          if (ctx.mode === 'duo') turn = turn === 0 ? 1 : 0;
          updateHud();
        }, 760);
      }
    },
    destroy() { clearTimer(); },
    handleInput(type, payload) {
      if (type !== 'pointer' || payload.phase !== 'down' || locked || over || paused) return;
      // DOM 命中：忽略 padding / gap，精确点到卡片。
      const target = payload.event && payload.event.target;
      let index = -1;
      const node = target && target.closest ? target.closest('.match-card') : null;
      if (node) index = nodes.indexOf(node);
      if (index < 0) {
        const c = Math.max(0, Math.min(cols - 1, Math.floor((payload.x / 100) * cols)));
        const r = Math.max(0, Math.min(rows - 1, Math.floor((payload.y / 100) * rows)));
        index = r * cols + c;
      }
      if (index < 0 || index >= cards.length) return;
      const result = logic.flip(cards, index);
      if (!result.changed) return;
      cards = result.cards;
      sync();
      const c = index % cols;
      const r = Math.floor(index / cols);
      const x = ((c + 0.5) / cols) * 100;
      const y = ((r + 0.5) / rows) * 100;
      if (result.mismatch) {
        moves += 1;
        locked = true;
        nodes.forEach((node) => node.classList.add('is-wrong'));
        const open = cards.filter((card) => card.flipped && !card.matched).map((card) => card.id);
        timer = window.setTimeout(() => {
          if (paused) { timer = 0; return; }
          cards = logic.unflip(cards, open);
          locked = false;
          timer = 0;
          nodes.forEach((node) => node.classList.remove('is-wrong'));
          sync();
          if (ctx.mode === 'duo') turn = turn === 0 ? 1 : 0;
          updateHud();
        }, 760);
      } else if (result.matched) {
        moves += 1;
        scores[turn] += 1;
        ctx.fx.burst(x, y, '#34d399', 10);
        if (result.complete) {
          finish();
          return;
        }
      }
      updateHud();
    },
  };
}
