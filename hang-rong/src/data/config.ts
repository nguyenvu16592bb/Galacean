/**
 * data/config.ts — Cấu hình data-driven: khu phố, nâng cấp, thời trang,
 * nhiệm vụ, thành tựu, hàng xóm, đối thủ Bụi Đời, công thức chỉ số.
 *
 * CÔNG THỨC CHỈ SỐ (dựng lại — chưa có tư liệu gốc xác minh, ghi rõ theo GDD):
 *  Beauty       = 10 + Σ fashion.beauty            → hệ số hút khách 1 + Beauty/200
 *  Intelligence = 10 + Σ fashion.intelligence + (level-1)*2
 *                 → giảm giá nhập min(25%, Intelligence*0.4%), tăng giá bán Intelligence*0.2%
 *  Health       = 50 + Σ fashion.health + (level-1)*5 → sức bền tối đa trong ngày
 *  Damage       = 8  + Σ fashion.damage + (level-1)*2 → Bụi Đời
 *  Defense      = 5  + Σ fashion.defense + (level-1)*2 → Bụi Đời
 *  Reputation   = điểm tích lũy (phục vụ tốt +, bị phạt −) → mở khu, khách VIP
 *  Level        = từ Experience: cần 100 + (level-1)*60 XP cho cấp kế
 */

export interface District {
  id: string;
  name: string;
  desc: string;
  rentPerDay: number;      // tiền thuê mặt bằng/ngày (chi phí vận hành)
  customerMul: number;     // hệ số lượng khách
  priceMul: number;        // hệ số giá khách chịu chi
  unlockLevel: number;
  unlockCost: number;      // phí mở khu (0 = mở sẵn)
  skyTint: [number, number, number];
  buildingPalette: Array<[number, number, number]>;
}

/** Khu phố mở rộng data-driven: thêm khu = thêm 1 dòng ở đây. */
export const DISTRICTS: District[] = [
  {
    id: "khu1", name: "Khu phố 1 — Phố Chợ Lớn", desc: "Phố cũ thân quen, khách học sinh và bà con xóm giềng.",
    rentPerDay: 20000, customerMul: 1.0, priceMul: 1.0, unlockLevel: 1, unlockCost: 0,
    skyTint: [0.45, 0.68, 0.96],
    buildingPalette: [[0.98, 0.85, 0.55], [0.96, 0.75, 0.5], [0.85, 0.92, 0.8], [0.98, 0.8, 0.7], [0.8, 0.88, 0.95], [0.97, 0.9, 0.65]],
  },
  {
    id: "khu2", name: "Khu phố 2 — Phố Văn Phòng", desc: "Dân văn phòng đông, chịu chi hơn nhưng thuê mặt bằng đắt.",
    rentPerDay: 60000, customerMul: 1.35, priceMul: 1.25, unlockLevel: 3, unlockCost: 300000,
    skyTint: [0.5, 0.72, 0.97],
    buildingPalette: [[0.85, 0.9, 0.97], [0.95, 0.88, 0.75], [0.8, 0.92, 0.88], [0.97, 0.82, 0.72], [0.88, 0.85, 0.95], [0.93, 0.95, 0.8]],
  },
  {
    id: "khu3", name: "Khu phố 3 — Phố Du Lịch", desc: "Khách du lịch tấp nập, giá nào cũng gật đầu nếu đẹp mắt.",
    rentPerDay: 150000, customerMul: 1.7, priceMul: 1.6, unlockLevel: 6, unlockCost: 1200000,
    skyTint: [0.42, 0.66, 0.98],
    buildingPalette: [[0.99, 0.8, 0.45], [0.95, 0.65, 0.55], [0.7, 0.9, 0.85], [0.98, 0.85, 0.6], [0.85, 0.75, 0.95], [0.99, 0.9, 0.7]],
  },
];

export interface StallTier {
  name: string;
  cost: number;          // phí nâng lên bậc này (bậc 0 = 0)
  capacityMul: number;   // nhân maxStack tồn kho
  serveMul: number;      // nhân tốc độ phục vụ
  customerMul: number;   // nhân lượng khách ghé
  shelfSlots: number;    // số món bày lên kệ tối đa
  desc: string;
}

