/** probe-feature-flags.mjs — tắt tạm chat + giao dịch (2026-12-15).
 * Chạy: node tests/probe-feature-flags.mjs
 * 2 client mobile 390x844 trên Go server tạm (mặc định TẮT):
 * nút chat ẩn + panel ⚙️ hiện Tắt, chat phố/DM bị server chặn (người kia
 * không nhận), giao dịch bị từ chối; bật lại qua panel thì chat gửi/nhận
 * được + mở giao dịch được; tắt lại thì phiên đang dở bị hủy an toàn.
 * Screenshot shots/feature-flags-*.png */
import path from "node:path";
import { ProbeServer, launchBrowser, makeChecker, seedAccountFile, sleep, TAG,
  trackErrors, SHOTS } from "./probe-harness.mjs";

const check = makeChecker("probe-feature-flags");
const server = new ProbeServer("feat");
const errors = [];
let browser;
const tokA = `probe-feat-a-${TAG}-token`, tokB = `probe-feat-b-${TAG}-token`;
const nameA = `FeatA${TAG}`, nameB = `FeatB${TAG}`;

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

// WS thô trong trang: hello + gửi action, chờ reply theo action/type.
async function wsConnect(page, name, token, session) {
  return page.evaluate(async ([n, tok, sess]) => {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    window.__probeWs = ws;
    window.__probeMsgs = [];
    ws.onmessage = (ev) => {
      try { window.__probeMsgs.push(JSON.parse(ev.data)); } catch { /* bỏ */ }
    };
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.send(JSON.stringify({ type: "hello", name: n, char: 1, token: tok,
      session: sess, area: "street-world", level: 30, xp: 0 }));
    for (let i = 0; i < 100; i++) {
      if (window.__probeMsgs.some((m) => m.type === "welcome")) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }, [name, token, session]);
}
async function wsAction(page, msg, matchAction) {
  return page.evaluate(async ([m, act]) => {
    const before = window.__probeMsgs.length;
    window.__probeWs.send(JSON.stringify(m));
    for (let i = 0; i < 200; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const hit = window.__probeMsgs.slice(before).find((x) =>
        act ? (x.action === act) : (x.type === "chatBlocked" || x.type === "chat"));
      if (hit) return hit;
    }
    return null;
  }, [msg, matchAction ?? null]);
}
const chatReceived = (page, text) => page.evaluate((t) =>
  window.__probeMsgs.some((m) => m.type === "chat" && m.text === t), text);

try {
  await server.start((f) => {
    seedAccountFile(f, { token: tokA, name: nameA, level: 30 });
    seedAccountFile(f, { token: tokB, name: nameB, level: 32 });
  });
  // Mặc định server mới: tắt cả hai.
  const health = await (await fetch(`${server.base}/health`)).json();
  check.check("health báo chat_enabled=false trade_enabled=false",
    health.chat_enabled === false && health.trade_enabled === false,
    JSON.stringify({ c: health.chat_enabled, t: health.trade_enabled }));

  browser = await launchBrowser();
  const mk = async (name, tok) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 },
      hasTouch: true, isMobile: true });
    return openStreet(ctx, name, tok);
  };
  const A = await mk(nameA, tokA);
  check.check("A boot + HRFeatures tải trạng thái tắt",
    await waitFn(A, () => window.HRFeatures?.state.loaded &&
      !window.HRFeatures.state.chatEnabled && !window.HRFeatures.state.tradeEnabled));
  const B = await mk(nameB, tokB);
  check.check("B boot street-world", await waitFn(B, () => Boolean(window.__streetWorld?.state)));
  await sleep(3000);

  // UI khi tắt: nút chat ẩn, nút ⚙️ báo Tắt, panel 2 công tắc tắt.
  const uiOff = await A.evaluate(() => {
    const chatBtn = document.getElementById("sw-btn-chat");
    const featBtn = document.getElementById("hr-feat-btn");
    return {
      chatHidden: !chatBtn || getComputedStyle(chatBtn).display === "none",
      featText: featBtn?.textContent ?? "",
      bodyOff: document.body.classList.contains("hr-chat-off") &&
        document.body.classList.contains("hr-trade-off"),
    };
  });
  check.check("nút chat ẩn + body hr-chat-off/hr-trade-off", uiOff.chatHidden && uiOff.bodyOff);
  check.check("nút ⚙️ hiện 'Chat/Giao dịch: Tắt'", uiOff.featText.includes("Tắt"), uiOff.featText);
  const featRect = await A.evaluate(() => {
    const r = document.getElementById("hr-feat-btn").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await A.mouse.click(featRect.x, featRect.y);
  await sleep(600);
  const panelOff = await A.evaluate(() => {
    const panel = document.getElementById("hr-feat-panel");
    if (!panel) return null;
    return [...panel.querySelectorAll(".hr-feat-switch")]
      .map((s) => s.getAttribute("aria-checked"));
  });
  check.check("panel 2 công tắc đều tắt", JSON.stringify(panelOff) === '["false","false"]',
    JSON.stringify(panelOff));
  await A.screenshot({ path: path.join(SHOTS, "feature-flags-off-mobile.png"), timeout: 90000 }).catch((e) => check.log("screenshot off lỗi: " + e.message));

  // 2 client WS thô: chat + giao dịch bị server chặn khi tắt.
  check.check("WS A hello", await wsConnect(A, nameA, tokA, `feat-a-${TAG}`));
  check.check("WS B hello", await wsConnect(B, nameB, tokB, `feat-b-${TAG}`));
  const blocked = await wsAction(A, { type: "chat", text: "chao khi tat" });
  check.check("chat phố bị chặn chat_disabled",
    blocked?.type === "chatBlocked" && blocked?.reason === "chat_disabled",
    JSON.stringify(blocked));
  await sleep(800);
  check.check("B không nhận chat khi tắt", !(await chatReceived(B, "chao khi tat")));
  const dm = await wsAction(A,
    { type: "social", action: "socChatSend", target: nameB, text: "dm khi tat" },
    "socChatSend");
  check.check("DM bị chặn chat_disabled", dm?.ok === false && dm?.reason === "chat_disabled",
    JSON.stringify(dm));
  const trade = await wsAction(A,
    { type: "social", action: "ixTradeRequest", target: nameB }, "ixTradeRequest");
  check.check("giao dịch bị từ chối trade_disabled",
    trade?.ok === false && trade?.reason === "trade_disabled", JSON.stringify(trade));

  // Bật lại qua panel (chat) + HRFeatures.set (giao dịch).
  await A.evaluate(() => document.querySelector("[data-feat='chatEnabled']")?.click());
  check.check("bật chat qua panel", await waitFn(A,
    () => window.HRFeatures.state.chatEnabled === true, null, 15000));
  await A.evaluate(() => window.HRFeatures.set({ tradeEnabled: true }));
  check.check("bật giao dịch", await waitFn(A,
    () => window.HRFeatures.state.tradeEnabled === true, null, 15000));
  await A.evaluate(() => document.getElementById("hr-feat-close")?.click());
  await sleep(500);
  const chatBtnShown = await A.evaluate(() => {
    const b = document.getElementById("sw-btn-chat");
    return !b || getComputedStyle(b).display !== "none";
  });
  check.check("nút chat hiện lại khi bật", chatBtnShown);

  const sent = await wsAction(A, { type: "chat", text: "chao khi bat" });
  check.check("chat gửi được khi bật", sent?.type === "chat", JSON.stringify(sent?.type));
  await sleep(800);
  check.check("B nhận chat khi bật", await chatReceived(B, "chao khi bat"));
  const trade2 = await wsAction(A,
    { type: "social", action: "ixTradeRequest", target: nameB }, "ixTradeRequest");
  check.check("mở giao dịch được khi bật", trade2?.ok === true, JSON.stringify(trade2).slice(0, 200));
  const tradeId = trade2?.tradeId ?? trade2?.trade?.tradeId ?? trade2?.trade?.id ?? "";

  // Tắt lại: phiên đang dở bị hủy an toàn, bước tiếp bị chặn.
  await A.evaluate(() => window.HRFeatures.set({ chatEnabled: false, tradeEnabled: false }));
  check.check("tắt lại cả hai", await waitFn(A,
    () => !window.HRFeatures.state.chatEnabled && !window.HRFeatures.state.tradeEnabled,
    null, 15000));
  const respond = await wsAction(B,
    { type: "social", action: "ixTradeRespond", id: tradeId, accept: true },
    "ixTradeRespond");
  check.check("chấp nhận giao dịch bị chặn khi tắt lại",
    respond?.ok === false && respond?.reason === "trade_disabled", JSON.stringify(respond));
  const st = await wsAction(A,
    { type: "social", action: "ixTradeState", id: tradeId }, "ixTradeState");
  check.check("phiên đang dở đã hủy (trade_disabled)",
    st?.trade?.status === "cancelled" && st?.trade?.reason === "trade_disabled",
    JSON.stringify(st?.trade ?? st).slice(0, 200));
  await A.screenshot({ path: path.join(SHOTS, "feature-flags-off-again-mobile.png"), timeout: 90000 }).catch((e) => check.log("screenshot off-again lỗi: " + e.message));
} finally {
  if (browser) await browser.close().catch(() => {});
  await server.stop().catch(() => {});
}
process.exit(check.finish(errors) ? 1 : 0);
