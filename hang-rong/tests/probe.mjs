/**
 * probe.mjs — Kiểm chứng Hàng Rong: gameplay offline + online 2 client + PWA.
 * Chạy: node tests/probe.mjs [baseUrl]  (mặc định http://127.0.0.1:8091)
 * Cần server Go 8084 đang chạy cho phần online.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire("/home/hatch/workspace/package.json");
const { chromium } = require("playwright-core");
const BASE = process.argv[2] || "http://127.0.0.1:8091";
const ONLY = process.argv[3] || "";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(HERE, "..", "shots");
fs.mkdirSync(SHOTS, { recursive: true });

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = "") {
  if (ok) { pass++; results.push(`PASS ${name} ${detail}`); }
  else { fail++; results.push(`FAIL ${name} ${detail}`); }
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
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("WebSocket connection")) page.errors.push(m.text()); });
  page.on("pageerror", (e) => page.errors.push(String(e)));
  return { ctx, page };
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
async function waitState(page, expr, timeout = 25000) {
  try { await page.waitForFunction(expr, null, { timeout }); return true; } catch { return false; }
}
const clickEl = (page, sel) => page.evaluate((s) => document.querySelector(s)?.click(), sel);

// ============ OFFLINE GAMEPLAY ============
if (!ONLY || ONLY === "offline") {
  const { ctx, page } = await newPage();
  await page.goto(`${BASE}/?ws=ws://127.0.0.1:9/ws`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__hangrong, null, { timeout: 30000 });
  await sleep(1200);
  await page.screenshot({ path: path.join(SHOTS, "menu-desktop.png") });
  await H(page, () => window.__hangrong.createAndStart("Bé Ba"));
  await sleep(1500);
  let st = await H(page, () => window.__hangrong.state());
  check("boot+start offline", st.cash === 500000 && !st.online, `cash=${st.cash}`);
  await page.screenshot({ path: path.join(SHOTS, "street-desktop.png") });

  // Di chuyển WASD
  const x0 = st.playerX;
  await page.keyboard.down("d");
  await sleep(2600);
  await page.keyboard.up("d");
  st = await H(page, () => window.__hangrong.state());
  check("move WASD", st.playerX > x0 + 0.5, `x ${x0.toFixed(2)} -> ${st.playerX.toFixed(2)}`);

  // Mua gian hàng
  await H(page, () => window.__hangrong.buySlot(2));
  await sleep(400);
  st = await H(page, () => window.__hangrong.state());
  check("buy stall slot", st.stallSlot === 2 && st.cash === 400000, `slot=${st.stallSlot} cash=${st.cash}`);

  // Bán cho khách: tiền tăng, kho giảm
  const cashBefore = st.cash;
  const stockBefore = st.inventory["tra-da"] ?? 0;
  await H(page, () => window.__hangrong.spawnCustomer("VIP", "tra-da"));
  await sleep(300);
  await H(page, () => window.__hangrong.serve());
  await waitState(page, () => window.__hangrong.state().today.served >= 1, 40000);
  st = await H(page, () => window.__hangrong.state());
  check("serve customer", st.cash > cashBefore && (st.inventory["tra-da"] ?? 0) < stockBefore && st.today.served >= 1,
    `cash ${cashBefore}->${st.cash} kho tra-da ${stockBefore}->${st.inventory["tra-da"] ?? 0}`);

  // Nhập hàng chợ đầu mối: trừ tiền + vận chuyển, tăng kho
  const cash2 = st.cash;
  const banhMi0 = st.inventory["banh-mi"] ?? 0;
  await H(page, () => window.__hangrong.buy("banh-mi", 10));
  await sleep(500);
  st = await H(page, () => window.__hangrong.state());
  check("buy wholesale", (st.inventory["banh-mi"] ?? 0) === banhMi0 + 10 && st.cash < cash2,
    `kho ${banhMi0}->${st.inventory["banh-mi"]} cash ${cash2}->${st.cash}`);

  // Hết hàng không bán được
  await H(page, () => { window.__hangrong.store.s.inventory["kem-chuoi"] = 0; delete window.__hangrong.store.s.inventory["kem-chuoi"]; });
  const cash3 = (await H(page, () => window.__hangrong.state())).cash;
  await H(page, () => window.__hangrong.spawnCustomer("Normal", "kem-chuoi"));
  await sleep(300);
  await H(page, () => window.__hangrong.serve());
  await sleep(900);
  st = await H(page, () => window.__hangrong.state());
  check("out of stock cannot sell", st.cash === cash3, `cash giu nguyen ${st.cash}`);

  // Rao hàng
  await H(page, () => window.__hangrong.rao());
  await sleep(400);
  st = await H(page, () => window.__hangrong.state());
  check("rao hang", st.today.rao >= 1 && st.customers >= 1, `rao=${st.today.rao} customers=${st.customers}`);

  // Công an phạt khi bày rộng
  const cash4 = st.cash;
  await H(page, () => { window.__hangrong.setSpread(true); window.__hangrong.forcePoliceNear(); });
  await waitState(page, () => !window.__hangrong.state().spread, 30000);
  await waitState(page, () => document.getElementById("modal-wrap").style.display === "flex", 20000);
  await sleep(800);
  st = await H(page, () => window.__hangrong.state());
  const modalText = await page.textContent("#modal-body").catch(() => "");
  check("police fine when spread", st.cash < cash4 && !st.spread, `cash ${cash4}->${st.cash} modal=${(modalText || "").slice(0, 40)}`);
  await clickEl(page, "#modal-btns .btn");
  await sleep(400);

  // Bảo kê: hộp thoại + đóng tiền
  const cash5 = (await H(page, () => window.__hangrong.state())).cash;
  await H(page, () => window.__hangrong.baoKe());
  const baoKeVisible = await waitState(page, () => document.getElementById("modal-wrap").style.display === "flex", 10000);
  await clickEl(page, "#modal-btns .btn.primary");
  await sleep(600);
  st = await H(page, () => window.__hangrong.state());
  check("bao ke dialog + pay", baoKeVisible && st.cash < cash5, `cash ${cash5}->${st.cash}`);

  // Ăn quỵt: đuổi bắt thu tiền
  const cash6 = st.cash;
  await H(page, () => window.__hangrong.forceRunner());
  for (let i = 0; i < 14; i++) {
    await H(page, () => {
      const g = window.__hangrong.game;
      const c = g.customers.find((x) => x.state === "running");
      if (c) { const p = c.parts.root.transform.position; window.__hangrong.movePlayer(p.x, p.z); }
    });
    await sleep(700);
    const now = await H(page, () => window.__hangrong.state());
    if (now.cash > cash6) break;
  }
  st = await H(page, () => window.__hangrong.state());
  check("catch runner", st.cash > cash6, `cash ${cash6}->${st.cash}`);

  // Thời trang: mua + mặc, chỉ số đổi
  await H(page, () => window.__hangrong.setCash(900000));
  const beauty0 = await H(page, () => window.__hangrong.store.beauty);
  await page.evaluate(() => window.__hangrong.ui().openPanel("fashion"));
  await sleep(400);
  await clickEl(page, '[data-act="buy-fashion"][data-id="kinh-ram"]');
  await sleep(600);
  const beauty1 = await H(page, () => window.__hangrong.store.beauty);
  check("fashion changes stats", beauty1 === beauty0 + 12, `beauty ${beauty0}->${beauty1}`);
  await page.evaluate(() => window.__hangrong.ui().closePanel());

  // Tặng quà hàng xóm + oẳn tù tì NPC
  const gifts0 = await H(page, () => window.__hangrong.store.s.totals.gifts);
  await H(page, () => window.__hangrong.neighbor("co-ba", "gift"));
  await sleep(500);
  const gifts1 = await H(page, () => window.__hangrong.store.s.totals.gifts);
  check("gift neighbor NPC", gifts1 === gifts0 + 1, `gifts ${gifts0}->${gifts1}`);
  await H(page, () => window.__hangrong.neighbor("anh-tu", "oantuti"));
  await sleep(400);
  const oanVisible = await page.evaluate(() => document.getElementById("modal-wrap").style.display === "flex");
  await clickEl(page, "#modal-btns .btn.primary");
  await sleep(700);
  check("oan tu ti NPC dialog", oanVisible, "");

  // Bụi Đời NPC
  await H(page, () => window.__hangrong.battle("ty-chuot"));
  await waitState(page, () => document.getElementById("modal-wrap").style.display === "flex", 15000);
  await sleep(400);
  const battleText = await page.textContent("#modal-body").catch(() => "");
  check("bui doi battle log", (battleText || "").includes("Lượt"), (battleText || "").slice(0, 60).replace(/\n/g, " "));
  await clickEl(page, "#modal-btns .btn");
  await sleep(400);

  // Chuyển 4 khu vực còn lại
  for (const area of ["market", "fashion", "cafe", "buidoi", "street"]) {
    await H(page, (a) => window.__hangrong.switchArea(a), area);
    await sleep(700);
    const cur = await H(page, () => window.__hangrong.state().area);
    check(`switch area ${area}`, cur === area, "");
    if (area === "cafe") await page.screenshot({ path: path.join(SHOTS, "cafe-desktop.png") });
    await page.evaluate(() => window.__hangrong.ui().closePanel());
  }

  // Mở Khu phố 2
  await H(page, () => { window.__hangrong.setCash(2000000); window.__hangrong.store.s.level = 3; window.__hangrong.store.save(); });
  await page.evaluate(() => window.__hangrong.ui().openPanel("stall"));
  await sleep(400);
  await clickEl(page, '[data-act="unlock-district"][data-id="khu2"]');
  await sleep(600);
  const unlocked = await H(page, () => window.__hangrong.store.s.unlockedDistricts.includes("khu2"));
  check("unlock district 2", unlocked, "");
  await page.evaluate(() => window.__hangrong.ui().closePanel());

  // Qua ngày: tổng kết + ngày tăng
  const day0 = (await H(page, () => window.__hangrong.state())).day;
  await H(page, () => window.__hangrong.endDay());
  await sleep(800);
  st = await H(page, () => window.__hangrong.state());
  const summary = await page.textContent("#modal-body").catch(() => "");
  check("end day summary", st.day === day0 + 1 && (summary || "").includes("Doanh thu"), `day ${day0}->${st.day}`);
  await clickEl(page, "#modal-btns .btn");

  // IndexedDB
  const idbOk = await H(page, () => window.__hangrong.idbTest());
  check("indexeddb save/load", idbOk === true, "");

  // PWA manifest + SW
  const manifest = await page.evaluate(async () => {
    const r = await fetch("manifest.webmanifest");
    const j = await r.json();
    return { ok: r.ok, name: j.short_name, icons: j.icons.length };
  });
  check("pwa manifest", manifest.ok && manifest.icons >= 2, JSON.stringify(manifest));
  const swState = await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return "unsupported";
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? (reg.active ? "active" : "registered") : "none";
  });
  check("pwa service worker", swState === "active" || swState === "registered", swState);

  // i18n đổi ngôn ngữ
  await page.evaluate(() => localStorage.setItem("hangrong.lang", "en"));
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => window.__hangrong, null, { timeout: 30000 });
  await sleep(800);
  await H(page, () => window.__hangrong.start());
  await sleep(600);
  const sellLabel = await page.textContent("#sell-label");
  check("i18n EN sell label", sellLabel === "SELL", sellLabel || "");
  await page.evaluate(() => localStorage.setItem("hangrong.lang", "vi"));

  check("offline console errors = 0", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
  await ctx.close();
}

// ============ MOBILE 390 ============
if (!ONLY || ONLY === "mobile") {
  const { ctx, page } = await newPage({ width: 390, height: 844 });
  await page.goto(`${BASE}/?ws=ws://127.0.0.1:9/ws`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__hangrong, null, { timeout: 30000 });
  await sleep(1000);
  await page.screenshot({ path: path.join(SHOTS, "menu-mobile.png") });
  await H(page, () => window.__hangrong.createAndStart("Chị Năm Mobile"));
  await sleep(1800);
  await H(page, () => window.__hangrong.spawnCustomer("VIP", "banh-mi"));
  await sleep(600);
  await page.screenshot({ path: path.join(SHOTS, "street-mobile.png") });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("mobile 390 no horizontal overflow", overflow <= 0, `overflow=${overflow}px`);
  check("mobile console errors = 0", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
  await ctx.close();
}

// ============ ONLINE 2 CLIENT ============
if (!ONLY || ONLY === "online") {
  const A = await newPage({ width: 960, height: 540 });
  const B = await newPage({ width: 960, height: 540 });
  await A.page.goto(`${BASE}/`, { waitUntil: "load" });
  await B.page.goto(`${BASE}/`, { waitUntil: "load" });
  await A.page.waitForFunction(() => window.__hangrong, null, { timeout: 30000 });
  await B.page.waitForFunction(() => window.__hangrong, null, { timeout: 30000 });
  await sleep(800);
  await H(A.page, () => window.__hangrong.createAndStart("Anh Tuấn Online"));
  await H(B.page, () => window.__hangrong.createAndStart("Chị Lan Online"));
  await A.page.waitForFunction(() => window.__hangrong.state().online, null, { timeout: 15000 }).catch(() => {});
  await B.page.waitForFunction(() => window.__hangrong.state().online, null, { timeout: 15000 }).catch(() => {});
  let stA = await H(A.page, () => window.__hangrong.state());
  let stB = await H(B.page, () => window.__hangrong.state());
  check("online both connected", stA.online && stB.online, `A=${stA.online} B=${stB.online}`);

  // A di chuyển, B thấy bóng A đúng vị trí
  await H(A.page, () => window.__hangrong.movePlayer(6, 1.5));
  await waitState(B.page, () => {
    const a = [...window.__hangrong.online.players.values()].find((p) => p.name.includes("Tuấn"));
    return a && Math.abs(a.x - 6) < 0.6;
  }, 30000);
  stB = await H(B.page, () => window.__hangrong.state());
  const remotePos = await H(B.page, () => {
    const players = [...window.__hangrong.online.players.values()];
    const a = players.find((p) => p.name.includes("Tuấn"));
    return a ? { x: a.x, z: a.z } : null;
  });
  check("online see each other", stB.remotes >= 1 && remotePos !== null, `remotes=${stB.remotes}`);
  check("online position error small", remotePos && Math.abs(remotePos.x - 6) < 0.6 && Math.abs(remotePos.z - 1.5) < 0.6,
    remotePos ? `B thay A tai (${remotePos.x.toFixed(2)},${remotePos.z.toFixed(2)})` : "khong thay");

  // Chat A -> B
  await H(A.page, () => window.__hangrong.chat("Chào cả phố! Hôm nay bán gì ngon?"));
  await sleep(1200);
  const bChat = await B.page.textContent("#chat-log");
  check("online chat A->B", (bChat || "").includes("Chào cả phố"), "");

  // Kết bạn: A mời, B nhận
  await H(A.page, () => window.__hangrong.social("friendRequest", { target: "Chị Lan Online" }));
  await sleep(700);
  await H(B.page, () => window.__hangrong.social("friendRespond", { target: "Anh Tuấn Online", accept: true }));
  await sleep(700);
  const friendsA = await H(A.page, () => window.__hangrong.social("friends"));
  const friendNames = (friendsA?.friends || []).map((f) => f.name);
  check("online friend request/accept", friendNames.includes("Chị Lan Online"), JSON.stringify(friendNames));

  // DM A -> B
  await H(A.page, () => { window.__hangrong.setChannel("dm", "Chị Lan Online"); window.__hangrong.chat("Nhắn riêng nè!"); });
  await sleep(1000);
  await H(B.page, () => window.__hangrong.setChannel("dm", "Anh Tuấn Online"));
  await sleep(300);
  const bDm = await B.page.textContent("#chat-log");
  check("online DM", (bDm || "").includes("Nhắn riêng"), "");

  // Giao dịch gian lận bị server từ chối: bán món không có kho
  const fraud = await H(A.page, () => window.__hangrong.online.tx("sell", "giay-the-thao", 1, 999999));
  check("online fraud tx rejected", fraud.ok === false, `reason=${fraud.reason}`);

  // Bán thật online: nhập rồi bán, leaderboard cập nhật
  await H(A.page, () => window.__hangrong.buy("tra-da", 5));
  await sleep(700);
  await H(A.page, () => window.__hangrong.spawnCustomer("Normal", "tra-da"));
  await sleep(300);
  await H(A.page, () => window.__hangrong.serve());
  await waitState(A.page, () => window.__hangrong.state().today.served >= 1, 40000);
  await waitState(B.page, () => window.__hangrong.online.leaderboard.some((r) => r.revenue > 0), 20000);
  const lb = await H(B.page, () => window.__hangrong.online.leaderboard);
  check("online leaderboard updates", Array.isArray(lb) && lb.some((r) => r.name.includes("Tuấn") && r.revenue > 0),
    JSON.stringify(lb));

  // Tặng quà qua thư: A gửi trà đá cho B, B nhận
  const bStock0 = (await H(B.page, () => window.__hangrong.state())).inventory["tra-da"] ?? 0;
  await H(A.page, () => window.__hangrong.social("mailSend", {
    target: "Chị Lan Online", subject: "Quà nè", body: "Tặng ly trà đá", itemId: "tra-da", qty: 1, cash: 0,
  }));
  await sleep(700);
  const mailB = await H(B.page, () => window.__hangrong.social("mailList"));
  const mail = (mailB?.mail || []).find((m) => !m.claimed);
  check("online mail gift arrives", Boolean(mail), `mail=${(mailB?.mail || []).length}`);
  if (mail) {
    await H(B.page, (id) => window.__hangrong.social("mailClaim", { id }), mail.id);
    await sleep(800);
    const bStock1 = (await H(B.page, () => window.__hangrong.state())).inventory["tra-da"] ?? 0;
    check("online mail claim adds stock", bStock1 === bStock0 + 1, `tra-da ${bStock0}->${bStock1}`);
  }

  // Chợ người chơi: A rao bán, B mua
  await H(A.page, () => window.__hangrong.social("marketSell", { itemId: "tra-da", qty: 2, price: 20000 }));
  await sleep(700);
  const listings = await H(B.page, () => window.__hangrong.social("marketList"));
  const listing = (listings?.listings || []).find((l) => l.seller.includes("Tuấn"));
  check("player market listing", Boolean(listing), `listings=${(listings?.listings || []).length}`);
  if (listing) {
    const bCash0 = (await H(B.page, () => window.__hangrong.state())).cash;
    const buyRes = await H(B.page, (id) => window.__hangrong.social("marketBuy", { listingId: id, txId: `probe-${Date.now()}` }), listing.id);
    await sleep(800);
    const bCash1 = (await H(B.page, () => window.__hangrong.state())).cash;
    check("player market buy transfers", buyRes?.ok !== false && bCash1 === bCash0 - 20000, `cash ${bCash0}->${bCash1}`);
  }

  // Oẳn tù tì PvP: A búa, B kéo -> A thắng cược
  await H(A.page, () => window.__hangrong.social("rpsPlay", { target: "Chị Lan Online", choice: 1, bet: 10000 }));
  await sleep(500);
  await H(B.page, () => window.__hangrong.social("rpsPlay", { target: "Anh Tuấn Online", choice: 0, bet: 10000 }));
  await sleep(1500);
  const aModal = await A.page.textContent("#modal-body").catch(() => "");
  check("pvp oan tu ti resolved", (aModal || "").includes("thắng") || (aModal || "").includes("Búa"), (aModal || "").slice(0, 60));
  await clickEl(A.page, "#modal-btns .btn");
  await clickEl(B.page, "#modal-btns .btn");

  // Hội buôn: A tạo (cần đủ tiền — nạp qua earn nhiều lần nếu thiếu), B gia nhập
  await H(A.page, async () => {
    for (let i = 0; i < 4; i++) await window.__hangrong.online.tx("earn", "", 1, 200000);
  });
  await sleep(600);
  const guildRes = await H(A.page, () => window.__hangrong.social("guildCreate", { name: "Hội Buôn Phố Cổ", color: "#e8572a" }));
  check("guild create", guildRes?.ok !== false, JSON.stringify(guildRes?.reason || ""));
  const joinRes = await H(B.page, () => window.__hangrong.social("guildJoin", { name: "Hội Buôn Phố Cổ" }));
  check("guild join", joinRes?.ok !== false, JSON.stringify(joinRes?.reason || ""));
  const guildInfo = await H(B.page, () => window.__hangrong.social("guildInfo"));
  check("guild info + welfare", Boolean(guildInfo?.guild) && typeof guildInfo?.welfarePct === "number",
    `welfare=${guildInfo?.welfarePct}%`);

  await A.page.screenshot({ path: path.join(SHOTS, "online-desktop.png") });

  // A rời -> B thấy biến mất
  await A.ctx.close();
  await sleep(2200);
  stB = await H(B.page, () => window.__hangrong.state());
  check("online leave disappears", stB.remotes === 0, `remotes=${stB.remotes}`);
  check("online console errors = 0", B.page.errors.length === 0, B.page.errors.slice(0, 3).join(" | "));
  await B.ctx.close();
}

await browser.close();
console.log(`\n=== ${pass} PASS / ${fail} FAIL ===`);
fs.writeFileSync(path.join(HERE, "probe-results.txt"), results.join("\n") + `\n=== ${pass} PASS / ${fail} FAIL ===\n`);
process.exit(fail ? 1 : 0);