/** Nâng cấp xe/gian hàng 4 bậc. */
export const STALL_TIERS: StallTier[] = [
  { name: "Gánh hàng", cost: 0, capacityMul: 1, serveMul: 1, customerMul: 1, shelfSlots: 4, desc: "Đôi quang gánh tre, bắt đầu từ con số 0." },
  { name: "Xe đẩy", cost: 250000, capacityMul: 1.6, serveMul: 1.25, customerMul: 1.15, shelfSlots: 6, desc: "Xe đẩy inox sáng bóng, chứa được nhiều hàng hơn." },
  { name: "Sạp dù", cost: 800000, capacityMul: 2.4, serveMul: 1.5, customerMul: 1.35, shelfSlots: 8, desc: "Sạp có dù che mưa nắng, khách đứng chờ thoải mái." },
  { name: "Ki-ốt", cost: 2500000, capacityMul: 4, serveMul: 2, customerMul: 1.7, shelfSlots: 12, desc: "Ki-ốt cố định mặt phố, đẳng cấp ông/bà chủ." },
];

export interface Decor {
  id: string; name: string; emoji: string; cost: number; desc: string;
  customerMul: number; patienceMul: number; raoCooldownMul: number;
}

export const DECORS: Decor[] = [
  { id: "du-dep", name: "Dù sọc đẹp", emoji: "⛱️", cost: 120000, desc: "Dù sọc màu nổi bật, khách +10%.", customerMul: 1.1, patienceMul: 1, raoCooldownMul: 1 },
  { id: "den-long", name: "Đèn lồng", emoji: "🏮", cost: 180000, desc: "Đèn lồng lung linh buổi tối, khách kiên nhẫn +25%.", customerMul: 1, patienceMul: 1.25, raoCooldownMul: 1 },
  { id: "loa-rao", name: "Loa rao xịn", emoji: "📣", cost: 300000, desc: "Loa rao vang xa, hồi chiêu rao hàng giảm 40%.", customerMul: 1, patienceMul: 1, raoCooldownMul: 0.6 },
  { id: "ghe-nhua", name: "Ghế nhựa xanh đỏ", emoji: "🪑", cost: 80000, desc: "Bộ ghế nhựa thấp huyền thoại, khách +5%, kiên nhẫn +10%.", customerMul: 1.05, patienceMul: 1.1, raoCooldownMul: 1 },
];

export type FashionSlot = "hat" | "glasses" | "top" | "shoes" | "accessory";

export interface FashionItem {
  id: string; name: string; slot: FashionSlot; emoji: string; cost: number;
  color: [number, number, number];
  beauty: number; intelligence: number; health: number; damage: number; defense: number;
  desc: string;
}

