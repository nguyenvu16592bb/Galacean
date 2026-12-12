/** core/i18n.ts — Song ngữ Việt/Anh cho UI chính (data). */
export type Lang = "vi" | "en";

const STRINGS: Record<string, { vi: string; en: string }> = {
  sell: { vi: "BÁN", en: "SELL" },
  pack: { vi: "DỌN HÀNG", en: "PACK UP" },
  spread: { vi: "BÀY RỘNG", en: "SPREAD OUT" },
  rao: { vi: "RAO HÀNG", en: "HAWK" },
  market: { vi: "Chợ đầu mối", en: "Wholesale Market" },
  stall: { vi: "Gian hàng", en: "My Stall" },
  inventory: { vi: "Túi đồ", en: "Inventory" },
  fashion: { vi: "Thời trang", en: "Fashion" },
  social: { vi: "Xã hội", en: "Social" },
  quests: { vi: "Nhiệm vụ", en: "Quests" },
  ranking: { vi: "Xếp hạng", en: "Rankings" },
  chat: { vi: "Trò chuyện", en: "Chat" },
  profile: { vi: "Hồ sơ", en: "Profile" },
  settings: { vi: "Cài đặt", en: "Settings" },
  day: { vi: "Ngày", en: "Day" },
  goal: { vi: "Mục tiêu", en: "Goal" },
  online: { vi: "Online", en: "Online" },
  offline: { vi: "Offline — chơi đơn", en: "Offline — solo" },
  reconnect: { vi: "Nối lại", en: "Reconnect" },
  start: { vi: "BẮT ĐẦU BÁN HÀNG", en: "START SELLING" },
  continue: { vi: "CHƠI TIẾP", en: "CONTINUE" },
  createChar: { vi: "Tạo nhân vật", en: "Create character" },
  name: { vi: "Tên nhân vật", en: "Character name" },
  close: { vi: "Đóng", en: "Close" },
  buy: { vi: "Mua", en: "Buy" },
  sellBtn: { vi: "Bán", en: "Sell" },
  equip: { vi: "Mặc", en: "Equip" },
  equipped: { vi: "Đang mặc", en: "Equipped" },
  upgrade: { vi: "Nâng cấp", en: "Upgrade" },
  claim: { vi: "Nhận thưởng", en: "Claim" },
  gift: { vi: "Tặng quà", en: "Gift" },
  visit: { vi: "Thăm", en: "Visit" },
  battle: { vi: "Đấu", en: "Fight" },
};

export class I18n {
  lang: Lang = (localStorage.getItem("hangrong.lang") as Lang) || "vi";
  t(key: string): string {
    return STRINGS[key]?.[this.lang] ?? key;
  }
  setLang(lang: Lang): void {
    this.lang = lang;
    try { localStorage.setItem("hangrong.lang", lang); } catch { /* bỏ qua */ }
  }
}

export const i18n = new I18n();
