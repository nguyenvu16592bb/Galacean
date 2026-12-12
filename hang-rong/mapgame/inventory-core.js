/**
 * inventory-core.js — Inventory/Hòm đồ + Table Info + Table Trang bị
 * (client dùng chung, giai đoạn 1, 2026-12-12).
 *
 * Trang host bơm deps { online, fmt?, base?, toast?, onSyncAccount?,
 * onTradeStart?, demoState?, demoInfo? } rồi gọi open("bag"|"info"|"equip"|"shop").
 * base = "../" cho trang trong mapgame/, "" cho index.html.
 *
 * Contract server (action qua WS social hiện có, online.social):
 *   invCatalog / invState / invInfo / invCompare{uid|itemId}
 *   invBuy{itemId,qty,txId} invSell/invDrop{uid|itemId,qty,loc,txId}
 *   invEquip{uid|itemId(xe)} invUnequip{slot} invUpgrade/invEnhance{uid,txId}
 *   invSocket{uid,itemId(gem),socketIdx} invUnsocket{uid,socketIdx}
 *   invRepair{uid} invLock{uid|stackId|itemId,locked,loc}
 *   invMove{itemId|uid,qty,from,to} invSplit{stackId,qty,loc}
 *   invMerge{itemId,loc} invExpand invUse{itemId}
 *   invGift{target,itemId,qty,txId} (ủy quyền ixGift thật phía server)
 *   invTradeStart{target} (ủy quyền ixTradeRequest; cửa sổ giao dịch do
 *   interact-core.js đảm nhiệm qua deps.onTradeStart)
 *   push: invPresence (người khác mặc/tháo trang bị), saveUpdated (auto-save)
 *
 * Offline / server chưa nối dispatch inv*: nói rõ trên banner, không giả lập
 * kết quả. demoState (chỉ trang xem trước inventory.html?demo=1) hiện dữ
 * liệu mẫu có nhãn rõ, mọi nút ghi bị khóa.
 *
 * Icon: atlas assets/img/inventory-atlas.webp (vẽ procedural từng món) +
 * sprite goods.webp cho 12 hàng hóa gốc; lớp dự phòng emoji + tên luôn nằm
 * dưới, ảnh lỗi tải thì hiện emoji + tên, không ô trống/vỡ hình.
 * Preview 3D: renderer hộp procedural trên canvas (xoay kéo thả + tự xoay),
 * nhân vật mặc đúng màu áo/mũ/vũ khí/phụ kiện đang trang bị + vòng hào quang.
 */
import { INV_CATALOG, INV_BY_ID, INV_RARITY, INV_RARITY_COLOR, INV_ATLAS_COLS }
  from "./inventory-catalog.js";

export { INV_CATALOG, INV_BY_ID };
export const INV_CATS = [
  ["all", "Tất cả"], ["goods", "🧺 Hàng hóa"], ["equip", "⚔️ Trang bị"],
  ["outfit", "👗 Trang phục"], ["gift", "🎁 Quà"], ["furniture", "🛋️ Nội thất"],
  ["vehicle", "🏍️ Xe"], ["consumable", "🧪 Tiêu hao"],
  ["material", "💎 Nguyên liệu"], ["special", "🌟 Đặc biệt"],
];
export const INV_SLOTS = [
  ["hat", "Mũ", "🧢"], ["shirt", "Áo", "👕"], ["pants", "Quần", "👖"],
  ["shoes", "Giày", "👟"], ["gloves", "Găng", "🧤"], ["weapon", "Vũ khí", "🏏"],
  ["accessory", "Phụ kiện", "📿"], ["vehicle", "Xe", "🏍️"],
];
export const INV_CONTAINERS = [
  ["bag", "🎒 Túi đồ"], ["home", "🏠 Hòm nhà"], ["stall", "🏪 Kho gian"],
];
const SHIRT_PALETTE = [
  "#f27359", "#408ceb", "#59cc73", "#facc40", "#eb73b3", "#8c66e6",
  "#f99940", "#33bfbf", "#f2f2eb", "#4d5266", "#d94d4d", "#73a659",
];
export const INV_TITLE_NAMES = {
  "tan-binh": "Tân Binh Chợ Lớn", "ganh-rong": "Gánh Hàng Rong",
  "bui-doi-tap-su": "Bụi Đời Tập Sự", "ban-hang-via-he": "Dân Buôn Vỉa Hè",
  "bui-doi-cho-lon": "Bụi Đời Chợ Lớn", "rao-hang-dinh": "Giọng Rao Vàng",
  "chu-sap-nho": "Chủ Sạp Nhỏ", "anh-chi-khu-pho": "Anh Chị Khu Phố",
  "tay-buon-cho": "Tay Buôn Chợ Đầu Mối", "trum-sap-hang": "Trùm Sạp Hàng",
  "dai-ca-via-he": "Đại Ca Vỉa Hè", "chu-cho-dem": "Chúa Chợ Đêm",
  "vua-rao-hang": "Vua Rao Hàng", "ong-bau-khu-pho": "Ông Bầu Khu Phố",
  "trum-cho-lon": "Trùm Chợ Lớn", "dai-gia-via-he": "Đại Gia Vỉa Hè",
  "huyen-thoai-cho": "Huyền Thoại Chợ Cá", "ba-chu-cho": "Bá Chủ Chợ Lớn",
  "vo-lam-cho": "Võ Lâm Chợ Lớn", "thien-ha-de-nhat": "Đệ Nhất Hàng Rong",
  "chu-tich-cho": "Chủ Tịch Chợ Lớn", "de-nhat-bui-doi": "Đệ Nhất Bụi Đời",
  "vuong-gia-cho": "Vương Giả Chợ Lớn", "thanh-cho-lon": "Thánh Chợ Lớn",
  "than-tai-cho": "Thần Tài Chợ Lớn", "de-vuong-via-he": "Đế Vương Vỉa Hè",
  "huyen-thoai-song": "Huyền Thoại Sống", "ba-vuong-cho-lon": "Bá Vương Chợ Lớn",
  "phong-than-cho": "Phong Thần Chợ Lớn",
  "ong-chu-huyen-thoai": "Ông Chủ Chợ Lớn Huyền Thoại",
};
const REASON_TEXT = {
  unknown_action: "Server chưa nối dispatch inv* (giai đoạn 1)",
  level_required: "Chưa đủ cấp yêu cầu", not_enough_cash: "Không đủ tiền",
  bag_full: "Túi đã đầy (ô hoặc trọng lượng)", container_full: "Kho đích đã đầy",
  item_locked: "Đồ đang khóa — mở khóa trước", equipped: "Đang mặc, tháo ra trước",
  not_in_bag: "Đồ không ở trong túi", not_equipped: "Ô này chưa mặc gì",
  not_enough_material: "Thiếu nguyên liệu/đá trong túi",
  item_locked_or_not_enough: "Không đủ đồ chưa khóa trong kho",
  max_upgrade: "Đã nâng cấp tối đa bậc 10", max_enhance: "Đã cường hóa tối đa +15",
  max_expand: "Túi đã mở rộng tối đa", no_socket: "Món này không có ô khảm đó",
  socket_occupied: "Ô khảm đã có đá", socket_empty: "Ô khảm đang trống",
  not_a_gem: "Đó không phải đá khảm", use_veh_action: "Mua xe ở trang Xe cộ (veh*)",
  vehicle_not_owned: "Chưa sở hữu xe này", instance_not_transferable:
    "Trang bị instance chưa tặng/giao dịch qua ix được (xem INTEGRATION)",
  rate_limit: "Thao tác quá nhanh — chờ một chút", not_found: "Không tìm thấy",
  unknown_item: "Vật phẩm không có trong catalog", bad_container: "Kho không hợp lệ",
  bad_split: "Số lượng tách không hợp lệ", not_usable: "Món này không dùng trực tiếp được",
  not_equippable: "Món này không mặc được",
};
export const escInv = (s) => String(s ?? "").replace(/[&<>"]/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const txId = () => `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export function invReasonText(r) {
  const s = String(r ?? "").trim();
  return REASON_TEXT[s] ? `${REASON_TEXT[s]} (${s})` : (s || "lỗi không rõ");
}

/** Lọc + sắp xếp danh sách món (thuần, test được ngoài trình duyệt). */
export function filterInvItems(entries, { cat = "all", q = "", rarity = -1,
  sort = "rarity" } = {}) {
  const needle = q.trim().toLowerCase();
  const out = entries.filter((e) => {
    const d = e.def;
    if (cat !== "all" && d.cat !== cat) return false;
    if (rarity >= 0 && d.rarity !== rarity) return false;
    if (needle && !`${d.name} ${d.id} ${d.desc}`.toLowerCase().includes(needle)) return false;
    return true;
  });
  const key = {
    rarity: (e) => [-e.def.rarity, -e.def.level, e.def.name],
    level: (e) => [-e.def.level, -e.def.rarity, e.def.name],
    price: (e) => [-e.def.price, e.def.name],
    name: (e) => [e.def.name],
    qty: (e) => [-(e.qty ?? 1), e.def.name],
  }[sort] ?? ((e) => [e.def.name]);
  return out.sort((a, b) => {
    const ka = key(a), kb = key(b);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] < kb[i]) return -1;
      if (ka[i] > kb[i]) return 1;
    }
    return 0;
  });
}

