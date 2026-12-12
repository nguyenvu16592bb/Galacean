/**
 * world/collision.ts — Va chạm vật lý 2D trên mặt phẳng phố (x,z).
 * Collider AABB (nhà, sạp, quầy, thùng) + tròn (cây, cột đèn, dù, NPC).
 * Di chuyển tách trục X rồi Z nên nhân vật TRƯỢT dọc vật cản, không kẹt cứng.
 * Vật nhỏ thấp (ghế nhựa cao 0.3m, thúng thấp) cố ý KHÔNG có collider:
 * nhân vật bước qua được — nhất quán mọi khu.
 */
import type { AreaId } from "../data/config.js";

export interface Aabb { kind: "aabb"; minX: number; maxX: number; minZ: number; maxZ: number; label: string }
export interface Circle { kind: "circle"; x: number; z: number; r: number; label: string }
export type Collider = Aabb | Circle;

export interface Pos { x: number; z: number }

export const WALK_BOUNDS = { minX: -28.5, maxX: 28.5, minZ: -3.35, maxZ: 10.2 };
export const ACTOR_RADIUS = 0.32;

const aabb = (cx: number, cz: number, w: number, d: number, label: string): Aabb => ({
  kind: "aabb", minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, label,
});
const circle = (x: number, z: number, r: number, label: string): Circle => ({ kind: "circle", x, z, r, label });

/** Gian hàng/sạp tại (x,z) bậc tier — khớp buildStall trong scene.ts. */
function stallColliders(out: Collider[], x: number, z: number, tier: number): void {
  const w = 2.2 + tier * 0.5;
  out.push(aabb(x, z + 0.25, w + 0.15, 1.05, "counter")); // bàn sạp
  if (tier >= 3) {
    out.push(aabb(x, z - 0.75, w + 0.4, 0.15, "kiosk-back"));
    out.push(aabb(x - w / 2 - 0.15, z, 0.12, 1.6, "kiosk-side"));
    out.push(aabb(x + w / 2 + 0.15, z, 0.12, 1.6, "kiosk-side"));
  }
  out.push(aabb(x - w / 2 - 0.45, z + 0.5, 0.55, 0.55, "crate")); // thùng hàng cạnh sạp
  if (tier < 2) out.push(circle(x, z - 0.15, 0.14, "umbrella-pole"));
}

/** Collider tĩnh của một khu vực, khớp bố cục buildArea trong scene.ts. */
export function buildColliders(area: AreaId, slotXs: number[], playerTier: number, playerSlot = -1,
  useMapModel = false): Collider[] {
  const out: Collider[] = [];
  if (area === "street" && useMapModel) {
    // Map GLB Ông Chủ Chợ Lớn: mặt tiền nhà/rào/cổng z=-3.35 (khớp model
    // assets/models/ong-chu-cho-lon-map.glb, nhà nâu/sân vườn/nhà trắng/
    // gara/tạp hóa/nhà gạch), vật thể vỉa hè có collider riêng.
    out.push(aabb(0, -4.6, 64, 2.5, "map-houses"));
    out.push(circle(8.3, -2.95, 0.24, "utility-pole"));      // cột điện
    out.push(circle(-27.6, -2.35, 0.48, "tree-pot"));        // cây chậu trái
    out.push(aabb(-20.6, -2.5, 0.75, 0.55, "a-frame-sign")); // bảng A-frame
    out.push(aabb(16.25, -2.55, 4.7, 0.95, "fruit-crates")); // thùng trái cây tạp hóa
    out.push(aabb(15.2, -1.65, 1.05, 0.8, "fruit-crate-front"));
    out.push(circle(10.3, -2.6, 0.3, "plant-pot"));
    out.push(circle(11.0, -2.6, 0.3, "plant-pot"));
    out.push(circle(-2.1, -2.95, 0.42, "shrub"));
    out.push(circle(6.1, -2.9, 0.32, "plant-pot"));
  } else {
    // Dãy nhà phố nền procedural (mặt tiền z=-5.0)
    out.push(aabb(0, -6.2, 76, 2.4, "houses"));
    // Cây + cột đèn dọc phố
    for (let x = -27; x <= 27; x += 9) {
      out.push(circle(x + 2, -3.4, 0.24, "tree"));
      out.push(circle(x - 2, 3.2, 0.16, "lamp-post"));
    }
  }
  if (area === "street") {
    slotXs.forEach((x, i) => stallColliders(out, x, -1.9, i === playerSlot ? playerTier : 1));
  } else if (area === "market") {
    for (let i = 0; i < 6; i++) {
      const x = -22.5 + i * 9;
      stallColliders(out, x, -2.0, 2);
      out.push(aabb(x - 1.8, 0.6, 0.75, 0.75, "market-crates"));
      out.push(circle(x + 1.8, 0.7, 0.38, "produce-pile"));
    }
    for (const dx of [-4.8, 4.8]) out.push(circle(dx, -4.4, 0.2, "gate-post"));
  } else if (area === "fashion") {
    for (let i = 0; i < 6; i++) {
      const x = -22.5 + i * 9;
      stallColliders(out, x, -2.0, 2);
      out.push(aabb(x, 0.9, 3.3, 0.3, "clothes-rack"));
      out.push(circle(x + 2.1, 0.2, 0.26, "mannequin"));
    }
  } else if (area === "cafe") {
    for (let i = 0; i < 5; i++) {
      const x = -18 + i * 9;
      out.push(circle(x, -0.6, 0.14, "umbrella-pole"));
      out.push(circle(x, 0.7, 0.58, "cafe-table"));
    }
    stallColliders(out, 24, -2.0, 2);
  } else if (area === "buidoi") {
    for (let i = 0; i < 6; i++) {
      const x = -22.5 + i * 9;
      if (Math.abs(x) < 6) continue;
      stallColliders(out, x, -2.0, 1);
      out.push(aabb(x + 1.7, 0.6, 0.9, 0.7, "ice-box"));
    }
    // Cột võ đài chặn, mặt vòng đấu đi lên được
    for (const [dx, dz] of [[-3.2, -1.6], [3.2, -1.6], [-3.2, 2.4], [3.2, 2.4]] as const) {
      out.push(circle(dx, dz, 0.16, "ring-post"));
    }
  }
  return out;
}

