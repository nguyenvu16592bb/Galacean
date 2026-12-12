/**
 * data/levels.ts — Bảng dữ liệu 200 cấp nhân vật chính (một nguồn
 * data-driven dùng chung index/battle/boss/PvP/khu phố; server-go/levels.go
 * là bản gương validate). Mỗi cấp: EXP cần, HP/Energy/ATK/DEF/crit/
 * accuracy/evasion/tốc độ/thể lực/danh tiếng, điểm tiềm năng, mốc danh
 * hiệu/hào quang, mở khóa kỹ năng/trang bị.
 */
import { TITLES, titleTier, xpNeedFor, MAX_LEVEL } from "./titles.js";

export interface LevelRow {
  level: number;
  xpNeed: number;      // EXP để lên cấp tiếp theo (0 ở cấp 200)
  xpTotal: number;     // tổng EXP tích lũy tới cấp này
  hp: number;
  energy: number;
  atk: number;
  def: number;
  crit: number;        // %
  accuracy: number;    // %
  evasion: number;     // %
  speed: number;       // m/s
  stamina: number;
  reputation: number;
  potentialPoints: number; // tổng điểm tiềm năng có tới cấp này
  titleId: string;     // danh hiệu cao nhất mở ở cấp này
  auraTier: string;
  unlocks: string[];
}

const UNLOCKS: Record<number, string[]> = {
  1: ["Đấm/Đá cơ bản", "Gánh hàng rong"],
  5: ["Chiêu đặc biệt", "Giày thể thao"],
  10: ["Combo rẽ nhánh", "Danh hiệu Bụi Đời Chợ Lớn"],
  20: ["Parry phản đòn", "Kính mát"],
  30: ["Combo vũ khí chợ", "Túi xách"],
  50: ["Finisher Bụi Đời", "Boss Vua Chợ Đêm"],
  80: ["Tối thượng Chợ Lớn"],
  100: ["Danh hiệu Võ Lâm Chợ Lớn"],
  150: ["Danh hiệu Thánh Chợ Lớn"],
  200: ["Danh hiệu Ông Chủ Chợ Lớn Huyền Thoại", "Boss Đế Vương Chợ Lớn"],
};

function buildLevelTable(): LevelRow[] {
  const rows: LevelRow[] = [];
  let xpTotal = 0;
  for (let level = 1; level <= MAX_LEVEL; level++) {
    const xpNeed = level >= MAX_LEVEL ? 0 : xpNeedFor(level);
    const title = [...TITLES].reverse().find((t) => t.level <= level) ?? TITLES[0];
    rows.push({
      level,
      xpNeed,
      xpTotal,
      hp: Math.round(50 + (level - 1) * 6 + Math.pow(level - 1, 1.35)),
      energy: Math.round(50 + (level - 1) * 2.5),
      atk: Math.round(8 + (level - 1) * 2.2 + Math.pow(level - 1, 1.2) * 0.4),
      def: Math.round(5 + (level - 1) * 1.8 + Math.pow(level - 1, 1.15) * 0.3),
      crit: Math.min(45, Math.round((5 + (level - 1) * 0.2) * 10) / 10),
      accuracy: Math.min(98, Math.round((85 + (level - 1) * 0.07) * 10) / 10),
      evasion: Math.min(35, Math.round((3 + (level - 1) * 0.16) * 10) / 10),
      speed: Math.round((3.4 + Math.min(1.6, (level - 1) * 0.008)) * 100) / 100,
      stamina: Math.round(100 + (level - 1) * 2),
      reputation: Math.round(10 + (level - 1) * 4 + Math.pow(level - 1, 1.3)),
      potentialPoints: (level - 1) * 3,
      titleId: title.id,
      auraTier: titleTier(title.level).name,
      unlocks: UNLOCKS[level] ?? [],
    });
    xpTotal += xpNeed;
  }
  return rows;
}

/** Array đủ 200 cấp (index 0 = cấp 1). */
export const LEVEL_TABLE: LevelRow[] = buildLevelTable();

export function levelRow(level: number): LevelRow {
  return LEVEL_TABLE[Math.max(1, Math.min(MAX_LEVEL, Math.floor(level))) - 1];
}

/** Điểm tiềm năng tự phân bổ: sức mạnh/thể lực/nhanh nhẹn/trí tuệ/may mắn. */
export interface Potential {
  str: number; vit: number; agi: number; int: number; luk: number;
}
export const POTENTIAL_LABEL: Record<keyof Potential, string> = {
  str: "💪 Sức mạnh (+ATK)", vit: "❤️ Thể lực (+HP)", agi: "💨 Nhanh nhẹn (+né/tốc độ)",
  int: "🧠 Trí tuệ (+Energy/giảm giá nhập)", luk: "🍀 May mắn (+crit)",
};
export function potentialSpent(p: Potential): number {
  return p.str + p.vit + p.agi + p.int + p.luk;
}
export function potentialAvailable(level: number, p: Potential): number {
  return Math.max(0, levelRow(level).potentialPoints - potentialSpent(p));
}
/** Bonus chỉ số từ điểm tiềm năng (khớp server-go/levels.go). */
export function potentialBonus(p: Potential) {
  return {
    atk: p.str * 2, hp: p.vit * 8, evasion: p.agi * 0.3, speed: p.agi * 0.02,
    energy: p.int * 3, crit: p.luk * 0.4,
  };
}
