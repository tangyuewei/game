# TywGame

六款经典益智游戏的原创实现：规则保持经典原貌，界面、代码与动效均为本项目自行编写。纯静态站点，无后端、无框架、无构建步骤。

> **命名与合规**：本项目刻意不采用任何现有商业游戏的名称、标识或界面装潢，六款游戏均使用自主命名。详见 [合规说明](LEGAL.md)。

## 快速开始

```bash
python3 -m http.server 8765 --directory .
# 打开 http://127.0.0.1:8765/
```

> 使用 ES Modules，需通过 HTTP 访问，直接双击 `index.html` 会被浏览器的模块安全策略拦截。

运行测试：

```bash
npm install
npm test
```

## 游戏与控制

| 游戏 | 经典规则 | 电脑端 | 手机端 |
|---|---|---|---|
| 贪吃路径 | 网格移动、吃食物增长、撞墙/撞自己结束 | WASD / 方向键，空格加速 | 滑动、方向键、体感 |
| 数字合并 | 4×4 滑动合并，每格每步只合并一次 | 方向键 / WASD | 滑动、方向键、体感 |
| 落块消行 | 7 种几何块、随机七袋、旋转消行、等级加速 | 玩家一 A/D/W/S/空格；玩家二 方向键/Enter | 双触控区 |
| 雷区推理 | 9×9、10 雷、首点安全、递归展开 | 左键翻开、右键标旗 | 轻触翻开、长按标旗 |
| 挡板弹球 | 移动挡板接住小球，逐排击碎砖块 | 鼠标移动 / A、D | 拖动挡板、体感 |
| 记忆配对 | 4×4 配对、步数统计 | 鼠标点击 | 轻触翻牌 |

**通用键位**：`R` 重开、`P` 暂停（或界面按钮）、`Esc` 返回首页。

**双人模式**：每款游戏舞台顶部都有「单人 / 双人」切换，切换即重开。电脑端使用两套键位，手机端显示左右两套触控区；体感只控制玩家一。切换模式会写入 hash（例如 `#/crawl/duo`），浏览器前进后退可用。

**体感模式**：点击舞台上的「◎ 体感」开启。iOS 会在用户手势中请求授权，授权被拒或设备不支持时自动回退触屏。开启后以当前姿态为零点，倾斜超过 18° 触发一次动作，带 320ms 冷却；再次点击按钮关闭。

## 架构

```
index.html                  单页外壳：首页卡片墙 + 游戏舞台 + HUD
assets/css/base.css         设计 token、布局、全局动效、响应式与降级
assets/css/games.css        六款游戏的棋盘与专用动画
assets/js/core.js           注册表、hash 路由、HUD、特效、键鼠/触屏/体感输入分发
assets/js/app.js            游戏元数据注册与启动
assets/js/logic/*.js        纯逻辑：规则判定，无 DOM，可直接单测
assets/js/games/*-view.js   视图层：DOM 渲染、动画调度、输入适配
tests/logic.test.js         22 项纯逻辑测试
```

逻辑与视图分离：判定只读逻辑状态，不读 DOM 位置；动效层 `pointer-events: none`，不会改变玩法。`prefers-reduced-motion: reduce` 下循环动画与粒子关闭，游戏仍可进行。

最高分保存在 `localStorage`，键名前缀 `tywgame:`。

## 知识产权

- 全部代码由本项目编写，未复制任何第三方游戏源码。
- 无外部图片、字体、音频、图标库；界面元素为纯 CSS 与 Unicode 字符绘制。
- 游戏名称、URL、文件名与 CSS 类名均使用自主命名，不使用他人商标或知名作品名称。
- 项目以 MIT 许可证发布，见 `LICENSE`；合规边界见 `LEGAL.md`。

## 部署

`wrangler.toml` 使用 Cloudflare Workers Static Assets：

```toml
name = "tyw-game"
compatibility_date = "2026-12-09"

[assets]
directory = "."
```

构建命令为 `npx wrangler deploy`。`.assetsignore` 排除 `.git`、`.github`、`node_modules`、`tests`、文档与配置文件。自定义域名 `game.tangyuewei.com` 在 Cloudflare Dashboard 绑定。

详细规格见 `/Users/tyw/Documents/tyw/plans/game-project-spec.md`。
