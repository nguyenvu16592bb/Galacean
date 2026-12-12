/**
 * probe-districts.mjs — Kiểm 10 khu phố mapgame (mỗi khu 1 file .html):
 * home liệt kê đủ 10 khu + mở khóa thật, mở từng trang desktop +
 * mobile 390px tràn 0/0 pageerror, bán hàng đổi tiền đúng ở 3 khu,
 * 2 client cùng khu thấy nhau, chuyển khu giữ tiền/tên/save.
 * Chạy: node tests/probe-districts.mjs [baseUrl]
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
const NAME = `Khu Phố ${TAG}`;
const DISTRICTS = [
  ["pho-co", "Phố Cổ"], ["cho-ben-thanh", "Chợ Bến Thành"], ["ben-song", "Bến Sông"],
  ["pho-am-thuc", "Phố Ẩm Thực Đêm"], ["khu-chung-cu", "Khu Chung Cư"],
  ["lang-que", "Làng Quê"], ["pho-di-bo", "Phố Đi Bộ"], ["khu-cong-nhan", "Khu Công Nhân"],
  ["san-ga", "Sân Ga"], ["bien-du-lich", "Bãi Biển Du Lịch"],
];

let pass = 0, fail = 0;
const results = [];
function log(line) { results.push(line); console.log(line); }
function check(name, ok, detail = "") {
  if (ok) pass++; else fail++;
  log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}
async function guard(name, fn) {
  try { await fn(); }
  catch (e) { check(name, false, `exception: ${String(e).slice(0, 300)}`); }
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
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("WebSocket connection")) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(String(e)));
  return page;
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
async function waitFn(page, expr, timeout = 60000) {
  try { await page.waitForFunction(expr, null, { timeout }); return true; } catch { return false; }
}
const st = (page) => H(page, () => window.__mapgame.state());
const shot = async (page, name) => {
  try { await page.screenshot({ path: path.join(SHOTS, `district-${name}.png`), timeout: 90000 }); }
  catch (e) { log(`WARN screenshot ${name}: ${String(e).slice(0, 140)}`); }
};

async function seed(page, token) {
  await page.goto(`${BASE}/mapgame/home.html`, { waitUntil: "domcontentloaded" });
  await waitFn(page, () => Boolean(window.__mapgame), 60000);
  await H(page, ([name, tok]) => {
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name,
      appearance: { gender: "nu", face: 0, hairStyle: 0, hairColor: [0.22, 0.15, 0.1],
        skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
      cash: 500000, inventory: {}, shelf: ["tra-da"], priceTier: 1, stallOpen: true,
      spread: false, stallSlot: -1, stallTier: 0, decors: [], businessType: "Ăn uống vỉa hè",
      districtId: "khu1", unlockedDistricts: ["khu1"], fashionOwned: [], fashionEquipped: {},
      level: 6, xp: 0, reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: true, token: tok,
    }));
    localStorage.removeItem("hangrong.mapgame.districts.v1");
  }, [NAME, token]);
  await page.reload({ waitUntil: "domcontentloaded" });
  return waitFn(page, () =>
    window.__mapgame?.page === "home" && window.__mapgame.state().online, 90000);
}

/** Bán 1 món thật ở khu hiện tại: nhập hàng bán chạy, gọi khách, phục vụ. */
async function sellOne(page, districtId) {
  const before = await st(page);
  // Nhập 5 mỗi món bán chạy để khách muốn gì cũng có.
  const hot = await H(page, () => Object.keys(window.__mapgame.state().prices));
  for (const id of hot) {
    if ((before.inventory[id] ?? 0) < 3) {
      await H(page, (gid) => window.__mapgame.buyStock(gid, 5), id);
    }
  }
  const cashBeforeServe = (await st(page)).cash;
  const soldBefore = (await st(page)).soldHere;
  await H(page, () => { window.__mapgame.rao(); window.__mapgame.spawnCustomer(); });
  // Chờ khách tới gian (waiting) rồi đứng gần gian bán; ăn quỵt thì đuổi bắt.
  const started = Date.now();
  let served = false;
  while (Date.now() - started < 150000) {
    const cur = await st(page);
    if (cur.soldHere > soldBefore) { served = true; break; }
    const waiting = cur.customers.find((c) => c.state === "waiting");
    const runner = cur.customers.find((c) => c.state === "anquyt");
    if (runner) {
      await H(page, ([x, z]) => window.__mapgame.moveTo(x, z), [runner.x, runner.z]);
      await sleep(800);
      await H(page, () => window.__mapgame.serve()).catch(() => {});
      continue;
    }
    if (!waiting) {
      if (!cur.customers.length) await H(page, () => window.__mapgame.spawnCustomer());
      await sleep(900);
      continue;
    }
    if (Math.hypot(cur.me.x - 0, cur.me.z - 1.8) > 1.6) {
      await H(page, () => window.__mapgame.moveTo(0, 1.8));
      await sleep(900);
      continue;
    }
    await H(page, () => window.__mapgame.serve());
    await sleep(900);
  }
  const after = await st(page);
  return { served, districtId, cashBeforeServe, cashAfter: after.cash,
    soldBefore, soldAfter: after.soldHere, prices: after.prices };
}

