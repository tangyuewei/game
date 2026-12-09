export const GRID = 20;

const key = (p) => `${p.x},${p.y}`;

export function createState(mode = 'solo') {
  if (mode === 'duo') {
    return {
      mode,
      crawls: [
        { body: [{ x: 6, y: 10 }, { x: 5, y: 10 }, { x: 4, y: 10 }], dir: { x: 1, y: 0 }, alive: true, score: 0 },
        { body: [{ x: 13, y: 10 }, { x: 14, y: 10 }, { x: 15, y: 10 }], dir: { x: -1, y: 0 }, alive: true, score: 0 },
      ],
      food: null,
    };
  }
  return {
    mode,
    crawls: [{ body: [{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }], dir: { x: 1, y: 0 }, alive: true, score: 0 }],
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

export function step(state, directions = [], rng = Math.random) {
  const crawls = state.crawls.map((crawl, index) => {
    if (!crawl.alive) return crawl;
    let dir = directions[index] || crawl.dir;
    if (dir.x === -crawl.dir.x && dir.y === -crawl.dir.y) dir = crawl.dir;
    const head = { x: crawl.body[0].x + dir.x, y: crawl.body[0].y + dir.y };
    const eating = !!state.food && head.x === state.food.x && head.y === state.food.y;
    const body = [head, ...crawl.body.slice(0, eating ? crawl.body.length : crawl.body.length - 1)];
    return { ...crawl, dir, body, score: crawl.score + (eating ? 10 : 0), ate: eating };
  });

  const alive = crawls.map((crawl) => {
    if (!crawl.alive) return false;
    const head = crawl.body[0];
    if (head.x < 0 || head.y < 0 || head.x >= GRID || head.y >= GRID) return false;
    const self = crawl.body.slice(1).some((seg) => key(seg) === key(head));
    if (self) return false;
    const rival = crawls.some((other, index) => {
      if (other === crawl || !other.alive) return false;
      return other.body.some((seg) => key(seg) === key(head));
    });
    return !rival;
  });

  const updated = crawls.map((crawl, index) => ({ ...crawl, alive: alive[index] }));
  const eaten = updated.some((crawl, index) => crawl.alive && state.crawls[index].alive && crawl.ate);
  const next = { ...state, crawls: updated, food: eaten ? null : state.food };
  if (eaten) next.food = placeFood(next, rng);
  next.deaths = updated.map((crawl, index) => state.crawls[index].alive && !crawl.alive ? index : -1).filter((i) => i >= 0);
  next.over = updated.every((crawl) => !crawl.alive);
  return next;
}
