/**
 * world/qinggong.ts — KINH CÔNG theo cấp 1–200 (module riêng, giai đoạn 1:
 * chưa nối main.ts). Logic thuần, không import Galacean: main tích hợp chỉ
 * cần (1) syncGround khi đi bộ thường, (2) tryJump/tryDash/setFlyHeld từ
 * phím/nút mobile, (3) update(dt,input,env) mỗi frame rồi đặt root tại
 * (x,y,z) + applyQinggongPose sau updateAnim, (4) gửi toWire() kèm move.
 *
 * Mốc mở khóa (khớp server-go/qinggong.go — sửa ở đây phải sửa cả Go):
 *   Lv1   nhảy thường          Lv35  lướt gió (glide, giữ nhảy khi rơi)
 *   Lv5   lướt/dash            Lv50  khinh công bay ngắn qua mái nhà
 *   Lv10  nhảy đôi             Lv80  đạp nước (chạy trên mặt nước)
 *   Lv20  chạy tường           Lv120 nhảy ba + bay lâu hơn, Lv200 tối đa
 * Thể lực = stamina của bảng cấp (100 + (lv-1)*2, tối đa 498): nhảy/lướt/
 * bay đều tiêu, chạm đất mới hồi (delay 0,6s). Khu cấm bay (trong nhà/
 * battle/noFlyZones): cấm bay/lướt gió/chạy tường/đạp nước, trần nhảy 1,15m.
 * Server validate tốc độ/độ cao/thời gian bay/thể lực gương (qinggong.go)
 * nên client sửa số ở đây không bay gian lận được.
 */
import { levelRow } from "../data/levels.js";

export type QgMode =
  | "ground" | "jump" | "double" | "triple" | "dash"
  | "glide" | "fly" | "wall" | "water" | "fall";

/** Mã trạng thái gửi kèm move (trường `qg`) + presence cho người khác thấy. */
export const QG_CODE: Record<QgMode, number> = {
  ground: 0, jump: 1, double: 2, dash: 3, glide: 4,
  fly: 5, wall: 6, water: 7, fall: 8, triple: 9,
};
export const QG_MODE_BY_CODE: QgMode[] = [
  "ground", "jump", "double", "dash", "glide", "fly", "wall", "water", "fall", "triple",
];

export interface QgUnlock { level: number; mode: QgMode; name: string; desc: string; key: string }
export const QG_UNLOCKS: QgUnlock[] = [
  { level: 1, mode: "jump", name: "Nhảy thường", desc: "Bật nhảy qua thúng, ghế, bậc thềm.", key: "Space / nút Nhảy" },
  { level: 5, mode: "dash", name: "Lướt Bụi Đời", desc: "Lướt nhanh một đoạn ngắn, trên đất lẫn trên không.", key: "Shift / nút Lướt" },
  { level: 10, mode: "double", name: "Nhảy đôi Đạp Mái", desc: "Đạp không khí nhảy thêm lần nữa, lên được mái sạp.", key: "Space ×2" },
  { level: 20, mode: "wall", name: "Chạy tường", desc: "Chạy dọc mặt tiền nhà phố, nhảy bật khỏi tường.", key: "Chạy sát tường + nhảy" },
  { level: 35, mode: "glide", name: "Lướt gió", desc: "Giữ nhảy khi đang rơi để lướt xa, rơi chậm.", key: "Giữ Space / giữ nút Kinh công" },
  { level: 50, mode: "fly", name: "Khinh công qua mái", desc: "Bay ngắn qua mái nhà, tiêu nội lực liên tục.", key: "Giữ F / giữ nút Kinh công" },
  { level: 80, mode: "water", name: "Đạp nước", desc: "Chạy nhanh trên mặt nước không chìm (chậm là chìm).", key: "Chạy nhanh qua mặt nước" },
  { level: 120, mode: "triple", name: "Nhảy ba Lăng Không", desc: "Nhảy ba lần, bay lâu và cao hơn rõ rệt.", key: "Space ×3" },
  { level: 200, mode: "fly", name: "Phong Thần Kinh Công", desc: "Trần bay 12,5m, bay tối đa 9s, lướt nhanh nhất.", key: "Giữ F" },
];
export function qgUnlockLevel(mode: QgMode): number {
  if (mode === "ground" || mode === "fall") return 1;
  return QG_UNLOCKS.find((u) => u.mode === mode)?.level ?? 1;
}
export function qgUnlocked(mode: QgMode, level: number): boolean {
  return level >= qgUnlockLevel(mode);
}
export function qgNextUnlock(level: number): QgUnlock | null {
  return QG_UNLOCKS.find((u) => u.level > level) ?? null;
}

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const qgClampLevel = (level: number): number =>
  clamp(Math.floor(Number.isFinite(level) ? level : 1), 1, 200);

/** Trần độ cao theo cấp (m, tính từ mặt đất y=0). Mái nhà phố 5,4–8,1m nên
 *  Lv50 bay qua nhà thấp, Lv80+ qua mọi mái procedural. Khớp Go. */
