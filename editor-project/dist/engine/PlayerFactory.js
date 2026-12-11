/**
 * PlayerFactory.ts — Dựng hiệp khách primitive + resolve bộ phận từ scene Editor.
 * ---------------------------------------------------------------------------
 * buildPlayer(): tạo mới hoàn toàn (scene procedural).
 * resolvePlayerParts(): dùng cho entity "Player" có sẵn trong scene Editor —
 *   tìm các con Rig/ArmL/ArmR/LegL/LegR/Slash/SlashRing, thiếu cái nào thì tạo
 *   dummy (không có tay/chân riêng thì animation vung tay sẽ không thấy, nhưng
 *   di chuyển/chém/nhảy/camera vẫn chạy — đúng như bản v2 cũ).
 */
import { MeshRenderer, PrimitiveMesh } from "@galacean/engine";
import { addMesh, glowMat, pbrMat } from "./Materials.js";
/** Tạo hiệp khách mới: thân capsule áo lam, đầu, nón lá, tay/chân pivot, kiếm, vòng chém. */
export function buildPlayer(engine, parent) {
    const player = parent.createChild("Player");
    const rig = player.createChild("Rig"); // nhóm để nghiêng người + thở (không chạm yaw)
    // Thân (áo lam) — capsule, tỉ lệ mới: đầu nhỏ lại so với v1.
    const body = addMesh(rig, "Body", PrimitiveMesh.createCapsule(engine, 0.32, 1.0, 8, 8), pbrMat(engine, 0.16, 0.28, 0.66, 0.7));
    body.entity.transform.setPosition(0, 1.05, 0);
    // Đầu
    const head = addMesh(rig, "Head", PrimitiveMesh.createSphere(engine, 0.28, 16), pbrMat(engine, 0.95, 0.8, 0.65, 0.55));
    head.entity.transform.setPosition(0, 1.95, 0);
    // Nón lá võ hiệp
    const hat = addMesh(rig, "Hat", PrimitiveMesh.createCone(engine, 0.5, 0.26, 16), pbrMat(engine, 0.62, 0.52, 0.3, 0.9));
    hat.entity.transform.setPosition(0, 2.22, 0);
    // Tay: pivot ở vai, mesh lệch xuống để vung quanh vai.
    const armMat = pbrMat(engine, 0.16, 0.28, 0.66, 0.7);
    const armL = rig.createChild("ArmL");
    armL.transform.setPosition(-0.42, 1.62, 0);
    const armLMesh = addMesh(armL, "Mesh", PrimitiveMesh.createCuboid(engine, 0.1, 0.7, 0.1), armMat);
    armLMesh.entity.transform.setPosition(0, -0.32, 0);
    const armR = rig.createChild("ArmR");
    armR.transform.setPosition(0.42, 1.62, 0);
    const armRMesh = addMesh(armR, "Mesh", PrimitiveMesh.createCuboid(engine, 0.1, 0.7, 0.1), armMat);
    armRMesh.entity.transform.setPosition(0, -0.32, 0);
    // Kiếm gắn tay phải (vung theo tay).
    const sword = addMesh(armR, "Sword", PrimitiveMesh.createCuboid(engine, 0.07, 1.1, 0.03), pbrMat(engine, 0.85, 0.85, 0.9, 0.25, 0.9));
    sword.entity.transform.setPosition(0, -0.7, 0.06);
    sword.entity.transform.setRotation(0, 0, -0.25);
    // Chân: pivot ở hông.
    const legMat = pbrMat(engine, 0.2, 0.2, 0.28, 0.85);
    const legL = rig.createChild("LegL");
    legL.transform.setPosition(-0.17, 0.85, 0);
    const legLMesh = addMesh(legL, "Mesh", PrimitiveMesh.createCuboid(engine, 0.13, 0.8, 0.13), legMat);
    legLMesh.entity.transform.setPosition(0, -0.38, 0);
    const legR = rig.createChild("LegR");
    legR.transform.setPosition(0.17, 0.85, 0);
    const legRMesh = addMesh(legR, "Mesh", PrimitiveMesh.createCuboid(engine, 0.13, 0.8, 0.13), legMat);
    legRMesh.entity.transform.setPosition(0, -0.38, 0);
    // Vòng chém (ẩn mặc định, chỉ hiện 0.35s khi chém) + vòng torus nở ra.
    const slash = player.createChild("Slash");
    const slashR = slash.addComponent(MeshRenderer);
    slashR.mesh = PrimitiveMesh.createCylinder(engine, 2.4, 2.4, 0.05, 32);
    slashR.setMaterial(glowMat(engine, 1, 0.75, 0.15));
    slashR.castShadows = false;
    slashR.receiveShadows = false;
    slash.transform.setPosition(0, 1.1, 0);
    slash.isActive = false;
    const slashRing = player.createChild("SlashRing");
    const ringR = slashRing.addComponent(MeshRenderer);
    ringR.mesh = PrimitiveMesh.createTorus(engine, 1.8, 0.09, 8, 32);
    ringR.setMaterial(glowMat(engine, 1, 0.5, 0.1));
    ringR.castShadows = false;
    ringR.receiveShadows = false;
    slashRing.transform.setPosition(0, 1.1, 0);
    slashRing.transform.setRotation(90, 0, 0);
    slashRing.isActive = false;
    player.transform.setPosition(0, 0, 0);
    return { entity: player, rig, armL, armR, legL, legR, slash, slashRing };
}
/** Tạo vòng chém (đĩa + torus) dưới 1 entity player nếu chưa có. */
function ensureSlash(player, engine) {
    let slash = player.findByName("Slash");
    if (!slash) {
        slash = player.createChild("Slash");
        const r = slash.addComponent(MeshRenderer);
        r.mesh = PrimitiveMesh.createCylinder(engine, 2.4, 2.4, 0.05, 32);
        r.setMaterial(glowMat(engine, 1, 0.75, 0.15));
        r.castShadows = false;
        slash.transform.setPosition(0, 1.1, 0);
        slash.isActive = false;
    }
    let slashRing = player.findByName("SlashRing");
    if (!slashRing) {
        slashRing = player.createChild("SlashRing");
        const r = slashRing.addComponent(MeshRenderer);
        r.mesh = PrimitiveMesh.createTorus(engine, 1.8, 0.09, 8, 32);
        r.setMaterial(glowMat(engine, 1, 0.5, 0.1));
        r.castShadows = false;
        slashRing.transform.setPosition(0, 1.1, 0);
        slashRing.transform.setRotation(90, 0, 0);
        slashRing.isActive = false;
    }
    return { slash, slashRing };
}
/**
 * Resolve bộ phận từ entity Player có sẵn (scene Editor).
 * Thiếu Rig/tay/chân → tạo 1 dummy "RigDummy" để PlayerController vẫn chạy
 * (di chuyển/chém/nhảy/camera), chỉ không có animation vung tay chân.
 */
export function resolvePlayerParts(entity, engine) {
    const rig = entity.findByName("Rig") ?? entity.createChild("RigDummy");
    const armL = entity.findByName("ArmL") ?? rig;
    const armR = entity.findByName("ArmR") ?? rig;
    const legL = entity.findByName("LegL") ?? rig;
    const legR = entity.findByName("LegR") ?? rig;
    const { slash, slashRing } = ensureSlash(entity, engine);
    return { entity, rig, armL, armR, legL, legR, slash, slashRing };
}
