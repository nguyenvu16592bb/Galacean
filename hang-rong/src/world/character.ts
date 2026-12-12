/**
 * world/character.ts — Nhân vật chibi procedural dựng khối (đầu to, toon màu sáng)
 * + animation state machine bằng transform: Idle/Walk/Run/Talk/Wave/Happy/Sad/
 * Shop/Interact/Gift/Sit/Drink/Fighting/Victory/Defeat.
 * Không có GLB sẵn; ngoại hình đổi theo Appearance + trang phục thời trang.
 */
import { Color, Engine, Entity, MeshRenderer, PBRMaterial, PrimitiveMesh } from "@galacean/engine";
import type { Appearance } from "../core/state.js";
import { FASHION } from "../data/config.js";
import type { FashionSlot } from "../data/config.js";

export type AnimState =
  | "Idle" | "Walk" | "Run" | "Talk" | "Wave" | "Happy" | "Sad" | "Shop"
  | "Interact" | "Gift" | "Sit" | "Drink" | "Fighting" | "Victory" | "Defeat";

// Cache material + geometry dùng chung: trước đây mỗi khối (mắt, tay, thùng,
// lá cây...) tạo PBRMaterial + PrimitiveMesh riêng — 32 người online là hàng
// nghìn material/buffer trùng nhau, đổi state GPU liên tục. Nay cùng màu/
// cùng kích thước dùng chung 1 material + 1 mesh (transform vẫn riêng).
// Cache theo TỪNG engine: trang có 2 canvas/engine (viewer nhà/xe + phố)
// mà dùng chung material/mesh của engine này sang engine kia sẽ hỏng
// render (mất dải giữa model — đo thật ở model-preview). Trong 1 engine
// vẫn dùng chung như cũ nên không mất tối ưu draw call của perf.
const matCaches = new WeakMap<Engine, Map<string, PBRMaterial>>();
function matCacheFor(engine: Engine): Map<string, PBRMaterial> {
  let m = matCaches.get(engine);
  if (!m) { m = new Map(); matCaches.set(engine, m); }
  return m;
}
export function mat(engine: Engine, c: [number, number, number], rough = 0.85, cache = true): PBRMaterial {
  const key = `${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)}|${rough}`;
  const matCache = matCacheFor(engine);
  if (cache) {
    const hit = matCache.get(key);
    if (hit) return hit;
  }
  const m = new PBRMaterial(engine);
  m.baseColor = new Color(Math.pow(c[0], 1.45), Math.pow(c[1], 1.45), Math.pow(c[2], 1.45), 1);
  m.roughness = rough;
  m.metallic = 0;
  if (cache) matCache.set(key, m);
  return m;
}

type PrimMesh = ReturnType<typeof PrimitiveMesh.createCuboid>;
const meshCaches = new WeakMap<Engine, Map<string, PrimMesh>>();
function prim(engine: Engine, key: string, make: () => PrimMesh): PrimMesh {
  let cache = meshCaches.get(engine);
  if (!cache) { cache = new Map(); meshCaches.set(engine, cache); }
  let m = cache.get(key);
  if (!m) { m = make(); cache.set(key, m); }
  return m;
}
const q = (v: number): number => Math.round(v * 1000);

export function box(parent: Entity, engine: Engine, name: string,
  sx: number, sy: number, sz: number, x: number, y: number, z: number,
  c: [number, number, number], rough = 0.85, shadow = true): Entity {
  const e = parent.createChild(name);
  const r = e.addComponent(MeshRenderer);
  r.mesh = prim(engine, `b${q(sx)},${q(sy)},${q(sz)}`, () => PrimitiveMesh.createCuboid(engine, sx, sy, sz));
  r.setMaterial(mat(engine, c, rough));
  r.castShadows = shadow; r.receiveShadows = shadow;
  e.transform.setPosition(x, y, z);
  return e;
}

