/**
 * mapgame/common.js — dùng chung cho home/shop/battle:
 * cùng save localStorage "hangrong.save.v1" (Store), cùng token/session
 * mỗi tab (OnlineClient), cùng server Go. Trang chủ + Khu phố chính là
 * ../index.html — không có mapgame/index.html.
 */
import { Store, fmt } from "../dist/core/state.js";
import { BALANCE } from "../dist/data/config.js";
import { OnlineClient } from "../dist/net/online.js";
import { MAX_LEVEL, equippedTitle, titleById, titleForLevel, titleTier } from "../dist/data/titles.js";

export { MAX_LEVEL, equippedTitle, titleById, titleForLevel, titleTier };

export { fmt };
export const store = new Store();
export const online = new OnlineClient();
export let guildWelfare = 0;

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let toastTimer = 0;
export function toast(text, ms = 3600) {
  let el = $("mg-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "mg-toast";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.style.display = "block";
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { el.style.display = "none"; }, ms);
}

/** URL WebSocket như game chính: ?ws= ghi đè; localhost -> cổng 8084;
 *  https (host công khai) -> wss cùng origin. */
export function wsUrl() {
  const params = new URLSearchParams(location.search);
  const isLocal = location.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const isStaticPages = location.hostname.endsWith(".github.io");
  const sameOrigin = location.protocol === "https:" && !isStaticPages ? `wss://${location.host}/ws` : null;
  return params.get("ws") ?? (isLocal ? BALANCE.defaultWs : sameOrigin);
}

/** Giữ ?ws= khi điều hướng chéo (kiểm thử offline/online). */
export function pageHref(page) {
  const ws = new URLSearchParams(location.search).get("ws");
  return ws ? `${page}?ws=${encodeURIComponent(ws)}` : page;
}

/** Thanh điều hướng chéo: Trang chủ/Khu phố đều về ../index.html. */
export function renderNav(current) {
  const items = [
    ["home-main", "🏠 Trang chủ", pageHref("../index.html")],
    ["street", "🏘️ Khu phố", pageHref("../index.html")],
    ["home", "🏮 Sảnh Mapgame", pageHref("home.html")],
    ["shop", "🧺 Chợ bán đồ", pageHref("shop.html")],
    ["battle", "🥊 Đánh nhau đường phố", pageHref("battle.html")],
    ["districts", "🗺️ 10 khu phố", pageHref("home.html#districts")],
    ["boss", "👑 Đánh Boss", pageHref("boss.html")],
    ["pvp", "⚔️ PvP Pro", pageHref("pvp.html")],
  ];
  const nav = document.createElement("nav");
  nav.className = "mg-nav";
  nav.id = "mg-nav";
  nav.innerHTML = items.map(([id, label, href]) =>
    `<a data-nav="${id}" class="${id === current ? "sel" : ""}" href="${href}">${label}</a>`).join("") +
    `<span class="mg-cash" id="mg-cash">💰 ${fmt(store.s.cash)}</span>`;
  document.body.prepend(nav);
  return nav;
}

export function myTitle() { return equippedTitle(store.s.level, store.s.selectedTitle); }

export function refreshCash() {
  const el = $("mg-cash");
  if (el) {
    const t = myTitle();
    el.innerHTML = `💰 ${fmt(store.s.cash)} · <span style="color:${titleTier(t.level).color};font-weight:900">${t.icon} Lv${store.s.level} ${esc(t.name)}</span>`;
  }
}

/** Nhãn danh hiệu trên đầu (mapgame): dòng danh hiệu màu bậc + Lv + tên. */
export function titleLabelHtml(name, level, titleId) {
  const t = titleById(titleId) ?? titleForLevel(level ?? 1);
  const tier = titleTier(t.level);
  return `<span style="display:block;color:${tier.color};font-weight:900;${tier.glow ? `text-shadow:0 0 10px ${tier.color}` : ""}">${t.icon} ${esc(t.name)}</span>` +
    `<span style="display:block">Lv${level ?? 1} · ${esc(name)}</span>`;
}

/** Cộng EXP: online qua xpGain server kẹp trần, offline local. Bán hàng
 *  online server tự cộng trong tx (transact đồng bộ cấp về). */
export async function gainXp(amount, source) {
  const prev = store.s.level;
  if (online.connected) {
    const res = await online.social("xpGain", { source, amount });
    if (!res?.ok) return false;
    store.s.level = Number(res.level ?? store.s.level);
    store.s.xp = Number(res.xp ?? store.s.xp);
  } else {
    store.addXp(amount);
  }
  store.save();
  refreshCash();
  if (store.s.level > prev) {
    const t = titleForLevel(store.s.level);
    toast(`🏅 Lên cấp ${store.s.level}! Danh hiệu: ${t.icon} ${t.name}`, 5200);
    return true;
  }
  return false;
}

/**
 * Nối online như game chính. onWelcome: server là nguồn chân lý tiền/kho
 * (ghi đè local + báo nếu lệch). Trả false nếu không có URL (offline).
 */
