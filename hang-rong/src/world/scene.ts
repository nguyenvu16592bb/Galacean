/**
 * world/scene.ts — Dựng phố 2.5D/3D chibi procedural cho từng khu vực:
 * nhà phố vàng kem cửa sắt, vỉa hè, lòng đường + xe máy, cây lay, dù sọc,
 * ghế nhựa, đèn lồng, sạp hàng, chim, khói bếp, mưa. Layer theo GDD:
 * Sky > Background Buildings > Environment > Main Street > Sidewalk >
 * Stalls > Characters > Foreground > Effects > UI (DOM).
 */
import {
  BackgroundMode, Color, DirectLight, Engine, Entity, FogMode, MeshRenderer,
  PrimitiveMesh, Scene, ShadowResolution, ShadowType, SkyProceduralMaterial,
} from "@galacean/engine";
import { ball, box, cone, cyl, mat } from "./character.js";
import type { AreaId, District } from "../data/config.js";

export const STREET_X = 30; // biên phố x ∈ [-30, 30]

export interface WorldRefs {
  root: Entity;
  sun: DirectLight;
  sunEntity: Entity;
  skyMat: SkyProceduralMaterial;
  trees: Entity[];
  lanterns: Entity[];
  motorbikes: Array<{ e: Entity; speed: number; lane: number; x: number }>;
  birds: Entity[];
  smoke: Entity[];
  rain: Entity | null;
  stallShelf: Map<number, Entity>; // slot -> entity kệ để bày hàng 3D
  stallSigns: Map<number, Entity>;
}

const UMBRELLA_COLORS: Array<[number, number, number]> = [
  [0.95, 0.35, 0.3], [0.25, 0.6, 0.95], [0.98, 0.8, 0.25], [0.4, 0.85, 0.45], [0.95, 0.55, 0.75], [0.98, 0.6, 0.25],
];

export function setupSkyAndLight(engine: Engine, scene: Scene): { sun: DirectLight; sunEntity: Entity; skyMat: SkyProceduralMaterial } {
  scene.background.mode = BackgroundMode.Sky;
  const skyMat = new SkyProceduralMaterial(engine);
  skyMat.skyTint = new Color(0.45, 0.68, 0.96, 1);
  skyMat.groundTint = new Color(0.55, 0.5, 0.42, 1);
  skyMat.atmosphereThickness = 0.9;
  skyMat.sunSize = 0.05;
  scene.background.sky.material = skyMat;
  scene.background.sky.mesh = PrimitiveMesh.createCuboid(engine, 1, 1, 1);
  scene.fogMode = FogMode.Linear;
  scene.fogColor = new Color(0.82, 0.88, 0.95, 1);
  scene.fogStart = 45;
  scene.fogEnd = 110;
  scene.castShadows = true;
  scene.shadowResolution = ShadowResolution.Medium;
  scene.shadowDistance = 42;
  const sunEntity = scene.createRootEntity("Sun");
  const sun = sunEntity.addComponent(DirectLight);
  sun.color = new Color(1.25, 1.18, 1.05, 1);
  sun.shadowType = ShadowType.SoftHigh;
  sun.shadowStrength = 0.5;
  sun.shadowBias = 0.002;
  sun.shadowNormalBias = 0.02;
  sunEntity.transform.setRotation(-52, -28, 0);
  scene.ambientLight.diffuseSolidColor = new Color(0.66, 0.7, 0.76, 1);
  scene.ambientLight.diffuseIntensity = 0.95;
  scene.ambientLight.specularIntensity = 0.35;
  return { sun, sunEntity, skyMat };
}

function plane(parent: Entity, engine: Engine, name: string, w: number, d: number,
  x: number, y: number, z: number, c: [number, number, number]): Entity {
  const e = parent.createChild(name);
  const r = e.addComponent(MeshRenderer);
  r.mesh = PrimitiveMesh.createPlane(engine, w, d);
  r.setMaterial(mat(engine, c, 0.95));
  r.receiveShadows = true;
  r.castShadows = false;
  e.transform.setPosition(x, y, z);
  return e;
}

