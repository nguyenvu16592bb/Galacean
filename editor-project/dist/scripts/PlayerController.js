var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
/**
 * PlayerController.ts — Điều khiển hiệp khách (di chuyển / nhảy / chém / animation).
 * ===========================================================================
 * SCRIPT EDITOR: gắn vào entity "Player" trong Galacean Editor.
 * Các trường @inspect hiện trong Inspector của Editor — chỉnh số mà không
 * cần sửa code. Khi chạy bằng code thuần, Game.ts tự gắn script này vào
 * entity Player và lấy giá trị mặc định từ config.ts.
 *
 * Hành vi (giữ nguyên bản v2):
 *  - Di chuyển WASD/mũi tên + joystick, THEO HƯỚNG CAMERA (W = xa camera,
 *    D = phải màn hình — v1 dùng hướng mặt player nên D/A bị ngược, v2 đã sửa).
 *  - Nhảy: vật lý đơn giản (vận tốc dọc + trọng lực), chỉ nhảy khi chạm đất.
 *  - Chém: xoay 360° trong 0.35s + vòng chém + trừ máu địch trong tầm 2.6 m,
 *    địch chết +1 điểm (boss +3), báo OnlineHook cho người khác thấy.
 *  - Animation procedural: tay/chân vung ngược pha khi đi, nghiêng người,
 *    thở idle (bob nhẹ) khi đứng yên.
 */