const MAX_Y_POINTS: Array<[number, number]> = [
  [1, 1.2], [5, 1.6], [10, 2.8], [20, 3.6], [35, 4.8],
  [50, 6.8], [80, 8.6], [120, 10.2], [160, 11.2], [200, 12.5],
];
export function qgMaxY(level: number): number {
  const lv = qgClampLevel(level);
  for (let i = 1; i < MAX_Y_POINTS.length; i++) {
    const [l1, y1] = MAX_Y_POINTS[i];
    if (lv <= l1) {
      const [l0, y0] = MAX_Y_POINTS[i - 1];
      return y0 + ((y1 - y0) * (lv - l0)) / (l1 - l0);
    }
  }
  return 12.5;
}

export interface QgStats {
  staminaMax: number; jumpVel: number; maxJumps: number; maxY: number;
  dashSpeed: number; dashTime: number; dashCd: number; dashCost: number;
  flySpeed: number; flyClimb: number; flyMaxSec: number; flyDrain: number;
  glideSpeed: number; glideFall: number; glideDrain: number;
  wallMaxSec: number; wallDrain: number; waterMinSpeed: number; waterDrain: number;
  jumpCost: number; doubleCost: number; tripleCost: number; regenPerSec: number;
  gravity: number; fallCap: number;
}
/** Chỉ số kinh công tại cấp — một nguồn duy nhất, Go gương đúng công thức. */
export function qgStats(level: number): QgStats {
  const lv = qgClampLevel(level);
  const t = (lv - 1) / 199;
  return {
    staminaMax: levelRow(lv).stamina,
    jumpVel: 5.0 + 2.6 * Math.pow(t, 0.7),
    maxJumps: lv >= 120 ? 3 : lv >= 10 ? 2 : 1,
    maxY: qgMaxY(lv),
    dashSpeed: 9 + 4 * t, dashTime: 0.22, dashCd: 1.6 - 0.7 * t, dashCost: 12,
    flySpeed: 6.5 + 4.5 * t, flyClimb: 2.6 + 1.4 * t,
    flyMaxSec: lv < 50 ? 0 : 3 + 6 * clamp((lv - 50) / 150, 0, 1),
    flyDrain: 38 - 10 * t,
    glideSpeed: 7 + 3 * t, glideFall: -1.6, glideDrain: 6,
    wallMaxSec: lv < 20 ? 0 : 1.2 + 2.3 * clamp((lv - 20) / 180, 0, 1),
    wallDrain: 10,
    waterMinSpeed: 3.2, waterDrain: 8,
    jumpCost: 4, doubleCost: 8, tripleCost: 10,
    regenPerSec: 26 + 30 * t,
    gravity: 14, fallCap: -16,
  };
}
/** Tốc độ ngang tối đa server chấp nhận theo mode (m/s, đã gồm biên +15%). */
export function qgMaxHorizSpeed(mode: QgMode, level: number): number {
  const s = qgStats(level);
  switch (mode) {
    case "dash": return s.dashSpeed * 1.15;
    case "fly": return s.flySpeed * 1.15;
    case "glide": return s.glideSpeed * 1.15;
    case "wall": return 8.5;
    case "water": return 9.5;
    case "jump": case "double": case "triple": case "fall": return 9.5;
    default: return 8; // ground: trần move cũ của server, không đổi
  }
}

// ---------- Môi trường: mặt mái / tường / nước / khu cấm bay ----------
export interface QgSurface { minX: number; maxX: number; minZ: number; maxZ: number; topY: number; label: string }
export interface QgWall { minX: number; maxX: number; minZ: number; maxZ: number; topY: number; nx: number; nz: number; label: string }
export interface QgZone { minX: number; maxX: number; minZ: number; maxZ: number; label: string }
export interface QgEnv {
  surfaces?: QgSurface[];       // mái nhà/mái sạp đứng được
  walls?: QgWall[];             // mặt tường chạy được (pháp tuyến hướng ra phố)
  waterZones?: QgZone[];        // mặt nước đạp được (y=0,02)
  noFlyZones?: QgZone[];        // vùng cấm bay trong khu
  noFly?: boolean;              // toàn cảnh cấm bay (trong nhà / battle)
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Va chạm XZ của main (moveWithCollision đã lọc collider theo độ cao). */
  collideXZ?: (x: number, z: number, y: number) => { x: number; z: number; hit: boolean };
}
export function qgInZone(x: number, z: number, zones?: QgZone[]): QgZone | null {
  if (!zones) return null;
  for (const zn of zones) {
    if (x >= zn.minX && x <= zn.maxX && z >= zn.minZ && z <= zn.maxZ) return zn;
  }
  return null;
}
/** Mặt đất/mái dưới chân: mặt cao nhất mà chân đang ở trên (cho phép bước
 *  lên bậc ≤0,45m). Đang bay dưới mái thì mái không hút chân lên. */
export function qgGroundHeightAt(x: number, z: number, y: number, env: QgEnv): number {
  let g = 0;
  if (env.surfaces) {
    for (const s of env.surfaces) {
      if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ
        && s.topY <= y + 0.45 && s.topY > g) g = s.topY;
    }
  }
  return g;
}
/** Mái nhà phố procedural — gương vòng lặp shophouse trong scene.ts
 *  (bx/w/h cùng công thức, nhà tại z=-6,2 sâu 2,4, mái tại h+0,23).
 *  Map GLB khu phố: đội model cần cấp surfaces thật của model (xem docs). */
