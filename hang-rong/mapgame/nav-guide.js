/**
 * mapgame/nav-guide.js — MŨI TÊN ĐIỀU HƯỚNG dùng chung (Ông Chủ Chợ Lớn).
 * Module độc lập, không phụ thuộc engine/server: host cấp vị trí người
 * chơi + (tuỳ chọn) cách chiếu hướng thế giới -> màn hình, module tự vẽ
 * DOM overlay: mũi tên nổi quanh nhân vật chỉ hướng đích, nhãn tên đích +
 * "còn X m" cập nhật realtime, nút 🧭 mở bảng đích nhanh / hủy mục tiêu.
 * Dùng được ở street-world, index (phố chính), city-pro… chỉ cần import.
 *
 * HỢP ĐỒNG API (đừng đổi tên — các đội khác dùng đúng API này):
 *   import { createNavGuide } from "./nav-guide.js";
 *   const nav = createNavGuide({
 *     getPlayerPos: () => ({ x, z }),          // BẮT BUỘC, mét thế giới
 *     getScreenDir: (dx, dz) => angleRad,      // tuỳ chọn, xem quy ước dưới
 *     getPlayerScreenPos: () => ({ x, y }),    // tuỳ chọn, px trong container
 *     onArrive: (target) => {},                // tuỳ chọn
 *     arriveRadius: 2.5,                       // tuỳ chọn, mét (mặc định 2.5)
 *   });
 *   nav.setTarget({ id, name, x, z, kind });   // kind: district|stall|npc|…
 *   nav.clearTarget();
 *   nav.getTarget();                           // -> target | null (bản copy)
 *   nav.registerDestinations([{ id, name, x, z, kind, emoji? }, …]);
 *   nav.setPlayers([{ id, name, level, area, x, z, blocked?, hidden? }, …]);
 *                    // cập nhật realtime (host gọi mỗi ~0,5s hoặc khi
 *                    // presence đổi). Bảng 🧭 có mục "Người chơi gần" sắp
 *                    // xếp gần->xa (tên/cấp/khu/còn X m/hướng); bấm tên =
 *                    // setTarget kind:"player" BÁM vị trí sống của họ.
 *                    // Người hidden/blocked bị ẩn khỏi danh sách và không
 *                    // điều hướng tới được; đang bám mà họ ẩn/chặn/biến
 *                    // mất khỏi list (offline) -> hủy đích + toast.
 *                    // Đủ gần (<=3m, opts.playerInteractRadius) hiện nút
 *                    // "✋ Tương tác" (không tự hủy đích): bấm phát
 *                    // CustomEvent("hr-player-interact",{detail:{id,name}})
 *                    // + hr-action {action:"interact",kind:"player",id,name}
 *                    // cho host mở bảng tương tác người chơi sẵn có.
 *                    // Vào vùng <=3m lần đầu cũng phát hr-action
 *                    // nav-arrive (target kind:"player"), ra >6m thì nạp lại.
 *   nav.openPicker();                          // bảng đích nhanh + hủy đích
 *   nav.update();                              // gọi mỗi frame (hoặc tự rAF)
 *   nav.destroy();
 *
 * QUY ƯỚC GÓC getScreenDir(dx, dz): trả góc radian TRÊN MÀN HÌNH,
 * 0 = hướng sang PHẢI, dương = XUÔI CHIỀU KIM ĐỒNG HỒ (vì trục y màn hình
 * hướng xuống): PI/2 = xuống, PI = trái, -PI/2 = lên. Tức angle =
 * atan2(screenDy, screenDx). Host isometric nên chiếu 2 điểm thế giới ra
 * màn hình rồi atan2 hiệu của chúng (xem street-world.js). Không cấp
 * getScreenDir thì mặc định coi +x thế giới = phải, +z = xuống màn hình.
 *
 * Tuỳ chọn mở rộng (không bắt buộc, host nào cần thì dùng):
 *   container        phần tử chứa overlay (mặc định document.body, fixed).
 *                    Truyền khung game (vd #sw-stage) để toạ độ px của
 *                    getPlayerScreenPos khớp khung đó.
 *   toast(text, ms)  hàm toast của host; không có thì module tự hiện toast.
 *   onSetTarget(target, meta)   meta.source: "picker" | "api" | host tự đặt
 *                    (vd "quest"). Host dùng để auto-path khi user chọn đích.
 *   onClearTarget(target, meta) meta.source: "picker-cancel" | "api" | …
 *   autoUpdate       mặc định true: module tự chạy rAF gọi update(). Host
 *                    đã gọi update() mỗi frame thì truyền false.
 *   showButton       mặc định true: hiện nút 🧭 nổi. Host tự có nút riêng
 *                    thì truyền false và tự gọi openPicker().
 *   getRouteDistance(target, pos) -> { ok, meters, etaSec?, fallback?,
 *                    reason? } | number | null. Có thì nhãn/picker hiện mét
 *                    THEO TUYẾN A* + ETA; ok:false (reason khác
 *                    "no-pathpro") hiện "🚧 không có đường"; null/fallback
 *                    hiện mét chim bay kèm ghi rõ "(chim bay)".
 *   getNextWaypoint(target, pos) -> { x, z } | null: mũi tên chỉ theo
 *                    waypoint A* kế tiếp thay vì thẳng tới đích.
 *   routeSpeed       m/s để tính ETA (mặc định 3.6).
 *   onSetTarget/onClearTarget: host dùng để auto-walk A* (createAutoWalker
 *                    bên dưới) khi bấm đích trong picker/tutorial "Đi tới".
 *   nearRadius       mét, mặc định 10: trong khoảng này mũi tên/nhãn đổi
 *                    màu + nhấp nháy.
 *   playerInteractRadius  mét, mặc định 3: khoảng hiện nút Tương tác khi
 *                    đích là người chơi (kind:"player").
 *   setTarget(target, { source, silent }) — silent:true không phát sự kiện
 *                    nav-set (dùng cho gợi ý tự động, vd quest tân thủ).
 *
 * SỰ KIỆN cho tutorial: module tự phát trên window
 *   CustomEvent("hr-action", { detail: { action: "nav-set", target, source } })
 *   CustomEvent("hr-action", { detail: { action: "nav-arrive", target } })
 * (nav-set bị bỏ qua khi silent:true). Host KHÔNG phát lại 2 action này.
 *
 * Z-INDEX: overlay gốc z-index 21 (mũi tên/nhãn không che joystick/BÁN/
 * action bar), picker nằm trong cùng lớp nên dưới panel lớn của host
 * (street-world: panel 34, chat 32, topbar 30). Host muốn khác thì CSS
 * ghi đè .hr-nav-root { z-index: … }.
 */

