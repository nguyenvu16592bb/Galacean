/**
 * world/street-fight.ts — Client ĐÁNH NHAU ĐƯỜNG PHỐ cấp 1–200
 * (module MỚI, giai đoạn 1, 2026-12-12). Chưa gắn vào main.ts/index.html
 * (đội model/perf đang tích hợp) — contract + cách gắn:
 * docs/street/INTEGRATION.md.
 *
 * Server (server-go/street_pro.go) là nguồn chân lý: client chỉ gửi ý
 * định action st* (stNpcChallenge/stHit/stGuard/stPvpHit/...) và hiển thị
 * state server trả (HP/combo/hạng D→SSS/thưởng). File này không import
 * Galacean để test bằng Node/tsc độc lập; phần dựng model 3D đối thủ dùng
 * modelId/shirt/hat server gửi + buildCharacterModel sẵn có khi tích hợp.
 * Model đối thủ là procedural chibi (catalog hiện tại), không ghi là GLB.
 */

export interface StreetZoneDef {
  id: string; name: string; gang: string;
  minLevel: number; maxLevel: number; safe: boolean; policeMul: number;
}

/** Gương stZones phía server — sửa 1 phía phải sửa cả hai. */
export const STREET_ZONES: StreetZoneDef[] = [
  { id: "lang-que", name: "Làng Quê — Chợ Quê", gang: "Bà Con Hiền Lành", minLevel: 1, maxLevel: 10, safe: true, policeMul: 0.4 },
  { id: "pho-co", name: "Phố Cổ", gang: "Hội Đèn Lồng Đỏ", minLevel: 1, maxLevel: 20, safe: false, policeMul: 1.0 },
  { id: "khu-chung-cu", name: "Khu Chung Cư", gang: "Đội Sân Chung Cư", minLevel: 10, maxLevel: 35, safe: false, policeMul: 0.8 },
  { id: "khu-cong-nhan", name: "Khu Công Nhân", gang: "Hội Tan Ca", minLevel: 25, maxLevel: 55, safe: false, policeMul: 0.7 },
  { id: "cho-ben-thanh", name: "Chợ Bến Thành", gang: "Đội Trật Tự Chợ", minLevel: 40, maxLevel: 75, safe: true, policeMul: 1.6 },
  { id: "pho-am-thuc", name: "Phố Ẩm Thực Đêm", gang: "Hội Ghế Nhựa Đêm", minLevel: 60, maxLevel: 95, safe: false, policeMul: 1.1 },
  { id: "ben-song", name: "Bến Sông — Chợ Nổi Mini", gang: "Hội Ghe Thuyền", minLevel: 85, maxLevel: 120, safe: false, policeMul: 0.5 },
  { id: "pho-di-bo", name: "Phố Đi Bộ", gang: "Đội Tuần Tra Quảng Trường", minLevel: 110, maxLevel: 145, safe: true, policeMul: 1.3 },
  { id: "san-ga", name: "Sân Ga — Bến Xe", gang: "Hội Cò Vé Sân Ga", minLevel: 135, maxLevel: 170, safe: false, policeMul: 1.2 },
  { id: "bien-du-lich", name: "Bãi Biển Du Lịch", gang: "Hội Sóng Biển", minLevel: 160, maxLevel: 200, safe: false, policeMul: 0.9 },
  { id: "street", name: "Đường Phố Chợ Lớn", gang: "Hội Vỉa Hè", minLevel: 1, maxLevel: 200, safe: false, policeMul: 1.0 },
  { id: "market", name: "Trong Chợ", gang: "Ban Quản Lý Chợ", minLevel: 1, maxLevel: 200, safe: true, policeMul: 1.4 },
  { id: "cafe", name: "Khu Cà Phê", gang: "Hội Quán Cà Phê", minLevel: 1, maxLevel: 200, safe: true, policeMul: 1.0 },
  { id: "fashion", name: "Khu Thời Trang", gang: "Đội Bảo Kê Shop", minLevel: 1, maxLevel: 200, safe: false, policeMul: 1.1 },
];

