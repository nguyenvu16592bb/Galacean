/**
 * probe-autosave.mjs — Auto-save/auto-load realtime (schema v3):
 * không nút lưu thủ công; đổi tiền/EXP/nhiệm vụ tab A -> tab B tự cập
 * nhật không reload (đo độ trễ ms); tắt mạng chơi tiếp -> có mạng tự
 * đồng bộ, giao dịch offline không nhân đôi; đóng tab đột ngột mở lại
 * đúng tiến trình; save cũ tự migration; sao lưu tự động + khôi phục;
 * idempotency opId; server restart client tự load bản mới nhất;
 * bản game cũ tự tải lại sau khi lưu. Tự dựng server riêng.
 */
import fs from "node:fs";
import { makeChecker, ProbeServer, seedAccountFile, launchBrowser, H, waitFn,
  st, shot, trackErrors, seedPage, sleep, TAG } from "./probe-harness.mjs";

const C = makeChecker("probe-autosave");
const token = `autosave-${TAG}-token`;
const name = `AutoSave ${TAG}`;
const server = new ProbeServer("autosave-probe");
await server.start((dataFile) =>
  seedAccountFile(dataFile, { token, name, cash: 777000000, level: 42 }));
C.log(`# probe-autosave base=${server.base} tag=${TAG} data=${server.tmpDir}`);
const browser = await launchBrowser();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 } });
const pageA = await ctx.newPage(); trackErrors(pageA, errors);
let pageB = await ctx.newPage(); trackErrors(pageB, errors);

const autosave = (page) => H(page, async () =>
  (await import("./save-core.js")).autosaveState());
const cashOf = async (page) => (await st(page)).cash;

await C.guard("boot 2 tab + không còn nút lưu thủ công, có chỉ báo auto-save", async () => {
  C.check("tab A online", await seedPage(pageA, server.url("save.html"),
    { name, token, level: 42, cash: 777000000 }));
  await pageB.goto(server.url("save.html"), { waitUntil: "commit", timeout: 120000 });
  C.check("tab B online (cùng tài khoản)", await waitFn(pageB,
    () => window.__mapgame?.state().online, 90000));
  await sleep(3000);
  const ui = await H(pageA, () => ({
    buttons: [...document.querySelectorAll("button, a")].map((e) => e.textContent.trim()),
    ids: ["btn-save-now", "btn-reload-save", "btn-backup", "btn-settings"]
      .filter((id) => document.getElementById(id)),
    pill: document.getElementById("autosave-status")?.textContent ?? "",
    schema: window.__mapgame.state().schemaVersion,
  }));
  const manual = ui.buttons.filter((t) =>
    /lưu ngay|lưu nhân vật|lưu cài đặt|sao lưu thủ công|tải lại từ server/i.test(t));
  C.check("save.html không nút lưu thủ công, giữ xuất/nhập/tạo nhân vật",
    manual.length === 0 && ui.ids.length === 0 &&
    ui.buttons.some((t) => t.includes("Xuất")) &&
    ui.buttons.some((t) => t.includes("Tạo nhân vật")),
    `manual=${JSON.stringify(manual)} ids=${ui.ids}`);
  C.check("chỉ báo Đang lưu/Đã lưu + schema v3",
    /Đã lưu|Đang lưu|Đã đồng bộ/.test(ui.pill) && ui.schema === 3,
    `pill="${ui.pill}" schema=${ui.schema}`);
  await shot(pageA, "autosave-save-page");
});

