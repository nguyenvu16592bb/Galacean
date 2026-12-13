/**
 * tests/pathfind-pro.test.mjs — test Node thuần cho mapgame/pathfind-pro.js
 * Chạy: node tests/pathfind-pro.test.mjs   (exit 0 = tất cả PASS)
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// pathfind-pro.js là script classic (browser <script src> -> window.PathPro,
// Node CJS -> module.exports). Project này "type":"module" nên nạp qua vm
// với sandbox có cả window lẫn module để kiểm cả hai nhánh UMD.
const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "../mapgame/pathfind-pro.js"), "utf8");
const sandbox = {
  window: {}, module: { exports: {} }, console, performance, setTimeout,
};
sandbox.globalThis = sandbox;
vm.runInNewContext(code, sandbox, { filename: "pathfind-pro.js" });
const PathPro = sandbox.module.exports;

let pass = 0, fail = 0;
function check(name, cond, detail = "") {
  if (cond) { pass++; console.log(`PASS  ${name}${detail ? "  — " + detail : ""}`); }
  else { fail++; console.log(`FAIL  ${name}${detail ? "  — " + detail : ""}`); }
}

// isBlocked từ danh sách hình chữ nhật [x0,z0,x1,z1], tôn trọng bán kính r.
function rectBlocked(rects) {
  return (x, z, r = 0) => rects.some(([x0, z0, x1, z1]) =>
    x >= x0 - r && x < x1 + r && z >= z0 - r && z < z1 + r);
}
// Lấy mẫu dọc mọi đoạn của path, khẳng định không điểm nào nằm trong vật cản.
function pathClean(points, isBlocked, r = 0.4) {
  for (let s = 1; s < points.length; s++) {
    const a = points[s - 1], b = points[s];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / 0.25));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      if (isBlocked(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, r)) return false;
    }
  }
  return true;
}
const BOUNDS = { minX: 0, minZ: 0, maxX: 40, maxZ: 40, cell: 2 };

check("UMD: window.PathPro và module.exports cùng một API",
  sandbox.window.PathPro === PathPro && typeof PathPro.createNav === "function",
  `version=${PathPro.version}`);

// ---------------------------------------------------------------- 1. mê cung vòng
{
  const walls = [[18, 0, 22, 30]]; // tường dọc, hở phía z>30
  const isBlocked = rectBlocked(walls);
  const nav = PathPro.createNav({ ...BOUNDS, isBlocked });
  const r = nav.findPath({ x: 5, z: 20 }, { x: 35, z: 20 });
  check("mê cung: tìm được đường vòng qua khe hở", r.ok && r.reason === "ok",
    `length=${r.length.toFixed(1)}m points=${r.points.length} visited=${r.visited} ms=${r.ms.toFixed(2)}`);
  check("mê cung: đường dài hơn chim bay (30m) và chui qua khe z>28",
    r.length > 32 && r.points.some(p => p.z > 28),
    `length=${r.length.toFixed(1)} maxZ=${Math.max(...r.points.map(p => p.z)).toFixed(1)}`);
  check("mê cung: không đoạn nào xuyên tường (lấy mẫu 0.25m)",
    pathClean(r.points, isBlocked));
  check("mê cung: điểm đầu/cuối đúng from/to",
    r.points[0].x === 5 && r.points[0].z === 20 &&
    r.points[r.points.length - 1].x === 35 && r.points[r.points.length - 1].z === 20);

  // smoothing giảm điểm so với không smoothing + LOS từng đoạn
  const raw = nav.findPath({ x: 5, z: 20 }, { x: 35, z: 20 }, { smooth: false });
  let losOk = true;
  for (let s = 1; s < r.points.length; s++) {
    if (!nav.lineOfSight(r.points[s - 1], r.points[s])) losOk = false;
  }
  check("smoothing: ít điểm hơn bản thô và mọi đoạn có LOS",
    r.points.length < raw.points.length && losOk,
    `smooth=${r.points.length} raw=${raw.points.length}`);
}

// ---------------------------------------------------------------- 2. đích bao kín / bị chặn
{
  // Hộp kín quanh đích (15..25)^2, tường dày 4
  const walls = [[11, 11, 29, 15], [11, 25, 29, 29], [11, 15, 15, 25], [25, 15, 29, 25]];
  const nav = PathPro.createNav({ ...BOUNDS, isBlocked: rectBlocked(walls) });
  const r = nav.findPath({ x: 3, z: 3 }, { x: 20, z: 20 });
  check("đích bao kín: ok=false reason=no-path, không bịa đường",
    !r.ok && r.reason === "no-path" && r.points.length === 0,
    `visited=${r.visited}`);

  const partial = nav.findPath({ x: 3, z: 3 }, { x: 20, z: 20 }, { allowPartial: true });
  check("allowPartial: trả đường tới gần đích nhất, reason=partial",
    !partial.ok && partial.reason === "partial" && partial.points.length >= 2,
    `length=${partial.length.toFixed(1)}`);

  // Đích nằm sâu trong khối đặc, snapRadius nhỏ -> goal-blocked
  const nav2 = PathPro.createNav({ ...BOUNDS, isBlocked: rectBlocked([[10, 10, 30, 30]]) });
  const g = nav2.findPath({ x: 3, z: 3 }, { x: 20, z: 20 }, { snapRadius: 2 });
  check("đích trong khối đặc, snap không tới: reason=goal-blocked",
    !g.ok && g.reason === "goal-blocked");
  // Đích sát mép khối -> snap ra ô trống gần nhất và tới được
  const g2 = nav2.findPath({ x: 3, z: 3 }, { x: 11, z: 20 });
  check("đích bị chặn sát mép: snap sang ô trống, snappedGoal=true",
    g2.ok && g2.snappedGoal === true,
    `end=(${g2.points[g2.points.length - 1].x},${g2.points[g2.points.length - 1].z})`);
  // Start bị chặn tương tự
  const s2 = nav2.findPath({ x: 11, z: 20 }, { x: 3, z: 3 });
  check("start bị chặn sát mép: snap, snappedStart=true", s2.ok && s2.snappedStart === true);

  const limited = nav.findPath({ x: 3, z: 3 }, { x: 37, z: 37 }, { maxNodes: 5 });
  check("maxNodes nhỏ: reason=node-limit", !limited.ok && limited.reason === "node-limit",
    `visited=${limited.visited}`);
}

// ---------------------------------------------------------------- 3. portal khoá/mở + oneWay
{
  const walls = [[18, 0, 22, 40]]; // tường kín chia đôi map
  const isBlocked = rectBlocked(walls);
  let locked = true;
  const nav = PathPro.createNav({
    ...BOUNDS, isBlocked,
    portals: [{ x: 16, z: 20, toX: 24, toZ: 20, cost: 1, locked: () => locked }],
  });
  const rLocked = nav.findPath({ x: 5, z: 20 }, { x: 35, z: 20 });
  check("portal khoá + tường kín: no-path", !rLocked.ok && rLocked.reason === "no-path");
  locked = false;
  const rOpen = nav.findPath({ x: 5, z: 20 }, { x: 35, z: 20 });
  const hasJump = rOpen.points.some((p, i) => i > 0 &&
    Math.hypot(p.x - rOpen.points[i - 1].x, p.z - rOpen.points[i - 1].z) > 4);
  check("portal mở: đi qua cổng, có bước nhảy, không điểm nào trong tường",
    rOpen.ok && hasJump && rOpen.points.every(p => !isBlocked(p.x, p.z, 0)),
    `length=${rOpen.length.toFixed(1)} cost=${rOpen.cost.toFixed(1)} points=${rOpen.points.length}`);
  const rBack = nav.findPath({ x: 35, z: 20 }, { x: 5, z: 20 });
  check("portal hai chiều: chiều ngược cũng đi được", rBack.ok);

  const navOne = PathPro.createNav({
    ...BOUNDS, isBlocked,
    portals: [{ x: 16, z: 20, toX: 24, toZ: 20, cost: 1, oneWay: true }],
  });
  const fwd = navOne.findPath({ x: 5, z: 20 }, { x: 35, z: 20 });
  const rev = navOne.findPath({ x: 35, z: 20 }, { x: 5, z: 20 });
  check("portal oneWay: xuôi ok, ngược no-path",
    fwd.ok && !rev.ok && rev.reason === "no-path");
}

// ---------------------------------------------------------------- 4. costAt: đường chính rẻ thắng ngõ ngắn
{
  // Ngõ thẳng z 16..24 chi phí 5; đường chính z 4..12 chi phí 0.2; còn lại 1.
  const costAt = (x, z) => (z >= 16 && z < 24) ? 5 : (z >= 4 && z < 12) ? 0.2 : 1;
  const nav = PathPro.createNav({ ...BOUNDS, costAt });
  const r = nav.findPath({ x: 2, z: 20 }, { x: 38, z: 20 });
  const minZ = Math.min(...r.points.map(p => p.z));
  check("costAt: A* vòng xuống đường chính rẻ thay vì ngõ thẳng đắt",
    r.ok && minZ < 13 && r.cost < 80,
    `minZ=${minZ.toFixed(1)} cost=${r.cost.toFixed(1)} (ngõ thẳng ~180) length=${r.length.toFixed(1)}`);
}

// ---------------------------------------------------------------- 5. vật cản động
{
  const nav = PathPro.createNav({ ...BOUNDS });
  const before = nav.findPath({ x: 2, z: 20 }, { x: 38, z: 20 });
  nav.setDynamicObstacles([{ x: 20, z: 20, r: 6 }]); // xe/sạp chắn giữa đường
  const after = nav.findPath({ x: 2, z: 20 }, { x: 38, z: 20 });
  const clearsCircle = after.points.every((p, i) => {
    if (i === 0) return true;
    const a = after.points[i - 1];
    const len = Math.hypot(p.x - a.x, p.z - a.z);
    const n = Math.max(1, Math.ceil(len / 0.25));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const x = a.x + (p.x - a.x) * t, z = a.z + (p.z - a.z) * t;
      if (Math.hypot(x - 20, z - 20) < 6.4 - 0.01) return false;
    }
    return true;
  });
  check("dynamic obstacle: đường mới vòng tránh, khác đường cũ, dài hơn",
    before.ok && after.ok && clearsCircle && after.length > before.length + 2,
    `before=${before.length.toFixed(1)}m after=${after.length.toFixed(1)}m`);
  check("lineOfSight bị vật cản động chặn",
    nav.lineOfSight({ x: 2, z: 20 }, { x: 38, z: 20 }) === false &&
    nav.lineOfSight({ x: 2, z: 4 }, { x: 38, z: 4 }) === true);
  nav.setDynamicObstacles([]);
  const cleared = nav.findPath({ x: 2, z: 20 }, { x: 38, z: 20 });
  check("gỡ vật cản động: đường thẳng trở lại",
    cleared.ok && Math.abs(cleared.length - before.length) < 0.5);

  // dynamic theo từng lần gọi (opts.dynamic)
  const perCall = nav.findPath({ x: 2, z: 20 }, { x: 38, z: 20 },
    { dynamic: [{ x: 20, z: 20, r: 6 }] });
  check("opts.dynamic theo lần gọi cũng tránh được",
    perCall.ok && perCall.length > before.length + 2);
}

// ---------------------------------------------------------------- 6. cấm cắt góc chéo
{
  // Hai khối chạm nhau tại điểm (22,22): không được lách chéo qua góc.
  const walls = [[18, 18, 22, 22], [22, 22, 26, 26]];
  const isBlocked = rectBlocked(walls);
  const nav = PathPro.createNav({ ...BOUNDS, isBlocked });
  const r = nav.findPath({ x: 14, z: 26 }, { x: 30, z: 14 });
  check("cấm cắt góc chéo: đường vòng quanh, không xuyên khối",
    r.ok && pathClean(r.points, isBlocked),
    `length=${r.length.toFixed(1)} points=${r.points.length}`);
}

// ---------------------------------------------------------------- 7. nearestTarget theo đường thật
{
  const walls = [[18, 0, 22, 30]]; // khe hở z>30
  const nav = PathPro.createNav({ ...BOUNDS, isBlocked: rectBlocked(walls) });
  // A: chim bay gần (qua tường) nhưng đường thật vòng xa. B: cùng phía, chim bay xa hơn chút.
  const A = { x: 24, z: 20, name: "A-sau-tuong" };   // chim bay 19m, đường thật vòng qua khe ~40m+
  const B = { x: 16, z: 38, name: "B-cung-phia" };   // chim bay ~21m, đường thật ~21m
  const from = { x: 5, z: 20 };
  const crowA = Math.hypot(A.x - from.x, A.z - from.z);
  const crowB = Math.hypot(B.x - from.x, B.z - from.z);
  const res = nav.nearestTarget(from, [A, B]);
  check("nearestTarget: chọn đích đường thật ngắn nhất, không phải chim bay",
    res !== null && res.target === B && res.path.ok && crowA < crowB,
    `crowA=${crowA.toFixed(1)} crowB=${crowB.toFixed(1)} chosen=${res?.target?.name} pathLen=${res?.path.length.toFixed(1)}`);
  const none = nav.nearestTarget(from, []);
  check("nearestTarget: danh sách rỗng -> null", none === null);
}

// ---------------------------------------------------------------- 8. cache
{
  const nav = PathPro.createNav({ ...BOUNDS, isBlocked: rectBlocked([[18, 0, 22, 30]]) });
  const r1 = nav.findPath({ x: 5, z: 20 }, { x: 35, z: 20 });
  const stats1 = nav.cacheStats();
  const r2 = nav.findPath({ x: 5, z: 20 }, { x: 35, z: 20 });
  const stats2 = nav.cacheStats();
  check("cache: lần 2 hit, kết quả như cũ",
    r1.ok && r2.ok && r2.cached === true && stats2.hits === stats1.hits + 1 &&
    Math.abs(r2.length - r1.length) < 1e-6,
    `size=${stats2.size} hits=${stats2.hits} misses=${stats2.misses}`);
  nav.invalidate();
  const r3 = nav.findPath({ x: 5, z: 20 }, { x: 35, z: 20 });
  check("invalidate: cache xoá, lần tìm sau là miss",
    r3.ok && r3.cached === false && nav.cacheStats().misses > stats2.misses);
}

// ---------------------------------------------------------------- 9. steer
{
  const nav = PathPro.createNav({ ...BOUNDS });
  const free = nav.steer({ x: 0, z: 0 }, { vx: 3, vz: 0 }, []);
  check("steer không neighbor: giữ nguyên vận tốc mong muốn",
    free.vx === 3 && free.vz === 0);
  // Neighbor đối đầu lao tới
  const dodge = nav.steer({ x: 0, z: 0 }, { vx: 3, vz: 0 },
    [{ x: 4, z: 0.1, vx: -3, vz: 0, r: 0.5 }]);
  check("steer đối đầu: lách ngang rõ, vẫn tiến, không đứng yên",
    Math.abs(dodge.vz) > 0.5 && dodge.vx > 0.5,
    `vx=${dodge.vx.toFixed(2)} vz=${dodge.vz.toFixed(2)}`);
  // Đám đông vây quanh phía trước: vẫn phải chuyển động
  const crowd = [];
  for (let i = 0; i < 8; i++) {
    crowd.push({ x: 1.5 + (i % 3), z: -1.5 + i * 0.45, vx: 0, vz: 0, r: 0.5 });
  }
  const through = nav.steer({ x: 0, z: 0 }, { vx: 3, vz: 0 }, crowd);
  const sp = Math.hypot(through.vx, through.vz);
  check("steer giữa đám đông: không đứng yên",
    sp > 0.8, `vx=${through.vx.toFixed(2)} vz=${through.vz.toFixed(2)} speed=${sp.toFixed(2)}`);
  check("etaSeconds: 100m @ 5m/s = 20s, speed 0 -> Infinity",
    nav.etaSeconds(100, 5) === 20 && nav.etaSeconds(100, 0) === Infinity);
}

// ---------------------------------------------------------------- 10. hiệu năng 160x120 + hierarchical
{
  // street-world 320x240m, cell 2m = 160x120 ô; khối nhà 20x20, đường 20m.
  const isBlocked = (x, z, r = 0) => {
    const bx = ((x % 40) + 40) % 40, bz = ((z % 40) + 40) % 40;
    return bx >= 10 - r && bx < 30 + r && bz >= 10 - r && bz < 30 + r;
  };
  const nav = PathPro.createNav({
    minX: 0, minZ: 0, maxX: 320, maxZ: 240, cell: 2, isBlocked,
  });
  check("lưới street-world đúng 160x120 ô", nav.cols === 160 && nav.rows === 120);
  const t0 = performance.now();
  const cold = nav.findPath({ x: 2, z: 2 }, { x: 318, z: 238 });
  const coldMs = performance.now() - t0;
  // Đo 7 lần (invalidate mỗi lần, đổi chiều) lấy median: máy VM chia sẻ
  // nhiễu CPU mạnh nên một lần đo đơn lẻ không đáng tin.
  const times = [];
  let warm = null;
  for (let k = 0; k < 7; k++) {
    nav.invalidate();
    const a = k % 2 ? { x: 318, z: 2 } : { x: 2, z: 2 };
    const b = k % 2 ? { x: 2, z: 238 } : { x: 318, z: 238 };
    const t1 = performance.now();
    warm = nav.findPath(a, b);
    times.push(performance.now() - t1);
  }
  times.sort((x, y) => x - y);
  const medianMs = times[3];
  check("hiệu năng xuyên map 160x120: median 7 lần < 50ms",
    cold.ok && warm.ok && medianMs < 50,
    `cold=${coldMs.toFixed(1)}ms min=${times[0].toFixed(1)} median=${medianMs.toFixed(1)} max=${times[6].toFixed(1)}ms visited=${cold.visited} len=${cold.length.toFixed(0)}m`);
  check("đường xuyên map không xuyên khối nhà", pathClean(cold.points, isBlocked));

  const hier = nav.findPath({ x: 2, z: 238 }, { x: 318, z: 2 }, { coarseCell: 8 });
  check("hierarchical coarseCell=8: tìm được đường hợp lệ xuyên map",
    hier.ok && pathClean(hier.points, isBlocked),
    `hierarchical=${hier.hierarchical === true} length=${hier.length.toFixed(0)}m ms=${hier.ms.toFixed(1)}`);
}

// ---------------------------------------------------------------- 11. async + huỷ
async function asyncTests() {
  const nav = PathPro.createNav({ ...BOUNDS, isBlocked: rectBlocked([[18, 0, 22, 30]]) });
  const r = await nav.findPathAsync({ x: 5, z: 20 }, { x: 35, z: 20 });
  check("async: hoàn thành, kết quả đúng", r.ok && r.reason === "ok" && r.length > 32,
    `length=${r.length.toFixed(1)} ms=${r.ms.toFixed(1)}`);

  // Huỷ ngay sau khi gọi (lát đầu hoãn sang khung hình sau)
  const token = { cancelled: false };
  const p = nav.findPathAsync({ x: 35, z: 5 }, { x: 5, z: 35 }, { token, sliceNodes: 5 });
  token.cancelled = true;
  const cancelled = await p;
  check("async: token huỷ được -> reason=cancelled",
    !cancelled.ok && cancelled.reason === "cancelled");

  // Huỷ giữa chừng trên lưới lớn, lát nhỏ
  const big = PathPro.createNav({ minX: 0, minZ: 0, maxX: 320, maxZ: 240, cell: 2 });
  const token2 = { cancelled: false };
  const p2 = big.findPathAsync({ x: 2, z: 2 }, { x: 318, z: 238 },
    { token: token2, sliceNodes: 20, sliceMs: 1 });
  setTimeout(() => { token2.cancelled = true; }, 5);
  const cancelled2 = await p2;
  check("async lưới lớn: huỷ giữa chừng được",
    !cancelled2.ok && cancelled2.reason === "cancelled");

  // Async không huỷ trên lưới lớn vẫn xong
  const done = await big.findPathAsync({ x: 2, z: 238 }, { x: 318, z: 2 },
    { sliceNodes: 500, sliceMs: 6 });
  check("async lưới lớn chia lát: hoàn thành ok", done.ok && done.length > 380,
    `length=${done.length.toFixed(0)} visited=${done.visited}`);

  // Hai async đồng thời + một sync chen giữa: buffer pool không giẫm nhau
  const navC = PathPro.createNav({ ...BOUNDS, isBlocked: rectBlocked([[18, 0, 22, 30]]) });
  const pA = navC.findPathAsync({ x: 5, z: 20 }, { x: 35, z: 20 }, { sliceNodes: 7, sliceMs: 1 });
  const pB = navC.findPathAsync({ x: 35, z: 5 }, { x: 5, z: 35 }, { sliceNodes: 11, sliceMs: 1 });
  const syncMid = navC.findPath({ x: 5, z: 5 }, { x: 35, z: 35 });
  const [rA, rB] = await Promise.all([pA, pB]);
  check("async đồng thời + sync chen giữa: cả ba đều đúng",
    rA.ok && rB.ok && syncMid.ok &&
    rA.points[rA.points.length - 1].x === 35 &&
    rB.points[rB.points.length - 1].x === 5 &&
    syncMid.points[syncMid.points.length - 1].z === 35,
    `lenA=${rA.length.toFixed(1)} lenB=${rB.length.toFixed(1)} lenSync=${syncMid.length.toFixed(1)}`);
}

await asyncTests();

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
