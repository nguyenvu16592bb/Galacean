/**
 * world/guild-flag.ts — CỜ BANG 3D + NHÃN TÊN BANG TRÊN ĐẦU (module
 * riêng, giai đoạn 1: chưa nối main.ts — xem docs/guild/INTEGRATION.md).
 *
 * - Cờ 3D bay phấp phới: cột + vải plane phân đoạn sóng theo vertex,
 *   texture vẽ canvas theo cờ bang (màu/huy hiệu/viền/họa tiết/tên),
 *   dùng chung texture/material theo flagKey nên đông người cùng bang
 *   không nhân bản bộ nhớ. Gắn sau lưng nhân vật, trên gian hàng, nhà
 *   bang/trụ sở (preset back/stall/hq/banner).
 * - Nhãn xếp tầng không chồng chữ: dòng bang (chip cờ + [Tên bang]
 *   Lv + chức) trên cùng, rồi danh hiệu, rồi Lv + tên — LOD đông người
 *   tự rút gọn: 0 đầy đủ, 1 gọn (bỏ danh hiệu), 2 tối giản (tên + chấm
 *   huy hiệu), 3 ẩn. Chữ mobile nhỏ, một dòng mỗi tầng, ellipsis.
 * - Catalog màu/huy hiệu/viền/họa tiết KHỚP server-go/guild_pro.go
 *   (server validate; sửa ở đây phải sửa cả Go + mapgame/guild-core.js).
 */
import {
  Color, Engine, Entity, MeshRenderer, PBRMaterial, PrimitiveMesh, Texture2D,
} from "@galacean/engine";

export interface GuildFlag {
  color: string;
  color2: string;
  emblem: string;
  border: string;
  pattern: string;
  showBack: boolean;
}

export interface GuildSummary {
  name: string;
  level: number;
  role: string;
  roleLabel?: string;
  tier?: string;
  nameColor?: string;
  flag: GuildFlag;
  flagRev: number;
  emblemIcon?: string;
  members?: number;
  hqLevel?: number;
  welfarePct?: number;
}

export const GUILD_FLAG_COLORS = [
  "#c62828", "#ad1457", "#6a1b9a", "#283593", "#1565c0", "#00838f",
  "#2e7d32", "#558b2f", "#f9a825", "#ef6c00", "#4e342e", "#37474f",
  "#880e4f", "#1a237e", "#004d40", "#33691e", "#ff8f00", "#bf360c",
  "#263238", "#f5f5f5",
];

export const GUILD_EMBLEMS: Record<string, string> = {
  lantern: "🏮", dragon: "🐉", tiger: "🐯", eagle: "🦅", lotus: "🪷",
  sword: "⚔️", shield: "🛡️", coin: "🪙", star: "⭐", moon: "🌙",
  sun: "☀️", wave: "🌊", mountain: "⛰️", phoenix: "🔥", crown: "👑",
  gem: "💎", cart: "🛒", tea: "🍵", flower: "🌸", bamboo: "🎋",
};

export const GUILD_BORDERS: Record<string, number> = {
  none: 1, thin: 1, double: 5, gold: 10, flame: 20, dragon: 35,
  royal: 50, celestial: 80, legend: 120, mythic: 170,
};

export const GUILD_PATTERNS: Record<string, number> = {
  plain: 1, stripe: 1, diagonal: 5, sunburst: 10, waves: 20,
  clouds: 35, scales: 50, stars: 80,
};

export const GUILD_ROLE_LABEL: Record<string, string> = {
  leader: "👑 Bang chủ", vice: "⭐ Phó bang", elder: "🏮 Trưởng lão",
  elite: "⚔️ Tinh anh", member: "🧺 Thành viên",
};
export const GUILD_ROLE_ICON: Record<string, string> = {
  leader: "👑", vice: "⭐", elder: "🏮", elite: "⚔️", member: "",
};

