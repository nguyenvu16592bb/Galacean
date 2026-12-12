/**
 * social/battle.ts — Bụi Đời Chợ Cá: đấu chỉ số minh bạch.
 * Luật gốc chưa có tư liệu xác minh (theo GDD) — đây là bản dựng lại:
 * mỗi lượt, sát thương = Damage*(0.85..1.15) − Defense*0.55 (tối thiểu 1),
 * Beauty/Intelligence cho cơ hội né/phản đòn. Log từng lượt rõ ràng.
 */
export interface FighterStats {
  name: string;
  damage: number; defense: number; health: number; beauty: number; intelligence: number;
}

export interface BattleResult {
  win: boolean;
  rounds: number;
  playerHpLeft: number;
  enemyHpLeft: number;
  log: string[];
}

export function simulateBattle(player: FighterStats, enemy: FighterStats, rand = Math.random): BattleResult {
  let pHp = player.health;
  let eHp = enemy.health;
  const log: string[] = [`⚔️ ${player.name} (HP ${pHp}) đấu ${enemy.name} (HP ${eHp})`];
  let round = 0;
  const hit = (atk: FighterStats, def: FighterStats): { dmg: number; note: string } => {
    // Né nhờ Beauty chênh lệch, phản đòn nhờ Intelligence.
    const dodgeChance = Math.max(0, Math.min(0.25, (def.beauty - atk.beauty) * 0.006));
    if (rand() < dodgeChance) return { dmg: 0, note: `${def.name} lách người né đòn đẹp mắt!` };
    const crit = rand() < 0.12 + atk.intelligence * 0.002;
    const raw = atk.damage * (0.85 + rand() * 0.3) * (crit ? 1.7 : 1);
    const dmg = Math.max(1, Math.round(raw - def.defense * 0.55));
    return { dmg, note: crit ? "💥 Chí mạng!" : "" };
  };
  while (pHp > 0 && eHp > 0 && round < 30) {
    round++;
    const a = hit(player, enemy);
    eHp -= a.dmg;
    log.push(`Lượt ${round}: ${player.name} ra đòn −${a.dmg} HP ${a.note} (${enemy.name} còn ${Math.max(0, eHp)})`);
    if (eHp <= 0) break;
    const b = hit(enemy, player);
    pHp -= b.dmg;
    log.push(`Lượt ${round}: ${enemy.name} phản công −${b.dmg} HP ${b.note} (${player.name} còn ${Math.max(0, pHp)})`);
    // Phản đòn thông minh
    if (b.dmg > 0 && rand() < player.intelligence * 0.004) {
      const counter = Math.max(1, Math.round(player.damage * 0.4));
      eHp -= counter;
      log.push(`↩️ ${player.name} phản đòn nhanh −${counter} HP (${enemy.name} còn ${Math.max(0, eHp)})`);
    }
  }
  const win = eHp <= 0 && pHp > 0;
  log.push(win ? `🏆 ${player.name} thắng sau ${round} lượt!` : `😵 ${player.name} thua sau ${round} lượt.`);
  return { win, rounds: round, playerHpLeft: Math.max(0, pHp), enemyHpLeft: Math.max(0, eHp), log };
}

/** Oẳn tù tì: trả 1 thắng, 0 hòa, -1 thua. choice: 0 kéo, 1 búa, 2 bao. */
export function oanTuTi(player: number, npc: number): number {
  if (player === npc) return 0;
  return (player - npc + 3) % 3 === 1 ? 1 : -1;
}
export const OAN_LABEL = ["✂️ Kéo", "✊ Búa", "✋ Bao"];
