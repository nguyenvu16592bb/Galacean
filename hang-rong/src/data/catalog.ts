/**
 * data/catalog.ts — Danh mục mặt hàng (data-driven, tách khỏi logic).
 * 12 món đầu có icon ảnh tự tạo trong assets/img/goods.webp (lưới 4 cột × 3 hàng,
 * thứ tự: kem chuối, bắp luộc, bánh mì, hủ tiếu / nước mía, trà đá, xôi, bánh
 * tráng trộn / chè, áo thun, dép, giày). Món còn lại dùng emoji.
 * Giá nhập/bán gốc khớp catalog phía server Go (server validate giao dịch).
 */
export type Category =
  | "Food" | "Drinks" | "Fruits" | "Vegetables" | "Household"
  | "Fashion" | "Shoes" | "Accessories" | "Special";

export const CATEGORY_LABEL: Record<Category, string> = {
  Food: "Đồ ăn", Drinks: "Đồ uống", Fruits: "Trái cây", Vegetables: "Rau củ",
  Household: "Gia dụng", Fashion: "Thời trang", Shoes: "Giày dép",
  Accessories: "Phụ kiện", Special: "Đặc biệt",
};

export interface Good {
  id: string;
  name: string;
  category: Category;
  /** Chỉ số ô trong goods.webp (0..11) hoặc -1 nếu dùng emoji. */
  iconCell: number;
  emoji: string;
  /** Màu khối 3D khi bày trên kệ [r,g,b] 0..1. */
  color: [number, number, number];
  cost: number;      // giá nhập gốc (đồng)
  price: number;     // giá bán gốc (đồng)
  serveSec: number;  // thời gian phục vụ cơ bản
  maxStack: number;  // tồn kho tối đa mỗi món (nhân hệ số sức chứa xe/sạp)
  rarity: "Thường" | "Khá" | "Hiếm" | "Quý";
  unlockLevel: number;
  desc: string;
}

