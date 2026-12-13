/**
 * mapgame/place.js — Engine dùng chung 5 trang địa điểm (benh-vien,
 * don-cong-an, cho, ngan-hang, cong-vien): viewport Galacean 3D như
 * index.html, joystick/WASD/click, NPC nghề riêng từng nơi không chồng
 * nhau, người chơi online thấy nhau + click tương tác, thú cưng đi
 * theo, xe đậu/chạy, top bar gọn, chat ẩn mặc định, hành động thật
 * qua transact server validate, chung save/account/1 server.
 */
import { Camera, Color, Ray, Script, Vector2, Vector3, WebGLEngine } from "@galacean/engine";
import { store, online, fmt, esc, toast, pageHref, connectOnline, transact,
  $, myTitle, titleLabelHtml, titleById, titleForLevel, titleTier, gainXp,
  openInteractPlayer, refreshCash } from "./common.js";
import { nearestRemoteAt } from "./interact-core.js";
import { buildAura } from "../dist/world/aura.js";
import { GOOD_BY_ID } from "../dist/data/catalog.js";
import { applyFashion, setAnim, updateAnim, box, ball, cyl, cone }
  from "../dist/world/character.js";
import { NpcModelBag, decodeOutfit, outfitFromLegacyChar, sanitizeOutfit }
  from "../dist/world/model-catalog.js";
import { TrafficSystem, buildCharacterModel, buildVehicleModel }
  from "../dist/world/model-builder.js";
import { buildPetFromCode } from "../dist/world/pet-builder.js";
import { PET_BY_ID } from "../dist/world/pet-catalog.js";
import { buildArea, setupSkyAndLight, updateEnvironment } from "../dist/world/scene.js";
import { buildColliders, moveWithCollision, nearestFreePoint, steerTarget, ACTOR_RADIUS }
  from "../dist/world/collision.js";
import { PLACES, PLACE_BY_ID } from "./place-data.js";

const P = PLACE_BY_ID[window.__placeId] ?? PLACES[0];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const SLOT_XS = [-20, -12, -4, 4, 12, 20];
const STATE_KEY = "hangrong.place.v1";
function loadState() {
  try { return JSON.parse(localStorage.getItem(STATE_KEY)) ?? {}; } catch { return {}; }
}
function saveState(s) {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch { /* đầy */ }
}
const placeState = loadState();
placeState.bank = placeState.bank ?? { savings: 0, since: 0, loan: 0 };
placeState.cooldown = placeState.cooldown ?? {};

document.title = `${P.emoji} ${P.name} — Ông Chủ Chợ Lớn`;

// ---------------- DOM: top bar gọn + chat ẩn ----------------
const stage = document.createElement("div");
stage.id = "stage";
stage.innerHTML = `
  <canvas id="place-canvas"></canvas>
  <div id="labels"></div>
  <div id="topbar">
    <a id="tb-home" href="${pageHref("../index.html")}">🏠</a>
    <span id="tb-title">${P.emoji} ${esc(P.name)}</span>
    <span id="tb-cash">💰 ${fmt(store.s.cash)}</span>
    <span id="tb-status">🟡 Đang nối…</span>
    <button id="tb-nav" title="Chỉ đường — đích nhanh" aria-label="Chỉ đường">🧭</button>
    <button id="tb-menu">☰</button>
  </div>
  <div id="panel" class="hidden">
    <h3>${P.emoji} ${esc(P.name)}</h3>
    <p class="mg-muted">${esc(P.desc)}</p>
    <p class="mg-muted" id="panel-info"></p>
    <h3>⚡ Hành động tại đây</h3>
    <div id="action-list"></div>
    <h3>🗺️ Đi nơi khác</h3>
    <div id="travel-list"></div>
    <div class="mg-row" style="margin-top:8px">
      <a class="mg-btn small ghost" href="${pageHref("../index.html")}">🏠 Trang chủ</a>
      <a class="mg-btn small ghost" href="${pageHref("home.html")}">🏮 Sảnh Mapgame</a>
      <a class="mg-btn small ghost" href="${pageHref("shop.html")}">🧺 Chợ bán đồ</a>
      <a class="mg-btn small" href="${pageHref("battle.html")}">🥊 Đấu trường</a>
    </div>
    <p class="mg-muted">Click/chạm người chơi khác: kết bạn, hàng xóm, thách đấu, giao dịch, tặng quà, chuyển tiền…</p>
    <div class="mg-row" style="margin-top:8px">
      <button class="mg-btn small" id="btn-nav-guide">🧭 Đích nhanh</button>
      <button class="mg-btn small" id="btn-tutorial">🎓 Hướng dẫn tân thủ</button>
    </div>
  </div>
  <div id="chat-box" class="hidden">
    <div id="chat-log"></div>
    <div class="mg-row">
      <input id="chat-input" maxlength="200" placeholder="Chat với người cùng nơi…" />
      <button class="mg-btn small primary" id="btn-chat-send">Gửi</button>
    </div>
  </div>
  <button id="btn-chat">💬<span id="chat-badge" class="hidden">0</span></button>
  <div id="joystick"><div id="joy-knob"></div></div>
  <div id="actions">
    <button class="act-btn" id="btn-act"><span class="emo">${P.emoji}</span>Dịch vụ</button>
    <button class="act-btn" id="btn-talk"><span class="emo">💬</span>Nói</button>
    <button class="act-btn" id="btn-emote"><span class="emo">😄</span>Emote</button>
  </div>
  <div id="keys-hint">WASD/joystick/click di chuyển · E Dịch vụ · T Nói chuyện</div>`;
document.body.appendChild(stage);

const style = document.createElement("style");
style.textContent = `
  html, body { height: 100%; overflow: hidden; position: fixed; inset: 0; }
  body { display: flex; flex-direction: column; }
  #stage { position: relative; flex: 1; min-height: 0; overflow: hidden; background: #87bfe8; }
  #place-canvas { display: block; width: 100%; height: 100%; touch-action: none; }
  #topbar { position: absolute; top: 6px; left: 6px; right: 6px; z-index: 30; height: 40px;
    display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 14px;
    background: rgba(28,20,12,.72); color: #fff; font-size: 12.5px; font-weight: 800; }
  #topbar a, #tb-menu, #tb-nav { color: #fff; text-decoration: none; background: rgba(255,255,255,.16);
    border: 0; border-radius: 10px; padding: 6px 9px; font-size: 15px; }
  #tb-title { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #tb-cash, #tb-status { white-space: nowrap; font-size: 11.5px; }
  @media (max-width: 430px) { #tb-status { display: none; } }
  #panel { position: absolute; top: 52px; right: 8px; z-index: 25; width: min(310px, calc(100vw - 16px));
    max-height: calc(100% - 180px); overflow-y: auto; background: rgba(255,248,238,.97);
    border: 2px solid #f0dcc0; border-radius: 16px; padding: 11px; box-shadow: 0 10px 28px rgba(0,0,0,.4); }
  #panel h3 { color: var(--accent); font-size: 14.5px; margin: 9px 0 6px; }
  #panel h3:first-child { margin-top: 0; }
  .act-row, .travel-btn { display: flex; width: 100%; align-items: center; gap: 7px; text-align: left;
    background: #fff; border: 2px solid #f0dcc0; border-radius: 12px; padding: 8px 9px;
    font-weight: 800; font-size: 12.5px; margin: 4px 0; color: var(--ink); }
  .act-row .grow, .travel-btn .grow { flex: 1; min-width: 0; }
  .act-row:disabled { opacity: .55; }
  #chat-box { position: absolute; left: 8px; bottom: calc(150px + env(safe-area-inset-bottom)); z-index: 28;
    width: min(320px, calc(100vw - 16px)); background: rgba(255,248,238,.97); border-radius: 14px;
    padding: 9px; box-shadow: 0 10px 28px rgba(0,0,0,.4); }
  #chat-log { max-height: 130px; overflow-y: auto; font-size: 12.5px; margin-bottom: 7px; }
  #chat-input { flex: 1; min-width: 0; padding: 9px; border-radius: 11px; border: 2px solid #f0dcc0; font: inherit; }
  #btn-chat { position: absolute; left: 14px; bottom: calc(148px + env(safe-area-inset-bottom)); z-index: 27;
    width: 46px; height: 46px; border-radius: 50%; border: 0; font-size: 20px;
    background: rgba(28,20,12,.78); box-shadow: 0 5px 14px rgba(0,0,0,.4); }
  #chat-badge { position: absolute; top: -4px; right: -4px; background: #e03131; color: #fff;
    border-radius: 999px; font-size: 11px; font-weight: 900; padding: 1px 6px; }
  #joystick { position: absolute; left: 16px; bottom: calc(20px + env(safe-area-inset-bottom)); z-index: 20;
    width: 118px; height: 118px; border-radius: 50%; background: rgba(255,255,255,.22);
    border: 2px solid rgba(255,255,255,.55); touch-action: none; }
  #joy-knob { position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; border-radius: 50%;
    background: rgba(255,248,238,.95); box-shadow: 0 4px 12px rgba(0,0,0,.35); transform: translate(-50%,-50%); }
  #actions { position: absolute; right: 10px; bottom: calc(14px + env(safe-area-inset-bottom)); z-index: 20;
    display: grid; grid-template-columns: repeat(3, 62px); gap: 8px; }
  .act-btn { width: 62px; height: 62px; border-radius: 50%; color: #fff; font-weight: 900; font-size: 11px;
    border: 0; box-shadow: 0 5px 14px rgba(0,0,0,.4); display: flex; flex-direction: column;
    align-items: center; justify-content: center; touch-action: none;
    background: radial-gradient(circle at 35% 30%, #ffb347, #e8572a); }
  .act-btn .emo { font-size: 20px; line-height: 1.1; }
  .act-btn:active { transform: scale(.93); }
  #btn-talk { background: radial-gradient(circle at 35% 30%, #4cc9b8, #15917f); }
  #btn-emote { background: radial-gradient(circle at 35% 30%, #b197fc, #7048e8); }
  .name-tag { position: absolute; transform: translate(-50%, -100%); color: #fff; font-size: 12px;
    font-weight: 800; text-shadow: 0 1px 3px rgba(0,0,0,.9), 0 0 7px rgba(0,0,0,.6);
    white-space: nowrap; pointer-events: none; z-index: 15; text-align: center; }
  .floater { position: absolute; transform: translate(-50%,-50%); font-weight: 900; font-size: 17px;
    color: #ffe066; text-shadow: 0 2px 4px rgba(0,0,0,.8); pointer-events: none; z-index: 16;
    animation: floatUp 1.4s ease-out forwards; white-space: nowrap; max-width: 88vw; }
  @keyframes floatUp { from { opacity: 1; margin-top: 0; } to { opacity: 0; margin-top: -58px; } }
  #keys-hint { position: absolute; left: 50%; transform: translateX(-50%);
    bottom: calc(8px + env(safe-area-inset-bottom)); z-index: 19; pointer-events: none;
    color: #fff; font-size: 11.5px; font-weight: 700; text-shadow: 0 1px 4px rgba(0,0,0,.85);
    white-space: nowrap; }
  @media (max-width: 560px) { #keys-hint { display: none; } }
`;
document.head.appendChild(style);

