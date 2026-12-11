/**
 * EnemyFactory.ts — Tạo địch dummy / boss dummy + logic chung lang thang/hồi sinh.
 * ---------------------------------------------------------------------------
 * updateEnemyState() là logic duy nhất của địch (lang thang, hồi sinh, hết
 * nhấp trắng) — EnemyController và FoxBossController cùng gọi nó, không copy
 * code 2 nơi. Việc tạo EnemyState thì do script gọi (xem EnemyController),
 * factory chỉ dựng mesh + gắn script.
 */
import { Color, Engine, Entity, PBRMaterial, PrimitiveMesh, Scene, Vector3 } from "@galacean/engine";
import { CONFIG } from "../config.js";
import type { EnemyState } from "../types.js";
import { ctx } from "./GameContext.js";
import { addMesh, pbrMat } from "./Materials.js";
import { hud } from "../ui/Hud.js";
import { randomArenaPos } from "./utils.js";
import EnemyController from "../scripts/EnemyController.js";

/** Logic địch mỗi frame: hồi sinh sau 3s, lang thang chậm, hết nhấp trắng. */
export function updateEnemyState(e: EnemyState, dt: number, speed: number, wanderRadius: number = CONFIG.ENEMY_SPAWN_RADIUS): void {
  if (!e.alive) {
    if (ctx.time >= e.respawnAt) {
      const p = randomArenaPos(wanderRadius, CONFIG.ENEMY_SPAWN_MIN_R);
      e.entity.transform.setPosition(p.x, 0, p.z);
      e.hp = e.maxHp;
      e.alive = true;
      e.entity.isActive = true;
      if (e.mat && e.baseColor) e.mat.baseColor = e.baseColor;
    }
    return;
  }
  if (e.mat && e.baseColor && ctx.time > e.flashUntil && e.flashUntil > 0) {
    e.mat.baseColor = e.baseColor;
    e.flashUntil = -1;
  }
  const ep = e.entity.transform.position;
  const dx = e.target.x - ep.x;
  const dz = e.target.z - ep.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.5 || ctx.time > e.retargetAt) {
    e.target = randomArenaPos(wanderRadius, CONFIG.ENEMY_SPAWN_MIN_R);
    e.retargetAt = ctx.time + 4;
  } else {
    ep.x += (dx / d) * speed * dt;
    ep.z += (dz / d) * speed * dt;
    e.entity.transform.position = ep;
    if (e.isFox) e.entity.transform.setRotation(0, (Math.atan2(dx, dz) * 180) / Math.PI, 0);
  }
}

/** Tạo EnemyState + thanh HP cho 1 entity địch (gọi 1 lần khi địch được tạo). */
export function createEnemyState(
  entity: Entity,
  mat: PBRMaterial | null,
  baseColor: Color | null,
  maxHp: number,
  opts: { isFox: boolean; bossBar?: boolean; respawnDelay?: number },
): EnemyState {
  const { bar, fill } = hud.makeEnemyBar(opts.bossBar ?? opts.isFox);
  const state: EnemyState = {
    entity,
    mat,
    baseColor,
    hp: maxHp,
    maxHp,
    alive: true,
    respawnAt: 0,
    respawnDelay: opts.respawnDelay ?? CONFIG.ENEMY_RESPAWN_DELAY,
    target: randomArenaPos(CONFIG.ENEMY_SPAWN_RADIUS, CONFIG.ENEMY_SPAWN_MIN_R),
    retargetAt: 4,
    flashUntil: -1,
    isFox: opts.isFox,
    barEl: bar,
    barFillEl: fill,
  };
  ctx.enemies.push(state);
  return state;
}

/** Tạo 1 con địch dummy đỏ (2 HP). Con đầu tiên đứng ngay trước mặt player. */
export function spawnEnemy(engine: Engine, scene: Scene, index: number): Entity {
  const entity = scene.createRootEntity(`Enemy${index}`);
  const mat = pbrMat(engine, 0.85, 0.2, 0.2, 0.6);
  const body = addMesh(entity, "Body", PrimitiveMesh.createSphere(engine, 0.6, 16), mat);
  body.entity.transform.setPosition(0, 0.6, 0);
  const head = addMesh(entity, "Head", PrimitiveMesh.createCuboid(engine, 0.5, 0.4, 0.5), pbrMat(engine, 0.4, 0.05, 0.05, 0.7));
  head.entity.transform.setPosition(0, 1.35, 0);
  // Con đầu tiên đứng ngay trước mặt player để người chơi thấy mục tiêu ngay.
  const pos = index === 0 ? new Vector3(2, 0, 5) : randomArenaPos(CONFIG.ENEMY_SPAWN_RADIUS, CONFIG.ENEMY_SPAWN_MIN_R);
  entity.transform.setPosition(pos.x, 0, pos.z);
  const ctrl = entity.addComponent(EnemyController);
  ctrl.maxHp = CONFIG.ENEMY_HP;
  ctrl.speed = CONFIG.ENEMY_SPEED;
  ctrl.wanderRadius = CONFIG.ENEMY_SPAWN_RADIUS;
  ctrl.respawnDelay = CONFIG.ENEMY_RESPAWN_DELAY;
  ctrl.isBoss = false;
  // Tạo state ngay (đồng bộ, trước frame đầu) rồi bind vào script.
  ctrl.bindState(
    createEnemyState(entity, mat, new Color(0.85, 0.2, 0.2, 1), CONFIG.ENEMY_HP, {
      isFox: false,
      bossBar: false,
      respawnDelay: CONFIG.ENEMY_RESPAWN_DELAY,
    }),
  );
  return entity;
}
/** Boss dự phòng khi không nạp được Fox GLB: dummy đỏ to hơn, 4 HP. */
export function spawnBossDummy(engine: Engine, scene: Scene): Entity {
  const entity = scene.createRootEntity("BossDummy");
  const mat = pbrMat(engine, 0.7, 0.08, 0.1, 0.55);
  const body = addMesh(entity, "Body", PrimitiveMesh.createSphere(engine, 0.95, 16), mat);
  body.entity.transform.setPosition(0, 0.95, 0);
  const head = addMesh(entity, "Head", PrimitiveMesh.createCuboid(engine, 0.7, 0.5, 0.7), pbrMat(engine, 0.25, 0.02, 0.02, 0.7));
  head.entity.transform.setPosition(0, 2.0, 0);
  const pos = randomArenaPos(CONFIG.ENEMY_SPAWN_RADIUS, 5);
  entity.transform.setPosition(pos.x, 0, pos.z);
  const ctrl = entity.addComponent(EnemyController);
  ctrl.maxHp = CONFIG.BOSS_HP;
  ctrl.speed = CONFIG.ENEMY_SPEED;
  ctrl.wanderRadius = CONFIG.ENEMY_SPAWN_RADIUS;
  ctrl.respawnDelay = CONFIG.ENEMY_RESPAWN_DELAY;
  ctrl.isBoss = true;
  ctrl.bindState(
    createEnemyState(entity, mat, new Color(0.7, 0.08, 0.1, 1), CONFIG.BOSS_HP, {
      isFox: false,
      bossBar: true,
      respawnDelay: CONFIG.ENEMY_RESPAWN_DELAY,
    }),
  );
  return entity;
}