let lifecycleInstalled = false;
export function connectOnline(area, hooks = {}) {
  if (!lifecycleInstalled) { lifecycleInstalled = true; online.installLifecycleHooks(); }
  const url = wsUrl();
  online.area = area;
  if (!url) {
    hooks.onStatus?.(false, "Offline — chơi đơn");
    return false;
  }
  online.onStatus = (on, note) => hooks.onStatus?.(on, note);
  online.onSocial = (msg) => hooks.onSocial?.(msg);
  online.onChat = (name, text) => hooks.onChat?.(name, text);
  online.onWelcome = (account) => {
    const localCash = store.s.cash;
    const localStock = store.totalStock();
    const serverStock = Object.values(account.inventory).reduce((a, b) => a + b, 0);
    const diverged = localCash !== account.cash || localStock !== serverStock;
    store.s.cash = account.cash;
    store.s.inventory = { ...account.inventory };
    if (typeof account.level === "number" && account.level >= 1) {
      store.s.level = Math.min(MAX_LEVEL, account.level);
      store.s.xp = Number(account.xp ?? store.s.xp);
      if (account.selectedTitle !== undefined) store.s.selectedTitle = account.selectedTitle;
      if (account.potential) store.s.potential = account.potential;
      if (account.bossKills) store.s.bossKills = account.bossKills;
      if (account.bossBestMs) store.s.bossBestMs = account.bossBestMs;
      if (Array.isArray(account.titleRewards)) {
        store.s.titleRewardsClaimed = [...new Set([...(store.s.titleRewardsClaimed ?? []), ...account.titleRewards])];
      }
    }
    store.save();
    refreshCash();
    if (diverged) {
      toast(`🔄 Đồng bộ server: tiền ${fmt(account.cash)}, kho ${serverStock} món ` +
        `(local trước đó ${fmt(localCash)}/${localStock} món).`, 6000);
    }
    void online.social("guildInfo").then((res) => {
      guildWelfare = Number(res?.welfarePct ?? 0);
    });
    hooks.onWelcome?.(account);
  };
  online.helloProfile = { level: store.s.level, xp: store.s.xp, selectedTitle: store.s.selectedTitle ?? "" };
  online.connect(url, store.s.name, store.s.appearance.gender === "nu" ? 0 : 1, store.s.token);
  return true;
}

/**
 * Giao dịch tiền/kho giống main.ts transact(): online gửi ý định cho
 * server validate (kind buy/sell/gift giữ nguyên, còn lại spend/earn;
 * qty + amount đều dương tuyệt đối), tiền/kho lấy chuẩn server trả;
 * offline áp local qua store.applyTx (không âm tiền/kho).
 */
export async function transact(kind, label, amount, itemId = "", qtyDelta = 0) {
  if (online.connected) {
    const serverKind = ["buy", "sell", "gift"].includes(kind) ? kind
      : amount < 0 ? "spend" : "earn";
    const qty = Math.abs(qtyDelta) || 1;
    const res = await online.tx(serverKind, itemId, qty, Math.abs(amount));
    if (!res.ok) {
      toast(`🚫 Server từ chối giao dịch (${res.reason}). Tiền/kho giữ nguyên.`);
      return false;
    }
    const beforeCash = store.s.cash;
    const prevLevel = store.s.level;
    store.s.cash = res.cash;
    store.s.inventory = { ...res.inventory };
    if (typeof res.level === "number" && res.level >= 1) {
      store.s.level = Math.min(MAX_LEVEL, res.level);
      store.s.xp = Number(res.xp ?? store.s.xp);
    }
    if (kind === "sell") { store.s.today.revenue += amount; store.s.totals.revenue += amount; }
    if (kind === "buy") store.s.today.purchase += -amount;
    if (["rent", "fine", "baoke", "transport"].includes(kind)) store.s.today.operating += -amount;
    store.s.history.unshift({ t: Date.now(), day: store.s.day, kind, label,
      amount: res.cash - beforeCash, itemId: itemId || undefined, qty: qtyDelta || undefined });
    if (store.s.history.length > 200) store.s.history.length = 200;
    store.save();
    refreshCash();
    if (store.s.level > prevLevel) {
      const t = titleForLevel(store.s.level);
      toast(`🏅 Lên cấp ${store.s.level}! Danh hiệu: ${t.icon} ${t.name}`, 5200);
    }
    return true;
  }
  const ok = store.applyTx(kind, label, amount, itemId || undefined, qtyDelta);
  if (ok) refreshCash();
  return ok;
}

/** Kéo số dư chuẩn từ server (sau thưởng xã hội) như main.ts. */
export async function syncCashFromServer() {
  if (!online.connected) return false;
  const res = await online.tx("earn", "", 0, 0);
  if (res.cash >= 0) {
    store.s.cash = res.cash;
    store.s.inventory = { ...res.inventory };
    store.save();
    refreshCash();
    return true;
  }
  return false;
}

/** Chỉ số chiến đấu gửi server (server clamp battleStats.clamped). */
export function myStats() {
  return {
    damage: store.damage, defense: store.defense, health: store.healthMax,
    beauty: store.beauty, intelligence: store.intelligence,
  };
}

export function profileState() {
  return {
    created: store.s.created, name: store.s.name, level: store.s.level, xp: store.s.xp,
    title: myTitle(), selectedTitle: store.s.selectedTitle ?? "",
    cash: store.s.cash, reputation: store.s.reputation,
    beauty: store.beauty, intelligence: store.intelligence,
    healthMax: store.healthMax, damage: store.damage, defense: store.defense,
    inventory: { ...store.s.inventory }, totalStock: store.totalStock(),
    online: online.connected, myId: online.myId, sessionId: online.sessionId,
    playersOnline: online.connected ? online.players.size + 1 : 0,
    guildWelfare,
  };
}