export interface StreetSkillDef {
  id: string; name: string; minLevel: number; guard: boolean;
}

/** Gương stSkills phía server (chỉ phần hiển thị/khóa nút). */
export const STREET_SKILLS: StreetSkillDef[] = [
  { id: "punch", name: "Đấm", minLevel: 1, guard: false },
  { id: "guard", name: "Đỡ", minLevel: 1, guard: true },
  { id: "dodge", name: "Né", minLevel: 1, guard: true },
  { id: "kick", name: "Đá", minLevel: 3, guard: false },
  { id: "elbow", name: "Chỏ", minLevel: 10, guard: false },
  { id: "parry", name: "Phản đòn", minLevel: 15, guard: true },
  { id: "sweep", name: "Quét trụ", minLevel: 20, guard: false },
  { id: "dash", name: "Lướt đánh", minLevel: 35, guard: false },
  { id: "spin", name: "Xoay ghế", minLevel: 50, guard: false },
  { id: "uppercut", name: "Hất tung", minLevel: 75, guard: false },
  { id: "palm", name: "Chưởng", minLevel: 100, guard: false },
  { id: "whirl", name: "Loạn đả", minLevel: 130, guard: false },
  { id: "ultimate", name: "Tuyệt chiêu", minLevel: 160, guard: false },
  { id: "dragon", name: "Giáng Long", minLevel: 200, guard: false },
];

/** Archetype -> model procedural dự phòng khi server gửi model lạ. */
export const STREET_ARCHETYPE_MODEL: Record<string, string> = {
  "du-con": "nam-tai-xe", "bao-ke": "bao-ve-nam", "vo-si": "cong-nhan-nam",
  "ve-si": "doanh-nhan-nam", "trum-khu": "doanh-nhan-nam", "cong-an": "cong-an",
};

export interface StreetNpcView {
  id: string; name: string; level: number; gang: string;
  archetype: string; boss?: boolean; modelId: string; shirt: number;
  hat: string; weapon: string; weaponName: string;
  hp: number; maxHp: number; alive: boolean;
}

export interface StreetFightView {
  fightId: string; kind: string; zoneId: string; zoneName: string;
  gang: string; policeInSec: number;
  you: { hp: number; maxHp: number; stamina: number; combo: number;
    comboScore: number; rank: string; rage: number };
  foes: StreetNpcView[];
}

export type StreetSend = (action: string, payload: Record<string, unknown>) => void;

/** Hạng combo D→SSS (gương combo.go/combo-engine.js). */
export function streetComboRank(score: number): string {
  if (score >= 600) return "SSS";
  if (score >= 420) return "SS";
  if (score >= 280) return "S";
  if (score >= 180) return "A";
  if (score >= 110) return "B";
  if (score >= 60) return "C";
  if (score >= 25) return "D";
  return "";
}

/**
 * LOD đối thủ đường phố — giữ nguyên tinh thần perf hiện tại: gần mới
 * dựng model đầy đủ + nhãn, xa chỉ nhãn/ẩn, đông người thì hạ LOD sớm
 * hơn để không lag. Trả "full" | "simple" | "label" | "hidden".
 */
export function streetNpcLod(distanceM: number, onScreenCount: number):
  "full" | "simple" | "label" | "hidden" {
  const crowd = onScreenCount > 24 ? 0.6 : onScreenCount > 12 ? 0.8 : 1;
  if (distanceM <= 14 * crowd) return "full";
  if (distanceM <= 26 * crowd) return "simple";
  if (distanceM <= 40 * crowd) return "label";
  return "hidden";
}

/**
 * NPC separation: đẩy các đối thủ quá gần nhau ra tối thiểu minDist
 * (thuần toán, không cấp phát mảng lồng) để vây nhóm 2–5 không chồng
 * model. Trả mảng vị trí mới, không sửa mảng gốc.
 */
