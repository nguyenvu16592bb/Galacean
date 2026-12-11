/**
 * Materials.ts — Vật liệu PBR + helper gắn mesh vào entity.
 */
import { Color, Engine, Entity, MeshRenderer, PBRMaterial, PrimitiveMesh, Texture2D, Vector4 } from "@galacean/engine";

/** Vật liệu PBR: màu nền + roughness/metallic + texture (tile) tùy chọn. */
export function pbrMat(
  engine: Engine,
  r: number,
  g: number,
  b: number,
  roughness: number,
  metallic = 0,
  tex?: Texture2D,
  tileX = 1,
  tileY = 1,
): PBRMaterial {
  const mat = new PBRMaterial(engine);
  mat.baseColor = new Color(r, g, b, 1);
  mat.roughness = roughness;
  mat.metallic = metallic;
  if (tex) {
    mat.baseTexture = tex;
    mat.tilingOffset = new Vector4(tileX, tileY, 0, 0);
  }
  return mat;
}

/** Vật liệu phát sáng (dùng cho vòng chém). */
export function glowMat(engine: Engine, r: number, g: number, b: number): PBRMaterial {
  const mat = new PBRMaterial(engine);
  mat.baseColor = new Color(r * 0.25, g * 0.25, b * 0.25, 1);
  mat.emissiveColor = new Color(r, g, b, 1);
  mat.roughness = 0.4;
  mat.metallic = 0;
  return mat;
}

/** Tạo entity con có MeshRenderer với mesh + material cho sẵn. */
export function addMesh(
  parent: Entity,
  name: string,
  mesh: ReturnType<typeof PrimitiveMesh.createSphere>,
  mat: PBRMaterial,
  castShadow = true,
  receiveShadow = true,
): MeshRenderer {
  const e = parent.createChild(name);
  const r = e.addComponent(MeshRenderer);
  r.mesh = mesh;
  r.setMaterial(mat);
  r.castShadows = castShadow;
  r.receiveShadows = receiveShadow;
  return r;
}