/** Nhà phố: khối vàng kem, cửa sắt cuốn, cửa sổ, mái ngói, biển hiệu màu. */
function shophouse(parent: Entity, engine: Engine, x: number, w: number, h: number,
  wall: [number, number, number], sign: [number, number, number], seed: number): void {
  const g = parent.createChild("Shophouse");
  g.transform.setPosition(x, 0, -6.2);
  box(g, engine, "wall", w, h, 2.4, 0, h / 2, 0, wall);
  // Mái
  const roof = box(g, engine, "roof", w + 0.5, 0.22, 3.0, 0, h + 0.12, 0, [0.78, 0.38, 0.28]);
  roof.transform.setRotation(6, 0, 0);
  // Cửa sắt cuốn tầng trệt
  box(g, engine, "door", w * 0.62, 1.9, 0.08, 0, 0.95, 1.24, [0.55, 0.6, 0.66], 0.5);
  for (let i = 0; i < 5; i++) {
    box(g, engine, "slat", w * 0.62, 0.05, 0.03, 0, 0.35 + i * 0.36, 1.29, [0.42, 0.47, 0.53], 0.5);
  }
  // Biển hiệu
  box(g, engine, "sign", w * 0.85, 0.55, 0.12, 0, 2.35, 1.3, sign, 0.6);
  box(g, engine, "signStripe", w * 0.85, 0.12, 0.13, 0, 2.12, 1.3, [1, 1, 1], 0.6);
  // Cửa sổ tầng trên + ban công
  const floors = Math.max(1, Math.floor((h - 2.8) / 1.6));
  for (let f = 0; f < floors; f++) {
    const y = 3.3 + f * 1.6;
    if (y > h - 0.6) break;
    for (const dx of [-w * 0.26, w * 0.26]) {
      box(g, engine, "win", 0.85, 1.05, 0.08, dx, y, 1.24, [0.35, 0.55, 0.75], 0.35);
      box(g, engine, "winFrame", 0.95, 0.08, 0.09, dx, y + 0.56, 1.24, [0.98, 0.96, 0.9]);
    }
    box(g, engine, "balcony", w * 0.8, 0.09, 0.55, 0, y - 0.62, 1.45, [0.9, 0.88, 0.82]);
    // Chậu cây ban công
    if ((seed + f) % 2 === 0) ball(g, engine, "plant", 0.24, w * 0.3, y - 0.35, 1.45, [0.35, 0.75, 0.4], 0.8);
  }
  // Máy lạnh
  if (seed % 3 === 0) box(g, engine, "ac", 0.7, 0.5, 0.3, -w * 0.32, 2.95, 1.35, [0.92, 0.92, 0.9], 0.6);
}

function tree(parent: Entity, engine: Engine, x: number, z: number, s = 1): Entity {
  const g = parent.createChild("Tree");
  g.transform.setPosition(x, 0, z);
  cyl(g, engine, "trunk", 0.09 * s, 0.14 * s, 1.5 * s, 0, 0.75 * s, 0, [0.45, 0.32, 0.22], 8);
  const crown = g.createChild("Crown");
  crown.transform.setPosition(0, 1.5 * s, 0);
  ball(crown, engine, "leaf1", 0.85 * s, 0, 0.55 * s, 0, [0.32, 0.72, 0.38], 0.9);
  ball(crown, engine, "leaf2", 0.6 * s, 0.55 * s, 0.3 * s, 0.15, [0.4, 0.8, 0.42], 0.9);
  ball(crown, engine, "leaf3", 0.55 * s, -0.55 * s, 0.35 * s, -0.1, [0.28, 0.65, 0.35], 0.9);
  return crown;
}

function umbrella(parent: Entity, engine: Engine, x: number, z: number, color: [number, number, number]): void {
  const g = parent.createChild("Umbrella");
  g.transform.setPosition(x, 0, z);
  cyl(g, engine, "pole", 0.035, 0.035, 2.1, 0, 1.05, 0, [0.6, 0.6, 0.62], 8);
  const top = cone(g, engine, "canopy", 1.45, 0.5, 0, 2.25, 0, color, 12);
  top.transform.setRotation(0, 15, 0);
  cone(g, engine, "canopyWhite", 1.0, 0.38, 0, 2.32, 0, [0.99, 0.98, 0.95], 12);
}

function plasticChair(parent: Entity, engine: Engine, x: number, z: number, color: [number, number, number], rotY = 0): void {
  const g = parent.createChild("Chair");
  g.transform.setPosition(x, 0, z);
  g.transform.setRotation(0, rotY, 0);
  box(g, engine, "seat", 0.36, 0.05, 0.36, 0, 0.3, 0, color, 0.6);
  box(g, engine, "back", 0.36, 0.4, 0.05, 0, 0.52, -0.16, color, 0.6);
  for (const [dx, dz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]] as const) {
    box(g, engine, "leg", 0.05, 0.3, 0.05, dx, 0.15, dz, color, 0.6);
  }
}

