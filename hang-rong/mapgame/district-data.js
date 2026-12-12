/**
 * mapgame/district-data.js — Cấu hình 10 khu phố mapgame (data-driven).
 * Mỗi khu 1 file .html riêng (pho-co.html, cho-ben-thanh.html, …) dùng
 * chung engine district.js + common.js/css, cùng save/account, presence
 * online theo khu (area = id khu, sessionId riêng mỗi tab).
 * Mở khóa thật: cấp tối thiểu + phí mở khu (transact spend server
 * validate), lưu ở localStorage "hangrong.mapgame.districts.v1".
 */

export const DISTRICT_PROGRESS_KEY = "hangrong.mapgame.districts.v1";

export const MAPGAME_DISTRICTS = [
  {
    id: "pho-co", file: "pho-co.html", name: "Phố Cổ", emoji: "🏮",
    desc: "Nhà ống mái ngói, đèn lồng đỏ, khách thong thả ngắm phố.",
    area: "street", theme: "oldtown", timeLabel: "Chiều vàng",
    sky: [0.98, 0.72, 0.45], sun: [1.3, 1.05, 0.8], sunIntensity: 1.05,
    priceMul: 1.15, customerMul: 1.0, policeMul: 1.0, baokeFee: 40000, anquyt: 0.05,
    hotGoods: ["ca-phe", "banh-mi", "hoa-tuoi", "tra-da"],
    unlockLevel: 1, unlockCost: 0,
    event: { name: "🏮 Thắp đèn lồng", desc: "Khách đông + giá +20%" },
    quest: { sell: 8, reward: 60000, text: "Bán 8 món ở Phố Cổ" },
    ambient: { label: "Chuông gió phố cổ", freq: 880 },
    npcs: [
      { name: "Bà Tư nhà ống", shirt: [0.85, 0.4, 0.5], line: "Phố cổ bán chậm mà chắc, khách quen nhớ mặt nhau hết đó con." },
      { name: "Chú Hai đèn lồng", shirt: [0.9, 0.6, 0.2], line: "Tối thắp đèn lên là khách kéo tới chụp hình, nhớ bày hàng đẹp vào." },
      { name: "Cô Lan hoa tươi", shirt: [0.6, 0.8, 0.45], line: "Hoa tươi ở phố cổ bán chạy lắm, nhất là cuối tuần." },
    ],
  },
  {
    id: "lang-que", file: "lang-que.html", name: "Làng Quê — Chợ Quê", emoji: "🌾",
    desc: "Chợ quê sáng sớm, ruộng lúa xanh, bà con hiền lành ít ăn quỵt.",
    area: "market", theme: "village", timeLabel: "Sáng sớm",
    sky: [0.62, 0.85, 0.95], sun: [1.25, 1.18, 1.0], sunIntensity: 1.1,
    priceMul: 0.85, customerMul: 0.85, policeMul: 0.4, baokeFee: 15000, anquyt: 0.02,
    hotGoods: ["trung-ga", "ca-chua", "bap-luoc", "xoai-cat"],
    unlockLevel: 1, unlockCost: 0,
    event: { name: "🌾 Phiên chợ quê", desc: "Bà con đổ ra chợ + giá +20%" },
    quest: { sell: 8, reward: 45000, text: "Bán 8 món ở Chợ Quê" },
    ambient: { label: "Chim hót đồng quê", freq: 1320 },
    npcs: [
      { name: "Bác Năm ruộng lúa", shirt: [0.45, 0.7, 0.4], line: "Chợ quê họp sớm, bán trứng gà với cà chua là hết veo." },
      { name: "Thím Út bắp luộc", shirt: [0.95, 0.75, 0.3], line: "Ở quê ít công an, bày rộng thoải mái, bà con hiền khô." },
      { name: "Ông Ba xe đạp", shirt: [0.5, 0.6, 0.85], line: "Giá quê rẻ hơn phố nhưng bán đều tay, không lo ế." },
    ],
  },
  {
    id: "khu-chung-cu", file: "khu-chung-cu.html", name: "Khu Chung Cư", emoji: "🏢",
    desc: "Chung cư cao tầng, cư dân tan làm ghé mua đồ ăn tối.",
    area: "street", theme: "apartment", timeLabel: "Chiều tan làm",
    sky: [0.55, 0.72, 0.95], sun: [1.15, 1.1, 1.0], sunIntensity: 1.0,
    priceMul: 1.05, customerMul: 1.2, policeMul: 0.8, baokeFee: 35000, anquyt: 0.06,
    hotGoods: ["hu-tieu", "xoi", "nuoc-cam", "mi-goi"],
    unlockLevel: 2, unlockCost: 50000,
    event: { name: "🏢 Giờ tan làm", desc: "Cư dân ùa xuống sân + giá +20%" },
    quest: { sell: 10, reward: 70000, text: "Bán 10 món ở Khu Chung Cư" },
    ambient: { label: "Tiếng sân chung cư", freq: 660 },
    npcs: [
      { name: "Chị Hạnh block A", shirt: [0.9, 0.5, 0.65], line: "Tan làm là cả nhà đói, hủ tiếu xôi bán không kịp tay." },
      { name: "Bác bảo vệ Chung", shirt: [0.3, 0.45, 0.7], line: "Bày gọn gàng chút, ban quản lý hay đi kiểm tra lắm." },
      { name: "Anh Đức shipper", shirt: [0.25, 0.8, 0.45], line: "Giờ cao điểm thang máy đông, khách chờ ở sân mua đồ ăn luôn." },
    ],
  },
  {
    id: "khu-cong-nhan", file: "khu-cong-nhan.html", name: "Khu Công Nhân", emoji: "🏭",
    desc: "Cổng khu công nghiệp, công nhân tan ca đói bụng, giá bình dân bán số lượng.",
    area: "market", theme: "factory", timeLabel: "Ca tan tầm",
    sky: [0.75, 0.78, 0.85], sun: [1.2, 1.05, 0.85], sunIntensity: 0.95,
    priceMul: 0.95, customerMul: 1.45, policeMul: 0.7, baokeFee: 30000, anquyt: 0.08,
    hotGoods: ["banh-mi", "tra-da", "mi-goi", "kem-chuoi"],
    unlockLevel: 2, unlockCost: 60000,
    event: { name: "🏭 Tan ca!", desc: "Công nhân ùa ra cổng + giá +20%" },
    quest: { sell: 12, reward: 80000, text: "Bán 12 món ở Khu Công Nhân" },
    ambient: { label: "Còi tan ca nhà máy", freq: 440 },
    npcs: [
      { name: "Chị Mai chuyền may", shirt: [0.85, 0.55, 0.35], line: "Tan ca là đói lả, bánh mì trà đá cứu đói cả chuyền." },
      { name: "Anh Tuấn bảo trì", shirt: [0.35, 0.5, 0.75], line: "Bán rẻ mà đông, một buổi tan ca bằng cả ngày phố." },
      { name: "Cô Sáu cơm bụi", shirt: [0.7, 0.45, 0.8], line: "Đừng bày chắn cổng nhà máy, bảo vệ nhắc đó nghen." },
    ],
  },
  {
    id: "cho-ben-thanh", file: "cho-ben-thanh.html", name: "Chợ Bến Thành", emoji: "🕰️",
    desc: "Chợ biểu tượng, tháp đồng hồ, khách du lịch chịu chi nhưng công an gắt.",
    area: "market", theme: "benthanh", timeLabel: "Sáng nắng đẹp",
    sky: [0.45, 0.7, 0.98], sun: [1.3, 1.22, 1.05], sunIntensity: 1.15,
    priceMul: 1.45, customerMul: 1.3, policeMul: 1.6, baokeFee: 80000, anquyt: 0.1,
    hotGoods: ["ao-thun", "mu-luoi-trai", "ca-phe", "xoai-cat"],
    unlockLevel: 3, unlockCost: 100000,
    event: { name: "🧳 Đoàn khách du lịch", desc: "Khách ngoại chịu chi + giá +20%" },
    quest: { sell: 10, reward: 120000, text: "Bán 10 món ở Chợ Bến Thành" },
    ambient: { label: "Chuông tháp đồng hồ", freq: 523 },
    npcs: [
      { name: "Cô Huệ sạp vải", shirt: [0.92, 0.4, 0.45], line: "Khách du lịch thích áo thun mũ nón, hét giá khéo là bán được." },
      { name: "Chú Bảy giữ xe", shirt: [0.4, 0.65, 0.85], line: "Công an ở đây đi liên tục, bày lấn là phạt nặng đó." },
      { name: "Anh Khoa hướng dẫn viên", shirt: [0.95, 0.8, 0.3], line: "Đoàn khách tới là cả chợ nhộn nhịp, tranh thủ rao to lên!" },
    ],
  },
  {
    id: "pho-am-thuc", file: "pho-am-thuc.html", name: "Phố Ẩm Thực Đêm", emoji: "🍜",
    desc: "Phố ăn đêm đèn neon, bàn ghế nhựa san sát, khách ăn khuya đông nghịt.",
    area: "cafe", theme: "foodnight", timeLabel: "Đêm neon",
    sky: [0.12, 0.16, 0.38], sun: [0.55, 0.6, 0.9], sunIntensity: 0.55,
    priceMul: 1.35, customerMul: 1.4, policeMul: 1.1, baokeFee: 60000, anquyt: 0.12,
    hotGoods: ["hu-tieu", "che-dau-xanh", "banh-trang-tron", "sinh-to-bo"],
    unlockLevel: 3, unlockCost: 80000,
    event: { name: "🌙 Giờ ăn đêm", desc: "Khách khuya kéo tới + giá +20%" },
    quest: { sell: 12, reward: 110000, text: "Bán 12 món ở Phố Ẩm Thực" },
    ambient: { label: "Nhạc phố đêm + tiếng xào nấu", freq: 587 },
    npcs: [
      { name: "Chị Loan hủ tiếu đêm", shirt: [0.9, 0.35, 0.55], line: "Đêm càng khuya khách càng đông, chè với bánh tráng trộn là đỉnh." },
      { name: "Anh Phúc ghế nhựa", shirt: [0.3, 0.75, 0.7], line: "Ghế nhựa xanh đỏ là linh hồn phố đêm, ngồi là gọi thêm món." },
      { name: "Bé Trâm sinh tố", shirt: [0.65, 0.85, 0.4], line: "Sinh tố bơ bán chạy nhất sau 9 giờ tối đó anh chị." },
    ],
  },
  {
    id: "ben-song", file: "ben-song.html", name: "Bến Sông — Chợ Nổi Mini", emoji: "⛵",
    desc: "Bến sông ghe thuyền, trái cây chất đầy, gió mát lồng lộng.",
    area: "market", theme: "river", timeLabel: "Bình minh trên sông",
    sky: [0.95, 0.68, 0.5], sun: [1.3, 1.0, 0.75], sunIntensity: 1.05,
    priceMul: 1.1, customerMul: 1.05, policeMul: 0.5, baokeFee: 25000, anquyt: 0.04,
    hotGoods: ["xoai-cat", "nuoc-mia", "kem-chuoi", "ca-chua"],
    unlockLevel: 4, unlockCost: 120000,
    event: { name: "⛵ Ghe hàng cập bến", desc: "Thương lái lên bờ + giá +20%" },
    quest: { sell: 10, reward: 100000, text: "Bán 10 món ở Bến Sông" },
    ambient: { label: "Sóng vỗ bến sông", freq: 392 },
    npcs: [
      { name: "Chú Tư ghe trái cây", shirt: [0.35, 0.7, 0.55], line: "Xoài cát chất đầy ghe, bán cho thương lái là hết sạch." },
      { name: "Thím Ba nước mía", shirt: [0.9, 0.65, 0.35], line: "Gió sông mát, ly nước mía là khách ghé liền." },
      { name: "Anh Út chèo đò", shirt: [0.5, 0.6, 0.9], line: "Ghe cập bến là bến đông như hội, rao to lên nghe!" },
    ],
  },
  {
    id: "pho-di-bo", file: "pho-di-bo.html", name: "Phố Đi Bộ", emoji: "🚶",
    desc: "Quảng trường đi bộ, đài phun nước, giới trẻ tụ tập cuối tuần.",
    area: "fashion", theme: "walking", timeLabel: "Hoàng hôn",
    sky: [0.98, 0.6, 0.48], sun: [1.28, 0.95, 0.7], sunIntensity: 1.0,
    priceMul: 1.3, customerMul: 1.25, policeMul: 1.3, baokeFee: 70000, anquyt: 0.07,
    hotGoods: ["kinh-mat", "ao-thun", "banh-flan", "nuoc-cam"],
    unlockLevel: 4, unlockCost: 150000,
    event: { name: "🎸 Biểu diễn đường phố", desc: "Đám đông tụ lại + giá +20%" },
    quest: { sell: 10, reward: 130000, text: "Bán 10 món ở Phố Đi Bộ" },
    ambient: { label: "Nhạc acoustic đường phố", freq: 698 },
    npcs: [
      { name: "Bạn Vy kính mát", shirt: [0.95, 0.55, 0.75], line: "Giới trẻ ra phố đi bộ là mua kính mát áo thun chụp hình." },
      { name: "Anh Nam guitar", shirt: [0.4, 0.55, 0.85], line: "Có nhạc là có đám đông, đám đông là có khách." },
      { name: "Cô Thu bánh flan", shirt: [0.9, 0.75, 0.4], line: "Bánh flan mát lạnh, đi dạo ăn là hết ý." },
    ],
  },
  {
    id: "san-ga", file: "san-ga.html", name: "Sân Ga — Bến Xe", emoji: "🚂",
    desc: "Sân ga tàu đến tàu đi, hành khách vội vàng mua đồ ăn mang theo.",
    area: "street", theme: "station", timeLabel: "Chiều tàu đến",
    sky: [0.6, 0.75, 0.92], sun: [1.2, 1.12, 0.95], sunIntensity: 1.05,
    priceMul: 1.25, customerMul: 1.15, policeMul: 1.2, baokeFee: 55000, anquyt: 0.09,
    hotGoods: ["banh-mi", "xoi", "nuoc-mia", "trung-ga"],
    unlockLevel: 5, unlockCost: 200000,
    event: { name: "🚂 Tàu cập ga!", desc: "Hành khách ùa xuống + giá +20%" },
    quest: { sell: 12, reward: 150000, text: "Bán 12 món ở Sân Ga" },
    ambient: { label: "Còi tàu sân ga", freq: 349 },
    npcs: [
      { name: "Bác Trực trưởng ga", shirt: [0.3, 0.4, 0.65], line: "Tàu đến là sân ga đông nghẹt, bán nhanh tay kẻo tàu chạy." },
      { name: "Chị Sen xôi gà", shirt: [0.9, 0.6, 0.3], line: "Xôi gói lá chuối mang lên tàu ăn là chuẩn bài." },
      { name: "Anh Hải xe ôm", shirt: [0.35, 0.8, 0.5], line: "Khách xuống tàu đói bụng, bánh mì là cứu tinh." },
    ],
  },
  {
    id: "bien-du-lich", file: "bien-du-lich.html", name: "Bãi Biển Du Lịch", emoji: "🏖️",
    desc: "Bãi cát trắng, dù màu, khách tắm biển chịu chi nhất bản đồ.",
    area: "cafe", theme: "beach", timeLabel: "Nắng biển trưa",
    sky: [0.35, 0.75, 0.98], sun: [1.35, 1.28, 1.1], sunIntensity: 1.2,
    priceMul: 1.6, customerMul: 1.2, policeMul: 0.9, baokeFee: 65000, anquyt: 0.06,
    hotGoods: ["kem-chuoi", "nuoc-cam", "sinh-to-bo", "kinh-mat"],
    unlockLevel: 6, unlockCost: 300000,
    event: { name: "🏖️ Giờ tắm biển", desc: "Khách lên bờ giải khát + giá +20%" },
    quest: { sell: 10, reward: 200000, text: "Bán 10 món ở Bãi Biển" },
    ambient: { label: "Sóng biển rì rào", freq: 330 },
    npcs: [
      { name: "Chị Cát dù biển", shirt: [0.95, 0.6, 0.4], line: "Tắm biển xong là khát khô cổ, nước cam kem chuối bán đắt nhất." },
      { name: "Anh Sóng cứu hộ", shirt: [0.9, 0.3, 0.3], line: "Bày hàng gọn trên cát thôi, đừng chắn lối xuống biển." },
      { name: "Bé Biển kính mát", shirt: [0.4, 0.8, 0.9], line: "Kính mát ở biển là món không thể thiếu luôn đó!" },
    ],
  },
];

