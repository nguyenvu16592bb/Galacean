/**
 * Game.ts — Setup game + vòng lặp chính (Script Game).
 * ---------------------------------------------------------------------------
 * setupGame(): gọi 1 lần ở boot — dựng/bổ sung scene cho đủ gameplay rồi gắn
 *   các script Editor vào đúng entity (PlayerController → Player,
 *   CameraFollow → MainCamera, EnemyController → từng địch, FoxBossController
 *   → FoxBoss). Chạy được cả với scene procedural lẫn scene Editor (.galacean).
 * Game (Script): onUpdate tăng ctx.time + đếm FPS thật; onLateUpdate cập nhật
 *   thanh HP nổi + gửi vị trí online (sau khi PlayerController đã di chuyển).
 */
import { Camera, PostProcess, Script, TonemappingEffect, TonemappingMode } from "@galacean/engine";
import { CONFIG } from "../config.js";
import { ctx } from "./GameContext.js";
import { buildPlayer, resolvePlayerParts } from "./PlayerFactory.js";
import { spawnEnemy } from "./EnemyFactory.js";
import { buildProceduralWorld, findCameraEntity, setupLights, setupProceduralSky } from "./WorldBuilder.js";
import { findEntityInScene } from "../editor/loadEditorScene.js";
import { randomArenaPos } from "./utils.js";
import { hud } from "../ui/Hud.js";
import PlayerController from "../scripts/PlayerController.js";
import CameraFollow from "../scripts/CameraFollow.js";
import FoxBossController from "../scripts/FoxBossController.js";
/** Đảm bảo scene (dù procedural hay Editor) luôn có đủ ánh sáng, camera, player, địch. */
export function setupGame(engine, scene, procedural) {
    ctx.engine = engine;
    ctx.scene = scene;
    if (procedural) {
        setupProceduralSky(engine, scene);
        buildProceduralWorld(engine, scene);
    }
    // Ánh sáng mặt trời + IBL (cả scene Editor cũng được bổ sung đèn).
    setupLights(engine, scene);
    // --- Player: dùng entity "Player" của Editor nếu có, không thì dựng mới ---
    let playerEntity = findEntityInScene(scene, "Player");
    if (!playerEntity) {
        const parts = buildPlayer(engine, scene.createRootEntity("Actors"));
        ctx.player = parts;
        playerEntity = parts.entity;
    }
    else {
        ctx.player = resolvePlayerParts(playerEntity, engine);
    }
    playerEntity.transform.setPosition(0, 0, 0);
    // Gắn script điều khiển (nếu Editor đã gắn sẵn thì getComponent trả về cái cũ).
    let playerCtrl = playerEntity.getComponent(PlayerController);
    if (!playerCtrl)
        playerCtrl = playerEntity.addComponent(PlayerController);
    // --- Camera: dùng camera của Editor nếu có, không thì tạo camera orbit ---
    let camEntity = findCameraEntity(scene);
    let cam;
    if (!camEntity) {
        camEntity = scene.createRootEntity("MainCamera");
        cam = camEntity.addComponent(Camera);
        cam.fieldOfView = CONFIG.CAMERA_FOV;
        cam.nearClipPlane = 0.1;
        cam.farClipPlane = 200;
    }
    else {
        const foundCam = camEntity.getComponent(Camera);
        if (!foundCam)
            throw new Error("Scene Editor có entity camera nhưng không có component Camera");
        cam = foundCam;
    }
    ctx.cameraEntity = camEntity;
    ctx.camera = cam;
    let camFollow = camEntity.getComponent(CameraFollow);
    if (!camFollow)
        camFollow = camEntity.addComponent(CameraFollow);
    // Tone mapping ACES qua PostProcess (không crash game nếu lỗi).
    try {
        const pp = scene.createRootEntity("PostProcess").addComponent(PostProcess);
        const tone = pp.addEffect(TonemappingEffect);
        tone.mode.value = TonemappingMode.ACES;
        cam.enablePostProcess = true;
    }
    catch (e) {
        console.warn("[PostProcess] Không bật được tone mapping ACES:", e);
    }
    // --- Địch: luôn spawn 3 con nếu scene chưa có Enemy0 (boss cáo nạp riêng) ---
    const hasEnemy = !!findEntityInScene(scene, "Enemy0");
    if (!hasEnemy) {
        for (let i = 0; i < CONFIG.ENEMY_COUNT; i++)
            spawnEnemy(engine, scene, i);
    }
    // --- Boss cáo: entity rỗng + FoxBossController tự nạp GLB (async) ---
    if (!findEntityInScene(scene, "FoxBoss") && !findEntityInScene(scene, "BossDummy")) {
        const foxAnchor = scene.createRootEntity("FoxBoss");
        const pos = randomArenaPos(CONFIG.ENEMY_SPAWN_RADIUS, 5);
        foxAnchor.transform.setPosition(pos.x, 0, pos.z);
        const foxCtrl = foxAnchor.addComponent(FoxBossController);
        void foxCtrl.loadBoss(); // nạp ngay, không đợi frame đầu (onAwake cũng gọi, có guard chống nạp 2 lần)
    }
    // --- Vòng lặp game ---
    scene.createRootEntity("GameController").addComponent(Game);
}
/** Script vòng lặp chính: thời gian game + FPS thật + HP bar + gửi vị trí online. */
export class Game extends Script {
    onUpdate(deltaTime) {
        const dt = Math.min(deltaTime, 0.05);
        ctx.time += dt;
        // FPS THẬT (performance.now, không dùng game-time).
        const nowMs = performance.now();
        if (!ctx.fpsTimerMs)
            ctx.fpsTimerMs = nowMs;
        ctx.frames += 1;
        if (nowMs - ctx.fpsTimerMs >= 500) {
            hud.setFps(Math.round((ctx.frames * 1000) / (nowMs - ctx.fpsTimerMs)));
            ctx.frames = 0;
            ctx.fpsTimerMs = nowMs;
        }
    }
    onLateUpdate() {
        // Thanh HP nổi (sau khi mọi onUpdate đã chạy) + gửi vị trí online.
        hud.updateEnemyBars(ctx.camera, ctx.cameraEntity, ctx.enemies, ctx.hpScale);
        const player = ctx.player;
        if (player) {
            const pos = player.entity.transform.position;
            ctx.online?.sendMove(pos.x, pos.z, ctx.yaw, ctx.time);
        }
    }
}