let cashAfterTx = 0;
await C.guard("đổi tiền/EXP tab A -> tab B tự cập nhật không reload (đo độ trễ)", async () => {
  await H(pageB, () => { window.__probeMarker = "B-khong-reload"; });
  const before = await cashOf(pageB);
  const t0 = Date.now();
  await H(pageA, async () => {
    const { transact } = await import("./common.js");
    await transact("earn", "probe autosave", 123000);
  });
  const seen = await waitFn(pageB, (n) => window.__mapgame.state().cash === n,
    30000, before + 123000);
  const latency = Date.now() - t0;
  cashAfterTx = before + 123000;
  const bUi = await H(pageB, () => ({
    marker: window.__probeMarker,
    cashText: document.getElementById("mg-cash")?.textContent ?? "",
  }));
  C.check(`tiền tab B tự cập nhật không reload, độ trễ ${latency}ms`,
    seen && bUi.marker === "B-khong-reload" && bUi.cashText.includes("777"),
    `latency=${latency}ms marker=${bUi.marker} ui="${bUi.cashText}"`);
  // EXP qua xpGain server -> push cho tab B.
  const xpBefore = await H(pageB, async () => (await import("./common.js")).store.s.xp);
  await H(pageA, async () => {
    const { gainXp } = await import("./common.js");
    await gainXp(60, "quest");
  });
  const xpSeen = await waitFn(pageB, async (n) =>
    (await import("./common.js")).store.s.xp > n, 30000, xpBefore).catch(() => false);
  // waitFn không await import trong predicate được ở mọi bản: kiểm trực tiếp.
  let xpNow = xpBefore;
  for (let i = 0; i < 20 && xpNow <= xpBefore; i++) {
    await sleep(500);
    xpNow = await H(pageB, async () => (await import("./common.js")).store.s.xp);
  }
  C.check("EXP tab B tự cập nhật qua push", xpNow > xpBefore || xpSeen,
    `xp ${xpBefore} -> ${xpNow}`);
  // Thay đổi blob (nhiệm vụ) không bấm lưu: dirty-detect tự lưu + push.
  const t1 = Date.now();
  await H(pageA, async () => {
    const { store } = await import("./common.js");
    store.s.questsClaimed = ["1:autosave-quest"];
    store.save();
  });
  let questSeen = false;
  for (let i = 0; i < 40 && !questSeen; i++) {
    await sleep(500);
    questSeen = await H(pageB, async () =>
      (await import("./common.js")).store.s.questsClaimed?.includes("1:autosave-quest"));
  }
  C.check(`nhiệm vụ tự lưu + tab B thấy, độ trễ ${Date.now() - t1}ms`, questSeen);
});

await C.guard("idempotency: retry saveSync cùng opId không tăng rev", async () => {
  const out = await H(pageA, async () => {
    const { online } = await import("./common.js");
    const m = await import("./save-core.js");
    const blob = m.collectBlob();
    const r1 = await online.social("saveSync",
      { payload: { rev: m.saveStatus.rev, opId: "probe-op-1", blob, note: "idem" } });
    const r2 = await online.social("saveSync",
      { payload: { rev: r1.rev, opId: "probe-op-1", blob, note: "idem" } });
    return { r1, r2 };
  });
  C.check("opId trùng -> duplicate, rev giữ nguyên",
    out.r2?.duplicate === true && out.r2.rev === out.r1.rev,
    `rev ${out.r1?.rev} -> ${out.r2?.rev} dup=${out.r2?.duplicate}`);
});

await C.guard("tắt mạng chơi tiếp -> có mạng tự đồng bộ, không nhân đôi", async () => {
  const before = await cashOf(pageB);
  await ctx.setOffline(true);
  await sleep(2500);
  await H(pageA, async () => {
    const { transact, store } = await import("./common.js");
    await transact("earn", "probe offline", 50000);
    store.s.questsClaimed = ["1:autosave-quest", "1:offline-quest"];
    store.save();
  });
  await sleep(1500);
  const off = await autosave(pageA);
  C.check("offline: chỉ báo chờ đồng bộ + hàng đợi > 0",
    off.pending > 0 && /offline|queued/.test(off.state),
    `state=${off.state} pending=${off.pending}`);
  await ctx.setOffline(false);
  const synced = await waitFn(pageB, (n) => window.__mapgame.state().cash === n,
    90000, before + 50000);
  let questSeen = false;
  for (let i = 0; i < 30 && !questSeen; i++) {
    await sleep(500);
    questSeen = await H(pageB, async () =>
      (await import("./common.js")).store.s.questsClaimed?.includes("1:offline-quest"));
  }
  await sleep(2000);
  const after = await cashOf(pageB);
  const aState = await autosave(pageA);
  C.check("có mạng: tự đồng bộ tiền + nhiệm vụ, hàng đợi rỗng, không nhân đôi",
    synced && questSeen && after === before + 50000 && aState.pending === 0,
    `cash ${before} -> ${after} pending=${aState.pending} state=${aState.state}`);
  cashAfterTx = after;
});