// ---------------- Trạng thái ----------------
let engine, camera, cameraEntity, world, colliders = [];
let time = 0, camX = 0;
const camDist = 13.5;
let me = null, myPet = null, myPetPos = null, myPetLabel = null, myPetCode = "";
const remotes = new Map();
const npcs = [];
const crowd = [];
let traffic = null;
const crowdBag = new NpcModelBag(`place-crowd-${P.id}`);
const keys = new Set();
const joy = { active: false, x: 0, y: 0 };
let moveTarget = null;
let unreadChat = 0;
const myOutfit = () => store.s.outfit ? sanitizeOutfit(store.s.outfit)
  : outfitFromLegacyChar(store.s.appearance.gender === "nam" ? 1 : 0);

// ---------------- Điều hướng 🧭 + tân thủ 🎓 ----------------
// nav-guide.js/tutorial.js nạp động + try/catch. Tutorial KHÔNG auto-start
// ở place (chỉ nút xem lại trong panel ☰). Đích = điểm tương tác chính
// thật của địa điểm (khớp buildPlaceProps) + NPC + cổng đi nơi khác:
// tới cổng đông/tây thì chuyển trang đích.
let hrNav = null, hrTutorial = null, hrNavFailed = false, hrTutFailed = false;
let hrDests = [], hrMoveAcc = 0, hrLastPos = null;
function hrEmit(action, extra = {}) {
  try { window.dispatchEvent(new CustomEvent("hr-action",
    { detail: { action, ...extra } })); } catch { /* bỏ qua */ }
}
// ---- A* pathfinding (pathfind-pro.js qua helper nav-guide.js) ----
// Nav từ colliders thật: buildColliders(P.area) + đạo cụ riêng địa điểm
// (giường/tủ thuốc/sạp/đài phun/hồ…). Biên = biên kẹp actorMove.
// Chưa có PathPro -> đi thẳng như cũ + nhãn ghi rõ chim bay.
let pathNav = null, walker = null;
const hrRouteCache = new Map();
function hrRouteDistance(target, pos) {
  if (walker?.active()) {
    const st = walker.state();
    if (!st.planning && st.dest && Math.hypot(st.dest.x - target.x, st.dest.z - target.z) < 2.6)
      return { ok: true, meters: walker.remaining(), fallback: st.fallback };
  }
  if (!pathNav) return null;
  const key = `${target.id ?? ""}|${Math.round(target.x * 2)},${Math.round(target.z * 2)}|` +
    `${Math.round(pos.x / 2)},${Math.round(pos.z / 2)}|${pathNav.version()}`;
  const hit = hrRouteCache.get(key);
  if (hit && Date.now() - hit.at < 1500) return hit.value;
  const value = pathNav.routeDistance(pos, target);
  hrRouteCache.set(key, { at: Date.now(), value });
  if (hrRouteCache.size > 60) hrRouteCache.clear();
  return value;
}
function walkToPoint(x, z, label = "điểm đến", wopts = {}) {
  const dest = nearestFreePoint({ x, z }, ACTOR_RADIUS, colliders);
  if (walker && walker.walkTo(dest, { label, ...wopts })) return dest;
  moveTarget = dest;
  return dest;
}
function hrOnSetTarget(t, meta = {}) {
  if (!walker || !t) return;
  const pid = t.playerId ?? (t.kind === "player" ? String(t.id).replace(/^player:/, "") : null);
  walker.walkTo(t, { label: t.name, announce: !meta.silent,
    arriveRadius: pid != null ? 2.0 : 0.4,
    follow: pid != null ? () => {
      const live = [...online.players.values()].find((pl) => String(pl.id) === String(pid));
      return live && live.area === P.id ? { x: live.x, z: live.z } : null;
    } : null });
}
function hrFeedPlayers() {
  try {
    const players = [...online.players.values()]
      .filter((pl) => pl.id !== online.myId && pl.name !== store.s.name)
      .filter((pl) => pl.area === P.id)
      .filter((pl) => !(pl.blockedMe || pl.hidden ||
        pl.presence === "invisible" || pl.privacy === "private"))
      .map((pl) => ({ id: pl.id, name: pl.name, level: pl.level ?? null,
        area: P.name, areaId: pl.area, sameArea: true, x: pl.x, z: pl.z,
        blocked: Boolean(pl.blockedByMe || pl.blocked),
        hidden: Boolean(pl.hidden) }));
    hrNav?.setPlayers?.(players);
  } catch { /* module chưa có setPlayers */ }
}
const HR_POINTS = {
  "benh-vien": [
    { id: "svc-main", name: "Cổng cấp cứu", emoji: "🏥", kind: "place", x: 8, z: -1.2 },
    { id: "svc-med", name: "Tủ thuốc", emoji: "💊", kind: "shop", x: -17, z: -2.2 },
    { id: "svc-bed", name: "Giường bệnh", emoji: "🛏️", kind: "point", x: -9.5, z: 0.8 },
  ],
  "don-cong-an": [
    { id: "svc-main", name: "Bàn trực đồn", emoji: "🚔", kind: "place", x: -4, z: -2.0 },
    { id: "svc-wanted", name: "Bảng truy nã", emoji: "🎯", kind: "questboard", x: 10, z: -2.6 },
    { id: "svc-flag", name: "Cột cờ", emoji: "🇻🇳", kind: "square", x: -10, z: -1.8 },
  ],
  cho: [
    { id: "svc-main", name: "Sạp chợ đầu mối", emoji: "📦", kind: "market", x: -4, z: -0.2 },
    { id: "svc-stall2", name: "Sạp hàng lẻ", emoji: "🧺", kind: "stall", x: 4, z: 1.6 },
    { id: "svc-gate", name: "Cổng chợ", emoji: "🏮", kind: "gate", x: 0, z: -2.8 },
  ],
  "ngan-hang": [
    { id: "svc-main", name: "Quầy giao dịch", emoji: "🏦", kind: "place", x: -3, z: -1.0 },
    { id: "svc-atm", name: "ATM", emoji: "🏧", kind: "shop", x: -16, z: -1.6 },
    { id: "svc-vault", name: "Két sắt", emoji: "🔐", kind: "point", x: 19.5, z: -2.0 },
  ],
  "cong-vien": [
    { id: "svc-main", name: "Đài phun nước", emoji: "⛲", kind: "square", x: 0, z: -0.2 },
    { id: "svc-stage", name: "Sân khấu", emoji: "🎪", kind: "event", x: 14, z: -0.6 },
    { id: "svc-lake", name: "Hồ câu cá", emoji: "🎣", kind: "point", x: -8, z: 4.6 },
    { id: "svc-pet", name: "Sân thú cưng", emoji: "🐾", kind: "point", x: -16, z: 2.6 },
  ],
};
function hrBuildDestinations() {
  const list = [...(HR_POINTS[P.id] ?? [])];
  npcs.forEach((n, i) => list.push({ id: `npc-${i}`, name: n.name,
    emoji: P.emoji, kind: "npc", x: n.home.x, z: n.home.z + 0.9 }));
  for (const p of PLACES) {
    if (p.id === P.id) continue;
    list.push({ id: `place-${p.id}`, name: p.name, emoji: p.emoji,
      kind: "place", x: -26, z: 1.6 });
  }
  list.push({ id: "home-street", name: "Về phố chính", emoji: "🏠",
    kind: "gate", x: 26, z: 1.6 });
  return list;
}
function hrOnArrive(target) {
  const id = String(target?.id ?? "");
  if (id === "home-street") {
    toast("🏠 Tới cổng — đang về phố chính…", 2600);
    setTimeout(() => { location.href = pageHref("../index.html"); }, 650);
  } else if (id.startsWith("place-")) {
    const p = PLACES.find((x) => `place-${x.id}` === id);
    if (p) {
      toast(`${p.emoji} Tới cổng — đang sang ${p.name}…`, 2600);
      setTimeout(() => { location.href = pageHref(p.file); }, 650);
    }
  }
}
async function initNavTutorial() {
  const send = (a, p) => {
    if (a && typeof a === "object")
      return online.social(a.action ?? a.type, a.payload ?? a);
    return online.social(a, p ?? {});
  };
  try {
    const m = await import("./nav-guide.js");
    if (m.createPathNav && m.createAutoWalker) {
      pathNav = m.createPathNav({ minX: -27.5, maxX: 27.5, minZ: -3.4, maxZ: 5.6,
        cell: 0.5, radius: ACTOR_RADIUS, getColliders: () => colliders,
        costAt: (x, z) => z > 4.2 ? 2.2 : z < -2.6 ? 1.4 : 1 });
      walker = m.createAutoWalker({ pathNav, toast, speed: 3.6,
        getPos: () => me?.pos ?? null,
        setTarget: (pt) => { moveTarget = pt; },
        getTarget: () => moveTarget,
        screenOf: (x, y, z) => screenOf(x, y, z),
        canWalk: () => Boolean(me),
        watchExternal: true });
    }
    hrNav = m.createNavGuide({
      getPlayerPos: () => ({ x: me?.pos.x ?? 0, z: me?.pos.z ?? 0 }),
      getScreenDir: (dx, dz) => {
        const len = Math.hypot(dx, dz) || 1;
        const a = screenOf(me.pos.x, 1.0, me.pos.z);
        const b = screenOf(me.pos.x + dx / len, 1.0, me.pos.z + dz / len);
        return Math.atan2(b.y - a.y, b.x - a.x);
      },
      getPlayerScreenPos: () => screenOf(me.pos.x, 1.0, me.pos.z),
      onArrive: hrOnArrive,
      onSetTarget: hrOnSetTarget, // bấm đích/tutorial "Đi tới" -> auto-walk A*
      onClearTarget: () => walker?.cancel("nav-clear"),
      getRouteDistance: hrRouteDistance,
      getNextWaypoint: () => walker?.nextWaypoint() ?? null,
      routeSpeed: 3.6,
      showButton: false, // nút 🧭 ở topbar + panel
      toast,
    });
    hrDests = hrBuildDestinations();
    hrNav.registerDestinations(hrDests);
    hrFeedPlayers();
    window.setInterval(hrFeedPlayers, 1000);
  } catch (e) { hrNavFailed = true; console.warn("[nav-guide]", e); }
  try {
    const m = await import("./tutorial.js");
    hrTutorial = m.createTutorial({
      send, page: "place", showButton: false, // nút 🎓 trong panel ☰
      getCharacterId: () => store.s.created && store.s.name
        ? `name:${store.s.name}` : (online.myId || "guest"),
      onReward: (r) => {
        const msg = typeof r === "string" ? r : r?.message ?? r?.text ??
          (r?.amount ? `🎓 Thưởng tân thủ +${fmt(r.amount)}!` : "");
        if (msg) toast(msg, 4200);
      },
    });
    // Không maybeAutoStart ở place theo thiết kế.
  } catch (e) { hrTutFailed = true; console.warn("[tutorial]", e); }
  window.__placeNav = { nav: () => hrNav, tutorial: () => hrTutorial,
    destinations: () => hrDests.map((d) => ({ ...d })),
    path: () => ({ ready: pathNav?.ready() ?? false, version: pathNav?.version() ?? 0,
      walker: walker?.state() ?? null }) };
}
function hrOpenPicker() {
  if (!hrNav) { toast(hrNavFailed
    ? "🧭 Module chỉ đường chưa tải được — thử tải lại trang nhé."
    : "🧭 Đang tải chỉ đường…"); return; }
  hrDests = hrBuildDestinations();
  try { hrNav.registerDestinations(hrDests); hrNav.openPicker(); }
  catch { toast("🧭 Chưa mở được bảng đích nhanh."); }
}
window.addEventListener("hr-nav-target", (e) => {
  const d = e.detail ?? {};
  hrDests = hrBuildDestinations();
  let dyn = null;
  if (d.kind === "npc" && me && npcs.length) {
    const near = [...npcs].sort((a, b) =>
      dist2d(me.pos, a.pos) - dist2d(me.pos, b.pos))[0];
    dyn = { id: "npc-nearest", name: d.name ?? near.name, kind: "npc",
      emoji: "🧑", x: near.pos.x, z: near.pos.z + 0.9 };
  } else if (d.kind === "pet" && myPetPos) {
    dyn = { id: "my-pet", name: d.name ?? "Thú cưng của bạn", kind: "point",
      emoji: "🐾", x: myPetPos.x, z: myPetPos.z };
  }
  let dest = dyn ?? hrDests.find((x) => x.id === d.id) ??
    hrDests.find((x) => d.name && x.name.toLowerCase()
      .includes(String(d.name).toLowerCase())) ??
    hrDests.find((x) => d.kind && x.kind === d.kind) ??
    (d.kind === "market" || d.kind === "stall" || d.kind === "square" ||
     d.kind === "questboard"
      ? hrDests.find((x) => x.id === "svc-main") : null);
  if (!dest && Number.isFinite(d.x) && Number.isFinite(d.z))
    dest = { id: d.id ?? "tutorial", name: d.name ?? "Điểm đến",
      kind: d.kind ?? "point", x: d.x, z: d.z };
  if (dest) try { hrNav?.setTarget(dest); } catch { /* bỏ qua */ }
});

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
function aabb(cx, cz, w, d, label) {
  return { kind: "aabb", minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, label };
}
function circle(x, z, r, label) { return { kind: "circle", x, z, r, label }; }

