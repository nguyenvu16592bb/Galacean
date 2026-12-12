/**
 * world/vfx-config.ts — Cấu hình + ngân sách + cổng đồng bộ VFX (logic
 * thuần, không Galacean; world/vfx.ts là lớp dựng hình pool). Mỗi hệ
 * effect một cấu hình riêng: màu/hạt/tốc độ/trọng lực/vòng/sóng xung kích.
 * Giới hạn hạt theo quality scaler + cài đặt + đông người; sự kiện đồng bộ
 * người khác thấy đi qua VfxSyncGate (throttle, chỉ effect lớn).
 */
export type VfxKind =
  | "hit" | "crit" | "combo-d" | "combo-c" | "combo-b" | "combo-a"
  | "combo-s" | "combo-ss" | "combo-sss" | "skill" | "ultimate"
  | "qg-trail" | "dash-trail" | "double-jump" | "land-dust" | "wall-spark"
  | "water-splash" | "level-up" | "title" | "aura-burst" | "foot-ring"
  | "money-fly" | "buy" | "sell" | "gift" | "pvp-hit" | "pvp-ko"
  | "boss-spawn" | "boss-hit" | "boss-die" | "vehicle-smoke"
  | "vehicle-fire" | "tire-track" | "heal" | "stun" | "parry" | "ko";

export interface VfxDef {
  colors: Array<[number, number, number]>;
  count: number;        // hạt ở mức đầy đủ
  speed: number;        // m/s tỏa ra
  up: number;           // vận tốc lên ban đầu m/s
  gravity: number;      // m/s² (âm = bay lên như khói/tiền)
  life: number;         // giây
  size: number;         // kích thước hạt m
  shape: "spark" | "orb" | "streak" | "coin" | "puff" | "flat";
  ring?: number;        // bán kính vòng sáng nở ra (m), 0/undefined = không
  shockwave?: number;   // bán kính sóng xung kích mặt đất (m)
  column?: boolean;     // cột sáng (lên cấp/boss)
  sync: boolean;        // gửi cho người khác thấy (qua gate throttle)
  priority: number;     // 0 thấp .. 3 cao: đông người chỉ giữ priority cao
}

const C = {
  white: [1, 1, 1] as [number, number, number],
  gold: [1, 0.8, 0.25] as [number, number, number],
  orange: [1, 0.5, 0.15] as [number, number, number],
  red: [0.95, 0.25, 0.2] as [number, number, number],
  cyan: [0.4, 0.9, 1] as [number, number, number],
  violet: [0.65, 0.4, 1] as [number, number, number],
  pink: [1, 0.5, 0.75] as [number, number, number],
  green: [0.4, 0.95, 0.5] as [number, number, number],
  gray: [0.55, 0.55, 0.58] as [number, number, number],
  dark: [0.16, 0.16, 0.18] as [number, number, number],
  rainbow: [[1, 0.3, 0.3], [1, 0.8, 0.2], [0.4, 0.95, 0.5], [0.4, 0.7, 1], [0.75, 0.45, 1]] as Array<[number, number, number]>,
};

