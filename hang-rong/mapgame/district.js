/**
 * mapgame/district.js — Engine dùng chung cho 10 trang khu phố
 * (pho-co.html … bien-du-lich.html). Mỗi khu 1 file .html riêng đặt
 * window.__districtId rồi nạp module này; cấu hình khu ở
 * district-data.js. Chơi thật: di chuyển joystick/WASD/click, va chạm,
 * bày hàng bán cho khách vào cùng save/account (transact server
 * validate khi online), công an/bảo kê/ăn quỵt theo mức khu, rao/emote/
 * chat, thấy người chơi khác cùng khu (presence area=id khu), nhiệm vụ
 * khu + sự kiện theo giờ + âm thanh môi trường WebAudio procedural.
 */
import { Camera, Color, Ray, Script, Vector2, Vector3, WebGLEngine } from "@galacean/engine";
import { store, online, fmt, esc, toast, renderNav, pageHref, connectOnline,
  transact, profileState, $, myTitle, titleLabelHtml, titleById, titleForLevel,
  titleTier, gainXp, interact, openInteractPlayer } from "./common.js";
import { nearestRemoteAt } from "./interact-core.js";
import { buildAura } from "../dist/world/aura.js";
import { GOOD_BY_ID } from "../dist/data/catalog.js";
import { applyFashion, setAnim, updateAnim, box, ball, cyl, cone }
  from "../dist/world/character.js";
import { NpcModelBag, decodeOutfit, outfitFromLegacyChar, sanitizeOutfit }
  from "../dist/world/model-catalog.js";
import { TrafficSystem, buildCharacterModel, buildHouseModel, buildVehicleModel }
  from "../dist/world/model-builder.js";
import { buildArea, setupSkyAndLight, updateEnvironment } from "../dist/world/scene.js";
import { buildColliders, moveWithCollision, nearestFreePoint, steerTarget, ACTOR_RADIUS }
  from "../dist/world/collision.js";
import { MAPGAME_DISTRICTS, MAPGAME_DISTRICT_BY_ID, loadDistrictProgress,
  saveDistrictProgress, isDistrictUnlocked, markDistrictUnlocked } from "./district-data.js";

const D = MAPGAME_DISTRICT_BY_ID[window.__districtId] ?? MAPGAME_DISTRICTS[0];
const progress = loadDistrictProgress();
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const SLOT_XS = [-20, -12, -4, 4, 12, 20];
const CUSTOMER_NAMES = ["Khách quen", "Chị khách", "Anh khách", "Bé khách", "Bác khách",
  "Khách du lịch", "Sinh viên", "Dân văn phòng", "Bà nội trợ", "Khách vội"];

document.title = `${D.emoji} ${D.name} — Ông Chủ Chợ Lớn`;
renderNav("districts");

// ---------------- DOM ----------------
const stage = document.createElement("div");
stage.id = "stage";
stage.innerHTML = `
  <canvas id="district-canvas"></canvas>
  <div id="labels"></div>
  <div id="hud-top">
    <span class="mg-pill" id="hud-title">${D.emoji} ${esc(D.name)} · ${esc(D.timeLabel)}</span>
    <span class="mg-pill" id="status-pill">🟡 Đang nối…</span>
    <span class="mg-pill" id="event-pill"></span>
  </div>
  <div id="quest-box"></div>
  <button class="mg-btn small primary" id="btn-panel">🧺 Gian hàng</button>
  <div id="panel" class="hidden">
    <h3>${D.emoji} ${esc(D.name)}</h3>
    <p class="mg-muted">${esc(D.desc)}</p>
    <p class="mg-muted" id="panel-info"></p>
    <h3>🔥 Mặt hàng bán chạy ở khu này</h3>
    <div id="hot-list"></div>
    <h3>🛡️ Bảo kê / bày hàng</h3>
    <div class="mg-row">
      <button class="mg-btn small" id="btn-baoke">🛡️ Đóng bảo kê ${fmt(D.baokeFee)}</button>
      <button class="mg-btn small ghost" id="btn-spread">📣 Bày rộng: TẮT</button>
    </div>
    <p class="mg-muted">Bày rộng đông khách hơn nhưng công an tới gần là phạt
      ${fmt(Math.round(50000 * D.policeMul))} nếu chưa đóng bảo kê hôm nay.</p>
    <h3>🗺️ Chuyển khu nhanh</h3>
    <div id="travel-list"></div>
    <h3>🤝 Tương tác người chơi</h3>
    <p class="mg-muted">Click/chạm (hoặc chuột phải) vào nhân vật người chơi khác để kết bạn, giao dịch, thách đấu PvP, tặng quà…</p>
    <div class="mg-row">
      <button class="mg-btn small" id="btn-privacy">🔒 Riêng tư</button>
      <button class="mg-btn small ghost" id="btn-trade-history">🔁 Lịch sử giao dịch</button>
    </div>
    <div class="mg-row" style="margin-top:8px">
      <a class="mg-btn small ghost" href="${pageHref("../index.html")}">🏠 Trang chủ</a>
      <a class="mg-btn small ghost" href="${pageHref("home.html")}">🏮 Sảnh Mapgame</a>
      <a class="mg-btn small ghost" href="${pageHref("shop.html")}">🧺 Chợ</a>
      <a class="mg-btn small" href="${pageHref("battle.html")}">🥊 Đấu trường</a>
    </div>
  </div>
  <div id="unlock-overlay" class="hidden">
    <div id="unlock-card">
      <h2>${D.emoji} ${esc(D.name)}</h2>
      <p>${esc(D.desc)}</p>
      <p id="unlock-cond"></p>
      <button class="mg-btn primary" id="btn-unlock">🔓 Mở khóa khu</button>
      <a class="mg-btn ghost" href="${pageHref("home.html")}">🏮 Về sảnh chọn khu khác</a>
    </div>
  </div>
  <div id="chat-box" class="hidden">
    <div id="chat-log"></div>
    <div class="mg-row">
      <input id="chat-input" maxlength="200" placeholder="Chat với người cùng khu…" />
      <button class="mg-btn small primary" id="btn-chat-send">Gửi</button>
    </div>
  </div>
  <div id="joystick"><div id="joy-knob"></div></div>
  <div id="actions">
    <button class="act-btn" id="btn-serve"><span class="emo">🛎️</span>Bán</button>
    <button class="act-btn" id="btn-rao"><span class="emo">📣</span>Rao</button>
    <button class="act-btn" id="btn-talk"><span class="emo">💬</span>Nói</button>
    <button class="act-btn" id="btn-emote"><span class="emo">😄</span>Emote</button>
    <button class="act-btn" id="btn-chat"><span class="emo">✉️</span>Chat</button>
    <button class="act-btn" id="btn-sound"><span class="emo">🔊</span>Âm thanh</button>
  </div>
  <div id="keys-hint">WASD/joystick/click di chuyển · Space/E Bán · R Rao · T Nói chuyện</div>`;
document.body.appendChild(stage);

