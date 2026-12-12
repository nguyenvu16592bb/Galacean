/**
 * probe-map-glb.mjs — Kiểm map GLB khu phố Ông Chủ Chợ Lớn:
 * nạp model, đi vỉa hè/xuống lòng đường, va chạm nhà/cổng/cột điện,
 * click-to-move, đổi khu rồi quay lại, fallback khi GLB lỗi, mobile 390px.
 * Chạy: node tests/probe-map-glb.mjs [baseUrl] (mặc định http://127.0.0.1:8084)
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire("/home/hatch/workspace/package.json");
const { chromium } = require("playwright-core");
const BASE = process.argv[2] || "http://127.0.0.1:8084";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(HERE, "..", "shots");
fs.mkdirSync(SHOTS, { recursive: true });

let pass = 0, fail = 0;
function check(name, ok, detail = "") {
  if (ok) pass++; else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({
  executablePath: exe,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"],
});
async function newPage(viewport = { width: 1280, height: 720 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("WebSocket") && !m.text().includes("ERR_FAILED")) page.errors.push(m.text());
  });
  return { ctx, page };
}
const state = (page) => page.evaluate(() => window.__hangrong.state());
async function start(page, name) {
  await page.goto(`${BASE}/?ws=ws://127.0.0.1:9/ws`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__hangrong, null, { timeout: 40000 });
  await page.evaluate((n) => window.__hangrong.createAndStart(n), name);
  await sleep(1800);
}

// ---------- Desktop: map GLB + di chuyển + va chạm ----------
{
  const { ctx, page } = await newPage();
  await start(page, "MapGlbTest");
  let s = await state(page);
  check("map GLB đã nạp", s.mapModel === true, `mapModel=${s.mapModel}`);
  check("xe máy lòng đường còn", s.bikes.length === 5 && s.bikes.some((b) => b.z === 5.6) && s.bikes.some((b) => b.z === 8.8),
    JSON.stringify(s.bikes.map((b) => b.z)));
  await page.evaluate(() => window.__hangrong.movePlayer(0, 1.2));
  await sleep(900);
  await page.screenshot({ path: path.join(SHOTS, "map-glb-desktop.png") });

  // Đi lên phía nhà (W): bị chặn ở mặt tiền/rào z=-3.35, không xuyên nhà
  await page.evaluate(() => window.__hangrong.movePlayer(0, -1.6));
  await page.keyboard.down("Shift"); await page.keyboard.down("w"); await sleep(7000); await page.keyboard.up("w"); await page.keyboard.up("Shift");
  s = await state(page);
  check("va chạm mặt tiền nhà/cổng", s.playerZ > -3.2 && s.playerZ < -2.4, `z=${s.playerZ.toFixed(2)}`);

  // Cột điện x=8.3 z=-2.95 chặn
  await page.evaluate(() => window.__hangrong.movePlayer(8.3, -1.7));
  await page.keyboard.down("Shift"); await page.keyboard.down("w"); await sleep(5000); await page.keyboard.up("w"); await page.keyboard.up("Shift");
  s = await state(page);
  check("va chạm cột điện", s.playerZ > -2.75 && s.playerZ < -2.0, `z=${s.playerZ.toFixed(2)}`);

  // Thùng trái cây tạp hóa x~16.25 z=-2.55 chặn
  await page.evaluate(() => window.__hangrong.movePlayer(16.25, -1.2));
  await page.keyboard.down("Shift"); await page.keyboard.down("w"); await sleep(5000); await page.keyboard.up("w"); await page.keyboard.up("Shift");
  s = await state(page);
  check("va chạm thùng trái cây", s.playerZ > -2.35 && s.playerZ < -1.55, `z=${s.playerZ.toFixed(2)}`);

  // Xuống lòng đường (S): qua vỉa hè + bó vỉa tới làn xe
  await page.evaluate(() => window.__hangrong.movePlayer(0, 3.2));
  await page.keyboard.down("Shift"); await page.keyboard.down("s");
  await page.waitForFunction(() => window.__hangrong.state().playerZ > 5.2, null, { timeout: 90000 }).catch(() => {});
  await page.keyboard.up("s"); await page.keyboard.up("Shift");
  s = await state(page);
  check("đi xuống lòng đường được", s.playerZ > 5.2, `z=${s.playerZ.toFixed(2)}`);

  // Click-to-move trên vỉa hè map mới
  await page.evaluate(() => window.__hangrong.movePlayer(-3, 1.2));
  await sleep(600);
  const pt = await page.evaluate(() => window.__hangrong.screenOf(1, 0, 1.2));
  await page.mouse.click(pt.x, pt.y);
  await page.waitForFunction(() => window.__hangrong.state().playerX > -0.8, null, { timeout: 90000 }).catch(() => {});
  s = await state(page);
  check("click-to-move trên map mới", s.playerX > -0.8, `x=${s.playerX.toFixed(2)} z=${s.playerZ.toFixed(2)}`);

  // Đổi khu chợ rồi quay lại khu phố: map dựng lại, không lỗi
  await page.evaluate(() => window.__hangrong.switchArea("market"));
  await sleep(900);
  await page.evaluate(() => window.__hangrong.switchArea("street"));
  await sleep(1200);
  s = await state(page);
  check("quay lại khu phố map còn", s.area === "street" && s.mapModel === true, `area=${s.area}`);
  await page.evaluate(() => window.__hangrong.movePlayer(14, 1.0));
  await sleep(900);
  await page.screenshot({ path: path.join(SHOTS, "map-glb-desktop-shop.png") });
  check("desktop 0 pageerror", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
  await ctx.close();
}

// ---------- Fallback: chặn GLB -> phố procedural cũ, vẫn chơi ----------
{
  const { ctx, page } = await newPage();
  await page.route("**/ong-chu-cho-lon-map.glb", (r) => r.abort());
  await start(page, "FallbackTest");
  const s = await state(page);
  check("fallback khi GLB lỗi", s.mapModel === false && s.area === "street", `mapModel=${s.mapModel}`);
  await sleep(6500);
  const toast = await page.evaluate(() => document.body.innerText.includes("phố dự phòng"));
  check("toast fallback hiện", toast === true);
  check("fallback 0 pageerror", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
  await ctx.close();
}

// ---------- Mobile 390x844 ----------
{
  const { ctx, page } = await newPage({ width: 390, height: 844 });
  await start(page, "MapMobile");
  const s = await state(page);
  check("mobile map GLB đã nạp", s.mapModel === true);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("mobile tràn ngang 0", overflow <= 0, `overflow=${overflow}`);
  await page.evaluate(() => window.__hangrong.movePlayer(-14, 1.2));
  await sleep(900);
  await page.screenshot({ path: path.join(SHOTS, "map-glb-mobile.png") });
  check("mobile 0 pageerror", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
  await ctx.close();
}

await browser.close();
console.log(`\nTỔNG: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
