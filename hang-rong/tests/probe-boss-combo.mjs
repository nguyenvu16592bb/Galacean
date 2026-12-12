/**
 * probe-boss-combo.mjs — Boss cấp 1→200 + bảng 200 cấp + điểm tiềm năng +
 * combo phòng tập: boss.html danh sách/mở khóa, thắng boss Lv1 offline +
 * thưởng, pha 2, 2 client online chia thưởng, mobile 390px, screenshot.
 * Chạy: node tests/probe-boss-combo.mjs [baseUrl] (server phải bản mới nhất)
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
let pass = 0, fail = 0;
const results = [];
function log(l) { results.push(l); console.log(l); }
function check(name, ok, detail = "") {
  if (ok) pass++; else fail++;
  log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({ executablePath: exe,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"] });

async function seed(page, name, token, level) {
  await page.goto(`${BASE}/index.html`, { waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  await page.evaluate(([n, tok, lv]) => {
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name: n,
      appearance: { gender: "nam", face: 0, hairStyle: 2, hairColor: [0.15, 0.12, 0.1],
        skin: [0.97, 0.79, 0.63], shirt: [0.3, 0.6, 0.95], pants: [0.3, 0.45, 0.8] },
      cash: 500000, inventory: { "tra-da": 10 }, shelf: ["tra-da"], priceTier: 1,
      stallOpen: true, spread: false, stallSlot: -1, stallTier: 0, decors: [],
      businessType: "Ăn uống vỉa hè", districtId: "khu1", unlockedDistricts: ["khu1"],
      fashionOwned: [], fashionEquipped: {}, level: lv, xp: 0, selectedTitle: "",
      titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
      potential: { str: 0, vit: 0, agi: 0, int: 0, luk: 0 }, bossKills: {}, bossBestMs: {},
      reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: tok,
    }));
  }, [name, token, level]);
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
}

const ctx = await browser.newContext({ viewport: { width: 900, height: 640 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await seed(page, `Boss ${TAG}`, `boss-a-${TAG}-token`, 50);

// Bảng 200 cấp + điểm tiềm năng bền server/reload.
const table = await page.evaluate(() => window.__hangrong.levelTable());
let monotonic = table.length === 200;
for (let i = 1; i < table.length; i++) {
  const a = table[i - 1], b = table[i];
  if (b.hp < a.hp || b.atk < a.atk || b.def < a.def || b.crit < a.crit ||
      b.potentialPoints !== a.potentialPoints + 3) monotonic = false;
}
check("bảng đủ 200 cấp chỉ số đơn điệu", monotonic,
  `Lv200 hp=${table[199].hp} atk=${table[199].atk} điểm=${table[199].potentialPoints}`);
await page.evaluate(async () => {
  await window.__hangrong.allocPotential("str");
  await window.__hangrong.allocPotential("vit");
});
const pot1 = await page.evaluate(() => window.__hangrong.potential());
check("phân bổ điểm tiềm năng (Lv50 có 147 điểm)", pot1.str === 1 && pot1.vit === 1 && pot1.free === 145,
  JSON.stringify(pot1));
await page.reload({ waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
await sleep(2500);
const pot2 = await page.evaluate(() => window.__hangrong.potential());
check("điểm tiềm năng bền sau reload/server", pot2.str === 1 && pot2.vit === 1, JSON.stringify(pot2));

// Boss.html: danh sách + thắng boss Lv1 offline + thưởng.
await page.goto(`${BASE}/mapgame/boss.html`, { waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => Boolean(window.__boss), null, { timeout: 60000 });
await sleep(1500);
const bossInfo = await page.evaluate(() => ({
  count: window.__boss.bosses().length,
  cards: document.querySelectorAll(".boss-card").length,
  locked: document.querySelectorAll(".boss-card.locked").length,
  state: window.__boss.state(),
}));
check("boss.html liệt kê 41 boss, khóa theo cấp", bossInfo.count === 41 && bossInfo.cards === 41 && bossInfo.locked > 0,
  `boss=${bossInfo.count} khóa=${bossInfo.locked} Lv=${bossInfo.state.level}`);
const cash0 = bossInfo.state.cash;
await page.evaluate(() => window.__boss.startOffline(1));
let won = false, phase2 = false;
for (let i = 0; i < 60; i++) {
  const s = await page.evaluate(() => window.__boss.state());
  if (s.boss?.phase >= 2) phase2 = true;
  if (s.boss?.dead) { won = true; break; }
  await page.evaluate((move) => {
    window.__boss.moveTo(4.8, 1.2);
    window.__boss.attack(move);
  }, ["punch", "kick", "special"][i % 3]);
  await sleep(650);
}
await sleep(1500);
const afterWin = await page.evaluate(() => window.__boss.state());
check("thắng boss Lv1 offline + pha 2 đổi chiêu", won && phase2,
  `won=${won} phase2=${phase2} combo=${JSON.stringify(afterWin.combo)}`);
check("thưởng boss + kỷ lục lưu", afterWin.cash > cash0 && (afterWin.bossKills["boss-1"] ?? 0) >= 1,
  `cash ${cash0} -> ${afterWin.cash} kills=${JSON.stringify(afterWin.bossKills)}`);
await page.screenshot({ path: path.join(SHOTS, "boss-lv1-win.png") });

// Combo phòng tập battle: chuỗi dài hạng + screenshot.
await page.goto(`${BASE}/mapgame/battle.html`, { waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => Boolean(window.__mapgame?.startComboTraining), null, { timeout: 90000 });
await sleep(2000);
await page.evaluate(() => window.__mapgame.startComboTraining());
for (let i = 0; i < 20; i++) {
  await page.evaluate((move) => window.__mapgame.attack(move),
    ["punch", "kick", "punch", "kick", "special"][i % 5]);
  await sleep(420);
}
const combo = await page.evaluate(() => window.__mapgame.comboState());
check("phòng tập combo chuỗi dài + hạng", combo.hits >= 5 && combo.rank !== "",
  JSON.stringify(combo));
await page.screenshot({ path: path.join(SHOTS, "combo-training.png") });

// Online 2 client cùng đánh boss chia thưởng.
const ctx2 = await browser.newContext({ viewport: { width: 700, height: 500 } });
const pageB = await ctx2.newPage();
pageB.on("pageerror", (e) => errors.push(String(e)));
await seed(pageB, `Boss B ${TAG}`, `boss-b-${TAG}-token`, 50);
await page.goto(`${BASE}/mapgame/boss.html`, { waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => Boolean(window.__boss), null, { timeout: 60000 });
await pageB.goto(`${BASE}/mapgame/boss.html`, { waitUntil: "commit", timeout: 120000 });
await pageB.waitForFunction(() => Boolean(window.__boss), null, { timeout: 60000 });
await sleep(2000);
await page.evaluate(() => { window.__boss.startOffline(1); });
await page.evaluate(async () => {
  document.querySelector('[data-select="1"]')?.click();
  await window.__boss.createOnline();
});
await sleep(1200);
const room = await page.evaluate(() => window.__boss.state().room);
check("tạo phòng boss online", Boolean(room), `room=${room}`);
if (room) {
  await pageB.evaluate(async (code) => {
    document.getElementById("join-code").value = code;
    await window.__boss.joinOnline();
  }, room);
  await sleep(1500);
  const cashA0 = (await page.evaluate(() => window.__boss.state())).cash;
  const cashB0 = (await pageB.evaluate(() => window.__boss.state())).cash;
  let finished = false;
  for (let i = 0; i < 70; i++) {
    const s = await page.evaluate(() => window.__boss.state());
    if (s.onlineState?.phase === "finished") { finished = true; break; }
    const bossNpc = (s.onlineState?.npcs ?? []).find((n) => n.boss && !n.dead)
      ?? (s.onlineState?.npcs ?? []).find((n) => !n.dead);
    if (bossNpc) {
      await page.evaluate(([x, z, move]) => { window.__boss.moveTo(x, z); window.__boss.attack(move); },
        [bossNpc.x - 1.2, bossNpc.z, ["punch", "kick", "special"][i % 3]]);
      await pageB.evaluate(([x, z, move]) => { window.__boss.moveTo(x, z); window.__boss.attack(move); },
        [bossNpc.x + 1.2, bossNpc.z, ["kick", "punch", "special"][i % 3]]);
    }
    await sleep(700);
  }
  await sleep(1500);
  const gainA = (await page.evaluate(() => window.__boss.state())).cash - cashA0;
  const gainB = (await pageB.evaluate(() => window.__boss.state())).cash - cashB0;
  check("2 client online hạ boss chia thưởng đóng góp", finished && gainA > 0 && gainB > 0,
    `finished=${finished} A+${gainA} B+${gainB} tổng=${gainA + gainB}`);
  await page.screenshot({ path: path.join(SHOTS, "boss-online.png") });
}

// Mobile 390px.
const ctxM = await browser.newContext({ viewport: { width: 390, height: 780 } });
const pageM = await ctxM.newPage();
await seed(pageM, `Boss M ${TAG}`, `boss-m-${TAG}-token`, 10);
await pageM.goto(`${BASE}/mapgame/boss.html`, { waitUntil: "commit", timeout: 120000 });
await pageM.waitForFunction(() => Boolean(window.__boss), null, { timeout: 60000 });
await sleep(1200);
await pageM.evaluate(() => window.__boss.startOffline(1));
await sleep(800);
const mob = await pageM.evaluate(() => ({
  overflow: document.documentElement.scrollWidth - innerWidth,
  cards: document.querySelectorAll(".boss-card").length,
}));
check("boss.html mobile 390px tràn 0", mob.overflow <= 0 && mob.cards === 41, JSON.stringify(mob));
await pageM.screenshot({ path: path.join(SHOTS, "boss-mobile.png") });

check("0 pageerror", errors.length === 0, errors.slice(0, 2).join(" | "));
log(`# probe-boss-combo: ${pass} PASS / ${fail} FAIL`);
fs.writeFileSync(path.join(HERE, "probe-boss-combo-results.txt"), results.join("\n") + "\n");
await browser.close();
process.exit(fail ? 1 : 0);
