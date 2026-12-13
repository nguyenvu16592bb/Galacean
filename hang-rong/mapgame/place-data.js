/**
 * mapgame/place-data.js — 5 trang địa điểm chơi thật như index.html:
 * bệnh viện / đồn công an / chợ đầu mối / ngân hàng / công viên.
 * Mỗi nơi 1 file .html riêng dùng chung engine place.js, cùng
 * save/account/1 server, presence area=id địa điểm.
 */
export const PLACES = [
  {
    id: "benh-vien", file: "benh-vien.html", name: "Bệnh Viện Chợ Lớn", emoji: "🏥",
    desc: "Khám chữa hồi máu, mua thuốc, thăm bệnh nhân, làm nhiệm vụ y tế.",
    area: "street", sky: [0.62, 0.82, 0.96], sun: [1.25, 1.18, 1.02], sunIntensity: 1.08,
    ground: [0.72, 0.8, 0.84], accent: [0.9, 0.3, 0.3],
    vehicles: ["xe-cuu-thuong", "xe-ga", "taxi"],
    npcs: [
      { name: "Bác sĩ Tâm", model: "bac-si", line: "Đau ốm thì khám sớm, đừng để nặng mới vào viện nghe con." },
      { name: "Y tá Hiền", model: "y-ta", line: "Uống thuốc đúng giờ, nghỉ ngơi đủ là mau khỏe lại thôi." },
      { name: "Bệnh nhân Út", model: "be-trai", line: "Em nằm viện mấy hôm, được bác sĩ chăm nên đỡ nhiều rồi." },
      { name: "Cụ Bà thăm bệnh", model: "cu-ba-ao-dai", line: "Vào thăm người nhà, tiện ghé căng-tin mua cháo nóng." },
      { name: "Bảo vệ viện", model: "bao-ve-nam", line: "Xe cứu thương ra vào liên tục, đừng đứng chắn cổng cấp cứu." },
    ],
    actions: [
      { id: "heal", emoji: "🩺", label: "Khám + hồi máu đầy", cost: 80000 },
      { id: "medicine", emoji: "💊", label: "Mua thuốc bổ (vào kho trà đá ×5)", cost: 60000 },
      { id: "quest", emoji: "📋", label: "Nhiệm vụ: phụ phát cháo bệnh nhân", reward: 90000, xp: 18 },
      { id: "donate", emoji: "❤️", label: "Quyên góp quỹ bệnh nhân nghèo", cost: 50000, xp: 12 },
    ],
  },
  {
    id: "don-cong-an", file: "don-cong-an.html", name: "Đồn Công An Khu Phố", emoji: "🚔",
    desc: "Báo cáo, xem truy nã, nộp phạt, làm giấy tờ, nhiệm vụ giữ trật tự.",
    area: "street", sky: [0.55, 0.72, 0.95], sun: [1.18, 1.12, 1.0], sunIntensity: 1.05,
    ground: [0.62, 0.66, 0.72], accent: [0.2, 0.45, 0.85],
    vehicles: ["xe-canh-sat", "con-tay", "oto-nho"],
    npcs: [
      { name: "Trung úy Hùng", model: "cong-an", line: "Khu phố yên bình là nhờ bà con cùng giữ trật tự." },
      { name: "Cán bộ Lan", model: "van-phong-nu", line: "Làm giấy tờ nhớ mang đủ hồ sơ, xếp hàng theo số thứ tự." },
      { name: "Chú Tư báo tin", model: "ong-gia", line: "Thấy trộm cắp là báo ngay, đừng tự ý đuổi theo nguy hiểm." },
      { name: "Bảo vệ đồn", model: "bao-ve-nam", line: "Xe tuần tra sắp xuất phát, bà con tránh lối ra vào." },
    ],
    actions: [
      { id: "report", emoji: "📣", label: "Báo cáo vụ việc khu phố", reward: 40000, xp: 10 },
      { id: "wanted", emoji: "🎯", label: "Xem bảng truy nã + cung cấp tin", reward: 70000, xp: 14 },
      { id: "fine", emoji: "🧾", label: "Nộp phạt vi phạm vỉa hè", cost: 50000 },
      { id: "papers", emoji: "🪪", label: "Làm giấy tờ kinh doanh", cost: 120000, xp: 16 },
      { id: "quest", emoji: "🛡️", label: "Nhiệm vụ: tuần tra cùng dân phòng", reward: 100000, xp: 20 },
    ],
  },
  {
    id: "cho", file: "cho.html", name: "Chợ Đầu Mối", emoji: "🧺",
    desc: "Sạp hàng san sát, mua sỉ bán lẻ, thương lái tấp nập từ sáng sớm.",
    area: "market", sky: [0.98, 0.75, 0.5], sun: [1.32, 1.08, 0.82], sunIntensity: 1.12,
    ground: [0.9, 0.8, 0.62], accent: [0.92, 0.42, 0.2],
    vehicles: ["xe-ba-gac", "xe-tai-giao-hang", "xich-lo", "xe-lam"],
    npcs: [
      { name: "Cô Sáu sạp rau", model: "nu-noi-tro", line: "Rau mới cắt sáng nay, mua sỉ cô để giá thương lái cho." },
      { name: "Anh Bảy thương lái", model: "nam-tai-xe", line: "Hàng về từ quê lúc 3 giờ sáng, chậm là hết hàng đẹp." },
      { name: "Chị Hoa bán hoa", model: "ban-hoa", line: "Hoa tươi chợ đầu mối rẻ hơn nửa giá ngoài phố đó." },
      { name: "Bé Kẹo bán lẻ", model: "em-be-ban-keo", line: "Kẹo ngọt đây, mua lẻ ủng hộ em với!" },
      { name: "Chú Ba bốc xếp", model: "cong-nhan-nam", line: "Khuân hàng cả buổi, tranh thủ ăn bánh mì lấy sức." },
      { name: "Bà Tư vé số", model: "ban-ve-so", line: "Vé số chiều xổ, mua một tờ lấy lộc đầu ngày con ơi." },
    ],
    actions: [
      { id: "wholesale", emoji: "📦", label: "Mua sỉ hàng hóa (10 món vào kho)", cost: 150000 },
      { id: "retail", emoji: "🛍️", label: "Bán lẻ nhanh cho thương lái", reward: 110000, xp: 12 },
      { id: "quest", emoji: "🚚", label: "Nhiệm vụ: phụ bốc xếp hàng", reward: 80000, xp: 16 },
      { id: "auction", emoji: "🔨", label: "Đấu giá lô hàng sáng nay", cost: 200000, xp: 10 },
    ],
  },
  {
    id: "ngan-hang", file: "ngan-hang.html", name: "Ngân Hàng Chợ Lớn", emoji: "🏦",
    desc: "Gửi tiết kiệm lấy lãi, vay vốn kinh doanh, ATM, chuyển tiền người chơi.",
    area: "street", sky: [0.6, 0.78, 0.96], sun: [1.22, 1.16, 1.04], sunIntensity: 1.06,
    ground: [0.66, 0.74, 0.78], accent: [0.15, 0.55, 0.45],
    vehicles: ["oto-sang", "taxi", "xe-ga"],
    npcs: [
      { name: "Giám đốc Phúc", model: "doanh-nhan-nam", line: "Vay vốn mở rộng gian hàng là bước đi của ông chủ lớn." },
      { name: "Giao dịch viên Mai", model: "van-phong-nu", line: "Gửi tiết kiệm hôm nay, lãi cộng dồn mỗi ngày anh chị nhé." },
      { name: "Bảo vệ ngân hàng", model: "bao-ve-nam", line: "Khu vực két sắt không phận sự miễn vào." },
      { name: "Khách VIP", model: "doanh-nhan-nu", line: "Chuyển tiền cho đối tác qua ngân hàng nhanh và an toàn." },
    ],
    actions: [
      { id: "deposit", emoji: "🏦", label: "Gửi tiết kiệm 500.000đ", cost: 500000 },
      { id: "withdraw", emoji: "💸", label: "Rút tiết kiệm + lãi", reward: 0 },
      { id: "loan", emoji: "📈", label: "Vay vốn 1.000.000đ (trả sau +10%)", reward: 1000000 },
      { id: "repay", emoji: "🧾", label: "Trả nợ vay", cost: 0 },
      { id: "quest", emoji: "📋", label: "Nhiệm vụ: giới thiệu khách gửi tiền", reward: 90000, xp: 16 },
    ],
  },
  {
    id: "cong-vien", file: "cong-vien.html", name: "Công Viên Chợ Lớn", emoji: "🌳",
    desc: "Cây xanh, hồ nước, thú cưng chơi đùa, câu cá, tập thể dục, sự kiện.",
    area: "cafe", sky: [0.5, 0.8, 0.96], sun: [1.28, 1.2, 1.05], sunIntensity: 1.12,
    ground: [0.45, 0.78, 0.42], accent: [0.25, 0.7, 0.4],
    vehicles: ["xe-dap", "xe-kem"],
    npcs: [
      { name: "Ông Năm câu cá", model: "ngu-dan", line: "Hồ công viên cá rô nhiều, ngồi một buổi là đầy giỏ." },
      { name: "Cô Ba tập dưỡng sinh", model: "ba-gia", line: "Sáng nào cũng ra công viên tập, khỏe người lắm con." },
      { name: "Bạn Vy chạy bộ", model: "van-dong-vien-nu", line: "Chạy 5 vòng quanh hồ là đủ bài tập hôm nay." },
      { name: "Anh Nhạc sĩ", model: "ca-si-duong-pho", line: "Chiều cuối tuần có biểu diễn ở sân khấu công viên." },
      { name: "Bé Na thả diều", model: "be-gai", line: "Gió ở công viên mát, diều bay cao ơi là cao!" },
    ],
    actions: [
      { id: "fishing", emoji: "🎣", label: "Câu cá ở hồ", reward: 60000, xp: 12 },
      { id: "exercise", emoji: "🏃", label: "Tập thể dục buổi sáng", xp: 14 },
      { id: "petplay", emoji: "🐾", label: "Cho thú cưng chơi ở sân cỏ", xp: 10 },
      { id: "event", emoji: "🎪", label: "Tham gia sự kiện công viên", reward: 80000, xp: 18 },
      { id: "quest", emoji: "🌱", label: "Nhiệm vụ: trồng cây xanh", reward: 70000, xp: 16 },
    ],
  },
];
export const PLACE_BY_ID = Object.fromEntries(PLACES.map((p) => [p.id, p]));
