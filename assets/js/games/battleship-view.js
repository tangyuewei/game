import * as logic from '../logic/battleship.js';
import { difficultyForLevel } from '../logic/progression.js';

const CELL = 100 / logic.SIZE;
const AI_DELAY = 350;
const ACCENT = '#818cf8';
const HIT_COLOR = '#f87171';

function cellPercent(r, c) {
  return { x: (c + 0.5) * CELL, y: (r + 0.5) * CELL };
}

function cellFromPercent(x, y) {
  const c = Math.max(0, Math.min(logic.SIZE - 1, Math.floor((x / 100) * logic.SIZE)));
  const r = Math.max(0, Math.min(logic.SIZE - 1, Math.floor((y / 100) * logic.SIZE)));
  return { r, c };
}

function hasKey(list, r, c) {
  return (list || []).indexOf(logic.keyOf(r, c)) !== -1;
}

function setActionLabel(text) {
  const action = document.getElementById('overlay-action');
  if (action) action.textContent = text;
}

// 由已沉舰船的格子推出连续线段，渲染成粗船体。
function sunkSegments(ships) {
  const segments = [];
  for (const ship of ships || []) {
    if (!ship || ship.hits < ship.len) continue;
    const cells = ship.cells.slice().sort((a, b) => a.r - b.r || a.c - b.c);
    segments.push({
      r: cells[0].r,
      c: cells[0].c,
      len: ship.len,
      vertical: cells[0].r !== cells[cells.length - 1].r,
    });
  }
  return segments;
}

function buildFleet(cellsList) {
  return (cellsList || []).map((entry) => {
    const cells = Array.isArray(entry) ? entry : entry.cells;
    return { cells, hits: 0, len: cells.length };
  });
}

function guardControl(node) {
  ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'touchend'].forEach((type) => {
    node.addEventListener(type, (event) => event.stopPropagation());
  });
}