export function ball(parent: Entity, engine: Engine, name: string, radius: number,
  x: number, y: number, z: number, c: [number, number, number], sy = 1,
  shadow = true, seg = 14): Entity {
  const e = parent.createChild(name);
  const r = e.addComponent(MeshRenderer);
  r.mesh = prim(engine, `s${q(radius)},${seg}`, () => PrimitiveMesh.createSphere(engine, radius, seg));
  r.setMaterial(mat(engine, c, 0.7));
  r.castShadows = shadow; r.receiveShadows = shadow;
  e.transform.setPosition(x, y, z);
  e.transform.setScale(1, sy, 1);
  return e;
}

export function cyl(parent: Entity, engine: Engine, name: string,
  rTop: number, rBot: number, h: number, x: number, y: number, z: number,
  c: [number, number, number], seg = 12, shadow = true): Entity {
  const e = parent.createChild(name);
  const r = e.addComponent(MeshRenderer);
  r.mesh = prim(engine, `c${q(rTop)},${q(rBot)},${q(h)},${seg}`,
    () => PrimitiveMesh.createCylinder(engine, rTop, rBot, h, seg));
  r.setMaterial(mat(engine, c, 0.8));
  r.castShadows = shadow; r.receiveShadows = shadow;
  e.transform.setPosition(x, y, z);
  return e;
}

export function cone(parent: Entity, engine: Engine, name: string,
  radius: number, h: number, x: number, y: number, z: number,
  c: [number, number, number], seg = 14, shadow = true): Entity {
  const e = parent.createChild(name);
  const r = e.addComponent(MeshRenderer);
  r.mesh = prim(engine, `k${q(radius)},${q(h)},${seg}`, () => PrimitiveMesh.createCone(engine, radius, h, seg));
  r.setMaterial(mat(engine, c, 0.8));
  r.castShadows = shadow; r.receiveShadows = shadow;
  e.transform.setPosition(x, y, z);
  return e;
}

export interface ChibiParts {
  root: Entity;
  body: Entity;
  head: Entity;
  armL: Entity; armR: Entity;
  legL: Entity; legR: Entity;
  hatSlot: Entity; glassesSlot: Entity; accSlot: Entity;
  shirtMesh: Entity; shoeL: Entity; shoeR: Entity;
  state: AnimState;
  stateUntil: number;
  phase: number;
  /** Chi tiết nhỏ (mắt/má/miệng/nơ/bàn tay/thắt lưng): ẩn khi nhân vật xa
   *  hoặc đông người (LOD) — silhouette giữ nguyên, bớt ~7 draw call/người. */
  detail: Entity[];
  detailOn: boolean;
}

/** Bật/tắt chi tiết nhỏ theo LOD (chỉ chạm entity khi trạng thái đổi). */
export function setChibiDetail(parts: ChibiParts, on: boolean): void {
  if (parts.detailOn === on) return;
  parts.detailOn = on;
  for (const e of parts.detail) e.isActive = on;
}

