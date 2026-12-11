/**
 * OnlineHook.ts — WebSocket tự viết (Galacean KHÔNG có netcode sẵn).
 * ---------------------------------------------------------------------------
 * Giao thức (giữ đúng như bản v2, server Go ở ../galacean-pure-code/server-go):
 *   Client → server: {"type":"move","x","z","yaw"} (tối đa 10/s),
 *                     {"type":"attack"}, {"type":"chat","text"}
 *   Server → client: welcome (cấp id), snapshot (toàn bộ người chơi, 1/s),
 *                     move / attack / chat / leave.
 * Người chơi khác hiện thành bóng xanh (ghost). Không có ?ws= → offline.
 * Mọi message lạ / JSON hỏng đều bị bỏ qua, không crash game.
 */
import { PrimitiveMesh } from "@galacean/engine";
import { CONFIG } from "../config.js";
import { addMesh, pbrMat } from "../engine/Materials.js";
import { hud } from "../ui/Hud.js";
export class OnlineHook {
    constructor(engine, scene) {
        this.engine = engine;
        this.scene = scene;
        this.ws = null;
        this.ghosts = new Map();
        this.lastSent = 0;
        this.ownId = null;
    }
    /** Id của mình do server cấp (null khi offline / chưa nhận welcome). */
    get id() {
        return this.ownId;
    }
    /** Số bóng người khác đang hiện — dùng cho kiểm thử headless. */
    ghostCount() {
        return this.ghosts.size;
    }
    /** Vị trí bóng của người khác — dùng cho kiểm thử headless. */
    ghostPos(id) {
        const g = this.ghosts.get(id);
        if (!g)
            return null;
        const p = g.transform.position;
        return { x: p.x, z: p.z };
    }
    ghostIds() {
        return [...this.ghosts.keys()];
    }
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
        catch {
            /* entity đã hủy rồi thì thôi */
        }
    }
    connect(url) {
        try {
            this.ws = new WebSocket(url);
        }
        catch (e) {
            console.warn("[Online] Không tạo được WebSocket:", e);
            return;
        }
        this.ws.onopen = () => hud.setStatus("● Online", true);
        this.ws.onclose = () => hud.setStatus("● Offline — chơi đơn", false);
        this.ws.onerror = () => hud.setStatus("● Offline — chơi đơn", false);
        // Port bị trình duyệt chặn (vd: 9 là unsafe port -> ERR_UNSAFE_PORT) có
        // thể fail rất nhanh, trước cả khi handler gắn xong — kiểm tra ngay.
        if (this.ws.readyState === WebSocket.CLOSED) {
            hud.setStatus("● Offline — chơi đơn", false);
        }
        // Watchdog: 5s mà chưa mở được thì chắc chắn server chết / bị chặn —
        // không để HUD kẹt mãi ở "Đang nối online…".
        window.setTimeout(() => {
            if (this.ws && this.ws.readyState !== WebSocket.OPEN) {
                hud.setStatus("● Offline — chơi đơn", false);
            }
        }, CONFIG.WS_WATCHDOG_MS);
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
                        window.setTimeout(() => {
                            try {
                                ghost.transform.setScale(1, 1, 1);
                            }
                            catch {
                                /* đã xóa */
                            }
                        }, 200);
                        break;
                    }
                    case "chat":
                        if (typeof data.id === "string" && typeof data.text === "string") {
                            hud.showChat(data.id, data.text);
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
        if (now - this.lastSent < CONFIG.MOVE_SEND_INTERVAL)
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
        catch {
            /* bỏ qua */
        }
    }
}