/** Hạng bang theo cấp — màu tên bang (khớp gdTier phía Go). */
export function guildTier(level: number): { name: string; color: string } {
  if (level >= 170) return { name: "Huyền thoại", color: "#ffd700" };
  if (level >= 120) return { name: "Đỏ", color: "#ff5252" };
  if (level >= 80) return { name: "Vàng", color: "#ffb300" };
  if (level >= 50) return { name: "Tím", color: "#ba68c8" };
  if (level >= 25) return { name: "Xanh dương", color: "#42a5f5" };
  if (level >= 10) return { name: "Xanh lá", color: "#66bb6a" };
  return { name: "Thường", color: "#eceff1" };
}

export const DEFAULT_GUILD_FLAG: GuildFlag = {
  color: "#c62828", color2: "#f9a825", emblem: "lantern",
  border: "thin", pattern: "stripe", showBack: true,
};

/** Chuẩn hóa cờ từ server/presence (mã lạ -> mặc định, không vỡ nhãn). */
export function sanitizeGuildFlag(raw: unknown): GuildFlag {
  const f = (raw ?? {}) as Partial<GuildFlag>;
  const color = String(f.color ?? "").toLowerCase();
  const color2 = String(f.color2 ?? "").toLowerCase();
  return {
    color: GUILD_FLAG_COLORS.includes(color) ? color : DEFAULT_GUILD_FLAG.color,
    color2: GUILD_FLAG_COLORS.includes(color2) ? color2 : DEFAULT_GUILD_FLAG.color2,
    emblem: GUILD_EMBLEMS[String(f.emblem)] ? String(f.emblem) : "lantern",
    border: GUILD_BORDERS[String(f.border)] ? String(f.border) : "thin",
    pattern: GUILD_PATTERNS[String(f.pattern)] ? String(f.pattern) : "stripe",
    showBack: f.showBack !== false,
  };
}

/** Chuẩn hóa guildSummary từ snapshot/push; null nếu không có bang. */
export function sanitizeGuildSummary(raw: unknown): GuildSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  const name = String(s.name ?? "").trim();
  if (!name) return null;
  const level = Math.max(1, Math.min(200, Number(s.level) || 1));
  const tier = guildTier(level);
  return {
    name, level,
    role: GUILD_ROLE_LABEL[String(s.role)] ? String(s.role) : "member",
    roleLabel: String(s.roleLabel ?? GUILD_ROLE_LABEL[String(s.role)] ?? ""),
    tier: String(s.tier ?? tier.name),
    nameColor: String(s.nameColor ?? tier.color),
    flag: sanitizeGuildFlag(s.flag),
    flagRev: Number(s.flagRev) || 0,
    emblemIcon: String(s.emblemIcon ?? GUILD_EMBLEMS[sanitizeGuildFlag(s.flag).emblem]),
    members: Number(s.members) || 0,
    hqLevel: Number(s.hqLevel) || 0,
    welfarePct: Number(s.welfarePct) || 0,
  };
}

export function guildFlagKey(summary: GuildSummary | null): string {
  if (!summary) return "";
  const f = summary.flag;
  return [summary.name, summary.level, summary.role, summary.flagRev,
    f.color, f.color2, f.emblem, f.border, f.pattern, f.showBack].join("|");
}

const esc = (s: unknown): string => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

/** Chip cờ mini (HTML) dùng trong nhãn/chat/xếp hạng/hồ sơ/bảng tương tác. */
export function guildFlagChipHtml(summary: GuildSummary): string {
  const f = summary.flag;
  const icon = summary.emblemIcon ?? GUILD_EMBLEMS[f.emblem] ?? "🏮";
  return `<span class="gd-chip" style="background:linear-gradient(135deg,${f.color} 55%,${f.color2});border-color:${f.color2}">${esc(icon)}</span>`;
}

/**
 * Dòng bang trên nhãn đầu. lod 0: chip + [Tên] LvX + icon chức;
 * lod 1: chip + [Tên] gọn; lod 2: chỉ chip nhỏ (gắn cạnh tên).
 */
