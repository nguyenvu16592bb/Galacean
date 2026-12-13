/**
 * mapgame/save-core.js — Auto-save / auto-load nhân vật (schema v3,
 * 2026-12-12). KHÔNG còn nút lưu thủ công: mọi thay đổi quan trọng
 * (tiền/kho/cấp/EXP/vị trí/gian/nhà/xe/bạn bè/nhiệm vụ/cài đặt) tự lưu
 * ngay (debounce gọn, ghi nguyên tử phía server), vào game/tab mới/máy
 * khác tự tải bản mới nhất, tab/máy kia thay đổi thì tự cập nhật hiển
 * thị qua WS push saveUpdated không reload. Xung đột theo rev + báo rõ.
 * Offline: hàng đợi thay đổi + giao dịch (txId/opId chống trùng) gửi khi
 * có mạng, retry backoff. Sao lưu tự động xoay vòng phía server.
 * Save cũ v1/v2 tự migration lên v3 không mất dữ liệu; client cũ phát
 * hiện bản game mới tự lưu rồi tải lại, SW/cache tự làm mới.
 */
import { store as commonStore, online as commonOnline, toast as commonToast, fmt as commonFmt } from "./common.js";

export const SAVE_SCHEMA = 3;
const QUEUE_KEY = "hangrong.save.queue.v1";
const LOG_KEY = "hangrong.autosave.log.v1";
const GAME_VERSION_KEY = "hangrong.gameVersion";

// Dependency injection: mapgame dùng store/online của common.js, trang
// chính (dist/main.js) truyền store/online thật của nó qua initSaveCore.
let deps = { store: commonStore, online: commonOnline, toast: commonToast, fmt: commonFmt, refresh: null };
export function initSaveCore(d) {
  deps = { ...deps, ...d };
  wireSavePush();
}
const S = () => deps.store;
const ON = () => deps.online;

let lastSyncAt = 0;
let syncTimer = 0;
let retryTimer = 0;
let retryStep = 0;
let autosaveInstalled = false;
let baselineHash = "";
let dirtySince = 0;
let syncInFlight = null;
let syncAgain = false;
let pendingOpId = "";
let applyingRemote = false;
let firstPullDone = false;
let lastPushToastAt = 0;

export const saveStatus = {
  rev: 0, savedAt: 0, conflict: false,
  state: "idle", // idle|saving|saved|offline|queued|syncing|conflict|error
  pending: 0, lastLatencyMs: -1, lastPushAt: 0, gameVersion: "",
};
function syncStatusFromStore() {
  saveStatus.rev = S().s.saveRev ?? saveStatus.rev ?? 0;
  saveStatus.savedAt = S().s.savedAt ?? saveStatus.savedAt ?? 0;
}

// ---------- Nhật ký auto-save local (hiện trong save.html) ----------
export function localSaveLog() {
  try { return JSON.parse(localStorage.getItem(LOG_KEY) ?? "[]"); } catch { return []; }
}
function pushLog(kind, detail) {
  try {
    const log = localSaveLog();
    log.push({ ts: Date.now(), kind, detail: String(detail ?? ""), rev: saveStatus.rev });
    localStorage.setItem(LOG_KEY, JSON.stringify(log.slice(-60)));
  } catch { /* đầy bộ nhớ: bỏ qua */ }
}

