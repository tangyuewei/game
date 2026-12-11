import { registerGame, boot } from './core.js';
import { createCrawlView } from './games/crawl-view.js';
import { createMergeView } from './games/merge-view.js';
import { createFallingView } from './games/falling-view.js';
import { createMinefieldView } from './games/minefield-view.js';
import { createPaddleView } from './games/paddle-view.js';
import { createMatchView } from './games/match-view.js';
import { createTicTacToeView } from './games/tictactoe-view.js';
import { createConnectFourView } from './games/connectfour-view.js';
import { createGomokuView } from './games/gomoku-view.js';
import { createReversiView } from './games/reversi-view.js';
import { createPongView } from './games/pong-view.js';
import { createTankView } from './games/tank-view.js';
import { createCheckersView } from './games/checkers-view.js';
import { createSnakeDuelView } from './games/snakeduel-view.js';
import { createAirHockeyView } from './games/airhockey-view.js';
import { createBattleshipView } from './games/battleship-view.js';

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
  duoLive: true,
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

registerGame({
  id: 'tictactoe',
  name: '井字棋',
  en: 'Tic-Tac-Toe',
  icon: '✕',
  accent: '#38bdf8',
  desc: '3×3 经典井字棋，三子连线即获胜。单人挑战电脑，双人同屏对弈。',
  tags: ['棋类', '双人', 'AI对战'],
  help: '鼠标 / 轻触落子；单人模式你执 X 对战 AI；双人模式玩家一 WASD + 空格，玩家二方向键 + Enter。',
  gyro: false,
  duoLive: true,
  create: createTicTacToeView,
});

registerGame({
  id: 'connectfour',
  name: '四子棋',
  en: 'Connect Four',
  icon: '⬤',
  accent: '#fbbf24',
  desc: '6×7 棋盘轮流落子，四个同色连成一线即获胜。单人挑战电脑。',
  tags: ['棋类', '双人', 'AI对战'],
  help: '玩家一：A/D 选列，空格 / W 落子；玩家二：方向键选列、Enter 落子；鼠标 / 触摸点击棋盘列落子。',
  gyro: false,
  duoLive: true,
  create: createConnectFourView,
});

registerGame({
  id: 'gomoku',
  name: '五子棋',
  en: 'Gomoku',
  icon: '◎',
  accent: '#a78bfa',
  desc: '13×13 棋盘，先连成五子者获胜。单人挑战电脑，双人同屏对弈。',
  tags: ['棋类', '双人', 'AI对战'],
  help: '玩家一：WASD 移动光标、空格落子；玩家二：方向键移动、Enter 落子；鼠标 / 触摸点击落子。',
  gyro: false,
  duoLive: true,
  create: createGomokuView,
});

registerGame({
  id: 'reversi',
  name: '翻转棋',
  en: 'Reversi',
  icon: '◑',
  accent: '#34d399',
  desc: '8×8 黑白棋，夹住对手棋子即可翻转，终局棋子多者获胜。',
  tags: ['棋类', '双人', 'AI对战'],
  help: '电脑：WASD 移动光标 + 空格落子，或鼠标 / 触摸点击；单人你执黑先手，双人玩家一 WASD+空格执黑、玩家二方向键+Enter 执白。',
  gyro: false,
  duoLive: true,
  create: createReversiView,
});

registerGame({
  id: 'pong',
  name: '弹球对战',
  en: 'Pong Duel',
  icon: '⇆',
  accent: '#22d3ee',
  desc: '经典双人对打，移动挡板接住小球并让它越过对手，先到 7 分获胜。',
  tags: ['对抗', '反应', '双人同屏'],
  help: '玩家一：W/S 移动挡板；玩家二：↑/↓ 移动挡板；单人模式鼠标 / 触摸控制左挡板对战电脑。',
  gyro: false,
  duoLive: true,
  create: createPongView,
});

registerGame({
  id: 'tank',
  name: '坦克对决',
  en: 'Tank Duel',
  icon: '▣',
  accent: '#f87171',
  desc: '在掩体间移动、瞄准、开炮，先击毁对手坦克者获胜。',
  tags: ['对抗', '射击', '双人同屏'],
  help: '玩家一：WASD 移动、空格开炮；玩家二：方向键移动、Enter 开炮；单人模式对战电脑。',
  gyro: false,
  duoLive: true,
  create: createTankView,
});

registerGame({
  id: 'checkers',
  name: '西洋跳棋',
  en: 'Checkers',
  icon: '▦',
  accent: '#fb7185',
  desc: '8×8 经典跳棋，斜走斜吃、强制连跳，升王后双向行动。',
  tags: ['棋类', '双人', 'AI对战'],
  help: '玩家一：WASD 选格、空格选中 / 落子；玩家二：方向键 + Enter；鼠标 / 触摸点击也可走棋。',
  gyro: false,
  duoLive: true,
  create: createCheckersView,
});

registerGame({
  id: 'snakeduel',
  name: '贪吃蛇对战',
  en: 'Snake Duel',
  icon: '〰',
  accent: '#4ade80',
  desc: '双蛇同屏抢食，吃食物变长，撞墙、撞身体即出局，存活者获胜。',
  tags: ['对抗', '反应', '双人同屏'],
  help: '玩家一：WASD 转向；玩家二：方向键转向；单人模式对战电脑 AI。',
  gyro: false,
  duoLive: true,
  create: createSnakeDuelView,
});

registerGame({
  id: 'airhockey',
  name: '空气曲棍球',
  en: 'Air Hockey',
  icon: '⌁',
  accent: '#60a5fa',
  desc: '推动冰球射入对方球门，先得 7 分获胜。单人挑战电脑，双人同屏对战。',
  tags: ['对抗', '反应', '双人同屏'],
  help: '玩家一：WASD 移动球槌（单人可用鼠标 / 触摸）；玩家二：方向键移动球槌。',
  gyro: false,
  duoLive: true,
  create: createAirHockeyView,
});

registerGame({
  id: 'battleship',
  name: '海战棋',
  en: 'Battleship',
  icon: '⊞',
  accent: '#818cf8',
  desc: '10×10 布阵藏舰，轮流猜射对方海域，先击沉全部舰队者获胜。',
  tags: ['棋类', '双人', '策略', 'AI对战'],
  help: '布置阶段点击放置舰船、R 键旋转，可点「随机布置」；对战阶段点击敌方海域开火。单人挑战电脑。',
  gyro: false,
  duoLive: true,
  create: createBattleshipView,
});

boot();