function lantern(parent: Entity, engine: Engine, x: number, y: number, z: number, color: [number, number, number]): Entity {
  const g = parent.createChild("Lantern");
  g.transform.setPosition(x, y, z);
  const bulb = ball(g, engine, "bulb", 0.21, 0, 0, 0, color, 1.15);
  const r = bulb.getComponent(MeshRenderer)!;
  const m = mat(engine, color, 0.5, false); // emissive riêng, không dùng cache
  m.emissiveColor = new Color(color[0] * 0.55, color[1] * 0.4, color[2] * 0.25, 1);
  r.setMaterial(m);
  cyl(g, engine, "cap", 0.09, 0.09, 0.07, 0, 0.27, 0, [0.85, 0.65, 0.2], 10);
  box(g, engine, "tassel", 0.04, 0.22, 0.04, 0, -0.36, 0, [0.9, 0.3, 0.25]);
  return g;
}

/** Gian hàng: bàn/sạp + dù + kệ bày hàng + ghế nhựa. Trả entity kệ. */
export function buildStall(parent: Entity, engine: Engine, x: number, z: number,
  color: [number, number, number], tier: number): { root: Entity; shelf: Entity; sign: Entity } {
  const g = parent.createChild("Stall");
  g.transform.setPosition(x, 0, z);
  const w = 2.2 + tier * 0.5;
  // Bàn sạp
  box(g, engine, "counter", w, 0.75, 0.9, 0, 0.42, 0.25, [0.72, 0.52, 0.35]);
  box(g, engine, "counterTop", w + 0.15, 0.08, 1.05, 0, 0.84, 0.25, [0.9, 0.75, 0.55]);
  // Khăn trải bàn màu
  box(g, engine, "cloth", w + 0.16, 0.3, 0.06, 0, 0.66, 0.79, color, 0.7);
  // Kệ bày hàng (hàng hóa 3D gắn vào đây)
  const shelf = g.createChild("Shelf");
  shelf.transform.setPosition(0, 0.88, 0.25);
  // Dù / mái che theo bậc
  if (tier >= 2) {
    for (const dx of [-w / 2, w / 2]) cyl(g, engine, "post", 0.045, 0.045, 2.3, dx, 1.15, -0.2, [0.55, 0.45, 0.35], 8);
    const roof = box(g, engine, "roof", w + 0.9, 0.09, 2.0, 0, 2.38, 0.15, color, 0.7);
    roof.transform.setRotation(-7, 0, 0);
    box(g, engine, "roofStripe", w + 0.9, 0.1, 0.35, 0, 2.34, 1.0, [1, 1, 1], 0.7);
  } else {
    umbrella(g, engine, 0, -0.15, color);
  }
  if (tier >= 3) {
    box(g, engine, "kioskBack", w + 0.4, 2.2, 0.15, 0, 1.1, -0.75, [0.96, 0.9, 0.78]);
    box(g, engine, "kioskSideL", 0.12, 2.2, 1.6, -w / 2 - 0.15, 1.1, 0, [0.96, 0.9, 0.78]);
    box(g, engine, "kioskSideR", 0.12, 2.2, 1.6, w / 2 + 0.15, 1.1, 0, [0.96, 0.9, 0.78]);
  }
  // Biển hiệu gian (đổi màu khi là gian của người chơi)
  const sign = box(g, engine, "stallSign", w * 0.9, 0.42, 0.08, 0, 1.95, 0.72, color, 0.6);
  box(g, engine, "signStripe", w * 0.9, 0.1, 0.09, 0, 1.78, 0.72, [1, 1, 1], 0.6);
  // Ghế nhựa + thùng hàng
  plasticChair(g, engine, -w / 2 + 0.3, 1.25, [0.2, 0.55, 0.95], 20);
  plasticChair(g, engine, w / 2 - 0.3, 1.3, [0.92, 0.3, 0.28], -15);
  box(g, engine, "crate", 0.55, 0.4, 0.55, -w / 2 - 0.45, 0.2, 0.5, [0.85, 0.65, 0.4]);
  ball(g, engine, "crateGoods", 0.24, -w / 2 - 0.45, 0.48, 0.5, [0.98, 0.7, 0.25], 0.7);
  return { root: g, shelf, sign };
}

