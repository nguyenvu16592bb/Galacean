/**
 * SlashEffect.ts — Hiệu ứng chém: đĩa sáng + vòng torus nở ra.
 * ---------------------------------------------------------------------------
 * Script Editor: gắn vào entity Player (cùng với PlayerController).
 * PlayerController gọi play() khi chém; script này tự ẩn hiệu ứng sau 0.35s.
 * Trong Editor, kéo thả script này vào entity Player — không cần chỉnh gì.
 */
import { Script } from "@galacean/engine";
import { ctx } from "../engine/GameContext.js";
import { CONFIG } from "../config.js";
export default class SlashEffect extends Script {
    constructor() {
        super(...arguments);
        this.slash = null;
        this.ring = null;
        this.startedAt = -1;
    }
    /** Gắn 2 entity hiệu ứng (đĩa + vòng) — gọi 1 lần khi setup. */
    init(slash, ring) {
        this.slash = slash;
        this.ring = ring;
    }
    /** Hiện hiệu ứng chém tại thời điểm game hiện tại. */
    play(now) {
        if (!this.slash || !this.ring)
            return;
        this.startedAt = now;
        this.slash.isActive = true;
        this.ring.isActive = true;
    }
    onUpdate() {
        if (this.startedAt < 0 || !this.slash || !this.ring)
            return;
        const t = (ctx.time - this.startedAt) / CONFIG.SLASH_DURATION;
        if (t >= 1) {
            this.slash.isActive = false;
            this.ring.isActive = false;
            this.startedAt = -1;
            return;
        }
        // Vòng torus nở ra trong lúc chém: 0.6 → 1.5 lần.
        const s = 0.6 + t * 0.9;
        this.ring.transform.setScale(s, s, s);
    }
}
