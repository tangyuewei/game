import * as logic from '../logic/match.js';

export function createMatchView(ctx) {
  let cards = [];
  let nodes = [];
  let moves = 0;
  let turn = 0;
  let scores = [0, 0];
  let locked = false;
  let over = false;
  let timer = 0;
  const BEST_KEY = 'best-moves:match';
  const bestMoves = () => {
    const value = ctx.storage.get(BEST_KEY, null);
    return typeof value === 'number' && value > 0 ? value : null;
  };

  function build() {
    ctx.board.innerHTML = '';
    cards = logic.createDeck();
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
    });
  }

  function updateHud() {
    ctx.hud.setScore(ctx.mode === 'duo' ? `${scores[0]} : ${scores[1]}` : moves);
    if (ctx.mode === 'duo') {
      ctx.hud.setExtra(`轮到玩家 ${turn + 1}`);
    } else {
      const best = bestMoves();
      ctx.hud.setExtra(best ? `步数 · 最少 ${best}` : '步数');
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
      if (isRecord) ctx.storage.set(BEST_KEY, moves);
      desc = `共 ${moves} 步${isRecord ? ' · 新纪录！' : prev ? ` · 最少 ${prev} 步` : ''}`;
      updateHud();
    } else {
      ctx.hud.saveBest(Math.max(scores[0], scores[1]));
    }
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
  }

  function indexAt(payload) {
    const c = Math.max(0, Math.min(3, Math.floor((payload.x / 100) * 4)));
    const r = Math.max(0, Math.min(3, Math.floor((payload.y / 100) * 4)));
    return r * 4 + c;
  }

  function reset() {
    clearTimeout(timer);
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

  return {
    start() {
      reset();
      ctx.setPad(false);
    },
    restart() { reset(); },
    pause() {},
    resume() {},
    destroy() { clearTimeout(timer); },
    handleInput(type, payload) {
      if (type !== 'pointer' || payload.phase !== 'down' || locked || over) return;
      const index = indexAt(payload);
      const result = logic.flip(cards, index);
      if (!result.changed) return;
      cards = result.cards;
      sync();
      const c = index % 4;
      const r = Math.floor(index / 4);
      const x = ((c + 0.5) / 4) * 100;
      const y = ((r + 0.5) / 4) * 100;
      if (result.mismatch) {
        moves += 1;
        locked = true;
        nodes.forEach((node) => node.classList.add('is-wrong'));
        const open = cards.filter((card) => card.flipped && !card.matched).map((card) => card.id);
        timer = window.setTimeout(() => {
          cards = logic.unflip(cards, open);
          locked = false;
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
