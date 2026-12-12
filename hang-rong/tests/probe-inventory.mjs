/**
 * probe-inventory.mjs — kiểm UI Inventory/Info/Trang bị mobile 390px.
 * Giai đoạn 1 (chưa nối dispatch inv*): mở mapgame/inventory.html?demo=1
 * (dữ liệu mẫu có nhãn) trên Go server thật, screenshot 4 tab, kiểm không
 * tràn ngang, icon atlas tải được, canvas preview vẽ + FPS rAF, tìm kiếm/
 * lọc/chuyển kho hoạt động. Sau tích hợp dispatch, chạy lại với trang
 * online thật (bỏ ?demo=1) để kiểm số khớp 2 client.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { ProbeServer, launchBrowser, makeChecker, sleep, SHOTS, ROOT }
  from "./probe-harness.mjs";

const check = makeChecker("probe-inventory");
const server = new ProbeServer("inv");
const errors = [];
let browser;
try {
  let base;
  try {
    base = await server.start();
  } catch (e) {
    // Đội khác đang sửa dở server (build vỡ ngoài module này): probe UI
    // demo vẫn chạy qua static server, ghi rõ trong kết quả.
    check.log(`# Go server chưa build được (${String(e).slice(0, 160)}) — dùng static server cho probe UI demo`);
    const mime = { ".html": "text/html", ".js": "text/javascript",
      ".css": "text/css", ".webp": "image/webp", ".png": "image/png",
      ".json": "application/json", ".webmanifest": "application/json" };
    const staticServer = http.createServer((req, res) => {
      const file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end(); return;
      }
      res.writeHead(200, { "Content-Type": mime[path.extname(file)] ?? "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    });
    await new Promise((r) => staticServer.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${staticServer.address().port}`;
    server.stop = async () => staticServer.close();
  }
  browser = await launchBrowser();
  const page = await browser.newPage({
    viewport: { width: 390, height: 780 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true,
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(`${base}/mapgame/inventory.html?demo=1`,
    { waitUntil: "networkidle", timeout: 30000 });
  await sleep(1200);

  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check.check("390px không tràn ngang", overflow <= 1, `overflow=${overflow}px`);
  const cells = await page.locator(".inv-cell").count();
  check.check("lưới hòm đồ có món", cells >= 8, `${cells} ô`);
  const banner = await page.locator(".inv-banner").first().textContent();
  check.check("banner dữ liệu mẫu rõ ràng", /mẫu/.test(banner ?? ""), banner ?? "");
  await page.screenshot({ path: path.join(SHOTS, "inventory-mobile.png") });

  // Chạm 1 món -> chi tiết + canvas preview item.
  await page.locator(".inv-cell").first().click();
  await sleep(500);
  check.check("chi tiết món hiện", await page.locator(".inv-detail h3").count() >= 1);
  await page.screenshot({ path: path.join(SHOTS, "inventory-detail-mobile.png") });

  // Tìm kiếm lọc còn đúng món.
  await page.fill('[data-inv="q"]', "trà đá");
  await sleep(400);
  const filtered = await page.locator(".inv-cell").count();
  check.check("tìm kiếm lọc đúng", filtered === 1, `${filtered} ô`);
  await page.fill('[data-inv="q"]', "");
  await sleep(300);

  // Chuyển kho Hòm nhà.
  await page.click('[data-inv-loc="home"]');
  await sleep(400);
  const homeCells = await page.locator(".inv-cell").count();
  check.check("hòm nhà có đồ", homeCells >= 3, `${homeCells} ô`);

  // Tab Thông tin: canvas nhân vật + bảng + thành tích.
  await page.click('[data-inv-tab="info"]');
  await sleep(700);
  check.check("table info hiện", (await page.locator(".inv-table tr").count()) >= 10);
  await page.screenshot({ path: path.join(SHOTS, "inventory-info-mobile.png") });

  // Tab Trang bị: 8 ô quanh nhân vật.
  await page.click('[data-inv-tab="equip"]');
  await sleep(700);
  const slots = await page.locator(".inv-eqslot").count();
  check.check("bảng trang bị đủ 8 ô", slots === 8, `${slots} ô`);
  await page.screenshot({ path: path.join(SHOTS, "inventory-equip-mobile.png") });

  // FPS rAF khi canvas preview đang xoay (headless SwiftShader).
  const fps = await page.evaluate(() => new Promise((resolve) => {
    let frames = 0;
    const t0 = performance.now();
    const tick = () => {
      frames++;
      if (performance.now() - t0 < 2000) requestAnimationFrame(tick);
      else resolve(Math.round(frames / ((performance.now() - t0) / 1000)));
    };
    requestAnimationFrame(tick);
  }));
  check.check("FPS preview không tụt (<20 là lỗi)", fps >= 20, `${fps} fps headless`);

  // Tab Mua đồ: catalog nhiều món.
  await page.click('[data-inv-tab="shop"]');
  await sleep(600);
  const shopCells = await page.locator(".inv-cell").count();
  check.check("shop catalog nhiều món", shopCells >= 100, `${shopCells} ô`);
  await page.screenshot({ path: path.join(SHOTS, "inventory-shop-mobile.png") });

  // Atlas icon tải được (không fallback).
  const atlasOk = await page.evaluate(async () => {
    const res = await fetch("../assets/img/inventory-atlas.webp");
    return res.ok && (await res.blob()).size > 100000;
  });
  check.check("atlas icon WebP tải được", atlasOk);
} catch (e) {
  check.check("probe chạy hết", false, String(e).slice(0, 400));
} finally {
  await browser?.close().catch(() => {});
  await server.stop().catch(() => {});
}
process.exit(check.finish(errors) ? 1 : 0);