export const VFX_DEFS: Record<VfxKind, VfxDef> = {
  "hit":          { colors: [C.white, C.orange], count: 10, speed: 2.6, up: 1.2, gravity: 6, life: 0.38, size: 0.05, shape: "spark", sync: false, priority: 1 },
  "crit":         { colors: [C.gold, C.red, C.white], count: 22, speed: 4.2, up: 2.0, gravity: 7, life: 0.55, size: 0.07, shape: "streak", ring: 0.9, sync: true, priority: 2 },
  "combo-d":      { colors: [C.white], count: 6, speed: 1.8, up: 0.8, gravity: 5, life: 0.35, size: 0.045, shape: "spark", sync: false, priority: 0 },
  "combo-c":      { colors: [C.cyan, C.white], count: 10, speed: 2.4, up: 1.0, gravity: 5, life: 0.4, size: 0.05, shape: "spark", sync: false, priority: 0 },
  "combo-b":      { colors: [C.green, C.cyan], count: 14, speed: 3.0, up: 1.3, gravity: 5, life: 0.45, size: 0.055, shape: "streak", sync: false, priority: 1 },
  "combo-a":      { colors: [C.gold, C.orange], count: 20, speed: 3.8, up: 1.8, gravity: 6, life: 0.55, size: 0.065, shape: "streak", ring: 1.1, sync: true, priority: 2 },
  "combo-s":      { colors: [C.violet, C.gold], count: 30, speed: 4.8, up: 2.4, gravity: 6, life: 0.7, size: 0.075, shape: "streak", ring: 1.6, shockwave: 2.0, sync: true, priority: 3 },
  "combo-ss":     { colors: [C.pink, C.violet, C.gold], count: 42, speed: 5.6, up: 3.0, gravity: 6, life: 0.85, size: 0.085, shape: "streak", ring: 2.1, shockwave: 2.7, sync: true, priority: 3 },
  "combo-sss":    { colors: C.rainbow, count: 60, speed: 6.8, up: 3.8, gravity: 5, life: 1.1, size: 0.1, shape: "streak", ring: 2.8, shockwave: 3.6, column: true, sync: true, priority: 3 },
  "skill":        { colors: [C.cyan, C.violet], count: 26, speed: 4.4, up: 1.6, gravity: 4, life: 0.65, size: 0.07, shape: "streak", ring: 1.4, sync: true, priority: 2 },
  "ultimate":     { colors: [C.gold, C.red, C.violet], count: 55, speed: 6.5, up: 3.2, gravity: 5, life: 1.0, size: 0.09, shape: "streak", ring: 2.6, shockwave: 3.4, column: true, sync: true, priority: 3 },
  "qg-trail":     { colors: [C.white, C.cyan], count: 3, speed: 0.5, up: -0.2, gravity: -0.6, life: 0.5, size: 0.09, shape: "streak", sync: false, priority: 1 },
  "dash-trail":   { colors: [C.cyan, C.white], count: 5, speed: 0.8, up: 0.1, gravity: 0.5, life: 0.4, size: 0.11, shape: "streak", sync: false, priority: 1 },
  "double-jump":  { colors: [C.white, C.cyan], count: 12, speed: 2.2, up: -0.6, gravity: 2, life: 0.45, size: 0.06, shape: "orb", ring: 0.85, sync: true, priority: 1 },
  "land-dust":    { colors: [[0.85, 0.78, 0.66], C.gray], count: 14, speed: 2.0, up: 0.5, gravity: 1.5, life: 0.6, size: 0.13, shape: "puff", shockwave: 1.2, sync: false, priority: 0 },
  "wall-spark":   { colors: [C.gold, C.orange], count: 4, speed: 1.6, up: -0.4, gravity: 7, life: 0.35, size: 0.04, shape: "spark", sync: false, priority: 0 },
  "water-splash": { colors: [C.cyan, C.white], count: 10, speed: 1.8, up: 2.2, gravity: 9, life: 0.55, size: 0.06, shape: "orb", ring: 0.7, sync: false, priority: 1 },
  "level-up":     { colors: [C.gold, C.white, C.green], count: 48, speed: 2.6, up: 4.2, gravity: -1.2, life: 1.5, size: 0.08, shape: "orb", ring: 1.8, column: true, sync: true, priority: 3 },
  "title":        { colors: [C.violet, C.gold], count: 36, speed: 2.2, up: 3.4, gravity: -0.8, life: 1.3, size: 0.075, shape: "orb", ring: 1.6, column: true, sync: true, priority: 3 },
  "aura-burst":   { colors: [C.gold, C.white], count: 24, speed: 3.4, up: 1.4, gravity: 2, life: 0.7, size: 0.07, shape: "orb", ring: 1.5, sync: true, priority: 2 },
  "foot-ring":    { colors: [C.cyan], count: 0, speed: 0, up: 0, gravity: 0, life: 0.5, size: 0.05, shape: "orb", ring: 1.0, sync: false, priority: 0 },
  "money-fly":    { colors: [C.gold, [0.55, 0.9, 0.45]], count: 16, speed: 1.4, up: 3.0, gravity: -0.5, life: 1.0, size: 0.09, shape: "coin", sync: true, priority: 2 },
  "buy":          { colors: [C.green, C.white], count: 12, speed: 1.6, up: 2.0, gravity: 2, life: 0.7, size: 0.06, shape: "orb", ring: 0.8, sync: false, priority: 1 },
  "sell":         { colors: [C.gold, C.green], count: 14, speed: 1.8, up: 2.4, gravity: 1.5, life: 0.8, size: 0.07, shape: "coin", ring: 0.9, sync: true, priority: 1 },
  "gift":         { colors: [C.pink, C.gold, C.white], count: 26, speed: 2.0, up: 3.0, gravity: 1.2, life: 1.1, size: 0.075, shape: "orb", ring: 1.2, sync: true, priority: 2 },
  "pvp-hit":      { colors: [C.red, C.orange], count: 16, speed: 3.6, up: 1.6, gravity: 7, life: 0.5, size: 0.065, shape: "streak", sync: true, priority: 2 },
  "pvp-ko":       { colors: [C.red, C.gold, C.white], count: 50, speed: 6.0, up: 3.6, gravity: 6, life: 1.1, size: 0.09, shape: "streak", ring: 2.6, shockwave: 3.2, column: true, sync: true, priority: 3 },
  "boss-spawn":   { colors: [C.red, C.violet, C.dark], count: 55, speed: 4.6, up: 2.6, gravity: 2, life: 1.4, size: 0.11, shape: "puff", ring: 3.2, shockwave: 4.2, column: true, sync: true, priority: 3 },
  "boss-hit":     { colors: [C.orange, C.red], count: 18, speed: 4.0, up: 1.8, gravity: 7, life: 0.55, size: 0.08, shape: "streak", ring: 1.2, sync: true, priority: 2 },
  "boss-die":     { colors: C.rainbow, count: 70, speed: 7.0, up: 4.4, gravity: 5, life: 1.5, size: 0.11, shape: "streak", ring: 3.6, shockwave: 4.6, column: true, sync: true, priority: 3 },
  "vehicle-smoke":{ colors: [C.gray, [0.75, 0.75, 0.78]], count: 2, speed: 0.4, up: 1.1, gravity: -1.6, life: 0.9, size: 0.16, shape: "puff", sync: false, priority: 0 },
  "vehicle-fire": { colors: [C.orange, C.red, C.gold], count: 4, speed: 0.9, up: 1.8, gravity: -2.2, life: 0.45, size: 0.12, shape: "puff", sync: false, priority: 1 },
  "tire-track":   { colors: [C.dark], count: 1, speed: 0, up: 0, gravity: 0, life: 2.4, size: 0.22, shape: "flat", sync: false, priority: 0 },
  "heal":         { colors: [C.green, C.white], count: 18, speed: 1.2, up: 2.6, gravity: -1.0, life: 1.0, size: 0.065, shape: "orb", ring: 0.9, sync: true, priority: 2 },
  "stun":         { colors: [C.gold], count: 10, speed: 1.0, up: 0.4, gravity: 0.5, life: 0.8, size: 0.06, shape: "orb", sync: false, priority: 1 },
  "parry":        { colors: [C.white, C.cyan], count: 18, speed: 4.6, up: 1.2, gravity: 5, life: 0.45, size: 0.06, shape: "streak", ring: 1.0, sync: true, priority: 2 },
  "ko":           { colors: [C.gold, C.white], count: 34, speed: 4.8, up: 3.0, gravity: 6, life: 0.9, size: 0.08, shape: "orb", ring: 1.9, shockwave: 2.4, sync: true, priority: 3 },
};
export const VFX_KINDS = Object.keys(VFX_DEFS) as VfxKind[];
/** Mã số ổn định cho gói đồng bộ (thứ tự khai báo — chỉ thêm cuối). */
export const VFX_CODE: Record<VfxKind, number> = Object.fromEntries(
  VFX_KINDS.map((k, i) => [k, i + 1]),
) as Record<VfxKind, number>;
export function vfxKindByCode(code: number): VfxKind | null {
  return VFX_KINDS[code - 1] ?? null;
}
export function vfxComboKind(rank: string): VfxKind | null {
  const r = rank.toLowerCase();
  const kind = `combo-${r}` as VfxKind;
  return kind in VFX_DEFS ? kind : null;
}

