/**
 * probe-interact.mjs — Player Interaction Pro client, 2 người chơi thật:
 * click/chuột phải nhân vật ở index + khu phố, bảng tương tác, emote, quà,
 * kết bạn qua popup, giao dịch trực tiếp 2 cột tới chốt, privacy chặn
 * giao dịch, mobile 390px, offline không giả lập.
 * Chạy: node tests/probe-interact.mjs
 */
import {
  ProbeServer, launchBrowser, makeChecker, seedAccountFile, sleep,
  trackErrors, waitFn, shot, H, TAG,
} from "./probe-harness.mjs";

const ck = makeChecker("probe-interact");
const errors = [];
const nameA = `IxA${TAG}`, nameB = `IxB${TAG}`;
const tokA = `tok-ix-a-${TAG}`, tokB = `tok-ix-b-${TAG}`;

const server = new ProbeServer("ix");
await server.start((dataFile) => {
  seedAccountFile(dataFile, { token: tokA, name: nameA, level: 30 });
  seedAccountFile(dataFile, { token: tokB, name: nameB, level: 25 });
});
const browser = await launchBrowser();

async function seedIndex(ctx, name, token, viewport = { width: 1280, height: 800 }) {
  const page = await ctx.newPage();
  await page.setViewportSize(viewport);
  trackErrors(page, errors);
  await page.addInitScript(([n, tok]) => {
    const marker = `hangrong.probe.seeded.${tok}`;
    if (localStorage.getItem(marker)) return;
    localStorage.setItem(marker, "1");
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name: n,
      appearance: { gender: "nam", face: 0, hairStyle: 2, hairColor: [0.2, 0.15, 0.1],
        skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
      cash: 500000, inventory: { "tra-da": 50, "banh-mi": 30 }, shelf: ["tra-da"], priceTier: 1,
      stallOpen: true, spread: false, stallSlot: -1, stallTier: 0, decors: [],
      businessType: "Ăn uống vỉa hè", districtId: "khu1", unlockedDistricts: ["khu1"],
      fashionOwned: [], fashionEquipped: {}, level: 30, xp: 0, selectedTitle: "",
      titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
      potential: { str: 0, vit: 0, agi: 0, int: 0, luk: 0 }, bossKills: {}, bossBestMs: {},
      reputation: 100, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: tok,
    }));
  }, [name, token]);
  const ws = `ws://127.0.0.1:${server.port}/ws`;
  await page.goto(`${server.base}/index.html?ws=${encodeURIComponent(ws)}`,
    { waitUntil: "commit", timeout: 120000 });
  page.setDefaultTimeout(15000);
  await waitFn(page, () => Boolean(window.__hangrong), 120000);
  // Bấm CHƠI TIẾP như người thật (start() sớm bị showMenu sau boot che lại).
  await waitFn(page, () => document.querySelector("#menu")?.style.display === "flex"
    && !document.querySelector("#btn-continue")?.classList.contains("hidden"), 60000);
  await H(page, () => document.querySelector("#btn-continue").click());
  const online = await waitFn(page, () => window.__hangrong.state().online, 60000);
  return { page, online };
}
const state = (page) => H(page, () => window.__hangrong.state());
async function setVal(page, selector, value) {
  await H(page, ([sel, v]) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`không thấy ${sel}`);
    el.focus();
    el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, [selector, String(value)]);
  await sleep(150);
}
async function ixClick(page, selector) {
  const found = await H(page, (sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    el.click();
    return true;
  }, selector);
  if (!found) throw new Error(`không thấy ${selector}`);
  await sleep(200);
}
const ixState = (page) => H(page, () => window.__hangrong.interactState());
async function clickRemote(page, name, button = "left") {
  const pos = await H(page, (n) => window.__hangrong.remoteScreen(n), name);
  if (!pos) return null;
  await page.mouse.click(pos.x, pos.y, { button });
  return pos;
}

