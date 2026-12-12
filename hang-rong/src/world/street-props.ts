/**
 * world/street-props.ts — Xe đậu phố + cây/đèn/biển hiệu/thùng rác/ghế đá/
 * chậu hoa/cột điện/vạch qua đường cho phố Ông Chủ Chợ Lớn (2026-12-13).
 *
 * Bố cục phố hiện tại (main.ts/scene.ts): phố x∈[-30,30], sạp SLOT_XS
 * [-20,-12,-4,4,12,20] quanh z≈-1.9..2, lòng đường 2 làn z=5.6 (→) và
 * z=8.8 (←). Xe đậu 2 mép đường: hàng gần z≈3.6 (chỉ xe hẹp 2 bánh/xích
 * lô/xe lam để không lấn làn 5.6, chừa khoảng trống trước mặt mỗi sạp cho
 * khách ra vào), hàng xa z≈10.6 (ô tô/bán tải/xe kem…, hướng ngược lại).
 * Vạch qua đường tại x=±16 (và 0 ở quality cao): cả 2 hàng xe đều chừa
 * khoảng trống tại đó. Mọi vị trí xác định theo seed (cùng seed = cùng
 * phố mọi máy, khớp seedRand của model-catalog).
 *
 * LƯU Ý TÍCH HỢP: scene.ts hiện đã có cây (z=-3.4) + cột đèn (z=3.2) sẵn —
 * main gắn module này thì cân nhắc bỏ/tránh trùng 2 dãy đó, hoặc dùng
 * quality thấp. Module này không tự sửa scene/main.
 */
import { Engine, Entity } from "@galacean/engine";
import { ball, box, cone, cyl } from "./character.js";
import { PAINT_PALETTE, VEHICLE_BY_ID, seedRand } from "./model-catalog.js";
import type { RGB } from "./model-catalog.js";
import { buildVehicleModel } from "./model-builder.js";
import type { VehicleModel } from "./model-builder.js";

export type StreetQuality = "low" | "medium" | "high";

export interface ParkedVehicle {
  modelId: string;
  x: number;
  z: number;
  /** Độ xoay yaw (0 = đầu xe +X hàng gần, 180 = đầu xe -X hàng xa). */
  yaw: number;
  paint: string;
  plate: string;
  root: Entity;
  vehicle: VehicleModel;
}

export interface StreetCollider { x: number; z: number; r: number; label: string }

export interface StreetProps {
  root: Entity;
  parked: ParkedVehicle[];
  colliders: StreetCollider[];
  /** Chi tiết nhỏ (bóng đèn/biển/vạch kẻ/dây điện) để LOD xa tắt. */
  detail: Entity[];
  setDetail(on: boolean): void;
  dispose(): void;
}

const DARK: RGB = [0.22, 0.24, 0.28];
const WHITE: RGB = [0.96, 0.96, 0.94];
const LEAF: RGB[] = [[0.3, 0.72, 0.38], [0.38, 0.8, 0.42], [0.25, 0.62, 0.34], [0.5, 0.82, 0.4]];
const SIGN_COLORS: RGB[] = [
  [0.92, 0.35, 0.3], [0.2, 0.6, 0.92], [0.98, 0.75, 0.2], [0.3, 0.8, 0.45],
  [0.92, 0.45, 0.7], [0.55, 0.4, 0.9], [0.98, 0.6, 0.25], [0.2, 0.75, 0.75],
];
const SLOT_XS = [-20, -12, -4, 4, 12, 20];

function normQuality(q: StreetQuality | number | undefined): StreetQuality {
  if (typeof q === "number") return q <= 0 ? "low" : q === 1 ? "medium" : "high";
  return q ?? "medium";
}
const pick = <T,>(arr: T[], seed: string | number, salt: number): T =>
  arr[Math.floor(seedRand(seed, salt) * arr.length) % arr.length];

// ---------------- Props lẻ (export để main đặt tay nếu cần) ----------------