/** Điểm (x,z) bán kính r có lọt vào collider nào không. */
export function collides(x: number, z: number, r: number, colliders: Collider[]): Collider | null {
  for (const c of colliders) {
    if (c.kind === "aabb") {
      const nx = Math.max(c.minX, Math.min(x, c.maxX));
      const nz = Math.max(c.minZ, Math.min(z, c.maxZ));
      if ((x - nx) ** 2 + (z - nz) ** 2 < r * r) return c;
    } else {
      const rr = r + c.r;
      if ((x - c.x) ** 2 + (z - c.z) ** 2 < rr * rr) return c;
    }
  }
  return null;
}

export function clampToBounds(p: Pos): Pos {
  return {
    x: Math.max(WALK_BOUNDS.minX, Math.min(WALK_BOUNDS.maxX, p.x)),
    z: Math.max(WALK_BOUNDS.minZ, Math.min(WALK_BOUNDS.maxZ, p.z)),
  };
}

/**
 * Di chuyển có va chạm + trượt: thử trục X, rồi trục Z (mỗi trục chia nhỏ
 * bước để không xuyên qua vật mỏng khi tốc độ cao/dt lớn).
 * dynamic: collider tròn tạm thời (NPC/khách/công an đứng yên).
 */
export function moveWithCollision(
  pos: Pos, dx: number, dz: number, r: number,
  colliders: Collider[], dynamic: Circle[] = [], exclude?: Circle | null,
): Pos {
  // Không concat mảng mỗi lần gọi (trước đây mỗi NPC/khách/người chơi di
  // chuyển 1 frame là 1 mảng mới): duyệt 2 danh sách tại chỗ, bỏ qua
  // collider của chính actor (exclude) khi dùng cache dynamic chung.
  let { x, z } = pos;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.08));
  const sx = dx / steps;
  const sz = dz / steps;
  const penOf = (c: Collider, px: number, pz: number): number => {
    if (c.kind === "aabb") {
      const nx = Math.max(c.minX, Math.min(px, c.maxX));
      const nz = Math.max(c.minZ, Math.min(pz, c.maxZ));
      const d = Math.hypot(px - nx, pz - nz);
      return d < r ? r - d : 0;
    }
    const d = Math.hypot(px - c.x, pz - c.z);
    return d < r + c.r ? r + c.r - d : 0;
  };
  // Thoát kẹt: nếu đang lọt trong collider (spawn/đẩy), cho phép bước làm
  // giảm độ lún thay vì khóa cứng mọi hướng.
  const penetration = (px: number, pz: number): number => {
    let worst = 0;
    for (const c of colliders) worst = Math.max(worst, penOf(c, px, pz));
    for (const c of dynamic) {
      if (c !== exclude) worst = Math.max(worst, penOf(c, px, pz));
    }
    return worst;
  };
  const blocked = (px: number, pz: number): boolean => {
    if (collides(px, pz, r, colliders)) return true;
    for (const c of dynamic) {
      if (c === exclude) continue;
      const rr = r + c.r;
      if ((px - c.x) ** 2 + (pz - c.z) ** 2 < rr * rr) return true;
    }
    return false;
  };
  for (let i = 0; i < steps; i++) {
    const curPen = penetration(x, z);
    const nx = clampToBounds({ x: x + sx, z }).x;
    if (!blocked(nx, z) || penetration(nx, z) < curPen) x = nx;
    const nz = clampToBounds({ x, z: z + sz }).z;
    if (!blocked(x, nz) || penetration(x, nz) < penetration(x, z)) z = nz;
  }
  return { x, z };
}

