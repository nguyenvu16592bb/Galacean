/**
 * probe-guild.mjs — kiểm UI Bang hội + Cờ bang mobile 390px.
 * Giai đoạn 1 (chưa nối dispatch gd*): mở mapgame/guild.html?demo=1
 * (dữ liệu mẫu có nhãn) trên Go server thật, screenshot panel các tab
 * + phố đông mẫu 24 nhãn LOD, kiểm không tràn ngang, cờ xem trước vẽ
 * sóng + FPS rAF, đổi màu/huy hiệu cờ cập nhật preview. Sau tích hợp
 * dispatch + presence, chạy lại 2 client thật: đổi cờ/vào bang người
 * kia thấy nhãn + cờ sau lưng ngay, phố đông 16/32 người đo FPS.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { ProbeServer, launchBrowser, makeChecker, sleep, SHOTS, ROOT }
  from "./probe-harness.mjs";

const check = makeChecker("probe-guild");
const server = new ProbeServer("gd");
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
  await page.goto(`${base}/mapgame/guild.html?demo=1`,
    { waitUntil: "networkidle", timeout: 30000 });
  await sleep(1000);

  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check.check("390px không tràn ngang", overflow <= 1, `overflow=${overflow}px`);
  const banner = await page.locator("#demo-note").textContent();
  check.check("banner dữ liệu mẫu rõ ràng", /mẫu/.test(banner ?? ""), banner ?? "");

  // Phố đông mẫu: 24 nhãn, đủ LOD 0/1/2, dòng bang + chip cờ hiện.
  const crowd = await page.evaluate(() => {
    const cells = [...document.querySelectorAll(".crowd-cell")];
    const text = cells.map((c) => c.textContent).join(" ");
    return {
      cells: cells.length,
      guildLines: document.querySelectorAll(".crowd .gd-line").length,
      chips: document.querySelectorAll(".crowd .gd-chip").length,
      backFlags: document.querySelectorAll(".crowd .backflag").length,
      hasLod0: text.includes("LOD0"), hasLod1: text.includes("LOD1"),
      hasLod2: text.includes("LOD2"),
      // Nhãn không chồng: mỗi name-tag cao tối đa 3 dòng (~54px).
      maxLabelH: Math.max(...cells.map((c) =>
        c.querySelector(".name-tag")?.getBoundingClientRect().height ?? 0)),
    };
  });
  check.check("phố đông mẫu 24 người", crowd.cells === 24, `${crowd.cells} người`);
  check.check("dòng bang + chip cờ trên nhãn", crowd.guildLines >= 6 && crowd.chips >= 12,
    `${crowd.guildLines} dòng bang, ${crowd.chips} chip`);
  check.check("cờ sau lưng mẫu hiện", crowd.backFlags >= 6, `${crowd.backFlags} cờ`);
  check.check("đủ LOD 0/1/2 khi đông", crowd.hasLod0 && crowd.hasLod1 && crowd.hasLod2);
  check.check("nhãn xếp tầng không phình cao", crowd.maxLabelH <= 60,
    `cao nhất ${Math.round(crowd.maxLabelH)}px`);
  await page.screenshot({ path: path.join(SHOTS, "guild-crowd-mobile.png") });

  // Mở panel bang: tổng quan + quỹ/kho + nhiệm vụ.
  await page.click("#btn-guild");
  await sleep(900);
  check.check("panel bang mở", await page.locator(".gd-panel").isVisible());
  const title = await page.locator('[data-gd="title"]').textContent();
  check.check("tên bang trên panel", /Hội Chợ Lớn/.test(title ?? ""), title ?? "");
  check.check("thống kê bang hiện", (await page.locator(".gd-stat").count()) >= 6);
  await page.screenshot({ path: path.join(SHOTS, "guild-overview-mobile.png") });

  await page.click('[data-gd-tab="members"]');
  await sleep(500);
  check.check("danh sách thành viên + chức vụ",
    (await page.locator(".gd-member").count()) >= 5);
  check.check("đơn xin gia nhập chờ duyệt hiện",
    /Khách Quen Chợ/.test(await page.locator('[data-gd="body"]').textContent() ?? ""));
  await page.screenshot({ path: path.join(SHOTS, "guild-members-mobile.png") });

  await page.click('[data-gd-tab="fund"]');
  await sleep(500);
  check.check("quỹ + kho bang hiện",
    /Kho bang/.test(await page.locator('[data-gd="body"]').textContent() ?? ""));
  await page.screenshot({ path: path.join(SHOTS, "guild-fund-mobile.png") });

  await page.click('[data-gd-tab="quests"]');
  await sleep(500);
  check.check("nhiệm vụ bang + thanh tiến độ",
    (await page.locator(".gd-bar").count()) >= 3);

  await page.click('[data-gd-tab="war"]');
  await sleep(700);
  check.check("khu vực tranh đoạt + trận chờ",
    /Phố Cổ/.test(await page.locator('[data-gd="body"]').textContent() ?? ""));
  await page.screenshot({ path: path.join(SHOTS, "guild-war-mobile.png") });

  await page.click('[data-gd-tab="rank"]');
  await sleep(700);
  check.check("xếp hạng bang có chip cờ",
    (await page.locator(".gd-rank .gd-chip").count()) >= 3);
  await page.screenshot({ path: path.join(SHOTS, "guild-rank-mobile.png") });

  // Tab cờ: preview canvas vẽ + đổi màu/huy hiệu cập nhật + FPS sóng.
  await page.click('[data-gd-tab="flag"]');
  await sleep(800);
  const flagPixels = await page.evaluate(() => {
    const canvas = document.querySelector('[data-gd="flag-preview"]');
    if (!canvas) return 0;
    const ctx = canvas.getContext("2d");
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let colored = 0;
    for (let i = 0; i < data.length; i += 16) {
      if (data[i + 3] > 0 && (data[i] > 30 || data[i + 1] > 30 || data[i + 2] > 30)) colored++;
    }
    return colored;
  });
  check.check("canvas cờ xem trước đã vẽ", flagPixels > 1000, `${flagPixels} mẫu pixel màu`);
  check.check("bảng màu + huy hiệu cờ",
    (await page.locator(".gd-swatch").count()) >= 40 &&
    (await page.locator(".gd-emblem").count()) >= 20);
  await page.locator('.gd-swatch[data-field="color"][data-color="#c62828"]').click();
  await sleep(400);
  await page.locator('.gd-emblem[data-emblem="tiger"]').click();
  await sleep(600);
  const selEmblem = await page.locator(".gd-emblem.sel").textContent();
  check.check("đổi huy hiệu cờ cập nhật chọn", (selEmblem ?? "").includes("🐯"), selEmblem ?? "");
  await page.screenshot({ path: path.join(SHOTS, "guild-flag-mobile.png") });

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
  check.check("FPS cờ sóng không tụt (<20 là lỗi)", fps >= 20, `${fps} fps headless`);

  const overflow2 = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check.check("panel mở vẫn không tràn ngang 390px", overflow2 <= 1,
    `overflow=${overflow2}px`);
  const state = await page.evaluate(() => window.__gdUI?.state());
  check.check("state panel đúng bang mẫu", state?.myGuild === "Hội Chợ Lớn",
    JSON.stringify(state));
} catch (e) {
  check.check("probe chạy hết", false, String(e).slice(0, 400));
} finally {
  await browser?.close().catch(() => {});
  await server.stop().catch(() => {});
}
process.exit(check.finish(errors) ? 1 : 0);