function motorbike(parent: Entity, engine: Engine, color: [number, number, number]): Entity {
  const g = parent.createChild("Motorbike");
  box(g, engine, "body", 1.25, 0.32, 0.3, 0, 0.52, 0, color, 0.45);
  box(g, engine, "seat", 0.7, 0.12, 0.32, -0.15, 0.74, 0, [0.18, 0.16, 0.18], 0.7);
  cyl(g, engine, "wheelF", 0.27, 0.27, 0.09, 0.55, 0.27, 0, [0.15, 0.15, 0.17], 14).transform.setRotation(90, 0, 0);
  cyl(g, engine, "wheelB", 0.27, 0.27, 0.09, -0.55, 0.27, 0, [0.15, 0.15, 0.17], 14).transform.setRotation(90, 0, 0);
  const bar = box(g, engine, "handle", 0.08, 0.5, 0.08, 0.5, 0.85, 0, [0.4, 0.4, 0.42], 0.4);
  bar.transform.setRotation(0, 0, -18);
  // Người lái chibi đơn giản + mũ bảo hiểm
  ball(g, engine, "riderHead", 0.19, -0.05, 1.28, 0, [0.97, 0.79, 0.63]);
  ball(g, engine, "helmet", 0.21, -0.05, 1.36, 0, [0.95, 0.8, 0.2], 0.75);
  box(g, engine, "riderBody", 0.36, 0.48, 0.28, -0.08, 0.92, 0, [0.35, 0.6, 0.9]);
  return g;
}