export interface PropOpts { x?: number; z?: number; yaw?: number; seed?: string | number; color?: RGB }

/** Cây xanh vỉa hè: thân + 2 tán tròn. Gốc ở mặt đất. */
export function buildTree(engine: Engine, parent: Entity, opts: PropOpts = {}): Entity {
  const seed = opts.seed ?? "tree";
  const g = parent.createChild("Tree");
  g.transform.setPosition(opts.x ?? 0, 0, opts.z ?? 0);
  g.transform.setRotation(0, opts.yaw ?? 0, 0);
  const h = 1.7 + seedRand(seed, 1) * 0.7;
  cyl(g, engine, "trunk", 0.11, 0.17, h, 0, h / 2, 0, [0.45, 0.32, 0.22], 8);
  const leaf = opts.color ?? pick(LEAF, seed, 2);
  ball(g, engine, "canopy", 1.0, 0, h + 0.85, 0, leaf, 0.92);
  ball(g, engine, "canopy2", 0.68, 0.55, h + 0.45, 0.2, pick(LEAF, seed, 3), 0.9);
  return g;
}

/** Đèn đường: cột + tay vươn + bóng sáng. Tay vươn hướng +Z (ra lòng đường
 *  khi đặt hàng gần); hàng xa quay yaw=180. */
export function buildStreetLamp(engine: Engine, parent: Entity, opts: PropOpts = {}): Entity {
  const g = parent.createChild("StreetLamp");
  g.transform.setPosition(opts.x ?? 0, 0, opts.z ?? 0);
  g.transform.setRotation(0, opts.yaw ?? 0, 0);
  cyl(g, engine, "lampPost", 0.05, 0.08, 3.6, 0, 1.8, 0, [0.35, 0.4, 0.45], 8);
  const arm = cyl(g, engine, "lampArm", 0.035, 0.035, 1.1, 0, 3.58, 0.5, [0.35, 0.4, 0.45], 6);
  arm.transform.setRotation(90, 0, 0);
  ball(g, engine, "lampBulb", 0.17, 0, 3.5, 1.0, [1, 0.88, 0.6], 0.85, false, 12);
  cone(g, engine, "lampShade", 0.3, 0.22, 0, 3.68, 1.0, [0.25, 0.55, 0.5], 12);
  return g;
}
/** Alias ngắn theo spec. */
export const buildLamp = buildStreetLamp;

export interface ShopSignOpts extends PropOpts { text?: string; hanging?: boolean }

/** Biển hiệu cửa hàng: bảng màu + sọc chữ giả lập + bóng đèn viền (không vẽ
 *  text lên mesh — `text` chỉ đặt tên entity để main/debug nhận diện).
 *  hanging=true: biển treo ngang 2 cột; mặc định biển đứng 1 cột. */
export function buildShopSign(engine: Engine, parent: Entity, opts: ShopSignOpts = {}): Entity {
  const seed = opts.seed ?? "sign";
  const color = opts.color ?? pick(SIGN_COLORS, seed, 1);
  const g = parent.createChild(opts.text ? `ShopSign-${opts.text}` : "ShopSign");
  g.transform.setPosition(opts.x ?? 0, 0, opts.z ?? 0);
  g.transform.setRotation(0, opts.yaw ?? 0, 0);
  if (opts.hanging) {
    for (const dx of [-1.5, 1.5]) cyl(g, engine, "signPost", 0.05, 0.06, 3.1, dx, 1.55, 0, DARK, 8);
    box(g, engine, "signBoard", 3.4, 0.85, 0.12, 0, 2.75, 0, color, 0.6);
    box(g, engine, "signTextBar", 2.7, 0.34, 0.05, 0, 2.8, 0.09, WHITE, 0.6, false);
    box(g, engine, "signTextBar2", 1.9, 0.16, 0.05, 0, 2.45, 0.09, [1, 0.92, 0.55], 0.6, false);
  } else {
    cyl(g, engine, "signPost", 0.045, 0.06, 2.3, 0, 1.15, 0, DARK, 8);
    box(g, engine, "signBoard", 1.5, 0.95, 0.1, 0, 2.15, 0, color, 0.6);
    box(g, engine, "signTextBar", 1.15, 0.3, 0.05, 0, 2.28, 0.08, WHITE, 0.6, false);
    box(g, engine, "signTextBar2", 0.85, 0.16, 0.05, 0, 1.92, 0.08, [1, 0.92, 0.55], 0.6, false);
    ball(g, engine, "signIcon", 0.16, 0.52, 2.62, 0.06, [1, 0.88, 0.4], 1, false, 10);
  }
  return g;
}