/** Chỉ số hiệu dụng phía client (gương công thức server, chỉ để hiển thị). */
export function invInstanceStatsClient(def, inst) {
  const f = 1 + num(inst?.upgrade) * 0.08 + num(inst?.enhance) * 0.05;
  const st = {};
  for (const k of ["hp", "atk", "def", "speed", "crit", "beauty"]) {
    st[k] = num(def?.stats?.[k]) * f;
  }
  for (const gemId of inst?.sockets ?? []) {
    const g = INV_BY_ID[gemId];
    if (g) for (const k of Object.keys(st)) st[k] += num(g.stats?.[k]);
  }
  const ratio = inst?.maxDurability ? num(inst.durability) / inst.maxDurability : 1;
  if (ratio <= 0) for (const k of Object.keys(st)) st[k] *= 0.5;
  else if (ratio < 0.2) for (const k of Object.keys(st)) st[k] *= 0.75;
  return st;
}

const CSS = `
.inv-root{position:fixed;inset:0;z-index:1200;display:none;background:rgba(20,14,8,.45)}
.inv-root.open{display:block}
.inv-panel{position:absolute;right:0;top:45px;bottom:0;width:min(560px,100vw);
 background:linear-gradient(180deg,#fff8ec,#f7ead2);color:#3a2a18;
 box-shadow:-6px 0 24px rgba(0,0,0,.35);display:flex;flex-direction:column;
 font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
.inv-head{display:flex;align-items:center;gap:8px;padding:10px 12px;
 background:linear-gradient(90deg,#8e2434,#c94f38);color:#fff}
.inv-head b{font-size:17px;flex:1}
.inv-head .inv-cash{font-weight:700;background:rgba(0,0,0,.25);padding:3px 10px;border-radius:99px}
.inv-close{background:rgba(255,255,255,.2);color:#fff;border:0;border-radius:8px;
 width:34px;height:34px;font-size:18px;cursor:pointer}
.inv-tabs{display:flex;gap:6px;padding:8px 10px 0;flex-wrap:wrap}
.inv-tabs button{flex:1;min-width:72px;font-size:13.5px;padding:9px 4px;border:2px solid #d8bd8f;
 background:#fff3dd;border-radius:12px 12px 0 0;font-weight:700;cursor:pointer;color:#6b4a1f}
.inv-tabs button.on{background:#fff;border-bottom-color:#fff;color:#8e2434}
.inv-body{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:10px;
 background:#fff;border-top:2px solid #d8bd8f}
.inv-banner{background:#fff3cd;border:1px solid #e3b93c;border-radius:10px;
 padding:8px 10px;margin-bottom:8px;font-size:13px}
.inv-seg{display:flex;gap:6px;margin-bottom:8px}
.inv-seg button{flex:1;padding:8px 2px;border-radius:10px;border:2px solid #d8bd8f;
 background:#fff8ec;font-weight:700;cursor:pointer;color:#6b4a1f}
.inv-seg button.on{background:#8e2434;color:#fff;border-color:#8e2434}
.inv-tools{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
.inv-tools input,.inv-tools select{padding:8px;border:1.5px solid #d8bd8f;
 border-radius:10px;background:#fff;font-size:14px}
.inv-tools input{flex:1;min-width:130px}
.inv-cats{display:flex;gap:5px;overflow-x:auto;padding-bottom:6px;margin-bottom:4px}
.inv-cats button{white-space:nowrap;padding:6px 10px;border-radius:99px;
 border:1.5px solid #d8bd8f;background:#fff8ec;cursor:pointer;font-size:13px}
.inv-cats button.on{background:#c94f38;color:#fff;border-color:#c94f38}
.inv-cap{font-size:12.5px;margin:4px 0 8px}
.inv-bar{height:9px;background:#eadfc8;border-radius:99px;overflow:hidden;margin:3px 0 6px}
.inv-bar i{display:block;height:100%;background:linear-gradient(90deg,#66bb6a,#ffa726)}
.inv-bar.over i{background:#e53935}
.inv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(74px,1fr));gap:8px}
.inv-cell{position:relative;border:2.5px solid #ccc;border-radius:14px;background:#fffdf7;
 padding:6px 2px 5px;text-align:center;cursor:pointer;min-height:86px}
.inv-cell.sel{outline:3px solid #8e2434;outline-offset:-1px}
.inv-cell .inv-qty{position:absolute;right:5px;top:3px;font-weight:800;font-size:12px;
 background:rgba(0,0,0,.65);color:#fff;border-radius:99px;padding:0 6px}
.inv-cell .inv-lock{position:absolute;left:4px;top:3px;font-size:12px}
.inv-cell .inv-plus{position:absolute;left:5px;top:42px;background:rgba(255,255,255,.85);border-radius:99px;padding:0 4px;font-size:11px;font-weight:800;color:#c62828}
.inv-cell .inv-name{font-size:11px;line-height:1.15;display:block;margin-top:3px;
 overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.inv-icon{position:relative;width:48px;height:48px;margin:0 auto;border-radius:11px;
 overflow:hidden;background:linear-gradient(145deg,#fff,#f1e3c8)}
.inv-icon .inv-emoji{position:absolute;inset:0;display:flex;align-items:center;
 justify-content:center;font-size:27px}
.inv-icon .inv-fbname{position:absolute;left:0;right:0;bottom:0;font-size:8.5px;
 background:rgba(255,255,255,.85);white-space:nowrap;overflow:hidden;display:none}
.inv-noimg .inv-fbname{display:block}
.inv-icon .inv-sprite{position:absolute;inset:0;background-repeat:no-repeat}
.inv-detail{border:2px solid #d8bd8f;border-radius:14px;padding:10px;margin-top:10px;
 background:#fffaf0}
.inv-detail h3{margin:0 0 4px;font-size:16px}
.inv-stats{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0}
.inv-stats span{background:#f1e3c8;border-radius:99px;padding:2px 9px;font-size:12.5px}
.inv-stats span.up{background:#c8e6c9}.inv-stats span.down{background:#ffcdd2}
.inv-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.inv-actions button{padding:8px 11px;border-radius:10px;border:0;cursor:pointer;
 background:#8e2434;color:#fff;font-weight:700;font-size:13.5px}
.inv-actions button.alt{background:#6b4a1f}.inv-actions button.ghost{
 background:#fff;color:#8e2434;border:1.5px solid #8e2434}
.inv-actions button:disabled{opacity:.45;cursor:not-allowed}
.inv-actions input{width:64px;padding:8px;border:1.5px solid #d8bd8f;border-radius:10px}
.inv-table{width:100%;border-collapse:collapse;font-size:14px}
.inv-table td,.inv-table th{padding:6px 8px;border-bottom:1px solid #eadfc8;text-align:left}
.inv-table td:last-child{text-align:right;font-weight:700}
.inv-eqwrap{display:grid;grid-template-columns:1fr 150px 1fr;gap:8px;align-items:start}
.inv-eqcol{display:flex;flex-direction:column;gap:8px}
.inv-eqslot{border:2.5px dashed #cbb27f;border-radius:14px;padding:7px 4px;
 text-align:center;background:#fffdf7;cursor:pointer;min-height:92px}
.inv-eqslot.filled{border-style:solid}
.inv-eqslot .inv-slotname{font-size:11px;font-weight:800;color:#8a6a35;text-transform:uppercase}
.inv-canvas{width:100%;height:210px;border-radius:14px;touch-action:none;cursor:grab;
 background:radial-gradient(circle at 50% 78%,#ffe9b8,#f7d9a0 55%,#eec27f)}
.inv-canvas.small{height:150px}
.inv-ach{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.inv-ach div{border:1.5px solid #eadfc8;border-radius:10px;padding:6px 8px;font-size:12.5px}
.inv-ach div.done{background:#e8f5e9;border-color:#66bb6a}
.inv-toast{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);
 background:rgba(30,20,10,.92);color:#fff;padding:9px 16px;border-radius:99px;
 font-size:13.5px;display:none;max-width:92%;text-align:center;z-index:5}
@media (max-width:560px){.inv-panel{top:auto;height:min(92dvh,760px);width:100vw;
 border-radius:18px 18px 0 0}.inv-eqwrap{grid-template-columns:1fr 128px 1fr}
 .inv-grid{grid-template-columns:repeat(auto-fill,minmax(68px,1fr))}}
`;

