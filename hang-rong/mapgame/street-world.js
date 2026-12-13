/**
 * mapgame/street-world.js — CLIENT STREET WORLD (3 file mới, không sửa cũ).
 * Thế giới mở isometric 320×240m liên thông 8 khu lưới 4×2 khớp contract
 * server sw* (docs/STREET-WORLD.md): pho-co=Hàng Rong, lang-que=Quảng
 * Trường, khu-chung-cu=Dân Cư, khu-cong-nhan=Lễ Hội, cho-ben-thanh=Chợ
 * Đầu Mối, pho-am-thuc=Chợ Đêm, ben-song=Bến Cảng, pho-di-bo=Thương Mại
 * — nối bằng mạng đường chính/phụ/ngõ thật,
 * nhà/sạp/cây/đèn/đạo cụ riêng từng khu, chibi low-poly màu sáng, viền tối
 * giả outline ở mái/nền nhà.
 * Kỹ thuật: camera orthographic thật (Galacean Camera.isOrthographic +
 * orthographicSize, yaw 45°/pitch ~50°), chunk streaming 40m (chỉ dựng
 * chunk quanh người chơi, unload xa = destroy entity, LOD ẩn chi tiết xa,
 * pooling NPC/remote), occlusion fade nhà che người chơi, A* PathPro
 * (pathfind-pro.js: cost đường/khu, portal fast-travel khóa cấp, vật cản
 * động NPC/người, steer, async cho NPC; thiếu file -> fallback A* nội bộ
 * lưới 2m né collider) cho click-to-move/auto-walk có tuyến vẽ + mét/ETA
 * + hủy được + repath khi bị chắn, va chạm AABB/tròn trượt trục
 * (collision.js moveWithCollision kẹp biên phố cũ 57×13m nên ở đây dùng
 * collides() + tự trượt trục theo biên thế giới 320×240).
 * Nhân vật chính: nạp GLB hangrongnhanvatchinhnam_anim.glb (Idle/Walk/Run)
 * qua dist/world/glb-models.js nếu khả thi; lỗi/hủy -> fallback chibi
 * procedural (ghi rõ ở HUD/state). Emote Talk/Wave/Interact/Buy/Sell/
 * Carry/Sit là procedural (character.js; Buy/Sell/Carry map sang pose
 * Shop/Gift gần nhất vì bộ pose gốc không có 3 pose này).
 * Multiplayer: presence 1 area "street-world" qua connectOnline (common.js),
 * remote lọc hiển thị theo khoảng cách/chunk, click mở openInteractPlayer.
 * Server sw* (đội server làm) qua online.social: swState, swMove{x,z,
 * district,anim,seq} (server validate tốc độ, trả ok/corrected),
 * swInteract{kind,id,txId} (kind gate+id=mã khu = khám phá, thưởng 1 lần;
 * vật/NPC thưởng theo trần ngày), swFastTravel{district,txId} (phí/cấp
 * khóa server quyết), swQuest.
 * Graceful offline: server chưa có sw* / mất mạng -> báo rõ, vẫn đi dạo +
 * khám phá local, KHÔNG giả tiền/thưởng (fast-travel offline = đi bộ
 * auto-path, không trừ tiền giả).
 */
import { Camera, Color, MeshRenderer, PBRMaterial, PrimitiveMesh, Ray, Script, Vector2, Vector3, WebGLEngine }
  from "@galacean/engine";
import { store, online, fmt, esc, toast, pageHref, connectOnline, $,
  myTitle, titleLabelHtml, openInteractPlayer, refreshCash } from "./common.js";
import { applyFashion, setAnim, updateAnim, box, ball, cyl, cone, mat }
  from "../dist/world/character.js";
import { decodeOutfit, npcOutfit, outfitFromLegacyChar, sanitizeOutfit }
  from "../dist/world/model-catalog.js";
import { buildCharacterModel } from "../dist/world/model-builder.js";
import { setupSkyAndLight } from "../dist/world/scene.js";
import { collides, ACTOR_RADIUS } from "../dist/world/collision.js";
import { GlbCharacter } from "../dist/world/glb-models.js";
import { createNavGuide } from "./nav-guide.js";
import { installTouchButtons } from "./touch-buttons.js";
installTouchButtons();

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const lerp = (a, b, t) => a + (b - a) * t;
/** RNG deterministic theo seed (bố cục thế giới giống nhau mọi client). */
function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// ---------------- Thế giới: biên, chunk, 8 khu ----------------
const WORLD = { minX: -160, maxX: 160, minZ: -120, maxZ: 120 }; // 320×240m
const CHUNK = 40;
const CHUNKS_X = Math.ceil((WORLD.maxX - WORLD.minX) / CHUNK); // 8
const CHUNKS_Z = Math.ceil((WORLD.maxZ - WORLD.minZ) / CHUNK); // 6
const CHUNK_TOTAL = CHUNKS_X * CHUNKS_Z; // 48
const CHUNK_RADIUS = 1; // dựng chunk Chebyshev <= 1 quanh người chơi (tối đa 3×3)

// 8 khu: id/cấp khóa/phí/spawn KHỚP contract server sw* (docs/STREET-WORLD.md,
// lưới 4×2, mỗi khu 80×120m) — tên hiển thị thematic của client kèm tên server.
const DISTRICTS = [
  { id: "pho-co", name: "Trung Tâm Hàng Rong", serverName: "Phố Cổ", emoji: "🏮", x: -120, z: -60,
    unlockLevel: 1, fee: 0, exploreRewardCash: 30000,
    ground: [0.93, 0.85, 0.68], wall: [[0.98, 0.85, 0.55], [0.97, 0.75, 0.5], [0.95, 0.9, 0.72]],
    roof: [[0.85, 0.35, 0.22], [0.75, 0.3, 0.25]], accent: [0.91, 0.34, 0.16], kind: "stall",
    desc: "Phố Cổ — phố hàng rong gốc: sạp san sát, cổng chào, bảng nhiệm vụ." },
  { id: "lang-que", name: "Quảng Trường & Công Viên", serverName: "Làng Quê — Chợ Quê", emoji: "⛲", x: -40, z: -60,
    unlockLevel: 1, fee: 3000, exploreRewardCash: 30000,
    ground: [0.62, 0.85, 0.52], wall: [[0.95, 0.9, 0.78], [0.9, 0.88, 0.8]],
    roof: [[0.6, 0.45, 0.3]], accent: [0.2, 0.65, 0.55], kind: "park",
    desc: "Làng Quê — đài phun nước, bãi cỏ, ghế đá, cây xanh, chợ quê." },
  { id: "khu-chung-cu", name: "Khu Dân Cư", serverName: "Khu Chung Cư", emoji: "🏘️", x: 40, z: -60,
    unlockLevel: 2, fee: 5000, exploreRewardCash: 40000,
    ground: [0.72, 0.85, 0.58], wall: [[0.98, 0.92, 0.8], [0.9, 0.95, 0.85], [0.95, 0.85, 0.75]],
    roof: [[0.7, 0.4, 0.3], [0.55, 0.45, 0.35]], accent: [0.3, 0.7, 0.4], kind: "house",
    desc: "Khu Chung Cư — nhà dân, sân vườn, hàng xóm qua lại." },
  { id: "khu-cong-nhan", name: "Khu Lễ Hội", serverName: "Khu Công Nhân", emoji: "🎪", x: 120, z: -60,
    unlockLevel: 2, fee: 5000, exploreRewardCash: 40000,
    ground: [0.95, 0.82, 0.6], wall: [[0.98, 0.8, 0.7], [0.95, 0.9, 0.65], [0.9, 0.75, 0.85]],
    roof: [[0.9, 0.45, 0.6], [0.95, 0.65, 0.3]], accent: [0.92, 0.3, 0.45], kind: "festival",
    desc: "Khu Công Nhân — rạp hội, cờ dây, vòng quay mini, sân sự kiện." },
  { id: "cho-ben-thanh", name: "Chợ Đầu Mối", serverName: "Chợ Bến Thành", emoji: "🧺", x: -120, z: 60,
    unlockLevel: 3, fee: 8000, exploreRewardCash: 50000,
    ground: [0.88, 0.82, 0.66], wall: [[0.92, 0.88, 0.78], [0.85, 0.8, 0.68], [0.9, 0.75, 0.6]],
    roof: [[0.35, 0.55, 0.75], [0.45, 0.6, 0.7]], accent: [0.15, 0.55, 0.75], kind: "warehouse",
    desc: "Chợ Bến Thành — kho bãi, thùng hàng, xe đẩy, mua sỉ giá gốc." },
  { id: "pho-am-thuc", name: "Chợ Đêm Ẩm Thực", serverName: "Phố Ẩm Thực Đêm", emoji: "🌙", x: -40, z: 60,
    unlockLevel: 3, fee: 8000, exploreRewardCash: 50000,
    ground: [0.55, 0.5, 0.62], wall: [[0.75, 0.6, 0.8], [0.85, 0.65, 0.7], [0.65, 0.6, 0.85]],
    roof: [[0.5, 0.3, 0.65], [0.75, 0.35, 0.55]], accent: [0.98, 0.6, 0.2], kind: "night",
    desc: "Phố Ẩm Thực Đêm — đèn lồng, sạp ăn đêm, sân khấu nhỏ." },
  { id: "ben-song", name: "Bến Cảng", serverName: "Bến Sông — Chợ Nổi Mini", emoji: "⚓", x: 40, z: 60,
    unlockLevel: 4, fee: 10000, exploreRewardCash: 60000,
    ground: [0.85, 0.8, 0.66], wall: [[0.88, 0.82, 0.7], [0.8, 0.85, 0.85]],
    roof: [[0.35, 0.5, 0.65], [0.6, 0.45, 0.3]], accent: [0.15, 0.6, 0.8], kind: "port",
    desc: "Bến Sông — cầu tàu, thuyền gỗ, thùng cá, mặt nước phía nam." },
  { id: "pho-di-bo", name: "Phố Thương Mại", serverName: "Phố Đi Bộ", emoji: "🏬", x: 120, z: 60,
    unlockLevel: 4, fee: 10000, exploreRewardCash: 60000,
    ground: [0.85, 0.83, 0.8], wall: [[0.8, 0.88, 0.95], [0.92, 0.85, 0.9], [0.85, 0.9, 0.85]],
    roof: [[0.3, 0.35, 0.6], [0.45, 0.4, 0.65]], accent: [0.45, 0.35, 0.85], kind: "shop",
    desc: "Phố Đi Bộ — cửa hàng cao tầng, biển hiệu sáng, sàn thương mại." },
];
const DISTRICT_BY_ID = Object.fromEntries(DISTRICTS.map((d) => [d.id, d]));
function districtAt(x, z) {
  let best = DISTRICTS[0], bd = Infinity;
  for (const d of DISTRICTS) {
    const dd = (x - d.x) ** 2 + (z - d.z) ** 2;
    if (dd < bd) { bd = dd; best = d; }
  }
  return best;
}

// Mạng đường: trục chính qua tâm 8 khu + đường phụ + ngõ.
const ROADS = []; // {x1,z1,x2,z2,w,kind: main|sub|alley}
const roadV = (x, z1, z2, w, kind) => ROADS.push({ x1: x, z1, x2: x, z2, w, kind });
const roadH = (z, x1, x2, w, kind) => ROADS.push({ x1, z1: z, x2, z2: z, w, kind });
for (const x of [-120, -40, 40, 120]) roadV(x, -108, 96, 9, "main");
for (const z of [-60, 0, 60]) roadH(z, -148, 148, 9, "main");
for (const x of [-80, 0, 80]) roadV(x, -108, 108, 6, "sub");
for (const z of [-30, 30]) roadH(z, -148, 148, 6, "sub");
for (const x of [-140, -100, -60, -20, 20, 60, 100, 140]) roadV(x, -100, 100, 3.4, "alley");
for (const z of [-90, -45, -15, 15, 45, 90]) roadH(z, -148, 148, 3.4, "alley");
const WATER_Z = 102; // mặt nước bến cảng: z >= 102 và x trong dải ben-song
const WATER_X = { min: -10, max: 95 };
const inWater = (x, z) => z >= WATER_Z && x > WATER_X.min && x < WATER_X.max;
function onRoad(x, z, pad = 0) {
  for (const r of ROADS) {
    const hw = r.w / 2 + pad;
    if (r.x1 === r.x2) { if (Math.abs(x - r.x1) < hw && z > Math.min(r.z1, r.z2) - pad && z < Math.max(r.z1, r.z2) + pad) return r; }
    else if (Math.abs(z - r.z1) < hw && x > Math.min(r.x1, r.x2) - pad && x < Math.max(r.x1, r.x2) + pad) return r;
  }
  return null;
}
const nearDistrictCenter = (x, z, r) => DISTRICTS.some((d) => Math.hypot(x - d.x, z - d.z) < r);

// ---------------- Bố cục thế giới (dữ liệu, sinh 1 lần) ----------------
// items: {kind,x,z,rot,w,d,h,district,seed,...} — chunk nào chứa tâm thì
// chunk đó dựng mesh. colliders: AABB/tròn toàn cục cho va chạm + A*.
const items = [];
const colliders = [];
const interactables = []; // {id,kind,name,emoji,x,z,district,page?,desc}
const aabbC = (cx, cz, w, d, label) => ({ kind: "aabb", minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, label });
const circleC = (x, z, r, label) => ({ kind: "circle", x, z, r, label });

function addInteract(id, kind, name, emoji, x, z, page, desc) {
  const it = { id, kind, name, emoji, x, z, page, desc, district: districtAt(x, z).id };
  interactables.push(it);
  return it;
}

function buildLayout() {
  const R = rng(20261213);
  // --- Nhà / cửa hàng / kho / sạp theo ô lưới, tránh đường + tâm khu ---
  for (let gx = WORLD.minX + 8; gx < WORLD.maxX - 4; gx += 11) {
    for (let gz = WORLD.minZ + 8; gz < WORLD.maxZ - 4; gz += 11) {
      const x = gx + (R() - 0.5) * 3, z = gz + (R() - 0.5) * 3;
      if (onRoad(x, z, 4.6) || nearDistrictCenter(x, z, 13) || inWater(x, z - 4)) continue;
      const d = districtAt(x, z);
      const roll = R();
      if (d.kind === "park" && roll < 0.62) { // công viên: cây/bụi/ghế thay nhà
        items.push({ kind: "tree", x, z, s: 0.9 + R() * 0.9, district: d.id, seed: R() * 1e6 });
        colliders.push(circleC(x, z, 0.35, "tree"));
        continue;
      }
      if (roll < 0.16) { // cây xanh rải rác mọi khu
        items.push({ kind: "tree", x, z, s: 0.8 + R() * 0.7, district: d.id, seed: R() * 1e6 });
        colliders.push(circleC(x, z, 0.32, "tree"));
        continue;
      }
      const w = 6 + R() * 3.5, dep = 5.5 + R() * 3;
      const h = d.kind === "shop" ? 7 + R() * 7 : d.kind === "warehouse" ? 4.5 + R() * 2
        : d.kind === "house" ? 3.6 + R() * 2.6 : 4 + R() * 4;
      const kind = d.kind === "warehouse" ? "warehouse" : d.kind === "shop" ? "shop"
        : (d.kind === "stall" || d.kind === "night" || d.kind === "festival") && roll < 0.55 ? "stall" : "house";
      items.push({ kind, x, z, w, d: dep, h, district: d.id, seed: R() * 1e6,
        wall: d.wall[Math.floor(R() * d.wall.length)], roof: d.roof[Math.floor(R() * d.roof.length)] });
      colliders.push(aabbC(x, z, w, dep, kind));
    }
  }
  // --- Đèn đường dọc trục chính/phụ ---
  for (const r of ROADS) {
    if (r.kind === "alley") continue;
    const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1);
    const n = Math.floor(len / 18);
    for (let i = 1; i < n; i++) {
      const t = i / n, side = i % 2 ? 1 : -1;
      const x = lerp(r.x1, r.x2, t) + (r.x1 === r.x2 ? side * (r.w / 2 + 0.7) : 0);
      const z = lerp(r.z1, r.z2, t) + (r.x1 === r.x2 ? 0 : side * (r.w / 2 + 0.7));
      if (inWater(x, z + 2) || nearDistrictCenter(x, z, 9)) continue;
      items.push({ kind: "lamp", x, z, district: districtAt(x, z).id, seed: i * 7 + x });
      colliders.push(circleC(x, z, 0.22, "lamp"));
    }
  }
  // --- Đạo cụ riêng từng khu quanh tâm khu ---
  const prop = (kind, x, z, extra = {}) => {
    items.push({ kind, x, z, district: districtAt(x, z).id, seed: R() * 1e6, ...extra });
  };
  for (const d of DISTRICTS) {
    // Cổng chào + cột fast-travel ở mọi tâm khu
    prop("gate", d.x, d.z - 10, { district: d.id });
    colliders.push(circleC(d.x - 3.4, d.z - 10, 0.4, "gate"), circleC(d.x + 3.4, d.z - 10, 0.4, "gate"));
    prop("travelpost", d.x + 6.5, d.z + 5.5, { district: d.id });
    colliders.push(circleC(d.x + 6.5, d.z + 5.5, 0.45, "travelpost"));
    addInteract(d.id, "gate", `Cột dịch chuyển ${d.name}`, "🌀", d.x + 6.5, d.z + 5.5, "",
      "Dịch chuyển nhanh tới khu khác (phí do server quyết khi online).");
    // Sạp vòng quanh quảng trường tâm khu
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const x = d.x + Math.cos(a) * 11, z = d.z + Math.sin(a) * 11;
      if (onRoad(x, z, 1.2) || inWater(x, z + 3)) continue;
      prop("stall", x, z, { w: 3.4, d: 2.4, h: 2.6, district: d.id,
        wall: d.wall[i % d.wall.length], roof: d.roof[i % d.roof.length] });
      colliders.push(aabbC(x, z, 3.4, 2.4, "stall"));
    }
  }
  // pho-co (Hàng Rong): bảng nhiệm vụ + sạp của bạn + chợ
  prop("questboard", -126.5, -54.5); colliders.push(aabbC(-126.5, -54.5, 2.6, 0.6, "questboard"));
  addInteract("quest-board", "questboard", "Bảng Nhiệm Vụ Hàng Rong", "📜", -126.5, -54.5, "",
    "Nhiệm vụ khám phá 8 khu + nhận thưởng qua server.");
  prop("stall", -113, -65, { w: 4.2, d: 2.8, h: 3, district: "pho-co", wall: [0.98, 0.85, 0.55], roof: [0.85, 0.35, 0.22] });
  colliders.push(aabbC(-113, -65, 4.2, 2.8, "stall"));
  addInteract("my-stall", "stall", "Sạp Hàng Rong Của Bạn", "🏪", -113, -65, "city-pro.html",
    "Quản lý sạp, nhập hàng, bán hàng ở City Pro.");
  addInteract("shop-door", "shop", "Chợ Bán Đồ", "🧺", -127, -65, "shop.html", "Mua bán hàng hóa, bán đồ lấy tiền.");
  prop("shopfront", -127, -67.5, { w: 6, d: 4, h: 5, district: "pho-co", wall: [0.97, 0.8, 0.55], roof: [0.75, 0.3, 0.25] });
  colliders.push(aabbC(-127, -67.5, 6, 4, "shop"));
  // cho-ben-thanh (Chợ Đầu Mối): thùng hàng + điểm mua sỉ
  for (let i = 0; i < 14; i++) {
    const x = -120 + (R() - 0.5) * 36, z = 60 + (R() - 0.5) * 44;
    if (onRoad(x, z, 1) || nearDistrictCenter(x, z, 8)) continue;
    prop("crates", x, z); colliders.push(aabbC(x, z, 1.8, 1.8, "crates"));
  }
  addInteract("wholesale", "market", "Sàn Mua Sỉ Đầu Mối", "📦", -113, 66, "marketplace.html",
    "Mua sỉ / đăng bán trên sàn thương mại.");
  prop("stall", -113, 63.5, { w: 4.6, d: 3, h: 3.2, district: "cho-ben-thanh", wall: [0.92, 0.88, 0.78], roof: [0.35, 0.55, 0.75] });
  colliders.push(aabbC(-113, 63.5, 4.6, 3, "stall"));
  // khu-chung-cu (Dân Cư): nhà của bạn + hàng xóm
  addInteract("my-house", "house", "Nhà Của Bạn", "🏠", 47, -67, "house.html", "Mua/nâng cấp nhà, trang trí nội thất.");
  prop("house", 47, -70, { w: 7, d: 6, h: 5, district: "khu-chung-cu", wall: [0.98, 0.92, 0.8], roof: [0.7, 0.4, 0.3] });
  colliders.push(aabbC(47, -70, 7, 6, "house"));
  addInteract("neighbors", "house", "Khu Hàng Xóm", "🏘️", 33, -67, "neighborhood.html",
    "Thăm hàng xóm, tặng quà, thách đấu giao hữu.");
  prop("house", 33, -70, { w: 6.5, d: 5.5, h: 4.6, district: "khu-chung-cu", wall: [0.9, 0.95, 0.85], roof: [0.55, 0.45, 0.35] });
  colliders.push(aabbC(33, -70, 6.5, 5.5, "house"));
  // pho-di-bo (Thương Mại): trung tâm thương mại + kho đồ
  addInteract("mall", "shop", "Trung Tâm Thương Mại", "🏬", 120, 49, "marketplace.html",
    "Sàn thương mại: đăng bán, đấu giá, mua đồ hiếm.");
  prop("shopfront", 120, 46, { w: 12, d: 6, h: 11, district: "pho-di-bo", wall: [0.8, 0.88, 0.95], roof: [0.3, 0.35, 0.6] });
  colliders.push(aabbC(120, 46, 12, 6, "shop"));
  addInteract("inventory-door", "shop", "Kho Đồ & Trang Bị", "🎒", 111, 66, "inventory.html",
    "Xem túi đồ, trang bị thời trang.");
  prop("stall", 111, 63.5, { w: 4.2, d: 2.8, h: 3, district: "pho-di-bo", wall: [0.92, 0.85, 0.9], roof: [0.45, 0.4, 0.65] });
  colliders.push(aabbC(111, 63.5, 4.2, 2.8, "stall"));
  // lang-que (Quảng Trường): đài phun nước + ghế
  prop("fountain", -40, -60); colliders.push(circleC(-40, -60, 3.4, "fountain"));
  addInteract("plaza", "square", "Đài Phun Nước Quảng Trường", "⛲", -40, -55.8, "",
    "Điểm hẹn hò, chụp ảnh, sự kiện cộng đồng.");
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = -40 + Math.cos(a) * 7.5, z = -60 + Math.sin(a) * 7.5;
    prop("bench", x, z, { rot: -a }); colliders.push(circleC(x, z, 0.55, "bench"));
  }
  // pho-am-thuc (Chợ Đêm): đèn lồng + sân khấu
  for (let i = 0; i < 10; i++) {
    const x = -40 + (R() - 0.5) * 38, z = 60 + (R() - 0.5) * 44;
    if (onRoad(x, z, 0.6)) continue;
    prop("lanternpole", x, z); colliders.push(circleC(x, z, 0.25, "lantern"));
  }
  prop("stage", -32, 69); colliders.push(aabbC(-32, 69, 8, 5, "stage"));
  addInteract("night-stage", "event", "Sân Khấu Chợ Đêm", "🎤", -32, 65.5, "city-pro.html",
    "Sự kiện chợ đêm, biểu diễn, bán hàng đêm.");
  // khu-cong-nhan (Lễ Hội): rạp + vòng quay + cờ
  prop("tent", 112, -68); colliders.push(circleC(112, -68, 4.2, "tent"));
  prop("tent", 129, -52); colliders.push(circleC(129, -52, 3.6, "tent"));
  prop("ferris", 120, -48); colliders.push(aabbC(120, -48, 2, 2, "ferris"));
  addInteract("festival", "event", "Sân Lễ Hội", "🎪", 120, -54, "city-pro.html",
    "Lễ hội theo mùa, minigame, quà sự kiện.");
  for (let i = 0; i < 8; i++) prop("flagpole", 120 + (i - 3.5) * 4.4, -70);
  // ben-song (Bến Cảng): cầu tàu + thuyền + thùng cá (nước chặn đi bộ)
  for (const px of [24, 40, 56]) {
    prop("pier", px, 103);
    prop("boat", px + 4.5, 110, { rot: R() * 0.8 - 0.4 });
    prop("boat", px - 5, 113, { rot: R() * 0.8 - 0.4 });
  }
  for (let i = 0; i < 10; i++) {
    const x = 40 + (R() - 0.5) * 44, z = 78 + (R() - 0.5) * 26;
    if (onRoad(x, z, 1) || nearDistrictCenter(x, z, 8)) continue;
    prop("crates", x, z); colliders.push(aabbC(x, z, 1.8, 1.8, "crates"));
  }
  addInteract("port", "market", "Chợ Cá Bến Cảng", "🐟", 47, 93, "shop.html",
    "Hải sản tươi từ thuyền — mua bán ở Chợ.");
  prop("stall", 47, 95.5, { w: 4.6, d: 3, h: 3.2, district: "ben-song", wall: [0.88, 0.82, 0.7], roof: [0.35, 0.5, 0.65] });
  colliders.push(aabbC(47, 95.5, 4.6, 3, "stall"));
  // Tường biên nước: chặn đi xuống nước ngoài cầu tàu
  colliders.push(aabbC((WATER_X.min + WATER_X.max) / 2, WATER_Z + 9, WATER_X.max - WATER_X.min, 18, "water"));
}
buildLayout();

