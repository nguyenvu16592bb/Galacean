/**
 * combo-engine.js — Combo engine dùng chung battle + PvP Pro (bản gương
 * client của server-go/combo.go cho phòng tập offline/Practice; PvP online
 * server validate từng hit, client chỉ hiển thị).
 * Chuỗi 5-7+ hit nhiều nhánh đấm/đá/chiêu, combo trên không, finisher,
 * hạng D→SSS theo hit+đa dạng (lặp đòn giảm điểm), damage scaling.
 */
export const COMBO_RANKS = [
  [600, "SSS"], [420, "SS"], [280, "S"], [180, "A"], [110, "B"], [60, "C"], [25, "D"],
];
export function comboRankOf(score) {
  for (const [min, rank] of COMBO_RANKS) if (score >= min) return rank;
  return "";
}
export function comboScaling(hits) {
  if (hits <= 4) return 1;
  return Math.max(0.45, 1 - (hits - 4) * 0.07);
}
export const COMBO_WEAPONS = {
  weapon: { label: "🪑 ghế nhựa", mul: 1.5 },
  broom: { label: "🧹 chổi quét chợ", mul: 1.35 },
  pan: { label: "🍳 chảo gang", mul: 1.65 },
  umbrella: { label: "☂️ ô che mưa", mul: 1.3 },
  ganh: { label: "🎋 đòn gánh", mul: 1.55 },
};
/** Danh sách combo phòng tập, mở khóa theo cấp/danh hiệu. */
export const COMBO_LIST = [
  { id: "co-ban", name: "Đấm–Đấm–Đá", seq: ["punch", "punch", "kick"], level: 1 },
  { id: "re-nhanh", name: "Rẽ nhánh chợ", seq: ["punch", "kick", "punch", "special"], level: 5 },
  { id: "tren-khong", name: "Hất tung đuổi đánh", seq: ["punch", "kick", "kick", "special"], level: 10, note: "Đá hit 2 hất tung, đánh tiếp trên không" },
  { id: "pha-do", name: "Phá đỡ + phản công", seq: ["guard", "punch", "kick", "special"], level: 20, note: "Parry đúng nhịp rồi phản đòn" },
  { id: "vu-khi-cho", name: "Vũ khí chợ loạn đả", seq: ["punch", "kick", "special", "kick", "punch"], level: 30, note: "Nhặt ghế/chổi/chảo/đòn gánh trước" },
  { id: "finisher", name: "Finisher Bụi Đời", seq: ["punch", "kick", "punch", "kick", "special"], level: 50, note: "Địch máu <25% + chuỗi ≥4 hit" },
  { id: "toi-thuong", name: "Tối thượng Chợ Lớn", seq: ["punch", "kick", "special", "kick", "punch", "special"], level: 80, note: "Nộ đầy 100 rồi tung chiêu" },
];
export function nextMoveHint(state) {
  const moves = ["punch", "kick", "special"];
  const unused = moves.filter((m) => !(state.moves[m] > 0));
  if (state.hits >= 4) return "special";
  if (unused.length) return unused[0];
  return moves.sort((a, b) => (state.moves[a] ?? 0) - (state.moves[b] ?? 0))[0];
}
export class ComboTracker {
  constructor() { this.reset(); }
  reset() {
    this.hits = 0; this.score = 0; this.moves = {}; this.lastAt = 0;
    this.rage = 0; this.best = 0;
  }
  /** Đăng ký 1 hit trúng; trả {dmgMul, scoreAdd, rank, notes, launch, finisher, ultimate}. */
  register(move, { hpFrac = 1, launched = false, boss = false, weapon = "", now = performance.now() } = {}) {
    if (now - this.lastAt > 2200) { this.hits = 0; this.score = 0; this.moves = {}; }
    const notes = [];
    let dmgMul = comboScaling(this.hits);
    if (boss && hpFrac > 0.5) { dmgMul *= 0.75; notes.push("boss-armor"); }
    const repeat = this.moves[move] ?? 0;
    let scoreAdd = repeat === 0 ? 18 : repeat === 1 ? 10 : 4;
    if (repeat === 0) notes.push("branch"); else if (repeat >= 2) notes.push("repeat");
    this.moves[move] = repeat + 1;
    this.hits++;
    this.lastAt = now;
    scoreAdd += 10 + this.hits * 2;
    if (launched) { scoreAdd += 25; dmgMul *= 1.15; notes.push("air"); }
    const launch = (move === "kick" && this.hits >= 2) || move === "special";
    if (weapon) { scoreAdd += 8; notes.push("weapon:" + weapon); }
    let finisher = false, ultimate = false;
    if (hpFrac <= 0.25 && this.hits >= 4) {
      finisher = true; dmgMul *= 1.5; scoreAdd += 60; notes.push("finisher");
    }
    if (move === "special" && this.rage >= 100) {
      ultimate = true; dmgMul *= 1.8; scoreAdd += 80; notes.push("ultimate"); this.rage = 0;
    }
    if (boss && hpFrac <= 0.5) scoreAdd = Math.round(scoreAdd * 1.5);
    this.score += scoreAdd;
    this.best = Math.max(this.best, this.hits);
    this.rage = Math.min(100, this.rage + 8);
    return { dmgMul, scoreAdd, rank: comboRankOf(this.score), notes, launch, finisher, ultimate };
  }
}
