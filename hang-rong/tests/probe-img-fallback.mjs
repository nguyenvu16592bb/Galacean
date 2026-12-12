/**
 * probe-img-fallback.mjs — Chặn toàn bộ ảnh binary (webp/png/glb) mô phỏng
 * GitHub Pages chưa có binary: chợ đầu mối + túi đồ + shop mapgame phải hiện
 * emoji + tên hàng cho đủ 26 mặt hàng, characters/key-art có dự phòng,
 * không ô trống/vỡ hình. Chạy: node tests/probe-img-fallback.mjs [baseUrl]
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({
  executablePath: exe,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"],
});
// Chặn SW: SW cache-first có thể phục vụ webp từ cache cũ, che mất điều kiện 404 thật trên Pages.
const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, serviceWorkers: "block" });
// Chặn mọi ảnh binary như Pages thiếu file.
await ctx.route(/\.(webp|png|jpe?g|glb)(\?.*)?$/i, (route) => route.abort());
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));

await page.goto(`${BASE}/index.html`, { waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
await sleep(1500);

// Menu: characters.webp lỗi -> khối emoji dự phòng, không img vỡ.
const menu = await page.evaluate(() => ({
  brokenImgs: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).length,
  fallbackText: document.body.innerText.includes("Phố hàng rong Chợ Lớn"),
  noGoodsClass: document.documentElement.classList.contains("no-goods-img"),
}));
check("menu characters.webp lỗi -> khối emoji dự phòng, 0 img vỡ",
  menu.brokenImgs === 0 && menu.fallbackText, JSON.stringify(menu));
check("phát hiện goods.webp lỗi (class no-goods-img)", menu.noGoodsClass);
await page.screenshot({ path: path.join(SHOTS, "img-fallback-menu.png") });

// Chặn WS từ đây: offline giữ nguyên túi local đủ 26 món (online server đồng bộ kho account rỗng).
await ctx.routeWebSocket(/\/ws/, (ws) => ws.close());
// Seed save cấp 10 + đủ 26 mặt hàng trong túi.
await page.evaluate(async (tok) => {
  const { GOODS } = await import("./dist/data/catalog.js");
  const inventory = Object.fromEntries(GOODS.map((g) => [g.id, 3]));
  const save = {
    version: 1, created: true, name: "Probe Ảnh",
    appearance: { gender: "nu", face: 0, hairStyle: 0, hairColor: [0.22, 0.15, 0.1],
      skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
    cash: 900000, inventory, shelf: ["tra-da"], priceTier: 1,
    stallOpen: true, spread: false, stallSlot: -1, stallTier: 0, decors: [],
    businessType: "Ăn uống vỉa hè", districtId: "khu1", unlockedDistricts: ["khu1"],
    fashionOwned: [], fashionEquipped: {}, level: 10, xp: 0, selectedTitle: "",
    titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
    reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
    today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
    totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
    friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
    history: [], soundOn: false, token: tok,
  };
  localStorage.setItem("hangrong.save.v1", JSON.stringify(save));
}, `probe-img-${TAG}-token`);
await page.reload({ waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
await sleep(1200);
// Vào game thật (menu -> CHƠI TIẾP) rồi mới mở panel, tránh chụp nhầm menu.
for (let i = 0; i < 20; i++) {
  const inGame = await page.evaluate(() => {
    const menu = document.getElementById("menu");
    if (menu && getComputedStyle(menu).display === "none") return true;
    document.getElementById("btn-continue")?.click();
    return false;
  });
  if (inGame) break;
  await sleep(1000);
}
await sleep(1500);

async function iconsReport() {
  return page.evaluate(() => {
    const icons = [...document.querySelectorAll("#panel-body .good-icon")].filter((i) => i.offsetParent !== null || i.getClientRects().length);
    return {
      count: icons.length,
      withEmoji: icons.filter((i) => i.querySelector(".good-emoji")?.textContent.trim()).length,
      nameVisible: icons.filter((i) => {
        const n = i.querySelector(".good-fallback-name");
        return n && getComputedStyle(n).display !== "none" && n.textContent.trim();
      }).length,
      names: icons.map((i) => i.querySelector(".good-fallback-name")?.textContent.trim()),
    };
  });
}

await page.evaluate(() => document.querySelector('[data-panel="market"]')?.click());
await sleep(800);
const market = await iconsReport();
check("chợ đầu mối: đủ 26 icon emoji + tên hiện khi mất ảnh",
  market.count === 26 && market.withEmoji === 26 && market.nameVisible === 26,
  `count=${market.count} emoji=${market.withEmoji} name=${market.nameVisible}`);
await page.screenshot({ path: path.join(SHOTS, "img-fallback-market.png") });

await page.evaluate(() => document.querySelector('[data-panel="inventory"]')?.click());
await sleep(800);
const bag = await iconsReport();
check("túi đồ: đủ 26 icon emoji + tên hiện khi mất ảnh",
  bag.count === 26 && bag.withEmoji === 26 && bag.nameVisible === 26,
  `count=${bag.count} emoji=${bag.withEmoji} name=${bag.nameVisible}`);
await page.screenshot({ path: path.join(SHOTS, "img-fallback-bag.png") });

// Shop mapgame (chợ đầu mối bản mapgame) cùng điều kiện chặn ảnh.
await page.goto(`${BASE}/mapgame/shop.html`, { waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => document.querySelectorAll(".good-icon").length > 0, null, { timeout: 60000 });
await sleep(800);
const shop = await page.evaluate(() => {
  const icons = [...document.querySelectorAll(".good-icon")];
  return {
    count: icons.length,
    withEmoji: icons.filter((i) => i.querySelector(".good-emoji")?.textContent.trim()).length,
    nameVisible: icons.filter((i) => {
      const n = i.querySelector(".good-fallback-name");
      return n && getComputedStyle(n).display !== "none" && n.textContent.trim();
    }).length,
    noGoodsClass: document.documentElement.classList.contains("no-goods-img"),
  };
});
check("mapgame shop: đủ 26 icon emoji + tên hiện khi mất ảnh",
  shop.count === 26 && shop.withEmoji === 26 && shop.nameVisible === 26 && shop.noGoodsClass,
  JSON.stringify(shop));
await page.screenshot({ path: path.join(SHOTS, "img-fallback-shop.png") });

// Home mapgame: characters fallback.
await page.goto(`${BASE}/mapgame/home.html`, { waitUntil: "commit", timeout: 120000 });
await sleep(2000);
const home = await page.evaluate(() => ({
  brokenImgs: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).length,
  fallbackText: document.body.innerText.includes("Phố hàng rong Chợ Lớn"),
}));
check("home mapgame characters lỗi -> dự phòng, 0 img vỡ",
  home.brokenImgs === 0 && home.fallbackText, JSON.stringify(home));
await page.screenshot({ path: path.join(SHOTS, "img-fallback-home.png") });

check("0 pageerror", errors.length === 0, errors.slice(0, 2).join(" | "));
log(`# probe-img-fallback: ${pass} PASS / ${fail} FAIL`);
fs.writeFileSync(path.join(HERE, "probe-img-fallback-results.txt"), results.join("\n") + "\n");
await browser.close();
process.exit(fail ? 1 : 0);