import { Color, Script } from "@galacean/engine";
import { inspect } from "@galacean/editor-decorators";
import { CONFIG } from "../config.js";
import { ctx } from "../engine/GameContext.js";
import { resolvePlayerParts } from "../engine/PlayerFactory.js";
import { input, orbit } from "../input/InputManager.js";
import { hud } from "../ui/Hud.js";
import { lerpAngle } from "../engine/utils.js";
import SlashEffect from "./SlashEffect.js";
export default class PlayerController extends Script {
    constructor() {
        super(...arguments);
        /** Tốc độ di chuyển (m/s). */
        this.moveSpeed = CONFIG.PLAYER_SPEED;
        /** Lực nhảy (vận tốc dọc ban đầu). */
        this.jumpForce = CONFIG.JUMP_VELOCITY;
        /** Tầm chém (m) — địch trong vòng này sẽ trúng đòn. */
        this.attackRange = CONFIG.ATTACK_RANGE;
        /** Thời gian hồi giữa 2 lần chém (giây). */
        this.attackCooldown = CONFIG.ATTACK_COOLDOWN;
        /** Sát thương mỗi lần chém. */
        this.attackDamage = CONFIG.ATTACK_DAMAGE;
        this.parts = null;
        this.slashEffect = null;
    }
    onAwake() {
        // Resolve bộ phận từ entity này (Player dựng sẵn trong Editor có thể
        // thiếu tay/chân — resolvePlayerParts tự tạo dummy để game vẫn chạy).
        this.parts = resolvePlayerParts(this.entity, this.engine);
        ctx.player = this.parts;
        this.slashEffect = this.entity.getComponent(SlashEffect);
        if (!this.slashEffect) {
            this.slashEffect = this.entity.addComponent(SlashEffect);
        }
        this.slashEffect.init(this.parts.slash, this.parts.slashRing);
    }
    onUpdate(deltaTime) {
        const parts = this.parts ?? resolvePlayerParts(this.entity, this.engine);
        this.parts = parts;
        const dt = Math.min(deltaTime, 0.05);
        const player = parts.entity;
        // --- Di chuyển: WASD/mũi tên + joystick, THEO HƯỚNG CAMERA (orbit) ---
        let ix = (input.keys.has("KeyD") || input.keys.has("ArrowRight") ? 1 : 0) -
            (input.keys.has("KeyA") || input.keys.has("ArrowLeft") ? 1 : 0) +
            input.joyX;
        let iz = (input.keys.has("KeyW") || input.keys.has("ArrowUp") ? 1 : 0) -
            (input.keys.has("KeyS") || input.keys.has("ArrowDown") ? 1 : 0) +
            input.joyY;
        const len = Math.hypot(ix, iz);
        if (len > 1) {
            ix /= len;
            iz /= len;
        }
        const sy = Math.sin(orbit.yaw);
        const cy = Math.cos(orbit.yaw);
        const fx = sy;
        const fz = cy; // hướng camera -> player (W = xa camera)
        const rx = -cy;
        const rz = sy; // phải màn hình (D = phải màn hình)
        const mx = fx * iz + rx * ix;
        const mz = fz * iz + rz * ix;
        const pos = player.transform.position;
        pos.x += mx * this.moveSpeed * dt;
        pos.z += mz * this.moveSpeed * dt;
        // Giới hạn trong sân
        const dist = Math.hypot(pos.x, pos.z);
        if (dist > CONFIG.ARENA_RADIUS) {
            pos.x *= CONFIG.ARENA_RADIUS / dist;
            pos.z *= CONFIG.ARENA_RADIUS / dist;
        }
        // Xoay mặt theo hướng di chuyển
        const moving = Math.hypot(mx, mz) > 0.1;
        if (moving) {
            ctx.yaw = lerpAngle(ctx.yaw, Math.atan2(mx, mz), Math.min(1, dt * 12));
        }
        // --- Nhảy: vật lý đơn giản ---
        if (input.jumpQueued) {
            input.jumpQueued = false;
            if (ctx.grounded) {
                ctx.velY = this.jumpForce;
                ctx.grounded = false;
            }
        }
        if (!ctx.grounded) {
            ctx.velY -= CONFIG.GRAVITY * dt;
            pos.y += ctx.velY * dt;
            if (pos.y <= 0) {
                pos.y = 0;
                ctx.velY = 0;
                ctx.grounded = true;
            }
        }
        player.transform.position = pos;
        // --- Chém: xoay 360° + vòng chém + trừ máu địch trong tầm ---
        if (input.attackQueued) {
            input.attackQueued = false;
            if (ctx.time - ctx.lastAttackAt >= this.attackCooldown) {
                ctx.lastAttackAt = ctx.time;
                ctx.spinUntil = ctx.time + CONFIG.SLASH_DURATION;
                this.slashEffect?.play(ctx.time);
                ctx.online?.sendAttack(); // báo người khác thấy mình chém
                for (const e of ctx.enemies) {
                    if (!e.alive)
                        continue;
                    const ep = e.entity.transform.position;
                    if (Math.hypot(ep.x - pos.x, ep.z - pos.z) <= this.attackRange) {
                        e.hp -= this.attackDamage;
                        if (e.mat && e.baseColor) {
                            e.mat.baseColor = new Color(1, 1, 1, 1); // nhấp trắng khi trúng
                            e.flashUntil = ctx.time + 0.15;
                        }
                        if (e.hp <= 0) {
                            e.alive = false;
                            e.entity.isActive = false;
                            e.respawnAt = ctx.time + e.respawnDelay;
                            ctx.score += e.isFox ? CONFIG.BOSS_SCORE : CONFIG.ENEMY_SCORE;
                            hud.setScore(ctx.score);
                        }
                    }
                }
            }
        }
        const spinning = ctx.time < ctx.spinUntil;
        const yawDeg = (ctx.yaw * 180) / Math.PI + (spinning ? ((ctx.time - ctx.lastAttackAt) / CONFIG.SLASH_DURATION) * 360 : 0);
        player.transform.setRotation(0, yawDeg, 0);
        // --- Tay/chân vung + nghiêng người khi đi, thở idle khi đứng ---
        ctx.moveBlend += ((moving ? 1 : 0) - ctx.moveBlend) * Math.min(1, dt * 8);
        if (moving)
            ctx.walkPhase += dt * CONFIG.WALK_ANIM_SPEED;
        const sw = Math.sin(ctx.walkPhase) * ctx.moveBlend;
        parts.armL.transform.rotation.x = 32 * sw;
        parts.armR.transform.rotation.x = -32 * sw;
        parts.legL.transform.rotation.x = -38 * sw;
        parts.legR.transform.rotation.x = 38 * sw;
        parts.rig.transform.rotation.x = 6 * ctx.moveBlend;
        const breathe = Math.sin(ctx.time * 2.2) * 0.02 * (1 - ctx.moveBlend);
        parts.rig.transform.scale.set(1, 1 + breathe, 1);
    }
}
__decorate([
    inspect("Number", { label: "Tốc độ di chuyển", min: 1, max: 12 })
], PlayerController.prototype, "moveSpeed", void 0);
__decorate([
    inspect("Number", { label: "Lực nhảy", min: 1, max: 15 })
], PlayerController.prototype, "jumpForce", void 0);
__decorate([
    inspect("Number", { label: "Tầm chém", min: 1, max: 5 })
], PlayerController.prototype, "attackRange", void 0);
__decorate([
    inspect("Number", { label: "Hồi chém", min: 0.1, max: 2 })
], PlayerController.prototype, "attackCooldown", void 0);
__decorate([
    inspect("Number", { label: "Sát thương", min: 1, max: 5 })
], PlayerController.prototype, "attackDamage", void 0);
