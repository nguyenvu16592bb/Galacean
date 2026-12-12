/**
 * pvp-skills.js — Dữ liệu skill PvP Pro (12 nhóm) + skill editor data-driven.
 * Khớp server-go/pvp.go; khi server nối route, client tải /pvp/skills để
 * đồng bộ. Editor sửa bản local (localStorage) để test cân bằng ở Practice;
 * online server vẫn quyết số liệu thật.
 */
export const PVP_SKILLS = [
  { id: "punch1", name: "Đấm thẳng", group: "basic", damageMul: 1.0, range: 1.9, angleDeg: 120, cooldownMs: 420, energyCost: 0, staminaCost: 6, effect: "", effectMs: 0, knockback: 0.3, maxTargets: 1, hitboxR: 0.55, anim: "Attack1" },
  { id: "punch2", name: "Đấm móc", group: "combo", damageMul: 1.1, range: 1.9, angleDeg: 120, cooldownMs: 420, energyCost: 0, staminaCost: 6, effect: "", effectMs: 0, knockback: 0.3, maxTargets: 1, hitboxR: 0.55, anim: "Attack2" },
  { id: "punch3", name: "Đấm xoáy", group: "combo", damageMul: 1.25, range: 2.0, angleDeg: 150, cooldownMs: 480, energyCost: 5, staminaCost: 8, effect: "knockback", effectMs: 0, knockback: 0.8, maxTargets: 2, hitboxR: 0.6, anim: "Attack3" },
  { id: "kick1", name: "Đá quét", group: "basic", damageMul: 1.35, range: 2.2, angleDeg: 130, cooldownMs: 750, energyCost: 0, staminaCost: 11, effect: "slow", effectMs: 1200, knockback: 0.5, maxTargets: 2, hitboxR: 0.65, anim: "Attack4" },
  { id: "kick2", name: "Đá bay", group: "combo", damageMul: 1.5, range: 2.4, angleDeg: 110, cooldownMs: 850, energyCost: 8, staminaCost: 13, effect: "launch", effectMs: 700, knockback: 1.1, maxTargets: 1, hitboxR: 0.6, anim: "Attack5" },
  { id: "heavy", name: "Chưởng nặng", group: "heavy", damageMul: 1.9, range: 2.1, angleDeg: 100, cooldownMs: 1600, energyCost: 15, staminaCost: 18, effect: "guardBreak", effectMs: 0, knockback: 1.4, maxTargets: 1, hitboxR: 0.7, anim: "Heavy" },
  { id: "dashStrike", name: "Lướt đánh", group: "dash", damageMul: 1.2, range: 3.2, angleDeg: 90, cooldownMs: 2200, energyCost: 12, staminaCost: 10, effect: "", effectMs: 0, knockback: 0.6, maxTargets: 1, hitboxR: 0.6, anim: "Skill" },
  { id: "spin", name: "Xoay ghế nhựa", group: "aoe", damageMul: 1.4, range: 2.6, angleDeg: 360, cooldownMs: 3200, energyCost: 20, staminaCost: 16, effect: "knockback", effectMs: 0, knockback: 1.2, maxTargets: 5, hitboxR: 0.9, anim: "Skill" },
  { id: "slam", name: "Đập bàn chợ", group: "aoe", damageMul: 1.7, range: 2.8, angleDeg: 360, cooldownMs: 4200, energyCost: 26, staminaCost: 20, effect: "stun", effectMs: 900, knockback: 0.8, maxTargets: 5, hitboxR: 1.0, anim: "Heavy" },
  { id: "stunPalm", name: "Điểm huyệt", group: "control", damageMul: 0.8, range: 1.8, angleDeg: 100, cooldownMs: 5000, energyCost: 22, staminaCost: 12, effect: "stun", effectMs: 1400, knockback: 0.2, maxTargets: 1, hitboxR: 0.5, anim: "Skill" },
  { id: "rootTrap", name: "Trói dây thừng", group: "control", damageMul: 0.6, range: 2.6, angleDeg: 80, cooldownMs: 6000, energyCost: 24, staminaCost: 12, effect: "root", effectMs: 1800, knockback: 0, maxTargets: 1, hitboxR: 0.55, anim: "Skill" },
  { id: "uppercut", name: "Hất tung", group: "control", damageMul: 1.3, range: 1.9, angleDeg: 110, cooldownMs: 3800, energyCost: 18, staminaCost: 14, effect: "launch", effectMs: 900, knockback: 0.7, maxTargets: 1, hitboxR: 0.6, anim: "Heavy" },
  { id: "healTea", name: "Trà đá hồi sức", group: "heal", damageMul: 0, range: 0, angleDeg: 0, cooldownMs: 9000, energyCost: 30, staminaCost: 0, effect: "heal", effectMs: 0, knockback: 0, maxTargets: 0, hitboxR: 0, anim: "Skill" },
  { id: "shieldUmbrella", name: "Dù che chợ", group: "buff", damageMul: 0, range: 0, angleDeg: 0, cooldownMs: 11000, energyCost: 26, staminaCost: 0, effect: "shield", effectMs: 6000, knockback: 0, maxTargets: 0, hitboxR: 0, anim: "Block" },
  { id: "speedSandals", name: "Dép tổ ong thần tốc", group: "buff", damageMul: 0, range: 0, angleDeg: 0, cooldownMs: 10000, energyCost: 20, staminaCost: 0, effect: "speed", effectMs: 5000, knockback: 0, maxTargets: 0, hitboxR: 0, anim: "Run" },
  { id: "guard", name: "Đỡ đòn", group: "guard", damageMul: 0, range: 0, angleDeg: 0, cooldownMs: 900, energyCost: 0, staminaCost: 8, effect: "", effectMs: 700, knockback: 0, maxTargets: 0, hitboxR: 0, anim: "Block" },
  { id: "parry", name: "Phản đòn", group: "counter", damageMul: 0, range: 0, angleDeg: 0, cooldownMs: 2400, energyCost: 10, staminaCost: 10, effect: "", effectMs: 350, knockback: 0, maxTargets: 0, hitboxR: 0, anim: "Parry" },
  { id: "dodge", name: "Né lăn", group: "dash", damageMul: 0, range: 0, angleDeg: 0, cooldownMs: 1300, energyCost: 0, staminaCost: 13, effect: "", effectMs: 450, knockback: 0, maxTargets: 0, hitboxR: 0, anim: "Dodge" },
  { id: "counterStrike", name: "Phản kích", group: "counter", damageMul: 1.6, range: 2.2, angleDeg: 130, cooldownMs: 3000, energyCost: 16, staminaCost: 12, effect: "knockback", effectMs: 0, knockback: 1.0, maxTargets: 1, hitboxR: 0.65, anim: "Skill" },
  { id: "ultimate", name: "Tuyệt chiêu Chợ Lớn", group: "ultimate", damageMul: 2.6, range: 3.0, angleDeg: 360, cooldownMs: 12000, energyCost: 60, staminaCost: 26, effect: "launch", effectMs: 1000, knockback: 1.8, maxTargets: 6, hitboxR: 1.1, anim: "Skill" },
  { id: "taunt", name: "Khiêu khích", group: "taunt", damageMul: 0, range: 4, angleDeg: 360, cooldownMs: 4000, energyCost: 0, staminaCost: 0, effect: "", effectMs: 0, knockback: 0, maxTargets: 0, hitboxR: 0, anim: "Taunt" },
  { id: "jumpAttack", name: "Nhảy chém", group: "dash", damageMul: 1.45, range: 2.3, angleDeg: 120, cooldownMs: 2600, energyCost: 14, staminaCost: 14, effect: "knockback", effectMs: 0, knockback: 0.9, maxTargets: 2, hitboxR: 0.65, anim: "AirAttack" },
  { id: "sweep", name: "Quét trụ", group: "heavy", damageMul: 1.55, range: 2.3, angleDeg: 180, cooldownMs: 2800, energyCost: 16, staminaCost: 16, effect: "root", effectMs: 700, knockback: 0.5, maxTargets: 3, hitboxR: 0.75, anim: "Heavy" },
  { id: "rage", name: "Nổi giận chợ cá", group: "buff", damageMul: 0, range: 0, angleDeg: 0, cooldownMs: 14000, energyCost: 34, staminaCost: 0, effect: "speed", effectMs: 6000, knockback: 0, maxTargets: 0, hitboxR: 0, anim: "Taunt" },
];