// ---------- Chỉ báo trạng thái (không nút lưu) ----------
function statusText() {
  const t = saveStatus.savedAt
    ? new Date(saveStatus.savedAt).toLocaleTimeString("vi-VN") : "";
  switch (saveStatus.state) {
    case "saving": return "💾 Đang lưu…";
    case "syncing": return "🔄 Đang đồng bộ…";
    case "offline": return saveStatus.pending > 0
      ? `📴 Offline — chờ đồng bộ (${saveStatus.pending})` : "📴 Offline — lưu trên máy";
    case "queued": return `⏳ Chờ đồng bộ (${saveStatus.pending})`;
    case "conflict": return "⚠️ Xung đột phiên bản — đã lấy bản server";
    case "error": return "⚠️ Lưu lỗi — sẽ tự thử lại";
    case "saved": return `✅ Đã lưu lúc ${t} · Đã đồng bộ`;
    default: return t ? `✅ Đã lưu lúc ${t}` : "💾 Tự động lưu bật";
  }
}
export function renderSaveStatus() {
  let el = document.getElementById("autosave-status");
  if (!el && document.body) {
    el = document.createElement("div");
    el.id = "autosave-status";
    el.setAttribute("role", "status");
    el.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:9998;" +
      "background:rgba(28,20,12,.88);color:#fff;border-radius:999px;" +
      "padding:6px 12px;font:700 12px system-ui;pointer-events:none;" +
      "box-shadow:0 6px 18px rgba(0,0,0,.35);max-width:78vw";
    document.body.appendChild(el);
  }
  if (el) el.textContent = statusText();
  window.dispatchEvent(new CustomEvent("hangrong:save-status", { detail: { ...saveStatus } }));
}
function setState(state) {
  saveStatus.state = state;
  saveStatus.pending = queueLength();
  renderSaveStatus();
}

function stripSecrets(v) {
  if (Array.isArray(v)) return v.map(stripSecrets);
  if (v && typeof v === "object") {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      const lk = k.toLowerCase();
      if (lk === "token" || lk.includes("password") || lk.includes("secret") || lk.includes("apikey")) continue;
      out[k] = stripSecrets(val);
    }
    return out;
  }
  return v;
}

/** Migration blob save cũ (v1/v2) lên schema v3, giữ nguyên dữ liệu. */
export function migrateBlob(blob) {
  const from = Number(blob?.schemaVersion ?? 1) || 1;
  const b = { ...(blob ?? {}) };
  b.settings = b.settings ?? { controls: "joystick", effects: 2, quality: "auto", joystickSize: 118 };
  for (const k of ["questsClaimed", "achievementsClaimed", "history",
    "titleRewardsClaimed", "fashionOwned", "decors", "unlockedDistricts"]) {
    if (!Array.isArray(b[k])) b[k] = b[k] ?? [];
  }
  b.slotId = b.slotId ?? "slot-1";
  b.potential = b.potential ?? { str: 0, vit: 0, agi: 0, int: 0, luk: 0 };
  b.schemaVersion = SAVE_SCHEMA;
  return { blob: b, from };
}

/** Gom toàn bộ dữ liệu nhân vật bền vững thành 1 blob (không token). */
export function collectBlob() {
  const s = S().s;
  let districtProgress = null;
  try { districtProgress = JSON.parse(localStorage.getItem("hangrong.mapgame.districts.v1") ?? "null"); } catch { /* bỏ qua */ }
  return stripSecrets({
    ...s,
    schemaVersion: SAVE_SCHEMA,
    districtProgress,
    socialLang: localStorage.getItem("hangrong.social.lang") ?? "",
    lang: localStorage.getItem("hangrong.lang") ?? "",
    pvpSkills: (() => { try { return JSON.parse(localStorage.getItem("hangrong.pvp.skills.v1") ?? "null"); } catch { return null; } })(),
  });
}

function blobHash() {
  const b = collectBlob();
  delete b.savedAt; delete b.saveRev; delete b.schemaVersion;
  return JSON.stringify(b);
}
function resetBaseline() { baselineHash = blobHash(); dirtySince = 0; }

