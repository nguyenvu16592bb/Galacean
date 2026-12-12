/**
 * pvp-core.js — Combat state machine + damage calculator + hitbox/hurtbox
 * phía client (Practice/Training offline + dự đoán hiển thị online).
 * Online server Go là nguồn chân lý; core này KHÔNG quyết kết quả online.
 */
export const ANIM_STATES = ["Idle", "Walk", "Run", "Attack1", "Attack2", "Attack3",
  "Attack4", "Attack5", "Heavy", "Skill", "Block", "Parry", "Dodge", "Hit",
  "Knockback", "Stun", "Knockdown", "GetUp", "Jump", "AirAttack", "Death",
  "Victory", "Defeat", "Taunt"];

export function makeFighter(name, x, stats, team = -1) {
  return {
    name, x, z: 1, yaw: x < 0 ? Math.PI / 2 : -Math.PI / 2, team,
    stats, hp: stats.health, maxHp: stats.health, energy: 50, stamina: 100,
    state: "Idle", stateUntil: 0, comboStep: 0, comboUntil: 0, combo: 0,
    cooldowns: {}, guardUntil: 0, parryUntil: 0, dodgeUntil: 0,
    stunUntil: 0, rootUntil: 0, shield: 0, shieldUntil: 0, speedUntil: 0,
    ko: 0, dead: false, vx: 0, vz: 0,
  };
}

/** Sát thương minh bạch (khớp công thức server). */
export function calcDamage(atk, def, skill, rng = Math.random) {
  const accuracy = 0.92 + Math.min(0.06, atk.stats.intelligence * 0.0002);
  const evasion = Math.min(0.18, def.stats.beauty * 0.0006);
  if (rng() > accuracy - evasion) return { dmg: 0, crit: false, evaded: true };
  let dmg = atk.stats.damage * skill.damageMul - def.stats.defense * 0.55;
  dmg *= 0.92 + rng() * 0.16;
  const crit = rng() < Math.min(0.3, 0.05 + atk.stats.intelligence * 0.0008);
  if (crit) dmg *= 1.6;
  return { dmg: Math.max(1, Math.min(90, dmg)), crit, evaded: false };
}

const OBSTACLES = [[-6, 2.6, 1.8, 1.3], [6, 2.6, 1.8, 1.3], [-14, 0.6, 1.8, 1.3],
  [14, 0.6, 1.8, 1.3], [-20, 3.6, 2.2, 1.2], [20, 3.6, 2.2, 1.2],
  [-10, -2.7, 3.2, 0.7], [10, -2.7, 3.2, 0.7], [0, -2.7, 2.6, 0.7]];

export function segmentBlocked(x1, z1, x2, z2) {
  for (const [cx, cz, hw, hd] of OBSTACLES) {
    const minX = cx - hw, maxX = cx + hw, minZ = cz - hd, maxZ = cz + hd;
    let t0 = 0, t1 = 1, ok = true;
    for (const [start, d, lo, hi] of [[x1, x2 - x1, minX, maxX], [z1, z2 - z1, minZ, maxZ]]) {
      if (Math.abs(d) < 1e-9) { if (start < lo || start > hi) ok = false; continue; }
      let ta = (lo - start) / d, tb = (hi - start) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) ok = false;
    }
    if (ok && t1 > 0.05 && t0 < 0.95) return true;
  }
  return false;
}