const STYLE_ID = "hr-nav-guide-style";
const CSS = `
.hr-nav-root{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:21;
  font-family:inherit;-webkit-tap-highlight-color:transparent}
.hr-nav-root.hr-nav-fixed{position:fixed}
.hr-nav-arrow{position:absolute;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;
  display:flex;align-items:center;justify-content:center;pointer-events:none;
  font-size:30px;line-height:1;color:#ffe066;
  text-shadow:0 2px 0 #b3541e,0 0 10px rgba(0,0,0,.55),0 3px 8px rgba(0,0,0,.5);
  will-change:transform;transition:color .2s}
.hr-nav-arrow .hr-nav-glyph{display:block;animation:hr-nav-bob .9s ease-in-out infinite alternate}
@keyframes hr-nav-bob{from{transform:translateX(-2.5px) scale(1)}to{transform:translateX(3.5px) scale(1.12)}}
.hr-nav-label{position:absolute;left:0;top:0;transform:translate(-50%,-100%);
  max-width:min(72vw,300px);pointer-events:none;text-align:center;white-space:nowrap;
  overflow:hidden;text-overflow:ellipsis;
  background:rgba(28,20,12,.86);color:#fff;border:1.5px solid rgba(255,224,102,.85);
  border-radius:12px;padding:4px 11px;font-size:12.5px;font-weight:800;
  box-shadow:0 5px 16px rgba(0,0,0,.4);transition:background .2s,border-color .2s}
.hr-nav-label b{color:#ffe066}
.hr-nav-root.hr-nav-near .hr-nav-arrow{color:#5df08a;
  text-shadow:0 2px 0 #147a3e,0 0 12px rgba(46,230,107,.8),0 3px 8px rgba(0,0,0,.5)}
.hr-nav-root.hr-nav-near .hr-nav-arrow .hr-nav-glyph{animation-duration:.42s}
.hr-nav-root.hr-nav-near .hr-nav-label{background:rgba(16,84,44,.92);border-color:#5df08a}
.hr-nav-root.hr-nav-near .hr-nav-label b{color:#b8ffd0}
.hr-nav-btn{position:absolute;left:8px;top:calc(196px + env(safe-area-inset-top));
  width:46px;height:46px;border-radius:50%;pointer-events:auto;cursor:pointer;
  border:2px solid rgba(255,224,102,.85);background:rgba(28,20,12,.82);color:#fff;
  font-size:21px;display:flex;align-items:center;justify-content:center;
  box-shadow:0 5px 16px rgba(0,0,0,.4)}
.hr-nav-btn:active{transform:scale(.93)}
.hr-nav-btn .hr-nav-dot{position:absolute;top:-2px;right:-2px;width:13px;height:13px;
  border-radius:50%;background:#2ee66b;border:2px solid #fff;display:none}
.hr-nav-btn.hr-nav-has-target .hr-nav-dot{display:block}
.hr-nav-picker{position:absolute;left:50%;transform:translateX(-50%);
  bottom:calc(66px + env(safe-area-inset-bottom));width:min(430px,calc(100% - 14px));
  max-height:min(58vh,520px);display:flex;flex-direction:column;pointer-events:auto;
  background:#fff8ee;color:#3a2a1c;border:2px solid #f0dcc0;border-radius:20px;
  box-shadow:0 14px 40px rgba(0,0,0,.45);overflow:hidden}
.hr-nav-picker-head{display:flex;align-items:center;gap:8px;padding:12px 14px 8px}
.hr-nav-picker-head b{flex:1;font-size:15.5px;min-width:0}
.hr-nav-picker-head button{background:#f3e6d2;color:#6b4a26;border:0;border-radius:10px;
  padding:5px 11px;font-weight:900;cursor:pointer;font:inherit}
.hr-nav-search{margin:0 14px 8px;border:1.5px solid #ecd9ba;border-radius:12px;
  padding:9px 12px;font:inherit;font-size:13.5px;background:#fff;color:#3a2a1c}
.hr-nav-current{margin:0 14px 8px;background:#fff3d6;border:1.5px dashed #e8b64c;
  border-radius:12px;padding:8px 11px;font-size:12.5px;font-weight:800;
  display:flex;align-items:center;gap:8px}
.hr-nav-current span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hr-nav-current button{background:#e8322a;color:#fff;border:0;border-radius:10px;
  padding:6px 11px;font-weight:900;cursor:pointer;font:inherit;flex:0 0 auto}
.hr-nav-list{overflow-y:auto;padding:2px 10px 12px;display:flex;flex-direction:column;gap:6px}
.hr-nav-row{display:flex;align-items:center;gap:10px;text-align:left;width:100%;
  background:#fff;border:2px solid #f0dcc0;border-radius:14px;padding:9px 12px;
  font:inherit;cursor:pointer;color:#3a2a1c}
.hr-nav-row:active{transform:scale(.985)}
.hr-nav-row.hr-nav-active{border-color:#2ee66b;background:#eafff0}
.hr-nav-row .hr-nav-emoji{font-size:20px;flex:0 0 auto}
.hr-nav-row .hr-nav-name{flex:1;min-width:0;font-weight:900;font-size:13.5px;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hr-nav-row .hr-nav-name small{display:block;font-weight:700;font-size:11px;opacity:.68}
.hr-nav-row .hr-nav-dist{flex:0 0 auto;font-weight:900;font-size:12.5px;color:#e8572a;
  background:#fff0e4;border-radius:10px;padding:4px 9px;white-space:nowrap}
.hr-nav-empty{padding:16px;text-align:center;font-weight:800;opacity:.7;font-size:13px}
.hr-nav-section{font-weight:900;font-size:12.5px;color:#8a5a1e;padding:6px 4px 0}
.hr-nav-row .hr-nav-dir{flex:0 0 auto;width:26px;height:26px;border-radius:50%;
  background:#fff0e4;color:#e8572a;display:flex;align-items:center;justify-content:center;
  font-size:15px}
.hr-nav-row .hr-nav-dir i{font-style:normal;display:block}
.hr-nav-interact{position:absolute;left:0;top:0;transform:translate(-50%,0);
  pointer-events:auto;cursor:pointer;border:2px solid #8ff0dd;border-radius:20px;
  background:linear-gradient(160deg,#1a9e8f,#147a6e);color:#fff;font:inherit;
  font-weight:900;font-size:13.5px;padding:10px 18px;white-space:nowrap;
  box-shadow:0 6px 18px rgba(20,122,110,.55);animation:hr-nav-pulse .8s ease-in-out infinite alternate}
@keyframes hr-nav-pulse{from{scale:1}to{scale:1.06}}
.hr-nav-interact:active{transform:translate(-50%,0) scale(.95)}
.hr-nav-toast{position:absolute;left:50%;top:calc(58px + env(safe-area-inset-top));
  transform:translateX(-50%);max-width:calc(100% - 20px);pointer-events:none;
  background:rgba(16,84,44,.94);color:#fff;font-weight:900;font-size:13.5px;
  border-radius:14px;padding:9px 16px;box-shadow:0 8px 22px rgba(0,0,0,.4);text-align:center}
.hr-nav-hidden{display:none!important}
.hr-path-chip{position:fixed;left:50%;transform:translateX(-50%);
  bottom:calc(148px + env(safe-area-inset-bottom));z-index:22;pointer-events:none;
  background:rgba(28,20,12,.86);color:#fff;border:1.5px solid rgba(255,224,102,.85);
  border-radius:999px;padding:5px 13px;font-size:12.5px;font-weight:800;
  white-space:nowrap;max-width:92vw;overflow:hidden;text-overflow:ellipsis;
  box-shadow:0 5px 16px rgba(0,0,0,.4)}
.hr-path-chip b{color:#ffe066}
.hr-path-dot{position:fixed;left:0;top:0;width:11px;height:11px;margin:-5px 0 0 -5px;
  border-radius:50%;background:#ffe066;border:2px solid rgba(180,84,30,.9);
  pointer-events:none;z-index:20;box-shadow:0 2px 6px rgba(0,0,0,.45)}
.hr-path-dot.hr-path-final{width:16px;height:16px;margin:-8px 0 0 -8px;
  background:#2ee66b;border-color:#147a3e}
`;

const KIND_LABEL = {
  district: "Khu vực", gate: "Cột dịch chuyển", stall: "Sạp hàng", shop: "Cửa hàng",
  market: "Chợ / sàn giao dịch", house: "Nhà", questboard: "Bảng nhiệm vụ",
  square: "Quảng trường", event: "Sự kiện", npc: "Nhân vật", point: "Điểm trên bản đồ",
  place: "Địa điểm",
};
const KIND_EMOJI = {
  district: "🏙️", gate: "🌀", stall: "🏪", shop: "🧺", market: "📦", house: "🏠",
  questboard: "📜", square: "⛲", event: "🎪", npc: "🧑", point: "📍", place: "📍",
};

function ensureStyle() {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = CSS;
  document.head.appendChild(el);
}

