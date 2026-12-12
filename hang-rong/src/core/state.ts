/**
 * core/state.ts — Trạng thái game + kinh tế + lưu/tải localStorage.
 * Mọi giao dịch đi qua applyTx() để ghi lịch sử, không âm tiền/hàng.
 * Khi online, main.ts gửi ý định lên server validate trước rồi mới applyTx
 * với kết quả server trả (cash/inventory chuẩn từ server ghi đè).
 */
import { GOODS, GOOD_BY_ID } from "../data/catalog.js";
import { BALANCE, DISTRICTS, FASHION, STALL_TIERS, DECORS } from "../data/config.js";
import type { FashionSlot } from "../data/config.js";
import { MAX_LEVEL, xpNeedFor } from "../data/titles.js";
import { levelRow, potentialAvailable, potentialBonus } from "../data/levels.js";
import type { OutfitSelection } from "../world/model-catalog.js";
import type { Potential } from "../data/levels.js";

export interface Appearance {
  gender: "nam" | "nu";
  face: number;        // 0..2 khuôn mặt (màu mắt/má)
  hairStyle: number;   // 0..2 kiểu tóc
  hairColor: [number, number, number];
  skin: [number, number, number];
  shirt: [number, number, number];
  pants: [number, number, number];
}

export interface TxRecord {
  t: number;           // timestamp thật
  day: number;
  kind: string;        // buy/sell/gift/spend/earn/rent/fine/baoke/quest/...
  label: string;
  amount: number;      // + thu, − chi
  itemId?: string;
  qty?: number;
}

export interface DayStats {
  revenue: number; purchase: number; operating: number;
  served: number; items: number; rao: number; lost: number;
}

export interface GameState {
  version: number;
  created: boolean;
  name: string;
  appearance: Appearance;
  /** Model nhân vật + trang phục đã chọn (world/model-catalog.ts).
   *  Save cũ không có -> suy từ appearance.gender khi đọc. */
  outfit?: OutfitSelection;
  cash: number;
  inventory: Record<string, number>;
  shelf: string[];                 // món bày lên kệ
  priceTier: number;               // 0 Rẻ, 1 Vừa, 2 Chát
  stallOpen: boolean;
  spread: boolean;                 // bày rộng lấn vỉa hè
  stallSlot: number;               // vị trí gian 0..5, -1 chưa mua
  stallTier: number;
  decors: string[];
  businessType: string;            // loại hình kinh doanh
  districtId: string;
  unlockedDistricts: string[];
  fashionOwned: string[];
  fashionEquipped: Partial<Record<FashionSlot, string>>;
  level: number;          // 1..200 (MAX_LEVEL)
  xp: number;
  selectedTitle?: string;          // danh hiệu đang đeo (id trong data/titles.ts)
  titleRewardsClaimed?: string[];  // id danh hiệu đã nhận thưởng tiền
  auraOn?: boolean;                // hào quang của mình (mặc định bật)
  auraOthers?: number;             // hào quang người khác: 2 đầy đủ, 1 giảm, 0 tắt
  vfxOn?: boolean;                 // VFX của mình (mặc định bật)
  vfxLevel?: number;               // mức hạt VFX: 2 đầy đủ, 1 giảm, 0 tối thiểu
  vfxOthers?: number;              // VFX người khác: 2 đầy đủ, 1 giảm, 0 tắt
  potential?: Potential;           // điểm tiềm năng đã phân bổ (data/levels.ts)
  bossKills?: Record<string, number>; // số lần hạ từng boss
  bossBestMs?: Record<string, number>; // kỷ lục hạ boss nhanh nhất (ms)
  reputation: number;
  health: number;                  // sức bền hiện tại trong ngày
  day: number;
  weather: "nang" | "nang-gat" | "mua";
  marketMul: Record<string, number>; // hệ số giá nhập hôm nay theo món
  today: DayStats;
  totals: { served: number; revenue: number; battleWins: number; gifts: number; visits: number };
  friendliness: Record<string, number>;
  visitHistory: Array<{ name: string; day: number; note: string }>;
  questsClaimed: string[];         // "day:questId"
  achievementsClaimed: string[];
  history: TxRecord[];
  soundOn: boolean;
  musicOn?: boolean;
  // Schema v3 (2026-12-12): auto-save realtime — xem mapgame/save-core.js.
  schemaVersion?: number;
  saveRev?: number;          // phiên bản save server (khóa 2 tab)
  savedAt?: number;          // lần lưu gần nhất (ms)
  slotId?: string;           // ô lưu/nhân vật đang chơi
  settings?: { controls?: string; effects?: number; quality?: string; joystickSize?: number };
  lastPos?: { x: number; z: number; area: string; districtId: string };
  districtProgress?: unknown; // tiến trình 10 khu (mapgame/district-data.js)
  vehicleMirror?: unknown;    // gương xe từ server (offline xem được)
  houseMirror?: unknown;      // gương nhà từ server
  token: string;
}

