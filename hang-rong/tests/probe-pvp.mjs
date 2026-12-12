/**
 * probe-pvp.mjs — QA PvP Pro: Practice/Training offline chơi thật,
 * skill editor, mobile 390px; online: nếu server đã nối module thì kiểm
 * thách đấu/phòng/đánh/thưởng, nếu chưa nối thì báo rõ BLOCKED (không giả PASS).
 * Chạy: node tests/probe-pvp.mjs [baseUrl]
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire("/home/hatch/workspace/package.json");
const { chromium } = require("playwright-core");
const BASE = (process.argv[2] || "http://127.0.0.1:8084").replace(/\/$/, "");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(HERE, "..", "shots");
fs.mkdirSync(SHOTS, { recursive: true });
const TAG = Date.now().toString(36).slice(-5);
let pass = 0, fail = 0, blocked = 0;
const results = [];
function log(line) { results.push(line); console.log(line); }
function check(name, ok, detail = "") {
  if (ok) pass++; else fail++;
  log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({
  executablePath: exe,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"],
});
async function newPage(ctx) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  return page;
}
async function seed(page, name, token) {
  await page.goto(`${BASE}/mapgame/pvp.html`, { waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__pvp), null, { timeout: 90000 });
  await page.evaluate(([n, tok]) => {
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name: n,
      appearance: { gender: "nam", face: 0, hairStyle: 2, hairColor: [0.15, 0.12, 0.1],
        skin: [0.97, 0.79, 0.63], shirt: [0.3, 0.6, 0.95], pants: [0.3, 0.45, 0.8] },
      cash: 500000, inventory: {}, shelf: [], priceTier: 1, stallOpen: true,
      spread: false, stallSlot: -1, stallTier: 0, decors: [], businessType: "Ăn uống vỉa hè",
      districtId: "khu1", unlockedDistricts: ["khu1"], fashionOwned: [], fashionEquipped: {},
      level: 50, xp: 0, selectedTitle: "", titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
      reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: tok,
    }));
  }, [name, token]);
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__pvp), null, { timeout: 90000 });
  await sleep(2500);
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
const state = (page) => H(page, () => window.__pvp.state());

log(`# probe-pvp base=${BASE} tag=${TAG}`);
const ctx = await browser.newContext({ viewport: { width: 900, height: 640 } });
const page = await newPage(ctx);
await seed(page, `PvP A ${TAG}`, `pvp-a-${TAG}-token`);
let s = await state(page);
check("pvp.html boot + 24 skill", s.skills === 24, `online=${s.online}`);

// Practice thật: đánh NPC tới khi HP giảm.
await H(page, () => window.__pvp.startPractice(false));
await sleep(500);
for (let i = 0; i < 30; i++) {
  await H(page, () => { window.__pvp.useSkill("dashStrike"); window.__pvp.useSkill("heavy"); });
  await sleep(500);
  s = await state(page);
  if (s.foe && s.foe.hp < s.foe.maxHp) break;
  // Đi lại gần NPC bằng phím D.
  await page.keyboard.down("d"); await sleep(500); await page.keyboard.up("d");
}
check("Practice đánh NPC giảm HP thật", s.foe && s.foe.hp < s.foe.maxHp,
  `foe hp=${s.foe?.hp}/${s.foe?.maxHp} combo=${s.me?.combo}`);
await page.screenshot({ path: path.join(SHOTS, "pvp-practice.png"), timeout: 90000 }).catch(() => {});

// Skill editor lưu + dùng ngay.
await H(page, () => {
  const input = document.querySelector("#skill-editor input[data-field='damageMul']");
  input.value = "3.5";
  document.getElementById("btn-skill-save").click();
});
await sleep(400);
const edited = await H(page, () => JSON.parse(localStorage.getItem("hangrong.pvp.skills.v1") || "[]")[0]?.damageMul);
check("skill editor lưu hệ số mới", edited === 3.5, `damageMul=${edited}`);
await H(page, () => document.getElementById("btn-skill-reset").click());

// Online: kiểm module đã nối chưa.
const res = await H(page, () => window.__pvp.pvpAction("pvpSkills"));
if (!res || res.ok === false) {
  blocked++;
  log(`BLOCKED PvP online chưa nối route trên server (reason=${res?.reason ?? "no_reply"}) — cần điểm nối docs/pvp/INTEGRATION.md`);
} else {
  check("PvP online skills từ server", Array.isArray(res.skills) && res.skills.length === 24);
  const ctx2 = await browser.newContext({ viewport: { width: 900, height: 640 } });
  const other = await newPage(ctx2);
  await seed(other, `PvP B ${TAG}`, `pvp-b-${TAG}-token`);
  const created = await H(page, () => window.__pvp.pvpAction("pvpCreate", { mode: "duel", room: "vo-lam" }));
  check("tạo phòng duel online", Boolean(created?.room), `room=${created?.room}`);
  const joined = await H(other, (code) => window.__pvp.pvpAction("pvpJoin", { room: code }), created.room);
  check("người thứ 2 vào phòng", joined?.ok === true);
  await H(page, () => window.__pvp.pvpAction("pvpReady"));
  await H(other, () => window.__pvp.pvpAction("pvpReady"));
  await sleep(4500);
  s = await state(page);
  check("đếm ngược xong vào fighting", s.onlineState?.phase === "fighting", `phase=${s.onlineState?.phase}`);
  await ctx2.close().catch(() => {});
}

// Mobile 390px.
const mctx = await browser.newContext({ viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true });
const m = await newPage(mctx);
await seed(m, `PvP Mobile ${TAG}`, `pvp-m-${TAG}-token`);
await H(m, () => window.__pvp.startPractice(false));
await sleep(800);
const overflow = await H(m, () => document.documentElement.scrollWidth - window.innerWidth);
check("mobile 390px tràn ngang 0", overflow <= 0, `overflow=${overflow}`);
await m.screenshot({ path: path.join(SHOTS, "pvp-mobile.png"), timeout: 90000 }).catch(() => {});
check("mobile 0 pageerror", m.errors.length === 0, m.errors.join(" | ").slice(0, 200));
check("trang chính 0 pageerror", page.errors.length === 0, page.errors.join(" | ").slice(0, 200));

await browser.close().catch(() => {});
log(`# TOTAL ${pass} PASS / ${fail} FAIL / ${blocked} BLOCKED`);
fs.writeFileSync(path.join(HERE, "probe-pvp-results.txt"), results.join("\n") + "\n");
process.exit(fail ? 1 : 0);