// Collider gần điểm (lọc theo lưới thô để va chạm rẻ khi đông vật).
const colliderGrid = new Map();
for (const c of colliders) {
  const cx = c.kind === "aabb" ? (c.minX + c.maxX) / 2 : c.x;
  const cz = c.kind === "aabb" ? (c.minZ + c.maxZ) / 2 : c.z;
  const key = `${Math.floor(cx / 20)},${Math.floor(cz / 20)}`;
  if (!colliderGrid.has(key)) colliderGrid.set(key, []);
  colliderGrid.get(key).push(c);
}
function collidersNear(x, z) {
  const out = [];
  const gx = Math.floor(x / 20), gz = Math.floor(z / 20);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const cell = colliderGrid.get(`${gx + i},${gz + j}`);
    if (cell) out.push(...cell);
  }
  return out;
}
/** Di chuyển trượt trục trong biên thế giới (không xuyên tường AABB). */
function moveActorPos(pos, dx, dz, r = ACTOR_RADIUS) {
  const near = collidersNear(pos.x, pos.z);
  let { x, z } = pos;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.08));
  const sx = dx / steps, sz = dz / steps;
  for (let i = 0; i < steps; i++) {
    const nx = clamp(x + sx, WORLD.minX + 1, WORLD.maxX - 1);
    if (!collides(nx, z, r, near)) x = nx;
    const nz = clamp(z + sz, WORLD.minZ + 1, WORLD.maxZ - 1);
    if (!collides(x, nz, r, near)) z = nz;
  }
  return { x, z };
}
const freePoint = (x, z, r = ACTOR_RADIUS) => {
  x = clamp(x, WORLD.minX + 1, WORLD.maxX - 1);
  z = clamp(z, WORLD.minZ + 1, WORLD.maxZ - 1);
  if (!collides(x, z, r, collidersNear(x, z))) return { x, z };
  for (let ring = 0.5; ring <= 6; ring += 0.5)
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 10) {
      const cx = clamp(x + Math.cos(a) * ring, WORLD.minX + 1, WORLD.maxX - 1);
      const cz = clamp(z + Math.sin(a) * ring, WORLD.minZ + 1, WORLD.maxZ - 1);
      if (!collides(cx, cz, r, collidersNear(cx, cz))) return { x: cx, z: cz };
    }
  return { x, z };
};

// ---------------- A* trên lưới 2m né collider ----------------
const GRID = 2, GW = Math.ceil((WORLD.maxX - WORLD.minX) / GRID), GH = Math.ceil((WORLD.maxZ - WORLD.minZ) / GRID);
let gridBlocked = null;
function buildGrid() {
  gridBlocked = new Uint8Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x = WORLD.minX + (i + 0.5) * GRID, z = WORLD.minZ + (j + 0.5) * GRID;
    if (collides(x, z, ACTOR_RADIUS + 0.12, collidersNear(x, z))) gridBlocked[j * GW + i] = 1;
  }
}
const cellOf = (x, z) => ({
  i: clamp(Math.floor((x - WORLD.minX) / GRID), 0, GW - 1),
  j: clamp(Math.floor((z - WORLD.minZ) / GRID), 0, GH - 1),
});
const cellCenter = (i, j) => ({ x: WORLD.minX + (i + 0.5) * GRID, z: WORLD.minZ + (j + 0.5) * GRID });
function nearestFreeCell(i, j) {
  if (!gridBlocked[j * GW + i]) return { i, j };
  for (let ring = 1; ring <= 6; ring++)
    for (let dj = -ring; dj <= ring; dj++) for (let di = -ring; di <= ring; di++) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
      if (!gridBlocked[nj * GW + ni]) return { i: ni, j: nj };
    }
  return { i, j };
}
function lineFree(a, b) {
  const d = dist2d(a, b), n = Math.max(2, Math.ceil(d / 0.7));
  for (let k = 1; k < n; k++) {
    const x = lerp(a.x, b.x, k / n), z = lerp(a.z, b.z, k / n);
    if (collides(x, z, ACTOR_RADIUS, collidersNear(x, z))) return false;
  }
  return true;
}
/** A* 8 hướng + làm mượt đường (bỏ điểm thừa khi đoạn thẳng trống).
 *  FALLBACK nội bộ: chỉ dùng khi pathfind-pro.js (window.PathPro) không
 *  tải được / lỗi / báo không có đường. Trả null khi thật sự không có
 *  đường (trước đây trả [goalPt] đi thẳng xuyên tường — bỏ). */
function findPathLegacy(from, to) {
  if (!gridBlocked) buildGrid();
  const goalPt = freePoint(to.x, to.z);
  if (lineFree(from, goalPt)) return [goalPt];
  const s = nearestFreeCell(...Object.values(cellOf(from.x, from.z)));
  const g = nearestFreeCell(...Object.values(cellOf(goalPt.x, goalPt.z)));
  const came = new Map(), gScore = new Map(), fScore = new Map(), closed = new Set();
  const key = (i, j) => j * GW + i;
  const h = (i, j) => Math.hypot(i - g.i, j - g.j);
  // Binary heap theo fScore (quét tuyến tính open-set là O(n^2), 40 NPC
  // pathfind xuyên map làm khựng frame rõ rệt — đo thật bằng probe).
  const heap = [];
  const fOf = (c) => fScore.get(key(c.i, c.j)) ?? Infinity;
  const heapPush = (c) => {
    heap.push(c);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (fOf(heap[parent]) <= fOf(heap[i])) break;
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
  };
  const heapPop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && fOf(heap[l]) < fOf(heap[m])) m = l;
        if (r < heap.length && fOf(heap[r]) < fOf(heap[m])) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  gScore.set(key(s.i, s.j), 0); fScore.set(key(s.i, s.j), h(s.i, s.j));
  heapPush(s);
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  let found = null, guard = 0;
  while (heap.length && guard++ < 30000) {
    const cur = heapPop();
    const ck = key(cur.i, cur.j);
    if (closed.has(ck)) continue;
    closed.add(ck);
    if (cur.i === g.i && cur.j === g.j) { found = cur; break; }
    for (const [di, dj, cost] of DIRS) {
      const ni = cur.i + di, nj = cur.j + dj;
      if (ni < 0 || nj < 0 || ni >= GW || nj >= GH || gridBlocked[key(ni, nj)]) continue;
      if (di && dj && (gridBlocked[key(cur.i + di, cur.j)] || gridBlocked[key(cur.i, cur.j + dj)])) continue;
      const nk = key(ni, nj), ng = (gScore.get(ck) ?? 0) + cost;
      if (ng < (gScore.get(nk) ?? Infinity)) {
        came.set(nk, cur); gScore.set(nk, ng); fScore.set(nk, ng + h(ni, nj));
        heapPush({ i: ni, j: nj });
      }
    }
  }
  if (!found) return null; // không có đường thật — caller báo toast/đợi
  const cells = [];
  let cur = found;
  while (cur) { cells.push(cur); cur = came.get(key(cur.i, cur.j)); }
  cells.reverse();
  let pts = cells.map((c) => cellCenter(c.i, c.j));
  pts.push(goalPt);
  // Làm mượt: nhảy tới điểm xa nhất còn nhìn thẳng được.
  const smooth = [];
  let anchor = from, idx = 0;
  while (idx < pts.length) {
    let far = idx;
    while (far + 1 < pts.length && lineFree(anchor, pts[far + 1])) far++;
    smooth.push(pts[far]); anchor = pts[far]; idx = far + 1;
  }
  return smooth;
}

// ---------------- PathPro A* (pathfind-pro.js) + fallback nội bộ ----------------
// Đội pathfinding cung cấp window.PathPro.createNav({...}) -> nav với
// findPath/findPathAsync/nearestTarget/setDynamicObstacles/invalidate/
// steer/cacheStats. File nạp bằng <script> thường trước module này.
// KHÔNG tải được / API lệch / ném lỗi -> fallback findPathLegacy ở trên
// (ghi rõ ở pathStats.engine + HUD debug + console), game không vỡ.
let navPro = null, navPortalPro = null, navProLevel = -1, navProAnnounced = false;
const pathStats = { engine: "chua-tai", calls: 0, fails: 0, npcCalls: 0,
  lastMs: 0, totalMs: 0, maxMs: 0, repaths: 0 };
function recordPathMs(ms, ok) {
  pathStats.calls++;
  if (!ok) pathStats.fails++;
  pathStats.lastMs = ms; pathStats.totalMs += ms;
  pathStats.maxMs = Math.max(pathStats.maxMs, ms);
}
/** Chi phí ô theo loại đường + khu: đường chính rẻ nhất (ưu tiên trục
 *  lớn), phụ vừa, ngõ đắt, ngoài đường đắt nhất; chợ đêm đông/nguy hiểm
 *  + chợ đầu mối + bến cảng + lễ hội đắt hơn; khu chưa mở khóa cấp đắt
 *  gấp bội (vẫn đi bộ vào ngắm cảnh được như thiết kế cũ, chỉ không
 *  ưu tiên xuyên qua). */
function navCostAt(x, z) {
  const road = onRoad(x, z);
  let cost = !road ? 2.3 : road.kind === "main" ? 0.55 : road.kind === "sub" ? 1.0 : 1.7;
  const d = districtAt(x, z);
  if (d.id === "pho-am-thuc") cost *= 1.55;        // chợ đêm: đông + nguy hiểm hơn
  else if (d.id === "cho-ben-thanh") cost *= 1.3;  // chợ đầu mối: xe đẩy/thùng hàng
  else if (d.id === "ben-song") cost *= 1.25;      // bến cảng: gần nước/cầu tàu
  else if (d.id === "khu-cong-nhan") cost *= 1.2;  // lễ hội: đông người
  if (store.s.level < d.unlockLevel) cost *= 2.6;  // khu chưa mở khóa cấp
  return cost;
}
/** Portal fast-travel giữa các cột dịch chuyển (travelpost) của 8 khu,
 *  khóa theo cấp khu đích. Cost cố ý CAO hơn đi bộ (quãng đường ×1.05 +
 *  phí/100): auto-walk không bao giờ tự ý trừ phí fast-travel của
 *  server — dịch chuyển vẫn là nút bấm tường minh trên bản đồ. Portal
 *  chỉ được A* chọn khi đường bộ thật sự bị chặn/không có; khi đó
 *  người chơi đi tới cổng rồi mới gọi fastTravel() thật (server quyết
 *  phí/khóa, offline thì đi bộ — xem pendingPortal ở updatePlayer). */
function navPortals() {
  const out = [];
  for (const a of DISTRICTS) for (const b of DISTRICTS) {
    if (a.id === b.id) continue;
    out.push({ x: a.x + 6.5, z: a.z + 5.5, toX: b.x + 6.5, toZ: b.z + 5.5,
      cost: Math.hypot(b.x - a.x, b.z - a.z) * 1.05 + b.fee / 100,
      oneWay: true, locked: store.s.level < b.unlockLevel,
      fromDistrict: a.id, toDistrict: b.id });
  }
  return out;
}
function createNavPro(withPortals) {
  return window.PathPro.createNav({
    minX: WORLD.minX, minZ: WORLD.minZ, maxX: WORLD.maxX, maxZ: WORLD.maxZ,
    cell: GRID, radius: ACTOR_RADIUS,
    isBlocked: (x, z, r) => collides(x, z, (r ?? ACTOR_RADIUS) + 0.12, collidersNear(x, z)),
    costAt: navCostAt,
    portals: withPortals ? navPortals() : [],
  });
}
/** Nav đi bộ (KHÔNG portal) là chính: đo thật cho thấy tuyến portal có
 *  thể được chọn khi đám NPC/vật cản động làm đường bộ đắt/tắc, và
 *  auto-walk tuyệt đối không được tự ý trừ phí fast-travel của server.
 *  Nav portal chỉ được thử khi đường bộ thật sự không có (xem
 *  findPathResult) và người chơi online — tới cổng mới gọi fastTravel
 *  tường minh. Cấp thay đổi -> dựng lại cả hai (khóa cấp/cost đổi). */
function ensureNavPro() {
  if (navPro && navProLevel === store.s.level) return navPro;
  if (typeof window === "undefined" || !window.PathPro?.createNav) {
    if (pathStats.engine !== "fallback-A*-noi-bo") {
      pathStats.engine = "fallback-A*-noi-bo";
      console.info("[street-world] PathPro không tải được (pathfind-pro.js) — dùng A* nội bộ fallback.");
    }
    return null;
  }
  try {
    navPro = createNavPro(false);
    navPortalPro = null; // dựng lười khi thật sự cần portal
    navProLevel = store.s.level;
    pathStats.engine = "PathPro";
    if (!navProAnnounced) {
      navProAnnounced = true;
      console.info("[street-world] PathPro A* sẵn sàng (cost đường/khu + portal fast-travel khóa cấp).");
    }
    return navPro;
  } catch (e) {
    console.warn("[street-world] PathPro.createNav lỗi — fallback A* nội bộ:", e);
    navPro = null; navPortalPro = null; pathStats.engine = "fallback-A*-noi-bo";
    return null;
  }
}
function ensurePortalNav() {
  if (!ensureNavPro()) return null;
  if (!navPortalPro) {
    try { navPortalPro = createNavPro(true); }
    catch (e) { console.warn("[street-world] PathPro portal nav lỗi:", e); return null; }
  }
  return navPortalPro;
}
/** Vật cản động đưa vào tìm đường người chơi: NPC đông + người chơi
 *  khác + thuyền bến cảng. Street-world hiện KHÔNG có xe traffic chạy
 *  trên đường (chỉ thuyền neo) — nếu đội khác gắn traffic qua
 *  window.__trafficVehicles/window.trafficVehicles ([{x,z,r|radius,
 *  vx,vz}]) thì tự được đưa vào đây. */
function dynamicObstacles(excludeNpc = null) {
  const list = [];
  const cx = me?.pos.x ?? 0, cz = me?.pos.z ?? 0;
  for (const npc of npcs) {
    if (npc === excludeNpc) continue;
    if (Math.hypot(npc.pos.x - cx, npc.pos.z - cz) > 48) continue;
    list.push({ x: npc.pos.x, z: npc.pos.z, r: 0.45, radius: 0.45,
      vx: Math.sin(npc.yaw) * npc.speed, vz: Math.cos(npc.yaw) * npc.speed, kind: "npc" });
  }
  for (const r of remotes.values())
    list.push({ x: r.pos.x, z: r.pos.z, r: 0.45, radius: 0.45, vx: 0, vz: 0, kind: "player" });
  for (const b of boats) {
    const p = b.root?.transform?.position;
    if (p) list.push({ x: p.x, z: p.z, r: 2.2, radius: 2.2, vx: 0, vz: 0, kind: "boat" });
  }
  const traffic = window.__trafficVehicles ?? window.trafficVehicles;
  if (Array.isArray(traffic)) for (const v of traffic) {
    const x = v?.x ?? v?.pos?.x, z = v?.z ?? v?.pos?.z;
    if (Number.isFinite(x) && Number.isFinite(z))
      list.push({ x, z, r: v.r ?? v.radius ?? 1.6, radius: v.r ?? v.radius ?? 1.6,
        vx: v.vx ?? 0, vz: v.vz ?? 0, kind: "vehicle" });
  }
  if (excludeNpc && me) // NPC tìm đường cũng né người chơi
    list.push({ x: me.pos.x, z: me.pos.z, r: 0.45, radius: 0.45, vx: me.vel.x, vz: me.vel.z, kind: "player" });
  return list;
}
const normalizePoints = (points) => (Array.isArray(points) ? points : [])
  .map((p) => Array.isArray(p) ? { x: p[0], z: p[1] } : { x: p?.x, z: p?.z ?? p?.y })
  .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.z));