/** "còn 8,5 m" / "còn 42 m" / "còn 1,2 km" — số kiểu Việt Nam. */
export function formatNavDistance(m) {
  if (!Number.isFinite(m)) return "";
  if (m >= 1000) return `còn ${(m / 1000).toFixed(1).replace(".", ",")} km`;
  if (m < 10) return `còn ${m.toFixed(1).replace(".", ",")} m`;
  return `còn ${Math.round(m)} m`;
}

const finite = (v) => typeof v === "number" && Number.isFinite(v);

// =====================================================================
// A* PATHFINDING (mapgame/pathfind-pro.js — window.PathPro, đội khác làm)
// Helper dùng chung cho index/city-pro/place: host chỉ cấp colliders sẵn
// có của trang + cách đặt moveTarget, helper lo tìm tuyến async, đi theo
// waypoint, chấm tuyến trên mặt đất, nhãn mét/ETA, hủy khi chạm joystick/
// phím (host tự null moveTarget khi input tay — walker phát hiện), tái
// tính khi đích người chơi di chuyển / kẹt / vật cản động thay đổi.
// PathPro chưa nạp được (404/chưa xong) -> fallback đi thẳng + ghi rõ
// "chim bay", KHÔNG phá trang. Có PathPro mà không có đường -> toast rõ.
// =====================================================================

/** isBlocked(x,z,r) từ danh sách collider {kind:"aabb"|"circle"} sẵn có
 *  của các trang (dist/world/collision.js + extra từng trang). */
export function collidersBlocked(getColliders) {
  return (x, z, r = 0.32) => {
    const list = typeof getColliders === "function" ? getColliders() : getColliders;
    if (!Array.isArray(list)) return false;
    for (const c of list) {
      if (!c) continue;
      if (c.kind === "aabb") {
        const nx = Math.max(c.minX, Math.min(x, c.maxX));
        const nz = Math.max(c.minZ, Math.min(z, c.maxZ));
        if ((x - nx) ** 2 + (z - nz) ** 2 < r * r) return true;
      } else if (finite(c.x) && finite(c.z)) {
        const rr = r + (finite(c.r) ? c.r : 0);
        if ((x - c.x) ** 2 + (z - c.z) ** 2 < rr * rr) return true;
      }
    }
    return false;
  };
}

function normalizePoints(points) {
  if (!Array.isArray(points)) return [];
  return points.map((p) => Array.isArray(p) ? { x: p[0], z: p[1] }
    : { x: p?.x, z: p?.z }).filter((p) => finite(p.x) && finite(p.z));
}
function polylineLength(from, points) {
  let len = 0, prev = from;
  for (const p of points) { len += Math.hypot(p.x - prev.x, p.z - prev.z); prev = p; }
  return len;
}
function normalizePathResult(res, from) {
  if (!res || typeof res !== "object") return { ok: false, points: [], reason: "empty" };
  const points = normalizePoints(res.points ?? res.path ?? res.waypoints);
  const ok = res.ok !== false && points.length > 0;
  return { ...res, ok, points,
    length: finite(res.length) ? res.length : polylineLength(from, points),
    reason: res.reason ?? (ok ? undefined : "no-path") };
}

/**
 * Bọc window.PathPro.createNav cho 1 trang. Nav được dựng lười và DỰNG LẠI
 * khi chữ ký collider đổi (đổi khu, sạp mới, vật Build Mode đặt/xóa…) vì
 * lưới A* có thể đã nướng sẵn lúc createNav — không tin isBlocked live.
 * opts: { minX,minZ,maxX,maxZ, cell?, radius?, getColliders | isBlocked,
 *         costAt?, portals? }
 */
export function createPathNav(opts = {}) {
  const isBlocked = typeof opts.isBlocked === "function" ? opts.isBlocked
    : collidersBlocked(opts.getColliders);
  let nav = null, sig = "", dynamic = [], version = 0, lastError = null;
  let distCache = null; // {key, at, value}
  const colliderSig = () => {
    const list = typeof opts.getColliders === "function" ? opts.getColliders() : null;
    if (!Array.isArray(list)) return "static";
    let h = list.length * 7919;
    for (const c of list) {
      if (!c) continue;
      const a = Math.round((c.minX ?? c.x ?? 0) * 20), b = Math.round((c.minZ ?? c.z ?? 0) * 20);
      const d = Math.round((c.maxX ?? c.r ?? 0) * 20), e = Math.round((c.maxZ ?? 0) * 20);
      h = ((h * 31 + a) * 31 + b) | 0; h = ((h * 31 + d) * 31 + e) | 0;
    }
    return `${list.length}:${h}`;
  };
  const dynamicSig = () => dynamic.map((d) =>
    `${Math.round(d.x * 10)},${Math.round(d.z * 10)},${Math.round((d.r ?? 0) * 10)}`).join(";");
  function ensure() {
    if (typeof window === "undefined" || !window.PathPro?.createNav) return null;
    const s = `${colliderSig()}|${dynamicSig()}`;
    if (nav && s === sig) return nav;
    try {
      nav = window.PathPro.createNav({
        minX: opts.minX, minZ: opts.minZ, maxX: opts.maxX, maxZ: opts.maxZ,
        cell: opts.cell ?? 0.5, isBlocked, costAt: opts.costAt,
        portals: opts.portals, radius: opts.radius ?? 0.32,
      });
      sig = s; version++; distCache = null; lastError = null;
      if (dynamic.length) try { nav.setDynamicObstacles?.(dynamic); } catch { /* API phụ */ }
    } catch (e) { lastError = e; nav = null; }
    return nav;
  }
  function findPath(from, to, o = {}) {
    const n = ensure();
    if (!n) return { ok: false, points: [], length: 0, reason: "no-pathpro" };
    try { return normalizePathResult(n.findPath(from, to, { smooth: true, ...o }), from); }
    catch (e) { lastError = e; return { ok: false, points: [], length: 0, reason: "error" }; }
  }
  async function findPathAsync(from, to, o = {}) {
    const n = ensure();
    if (!n) return { ok: false, points: [], length: 0, reason: "no-pathpro" };
    if (typeof n.findPathAsync === "function") {
      try {
        const res = await Promise.race([
          Promise.resolve(n.findPathAsync(from, to, { smooth: true, ...o })),
          new Promise((r) => setTimeout(() => r("__timeout"), 1500)),
        ]);
        if (res && res !== "__timeout" && typeof res === "object")
          return normalizePathResult(res, from);
      } catch (e) { lastError = e; /* rơi xuống sync */ }
    }
    // Nhường 1 nhịp cho khung hình vẽ trước khi tính sync (lưới nhỏ).
    await new Promise((r) => setTimeout(r, 0));
    return findPath(from, to, o);
  }
  /** Đích tới được gần nhất theo đường. Trả {target,length,points,raw} hoặc
   *  null nếu API không diễn giải được (host tự tính từng đích). */
  function nearestTarget(from, targets, o = {}) {
    const n = ensure();
    if (!n || typeof n.nearestTarget !== "function" || !targets?.length) return null;
    try {
      const raw = n.nearestTarget(from, targets, o);
      if (!raw || typeof raw !== "object") return null;
      let target = raw.target ?? raw.item ?? raw.dest ?? null;
      if (!target && Number.isInteger(raw.index)) target = targets[raw.index];
      if (!target && raw.id != null) target = targets.find((t) => String(t.id) === String(raw.id));
      if (!target && finite(raw.x) && finite(raw.z))
        target = targets.find((t) => Math.hypot(t.x - raw.x, t.z - raw.z) < 0.01) ?? null;
      if (!target) return null;
      const points = normalizePoints(raw.path?.points ?? raw.points ?? raw.path);
      return { target, raw, points,
        length: finite(raw.path?.length) ? raw.path.length
          : finite(raw.length) ? raw.length
          : points.length ? polylineLength(from, points)
          : Math.hypot(target.x - from.x, target.z - from.z) };
    } catch (e) { lastError = e; return null; }
  }
  /** Mét theo tuyến (cache theo ô 1m + version collider) cho nhãn nav. */
  function routeDistance(from, to) {
    if (!ensure()) return null;
    const key = `${version}|${Math.round(from.x)},${Math.round(from.z)}|` +
      `${Math.round(to.x * 2)},${Math.round(to.z * 2)}`;
    if (distCache?.key === key && Date.now() - distCache.at < 4000) return distCache.value;
    const r = findPath(from, to);
    const value = r.ok ? { ok: true, meters: r.length, points: r.points }
      : { ok: false, meters: null, reason: r.reason };
    distCache = { key, at: Date.now(), value };
    return value;
  }
  return {
    ensure, findPath, findPathAsync, nearestTarget, routeDistance, isBlocked,
    ready: () => Boolean(ensure()),
    version: () => version,
    lastError: () => lastError,
    invalidate() { sig = ""; version++; distCache = null; },
    setDynamicObstacles(list) {
      dynamic = (Array.isArray(list) ? list : [])
        .filter((d) => d && finite(d.x) && finite(d.z))
        .map((d) => ({ x: d.x, z: d.z, r: finite(d.r) ? d.r : 0.42, label: d.label }));
      // Chữ ký đổi -> ensure() dựng lại nav + forward setDynamicObstacles.
      try { ensure(); } catch { /* bỏ qua */ }
    },
  };
}

