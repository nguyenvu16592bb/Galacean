/**
 * core/state.ts — Trạng thái game + kinh tế + lưu/tải localStorage.
 * Mọi giao dịch đi qua applyTx() để ghi lịch sử, không âm tiền/hàng.
 * Khi online, main.ts gửi ý định lên server validate trước rồi mới applyTx
 * với kết quả server trả (cash/inventory chuẩn từ server ghi đè).
 */
import { GOODS, GOOD_BY_ID } from "../data/catalog.js";
import { BALANCE, DISTRICTS, FASHION, STALL_TIERS, DECORS } from "../data/config.js";
import type { FashionSlot } from "../data/config.js";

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
  level: number;
  xp: number;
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
    level: 1, xp: 0, reputation: 10, health: 50,
    day: 1, weather: "nang", marketMul: {},
    today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
    totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
    friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
    history: [], soundOn: true, musicOn: false, token: randomToken(),
  };
}

export class Store {
  s: GameState;
  constructor() {
    this.s = this.load() ?? defaultState();
    if (Object.keys(this.s.marketMul).length === 0) this.rollMarket();
  }

  load(): GameState | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as GameState;
      if (parsed.version !== 1) return null;
      return { ...defaultState(), ...parsed };
    } catch { return null; }
  }

  save(): void {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.s)); } catch { /* đầy bộ nhớ: bỏ qua */ }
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
  get intelligence(): number { return 10 + this.fashionBonus("intelligence") + (this.s.level - 1) * 2; }
  get healthMax(): number { return 50 + this.fashionBonus("health") + (this.s.level - 1) * 5; }
  get damage(): number { return 8 + this.fashionBonus("damage") + (this.s.level - 1) * 2; }
  get defense(): number { return 5 + this.fashionBonus("defense") + (this.s.level - 1) * 2; }
  xpNeed(level = this.s.level): number { return 100 + (level - 1) * 60; }

  addXp(n: number): boolean {
    this.s.xp += n;
    let leveled = false;
    while (this.s.xp >= this.xpNeed()) {
      this.s.xp -= this.xpNeed();
      this.s.level += 1;
      leveled = true;
    }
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
