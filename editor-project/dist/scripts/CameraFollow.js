var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
/**
 * CameraFollow.ts — Camera thứ 3 đi theo player + xoay orbit.
 * ===========================================================================
 * SCRIPT EDITOR: gắn vào entity "MainCamera" trong Galacean Editor.
 * Kéo chuột / vuốt trên màn hình (nửa phải) để xoay quanh nhân vật —
 * góc xoay nằm trong input.orbit, script này chỉ đọc và đi theo.
 *
 * Hành vi (giữ nguyên bản v2): lerp mượt tới vị trí sau lưng player theo
 * góc orbit, nhìn vào ngang ngực player, FOV 55.
 */
import { Camera, Script, Vector3 } from "@galacean/engine";
import { inspect } from "@galacean/editor-decorators";
import { CONFIG } from "../config.js";
import { ctx } from "../engine/GameContext.js";
import { orbit } from "../input/InputManager.js";
const tmpTarget = new Vector3();
export default class CameraFollow extends Script {
    constructor() {
        super(...arguments);
        /** Khoảng cách camera sau lưng player (m). */
        this.distance = CONFIG.CAMERA_DISTANCE;
        /** Độ cao điểm nhìn (m, ngang ngực player). */
        this.targetHeight = CONFIG.CAMERA_TARGET_HEIGHT;
        /** Góc nhìn FOV (độ). */
        this.fov = CONFIG.CAMERA_FOV;
        /** Tốc độ bám theo (lerp) — càng cao càng dính chặt. */
        this.smooth = CONFIG.CAMERA_SMOOTH;
        this.camera = null;
    }
    onAwake() {
        this.camera = this.entity.getComponent(Camera);
        if (this.camera) {
            this.camera.fieldOfView = this.fov;
            this.camera.nearClipPlane = 0.1;
            this.camera.farClipPlane = 200;
        }
        ctx.cameraEntity = this.entity;
        ctx.camera = this.camera;
    }
    onLateUpdate(deltaTime) {
        const player = ctx.player;
        if (!player)
            return;
        const dt = Math.min(deltaTime, 0.05);
        const pos = player.entity.transform.position;
        const cp = Math.cos(orbit.pitch);
        const sp = Math.sin(orbit.pitch);
        const wantX = pos.x - Math.sin(orbit.yaw) * cp * this.distance;
        const wantY = pos.y + 1.2 + sp * this.distance;
        const wantZ = pos.z - Math.cos(orbit.yaw) * cp * this.distance;
        const camPos = this.entity.transform.position;
        const k = 1 - Math.exp(-this.smooth * dt);
        camPos.x += (wantX - camPos.x) * k;
        camPos.y += (wantY - camPos.y) * k;
        camPos.z += (wantZ - camPos.z) * k;
        this.entity.transform.position = camPos;
        tmpTarget.set(pos.x, pos.y + this.targetHeight, pos.z);
        this.entity.transform.lookAt(tmpTarget);
    }
}
__decorate([
    inspect("Number", { label: "Khoảng cách", min: 4, max: 20 })
], CameraFollow.prototype, "distance", void 0);
__decorate([
    inspect("Number", { label: "Cao điểm nhìn", min: 0.5, max: 3 })
], CameraFollow.prototype, "targetHeight", void 0);
__decorate([
    inspect("Number", { label: "FOV", min: 30, max: 90 })
], CameraFollow.prototype, "fov", void 0);
__decorate([
    inspect("Number", { label: "Độ mượt", min: 1, max: 20 })
], CameraFollow.prototype, "smooth", void 0);