export const PVP_MAPS = [
  { id: "vo-lam", name: "Võ Lâm Chợ Lớn", sky: "#ffe3b3", ground: "#d9a05b", accent: "#b23c14" },
  { id: "san-thanh", name: "Sân Thành Cổ", sky: "#cfd8dc", ground: "#90a4ae", accent: "#455a64" },
  { id: "rung-truc", name: "Rừng Trúc", sky: "#c8e6c9", ground: "#66bb6a", accent: "#2e7d32" },
  { id: "dinh-nui", name: "Đỉnh Núi", sky: "#bbdefb", ground: "#a1887f", accent: "#5d4037" },
  { id: "san-chua", name: "Sân Chùa", sky: "#fff3e0", ground: "#ffcc80", accent: "#e65100" },
  { id: "vo-dai-co", name: "Võ Đài Cổ", sky: "#f3e5f5", ground: "#ba68c8", accent: "#6a1b9a" },
  { id: "bang-hoi", name: "Bang Hội", sky: "#ffecb3", ground: "#ffb300", accent: "#ff6f00" },
  { id: "giai-dau", name: "Đấu Trường Giải Đấu", sky: "#e3f2fd", ground: "#64b5f6", accent: "#1565c0" },
];

const EDIT_KEY = "hangrong.pvp.skills.v1";
export function loadSkills() {
  try {
    const edited = JSON.parse(localStorage.getItem(EDIT_KEY) || "null");
    if (Array.isArray(edited) && edited.length) return edited;
  } catch { /* dùng mặc định */ }
  return PVP_SKILLS.map((s) => ({ ...s }));
}
export function saveSkills(skills) {
  localStorage.setItem(EDIT_KEY, JSON.stringify(skills));
}
export function resetSkills() { localStorage.removeItem(EDIT_KEY); }