export const MAPGAME_DISTRICT_BY_ID = Object.fromEntries(
  MAPGAME_DISTRICTS.map((d) => [d.id, d]));

export function loadDistrictProgress() {
  try {
    const raw = localStorage.getItem(DISTRICT_PROGRESS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      unlocked: Array.isArray(parsed.unlocked) ? parsed.unlocked : [],
      sold: parsed.sold && typeof parsed.sold === "object" ? parsed.sold : {},
      questClaimed: Array.isArray(parsed.questClaimed) ? parsed.questClaimed : [],
      baoke: parsed.baoke && typeof parsed.baoke === "object" ? parsed.baoke : {},
    };
  } catch {
    return { unlocked: [], sold: {}, questClaimed: [], baoke: {} };
  }
}

export function saveDistrictProgress(progress) {
  try {
    localStorage.setItem(DISTRICT_PROGRESS_KEY, JSON.stringify(progress));
  } catch { /* localStorage đầy/hỏng: bỏ qua */ }
}

/** Khu mở sẵn nếu phí 0; còn lại cần mở khóa thật (cấp + phí). */
export function isDistrictUnlocked(district, progress) {
  return district.unlockCost === 0 || progress.unlocked.includes(district.id);
}

export function markDistrictUnlocked(district, progress) {
  if (!progress.unlocked.includes(district.id)) {
    progress.unlocked.push(district.id);
    saveDistrictProgress(progress);
  }
}
