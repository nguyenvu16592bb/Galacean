/** probe-nav-tutorial.mjs — mũi tên điều hướng + người chơi gần + tân thủ.
 * Chạy: node tests/probe-nav-tutorial.mjs
 * 2 client mobile 390x844 trên Go server tạm: tutorial tự mở bước 1,
 * đi thật qua bước, bỏ qua hết, xem lại menu; nav picker hiện người kia
 * (tên/cấp/khu/mét), bấm tên bám theo, khoảng cách giảm khi tiến lại gần,
 * đích địa điểm nhãn mét giảm + tới nơi ẩn. Screenshot shots/nav-tutorial-*.png */
import path from "node:path";
import { ProbeServer, launchBrowser, makeChecker, seedAccountFile, sleep, TAG,
  trackErrors, SHOTS } from "./probe-harness.mjs";

const check = makeChecker("probe-nav-tutorial");
const server = new ProbeServer("navtut");
const errors = [];
let browser;
const tokA = `probe-nt-a-${TAG}-token`, tokB = `probe-nt-b-${TAG}-token`;
const nameA = `NavTutA${TAG}`, nameB = `NavTutB${TAG}`;

async function openStreet(ctx, name, token) {
  const page = await ctx.newPage();
  trackErrors(page, errors);
  await page.addInitScript(([n, tok]) => {
    const marker = `hangrong.probe.seeded.${tok}`;
    if (localStorage.getItem(marker)) return;
    localStorage.setItem(marker, "1");
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name: n,
      appearance: { gender: "nam", face: 0, hairStyle: 2, hairColor: [0.2, 0.15, 0.1],
        skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
      cash: 50000000, inventory: { "tra-da": 50 }, shelf: ["tra-da"], priceTier: 1,
      stallOpen: true, spread: false, stallSlot: 2, stallTier: 1, decors: [],
      businessType: "Ăn uống vỉa hè", districtId: "khu1", unlockedDistricts: ["khu1"],
      fashionOwned: [], fashionEquipped: {}, level: 30, xp: 0, selectedTitle: "",
      titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
      potential: { str: 0, vit: 0, agi: 0, int: 0, luk: 0 }, bossKills: {}, bossBestMs: {},
      reputation: 50, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: tok,
    }));
  }, [name, token]);
  await page.goto(`${server.base}/mapgame/street-world.html`,
    { waitUntil: "commit", timeout: 120000 });
  return page;
}
const waitFn = (page, fn, arg, timeout = 60000) =>
  page.waitForFunction(fn, arg ?? null, { timeout }).then(() => true).catch(() => false);
const state = (page) => page.evaluate(() => window.__streetWorld?.state?.() ?? null);
const navLabel = (page) => page.evaluate(() => {
  const el = document.querySelector(".hr-nav-label");
  return el && getComputedStyle(el).display !== "none" ? el.textContent.trim() : null;
});
const parseMeters = (label) => {
  const m = /còn\s*([\d.,]+)\s*m/.exec(label ?? "");
  return m ? Number(m[1].replace(",", ".")) : null;
};

