import { Vector3 } from "@galacean/engine";
import { CONFIG } from "../config.js";
/** Vị trí ngẫu nhiên trong sân, cách tâm ít nhất minR (tránh spawn chồng lên player). */
export function randomArenaPos(radius = CONFIG.ENEMY_SPAWN_RADIUS, minR = CONFIG.ENEMY_SPAWN_MIN_R) {
    const a = Math.random() * Math.PI * 2;
    const r = minR + Math.random() * (radius - minR);
    return new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
}
/** Nội suy góc (xoay theo đường ngắn nhất, không quay vòng 360°). */
export function lerpAngle(a, b, t) {
    let d = b - a;
    while (d > Math.PI)
        d -= Math.PI * 2;
    while (d < -Math.PI)
        d += Math.PI * 2;
    return a + d * t;
}
/** Duyệt entity và toàn bộ con cháu. */
export function walkEntities(entity, fn) {
    fn(entity);
    for (const child of entity.children)
        walkEntities(child, fn);
}
