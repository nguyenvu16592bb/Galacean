/**
 * world/pet-builder.ts — Dựng thú cưng procedural chibi từ pet-catalog.ts
 * (2026-12-13). Mặt hướng +Z như nhân vật chibi, gốc root ở mặt đất,
 * root.transform.scale đã đặt theo loài×evo (main chỉ đặt vị trí/yaw,
 * đừng ghi đè scale; muốn to/nhỏ thêm thì nhân vào pet.scale).
 *
 * Ít entity: ~13–24/pet kể cả evo cao + outfit (đếm cả root/body group).
 * Chi tiết nhỏ (mắt/mũi/vằn/ngọc/hào quang) nằm trong detail[] để LOD xa
 * tắt bằng setDetail(false). Animation thuần transform, không cấp phát
 * trong update(): nhún thân, vẫy đuôi, vỗ cánh, chân bước, tai vẫy,
 * hào quang evo 4 xoay/nhấp nhô, vòng sáng evo 3+ phồng xẹp.
 */
import { Engine, Entity } from "@galacean/engine";
import { ball, box, cone, cyl } from "./character.js";
import {
  PET_BY_ID, clampEvo, parsePetCode, petScaleAt, sanitizePet,
} from "./pet-catalog.js";
import type { PetInstance, PetSpeciesDef } from "./pet-catalog.js";
import type { RGB } from "./model-catalog.js";

const DARK: RGB = [0.14, 0.13, 0.16];
const GOLD: RGB = [0.98, 0.8, 0.3];
const WHITE: RGB = [0.98, 0.98, 0.96];

export interface PetParts {
  /** Nhóm thân (nhún/lơ lửng khi bay) — mọi khối gắn dưới đây. */
  body: Entity;
  head: Entity;
  earL: Entity | null;
  earR: Entity | null;
  tail: Entity | null;
  /** Chân (4 chân / 2 chân chim / tay+chân khỉ), thứ tự [trước-trái,
   *  trước-phải, sau-trái, sau-phải] hoặc [trái, phải]. */
  legs: Entity[];
  wingL: Entity | null;
  wingR: Entity | null;
  halo: Entity | null;
  aura: Entity | null;
}

export interface PetModel {
  root: Entity;
  def: PetSpeciesDef;
  evo: number;
  outfit: string;
  /** Scale đã áp lên root (loài × evo). */
  scale: number;
  parts: PetParts;
  detail: Entity[];
  detailOn: boolean;
  /** speed = m/s di chuyển hiện tại; flying = đang bay (loài bay + main
   *  quyết, vd chủ dùng khinh công). time = giờ game (giây). */
  update(dt: number, time: number, speed: number, flying?: boolean): void;
  setDetail(on: boolean): void;
  dispose(): void;
}

/**
 * Dựng 1 thú cưng. `species` nhận id loài hoặc PetSpeciesDef; loài lạ ->
 * cho-co. `detail=false` dựng xong tắt ngay chi tiết nhỏ (LOD xa).
 */
