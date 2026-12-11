/**
 * main.ts — Galacean Engine 1.6.14 | Hồi Ức Thiên Tuyệt Mini — BẢN V2
 * ---------------------------------------------------------------------------------------
 * V2 nâng cấp theo hướng Three.js r187 (chuẩn so sánh của user):
 *  - Vật liệu PBR (PBRMaterial: roughness/metallic) thay cho BlinnPhong màu trơn.
 *  - Bóng đổ mềm: DirectLight shadowType SoftHigh + Scene.castShadows, độ phân giải High.
 *  - IBL nhẹ: cubemap môi trường procedural (TextureCube) làm specularTexture cho
 *    AmbientLight + diffuse solid color.
 *  - Bầu trời gradient thật: BackgroundMode.Sky + SkyProceduralMaterial (mặt trời, haze).
 *  - Tone mapping ACES qua PostProcess (camera.enablePostProcess).
 *  - Đất cỏ / thân trúc / đá có texture procedural vẽ bằng canvas (repeat), trúc 3 biến
 *    thể màu, núi xa + đá lớn làm nền, sương mù nhẹ.
 *  - Nhân vật primitive cải tỉ lệ: tay/chân vung procedural khi đi, nghiêng người,
 *    thở idle (bob), kiếm cầm tay phải, vệt chém rõ hơn (đĩa + vòng torus nở ra).
 *  - Camera orbit: kéo chuột/touch trên canvas để xoay quanh nhân vật; lùi xa hơn v1
 *    (10 m), FOV 55. Di chuyển theo hướng camera (W = xa camera). ĐÃ SỬA: v1 dùng
 *    hướng mặt player nên D/A bị ngược so với màn hình; v2 dùng hướng camera nên
 *    D = phải màn hình, A = trái màn hình.
 *  - HUD chữ có viền (text-shadow), thanh HP nổi trên đầu quái (project bằng
 *    camera.worldToScreenPoint), điểm số, FPS thật (đo bằng performance.now —
 *    v1 đo theo game-time nên hiện 20 trong khi render thật ~1 FPS ở headless).
 *  - Boss cáo thật: thử nạp assets/Fox.glb (Khronos glTF-Sample-Models) qua
 *    GLTFLoader, chạy animation "Run"; nếu lỗi thì dùng boss procedural và ghi log.
 *
 * Vẫn giữ: joystick cảm ứng, nút CHÉM/NHẢY, ?scene= nạp scene Editor,
 * ?ws= WebSocket stub (Galacean không có netcode sẵn — xem OnlineHook).
 * Bản v1 được giữ nguyên trong thư mục v1/ (index.html + src + scenes).
 *
 * Chạy trên điện thoại: mở thẳng index.html (không cần build, không cần localhost).
 * Chạy kiểu dev trên PC: npm install && npm run build (tsc) rồi mở index.html.
 */