const pathLengthOf = (from, points) => {
  let len = 0, prev = from;
  for (const p of points) { len += dist2d(prev, p); prev = p; }
  return len;
};
/** Đoạn nhảy portal = 2 waypoint liên tiếp cách nhau >30m VÀ hai đầu
 *  khớp cột dịch chuyển (travelpost) của hai khu khác nhau. Chỉ xét
 *  trên kết quả của nav portal: nav đi bộ không có portal nên đoạn
 *  thẳng dài do smoothing (đo thật 47m dọc đường chính) là đi bộ thật,
 *  không được nhận nhầm thành nhảy portal. */
function splitPortalJump(points) {
  const postOf = (pt) => DISTRICTS.find((d) =>
    Math.hypot(pt.x - (d.x + 6.5), pt.z - (d.z + 5.5)) < 3.5);
  for (let i = 0; i + 1 < points.length; i++) {
    if (dist2d(points[i], points[i + 1]) <= 30) continue;
    const a = postOf(points[i]), b = postOf(points[i + 1]);
    if (a && b && a.id !== b.id)
      return { walk: points.slice(0, i + 1),
        portal: { entry: points[i], exit: points[i + 1] }, rest: points.slice(i + 1) };
  }
  return null;
}
/** Tìm đường thống nhất: PathPro trước (dynamic obstacles + cost +
 *  portal), không được thì fallback A* nội bộ, cả hai không có ->
 *  {ok:false} để caller báo "Không tìm thấy đường" thay vì đứng im.
 *  opts: {dynamic, excludeNpc, allowPortal (chỉ người chơi, online),
 *  maxNodes}. Trả {ok,points,length,cost,ms,engine,portal?,reason?}. */
function findPathResult(from, to, opts = {}) {
  const t0 = performance.now();
  const goal = freePoint(to.x, to.z);
  const nav = ensureNavPro();
  if (nav) {
    // API thật: opts.dynamic = MẢNG vật cản cho lần tìm này (không phải
    // boolean); lớp động cấp nav do setDynamicObstacles đồng bộ định kỳ
    // ở update() (xe/thuyền/người chơi — NPC đưa theo từng lần tìm để
    // NPC không tự chặn chính mình).
    const dyn = opts.dynamic === false ? [] : dynamicObstacles(opts.excludeNpc ?? null);
    const attempt = (navObj, dynList, engineName, isPortalNav = false) => {
      const res = navObj.findPath({ x: from.x, z: from.z }, { x: goal.x, z: goal.z },
        { maxNodes: opts.maxNodes ?? 60000, dynamic: dynList, smooth: true });
      const points = normalizePoints(res?.points);
      if (!res?.ok || !points.length) return null;
      const ms = Number.isFinite(res.ms) ? res.ms : performance.now() - t0;
      const jump = isPortalNav ? splitPortalJump(points) : null;
      if (jump && !opts.allowPortal) return null; // NPC không dùng portal
      recordPathMs(ms, true);
      if (jump) return { ok: true, points: jump.walk, portal: jump.portal,
        length: pathLengthOf(from, jump.walk), cost: res.cost, ms, engine: engineName };
      return { ok: true, points,
        length: Number.isFinite(res.length) ? res.length : pathLengthOf(from, points),
        cost: res.cost, ms, engine: engineName };
    };
    try {
      // 1) Đi bộ + vật cản động. 2) Vật cản động là thoáng qua: đám đông
      // bịt kín hành lang thì thử lại không dynamic (steering + repath
      // khi bị chắn lo phần tránh người) thay vì rơi xuống A* cũ chậm.
      // 3) Chỉ khi đường bộ thật sự không có mới thử portal fast-travel
      // (người chơi + online + không bị suppress chống vòng lặp).
      const found = attempt(nav, dyn, "PathPro")
        ?? (dyn.length ? attempt(nav, [], "PathPro") : null)
        ?? (opts.allowPortal && ensurePortalNav()
          ? attempt(navPortalPro, [], "PathPro+portal", true) : null);
      if (found) return found;
      // PathPro báo không có đường: kiểm chứng lại bằng fallback trước
      // khi kết luận (tránh báo oan nếu lưới PathPro lệch collider).
    } catch (e) {
      console.warn("[street-world] PathPro.findPath lỗi — fallback A* nội bộ:", e);
      navPro = null; navPortalPro = null; pathStats.engine = "fallback-A*-noi-bo";
    }
  }
  const pts = findPathLegacy(from, goal);
  const ms = performance.now() - t0;
  if (pts?.length) {
    recordPathMs(ms, true);
    return { ok: true, points: pts, length: pathLengthOf(from, pts), ms,
      engine: "fallback-A*-noi-bo" };
  }
  recordPathMs(ms, false);
  return { ok: false, points: [], length: 0, ms, engine: pathStats.engine,
    reason: "no-path" };
}
/** Tương thích caller cũ: trả mảng waypoint ([] = không có đường). */
function findPath(from, to, opts) { return findPathResult(from, to, opts).points; }
/** Đích gần nhất theo chi phí đường thật (PathPro.nearestTarget) —
 *  shape trả về chưa chốt với đội pathfinding nên nhận diện phòng thủ
 *  (target trực tiếp / {target} / {index}); không nhận ra -> null để
 *  caller fallback khoảng cách thẳng. */
function nearestByPath(from, targets) {
  const nav = ensureNavPro();
  if (!nav?.nearestTarget || !targets?.length) return null;
  try {
    const res = nav.nearestTarget({ x: from.x, z: from.z }, targets, { dynamic: [] });
    const t = res?.target ?? res;
    if (t && typeof t === "object")
      return targets.find((x) => x === t || (t.id && x.id === t.id) ||
        (Number.isFinite(t.x) && Math.hypot(x.x - t.x, x.z - t.z) < 0.01)) ?? null;
    if (Number.isInteger(res?.index)) return targets[res.index] ?? null;
  } catch { /* fallback khoảng cách thẳng */ }
  return null;
}

// ---------------- Auto-walk: trạng thái, tuyến vẽ, hủy, repath ----------------
let autoDest = null;          // {x,z} đích cuối của auto-walk
let autoInfo = { length: 0, eta: 0, ms: 0, engine: "" };
let pendingPortal = null;     // {entry,exit,district,finalDest} chờ tới cổng
let portalSuppressUntil = 0;  // chống vòng lặp portal khi fastTravel fallback đi bộ
let repathCooldownUntil = 0, repathCheckTimer = 0, stuckTimer = 0;
let routeRoot = null, routeDots = [], routeDestMark = null, routeRefreshTimer = 0;
const ROUTE_DOT_MAX = 140;
function ensureRouteVisual() {
  if (routeRoot || !scene || !engine) return;
  routeRoot = scene.createRootEntity("RouteGuide");
  for (let i = 0; i < ROUTE_DOT_MAX; i++) {
    const dot = cyl(routeRoot, engine, "routeDot", 0.3, 0.3, 0.07, 0, -5, 0,
      [1, 0.78, 0.14], 12, false);
    dot.isActive = false;
    routeDots.push(dot);
  }
  routeDestMark = cyl(routeRoot, engine, "routeDest", 0.95, 0.95, 0.06, 0, -5, 0,
    [0.95, 0.35, 0.12], 20, false);
  routeDestMark.isActive = false;
}
/** Chấm sáng trên mặt đất dọc tuyến còn lại (cách nhau ~2.4m) + vòng đích. */
function layoutRouteDots() {
  ensureRouteVisual();
  if (!routeRoot) return;
  const pts = me && pathQueue.length ? [me.pos, ...pathQueue] : [];
  let placed = 0, travelled = 0, nextAt = 1.2;
  for (let i = 0; i + 1 < pts.length && placed < ROUTE_DOT_MAX; i++) {
    const a = pts[i], b = pts[i + 1], seg = dist2d(a, b);
    while (seg > 0 && nextAt <= travelled + seg && placed < ROUTE_DOT_MAX) {
      const d = nextAt - travelled, dot = routeDots[placed++];
      dot.isActive = true;
      dot.transform.setPosition(lerp(a.x, b.x, d / seg), 0.07, lerp(a.z, b.z, d / seg));
      nextAt += 2.4;
    }
    travelled += seg;
  }
  for (let i = placed; i < ROUTE_DOT_MAX; i++) routeDots[i].isActive = false;
  if (routeDestMark) {
    const dest = pendingPortal?.finalDest ?? autoDest;
    routeDestMark.isActive = !!(dest && (pathQueue.length || pendingPortal));
    if (dest) routeDestMark.transform.setPosition(dest.x, 0.06, dest.z);
  }
}
function hideRoute() {
  for (const dot of routeDots) dot.isActive = false;
  if (routeDestMark) routeDestMark.isActive = false;
}
const fmtEta = (sec) => sec < 60 ? `~${Math.max(1, Math.round(sec))} giây`
  : `~${Math.floor(sec / 60)} phút ${Math.round(sec % 60)} giây`;
function remainingRouteLength() {
  return me && pathQueue.length ? pathLengthOf(me.pos, pathQueue) : 0;
}
function updateAutoWalkHud() {
  const el = document.getElementById("sw-autowalk");
  if (!el) return;
  const active = !!(pathQueue.length || pendingPortal);
  el.classList.toggle("hidden", !active);
  if (!active) return;
  const len = remainingRouteLength();
  const eta = len / (autoRun ? 6.4 : 3.1);
  document.getElementById("sw-autowalk-info").textContent =
    `🧭 Còn ${Math.round(len)} m · ${fmtEta(eta)}`;
}
/** Hủy auto-walk triệt để: tuyến, đích, portal chờ, chấm vẽ, pill HUD.
 *  Gọi khi: nút ✕ Hủy, chạm joystick, WASD, Esc, teleport, server hiệu
 *  chỉnh vị trí, hủy đích nav-guide. Không tự xóa đích nav-guide (mũi
 *  tên) trừ khi caller yêu cầu — xem nút hủy trong wireInput. */
function cancelAutoWalk() {
  pathQueue = []; autoRun = false; autoDest = null; pendingPortal = null;
  navAutoFollow = false;
  hideRoute(); updateAutoWalkHud();
}
/** Tính lại đường tới đích hiện tại khi đoạn sắp đi bị NPC/xe/người
 *  chắn hoặc kẹt vật. Cooldown 2.5s chống repath liên tục; thất bại
 *  thì GIỮ tuyến cũ (không hủy, không toast spam). */
function tryRepath(reason) {
  if (!autoDest || time < repathCooldownUntil) return false;
  repathCooldownUntil = time + 2.5;
  const res = findPathResult(me.pos, autoDest, { dynamic: true,
    allowPortal: online.connected && !serverMissing && time > portalSuppressUntil });
  if (!res.ok || !res.points.length) return false;
  pathQueue = res.points;
  if (pathQueue.length && dist2d(me.pos, pathQueue[0]) < 0.3) pathQueue.shift();
  pendingPortal = res.portal
    ? { ...res.portal, district: districtAt(res.portal.exit.x, res.portal.exit.z).id,
        finalDest: { ...autoDest } }
    : null;
  autoInfo = { length: res.length, eta: res.length / 6.4, ms: res.ms, engine: res.engine };
  pathStats.repaths++;
  console.info(`[street-world] repath (${reason}) ${res.engine} ${res.ms.toFixed(1)}ms còn ${Math.round(res.length)}m`);
  layoutRouteDots(); updateAutoWalkHud();
  return true;
}
/** Đoạn đường sắp đi (tới waypoint + đoạn kế) có bị vật cản động chắn
 *  trong ~6m phía trước không (khoảng cách điểm-đoạn < r + 0.55). */
function routeBlockedAhead() {
  if (!pathQueue.length || !me) return false;
  const a = me.pos, b = pathQueue[0];
  const abx = b.x - a.x, abz = b.z - a.z, len2 = abx * abx + abz * abz;
  if (len2 < 0.04) return false;
  for (const o of dynamicObstacles()) {
    if (o.kind === "boat") continue;
    const t = clamp(((o.x - a.x) * abx + (o.z - a.z) * abz) / len2, 0, 1);
    if (t * Math.sqrt(len2) > 6) continue; // chỉ quan tâm 6m phía trước
    const px = a.x + abx * t, pz = a.z + abz * t;
    if (Math.hypot(o.x - px, o.z - pz) < o.r + 0.55) return true;
  }
  return false;
}
/** Steering tránh NPC/người khi auto-walk: ưu tiên nav.steer của
 *  PathPro (shape trả về nhận diện phòng thủ {x,z}|{vx,vz}), không có
 *  thì lực đẩy tránh cục bộ. Trả hướng đơn vị đã trộn với hướng đích. */
function steerDirection(desired) {
  const neighbors = [];
  for (const npc of npcs) {
    const d = dist2d(me.pos, npc.pos);
    if (d < 3.6) neighbors.push({ x: npc.pos.x, z: npc.pos.z, r: 0.45, radius: 0.45,
      vx: Math.sin(npc.yaw) * npc.speed, vz: Math.cos(npc.yaw) * npc.speed, kind: "npc" });
  }
  for (const r of remotes.values())
    if (dist2d(me.pos, r.pos) < 3.6)
      neighbors.push({ x: r.pos.x, z: r.pos.z, r: 0.45, radius: 0.45, vx: 0, vz: 0, kind: "player" });
  if (!neighbors.length) return desired;
  const nav = ensureNavPro();
  if (nav?.steer) {
    try {
      const s = nav.steer({ x: me.pos.x, z: me.pos.z },
        { x: desired.x, z: desired.z, vx: desired.x, vz: desired.z }, neighbors);
      const sx = s?.x ?? s?.vx, sz = s?.z ?? s?.vz;
      if (Number.isFinite(sx) && Number.isFinite(sz) && Math.hypot(sx, sz) > 0.01) {
        const l = Math.hypot(sx, sz);
        const bx = desired.x * 0.35 + (sx / l) * 0.65;
        const bz = desired.z * 0.35 + (sz / l) * 0.65;
        const bl = Math.hypot(bx, bz) || 1;
        return { x: bx / bl, z: bz / bl };
      }
    } catch { /* rơi xuống tránh cục bộ */ }
  }
  let ax = desired.x, az = desired.z;
  for (const n of neighbors) {
    const dx = me.pos.x - n.x, dz = me.pos.z - n.z, d = Math.hypot(dx, dz);
    if (d > 0.01 && d < 1.7) { const w = (1.7 - d) / 1.7 * 1.1; ax += (dx / d) * w; az += (dz / d) * w; }
  }
  const l = Math.hypot(ax, az) || 1;
  return { x: ax / l, z: az / l };
}
/** Cập nhật chấm tuyến + pill mét/ETA định kỳ khi đang auto-walk. */
function updateRouteVisual(dt) {
  if (!pathQueue.length && !pendingPortal) return;
  routeRefreshTimer -= dt;
  if (routeRefreshTimer > 0) return;
  routeRefreshTimer = 0.45;
  layoutRouteDots(); updateAutoWalkHud();
}

// ---------------- Trạng thái runtime ----------------
let engine, scene, camera, cameraEntity, lights;
let time = 0, frame = 0;
let me = null;               // {parts,pos,yaw,speed,vel,label,anim,emoteUntil}
let glbChar = null, glbState = "chua-tai"; // chua-tai|dang-tai|glb|procedural
let pathQueue = [];          // waypoint A* đang đi
let autoRun = false;
const keys = new Set();
const joy = { active: false, x: 0, y: 0 };
const cam = { yaw: 45, pitch: 50, size: 17, target: { x: -120, z: -54 }, follow: { x: -120, z: -54 } };
let serverOk = false, serverMissing = false, moveSeq = 0, lastSwMove = 0, lastSw = null;
let explored = new Set(JSON.parse(localStorage.getItem("hangrong.streetworld.explored") || "[]"));
let questState = null;       // từ swQuest/swState nếu server có
let iconsOpen = localStorage.getItem("hangrong.streetworld.icons") === "1";
let unreadChat = 0, chatOpen = false;
const remotes = new Map();   // id -> {parts,pos,target,yaw,speed,label,district}
const remotePool = [];       // pooling: tái dùng actor remote đã ẩn
const npcs = [];             // ~40 NPC lịch trình
const npcPool = [];
let ferrisWheel = null, fountainJet = null;
const boats = [];
const DARK_EDGE = [0.23, 0.18, 0.16]; // viền tối giả outline

// ---------------- Điều hướng (nav-guide.js) + sự kiện tutorial ----------------
// Mũi tên quanh nhân vật + nhãn "còn X m" realtime; đích nhanh = 8 khu +
// 20 điểm tương tác. nav-guide tự phát hr-action nav-set/nav-arrive;
// ở đây phát thêm move (>3m thật, 1 lần/phiên) / interact / map-open
// cho tutorial (đội B) nghe qua window.addEventListener("hr-action", …).
let navGuide = null, navTargetSource = null, questNavDismissed = false;
let navAutoFollow = false, navFeedTimer = 0, navFollowTimer = 0;
let movedDistance = 0, moveEventSent = false;
function emitHrAction(detail) {
  try { window.dispatchEvent(new CustomEvent("hr-action", { detail })); } catch { /* bỏ qua */ }
}
function navDestinations() {
  return [
    ...DISTRICTS.map((d) => ({ id: `district:${d.id}`, name: d.name, x: d.x, z: d.z,
      kind: "district", emoji: d.emoji })),
    ...interactables.map((it) => ({ id: `point:${it.id}`, name: it.name, x: it.x, z: it.z,
      kind: it.kind, emoji: it.emoji })),
  ];
}
/** Quest khám phá: gợi ý (không ép, không auto-path) khu chưa khám phá gần
 *  nhất. Không ghi đè đích user tự chọn; user hủy gợi ý thì thôi tới khi
 *  khám phá thêm khu / tới đích khác. silent: không phát nav-set. */
function suggestQuestTarget() {
  if (!navGuide || !me || questNavDismissed) return;
  if (navGuide.getTarget() && navTargetSource !== "quest") return;
  const candidates = DISTRICTS.filter((d) => !explored.has(d.id))
    .map((d) => ({ d, dist: Math.hypot(d.x - me.pos.x, d.z - me.pos.z) }))
    .filter(({ dist }) => dist > 6)
    .sort((a, b) => a.dist - b.dist);
  // Gần nhất theo chi phí đường thật (PathPro.nearestTarget) nếu có,
  // không thì khoảng cách thẳng như cũ.
  const byPath = nearestByPath(me.pos, candidates.map((c) => c.d));
  const next = (byPath && candidates.find((c) => c.d.id === byPath.id)) || candidates[0];
  if (!next) {
    if (navTargetSource === "quest") navGuide.clearTarget({ source: "quest-done" });
    return;
  }
  navGuide.setTarget(
    { id: `district:${next.d.id}`, name: next.d.name, x: next.d.x, z: next.d.z,
      kind: "district", emoji: next.d.emoji },
    { source: "quest", silent: true });
}
/** Click bản đồ/minimap: bắt dính đích có tên gần điểm chạm (<=14m) nếu có,
 *  đặt đích điều hướng + auto-path A* sẵn có tới đó. */
function setNavTargetFromMap(x, z, source) {
  const near = navDestinations()
    .map((d) => ({ d, dist: Math.hypot(d.x - x, d.z - z) }))
    .sort((a, b) => a.dist - b.dist)[0];
  const dest = near && near.dist <= 14 ? near.d
    : { id: `point:${Math.round(x)},${Math.round(z)}`, name: "Điểm đã chọn", x, z, kind: "point", emoji: "📍" };
  if (navGuide) navGuide.setTarget(dest, { source }); // onSetTarget lo auto-path
  else moveToPoint(dest.x, dest.z, true);
  return dest;
}
/** Nuôi danh sách người chơi cho nav-guide từ presence thật: online.players
 *  (area street-world), tọa độ presence mã hóa tỉ lệ -> decodePresence ra
 *  mét thật. Khu hiển thị suy từ tọa độ. blocked/hidden: presence hiện
 *  chưa gửi 2 cờ này, truyền qua nếu server bổ sung (nav-guide tự ẩn). */