export function separateStreetNpcs(
  positions: { x: number; z: number }[], minDist = 0.9,
): { x: number; z: number }[] {
  const out = positions.map((p) => ({ x: p.x, z: p.z }));
  for (let iter = 0; iter < 3; iter++) {
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const dx = out[j].x - out[i].x;
        const dz = out[j].z - out[i].z;
        const d = Math.hypot(dx, dz);
        if (d >= minDist) continue;
        const push = (minDist - Math.max(d, 0.001)) / 2;
        const ux = d > 0.001 ? dx / d : 1;
        const uz = d > 0.001 ? dz / d : 0;
        out[i].x -= ux * push; out[i].z -= uz * push;
        out[j].x += ux * push; out[j].z += uz * push;
      }
    }
  }
  return out;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}

/** Nhãn trên đầu đối thủ: tên + cấp + băng + thanh máu (HTML thuần). */
export function streetNpcLabelHtml(npc: StreetNpcView): string {
  const pct = npc.maxHp > 0 ? Math.max(0, Math.min(100, npc.hp / npc.maxHp * 100)) : 0;
  const boss = npc.boss ? "👑 " : "";
  return `<div class="st-label${npc.boss ? " st-boss" : ""}">` +
    `<div class="st-label-name">${boss}${esc(npc.name)} · Cấp ${npc.level}</div>` +
    `<div class="st-label-gang">${esc(npc.gang)} · ${esc(npc.weaponName)}</div>` +
    `<div class="st-hpbar"><i style="width:${pct.toFixed(1)}%"></i></div></div>`;
}

const HUD_CSS = `
.st-hud{position:fixed;left:8px;right:8px;bottom:8px;z-index:60;
 font-family:system-ui,sans-serif;color:#fff;pointer-events:none}
.st-hud .st-panel{pointer-events:auto;background:rgba(20,16,12,.82);
 border:1px solid rgba(255,255,255,.25);border-radius:14px;padding:8px 10px}
.st-hud .st-foes{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px}
.st-label{min-width:104px;font-size:11px;line-height:1.25}
.st-label-name{font-weight:700;white-space:nowrap}
.st-label-gang{opacity:.8;white-space:nowrap}
.st-boss .st-label-name{color:#ffd43b}
.st-hpbar{height:6px;background:rgba(255,255,255,.25);border-radius:3px;overflow:hidden}
.st-hpbar i{display:block;height:100%;background:#ff5252;transition:width .15s}
.st-hud .st-you .st-hpbar i{background:#51cf66}
.st-hud .st-combo{font-size:15px;font-weight:800;color:#ffd43b;min-height:20px}
.st-hud .st-btns{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
.st-hud button{flex:1 1 18%;min-height:48px;border:0;border-radius:12px;
 font-size:15px;font-weight:700;background:#e8590c;color:#fff;touch-action:manipulation}
.st-hud button.st-def{background:#1971c2}
.st-hud button.st-flee{background:#495057}
.st-hud button:disabled{opacity:.4}
.st-hud .st-log{font-size:12px;opacity:.9;min-height:16px}
@media (max-width:480px){.st-hud button{font-size:14px;min-height:52px}}
`;

/**
 * HUD trận đường phố: thanh máu đối thủ/cấp/băng, máu+thể lực mình,
 * combo D→SSS, nút Đấm/Đá/Chiêu/Đỡ/Né/Chạy (mobile 390px không tràn).
 * Nút Chiêu = chiêu tấn công mạnh nhất đã mở theo cấp người chơi.
 * Mọi nút chỉ gửi action st* — kết quả do server trả qua setFight().
 */
export class StreetFightHud {
  private root: HTMLElement;
  private send: StreetSend;
  private level = 1;
  private fight: StreetFightView | null = null;