/** Dựng 1 nhân vật chibi cao ~1.35m, đầu to. Gốc root ở mặt đất. */
export function buildChibi(engine: Engine, parent: Entity, app: Appearance, scale = 1): ChibiParts {
  const root = parent.createChild("Chibi");
  root.transform.setScale(scale, scale, scale);
  const body = root.createChild("Body");
  const detail: Entity[] = [];

  // Chân (pivot ở hông y=0.42)
  const mkLeg = (side: number): Entity => {
    const pivot = body.createChild(side < 0 ? "LegL" : "LegR");
    pivot.transform.setPosition(side * 0.11, 0.42, 0);
    box(pivot, engine, "pant", 0.15, 0.34, 0.17, 0, -0.17, 0, app.pants);
    const shoe = box(pivot, engine, "shoe", 0.16, 0.09, 0.26, 0, -0.38, 0.04, [0.95, 0.95, 0.95]);
    shoe.name = side < 0 ? "ShoeL" : "ShoeR";
    return pivot;
  };
  const legL = mkLeg(-1);
  const legR = mkLeg(1);

  // Thân áo
  const shirtMesh = box(body, engine, "Shirt", 0.46, 0.5, 0.3, 0, 0.67, 0, app.shirt);
  detail.push(box(body, engine, "Belt", 0.47, 0.08, 0.31, 0, 0.45, 0, [0.35, 0.25, 0.18], 0.85, false));

  // Tay (pivot ở vai y=0.86)
  const mkArm = (side: number): Entity => {
    const pivot = body.createChild(side < 0 ? "ArmL" : "ArmR");
    pivot.transform.setPosition(side * 0.3, 0.86, 0);
    box(pivot, engine, "sleeve", 0.14, 0.2, 0.15, 0, -0.08, 0, app.shirt);
    box(pivot, engine, "arm", 0.12, 0.3, 0.13, 0, -0.3, 0, app.skin);
    detail.push(ball(pivot, engine, "hand", 0.075, 0, -0.47, 0, app.skin, 1, false, 10));
    return pivot;
  };
  const armL = mkArm(-1);
  const armR = mkArm(1);

  // Đầu to
  const head = body.createChild("Head");
  head.transform.setPosition(0, 1.14, 0);
  ball(head, engine, "skull", 0.27, 0, 0.05, 0, app.skin, 1.05, true, 16);
  // Mắt + má + miệng theo khuôn mặt
  const eyeC: [number, number, number] = app.face === 2 ? [0.35, 0.2, 0.5] : [0.12, 0.1, 0.12];
  detail.push(ball(head, engine, "eyeL", 0.032, -0.1, 0.08, 0.245, eyeC, 1, false, 8));
  detail.push(ball(head, engine, "eyeR", 0.032, 0.1, 0.08, 0.245, eyeC, 1, false, 8));
  if (app.face !== 1) {
    detail.push(ball(head, engine, "cheekL", 0.045, -0.17, -0.03, 0.21, [0.98, 0.62, 0.6], 0.6, false, 8));
    detail.push(ball(head, engine, "cheekR", 0.045, 0.17, -0.03, 0.21, [0.98, 0.62, 0.6], 0.6, false, 8));
  }
  detail.push(box(head, engine, "mouth", 0.09, 0.025, 0.02, 0, -0.08, 0.26, [0.75, 0.35, 0.35], 0.85, false));
  // Tóc theo kiểu
  if (app.hairStyle === 0) {
    // Tóc dài (nữ) / phủ sau đầu
    ball(head, engine, "hairTop", 0.285, 0, 0.14, -0.03, app.hairColor, 0.85);
    box(head, engine, "hairBack", 0.44, 0.55, 0.14, 0, -0.18, -0.2, app.hairColor);
  } else if (app.hairStyle === 1) {
    ball(head, engine, "hairTop", 0.28, 0, 0.16, -0.02, app.hairColor, 0.75);
    ball(head, engine, "bun", 0.11, 0, 0.34, -0.12, app.hairColor);
  } else {
    ball(head, engine, "hairTop", 0.275, 0, 0.17, -0.01, app.hairColor, 0.7);
    cone(head, engine, "spike", 0.09, 0.22, 0.05, 0.38, 0, app.hairColor, 8);
  }
  if (app.gender === "nu") detail.push(box(head, engine, "bow", 0.12, 0.06, 0.04, 0.18, 0.3, 0.12, [0.95, 0.4, 0.55], 0.85, false));

  const hatSlot = head.createChild("HatSlot");
  const glassesSlot = head.createChild("GlassesSlot");
  const accSlot = body.createChild("AccSlot");

  const shoeL = legL.children.find((c) => c.name === "ShoeL")!;
  const shoeR = legR.children.find((c) => c.name === "ShoeR")!;

  return {
    root, body, head, armL, armR, legL, legR,
    hatSlot, glassesSlot, accSlot, shirtMesh, shoeL, shoeR,
    state: "Idle", stateUntil: 0, phase: Math.random() * 6,
    detail, detailOn: true,
  };
}

