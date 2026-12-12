/**
 * probe-mapgame.mjs — Kiểm Mapgame: trang chủ (index.html gốc = Khu phố
 * chính) ↔ mapgame/home.html (Sảnh) ↔ shop.html (Chợ) ↔ battle.html
 * (Đánh nhau đường phố NPC + PvP 2 tab cùng context/cùng account).
 * Chạy: node tests/probe-mapgame.mjs [baseUrl]  (mặc định http://127.0.0.1:8084)
 * Cần server Go phục vụ client tĩnh + WS ở baseUrl.
 * Kết quả: tests/probe-mapgame-results.txt, ảnh shots/mapgame-*.png.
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
const NAME = `Bé Ba Map ${TAG}`;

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
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("WebSocket connection")) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(String(e)));
  return page;
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
async function waitFn(page, expr, timeout = 45000, arg = null) {
  try { await page.waitForFunction(expr, arg, { timeout }); return true; } catch { return false; }
}
const mgState = (page) => H(page, () => window.__mapgame.state());
/** Click thật bằng chuột tại tâm phần tử (tránh locator.click chờ stability). */
async function clickReal(page, sel) {
  await page.waitForSelector(sel, { state: "visible", timeout: 60000 });
  await page.locator(sel).first().evaluate((el) => el.scrollIntoView({ block: "center" }));
  await sleep(350);
  const box = await page.locator(sel).first().boundingBox();
  if (!box) throw new Error(`không có boundingBox cho ${sel}`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}
const shot = async (page, name) => {
  try { await page.screenshot({ path: path.join(SHOTS, `mapgame-${name}.png`), timeout: 90000 }); }
  catch (e) { log(`WARN screenshot ${name} lỗi: ${String(e).slice(0, 160)}`); }
};

/** Seed save nhân vật đã tạo (cấp 6) rồi reload trang chủ. */
async function seedAndReload(page, token) {
  await H(page, ([name, tok]) => {
    const save = {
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
    };
    localStorage.setItem("hangrong.save.v1", JSON.stringify(save));
  }, [NAME, token]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitFn(page, () => Boolean(window.__hangrong), 90000);
  await sleep(900);
}

log(`# probe-mapgame base=${BASE} tag=${TAG} name=${NAME}`);

// mapgame/index.html KHÔNG tồn tại (chỉ 1 index.html ở gốc)
{
  const res = await fetch(`${BASE}/mapgame/index.html`).catch(() => null);
  check("cấu trúc: /mapgame/index.html trả 404 (index duy nhất ở gốc)",
    res?.status === 404, `status=${res?.status}`);
  for (const p of ["/mapgame/home.html", "/mapgame/shop.html", "/mapgame/battle.html"]) {
    const r = await fetch(`${BASE}${p}`).catch(() => null);
    check(`cấu trúc: ${p} trả 200`, r?.status === 200, `status=${r?.status}`);
  }
}

const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
const page = await newPage(ctx);
let cashAfterPvp = 0;

await guard("trang chủ menu + thanh điều hướng Mapgame", async () => {
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  check("trang chủ: boot __hangrong", await waitFn(page, () => Boolean(window.__hangrong), 90000));
  await seedAndReload(page, `probe-mapgame-${TAG}-token-aaaa`);
  const menu = await H(page, () => ({
    menuVisible: document.getElementById("menu").style.display !== "none",
    continueVisible: !document.getElementById("btn-continue").classList.contains("hidden"),
    navLinks: [...document.querySelectorAll("#mapgame-nav-menu a")].map((a) => a.getAttribute("href")),
    navVisible: document.getElementById("mapgame-nav-menu").offsetParent !== null,
  }));
  check("trang chủ menu: hiện menu + Chơi tiếp + nav mapgame đủ mục",
    menu.menuVisible && menu.continueVisible && menu.navVisible &&
    ["mapgame/home.html", "mapgame/shop.html", "mapgame/battle.html",
     "mapgame/boss.html", "mapgame/save.html"].every((h) => menu.navLinks.includes(h)),
    JSON.stringify(menu));
  await shot(page, "homepage-menu");
});

await guard("bấm thật menu -> Sảnh Mapgame (home)", async () => {
  await clickReal(page, '#mapgame-nav-menu a[href^="mapgame/home.html"]');
  check("home: hook __mapgame", await waitFn(page, () => window.__mapgame?.page === "home"));
  check("home: online nối tự động", await waitFn(page, () => window.__mapgame.state().online, 20000));
  await sleep(700);
  const st = await mgState(page);
  check("home: nhân vật/tiền giữ nguyên, hồ sơ + chỉ số + nhiệm vụ + thư",
    st.created && st.name === NAME && st.cash === 500000 && st.level === 6 &&
    st.damage === 18 && st.defense === 15 && st.healthMax === 75 &&
    st.quests.length === 4 && typeof st.mailUnread === "number" && st.playersOnline >= 1,
    JSON.stringify({ name: st.name, cash: st.cash, dmg: st.damage, def: st.defense,
      hp: st.healthMax, mail: st.mailUnread, players: st.playersOnline }));
  await shot(page, "home");
});

await guard("Sảnh -> Chợ bán đồ: mua lô + bán lại tiền/kho đúng", async () => {
  await clickReal(page, '#mg-nav a[data-nav="shop"]');
  check("shop: hook + online", await waitFn(page,
    () => window.__mapgame?.page === "shop" && window.__mapgame.state().online, 20000));
  await sleep(600);
  const before = await mgState(page);
  const cards = await H(page, () => document.querySelectorAll(".good").length);
  check("shop: đủ 26 mặt hàng, tiền giữ nguyên khi chuyển trang",
    cards === 26 && before.goods === 26 && before.cash === 500000 && before.name === NAME,
    `cards=${cards} cash=${before.cash}`);
  const buyUnit = before.prices["tra-da"].buy;
  const stockBefore = before.inventory["tra-da"] ?? 0;
  await clickReal(page, '[data-buy="tra-da"][data-qty="5"]');
  check("shop: nhập trà đá ×5 vào kho (tăng đúng 5 so với kho đầu)", await waitFn(page,
    (n) => (window.__mapgame.state().inventory["tra-da"] ?? 0) === n, 15000, stockBefore + 5),
    `stock ${stockBefore} -> +5`);

  const afterBuy = await mgState(page);
  const spent = before.cash - afterBuy.cash;
  check("shop: tiền trừ = hàng (server kẹp giá) + vận chuyển 15.000",
    spent >= 3500 + 15000 && spent <= 7000 + 15000,
    `buyUnit=${buyUnit} spent=${spent} cash=${afterBuy.cash}`);
  await shot(page, "shop");
  const sellUnit = afterBuy.prices["tra-da"].sell;
  await clickReal(page, '[data-sell="tra-da"][data-qty="5"]');
  check("shop: bán lại ×5 kho về mức đầu", await waitFn(page,
    (n) => (window.__mapgame.state().inventory["tra-da"] ?? 0) === n, 15000, stockBefore),
    `stock -> ${stockBefore}`);
  const afterSell = await mgState(page);
  check("shop: tiền bán lại tăng đúng giá bán ×5",
    afterSell.cash - afterBuy.cash === sellUnit * 5,
    `sellUnit=${sellUnit} gain=${afterSell.cash - afterBuy.cash} cash=${afterSell.cash}`);
});

await guard("Chợ -> Đánh nhau đường phố: đấu NPC hàng xóm thắng + thưởng", async () => {
  await clickReal(page, '#mg-nav a[data-nav="battle"]');
  check("battle: hook + nhân vật + online", await waitFn(page,
    () => window.__mapgame?.page === "battle" && window.__mapgame.state().online &&
      window.__mapgame.state().myId, 300000));
  await sleep(800);
  const cashBefore = (await mgState(page)).cash;
  await clickReal(page, "#btn-panel");
  await sleep(400);
  await clickReal(page, '[data-npc="ba-bay"]');
  check("battle NPC: vào trận với Bà Bảy", await waitFn(page,
    () => window.__mapgame.state().mode === "npc" &&
      window.__mapgame.state().foe?.name?.includes("Bà Bảy"), 10000));
  let foeHpDropped = false;
  let shotTaken = false;
  const moves = ["special", "kick", "punch", "punch", "kick"];
  for (let i = 0; i < 45; i++) {
    const st = await mgState(page);
    if (st.mode === "finished") break;
    if (st.foe && st.foe.hp < st.foe.maxHp) foeHpDropped = true;
    if (st.dist > 1.7 && st.foe) {
      await H(page, ([x, z]) => window.__mapgame.moveTo(x, z), [st.foe.x - 1.1, st.foe.z]);
      await sleep(650);
      continue;
    }
    await H(page, (m) => window.__mapgame.attack(m), moves[i % moves.length]);
    await sleep(560);
    if (!shotTaken) { await shot(page, "battle"); shotTaken = true; }
  }
  const end = await mgState(page);
  if (end.foe && end.foe.hp < end.foe.maxHp) foeHpDropped = true;
  check("battle NPC: HP đối thủ giảm khi trúng đòn", foeHpDropped,
    `foeHp=${end.foe?.hp}/${end.foe?.maxHp} meHp=${end.me?.hp}`);
  check("battle NPC: có kết quả thắng/thua rõ ràng",
    end.mode === "finished" && end.result && typeof end.result.win === "boolean",
    JSON.stringify(end.result));
  check("battle NPC: thắng + thưởng 40.000đ + battleWins=1",
    end.result?.win === true && end.cash === cashBefore + 40000 &&
    (await H(page, () => window.__mapgame.store.s.totals.battleWins)) === 1,
    `cash ${cashBefore}->${end.cash}`);
});

await guard("PvP 2 tab cùng context: thách/chấp nhận/đánh/KO/thưởng 1 lần", async () => {
  const pageB = await newPage(ctx);
  await pageB.goto(`${BASE}/mapgame/battle.html`, { waitUntil: "domcontentloaded" });
  check("PvP tab B: hook + online", await waitFn(pageB,
    () => window.__mapgame?.page === "battle" && window.__mapgame.state().online &&
      window.__mapgame.state().myId, 300000));
  await sleep(900);
  await waitFn(page, () => window.__mapgame.state().battlePlayers >= 1, 120000);
  const a0 = await mgState(page);
  const b0 = await mgState(pageB);
  check("PvP: 2 tab khác session, thấy nhau trong khu battle",
    a0.myId !== b0.myId && a0.battlePlayers >= 1 && b0.battlePlayers >= 1,
    `A=${a0.myId} B=${b0.myId} seenA=${a0.battlePlayers} seenB=${b0.battlePlayers}`);
  check("PvP: tiền 2 tab khớp (chung account)", a0.cash === b0.cash,
    `cashA=${a0.cash} cashB=${b0.cash}`);
  const cashBefore = a0.cash;

  await H(page, (id) => window.__mapgame.challenge(id), b0.myId);
  check("PvP: tab B nhận thách đấu + banner Chấp nhận hiện",
    await waitFn(pageB, () => Boolean(window.__mapgame.state().incomingChallenge) &&
      !document.getElementById("challenge-banner").classList.contains("hidden"), 60000));
  await pageB.bringToFront().catch(() => {});
  await clickReal(pageB, "#btn-accept");
  let inMatch = await waitFn(page, () => window.__mapgame.state().mode === "pvp", 45000);
  if (!inMatch) {
    log(`WARN PvP chưa vào trận sau click Chấp nhận: A=${(await mgState(page)).mode} B=${(await mgState(pageB)).mode}`);
    await H(pageB, () => window.__mapgame.acceptChallenge()).catch(() => {});
    inMatch = await waitFn(page, () => window.__mapgame.state().mode === "pvp", 45000);
  }
  if (!inMatch) {
    log(`WARN PvP thách lại: A=${(await mgState(page)).mode} B=${(await mgState(pageB)).mode}`);
    await H(page, () => window.__mapgame.leaveFight()).catch(() => {});
    await sleep(1000);
    await H(page, (id) => window.__mapgame.challenge(id), b0.myId);
    await waitFn(pageB, () => Boolean(window.__mapgame.state().incomingChallenge), 60000);
    await H(pageB, () => window.__mapgame.acceptChallenge()).catch(() => {});
    inMatch = await waitFn(page, () => window.__mapgame.state().mode === "pvp", 60000);
  }
  check("PvP: cả 2 vào trận", inMatch &&
    await waitFn(pageB, () => window.__mapgame.state().mode === "pvp", 60000),
    `A=${(await mgState(page)).mode} B=${(await mgState(pageB)).mode}`);

  // A áp sát, B đỡ, A đấm: HP B giảm ít (đỡ -70%), server là nguồn HP.
  for (let i = 0; i < 12; i++) {
    const st = await mgState(page);
    if (st.dist <= 1.7) break;
    await H(page, ([x, z]) => window.__mapgame.moveTo(x, z), [st.foe.x - 1.1, st.foe.z]);
    await sleep(650);
  }
  const bHpBefore = (await mgState(pageB)).me.hp;
  await H(pageB, () => window.__mapgame.guard("guard"));
  await H(page, () => window.__mapgame.attack("punch"));
  await sleep(700);
  const bAfterGuard = await mgState(pageB);
  const aAfterGuard = await mgState(page);
  check("PvP: đòn bị đỡ vẫn trừ HP theo server (giảm 70%)",
    bAfterGuard.me.hp < bHpBefore && bHpBefore - bAfterGuard.me.hp <= 4 &&
    Math.abs(aAfterGuard.foe.hp - bAfterGuard.me.hp) < 0.2,
    `B hp ${bHpBefore}->${bAfterGuard.me.hp}, A thấy foe hp=${aAfterGuard.foe.hp}`);

  const moves = ["special", "kick", "punch", "punch", "kick", "punch"];
  for (let i = 0; i < 40; i++) {
    const st = await mgState(page);
    if (st.mode === "finished") break;
    if (st.dist > 1.7 && st.foe) {
      await H(page, ([x, z]) => window.__mapgame.moveTo(x, z), [st.foe.x - 1.1, st.foe.z]);
      await sleep(600);
      continue;
    }
    await H(page, (m) => window.__mapgame.attack(m), moves[i % moves.length]);
    await sleep(600);
  }
  await sleep(800);
  const aEnd = await mgState(page);
  const bEnd = await mgState(pageB);
  cashAfterPvp = aEnd.cash;
  check("PvP: KO phân xử A thắng B thua",
    aEnd.mode === "finished" && aEnd.result?.win === true &&
    bEnd.mode === "finished" && bEnd.result?.win === false,
    `A=${JSON.stringify(aEnd.result?.title)} B=${JSON.stringify(bEnd.result?.title)} ` +
    `foeHpA=${aEnd.foe?.hp} meHpB=${bEnd.me?.hp}`);
  check("PvP: thưởng +30.000đ đúng 1 lần vào account chung",
    aEnd.cash === cashBefore + 30000 && bEnd.cash === cashBefore + 30000,
    `cash ${cashBefore} -> A=${aEnd.cash} B=${bEnd.cash}`);
  check("PvP: battleWins tăng (NPC 1 + PvP 1 = 2 ở tab thắng)",
    (await H(page, () => window.__mapgame.store.s.totals.battleWins)) === 2);
  await pageB.close();
});

await guard("battle -> Trang chủ -> HUD nav -> shop -> battle -> Khu phố về trang chủ", async () => {
  await clickReal(page, '#mg-nav a[data-nav="home-main"]');
  check("về trang chủ: menu + Chơi tiếp", await waitFn(page,
    () => Boolean(window.__hangrong) &&
      !document.getElementById("btn-continue").classList.contains("hidden"), 90000));
  await sleep(700);
  await clickReal(page, "#btn-continue");
  check("trang chủ HUD: hiện HUD + thanh Mapgame + online lại", await waitFn(page,
    () => !document.getElementById("hud").classList.contains("hidden") &&
      document.getElementById("mapgame-nav-hud").offsetParent !== null &&
      window.__hangrong.state().online, 25000));
  await sleep(800);
  const st = await H(page, () => window.__hangrong.state());
  const name = await H(page, () => window.__hangrong.store.s.name);
  check("trang chủ HUD: nhân vật/tiền giữ nguyên sau vòng mapgame",
    name === NAME && st.cash === cashAfterPvp, `name=${name} cash=${st.cash} expect=${cashAfterPvp}`);
  await shot(page, "homepage-hud");
  await clickReal(page, '#mapgame-nav-hud a[href^="mapgame/shop.html"]');
  check("HUD nav -> shop", await waitFn(page, () => window.__mapgame?.page === "shop", 20000));
  await clickReal(page, '#mg-nav a[data-nav="battle"]');
  check("shop nav -> battle", await waitFn(page,
    () => window.__mapgame?.page === "battle" && window.__mapgame.state().me, 25000));
  await clickReal(page, '#mg-nav a[data-nav="street"]');
  check("battle nút Khu phố -> trang chủ index gốc", await waitFn(page,
    () => Boolean(window.__hangrong) && location.pathname.endsWith("/index.html") ||
      Boolean(window.__hangrong) && location.pathname === "/", 25000));
  const name2 = await H(page, () => window.__hangrong.store.s.name);
  check("quay vòng đủ trang: nhân vật không tạo lại", name2 === NAME, `name=${name2}`);
});

check("desktop: 0 pageerror/console error", page.errors.length === 0,
  page.errors.slice(0, 3).join(" | "));
await ctx.close();

// ---------------- Mobile 390px ----------------
await guard("mobile 390px: 4 trang tràn ngang 0 + shop offline mua/bán", async () => {
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await newPage(mctx);
  await mp.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await waitFn(mp, () => Boolean(window.__hangrong), 90000);
  await seedAndReload(mp, `probe-mapgame-${TAG}-mobile-token`);
  const overflow = async (label) => {
    const w = await H(mp, () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
    check(`mobile ${label}: tràn ngang 0`, w <= 391, `scrollWidth=${w}`);
  };
  await overflow("trang chủ menu");
  await shot(mp, "mobile-homepage");
  await clickReal(mp, '#mapgame-nav-menu a[href^="mapgame/home.html"]');
  await waitFn(mp, () => window.__mapgame?.page === "home", 20000);
  await sleep(600);
  await overflow("sảnh home");
  await clickReal(mp, '#mg-nav a[data-nav="shop"]');
  await waitFn(mp, () => window.__mapgame?.page === "shop", 20000);
  await sleep(600);
  await overflow("chợ shop");
  await clickReal(mp, '#mg-nav a[data-nav="battle"]');
  await waitFn(mp, () => window.__mapgame?.page === "battle" && window.__mapgame.state().me, 25000);
  await sleep(800);
  await overflow("battle");
  const controls = await H(mp, () => {
    const vis = (id) => { const r = document.getElementById(id)?.getBoundingClientRect();
      return Boolean(r && r.width > 0 && r.height > 0); };
    return { joy: vis("joystick"), punch: vis("btn-punch"), nav: vis("mg-nav") };
  });
  check("mobile battle: joystick + nút Đấm + nav hiện", controls.joy && controls.punch && controls.nav,
    JSON.stringify(controls));
  await shot(mp, "mobile-battle");

  // Offline: shop vẫn mua/bán vào save local, không âm tiền/kho.
  await mp.goto(`${BASE}/mapgame/shop.html?ws=ws://127.0.0.1:9/ws`, { waitUntil: "domcontentloaded" });
  await waitFn(mp, () => window.__mapgame?.page === "shop", 20000);
  await sleep(1200);
  const off0 = await mgState(mp);
  check("shop offline: trạng thái offline rõ", off0.online === false, `online=${off0.online}`);
  const okBuy = await H(mp, () => window.__mapgame.buyGood("tra-da", 1));
  const off1 = await mgState(mp);
  check("shop offline: mua ×1 trừ hàng + vận chuyển đúng",
    okBuy === true && off0.cash - off1.cash === off0.prices["tra-da"].buy + 15000 &&
    (off1.inventory["tra-da"] ?? 0) === (off0.inventory["tra-da"] ?? 0) + 1,
    `cash ${off0.cash}->${off1.cash}`);
  const okSell = await H(mp, () => window.__mapgame.sellGood("tra-da", 1));
  const off2 = await mgState(mp);
  check("shop offline: bán lại ×1 cộng đúng giá bán",
    okSell === true && off2.cash - off1.cash === off1.prices["tra-da"].sell,
    `cash ${off1.cash}->${off2.cash}`);
  check("mobile: 0 pageerror/console error", mp.errors.length === 0,
    mp.errors.slice(0, 3).join(" | "));
  await mctx.close();
});

await browser.close();
log(`# TỔNG: ${pass} PASS / ${fail} FAIL`);
fs.writeFileSync(path.join(HERE, "probe-mapgame-results.txt"), results.join("\n") + "\n");
process.exit(fail ? 1 : 0);