// ---------------- Model 3D riêng từng địa điểm ----------------
function building(root, w, h, color, signColor) {
  box(root, engine, "building", w, h, 2.6, 0, h / 2, -5.0, color);
  box(root, engine, "sign", Math.min(w * 0.7, 12), 1.0, 0.3, 0, h - 0.4, -3.6, signColor);
  for (let i = 0; i < Math.floor(w / 3); i++) {
    for (let f = 0; f < Math.max(1, Math.floor(h / 2.6)); f++) {
      box(root, engine, "win", 1.2, 1.3, 0.12, -w / 2 + 2 + i * 3, 1.8 + f * 2.6, -3.65,
        (i + f) % 3 ? [0.45, 0.65, 0.88] : [0.98, 0.87, 0.5]);
    }
  }
  box(root, engine, "door", 2.2, 2.8, 0.2, 0, 1.4, -3.65, [0.35, 0.45, 0.6]);
}
function tree(root, x, z, s = 1, extra) {
  cyl(root, engine, "trunk", 0.09 * s, 0.14 * s, 1.9 * s, x, 0.95 * s, z, [0.5, 0.38, 0.25], 8);
  ball(root, engine, "canopy", 1.05 * s, x, 2.5 * s, z, [0.3, 0.72, 0.35], 0.85);
  ball(root, engine, "canopy2", 0.7 * s, x + 0.6 * s, 2.0 * s, z + 0.2, [0.38, 0.8, 0.4], 0.85);
  extra?.push(circle(x, z, 0.32 * s, "tree"));
}
function lamp(root, x, z, extra) {
  cyl(root, engine, "lampPost", 0.05, 0.07, 3.1, x, 1.55, z, [0.35, 0.38, 0.45], 8);
  ball(root, engine, "lampBall", 0.23, x, 3.25, z, [0.98, 0.88, 0.55]);
  extra?.push(circle(x, z, 0.2, "lamp"));
}
function bench(root, x, z, extra) {
  box(root, engine, "bench", 1.9, 0.12, 0.55, x, 0.48, z, [0.65, 0.45, 0.3]);
  box(root, engine, "benchBack", 1.9, 0.55, 0.1, x, 0.85, z - 0.28, [0.65, 0.45, 0.3]);
  extra?.push(aabb(x, z, 1.9, 0.6, "bench"));
}
function stall(root, x, z, roofColor, goodsColors, extra) {
  const g = root.createChild("Stall");
  g.transform.setPosition(x, 0, z);
  box(g, engine, "counter", 2.8, 0.85, 1.1, 0, 0.45, 0, [0.72, 0.52, 0.35]);
  box(g, engine, "counterTop", 3.0, 0.09, 1.25, 0, 0.92, 0, [0.92, 0.78, 0.55]);
  for (const dx of [-1.45, 1.45]) cyl(g, engine, "post", 0.05, 0.05, 2.5, dx, 1.25, -0.35, [0.55, 0.45, 0.35], 8);
  const roof = box(g, engine, "roof", 3.7, 0.09, 2.2, 0, 2.6, 0, roofColor);
  roof.transform.setRotation(-7, 0, 0);
  goodsColors.forEach((c, i) => ball(g, engine, "goods", 0.24, -1.05 + i * 0.52, 1.16, 0.12, c, 0.85));
  for (let i = 0; i < 3; i++) box(g, engine, "crate", 0.55, 0.4, 0.55, -1.1 + i * 1.1, 0.2, 0.95, [0.8, 0.62, 0.4]);
  extra?.push(aabb(x, z, 3.0, 1.3, "stall"));
}