import { Animator, AssetType, BackgroundMode, Camera, Color, DirectLight, FogMode, MeshRenderer, PBRMaterial, PostProcess, PrimitiveMesh, Renderer, Script, ShadowCascadesMode, ShadowResolution, ShadowType, SkyProceduralMaterial, Texture2D, TextureCube, TextureCubeFace, TextureFilterMode, TextureFormat, TextureWrapMode, TonemappingEffect, TonemappingMode, Vector3, Vector4, WebGLEngine, } from "@galacean/engine";
import { findEntityInScene, loadEditorScene } from "./load-editor-scene.js";
// ===========================================================================
// HUD helpers
// ===========================================================================
const $ = (id) => {
    const el = document.getElementById(id);
    if (!el)
        throw new Error(`Thiếu element #${id} trong index.html`);
    return el;
};
const scoreEl = $("score");
const fpsEl = $("fps");
const statusEl = $("status");
const errorEl = $("error");
const loadingEl = $("loading");
const hpLayer = $("hp-layer");
const chatLineEl = $("chat-line");
/** Hiện 1 dòng chat từ người khác (mờ dần sau 4s), không chặn game. */
function showChat(id, text) {
    chatLineEl.textContent = `${id}: ${text}`;
    chatLineEl.style.display = "block";
    window.setTimeout(() => { chatLineEl.style.display = "none"; }, 4000);
}
function showError(msg) {
    errorEl.style.display = "block";
    errorEl.textContent = msg;
    console.error(msg);
}
function setStatus(text, online) {
    statusEl.textContent = text;
    statusEl.className = online ? "online" : "offline";
}
const input = { keys: new Set(), joyX: 0, joyY: 0, attackQueued: false, jumpQueued: false };
// Góc orbit của camera (radian): yaw 0 = camera ở phía -Z nhìn về +Z (như v1).
const orbit = { yaw: 0, pitch: 0.32, dist: 10 };
function bindInput() {
    window.addEventListener("keydown", (e) => {
        if (e.code === "KeyJ" || e.code === "Space")
            input.attackQueued = true;
        if (e.code === "KeyK")
            input.jumpQueued = true;
        input.keys.add(e.code);
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code))
            e.preventDefault();
    });
    window.addEventListener("keyup", (e) => input.keys.delete(e.code));
    // Joystick cảm ứng (pointer events: chuột + touch đều dùng được).
    const joy = $("joystick");
    const stick = $("stick");
    const RADIUS = 44; // px — biên độ tối đa của núm
    let joyPointer = null;
    const updateStick = (clientX, clientY) => {
        const rect = joy.getBoundingClientRect();
        let dx = clientX - (rect.left + rect.width / 2);
        let dy = clientY - (rect.top + rect.height / 2);
        const len = Math.hypot(dx, dy);
        if (len > RADIUS) {
            dx = (dx / len) * RADIUS;
            dy = (dy / len) * RADIUS;
        }
        stick.style.transform = `translate(${dx}px, ${dy}px)`;
        input.joyX = dx / RADIUS;
        input.joyY = -dy / RADIUS; // kéo lên = tiến
    };
    joy.addEventListener("pointerdown", (e) => {
        joyPointer = e.pointerId;
        joy.setPointerCapture(e.pointerId);
        updateStick(e.clientX, e.clientY);
    });
    joy.addEventListener("pointermove", (e) => {
        if (e.pointerId === joyPointer)
            updateStick(e.clientX, e.clientY);
    });
    const endJoy = (e) => {
        if (e.pointerId !== joyPointer)
            return;
        joyPointer = null;
        input.joyX = 0;
        input.joyY = 0;
        stick.style.transform = "translate(0px, 0px)";
    };
    joy.addEventListener("pointerup", endJoy);
    joy.addEventListener("pointercancel", endJoy);
    joy.addEventListener("contextmenu", (e) => e.preventDefault());
    $("btn-attack").addEventListener("pointerdown", (e) => { e.preventDefault(); input.attackQueued = true; });
    $("btn-jump").addEventListener("pointerdown", (e) => { e.preventDefault(); input.jumpQueued = true; });
    // Kéo trên canvas (vùng không phải joystick/nút) để xoay camera quanh nhân vật.
    const canvas = $("game-canvas");
    let orbitPointer = null;
    let lastX = 0;
    let lastY = 0;
    canvas.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse" && e.button !== 0)
            return;
        orbitPointer = e.pointerId;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
        if (e.pointerId !== orbitPointer)
            return;
        orbit.yaw -= (e.clientX - lastX) * 0.005;
        orbit.pitch = Math.min(1.05, Math.max(0.06, orbit.pitch + (e.clientY - lastY) * 0.005));
        lastX = e.clientX;
        lastY = e.clientY;
    });
    const endOrbit = (e) => {
        if (e.pointerId === orbitPointer)
            orbitPointer = null;
    };
    canvas.addEventListener("pointerup", endOrbit);
    canvas.addEventListener("pointercancel", endOrbit);
}
// ===========================================================================
// Texture procedural (vẽ bằng canvas 2D, không cần file ảnh)
// ===========================================================================
function makeCanvas(w, h, draw) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx)
        throw new Error("Không tạo được canvas 2D");
    draw(ctx);
    return c;
}
function canvasTexture(engine, canvas) {
    const tex = new Texture2D(engine, canvas.width, canvas.height, TextureFormat.R8G8B8A8, true, true);
    tex.setImageSource(canvas);
    // BẮT BUỘC: setImageSource chỉ nạp mip 0 — không gọi generateMipmaps() thì
    // các mip dưới đen thui, mặt đất/trúc/đá ở xa (minify) sẽ đen kịt (lỗi đã gặp ở v2).
    tex.generateMipmaps();
    tex.wrapModeU = TextureWrapMode.Repeat;
    tex.wrapModeV = TextureWrapMode.Repeat;
    tex.filterMode = TextureFilterMode.Trilinear;
    return tex;
}
/** Cỏ: nền xanh lá + đốm đậm/nhạt + vài cọng cỏ, tile được. */
function grassTexture(engine) {
    const canvas = makeCanvas(256, 256, (ctx) => {
        ctx.fillStyle = "#4d7a38";
        ctx.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 2600; i++) {
            const g = 90 + Math.random() * 70;
            ctx.fillStyle = `rgba(${40 + Math.random() * 40}, ${g}, ${30 + Math.random() * 30}, 0.55)`;
            ctx.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 3, 2 + Math.random() * 3);
        }
        // Vài cọng cỏ đậm.
        ctx.strokeStyle = "rgba(30, 70, 25, 0.8)";
        ctx.lineWidth = 1;
        for (let i = 0; i < 260; i++) {
            const x = Math.random() * 256;
            const y = Math.random() * 256;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + (Math.random() - 0.5) * 4, y - 4 - Math.random() * 5);
            ctx.stroke();
        }
    });
    return canvasTexture(engine, canvas);
}
/** Thân trúc: nền xanh dọc + vạch đốt ngang + vệt sáng dọc. */
function bambooTexture(engine) {
    const canvas = makeCanvas(128, 256, (ctx) => {
        const grad = ctx.createLinearGradient(0, 0, 128, 0);
        grad.addColorStop(0, "#2e6b24");
        grad.addColorStop(0.45, "#57a047");
        grad.addColorStop(0.55, "#6fbc5d");
        grad.addColorStop(1, "#2e6b24");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 128, 256);
        // Đốt trúc: vạch ngang đậm mỗi 64px.
        ctx.fillStyle = "rgba(20, 55, 18, 0.85)";
        for (let y = 0; y < 256; y += 64)
            ctx.fillRect(0, y, 128, 5);
        ctx.fillStyle = "rgba(190, 230, 170, 0.35)";
        for (let y = 0; y < 256; y += 64)
            ctx.fillRect(0, y + 5, 128, 2);
    });
    return canvasTexture(engine, canvas);
}
/** Đá: xám noise. */
function stoneTexture(engine) {
    const canvas = makeCanvas(128, 128, (ctx) => {
        ctx.fillStyle = "#8a8d90";
        ctx.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 1200; i++) {
            const v = 100 + Math.random() * 80;
            ctx.fillStyle = `rgba(${v}, ${v}, ${v + 6}, 0.5)`;
            ctx.fillRect(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 3, 2 + Math.random() * 3);
        }
    });
    return canvasTexture(engine, canvas);
}
/** Cubemap môi trường procedural cho IBL (specular): trời xanh trên, đất dưới. */
function envCubeTexture(engine) {
    const size = 64;
    const cube = new TextureCube(engine, size, TextureFormat.R8G8B8A8, false, true);
    const side = makeCanvas(size, size, (ctx) => {
        const grad = ctx.createLinearGradient(0, 0, 0, size);
        grad.addColorStop(0, "#8fb8e8"); // trời
        grad.addColorStop(0.45, "#cfe0ee"); // haze chân trời
        grad.addColorStop(0.62, "#7a9a58"); // cây xa
        grad.addColorStop(1, "#3d4c2c"); // đất
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
    });
    const top = makeCanvas(size, size, (ctx) => {
        const grad = ctx.createLinearGradient(0, 0, 0, size);
        grad.addColorStop(0, "#6ea8e0");
        grad.addColorStop(1, "#a8c8ea");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
    });
    const bottom = makeCanvas(size, size, (ctx) => {
        ctx.fillStyle = "#33402a";
        ctx.fillRect(0, 0, size, size);
    });
    cube.setImageSource(TextureCubeFace.PositiveX, side);
    cube.setImageSource(TextureCubeFace.NegativeX, side);
    cube.setImageSource(TextureCubeFace.PositiveY, top);
    cube.setImageSource(TextureCubeFace.NegativeY, bottom);
    cube.setImageSource(TextureCubeFace.PositiveZ, side);
    cube.setImageSource(TextureCubeFace.NegativeZ, side);
    return cube;
}
// ===========================================================================
// Vật liệu PBR / mesh phụ trợ
// ===========================================================================
function pbrMat(engine, r, g, b, roughness, metallic = 0, tex, tileX = 1, tileY = 1) {
    const mat = new PBRMaterial(engine);
    mat.baseColor = new Color(r, g, b, 1);
    mat.roughness = roughness;
    mat.metallic = metallic;
    if (tex) {
        mat.baseTexture = tex;
        mat.tilingOffset = new Vector4(tileX, tileY, 0, 0);
    }
    return mat;
}
function glowMat(engine, r, g, b) {
    const mat = new PBRMaterial(engine);
    mat.baseColor = new Color(r * 0.25, g * 0.25, b * 0.25, 1);
    mat.emissiveColor = new Color(r, g, b, 1);
    mat.roughness = 0.4;
    mat.metallic = 0;
    return mat;
}
function addMesh(parent, name, mesh, mat, castShadow = true, receiveShadow = true) {
    const e = parent.createChild(name);
    const r = e.addComponent(MeshRenderer);
    r.mesh = mesh;
    r.setMaterial(mat);
    r.castShadows = castShadow;
    r.receiveShadows = receiveShadow;
    return r;
}
const game = {
    engine: null, scene: null, player: null, cameraEntity: null, camera: null,
    enemies: [], score: 0, yaw: 0, velY: 0, grounded: true,
    lastAttackAt: -10, spinUntil: -1, time: 0, walkPhase: 0, moveBlend: 0,
    frames: 0, fpsTimerMs: 0, hpScale: 1, online: null,
};
const ARENA_RADIUS = 26;
const PLAYER_SPEED = 5.5;
const ATTACK_RANGE = 2.6;
const ATTACK_COOLDOWN = 0.45;
function randomArenaPos(radius = 12, minR = 3) {
    const a = Math.random() * Math.PI * 2;
    const r = minR + Math.random() * (radius - minR);
    return new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
}
// ===========================================================================
// Online hook — WebSocket tự viết (Galacean KHÔNG có netcode sẵn)
// ===========================================================================
class OnlineHook {
    constructor(engine, scene) {
        this.engine = engine;
        this.scene = scene;
        this.ws = null;
        this.ghosts = new Map();
        this.lastSent = 0;
        this.ownId = null;
    }
    /** Id của mình do server cấp (null khi offline / chưa nhận welcome). */
    get id() { return this.ownId; }
    /** Số bóng người khác đang hiện — dùng cho kiểm thử headless. */
    ghostCount() { return this.ghosts.size; }
    /** Vị trí bóng của người khác — dùng cho kiểm thử headless. */
    ghostPos(id) {
        const g = this.ghosts.get(id);
        if (!g)
            return null;
        const p = g.transform.position;
        return { x: p.x, z: p.z };
    }
    ghostIds() { return [...this.ghosts.keys()]; }
    /** Tạo (nếu chưa có) hoặc lấy bóng xanh của 1 người chơi khác. */
    ensureGhost(id, x, z) {
        let ghost = this.ghosts.get(id);
        if (!ghost) {
            ghost = this.scene.createRootEntity(`Ghost:${id}`);
            addMesh(ghost, "body", PrimitiveMesh.createSphere(this.engine, 0.45, 16), pbrMat(this.engine, 0.2, 0.5, 1, 0.5), false, false);
            ghost.transform.setPosition(x, 0.9, z);
            this.ghosts.set(id, ghost);
        }
        ghost.transform.setPosition(x, 0.9, z);
        return ghost;
    }
    /** Xóa bóng khi người chơi rời phòng (leave / vắng mặt trong snapshot). */
    removeGhost(id) {
        const ghost = this.ghosts.get(id);
        if (!ghost)
            return;
        this.ghosts.delete(id);
        ghost.isActive = false;
        try {
            ghost.destroy();
        }
        catch { /* entity đã hủy rồi thì thôi */ }
    }
    connect(url) {
        try {
            this.ws = new WebSocket(url);
        }
        catch (e) {
            console.warn("[Online] Không tạo được WebSocket:", e);
            return;
        }
        this.ws.onopen = () => setStatus("● Online", true);
        this.ws.onclose = () => setStatus("● Offline — chơi đơn", false);
        this.ws.onerror = () => setStatus("● Offline — chơi đơn", false);
        // Port bị trình duyệt chặn (vd: 9 là unsafe port -> ERR_UNSAFE_PORT) có
        // thể fail rất nhanh, trước cả khi handler gắn xong — kiểm tra ngay.
        if (this.ws.readyState === WebSocket.CLOSED) {
            setStatus("● Offline — chơi đơn", false);
        }
        // Watchdog: 5s mà chưa mở được thì chắc chắn server chết / bị chặn —
        // không để HUD kẹt mãi ở "Đang nối online…".
        window.setTimeout(() => {
            if (this.ws && this.ws.readyState !== WebSocket.OPEN) {
                setStatus("● Offline — chơi đơn", false);
            }
        }, 5000);
        this.ws.onmessage = (ev) => {
            try {
                const data = JSON.parse(String(ev.data));
                switch (data.type) {
                    case "welcome":
                        // Server cấp id cho mình — từ giờ bỏ qua mọi message mang id này.
                        if (typeof data.id === "string")
                            this.ownId = data.id;
                        break;
                    case "snapshot": {
                        // Danh sách đầy đủ người chơi: cập nhật bóng, xóa bóng vắng mặt.
                        if (!Array.isArray(data.players))
                            break;
                        const seen = new Set();
                        for (const p of data.players) {
                            if (typeof p.id !== "string" || p.id === this.ownId)
                                continue;
                            seen.add(p.id);
                            this.ensureGhost(p.id, Number(p.x) || 0, Number(p.z) || 0);
                        }
                        for (const id of [...this.ghosts.keys()]) {
                            if (!seen.has(id))
                                this.removeGhost(id);
                        }
                        break;
                    }
                    case "move": {
                        if (typeof data.id !== "string" || data.id === this.ownId)
                            break;
                        this.ensureGhost(data.id, Number(data.x) || 0, Number(data.z) || 0);
                        break;
                    }
                    case "leave":
                        if (typeof data.id === "string")
                            this.removeGhost(data.id);
                        break;
                    case "attack": {
                        // Người khác chém: bóng nhấp to lên 0,2s cho thấy được.
                        if (typeof data.id !== "string" || data.id === this.ownId)
                            break;
                        const ghost = this.ghosts.get(data.id);
                        if (!ghost)
                            break;
                        ghost.transform.setScale(1.3, 1.3, 1.3);
                        window.setTimeout(() => { try {
                            ghost.transform.setScale(1, 1, 1);
                        }
                        catch { /* đã xóa */ } }, 200);
                        break;
                    }
                    case "chat":
                        if (typeof data.id === "string" && typeof data.text === "string") {
                            showChat(data.id, data.text);
                        }
                        break;
                    default:
                        // Message lạ -> bỏ qua, không crash game.
                        break;
                }
            }
            catch {
                /* message không phải JSON hợp lệ -> bỏ qua, không crash game */
            }
        };
    }
    /** Gửi vị trí, tối đa 10 lần/giây. */
    sendMove(x, z, yaw, now) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN)
            return;
        if (now - this.lastSent < 0.1)
            return;
        this.lastSent = now;
        try {
            this.ws.send(JSON.stringify({ type: "move", x: +x.toFixed(2), z: +z.toFixed(2), yaw: +yaw.toFixed(2) }));
        }
        catch {
            /* gửi lỗi -> bỏ qua, game vẫn chạy offline */
        }
    }
    /** Báo cho người khác biết mình vừa chém (server broadcast lại). */
    sendAttack() {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN)
            return;
        try {
            this.ws.send(JSON.stringify({ type: "attack" }));
        }
        catch { /* bỏ qua */ }
    }
}
// ===========================================================================
// Dựng scene
// ===========================================================================
function buildPlayer(engine, parent) {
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
function makeEnemyBar(isFox) {
    const bar = document.createElement("div");
    bar.className = "hpbar";
    const fill = document.createElement("div");
    fill.className = isFox ? "hpfill boss" : "hpfill";
    bar.appendChild(fill);
    bar.style.display = "none";
    hpLayer.appendChild(bar);
    return { bar, fill };
}
function spawnEnemy(engine, scene, index) {
    const entity = scene.createRootEntity(`Enemy${index}`);
    const mat = pbrMat(engine, 0.85, 0.2, 0.2, 0.6);
    const body = addMesh(entity, "Body", PrimitiveMesh.createSphere(engine, 0.6, 16), mat);
    body.entity.transform.setPosition(0, 0.6, 0);
    const head = addMesh(entity, "Head", PrimitiveMesh.createCuboid(engine, 0.5, 0.4, 0.5), pbrMat(engine, 0.4, 0.05, 0.05, 0.7));
    head.entity.transform.setPosition(0, 1.35, 0);
    // Con đầu tiên đứng ngay trước mặt player để người chơi thấy mục tiêu ngay.
    const pos = index === 0 ? new Vector3(2, 0, 5) : randomArenaPos(12, 4);
    entity.transform.setPosition(pos.x, 0, pos.z);
    const { bar, fill } = makeEnemyBar(false);
    return {
        entity, mat, baseColor: new Color(0.85, 0.2, 0.2, 1), hp: 2, maxHp: 2, alive: true,
        respawnAt: 0, target: randomArenaPos(12, 4), retargetAt: 4, flashUntil: -1,
        isFox: false, barEl: bar, barFillEl: fill,
    };
}
/** Boss dự phòng khi không nạp được Fox GLB: dummy đỏ to hơn, 4 HP. */
function spawnBossDummy(engine, scene) {
    const entity = scene.createRootEntity("BossDummy");
    const mat = pbrMat(engine, 0.7, 0.08, 0.1, 0.55);
    const body = addMesh(entity, "Body", PrimitiveMesh.createSphere(engine, 0.95, 16), mat);
    body.entity.transform.setPosition(0, 0.95, 0);
    const head = addMesh(entity, "Head", PrimitiveMesh.createCuboid(engine, 0.7, 0.5, 0.7), pbrMat(engine, 0.25, 0.02, 0.02, 0.7));
    head.entity.transform.setPosition(0, 2.0, 0);
    const pos = randomArenaPos(12, 5);
    entity.transform.setPosition(pos.x, 0, pos.z);
    const { bar, fill } = makeEnemyBar(true);
    return {
        entity, mat, baseColor: new Color(0.7, 0.08, 0.1, 1), hp: 4, maxHp: 4, alive: true,
        respawnAt: 0, target: randomArenaPos(12, 4), retargetAt: 4, flashUntil: -1,
        isFox: false, barEl: bar, barFillEl: fill,
    };
}
/** Thử nạp cáo thật (Fox.glb Khronos) làm boss; lỗi thì dùng boss dummy. */
async function tryLoadFoxBoss(engine, scene) {
    try {
        const res = (await engine.resourceManager.load({ url: "assets/Fox.glb", type: AssetType.GLTF }));
        const root = res.defaultSceneRoot;
        root.name = "FoxBoss";
        // Fox.glb Khronos viết theo đơn vị cm (mesh dài ~155 đơn vị ≈ 1,55 m) —
        // scale 0.01 mới đúng kích thước thật; scale 1.6 sẽ ra con cáo dài 248 m
        // (xương văng tới ~100 m, mesh vô hình). 0.01 → cáo dài 1,55 m, cao 0,79 m.
        root.transform.setScale(0.01, 0.01, 0.01);
        const pos = randomArenaPos(12, 5);
        root.transform.setPosition(pos.x, 0, pos.z);
        scene.addRootEntity(root);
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
            }
            catch {
                try {
                    animator.play("Walk");
                }
                catch { /* chạy clip mặc định */ }
            }
        }
        const { bar, fill } = makeEnemyBar(true);
        game.enemies.push({
            entity: root, mat: null, baseColor: null, hp: 4, maxHp: 4, alive: true,
            respawnAt: 0, target: randomArenaPos(12, 4), retargetAt: 4, flashUntil: -1,
            isFox: true, barEl: bar, barFillEl: fill,
        });
        console.log("[Fox] Đã nạp GLB thật, animation:", res.animations?.map((c) => c.name).join(", "));
    }
    catch (e) {
        console.warn("[Fox] Không nạp được GLB thật, dùng boss dummy:", e);
        game.enemies.push(spawnBossDummy(engine, scene));
    }
}
/** Dựng cảnh procedural: đất cỏ texture, trúc, đá, núi xa, đá lớn, trời, sương. */
function buildProceduralWorld(engine, scene) {
    const root = scene.createRootEntity("World");
    const grassTex = grassTexture(engine);
    const bambooTex = bambooTexture(engine);
    const stoneTex = stoneTexture(engine);
    // Đất cỏ — texture repeat 10x10.
    // LƯU Ý: Galacean createPlane() đã nằm ngang sẵn (mặt XZ, pháp tuyến +Y),
    // KHÁC Three.js PlaneGeometry (mặt XY) — KHÔNG xoay -90° X, nếu không đất
    // thành bức tường dọc chắn hết khung hình (lỗi đã gặp ở v1+v2).
    addMesh(root, "Ground", PrimitiveMesh.createPlane(engine, 60, 60), pbrMat(engine, 1, 1, 1, 0.95, 0, grassTex, 10, 10), false, true);
    // Trúc — 12 cây, 3 biến thể màu + texture thân.
    const bambooTints = [
        new Color(1, 1, 1, 1),
        new Color(0.85, 1, 0.85, 1),
        new Color(1, 0.95, 0.75, 1),
    ];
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
function walkEntities(entity, fn) {
    fn(entity);
    for (const child of entity.children)
        walkEntities(child, fn);
}
function sceneHasCamera(scene) {
    let found = null;
    for (const root of scene.rootEntities) {
        walkEntities(root, (e) => {
            if (!found && e.getComponent(Camera))
                found = e;
        });
        if (found)
            break;
    }
    return found;
}
/** Đảm bảo scene (dù procedural hay Editor) luôn có đủ ánh sáng, camera, player, địch. */
function ensureGameplay(engine, scene, procedural) {
    // Bầu trời gradient + sương nhẹ (chỉ set khi là scene procedural).
    if (procedural) {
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
        scene.fogStart = 30;
        scene.fogEnd = 75;
        buildProceduralWorld(engine, scene);
    }
    // Bóng đổ: bật ở scene + mặt trời dùng bóng mềm SoftHigh.
    scene.castShadows = true;
    scene.shadowResolution = ShadowResolution.High;
    scene.shadowDistance = 60;
    scene.shadowCascades = ShadowCascadesMode.NoCascades;
    // Ánh sáng mặt trời + IBL môi trường procedural.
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
    // Player: dùng entity "Player" của Editor nếu có, không thì dựng mới (v2).
    let player = findEntityInScene(scene, "Player");
    let parts;
    if (!player) {
        parts = buildPlayer(engine, scene.createRootEntity("Actors"));
    }
    else {
        // Editor scene đã có Player: dùng tạm bộ phận v1 (không có tay/chân riêng).
        // Gắn vòng chém nếu chưa có.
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
        const dummy = player.createChild("RigDummy");
        parts = {
            entity: player, rig: dummy, armL: dummy, armR: dummy,
            legL: dummy, legR: dummy, slash, slashRing,
        };
    }
    game.player = parts;
    parts.entity.transform.setPosition(0, 0, 0);
    // Camera: dùng camera của Editor nếu có, không thì tạo camera orbit.
    let camEntity = sceneHasCamera(scene);
    let cam;
    if (!camEntity) {
        camEntity = scene.createRootEntity("MainCamera");
        cam = camEntity.addComponent(Camera);
        cam.fieldOfView = 55;
        cam.nearClipPlane = 0.1;
        cam.farClipPlane = 200;
    }
    else {
        const foundCam = camEntity.getComponent(Camera);
        if (!foundCam)
            throw new Error("Scene Editor có entity camera nhưng không có component Camera");
        cam = foundCam;
    }
    game.cameraEntity = camEntity;
    game.camera = cam;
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
    // Địch: luôn spawn 3 con nếu scene chưa có Enemy* (boss cáo nạp riêng, async).
    const hasEnemy = !!findEntityInScene(scene, "Enemy0");
    if (!hasEnemy) {
        for (let i = 0; i < 3; i++)
            game.enemies.push(spawnEnemy(engine, scene, i));
    }
}
// ===========================================================================
// Vòng lặp game (chạy qua Script của Galacean)
// ===========================================================================
function lerpAngle(a, b, t) {
    let d = b - a;
    while (d > Math.PI)
        d -= Math.PI * 2;
    while (d < -Math.PI)
        d += Math.PI * 2;
    return a + d * t;
}
class GameController extends Script {
    onUpdate(deltaTime) {
        updateGame(Math.min(deltaTime, 0.05));
    }
}
const tmpScreen = new Vector3();
const tmpPoint = new Vector3();
function updateEnemyBars() {
    const cam = game.camera;
    const camEntity = game.cameraEntity;
    if (!cam || !camEntity)
        return;
    const camPos = camEntity.transform.position;
    const fwd = camEntity.transform.worldForward;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (const e of game.enemies) {
        if (!e.barEl || !e.barFillEl)
            continue;
        if (!e.alive) {
            e.barEl.style.display = "none";
            continue;
        }
        const ep = e.entity.transform.position;
        // Điểm trên đầu quái để đặt thanh HP (cáo cao 0,79 m → thanh ở 1,3 m).
        tmpPoint.set(ep.x, ep.y + (e.isFox ? 1.3 : 2.0), ep.z);
        // Ẩn khi quái ở sau lưng camera.
        const dx = ep.x - camPos.x, dy = ep.y - camPos.y, dz = ep.z - camPos.z;
        if (dx * fwd.x + dy * fwd.y + dz * fwd.z <= 0) {
            e.barEl.style.display = "none";
            continue;
        }
        cam.worldToScreenPoint(tmpPoint, tmpScreen);
        const sx = tmpScreen.x / game.hpScale;
        const sy = tmpScreen.y / game.hpScale;
        if (sx < -60 || sx > vw + 60 || sy < -20 || sy > vh + 20) {
            e.barEl.style.display = "none";
            continue;
        }
        e.barEl.style.display = "block";
        e.barEl.style.left = `${sx - 28}px`;
        e.barEl.style.top = `${sy}px`;
        e.barFillEl.style.width = `${Math.max(0, (e.hp / e.maxHp) * 100)}%`;
    }
}
function updateGame(dt) {
    const parts = game.player;
    const camEntity = game.cameraEntity;
    if (!parts || !camEntity)
        return;
    const player = parts.entity;
    game.time += dt;
    // --- Di chuyển: WASD/mũi tên + joystick, THEO HƯỚNG CAMERA (orbit) ---
    // (v1 dùng hướng mặt player nên D/A bị ngược màn hình — v2 đã sửa.)
    let ix = (input.keys.has("KeyD") || input.keys.has("ArrowRight") ? 1 : 0)
        - (input.keys.has("KeyA") || input.keys.has("ArrowLeft") ? 1 : 0) + input.joyX;
    let iz = (input.keys.has("KeyW") || input.keys.has("ArrowUp") ? 1 : 0)
        - (input.keys.has("KeyS") || input.keys.has("ArrowDown") ? 1 : 0) + input.joyY;
    const len = Math.hypot(ix, iz);
    if (len > 1) {
        ix /= len;
        iz /= len;
    }
    const sy = Math.sin(orbit.yaw), cy = Math.cos(orbit.yaw);
    const fx = sy, fz = cy; // hướng camera -> player (W = xa camera)
    const rx = -cy, rz = sy; // phải màn hình (D = phải màn hình)
    const mx = fx * iz + rx * ix;
    const mz = fz * iz + rz * ix;
    const pos = player.transform.position;
    pos.x += mx * PLAYER_SPEED * dt;
    pos.z += mz * PLAYER_SPEED * dt;
    // Giới hạn trong sân
    const dist = Math.hypot(pos.x, pos.z);
    if (dist > ARENA_RADIUS) {
        pos.x *= ARENA_RADIUS / dist;
        pos.z *= ARENA_RADIUS / dist;
    }
    // Xoay mặt theo hướng di chuyển
    const moving = Math.hypot(mx, mz) > 0.1;
    if (moving) {
        game.yaw = lerpAngle(game.yaw, Math.atan2(mx, mz), Math.min(1, dt * 12));
    }
    // --- Nhảy: vật lý đơn giản ---
    if (input.jumpQueued) {
        input.jumpQueued = false;
        if (game.grounded) {
            game.velY = 7.5;
            game.grounded = false;
        }
    }
    if (!game.grounded) {
        game.velY -= 22 * dt;
        pos.y += game.velY * dt;
        if (pos.y <= 0) {
            pos.y = 0;
            game.velY = 0;
            game.grounded = true;
        }
    }
    player.transform.position = pos;
    // --- Chém: xoay 360° + vòng chém + vòng torus nở ra + trừ máu địch trong tầm ---
    if (input.attackQueued) {
        input.attackQueued = false;
        if (game.time - game.lastAttackAt >= ATTACK_COOLDOWN) {
            game.lastAttackAt = game.time;
            game.spinUntil = game.time + 0.35;
            parts.slash.isActive = true;
            parts.slashRing.isActive = true;
            game.online?.sendAttack(); // báo người khác thấy mình chém
            for (const e of game.enemies) {
                if (!e.alive)
                    continue;
                const ep = e.entity.transform.position;
                if (Math.hypot(ep.x - pos.x, ep.z - pos.z) <= ATTACK_RANGE) {
                    e.hp -= 1;
                    if (e.mat && e.baseColor) {
                        e.mat.baseColor = new Color(1, 1, 1, 1); // nhấp trắng khi trúng
                        e.flashUntil = game.time + 0.15;
                    }
                    if (e.hp <= 0) {
                        e.alive = false;
                        e.entity.isActive = false;
                        e.respawnAt = game.time + 3;
                        game.score += e.isFox ? 3 : 1;
                        scoreEl.textContent = String(game.score);
                    }
                }
            }
        }
    }
    const spinning = game.time < game.spinUntil;
    parts.slash.isActive = spinning;
    parts.slashRing.isActive = spinning;
    if (spinning) {
        const t = (game.time - game.lastAttackAt) / 0.35;
        const s = 0.6 + t * 0.9;
        parts.slashRing.transform.setScale(s, s, s);
    }
    const yawDeg = (game.yaw * 180) / Math.PI + (spinning ? ((game.time - game.lastAttackAt) / 0.35) * 360 : 0);
    player.transform.setRotation(0, yawDeg, 0);
    // --- Tay/chân vung + nghiêng người khi đi, thở idle khi đứng ---
    game.moveBlend += ((moving ? 1 : 0) - game.moveBlend) * Math.min(1, dt * 8);
    if (moving)
        game.walkPhase += dt * 11;
    const sw = Math.sin(game.walkPhase) * game.moveBlend;
    parts.armL.transform.rotation.x = 32 * sw;
    parts.armR.transform.rotation.x = -32 * sw;
    parts.legL.transform.rotation.x = -38 * sw;
    parts.legR.transform.rotation.x = 38 * sw;
    parts.rig.transform.rotation.x = 6 * game.moveBlend;
    const breathe = Math.sin(game.time * 2.2) * 0.02 * (1 - game.moveBlend);
    parts.rig.transform.scale.set(1, 1 + breathe, 1);
    // --- Địch: lang thang chậm, hồi sinh sau 3s ---
    for (const e of game.enemies) {
        if (!e.alive) {
            if (game.time >= e.respawnAt) {
                const p = randomArenaPos(12, 4);
                e.entity.transform.setPosition(p.x, 0, p.z);
                e.hp = e.maxHp;
                e.alive = true;
                e.entity.isActive = true;
                if (e.mat && e.baseColor)
                    e.mat.baseColor = e.baseColor;
            }
            continue;
        }
        if (e.mat && e.baseColor && game.time > e.flashUntil && e.flashUntil > 0) {
            e.mat.baseColor = e.baseColor;
            e.flashUntil = -1;
        }
        const ep = e.entity.transform.position;
        const dx = e.target.x - ep.x, dz = e.target.z - ep.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.5 || game.time > e.retargetAt) {
            e.target = randomArenaPos(12, 4);
            e.retargetAt = game.time + 4;
        }
        else {
            ep.x += (dx / d) * 0.9 * dt;
            ep.z += (dz / d) * 0.9 * dt;
            e.entity.transform.position = ep;
            if (e.isFox)
                e.entity.transform.setRotation(0, (Math.atan2(dx, dz) * 180) / Math.PI, 0);
        }
    }
    // --- Camera orbit: lerp mượt tới vị trí sau lưng theo góc kéo ---
    const cp = Math.cos(orbit.pitch), sp = Math.sin(orbit.pitch);
    const wantX = pos.x - Math.sin(orbit.yaw) * cp * orbit.dist;
    const wantY = pos.y + 1.2 + sp * orbit.dist;
    const wantZ = pos.z - Math.cos(orbit.yaw) * cp * orbit.dist;
    const camPos = camEntity.transform.position;
    const k = 1 - Math.exp(-10 * dt);
    camPos.x += (wantX - camPos.x) * k;
    camPos.y += (wantY - camPos.y) * k;
    camPos.z += (wantZ - camPos.z) * k;
    camEntity.transform.position = camPos;
    camEntity.transform.lookAt(new Vector3(pos.x, pos.y + 1.7, pos.z));
    // --- Thanh HP nổi + FPS THẬT (performance.now, không dùng game-time) ---
    updateEnemyBars();
    const nowMs = performance.now();
    if (!game.fpsTimerMs)
        game.fpsTimerMs = nowMs;
    game.frames += 1;
    if (nowMs - game.fpsTimerMs >= 500) {
        fpsEl.textContent = String(Math.round((game.frames * 1000) / (nowMs - game.fpsTimerMs)));
        game.frames = 0;
        game.fpsTimerMs = nowMs;
    }
    game.online?.sendMove(pos.x, pos.z, game.yaw, game.time);
}
// ===========================================================================
// Khởi động
// ===========================================================================
async function boot() {
    // Galacean loader tự reject thêm 1 promise nội bộ khi nạp scene lỗi, dù code
    // mình đã catch và hiện lỗi ra HUD. Chặn đúng rejection đó để nó không hiện
    // thành pageerror; các lỗi khác vẫn báo bình thường.
    window.addEventListener("unhandledrejection", (e) => {
        const msg = e.reason instanceof Error ? e.reason.message : String(e.reason);
        if (msg.includes("Request failed from:"))
            e.preventDefault();
    });
    bindInput();
    const params = new URLSearchParams(location.search);
    let engine;
    try {
        engine = await WebGLEngine.create({ canvas: "game-canvas" });
    }
    catch (e) {
        loadingEl.style.display = "none";
        showError(`Không khởi tạo được WebGL: ${e instanceof Error ? e.message : String(e)}. Thử trình duyệt khác (Chrome/Firefox mới).`);
        return;
    }
    engine.canvas.resizeByClientSize();
    const updateHpScale = () => {
        const c = $("game-canvas");
        game.hpScale = c.width > 0 && c.clientWidth > 0 ? c.width / c.clientWidth : 1;
    };
    window.addEventListener("resize", () => {
        engine.canvas.resizeByClientSize();
        updateHpScale();
    });
    game.engine = engine;
    let scene = engine.sceneManager.activeScene;
    let procedural = true;
    const sceneUrl = params.get("scene");
    if (sceneUrl) {
        try {
            scene = await loadEditorScene(engine, sceneUrl);
            procedural = false;
            setStatus("● Offline — chơi đơn (scene Editor)", false);
        }
        catch (e) {
            showError(`Không nạp được scene Editor (${sceneUrl}): ${e instanceof Error ? e.message : String(e)} — dùng scene mặc định.`);
        }
    }
    game.scene = scene;
    ensureGameplay(engine, scene, procedural);
    updateHpScale();
    // Móc online: ?ws=wss://... — không có thì chơi offline, không chặn game.
    const wsUrl = params.get("ws");
    if (wsUrl) {
        const hook = new OnlineHook(engine, scene);
        game.online = hook;
        setStatus("● Đang nối online…", false);
        hook.connect(wsUrl);
    }
    else {
        setStatus("● Offline — chơi đơn", false);
    }
    // Gắn vòng lặp game vào entity gốc qua Script của Galacean.
    scene.createRootEntity("GameController").addComponent(GameController);
    engine.run();
    loadingEl.style.display = "none";
    // Boss cáo GLB (async, không chặn game — lỗi thì dùng boss dummy).
    void tryLoadFoxBoss(engine, scene);
    // Hook cho kiểm thử headless (không ảnh hưởng gameplay).
    window.__game = { game, input, orbit };
}
boot().catch((e) => {
    loadingEl.style.display = "none";
    showError(`Lỗi khởi động: ${e instanceof Error ? e.message : String(e)}`);
});