function feedNavPlayers() {
  if (!navGuide) return;
  const list = [];
  for (const [id, pl] of online.players) {
    if (pl.area && pl.area !== "street-world") continue;
    const dp = decodePresence(pl);
    const d = districtAt(dp.x, dp.z);
    list.push({ id, name: pl.name, level: pl.level ?? 1,
      area: `${d.emoji} ${d.name}`, x: dp.x, z: dp.z,
      blocked: !!pl.blocked, hidden: !!pl.hidden });
  }
  navGuide.setPlayers(list);
}
function initNavGuide() {
  navGuide = createNavGuide({
    container: $("sw-stage"),
    getPlayerPos: () => ({ x: me.pos.x, z: me.pos.z }),
    // Chiếu hướng thế giới -> màn hình bằng chính camera isometric:
    // góc 0 = phải, dương xuôi chiều kim đồng hồ (quy ước nav-guide).
    getScreenDir: (dx, dz) => {
      const a = screenOf(me.pos.x, 0, me.pos.z);
      const b = screenOf(me.pos.x + dx, 0, me.pos.z + dz);
      return Math.atan2(b.y - a.y, b.x - a.x);
    },
    getPlayerScreenPos: () => screenOf(me.pos.x, 1.1, me.pos.z),
    // Sạp/cổng có collider: điểm đứng được gần nhất cách tâm đích ~2-3m.
    arriveRadius: 3.5,
    autoUpdate: false, // update() của game gọi navGuide.update() mỗi frame
    toast,
    onSetTarget: (target, meta) => {
      navTargetSource = meta.source;
      if (meta.source !== "quest") questNavDismissed = false;
      // User tự chọn đích (picker/bản đồ/minimap/nút quest) -> chạy tới luôn;
      // gợi ý quest tự động thì KHÔNG ép di chuyển.
      navAutoFollow = meta.source === "player-picker";
      if (["picker", "map", "minimap", "quest-button", "player-picker"].includes(meta.source))
        moveToPoint(target.x, target.z, true);
    },
    onClearTarget: (_target, meta) => {
      navTargetSource = null;
      navAutoFollow = false;
      if (meta.source === "picker-cancel") {
        questNavDismissed = true;
        cancelAutoWalk();
      }
    },
    onArrive: () => { navTargetSource = null; suggestQuestTarget(); },
  });
  navGuide.registerDestinations(navDestinations()); // 8 khu + 20 điểm
  feedNavPlayers();
  // Nút ✋ Tương tác của nav-guide (đủ gần người đang bám) -> bảng tương
  // tác người chơi sẵn có (bạn/hàng xóm/thách đấu/giao dịch/quà/chat).
  window.addEventListener("hr-player-interact", (e) => {
    const { id, name } = e.detail ?? {};
    const pl = online.players.get(id) ??
      [...online.players.values()].find((x) => x.name === name);
    const presence = pl ? { ...pl, ...decodePresence(pl) } : null;
    openInteractPlayer(name, { x: innerWidth / 2, y: innerHeight / 2 }, presence);
  });
  suggestQuestTarget();
}

// ---------------- Hướng dẫn tân thủ (tutorial.js) ----------------
// Gắn sau nav-guide: thẻ bước không khóa màn hình, nghe hr-action từ
// trang này (move/interact/map-open/nav-set/nav-arrive); nút "Đi tới"
// của tutorial phát hr-nav-target -> đặt đích điều hướng tương ứng.
let tutorial = null;
async function initTutorialModule() {
  try {
    const mod = await import("./tutorial.js");
    tutorial = mod.createTutorial({
      send: (action, payload) => online.social(action, payload),
      getCharacterId: () => `name:${store.s.name || "khach"}`,
      page: "street-world", showButton: false, // nút 🎓 trong cụm icon Menu
      onReward: (r) => toast(`🎓 Thưởng tân thủ: +${fmt(r?.claimedCash ?? 200000)} (server)`, 6000),
    });
    window.addEventListener("hr-nav-target", (e) => {
      const { name, kind } = e.detail ?? {};
      const dests = navDestinations();
      const byKind = { market: "district:cho-ben-thanh", square: "district:lang-que",
        questboard: "district:lang-que" };
      let dest = dests.find((d) => d.id === byKind[kind])
        ?? dests.filter((d) => d.kind === kind || d.name === name)
          .sort((a, b) => Math.hypot(a.x - me.pos.x, a.z - me.pos.z)
            - Math.hypot(b.x - me.pos.x, b.z - me.pos.z))[0]
        ?? dests[0];
      if (dest && navGuide) navGuide.setTarget(dest, { source: "tutorial" });
      if (dest) moveToPoint(dest.x, dest.z, true);
    });
    setTimeout(() => tutorial?.maybeAutoStart(), 1500);
  } catch { /* tutorial lỗi/thiếu không vỡ trang */ }
}

// ---------------- Âm thanh (audio-pro.js, đội âm thanh) ----------------
let audio = null;
const AUDIO_ZONE = { "pho-co": "pho", "cho-ben-thanh": "cho", "pho-am-thuc": "cho-dem",
  "ben-song": "ben-cang", "lang-que": "cong-vien", "khu-chung-cu": "dan-cu",
  "pho-di-bo": "thuong-mai", "khu-cong-nhan": "le-hoi" };
function sfx(name) { try { audio?.sfx?.(name); } catch { /* audio chua san sang */ } }
function playBgmFor(districtId) {
  try { audio?.playBgm?.(AUDIO_ZONE[districtId] ?? "pho"); } catch { /* bo qua */ }
}
function audioStateSafe() {
  try { return audio?.audioState?.() ?? { available: !!audio }; }
  catch { return { available: !!audio }; }
}
async function initAudioModule() {
  try {
    audio = await import("./audio-pro.js");
    audio.initAudio?.();
    // Nút 🔊 góc phải dưới cụm camera — không che joystick (trái) / BÁN (phải dưới).
    const holder = document.createElement("div");
    holder.id = "sw-audio-holder";
    holder.style.cssText = "position:absolute;right:8px;top:calc(218px + env(safe-area-inset-top));z-index:26;";
    $("sw-stage").appendChild(holder);
    try {
      const el = audio.mountAudioPanel?.(holder);
      if (el && el !== holder && !holder.contains(el)) holder.appendChild(el);
    } catch {
      try { audio.mountAudioPanel?.(); } catch { /* panel tu mount loi, bo qua */ }
    }
    playBgmFor(currentDistrict);
  } catch {
    audio = null; // audio-pro.js chua land: game chay binh thuong khong nhac
  }
}
const myOutfit = () => store.s.outfit ? sanitizeOutfit(store.s.outfit)
  : outfitFromLegacyChar(store.s.appearance.gender === "nam" ? 1 : 0);
const txId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
const chunkKey = (cx, cz) => `${cx},${cz}`;
const chunkOf = (x, z) => ({
  cx: clamp(Math.floor((x - WORLD.minX) / CHUNK), 0, CHUNKS_X - 1),
  cz: clamp(Math.floor((z - WORLD.minZ) / CHUNK), 0, CHUNKS_Z - 1),
});

// ---------------- Dựng mesh theo chunk ----------------
const activeChunks = new Map(); // key -> {root, detail:[], buildings:[], meshes}
let chunkQueue = [];

function plane(parent, name, w, d, x, y, z, c) {
  const e = parent.createChild(name);
  const r = e.addComponent(MeshRenderer);
  r.mesh = PrimitiveMesh.createPlane(engine, w, d);
  r.setMaterial(mat(engine, c, 0.95));
  r.receiveShadows = true; r.castShadows = false;
  e.transform.setPosition(x, y, z);
  return e;
}

function buildBuilding(parent, it, detail, buildings) {
  const g = parent.createChild(it.kind);
  g.transform.setPosition(it.x, 0, it.z);
  const { w, d, h } = it;
  const wallE = box(g, engine, "wall", w, h, d, 0, h / 2, 0, it.wall);
  // Nền tối + viền mái tối = outline giả
  box(g, engine, "plinth", w + 0.35, 0.32, d + 0.35, 0, 0.16, 0, DARK_EDGE, 0.9, false);
  const roofE = box(g, engine, "roof", w + 0.7, 0.34, d + 0.7, 0, h + 0.17, 0, it.roof);
  box(g, engine, "roofEdge", w + 0.78, 0.1, d + 0.78, 0, h + 0.02, 0, DARK_EDGE, 0.9, false);
  if (it.kind !== "stall") { // mái chóp cho nhà/kho/cửa hàng
    const cap = cone(g, engine, "roofCap", Math.max(w, d) * 0.62, Math.min(2.2, h * 0.32), 0, h + 0.34 + Math.min(1.1, h * 0.16), 0, it.roof, 4);
    cap.transform.setRotation(0, 45, 0);
    cap.transform.setScale(w / Math.max(w, d), 1, d / Math.max(w, d));
  }
  // Chi tiết LOD: cửa, cửa sổ, biển hiệu (ẩn khi chunk xa)
  const det = g.createChild("detail");
  box(det, engine, "door", 1.1, 2.0, 0.1, 0, 1.0, d / 2 + 0.03, [0.4, 0.28, 0.18], 0.7, false);
  const floors = Math.max(1, Math.floor(h / 2.4));
  for (let f = 0; f < floors; f++) {
    const y = 1.7 + f * 2.3;
    if (y > h - 0.5) break;
    for (const dx of [-w * 0.28, w * 0.28])
      box(det, engine, "win", 0.85, 1.0, 0.08, dx, y, d / 2 + 0.03, [0.45, 0.68, 0.88], 0.35, false);
  }
  if (it.kind === "shop" || it.kind === "stall" || it.kind === "warehouse") {
    const dist = DISTRICT_BY_ID[it.district];
    box(det, engine, "sign", w * 0.8, 0.55, 0.14, 0, Math.min(h - 0.4, 2.75), d / 2 + 0.12, dist.accent, 0.55, false);
    box(det, engine, "signStripe", w * 0.8, 0.12, 0.15, 0, Math.min(h - 0.4, 2.75) - 0.34, d / 2 + 0.12, [1, 1, 1], 0.55, false);
  }
  if (it.kind === "stall") { // dù + bàn hàng + thùng
    cyl(det, engine, "pole", 0.05, 0.05, 2.5, 0, 1.25, d / 2 + 0.9, [0.6, 0.6, 0.62], 8);
    cone(det, engine, "umbrella", 1.7, 0.55, 0, 2.65, d / 2 + 0.9, it.roof, 12);
    box(det, engine, "counter", w * 0.85, 0.85, 0.8, 0, 0.43, d / 2 + 0.55, [0.75, 0.55, 0.35]);
    box(det, engine, "goods", w * 0.7, 0.3, 0.6, 0, 1.0, d / 2 + 0.55,
      DISTRICT_BY_ID[it.district].accent, 0.7, false);
  }
  detail.push(det);
  buildings.push({ x: it.x, z: it.z, w, d, h, root: g, wallE, roofE, faded: false });
  return g;
}

function buildProp(parent, it, detail) {
  const g = parent.createChild(it.kind);
  g.transform.setPosition(it.x, 0, it.z);
  if (it.rot) g.transform.setRotation(0, (it.rot * 180) / Math.PI, 0);
  const dist = DISTRICT_BY_ID[it.district] ?? DISTRICTS[0];
  switch (it.kind) {
    case "tree": {
      const s = it.s ?? 1;
      cyl(g, engine, "trunk", 0.1 * s, 0.16 * s, 1.6 * s, 0, 0.8 * s, 0, [0.45, 0.32, 0.22], 8);
      ball(g, engine, "leaf1", 0.95 * s, 0, 2.15 * s, 0, [0.32, 0.72, 0.38], 0.92);
      const det = g.createChild("detail");
      ball(det, engine, "leaf2", 0.65 * s, 0.6 * s, 1.75 * s, 0.2 * s, [0.4, 0.8, 0.42], 0.9, false);
      ball(det, engine, "leaf3", 0.58 * s, -0.58 * s, 1.9 * s, -0.12 * s, [0.28, 0.65, 0.35], 0.9, false);
      detail.push(det);
      break;
    }
    case "lamp":
      cyl(g, engine, "pole", 0.06, 0.08, 3.4, 0, 1.7, 0, [0.3, 0.32, 0.36], 8);
      ball(g, engine, "bulb", 0.24, 0, 3.55, 0, [1, 0.9, 0.6], 1.1, false, 10);
      cone(g, engine, "cap", 0.4, 0.3, 0, 3.85, 0, dist.accent, 10, false);
      break;
    case "gate": { // cổng chào khu
      for (const dx of [-3.4, 3.4]) {
        cyl(g, engine, "pillar", 0.34, 0.42, 5.2, dx, 2.6, 0, dist.accent, 10);
        ball(g, engine, "orb", 0.42, dx, 5.5, 0, [1, 0.85, 0.4], 1, false, 12);
      }
      box(g, engine, "beam", 8.6, 0.9, 0.5, 0, 5.1, 0, dist.accent);
      box(g, engine, "beamEdge", 8.7, 0.14, 0.56, 0, 4.62, 0, DARK_EDGE, 0.9, false);
      box(g, engine, "beamStripe", 8.6, 0.2, 0.54, 0, 5.1, 0, [1, 1, 1], 0.6, false);
      break;
    }
    case "travelpost":
      cyl(g, engine, "base", 0.55, 0.7, 0.5, 0, 0.25, 0, [0.55, 0.5, 0.45], 12);
      cyl(g, engine, "pole", 0.09, 0.11, 2.6, 0, 1.7, 0, [0.35, 0.3, 0.28], 8);
      ball(g, engine, "crystal", 0.42, 0, 3.25, 0, [0.4, 0.85, 0.95], 1.25, false, 12);
      break;
    case "questboard":
      for (const dx of [-1.1, 1.1]) box(g, engine, "post", 0.14, 1.9, 0.14, dx, 0.95, 0, [0.45, 0.32, 0.22]);
      box(g, engine, "board", 2.7, 1.5, 0.12, 0, 1.65, 0, [0.98, 0.93, 0.8]);
      box(g, engine, "boardEdge", 2.85, 0.14, 0.16, 0, 2.44, 0, DARK_EDGE, 0.9, false);
      box(g, engine, "paper1", 0.6, 0.8, 0.05, -0.7, 1.65, 0.09, [1, 1, 1], 0.9, false);
      box(g, engine, "paper2", 0.6, 0.8, 0.05, 0.15, 1.6, 0.09, [1, 0.95, 0.8], 0.9, false);
      box(g, engine, "paper3", 0.6, 0.8, 0.05, 0.95, 1.7, 0.09, [0.95, 1, 0.95], 0.9, false);
      break;
    case "crates": {
      const R = rng(it.seed);
      for (let i = 0; i < 4; i++)
        box(g, engine, "crate", 0.95, 0.95, 0.95, (R() - 0.5) * 1.2, 0.48 + (i > 2 ? 0.95 : 0),
          (R() - 0.5) * 1.2, [0.78, 0.6, 0.38]);
      ball(g, engine, "sack", 0.5, 0.8, 0.42, 0.5, [0.9, 0.82, 0.62], 0.85);
      break;
    }
    case "fountain":
      cyl(g, engine, "basin", 3.3, 3.5, 0.7, 0, 0.35, 0, [0.85, 0.88, 0.9], 20);
      cyl(g, engine, "water", 3.0, 3.0, 0.18, 0, 0.72, 0, [0.35, 0.75, 0.95], 20, false);
      cyl(g, engine, "pillar", 0.32, 0.45, 1.9, 0, 1.3, 0, [0.9, 0.9, 0.88], 12);
      fountainJet = cone(g, engine, "jet", 0.55, 1.5, 0, 2.9, 0, [0.65, 0.9, 1], 12, false);
      ball(g, engine, "top", 0.4, 0, 2.45, 0, [0.35, 0.75, 0.95], 1, false, 12);
      break;
    case "bench":
      box(g, engine, "seat", 1.7, 0.12, 0.5, 0, 0.48, 0, [0.6, 0.42, 0.28]);
      box(g, engine, "back", 1.7, 0.45, 0.1, 0, 0.82, -0.24, [0.6, 0.42, 0.28]);
      for (const dx of [-0.7, 0.7]) box(g, engine, "leg", 0.12, 0.48, 0.45, dx, 0.24, 0, [0.35, 0.3, 0.28]);
      break;
    case "lanternpole":
      cyl(g, engine, "pole", 0.05, 0.07, 3.6, 0, 1.8, 0, [0.4, 0.3, 0.25], 8);
      for (let i = 0; i < 3; i++)
        ball(g, engine, "lantern", 0.26, (i - 1) * 0.55, 3.35 - Math.abs(i - 1) * 0.18, 0,
          [[0.98, 0.4, 0.3], [1, 0.8, 0.3], [0.95, 0.5, 0.75]][i], 1.15, false, 10);
      break;
    case "stage":
      box(g, engine, "deck", 8, 0.7, 5, 0, 0.35, 0, [0.55, 0.4, 0.3]);
      box(g, engine, "backdrop", 8, 3.6, 0.3, 0, 2.4, -2.4, [0.5, 0.3, 0.65]);
      box(g, engine, "roof", 8.6, 0.25, 5.6, 0, 4.4, 0, [0.75, 0.35, 0.55]);
      for (const dx of [-3.8, 3.8]) cyl(g, engine, "post", 0.09, 0.09, 4.4, dx, 2.2, 2.4, [0.4, 0.32, 0.28], 8);
      break;
    case "tent": {
      const r = it.x < 120 ? 4.2 : 3.6;
      cyl(g, engine, "wall", r, r, 2.2, 0, 1.1, 0, [0.98, 0.95, 0.9], 16);
      cone(g, engine, "roof", r + 0.5, 2.4, 0, 3.4, 0, [0.9, 0.45, 0.6], 16);
      cyl(g, engine, "pole", 0.05, 0.05, 1.4, 0, 5.1, 0, [0.5, 0.4, 0.3], 6, false);
      cone(g, engine, "flag", 0.42, 0.8, 0.3, 5.55, 0, [0.98, 0.8, 0.25], 4, false);
      break;
    }
    case "ferris": {
      for (const dx of [-1.6, 1.6]) {
        const leg = cyl(g, engine, "leg", 0.14, 0.18, 7.5, dx, 3.4, 0, [0.45, 0.5, 0.6], 8);
        leg.transform.setRotation(0, 0, dx > 0 ? 14 : -14);
      }
      ferrisWheel = g.createChild("wheel");
      ferrisWheel.transform.setPosition(0, 7.2, 0);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const spoke = box(ferrisWheel, engine, "spoke", 0.12, 5.6, 0.12, 0, 0, 0, [0.85, 0.85, 0.9], 0.6, false);
        spoke.transform.setRotation(0, 0, (a * 180) / Math.PI);
        box(ferrisWheel, engine, "cabin", 0.85, 0.85, 0.85, Math.sin(a) * 2.8, Math.cos(a) * 2.8, 0,
          [[0.95, 0.45, 0.4], [0.4, 0.75, 0.95], [0.98, 0.8, 0.3], [0.5, 0.85, 0.5]][i % 4], 0.7, false);
      }
      ball(ferrisWheel, engine, "hub", 0.45, 0, 0, 0, [0.98, 0.8, 0.3], 1, false, 12);
      break;
    }
    case "flagpole":
      cyl(g, engine, "pole", 0.05, 0.07, 4.6, 0, 2.3, 0, [0.85, 0.85, 0.88], 8);
      box(g, engine, "flag", 1.1, 0.65, 0.05, 0.58, 4.15, 0, dist.accent, 0.8, false);
      break;
    case "pier":
      box(g, engine, "deck", 3.2, 0.35, 14, 0, 0.55, 4, [0.62, 0.47, 0.32]);
      for (const dz of [-1, 3, 7, 10]) for (const dx of [-1.4, 1.4])
        cyl(g, engine, "pile", 0.14, 0.14, 1.1, dx, 0.1, dz, [0.45, 0.35, 0.25], 8);
      break;
    case "boat": {
      const hull = box(g, engine, "hull", 2.0, 0.9, 5.2, 0, 0.35, 0, [0.55, 0.38, 0.25]);
      hull.transform.setScale(1, 1, 1);
      cone(g, engine, "bow", 1.0, 1.6, 0, 0.45, 3.2, [0.6, 0.42, 0.28], 4).transform.setRotation(90, 45, 0);
      box(g, engine, "cabin", 1.5, 1.0, 1.8, 0, 1.25, -0.6, [0.95, 0.92, 0.85]);
      box(g, engine, "roof", 1.7, 0.16, 2.0, 0, 1.85, -0.6, [0.35, 0.5, 0.65], 0.8, false);
      cyl(g, engine, "mast", 0.05, 0.06, 3.2, 0, 2.2, 1.4, [0.45, 0.35, 0.25], 6, false);
      boats.push({ root: g, baseY: 0, phase: it.seed % 6.28 });
      break;
    }
    default: break;
  }
  return g;
}