/** Dựng toàn bộ khu vực. slotXs: vị trí x của 6 gian (khu phố) để gắn kệ. */
export function buildArea(engine: Engine, scene: Scene, area: AreaId, district: District,
  slotXs: number[], playerTier: number, playerSlot = -1,
  opts?: { streetMap?: Entity | null }): WorldRefs {
  // Map GLB khu phố (theo ảnh phố): thay nền nhà/vỉa hè/đường procedural,
  // giữ gian hàng, xe máy, chim, mưa. Khu khác giữ nguyên procedural.
  const useMap = area === "street" && !!opts?.streetMap;
  const root = scene.createRootEntity(`Area-${area}`);
  const refs: WorldRefs = {
    root, sun: null as unknown as DirectLight, sunEntity: null as unknown as Entity,
    skyMat: null as unknown as SkyProceduralMaterial,
    trees: [], lanterns: [], motorbikes: [], birds: [], smoke: [], rain: null,
    stallShelf: new Map(), stallSigns: new Map(),
  };
  const palette = district.buildingPalette;
  const signColors: Array<[number, number, number]> = [
    [0.92, 0.32, 0.28], [0.2, 0.55, 0.9], [0.98, 0.75, 0.2], [0.35, 0.8, 0.45], [0.9, 0.45, 0.7], [0.55, 0.4, 0.9],
  ];

  if (useMap && opts?.streetMap) root.addChild(opts.streetMap);
  if (!useMap) {
  // --- Mặt đất: vỉa hè + lòng đường ---
  plane(root, engine, "Sidewalk", 76, 8.5, 0, 0, -0.6, [0.88, 0.82, 0.72]);
  // Gạch vỉa hè: vạch kẻ mờ
  for (let x = -36; x <= 36; x += 4) box(root, engine, "tileLine", 0.06, 0.012, 8.5, x, 0.006, -0.6, [0.78, 0.72, 0.62], 0.85, false);
  plane(root, engine, "Road", 76, 7, 0, -0.02, 7.2, [0.32, 0.33, 0.38]);
  for (let x = -36; x <= 36; x += 4) box(root, engine, "laneMark", 1.8, 0.015, 0.16, x, 0.0, 7.2, [0.98, 0.9, 0.55], 0.85, false);
  box(root, engine, "Curb", 76, 0.14, 0.35, 0, 0.05, 3.75, [0.75, 0.72, 0.68]);
  plane(root, engine, "FarSide", 76, 6, 0, -0.01, 13.5, [0.8, 0.78, 0.7]);

  // --- Nhà phố nền ---
  let bx = -34;
  let seed = 0;
  while (bx < 34) {
    const w = 5 + ((seed * 37) % 3);
    const h = 5.2 + ((seed * 53) % 4) * 0.9;
    shophouse(root, engine, bx + w / 2, w - 0.25, h, palette[seed % palette.length], signColors[seed % signColors.length], seed);
    bx += w;
    seed++;
  }
  // Nhà xa phía bên kia đường (foreground thấp, không che phố)
  for (let i = 0; i < 7; i++) {
    const x = -30 + i * 10;
    box(root, engine, "farHouse", 7, 3.2, 2, x, 1.6, 16.5, palette[(i + 2) % palette.length]);
    box(root, engine, "farRoof", 7.5, 0.25, 2.6, x, 3.35, 16.5, [0.72, 0.36, 0.28]);
  }

  // --- Cây + đèn lồng + cột đèn ---
  for (let x = -27; x <= 27; x += 9) {
    refs.trees.push(tree(root, engine, x + 2, -3.4, 1 + ((x + 27) % 3) * 0.12));
    cyl(root, engine, "lampPost", 0.05, 0.07, 3.4, x - 2, 1.7, 3.2, [0.35, 0.4, 0.45], 8);
    refs.lanterns.push(lantern(root, engine, x - 2, 3.35, 3.2, [0.98, 0.55, 0.3]));
  }
  // Dây đèn lồng ngang phố
  for (let x = -24; x <= 24; x += 6) {
    refs.lanterns.push(lantern(root, engine, x, 4.3 - Math.abs(x % 12) * 0.03, -1.5, UMBRELLA_COLORS[Math.abs(x) % UMBRELLA_COLORS.length]));
  }

  } // hết nền procedural (map GLB thay thế ở khu phố)

  // --- Chim + khói bếp ---
  for (let i = 0; i < 5; i++) {
    const b = root.createChild("Bird");
    ball(b, engine, "birdBody", 0.11, 0, 0, 0, [0.35, 0.4, 0.55], 0.8);
    const w1 = box(b, engine, "wingL", 0.34, 0.03, 0.14, -0.2, 0.05, 0, [0.45, 0.5, 0.65]);
    const w2 = box(b, engine, "wingR", 0.34, 0.03, 0.14, 0.2, 0.05, 0, [0.45, 0.5, 0.65]);
    w1.transform.setRotation(0, 0, 25); w2.transform.setRotation(0, 0, -25);
    b.transform.setPosition(-20 + i * 9, 7.5 + (i % 3), -4);
    refs.birds.push(b);
  }
  for (let i = 0; i < (useMap ? 0 : 4); i++) {
    const s = ball(root, engine, "smoke", 0.22, -18 + i * 12, 3.1, -4.6, [0.92, 0.93, 0.95], 0.8);
    refs.smoke.push(s);
  }

  // --- Xe máy ngoài đường ---
  const bikeColors: Array<[number, number, number]> = [[0.9, 0.3, 0.28], [0.25, 0.55, 0.92], [0.98, 0.8, 0.25], [0.4, 0.85, 0.5], [0.9, 0.55, 0.8]];
  for (let i = 0; i < 5; i++) {
    const lane = i % 2 === 0 ? 5.6 : 8.8;
    const bike = motorbike(root, engine, bikeColors[i]);
    bike.transform.setPosition(-30 + i * 13, 0, lane);
    if (lane > 7) bike.transform.setRotation(0, 180, 0);
    refs.motorbikes.push({ e: bike, speed: (lane > 7 ? -1 : 1) * (5.5 + i * 0.9), lane, x: -30 + i * 13 });
  }

  // --- Nội dung riêng từng khu ---
  if (area === "street") {
    slotXs.forEach((x, i) => {
      const stall = buildStall(root, engine, x, -1.9, UMBRELLA_COLORS[i % UMBRELLA_COLORS.length], i === playerSlot ? playerTier : 1);
      refs.stallShelf.set(i, stall.shelf);
      refs.stallSigns.set(i, stall.sign);
    });
    // Xe đẩy/gánh của người chơi khi chưa mua gian: vẽ ở main (theo nhân vật)
  } else if (area === "market") {
    // Chợ đầu mối: dãy sạp lớn, thùng hàng, cân, xe ba gác
    for (let i = 0; i < 6; i++) {
      const x = -22.5 + i * 9;
      const stall = buildStall(root, engine, x, -2.0, UMBRELLA_COLORS[(i + 2) % UMBRELLA_COLORS.length], 2);
      refs.stallShelf.set(i, stall.shelf);
      for (let c = 0; c < 3; c++) {
        box(root, engine, "crate", 0.7, 0.45, 0.7, x - 1.8 + c * 0.15, 0.23 + c * 0.46, 0.6, [0.82, 0.62, 0.38]);
        ball(root, engine, "produce", 0.3, x + 1.8, 0.35, 0.7, UMBRELLA_COLORS[(i + c) % UMBRELLA_COLORS.length], 0.75);
      }
    }
    box(root, engine, "marketGate", 10, 0.8, 0.3, 0, 4.6, -4.4, [0.92, 0.32, 0.28], 0.6);
    for (const dx of [-4.8, 4.8]) cyl(root, engine, "gatePost", 0.14, 0.14, 4.6, dx, 2.3, -4.4, [0.75, 0.3, 0.25], 10);
  } else if (area === "fashion") {
    // Khu thời trang: sào quần áo, ma-nơ-canh, gương
    for (let i = 0; i < 6; i++) {
      const x = -22.5 + i * 9;
      const stall = buildStall(root, engine, x, -2.0, UMBRELLA_COLORS[(i + 4) % UMBRELLA_COLORS.length], 2);
      refs.stallShelf.set(i, stall.shelf);
      // Sào treo áo
      cyl(root, engine, "rackPoleL", 0.04, 0.04, 1.7, x - 1.6, 0.85, 0.9, [0.6, 0.6, 0.62], 8);
      cyl(root, engine, "rackPoleR", 0.04, 0.04, 1.7, x + 1.6, 0.85, 0.9, [0.6, 0.6, 0.62], 8);
      const bar = cyl(root, engine, "rackBar", 0.035, 0.035, 3.2, x, 1.68, 0.9, [0.6, 0.6, 0.62], 8);
      bar.transform.setRotation(0, 0, 90);
      for (let c = 0; c < 5; c++) {
        box(root, engine, "clothes", 0.42, 0.72, 0.07, x - 1.25 + c * 0.62, 1.28, 0.9, UMBRELLA_COLORS[(i + c) % UMBRELLA_COLORS.length], 0.75);
      }
      // Ma-nơ-canh
      cyl(root, engine, "mannequinStand", 0.05, 0.16, 0.9, x + 2.1, 0.45, 0.2, [0.5, 0.5, 0.52], 10);
      ball(root, engine, "mannequinHead", 0.2, x + 2.1, 1.62, 0.2, [0.95, 0.88, 0.8]);
      box(root, engine, "mannequinBody", 0.42, 0.62, 0.26, x + 2.1, 1.18, 0.2, UMBRELLA_COLORS[(i + 1) % UMBRELLA_COLORS.length]);
    }
  } else if (area === "cafe") {
    // Quán cà phê: bàn tròn, ghế, dù lớn, quầy pha chế
    for (let i = 0; i < 5; i++) {
      const x = -18 + i * 9;
      umbrella(root, engine, x, -0.6, UMBRELLA_COLORS[i % UMBRELLA_COLORS.length]);
      cyl(root, engine, "tableTop", 0.55, 0.55, 0.06, x, 0.68, 0.7, [0.95, 0.92, 0.85], 16);
      cyl(root, engine, "tableLeg", 0.05, 0.08, 0.68, x, 0.34, 0.7, [0.5, 0.45, 0.4], 10);
      cyl(root, engine, "cup", 0.07, 0.055, 0.12, x + 0.2, 0.77, 0.65, [0.45, 0.3, 0.2], 10);
      plasticChair(root, engine, x - 0.85, 0.75, [0.2, 0.55, 0.95], 90);
      plasticChair(root, engine, x + 0.85, 0.75, [0.92, 0.3, 0.28], -90);
      plasticChair(root, engine, x, 1.55, [0.4, 0.85, 0.45], 180);
    }
    const counter = buildStall(root, engine, 24, -2.0, [0.55, 0.38, 0.25], 2);
    refs.stallShelf.set(0, counter.shelf);
  } else if (area === "buidoi") {
    // Bụi Đời Chợ Cá: sạp cá, thùng đá, võ đài vòng tròn, cờ
    for (let i = 0; i < 6; i++) {
      const x = -22.5 + i * 9;
      if (Math.abs(x) < 6) continue;
      const stall = buildStall(root, engine, x, -2.0, [0.3, 0.65, 0.8], 1);
      refs.stallShelf.set(i, stall.shelf);
      box(root, engine, "iceBox", 0.9, 0.5, 0.7, x + 1.7, 0.25, 0.6, [0.85, 0.92, 0.98], 0.4);
      ball(root, engine, "fish", 0.22, x + 1.7, 0.58, 0.6, [0.65, 0.78, 0.9], 0.55);
    }
    // Vòng đấu
    const ring = cyl(root, engine, "ring", 3.4, 3.4, 0.18, 0, 0.09, 0.4, [0.85, 0.72, 0.5], 28);
    ring.transform.setScale(1, 1, 0.72);
    const ringInner = cyl(root, engine, "ringInner", 2.9, 2.9, 0.2, 0, 0.1, 0.4, [0.92, 0.82, 0.62], 28);
    ringInner.transform.setScale(1, 1, 0.72);
    for (const [dx, dz] of [[-3.2, -1.6], [3.2, -1.6], [-3.2, 2.4], [3.2, 2.4]] as const) {
      cyl(root, engine, "ringPost", 0.07, 0.07, 1.5, dx, 0.75, dz, [0.85, 0.3, 0.28], 10);
      ball(root, engine, "ringBall", 0.12, dx, 1.55, dz, [0.98, 0.8, 0.25]);
    }
    for (let i = 0; i < 8; i++) {
      const x = -21 + i * 6;
      refs.lanterns.push(lantern(root, engine, x, 3.6, -3.2, i % 2 ? [0.92, 0.32, 0.28] : [0.98, 0.8, 0.25]));
    }
  }

  // Mưa (ẩn mặc định, bật theo thời tiết)
  const rain = root.createChild("Rain");
  rain.isActive = false;
  for (let i = 0; i < 90; i++) {
    const drop = box(rain, engine, "drop", 0.02, 0.42, 0.02,
      -32 + Math.random() * 64, Math.random() * 9, -4 + Math.random() * 10, [0.65, 0.8, 0.98], 0.3, false);
    drop.transform.setRotation(0, 0, 12);
  }
  refs.rain = rain;
  return refs;
}

