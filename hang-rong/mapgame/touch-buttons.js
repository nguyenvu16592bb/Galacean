/** mapgame/touch-buttons.js — Nút bấm được bằng ngón thứ hai.
 * Chrome/Android chỉ phát sự kiện click cho ngón chạm ĐẦU TIÊN
 * (primary touch). Đang giữ joystick bằng một ngón, chạm BÁN/menu/
 * chat bằng ngón còn lại thì pointerdown/pointerup vẫn tới nhưng
 * click KHÔNG bao giờ nổ -> nút tưởng như chết (lỗi user báo
 * 2026-12-13). Module này tổng hợp click cho ngón không phải
 * primary khi nhả tay trên cùng một nút, không đụng ngón đầu
 * (click thật của trình duyệt giữ nguyên, không double). */
let installed = false;

export function installTouchButtons() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  window.__touchButtonsInstalled = true;
  const down = new Map(); // pointerId -> {el, x, y, t}
  const btnOf = (target) => {
    const el = target?.closest?.("button, a, [role=button]");
    if (!el || el.disabled) return null;
    // Nút kinh công tự xử lý pointerdown; input/range không phải nút.
    if (el.classList?.contains("qg-btn")) return null;
    return el;
  };
  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || e.isPrimary) return;
    const el = btnOf(e.target);
    if (el) down.set(e.pointerId, { el, x: e.clientX, y: e.clientY, t: performance.now() });
  }, true);
  const finish = (e, fire) => {
    const rec = down.get(e.pointerId);
    if (!rec) return;
    down.delete(e.pointerId);
    if (!fire) return;
    if (performance.now() - rec.t > 2500) return;
    if (Math.hypot(e.clientX - rec.x, e.clientY - rec.y) > 24) return;
    if (btnOf(e.target) !== rec.el || !rec.el.isConnected) return;
    rec.el.click();
  };
  document.addEventListener("pointerup", (e) => finish(e, true), true);
  document.addEventListener("pointercancel", (e) => finish(e, false), true);
}
