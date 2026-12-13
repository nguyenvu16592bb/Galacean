/** probe-city-pro.mjs — City Pro, checklist mục 18 (18 nhóm kiểm).
 *
 * Cách chạy:
 *   node tests/probe-city-pro.mjs
 * Tự dựng Go server tạm (probe-harness: static+WS 1 cổng, data tạm, seed
 * 2 tài khoản) + Chromium SwiftShader viewport điện thoại 390px.
 *
 * Phần tự chạy ngay (không cần server ct*): file tĩnh đủ 4, schema đủ bảng,
 * docs đủ mục, city-admin.html boot/mobile không tràn, admin key chỉ ở
 * sessionStorage (không localStorage), offline/unknown_action báo thật.
 *
 * Phần cần server ct* + client thành phố: khi chưa land, probe ghi BLOCKED
 * (không FAIL giả, không PASS giả). Probe tự đặt CITY_ADMIN_KEY cho server
 * tạm để kiểm admin ghi thật; đặt sẵn CITY_ADMIN_KEY=... nếu muốn dùng key
 * của mình. Lưu ý hợp đồng payload: server city_pro.go đọc payload lồng
 * {payload:{...}}; trang admin gửi cả phẳng + lồng, probe kiểm thêm đường
 * client city-pro.js (gửi phẳng) để lộ lệch hợp đồng nếu còn.
 *
 * 18 nhóm: 1 file tĩnh/schema/docs · 2 admin boot+mobile · 3 admin key session
 * · 4 offline/unknown báo thật · 5 ctState · 6 chuyển khu · 7 NPC ·
 * 8 sạp đóng · 9 sạp hết hàng · 10 nhập hàng · 11 nâng cấp sạp ·
 * 12 build vị trí cấm · 13 lưu bố cục · 14 khách mua/doanh thu ·
 * 15 sự kiện · 16 thời tiết/ngày đêm · 17 hai client thấy nhau + reconnect ·
 * 18 chống giao dịch trùng (txId).
 */
import fs from "node:fs";
import path from "node:path";
import { ProbeServer, launchBrowser, makeChecker, seedAccountFile, shot, sleep, TAG, trackErrors, ROOT, HERE }
  from "./probe-harness.mjs";

const check = makeChecker("probe-city-pro");
let blocked = 0;
const block = (label, why) => { blocked++; check.log(`BLOCKED ${label} — ${why}`); };
const server = new ProbeServer("citypro");
const errors = [];
let browser;
const tokenA = `probe-city-a-${TAG}-token`;
const tokenB = `probe-city-b-${TAG}-token`;
// Server tạm của probe: tự đặt CITY_ADMIN_KEY để kiểm admin ghi thật
// (chỉ trong tiến trình probe, không phải secret thật, không ghi repo).
const ADMIN_KEY = process.env.CITY_ADMIN_KEY || `probe-city-admin-${TAG}`;
process.env.CITY_ADMIN_KEY = ADMIN_KEY;

const read = (rel) => { try { return fs.readFileSync(path.join(ROOT, rel), "utf8"); } catch { return ""; } };
const okRes = (r) => !!r && r.ok !== false && !r.reason;
const rowsOf = (r) => ["rows", "items", "list", "districts", "stalls", "npcs", "events",
  "quests", "transactions", "audit", "auditLog", "fraud", "flags", "rankings", "players"]
  .map((k) => r?.[k]).find(Array.isArray) ?? null;

// ---------- 1. File tĩnh / schema / docs (tự chạy ngay) ----------
const adminHtml = read("mapgame/city-admin.html");
const docs = read("docs/CITY-PRO.md");
const schema = read("server-go/city_schema.sql");
check.check("1a đủ 4 file City Pro", [adminHtml, docs, schema].every((s) => s.length > 500) &&
  fs.existsSync(path.join(HERE, "probe-city-pro.mjs")),
  `admin=${adminHtml.length}B docs=${docs.length}B schema=${schema.length}B`);
const TABLES = ["districts", "street_segments", "buildings", "objects", "stall_locations",
  "player_stalls", "stall_upgrades", "decorations", "npcs", "schedules", "customer_profiles",
  "products", "inventory", "market_listings", "orders", "employees", "events",
  "community_quests", "district_progress", "weather", "visits", "business_statistics", "audit_log"];