log(`# probe-districts base=${BASE} tag=${TAG}`);
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
const page = await newPage(ctx);

await guard("home bản đồ 10 khu + mở khóa thật khu chung cư", async () => {
  check("home boot + online", await seed(page, `probe-districts-${TAG}-token`));
  await sleep(900);
  const home = await H(page, () => ({
    cards: document.querySelectorAll("[data-district-card]").length,
    districts: window.__mapgame.districts(),
  }));
  check("home liệt kê đủ 10 khu phố", home.cards === 10 && home.districts.length === 10,
    `cards=${home.cards}`);
  const chungCu = home.districts.find((d) => d.id === "khu-chung-cu");
  check("khu chung cư ban đầu khóa (cấp 2 + 50.000đ)",
    chungCu && !chungCu.unlocked && chungCu.unlockCost === 50000, JSON.stringify(chungCu));
  const cashBefore = (await st(page)).cash;
  const ok = await H(page, () => window.__mapgame.unlockDistrict("khu-chung-cu"));
  await sleep(700);
  const cashAfter = (await st(page)).cash;
  const after = await H(page, () => window.__mapgame.districts()
    .find((d) => d.id === "khu-chung-cu"));
  check("mở khóa thật trừ đúng 50.000đ + khu mở",
    ok === true && cashBefore - cashAfter === 50000 && after.unlocked,
    `cash ${cashBefore} -> ${cashAfter}`);
  await shot(page, "home-map");
});

let cashAfterSales = 0;
await guard("bán hàng đổi tiền đúng ở 3 khu (phố cổ, làng quê, chung cư)", async () => {
  for (const id of ["pho-co", "lang-que", "khu-chung-cu"]) {
    await page.goto(`${BASE}/mapgame/${id}.html`, { waitUntil: "domcontentloaded" });
    const booted = await waitFn(page, () =>
      window.__mapgame?.page === "district" && window.__mapgame.state().me &&
      window.__mapgame.state().online, 120000);
    check(`${id}: boot khu + online`, booted);
    await sleep(700);
    const s0 = await st(page);
    check(`${id}: đúng khu, đã mở, tên giữ nguyên`,
      s0.district === id && s0.unlocked && s0.name === NAME,
      `district=${s0.district} unlocked=${s0.unlocked} name=${s0.name}`);
    const sale = await sellOne(page, id);
    // Giá có thể kèm bonus sự kiện khu ×1,2 (district.js priceOf) nếu
    // sự kiện bật/tắt giữa lúc bán và lúc chụp bảng giá.
    const gain = sale.cashAfter - sale.cashBeforeServe;
    const validGains = Object.values(sale.prices)
      .flatMap((p) => [p, Math.round((p * 1.2) / 100) * 100,
        Math.round((p / 1.2) / 100) * 100]);
    check(`${id}: bán được hàng, tiền tăng đúng giá khu`,
      sale.served && sale.cashAfter > sale.cashBeforeServe && validGains.includes(gain),
      `cash ${sale.cashBeforeServe} -> ${sale.cashAfter} (+${sale.cashAfter - sale.cashBeforeServe}) ` +
      `sold ${sale.soldBefore}->${sale.soldAfter} prices=${JSON.stringify(sale.prices)}`);
    cashAfterSales = sale.cashAfter;
    if (id === "pho-co") await shot(page, "pho-co");
  }
});

