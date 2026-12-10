# 游戏模块约定（供新增游戏实现参考）

本文件是仓库内新增游戏模块的统一接口约定。现有 16 款游戏为参考实现，可读 `assets/js/games/match-view.js`、`assets/js/logic/match.js`、`assets/js/games/falling-view.js`。

## 文件分工（每个游戏 3 个文件，不修改其他游戏的文件）

- `assets/js/logic/<id>.js` — 纯逻辑，无 DOM、无 window/localStorage，便于 vitest 单测。用命名导出。
- `assets/js/games/<id>-view.js` — 视图/交互层，导出 `create<Name>View(ctx)`。
- `assets/css/games-<id>.css` — 该游戏专用样式（**只写此文件，不要改 games.css / base.css**，避免并发写冲突）。

`app.js` 注册、index.html、文档、tests/logic.test.js 由主代理统一处理，**子代理不要改这些文件**。

## ctx API（视图层可用）

- `ctx.board` — 棋盘容器 DOM（core 已设置 class `board board--<id>`，内容为空）
- `ctx.mode` — `'solo'` 或 `'duo'`
- `ctx.hud.setScore(value)` / `setExtra(text)` / `announce(text)`
- `ctx.hud.saveBest(n)` — 仅当 n 大于已有 `best:<id>` 时保存（用于分数越高越好）
- `ctx.hud.setBest(n)` — 直接设置 HUD「最佳」显示（用于步数越少越好等自定义记录）
- `ctx.hud.overlay(title, desc)` / `hideOverlay()`
- `ctx.fx.burst(x, y, color, count)` / `float(x, y, text, color)` / `shake()` / `flash()` — x/y 为 0–100 百分比
- `ctx.storage.get(key, fallback)` / `set(key, value)` — 已加 `tywgame:` 前缀
- `ctx.loop(onFrame)` — 返回 `{play(), pause(), stop(), running}`，回调参数 `(dt, now)`，dt 为毫秒
- `ctx.listen(target, type, fn, options)` — 注册监听并在销毁时自动清理
- `ctx.onDestroy(fn)` / `ctx.toast(msg)` / `ctx.setPad(bool)` / `ctx.dispatch(type, payload)`

## 视图对象接口

`create<Name>View(ctx)` 返回对象，必须实现：
`start()`, `restart()`, `pause()`, `resume()`, `destroy()`, `handleInput(type, payload)`。

## 输入事件

- `key`: `{dir, action, player}`，dir 为 `up|down|left|right`，action 为布尔，player 为 1 或 2。玩家一 = WASD + 空格，玩家二 = 方向键 + Enter（core 已分发）。
- `pointer`: `{x, y, player, button, phase}`，x/y 为棋盘内 0–100 百分比，phase 为 `down|move|up`。双人时 core 按棋盘 X 中点把点击分配给玩家 1/2。
- `swipe`: `{dir, player}`；`tilt` / `tiltmove`: 方向或 `{gamma, beta, player}`（体感仅玩家一）。
- 若游戏只依赖点击，可忽略 key/tilt；但桌面端必须可用鼠标，手机端必须可用触摸（pointer 事件统一覆盖）。

## 主题与样式

- 深色主题，用 base.css 变量：`--cyan --violet --green --red --amber --text --muted --panel --panel-2 --line --radius --ease-out --ease-pop --t-fast`。
- 棋盘 `.board--<id>` 自带圆角/边框/阴影；内部元素用绝对定位或 grid。
- 双人并排布局可参考 `.falling-duo`（在各自 CSS 文件内用 `.board--<id>.is-duo` 或内部 wrapper 实现，注意 core 会给根 board 加 `board--<id>` 类）。
- 动画需尊重 `@media (prefers-reduced-motion: reduce)`：在该文件末尾加规则关闭循环动画。
- 所有尺寸用 clamp / 百分比，保证手机可用；不要引入外部图片、字体、图标库。

## 双人设计原则

- 双人必须是**真实对抗或竞速**，不是简单轮流，除非游戏本身天然轮流（棋类）。棋类单人模式应对战简单 AI。
- 切换模式会重建视图（`ctx.mode` 固定），切换即重开。
- 键值记录：棋类对战记录胜负；计时/步数类用 `ctx.storage` 记录最少步数/最短时间，并用 `ctx.hud.setBest()` 显示。

## 完成报告

完成后请给出：游戏 id、中文名、英文名、icon 字符、accent 颜色、tags 数组、help 文案、gyro 布尔值、导出的视图函数名、逻辑模块主要导出函数（供单测）。
