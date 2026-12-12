/**
 * data/bosses.ts — Boss chợ Việt cấp 1→200 (gương server-go/levels.go):
 * boss chính mỗi 10 cấp + boss phụ giữa mốc + boss khởi đầu cấp 1.
 * Mở khóa theo cấp nhân vật; HP/chỉ số/thưởng theo bảng cấp.
 */
import { levelRow } from "./levels.js";

export interface BossDef {
  id: string; name: string; emoji: string; level: number; main: boolean;
  hp: number; dmg: number; def: number; reward: number; xp: number;
}

const MAINS: Array<[string, string]> = [
  ["Anh Chị Đầu Chợ", "🧕"], ["Trùm Bảo Kê Vỉa Hè", "🕶️"],
  ["Bà Trùm Sạp Vàng", "👵"], ["Ông Trùm Bến Xe", "🚌"],
  ["Vua Chợ Đêm", "🌙"], ["Chúa Tể Chợ Cá", "🐟"],
  ["Bá Chủ Bến Sông", "⛵"], ["Đại Ca Khu Công Nhân", "🏭"],
  ["Nữ Hoàng Phố Ẩm Thực", "🍜"], ["Trùm Sân Ga", "🚂"],
  ["Vua Biển Du Lịch", "🏖️"], ["Chúa Chợ Đầu Mối", "📦"],
  ["Bá Vương Phố Cổ", "🏮"], ["Đế Chế Chung Cư", "🏢"],
  ["Thánh Rao Hàng", "📣"], ["Thần Tài Chợ Lớn", "🧧"],
  ["Võ Lâm Minh Chủ Chợ", "🥋"], ["Bá Chủ Thiên Hạ Hàng Rong", "👑"],
  ["Phong Thần Bụi Đời", "🪽"], ["Đế Vương Chợ Lớn", "🌈"],
];
const SUBS = ["Đệ Tử", "Tay Sai", "Phó Trùm", "Hộ Pháp"];

function buildBosses(): BossDef[] {
  const out: BossDef[] = [{
    id: "boss-1", name: "Chị Hai Đầu Hẻm", emoji: "🧺", level: 1, main: true,
    hp: levelRow(1).hp * 6, dmg: 7, def: 2, reward: 20000, xp: 50,
  }];
  MAINS.forEach(([name, emoji], i) => {
    const level = (i + 1) * 10;
    const row = levelRow(level);
    out.push({
      id: `boss-${level}`, name, emoji, level, main: true,
      hp: Math.round(row.hp * 14), dmg: Math.round(row.atk * 0.85),
      def: Math.round(row.def * 0.7), reward: 30000 + level * 2500, xp: 60 + level * 4,
    });
    const subLevel = level - 5;
    const srow = levelRow(subLevel);
    out.push({
      id: `boss-sub-${subLevel}`, name: `${SUBS[i % SUBS.length]} ${name}`,
      emoji: "🥊", level: subLevel, main: false,
      hp: Math.round(srow.hp * 8), dmg: Math.round(srow.atk * 0.75),
      def: Math.round(srow.def * 0.6), reward: 15000 + subLevel * 1500, xp: 40 + subLevel * 3,
    });
  });
  return out.sort((a, b) => a.level - b.level);
}

export const BOSSES: BossDef[] = buildBosses();
export function bossByLevel(level: number): BossDef | undefined {
  return BOSSES.find((b) => b.level === level && b.main)
    ?? [...BOSSES].reverse().find((b) => b.level <= level + 5);
}