export const GOODS: Good[] = [
  { id: "kem-chuoi", name: "Kem chuối", category: "Food", iconCell: 0, emoji: "🍌", color: [0.98, 0.9, 0.6], cost: 3000, price: 7000, serveSec: 0.8, maxStack: 60, rarity: "Thường", unlockLevel: 1, desc: "Kem chuối đậu phộng mát lạnh, học sinh mê tít." },
  { id: "bap-luoc", name: "Bắp luộc", category: "Food", iconCell: 1, emoji: "🌽", color: [0.98, 0.8, 0.2], cost: 4000, price: 8000, serveSec: 0.9, maxStack: 60, rarity: "Thường", unlockLevel: 1, desc: "Bắp nếp luộc nóng hổi, thơm lừng góc phố." },
  { id: "banh-mi", name: "Bánh mì thịt", category: "Food", iconCell: 2, emoji: "🥖", color: [0.9, 0.65, 0.35], cost: 8000, price: 15000, serveSec: 1.2, maxStack: 50, rarity: "Thường", unlockLevel: 1, desc: "Ổ bánh mì giòn rụm, pate chả lụa đầy đặn." },
  { id: "hu-tieu", name: "Hủ tiếu gõ", category: "Food", iconCell: 3, emoji: "🍜", color: [0.85, 0.4, 0.3], cost: 15000, price: 30000, serveSec: 2.0, maxStack: 40, rarity: "Khá", unlockLevel: 2, desc: "Tô hủ tiếu gõ huyền thoại, nước lèo ngọt xương." },
  { id: "nuoc-mia", name: "Nước mía", category: "Drinks", iconCell: 4, emoji: "🧃", color: [0.65, 0.9, 0.35], cost: 5000, price: 10000, serveSec: 1.0, maxStack: 60, rarity: "Thường", unlockLevel: 1, desc: "Ly nước mía ép tắc, giải khát ngày nắng gắt." },
  { id: "tra-da", name: "Trà đá", category: "Drinks", iconCell: 5, emoji: "🍵", color: [0.8, 0.5, 0.2], cost: 1000, price: 3000, serveSec: 0.5, maxStack: 100, rarity: "Thường", unlockLevel: 1, desc: "Trà đá vỉa hè quốc dân, rẻ mà đông khách." },
  { id: "xoi", name: "Xôi gà", category: "Food", iconCell: 6, emoji: "🍙", color: [0.95, 0.85, 0.3], cost: 7000, price: 14000, serveSec: 1.1, maxStack: 50, rarity: "Thường", unlockLevel: 1, desc: "Gói xôi lá chuối, gà xé hành phi thơm phức." },
  { id: "banh-trang-tron", name: "Bánh tráng trộn", category: "Food", iconCell: 7, emoji: "🥗", color: [0.95, 0.6, 0.35], cost: 8000, price: 16000, serveSec: 1.4, maxStack: 50, rarity: "Khá", unlockLevel: 2, desc: "Bánh tráng trộn xoài, trứng cút, khô bò cay cay." },
  { id: "che-dau-xanh", name: "Chè đậu xanh", category: "Food", iconCell: 8, emoji: "🍧", color: [0.6, 0.85, 0.5], cost: 6000, price: 12000, serveSec: 0.9, maxStack: 50, rarity: "Thường", unlockLevel: 2, desc: "Chén chè đậu xanh nước cốt dừa béo ngậy." },
  { id: "ao-thun", name: "Áo thun", category: "Fashion", iconCell: 9, emoji: "👕", color: [0.3, 0.6, 0.95], cost: 40000, price: 80000, serveSec: 2.5, maxStack: 30, rarity: "Khá", unlockLevel: 3, desc: "Áo thun cotton đủ màu, bày sạp là hút mắt." },
  { id: "dep-to-ong", name: "Dép tổ ong", category: "Shoes", iconCell: 10, emoji: "🩴", color: [0.2, 0.8, 0.7], cost: 15000, price: 35000, serveSec: 1.8, maxStack: 40, rarity: "Thường", unlockLevel: 3, desc: "Đôi dép tổ ong huyền thoại, bền vô đối." },
  { id: "giay-the-thao", name: "Giày thể thao", category: "Shoes", iconCell: 11, emoji: "👟", color: [0.95, 0.95, 0.95], cost: 120000, price: 220000, serveSec: 3.5, maxStack: 20, rarity: "Hiếm", unlockLevel: 5, desc: "Giày chạy bộ êm chân, khách VIP mới dám hỏi." },
  { id: "xoai-cat", name: "Xoài cát", category: "Fruits", iconCell: -1, emoji: "🥭", color: [0.98, 0.75, 0.25], cost: 10000, price: 20000, serveSec: 1.0, maxStack: 50, rarity: "Thường", unlockLevel: 2, desc: "Xoài cát chín cây vàng ươm, ngọt lịm." },
  { id: "nuoc-cam", name: "Nước cam vắt", category: "Drinks", iconCell: -1, emoji: "🍊", color: [0.98, 0.6, 0.2], cost: 8000, price: 16000, serveSec: 1.2, maxStack: 50, rarity: "Thường", unlockLevel: 2, desc: "Cam vắt nguyên chất, bổ sung vitamin C." },
  { id: "ca-chua", name: "Cà chua vườn", category: "Vegetables", iconCell: -1, emoji: "🍅", color: [0.9, 0.25, 0.2], cost: 6000, price: 12000, serveSec: 0.8, maxStack: 60, rarity: "Thường", unlockLevel: 2, desc: "Cà chua đỏ mọng, các bà nội trợ săn đón." },
  { id: "trung-ga", name: "Trứng gà ta", category: "Household", iconCell: -1, emoji: "🥚", color: [0.97, 0.92, 0.8], cost: 3000, price: 6000, serveSec: 0.7, maxStack: 80, rarity: "Thường", unlockLevel: 1, desc: "Trứng gà ta lòng đỏ au, bán theo chục càng lời." },
  { id: "mi-goi", name: "Mì gói", category: "Household", iconCell: -1, emoji: "🍥", color: [0.95, 0.55, 0.2], cost: 3500, price: 7000, serveSec: 0.6, maxStack: 80, rarity: "Thường", unlockLevel: 1, desc: "Mì gói cứu đói sinh viên cuối tháng." },
  { id: "ca-phe", name: "Cà phê sữa đá", category: "Drinks", iconCell: -1, emoji: "☕", color: [0.45, 0.3, 0.2], cost: 8000, price: 18000, serveSec: 1.5, maxStack: 50, rarity: "Khá", unlockLevel: 3, desc: "Ly cà phê sữa đá đậm đà, dân văn phòng nghiện." },
  { id: "sinh-to-bo", name: "Sinh tố bơ", category: "Drinks", iconCell: -1, emoji: "🥑", color: [0.5, 0.8, 0.4], cost: 12000, price: 25000, serveSec: 1.8, maxStack: 40, rarity: "Khá", unlockLevel: 4, desc: "Sinh tố bơ sáp béo mịn, chị em rất chuộng." },
  { id: "banh-flan", name: "Bánh flan", category: "Food", iconCell: -1, emoji: "🍮", color: [0.98, 0.85, 0.45], cost: 6000, price: 13000, serveSec: 0.8, maxStack: 50, rarity: "Thường", unlockLevel: 3, desc: "Bánh flan caramel mềm mịn, ăn là ghiền." },
  { id: "mu-luoi-trai", name: "Mũ lưỡi trai", category: "Accessories", iconCell: -1, emoji: "🧢", color: [0.25, 0.45, 0.9], cost: 25000, price: 55000, serveSec: 2.0, maxStack: 30, rarity: "Khá", unlockLevel: 4, desc: "Mũ lưỡi trai che nắng, học sinh đội là chất." },
  { id: "kinh-mat", name: "Kính mát", category: "Accessories", iconCell: -1, emoji: "🕶️", color: [0.2, 0.2, 0.25], cost: 30000, price: 70000, serveSec: 2.2, maxStack: 30, rarity: "Hiếm", unlockLevel: 5, desc: "Kính mát thời trang, đeo vào ngầu hẳn." },
  { id: "quan-short", name: "Quần short", category: "Fashion", iconCell: -1, emoji: "🩳", color: [0.35, 0.55, 0.85], cost: 50000, price: 100000, serveSec: 2.8, maxStack: 25, rarity: "Khá", unlockLevel: 5, desc: "Quần short kaki mát mẻ mùa hè." },
  { id: "tui-xach", name: "Túi xách", category: "Accessories", iconCell: -1, emoji: "👜", color: [0.75, 0.45, 0.3], cost: 80000, price: 160000, serveSec: 3.2, maxStack: 20, rarity: "Hiếm", unlockLevel: 6, desc: "Túi xách da mềm, khách nữ dừng lại là mua." },
  { id: "do-choi", name: "Đồ chơi trẻ em", category: "Special", iconCell: -1, emoji: "🧸", color: [0.95, 0.55, 0.65], cost: 20000, price: 45000, serveSec: 1.6, maxStack: 30, rarity: "Khá", unlockLevel: 4, desc: "Gấu bông, xe đồ chơi — trẻ em kéo ba mẹ lại." },
  { id: "hoa-tuoi", name: "Hoa tươi", category: "Special", iconCell: -1, emoji: "💐", color: [0.95, 0.45, 0.6], cost: 15000, price: 35000, serveSec: 1.4, maxStack: 30, rarity: "Khá", unlockLevel: 4, desc: "Bó hoa tươi rực rỡ, ngày lễ bán không kịp gói." },
];

