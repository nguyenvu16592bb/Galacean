/**
 * business/customers.ts — AI khách tách riêng logic giao dịch (test độc lập).
 * 6 nhóm: Normal/Regular/VIP/Impatient/Bargain/Special.
 */
export type CustomerKind = "Normal" | "Regular" | "VIP" | "Impatient" | "Bargain" | "Special";

export interface CustomerProfile {
  kind: CustomerKind;
  label: string;
  patienceSec: number;
  tipMul: number;        // nhân tiền trả (VIP trả hậu)
  qty: number;           // số món mua mỗi lần
  bargainRate: number;   // xác suất mặc cả
  runRate: number;       // xác suất ăn quỵt bỏ chạy
  shirt: [number, number, number];
  scale: number;
  lines: string[];
  thanks: string[];
}

export const CUSTOMER_PROFILES: Record<CustomerKind, CustomerProfile> = {
  Normal: {
    kind: "Normal", label: "Khách thường", patienceSec: 26, tipMul: 1, qty: 1, bargainRate: 0.08, runRate: 0.03,
    shirt: [0.45, 0.65, 0.9], scale: 1,
    lines: ["Cho mình một phần nhé!", "Ngon không chủ quán?", "Món này bán chạy lắm nè."],
    thanks: ["Cảm ơn chủ quán!", "Ngon quá, mai ghé nữa!"],
  },
  Regular: {
    kind: "Regular", label: "Khách quen", patienceSec: 34, tipMul: 1.1, qty: 2, bargainRate: 0.05, runRate: 0,
    shirt: [0.4, 0.8, 0.5], scale: 1,
    lines: ["Lại là mình đây, như mọi hôm nhé!", "Quán quen của tui đó."],
    thanks: ["Vẫn ngon như ngày nào!", "Ủng hộ dài dài luôn."],
  },
  VIP: {
    kind: "VIP", label: "Khách VIP", patienceSec: 20, tipMul: 1.8, qty: 3, bargainRate: 0, runRate: 0,
    shirt: [0.25, 0.22, 0.3], scale: 1.05,
    lines: ["Tôi nghe nói quán này nổi tiếng cả phố.", "Cho tôi phần ngon nhất, tiền không thành vấn đề."],
    thanks: ["Rất hài lòng. Đây, tiền boa thêm.", "Đẳng cấp đấy!"],
  },
  Impatient: {
    kind: "Impatient", label: "Khách vội", patienceSec: 12, tipMul: 1.05, qty: 1, bargainRate: 0, runRate: 0.05,
    shirt: [0.95, 0.6, 0.25], scale: 1,
    lines: ["Nhanh nhanh, tui trễ giờ làm rồi!", "Lẹ lên chủ quán ơi!"],
    thanks: ["Nhanh gọn, cảm ơn!", "May quá kịp giờ."],
  },
  Bargain: {
    kind: "Bargain", label: "Khách mặc cả", patienceSec: 30, tipMul: 0.9, qty: 1, bargainRate: 0.75, runRate: 0.02,
    shirt: [0.9, 0.45, 0.65], scale: 0.98,
    lines: ["Bớt chút đi chủ quán, khách quen mà!", "Giá này hơi chát đó nghen."],
    thanks: ["Vậy mới là buôn bán chứ!", "Thôi được, lấy luôn."],
  },
  Special: {
    kind: "Special", label: "Khách đặc biệt", patienceSec: 24, tipMul: 1.5, qty: 2, bargainRate: 0.1, runRate: 0,
    shirt: [0.98, 0.8, 0.25], scale: 1.02,
    lines: ["Mình là food blogger, quán ngon mình review cho!", "Nghe danh đã lâu, nay mới ghé."],
    thanks: ["Review 5 sao luôn nhé!", "Mai mình dẫn cả đoàn tới."],
  },
};

/** Chọn nhóm khách theo danh tiếng + thời tiết (VIP chỉ khi danh tiếng đủ). */
export function rollCustomerKind(reputation: number, rand = Math.random): CustomerKind {
  const r = rand();
  const vipChance = reputation >= 80 ? 0.1 : reputation >= 40 ? 0.05 : 0.015;
  if (r < vipChance) return "VIP";
  if (r < vipChance + 0.05) return "Special";
  if (r < vipChance + 0.2) return "Regular";
  if (r < vipChance + 0.35) return "Impatient";
  if (r < vipChance + 0.52) return "Bargain";
  return "Normal";
}

/** Xác suất khách chấp nhận mua theo mức giá + nhóm khách. */
export function buyChance(kind: CustomerKind, tierBuyChance: number): number {
  const base = kind === "VIP" ? 1 : kind === "Bargain" ? 0.8 : kind === "Regular" ? 0.95 : 0.88;
  return Math.min(1, base * tierBuyChance);
}

/** Tiền khách trả cho 1 lần phục vụ. */
export function paymentFor(kind: CustomerKind, unitPrice: number, qty: number, bargainAccepted: boolean): number {
  const p = CUSTOMER_PROFILES[kind];
  const mul = p.tipMul * (bargainAccepted ? 0.8 : 1);
  return Math.round((unitPrice * qty * mul) / 100) * 100;
}
