/**
 * interact-core.js — Player Interaction Pro (client dùng chung).
 *
 * Bảng tương tác khi click/chạm nhân vật người chơi khác + hồ sơ, tặng quà,
 * báo cáo, riêng tư, nhắn tin riêng, emote, cửa hàng/thăm nhà và cửa sổ
 * giao dịch trực tiếp 2 cột. Tự chứa CSS, không phụ thuộc trang chủ:
 * trang host (index qua src/main.ts, khu phố qua common.js/district.js)
 * bơm deps { online, store, fmt, goods, pageHref, area, myStats, onDm,
 * onEmote, onSyncAccount } rồi gọi openPlayer()/handlePush().
 *
 * Contract server (action qua WS social hiện có, online.social):
 *   ixProfile{target} → {profile, options{can*, reasons}}
 *   ixPrivacyGet / ixPrivacySet, ixGift{target,itemId,qty,cash,card,message,txId},
 *   ixGiftHistory, ixEmote{target,kind}, ixInvite{target,kind,area},
 *   ixBlock/ixUnblock{target}, ixReport{target,reason,detail}
 *   ixTradeRequest{target}, ixTradeRespond{tradeId,accept}, ixTradeState,
 *   ixTradeOffer{tradeId,items,cash}, ixTradeLock{tradeId},
 *   ixTradeConfirm{tradeId,txId}, ixTradeCancel{tradeId}, ixTradeHistory
 *   push: ixTradeRequested/ixTradeUpdated/ixTradeCompleted/ixTradeCancelled,
 *         ixGiftReceived, ixEmoteReceived, ixInviteReceived
 * Tái dùng action có sẵn: friendRequest/friendRespond/friendRemove,
 * nbRequest/nbRequestRespond/nbVisit/nbShopBuy, pvpChallenge(+Respond),
 * socChatSend (DM), shpBuy (mua ở cửa hàng), socProfile (hồ sơ mở rộng).
 *
 * Offline / server chưa nối module ix: nói rõ, không giả lập giao dịch/PvP;
 * vẫn mở bảng với dữ liệu presence cuối và các action cũ còn dùng được.
 */

export const IX_EMOTES = [
  ["wave", "👋", "Chào / vẫy tay"], ["bow", "🙇", "Cúi chào"],
  ["handshake", "🤝", "Bắt tay"], ["dance", "💃", "Nhảy"],
  ["laugh", "😂", "Cười"], ["cheer", "🎉", "Cổ vũ"],
];
export const IX_REPORT_REASONS = [
  ["spam", "📣 Spam / quảng cáo"], ["scam", "🎣 Lừa đảo"],
  ["harassment", "😡 Quấy rối"], ["offensive", "🤬 Ngôn từ xúc phạm"],
  ["cheat", "🐛 Gian lận / lợi dụng lỗi"], ["other", "❓ Lý do khác"],
];
export const IX_GIFT_CARDS = [
  ["none", "Không thiệp"], ["hoa", "💐 Thiệp hoa"], ["den-long", "🏮 Thiệp đèn lồng"],
  ["tet", "🧧 Thiệp Tết"], ["sinh-nhat", "🎂 Thiệp sinh nhật"], ["cam-on", "🙏 Thiệp cảm ơn"],
];
const AREA_LABEL = {
  street: "🏘️ Khu phố chính", market: "🧺 Chợ đầu mối", fashion: "👗 Khu thời trang",
  cafe: "☕ Quán cà phê", buidoi: "🐟 Bụi Đời Chợ Cá", pvp: "⚔️ Sân PvP",
  social: "🤝 Xã hội", marketplace: "🏪 Marketplace", neighborhood: "🏡 Khu hàng xóm",
  home: "🏮 Sảnh Mapgame", "pho-co": "🏮 Phố Cổ", "cho-ben-thanh": "🛍️ Chợ Bến Thành",
  "ben-song": "⛵ Bến Sông", "pho-am-thuc": "🍜 Phố Ẩm Thực",
  "khu-chung-cu": "🏢 Khu Chung Cư", "lang-que": "🌾 Làng Quê",
  "pho-di-bo": "🚶 Phố Đi Bộ", "khu-cong-nhan": "🏭 Khu Công Nhân",
  "san-ga": "🚉 Sân Ga", "bien-du-lich": "🏖️ Biển Du Lịch",
};
const DISTRICT_PAGES = ["pho-co", "cho-ben-thanh", "ben-song", "pho-am-thuc",
  "khu-chung-cu", "lang-que", "pho-di-bo", "khu-cong-nhan", "san-ga", "bien-du-lich"];
const STATUS_LABEL = {
  online: ["🟢", "Online"], away: ["🟡", "Vắng mặt"], busy: ["🔴", "Bận"],
  dnd: ["⛔", "Không làm phiền"], invisible: ["👻", "Ẩn thân"],
  trading: ["🔁", "Đang giao dịch"], trade: ["🔁", "Đang giao dịch"],
  pvp: ["⚔️", "Đang PvP"], battle: ["⚔️", "Đang đấu"],
  offline: ["⚪", "Offline"],
};
const REASON_TEXT = {
  target_offline: "Người chơi đang offline", offline: "Đang offline",
  blocked: "Bạn đã chặn người này", blocked_by_target: "Người này đã chặn bạn",
  blocked_me: "Người này đã chặn bạn", target_pvp_disabled: "Người này tắt nhận thách đấu PvP",
  pvp_disabled: "Thách đấu PvP đang tắt", unknown_action: "Server chưa nối tính năng này",
  invalid_target: "Không tìm thấy người chơi", not_found: "Không tìm thấy người chơi",
  too_far: "Ở quá xa — lại gần hơn nhé", busy: "Đang bận", trading: "Đang giao dịch với người khác",
  in_trade: "Đang có giao dịch khác", trade_busy: "Một trong hai đang có giao dịch khác",
  in_pvp: "Đang trong trận PvP", privacy: "Cài đặt riêng tư của họ không cho phép",
  not_friend: "Chỉ dành cho bạn bè", already_friend: "Đã là bạn bè rồi",
  already_neighbor: "Đã là hàng xóm rồi", insufficient_cash: "Không đủ tiền",
  not_enough_cash: "Không đủ tiền", insufficient_item: "Không đủ vật phẩm trong kho",
  not_enough_item: "Không đủ vật phẩm trong kho", expired: "Đã hết hạn",
  cooldown: "Chờ một chút rồi thử lại", self: "Không thể tự tương tác với chính mình",
  empty_offer: "Đề nghị đang trống", not_locked: "Chưa khóa đề nghị",
  trade_not_found: "Giao dịch không còn tồn tại", already_trading: "Đang có giao dịch khác",
  already_friends: "Đã là bạn bè rồi", request_pending: "Đã gửi lời mời, đang chờ trả lời",
  already_neighbors: "Đã là hàng xóm rồi", no_shop: "Người này chưa có cửa hàng",
  self_trading: "Bạn đang có phiên giao dịch khác", self_pvp: "Bạn đang trong trận PvP",
  self_busy: "Bạn đang để trạng thái bận", target_busy: "Người chơi đang bận",
  target_trading: "Người chơi đang giao dịch", target_pvp: "Người chơi đang trong PvP",
  rate_limit: "Thao tác quá nhanh — chờ một chút", empty_gift: "Quà đang trống",
  insufficient_inventory: "Không đủ vật phẩm trong kho",
  gift_daily_limit: "Đã đạt giới hạn tặng quà hôm nay",
  daily_limit: "Đã đạt giới hạn hôm nay", gift_too_large: "Quà vượt trần cho phép",
  chat_disabled: "Chat đang tạm tắt", trade_disabled: "Giao dịch đang tạm tắt",
};