await C.guard("đóng tab đột ngột, mở lại đúng tiến trình", async () => {
  await H(pageA, async () => {
    const { store } = await import("./common.js");
    store.s.settings = { controls: "wasd", effects: 1, quality: "auto", joystickSize: 100 };
    store.s.lastPos = { x: 4.5, z: -1, area: "street", districtId: "khu1" };
    store.save();
  });
  // Chờ auto-save xong (không bấm nút nào) rồi đóng đột ngột.
  for (let i = 0; i < 30; i++) {
    const a = await autosave(pageA);
    if (a.state === "saved" && a.pending === 0) break;
    await sleep(500);
  }
  await pageA.close();
  const pageA2 = await ctx.newPage(); trackErrors(pageA2, errors);
  await pageA2.goto(server.url("save.html"), { waitUntil: "commit", timeout: 120000 });
  await waitFn(pageA2, () => window.__mapgame?.state().online, 90000);
  await sleep(3000);
  const got = await H(pageA2, async () => {
    const { store } = await import("./common.js");
    return { settings: store.s.settings, lastPos: store.s.lastPos,
      quests: store.s.questsClaimed, cash: store.s.cash, schema: store.s.schemaVersion };
  });
  C.check("mở lại: cài đặt/vị trí/nhiệm vụ/tiền nguyên vẹn, schema v3",
    got.settings?.controls === "wasd" && got.lastPos?.x === 4.5 &&
    got.quests?.includes("1:offline-quest") && got.cash === cashAfterTx &&
    got.schema === 3, JSON.stringify(got));
  // Dùng pageA2 thay pageA cho các bước sau.
  pageB = pageB; // tab B vẫn mở
  globalThis.__pageA2 = pageA2;
});

const pageA2 = globalThis.__pageA2;
await C.guard("sao lưu tự động xoay vòng + khôi phục 1 chạm + nhật ký", async () => {
  const res = await H(pageA2, () => window.__mapgame.refresh());
  C.check("có mốc sao lưu tự động + nhật ký autosave/autobackup",
    (res?.autoBackups?.length ?? 0) >= 1 &&
    (res?.log ?? []).some((e) => /autosave|autobackup/.test(e.kind)),
    `auto=${res?.autoBackups?.length} log=${(res?.log ?? []).map((e) => e.kind).slice(-5)}`);
  const latest = res.autoBackups[res.autoBackups.length - 1];
  const restored = await H(pageA2, (id) => window.__mapgame.restoreSlot(id), latest.id);
  C.check("khôi phục mốc tự động 1 chạm", restored?.ok === true,
    `rev=${restored?.rev} cash=${restored?.cash}`);
  const ui = await H(pageA2, () => ({
    autobak: document.getElementById("autobak-list")?.textContent ?? "",
    log: document.getElementById("save-log")?.textContent ?? "",
  }));
  C.check("save.html hiện mốc tự động + nhật ký auto-save",
    ui.autobak.includes("Khôi phục mốc này") && /autosave|autobackup/.test(ui.log));
});

await C.guard("save cũ tự migration (file schema v1 + data server v3)", async () => {
  const exp = await H(pageA2, () => window.__mapgame.exportData(""));
  const old = JSON.parse(JSON.stringify(exp.data));
  old.schemaVersion = 1;
  if (old.slot.blob) { old.slot.blob.schemaVersion = 1; delete old.slot.blob.settings; }
  const imp = await H(pageA2, (t) => window.__mapgame.importText(t),
    JSON.stringify({ ...old, checksum: "", sig: "" }));
  C.check("nhập file schema v1: migration, không lỗi schema",
    imp?.ok === true, `ok=${imp?.ok} reason=${imp?.reason ?? ""}`);
  await sleep(2500); // chờ server ghi file nguyên tử
  const snap = JSON.parse(fs.readFileSync(server.dataFile, "utf8"));
  C.check("data server schema v3 + có sao lưu xoay vòng .bak1",
    snap.schemaVersion === 3 && fs.existsSync(server.dataFile + ".bak1"),
    `schema=${snap.schemaVersion}`);
});