/** Áp blob từ server vào local (tiền/kho/cấp lấy chuẩn server kèm theo). */
export function applyBlob(blob, authoritative = {}) {
  if (!blob || typeof blob !== "object") return false;
  const { blob: migrated, from } = migrateBlob(blob);
  if (from < SAVE_SCHEMA) pushLog("migration", `blob v${from} -> v${SAVE_SCHEMA}`);
  applyingRemote = true;
  try {
    const token = S().s.token;
    // Gộp hợp nhất các danh sách tiến trình: thay đổi offline ở tab này
    // không bị bản server đè mất khi xung đột (tiền/kho/cấp vẫn server thắng).
    for (const k of ["questsClaimed", "achievementsClaimed", "titleRewardsClaimed",
      "fashionOwned", "decors", "unlockedDistricts"]) {
      if (Array.isArray(migrated[k]) && Array.isArray(S().s[k])) {
        migrated[k] = [...new Set([...migrated[k], ...S().s[k]])];
      }
    }
    for (const [k, v] of Object.entries(migrated)) {
      if (k === "token" || v === undefined) continue;
      S().s[k] = v;
    }
    S().s.token = token;
    if (typeof authoritative.cash === "number") S().s.cash = authoritative.cash;
    if (authoritative.inventory) S().s.inventory = { ...authoritative.inventory };
    if (typeof authoritative.level === "number") S().s.level = authoritative.level;
    if (typeof authoritative.xp === "number") S().s.xp = authoritative.xp;
    if (migrated.districtProgress) {
      try { localStorage.setItem("hangrong.mapgame.districts.v1", JSON.stringify(migrated.districtProgress)); } catch { /* bỏ qua */ }
    }
    S().s.schemaVersion = SAVE_SCHEMA;
    S().save();
  } finally { applyingRemote = false; }
  resetBaseline();
  deps.refresh?.();
  return true;
}