/**
 * Auto-walk theo tuyến A*: host cấp getPos/setTarget/getTarget (moveTarget
 * sẵn có của trang), walker đặt từng waypoint, vẽ chấm tuyến + chip
 * "còn X m · ~Ys", hủy khi host null moveTarget do input tay/joystick,
 * tái tính khi đích di động (follow) dời xa hoặc nhân vật kẹt.
 * opts: { getPos, setTarget(p|null), getTarget, pathNav, toast?, speed?,
 *         screenOf?(x,y,z)->{x,y}px, canWalk?()->bool,
 *         watchExternal? (click mặt đất của host đặt moveTarget thẳng ->
 *         walker nhận làm đích và reroute A*) }
 */
export function createAutoWalker(opts = {}) {
  ensureStyle();
  const getPos = opts.getPos, setTarget = opts.setTarget, getTarget = opts.getTarget;
  const pathNav = opts.pathNav ?? null;
  const speed = finite(opts.speed) && opts.speed > 0 ? opts.speed : 3.6;
  const toast = typeof opts.toast === "function" ? opts.toast : () => {};
  let route = null, token = 0, destroyed = false, frame = 0, rafId = 0;
  let chip = null, dots = [];
  if (typeof document !== "undefined") {
    chip = document.createElement("div");
    chip.className = "hr-path-chip hr-nav-hidden";
    document.body.appendChild(chip);
    for (let i = 0; i < 36; i++) {
      const d = document.createElement("div");
      d.className = "hr-path-dot hr-nav-hidden";
      document.body.appendChild(d);
      dots.push(d);
    }
  }
  const hideFx = () => {
    chip?.classList.add("hr-nav-hidden");
    for (const d of dots) d.classList.add("hr-nav-hidden");
  };
  const remaining = () => {
    if (!route) return 0;
    const pos = getPos?.(); if (!pos) return route.length ?? 0;
    return polylineLength(pos, route.points.slice(route.idx));
  };
  function clearRoute() { route = null; hideFx(); }
  function cancel(reason = "cancel", stop = true) {
    token++;
    if (route && stop) { try { setTarget?.(null); } catch { /* bỏ qua */ } }
    clearRoute();
    return reason;
  }
  async function plan(dest, wopts, myToken, isReplan) {
    const pos = getPos?.();
    if (!pos) return;
    route.planning = true;
    const avoid = route.stuckAvoid; route.stuckAvoid = null;
    const res = pathNav ? await pathNav.findPathAsync(pos, dest,
      { allowPartial: true, ...(avoid ? { dynamic: [avoid] } : {}) })
      : { ok: false, points: [], reason: "no-pathpro" };
    if (destroyed || myToken !== token || !route) return;
    route.planning = false;
    route.lastPlanAt = Date.now();
    if (!res.ok && res.reason !== "no-pathpro") {
      // Có A* mà không có đường: báo rõ, không đi thẳng vào vật cản/đứng im.
      const label = route.label;
      const partial = res.points?.length > 1 ? res.points : null;
      if (!partial) {
        const onFail = route.onFail;
        clearRoute();
        try { setTarget?.(null); } catch { /* bỏ qua */ }
        toast(`🚧 Không có đường tới ${label} — thử điểm khác nhé!`, 4200);
        try { onFail?.(res); } catch { /* bỏ qua */ }
        return;
      }
      route.points = partial; route.idx = 0; route.partial = true;
      toast(`🚧 Chỉ đi được một đoạn tới gần ${label} thôi!`, 4200);
    } else if (!res.ok) {
      route.points = [{ x: dest.x, z: dest.z }]; route.idx = 0;
      route.fallback = true; // chưa có PathPro: đi thẳng như cũ, ghi rõ
    } else {
      route.points = res.points.slice(); route.idx = 0; route.fallback = false;
      route.length = res.length;
      // Nối điểm đích thật nếu tuyến dừng ở ô kề và điểm đích không bị chặn.
      const last = route.points[route.points.length - 1];
      if (last && Math.hypot(dest.x - last.x, dest.z - last.z) > 0.25 &&
          Math.hypot(dest.x - last.x, dest.z - last.z) < 2.2 &&
          !pathNav?.isBlocked?.(dest.x, dest.z, 0.32))
        route.points.push({ x: dest.x, z: dest.z });
    }
    // Bỏ waypoint đã ở sát chân.
    const p2 = getPos();
    while (route.idx < route.points.length - 1 &&
           Math.hypot(route.points[route.idx].x - p2.x, route.points[route.idx].z - p2.z) < 0.45)
      route.idx++;
    route.bestDist = Infinity; route.bestAt = Date.now();
    route.nullSince = 0;
    const wp = route.points[route.idx];
    if (wp) { try { setTarget?.({ x: wp.x, z: wp.z }); } catch { /* bỏ qua */ } }
    if (!isReplan && wopts.announce !== false) {
      const m = Math.round(remaining());
      if (m >= 4) toast(route.fallback
        ? `🧭 Đi tới ${route.label} · còn ${m} m (chim bay — chưa có A*)`
        : `🧭 Đi tới ${route.label} · tuyến ${m} m · ~${Math.max(1, Math.round(m / speed))}s`, 3200);
    }
  }
  function walkTo(dest, wopts = {}) {
    if (destroyed || !dest || !finite(dest.x) || !finite(dest.z)) return false;
    if (opts.canWalk && !opts.canWalk()) return false;
    const myToken = ++token;
    const prevTarget = (() => { try { return getTarget?.() ?? null; } catch { return null; } })();
    route = { dest: { x: dest.x, z: dest.z }, prevTarget, label: wopts.label ?? dest.name ?? "điểm đến",
      points: [], idx: 0, length: 0, follow: wopts.follow ?? null,
      onArrive: wopts.onArrive ?? null, onFail: wopts.onFail ?? null,
      arriveRadius: finite(wopts.arriveRadius) ? wopts.arriveRadius : 0.4,
      replans: 0, planning: true, fallback: false, partial: false,
      lastPlanAt: 0, bestDist: Infinity, bestAt: Date.now(), nullSince: 0,
      external: Boolean(wopts.external) };
    void plan(route.dest, wopts, myToken, false);
    return true;
  }
  function replan(reason) {
    if (!route || route.planning) return;
    if (reason === "stuck") {
      // Vật chắn không có trong colliders (NPC/khách đứng chặn): đặt vật cản
      // tạm phía trước để tuyến mới vòng qua thay vì tính lại cùng đường.
      const pos = getPos?.(), wp = route.points[route.idx];
      if (pos && wp) {
        const dx = wp.x - pos.x, dz = wp.z - pos.z, len = Math.hypot(dx, dz) || 1;
        route.stuckAvoid = { x: pos.x + (dx / len) * 1.1, z: pos.z + (dz / len) * 1.1, r: 0.55 };
      }
    }
    if (route.replans >= 6 && reason === "stuck") {
      const label = route.label, onFail = route.onFail;
      clearRoute();
      try { setTarget?.(null); } catch { /* bỏ qua */ }
      toast(`🚧 Kẹt đường tới ${label} — chạm joystick để tự đi nhé!`, 4200);
      try { onFail?.({ ok: false, reason: "stuck" }); } catch { /* bỏ qua */ }
      return;
    }
    route.replans++;
    try { route.prevTarget = getTarget?.() ?? null; } catch { route.prevTarget = null; }
    const myToken = ++token;
    void plan(route.dest, { announce: false }, myToken, true);
  }
  function renderFx() {
    if (!route || route.planning || !route.points.length) { hideFx(); return; }
    const rem = remaining();
    if (chip) {
      const eta = Math.max(1, Math.round(rem / speed));
      const etaText = eta >= 60 ? `${Math.floor(eta / 60)}p${String(eta % 60).padStart(2, "0")}s` : `${eta}s`;
      const text = `🧭 ${route.label} · còn ${rem < 10 ? rem.toFixed(1).replace(".", ",") : Math.round(rem)} m · ~${etaText}` +
        (route.fallback ? " (chim bay)" : route.partial ? " (đoạn gần nhất)" : "");
      if (chip.textContent !== text) chip.textContent = text;
      chip.classList.remove("hr-nav-hidden");
    }
    if (typeof opts.screenOf !== "function") return;
    // Chấm dọc tuyến còn lại mỗi ~1,2m (tối đa số chấm có sẵn).
    const pos = getPos?.(); if (!pos) return;
    const pts = [pos, ...route.points.slice(route.idx)];
    let shown = 0, carry = 0.7;
    for (let i = 1; i < pts.length && shown < dots.length; i++) {
      let ax = pts[i - 1].x, az = pts[i - 1].z;
      const bx = pts[i].x, bz = pts[i].z;
      let seg = Math.hypot(bx - ax, bz - az);
      while (seg >= carry && shown < dots.length) {
        const t = seg > 0 ? carry / seg : 0;
        ax += (bx - ax) * t; az += (bz - az) * t;
        seg = Math.hypot(bx - ax, bz - az);
        const s = (() => { try { return opts.screenOf(ax, 0.06, az); } catch { return null; } })();
        const dot = dots[shown++];
        if (s && finite(s.x) && finite(s.y) &&
            s.x > -30 && s.y > -30 && s.x < innerWidth + 30 && s.y < innerHeight + 30) {
          dot.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`;
          dot.classList.remove("hr-nav-hidden");
          dot.classList.toggle("hr-path-final", i === pts.length - 1 && seg < 1.2);
        } else dot.classList.add("hr-nav-hidden");
        carry = 1.2;
      }
      carry -= seg;
    }
    for (; shown < dots.length; shown++) dots[shown].classList.add("hr-nav-hidden");
  }
  function tick() {
    if (destroyed) return;
    frame++;
    const pos = getPos?.();
    // Click/chạm mặt đất của host: moveTarget bị đặt thẳng tới đích cuối
    // (không phải waypoint của walker) -> nhận làm đích, reroute A*.
    if (opts.watchExternal && frame % 4 === 0 && pos &&
        (!opts.canWalk || opts.canWalk())) {
      const cur = (() => { try { return getTarget?.(); } catch { return null; } })();
      if (cur && finite(cur.x) && finite(cur.z)) {
        const wp = route?.points?.[route.idx];
        const isOurs = route && !route.planning && wp &&
          Math.hypot(cur.x - wp.x, cur.z - wp.z) < 0.08;
        const isDest = route && Math.hypot(cur.x - route.dest.x, cur.z - route.dest.z) < 0.08;
        // Đang tính tuyến: moveTarget cũ (waypoint tuyến trước) chưa bị thay
        // — không nhận nhầm nó làm đích mới; click thật mới thì khác prevTarget.
        const isStale = route?.planning && (
          (route.prevTarget &&
            Math.hypot(cur.x - route.prevTarget.x, cur.z - route.prevTarget.z) < 0.08) ||
          // Đang tái tính (kẹt/đích dời): moveTarget vẫn là waypoint hiện tại
          // của tuyến cũ — tuyệt đối không nhận nó làm đích mới.
          (wp && Math.hypot(cur.x - wp.x, cur.z - wp.z) < 0.08));
        if (!isOurs && !isDest && !isStale && Math.hypot(cur.x - pos.x, cur.z - pos.z) > 0.35)
          walkTo({ x: cur.x, z: cur.z }, { label: "điểm đã chạm", external: true, announce: false });
      }
    }
    if (!route || !pos) return;
    if (route.planning) return;
    // Đích di động (người chơi): dời xa điểm đã tính -> tái tính tuyến.
    if (route.follow) {
      let fp = null;
      try { fp = route.follow(); } catch { /* bỏ qua */ }
      if (fp && finite(fp.x) && finite(fp.z)) {
        const moved = Math.hypot(fp.x - route.dest.x, fp.z - route.dest.z);
        route.dest = { x: fp.x, z: fp.z };
        if (route.followWait) {
          // Đã tới gần người chơi: đứng chờ, họ đi xa lại thì bám tiếp.
          if (Math.hypot(fp.x - pos.x, fp.z - pos.z) > route.arriveRadius + 1.2 &&
              Date.now() - route.lastPlanAt > 800) { route.followWait = false; replan("follow"); }
          else hideFx();
          return;
        }
        if (moved > 2.2 && Date.now() - route.lastPlanAt > 1200) { replan("follow"); return; }
      }
    }
    const wp = route.points[route.idx];
    if (!wp) { clearRoute(); return; }
    const dWp = Math.hypot(wp.x - pos.x, wp.z - pos.z);
    const isFinal = route.idx >= route.points.length - 1;
    if (dWp < (isFinal ? route.arriveRadius : 0.5)) {
      if (isFinal) {
        if (route.follow && Math.hypot(route.dest.x - pos.x, route.dest.z - pos.z) > route.arriveRadius + 0.6) {
          replan("follow"); return;
        }
        const onArrive = route.onArrive, wasExternal = route.external;
        if (route.follow) {
          // Đích người chơi: không hủy tuyến, chờ họ di chuyển rồi bám tiếp.
          route.followWait = true; route.points = [{ ...route.dest }]; route.idx = 0;
          hideFx();
          try { setTarget?.(null); } catch { /* bỏ qua */ }
          try { onArrive?.(); } catch { /* bỏ qua */ }
          return;
        }
        clearRoute();
        try { setTarget?.(null); } catch { /* bỏ qua */ }
        try { onArrive?.(); } catch { /* bỏ qua */ }
        // Host có tương tác chờ tại điểm click (index pendingInteract):
        // walker tới đích thì host tự kích hoạt, không để mất tương tác.
        if (wasExternal) try { opts.onExternalArrive?.(); } catch { /* bỏ qua */ }
        return;
      }
      route.idx++; route.bestDist = Infinity; route.bestAt = Date.now(); route.nullSince = 0;
      const next = route.points[route.idx];
      try { setTarget?.({ x: next.x, z: next.z }); } catch { /* bỏ qua */ }
      return;
    }
    // Host null moveTarget khi input tay (joystick/phím) hoặc click người
    // khác: không phải tới waypoint (đã xét ở trên) -> hủy auto-walk.
    const cur = (() => { try { return getTarget?.(); } catch { return undefined; } })();
    if (cur === null) {
      if (!route.nullSince) route.nullSince = Date.now();
      else if (Date.now() - route.nullSince > 280) { cancel("manual", false); return; }
    } else route.nullSince = 0;
    // Kẹt: 3s không tiến gần waypoint hơn -> tái tính (tối đa 3 lần).
    if (dWp < route.bestDist - 0.15) { route.bestDist = dWp; route.bestAt = Date.now(); }
    else if (Date.now() - route.bestAt > 4000) { replan("stuck"); return; }
    renderFx();
  }
  const loop = () => { if (destroyed) return; tick(); rafId = requestAnimationFrame(loop); };
  if (typeof requestAnimationFrame === "function") rafId = requestAnimationFrame(loop);
  // Dự phòng khi rAF bị throttle (tab nền/headless): tick vẫn chạy 8 lần/s
  // để advance waypoint/hủy/tái tính không phụ thuộc khung hình vẽ.
  const timerId = typeof setInterval === "function" ? setInterval(tick, 120) : 0;
  return {
    walkTo, cancel, replan: () => replan("manual-replan"),
    active: () => Boolean(route),
    remaining,
    nextWaypoint: () => route?.points?.[route.idx] ? { ...route.points[route.idx] } : null,
    state: () => route ? { active: true, label: route.label, dest: { ...route.dest },
      points: route.points.map((p) => ({ ...p })), idx: route.idx,
      length: route.length, remaining: remaining(), fallback: route.fallback,
      partial: route.partial, planning: route.planning,
      etaSec: Math.round(remaining() / speed) } : { active: false },
    destroy() {
      destroyed = true; token++;
      if (rafId) cancelAnimationFrame(rafId);
      if (timerId) clearInterval(timerId);
      chip?.remove(); for (const d of dots) d.remove();
      route = null;
    },
  };
}
function normalizeTarget(t) {
  if (!t || !finite(t.x) || !finite(t.z)) return null;
  return {
    id: String(t.id ?? t.name ?? `${t.x},${t.z}`),
    name: String(t.name ?? t.id ?? "Điểm đến"),
    x: t.x, z: t.z,
    kind: String(t.kind ?? "point"),
    ...(t.emoji ? { emoji: String(t.emoji) } : {}),
    ...(t.playerId != null ? { playerId: String(t.playerId) } : {}),
    ...(finite(t.level) ? { level: t.level } : {}),
    ...(t.area ? { area: String(t.area) } : {}),
  };
}

export function createNavGuide(opts = {}) {
  ensureStyle();
  const getPlayerPos = typeof opts.getPlayerPos === "function" ? opts.getPlayerPos : () => ({ x: 0, z: 0 });
  const arriveRadius = finite(opts.arriveRadius) && opts.arriveRadius > 0 ? opts.arriveRadius : 2.5;
  const playerInteractRadius = finite(opts.playerInteractRadius) && opts.playerInteractRadius > 0
    ? opts.playerInteractRadius : 3;
  const nearRadius = finite(opts.nearRadius) && opts.nearRadius > arriveRadius ? opts.nearRadius : 10;
  const container = opts.container && opts.container.appendChild ? opts.container : document.body;

  const root = document.createElement("div");
  root.className = "hr-nav-root" + (container === document.body ? " hr-nav-fixed" : "");
  root.setAttribute("aria-hidden", "false");

  const label = document.createElement("div");
  label.className = "hr-nav-label hr-nav-hidden";
  const arrow = document.createElement("div");
  arrow.className = "hr-nav-arrow hr-nav-hidden";
  const glyph = document.createElement("span");
  glyph.className = "hr-nav-glyph";
  glyph.textContent = "➤"; // glyph chỉ sang phải = góc 0 theo quy ước trên
  arrow.appendChild(glyph);

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "hr-nav-btn";
  btn.title = "Chỉ đường — chọn đích nhanh";
  btn.setAttribute("aria-label", "Chỉ đường — chọn đích nhanh");
  btn.innerHTML = "🧭<i class=\"hr-nav-dot\"></i>";
  if (opts.showButton === false) btn.classList.add("hr-nav-hidden");

  const picker = document.createElement("div");
  picker.className = "hr-nav-picker hr-nav-hidden";
  picker.setAttribute("role", "dialog");
  picker.setAttribute("aria-label", "Chọn đích chỉ đường");

  const interactBtn = document.createElement("button");
  interactBtn.type = "button";
  interactBtn.className = "hr-nav-interact hr-nav-hidden";
  interactBtn.textContent = "✋ Tương tác";

  const toastEl = document.createElement("div");
  toastEl.className = "hr-nav-toast hr-nav-hidden";

  root.append(label, arrow, interactBtn, btn, picker, toastEl);
  container.appendChild(root);

  let target = null;
  let destinations = [];
  let players = new Map(); // id -> {id,name,level,area,x,z,blocked,hidden}
  let playerArriveArmed = true;
  let pickerFilter = "";
  let destroyed = false;
  let rafId = 0;
  let toastTimer = 0;
  let lastLabelText = "";

  const emit = (detail) => {
    try { window.dispatchEvent(new CustomEvent("hr-action", { detail })); } catch { /* môi trường lạ */ }
  };
  const showToast = (text) => {
    if (typeof opts.toast === "function") { opts.toast(text, 4200); return; }
    toastEl.textContent = text;
    toastEl.classList.remove("hr-nav-hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hr-nav-hidden"), 3600);
  };
  const playerPos = () => {
    try {
      const p = getPlayerPos();
      return p && finite(p.x) && finite(p.z) ? p : null;
    } catch { return null; }
  };
  const distanceTo = (t, p) => Math.hypot(t.x - p.x, t.z - p.z);
  const routeSpeed = finite(opts.routeSpeed) && opts.routeSpeed > 0 ? opts.routeSpeed : 3.6;
  // Mét theo tuyến A* nếu host cấp; null -> chim bay (ghi rõ ở nhãn).
  const routeInfo = (t, p) => {
    if (typeof opts.getRouteDistance !== "function") return null;
    try {
      const r = opts.getRouteDistance({ ...t }, { ...p });
      if (r == null) return null;
      if (typeof r === "number" && finite(r)) return { ok: true, meters: r };
      return typeof r === "object" ? r : null;
    } catch { return null; }
  };
  const etaText = (meters, r) => {
    const eta = finite(r?.etaSec) ? r.etaSec : meters / routeSpeed;
    if (!finite(eta) || eta < 4) return "";
    const s = Math.round(eta);
    return s >= 60 ? ` · ~${Math.floor(s / 60)}p${String(s % 60).padStart(2, "0")}s` : ` · ~${s}s`;
  };
  // "còn X m · ~Ys" theo tuyến; "🚧 không có đường"; fallback chim bay rõ.
  const distText = (t, p) => {
    const crow = distanceTo(t, p);
    const r = routeInfo(t, p);
    if (r && r.ok === false && r.reason && r.reason !== "no-pathpro")
      return "🚧 không có đường";
    if (r && r.ok && finite(r.meters))
      return formatNavDistance(r.meters) + etaText(r.meters, r) +
        (r.fallback ? " (chim bay)" : "");
    return `${formatNavDistance(crow)} (chim bay)`;
  };
  const sortMeters = (t, p) => {
    const r = routeInfo(t, p);
    return r && r.ok && finite(r.meters) ? r.meters : distanceTo(t, p);
  };
  // Góc màn hình: host cấp getScreenDir, không thì +x=phải, +z=xuống.
  function screenAngle(dx, dz) {
    if (typeof opts.getScreenDir === "function") {
      try {
        const a = opts.getScreenDir(dx, dz);
        if (finite(a)) return a;
      } catch { /* giữ góc mặc định */ }
    }
    return Math.atan2(dz, dx);
  }

  function renderChrome() {
    const has = !!target;
    btn.classList.toggle("hr-nav-has-target", has);
    if (!has) {
      arrow.classList.add("hr-nav-hidden");
      label.classList.add("hr-nav-hidden");
      interactBtn.classList.add("hr-nav-hidden");
      root.classList.remove("hr-nav-near");
      lastLabelText = "";
    }
  }

  const followPlayerId = (t) => !t ? null
    : t.playerId ?? (t.kind === "player" ? String(t.id).replace(/^player:/, "") : null);

  function setTarget(t, meta = {}) {
    const next = normalizeTarget(t);
    if (!next || destroyed) return null;
    // Riêng tư: không điều hướng tới người đang ẩn/chặn (nếu host đã cấp
    // danh sách người chơi và họ nằm trong đó với cờ hidden/blocked).
    const pid = followPlayerId(next);
    if (pid != null) {
      const known = players.get(String(pid));
      if (known && (known.hidden || known.blocked)) {
        showToast(`🚫 Không chỉ đường tới ${known.name} được (đang ẩn/chặn).`);
        return null;
      }
      if (known) { next.x = known.x; next.z = known.z; next.name = known.name; }
      next.playerId = String(pid);
    }
    target = next;
    playerArriveArmed = true;
    renderChrome();
    const source = meta.source ?? "api";
    if (!meta.silent) emit({ action: "nav-set", target: { ...target }, source });
    try { opts.onSetTarget?.({ ...target }, { ...meta, source }); } catch { /* host lỗi không chặn nav */ }
    update();
    return { ...target };
  }

  function clearTarget(meta = {}) {
    if (!target) { renderChrome(); return null; }
    const prev = target;
    target = null;
    renderChrome();
    try { opts.onClearTarget?.({ ...prev }, { ...meta, source: meta.source ?? "api" }); } catch { /* bỏ qua */ }
    return { ...prev };
  }

  function arrive(dist) {
    const arrived = target;
    target = null;
    renderChrome();
    showToast(`✅ Đã tới ${arrived.name}`);
    emit({ action: "nav-arrive", target: { ...arrived }, distance: +dist.toFixed(2) });
    // onArrive chạy sau khi đã xóa đích: host đặt đích tiếp theo ngay trong
    // callback (vd gợi ý khu chưa khám phá kế tiếp) sẽ không bị xóa đè.
    try { opts.onArrive?.({ ...arrived }); } catch { /* bỏ qua */ }
  }

  function update() {
    if (destroyed || !target) return;
    const p = playerPos();
    if (!p) return;
    // Đích người chơi: kéo vị trí sống mới nhất từ setPlayers mỗi frame.
    const pid = followPlayerId(target);
    if (pid != null) {
      const live = players.get(String(pid));
      if (live && !live.hidden && !live.blocked) {
        target.x = live.x; target.z = live.z; target.name = live.name;
        if (finite(live.level)) target.level = live.level;
        if (live.area) target.area = live.area;
      }
    }
    const dx = target.x - p.x, dz = target.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (pid == null && dist <= arriveRadius) { arrive(dist); return; }
    if (pid != null) {
      // Tới gần người chơi: KHÔNG hủy đích (họ còn di chuyển), hiện nút
      // Tương tác; nav-arrive phát 1 lần mỗi lượt tiếp cận.
      if (dist <= playerInteractRadius && playerArriveArmed) {
        playerArriveArmed = false;
        emit({ action: "nav-arrive", target: { ...target }, distance: +dist.toFixed(2) });
      } else if (dist > playerInteractRadius * 2) playerArriveArmed = true;
    }

    // Mũi tên theo waypoint A* kế tiếp (né vật cản) nếu host cấp.
    let adx = dx, adz = dz;
    if (typeof opts.getNextWaypoint === "function") {
      try {
        const wp = opts.getNextWaypoint({ ...target }, { ...p });
        if (wp && finite(wp.x) && finite(wp.z) &&
            Math.hypot(wp.x - p.x, wp.z - p.z) > 0.3) { adx = wp.x - p.x; adz = wp.z - p.z; }
      } catch { /* giữ hướng thẳng */ }
    }
    const angle = screenAngle(adx, adz);
    // Neo quanh nhân vật: host cấp toạ độ px, không thì giữa màn hình hơi cao.
    let anchor = null;
    if (typeof opts.getPlayerScreenPos === "function") {
      try {
        const s = opts.getPlayerScreenPos();
        if (s && finite(s.x) && finite(s.y)) anchor = s;
      } catch { /* fallback dưới */ }
    }
    const w = root.clientWidth || window.innerWidth || 360;
    const h = root.clientHeight || window.innerHeight || 640;
    if (!anchor) anchor = { x: w / 2, y: h * 0.44 };
    const ax = Math.max(30, Math.min(w - 30, anchor.x));
    const ay = Math.max(64, Math.min(h - 30, anchor.y));

    // Mũi tên nằm trên vòng quanh nhân vật (không che thân), nhãn trên đầu.
    const ring = Math.max(42, Math.min(58, Math.min(w, h) * 0.14));
    const arrowX = ax + Math.cos(angle) * ring;
    const arrowY = ay + Math.sin(angle) * ring;
    arrow.classList.remove("hr-nav-hidden");
    arrow.style.transform =
      `translate(${arrowX.toFixed(1)}px, ${arrowY.toFixed(1)}px) rotate(${angle.toFixed(3)}rad)`;
    label.classList.remove("hr-nav-hidden");
    // Kẹp nhãn trong màn hình (tên đích dài không tràn mép phải/trái).
    const halfLabel = Math.min((label.offsetWidth || 160) / 2 + 4, w / 2 - 4);
    const labelX = Math.max(halfLabel, Math.min(w - halfLabel, ax));
    label.style.left = `${labelX.toFixed(1)}px`;
    label.style.top = `${Math.max(56, ay - ring - 14).toFixed(1)}px`;
    const emoji = target.emoji ?? KIND_EMOJI[target.kind] ?? "📍";
    const dText = distText(target, p);
    const text = `${emoji} ${target.name} · ${dText}`;
    if (text !== lastLabelText) {
      lastLabelText = text;
      label.textContent = "";
      const nameEl = document.createElement("span");
      nameEl.textContent = `${emoji} ${target.name} · `;
      const distEl = document.createElement("b");
      distEl.textContent = dText;
      label.append(nameEl, distEl);
    }
    root.classList.toggle("hr-nav-near", dist < nearRadius || (pid != null && dist <= playerInteractRadius));
    if (pid != null && dist <= playerInteractRadius) {
      interactBtn.textContent = `✋ Tương tác ${target.name}`;
      interactBtn.classList.remove("hr-nav-hidden");
      interactBtn.style.left = `${ax.toFixed(1)}px`;
      interactBtn.style.top = `${Math.min(h - 118, ay + ring + 16).toFixed(1)}px`;
    } else {
      interactBtn.classList.add("hr-nav-hidden");
    }
  }
  interactBtn.onclick = () => {
    const pid = followPlayerId(target);
    if (pid == null || !target) return;
    const detail = { id: String(pid), name: target.name };
    try { window.dispatchEvent(new CustomEvent("hr-player-interact", { detail })); } catch { /* bỏ qua */ }
    emit({ action: "interact", kind: "player", ...detail, x: target.x, z: target.z });
  };

  // ---- Bảng đích nhanh ----
  function closePicker() { picker.classList.add("hr-nav-hidden"); }
  function renderPicker(filter = pickerFilter) {
    pickerFilter = filter;
    const p = playerPos() ?? { x: 0, z: 0 };
    const q = filter.trim().toLowerCase();
    // Người chơi gần: ẩn hidden/blocked (riêng tư), sắp gần -> xa.
    const playerRows = [...players.values()]
      .filter((pl) => !pl.hidden && !pl.blocked)
      .map((pl) => ({ pl, dist: sortMeters(pl, p) }))
      .filter(({ pl }) => !q || pl.name.toLowerCase().includes(q) ||
        (pl.area ?? "").toLowerCase().includes(q))
      .sort((a, b) => a.dist - b.dist);
    const rows = destinations
      .map((d) => ({ d, dist: sortMeters(d, p) }))
      .filter(({ d }) => !q || d.name.toLowerCase().includes(q) ||
        (KIND_LABEL[d.kind] ?? d.kind).toLowerCase().includes(q))
      .sort((a, b) => a.dist - b.dist);

    picker.textContent = "";
    const head = document.createElement("div");
    head.className = "hr-nav-picker-head";
    const title = document.createElement("b");
    title.textContent = "🧭 Chỉ đường tới đâu?";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "✕";
    closeBtn.setAttribute("aria-label", "Đóng bảng chỉ đường");
    closeBtn.onclick = closePicker;
    head.append(title, closeBtn);
    picker.appendChild(head);

    if (target) {
      const cur = document.createElement("div");
      cur.className = "hr-nav-current";
      const curText = document.createElement("span");
      curText.textContent = `🎯 Đang chỉ đường: ${target.name} · ${distText(target, p)}`;
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.textContent = "Hủy mục tiêu";
      cancelBtn.onclick = () => { clearTarget({ source: "picker-cancel" }); closePicker(); };
      cur.append(curText, cancelBtn);
      picker.appendChild(cur);
    }

    const search = document.createElement("input");
    search.className = "hr-nav-search";
    search.type = "search";
    search.placeholder = "Tìm người chơi, sạp, khu, điểm đến…";
    search.value = filter;
    search.setAttribute("aria-label", "Tìm đích đến");
    search.oninput = () => {
      const v = search.value;
      renderPicker(v);
      const again = picker.querySelector(".hr-nav-search");
      if (again) { again.focus(); again.setSelectionRange(v.length, v.length); }
    };
    picker.appendChild(search);

    const list = document.createElement("div");
    list.className = "hr-nav-list";
    const section = (text) => {
      const el = document.createElement("div");
      el.className = "hr-nav-section";
      el.textContent = text;
      list.appendChild(el);
    };
    if (playerRows.length) {
      section(`👥 Người chơi gần (${playerRows.length}) — bấm tên để 🚶 đi tới họ (né vật cản)`);
      for (const { pl, dist } of playerRows) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "hr-nav-row" +
          (target && followPlayerId(target) === pl.id ? " hr-nav-active" : "");
        const em = document.createElement("span");
        em.className = "hr-nav-emoji";
        em.textContent = "🧑";
        const nm = document.createElement("span");
        nm.className = "hr-nav-name";
        nm.textContent = pl.name;
        const sub = document.createElement("small");
        sub.textContent = ([finite(pl.level) ? `Lv${pl.level}` : null, pl.area || null]
          .filter(Boolean).join(" · ") || "Người chơi") + " · bấm 🚶 đi tới";
        nm.appendChild(sub);
        const dir = document.createElement("span");
        dir.className = "hr-nav-dir";
        dir.title = "Hướng tới người này";
        const dirGlyph = document.createElement("i");
        dirGlyph.textContent = "➤";
        dirGlyph.style.transform =
          `rotate(${screenAngle(pl.x - p.x, pl.z - p.z).toFixed(3)}rad)`;
        dir.appendChild(dirGlyph);
        const ds = document.createElement("span");
        ds.className = "hr-nav-dist";
        ds.textContent = distanceTo(pl, p) <= playerInteractRadius ? "📍 Ngay đây"
          : distText(pl, p).replace(/^còn /, "");
        row.append(em, nm, dir, ds);
        row.onclick = () => {
          closePicker();
          setTarget({ id: `player:${pl.id}`, playerId: pl.id, name: pl.name,
            x: pl.x, z: pl.z, kind: "player", emoji: "🧑",
            level: pl.level, area: pl.area }, { source: "player-picker" });
        };
        list.appendChild(row);
      }
    }
    if (rows.length && playerRows.length) section("📍 Địa điểm");
    if (!rows.length && !playerRows.length) {
      const empty = document.createElement("div");
      empty.className = "hr-nav-empty";
      empty.textContent = destinations.length || players.size
        ? "Không tìm thấy đích nào khớp."
        : "Chưa có danh sách đích — host gọi registerDestinations([...]) / setPlayers([...]).";
      list.appendChild(empty);
    }
    for (const { d, dist } of rows) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "hr-nav-row" + (target && target.id === d.id ? " hr-nav-active" : "");
      const em = document.createElement("span");
      em.className = "hr-nav-emoji";
      em.textContent = d.emoji ?? KIND_EMOJI[d.kind] ?? "📍";
      const nm = document.createElement("span");
      nm.className = "hr-nav-name";
      nm.textContent = d.name;
      const sub = document.createElement("small");
      sub.textContent = `${KIND_LABEL[d.kind] ?? d.kind} · bấm 🚶 đi tới`;
      nm.appendChild(sub);
      const ds = document.createElement("span");
      ds.className = "hr-nav-dist";
      ds.textContent = distanceTo(d, p) <= arriveRadius ? "📍 Ngay đây"
        : distText(d, p).replace(/^còn /, "");
      row.append(em, nm, ds);
      row.onclick = () => { closePicker(); setTarget(d, { source: "picker" }); };
      list.appendChild(row);
    }
    picker.appendChild(list);
  }
  function openPicker() {
    if (destroyed) return;
    renderPicker("");
    picker.classList.remove("hr-nav-hidden");
  }
  btn.onclick = () => {
    if (picker.classList.contains("hr-nav-hidden")) openPicker();
    else closePicker();
  };

  /** Cập nhật danh sách người chơi realtime. Đang bám ai mà họ hidden/
   *  blocked/biến mất khỏi list (offline/rời khu) -> hủy đích + toast. */
  function setPlayers(list) {
    const next = new Map();
    for (const raw of Array.isArray(list) ? list : []) {
      if (!raw || raw.id == null || !finite(raw.x) || !finite(raw.z)) continue;
      const id = String(raw.id);
      next.set(id, {
        id, name: String(raw.name ?? raw.id),
        level: finite(raw.level) ? raw.level : undefined,
        area: raw.area ? String(raw.area) : undefined,
        x: raw.x, z: raw.z,
        blocked: !!raw.blocked, hidden: !!raw.hidden,
      });
    }
    players = next;
    const pid = target ? followPlayerId(target) : null;
    if (pid != null) {
      const live = players.get(String(pid));
      if (!live || live.hidden || live.blocked) {
        const name = target.name;
        clearTarget({ source: "player-gone" });
        showToast(`👥 ${name} đã ẩn/chặn hoặc offline — hủy chỉ đường.`);
      } else {
        target.x = live.x; target.z = live.z; target.name = live.name;
      }
    }
    if (!picker.classList.contains("hr-nav-hidden")) renderPicker();
    return [...players.values()].filter((pl) => !pl.hidden && !pl.blocked).length;
  }

  function registerDestinations(list) {
    destinations = (Array.isArray(list) ? list : [])
      .map(normalizeTarget).filter(Boolean);
    if (!picker.classList.contains("hr-nav-hidden")) renderPicker();
    return destinations.length;
  }

  function destroy() {
    destroyed = true;
    if (rafId) cancelAnimationFrame(rafId);
    clearTimeout(toastTimer);
    root.remove();
    target = null;
  }

  if (opts.autoUpdate !== false && typeof requestAnimationFrame === "function") {
    const loop = () => { if (destroyed) return; update(); rafId = requestAnimationFrame(loop); };
    rafId = requestAnimationFrame(loop);
  }
  renderChrome();

  return {
    setTarget,
    clearTarget,
    getTarget: () => (target ? { ...target } : null),
    registerDestinations,
    setPlayers,
    getPlayers: () => [...players.values()]
      .filter((pl) => !pl.hidden && !pl.blocked).map((pl) => ({ ...pl })),
    getDestinations: () => destinations.map((d) => ({ ...d })),
    openPicker,
    closePicker,
    update,
    destroy,
  };
}
