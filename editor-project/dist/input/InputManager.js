/**
 * InputManager.ts — Bàn phím + joystick cảm ứng + nút bấm + kéo xoay camera.
 * ---------------------------------------------------------------------------
 * Singleton `input` + `orbit`: các script (PlayerController, CameraFollow)
 * đọc trực tiếp, không cần truyền qua constructor.
 *
 * - WASD / mũi tên: di chuyển (theo hướng camera, xem PlayerController).
 * - J / Space: chém. K: nhảy.
 * - Joystick góc trái dưới (pointer events: chuột + touch đều dùng được).
 * - Nút CHÉM / NHẢY góc phải dưới.
 * - Kéo trên canvas (vùng không phải joystick/nút): xoay camera quanh nhân vật.
 */
import { getEl } from "../ui/Hud.js";
export const input = { keys: new Set(), joyX: 0, joyY: 0, attackQueued: false, jumpQueued: false };
/** Góc orbit của camera (radian): yaw 0 = camera ở phía -Z nhìn về +Z. */
export const orbit = { yaw: 0, pitch: 0.32, dist: 10 };
let bound = false;
/** Gắn tất cả listener 1 lần (gọi ở boot, trước khi tạo engine). */
export function bindInput() {
    if (bound)
        return;
    bound = true;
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
    const joy = getEl("joystick");
    const stick = getEl("stick");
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
    getEl("btn-attack").addEventListener("pointerdown", (e) => {
        e.preventDefault();
        input.attackQueued = true;
    });
    getEl("btn-jump").addEventListener("pointerdown", (e) => {
        e.preventDefault();
        input.jumpQueued = true;
    });
    // Kéo trên canvas (vùng không phải joystick/nút) để xoay camera quanh nhân vật.
    const canvas = getEl("game-canvas");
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