const missingTables = TABLES.filter((t) => !new RegExp(`CREATE TABLE IF NOT EXISTS ${t}\\b`).test(schema));
check.check("1b schema đủ 22 bảng lõi + audit", missingTables.length === 0,
  missingTables.length ? `thiếu: ${missingTables.join(",")}` : `${TABLES.length} bảng`);
const ADMIN_ACTIONS = ["ctAdminStats", "ctAdminAudit", "ctAdminGrant", "ctAdminDistrictUnlock",
  "ctAdminEventForce", "ctAdminWeatherSet", "ctAdminStallClose", "ctState", "ctRankings"];
const missingActions = ADMIN_ACTIONS.filter((a) => !adminHtml.includes(a) || !docs.includes(a));
check.check("1c admin + docs đủ ctAdmin*/ctState/ctRankings", missingActions.length === 0,
  missingActions.length ? `thiếu: ${missingActions.join(",")}` : `${ADMIN_ACTIONS.length} actions`);
check.check("1d docs có đối chiếu cũ/đã có/thiếu/mới + kiến trúc Go+JSON + giới hạn thật",
  /Đối chiếu/.test(docs) && /KHÔNG Node/.test(docs) && /Giới hạn thật/.test(docs) &&
  /Hướng dẫn chơi/.test(docs) && /Hướng dẫn admin/.test(docs));
