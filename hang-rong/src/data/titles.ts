/**
 * data/titles.ts — Hệ danh hiệu Bụi Đời Chợ Lớn cấp 1→200 (30 danh hiệu).
 * Cấp là điều kiện chính; mỗi danh hiệu có màu/hào quang theo bậc hiếm và
 * thưởng tiền nhận 1 lần (server validate khi online, xem server-go/titles.go
 * — bảng id/cấp/thưởng ở Go phải khớp file này).
 */
export const MAX_LEVEL = 200;

export interface TitleDef {
  id: string;
  name: string;
  level: number;      // cấp yêu cầu
  icon: string;
  desc: string;
  reward: number;     // tiền thưởng nhận 1 lần khi mở khóa
}

export const TITLES: TitleDef[] = [
  { id: "tan-binh", name: "Tân Binh Chợ Lớn", level: 1, icon: "🌱", desc: "Mới đặt chân tới Chợ Lớn, gánh hàng còn thơm mùi tre.", reward: 0 },
  { id: "ganh-rong", name: "Gánh Hàng Rong", level: 3, icon: "🧺", desc: "Gánh hàng đi khắp phố, rao một tiếng cả hẻm nghe.", reward: 3000 },
  { id: "bui-doi-tap-su", name: "Bụi Đời Tập Sự", level: 5, icon: "👣", desc: "Biết né công an, biết chỗ khách đông giờ tan tầm.", reward: 5000 },
  { id: "ban-hang-via-he", name: "Dân Buôn Vỉa Hè", level: 8, icon: "🛒", desc: "Vỉa hè là nhà, khách quen gọi tên nhớ mặt.", reward: 8000 },
  { id: "bui-doi-cho-lon", name: "Bụi Đời Chợ Lớn", level: 10, icon: "🏮", desc: "Danh hiệu bụi đời chính hiệu của khu chợ lớn nhất phố.", reward: 12000 },
  { id: "rao-hang-dinh", name: "Giọng Rao Vàng", level: 13, icon: "📣", desc: "Rao tới đâu khách kéo tới đó, không cần loa.", reward: 15000 },
  { id: "chu-sap-nho", name: "Chủ Sạp Nhỏ", level: 16, icon: "🏪", desc: "Có gian hàng đàng hoàng, mưa nắng không còn chạy.", reward: 20000 },
  { id: "anh-chi-khu-pho", name: "Anh Chị Khu Phố", level: 20, icon: "😎", desc: "Hàng xóm nể, khách lạ cũng phải hỏi đường qua bạn.", reward: 30000 },
  { id: "tay-buon-cho", name: "Tay Buôn Chợ Đầu Mối", level: 25, icon: "📦", desc: "Nhìn giá nhập biết ngay hôm nay lời hay lỗ.", reward: 40000 },
  { id: "trum-sap-hang", name: "Trùm Sạp Hàng", level: 30, icon: "👑", desc: "Một dãy sạp nghe tên là biết hàng ngon giá thật.", reward: 55000 },
  { id: "dai-ca-via-he", name: "Đại Ca Vỉa Hè", level: 35, icon: "🦁", desc: "Đứng đầu hẻm, bảo kê cũng phải chào một tiếng.", reward: 70000 },
  { id: "chu-cho-dem", name: "Chúa Chợ Đêm", level: 40, icon: "🌙", desc: "Chợ đêm lên đèn là sân nhà của bạn.", reward: 85000 },
  { id: "vua-rao-hang", name: "Vua Rao Hàng", level: 45, icon: "🎤", desc: "Một tiếng rao bán sạch gánh trước giờ cơm tối.", reward: 100000 },
  { id: "ong-bau-khu-pho", name: "Ông Bầu Khu Phố", level: 50, icon: "🎩", desc: "Chuyện lớn chuyện nhỏ trong khu đều qua tay bạn.", reward: 130000 },
  { id: "trum-cho-lon", name: "Trùm Chợ Lớn", level: 60, icon: "🐉", desc: "Tên tuổi phủ khắp các khu phố, sạp nào cũng nể.", reward: 170000 },
  { id: "dai-gia-via-he", name: "Đại Gia Vỉa Hè", level: 70, icon: "💎", desc: "Giàu từ gánh hàng rong, ai nghe cũng phải trầm trồ.", reward: 220000 },
  { id: "huyen-thoai-cho", name: "Huyền Thoại Chợ Cá", level: 80, icon: "⚔️", desc: "Bụi đời chợ cá nghe tên là tránh đường.", reward: 280000 },
  { id: "ba-chu-cho", name: "Bá Chủ Chợ Lớn", level: 90, icon: "🔥", desc: "Một mình cân cả khu chợ, giá cả theo ý bạn.", reward: 350000 },
  { id: "vo-lam-cho", name: "Võ Lâm Chợ Lớn", level: 100, icon: "🥋", desc: "Buôn bán giỏi, tỉ thí cũng không ai dám khinh.", reward: 450000 },
  { id: "thien-ha-de-nhat", name: "Đệ Nhất Hàng Rong", level: 110, icon: "🏆", desc: "Hàng rong khắp nơi đều lấy bạn làm gương.", reward: 550000 },
  { id: "chu-tich-cho", name: "Chủ Tịch Chợ Lớn", level: 120, icon: "🏛️", desc: "Hội buôn, khu phố, chợ đầu mối đều nghe tiếng bạn.", reward: 700000 },
  { id: "de-nhat-bui-doi", name: "Đệ Nhất Bụi Đời", level: 130, icon: "🌪️", desc: "Bụi đời chính tông, giang hồ chợ búa kính nể.", reward: 850000 },
  { id: "vuong-gia-cho", name: "Vương Giả Chợ Lớn", level: 140, icon: "♛", desc: "Đi tới đâu hào quang theo tới đó.", reward: 1000000 },
  { id: "thanh-cho-lon", name: "Thánh Chợ Lớn", level: 150, icon: "✨", desc: "Khách xa nghe danh tìm tới tận sạp.", reward: 1300000 },
  { id: "than-tai-cho", name: "Thần Tài Chợ Lớn", level: 160, icon: "🧧", desc: "Chạm vào món nào món đó bán chạy như tôm tươi.", reward: 1600000 },
  { id: "de-vuong-via-he", name: "Đế Vương Vỉa Hè", level: 170, icon: "👑", desc: "Vỉa hè là ngai vàng, gánh hàng là vương trượng.", reward: 2000000 },
  { id: "huyen-thoai-song", name: "Huyền Thoại Sống", level: 180, icon: "🌟", desc: "Chuyện về bạn được kể lại ở mọi quán trà đá.", reward: 2500000 },
  { id: "ba-vuong-cho-lon", name: "Bá Vương Chợ Lớn", level: 190, icon: "⚡", desc: "Một bước chân, cả chợ phải ngoái nhìn.", reward: 3200000 },
  { id: "phong-than-cho", name: "Phong Thần Chợ Lớn", level: 195, icon: "🪽", desc: "Gần chạm đỉnh, hào quang đã rực cả khu phố.", reward: 4000000 },
  { id: "ong-chu-huyen-thoai", name: "Ông Chủ Chợ Lớn Huyền Thoại", level: 200, icon: "🌈", desc: "Đỉnh cao tuyệt đối: Ông Chủ Chợ Lớn trong truyền thuyết.", reward: 6000000 },
];

