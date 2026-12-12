/**
 * guild-core.js — BANG HỘI + CỜ BANG (client dùng chung, giai đoạn 1:
 * chưa nối main.ts/index.html — xem docs/guild/INTEGRATION.md).
 *
 * Panel quản lý bang mobile (tổng quan/thành viên/quỹ+kho/nhiệm vụ/
 * chiến bang/xếp hạng/cờ bang/nhật ký/chat), tạo/sửa cờ xem trước
 * canvas sóng, nhãn tên bang xếp tầng + LOD đông người, chip cờ cho
 * chat/hồ sơ/bảng tương tác/xếp hạng/gian hàng, cache presence
 * guildSummary (snapshot + push gdPresence) để cờ/nhãn người khác
 * đổi realtime.
 *
 * Contract server (WS social hiện có, online.social): mọi tham số nằm
 * trong `payload` — online.social("gdDonate", {payload:{amount,txId}}).
 * Action gd*: gdCatalog/gdList/gdRankings/gdMy/gdInfo/gdSummary/
 * gdPresence/gdCreate/gdJoin/gdApply/gdApplyRespond/gdInvite/
 * gdInviteRespond/gdLeave/gdDisband/gdRename/gdRoleSet/
 * gdTransferLeader/gdKick/gdDiscipline/gdFlagSet/gdNoticeSet/
 * gdSettings/gdDonate/gdFundWithdraw/gdWarehouseDeposit/
 * gdWarehouseWithdraw/gdQuestClaim/gdWelfareClaim/gdHQUpgrade/
 * gdChat/gdChatList/gdNotifyList/gdNotifyRead/gdHistory/
 * gdContribHistory/gdTerritories/gdTerritoryTake/gdWarDeclare/
 * gdWarRespond/gdWarScore/gdWars. Push: gdPresence/gdFlagChanged/
 * gdChat/gdNotify/gdLevelUp/gdMemberJoined/gdNotice/gdHQUpgraded/
 * gdWarStarted.
 * Catalog màu/huy hiệu/viền/họa tiết KHỚP server-go/guild_pro.go +
 * src/world/guild-flag.ts (server validate mọi mã).
 * Offline/chưa nối dispatch gd*: panel nói rõ, không giả lập số liệu.
 */

export const GD_COLORS = [
  "#c62828", "#ad1457", "#6a1b9a", "#283593", "#1565c0", "#00838f",
  "#2e7d32", "#558b2f", "#f9a825", "#ef6c00", "#4e342e", "#37474f",
  "#880e4f", "#1a237e", "#004d40", "#33691e", "#ff8f00", "#bf360c",
  "#263238", "#f5f5f5",
];
export const GD_EMBLEMS = {
  lantern: "🏮", dragon: "🐉", tiger: "🐯", eagle: "🦅", lotus: "🪷",
  sword: "⚔️", shield: "🛡️", coin: "🪙", star: "⭐", moon: "🌙",
  sun: "☀️", wave: "🌊", mountain: "⛰️", phoenix: "🔥", crown: "👑",
  gem: "💎", cart: "🛒", tea: "🍵", flower: "🌸", bamboo: "🎋",
};
export const GD_BORDERS = {
  none: 1, thin: 1, double: 5, gold: 10, flame: 20, dragon: 35,
  royal: 50, celestial: 80, legend: 120, mythic: 170,
};
export const GD_BORDER_LABEL = {
  none: "Không viền", thin: "Viền mảnh", double: "Viền đôi",
  gold: "Viền vàng", flame: "Viền lửa", dragon: "Viền rồng",
  royal: "Viền hoàng gia", celestial: "Viền thiên giới",
  legend: "Viền huyền thoại", mythic: "Viền thần thoại",
};
export const GD_PATTERNS = {
  plain: 1, stripe: 1, diagonal: 5, sunburst: 10, waves: 20,
  clouds: 35, scales: 50, stars: 80,
};
export const GD_PATTERN_LABEL = {
  plain: "Trơn", stripe: "Sọc ngang", diagonal: "Chéo", sunburst: "Tia nắng",
  waves: "Sóng nước", clouds: "Mây", scales: "Vảy rồng", stars: "Sao",
};
export const GD_ROLES = [
  ["leader", "👑 Bang chủ"], ["vice", "⭐ Phó bang"],
  ["elder", "🏮 Trưởng lão"], ["elite", "⚔️ Tinh anh"],
  ["member", "🧺 Thành viên"],
];
export const GD_ROLE_LABEL = Object.fromEntries(GD_ROLES);
export const GD_ROLE_ICON = { leader: "👑", vice: "⭐", elder: "🏮", elite: "⚔️", member: "" };
export const GD_AREAS = {
  street: "🏘️ Khu phố chính", "pho-co": "🏮 Phố Cổ",
  "cho-ben-thanh": "🛍️ Chợ Bến Thành", "ben-song": "⛵ Bến Sông",
  "pho-am-thuc": "🍜 Phố Ẩm Thực", "khu-chung-cu": "🏢 Khu Chung Cư",
  "lang-que": "🌾 Làng Quê", "pho-di-bo": "🚶 Phố Đi Bộ",
  "khu-cong-nhan": "🏭 Khu Công Nhân", "san-ga": "🚉 Sân Ga",
  "bien-du-lich": "🏖️ Biển Du Lịch", market: "🧺 Chợ đầu mối",
};
export const GD_REASON_LABEL = {
  tx_required: "Thiếu mã giao dịch — thử lại", duplicate: "Đã xử lý (không trùng)",
  already_in_guild: "Bạn đã có bang", no_guild: "Chưa vào bang",
  not_found: "Không tìm thấy", name_taken: "Tên bang đã có người dùng",
  invalid_name: "Tên bang không hợp lệ (3–24 ký tự)",
  insufficient_cash: "Không đủ tiền", fund_low: "Quỹ bang không đủ",
  no_permission: "Chức vụ của bạn không có quyền này",
  not_leader: "Chỉ bang chủ mới làm được", not_member: "Không phải thành viên",
  bad_role: "Chức vụ không hợp lệ", banned: "Đang bị cấm vào bang này",
  level_low: "Cấp nhân vật chưa đủ", guild_full: "Bang đã đầy",
  need_apply: "Bang này cần nộp đơn", invite_only: "Bang chỉ nhận lời mời",
  already_applied: "Đã nộp đơn rồi", already_invited: "Đã mời người này rồi",
  transfer_first: "Chuyển bang chủ hoặc giải tán trước khi rời",
  confirm_mismatch: "Gõ đúng tên bang để xác nhận",
  flag_border_locked: "Viền cờ chưa mở theo cấp bang",
  flag_pattern_locked: "Họa tiết chưa mở theo cấp bang",
  bad_flag_color: "Màu cờ không hợp lệ", bad_flag_emblem: "Huy hiệu không hợp lệ",
  invalid_amount: "Số tiền không hợp lệ", withdraw_cap: "Vượt trần rút mỗi lần",
  withdraw_daily_cap: "Vượt trần rút quỹ hôm nay",
  warehouse_daily_cap: "Vượt trần lấy kho hôm nay",
  warehouse_full: "Kho bang đã đầy", warehouse_empty: "Kho bang không đủ món này",
  not_enough_item: "Túi đồ không đủ món này", bad_qty: "Món/số lượng không hợp lệ",
  quest_not_done: "Nhiệm vụ chưa hoàn thành", already_claimed: "Đã nhận kỳ này rồi",
  guild_level_low: "Cấp bang chưa đủ", hq_max: "Trụ sở đã tối đa",
  muted: "Bạn đang bị cấm chat bang", empty: "Nội dung trống",
  bad_area: "Khu vực không hợp lệ", area_owned: "Khu đã có chủ — phải chiến bang",
  area_defended: "Khu đang được bảo vệ 24h",
  invalid_stake: "Tiền cược chiến 100k–50tr", war_exists: "Đã có trận chiến đang chờ/đang diễn ra",
  war_not_active: "Trận chiến chưa diễn ra", not_participant: "Bang bạn không trong trận này",
  wrong_area: "Phải đứng đúng khu chiến mới ghi điểm",
  score_cooldown: "Ghi điểm cách nhau 60 giây", kick_first: "Trục xuất trước rồi mới cấm dài hạn",
  unknown_action: "Server chưa nối module bang hội (gd*) — chờ tích hợp",
};

export function gdTier(level) {
  const lv = Number(level) || 1;
  if (lv >= 170) return { name: "Huyền thoại", color: "#ffd700" };
  if (lv >= 120) return { name: "Đỏ", color: "#ff5252" };
  if (lv >= 80) return { name: "Vàng", color: "#ffb300" };
  if (lv >= 50) return { name: "Tím", color: "#ba68c8" };
  if (lv >= 25) return { name: "Xanh dương", color: "#42a5f5" };
  if (lv >= 10) return { name: "Xanh lá", color: "#66bb6a" };
  return { name: "Thường", color: "#eceff1" };
}

export const GD_DEFAULT_FLAG = {
  color: "#c62828", color2: "#f9a825", emblem: "lantern",
  border: "thin", pattern: "stripe", showBack: true,
};