// ---------- IndexedDB gương offline ----------
function idb() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open("hangrong-db", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
export async function idbMirror() {
  const db = await idb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(
        { blob: collectBlob(), rev: saveStatus.rev, savedAt: Date.now(), slotId: S().s.slotId },
        "save-v3",
      );
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch { resolve(false); }
  });
}
export async function idbRead() {
  const db = await idb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction("kv").objectStore("kv").get("save-v3");
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

/** Thanh tiến trình load (%, bước, thời gian, hủy được). */
export function loadingBar(label = "Đang tải dữ liệu nhân vật…") {
  let el = document.getElementById("save-loading");
  if (!el) {
    el = document.createElement("div");
    el.id = "save-loading";
    el.style.cssText = "position:fixed;inset:auto 12px 44px 12px;z-index:9999;pointer-events:none;background:rgba(28,20,12,.92);" +
      "color:#fff;border-radius:14px;padding:12px 14px;font-weight:800;box-shadow:0 10px 28px rgba(0,0,0,.4)";
    el.innerHTML = `<div data-step></div><div style="height:12px;background:rgba(255,255,255,.25);border-radius:7px;overflow:hidden;margin:8px 0">
      <i data-bar style="display:block;height:100%;width:0;background:linear-gradient(90deg,#51cf66,#94d82d);transition:width .2s"></i></div>
      <div style="display:flex;justify-content:space-between;align-items:center"><span data-pct>0%</span>
      <button data-cancel style="pointer-events:auto;touch-action:manipulation;border:0;border-radius:9px;padding:6px 12px;font-weight:900">Hủy</button></div>`;
    document.body.appendChild(el);
  }
  el.style.display = "block";
  const t0 = Date.now();
  let cancelled = false;
  el.querySelector("[data-cancel]").onclick = () => { cancelled = true; el.style.display = "none"; };
  return {
    get cancelled() { return cancelled; },
    step(pct, text) {
      el.querySelector("[data-bar]").style.width = `${pct}%`;
      el.querySelector("[data-pct]").textContent =
        `${pct}% · ${((Date.now() - t0) / 1000).toFixed(1)}s`;
      el.querySelector("[data-step]").textContent = text ?? label;
    },
    done(text) {
      this.step(100, text ?? "✅ Đã đồng bộ");
      setTimeout(() => { el.style.display = "none"; }, 900);
    },
    hide() { el.style.display = "none"; },
  };
}

export function savedAtText() {
  const t = saveStatus.savedAt || S().s.savedAt;
  if (!t) return "Chưa lưu lần nào";
  return `Đã lưu lúc ${new Date(t).toLocaleTimeString("vi-VN")} ${new Date(t).toLocaleDateString("vi-VN")}`;
}

// ---------- Hàng đợi offline (thay đổi + giao dịch, chống trùng) ----------
function readQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]"); } catch { return []; }
}
function writeQueue(q) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-100))); } catch { /* bỏ qua */ }
  saveStatus.pending = q.length;
}
export function queueLength() { return readQueue().length; }
function newOpId() {
  return globalThis.crypto?.randomUUID?.() ??
    `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
/** Xếp giao dịch offline vào hàng đợi; có mạng gửi lại đúng txId này
 *  (server chống trùng txId nên không nhân đôi tiền/kho). */
export function enqueueOfflineTx(tx) {
  const q = readQueue();
  const entry = { type: "tx", txId: tx.txId || newOpId(), queuedAt: Date.now(), ...tx };
  if (!q.some((e) => e.type === "tx" && e.txId === entry.txId)) q.push(entry);
  writeQueue(q);
  pushLog("queue-tx", `${entry.kind} ${entry.amount}`);
  setState(ON().connected ? "queued" : "offline");
  return entry;
}
function enqueueSaveSnapshot(note, opId) {
  const q = readQueue().filter((e) => e.type !== "save");
  q.push({ type: "save", opId: opId || pendingOpId || newOpId(),
    note, rev: saveStatus.rev, blob: collectBlob(), queuedAt: Date.now() });
  writeQueue(q);
}
/** Gửi hàng đợi offline khi có mạng: giao dịch trước (đúng thứ tự, đúng
 *  txId), rồi snapshot save. Trả số mục đã gửi xong. */
export async function flushOfflineQueue() {
  if (!ON().connected) return 0;
  let sent = 0;
  let q = readQueue();
  for (const e of q.filter((x) => x.type === "tx")) {
    const res = await ON().tx(e.serverKind || e.kind, e.itemId || "",
      Math.abs(e.qtyDelta ?? e.qty ?? 1) || 1, Math.abs(e.amount ?? 0), e.txId);
    if (res.ok || res.reason === "duplicate") {
      if (typeof res.cash === "number" && res.cash >= 0) {
        S().s.cash = res.cash;
        if (res.inventory) S().s.inventory = { ...res.inventory };
        if (typeof res.level === "number") S().s.level = res.level;
        if (typeof res.xp === "number") S().s.xp = res.xp;
        S().save(); deps.refresh?.();
      }
      q = readQueue().filter((x) => !(x.type === "tx" && x.txId === e.txId));
      writeQueue(q); sent++;
      pushLog("flush-tx", `${e.kind} ${e.amount}${res.reason === "duplicate" ? " (trùng, bỏ qua)" : ""}`);
    } else if (res.reason === "rate_limit" || res.reason === "timeout" || res.reason === "disconnected") {
      scheduleRetry(); break; // giữ hàng đợi, thử lại sau
    } else {
      q = readQueue().filter((x) => !(x.type === "tx" && x.txId === e.txId));
      writeQueue(q);
      pushLog("flush-tx-fail", `${e.kind}: ${res.reason}`);
      deps.toast(`⚠️ Giao dịch offline bị server từ chối (${res.reason}) — tiền/kho lấy chuẩn server.`, 6000);
    }
  }
  const saveEntry = readQueue().find((e) => e.type === "save");
  if (saveEntry) {
    // Dùng đúng blob đã xếp hàng: tab khác cùng máy (chung localStorage)
    // có thể là tab gửi hộ, bộ nhớ của nó không có thay đổi offline này.
    const res = await syncSave(saveEntry.note || "offline-flush", true,
      { opId: saveEntry.opId, blob: saveEntry.blob });
    if (res.ok) {
      writeQueue(readQueue().filter((e) => e.type !== "save"));
      sent++;
    }
  }
  saveStatus.pending = queueLength();
  return sent;
}

function scheduleRetry() {
  const delays = [1000, 2000, 5000, 10000, 20000];
  const delay = delays[Math.min(retryStep, delays.length - 1)];
  retryStep++;
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => {
    if (ON().connected) void flushOfflineQueue().then(() => {
      if (queueLength() === 0) { retryStep = 0; setState("saved"); }
    });
    else scheduleRetry();
  }, delay);
}

/**
 * Đồng bộ lên server (nếu online) + gương IndexedDB + local.
 * Tab cũ bị conflict: server thắng, tải bản server về + cảnh báo rõ.
 * Retry cùng opId: server trả duplicate, không tăng rev/nhân đôi.
 */
export async function syncSave(note = "", important = false, opts = {}) {
  syncStatusFromStore();
  S().save();
  void idbMirror();
  if (!ON().connected || !navigator.onLine) {
    // navigator.onLine=false dù WS chưa kịp đóng: xếp hàng ngay, không
    // gửi vào mạng chết rồi chờ timeout (mất thay đổi khi pull đè lên).
    saveStatus.savedAt = Date.now();
    enqueueSaveSnapshot(note, opts.opId);
    setState("offline");
    pushLog("offline-queue", note);
    return { ok: true, offline: true, queued: true, savedAt: saveStatus.savedAt };
  }
  if (syncInFlight) { syncAgain = true; return syncInFlight; }
  const opId = opts.opId || pendingOpId || newOpId();
  pendingOpId = opId;
  setState("saving");
  const t0 = performance.now();
  syncInFlight = (async () => {
    const res = await ON().social("saveSync", {
      payload: { rev: saveStatus.rev, opId, blob: opts.blob ?? collectBlob(), note, important },
    }, 15000);
    saveStatus.lastLatencyMs = Math.round(performance.now() - t0);
    if (!res?.ok) {
      enqueueSaveSnapshot(note, opId);
      setState("queued");
      pushLog("sync-fail", `${note}: ${res?.reason ?? "no_response"}`);
      scheduleRetry();
      return { ok: false, reason: res?.reason ?? "no_response", queued: true };
    }
    pendingOpId = "";
    retryStep = 0;
    writeQueue(readQueue().filter((e) => !(e.type === "save" && e.opId === opId)));
    if (res.conflict) {
      saveStatus.conflict = true;
      saveStatus.rev = res.rev;
      applyBlob(res.blob, res);
      S().s.saveRev = res.rev;
      S().save();
      setState("conflict");
      pushLog("conflict", `rev server ${res.rev}`);
      deps.toast("⚠️ Tab/máy khác đã lưu bản mới hơn — đã tự tải bản server về (không cần tải lại trang). " +
        `Tiền ${deps.fmt(res.cash)}, cấp ${res.level}.`, 8000);
      setTimeout(() => setState("saved"), 2500);
      // Đẩy bản đã gộp (nhiệm vụ/thành tích offline) lên lại với rev mới.
      baselineHash = "";
      saveSoon("conflict-merge");
      return { ok: true, conflict: true, rev: res.rev };
    }
    saveStatus.conflict = false;
    saveStatus.rev = res.rev;
    saveStatus.savedAt = res.savedAt;
    saveStatus.gameVersion = res.gameVersion ?? saveStatus.gameVersion;
    S().s.saveRev = res.rev;
    S().s.savedAt = res.savedAt;
    S().save();
    lastSyncAt = Date.now();
    if (!opts.blob) resetBaseline();
    else baselineHash = JSON.stringify((() => { const b = { ...opts.blob };
      delete b.savedAt; delete b.saveRev; delete b.schemaVersion; return b; })());
    setState("saved");
    pushLog(res.duplicate ? "autosave-duplicate" : "autosave",
      `${note} · rev ${res.rev} · ${saveStatus.lastLatencyMs}ms`);
    return { ok: true, rev: res.rev, savedAt: res.savedAt, duplicate: Boolean(res.duplicate) };
  })();
  try {
    const out = await syncInFlight;
    return out;
  } finally {
    syncInFlight = null;
    if (syncAgain) {
      syncAgain = false;
      if (blobHash() !== baselineHash) saveSoon("pending-change");
    }
  }
}

/** Lên lịch lưu (gộp nhiều thay đổi): debounce gọn, tối đa chờ 3,5s. */
export function saveSoon(note = "") {
  if (!dirtySince) dirtySince = Date.now();
  const wait = Math.max(0, Math.min(500, 3500 - (Date.now() - dirtySince)));
  window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => { dirtySince = 0; void syncSave(note); }, wait);
}

/** Kéo bản mới nhất từ server (vào game/tab mới/máy khác/nối lại).
 *  Hàng đợi offline gửi trước; xung đột tiền/kho/cấp: server thắng + báo. */
export async function pullSave() {
  if (!ON().connected || !navigator.onLine) { setState("offline"); return null; }
  // Local đang có thay đổi chưa lưu: đẩy lên trước, tránh pull đè mất.
  if (blobHash() !== baselineHash && queueLength() === 0) {
    await syncSave("before-pull", true).catch(() => null);
  }
  const bar = firstPullDone ? null : loadingBar("Đang tải dữ liệu nhân vật…");
  bar?.step(25, "Gửi hàng đợi offline (nếu có)…");
  setState("syncing");
  await flushOfflineQueue().catch(() => 0);
  bar?.step(55, "Đối chiếu phiên bản save với server…");
  const cashBefore = S().s.cash;
  const res = await ON().social("savePull", { payload: {} }, 30000);
  if (!res?.ok) {
    bar?.hide(); setState("error"); scheduleRetry();
    return null;
  }
  saveStatus.gameVersion = res.gameVersion ?? saveStatus.gameVersion;
  const localChangedDuringPull = S().s.cash !== cashBefore;
  if (res.rev > saveStatus.rev && res.blob && Object.keys(res.blob).length > 0) {
    applyBlob(res.blob, res);
    if (cashBefore !== res.cash) {
      deps.toast(`🔄 Đồng bộ save server (rev ${res.rev}): tiền ${deps.fmt(res.cash)} ` +
        `(local ${deps.fmt(cashBefore)}), cấp ${res.level}. Server thắng tiền/kho/cấp.`, 6500);
    }
    pushLog("pull", `rev ${res.rev}`);
  } else if (res.rev === saveStatus.rev && res.blob && Object.keys(res.blob).length > 0) {
    // Cùng phiên bản: chỉ nhận chuẩn server, KHÔNG đẩy lại (tránh tăng rev
    // làm tab kia bị conflict oan). Tiền vừa đổi trong lúc pull thì giữ.
    if (!localChangedDuringPull) {
      if (typeof res.cash === "number") S().s.cash = res.cash;
      if (res.inventory) S().s.inventory = { ...res.inventory };
      if (typeof res.level === "number") S().s.level = res.level;
      if (typeof res.xp === "number") S().s.xp = res.xp;
    }
    S().save();
    resetBaseline();
  } else {
    // Local mới hơn hoặc server chưa có blob: nhận chuẩn tiền/kho/cấp rồi đẩy lên.
    if (!localChangedDuringPull) {
      if (typeof res.cash === "number") S().s.cash = res.cash;
      if (res.inventory) S().s.inventory = { ...res.inventory };
      if (typeof res.level === "number") S().s.level = res.level;
      if (typeof res.xp === "number") S().s.xp = res.xp;
    }
    saveStatus.rev = res.rev;
    S().s.saveRev = res.rev;
    S().save();
    await syncSave("pull-push", true);
  }
  saveStatus.rev = Math.max(saveStatus.rev, res.rev);
  if (res.vehicles) S().s.vehicleMirror = res.vehicles;
  if (res.house) S().s.houseMirror = res.house;
  S().s.schemaVersion = SAVE_SCHEMA;
  S().save();
  deps.refresh?.();
  firstPullDone = true;
  bar?.done("✅ Đã đồng bộ bản mới nhất");
  if (saveStatus.state === "syncing") setState(queueLength() ? "queued" : "saved");
  void checkGameVersion();
  return res;
}

// ---------- Push từ tab/máy khác: tự cập nhật, không reload ----------
function wireSavePush() {
  const online = ON();
  if (!online || online.__savePushWired) return;
  online.__savePushWired = true;
  const prev = online.onSavePush;
  online.onSavePush = (msg) => {
    prev?.(msg);
    const rev = Number(msg.rev ?? 0);
    const cashBefore = S().s.cash;
    const levelBefore = S().s.level;
    if (rev > saveStatus.rev && msg.blob && Object.keys(msg.blob).length > 0) {
      applyBlob(msg.blob, msg);
    } else {
      // tx/xp: rev không đổi nhưng tiền/kho/cấp chuẩn server vẫn áp ngay.
      applyingRemote = true;
      if (typeof msg.cash === "number") S().s.cash = msg.cash;
      if (msg.inventory) S().s.inventory = { ...msg.inventory };
      if (typeof msg.level === "number") S().s.level = msg.level;
      if (typeof msg.xp === "number") S().s.xp = msg.xp;
      if (msg.vehicles) S().s.vehicleMirror = msg.vehicles;
      if (msg.house) S().s.houseMirror = msg.house;
      S().save();
      applyingRemote = false;
      resetBaseline();
      deps.refresh?.();
    }
    if (rev > saveStatus.rev) {
      saveStatus.rev = rev;
      S().s.saveRev = rev;
      S().save();
    }
    saveStatus.savedAt = Number(msg.savedAt ?? Date.now());
    saveStatus.lastPushAt = Date.now();
    setState("saved");
    pushLog("push", `${msg.kind ?? ""} rev ${rev}`);
    window.dispatchEvent(new CustomEvent("hangrong:save-updated", { detail: msg }));
    if ((cashBefore !== S().s.cash || levelBefore !== S().s.level) &&
        Date.now() - lastPushToastAt > 10000) {
      lastPushToastAt = Date.now();
      deps.toast(`🔄 Đã đồng bộ từ tab/máy khác: tiền ${deps.fmt(S().s.cash)}, cấp ${S().s.level} (rev ${saveStatus.rev}).`, 4500);
    }
  };
}

// ---------- Auto-update phiên bản game + SW/cache ----------
export async function checkGameVersion() {
  const serverVersion = ON().gameVersion || saveStatus.gameVersion;
  if (!serverVersion) return false;
  let stored = "";
  try { stored = localStorage.getItem(GAME_VERSION_KEY) ?? ""; } catch { /* bỏ qua */ }
  if (stored && stored !== serverVersion &&
      sessionStorage.getItem("hangrong.reloadedFor") !== serverVersion) {
    sessionStorage.setItem("hangrong.reloadedFor", serverVersion);
    try { localStorage.setItem(GAME_VERSION_KEY, serverVersion); } catch { /* bỏ qua */ }
    pushLog("game-update", `${stored} -> ${serverVersion}`);
    deps.toast("🔄 Có bản game mới — đang lưu tiến trình rồi tự tải lại…", 6000);
    await syncSave("before-game-update", true).catch(() => null);
    location.reload();
    return true;
  }
  try { localStorage.setItem(GAME_VERSION_KEY, serverVersion); } catch { /* bỏ qua */ }
  return false;
}
async function checkSwUpdate() {
  if (!("serviceWorker" in navigator) || !location.protocol.startsWith("http")) return;
  try {
    const swUrl = location.pathname.includes("/mapgame/")
      ? new URL("../sw.js", location.href) : new URL("sw.js", location.href);
    const reg = await navigator.serviceWorker.register(swUrl);
    await reg.update().catch(() => {});
    if (reg.waiting && navigator.serviceWorker.controller) {
      await syncSave("before-sw-update", true).catch(() => null);
      sessionStorage.setItem("hangrong.swUpdating", "1");
      reg.waiting.postMessage({ type: "SKIP_WAITING" });
    }
  } catch { /* SW lỗi không chặn game */ }
}

/** Bật auto-save: phát hiện thay đổi -> lưu ngay; chỉ báo trạng thái;
 *  offline xếp hàng, có mạng tự đồng bộ; thoát/ẩn tab lưu + xếp hàng. */
export function installAutosave() {
  syncStatusFromStore();
  wireSavePush();
  renderSaveStatus();
  if (autosaveInstalled) return;
  autosaveInstalled = true;
  if (S().recoveredFromBackup) {
    setTimeout(() => deps.toast("⚠️ Save chính bị hỏng — đã khôi phục từ sao lưu gần nhất trên máy này.", 7000), 600);
  }
  resetBaseline();
  // Phát hiện mọi thay đổi quan trọng bằng hash blob (tiền/kho/cấp/EXP/
  // vị trí/gian/nhà/xe gương/bạn bè/nhiệm vụ/cài đặt) — không cần nút lưu.
  setInterval(() => {
    if (applyingRemote) return;
    if (blobHash() !== baselineHash) saveSoon("auto-change");
  }, 700);
  // Mốc kiểm tra định kỳ 30s: chỉ lưu khi có thay đổi (không tăng rev oan).
  setInterval(() => {
    if (blobHash() !== baselineHash) void syncSave("autosave");
    else if (queueLength() && ON().connected) void flushOfflineQueue();
  }, 30000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      S().save();
      if (blobHash() !== baselineHash) void syncSave("hidden");
    } else {
      void checkSwUpdate();
      if (ON().connected && queueLength()) void flushOfflineQueue();
    }
  });
  const onExit = () => {
    S().save();
    void idbMirror();
    if (blobHash() !== baselineHash) enqueueSaveSnapshot("exit");
  };
  window.addEventListener("beforeunload", onExit);
  window.addEventListener("pagehide", onExit);
  window.addEventListener("hangrong:social-rev", (e) => {
    const rev = Number(e.detail?.rev ?? 0);
    if (rev > saveStatus.rev) {
      saveStatus.rev = rev;
      S().s.saveRev = rev;
    }
  });
  window.addEventListener("offline", () => setState("offline"));
  window.addEventListener("online", () => {
    setState("syncing");
    void pullSave();
  });
  if ("serviceWorker" in navigator) {
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading || sessionStorage.getItem("hangrong.swUpdating") !== "1") return;
      reloading = true;
      sessionStorage.removeItem("hangrong.swUpdating");
      location.reload();
    });
  }
  void checkSwUpdate();
  setState(ON().connected ? (queueLength() ? "queued" : "idle") : "offline");
}

export function autosaveState() {
  syncStatusFromStore();
  return {
    ...saveStatus, pending: queueLength(), schemaVersion: SAVE_SCHEMA,
    savedAtText: savedAtText(), log: localSaveLog().slice(-20),
  };
}

// ---------- Xuất / nhập file JSON ----------
export async function exportSave(slotId = "") {
  if (ON().connected) {
    const res = await ON().social("saveExport", { payload: { id: slotId } });
    if (res?.ok) return { data: res.data, checksum: res.checksum, sig: res.sig };
  }
  const data = {
    kind: "hangrong-save", schemaVersion: SAVE_SCHEMA, exportedAt: Date.now(),
    slot: {
      id: S().s.slotId ?? "slot-1", name: S().s.name, cash: S().s.cash,
      inventory: S().s.inventory, level: S().s.level, xp: S().s.xp,
      blob: collectBlob(), savedAt: Date.now(),
    },
  };
  return { data, checksum: "", sig: "" };
}

export function downloadSave(exp) {
  const blob = new Blob([JSON.stringify({ ...exp.data, checksum: exp.checksum, sig: exp.sig }, null, 2)],
    { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `hangrong-save-${S().s.name.replace(/\s+/g, "-")}-${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function importSave(fileText) {
  let parsed;
  try { parsed = JSON.parse(fileText); } catch { return { ok: false, reason: "json_invalid" }; }
  if (parsed.kind !== "hangrong-save" || !parsed.slot) return { ok: false, reason: "save_invalid" };
  if (parsed.schemaVersion > SAVE_SCHEMA) return { ok: false, reason: "schema_unsupported" };
  const { checksum, sig, ...data } = parsed;
  if (ON().connected) {
    const res = await ON().social("saveImport", { payload: { data, sig: sig ?? "" } });
    if (res?.ok) pushLog("import", `schema v${parsed.schemaVersion ?? 1}`);
    return res ?? { ok: false, reason: "no_response" };
  }
  if (parsed.slot.blob) applyBlob(parsed.slot.blob, parsed.slot);
  await syncSave("import-offline", true);
  return { ok: true, signed: false, note: "Nhập offline — khi online server sẽ đối chiếu tiền/kho/cấp." };
}
