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

    const angle = screenAngle(dx, dz);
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
    const text = `${emoji} ${target.name} · ${formatNavDistance(dist)}`;
    if (text !== lastLabelText) {
      lastLabelText = text;
      label.textContent = "";
      const nameEl = document.createElement("span");
      nameEl.textContent = `${emoji} ${target.name} · `;
      const distEl = document.createElement("b");
      distEl.textContent = formatNavDistance(dist);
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
      .map((pl) => ({ pl, dist: distanceTo(pl, p) }))
      .filter(({ pl }) => !q || pl.name.toLowerCase().includes(q) ||
        (pl.area ?? "").toLowerCase().includes(q))
      .sort((a, b) => a.dist - b.dist);
    const rows = destinations
      .map((d) => ({ d, dist: distanceTo(d, p) }))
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
      curText.textContent = `🎯 Đang chỉ đường: ${target.name} · ${formatNavDistance(distanceTo(target, p))}`;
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
      section(`👥 Người chơi gần (${playerRows.length}) — bấm tên để chỉ đường tới họ`);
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
        sub.textContent = [finite(pl.level) ? `Lv${pl.level}` : null, pl.area || null]
          .filter(Boolean).join(" · ") || "Người chơi";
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
        ds.textContent = dist <= playerInteractRadius ? "📍 Ngay đây"
          : formatNavDistance(dist).replace(/^còn /, "");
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
      sub.textContent = KIND_LABEL[d.kind] ?? d.kind;
      nm.appendChild(sub);
      const ds = document.createElement("span");
      ds.className = "hr-nav-dist";
      ds.textContent = dist <= arriveRadius ? "📍 Ngay đây" : formatNavDistance(dist).replace(/^còn /, "");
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