try {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const { page: pageA, online: onA } = await seedIndex(ctxA, nameA, tokA);
  const { page: pageB, online: onB } = await seedIndex(ctxB, nameB, tokB);
  ck.check("2 người chơi online index", onA && onB);
  const seenA = await waitFn(pageA, () => window.__hangrong.state().renderedRemotes >= 1, 30000);
  const seenB = await waitFn(pageB, () => window.__hangrong.state().renderedRemotes >= 1, 30000);
  ck.check("thấy nhau cùng khu phố chính", seenA && seenB);
  await sleep(800);

  await ck.guard("click trái nhân vật mở bảng, không di chuyển", async () => {
    const before = await state(pageA);
    const pos = await clickRemote(pageA, nameB);
    ck.check("có tọa độ màn hình của remote", Boolean(pos), JSON.stringify(pos));
    const opened = await waitFn(pageA, () =>
      document.querySelector(".ix-panel")?.textContent.includes(window.__hangrong.state().remotesInfo[0]?.name ?? ""), 15000);
    const panelText = await H(pageA, () => document.querySelector(".ix-panel")?.textContent ?? "");
    ck.check("bảng tương tác mở đúng người", opened && panelText.includes(nameB), panelText.slice(0, 160));
    const after = await state(pageA);
    ck.check("click người không đặt đích di chuyển", after.moveTarget === null,
      `moveTarget=${JSON.stringify(after.moveTarget)} playerX ${before.playerX}->${after.playerX}`);
    const loaded = await waitFn(pageA, () =>
      window.__hangrong.interactState()?.profile?.name === document.querySelector(".ix-name")?.textContent
      && !window.__hangrong.interactState()?.panelLoading, 15000);
    const ix = await ixState(pageA);
    ck.check("ixProfile tải xong + options", loaded && ix.profile?.name === nameB && Boolean(ix.options),
      JSON.stringify(ix.options));
    const tradeBtn = await H(pageA, () => {
      const b = document.querySelector('[data-ix-act="trade"]');
      return { exists: Boolean(b), disabled: b?.disabled };
    });
    ck.check("nút Giao dịch bật theo options", tradeBtn.exists && !tradeBtn.disabled, JSON.stringify(tradeBtn));
    await shot(pageA, "interact-panel");
  });

  await ck.guard("emote tới người kia", async () => {
    await ixClick(pageA, '[data-ix-act="emote"]');
    await ixClick(pageA, '[data-ix-emote="wave"]');
    const got = await waitFn(pageB, () =>
      (document.querySelector("#ix-toast")?.textContent ?? "").includes("tương tác"), 15000);
    const toastB = await H(pageB, () => document.querySelector("#ix-toast")?.textContent ?? "");
    ck.check("B nhận emote (toast/bong bóng)", got, toastB);
  });

  await ck.guard("tặng quà vật phẩm+tiền+thiệp", async () => {
    const invBefore = (await state(pageA)).inventory["tra-da"] ?? 0;
    const invBBefore = (await state(pageB)).inventory["tra-da"] ?? 0;
    await ixClick(pageA, '[data-ix-act="gift"]');
    await waitFn(pageA, () => Boolean(document.querySelector("#ix-gift-item")), 10000);
    await setVal(pageA, "#ix-gift-item", "tra-da");
    await setVal(pageA, "#ix-gift-qty", "2");
    await setVal(pageA, "#ix-gift-cash", "5000");
    await setVal(pageA, "#ix-gift-card", "hoa");
    await setVal(pageA, "#ix-gift-msg", "Tặng bạn nè!");
    await ixClick(pageA, "#ix-gift-send");
    const popup = await waitFn(pageB, () =>
      (document.querySelector(".ix-popup")?.textContent ?? "").includes("Nhận được quà"), 15000);
    const popupText = await H(pageB, () => document.querySelector(".ix-popup")?.textContent ?? "");
    ck.check("B nhận popup quà đúng số tiền tặng (không phải số dư)",
      popup && popupText.includes("5.000") && !popupText.includes("50.000.000"),
      popupText.slice(0, 160));
    await sleep(600);
    const invAfter = (await state(pageA)).inventory["tra-da"] ?? 0;
    const invBAfter = (await state(pageB)).inventory["tra-da"] ?? 0;
    ck.check("kho A -2 trà đá", invAfter === invBefore - 2, `${invBefore}->${invAfter}`);
    ck.check("kho B +2 trà đá (đồng bộ sau push)", invBAfter === invBBefore + 2, `${invBBefore}->${invBAfter}`);
    // đóng popup quà ở B
    await pageB.evaluate(() => document.querySelector(".ix-popup button")?.click());
  });

  await ck.guard("kết bạn qua popup", async () => {
    await clickRemote(pageA, nameB);
    await waitFn(pageA, () => Boolean(document.querySelector('[data-ix-act="friend"]:not([disabled])')), 15000);
    await ixClick(pageA, '[data-ix-act="friend"]');
    const popup = await waitFn(pageB, () =>
      (document.querySelector(".ix-popup")?.textContent ?? "").includes("kết bạn"), 15000);
    ck.check("B nhận popup lời mời kết bạn", popup);
    await pageB.evaluate(() => {
      [...document.querySelectorAll(".ix-popup button")]
        .find((b) => b.textContent.includes("Kết bạn"))?.click();
    });
    await sleep(800);
    await clickRemote(pageA, nameB);
    const isFriend = await waitFn(pageA, () =>
      window.__hangrong.interactState()?.profile?.isFriend === true, 15000);
    const btnText = await H(pageA, () =>
      document.querySelector('[data-ix-act="friend-remove"]')?.textContent ?? "");
    ck.check("A thấy badge bạn bè + nút Hủy kết bạn", isFriend && btnText.includes("Hủy kết bạn"), btnText);
  });

  await ck.guard("giao dịch trực tiếp tới chốt", async () => {
    const aTraBefore = (await state(pageA)).inventory["tra-da"] ?? 0;
    const aBanhBefore = (await state(pageA)).inventory["banh-mi"] ?? 0;
    const bTraBefore = (await state(pageB)).inventory["tra-da"] ?? 0;
    await ixClick(pageA, '[data-ix-act="trade"]');
    const popup = await waitFn(pageB, () =>
      (document.querySelector(".ix-popup")?.textContent ?? "").includes("giao dịch"), 15000);
    ck.check("B nhận popup lời mời giao dịch", popup);
    await pageB.evaluate(() => {
      [...document.querySelectorAll(".ix-popup button")]
        .find((b) => b.textContent.includes("Chấp nhận"))?.click();
    });
    const bothOpen = await waitFn(pageA, () => Boolean(document.querySelector(".ix-trade-wrap")), 15000)
      && await waitFn(pageB, () => Boolean(document.querySelector(".ix-trade-wrap")), 15000);
    ck.check("cửa sổ giao dịch mở cả hai phía", bothOpen);
    // A đưa 2 trà đá + 10.000đ
    await setVal(pageA, "#ix-trade-add", "tra-da");
    await ixClick(pageA, "#ix-trade-add-btn");
    await setVal(pageA, "#ix-trade-add", "tra-da");
    await ixClick(pageA, "#ix-trade-add-btn");
    await setVal(pageA, "#ix-trade-cash", "10000");
    await pageA.evaluate(() => document.querySelector("#ix-trade-cash")
      .dispatchEvent(new Event("change", { bubbles: true })));
    await ixClick(pageA, "#ix-trade-offer");
    const bSees = await waitFn(pageB, () =>
      window.__hangrong.interactState()?.trade?.other?.items?.["tra-da"] === 2
      && window.__hangrong.interactState()?.trade?.other?.cash === 10000, 15000);
    ck.check("B thấy đề nghị của A (2 trà đá + 10k)", bSees,
      JSON.stringify((await ixState(pageB)).trade?.other));
    // B đưa 1 bánh mì
    await setVal(pageB, "#ix-trade-add", "banh-mi");
    await ixClick(pageB, "#ix-trade-add-btn");
    await ixClick(pageB, "#ix-trade-offer");
    const aSees = await waitFn(pageA, () =>
      window.__hangrong.interactState()?.trade?.other?.items?.["banh-mi"] === 1, 15000);
    ck.check("A thấy đề nghị của B (1 bánh mì)", aSees);
    await shot(pageA, "interact-trade");
    await ixClick(pageA, "#ix-trade-lock");
    await waitFn(pageB, () => window.__hangrong.interactState()?.trade?.other?.locked === true, 15000);
    await ixClick(pageB, "#ix-trade-lock");
    const confirmReady = await waitFn(pageA, () =>
      Boolean(document.querySelector("#ix-trade-confirm:not([disabled])")), 15000);
    ck.check("hai bên khóa xong nút Xác nhận bật", confirmReady);
    await ixClick(pageA, "#ix-trade-confirm");
    await sleep(500);
    await ixClick(pageB, "#ix-trade-confirm");
    const doneA = await waitFn(pageA, () =>
      (document.querySelector(".ix-modal h3")?.textContent ?? "").includes("thành công"), 20000);
    const doneB = await waitFn(pageB, () =>
      (document.querySelector(".ix-modal h3")?.textContent ?? "").includes("thành công"), 20000);
    ck.check("giao dịch chốt thành công cả hai phía", doneA && doneB);
    await sleep(600);
    const aTra = (await state(pageA)).inventory["tra-da"] ?? 0;
    const aBanh = (await state(pageA)).inventory["banh-mi"] ?? 0;
    const bTra = (await state(pageB)).inventory["tra-da"] ?? 0;
    ck.check("kho A: -2 trà đá +1 bánh mì", aTra === aTraBefore - 2 && aBanh === aBanhBefore + 1,
      `tra ${aTraBefore}->${aTra} banh ${aBanhBefore}->${aBanh}`);
    ck.check("kho B: +2 trà đá", bTra === bTraBefore + 2, `${bTraBefore}->${bTra}`);
    await pageA.evaluate(() => document.querySelector("[data-ix-modal-close]")?.click());
    await pageB.evaluate(() => document.querySelector("[data-ix-modal-close]")?.click());
  });

  await ck.guard("privacy trade=none chặn nút giao dịch của người kia", async () => {
    await ixClick(pageA, "#btn-privacy-hud");
    await waitFn(pageA, () => Boolean(document.querySelector('[data-ix-priv="trade"]')), 15000);
    await setVal(pageA, '[data-ix-priv="trade"]', "none");
    await ixClick(pageA, "#ix-priv-save");
    await sleep(700);
    await H(pageB, (n) => window.__hangrong.openPlayer(n), nameA);
    const blocked = await waitFn(pageB, () => {
      const b = document.querySelector('[data-ix-act="trade"]');
      return Boolean(b?.disabled) && (b?.textContent ?? "").length > 0;
    }, 15000);
    const btnText = await H(pageB, () =>
      document.querySelector('[data-ix-act="trade"]')?.textContent ?? "");
    ck.check("B thấy nút Giao dịch tắt kèm lý do", blocked, btnText.replace(/\s+/g, " "));
    // khôi phục để không ảnh hưởng kiểm sau
    await ixClick(pageA, "#btn-privacy-hud");
    await waitFn(pageA, () => Boolean(document.querySelector('[data-ix-priv="trade"]')), 15000);
    await setVal(pageA, '[data-ix-priv="trade"]', "everyone");
    await ixClick(pageA, "#ix-priv-save");
    await sleep(500);
  });

  await ck.guard("chuột phải mở bảng + click ngoài đóng", async () => {
    await pageA.mouse.click(80, 700); // click ngoài: đóng bảng nếu đang mở
    await sleep(300);
    await clickRemote(pageA, nameB, "right");
    const opened = await waitFn(pageA, () => Boolean(document.querySelector(".ix-panel")), 10000);
    ck.check("chuột phải vào nhân vật mở bảng", opened);
    await pageA.mouse.click(80, 700);
    await sleep(400);
    const closed = await H(pageA, () => !document.querySelector(".ix-panel"));
    ck.check("click ngoài đóng bảng", closed);
  });

  await ck.guard("khu phố district: click nhân vật mở bảng", async () => {
    const ws = `ws://127.0.0.1:${server.port}/ws`;
    await pageA.goto(`${server.base}/mapgame/pho-co.html?ws=${encodeURIComponent(ws)}`,
      { waitUntil: "commit", timeout: 120000 });
    await pageB.goto(`${server.base}/mapgame/pho-co.html?ws=${encodeURIComponent(ws)}`,
      { waitUntil: "commit", timeout: 120000 });
    const okA = await waitFn(pageA, () => window.__mapgame?.state().playersHere >= 1, 90000);
    const okB = await waitFn(pageB, () => window.__mapgame?.state().playersHere >= 1, 90000);
    ck.check("2 người cùng khu Phố Cổ", okA && okB);
    await sleep(1200);
    const pos = await H(pageA, (n) => {
      const r = window.__mapgame.state().remotes.find((x) => x.name === n);
      return r ? window.__mapgame.screenOf(r.x, 1.0, r.z) : null;
    }, nameB);
    ck.check("có tọa độ remote ở district", Boolean(pos), JSON.stringify(pos));
    if (pos) {
      await pageA.mouse.click(pos.x, pos.y);
      const opened = await waitFn(pageA, () =>
        (document.querySelector(".ix-panel")?.textContent ?? "").includes("Kết bạn")
        || (document.querySelector(".ix-panel")?.textContent ?? "").includes("Hủy kết bạn"), 15000);
      const text = await H(pageA, () => document.querySelector(".ix-panel")?.textContent ?? "");
      ck.check("bảng tương tác mở ở khu phố", opened && text.includes(nameB), text.slice(0, 140));
      await shot(pageA, "interact-district");
    }
  });

  await ck.guard("mobile 390px không tràn", async () => {
    const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const { page: pageM } = await seedIndex(ctxM, nameA, tokA, { width: 390, height: 844 });
    await waitFn(pageM, () => Boolean(window.__interact), 30000);
    await H(pageM, (n) => window.__interact.openPlayer(n, { x: 195, y: 300 },
      { name: n, level: 25, char: 1, area: "street" }), nameB);
    await waitFn(pageM, () => Boolean(document.querySelector(".ix-panel")), 10000);
    await sleep(600);
    const box = await H(pageM, () => {
      const el = document.querySelector(".ix-panel");
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width,
        scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth };
    });
    ck.check("panel mobile nằm trong 390px", box.left >= 0 && box.right <= 390 && box.scrollW <= 390,
      JSON.stringify(box));
    await shot(pageM, "interact-mobile");
    await ctxM.close();
  });

  await ck.guard("offline: bảng mở với presence cuối, không giả lập", async () => {
    const ctxO = await browser.newContext();
    const pageO = await ctxO.newPage();
    trackErrors(pageO, errors);
    await pageO.goto(`${server.base}/index.html?ws=${encodeURIComponent("ws://127.0.0.1:9/ws")}`,
      { waitUntil: "commit", timeout: 120000 });
    pageO.setDefaultTimeout(15000);
    await waitFn(pageO, () => Boolean(window.__hangrong), 120000);
    await waitFn(pageO, () => document.querySelector("#menu")?.style.display === "flex", 60000);
    await H(pageO, () => window.__hangrong.start());
    await waitFn(pageO, () => Boolean(window.__interact), 30000);
    await sleep(1000);
    await H(pageO, (n) => window.__interact.openPlayer(n, { x: 400, y: 300 },
      { name: n, level: 25, char: 0, area: "pho-co" }), nameB);
    await waitFn(pageO, () => Boolean(document.querySelector(".ix-panel")), 10000);
    const info = await H(pageO, () => ({
      text: document.querySelector(".ix-panel")?.textContent ?? "",
      tradeDisabled: document.querySelector('[data-ix-act="trade"]')?.disabled,
      pvpDisabled: document.querySelector('[data-ix-act="pvp"]')?.disabled,
    }));
    ck.check("offline báo rõ cần server", info.text.includes("offline") && info.text.includes("không giả lập"),
      info.text.slice(0, 200));
    ck.check("nút giao dịch/PvP tắt khi offline", info.tradeDisabled && info.pvpDisabled);
    await ctxO.close();
  });
} finally {
  await browser.close().catch(() => {});
  await server.stop().catch(() => {});
}
process.exit(ck.finish(errors) ? 1 : 0);
