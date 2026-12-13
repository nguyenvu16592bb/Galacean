/** probe-touch-controls.mjs — lỗi user 2026-12-13: chạm joystick di
 * chuyển lỗi + bấm nút khác không được. Kiểm cảm ứng THẬT (CDP touch,
 * đa chạm) mobile 390 trên index + street-world + city-pro: kéo
 * joystick nhân vật đi, nhả tay dừng, giữ joystick vẫn chạm được
 * menu/chat/BÁN bằng ngón thứ hai, lớp phủ tutorial/banner không
 * nuốt chạm (elementFromPoint). Chạy: node tests/probe-touch-controls.mjs */
import path from "node:path";
import { ProbeServer, launchBrowser, makeChecker, seedAccountFile, sleep,
  TAG, trackErrors, SHOTS } from "./probe-harness.mjs";

const check = makeChecker("probe-touch-controls");
const server = new ProbeServer("touch");
const errors = [];
let browser;
const tok = `probe-touch-${TAG}-token`;
const name = `Touch${TAG}`;

const waitFn = (page, fn, timeout = 60000) =>
  page.waitForFunction(fn, null, { timeout }).then(() => true).catch(() => false);

function seed(page) {
  return page.addInitScript(([n, t]) => {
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
      potential: { str: 0, vit: 0, ai: 0, agi: 0, int: 0, luk: 0 }, bossKills: {}, bossBestMs: {},
      reputation: 50, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: t,
    }));
  }, [name, tok]);
}

const center = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2,
    w: r.width, h: r.height };
}, sel);

const hitId = (page, x, y) => page.evaluate(([px, py]) => {
  const el = document.elementFromPoint(px, py);
  return el ? (el.closest("[id]")?.id || el.id || el.className || el.outerHTML.slice(0, 120)) : "none";
}, [x, y]);

const cdpByPage = new WeakMap();
async function touch(page, type, points) {
  let cdp = cdpByPage.get(page);
  if (!cdp) { cdp = await page.context().newCDPSession(page); cdpByPage.set(page, cdp); }
  await cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i })),
  });
}

async function dragJoystick(page, sel, getPos, label) {
  const c = await center(page, sel);
  check.check(`${label}: joystick hiện`, Boolean(c && c.w > 40), JSON.stringify(c));
  if (!c) return null;
  const hit = await hitId(page, c.x, c.y);
  check.check(`${label}: tâm joystick không bị lớp phủ nuốt chạm`,
    String(hit).includes(sel.slice(1)), `hit=${hit}`);
  const before = await getPos(page);
  // Chạm lệch phải + giữ (không cần move thêm mới ăn), rồi kéo lên.
  await touch(page, "touchStart", [{ x: c.x + 34, y: c.y, id: 1 }]);
  await sleep(900);
  await touch(page, "touchMove", [{ x: c.x + 34, y: c.y - 20, id: 1 }]);
  await sleep(900);
  const during = await getPos(page);
  const moved = Math.hypot(during.x - before.x, during.z - before.z);
  check.check(`${label}: kéo joystick nhân vật di chuyển`, moved > 0.25,
    `moved=${moved.toFixed(2)}m`);
  return { c, before, during };
}