await C.guard("server restart: client tự nối lại + load bản mới nhất, không reload", async () => {
  await H(pageA2, () => { window.__probeMarker = "truoc-restart"; });
  const cashBefore = await cashOf(pageA2);
  await server.restart();
  const back = await waitFn(pageA2, () => window.__mapgame?.state().online, 120000);
  await sleep(4000);
  const got = await H(pageA2, () => ({
    marker: window.__probeMarker, cash: window.__mapgame.state().cash,
    pill: document.getElementById("autosave-status")?.textContent ?? "",
  }));
  C.check("sau restart: online lại, tiền nguyên vẹn, trang không reload",
    back && got.marker === "truoc-restart" && got.cash === cashBefore,
    `cash=${got.cash} pill="${got.pill}"`);
});

await C.guard("bản game cũ: tự lưu rồi tự tải lại, không mất tiến trình/không lặp", async () => {
  const cashBefore = await cashOf(pageA2);
  await pageA2.addInitScript(() => {
    const n = Number(sessionStorage.getItem("probe-load-count") ?? 0) + 1;
    sessionStorage.setItem("probe-load-count", String(n));
  });
  await H(pageA2, () => {
    localStorage.setItem("hangrong.gameVersion", "ban-cu-0");
    sessionStorage.removeItem("hangrong.reloadedFor");
    sessionStorage.setItem("probe-load-count", "0");
  });
  await pageA2.reload({ waitUntil: "commit", timeout: 120000 });
  await waitFn(pageA2, () => window.__mapgame?.state().online, 90000);
  await sleep(6000);
  const got = await H(pageA2, () => ({
    loads: Number(sessionStorage.getItem("probe-load-count") ?? 0),
    cash: window.__mapgame.state().cash,
    version: localStorage.getItem("hangrong.gameVersion"),
  }));
  C.check("phát hiện bản mới -> tự tải lại 1 lần, tiền nguyên vẹn",
    got.loads >= 2 && got.cash === cashBefore && got.version !== "ban-cu-0",
    `loads=${got.loads} cash=${got.cash} version=${got.version}`);
  await sleep(3000);
  const loads2 = await H(pageA2, () =>
    Number(sessionStorage.getItem("probe-load-count") ?? 0));
  C.check("không lặp tải lại", loads2 === got.loads, `loads ${got.loads} -> ${loads2}`);
});

await C.guard("home/index không nút lưu nhân vật; mobile 390px tràn 0", async () => {
  await pageA2.goto(`${server.base}/mapgame/home.html`, { waitUntil: "commit", timeout: 120000 });
  await waitFn(pageA2, () => Boolean(window.__mapgame), 90000);
  const homeButtons = await H(pageA2, () =>
    [...document.querySelectorAll("button, a")].map((e) => e.textContent.trim()));
  C.check("home không còn nút/link 'Lưu nhân vật'",
    !homeButtons.some((t) => /lưu nhân vật|lưu ngay/i.test(t)),
    homeButtons.filter((t) => /lưu/i.test(t)).join(" | "));
  const mctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  const mp = await mctx.newPage(); trackErrors(mp, errors);
  await seedPage(mp, server.url("save.html"), { name, token, level: 42, cash: cashAfterTx });
  await sleep(2500);
  const overflow = await H(mp, () =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const pill = await H(mp, () =>
    document.getElementById("autosave-status")?.textContent ?? "");
  C.check("mobile save.html tràn 0 + chỉ báo auto-save hiện",
    overflow <= 0 && pill.length > 3, `overflow=${overflow} pill="${pill}"`);
  await shot(mp, "autosave-mobile");
  await mctx.close();
});

await browser.close();
await server.stop();
process.exit(C.finish(errors) ? 1 : 0);