/** Ra đòn trong Practice: validate cooldown/energy/tầm/góc/vật cản như server. */
export function applyAttack(atk, defenders, skill, now) {
  if (atk.dead) return { ok: false, reason: "dead" };
  if (now < atk.stunUntil) return { ok: false, reason: "stunned" };
  if ((atk.cooldowns[skill.id] ?? 0) > now) return { ok: false, reason: "cooldown" };
  if (atk.energy < skill.energyCost) return { ok: false, reason: "no_energy" };
  if (atk.stamina < skill.staminaCost) return { ok: false, reason: "no_stamina" };
  let mul = skill.damageMul;
  if (skill.group === "basic" || skill.group === "combo") {
    if (now > atk.comboUntil) atk.comboStep = 0;
    atk.comboStep = atk.comboStep >= 5 ? 1 : atk.comboStep + 1;
    atk.comboUntil = now + 900;
    mul *= 1 + (atk.comboStep - 1) * 0.06;
  }
  atk.cooldowns[skill.id] = now + skill.cooldownMs;
  atk.energy -= skill.energyCost;
  atk.stamina -= skill.staminaCost;
  atk.state = skill.anim;
  atk.stateUntil = now + 350;
  if (skill.effect === "heal") {
    const heal = atk.maxHp * 0.25;
    atk.hp = Math.min(atk.maxHp, atk.hp + heal);
    return { ok: true, healed: heal, hits: [] };
  }
  if (skill.effect === "shield") { atk.shield = 40; atk.shieldUntil = now + skill.effectMs; return { ok: true, hits: [] }; }
  if (skill.effect === "speed") { atk.speedUntil = now + skill.effectMs; return { ok: true, hits: [] }; }
  const hits = [];
  const targets = defenders
    .filter((d) => !d.dead && d !== atk && !(atk.team >= 0 && d.team === atk.team))
    .map((d) => ({ d, dist: Math.hypot(d.x - atk.x, d.z - atk.z) }))
    .filter(({ d, dist }) => {
      if (dist > skill.range + skill.hitboxR + 0.35) return false;
      if (skill.angleDeg < 360 && dist > 0.9) {
        let diff = Math.atan2(d.x - atk.x, d.z - atk.z) - atk.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) > skill.angleDeg * Math.PI / 360) return false;
      }
      return !segmentBlocked(atk.x, atk.z, d.x, d.z);
    })
    .sort((a, b) => a.dist - b.dist)
    .slice(0, skill.maxTargets);
  for (const { d: def, dist } of targets) {
    if (now < def.dodgeUntil) { hits.push({ name: def.name, dodged: true }); continue; }
    const { dmg: raw, crit, evaded } = calcDamage(atk, def, { ...skill, damageMul: mul });
    if (evaded) { hits.push({ name: def.name, evaded: true }); continue; }
    let dmg = raw;
    if (now < def.parryUntil) {
      atk.hp -= dmg * 0.5;
      atk.stunUntil = now + 600;
      atk.state = "Stun";
      hits.push({ name: def.name, parried: true, reflected: dmg * 0.5 });
      continue;
    }
    if (now < def.guardUntil && skill.effect !== "guardBreak") dmg *= 0.3;
    if (def.shield > 0 && now < def.shieldUntil) {
      const absorbed = Math.min(def.shield, dmg);
      def.shield -= absorbed;
      dmg -= absorbed;
    }
    def.hp -= dmg;
    atk.combo++;
    atk.energy = Math.min(100, atk.energy + 6);
    def.state = "Hit";
    def.stateUntil = now + 300;
    if (skill.effect === "stun" || skill.effect === "launch") {
      def.stunUntil = now + skill.effectMs;
      def.state = skill.effect === "stun" ? "Stun" : "Knockback";
    }
    if (skill.effect === "root") { def.rootUntil = now + skill.effectMs; def.state = "Stun"; }
    if (skill.knockback > 0 && dist > 0.01) {
      def.vx += (def.x - atk.x) / dist * skill.knockback * 2.2;
      def.vz += (def.z - atk.z) / dist * skill.knockback * 2.2;
    }
    if (def.hp <= 0) { def.hp = 0; def.dead = true; def.state = "Death"; atk.ko++; }
    hits.push({ name: def.name, dmg, crit, hp: def.hp });
  }
  if (!hits.length) atk.combo = 0;
  return { ok: true, hits, miss: hits.length === 0, comboStep: atk.comboStep };
}

export function applyGuard(f, skill, now) {
  if ((f.cooldowns[skill.id] ?? 0) > now) return { ok: false, reason: "cooldown" };
  if (f.stamina < skill.staminaCost || f.energy < skill.energyCost) return { ok: false, reason: "no_stamina" };
  f.cooldowns[skill.id] = now + skill.cooldownMs;
  f.stamina -= skill.staminaCost;
  f.energy -= skill.energyCost;
  if (skill.id === "guard") { f.guardUntil = now + skill.effectMs; f.state = "Block"; }
  if (skill.id === "parry") { f.parryUntil = now + skill.effectMs; f.state = "Parry"; }
  if (skill.id === "dodge") { f.dodgeUntil = now + skill.effectMs; f.state = "Dodge"; }
  f.stateUntil = now + skill.effectMs;
  return { ok: true };
}

export function tickFighter(f, dt, now) {
  f.stamina = Math.min(100, f.stamina + 14 * dt);
  f.energy = Math.min(100, f.energy + 4 * dt);
  f.x = Math.max(-27, Math.min(27, f.x + f.vx * dt));
  f.z = Math.max(-3.2, Math.min(5.8, f.z + f.vz * dt));
  f.vx *= Math.exp(-6 * dt);
  f.vz *= Math.exp(-6 * dt);
  if (!f.dead && now > f.stateUntil && f.state !== "Idle") f.state = "Idle";
}