function clearChildren(e: Entity): void {
  [...e.children].forEach((c) => c.destroy());
}

function setMeshColor(e: Entity, engine: Engine, c: [number, number, number]): void {
  const r = e.getComponent(MeshRenderer);
  if (r) r.setMaterial(mat(engine, c, 0.8));
}

/** Áp trang phục thời trang lên nhân vật 3D (màu áo/giày + mũ/kính/phụ kiện). */
export function applyFashion(engine: Engine, parts: ChibiParts, equipped: Partial<Record<FashionSlot, string>>, baseShirt: [number, number, number]): void {
  clearChildren(parts.hatSlot);
  clearChildren(parts.glassesSlot);
  clearChildren(parts.accSlot);
  setMeshColor(parts.shirtMesh, engine, baseShirt);
  setMeshColor(parts.shoeL, engine, [0.95, 0.95, 0.95]);
  setMeshColor(parts.shoeR, engine, [0.95, 0.95, 0.95]);
  for (const [slot, id] of Object.entries(equipped)) {
    const f = FASHION.find((x) => x.id === id);
    if (!f) continue;
    if (slot === "hat") {
      if (f.id === "non-la") cone(parts.hatSlot, engine, "nonla", 0.42, 0.2, 0, 0.34, 0, f.color, 18);
      else if (f.id === "mu-cowboy") {
        cyl(parts.hatSlot, engine, "brim", 0.4, 0.4, 0.04, 0, 0.3, 0, f.color, 18);
        cyl(parts.hatSlot, engine, "crown", 0.2, 0.23, 0.2, 0, 0.42, 0, f.color, 14);
      } else {
        ball(parts.hatSlot, engine, "cap", 0.29, 0, 0.2, -0.01, f.color, 0.7);
        box(parts.hatSlot, engine, "visor", 0.3, 0.03, 0.22, 0, 0.22, 0.32, f.color);
      }
    } else if (slot === "glasses") {
      box(parts.glassesSlot, engine, "lensL", 0.13, 0.1, 0.03, -0.1, 0.08, 0.26, f.color, 0.3, false);
      box(parts.glassesSlot, engine, "lensR", 0.13, 0.1, 0.03, 0.1, 0.08, 0.26, f.color, 0.3, false);
      box(parts.glassesSlot, engine, "bridge", 0.08, 0.025, 0.03, 0, 0.1, 0.26, f.color, 0.3, false);
    } else if (slot === "top") {
      setMeshColor(parts.shirtMesh, engine, f.color);
    } else if (slot === "shoes") {
      setMeshColor(parts.shoeL, engine, f.color);
      setMeshColor(parts.shoeR, engine, f.color);
    } else if (slot === "accessory") {
      if (f.id === "ba-lo") box(parts.accSlot, engine, "backpack", 0.4, 0.48, 0.2, 0, 0.68, -0.26, f.color);
      else if (f.id === "dong-ho") box(parts.accSlot, engine, "watch", 0.1, 0.06, 0.14, 0.3, 0.45, 0, f.color, 0.35, false);
      else box(parts.accSlot, engine, "scarf", 0.34, 0.12, 0.34, 0, 0.93, 0, f.color);
    }
  }
}

/** Đặt trạng thái animation; dur>0 thì tự về Idle sau dur giây (time = giờ game). */
export function setAnim(parts: ChibiParts, state: AnimState, time: number, dur = 0): void {
  parts.state = state;
  parts.stateUntil = dur > 0 ? time + dur : 0;
}

const D = 180 / Math.PI;

