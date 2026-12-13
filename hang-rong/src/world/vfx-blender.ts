/**
 * world/vfx-blender.ts — 36 VFX render bằng Blender (Cycles, headless VM),
 * atlas assets/img/vfx-blender-atlas.webp (12x12 ô, 4 frame/hiệu ứng).
 * Lớp sprite DOM chiếu từ tọa độ thế giới, chạy kèm hạt Galacean hiện có;
 * atlas chưa tải/lỗi -> im lặng bỏ qua, effect cũ không mất hình.
 * Tôn trọng cài đặt VFX + trần đồng thời + tự giảm khi đông người/FPS thấp
 * (main gọi setBudget theo quality/crowd như VfxSystem).
 */
import type { VfxKind } from "./vfx-config.js";

export const BLENDER_VFX_IDS = [
  "fire", "ice", "lightning", "wind", "shockwave", "explosion", "smoke",
  "lightbeam", "magic-circle", "aura", "levelup", "money", "heart", "star",
  "bubble", "leaves", "rain", "snow", "rainbow", "poison", "heal", "shield",
  "sword", "punch", "combo-sss", "boss-aoe", "gift", "fireworks", "dust",
  "splash", "electric", "dark", "holy", "vortex", "flower", "pet-spark",
] as const;
export type BlenderVfxId = (typeof BLENDER_VFX_IDS)[number];

/** Ánh xạ hệ effect hiện có -> sprite Blender đi kèm. */
export const VFX_KIND_TO_BLENDER: Partial<Record<VfxKind, BlenderVfxId>> = {
  "hit": "punch", "crit": "star", "combo-a": "sword", "combo-s": "magic-circle",
  "combo-ss": "fireworks", "combo-sss": "combo-sss", "skill": "lightbeam",
  "ultimate": "explosion", "qg-trail": "wind", "dash-trail": "wind",
  "double-jump": "vortex", "land-dust": "dust", "water-splash": "splash",
  "level-up": "levelup", "title": "aura", "aura-burst": "aura",
  "money-fly": "money", "buy": "star", "sell": "money", "gift": "gift",
  "pvp-hit": "punch", "pvp-ko": "dark", "boss-spawn": "boss-aoe",
  "boss-hit": "fire", "boss-die": "fireworks", "vehicle-smoke": "smoke",
  "vehicle-fire": "fire", "heal": "heal", "parry": "shield", "ko": "shockwave",
  "stun": "electric",
};

const ATLAS = "./assets/img/vfx-blender-atlas.webp";

export class BlenderVfxLayer {
  enabled = true;
  private ready = false;
  private failed = false;
  private active = 0;
  private maxActive = 12;
  stats = { played: 0, dropped: 0 };

  constructor() {
    const img = new Image();
    img.onload = () => { this.ready = true; };
    img.onerror = () => { this.failed = true; };
    img.src = ATLAS;
  }
  /** quality 0..2, crowd = số người online: đông/yếu -> giảm trần sprite. */
  setBudget(quality: number, crowd: number): void {
    this.maxActive = quality <= 0 || crowd > 24 ? 4 : quality === 1 || crowd > 12 ? 8 : 12;
  }
  get isReady(): boolean { return this.ready && !this.failed; }
  get activeCount(): number { return this.active; }

  /** Phát sprite tại điểm màn hình (px). Trả false nếu bị ngân sách/tắt/lỗi atlas. */
  play(id: BlenderVfxId, px: number, py: number, power = 1): boolean {
    if (!this.enabled || this.failed || this.active >= this.maxActive) {
      this.stats.dropped++; return false;
    }
    const index = BLENDER_VFX_IDS.indexOf(id);
    if (index < 0) return false;
    const size = Math.round(120 * Math.min(2.2, Math.max(0.7, power)));
    const dur = 620;
    const el = document.createElement("div");
    el.className = "blender-vfx-sprite";
    el.dataset.vfx = id;
    el.style.cssText =
      `position:fixed;left:${px - size / 2}px;top:${py - size / 2}px;` +
      `width:${size}px;height:${size}px;pointer-events:none;z-index:55;` +
      `background-image:url(${ATLAS});background-size:${size * 12}px ${size * 12}px;` +
      "background-repeat:no-repeat;mix-blend-mode:screen;";
    document.body.appendChild(el);
    this.active++; this.stats.played++;
    const t0 = performance.now();
    const step = (now: number): void => {
      const p = Math.min(1, (now - t0) / dur);
      const idx = index * 4 + Math.min(3, Math.floor(p * 4));
      el.style.backgroundPosition =
        `${-(idx % 12) * size}px ${-Math.floor(idx / 12) * size}px`;
      el.style.opacity = String(p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25);
      el.style.transform = `scale(${0.72 + p * 0.5})`;
      if (p < 1) requestAnimationFrame(step);
      else { el.remove(); this.active--; }
    };
    requestAnimationFrame(step);
    return true;
  }
}
