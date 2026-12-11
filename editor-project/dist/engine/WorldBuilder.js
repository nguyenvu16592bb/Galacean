/**
 * WorldBuilder.ts — Dựng thế giới procedural + ánh sáng/môi trường (chuẩn v2).
 * ---------------------------------------------------------------------------
 * GIỮ NGUYÊN BUG FIX CỦA V2: PrimitiveMesh.createPlane() của Galacean đã nằm
 * ngang sẵn (mặt XZ, pháp tuyến +Y), KHÁC Three.js PlaneGeometry (mặt XY) —
 * KHÔNG xoay -90° X, nếu không đất thành bức tường dọc chắn hết khung hình.
 */
import { BackgroundMode, Color, DirectLight, FogMode, PrimitiveMesh, ShadowCascadesMode, ShadowResolution, ShadowType, SkyProceduralMaterial, } from "@galacean/engine";
import { CONFIG } from "../config.js";
import { addMesh, pbrMat } from "./Materials.js";
import { bambooTexture, envCubeTexture, grassTexture, stoneTexture } from "./Textures.js";
import { randomArenaPos } from "./utils.js";
/** Bầu trời gradient + sương nhẹ (chỉ cho scene procedural). */
export function setupProceduralSky(engine, scene) {
    scene.background.mode = BackgroundMode.Sky;
    const skyMat = new SkyProceduralMaterial(engine);
    skyMat.skyTint = new Color(0.45, 0.65, 0.95, 1);
    skyMat.groundTint = new Color(0.4, 0.46, 0.32, 1);
    skyMat.atmosphereThickness = 1.0;
    skyMat.sunSize = 0.04;
    scene.background.sky.material = skyMat;
    scene.background.sky.mesh = PrimitiveMesh.createCuboid(engine, 1, 1, 1);
    scene.fogMode = FogMode.Linear;
    scene.fogColor = new Color(0.78, 0.84, 0.9, 1);
    scene.fogStart = CONFIG.FOG_START;
    scene.fogEnd = CONFIG.FOG_END;
}
/** Ánh sáng mặt trời (bóng mềm SoftHigh) + IBL môi trường procedural.
 *  Dùng cho cả scene procedural lẫn scene Editor (đèn Editor giữ nguyên nếu có,
 *  đèn này chỉ bổ sung — scene Editor tối sẽ sáng lên). */
export function setupLights(engine, scene) {
    scene.castShadows = true;
    scene.shadowResolution = ShadowResolution.High;
    scene.shadowDistance = CONFIG.SHADOW_DISTANCE;
    scene.shadowCascades = ShadowCascadesMode.NoCascades;
    const sun = scene.createRootEntity("SunLight");
    const light = sun.addComponent(DirectLight);
    light.color = new Color(1.2, 1.15, 1.05, 1); // Galacean 1.6 không có light.intensity — độ sáng nằm trong color (>1 được)
    light.shadowType = ShadowType.SoftHigh;
    light.shadowStrength = 0.55;
    light.shadowBias = 0.002;
    light.shadowNormalBias = 0.02;
    sun.transform.setRotation(-50, -30, 0);
    scene.ambientLight.diffuseSolidColor = new Color(0.62, 0.68, 0.74, 1);
    scene.ambientLight.diffuseIntensity = 0.9;
    scene.ambientLight.specularTexture = envCubeTexture(engine);
    scene.ambientLight.specularIntensity = 0.45;
}
/** Đất cỏ texture, trúc, đá, núi xa, đá lớn — vị trí trúc/đá ngẫu nhiên
 *  trong khoảng ghi ở editor/scene-manifest.json (để dựng lại 1:1 trong Editor). */
export function buildProceduralWorld(engine, scene) {
    const root = scene.createRootEntity("World");
    const grassTex = grassTexture(engine);
    const bambooTex = bambooTexture(engine);
    const stoneTex = stoneTexture(engine);
    // Đất cỏ — texture repeat 10x10. KHÔNG xoay -90° X (xem ghi chú đầu file).
    addMesh(root, "Ground", PrimitiveMesh.createPlane(engine, 60, 60), pbrMat(engine, 1, 1, 1, 0.95, 0, grassTex, 10, 10), false, true);
    // Trúc — 12 cây, 3 biến thể màu + texture thân.
    const bambooTints = [new Color(1, 1, 1, 1), new Color(0.85, 1, 0.85, 1), new Color(1, 0.95, 0.75, 1)];
    for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
        const r = 8 + Math.random() * 6;
        const h = 5 + Math.random() * 2.5;
        const mat = pbrMat(engine, 1, 1, 1, 0.8, 0, bambooTex, 1, 1);
        mat.baseColor = bambooTints[i % 3];
        const bamboo = addMesh(root, `Bamboo${i}`, PrimitiveMesh.createCylinder(engine, 0.12, 0.17, h, 8), mat);
        bamboo.entity.transform.setPosition(Math.cos(a) * r, h / 2, Math.sin(a) * r);
    }
    // Đá — 6 tảng, tránh khu spawn (r >= 5).
    for (let i = 0; i < 6; i++) {
        const s = 0.8 + Math.random() * 0.9;
        const v = 0.75 + Math.random() * 0.25;
        const stone = addMesh(root, `Stone${i}`, PrimitiveMesh.createCuboid(engine, s, s * 0.7, s), pbrMat(engine, v, v, v * 1.02, 0.9, 0, stoneTex, 1, 1));
        const p = randomArenaPos(14, 5);
        stone.entity.transform.setPosition(p.x, (s * 0.7) / 2, p.z);
        stone.entity.transform.setRotation(0, Math.random() * 90, 0);
    }
    // Núi xa — 6 nón lớn ở rìa, làm nền (không đổ bóng).
    const mountainMat = pbrMat(engine, 0.42, 0.48, 0.58, 1, 0);
    for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const r = 44 + Math.random() * 10;
        const h = 16 + Math.random() * 12;
        const w = 12 + Math.random() * 6;
        const m = addMesh(root, `Mountain${i}`, PrimitiveMesh.createCone(engine, w, h, 7), mountainMat, false, false);
        m.entity.transform.setPosition(Math.cos(a) * r, h / 2 - 0.5, Math.sin(a) * r);
        m.entity.transform.setRotation(0, Math.random() * 60, 0);
    }
    // Đá lớn gần rìa sân — 4 tảng.
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.8;
        const r = 19 + Math.random() * 4;
        const s = 2.2 + Math.random() * 1.2;
        const rock = addMesh(root, `BigRock${i}`, PrimitiveMesh.createCuboid(engine, s, s * 0.8, s), pbrMat(engine, 0.6, 0.6, 0.63, 0.95, 0, stoneTex, 1, 1));
        rock.entity.transform.setPosition(Math.cos(a) * r, (s * 0.8) / 2, Math.sin(a) * r);
        rock.entity.transform.setRotation(0, Math.random() * 90, 0);
    }
}
/** Tìm entity camera đầu tiên trong scene (đệ quy), null nếu không có. */
export function findCameraEntity(scene) {
    for (const root of scene.rootEntities) {
        const found = findCameraIn(root);
        if (found)
            return found;
    }
    return null;
}
import { Camera } from "@galacean/engine";
import { walkEntities } from "./utils.js";
function findCameraIn(entity) {
    let found = null;
    walkEntities(entity, (e) => {
        if (!found && e.getComponent(Camera))
            found = e;
    });
    return found;
}