export function qgShophouseRoofs(): QgSurface[] {
  const out: QgSurface[] = [];
  let bx = -34; let seed = 0;
  while (bx < 34) {
    const w = 5 + ((seed * 37) % 3);
    const h = 5.2 + ((seed * 53) % 4) * 0.9;
    const cx = bx + w / 2;
    out.push({
      minX: cx - (w - 0.25) / 2, maxX: cx + (w - 0.25) / 2,
      minZ: -7.7, maxZ: -4.7, topY: Math.round((h + 0.23) * 100) / 100,
      label: `shophouse-roof-${seed}`,
    });
    bx += w; seed++;
  }
  return out;
}
/** Mái sạp bậc ≥2 (cao 2,43m tại z của sạp −1,9, mái sâu 2,0) — nhảy đôi
 *  Lv10 lên được. slotXs khớp SLOT_XS của main. */
export function qgStallRoofs(slotXs: number[], tierOf: (i: number) => number): QgSurface[] {
  const out: QgSurface[] = [];
  slotXs.forEach((x, i) => {
    const tier = tierOf(i);
    if (tier < 2) return;
    const w = 2.2 + tier * 0.5;
    out.push({
      minX: x - (w + 0.9) / 2, maxX: x + (w + 0.9) / 2,
      minZ: -1.9 - 0.85, maxZ: -1.9 + 1.15, topY: 2.43, label: `stall-roof-${i}`,
    });
  });
  return out;
}
/** Mặt tiền nhà phố chạy tường được (z=-5,0, pháp tuyến +z ra phố). */
export function qgStreetWalls(): QgWall[] {
  return [{ minX: -34, maxX: 34, minZ: -5.05, maxZ: -4.95, topY: 8.2, nx: 0, nz: 1, label: "shophouse-front" }];
}
/** Chiều cao collider 2D hiện có (collision.ts) để main lọc theo y: đang ở
 *  trên chiều cao này thì collider đó không chặn nữa (đứng trên mái sạp
 *  không bị bàn sạp đẩy). Label lạ coi như cao vô hạn (luôn chặn). */
export const QG_COLLIDER_HEIGHTS: Record<string, number> = {
  houses: 8.2, "map-houses": 8.2, counter: 0.9, "kiosk-back": 2.2,
  "kiosk-side": 2.2, crate: 0.55, "umbrella-pole": 2.1, tree: 3.2,
  "lamp-post": 3.4, "market-crates": 0.8, "produce-pile": 0.7,
  "gate-post": 2.6, "clothes-rack": 1.6, mannequin: 1.7, "cafe-table": 0.8,
  "ice-box": 0.9, "ring-post": 1.6, "utility-pole": 6, "tree-pot": 2.2,
  "a-frame-sign": 1.1, "fruit-crates": 1.0, "fruit-crate-front": 0.8,
  "plant-pot": 0.6, shrub: 0.8,
};
export function qgColliderBlocksAtY(label: string, y: number): boolean {
  const h = QG_COLLIDER_HEIGHTS[label];
  return h === undefined || y < h - 0.05;
}
/** Cấm bay theo ngữ cảnh: trong nhà/battle/PvP arena thì cấm; phố/chợ mở. */
export function qgNoFlyForContext(ctx: { indoor?: boolean; battle?: boolean; pvpArena?: boolean }): boolean {
  return !!(ctx.indoor || ctx.battle || ctx.pvpArena);
}

export type QgDenyReason = "locked" | "no-stamina" | "no-fly-zone" | "cooldown" | "airborne" | "grounded";
export interface QgEvent {
  type: "jump" | "double" | "triple" | "dash" | "glide" | "fly" | "fly-end"
    | "wall" | "wall-jump" | "water" | "land" | "stamina-empty" | "denied";
  mode?: QgMode; reason?: QgDenyReason; needLevel?: number; impact?: number;
}
export interface QgInput {
  moveX: number; moveZ: number;   // hướng joystick/phím đã chuẩn hóa -1..1
  groundSpeed: number;            // tốc độ đi/chạy hiện tại của main (m/s)
  flyHeld: boolean;               // giữ nút kinh công / F / Space khi rơi
  yaw: number;                    // hướng mặt hiện tại (rad, atan2(x,z))
}

export class QinggongController {
  level: number;
  stats: QgStats;
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  mode: QgMode = "ground";
  stamina: number;
  grounded = true;
  airTime = 0; flyTime = 0; wallTime = 0;
  private jumpsUsed = 0;
  private dashT = 0; private dashCdT = 0; private dashDirX = 0; private dashDirZ = 1;
  private coyoteT = 0; private regenDelayT = 0; private exhausted = false;
  private wall: QgWall | null = null;