const SAVE_KEY = "hangrong.save.v1";

function randomToken(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function defaultState(): GameState {
  return {
    version: 1, created: false, name: "Người bán rong",
    outfit: { modelId: "nu-ban-hang", shirt: -1, hair: -1, hat: "" },
    appearance: {
      gender: "nu", face: 0, hairStyle: 0,
      hairColor: [0.22, 0.15, 0.1], skin: [0.98, 0.8, 0.65],
      shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8],
    },
    cash: BALANCE.startCash,
    inventory: { "tra-da": 20, "banh-mi": 10, "kem-chuoi": 10, "nuoc-mia": 10 },
    shelf: ["tra-da", "banh-mi", "kem-chuoi", "nuoc-mia"],
    priceTier: 1, stallOpen: true, spread: false,
    stallSlot: -1, stallTier: 0, decors: [], businessType: "Ăn uống vỉa hè",
    districtId: "khu1", unlockedDistricts: ["khu1"],
    fashionOwned: [], fashionEquipped: {},
    level: 1, xp: 0, selectedTitle: "", titleRewardsClaimed: [], auraOn: true, auraOthers: 2, vfxOn: true, vfxLevel: 2, vfxOthers: 2,
    potential: { str: 0, vit: 0, agi: 0, int: 0, luk: 0 }, bossKills: {}, bossBestMs: {}, reputation: 10, health: 50,
    day: 1, weather: "nang", marketMul: {},
    today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
    totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
    friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
    history: [], soundOn: true, musicOn: false, token: randomToken(),
    schemaVersion: 3, saveRev: 0, savedAt: 0, slotId: "slot-1",
    settings: { controls: "joystick", effects: 2, quality: "auto", joystickSize: 118 },
  };
}

export class Store {
  s: GameState;
  /** true nếu save chính hỏng và đã khôi phục từ sao lưu local. */
  recoveredFromBackup = false;
  constructor() {
    this.s = this.load() ?? defaultState();
    if (Object.keys(this.s.marketMul).length === 0) this.rollMarket();
  }

  /** Migration save cũ (v1/v2) lên schema v3, giữ nguyên mọi trường cũ. */
  static migrate(parsed: GameState): GameState {
    const merged = { ...defaultState(), ...parsed };
    merged.version = 1; // version cũ giữ để tương thích; schemaVersion là chuẩn mới
    merged.schemaVersion = 3;
    merged.saveRev = merged.saveRev ?? 0;
    merged.slotId = merged.slotId ?? "slot-1";
    merged.settings = merged.settings ?? { controls: "joystick", effects: 2, quality: "auto", joystickSize: 118 };
    return merged;
  }