export const FASHION: FashionItem[] = [
  { id: "non-la", name: "Nón lá", slot: "hat", emoji: "👒", cost: 30000, color: [0.92, 0.82, 0.55], beauty: 4, intelligence: 0, health: 4, damage: 0, defense: 1, desc: "Nón lá quê hương, che nắng bán hàng cả ngày." },
  { id: "mu-luoi-do", name: "Mũ lưỡi trai đỏ", slot: "hat", emoji: "🧢", cost: 80000, color: [0.9, 0.25, 0.25], beauty: 7, intelligence: 0, health: 2, damage: 1, defense: 0, desc: "Mũ đỏ nổi bật giữa phố." },
  { id: "mu-cowboy", name: "Mũ cao bồi", slot: "hat", emoji: "🤠", cost: 220000, color: [0.55, 0.38, 0.22], beauty: 12, intelligence: 0, health: 3, damage: 3, defense: 1, desc: "Phong cách bụi đời chợ cá chính hiệu." },
  { id: "kinh-can", name: "Kính cận tri thức", slot: "glasses", emoji: "👓", cost: 120000, color: [0.2, 0.2, 0.25], beauty: 3, intelligence: 10, health: 0, damage: 0, defense: 0, desc: "Đeo kính tính tiền nhanh như chớp." },
  { id: "kinh-ram", name: "Kính râm ngầu", slot: "glasses", emoji: "🕶️", cost: 200000, color: [0.12, 0.12, 0.15], beauty: 12, intelligence: 2, health: 0, damage: 2, defense: 0, desc: "Ngầu tới mức khách tự ghé mua." },
  { id: "ao-ba-lo", name: "Áo ba lỗ mát mẻ", slot: "top", emoji: "🎽", cost: 50000, color: [0.95, 0.95, 0.92], beauty: 3, intelligence: 0, health: 8, damage: 2, defense: 0, desc: "Mát mẻ đẩy xe giữa trưa nắng." },
  { id: "ao-so-mi", name: "Áo sơ mi lịch sự", slot: "top", emoji: "👔", cost: 180000, color: [0.75, 0.85, 0.98], beauty: 10, intelligence: 6, health: 2, damage: 0, defense: 1, desc: "Lịch sự như dân văn phòng, khách VIP tin tưởng." },
  { id: "ao-dai-cach-tan", name: "Áo dài cách tân", slot: "top", emoji: "🥻", cost: 450000, color: [0.92, 0.35, 0.45], beauty: 20, intelligence: 4, health: 4, damage: 0, defense: 2, desc: "Duyên dáng phố Việt, ai đi qua cũng ngoái nhìn." },
  { id: "dep-lao", name: "Dép lào", slot: "shoes", emoji: "🩴", cost: 20000, color: [0.3, 0.7, 0.85], beauty: 1, intelligence: 0, health: 5, damage: 1, defense: 0, desc: "Dép lào chạy đuổi khách ăn quỵt là số một." },
  { id: "giay-vai", name: "Giày vải trắng", slot: "shoes", emoji: "👟", cost: 150000, color: [0.96, 0.96, 0.96], beauty: 8, intelligence: 0, health: 10, damage: 2, defense: 1, desc: "Êm chân đứng bán cả ngày không mỏi." },
  { id: "giay-da", name: "Giày da bóng", slot: "shoes", emoji: "👞", cost: 380000, color: [0.4, 0.25, 0.15], beauty: 14, intelligence: 3, health: 6, damage: 3, defense: 3, desc: "Giày da bóng loáng, đẳng cấp ông chủ." },
  { id: "khan-ran", name: "Khăn rằn", slot: "accessory", emoji: "🧣", cost: 60000, color: [0.25, 0.25, 0.3], beauty: 5, intelligence: 2, health: 6, damage: 1, defense: 2, desc: "Khăn rằn miền Tây, lau mồ hôi tiện lợi." },
  { id: "dong-ho", name: "Đồng hồ vàng", slot: "accessory", emoji: "⌚", cost: 600000, color: [0.95, 0.78, 0.25], beauty: 18, intelligence: 5, health: 0, damage: 0, defense: 2, desc: "Đồng hồ vàng chói, dân anh chị cũng phải nể." },
  { id: "ba-lo", name: "Ba lô đựng hàng", slot: "accessory", emoji: "🎒", cost: 140000, color: [0.35, 0.6, 0.4], beauty: 4, intelligence: 4, health: 12, damage: 0, defense: 3, desc: "Đựng thêm hàng, sức bền tăng rõ rệt." },
];

export interface NeighborDef {
  id: string; name: string; stallName: string; specialty: string;
  shirt: [number, number, number]; skin: [number, number, number]; hair: [number, number, number];
  level: number; reputation: number; lines: string[]; tease: string[];
}

