/** probe-tutorial-overlap.mjs — nút/bảng tân thủ không đè nút/bảng khác.
 * Lỗi user báo 2026-12-13: nút 🎓 nổi đè góc bảng Tổng kết ngày,
 * bảng tân thủ chồng bảng tổng kết.
 * Chạy: node tests/probe-tutorial-overlap.mjs
 * Kiểm street-world mobile 390 + desktop 1366: không còn nút 🎓 nổi,
 * thẻ tân thủ không chồng topbar/BÁN/joystick, mở panel khác thì thẻ
 * xếp hàng ẩn, đóng panel thẻ hiện lại, mở menu tân thủ từ cụm icon
 * Menu -> 🎓 Tân thủ, đóng bằng ✕. Screenshot shots/tutorial-overlap-*.png */
import path from "node:path";
import { ProbeServer, launchBrowser, makeChecker, seedAccountFile, sleep, TAG,
  trackErrors, SHOTS } from "./probe-harness.mjs";

const check = makeChecker("probe-tutorial-overlap");
const server = new ProbeServer("tutovl");
const errors = [];
let browser;
const tok = `probe-tutovl-${TAG}-token`;
const name = `TutOvl${TAG}`;

const waitFn = (page, fn, timeout = 60000) =>
  page.waitForFunction(fn, null, { timeout }).then(() => true).catch(() => false);

// Rect thẻ tân thủ + các nút không được đè; trả danh sách cặp chồng nhau.
const overlaps = (page) => page.evaluate(() => {
  const card = document.querySelector(".hr-tut-card");
  if (!card || getComputedStyle(card).display === "none") return ["card-hidden"];
  const c = card.getBoundingClientRect();
  const bad = [];
  if (c.left < 0 || c.right > innerWidth || c.top < 0 || c.bottom > innerHeight) {
    bad.push(`card-out-of-viewport ${JSON.stringify([c.left, c.top, c.right, c.bottom])}`);
  }
  for (const sel of ["#sw-topbar", "#sw-btn-ban", "#sw-btn-toggle",
                     "#sw-joystick", "#sw-actions"]) {
    const el = document.querySelector(sel);
    if (!el || getComputedStyle(el).display === "none") continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const hit = r.left < c.right - 2 && r.right > c.left + 2 &&
      r.top < c.bottom - 2 && r.bottom > c.top + 2;
    if (hit) bad.push(sel);
  }
  return bad;
});

async function openStreet(ctx) {
  const page = await ctx.newPage();
  trackErrors(page, errors);
  await page.addInitScript(([n, t]) => {
    const marker = `hangrong.probe.seeded.${t}`;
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
      history: [], soundOn: false, token: t,
    }));
  }, [name, tok]);
  await page.goto(`${server.base}/mapgame/street-world.html`,
    { waitUntil: "commit", timeout: 120000 });
  return page;
}