export interface TitleTier {
  name: string;
  color: string;                       // màu chữ danh hiệu
  rgb: [number, number, number];       // màu hào quang/vòng
  glow: boolean;                       // phát sáng nhấp nháy
  rings: number;                       // số vòng pháp trận
  particles: number;                   // hạt sáng quanh người
  column: boolean;                     // cột sáng nhẹ
  radius: number;                      // bán kính vòng ngoài (m)
}

/** Bậc hiếm theo cấp yêu cầu của danh hiệu đang đeo. */
export function titleTier(level: number): TitleTier {
  if (level >= 170) return { name: "Huyền thoại", color: "#ffd700", rgb: [1, 0.82, 0.15], glow: true, rings: 3, particles: 26, column: true, radius: 0.95 };
  if (level >= 120) return { name: "Đỏ", color: "#ff5252", rgb: [1, 0.25, 0.2], glow: true, rings: 3, particles: 18, column: true, radius: 0.88 };
  if (level >= 80) return { name: "Vàng", color: "#ffb300", rgb: [1, 0.68, 0.05], glow: true, rings: 2, particles: 14, column: false, radius: 0.8 };
  if (level >= 50) return { name: "Tím", color: "#ba68c8", rgb: [0.66, 0.33, 0.97], glow: false, rings: 2, particles: 10, column: false, radius: 0.74 };
  if (level >= 25) return { name: "Xanh dương", color: "#42a5f5", rgb: [0.2, 0.6, 1], glow: false, rings: 2, particles: 6, column: false, radius: 0.68 };
  if (level >= 10) return { name: "Xanh lá", color: "#66bb6a", rgb: [0.3, 0.9, 0.45], glow: false, rings: 1, particles: 4, column: false, radius: 0.62 };
  return { name: "Thường", color: "#eceff1", rgb: [0.85, 0.9, 0.95], glow: false, rings: 1, particles: 0, column: false, radius: 0.55 };
}

/** Danh hiệu cao nhất đã mở ở cấp này. */
export function titleForLevel(level: number): TitleDef {
  let cur = TITLES[0];
  for (const t of TITLES) if (level >= t.level) cur = t;
  return cur;
}

export function titleById(id: string | undefined | null): TitleDef | null {
  if (!id) return null;
  return TITLES.find((t) => t.id === id) ?? null;
}

/** Danh hiệu đang đeo: chọn tay nếu đã mở, không thì danh hiệu cao nhất theo cấp. */
export function equippedTitle(level: number, selectedId?: string | null): TitleDef {
  const sel = titleById(selectedId);
  if (sel && level >= sel.level) return sel;
  return titleForLevel(level);
}

/** EXP cần để lên cấp tiếp theo (từ cấp `level`). Cấp 200 là tối đa. */
export function xpNeedFor(level: number): number {
  if (level >= MAX_LEVEL) return Number.POSITIVE_INFINITY;
  const l = Math.max(1, level) - 1;
  return Math.round(80 + l * 30 + Math.pow(l, 1.65) * 2);
}