export function gdSanitizeFlag(raw) {
  const f = raw && typeof raw === "object" ? raw : {};
  const color = String(f.color ?? "").toLowerCase();
  const color2 = String(f.color2 ?? "").toLowerCase();
  return {
    color: GD_COLORS.includes(color) ? color : GD_DEFAULT_FLAG.color,
    color2: GD_COLORS.includes(color2) ? color2 : GD_DEFAULT_FLAG.color2,
    emblem: GD_EMBLEMS[f.emblem] ? f.emblem : "lantern",
    border: GD_BORDERS[f.border] ? f.border : "thin",
    pattern: GD_PATTERNS[f.pattern] ? f.pattern : "stripe",
    showBack: f.showBack !== false,
  };
}

/** Chuẩn hóa guildSummary từ snapshot/push/gdSummary; null nếu không bang. */
export function gdSanitizeSummary(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name ?? "").trim();
  if (!name) return null;
  const level = Math.max(1, Math.min(200, Number(raw.level) || 1));
  const flag = gdSanitizeFlag(raw.flag);
  return {
    name, level,
    role: GD_ROLE_LABEL[raw.role] ? raw.role : "member",
    roleLabel: String(raw.roleLabel ?? GD_ROLE_LABEL[raw.role] ?? ""),
    tier: String(raw.tier ?? gdTier(level).name),
    nameColor: String(raw.nameColor ?? gdTier(level).color),
    flag, flagRev: Number(raw.flagRev) || 0,
    emblemIcon: String(raw.emblemIcon ?? GD_EMBLEMS[flag.emblem]),
    members: Number(raw.members) || 0,
    hqLevel: Number(raw.hqLevel) || 0,
    welfarePct: Number(raw.welfarePct) || 0,
  };
}

export function gdFlagKey(summary) {
  if (!summary) return "";
  const f = summary.flag;
  return [summary.name, summary.level, summary.role, summary.flagRev,
    f.color, f.color2, f.emblem, f.border, f.pattern, f.showBack].join("|");
}

export const escGd = (s) => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

/** Chip cờ mini cho nhãn/chat/hồ sơ/bảng tương tác/xếp hạng/gian. */
export function gdFlagChipHtml(summary) {
  if (!summary) return "";
  const f = summary.flag;
  return `<span class="gd-chip" style="background:linear-gradient(135deg,${f.color} 55%,${f.color2});border-color:${f.color2}">${escGd(summary.emblemIcon ?? GD_EMBLEMS[f.emblem])}</span>`;
}

/** Dòng bang trên nhãn đầu (lod 0 đủ, 1 gọn, 2 chỉ chip). */
export function gdGuildLineHtml(summary, lod = 0) {
  if (!summary) return "";
  if (lod >= 2) return gdFlagChipHtml(summary);
  const roleIcon = GD_ROLE_ICON[summary.role] ?? "";
  const detail = lod === 0
    ? ` <span class="gd-lv">Lv${summary.level}</span>${roleIcon ? ` ${roleIcon}` : ""}` : "";
  return `<span class="gd-line" style="color:${escGd(summary.nameColor)}">` +
    `${gdFlagChipHtml(summary)}[${escGd(summary.name)}]${detail}</span>`;
}

/**
 * Nhãn trên đầu xếp tầng: dòng bang / danh hiệu / Lv+tên.
 * lod 1 bỏ danh hiệu, lod 2 một dòng chip+Lv+tên (đông người).
 */
export function gdNameplateHtml({ name, level, titleName, titleIcon, titleColor,
  titleGlow, guild, couple, lod = 0 }) {
  if (lod >= 2) {
    return `<span class="name-line">${guild ? gdGuildLineHtml(guild, 2) : ""}` +
      `Lv${level} · ${escGd(name)}</span>`;
  }
  const parts = [];
  if (guild) parts.push(gdGuildLineHtml(guild, lod));
  if (lod === 0 && titleName) {
    parts.push(`<span class="title-line${titleGlow ? " title-glow" : ""}" ` +
      `style="color:${escGd(titleColor ?? "#eceff1")}">${escGd(titleIcon ?? "")} ${escGd(titleName)}</span>`);
  }
  parts.push(`<span class="name-line">Lv${level} · ${escGd(name)}</span>`);
  if (couple && lod === 0) parts.push('<span class="couple">💕 Cặp đôi của bạn</span>');
  return parts.join("");
}

/** LOD nhãn theo khoảng cách + đông người (khớp guild-flag.ts). */
export function gdLabelLod({ dist, crowd, self, sameGuild, friend, quality }) {
  if (self) return 0;
  const fullDist = crowd > 24 ? 7 : crowd > 16 ? 9 : crowd > 8 ? 12 : 16;
  let lod = dist <= fullDist ? 0 : dist <= fullDist * 1.9 ? 1
    : dist <= (crowd > 24 ? 22 : 30) ? 2 : 3;
  if ((sameGuild || friend) && lod > 0 && lod < 3) lod -= 1;
  if ((quality ?? 2) === 0 && lod === 0 && crowd > 16) lod = 1;
  return lod;
}

/** Tiền tố bang trong chat/hồ sơ: [chip Tên bang LvX · Chức]. */
export function gdChatPrefixHtml(summary) {
  if (!summary) return "";
  return `<span class="gd-chat-tag" style="color:${escGd(summary.nameColor)}">` +
    `${gdFlagChipHtml(summary)}${escGd(summary.name)}</span>`;
}

export function gdProfileHtml(summary) {
  if (!summary) return '<span class="gd-muted">Chưa vào bang</span>';
  return `<span class="gd-profile">${gdFlagChipHtml(summary)}` +
    `<b style="color:${escGd(summary.nameColor)}">${escGd(summary.name)}</b> ` +
    `Lv${summary.level} · ${escGd(summary.tier)} · ${escGd(summary.roleLabel || GD_ROLE_LABEL[summary.role])}` +
    `${summary.members ? ` · ${summary.members} thành viên` : ""}</span>`;
}

function gdShade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.min(255, Math.max(0, Math.round(v * f)));
  return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