try {
  await server.start((f) => {
    seedAccountFile(f, { token: tokA, name: nameA, level: 30 });
    seedAccountFile(f, { token: tokB, name: nameB, level: 32 });
  });
  browser = await launchBrowser();
  const mk = async (name, tok) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 },
      hasTouch: true, isMobile: true });
    return openStreet(ctx, name, tok);
  };
  const A = await mk(nameA, tokA);
  check.check("A boot street-world", await waitFn(A, () => Boolean(window.__streetWorld?.state)));
  const B = await mk(nameB, tokB);
  check.check("B boot street-world", await waitFn(B, () => Boolean(window.__streetWorld?.state)));
  await sleep(4000);

  // ---- Tutorial tự mở + đi thật qua bước 1 ----
  const tutOpen = await waitFn(A, () =>
    document.querySelector(".hr-tut-card")?.textContent.includes("Bước 1/8"), null, 30000);
  check.check("tutorial tự mở bước 1/8 trên street-world", tutOpen);
  await A.screenshot({ path: path.join(SHOTS, "nav-tutorial-step1.png") });
  const sA0 = await state(A);
  await A.evaluate(([x, z]) => window.__streetWorld.moveTo(x, z), [sA0.x + 14, sA0.z]);
  const step2 = await waitFn(A, () =>
    document.querySelector(".hr-tut-card")?.textContent.includes("Bước 2/8"), null, 45000);
  check.check("đi thật >3m qua bước 1 -> bước 2", step2,
    `pos ${sA0.x},${sA0.z} -> ${JSON.stringify(await state(A).then((s) => [s?.x, s?.z]))}`);
  // Bỏ qua hết rồi xem lại menu
  await A.evaluate(() => document.querySelector('[data-tut="skip-all"]')?.click());
  await sleep(800);
  const cardGone = await A.evaluate(() =>
    !document.querySelector(".hr-tut-card") ||
    getComputedStyle(document.querySelector(".hr-tut-card")).display === "none" ||
    !document.querySelector(".hr-tut-card").textContent.includes("Bước"));
  check.check("bỏ qua hết đóng thẻ tutorial", cardGone);
  // Nút 🎓 nằm trong cụm icon Menu (không còn nút nổi đè bảng).
  await A.evaluate(() => document.querySelector("#sw-btn-toggle")?.click());
  await sleep(500);
  await A.evaluate(() => document.querySelector("#sw-btn-tutorial")?.click());
  await waitFn(A, () =>
    document.querySelector(".hr-tut-card")?.textContent.includes("Hướng dẫn tân thủ"), null, 15000);
  const menuText = await A.evaluate(() =>
    document.querySelector(".hr-tut-card")?.textContent ?? "");
  check.check("Menu -> 🎓 xem lại menu 8 bước", /Tân thủ/.test(menuText) && menuText.length > 80,
    menuText.slice(0, 120));
  await A.screenshot({ path: path.join(SHOTS, "nav-tutorial-menu.png") });
  await A.evaluate(() => document.querySelector('[data-tut="close"]')?.click());
  // B cũng bỏ qua tutorial để không che picker
  await B.evaluate(() => document.querySelector('[data-tut="skip-all"]')?.click());
  await sleep(500);

  // ---- Nav picker: người chơi gần ----
  const bothOnline = await waitFn(A, () =>
    (window.__streetWorld.state().navPlayers ?? 0) >= 1, null, 45000);
  check.check("A thấy B trong danh sách người chơi nav", bothOnline,
    `navPlayers=${(await state(A))?.navPlayers}`);
  await A.evaluate(() => window.__streetWorld.openNavPicker());
  await sleep(1200);
  const pickerText = await A.evaluate(() =>
    document.querySelector(".hr-nav-picker")?.textContent ?? "");
  check.check("picker hiện người chơi gần tên/cấp/khu/mét",
    pickerText.includes(nameB) && /Lv/.test(pickerText) && /m/.test(pickerText),
    pickerText.replace(/\s+/g, " ").slice(0, 220));
  await A.screenshot({ path: path.join(SHOTS, "nav-tutorial-picker.png") });
  // Bấm hàng người chơi B
  const clicked = await A.evaluate((n) => {
    const rows = [...document.querySelectorAll(".hr-nav-picker button, .hr-nav-picker [role=button], .hr-nav-picker li, .hr-nav-picker div")];
    const row = rows.filter((el) => el.textContent.includes(n))
      .sort((a, b) => a.textContent.length - b.textContent.length)[0];
    if (!row) return false;
    (row.closest("button") ?? row).click();
    return true;
  }, nameB);
  check.check("bấm tên người chơi đặt đích bám theo", clicked);
  await sleep(1500);
  const label1 = await navLabel(A);
  const d1 = parseMeters(label1);
  check.check("nhãn mũi tên hiện còn X m tới người chơi", d1 !== null, label1 ?? "không nhãn");
  // B tiến lại gần A
  const sA = await state(A);
  await B.evaluate(([x, z]) => window.__streetWorld.moveTo(x, z), [sA.x + 4, sA.z]);
  let d2 = null, label2 = null;
  for (let i = 0; i < 20; i++) {
    await sleep(2000);
    label2 = await navLabel(A);
    d2 = parseMeters(label2);
    if (d2 !== null && d1 !== null && d2 < d1) break;
  }
  check.check("khoảng cách giảm khi người kia tiến lại gần",
    d1 !== null && d2 !== null && d2 < d1, `${d1}m -> ${d2}m (${label2})`);
  await A.screenshot({ path: path.join(SHOTS, "nav-tutorial-player.png") });

  // ---- Đích địa điểm: khoảng cách giảm ----
  await A.evaluate(() => {
    const nav = window.__streetWorld.nav();
    const s = window.__streetWorld.state();
    const dest = nav.getDestinations().filter((d) => d.kind === "district")
      .sort((a, b) => Math.hypot(b.x - s.x, b.z - s.z) - Math.hypot(a.x - s.x, a.z - s.z))[0];
    nav.setTarget(dest, { source: "picker" });
  });
  await sleep(1200);
  const dl1 = parseMeters(await navLabel(A));
  await sleep(6000);
  const dl2 = parseMeters(await navLabel(A));
  check.check("đích địa điểm nhãn mét giảm khi đi tới",
    dl1 !== null && (dl2 === null || dl2 < dl1), `${dl1}m -> ${dl2}m`);
} catch (e) {
  check.check("probe không exception", false, String(e).slice(0, 400));
} finally {
  const fails = check.finish(errors);
  await browser?.close().catch(() => {});
  await server.stop?.().catch(() => {});
  process.exit(fails ? 1 : 0);
}