export function createBattleshipView(ctx) {
  const solo = ctx.mode !== 'duo';
  let phase = 'place'; // 'place' | 'fire' | 'over'
  let placingPlayer = 1; // duo 第二阶段为 2；solo 始终为 1
  let cells = [];
  let cursor = [0, 0];
  let vertical = false;
  let fleetSoFar = [];
  let placed = 0;
  const boards = [null, null]; // 玩家 1 / 玩家 2 的己方棋盘（含舰船）
  const views = [null, null]; // 各自对敌方海域的射击记录
  let turn = 0; // 0 = 玩家 1，1 = 玩家 2 / 电脑
  let handoff = null; // 交接遮罩：等待点击「继续」
  let showOwnBoard = false;
  let paused = false;
  let destroyed = false;
  let aiTimer = null; // { handle, run }
  let pendingAi = false;
  let wins = ctx.storage.get('battleship:wins', 0);
  let losses = ctx.storage.get('battleship:losses', 0);
  let streak = ctx.storage.get('battleship:streak', 0);
  let bestStreak = ctx.storage.get('battleship:bestStreak', 0);
  let level = ctx.mode !== 'duo' ? ctx.storage.get('level:battleship', 1) : 1;
  let duoWins = [0, 0];
  let pickedUp = null; // 从己方舰队拿起的船：{ cells, len }，再次点击放回
  let controls = null;
  let toggle = null;

  function makeView() {
    return { shots: [], misses: [], hits: [], sunk: 0, over: false };
  }

  function emptyGame(ships) {
    return { ships: ships || [], shots: [], misses: [], hits: [], over: false, sunk: 0 };
  }

  function build() {
    ctx.board.innerHTML = '';
    cells = [];
    const rows = document.createElement('div');
    rows.className = 'bs-grid';
    for (let r = 0; r < logic.SIZE; r += 1) {
      const row = [];
      for (let c = 0; c < logic.SIZE; c += 1) {
        const node = document.createElement('div');
        node.className = 'bs-cell';
        node.dataset.r = String(r);
        node.dataset.c = String(c);
        node.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列`);
        node.innerHTML = '<span class="bs-cell__ship"></span><span class="bs-cell__marker"></span><span class="bs-cell__preview"></span>';
        rows.appendChild(node);
        row.push(node);
      }
      cells.push(row);
    }
    ctx.board.appendChild(rows);

    controls = document.createElement('div');
    controls.className = 'bs-handoff';
    const rotate = document.createElement('button');
    rotate.type = 'button';
    rotate.className = 'btn bs-handoff__rotate';
    rotate.textContent = '↻ 旋转 (R)';
    rotate.addEventListener('click', () => {
      if (paused) return;
      vertical = !vertical;
      renderPreview();
      updateHud();
    });
    const randomize = document.createElement('button');
    randomize.type = 'button';
    randomize.className = 'btn bs-handoff__random';
    randomize.textContent = '🎲 随机布置';
    randomize.addEventListener('click', randomPlace);
    const start = document.createElement('button');
    start.type = 'button';
    start.className = 'btn btn--primary bs-handoff__start';
    start.textContent = '⚔ 开始对战';
    start.addEventListener('click', startBattle);
    controls.append(rotate, randomize, start);
    [rotate, randomize, start].forEach(guardControl);
    ctx.board.appendChild(controls);

    toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn bs-toggle';
    toggle.setAttribute('aria-pressed', 'false');
    toggle.textContent = '◈ 己方舰队';
    toggle.addEventListener('click', () => {
      if (phase !== 'fire' || paused || handoff) return;
      showOwnBoard = !showOwnBoard;
      toggle.setAttribute('aria-pressed', String(showOwnBoard));
      renderFire();
      updateHud();
    });
    guardControl(toggle);
    // 挂在 .board-wrap 而非 #board：棋盘有 overflow:hidden，放在棋盘内部会被裁切，
    // 真人点不到"己方舰队"按钮。wrap 由 core 的视图切换兜底逻辑负责清理。
    const wrap = ctx.board.parentElement;
    (wrap || ctx.board).appendChild(toggle);

    ctx.board.classList.toggle('is-duo', ctx.mode === 'duo');
  }

  function clearAi() {
    if (aiTimer && aiTimer.handle != null) window.clearTimeout(aiTimer.handle);
    aiTimer = null;
  }

  function scheduleAi(run) {
    clearAi();
    if (paused || destroyed || phase !== 'fire' || !solo) return;
    aiTimer = { handle: null, run };
    const fire = () => {
      if (destroyed || !aiTimer) return;
      const pending = aiTimer;
      aiTimer = null;
      if (paused || phase !== 'fire') return;
      pending.run();
    };
    aiTimer.handle = window.setTimeout(fire, AI_DELAY);
  }

  function renderPreview() {
    if (phase !== 'place') return;
    let preview = [];
    if (pickedUp) {
      const anchor = pickedUp.cells[0];
      preview = pickedUp.cells.map((p) => ({ r: cursor[0] + p.r - anchor.r, c: cursor[1] + p.c - anchor.c }));
    } else if (placed < logic.FLEET.length) {
      preview = logic.fleetCells(cursor[0], cursor[1], logic.FLEET[placed], vertical);
    }
    const valid = preview.length > 0 && logic.canPlace(fleetSoFar, preview);
    for (let r = 0; r < logic.SIZE; r += 1) {
      for (let c = 0; c < logic.SIZE; c += 1) {
        const cell = cells[r][c];
        cell.classList.toggle('is-preview', preview.some((p) => p.r === r && p.c === c));
        cell.classList.toggle('is-preview-bad', preview.length > 0 && !valid);
      }
    }
  }

  function renderPlace() {
    for (let r = 0; r < logic.SIZE; r += 1) {
      for (let c = 0; c < logic.SIZE; c += 1) {
        const cell = cells[r][c];
        cell.classList.remove('is-ship', 'is-hit', 'is-miss', 'is-sunk', 'is-cursor', 'is-preview', 'is-preview-bad');
        cell.classList.toggle('is-cursor', r === cursor[0] && c === cursor[1]);
        cell.classList.toggle('is-occupied', fleetSoFar.some((ship) => ship.cells.some((p) => p.r === r && p.c === c)));
        cell.classList.toggle('is-picked', pickedUp != null && pickedUp.cells.some((p) => p.r === r && p.c === c));
        const occupied = fleetSoFar.some((ship) => ship.cells.some((p) => p.r === r && p.c === c));
        cell.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列 ${occupied ? '有舰船' : '空'}${r === cursor[0] && c === cursor[1] ? ' 光标' : ''}`);
      }
    }
    renderPreview();
    controls.hidden = false;
    controls.querySelector('.bs-handoff__start').disabled = placed !== logic.FLEET.length;
    controls.querySelector('.bs-handoff__rotate').textContent = `↻ ${vertical ? '纵向' : '横向'} (R)`;
    toggle.hidden = true;
    ctx.board.classList.add('is-place');
    ctx.board.classList.remove('is-fire', 'is-own', 'is-over');
  }

  function renderFire() {
    ctx.board.classList.remove('is-place', 'is-over');
    ctx.board.classList.add('is-fire');
    ctx.board.classList.toggle('is-own', showOwnBoard);
    controls.hidden = true;
    toggle.hidden = false;

    const targetBoard = boards[1 - turn];
    const view = views[turn];
    const enemyView = showOwnBoard ? views[1 - turn] : null;
    const ownShipKeys = new Set();
    if (showOwnBoard && boards[turn]) {
      (boards[turn].ships || []).forEach((ship) => ship.cells.forEach((cell) => {
        ownShipKeys.add(logic.keyOf(cell.r, cell.c));
      }));
    }

    const viewMap = new Map();
    (view.hits || []).forEach((key) => viewMap.set(key, 'hit'));
    (view.misses || []).forEach((key) => viewMap.set(key, 'miss'));
    let sunkShips = targetBoard ? (targetBoard.ships || []).map((ship) => ({
      ...ship,
      hits: ship.cells.filter((cell) => hasKey(view.hits, cell.r, cell.c)).length,
    })) : [];
    if (showOwnBoard && boards[turn] && enemyView) {
      sunkShips = (boards[turn].ships || []).map((ship) => ({
        ...ship,
        hits: ship.cells.filter((cell) => hasKey(enemyView.hits, cell.r, cell.c)).length,
      }));
    }
    const sunkMap = new Map();
    sunkSegments(sunkShips).forEach((seg, idx) => {
      for (let i = 0; i < seg.len; i += 1) {
        const r = seg.vertical ? seg.r + i : seg.r;
        const c = seg.vertical ? seg.c : seg.c + i;
        sunkMap.set(logic.keyOf(r, c), idx);
      }
    });

    for (let r = 0; r < logic.SIZE; r += 1) {
      for (let c = 0; c < logic.SIZE; c += 1) {
        const cell = cells[r][c];
        const key = logic.keyOf(r, c);
        cell.classList.remove('is-preview', 'is-preview-bad', 'is-cursor', 'is-occupied');
        let mark = viewMap.get(key) || '';
        if (showOwnBoard && enemyView) {
          mark = hasKey(enemyView.hits, r, c) ? 'hit' : hasKey(enemyView.misses, r, c) ? 'miss' : '';
        }
        cell.classList.toggle('is-ship', showOwnBoard && ownShipKeys.has(key));
        cell.classList.toggle('is-hit', mark === 'hit');
        cell.classList.toggle('is-miss', mark === 'miss');
        cell.classList.toggle('is-sunk', sunkMap.has(key));
        cell.classList.toggle('is-cursor', r === cursor[0] && c === cursor[1]);
        const state = mark === 'hit' ? '命中' : mark === 'miss' ? '未命中' : showOwnBoard && ownShipKeys.has(key) ? '己方舰船' : '未知';
        cell.setAttribute('aria-label', `第 ${r + 1} 行第 ${c + 1} 列 ${state}`);
        cell.style.setProperty('--sunk-i', sunkMap.has(key) ? String(sunkMap.get(key)) : '-1');
      }
    }
  }

  function updateHud() {
    if (!views[0]) {
      ctx.hud.setScore(solo ? '0胜 0负' : '0 : 0');
    } else {
      ctx.hud.setScore(`${views[0].sunk} : ${views[1].sunk}`);
    }
    if (phase === 'place') {
      ctx.hud.setExtra(ctx.mode === 'duo'
        ? `布置阶段 · 玩家 ${placingPlayer} · ${vertical ? '纵向' : '横向'}`
        : `布置阶段 · ${vertical ? '纵向' : '横向'} · R 旋转`);
    } else if (phase === 'over') {
      ctx.hud.setExtra(solo
        ? `战绩 ${wins} 胜 ${losses} 负 · 连胜 ${streak} · 最佳 ${bestStreak}`
        : `总比分 ${duoWins[0]} : ${duoWins[1]}`);
    } else if (paused) {
      ctx.hud.setExtra('已暂停');
    } else if (solo) {
      ctx.hud.setExtra(turn === 0
        ? `第 ${level} 关 · 你的回合 · 点击开火`
        : `第 ${level} 关 · 电脑思考中…`);
    } else {
      ctx.hud.setExtra(`玩家 ${turn + 1} 回合 · 「己方舰队」可切换视角`);
    }
  }

  function showHandoff(title, desc, fn, label = '继续') {
    ctx.hud.overlay(title, desc, { actionLabel: label });
    handoff = fn;
  }

  function acceptHandoff() {
    if (!handoff || paused) return false;
    const fn = handoff;
    handoff = null;
    fn();
    return true;
  }

  function applyRandomFleet() {
    const game = logic.createGame();
    fleetSoFar = game.ships.map((ship) => ({
      cells: ship.cells.map((cell) => ({ r: cell.r, c: cell.c })),
      hits: 0,
      len: ship.len,
    }));
    placed = fleetSoFar.length;
    pickedUp = null;
    if (placed > 0) {
      const next = fleetSoFar[placed - 1].cells[0];
      cursor = [next.r, next.c];
    }
    renderPlace();
    updateHud();
  }

  function randomPlace() {
    if (phase !== 'place' || paused) return;
    if (placed > 0) {
      showHandoff('随机布置会覆盖当前舰队', '当前已布置的舰船将被替换，确定继续吗？', () => {
        applyRandomFleet();
      }, '确定覆盖');
      return;
    }
    applyRandomFleet();
  }

  function pickUpShipAt(r, c) {
    const idx = fleetSoFar.findIndex((ship) => ship.cells.some((p) => p.r === r && p.c === c));
    if (idx < 0) return false;
    const ship = fleetSoFar[idx];
    pickedUp = { cells: ship.cells, len: ship.len, index: idx };
    fleetSoFar.splice(idx, 1);
    placed = fleetSoFar.length;
    cursor = [ship.cells[0].r, ship.cells[0].c];
    vertical = ship.cells[0].r !== ship.cells[ship.cells.length - 1].r;
    ctx.toast(`已拿起 ${ship.len} 格舰船，点击新位置放下`);
    renderPlace();
    updateHud();
    return true;
  }

  function placeAtCursor() {
    if (phase !== 'place' || paused) return;
    if (pickedUp) {
      const anchor = pickedUp.cells[0];
      const candidate = pickedUp.cells.map((p) => ({
        r: cursor[0] + p.r - anchor.r,
        c: cursor[1] + p.c - anchor.c,
      }));
      if (!logic.canPlace(fleetSoFar, candidate)) {
        ctx.toast('这里放不下，换个位置');
        return;
      }
      fleetSoFar.splice(Math.min(pickedUp.index, fleetSoFar.length), 0, {
        cells: candidate, hits: 0, len: pickedUp.len,
      });
      pickedUp = null;
      placed = fleetSoFar.length;
      renderPlace();
      updateHud();
      return;
    }
    if (placed >= logic.FLEET.length) {
      // 舰队已完成：点击已放置的船可以拿起并重新摆放。
      if (!pickUpShipAt(cursor[0], cursor[1])) ctx.toast('这里没有舰船，点击己方舰船可拿起');
      return;
    }
    // 尚未放满时，点击已有舰船也可直接拿起调整。
    if (pickUpShipAt(cursor[0], cursor[1])) return;
    const candidate = logic.fleetCells(cursor[0], cursor[1], logic.FLEET[placed], vertical);
    if (!logic.canPlace(fleetSoFar, candidate)) {
      ctx.toast('这里放不下，换个位置或旋转方向');
      return;
    }
    fleetSoFar.push({ cells: candidate, hits: 0, len: candidate.length });
    placed += 1;
    if (placed < logic.FLEET.length) {
      const next = logic.fleetCells(cursor[0], cursor[1], logic.FLEET[placed], vertical);
      const spot = next.find((p) => p.r < logic.SIZE && p.c < logic.SIZE
        && !fleetSoFar.some((ship) => ship.cells.some((q) => q.r === p.r && q.c === p.c)));
      if (spot) cursor = [spot.r, spot.c];
    }
    renderPlace();
    updateHud();
  }

  function startBattle() {
    if (phase !== 'place' || placed !== logic.FLEET.length || paused) return;
    boards[placingPlayer - 1] = { ships: buildFleet(fleetSoFar) };
    if (solo) {
      boards[1] = logic.createGame();
      beginFire();
      return;
    }
    if (placingPlayer === 2) {
      // 玩家 2 布置完毕，直接开战；此前无论谁点开始都弹交接遮罩，
      // 导致玩家 2 永远卡在「交给玩家 2」的死循环里。
      beginFire();
      return;
    }
    showHandoff('交给玩家 2', '请玩家 2 遮挡屏幕后布置舰队，完成后点击「继续」', () => {
      placingPlayer = 2;
      cursor = [0, 0];
      vertical = false;
      fleetSoFar = [];
      placed = 0;
      renderPlace();
      updateHud();
    });
    ctx.toast('玩家 1 布置完成，请交给玩家 2');
  }

  function beginFire() {
    phase = 'fire';
    turn = 0;
    showOwnBoard = false;
    views[0] = makeView();
    views[1] = makeView();
    handoff = null;
    setActionLabel('再来一局');
    ctx.hud.hideOverlay();
    cursor = [0, 0];
    renderFire();
    updateHud();
    ctx.announce('对战开始，开火！');
  }

  function finish() {
    phase = 'over';
    clearAi();
    pendingAi = false;
    if (handoff) {
      handoff = null;
      showHandoff('对局结束', '点击「查看结果」揭晓胜负', () => revealResult(), '查看结果');
      return;
    }
    revealResult();
  }

  function revealResult() {
    phase = 'over';
    ctx.board.classList.add('is-over');
    let title;
    let desc;
    if (solo) {
      if (turn === 0) {
        wins += 1;
        streak += 1;
        level += 1;
      } else {
        losses += 1;
        streak = 0;
        level = 1;
      }
      ctx.storage.set('battleship:wins', wins);
      ctx.storage.set('battleship:losses', losses);
      ctx.storage.set('battleship:streak', streak);
      ctx.storage.set('battleship:bestStreak', Math.max(bestStreak, streak));
      ctx.storage.set('level:battleship', level);
      const custom = turn === 0
        ? { actionLabel: '下一关', onAction: () => reset() }
        : { actionLabel: '再来一局', onAction: () => reset() };
      title = turn === 0 ? '你赢了！' : '电脑获胜';
      desc = turn === 0
        ? `击沉 ${views[0].sunk} 艘 · 第 ${level} 关 · 连胜 ${streak} · 战绩 ${wins} 胜 ${losses} 负`
        : `击沉 ${views[0].sunk} 艘 · 连胜中断 · 战绩 ${wins} 胜 ${losses} 负`;
      ctx.hud.saveBest(views[0].sunk);
      setActionLabel(custom.actionLabel);
      ctx.hud.overlay(title, desc, custom);
      ctx.announce(title);
      updateHud();
      return;
    } else {
      const winner = turn;
      duoWins[winner] += 1;
      title = `玩家 ${winner + 1} 获胜`;
      desc = `击沉 ${views[0].sunk} : ${views[1].sunk} · 总比分 ${duoWins[0]} : ${duoWins[1]}`;
    }
    const color = solo || turn === 0 ? ACCENT : HIT_COLOR;
    ctx.fx.burst(50, 50, color, 20);
    ctx.hud.overlay(title, desc);
    ctx.announce(title);
    updateHud();
  }

  function resolveFire(shooter, target, r, c) {
    const view = views[shooter];
    const board = boards[target];
    if (!view || !board || hasKey(view.shots, r, c)) return false;
    const game = emptyGame(board.ships);
    game.shots = view.shots;
    game.hits = view.hits;
    game.misses = view.misses;
    game.sunk = view.sunk;
    game.over = view.over;
    const result = logic.fire(game, r, c);
    if (!result.valid) return false;
    views[shooter] = {
      shots: result.game.shots,
      hits: result.game.hits,
      misses: result.game.misses,
      sunk: result.game.sunk,
      over: result.game.over,
    };
    const pos = cellPercent(r, c);
    if (result.hit) {
      ctx.fx.burst(pos.x, pos.y, HIT_COLOR, result.sunk ? 16 : 8);
      ctx.announce(result.sunk ? `击沉敌方 ${result.shipLen} 格舰船！` : '命中！');
    } else {
      ctx.fx.burst(pos.x, pos.y, '#38bdf8', 6);
      ctx.announce('未命中');
    }
    renderFire();
    updateHud();
    if (result.over) {
      finish();
      return true;
    }
    if (!solo) {
      turn = 1 - turn;
      showOwnBoard = false;
      toggle.setAttribute('aria-pressed', 'false');
      renderFire();
      updateHud();
      showHandoff(`玩家 ${turn + 1} 回合`, '点击「继续」并交给玩家 2', () => {
        cursor = [0, 0];
        renderFire();
        updateHud();
      }, '继续');
    } else if (shooter === 0) {
      turn = 1;
      renderFire();
      updateHud();
      scheduleAi(aiTurn);
    } else {
      turn = 0;
      renderFire();
      updateHud();
    }
    return true;
  }

  function aiTurn() {
    if (destroyed || paused || phase !== 'fire' || turn !== 1) return;
    const ships = (boards[0].ships || []).map((ship) => ({
      ...ship,
      hits: ship.cells.filter((cell) => hasKey(views[1].hits, cell.r, cell.c)).length,
    }));
    const difficulty = solo ? difficultyForLevel(level) : 'normal';
    const target = logic.chooseTarget({ ships, hits: views[1].hits, shots: views[1].shots }, Math.random, difficulty);
    if (target) resolveFire(1, 0, target.r, target.c);
  }

  // core 把 KeyR 全局当作「重新开始」，布置阶段在捕获阶段截获为旋转。
  ctx.listen(document, 'keydown', (event) => {
    if (paused) return;
    const tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (event.code === 'KeyR') {
      if (phase === 'place') {
        event.preventDefault();
        event.stopPropagation();
        vertical = !vertical;
        renderPreview();
        updateHud();
      } else if (phase === 'fire') {
        // 对战中 R 不再触发 core 的「重新开始」，只做提示。
        event.preventDefault();
        event.stopPropagation();
        ctx.toast('对战进行中不能重新开始');
      }
      return;
    }
    if (phase === 'over' && handoff && event.code === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      acceptHandoff();
    }
  }, true);

  // core 的遮罩「再来一局」按钮固定触发 restart；交接时截获为「继续」。
  ctx.listen(document, 'click', (event) => {
    if (!handoff || !event.target || event.target.id !== 'overlay-action') return;
    event.preventDefault();
    event.stopPropagation();
    if (acceptHandoff()) {
      // core 的遮罩按钮 click 处理器在冒泡阶段执行；这里 stopPropagation 后它不会
      // 触发，必须自己关闭遮罩，否则交接后遮罩一直盖着棋盘，玩家 2 无法摆放。
      ctx.hud.hideOverlay();
    }
  }, true);

  function reset() {
    clearAi();
    pendingAi = false;
    phase = 'place';
    placingPlayer = 1;
    cursor = [0, 0];
    vertical = false;
    fleetSoFar = [];
    placed = 0;
    pickedUp = null;
    boards[0] = null;
    boards[1] = null;
    views[0] = null;
    views[1] = null;
    turn = 0;
    handoff = null;
    showOwnBoard = false;
    paused = false;
    setActionLabel('再来一局');
    build();
    ctx.hud.hideOverlay();
    renderPlace();
    updateHud();
  }

  ctx.onDestroy(() => {
    destroyed = true;
    clearAi();
  });

  return {
    start() {
      reset();
      ctx.setPad(solo);
    },
    restart() { reset(); },
    pause() {
      if (paused) return;
      paused = true;
      if (aiTimer && aiTimer.handle != null) {
        window.clearTimeout(aiTimer.handle);
        aiTimer.handle = null;
        pendingAi = true;
      }
      updateHud();
    },
    resume() {
      if (!paused) return;
      paused = false;
      if (pendingAi && phase === 'fire' && solo && turn === 1) {
        pendingAi = false;
        scheduleAi(aiTurn);
      }
      updateHud();
    },
    destroy() {
      destroyed = true;
      clearAi();
    },
    handleInput(type, payload) {
      if (destroyed) return;
      if (type !== 'key' && type !== 'pointer') return;

      if (phase === 'place') {
        if (ctx.mode === 'duo' && type === 'key' && payload.player !== placingPlayer) return;
        if (type === 'pointer') {
          if (payload.phase !== 'down' || payload.button > 0) return;
          const cell = cellFromPercent(payload.x, payload.y);
          cursor = [cell.r, cell.c];
          placeAtCursor();
          return;
        }
        if (payload.dir) {
          const delta = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[payload.dir];
          if (delta) cursor = [
            Math.max(0, Math.min(logic.SIZE - 1, cursor[0] + delta[0])),
            Math.max(0, Math.min(logic.SIZE - 1, cursor[1] + delta[1])),
          ];
        }
        if (payload.action) placeAtCursor();
        renderPreview();
        return;
      }

      if (phase !== 'fire' || paused) return;
      if (handoff) {
        if (type === 'key' && payload.action) acceptHandoff();
        else if (type === 'pointer' && payload.phase === 'down' && payload.button === 0) acceptHandoff();
        return;
      }
      if (solo) {
        if (turn !== 0 || (type === 'key' && payload.player !== 1)) return;
        if (type === 'pointer' && payload.phase === 'move') {
          const cell = cellFromPercent(payload.x, payload.y);
          cursor = [cell.r, cell.c];
          renderFire();
          return;
        }
        if (type === 'pointer' && payload.phase === 'down' && payload.button === 0) {
          const cell = cellFromPercent(payload.x, payload.y);
          cursor = [cell.r, cell.c];
          resolveFire(0, 1, cell.r, cell.c);
        } else if (type === 'key') {
          const delta = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[payload.dir];
          if (delta) {
            cursor = [
              Math.max(0, Math.min(logic.SIZE - 1, cursor[0] + delta[0])),
              Math.max(0, Math.min(logic.SIZE - 1, cursor[1] + delta[1])),
            ];
            renderFire();
          } else if (payload.action) {
            resolveFire(0, 1, cursor[0], cursor[1]);
          }
        }
        return;
      }

      // 双人采用交接制：每次射击前明确交接，因此指针不按 X 半屏分配玩家。
      if (type === 'key' && payload.player !== turn + 1) return;
      if (type === 'pointer') {
        if (payload.button > 0) return;
        if (payload.phase === 'move') {
          const cell = cellFromPercent(payload.x, payload.y);
          cursor = [cell.r, cell.c];
          renderFire();
        } else if (payload.phase === 'down') {
          const cell = cellFromPercent(payload.x, payload.y);
          cursor = [cell.r, cell.c];
          resolveFire(turn, 1 - turn, cell.r, cell.c);
        }
        return;
      }
      const delta = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[payload.dir];
      if (delta) {
        cursor = [
          Math.max(0, Math.min(logic.SIZE - 1, cursor[0] + delta[0])),
          Math.max(0, Math.min(logic.SIZE - 1, cursor[1] + delta[1])),
        ];
        renderFire();
      } else if (payload.action) {
        resolveFire(turn, 1 - turn, cursor[0], cursor[1]);
      }
    },
  };
}
