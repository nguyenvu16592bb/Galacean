/** probe-pet.mjs — thú cưng 1-200 + xe đậu phố + model mới + nút mobile
 * không chồng (RAO HÀNG vs huy hiệu khóa Lv35) trên index.html thật,
 * Go server thật, 2 client thấy thú của nhau, đông 16/32 bot đo FPS.
 * Chạy: node tests/probe-pet.mjs */
import { ProbeServer, launchBrowser, makeChecker, seedAccountFile, shot, sleep, TAG, trackErrors }
  from "./probe-harness.mjs";

const check = makeChecker("probe-pet");
const server = new ProbeServer("pet");
const errors = [];
let browser;
const tokenA = `probe-pet-a-${TAG}-token`;
const tokenB = `probe-pet-b-${TAG}-token`;

async function openGame(ctx, name, token) {
  const page = await ctx.newPage();
  trackErrors(page, errors);
  await page.addInitScript(([n, tok]) => {
    const marker = `hangrong.probe.seeded.${tok}`;
    if (localStorage.getItem(marker)) return;
    localStorage.setItem(marker, "1");
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name: n,
      appearance: { gender: "nu", face: 0, hairStyle: 0, hairColor: [0.22, 0.15, 0.1],
        skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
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
  }, [name, token]);
  await page.goto(`${server.base}/index.html`, { waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
  for (let i = 0; i < 25; i++) {
    const inGame = await page.evaluate(() => {
      const m = document.getElementById("menu");
      if (m && getComputedStyle(m).display === "none") return true;
      window.__hangrong.start(); return false;
    }).catch(() => false);
    if (inGame) break;
    await sleep(800);
  }
  await page.waitForFunction(() => window.__hangrong.state().online, null, { timeout: 90000 });
  return page;
}
const st = (page) => page.evaluate(() => window.__hangrong.state());

try {
  await server.start((dataFile) => {
    seedAccountFile(dataFile, { token: tokenA, name: "Chủ Thú", level: 30 });
    seedAccountFile(dataFile, { token: tokenB, name: "Bạn Thú", level: 30 });
  });
  browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await openGame(ctx, "Chủ Thú", tokenA);
  await sleep(2500);
  let s = await st(page);
  check.check("xe đậu dọc phố hiện ở index", (s.parked?.length ?? 0) >= 6, (s.parked ?? []).join(","));
  check.check("catalog nhân vật ≥45 model", (s.characterModels ?? 0) >= 45, `${s.characterModels} model`);

  // Nút hành động + kinh công không chồng nhau (lỗi RAO HÀNG vs Lv35).
  const overlap = await page.evaluate(() => {
    const els = [...document.querySelectorAll("#actions .act-btn, .qg-btn")]
      .filter((e) => e.getBoundingClientRect().width > 0);
    const bad = [];
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
      const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect();
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 2 && oy > 2) bad.push(`${els[i].id || els[i].textContent}~${els[j].id || els[j].textContent}`);
    }
    const rao = document.getElementById("btn-rao")?.getBoundingClientRect();
    const lock = [...document.querySelectorAll(".qg-btn")].find((e) => e.textContent.includes("Lv35"));
    return { bad, count: els.length, raoText: document.getElementById("btn-rao")?.textContent,
      lockText: lock?.textContent ?? "", raoW: rao?.width ?? 0 };
  });
  check.check("nút mobile không chồng nhau 390px", overlap.bad.length === 0,
    `${overlap.count} nút, chồng: ${overlap.bad.join(" ")}`);
  check.check("huy hiệu khóa Lv35 gọn trong nút kinh công", /Lv35/.test(overlap.lockText), overlap.lockText);
  await shot(page, "pet-street-mobile");

  // Bảng thú cưng: nhận starter, cho ăn, luyện cấp.
  await page.evaluate(() => document.getElementById("btn-pet-pro")?.click());
  await page.waitForFunction(() =>
    document.getElementById("modal-wrap")?.style.display === "flex" &&
    document.querySelector("[data-pet-act=starter]"), null, { timeout: 30000 });
  check.check("bảng thú cưng mở, có nhận khởi đầu", true);
  await shot(page, "pet-panel-mobile");
  await page.evaluate(() => document.querySelector("[data-pet-act=starter]")?.click());
  await page.waitForFunction(() => window.__hangrong.state().myPet, null, { timeout: 30000 });
  s = await st(page);
  check.check("nhận thú khởi đầu, đi theo nhân vật", Boolean(s.myPet), String(s.myPet));
  await page.waitForFunction(() => document.querySelector("[data-pet-act=train]"), null, { timeout: 30000 });
  await page.evaluate(() => document.querySelector("[data-pet-act=train]")?.click());
  await sleep(1500);
  await page.evaluate(() => document.querySelector("[data-pet-act=feed]")?.click());
  await sleep(1500);
  const panelText = await page.evaluate(() => document.getElementById("modal-body")?.textContent ?? "");
  check.check("luyện + cho ăn cập nhật bảng thú", /Lv\d+\/200/.test(panelText), panelText.slice(0, 120));
  await page.evaluate(() => document.querySelector("#modal-btns .btn")?.click());
  await page.evaluate(() => window.__hangrong.movePlayer?.(-2, 2.2));
  await sleep(2000);
  await shot(page, "pet-follow-street");

  // Client 2 thấy thú của client 1 (presence pet).
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page2 = await openGame(ctx2, "Bạn Thú", tokenB);
  await sleep(3000);
  const s2 = await st(page2);
  check.check("người chơi khác thấy thú cưng của mình", (s2.remotePets ?? 0) >= 1,
    `remotePets=${s2.remotePets} remotes=${s2.remotes}`);
  await shot(page2, "pet-remote-mobile");

  // Đông 16 rồi 32 bot WS: FPS + không disconnect trang chính.
  const bots = [];
  const mkBot = (i) => new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "hello", name: `Bot${TAG}-${i}`,
        token: `probe-pet-bot-${TAG}-${i}`, session: `bot-${TAG}-${i}`, char: i % 2,
        area: "street", level: 20, x: -20 + i, z: 2 }));
      resolve(ws);
    };
    ws.onerror = () => resolve(ws);
  });
  for (let i = 0; i < 16; i++) bots.push(await mkBot(i));
  await sleep(4000);
  s = await st(page);
  check.check("đông 16 bot: online + FPS đo được", s.online && (s.fps ?? 0) > 0,
    `fps=${s.fps} remotes=${s.remotes} quality=${s.quality}`);
  for (let i = 16; i < 32; i++) bots.push(await mkBot(i));
  await sleep(4000);
  s = await st(page);
  check.check("đông 32 bot: vẫn online, thú vẫn theo", s.online && Boolean(s.myPet),
    `fps=${s.fps} remotes=${s.remotes} quality=${s.quality} lod=${JSON.stringify(s.lod)}`);
  await shot(page, "pet-crowd32-mobile");
  for (const ws of bots) try { ws.close(); } catch { /* đã đóng */ }
} catch (e) {
  check.check("probe chạy trọn", false, String(e).slice(0, 500));
} finally {
  const fail = check.finish(errors);
  await browser?.close().catch(() => {});
  await server.stop().catch(() => {});
  process.exit(fail ? 1 : 0);
}
