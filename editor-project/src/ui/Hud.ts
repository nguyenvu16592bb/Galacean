/**
 * Hud.ts — Mọi thứ vẽ trên DOM (điểm, FPS, trạng thái, lỗi, chat, thanh HP).
 * ---------------------------------------------------------------------------
 * Logic 3D không đụng tới document.getElementById trực tiếp nữa — gọi hud.
 * Thanh HP nổi được đặt vị trí bằng camera.worldToScreenPoint (như bản v2).
 */
import { Vector3 } from "@galacean/engine";
import type { Camera, Entity } from "@galacean/engine";
import { CONFIG } from "../config.js";
import type { EnemyState } from "../types.js";

/** Lấy element theo id, throw nếu thiếu (lỗi cấu hình index.html). */
export function getEl(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Thiếu element #${id} trong index.html`);
  return el;
}

const tmpScreen = new Vector3();
const tmpPoint = new Vector3();

export class Hud {
  private scoreEl!: HTMLElement;
  private fpsEl!: HTMLElement;
  private statusEl!: HTMLElement;
  private errorEl!: HTMLElement;
  private loadingEl!: HTMLElement;
  private hpLayer!: HTMLElement;
  private chatLineEl!: HTMLElement;
  private chatTimer = 0;

  /** Gọi 1 lần lúc boot, trước khi tạo engine. */
  init(): void {
    this.scoreEl = getEl("score");
    this.fpsEl = getEl("fps");
    this.statusEl = getEl("status");
    this.errorEl = getEl("error");
    this.loadingEl = getEl("loading");
    this.hpLayer = getEl("hp-layer");
    this.chatLineEl = getEl("chat-line");
  }

  setScore(score: number): void {
    this.scoreEl.textContent = String(score);
  }

  setFps(fps: number): void {
    this.fpsEl.textContent = String(fps);
  }

  setStatus(text: string, online: boolean): void {
    this.statusEl.textContent = text;
    this.statusEl.className = online ? "online" : "offline";
  }

  showError(msg: string): void {
    this.errorEl.style.display = "block";
    this.errorEl.textContent = msg;
    console.error(msg);
  }

  hideLoading(): void {
    this.loadingEl.style.display = "none";
  }

  /** Hiện 1 dòng chat từ người khác (mờ dần sau 4s), không chặn game. */
  showChat(id: string, text: string): void {
    this.chatLineEl.textContent = `${id}: ${text}`;
    this.chatLineEl.style.display = "block";
    window.clearTimeout(this.chatTimer);
    this.chatTimer = window.setTimeout(() => {
      this.chatLineEl.style.display = "none";
    }, CONFIG.CHAT_SHOW_MS);
  }

  /** Tạo thanh HP nổi (div) cho 1 con địch, trả về {bar, fill}. */
  makeEnemyBar(isFox: boolean): { bar: HTMLElement; fill: HTMLElement } {
    const bar = document.createElement("div");
    bar.className = "hpbar";
    const fill = document.createElement("div");
    fill.className = isFox ? "hpfill boss" : "hpfill";
    bar.appendChild(fill);
    bar.style.display = "none";
    this.hpLayer.appendChild(bar);
    return { bar, fill };
  }

  /** Cập nhật vị trí + độ đầy của mọi thanh HP (gọi ở onLateUpdate). */
  updateEnemyBars(camera: Camera | null, cameraEntity: Entity | null, enemies: EnemyState[], hpScale: number): void {
    if (!camera || !cameraEntity) return;
    const camPos = cameraEntity.transform.position;
    const fwd = cameraEntity.transform.worldForward;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (const e of enemies) {
      if (!e.barEl || !e.barFillEl) continue;
      if (!e.alive) {
        e.barEl.style.display = "none";
        continue;
      }
      const ep = e.entity.transform.position;
      // Điểm trên đầu quái để đặt thanh HP (cáo cao 0,79 m → thanh ở 1,3 m).
      tmpPoint.set(ep.x, ep.y + (e.isFox ? CONFIG.BOSS_BAR_HEIGHT : CONFIG.ENEMY_BAR_HEIGHT), ep.z);
      // Ẩn khi quái ở sau lưng camera.
      const dx = ep.x - camPos.x;
      const dy = ep.y - camPos.y;
      const dz = ep.z - camPos.z;
      if (dx * fwd.x + dy * fwd.y + dz * fwd.z <= 0) {
        e.barEl.style.display = "none";
        continue;
      }
      camera.worldToScreenPoint(tmpPoint, tmpScreen);
      const sx = tmpScreen.x / hpScale;
      const sy = tmpScreen.y / hpScale;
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
}

/** Singleton HUD — các module khác import { hud } để dùng. */
export const hud = new Hud();