/** Vẽ cờ bang lên canvas 2D (preview panel; bản 3D ở guild-flag.ts). */
export function gdDrawFlag(ctx, w, h, flagRaw, guildName, level) {
  const f = gdSanitizeFlag(flagRaw);
  ctx.clearRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, gdShade(f.color, 1.18));
  grad.addColorStop(0.55, f.color);
  grad.addColorStop(1, gdShade(f.color, 0.72));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.fillStyle = f.color2;
  ctx.strokeStyle = f.color2;
  ctx.globalAlpha = 0.85;
  if (f.pattern === "stripe") {
    ctx.fillRect(0, h * 0.68, w, h * 0.16);
    ctx.globalAlpha = 0.5;
    ctx.fillRect(0, h * 0.86, w, h * 0.06);
  } else if (f.pattern === "diagonal") {
    ctx.beginPath();
    ctx.moveTo(0, h); ctx.lineTo(w * 0.62, 0); ctx.lineTo(w, 0);
    ctx.lineTo(w * 0.38, h); ctx.closePath(); ctx.fill();
  } else if (f.pattern === "sunburst") {
    ctx.translate(w / 2, h / 2);
    for (let i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6);
      ctx.globalAlpha = i % 2 ? 0.28 : 0.55;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(w * 0.75, -h * 0.09);
      ctx.lineTo(w * 0.75, h * 0.09); ctx.closePath(); ctx.fill();
    }
  } else if (f.pattern === "waves") {
    ctx.lineWidth = h * 0.07;
    for (let row = 0; row < 3; row++) {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const y = h * (0.62 + row * 0.14) + Math.sin(x / w * Math.PI * 4) * h * 0.035;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.globalAlpha = 0.75 - row * 0.18;
      ctx.stroke();
    }
  } else if (f.pattern === "clouds") {
    for (let i = 0; i < 7; i++) {
      ctx.globalAlpha = 0.32;
      ctx.beginPath();
      ctx.ellipse((i % 4) * w * 0.27 + w * 0.1,
        h * (0.18 + Math.floor(i / 4) * 0.55), w * 0.13, h * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (f.pattern === "scales") {
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 2;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 7; col++) {
        ctx.beginPath();
        ctx.arc(col * w / 6 + (row % 2) * w / 12, row * h / 4, w / 11, 0, Math.PI);
        ctx.stroke();
      }
    }
  } else if (f.pattern === "stars") {
    ctx.globalAlpha = 0.9;
    ctx.font = `${Math.round(h * 0.13)}px sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (let i = 0; i < 9; i++) {
      ctx.fillText("✦", ((i * 37) % 90 + 5) / 100 * w, ((i * 53) % 80 + 10) / 100 * h);
    }
  }
  ctx.restore();
  const cx = w / 2, cy = h * 0.44, r = h * 0.3;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.13)";
  ctx.fill();
  ctx.lineWidth = Math.max(2, h * 0.025);
  ctx.strokeStyle = f.color2;
  ctx.stroke();
  ctx.font = `${Math.round(h * 0.42)}px sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(GD_EMBLEMS[f.emblem], cx, cy + h * 0.02);
  ctx.restore();
  if (guildName) {
    ctx.save();
    ctx.font = `900 ${Math.round(h * 0.13)}px sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0,0,0,0.8)";
    ctx.shadowBlur = 4;
    ctx.fillStyle = "#fff";
    ctx.fillText(guildName.length > 18 ? guildName.slice(0, 17) + "…" : guildName,
      cx, h * 0.86);
    ctx.restore();
  }
  ctx.save();
  const tier = gdTier(level);
  if (f.border === "thin") {
    ctx.lineWidth = Math.max(2, h * 0.03);
    ctx.strokeStyle = f.color2;
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
  } else if (f.border === "double") {
    ctx.lineWidth = Math.max(2, h * 0.028);
    ctx.strokeStyle = f.color2;
    ctx.strokeRect(h * 0.035, h * 0.035, w - h * 0.07, h - h * 0.07);
    ctx.strokeRect(h * 0.09, h * 0.09, w - h * 0.18, h - h * 0.18);
  } else if (["gold", "royal", "legend", "mythic"].includes(f.border)) {
    ctx.lineWidth = Math.max(3, h * 0.055);
    ctx.strokeStyle = tier.color;
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
    ctx.lineWidth = Math.max(1.5, h * 0.02);
    ctx.strokeStyle = f.color2;
    ctx.strokeRect(h * 0.09, h * 0.09, w - h * 0.18, h - h * 0.18);
    ctx.fillStyle = tier.color;
    for (const [gx, gy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      ctx.beginPath(); ctx.arc(gx, gy, h * 0.07, 0, Math.PI * 2); ctx.fill();
    }
  } else if (["flame", "dragon", "celestial"].includes(f.border)) {
    ctx.lineWidth = Math.max(3, h * 0.045);
    ctx.strokeStyle = tier.color;
    ctx.setLineDash([h * 0.09, h * 0.05]);
    ctx.strokeRect(h * 0.04, h * 0.04, w - h * 0.08, h - h * 0.08);
    ctx.setLineDash([]);
    ctx.font = `${Math.round(h * 0.14)}px sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const deco = f.border === "flame" ? "🔥" : f.border === "dragon" ? "🐉" : "✨";
    ctx.fillText(deco, h * 0.11, h * 0.11);
    ctx.fillText(deco, w - h * 0.11, h * 0.11);
  }
  ctx.restore();
}

// ---------- Panel quản lý bang ----------

const GD_CSS = `
.gd-root{position:fixed;inset:0;z-index:90;display:none;background:rgba(20,12,6,.55)}
.gd-root.open{display:block}
.gd-panel{position:absolute;left:50%;bottom:0;transform:translateX(-50%);
  width:min(560px,100vw);max-height:calc(100dvh - 45px);display:flex;flex-direction:column;
  background:linear-gradient(180deg,#fff8ec,#ffeeda);color:#3e2723;
  border-radius:18px 18px 0 0;box-shadow:0 -8px 32px rgba(0,0,0,.35);
  font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-size:14px}
@media(min-width:640px){.gd-panel{bottom:16px;border-radius:18px;max-height:calc(100dvh - 80px)}}
.gd-head{display:flex;gap:10px;align-items:center;padding:10px 12px 6px;flex:none}
.gd-head canvas{width:76px;height:48px;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,.3);flex:none}
.gd-head h2{margin:0;font-size:17px;line-height:1.15;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gd-head .gd-sub{font-size:12px;opacity:.85}
.gd-close{margin-left:auto;flex:none;width:36px;height:36px;border:0;border-radius:50%;
  background:#efebe9;font-size:16px;cursor:pointer}
.gd-tabs{display:flex;gap:6px;overflow-x:auto;padding:6px 10px;scrollbar-width:none;flex:none;align-items:center}
.gd-tabs::-webkit-scrollbar{display:none}
.gd-tabs button{flex:none;border:1px solid #d7ccc8;background:#fff;border-radius:999px;
  padding:7px 12px;font-weight:700;font-size:12.5px;line-height:1.45;cursor:pointer;color:#4e342e}
.gd-tabs button.sel{background:#c62828;color:#fff;border-color:#c62828}
.gd-body{overflow-y:auto;padding:8px 12px 18px;-webkit-overflow-scrolling:touch;flex:1;min-height:0}
.gd-card{background:#fff;border:1px solid #efe0cc;border-radius:12px;padding:10px;margin:8px 0}
.gd-card h3{margin:0 0 8px;font-size:14px}
.gd-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.gd-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:8px}
.gd-stat{background:#fff3e0;border-radius:10px;padding:8px;text-align:center}
.gd-stat b{display:block;font-size:15px}
.gd-stat span{font-size:11px;opacity:.8}
.gd-btn{border:0;border-radius:10px;padding:9px 14px;font-weight:800;cursor:pointer;
  background:#c62828;color:#fff;font-size:13.5px;min-height:40px}
.gd-btn.alt{background:#efebe9;color:#4e342e}
.gd-btn.gold{background:#f9a825;color:#3e2723}
.gd-btn.small{padding:5px 10px;min-height:32px;font-size:12px;border-radius:8px}
.gd-btn:disabled{opacity:.55;cursor:wait}
.gd-input,.gd-select{border:1px solid #d7ccc8;border-radius:10px;padding:9px 10px;
  font-size:14px;background:#fff;color:#3e2723;min-height:40px;box-sizing:border-box}
.gd-input{flex:1;min-width:110px}
.gd-bar{height:8px;background:#efebe9;border-radius:99px;overflow:hidden;margin:4px 0}
.gd-bar i{display:block;height:100%;background:linear-gradient(90deg,#f9a825,#c62828);border-radius:99px}
.gd-member{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:7px 0;border-bottom:1px solid #f5e9d5}
.gd-member .gd-minfo{flex:1 1 190px;min-width:0}
.gd-member:last-child{border-bottom:0}
.gd-member .gd-mname{font-weight:800}
.gd-muted{opacity:.72;font-size:12px}
.gd-dot{width:9px;height:9px;border-radius:50%;background:#bdbdbd;flex:none}
.gd-dot.on{background:#43a047}
.gd-swatches{display:flex;gap:6px;flex-wrap:wrap}
.gd-swatch{width:34px;height:34px;border-radius:9px;border:2px solid rgba(0,0,0,.15);cursor:pointer;padding:0}
.gd-swatch.sel{border-color:#212121;box-shadow:0 0 0 2px #fff,0 0 0 4px #212121}
.gd-emblems{display:flex;gap:6px;flex-wrap:wrap}
.gd-emblem{width:40px;height:40px;border-radius:10px;border:1px solid #d7ccc8;background:#fff;
  font-size:19px;cursor:pointer;padding:0}
.gd-emblem.sel{border-color:#c62828;box-shadow:0 0 0 2px #ffcdd2}
.gd-flagwrap{display:flex;justify-content:center;padding:8px 0;position:sticky;top:-8px;z-index:3;background:#fff6e8;border-radius:0 0 12px 12px;padding:10px 0}
.gd-flagwrap canvas{width:min(320px,86vw);height:auto;border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.3)}
.gd-loading{flex:none;height:4px;background:#ffe0b2;overflow:hidden;border-radius:99px;margin:0 12px}
.gd-loading i{display:block;height:100%;width:38%;background:#c62828;border-radius:99px;
  animation:gdslide 1s infinite alternate ease-in-out}
@keyframes gdslide{from{transform:translateX(-60%)}to{transform:translateX(230%)}}
.gd-banner{background:#fff3e0;border:1px dashed #f9a825;border-radius:10px;padding:8px 10px;margin:8px 0;font-size:12.5px}
.gd-chatlog{max-height:180px;overflow-y:auto;display:flex;flex-direction:column;gap:5px}
.gd-chatmsg{background:#fff8ec;border-radius:9px;padding:6px 8px;font-size:13px;word-break:break-word}
.gd-rank{display:flex;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid #f5e9d5}
.gd-rank:last-child{border-bottom:0}
.gd-ranknum{font-weight:900;width:30px;text-align:center;flex:none}
.gd-chip{display:inline-flex;align-items:center;justify-content:center;min-width:15px;height:12px;
  padding:0 2px;margin-right:3px;border:1px solid;border-radius:2px;font-size:9px;line-height:1;
  vertical-align:-1px;box-shadow:0 1px 2px rgba(0,0,0,.5)}
.gd-chat-tag{font-weight:800;white-space:nowrap}
.name-tag .gd-line{display:block;font-size:10.5px;font-weight:900;letter-spacing:.2px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:170px;
  text-shadow:0 1px 2px rgba(0,0,0,.85),0 0 6px rgba(0,0,0,.45)}
.name-tag .gd-line .gd-lv{font-size:9px;opacity:.92}
body.crowded .name-tag .gd-line{font-size:9.5px;max-width:130px}
@media(max-width:430px){.name-tag .gd-line{font-size:10px;max-width:140px}
  body.crowded .name-tag .gd-line{font-size:9px;max-width:110px}
  .gd-panel{font-size:13.5px}.gd-head h2{font-size:15.5px}}
`;

const GD_TX_ACTIONS = new Set([
  "gdCreate", "gdDonate", "gdFundWithdraw", "gdWarehouseDeposit",
  "gdWarehouseWithdraw", "gdQuestClaim", "gdWelfareClaim", "gdHQUpgrade",
  "gdFlagSet", "gdRename", "gdWarDeclare", "gdWarRespond", "gdTerritoryTake",
]);

let gdTxSeq = 0;
function gdTxId() {
  return `gd-${Date.now().toString(36)}-${(++gdTxSeq).toString(36)}-` +
    Math.random().toString(36).slice(2, 8);
}

/**
 * Tạo UI bang hội. deps: {online, fmt, toast, onSyncAccount,
 * onPresence(name, summary), myName: () => string}
 * Trả {open, close, refresh, handlePush, summaryOf, applySnapshot,
 * setSummary, mySummary, state}.
 */
export function createGuildUI(deps = {}) {
  const online = deps.online ?? null;
  const fmt = deps.fmt ?? ((n) => `${Math.round(Number(n) || 0).toLocaleString("vi-VN")}đ`);
  const S = {
    open: false, tab: "overview", busy: false, loading: false,
    my: null, pendingApps: [], pendingInvites: [],
    list: [], sort: "level", territories: [], wars: [],
    chat: [], notifies: [], flagDraft: null, createDraft: null,
    error: "", raf: 0,
  };
  const summaries = new Map(); // name -> GuildSummary|null

  const root = document.createElement("div");
  root.className = "gd-root";
  root.innerHTML = `<style>${GD_CSS}</style>
    <div class="gd-panel" role="dialog" aria-label="Bang hội">
      <div class="gd-head">
        <canvas data-gd="headflag" width="152" height="96"></canvas>
        <div style="min-width:0">
          <h2 data-gd="title">🏮 Bang Hội Chợ Lớn</h2>
          <div class="gd-sub" data-gd="subtitle">Đang tải…</div>
        </div>
        <button class="gd-close" data-gd="close" aria-label="Đóng">✕</button>
      </div>
      <div class="gd-loading" data-gd="loading" hidden><i></i></div>
      <div class="gd-tabs" data-gd="tabs"></div>
      <div class="gd-body" data-gd="body"></div>
    </div>`;
  document.body.appendChild(root);
  const body = root.querySelector('[data-gd="body"]');
  const tabsEl = root.querySelector('[data-gd="tabs"]');

  function toast(text) {
    if (deps.toast) deps.toast(text);
  }

  async function call(action, payload = {}, opts = {}) {
    if (!online || online.connected === false) {
      S.error = "Chưa nối server — bang hội cần server chung, không giả lập số liệu.";
      render();
      return null;
    }
    const bodyPayload = { ...payload };
    if (GD_TX_ACTIONS.has(action) && !bodyPayload.txId) {
      bodyPayload.txId = gdTxId();
    }
    const started = Date.now();
    S.loading = true;
    renderLoading();
    let res = null;
    try {
      res = await online.social(action, { payload: bodyPayload });
    } catch {
      res = null;
    }
    S.loading = false;
    renderLoading();
    if (!res) {
      toast(`⚠️ ${action} không có phản hồi (${Math.round((Date.now() - started) / 100) / 10}s) — thử lại`);
      return null;
    }
    if (res.ok === false) {
      toast(`⚠️ ${GD_REASON_LABEL[res.reason] ?? res.reason ?? "Không thực hiện được"}`);
      return res;
    }
    if (res.guildSummary !== undefined && deps.myName) {
      setSummary(deps.myName(), res.guildSummary);
    }
    if (opts.sync !== false && deps.onSyncAccount) {
      deps.onSyncAccount(res);
    }
    return res;
  }

  function renderLoading() {
    const el = root.querySelector('[data-gd="loading"]');
    if (el) el.hidden = !S.loading;
  }

  function setSummary(name, raw) {
    if (!name) return;
    const summary = gdSanitizeSummary(raw);
    summaries.set(name, summary);
    if (deps.onPresence) deps.onPresence(name, summary);
  }

  /** Nạp guildSummary từ 1 player snapshot (presence phố/battle). */
  function applySnapshot(player) {
    if (!player?.name) return null;
    const raw = player.guildSummary ?? player.guild_summary ?? null;
    if (raw !== null && raw !== undefined) setSummary(player.name, raw);
    return summaries.get(player.name) ?? null;
  }

  function handlePush(msg) {
    if (!msg || typeof msg !== "object") return false;
    switch (msg.event) {
      case "gdPresence":
        setSummary(msg.name, msg.guildSummary);
        return true;
      case "gdFlagChanged":
        toast(`🏮 Cờ bang ${msg.guild ?? ""} vừa đổi`);
        if (S.open) void refresh(false);
        return true;
      case "gdChat":
        if (msg.from && msg.guildSummary) setSummary(msg.from, msg.guildSummary);
        if (S.open && S.tab === "overview") void loadChat();
        return true;
      case "gdNotify":
        toast(`🏮 ${msg.text ?? "Thông báo bang"}`);
        if (S.open) void refresh(false);
        return true;
      case "gdLevelUp":
        toast(`🎉 ${msg.text ?? "Bang lên cấp!"}`);
        if (S.open) void refresh(false);
        return true;
      case "gdMemberJoined":
      case "gdNotice":
      case "gdHQUpgraded":
      case "gdWarStarted":
        if (S.open) void refresh(false);
        return true;
      default:
        return false;
    }
  }

  async function refresh(rerender = true) {
    const res = await call("gdMy", {}, { sync: false });
    if (res?.ok) {
      S.my = res.guild ?? null;
      S.pendingApps = res.applications ?? [];
      S.pendingInvites = res.invites ?? [];
      S.error = "";
      if (S.my && deps.myName) setSummary(deps.myName(), S.my.summary);
      if (S.my && !S.flagDraft) S.flagDraft = { ...S.my.flag };
    } else if (res && res.reason === "unknown_action") {
      S.error = "Server chưa nối module bang hội (gd*) ở giai đoạn 1 — " +
        "panel sẵn sàng, chờ điều phối tích hợp dispatch.";
    }
    if (rerender) render();
    return res;
  }

  async function loadList() {
    const res = await call(S.tab === "rank" ? "gdRankings" : "gdList",
      { sort: S.sort, limit: 50 }, { sync: false });
    if (res?.ok) S.list = res.guilds ?? [];
    render();
  }
  async function loadWar() {
    const [terr, wars] = await Promise.all([
      call("gdTerritories", {}, { sync: false }),
      call("gdWars", { kind: "mine" }, { sync: false }),
    ]);
    if (terr?.ok) S.territories = terr.territories ?? [];
    if (wars?.ok) S.wars = wars.wars ?? [];
    render();
  }
  async function loadChat() {
    const res = await call("gdChatList", {}, { sync: false });
    if (res?.ok) S.chat = res.chat ?? [];
    const noti = await call("gdNotifyList", {}, { sync: false });
    if (noti?.ok) S.notifies = noti.notifies ?? [];
    render();
  }

  const TABS = [
    ["overview", "🏮 Tổng quan"], ["members", "👥 Thành viên"],
    ["fund", "💰 Quỹ + Kho"], ["quests", "📜 Nhiệm vụ"],
    ["war", "⚔️ Chiến bang"], ["rank", "🏆 Xếp hạng"],
    ["flag", "🚩 Cờ bang"], ["log", "🧾 Nhật ký"],
  ];

  function renderHead() {
    const title = root.querySelector('[data-gd="title"]');
    const sub = root.querySelector('[data-gd="subtitle"]');
    const canvas = root.querySelector('[data-gd="headflag"]');
    const g = S.my;
    if (g) {
      title.innerHTML = `<span style="color:${escGd(g.nameColor)}">${escGd(g.name)}</span>`;
      sub.textContent = `Lv${g.level} · ${g.tier} · ${g.members}/${g.memberCap} thành viên · ` +
        `Quỹ ${fmt(g.fund)} · ${g.myRoleLabel ?? ""}`;
      const ctx = canvas.getContext("2d");
      if (ctx) gdDrawFlag(ctx, canvas.width, canvas.height, g.flag, g.name, g.level);
    } else {
      title.textContent = "🏮 Bang Hội Chợ Lớn";
      sub.textContent = "Chưa vào bang — lập bang hoặc xin gia nhập";
      const ctx = canvas.getContext("2d");
      if (ctx) gdDrawFlag(ctx, canvas.width, canvas.height,
        S.createDraft ?? GD_DEFAULT_FLAG, "Bang của bạn", 1);
    }
  }

  function renderTabs() {
    tabsEl.innerHTML = TABS.map(([tab, label]) =>
      `<button data-gd-tab="${tab}" class="${S.tab === tab ? "sel" : ""}">${label}</button>`
    ).join("");
  }

  function expBar(g) {
    const need = Math.max(1, g.expNeed || 1);
    const pct = g.level >= 200 ? 100
      : Math.min(100, Math.round((g.expInLevel / need) * 100));
    return `<div class="gd-bar"><i style="width:${pct}%"></i></div>
      <div class="gd-muted">EXP bang ${Number(g.exp).toLocaleString("vi-VN")}` +
      (g.level >= 200 ? " · cấp tối đa 200" :
        ` · còn ${(need - g.expInLevel).toLocaleString("vi-VN")} EXP lên Lv${g.level + 1}`) +
      `</div>`;
  }

  function renderNoGuild() {
    const invites = S.pendingInvites.map((inv) => `
      <div class="gd-rank"><span style="flex:1"><b>${escGd(inv.guild)}</b>
        <span class="gd-muted">— ${escGd(inv.from)} mời bạn</span></span>
        <button class="gd-btn small" data-gd-act="invite-accept" data-id="${escGd(inv.id)}">Vào bang</button>
        <button class="gd-btn small alt" data-gd-act="invite-decline" data-id="${escGd(inv.id)}">Từ chối</button>
      </div>`).join("");
    const apps = S.pendingApps.map((app) =>
      `<div class="gd-muted">⏳ Đang chờ duyệt: <b>${escGd(app.guild)}</b></div>`).join("");
    const rows = S.list.map((g) => `
      <div class="gd-rank">
        <span>${gdFlagChipHtml(gdSanitizeSummary(g.summary))}</span>
        <span style="flex:1;min-width:0"><b style="color:${escGd(g.nameColor)}">${escGd(g.name)}</b>
          <span class="gd-muted">Lv${g.level} · ${g.members}/${g.memberCap} · Quỹ ${fmt(g.fund)} · ${escGd(g.leader)}</span>
          ${g.desc ? `<div class="gd-muted">${escGd(g.desc)}</div>` : ""}</span>
        ${g.joinMode === "open"
          ? `<button class="gd-btn small" data-gd-act="join" data-name="${escGd(g.name)}">Vào ngay</button>`
          : g.joinMode === "invite"
            ? `<span class="gd-muted">Chỉ mời</span>`
            : `<button class="gd-btn small alt" data-gd-act="apply" data-name="${escGd(g.name)}">Xin vào</button>`}
      </div>`).join("");
    return `
      ${invites ? `<div class="gd-card"><h3>💌 Lời mời vào bang</h3>${invites}</div>` : ""}
      ${apps ? `<div class="gd-card">${apps}</div>` : ""}
      <div class="gd-card"><h3>🏮 Lập bang mới (500.000đ)</h3>
        <div class="gd-row">
          <input class="gd-input" data-gd="create-name" maxlength="24" placeholder="Tên bang (3–24 ký tự)">
          <select class="gd-select" data-gd="create-mode">
            <option value="apply">Duyệt đơn</option>
            <option value="open">Vào tự do</option>
            <option value="invite">Chỉ mời</option>
          </select>
        </div>
        <div class="gd-row" style="margin-top:8px">
          <input class="gd-input" data-gd="create-desc" maxlength="200" placeholder="Giới thiệu bang (tùy chọn)">
          <button class="gd-btn" data-gd-act="create">Lập bang</button>
        </div>
        <div class="gd-muted">Cờ bang chỉnh ở tab 🚩 sau khi lập (màu/huy hiệu/viền theo cấp).</div>
      </div>
      <div class="gd-card"><h3>🔎 Danh sách bang</h3>
        <div class="gd-row">
          <input class="gd-input" data-gd="search" placeholder="Tìm tên bang…">
          <button class="gd-btn alt" data-gd-act="search">Tìm</button>
        </div>
        ${rows || '<div class="gd-muted">Chưa có bang nào — lập bang đầu tiên của Chợ Lớn!</div>'}
      </div>`;
  }

  function renderOverview(g) {
    const perms = new Set(g.myPerms ?? []);
    const chat = S.chat.slice(-12).map((m) => `
      <div class="gd-chatmsg"><b>${escGd(m.from)}</b>
        <span class="gd-muted">${escGd(GD_ROLE_LABEL[m.role] ?? "")}</span><br>${escGd(m.text)}</div>`).join("");
    const notifies = S.notifies.slice(0, 5).map((n) =>
      `<div class="gd-muted">${n.read ? "" : "🔴 "}${escGd(n.text)}</div>`).join("");
    return `
      <div class="gd-card">
        ${g.desc ? `<div>${escGd(g.desc)}</div>` : ""}
        ${g.notice ? `<div class="gd-banner">📣 ${escGd(g.notice)}</div>` : ""}
        ${expBar(g)}
        <div class="gd-grid" style="margin-top:8px">
          <div class="gd-stat"><b>${fmt(g.fund)}</b><span>Quỹ bang</span></div>
          <div class="gd-stat"><b>${g.members}/${g.memberCap}</b><span>Thành viên</span></div>
          <div class="gd-stat"><b>${escGd(g.hqName)}</b><span>Trụ sở cấp ${g.hqLevel}</span></div>
          <div class="gd-stat"><b>${g.wins}T · ${g.losses}B · ${g.draws}H</b><span>Chiến bang</span></div>
          <div class="gd-stat"><b>${(g.territories ?? []).length}</b><span>Khu đang giữ</span></div>
          <div class="gd-stat"><b>${fmt(g.myContribution ?? 0)}</b><span>Đóng góp của bạn</span></div>
        </div>
        <div class="gd-row" style="margin-top:10px">
          <button class="gd-btn gold" data-gd-act="welfare" data-kind="day"
            ${g.welfareDailyClaimed ? "disabled" : ""}>
            🎁 Phúc lợi ngày ${fmt(g.welfareDaily ?? 0)}${g.welfareDailyClaimed ? " ✓" : ""}</button>
          <button class="gd-btn gold" data-gd-act="welfare" data-kind="week"
            ${g.welfareWeeklyClaimed ? "disabled" : ""}>
            🧧 Phúc lợi tuần ${fmt(g.welfareWeekly ?? 0)}${g.welfareWeeklyClaimed ? " ✓" : ""}</button>
        </div>
        <div class="gd-muted">Phúc lợi + thưởng nhiệm vụ trả từ quỹ bang theo cấp/chức vụ.</div>
      </div>
      <div class="gd-card"><h3>💬 Chat bang</h3>
        <div class="gd-chatlog">${chat || '<div class="gd-muted">Chưa có tin nhắn — chào bang một tiếng!</div>'}</div>
        <div class="gd-row" style="margin-top:8px">
          <input class="gd-input" data-gd="chat-text" maxlength="300" placeholder="Nhắn cho bang…">
          <button class="gd-btn" data-gd-act="chat-send">Gửi</button>
        </div>
      </div>
      ${notifies ? `<div class="gd-card"><h3>🔔 Thông báo</h3>${notifies}
        <button class="gd-btn small alt" data-gd-act="notify-read">Đánh dấu đã đọc</button></div>` : ""}
      ${perms.has("notice") || perms.has("settings") ? `
      <div class="gd-card"><h3>⚙️ Quản trị</h3>
        ${perms.has("notice") ? `<div class="gd-row">
          <input class="gd-input" data-gd="notice" maxlength="300" placeholder="Thông báo bang…" value="${escGd(g.notice ?? "")}">
          <button class="gd-btn alt" data-gd-act="notice-set">Đăng</button></div>` : ""}
        ${perms.has("settings") ? `<div class="gd-row" style="margin-top:8px">
          <select class="gd-select" data-gd="join-mode">
            <option value="open" ${g.joinMode === "open" ? "selected" : ""}>Vào tự do</option>
            <option value="apply" ${g.joinMode === "apply" ? "selected" : ""}>Duyệt đơn</option>
            <option value="invite" ${g.joinMode === "invite" ? "selected" : ""}>Chỉ mời</option>
          </select>
          <input class="gd-input" data-gd="min-level" type="number" min="1" max="200"
            value="${g.minLevel || 1}" style="flex:0 1 110px" aria-label="Cấp tối thiểu">
          <button class="gd-btn alt" data-gd-act="settings">Lưu cài đặt</button></div>
          <div class="gd-muted">Cấp nhân vật tối thiểu để vào bang.</div>` : ""}
      </div>` : ""}
      <div class="gd-card"><h3>🚪 Rời / giải tán</h3>
        <div class="gd-row">
          ${g.myRole === "leader" ? `
            <input class="gd-input" data-gd="rename" maxlength="24" placeholder="Tên bang mới (phí quỹ 1tr)">
            <button class="gd-btn alt" data-gd-act="rename">Đổi tên</button>
            <input class="gd-input" data-gd="disband-confirm" placeholder="Gõ đúng tên bang để giải tán">
            <button class="gd-btn" data-gd-act="disband">Giải tán bang</button>
            <div class="gd-muted">Giải tán: quỹ chia đều thành viên, kho về bang chủ, khu vực thả tự do.</div>`
          : `<button class="gd-btn alt" data-gd-act="leave">Rời bang</button>`}
        </div>
      </div>`;
  }

  function renderMembers(g) {
    const perms = new Set(g.myPerms ?? []);
    const rows = (g.membersList ?? []).map((m) => `
      <div class="gd-member">
        <span class="gd-dot ${m.online ? "on" : ""}"></span>
        <span class="gd-minfo">
          <span class="gd-mname">${escGd(m.name)}</span>
          <span class="gd-muted">Lv${m.level} · ${escGd(m.roleLabel)}${m.online ? ` · ${escGd(GD_AREAS[m.area] ?? m.area ?? "")}` : " · offline"}</span>
          <div class="gd-muted">Đóng góp ${fmt(m.contribution)} (tuần ${fmt(m.contribWeek)}) · ${m.points} điểm${m.warns ? ` · ⚠️ ${m.warns}` : ""}</div>
        </span>
        ${perms.has("role") && m.role !== "leader" ? `
          <select class="gd-select" data-gd-role="${escGd(m.name)}" style="min-height:34px;padding:4px 6px">
            ${GD_ROLES.filter(([r]) => r !== "leader").map(([r, label]) =>
              `<option value="${r}" ${m.role === r ? "selected" : ""}>${label}</option>`).join("")}
          </select>` : ""}
        ${perms.has("discipline") && m.role !== "leader" ? `
          <button class="gd-btn small alt" data-gd-act="warn" data-name="${escGd(m.name)}">⚠️</button>
          <button class="gd-btn small alt" data-gd-act="mute" data-name="${escGd(m.name)}">🔇</button>` : ""}
        ${g.myRole === "leader" && m.role !== "leader" ? `
          <button class="gd-btn small alt" data-gd-act="transfer" data-name="${escGd(m.name)}">👑 Chuyển</button>` : ""}
        ${perms.has("kick") && m.role !== "leader" ? `
          <button class="gd-btn small" data-gd-act="kick" data-name="${escGd(m.name)}">Trục xuất</button>` : ""}
      </div>`).join("");
    const apps = (g.applications ?? []).map((app) => `
      <div class="gd-rank"><span style="flex:1"><b>${escGd(app.name)}</b>
        <span class="gd-muted">${escGd(app.text ?? "")}</span></span>
        <button class="gd-btn small" data-gd-act="app-accept" data-id="${escGd(app.id)}">Duyệt</button>
        <button class="gd-btn small alt" data-gd-act="app-reject" data-id="${escGd(app.id)}">Từ chối</button>
      </div>`).join("");
    return `
      ${apps ? `<div class="gd-card"><h3>📥 Đơn xin gia nhập</h3>${apps}</div>` : ""}
      ${perms.has("invite") ? `<div class="gd-card"><h3>💌 Mời thành viên</h3>
        <div class="gd-row">
          <input class="gd-input" data-gd="invite-name" placeholder="Tên người chơi">
          <button class="gd-btn" data-gd-act="invite">Mời vào bang</button>
        </div></div>` : ""}
      <div class="gd-card"><h3>👥 Thành viên (${g.members}/${g.memberCap})</h3>${rows}</div>`;
  }

  function renderFund(g) {
    const perms = new Set(g.myPerms ?? []);
    const wh = Object.entries(g.warehouse ?? {}).map(([item, qty]) =>
      `<div class="gd-rank"><span style="flex:1">📦 <b>${escGd(item)}</b></span><b>×${qty}</b></div>`).join("");
    return `
      <div class="gd-card"><h3>💰 Quỹ bang: ${fmt(g.fund)}</h3>
        <div class="gd-row">
          <input class="gd-input" data-gd="donate-amount" type="number" min="1000" step="1000" placeholder="Số tiền đóng góp">
          <button class="gd-btn" data-gd-act="donate">Đóng góp</button>
        </div>
        <div class="gd-muted">Đóng góp tăng EXP/cấp bang + tiến độ nhiệm vụ. Tối thiểu 1.000đ.</div>
        ${perms.has("fundWithdraw") ? `<div class="gd-row" style="margin-top:8px">
          <input class="gd-input" data-gd="withdraw-amount" type="number" min="1" placeholder="Số tiền rút quỹ">
          <input class="gd-input" data-gd="withdraw-reason" maxlength="120" placeholder="Lý do (ghi nhật ký)">
          <button class="gd-btn alt" data-gd-act="fund-withdraw">Rút quỹ</button>
        </div>
        <div class="gd-muted">Trần rút/ngày của bạn: ${g.myRole === "leader" ? "không trần ngày, ≤80% quỹ/lần" : fmt(g.withdrawDailyCap ?? 0) + ", ≤50% quỹ/lần"}. Quản trị khác được thông báo.</div>` : ""}
      </div>
      <div class="gd-card"><h3>🏪 Kho bang (${g.warehouseTotal ?? 0}/${g.warehouseCap ?? 0} món)</h3>
        ${wh || '<div class="gd-muted">Kho trống — gửi hàng vào kho chung của bang.</div>'}
        <div class="gd-row" style="margin-top:8px">
          <input class="gd-input" data-gd="wh-item" placeholder="Mã món (vd tra-da)">
          <input class="gd-input" data-gd="wh-qty" type="number" min="1" max="500" value="10" style="flex:0 1 90px">
        </div>
        <div class="gd-row" style="margin-top:8px">
          <button class="gd-btn" data-gd-act="wh-deposit">📥 Gửi kho</button>
          <button class="gd-btn alt" data-gd-act="wh-withdraw">📤 Lấy kho (trần ${g.warehouseDailyCap ?? 20}/ngày)</button>
        </div>
      </div>
      <div class="gd-card"><h3>🏯 Trụ sở: ${escGd(g.hqName)} (cấp ${g.hqLevel})</h3>
        <div class="gd-muted">Nâng cấp tăng sức chứa thành viên/kho. Cần cấp bang ${g.hqNeedLevel}, phí quỹ ${fmt(g.hqCost)}.</div>
        ${perms.has("hq") ? `<button class="gd-btn gold" data-gd-act="hq-upgrade" style="margin-top:8px">⬆️ Nâng trụ sở</button>` : ""}
      </div>`;
  }

  function renderQuests(g) {
    const rows = (g.quests ?? []).map((q) => {
      const pct = Math.min(100, Math.round(q.progress / Math.max(1, q.target) * 100));
      return `<div class="gd-card" style="margin:6px 0">
        <div class="gd-row"><b style="flex:1">${q.period === "week" ? "🗓️" : "☀️"} ${escGd(q.name)}</b>
          <span class="gd-muted">${Number(q.progress).toLocaleString("vi-VN")}/${Number(q.target).toLocaleString("vi-VN")}</span></div>
        <div class="gd-bar"><i style="width:${pct}%"></i></div>
        <div class="gd-row"><span class="gd-muted" style="flex:1">Thưởng ${fmt(q.rewardCash)} từ quỹ + ${q.rewardExp} EXP bang</span>
          <button class="gd-btn small" data-gd-act="quest-claim" data-id="${escGd(q.id)}"
            ${q.claimable ? "" : "disabled"}>${q.claimed ? "Đã nhận ✓" : "Nhận thưởng"}</button></div>
      </div>`;
    }).join("");
    return `<div class="gd-banner">Nhiệm vụ tính tiến độ cả bang (đóng góp/gửi kho/chat/bán hàng/PvP/boss/chiến bang). Mỗi thành viên nhận thưởng 1 lần/kỳ.</div>${rows}`;
  }

  function renderWar(g) {
    const perms = new Set(g.myPerms ?? []);
    const terr = S.territories.map((t) => `
      <div class="gd-rank"><span style="flex:1">${escGd(t.label)}
        <span class="gd-muted">${t.owner ? `— ${escGd(t.owner)}` : "— chưa có chủ"}</span></span>
        ${!t.owner && perms.has("warDeclare")
          ? `<button class="gd-btn small" data-gd-act="territory-take" data-area="${escGd(t.area)}">Chiếm (100k quỹ)</button>` : ""}
      </div>`).join("");
    const wars = S.wars.map((w) => `
      <div class="gd-card" style="margin:6px 0">
        <b>${escGd(w.attacker)} ⚔️ ${escGd(w.defender)}</b>
        <div class="gd-muted">${escGd(w.areaLabel)} · cược ${fmt(w.stake)}/bên · ` +
        `${w.state === "pending" ? "chờ chấp nhận" : w.state === "active"
          ? `đang chiến ${w.scoreA}–${w.scoreD}, kết thúc ${new Date(w.endsAt).toLocaleTimeString("vi-VN")}`
          : w.state === "done" ? `kết thúc ${w.scoreA}–${w.scoreD}${w.winner ? `, thắng: ${escGd(w.winner)}` : ", hòa"}`
          : w.state}</div>
        <div class="gd-row" style="margin-top:6px">
          ${w.state === "pending" && w.defender === g.name && perms.has("warDeclare") ? `
            <button class="gd-btn small" data-gd-act="war-accept" data-id="${escGd(w.id)}">Chấp nhận (ký quỹ ${fmt(w.stake)})</button>
            <button class="gd-btn small alt" data-gd-act="war-decline" data-id="${escGd(w.id)}">Từ chối</button>` : ""}
          ${w.state === "active" ? `<span class="gd-muted">Đứng đúng khu ${escGd(w.areaLabel)} rồi thắng PvP/battle để ghi điểm cho bang.</span>` : ""}
        </div>
      </div>`).join("");
    const targets = S.list.filter((x) => x.name !== g.name)
      .map((x) => `<option value="${escGd(x.name)}">${escGd(x.name)} Lv${x.level}</option>`).join("");
    return `
      <div class="gd-card"><h3>🗺️ Khu vực tranh đoạt</h3>${terr || '<div class="gd-muted">Đang tải…</div>'}</div>
      ${perms.has("warDeclare") ? `<div class="gd-card"><h3>⚔️ Thách chiến bang</h3>
        <div class="gd-row">
          <select class="gd-select" data-gd="war-target" style="flex:1">${targets}</select>
          <select class="gd-select" data-gd="war-area" style="flex:1">
            ${Object.entries(GD_AREAS).map(([id, label]) =>
              `<option value="${id}">${label}</option>`).join("")}
          </select>
        </div>
        <div class="gd-row" style="margin-top:8px">
          <input class="gd-input" data-gd="war-stake" type="number" min="100000" max="50000000" step="100000" value="1000000">
          <button class="gd-btn" data-gd-act="war-declare">Thách đấu</button>
        </div>
        <div class="gd-muted">Ký quỹ từ quỹ bang; bên thắng nhận 90% tổng cược + khu vực, hòa hoàn 45%/bên. Trận kéo dài 30 phút.</div>
      </div>` : ""}
      <div class="gd-card"><h3>🏟️ Trận chiến của bang</h3>${wars || '<div class="gd-muted">Chưa có trận nào.</div>'}</div>`;
  }

  function renderRank() {
    const sorts = [["level", "Cấp/EXP"], ["fund", "Quỹ"], ["members", "Thành viên"],
      ["wins", "Chiến thắng"], ["warPoints", "Điểm chiến"]];
    const rows = S.list.map((g) => `
      <div class="gd-rank">
        <span class="gd-ranknum">${g.rank === 1 ? "🥇" : g.rank === 2 ? "🥈" : g.rank === 3 ? "🥉" : g.rank}</span>
        <span>${gdFlagChipHtml(gdSanitizeSummary(g.summary))}</span>
        <span style="flex:1;min-width:0"><b style="color:${escGd(g.nameColor)}">${escGd(g.name)}</b>
          <span class="gd-muted">Lv${g.level} ${escGd(g.tier)} · ${g.members} thành viên · Quỹ ${fmt(g.fund)} · ${g.wins} thắng</span></span>
      </div>`).join("");
    return `<div class="gd-card"><h3>🏆 Xếp hạng bang</h3>
      <div class="gd-row">${sorts.map(([key, label]) =>
        `<button class="gd-btn small ${S.sort === key ? "" : "alt"}" data-gd-act="rank-sort" data-sort="${key}">${label}</button>`).join("")}
      </div>
      <div style="margin-top:8px">${rows || '<div class="gd-muted">Chưa có bang nào.</div>'}</div>
    </div>`;
  }

  function renderFlag(g) {
    const perms = new Set(g.myPerms ?? []);
    const draft = S.flagDraft ?? { ...g.flag };
    const canEdit = perms.has("flag");
    const swatches = (field) => GD_COLORS.map((c) =>
      `<button class="gd-swatch ${draft[field] === c ? "sel" : ""}" data-gd-act="flag-color"
        data-field="${field}" data-color="${c}" style="background:${c}" aria-label="${c}"
        ${canEdit ? "" : "disabled"}></button>`).join("");
    const emblems = Object.entries(GD_EMBLEMS).map(([id, icon]) =>
      `<button class="gd-emblem ${draft.emblem === id ? "sel" : ""}" data-gd-act="flag-emblem"
        data-emblem="${id}" ${canEdit ? "" : "disabled"}>${icon}</button>`).join("");
    const options = (catalog, labels, field) => Object.entries(catalog).map(([id, need]) =>
      `<option value="${id}" ${draft[field] === id ? "selected" : ""} ${g.level < need ? "disabled" : ""}>
        ${labels[id]}${g.level < need ? ` (Lv${need})` : ""}</option>`).join("");
    return `
      <div class="gd-flagwrap"><canvas data-gd="flag-preview" width="640" height="400"></canvas></div>
      <div class="gd-muted" style="text-align:center">🚩 Cờ hiện sau lưng thành viên, trên gian hàng, nhà bang/trụ sở và chip cạnh tên ở mọi nơi. Tên bang màu theo hạng ${escGd(g.tier)}.</div>
      ${canEdit ? "" : '<div class="gd-banner">Chỉ bang chủ/phó bang mới sửa cờ được.</div>'}
      <div class="gd-card"><h3>🎨 Màu chính</h3><div class="gd-swatches">${swatches("color")}</div>
        <h3 style="margin-top:12px">🎨 Màu phụ</h3><div class="gd-swatches">${swatches("color2")}</div>
        <h3 style="margin-top:12px">🏮 Huy hiệu</h3><div class="gd-emblems">${emblems}</div>
        <div class="gd-row" style="margin-top:12px">
          <label class="gd-muted">Viền <select class="gd-select" data-gd="flag-border" ${canEdit ? "" : "disabled"}>
            ${options(GD_BORDERS, GD_BORDER_LABEL, "border")}</select></label>
          <label class="gd-muted">Họa tiết <select class="gd-select" data-gd="flag-pattern" ${canEdit ? "" : "disabled"}>
            ${options(GD_PATTERNS, GD_PATTERN_LABEL, "pattern")}</select></label>
          <label class="gd-muted"><input type="checkbox" data-gd="flag-back" ${draft.showBack ? "checked" : ""}
            ${canEdit ? "" : "disabled"}> Hiện cờ sau lưng</label>
        </div>
        ${canEdit ? `<div class="gd-row" style="margin-top:12px">
          <button class="gd-btn" data-gd-act="flag-save">Lưu cờ (phí quỹ 20.000đ)</button>
          <button class="gd-btn alt" data-gd-act="flag-reset">Hoàn tác</button>
        </div>` : ""}
      </div>`;
  }

  function renderLog(g) {
    const rows = (g.logs ?? []).map((entry) => `
      <div class="gd-rank"><span style="flex:1">${escGd(entry.text)}
        <div class="gd-muted">${new Date(entry.ts).toLocaleString("vi-VN")} · ${escGd(entry.kind)}` +
        `${entry.amount ? ` · ${entry.amount > 0 ? "+" : ""}${fmt(entry.amount)}` : ""}` +
        `${entry.itemId ? ` · ${escGd(entry.itemId)} ×${entry.qty}` : ""}</div></span></div>`).join("");
    return `<div class="gd-card"><h3>🧾 Nhật ký bang (quỹ/kho/thành viên/chiến)</h3>
      ${rows || '<div class="gd-muted">Chưa có hoạt động nào.</div>'}</div>`;
  }

  function render() {
    if (!S.open) return;
    renderHead();
    renderTabs();
    renderLoading();
    let html = "";
    if (S.error) html += `<div class="gd-banner">⚠️ ${escGd(S.error)}</div>`;
    if (!S.my) {
      html += renderNoGuild();
    } else if (S.tab === "overview") html += renderOverview(S.my);
    else if (S.tab === "members") html += renderMembers(S.my);
    else if (S.tab === "fund") html += renderFund(S.my);
    else if (S.tab === "quests") html += renderQuests(S.my);
    else if (S.tab === "war") html += renderWar(S.my);
    else if (S.tab === "rank") html += renderRank();
    else if (S.tab === "flag") html += renderFlag(S.my);
    else if (S.tab === "log") html += renderLog(S.my);
    body.innerHTML = html;
    if (S.tab === "flag" && S.my) startFlagPreview();
    else stopFlagPreview();
  }

  // Xem trước cờ sóng: vẽ cờ ra canvas phụ rồi cắt lát dọc lệch sin.
  function startFlagPreview() {
    stopFlagPreview();
    const canvas = body.querySelector('[data-gd="flag-preview"]');
    if (!canvas || !S.my) return;
    const off = document.createElement("canvas");
    off.width = 640; off.height = 400;
    const draft = S.flagDraft ?? S.my.flag;
    gdDrawFlag(off.getContext("2d"), 640, 400, draft, S.my.name, S.my.level);
    const ctx = canvas.getContext("2d");
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const draw = (t) => {
      ctx.clearRect(0, 0, 640, 400);
      const slices = 40;
      const sw = 640 / slices;
      for (let i = 0; i < slices; i++) {
        const u = i / slices;
        const dy = reduced ? 0 : Math.sin(t / 280 + u * 5.2) * 14 * u * u;
        const shadeA = reduced ? 0 : Math.cos(t / 280 + u * 5.2) * 0.13 * u;
        ctx.drawImage(off, i * sw, 0, sw + 1, 400, i * sw, dy, sw + 1, 400);
        if (shadeA !== 0) {
          ctx.fillStyle = shadeA > 0
            ? `rgba(255,255,255,${shadeA})` : `rgba(0,0,0,${-shadeA})`;
          ctx.fillRect(i * sw, dy, sw + 1, 400);
        }
      }
      if (!reduced && S.open && S.tab === "flag") {
        S.raf = requestAnimationFrame(draw);
      }
    };
    S.raf = requestAnimationFrame(draw);
  }
  function stopFlagPreview() {
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0;
  }

  const val = (sel) => body.querySelector(`[data-gd="${sel}"]`)?.value?.trim() ?? "";
  const numVal = (sel) => Number(val(sel)) || 0;

  async function act(action, payload, successText) {
    if (S.busy) return null;
    S.busy = true;
    try {
      const res = await call(action, payload);
      if (res?.ok) {
        if (successText) toast(successText);
        await refresh(false);
        if (S.tab === "rank" || !S.my) await loadList();
        if (S.tab === "war") await loadWar();
        render();
      }
      return res;
    } finally {
      S.busy = false;
    }
  }

  root.addEventListener("click", (ev) => {
    const tabBtn = ev.target.closest("[data-gd-tab]");
    if (tabBtn) {
      S.tab = tabBtn.dataset.gdTab;
      render();
      body.scrollTop = 0;
      if (S.tab === "rank" || !S.my) void loadList();
      if (S.tab === "war") { void loadList(); void loadWar(); }
      if (S.tab === "overview") void loadChat();
      return;
    }
    if (ev.target.closest('[data-gd="close"]') || ev.target === root) {
      close();
      return;
    }
    const btn = ev.target.closest("[data-gd-act]");
    if (!btn || btn.disabled) return;
    const kind = btn.dataset.gdAct;
    const name = btn.dataset.name ?? "";
    const id = btn.dataset.id ?? "";
    switch (kind) {
      case "create":
        void act("gdCreate", {
          name: val("create-name"), desc: val("create-desc"),
          joinMode: val("create-mode") || "apply",
          flag: S.createDraft ?? GD_DEFAULT_FLAG,
        }, "🏮 Đã lập bang!");
        break;
      case "join":
        void act("gdJoin", { name }, `🏮 Đã vào bang ${name}!`);
        break;
      case "apply":
        void act("gdApply", { name, text: "Cho mình gia nhập bang nhé!" },
          "📥 Đã nộp đơn xin vào bang");
        break;
      case "search":
        void (async () => {
          const res = await call("gdList", { q: val("search"), limit: 50 },
            { sync: false });
          if (res?.ok) S.list = res.guilds ?? [];
          render();
        })();
        break;
      case "invite-accept":
        void act("gdInviteRespond", { id, accept: true }, "🏮 Đã vào bang!");
        break;
      case "invite-decline":
        void act("gdInviteRespond", { id, accept: false }, "Đã từ chối lời mời");
        break;
      case "app-accept":
        void act("gdApplyRespond", { id, accept: true }, "✅ Đã duyệt thành viên mới");
        break;
      case "app-reject":
        void act("gdApplyRespond", { id, accept: false }, "Đã từ chối đơn");
        break;
      case "invite":
        void act("gdInvite", { target: val("invite-name") }, "💌 Đã gửi lời mời");
        break;
      case "kick":
        if (window.confirm(`Trục xuất ${name} khỏi bang? (cấm vào lại 24h)`)) {
          void act("gdKick", { target: name, reason: "" }, `Đã trục xuất ${name}`);
        }
        break;
      case "warn":
        void act("gdDiscipline", { target: name, kind: "warn" }, `⚠️ Đã cảnh cáo ${name}`);
        break;
      case "mute":
        void act("gdDiscipline", { target: name, kind: "mute", qty: 1 },
          `🔇 Đã cấm chat ${name} 1 giờ`);
        break;
      case "transfer":
        if (window.confirm(`Chuyển bang chủ cho ${name}?`)) {
          void act("gdTransferLeader", { target: name }, `👑 ${name} là bang chủ mới`);
        }
        break;
      case "leave":
        if (window.confirm("Rời bang thật không?")) {
          void act("gdLeave", {}, "Đã rời bang");
        }
        break;
      case "disband":
        void act("gdDisband", { confirm: val("disband-confirm") },
          "Bang đã giải tán, quỹ đã chia đều");
        break;
      case "rename":
        void act("gdRename", { name: val("rename") }, "✏️ Đã đổi tên bang");
        break;
      case "notice-set":
        void act("gdNoticeSet", { notice: val("notice") }, "📣 Đã đăng thông báo bang");
        break;
      case "settings":
        void act("gdSettings", {
          joinMode: val("join-mode"), minLevel: numVal("min-level") || 1,
        }, "⚙️ Đã lưu cài đặt bang");
        break;
      case "donate":
        void act("gdDonate", { amount: numVal("donate-amount") },
          "💰 Đã đóng góp quỹ bang");
        break;
      case "fund-withdraw":
        void act("gdFundWithdraw", {
          amount: numVal("withdraw-amount"), reason: val("withdraw-reason"),
        }, "💸 Đã rút quỹ (đã ghi nhật ký)");
        break;
      case "wh-deposit":
        void act("gdWarehouseDeposit",
          { itemId: val("wh-item"), qty: numVal("wh-qty") }, "📥 Đã gửi kho bang");
        break;
      case "wh-withdraw":
        void act("gdWarehouseWithdraw",
          { itemId: val("wh-item"), qty: numVal("wh-qty") }, "📤 Đã lấy từ kho bang");
        break;
      case "hq-upgrade":
        void act("gdHQUpgrade", {}, "🏯 Trụ sở bang đã nâng cấp!");
        break;
      case "quest-claim":
        void act("gdQuestClaim", { questId: id }, "🎁 Đã nhận thưởng nhiệm vụ bang");
        break;
      case "welfare":
        void act("gdWelfareClaim", { kind: btn.dataset.kind },
          "🎁 Đã nhận phúc lợi bang");
        break;
      case "chat-send": {
        const text = val("chat-text");
        if (text) {
          void (async () => {
            const res = await call("gdChat", { text });
            if (res?.ok) await loadChat();
          })();
        }
        break;
      }
      case "notify-read":
        void act("gdNotifyRead", {}, "Đã đánh dấu thông báo đã đọc");
        break;
      case "rank-sort":
        S.sort = btn.dataset.sort;
        void loadList();
        break;
      case "territory-take":
        void act("gdTerritoryTake", { area: btn.dataset.area },
          "🗺️ Đã chiếm khu vực cho bang!");
        break;
      case "war-declare":
        void act("gdWarDeclare", {
          target: val("war-target"), area: val("war-area"),
          stake: numVal("war-stake"),
        }, "⚔️ Đã thách chiến bang!");
        break;
      case "war-accept":
        void act("gdWarRespond", { warId: id, accept: true },
          "⚔️ Chiến bang bắt đầu — 30 phút!");
        break;
      case "war-decline":
        void act("gdWarRespond", { warId: id, accept: false },
          "Đã từ chối thách đấu");
        break;
      case "flag-color":
        if (S.flagDraft) S.flagDraft[btn.dataset.field] = btn.dataset.color;
        render();
        break;
      case "flag-emblem":
        if (S.flagDraft) S.flagDraft.emblem = btn.dataset.emblem;
        render();
        break;
      case "flag-reset":
        S.flagDraft = S.my ? { ...S.my.flag } : null;
        render();
        break;
      case "flag-save":
        void (async () => {
          const res = await act("gdFlagSet", { flag: S.flagDraft },
            "🚩 Cờ bang mới đã tung bay khắp phố!");
          if (res?.ok && S.my) S.flagDraft = { ...S.my.flag };
        })();
        break;
      default:
        break;
    }
  });

  root.addEventListener("change", (ev) => {
    const roleSel = ev.target.closest("[data-gd-role]");
    if (roleSel) {
      void act("gdRoleSet",
        { target: roleSel.dataset.gdRole, role: roleSel.value },
        "⭐ Đã bổ nhiệm chức vụ");
      return;
    }
    if (!S.flagDraft) return;
    if (ev.target.matches('[data-gd="flag-border"]')) {
      S.flagDraft.border = ev.target.value;
      render();
    } else if (ev.target.matches('[data-gd="flag-pattern"]')) {
      S.flagDraft.pattern = ev.target.value;
      render();
    } else if (ev.target.matches('[data-gd="flag-back"]')) {
      S.flagDraft.showBack = ev.target.checked;
    }
  });

  root.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && ev.target.matches('[data-gd="chat-text"]')) {
      root.querySelector('[data-gd-act="chat-send"]')?.click();
    }
    if (ev.key === "Escape") close();
  });

  async function open(tab = "overview") {
    S.open = true;
    S.tab = tab;
    root.classList.add("open");
    render();
    body.scrollTop = 0;
    await refresh(false);
    render();
    if (!S.my || S.tab === "rank") await loadList();
    if (S.tab === "war") await loadWar();
    if (S.tab === "overview" && S.my) await loadChat();
  }
  function close() {
    S.open = false;
    root.classList.remove("open");
    stopFlagPreview();
  }

  return {
    open, close, refresh, handlePush, applySnapshot, setSummary,
    summaryOf: (name) => summaries.get(name) ?? null,
    mySummary: () => (deps.myName ? summaries.get(deps.myName()) ?? null : null),
    state: () => ({
      open: S.open, tab: S.tab, myGuild: S.my?.name ?? null,
      summaries: summaries.size, error: S.error,
    }),
  };
}