/** Thùng rác công cộng xanh + nắp. */
export function buildTrashBin(engine: Engine, parent: Entity, opts: PropOpts = {}): Entity {
  const g = parent.createChild("TrashBin");
  g.transform.setPosition(opts.x ?? 0, 0, opts.z ?? 0);
  cyl(g, engine, "bin", 0.3, 0.25, 0.72, 0, 0.36, 0, opts.color ?? [0.25, 0.65, 0.4], 12);
  cyl(g, engine, "binLid", 0.33, 0.33, 0.08, 0, 0.76, 0, [0.2, 0.5, 0.32], 12);
  return g;
}

/** Ghế đá vỉa hè: mặt ghế + lưng + 2 chân. */
export function buildBench(engine: Engine, parent: Entity, opts: PropOpts = {}): Entity {
  const g = parent.createChild("Bench");
  g.transform.setPosition(opts.x ?? 0, 0, opts.z ?? 0);
  g.transform.setRotation(0, opts.yaw ?? 0, 0);
  box(g, engine, "benchSeat", 1.7, 0.1, 0.5, 0, 0.46, 0, [0.72, 0.55, 0.38], 0.8);
  const back = box(g, engine, "benchBack", 1.7, 0.5, 0.08, 0, 0.82, -0.26, [0.72, 0.55, 0.38], 0.8);
  back.transform.setRotation(-10, 0, 0);
  for (const dx of [-0.7, 0.7]) box(g, engine, "benchLeg", 0.12, 0.46, 0.44, dx, 0.23, 0, [0.5, 0.52, 0.56], 0.7);
  return g;
}

/** Chậu hoa: chậu đất nung + tán hoa màu theo seed. */
export function buildFlowerPot(engine: Engine, parent: Entity, opts: PropOpts = {}): Entity {
  const seed = opts.seed ?? "pot";
  const g = parent.createChild("FlowerPot");
  g.transform.setPosition(opts.x ?? 0, 0, opts.z ?? 0);
  cyl(g, engine, "pot", 0.34, 0.25, 0.45, 0, 0.22, 0, [0.8, 0.45, 0.3], 12);
  ball(g, engine, "potLeaves", 0.36, 0, 0.62, 0, pick(LEAF, seed, 1), 0.75);
  const cols: RGB[] = [[0.95, 0.4, 0.55], [0.98, 0.8, 0.25], [0.92, 0.45, 0.7], [0.98, 0.6, 0.25]];
  for (let i = 0; i < 4; i++) {
    ball(g, engine, "potFlower", 0.09,
      Math.cos(i * 1.57 + seedRand(seed, i) * 0.6) * 0.24, 0.82,
      Math.sin(i * 1.57) * 0.24, cols[i % cols.length], 1, false, 8);
  }
  return g;
}

/** Cột điện bê tông + xà ngang + sứ (dây nối giữa các cột do
 *  buildStreetProps vẽ khi quality đủ cao). */