/** Cập nhật môi trường: cây lay, đèn nhấp nháy, xe máy, chim, khói, mưa rơi.
 *  Tối ưu lag: trang trí chạy 1/3 frame, chim/khói/mưa 1/2 frame (vị trí tính
 *  từ thời gian tuyệt đối hoặc dt đã nhân bù nên không giật/chậm), xe ngoài
 *  khung hình chỉ cộng tọa độ, không chạm transform. */
export function updateEnvironment(refs: WorldRefs, dt: number, time: number, raining: boolean,
  frame = 0, camX = 0, halfW = 999): void {
  if (frame % 3 === 0) {
    refs.trees.forEach((crown, i) => {
      crown.transform.setRotation(Math.sin(time * 1.3 + i * 1.7) * 2.2, 0, Math.cos(time * 1.1 + i) * 2.6);
    });
    refs.lanterns.forEach((l, i) => {
      const sc = 1 + Math.sin(time * 3 + i * 2.3) * 0.05;
      l.transform.setScale(sc, sc, sc);
      l.transform.setRotation(0, 0, Math.sin(time * 1.6 + i) * 4);
    });
  }
  for (const bike of refs.motorbikes) {
    bike.x += bike.speed * dt;
    if (bike.x > 38) bike.x = -38;
    if (bike.x < -38) bike.x = 38;
    if (Math.abs(bike.x - camX) < halfW + 7) {
      bike.e.transform.setPosition(bike.x, Math.abs(Math.sin(time * 14 + bike.x)) * 0.02, bike.lane);
    }
  }
  if (frame % 2 === 0) {
    const dt2 = dt * 2;
    refs.birds.forEach((b, i) => {
      const p = b.transform.position;
      let x = p.x + dt2 * (1.6 + i * 0.3);
      if (x > 36) x = -36;
      b.transform.setPosition(x, 7.5 + (i % 3) + Math.sin(time * 2 + i * 2) * 0.35, -4 - i * 0.5);
    });
    refs.smoke.forEach((sm, i) => {
      const cycle = (time * 0.35 + i * 0.27) % 1;
      sm.transform.setPosition(-18 + i * 12 + cycle * 0.8, 3.1 + cycle * 2.2, -4.6);
      const sc = 0.7 + cycle * 1.3;
      sm.transform.setScale(sc, sc * 0.8, sc);
    });
    if (refs.rain) {
      refs.rain.isActive = raining;
      if (raining) {
        for (const drop of refs.rain.children) {
          const p = drop.transform.position;
          let y = p.y - dt2 * 11;
          if (y < 0) y = 9;
          drop.transform.setPosition(p.x - dt2 * 2.2, y, p.z);
        }
      }
    }
  } else if (refs.rain && refs.rain.isActive !== raining) {
    refs.rain.isActive = raining;
  }
}