function buildChunk(cx, cz) {
  const key = chunkKey(cx, cz);
  if (activeChunks.has(key)) return;
  const root = scene.createRootEntity(`Chunk-${key}`);
  const detail = [], buildings = [];
  const x0 = WORLD.minX + cx * CHUNK, z0 = WORLD.minZ + cz * CHUNK;
  const ccx = x0 + CHUNK / 2, ccz = z0 + CHUNK / 2;
  const dist = districtAt(ccx, ccz);
  // Nền khu + nước bến cảng
  plane(root, "ground", CHUNK, CHUNK, ccx, 0, ccz, dist.ground);
  if (z0 + CHUNK > WATER_Z && x0 + CHUNK > WATER_X.min && x0 < WATER_X.max) {
    const wz0 = Math.max(z0, WATER_Z), wd = z0 + CHUNK - wz0;
    const wx0 = Math.max(x0, WATER_X.min), wx1 = Math.min(x0 + CHUNK, WATER_X.max);
    const water = plane(root, "water", wx1 - wx0, wd, (wx0 + wx1) / 2, 0.06, wz0 + wd / 2, [0.25, 0.65, 0.92]);
    const wr = water.getComponent(MeshRenderer);
    const wm = mat(engine, [0.25, 0.65, 0.92], 0.25, false);
    wm.isTransparent = true;
    wm.baseColor = new Color(0.12, 0.45, 0.8, 0.86);
    wr.setMaterial(wm);
    plane(root, "quay", wx1 - wx0, 1.6, (wx0 + wx1) / 2, 0.09, WATER_Z - 0.8, [0.72, 0.68, 0.6]);
  }
  // Quảng trường tâm khu (sàn lát tròn-ish) nếu chunk chứa tâm khu
  for (const d of DISTRICTS) {
    if (d.x >= x0 && d.x < x0 + CHUNK && d.z >= z0 && d.z < z0 + CHUNK) {
      plane(root, "plaza", 19, 19, d.x, 0.03, d.z, [0.94, 0.88, 0.74]);
      plane(root, "plazaRing", 20.2, 20.2, d.x, 0.015, d.z, d.accent);
    }
  }
  // Đoạn đường cắt qua chunk (+ vạch kẻ giữa đường chính)
  for (const r of ROADS) {
    const vertical = r.x1 === r.x2;
    if (vertical) {
      if (r.x1 < x0 - r.w / 2 || r.x1 > x0 + CHUNK + r.w / 2) continue;
      const za = Math.max(Math.min(r.z1, r.z2), z0), zb = Math.min(Math.max(r.z1, r.z2), z0 + CHUNK);
      if (zb <= za) continue;
      plane(root, "road", r.w, zb - za, r.x1, 0.045, (za + zb) / 2,
        r.kind === "main" ? [0.42, 0.42, 0.46] : r.kind === "sub" ? [0.52, 0.5, 0.48] : [0.78, 0.7, 0.58]);
      if (r.kind !== "alley")
        for (let z = za + 3; z < zb - 1; z += 7)
          plane(root, "dash", 0.28, 1.8, r.x1, 0.06, z, [0.98, 0.95, 0.8]);
    } else {
      if (r.z1 < z0 - r.w / 2 || r.z1 > z0 + CHUNK + r.w / 2) continue;
      const xa = Math.max(Math.min(r.x1, r.x2), x0), xb = Math.min(Math.max(r.x1, r.x2), x0 + CHUNK);
      if (xb <= xa) continue;
      plane(root, "road", xb - xa, r.w, (xa + xb) / 2, 0.045, r.z1,
        r.kind === "main" ? [0.42, 0.42, 0.46] : r.kind === "sub" ? [0.52, 0.5, 0.48] : [0.78, 0.7, 0.58]);
      if (r.kind !== "alley")
        for (let x = xa + 3; x < xb - 1; x += 7)
          plane(root, "dash", 1.8, 0.28, x, 0.06, r.z1, [0.98, 0.95, 0.8]);
    }
  }
  // Vật thể có tâm trong chunk
  for (const it of items) {
    if (it.x < x0 || it.x >= x0 + CHUNK || it.z < z0 || it.z >= z0 + CHUNK) continue;
    if (["house", "shop", "warehouse", "stall", "shopfront"].includes(it.kind))
      buildBuilding(root, it, detail, buildings);
    else buildProp(root, it, detail);
  }
  let meshes = 0;
  const count = (e) => { if (e.getComponent(MeshRenderer)) meshes++; for (const c of e.children) count(c); };
  count(root);
  activeChunks.set(key, { root, detail, buildings, meshes, cx, cz, detailOn: true });
}

function unloadChunk(key) {
  const ch = activeChunks.get(key);
  if (!ch) return;
  ch.root.destroy();
  activeChunks.delete(key);
  // Vật anim đặc biệt thuộc chunk vừa unload thì bỏ tham chiếu
  if (ferrisWheel && !ferrisWheel.parent) ferrisWheel = null;
  if (fountainJet && !fountainJet.parent) fountainJet = null;
  for (let i = boats.length - 1; i >= 0; i--) if (!boats[i].root.parent) boats.splice(i, 1);
}

/** Streaming: giữ chunk quanh người chơi, hàng đợi dựng dần, unload xa. */
function updateChunks(force = false) {
  if (!me) return;
  const { cx, cz } = chunkOf(me.pos.x, me.pos.z);
  const want = new Set();
  for (let nx = Math.max(0, cx - CHUNK_RADIUS - 1); nx <= Math.min(CHUNKS_X - 1, cx + CHUNK_RADIUS + 1); nx++)
    for (let nz = Math.max(0, cz - CHUNK_RADIUS - 1); nz <= Math.min(CHUNKS_Z - 1, cz + CHUNK_RADIUS + 1); nz++) {
      // Chỉ dựng chunk mà mép gần nhất cách người chơi <= 38m (vùng nhìn
      // isometric ~30m + đệm): thường 4-6 chunk thay vì 9 chunk cứng.
      const x0 = WORLD.minX + nx * CHUNK, z0 = WORLD.minZ + nz * CHUNK;
      const dx = Math.max(x0 - me.pos.x, 0, me.pos.x - (x0 + CHUNK));
      const dz = Math.max(z0 - me.pos.z, 0, me.pos.z - (z0 + CHUNK));
      if (Math.hypot(dx, dz) <= 38) want.add(chunkKey(nx, nz));
    }
  for (const key of [...activeChunks.keys()]) if (!want.has(key)) unloadChunk(key);
  chunkQueue = [...want].filter((k) => !activeChunks.has(k))
    .sort((a, b) => {
      const [ax, az] = a.split(",").map(Number), [bx, bz] = b.split(",").map(Number);
      return (Math.abs(ax - cx) + Math.abs(az - cz)) - (Math.abs(bx - cx) + Math.abs(bz - cz));
    });
  // Dựng ngay chunk chứa người chơi + kề gần nhất; còn lại rải theo frame.
  const budget = force ? 9 : 2;
  for (let n = 0; n < budget && chunkQueue.length; n++) {
    const [qx, qz] = chunkQueue.shift().split(",").map(Number);
    buildChunk(qx, qz);
  }
  // LOD: chi tiết chỉ hiện ở chunk gần (tâm chunk < 52m)
  for (const ch of activeChunks.values()) {
    const ccx = WORLD.minX + ch.cx * CHUNK + CHUNK / 2;
    const ccz = WORLD.minZ + ch.cz * CHUNK + CHUNK / 2;
    const on = Math.hypot(ccx - me.pos.x, ccz - me.pos.z) < 52;
    if (on !== ch.detailOn) {
      ch.detailOn = on;
      for (const det of ch.detail) det.isActive = on;
      const walk = (e) => {
        const r = e.getComponent(MeshRenderer);
        if (r) {
          if (r._swCast === undefined) r._swCast = r.castShadows;
          r.castShadows = on ? r._swCast : false;
        }
        for (const c of e.children) walk(c);
      };
      walk(ch.root);
    }
  }
}
function chunkStats() {
  let meshes = 0;
  for (const ch of activeChunks.values()) meshes += ch.meshes;
  return { active: activeChunks.size, total: CHUNK_TOTAL, queued: chunkQueue.length, meshes };
}

/** Nhà che người chơi (nằm giữa camera isometric và người chơi) -> mờ. */
let occlusionTimer = 0;
function updateOcclusion(dt) {
  occlusionTimer -= dt;
  if (occlusionTimer > 0 || !me) return;
  occlusionTimer = 0.16;
  // Hướng từ người chơi về phía camera trên mặt đất (yaw camera).
  const yawRad = (cam.yaw * Math.PI) / 180;
  const dirX = Math.sin(yawRad), dirZ = Math.cos(yawRad);
  for (const ch of activeChunks.values()) {
    for (const b of ch.buildings) {
      const dx = b.x - me.pos.x, dz = b.z - me.pos.z;
      const along = dx * dirX + dz * dirZ;          // >0: phía camera
      const side = Math.abs(dx * dirZ - dz * dirX);  // lệch ngang
      const shouldFade = along > 0.5 && along < 13 && side < Math.max(b.w, b.d) * 0.75 && b.h > 2.6;
      if (shouldFade === b.faded) continue;
      b.faded = shouldFade;
      for (const e of [b.wallE, b.roofE]) {
        const r = e.getComponent(MeshRenderer);
        if (!r) continue;
        if (shouldFade) {
          if (!e._swOrigMat) e._swOrigMat = r.getMaterial();
          const orig = e._swOrigMat;
          const m = new PBRMaterial(engine);
          m.baseColor = new Color(orig.baseColor.r, orig.baseColor.g, orig.baseColor.b, 0.28);
          m.roughness = orig.roughness; m.metallic = 0; m.isTransparent = true;
          r.setMaterial(m);
          r.castShadows = false;
        } else if (e._swOrigMat) {
          r.setMaterial(e._swOrigMat);
          r.castShadows = true;
        }
      }
    }
  }
}

// ---------------- Nhãn tên / bong bóng ----------------
function makeLabel(html, cls = "sw-tag") {
  const el = document.createElement("div");
  el.className = cls;
  el.innerHTML = html;
  $("sw-labels").appendChild(el);
  return el;
}
const _v3 = new Vector3();
function screenOf(x, y, z) {
  const canvas = $("sw-canvas");
  camera.worldToScreenPoint(_v3.set(x, y, z), _v3);
  const scale = canvas.width > 0 && canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
  return { x: _v3.x / scale, y: _v3.y / scale };
}
function placeLabelAt(el, x, y, z, farDist = 34) {
  if (!el || !me) return;
  const far = Math.hypot(x - me.pos.x, z - me.pos.z) > farDist;
  el.style.display = far ? "none" : "";
  if (far) return;
  const p = screenOf(x, y, z);
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
}
function bubble(actor, text, ms = 3200) {
  if (!actor) return;
  actor.bubble?.remove();
  actor.bubble = makeLabel(esc(text), "sw-bubble");
  actor.bubbleUntil = time + ms / 1000;
  placeLabelAt(actor.bubble, actor.pos.x, 2.2, actor.pos.z);
}

// ---------------- NPC lịch trình (~40) ----------------
const NPC_NAMES = ["Cô Ba", "Chú Tư", "Bé Na", "Anh Hùng", "Chị Lan", "Ông Sáu", "Cô Út", "Anh Tuấn",
  "Chị Mai", "Bác Năm", "Cô Hạnh", "Chú Bình", "Bé Tí", "Chị Thảo", "Anh Dũng", "Cô Phượng",
  "Ông Bảy", "Chị Ngọc", "Anh Khải", "Cô Duyên"];
const NPC_LINES = ["Hôm nay chợ đông ghê!", "Mua ủng hộ tui nha!", "Đi dạo quanh khu này thích lắm.",
  "Nghe nói chợ đêm có sân khấu mới.", "Cá bến cảng tươi lắm đó!", "Lễ hội sắp tới rồi, nôn quá!",
  "Quảng trường mát ghê.", "Hàng mới về, ghé xem đi!", "Đi bộ khỏe người lắm bạn ơi.",
  "Khu thương mại giảm giá kìa!"];
function spawnNpcs() {
  const R = rng(777);
  for (let i = 0; i < 40; i++) {
    const home = DISTRICTS[i % DISTRICTS.length];
    const away = DISTRICTS[Math.floor(R() * DISTRICTS.length)];
    const start = freePoint(home.x + (R() - 0.5) * 16, home.z + (R() - 0.5) * 16);
    const outfit = npcOutfit(i * 37 + 11);
    const built = buildCharacterModel(engine, scene.createRootEntity("NpcRoot"), outfit);
    const npc = {
      parts: built.parts, built, pos: { ...start }, yaw: R() * 6.28, speed: 0,
      name: NPC_NAMES[i % NPC_NAMES.length], home: home.id,
      // Lịch trình: vòng điểm giữa các khu (đi tuyến đường chính qua A*)
      route: [home, away, DISTRICTS[Math.floor(R() * DISTRICTS.length)], home],
      routeIdx: 1, path: [], waitUntil: 0.4 + i * 0.33, talkUntil: 0, label: null, bubble: null, bubbleUntil: 0,
      line: NPC_LINES[i % NPC_LINES.length], visible: true,
    };
    npc.label = makeLabel(`${home.emoji} ${esc(npc.name)}`);
    npc.parts.root.transform.setPosition(npc.pos.x, 0, npc.pos.z);
    npcs.push(npc);
  }
}
let npcPathInFlight = 0;
function requestNpcPath(npc, target) {
  // NPC lịch trình dùng A* mới: PathPro.findPathAsync chia khung hình
  // (tối đa 3 chuyến đang bay, token hủy kết quả cũ) để 40 NPC không
  // giật; không có async/fallback thì đồng bộ nhưng ngân sách/frame
  // ở updateNpcs vẫn giới hạn. Không có đường -> đợi rồi bỏ đích này,
  // không đi thẳng xuyên nhà như bản cũ.
  const nav = ensureNavPro();
  const apply = (res) => {
    npc.pathPending = false;
    const points = res?.ok ? normalizePoints(res.points) : [];
    if (points.length) { npc.path = points; return; } // nav đi bộ: không portal
    const legacy = findPathLegacy(npc.pos, target);
    if (legacy?.length) npc.path = legacy;
    else { npc.path = []; npc.waitUntil = time + 2 + Math.random() * 2; }
  };
  if (nav?.findPathAsync && npcPathInFlight < 3) {
    npc.pathPending = true;
    if (npc.pathTokenObj) npc.pathTokenObj.cancelled = true; // hủy chuyến cũ
    const tokenObj = (npc.pathTokenObj = { cancelled: false });
    const gen = (npc.pathToken = (npc.pathToken ?? 0) + 1);
    npcPathInFlight++;
    pathStats.npcCalls++;
    try {
      const r = nav.findPathAsync({ x: npc.pos.x, z: npc.pos.z },
        { x: target.x, z: target.z },
        { token: tokenObj, smooth: true,
          dynamic: me ? [{ x: me.pos.x, z: me.pos.z, r: 0.45 }] : [] });
      if (r?.then) {
        r.then((res) => { npcPathInFlight--; if (npc.pathToken === gen && !tokenObj.cancelled) apply(res); })
         .catch(() => { npcPathInFlight--; if (npc.pathToken === gen) apply(null); });
        return;
      }
      npcPathInFlight--;
      apply(r);
      return;
    } catch { npcPathInFlight--; npc.pathPending = false; /* rơi xuống đồng bộ */ }
  }
  pathStats.npcCalls++;
  const res = findPathResult(npc.pos, target, { dynamic: false, excludeNpc: npc });
  if (res.ok && res.points.length) npc.path = res.points;
  else { npc.path = []; npc.waitUntil = time + 2 + Math.random() * 2; }
}
function updateNpcs(dt) {
  let pathBudget = 2; // tối đa 2 lần khởi động A* NPC mỗi frame, tránh khựng
  for (const npc of npcs) {
    const dMe = dist2d(npc.pos, me.pos);
    // Pooling/LOD: NPC xa > 70m ẩn mesh + nhãn, chỉ cập nhật lịch trình thô.
    const vis = dMe < 70;
    if (vis !== npc.visible) {
      npc.visible = vis;
      npc.parts.root.isActive = vis;
      if (npc.label) npc.label.style.display = vis ? "" : "none";
      if (!vis) npcPool.push(npc); else npcPool.splice(npcPool.indexOf(npc), 1);
    }
    if (time < npc.waitUntil) { npc.speed = 0; }
    else {
      if (npc.pathPending) { npc.speed = 0; }
      else if (!npc.path.length && pathBudget-- <= 0) { npc.speed = 0; }
      else if (!npc.path.length) {
        const dest = npc.route[npc.routeIdx % npc.route.length];
        const target = freePoint(dest.x + (Math.sin(npc.routeIdx * 12.9 + npc.pos.x) * 7),
          dest.z + (Math.cos(npc.routeIdx * 7.7 + npc.pos.z) * 7));
        npc.routeIdx++;
        requestNpcPath(npc, target);
      }
      const wp = npc.path[0];
      if (wp) {
        const d = dist2d(npc.pos, wp);
        if (d < 0.45) npc.path.shift();
        else {
          const sp = 1.55;
          let dx = ((wp.x - npc.pos.x) / d) * sp * dt, dz = ((wp.z - npc.pos.z) / d) * sp * dt;
          for (const other of npcs) { // tách nhẹ khỏi NPC kề bên (<0.9m)
            if (other === npc || !other.visible) continue;
            const ox = npc.pos.x - other.pos.x, oz = npc.pos.z - other.pos.z;
            const od = Math.hypot(ox, oz);
            if (od > 0.01 && od < 0.9) { dx += (ox / od) * 0.5 * dt; dz += (oz / od) * 0.5 * dt; }
          }
          npc.pos = moveActorPos(npc.pos, dx, dz);
          npc.speed = sp;
          faceToward(npc, wp.x, wp.z, dt, 8);
        }
      }
      if (!npc.path.length && npc.speed > 0) { // tới nơi: dừng nói chuyện
        npc.waitUntil = time + 3 + Math.random() * 5;
        npc.speed = 0;
        if (npc.visible && dMe < 30) {
          setAnim(npc.parts, "Talk", time, 2.6);
          bubble(npc, npc.line, 3400);
        }
      }
    }
    if (npc.visible) {
      npc.parts.root.transform.setPosition(npc.pos.x, 0, npc.pos.z);
      if (dMe < 46) updateAnim(npc.parts, dt, time, npc.speed);
      placeLabelAt(npc.label, npc.pos.x, 1.85, npc.pos.z, 36);
      if (npc.bubble) {
        if (time > npc.bubbleUntil) { npc.bubble.remove(); npc.bubble = null; }
        else placeLabelAt(npc.bubble, npc.pos.x, 2.2, npc.pos.z, 36);
      }
    }
  }
}
function faceToward(a, tx, tz, dt, rate = 12) {
  const target = Math.atan2(tx - a.pos.x, tz - a.pos.z);
  let d = target - a.yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  a.yaw += d * Math.min(1, dt * rate);
  a.parts.root.transform.setRotation(0, (a.yaw * 180) / Math.PI, 0);
}

// ---------------- Người chơi + GLB + emote ----------------
const EMOTE_POSE = { Talk: "Talk", Wave: "Wave", Interact: "Interact", Buy: "Shop",
  Sell: "Shop", Carry: "Gift", Sit: "Sit", Happy: "Happy", Idle: "Idle" };
