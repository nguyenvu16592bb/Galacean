/**
 * FoxBossController.ts — Boss cáo GLB thật (assets/Fox.glb, mẫu Khronos).
 * ===========================================================================
 * SCRIPT EDITOR: gắn vào entity "FoxBoss" (entity rỗng) trong Galacean Editor.
 * Script tự nạp Fox.glb qua GLTFLoader khi scene chạy, chạy clip "Run".
 * Nạp lỗi → tự dùng boss dummy đỏ (EnemyFactory.spawnBossDummy).
 *
 * GIỮ NGUYÊN BUG FIX CỦA V2: Fox.glb viết theo đơn vị cm (mesh dài ~155 đơn
 * vị ≈ 1,55 m) — scale phải là 0.01, scale 1.6 sẽ ra con cáo dài 248 m và
 * vô hình. Thanh HP boss đặt ở 1,3 m (cáo cao 0,79 m).
 */
import { Animator, AssetType, Renderer, Script } from "@galacean/engine";
import { inspect } from "@galacean/editor-decorators";
import { CONFIG } from "../config.js";
import { createEnemyState, spawnBossDummy, updateEnemyState } from "../engine/EnemyFactory.js";
import { walkEntities } from "../engine/utils.js";
import type { EnemyState } from "../types.js";

export default class FoxBossController extends Script {
  /** Máu tối đa của boss cáo. */
  @inspect("Number", { label: "Máu boss", min: 1, max: 20 })
  maxHp: number = CONFIG.BOSS_HP;

  /** Tốc độ lang thang (m/s). */
  @inspect("Number", { label: "Tốc độ lang thang", min: 0, max: 5 })
  speed: number = CONFIG.ENEMY_SPEED;

  /** Bán kính lang thang (m). */
  @inspect("Number", { label: "Bán kính lang thang", min: 2, max: 20 })
  wanderRadius: number = CONFIG.ENEMY_SPAWN_RADIUS;

  /** Scale GLB — Fox.glb tính bằng cm, 0.01 mới đúng cỡ thật (xem ghi chú trên). */
  @inspect("Number", { label: "Scale GLB", min: 0.001, max: 0.1 })
  foxScale: number = CONFIG.FOX_SCALE;

  /** Đường dẫn GLB (tương đối từ index.html). */
  @inspect("Input", { label: "Đường dẫn GLB" })
  glbUrl: string = "assets/Fox.glb";

  private state: EnemyState | null = null;
  private loading = false;
  private loaded = false;

  override onAwake(): void {
    // Trong Editor, onAwake là lúc duy nhất script được chạy — nạp boss ở đây.
    void this.loadBoss();
  }

  /** Nạp cáo GLB (chỉ chạy 1 lần — gọi từ onAwake và từ Game.setup đều an toàn). */
  async loadBoss(): Promise<void> {
    if (this.loading || this.loaded) return;
    this.loading = true;
    try {
      const res = (await this.engine.resourceManager.load({ url: this.glbUrl, type: AssetType.GLTF })) as unknown as {
        defaultSceneRoot: import("@galacean/engine").Entity;
        animations?: Array<{ name: string }>;
      };
      const root = res.defaultSceneRoot;
      root.name = "FoxBoss";
      root.transform.setScale(this.foxScale, this.foxScale, this.foxScale);
      // Đặt cáo ở vị trí của entity FoxBoss này (setup đặt sẵn vị trí ngẫu nhiên).
      const p = this.entity.transform.position;
      root.transform.setPosition(p.x, 0, p.z);
      this.scene.addRootEntity(root);
      walkEntities(root, (e) => {
        const r = e.getComponent(Renderer);
        if (r) {
          r.castShadows = true;
          r.receiveShadows = true;
        }
      });
      const animator = root.getComponent(Animator);
      if (animator) {
        try {
          animator.play("Run");
        } catch {
          try {
            animator.play("Walk");
          } catch {
            /* chạy clip mặc định */
          }
        }
      }
      this.state = createEnemyState(root, null, null, this.maxHp, { isFox: true, bossBar: true, respawnDelay: CONFIG.ENEMY_RESPAWN_DELAY });
      this.loaded = true;
      console.log("[Fox] Đã nạp GLB thật, animation:", res.animations?.map((c) => c.name).join(", "));
    } catch (e) {
      console.warn("[Fox] Không nạp được GLB thật, dùng boss dummy:", e);
      // Boss dummy tự tạo EnemyState + EnemyController của nó.
      spawnBossDummy(this.engine, this.scene);
      // Ẩn entity FoxBoss rỗng này đi để khỏi chiếm chỗ.
      this.entity.isActive = false;
      this.loaded = true;
    } finally {
      this.loading = false;
    }
  }

  override onUpdate(deltaTime: number): void {
    if (!this.state) return;
    updateEnemyState(this.state, Math.min(deltaTime, 0.05), this.speed, this.wanderRadius);
  }
}