/** Bày hàng hóa 3D lên kệ gian của người chơi theo danh sách món. */
export function renderShelf(engine: Engine, shelf: Entity, itemColors: Array<[number, number, number]>, spread: boolean): void {
  [...shelf.children].forEach((c) => c.destroy());
  itemColors.slice(0, 12).forEach((color, i) => {
    const cols = 6;
    const x = -1.05 + (i % cols) * 0.42;
    const y = 0.14 + Math.floor(i / cols) * 0.34;
    const g = shelf.createChild("Goods");
    g.transform.setPosition(x * (spread ? 1.25 : 1), y, (i % 2) * 0.18 - 0.05);
    if (i % 3 === 0) ball(g, engine, "item", 0.15, 0, 0, 0, color, 0.9, false, 10);
    else if (i % 3 === 1) box(g, engine, "item", 0.26, 0.26, 0.26, 0, 0, 0, color, 0.85, false);
    else cyl(g, engine, "item", 0.11, 0.13, 0.3, 0, 0, 0, color, 10, false);
  });
  if (spread) {
    // Bày rộng lấn vỉa hè: thêm thùng hàng phía trước sạp
    for (let i = 0; i < 3; i++) {
      box(shelf, engine, "spreadCrate", 0.55, 0.38, 0.55, -0.9 + i * 0.9, -0.62, 1.55, [0.85, 0.65, 0.4]);
      ball(shelf, engine, "spreadGoods", 0.24, -0.9 + i * 0.9, -0.36, 1.55, itemColors[i % Math.max(1, itemColors.length)] ?? [0.95, 0.6, 0.3], 0.7);
    }
  }
}