// ---------- Preview 3D procedural (hộp xoay được trên canvas) ----------
function shadeHex(hex, f) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return hex ?? "#90a4ae";
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
/** Vẽ danh sách hộp {x,y,z,w,h,d,color} (y lên, gốc ở mặt đất) xoay yaw/pitch. */
export function drawInvBoxes(canvas, boxes, yaw, pitch, auraColor = "") {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const scale = Math.min(W, H) * 0.44;
  const cx = W / 2, cy = H * 0.86;
  const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
  const cpit = Math.cos(pitch), spit = Math.sin(pitch);
  const proj = ([x, y, z]) => {
    const rx = x * cyaw - z * syaw, rz = x * syaw + z * cyaw;
    const ry = y * cpit - rz * spit;
    return [cx + rx * scale, cy - ry * scale, rz];
  };
  // Vòng hào quang dưới chân.
  if (auraColor) {
    for (const [r, a] of [[1.15, 0.5], [0.82, 0.75]]) {
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const t = (i / 40) * Math.PI * 2;
        const [px, py] = proj([Math.cos(t) * r, 0.01, Math.sin(t) * r]);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = auraColor; ctx.globalAlpha = a; ctx.lineWidth = 3;
      ctx.stroke(); ctx.globalAlpha = 1;
    }
  }
  const faces = [];
  for (const b of boxes) {
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
    const y0 = b.y, y1 = b.y + b.h;
    const z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
    const v = [[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],
               [x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
    const defs = [
      [[4,5,6,7], 1.0], [[1,0,3,2], 0.72], [[5,1,2,6], 0.85],
      [[0,4,7,3], 0.62], [[7,6,2,3], 1.18],
    ];
    for (const [idx, f] of defs) {
      const pts = idx.map((i) => proj(v[i]));
      faces.push({ pts, z: pts.reduce((s, p) => s + p[2], 0) / 4,
        color: shadeHex(b.color, f) });
    }
  }
  faces.sort((a, b) => a.z - b.z);
  for (const f of faces) {
    ctx.beginPath();
    f.pts.forEach(([px, py], i) => i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py));
    ctx.closePath(); ctx.fillStyle = f.color; ctx.fill();
    ctx.strokeStyle = "rgba(60,40,20,.25)"; ctx.lineWidth = 1; ctx.stroke();
  }
}
/** Hộp nhân vật chibi mặc trang bị đang chọn (màu áo/quần/mũ/vũ khí/phụ kiện). */
export function invCharacterBoxes(equipped = {}, outfit = "") {
  const defOf = (slot) => {
    const e = equipped[slot];
    return e ? INV_BY_ID[e.itemId] : null;
  };
  const shirtDef = defOf("shirt"), pantsDef = defOf("pants"), hatDef = defOf("hat");
  const shoesDef = defOf("shoes"), glovesDef = defOf("gloves");
  const weaponDef = defOf("weapon"), accDef = defOf("accessory");
  let shirt = shirtDef?.color ?? "#f27359";
  if (!shirtDef) {
    const idx = Number(String(outfit).split(".")[1]);
    if (Number.isInteger(idx) && SHIRT_PALETTE[idx]) shirt = SHIRT_PALETTE[idx];
  }
  const pants = pantsDef?.color ?? "#4d73cc";
  const skin = "#fcd6b3", hair = "#2e2119";
  const boxes = [
    { x: -0.17, y: 0, z: 0, w: 0.26, h: 0.62, d: 0.3, color: pants },
    { x: 0.17, y: 0, z: 0, w: 0.26, h: 0.62, d: 0.3, color: pants },
    { x: -0.17, y: 0, z: 0.06, w: 0.3, h: 0.14, d: 0.44, color: shoesDef?.color ?? "#5d4037" },
    { x: 0.17, y: 0, z: 0.06, w: 0.3, h: 0.14, d: 0.44, color: shoesDef?.color ?? "#5d4037" },
    { x: 0, y: 0.6, z: 0, w: 0.78, h: 0.72, d: 0.44, color: shirt },
    { x: -0.52, y: 0.62, z: 0, w: 0.24, h: 0.62, d: 0.26, color: shirt },
    { x: 0.52, y: 0.62, z: 0, w: 0.24, h: 0.62, d: 0.26, color: shirt },
    { x: -0.52, y: 0.52, z: 0, w: 0.26, h: 0.2, d: 0.28, color: glovesDef?.color ?? skin },
    { x: 0.52, y: 0.52, z: 0, w: 0.26, h: 0.2, d: 0.28, color: glovesDef?.color ?? skin },
    { x: 0, y: 1.34, z: 0, w: 0.66, h: 0.62, d: 0.6, color: skin },
    { x: -0.16, y: 1.62, z: 0.31, w: 0.09, h: 0.13, d: 0.03, color: "#263238" },
    { x: 0.16, y: 1.62, z: 0.31, w: 0.09, h: 0.13, d: 0.03, color: "#263238" },
    { x: 0, y: 1.44, z: 0.31, w: 0.18, h: 0.05, d: 0.03, color: "#c96f5a" },
    { x: 0, y: 0.58, z: 0.23, w: 0.8, h: 0.13, d: 0.04, color: "#37474f" },
    { x: 0, y: 1.86, z: -0.04, w: 0.7, h: 0.18, d: 0.64, color: hair },
  ];
  if (hatDef) {
    boxes.push({ x: 0, y: 1.96, z: 0, w: 0.7, h: 0.2, d: 0.64, color: hatDef.color });
    boxes.push({ x: 0, y: 1.9, z: 0.36, w: 0.66, h: 0.06, d: 0.24, color: shadeHex(hatDef.color, 0.8) });
  }
  if (accDef) {
    boxes.push({ x: 0, y: 1.08, z: 0.26, w: 0.24, h: 0.3, d: 0.08, color: accDef.color });
  }
  if (weaponDef) {
    boxes.push({ x: 0.72, y: 0.45, z: 0.1, w: 0.13, h: 1.05, d: 0.13, color: weaponDef.color });
    boxes.push({ x: 0.72, y: 1.42, z: 0.1, w: 0.24, h: 0.3, d: 0.06, color: shadeHex(weaponDef.color, 1.35) });
  }
  return boxes;
}
/** Hộp xem trước 1 món đồ theo hình dạng catalog. */
export function invItemBoxes(def) {
  const c = def?.color ?? "#90a4ae";
  switch (def?.shape) {
    case "hat": return [
      { x: 0, y: 0.55, z: 0, w: 1.15, h: 0.5, d: 1.05, color: c },
      { x: 0, y: 0.42, z: 0.35, w: 1.3, h: 0.14, d: 0.6, color: shadeHex(c, 0.75) }];
    case "shirt": return [
      { x: 0, y: 0.25, z: 0, w: 1.0, h: 1.25, d: 0.4, color: c },
      { x: -0.68, y: 0.95, z: 0, w: 0.36, h: 0.6, d: 0.38, color: c },
      { x: 0.68, y: 0.95, z: 0, w: 0.36, h: 0.6, d: 0.38, color: c }];
    case "pants": return [
      { x: -0.28, y: 0.1, z: 0, w: 0.44, h: 1.35, d: 0.42, color: c },
      { x: 0.28, y: 0.1, z: 0, w: 0.44, h: 1.35, d: 0.42, color: c },
      { x: 0, y: 1.3, z: 0, w: 1.0, h: 0.25, d: 0.44, color: shadeHex(c, 0.75) }];
    case "shoes": return [
      { x: -0.3, y: 0.12, z: 0.1, w: 0.42, h: 0.4, d: 1.15, color: c },
      { x: 0.3, y: 0.12, z: 0.1, w: 0.42, h: 0.4, d: 1.15, color: c },
      { x: -0.3, y: 0, z: 0.1, w: 0.46, h: 0.14, d: 1.22, color: "#37474f" },
      { x: 0.3, y: 0, z: 0.1, w: 0.46, h: 0.14, d: 1.22, color: "#37474f" }];
    case "weapon": return [
      { x: 0, y: 0.1, z: 0, w: 0.2, h: 1.5, d: 0.2, color: shadeHex(c, 0.7) },
      { x: 0, y: 1.5, z: 0, w: 0.42, h: 0.55, d: 0.1, color: c }];
    case "car": return [
      { x: 0, y: 0.28, z: 0, w: 1.15, h: 0.5, d: 2.0, color: c },
      { x: 0, y: 0.72, z: -0.1, w: 1.0, h: 0.45, d: 1.0, color: shadeHex(c, 1.3) },
      { x: -0.55, y: 0, z: 0.65, w: 0.22, h: 0.42, d: 0.42, color: "#263238" },
      { x: 0.55, y: 0, z: 0.65, w: 0.22, h: 0.42, d: 0.42, color: "#263238" },
      { x: -0.55, y: 0, z: -0.65, w: 0.22, h: 0.42, d: 0.42, color: "#263238" },
      { x: 0.55, y: 0, z: -0.65, w: 0.22, h: 0.42, d: 0.42, color: "#263238" }];
    case "chair": return [
      { x: 0, y: 0.55, z: 0, w: 1.0, h: 0.18, d: 0.95, color: c },
      { x: 0, y: 0.7, z: -0.42, w: 1.0, h: 0.95, d: 0.16, color: c },
      { x: -0.42, y: 0, z: 0.38, w: 0.16, h: 0.55, d: 0.16, color: shadeHex(c, 0.7) },
      { x: 0.42, y: 0, z: 0.38, w: 0.16, h: 0.55, d: 0.16, color: shadeHex(c, 0.7) },
      { x: -0.42, y: 0, z: -0.38, w: 0.16, h: 0.55, d: 0.16, color: shadeHex(c, 0.7) },
      { x: 0.42, y: 0, z: -0.38, w: 0.16, h: 0.55, d: 0.16, color: shadeHex(c, 0.7) }];
    case "gift": return [
      { x: 0, y: 0.1, z: 0, w: 1.05, h: 0.95, d: 1.05, color: c },
      { x: 0, y: 1.02, z: 0, w: 1.18, h: 0.22, d: 1.18, color: shadeHex(c, 0.75) },
      { x: 0, y: 0.1, z: 0, w: 0.24, h: 1.16, d: 1.2, color: "#ffeb96" }];
    case "gem": case "amulet": return [
      { x: 0, y: 0.35, z: 0, w: 0.85, h: 1.05, d: 0.5, color: c },
      { x: 0, y: 1.32, z: 0, w: 0.5, h: 0.3, d: 0.34, color: shadeHex(c, 1.35) }];
    case "drink": case "potion": return [
      { x: 0, y: 0.1, z: 0, w: 0.62, h: 1.25, d: 0.62, color: c },
      { x: 0.12, y: 1.3, z: 0, w: 0.12, h: 0.55, d: 0.12, color: "#e53935" }];
    default: return [{ x: 0, y: 0.15, z: 0, w: 1.05, h: 1.05, d: 1.05, color: c },
      { x: 0, y: 1.18, z: 0, w: 0.7, h: 0.22, d: 0.7, color: shadeHex(c, 1.25) }];
  }
}

export function createInventoryUI(deps = {}) {
  const online = deps.online ?? null;
  const base = deps.base ?? (location.pathname.includes("/mapgame/") ? "../" : "");
  const fmt = deps.fmt ?? ((n) => `${Math.round(num(n)).toLocaleString("vi-VN")}đ`);
  const demo = Boolean(deps.demoState);
  const S = {
    tab: "bag", loc: "bag", cat: "all", q: "", rarity: -1, sort: "rarity",
    state: deps.demoState ?? null, info: deps.demoInfo ?? null,
    selected: null, // {kind:"inst"|"stack"|"def", uid?, stackId?, itemId}
    banner: demo ? "👀 Dữ liệu mẫu xem trước giao diện — nút ghi bị khóa, " +
      "server chưa nối dispatch inv* ở giai đoạn 1." : "",
    busy: false, yaw: 0.6, pitch: 0.32, raf: 0, lastFrame: 0,
  };
  const root = document.createElement("div");
  root.className = "inv-root";
  root.innerHTML = `<style>${CSS}</style>
    <div class="inv-panel" role="dialog" aria-label="Hòm đồ và trang bị">
      <div class="inv-head"><b>🎒 Hòm Đồ Chợ Lớn</b>
        <span class="inv-cash" data-inv="cash">—</span>
        <button class="inv-close" data-inv="close" aria-label="Đóng">✕</button></div>
      <div class="inv-tabs">
        ${[["bag", "🎒 Hòm đồ"], ["info", "👤 Thông tin"],
           ["equip", "⚔️ Trang bị"], ["shop", "🛒 Mua đồ"]]
          .map(([t, label]) => `<button data-inv-tab="${t}">${label}</button>`).join("")}
      </div>
      <div class="inv-body" data-inv="body"></div>
      <div class="inv-toast" data-inv="toast"></div>
    </div>`;
  document.body.appendChild(root);
  const body = root.querySelector('[data-inv="body"]');
  let toastTimer = 0;
  function toast(text) {
    if (deps.toast) { deps.toast(text); return; }
    const el = root.querySelector('[data-inv="toast"]');
    el.textContent = text; el.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.style.display = "none"; }, 4200);
  }
  // Kiểm tra atlas 1 lần: lỗi tải -> hiện emoji + tên dự phòng.
  const probe = new Image();
  probe.onerror = () => root.classList.add("inv-noimg");
  probe.src = `${base}assets/img/inventory-atlas.webp`;

  function iconHtml(def) {
    const col = def.atlas % INV_ATLAS_COLS;
    const row = Math.floor(def.atlas / INV_ATLAS_COLS);
    const rows = Math.ceil(INV_CATALOG.length / INV_ATLAS_COLS);
    const atlas = `background-image:url(${base}assets/img/inventory-atlas.webp);` +
      `background-size:${INV_ATLAS_COLS * 100}% ${rows * 100}%;` +
      `background-position:${(col / (INV_ATLAS_COLS - 1)) * 100}% ${(row / (rows - 1)) * 100}%;`;
    let goods = "";
    if (def.iconCell >= 0) {
      const gc = def.iconCell % 4, gr = Math.floor(def.iconCell / 4);
      goods = `<span class="inv-sprite" style="background-image:url(${base}assets/img/goods.webp);` +
        `background-size:400% 300%;background-position:${(gc / 3) * 100}% ${(gr / 2) * 100}%;"></span>`;
    }
    return `<div class="inv-icon" title="${escInv(def.name)}" role="img" aria-label="${escInv(def.name)}">
      <span class="inv-emoji">${def.emoji}</span>
      <span class="inv-sprite" style="${atlas}"></span>${goods}
      <span class="inv-fbname">${escInv(def.name)}</span></div>`;
  }
  function statsHtml(st, delta = null) {
    const labels = [["hp", "❤️ Máu"], ["atk", "⚔️ Công"], ["def", "🛡️ Thủ"],
      ["speed", "👟 Tốc"], ["crit", "💥 Chí mạng"], ["beauty", "✨ Đẹp"]];
    return `<div class="inv-stats">${labels.filter(([k]) =>
      num(st?.[k]) !== 0 || (delta && num(delta[k]) !== 0)).map(([k, label]) => {
      const v = num(st?.[k]);
      const d = delta ? num(delta[k]) : 0;
      const cls = d > 0.001 ? "up" : d < -0.001 ? "down" : "";
      const dTxt = delta && Math.abs(d) > 0.001
        ? ` (${d > 0 ? "+" : ""}${Math.round(d * 100) / 100})` : "";
      return `<span class="${cls}">${label} ${Math.round(v * 100) / 100}${k === "crit" ? "%" : ""}${dTxt}</span>`;
    }).join("")}</div>`;
  }
  async function act(action, payload = {}, { quiet = false } = {}) {
    if (demo) { toast("👀 Bản xem trước dữ liệu mẫu — chưa ghi lên server."); return null; }
    if (!online?.connected) {
      if (!quiet) toast("📴 Chưa nối server — hòm đồ cần online, không giả lập kết quả.");
      return null;
    }
    let res = null;
    try {
      res = await online.social(action,
        { payload, itemId: payload.itemId, qty: payload.qty,
          target: payload.target, txId: payload.txId });
    } catch { res = null; }
    if (!res) { if (!quiet) toast("⏳ Server không trả lời, thử lại nhé."); return null; }
    if (res.ok === false && !quiet) toast(`🚫 ${invReasonText(res.reason)}`);
    if (res.ok !== false) {
      if (res.state) S.state = res.state;
      if (res.info) S.info = res.info;
      deps.onSyncAccount?.(res);
    }
    return res;
  }
  async function refresh() {
    if (demo) { render(); return; }
    const res = await act(S.tab === "info" ? "invInfo" : "invState", {}, { quiet: true });
    if (!res || res.ok === false) {
      S.banner = !online?.connected
        ? "📴 Đang offline — nối server để xem hòm đồ thật."
        : `⚠️ ${invReasonText(res?.reason)} — giao diện sẵn sàng, chờ điều phối nối dispatch.`;
    } else S.banner = "";
    render();
  }
  function entriesOfLoc(loc) {
    const c = S.state?.containers?.[loc];
    if (!c) return [];
    const out = [];
    for (const s of c.stacks ?? []) {
      const def = INV_BY_ID[s.itemId];
      if (def) out.push({ kind: "stack", def, qty: s.qty, stackId: s.stackId, locked: s.locked });
    }
    for (const inst of c.instances ?? []) {
      const def = INV_BY_ID[inst.itemId];
      if (def) out.push({ kind: "inst", def, qty: 1, uid: inst.uid, inst, locked: inst.locked });
    }
    return out;
  }
  function selectedEntry() {
    if (!S.selected) return null;
    if (S.selected.kind === "def") {
      const def = INV_BY_ID[S.selected.itemId];
      return def ? { kind: "def", def, qty: 1 } : null;
    }
    for (const loc of ["bag", "home", "stall"]) {
      const found = entriesOfLoc(loc).find((e) =>
        (S.selected.uid && e.uid === S.selected.uid) ||
        (S.selected.stackId && e.stackId === S.selected.stackId));
      if (found) return { ...found, loc };
    }
    // Món đang mặc chọn từ bảng trang bị.
    const eq = S.state?.equipped ?? {};
    for (const slot of Object.keys(eq)) {
      if (eq[slot]?.uid === S.selected.uid) {
        return { kind: "inst", def: INV_BY_ID[eq[slot].itemId], qty: 1,
          uid: eq[slot].uid, inst: eq[slot], loc: "equipped", slot };
      }
    }
    return null;
  }

  function capacityHtml() {
    const c = S.state?.capacity;
    if (!c) return "";
    const bar = (used, cap, label) => `
      <div>${label}: <b>${used}/${cap}</b></div>
      <div class="inv-bar ${used > cap ? "over" : ""}"><i style="width:${Math.min(100, cap ? used / cap * 100 : 0)}%"></i></div>`;
    const locCap = { bag: [c.bagUsed, c.bagSlots, c.bagWeightUsedKg, c.bagWeightKg],
      home: [c.homeUsed, c.homeSlots, c.homeWeightUsedKg, c.homeWeightKg],
      stall: [c.stallUsed, c.stallSlots, c.stallWeightUsedKg, c.stallWeightKg] }[S.loc];
    return `<div class="inv-cap">
      ${bar(locCap[0], locCap[1], "Ô chứa")}
      ${bar(locCap[2], locCap[3], "Trọng lượng (kg)")}
      <div>Túi mở rộng ${c.bagExpand}/${c.bagExpandMax} lần
      ${c.expandCost ? `· <button data-inv-act="expand" ${demo ? "disabled" : ""}>
        Mở rộng +10 ô (${fmt(c.expandCost)})</button>` : "· đã tối đa"}</div></div>`;
  }
  function detailHtml(entry) {
    if (!entry) return `<div class="inv-detail">👆 Chạm vào 1 món để xem chi tiết,
      mặc/nâng cấp/bán/tặng/giao dịch.</div>`;
    const d = entry.def;
    const inst = entry.inst;
    const st = inst ? (inst.stats ?? invInstanceStatsClient(d, inst)) : d.stats;
    const eq = S.state?.equipped?.[d.slot];
    let delta = null;
    if (d.slot !== "none" && d.slot !== "vehicle" && entry.loc !== "equipped") {
      const cur = eq ? (eq.stats ?? invInstanceStatsClient(INV_BY_ID[eq.itemId], eq)) : {};
      delta = {};
      for (const k of ["hp", "atk", "def", "speed", "crit", "beauty"]) {
        delta[k] = num(st?.[k]) - num(cur?.[k]);
      }
    }
    const sockets = inst?.sockets?.length
      ? `<div>Ô khảm: ${inst.sockets.map((g, i) => g
          ? `${INV_BY_ID[g]?.emoji ?? "💎"} ${escInv(INV_BY_ID[g]?.name ?? g)}
             <button data-inv-act="unsocket" data-idx="${i}">Tháo</button>`
          : `○ trống <button data-inv-act="socket" data-idx="${i}">Khảm đá</button>`).join(" · ")}</div>`
      : "";
    const dur = inst ? `<div>Độ bền: <b>${inst.durability}/${inst.maxDurability}</b>
      ${inst.durability < inst.maxDurability
        ? `<button data-inv-act="repair">🔧 Sửa (${fmt(inst.repairCost)})</button>` : ""}</div>` : "";
    const isInstance = entry.kind === "inst";
    const inBag = entry.loc === "bag" || S.tab === "shop";
    const dis = demo ? "disabled" : "";
    const btns = [];
    if (S.tab === "shop" || entry.kind === "def") {
      btns.push(`<input type="number" min="1" max="99" value="1" data-inv="qty">
        <button data-inv-act="buy" ${dis}>🛒 Mua ${fmt(d.price)}</button>`);
    } else {
      if (isInstance && d.slot !== "none" && entry.loc === "bag") {
        btns.push(`<button data-inv-act="equip" ${dis}>⚔️ Mặc</button>`);
      }
      if (entry.loc === "equipped") {
        btns.push(`<button data-inv-act="unequip" ${dis}>Tháo ra</button>`);
      }
      if (isInstance) {
        btns.push(`<button class="alt" data-inv-act="upgrade" ${dis}>
          ⬆️ Nâng bậc ${inst.upgrade}/10 (${fmt(inst.upgradeCost)})</button>`);
        btns.push(`<button class="alt" data-inv-act="enhance" ${dis}>
          ✨ Cường hóa +${inst.enhance}/15 · ${inst.enhanceRate}% (${fmt(inst.enhanceCost)})</button>`);
      }
      if (d.cat === "consumable" || d.cat === "goods") {
        btns.push(`<button class="alt" data-inv-act="use" ${dis}>🧪 Dùng</button>`);
      }
      if (entry.loc !== "equipped") {
        btns.push(`<input type="number" min="1" max="${entry.qty}" value="1" data-inv="qty">`);
        btns.push(`<button class="ghost" data-inv-act="sell" ${dis}>
          💰 Bán nhanh ${fmt(inst?.sellPrice ?? d.sell)}</button>`);
        btns.push(`<button class="ghost" data-inv-act="drop" ${dis}>🗑️ Vứt</button>`);
        btns.push(`<button class="ghost" data-inv-act="lock" ${dis}>
          ${entry.locked ? "🔓 Mở khóa" : "🔒 Khóa đồ"}</button>`);
        for (const [loc, label] of INV_CONTAINERS) {
          if (loc !== entry.loc) {
            btns.push(`<button class="ghost" data-inv-act="move" data-to="${loc}" ${dis}>
              → ${label}</button>`);
          }
        }
        if (entry.kind === "stack" && entry.qty > 1) {
          btns.push(`<button class="ghost" data-inv-act="split" ${dis}>✂️ Tách chồng</button>`);
          btns.push(`<button class="ghost" data-inv-act="merge" ${dis}>🧲 Gộp chồng</button>`);
        }
        if (inBag && !isInstance) {
          btns.push(`<button class="alt" data-inv-act="gift" ${dis}>🎁 Tặng</button>`);
          btns.push(`<button class="alt" data-inv-act="trade" ${dis}>🔁 Giao dịch</button>`);
        }
      }
    }
    return `<div class="inv-detail">
      <canvas class="inv-canvas small" data-inv="itemCanvas" width="520" height="300"></canvas>
      <h3>${d.emoji} ${escInv(d.name)}
        ${inst?.enhance ? `<span style="color:#c62828">+${inst.enhance}</span>` : ""}
        ${inst?.upgrade ? `<span style="color:#6a1b9a">bậc ${inst.upgrade}</span>` : ""}</h3>
      <div><span style="color:${INV_RARITY_COLOR[d.rarity]};font-weight:800">
        ${INV_RARITY[d.rarity]}</span> · Cấp yêu cầu ${d.level}
        ${d.set ? `· Bộ ${escInv(d.set)}` : ""} · ${(d.weight / 1000).toFixed(1)}kg
        ${entry.qty > 1 ? `· Có ${entry.qty}` : ""} ${entry.locked ? "· 🔒 đang khóa" : ""}</div>
      <p style="margin:6px 0">${escInv(d.desc)}</p>
      ${statsHtml(st, delta)}
      ${delta ? `<div style="font-size:12.5px">So với món đang mặc cùng ô (số trong ngoặc).</div>` : ""}
      ${dur}${sockets}
      <div class="inv-actions">${btns.join("")}</div></div>`;
  }
  function gridHtml(entries) {
    if (!entries.length) {
      return `<div class="inv-detail">Kho này chưa có món nào khớp bộ lọc.</div>`;
    }
    return `<div class="inv-grid">${entries.map((e) => {
      const sel = S.selected && ((e.uid && S.selected.uid === e.uid) ||
        (e.stackId && S.selected.stackId === e.stackId) ||
        (e.kind === "def" && S.selected.itemId === e.def.id));
      return `<div class="inv-cell ${sel ? "sel" : ""}" data-inv-cell
        data-kind="${e.kind}" data-uid="${e.uid ?? ""}" data-stack="${e.stackId ?? ""}"
        data-item="${e.def.id}" style="border-color:${INV_RARITY_COLOR[e.def.rarity]}"
        title="${escInv(e.def.name)}">
        ${e.locked ? `<span class="inv-lock">🔒</span>` : ""}
        ${e.qty > 1 ? `<span class="inv-qty">×${e.qty}</span>` : ""}
        ${e.inst?.enhance ? `<span class="inv-plus">+${e.inst.enhance}</span>` : ""}
        ${iconHtml(e.def)}<span class="inv-name">${escInv(e.def.name)}</span></div>`;
    }).join("")}</div>`;
  }
  function toolsHtml() {
    return `<div class="inv-tools">
      <input type="search" placeholder="🔎 Tìm món đồ…" value="${escInv(S.q)}" data-inv="q">
      <select data-inv="rarity"><option value="-1">Mọi độ hiếm</option>
        ${INV_RARITY.map((r, i) => `<option value="${i}" ${S.rarity === i ? "selected" : ""}>${r}</option>`).join("")}
      </select>
      <select data-inv="sort">
        ${[["rarity", "Hiếm nhất"], ["level", "Cấp cao"], ["price", "Giá cao"],
           ["name", "Tên A-Z"], ["qty", "Số lượng"]]
          .map(([v, l]) => `<option value="${v}" ${S.sort === v ? "selected" : ""}>${l}</option>`).join("")}
      </select></div>
      <div class="inv-cats">${INV_CATS.map(([c, label]) =>
        `<button data-inv-cat="${c}" class="${S.cat === c ? "on" : ""}">${label}</button>`).join("")}
      </div>`;
  }
  function renderBag() {
    const entries = filterInvItems(entriesOfLoc(S.loc), S);
    body.innerHTML = `
      ${S.banner ? `<div class="inv-banner">${escInv(S.banner)}</div>` : ""}
      <div class="inv-seg">${INV_CONTAINERS.map(([loc, label]) =>
        `<button data-inv-loc="${loc}" class="${S.loc === loc ? "on" : ""}">${label}</button>`).join("")}
      </div>
      ${capacityHtml()}${toolsHtml()}${gridHtml(entries)}
      ${detailHtml(selectedEntry())}`;
  }
  function renderShop() {
    const entries = filterInvItems(
      INV_CATALOG.filter((d) => d.cat !== "vehicle")
        .map((def) => ({ kind: "def", def, qty: 1 })), S);
    body.innerHTML = `
      ${S.banner ? `<div class="inv-banner">${escInv(S.banner)}</div>` : ""}
      <div class="inv-banner">🛒 ${INV_CATALOG.length} món trong catalog — mua thẳng vào túi,
        server kiểm cấp/tiền/sức chứa. Xe mua ở trang Xe cộ.</div>
      ${toolsHtml()}${gridHtml(entries.slice(0, 240))}
      ${detailHtml(selectedEntry())}`;
  }
  function renderInfo() {
    const info = S.info;
    if (!info) {
      body.innerHTML = `${S.banner ? `<div class="inv-banner">${escInv(S.banner)}</div>` : ""}
        <div class="inv-detail">Chưa có dữ liệu nhân vật.</div>`;
      return;
    }
    const st = info.stats ?? {};
    const row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
    body.innerHTML = `
      ${S.banner ? `<div class="inv-banner">${escInv(S.banner)}</div>` : ""}
      <canvas class="inv-canvas" data-inv="charCanvas" width="520" height="420"></canvas>
      <div style="text-align:center;font-size:12.5px">Kéo để xoay nhân vật · đổi trang phục ở tab Trang bị thấy ngay</div>
      <h3 style="margin:8px 0 2px">${escInv(info.name)} · Cấp ${info.level}
        <span style="color:${info.aura?.color ?? "#888"}">✨ ${escInv(info.aura?.name ?? "")}</span></h3>
      <div class="inv-bar"><i style="width:${info.xpNeed ? Math.min(100, info.xp / info.xpNeed * 100) : 100}%"></i></div>
      <div style="font-size:12.5px">EXP ${info.xp}/${info.xpNeed || "MAX"} ·
        Lực chiến <b>${info.power}</b> · Danh hiệu <b>${escInv(INV_TITLE_NAMES[info.titleId] ?? info.titleId)}</b></div>
      ${statsHtml(st)}
      <table class="inv-table">
        ${row("💰 Tiền", fmt(info.cash))}${row("📈 Doanh thu", fmt(info.revenue))}
        ${row("⭐ Uy tín / danh tiếng", info.reputation)}
        ${row("💗 Thân thiết (bạn + khu + cặp đôi)",
          `${info.friendliness} + ${info.affinityTotal} + ${info.affection}`)}
        ${row("🎯 Chính xác / Né", `${info.accuracy}% / ${info.evasion}%`)}
        ${row("⚡ Năng lượng / Thể lực", `${info.energy} / ${info.stamina}`)}
        ${row("💥 Combo tốt nhất", `${info.comboBest} hit ${info.comboRank ? `(${info.comboRank})` : ""}`)}
        ${row("🥊 Thắng đường phố / PvP", `${info.streetWins} / ${info.streetPvPWins}`)}
        ${row("👑 Boss đã hạ / Thắng đấu", `${info.bossKills} / ${info.battleWins}`)}
        ${row("🏍️ Xe đang dùng", info.vehicle
          ? `${info.vehicle.emoji} ${escInv(info.vehicle.name)} (có ${info.vehicle.count} xe)` : "Chưa có xe")}
        ${row("🏠 Nhà", info.house
          ? `${info.house.emoji} ${escInv(info.house.name)} · điểm nhà ${info.house.score}` : "Chưa có nhà")}
        ${row("🏪 Gian hàng", escInv(info.shopName || "Chưa đặt tên gian"))}
        ${row("🤝 Bạn bè / Hàng xóm", `${info.friends} / ${info.neighbors}`)}
        ${row("🏮 Hội buôn / Cặp đôi", `${escInv(info.guild || "—")} / ${escInv(info.couple || "—")}`)}
        ${row("🧬 Điểm tiềm năng còn", info.potentialFree)}
      </table>
      ${(info.setBonus ?? []).map((s) => `<div class="inv-detail"><b>Bộ ${escInv(s.name)}</b>
        — đang mặc ${s.pieces}/7 món<br>${s.tiers.map((t) =>
          `${t.active ? "✅" : "○"} ${t.pieces} món: ${escInv(t.desc)}`).join("<br>")}</div>`).join("")}
      <h3>🏆 Thành tích</h3>
      <div class="inv-ach">${(info.achievements ?? []).map((a) =>
        `<div class="${a.done ? "done" : ""}">${a.icon} ${escInv(a.name)}<br>
          <b>${a.progress}/${a.goal}</b> ${a.done ? "✅" : ""}</div>`).join("")}</div>`;
  }
  function renderEquip() {
    const eq = S.state?.equipped ?? {};
    const slotHtml = ([slot, label, emoji]) => {
      const e = eq[slot];
      const def = e ? INV_BY_ID[e.itemId] : null;
      return `<div class="inv-eqslot ${e ? "filled" : ""}" data-inv-slot="${slot}"
        ${def ? `style="border-color:${INV_RARITY_COLOR[def.rarity]}"` : ""}>
        <div class="inv-slotname">${emoji} ${label}</div>
        ${def ? `${iconHtml(def)}<span class="inv-name">${escInv(def.name)}
          ${e.enhance ? `<b style="color:#c62828">+${e.enhance}</b>` : ""}</span>
          <div style="font-size:11px">Bền ${e.durability}/${e.maxDurability}</div>`
          : `<div style="font-size:30px;opacity:.35">${emoji}</div>
             <div style="font-size:11.5px">Trống — chọn đồ trong túi để mặc</div>`}
      </div>`;
    };
    const left = INV_SLOTS.slice(0, 4), right = INV_SLOTS.slice(4);
    const info = S.info;
    body.innerHTML = `
      ${S.banner ? `<div class="inv-banner">${escInv(S.banner)}</div>` : ""}
      <div class="inv-eqwrap">
        <div class="inv-eqcol">${left.map(slotHtml).join("")}</div>
        <div><canvas class="inv-canvas" data-inv="charCanvas" width="300" height="420"></canvas>
          <div style="text-align:center;font-size:12px">Kéo để xoay<br>
          Lực chiến <b>${info?.power ?? "—"}</b></div>
          ${info ? statsHtml(info.stats) : ""}</div>
        <div class="inv-eqcol">${right.map(slotHtml).join("")}</div>
      </div>
      ${(info?.setBonus ?? []).map((s) => `<div class="inv-detail"><b>Bộ ${escInv(s.name)}</b>
        — ${s.pieces}/7 món · ${s.tiers.map((t) =>
          `${t.active ? "✅" : "○"} ${t.pieces}: ${escInv(t.desc)}`).join(" · ")}</div>`).join("")}
      ${detailHtml(selectedEntry())}`;
  }
  function render() {
    root.querySelectorAll("[data-inv-tab]").forEach((b) =>
      b.classList.toggle("on", b.dataset.invTab === S.tab));
    const cash = S.state?.cash ?? S.info?.cash;
    root.querySelector('[data-inv="cash"]').textContent =
      cash === undefined ? "—" : `💰 ${fmt(cash)}`;
    if (S.tab === "bag") renderBag();
    else if (S.tab === "shop") renderShop();
    else if (S.tab === "info") renderInfo();
    else renderEquip();
    bindCanvas();
  }
  // Vòng vẽ canvas preview: chỉ chạy khi panel mở, tôn trọng reduced-motion.
  function bindCanvas() {
    cancelAnimationFrame(S.raf);
    const charCanvas = body.querySelector('[data-inv="charCanvas"]');
    const itemCanvas = body.querySelector('[data-inv="itemCanvas"]');
    if (!charCanvas && !itemCanvas) return;
    const reduced = matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    for (const canvas of [charCanvas, itemCanvas]) {
      if (!canvas || canvas.dataset.bound) continue;
      canvas.dataset.bound = "1";
      let drag = null;
      canvas.addEventListener("pointerdown", (e) => {
        drag = { x: e.clientX, y: e.clientY };
        canvas.setPointerCapture(e.pointerId);
      });
      canvas.addEventListener("pointermove", (e) => {
        if (!drag) return;
        S.yaw += (e.clientX - drag.x) * 0.02;
        S.pitch = Math.max(-0.2, Math.min(1.0, S.pitch + (e.clientY - drag.y) * 0.01));
        drag = { x: e.clientX, y: e.clientY };
      });
      canvas.addEventListener("pointerup", () => { drag = null; });
    }
    const frame = (t) => {
      if (!root.classList.contains("open")) return;
      if (!reduced && t - S.lastFrame > 33) {
        S.yaw += 0.012;
        S.lastFrame = t;
      }
      const eq = S.state?.equipped ?? {};
      if (charCanvas?.isConnected) {
        drawInvBoxes(charCanvas, invCharacterBoxes(eq, S.info?.outfit ?? ""),
          S.yaw, S.pitch, S.info?.aura?.color ?? "");
      }
      const entry = selectedEntry();
      if (itemCanvas?.isConnected && entry) {
        drawInvBoxes(itemCanvas, invItemBoxes(entry.def), S.yaw, S.pitch,
          INV_RARITY_COLOR[entry.def.rarity]);
      }
      S.raf = requestAnimationFrame(frame);
    };
    S.raf = requestAnimationFrame(frame);
  }
  async function doAction(action, entry, extra = {}) {
    const qty = Math.max(1, Number(body.querySelector('[data-inv="qty"]')?.value) || 1);
    const payload = { itemId: entry?.def.id, uid: entry?.uid,
      stackId: entry?.stackId, loc: entry?.loc ?? S.loc, qty, txId: txId(), ...extra };
    const res = await act(action, payload);
    if (res?.ok !== false && res) {
      if (action === "invEquip" || action === "invUnequip") {
        const info = await act("invInfo", {}, { quiet: true });
        if (info?.info) S.info = info.info;
      }
      render();
    }
    return res;
  }
  root.addEventListener("click", async (e) => {
    const tabBtn = e.target.closest("[data-inv-tab]");
    if (tabBtn) {
      S.tab = tabBtn.dataset.invTab;
      if (S.tab === "info" || S.tab === "equip") await refresh();
      else render();
      return;
    }
    if (e.target.closest('[data-inv="close"]')) { close(); return; }
    const locBtn = e.target.closest("[data-inv-loc]");
    if (locBtn) { S.loc = locBtn.dataset.invLoc; S.selected = null; render(); return; }
    const catBtn = e.target.closest("[data-inv-cat]");
    if (catBtn) { S.cat = catBtn.dataset.invCat; render(); return; }
    const cell = e.target.closest("[data-inv-cell]");
    if (cell) {
      S.selected = { kind: cell.dataset.kind, uid: cell.dataset.uid || undefined,
        stackId: cell.dataset.stack || undefined, itemId: cell.dataset.item };
      render();
      body.querySelector(".inv-detail")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    const slotEl = e.target.closest("[data-inv-slot]");
    if (slotEl) {
      const eq = S.state?.equipped?.[slotEl.dataset.invSlot];
      if (eq?.uid) {
        S.selected = { kind: "inst", uid: eq.uid, itemId: eq.itemId };
        render();
      } else { S.tab = "bag"; S.cat = "equip"; render(); }
      return;
    }
    const btn = e.target.closest("[data-inv-act]");
    if (!btn || btn.disabled) return;
    const entry = selectedEntry();
    const action = btn.dataset.invAct;
    if (action === "expand") { await doAction("invExpand", null); return; }
    if (!entry) return;
    switch (action) {
      case "buy": await doAction("invBuy", entry); break;
      case "equip": await doAction("invEquip", entry); break;
      case "unequip": await doAction("invUnequip", entry, { slot: entry.slot }); break;
      case "upgrade": await doAction("invUpgrade", entry); break;
      case "enhance": await doAction("invEnhance", entry); break;
      case "repair": await doAction("invRepair", entry); break;
      case "sell":
        if (confirm(`Bán nhanh ${entry.def.name}?`)) await doAction("invSell", entry);
        break;
      case "drop":
        if (confirm(`Vứt ${entry.def.name}? Không lấy lại được.`)) await doAction("invDrop", entry);
        break;
      case "lock": await doAction("invLock", entry, { locked: !entry.locked }); break;
      case "move": await doAction("invMove", entry, { from: entry.loc, to: btn.dataset.to }); break;
      case "split": await doAction("invSplit", entry); break;
      case "merge": await doAction("invMerge", entry); break;
      case "use": await doAction("invUse", entry); break;
      case "socket": {
        const gems = entriesOfLoc("bag").filter((x) =>
          x.def.effect?.startsWith("socket:"));
        if (!gems.length) { toast("💎 Túi chưa có đá khảm — mua ở tab Mua đồ > Nguyên liệu."); break; }
        const pick = prompt(`Khảm đá nào?\n${gems.map((g, i) =>
          `${i + 1}. ${g.def.name} (×${g.qty})`).join("\n")}`, "1");
        const gem = gems[Number(pick) - 1];
        if (gem) await doAction("invSocket", entry,
          { itemId: gem.def.id, socketIdx: Number(btn.dataset.idx) });
        break;
      }
      case "unsocket":
        await doAction("invUnsocket", entry, { socketIdx: Number(btn.dataset.idx) });
        break;
      case "gift": {
        const target = deps.promptTarget
          ? await deps.promptTarget("gift") : prompt("Tặng cho người chơi nào? (tên)");
        if (target) await doAction("invGift", entry, { target });
        break;
      }
      case "trade": {
        const target = deps.promptTarget
          ? await deps.promptTarget("trade") : prompt("Giao dịch với người chơi nào? (tên)");
        if (!target) break;
        const res = await doAction("invTradeStart", entry, { target });
        if (res?.ok !== false) deps.onTradeStart?.(target, entry.def);
        break;
      }
    }
  });
  root.addEventListener("input", (e) => {
    if (e.target.matches('[data-inv="q"]')) {
      S.q = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const input = body.querySelector('[data-inv="q"]');
      input?.focus(); input?.setSelectionRange(pos, pos);
    }
  });
  root.addEventListener("change", (e) => {
    if (e.target.matches('[data-inv="rarity"]')) { S.rarity = Number(e.target.value); render(); }
    if (e.target.matches('[data-inv="sort"]')) { S.sort = e.target.value; render(); }
  });
  root.addEventListener("click", (e) => { if (e.target === root) close(); });

  function open(tab = "bag") {
    S.tab = tab;
    root.classList.add("open");
    void refresh();
  }
  function close() {
    root.classList.remove("open");
    cancelAnimationFrame(S.raf);
  }
  function handlePush(msg) {
    if (!msg) return;
    if (msg.event === "invPresence" && deps.onPresence) deps.onPresence(msg.presence, msg.playerId);
    if ((msg.event === "saveUpdated" || msg.event === "invPresence") &&
        root.classList.contains("open")) void refresh();
  }
  return { open, close, refresh, handlePush,
    openInfo: () => open("info"), openEquipment: () => open("equip"),
    isOpen: () => root.classList.contains("open"), root };
}