export function buildUtilityPole(engine: Engine, parent: Entity, opts: PropOpts = {}): Entity {
  const g = parent.createChild("UtilityPole");
  g.transform.setPosition(opts.x ?? 0, 0, opts.z ?? 0);
  cyl(g, engine, "pole", 0.09, 0.13, 6.4, 0, 3.2, 0, [0.62, 0.6, 0.56], 10);
  box(g, engine, "crossArm", 1.7, 0.1, 0.1, 0, 5.9, 0, [0.45, 0.38, 0.3], 0.8);
  box(g, engine, "crossArm2", 1.3, 0.09, 0.09, 0, 5.35, 0, [0.45, 0.38, 0.3], 0.8);
  for (const dx of [-0.7, 0, 0.7]) {
    ball(g, engine, "insulator", 0.07, dx, 6.02, 0, [0.85, 0.9, 0.95], 1, false, 8);
  }
  box(g, engine, "transformer", 0.55, 0.8, 0.55, 0.45, 4.6, 0, [0.45, 0.55, 0.6], 0.6);
  return g;
}

/** Vạch qua đường (zebra) tại x: các vạch trắng song song dòng xe, trải
 *  z từ zFrom..zTo. Không collider — người đi bộ qua tự do. */
export function buildCrosswalk(
  engine: Engine, parent: Entity, x: number, zFrom = 4.3, zTo = 11.3,
): Entity {
  const g = parent.createChild("Crosswalk");
  for (let z = zFrom; z <= zTo; z += 0.95) {
    box(g, engine, "zebra", 2.6, 0.025, 0.5, x, 0.02, z, WHITE, 0.9, false);
  }
  return g;
}

// ---------------- Cả dãy phố ----------------

const NEAR_POOL = [ // hàng gần z=3.6: chỉ xe hẹp, không lấn làn 5.6
  "xe-so", "xe-ga", "dream-cu", "cub-cu", "xe-dap", "con-tay",
  "xe-so", "xe-ga", "xich-lo", "xe-lam", "phan-khoi-lon", "xe-dap",
];
const FAR_POOL = [ // hàng xa z=10.6: đủ loại kể cả ô tô/xe kem/bán tải
  "xe-ga", "xe-so", "oto-nho", "taxi", "ban-tai", "xe-kem", "dream-cu",
  "oto-sang", "xe-lam", "xich-lo", "cub-cu", "xe-canh-sat",
];

function plateFor(seed: string | number, salt: number): string {
  const series = pick(["59-X1", "59-Y2", "51-H3", "60-A1", "61-B2"], seed, salt);
  const num = 10000 + Math.floor(seedRand(seed, salt + 1) * 89999);
  return `${series} ${Math.floor(num / 100)}.${String(num % 100).padStart(2, "0")}`;
}

/**
 * Dựng toàn bộ props phố theo seed + quality.
 * low: ~8 xe đậu, ít cây/đèn, không dây điện/vạch giữa đường.
 * medium: ~14 xe; high: ~15-18 xe (hàng gần chừa mặt sạp/vạch qua đường
 * nên thường không đạt mục tiêu 10) + vạch qua đường giữa phố + dây điện.
 */