await guard("2 client cùng khu thấy nhau (presence theo khu)", async () => {
  const ctx2 = await browser.newContext({ viewport: { width: 900, height: 506 } });
  const page2 = await newPage(ctx2);
  await page.goto(`${BASE}/mapgame/pho-co.html`, { waitUntil: "domcontentloaded" });
  await waitFn(page, () => window.__mapgame?.state().me && window.__mapgame.state().online, 120000);
  check("client 2 seed + vào phố cổ", await seed(page2, `probe-districts-${TAG}-token2`));
  await page2.goto(`${BASE}/mapgame/pho-co.html`, { waitUntil: "domcontentloaded" });
  await waitFn(page2, () => window.__mapgame?.state().me && window.__mapgame.state().online, 120000);
  const seen1 = await waitFn(page, () => window.__mapgame.state().playersHere >= 1, 60000);
  const seen2 = await waitFn(page2, () => window.__mapgame.state().playersHere >= 1, 60000);
  const s1 = await st(page);
  const s2 = await st(page2);
  check("2 client cùng khu phố cổ thấy nhau",
    seen1 && seen2 && s1.remotes.length >= 1 && s2.remotes.length >= 1,
    `here1=${s1.playersHere} remotes1=${s1.remotes.length} here2=${s2.playersHere} remotes2=${s2.remotes.length}`);
  await shot(page, "pho-co-2players");
  check("client 2 0 pageerror", page2.errors.length === 0, page2.errors.slice(0, 2).join(" | "));
  await ctx2.close();
});

await guard("mở từng trang 10 khu desktop: boot, đúng khu, tràn 0", async () => {
  // Mở sẵn các khu còn lại trong progress để tham quan (mở khóa thật đã kiểm ở trên).
  await H(page, (ids) => {
    const key = "hangrong.mapgame.districts.v1";
    const progress = JSON.parse(localStorage.getItem(key) ?? "{}");
    progress.unlocked = [...new Set([...(progress.unlocked ?? []), ...ids])];
    localStorage.setItem(key, JSON.stringify(progress));
  }, DISTRICTS.map(([id]) => id));
  for (const [id, name] of DISTRICTS) {
    await page.goto(`${BASE}/mapgame/${id}.html`, { waitUntil: "domcontentloaded" });
    const booted = await waitFn(page, () =>
      window.__mapgame?.page === "district" && window.__mapgame.state().me, 120000);
    await sleep(500);
    const s = booted ? await st(page) : null;
    const w = await H(page, () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
    check(`${id} (${name}): boot + NPC khu + tràn 0`,
      booted && s.district === id && s.npcs.length === 3 && w <= 961,
      `district=${s?.district} npcs=${s?.npcs.length} scrollWidth=${w} cash=${s?.cash}`);
    if (["cho-ben-thanh", "pho-am-thuc", "bien-du-lich"].includes(id)) {
      await sleep(1600);
      await shot(page, id);
    }
  }
  const end = await st(page);
  check("chuyển qua 10 khu giữ tiền/tên/save",
    end.name === NAME && end.cash === cashAfterSales,
    `name=${end.name} cash=${end.cash} expect=${cashAfterSales}`);
  check("desktop 0 pageerror/console error", page.errors.length === 0,
    page.errors.slice(0, 3).join(" | "));
});
await ctx.close();

await guard("mobile 390px: từng trang khu tràn ngang 0", async () => {
  const mctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await newPage(mctx);
  await mp.goto(`${BASE}/mapgame/home.html`, { waitUntil: "domcontentloaded" });
  await waitFn(mp, () => Boolean(window.__mapgame), 60000);
  await H(mp, (ids) => {
    localStorage.setItem("hangrong.mapgame.districts.v1",
      JSON.stringify({ unlocked: ids, sold: {}, questClaimed: [], baoke: {} }));
  }, DISTRICTS.map(([id]) => id));
  for (const [id] of DISTRICTS) {
    await mp.goto(`${BASE}/mapgame/${id}.html`, { waitUntil: "domcontentloaded" });
    const booted = await waitFn(mp, () =>
      window.__mapgame?.page === "district" && window.__mapgame.state().me, 120000);
    await sleep(450);
    const w = await H(mp, () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
    const controls = await H(mp, () => {
      const vis = (elId) => {
        const r = document.getElementById(elId)?.getBoundingClientRect();
        return Boolean(r && r.width > 0 && r.height > 0);
      };
      return vis("joystick") && vis("btn-serve") && vis("mg-nav");
    });
    check(`mobile ${id}: boot + tràn 0 + joystick/nút Bán`,
      booted && w <= 391 && controls, `scrollWidth=${w} controls=${controls}`);
    if (id === "ben-song") await shot(mp, "mobile-ben-song");
  }
  check("mobile 0 pageerror/console error", mp.errors.length === 0,
    mp.errors.slice(0, 3).join(" | "));
  await mctx.close();
});

await browser.close();
log(`# TỔNG: ${pass} PASS / ${fail} FAIL`);
fs.writeFileSync(path.join(HERE, "probe-districts-results.txt"), results.join("\n") + "\n");
process.exit(fail ? 1 : 0);
