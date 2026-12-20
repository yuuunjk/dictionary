/* ==========================================================================
   사전 — 한자 손글씨(필기) 패드 + 경량 획 매칭 인식기
   - 외부 API·스크립트 없이 브라우저 안에서만(오프라인에서도) 동작합니다.
   - 획 데이터: js/hanja-strokes.js (MakeMeAHanzi median 좌표를 6비트로 압축)
   - 입력한 획을 정규화한 뒤, 후보 한자들의 획(1,817자)과 최적 매칭 비용을 비교합니다.
     획 수 ±2, 획 순서 뒤바뀜, 좌우 방향 반전, 한 획을 두 획으로 나눈 경우까지 허용.
   ========================================================================== */
(function () {
  "use strict";

  /* ---------- 상수 ---------- */
  var ALPH = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
  var NP = 8;            /* 템플릿 한 획에 저장된 점 수 */
  var P = 10;            /* 비교할 때 한 획을 고르게 다시 나눈 점 수 */
  var W_CA = 0.36;       /* 양방향 겹침 거리(절대 좌표) */
  var W_EP = 0.75;       /* 양 끝점 거리(절대 좌표) */
  var W_EP_AL = 1.09;    /* 양 끝점 거리(획 중심 맞춤) */
  var W_LD = 0.06;       /* 길이 차이 */
  var W_CD = 0.19;       /* 획 중심 거리 */
  var U_IN = 0.52;       /* 짝을 못 찾은 입력 획 */
  var U_OUT = 0.62;      /* 그리지 않은 템플릿 획 */
  var ORDER_W = 0.010;   /* 획 순서 뒤바뀜 벌점(작게) */
  var COUNT_W = 0.020;   /* 획 수 차이 벌점 */
  var REV_PENALTY = 0.05;
  var MERGE_PENALTY = 0.20;
  var MERGE_CLOSE = 0.18;
  var MAX_K = 34;        /* 처리할 수 있는 최대 획 수(+여유) */

  /* ---------- 인코딩 문자표 ---------- */
  var CHARVAL = new Int16Array(128);
  (function () {
    for (var i = 0; i < 128; i++) CHARVAL[i] = -1;
    for (var k = 0; k < ALPH.length; k++) CHARVAL[ALPH.charCodeAt(k)] = k;
  })();

  /* ---------- 템플릿 ---------- */
  var TPL = null;
  var TPL_BY_CHAR = null;

  function ensureTemplates() {
    if (TPL) return;
    var raw = window.HANJA_STROKES || "";
    var parts = raw ? raw.split("|") : [];
    TPL = new Array(parts.length);
    TPL_BY_CHAR = Object.create(null);
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (!s) continue;
      var c = s.charAt(0);
      var data = s.slice(1);
      var m = data.length / (NP * 2);
      if (m !== Math.floor(m) || m < 1) continue;
      var bytes = new Uint8Array(data.length);
      for (var k = 0; k < data.length; k++) bytes[k] = CHARVAL[data.charCodeAt(k)];
      var t = { c: c, m: m, raw: bytes, feat: new Array(m) };
      TPL[i] = t;
      TPL_BY_CHAR[c] = t;
    }
  }

  /* ---------- 획 특징 ---- */
  var scratchFlat = new Float64Array(Math.max(NP, P * 2 * 2) * 2 + 8);

  /* flat[0..count*2) 를 호길이 균등 P점으로 다시 나눠 특징 객체 반환 */
  function resampleFeature(flat, count, out) {
    var pts = out && out.pts ? out.pts : new Float32Array(P * 2);
    var cum = resampleFeature._cum;
    if (!cum || cum.length < count + 1) cum = resampleFeature._cum = new Float64Array(count + 2);
    cum[0] = 0;
    var i, dx, dy;
    for (i = 1; i < count; i++) {
      dx = flat[2 * i] - flat[2 * (i - 1)];
      dy = flat[2 * i + 1] - flat[2 * (i - 1) + 1];
      cum[i] = cum[i - 1] + Math.sqrt(dx * dx + dy * dy);
    }
    var total = cum[count - 1];
    if (total < 1e-9) {
      for (i = 0; i < P; i++) {
        pts[2 * i] = flat[0];
        pts[2 * i + 1] = flat[1];
      }
    } else {
      var seg = 1;
      for (i = 0; i < P; i++) {
        var target = total * i / (P - 1);
        while (seg < count - 1 && cum[seg] < target) seg++;
        var a = seg - 1;
        var b = seg;
        var span = cum[b] - cum[a];
        var u = span < 1e-12 ? 0 : (target - cum[a]) / span;
        if (u < 0) u = 0; else if (u > 1) u = 1;
        pts[2 * i] = flat[2 * a] + (flat[2 * b] - flat[2 * a]) * u;
        pts[2 * i + 1] = flat[2 * a + 1] + (flat[2 * b + 1] - flat[2 * a + 1]) * u;
      }
    }
    var sx = 0, sy = 0;
    for (i = 0; i < P; i++) {
      sx += pts[2 * i];
      sy += pts[2 * i + 1];
    }
    var f = out || {};
    f.pts = pts;
    f.cx = sx / P;
    f.cy = sy / P;
    f.sx = pts[0];
    f.sy = pts[1];
    f.ex = pts[2 * (P - 1)];
    f.ey = pts[2 * (P - 1) + 1];
    f.len = total;
    return f;
  }

  function getTemplateStroke(t, j) {
    var f = t.feat[j];
    if (f) return f;
    var raw = t.raw;
    var base = j * NP * 2;
    var flat = new Float64Array(NP * 2);
    for (var k = 0; k < NP * 2; k++) flat[k] = raw[base + k] / 63;
    f = resampleFeature(flat, NP, null);
    t.feat[j] = f;
    return f;
  }

  /* ---------- 입력 좌표 정규화 ---------- */
  function strokeLengthPx(st) {
    var len = 0;
    for (var i = 1; i < st.length; i++) {
      var dx = st[i][0] - st[i - 1][0];
      var dy = st[i][1] - st[i - 1][1];
      len += Math.sqrt(dx * dx + dy * dy);
    }
    return len;
  }

  function normalizeInput(strokesPx) {
    var minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
    var i, j, st, p;
    for (i = 0; i < strokesPx.length; i++) {
      st = strokesPx[i];
      if (!st || st.length < 2) continue;
      if (strokeLengthPx(st) < 2) continue;
      for (j = 0; j < st.length; j++) {
        p = st[j];
        if (p[0] < minx) minx = p[0];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] < miny) miny = p[1];
        if (p[1] > maxy) maxy = p[1];
      }
    }
    if (!isFinite(minx)) return [];
    var w = maxx - minx, h = maxy - miny;
    var sc = Math.max(w, h);
    if (sc < 6) return [];
    var cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
    var out = [];
    for (i = 0; i < strokesPx.length; i++) {
      st = strokesPx[i];
      if (!st || st.length < 2) continue;
      if (strokeLengthPx(st) < 2) continue;
      var flat = scratchFlat;
      if (flat.length < st.length * 2) flat = new Float64Array(st.length * 2);
      for (j = 0; j < st.length; j++) {
        flat[2 * j] = 0.5 + (st[j][0] - cx) / sc;
        flat[2 * j + 1] = 0.5 + (st[j][1] - cy) / sc;
      }
      var f = resampleFeature(flat, st.length, null);
      out.push(f);
    }
    return out;
  }

  /* ---------- 획 비용 ---------- */
  var colAbs = new Float64Array(P);

  function pairCost(A, B) {
    var ap = A.pts, bp = B.pts;
    var i, j;
    for (j = 0; j < P; j++) colAbs[j] = 1e9;
    var sumRow = 0;
    for (i = 0; i < P; i++) {
      var ax = ap[2 * i], ay = ap[2 * i + 1];
      var mRow = 1e9;
      for (j = 0; j < P; j++) {
        var dx = ax - bp[2 * j];
        var dy = ay - bp[2 * j + 1];
        var d2 = dx * dx + dy * dy;
        if (d2 < mRow) mRow = d2;
        if (d2 < colAbs[j]) colAbs[j] = d2;
      }
      sumRow += Math.sqrt(mRow);
    }
    var sumCol = 0;
    for (j = 0; j < P; j++) sumCol += Math.sqrt(colAbs[j]);
    var ca = (sumRow + sumCol) / (2 * P);

    /* 양 끝점 (원래 방향 / 반대 방향 허용, 절대 좌표) */
    var f = 0.5 * (Math.sqrt((A.sx - B.sx) * (A.sx - B.sx) + (A.sy - B.sy) * (A.sy - B.sy)) +
                   Math.sqrt((A.ex - B.ex) * (A.ex - B.ex) + (A.ey - B.ey) * (A.ey - B.ey)));
    var r = 0.5 * (Math.sqrt((A.sx - B.ex) * (A.sx - B.ex) + (A.sy - B.ey) * (A.sy - B.ey)) +
                   Math.sqrt((A.ex - B.sx) * (A.ex - B.sx) + (A.ey - B.sy) * (A.ey - B.sy)));
    var ep = r + REV_PENALTY < f ? r + REV_PENALTY : f;

    /* 양 끝점 (획 중심을 맞춘 상대 모양) */
    var asx = A.sx - A.cx, asy = A.sy - A.cy, aex = A.ex - A.cx, aey = A.ey - A.cy;
    var bsx = B.sx - B.cx, bsy = B.sy - B.cy, bex = B.ex - B.cx, bey = B.ey - B.cy;
    var f2 = 0.5 * (Math.sqrt((asx - bsx) * (asx - bsx) + (asy - bsy) * (asy - bsy)) +
                    Math.sqrt((aex - bex) * (aex - bex) + (aey - bey) * (aey - bey)));
    var r2 = 0.5 * (Math.sqrt((asx - bex) * (asx - bex) + (asy - bey) * (asy - bey)) +
                    Math.sqrt((aex - bsx) * (aex - bsx) + (aey - bsy) * (aey - bsy)));
    var epAl = r2 + REV_PENALTY < f2 ? r2 + REV_PENALTY : f2;

    var maxLen = A.len > B.len ? A.len : B.len;
    if (maxLen < 0.08) maxLen = 0.08;
    var ld = Math.abs(A.len - B.len) / maxLen;
    var dcx = A.cx - B.cx, dcy = A.cy - B.cy;
    var cd = Math.sqrt(dcx * dcx + dcy * dcy);

    return W_CA * ca + W_EP * ep + W_EP_AL * epAl + W_LD * ld + W_CD * cd;
  }

  /* ---------- 헝가리안 (최소 비용 짝짓기) ---------- */
  var COST = new Float64Array(MAX_K * MAX_K);
  var hU = new Float64Array(MAX_K + 1);
  var hV = new Float64Array(MAX_K + 1);
  var hP = new Int32Array(MAX_K + 1);
  var hWay = new Int32Array(MAX_K + 1);
  var hMin = new Float64Array(MAX_K + 1);
  var hUsed = new Uint8Array(MAX_K + 1);
  var assign = new Int32Array(MAX_K);

  function hungarian(k) {
    var i, j, INF = 1e15;
    for (i = 0; i <= k; i++) { hU[i] = 0; hV[i] = 0; hP[i] = 0; hWay[i] = 0; }
    for (i = 1; i <= k; i++) {
      hP[0] = i;
      var j0 = 0;
      for (j = 0; j <= k; j++) { hMin[j] = INF; hUsed[j] = 0; }
      do {
        hUsed[j0] = 1;
        var i0 = hP[j0];
        var delta = INF, j1 = 0;
        var rowOff = (i0 - 1) * k;
        for (j = 1; j <= k; j++) {
          if (!hUsed[j]) {
            var cur = COST[rowOff + (j - 1)] - hU[i0] - hV[j];
            if (cur < hMin[j]) { hMin[j] = cur; hWay[j] = j0; }
            if (hMin[j] < delta) { delta = hMin[j]; j1 = j; }
          }
        }
        for (j = 0; j <= k; j++) {
          if (hUsed[j]) { hU[hP[j]] += delta; hV[j] -= delta; }
          else hMin[j] -= delta;
        }
        j0 = j1;
      } while (hP[j0] !== 0);
      do {
        j1 = hWay[j0];
        hP[j0] = hP[j1];
        j0 = j1;
      } while (j0);
    }
    var total = 0;
    for (j = 1; j <= k; j++) {
      var row = hP[j] - 1;
      var col = j - 1;
      assign[row] = col;
      total += COST[row * k + col];
    }
    return total;
  }

  /* ---------- 두 입력 획을 이어 붙여 한 템플릿 획과 비교 ---------- */
  var mergeFlat = new Float64Array(P * 4 + 4);
  var mergeFeat = { pts: new Float32Array(P * 2) };

  function endpointClose(a, b) {
    var d1x = a.sx - b.sx, d1y = a.sy - b.sy;
    var d2x = a.sx - b.ex, d2y = a.sy - b.ey;
    var d3x = a.ex - b.sx, d3y = a.ey - b.sy;
    var d4x = a.ex - b.ex, d4y = a.ey - b.ey;
    var d = d1x * d1x + d1y * d1y;
    var t = d2x * d2x + d2y * d2y; if (t < d) d = t;
    t = d3x * d3x + d3y * d3y; if (t < d) d = t;
    t = d4x * d4x + d4y * d4y; if (t < d) d = t;
    return Math.sqrt(d);
  }

  function mergedCost(A, B, T) {
    if (endpointClose(A, B) > MERGE_CLOSE) return 1e9;
    var best = 1e9;
    var ap = A.pts, bp = B.pts;
    var oa, ob, order, k, i, idx;
    for (oa = 0; oa < 2; oa++) {
      for (ob = 0; ob < 2; ob++) {
        for (order = 0; order < 2; order++) {
          idx = 0;
          if (order === 0) {
            for (k = 0; k < P; k++) {
              i = oa ? (P - 1 - k) : k;
              mergeFlat[idx++] = ap[2 * i]; mergeFlat[idx++] = ap[2 * i + 1];
            }
            for (k = 0; k < P; k++) {
              i = ob ? (P - 1 - k) : k;
              mergeFlat[idx++] = bp[2 * i]; mergeFlat[idx++] = bp[2 * i + 1];
            }
          } else {
            for (k = 0; k < P; k++) {
              i = ob ? (P - 1 - k) : k;
              mergeFlat[idx++] = bp[2 * i]; mergeFlat[idx++] = bp[2 * i + 1];
            }
            for (k = 0; k < P; k++) {
              i = oa ? (P - 1 - k) : k;
              mergeFlat[idx++] = ap[2 * i]; mergeFlat[idx++] = ap[2 * i + 1];
            }
          }
          var cf = resampleFeature(mergeFlat, P * 2, mergeFeat);
          var c = pairCost(cf, T);
          if (c < best) best = c;
        }
      }
    }
    return best;
  }

  /* ---------- 한 후보 글자 점수 ---------- */
  var consumed = new Uint8Array(MAX_K);
  var orderKeys = new Int32Array(MAX_K);
  var orderCols = new Int32Array(MAX_K);

  function scoreTemplate(inp, n, t) {
    var m = t.m;
    var k = n > m ? n : m;
    var i, j;
    for (i = 0; i < n; i++) {
      for (j = 0; j < m; j++) COST[i * k + j] = pairCost(inp[i], getTemplateStroke(t, j));
      for (j = m; j < k; j++) COST[i * k + j] = U_IN;
    }
    for (i = n; i < k; i++) {
      for (j = 0; j < k; j++) COST[i * k + j] = U_OUT;
    }
    var total = hungarian(k);

    var mergedCount = 0;
    if (n > m) {
      for (i = 0; i < n; i++) consumed[i] = 0;
      var unmatched = [];
      for (i = 0; i < n; i++) if (assign[i] >= m) unmatched.push(i);
      for (var qi = 0; qi < unmatched.length; qi++) {
        var q = unmatched[qi];
        if (consumed[q]) continue;
        var bestSave = 0, bestP = -1, bestJ = -1, bestMc = 0;
        for (i = 0; i < n; i++) {
          if (i === q || consumed[i]) continue;
          var jj = assign[i];
          if (jj >= m) continue;
          if (endpointClose(inp[q], inp[i]) > MERGE_CLOSE) continue;
          var mc = mergedCost(inp[q], inp[i], getTemplateStroke(t, jj));
          if (mc >= 1e8) continue;
          var save = COST[i * k + jj] + U_IN - mc - MERGE_PENALTY;
          if (save > bestSave) { bestSave = save; bestP = i; bestJ = jj; bestMc = mc; }
        }
        if (bestSave > 0) {
          total -= bestSave;
          consumed[q] = 1;
          consumed[bestP] = 1;
          orderKeys[mergedCount] = q < bestP ? q : bestP;
          orderCols[mergedCount] = bestJ;
          mergedCount++;
        }
      }
    }

    /* 획 순서 뒤바뀜 벌점 (작게) */
    var pc = 0;
    for (i = 0; i < n; i++) {
      if (assign[i] < m && !consumed[i]) {
        orderKeys[pc] = i;
        orderCols[pc] = assign[i];
        pc++;
      }
    }
    /* orderKeys 는 i 오름차순으로 이미 정렬돼 있고, 병합 항목은 뒤에 붙으므로 삽입 정렬 */
    for (i = 1; i < pc; i++) {
      var kk = orderKeys[i], cc = orderCols[i], h = i - 1;
      while (h >= 0 && orderKeys[h] > kk) {
        orderKeys[h + 1] = orderKeys[h];
        orderCols[h + 1] = orderCols[h];
        h--;
      }
      orderKeys[h + 1] = kk;
      orderCols[h + 1] = cc;
    }
    var inv = 0, lim = pc * 2;
    for (i = 0; i < pc; i++) {
      for (j = i + 1; j < pc; j++) {
        if (orderCols[i] > orderCols[j]) inv++;
      }
    }
    if (inv > lim) inv = lim;

    total += ORDER_W * inv + COUNT_W * Math.abs(n - m);
    return total / n;
  }

  function recognizePixels(strokesPx) {
    ensureTemplates();
    if (!TPL || !TPL.length) return [];
    var inp = normalizeInput(strokesPx);
    var n = inp.length;
    if (!n || n > MAX_K - 4) return [];
    var results = [];
    for (var ti = 0; ti < TPL.length; ti++) {
      var t = TPL[ti];
      if (!t) continue;
      if (Math.abs(n - t.m) > 2) continue;
      results.push({ c: t.c, s: scoreTemplate(inp, n, t) });
    }
    results.sort(function (a, b) { return a.s - b.s; });
    return results.slice(0, 8);
  }

  /* ======================================================================
     손글씨 패드 UI
     ====================================================================== */
  var hanjaInfo = Object.create(null);
  (function () {
    var list = window.HANJA || [];
    for (var i = 0; i < list.length; i++) hanjaInfo[list[i].c] = list[i];
  })();

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  var ui = null;

  function initPad(opts) {
    opts = opts || {};
    var panel = document.getElementById("hanjaPad");
    var btn = document.getElementById("hanjaPadBtn");
    var canvas = document.getElementById("hwCanvas");
    var cands = document.getElementById("hwCands");
    if (!panel || !btn || !canvas || !cands) return;

    ui = {
      panel: panel, btn: btn, canvas: canvas, cands: cands,
      ctx: canvas.getContext("2d"),
      stage: document.getElementById("hwStage"),
      undo: document.getElementById("hwUndo"),
      clearAll: document.getElementById("hwClearAll"),
      closeBtns: [document.getElementById("hwClose"), document.getElementById("hwCloseX")],
      onPick: opts.onPick || null,
      strokes: [], cur: [], drawing: false, activeId: null,
      timer: null, dpr: 1
    };

    btn.addEventListener("click", function (e) {
      e.preventDefault();
      if (ui.panel.hidden) openPad(); else closePad();
    });

    for (var ci = 0; ci < ui.closeBtns.length; ci++) {
      if (ui.closeBtns[ci]) ui.closeBtns[ci].addEventListener("click", function (e) {
        e.preventDefault();
        closePad();
      });
    }

    ui.undo.addEventListener("click", function (e) {
      e.preventDefault();
      if (ui.drawing) return;
      if (ui.strokes.length) ui.strokes.pop();
      redraw();
      scheduleRecognize();
    });

    ui.clearAll.addEventListener("click", function (e) {
      e.preventDefault();
      resetStrokes();
    });

    canvas.addEventListener("pointerdown", onPointerDown, { passive: false });
    canvas.addEventListener("pointermove", onPointerMove, { passive: false });
    canvas.addEventListener("pointerup", onPointerUp, { passive: false });
    canvas.addEventListener("pointercancel", onPointerUp, { passive: false });
    canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    cands.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-hw-char]") : null;
      if (!b) return;
      var ch = b.getAttribute("data-hw-char");
      if (!ch) return;
      closePad();
      if (ui && ui.onPick) ui.onPick(ch);
    });

    document.addEventListener("pointerdown", function (e) {
      if (!ui || ui.panel.hidden) return;
      if (ui.panel.contains(e.target) || ui.btn.contains(e.target)) return;
      closePad();
    }, true);

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && ui && !ui.panel.hidden) closePad();
    });

    window.addEventListener("resize", function () {
      if (ui && !ui.panel.hidden) sizeCanvas();
    });

    btn.setAttribute("aria-expanded", "false");
  }

  function openPad() {
    if (!ui) return;
    ui.panel.hidden = false;
    ui.btn.classList.add("is-active");
    ui.btn.setAttribute("aria-expanded", "true");
    resetStrokes();
    sizeCanvas();
    setTimeout(sizeCanvas, 30);
    setTimeout(sizeCanvas, 120);
  }

  function closePad() {
    if (!ui) return;
    clearTimeout(ui.timer);
    ui.drawing = false;
    ui.activeId = null;
    ui.cur = [];
    ui.strokes = [];
    ui.panel.hidden = true;
    ui.btn.classList.remove("is-active");
    ui.btn.setAttribute("aria-expanded", "false");
  }

  function resetStrokes() {
    if (!ui) return;
    clearTimeout(ui.timer);
    ui.strokes = [];
    ui.cur = [];
    ui.drawing = false;
    ui.activeId = null;
    redraw();
    showEmpty();
  }

  function showEmpty() {
    if (!ui) return;
    ui.cands.innerHTML = '<span class="hw-empty">여기에 한자를 손가락이나 펜으로 그려 보세요</span>';
  }

  function sizeCanvas() {
    if (!ui) return;
    var rect = ui.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var dpr = window.devicePixelRatio || 1;
    var w = Math.round(rect.width * dpr);
    var h = Math.round(rect.height * dpr);
    if (ui.canvas.width !== w || ui.canvas.height !== h) {
      ui.canvas.width = w;
      ui.canvas.height = h;
    }
    ui.dpr = dpr;
    redraw();
  }

  function drawStroke(ctx, st, width, color) {
    if (!st.length) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (st.length === 1) {
      ctx.arc(st[0][0], st[0][1], width / 2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      return;
    }
    ctx.moveTo(st[0][0], st[0][1]);
    if (st.length === 2) {
      ctx.lineTo(st[1][0], st[1][1]);
    } else {
      for (var i = 1; i < st.length - 1; i++) {
        var mx = (st[i][0] + st[i + 1][0]) / 2;
        var my = (st[i][1] + st[i + 1][1]) / 2;
        ctx.quadraticCurveTo(st[i][0], st[i][1], mx, my);
      }
      ctx.lineTo(st[st.length - 1][0], st[st.length - 1][1]);
    }
    ctx.stroke();
  }

  function redraw() {
    if (!ui) return;
    var ctx = ui.ctx;
    var rect = ui.canvas.getBoundingClientRect();
    var dpr = ui.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    var width = Math.max(4, Math.min(7, rect.width * 0.016));
    for (var i = 0; i < ui.strokes.length; i++) drawStroke(ctx, ui.strokes[i], width, "#3A3122");
    if (ui.cur.length) drawStroke(ctx, ui.cur, width, "#A8612E");
  }

  function evPoint(e) {
    var r = ui.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  function onPointerDown(e) {
    if (!ui || ui.drawing) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    ui.drawing = true;
    ui.activeId = e.pointerId;
    try { ui.canvas.setPointerCapture(e.pointerId); } catch (err) {}
    ui.cur = [evPoint(e)];
    redraw();
  }

  function onPointerMove(e) {
    if (!ui || !ui.drawing || e.pointerId !== ui.activeId) return;
    e.preventDefault();
    var p = evPoint(e);
    var last = ui.cur[ui.cur.length - 1];
    var dx = p[0] - last[0], dy = p[1] - last[1];
    if (dx * dx + dy * dy < 1.5) return;
    ui.cur.push(p);
    redraw();
  }

  function onPointerUp(e) {
    if (!ui || !ui.drawing || (e && e.pointerId !== ui.activeId)) return;
    if (e) e.preventDefault();
    ui.drawing = false;
    var pid = ui.activeId;
    ui.activeId = null;
    if (pid !== null) { try { ui.canvas.releasePointerCapture(pid); } catch (err) {} }
    if (ui.cur.length >= 2 && strokeLengthPx(ui.cur) >= 2) {
      ui.strokes.push(ui.cur);
    }
    ui.cur = [];
    redraw();
    scheduleRecognize();
  }

  function scheduleRecognize() {
    if (!ui) return;
    clearTimeout(ui.timer);
    if (!ui.strokes.length) { showEmpty(); return; }
    ui.timer = setTimeout(function () {
      var res = recognizePixels(ui.strokes);
      renderCandidates(res);
    }, 20);
  }

  function renderCandidates(res) {
    if (!ui) return;
    if (!res || !res.length) {
      ui.cands.innerHTML = '<span class="hw-empty">한자를 조금 더 크게 그려 보세요</span>';
      return;
    }
    var html = "";
    for (var i = 0; i < res.length; i++) {
      var ch = res[i].c;
      var info = hanjaInfo[ch] || {};
      html += '<button class="hw-cand' + (i === 0 ? ' is-top' : '') + '" type="button" data-hw-char="' + esc(ch) + '" aria-label="' + esc(ch + " " + (info.h || "") + " " + (info.e || "")) + '">' +
        '<b class="hanja">' + esc(ch) + '</b>' +
        '<span class="hw-cand-hun"><span>' + esc(info.h || "") + '</span> <em>' + esc(info.e || "") + '</em></span>' +
        '</button>';
    }
    ui.cands.innerHTML = html;
  }

  window.HanjaRecognizer = {
    recognizePixels: recognizePixels,
    ensureTemplates: ensureTemplates
  };
  window.HanjaPad = {
    init: initPad,
    open: openPad,
    close: closePad
  };
})();
