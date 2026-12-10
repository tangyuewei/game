export const FACES = ['★', '◆', '●', '▲', '✚', '✿', '☾', '❖'];
const PALETTE = [
  ['#38bdf8', '#2563eb'], ['#a78bfa', '#7c3aed'], ['#34d399', '#059669'],
  ['#fbbf24', '#d97706'], ['#f87171', '#dc2626'], ['#f472b6', '#db2777'],
  ['#22d3ee', '#0e7490'], ['#93c5fd', '#4f46e5'],
];

export function shuffle(list, rng = Math.random) {
  const result = list.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1)) % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// 关卡尺寸：level1 = 3x4（6 对），level2 = 4x4（8 对），level3+ = 5x4（10 对）。
// 保留旧签名 createDeck(rng)，第二参数 pairs 可指定对数（默认 8）。
export function deckSizeForLevel(level = 1) {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  return n === 1 ? { cols: 3, rows: 4, pairs: 6 }
    : n === 2 ? { cols: 4, rows: 4, pairs: 8 }
      : { cols: 5, rows: 4, pairs: 10 };
}

export function createDeck(rng = Math.random, pairs = 8) {
  const count = Math.max(1, Math.min(FACES.length, Math.floor(Number(pairs) || 8)));
  const faces = shuffle(FACES.slice(0, count).concat(FACES.slice(0, count)), rng);
  return faces.map((face, index) => {
    const palette = PALETTE[FACES.indexOf(face) % PALETTE.length];
    return { id: index, face, flipped: false, matched: false, c1: palette[0], c2: palette[1] };
  });
}

export function flip(cards, index) {
  const next = cards.map((card) => ({ ...card }));
  const target = next[index];
  if (!target || target.flipped || target.matched) return { cards: next, changed: false };
  target.flipped = true;
  const open = next.filter((card) => card.flipped && !card.matched);
  if (open.length < 2) return { cards: next, changed: true, mismatch: false, matched: false, complete: false };
  const matched = open[0].face === open[1].face;
  if (matched) {
    open.forEach((card) => { card.matched = true; });
  }
  return {
    cards: next,
    changed: true,
    mismatch: !matched,
    matched,
    pair: matched ? open.map((card) => card.id) : [],
    complete: next.every((card) => card.matched),
  };
}

export function unflip(cards, indices) {
  const next = cards.map((card) => ({ ...card }));
  indices.forEach((i) => {
    if (next[i] && !next[i].matched) next[i].flipped = false;
  });
  return next;
}