  constructor(level: number) {
    this.level = qgClampLevel(level);
    this.stats = qgStats(this.level);
    this.stamina = this.stats.staminaMax;
  }
  setLevel(level: number): void {
    const ratio = this.stamina / this.stats.staminaMax;
    this.level = qgClampLevel(level);
    this.stats = qgStats(this.level);
    this.stamina = Math.round(this.stats.staminaMax * clamp(ratio, 0, 1));
  }
  /** Main gọi mỗi frame khi đi bộ thường (mode ground/water): đồng bộ XZ. */
  syncGround(x: number, z: number, groundY = 0): void {
    if (this.mode === "ground" || this.mode === "water") {
      this.x = x; this.z = z; this.y = groundY;
    }
  }
  /** Đặt lại cứng (spawn/đổi khu/vào battle). */
  reset(x: number, z: number, y = 0): void {
    this.x = x; this.z = z; this.y = y;
    this.vx = this.vy = this.vz = 0;
    this.mode = "ground"; this.grounded = true;
    this.airTime = this.flyTime = this.wallTime = 0;
    this.jumpsUsed = 0; this.dashT = 0; this.wall = null;
  }
  get staminaRatio(): number { return this.stamina / this.stats.staminaMax; }
  get dashCooldownRatio(): number {
    return this.stats.dashCd > 0 ? clamp(this.dashCdT / this.stats.dashCd, 0, 1) : 0;
  }
  /** Trường mở rộng gửi kèm move cũ — client cũ/server cũ bỏ qua an toàn. */
  toWire(): { y: number; qg: number } {
    return { y: Math.round(this.y * 100) / 100, qg: QG_CODE[this.mode] };
  }

  private noFlyHere(env: QgEnv): boolean {
    return !!env.noFly || !!qgInZone(this.x, this.z, env.noFlyZones);
  }
  private spend(cost: number): boolean {
    if (this.stamina < cost) return false;
    this.stamina -= cost;
    this.regenDelayT = 0.6;
    return true;
  }

  tryJump(env: QgEnv, events: QgEvent[] = []): boolean {
    const s = this.stats;
    if (this.mode === "wall" && this.wall) {
      // Nhảy bật khỏi tường: ra ngoài + lên, tính là đã dùng 1 lần nhảy.
      this.vx = this.wall.nx * 4.2; this.vz = this.wall.nz * 4.2;
      this.vy = s.jumpVel * 0.92;
      this.mode = "jump"; this.wall = null; this.jumpsUsed = 1;
      events.push({ type: "wall-jump" });
      return true;
    }
    if (this.grounded || this.coyoteT > 0 || this.mode === "water") {
      if (!this.spend(s.jumpCost)) {
        events.push({ type: "denied", mode: "jump", reason: "no-stamina" });
        return false;
      }
      this.vy = s.jumpVel;
      this.mode = "jump"; this.grounded = false;
      this.jumpsUsed = 1; this.airTime = 0; this.coyoteT = 0;
      events.push({ type: "jump" });
      return true;
    }
    // Trên không: nhảy đôi/ba nếu đủ cấp + thể lực, không ở khu cấm bay
    // (khu cấm bay vẫn cho nhảy đôi thấp? Không — trần 1,15m giữ nguyên).
    const next: QgMode = this.jumpsUsed >= 2 ? "triple" : "double";
    if (this.jumpsUsed >= s.maxJumps) {
      events.push({
        type: "denied", mode: next, reason: "locked",
        needLevel: qgUnlockLevel(next),
      });
      return false;
    }
    if (this.noFlyHere(env)) {
      events.push({ type: "denied", mode: next, reason: "no-fly-zone" });
      return false;
    }
    const cost = next === "triple" ? s.tripleCost : s.doubleCost;
    if (!this.spend(cost)) {
      events.push({ type: "denied", mode: next, reason: "no-stamina" });
      return false;
    }
    this.vy = s.jumpVel * (next === "triple" ? 1.05 : 1.18);
    this.mode = next; this.jumpsUsed++;
    events.push({ type: next });
    return true;
  }

  tryDash(dirX: number, dirZ: number, yaw: number, env: QgEnv, events: QgEvent[] = []): boolean {
    if (!qgUnlocked("dash", this.level)) {
      events.push({ type: "denied", mode: "dash", reason: "locked", needLevel: 5 });
      return false;
    }
    if (this.dashCdT > 0) {
      events.push({ type: "denied", mode: "dash", reason: "cooldown" });
      return false;
    }
    if (!this.spend(this.stats.dashCost)) {
      events.push({ type: "denied", mode: "dash", reason: "no-stamina" });
      return false;
    }
    const len = Math.hypot(dirX, dirZ);
    if (len > 0.1) { this.dashDirX = dirX / len; this.dashDirZ = dirZ / len; }
    else { this.dashDirX = Math.sin(yaw); this.dashDirZ = Math.cos(yaw); }
    this.dashT = this.stats.dashTime;
    this.dashCdT = this.stats.dashCd;
    if (this.mode !== "fly") this.mode = "dash";
    void env;
    events.push({ type: "dash" });
    return true;
  }