const style = document.createElement("style");
style.textContent = `
  html, body { height: 100%; overflow: hidden; position: fixed; inset: 0; }
  body { display: flex; flex-direction: column; }
  #stage { position: relative; flex: 1; min-height: 0; overflow: hidden; background: #87bfe8; }
  #district-canvas { display: block; width: 100%; height: 100%; touch-action: none; }
  #hud-top { position: absolute; top: 8px; left: 8px; right: 8px; z-index: 20;
    display: flex; gap: 6px; flex-wrap: wrap; pointer-events: none; }
  #quest-box { position: absolute; top: 48px; left: 8px; z-index: 20; max-width: min(300px, 72vw);
    background: rgba(28,20,12,.68); color: #fff; border-radius: 13px; padding: 7px 10px;
    font-size: 12.5px; font-weight: 700; }
  #quest-box button { margin-top: 5px; }
  #panel { position: absolute; top: 48px; right: 8px; z-index: 25; width: min(300px, calc(100vw - 16px));
    max-height: calc(100% - 190px); overflow-y: auto; background: rgba(255,248,238,.97);
    border: 2px solid #f0dcc0; border-radius: 16px; padding: 11px; box-shadow: 0 10px 28px rgba(0,0,0,.4); }
  #panel h3 { color: var(--accent); font-size: 14.5px; margin: 9px 0 6px; }
  #panel h3:first-child { margin-top: 0; }
  #btn-panel { position: absolute; top: 48px; right: 8px; z-index: 26; }
  .hot-btn, .travel-btn { display: flex; width: 100%; align-items: center; gap: 7px; text-align: left;
    background: #fff; border: 2px solid #f0dcc0; border-radius: 12px; padding: 7px 9px;
    font-weight: 800; font-size: 12.5px; margin: 4px 0; color: var(--ink); }
  .hot-btn .grow, .travel-btn .grow { flex: 1; min-width: 0; }
  #unlock-overlay { position: absolute; inset: 0; z-index: 35; display: flex; align-items: center;
    justify-content: center; background: rgba(30,18,8,.5); padding: 16px; }
  #unlock-card { background: var(--panel); border-radius: 20px; padding: 20px; text-align: center;
    width: min(420px, 94vw); display: flex; flex-direction: column; gap: 10px; align-items: center;
    box-shadow: 0 16px 44px rgba(0,0,0,.5); }
  #chat-box { position: absolute; left: 8px; bottom: calc(150px + env(safe-area-inset-bottom)); z-index: 28;
    width: min(320px, calc(100vw - 16px)); background: rgba(255,248,238,.97); border-radius: 14px;
    padding: 9px; box-shadow: 0 10px 28px rgba(0,0,0,.4); }
  #chat-log { max-height: 130px; overflow-y: auto; font-size: 12.5px; margin-bottom: 7px; }
  #chat-input { flex: 1; min-width: 0; padding: 9px; border-radius: 11px; border: 2px solid #f0dcc0; font: inherit; }
  #joystick { position: absolute; left: 16px; bottom: calc(20px + env(safe-area-inset-bottom)); z-index: 20;
    width: 118px; height: 118px; border-radius: 50%; background: rgba(255,255,255,.22);
    border: 2px solid rgba(255,255,255,.55); touch-action: none; }
  #joy-knob { position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; border-radius: 50%;
    background: rgba(255,248,238,.95); box-shadow: 0 4px 12px rgba(0,0,0,.35); transform: translate(-50%,-50%); }
  #actions { position: absolute; right: 10px; bottom: calc(14px + env(safe-area-inset-bottom)); z-index: 20;
    display: grid; grid-template-columns: repeat(3, 62px); gap: 8px; }
  .act-btn { width: 62px; height: 62px; border-radius: 50%; color: #fff; font-weight: 900; font-size: 11px;
    box-shadow: 0 5px 14px rgba(0,0,0,.4); display: flex; flex-direction: column; align-items: center;
    justify-content: center; touch-action: none; background: radial-gradient(circle at 35% 30%, #ffb347, #e8572a); }
  .act-btn .emo { font-size: 20px; line-height: 1.1; }
  .act-btn:active { transform: scale(.93); }
  #btn-rao { background: radial-gradient(circle at 35% 30%, #ffd43b, #f08c00); color: #5a3a05; }
  #btn-talk { background: radial-gradient(circle at 35% 30%, #4cc9b8, #15917f); }
  #btn-emote { background: radial-gradient(circle at 35% 30%, #b197fc, #7048e8); }
  #btn-chat { background: radial-gradient(circle at 35% 30%, #4dabf7, #1971c2); }
  #btn-sound { background: radial-gradient(circle at 35% 30%, #adb5bd, #495057); }
  .name-tag { position: absolute; transform: translate(-50%, -100%); color: #fff; font-size: 12px;
    font-weight: 800; text-shadow: 0 1px 3px rgba(0,0,0,.9), 0 0 7px rgba(0,0,0,.6);
    white-space: nowrap; pointer-events: none; z-index: 15; text-align: center; }
  .name-tag .patience { width: 54px; height: 5px; background: rgba(255,255,255,.35);
    border-radius: 3px; margin: 2px auto 0; overflow: hidden; }
  .name-tag .patience i { display: block; height: 100%; background: #51cf66; }
  .floater { position: absolute; transform: translate(-50%,-50%); font-weight: 900; font-size: 17px;
    color: #ffe066; text-shadow: 0 2px 4px rgba(0,0,0,.8); pointer-events: none; z-index: 16;
    animation: floatUp 1.4s ease-out forwards; white-space: nowrap; max-width: 88vw; }
  @keyframes floatUp { from { opacity: 1; margin-top: 0; } to { opacity: 0; margin-top: -58px; } }
  #keys-hint { position: absolute; left: 50%; transform: translateX(-50%);
    bottom: calc(8px + env(safe-area-inset-bottom)); z-index: 19; pointer-events: none;
    color: #fff; font-size: 11.5px; font-weight: 700; text-shadow: 0 1px 4px rgba(0,0,0,.85);
    white-space: nowrap; }
  @media (max-width: 560px) { #keys-hint { display: none; } #quest-box { max-width: 58vw; } }
`;
document.head.appendChild(style);

// ---------------- Trạng thái ----------------
let engine, camera, cameraEntity, world, colliders = [];
let time = 0, camX = 0, camDist = 13.5;
let me = null;
const remotes = new Map();
const customers = [];
const npcs = [];
let police = null;
let traffic = null;
const npcBag = new NpcModelBag(`district-${window.__districtId}`);
const customerBag = new NpcModelBag(`district-customer-${window.__districtId}`);
const myOutfit = () => store.s.outfit ? sanitizeOutfit(store.s.outfit)
  : outfitFromLegacyChar(store.s.appearance.gender === "nam" ? 1 : 0);
let spread = false;
let raoAt = -99;
let fineAt = -99;
let spawnAt = 0;
let serving = false;
let soundOn = false;
let audioCtx = null, audioNodes = [];
const keys = new Set();
const joy = { active: false, x: 0, y: 0 };
let moveTarget = null;
const STALL = { x: 0, z: -0.7 };
const QUEUE = [{ x: -1.2, z: 0.9 }, { x: 0, z: 1.1 }, { x: 1.2, z: 0.9 },
  { x: -2.2, z: 1.4 }, { x: 2.2, z: 1.4 }, { x: 0, z: 2.2 }];

function unlocked() { return isDistrictUnlocked(D, progress); }
function soldHere() { return progress.sold[D.id] ?? 0; }
function baokeActive() {
  return (progress.baoke[D.id] ?? 0) > Date.now();
}
function eventState() {
  // Sự kiện khu theo chu kỳ 150s thật: 45s cuối là giờ cao điểm.
  const t = (Date.now() / 1000) % 150;
  const active = t >= 105;
  return { active, inSec: active ? Math.ceil(150 - t) : Math.ceil(105 - t) };
}
function priceOf(good) {
  const bonus = eventState().active ? 1.2 : 1;
  return Math.max(100, Math.round((good.price * D.priceMul * bonus) / 100) * 100);
}

function mkActor(parts, pos, name) {
  return { parts, pos: { ...pos }, yaw: 0, speed: 0, name, label: null, target: null };
}
function makeLabel(html) {
  const el = document.createElement("div");
  el.className = "name-tag";
  el.innerHTML = html;
  $("labels").appendChild(el);
  return el;
}
function remoteAppearance(id, char) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const shirts = [[0.95, 0.45, 0.35], [0.3, 0.6, 0.95], [0.4, 0.8, 0.45], [0.95, 0.75, 0.25], [0.85, 0.45, 0.75]];
  return { gender: char === 0 ? "nu" : "nam", face: h % 3, hairStyle: h % 3,
    hairColor: [0.2, 0.15, 0.1], skin: [0.98, 0.8, 0.65],
    shirt: shirts[h % shirts.length], pants: [0.3, 0.45, 0.8] };
}
function randomAppearance() {
  const shirts = [[0.95, 0.5, 0.3], [0.35, 0.65, 0.95], [0.45, 0.85, 0.5], [0.95, 0.8, 0.3],
    [0.9, 0.45, 0.7], [0.6, 0.5, 0.95], [0.3, 0.8, 0.75]];
  const female = Math.random() < 0.5;
  return { gender: female ? "nu" : "nam", face: Math.floor(Math.random() * 3),
    hairStyle: female ? Math.floor(Math.random() * 2) : 2,
    hairColor: [0.2, 0.15, 0.1], skin: [0.98, 0.8, 0.65],
    shirt: shirts[Math.floor(Math.random() * shirts.length)], pants: [0.35, 0.45, 0.75] };
}

// ---------------- Props riêng từng khu ----------------
function aabb(cx, cz, w, d, label) {
  return { kind: "aabb", minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, label };
}
function circle(x, z, r, label) { return { kind: "circle", x, z, r, label }; }