export function guildLineHtml(summary: GuildSummary | null, lod = 0): string {
  if (!summary) return "";
  const color = summary.nameColor ?? guildTier(summary.level).color;
  if (lod >= 2) return guildFlagChipHtml(summary);
  const roleIcon = GUILD_ROLE_ICON[summary.role] ?? "";
  const detail = lod === 0
    ? ` <span class="gd-lv">Lv${summary.level}</span>${roleIcon ? ` ${roleIcon}` : ""}`
    : "";
  return `<span class="gd-line" style="color:${color}">` +
    `${guildFlagChipHtml(summary)}[${esc(summary.name)}]${detail}</span>`;
}

export interface NameplateOpts {
  name: string;
  level: number;
  titleName?: string;
  titleIcon?: string;
  titleColor?: string;
  titleGlow?: boolean;
  guild?: GuildSummary | null;
  couple?: boolean;
  lod?: number; // 0 đầy đủ, 1 gọn, 2 tối giản
}

/**
 * Nhãn trên đầu xếp tầng gọn, không chồng chữ:
 *   [chip Cờ][Tên bang] LvX 👑     <- dòng bang (màu hạng bang)
 *   🏮 Danh hiệu                    <- bỏ ở lod>=1 khi đông
 *   Lv30 · Tên người chơi           <- lod 2: chip + Lv + tên 1 dòng
 * Caller chỉ ghi innerHTML khi khóa (tên/cấp/danh hiệu/flagRev/lod) đổi.
 */
export function buildNameplateHtml(opts: NameplateOpts): string {
  const lod = opts.lod ?? 0;
  const nameLine = `<span class="name-line">Lv${opts.level} · ${esc(opts.name)}</span>`;
  if (lod >= 2) {
    return `<span class="name-line">${opts.guild ? guildLineHtml(opts.guild, 2) : ""}` +
      `Lv${opts.level} · ${esc(opts.name)}</span>`;
  }
  const parts: string[] = [];
  if (opts.guild) parts.push(guildLineHtml(opts.guild, lod));
  if (lod === 0 && opts.titleName) {
    parts.push(`<span class="title-line${opts.titleGlow ? " title-glow" : ""}"` +
      ` style="color:${esc(opts.titleColor ?? "#eceff1")}">` +
      `${esc(opts.titleIcon ?? "")} ${esc(opts.titleName)}</span>`);
  }
  parts.push(nameLine);
  if (opts.couple && lod === 0) {
    parts.push('<span class="couple">💕 Cặp đôi của bạn</span>');
  }
  return parts.join("");
}

export function nameplateKey(opts: NameplateOpts): string {
  return [opts.name, opts.level, opts.titleName ?? "", opts.couple ? 1 : 0,
    opts.lod ?? 0, guildFlagKey(opts.guild ?? null)].join("|");
}

/**
 * LOD nhãn theo khoảng cách + mật độ đông người (khớp ngưỡng detailDist
 * của main.ts: đông >24 người thu hẹp dần). self/bạn/bang mình luôn
 * đầy đủ. Trả 0/1/2/3(ẩn nhãn, caller display:none).
 */
export function labelLodFor(opts: {
  dist: number; crowd: number; self?: boolean; sameGuild?: boolean;
  friend?: boolean; quality?: number;
}): number {
  if (opts.self) return 0;
  const crowd = opts.crowd;
  const fullDist = crowd > 24 ? 7 : crowd > 16 ? 9 : crowd > 8 ? 12 : 16;
  const compactDist = fullDist * 1.9;
  const minimalDist = crowd > 24 ? 22 : 30;
  let lod = opts.dist <= fullDist ? 0
    : opts.dist <= compactDist ? 1
    : opts.dist <= minimalDist ? 2 : 3;
  if ((opts.sameGuild || opts.friend) && lod > 0 && lod < 3) lod -= 1;
  if ((opts.quality ?? 2) === 0 && lod === 0 && crowd > 16) lod = 1;
  return lod;
}

/** Chi tiết cờ sau lưng theo LOD/đông người: 2 sóng đủ, 1 sóng thưa, 0 tĩnh/ẩn. */
export function flagDetailFor(opts: {
  dist: number; crowd: number; self?: boolean; quality?: number;
}): number {
  if (opts.self) return 2;
  const nearDist = opts.crowd > 24 ? 6 : opts.crowd > 16 ? 8 : 12;
  if (opts.dist <= nearDist) return (opts.quality ?? 2) === 0 ? 1 : 2;
  if (opts.dist <= nearDist * 1.8) return 1;
  return 0; // xa/đông: ẩn cờ sau lưng, nhãn vẫn còn chip cờ
}

