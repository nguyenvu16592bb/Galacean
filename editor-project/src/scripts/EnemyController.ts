/**
 * EnemyController.ts — Địch lang thang / hồi sinh (dummy đỏ + boss dummy).
 * ===========================================================================
 * SCRIPT EDITOR: gắn vào entity địch (Enemy0..2, BossDummy) trong Galacean Editor.
 * Các trường @inspect hiện trong Inspector — chỉnh máu/tốc độ mà không sửa code.
 *
 * Cách state được tạo (tránh lỗi thứ tự onAwake):
 *  - Chạy bằng code thuần: EnemyFactory.spawnEnemy() tạo EnemyState rồi gọi
 *    bindState() ngay sau addComponent — trước frame đầu tiên.
 *  - Chạy trong Editor: không có factory, frame đầu tiên onUpdate() tự tạo
 *    state mặc định từ các giá trị @inspect.
 * Logic mỗi frame (lang thang / hồi sinh / hết nhấp trắng) nằm chung ở
 * EnemyFactory.updateEnemyState() — FoxBossController cũng dùng nó.
 */
import { MeshRenderer, PBRMaterial, Script } from "@galacean/engine";
import { inspect } from "@galacean/editor-decorators";
import { CONFIG } from "../config.js";
import { createEnemyState, updateEnemyState } from "../engine/EnemyFactory.js";
import type { EnemyState } from "../types.js";
import { Color } from "@galacean/engine";

export default class EnemyController extends Script {
  /** Máu tối đa (dummy 2, boss dummy 4). */
  @inspect("Number", { label: "Máu tối đa", min: 1, max: 10 })
  maxHp: number = CONFIG.ENEMY_HP;

  /** Tốc độ lang thang (m/s). */
  @inspect("Number", { label: "Tốc độ lang thang", min: 0, max: 5 })
  speed: number = CONFIG.ENEMY_SPEED;

  /** Bán kính lang thang (m). */
  @inspect("Number", { label: "Bán kính lang thang", min: 2, max: 20 })
  wanderRadius: number = CONFIG.ENEMY_SPAWN_RADIUS;

  /** Thời gian hồi sinh sau khi chết (giây). */
  @inspect("Number", { label: "Hồi sinh sau", min: 1, max: 10 })
  respawnDelay: number = CONFIG.ENEMY_RESPAWN_DELAY;

  /** Có phải boss không (thanh HP vàng, +3 điểm). */
  @inspect("Boolean", { label: "Là boss" })
  isBoss: boolean = false;

  /** State do factory bind (code thuần) hoặc tự tạo ở frame đầu (Editor). */
  state: EnemyState | null = null;

  /** Factory gọi ngay sau addComponent để gắn state đã tạo sẵn. */
  bindState(state: EnemyState): void {
    this.state = state;
  }

  /** Tạo state mặc định từ các giá trị @inspect (chỉ dùng khi chạy trong Editor). */
  private createDefaultState(): EnemyState {
    const renderer = this.entity.getComponent(MeshRenderer);
    const mat = (renderer?.getMaterial() as PBRMaterial | null) ?? null;
    const base = mat?.baseColor;
    const baseColor = base ? new Color(base.r, base.g, base.b, base.a) : null;
    return createEnemyState(this.entity, mat, baseColor, this.maxHp, {
      isFox: false,
      bossBar: this.isBoss,
      respawnDelay: this.respawnDelay,
    });
  }

  override onUpdate(deltaTime: number): void {
    if (!this.state) {
      this.state = this.createDefaultState();
    }
    updateEnemyState(this.state, Math.min(deltaTime, 0.05), this.speed, this.wanderRadius);
  }
}
