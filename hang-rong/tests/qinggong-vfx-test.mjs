/**
 * tests/qinggong-vfx-test.mjs — Test logic kinh công + VFX config (không
 * cần trình duyệt/Galacean): biên dịch 2 module thuần ra /tmp rồi chạy.
 * Chạy: node tests/qinggong-vfx-test.mjs
 */
import { execSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = mkdtempSync(join(tmpdir(), "qgvfx-"));
execSync(
  `${join(root, "node_modules/.bin/tsc")} src/world/qinggong.ts src/world/vfx-config.ts ` +
  `--outDir ${out} --module nodenext --moduleResolution nodenext --target es2020 --skipLibCheck`,
  { cwd: root, stdio: "inherit" },
);
const qg = await import(join(out, "world/qinggong.js"));
const vfx = await import(join(out, "world/vfx-config.js"));

let pass = 0, fail = 0;
const check = (name, cond) => {
  if (cond) { pass++; } else { fail++; console.log(`FAIL: ${name}`); }
};
const input = (over = {}) => ({ moveX: 0, moveZ: 0, groundSpeed: 4.6, flyHeld: false, yaw: 0, ...over });
const step = (c, env, inp, seconds, events = []) => {
  for (let t = 0; t < seconds; t += 1 / 60) c.update(1 / 60, inp, env, events);
  return events;
};

// --- Mốc mở khóa + chỉ số theo cấp ---
check("unlock jump Lv1", qg.qgUnlocked("jump", 1));
check("dash khóa Lv4, mở Lv5", !qg.qgUnlocked("dash", 4) && qg.qgUnlocked("dash", 5));
check("double Lv10 / wall Lv20 / glide Lv35 / fly Lv50 / water Lv80 / triple Lv120",
  qg.qgUnlockLevel("double") === 10 && qg.qgUnlockLevel("wall") === 20 &&
  qg.qgUnlockLevel("glide") === 35 && qg.qgUnlockLevel("fly") === 50 &&
  qg.qgUnlockLevel("water") === 80 && qg.qgUnlockLevel("triple") === 120);
check("maxY Lv1=1.2 Lv50=6.8 Lv200=12.5",
  qg.qgMaxY(1) === 1.2 && qg.qgMaxY(50) === 6.8 && qg.qgMaxY(200) === 12.5);
check("maxY Lv80 qua mái cao nhất 8.1m", qg.qgMaxY(80) >= 8.2);
check("stamina Lv200=498, flyMaxSec Lv50=3 Lv200=9",
  qg.qgStats(200).staminaMax === 498 && qg.qgStats(50).flyMaxSec === 3 &&
  qg.qgStats(200).flyMaxSec === 9);
check("chỉ số tăng đơn điệu theo cấp",
  qg.qgStats(200).jumpVel > qg.qgStats(50).jumpVel &&
  qg.qgStats(50).flySpeed > qg.qgStats(10).flySpeed);

// --- Nhảy thường + tiếp đất + thể lực ---
{
  const c = new qg.QinggongController(1);
  c.reset(0, 0);
  const ev = [];
  check("Lv1 nhảy được", c.tryJump({}, ev) && c.mode === "jump");
  check("Lv1 nhảy đôi bị khóa", !c.tryJump({}, ev) &&
    ev.some((e) => e.type === "denied" && e.needLevel === 10));
  const before = c.stamina;
  step(c, {}, input(), 2, ev);
  check("tiếp đất về ground y=0", c.grounded && c.y === 0 && c.mode === "ground");
  check("thể lực hồi khi chạm đất", c.stamina > before);
  check("có event land", ev.some((e) => e.type === "land"));
}

// --- Nhảy đôi lên mái sạp (2,43m) ở Lv10 ---
{
  const roofs = qg.qgStallRoofs([0], () => 2);
  check("mái sạp bậc2 topY 2.43", roofs.length === 1 && roofs[0].topY === 2.43);
  const c = new qg.QinggongController(30);
  c.reset(0, -0.4);
  const env = { surfaces: roofs };
  c.tryJump(env);
  step(c, env, input({ moveZ: -0.55 }), 0.38);
  check("nhảy đôi Lv30 được", c.tryJump(env) && c.mode === "double");
  step(c, env, input({ moveZ: -0.35 }), 2.5);
  check(`đáp trên mái sạp y≈2.43 (y=${c.y.toFixed(2)} z=${c.z.toFixed(2)})`,
    c.grounded && Math.abs(c.y - 2.43) < 0.01);
}

// --- Dash: khóa cấp, cooldown, quãng lướt ---
{
  const low = new qg.QinggongController(3);
  check("dash khóa Lv3", !low.tryDash(1, 0, 0, {}));
  const c = new qg.QinggongController(30);
  c.reset(0, 0);
  check("dash Lv30 được", c.tryDash(1, 0, 0, {}));
  check("dash đang cooldown bị chặn", !c.tryDash(1, 0, 0, {}));
  step(c, {}, input({ moveX: 1 }), 0.3);
  check(`lướt được >1.8m (x=${c.x.toFixed(2)})`, c.x > 1.8);
}

// --- Bay qua mái nhà phố Lv80 + đáp mái ---
{
  const roofs = qg.qgShophouseRoofs();
  check("mái nhà phố procedural có mặt", roofs.length >= 8 &&
    roofs.every((r) => r.topY >= 5.4 && r.topY <= 8.2 && r.maxZ === -4.7));
  const target = roofs.reduce((a, b) => (a.topY < b.topY ? a : b));
  const cx = (target.minX + target.maxX) / 2;
  const c = new qg.QinggongController(80);
  c.reset(cx, -1.5);
  const env = { surfaces: roofs, bounds: { minX: -28.5, maxX: 28.5, minZ: -6, maxZ: 10.2 } };
  c.tryJump(env);
  step(c, env, input({ moveZ: -1 }), 0.25);
  c.tryJump(env); // nhảy đôi lấy đà cao
  const ev = step(c, env, input({ moveZ: -1, flyHeld: true }), 2.6);
  check(`bay Lv80 lên cao >5m (y=${c.y.toFixed(2)})`, c.y > 5 || ev.some((e) => e.type === "land"));
  step(c, env, input({ moveZ: -1 }), 4);
  check(`đáp mái nhà phố y=${c.y.toFixed(2)} (mái ${target.topY})`,
    c.grounded && Math.abs(c.y - target.topY) < 0.6);
}

// --- Khu cấm bay: không bay được, trần nhảy thấp ---
{
  const c = new qg.QinggongController(100);
  c.reset(0, 0);
  const env = { noFly: true };
  c.tryJump(env);
  const ev = step(c, env, input({ moveZ: -1, flyHeld: true }), 1.2);
  check("khu cấm bay không vào mode fly/glide", c.mode !== "fly" && c.mode !== "glide");
  check(`trần cấm bay ≤1.15m (y=${c.y.toFixed(2)})`, c.y <= 1.16);
  check("qgNoFlyForContext battle/indoor",
    qg.qgNoFlyForContext({ battle: true }) && qg.qgNoFlyForContext({ indoor: true }) &&
    !qg.qgNoFlyForContext({}));
  void ev;
}

// --- Chạy tường Lv30 + nhảy bật tường ---
{
  const c = new qg.QinggongController(30);
  c.reset(0, -4.55);
  c.y = 2; c.grounded = false; c.mode = "fall"; c.vx = 4.5; c.vz = 0;
  const env = { walls: qg.qgStreetWalls() };
  const ev = step(c, env, input({ moveX: 1 }), 0.4);
  check("vào mode chạy tường", ev.some((e) => e.type === "wall") || c.mode === "wall");
  check("nhảy bật khỏi tường", c.tryJump(env) && c.vz > 3);
}

// --- Đạp nước Lv80: nhanh thì nổi, chậm thì chìm ---
{
  const env = { waterZones: [{ minX: -5, maxX: 5, minZ: 4, maxZ: 9, label: "song" }] };
  const c = new qg.QinggongController(80);
  c.reset(0, 6);
  c.syncGround(0, 6);
  step(c, env, input({ moveX: 1, groundSpeed: 4.6 }), 0.2);
  check("chạy nhanh trên nước = mode water", c.mode === "water");
  step(c, env, input({ moveX: 0.2, groundSpeed: 1.2 }), 0.2);
  check("chậm lại thì chìm về ground", c.mode === "ground");
  const low = new qg.QinggongController(50);
  low.reset(0, 6); low.syncGround(0, 6);
  step(low, env, input({ moveX: 1, groundSpeed: 4.6 }), 0.2);
  check("Lv50 chưa đạp nước được", low.mode !== "water");
}

// --- Thể lực bay cạn -> rơi; pose; wire; remote sample ---
{
  const c = new qg.QinggongController(50);
  c.reset(0, 0);
  c.tryJump({});
  step(c, {}, input(), 0.2);
  c.tryJump({});
  const ev = step(c, {}, input({ moveZ: -1, flyHeld: true }), 6);
  check("bay Lv50 tối đa ~3s rồi fly-end", ev.some((e) => e.type === "fly-end"));
  const pose = qg.qgPose("fly", 1, 7, 0.5);
  check("pose bay: nghiêng + vệt gió đầy", pose.pitchDeg > 30 && pose.windTrail === 1 && pose.sleeveFlare === 1);
  check("pose dash vệt gió đầy", qg.qgPose("dash", 0, 10, 0).windTrail === 1);
  const wire = c.toWire();
  check("toWire có y+qg số", typeof wire.y === "number" && typeof wire.qg === "number");
  const s = qg.qgSampleRemote([{ t: 0, y: 0, qg: 0 }, { t: 0.1, y: 2, qg: 5 }], 0.05);
  check("remote nội suy y=1 mode fly/ground", Math.abs(s.y - 1) < 0.01);
  check("collider nhà chặn khi y thấp, qua khi trên mái",
    qg.qgColliderBlocksAtY("houses", 1) && !qg.qgColliderBlocksAtY("houses", 8.5) &&
    !qg.qgColliderBlocksAtY("counter", 2.5));
}

// --- VFX config: đủ hệ, mã khớp server Go, ngân sách, throttle ---
check("VFX đủ ≥34 loại effect", vfx.VFX_KINDS.length >= 34);
check("mã VFX khớp server-go/vfx.go (crit2 combo-sss9 level-up18 boss-die30 ko37)",
  vfx.VFX_CODE.crit === 2 && vfx.VFX_CODE["combo-sss"] === 9 &&
  vfx.VFX_CODE["level-up"] === 18 && vfx.VFX_CODE["boss-die"] === 30 &&
  vfx.VFX_CODE.ko === 37);
check("combo rank -> kind", vfx.vfxComboKind("SSS") === "combo-sss" && vfx.vfxComboKind("D") === "combo-d");
{
  const on = { enabled: true, level: 2, others: 2 };
  const hi = vfx.vfxBudget(on, 2, 4);
  const low = vfx.vfxBudget(on, 0, 32);
  const off = vfx.vfxBudget({ ...on, enabled: false }, 2, 4);
  check(`ngân sách hạt cao=${hi.maxActive} thấp+đông32=${low.maxActive} tắt=0`,
    hi.maxActive === 600 && low.maxActive < 90 && off.maxActive === 0);
  check("spawnCount bị trần ngân sách chặn",
    vfx.vfxSpawnCount("boss-die", hi, hi.maxActive) === 0 &&
    vfx.vfxSpawnCount("boss-die", hi, 0) > 20);
  check("đông 32: effect nhỏ người khác bị bỏ, boss-die gần vẫn hiện",
    !vfx.vfxShouldShowRemote("double-jump", on, 5, 32) &&
    vfx.vfxShouldShowRemote("boss-die", on, 12, 32) &&
    !vfx.vfxShouldShowRemote("boss-die", { ...on, others: 0 }, 5, 4));
  const gate = new vfx.VfxSyncGate();
  check("sync gate: hit không gửi server", gate.trySend("hit", 0, 1, 0, 0, 1, 0) === null);
  check("sync gate: level-up gửi được", gate.trySend("level-up", 0, 1, 0, 0, 1, 0)?.kind === 18);
  check("sync gate: cùng loại spam bị throttle",
    gate.trySend("level-up", 0, 1, 0, 0, 1, 0.1) === null);
  check("parse wire rác bị loại",
    vfx.vfxParseWire({ kind: 1, x: 0, y: 1, z: 0 }) === null &&
    vfx.vfxParseWire({ kind: 18, x: 999, y: 1, z: 0 }) === null &&
    vfx.vfxParseWire({ kind: 18, x: 1, y: 2, z: 0, power: 2 })?.kindName === "level-up");
}

// --- Bench logic: 32 controller kinh công + ngân sách VFX ---
{
  const ctrls = Array.from({ length: 32 }, (_, i) => {
    const c = new qg.QinggongController(50 + i * 4);
    c.reset(i - 16, -1);
    c.tryJump({});
    return c;
  });
  const env = { surfaces: qg.qgShophouseRoofs(), walls: qg.qgStreetWalls() };
  const ev = [];
  const t0 = performance.now();
  for (let f = 0; f < 600; f++) {
    for (const c of ctrls) {
      ev.length = 0;
      c.update(1 / 60, input({ moveZ: -1, flyHeld: f % 240 < 150 }), env, ev);
    }
    vfx.vfxBudget(vfx.VFX_DEFAULT_SETTINGS, f % 3, 32);
  }
  const ms = performance.now() - t0;
  console.log(`bench: 32 kinh công × 600 frame = ${ms.toFixed(1)}ms (${(ms / 600).toFixed(3)}ms/frame)`);
  check("bench logic <1ms/frame cho 32 người", ms / 600 < 1);
}

console.log(`${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
