/**
 * probe-presence.mjs — Ma trận presence/visibility index.html:
 * 2 tab cùng context, 2 context khác nhau, logout→login, refresh,
 * lệch giờ hệ thống +1 ngày, đóng tab đột ngột. Đo thời gian hiện/biến mất.
 * Chạy: node tests/probe-presence.mjs [baseUrl]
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
    try { const s = await state(page); if (pred(s)) return { s, ms: Date.now() - t0 }; } catch { /* chưa boot */ }
    await sleep(400);
  }
  return { s: await state(page).catch(() => null), ms: Date.now() - t0 };
}

async function seed(page, name, token, level = 10) {
  await page.goto(`${BASE}/index.html`, { waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  await H(page, ([n, tok, lv]) => {
    const save = {
      version: 1, created: true, name: n,
      appearance: { gender: "nu", face: 0, hairStyle: 0, hairColor: [0.22, 0.15, 0.1],
        skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
      cash: 500000, inventory: { "tra-da": 10 }, shelf: ["tra-da"], priceTier: 1,
      stallOpen: true, spread: false, stallSlot: -1, stallTier: 0, decors: [],
      businessType: "Ăn uống vỉa hè", districtId: "khu1", unlockedDistricts: ["khu1"],
      fashionOwned: [], fashionEquipped: {}, level: lv, xp: 0, selectedTitle: "",
      titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
      reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: tok,
    };
    localStorage.setItem("hangrong.save.v1", JSON.stringify(save));
  }, [name, token, level]);
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  await enterGame(page);
  const { s, ms } = await waitState(page, (x) => x.online, 60000);
  return { s, ms };
}


async function enterGame(page) {
  for (let i = 0; i < 15; i++) {
    const inGame = await H(page, () => {
      const m = document.getElementById("menu");
      if (m && getComputedStyle(m).display === "none") return true;
      window.__hangrong.start(); return false;
    }).catch(() => false);
    if (inGame) return true;
    await sleep(800);
  }
  return false;
}

log(`# probe-presence base=${BASE} tag=${TAG}`);
const ctx1 = await browser.newContext({ viewport: { width: 900, height: 506 } });
const ctx2 = await browser.newContext({ viewport: { width: 900, height: 506 } });
let A, B, C;

await guard("2 tab cùng máy/context thấy nhau", async () => {
  A = await newPage(ctx1);
  const ra = await seed(A, `Chủ Quán ${TAG}`, `presence-a-${TAG}-token`, 10);
  check("A online", ra.s?.online === true, `boot ${ra.ms}ms session=${ra.s?.sessionId}`);
  // A đi xa khỏi gốc spawn trước khi B vào (kiểm spawn cạnh người cùng khu).
  await H(A, () => window.__hangrong.movePlayer(14, 1.2));
  await sleep(600);
  B = await newPage(ctx1); // cùng context: chung localStorage/token/tên
  await B.goto(`${BASE}/index.html`, { waitUntil: "commit", timeout: 120000 });
  await B.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  await enterGame(B);
  const rb = await waitState(B, (x) => x.online && x.renderedRemotes >= 1, 60000);
  check("B (tab 2) thấy A đã render", rb.s?.renderedRemotes >= 1,
    `sau ${rb.ms}ms remotes=${rb.s?.remotes} here=${rb.s?.remotesHere} posB=${rb.s?.playerX?.toFixed?.(1)}`);
  const ra2 = await waitState(A, (x) => x.renderedRemotes >= 1, 30000);
  check("A thấy B đã render", ra2.s?.renderedRemotes >= 1, `sau ${ra2.ms}ms`);
  const [sa, sb] = [await state(A), await state(B)];
  check("session riêng từng tab, cùng account", sa.sessionId !== sb.sessionId && sa.cash === sb.cash,
    `A=${sa.sessionId.slice(0, 13)} B=${sb.sessionId.slice(0, 13)}`);
  check("B spawn cạnh A (không ở gốc xa camera)", Math.abs(sb.playerX - 14) < 4,
    `A x=${sa.playerX.toFixed(1)} B x=${sb.playerX.toFixed(1)}`);
  await A.screenshot({ path: path.join(SHOTS, "presence-2tabs-a.png"), timeout: 90000 }).catch(() => {});
  await B.screenshot({ path: path.join(SHOTS, "presence-2tabs-b.png"), timeout: 90000 }).catch(() => {});
});

await guard("context/máy khác thấy nhau + giờ game thống nhất", async () => {
  C = await newPage(ctx2);
  const rc = await seed(C, `Khách Xa ${TAG}`, `presence-c-${TAG}-token`, 50);
  const rc2 = await waitState(C, (x) => x.renderedRemotes >= 2, 60000);
  check("C (máy khác) thấy A+B", rc2.s?.renderedRemotes >= 2, `sau ${rc2.ms}ms remotes=${rc2.s?.remotes}`);
  const ra = await waitState(A, (x) => x.renderedRemotes >= 2, 30000);
  check("A thấy B+C (số online khớp nhân vật render)", ra.s?.renderedRemotes >= 2 && ra.s?.remotesHere === ra.s?.renderedRemotes,
    `here=${ra.s?.remotesHere} rendered=${ra.s?.renderedRemotes}`);
  const [sa, sc] = await Promise.all([state(A), state(C)]); // đọc đồng thời, tránh lệch do evaluate tuần tự dưới tải
  check("giờ game A/C thống nhất theo server", Math.abs(sa.hour - sc.hour) < 0.2,
    `A=${sa.hour.toFixed(2)}h C=${sc.hour.toFixed(2)}h`);
  check("remote có cấp/danh hiệu", (sc.remotesInfo ?? []).every((r) => r.level >= 1 && r.titleId),
    JSON.stringify(sc.remotesInfo));
  await C.screenshot({ path: path.join(SHOTS, "presence-other-machine.png"), timeout: 90000 }).catch(() => {});
});

await guard("logout biến mất nhanh + login lại hiện đúng", async () => {
  const t0 = Date.now();
  await C.close(); // pagehide đóng WS sạch
  const ra = await waitState(A, (x) => x.renderedRemotes <= 1, 30000);
  check("C logout: A không còn thấy C", ra.s?.renderedRemotes <= 1, `biến mất sau ${Date.now() - t0}ms`);
  C = await newPage(ctx2);
  await C.goto(`${BASE}/index.html`, { waitUntil: "commit", timeout: 120000 });
  await C.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  await enterGame(C);
  const rc = await waitState(C, (x) => x.online && x.renderedRemotes >= 2, 60000);
  check("C login lại thấy A+B", rc.s?.renderedRemotes >= 2, `sau ${rc.ms}ms`);
  const ra2 = await waitState(A, (x) => x.renderedRemotes >= 2, 30000);
  check("A thấy C login lại (không nhân đôi)", ra2.s?.renderedRemotes === 2, `rendered=${ra2.s?.renderedRemotes}`);
});

await guard("refresh giữa chừng không bóng ma nhân đôi", async () => {
  await B.reload({ waitUntil: "commit", timeout: 120000 });
  await B.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  await enterGame(B);
  const rb = await waitState(B, (x) => x.online && x.renderedRemotes >= 2, 60000);
  check("B refresh xong thấy lại A+C", rb.s?.renderedRemotes >= 2, `sau ${rb.ms}ms`);
  await sleep(2500);
  const sa = await state(A);
  check("A vẫn đúng 2 remote (không bóng ma B cũ)", sa.renderedRemotes === 2 && sa.remotes === 2,
    `rendered=${sa.renderedRemotes} remotes=${sa.remotes}`);
});

await guard("lệch giờ hệ thống +1 ngày vẫn thấy nhau + giờ game chuẩn", async () => {
  const ctx3 = await browser.newContext({ viewport: { width: 900, height: 506 } });
  await ctx3.addInitScript(() => {
    const RealDate = Date;
    const offset = 24 * 3600 * 1000;
    class SkewedDate extends RealDate {
      constructor(...args) { super(...(args.length ? args : [RealDate.now() + offset])); }
      static now() { return RealDate.now() + offset; }
    }
    window.Date = SkewedDate;
  });
  const D = await newPage(ctx3);
  await seed(D, `Lệch Giờ ${TAG}`, `presence-d-${TAG}-token`, 5);
  const rd = await waitState(D, (x) => x.renderedRemotes >= 3, 60000);
  check("D (giờ máy +1 ngày) thấy A+B+C", rd.s?.renderedRemotes >= 3, `sau ${rd.ms}ms`);
  const [sa, sd] = await Promise.all([state(A), state(D)]);
  check("giờ game D khớp A dù giờ máy lệch", Math.abs(sa.hour - sd.hour) < 0.2,
    `A=${sa.hour.toFixed(2)}h D=${sd.hour.toFixed(2)}h`);
  // Đóng context đột ngột (không pagehide tử tế phía app).
  const t0 = Date.now();
  await ctx3.close();
  const ra = await waitState(A, (x) => x.renderedRemotes <= 2, 45000);
  check("đóng đột ngột: D biến mất khỏi A", ra.s?.renderedRemotes <= 2, `sau ${Date.now() - t0}ms`);
});

await guard("0 pageerror", async () => {
  for (const [name, page] of [["A", A], ["B", B], ["C", C]]) {
    check(`${name} 0 pageerror`, (page?.errors ?? []).length === 0, (page?.errors ?? []).join(" | ").slice(0, 200));
  }
});

await browser.close().catch(() => {});
log(`# TOTAL ${pass} PASS / ${fail} FAIL`);
fs.writeFileSync(path.join(HERE, "probe-presence-results.txt"), results.join("\n") + "\n");
process.exit(fail ? 1 : 0);