/** Cập nhật pose procedural theo trạng thái. speed = tốc độ di chuyển hiện tại. */
export function updateAnim(parts: ChibiParts, dt: number, time: number, speed: number): void {
  if (parts.stateUntil > 0 && time > parts.stateUntil) {
    parts.state = "Idle";
    parts.stateUntil = 0;
  }
  const moving = speed > 0.15;
  const st: AnimState = moving ? (speed > 3.4 ? "Run" : "Walk") : parts.state;
  parts.phase += dt * (st === "Run" ? 13 : st === "Walk" ? 9 : 2.2);
  const p = parts.phase;
  const sin = Math.sin;
  let bodyY = 0, bodyRotX = 0, headRotZ = 0, headRotX = 0;
  let armLx = sin(p) * 4, armRx = -sin(p) * 4, armLz = 6, armRz = -6;
  let legLx = 0, legRx = 0;

  switch (st) {
    case "Idle":
      bodyY = sin(p) * 0.015;
      armLx = sin(p) * 5; armRx = -sin(p) * 5;
      break;
    case "Walk":
      bodyY = Math.abs(sin(p)) * 0.05;
      legLx = sin(p) * 38; legRx = -sin(p) * 38;
      armLx = -sin(p) * 32; armRx = sin(p) * 32;
      bodyRotX = 4;
      break;
    case "Run":
      bodyY = Math.abs(sin(p)) * 0.09;
      legLx = sin(p) * 58; legRx = -sin(p) * 58;
      armLx = -sin(p) * 55 - 20; armRx = sin(p) * 55 - 20;
      bodyRotX = 12;
      break;
    case "Talk":
      armRx = -45 + sin(p * 3) * 18; armLx = -20 + sin(p * 3 + 1) * 12;
      headRotZ = sin(p * 1.5) * 6;
      bodyY = sin(p * 2) * 0.02;
      break;
    case "Wave":
      armRz = -155; armRx = sin(p * 6) * 25;
      bodyY = Math.abs(sin(p * 3)) * 0.03;
      break;
    case "Happy":
      bodyY = Math.abs(sin(p * 4)) * 0.14;
      armLz = 140; armRz = -140;
      headRotZ = sin(p * 4) * 8;
      break;
    case "Sad":
      bodyY = -0.04; headRotX = 22; bodyRotX = 10;
      armLx = 8; armRx = 8;
      break;
    case "Shop":
    case "Interact":
      armRx = -70 + sin(p * 4) * 22; armLx = -55 + sin(p * 4 + 2) * 18;
      bodyY = sin(p * 4) * 0.02;
      break;
    case "Gift":
      armLx = -80; armRx = -80;
      bodyY = sin(p * 2) * 0.03;
      headRotZ = 6;
      break;
    case "Sit":
      bodyY = -0.34; legLx = -85; legRx = -85;
      armLx = -25; armRx = -25;
      break;
    case "Drink":
      bodyY = -0.34; legLx = -85; legRx = -85;
      armRx = -125 + sin(p * 1.2) * 8; headRotX = -14;
      armLx = -25;
      break;
    case "Fighting":
      bodyY = Math.abs(sin(p * 5)) * 0.06;
      armLx = -70 + sin(p * 7) * 45; armRx = -70 - sin(p * 7) * 45;
      legLx = sin(p * 5) * 15; legRx = -sin(p * 5) * 15;
      bodyRotX = 8;
      break;
    case "Victory":
      bodyY = Math.abs(sin(p * 5)) * 0.16;
      armLz = 165; armRz = -165;
      break;
    case "Defeat":
      bodyY = -0.22; headRotX = 30; bodyRotX = 18;
      armLz = 2; armRz = -2;
      break;
  }
  parts.body.transform.setPosition(0, bodyY, 0);
  parts.body.transform.setRotation(bodyRotX, 0, 0);
  parts.head.transform.setRotation(headRotX, 0, headRotZ);
  parts.armL.transform.setRotation(armLx, 0, armLz);
  parts.armR.transform.setRotation(armRx, 0, armRz);
  parts.legL.transform.setRotation(legLx, 0, 0);
  parts.legR.transform.setRotation(legRx, 0, 0);
  void D;
}