export const NEIGHBORS: NeighborDef[] = [
  { id: "co-ba", name: "Cô Ba trái cây", stallName: "Sạp trái cây Cô Ba", specialty: "Trái cây", shirt: [0.95, 0.55, 0.25], skin: [0.98, 0.8, 0.65], hair: [0.25, 0.18, 0.12], level: 5, reputation: 120,
    lines: ["Xoài cát mới về nè con, ngọt lịm luôn!", "Bán buôn gì mà mặt buồn vậy, cười lên coi!"],
    tease: ["Ê, hôm nay rao nhỏ nhỏ thôi cho cô bán với chứ!", "Khách của cô mà qua bên con là cô giận đó nghen!"] },
  { id: "anh-tu", name: "Anh Tư hủ tiếu", stallName: "Xe hủ tiếu Anh Tư", specialty: "Hủ tiếu gõ", shirt: [0.3, 0.55, 0.9], skin: [0.95, 0.75, 0.58], hair: [0.15, 0.12, 0.1], level: 7, reputation: 210,
    lines: ["Hủ tiếu gõ đây, gõ một cái là có tô nóng hổi!", "Nước lèo hôm nay ngọt xương lắm đó."],
    tease: ["Loa của chú to hơn loa của anh rồi đó!", "Bán chậm thôi, để anh còn có khách nữa chứ."] },
  { id: "chi-nam", name: "Chị Năm quần áo", stallName: "Sạp quần áo Chị Năm", specialty: "Thời trang", shirt: [0.92, 0.4, 0.6], skin: [0.99, 0.83, 0.68], hair: [0.35, 0.2, 0.12], level: 6, reputation: 180,
    lines: ["Áo mới về đủ size nè em ơi!", "Mặc đẹp thì bán hàng mới đông khách chứ."],
    tease: ["Áo em mặc hôm nay đẹp đó, mua ở sạp chị hả?", "Đừng có rao át tiếng chị nha cưng."] },
  { id: "chu-sau", name: "Chú Sáu giày dép", stallName: "Sạp giày dép Chú Sáu", specialty: "Giày dép", shirt: [0.4, 0.75, 0.45], skin: [0.93, 0.72, 0.55], hair: [0.5, 0.5, 0.5], level: 8, reputation: 260,
    lines: ["Dép tổ ong bền vô đối, đi 10 năm chưa đứt!", "Giày mới về, thử thoải mái đi cháu."],
    tease: ["Chạy đuổi khách ăn quỵt nhớ mang dép của chú!", "Bán được nhiều nhớ qua ủng hộ chú đôi dép nha."] },
  { id: "ba-bay", name: "Bà Bảy nước mía", stallName: "Xe nước mía Bà Bảy", specialty: "Nước mía", shirt: [0.65, 0.45, 0.85], skin: [0.97, 0.79, 0.63], hair: [0.75, 0.75, 0.75], level: 4, reputation: 150,
    lines: ["Nước mía ép tắc mát lạnh đây con ơi!", "Nắng vầy làm ly nước mía là tỉnh người."],
    tease: ["Trời nắng khách qua bà hết, con ráng chịu nghen!", "Rao vừa vừa thôi, bà già rồi nghe không kịp."] },
];

export interface FighterDef {
  id: string; name: string; title: string; level: number;
  damage: number; defense: number; health: number; beauty: number; intelligence: number;
  rewardCash: number; rewardRep: number; shirt: [number, number, number]; quote: string;
}

/** Đối thủ Bụi Đời Chợ Cá — đấu chỉ số minh bạch (luật gốc chưa xác minh). */
export const FIGHTERS: FighterDef[] = [
  { id: "ty-chuot", name: "Tý Chuột", title: "Tay sai chợ cá", level: 1, damage: 7, defense: 3, health: 45, beauty: 5, intelligence: 4, rewardCash: 30000, rewardRep: 5, shirt: [0.55, 0.55, 0.6], quote: "Mới ra chợ mà đòi đấu với tao hả?" },
  { id: "beo-xeo", name: "Béo Xẹo", title: "Đàn anh bến cá", level: 3, damage: 12, defense: 7, health: 80, beauty: 8, intelligence: 6, rewardCash: 80000, rewardRep: 12, shirt: [0.85, 0.5, 0.25], quote: "Cân nặng của tao là vũ khí đó!" },
  { id: "chi-dai", name: "Chị Đại Loan", title: "Bà trùm sạp cá", level: 5, damage: 17, defense: 11, health: 110, beauty: 22, intelligence: 14, rewardCash: 180000, rewardRep: 25, shirt: [0.9, 0.3, 0.45], quote: "Chợ này chị nói một là một!" },
  { id: "hai-lua", name: "Hải Lúa", title: "Cao thủ võ cổ truyền", level: 7, damage: 23, defense: 15, health: 140, beauty: 12, intelligence: 18, rewardCash: 350000, rewardRep: 45, shirt: [0.3, 0.6, 0.4], quote: "Ra đòn đi, ta chờ lâu rồi." },
  { id: "ong-trum", name: "Ông Trùm Chợ Cá", title: "Huyền thoại bụi đời", level: 10, damage: 32, defense: 22, health: 200, beauty: 20, intelligence: 25, rewardCash: 800000, rewardRep: 100, shirt: [0.2, 0.2, 0.28], quote: "Ba mươi năm nay chưa ai qua mặt được ta." },
];