/** CSS nhãn bang (main.ts chèn 1 lần khi tích hợp; guild-core tự chèn). */
export const GUILD_LABEL_CSS = `
.name-tag .gd-line{display:block;font-size:10.5px;font-weight:900;letter-spacing:.2px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:170px;
  text-shadow:0 1px 2px rgba(0,0,0,.85),0 0 6px rgba(0,0,0,.45)}
.name-tag .gd-line .gd-lv{font-size:9px;opacity:.92}
.gd-chip{display:inline-flex;align-items:center;justify-content:center;
  min-width:15px;height:12px;padding:0 2px;margin-right:3px;border:1px solid;
  border-radius:2px;font-size:9px;line-height:1;vertical-align:-1px;
  box-shadow:0 1px 2px rgba(0,0,0,.5)}
.name-tag .name-line .gd-chip{margin-right:4px}
body.crowded .name-tag .gd-line{font-size:9.5px;max-width:130px}
@media (max-width:430px){.name-tag .gd-line{font-size:10px;max-width:140px}
  body.crowded .name-tag .gd-line{font-size:9px;max-width:110px}}
`;

// ---------- Vẽ cờ lên canvas (texture 3D + preview panel) ----------

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
  return `rgb(${r},${g},${b})`;
}

/**
 * Vẽ cờ bang: nền + họa tiết + viền theo cấp + huy hiệu + tên bang.
 * Dùng cho texture cờ 3D và canvas xem trước trong panel quản lý bang.
 */