function buildThemeProps(scene) {
  const root = scene.createRootEntity(`Theme-${D.theme}`);
  const extra = [];
  const plane = (w, d, x, y, z, c) => box(root, engine, "ground", w, 0.04, d, x, y, z, c, 0.95);
  if (D.theme === "oldtown") {
    for (let x = -24; x <= 24; x += 6) {
      ball(root, engine, "lantern", 0.24, x, 3.4, -3.1, [0.95, 0.3, 0.22]);
      ball(root, engine, "lantern", 0.2, x + 3, 3.1, 3.4, [0.98, 0.75, 0.25]);
      box(root, engine, "oldhouse", 3.4, 4.6, 0.5, x, 2.3, -4.9, [0.92, 0.78, 0.5]);
    }
    box(root, engine, "gate", 5.5, 3.6, 0.6, -18, 1.8, -3.6, [0.75, 0.55, 0.35]);
    extra.push(aabb(-18, -3.6, 5.5, 0.6, "old-gate"));
  } else if (D.theme === "village") {
    plane(76, 7, 0, 0.01, 8.5, [0.45, 0.78, 0.35]); // ruộng lúa
    for (let x = -27; x <= 27; x += 9) {
      cyl(root, engine, "palmTrunk", 0.09, 0.13, 2.6, x, 1.3, -3.2, [0.5, 0.38, 0.25], 8);
      ball(root, engine, "palmTop", 0.95, x, 3.0, -3.2, [0.3, 0.72, 0.35], 0.55);
      cone(root, engine, "thatched", 1.7, 0.8, x + 4, 2.5, -2.6, [0.78, 0.62, 0.35], 10);
      extra.push(circle(x, -3.2, 0.3, "palm"));
    }
  } else if (D.theme === "apartment") {
    for (const x of [-20, -7, 7, 20]) {
      box(root, engine, "tower", 9, 13, 2.5, x, 6.5, -7.5, [0.82, 0.85, 0.9]);
      for (let f = 0; f < 5; f++) {
        for (let wI = 0; wI < 4; wI++) {
          box(root, engine, "win", 1.1, 1.2, 0.1, x - 3 + wI * 2, 2.4 + f * 2.4, -6.2,
            (f + wI) % 3 ? [0.4, 0.6, 0.85] : [0.98, 0.85, 0.45]);
        }
      }
    }
    box(root, engine, "playground", 4, 0.15, 2.4, 13, 0.08, 3.6, [0.9, 0.5, 0.4]);
    extra.push(aabb(13, 3.6, 4, 2.4, "playground"));
  } else if (D.theme === "factory") {
    box(root, engine, "factory", 26, 6, 2.5, 0, 3, -7.2, [0.68, 0.72, 0.78]);
    for (const x of [-10, 0, 10]) {
      cyl(root, engine, "chimney", 0.55, 0.7, 7, x, 6.5, -7.4, [0.75, 0.45, 0.35], 12);
      ball(root, engine, "smoke", 0.8, x, 10.4, -7.4, [0.92, 0.92, 0.94], 0.7);
    }
    box(root, engine, "factoryGate", 8, 0.7, 0.4, 0, 3.4, -3.9, [0.25, 0.55, 0.85]);
    for (const x of [-3.8, 3.8]) {
      box(root, engine, "gatePost", 0.5, 3.4, 0.5, x, 1.7, -3.9, [0.85, 0.85, 0.88]);
      extra.push(circle(x, -3.9, 0.4, "factory-gate"));
    }
  } else if (D.theme === "benthanh") {
    box(root, engine, "marketHall", 22, 4.6, 2.6, 0, 2.3, -6.4, [0.95, 0.85, 0.62]);
    box(root, engine, "tower", 2.6, 8.6, 2.2, 0, 4.3, -6.2, [0.97, 0.9, 0.7]);
    cone(root, engine, "towerRoof", 2.0, 1.6, 0, 9.4, -6.2, [0.8, 0.35, 0.28], 4);
    cyl(root, engine, "clock", 0.85, 0.85, 0.16, 0, 7.4, -5.0, [0.98, 0.97, 0.92], 24)
      .transform.setRotation(90, 0, 0);
    box(root, engine, "arch", 7, 0.8, 0.5, 0, 3.6, -4.6, [0.9, 0.45, 0.25]);
    for (const x of [-16, 16]) {
      box(root, engine, "sideWing", 7, 3.6, 2.2, x, 1.8, -6.2, [0.93, 0.8, 0.55]);
    }
  } else if (D.theme === "foodnight") {
    for (let x = -24; x <= 24; x += 4) {
      ball(root, engine, "neon", 0.16, x, 3.2, -2.8, [0.98, 0.4, 0.75]);
      ball(root, engine, "neon", 0.16, x + 2, 3.5, 3.6, [0.35, 0.85, 0.98]);
      box(root, engine, "neonSign", 1.7, 0.5, 0.12, x + 1, 2.7, -4.7,
        [[0.98, 0.35, 0.6], [0.3, 0.85, 0.95], [0.98, 0.8, 0.25]][Math.abs(x / 4) % 3]);
    }
    for (const x of [-12, -4, 5, 13]) {
      cyl(root, engine, "table", 0.62, 0.62, 0.08, x, 0.55, 3.1, [0.25, 0.55, 0.95], 14);
      extra.push(circle(x, 3.1, 0.65, "night-table"));
    }
  } else if (D.theme === "river") {
    plane(76, 8, 0, 0.02, 9.5, [0.3, 0.65, 0.9]); // mặt sông
    for (const x of [-18, -6, 7, 18]) {
      const boat = root.createChild("Boat");
      boat.transform.setPosition(x, 0.12, 7.6 + (Math.abs(x) % 3));
      box(boat, engine, "hull", 3.6, 0.55, 1.2, 0, 0.3, 0, [0.55, 0.38, 0.22]);
      cone(boat, engine, "canopy", 1.15, 0.7, -0.4, 1.05, 0, [0.78, 0.62, 0.35], 10);
      ball(boat, engine, "fruit", 0.55, 1.1, 0.75, 0, [0.98, 0.65, 0.2], 0.75);
      cyl(root, engine, "dockPost", 0.09, 0.11, 1.1, x - 2.4, 0.55, 5.4, [0.5, 0.38, 0.25], 8);
      extra.push(circle(x - 2.4, 5.4, 0.22, "dock-post"));
    }
  } else if (D.theme === "walking") {
    plane(56, 9, 0, 0.015, 1.2, [0.82, 0.78, 0.85]); // quảng trường
    cyl(root, engine, "fountain", 2.3, 2.5, 0.55, 12, 0.28, 1.6, [0.75, 0.82, 0.9], 24);
    cyl(root, engine, "fountainWater", 2.05, 2.05, 0.12, 12, 0.58, 1.6, [0.4, 0.75, 0.98], 24);
    ball(root, engine, "fountainTop", 0.42, 12, 1.7, 1.6, [0.65, 0.88, 0.98]);
    extra.push(circle(12, 1.6, 2.55, "fountain"));
    for (let x = -24; x <= 24; x += 8) {
      cyl(root, engine, "lamp", 0.06, 0.08, 3.2, x, 1.6, 4.4, [0.35, 0.38, 0.45], 8);
      ball(root, engine, "lampBall", 0.24, x, 3.35, 4.4, [0.98, 0.88, 0.55]);
      extra.push(circle(x, 4.4, 0.2, "plaza-lamp"));
    }
  } else if (D.theme === "station") {
    plane(76, 3.4, 0, 0.03, 7.8, [0.45, 0.45, 0.5]); // đường ray
    for (let x = -34; x <= 34; x += 2) box(root, engine, "sleeper", 0.5, 0.07, 2.2, x, 0.07, 7.8, [0.45, 0.35, 0.25]);
    const train = root.createChild("Train");
    train.transform.setPosition(-6, 0, 7.8);
    box(train, engine, "loco", 6.5, 2.4, 2.2, 0, 1.65, 0, [0.25, 0.5, 0.85]);
    box(train, engine, "car", 7.5, 2.3, 2.2, 7.6, 1.6, 0, [0.9, 0.55, 0.25]);
    box(train, engine, "car", 7.5, 2.3, 2.2, 15.6, 1.6, 0, [0.35, 0.75, 0.5]);
    for (let i = 0; i < 9; i++) {
      box(train, engine, "trainWin", 0.9, 0.8, 0.1, -2 + i * 2.1, 1.95, -1.12, [0.75, 0.9, 0.98]);
    }
    box(root, engine, "stationSign", 9, 0.9, 0.4, 0, 4.4, -4.9, [0.2, 0.45, 0.8]);
    box(root, engine, "platformRoof", 30, 0.18, 3.4, 0, 3.9, 4.9, [0.65, 0.7, 0.78]);
    for (const x of [-14, -5, 5, 14]) {
      cyl(root, engine, "platformPost", 0.09, 0.11, 3.9, x, 1.95, 5.9, [0.45, 0.48, 0.55], 8);
      extra.push(circle(x, 5.9, 0.22, "platform-post"));
    }
  } else if (D.theme === "beach") {
    plane(76, 7.5, 0, 0.02, 5.2, [0.97, 0.88, 0.62]); // cát
    plane(76, 7, 0, 0.03, 11.5, [0.25, 0.7, 0.95]); // biển
    const umbColors = [[0.95, 0.4, 0.35], [0.3, 0.65, 0.95], [0.98, 0.8, 0.25], [0.4, 0.85, 0.5]];
    [-20, -11, 10, 19].forEach((x, i) => {
      cyl(root, engine, "umbPole", 0.04, 0.04, 2.1, x, 1.05, 4.2, [0.9, 0.9, 0.9], 8);
      cone(root, engine, "umb", 1.7, 0.55, x, 2.3, 4.2, umbColors[i % 4], 14);
      box(root, engine, "towel", 1.5, 0.05, 0.8, x + 1.2, 0.06, 4.6, umbColors[(i + 1) % 4]);
      extra.push(circle(x, 4.2, 0.22, "beach-umbrella"));
    });
    for (const x of [-16, 15]) {
      cyl(root, engine, "palmTrunk", 0.1, 0.15, 3.0, x, 1.5, -2.8, [0.55, 0.42, 0.28], 8);
      ball(root, engine, "palmTop", 1.1, x, 3.4, -2.8, [0.3, 0.75, 0.38], 0.5);
      extra.push(circle(x, -2.8, 0.32, "palm"));
    }
  }
  // Gian hàng của người chơi (cố định giữa khu) + biển tên khu.
  const stall = root.createChild("MyStall");
  stall.transform.setPosition(STALL.x, 0, STALL.z);
  box(stall, engine, "counter", 2.6, 0.8, 1.0, 0, 0.42, 0, [0.72, 0.52, 0.35]);
  box(stall, engine, "counterTop", 2.8, 0.09, 1.15, 0, 0.86, 0, [0.92, 0.78, 0.55]);
  box(stall, engine, "sign", 2.7, 0.5, 0.1, 0, 2.0, 0.35, [0.92, 0.42, 0.2]);
  for (const dx of [-1.3, 1.3]) cyl(stall, engine, "post", 0.05, 0.05, 2.3, dx, 1.15, -0.3, [0.55, 0.45, 0.35], 8);
  const roof = box(stall, engine, "roof", 3.4, 0.09, 2.0, 0, 2.42, 0, [0.95, 0.55, 0.25]);
  roof.transform.setRotation(-7, 0, 0);
  D.hotGoods.forEach((id, i) => {
    const g = GOOD_BY_ID[id];
    if (g) ball(stall, engine, "goods", 0.21, -0.9 + i * 0.6, 1.08, 0.1, g.color, 0.85);
  });
  extra.push(aabb(STALL.x, STALL.z, 2.8, 1.15, "my-stall"));
  return extra;
}

