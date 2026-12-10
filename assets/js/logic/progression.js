// 通用关卡进度工具（纯逻辑，无 DOM / window / localStorage）。
// 各游戏用它把「连胜关数」换算为持续的难度档位，避免每款游戏各写一套。

export const DIFFICULTY_TIERS = ['easy', 'normal', 'hard', 'expert'];

/**
 * 根据关卡号产生难度系数 0..1（第 1 关为 easy 起点，之后逐关递增，第 30 关封顶）。
 */
export function levelFactor(level = 1) {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  return Math.min(1, Math.max(0, (n - 1) / 29));
}

/** 把关卡映射到离散难度档位。 */
export function difficultyForLevel(level = 1) {
  const f = levelFactor(level);
  if (f < 0.25) return DIFFICULTY_TIERS[0];
  if (f < 0.55) return DIFFICULTY_TIERS[1];
  if (f < 0.85) return DIFFICULTY_TIERS[2];
  return DIFFICULTY_TIERS[3];
}

/**
 * 区间线性插值：在 level 从 1 增长到 30 时，把数值从 base 平滑推到 cap。
 * smooth=true 时使用缓入曲线，前几关变化更柔和。
 */
export function scaleForLevel(level = 1, base, cap, smooth = false) {
  const f = levelFactor(level);
  const t = smooth ? f * f * (3 - 2 * f) : f;
  return base + (cap - base) * t;
}

/** 关卡的整数档位：从第 1 关起，每 perLevel 关升 1 级。 */
export function stageForLevel(level = 1, perLevel = 3) {
  return 1 + Math.floor((Math.max(1, Math.floor(Number(level) || 1)) - 1) / Math.max(1, perLevel));
}
