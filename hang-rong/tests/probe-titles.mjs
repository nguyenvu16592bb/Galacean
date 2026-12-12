/**
 * probe-titles.mjs — Danh hiệu 1→200 + hào quang/vòng pháp trận:
 * cấp mẫu 1/10/50/100/150/200 (danh hiệu+màu+bậc hào quang), đeo danh hiệu
 * cũ, nhận thưởng 1 lần, remote thấy danh hiệu, lên cấp qua ngưỡng có
 * thông báo, hồ sơ liệt kê đủ 30, mobile 390px.
 * Chạy: node tests/probe-titles.mjs [baseUrl]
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
function log(line) { results.push(line); console.log(line); }
function check(name, ok, detail = "") {
  if (ok) pass++; else fail++;
  log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}
async function guard(name, fn) {
  try { await fn(); }
  catch (e) { check(name, false, `exception: ${String(e).slice(0, 260)}`); }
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
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("WebSocket connection")) page.errors.push(m.text());
  });
  return page;
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
const state = (page) => H(page, () => window.__hangrong.state());
async function waitState(page, pred, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { const s = await state(page); if (pred(s)) return s; } catch { /* chưa boot */ }
    await sleep(400);
  }
  return state(page).catch(() => null);
}
async function seed(page, name, token, level, xp = 0) {
  await page.goto(`${BASE}/index.html`, { waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  await H(page, ([n, tok, lv, x]) => {
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name: n,
      appearance: { gender: "nam", face: 0, hairStyle: 2, hairColor: [0.15, 0.12, 0.1],
        skin: [0.97, 0.79, 0.63], shirt: [0.3, 0.6, 0.95], pants: [0.3, 0.45, 0.8] },
      cash: 500000, inventory: { "tra-da": 10 }, shelf: ["tra-da"], priceTier: 1,
      stallOpen: true, spread: false, stallSlot: -1, stallTier: 0, decors: [],
      businessType: "Ăn uống vỉa hè", districtId: "khu1", unlockedDistricts: ["khu1"],
      fashionOwned: [], fashionEquipped: {}, level: lv, xp: x, selectedTitle: "",
      titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
      reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: tok,
    }));
  }, [name, token, level, xp]);
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  for (let i = 0; i < 15; i++) {
    const inGame = await H(page, () => {
      const m = document.getElementById("menu");
      if (m && getComputedStyle(m).display === "none") return true;
      window.__hangrong.start(); return false;
    }).catch(() => false);
    if (inGame) break;
    await sleep(800);
  }
  return waitState(page, (s) => s.online, 60000);
}

log(`# probe-titles base=${BASE} tag=${TAG}`);
const ctx = await browser.newContext({ viewport: { width: 900, height: 506 } });
const page = await newPage(ctx);
const EXPECT = [
  [1, "Tân Binh Chợ Lớn", "Thường"],
  [10, "Bụi Đời Chợ Lớn", "Xanh lá"],
  [50, "Ông Bầu Khu Phố", "Tím"],
  [100, "Võ Lâm Chợ Lớn", "Vàng"],
  [150, "Thánh Chợ Lớn", "Đỏ"],
  [200, "Ông Chủ Chợ Lớn Huyền Thoại", "Huyền thoại"],
];

await guard("bảng 30 danh hiệu cấp 1→200", async () => {
  await seed(page, `Danh Hiệu ${TAG}`, `titles-a-${TAG}-token`, 200); // server nhận Lv200 qua hello; setLevel local chỉ để xem từng bậc
  const titles = await H(page, () => window.__hangrong.titles());
  check("30 danh hiệu, 1→200", titles.length === 30 && titles[0].level === 1 && titles[29].level === 200,
    `${titles.length} danh hiệu`);
});

for (const [level, name, tier] of EXPECT) {
  await guard(`cấp ${level} danh hiệu + hào quang`, async () => {
    await H(page, (lv) => window.__hangrong.setLevel(lv, 0), level);
    await sleep(700);
    const s = await state(page);
    const label = await H(page, () => document.querySelector(".player-tag")?.textContent ?? "");
    const hud = await H(page, () => document.getElementById("hud-title")?.textContent ?? "");
    check(`Lv${level} đeo "${name}"`, s.title?.name === name && label.includes(name) && hud.includes(name),
      `title=${s.title?.name} label="${label.trim()}"`);
    check(`Lv${level} hào quang bậc ${tier}`, s.aura?.tier === tier, `aura=${s.aura?.tier}`);
    if ([1, 50, 200].includes(level)) {
      await page.screenshot({ path: path.join(SHOTS, `title-lv${level}.png`), timeout: 90000 }).catch(() => {});
    }
  });
}