function playEmote(name, dur = 2.2) {
  if (!me) return;
  const pose = EMOTE_POSE[name] ?? "Wave";
  me.anim = name;
  me.emoteUntil = time + dur;
  setAnim(me.parts, pose, time, dur);
  // GLB chỉ có Idle/Walk/Run: emote chạy trên chibi procedural ẩn dưới GLB
  // nên tạm ẩn GLB trong lúc emote để thấy pose thật, xong hiện lại.
  if (glbChar) glbChar.setVisible(false);
  sendSwMove(true);
}
function buildPlayer() {
  const built = buildCharacterModel(engine, scene.createRootEntity("PlayerRoot"), myOutfit());
  me = { parts: built.parts, built, pos: { x: -120, z: -54 }, yaw: Math.PI, speed: 0,
    vel: { x: 0, z: 0 }, label: null, bubble: null, bubbleUntil: 0, anim: "Idle", emoteUntil: 0 };
  try { applyFashion(engine, me.parts, store.s.fashionEquipped ?? {}, store.s.appearance.shirt); } catch { /* outfit catalog đã đủ */ }
  me.label = makeLabel(titleLabelHtml(store.s.name, store.s.level, myTitle().id));
  me.parts.root.transform.setPosition(me.pos.x, 0, me.pos.z);
  cam.follow = { ...me.pos }; cam.target = { ...me.pos };
}
let glbAbort = null;
async function loadPlayerGlb() {
  glbState = "dang-tai";
  const boxEl = $("sw-loading"), pct = $("sw-loading-pct"), bar = document.querySelector("#sw-loading-bar i");
  boxEl.classList.remove("hidden");
  glbAbort = new AbortController();
  $("sw-loading-cancel").onclick = () => glbAbort?.abort();
  try {
    const holder = scene.createRootEntity("PlayerGLBRoot");
    glbChar = await GlbCharacter.load(engine, holder, 1.55, (p) => {
      pct.textContent = `${p}%`; if (bar) bar.style.width = `${p}%`;
    }, glbAbort.signal, "../assets/models/hangrongnhanvatchinhnam_anim.glb");
    // Chuẩn hóa chiều cao về ~1.45m chibi (đo bbox thật của model).
    try {
      const bb = glbChar.root.getComponentInChildren?.(MeshRenderer);
      void bb;
    } catch { /* giữ scale 1 */ }
    glbState = "glb";
    me.parts.root.isActive = false; // GLB thay chibi khi đi/đứng
    toast("🧑 Đã nạp nhân vật 3D GLB (Idle/Walk/Run). Emote dùng pose chibi.", 4200);
  } catch (e) {
    glbChar = null;
    glbState = "procedural";
    toast("🧑 Không nạp được GLB — dùng nhân vật chibi procedural.", 4200);
  } finally {
    boxEl.classList.add("hidden");
  }
}
function syncPlayerVisual(dt) {
  me.parts.root.transform.setPosition(me.pos.x, 0, me.pos.z);
  me.parts.root.transform.setRotation(0, (me.yaw * 180) / Math.PI, 0);
  const emoting = time < me.emoteUntil;
  if (glbChar) {
    glbChar.root.transform.setPosition(me.pos.x, 0, me.pos.z);
    glbChar.root.transform.setRotation(0, (me.yaw * 180) / Math.PI, 0);
    if (!emoting) {
      glbChar.setVisible(true);
      me.parts.root.isActive = false;
      glbChar.updateForSpeed(me.speed);
    } else {
      me.parts.root.isActive = true;
    }
  }
  updateAnim(me.parts, dt, time, emoting ? 0 : me.speed);
  placeLabelAt(me.label, me.pos.x, 1.95, me.pos.z, 999);
  if (me.bubble) {
    if (time > me.bubbleUntil) { me.bubble.remove(); me.bubble = null; }
    else placeLabelAt(me.bubble, me.pos.x, 2.3, me.pos.z, 999);
  }
}

// ---------------- Remote presence (pooling) ----------------
// Presence chung của server kẹp biên phố cũ x[-30,30] z[-6,6] (main.go
// clampToWorld) nên tọa độ presence được mã hóa tỉ lệ 320x240 -> 60x12;
// cả 2 phía street-world encode/decode như nhau. swMove vẫn tọa độ thật.
const PRESENCE_SX = 30 / 160, PRESENCE_SZ = 6 / 120;
function sendPresence(force = false) {
  if (online.connected)
    online.sendMove(me.pos.x * PRESENCE_SX, me.pos.z * PRESENCE_SZ, me.yaw, false, force);
}
const decodePresence = (p) => ({ x: p.x / PRESENCE_SX, z: p.z / PRESENCE_SZ });
function acquireRemote(p) {
  let r = remotePool.pop();
  if (!r) {
    const outfit = p.outfit ? decodeOutfit(p.outfit) : outfitFromLegacyChar(p.char ?? 1);
    const built = buildCharacterModel(engine, scene.createRootEntity("RemoteRoot"), outfit);
    const dp = decodePresence(p);
    r = { parts: built.parts, built, pos: { ...dp }, target: { ...dp },
      yaw: p.yaw ?? 0, speed: 0, label: makeLabel(""), bubble: null, bubbleUntil: 0, visible: true };
  }
  r.parts.root.isActive = true;
  r.label.style.display = "";
  const dp2 = decodePresence(p);
  r.pos = { ...dp2 }; r.target = { ...dp2 };
  r.label.innerHTML = titleLabelHtml(p.name, p.level ?? 1, p.titleId);
  return r;
}
function releaseRemote(id, r) {
  r.parts.root.isActive = false;
  r.label.style.display = "none";
  r.bubble?.remove(); r.bubble = null;
  remotes.delete(id);
  if (remotePool.length < 24) remotePool.push(r);
  else { r.parts.root.destroy(); r.label.remove(); }
}
function updateRemotes(dt) {
  const seen = new Set();
  for (const [id, p] of online.players) {
    if (p.area && p.area !== "street-world") continue; // 1 area, lọc khu/chunk client
    const dp = decodePresence(p);
    const dMe = Math.hypot(dp.x - me.pos.x, dp.z - me.pos.z);
    if (dMe > 85) continue; // ngoài vùng chunk hiển thị: không dựng mesh
    seen.add(id);
    let r = remotes.get(id);
    if (!r) { r = acquireRemote(p); remotes.set(id, r); }
    r.target = dp;
    r.name = p.name; r.level = p.level ?? 1;
    r.presence = { ...p, x: dp.x, z: dp.z };
    r.district = districtAt(dp.x, dp.z).id;
    const dx = r.target.x - r.pos.x, dz = r.target.z - r.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 12) { r.pos = { ...r.target }; r.speed = 0; } // teleport/fast-travel
    else {
      const step = Math.min(d, Math.max(2.2, d * 6) * dt);
      if (d > 0.02) {
        r.pos.x += (dx / d) * step; r.pos.z += (dz / d) * step;
        r.speed = step / Math.max(dt, 1e-4);
        faceToward(r, r.target.x, r.target.z, dt, 10);
      } else r.speed = 0;
    }
    r.parts.root.transform.setPosition(r.pos.x, 0, r.pos.z);
    updateAnim(r.parts, dt, time, r.speed);
    placeLabelAt(r.label, r.pos.x, 1.9, r.pos.z, 40);
  }
  for (const [id, r] of [...remotes]) if (!seen.has(id)) releaseRemote(id, r);
}

// ---------------- Camera isometric orthographic ----------------
function fitCamera() {
  const canvas = $("sw-canvas");
  const aspect = canvas.clientHeight > 0 ? canvas.clientWidth / canvas.clientHeight : 0.5;
  // Mobile dọc: orthographicSize nhỏ hơn để nhân vật to rõ; ngang: thấy rộng.
  if (!cam.userZoom) cam.size = aspect < 0.65 ? 15 : aspect < 1 ? 16.5 : 18;
  if (camera) camera.orthographicSize = cam.size;
}
function updateCamera(dt) {
  // Follow mượt + kẹp biên map (không lộ ngoài thế giới quá nhiều)
  const k = 1 - Math.exp(-dt * 5.5);
  cam.follow.x = lerp(cam.follow.x, me.pos.x, k);
  cam.follow.z = lerp(cam.follow.z, me.pos.z, k);
  const tx = clamp(cam.follow.x, WORLD.minX + 6, WORLD.maxX - 6);
  const tz = clamp(cam.follow.z, WORLD.minZ + 6, WORLD.maxZ - 6);
  const yawRad = (cam.yaw * Math.PI) / 180, pitchRad = (cam.pitch * Math.PI) / 180;
  const D = 70;
  cameraEntity.transform.setPosition(
    tx + Math.sin(yawRad) * Math.cos(pitchRad) * D,
    Math.sin(pitchRad) * D,
    tz + Math.cos(yawRad) * Math.cos(pitchRad) * D);
  cameraEntity.transform.lookAt(new Vector3(tx, 0.8, tz));
  if (camera) camera.orthographicSize = cam.size;
}
function zoomBy(factor) {
  cam.userZoom = true;
  cam.size = clamp(cam.size * factor, 8, 34);
  if (camera) camera.orthographicSize = cam.size;
}

// ---------------- PlayerController ----------------
function updatePlayer(dt) {
  const yawRad = (cam.yaw * Math.PI) / 180;
  const fwd = { x: -Math.sin(yawRad), z: -Math.cos(yawRad) };   // lên màn hình
  const right = { x: Math.cos(yawRad), z: -Math.sin(yawRad) };  // phải màn hình
  let ix = 0, iz = 0;
  if (keys.has("w") || keys.has("arrowup")) iz += 1;
  if (keys.has("s") || keys.has("arrowdown")) iz -= 1;
  if (keys.has("d") || keys.has("arrowright")) ix += 1;
  if (keys.has("a") || keys.has("arrowleft")) ix -= 1;
  if (joy.active) { ix += joy.x; iz += -joy.y; }
  const manual = Math.hypot(ix, iz) > 0.12;
  const running = keys.has("shift") || autoRun || Math.hypot(ix, iz) > 0.92;
  let vx = 0, vz = 0;
  if (manual) {
    if (pathQueue.length || pendingPortal) cancelAutoWalk(); // WASD/joystick dừng auto-walk
    navAutoFollow = false;
    const len = Math.hypot(ix, iz);
    const nx = ix / Math.max(1, len), nz = iz / Math.max(1, len); // diagonal chuẩn hóa
    vx = fwd.x * nz + right.x * nx;
    vz = fwd.z * nz + right.z * nx;
  } else if (pathQueue.length) {
    // Repath khi đoạn sắp đi bị NPC/xe/người chắn (cooldown trong tryRepath)
    repathCheckTimer -= dt;
    if (repathCheckTimer <= 0) {
      repathCheckTimer = 0.6;
      if (routeBlockedAhead()) tryRepath("bi-chan");
    }
    const wp = pathQueue[0];
    const d = dist2d(me.pos, wp);
    if (d < 0.4) pathQueue.shift();
    else {
      const dir = steerDirection({ x: (wp.x - me.pos.x) / d, z: (wp.z - me.pos.z) / d });
      vx = dir.x; vz = dir.z;
    }
    if (!pathQueue.length) {
      autoRun = false;
      if (pendingPortal) {
        // Tới cổng portal: fast-travel THẬT qua server (phí/khóa server
        // quyết), xong tính đường tiếp tới đích cuối. Chống vòng lặp
        // khi fastTravel fallback đi bộ bằng portalSuppressUntil.
        const pp = pendingPortal; pendingPortal = null;
        portalSuppressUntil = time + 25;
        hideRoute(); updateAutoWalkHud();
        void (async () => {
          await fastTravel(pp.district);
          if (me && Math.hypot(pp.finalDest.x - me.pos.x, pp.finalDest.z - me.pos.z) > 4)
            moveToPoint(pp.finalDest.x, pp.finalDest.z, true, { quiet: true });
        })();
      } else { autoDest = null; hideRoute(); updateAutoWalkHud(); }
    }
  }
  const targetSpeed = (vx || vz) ? (running ? 6.4 : 3.1) : 0;
  // Smoothing vận tốc (tăng/giảm tốc mượt, không giật)
  const accel = targetSpeed > me.speed ? 14 : 20;
  me.speed += clamp(targetSpeed - me.speed, -accel * dt, accel * dt);
  if (vx || vz) {
    const vl = Math.hypot(vx, vz) || 1;
    me.vel.x = (vx / vl) * me.speed;
    me.vel.z = (vz / vl) * me.speed;
    faceToward(me, me.pos.x + vx, me.pos.z + vz, dt, 14);
  } else { me.vel.x *= 0.7; me.vel.z *= 0.7; }
  if (me.speed > 0.05 && (vx || vz)) {
    const before = { ...me.pos };
    me.pos = moveActorPos(me.pos, me.vel.x * dt, me.vel.z * dt);
    // Tutorial: di chuyển THẬT (cộng quãng đường đi bộ/chạy, không tính
    // dịch chuyển) quá 3m lần đầu mỗi phiên -> hr-action "move".
    movedDistance += Math.hypot(me.pos.x - before.x, me.pos.z - before.z);
    if (!moveEventSent && movedDistance > 3) {
      moveEventSent = true;
      emitHrAction({ action: "move", distance: +movedDistance.toFixed(2),
        x: +me.pos.x.toFixed(2), z: +me.pos.z.toFixed(2) });
    }
    if (pathQueue.length && me.speed > 0.5 &&
        Math.hypot(me.pos.x - before.x, me.pos.z - before.z) < me.speed * dt * 0.15) {
      // Kẹt vào vật/NPC khi auto-walk: đủ 0.5s mới repath (cooldown
      // 2.5s trong tryRepath), repath hỏng thì giữ tuyến cũ.
      stuckTimer += dt;
      if (stuckTimer > 0.5) { stuckTimer = 0; tryRepath("ket-vat"); }
    } else stuckTimer = 0;
  }
  me.anim = time < me.emoteUntil ? me.anim : me.speed > 3.4 ? "Run" : me.speed > 0.15 ? "Walk" : "Idle";
  if (me.speed > 0.6) {
    me.stepTimer = (me.stepTimer ?? 0) - dt;
    if (me.stepTimer <= 0) { me.stepTimer = me.speed > 3.4 ? 0.27 : 0.38; sfx("step"); }
  }
  syncPlayerVisual(dt);
}
function moveToPoint(x, z, run = true, opts = {}) {
  if (!me) return 0;
  const dest = freePoint(x, z);
  const res = findPathResult(me.pos, dest, { dynamic: true,
    allowPortal: online.connected && !serverMissing && time > portalSuppressUntil });
  if (!res.ok || !res.points.length) {
    cancelAutoWalk();
    if (!opts.quiet)
      toast("🚫 Không tìm thấy đường tới điểm đó — thử chạm điểm gần đường/khu trống hơn.", 4400);
    return 0;
  }
  pathQueue = res.points;
  if (pathQueue.length && dist2d(me.pos, pathQueue[0]) < 0.3) pathQueue.shift();
  autoRun = run;
  autoDest = { ...dest };
  autoInfo = { length: res.length, eta: res.length / (run ? 6.4 : 3.1),
    ms: res.ms, engine: res.engine };
  pendingPortal = res.portal
    ? { ...res.portal, district: districtAt(res.portal.exit.x, res.portal.exit.z).id,
        finalDest: { ...dest } }
    : null;
  layoutRouteDots(); updateAutoWalkHud();
  return Math.max(pathQueue.length, pendingPortal ? 1 : 0);
}
function teleportTo(districtId) {
  const d = DISTRICT_BY_ID[districtId];
  if (!d) return false;
  me.pos = freePoint(d.x, d.z + 6);
  cancelAutoWalk();
  cam.follow = { ...me.pos };
  updateChunks(true);
  onEnterDistrict(d, true);
  sendSwMove(true);
  sendPresence(true);
  return true;
}

// ---------------- Khám phá khu / nhiệm vụ ----------------
let currentDistrict = "pho-co";
function onEnterDistrict(d, silent = false) {
  const isNew = !explored.has(d.id);
  if (d.id !== currentDistrict || isNew) {
    const changed = d.id !== currentDistrict;
    currentDistrict = d.id;
    if (changed) playBgmFor(d.id);
    if (isNew) {
      explored.add(d.id);
      localStorage.setItem("hangrong.streetworld.explored", JSON.stringify([...explored]));
      const locked = store.s.level < d.unlockLevel;
      toast(locked
        ? `🔒 ${d.emoji} ${d.name} cần cấp ${d.unlockLevel} để nhận thưởng khám phá (bạn Lv${store.s.level}).`
        : `🧭 Khám phá khu mới: ${d.emoji} ${d.name} (${explored.size}/8)`, 5200);
      if (!locked) sfx("quest");
      // Contract: kind "gate" + id = mã khu = khám phá khu (thưởng 1 lần duy nhất).
      if (!locked) void swInteract("gate", d.id);
    } else if (!silent) toast(`${d.emoji} ${d.name}`, 2200);
  }
  renderHud();
  if (isNew) suggestQuestTarget();
}
function checkExploreCurrent() {
  const d = DISTRICT_BY_ID[currentDistrict];
  if (d && !explored.has(d.id)) onEnterDistrict(d);
}
function checkDistrict() {
  const d = districtAt(me.pos.x, me.pos.z);
  if (d.id !== currentDistrict) onEnterDistrict(d);
}