  /**
   * Bước mô phỏng 1 frame. Trả events (truyền mảng tái dùng để không cấp
   * phát). ownsXZ=true khi controller tự lái XZ (dash/bay/lướt/tường/nước/
   * trên không có quán tính) — main không cộng thêm moveWithCollision nữa
   * ngoài collideXZ đã truyền trong env.
   */
  update(dtRaw: number, input: QgInput, env: QgEnv, events: QgEvent[] = []): { ownsXZ: boolean } {
    const dt = clamp(dtRaw, 0, 0.05);
    const s = this.stats;
    if (this.dashCdT > 0) this.dashCdT -= dt;
    if (this.coyoteT > 0) this.coyoteT -= dt;
    if (this.regenDelayT > 0) this.regenDelayT -= dt;
    const noFly = this.noFlyHere(env);
    const groundY = qgGroundHeightAt(this.x, this.z, this.y, env);
    const moveLen = Math.hypot(input.moveX, input.moveZ);
    const dirX = moveLen > 0.01 ? input.moveX / moveLen : Math.sin(input.yaw);
    const dirZ = moveLen > 0.01 ? input.moveZ / moveLen : Math.cos(input.yaw);

    // Đang bay/lướt mà vào khu cấm bay: cắt ngay, rơi xuống.
    if (noFly && (this.mode === "fly" || this.mode === "glide" || this.mode === "wall")) {
      this.mode = "fall"; this.wall = null;
      events.push({ type: "fly-end", reason: "no-fly-zone" });
      events.push({ type: "denied", mode: "fly", reason: "no-fly-zone" });
    }

    // --- Đạp nước: trên mặt nước + chạy đủ nhanh + đủ cấp/thể lực ---
    const inWater = !!qgInZone(this.x, this.z, env.waterZones);
    if (inWater && this.grounded && !noFly) {
      const speed = Math.hypot(this.vx, this.vz) || input.groundSpeed * moveLen;
      if (qgUnlocked("water", this.level) && speed >= s.waterMinSpeed && this.stamina > 0) {
        if (this.mode !== "water") events.push({ type: "water" });
        this.mode = "water";
      } else if (this.mode === "water") {
        this.mode = "ground"; // chậm/hết lực: chìm, đi bộ dưới nước (main giảm tốc)
      }
    } else if (this.mode === "water" && !inWater) {
      this.mode = "ground";
    }
    if (this.mode === "water") {
      this.stamina = Math.max(0, this.stamina - s.waterDrain * dt);
      this.regenDelayT = 0.6;
      this.y = 0.02;
      if (this.stamina <= 0) { this.mode = "ground"; events.push({ type: "stamina-empty" }); }
    }

    // --- Chạy tường: trên không, sát mặt tường, chạy dọc tường đủ nhanh ---
    if (!this.grounded && this.mode !== "wall" && this.mode !== "fly" && !noFly
      && qgUnlocked("wall", this.level) && env.walls && this.stamina > 0) {
      const speed = Math.hypot(this.vx, this.vz);
      if (speed > 2.5) {
        for (const w of env.walls) {
          const nearX = this.x >= w.minX - 0.55 && this.x <= w.maxX + 0.55;
          const nearZ = this.z >= w.minZ - 0.55 && this.z <= w.maxZ + 0.55;
          const parallel = Math.abs((this.vx * w.nx + this.vz * w.nz) / speed) < 0.45;
          if (nearX && nearZ && parallel && this.y < w.topY - 0.3 && this.y > groundY + 0.15) {
            this.mode = "wall"; this.wall = w; this.wallTime = 0;
            this.vy = Math.max(this.vy, 0.8);
            events.push({ type: "wall" });
            break;
          }
        }
      }
    }

    // --- Bay / lướt gió khi giữ nút ---
    const wantFly = input.flyHeld && !this.grounded && !noFly;
    if (wantFly && qgUnlocked("fly", this.level) && this.flyTime < s.flyMaxSec && this.stamina > 0) {
      if (this.mode !== "fly") events.push({ type: "fly" });
      this.mode = "fly";
    } else if (wantFly && this.mode !== "fly" && this.vy < 0.5
      && qgUnlocked("glide", this.level) && this.stamina > 0
      && (!qgUnlocked("fly", this.level) || this.flyTime >= s.flyMaxSec)) {
      if (this.mode !== "glide") events.push({ type: "glide" });
      this.mode = "glide";
    } else if (!input.flyHeld && (this.mode === "fly" || this.mode === "glide")) {
      this.mode = "fall";
      events.push({ type: "fly-end" });
    }

    let ownsXZ = false;
    if (this.dashT > 0) {
      this.dashT -= dt;
      this.vx = this.dashDirX * s.dashSpeed;
      this.vz = this.dashDirZ * s.dashSpeed;
      if (!this.grounded) this.vy = Math.max(this.vy, -0.5); // lướt ngang trên không
      ownsXZ = true;
      if (this.dashT <= 0 && this.mode === "dash") {
        this.mode = this.grounded ? "ground" : "fall";
      }
    } else if (this.mode === "fly") {
      this.flyTime += dt;
      this.stamina = Math.max(0, this.stamina - s.flyDrain * dt);
      this.regenDelayT = 0.6;
      const targetVx = dirX * s.flySpeed * Math.max(0.35, moveLen);
      const targetVz = dirZ * s.flySpeed * Math.max(0.35, moveLen);
      const k = Math.min(1, dt * 3.2);
      this.vx += (targetVx - this.vx) * k;
      this.vz += (targetVz - this.vz) * k;
      // Bay lên khi giữ + đẩy hướng; đứng yên lơ lửng nhẹ hạ dần.
      const climb = moveLen > 0.1 ? s.flyClimb : -0.35;
      this.vy += (climb - this.vy) * Math.min(1, dt * 2.6);
      ownsXZ = true;
      if (this.stamina <= 0 || this.flyTime >= s.flyMaxSec) {
        this.mode = qgUnlocked("glide", this.level) && this.stamina > 0 ? "glide" : "fall";
        events.push({ type: "fly-end" });
        if (this.stamina <= 0) events.push({ type: "stamina-empty" });
      }
    } else if (this.mode === "glide") {
      this.stamina = Math.max(0, this.stamina - s.glideDrain * dt);
      this.regenDelayT = 0.6;
      const k = Math.min(1, dt * 2.4);
      this.vx += (dirX * s.glideSpeed - this.vx) * k;
      this.vz += (dirZ * s.glideSpeed - this.vz) * k;
      this.vy += (s.glideFall - this.vy) * Math.min(1, dt * 3);
      ownsXZ = true;
      if (this.stamina <= 0) { this.mode = "fall"; events.push({ type: "stamina-empty" }); }
    } else if (this.mode === "wall" && this.wall) {
      this.wallTime += dt;
      this.stamina = Math.max(0, this.stamina - s.wallDrain * dt);
      this.regenDelayT = 0.6;
      // Bám mặt tường: triệt tiêu vận tốc xuyên tường, vy dâng rồi tụt dần.
      const into = this.vx * this.wall.nx + this.vz * this.wall.nz;
      if (into < 0) { this.vx -= into * this.wall.nx; this.vz -= into * this.wall.nz; }
      const along = Math.hypot(this.vx, this.vz);
      if (along < 3.4) { // giữ đà chạy dọc tường
        const tx = -this.wall.nz; const tz = this.wall.nx;
        const sign = (this.vx * tx + this.vz * tz) >= 0 ? 1 : -1;
        this.vx = tx * sign * 4.6; this.vz = tz * sign * 4.6;
      }
      this.vy = 1.1 - 2.2 * clamp(this.wallTime / Math.max(0.1, s.wallMaxSec), 0, 1);
      ownsXZ = true;
      if (this.wallTime >= s.wallMaxSec || this.stamina <= 0 || this.y >= this.wall.topY - 0.3) {
        this.mode = "fall"; this.wall = null;
        if (this.stamina <= 0) events.push({ type: "stamina-empty" });
      }
    } else if (!this.grounded) {
      // Nhảy/rơi: lái ngang nhẹ theo input, giữ quán tính.
      const airSpeed = Math.max(input.groundSpeed, 3.4);
      const k = Math.min(1, dt * 2.2);
      if (moveLen > 0.1) {
        this.vx += (dirX * airSpeed * moveLen - this.vx) * k;
        this.vz += (dirZ * airSpeed * moveLen - this.vz) * k;
      }
      this.vy = Math.max(s.fallCap, this.vy - s.gravity * dt);
      if (this.vy < -0.5 && (this.mode === "jump" || this.mode === "double" || this.mode === "triple")) {
        this.mode = "fall";
      }
      ownsXZ = true;
    } else {
      // Trên đất: main lái XZ; controller chỉ theo dõi để nhảy/lướt đúng đà.
      this.vx = input.moveX * input.groundSpeed;
      this.vz = input.moveZ * input.groundSpeed;
      this.vy = 0;
      if (this.mode !== "water") this.mode = "ground";
      // Rời khỏi mép mái/bậc: bắt đầu rơi, cho coyote nhảy.
      if (this.y > groundY + 0.02 && this.mode !== "water") {
        this.grounded = false; this.mode = "fall"; this.coyoteT = 0.12;
        this.jumpsUsed = 1; // đã rời đất không nhảy: chỉ còn nhảy đôi/ba
        ownsXZ = true;
      } else {
        this.y = this.mode === "water" ? 0.02 : groundY;
      }
    }

    // --- Tích phân + va chạm + trần độ cao ---
    if (ownsXZ) {
      let nx = this.x + this.vx * dt;
      let nz = this.z + this.vz * dt;
      if (env.collideXZ) {
        const hit = env.collideXZ(nx, nz, this.y);
        if (hit.hit) {
          // Đâm vật cản khi bay thấp: dừng đà xuyên, trượt theo mặt cản.
          if (Math.abs(hit.x - nx) > Math.abs(hit.z - nz)) this.vx = 0; else this.vz = 0;
        }
        nx = hit.x; nz = hit.z;
      }
      const b = env.bounds ?? { minX: -28.5, maxX: 28.5, minZ: -6, maxZ: 10.2 };
      this.x = clamp(nx, b.minX, b.maxX);
      this.z = clamp(nz, b.minZ, b.maxZ);
    }
    if (!this.grounded) {
      this.airTime += dt;
      const prevY = this.y;
      this.y += this.vy * dt;
      const cap = noFly ? Math.min(1.15, s.maxY) : s.maxY;
      if (this.y > cap) { this.y = cap; if (this.vy > 0) this.vy = 0; }
      const landY = qgGroundHeightAt(this.x, this.z, Math.max(prevY, this.y), env);
      if (this.vy <= 0 && this.y <= landY) {
        const impact = -this.vy;
        this.y = landY; this.vy = 0;
        this.grounded = true; this.mode = "ground";
        this.jumpsUsed = 0; this.airTime = 0; this.flyTime = 0; this.wallTime = 0;
        this.wall = null;
        this.exhausted = this.stamina <= 0;
        events.push({ type: "land", impact: Math.round(impact * 10) / 10 });
      }
    }

    // --- Hồi thể lực: chỉ trên đất (hoặc đứng trên mái), sau delay ---
    if (this.grounded && this.mode !== "water" && this.regenDelayT <= 0) {
      const mul = this.exhausted ? 0.55 : 1; // kiệt sức hồi chậm hơn
      this.stamina = Math.min(s.staminaMax, this.stamina + s.regenPerSec * mul * dt);
      if (this.stamina > s.staminaMax * 0.25) this.exhausted = false;
    }
    return { ownsXZ };
  }
}

