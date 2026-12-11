/**
 * Textures.ts — Texture procedural vẽ bằng canvas 2D (không cần file ảnh).
 * ---------------------------------------------------------------------------
 * GIỮ NGUYÊN BUG FIX CỦA V2: setImageSource() chỉ nạp mip 0 — bắt buộc gọi
 * generateMipmaps() sau đó, nếu không các mip dưới đen thui và mặt đất/trúc/
 * đá ở xa (minify) sẽ thành dải đen kịt.
 */
import { Texture2D, TextureCube, TextureCubeFace, TextureFilterMode, TextureFormat, TextureWrapMode, } from "@galacean/engine";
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
    // BẮT BUỘC — xem ghi chú đầu file (lỗi đen kịt ở v2).
    tex.generateMipmaps();
    tex.wrapModeU = TextureWrapMode.Repeat;
    tex.wrapModeV = TextureWrapMode.Repeat;
    tex.filterMode = TextureFilterMode.Trilinear;
    return tex;
}
/** Cỏ: nền xanh lá + đốm đậm/nhạt + vài cọng cỏ, tile được. */
export function grassTexture(engine) {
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
export function bambooTexture(engine) {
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
export function stoneTexture(engine) {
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
export function envCubeTexture(engine) {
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
