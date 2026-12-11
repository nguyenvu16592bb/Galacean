var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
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
import { MeshRenderer, Script } from "@galacean/engine";
import { inspect } from "@galacean/editor-decorators";
import { CONFIG } from "../config.js";
import { createEnemyState, updateEnemyState } from "../engine/EnemyFactory.js";
import { Color } from "@galacean/engine";
export default class EnemyController extends Script {
    constructor() {
        super(...arguments);
        /** Máu tối đa (dummy 2, boss dummy 4). */
        this.maxHp = CONFIG.ENEMY_HP;
        /** Tốc độ lang thang (m/s). */
        this.speed = CONFIG.ENEMY_SPEED;
        /** Bán kính lang thang (m). */
        this.wanderRadius = CONFIG.ENEMY_SPAWN_RADIUS;
        /** Thời gian hồi sinh sau khi chết (giây). */
        this.respawnDelay = CONFIG.ENEMY_RESPAWN_DELAY;
        /** Có phải boss không (thanh HP vàng, +3 điểm). */
        this.isBoss = false;
        /** State do factory bind (code thuần) hoặc tự tạo ở frame đầu (Editor). */
        this.state = null;
    }
    /** Factory gọi ngay sau addComponent để gắn state đã tạo sẵn. */
    bindState(state) {
        this.state = state;
    }
    /** Tạo state mặc định từ các giá trị @inspect (chỉ dùng khi chạy trong Editor). */
    createDefaultState() {
        const renderer = this.entity.getComponent(MeshRenderer);
        const mat = renderer?.getMaterial() ?? null;
        const base = mat?.baseColor;
        const baseColor = base ? new Color(base.r, base.g, base.b, base.a) : null;
        return createEnemyState(this.entity, mat, baseColor, this.maxHp, {
            isFox: false,
            bossBar: this.isBoss,
            respawnDelay: this.respawnDelay,
        });
    }
    onUpdate(deltaTime) {
        if (!this.state) {
            this.state = this.createDefaultState();
        }
        updateEnemyState(this.state, Math.min(deltaTime, 0.05), this.speed, this.wanderRadius);
    }
}
__decorate([
    inspect("Number", { label: "Máu tối đa", min: 1, max: 10 })
], EnemyController.prototype, "maxHp", void 0);
__decorate([
    inspect("Number", { label: "Tốc độ lang thang", min: 0, max: 5 })
], EnemyController.prototype, "speed", void 0);
__decorate([
    inspect("Number", { label: "Bán kính lang thang", min: 2, max: 20 })
], EnemyController.prototype, "wanderRadius", void 0);
__decorate([
    inspect("Number", { label: "Hồi sinh sau", min: 1, max: 10 })
], EnemyController.prototype, "respawnDelay", void 0);
__decorate([
    inspect("Boolean", { label: "Là boss" })
], EnemyController.prototype, "isBoss", void 0);