export const GOOD_BY_ID: Record<string, Good> = Object.fromEntries(GOODS.map((g) => [g.id, g]));

/** CSS background-position cho ô icon trong goods.webp (lưới 4×3). */
export function iconStyle(g: Good, base = ""): string {
  if (g.iconCell < 0) return "";
  const col = g.iconCell % 4;
  const row = Math.floor(g.iconCell / 4);
  return `background-image:url(${base}assets/img/goods.webp);background-size:400% 300%;background-position:${(col / 3) * 100}% ${(row / 2) * 100}%;`;
}

/**
 * Icon mặt hàng có lớp dự phòng: emoji + tên luôn nằm dưới lớp sprite.
 * goods.webp tải được -> sprite che emoji; ảnh 404 (vd Pages chưa có binary)
 * -> lớp sprite trong suốt, emoji + tên hiện rõ, không ô trống/vỡ hình.
 * base="../" cho trang trong mapgame/.
 */
export function goodIconHtml(g: Good, base = "", cls = "good-icon"): string {
  const [r, gg, b] = g.color;
  const tint = `background:linear-gradient(145deg,rgba(${Math.round(r*255)},${Math.round(gg*255)},${Math.round(b*255)},.38),rgba(255,255,255,.92));`;
  const sprite = g.iconCell >= 0
    ? `<span class="good-sprite" style="${iconStyle(g, base)}"></span>` : "";
  return `<div class="${cls}" style="${tint}" title="${g.name}" role="img" aria-label="${g.name}">` +
    `<span class="good-emoji">${g.emoji}</span>${sprite}` +
    `<span class="good-fallback-name">${g.name}</span></div>`;
}

// Phát hiện goods.webp lỗi tải 1 lần -> gắn class để CSS hiện tên hàng dưới emoji.
if (typeof document !== "undefined" && typeof Image !== "undefined") {
  const probe = new Image();
  probe.onerror = () => document.documentElement.classList.add("no-goods-img");
  probe.src = (location.pathname.includes("/mapgame/") ? "../" : "") + "assets/img/goods.webp";
}