await guard("đeo danh hiệu cũ + nhận thưởng 1 lần (server)", async () => {
  // Server Lv200 (seed), local đang Lv200: chọn danh hiệu cũ + nhận thưởng qua server.
  await H(page, () => window.__hangrong.selectTitle("bui-doi-cho-lon"));
  await sleep(600);
  let s = await state(page);
  check("đeo lại danh hiệu Lv10 khi đang Lv200", s.title?.id === "bui-doi-cho-lon" && s.aura?.tier === "Xanh lá",
    `title=${s.title?.id} aura=${s.aura?.tier}`);
  const cash0 = s.cash;
  await H(page, () => window.__hangrong.claimTitle("bui-doi-cho-lon"));
  await sleep(600);
  s = await state(page);
  check("nhận thưởng danh hiệu +12.000đ", s.cash === cash0 + 12000, `${cash0} -> ${s.cash}`);
  await H(page, () => window.__hangrong.claimTitle("bui-doi-cho-lon"));
  await sleep(600);
  s = await state(page);
  check("nhận lần 2 bị chặn, tiền không đổi", s.cash === cash0 + 12000, `cash=${s.cash}`);
  await H(page, () => window.__hangrong.selectTitle(""));
  await sleep(400);
});

await guard("hồ sơ liệt kê đủ danh hiệu + xem trước hào quang", async () => {
  await H(page, () => window.__hangrong.openProfile());
  await sleep(800);
  const info = await H(page, () => ({
    text: document.getElementById("panel-body")?.textContent ?? "",
    buttons: document.querySelectorAll("[data-act='title-select']").length,
  }));
  check("hồ sơ có danh hiệu đầu/cuối + nút đeo", info.text.includes("Tân Binh Chợ Lớn") &&
    info.text.includes("Ông Chủ Chợ Lớn Huyền Thoại") && info.buttons >= 29,
    `nút đeo=${info.buttons}`);
  await page.screenshot({ path: path.join(SHOTS, "title-profile.png"), timeout: 90000 }).catch(() => {});
  await H(page, () => window.__hangrong.previewTitle("ong-chu-huyen-thoai"));
  await sleep(600);
  const s = await state(page);
  check("xem trước hào quang huyền thoại", s.aura?.tier === "Huyền thoại" && s.aura?.preview === "ong-chu-huyen-thoai",
    `aura=${s.aura?.tier} preview=${s.aura?.preview}`);
});

await guard("remote thấy cấp/danh hiệu + lên cấp qua ngưỡng", async () => {
  const ctx2 = await browser.newContext({ viewport: { width: 900, height: 506 } });
  const other = await newPage(ctx2);
  // Lv9 xp 330/382: gainXp quest 60 (server kẹp) -> Lv10 mở Bụi Đời Chợ Lớn.
  await seed(other, `Sắp Lên Cấp ${TAG}`, `titles-b-${TAG}-token`, 9, 330);
  const s0 = await waitState(other, (x) => x.level === 9, 30000);
  check("seed Lv9 xp330 giữ nguyên sau hello", s0?.level === 9 && s0?.xp === 330, `lv=${s0?.level} xp=${s0?.xp}`);
  await H(other, () => window.__hangrong.gainXp(60, "quest"));
  const s1 = await waitState(other, (x) => x.level >= 10, 30000);
  check("lên cấp 10 qua ngưỡng EXP server", s1?.level === 10 && s1?.title?.id === "bui-doi-cho-lon",
    `lv=${s1?.level} title=${s1?.title?.id}`);
  const toast = await H(other, () => document.getElementById("toast")?.textContent ?? "");
  check("thông báo mở danh hiệu mới", toast.includes("Bụi Đời Chợ Lớn"), toast.slice(0, 120));
  const sm = await waitState(page, (x) => (x.remotesInfo ?? []).some((r) => r.level === 10 && r.titleId === "bui-doi-cho-lon"), 30000);
  check("máy kia thấy remote Lv10 + danh hiệu", (sm?.remotesInfo ?? []).some((r) => r.level === 10 && r.titleId === "bui-doi-cho-lon"), JSON.stringify(sm?.remotesInfo));
  await other.screenshot({ path: path.join(SHOTS, "title-levelup.png"), timeout: 90000 }).catch(() => {});
  await ctx2.close().catch(() => {});
});

await guard("mobile 390px nhãn danh hiệu đọc được, tràn 0", async () => {
  const mctx = await browser.newContext({ viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true });
  const m = await newPage(mctx);
  await seed(m, `Mobile ${TAG}`, `titles-m-${TAG}-token`, 100);
  await sleep(1200);
  const info = await H(m, () => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    label: document.querySelector(".player-tag")?.textContent ?? "",
    hud: document.getElementById("hud-title")?.textContent ?? "",
  }));
  check("mobile tràn ngang 0 + danh hiệu hiện", info.overflow <= 0 && info.label.includes("Võ Lâm Chợ Lớn"),
    `overflow=${info.overflow} hud="${info.hud}"`);
  await m.screenshot({ path: path.join(SHOTS, "title-mobile.png"), timeout: 90000 }).catch(() => {});
  check("mobile 0 pageerror", m.errors.length === 0, m.errors.join(" | ").slice(0, 200));
  await mctx.close().catch(() => {});
});

check("trang chính 0 pageerror", page.errors.length === 0, page.errors.join(" | ").slice(0, 200));
await browser.close().catch(() => {});
log(`# TOTAL ${pass} PASS / ${fail} FAIL`);
fs.writeFileSync(path.join(HERE, "probe-titles-results.txt"), results.join("\n") + "\n");
process.exit(fail ? 1 : 0);