export interface QuestDef {
  id: string; name: string; desc: string; metric: "served" | "revenue" | "items" | "rao" | "gift" | "battleWin";
  target: number; rewardCash: number; rewardXp: number;
}

export const DAILY_QUESTS: QuestDef[] = [
  { id: "q-serve", name: "Phục vụ tận tình", desc: "Phục vụ khách trong ngày", metric: "served", target: 15, rewardCash: 50000, rewardXp: 30 },
  { id: "q-rev", name: "Doanh thu bùng nổ", desc: "Đạt doanh thu trong ngày", metric: "revenue", target: 300000, rewardCash: 80000, rewardXp: 40 },
  { id: "q-items", name: "Bán chạy như tôm tươi", desc: "Bán số món trong ngày", metric: "items", target: 20, rewardCash: 60000, rewardXp: 35 },
  { id: "q-rao", name: "Loa rao vang phố", desc: "Rao hàng phá chợ hàng xóm", metric: "rao", target: 3, rewardCash: 30000, rewardXp: 20 },
];

export interface AchievementDef {
  id: string; name: string; desc: string; metric: "totalServed" | "totalRevenue" | "level" | "rep" | "battleWins" | "gifts";
  target: number; rewardCash: number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "a-serve100", name: "Chủ quán thân thiện", desc: "Phục vụ tổng 100 khách", metric: "totalServed", target: 100, rewardCash: 100000 },
  { id: "a-rev1m", name: "Triệu phú vỉa hè", desc: "Tổng doanh thu 1.000.000đ", metric: "totalRevenue", target: 1000000, rewardCash: 200000 },
  { id: "a-level5", name: "Tay buôn có số má", desc: "Đạt cấp 5", metric: "level", target: 5, rewardCash: 150000 },
  { id: "a-rep200", name: "Danh tiếng lẫy lừng", desc: "Danh tiếng đạt 200", metric: "rep", target: 200, rewardCash: 200000 },
  { id: "a-battle5", name: "Bụi đời chợ cá", desc: "Thắng 5 trận Bụi Đời", metric: "battleWins", target: 5, rewardCash: 250000 },
  { id: "a-gift10", name: "Hàng xóm tốt bụng", desc: "Tặng quà 10 lần", metric: "gifts", target: 10, rewardCash: 80000 },
];

export const AREAS = [
  { id: "street", name: "Khu phố", emoji: "🏘️" },
  { id: "market", name: "Chợ đầu mối", emoji: "🧺" },
  { id: "fashion", name: "Thời trang", emoji: "👗" },
  { id: "cafe", name: "Cà phê", emoji: "☕" },
  { id: "buidoi", name: "Bụi Đời", emoji: "🐟" },
] as const;
export type AreaId = (typeof AREAS)[number]["id"];

/** Cân bằng chung. */
export const BALANCE = {
  startCash: 500000,
  dayStartHour: 6,
  dayEndHour: 22,
  dayLengthSec: 300,          // 1 ngày game = 300 giây thật
  transportFee: 15000,        // phí vận chuyển mỗi đơn chợ đầu mối
  stallSlotCost: 100000,      // mua vị trí gian hàng lần đầu
  priceTiers: [
    { id: "re", name: "Rẻ", mul: 0.8, buyChance: 1.25 },
    { id: "vua", name: "Vừa", mul: 1.0, buyChance: 1.0 },
    { id: "chat", name: "Chát", mul: 1.4, buyChance: 0.62 },
  ],
  raoCooldownSec: 25,
  policeFineBase: 50000,
  trafficFine: 50000,         // xe đâm: tiền thuốc + phạt đi ẩu dưới lòng đường
  trafficInvulnSec: 2,        // bất tử sau khi bị xe đâm, tránh trừ liên tục
  cafeRegenPerSec: 2.5,      // ở quán cà phê hồi sức bền/giây
  baoKeFeeBase: 40000,
  defaultWs: "ws://localhost:8084/ws",
};