export function buildStreetProps(
  engine: Engine, parent: Entity,
  seed: string | number = "street",
  quality?: StreetQuality | number,
): StreetProps {
  const q = normQuality(quality);
  const root = parent.createChild("StreetProps");
  const parked: ParkedVehicle[] = [];
  const colliders: StreetCollider[] = [];
  const detail: Entity[] = [];
  const crosswalkXs = q === "high" ? [-16, 0, 16] : [-16, 16];
  const nearTarget = q === "low" ? 4 : q === "medium" ? 7 : 10;
  const farTarget = q === "low" ? 4 : q === "medium" ? 7 : 10;

  // --- Xe đậu 2 hàng ---
  const parkRow = (z: number, yaw: number, pool: string[], target: number, rowSalt: number): void => {
    let cursor = -28.2 + seedRand(seed, rowSalt) * 1.5;
    let placed = 0;
    let guard = 0;
    while (placed < target && cursor < 27 && guard++ < 80) {
      const modelId = pick(pool, seed, rowSalt + guard * 3);
      const def = VEHICLE_BY_ID[modelId];
      const len = def.dims[0];
      const cx = cursor + len / 2;
      // Chừa lối: trước mặt sạp (hàng gần) + vạch qua đường (cả 2 hàng).
      const blocked = crosswalkXs.some((wx) => Math.abs(cx - wx) < len / 2 + 1.7)
        || (z < 6 && SLOT_XS.some((sx) => Math.abs(cx - sx) < len / 2 + 1.5));
      if (blocked) { cursor += 1.6; continue; }
      const paint = pick(PAINT_PALETTE, seed, rowSalt + guard * 5);
      const plate = plateFor(seed, rowSalt + guard * 7);
      const vehicle = buildVehicleModel(engine, root, modelId, { paint, plate, rider: false });
      vehicle.root.transform.setPosition(cx, 0, z);
      vehicle.root.transform.setRotation(0, yaw, 0);
      detail.push(...vehicle.detail);
      parked.push({ modelId, x: cx, z, yaw, paint, plate, root: vehicle.root, vehicle });
      // Collider tròn: xe dài 2 vòng (đầu/đuôi), xe ngắn 1 vòng.
      const r = Math.max(0.42, def.dims[1] / 2 + 0.12);
      if (len > 3) {
        colliders.push({ x: cx - len / 4, z, r, label: `parked-${modelId}` });
        colliders.push({ x: cx + len / 4, z, r, label: `parked-${modelId}` });
      } else {
        colliders.push({ x: cx, z, r: Math.max(r, len * 0.32), label: `parked-${modelId}` });
      }
      placed++;
      cursor += len + (q === "low" ? 2.4 : q === "medium" ? 1.5 : 0.55)
        + seedRand(seed, rowSalt + guard) * (q === "high" ? 0.8 : 1.3);
    }
  };
  parkRow(3.6, 0, NEAR_POOL, nearTarget, 11);
  parkRow(10.6, 180, FAR_POOL, farTarget, 101);

  // --- Cây xanh phía nhà (z=-3.15, lệch khỏi mặt sạp) + chậu hoa vỉa hè ---
  const treeStep = q === "low" ? 13 : q === "medium" ? 8.7 : 6.5;
  for (let x = -26; x <= 26; x += treeStep) {
    const tx = x + (seedRand(seed, Math.round(x)) - 0.5) * 1.6;
    if (SLOT_XS.some((sx) => Math.abs(tx - sx) < 1.4)) continue; // không che sạp
    buildTree(engine, root, { x: tx, z: -3.15, seed: `${seed}:tree:${Math.round(x)}` });
    colliders.push({ x: tx, z: -3.15, r: 0.34, label: "tree" });
  }
  const potXs = q === "low" ? [-16, 0, 16] : [-24, -16, -8, 0, 8, 16, 24];
  for (const x of potXs) {
    buildFlowerPot(engine, root, { x: x + 0.9, z: 2.75, seed: `${seed}:pot:${x}` });
    colliders.push({ x: x + 0.9, z: 2.75, r: 0.36, label: "flower-pot" });
  }

  // --- Đèn đường 2 bên (hàng gần tay vươn ra đường, hàng xa quay ngược) ---
  const lampXs = q === "low" ? [-20, 0, 20] : [-24, -12, 0, 12, 24];
  for (const x of lampXs) {
    const lamp = buildStreetLamp(engine, root, { x, z: 3.05, seed: `${seed}:lamp:${x}` });
    detail.push(lamp.children.find((c) => c.name === "lampBulb")!);
    colliders.push({ x, z: 3.05, r: 0.18, label: "lamp-post" });
  }
  if (q !== "low") {
    for (const x of [-18, -6, 6, 18]) {
      const lamp = buildStreetLamp(engine, root, { x, z: 11.6, yaw: 180, seed: `${seed}:lampF:${x}` });
      detail.push(lamp.children.find((c) => c.name === "lampBulb")!);
      colliders.push({ x, z: 11.6, r: 0.18, label: "lamp-post" });
    }
  }

  // --- Biển hiệu cửa hàng: treo phía nhà + biển đứng lệch sạp ---
  const signNames = ["TẠP HÓA", "CÀ PHÊ", "PHỞ BÒ", "TIỆM MAY", "HỚT TÓC", "BÁNH MÌ", "THUỐC TÂY", "TRÀ SỮA"];
  const signXs = q === "low" ? [-16, 8] : [-24, -16, -8, 0, 8, 16, 24];
  signXs.forEach((x, i) => {
    buildShopSign(engine, root, {
      x, z: -3.7, seed: `${seed}:sign:${x}`, text: signNames[i % signNames.length], hanging: true,
    });
  });
  if (q === "high") {
    SLOT_XS.forEach((x, i) => {
      buildShopSign(engine, root, {
        x: x + 3.1, z: 2.5, yaw: -18, seed: `${seed}:signS:${x}`,
        text: signNames[(i + 3) % signNames.length],
      });
      colliders.push({ x: x + 3.1, z: 2.5, r: 0.22, label: "shop-sign" });
    });
  }

  // --- Thùng rác + ghế đá vỉa hè (giữa các sạp, không chắn lối) ---
  const binXs = q === "low" ? [-8, 8] : [-16, -8, 0, 8, 16];
  for (const x of binXs) {
    buildTrashBin(engine, root, { x: x - 0.9, z: 2.8, seed: `${seed}:bin:${x}` });
    colliders.push({ x: x - 0.9, z: 2.8, r: 0.34, label: "trash-bin" });
  }
  // Ghế vỉa hè z=2.85 hướng ra đường, tránh vạch qua đường x=±16/0.
  const benchXs = q === "low" ? [-8] : q === "medium" ? [-8, 8] : [-24, -8, 8, 24];
  for (const x of benchXs) {
    buildBench(engine, root, { x, z: 2.85, yaw: 0, seed: `${seed}:bench:${x}` });
    colliders.push({ x, z: 2.85, r: 0.8, label: "bench" });
  }

  // --- Cột điện phía nhà + dây nối (medium/high) ---
  const poleXs = q === "low" ? [-24, 24] : [-24, -8, 8, 24];
  for (const x of poleXs) {
    buildUtilityPole(engine, root, { x, z: -3.45, seed: `${seed}:pole:${x}` });
    colliders.push({ x, z: -3.45, r: 0.24, label: "utility-pole" });
  }
  if (q !== "low") {
    for (let i = 0; i + 1 < poleXs.length; i++) {
      const x0 = poleXs[i], x1 = poleXs[i + 1];
      for (const [dy, dz] of [[6.02, 0], [5.45, 0.12]] as const) {
        const wire = box(root, engine, "powerWire", x1 - x0, 0.03, 0.03,
          (x0 + x1) / 2, dy - 0.18, -3.45 + dz, DARK, 0.9, false);
        detail.push(wire);
      }
    }
  }

  // --- Vạch qua đường + vạch tim đường đứt đoạn ---
  for (const x of crosswalkXs) detail.push(buildCrosswalk(engine, root, x));
  if (q !== "low") {
    for (let x = -28; x <= 28; x += 3.2) {
      if (crosswalkXs.some((wx) => Math.abs(x - wx) < 2)) continue;
      detail.push(box(root, engine, "laneDash", 1.6, 0.025, 0.14, x, 0.02, 7.2,
        [0.98, 0.85, 0.35], 0.9, false));
    }
  }

  let disposed = false;
  let detailOn = true;
  return {
    root, parked, colliders, detail,
    setDetail(on: boolean): void {
      if (disposed || detailOn === on) return;
      detailOn = on;
      for (const e of detail) e.isActive = on;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      root.destroy();
    },
  };
}
