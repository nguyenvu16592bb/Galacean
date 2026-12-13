/** probe-vehicle-google.mjs — lỗi user 2026-12-13: nút LÊN XE không hoạt
 * động + khối Đăng nhập Google làm lỗi các nút màn hình chào.
 * Mobile 390px, Go server thật (không GOOGLE_CLIENT_ID như Railway hiện tại):
 * bấm thật mọi nút chào, LÊN XE chưa có xe -> mở mua xe, mua xong lên/xuống xe.
 * Chạy: node tests/probe-vehicle-google.mjs */
import { ProbeServer, launchBrowser, makeChecker, seedAccountFile, shot, sleep, TAG, trackErrors }
  from "./probe-harness.mjs";

const check = makeChecker("probe-vehicle-google");
const server = new ProbeServer("vehgoogle");
const errors = [];
let browser;
const token = `probe-vehgoogle-${TAG}-token`;

try {
  await server.start((dataFile) => seedAccountFile(dataFile, { token, name: "Chủ Xe", level: 30 }));
  browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  trackErrors(page, errors);
  await page.addInitScript((tok) => {
    if (localStorage.getItem("hangrong.probe.vehgoogle")) return;
    localStorage.setItem("hangrong.probe.vehgoogle", "1");
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name: "Chủ Xe",
      appearance: { gender: "nam", face: 0, hairStyle: 0, hairColor: [0.1, 0.1, 0.1],
        skin: [0.98, 0.8, 0.65], shirt: [0.2, 0.5, 0.9], pants: [0.3, 0.3, 0.4] },
      cash: 50000000000, inventory: { "tra-da": 10 }, shelf: ["tra-da"], priceTier: 1,
      stallOpen: true, spread: false, stallSlot: 2, stallTier: 1, decors: [],
      businessType: "Ăn uống vỉa hè", districtId: "khu1", unlockedDistricts: ["khu1"],
      fashionOwned: [], fashionEquipped: {}, level: 30, xp: 0, selectedTitle: "",
      titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
      potential: { str: 0, vit: 0, agi: 0, int: 0, luk: 0 }, bossKills: {}, bossBestMs: {},
      reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: tok,
    }));
  }, token);
  await page.goto(`${server.base}/index.html`, { waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  await page.waitForFunction(() => {
    const l = document.getElementById("loading");
    return !l || getComputedStyle(l).display === "none";
  }, null, { timeout: 90000 });
  await sleep(1500); // chờ /auth/config trả về (chưa bật Google)

  // ---- Màn hình chào: Google gọn, không chữ kỹ thuật, không chặn nút ----
  const welcome = await page.evaluate(() => {
    const box = document.getElementById("google-login-box");
    const title = document.querySelector("#menu .title h1");
    const lang = document.getElementById("lang-toggle");
    const tr = title.getBoundingClientRect(), lr = lang.getBoundingClientRect();
    const overlap = Math.min(tr.right, lr.right) - Math.max(tr.left, lr.left) > 2 &&
      Math.min(tr.bottom, lr.bottom) - Math.max(tr.top, lr.top) > 2;
    const hit = (id) => {
      const el = document.getElementById(id);
      if (!el || getComputedStyle(el).display === "none") return "hidden";
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return top === el || el.contains(top) ? "ok" : `blocked:${top?.id || top?.className || top?.tagName}`;
    };
    return {
      boxText: box?.innerText ?? "", boxH: box?.getBoundingClientRect().height ?? -1,
      titleLangOverlap: overlap,
      hits: { new: hit("btn-new"), cont: hit("btn-continue"), lang: hit("lang-toggle") },
      navHits: [...document.querySelectorAll("#mapgame-nav-menu a")].map((a) => {
        const r = a.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) return "offscreen";
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return top === a || a.contains(top) ? "ok" : `blocked:${top?.id || top?.className || top?.tagName}`;
      }),
    };
  });
  console.log("welcome:", JSON.stringify(welcome));
  check.check("Google chưa bật: không hiện chữ kỹ thuật dài",
    !/GOOGLE_CLIENT_ID|docs\/|server/i.test(welcome.boxText), welcome.boxText.slice(0, 120));
  check.check("khối Google gọn (≤70px) khi chưa bật", welcome.boxH >= 0 && welcome.boxH <= 70, `${welcome.boxH}px`);
  check.check("tiêu đề không bị nút EN đè", !welcome.titleLangOverlap);
  check.check("nút TẠO NHÂN VẬT MỚI không bị chặn", welcome.hits.new === "ok", welcome.hits.new);
  check.check("nút EN không bị chặn", welcome.hits.lang === "ok", welcome.hits.lang);
  check.check("nút sảnh trong màn hình không bị chặn",
    welcome.navHits.filter((h) => h.startsWith("blocked")).length === 0, welcome.navHits.join(","));
  await shot(page, "welcome-google-fix");
  // Toggle Google: mặc định tắt -> bấm bật hiện khối (chưa mở: chữ ngắn)
  // -> bấm tắt thu gọn, nhớ trạng thái; nút khác không bị chặn cả 2 trạng thái.
  const toggle0 = await page.evaluate(() => ({
    label: document.getElementById("google-toggle")?.textContent,
    expanded: document.getElementById("google-toggle")?.getAttribute("aria-expanded"),
  }));
  check.check("toggle Google mặc định tắt", toggle0.expanded === "false", JSON.stringify(toggle0));
  await page.tap("#google-toggle");
  await sleep(1500);
  const toggle1 = await page.evaluate(() => {
    const box = document.getElementById("google-login-box");
    const el = document.getElementById("btn-new");
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { expanded: document.getElementById("google-toggle")?.getAttribute("aria-expanded"),
      boxShown: getComputedStyle(box).display !== "none", boxText: box.innerText,
      newHit: top === el || el.contains(top) ? "ok" : "blocked",
      stored: localStorage.getItem("hangrong.google.toggle.v1") };
  });
  console.log("toggle on:", JSON.stringify(toggle1));
  check.check("bấm toggle bật hiện khối Google, chữ ngắn không kỹ thuật",
    toggle1.expanded === "true" && toggle1.boxShown &&
    !/GOOGLE_CLIENT_ID|docs\//i.test(toggle1.boxText), JSON.stringify(toggle1));
  check.check("bật Google vẫn không chặn nút TẠO NHÂN VẬT", toggle1.newHit === "ok");
  check.check("nhớ trạng thái bật", toggle1.stored === "1");
  await page.tap("#google-toggle");
  await sleep(500);
  const toggle2 = await page.evaluate(() => ({
    expanded: document.getElementById("google-toggle")?.getAttribute("aria-expanded"),
    boxShown: getComputedStyle(document.getElementById("google-login-box")).display !== "none",
    stored: localStorage.getItem("hangrong.google.toggle.v1"),
  }));
  check.check("bấm toggle tắt thu gọn + nhớ trạng thái",
    toggle2.expanded === "false" && !toggle2.boxShown && toggle2.stored === "0",
    JSON.stringify(toggle2));

  // Bấm thật TẠO NHÂN VẬT MỚI -> creator mở
  await page.tap("#btn-new");
  await sleep(800);
  const creatorOpen = await page.evaluate(() =>
    getComputedStyle(document.getElementById("creator")).display !== "none");
  check.check("bấm TẠO NHÂN VẬT MỚI mở creator", creatorOpen);
  // Tải lại rồi bấm thật CHƠI TIẾP vào game (không cần Google)
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  await page.waitForFunction(() => {
    const l = document.getElementById("loading");
    const b = document.getElementById("btn-continue");
    return (!l || getComputedStyle(l).display === "none") &&
      b && getComputedStyle(b).display !== "none";
  }, null, { timeout: 90000 });
  await sleep(1000);
  await page.tap("#btn-continue");
  await sleep(1500);
  const inGame = await page.evaluate(() =>
    getComputedStyle(document.getElementById("menu")).display === "none" &&
    getComputedStyle(document.getElementById("actions")).display !== "none");
  check.check("bấm CHƠI TIẾP vào game ngay không cần Google", inGame);
  await page.waitForFunction(() => window.__hangrong.state().online, null, { timeout: 90000 });
  await sleep(2000);

  // ---- LÊN XE: mở cụm icon phải rồi chạm thật ----
  const collapsed = await page.evaluate(() => document.body.classList.contains("right-collapsed"));
  if (collapsed) { await page.tap("#btn-right-toggle"); await sleep(500); }
  const vehHit = await page.evaluate(() => {
    const el = document.getElementById("btn-vehicle");
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { rect: [r.left, r.top, r.width, r.height].map(Math.round),
      top: top === el || el.contains(top) ? "ok" : `${top?.id || top?.className || top?.tagName}` };
  });
  console.log("btn-vehicle hit:", JSON.stringify(vehHit));
  check.check("nút LÊN XE không bị phần tử khác che", vehHit.top === "ok", vehHit.top);

  // Modal sự kiện ngẫu nhiên có thể chen ngang: đóng trước khi chạm xe
  const strayModal = await page.evaluate(() => {
    const w = document.getElementById("modal-wrap");
    if (getComputedStyle(w).display === "none") return "";
    const t = document.getElementById("modal-title")?.textContent ?? "";
    document.querySelector("#modal-btns button:last-child")?.click();
    return t;
  });
  if (strayModal) { console.log("đóng modal chen ngang:", strayModal); await sleep(600); }
  await page.tap("#btn-vehicle");
  await sleep(2500);
  const afterTap = await page.evaluate(() => ({
    drive: window.__hangrong.state().drive,
    label: document.getElementById("vehicle-label")?.textContent,
    toast: document.getElementById("toast")?.textContent,
    toastShown: getComputedStyle(document.getElementById("toast")).display !== "none",
    modalShown: getComputedStyle(document.getElementById("modal-wrap")).display !== "none",
    modalTitle: document.getElementById("modal-title")?.textContent,
  }));
  console.log("after LÊN XE (chưa có xe):", JSON.stringify(afterTap));
  check.check("chưa có xe: bấm LÊN XE mở mua/thuê xe hoặc báo rõ",
    afterTap.modalShown || (afterTap.toastShown && /xe/i.test(afterTap.toast ?? "")),
    JSON.stringify(afterTap));

  // Mua xe qua nút trong modal nếu có; không thì mua qua server action rồi thử lại.
  let bought = false;
  if (afterTap.modalShown) {
    const buyBtn = page.locator("#modal-btns button", { hasText: /Mua|Thuê/ }).first();
    if (await buyBtn.count()) { await buyBtn.tap(); await sleep(2500); bought = true; }
  }
  const drive1 = await page.evaluate(() => window.__hangrong.state().drive);
  if (!drive1?.mounted) {
    // Chạm LÊN XE lần nữa sau khi mua (hoặc mua trực tiếp nếu modal không có nút)
    if (!bought) {
      const res = await page.evaluate(async () => {
        const r = await window.__hangrong.online.social("vehBuy", { payload: { modelId: "xe-dap" } });
        return r;
      });
      console.log("vehBuy xe-dap:", JSON.stringify(res).slice(0, 300));
    }
    await page.tap("#btn-vehicle");
    await sleep(2500);
  }
  const mounted = await page.evaluate(() => ({
    drive: window.__hangrong.state().drive,
    label: document.getElementById("vehicle-label")?.textContent,
  }));
  console.log("mounted:", JSON.stringify(mounted));
  check.check("lên xe thật (mounted)", mounted.drive?.mounted === true, JSON.stringify(mounted));
  check.check("nhãn đổi XUỐNG XE", mounted.label === "XUỐNG XE", mounted.label);
  await shot(page, "vehicle-mounted-mobile");

  await page.tap("#btn-vehicle");
  await sleep(1500);
  const dismounted = await page.evaluate(() => ({
    drive: window.__hangrong.state().drive,
    label: document.getElementById("vehicle-label")?.textContent,
  }));
  check.check("xuống xe được", !dismounted.drive?.mounted && dismounted.label === "LÊN XE",
    JSON.stringify(dismounted));
} catch (e) {
  check.check("probe chạy trọn", false, String(e).slice(0, 500));
} finally {
  if (browser) await browser.close().catch(() => {});
  await server.stop().catch(() => {});
}
process.exit(check.finish(errors) ? 1 : 0);