// ---------- Animation procedural: nghiêng người/tay áo/vệt gió ----------
export interface QgPose {
  pitchDeg: number; rollDeg: number; armLDeg: number; armRDeg: number;
  legLDeg: number; legRDeg: number; sleeveFlare: number; // 0..1 tay áo phất
  windTrail: number; // 0..1 cường độ vệt gió cho VFX
  spinDeg: number;   // xoay người khi nhảy đôi/ba
}
export function qgPose(mode: QgMode, vy: number, speed: number, t: number): QgPose {
  const base: QgPose = {
    pitchDeg: 0, rollDeg: 0, armLDeg: 0, armRDeg: 0,
    legLDeg: 0, legRDeg: 0, sleeveFlare: 0, windTrail: 0, spinDeg: 0,
  };
  switch (mode) {
    case "jump":
      return { ...base, pitchDeg: 8, armLDeg: -150, armRDeg: -30, legLDeg: 35, legRDeg: -20, sleeveFlare: 0.4, windTrail: 0.25 };
    case "double":
      return { ...base, pitchDeg: 14, armLDeg: -170, armRDeg: -170, legLDeg: 55, legRDeg: 20, sleeveFlare: 0.8, windTrail: 0.7, spinDeg: (t * 540) % 360 };
    case "triple":
      return { ...base, pitchDeg: 18, armLDeg: -175, armRDeg: -160, legLDeg: 65, legRDeg: -35, sleeveFlare: 1, windTrail: 1, spinDeg: (t * 720) % 360 };
    case "dash":
      return { ...base, pitchDeg: 26, armLDeg: 55, armRDeg: 55, legLDeg: -45, legRDeg: 45, sleeveFlare: 0.9, windTrail: 1 };
    case "glide":
      return { ...base, pitchDeg: 32, armLDeg: -95, armRDeg: -95, legLDeg: 12, legRDeg: -8, sleeveFlare: 1, windTrail: 0.8 };
    case "fly":
      return {
        ...base, pitchDeg: 38 + Math.sin(t * 3.1) * 3,
        armLDeg: -165, armRDeg: 25, legLDeg: 18, legRDeg: -6,
        sleeveFlare: 1, windTrail: 1,
      };
    case "wall":
      return { ...base, pitchDeg: 12, rollDeg: 24, armLDeg: -80, armRDeg: 60, legLDeg: -60, legRDeg: 60, sleeveFlare: 0.6, windTrail: 0.5 };
    case "water":
      return { ...base, pitchDeg: 16, armLDeg: -70, armRDeg: 70, legLDeg: -55, legRDeg: 55, sleeveFlare: 0.5, windTrail: 0.4 };
    case "fall":
      return {
        ...base, pitchDeg: vy < -8 ? 20 : 6,
        armLDeg: -120 + Math.sin(t * 14) * 18, armRDeg: -120 - Math.sin(t * 14) * 18,
        legLDeg: 25, legRDeg: -25, sleeveFlare: clamp(-vy / 14, 0.2, 1),
        windTrail: clamp(-vy / 16, 0, 0.8),
      };
    default:
      return { ...base, pitchDeg: clamp(speed * 1.6, 0, 9), windTrail: speed > 4.2 ? 0.2 : 0 };
  }
}
interface Rotatable { transform: { setRotation(x: number, y: number, z: number): void } }
/** Áp pose lên chibi procedural (body/armL/armR/legL/legR của ChibiParts).
 *  Gọi SAU updateAnim mỗi frame; blend 0..1 để vào/ra kinh công mượt.
 *  GLB nam chính: chỉ áp pitch/roll lên root, clip giữ nguyên. */
