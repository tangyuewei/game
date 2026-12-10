export const GRID = 20;

const key = (p) => `${p.x},${p.y}`;

export function createState(mode = 'solo') {
  if (mode === 'duo') {
    return {
      mode,
      tick: 0,
      crawls: [
        { body: [{ x: 6, y: 10 }, { x: 5, y: 10 }, { x: 4, y: 10 }], dir: { x: 1, y: 0 }, alive: true, score: 0, deathStep: Infinity },
        { body: [{ x: 13, y: 10 }, { x: 14, y: 10 }, { x: 15, y: 10 }], dir: { x: -1, y: 0 }, alive: true, score: 0, deathStep: Infinity },
      ],
      food: null,
    };
  }
  return {
    mode,
    tick: 0,
    crawls: [{ body: [{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }], dir: { x: 1, y: 0 }, alive: true, score: 0, deathStep: Infinity }],
    food: null,
  };
}

export function placeFood(state, rng = Math.random) {
  const occupied = new Set();
  for (const crawl of state.crawls) {
    for (const seg of crawl.body) occupied.add(key(seg));
  }
  const free = [];
  for (let y = 0; y < GRID; y += 1) {
    for (let x = 0; x < GRID; x += 1) {
      if (!occupied.has(`${x},${y}`)) free.push({ x, y });
    }
  }
  if (!free.length) return null;
  return free[Math.floor(rng() * free.length) % free.length];
}

// All heads/bodies are derived from the OLD state before any death is applied,
// so simultaneous head-to-head and crossing moves are judged symmetrically.
export function step(state, directions = [], rng = Math.random) {
  const tick = (state.tick || 0) + 1;
  const moves = state.crawls.map((crawl, index) => {
    if (!crawl.alive) return null;
    let dir = directions[index] || crawl.dir;
    if (dir.x === -crawl.dir.x && dir.y === -crawl.dir.y) dir = crawl.dir;
    const head = { x: crawl.body[0].x + dir.x, y: crawl.body[0].y + dir.y };
    const eating = !!state.food && head.x === state.food.x && head.y === state.food.y;
    const body = [head, ...crawl.body.slice(0, eating ? crawl.body.length : crawl.body.length - 1)];
    return { dir, head, eating, body };
  });

  const died = state.crawls.map((crawl, index) => {
    if (!crawl.alive) return false;
    const move = moves[index];
    if (!move) return false;
    const head = move.head;
    if (head.x < 0 || head.y < 0 || head.x >= GRID || head.y >= GRID) return true;
    if (move.body.slice(1).some((seg) => key(seg) === key(head))) return true;
    // Rival bodies are the newly computed bodies; only rivals that were alive
    // at the START of this tick can collide (no mid-tick corpse teleport).
    return moves.some((other, otherIndex) => {
      if (otherIndex === index || !other) return false;
      if (key(other.head) === key(head)) return true;
      return other.body.some((seg) => key(seg) === key(head));
    });
  });

  const crawls = state.crawls.map((crawl, index) => {
    if (!crawl.alive) return crawl;
    const move = moves[index];
    return {
      ...crawl,
      dir: move.dir,
      body: move.body,
      score: crawl.score + (move.eating ? 10 : 0),
      ate: move.eating,
      alive: !died[index],
      deathStep: died[index] ? tick : crawl.deathStep,
    };
  });

  const eaten = crawls.some((crawl, index) => state.crawls[index].alive && crawl.alive && crawl.ate);
  const next = { ...state, tick, crawls, food: eaten ? null : state.food };
  if (eaten) next.food = placeFood(next, rng);
  next.deaths = crawls.map((crawl, index) => state.crawls[index].alive && !crawl.alive ? index : -1).filter((i) => i >= 0);
  next.over = crawls.every((crawl) => !crawl.alive);
  return next;
}

// Deterministic placing: still alive > survived longer > higher score.
export function ranking(state) {
  return state.crawls
    .map((crawl, index) => ({ index, alive: crawl.alive, deathStep: crawl.deathStep ?? Infinity, score: crawl.score }))
    .sort((a, b) =>
      Number(b.alive) - Number(a.alive)
      || b.deathStep - a.deathStep
      || b.score - a.score
      || a.index - b.index);
}
