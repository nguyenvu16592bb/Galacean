/**
 * mapgame/pathfind-pro.js — A* pathfinding "pro" cho Ông Chủ Chợ Lớn.
 *
 * Dùng được cả browser lẫn Node (UMD nhẹ):
 *   browser:  <script src="pathfind-pro.js"></script>  -> window.PathPro
 *   Node:     const PathPro = require("./mapgame/pathfind-pro.js");
 *
 * API chính:
 *   const nav = PathPro.createNav({
 *     minX, minZ, maxX, maxZ,          // biên thế giới (mét)
 *     cell: 2,                          // mét/ô lưới (mặc định 2)
 *     radius: 0.4,                      // bán kính nhân vật (mặc định 0.4)
 *     isBlocked(x, z, r) -> bool,       // vật cản tĩnh (nhà, tường, sông...)
 *     costAt(x, z) -> hệ số >= 0.2,     // đường chính rẻ (<1), ngõ/vỉa hè/cầu/
 *                                       // đông người/thời tiết/khu nguy hiểm đắt (>1)
 *     portals: [{ x, z, toX, toZ, cost, oneWay, locked }],  // cổng/cầu thang/
 *                                       // cửa dịch chuyển; locked: bool|function
 *     coarseCell: 8,                    // (tuỳ chọn) tìm thô trước, tinh chỉnh sau
 *     cacheSize: 128,                   // số đường cache tối đa (LRU), 0 = tắt
 *     minCost: 0.2,                     // (tuỳ chọn) sàn chi phí bảo đảm, cho
 *                                       // heuristic chắc chắn không overestimate
 *   });
 *
 *   nav.findPath(from, to, opts?)       // đồng bộ
 *   nav.findPathAsync(from, to, opts?)  // Promise, chia lát <= ~6ms/khung hình
 *     opts: { maxNodes, dynamic: [{x,z,r}], smooth: true, allowPartial: false,
 *             snapRadius, coarseCell, token: {cancelled:false} (async),
 *             sliceNodes, sliceMs (async) }
 *     -> { ok, points: [{x,z}...], length (m), cost, visited, ms,
 *          reason: 'ok'|'no-path'|'partial'|'start-blocked'|'goal-blocked'|
 *                  'node-limit'|'cancelled',
 *          snappedStart, snappedGoal, cached }
 *     points[0] = from, points cuối = to (trừ khi phải snap khỏi ô bị chặn:
 *     khi đó điểm đầu/cuối là tâm ô trống gần nhất và cờ snapped* = true).
 *     Không có đường -> ok:false, points:[], KHÔNG bịa đường xuyên tường.
 *     allowPartial:true -> trả đường tới ô gần đích nhất tới được,
 *     ok:false, reason:'partial'.
 *
 *   nav.nearestTarget(from, targets, opts?) -> { target, path } | null
 *     Đích có đường THẬT ngắn nhất (theo length; opts.byCost:true theo cost),
 *     không phải khoảng cách chim bay.
 *   nav.setDynamicObstacles([{x,z,r}...])  // xe/NPC/sạp đang chắn đường
 *   nav.invalidate(rect?)                  // xoá cache; rect {minX,minZ,maxX,maxZ}
 *                                          // chỉ xoá cache ô trong vùng, không
 *                                          // rect = xoá hết (khi costAt/isBlocked đổi)
 *   nav.cacheStats() -> { size, hits, misses }
 *   nav.lineOfSight(a, b, dynamic?) -> bool
 *   nav.steer(pos, desiredVel, neighbors, opts?) -> { vx, vz }
 *     Tránh va chạm lẫn nhau kiểu RVO/steering nhẹ; đông người vẫn lách đi,
 *     không đứng yên. neighbors: [{x,z,vx,vz,r}].
 *   nav.etaSeconds(length, speed) -> giây
 *
 * Thuật toán:
 *   - A* 8 hướng trên lưới, cấm cắt góc chéo qua vật cản (đi chéo chỉ khi cả
 *     hai ô kề trực giao đều trống), binary heap, heuristic octile nhân với
 *     minCost (mẫu costAt trên lưới, tối đa ~20k mẫu; map 160x120 ô thì mẫu
 *     toàn bộ nên minCost chính xác -> heuristic admissible, đường tối ưu).
 *     Map lớn hơn mức mẫu: truyền opts.minCost để bảo đảm admissible tuyệt đối.
 *   - Portal là cạnh đặc biệt trong đồ thị, tôn trọng oneWay + locked (hàm
 *     locked được gọi lại mỗi lần tìm). Heuristic có tính tới lối tắt portal
 *     một chặng để không overestimate khi có cổng.
 *   - Start/goal bị chặn -> snap sang ô trống gần nhất trong snapRadius
 *     (mặc định max(6m, 3*cell)); không snap được -> reason *-blocked.
 *   - Smoothing = string-pulling theo line-of-sight, NHƯNG chỉ chấp nhận đoạn
 *     tắt nếu chi phí tích phân costAt dọc đoạn không đắt hơn đoạn đường gốc
 *     (bảo vệ lựa chọn "đường chính rẻ hơn ngõ ngắn" khỏi bị smoothing phá).
 *     Không bao giờ smoothing xuyên qua bước nhảy portal.
 *   - Đa độ phân giải: opts.coarseCell > cell -> tìm đường thô trên lưới
 *     coarseCell, rồi tìm tinh từng chặng giữa các điểm thô và smoothing lại.
 *     Đường thô thất bại / chặng tinh thất bại / có portal / có vật cản động
 *     -> tự fallback về A* tinh toàn map (đúng đắn trước, nhanh sau).
 *     Đường hierarchical hợp lệ nhưng có thể không tối ưu tuyệt đối.
 *     findPathAsync không dùng hierarchical (chia lát A* tinh trực tiếp).
 *   - Cache đường theo (ô start, ô goal, phiên bản vật cản động, trạng thái
 *     khoá portal, smooth) với LRU; setDynamicObstacles/invalidate tăng phiên
 *     bản + xoá cache nên đường cũ xuyên vật cản mới không bao giờ được dùng lại.
 *   - Hiệu năng mục tiêu: lưới street-world 320x240m, cell 2m (160x120 ô),
 *     tìm xuyên map < 50ms trên Node (đo thật trong tests/pathfind-pro.test.mjs).
 */
