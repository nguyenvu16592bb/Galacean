/**
 * types.ts — Kiểu dữ liệu dùng chung toàn project.
 * ---------------------------------------------------------------------------
 * Không chứa logic, chỉ chứa type để các module không import vòng nhau.
 */
import type { Camera, Color, Engine, Entity, PBRMaterial, Scene, Vector3 } from "@galacean/engine";
import type { OnlineHook } from "./net/OnlineHook.js";

/** Các bộ phận của nhân vật (dựng bằng PlayerFactory, hoặc resolve từ scene Editor). */
export interface PlayerParts {
  entity: Entity;
  rig: Entity; // nhóm nghiêng người + thở (không chạm yaw của entity cha)
  armL: Entity;
  armR: Entity;
  legL: Entity;
  legR: Entity;
  slash: Entity; // đĩa sáng khi chém
  slashRing: Entity; // vòng torus nở ra khi chém
}

/** Trạng thái 1 con địch — 1 object duy nhất, EnemyController và
 *  PlayerController cùng đọc/ghi nó (không tạo bản sao). */
export interface EnemyState {
  entity: Entity;
  mat: PBRMaterial | null; // null với Fox (nhiều material con)
  baseColor: Color | null;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnAt: number; // giây (ctx.time)
  respawnDelay: number; // giây — PlayerController dùng để đặt respawnAt
  target: Vector3;
  retargetAt: number;
  flashUntil: number; // nhấp trắng tới lúc này, -1 = không nhấp
  isFox: boolean;
  barEl: HTMLElement | null;
  barFillEl: HTMLElement | null;
}

/** Toàn bộ trạng thái game — 1 object duy nhất trong GameContext. */
export interface GameState {
  engine: Engine | null;
  scene: Scene | null;
  player: PlayerParts | null;
  cameraEntity: Entity | null;
  camera: Camera | null;
  enemies: EnemyState[];
  score: number;
  yaw: number; // radian, hướng mặt của player (0 = +Z)
  velY: number;
  grounded: boolean;
  lastAttackAt: number;
  spinUntil: number;
  time: number;
  walkPhase: number;
  moveBlend: number;
  frames: number; // số frame từ lần cập nhật FPS trước
  fpsTimerMs: number; // performance.now() lúc cập nhật FPS trước
  hpScale: number; // buffer px / CSS px của canvas (cho thanh HP nổi)
  online: OnlineHook | null;
}

/** Message WebSocket giữa client Galacean và server Go (xem server-go/README). */
export type NetMsg =
  | { type: "welcome"; id: string }
  | { type: "snapshot"; players: Array<{ id: string; x: number; z: number }> }
  | { type: "move"; id?: string; x: number; z: number; yaw?: number }
  | { type: "leave"; id: string }
  | { type: "attack"; id?: string }
  | { type: "chat"; id: string; text: string };
