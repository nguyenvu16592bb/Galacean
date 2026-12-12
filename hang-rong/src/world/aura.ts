/**
 * world/aura.ts — Hào quang + vòng pháp trận dưới chân theo bậc danh hiệu.
 * Procedural Galacean: đĩa sáng trong suốt, vòng torus, hoa văn khối nhỏ xoay
 * ngược chiều nhau, hạt sáng bay quanh người, cột sáng nhẹ ở bậc cao.
 * Gắn vào root nhân vật nên bám theo khi di chuyển/chạy/đánh, nằm sát mặt đất.
 */
import { Color, Engine, Entity, MeshRenderer, PBRMaterial, PrimitiveMesh } from "@galacean/engine";
import type { TitleTier } from "../data/titles.js";

export interface Aura {
  root: Entity;
  tierName: string;
  update: (t: number) => void;
  setVisible: (v: boolean) => void;
  destroy: () => void;
}

function auraMat(engine: Engine, rgb: [number, number, number], alpha: number): PBRMaterial {
  const m = new PBRMaterial(engine);
  m.baseColor = new Color(rgb[0], rgb[1], rgb[2], alpha);
  const anyM = m as unknown as { isTransparent: boolean; emissiveColor: Color };
  anyM.isTransparent = true;
  anyM.emissiveColor = new Color(rgb[0] * 0.9, rgb[1] * 0.9, rgb[2] * 0.9, 1);
  m.roughness = 1;
  m.metallic = 0;
  return m;
}

function mesh(parent: Entity, _engine: Engine, name: string,
  geo: ReturnType<typeof PrimitiveMesh.createSphere>, material: PBRMaterial,
  x: number, y: number, z: number): Entity {
  const e = parent.createChild(name);
  const r = e.addComponent(MeshRenderer);
  r.mesh = geo;
  r.setMaterial(material);
  r.castShadows = false;
  r.receiveShadows = false;
  e.transform.setPosition(x, y, z);
  return e;
}

/**
 * Dựng hào quang cho 1 nhân vật. quality: 2 đầy đủ, 1 giảm hạt, 0 tối giản
 * (quality scaler khi FPS thấp / giảm hiệu ứng người khác).
 */
export function buildAura(engine: Engine, parent: Entity, tier: TitleTier, quality = 2): Aura {
  const root = parent.createChild("Aura");
  const rgb = tier.rgb;
  const R = tier.radius;
  const spinners: Array<{ e: Entity; speed: number }> = [];
  const particles: Array<{ e: Entity; ang: number; rad: number; h: number; speed: number }> = [];

  // Đĩa sáng mờ sát đất
  mesh(root, engine, "AuraDisc", PrimitiveMesh.createCylinder(engine, R, R, 0.015, 36),
    auraMat(engine, rgb, 0.16), 0, 0.012, 0);

  // Vòng chính + hoa văn xoay
  const ringGroup = root.createChild("AuraRing1");
  const torus = mesh(ringGroup, engine, "RingMain",
    PrimitiveMesh.createTorus(engine, R * 0.92, 0.022, 8, 48), auraMat(engine, rgb, 0.85), 0, 0.03, 0);
  torus.transform.setRotation(90, 0, 0);
  const glyphMat = auraMat(engine, rgb, 0.9);
  const glyphs = tier.rings >= 2 ? 12 : 8;
  for (let i = 0; i < glyphs; i++) {
    const a = (i / glyphs) * Math.PI * 2;
    const g = mesh(ringGroup, engine, "Glyph",
      PrimitiveMesh.createCuboid(engine, 0.09, 0.02, 0.045), glyphMat,
      Math.cos(a) * R * 0.78, 0.03, Math.sin(a) * R * 0.78);
    g.transform.setRotation(0, (-a * 180) / Math.PI, 0);
  }
  spinners.push({ e: ringGroup, speed: 55 });

  // Vòng thứ hai xoay ngược chiều (bậc giữa trở lên)
  if (tier.rings >= 2) {
    const g2 = root.createChild("AuraRing2");
    const t2 = mesh(g2, engine, "RingInner",
      PrimitiveMesh.createTorus(engine, R * 0.58, 0.016, 8, 40), auraMat(engine, rgb, 0.7), 0, 0.045, 0);
    t2.transform.setRotation(90, 0, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      mesh(g2, engine, "Glyph2", PrimitiveMesh.createSphere(engine, 0.032, 10), glyphMat,
        Math.cos(a) * R * 0.58, 0.06, Math.sin(a) * R * 0.58);
    }
    spinners.push({ e: g2, speed: -80 });
  }

  // Vòng thứ ba + cột sáng (bậc cao/huyền thoại)
  let column: Entity | null = null;
  if (tier.rings >= 3) {
    const g3 = root.createChild("AuraRing3");
    const t3 = mesh(g3, engine, "RingOuter",
      PrimitiveMesh.createTorus(engine, R * 1.08, 0.014, 8, 56), auraMat(engine, rgb, 0.55), 0, 0.02, 0);
    t3.transform.setRotation(90, 0, 0);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const g = mesh(g3, engine, "Glyph3",
        PrimitiveMesh.createCuboid(engine, 0.05, 0.018, 0.11), glyphMat,
        Math.cos(a) * R * 1.08, 0.025, Math.sin(a) * R * 1.08);
      g.transform.setRotation(0, (-a * 180) / Math.PI + 90, 0);
    }
    spinners.push({ e: g3, speed: 35 });
  }
  if (tier.column && quality >= 1) {
    column = mesh(root, engine, "AuraColumn",
      PrimitiveMesh.createCylinder(engine, R * 0.72, R * 0.9, 2.3, 28),
      auraMat(engine, rgb, 0.07), 0, 1.15, 0);
  }

  // Hạt sáng bay quanh người
  const pCount = quality === 0 ? Math.ceil(tier.particles / 4)
    : quality === 1 ? Math.ceil(tier.particles / 2) : tier.particles;
  const pMat = auraMat(engine, rgb, 0.95);
  for (let i = 0; i < pCount; i++) {
    const e = mesh(root, engine, "AuraParticle",
      PrimitiveMesh.createSphere(engine, 0.028 + (i % 3) * 0.008, 8), pMat, 0, 0.4, 0);
    particles.push({
      e, ang: (i / Math.max(1, pCount)) * Math.PI * 2,
      rad: R * (0.55 + (i % 4) * 0.14), h: 0.25 + (i % 5) * 0.28,
      speed: 0.7 + (i % 3) * 0.35,
    });
  }

  let visible = true;
  return {
    root,
    tierName: tier.name,
    update(t: number): void {
      if (!visible) return;
      for (const s of spinners) s.e.transform.setRotation(0, (t * s.speed) % 360, 0);
      const pulse = 1 + Math.sin(t * 2.6) * 0.035;
      root.transform.setScale(pulse, 1, pulse);
      for (const p of particles) {
        const a = p.ang + t * p.speed;
        const y = 0.15 + ((p.h + t * 0.22) % 1.5);
        p.e.transform.setPosition(Math.cos(a) * p.rad, y, Math.sin(a) * p.rad);
      }
      if (column) column.transform.setRotation(0, (t * 24) % 360, 0);
    },
    setVisible(v: boolean): void {
      visible = v;
      root.isActive = v;
    },
    destroy(): void { root.destroy(); },
  };
}