// ---------- Cài đặt + ngân sách hạt ----------
export interface VfxSettings {
  enabled: boolean;       // tắt/bật toàn bộ (store.s.vfxOn)
  level: 0 | 1 | 2;       // mức effect của mình: 0 thấp 1 vừa 2 đầy đủ (vfxLevel)
  others: 0 | 1 | 2;      // effect người khác: 0 tắt 1 giảm 2 đầy đủ (vfxOthers)
}
export const VFX_DEFAULT_SETTINGS: VfxSettings = { enabled: true, level: 2, others: 2 };

export interface VfxBudget {
  maxActive: number;      // trần hạt sống cùng lúc toàn cảnh
  countScale: number;     // hệ số số hạt mỗi effect
  allowColumn: boolean;
  allowShockwave: boolean;
}
/**
 * Ngân sách từ quality scaler (0 thấp/1 vừa/2 cao, FPS tự hạ) × cài đặt ×
 * đông người. Đông 32: trần hạt giảm + effect priority thấp của người khác
 * bị bỏ ở vfxShouldShowRemote. Mobile yếu = quality 0 -> tối đa 140 hạt.
 */
export function vfxBudget(settings: VfxSettings, quality: number, crowd: number): VfxBudget {
  if (!settings.enabled) return { maxActive: 0, countScale: 0, allowColumn: false, allowShockwave: false };
  const q = Math.max(0, Math.min(2, Math.floor(quality)));
  const base = [140, 320, 600][q];
  const levelScale = [0.35, 0.65, 1][settings.level];
  const crowdScale = crowd > 24 ? 0.55 : crowd > 16 ? 0.75 : crowd > 8 ? 0.9 : 1;
  return {
    maxActive: Math.round(base * levelScale * crowdScale),
    countScale: levelScale * (q === 0 ? 0.5 : q === 1 ? 0.75 : 1) * crowdScale,
    allowColumn: q >= 1 && settings.level >= 1,
    allowShockwave: q >= 1 || settings.level >= 2,
  };
}
/** Effect của người khác có hiện không: theo cài đặt others, khoảng cách,
 *  đông người (32 người: chỉ priority ≥2 trong 14m, ≥3 trong 20m). */