/**
 * Điểm đích click có nằm trong vật cản không — nếu có, đẩy ra điểm trống
 * gần nhất quanh vật (để nhân vật đi tới sát vật rồi dừng, không kẹt).
 */
export function nearestFreePoint(p: Pos, r: number, colliders: Collider[]): Pos {
  const clamped = clampToBounds(p);
  if (!collides(clamped.x, clamped.z, r, colliders)) return clamped;
  for (let ring = 0.25; ring <= 3.2; ring += 0.25) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 10) {
      const cand = clampToBounds({ x: clamped.x + Math.cos(a) * ring, z: clamped.z + Math.sin(a) * ring });
      if (!collides(cand.x, cand.z, r, colliders)) return cand;
    }
  }
  return clamped;
}

/**
 * Steering né vật cản cho click-to-move: nếu đoạn thẳng tới đích bị chặn,
 * lái vòng qua mép collider gần nhất (điểm waypoint ở góc vật + lề).
 */
export function steerTarget(pos: Pos, target: Pos, r: number, colliders: Collider[]): Pos {
  const dist = Math.hypot(target.x - pos.x, target.z - pos.z);
  if (dist < 0.05) return target;
  // Quét đoạn thẳng: điểm chặn đầu tiên
  const samples = Math.max(4, Math.ceil(dist / 0.15));
  let blocker: Collider | null = null;
  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const px = pos.x + (target.x - pos.x) * t;
    const pz = pos.z + (target.z - pos.z) * t;
    blocker = collides(px, pz, r, colliders);
    if (blocker) break;
  }
  if (!blocker) return target;
  // Waypoint: góc/mép gần nhất của vật chặn, đẩy ra ngoài theo hướng tránh
  const margin = r + 0.18;
  const candidates: Pos[] = [];
  if (blocker.kind === "aabb") {
    candidates.push(
      { x: blocker.minX - margin, z: blocker.minZ - margin },
      { x: blocker.maxX + margin, z: blocker.minZ - margin },
      { x: blocker.minX - margin, z: blocker.maxZ + margin },
      { x: blocker.maxX + margin, z: blocker.maxZ + margin },
      { x: pos.x, z: blocker.minZ - margin },
      { x: pos.x, z: blocker.maxZ + margin },
      { x: blocker.minX - margin, z: pos.z },
      { x: blocker.maxX + margin, z: pos.z },
    );
  } else {
    const rr = blocker.r + margin;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      candidates.push({ x: blocker.x + Math.cos(a) * rr, z: blocker.z + Math.sin(a) * rr });
    }
  }
  let best: Pos | null = null;
  let bestCost = Infinity;
  for (const c of candidates) {
    const cc = clampToBounds(c);
    if (collides(cc.x, cc.z, r, colliders)) continue;
    // Chi phí: quãng vòng + phạt nếu đoạn pos->waypoint cũng bị chặn
    let blocked = 0;
    const d1 = Math.hypot(cc.x - pos.x, cc.z - pos.z);
    const s1 = Math.max(2, Math.ceil(d1 / 0.15));
    for (let i = 1; i < s1; i++) {
      const t = i / s1;
      if (collides(pos.x + (cc.x - pos.x) * t, pos.z + (cc.z - pos.z) * t, r, colliders)) { blocked = 6; break; }
    }
    const cost = d1 + Math.hypot(target.x - cc.x, target.z - cc.z) + blocked;
    if (cost < bestCost) { bestCost = cost; best = cc; }
  }
  return best ?? target;
}
