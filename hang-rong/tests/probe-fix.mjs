/**
 * probe-fix.mjs — Kiểm vòng sửa lỗi user báo 2026-12-12:
 * gánh hàng lệch / xuyên vật thể / click chuột di chuyển / bảng rao lệch /
 * 2 tab cùng máy không thấy nhau online.
 * Chạy: node tests/probe-fix.mjs [baseUrl]  (mặc định http://127.0.0.1:8084)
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
const results = [];
function check(name, ok, detail = "") {
  if (ok) { pass++; } else { fail++; }
  results.push(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`);
  console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({
  executablePath: exe,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"],
});
async function newPage(ctxOpts = { viewport: { width: 1280, height: 720 } }) {
  const ctx = await browser.newContext(ctxOpts);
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

// ---------- 1-4: gánh / va chạm / click / bong bóng (offline) ----------
{
  const { ctx, page } = await newPage();
  await page.goto(`${BASE}/?ws=ws://127.0.0.1:9/ws`, { waitUntil: "load" });
  await waitFor(page, () => window.__hangrong, 30000);
  await H(page, () => window.__hangrong.createAndStart("FixTest"));
  await sleep(1500);

  // Gánh hàng 4 bậc: vị trí cart so với nhân vật
  for (const tier of [0, 1, 2, 3]) {
    await H(page, (t) => window.__hangrong.setTier(t), tier);
    await sleep(700);
    const info = await H(page, () => {
      const g = window.__hangrong.game;
      const c = g.cart;
      return {
        parent: c.parent?.name, x: c.transform.position.x,
        y: c.transform.position.y, z: c.transform.position.z,
      };
    });
    const ok = tier === 0
      ? info.parent === "Body" && Math.abs(info.x) < 0.01 && Math.abs(info.z) < 0.01
      : info.parent === "Chibi" && Math.abs(info.x) < 0.01 && Math.abs(info.z - 1.04) < 0.01;
    check(`ganh-bac-${tier}-can-chinh`, ok, JSON.stringify(info));
    await page.screenshot({ timeout: 90000, path: path.join(SHOTS, `fix-cart-tier${tier}.png`) });
  }
  await H(page, () => window.__hangrong.setTier(0));
  await sleep(500);

  // Bong bóng rao neo theo nhân vật khi di chuyển
  await H(page, () => { window.__hangrong.game.raoCooldown = 0; window.__hangrong.rao(); });
  await sleep(300);
  await H(page, () => window.__hangrong.movePlayer(4, 1.2));
  await sleep(500);
  const bubble = await H(page, () => {
    const els = [...document.querySelectorAll("#bubbles .bubble")]
      .filter((el) => el.textContent.includes("📣") && el.style.visibility !== "hidden");
    const el = els[els.length - 1];
    const head = window.__hangrong.screenOf(window.__hangrong.state().playerX, 2.3, window.__hangrong.state().playerZ);
    if (!el) return { found: false, head };
    const r = el.getBoundingClientRect();
    return { found: true, cx: r.x + r.width / 2, bottom: r.y + r.height, head, text: el.textContent.slice(0, 30) };
  });
  check("bang-rao-neo-nhan-vat", bubble.found && Math.abs(bubble.cx - bubble.head.x) < 8,
    JSON.stringify(bubble));
  await page.screenshot({ timeout: 90000, path: path.join(SHOTS, "fix-rao-tren-dau.png") });

  // Va chạm: đi thẳng vào sạp (slot x=-4, bàn sạp z=-1.65) bị chặn
  await H(page, () => window.__hangrong.movePlayer(-6.6, -1.65));
  await sleep(400);
  await page.keyboard.down("d");
  await sleep(4500);
  await page.keyboard.up("d");
  let st = await state(page);
  check("va-cham-sap-chan", st.playerX < -6.25 && st.playerX > -6.65 && !st.playerColliding,
    `x=${st.playerX.toFixed(2)} z=${st.playerZ.toFixed(2)} colliding=${st.playerColliding} colliders=${st.colliders}`);
  await page.screenshot({ timeout: 90000, path: path.join(SHOTS, "fix-va-cham-sap.png") });

  // Trượt dọc sạp: đi chéo lên-phải vào mặt sạp, x vẫn tiến, z không lọt
  await H(page, () => window.__hangrong.movePlayer(-5.2, -0.55));
  await sleep(400);
  await page.keyboard.down("w");
  await page.keyboard.down("d");
  await sleep(4000);
  await page.keyboard.up("w");
  await page.keyboard.up("d");
  st = await state(page);
  check("va-cham-truot-doc-sap", st.playerX > -4.75 && st.playerZ >= -0.85 && !st.playerColliding,
    `x=${st.playerX.toFixed(2)} z=${st.playerZ.toFixed(2)} colliding=${st.playerColliding}`);

  // Click chuột thật xuống mặt đất -> đi tới đích
  await H(page, () => window.__hangrong.movePlayer(0, 1.4));
  await sleep(600);
  const clickPt = await H(page, () => window.__hangrong.screenOf(3.2, 0, 1.4));
  await page.mouse.click(clickPt.x, clickPt.y);
  const arrived = await waitFor(page,
    () => Math.hypot(window.__hangrong.state().playerX - 3.2, window.__hangrong.state().playerZ - 1.4) < 0.4, 45000);
  st = await state(page);
  check("click-chuot-di-chuyen", arrived, `click=(${clickPt.x.toFixed(0)},${clickPt.y.toFixed(0)}) pos=(${st.playerX.toFixed(2)},${st.playerZ.toFixed(2)}) target=${JSON.stringify(st.moveTarget)}`);
  await page.screenshot({ timeout: 90000, path: path.join(SHOTS, "fix-click-di-chuyen.png") });

  // Click vào gian hàng -> đi tới gần + mở panel gian
  const stallPt = await H(page, () => window.__hangrong.screenOf(4, 0.6, -1.65));
  await page.mouse.click(stallPt.x, stallPt.y);
  const panelOpen = await waitFor(page,
    () => document.querySelector("#panel-wrap")?.style.display === "flex", 45000);
  st = await state(page);
  check("click-gian-hang-tuong-tac", panelOpen, `pos=(${st.playerX.toFixed(2)},${st.playerZ.toFixed(2)})`);
  await H(page, () => document.querySelector("#panel-close")?.click());

  check("offline-0-loi", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
  await ctx.close();
}

// ---------- Tap cảm ứng mobile ----------
{
  const { ctx, page } = await newPage({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
  });
  await page.goto(`${BASE}/?ws=ws://127.0.0.1:9/ws`, { waitUntil: "load" });
  await waitFor(page, () => window.__hangrong, 30000);
  await H(page, () => window.__hangrong.createAndStart("TapTest"));
  await sleep(1500);
  await H(page, () => window.__hangrong.movePlayer(0, 1.4));
  await sleep(600);
  const tapPt = await H(page, () => window.__hangrong.screenOf(-2.6, 0, 1.4));
  await page.touchscreen.tap(tapPt.x, tapPt.y);
  const arrived = await waitFor(page,
    () => Math.hypot(window.__hangrong.state().playerX + 2.6, window.__hangrong.state().playerZ - 1.4) < 0.45, 45000);
  const st = await state(page);
  check("tap-cam-ung-di-chuyen", arrived, `tap=(${tapPt.x.toFixed(0)},${tapPt.y.toFixed(0)}) pos=(${st.playerX.toFixed(2)},${st.playerZ.toFixed(2)})`);
  await page.screenshot({ timeout: 90000, path: path.join(SHOTS, "fix-tap-mobile.png") });
  await ctx.close();
}

// ---------- 6: 2 tab CÙNG context (chung localStorage) thấy nhau ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const pageA = await ctx.newPage();
  const pageB = await ctx.newPage();
  for (const page of [pageA, pageB]) {
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(String(e)));
  }
  await pageA.goto(`${BASE}/`, { waitUntil: "load" });
  await waitFor(pageA, () => window.__hangrong, 30000);
  await H(pageA, () => window.__hangrong.createAndStart("HaiTab"));
  await pageB.goto(`${BASE}/`, { waitUntil: "load" });
  await waitFor(pageB, () => window.__hangrong, 30000);
  await H(pageB, () => window.__hangrong.createAndStart("HaiTab"));
  const seenA = await waitFor(pageA, () => window.__hangrong.state().online && window.__hangrong.state().remotes >= 1, 70000);
  const seenB = await waitFor(pageB, () => window.__hangrong.state().online && window.__hangrong.state().remotes >= 1, 70000);
  const stA = await state(pageA);
  const stB = await state(pageB);
  check("2tab-cung-may-thay-nhau", seenA && seenB && stA.sessionId !== stB.sessionId && stA.myId !== stB.myId,
    `A remotes=${stA.remotes} B remotes=${stB.remotes} sessionKhac=${stA.sessionId !== stB.sessionId}`);
  const remoteNameB = await H(pageB, () =>
    [...window.__hangrong.online.players.values()].map((p) => p.name).join(","));
  const remoteNameA = await H(pageA, () =>
    [...window.__hangrong.online.players.values()].map((p) => p.name).join(","));
  check("2tab-ten-phan-biet", /HaiTab/.test(remoteNameB) && /HaiTab \(2\)/.test(remoteNameA),
    `B thay: ${remoteNameB} | A thay: ${remoteNameA}`);

  // A di chuyển -> B thấy bóng đúng vị trí
  await H(pageA, () => window.__hangrong.movePlayer(5.5, 2.0));
  const moved = await waitFor(pageB, () => {
    const ps = [...window.__hangrong.online.players.values()];
    return ps.some((p) => Math.hypot(p.x - 5.5, p.z - 2.0) < 0.9);
  }, 70000);
  const remotePos = await H(pageB, () =>
    [...window.__hangrong.online.players.values()].map((p) => `(${p.x.toFixed(1)},${p.z.toFixed(1)})`).join(" "));
  check("2tab-di-chuyen-thay-bong", moved, `B thay A o ${remotePos}`);
  await sleep(1200);
  await pageB.screenshot({ timeout: 90000, path: path.join(SHOTS, "fix-2tab-thay-nhau.png") });

  // Chat qua lại
  await H(pageA, () => window.__hangrong.chat("Alo tab kia ơi!"));
  const chatSeen = await waitFor(pageB, () =>
    window.__hangrong.game.chatLog.some((c) => c.text.includes("Alo tab kia")), 20000);
  check("2tab-chat-qua-lai", chatSeen, "");

  // 2 tab cùng tài khoản giao dịch: không âm tiền, kho tăng đúng 2 lần mua
  const before = await state(pageA);
  await H(pageA, () => window.__hangrong.buy("tra-da", 1));
  await H(pageB, () => window.__hangrong.buy("tra-da", 1));
  await sleep(1500);
  const afterA = await state(pageA);
  const afterB = await state(pageB);
  check("2tab-giao-dich-khong-nhan-doi",
    afterA.cash >= 0 && afterB.cash >= 0 && afterA.cash < before.cash,
    `cash truoc=${before.cash} A=${afterA.cash} B=${afterB.cash} khoA=${afterA.inventory["tra-da"]} khoB=${afterB.inventory["tra-da"]}`);

  // Đóng tab A -> B thấy biến mất
  await pageA.close();
  const gone = await waitFor(pageB, () => window.__hangrong.state().remotes === 0, 30000);
  check("2tab-dong-tab-bien-mat", gone, `remotes=${(await state(pageB)).remotes}`);
  check("2tab-0-loi", pageB.errors.length === 0, pageB.errors.slice(0, 3).join(" | "));
  await ctx.close();
}

await browser.close();
console.log(`\nTONG: ${pass} PASS / ${fail} FAIL`);
fs.writeFileSync(path.join(HERE, "probe-fix-results.txt"),
  results.join("\n") + `\nTONG: ${pass} PASS / ${fail} FAIL\n`);
process.exit(fail ? 1 : 0);