try {
  await server.start((f) => seedAccountFile(f, { token: tok, name, level: 30 }));
  browser = await launchBrowser();

  // ---------- Mobile 390 ----------
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 },
    hasTouch: true, isMobile: true });
  const page = await openStreet(ctx);
  check.check("boot street-world mobile",
    await waitFn(page, () => Boolean(window.__streetWorld?.state)));
  const tutOpen = await waitFn(page, () => {
    const c = document.querySelector(".hr-tut-card");
    return c && getComputedStyle(c).display !== "none" &&
      c.textContent.includes("Bước 1/8");
  }, 30000);
  check.check("thẻ tân thủ tự mở bước 1/8", tutOpen);
  check.check("không còn nút 🎓 nổi đè bảng",
    await page.evaluate(() => !document.querySelector(".hr-tut-help")));
  const bad1 = await overlaps(page);
  check.check("thẻ không chồng topbar/BÁN/Menu/joystick/action bar (390px)",
    bad1.length === 0, bad1.join(","));
  await page.screenshot({ path: path.join(SHOTS, "tutorial-overlap-mobile.png") });

  // Mở panel bản đồ trong lúc thẻ đang hiện -> thẻ xếp hàng ẩn.
  await page.evaluate(() => document.querySelector("#sw-act-map")?.click());
  const queued = await waitFn(page, () => {
    const panel = document.querySelector("#sw-panel");
    const card = document.querySelector(".hr-tut-card");
    return panel && !panel.classList.contains("hidden") &&
      (!card || getComputedStyle(card).display === "none");
  }, 15000);
  check.check("mở panel khác: thẻ tân thủ xếp hàng ẩn, không chồng bảng", queued);
  await page.screenshot({ path: path.join(SHOTS, "tutorial-overlap-queued.png") });
  // Đóng panel -> thẻ hiện lại.
  await page.evaluate(() => document.querySelector("#sw-panel-close")?.click());
  const back = await waitFn(page, () => {
    const card = document.querySelector(".hr-tut-card");
    return card && getComputedStyle(card).display !== "none" &&
      card.textContent.includes("Bước 1/8");
  }, 15000);
  check.check("đóng panel: thẻ tân thủ hiện lại đúng bước", back);

  // Bỏ qua hết, mở lại từ cụm icon Menu -> 🎓 Tân thủ (bấm thật).
  await page.evaluate(() => document.querySelector('[data-tut="skip-all"]')?.click());
  await sleep(600);
  await page.tap("#sw-btn-toggle");
  await sleep(500);
  await page.tap("#sw-btn-tutorial");
  const menuOpen = await waitFn(page, () => {
    const c = document.querySelector(".hr-tut-card");
    return c && getComputedStyle(c).display !== "none" &&
      c.textContent.includes("Hướng dẫn tân thủ");
  }, 15000);
  check.check("Menu -> 🎓 Tân thủ mở menu 8 bước", menuOpen);
  const bad2 = await overlaps(page);
  check.check("menu tân thủ không chồng nút khác (390px)", bad2.length === 0,
    bad2.join(","));
  await page.screenshot({ path: path.join(SHOTS, "tutorial-overlap-menu.png") });
  // Cuộn trong bảng + đóng bằng ✕.
  const scrollable = await page.evaluate(() => {
    const c = document.querySelector(".hr-tut-card");
    c.scrollTop = 9999;
    return c.scrollHeight >= c.clientHeight;
  });
  check.check("bảng tân thủ cuộn trong bảng", scrollable);
  await page.evaluate(() => document.querySelector('[data-tut="close"]')?.click());
  await sleep(400);
  check.check("nút ✕ đóng bảng tân thủ", await page.evaluate(() =>
    !document.querySelector(".hr-tut-card")));
  await ctx.close();

  // ---------- Desktop 1366 ----------
  const dctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const dpage = await openStreet(dctx);
  check.check("boot street-world desktop",
    await waitFn(dpage, () => Boolean(window.__streetWorld?.state)));
  await sleep(6000); // chờ module tutorial nạp động
  check.check("desktop: không nút 🎓 nổi",
    await dpage.evaluate(() => !document.querySelector(".hr-tut-help")));
  await dpage.evaluate(() => {
    document.querySelector("#sw-btn-toggle")?.click();
  });
  await sleep(500);
  for (let i = 0; i < 6; i++) {
    await dpage.evaluate(() => document.querySelector("#sw-btn-tutorial")?.click());
    const opened = await waitFn(dpage, () => {
      const c = document.querySelector(".hr-tut-card");
      return c && getComputedStyle(c).display !== "none" &&
        c.textContent.includes("Hướng dẫn tân thủ");
    }, 4000);
    if (opened) break;
    await sleep(1500);
  }
  const dOpen = await waitFn(dpage, () => {
    const c = document.querySelector(".hr-tut-card");
    return c && getComputedStyle(c).display !== "none" &&
      c.textContent.includes("Hướng dẫn tân thủ");
  }, 15000);
  check.check("desktop: Menu -> 🎓 mở menu tân thủ", dOpen);
  const bad3 = await overlaps(dpage);
  check.check("desktop: bảng không chồng nút khác, trong viewport",
    bad3.length === 0, bad3.join(","));
  await dpage.screenshot({ path: path.join(SHOTS, "tutorial-overlap-desktop.png") });
  await dctx.close();
} catch (e) {
  check.check("probe không exception", false, String(e).slice(0, 400));
} finally {
  const fails = check.finish(errors);
  await browser?.close().catch(() => {});
  await server.stop?.().catch(() => {});
  process.exit(fails ? 1 : 0);
}