// ---------------- Server sw* (graceful offline) ----------------
function offlineReason() {
  if (!online.connected) return "Offline — chưa nối server, đi dạo/khám phá local (không giả tiền/thưởng)";
  if (serverMissing) return "Server chưa có module Street World (sw*) — presence/chat vẫn thật, thưởng/phí chờ server";
  return "";
}
function updateBanner() {
  const b = $("sw-banner"), reason = offlineReason();
  b.textContent = reason ? `⚠️ ${reason}` : "";
  b.classList.toggle("hidden", !reason);
}
async function swCall(action, payload = {}) {
  if (!online.connected) return null;
  // Bọc payload:{...}: trường phẳng district/anim/seq không có trong
  // clientMsg của server nên gửi phẳng sẽ bị mất (đo thật: swFastTravel
  // phẳng trả unknown_district) — contract docs cũng dùng payload lồng.
  const res = await online.social(action, { payload });
  lastSw = { action, ok: res?.ok ?? null, reason: res?.reason ?? null };
  if (res?.reason === "unknown_action") { serverMissing = true; updateBanner(); }
  else if (res && res.ok !== false) { serverOk = true; serverMissing = false; updateBanner(); }
  return res;
}
let swPosRestored = false;
async function fetchSwState() {
  const res = await swCall("swState", {});
  if (res && res.ok !== false) {
    // Catalog server là chuẩn: mirror phí/cấp khóa/thưởng vào DISTRICTS.
    if (Array.isArray(res.districts)) for (const sd of res.districts) {
      const d = DISTRICT_BY_ID[sd.id];
      if (!d) continue;
      if (typeof sd.fee === "number") d.fee = sd.fee;
      if (typeof sd.unlockLevel === "number") d.unlockLevel = sd.unlockLevel;
      if (typeof sd.exploreRewardCash === "number") d.exploreRewardCash = sd.exploreRewardCash;
    }
    if (Array.isArray(res.explored)) {
      explored = new Set(res.explored.filter((id) => DISTRICT_BY_ID[id])); // server là chân lý
      localStorage.setItem("hangrong.streetworld.explored", JSON.stringify([...explored]));
    }
    if (res.quest) questState = res.quest;
    if (typeof res.cash === "number") store.s.cash = res.cash;
    if (typeof res.level === "number") store.s.level = res.level;
    if (typeof res.xp === "number") store.s.xp = res.xp;
    store.save();
    // Khôi phục vị trí bền từ server 1 lần khi vào trang (trừ khi ?khu= chỉ định).
    if (!swPosRestored && res.pos && !new URLSearchParams(location.search).get("khu")) {
      swPosRestored = true;
      if (Math.hypot(res.pos.x - me.pos.x, res.pos.z - me.pos.z) > 2) {
        me.pos = freePoint(res.pos.x, res.pos.z);
        cam.follow = { ...me.pos };
        currentDistrict = DISTRICT_BY_ID[res.pos.district] ? res.pos.district : districtAt(me.pos.x, me.pos.z).id;
        updateChunks(true);
      }
    }
    renderHud();
    checkExploreCurrent();
    suggestQuestTarget();
  }
  const q = await swCall("swQuest", {});
  if (q && q.ok !== false && (q.quest || q.quests)) questState = q.quest ?? q.quests;
  return res;
}
function sendSwMove(force = false) {
  if (!online.connected || serverMissing) return;
  const now = performance.now();
  if (!force && now - lastSwMove < 500) return; // 2Hz đủ cho validate tốc độ
  lastSwMove = now;
  void swCall("swMove", { x: +me.pos.x.toFixed(2), z: +me.pos.z.toFixed(2),
    district: currentDistrict, anim: String(me.anim).toLowerCase(), seq: ++moveSeq }).then((res) => {
    const px = res?.pos?.x ?? res?.x, pz = res?.pos?.z ?? res?.z;
    if (res?.corrected && typeof px === "number" && typeof pz === "number") {
      me.pos = freePoint(px, pz); // server sửa vị trí (chống tốc độ bất thường)
      cancelAutoWalk();
      toast("🛰️ Server đã hiệu chỉnh vị trí của bạn.", 3200);
    }
  });
}
async function swInteract(kind, id) {
  if (!online.connected) return null;
  const res = await swCall("swInteract", { kind, id, txId: txId() });
  if (res?.ok) {
    if (typeof res.cash === "number") store.s.cash = res.cash;
    if (typeof res.level === "number") store.s.level = res.level;
    if (typeof res.xp === "number") store.s.xp = res.xp;
    store.save();
    if (Array.isArray(res.explored)) {
      explored = new Set(res.explored.filter((x) => DISTRICT_BY_ID[x]));
      localStorage.setItem("hangrong.streetworld.explored", JSON.stringify([...explored]));
    }
    if (res.leveled) sfx("levelup");
    if (res.rewardCash) { sfx("coin"); toast(`🎁 Thưởng server: +${fmt(res.rewardCash)}${res.rewardXp ? ` +${res.rewardXp} XP` : ""}${res.questRewardCash ? " (gồm thưởng hoàn thành 8 khu!)" : ""}`, 5600); }
    else if (res.alreadyExplored) toast("✅ Khu này đã khám phá rồi (thưởng đúng 1 lần).", 3600);
    else if (res.capped) toast("⏳ Đã chạm trần thưởng tương tác hôm nay (5/kind, 20/ngày).", 4200);
    if (res.quest) questState = res.quest;
    renderHud();
  } else if (res?.reason === "level_locked") {
    toast(`🔒 Khu này cần cấp ${res.unlockLevel ?? "?"} (bạn Lv${res.level ?? store.s.level}).`, 4600);
  } else if (res && res.reason && res.reason !== "unknown_action") {
    toast(`🚫 Server từ chối tương tác (${res.reason}).`, 4200);
  }
  return res;
}
async function fastTravel(districtId) {
  const d = DISTRICT_BY_ID[districtId];
  if (!d || d.id === currentDistrict) { closePanel(); return; }
  if (store.s.level < d.unlockLevel) {
    toast(`🔒 ${d.emoji} ${d.name} mở khóa ở cấp ${d.unlockLevel} (bạn Lv${store.s.level}) — chưa dịch chuyển/nhận thưởng được, vẫn đi bộ tới ngắm cảnh.`, 5600);
    closePanel(); moveToPoint(d.x, d.z + 6, true);
    return;
  }
  if (online.connected && !serverMissing) {
    const res = await swCall("swFastTravel", { district: districtId, txId: txId() });
    if (res?.ok) {
      if (typeof res.cash === "number") { store.s.cash = res.cash; store.save(); }
      if (res.pos) { me.pos = freePoint(res.pos.x, res.pos.z + 6); cam.follow = { ...me.pos }; cancelAutoWalk(); updateChunks(true); onEnterDistrict(d, true); }
      else teleportTo(districtId);
      toast(`🌀 Dịch chuyển tới ${d.emoji} ${d.name}${res.charged ? ` — phí ${fmt(res.charged)} (server)` : " — miễn phí"}`, 5200);
      closePanel(); renderHud();
      return;
    }
    if (res && res.reason !== "unknown_action") {
      toast(`🚫 Không dịch chuyển được (${res.reason === "insufficient_cash" ? `không đủ tiền (phí ${fmt(res.fee ?? d.fee)})` : res.reason === "level_locked" ? `cần cấp ${res.unlockLevel}` : res.reason}). Đi bộ auto-path thay thế.`, 5600);
    }
  }
  // Offline / server chưa có sw*: KHÔNG giả phí — chạy bộ auto-path thật.
  closePanel();
  moveToPoint(d.x, d.z + 6, true);
  toast(`🏃 Chạy bộ tới ${d.emoji} ${d.name} (offline/server chưa có fast-travel, không trừ tiền giả).`, 5200);
}

// ---------------- Panel tương tác / bản đồ / nhiệm vụ ----------------
function openPanel(title, html) {
  sfx("open");
  $("sw-panel-title").textContent = title;
  $("sw-panel-body").innerHTML = html;
  $("sw-panel").classList.remove("hidden");
}
function closePanel() {
  if (!$("sw-panel").classList.contains("hidden")) sfx("close");
  $("sw-panel").classList.add("hidden");
}
function nearestInteractable(maxD = 7) {
  let best = null, bd = maxD;
  for (const it of interactables) {
    const d = Math.hypot(it.x - me.pos.x, it.z - me.pos.z);
    if (d < bd) { bd = d; best = it; }
  }
  let bestNpc = null, nd = maxD;
  for (const npc of npcs) {
    const d = dist2d(npc.pos, me.pos);
    if (d < nd) { nd = d; bestNpc = npc; }
  }
  return { it: best, itDist: bd, npc: bestNpc, npcDist: nd };
}
function interactNearest() {
  sfx("interact");
  const { it, npc, npcDist } = nearestInteractable(8);
  if (npc && npcDist < 3.2 && (!it || npcDist < 2.2)) {
    emitHrAction({ action: "interact", id: npc.name, kind: "npc", name: npc.name,
      x: +npc.pos.x.toFixed(2), z: +npc.pos.z.toFixed(2) });
    setAnim(npc.parts, "Talk", time, 2.4);
    bubble(npc, npc.line, 4200);
    playEmote("Talk", 1.8);
    toast(`💬 ${npc.name}: "${npc.line}"`, 5200);
    void swInteract("npc", npc.name);
    return true;
  }
  if (!it) { toast("Không có điểm tương tác gần đây — lại gần sạp/cổng/bảng nhiệm vụ rồi bấm E.", 3600); return false; }
  emitHrAction({ action: "interact", id: it.id, kind: it.kind, name: it.name,
    x: it.x, z: it.z });
  if (Math.hypot(it.x - me.pos.x, it.z - me.pos.z) > 4.2) {
    moveToPoint(it.x, it.z + 2.2, true);
    toast(`🏃 Chạy tới ${it.emoji} ${it.name}…`, 3000);
    return true;
  }
  openInteractPanel(it, true);
  return true;
}
function openInteractPanel(it, viaNearest = false) {
  // Chạm trực tiếp điểm trên thế giới cũng là tương tác (E/nút đã phát ở
  // interactNearest nên viaNearest=true để không phát trùng).
  if (!viaNearest) emitHrAction({ action: "interact", id: it.id, kind: it.kind,
    name: it.name, x: it.x, z: it.z });
  playEmote(it.kind === "stall" || it.kind === "shop" || it.kind === "market" ? "Buy" : "Interact", 1.6);
  const d = DISTRICT_BY_ID[it.district];
  const rows = [];
  if (it.page) rows.push(`<button class="sw-btn primary" data-goto="${esc(it.page)}">➡️ Mở ${esc(it.name)}</button>`);
  if (it.kind === "gate" || it.kind === "questboard") rows.push(`<button class="sw-btn primary" id="sw-p-map">🗺️ Bản đồ & dịch chuyển</button>`);
  if (it.kind === "questboard") rows.push(`<button class="sw-btn" id="sw-p-quest">🧭 Xem nhiệm vụ khám phá</button>`);
  rows.push(`<button class="sw-btn ghost" id="sw-p-claim">🎁 Nhận thưởng khám phá khu (server)</button>`);
  rows.push(`<button class="sw-btn ghost" id="sw-p-close">Đóng</button>`);
  openPanel(`${it.emoji} ${it.name}`,
    `<p>${esc(it.desc)}</p><p class="sw-muted">Khu: ${d.emoji} ${esc(d.name)} · ${explored.has(d.id) ? "✅ đã khám phá" : "🧭 chưa khám phá"} · ${online.connected ? "🟢 online" : "⚪ offline"}</p>
     <div class="sw-row">${rows.join("")}</div>`);
  document.querySelectorAll("#sw-panel-body [data-goto]").forEach((b) => {
    b.onclick = () => { location.href = pageHref(b.dataset.goto); };
  });
  const mapBtn = $("sw-p-map"); if (mapBtn) mapBtn.onclick = () => openWorldMap();
  const questBtn = $("sw-p-quest"); if (questBtn) questBtn.onclick = () => openQuestPanel();
  $("sw-p-close").onclick = closePanel;
  $("sw-p-claim").onclick = async () => {
    if (!online.connected) { toast("⚪ Offline — thưởng khám phá do server quyết, không giả thưởng.", 4600); return; }
    const res = await swInteract(it.kind, it.id);
    if (res?.alreadyExplored) toast("✅ Khu này đã khám phá rồi (thưởng đúng 1 lần).", 4200);
    else if (res?.reason === "unknown_action") toast("⚠️ Server chưa có swInteract — chưa nhận thưởng được.", 4600);
  };
}
function drawMapCanvas(cv, big) {
  const ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  const sx = (x) => ((x - WORLD.minX) / (WORLD.maxX - WORLD.minX)) * W;
  const sz = (z) => ((z - WORLD.minZ) / (WORLD.maxZ - WORLD.minZ)) * H;
  ctx.fillStyle = "#a8d88a"; ctx.fillRect(0, 0, W, H);
  for (const d of DISTRICTS) {
    ctx.fillStyle = `rgb(${d.ground.map((v) => Math.round(v * 255)).join(",")})`;
    ctx.beginPath(); ctx.arc(sx(d.x), sz(d.z), big ? 52 : 20, 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = "#4aa3df"; ctx.fillRect(sx(WATER_X.min), sz(WATER_Z), sx(WATER_X.max) - sx(WATER_X.min), H - sz(WATER_Z)); // nước bến cảng
  ctx.strokeStyle = "rgba(90,90,95,.85)";
  for (const r of ROADS) {
    ctx.lineWidth = r.kind === "main" ? (big ? 5 : 2.4) : r.kind === "sub" ? (big ? 3.4 : 1.6) : 1;
    ctx.beginPath(); ctx.moveTo(sx(r.x1), sz(r.z1)); ctx.lineTo(sx(r.x2), sz(r.z2)); ctx.stroke();
  }
  // Tuyến auto-walk A* (minimap + bản đồ lớn cùng vẽ): viền trắng + lõi cam
  if (me && pathQueue.length) {
    const route = [me.pos, ...pathQueue];
    for (const [style, width] of [["rgba(255,255,255,.95)", big ? 7 : 4.5],
        ["#ff7a1a", big ? 4 : 2.6]]) {
      ctx.strokeStyle = style; ctx.lineWidth = width;
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      ctx.beginPath();
      route.forEach((pt, i) => i ? ctx.lineTo(sx(pt.x), sz(pt.z)) : ctx.moveTo(sx(pt.x), sz(pt.z)));
      ctx.stroke();
    }
    const dest = pendingPortal?.finalDest ?? autoDest ?? pathQueue[pathQueue.length - 1];
    ctx.fillStyle = "#ff7a1a";
    ctx.beginPath(); ctx.arc(sx(dest.x), sz(dest.z), big ? 7 : 4.5, 0, 6.29); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke();
  }
  // Marker: shop/quest/fast-travel
  for (const it of interactables) {
    ctx.font = `${big ? 15 : 9}px sans-serif`;
    ctx.fillText(it.emoji, sx(it.x) - (big ? 7 : 4), sz(it.z) + (big ? 5 : 3));
  }
  for (const npc of npcs) { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(sx(npc.pos.x), sz(npc.pos.z), big ? 2.4 : 1.4, 0, 6.29); ctx.fill(); }
  for (const r of remotes.values()) { ctx.fillStyle = "#2ee66b"; ctx.beginPath(); ctx.arc(sx(r.pos.x), sz(r.pos.z), big ? 4 : 2.6, 0, 6.29); ctx.fill(); }
  for (const d of DISTRICTS) {
    ctx.font = `${big ? 20 : 12}px sans-serif`;
    ctx.fillText(store.s.level < d.unlockLevel ? "🔒" : d.emoji, sx(d.x) - (big ? 10 : 6), sz(d.z) + (big ? 7 : 4));
    if (big) {
      ctx.fillStyle = "#3a2a1c"; ctx.font = "800 11px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(d.name, sx(d.x), sz(d.z) + 24); ctx.textAlign = "left";
    }
  }
  // Người chơi: chấm đỏ + vòng
  ctx.fillStyle = "#e8322a"; ctx.beginPath(); ctx.arc(sx(me.pos.x), sz(me.pos.z), big ? 6 : 4, 0, 6.29); ctx.fill();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke();
  return { sx, sz };
}
function openWorldMap() {
  emitHrAction({ action: "map-open" });
  const cards = DISTRICTS.map((d) => {
    const locked = store.s.level < d.unlockLevel;
    const here = d.id === currentDistrict;
    return `<button class="sw-district-card ${locked ? "locked" : ""}" data-district="${d.id}">
      <b>${locked ? "🔒" : d.emoji} ${esc(d.name)}${here ? " · 📍 bạn ở đây" : ""}${explored.has(d.id) ? " ✅" : ""}</b>
      <span>${esc(d.desc)}</span><br/>
      <span>${locked ? `🔒 Mở khóa cấp ${d.unlockLevel}` : `Thưởng khám phá ${fmt(d.exploreRewardCash)}`} · phí dịch chuyển ${d.fee ? fmt(d.fee) : "miễn phí"}</span><br/>
      <span class="sw-ft">${here ? "Đang ở khu này" : locked ? "🏃 Đi bộ tới ngắm cảnh" : online.connected && !serverMissing ? `🌀 Dịch chuyển${d.fee ? ` (${fmt(d.fee)})` : ""}` : "🏃 Chạy tới (auto-path)"}</span>
    </button>`;
  }).join("");
  openPanel("🗺️ Bản Đồ Thế Giới Hàng Rong",
    `<canvas id="sw-worldmap" width="640" height="480"></canvas>
     <p class="sw-muted">Chạm điểm bất kỳ trên bản đồ để đặt đích 🧭 + auto-path tới đó (mũi tên quanh nhân vật chỉ hướng + còn bao nhiêu mét). 🔒 = khu chưa đủ cấp mở khóa. Thưởng khám phá mỗi khu đúng 1 lần (server), đủ 8 khu thêm 500.000đ + 120 XP.</p>
     <div class="sw-district-grid">${cards}</div>`);
  const cv = $("sw-worldmap");
  drawMapCanvas(cv, true);
  cv.onclick = (e) => {
    const rect = cv.getBoundingClientRect();
    const x = WORLD.minX + ((e.clientX - rect.left) / rect.width) * (WORLD.maxX - WORLD.minX);
    const z = WORLD.minZ + ((e.clientY - rect.top) / rect.height) * (WORLD.maxZ - WORLD.minZ);
    closePanel();
    const dest = setNavTargetFromMap(x, z, "map");
    toast(`🧭 Chỉ đường tới ${dest.emoji ?? "📍"} ${dest.name} — đang auto-path…`, 3200);
  };
  document.querySelectorAll("#sw-panel-body [data-district]").forEach((b) => {
    b.onclick = () => void fastTravel(b.dataset.district);
  });
}
function openQuestPanel() {
  const rows = DISTRICTS.map((d) => `<div class="sw-quest-row">
    <span>${d.emoji} Khám phá ${esc(d.name)} <span class="sw-muted">(+${fmt(d.exploreRewardCash)})</span></span>
    <span class="${explored.has(d.id) ? "done" : ""}">${explored.has(d.id) ? "✅ Xong" : store.s.level < d.unlockLevel ? `🔒 Cấp ${d.unlockLevel}` : "🧭 Chưa tới"}</span></div>`).join("");
  const serverNote = questState
    ? `<p class="sw-muted">Trạng thái nhiệm vụ từ server: ${esc(JSON.stringify(questState).slice(0, 220))}</p>`
    : `<p class="sw-muted">${online.connected ? "Server chưa trả swQuest (module sw* có thể chưa land)." : "Offline: tiến độ khám phá lưu local, thưởng do server quyết khi online."}</p>`;
  openPanel("🧭 Nhiệm Vụ Khám Phá 8 Khu",
    `<p>Đã khám phá <b>${explored.size}/8</b> khu. Thưởng khám phá mỗi khu <b>đúng 1 lần</b> qua server (swInteract), đủ 8 khu thêm <b>500.000đ + 120 XP</b>.</p>
     ${rows}${serverNote}
     <div class="sw-row"><button class="sw-btn primary" id="sw-q-map">🗺️ Mở bản đồ</button>
     ${explored.size < 8 ? `<button class="sw-btn" id="sw-q-nav">🧭 Chỉ đường khu chưa khám phá gần nhất</button>` : ""}
     <button class="sw-btn ghost" id="sw-q-close">Đóng</button></div>`);
  $("sw-q-map").onclick = openWorldMap;
  const qNav = $("sw-q-nav");
  if (qNav) qNav.onclick = () => {
    const next = DISTRICTS.filter((d) => !explored.has(d.id))
      .sort((a, b) => Math.hypot(a.x - me.pos.x, a.z - me.pos.z) -
        Math.hypot(b.x - me.pos.x, b.z - me.pos.z))[0];
    if (!next || !navGuide) return;
    closePanel();
    navGuide.setTarget({ id: `district:${next.id}`, name: next.name, x: next.x,
      z: next.z, kind: "district", emoji: next.emoji }, { source: "quest-button" });
    toast(`🧭 Chỉ đường tới ${next.emoji} ${next.name} — đi theo mũi tên quanh nhân vật!`, 4200);
  };
  $("sw-q-close").onclick = closePanel;
}

// ---------------- HUD / minimap / chat ----------------
function renderHud() {
  $("sw-name").textContent = store.s.name;
  $("sw-level").textContent = `Lv${store.s.level}`;
  const d = DISTRICT_BY_ID[currentDistrict];
  $("sw-district").textContent = `${d.emoji} ${d.name}`;
  $("sw-cash").textContent = `💰 ${fmt(store.s.cash)}`;
  const st = $("sw-status");
  st.textContent = online.connected ? `🟢 Online · ${online.players.size + 1} người` : "⚪ Offline";
  st.classList.toggle("on", online.connected);
  $("sw-quest-n").textContent = `${explored.size}/8`;
  refreshCash();
  updateBanner();
}
let minimapTimer = 0;
function updateMinimap(dt) {
  minimapTimer -= dt;
  if (minimapTimer > 0) return;
  minimapTimer = 0.25;
  drawMapCanvas($("sw-minimap"), false);
  const cs = chunkStats();
  const avgMs = pathStats.calls ? pathStats.totalMs / pathStats.calls : 0;
  let cacheNote = "";
  try {
    const c = navPro?.cacheStats?.();
    if (c && typeof c === "object")
      cacheNote = ` cache:${c.hits ?? c.size ?? c.entries ?? ""}${c.misses != null ? `/${c.misses}` : ""}`;
  } catch { /* cacheStats chưa sẵn */ }
  $("sw-debug").textContent = `chunk ${cs.active}/${cs.total} · ${cs.meshes} mesh · ${fpsValue}fps` +
    ` · A* ${pathStats.engine} ${pathStats.lastMs.toFixed(1)}ms avg${avgMs.toFixed(1)} rp${pathStats.repaths}${cacheNote}`;
}
function addChat(name, text) {
  const log = $("sw-chat-log");
  const div = document.createElement("div");
  div.innerHTML = `<b>${esc(name)}:</b> ${esc(text)}`;
  log.appendChild(div);
  while (log.children.length > 60) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  if (!chatOpen) {
    unreadChat++;
    const badge = $("sw-chat-badge");
    badge.textContent = String(Math.min(99, unreadChat));
    badge.classList.remove("hidden");
  }
}
function toggleChat(force) {
  chatOpen = force ?? !chatOpen;
  $("sw-chat").classList.toggle("hidden", !chatOpen);
  if (chatOpen) {
    unreadChat = 0;
    $("sw-chat-badge").classList.add("hidden");
    $("sw-chat-input").focus();
  }
}
function sendChat() {
  const input = $("sw-chat-input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  if (online.connected) {
    online.sendChat(text);
    bubble(me, text, 3600);
  } else {
    addChat(store.s.name, text);
    bubble(me, text, 3600);
    toast("⚪ Offline — tin nhắn chỉ hiện local, chưa gửi được.", 3600);
  }
}

// ---------------- Input ----------------
function groundPointAt(clientX, clientY) {
  const canvas = $("sw-canvas");
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0) return null;
  const px = (clientX - rect.left) * (canvas.width / rect.width);
  const py = (clientY - rect.top) * (canvas.height / rect.height);
  const ray = camera.screenPointToRay(new Vector2(px, py), new Ray());
  if (Math.abs(ray.direction.y) < 1e-5) return null;
  const t = -ray.origin.y / ray.direction.y;
  if (t < 0) return null;
  return { x: ray.origin.x + ray.direction.x * t, z: ray.origin.z + ray.direction.z * t };
}
function wireInput() {
  window.addEventListener("keydown", (e) => {
    if (e.target?.tagName === "INPUT") {
      if (e.key === "Enter" && e.target.id === "sw-chat-input") sendChat();
      return;
    }
    const k = e.key.toLowerCase();
    keys.add(k === " " ? "space" : k);
    // WASD/mũi tên: tự lái tay -> dừng auto-walk ngay (không đợi frame sau)
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k) &&
        (pathQueue.length || pendingPortal)) cancelAutoWalk();
    if (e.repeat) return;
    if (k === "e") interactNearest();
    else if (k === " ") { e.preventDefault(); playEmote("Wave"); }
    else if (k === "m") openWorldMap();
    else if (k === "q") openQuestPanel();
    else if (k === "escape") {
      closePanel(); toggleChat(false);
      if (pathQueue.length || pendingPortal) { cancelAutoWalk(); toast("🧭 Đã hủy đi tự động.", 2200); }
    }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase() === " " ? "space" : e.key.toLowerCase()));
  window.addEventListener("blur", () => keys.clear());

  const canvas = $("sw-canvas");
  const pointers = new Map();
  let downInfo = null, pinchDist = 0, dragging = false;
  const pickRemote = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    let best = null, bd = 52;
    for (const [id, r] of remotes) {
      const head = screenOf(r.pos.x, 1.9, r.pos.z);
      const d = Math.hypot(rect.left + head.x - clientX, rect.top + head.y - clientY);
      if (d < bd) { bd = d; best = { id, r }; }
    }
    return best;
  };
  canvas.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      downInfo = null; dragging = false;
    } else if (e.button === 0) {
      downInfo = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
      dragging = false;
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { // pinch zoom
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0 && d > 0) zoomBy(pinchDist / d);
      pinchDist = d;
      return;
    }
    if (downInfo && e.pointerId === downInfo.id &&
        Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) > 14) dragging = true;
    if (dragging) { // drag xoay nhẹ quanh góc isometric, kẹp biên
      cam.yaw = clamp(cam.yaw - dx * 0.22, 12, 78);
      cam.pitch = clamp(cam.pitch + dy * 0.12, 34, 64);
    }
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (!downInfo || e.pointerId !== downInfo.id) return;
    const quick = performance.now() - downInfo.t < 650 && !dragging;
    downInfo = null; dragging = false;
    if (!quick) return;
    const hit = pickRemote(e.clientX, e.clientY);
    if (hit) {
      cancelAutoWalk();
      openInteractPlayer(hit.r.name, { x: e.clientX, y: e.clientY }, hit.r.presence);
      return;
    }
    const g = groundPointAt(e.clientX, e.clientY);
    if (!g) return;
    // Chạm điểm tương tác/NPC gần điểm chạm -> tương tác; còn lại click-to-move A*.
    const nearIt = interactables.find((it) => Math.hypot(it.x - g.x, it.z - g.z) < 2.6);
    if (nearIt && Math.hypot(nearIt.x - me.pos.x, nearIt.z - me.pos.z) < 5) { openInteractPanel(nearIt); return; }
    const nearNpc = npcs.find((n) => dist2d(n.pos, g) < 1.6);
    if (nearNpc) {
      if (dist2d(me.pos, nearNpc.pos) > 3.4) moveToPoint(nearNpc.pos.x, nearNpc.pos.z + 1.2, true);
      else interactNearest();
      return;
    }
    moveToPoint(g.x, g.z, true);
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const hit = pickRemote(e.clientX, e.clientY);
    if (hit) openInteractPlayer(hit.r.name, { x: e.clientX, y: e.clientY }, hit.r.presence);
  });
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoomBy(e.deltaY > 0 ? 1.12 : 0.89); }, { passive: false });

  // Joystick cảm ứng (góc trái dưới, không che nhân vật ở giữa màn hình).
  const joyEl = $("sw-joystick"), knob = $("sw-joy-knob");
  let joyId = null;
  const joyMove = (e) => {
    const rect = joyEl.getBoundingClientRect();
    let dx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    let dy = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    if (Math.hypot(dx, dy) < 0.12) { dx = 0; dy = 0; } // vùng chết tâm
    joy.x = dx; joy.y = dy;
    knob.style.transform = `translate(calc(-50% + ${dx * 32}px), calc(-50% + ${dy * 32}px))`;
  };
  joyEl.addEventListener("pointerdown", (e) => {
    if (joyId !== null) return; // ngón 2 không cướp joystick, để bấm nút
    e.preventDefault();
    // Chạm joystick = tự lái -> dừng auto-walk ngay (giữ nguyên cơ chế
    // joystick cũ: ngón 2 không cướp, vùng chết tâm, BÁN luôn hiện).
    if (pathQueue.length || pendingPortal) cancelAutoWalk();
    joyId = e.pointerId; joy.active = true;
    try { joyEl.setPointerCapture(e.pointerId); } catch { /* bỏ qua */ }
    joyMove(e);
  });
  joyEl.addEventListener("pointermove", (e) => { if (e.pointerId === joyId) joyMove(e); });
  const joyEnd = (e) => {
    if (e.pointerId !== joyId) return;
    joyId = null; joy.active = false; joy.x = 0; joy.y = 0;
    knob.style.transform = "translate(-50%,-50%)";
  };
  joyEl.addEventListener("pointerup", joyEnd);
  joyEl.addEventListener("pointercancel", joyEnd);
  joyEl.addEventListener("lostpointercapture", joyEnd);
  const joyReset = () => {
    joyId = null; joy.active = false; joy.x = 0; joy.y = 0; keys.clear();
    knob.style.transform = "translate(-50%,-50%)";
  };
  window.addEventListener("blur", joyReset);
  document.addEventListener("visibilitychange", () => { if (document.hidden) joyReset(); });

  // Nút UI
  const applyIcons = () => {
    $("sw-icons").classList.toggle("collapsed", !iconsOpen);
    $("sw-btn-toggle").innerHTML = `<span>${iconsOpen ? "✕" : "☰"}</span>${iconsOpen ? "Thu" : "Menu"}`;
    localStorage.setItem("hangrong.streetworld.icons", iconsOpen ? "1" : "0");
  };
  $("sw-btn-toggle").onclick = () => { iconsOpen = !iconsOpen; applyIcons(); };
  applyIcons();
  document.querySelectorAll("#sw-icons [data-open]").forEach((b) => {
    b.onclick = () => (b.dataset.open === "map" ? openWorldMap() : openQuestPanel());
  });
  document.querySelectorAll("#sw-icons [data-page]").forEach((b) => {
    b.onclick = () => { location.href = pageHref(b.dataset.page); };
  });
  $("sw-btn-ban").onclick = () => { sfx("sell"); playEmote("Sell", 1.6); location.href = pageHref("shop.html"); };
  $("sw-btn-chat").onclick = () => toggleChat();
  $("sw-btn-tutorial").onclick = () => {
    if (!tutorial) { toast("🎓 Đang tải hướng dẫn tân thủ…"); return; }
    closePanel();
    try { (tutorial.openMenu ?? (() => tutorial.start(true)))(); }
    catch { try { tutorial.start(true); } catch { /* bỏ qua */ } }
  };
  $("sw-chat-close").onclick = () => toggleChat(false);
  $("sw-chat-send").onclick = sendChat;
  $("sw-panel-close").onclick = closePanel;
  $("sw-autowalk-cancel").onclick = () => {
    cancelAutoWalk();
    navGuide?.clearTarget({ source: "autowalk-cancel" });
    toast("🧭 Đã hủy đi tự động.", 2200);
  };
  $("sw-act-interact").onclick = interactNearest;
  $("sw-act-map").onclick = openWorldMap;
  document.querySelectorAll("#sw-actions [data-emote]").forEach((b) => {
    b.onclick = () => playEmote(b.dataset.emote);
  });
  $("sw-zoom-in").onclick = () => zoomBy(0.82);
  $("sw-zoom-out").onclick = () => zoomBy(1.22);
  $("sw-cam-reset").onclick = () => { cam.yaw = 45; cam.pitch = 50; cam.userZoom = false; fitCamera(); };
  // Click minimap = đặt đích điều hướng + auto-path tới điểm chạm;
  // mở bản đồ lớn bằng dòng quest dưới minimap hoặc nút 🗺️ Bản đồ.
  $("sw-minimap").title = "Chạm để đặt đích chỉ đường + chạy tới đó";
  $("sw-minimap").onclick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = WORLD.minX + ((e.clientX - rect.left) / rect.width) * (WORLD.maxX - WORLD.minX);
    const z = WORLD.minZ + ((e.clientY - rect.top) / rect.height) * (WORLD.maxZ - WORLD.minZ);
    const dest = setNavTargetFromMap(x, z, "minimap");
    toast(`🧭 Chỉ đường tới ${dest.emoji ?? "📍"} ${dest.name} — đang auto-path…`, 3200);
  };
  $("sw-quest").title = "Mở bản đồ thế giới";
  $("sw-quest").style.cursor = "pointer";
  $("sw-quest").onclick = openWorldMap;
  $("sw-home").href = pageHref("../index.html");
  document.addEventListener("click", (e) => {
    if (e.target.closest?.("button")) sfx("click");
  });
}