// ---------------- Map GLB khu phố (Ông Chủ Chợ Lớn) ----------------
export const STREET_MAP_URL = "assets/models/ong-chu-cho-lon-map.glb";
interface GltfResourceLike { instantiateSceneRoot: () => Entity }
let streetMapResource: GltfResourceLike | null = null;

/**
 * Nạp map GLB bằng Galacean GLTF loader vendored (@galacean/engine-loader).
 * Fetch có tiến trình thật (%) + hủy qua AbortSignal, rồi đưa blob cho
 * resourceManager parse. Lỗi/timeout/hủy -> throw để main fallback
 * map procedural cũ + toast.
 */
export async function loadStreetMapModel(engine: Engine,
  onProgress: (pct: number, step: string) => void,
  signal?: AbortSignal): Promise<void> {
  if (streetMapResource) { onProgress(100, "Map phố đã sẵn sàng"); return; }
  onProgress(0, "Tải map phố 3D…");
  const res = await fetch(STREET_MAP_URL, { signal });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} khi tải map GLB`);
  const total = Number(res.headers.get("content-length") ?? 0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) { chunks.push(value); received += value.length; }
    if (total > 0) {
      onProgress(Math.min(85, Math.round((received / total) * 85)),
        `Tải map phố 3D… ${Math.round(received / 1024)}/${Math.round(total / 1024)} KB`);
    }
  }
  onProgress(90, "Dựng map phố 3D…");
  const blob = new Blob(chunks as BlobPart[], { type: "model/gltf-binary" });
  const url = URL.createObjectURL(blob);
  try {
    streetMapResource = await engine.resourceManager.load<GltfResourceLike>(
      { url, type: "GLTF", timeout: 20000 });
  } finally {
    URL.revokeObjectURL(url);
  }
  onProgress(100, "Map phố 3D xong!");
}

export function streetMapReady(): boolean { return !!streetMapResource; }

/** Tạo instance map mới mỗi lần dựng khu phố (resource được cache). */
export function instantiateStreetMap(): Entity | null {
  if (!streetMapResource) return null;
  const root = streetMapResource.instantiateSceneRoot();
  root.name = "StreetMapGLB";
  const walk = (e: Entity): void => {
    const r = e.getComponent(MeshRenderer);
    if (r) { r.castShadows = true; r.receiveShadows = true; }
    for (const c of e.children) walk(c);
  };
  walk(root);
  return root;
}