  load(): GameState | null {
    // Save chính hỏng -> khôi phục sao lưu xoay vòng gần nhất + báo rõ.
    for (const key of [SAVE_KEY, `${SAVE_KEY}.bak1`, `${SAVE_KEY}.bak2`]) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as GameState;
        if (parsed.version !== 1 && ![1, 2, 3].includes(parsed.schemaVersion ?? 0)) continue;
        if (key !== SAVE_KEY) {
          this.recoveredFromBackup = true;
          console.warn(`[save] Save chính hỏng — đã khôi phục từ ${key}`);
          try { localStorage.setItem(SAVE_KEY, raw); } catch { /* bỏ qua */ }
        }
        return Store.migrate(parsed);
      } catch { /* thử bản sao lưu kế tiếp */ }
    }
    return null;
  }

  save(): void {
    try {
      const prev = localStorage.getItem(SAVE_KEY);
      // Tab/trang khác đã ghi save của tài khoản khác (token khác) vào
      // localStorage sau khi trang này load: không ghi đè bằng state cũ
      // trong bộ nhớ (autosave beforeunload từng xóa mất save mới).
      if (prev) {
        try {
          const prevToken = (JSON.parse(prev) as GameState).token;
          if (prevToken && this.s.token && prevToken !== this.s.token) return;
        } catch { /* save cũ hỏng: ghi đè bình thường */ }
      }
      this.s.savedAt = Date.now();
      this.s.schemaVersion = 3;
      const next = JSON.stringify(this.s);
      if (prev && prev !== next) {
        // Xoay vòng sao lưu: bak2 <- bak1 <- bản trước.
        const bak1 = localStorage.getItem(`${SAVE_KEY}.bak1`);
        if (bak1) localStorage.setItem(`${SAVE_KEY}.bak2`, bak1);
        localStorage.setItem(`${SAVE_KEY}.bak1`, prev);
      }
      localStorage.setItem(SAVE_KEY, next);
    } catch { /* đầy bộ nhớ: bỏ qua */ }
  }

  reset(): void {
    const token = this.s.token;
    this.s = defaultState();
    this.s.token = token;
    this.rollMarket();
    this.save();
  }

  // ---------- Chỉ số (công thức dựng lại, xem data/config.ts) ----------
  fashionBonus(key: "beauty" | "intelligence" | "health" | "damage" | "defense"): number {
    let sum = 0;
    for (const id of Object.values(this.s.fashionEquipped)) {
      const f = FASHION.find((x) => x.id === id);
      if (f) sum += f[key];
    }
    return sum;
  }
  get beauty(): number { return 10 + this.fashionBonus("beauty"); }
  // Bonus chỉ số theo cấp chặn ở cấp 60 để cấp 200 không phá cân bằng battle/giá.
  private levelBonus(): number { return Math.min(this.s.level, 60) - 1; }
  get potential(): Potential {
    return this.s.potential ?? { str: 0, vit: 0, agi: 0, int: 0, luk: 0 };
  }
  get potentialFree(): number { return potentialAvailable(this.s.level, this.potential); }
  /** Phân bổ 1 điểm tiềm năng (offline/local; online server validate). */
  allocPotential(key: keyof Potential): boolean {
    if (this.potentialFree <= 0) return false;
    this.s.potential = { ...this.potential, [key]: this.potential[key] + 1 };
    this.save();
    return true;
  }
  get intelligence(): number { return 10 + this.fashionBonus("intelligence") + this.levelBonus() * 2 + this.potential.int; }
  get healthMax(): number { return 50 + this.fashionBonus("health") + this.levelBonus() * 5 + potentialBonus(this.potential).hp; }
  get damage(): number { return 8 + this.fashionBonus("damage") + this.levelBonus() * 2 + potentialBonus(this.potential).atk; }
  get defense(): number { return 5 + this.fashionBonus("defense") + this.levelBonus() * 2; }
  /** Bảng chỉ số đầy đủ theo cấp (data/levels.ts) + tiềm năng + thời trang. */
  fullStats() {
    const row = levelRow(this.s.level);
    const pot = potentialBonus(this.potential);
    return {
      ...row,
      hp: row.hp + pot.hp + this.fashionBonus("health"),
      energy: row.energy + pot.energy,
      atk: row.atk + pot.atk + this.fashionBonus("damage"),
      def: row.def + this.fashionBonus("defense"),
      crit: Math.min(60, row.crit + pot.crit),
      evasion: Math.min(45, row.evasion + pot.evasion),
      speed: Math.round((row.speed + pot.speed) * 100) / 100,
    };
  }
  xpNeed(level = this.s.level): number { return xpNeedFor(level); }

  /** Cộng EXP (offline/local). Cấp tối đa 200. Trả true nếu lên cấp. */
  addXp(n: number): boolean {
    if (this.s.level >= MAX_LEVEL) { this.s.level = MAX_LEVEL; this.s.xp = 0; return false; }
    this.s.xp += Math.max(0, Math.round(n));
    let leveled = false;
    while (this.s.level < MAX_LEVEL && this.s.xp >= this.xpNeed()) {
      this.s.xp -= this.xpNeed();
      this.s.level += 1;
      leveled = true;
    }
    if (this.s.level >= MAX_LEVEL) { this.s.level = MAX_LEVEL; this.s.xp = 0; }
    return leveled;
  }

  district() { return DISTRICTS.find((d) => d.id === this.s.districtId) ?? DISTRICTS[0]; }
  stallTierDef() { return STALL_TIERS[this.s.stallTier]; }

  capacityOf(itemId: string): number {
    const g = GOOD_BY_ID[itemId];
    if (!g) return 0;
    return Math.floor(g.maxStack * this.stallTierDef().capacityMul);
  }
  stock(itemId: string): number { return this.s.inventory[itemId] ?? 0; }
  totalStock(): number { return Object.values(this.s.inventory).reduce((a, b) => a + b, 0); }
  inventoryValue(): number {
    return Object.entries(this.s.inventory).reduce((sum, [id, q]) => sum + (GOOD_BY_ID[id]?.cost ?? 0) * q, 0);
  }
  shopValue(): number {
    const tierValue = STALL_TIERS.slice(0, this.s.stallTier + 1).reduce((a, t) => a + t.cost, 0);
    const decorValue = this.s.decors.reduce((a, id) => a + (DECORS.find((d) => d.id === id)?.cost ?? 0), 0);
    return tierValue + decorValue + this.inventoryValue() + (this.s.stallSlot >= 0 ? BALANCE.stallSlotCost : 0);
  }

  /** Giá nhập hôm nay (biến động chợ + giảm nhờ Intelligence). */
  buyPrice(itemId: string): number {
    const g = GOOD_BY_ID[itemId];
    const mul = this.s.marketMul[itemId] ?? 1;
    const discount = Math.min(0.25, this.intelligence * 0.004);
    return Math.max(100, Math.round((g.cost * mul * (1 - discount)) / 100) * 100);
  }
  /** Giá bán hiện tại (mức giá + khu vực + Intelligence). */
  sellPrice(itemId: string): number {
    const g = GOOD_BY_ID[itemId];
    const tier = BALANCE.priceTiers[this.s.priceTier];
    const intelBonus = 1 + this.intelligence * 0.002;
    return Math.max(100, Math.round((g.price * tier.mul * this.district().priceMul * intelBonus) / 100) * 100);
  }

  rollMarket(): void {
    this.s.marketMul = {};
    for (const g of GOODS) {
      // Biến động theo ngày/nguồn cung: 0.75..1.35, món hiếm biến động mạnh hơn.
      const spread = g.rarity === "Hiếm" || g.rarity === "Quý" ? 0.45 : 0.3;
      this.s.marketMul[g.id] = Math.round((1 + (Math.random() * 2 - 1) * spread) * 100) / 100;
    }
  }
  rollWeather(): void {
    const r = Math.random();
    this.s.weather = r < 0.25 ? "mua" : r < 0.55 ? "nang-gat" : "nang";
  }

  /**
   * Áp một giao dịch vào state local + ghi lịch sử. Trả false nếu không đủ
   * tiền/hàng (không bao giờ âm). amount dương = thu, âm = chi.
   */
  applyTx(kind: string, label: string, amount: number, itemId?: string, qtyDelta = 0): boolean {
    if (amount < 0 && this.s.cash < -amount) return false;
    if (itemId && qtyDelta < 0 && this.stock(itemId) < -qtyDelta) return false;
    if (itemId && qtyDelta > 0 && this.stock(itemId) + qtyDelta > this.capacityOf(itemId)) return false;
    this.s.cash += amount;
    if (itemId && qtyDelta !== 0) {
      this.s.inventory[itemId] = this.stock(itemId) + qtyDelta;
      if (this.s.inventory[itemId] <= 0) delete this.s.inventory[itemId];
    }
    if (kind === "sell") { this.s.today.revenue += amount; this.s.totals.revenue += amount; }
    if (kind === "buy") this.s.today.purchase += -amount;
    if (["rent", "fine", "baoke", "transport"].includes(kind)) this.s.today.operating += -amount;
    this.s.history.unshift({ t: Date.now(), day: this.s.day, kind, label, amount, itemId, qty: qtyDelta || undefined });
    if (this.s.history.length > 200) this.s.history.length = 200;
    this.save();
    return true;
  }

  dailyProfit(): number {
    return this.s.today.revenue - this.s.today.purchase - this.s.today.operating;
  }
}

export const fmt = (n: number): string => `${Math.round(n).toLocaleString("vi-VN")}đ`;
