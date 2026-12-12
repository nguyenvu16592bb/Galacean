// social-core.js — hằng số Social System Pro dùng chung client/test.
export const SOC_CHANNELS = [
  ["world", "🌍 Thế giới"], ["area", "📍 Khu vực"], ["guild", "🏮 Bang hội"],
  ["party", "🎯 Tổ đội"], ["group", "👥 Nhóm"], ["dm", "💌 Riêng tư"],
  ["trade", "🛒 Mua bán"], ["help", "🆘 Trợ giúp"], ["event", "🎉 Sự kiện"],
  ["system", "📢 Hệ thống"], ["couple", "💞 Cặp đôi"],
];
export const SOC_EMOTES = ["👋 Chào", "😂 Cười", "❤️ Thả tim", "👍 Hay",
  "🎉 Ăn mừng", "🙏 Cảm ơn", "😎 Ngầu", "🥺 Xin xỏ", "🔥 Cháy", "💃 Nhảy",
  "🕺 Nhảy đôi", "🤝 Bắt tay", "🍜 Mời ăn", "☕ Cà phê", "🏮 Rao hàng",
  "💰 Phát tài", "⚔️ Thách đấu", "🛡️ Phòng thủ", "🌧️ Buồn", "🌈 Vui"];
export const SOC_PRESENCE = [["online", "🟢 Online"], ["away", "🟡 Vắng mặt"],
  ["busy", "🔴 Bận"], ["dnd", "⛔ Không làm phiền"], ["invisible", "👻 Ẩn thân"]];
export const SOC_GUILD_ROLES = [["leader", "👑 Bang chủ"], ["vice", "⭐ Phó bang"],
  ["elder", "🦁 Trưởng lão"], ["treasurer", "💰 Thủ quỹ"],
  ["recruiter", "📣 Tuyển mộ"], ["member", "🧺 Thành viên"]];
export const SOC_I18N = {
  vi: { title: "🤝 Xã hội Pro", profile: "Hồ sơ", friends: "Bạn bè", chat: "Trò chuyện",
    groups: "Nhóm & Tổ đội", gift: "Quà & Thăm", guild: "Bang hội",
    feed: "Bảng tin & Sự kiện", notify: "Thông báo", send: "Gửi", loading: "Đang tải…",
    empty: "Chưa có dữ liệu.", offline: "Chưa nối server — dữ liệu xã hội cần server chung." },
  en: { title: "🤝 Social Pro", profile: "Profile", friends: "Friends", chat: "Chat",
    groups: "Groups & Party", gift: "Gifts & Visits", guild: "Guild",
    feed: "Feed & Events", notify: "Notifications", send: "Send", loading: "Loading…",
    empty: "No data yet.", offline: "Server not connected — social data needs the shared server." },
};