export function buildPetModel(
  engine: Engine, parent: Entity,
  species: string | PetSpeciesDef,
  evo = 0, outfit = "none", detail = true,
): PetModel {
  const def = typeof species === "string"
    ? (PET_BY_ID[species] ?? PET_BY_ID["cho-co"]) : species;
  const ev = clampEvo(evo);
  const scale = petScaleAt(def.id, ev);
  const { body: C, belly: B, accent: A } = def.colors;
  const root = parent.createChild(`Pet-${def.id}`);
  root.transform.setScale(scale, scale, scale);
  const bodyG = root.createChild("PetBody");
  const detailArr: Entity[] = [];
  const parts: PetParts = {
    body: bodyG, head: bodyG, earL: null, earR: null, tail: null,
    legs: [], wingL: null, wingR: null, halo: null, aura: null,
  };
  // Tọa độ cục bộ chuẩn hóa ~1 đơn vị = chiều dài thân; scale lo kích thước thật.
  const eye = (x: number, y: number, z: number, r = 0.045): void => {
    detailArr.push(ball(bodyG, engine, "eye", r, x, y, z, DARK, 1, false, 8));
  };
  const leg = (x: number, z: number, len: number, r: number, c: RGB): Entity => {
    const e = cyl(bodyG, engine, "leg", r, r * 1.15, len, x, len / 2, z, c, 8);
    parts.legs.push(e);
    return e;
  };
  const wing = (side: number, y: number, z: number, len: number, c: RGB): Entity => {
    const w = box(bodyG, engine, side < 0 ? "wingL" : "wingR",
      len, 0.05, len * 0.62, side * (0.3 + len / 2), y, z, c, 0.8);
    w.transform.setRotation(0, side * -14, side * 10);
    if (side < 0) parts.wingL = w; else parts.wingR = w;
    return w;
  };
  const earPair = (y: number, z: number, spread: number): void => {
    for (const side of [-1, 1]) {
      let e: Entity;
      if (def.ear === "long") { // thỏ: tai dài đứng, trong hồng
        e = ball(bodyG, engine, "ear", 0.11, side * spread, y + 0.24, z, C, 2.6);
        e.transform.setScale(0.62, 2.6, 0.4);
        e.transform.setRotation(-6, 0, side * -9);
      } else if (def.ear === "flop") { // chó: tai cụp rủ
        e = ball(bodyG, engine, "ear", 0.13, side * (spread + 0.1), y - 0.08, z, A, 1.5);
        e.transform.setScale(0.55, 1.5, 0.8);
        e.transform.setRotation(0, 0, side * 16);
      } else if (def.ear === "round") { // gấu trúc/khỉ: tai tròn
        e = ball(bodyG, engine, "ear", 0.12, side * (spread + 0.12), y + 0.1, z, A, 1);
        e.transform.setScale(1, 1, 0.55);
      } else { // pointy: mèo/cáo/kỳ lân/heo
        e = cone(bodyG, engine, "ear", 0.11, 0.26, side * spread, y + 0.16, z, C, 8);
        e.transform.setRotation(0, 0, side * -12);
      }
      if (side < 0) parts.earL = e; else parts.earR = e;
    }
  };
  const tailMake = (y: number, z: number): void => {
    let t: Entity;
    switch (def.tail) {
      case "bushy": // cáo: đuôi xù to
        t = ball(bodyG, engine, "tail", 0.2, 0, y, z - 0.18, C, 1.15);
        t.transform.setScale(0.85, 0.95, 1.7);
        t.transform.setRotation(-24, 0, 0);
        break;
      case "feather": // chim/phượng: đuôi lông dài (phượng dài hơn)
        t = box(bodyG, engine, "tail", 0.3, 0.05, def.id === "phuong-hoang" ? 0.95 : 0.45,
          0, y, z - (def.id === "phuong-hoang" ? 0.45 : 0.2), A, 0.8);
        t.transform.setRotation(16, 0, 0);
        break;
      case "flame": // rồng: đuôi thuôn + chóp lửa (detail)
        t = cone(bodyG, engine, "tail", 0.14, 0.62, 0, y, z - 0.26, C, 10);
        t.transform.setRotation(-96, 0, 0);
        detailArr.push(cone(bodyG, engine, "tailFlame", 0.11, 0.3, 0, y + 0.08, z - 0.62,
          [0.98, 0.55, 0.2], 8, false));
        break;
      case "curl": // khỉ/heo: đuôi cong 1 đoạn chếch lên
        t = cyl(bodyG, engine, "tail", 0.035, 0.05, 0.55, 0.1, y + 0.14, z - 0.18, A, 8);
        t.transform.setRotation(52, 0, -24);
        break;
      case "long": // mèo/kỳ lân: đuôi dài vắt lên
        t = cyl(bodyG, engine, "tail", 0.045, 0.07, 0.72, 0, y + 0.2, z - 0.24, C, 8);
        t.transform.setRotation(38, 0, 0);
        break;
      case "short": // thỏ/gấu trúc/rùa: đuôi bông/mẩu nhỏ
        t = ball(bodyG, engine, "tail", 0.11, 0, y, z - 0.08, B, 1);
        break;
      default: // wag: chó vẫy đuôi chếch lên
        t = cyl(bodyG, engine, "tail", 0.04, 0.07, 0.5, 0, y + 0.14, z - 0.16, C, 8);
        t.transform.setRotation(48, 0, 0);
    }
    parts.tail = t;
  };

  let headY = 0.72, headZ = 0.42; // vị trí đầu (outfit/evo gắn theo)
  if (def.plan === "bird") {
    const body = ball(bodyG, engine, "body", 0.36, 0, 0.52, 0, C, 1.05);
    body.transform.setScale(0.92, 1.05, 1.12);
    ball(bodyG, engine, "belly", 0.27, 0, 0.46, 0.14, B, 1);
    parts.head = ball(bodyG, engine, "head", 0.26, 0, 0.88, 0.22, C, 1);
    headY = 0.88; headZ = 0.22;
    const beak = cone(bodyG, engine, "beak", 0.09, 0.26, 0, 0.84, 0.52,
      def.id === "phuong-hoang" ? GOLD : [0.98, 0.65, 0.25], 10);
    beak.transform.setRotation(96, 0, 0);
    eye(-0.13, 0.95, 0.42); eye(0.13, 0.95, 0.42);
    if (def.id === "phuong-hoang") { // mào lửa 1 khối
      const crest = cone(bodyG, engine, "crest", 0.13, 0.42, 0, 1.22, 0.14, A, 8);
      crest.transform.setRotation(-18, 0, 0);
    } else {
      detailArr.push(ball(bodyG, engine, "crest", 0.09, 0, 1.12, 0.16, A, 1.3, false, 8));
    }
    wing(-1, 0.62, -0.02, def.id === "phuong-hoang" ? 0.72 : 0.5, A);
    wing(1, 0.62, -0.02, def.id === "phuong-hoang" ? 0.72 : 0.5, A);
    tailMake(0.48, -0.34);
    leg(-0.13, 0.05, 0.3, 0.03, [0.98, 0.65, 0.25]);
    leg(0.13, 0.05, 0.3, 0.03, [0.98, 0.65, 0.25]);
  } else if (def.plan === "turtle") {
    const shell = ball(bodyG, engine, "shell", 0.46, 0, 0.42, -0.04, A, 0.72);
    shell.transform.setScale(1, 0.72, 1.15);
    ball(bodyG, engine, "belly", 0.4, 0, 0.3, -0.02, B, 0.55);
    detailArr.push(ball(bodyG, engine, "shellMark", 0.2, 0, 0.68, -0.06, C, 0.45, false, 10));
    parts.head = ball(bodyG, engine, "head", 0.19, 0, 0.48, 0.52, C, 0.95);
    headY = 0.48; headZ = 0.52;
    eye(-0.1, 0.56, 0.67, 0.04); eye(0.1, 0.56, 0.67, 0.04);
    tailMake(0.34, -0.52);
    leg(-0.34, 0.3, 0.3, 0.09, C); leg(0.34, 0.3, 0.3, 0.09, C);
    leg(-0.34, -0.36, 0.3, 0.09, C); leg(0.34, -0.36, 0.3, 0.09, C);
  } else if (def.plan === "primate") {
    const body = ball(bodyG, engine, "body", 0.34, 0, 0.55, 0, C, 1.12);
    body.transform.setScale(0.95, 1.12, 0.9);
    ball(bodyG, engine, "belly", 0.25, 0, 0.5, 0.16, B, 1.1);
    parts.head = ball(bodyG, engine, "head", 0.29, 0, 1.08, 0.04, C, 1);
    headY = 1.08; headZ = 0.04;
    ball(bodyG, engine, "face", 0.21, 0, 1.02, 0.18, B, 0.9);
    eye(-0.1, 1.14, 0.34); eye(0.1, 1.14, 0.34);
    earPair(1.08, 0.02, 0.2);
    // Tay dài 2 bên (đung đưa như chân trước) + chân ngắn.
    const armL = cyl(bodyG, engine, "armL", 0.06, 0.07, 0.52, -0.4, 0.58, 0.02, C, 8);
    armL.transform.setRotation(0, 0, 14);
    const armR = cyl(bodyG, engine, "armR", 0.06, 0.07, 0.52, 0.4, 0.58, 0.02, C, 8);
    armR.transform.setRotation(0, 0, -14);
    parts.legs.push(armL, armR);
    leg(-0.16, 0.02, 0.32, 0.08, C); leg(0.16, 0.02, 0.32, 0.08, C);
    tailMake(0.5, -0.3);
  } else {
    // Quadruped chibi: thân tròn, đầu to phía trước +Z, 4 chân ngắn.
    const round = def.id === "gau-truc" || def.id === "heo-dat";
    const body = ball(bodyG, engine, "body", round ? 0.42 : 0.38, 0, 0.52, -0.05, C, 0.95);
    body.transform.setScale(0.95, 0.95, 1.22);
    ball(bodyG, engine, "belly", 0.3, 0, 0.44, 0.1, B, 0.9);
    parts.head = ball(bodyG, engine, "head", 0.3, 0, 0.78, 0.44, C, 0.98);
    headY = 0.78; headZ = 0.44;
    if (def.id === "heo-dat") { // mõm heo trụ tròn
      const snout = cyl(bodyG, engine, "snout", 0.14, 0.16, 0.14, 0, 0.72, 0.74, A, 12);
      snout.transform.setRotation(90, 0, 0);
    } else if (def.id === "gau-truc") { // quầng mắt đen thay mõm
      detailArr.push(ball(bodyG, engine, "patchL", 0.09, -0.14, 0.86, 0.68, A, 1.25, false, 8));
      detailArr.push(ball(bodyG, engine, "patchR", 0.09, 0.14, 0.86, 0.68, A, 1.25, false, 8));
      ball(bodyG, engine, "muzzle", 0.13, 0, 0.66, 0.68, B, 0.8);
    } else {
      const muzzle = ball(bodyG, engine, "muzzle", 0.16, 0, 0.68, 0.68, B, 0.8);
      muzzle.transform.setScale(1.05, 0.8, 1);
      detailArr.push(ball(bodyG, engine, "nose", 0.05, 0, 0.74, 0.83, DARK, 0.8, false, 8));
    }
    eye(-0.14, 0.88, 0.68); eye(0.14, 0.88, 0.68);
    if (def.id === "meo-muop") { // vằn lưng 1 khối detail
      detailArr.push(box(bodyG, engine, "stripes", 0.5, 0.06, 0.6, 0, 0.86, -0.12, A, 0.85, false));
    }
    if (def.id === "ky-lan") { // sừng xoắn vàng + bờm hồng
      const horn = cone(bodyG, engine, "horn", 0.07, 0.42, 0, 1.22, 0.52, GOLD, 10);
      horn.transform.setRotation(14, 0, 0);
      const mane = box(bodyG, engine, "mane", 0.14, 0.55, 0.3, 0, 0.92, 0.14, A, 0.85);
      mane.transform.setRotation(12, 0, 0);
    }
    if (def.id === "rong-con") { // sừng nhỏ + cánh rồng sẵn từ evo 0
      for (const side of [-1, 1]) {
        const horn = cone(bodyG, engine, "horn", 0.06, 0.3, side * 0.16, 1.12, 0.34, GOLD, 8);
        horn.transform.setRotation(-16, 0, side * -14);
      }
      wing(-1, 0.78, -0.12, 0.62, A);
      wing(1, 0.78, -0.12, 0.62, A);
    }
    earPair(0.92, 0.4, 0.18);
    tailMake(0.58, -0.48);
    const legC = def.id === "gau-truc" ? A : C;
    leg(-0.22, 0.26, 0.36, 0.09, legC); leg(0.22, 0.26, 0.36, 0.09, legC);
    leg(-0.22, -0.36, 0.36, 0.09, legC); leg(0.22, -0.36, 0.36, 0.09, legC);
  }

  // --- Tiến hóa: phụ kiện lớn dần theo bậc (tránh trùng sừng/cánh sẵn có) ---
  if (ev >= 1 && ev < 3 && def.plan !== "turtle") { // vòng cổ (evo 3+ thay bằng vòng sáng)
    const collar = cyl(bodyG, engine, "evoCollar", 0.24, 0.26, 0.09,
      0, headY - 0.26, headZ - 0.08, A, 14);
    collar.transform.setRotation(18, 0, 0);
    detailArr.push(collar);
  }
  if (ev >= 2 && def.id !== "rong-con" && def.id !== "ky-lan" && def.plan !== "bird") {
    for (const side of [-1, 1]) { // sừng nhỏ tinh anh
      const horn = cone(bodyG, engine, "evoHorn", 0.05, 0.24,
        side * 0.15, headY + 0.3, headZ - 0.1, GOLD, 8);
      horn.transform.setRotation(-12, 0, side * -16);
      detailArr.push(horn);
    }
  }
  if (ev >= 2 && def.plan === "bird" && def.id !== "phuong-hoang") {
    detailArr.push(ball(bodyG, engine, "evoGem", 0.07, 0, headY + 0.28, headZ + 0.12,
      [0.35, 0.85, 0.95], 1, false, 8));
  }
  if (ev >= 3 && !parts.wingL) { // evo 3 mọc cánh năng lượng (kể cả loài không bay: chỉ trang trí)
    wing(-1, 0.72, -0.14, 0.55, [0.75, 0.88, 0.98]);
    wing(1, 0.72, -0.14, 0.55, [0.75, 0.88, 0.98]);
    detailArr.push(parts.wingL!, parts.wingR!);
  }
  if (ev >= 3) { // vòng sáng dưới chân
    parts.aura = cyl(root, engine, "aura", 0.62, 0.62, 0.03, 0, 0.03, 0,
      ev >= 4 ? GOLD : [0.55, 0.85, 0.98], 24, false);
    detailArr.push(parts.aura);
  }
  if (ev >= 4) { // hào quang thần thú trên đầu
    parts.halo = cyl(bodyG, engine, "halo", 0.24, 0.24, 0.035, 0, headY + 0.52, headZ,
      GOLD, 20, false);
    detailArr.push(parts.halo);
  }

  // --- Outfit (1 món, id lạ = không mặc) ---
  switch (outfit) {
    case "no":
      detailArr.push(box(bodyG, engine, "bowL", 0.16, 0.1, 0.05, 0.14, headY + 0.3, headZ + 0.12, [0.92, 0.25, 0.35], 0.8, false));
      detailArr.push(box(bodyG, engine, "bowR", 0.16, 0.1, 0.05, 0.32, headY + 0.3, headZ + 0.12, [0.92, 0.25, 0.35], 0.8, false));
      break;
    case "ao-choang": {
      const cape = box(bodyG, engine, "cape", 0.62, 0.78, 0.05, 0, 0.55, -0.42, [0.85, 0.22, 0.3], 0.85);
      cape.transform.setRotation(-14, 0, 0);
      break;
    }
    case "kinh": // 1 khối kính dài (giữ trần ~25 entity/pet)
      detailArr.push(box(bodyG, engine, "shades", 0.46, 0.13, 0.04, 0, headY + 0.1, headZ + 0.27, DARK, 0.3, false));
      break;
    case "mu": {
      const hat = ball(bodyG, engine, "knitHat", 0.3, 0, headY + 0.22, headZ - 0.02, [0.95, 0.55, 0.72], 0.72);
      hat.transform.setScale(1, 0.72, 1);
      detailArr.push(ball(bodyG, engine, "pomPom", 0.09, 0, headY + 0.46, headZ - 0.02, WHITE, 1, false, 8));
      break;
    }
    case "vo-canh":
      if (!parts.wingL) { wing(-1, 0.74, -0.16, 0.6, WHITE); wing(1, 0.74, -0.16, 0.6, WHITE); }
      break;
    case "hao-quang": {
      const scarf = cyl(bodyG, engine, "scarf", 0.27, 0.29, 0.14, 0, headY - 0.24, headZ - 0.06,
        [0.98, 0.8, 0.25], 14);
      scarf.transform.setRotation(16, 0, 0);
      detailArr.push(box(bodyG, engine, "scarfTail", 0.14, 0.34, 0.04, 0.2, headY - 0.48, headZ + 0.14,
        [0.98, 0.8, 0.25], 0.85, false));
      break;
    }
    case "hao-quang-x": {
      const ring = cyl(bodyG, engine, "goldCollar", 0.26, 0.28, 0.08, 0, headY - 0.26, headZ - 0.06,
        GOLD, 16, false);
      ring.transform.setRotation(18, 0, 0);
      detailArr.push(ring);
      detailArr.push(ball(bodyG, engine, "collarGem", 0.07, 0, headY - 0.34, headZ + 0.2,
        [0.9, 0.25, 0.4], 1, false, 8));
      break;
    }
    default: break; // "none"/lạ
  }

  let phase = Math.random() * 6.28;
  let disposed = false;
  const model: PetModel = {
    root, def, evo: ev, outfit, scale, parts, detail: detailArr, detailOn: true,
    update(dt: number, time: number, speed: number, flying = false): void {
      if (disposed) return;
      const moving = speed > 0.15;
      const fly = flying && def.fly;
      phase += dt * (fly ? 11 : moving ? 7 + speed * 1.6 : 2.4);
      const p = phase;
      const hop = def.id === "tho-trang" && moving ? Math.abs(Math.sin(p)) * 0.16 : 0;
      const bob = fly ? 0.55 + Math.sin(time * 3.2) * 0.07
        : moving ? Math.abs(Math.sin(p)) * 0.07 + hop
        : Math.sin(p) * 0.02;
      bodyG.transform.setPosition(0, bob, 0);
      bodyG.transform.setRotation(fly ? 10 : moving ? 4 : 0, 0, Math.sin(p) * (moving ? 3 : 1.2));
      // Chân bước chéo cặp (trước-trái + sau-phải cùng pha).
      parts.legs.forEach((legE, i) => {
        const swing = moving && !fly ? Math.sin(p + (i === 0 || i === 3 ? 0 : Math.PI)) * 34
          : fly ? 18 : Math.sin(p + i) * 2;
        legE.transform.setRotation(swing, 0, legE.name === "armL" ? 14 : legE.name === "armR" ? -14 : 0);
      });
      if (parts.tail) {
        const wag = def.tail === "wag" || def.tail === "bushy" || def.tail === "long"
          ? Math.sin(p * 2.2) * 26 : Math.sin(p * 1.4) * 10;
        parts.tail.transform.setRotation(
          def.tail === "feather" ? 16 + Math.sin(p * 2) * 6
            : def.tail === "flame" ? -96
            : def.tail === "curl" ? 52 : def.tail === "short" ? 0 : 42,
          wag, def.tail === "curl" ? -24 : 0);
      }
      if (parts.earL && parts.earR) {
        const flop = Math.sin(p * 2) * (moving ? 10 : 4);
        const base = def.ear === "long" ? 9 : def.ear === "flop" ? 16 : def.ear === "pointy" ? 12 : 0;
        parts.earL.transform.setRotation(def.ear === "long" ? -6 : 0, 0, base + flop);
        parts.earR.transform.setRotation(def.ear === "long" ? -6 : 0, 0, -base - flop);
      }
      if (parts.wingL && parts.wingR) {
        const flap = fly ? Math.sin(p * 2.4) * 52
          : moving ? Math.sin(p * 2) * 16 : Math.sin(p) * 6;
        parts.wingL.transform.setRotation(0, 14, 10 + flap);
        parts.wingR.transform.setRotation(0, -14, -10 - flap);
      }
      if (parts.halo) {
        parts.halo.transform.setPosition(0, headY + 0.52 + Math.sin(time * 2.6) * 0.045, headZ);
        parts.halo.transform.setRotation(8, (time * 70) % 360, 0);
      }
      if (parts.aura) {
        const s = 1 + Math.sin(time * 3.4) * 0.1;
        parts.aura.transform.setScale(s, 1, s);
      }
    },
    setDetail(on: boolean): void {
      if (disposed || model.detailOn === on) return;
      model.detailOn = on;
      for (const e of detailArr) e.isActive = on;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      root.destroy();
    },
  };
  if (!detail) model.setDetail(false);
  return model;
}

/** Dựng từ mã pet presence/save "species|level|evo|outfit|name" (parse +
 *  sanitize sẵn; tên riêng main tự hiển thị ở nameplate). */
export function buildPetFromCode(
  engine: Engine, parent: Entity, code: string, detail = true,
): { pet: PetModel; instance: PetInstance } {
  const instance = parsePetCode(code);
  const pet = buildPetModel(engine, parent, instance.speciesId, instance.evo, instance.outfit, detail);
  return { pet, instance };
}

/** Dựng từ PetInstance (save đã parse). */
export function buildPetFromInstance(
  engine: Engine, parent: Entity, raw: Partial<PetInstance>, detail = true,
): { pet: PetModel; instance: PetInstance } {
  const instance = sanitizePet(raw);
  const pet = buildPetModel(engine, parent, instance.speciesId, instance.evo, instance.outfit, detail);
  return { pet, instance };
}