function buildPlaceProps(scene) {
  const root = scene.createRootEntity(`Place-${P.id}`);
  const extra = [];
  const plane = (w, d, x, y, z, c) => box(root, engine, "ground", w, 0.04, d, x, y, z, c, 0.95);
  plane(76, 11, 0, 0.012, 0.4, P.ground);
  if (P.id === "benh-vien") {
    building(root, 30, 9, [0.78, 0.86, 0.92], [0.9, 0.3, 0.3]);
    // Chữ thập đỏ lớn trên mặt tiền + cổng cấp cứu.
    box(root, engine, "crossV", 0.7, 2.4, 0.25, -11, 6.8, -3.55, [0.92, 0.22, 0.22]);
    box(root, engine, "crossH", 2.4, 0.7, 0.25, -11, 6.8, -3.55, [0.92, 0.22, 0.22]);
    box(root, engine, "erCanopy", 8, 0.18, 3.2, 8, 3.1, -3.9, [0.92, 0.35, 0.3]);
    for (const dx of [4.4, 11.6]) {
      cyl(root, engine, "erPost", 0.08, 0.08, 3.1, dx, 1.55, -2.6, [0.8, 0.82, 0.85], 8);
      extra.push(circle(dx, -2.6, 0.2, "er-post"));
    }
    // Giường bệnh + xe lăn + máy móc + tủ thuốc ngoài sân khám.
    for (const x of [-13, -9.5, 13]) {
      box(root, engine, "bed", 2.1, 0.35, 0.95, x, 0.55, 1.8, [0.95, 0.96, 0.97]);
      box(root, engine, "blanket", 1.3, 0.16, 0.9, x + 0.3, 0.78, 1.8, [0.45, 0.75, 0.9]);
      box(root, engine, "pillow", 0.5, 0.16, 0.7, x - 0.7, 0.8, 1.8, [1, 1, 1]);
      extra.push(aabb(x, 1.8, 2.1, 0.95, "bed"));
    }
    for (const x of [-5.5, 5.5]) {
      box(root, engine, "wheelSeat", 0.62, 0.12, 0.58, x, 0.52, 2.6, [0.3, 0.45, 0.7]);
      box(root, engine, "wheelBack", 0.62, 0.7, 0.1, x, 0.92, 2.32, [0.3, 0.45, 0.7]);
      for (const dx of [-0.36, 0.36]) {
        const w = cyl(root, engine, "wheel", 0.34, 0.34, 0.07, x + dx, 0.34, 2.45, [0.25, 0.27, 0.32], 18);
        w.transform.setRotation(0, 0, 90);
      }
      extra.push(circle(x, 2.55, 0.45, "wheelchair"));
    }
    box(root, engine, "medCabinet", 2.4, 2.0, 0.6, -17, 1.0, -3.4, [0.92, 0.95, 0.96]);
    for (let i = 0; i < 6; i++) {
      ball(root, engine, "medicine", 0.16, -17.8 + (i % 3) * 0.8, 0.8 + Math.floor(i / 3) * 0.8, -3.0,
        [[0.95, 0.5, 0.4], [0.4, 0.8, 0.9], [0.95, 0.85, 0.35]][i % 3]);
    }
    box(root, engine, "monitor", 1.1, 0.8, 0.18, 17, 1.5, -3.2, [0.2, 0.25, 0.32]);
    box(root, engine, "monitorScreen", 0.95, 0.62, 0.06, 17, 1.5, -3.08, [0.35, 0.9, 0.55]);
    cyl(root, engine, "ivStand", 0.04, 0.04, 1.9, 15.8, 0.95, -2.6, [0.75, 0.78, 0.82], 8);
    box(root, engine, "ivBag", 0.3, 0.45, 0.1, 15.8, 1.85, -2.6, [0.75, 0.9, 0.98]);
    extra.push(aabb(-17, -3.4, 2.4, 0.7, "med-cabinet"), circle(17, -3.2, 0.6, "monitor"));
    tree(root, -21, 3.4, 1.1, extra); tree(root, 21, 3.4, 1.1, extra);
    bench(root, -3, 4.2, extra); bench(root, 3, 4.2, extra);
  } else if (P.id === "don-cong-an") {
    building(root, 28, 7.5, [0.58, 0.68, 0.86], [0.2, 0.45, 0.85]);
    // Cờ + cột cờ + bảng truy nã + rào chắn + tháp canh.
    cyl(root, engine, "flagPole", 0.05, 0.07, 6.4, -10, 3.2, -2.8, [0.8, 0.82, 0.85], 8);
    box(root, engine, "flag", 1.9, 1.15, 0.06, -9.0, 5.7, -2.8, [0.88, 0.2, 0.18]);
    ball(root, engine, "flagStar", 0.3, -9.0, 5.7, -2.72, [0.98, 0.85, 0.25], 0.35);
    extra.push(circle(-10, -2.8, 0.22, "flag-pole"));
    box(root, engine, "wantedBoard", 3.6, 2.2, 0.18, 10, 1.5, -3.6, [0.55, 0.42, 0.3]);
    for (let i = 0; i < 6; i++) {
      box(root, engine, "wantedPoster", 0.85, 1.1, 0.06, 8.8 + (i % 3) * 1.2, 1.85 - Math.floor(i / 3) * 0.0 - (i > 2 ? 0 : 0), -3.48, [0.97, 0.94, 0.85]);
      ball(root, engine, "wantedFace", 0.24, 8.8 + (i % 3) * 1.2, 2.05, -3.42, [0.98, 0.8, 0.65], 0.5);
    }
    extra.push(aabb(10, -3.6, 3.6, 0.4, "wanted-board"));
    for (const x of [-16, -5.5, 5.5, 16]) {
      box(root, engine, "barrier", 3.2, 0.75, 0.18, x, 0.55, 4.6, [0.95, 0.55, 0.2]);
      box(root, engine, "barrierStripe", 3.2, 0.22, 0.2, x, 0.72, 4.6, [0.97, 0.97, 0.97]);
      extra.push(aabb(x, 4.6, 3.2, 0.35, "barrier"));
    }
    box(root, engine, "watchTower", 2.2, 5.2, 2.2, 19, 2.6, -3.8, [0.7, 0.75, 0.82]);
    cone(root, engine, "towerRoof", 1.9, 1.1, 19, 5.8, -3.8, [0.25, 0.45, 0.8], 4);
    box(root, engine, "desk", 2.6, 0.85, 1.0, -4, 0.45, -3.2, [0.6, 0.48, 0.35]);
    box(root, engine, "papers", 0.7, 0.08, 0.5, -4.4, 0.93, -3.2, [0.98, 0.97, 0.92]);
    extra.push(aabb(-4, -3.2, 2.6, 1.0, "desk"), aabb(19, -3.8, 2.2, 2.2, "tower"));
    lamp(root, -14, 2.8, extra); lamp(root, 14, 2.8, extra);
    tree(root, -22, 2.6, 1, extra); tree(root, 23, 2.2, 1, extra);
  } else if (P.id === "cho") {
    building(root, 34, 6.5, [0.95, 0.85, 0.62], [0.92, 0.42, 0.2]);
    cone(root, engine, "marketRoof", 4.2, 2.0, 0, 8.2, -5.0, [0.8, 0.35, 0.28], 4);
    cyl(root, engine, "clock", 0.9, 0.9, 0.16, 0, 6.2, -3.55, [0.98, 0.97, 0.92], 24)
      .transform.setRotation(90, 0, 0);
    const roofs = [[0.95, 0.45, 0.3], [0.3, 0.7, 0.9], [0.45, 0.85, 0.45], [0.98, 0.8, 0.3],
      [0.9, 0.45, 0.7], [0.35, 0.8, 0.75]];
    const goods = [[0.95, 0.5, 0.3], [0.98, 0.8, 0.3], [0.45, 0.85, 0.4], [0.9, 0.35, 0.45], [0.6, 0.45, 0.9]];
    [-18, -11, -4, 4, 11, 18].forEach((x, i) => {
      stall(root, x, i % 2 ? 2.9 : -1.6, roofs[i % roofs.length],
        goods.map((c, j) => goods[(j + i) % goods.length]), extra);
    });
    for (const x of [-14.5, 0, 14.5]) {
      for (let i = 0; i < 4; i++) {
        box(root, engine, "crateStack", 0.8, 0.55, 0.8, x + (i % 2) * 0.9, 0.3 + Math.floor(i / 2) * 0.58, 0.7,
          [0.8, 0.62, 0.4]);
      }
      extra.push(aabb(x + 0.45, 0.7, 1.8, 0.9, "crates"));
    }
    for (let x = -24; x <= 24; x += 6) {
      ball(root, engine, "marketLamp", 0.18, x, 3.6, 0.6, [0.98, 0.8, 0.35]);
    }
  } else if (P.id === "ngan-hang") {
    building(root, 30, 10, [0.62, 0.78, 0.8], [0.15, 0.55, 0.45]);
    for (const x of [-12, -8, 8, 12]) {
      cyl(root, engine, "column", 0.42, 0.48, 5.6, x, 2.8, -4.4, [0.96, 0.97, 0.98], 14);
      extra.push(circle(x, -4.4, 0.55, "column"));
    }
    box(root, engine, "pediment", 16, 0.7, 1.2, 0, 5.9, -4.4, [0.15, 0.55, 0.45]);
    ball(root, engine, "coinSign", 0.85, 0, 7.6, -3.55, [0.98, 0.82, 0.25], 0.3);
    // Quầy giao dịch + ATM + két sắt + ghế chờ.
    for (const x of [-9, -3, 3, 9]) {
      box(root, engine, "counter", 3.4, 1.05, 1.0, x, 0.55, -2.2, [0.45, 0.62, 0.58]);
      box(root, engine, "glass", 3.4, 1.1, 0.08, x, 1.7, -2.45, [0.7, 0.88, 0.95]);
      box(root, engine, "counterSign", 1.6, 0.4, 0.1, x, 2.45, -2.45, [0.15, 0.55, 0.45]);
      extra.push(aabb(x, -2.2, 3.4, 1.05, "bank-counter"));
    }
    for (const x of [-16, 16]) {
      box(root, engine, "atm", 1.0, 1.9, 0.7, x, 0.95, -2.6, [0.3, 0.55, 0.6]);
      box(root, engine, "atmScreen", 0.7, 0.55, 0.08, x, 1.35, -2.22, [0.4, 0.9, 0.7]);
      box(root, engine, "atmSlot", 0.55, 0.1, 0.06, x, 0.85, -2.22, [0.2, 0.25, 0.3]);
      extra.push(aabb(x, -2.6, 1.0, 0.75, "atm"));
    }
    box(root, engine, "vault", 3.2, 3.0, 1.2, 19.5, 1.5, -3.4, [0.42, 0.47, 0.55]);
    const vaultDoor = cyl(root, engine, "vaultDoor", 1.05, 1.05, 0.22, 19.5, 1.55, -2.75, [0.62, 0.68, 0.75], 24);
    vaultDoor.transform.setRotation(90, 0, 0);
    ball(root, engine, "vaultWheel", 0.34, 19.5, 1.55, -2.58, [0.98, 0.82, 0.25], 0.4);
    extra.push(aabb(19.5, -3.4, 3.2, 1.3, "vault"));
    for (const x of [-6, 0, 6]) bench(root, x, 2.8, extra);
    tree(root, -21, 3.2, 1.05, extra); tree(root, 23, 3.2, 1.05, extra);
    lamp(root, -13, 3.6, extra); lamp(root, 13, 3.6, extra);
  } else if (P.id === "cong-vien") {
    plane(76, 8, 0, 0.02, 8.6, [0.35, 0.72, 0.9]); // hồ nước
    plane(30, 2.6, 0, 0.03, 0.6, [0.9, 0.84, 0.7]); // lối đi
    cyl(root, engine, "fountain", 2.4, 2.6, 0.55, 0, 0.28, -2.6, [0.78, 0.84, 0.9], 24);
    cyl(root, engine, "fountainWater", 2.15, 2.15, 0.12, 0, 0.58, -2.6, [0.4, 0.78, 0.98], 24);
    ball(root, engine, "fountainTop", 0.45, 0, 1.8, -2.6, [0.65, 0.9, 0.98]);
    cyl(root, engine, "fountainJet", 0.09, 0.16, 1.1, 0, 1.15, -2.6, [0.75, 0.92, 0.99], 10);
    extra.push(circle(0, -2.6, 2.65, "fountain"));
    // Tượng + sân khấu + cầu qua hồ + thuyền.
    box(root, engine, "statueBase", 1.8, 1.1, 1.8, -13, 0.55, -2.8, [0.82, 0.84, 0.88]);
    cyl(root, engine, "statueBody", 0.42, 0.6, 2.2, -13, 2.2, -2.8, [0.62, 0.68, 0.75], 12);
    ball(root, engine, "statueHead", 0.48, -13, 3.65, -2.8, [0.68, 0.73, 0.8]);
    extra.push(aabb(-13, -2.8, 1.9, 1.9, "statue"));
    box(root, engine, "stage", 7, 0.7, 3.4, 14, 0.35, -3.2, [0.65, 0.48, 0.35]);
    box(root, engine, "stageRoof", 7.6, 0.16, 3.9, 14, 3.5, -3.2, [0.9, 0.45, 0.35]);
    for (const dx of [10.8, 17.2]) cyl(root, engine, "stagePost", 0.07, 0.07, 3.5, dx, 1.75, -1.8, [0.5, 0.42, 0.35], 8);
    extra.push(aabb(14, -3.2, 7, 3.4, "stage"));
    const bridge = box(root, engine, "bridge", 2.2, 0.18, 7.5, -8, 0.55, 7.8, [0.72, 0.52, 0.35]);
    bridge.transform.setRotation(4, 0, 0);
    for (const x of [-14, 6, 16]) {
      const boat = root.createChild("Boat");
      boat.transform.setPosition(x, 0.1, 8.6 + (Math.abs(x) % 3) * 0.5);
      box(boat, engine, "hull", 3.2, 0.5, 1.1, 0, 0.28, 0, [0.55, 0.38, 0.22]);
      cone(boat, engine, "canopy", 1.0, 0.65, -0.3, 0.95, 0, [0.9, 0.55, 0.3], 10);
    }
    for (const [x, z, s] of [[-22, -2, 1.3], [-18, 2.6, 1.1], [-6, -3.4, 1.2], [7, -3.6, 1.25],
      [21, 1.8, 1.3], [24, -2.6, 1.1], [-24, 3.4, 1], [4, 3.6, 0.95]]) tree(root, x, z, s, extra);
    for (const x of [-16, -4, 5, 17]) { bench(root, x, 2.2, extra); lamp(root, x + 2.2, 1.4, extra); }
    for (let i = 0; i < 14; i++) {
      ball(root, engine, "flower", 0.17, -23 + i * 3.5, 0.22, 4.3,
        [[0.95, 0.45, 0.55], [0.98, 0.82, 0.3], [0.85, 0.5, 0.9]][i % 3], 0.8);
    }
    // Khu thú cưng chơi: rào thấp + đường hầm + bóng.
    for (let x = -20; x <= -12; x += 2) box(root, engine, "petFence", 1.8, 0.5, 0.1, x, 0.3, 4.9, [0.95, 0.75, 0.45]);
    cyl(root, engine, "petTunnel", 0.55, 0.55, 1.8, -16, 0.55, 3.6, [0.95, 0.55, 0.3], 14)
      .transform.setRotation(0, 0, 90);
    ball(root, engine, "petBall", 0.32, -14, 0.32, 3.4, [0.95, 0.4, 0.4]);
  }
  // Xe đậu riêng từng nơi + đèn đường chung.
  P.vehicles.forEach((id, i) => {
    const v = buildVehicleModel(engine, root, id, { plate: `59-P1 ${100 + i}.0${i}` });
    v.root.transform.setPosition(-20 + i * 6.4, 0, 5.1);
    v.root.transform.setRotation(0, 14, 0);
    extra.push(aabb(-20 + i * 6.4, 5.1, 2.6, 1.4, `parked-${id}`));
  });
  return extra;
}