export function drawGuildFlag(
  ctx: CanvasRenderingContext2D, w: number, h: number,
  flag: GuildFlag, guildName: string, level: number,
): void {
  const f = sanitizeGuildFlag(flag);
  ctx.clearRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, shade(f.color, 1.18));
  grad.addColorStop(0.55, f.color);
  grad.addColorStop(1, shade(f.color, 0.72));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // Họa tiết nền bằng màu phụ.
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = f.color2;
  ctx.strokeStyle = f.color2;
  switch (f.pattern) {
    case "stripe":
      ctx.fillRect(0, h * 0.68, w, h * 0.16);
      ctx.globalAlpha = 0.5;
      ctx.fillRect(0, h * 0.86, w, h * 0.06);
      break;
    case "diagonal":
      ctx.beginPath();
      ctx.moveTo(0, h); ctx.lineTo(w * 0.62, 0); ctx.lineTo(w, 0);
      ctx.lineTo(w * 0.38, h); ctx.closePath(); ctx.fill();
      break;
    case "sunburst": {
      ctx.translate(w / 2, h / 2);
      for (let i = 0; i < 12; i++) {
        ctx.rotate(Math.PI / 6);
        ctx.globalAlpha = i % 2 ? 0.28 : 0.55;
        ctx.beginPath();
        ctx.moveTo(0, 0); ctx.lineTo(w * 0.75, -h * 0.09);
        ctx.lineTo(w * 0.75, h * 0.09); ctx.closePath(); ctx.fill();
      }
      break;
    }
    case "waves":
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
      break;
    case "clouds":
      for (let i = 0; i < 7; i++) {
        const cx = (i % 4) * w * 0.27 + w * 0.1;
        const cy = h * (0.18 + Math.floor(i / 4) * 0.55);
        ctx.globalAlpha = 0.32;
        ctx.beginPath();
        ctx.ellipse(cx, cy, w * 0.13, h * 0.09, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case "scales":
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 2;
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 7; col++) {
          ctx.beginPath();
          ctx.arc(col * w / 6 + (row % 2) * w / 12, row * h / 4,
            w / 11, 0, Math.PI);
          ctx.stroke();
        }
      }
      break;
    case "stars":
      ctx.globalAlpha = 0.9;
      ctx.font = `${Math.round(h * 0.13)}px sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (let i = 0; i < 9; i++) {
        const x = ((i * 37) % 90 + 5) / 100 * w;
        const y = ((i * 53) % 80 + 10) / 100 * h;
        ctx.fillText("✦", x, y);
      }
      break;
    default:
      break; // plain
  }
  ctx.restore();
  // Huy hiệu giữa cờ + vòng sáng.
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
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(GUILD_EMBLEMS[f.emblem] ?? "🏮", cx, cy + h * 0.02);
  ctx.restore();
  // Tên bang dưới huy hiệu (cờ lớn mới đọc rõ; cờ lưng vẫn có vệt chữ).
  if (guildName) {
    ctx.save();
    ctx.font = `900 ${Math.round(h * 0.13)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0,0,0,0.8)";
    ctx.shadowBlur = 4;
    ctx.fillStyle = "#ffffff";
    const label = guildName.length > 18 ? guildName.slice(0, 17) + "…" : guildName;
    ctx.fillText(label, cx, h * 0.86);
    ctx.restore();
  }
  // Viền theo cấp bang.
  ctx.save();
  const tier = guildTier(level);
  switch (f.border) {
    case "none":
      break;
    case "thin":
      ctx.lineWidth = Math.max(2, h * 0.03);
      ctx.strokeStyle = f.color2;
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2,
        w - ctx.lineWidth, h - ctx.lineWidth);
      break;
    case "double":
      ctx.lineWidth = Math.max(2, h * 0.028);
      ctx.strokeStyle = f.color2;
      ctx.strokeRect(h * 0.035, h * 0.035, w - h * 0.07, h - h * 0.07);
      ctx.strokeRect(h * 0.09, h * 0.09, w - h * 0.18, h - h * 0.18);
      break;
    case "gold": case "royal": case "legend": case "mythic": {
      ctx.lineWidth = Math.max(3, h * 0.055);
      ctx.strokeStyle = tier.color;
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2,
        w - ctx.lineWidth, h - ctx.lineWidth);
      ctx.lineWidth = Math.max(1.5, h * 0.02);
      ctx.strokeStyle = f.color2;
      ctx.strokeRect(h * 0.09, h * 0.09, w - h * 0.18, h - h * 0.18);
      // Góc trang trí.
      ctx.fillStyle = tier.color;
      for (const [gx, gy] of [[0, 0], [w, 0], [0, h], [w, h]] as const) {
        ctx.beginPath();
        ctx.arc(gx, gy, h * 0.07, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "flame": case "dragon": case "celestial": {
      ctx.lineWidth = Math.max(3, h * 0.045);
      ctx.strokeStyle = tier.color;
      ctx.setLineDash([h * 0.09, h * 0.05]);
      ctx.strokeRect(h * 0.04, h * 0.04, w - h * 0.08, h - h * 0.08);
      ctx.setLineDash([]);
      ctx.font = `${Math.round(h * 0.14)}px sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = tier.color;
      const deco = f.border === "flame" ? "🔥" : f.border === "dragon" ? "🐉" : "✨";
      ctx.fillText(deco, h * 0.11, h * 0.11);
      ctx.fillText(deco, w - h * 0.11, h * 0.11);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

// ---------- Cờ 3D Galacean ----------

export type GuildFlagKind = "back" | "stall" | "hq" | "banner";

export interface GuildFlagHandle {
  root: Entity;
  key: string;
  /** t: thời gian giây; detail 2 sóng đủ, 1 sóng thưa (caller throttle), 0 tĩnh. */
  update: (t: number, detail?: number) => void;
  setSummary: (summary: GuildSummary | null) => void;
  setVisible: (v: boolean) => void;
  setDetail: (level: number) => void;
  destroy: () => void;
}

const flagTexCache = new Map<string, PBRMaterial>();
function flagMaterial(engine: Engine, summary: GuildSummary): PBRMaterial {
  const key = guildFlagKey(summary);
  const hit = flagTexCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (ctx) drawGuildFlag(ctx, 256, 160, summary.flag, summary.name, summary.level);
  const tex = new Texture2D(engine, 256, 160);
  tex.setImageSource(canvas, 0, true, false);
  const m = new PBRMaterial(engine);
  m.baseTexture = tex;
  m.baseColor = new Color(1, 1, 1, 1);
  m.roughness = 0.9;
  m.metallic = 0;
  // Cache có trần: cờ đổi nhiều lần không phình bộ nhớ texture.
  if (flagTexCache.size > 64) flagTexCache.clear();
  flagTexCache.set(key, m);
  return m;
}

const poleMatCache = new Map<string, PBRMaterial>();
function solidMat(engine: Engine, hex: string): PBRMaterial {
  const hit = poleMatCache.get(hex);
  if (hit) return hit;
  const n = parseInt(hex.slice(1), 16);
  const m = new PBRMaterial(engine);
  m.baseColor = new Color(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255,
    (n & 255) / 255, 1);
  m.roughness = 0.65;
  m.metallic = 0.15;
  poleMatCache.set(hex, m);
  return m;
}

const PRESETS: Record<GuildFlagKind, {
  poleH: number; clothW: number; clothH: number; y: number; z: number;
  tilt: number; segX: number; segY: number;
}> = {
  // Sau lưng nhân vật (mặt +Z nên cờ ở -Z), cột nghiêng nhẹ.
  back: { poleH: 1.15, clothW: 0.62, clothH: 0.4, y: 0.62, z: -0.3, tilt: -8, segX: 10, segY: 6 },
  // Trên gian hàng/sạp.
  stall: { poleH: 1.7, clothW: 0.95, clothH: 0.58, y: 0, z: 0, tilt: 0, segX: 12, segY: 7 },
  // Trụ sở/nhà bang.
  hq: { poleH: 3.4, clothW: 1.9, clothH: 1.15, y: 0, z: 0, tilt: 0, segX: 14, segY: 8 },
  // Cờ dọc treo mặt tiền nhà bang/gian.
  banner: { poleH: 1.5, clothW: 0.7, clothH: 1.25, y: 0, z: 0, tilt: 0, segX: 8, segY: 12 },
};

/**
 * Dựng cờ bang 3D gắn vào parent (root nhân vật/gian/trụ sở).
 * update(t, detail) mỗi frame cho cờ gần; cờ xa caller throttle/ẩn
 * theo flagDetailFor để đông người không tụt FPS.
 */
export function buildGuildFlag(
  engine: Engine, parent: Entity, summary: GuildSummary | null,
  kind: GuildFlagKind = "back", phase = 0,
): GuildFlagHandle {
  const root = parent.createChild(`GuildFlag-${kind}`);
  const preset = PRESETS[kind];
  root.transform.setPosition(0, preset.y, preset.z);
  root.transform.setRotation(preset.tilt, 0, 0);
  let inner: Entity | null = null;
  let cloths: Array<{
    mesh: ReturnType<typeof PrimitiveMesh.createPlane>;
    base: Array<{ x: number; y: number; z: number }>;
    sign: number;
  }> = [];
  let currentKey = "";
  let visible = true;
  let detailLevel = 2;
  let staticPosed = false;

  const build = (sum: GuildSummary | null): void => {
    if (inner) { inner.destroy(); inner = null; }
    cloths = [];
    staticPosed = false;
    currentKey = guildFlagKey(sum);
    if (!sum) { root.isActive = false; return; }
    if (kind === "back" && !sum.flag.showBack) { root.isActive = false; return; }
    root.isActive = visible;
    inner = root.createChild("FlagInner");
    const tier = guildTier(sum.level);
    // Cột + chóp cột màu hạng bang.
    const pole = inner.createChild("Pole");
    const poleRenderer = pole.addComponent(MeshRenderer);
    poleRenderer.mesh = PrimitiveMesh.createCylinder(
      engine, 0.022, 0.028, preset.poleH, 8);
    poleRenderer.setMaterial(solidMat(engine, "#5d4037"));
    poleRenderer.castShadows = false;
    pole.transform.setPosition(0, preset.poleH / 2, 0);
    const finial = inner.createChild("Finial");
    const finialRenderer = finial.addComponent(MeshRenderer);
    finialRenderer.mesh = PrimitiveMesh.createSphere(engine, 0.05, 10);
    finialRenderer.setMaterial(solidMat(engine, tier.color));
    finialRenderer.castShadows = false;
    finial.transform.setPosition(0, preset.poleH + 0.04, 0);
    // Vải cờ 2 mặt (plane trước/sau) sóng theo vertex.
    const mat = flagMaterial(engine, sum);
    const clothTop = preset.poleH - 0.08;
    for (const sign of [1, -1]) {
      const cloth = inner.createChild(sign > 0 ? "ClothFront" : "ClothBack");
      const renderer = cloth.addComponent(MeshRenderer);
      const mesh = PrimitiveMesh.createPlane(
        engine, preset.clothW, preset.clothH, preset.segX, preset.segY);
      renderer.mesh = mesh;
      renderer.setMaterial(mat);
      renderer.castShadows = false;
      renderer.receiveShadows = false;
      // Plane Galacean nằm XZ; xoay đứng, tâm vải lệch +X khỏi cột.
      cloth.transform.setPosition(preset.clothW / 2 + 0.02,
        clothTop - preset.clothH / 2, sign * 0.006);
      cloth.transform.setRotation(sign > 0 ? 90 : -90, 0, 0);
      const positions = mesh.getPositions() ?? [];
      cloths.push({
        mesh, sign,
        base: positions.map((v) => ({ x: v.x, y: v.y, z: v.z })),
      });
    }
    // Dây viền dưới cột cho cờ trụ sở/gian (chi tiết cấp cao).
    if (kind !== "back" && sum.level >= 25) {
      const tassel = inner.createChild("Tassel");
      const tr = tassel.addComponent(MeshRenderer);
      tr.mesh = PrimitiveMesh.createCylinder(engine, 0.012, 0.035, 0.22, 8);
      tr.setMaterial(solidMat(engine, sum.flag.color2));
      tr.castShadows = false;
      tassel.transform.setPosition(0.03, clothTop - preset.clothH - 0.1, 0);
    }
  };

  const wave = (t: number, amp: number): void => {
    for (const cloth of cloths) {
      const positions = cloth.mesh.getPositions();
      if (!positions) continue;
      for (let i = 0; i < positions.length; i++) {
        const base = cloth.base[i];
        if (!base) continue;
        const u = (base.x + preset.clothW / 2) / preset.clothW; // 0 ở cột, 1 ở mép
        const sway = Math.sin(t * 6 + phase + u * 5.2 + base.z * 2.4)
          * amp * u * u;
        const lift = Math.sin(t * 4.3 + phase + u * 3.1) * amp * 0.35 * u;
        positions[i].y = cloth.sign * sway;
        positions[i].z = base.z + lift;
      }
      cloth.mesh.setPositions(positions);
      cloth.mesh.uploadData(false);
    }
  };

  build(summary);
  return {
    root,
    get key() { return currentKey; },
    update(t: number, detail = 2): void {
      if (!visible || !inner) return;
      const d = Math.min(detail, detailLevel);
      if (d <= 0) {
        if (!staticPosed) { wave(phase, 0.045); staticPosed = true; }
        return;
      }
      staticPosed = false;
      wave(t, d >= 2 ? 0.075 : 0.05);
    },
    setSummary(next: GuildSummary | null): void {
      if (guildFlagKey(next) === currentKey) return;
      build(next);
    },
    setVisible(v: boolean): void {
      visible = v;
      root.isActive = v && inner !== null;
    },
    setDetail(level: number): void {
      detailLevel = level;
      if (level <= 0 && inner) {
        // Xa/đông: ẩn hẳn cờ sau lưng; cờ gian/trụ sở giữ tĩnh.
        if (kind === "back") root.isActive = false;
        else if (!staticPosed) { wave(phase, 0.045); staticPosed = true; }
      } else if (visible && inner) {
        root.isActive = true;
      }
    },
    destroy(): void {
      root.destroy();
      inner = null;
      cloths = [];
    },
  };
}