export function applyQinggongPose(
  parts: { body: Rotatable; armL: Rotatable; armR: Rotatable; legL: Rotatable; legR: Rotatable },
  pose: QgPose, yawDeg: number, blend = 1,
): void {
  const b = clamp(blend, 0, 1);
  parts.body.transform.setRotation(pose.pitchDeg * b, yawDeg + pose.spinDeg * b, pose.rollDeg * b);
  if (b > 0.01) {
    parts.armL.transform.setRotation(pose.armLDeg * b, 0, -pose.sleeveFlare * 38 * b);
    parts.armR.transform.setRotation(pose.armRDeg * b, 0, pose.sleeveFlare * 38 * b);
    parts.legL.transform.setRotation(pose.legLDeg * b, 0, 0);
    parts.legR.transform.setRotation(pose.legRDeg * b, 0, 0);
  }
}

// ---------- Điều khiển: phím + nút mobile ----------
export const QG_KEYS = {
  jump: ["Space"], dash: ["ShiftLeft", "ShiftRight"],
  fly: ["KeyF"], glide: ["Space"], // giữ Space khi rơi = lướt/bay theo cấp
} as const;
export interface QgButtons {
  root: HTMLElement;
  update: (c: QinggongController) => void;
  destroy: () => void;
}
/** 3 nút mobile: Nhảy / Lướt / Kinh công (giữ để bay-lướt). Nút chưa mở
 *  khóa hiện 🔒Lv. CSS tối thiểu inline, main có thể override bằng class. */