// ---------------- Boot ----------------
async function boot() {
  engine = await WebGLEngine.create({ canvas: "district-canvas" });
  engine.canvas.resizeByClientSize();
  window.addEventListener("resize", () => engine.canvas.resizeByClientSize());
  const scene = engine.sceneManager.activeScene;
  const lights = setupSkyAndLight(engine, scene);
  lights.skyMat.skyTint = new Color(D.sky[0], D.sky[1], D.sky[2], 1);
  lights.sun.color = new Color(D.sun[0], D.sun[1], D.sun[2], 1);
  lights.sun.intensity = D.sunIntensity;
  scene.fogColor = new Color(D.sky[0], D.sky[1], D.sky[2], 1);
  cameraEntity = scene.createRootEntity("MainCamera");
  camera = cameraEntity.addComponent(Camera);
  camera.fieldOfView = 40;
  camera.nearClipPlane = 0.1;
  camera.farClipPlane = 180;
  world = buildArea(engine, scene, D.area, store.district(), SLOT_XS, store.s.stallTier, -1);
  world.sun = lights.sun; world.sunEntity = lights.sunEntity; world.skyMat = lights.skyMat;
  // Model đồng bộ index: traffic đa dạng thay xe máy cũ + nhà theo bậc +
  // xe đậu vỉa hè (nhà mình đúng bậc/màu nếu đã mua, còn lại nhà mẫu khu).
  for (const bike of world.motorbikes) bike.e.isActive = false;
  traffic = new TrafficSystem(engine, world.root,
    [{ z: 5.6, dir: 1, speed: 6.5 }, { z: 8.8, dir: -1, speed: 7.5 }],
    9, 38, `district-${D.id}`);
  const myHouse = store.s.houseMirror;
  const houseTiers = [myHouse?.tier ?? "nha-cap-4", "nha-pho", "san-vuon"];
  houseTiers.forEach((tier, i) => {
    const h = buildHouseModel(engine, world.root, tier, {
      interior: false,
      wallColor: i === 0 ? myHouse?.wallColor : undefined,
      roofColor: i === 0 ? myHouse?.roofColor : undefined,
      yard: i === 0 ? myHouse?.yard : undefined,
    });
    h.root.transform.setPosition(-15 + i * 13.5, 0, -8.2);
    h.root.transform.setScale(0.58, 0.58, 0.58);
  });
  ["xe-ga", "oto-nho", "ban-tai"].forEach((id, i) => {
    const v = buildVehicleModel(engine, world.root, id, { plate: `59-X1 200.0${i}` });
    v.root.transform.setPosition(12.5 + i * 5.2, 0, 3.1);
    v.root.transform.setRotation(0, 18, 0);
  });
  colliders = buildColliders(D.area, SLOT_XS, store.s.stallTier, -1)
    .concat(buildThemeProps(scene));

  let h = 0;
  for (const c of online.sessionId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const parts = buildCharacterModel(engine, scene.createRootEntity("PlayerRoot"), myOutfit()).parts;
  applyFashion(engine, parts, store.s.fashionEquipped, store.s.appearance.shirt);
  me = mkActor(parts, { x: -1.6 + (h % 3) * 1.7, z: 1.8 }, store.s.name);
  me.label = makeLabel(titleLabelHtml(store.s.name, store.s.level, myTitle().id));
  if (store.s.auraOn !== false) me.aura = buildAura(engine, me.parts.root, titleTier(myTitle().level), 2);
  me.parts.root.transform.setPosition(me.pos.x, 0, me.pos.z);

  // NPC hàng xóm riêng của khu.
  D.npcs.forEach((n, i) => {
    const p = buildCharacterModel(engine, scene.createRootEntity("NpcRoot"), npcBag.next()).parts;
    const actor = mkActor(p, { x: -14 + i * 13, z: 0.2 + (i % 2) * 1.6 }, n.name);
    actor.def = n;
    actor.wanderAt = 0;
    actor.label = makeLabel(`🏘️ ${esc(n.name)}`);
    actor.parts.root.transform.setPosition(actor.pos.x, 0, actor.pos.z);
    npcs.push(actor);
  });
  // Công an tuần tra khu.
  const policeParts = buildCharacterModel(engine, scene.createRootEntity("PoliceRoot"),
    { modelId: "cong-an", shirt: -1, hair: -1, hat: "" }).parts;
  police = mkActor(policeParts, { x: -20, z: 3.4 }, "Công an khu");
  police.label = makeLabel("👮 Công an");
  police.parts.root.transform.setPosition(police.pos.x, 0, police.pos.z);

  wireInput();
  renderPanel();
  renderQuest();
  renderUnlock();
  if (!store.s.created) {
    toast("Chưa có nhân vật — về Trang chủ tạo nhân vật, tiền/kho dùng chung save.", 7000);
  } else if (unlocked()) {
    toast(`${D.emoji} ${D.name}: khách sẽ tới gian giữa khu, bấm BÁN (Space) để bán!`, 5500);
  }
  const loop = scene.createRootEntity("DistrictLoop");
  class Loop extends Script { onUpdate(dt) { update(dt); } }
  loop.addComponent(Loop);
  engine.run();
}

// ---------------- Khách hàng ----------------
function spawnCustomer() {
  if (!unlocked() || customers.length >= 7) return null;
  const scene = engine.sceneManager.activeScene;
  const goodId = D.hotGoods[Math.floor(Math.random() * D.hotGoods.length)];
  const good = GOOD_BY_ID[goodId];
  const fromLeft = Math.random() < 0.5;
  const parts = buildCharacterModel(engine, scene.createRootEntity("CustomerRoot"), customerBag.next()).parts;
  const actor = mkActor(parts, { x: fromLeft ? -16 : 16, z: 1.8 }, CUSTOMER_NAMES[Math.floor(Math.random() * CUSTOMER_NAMES.length)]);
  actor.good = good;
  actor.state = "walk-in";
  actor.patience = 28;
  actor.patienceMax = 28;
  actor.queueIdx = customers.filter((c) => c.state === "waiting" || c.state === "walk-in").length % QUEUE.length;
  actor.label = makeLabel(`${good.emoji} ${esc(good.name)}<div class="patience"><i style="width:100%"></i></div>`);
  actor.parts.root.transform.setPosition(actor.pos.x, 0, actor.pos.z);
  customers.push(actor);
  return actor;
}

function removeCustomer(c) {
  c.parts.root.destroy();
  c.label?.remove();
  const i = customers.indexOf(c);
  if (i >= 0) customers.splice(i, 1);
}

function floater(actor, text) {
  if (!actor) return;
  const p = screenOf(actor.pos.x, 1.95, actor.pos.z);
  const el = document.createElement("div");
  el.className = "floater";
  el.textContent = text;
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
  $("labels").appendChild(el);
  window.setTimeout(() => el.remove(), 1450);
}

async function payCustomer(c) {
  const price = priceOf(c.good);
  const ok = await transact("sell", `Bán ${c.good.name} ở ${D.name}`, price, c.good.id, -1);
  if (!ok) {
    toast(`Kho hết ${c.good.name} hoặc server từ chối — nhập hàng ở bảng 🧺 Gian hàng.`);
    return false;
  }
  progress.sold[D.id] = soldHere() + 1;
  saveDistrictProgress(progress);
  store.s.today.served++;
  if (!online.connected) store.addXp(7); // online: server cộng EXP trong sell tx
  store.save();
  floater(me, `💰 +${fmt(price)}`);
  floater(c, "😋 Cảm ơn!");
  setAnim(c.parts, "Happy", time, 0.9);
  c.state = "leave";
  renderQuest();
  renderPanel();
  return true;
}

async function serve() {
  if (!me || serving || !unlocked()) return false;
  // Ưu tiên bắt khách ăn quỵt đang chạy gần mình.
  const runner = customers.find((c) => c.state === "anquyt" && dist2d(me.pos, c.pos) < 3.4);
  if (runner) {
    serving = true;
    try {
      floater(runner, "😱 Bị bắt quả tang!");
      toast(`🏃 Bắt được khách ăn quỵt ${runner.good.name} — khách trả tiền!`);
      return await payCustomer(runner);
    } finally { serving = false; }
  }
  const waiting = customers
    .filter((c) => c.state === "waiting")
    .sort((a, b) => dist2d(me.pos, a.pos) - dist2d(me.pos, b.pos))[0];
  if (!waiting) {
    toast("Chưa có khách chờ ở gian — rao hàng 📣 để hút khách!");
    return false;
  }
  if (dist2d(me.pos, waiting.pos) > 3.6 && dist2d(me.pos, STALL) > 3.2) {
    moveTarget = nearestFreePoint({ x: waiting.pos.x, z: waiting.pos.z + 0.9 }, ACTOR_RADIUS, colliders);
    toast(`Chạy tới gian bán ${waiting.good.emoji} ${waiting.good.name} cho khách!`);
    return false;
  }
  if ((store.s.inventory[waiting.good.id] ?? 0) < 1) {
    toast(`Hết ${waiting.good.emoji} ${waiting.good.name} trong kho — bấm 🧺 Gian hàng nhập thêm!`, 5000);
    $("panel").classList.remove("hidden");
    renderPanel();
    return false;
  }
  serving = true;
  try {
    setAnim(me.parts, "Interact", time, 0.7);
    // Ăn quỵt theo mức khu: khách cầm hàng chạy, đuổi theo bắt lại.
    if (Math.random() < D.anquyt) {
      waiting.state = "anquyt";
      waiting.escapeAt = time + 7;
      floater(waiting, "🏃 Ăn quỵt chạy!");
      toast(`⚠️ Khách ăn quỵt ${waiting.good.name} bỏ chạy — đuổi theo chạm vào để bắt!`, 5000);
      return true;
    }
    return await payCustomer(waiting);
  } finally { serving = false; }
}

async function buyStock(goodId, qty = 5) {
  const good = GOOD_BY_ID[goodId];
  if (!good) return false;
  const cost = good.cost * qty;
  const ok = await transact("buy", `Nhập ${good.name} ở ${D.name}`, -cost, goodId, qty);
  if (ok) toast(`🧺 Nhập ${qty} ${good.emoji} ${good.name} (−${fmt(cost)}). Kho: ${store.s.inventory[goodId] ?? 0}`);
  else toast("Không nhập được — kiểm tra tiền mặt.");
  renderPanel();
  return ok;
}

function rao() {
  if (!unlocked()) return false;
  if (time - raoAt < 12) {
    toast(`📣 Rao vừa xong, chờ ${Math.ceil(12 - (time - raoAt))}s nữa.`);
    return false;
  }
  raoAt = time;
  store.s.today.rao++;
  store.save();
  setAnim(me.parts, "Wave", time, 1.2);
  floater(me, `📣 ${D.hotGoods.map((id) => GOOD_BY_ID[id]?.emoji).join(" ")} Mại dô!`);
  let spawned = 0;
  for (let i = 0; i < 3; i++) if (spawnCustomer()) spawned++;
  toast(spawned ? `📣 Rao hàng! ${spawned} khách đang kéo tới gian.` : "📣 Rao hàng! Gian đã đông khách.");
  return true;
}

function talk() {
  const near = npcs.sort((a, b) => dist2d(me.pos, a.pos) - dist2d(me.pos, b.pos))[0];
  if (!near || dist2d(me.pos, near.pos) > 4.5) {
    if (near) moveTarget = nearestFreePoint({ x: near.pos.x, z: near.pos.z + 1 }, ACTOR_RADIUS, colliders);
    toast(near ? `Chạy tới nói chuyện với ${near.name}…` : "Không có hàng xóm gần đây.");
    return false;
  }
  setAnim(near.parts, "Talk", time, 1.6);
  floater(near, `💬 ${near.def.line}`);
  toast(`🏘️ ${near.name}: "${near.def.line}"`, 6500);
  return true;
}

const EMOTES = ["😄", "👋", "❤️", "🔥", "👏", "😏"];
let emoteIdx = 0;
function emote() {
  const e = EMOTES[emoteIdx++ % EMOTES.length];
  setAnim(me.parts, "Happy", time, 0.9);
  floater(me, e);
  if (online.connected) online.sendChat(e);
  return e;
}

// ---------------- Mở khóa / bảo kê / nhiệm vụ ----------------
async function unlockDistrict() {
  if (unlocked()) return true;
  if (store.s.level < D.unlockLevel) {
    toast(`Cần cấp ${D.unlockLevel} để mở ${D.name} (bạn cấp ${store.s.level}). Bán hàng lên cấp ở khu đã mở!`, 6000);
    return false;
  }
  if (D.unlockCost > 0) {
    const ok = await transact("spend", `Mở khóa khu ${D.name}`, -D.unlockCost);
    if (!ok) {
      toast(`Không đủ ${fmt(D.unlockCost)} mở khu ${D.name} (hiện có ${fmt(store.s.cash)}).`);
      return false;
    }
  }
  markDistrictUnlocked(D, progress);
  renderUnlock();
  renderPanel();
  toast(`🔓 Đã mở ${D.emoji} ${D.name}! Khách bắt đầu tới gian.`, 6000);
  spawnCustomer();
  return true;
}

async function payBaoke() {
  if (baokeActive()) {
    toast("🛡️ Bảo kê khu này còn hiệu lực hôm nay.");
    return true;
  }
  const ok = await transact("baoke", `Bảo kê ${D.name}`, -D.baokeFee);
  if (!ok) {
    toast(`Không đủ ${fmt(D.baokeFee)} đóng bảo kê.`);
    return false;
  }
  progress.baoke[D.id] = Date.now() + 12 * 3600 * 1000;
  saveDistrictProgress(progress);
  toast(`🛡️ Đã đóng bảo kê ${D.name} — bày rộng thoải mái 12 giờ.`);
  renderPanel();
  return true;
}

function questKey() { return `${store.s.day}:${D.id}`; }
async function claimQuest() {
  if (soldHere() < D.quest.sell || progress.questClaimed.includes(questKey())) return false;
  const ok = await transact("earn", `Nhiệm vụ khu ${D.name}`, D.quest.reward);
  if (!ok) return false;
  progress.questClaimed.push(questKey());
  saveDistrictProgress(progress);
  await gainXp(15, "districtQuest");
  toast(`🎁 Nhiệm vụ ${D.name} xong: +${fmt(D.quest.reward)}, +15 XP!`);
  renderQuest();
  return true;
}

function renderQuest() {
  const boxEl = $("quest-box");
  if (!unlocked()) {
    boxEl.innerHTML = `🔒 ${esc(D.name)} chưa mở — cấp ${D.unlockLevel} + ${fmt(D.unlockCost)}`;
    return;
  }
  const done = soldHere() >= D.quest.sell;
  const claimed = progress.questClaimed.includes(questKey());
  boxEl.innerHTML = `📜 ${esc(D.quest.text)}: <b>${Math.min(soldHere(), D.quest.sell)}/${D.quest.sell}</b>` +
    ` · thưởng ${fmt(D.quest.reward)}` +
    (claimed ? " · ✅ đã nhận" : done
      ? ` <button class="mg-btn small primary" id="btn-claim-quest">🎁 Nhận thưởng</button>` : "");
  const btn = $("btn-claim-quest");
  if (btn) btn.onclick = () => void claimQuest();
}

function renderUnlock() {
  const overlay = $("unlock-overlay");
  if (unlocked()) {
    overlay.classList.add("hidden");
    return;
  }
  overlay.classList.remove("hidden");
  $("unlock-cond").innerHTML =
    `Điều kiện mở: <b>cấp ${D.unlockLevel}</b> (bạn cấp ${store.s.level}) + ` +
    `<b>${fmt(D.unlockCost)}</b> phí mở khu (hiện có ${fmt(store.s.cash)}).<br>` +
    `<span class="mg-muted">Giá bán khu này ×${D.priceMul} · khách ×${D.customerMul} · ` +
    `sự kiện: ${esc(D.event.name)}</span>`;
  $("btn-unlock").textContent = store.s.level < D.unlockLevel
    ? `🔒 Cần cấp ${D.unlockLevel}` : `🔓 Mở khóa — ${fmt(D.unlockCost)}`;
}

function renderPanel() {
  const ev = eventState();
  $("panel-info").innerHTML =
    `Giá bán ×${D.priceMul}${ev.active ? " (+20% sự kiện)" : ""} · khách ×${D.customerMul} · ` +
    `ăn quỵt ${Math.round(D.anquyt * 100)}% · phạt công an ${fmt(Math.round(50000 * D.policeMul))}<br>` +
    `${esc(D.event.name)}: ${esc(D.event.desc)} — ${ev.active ? `đang diễn ra, còn ${ev.inSec}s` : `sau ${ev.inSec}s`}<br>` +
    `Bảo kê: ${baokeActive() ? "🛡️ còn hiệu lực" : "chưa đóng hôm nay"}`;
  $("hot-list").innerHTML = D.hotGoods.map((id) => {
    const g = GOOD_BY_ID[id];
    const stock = store.s.inventory[id] ?? 0;
    return `<button class="hot-btn" data-buy="${id}">
      <span>${g.emoji}</span><span class="grow">${esc(g.name)}<br>
      <span class="mg-muted">bán ${fmt(priceOf(g))} · kho ${stock}</span></span>
      <span>Nhập 5 · ${fmt(g.cost * 5)}</span></button>`;
  }).join("");
  for (const b of document.querySelectorAll("[data-buy]")) {
    b.onclick = () => void buyStock(b.dataset.buy, 5);
  }
  $("travel-list").innerHTML = MAPGAME_DISTRICTS.map((d) => {
    const open = isDistrictUnlocked(d, progress);
    const here = d.id === D.id;
    const count = [...online.players.values()].filter((p) => p.area === d.id).length;
    return `<button class="travel-btn" data-travel="${d.file}" ${here ? "disabled" : ""}>
      <span>${d.emoji}</span><span class="grow">${esc(d.name)}${here ? " (đang ở đây)" : ""}<br>
      <span class="mg-muted">${open ? "đã mở" : `🔒 cấp ${d.unlockLevel} + ${fmt(d.unlockCost)}`}` +
      `${online.connected ? ` · ${count} người online` : ""}</span></span><span>➡️</span></button>`;
  }).join("");
  for (const b of document.querySelectorAll("[data-travel]")) {
    b.onclick = () => { location.href = pageHref(b.dataset.travel); };
  }
  $("btn-spread").textContent = `📣 Bày rộng: ${spread ? "BẬT" : "TẮT"}`;
}

// ---------------- Âm thanh môi trường ----------------
function toggleSound() {
  if (soundOn) {
    audioNodes.forEach((n) => { try { n.stop?.(); n.disconnect?.(); } catch { /* đã dừng */ } });
    audioNodes = [];
    soundOn = false;
    toast("🔇 Tắt âm thanh môi trường.");
    return false;
  }
  try {
    audioCtx = audioCtx ?? new (window.AudioContext || window.webkitAudioContext)();
    void audioCtx.resume();
    const gain = audioCtx.createGain();
    gain.gain.value = 0.035;
    gain.connect(audioCtx.destination);
    // Hai tông nền + LFO tạo cảm giác sóng/gió/chuông theo khu.
    for (const mul of [1, 1.5]) {
      const osc = audioCtx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = D.ambient.freq * mul;
      const lfo = audioCtx.createOscillator();
      lfo.frequency.value = 0.13 * mul;
      const lfoGain = audioCtx.createGain();
      lfoGain.gain.value = D.ambient.freq * 0.04;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      osc.connect(gain);
      osc.start();
      lfo.start();
      audioNodes.push(osc, lfo);
    }
    audioNodes.push(gain);
    soundOn = true;
    toast(`🔊 Âm thanh môi trường: ${D.ambient.label}.`);
    return true;
  } catch {
    toast("Trình duyệt không hỗ trợ WebAudio.");
    return false;
  }
}

// ---------------- Vòng lặp ----------------
function screenOf(x, y, z) {
  const canvas = $("district-canvas");
  const out = new Vector3();
  camera.worldToScreenPoint(new Vector3(x, y, z), out);
  const scale = canvas.width > 0 && canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
  return { x: out.x / scale, y: out.y / scale };
}
function placeLabel(a, height = 1.78) {
  if (!a?.label) return;
  const p = screenOf(a.pos.x, height, a.pos.z);
  a.label.style.left = `${p.x}px`;
  a.label.style.top = `${p.y}px`;
}
function actorMove(a, dx, dz, dynamic = []) {
  a.pos = moveWithCollision(a.pos, dx, dz, ACTOR_RADIUS, colliders, dynamic);
  a.pos.x = clamp(a.pos.x, -27.5, 27.5);
  a.pos.z = clamp(a.pos.z, -3.2, 5.9);
  a.parts.root.transform.setPosition(a.pos.x, 0, a.pos.z);
}
function faceToward(a, tx, tz, dt, rate = 12) {
  const target = Math.atan2(tx - a.pos.x, tz - a.pos.z);
  let d = target - a.yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  a.yaw += d * Math.min(1, dt * rate);
  a.parts.root.transform.setRotation(0, (a.yaw * 180) / Math.PI, 0);
}
function inputVector() {
  let x = 0, z = 0;
  if (keys.has("a") || keys.has("arrowleft")) x -= 1;
  if (keys.has("d") || keys.has("arrowright")) x += 1;
  if (keys.has("w") || keys.has("arrowup")) z -= 1;
  if (keys.has("s") || keys.has("arrowdown")) z += 1;
  if (joy.active) { x += joy.x; z += joy.y; }
  const len = Math.hypot(x, z);
  if (len > 1) { x /= len; z /= len; }
  return { x, z };
}

function updateCustomers(dt) {
  for (const c of [...customers]) {
    if (c.state === "walk-in" || c.state === "waiting") {
      const slot = QUEUE[c.queueIdx % QUEUE.length];
      const d = dist2d(c.pos, slot);
      if (d > 0.25) {
        c.state = "walk-in";
        const sp = 3.3;
        c.speed = sp;
        actorMove(c, ((slot.x - c.pos.x) / d) * sp * dt, ((slot.z - c.pos.z) / d) * sp * dt);
        faceToward(c, slot.x, slot.z, dt);
      } else {
        c.state = "waiting";
        c.speed = 0;
        faceToward(c, STALL.x, STALL.z, dt);
        c.patience -= dt;
        const bar = c.label.querySelector(".patience i");
        if (bar) {
          bar.style.width = `${clamp((c.patience / c.patienceMax) * 100, 0, 100)}%`;
          bar.style.background = c.patience < 8 ? "#e03131" : "#51cf66";
        }
        if (c.patience <= 0) {
          floater(c, "😤 Chờ lâu quá!");
          c.state = "leave";
        }
      }
    } else if (c.state === "anquyt") {
      // Chạy ra mép khu; người chơi chạm gần là bắt được.
      const dir = c.pos.x < 0 ? -1 : 1;
      c.speed = 3.1;
      actorMove(c, dir * c.speed * dt, 0.6 * dt);
      faceToward(c, c.pos.x + dir, c.pos.z + 0.6, dt);
      if (dist2d(me.pos, c.pos) < 1.25 && !serving) {
        serving = true;
        void payCustomer(c).finally(() => { serving = false; });
        floater(c, "😱 Bị bắt!");
      } else if (time > c.escapeAt || Math.abs(c.pos.x) > 26.5) {
        // Thoát: mất hàng (gift trừ kho server validate), không tiền.
        void transact("gift", `Khách ăn quỵt ${c.good.name} ở ${D.name}`, 0, c.good.id, -1);
        toast(`🏃 Khách ăn quỵt ${c.good.emoji} ${c.good.name} chạy mất — mất 1 món!`);
        removeCustomer(c);
        continue;
      }
    } else if (c.state === "leave") {
      const dir = c.pos.x < 0 ? -1 : 1;
      c.speed = 2.6;
      actorMove(c, dir * c.speed * dt, 0.3 * dt);
      faceToward(c, c.pos.x + dir, c.pos.z, dt);
      if (Math.abs(c.pos.x) > 26.5) {
        removeCustomer(c);
        continue;
      }
    }
    updateAnim(c.parts, dt, time, c.speed);
    placeLabel(c);
  }
}

function updateNpcs(dt) {
  for (const n of npcs) {
    if (time >= n.wanderAt) {
      n.wanderAt = time + 4 + Math.random() * 4;
      n.target = { x: clamp(n.pos.x + (Math.random() - 0.5) * 10, -24, 24),
        z: clamp(0.4 + Math.random() * 2.6, -2.4, 4.6) };
    }
    const d = n.target ? dist2d(n.pos, n.target) : 0;
    n.speed = d > 0.3 ? 1.5 : 0;
    if (n.speed) {
      actorMove(n, ((n.target.x - n.pos.x) / d) * n.speed * dt,
        ((n.target.z - n.pos.z) / d) * n.speed * dt);
      faceToward(n, n.target.x, n.target.z, dt);
    }
    updateAnim(n.parts, dt, time, n.speed);
    placeLabel(n);
  }
}

async function policeFine() {
  const fine = Math.round(50000 * D.policeMul);
  const ok = await transact("fine", `Phạt bày lấn vỉa hè ở ${D.name}`, -fine);
  toast(ok
    ? `👮 Công an phạt bày rộng lấn vỉa hè ở ${D.name}: −${fmt(fine)}. Đóng bảo kê để tránh!`
    : "👮 Công an nhắc nhở dọn hàng (không đủ tiền phạt).", 6000);
  spread = false;
  renderPanel();
}

function updatePolice(dt) {
  if (!police) return;
  const targetX = Math.sin(time * 0.11) * 22;
  const dx = targetX - police.pos.x;
  police.speed = Math.min(1.7, Math.abs(dx));
  if (Math.abs(dx) > 0.2) {
    actorMove(police, Math.sign(dx) * police.speed * dt, 0);
    faceToward(police, police.pos.x + Math.sign(dx), police.pos.z, dt);
  }
  updateAnim(police.parts, dt, time, police.speed);
  placeLabel(police);
  if (spread && unlocked() && !baokeActive() && time - fineAt > 20 &&
      dist2d(police.pos, me.pos) < 3.2) {
    fineAt = time;
    void policeFine();
  }
}

function syncRemotes(dt) {
  const seen = new Set();
  for (const p of online.players.values()) {
    if (p.area !== D.id) continue;
    seen.add(p.id);
    let r = remotes.get(p.id);
    if (!r) {
      const scene = engine.sceneManager.activeScene;
      const outfit = p.outfit ? decodeOutfit(p.outfit) : outfitFromLegacyChar(p.char);
      if (outfit.modelId === "glb-nam-chinh") outfit.modelId = "nam-ban-hang";
      const parts = buildCharacterModel(engine, scene.createRootEntity("RemoteRoot"), outfit).parts;
      r = mkActor(parts, { x: p.x, z: p.z }, p.name);
      r.target = { x: p.x, z: p.z };
      r.label = makeLabel(titleLabelHtml(p.name, p.level ?? 1, p.titleId));
      r.parts.root.transform.setPosition(p.x, 0, p.z);
      remotes.set(p.id, r);
    }
    r.name = p.name;
    r.label.innerHTML = titleLabelHtml(p.name, p.level ?? 1, p.titleId);
    const auraKey = `${p.titleId ?? ""}|${store.s.auraOthers ?? 2}`;
    if (r.auraKey !== auraKey) {
      r.auraKey = auraKey;
      r.aura?.destroy(); r.aura = null;
      if ((store.s.auraOthers ?? 2) > 0) {
        const rt = titleById(p.titleId) ?? titleForLevel(p.level ?? 1);
        r.aura = buildAura(engine, r.parts.root, titleTier(rt.level), store.s.auraOthers ?? 2);
      }
    }
    r.aura?.update(time);
    r.target = { x: p.x, z: p.z };
    const before = { ...r.pos };
    const k = Math.min(1, dt * 10);
    r.pos.x += (r.target.x - r.pos.x) * k;
    r.pos.z += (r.target.z - r.pos.z) * k;
    r.speed = dt > 0 ? Math.hypot(r.pos.x - before.x, r.pos.z - before.z) / dt : 0;
    r.parts.root.transform.setPosition(r.pos.x, 0, r.pos.z);
    if (r.speed > 0.3) faceToward(r, r.target.x, r.target.z, dt);
    updateAnim(r.parts, dt, time, r.speed);
    placeLabel(r);
  }
  for (const [id, r] of [...remotes.entries()]) {
    if (!seen.has(id)) {
      r.parts.root.destroy();
      r.label?.remove();
      remotes.delete(id);
    }
  }
}

function update(rawDt) {
  const dt = Math.min(rawDt, 0.1);
  time += dt;
  if (world) updateEnvironment(world, dt, time, false);
  traffic?.update(dt, camX, remotes.size + customers.length);
  if (!me) return;
  const input = inputVector();
  const manual = Math.hypot(input.x, input.z) > 0.12;
  if (manual) moveTarget = null;
  let moveVec = input;
  if (!manual && moveTarget) {
    const d = dist2d(me.pos, moveTarget);
    if (d < 0.18) { moveTarget = null; moveVec = { x: 0, z: 0 }; }
    else {
      const steer = steerTarget(me.pos, moveTarget, ACTOR_RADIUS, colliders);
      const dx = steer.x - me.pos.x;
      const dz = steer.z - me.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      moveVec = { x: dx / len, z: dz / len };
    }
  }
  const speedBase = 3.6;
  me.speed = Math.hypot(moveVec.x, moveVec.z) * speedBase;
  if (me.speed > 0.1) {
    actorMove(me, moveVec.x * speedBase * dt, moveVec.z * speedBase * dt);
    faceToward(me, me.pos.x + moveVec.x, me.pos.z + moveVec.z, dt);
  }
  updateAnim(me.parts, dt, time, me.speed);
  me.aura?.update(time);
  placeLabel(me);

  // Khách tới theo nhịp khu + sự kiện + bày rộng.
  if (unlocked() && time >= spawnAt) {
    const ev = eventState();
    const mul = D.customerMul * (ev.active ? 1.9 : 1) * (spread ? 1.5 : 1);
    spawnAt = time + clamp(7 / mul, 2.2, 12) * (0.7 + Math.random() * 0.6);
    spawnCustomer();
  }
  updateCustomers(dt);
  updateNpcs(dt);
  updatePolice(dt);
  syncRemotes(dt);

  const targetCamX = clamp(me.pos.x * 0.88, -21, 21);
  camX += (targetCamX - camX) * Math.min(1, dt * 4);
  cameraEntity.transform.setPosition(camX, camDist * 0.52, camDist);
  cameraEntity.transform.lookAt(new Vector3(camX, 1.15, -0.6));
  if (online.connected) online.sendMove(me.pos.x, me.pos.z, me.yaw, spread);
}

// ---------------- Input ----------------
function groundPointAt(clientX, clientY) {
  const canvas = $("district-canvas");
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
function moveTo(x, z) {
  moveTarget = nearestFreePoint({ x, z }, ACTOR_RADIUS, colliders);
  return moveTarget;
}

function wireInput() {
  window.addEventListener("keydown", (e) => {
    if (e.target?.tagName === "INPUT") return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (e.repeat) return;
    if (k === " " || k === "e") { e.preventDefault(); void serve(); }
    else if (k === "r") rao();
    else if (k === "t") talk();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
  const canvas = $("district-canvas");
  // Click/chạm nhân vật người chơi khác -> bảng tương tác (không di chuyển);
  // click đất trống -> đi tới; kéo/pinch không tính click.
  const pickRemote = (clientX, clientY) => {
    if (!camera || !remotes.size) return null;
    const rect = canvas.getBoundingClientRect();
    const list = [];
    for (const [id, r] of remotes) {
      const rp = online.players.get(id);
      if (!rp) continue;
      const head = screenOf(r.pos.x, 2.0, r.pos.z);
      const feet = screenOf(r.pos.x, 0, r.pos.z);
      list.push({
        id, name: rp.name, presence: rp,
        head: { x: rect.left + head.x, y: rect.top + head.y },
        feet: { x: rect.left + feet.x, y: rect.top + feet.y },
      });
    }
    const radius = window.matchMedia?.("(pointer: coarse)").matches ? 58 : 46;
    return nearestRemoteAt(list, clientX, clientY, radius)?.item ?? null;
  };
  const openRemote = (clientX, clientY) => {
    const hit = pickRemote(clientX, clientY);
    if (!hit) return false;
    moveTarget = null; // đứng lại, không chạy tới chỗ vừa click
    openInteractPlayer(hit.name, { x: clientX, y: clientY }, hit.presence);
    return true;
  };
  let downInfo = null;
  const activePointers = new Set();
  canvas.addEventListener("pointerdown", (e) => {
    activePointers.add(e.pointerId);
    if (e.button !== 0 || activePointers.size > 1) { downInfo = null; return; }
    downInfo = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (downInfo && e.pointerId === downInfo.id
      && Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) > 12) downInfo = null;
  });
  const endPointer = (e) => {
    activePointers.delete(e.pointerId);
    if (!downInfo || e.pointerId !== downInfo.id) return;
    const quick = performance.now() - downInfo.t < 600;
    downInfo = null;
    if (!quick) return;
    if (openRemote(e.clientX, e.clientY)) return;
    const g = groundPointAt(e.clientX, e.clientY);
    if (!g) return;
    // Chạm khách chờ gần đó = bán; chạm khách ăn quỵt = đuổi theo.
    const nearCustomer = customers
      .filter((c) => dist2d(g, c.pos) < 1.4)
      .sort((a, b) => dist2d(g, a.pos) - dist2d(g, b.pos))[0];
    if (nearCustomer?.state === "waiting") { void serve(); return; }
    moveTo(g.x, g.z);
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", (e) => { activePointers.delete(e.pointerId); downInfo = null; });
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault(); // chuột phải vào người = bảng tương tác, không menu trình duyệt
    openRemote(e.clientX, e.clientY);
  });
  canvas.addEventListener("wheel", (e) => {
    camDist = clamp(camDist + Math.sign(e.deltaY) * 1.2, 10, 20);
  }, { passive: true });

  const joyEl = $("joystick");
  const knob = $("joy-knob");
  let joyId = null;
  const joyMove = (e) => {
    const r = joyEl.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    const max = r.width / 2 - 8;
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    joy.x = dx / max;
    joy.y = dy / max;
  };
  joyEl.addEventListener("pointerdown", (e) => {
    joyId = e.pointerId;
    joy.active = true;
    joyEl.setPointerCapture(e.pointerId);
    joyMove(e);
  });
  joyEl.addEventListener("pointermove", (e) => { if (e.pointerId === joyId) joyMove(e); });
  const joyEnd = (e) => {
    if (e.pointerId !== joyId) return;
    joyId = null;
    joy.active = false; joy.x = 0; joy.y = 0;
    knob.style.transform = "translate(-50%,-50%)";
  };
  joyEl.addEventListener("pointerup", joyEnd);
  joyEl.addEventListener("pointercancel", joyEnd);

  const bind = (id, fn) => $(id).addEventListener("pointerdown", (e) => { e.preventDefault(); void fn(); });
  bind("btn-serve", () => serve());
  bind("btn-rao", () => rao());
  bind("btn-talk", () => talk());
  bind("btn-emote", () => emote());
  bind("btn-sound", () => toggleSound());
  $("btn-chat").onclick = () => $("chat-box").classList.toggle("hidden");
  $("btn-panel").onclick = () => { renderPanel(); $("panel").classList.toggle("hidden"); };
  $("btn-privacy").onclick = () => void interact().then((api) => api?.openPrivacy());
  $("btn-trade-history").onclick = () => void interact().then((api) => api?.openTradeHistory());
  $("btn-baoke").onclick = () => void payBaoke();
  $("btn-spread").onclick = () => {
    spread = !spread;
    toast(spread
      ? "📣 Bày rộng lấn vỉa hè: đông khách hơn, công an tới gần sẽ phạt nếu chưa bảo kê!"
      : "Dọn hàng gọn gàng, công an không phạt.");
    renderPanel();
  };
  $("btn-unlock").onclick = () => void unlockDistrict();
  const sendChat = () => {
    const input = $("chat-input");
    const text = input.value.trim();
    if (!text) return;
    if (!online.connected) { toast("Offline — chat cần nối server."); return; }
    online.sendChat(text);
    input.value = "";
  };
  $("btn-chat-send").onclick = sendChat;
  $("chat-input").addEventListener("keydown", (e) => { if (e.key === "Enter") sendChat(); });
}

// ---------------- Online / trạng thái ----------------
function playersHere() {
  return [...online.players.values()].filter((p) => p.area === D.id);
}
function renderStatus(on, note) {
  const pill = $("status-pill");
  pill.classList.toggle("online", on);
  pill.textContent = on
    ? `🟢 Online · ${playersHere().length + 1} người ở ${D.name}`
    : `🟡 ${note} · chơi đơn được`;
  const ev = eventState();
  $("event-pill").textContent = ev.active
    ? `${D.event.name} · còn ${ev.inSec}s`
    : `${D.event.name} sau ${ev.inSec}s`;
}
connectOnline(D.id, {
  onStatus: (on, note) => { renderStatus(on, note); renderPanel(); },
  onWelcome: () => {
    if (me && online.connected) online.sendMove(me.pos.x, me.pos.z, me.yaw, spread);
    renderStatus(true, "");
    renderUnlock();
    renderPanel();
  },
  onChat: (name, text) => {
    const log = $("chat-log");
    const row = document.createElement("div");
    row.innerHTML = `<b>${esc(name)}:</b> ${esc(text)}`;
    log.appendChild(row);
    while (log.children.length > 30) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
    const sender = [...remotes.values()].find((r) => r.name === name);
    if (sender) floater(sender, text.slice(0, 40));
  },
});
setInterval(() => {
  renderStatus(online.connected, online.connected ? "" : "Offline — chơi đơn");
  renderQuest();
}, 3000);
// Emote từ người khác: hiện bong bóng trên đầu nhân vật của họ ở khu này.
void interact().then((api) => api?.setHooks({
  onEmote: (from, _kind, label) => {
    const sender = [...remotes.values()].find((r) => r.name === from);
    if (sender) floater(sender, label);
  },
}));

boot().catch((e) => toast(`Không khởi tạo được WebGL: ${e?.message ?? e}`, 8000));

window.__mapgame = {
  page: "district", district: D.id, store, online,
  serve, buyStock, rao, talk, emote, moveTo, unlockDistrict, payBaoke,
  claimQuest, toggleSound, interact, openInteractPlayer,
  screenOf: (x, y, z) => {
    const rect = $("district-canvas").getBoundingClientRect();
    const p = screenOf(x, y, z);
    return { x: rect.left + p.x, y: rect.top + p.y };
  },
  setSpread: (v) => { spread = Boolean(v); renderPanel(); return spread; },
  spawnCustomer: () => Boolean(spawnCustomer()),
  state: () => ({
    ...profileState(), page: "district", district: D.id, districtName: D.name,
    unlocked: unlocked(), unlockLevel: D.unlockLevel, unlockCost: D.unlockCost,
    soldHere: soldHere(), quest: { ...D.quest, claimed: progress.questClaimed.includes(questKey()) },
    event: { ...D.event, ...eventState() }, spread, baoke: baokeActive(),
    priceMul: D.priceMul,
    prices: Object.fromEntries(D.hotGoods.map((id) => [id, priceOf(GOOD_BY_ID[id])])),
    me: me ? { x: me.pos.x, z: me.pos.z } : null,
    customers: customers.map((c) => ({ name: c.name, good: c.good.id, state: c.state,
      x: c.pos.x, z: c.pos.z, patience: Math.round(c.patience) })),
    npcs: npcs.map((n) => ({ name: n.name, x: n.pos.x, z: n.pos.z })),
    police: police ? { x: police.pos.x, z: police.pos.z } : null,
    playersHere: playersHere().length,
    remotes: [...remotes.values()].map((r) => ({ name: r.name, x: r.pos.x, z: r.pos.z })),
    outfit: myOutfit(), traffic: traffic?.cars.map((c) => c.model.def.id) ?? [],
  }),
};
