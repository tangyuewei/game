import { registerGame, boot } from './core.js';
import { createCrawlView } from './games/crawl-view.js';
import { createMergeView } from './games/merge-view.js';
import { createFallingView } from './games/falling-view.js';
import { createMinefieldView } from './games/minefield-view.js';
import { createPaddleView } from './games/paddle-view.js';
import { createMatchView } from './games/match-view.js';

registerGame({
  id: 'crawl',
  name: '贪吃路径',
  en: 'Path Crawler',
  icon: '◈',
  accent: '#38bdf8',
  desc: '网格移动、吃食物增长、撞墙或撞到自己即结束。双人模式同屏对战。',
  tags: ['方向', '反应', '双人同屏'],
  help: '电脑：WASD / 方向键；手机：滑动、方向键或开启体感。空格 / A 键加速。',
  gyro: true,
  create: createCrawlView,
});

registerGame({
  id: 'merge',
  name: '数字合并',
  en: 'Number Merge',
  icon: '⊞',
  accent: '#a78bfa',
  desc: '4×4 滑动合并相同数字，每一步每格只合并一次，合成 2048 数值即通关。',
  tags: ['数字', '策略', '双人轮流'],
  help: '电脑：方向键 / WASD；手机：滑动、方向键或开启体感。双人模式轮流操作。',
  gyro: true,
  create: createMergeView,
});

registerGame({
  id: 'falling',
  name: '落块消行',
  en: 'Falling Blocks',
  icon: '▦',
  accent: '#34d399',
  desc: '七种几何块、随机七袋、旋转消行，消得越多下落越快。',
  tags: ['下落', '消行', '双人对战'],
  help: '玩家一：A/D 移动、W 旋转、S 下落、空格硬降；玩家二：方向键与 Enter。',
  gyro: false,
  create: createFallingView,
});

registerGame({
  id: 'minefield',
  name: '雷区推理',
  en: 'Minefield Logic',
  icon: '✦',
  accent: '#f87171',
  desc: '9×9 棋盘、10 颗雷，首次点击安全，数字表示周围雷数。',
  tags: ['推理', '标记', '双人轮流'],
  help: '左键 / 轻触翻开，右键 / 长按标旗。双人模式轮流翻格，踩雷者负。',
  gyro: false,
  create: createMinefieldView,
});

registerGame({
  id: 'paddle',
  name: '挡板弹球',
  en: 'Paddle & Ball',
  icon: '◉',
  accent: '#fbbf24',
  desc: '移动挡板接住小球，逐排击碎砖块，三条命打完一关。',
  tags: ['反弹', '手速', '双人轮流'],
  help: '电脑：鼠标移动或 A/D / 方向键；手机：拖动挡板或开启体感控制玩家一。',
  gyro: true,
  create: createPaddleView,
});

registerGame({
  id: 'match',
  name: '记忆配对',
  en: 'Memory Pairs',
  icon: '❖',
  accent: '#f472b6',
  desc: '翻开两张相同图案即可配对，步数越少越好。双人模式轮流翻牌。',
  tags: ['记忆', '配对', '双人轮流'],
  help: '点击或轻触翻牌。双人模式配对成功者继续翻，配对多者获胜。',
  gyro: false,
  create: createMatchView,
});

boot();