export function createQinggongButtons(
  container: HTMLElement, level: number,
  cb: { onJump: () => void; onDash: () => void; onFlyHeld: (held: boolean) => void },
): QgButtons {
  const root = document.createElement("div");
  root.className = "qg-buttons";
  root.style.cssText = "position:fixed;right:10px;bottom:calc(172px + env(safe-area-inset-bottom));display:flex;flex-direction:row;flex-wrap:wrap;justify-content:flex-end;gap:7px;z-index:20;width:188px;pointer-events:none";
  const mk = (label: string, needLv: number): HTMLButtonElement => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "qg-btn";
    // Nhãn khóa là huy hiệu góc nhỏ trong nút, không đè tên nút/nút khác.
    btn.innerHTML = level >= needLv ? label
      : `${label}<span style="position:absolute;top:-4px;right:-4px;background:#e03131;color:#fff;`
        + `font-size:9px;font-weight:900;line-height:1;padding:3px 5px;border-radius:999px;`
        + `border:1.5px solid #fff;white-space:nowrap">🔒Lv${needLv}</span>`;
    btn.disabled = level < needLv;
    btn.style.cssText = "position:relative;overflow:visible;width:54px;height:54px;flex:0 0 auto;padding:2px;line-height:1.12;white-space:normal;border-radius:50%;border:2px solid rgba(255,255,255,.65);"
      + "background:rgba(20,60,90,.55);color:#fff;font-size:12px;font-weight:700;touch-action:none;pointer-events:auto;"
      + (btn.disabled ? "opacity:.45" : "");
    root.appendChild(btn);
    return btn;
  };
  const jumpBtn = mk("⤴ Nhảy", 1);
  const dashBtn = mk("💨 Lướt", 5);
  const flyBtn = mk("🪽 Kinh công", 35);
  const bar = document.createElement("div");
  bar.style.cssText = "width:176px;height:6px;flex:0 0 auto;border-radius:3px;background:rgba(0,0,0,.45);overflow:hidden";
  const fill = document.createElement("div");
  fill.style.cssText = "height:100%;width:100%;background:linear-gradient(90deg,#37d67a,#b6f09c)";
  bar.appendChild(fill);
  root.appendChild(bar);
  const press = (btn: HTMLButtonElement, fn: () => void): void => {
    btn.addEventListener("pointerdown", (e) => { e.preventDefault(); fn(); });
  };
  press(jumpBtn, cb.onJump);
  press(dashBtn, cb.onDash);
  flyBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); cb.onFlyHeld(true); });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"] as const) {
    flyBtn.addEventListener(ev, () => cb.onFlyHeld(false));
  }
  container.appendChild(root);
  return {
    root,
    update(c: QinggongController): void {
      fill.style.width = `${Math.round(c.staminaRatio * 100)}%`;
      fill.style.background = c.staminaRatio < 0.22 ? "#ff5a4e" : "linear-gradient(90deg,#37d67a,#b6f09c)";
      dashBtn.style.opacity = c.dashCooldownRatio > 0 ? "0.45" : "1";
    },
    destroy(): void { root.remove(); },
  };
}

// ---------- Người khác thấy mình bay: nội suy y/qg từ snapshot ----------
export interface QgSample { t: number; y: number; qg: number }
/** Nội suy y giữa 2 mẫu snapshot (main đã nội suy x/z/yaw, thêm y/qg). */
export function qgSampleRemote(samples: QgSample[], renderT: number): { y: number; mode: QgMode } {
  if (samples.length === 0) return { y: 0, mode: "ground" };
  let i = samples.length - 1;
  while (i > 0 && samples[i].t > renderT) i--;
  const a = samples[i];
  const b = samples[Math.min(i + 1, samples.length - 1)];
  const span = Math.max(0.001, b.t - a.t);
  const f = clamp((renderT - a.t) / span, 0, 1);
  const mode = QG_MODE_BY_CODE[clamp(Math.round(f < 0.5 ? a.qg : b.qg), 0, 9)] ?? "ground";
  return { y: a.y + (b.y - a.y) * f, mode };
}