export const escIx = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const txId = () => `ix-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export function reasonText(r) {
  const s = String(r ?? "").trim();
  if (!s) return "lỗi không rõ";
  if (REASON_TEXT[s]) return `${REASON_TEXT[s]} (${s})`;
  return s; // server đã gửi câu tiếng Việt sẵn thì hiện nguyên văn
}
export function areaLabel(area) {
  if (!area) return "—";
  return AREA_LABEL[area] ?? String(area);
}

/**
 * Tìm remote gần điểm click nhất theo đoạn thẳng đầu→chân trên màn hình
 * (nhân vật cao ~2m nên click vào đầu/thân/chân đều trúng, không chỉ tâm).
 * list: [{id, name, head:{x,y}, feet:{x,y}, ...}] tọa độ client px.
 * Trả {item, dist} gần nhất trong radius px, hoặc null.
 */
export function nearestRemoteAt(list, px, py, radius = 48) {
  let best = null;
  for (const item of list ?? []) {
    const a = item.head, b = item.feet;
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - a.x) * dx + (py - a.y) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const dist = Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
    if (dist <= radius && (!best || dist < best.dist)) best = { item, dist };
  }
  return best;
}

/** Chuẩn hóa items từ server: [{itemId|id, qty}] hoặc {itemId: qty}. */
export function normalizeItems(raw) {
  const out = {};
  if (Array.isArray(raw)) {
    for (const it of raw) {
      if (!it) continue;
      const id = String(it.itemId ?? it.id ?? "");
      const qty = Math.max(0, Math.floor(num(it.qty ?? it.count, 0)));
      if (id && qty > 0) out[id] = (out[id] ?? 0) + qty;
    }
  } else if (raw && typeof raw === "object") {
    for (const [id, qty] of Object.entries(raw)) {
      const q = Math.max(0, Math.floor(num(qty, 0)));
      if (id && q > 0) out[id] = q;
    }
  }
  return out;
}
const itemsToArray = (map) => Object.entries(map)
  .filter(([, q]) => q > 0).map(([itemId, qty]) => ({ itemId, qty }));
const sameItems = (a, b) => JSON.stringify(itemsToArray(a).sort((x, y) => x.itemId.localeCompare(y.itemId)))
  === JSON.stringify(itemsToArray(b).sort((x, y) => x.itemId.localeCompare(y.itemId)));

/**
 * Chuẩn hóa trạng thái giao dịch từ nhiều dạng server có thể trả:
 * {trade|state|...} với offers/myOffer/otherOffer/players/a-b, cờ
 * locked/confirmed, expiresAt (ms/s) hoặc expiresInSec.
 */
export function normalizeTrade(raw, myName = "") {
  const t = raw?.trade ?? raw?.state ?? raw ?? {};
  if (!t || typeof t !== "object") return null;
  const id = String(t.tradeId ?? t.id ?? raw?.tradeId ?? raw?.id ?? "");
  const side = (o) => o && typeof o === "object" ? {
    name: String(o.name ?? o.player ?? ""),
    items: normalizeItems(o.items ?? o.offer?.items ?? o.offer),
    cash: Math.max(0, Math.floor(num(o.cash ?? o.offer?.cash, 0))),
    locked: Boolean(o.locked ?? o.lock ?? o.offer?.locked),
    confirmed: Boolean(o.confirmed ?? o.confirm ?? o.offer?.confirmed),
  } : null;
  let mine = side(t.mine ?? t.me ?? t.self);
  let other = side(t.otherOffer ?? t.other ?? t.partner ?? t.them);
  // Dạng view chính thức: myOffer/peerOffer là map items, tiền/cờ tách riêng.
  if (!mine && (t.myOffer !== undefined || t.myCash !== undefined)) {
    mine = { name: myName, items: normalizeItems(t.myOffer),
      cash: Math.max(0, Math.floor(num(t.myCash, 0))),
      locked: Boolean(t.myLock), confirmed: Boolean(t.myConfirm) };
  }
  if (!other && (t.peerOffer !== undefined || t.peerCash !== undefined || t.peer)) {
    other = { name: String(t.peer ?? ""), items: normalizeItems(t.peerOffer),
      cash: Math.max(0, Math.floor(num(t.peerCash, 0))),
      locked: Boolean(t.peerLock), confirmed: Boolean(t.peerConfirm) };
  }
  if ((!mine || !other) && t.offers && typeof t.offers === "object" && !Array.isArray(t.offers)) {
    for (const [name, offer] of Object.entries(t.offers)) {
      const s = side({ name, ...(offer && typeof offer === "object" ? offer : {}) });
      if (name === myName) mine = s; else other = s;
    }
  }
  if ((!mine || !other) && Array.isArray(t.players)) {
    for (const p of t.players) {
      const s = side(p);
      if (!s) continue;
      if (s.name === myName || p.me || p.isMe) mine = s; else other = s;
    }
  }
  if (!mine && t.a) { const a = side(t.a), b = side(t.b); if (a?.name === myName) { mine = a; other = b; } else { mine = b; other = a; } }
  if (!mine) mine = { name: myName, items: {}, cash: 0, locked: false, confirmed: false };
  if (!other) {
    const partner = String(t.peer ?? t.partner ?? t.otherName ??
      (t.from && t.from !== myName ? t.from : t.to) ?? raw?.from ?? "");
    other = { name: partner === myName ? "" : partner, items: {}, cash: 0, locked: false, confirmed: false };
  }
  // Cờ khóa/xác nhận có thể nằm ở cấp trade (myLocked/otherConfirmed...)
  mine.locked = mine.locked || Boolean(t.myLocked ?? t.lockedMe);
  mine.confirmed = mine.confirmed || Boolean(t.myConfirmed ?? t.confirmedMe);
  other.locked = other.locked || Boolean(t.otherLocked ?? t.lockedOther);
  other.confirmed = other.confirmed || Boolean(t.otherConfirmed ?? t.confirmedOther);
  let expiresAt = num(t.expiresAt ?? t.deadline ?? t.expireAt, 0);
  if (expiresAt > 0 && expiresAt < 1e12) expiresAt *= 1000; // giây → ms
  const expiresInSec = num(t.expiresInSec ?? t.remainSec ?? t.timeoutSec, 0);
  if (!expiresAt && expiresInSec > 0) expiresAt = Date.now() + expiresInSec * 1000;
  return {
    id, mine, other,
    partner: other.name || String(t.peer ?? t.partner ?? ""),
    status: String(t.status ?? t.phase ?? "open"),
    expiresAt, raw: t,
  };
}

// ---------------- CSS tự chứa ----------------
const CSS = `
#ix-root{position:fixed;inset:0;z-index:54;pointer-events:none;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#3a2a1c}
#ix-root *{box-sizing:border-box}
.ix-panel{position:absolute;pointer-events:auto;width:min(348px,calc(100vw - 16px));max-height:min(82dvh,640px);overflow-y:auto;background:#fff8ee;border:2px solid #f0dcc0;border-radius:18px;box-shadow:0 14px 40px rgba(0,0,0,.45);animation:ix-pop .18s ease-out}
@keyframes ix-pop{from{opacity:0;transform:translateY(8px) scale(.97)}to{opacity:1;transform:none}}
.ix-head{display:flex;gap:10px;align-items:center;padding:12px 12px 8px;cursor:grab;touch-action:none;user-select:none}
.ix-head:active{cursor:grabbing}
.ix-avatar{width:54px;height:54px;flex:0 0 auto;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:30px;border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.3);position:relative}
.ix-avatar .ix-dot{position:absolute;right:0;bottom:1px;width:14px;height:14px;border-radius:50%;border:2px solid #fff;background:#adb5bd}
.ix-name{font-size:17px;font-weight:900;line-height:1.15;word-break:break-word}
.ix-sub{font-size:12px;opacity:.78;line-height:1.45}
.ix-x{margin-left:auto;flex:0 0 auto;width:34px;height:34px;border-radius:50%;background:#f3e6d2;color:#6b4a26;font-weight:900;font-size:15px;border:none;cursor:pointer}
.ix-badges{display:flex;gap:5px;flex-wrap:wrap;padding:0 12px 4px}
.ix-badge{font-size:11px;font-weight:800;padding:3px 9px;border-radius:11px;background:#f3e6d2;color:#6b4a26}
.ix-badge.good{background:#d3f9d8;color:#1e6b34}.ix-badge.bad{background:#ffe3e3;color:#a61e1e}
.ix-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:6px 12px}
.ix-stat{background:rgba(255,255,255,.7);border:1.5px solid #f0dcc0;border-radius:11px;padding:6px 4px;text-align:center;font-size:11px}
.ix-stat b{display:block;font-size:14.5px;color:#e8572a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ix-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px;padding:8px 12px 4px}
.ix-btn{pointer-events:auto;border:2px solid #f0dcc0;background:#fff;color:#5a3a14;font-weight:800;font-size:12.5px;padding:8px 5px;border-radius:13px;cursor:pointer;line-height:1.25}
.ix-btn small{display:block;font-weight:600;font-size:10.5px;opacity:.75;margin-top:2px}
.ix-btn:active{transform:scale(.97)}
.ix-btn.primary{background:linear-gradient(180deg,#ff8a3d,#e8572a);color:#fff;border-color:#e8572a}
.ix-btn.teal{background:linear-gradient(180deg,#2fc4b2,#15917f);color:#fff;border-color:#15917f}
.ix-btn.danger{color:#c92a2a;border-color:#ffc9c9}
.ix-btn:disabled{opacity:.45;cursor:not-allowed;transform:none}
.ix-btn.ix-busy{opacity:.65;pointer-events:none}
.ix-emotes{display:flex;gap:6px;flex-wrap:wrap;padding:4px 12px 2px}
.ix-emotes button{flex:1 1 30%;border:2px solid #f0dcc0;background:#fff;border-radius:12px;padding:8px 2px;font-weight:800;font-size:12px;color:#5a3a14;cursor:pointer}
.ix-note{margin:8px 12px;padding:9px 11px;border-radius:12px;background:#fff3d6;border:1.5px solid #ffd8a8;font-size:12.5px;line-height:1.5}
.ix-note.err{background:#ffe3e3;border-color:#ffc9c9}
.ix-foot{display:flex;gap:12px;justify-content:center;padding:8px 12px calc(12px + env(safe-area-inset-bottom))}
.ix-foot button{background:none;border:none;color:#1a9e8f;font-weight:800;font-size:12.5px;cursor:pointer;padding:4px}
.ix-loading{padding:22px 16px;text-align:center;font-weight:700}
.ix-spin{display:inline-block;width:22px;height:22px;border:3px solid #f0dcc0;border-top-color:#e8572a;border-radius:50%;animation:ix-rot .7s linear infinite;vertical-align:-6px;margin-right:8px}
@keyframes ix-rot{to{transform:rotate(360deg)}}
.ix-modal-wrap{position:absolute;inset:0;pointer-events:auto;background:rgba(30,18,8,.5);display:flex;align-items:flex-end;justify-content:center;animation:ix-fade .15s ease-out}
@keyframes ix-fade{from{opacity:0}to{opacity:1}}
.ix-modal{background:#fff8ee;width:min(560px,100vw);max-height:90dvh;overflow-y:auto;border-radius:20px 20px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom));box-shadow:0 -8px 36px rgba(0,0,0,.45);animation:ix-pop .18s ease-out}
@media(min-width:700px){.ix-modal-wrap{align-items:center;padding:16px}.ix-modal{border-radius:20px;max-height:88dvh}}
.ix-modal h3{color:#e8572a;font-size:18px;margin:0 0 10px;padding-right:36px}
.ix-modal .ix-x{position:absolute;top:12px;right:12px}
.ix-modal-rel{position:relative}
.ix-field{margin:10px 0}.ix-field label{display:block;font-weight:800;font-size:12.5px;margin-bottom:5px}
.ix-field input,.ix-field select,.ix-field textarea{width:100%;padding:10px;border-radius:11px;border:2px solid #e5d5bd;background:#fff;color:#3a2a1c;font:inherit}
.ix-row{display:flex;gap:8px;align-items:center}.ix-row>*{min-width:0}
.ix-grow{flex:1}
.ix-list{display:flex;flex-direction:column;gap:7px;margin:8px 0}
.ix-item{display:flex;gap:9px;align-items:center;background:rgba(255,255,255,.72);border:1.5px solid #f0dcc0;border-radius:13px;padding:8px 10px;font-size:13px}
.ix-item .ix-emo{font-size:24px;flex:0 0 auto}
.ix-muted{opacity:.72;font-size:12.5px;line-height:1.5}
.ix-empty{padding:18px;text-align:center;opacity:.75;font-weight:700}
.ix-qty{display:inline-flex;align-items:center;gap:4px}
.ix-qty button{width:28px;height:28px;border-radius:50%;border:2px solid #f0dcc0;background:#fff;font-weight:900;color:#6b4a26;cursor:pointer}
.ix-qty b{min-width:26px;text-align:center}
.ix-trade-cols{display:grid;grid-template-columns:1fr 1fr;gap:10px}
@media(max-width:560px){.ix-trade-cols{grid-template-columns:1fr}}
.ix-col{border:2px solid #f0dcc0;border-radius:15px;padding:10px;background:rgba(255,255,255,.6)}
.ix-col h4{margin:0 0 7px;font-size:14px;word-break:break-word}
.ix-col.locked{border-color:#51cf66;background:#ebfbee}
.ix-col.confirmed{border-color:#1a9e8f;background:#e6fcf5}
.ix-total{font-weight:900;color:#e8572a;margin-top:7px;font-size:13.5px}
.ix-warn{margin:9px 0;padding:9px 11px;border-radius:12px;background:#fff3d6;border:1.5px solid #ffd8a8;font-weight:700;font-size:13px;line-height:1.5}
.ix-popups{position:absolute;top:calc(64px + env(safe-area-inset-top));right:10px;display:flex;flex-direction:column;gap:8px;width:min(340px,calc(100vw - 20px));pointer-events:none}
.ix-popup{pointer-events:auto;background:#fff8ee;border:2px solid #ffb347;border-radius:16px;padding:12px;box-shadow:0 12px 32px rgba(0,0,0,.45);animation:ix-slide .22s ease-out;font-size:13.5px;line-height:1.5}
@keyframes ix-slide{from{opacity:0;transform:translateX(24px)}to{opacity:1;transform:none}}
.ix-popup b{font-size:14.5px}
.ix-popup .ix-row{margin-top:9px}
.ix-popup .ix-btn{flex:1;padding:9px 4px}
.ix-toast{position:absolute;left:50%;bottom:calc(104px + env(safe-area-inset-bottom));transform:translateX(-50%);pointer-events:none;background:rgba(40,24,10,.94);color:#ffe9d2;font-weight:700;padding:11px 18px;border-radius:18px;max-width:92vw;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.4);display:none;font-size:13.5px;line-height:1.45}
.ix-dm-log{max-height:240px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;margin:8px 0;padding:4px}
.ix-dm-msg{max-width:82%;padding:8px 11px;border-radius:15px;background:#fff;border:1.5px solid #f0dcc0;font-size:13.5px;line-height:1.45;word-break:break-word}
.ix-dm-msg.me{align-self:flex-end;background:#ffe8d6;border-color:#ffc9a3}
.ix-radio{display:flex;gap:8px;align-items:center;background:rgba(255,255,255,.72);border:1.5px solid #f0dcc0;border-radius:12px;padding:10px;margin:6px 0;font-weight:700;cursor:pointer}
.ix-check{display:flex;gap:9px;align-items:center;justify-content:space-between;background:rgba(255,255,255,.72);border:1.5px solid #f0dcc0;border-radius:12px;padding:9px 11px;margin:6px 0;font-weight:700;font-size:13px}
.ix-check select{padding:7px;border-radius:9px;border:2px solid #e5d5bd;background:#fff;font:inherit}
.ix-check input[type=checkbox]{width:22px;height:22px;accent-color:#e8572a}
@media(max-width:640px){
  .ix-panel{left:8px!important;right:8px;top:auto!important;bottom:calc(8px + env(safe-area-inset-bottom));width:auto;max-height:72dvh}
  .ix-popups{top:auto;bottom:calc(150px + env(safe-area-inset-bottom));right:8px;left:8px;width:auto}
}
@media(prefers-reduced-motion:reduce){.ix-panel,.ix-modal,.ix-popup,.ix-modal-wrap{animation-duration:.01s}}
`;

// ---------------- Khởi tạo + bảng tương tác ----------------
let singleton = null;

export function initInteract(deps = {}) {
  if (singleton) { singleton.setHooks(deps); return singleton; }
  const online = deps.online;
  if (!online) throw new Error("initInteract cần deps.online");
  const store = deps.store ?? null;
  const goods = deps.goods ?? {};
  const fmt = deps.fmt ?? ((n) => `${Math.round(num(n)).toLocaleString("vi-VN")}đ`);
  const hooks = { ...deps };
  const myName = () => String(store?.s?.name ?? hooks.myName ?? "");
  const goodOf = (id) => goods[id] ?? { id, name: id, emoji: "🧺", price: 0, cost: 0 };
  const valueOf = (items, cash) => cash + Object.entries(items)
    .reduce((sum, [id, q]) => sum + (goodOf(id).price || goodOf(id).cost || 0) * q, 0);

  if (!document.getElementById("ix-style")) {
    const style = document.createElement("style");
    style.id = "ix-style";
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  const root = document.createElement("div");
  root.id = "ix-root";
  root.innerHTML = `<div class="ix-popups" id="ix-popups"></div><div class="ix-toast" id="ix-toast"></div>`;
  document.body.appendChild(root);

  const S = {
    panel: null,        // {target, presence, profile, options, loading, error, ixMissing, anchor, emoteOpen}
    modal: null,        // {kind, target, ...}
    trade: null,        // {state, draft:{items,cash}, dirty, warn, pollTimer, tickTimer, confirmTxId, waiting}
    dmHistory: new Map(),
    presenceCache: new Map(),
    lastProfileRefresh: 0,
  };
  let toastTimer = 0;
  function toast(text, ms = 4200) {
    const el = root.querySelector("#ix-toast");
    el.textContent = text;
    el.style.display = "block";
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { el.style.display = "none"; }, ms);
  }

  async function act(action, payload = {}, { quiet = false } = {}) {
    if (!online.connected) {
      if (!quiet) toast("📴 Chưa nối server — tính năng này cần online, không giả lập kết quả.");
      return null;
    }
    let res = null;
    try { res = await online.social(action, payload); } catch { res = null; }
    if (!res) { if (!quiet) toast("⏳ Server không trả lời, thử lại nhé."); return null; }
    if (res.ok === false && !quiet) toast(`🚫 ${reasonText(res.reason)}`);
    return res;
  }
  const ok = (res) => Boolean(res) && res.ok !== false;

  async function syncAccount() {
    try {
      if (hooks.onSyncAccount) { await hooks.onSyncAccount(); return; }
      if (online.connected && typeof online.tx === "function" && store) {
        const res = await online.tx("earn", "", 0, 0);
        if (res && res.cash >= 0) {
          store.s.cash = res.cash;
          store.s.inventory = { ...res.inventory };
          store.save?.();
        }
      }
    } catch { /* tiền/kho sẽ đồng bộ ở lần welcome/tx kế tiếp */ }
  }

  // ---------- Bảng tương tác ----------
  function panelEl() { return root.querySelector(".ix-panel"); }
  function closePanel() {
    S.panel = null;
    panelEl()?.remove();
  }
  function avatarHtml(profile, presence) {
    const char = profile?.char ?? presence?.char;
    const face = char === 0 ? "👩" : char === 1 ? "👨" : "🧑";
    const name = profile?.name ?? presence?.name ?? "?";
    let h = 0;
    for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const hues = [[255, 183, 71], [76, 201, 184], [255, 135, 135], [151, 117, 250], [105, 219, 124]];
    const [r, g, b] = hues[h % hues.length];
    const onlineNow = profile ? profile.online !== false && profile.status !== "offline"
      : Boolean(presence);
    return `<div class="ix-avatar" style="background:linear-gradient(145deg,rgb(${r},${g},${b}),#fff3d6)">${face}` +
      `<span class="ix-dot" style="background:${onlineNow ? "#37b24d" : "#adb5bd"}"></span></div>`;
  }
  function titleText(profile, presence) {
    const viaHost = hooks.titleLabel?.(profile ?? presence ?? {});
    if (viaHost) return String(viaHost);
    if (profile?.titleText && profile.titleText !== profile.title) return String(profile.titleText);
    const t = profile?.title ?? presence?.title;
    if (!t) return "";
    if (typeof t === "string") return t;
    return `${t.icon ?? ""} ${t.name ?? ""}`.trim();
  }
  function optionState(key) {
    // options{canFriend...} + reasons{canFriend|friend: "..."}; thiếu options
    // (server chưa nối ix) thì action cũ vẫn bật, action ix-only tắt có lý do.
    const p = S.panel;
    const opts = p?.options ?? {};
    const reasons = opts.reasons ?? p?.profile?.reasons ?? {};
    const short = key.replace(/^can/, "").toLowerCase();
    const reason = typeof reasons === "object" && !Array.isArray(reasons)
      ? (reasons[key] ?? reasons[short] ?? "") : "";
    if (key in opts) return { enabled: Boolean(opts[key]),
      reason: opts[key] ? "" : (REASON_TEXT[reason] ?? String(reason || "")) };
    const ixOnly = ["canTrade", "canGift", "canEmote"].includes(key);
    if (p?.ixMissing && ixOnly) return { enabled: false, reason: "Server chưa nối module tương tác" };
    if (!online.connected) return { enabled: false, reason: "Cần online" };
    return { enabled: true, reason: "" };
  }

  function renderPanel() {
    const p = S.panel;
    if (!p) return;
    let el = panelEl();
    if (!el) {
      el = document.createElement("div");
      el.className = "ix-panel";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "Bảng tương tác người chơi");
      root.appendChild(el);
      positionPanel(el, p.anchor);
    }
    const prof = p.profile;
    const pres = p.presence ?? {};
    const name = prof?.name ?? pres.name ?? p.target;
    const level = (prof?.level ?? pres.level) || null; // 0 = hồ sơ bị privacy đóng
    const title = titleText(prof, pres);
    const statusKey = String(prof?.status ?? (prof?.online === false ? "offline" : "online")).toLowerCase();
    const [statusIcon, statusLabel] = STATUS_LABEL[statusKey] ?? ["🟢", prof?.status ?? "Online"];
    const area = prof?.area ?? pres.area;
    const shop = prof?.shop;
    const shopName = !shop ? "" : typeof shop === "string" ? shop
      : shop === true ? "Có cửa hàng" : (shop.name ?? "Cửa hàng");
    const badges = [
      prof?.isFriend ? `<span class="ix-badge good">👥 Bạn bè</span>` : "",
      prof?.isNeighbor ? `<span class="ix-badge good">🏡 Hàng xóm</span>` : "",
      prof?.blockedByMe ? `<span class="ix-badge bad">🚫 Bạn đã chặn</span>` : "",
      prof?.blockedMe ? `<span class="ix-badge bad">🚫 Họ đã chặn bạn</span>` : "",
      shopName ? `<span class="ix-badge">🏪 ${escIx(shopName)}</span>` : "",
    ].join("");
    const btn = (actName, label, optKey, cls = "") => {
      const st = optKey ? optionState(optKey) : { enabled: online.connected, reason: online.connected ? "" : "Cần online" };
      return `<button class="ix-btn ${cls}" data-ix-act="${actName}" ${st.enabled ? "" : "disabled"}` +
        `${st.reason ? ` title="${escIx(st.reason)}"` : ""}>${label}` +
        `${!st.enabled && st.reason ? `<small>${escIx(st.reason)}</small>` : ""}</button>`;
    };
    let body = "";
    if (p.loading) {
      body = `<div class="ix-loading"><span class="ix-spin"></span>Đang tải hồ sơ ${escIx(name)}…</div>`;
    } else {
      if (!online.connected) {
        body += `<div class="ix-note">📴 <b>Đang offline.</b> Đây là dữ liệu presence cuối cùng thấy được. ` +
          `Kết bạn, giao dịch, PvP, tặng quà… cần nối server — game không giả lập các tính năng này.</div>`;
      } else if (p.error) {
        body += `<div class="ix-note err">⚠️ ${escIx(p.error)} ` +
          `<button class="ix-btn" data-ix-act="retry" style="padding:4px 12px;margin-left:6px">Thử lại</button></div>`;
      } else if (p.ixMissing) {
        body += `<div class="ix-note">ℹ️ Server hiện tại chưa nối module tương tác mới (ixProfile). ` +
          `Vẫn dùng được kết bạn/hàng xóm/PvP/nhắn tin/cửa hàng bằng action cũ; giao dịch trực tiếp, tặng quà, emote chờ server.</div>`;
      }
      body += `<div class="ix-stats">
        <div class="ix-stat"><b>${level ?? "—"}</b>Cấp</div>
        <div class="ix-stat"><b>${prof?.friendliness ?? "—"}</b>Thân thiết</div>
        <div class="ix-stat"><b>${prof?.reputation ?? "—"}</b>Danh tiếng</div>
      </div>`;
      if (badges) body += `<div class="ix-badges">${badges}</div>`;
      body += `<div class="ix-grid">
        ${prof?.isFriend
          ? btn("friend-remove", "💔 Hủy kết bạn", null)
          : btn("friend", "👥 Kết bạn", "canFriend", "primary")}
        ${prof?.isNeighbor
          ? `<button class="ix-btn" disabled title="Đã là hàng xóm">🏡 Hàng xóm ✓<small>Đã là hàng xóm</small></button>`
          : btn("neighbor", "🏡 Thêm hàng xóm", "canNeighbor")}
        ${btn("pvp", "⚔️ Thách đấu PvP", "canPvp")}
        ${btn("trade", "🔁 Giao dịch", "canTrade", "teal")}
        ${btn("shop", shopName ? "🛒 Mua đồ / Cửa hàng" : "🛒 Xem cửa hàng", "canShop")}
        ${btn("gift", "🎁 Tặng quà", "canGift")}
        ${btn("dm", "💬 Nhắn tin", "canDm")}
        ${btn("emote", "😄 Emote", "canEmote")}
        ${btn("profile", "🧾 Xem hồ sơ", null)}
        ${btn("visit", "🏠 Thăm nhà", "canVisit")}
        ${btn("invite", "📍 Mời tới khu này", null)}
        ${btn("invite-shop", "🏪 Mời vào shop", null)}
        ${prof?.blockedByMe
          ? btn("unblock", "✅ Bỏ chặn", null)
          : btn("block", "🚫 Chặn", null, "danger")}
        ${btn("report", "🚩 Báo cáo", null, "danger")}
      </div>`;
      if (p.emoteOpen) {
        body += `<div class="ix-emotes">${IX_EMOTES.map(([kind, icon, label]) =>
          `<button data-ix-emote="${kind}">${icon} ${label}</button>`).join("")}</div>`;
      }
      body += `<div class="ix-foot">
        <button data-ix-act="privacy">🔒 Riêng tư của tôi</button>
        <button data-ix-act="trade-history">🔁 Lịch sử giao dịch</button>
        <button data-ix-act="gift-history">🎁 Lịch sử quà</button>
      </div>`;
    }
    el.innerHTML = `
      <div class="ix-head" data-ix-drag>
        ${avatarHtml(prof, pres)}
        <div class="ix-grow">
          <div class="ix-name">${escIx(name)}</div>
          <div class="ix-sub">${level ? `⭐ Lv${level}` : ""}${title ? ` · ${escIx(title)}` : ""}` +
          `${prof?.id ? `<br>ID: ${escIx(prof.id)}` : ""}` +
          `<br>${statusIcon} ${escIx(statusLabel)}${area ? ` · ${escIx(areaLabel(area))}` : ""}</div>
        </div>
        <button class="ix-x" data-ix-act="close" aria-label="Đóng">✕</button>
      </div>${body}`;
    if (p.emoteOpen) {
      el.querySelector(".ix-emotes")?.scrollIntoView({ block: "nearest" });
    }
  }

  function positionPanel(el, anchor) {
    // Neo cạnh điểm click để không che nhân vật; mobile CSS ép panel dưới.
    const w = Math.min(348, window.innerWidth - 16);
    const ax = anchor?.x ?? window.innerWidth / 2;
    const ay = anchor?.y ?? window.innerHeight / 2;
    let left = ax + 18;
    if (left + w > window.innerWidth - 8) left = ax - w - 18;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(8, Math.min(ay - 70, window.innerHeight - 240))}px`;
    // Sau khi render mới biết chiều cao thật: kẹp lại trong màn hình.
    requestAnimationFrame(() => {
      if (!el.isConnected) return;
      const h = el.offsetHeight;
      const top = Math.max(8, Math.min(ay - 70, window.innerHeight - h - 8));
      el.style.top = `${top}px`;
    });
  }

  async function refreshProfile() {
    const p = S.panel;
    if (!p || !online.connected) { renderPanel(); return; }
    const res = await act("ixProfile", { target: p.target }, { quiet: true });
    if (S.panel !== p) return; // đã đóng/mở người khác trong lúc chờ
    p.loading = false;
    if (ok(res) && (res.profile || res.options)) {
      p.profile = res.profile ?? p.profile;
      p.options = res.options ?? {};
      p.ixMissing = false;
      p.error = "";
      if (p.profile?.name) p.target = p.profile.name;
    } else if (res?.reason === "unknown_action") {
      p.ixMissing = true;
      p.error = "";
      // Bổ sung hồ sơ bằng socProfile cũ nếu có (không giả dữ liệu).
      const soc = await act("socProfile", { target: p.target }, { quiet: true });
      if (S.panel === p && ok(soc) && soc.profile) {
        p.profile = { ...(p.profile ?? {}), ...soc.profile,
          online: soc.profile.presence !== "offline", status: soc.profile.presence };
      }
    } else if (!res) {
      p.error = "Server không trả lời khi tải hồ sơ.";
    } else {
      p.error = `Không tải được hồ sơ: ${reasonText(res.reason)}`;
    }
    renderPanel();
  }

  function openPlayer(target, anchor = null, presence = null) {
    const name = String(target?.name ?? target ?? "").trim();
    if (!name) return;
    if (name === myName()) { toast("🧍 Đây là nhân vật của bạn."); return; }
    if (presence) S.presenceCache.set(name, { ...presence, name, at: Date.now() });
    const cached = S.presenceCache.get(name) ?? null;
    S.panel = {
      target: name, anchor, presence: cached,
      profile: null, options: null, loading: online.connected,
      error: "", ixMissing: false, emoteOpen: false,
    };
    panelEl()?.remove();
    renderPanel();
    if (online.connected) void refreshProfile();
  }

  // ---------- Modal dùng chung ----------
  function openModal(kind, title, bodyHtml, extra = {}) {
    closeModal();
    S.modal = { kind, ...extra };
    const wrap = document.createElement("div");
    wrap.className = "ix-modal-wrap";
    wrap.innerHTML = `<div class="ix-modal ix-modal-rel" role="dialog" aria-label="${escIx(title)}">
      <button class="ix-x" data-ix-modal-close aria-label="Đóng">✕</button>
      <h3>${title}</h3><div class="ix-modal-body">${bodyHtml}</div></div>`;
    wrap.addEventListener("pointerdown", (e) => { if (e.target === wrap) closeModal(); });
    root.appendChild(wrap);
    return wrap.querySelector(".ix-modal-body");
  }
  function closeModal() {
    S.modal = null;
    root.querySelector(".ix-modal-wrap")?.remove();
  }
  function confirmModal(title, bodyHtml, okLabel = "Đồng ý") {
    return new Promise((resolve) => {
      const body = openModal("confirm", title,
        `<div style="line-height:1.55">${bodyHtml}</div>
         <div class="ix-row" style="margin-top:14px">
           <button class="ix-btn ix-grow" data-ix-confirm="0">Hủy</button>
           <button class="ix-btn primary ix-grow" data-ix-confirm="1">${escIx(okLabel)}</button>
         </div>`);
      body.querySelectorAll("[data-ix-confirm]").forEach((b) => {
        b.addEventListener("click", () => { closeModal(); resolve(b.dataset.ixConfirm === "1"); });
      });
    });
  }
  const loadingHtml = (text = "Đang tải…") =>
    `<div class="ix-loading"><span class="ix-spin"></span>${escIx(text)}</div>`;
  const errorHtml = (text) =>
    `<div class="ix-note err">⚠️ ${escIx(text)}</div>
     <div class="ix-row"><button class="ix-btn ix-grow" data-ix-modal-close>Đóng</button></div>`;

  // ---------- Hồ sơ ----------
  async function openProfile(target) {
    const p = S.panel;
    const prof = p?.profile ?? {};
    const pres = p?.presence ?? {};
    const rows = [
      ["Tên", prof.name ?? pres.name ?? target],
      ["ID", prof.id ?? "—"],
      ["Cấp", prof.level ?? pres.level ?? "—"],
      ["Danh hiệu", titleText(prof, pres) || "—"],
      ["Trạng thái", `${(STATUS_LABEL[String(prof.status ?? "online").toLowerCase()] ?? ["", prof.status ?? "Online"]).join(" ")}`],
      ["Khu vực", areaLabel(prof.area ?? pres.area)],
      ["Thân thiết với bạn", prof.friendliness ?? "—"],
      ["Danh tiếng", prof.reputation ?? "—"],
      ["Cửa hàng", prof.shop ? (typeof prof.shop === "object" ? (prof.shop.name ?? "Có cửa hàng") : String(prof.shop)) : "Chưa có / không hiện"],
      ["Quan hệ", [prof.isFriend ? "👥 Bạn bè" : "", prof.isNeighbor ? "🏡 Hàng xóm" : "",
        prof.blockedByMe ? "🚫 Bạn đã chặn" : "", prof.blockedMe ? "🚫 Họ đã chặn bạn" : ""]
        .filter(Boolean).join(" · ") || "Người lạ"],
    ];
    const body = openModal("profile", `🧾 Hồ sơ ${escIx(target)}`,
      `<div class="ix-row" style="margin-bottom:8px">${avatarHtml(prof, pres)}
         <div class="ix-grow"><div class="ix-name">${escIx(prof.name ?? target)}</div>
         <div class="ix-muted">${escIx(titleText(prof, pres))}</div></div></div>
       <div class="ix-list">${rows.map(([k, v]) =>
         `<div class="ix-item"><span class="ix-grow"><b>${escIx(k)}</b></span><span>${escIx(v)}</span></div>`).join("")}</div>
       <div id="ix-profile-extra">${online.connected ? loadingHtml("Đang tải thêm hồ sơ xã hội…") : ""}</div>
       <div class="ix-row" style="margin-top:10px">
         <button class="ix-btn ix-grow" data-ix-act="privacy">🔒 Riêng tư của tôi</button>
         <button class="ix-btn primary ix-grow" data-ix-modal-close>Đóng</button>
       </div>`, { target });
    if (!online.connected) return;
    const soc = await act("socProfile", { target }, { quiet: true });
    const extra = body.querySelector("#ix-profile-extra");
    if (!extra || S.modal?.kind !== "profile") return;
    if (ok(soc) && soc.profile) {
      const sp = soc.profile;
      const bits = [
        sp.bio ? `📝 ${escIx(sp.bio)}` : "",
        sp.guild ? `🏮 Bang: ${escIx(sp.guild)}` : "",
        sp.couple ? `💕 Cặp đôi: ${escIx(sp.couple)}` : "",
        sp.friends !== undefined ? `👥 Bạn bè: ${sp.friends}` : "",
        sp.battleWins !== undefined ? `🥊 Thắng battle: ${sp.battleWins} · KO: ${sp.battleKOs ?? 0}` : "",
        soc.relation !== undefined ? `💞 Điểm thân thiết: ${soc.relation}` : "",
      ].filter(Boolean);
      extra.innerHTML = bits.length
        ? `<div class="ix-list">${bits.map((b) => `<div class="ix-item">${b}</div>`).join("")}</div>`
        : `<div class="ix-empty">Chưa có thông tin xã hội thêm.</div>`;
    } else {
      extra.innerHTML = `<div class="ix-empty">Không tải thêm được hồ sơ xã hội${soc?.reason ? ` (${escIx(reasonText(soc.reason))})` : ""}.</div>`;
    }
  }

  // ---------- Tặng quà + lịch sử quà ----------
  function giftHistoryHtml(list) {
    if (!Array.isArray(list) || !list.length) return `<div class="ix-empty">Chưa có lịch sử quà tặng.</div>`;
    return `<div class="ix-list">${list.slice(0, 30).map((g) => {
      const item = g.itemId ? `${goodOf(g.itemId).emoji} ${escIx(goodOf(g.itemId).name)} ×${g.qty ?? 1}` : "";
      const cash = g.cash ? `💰 ${fmt(g.cash)}` : "";
      const when = g.ts || g.at || g.time
        ? new Date(num(g.ts ?? g.at ?? g.time) < 1e12 ? num(g.ts ?? g.at ?? g.time) * 1000 : num(g.ts ?? g.at ?? g.time)).toLocaleString("vi-VN") : "";
      return `<div class="ix-item"><span class="ix-emo">🎁</span><span class="ix-grow">
        <b>${g.direction === "sent" ? "📤 Bạn gửi" : g.direction === "received" ? "📥 Bạn nhận" : ""}
        ${escIx(g.from ?? "?")} → ${escIx(g.to ?? g.target ?? "?")}</b><br>
        <span class="ix-muted">${[item, cash, g.card && g.card !== "none" ? `thiệp ${escIx(g.card)}` : "",
          g.message ? `“${escIx(g.message)}”` : "", when].filter(Boolean).join(" · ")}</span></span></div>`;
    }).join("")}</div>`;
  }
  async function loadGiftHistoryInto(el) {
    if (!el) return;
    if (!online.connected) { el.innerHTML = `<div class="ix-empty">📴 Lịch sử quà cần online.</div>`; return; }
    el.innerHTML = loadingHtml("Đang tải lịch sử quà…");
    const res = await act("ixGiftHistory", {}, { quiet: true });
    if (!el.isConnected) return;
    el.innerHTML = ok(res)
      ? giftHistoryHtml(res.history ?? res.gifts ?? res.list ?? [])
      : `<div class="ix-empty">⚠️ Không tải được lịch sử quà${res?.reason ? `: ${escIx(reasonText(res.reason))}` : ""}.</div>`;
  }
  function openGift(target) {
    const inv = store?.s?.inventory ?? {};
    const owned = Object.entries(inv).filter(([, q]) => q > 0);
    const body = openModal("gift", `🎁 Tặng quà cho ${escIx(target)}`, `
      <div class="ix-field"><label>Vật phẩm trong kho của bạn</label>
        <select id="ix-gift-item">
          <option value="">— Không tặng vật phẩm —</option>
          ${owned.map(([id, q]) => `<option value="${escIx(id)}">${goodOf(id).emoji} ${escIx(goodOf(id).name)} (có ${q})</option>`).join("")}
        </select>
        ${owned.length ? "" : `<div class="ix-muted">Kho đang trống — bạn vẫn tặng tiền/thiệp được.</div>`}
      </div>
      <div class="ix-row">
        <div class="ix-field ix-grow"><label>Số lượng</label><input id="ix-gift-qty" type="number" min="1" value="1" inputmode="numeric"></div>
        <div class="ix-field ix-grow"><label>Tiền kèm theo, tối đa 1tr (bạn có ${fmt(store?.s?.cash ?? 0)})</label>
          <input id="ix-gift-cash" type="number" min="0" step="1000" value="0" inputmode="numeric"></div>
      </div>
      <div class="ix-field"><label>Thiệp</label>
        <select id="ix-gift-card">${IX_GIFT_CARDS.map(([id, label]) =>
          `<option value="${id}">${label}</option>`).join("")}</select></div>
      <div class="ix-field"><label>Lời chúc</label>
        <textarea id="ix-gift-msg" rows="3" maxlength="200" placeholder="Chúc buôn may bán đắt nhé! 🎉"></textarea></div>
      <div class="ix-row">
        <button class="ix-btn ix-grow" data-ix-modal-close>Hủy</button>
        <button class="ix-btn primary ix-grow" id="ix-gift-send">🎁 Gửi quà</button>
      </div>
      <h4 style="margin:16px 0 4px">Lịch sử quà</h4><div id="ix-gift-history"></div>`, { target });
    void loadGiftHistoryInto(body.querySelector("#ix-gift-history"));
    body.querySelector("#ix-gift-send").addEventListener("click", async (e) => {
      const itemId = body.querySelector("#ix-gift-item").value;
      const qty = itemId ? Math.max(1, Math.floor(num(body.querySelector("#ix-gift-qty").value, 1))) : 0;
      const cash = Math.max(0, Math.floor(num(body.querySelector("#ix-gift-cash").value, 0)));
      const card = body.querySelector("#ix-gift-card").value;
      const message = body.querySelector("#ix-gift-msg").value.trim().slice(0, 200);
      if (!itemId && cash <= 0 && card === "none" && !message) {
        toast("🎁 Quà đang trống — chọn vật phẩm, tiền, thiệp hoặc viết lời chúc nhé."); return;
      }
      if (cash > 1000000) { toast("💰 Mỗi quà tối đa 1.000.000đ tiền mặt."); return; }
      if (qty > 100) { toast("🧺 Mỗi quà tối đa 100 vật phẩm."); return; }
      if (itemId && qty > (inv[itemId] ?? 0)) { toast(`🧺 Kho chỉ còn ${inv[itemId] ?? 0} món này.`); return; }
      if (cash > (store?.s?.cash ?? 0)) { toast("💰 Bạn không đủ tiền để tặng chừng đó."); return; }
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = "Đang gửi…";
      const res = await act("ixGift", { target, itemId, qty, cash, txId: txId(),
        text: message, payload: { card, message } });
      if (ok(res)) {
        toast(res.duplicate ? "🎁 Quà này đã gửi trước đó (không trừ lần hai)." : `🎁 Đã tặng quà cho ${target}!`);
        if (store && typeof res.cash === "number" && res.inventory) {
          store.s.cash = res.cash;
          store.s.inventory = { ...res.inventory };
          store.save?.();
        } else await syncAccount();
        closeModal();
        if (S.panel?.target === target) void refreshProfile();
      } else {
        e.currentTarget.disabled = false;
        e.currentTarget.textContent = "🎁 Gửi quà";
      }
    });
  }
  function openGiftHistory() {
    const body = openModal("gift-history", "🎁 Lịch sử quà tặng", `<div id="ix-gift-history"></div>
      <div class="ix-row"><button class="ix-btn primary ix-grow" data-ix-modal-close>Đóng</button></div>`);
    void loadGiftHistoryInto(body.querySelector("#ix-gift-history"));
  }

  // ---------- Báo cáo ----------
  function openReport(target) {
    const body = openModal("report", `🚩 Báo cáo ${escIx(target)}`, `
      <div class="ix-muted">Chọn lý do — báo cáo gửi tới quản trị server, người bị báo cáo không biết ai báo.</div>
      ${IX_REPORT_REASONS.map(([id, label], i) =>
        `<label class="ix-radio"><input type="radio" name="ix-report-reason" value="${id}" ${i === 0 ? "checked" : ""}> ${label}</label>`).join("")}
      <div class="ix-field"><label>Chi tiết thêm (không bắt buộc)</label>
        <textarea id="ix-report-detail" rows="3" maxlength="500" placeholder="Mô tả ngắn gọn chuyện đã xảy ra…"></textarea></div>
      <div class="ix-row">
        <button class="ix-btn ix-grow" data-ix-modal-close>Hủy</button>
        <button class="ix-btn primary ix-grow" id="ix-report-send">Gửi báo cáo</button>
      </div>`, { target });
    body.querySelector("#ix-report-send").addEventListener("click", async (e) => {
      const reason = body.querySelector("input[name=ix-report-reason]:checked")?.value ?? "other";
      const detail = body.querySelector("#ix-report-detail").value.trim().slice(0, 500);
      e.currentTarget.disabled = true;
      const res = await act("ixReport", { target, reason, payload: { detail } });
      if (ok(res)) { toast("🚩 Đã gửi báo cáo. Cảm ơn bạn giữ phố sạch đẹp!"); closeModal(); }
      else e.currentTarget.disabled = false;
    });
  }

  // ---------- Riêng tư ----------
  const PRIVACY_FIELDS = [
    ["friend", "👥 Nhận lời mời kết bạn"], ["neighbor", "🏡 Nhận lời mời hàng xóm"],
    ["pvp", "⚔️ Nhận thách đấu PvP"], ["trade", "🔁 Nhận lời mời giao dịch"],
    ["profile", "🧾 Cho xem hồ sơ (cấp/danh hiệu/thân thiết)"],
    ["visit", "🏠 Cho thăm nhà / vào cửa hàng"], ["dm", "💬 Nhận tin nhắn riêng"],
    ["gift", "🎁 Nhận quà"], ["showOnline", "🟢 Hiện trạng thái online + khu vực"],
  ];
  const PRIVACY_VALUES = [["everyone", "Mọi người"], ["friends", "Chỉ bạn bè"],
    ["neighbors", "Bạn bè + hàng xóm"], ["none", "Không ai"]];
  async function openPrivacy() {
    const body = openModal("privacy", "🔒 Cài đặt riêng tư tương tác",
      online.connected ? loadingHtml("Đang tải cài đặt riêng tư…")
        : `<div class="ix-note">📴 Cài đặt riêng tư lưu trên server — cần online để xem và sửa.</div>
           <div class="ix-row"><button class="ix-btn primary ix-grow" data-ix-modal-close>Đóng</button></div>`);
    if (!online.connected) return;
    const res = await act("ixPrivacyGet", {}, { quiet: true });
    if (S.modal?.kind !== "privacy") return;
    if (!ok(res)) {
      body.innerHTML = errorHtml(res?.reason === "unknown_action"
        ? "Server chưa nối module riêng tư (ixPrivacyGet) — chưa sửa được cài đặt."
        : `Không tải được cài đặt riêng tư${res?.reason ? `: ${reasonText(res.reason)}` : ""}.`);
      return;
    }
    const cur = { ...(res.privacy ?? {}) };
    for (const [key] of PRIVACY_FIELDS) if (cur[key] === undefined) cur[key] = res[key] ?? "everyone";
    body.innerHTML = `
      <div class="ix-muted">Ai được tương tác với bạn. Chặn (block) luôn thắng mọi cài đặt này.
        Trạng thái bận/ẩn thân đặt ở Xã hội Pro → Hồ sơ (presence).</div>
      ${PRIVACY_FIELDS.map(([key, label]) => `
        <div class="ix-check"><span>${label}</span>
          <select data-ix-priv="${key}">${PRIVACY_VALUES.map(([v, l]) =>
            `<option value="${v}" ${v === cur[key] ? "selected" : ""}>${l}</option>`).join("")}</select></div>`).join("")}
      <div class="ix-row" style="margin-top:12px">
        <button class="ix-btn ix-grow" data-ix-modal-close>Hủy</button>
        <button class="ix-btn primary ix-grow" id="ix-priv-save">💾 Lưu cài đặt</button>
      </div>`;
    body.querySelector("#ix-priv-save").addEventListener("click", async (e) => {
      const privacy = {};
      body.querySelectorAll("[data-ix-priv]").forEach((el) => {
        privacy[el.dataset.ixPriv] = el.value;
      });
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = "Đang lưu…";
      const saved = await act("ixPrivacySet", { payload: { privacy } });
      if (ok(saved)) { toast("🔒 Đã lưu cài đặt riêng tư."); closeModal(); }
      else { e.currentTarget.disabled = false; e.currentTarget.textContent = "💾 Lưu cài đặt"; }
    });
  }

  // ---------- Nhắn tin riêng (DM) ----------
  function dmLogHtml(target) {
    const list = S.dmHistory.get(target) ?? [];
    if (!list.length) return `<div class="ix-empty">Chưa có tin nhắn nào với ${escIx(target)} trong phiên này.<br>Chào nhau một tiếng nhé! 👋</div>`;
    return list.map((m) => `<div class="ix-dm-msg ${m.me ? "me" : ""}">${escIx(m.text)}</div>`).join("");
  }
  function openDm(target) {
    hooks.onDm?.(target);
    const body = openModal("dm", `💬 Nhắn riêng · ${escIx(target)}`, `
      <div class="ix-dm-log" id="ix-dm-log">${dmLogHtml(target)}</div>
      <div class="ix-row">
        <input class="ix-grow" id="ix-dm-input" maxlength="200" placeholder="Nhắn cho ${escIx(target)}…"
          style="padding:11px;border-radius:12px;border:2px solid #e5d5bd;background:#fff;font:inherit">
        <button class="ix-btn primary" id="ix-dm-send" style="padding:11px 18px">Gửi</button>
      </div>
      ${online.connected ? "" : `<div class="ix-note">📴 Đang offline — tin nhắn riêng cần nối server.</div>`}`, { target });
    const log = body.querySelector("#ix-dm-log");
    log.scrollTop = log.scrollHeight;
    const input = body.querySelector("#ix-dm-input");
    const send = async () => {
      const text = input.value.trim().slice(0, 200);
      if (!text) return;
      input.value = "";
      let res = await act("socChatSend", { channel: "dm", target, text }, { quiet: true });
      if (res?.reason === "unknown_action") {
        // Route Social Pro chưa nối: dùng kênh DM cũ của game chính.
        res = await act("chatChannel", { channel: "dm", target, text }, { quiet: true });
      }
      if (ok(res)) {
        const list = S.dmHistory.get(target) ?? [];
        list.push({ me: true, text, at: Date.now() });
        S.dmHistory.set(target, list);
        if (S.modal?.kind === "dm" && S.modal.target === target) {
          log.innerHTML = dmLogHtml(target);
          log.scrollTop = log.scrollHeight;
        }
      } else {
        input.value = text;
        toast(`🚫 Không gửi được tin nhắn${res?.reason ? `: ${reasonText(res.reason)}` : " (offline/server không trả lời)"}`);
      }
    };
    body.querySelector("#ix-dm-send").addEventListener("click", () => void send());
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") void send(); });
    input.focus();
  }

  // ---------- Cửa hàng / thăm nhà ----------
  function shopItemsHtml(items, buyAttr) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) return `<div class="ix-empty">Gian hàng đang trống hoặc đóng cửa.</div>`;
    return `<div class="ix-list">${list.map((it) => {
      const id = String(it.itemId ?? it.id ?? "");
      const g = goodOf(id);
      return `<div class="ix-item"><span class="ix-emo">${g.emoji}</span>
        <span class="ix-grow"><b>${escIx(g.name)}</b><br>
        <span class="ix-muted">Còn ${it.qty ?? "?"} · ${fmt(it.price ?? g.price)}</span></span>
        <button class="ix-btn primary" ${buyAttr}="${escIx(id)}" style="padding:8px 14px">Mua 1</button></div>`;
    }).join("")}</div>`;
  }
  function openShop(target) {
    const shop = S.panel?.profile?.shop;
    const shopName = shop && typeof shop === "object" ? (shop.name ?? `Cửa hàng của ${target}`)
      : `Cửa hàng của ${target}`;
    const items = shop && typeof shop === "object" ? (shop.items ?? shop.displays ?? shop.goods) : null;
    const body = openModal("shop", `🏪 ${escIx(shopName)}`, `
      <div class="ix-muted">Chủ shop: <b>${escIx(target)}</b>${shop?.level ? ` · Shop Lv${shop.level}` : ""}
        · Bạn có ${fmt(store?.s?.cash ?? 0)}</div>
      <div id="ix-shop-items">${items ? shopItemsHtml(items, "data-ix-buy")
        : loadingHtml("Đang xem gian hàng qua thăm nhà…")}</div>
      <div class="ix-row" style="margin-top:10px">
        <button class="ix-btn ix-grow" id="ix-shop-market">🏪 Mở Marketplace</button>
        <button class="ix-btn primary ix-grow" data-ix-modal-close>Đóng</button>
      </div>`, { target });
    body.querySelector("#ix-shop-market").addEventListener("click", () => {
      location.href = hooks.pageHref ? hooks.pageHref("marketplace.html") : "marketplace.html";
    });
    const bindBuy = (scope) => scope.querySelectorAll("[data-ix-buy]").forEach((b) => {
      b.addEventListener("click", async () => {
        b.disabled = true;
        let res = await act("shpBuy", { target, itemId: b.dataset.ixBuy, qty: 1, txId: txId() }, { quiet: true });
        if (res?.reason === "unknown_action") {
          res = await act("nbShopBuy", { target, itemId: b.dataset.ixBuy, qty: 1 }, { quiet: true });
        }
        if (ok(res)) {
          toast(`🛒 Đã mua ${goodOf(b.dataset.ixBuy).name} từ ${target}${res.total ? ` · ${fmt(res.total)}` : ""}!`);
          await syncAccount();
        } else {
          toast(`🚫 Mua thất bại${res?.reason ? `: ${reasonText(res.reason)}` : ""} — không mất tiền.`);
          b.disabled = false;
        }
      });
    });
    bindBuy(body);
    if (!items && online.connected) {
      void act("nbVisit", { target }, { quiet: true }).then((res) => {
        const el = body.querySelector("#ix-shop-items");
        if (!el || S.modal?.kind !== "shop") return;
        el.innerHTML = ok(res) ? shopItemsHtml(res.shop ?? [], "data-ix-buy")
          : `<div class="ix-empty">Không xem được gian hàng${res?.reason ? `: ${escIx(reasonText(res.reason))}` : ""}.<br>Thử Marketplace để mua bán với người chơi khác.</div>`;
        bindBuy(el);
      });
    }
  }
  async function openVisit(target) {
    const body = openModal("visit", `🏠 Thăm nhà ${escIx(target)}`,
      online.connected ? loadingHtml("Đang tới thăm nhà…")
        : `<div class="ix-note">📴 Thăm nhà cần online.</div>`, { target });
    if (!online.connected) return;
    const res = await act("nbVisit", { target }, { quiet: true });
    if (S.modal?.kind !== "visit") return;
    if (!ok(res)) {
      body.innerHTML = errorHtml(`Không thăm được nhà ${target}${res?.reason ? `: ${reasonText(res.reason)}` : ""}.`);
      return;
    }
    const house = res.house ?? {};
    body.innerHTML = `
      <div class="ix-item"><span class="ix-emo">🏠</span><span class="ix-grow">
        <b>Nhà ${escIx(house.owner ?? target)}</b> ${house.online ? "🟢 online" : "⚪ offline (nhà vẫn thăm/mua được)"}<br>
        <span class="ix-muted">${house.district ? `${escIx(areaLabel(house.district))} · lô ${house.lot ?? "?"} · ` : ""}
        ⭐ Điểm trang trí: ${house.score ?? "—"}${house.type ? ` · ${escIx(house.type)}` : ""}</span></span></div>
      <h4 style="margin:14px 0 4px">🧺 Gian hàng trước nhà</h4>
      <div id="ix-visit-shop">${shopItemsHtml(res.shop ?? [], "data-ix-visit-buy")}</div>
      <div class="ix-row" style="margin-top:10px">
        <button class="ix-btn ix-grow" id="ix-visit-hood">🏡 Khu hàng xóm</button>
        <button class="ix-btn primary ix-grow" data-ix-modal-close>Đóng</button>
      </div>`;
    body.querySelector("#ix-visit-hood").addEventListener("click", () => {
      location.href = hooks.pageHref ? hooks.pageHref("neighborhood.html") : "neighborhood.html";
    });
    body.querySelectorAll("[data-ix-visit-buy]").forEach((b) => {
      b.addEventListener("click", async () => {
        b.disabled = true;
        const bought = await act("nbShopBuy", { target, itemId: b.dataset.ixVisitBuy, qty: 1 });
        if (ok(bought)) {
          toast(`🛒 Đã mua ${goodOf(b.dataset.ixVisitBuy).name}${bought.total ? ` · ${fmt(bought.total)}` : ""} — tiền vào chủ gian kể cả khi họ offline.`);
          await syncAccount();
        } else b.disabled = false;
      });
    });
  }

  // ---------- Giao dịch trực tiếp ----------
  function tradeEl() { return root.querySelector(".ix-trade-wrap"); }
  function closeTrade() {
    if (S.trade) {
      window.clearInterval(S.trade.pollTimer);
      window.clearInterval(S.trade.tickTimer);
    }
    S.trade = null;
    tradeEl()?.remove();
  }
  function ensureTradeWrap() {
    if (tradeEl()) return;
    const wrap = document.createElement("div");
    wrap.className = "ix-modal-wrap ix-trade-wrap";
    wrap.style.zIndex = "2";
    wrap.innerHTML = `<div class="ix-modal ix-modal-rel" role="dialog" aria-label="Cửa sổ giao dịch" style="width:min(680px,100vw)">
      <button class="ix-x" data-ix-trade-close aria-label="Đóng cửa sổ (giao dịch vẫn chờ)">✕</button>
      <h3 id="ix-trade-title">🔁 Giao dịch</h3><div class="ix-trade-body"></div></div>`;
    root.appendChild(wrap);
    window.clearInterval(S.trade.pollTimer);
    window.clearInterval(S.trade.tickTimer);
    S.trade.pollTimer = window.setInterval(() => { void pollTradeState(); }, 5000);
    S.trade.tickTimer = window.setInterval(renderTradeCountdown, 500);
  }
  function openTradeWindow(state, { waiting = false } = {}) {
    if (!S.trade) {
      S.trade = {
        state, draft: { items: { ...state.mine.items }, cash: state.mine.cash },
        dirty: false, warn: "", waiting, confirmTxId: "", busy: false,
        pollTimer: 0, tickTimer: 0,
      };
      ensureTradeWrap();
    } else {
      ensureTradeWrap(); // cửa sổ từng bị ẩn bằng nút X: dựng lại DOM
      applyTradeState(state, { fromPush: false });
      if (waiting) S.trade.waiting = true;
    }
    renderTrade();
  }
  async function pollTradeState() {
    if (!S.trade || !online.connected || S.trade.busy) return;
    const res = await act("ixTradeState",
      { payload: { tradeId: S.trade.state.id || undefined } }, { quiet: true });
    if (!S.trade || !ok(res)) return;
    if (res.trade === null) {
      toast("⏰ Phiên giao dịch đã đóng (hết hạn hoặc đối phương đã hủy/ngắt kết nối). Không mất đồ hay tiền.");
      closeTrade();
      return;
    }
    const state = normalizeTrade(res, myName());
    if (state && (state.id || S.trade.state.id)) applyTradeState(state, { fromPush: true });
  }
  function applyTradeState(state, { fromPush = false } = {}) {
    const t = S.trade;
    if (!t) { openTradeWindow(state); return; }
    const prev = t.state;
    const otherChanged = !sameItems(prev.other.items, state.other.items)
      || prev.other.cash !== state.other.cash;
    if (otherChanged && (prev.mine.locked || prev.mine.confirmed)) {
      t.warn = "⚠️ Đối phương vừa đổi đề nghị — trạng thái Khóa/Xác nhận của bạn đã được reset. Kiểm tra kỹ rồi khóa lại nhé!";
      t.confirmTxId = "";
    } else if (otherChanged && fromPush) {
      t.warn = "ℹ️ Đối phương vừa cập nhật đề nghị của họ.";
    }
    t.state = state;
    t.waiting = ["requested", "pending", "waiting"].includes(state.status) ? t.waiting : false;
    if (!t.dirty) t.draft = { items: { ...state.mine.items }, cash: state.mine.cash };
    // Poll 5s mà state y nguyên thì không dựng lại DOM (mất focus ô nhập tiền).
    const sig = JSON.stringify([state.id, state.status, state.mine, state.other, t.waiting, t.warn]);
    if (sig === t.lastSig && tradeEl()) { renderTradeCountdown(); return; }
    t.lastSig = sig;
    renderTrade();
  }
  function offerListHtml(items, cash, editable) {
    const rows = Object.entries(items).filter(([, q]) => q > 0).map(([id, q]) => {
      const g = goodOf(id);
      return `<div class="ix-item"><span class="ix-emo">${g.emoji}</span>
        <span class="ix-grow"><b>${escIx(g.name)}</b><br>
        <span class="ix-muted">${fmt(g.price || g.cost)}/món</span></span>
        ${editable
          ? `<span class="ix-qty"><button data-ix-trade-dec="${escIx(id)}">−</button><b>${q}</b><button data-ix-trade-inc="${escIx(id)}">+</button></span>`
          : `<b>×${q}</b>`}</div>`;
    }).join("");
    return (rows || `<div class="ix-empty">Chưa có vật phẩm</div>`) +
      `<div class="ix-item"><span class="ix-emo">💰</span><span class="ix-grow"><b>Tiền</b></span><b>${fmt(cash)}</b></div>`;
  }
  function renderTradeCountdown() {
    const el = root.querySelector("#ix-trade-countdown");
    if (!el || !S.trade) return;
    const exp = S.trade.state.expiresAt;
    if (!exp) { el.textContent = ""; return; }
    const remain = Math.max(0, Math.round((exp - Date.now()) / 1000));
    el.textContent = remain > 0
      ? `⏳ Còn ${Math.floor(remain / 60)}:${String(remain % 60).padStart(2, "0")} để hoàn tất giao dịch`
      : "⏰ Giao dịch đã hết thời gian chờ — server sẽ hủy, bạn có thể đóng cửa sổ.";
    el.style.color = remain <= 15 ? "#c92a2a" : "";
  }
  function renderTrade() {
    const t = S.trade;
    const wrap = tradeEl();
    if (!t || !wrap) return;
    const st = t.state;
    const partner = st.partner || st.other.name || "đối phương";
    wrap.querySelector("#ix-trade-title").textContent = `🔁 Giao dịch với ${partner}`;
    const inv = store?.s?.inventory ?? {};
    const draftValue = valueOf(t.draft.items, t.draft.cash);
    const otherValue = valueOf(st.other.items, st.other.cash);
    const bothLocked = st.mine.locked && st.other.locked;
    const expired = st.expiresAt > 0 && st.expiresAt < Date.now();
    const editable = !t.waiting && !st.mine.locked && !expired;
    const addable = Object.entries(inv).filter(([id, q]) => q > (t.draft.items[id] ?? 0));
    wrap.querySelector(".ix-trade-body").innerHTML = `
      ${t.waiting ? `<div class="ix-warn">⏳ Đang chờ <b>${escIx(partner)}</b> chấp nhận lời mời giao dịch… Bạn có thể hủy bất cứ lúc nào.</div>` : ""}
      ${t.warn ? `<div class="ix-warn">${escIx(t.warn)}</div>` : ""}
      <div class="ix-muted" id="ix-trade-countdown" style="font-weight:800;margin-bottom:8px"></div>
      <div class="ix-trade-cols">
        <div class="ix-col ${st.mine.confirmed ? "confirmed" : st.mine.locked ? "locked" : ""}">
          <h4>🧺 Của bạn ${st.mine.confirmed ? "· ✅ Đã xác nhận" : st.mine.locked ? "· 🔒 Đã khóa" : ""}</h4>
          ${offerListHtml(t.draft.items, t.draft.cash, editable)}
          <div class="ix-total">Tổng giá trị: ${fmt(draftValue)}${t.dirty ? " · (chưa gửi)" : ""}</div>
          ${editable ? `
          <div class="ix-field"><label>Thêm vật phẩm từ kho</label>
            <div class="ix-row">
              <select id="ix-trade-add" class="ix-grow">
                ${addable.length
                  ? addable.map(([id, q]) => `<option value="${escIx(id)}">${goodOf(id).emoji} ${escIx(goodOf(id).name)} (kho ${q})</option>`).join("")
                  : `<option value="">Kho không còn món nào thêm được</option>`}
              </select>
              <button class="ix-btn" id="ix-trade-add-btn" ${addable.length ? "" : "disabled"}>Thêm</button>
            </div></div>
          <div class="ix-field"><label>Tiền đưa kèm (bạn có ${fmt(store?.s?.cash ?? 0)})</label>
            <input id="ix-trade-cash" type="number" min="0" step="1000" value="${t.draft.cash}" inputmode="numeric"></div>
          <button class="ix-btn teal" id="ix-trade-offer" style="width:100%" ${t.dirty ? "" : "disabled"}>
            📤 Cập nhật đề nghị</button>` : ""}
        </div>
        <div class="ix-col ${st.other.confirmed ? "confirmed" : st.other.locked ? "locked" : ""}">
          <h4>${escIx(partner)} ${st.other.confirmed ? "· ✅ Đã xác nhận" : st.other.locked ? "· 🔒 Đã khóa" : "· đang soạn…"}</h4>
          ${offerListHtml(st.other.items, st.other.cash, false)}
          <div class="ix-total">Tổng giá trị: ${fmt(otherValue)}</div>
          <div class="ix-muted">${draftValue === otherValue
            ? "⚖️ Hai bên ngang giá trị."
            : draftValue > otherValue
              ? `Bạn đưa nhiều hơn khoảng ${fmt(draftValue - otherValue)} (theo giá bán gốc).`
              : `Bạn nhận nhiều hơn khoảng ${fmt(otherValue - draftValue)} (theo giá bán gốc).`}</div>
        </div>
      </div>
      <div class="ix-muted" style="margin-top:9px">Cách chốt: hai bên <b>Khóa</b> đề nghị → kiểm tra kỹ → <b>Xác nhận</b>.
        Ai đổi đề nghị sau khi khóa, khóa/xác nhận sẽ reset. Vật phẩm + tiền chỉ chuyển khi cả hai xác nhận, server kiểm kho/tiền.</div>
      <div class="ix-row" style="margin-top:11px;flex-wrap:wrap">
        <button class="ix-btn danger ix-grow" id="ix-trade-cancel">✖ Hủy giao dịch</button>
        <button class="ix-btn ix-grow" id="ix-trade-refresh">↻ Làm mới</button>
        <button class="ix-btn ix-grow" id="ix-trade-history">🧾 Lịch sử</button>
        ${!t.waiting && !st.mine.locked
          ? `<button class="ix-btn teal ix-grow" id="ix-trade-lock" ${expired ? "disabled" : ""}>🔒 Khóa đề nghị</button>` : ""}
        ${st.mine.locked && !st.mine.confirmed
          ? `<button class="ix-btn primary ix-grow" id="ix-trade-confirm" ${bothLocked && !expired ? "" : "disabled"}
              title="${bothLocked ? "" : "Chờ đối phương khóa đề nghị"}">✅ Xác nhận chốt${bothLocked ? "" : " (chờ họ khóa)"}</button>` : ""}
        ${st.mine.confirmed
          ? `<button class="ix-btn primary ix-grow" disabled>✅ Đã xác nhận — chờ đối phương</button>` : ""}
      </div>`;
    renderTradeCountdown();
    const body = wrap.querySelector(".ix-trade-body");
    const markDirty = () => { t.dirty = true; t.warn = ""; t.lastSig = ""; renderTrade(); };
    body.querySelectorAll("[data-ix-trade-inc]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.ixTradeInc;
      if ((t.draft.items[id] ?? 0) >= (inv[id] ?? 0)) { toast(`🧺 Kho chỉ có ${inv[id] ?? 0} món này.`); return; }
      t.draft.items[id] = (t.draft.items[id] ?? 0) + 1;
      markDirty();
    }));
    body.querySelectorAll("[data-ix-trade-dec]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.ixTradeDec;
      t.draft.items[id] = Math.max(0, (t.draft.items[id] ?? 0) - 1);
      if (!t.draft.items[id]) delete t.draft.items[id];
      markDirty();
    }));
    body.querySelector("#ix-trade-add-btn")?.addEventListener("click", () => {
      const id = body.querySelector("#ix-trade-add").value;
      if (!id) return;
      t.draft.items[id] = (t.draft.items[id] ?? 0) + 1;
      markDirty();
    });
    body.querySelector("#ix-trade-cash")?.addEventListener("change", (e) => {
      const cash = Math.max(0, Math.floor(num(e.target.value, 0)));
      if (cash > (store?.s?.cash ?? 0)) { toast("💰 Bạn không đủ tiền mặt chừng đó."); e.target.value = t.draft.cash; return; }
      t.draft.cash = cash;
      markDirty();
    });
    body.querySelector("#ix-trade-offer")?.addEventListener("click", () => void sendTradeOffer());
    body.querySelector("#ix-trade-lock")?.addEventListener("click", () => void lockTrade());
    body.querySelector("#ix-trade-confirm")?.addEventListener("click", () => void confirmTrade());
    body.querySelector("#ix-trade-cancel")?.addEventListener("click", () => void cancelTrade());
    body.querySelector("#ix-trade-refresh")?.addEventListener("click", () => void pollTradeState());
    body.querySelector("#ix-trade-history")?.addEventListener("click", () => openTradeHistory());
  }
  async function sendTradeOffer() {
    const t = S.trade;
    if (!t || t.busy) return false;
    t.busy = true;
    const res = await act("ixTradeOffer", {
      payload: { tradeId: t.state.id, items: { ...t.draft.items }, cash: t.draft.cash },
    });
    t.busy = false;
    if (!ok(res)) return false;
    t.dirty = false;
    t.confirmTxId = "";
    const state = normalizeTrade(res, myName());
    if (state && (state.id || res.trade || res.state)) applyTradeState(state);
    else renderTrade();
    toast("📤 Đã gửi đề nghị giao dịch.");
    return true;
  }
  async function lockTrade() {
    const t = S.trade;
    if (!t || t.busy) return;
    if (t.dirty && !(await sendTradeOffer())) return;
    t.busy = true;
    const res = await act("ixTradeLock", { payload: { tradeId: t.state.id } });
    t.busy = false;
    if (!ok(res)) return;
    const state = normalizeTrade(res, myName());
    if (state && (res.trade || res.state)) applyTradeState(state);
    else { t.state.mine.locked = true; renderTrade(); }
    toast("🔒 Đã khóa đề nghị. Chờ đối phương khóa rồi bấm Xác nhận chốt.");
  }
  async function confirmTrade() {
    const t = S.trade;
    if (!t || t.busy) return;
    if (!t.confirmTxId) t.confirmTxId = txId();
    t.busy = true;
    const res = await act("ixTradeConfirm",
      { txId: t.confirmTxId, payload: { tradeId: t.state.id, txId: t.confirmTxId } });
    t.busy = false;
    if (!ok(res)) return;
    const state = normalizeTrade(res, myName());
    if (state && (res.trade || res.state)) applyTradeState(state);
    else { t.state.mine.confirmed = true; renderTrade(); }
    if (res.completed || ["completed", "done", "success"].includes(String(res.status ?? state?.status ?? ""))) {
      await finishTrade(res, true);
    } else {
      toast("✅ Đã xác nhận. Giao dịch chốt khi đối phương cũng xác nhận.");
    }
  }
  async function cancelTrade() {
    const t = S.trade;
    if (!t) return;
    const yes = await confirmModal("Hủy giao dịch?",
      `Hủy giao dịch với <b>${escIx(t.state.partner || "đối phương")}</b>? Vật phẩm và tiền chưa chuyển nên không mất gì.`,
      "Hủy giao dịch");
    if (!yes || !S.trade) return;
    const res = await act("ixTradeCancel", { payload: { tradeId: t.state.id } });
    if (ok(res) || res?.reason === "trade_not_found") {
      toast("✖ Đã hủy giao dịch.");
      closeTrade();
    }
  }
  async function finishTrade(payload, completed) {
    const partner = S.trade?.state.partner ?? payload?.from ?? payload?.partner ?? payload?.peer ?? "";
    closeTrade();
    if (store && typeof payload?.cash === "number" && payload?.inventory) {
      store.s.cash = payload.cash;
      store.s.inventory = { ...payload.inventory };
      store.save?.();
    } else {
      await syncAccount();
    }
    if (completed) {
      const got = payload?.received ?? payload?.got;
      const gave = payload?.gave ?? payload?.sent;
      const detail = got || gave
        ? `<div class="ix-list">
             ${gave ? `<div class="ix-item">📤 Bạn đưa: ${escIx(JSON.stringify(gave))}</div>` : ""}
             ${got ? `<div class="ix-item">📥 Bạn nhận: ${escIx(JSON.stringify(got))}</div>` : ""}
           </div>`
        : `<div class="ix-muted">Tiền và kho đã đồng bộ lại từ server. Xem chi tiết trong Lịch sử giao dịch.</div>`;
      openModal("trade-done", "🎉 Giao dịch thành công!",
        `<div style="line-height:1.55">Đã chốt giao dịch với <b>${escIx(partner)}</b>.</div>${detail}
         <div class="ix-row" style="margin-top:10px">
           <button class="ix-btn ix-grow" id="ix-done-history">🧾 Lịch sử</button>
           <button class="ix-btn primary ix-grow" data-ix-modal-close>OK</button>
         </div>`);
      root.querySelector("#ix-done-history")?.addEventListener("click", () => openTradeHistory());
      if (S.panel) void refreshProfile();
    } else {
      toast(`✖ Giao dịch với ${partner || "đối phương"} đã bị hủy${payload?.reason ? `: ${reasonText(payload.reason)}` : ""}.`);
    }
  }
  function tradeHistoryHtml(list) {
    if (!Array.isArray(list) || !list.length) return `<div class="ix-empty">Chưa có giao dịch trực tiếp nào.</div>`;
    return `<div class="ix-list">${list.slice(0, 30).map((tr) => {
      const whenRaw = num(tr.ts ?? tr.at ?? tr.time ?? tr.completedAt, 0);
      const when = whenRaw ? new Date(whenRaw < 1e12 ? whenRaw * 1000 : whenRaw).toLocaleString("vi-VN") : "";
      const sideText = (o) => {
        if (!o) return "—";
        const items = normalizeItems(o.items ?? o);
        const parts = Object.entries(items).map(([id, q]) => `${goodOf(id).emoji} ${goodOf(id).name} ×${q}`);
        if (o.cash) parts.push(`💰 ${fmt(o.cash)}`);
        return parts.join(", ") || "trống";
      };
      return `<div class="ix-item"><span class="ix-emo">🔁</span><span class="ix-grow">
        <b>${escIx(tr.a ?? tr.from ?? tr.me ?? myName())} ↔ ${escIx(tr.b ?? tr.to ?? tr.partner ?? tr.other ?? "?")}</b>
        <span class="ix-muted">· ${escIx(tr.status ?? "completed")}${when ? ` · ${when}` : ""}</span><br>
        <span class="ix-muted">Đưa: ${escIx(sideText(tr.myOffer ?? tr.gave ?? tr.sent))}<br>
        Nhận: ${escIx(sideText(tr.otherOffer ?? tr.received ?? tr.got))}</span></span></div>`;
    }).join("")}</div>`;
  }
  function openTradeHistory() {
    const body = openModal("trade-history", "🧾 Lịch sử giao dịch trực tiếp",
      `<div id="ix-trade-history-list">${online.connected ? loadingHtml("Đang tải lịch sử…")
        : `<div class="ix-empty">📴 Lịch sử giao dịch cần online.</div>`}</div>
       <div class="ix-row"><button class="ix-btn primary ix-grow" data-ix-modal-close>Đóng</button></div>`);
    if (!online.connected) return;
    void act("ixTradeHistory", {}, { quiet: true }).then((res) => {
      const el = body.querySelector("#ix-trade-history-list");
      if (!el) return;
      el.innerHTML = ok(res)
        ? tradeHistoryHtml(res.history ?? res.trades ?? res.list ?? [])
        : `<div class="ix-empty">⚠️ Không tải được lịch sử${res?.reason ? `: ${escIx(reasonText(res.reason))}` : ""}.</div>`;
    });
  }
  async function requestTrade(target) {
    const res = await act("ixTradeRequest", { target });
    if (!ok(res)) return;
    const state = normalizeTrade(res, myName());
    if (!state.partner) state.partner = target;
    if (!state.other.name) state.other.name = target;
    const waiting = ["requested", "pending", "waiting", "invited"].includes(state.status)
      || (!res.trade && !res.state);
    closePanel();
    openTradeWindow(state, { waiting });
    toast(waiting ? `🔁 Đã gửi lời mời giao dịch tới ${target}, đang chờ họ chấp nhận…`
      : `🔁 Bắt đầu giao dịch với ${target}.`);
  }

  // ---------- Popup lời mời ----------
  function showPopup({ title, body, buttons = [], timeoutMs = 45000 }) {
    const box = root.querySelector("#ix-popups");
    const el = document.createElement("div");
    el.className = "ix-popup";
    el.innerHTML = `<b>${title}</b><div>${body}</div>
      <div class="ix-row">${buttons.map((b, i) =>
        `<button class="ix-btn ${b.primary ? "primary" : ""}" data-ix-popup="${i}">${b.label}</button>`).join("")}</div>`;
    box.appendChild(el);
    const timer = window.setTimeout(() => el.remove(), timeoutMs);
    el.querySelectorAll("[data-ix-popup]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        el.querySelectorAll("button").forEach((b) => { b.disabled = true; });
        try { await buttons[Number(btn.dataset.ixPopup)]?.fn?.(); }
        finally { window.clearTimeout(timer); el.remove(); }
      });
    });
    return el;
  }
  function areaHref(area) {
    const page = DISTRICT_PAGES.includes(area) ? `${area}.html`
      : area === "pvp" ? "pvp-battle.html"
      : area === "marketplace" ? "marketplace.html"
      : area === "neighborhood" ? "neighborhood.html"
      : "../index.html";
    return hooks.pageHref ? hooks.pageHref(page) : page;
  }

  // ---------- Hành động trên bảng ----------
  async function panelAction(action, btn) {
    const p = S.panel;
    const target = p?.target ?? S.modal?.target ?? "";
    if (action === "close") { closePanel(); return; }
    if (action === "privacy") { void openPrivacy(); return; }
    if (action === "trade-history") { openTradeHistory(); return; }
    if (action === "gift-history") { openGiftHistory(); return; }
    if (!target) return;
    const busy = (on) => { if (btn) { btn.disabled = on; btn.classList.toggle("ix-busy", on); } };
    busy(true);
    try {
      switch (action) {
        case "retry": p.loading = true; renderPanel(); await refreshProfile(); break;
        case "friend": {
          const res = await act("friendRequest", { target });
          if (ok(res)) toast(`👥 Đã gửi lời mời kết bạn tới ${target}.`);
          break;
        }
        case "friend-remove": {
          const yes = await confirmModal("Hủy kết bạn?",
            `Hủy kết bạn với <b>${escIx(target)}</b>? Hai bạn vẫn gặp nhau trên phố bình thường.`, "Hủy kết bạn");
          if (yes) {
            const res = await act("friendRemove", { target });
            if (ok(res)) { toast(`💔 Đã hủy kết bạn với ${target}.`); await refreshProfile(); }
          }
          break;
        }
        case "neighbor": {
          const res = await act("nbRequest", { target });
          if (ok(res)) toast(`🏡 Đã gửi lời mời làm hàng xóm tới ${target}.`);
          break;
        }
        case "pvp": {
          const res = await act("pvpChallenge",
            { target, mode: "friendly", ...(hooks.myStats ? { stats: hooks.myStats() } : {}) });
          if (ok(res)) toast(`⚔️ Đã thách đấu PvP ${target} (thân thiện, không mất rank). Chờ họ chấp nhận…`, 6000);
          break;
        }
        case "trade": await requestTrade(target); break;
        case "shop": openShop(target); break;
        case "gift": openGift(target); break;
        case "dm": openDm(target); break;
        case "emote": p.emoteOpen = !p.emoteOpen; renderPanel(); break;
        case "profile": await openProfile(target); break;
        case "visit": await openVisit(target); break;
        case "invite": {
          const area = hooks.area ? hooks.area() : (online.area ?? "street");
          const res = await act("ixInvite", { target, kind: "area", area });
          if (ok(res)) toast(`📍 Đã mời ${target} tới ${areaLabel(area)}.`);
          break;
        }
        case "invite-shop": {
          const res = await act("ixInvite", { target, kind: "shop" });
          if (ok(res)) toast(`🏪 Đã mời ${target} ghé cửa hàng của bạn.`);
          break;
        }
        case "block": {
          const yes = await confirmModal("Chặn người chơi?",
            `Chặn <b>${escIx(target)}</b>? Họ sẽ không nhắn tin, mời giao dịch/PvP hay tặng quà cho bạn được nữa. Bỏ chặn lúc nào cũng được.`,
            "Chặn");
          if (yes) {
            const res = await act("ixBlock", { target });
            if (ok(res)) { toast(`🚫 Đã chặn ${target}.`); await refreshProfile(); }
          }
          break;
        }
        case "unblock": {
          const res = await act("ixUnblock", { target });
          if (ok(res)) { toast(`✅ Đã bỏ chặn ${target}.`); await refreshProfile(); }
          break;
        }
        case "report": openReport(target); break;
        default: break;
      }
    } finally {
      busy(false);
    }
  }

  // ---------- Push từ server ----------
  const EVENT_NAME_MAP = {
    TRADE_REQUESTED: "ixTradeRequested", TRADE_ACCEPTED: "ixTradeAccepted",
    TRADE_DECLINED: "ixTradeDeclined", TRADE_UPDATED: "ixTradeUpdated",
    TRADE_LOCKED: "ixTradeUpdated", TRADE_COMPLETED: "ixTradeCompleted",
    TRADE_CANCELLED: "ixTradeCancelled", GIFT_RECEIVED: "ixGiftReceived",
    EMOTE_RECEIVED: "ixEmoteReceived", INVITE_RECEIVED: "ixInviteReceived",
    PLAYER_STATUS_CHANGED: "ixStatusChanged",
  };
  function handlePush(msg) {
    const event = String(msg?.event ?? EVENT_NAME_MAP[msg?.eventName] ?? "");
    const from = String(msg?.from ?? msg?.name ?? msg?.peer ?? "");
    switch (event) {
      case "ixTradeRequested": {
        const tradeId = String(msg.tradeId ?? msg.id ?? msg.trade?.id ?? "");
        showPopup({
          title: "🔁 Lời mời giao dịch",
          body: `<b>${escIx(from)}</b> muốn giao dịch trực tiếp với bạn.`,
          buttons: [
            { label: "Từ chối", fn: async () => {
                await act("ixTradeRespond", { accept: false, payload: { tradeId, accept: false } });
                toast(`✖ Đã từ chối giao dịch với ${from}.`);
              } },
            { label: "✅ Chấp nhận", primary: true, fn: async () => {
                const res = await act("ixTradeRespond", { accept: true, payload: { tradeId, accept: true } });
                if (!ok(res)) return;
                let state = normalizeTrade(res, myName());
                if (!res.trade && !res.state) {
                  const cur = await act("ixTradeState", { payload: { tradeId } }, { quiet: true });
                  if (ok(cur)) state = normalizeTrade(cur, myName());
                }
                if (!state.id) state.id = tradeId;
                if (!state.partner) state.partner = from;
                if (!state.other.name) state.other.name = from;
                closePanel();
                openTradeWindow(state);
              } },
          ],
        });
        return true;
      }
      case "ixTradeAccepted": {
        const state = normalizeTrade(msg, myName());
        if (!state.partner) state.partner = from;
        toast(`✅ ${from || state.partner} đã chấp nhận giao dịch!`);
        openTradeWindow(state);
        return true;
      }
      case "ixTradeDeclined":
        toast(`🙅 ${from || "Đối phương"} từ chối lời mời giao dịch.`);
        if (S.trade?.waiting) closeTrade();
        return true;
      case "ixTradeUpdated": {
        const state = normalizeTrade(msg, myName());
        if (S.trade && tradeEl()) applyTradeState(state, { fromPush: true });
        else if (state.id || msg.trade || S.trade) openTradeWindow(state);
        return true;
      }
      case "ixTradeCompleted":
        void finishTrade(msg, true);
        return true;
      case "ixTradeCancelled":
        void finishTrade(msg, false);
        return true;
      case "ixGiftReceived": {
        if (store && typeof msg.cash === "number" && msg.inventory) {
          store.s.cash = msg.cash;
          store.s.inventory = { ...msg.inventory };
          store.save?.();
        } else void syncAccount();
        const gift = msg.gift ?? {};
        const giftItemId = gift.itemId ?? msg.itemId;
        const item = giftItemId ? `${goodOf(giftItemId).emoji} ${goodOf(giftItemId).name} ×${gift.qty ?? msg.qty ?? 1}` : "";
        const cash = gift.cash ? `💰 ${fmt(gift.cash)}` : "";
        showPopup({
          title: "🎁 Nhận được quà!",
          body: `<b>${escIx(from)}</b> tặng bạn ${[item, cash].filter(Boolean).join(" + ") || "một món quà"}.` +
            `${gift.message ?? msg.message ? `<br>“${escIx(gift.message ?? msg.message)}”` : ""}`,
          buttons: [
            { label: "Đóng", fn: () => {} },
            { label: "👋 Cảm ơn", primary: true, fn: async () => {
                await act("ixEmote", { target: from, kind: "wave", text: "Cảm ơn bạn nhiều! 🎁" });
                toast(`👋 Đã gửi lời cảm ơn tới ${from}.`);
              } },
          ],
        });
        if (S.panel?.target === from) void refreshProfile();
        return true;
      }
      case "ixEmoteReceived": {
        const kind = String(msg.kind ?? "");
        const found = IX_EMOTES.find(([k]) => k === kind);
        const label = found ? `${found[1]} ${found[2]}` : (msg.text ?? kind ?? "👋");
        toast(`${label} — ${from} tương tác với bạn!`);
        hooks.onEmote?.(from, kind, label);
        return true;
      }
      case "ixInviteReceived": {
        const area = String(msg.area ?? "");
        const shop = msg.shop;
        const shopName = shop && typeof shop === "object" ? (shop.name ?? "") : String(shop ?? "");
        showPopup({
          title: shopName ? "🏪 Lời mời ghé cửa hàng" : "📍 Lời mời tới khu",
          body: shopName
            ? `<b>${escIx(from)}</b> mời bạn ghé <b>${escIx(shopName)}</b>.`
            : `<b>${escIx(from)}</b> mời bạn tới <b>${escIx(areaLabel(area))}</b>.`,
          buttons: [
            { label: "Để sau", fn: () => {} },
            { label: shopName ? "🛒 Xem cửa hàng" : "🚶 Đi ngay", primary: true, fn: () => {
                if (shopName) openShop(from);
                else location.href = areaHref(area);
              } },
          ],
        });
        return true;
      }
      case "friendRequest": {
        showPopup({
          title: "👥 Lời mời kết bạn",
          body: `<b>${escIx(from)}</b> muốn kết bạn với bạn.`,
          buttons: [
            { label: "Từ chối", fn: async () => {
                await act("friendRespond", { target: from, accept: false });
              } },
            { label: "✅ Kết bạn", primary: true, fn: async () => {
                const res = await act("friendRespond", { target: from, accept: true });
                if (ok(res)) {
                  toast(`👥 Bạn và ${from} đã là bạn bè!`);
                  if (S.panel?.target === from) void refreshProfile();
                }
              } },
          ],
        });
        return true;
      }
      case "nbRequest":
      case "neighborRequest":
      case "nbRequestReceived": {
        showPopup({
          title: "🏡 Lời mời hàng xóm",
          body: `<b>${escIx(from)}</b> muốn làm hàng xóm với bạn.`,
          buttons: [
            { label: "Từ chối", fn: async () => {
                await act("nbRequestRespond", { target: from, accept: false });
              } },
            { label: "✅ Đồng ý", primary: true, fn: async () => {
                const res = await act("nbRequestRespond", { target: from, accept: true });
                if (ok(res)) {
                  toast(`🏡 Bạn và ${from} đã là hàng xóm!`);
                  if (S.panel?.target === from) void refreshProfile();
                }
              } },
          ],
        });
        return true;
      }
      case "pvpChallenge": {
        showPopup({
          title: "⚔️ Thách đấu PvP",
          body: `<b>${escIx(from)}</b> thách đấu PvP (${escIx(msg.mode ?? "friendly")}). Chấp nhận không?`,
          buttons: [
            { label: "Từ chối", fn: async () => {
                await act("pvpChallengeRespond",
                  { id: msg.id, accept: false, ...(hooks.myStats ? { stats: hooks.myStats() } : {}) });
              } },
            { label: "🥊 Chấp nhận", primary: true, fn: async () => {
                const res = await act("pvpChallengeRespond",
                  { id: msg.id, accept: true, ...(hooks.myStats ? { stats: hooks.myStats() } : {}) });
                if (ok(res)) {
                  const room = res.room ?? msg.room ?? "";
                  toast(`🥊 Đã chấp nhận thách đấu của ${from}! Vào sân PvP để đánh.`, 6000);
                  showPopup({
                    title: "🥊 Trận PvP đã sẵn sàng",
                    body: `Đối thủ: <b>${escIx(from)}</b>${room ? ` · Phòng ${escIx(room)}` : ""}`,
                    buttons: [
                      { label: "Để sau", fn: () => {} },
                      { label: "Vào sân PvP", primary: true, fn: () => {
                          const page = `pvp-battle.html${room ? `?room=${encodeURIComponent(room)}` : ""}`;
                          location.href = hooks.pageHref ? hooks.pageHref(page) : page;
                        } },
                    ],
                  });
                }
              } },
          ],
        });
        return true;
      }
      case "pvpChallengeAccepted": {
        const room = String(msg.room ?? "");
        showPopup({
          title: "✅ Thách đấu được chấp nhận!",
          body: `<b>${escIx(from)}</b> đã nhận lời thách đấu PvP.${room ? ` Phòng: ${escIx(room)}` : ""}`,
          buttons: [
            { label: "Để sau", fn: () => {} },
            { label: "🥊 Vào sân PvP", primary: true, fn: () => {
                const page = `pvp-battle.html${room ? `?room=${encodeURIComponent(room)}` : ""}`;
                location.href = hooks.pageHref ? hooks.pageHref(page) : page;
              } },
          ],
        });
        return true;
      }
      case "pvpChallengeDeclined":
        toast(`🙅 ${from} từ chối thách đấu PvP.`);
        return true;
      case "chat": {
        // DM tới trong lúc cửa sổ nhắn riêng đang mở: hiện luôn, khỏi toast trùng.
        if (String(msg.channel ?? "") === "dm" && from) {
          const list = S.dmHistory.get(from) ?? [];
          list.push({ me: false, text: String(msg.text ?? ""), at: Date.now() });
          S.dmHistory.set(from, list);
          if (S.modal?.kind === "dm" && S.modal.target === from) {
            const log = root.querySelector("#ix-dm-log");
            if (log) { log.innerHTML = dmLogHtml(from); log.scrollTop = log.scrollHeight; }
            return true;
          }
        }
        return false;
      }
      case "ixStatusChanged":
      case "ixPresence":
      case "ixStatus":
      case "ixProfileUpdated": {
        if (from) {
          S.presenceCache.set(from, { ...(S.presenceCache.get(from) ?? {}), ...msg, name: from, at: Date.now() });
        }
        if (S.panel && from === S.panel.target
            && Date.now() - S.lastProfileRefresh > 1500) {
          S.lastProfileRefresh = Date.now();
          void refreshProfile();
        }
        return true;
      }
      default:
        return false;
    }
  }

  // ---------- Sự kiện toàn cục: đóng khi click ngoài, kéo bảng, Esc ----------
  root.addEventListener("click", (e) => {
    const modalClose = e.target.closest("[data-ix-modal-close]");
    if (modalClose) { closeModal(); return; }
    if (e.target.closest("[data-ix-trade-close]")) {
      toast("🔁 Đã ẩn cửa sổ giao dịch — giao dịch vẫn đang chờ, đối phương cập nhật sẽ hiện lại.");
      if (S.trade) { window.clearInterval(S.trade.pollTimer); window.clearInterval(S.trade.tickTimer); }
      tradeEl()?.remove();
      // Giữ S.trade để push ixTradeUpdated mở lại; poll dừng khi ẩn.
      return;
    }
    const emoteBtn = e.target.closest("[data-ix-emote]");
    if (emoteBtn && S.panel) {
      const kind = emoteBtn.dataset.ixEmote;
      const found = IX_EMOTES.find(([k]) => k === kind);
      const target = S.panel.target;
      emoteBtn.disabled = true;
      void act("ixEmote", { target, kind, text: found ? `${found[1]} ${found[2]}` : kind })
        .then((res) => {
          if (ok(res)) toast(`${found?.[1] ?? "👋"} Đã ${found?.[2].toLowerCase() ?? "tương tác"} với ${target}.`);
          emoteBtn.disabled = false;
        });
      return;
    }
    const actBtn = e.target.closest("[data-ix-act]");
    if (actBtn && !actBtn.disabled) void panelAction(actBtn.dataset.ixAct, actBtn);
  });
  document.addEventListener("pointerdown", (e) => {
    if (!S.panel) return;
    if (root.contains(e.target)) return; // click trong bảng/modal/popup
    closePanel();
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (S.modal) closeModal();
    else if (S.panel) closePanel();
  });
  // Kéo bảng bằng đầu bảng (PC + cảm ứng); nút X vẫn bấm được.
  root.addEventListener("pointerdown", (e) => {
    const head = e.target.closest("[data-ix-drag]");
    if (!head || e.target.closest("button")) return;
    const el = panelEl();
    if (!el || window.innerWidth <= 640) return; // mobile: panel dưới cố định
    const rect = el.getBoundingClientRect();
    const dx = e.clientX - rect.left, dy = e.clientY - rect.top;
    const move = (ev) => {
      el.style.left = `${Math.max(4, Math.min(ev.clientX - dx, window.innerWidth - rect.width - 4))}px`;
      el.style.top = `${Math.max(4, Math.min(ev.clientY - dy, window.innerHeight - 60))}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });

  const api = {
    openPlayer, closePanel, handlePush, openPrivacy, openTradeHistory,
    openGiftHistory, toast,
    setHooks(next = {}) { Object.assign(hooks, next); },
    rememberPresence(name, presence) {
      if (name) S.presenceCache.set(name, { ...presence, name, at: Date.now() });
    },
    state: () => ({
      panelTarget: S.panel?.target ?? null,
      panelLoading: Boolean(S.panel?.loading),
      profile: S.panel?.profile ?? null,
      options: S.panel?.options ?? null,
      modal: S.modal?.kind ?? null,
      trade: S.trade ? {
        id: S.trade.state.id, partner: S.trade.state.partner,
        status: S.trade.state.status, waiting: S.trade.waiting,
        mine: S.trade.state.mine, other: S.trade.state.other,
        draft: S.trade.draft, dirty: S.trade.dirty,
      } : null,
    }),
  };
  singleton = api;
  if (typeof window !== "undefined") window.__interact = api;
  return api;
}