check.check("1e admin key không hard-code, chỉ sessionStorage",
  adminHtml.includes("sessionStorage") && !/localStorage\.setItem\(KEY_STORE/.test(adminHtml) &&
  !/(adminKey|CITY_ADMIN_TOKEN)\s*[:=]\s*["'][^"']{4,}["']/.test(adminHtml));
const cityClientExists = fs.existsSync(path.join(ROOT, "mapgame/city-pro.html"));

async function openAdmin(ctx, name, token) {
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
      cash: 50000000000, inventory: { "tra-da": 50, "banh-mi": 30 }, shelf: ["tra-da"],
      priceTier: 1, stallOpen: true, spread: false, stallSlot: 2, stallTier: 1, decors: [],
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
  await page.goto(`${server.base}/mapgame/city-admin.html`, { waitUntil: "commit", timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.__cityAdmin), null, { timeout: 90000 });
  return page;
}
const call = (page, action, payload = {}) =>
  page.evaluate(([a, p]) => window.__cityAdmin.call(a, p), [action, payload]);

try {
  await server.start((dataFile) => {
    seedAccountFile(dataFile, { token: tokenA, name: "Chủ Phố", level: 30 });
    seedAccountFile(dataFile, { token: tokenB, name: "Bạn Phố", level: 30 });
  });
  browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const a = await openAdmin(ctx, "Chủ Phố", tokenA);
  await a.waitForFunction(() => window.__cityAdmin.state().online, null, { timeout: 60000 })
    .catch(() => {});
  await sleep(1200);

  // ---------- 2. Admin boot + mobile ----------
  const ui = await a.evaluate(() => ({
    online: window.__cityAdmin.state().online,
    tabs: document.querySelectorAll("#tabs button").length,
    panes: document.querySelectorAll(".tabpane").length,
    overflow: document.documentElement.scrollWidth > innerWidth + 1,
    status: document.getElementById("status").textContent,
  }));
  check.check("2 city-admin boot online + 6 tab + mobile 390px không tràn",
    ui.online && ui.tabs === 6 && ui.panes === 6 && !ui.overflow, JSON.stringify(ui).slice(0, 220));
  await shot(a, "city-admin-mobile.png");

  // ---------- 3. Admin key chỉ ở session ----------
  const keyState = await a.evaluate(() => {
    window.__cityAdmin.setKey("probe-session-key-not-a-secret");
    return window.__cityAdmin.state();
  });
  check.check("3 admin key ở sessionStorage, không ở localStorage",
    keyState.keyInSession && !keyState.keyInLocal, JSON.stringify(keyState));
  await a.evaluate((k) => window.__cityAdmin.setKey(k), ADMIN_KEY);

  // ---------- 4+5. ctState: land thì PASS, chưa land báo thật ----------
  const state = await call(a, "ctState", {});
  const ctLive = okRes(state);
  if (ctLive) {
    check.check("5 ctState trả trạng thái thành phố", true,
      `keys=${Object.keys(state).slice(0, 10).join(",")}`);
    check.check("4 trạng thái online báo đúng", ui.online === true, ui.status.slice(0, 80));
  } else {
    const note = await a.evaluate(() => document.getElementById("result-note").textContent);
    check.check("4 server chưa nối ct* thì admin báo thật (không dữ liệu giả)",
      /chưa nối|unknown_action|từ chối|Offline/i.test(note), note.slice(0, 160));
    block("5 ctState", `server ct* chưa land (reason=${state?.reason ?? "timeout"})`);
  }

  if (!ctLive) {
    for (const [n, label] of [[6, "chuyển khu"], [7, "NPC"], [8, "sạp đóng"], [9, "sạp hết hàng"],
      [10, "nhập hàng"], [11, "nâng cấp sạp"], [12, "build vị trí cấm"], [13, "lưu bố cục"],
      [14, "khách mua/doanh thu"], [15, "sự kiện"], [16, "thời tiết/ngày đêm"],
      [18, "chống giao dịch trùng"]]) {
      block(`${n} ${label}`, "cần server ct* land rồi chạy lại probe này");
    }
  } else {
    const tx = (n) => `ct-probe-${n}-${TAG}`;
    // ---------- 6. Chuyển khu / mở khóa khu ----------
    const districts = state.districts ?? [];
    check.check("6a ctState đủ 15 khu", districts.length === 15,
      districts.map((d) => d.id).join(","));
    const unlock = await call(a, "ctAdminDistrictUnlock", { district: "am-thuc" });
    const state2 = await call(a, "ctState", {});
    const amThuc = (state2.districts ?? []).find((d) => d.id === "am-thuc");
    check.check("6b admin mở khóa khu am-thuc", okRes(unlock) && amThuc?.communityUnlocked !== false,
      `reason=${unlock?.reason ?? ""} district=${JSON.stringify(amThuc).slice(0, 160)}`);

    // ---------- 7. NPC (catalog loại khách) ----------
    const catalog = await call(a, "ctCatalog", {});
    const npcKinds = catalog?.catalog?.npcKinds ?? catalog?.npcKinds ?? [];
    check.check("7 NPC/khách trong ctCatalog", okRes(catalog) && npcKinds.length >= 5,
      `npcKinds=${npcKinds.length} ${npcKinds.map((n) => n.id).join(",")}`);

    // ---------- Dựng sạp thật: mua -> đặt -> nhập -> mở ----------
    const buyStall = await call(a, "ctStallBuy", { district: "hang-rong", kind: "an", txId: tx("stallbuy") });
    const stallId = buyStall?.stall?.id ?? "";
    check.check("8a mua sạp ăn uống ở hang-rong", okRes(buyStall) && !!stallId,
      `stall=${stallId} cost=${buyStall?.cost ?? "?"} reason=${buyStall?.reason ?? ""}`);
    const place = await call(a, "ctStallPlace", { stallId, district: "hang-rong", x: 35, z: 35 });
    check.check("8b đặt sạp vị trí hợp lệ", okRes(place), `reason=${place?.reason ?? ""}`);
    const openEmpty = await call(a, "ctStallOpen", { stallId, open: true });
    check.check("9 sạp hết hàng không mở được (no_stock)", !okRes(openEmpty),
      `reason=${openEmpty?.reason ?? "ok (server không chặn!)"}`);
    const stock = await call(a, "ctStallStock",
      { stallId, itemId: "tra-da", qty: 10, txId: tx("stock") });
    check.check("10 nhập hàng tra-da x10 vào sạp", okRes(stock), `reason=${stock?.reason ?? ""}`);
    const open = await call(a, "ctStallOpen", { stallId, open: true });
    check.check("8c mở sạp khi có hàng", okRes(open) && open?.stall?.open === true,
      `reason=${open?.reason ?? ""}`);
    const upgrade = await call(a, "ctStallUpgrade", { stallId, txId: tx("upgrade") });
    check.check("11 nâng cấp sạp", okRes(upgrade) && (upgrade?.stall?.level ?? 0) >= 2,
      `level=${upgrade?.stall?.level ?? "?"} cost=${upgrade?.cost ?? "?"} reason=${upgrade?.reason ?? ""}`);

    // ---------- 12–13. Build vị trí cấm + lưu bố cục ----------
    const forbidden = await call(a, "ctBuildPlace",
      { district: "hang-rong", buildKind: "chau-hoa", x: 50, z: 50, txId: tx("build-forbidden") });
    check.check("12 build vị trí cấm (giao lộ/spawn) bị từ chối", !okRes(forbidden),
      `reason=${forbidden?.reason ?? "ok (server không chặn!)"}`);
    const build = await call(a, "ctBuildPlace",
      { district: "hang-rong", buildKind: "chau-hoa", x: 35, z: 62, txId: tx("build-ok") });
    const saveLayout = await call(a, "ctBuildSave", { layout: "probe-layout" });
    const loadLayout = await call(a, "ctBuildLoad", { layout: "probe-layout", txId: tx("build-load") });
    check.check("13 build hợp lệ + lưu/tải bố cục",
      okRes(build) && okRes(saveLayout) && okRes(loadLayout),
      `build=${build?.reason ?? "ok"} save=${saveLayout?.reason ?? "ok"} load=${loadLayout?.reason ?? "ok"}`);

    // ---------- 14. Khách mua / doanh thu (client B điều phối khách NPC) ----------
    const bPage = await openAdmin(ctx, "Bạn Phố", tokenB);
    await bPage.waitForFunction(() => window.__cityAdmin.state().online, null, { timeout: 60000 }).catch(() => {});
    const npcBuy = await call(bPage, "ctNpcBuy",
      { stallId, itemId: "tra-da", qty: 1, customerKind: "vip", txId: tx("npcbuy") });
    const stats = await call(a, "ctAdminStats", {});
    check.check("14 khách NPC mua + doanh thu toàn phố",
      okRes(npcBuy) && npcBuy?.bought === true && (stats?.global?.totalRevenue ?? 0) > 0,
      `bought=${npcBuy?.bought} refuse=${npcBuy?.refuseReason ?? ""} totalRevenue=${stats?.global?.totalRevenue ?? "?"}`);
    const rankings = await call(a, "ctRankings", {});
    check.check("14b ctRankings", okRes(rankings), `rankings=${JSON.stringify(rankings?.rankings ?? {}).slice(0, 160)}`);
    await bPage.close();

    // Sạp đóng: admin đóng rồi khách không mua được nữa.
    const adminClose = await call(a, "ctAdminStallClose", { stallId });
    check.check("8d admin đóng sạp (ctAdminStallClose)",
      okRes(adminClose) && adminClose?.stall?.open === false, `reason=${adminClose?.reason ?? ""}`);

    // ---------- 15. Sự kiện ----------
    const forceEvent = await call(a, "ctAdminEventForce", { eventId: "hoi-cho", days: 1 });
    const eventState = await call(a, "ctEventState", {});
    check.check("15 admin ép sự kiện + ctEventState",
      okRes(forceEvent) && okRes(eventState),
      `event=${JSON.stringify(eventState?.event ?? {}).slice(0, 180)}`);
    await call(a, "ctAdminEventForce", { eventId: "" });

    // ---------- 16. Thời tiết / ngày đêm ----------
    const setWeather = await call(a, "ctAdminWeatherSet", { weather: "mua", days: 1 });
    const weather = await call(a, "ctWeather", {});
    check.check("16 admin đặt thời tiết mưa + ctWeather",
      okRes(setWeather) && okRes(weather) && JSON.stringify(weather).includes("mua"),
      `weather=${JSON.stringify(weather?.weather ?? {}).slice(0, 180)}`);
    await call(a, "ctAdminWeatherSet", { weather: "" });

    // ---------- 18. Chống giao dịch trùng ----------
    const dupTx = tx("dup-stock");
    const first = await call(a, "ctStallStock", { stallId, itemId: "tra-da", qty: 1, txId: dupTx });
    const second = await call(a, "ctStallStock", { stallId, itemId: "tra-da", qty: 1, txId: dupTx });
    check.check("18 giao dịch trùng txId trả duplicate, không trừ 2 lần",
      okRes(first) && second?.duplicate === true,
      `first=${first?.reason ?? "ok"} second duplicate=${second?.duplicate ?? false} reason=${second?.reason ?? ""}`);

    // ---------- Admin: grant + audit + key sai bị chặn ----------
    await sleep(11000); // qua cửa sổ rate-limit social 30 action/10s
    const grant = await call(a, "ctAdminGrant", { target: "Bạn Phố", amount: 1000 });
    const audit = await call(a, "ctAdminAudit", {});
    check.check("admin cấp tiền + audit log có ghi",
      okRes(grant) && okRes(audit) && (audit?.audit ?? []).length > 0,
      `grant=${grant?.reason ?? "ok"} audit=${audit?.reason ?? "ok"} auditRows=${(audit?.audit ?? []).length}`);
    check.check("audit không lộ admin key", !JSON.stringify(audit).includes(ADMIN_KEY));
    await a.evaluate(() => window.__cityAdmin.setKey("sai-key-probe"));
    const forbiddenAdmin = await call(a, "ctAdminStats", {});
    check.check("admin key sai bị server từ chối (forbidden)", forbiddenAdmin?.reason === "forbidden",
      `reason=${forbiddenAdmin?.reason ?? "ok (server không chặn!)"}`);
    await a.evaluate((k) => window.__cityAdmin.setKey(k), ADMIN_KEY);
  }

  // ---------- 17. Hai client thấy nhau + reconnect ----------
  const b = await openAdmin(ctx, "Bạn Phố", tokenB);
  await b.waitForFunction(() => window.__cityAdmin.state().online, null, { timeout: 60000 }).catch(() => {});
  await sleep(3500); // snapshot presence 10Hz
  const pa = await a.evaluate(() => window.__cityAdmin.state());
  const pb = await b.evaluate(() => window.__cityAdmin.state());
  if (pa.online && pb.online) {
    check.check("17a hai client thấy nhau (presence)", pa.players >= 1 && pb.players >= 1,
      `a.players=${pa.players} b.players=${pb.players}`);
  } else {
    block("17a hai client thấy nhau", `a.online=${pa.online} b.online=${pb.online}`);
  }
  await b.evaluate(() => window.__cityAdmin.disconnect());
  await sleep(800);
  await b.evaluate(() => window.__cityAdmin.reconnect());
  const reconnected = await b.waitForFunction(() => window.__cityAdmin.state().online,
    null, { timeout: 30000 }).then(() => true).catch(() => false);
  check.check("17b reconnect nối lại được", reconnected);
  if (!cityClientExists) {
    block("client thành phố mapgame/city-pro.html", "chưa có file (vòng client song song); probe kiểm qua ct* + admin");
  } else if (ctLive) {
    // Client 3D thật: boot + chuyển khu + NPC + đường payload của client.
    const cityErrors = [];
    const city = await ctx.newPage();
    trackErrors(city, cityErrors);
    await city.goto(`${server.base}/mapgame/city-pro.html`, { waitUntil: "commit", timeout: 120000 });
    const booted = await city.waitForFunction(() => Boolean(window.__cityPro),
      null, { timeout: 90000 }).then(() => true).catch(() => false);
    if (!booted) {
      check.check("6c client city-pro.html boot", false, cityErrors.slice(0, 2).join(" | "));
    } else {
      await city.waitForFunction(() => window.__cityPro.state().online,
        null, { timeout: 45000 }).catch(() => {});
      await sleep(1500);
      const cs = await city.evaluate(() => window.__cityPro.state());
      check.check("6c client city-pro boot + NPC + online",
        cs.online && cs.npcs > 0, JSON.stringify(cs).slice(0, 240));
      const flat = await city.evaluate(() =>
        window.__cityPro.ct("ctStallBuy", { district: "hang-rong", kind: "rau", txId: "ct-probe-client-flat" }));
      check.check("client city-pro gửi payload khớp server (mua sạp qua client)",
        !!flat && !/invalid_district|invalid_kind|bad_payload|unknown/.test(String(flat.reason ?? "")),
        `reason=${flat ? (flat.reason ?? "ok") : "null/offline"} — nếu invalid_district/invalid_kind: client gửi field phẳng, server city_pro.go chỉ đọc payload{} lồng`);
      await shot(city, "city-pro-client.png");
    }
    await city.close();
  }
  await shot(b, "city-admin-2client.png");
  await a.close(); await b.close();
} finally {
  await browser?.close().catch(() => {});
  await server.stop().catch(() => {});
}
check.log(`# probe-city-pro BLOCKED: ${blocked} (cần server ct*/client land rồi chạy lại)`);
process.exit(check.finish(errors) ? 1 : 0);