export function vfxShouldShowRemote(
  kind: VfxKind, settings: VfxSettings, dist: number, crowd: number,
): boolean {
  if (!settings.enabled || settings.others === 0) return false;
  const def = VFX_DEFS[kind];
  if (!def) return false;
  if (dist > 22) return false;
  if (settings.others === 1 && def.priority < 2 && dist > 8) return false;
  if (crowd > 24) return def.priority >= 3 ? dist <= 20 : def.priority >= 2 && dist <= 14;
  if (crowd > 16) return def.priority >= 1 || dist <= 10;
  return true;
}
/** Số hạt thực spawn sau ngân sách (0 = bỏ qua effect). */
export function vfxSpawnCount(kind: VfxKind, budget: VfxBudget, active: number, power = 1): number {
  const def = VFX_DEFS[kind];
  if (!def || budget.maxActive <= 0) return 0;
  const want = Math.round(def.count * budget.countScale * Math.max(0.3, Math.min(2, power)));
  const room = budget.maxActive - active;
  if (room <= 0) return 0;
  return Math.max(def.count > 0 ? 1 : 0, Math.min(want, room));
}

// ---------- Đồng bộ người khác thấy: cổng throttle phía gửi ----------
export interface VfxWire { kind: number; x: number; y: number; z: number; yaw: number; power: number }
/**
 * Chỉ effect sync=true, tối đa 4 gói/s/người, cùng loại cách nhau ≥0,35s
 * (combo rank tăng vẫn qua vì khác kind), vị trí làm tròn 0,1m. Server
 * gương kiểm tra ở server-go/vfx.go (whitelist + rate + cùng khu).
 */
export class VfxSyncGate {
  private lastSentAt = -10;
  private lastByKind = new Map<VfxKind, number>();
  private sentWindow: number[] = [];
  trySend(kind: VfxKind, x: number, y: number, z: number, yaw: number, power: number, now: number): VfxWire | null {
    const def = VFX_DEFS[kind];
    if (!def?.sync) return null;
    if (now - (this.lastByKind.get(kind) ?? -10) < 0.35) return null;
    this.sentWindow = this.sentWindow.filter((t) => now - t < 1);
    if (this.sentWindow.length >= 4) return null;
    if (now - this.lastSentAt < 0.12 && def.priority < 3) return null;
    this.lastSentAt = now;
    this.lastByKind.set(kind, now);
    this.sentWindow.push(now);
    const r1 = (v: number): number => Math.round(v * 10) / 10;
    return {
      kind: VFX_CODE[kind], x: r1(x), y: r1(y), z: r1(z),
      yaw: Math.round(yaw * 100) / 100,
      power: Math.max(0, Math.min(3, Math.round(power))),
    };
  }
}
/** Kiểm gói VFX nhận được trước khi dựng (chống gói rác/lạ). */
export function vfxParseWire(raw: unknown): (VfxWire & { kindName: VfxKind }) | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const kindName = vfxKindByCode(Number(o.kind));
  if (!kindName || !VFX_DEFS[kindName].sync) return null;
  const x = Number(o.x); const y = Number(o.y); const z = Number(o.z);
  if (![x, y, z].every(Number.isFinite)) return null;
  if (Math.abs(x) > 32 || Math.abs(z) > 14 || y < -0.5 || y > 14) return null;
  return {
    kindName, kind: Number(o.kind), x, y, z,
    yaw: Number.isFinite(Number(o.yaw)) ? Number(o.yaw) : 0,
    power: Math.max(0, Math.min(3, Math.round(Number(o.power) || 1))),
  };
}