// ---------------- Boot ----------------
async function boot() {
  engine = await WebGLEngine.create({ canvas: "place-canvas" });
  engine.canvas.resizeByClientSize();
  window.addEventListener("resize", () => engine.canvas.resizeByClientSize());
  const scene = engine.sceneManager.activeScene;
  const lights = setupSkyAndLight(engine, scene);
  lights.skyMat.skyTint = new Color(P.sky[0], P.sky[1], P.sky[2], 1);
  lights.sun.color = new Color(P.sun[0], P.sun[1], P.sun[2], 1);
  lights.sun.intensity = P.sunIntensity;
  scene.fogColor = new Color(P.sky[0], P.sky[1], P.sky[2], 1);
  cameraEntity = scene.createRootEntity("MainCamera");
  camera = cameraEntity.addComponent(Camera);
  camera.fieldOfView = 40;
  camera.nearClipPlane = 0.1;
  camera.farClipPlane = 180;
  world = buildArea(engine, scene, P.area, store.district(), SLOT_XS, store.s.stallTier, -1);
  world.sun = lights.sun; world.sunEntity = lights.sunEntity; world.skyMat = lights.skyMat;
  for (const bike of world.motorbikes) bike.e.isActive = false;
  traffic = new TrafficSystem(engine, world.root,
    [{ z: 6.4, dir: 1, speed: 6 }, { z: 9.4, dir: -1, speed: 7 }],
    P.id === "cong-vien" ? 4 : 8, 38, `place-${P.id}`);
  colliders = buildColliders(P.area, SLOT_XS, store.s.stallTier, -1)
    .concat(buildPlaceProps(scene));

  let h = 0;
  for (const c of online.sessionId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const parts = buildCharacterModel(engine, scene.createRootEntity("PlayerRoot"), myOutfit()).parts;
  applyFashion(engine, parts, store.s.fashionEquipped, store.s.appearance.shirt);
  me = mkActor(parts, { x: -1.6 + (h % 3) * 1.7, z: 1.6 }, store.s.name);
  me.label = makeLabel(titleLabelHtml(store.s.name, store.s.level, myTitle().id));
  if (store.s.auraOn !== false) me.aura = buildAura(engine, me.parts.root, titleTier(myTitle().level), 2);
  me.parts.root.transform.setPosition(me.pos.x, 0, me.pos.z);

  // NPC nghề riêng từng nơi, điểm đứng riêng không chồng nhau.
  P.npcs.forEach((n, i) => {
    const p = buildCharacterModel(engine, scene.createRootEntity("NpcRoot"),
      { modelId: n.model, shirt: -1, hair: -1, hat: "" }).parts;
    const actor = mkActor(p, { x: -15 + i * (30 / Math.max(1, P.npcs.length - 1)), z: -0.4 + (i % 2) * 1.7 }, n.name);
    actor.def = n;
    actor.home = { ...actor.pos };
    actor.wanderAt = 0;
    actor.label = makeLabel(`${P.emoji} ${esc(n.name)}`);
    actor.parts.root.transform.setPosition(actor.pos.x, 0, actor.pos.z);
    npcs.push(actor);
  });
  // Khách/dân dạo đông vừa phải (chợ đông nhất), tản điểm riêng.
  const crowdCount = P.id === "cho" ? 14 : P.id === "cong-vien" ? 10 : 7;
  for (let i = 0; i < crowdCount; i++) {
    const p = buildCharacterModel(engine, scene.createRootEntity("CrowdRoot"), crowdBag.next()).parts;
    const actor = mkActor(p, { x: -24 + i * (48 / crowdCount), z: 0.8 + (i % 3) * 1.1 }, "Khách");
    actor.wanderAt = Math.random() * 3;
    actor.parts.root.transform.setPosition(actor.pos.x, 0, actor.pos.z);
    crowd.push(actor);
  }

  wireInput();
  void initNavTutorial();
  renderPanel();
  connectOnline(P.id, {
    onStatus: (on, note) => {
      $("tb-status").textContent = on ? `🟢 Online · ${online.players.size + 1} cùng nơi` : `⚪ ${note ?? "Offline"}`;
      if (on) void refreshMyPet();
    },
    onChat: (name, text) => addChat(name, text),
    onWelcome: () => { renderPanel(); void refreshMyPet(); },
  });
  if (!store.s.created) toast("Chưa có nhân vật — về Trang chủ tạo nhân vật, tiền/kho dùng chung save.", 7000);
  else toast(`${P.emoji} ${P.name}: bấm nút Dịch vụ để dùng dịch vụ tại đây!`, 5000);
  const loop = scene.createRootEntity("PlaceLoop");
  class Loop extends Script { onUpdate(dt) { update(dt); } }
  loop.addComponent(Loop);
  engine.run();
  // Móc kiểm thử tự động (probe-place).
  window.__place = {
    id: P.id,
    state: () => ({ id: P.id, online: online.connected, remotes: remotes.size,
      npcs: npcs.length, crowd: crowd.length, pet: myPetCode,
      cash: store.s.cash, bank: { ...placeState.bank }, pos: { ...me.pos } }),
    act: (id) => doAction(id),
    moveTo: (x, z) => moveTo(x, z),
    path: () => ({ ready: pathNav?.ready() ?? false, walker: walker?.state() ?? null }),
  };
}

// ---------------- Thú cưng đi theo ----------------
async function refreshMyPet() {
  if (!online.connected) return;
  const res = await online.social("petState", {});
  if (res?.ok && typeof res.presence === "string") setMyPet(res.presence);
}
function setMyPet(code) {
  if (code === myPetCode && (code === "" || myPet)) return;
  myPetCode = code;
  myPet?.dispose?.();
  myPet = null;
  myPetLabel?.remove();
  myPetLabel = null;
  if (!code) return;
  const scene = engine.sceneManager.activeScene;
  const { pet, instance } = buildPetFromCode(engine, scene.createRootEntity("MyPet"), code, true);
  myPet = pet;
  myPetPos = { x: me.pos.x - 0.9, z: me.pos.z + 0.5 };
  pet.root.transform.setPosition(myPetPos.x, 0, myPetPos.z);
  const def = PET_BY_ID[instance.speciesId];
  myPetLabel = makeLabel(`${def?.emoji ?? "🐾"} ${esc(instance.name || def?.name || "Thú cưng")} Lv${instance.level}`);
}
function updatePetFollow(pet, pos, ownerPos, ownerYaw, dt, label) {
  const tx = ownerPos.x - Math.sin(ownerYaw) * 0.95 - Math.cos(ownerYaw) * 0.55;
  const tz = ownerPos.z - Math.cos(ownerYaw) * 0.95 + Math.sin(ownerYaw) * 0.55;
  const dx = tx - pos.x, dz = tz - pos.z;
  const d = Math.hypot(dx, dz);
  let speed = 0;
  if (d > 7) { pos.x = tx; pos.z = tz; }
  else if (d > 0.14) {
    speed = Math.min(6.5, d * 3.2);
    pos.x += (dx / d) * Math.min(d, speed * dt);
    pos.z += (dz / d) * Math.min(d, speed * dt);
    pet.root.transform.setRotation(0, (Math.atan2(dx, dz) * 180) / Math.PI, 0);
  }
  pet.root.transform.setPosition(pos.x, 0, pos.z);
  pet.update?.(dt, time, speed);
  if (label) {
    const p = screenOf(pos.x, 1.05, pos.z);
    label.style.left = `${p.x}px`;
    label.style.top = `${p.y}px`;
  }
  return speed;
}

// ---------------- Hành động thật ----------------
function bankInfo() {
  const b = placeState.bank;
  const days = b.since ? Math.max(0, (Date.now() - b.since) / 86400000) : 0;
  const interest = Math.floor(b.savings * 0.02 * Math.min(days, 30));
  return { ...b, interest };
}
function actionCost(a) {
  if (a.id === "repay") return Math.ceil(placeState.bank.loan * 1.1);
  return a.cost ?? 0;
}
function actionReward(a) {
  if (a.id === "withdraw") { const b = bankInfo(); return b.savings + b.interest; }
  return a.reward ?? 0;
}
let acting = false;
async function doAction(id) {
  const a = P.actions.find((x) => x.id === id);
  if (!a || acting) return false;
  const cdKey = `${P.id}:${id}`;
  const cdLeft = (placeState.cooldown[cdKey] ?? 0) - Date.now();
  const repeatable = ["deposit", "withdraw", "loan", "repay", "heal", "medicine", "wholesale"].includes(id);
  if (!repeatable && cdLeft > 0) {
    toast(`⏳ ${a.label} — chờ ${Math.ceil(cdLeft / 1000)}s nữa mới làm tiếp được.`);
    return false;
  }
  acting = true;
  try {
    const cost = actionCost(a);
    const reward = actionReward(a);
    if (id === "withdraw" && placeState.bank.savings <= 0) { toast("🏦 Chưa có tiền tiết kiệm để rút."); return false; }
    if (id === "loan" && placeState.bank.loan > 0) { toast("📈 Đang có khoản vay chưa trả, trả nợ trước đã."); return false; }
    if (id === "repay" && placeState.bank.loan <= 0) { toast("🧾 Không có nợ vay nào."); return false; }
    if (cost > 0) {
      const kind = id === "medicine" ? "buy" : "spend";
      const itemId = id === "medicine" ? "tra-da" : id === "wholesale" ? "banh-mi" : "";
      const qty = id === "medicine" ? 5 : id === "wholesale" ? 10 : 0;
      const ok = await transact(kind, `${a.label} ở ${P.name}`, -cost, itemId, qty);
      if (!ok) { toast(`Không đủ ${fmt(cost)} hoặc server từ chối.`); return false; }
    }
    if (reward > 0) {
      const ok = await transact("earn", `${a.label} ở ${P.name}`, reward);
      if (!ok) return false;
    }
    // Hiệu ứng riêng từng hành động.
    if (id === "heal") { store.s.health = store.healthMax; store.save(); }
    if (id === "deposit") {
      placeState.bank.savings += 500000;
      if (!placeState.bank.since) placeState.bank.since = Date.now();
    }
    if (id === "withdraw") { placeState.bank.savings = 0; placeState.bank.since = 0; }
    if (id === "loan") placeState.bank.loan = 1000000;
    if (id === "repay") placeState.bank.loan = 0;
    if (id === "auction") {
      // Đấu giá: 50% trúng lô hàng bán lại lời, còn lại mất phí đấu.
      if (Math.random() < 0.5) {
        await transact("earn", "Trúng đấu giá lô hàng chợ đầu mối", 320000);
        toast("🔨 Trúng đấu giá! Bán lại lô hàng +320.000đ.");
      } else toast("🔨 Hụt đấu giá, mất phí tham gia.");
    }
    if (id === "petplay" && online.connected) {
      await online.social("petPlay", {}).catch(() => null);
      void refreshMyPet();
    }
    if (!repeatable) placeState.cooldown[cdKey] = Date.now() + 120000;
    saveState(placeState);
    hrEmit("interact");
    if (id === "wholesale") hrEmit("wholesale");
    else if (id === "retail") hrEmit("sell");
    else if (id === "quest") hrEmit("quest");
    else if (id === "petplay") hrEmit("pet");
    if (a.xp) await gainXp(a.xp, `place:${P.id}:${id}`);
    setAnim(me.parts, "Happy", time, 0.9);
    floater(me, `${a.emoji} ${reward > 0 ? "+" + fmt(reward) : cost > 0 ? "−" + fmt(cost) : "Xong!"}`);
    toast(`${a.emoji} ${a.label} — xong! Tiền hiện có ${fmt(store.s.cash)}.`);
    renderPanel();
    return true;
  } finally { acting = false; }
}

function renderPanel() {
  $("tb-cash").textContent = `💰 ${fmt(store.s.cash)}`;
  refreshCash();
  let info = `Cấp ${store.s.level} · máu ${Math.round(store.s.health)}/${store.healthMax} · tiền ${fmt(store.s.cash)}`;
  if (P.id === "ngan-hang") {
    const b = bankInfo();
    info += `<br>🏦 Tiết kiệm ${fmt(b.savings)} (lãi +${fmt(b.interest)}) · nợ vay ${fmt(b.loan)}` +
      `<br><span class="mg-muted">Chuyển tiền: click người chơi khác → Tặng quà/giao dịch.</span>`;
  }
  $("panel-info").innerHTML = info;
  $("action-list").innerHTML = P.actions.map((a) => {
    const cost = actionCost(a), reward = actionReward(a);
    const cdLeft = (placeState.cooldown[`${P.id}:${a.id}`] ?? 0) - Date.now();
    const repeatable = ["deposit", "withdraw", "loan", "repay", "heal", "medicine", "wholesale"].includes(a.id);
    return `<button class="act-row" data-act="${a.id}" ${!repeatable && cdLeft > 0 ? "disabled" : ""}>
      <span>${a.emoji}</span><span class="grow">${esc(a.label)}<br>
      <span class="mg-muted">${cost > 0 ? "phí " + fmt(cost) : reward > 0 ? "nhận " + fmt(reward) : ""}` +
      `${a.xp ? ` · +${a.xp} XP` : ""}${!repeatable && cdLeft > 0 ? ` · chờ ${Math.ceil(cdLeft / 1000)}s` : ""}</span></span>
      <span>➡️</span></button>`;
  }).join("");
  for (const b of document.querySelectorAll("[data-act]")) {
    b.onclick = () => void doAction(b.dataset.act);
  }
  $("travel-list").innerHTML = PLACES.map((p) => {
    const here = p.id === P.id;
    const count = [...online.players.values()].filter((x) => x.area === p.id).length;
    return `<button class="travel-btn" data-travel="${p.file}" ${here ? "disabled" : ""}>
      <span>${p.emoji}</span><span class="grow">${esc(p.name)}${here ? " (đang ở đây)" : ""}<br>
      <span class="mg-muted">${esc(p.desc)}${online.connected ? ` · ${count} người online` : ""}</span></span>
      <span>➡️</span></button>`;
  }).join("");
  for (const b of document.querySelectorAll("[data-travel]")) {
    b.onclick = () => { location.href = pageHref(b.dataset.travel); };
  }
}

// ---------------- Chat ẩn mặc định ----------------
function addChat(name, text) {
  const log = $("chat-log");
  const div = document.createElement("div");
  div.innerHTML = `<b>${esc(name)}:</b> ${esc(text)}`;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
  if ($("chat-box").classList.contains("hidden")) {
    unreadChat++;
    const badge = $("chat-badge");
    badge.textContent = String(unreadChat);
    badge.classList.remove("hidden");
  }
}
function toggleChat(force) {
  const boxEl = $("chat-box");
  const show = force ?? boxEl.classList.contains("hidden");
  boxEl.classList.toggle("hidden", !show);
  if (show) {
    unreadChat = 0;
    $("chat-badge").classList.add("hidden");
    $("chat-input").focus();
  }
}
function sendChat() {
  const input = $("chat-input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  addChat(store.s.name, text);
  if (online.connected) online.sendChat(text);
  floater(me, `💬 ${text.slice(0, 40)}`);
}

// ---------------- Vòng lặp ----------------
function screenOf(x, y, z) {
  const canvas = $("place-canvas");
  const out = new Vector3();
  camera.worldToScreenPoint(new Vector3(x, y, z), out);
  const scale = canvas.width > 0 && canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
  return { x: out.x / scale, y: out.y / scale };
}
function placeLabel(a, height = 1.78) {
  if (!a?.label) return;
  const far = me && dist2d(a.pos, me.pos) > 26;
  a.label.style.display = far ? "none" : "";
  if (far) return;
  const p = screenOf(a.pos.x, height, a.pos.z);
  a.label.style.left = `${p.x}px`;
  a.label.style.top = `${p.y}px`;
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
function actorMove(a, dx, dz) {
  // Tách nhau: không chồng NPC/người chơi (separation tối thiểu).
  const others = [...npcs, ...crowd, ...remotes.values()];
  if (me && a !== me) others.push(me);
  const dynamic = others.filter((o) => o !== a)
    .map((o) => ({ kind: "circle", x: o.pos.x, z: o.pos.z, r: 0.42 }));
  a.pos = moveWithCollision(a.pos, dx, dz, ACTOR_RADIUS, colliders, dynamic);
  a.pos.x = clamp(a.pos.x, -27.5, 27.5);
  a.pos.z = clamp(a.pos.z, -3.4, 5.6);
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
function wander(a, dt, speed, home, radius) {
  if (time >= a.wanderAt) {
    a.wanderAt = time + 3.5 + Math.random() * 4;
    a.target = { x: clamp(home.x + (Math.random() - 0.5) * radius * 2, -25, 25),
      z: clamp(home.z + (Math.random() - 0.5) * 3.4, -2.6, 4.8) };
  }
  const d = a.target ? dist2d(a.pos, a.target) : 0;
  a.speed = d > 0.3 ? speed : 0;
  if (a.speed) {
    actorMove(a, ((a.target.x - a.pos.x) / d) * speed * dt,
      ((a.target.z - a.pos.z) / d) * speed * dt);
    faceToward(a, a.target.x, a.target.z, dt);
  }
  updateAnim(a.parts, dt, time, a.speed);
  placeLabel(a);
}
function syncRemotes(dt) {
  const seen = new Set();
  for (const p of online.players.values()) {
    if (p.area !== P.id) continue;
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
    // Thú cưng của người chơi khác.
    const petCode = p.pet ?? "";
    if (petCode !== (r.petCode ?? "")) {
      r.petCode = petCode;
      r.pet?.dispose?.(); r.pet = null;
      r.petLabel?.remove(); r.petLabel = null;
      if (petCode) {
        const scene = engine.sceneManager.activeScene;
        const built = buildPetFromCode(engine, scene.createRootEntity("RemotePet"), petCode, true);
        r.pet = built.pet;
        r.petPos = { x: r.pos.x - 0.9, z: r.pos.z + 0.5 };
        const def = PET_BY_ID[built.instance.speciesId];
        r.petLabel = makeLabel(`${def?.emoji ?? "🐾"} ${esc(built.instance.name || def?.name || "Thú cưng")} Lv${built.instance.level}`);
      }
    }
    if (r.pet && r.petPos) updatePetFollow(r.pet, r.petPos, r.pos, r.yaw, dt, r.petLabel);
  }
  for (const [id, r] of [...remotes.entries()]) {
    if (!seen.has(id)) {
      r.pet?.dispose?.();
      r.petLabel?.remove();
      r.parts.root.destroy();
      r.label?.remove();
      remotes.delete(id);
    }
  }
  if (online.connected) {
    $("tb-status").textContent = `🟢 Online · ${remotes.size + 1} cùng nơi`;
  }
}
function update(rawDt) {
  const dt = Math.min(rawDt, 0.1);
  time += dt;
  if (world) updateEnvironment(world, dt, time, false);
  traffic?.update(dt, camX, remotes.size + crowd.length);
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
      const dx = steer.x - me.pos.x, dz = steer.z - me.pos.z;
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
  if (myPet && myPetPos) updatePetFollow(myPet, myPetPos, me.pos, me.yaw, dt, myPetLabel);
  for (const n of npcs) wander(n, dt, 1.35, n.home, 3.2);
  for (const c of crowd) {
    if (!c.home) c.home = { ...c.pos };
    wander(c, dt, 1.7, c.home, 7);
  }
  syncRemotes(dt);
  const targetCamX = clamp(me.pos.x * 0.88, -21, 21);
  camX += (targetCamX - camX) * Math.min(1, dt * 4);
  cameraEntity.transform.setPosition(camX, camDist * 0.52, camDist);
  cameraEntity.transform.lookAt(new Vector3(camX, 1.15, -0.6));
  if (online.connected) online.sendMove(me.pos.x, me.pos.z, me.yaw, false);
  try { hrNav?.update(); } catch { /* module lỗi */ }
  if (hrLastPos) {
    const d = Math.hypot(me.pos.x - hrLastPos.x, me.pos.z - hrLastPos.z);
    if (d < 6) {
      hrMoveAcc += d;
      if (hrMoveAcc >= 3) { hrMoveAcc = 0; hrEmit("move"); }
    }
  }
  hrLastPos = { x: me.pos.x, z: me.pos.z };
}

// ---------------- Input ----------------
function groundPointAt(clientX, clientY) {
  const canvas = $("place-canvas");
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
  return walkToPoint(x, z, "điểm đã chạm", { announce: false });
}
const EMOTES = ["😄", "👋", "❤️", "🔥", "👏", "😏"];
let emoteIdx = 0;
function talk() {
  const near = [...npcs].sort((a, b) => dist2d(me.pos, a.pos) - dist2d(me.pos, b.pos))[0];
  if (!near || dist2d(me.pos, near.pos) > 4.5) {
    if (near) walkToPoint(near.pos.x, near.pos.z + 1, near.name);
    toast(near ? `Chạy tới nói chuyện với ${near.name}…` : "Không có ai gần đây.");
    return false;
  }
  hrEmit("interact");
  setAnim(near.parts, "Talk", time, 1.6);
  floater(near, `💬 ${near.def.line}`);
  toast(`${P.emoji} ${near.name}: "${near.def.line}"`, 6500);
  return true;
}
function wireInput() {
  window.addEventListener("keydown", (e) => {
    if (e.target?.tagName === "INPUT") {
      if (e.key === "Enter") sendChat();
      return;
    }
    const k = e.key.toLowerCase();
    keys.add(k);
    if (e.repeat) return;
    if (k === "e") { $("panel").classList.toggle("hidden"); renderPanel(); }
    else if (k === "t") talk();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
  const canvas = $("place-canvas");
  const pickRemote = (clientX, clientY) => {
    if (!camera || !remotes.size) return null;
    const rect = canvas.getBoundingClientRect();
    const list = [];
    for (const [id, r] of remotes) {
      const rp = online.players.get(id);
      if (!rp) continue;
      const head = screenOf(r.pos.x, 2.0, r.pos.z);
      const feet = screenOf(r.pos.x, 0, r.pos.z);
      list.push({ id, name: rp.name, presence: rp,
        head: { x: rect.left + head.x, y: rect.top + head.y },
        feet: { x: rect.left + feet.x, y: rect.top + feet.y } });
    }
    const radius = window.matchMedia?.("(pointer: coarse)").matches ? 58 : 46;
    return nearestRemoteAt(list, clientX, clientY, radius)?.item ?? null;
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
    const hit = pickRemote(e.clientX, e.clientY);
    if (hit) {
      moveTarget = null;
      hrEmit("interact");
      openInteractPlayer(hit.name, { x: e.clientX, y: e.clientY }, hit.presence);
      return;
    }
    const g = groundPointAt(e.clientX, e.clientY);
    if (g) moveTo(g.x, g.z);
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const hit = pickRemote(e.clientX, e.clientY);
    if (hit) { hrEmit("interact");
      openInteractPlayer(hit.name, { x: e.clientX, y: e.clientY }, hit.presence); }
  });
  // Joystick cảm ứng.
  const joyEl = $("joystick"), knob = $("joy-knob");
  let joyId = null;
  const joyMove = (e) => {
    const rect = joyEl.getBoundingClientRect();
    let dx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    let dy = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    joy.x = dx; joy.y = dy;
    knob.style.transform = `translate(calc(-50% + ${dx * 34}px), calc(-50% + ${dy * 34}px))`;
  };
  joyEl.addEventListener("pointerdown", (e) => {
    joyId = e.pointerId; joy.active = true;
    joyEl.setPointerCapture(e.pointerId);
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

  $("tb-menu").onclick = () => { $("panel").classList.toggle("hidden"); renderPanel(); };
  $("tb-nav").onclick = () => hrOpenPicker();
  $("btn-nav-guide").onclick = () => hrOpenPicker();
  $("btn-tutorial").onclick = () => {
    if (!hrTutorial) { toast(hrTutFailed
      ? "🎓 Module hướng dẫn chưa tải được — thử tải lại trang nhé."
      : "🎓 Đang tải hướng dẫn…"); return; }
    $("panel").classList.add("hidden"); // đóng panel, tránh chồng bảng
    try { (hrTutorial.openMenu ?? (() => hrTutorial.start(true)))(); }
    catch { try { hrTutorial.start(true); } catch { /* bỏ qua */ } }
  };
  $("btn-act").onclick = () => { $("panel").classList.toggle("hidden"); renderPanel(); };
  $("btn-talk").onclick = () => talk();
  $("btn-emote").onclick = () => {
    const e = EMOTES[emoteIdx++ % EMOTES.length];
    setAnim(me.parts, "Happy", time, 0.9);
    floater(me, e);
    if (online.connected) online.sendChat(e);
  };
  $("btn-chat").onclick = () => toggleChat();
  $("btn-chat-send").onclick = () => sendChat();
}

void boot().catch((err) => {
  console.error(err);
  toast("Lỗi tải cảnh 3D — thử tải lại trang.", 8000);
});
