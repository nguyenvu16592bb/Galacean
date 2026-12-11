/**
 * GameContext.ts — Trạng thái game dùng chung (singleton).
 * ---------------------------------------------------------------------------
 * Các module (PlayerController, CameraFollow, EnemyController, Game, Hud,
 * OnlineHook) đều đọc/ghi cùng 1 object `ctx` này, thay vì truyền tay nhau
 * qua constructor. Đây là cách giữ code module hoá mà không phải viết lại
 * toàn bộ luồng game: logic từng frame giữ nguyên như bản v2 cũ, chỉ tách
 * ra khỏi file main.ts duy nhất.
 */
import type { GameState } from "../types.js";

export const ctx: GameState = {
  engine: null,
  scene: null,
  player: null,
  cameraEntity: null,
  camera: null,
  enemies: [],
  score: 0,
  yaw: 0,
  velY: 0,
  grounded: true,
  lastAttackAt: -10,
  spinUntil: -1,
  time: 0,
  walkPhase: 0,
  moveBlend: 0,
  frames: 0,
  fpsTimerMs: 0,
  hpScale: 1,
  online: null,
};
