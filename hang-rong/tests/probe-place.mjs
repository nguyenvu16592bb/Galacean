/** probe-place.mjs — 5 trang địa điểm (bệnh viện/đồn/chợ/ngân hàng/
 * công viên) chơi thật như index: boot 3D, NPC, hành động thật trừ/
 * cộng tiền server, 2 client thấy nhau ở công viên, mobile 390px,
 * screenshot từng trang. Chạy: node tests/probe-place.mjs */
import { ProbeServer, launchBrowser, makeChecker, seedAccountFile, shot, sleep, TAG, trackErrors }
  from "./probe-harness.mjs";

const check = makeChecker("probe-place");
const server = new ProbeServer("place");
const errors = [];
let browser;
const tokenA = `probe-place-a-${TAG}-token`;
const tokenB = `probe-place-b-${TAG}-token`;
const PAGES = ["benh-vien", "don-cong-an", "cho", "ngan-hang", "cong-vien"];

async function openPlace(ctx, pageId, name, token) {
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
      reputation: 25, health: 40, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: tok,
    }));
  }, [name, token]);
  await page.goto(`${server.base}/mapgame/${pageId}.html`, { waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__place), null, { timeout: 90000 });
  await page.waitForFunction(() => window.__place.state().online, null, { timeout: 90000 });
  return page;
}
const st = (page) => page.evaluate(() => window.__place.state());

try {
  await server.start((dataFile) => {
    seedAccountFile(dataFile, { token: tokenA, name: "Chủ Phố", level: 30 });
    seedAccountFile(dataFile, { token: tokenB, name: "Bạn Phố", level: 30 });
  });
  browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });

  for (const pageId of PAGES) {
    const page = await openPlace(ctx, pageId, "Chủ Phố", tokenA);
    await sleep(2500);
    const s = await st(page);
    check.check(`${pageId} boot online + NPC + crowd`, s.online && s.npcs >= 4 && s.crowd >= 7,
      `npcs=${s.npcs} crowd=${s.crowd}`);
    const ui = await page.evaluate(() => ({
      topbar: document.getElementById("topbar")?.getBoundingClientRect().height ?? 0,
      chatHidden: document.getElementById("chat-box")?.classList.contains("hidden"),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
    }));
    check.check(`${pageId} topbar gọn + chat ẩn + mobile không tràn`,
      ui.topbar > 0 && ui.topbar <= 46 && ui.chatHidden && !ui.overflow, JSON.stringify(ui));
    await shot(page, `place-${pageId}.png`);
    if (pageId === "benh-vien") {
      const before = (await st(page)).cash;
      const ok = await page.evaluate(() => window.__place.act("heal"));
      await sleep(600);
      const after = (await st(page)).cash;
      check.check("bệnh viện khám hồi máu trừ tiền thật", ok && after === before - 80000,
        `${before} -> ${after}`);
    }
    if (pageId === "ngan-hang") {
      const ok1 = await page.evaluate(() => window.__place.act("deposit"));
      await sleep(600);
      const mid = await st(page);
      const ok2 = await page.evaluate(() => window.__place.act("withdraw"));
      await sleep(600);
      const end = await st(page);
      check.check("ngân hàng gửi/rút tiết kiệm thật",
        ok1 && mid.bank.savings === 500000 && ok2 && end.bank.savings === 0,
        `savings=${mid.bank.savings}->${end.bank.savings}`);
    }
    if (pageId === "cho") {
      const before = (await st(page)).cash;
      const ok = await page.evaluate(() => window.__place.act("wholesale"));
      await sleep(600);
      const after = (await st(page)).cash;
      check.check("chợ mua sỉ trừ tiền thật", ok && after === before - 150000, `${before} -> ${after}`);
    }
    await page.close();
  }

  // 2 client thấy nhau ở công viên.
  const a = await openPlace(ctx, "cong-vien", "Chủ Phố", tokenA);
  const b = await openPlace(ctx, "cong-vien", "Bạn Phố", tokenB);
  await a.evaluate(() => window.__place.moveTo(2, 1.6));
  await b.evaluate(() => window.__place.moveTo(-2, 1.6));
  await sleep(3500);
  const sa = await st(a), sb = await st(b);
  check.check("2 client thấy nhau ở công viên", sa.remotes >= 1 && sb.remotes >= 1,
    `a.remotes=${sa.remotes} b.remotes=${sb.remotes}`);
  await shot(a, "place-cong-vien-2nguoi.png");
  await a.close(); await b.close();
} finally {
  await browser?.close().catch(() => {});
  await server.stop().catch(() => {});
}
process.exit(check.finish(errors) ? 1 : 0);
