(() => {
  const cv = document.getElementById('cv');
  const ctx = cv.getContext('2d');

  const rightPane = document.getElementById('right');

  const timerEl = document.getElementById('timer');
  const info = document.getElementById('info');

  const fileInput = document.getElementById('file');
  const sizeSel = document.getElementById('size');
  const shuffleBtn = document.getElementById('shuffle');
  const resetBtn = document.getElementById('reset');

  const chainChk = document.getElementById('chain');
  const gapSlider = document.getElementById('gap');
  const gapv = document.getElementById('gapv');

  const strokeSlider = document.getElementById('stroke');
  const strokev = document.getElementById('strokev');

  const radiusSlider = document.getElementById('radius');
  const radiusv = document.getElementById('radiusv');

  let N = Number(sizeSel.value);
  let board = [];
  let solvedBoard = [];

  let img = null;
  let fitted = null; // offscreen pixel canvas (cv.width/cv.height)

  let cssW = 720;
  let cssH = 720;
  let dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));

  let gap = Number(gapSlider.value);
  let strokeW = Number(strokeSlider.value);
  let radius = Number(radiusSlider.value);

  let drag = null;

  // ---------------- Timer ----------------
  let timerRunning = false;
  let timerStartPerf = 0;
  let timerAccumMs = 0;
  let timerRaf = 0;

  const MAX_MS = ((99 * 3600 + 99 * 60 + 99) * 1000 + 990);

  function clampMs(ms) {
    if (ms < 0) return 0;
    if (ms > MAX_MS) return MAX_MS;
    return ms;
  }

  function formatTime(ms) {
    ms = clampMs(ms);
    const cs = Math.round(ms / 10); // 0.01s
    const cs2 = cs % 100;

    const totalSeconds = Math.floor(cs / 100);
    const s = totalSeconds % 60;
    const totalMinutes = Math.floor(totalSeconds / 60);
    const m = totalMinutes % 60;
    const h = Math.floor(totalMinutes / 60);

    const HH = String(Math.min(h, 99)).padStart(2, '0');
    const MM = String(Math.min(m, 99)).padStart(2, '0');
    const SS = String(Math.min(s, 99)).padStart(2, '0');
    const CC = String(cs2).padStart(2, '0');
    return `${HH}:${MM}:${SS}.${CC}`;
  }

  function getTimerMsNow() {
    if (!timerRunning) return timerAccumMs;
    return clampMs(timerAccumMs + (performance.now() - timerStartPerf));
  }

  function timerStart(reset = false) {
    if (reset) timerAccumMs = 0;
    timerStartPerf = performance.now();
    timerRunning = true;
    timerLoop();
  }

  function timerStop() {
    if (!timerRunning) return;
    timerAccumMs = getTimerMsNow();
    timerRunning = false;
    if (timerRaf) cancelAnimationFrame(timerRaf);
    timerRaf = 0;
  }

  function timerReset() {
    timerStop();
    timerAccumMs = 0;
    timerEl.textContent = formatTime(0);
  }

  function timerLoop() {
    if (!timerRunning) return;
    timerRaf = requestAnimationFrame(timerLoop);
    // 实时走表：刷新 timer + 允许 drawBoard 更新完成停表逻辑
    drawBoard();
  }
  // ---------------- /Timer ----------------

  function idx(r, c) { return r * N + c; }
  function rcFromPos(pos) { return { r: Math.floor(pos / N), c: pos % N }; }

  function initBoard() {
    board = Array.from({ length: N * N }, (_, i) => i);
    solvedBoard = board.slice();
  }

  function shuffleBoard() {
    for (let i = board.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [board[i], board[j]] = [board[j], board[i]];
    }
  }

  function resetBoard() { board = solvedBoard.slice(); }

  function homeRC(tileId) { return { r: Math.floor(tileId / N), c: tileId % N }; }

  function isSolvedByPosition(bd = board) {
    for (let pos = 0; pos < bd.length; pos++) if (bd[pos] !== pos) return false;
    return true;
  }

  // ---------- 右侧容器可用尺寸：画布尽量大 ----------
  function getRightPaneSize() {
    const rect = rightPane.getBoundingClientRect();
    // rightPane 有 padding 12px，已经在 CSS 内，canvas会被居中；这里再留一点安全边
    const w = Math.max(240, rect.width - 24);
    const h = Math.max(240, rect.height - 24);
    return { w, h };
  }

  function computeCanvasCssSize() {
    const { w: maxW, h: maxH } = getRightPaneSize();
    const ar = img ? (img.width / img.height) : 1;

    // 以 maxW 为主
    let w = maxW;
    let h = w / ar;
    if (h > maxH) {
      h = maxH;
      w = h * ar;
    }

    cssW = Math.round(w);
    cssH = Math.round(h);
  }

  function resizeCanvas() {
    cv.style.width = `${cssW}px`;
    cv.style.height = `${cssH}px`;

    dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    cv.width = Math.round(cssW * dpr);
    cv.height = Math.round(cssH * dpr);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function ensureFittedCanvas() {
    computeCanvasCssSize();
    resizeCanvas();

    if (!img) {
      fitted = null;
      return;
    }

    const off = document.createElement('canvas');
    off.width = cv.width;
    off.height = cv.height;

    const octx = off.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';

    // 画布比例与图片一致（按比例适配），无裁剪铺满
    octx.drawImage(img, 0, 0, off.width, off.height);
    fitted = off;
  }

  // ---------- 正确相邻连通块 ----------
  function isCorrectNeighbor(tileA, tileB, dir) {
    const ha = homeRC(tileA), hb = homeRC(tileB);
    if (dir === 'R') return hb.r === ha.r && hb.c === ha.c + 1;
    if (dir === 'L') return hb.r === ha.r && hb.c === ha.c - 1;
    if (dir === 'D') return hb.c === ha.c && hb.r === ha.r + 1;
    if (dir === 'U') return hb.c === ha.c && hb.r === ha.r - 1;
    return false;
  }

  function computeComponents(bd = board) {
    const compId = new Int32Array(N * N).fill(-1);
    let compCount = 0;

    function neigh(pos) {
      const { r, c } = rcFromPos(pos);
      const res = [];
      if (c + 1 < N) res.push({ pos: idx(r, c + 1), dir: 'R' });
      if (c - 1 >= 0) res.push({ pos: idx(r, c - 1), dir: 'L' });
      if (r + 1 < N) res.push({ pos: idx(r + 1, c), dir: 'D' });
      if (r - 1 >= 0) res.push({ pos: idx(r - 1, c), dir: 'U' });
      return res;
    }

    for (let start = 0; start < N * N; start++) {
      if (compId[start] !== -1) continue;
      const q = [start];
      compId[start] = compCount;

      while (q.length) {
        const p = q.pop();
        const tA = bd[p];
        for (const nb of neigh(p)) {
          const p2 = nb.pos;
          if (compId[p2] !== -1) continue;
          const tB = bd[p2];
          if (isCorrectNeighbor(tA, tB, nb.dir)) {
            compId[p2] = compCount;
            q.push(p2);
          }
        }
      }
      compCount++;
    }

    const sizes = new Int32Array(compCount);
    for (let i = 0; i < compId.length; i++) sizes[compId[i]]++;
    return { compId, sizes, compCount };
  }

  function strokeStyleForComponent(id) {
    const hue = (id * 47) % 360;
    return `hsla(${hue}, 85%, 52%, 0.95)`;
  }

  function drawComponentOutlines(compId, sizes) {
    const cellW = cssW / N;
    const cellH = cssH / N;

    const lw = Math.max(1, strokeW);
    const inset = Math.min(Math.max(1, gap * 0.25), Math.min(cellW, cellH) * 0.20);
    const eps = 0.35;

    ctx.save();
    ctx.lineWidth = lw;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'square';

    for (let pos = 0; pos < N * N; pos++) {
      const id = compId[pos];
      if (sizes[id] <= 1) continue;

      const { r, c } = rcFromPos(pos);
      const top = r === 0 ? -1 : compId[idx(r - 1, c)];
      const bottom = r === N - 1 ? -1 : compId[idx(r + 1, c)];
      const left = c === 0 ? -1 : compId[idx(r, c - 1)];
      const right = c === N - 1 ? -1 : compId[idx(r, c + 1)];

      const x0 = c * cellW + inset;
      const y0 = r * cellH + inset;
      const x1 = (c + 1) * cellW - inset;
      const y1 = (r + 1) * cellH - inset;

      ctx.strokeStyle = strokeStyleForComponent(id);

      if (top !== id) { ctx.beginPath(); ctx.moveTo(x0 - eps, y0); ctx.lineTo(x1 + eps, y0); ctx.stroke(); }
      if (right !== id) { ctx.beginPath(); ctx.moveTo(x1, y0 - eps); ctx.lineTo(x1, y1 + eps); ctx.stroke(); }
      if (bottom !== id) { ctx.beginPath(); ctx.moveTo(x0 - eps, y1); ctx.lineTo(x1 + eps, y1); ctx.stroke(); }
      if (left !== id) { ctx.beginPath(); ctx.moveTo(x0, y0 - eps); ctx.lineTo(x0, y1 + eps); ctx.stroke(); }
    }
    ctx.restore();
  }

  function getCellsForComponent(componentId, compIdArr) {
    const cells = [];
    for (let pos = 0; pos < N * N; pos++) if (compIdArr[pos] === componentId) cells.push(pos);
    return cells;
  }

  function computeAnchor(cells) {
    let best = null;
    for (const pos of cells) {
      const { r, c } = rcFromPos(pos);
      if (!best || r < best.r || (r === best.r && c < best.c)) best = { r, c, pos };
    }
    return best;
  }

  function computeOffsets(cells, anchor) {
    return cells.map(pos => {
      const { r, c } = rcFromPos(pos);
      return { pos, dr: r - anchor.r, dc: c - anchor.c };
    });
  }

  // 稳定排挤：链式回退（避免吞块）
  function applyGroupTranslateStable(bdIn, offsets, anchorStartRC, anchorTargetRC) {
    const dr = anchorTargetRC.r - anchorStartRC.r;
    const dc = anchorTargetRC.c - anchorStartRC.c;

    // 越界检查
    for (const o of offsets) {
      const r = anchorStartRC.r + o.dr + dr;
      const c = anchorStartRC.c + o.dc + dc;
      if (r < 0 || r >= N || c < 0 || c >= N) return null;
    }

    const src = offsets.map(o => o.pos);
    const dst = offsets.map(o => idx(anchorStartRC.r + o.dr + dr, anchorStartRC.c + o.dc + dc));

    const srcSet = new Set(src);
    const dstSet = new Set(dst);

    const dPos = dr * N + dc;
    const bdOut = bdIn.slice();

    for (let i = 0; i < src.length; i++) bdOut[dst[i]] = bdIn[src[i]];

    for (let i = 0; i < dst.length; i++) {
      const q = dst[i];
      if (srcSet.has(q)) continue;
      const displaced = bdIn[q];

      let back = q - dPos;
      while (dstSet.has(back)) back -= dPos;
      if (srcSet.has(back)) bdOut[back] = displaced;
    }

    return bdOut;
  }

  function roundedRectPath(x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  // ---------- 渲染 ----------
  function drawBoard() {
    // timer UI（独立显示）
    timerEl.textContent = formatTime(getTimerMsNow());

    ctx.clearRect(0, 0, cssW, cssH);

    if (!fitted) {
      ctx.fillStyle = '#f6f6f6';
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.fillStyle = '#666';
      ctx.font = '16px sans-serif';
      ctx.fillText('导入一张图片开始', 20, 30);
      info.textContent = '';
      return;
    }

    const cellW = cssW / N;
    const cellH = cssH / N;

    const pad = Math.max(0, gap * 0.5);
    const dstW = Math.max(1, cellW - gap);
    const dstH = Math.max(1, cellH - gap);

    const bd = (drag && drag.mode === 'group' && drag.previewBoard) ? drag.previewBoard : board;

    for (let pos = 0; pos < bd.length; pos++) {
      if (drag && drag.mode === 'single' && pos === drag.fromPos) continue;

      const tileId = bd[pos];
      const src = homeRC(tileId);
      const { r, c } = rcFromPos(pos);

      const sx = src.c * (fitted.width / N);
      const sy = src.r * (fitted.height / N);
      const sw = (fitted.width / N);
      const sh = (fitted.height / N);

      const dx = c * cellW + pad;
      const dy = r * cellH + pad;

      if (radius > 0) {
        ctx.save();
        roundedRectPath(dx, dy, dstW, dstH, radius);
        ctx.clip();
        ctx.drawImage(fitted, sx, sy, sw, sh, dx, dy, dstW, dstH);
        ctx.restore();
      } else {
        ctx.drawImage(fitted, sx, sy, sw, sh, dx, dy, dstW, dstH);
      }
    }

    const comps = computeComponents(bd);
    drawComponentOutlines(comps.compId, comps.sizes);

    if (drag && drag.mode === 'single') {
      const tileId = drag.tileId;
      const src = homeRC(tileId);

      const sx = src.c * (fitted.width / N);
      const sy = src.r * (fitted.height / N);
      const sw = (fitted.width / N);
      const sh = (fitted.height / N);

      const dx = drag.px - dstW / 2;
      const dy = drag.py - dstH / 2;

      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.shadowColor = 'rgba(0,0,0,0.22)';
      ctx.shadowBlur = 14;

      if (radius > 0) {
        roundedRectPath(dx, dy, dstW, dstH, radius);
        ctx.clip();
      }
      ctx.drawImage(fitted, sx, sy, sw, sh, dx, dy, dstW, dstH);
      ctx.restore();
    }

    const solved = isSolvedByPosition(bd);

    // 完成后自动停表（仅真实棋盘完成）
    if (solved && timerRunning && bd === board) timerStop();

    info.textContent = solved ? '✅ 完成！' : '';
  }

  // ---------- 输入 ----------
  function posFromPointer(e) {
    const rect = cv.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const cellW = rect.width / N;
    const cellH = rect.height / N;
    const c = Math.floor(x / cellW);
    const r = Math.floor(y / cellH);
    if (r < 0 || r >= N || c < 0 || c >= N) return null;
    return idx(r, c);
  }

  function pointerXY(e) {
    const rect = cv.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function anchorFromPointer(dragObj, x, y) {
    const cellW = cssW / N;
    const cellH = cssH / N;
    const ax = x - dragObj.pointerToAnchorDelta.dx;
    const ay = y - dragObj.pointerToAnchorDelta.dy;
    const c = Math.round(ax / cellW);
    const r = Math.round(ay / cellH);
    return { r, c };
  }

  cv.addEventListener('pointerdown', (e) => {
    if (!fitted) return;
    const fromPos = posFromPointer(e);
    if (fromPos == null) return;
    const { x, y } = pointerXY(e);

    const wantChain = chainChk.checked && !e.shiftKey;
    if (!wantChain) {
      drag = { mode: 'single', fromPos, tileId: board[fromPos], pointerId: e.pointerId, px: x, py: y };
      cv.setPointerCapture(e.pointerId);
      drawBoard();
      return;
    }

    const comps = computeComponents(board);
    const comp = comps.compId[fromPos];
    if (comps.sizes[comp] <= 1) {
      drag = { mode: 'single', fromPos, tileId: board[fromPos], pointerId: e.pointerId, px: x, py: y };
      cv.setPointerCapture(e.pointerId);
      drawBoard();
      return;
    }

    const cells = getCellsForComponent(comp, comps.compId);
    const anchor = computeAnchor(cells);
    const offsets = computeOffsets(cells, anchor);

    const cellW = cssW / N;
    const cellH = cssH / N;
    const anchorPx = { x: anchor.c * cellW, y: anchor.r * cellH };
    const pointerToAnchorDelta = { dx: x - anchorPx.x, dy: y - anchorPx.y };

    drag = {
      mode: 'group',
      pointerId: e.pointerId,
      px: x,
      py: y,
      offsets,
      anchorStartRC: { r: anchor.r, c: anchor.c },
      pointerToAnchorDelta,
      previewBoard: board.slice()
    };

    cv.setPointerCapture(e.pointerId);
    drawBoard();
  });

  cv.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const { x, y } = pointerXY(e);
    drag.px = x;
    drag.py = y;

    if (drag.mode === 'group') {
      const targetAnchor = anchorFromPointer(drag, x, y);
      const preview = applyGroupTranslateStable(board, drag.offsets, drag.anchorStartRC, targetAnchor);
      drag.previewBoard = preview || board;
    }
    drawBoard();
  });

  cv.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;

    if (drag.mode === 'single') {
      const toPos = posFromPointer(e);
      if (toPos != null && toPos !== drag.fromPos) {
        [board[drag.fromPos], board[toPos]] = [board[toPos], board[drag.fromPos]];
      }
      drag = null;
      drawBoard();
      return;
    }

    if (drag.mode === 'group') {
      const targetAnchor = anchorFromPointer(drag, drag.px, drag.py);
      const applied = applyGroupTranslateStable(board, drag.offsets, drag.anchorStartRC, targetAnchor);
      if (applied) board = applied;
      drag = null;
      drawBoard();
    }
  });

  cv.addEventListener('pointercancel', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag = null;
    drawBoard();
  });

  // ---------- UI ----------
  gapSlider.addEventListener('input', () => {
    gap = Number(gapSlider.value);
    gapv.textContent = String(gap);
    drawBoard();
  });

  strokeSlider.addEventListener('input', () => {
    strokeW = Number(strokeSlider.value);
    strokev.textContent = String(strokeW);
    drawBoard();
  });

  radiusSlider.addEventListener('input', () => {
    radius = Number(radiusSlider.value);
    radiusv.textContent = String(radius);
    drawBoard();
  });

  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    if (!f) return;

    const url = URL.createObjectURL(f);
    const im = new Image();
    im.onload = () => {
      img = im;
      initBoard();
      shuffleBoard();
      ensureFittedCanvas();
      timerReset(); // 导入不自动开表
      drawBoard();
      URL.revokeObjectURL(url);
    };
    im.src = url;
  });

  sizeSel.addEventListener('change', () => {
    N = Number(sizeSel.value);
    initBoard();
    shuffleBoard();
    ensureFittedCanvas();
    timerReset(); // 切难度不自动开表
    drawBoard();
  });

  shuffleBtn.addEventListener('click', () => {
    shuffleBoard();
    timerStart(true); // 重置并开始
    drawBoard();
  });

  resetBtn.addEventListener('click', () => {
    resetBoard();
    timerStop(); // 复原并暂停
    drawBoard();
  });

  // 当右侧区域尺寸变化时（窗口改变、侧栏宽变化等），重算 canvas
  window.addEventListener('resize', () => {
    ensureFittedCanvas();
    drawBoard();
  });

  // init
  gapv.textContent = String(gap);
  strokev.textContent = String(strokeW);
  radiusv.textContent = String(radius);

  initBoard();
  ensureFittedCanvas();
  timerEl.textContent = formatTime(0);
  drawBoard();
})();