try {
  await server.start((f) => seedAccountFile(f, { token: tok, name, level: 30 }));
  browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 },
    hasTouch: true, isMobile: true });

  // ---------- street-world ----------
  const sw = await ctx.newPage();
  trackErrors(sw, errors);
  await seed(sw);
  await sw.goto(`${server.base}/mapgame/street-world.html`,
    { waitUntil: "commit", timeout: 120000 });
  check.check("street-world boot", await waitFn(sw, () => Boolean(window.__streetWorld?.state)));
  await sleep(2500); // tutorial tự mở nếu có
  const swPos = (p) => p.evaluate(() => {
    const s = window.__streetWorld.state(); return { x: s.x, z: s.z };
  });
  const swDrag = await dragJoystick(sw, "#sw-joystick", swPos, "street-world");
  if (swDrag) {
    // Giữ joystick (ngón 1) + chạm Menu (ngón 2): nút phải ăn.
    const menu = await center(sw, "#sw-btn-toggle");
    await sw.evaluate(() => { window.__ev = [];
      for (const ty of ["pointerdown","pointerup","touchstart","touchend","click"])
        document.addEventListener(ty, (e) => window.__ev.push(
          `${ty}:${e.pointerId ?? ""}:${e.isPrimary}:${e.target.id || e.target.className}<${e.target.parentElement?.id || e.target.parentElement?.className}<${e.target.closest("button")?.id || "-"}`), true); });
    const iconsBefore = await sw.evaluate(() =>
      document.querySelector("#sw-icons")?.classList.contains("collapsed"));
    await touch(sw, "touchStart", [
      { x: swDrag.c.x + 34, y: swDrag.c.y - 20, id: 1 },
      { x: menu.x, y: menu.y, id: 2 }]);
    await sleep(250);
    await touch(sw, "touchEnd", [{ x: menu.x, y: menu.y, id: 2 }]);
    await sleep(300);
    await touch(sw, "touchEnd", [{ x: swDrag.c.x + 34, y: swDrag.c.y - 20, id: 1 }]);
    await sleep(600);
    const iconsAfter = await sw.evaluate(() =>
      document.querySelector("#sw-icons")?.classList.contains("collapsed"));
    check.check("street-world: giữ joystick vẫn bấm được Menu (đa chạm)",
      iconsBefore !== iconsAfter,
      `${iconsBefore}->${iconsAfter} ev=${JSON.stringify(await sw.evaluate(() => window.__ev.slice(-14)))}`);
    // Nhả joystick: nhân vật dừng (không trôi tiếp).
    const p1 = await swPos(sw);
    await sleep(1200);
    const p2 = await swPos(sw);
    check.check("street-world: nhả joystick nhân vật dừng",
      Math.hypot(p2.x - p1.x, p2.z - p1.z) < 0.35,
      `drift=${Math.hypot(p2.x - p1.x, p2.z - p1.z).toFixed(2)}m`);
  }
  await sw.screenshot({ path: path.join(SHOTS, "touch-street-world.png") });
  await sw.close();

  // ---------- city-pro ----------
  const cp = await ctx.newPage();
  trackErrors(cp, errors);
  await seed(cp);
  await cp.goto(`${server.base}/mapgame/city-pro.html`,
    { waitUntil: "commit", timeout: 120000 });
  check.check("city-pro boot", await waitFn(cp, () => Boolean(window.__cityPro?.state)));
  await sleep(2500);
  const cpPos = (p) => p.evaluate(() => window.__cityPro.state().pos);
  const cpDrag = await dragJoystick(cp, "#cp-joystick", cpPos, "city-pro");
  if (cpDrag) {
    const ban = await center(cp, "#cp-btn-ban");
    const hitBan = await hitId(cp, ban.x, ban.y);
    check.check("city-pro: nút BÁN không bị lớp phủ nuốt chạm",
      String(hitBan).includes("cp-btn-ban"), `hit=${hitBan}`);
    await touch(cp, "touchEnd", [{ x: cpDrag.c.x + 34, y: cpDrag.c.y - 20, id: 1 }]);
    await sleep(500);
    const p1 = await cpPos(cp);
    await sleep(1000);
    const p2 = await cpPos(cp);
    check.check("city-pro: nhả joystick nhân vật dừng",
      Math.hypot(p2.x - p1.x, p2.z - p1.z) < 0.35,
      `drift=${Math.hypot(p2.x - p1.x, p2.z - p1.z).toFixed(2)}m`);
    // Chạm nút Menu thật.
    const before = await cp.evaluate(() =>
      document.querySelector("#cp-icons")?.classList.contains("collapsed"));
    await cp.tap("#cp-btn-toggle");
    await sleep(500);
    const after = await cp.evaluate(() =>
      document.querySelector("#cp-icons")?.classList.contains("collapsed"));
    check.check("city-pro: chạm nút Menu ăn", before !== after, `${before}->${after}`);
  }
  await cp.screenshot({ path: path.join(SHOTS, "touch-city-pro.png") });
  await cp.close();

  // ---------- index ----------
  const ix = await ctx.newPage();
  trackErrors(ix, errors);
  await seed(ix);
  await ix.goto(`${server.base}/index.html`, { waitUntil: "commit", timeout: 120000 });
  const cont = await waitFn(ix, () => {
    const b = document.querySelector("#btn-continue");
    return b && !b.classList.contains("hidden");
  }, 60000);
  check.check("index: nút CHƠI TIẾP hiện", cont);
  if (cont) await ix.tap("#btn-continue");
  const inGame = await waitFn(ix, () => {
    const j = document.querySelector("#joystick");
    return window.__hangrong?.game?.started && j && !j.classList.contains("hidden");
  }, 90000);
  check.check("index: vào game, joystick hiện", inGame);
  await sleep(2500); // tutorial tự mở nếu có
  const ixPos = (p) => p.evaluate(() => {
    const g = window.__hangrong.game;
    return { x: g.playerPos.x, z: g.playerPos.z };
  });
  if (inGame) {
    const ixDrag = await dragJoystick(ix, "#joystick", ixPos, "index");
    if (ixDrag) {
      const sell = await center(ix, "#btn-sell");
      const hitSell = await hitId(ix, sell.x, sell.y);
      check.check("index: nút BÁN không bị lớp phủ nuốt chạm",
        /btn-sell|sell-label/.test(String(hitSell)), `hit=${hitSell}`);
      // Giữ joystick + chạm ☰ menu bằng ngón 2.
      const menu = await center(ix, "#hud-toggle");
      await ix.evaluate(() => { window.__ev = [];
        for (const ty of ["pointerdown","pointerup","touchstart","touchend","click"])
          document.addEventListener(ty, (e) => window.__ev.push(
            `${ty}:${e.pointerId ?? ""}:${e.isPrimary}:${e.target.id || e.target.className}<${e.target.parentElement?.id || e.target.parentElement?.className}<${e.target.closest("button")?.id || "-"}`), true); });
      await touch(ix, "touchStart", [
        { x: ixDrag.c.x + 34, y: ixDrag.c.y - 20, id: 1 },
        { x: menu.x, y: menu.y, id: 2 }]);
      await sleep(250);
      await touch(ix, "touchEnd", [{ x: menu.x, y: menu.y, id: 2 }]);
      await sleep(300);
      await touch(ix, "touchEnd", [{ x: ixDrag.c.x + 34, y: ixDrag.c.y - 20, id: 1 }]);
      await sleep(700);
      const menuOpen = await ix.evaluate(() =>
        document.querySelector("#hud")?.classList.contains("hud-expanded"));
      check.check("index: giữ joystick vẫn bấm được ☰ menu (đa chạm)", menuOpen,
        `ev=${JSON.stringify(await ix.evaluate(() => window.__ev.slice(-14)))}`);
      await ix.tap("#hud-toggle");
      await sleep(400);
      const p1 = await ixPos(ix);
      await sleep(1100);
      const p2 = await ixPos(ix);
      check.check("index: nhả joystick nhân vật dừng",
        Math.hypot(p2.x - p1.x, p2.z - p1.z) < 0.4,
        `drift=${Math.hypot(p2.x - p1.x, p2.z - p1.z).toFixed(2)}m`);
      // Chạm chat toggle thật.
      const chatVisible = await ix.evaluate(() => {
        const t = document.querySelector("#chat-toggle");
        return t && getComputedStyle(t).display !== "none";
      });
      if (chatVisible) {
        const chatC = await center(ix, "#chat-toggle");
        await ix.touchscreen.tap(chatC.x, chatC.y);
        await sleep(500);
        const chatOpen = await ix.evaluate(() =>
          !document.querySelector("#chat-box")?.classList.contains("hidden"));
        check.check("index: chạm nút chat mở khung chat", chatOpen);
      } else {
        check.check("index: chạm nút chat mở khung chat", false, "chat-toggle ẩn");
      }
    }
  }
  await ix.screenshot({ path: path.join(SHOTS, "touch-index.png") });
  await ix.close();
  await ctx.close();
} catch (e) {
  check.check("probe chạy hết", false, String(e).slice(0, 500));
} finally {
  await browser?.close().catch(() => {});
  await server.stop().catch(() => {});
}
process.exit(check.finish(errors) ? 1 : 0);
