/**
 * utils.ts — Hàm phụ trợ nhỏ dùng chung (không chứa trạng thái game).
 */
import type { Entity } from "@galacean/engine";
import { Vector3 } from "@galacean/engine";
import { CONFIG } from "../config.js";

/** Vị trí ngẫu nhiên trong sân, cách tâm ít nhất minR (tránh spawn chồng lên player). */
export function randomArenaPos(radius: number = CONFIG.ENEMY_SPAWN_RADIUS, minR: number = CONFIG.ENEMY_SPAWN_MIN_R): Vector3 {
  const a = Math.random() * Math.PI * 2;
  const r = minR + Math.random() * (radius - minR);
  return new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
}

/** Nội suy góc (xoay theo đường ngắn nhất, không quay vòng 360°). */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** Duyệt entity và toàn bộ con cháu. */
export function walkEntities(entity: Entity, fn: (e: Entity) => void): void {
  fn(entity);
  for (const child of entity.children) walkEntities(child, fn);
}