  constructor(root: HTMLElement, send: StreetSend) {
    this.root = root;
    this.send = send;
    if (!document.getElementById("st-hud-css")) {
      const style = document.createElement("style");
      style.id = "st-hud-css";
      style.textContent = HUD_CSS;
      document.head.appendChild(style);
    }
    this.root.classList.add("st-hud");
    this.root.innerHTML = `<div class="st-panel">
      <div class="st-foes"></div>
      <div class="st-you"></div>
      <div class="st-combo"></div>
      <div class="st-log"></div>
      <div class="st-btns">
        <button data-move="punch">👊 Đấm</button>
        <button data-move="kick">🦵 Đá</button>
        <button data-skill="1">💥 Chiêu</button>
        <button class="st-def" data-guard="guard">🛡️ Đỡ</button>
        <button class="st-def" data-guard="dodge">💨 Né</button>
        <button class="st-flee" data-flee="1">🏃 Chạy</button>
      </div></div>`;
    this.root.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => this.onButton(btn as HTMLButtonElement));
    });
    this.render();
  }

  setLevel(level: number): void {
    this.level = Math.max(1, Math.min(200, level));
    this.render();
  }

  /** Cập nhật từ state server (stNpcChallenge/stHit/stState reply.fight). */
  setFight(fight: StreetFightView | null): void {
    this.fight = fight;
    this.render();
  }

  /** Dòng nhật ký đòn đánh từ reply.events của server. */
  logEvents(events: { by: string; move: string; dmg?: number;
    blocked?: boolean; dodged?: boolean; ko?: boolean }[]): void {
    const el = this.root.querySelector(".st-log");
    if (!el || events.length === 0) return;
    el.textContent = events.map((e) =>
      `${e.by}: ${e.move}${e.dodged ? " (né)" : e.blocked ? " (bị đỡ)" : ""}` +
      `${e.dmg ? ` -${e.dmg} HP` : ""}${e.ko ? " KO!" : ""}`).join(" · ");
  }

  destroy(): void {
    this.root.innerHTML = "";
    this.root.classList.remove("st-hud");
  }

  private bestSkill(): StreetSkillDef {
    let best = STREET_SKILLS[0];
    for (const s of STREET_SKILLS) {
      if (!s.guard && s.id !== "punch" && s.id !== "kick" &&
        this.level >= s.minLevel) best = s;
    }
    return best;
  }

  private onButton(btn: HTMLButtonElement): void {
    if (!this.fight) return;
    if (btn.dataset.move) {
      this.send("stHit", { move: btn.dataset.move });
    } else if (btn.dataset.skill) {
      this.send("stHit", { move: this.bestSkill().id });
    } else if (btn.dataset.guard) {
      this.send("stGuard", { move: btn.dataset.guard });
    } else if (btn.dataset.flee) {
      this.send("stFlee", {});
    }
  }

  private render(): void {
    const foesEl = this.root.querySelector(".st-foes");
    const youEl = this.root.querySelector(".st-you");
    const comboEl = this.root.querySelector(".st-combo");
    if (!foesEl || !youEl || !comboEl) return;
    const f = this.fight;
    this.root.style.display = f ? "block" : "none";
    if (!f) return;
    foesEl.innerHTML = f.foes.map(streetNpcLabelHtml).join("");
    const hpPct = f.you.maxHp > 0 ? f.you.hp / f.you.maxHp * 100 : 0;
    youEl.innerHTML =
      `<div class="st-label" style="min-width:0">❤️ ${Math.ceil(f.you.hp)}/${Math.ceil(f.you.maxHp)}` +
      ` · ⚡ ${Math.round(f.you.stamina)}` +
      (f.policeInSec >= 0 ? ` · 🚔 Công an tới sau ${f.policeInSec}s` : "") +
      `<div class="st-hpbar"><i style="width:${hpPct.toFixed(1)}%"></i></div></div>`;
    const rank = f.you.rank || streetComboRank(f.you.comboScore);
    comboEl.textContent = f.you.combo > 1
      ? `🔥 Combo ${f.you.combo} hit${rank ? ` · Hạng ${rank}` : ""}` : "";
    this.root.querySelectorAll("button").forEach((btn) => {
      const b = btn as HTMLButtonElement;
      if (b.dataset.move === "kick") b.disabled = this.level < 3;
      if (b.dataset.skill) {
        const s = this.bestSkill();
        b.textContent = `💥 ${s.name}`;
        b.disabled = s.id === "punch";
      }
    });
  }
}
