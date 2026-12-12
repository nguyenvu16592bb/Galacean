/**
 * probe-target.mjs — Kiểm đích danh các FAIL của probe-all + việc mới 13:00:
 * đổi tên Ông Chủ Chợ Lớn, emote neo, lòng đường + xe đâm trừ tiền,
 * cà phê hồi sức, mặc cả/hết hàng/kiên nhẫn/công an/bảo kê/nhạc,
 * online kết bạn/chợ người chơi/hội panel/bán thật/A rời.
 * Chạy: node tests/probe-target.mjs [baseUrl]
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
function check(name, ok, detail = "") {
  if (ok) pass++; else fail++;
  const line = `${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`;
  results.push(line); console.log(line);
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
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("WebSocket")) page.errors.push(m.text()); });
  return { ctx, page };
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
const state = (page) => H(page, () => window.__hangrong.state());
async function waitFor(page, expr, timeout = 40000) {
  try { await page.waitForFunction(expr, null, { timeout }); return true; } catch { return false; }
}
async function boot(page, name, online = false) {
  await page.goto(online ? `${BASE}/` : `${BASE}/?ws=ws://127.0.0.1:9/ws`, { waitUntil: "load" });
  await waitFor(page, () => window.__hangrong, 60000);
  await H(page, (n) => window.__hangrong.createAndStart(n), name);
  await sleep(1200);
}
const closeAll = (page) => H(page, () => {
  const ui = window.__hangrong.ui();
  ui.closePanel?.(); ui.closeModal?.();
});

// ---------- Offline: tên mới, emote, lòng đường, xe đâm, cà phê, khách ----------
{
  const { ctx, page } = await newPage();
  await page.goto(`${BASE}/?ws=ws://127.0.0.1:9/ws`, { waitUntil: "load" });
  await waitFor(page, () => window.__hangrong, 60000);
  const title = await page.title();
  const menuH1 = await H(page, () => document.querySelector("#menu h1")?.textContent || "");
  check("doi-ten-trang-chu", title.includes("Ông Chủ Chợ Lớn") && menuH1.includes("ÔNG CHỦ CHỢ LỚN"),
    `title=${title} h1=${menuH1}`);
  const manifest = await H(page, async () => {
    const r = await fetch("manifest.webmanifest?x=" + Date.now());
    return r.json();
  });
  check("doi-ten-pwa", manifest.name === "Ông Chủ Chợ Lớn" && manifest.short_name === "Chợ Lớn",
    JSON.stringify({ name: manifest.name, short: manifest.short_name }));
  await H(page, () => window.__hangrong.createAndStart("TargetTest"));
  await sleep(1200);

  // Emote neo đúng đầu khi đang đi
  await H(page, () => window.__hangrong.movePlayer(3, 1.4));
  await sleep(800);
  await page.click("#btn-emote", { timeout: 15000 }).catch(() => {});
  await sleep(400);
  await page.click('#emote-menu [data-emote="0"]', { timeout: 15000 }).catch(() => {});
  await sleep(250);
  const emote = await H(page, () => window.__hangrong.bubbleInfo());
  const emoteDx = emote.bubble ? Math.abs(emote.bubble.x - emote.head.x) : 999;
  check("emote-neo-dau", emoteDx < 5, `dx=${emoteDx.toFixed(3)}px text=${emote.bubble?.text}`);
  await page.screenshot({ timeout: 90000, path: path.join(SHOTS, "fix-emote.png") });

  // Đi xuống lòng đường bằng WASD (S = +z)
  await closeAll(page);
  await H(page, () => window.__hangrong.movePlayer(0, 1.4));
  await page.keyboard.down("s");
  await sleep(22000);
  await page.keyboard.up("s");
  let st = await state(page);
  check("di-xuong-long-duong-wasd", st.playerZ > 3.8, `z=${st.playerZ.toFixed(2)}`);

  // Xe đâm: đặt nhân vật vào làn xe đang tới, chờ đâm, tiền -50.000, choáng
  await H(page, () => window.__hangrong.setCash(500000));
  const cash0 = (await state(page)).cash;
  let hit = false;
  for (let i = 0; i < 30 && !hit; i++) {
    await H(page, () => {
      const s = window.__hangrong.state();
      const bike = s.bikes.find((b) => Math.abs(b.x) < 24) || s.bikes[0];
      window.__hangrong.movePlayer(bike.x + Math.sign(bike.speed) * 2.2, bike.z);
    });
    await sleep(700);
    st = await state(page);
    hit = st.cash < cash0;
  }
  check("xe-dam-tru-tien", hit && cash0 - st.cash === 50000,
    `cash ${cash0}->${st.cash} stun=${st.stun.toFixed(2)} invuln=${st.trafficInvuln.toFixed(2)} z=${st.playerZ.toFixed(2)}`);
  await page.screenshot({ timeout: 90000, path: path.join(SHOTS, "fix-xe-dam.png") });
  // Bất tử: ép xe đâm tiếp ngay, không trừ lần hai
  const cash1 = st.cash;
  await H(page, () => {
    const s = window.__hangrong.state();
    const bike = s.bikes[0];
    window.__hangrong.movePlayer(bike.x, bike.z);
  });
  await sleep(600);
  st = await state(page);
  check("xe-dam-bat-tu-khong-tru-lan-2", st.cash === cash1, `cash=${st.cash} invuln=${st.trafficInvuln.toFixed(2)}`);

  // Cà phê hồi sức
  await H(page, () => { window.__hangrong.store.s.health = 10; window.__hangrong.switchArea("cafe"); });
  await sleep(6000);
  const health = await H(page, () => window.__hangrong.store.s.health);
  check("cafe-hoi-suc", health > 10, `health 10->${health.toFixed(1)}`);
  await H(page, () => window.__hangrong.switchArea("street"));
  await sleep(800);

  // Mặc cả: đóng panel/modal, khách waiting cạnh người
  await closeAll(page);
  let bargainModal = false;
  for (let i = 0; i < 6 && !bargainModal; i++) {
    await H(page, () => {
      const g = window.__hangrong.game;
      for (const c of [...g.customers]) g.removeCustomer(c);
      window.__hangrong.movePlayer(-4, 1.4);
      window.__hangrong.spawnCustomer("Bargain", "banh-mi");
      window.__hangrong.serve();
    });
    await sleep(900);
    bargainModal = await H(page, () => /mặc cả/i.test(document.body.innerText) &&
      document.getElementById("modal-wrap")?.style.display === "flex");
    if (!bargainModal) { await closeAll(page); await sleep(2500); }
  }
  check("mac-ca-modal", bargainModal, "");
  await closeAll(page);

  // Hết hàng: món không có kho
  await H(page, () => {
    const g = window.__hangrong.game;
    for (const c of [...g.customers]) g.removeCustomer(c);
    window.__hangrong.store.s.inventory["che-dau-xanh"] = 0;
    window.__hangrong.movePlayer(-4, 1.4);
    window.__hangrong.spawnCustomer("Normal", "che-dau-xanh");
  });
  const cashBefore = (await state(page)).cash;
  await H(page, () => window.__hangrong.serve());
  await sleep(700);
  const toast = await H(page, () => document.querySelector("#toast")?.textContent || "");
  st = await state(page);
  check("het-hang-toast", st.cash === cashBefore && /Hết/.test(toast), `toast=${toast.slice(0, 60)}`);

  // Kiên nhẫn: khách waiting patience thấp bỏ đi
  const lost0 = (await state(page)).today.lost;
  await H(page, () => {
    const g = window.__hangrong.game;
    for (const c of [...g.customers]) g.removeCustomer(c);
    window.__hangrong.spawnCustomer("Normal", "tra-da");
    for (const c of g.customers) { c.state = "waiting"; c.patience = 0.05; }
  });
  await sleep(4000);
  st = await state(page);
  check("kien-nhan-bo-di", st.today.lost > lost0, `lost ${lost0}->${st.today.lost}`);

  // Công an phạt bày rộng
  await closeAll(page);
  await H(page, () => {
    const g = window.__hangrong.game;
    for (const c of [...g.customers]) g.removeCustomer(c);
    window.__hangrong.setCash(900000);
    if (window.__hangrong.store.s.stallSlot < 0) window.__hangrong.buySlot(2);
    window.__hangrong.setCash(500000);
    window.__hangrong.setSpread(true);
    window.__hangrong.forcePoliceNear();
  });
  let policeOk = false;
  for (let i = 0; i < 20 && !policeOk; i++) {
    await sleep(1000);
    st = await state(page);
    policeOk = st.cash < 500000 && !st.spread;
    if (i === 8) await closeAll(page);
  }
  check("cong-an-phat-bay-rong", policeOk, `cash=${st.cash} spread=${st.spread}`);
  await closeAll(page);

  // Bảo kê đóng tiền
  await H(page, () => { window.__hangrong.setCash(500000); window.__hangrong.baoKe(); });
  await sleep(900);
  const baoKeBtn = await H(page, () => {
    const btns = [...document.querySelectorAll("button")];
    const b = btns.find((x) => /Đóng .* cho yên/.test(x.textContent || ""));
    if (b) { b.click(); return b.textContent; }
    return "";
  });
  await sleep(1200);
  st = await state(page);
  check("bao-ke-dong-tien", !!baoKeBtn && st.cash < 500000, `btn=${baoKeBtn} cash=${st.cash}`);
  await closeAll(page);

  // Nhạc nền nhãn đổi + lưu
  await H(page, () => window.__hangrong.ui().openPanel("settings"));
  await sleep(700);
  await page.click('[data-act="music"]').catch(() => {});
  await sleep(700);
  const music = await H(page, () => ({
    label: document.getElementById("music-state")?.textContent,
    saved: window.__hangrong.store.s.musicOn,
  }));
  check("nhac-nen-nhan", music.label === "Bật" && music.saved === true, JSON.stringify(music));

  check("offline-0-loi", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
  await ctx.close();
}

// ---------- Online 2 client: kết bạn, chợ người chơi, hội, bán, rời ----------
{
  const A = await newPage();
  const B = await newPage();
  const nameA = `ProbeA${TAG}`, nameB = `ProbeB${TAG}`;
  await boot(A.page, nameA, true);
  await boot(B.page, nameB, true);
  const onlineOk = await waitFor(A.page, () => window.__hangrong.state().online, 60000) &&
    await waitFor(B.page, () => window.__hangrong.state().online, 60000);
  check("online-2-client", onlineOk, "");

  // Tìm + kết bạn qua social API (panel dùng cùng đường này)
  const search = await H(A.page, (q) => window.__hangrong.social("search", { q }), nameB);
  const found = JSON.stringify(search || {}).includes(nameB);
  check("online-tim-nguoi-choi", found, JSON.stringify(search).slice(0, 160));
  await H(A.page, (n) => window.__hangrong.social("friendRequest", { target: n }), nameB);
  await sleep(1500);
  await H(B.page, (n) => window.__hangrong.social("friendRespond", { target: n, accept: true }), nameA);
  await sleep(1500);
  const friends = await H(A.page, () => window.__hangrong.social("friends", {}));
  check("online-ket-ban", JSON.stringify(friends || {}).includes(nameB),
    JSON.stringify(friends).slice(0, 160));

  // Chợ người chơi: A rao bán trà đá, B thấy listing
  const sellRes = await H(A.page, () => window.__hangrong.social("marketSell", { itemId: "tra-da", qty: 2, price: 9000 }));
  await sleep(1500);
  const listings = await H(B.page, () => window.__hangrong.social("marketList", {}));
  const listingArr = listings?.listings || listings?.items || [];
  check("cho-nguoi-choi-listing", listingArr.some((l) => l.seller === nameA && l.itemId === "tra-da"),
    `sell=${JSON.stringify(sellRes).slice(0, 120)} n=${listingArr.length}`);

  // Hội: A tạo (nếu đủ tiền), panel hiện tên hội
  await H(A.page, () => window.__hangrong.setCash(900000));
  const guildName = `Hội ${TAG}`;
  await H(A.page, (n) => window.__hangrong.social("guildCreate", { name: n, color: "#e8572a" }), guildName);
  await sleep(1500);
  await H(A.page, () => { window.__hangrong.ui().openPanel("social"); });
  await sleep(800);
  await H(A.page, () => {
    const tab = [...document.querySelectorAll("[data-tab]")].find((e) => e.dataset.tab === "guild");
    tab?.click();
  });
  await sleep(2500);
  const guildPanel = await H(A.page, () => document.body.innerText);
  check("hoi-panel-hien-ten", guildPanel.includes(guildName), guildPanel.slice(0, 120).replace(/\n/g, " "));

  // Bán thật online + leaderboard doanh thu > 0
  await closeAll(A.page);
  const served0 = (await state(A.page)).today.served;
  await H(A.page, () => {
    const g = window.__hangrong.game;
    for (const c of [...g.customers]) g.removeCustomer(c);
    window.__hangrong.movePlayer(-4, 1.4);
    window.__hangrong.spawnCustomer("VIP", "tra-da");
    window.__hangrong.serve();
  });
  let sold = false;
  for (let i = 0; i < 25 && !sold; i++) {
    await sleep(1000);
    if (i % 5 === 4) await H(A.page, () => { window.__hangrong.ui().closePanel(); window.__hangrong.serve(); });
    sold = (await state(A.page)).today.served > served0;
  }
  const lb = await H(A.page, () => window.__hangrong.social("rankings", {}));
  check("online-ban-that-leaderboard", sold && JSON.stringify(lb || {}).includes(nameA),
    `sold=${sold} lb=${JSON.stringify(lb).slice(0, 160)}`);

  // A rời: B không còn thấy tên A trong players
  await A.ctx.close();
  let gone = false;
  for (let i = 0; i < 20 && !gone; i++) {
    await sleep(1000);
    gone = await H(B.page, (n) =>
      ![...window.__hangrong.online.players.values()].some((p) => (p.name || "").includes(n)), nameA);
  }
  check("online-a-roi-b-thay-bien-mat", gone, "");
  check("online-0-loi", B.page.errors.length === 0, B.page.errors.slice(0, 3).join(" | "));
  await B.ctx.close();
}

await browser.close();
const summary = `=== probe-target: ${pass} PASS / ${fail} FAIL (tổng ${pass + fail}) base=${BASE} tag=${TAG} ===`;
console.log(summary);
fs.writeFileSync(path.join(HERE, "probe-target-results.txt"), results.join("\n") + "\n" + summary + "\n");
process.exit(fail ? 1 : 0);
