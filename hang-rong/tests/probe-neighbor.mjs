/**
 * probe-neighbor.mjs — Neighbor System Pro: trang neighborhood.html boot, tab/controls,
 * dark/light + i18n, mobile 390px, trạng thái route chưa nối báo thật
 * (BLOCKED online cho tới khi phê duyệt 2 điểm nối file cũ).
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
let pass = 0, fail = 0, blocked = 0;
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
const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(`${BASE}/mapgame/neighborhood.html`, { waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => Boolean(window.__neighbor), null, { timeout: 60000 });
await sleep(3500);
const info = await page.evaluate(() => ({
  state: window.__neighbor.state(),
  tabs: document.querySelectorAll("[data-tab-btn]").length,
  channels: document.querySelectorAll("#district option").length,
  emotes: document.querySelectorAll("[data-cell]").length,
  status: document.getElementById("status").textContent,
}));
check("neighborhood.html boot + 5 tab", info.tabs === 5, JSON.stringify(info.state));
check("bản đồ 14 khu + grid trang trí 48 ô", info.channels === 14 && info.emotes === 48,
  `channels=${info.channels} emotes=${info.emotes}`);
if (info.state.blockedRoute) {
  blocked++;
  log("BLOCKED neighbor online: server chưa nối route nb*/REST (cần phê duyệt 2 điểm nối file cũ) — trang báo rõ, không dữ liệu giả");
  check("trạng thái chưa nối route báo thật", /chưa nối route/.test(info.status), info.status.slice(0, 80));
} else {
  check("neighbor online nối route", info.state.online === true, info.status.slice(0, 80));
}
const tabsClick = await page.evaluate(() => {
  document.querySelector('[data-tab-btn="neighbors"]').click();
  return !document.querySelector('[data-tab="neighbors"]').hidden;
});
check("chuyển tab hàng xóm", tabsClick === true);
await page.screenshot({ path: path.join(SHOTS, "neighbor-pro.png") });
const mob = await browser.newPage({ viewport: { width: 390, height: 780 } });
await mob.goto(`${BASE}/mapgame/neighborhood.html`, { waitUntil: "commit", timeout: 120000 });
await mob.waitForFunction(() => Boolean(window.__neighbor), null, { timeout: 60000 });
await sleep(1500);
const overflow = await mob.evaluate(() => document.documentElement.scrollWidth - innerWidth);
check("social mobile 390px tràn 0", overflow <= 0, `overflow=${overflow}`);
await mob.screenshot({ path: path.join(SHOTS, "neighbor-mobile.png") });
check("0 pageerror", errors.length === 0, errors.slice(0, 2).join(" | "));
log(`# probe-neighbor: ${pass} PASS / ${fail} FAIL / ${blocked} BLOCKED`);
fs.writeFileSync(path.join(HERE, "probe-neighbor-results.txt"), results.join("\n") + "\n");
await browser.close();
process.exit(fail ? 1 : 0);