(function (global) {
  "use strict";

  var SQRT2 = Math.SQRT2;
  var nowMs = (typeof performance !== "undefined" && performance.now)
    ? function () { return performance.now(); }
    : function () { return Date.now(); };
  var scheduleSlice = (typeof requestAnimationFrame !== "undefined")
    ? function (fn) { requestAnimationFrame(fn); }
    : function (fn) { setTimeout(fn, 0); };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function dist2(ax, az, bx, bz) { var dx = bx - ax, dz = bz - az; return dx * dx + dz * dz; }

  function etaSeconds(length, speed) {
    if (!(speed > 0)) return Infinity;
    return Math.max(0, length || 0) / speed;
  }

  // ---------------------------------------------------------------- heap
  // Binary heap theo f-score; f lưu mảng song song (không cấp phát mảng cỡ lưới).
  function makeHeap() {
    var items = [], fs = [], hs = [];
    return {
      size: function () { return items.length; },
      reset: function () { items.length = 0; fs.length = 0; hs.length = 0; },
      push: function (idx, f, h) {
        items.push(idx); fs.push(f); hs.push(h || 0);
        var i = items.length - 1;
        while (i > 0) {
          var par = (i - 1) >> 1;
          // f nhỏ hơn thắng; f bằng nhau thì h nhỏ hơn (đi sâu hơn) thắng:
          // tie-break này giữ nguyên tính tối ưu mà giảm mạnh số ô mở trên lưới.
          if (fs[par] < fs[i] || (fs[par] === fs[i] && hs[par] <= hs[i])) break;
          var t = items[par]; items[par] = items[i]; items[i] = t;
          var tf = fs[par]; fs[par] = fs[i]; fs[i] = tf;
          var th = hs[par]; hs[par] = hs[i]; hs[i] = th;
          i = par;
        }
      },
      pop: function () {
        var top = items[0];
        var last = items.pop(), lastF = fs.pop(), lastH = hs.pop();
        if (items.length) {
          items[0] = last; fs[0] = lastF; hs[0] = lastH;
          var i = 0;
          for (;;) {
            var l = i * 2 + 1, r = l + 1, m = i;
            if (l < items.length && (fs[l] < fs[m] || (fs[l] === fs[m] && hs[l] < hs[m]))) m = l;
            if (r < items.length && (fs[r] < fs[m] || (fs[r] === fs[m] && hs[r] < hs[m]))) m = r;
            if (m === i) break;
            var t = items[m]; items[m] = items[i]; items[i] = t;
            var tf = fs[m]; fs[m] = fs[i]; fs[i] = tf;
            var th2 = hs[m]; hs[m] = hs[i]; hs[i] = th2;
            i = m;
          }
        }
        return top;
      },
    };
  }

  // 8 hướng: [di, dj, độ dài tương đối]. Chéo 4..7 kề trực giao tương ứng
  // (4:0,2) (5:0,3) (6:1,2) (7:1,3) — dùng cho cấm cắt góc.
  var DIR_I = [1, -1, 0, 0, 1, 1, -1, -1];
  var DIR_J = [0, 0, 1, -1, 1, -1, 1, -1];
  var DIR_LEN = [1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2];
  var DIAG_ORTH = [[0, 2], [0, 3], [1, 2], [1, 3]];
  var NB_IDX = new Int32Array(8);
  var NB_BLOCKED = new Uint8Array(8);

  // ---------------------------------------------------------------- nav
  function createNav(opts) {
    opts = opts || {};
    var minX = +opts.minX || 0, minZ = +opts.minZ || 0;
    var maxX = (opts.maxX != null ? +opts.maxX : minX + 100);
    var maxZ = (opts.maxZ != null ? +opts.maxZ : minZ + 100);
    var cell = Math.max(0.1, +opts.cell || 2);
    var radius = (opts.radius != null ? Math.max(0, +opts.radius) : 0.4);
    var isBlockedFn = typeof opts.isBlocked === "function" ? opts.isBlocked : null;
    var costAtFn = typeof opts.costAt === "function" ? opts.costAt : null;
    var portals = Array.isArray(opts.portals) ? opts.portals.slice() : [];
    var cacheLimit = (opts.cacheSize != null ? Math.max(0, opts.cacheSize | 0) : 128);
    var navCoarseCell = +opts.coarseCell || 0;

    var cols = Math.max(1, Math.ceil((maxX - minX) / cell));
    var rows = Math.max(1, Math.ceil((maxZ - minZ) / cell));
    var N = cols * rows;

    // Cache tĩnh theo ô: -1 chưa biết / 0 trống / 1 chặn; cost NaN = chưa biết.
    // invalidate() xoá khi thế giới tĩnh hoặc costAt thay đổi (thời tiết...).
    var blockedCache = new Int8Array(N).fill(-1);
    var costCache = new Float32Array(N).fill(NaN);

    var dynamicObstacles = [];   // vật cản động cấp nav (setDynamicObstacles)
    var dynVersion = 0;          // tăng mỗi lần vật cản động / invalidate đổi

    var pathCache = new Map();   // LRU: Map giữ thứ tự chèn
    var cacheHits = 0, cacheMisses = 0;

    var coarseNav = null, coarseNavCell = 0;

    // Buffer pool cho A*: tái dùng mảng cỡ lưới giữa các lần tìm (stamp
    // technique) để giảm GC. Một phiên async giữ pool tới khi xong/bị huỷ;
    // phiên tìm đồng thời khác tự cấp phát riêng, không giẫm nhau.
    var pool = null, poolBusy = false, poolSeq = 0;
    function acquireBuffers() {
      if (!pool) {
        pool = {
          gScore: new Float32Array(N), cameFrom: new Int32Array(N),
          gStamp: new Int32Array(N), closedStamp: new Int32Array(N),
          heap: makeHeap(), camePortal: new Map(),
        };
      }
      if (!poolBusy) {
        poolBusy = true;
        pool.heap.reset();
        pool.camePortal.clear();
        return { pooled: true, id: ++poolSeq, gScore: pool.gScore,
                 cameFrom: pool.cameFrom, gStamp: pool.gStamp,
                 closedStamp: pool.closedStamp, heap: pool.heap,
                 camePortal: pool.camePortal };
      }
      return { pooled: false, id: 1, gScore: new Float32Array(N),
               cameFrom: new Int32Array(N), gStamp: new Int32Array(N),
               closedStamp: new Int32Array(N), heap: makeHeap(),
               camePortal: new Map() };
    }

    function cellCenterX(i) { return minX + (i + 0.5) * cell; }
    function cellCenterZ(j) { return minZ + (j + 0.5) * cell; }
    function worldToI(x) { return clamp(Math.floor((x - minX) / cell), 0, cols - 1); }
    function worldToJ(z) { return clamp(Math.floor((z - minZ) / cell), 0, rows - 1); }
    function idxOf(i, j) { return j * cols + i; }

    function staticBlocked(idx) {
      var v = blockedCache[idx];
      if (v >= 0) return v === 1;
      var i = idx % cols, j = (idx / cols) | 0;
      var b = isBlockedFn ? !!isBlockedFn(cellCenterX(i), cellCenterZ(j), radius) : false;
      blockedCache[idx] = b ? 1 : 0;
      return b;
    }
    function cellCost(idx) {
      if (!costAtFn) return 1;
      var v = costCache[idx];
      if (v === v) return v; // không phải NaN
      var i = idx % cols, j = (idx / cols) | 0;
      v = +costAtFn(cellCenterX(i), cellCenterZ(j));
      if (!(v >= 0.2)) v = 0.2; // sàn theo đặc tả, kể cả khi costAt trả sai
      costCache[idx] = v;
      return v;
    }
    function pointCost(x, z) {
      if (!costAtFn) return 1;
      var v = +costAtFn(x, z);
      return v >= 0.2 ? v : 0.2;
    }
    function pointBlocked(x, z, dynList) {
      if (x < minX || x > maxX || z < minZ || z > maxZ) return true;
      if (isBlockedFn && isBlockedFn(x, z, radius)) return true;
      if (dynList) {
        for (var k = 0; k < dynList.length; k++) {
          var o = dynList[k], rr = (o.r != null ? +o.r : (+o.radius || 0)) + radius;
          if (dist2(x, z, o.x, o.z) < rr * rr) return true;
        }
      }
      return false;
    }

    // minCost cho heuristic: mẫu costAt trên lưới (toàn bộ nếu <= ~20k ô).
    var minCostFactor = 1;
    function sampleMinCost() {
      if (!costAtFn) { minCostFactor = 1; return; }
      var stride = 1;
      while ((cols / stride) * (rows / stride) > 20000) stride++;
      var m = Infinity;
      for (var j = 0; j < rows; j += stride) {
        for (var i = 0; i < cols; i += stride) {
          var v = +costAtFn(cellCenterX(i), cellCenterZ(j));
          if (v >= 0.2 && v < m) m = v;
        }
      }
      if (!isFinite(m)) m = 0.2;
      if (opts.minCost != null) m = Math.min(m, Math.max(0.2, +opts.minCost || 0.2));
      minCostFactor = Math.max(0.2, m);
    }
    sampleMinCost();

    function octileMeters(ax, az, bx, bz) {
      var dx = Math.abs(bx - ax), dz = Math.abs(bz - az);
      var mn = Math.min(dx, dz), mx = Math.max(dx, dz);
      return (mx - mn) + mn * SQRT2;
    }

    // ------------------------------------------------------------ LOS
    // Kiểm tra đoạn thẳng không xuyên vật cản (tĩnh + động). Lấy mẫu bước
    // <= min(cell/2, max(0.2, radius)) để tường mỏng / góc chéo không lọt.
    function losClear(ax, az, bx, bz, dynList) {
      var dx = bx - ax, dz = bz - az;
      var len = Math.hypot(dx, dz);
      if (len < 1e-9) return !pointBlocked(ax, az, dynList);
      var step = Math.min(cell * 0.5, Math.max(0.2, radius || 0.4));
      var n = Math.max(1, Math.ceil(len / step));
      for (var k = 0; k <= n; k++) {
        var t = k / n;
        if (pointBlocked(ax + dx * t, az + dz * t, dynList)) return false;
      }
      return true;
    }
    // Chi phí tích phân costAt dọc đoạn (lấy mẫu bước ~cell).
    function segmentCost(ax, az, bx, bz) {
      var len = Math.hypot(bx - ax, bz - az);
      if (!costAtFn) return len;
      var n = Math.max(1, Math.ceil(len / cell));
      var sum = 0;
      for (var k = 0; k < n; k++) {
        var t = (k + 0.5) / n;
        sum += pointCost(ax + (bx - ax) * t, az + (bz - az) * t);
      }
      return len * (sum / n);
    }

    // ------------------------------------------------------------ snap
    // Ô trống gần điểm nhất trong snapRadius; null nếu không có.
    function snapToFree(x, z, snapRadius, dynBlockedSet) {
      var ci = worldToI(x), cj = worldToJ(z);
      var cIdx = idxOf(ci, cj);
      var exactBlocked = pointBlocked(x, z, null) ||
        (dynBlockedSet && dynBlockedSet[cIdx]);
      if (!staticBlocked(cIdx) && !(dynBlockedSet && dynBlockedSet[cIdx]) && !exactBlocked) {
        return { idx: cIdx, snapped: false };
      }
      var rCells = Math.max(1, Math.ceil(snapRadius / cell));
      var best = -1, bestD = Infinity;
      for (var j = Math.max(0, cj - rCells); j <= Math.min(rows - 1, cj + rCells); j++) {
        for (var i = Math.max(0, ci - rCells); i <= Math.min(cols - 1, ci + rCells); i++) {
          var idx = idxOf(i, j);
          if (staticBlocked(idx)) continue;
          if (dynBlockedSet && dynBlockedSet[idx]) continue;
          var d = dist2(x, z, cellCenterX(i), cellCenterZ(j));
          if (d < bestD && d <= snapRadius * snapRadius + cell * cell) {
            bestD = d; best = idx;
          }
        }
      }
      if (best < 0) return null;
      return { idx: best, snapped: true };
    }

    // Đánh dấu các ô bị vật cản động phủ (tâm ô trong r + radius).
    function buildDynSet(dynList) {
      if (!dynList || !dynList.length) return null;
      var set = new Uint8Array(N);
      for (var k = 0; k < dynList.length; k++) {
        var o = dynList[k], rr = (o.r != null ? +o.r : (+o.radius || 0)) + radius;
        var i0 = worldToI(o.x - rr), i1 = worldToI(o.x + rr);
        var j0 = worldToJ(o.z - rr), j1 = worldToJ(o.z + rr);
        for (var j = j0; j <= j1; j++) {
          for (var i = i0; i <= i1; i++) {
            if (dist2(cellCenterX(i), cellCenterZ(j), o.x, o.z) < rr * rr) {
              set[idxOf(i, j)] = 1;
            }
          }
        }
      }
      return set;
    }

    // ------------------------------------------------------------ portal
    // Giải quyết portal cho một lần tìm: kiểm locked, snap đầu mút, dựng
    // cạnh đặc biệt + dữ liệu heuristic. Trả {edges: Map, heur: [...], sig}
    function resolvePortals(dynSet) {
      var edges = new Map();
      var heur = [];
      var sig = "";
      for (var k = 0; k < portals.length; k++) {
        var p = portals[k];
        var locked = (typeof p.locked === "function") ? !!p.locked() : !!p.locked;
        sig += locked ? "1" : "0";
        if (locked) continue;
        var snapR = Math.max(6, cell * 3);
        var a = snapToFree(p.x, p.z, snapR, dynSet);
        var b = snapToFree(p.toX, p.toZ, snapR, dynSet);
        if (!a || !b || a.idx === b.idx) continue;
        var cost = (p.cost != null && +p.cost >= 0)
          ? +p.cost
          : Math.hypot(p.toX - p.x, p.toZ - p.z) * minCostFactor;
        var aPt = pointBlocked(p.x, p.z, null)
          ? { x: cellCenterX(a.idx % cols), z: cellCenterZ((a.idx / cols) | 0) }
          : { x: p.x, z: p.z };
        var bPt = pointBlocked(p.toX, p.toZ, null)
          ? { x: cellCenterX(b.idx % cols), z: cellCenterZ((b.idx / cols) | 0) }
          : { x: p.toX, z: p.toZ };
        addEdge(edges, a.idx, { to: b.idx, cost: cost, fromPt: aPt, toPt: bPt });
        heur.push({ entryX: aPt.x, entryZ: aPt.z, exitX: bPt.x, exitZ: bPt.z, cost: cost });
        if (!p.oneWay) {
          addEdge(edges, b.idx, { to: a.idx, cost: cost, fromPt: bPt, toPt: aPt });
          heur.push({ entryX: bPt.x, entryZ: bPt.z, exitX: aPt.x, exitZ: aPt.z, cost: cost });
        }
      }
      return { edges: edges, heur: heur, sig: sig };
    }
    function addEdge(map, from, edge) {
      var arr = map.get(from);
      if (!arr) { arr = []; map.set(from, arr); }
      arr.push(edge);
    }
    // Chữ ký khoá portal cho cache key (không cần snap đầu mút).
    function portalLockSig() {
      var s = "";
      for (var k = 0; k < portals.length; k++) {
        var p = portals[k];
        s += ((typeof p.locked === "function") ? !!p.locked() : !!p.locked) ? "1" : "0";
      }
      return s;
    }

    // ------------------------------------------------------------ A* core
    // Tạo một phiên tìm kiếm có thể chạy từng lát (sync = chạy hết một mạch,
    // async = chia khung hình). step(budgetNodes, deadlineMs) -> true nếu xong.
    function createSearch(from, to, o) {
      var t0 = nowMs();
      var dynList = dynamicObstacles.concat(o.dynamic || []);
      var dynSet = buildDynSet(dynList);
      var snapRadius = (o.snapRadius != null ? +o.snapRadius : Math.max(6, cell * 3));
      var maxNodes = (o.maxNodes != null ? Math.max(1, o.maxNodes | 0) : N);

      var startSnap = snapToFree(from.x, from.z, snapRadius, dynSet);
      var goalSnap = snapToFree(to.x, to.z, snapRadius, dynSet);

      var state = {
        done: false, result: null, visited: 0,
        startSnap: startSnap, goalSnap: goalSnap, dynList: dynList,
        t0: t0, o: o, from: from, to: to,
      };

      if (!startSnap || !goalSnap) {
        state.done = true;
        state.result = failResult(!startSnap ? "start-blocked" : "goal-blocked", state);
        state.step = function () { return true; };
        return state;
      }

      var startIdx = startSnap.idx, goalIdx = goalSnap.idx;
      var goalI = goalIdx % cols, goalJ = (goalIdx / cols) | 0;
      var goalX = cellCenterX(goalI), goalZ = cellCenterZ(goalJ);
      var portalInfo = portals.length ? resolvePortals(dynSet) : null;
      // Heuristic portal: exitToGoal tính một lần cho mỗi hướng portal.
      var portalHeur = portalInfo ? portalInfo.heur.map(function (h) {
        return {
          entryX: h.entryX, entryZ: h.entryZ,
          rest: h.cost + octileMeters(h.exitX, h.exitZ, goalX, goalZ) * minCostFactor,
        };
      }) : null;

      var buf = acquireBuffers();
      var bufId = buf.id;
      var gScore = buf.gScore, cameFrom = buf.cameFrom;
      var gStamp = buf.gStamp, closedStamp = buf.closedStamp;
      var camePortal = buf.camePortal; // chỉ ô tới bằng portal mới có mục
      var heap = buf.heap;
      var released = false;
      state.release = function () {
        if (!released && buf.pooled) { released = true; poolBusy = false; }
      };
      var hasCost = !!costAtFn;
      var hScale = cell * minCostFactor;

      // Heuristic octile theo toạ độ ô (nhanh) + lối tắt portal nếu có.
      function heuristicCell(i, j) {
        var dx = Math.abs(i - goalI), dz = Math.abs(j - goalJ);
        var mn = dx < dz ? dx : dz, mx = dx < dz ? dz : dx;
        var h = ((mx - mn) + mn * SQRT2) * cell * minCostFactor;
        if (portalHeur && portalHeur.length) {
          var x = cellCenterX(i), z = cellCenterZ(j);
          for (var k = 0; k < portalHeur.length; k++) {
            var ph = portalHeur[k];
            var via = octileMeters(x, z, ph.entryX, ph.entryZ) * minCostFactor + ph.rest;
            if (via < h) h = via;
          }
        }
        return h;
      }
      gStamp[startIdx] = bufId;
      gScore[startIdx] = 0;
      cameFrom[startIdx] = -1;
      var startH = heuristicCell(startIdx % cols, (startIdx / cols) | 0);
      heap.push(startIdx, startH, startH);
      var bestIdx = startIdx, bestH = startH;
      var found = false, nodeLimit = false;
      var nbIdx = NB_IDX, nbBlocked = NB_BLOCKED;

      state.step = function (budgetNodes, deadlineMs) {
        if (state.done) return true;
        var expanded = 0;
        while (heap.size() > 0) {
          if (expanded >= budgetNodes) return false;
          if (deadlineMs && (expanded & 63) === 0 && expanded > 0 && nowMs() > deadlineMs) return false;
          var cur = heap.pop();
          if (closedStamp[cur] === bufId) continue;
          closedStamp[cur] = bufId;
          expanded++;
          state.visited++;
          if (cur === goalIdx) { found = true; break; }
          if (state.visited >= maxNodes) { nodeLimit = true; break; }

          var ci = cur % cols, cj = (cur / cols) | 0;
          var gCur = gScore[cur];
          var curCost = hasCost ? cellCost(cur) : 1;
          // Lượt 1: trạng thái chặn của 8 ô kề (dùng lại cho cấm cắt góc).
          for (var d = 0; d < 8; d++) {
            var ni = ci + DIR_I[d], nj = cj + DIR_J[d];
            if (ni < 0 || ni >= cols || nj < 0 || nj >= rows) {
              nbIdx[d] = -1; nbBlocked[d] = 1; continue;
            }
            var nIdx0 = nj * cols + ni;
            nbIdx[d] = nIdx0;
            var bc = blockedCache[nIdx0];
            nbBlocked[d] = (bc === 1 ||
              (dynSet !== null && dynSet[nIdx0] === 1) ||
              (bc === -1 && staticBlocked(nIdx0))) ? 1 : 0;
          }
          // Lượt 2: relax.
          for (var d2 = 0; d2 < 8; d2++) {
            if (nbBlocked[d2]) continue;
            if (d2 >= 4) {
              var orth = DIAG_ORTH[d2 - 4];
              if (nbBlocked[orth[0]] || nbBlocked[orth[1]]) continue; // cấm cắt góc chéo
            }
            var nIdx = nbIdx[d2];
            if (closedStamp[nIdx] === bufId) continue;
            var stepCost;
            if (hasCost) {
              var nCost = costCache[nIdx];
              if (nCost !== nCost) nCost = cellCost(nIdx);
              stepCost = DIR_LEN[d2] * cell * 0.5 * (curCost + nCost);
            } else {
              stepCost = DIR_LEN[d2] * cell;
            }
            var g = gCur + stepCost;
            if (gStamp[nIdx] !== bufId || g < gScore[nIdx] - 1e-9) {
              gStamp[nIdx] = bufId;
              gScore[nIdx] = g;
              cameFrom[nIdx] = cur;
              if (camePortal.size) camePortal.delete(nIdx);
              var hi2 = ci + DIR_I[d2], hj2 = cj + DIR_J[d2];
              var hdx = hi2 > goalI ? hi2 - goalI : goalI - hi2;
              var hdz = hj2 > goalJ ? hj2 - goalJ : goalJ - hj2;
              var hmn = hdx < hdz ? hdx : hdz, hmx = hdx < hdz ? hdz : hdx;
              var h = ((hmx - hmn) + hmn * SQRT2) * hScale;
              if (portalHeur && portalHeur.length) {
                var hVia = heuristicCell(hi2, hj2);
                if (hVia < h) h = hVia;
              }
              heap.push(nIdx, g + h, h);
              if (h < bestH - 1e-9) { bestH = h; bestIdx = nIdx; }
            }
          }
          if (portalInfo) {
            var pEdges = portalInfo.edges.get(cur);
            if (pEdges) {
              for (var e = 0; e < pEdges.length; e++) {
                var pe = pEdges[e];
                if (closedStamp[pe.to] === bufId) continue;
                var pg = gCur + pe.cost;
                if (gStamp[pe.to] !== bufId || pg < gScore[pe.to] - 1e-9) {
                  gStamp[pe.to] = bufId;
                  gScore[pe.to] = pg;
                  cameFrom[pe.to] = cur;
                  camePortal.set(pe.to, { fromPt: pe.fromPt, toPt: pe.toPt, cost: pe.cost });
                  var ph2 = heuristicCell(pe.to % cols, (pe.to / cols) | 0);
                  heap.push(pe.to, pg + ph2, ph2);
                  if (ph2 < bestH - 1e-9) { bestH = ph2; bestIdx = pe.to; }
                }
              }
            }
          }
        }
        if (found || nodeLimit || heap.size() === 0) {
          state.done = true;
          state.result = finishSearch(state, {
            found: found, nodeLimit: nodeLimit,
            goalIdx: goalIdx, bestIdx: bestIdx,
            cameFrom: cameFrom, camePortal: camePortal,
          });
          state.release();
          return true;
        }
        return false;
      };
      return state;
    }

    function failResult(reason, state) {
      return {
        ok: false, points: [], length: 0, cost: Infinity,
        visited: state.visited, ms: nowMs() - state.t0, reason: reason,
        snappedStart: !!(state.startSnap && state.startSnap.snapped),
        snappedGoal: !!(state.goalSnap && state.goalSnap.snapped),
        cached: false,
      };
    }

    // Dựng chuỗi ô từ cameFrom; mỗi phần tử {idx, jump:{fromPt,toPt,cost}|null}
    // jump nghĩa là: tới ô này bằng portal, đoạn jump.fromPt -> jump.toPt là
    // bước nhảy (không smoothing xuyên qua, chi phí = jump.cost).
    function reconstruct(endIdx, cameFrom, camePortal) {
      var chain = [];
      var cur = endIdx;
      while (cur !== -1) {
        chain.push({ idx: cur, jump: camePortal.get(cur) || null });
        cur = cameFrom[cur];
      }
      chain.reverse();
      return chain;
    }

    function finishSearch(state, info) {
      var o = state.o;
      if (info.found) {
        var chain = reconstruct(info.goalIdx, info.cameFrom, info.camePortal);
        var built = buildResult(chain, state.from, state.to, state, true);
        built._chain = chain; // để cache (bị gỡ trước khi trả cho caller)
        return built;
      }
      if (o.allowPartial && info.bestIdx !== (state.startSnap && state.startSnap.idx)) {
        var pChain = reconstruct(info.bestIdx, info.cameFrom, info.camePortal);
        // Điểm cuối partial = tâm ô gần đích nhất, không phải `to`.
        var lastIdx = info.bestIdx;
        var pTo = { x: cellCenterX(lastIdx % cols), z: cellCenterZ((lastIdx / cols) | 0) };
        var pBuilt = buildResult(pChain, state.from, pTo, state, false);
        pBuilt.ok = false;
        pBuilt.reason = "partial";
        return pBuilt;
      }
      return failResult(info.nodeLimit ? "node-limit" : "no-path", state);
    }

    // ------------------------------------------------------------ dựng points
    // chain (chuỗi ô) -> points đã smoothing + length + cost.
    function buildResult(chain, from, to, state, isGoal) {
      var o = state.o;
      var entries = []; // {x,z,jumpCost} jumpCost!=null: đoạn từ điểm trước là portal
      var startSnapped = !!(state.startSnap && state.startSnap.snapped);
      var goalSnapped = !!(state.goalSnap && state.goalSnap.snapped) && isGoal;

      if (!startSnapped) entries.push({ x: from.x, z: from.z, jumpCost: null });
      for (var k = 0; k < chain.length; k++) {
        var node = chain[k];
        var cx = cellCenterX(node.idx % cols), cz = cellCenterZ((node.idx / cols) | 0);
        if (node.jump) {
          entries.push({ x: node.jump.fromPt.x, z: node.jump.fromPt.z, jumpCost: null });
          entries.push({ x: node.jump.toPt.x, z: node.jump.toPt.z, jumpCost: node.jump.cost });
          // Tâm ô đích portal chỉ thêm nếu khác điểm ra portal đáng kể.
          if (dist2(cx, cz, node.jump.toPt.x, node.jump.toPt.z) > (cell * 0.5) * (cell * 0.5)) {
            entries.push({ x: cx, z: cz, jumpCost: null });
          }
        } else {
          entries.push({ x: cx, z: cz, jumpCost: null });
        }
      }
      if (!goalSnapped) entries.push({ x: to.x, z: to.z, jumpCost: null });

      // Bỏ điểm trùng liên tiếp (giữ điểm nhảy portal).
      var dedup = [];
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        var prev = dedup[dedup.length - 1];
        if (prev && e.jumpCost == null && dist2(e.x, e.z, prev.x, prev.z) < 1e-6) continue;
        dedup.push(e);
      }
      entries = dedup;
      if (entries.length === 1) {
        entries.push({ x: entries[0].x, z: entries[0].z, jumpCost: null });
      }

      var smooth = o.smooth !== false;
      var finalEntries = smooth
        ? smoothEntries(entries, state.dynList)
        : entries;

      var length = 0, cost = 0;
      for (var s = 1; s < finalEntries.length; s++) {
        var a = finalEntries[s - 1], b = finalEntries[s];
        length += Math.hypot(b.x - a.x, b.z - a.z);
        cost += (b.jumpCost != null) ? b.jumpCost : segmentCost(a.x, a.z, b.x, b.z);
      }

      return {
        ok: true,
        points: finalEntries.map(function (p) { return { x: p.x, z: p.z }; }),
        length: length, cost: cost,
        visited: state.visited, ms: nowMs() - state.t0,
        reason: "ok",
        snappedStart: startSnapped, snappedGoal: goalSnapped,
        cached: false,
      };
    }

    // String-pulling: tách thành các run không chứa bước nhảy portal, mỗi run
    // greedy lấy điểm xa nhất còn nhìn thấy VÀ không đắt hơn đường gốc.
    function smoothEntries(entries, dynList) {
      // Nén điểm thẳng hàng trước (giảm số ứng viên LOS).
      var pts = [entries[0]];
      for (var i = 1; i < entries.length - 1; i++) {
        var a = pts[pts.length - 1], b = entries[i], c = entries[i + 1];
        if (b.jumpCost != null || c.jumpCost != null) { pts.push(b); continue; }
        var cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
        var dot = (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z);
        if (Math.abs(cross) > 1e-6 || dot < 0) pts.push(b);
      }
      pts.push(entries[entries.length - 1]);

      // Chi phí tiền tố dọc đường gốc để bảo vệ lựa chọn chi phí.
      var prefix = [0];
      for (var p = 1; p < pts.length; p++) {
        prefix.push(prefix[p - 1] + (pts[p].jumpCost != null
          ? pts[p].jumpCost
          : segmentCost(pts[p - 1].x, pts[p - 1].z, pts[p].x, pts[p].z)));
      }

      var out = [pts[0]];
      var anchor = 0;
      while (anchor < pts.length - 1) {
        // Cuối run hiện tại: trước bước nhảy portal đầu tiên sau anchor.
        var runEnd = pts.length - 1;
        for (var q = anchor + 1; q < pts.length; q++) {
          if (pts[q].jumpCost != null) { runEnd = q - 1; break; }
        }
        var next = anchor + 1;
        if (runEnd > anchor + 1) {
          // Binary search điểm xa nhất còn nhìn thấy + không đắt hơn đường
          // gốc (giả định gần đơn điệu; đoạn chọn luôn được kiểm LOS thật
          // nên không bao giờ xuyên tường, chỉ có thể thừa vài điểm).
          var lo = anchor + 1, hi = runEnd;
          var aPt = pts[anchor];
          while (lo < hi) {
            var mid = (lo + hi + 1) >> 1;
            var bPt = pts[mid];
            var okSeg = losClear(aPt.x, aPt.z, bPt.x, bPt.z, dynList) &&
              segmentCost(aPt.x, aPt.z, bPt.x, bPt.z) <=
                (prefix[mid] - prefix[anchor]) * 1.02 + 0.01;
            if (okSeg) lo = mid; else hi = mid - 1;
          }
          next = lo;
        }
        out.push(pts[next]);
        anchor = next;
      }
      return out;
    }

    // ------------------------------------------------------------ cache
    function cacheKey(from, to, o) {
      var dynSig = "";
      if (o.dynamic && o.dynamic.length) {
        dynSig = o.dynamic.map(function (d) {
          return Math.round(d.x * 10) + "," + Math.round(d.z * 10) + "," + Math.round(((d.r != null ? +d.r : +d.radius) || 0) * 10);
        }).join(";");
      }
      return [
        idxOf(worldToI(from.x), worldToJ(from.z)),
        idxOf(worldToI(to.x), worldToJ(to.z)),
        pointBlocked(from.x, from.z, null) ? 1 : 0,
        pointBlocked(to.x, to.z, null) ? 1 : 0,
        dynVersion, dynSig, portalLockSig(),
        o.smooth === false ? 0 : 1,
        o.snapRadius != null ? Math.round(o.snapRadius) : -1,
      ].join("|");
    }
    function cacheGet(key) {
      if (!cacheLimit) return null;
      var v = pathCache.get(key);
      if (!v) { cacheMisses++; return null; }
      pathCache.delete(key); pathCache.set(key, v); // LRU: đẩy lên mới nhất
      cacheHits++;
      return v;
    }
    function cachePut(key, entry) {
      if (!cacheLimit) return;
      if (pathCache.has(key)) pathCache.delete(key);
      pathCache.set(key, entry);
      while (pathCache.size > cacheLimit) {
        pathCache.delete(pathCache.keys().next().value);
      }
    }
    // Dựng lại kết quả từ chain đã cache với from/to chính xác của lần gọi này.
    function resultFromCache(entry, from, to, o, t0) {
      var dynList = dynamicObstacles.concat(o.dynamic || []);
      var fakeState = {
        o: o, dynList: dynList, visited: 0, t0: t0,
        startSnap: { snapped: entry.snappedStart },
        goalSnap: { snapped: entry.snappedGoal },
      };
      var built = buildResult(entry.chain, from, to, fakeState, true);
      built.cached = true;
      built.visited = 0;
      built.ms = nowMs() - t0;
      return built;
    }
    function storeInCache(key, result) {
      if (!result || !result.ok || !result._chain) return;
      cachePut(key, {
        chain: result._chain,
        snappedStart: result.snappedStart,
        snappedGoal: result.snappedGoal,
      });
    }
    function stripInternal(result) {
      if (result && result._chain) delete result._chain;
      return result;
    }

    // ------------------------------------------------------------ hierarchical
    function hierarchicalPath(from, to, o, coarseCell) {
      if (!coarseNav || coarseNavCell !== coarseCell) {
        coarseNav = createNav({
          minX: minX, minZ: minZ, maxX: maxX, maxZ: maxZ,
          cell: coarseCell, radius: radius,
          isBlocked: isBlockedFn || undefined,
          costAt: costAtFn || undefined,
          cacheSize: 32,
        });
        coarseNavCell = coarseCell;
      }
      var coarse = coarseNav.findPath(from, to, { smooth: true, coarseCell: 0 });
      if (!coarse.ok || coarse.points.length < 2) return null;
      // Điểm thô quá gần nhau thì bỏ, giữ đầu/cuối.
      var waypoints = [coarse.points[0]];
      for (var i = 1; i < coarse.points.length - 1; i++) {
        var last = waypoints[waypoints.length - 1];
        if (dist2(coarse.points[i].x, coarse.points[i].z, last.x, last.z) > cell * cell) {
          waypoints.push(coarse.points[i]);
        }
      }
      waypoints.push(coarse.points[coarse.points.length - 1]);

      var allEntries = [];
      var visitedSum = coarse.visited;
      for (var w = 1; w < waypoints.length; w++) {
        var seg = findPath(waypoints[w - 1], waypoints[w], {
          smooth: false, coarseCell: 0,
          dynamic: o.dynamic, maxNodes: o.maxNodes, snapRadius: o.snapRadius,
        });
        if (!seg.ok) return null; // chặng tinh fail -> fallback toàn map
        visitedSum += seg.visited;
        for (var s = (w === 1 ? 0 : 1); s < seg.points.length; s++) {
          allEntries.push({ x: seg.points[s].x, z: seg.points[s].z, jumpCost: null });
        }
      }
      if (allEntries.length < 2) return null;
      var dynList = dynamicObstacles.concat(o.dynamic || []);
      var finalEntries = (o.smooth === false) ? allEntries : smoothEntries(allEntries, dynList);
      var length = 0, cost = 0;
      for (var k = 1; k < finalEntries.length; k++) {
        length += Math.hypot(finalEntries[k].x - finalEntries[k - 1].x,
                             finalEntries[k].z - finalEntries[k - 1].z);
        cost += segmentCost(finalEntries[k - 1].x, finalEntries[k - 1].z,
                            finalEntries[k].x, finalEntries[k].z);
      }
      return {
        ok: true,
        points: finalEntries.map(function (p) { return { x: p.x, z: p.z }; }),
        length: length, cost: cost, visited: visitedSum,
        ms: 0, reason: "ok", snappedStart: false, snappedGoal: false,
        cached: false, hierarchical: true,
      };
    }
    function wantHierarchical(o) {
      var cc = (o.coarseCell != null ? +o.coarseCell : navCoarseCell);
      if (!(cc >= cell * 1.5)) return 0;
      if (portals.length) return 0;                       // portal: A* tinh trực tiếp
      if (dynamicObstacles.length || (o.dynamic && o.dynamic.length)) return 0;
      return cc;
    }

    // ------------------------------------------------------------ public: find
    function findPath(from, to, o) {
      o = o || {};
      var t0 = nowMs();
      var cc = wantHierarchical(o);
      if (cc) {
        var hier = hierarchicalPath(from, to, o, cc);
        if (hier) { hier.ms = nowMs() - t0; return hier; }
        // fallback xuống A* tinh toàn map bên dưới
      }
      var key = cacheKey(from, to, o);
      var hit = cacheGet(key);
      if (hit) return resultFromCache(hit, from, to, o, t0);
      var search = createSearch(from, to, o);
      while (!search.step(Infinity, 0)) { /* chạy hết một mạch */ }
      storeInCache(key, search.result);
      return stripInternal(search.result);
    }

    function findPathAsync(from, to, o) {
      o = o || {};
      return new Promise(function (resolve) {
        var t0 = nowMs();
        var token = o.token || null;
        function cancelledResult() {
          return {
            ok: false, points: [], length: 0, cost: Infinity, visited: 0,
            ms: nowMs() - t0, reason: "cancelled",
            snappedStart: false, snappedGoal: false, cached: false,
          };
        }
        if (token && token.cancelled) { resolve(cancelledResult()); return; }
        var key = cacheKey(from, to, o);
        var hit = cacheGet(key);
        if (hit) { resolve(resultFromCache(hit, from, to, o, t0)); return; }

        var search = createSearch(from, to, o);
        var sliceNodes = (o.sliceNodes != null ? Math.max(1, o.sliceNodes | 0) : Infinity);
        var sliceMs = (o.sliceMs != null ? Math.max(1, +o.sliceMs) : 6);

        function runSlice() {
          if (token && token.cancelled) {
            if (search.release) search.release();
            resolve(cancelledResult()); return;
          }
          var done = search.step(sliceNodes, nowMs() + sliceMs);
          if (token && token.cancelled) {
            if (search.release) search.release();
            resolve(cancelledResult()); return;
          }
          if (done) {
            storeInCache(key, search.result);
            resolve(stripInternal(search.result));
          } else {
            scheduleSlice(runSlice);
          }
        }
        // Lát đầu cũng hoãn sang khung hình sau: không chặn frame hiện tại,
        // và token huỷ ngay sau khi gọi luôn có hiệu lực.
        scheduleSlice(runSlice);
      });
    }

    function nearestTarget(from, targets, o) {
      o = o || {};
      if (!targets || !targets.length) return null;
      var best = null, bestMetric = Infinity;
      for (var i = 0; i < targets.length; i++) {
        var t = targets[i];
        if (!t) continue;
        var path = findPath(from, t, o);
        if (!path.ok) continue;
        var metric = o.byCost ? path.cost : path.length;
        if (metric < bestMetric) { bestMetric = metric; best = { target: t, path: path }; }
      }
      return best;
    }

    // ------------------------------------------------------------ public: state
    function setDynamicObstacles(list) {
      dynamicObstacles = Array.isArray(list) ? list.slice() : [];
      dynVersion++;
      pathCache.clear(); // đường cũ có thể xuyên vật cản mới
    }
    function invalidate(rect) {
      dynVersion++;
      pathCache.clear();
      if (rect && rect.minX != null) {
        var i0 = worldToI(rect.minX), i1 = worldToI(rect.maxX);
        var j0 = worldToJ(rect.minZ), j1 = worldToJ(rect.maxZ);
        for (var j = j0; j <= j1; j++) {
          for (var i = i0; i <= i1; i++) {
            var idx = idxOf(i, j);
            blockedCache[idx] = -1;
            costCache[idx] = NaN;
          }
        }
      } else {
        blockedCache.fill(-1);
        costCache.fill(NaN);
        sampleMinCost();
      }
    }
    function cacheStats() {
      return { size: pathCache.size, hits: cacheHits, misses: cacheMisses };
    }
    function lineOfSight(a, b, dynamic) {
      var dynList = dynamicObstacles.concat(dynamic || []);
      return losClear(a.x, a.z, b.x, b.z, dynList);
    }

    // ------------------------------------------------------------ steer (RVO-lite)
    function steer(pos, desiredVel, neighbors, o) {
      o = o || {};
      var dx = desiredVel ? +desiredVel.vx || 0 : 0;
      var dz = desiredVel ? +desiredVel.vz || 0 : 0;
      var desiredSpeed = Math.hypot(dx, dz);
      var agentR = (o.radius != null ? +o.radius : radius);
      var perception = (o.perception != null ? +o.perception : 7);
      var horizon = (o.horizon != null ? +o.horizon : 2);
      var maxSpeed = (o.maxSpeed != null ? +o.maxSpeed : desiredSpeed * 1.25);

      var vx = dx, vz = dz;
      var list = neighbors || [];

      if (desiredSpeed < 1e-6) {
        // Không muốn đi đâu: chỉ đẩy nhẹ ra khỏi người quá sát.
        for (var n0 = 0; n0 < list.length; n0++) {
          var nb0 = list[n0];
          var ox0 = pos.x - nb0.x, oz0 = pos.z - nb0.z;
          var d0 = Math.hypot(ox0, oz0);
          var comb0 = agentR + (nb0.r != null ? +nb0.r : (nb0.radius != null ? +nb0.radius : 0.4));
          if (d0 > 1e-6 && d0 < comb0) {
            vx += (ox0 / d0) * (comb0 - d0) * 2;
            vz += (oz0 / d0) * (comb0 - d0) * 2;
          }
        }
        return { vx: vx, vz: vz };
      }

      var dirX = dx / desiredSpeed, dirZ = dz / desiredSpeed;
      var perpX = -dirZ, perpZ = dirX; // vuông góc trái theo hướng đi
      var sideScore = 0; // >0: phía trái đông hơn -> lách phải

      for (var n = 0; n < list.length; n++) {
        var nb = list[n];
        var relX = nb.x - pos.x, relZ = nb.z - pos.z;
        var dist = Math.hypot(relX, relZ);
        var combR = agentR + (nb.r != null ? +nb.r : (nb.radius != null ? +nb.radius : 0.4));
        if (dist > perception + combR || dist < 1e-6) continue;

        var side = perpX * relX + perpZ * relZ; // >0 neighbor ở phía trái
        sideScore += side / Math.max(1, dist);

        // Vận tốc tương đối (mình trừ neighbor) -> thời điểm gần nhất.
        var rvx = dx - (+nb.vx || 0), rvz = dz - (+nb.vz || 0);
        var rv2 = rvx * rvx + rvz * rvz;
        var ttc = 0;
        if (rv2 > 1e-9) ttc = clamp((relX * rvx + relZ * rvz) / rv2, 0, horizon);
        var closestX = relX - rvx * ttc, closestZ = relZ - rvz * ttc;
        var closestDist = Math.hypot(closestX, closestZ);
        var margin = combR + 0.6;
        var tooCloseNow = dist < combR + 0.8;
        if (closestDist >= margin && !tooCloseNow) continue;
        if (ttc <= 0 && !tooCloseNow) continue; // đang đi xa dần, không nguy hiểm

        var urgency = clamp(1 - closestDist / margin, 0, 1) * 0.7
                    + clamp(1 - ttc / horizon, 0, 1) * 0.6
                    + (tooCloseNow ? 0.5 : 0);
        // Lách sang phía ngược neighbor; đối đầu thẳng (side~0) thì lách phải
        // cố định để hai bên không nhảy qua nhảy lại.
        var away = side > 0.05 ? -1 : 1;
        vx += perpX * away * desiredSpeed * (0.6 + urgency);
        vz += perpZ * away * desiredSpeed * (0.6 + urgency);
        if (tooCloseNow) {
          // Đẩy ra xa trực tiếp khi đã quá sát.
          vx += (-relX / dist) * desiredSpeed * 0.5 * urgency;
          vz += (-relZ / dist) * desiredSpeed * 0.5 * urgency;
        }
      }

      var speed = Math.hypot(vx, vz);
      if (speed < desiredSpeed * 0.35) {
        // Đông quá bị triệt tiêu vận tốc: lách ngang phía vắng hơn + giữ tiến,
        // tuyệt đối không đứng yên giữa đám đông.
        var sidestep = sideScore > 0 ? -1 : 1;
        vx += perpX * sidestep * desiredSpeed * 0.9 + dirX * desiredSpeed * 0.35;
        vz += perpZ * sidestep * desiredSpeed * 0.9 + dirZ * desiredSpeed * 0.35;
        speed = Math.hypot(vx, vz);
      }
      if (speed > maxSpeed && speed > 1e-9) {
        vx = vx / speed * maxSpeed;
        vz = vz / speed * maxSpeed;
      }
      return { vx: vx, vz: vz };
    }

    return {
      findPath: findPath,
      findPathAsync: findPathAsync,
      nearestTarget: nearestTarget,
      setDynamicObstacles: setDynamicObstacles,
      invalidate: invalidate,
      cacheStats: cacheStats,
      lineOfSight: lineOfSight,
      steer: steer,
      etaSeconds: etaSeconds,
      // Thông tin lưới để đội tích hợp debug / vẽ overlay.
      cols: cols, rows: rows, cell: cell,
      bounds: { minX: minX, minZ: minZ, maxX: maxX, maxZ: maxZ },
    };
  }

  var PathPro = { createNav: createNav, etaSeconds: etaSeconds, version: "1.0.0" };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = PathPro;
  }
  if (typeof window !== "undefined") {
    window.PathPro = PathPro;
  } else if (global) {
    global.PathPro = PathPro;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