// ---------------- Vòng lặp chính ----------------
let labelTimer = 0, fpsValue = 0, fpsAcc = 0, fpsFrames = 0, quality = 2, qualityTimer = 0;
let dynSyncTimer = 1;
function applyQuality() {
  if (!engine || !scene) return;
  try {
    engine.canvas.setPixelRatio?.(quality >= 2 ? Math.min(window.devicePixelRatio || 1, 1.6)
      : quality === 1 ? 1 : 0.8);
  } catch { /* canvas cu */ }
  scene.castShadows = quality >= 1;
  engine.canvas.resizeByClientSize();
}
function update(dtRaw) {
  fpsAcc += dtRaw; fpsFrames++; qualityTimer += dtRaw;
  if (fpsAcc >= 0.5) { fpsValue = Math.round(fpsFrames / fpsAcc); fpsAcc = 0; fpsFrames = 0; }
  if (qualityTimer > 2.5) {
    qualityTimer = 0;
    if (fpsValue > 0 && fpsValue < 22 && quality > 0) { quality--; applyQuality(); }
  }
  const dt = Math.min(dtRaw, 0.1);
  time += dt; frame++;
  if (!me) return;
  updatePlayer(dt);
  checkDistrict();
  updateChunks(false);
  updateNpcs(dt);
  updateRemotes(dt);
  updateCamera(dt);
  navGuide?.update();
  navFeedTimer -= dt;
  if (navFeedTimer <= 0) { navFeedTimer = 0.5; feedNavPlayers(); }
  // Bám người chơi: họ di chuyển thì tính lại auto-path định kỳ (chỉ khi
  // user chưa tự lái tay — manual đã tắt navAutoFollow ở updatePlayer).
  navFollowTimer -= dt;
  if (navAutoFollow && navFollowTimer <= 0) {
    navFollowTimer = 0.8;
    const t = navGuide?.getTarget();
    // Đích người chơi di động: họ dời >3m khỏi đích tuyến hiện tại (hoặc
    // tuyến đã hết mà còn xa) -> tính lại đường lặng lẽ, không toast spam.
    if (t?.kind === "player" && Math.hypot(t.x - me.pos.x, t.z - me.pos.z) > 4 &&
        (!autoDest || Math.hypot(t.x - autoDest.x, t.z - autoDest.z) > 3 || !pathQueue.length))
      moveToPoint(t.x, t.z, true, { quiet: true });
  }
  updateRouteVisual(dt);
  // Đồng bộ lớp vật cản động cấp nav (xe traffic nếu có/thuyền/người
  // chơi khác) mỗi 2.5s cho NPC async + lineOfSight; NPC đông đưa theo
  // từng lần tìm đường người chơi qua opts.dynamic (tránh NPC tự chặn).
  dynSyncTimer -= dt;
  if (dynSyncTimer <= 0) {
    dynSyncTimer = 2.5;
    try { ensureNavPro()?.setDynamicObstacles?.(
      dynamicObstacles().filter((o) => o.kind !== "npc")); } catch { /* PathPro lỗi -> fallback */ }
  }
  updateOcclusion(dt);
  updateMinimap(dt);
  // Vật trang trí động
  if (ferrisWheel) ferrisWheel.transform.setRotation(0, 0, (time * 9) % 360);
  if (fountainJet) fountainJet.transform.setScale(1, 1 + Math.sin(time * 5) * 0.14, 1);
  for (const b of boats) b.root.transform.setPosition(b.root.transform.position.x,
    Math.sin(time * 1.4 + b.phase) * 0.09, b.root.transform.position.z);
  // Nhãn điểm tương tác gần (chỉ dựng nhãn cho điểm trong 34m, tái dùng pool DOM)
  labelTimer -= dt;
  if (labelTimer <= 0) {
    labelTimer = 0.3;
    for (const it of interactables) {
      const near = Math.hypot(it.x - me.pos.x, it.z - me.pos.z) < 34;
      if (near && !it.label) it.label = makeLabel(`<span class="sw-sign">${it.emoji} ${esc(it.name)}</span>`);
      if (it.label) {
        it.label.style.display = near ? "" : "none";
        if (near) placeLabelAt(it.label, it.x, 3.6, it.z, 36);
      }
    }
    renderHud();
  } else {
    for (const it of interactables) if (it.label && it.label.style.display !== "none")
      placeLabelAt(it.label, it.x, 3.6, it.z, 36);
  }
  if (online.connected) {
    sendPresence(false);
    if (me.speed > 0.15) sendSwMove(false);
  }
}

// ---------------- Boot ----------------
async function boot() {
  engine = await WebGLEngine.create({ canvas: "sw-canvas" });
  engine.canvas.resizeByClientSize();
  applyQuality();
  window.addEventListener("resize", () => { engine.canvas.resizeByClientSize(); fitCamera(); });
  scene = engine.sceneManager.activeScene;
  lights = setupSkyAndLight(engine, scene);
  scene.fogStart = 90; scene.fogEnd = 240; // thế giới rộng: sương xa hơn phố cũ
  scene.shadowDistance = 48;
  cameraEntity = scene.createRootEntity("MainCamera");
  camera = cameraEntity.addComponent(Camera);
  camera.isOrthographic = true;          // isometric orthographic thật
  camera.orthographicSize = cam.size;
  camera.nearClipPlane = 0.1;
  camera.farClipPlane = 320;
  fitCamera();
  buildPlayer();
  const params = new URLSearchParams(location.search);
  const startDistrict = DISTRICT_BY_ID[params.get("khu") ?? params.get("district")];
  if (startDistrict) { me.pos = freePoint(startDistrict.x, startDistrict.z + 6); cam.follow = { ...me.pos }; }
  currentDistrict = districtAt(me.pos.x, me.pos.z).id;
  updateChunks(true);
  spawnNpcs();
  wireInput();
  initNavGuide();
  void initTutorialModule();
  void initAudioModule();
  renderHud();
  updateCamera(1);
  void loadPlayerGlb();
  connectOnline("street-world", {
    onStatus: (on, note) => {
      renderHud();
      if (on) {
        online.area = "street-world";
        sendPresence(true);
        sendSwMove(true);
        void fetchSwState();
      } else if (note) {
        $("sw-status").textContent = `⚪ ${note}`;
      }
    },
    onChat: (name, text) => {
      addChat(name, text);
      const r = [...remotes.values()].find((x) => x.name === name);
      if (r) bubble(r, text, 3600);
    },
    onWelcome: () => { renderHud(); void fetchSwState(); },
    onSocial: (msg) => {
      if (msg?.event === "swReward" || msg?.event === "swQuest") {
        if (msg.quest) questState = msg.quest;
        if (msg.reward) toast(`🎁 Thưởng Street World: +${fmt(msg.reward)} (server)`, 5200);
        renderHud();
      }
    },
  });
  if (!store.s.created)
    toast("Chưa có nhân vật — về Trang chủ tạo nhân vật, tiền/kho dùng chung save. Vẫn đi dạo Street World được.", 7000);
  else
    toast("🌆 Street World: thế giới 8 khu liên thông! WASD/joystick/click để đi, 🗺️ bản đồ, ✋ tương tác, 🛒 BÁN luôn hiện.", 6000);
  const loop = scene.createRootEntity("StreetWorldLoop");
  class Loop extends Script { onUpdate(dt) { update(dt); } }
  loop.addComponent(Loop);
  engine.run();
  // API cho probe tự động.
  window.__streetWorld = {
    state: () => ({
      x: +me.pos.x.toFixed(2), z: +me.pos.z.toFixed(2), yaw: +me.yaw.toFixed(3),
      speed: +me.speed.toFixed(2), anim: me.anim, district: currentDistrict,
      explored: [...explored], online: online.connected, area: online.area,
      serverOk, serverMissing, lastSw, offline: offlineReason(),
      remotes: remotes.size, playersOnline: online.players.size,
      remoteList: [...online.players.values()].map((p) => ({ name: p.name, area: p.area, ...decodePresence(p) })),
      npcs: npcs.length, path: pathQueue.length,
      glb: glbState, camera: { orthographic: camera.isOrthographic,
        size: camera.orthographicSize, yaw: cam.yaw, pitch: cam.pitch },
      world: { ...WORLD }, districts: DISTRICTS.map((d) => d.id),
      interactables: interactables.length, colliders: colliders.length,
      navTarget: navGuide?.getTarget() ?? null, navSource: navTargetSource,
      navDestinations: navGuide?.getDestinations().length ?? 0,
      navPlayers: navGuide?.getPlayers().length ?? 0,
      cash: store.s.cash, level: store.s.level, fps: fpsValue, quality, audio: audioStateSafe(),
      pathfind: { engine: pathStats.engine, calls: pathStats.calls, fails: pathStats.fails,
        npcCalls: pathStats.npcCalls, npcInFlight: npcPathInFlight,
        lastMs: +pathStats.lastMs.toFixed(2),
        avgMs: +(pathStats.calls ? pathStats.totalMs / pathStats.calls : 0).toFixed(2),
        maxMs: +pathStats.maxMs.toFixed(2), repaths: pathStats.repaths,
        autoDest, routeLength: +remainingRouteLength().toFixed(1),
        eta: +(remainingRouteLength() / 6.4).toFixed(1),
        pendingPortal: !!pendingPortal,
        routeDots: routeDots.filter((d) => d.isActive).length },
    }),
    teleport: (districtId) => teleportTo(districtId),
    nav: () => navGuide,
    openNavPicker: () => navGuide?.openPicker(),
    moveTo: (x, z) => moveToPoint(x, z, true),
    cancelAutoWalk: () => { cancelAutoWalk(); return pathQueue.length; },
    findPath: (x, z) => findPathResult(me.pos, { x, z }, { dynamic: true }),
    navPro: () => ensureNavPro(),
    dynamicObstacles: () => dynamicObstacles(),
    setAnim: (name) => { playEmote(name); return me.anim; },
    chunks: () => chunkStats(),
    sw: (action, payload) => swCall(action, payload ?? {}),
  };
}
boot().catch((e) => {
  console.error(e);
  toast(`🚫 Street World lỗi khởi tạo: ${e?.message ?? e}`, 9000);
});
