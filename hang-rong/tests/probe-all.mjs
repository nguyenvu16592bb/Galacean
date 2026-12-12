/**
 * probe-all.mjs — Kiểm thử TOÀN DIỆN Hàng Rong: mọi panel/nút/tính năng.
 * Chạy: node tests/probe-all.mjs [baseUrl]   (mặc định http://127.0.0.1:8084)
 * - Offline: ?ws=ws://127.0.0.1:9/ws (server chết) vẫn chơi đơn đầy đủ.
 * - Online 2 client: cần server Go ở baseUrl (8084 phục vụ cả client + ws).
 * - Hook bổ sung (screenOf/bubbleInfo/setTier/state.moveTarget/colliders):
 *   kiểm tra tồn tại trước khi dùng, thiếu -> SKIP kèm lý do (không FAIL giả).
 * Kết quả ghi tests/probe-all-results.txt, screenshot shots/all-*.png.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire("/home/hatch/workspace/package.json");
const { chromium } = require("playwright-core");
const BASE = (process.argv[2] || "http://127.0.0.1:8084").replace(/\/$/, "");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(HERE, "..", "shots");
fs.mkdirSync(SHOTS, { recursive: true });
const TAG = Date.now().toString(36).slice(-5);

let pass = 0, fail = 0, skip = 0;
const results = [];
const startedAt = new Date().toISOString();
function log(line) { results.push(line); console.log(line); }
function check(name, ok, detail = "") {
  if (ok) pass++; else fail++;
  log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}
function skipCheck(name, reason) { skip++; log(`SKIP ${name} — ${reason}`); }
/** Chạy 1 khối kiểm, lỗi bất ngờ -> FAIL kèm lỗi, không sập cả bộ. */
async function guard(name, fn) {
  try { await fn(); }
  catch (e) { check(name, false, `exception: ${String(e).slice(0, 220)}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({
  executablePath: exe,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"],
});

async function newPage(viewport = { width: 1280, height: 720 }) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("WebSocket connection")) page.errors.push(m.text()); });
  page.on("pageerror", (e) => page.errors.push(String(e)));
  return { ctx, page };
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
const state = (page) => H(page, () => window.__hangrong.state());
async function waitFn(page, expr, timeout = 20000) {
  try { await page.waitForFunction(expr, null, { timeout }); return true; } catch { return false; }
}
/** Click thật bằng chuột nếu được, không thì DOM click. Trả "mouse"|"dom"|"missing". */
async function clickSel(page, sel) {
  const exists = await H(page, (s) => Boolean(document.querySelector(s)), sel);
  if (!exists) return "missing";
  try { await page.click(sel, { timeout: 4000 }); return "mouse"; }
  catch { await H(page, (s) => document.querySelector(s)?.click(), sel); return "dom"; }
}
const modalOpen = (page) => H(page, () => document.getElementById("modal-wrap").style.display === "flex");
const modalText = (page) => page.textContent("#modal-body").catch(() => "");
async function closeModal(page) { if (await modalOpen(page)) { await clickSel(page, "#modal-btns .btn"); await sleep(350); } }
async function closePanel(page) {
  const open = await H(page, () => document.getElementById("panel-wrap").style.display === "flex");
  if (open) { await clickSel(page, "#panel-close"); await sleep(300); }
}
async function openPanel(page, name, tab = "") {
  await H(page, ([n, t]) => window.__hangrong.ui().openPanel(n, t), [name, tab]);
  await sleep(550);
}
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `all-${name}.png`) }).catch(() => {});

log(`# probe-all base=${BASE} started=${startedAt} tag=${TAG}`);

// ============================================================ OFFLINE ====
{
  const { ctx, page } = await newPage({ width: 960, height: 540 });
  await page.goto(`${BASE}/?ws=ws://127.0.0.1:9/ws`, { waitUntil: "load" });
  const booted = await waitFn(page, () => Boolean(window.__hangrong), 30000);
  check("boot: __hangrong hook xuất hiện", booted);
  await sleep(1200);
  await shot(page, "menu");

  await guard("menu + tạo nhân vật (nam/tóc/màu/start)", async () => {
    const menu = await H(page, () => ({
      menuVisible: document.getElementById("menu").style.display !== "none",
      newVisible: Boolean(document.getElementById("btn-new")),
      continueHidden: document.getElementById("btn-continue").classList.contains("hidden"),
      lang: document.getElementById("lang-toggle").textContent,
    }));
    check("menu: hiện menu, nút tạo mới, chưa có Chơi tiếp (save trống)",
      menu.menuVisible && menu.newVisible && menu.continueHidden, JSON.stringify(menu));
    await clickSel(page, "#btn-new"); await sleep(600);
    const creatorVisible = await H(page, () => !document.getElementById("creator").classList.contains("hidden"));
    check("creator: mở màn tạo nhân vật", creatorVisible);
    // Chọn nam, mặt 1, tóc dựng (2), màu tóc 4 (xanh), áo 1, da 2, quần 1
    for (const sel of ['[data-cr="gender"][data-v="nam"]', '[data-cr="face"][data-v="1"]',
      '[data-cr="hairStyle"][data-v="2"]', '[data-cr="hairColor"][data-v="4"]',
      '[data-cr="shirt"][data-v="1"]', '[data-cr="skin"][data-v="2"]', '[data-cr="pants"][data-v="1"]']) {
      await clickSel(page, sel); await sleep(220);
    }
    await page.fill("#cr-name", `Bé Ba Probe ${TAG}`);
    await shot(page, "creator");
    await clickSel(page, "#cr-start"); await sleep(1600);
    const st = await state(page);
    const app = await H(page, () => window.__hangrong.store.s.appearance);
    const hudVisible = await H(page, () => !document.getElementById("hud").classList.contains("hidden"));
    check("creator: start vào game, HUD hiện, tiền đầu 500.000, offline",
      hudVisible && st.cash === 500000 && !st.online, `cash=${st.cash} online=${st.online}`);
    check("creator: ngoại hình đã chọn được lưu (nam/mặt1/tóc2)",
      app.gender === "nam" && app.face === 1 && app.hairStyle === 2, JSON.stringify(app));
  });

  await guard("HUD + hook bổ sung tồn tại?", async () => {
    const hud = await H(page, () => ({
      cash: document.getElementById("hud-cash").textContent,
      level: document.getElementById("hud-level").textContent,
      clock: document.getElementById("hud-clock").textContent,
      goal: document.getElementById("hud-goal").textContent,
      health: document.getElementById("hud-health").textContent,
      status: document.getElementById("hud-status").textContent,
      panelBtns: document.querySelectorAll("#hud-btns [data-panel]").length,
      areaBtns: document.querySelectorAll("#area-bar [data-area]").length,
      sell: document.getElementById("sell-label").textContent,
      rao: document.getElementById("rao-label").textContent,
    }));
    check("HUD: tiền/cấp/đồng hồ+mục tiêu/sức/trạng thái hiển thị",
      hud.cash.includes("500") && hud.level === "1" && /Ngày 1/.test(hud.clock) && hud.health.includes("/") && /Offline/i.test(hud.status),
      JSON.stringify(hud));
    check("HUD: 10 nút panel + 5 nút khu vực", hud.panelBtns === 10 && hud.areaBtns === 5,
      `panel=${hud.panelBtns} area=${hud.areaBtns}`);
    const hooks = await H(page, () => {
      const h = window.__hangrong; const st = h.state();
      return {
        screenOf: typeof h.screenOf === "function",
        bubbleInfo: typeof h.bubbleInfo === "function",
        setTier: typeof h.setTier === "function",
        moveTarget: "moveTarget" in st, colliders: "colliders" in st,
        collidersN: typeof st.colliders === "number" ? st.colliders : (Array.isArray(st.colliders) ? st.colliders.length : null),
      };
    });
    if (hooks.screenOf) {
      const p = await H(page, () => window.__hangrong.screenOf(0, 2, 1.2));
      check("hook screenOf(x,y,z) trả pixel màn hình", p && isFinite(p.x) && isFinite(p.y), JSON.stringify(p));
    } else skipCheck("hook screenOf", "chưa có trong dist hiện tại (agent chính đang thêm)");
    if (hooks.bubbleInfo) {
      const b = await H(page, () => window.__hangrong.bubbleInfo());
      check("hook bubbleInfo() trả dữ liệu bong bóng", b !== undefined, JSON.stringify(b)?.slice(0, 160));
    } else skipCheck("hook bubbleInfo", "chưa có trong dist hiện tại");
    if (!hooks.setTier) skipCheck("hook setTier(n)", "chưa có trong dist hiện tại");
    if (hooks.moveTarget) check("state() có moveTarget", true, "");
    else skipCheck("state().moveTarget", "chưa có trong dist hiện tại");
    if (hooks.colliders) check("state() có colliders", hooks.collidersN > 0, `n=${hooks.collidersN}`);
    else skipCheck("state().colliders", "chưa có trong dist hiện tại");
  });

  await guard("di chuyển WASD + joystick + zoom", async () => {
    await H(page, () => window.__hangrong.movePlayer(0, 1.4)); await sleep(300);
    const x0 = (await state(page)).playerX;
    await page.keyboard.down("d"); await sleep(4000); await page.keyboard.up("d"); await sleep(250);
    const x1 = (await state(page)).playerX;
    check("WASD: giữ D nhân vật đi sang phải", x1 > x0 + 0.3, `x ${x0.toFixed(2)} -> ${x1.toFixed(2)}`);
    await page.keyboard.down("a"); await sleep(3000); await page.keyboard.up("a"); await sleep(250);
    const x2 = (await state(page)).playerX;
    check("WASD: giữ A đi sang trái", x2 < x1 - 0.2, `x ${x1.toFixed(2)} -> ${x2.toFixed(2)}`);
    // Joystick kéo phải bằng chuột thật
    const box = await page.locator("#joystick").boundingBox();
    const jx0 = (await state(page)).playerX;
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 38, box.y + box.height / 2, { steps: 6 });
      await sleep(3500); await page.mouse.up(); await sleep(250);
    }
    const jx1 = (await state(page)).playerX;
    check("joystick: kéo phải nhân vật di chuyển", jx1 > jx0 + 0.2, `x ${jx0.toFixed(2)} -> ${jx1.toFixed(2)}`);
    const cam0 = await H(page, () => window.__hangrong.game.camDist);
    await page.mouse.move(760, 330); await page.mouse.wheel(0, 600); await sleep(400);
    const cam1 = await H(page, () => window.__hangrong.game.camDist);
    check("zoom: lăn chuột đổi khoảng cách camera", cam1 !== cam0, `camDist ${cam0} -> ${cam1}`);
  });

  await guard("click chuột di chuyển (lỗi user báo)", async () => {
    await closePanel(page); await closeModal(page);
    await H(page, () => window.__hangrong.movePlayer(-2, 1.4)); await sleep(900);
    // Điểm đích trên mặt đất bên phải nhân vật: dùng screenOf nếu có,
    // không thì chiếu bằng camera của game (chỉ để ngắm click, không phải tính năng).
    const pt = await H(page, () => {
      const h = window.__hangrong; const st = h.state();
      if (typeof h.screenOf === "function") return h.screenOf(st.playerX + 4.5, 0, st.playerZ);
      const g = h.game;
      g.tmpPoint.set(st.playerX + 4.5, 0, st.playerZ);
      g.camera.worldToScreenPoint(g.tmpPoint, g.tmpScreen);
      const c = document.getElementById("game-canvas");
      const scale = c.width / c.clientWidth;
      return { x: g.tmpScreen.x / scale, y: g.tmpScreen.y / scale };
    });
    const before = await state(page);
    await page.mouse.click(Math.round(pt.x), Math.round(pt.y));
    await sleep(300);
    const midState = await state(page);
    await sleep(7000);
    const after = await state(page);
    check("click-to-move: click mặt đất bên phải -> nhân vật đi tới",
      after.playerX > before.playerX + 0.6,
      `click=(${Math.round(pt.x)},${Math.round(pt.y)}) x ${before.playerX.toFixed(2)} -> ${after.playerX.toFixed(2)} z ${before.playerZ.toFixed(2)} -> ${after.playerZ.toFixed(2)} moveTarget=${JSON.stringify(midState.moveTarget ?? null)}`);
    await shot(page, "click-move");
  });

  await guard("va chạm vật thể (lỗi user báo: đi xuyên)", async () => {
    // Gian hàng ở z=-1.9 (scene.ts), x các gian [-20,-12,-4,4,12,20].
    // Đứng trước gian x=4, giữ W đi thẳng vào gian: phải bị chặn trước z=-1.25.
    await H(page, () => window.__hangrong.movePlayer(4, 0.2)); await sleep(400);
    await page.keyboard.down("w"); await sleep(9000); await page.keyboard.up("w"); await sleep(250);
    const st = await state(page);
    check("va chạm: đi thẳng vào gian hàng bị chặn (không xuyên)",
      st.playerZ > -1.25, `z cuối=${st.playerZ.toFixed(2)} (gian ở z=-1.9, kẹp biên cũ -1.6) x=${st.playerX.toFixed(2)} colliders=${Array.isArray(st.colliders) ? st.colliders.length : "không có hook"}`);
    await shot(page, "collision");
    await H(page, () => window.__hangrong.movePlayer(0, 1.4)); await sleep(300);
  });

  await guard("gánh hàng căn chỉnh (lỗi user báo: gánh lệch)", async () => {
    const cart = await H(page, () => {
      const g = window.__hangrong.game;
      const out = { tier: window.__hangrong.store.s.stallTier, cartLocal: null, children: [], cartActive: null };
      if (g.cart) {
        const p = g.cart.transform.position;
        out.cartLocal = { x: p.x, y: p.y, z: p.z };
        out.cartActive = g.cart.isActive;
        const walk = (e, depth) => {
          for (const c of e.children ?? []) {
            const cp = c.transform.position;
            out.children.push({ name: c.name, x: +cp.x.toFixed(3), y: +cp.y.toFixed(3), z: +cp.z.toFixed(3) });
            if (depth < 2) walk(c, depth + 1);
          }
        };
        walk(g.cart, 0);
      }
      return out;
    });
    const baskets = cart.children.filter((c) => c.name === "basket");
    const pole = cart.children.find((c) => c.name === "pole");
    const sym = baskets.length === 2 && Math.abs(baskets[0].z + baskets[1].z) < 0.05 && Math.abs(baskets[0].x - baskets[1].x) < 0.05 && Math.abs(baskets[0].y - baskets[1].y) < 0.05;
    check("gánh hàng tier0: 2 thúng đối xứng qua đòn, đòn ở tâm",
      sym && pole && Math.abs(pole.x) < 0.2 && Math.abs(pole.z) < 0.05,
      `tier=${cart.tier} cartLocal=${JSON.stringify(cart.cartLocal)} baskets=${JSON.stringify(baskets)} pole=${JSON.stringify(pole)} active=${cart.cartActive}`);
    await shot(page, "street-cart");
    const hasSetTier = await H(page, () => typeof window.__hangrong.setTier === "function");
    if (hasSetTier) {
      await H(page, () => window.__hangrong.setTier(1)); await sleep(700);
      const t1 = await H(page, () => ({
        tier: window.__hangrong.store.s.stallTier,
        names: (() => { const a = []; const w = (e) => { for (const c of e.children ?? []) { a.push(c.name); w(c); } }; if (window.__hangrong.game.cart) w(window.__hangrong.game.cart); return a; })(),
      }));
      check("setTier(1): xe đẩy hiện (cartBody/cartUmbrella)", t1.tier === 1 && t1.names.includes("cartBody"), JSON.stringify(t1));
      await shot(page, "cart-tier1");
      await H(page, () => window.__hangrong.setTier(0)); await sleep(600);
    }
  });

  await guard("bong bóng neo trên đầu nhân vật (lỗi user báo: bảng chữ lệch)", async () => {
    await H(page, () => window.__hangrong.movePlayer(0, 1.4)); await sleep(900);
    await clickSel(page, "#btn-emote"); await sleep(400);
    const emoteVisible = await H(page, () => document.getElementById("emote-menu").style.display === "block");
    check("emote: mở menu emote", emoteVisible);
    await clickSel(page, '[data-emote="0"]'); await sleep(2200);
    const anchor = await H(page, () => {
      const h = window.__hangrong; const st = h.state();
      const bubbles = [...document.querySelectorAll("#bubbles .bubble")].filter((e) => e.style.visibility !== "hidden" && e.offsetParent !== null || e.style.left);
      const b = bubbles[bubbles.length - 1];
      let head = null;
      if (typeof h.screenOf === "function") head = h.screenOf(st.playerX, 2.1, st.playerZ);
      else {
        const g = h.game;
        g.tmpPoint.set(st.playerX, 2.1, st.playerZ);
        g.camera.worldToScreenPoint(g.tmpPoint, g.tmpScreen);
        const c = document.getElementById("game-canvas");
        const scale = c.width / c.clientWidth;
        head = { x: g.tmpScreen.x / scale, y: g.tmpScreen.y / scale };
      }
      if (!b) return { found: false, head };
      const r = b.getBoundingClientRect();
      return {
        found: true, text: b.textContent, cx: r.left + r.width / 2, bottom: r.bottom,
        head, dx: Math.abs(r.left + r.width / 2 - head.x), dy: Math.abs(r.bottom - head.y),
        bubbleInfo: typeof h.bubbleInfo === "function" ? h.bubbleInfo() : null,
      };
    });
    check("bong bóng: tâm ngang trùng đầu nhân vật (lệch < 40px), đáy sát trên đầu (< 70px)",
      anchor.found && anchor.dx < 40 && anchor.dy < 70, JSON.stringify(anchor).slice(0, 300));
    await shot(page, "bubble");
  });

  await guard("chuyển 5 khu bằng nút area-bar + panel tự mở", async () => {
    const expect = { market: "market", fashion: "fashion", cafe: null, buidoi: "buidoi", street: null };
    for (const area of ["market", "fashion", "cafe", "buidoi", "street"]) {
      await closePanel(page);
      await clickSel(page, `[data-area="${area}"]`); await sleep(1100);
      const st = await state(page);
      const panel = await H(page, () => window.__hangrong.ui().panelName);
      const npcN = await H(page, () => window.__hangrong.game.npcs.length);
      check(`khu ${area}: chuyển tới đúng khu${expect[area] ? ` + panel ${expect[area]} tự mở` : ""}`,
        st.area === area && (expect[area] === null || panel === expect[area]),
        `area=${st.area} panel=${panel || "(đóng)"} npcs=${npcN}`);
      if (area === "cafe") await shot(page, "cafe");
      if (area === "market") await shot(page, "market");
    }
  });

  await guard("cà phê: NPC + hồi sức khi nghỉ", async () => {
    await closePanel(page);
    await clickSel(page, '[data-area="cafe"]'); await sleep(1000);
    await H(page, () => { window.__hangrong.store.s.health = 10; window.__hangrong.store.save(); window.__hangrong.game.refreshHud(); });
    await sleep(6000);
    const h = await H(page, () => ({ health: window.__hangrong.store.s.health, npcs: window.__hangrong.game.npcs.map((n) => n.role) }));
    check("cà phê: có NPC quán (chủ quán + bạn bè)", h.npcs.includes("cafe-owner") && h.npcs.length >= 5, JSON.stringify(h.npcs));
    check("cà phê: ở quán sức bền hồi lại (toast hứa 'nghỉ ngơi hồi sức')",
      h.health > 10, `health 10 -> ${h.health} sau 6s ở quán`);
    await H(page, () => { window.__hangrong.store.s.health = window.__hangrong.store.healthMax; window.__hangrong.store.save(); });
    await clickSel(page, '[data-area="street"]'); await sleep(900);
  });

  await guard("chợ đầu mối: nhập hàng tiền/kho/lịch sử + món khóa cấp", async () => {
    await openPanel(page, "market");
    const locked = await H(page, () => {
      const b = document.querySelector('[data-act="buy"][data-id="giay-the-thao"]');
      return b ? b.disabled : null;
    });
    check("chợ: món cấp cao (giày thể thao Lv5) bị khóa ở Lv1", locked === true, `disabled=${locked}`);
    const before = await state(page);
    const histBefore = await H(page, () => window.__hangrong.store.s.history.length);
    await clickSel(page, '[data-act="buy"][data-id="banh-mi"][data-qty="10"]'); await sleep(900);
    const after = await state(page);
    const hist = await H(page, () => window.__hangrong.store.s.history.slice(0, 3).map((x) => `${x.kind}:${x.amount}`));
    check("chợ: mua 10 bánh mì -> kho +10, tiền giảm (hàng + vận chuyển 15.000)",
      (after.inventory["banh-mi"] ?? 0) === (before.inventory["banh-mi"] ?? 0) + 10 && after.cash < before.cash - 15000,
      `kho ${before.inventory["banh-mi"]}->${after.inventory["banh-mi"]} cash ${before.cash}->${after.cash} hist=${hist.join(",")}`);
    check("chợ: lịch sử ghi buy + transport", hist.some((x) => x.startsWith("buy:")) && hist.some((x) => x.startsWith("transport:")),
      `histLen ${histBefore}->${histBefore + 2} ${hist.join(",")}`);
    const cash2 = after.cash;
    await clickSel(page, '[data-act="buy"][data-id="tra-da"][data-qty="1"]'); await sleep(800);
    const after2 = await state(page);
    check("chợ: mua 1 trà đá -> kho +1", (after2.inventory["tra-da"] ?? 0) === (after.inventory["tra-da"] ?? 0) + 1 && after2.cash < cash2,
      `kho ${after.inventory["tra-da"]}->${after2.inventory["tra-da"]} cash ${cash2}->${after2.cash}`);
    await shot(page, "market-buy");
    await closePanel(page);
  });

  await guard("gian hàng: mua slot/bày kệ/đổi giá/mở-đóng/loại hình/nâng cấp/trang trí/khu phố", async () => {
    await openPanel(page, "stall");
    const cash0 = (await state(page)).cash;
    await clickSel(page, '[data-act="buy-slot"][data-id="2"]'); await sleep(1000);
    let st = await state(page);
    check("gian: mua gian số 3 trừ 100.000", st.stallSlot === 2 && st.cash === cash0 - 100000,
      `slot=${st.stallSlot} cash ${cash0}->${st.cash}`);
    // Đổi mức giá: sellPrice trà đá phải đổi theo tier
    const prices = [];
    for (const tier of [0, 2, 1]) {
      await openPanel(page, "stall");
      await clickSel(page, `[data-act="price-tier"][data-id="${tier}"]`); await sleep(450);
      prices.push(await H(page, () => window.__hangrong.store.sellPrice("tra-da")));
    }
    check("gian: đổi mức giá Rẻ< Vừa <Chát", prices[0] < prices[2] && prices[2] < prices[1],
      `sellPrice tra-da re/vua/chat=${prices[0]}/${prices[2]}/${prices[1]}`);
    // Loại hình
    await openPanel(page, "stall");
    await clickSel(page, '[data-act="biz-type"][data-id="Tạp hóa"]'); await sleep(450);
    const biz = await H(page, () => window.__hangrong.store.s.businessType);
    check("gian: đổi loại hình kinh doanh", biz === "Tạp hóa", biz);
    // Bày/gỡ kệ
    await openPanel(page, "stall");
    const shelf0 = await H(page, () => [...window.__hangrong.store.s.shelf]);
    await clickSel(page, '[data-act="shelf"][data-id="kem-chuoi"]'); await sleep(450);
    const shelf1 = await H(page, () => [...window.__hangrong.store.s.shelf]);
    await openPanel(page, "stall");
    await clickSel(page, '[data-act="shelf"][data-id="kem-chuoi"]'); await sleep(450);
    const shelf2 = await H(page, () => [...window.__hangrong.store.s.shelf]);
    check("gian: gỡ món khỏi kệ rồi bày lại",
      shelf0.includes("kem-chuoi") && !shelf1.includes("kem-chuoi") && shelf2.includes("kem-chuoi"),
      `${shelf0} -> ${shelf1} -> ${shelf2}`);
    // Mở/đóng gian: đóng thì spawnCustomer phải trả false
    await openPanel(page, "stall");
    await clickSel(page, '[data-act="toggle-open"]'); await sleep(500);
    const closedSpawn = await H(page, () => window.__hangrong.spawnCustomer("Normal", "tra-da"));
    const openFlag1 = await H(page, () => window.__hangrong.store.s.stallOpen);
    await openPanel(page, "stall");
    await clickSel(page, '[data-act="toggle-open"]'); await sleep(500);
    const openFlag2 = await H(page, () => window.__hangrong.store.s.stallOpen);
    check("gian: đóng gian khách không ghé, mở lại được",
      openFlag1 === false && closedSpawn === false && openFlag2 === true,
      `open ${openFlag1}->${openFlag2} spawnKhiDong=${closedSpawn}`);
    // Nâng cấp + trang trí (nạp tiền cheat để đủ)
    await H(page, () => window.__hangrong.setCash(3000000));
    await openPanel(page, "stall");
    const tier0 = await H(page, () => window.__hangrong.store.s.stallTier);
    await clickSel(page, '[data-act="upgrade-stall"]'); await sleep(1000);
    const tier1 = await H(page, () => window.__hangrong.store.s.stallTier);
    check("gian: nâng cấp bậc gian hàng", tier1 === tier0 + 1, `tier ${tier0}->${tier1}`);
    await openPanel(page, "stall");
    await clickSel(page, '[data-act="buy-decor"][data-id="ghe-nhua"]'); await sleep(800);
    const decors = await H(page, () => window.__hangrong.store.s.decors);
    check("gian: mua trang trí ghế nhựa", decors.includes("ghe-nhua"), JSON.stringify(decors));
    // Mở Khu 2 + chuyển qua + về Khu 1
    await H(page, () => { window.__hangrong.store.s.level = 3; window.__hangrong.store.save(); });
    await openPanel(page, "stall");
    await clickSel(page, '[data-act="unlock-district"][data-id="khu2"]'); await sleep(800);
    const unlocked = await H(page, () => window.__hangrong.store.s.unlockedDistricts);
    check("gian: mở khóa Khu phố 2 (Lv3)", unlocked.includes("khu2"), JSON.stringify(unlocked));
    await openPanel(page, "stall");
    await clickSel(page, '[data-act="switch-district"][data-id="khu2"]'); await sleep(1000);
    const dist2 = await H(page, () => window.__hangrong.store.s.districtId);
    check("gian: chuyển tới Khu phố 2", dist2 === "khu2", dist2);
    await openPanel(page, "stall");
    await clickSel(page, '[data-act="switch-district"][data-id="khu1"]'); await sleep(1000);
    const dist1 = await H(page, () => window.__hangrong.store.s.districtId);
    check("gian: chuyển về Khu phố 1", dist1 === "khu1", dist1);
    await shot(page, "stall");
    await closePanel(page);
  });

  await guard("túi đồ: kho + lịch sử giao dịch", async () => {
    await openPanel(page, "inventory");
    const body = await page.textContent("#panel-body");
    check("túi: hiện món trong kho + mục lịch sử",
      /Bánh mì/.test(body) && /Lịch sử giao dịch/.test(body) && /Nhập/.test(body),
      body.slice(0, 140).replace(/\n/g, " "));
    await shot(page, "inventory");
    await closePanel(page);
  });

  await guard("khách: spawn + bán bằng nút BÁN, tiền/kho đổi", async () => {
    await H(page, () => { window.__hangrong.movePlayer(-4, 1.4); });
    await sleep(400);
    const before = await state(page);
    const spawned = await H(page, () => window.__hangrong.spawnCustomer("VIP", "tra-da"));
    await sleep(700);
    const sellEnabled = await H(page, () => !document.getElementById("btn-sell").disabled);
    await clickSel(page, "#btn-sell");
    const served = await waitFn(page, () => window.__hangrong.state().today.served >= 1, 30000);
    const after = await state(page);
    check("khách VIP: nút BÁN sáng khi khách chờ gần + bán thành công",
      spawned && sellEnabled && served && after.cash > before.cash && (after.inventory["tra-da"] ?? 0) < (before.inventory["tra-da"] ?? 0),
      `spawn=${spawned} sellEnabled=${sellEnabled} cash ${before.cash}->${after.cash} kho tra-da ${before.inventory["tra-da"]}->${after.inventory["tra-da"]} served=${after.today.served}`);
  });

  await guard("khách mặc cả: modal + bớt 20% bán được", async () => {
    let modalSeen = false, tries = 0, servedBefore = (await state(page)).today.served;
    for (; tries < 8 && !modalSeen; tries++) {
      await H(page, () => {
        const g = window.__hangrong.game;
        for (const c of [...g.customers]) g.removeCustomer(c);
        window.__hangrong.movePlayer(-4, 1.4);
        window.__hangrong.spawnCustomer("Bargain", "banh-mi");
      });
      for (let w = 0; w < 40; w++) {
        const waiting = await H(page, () => window.__hangrong.game.customers.some((c) => c.state === "waiting"));
        if (waiting) break;
        await sleep(500);
      }
      await H(page, () => window.__hangrong.serve());
      await sleep(800);
      modalSeen = (await modalOpen(page)) && /mặc cả/i.test(await modalText(page));
      if (!modalSeen) await sleep(3500); // chờ bán xong lượt không mặc cả
    }
    check("mặc cả: khách Bargain mở modal mặc cả", modalSeen, `sau ${tries} lượt ép kind=Bargain`);
    if (modalSeen) {
      const txt = await modalText(page);
      await shot(page, "bargain");
      await clickSel(page, "#modal-btns .btn.primary"); // Bớt 20%
      const ok = await waitFn(page, (n) => window.__hangrong.state().today.served > n, 20000).catch(() => false);
      // waitFn không truyền arg -> kiểm tay:
      let served = (await state(page)).today.served;
      for (let i = 0; i < 20 && served <= servedBefore; i++) { await sleep(700); served = (await state(page)).today.served; }
      check("mặc cả: đồng ý bớt 20% -> bán xong", served > servedBefore,
        `served ${servedBefore}->${served} modal="${txt.slice(0, 80).replace(/\n/g, " ")}"`);
    }
  });

  await guard("hết hàng không bán được + khách hết kiên nhẫn bỏ đi", async () => {
    await H(page, () => {
      const g = window.__hangrong.game;
      for (const c of [...g.customers]) g.removeCustomer(c);
      delete window.__hangrong.store.s.inventory["kem-chuoi"];
      window.__hangrong.movePlayer(-4, 1.4);
      window.__hangrong.spawnCustomer("Normal", "kem-chuoi");
    });
    await sleep(500);
    const cash0 = (await state(page)).cash;
    await H(page, () => window.__hangrong.serve()); await sleep(900);
    const cash1 = (await state(page)).cash;
    const toast = await page.textContent("#toast").catch(() => "");
    check("hết hàng: bấm bán không thu tiền + toast báo hết", cash1 === cash0 && /Hết/.test(toast || ""),
      `cash ${cash0}->${cash1} toast="${(toast || "").slice(0, 60)}"`);
    // Kiên nhẫn cạn
    const lost0 = (await state(page)).today.lost;
    await H(page, () => {
      const g = window.__hangrong.game;
      const c = g.customers.find((x) => x.state === "waiting");
      if (c) c.patience = 0.4;
    });
    await sleep(2600);
    const lost1 = (await state(page)).today.lost;
    check("kiên nhẫn: khách chờ quá lâu bỏ đi (lost+1)", lost1 === lost0 + 1, `lost ${lost0}->${lost1}`);
    await H(page, () => { window.__hangrong.store.s.inventory["kem-chuoi"] = 10; window.__hangrong.store.save(); });
  });

  await guard("loa rao hàng + hồi chiêu + bong bóng rao neo nhân vật", async () => {
    await H(page, () => { window.__hangrong.game.raoCooldown = 0; window.__hangrong.movePlayer(-4, 1.4); });
    await sleep(600);
    const rao0 = (await state(page)).today.rao;
    await clickSel(page, "#btn-rao"); await sleep(2200);
    const st1 = await state(page);
    const bubble = await H(page, () => {
      const bs = [...document.querySelectorAll("#bubbles .bubble")];
      const b = bs.find((e) => e.textContent.includes("📣"));
      if (!b) return null;
      const r = b.getBoundingClientRect();
      const h = window.__hangrong; const st = h.state(); const g = h.game;
      g.tmpPoint.set(st.playerX, 2.3, st.playerZ);
      g.camera.worldToScreenPoint(g.tmpPoint, g.tmpScreen);
      const c = document.getElementById("game-canvas");
      const scale = c.width / c.clientWidth;
      const head = { x: g.tmpScreen.x / scale, y: g.tmpScreen.y / scale };
      return { text: b.textContent.slice(0, 50), dx: Math.abs(r.left + r.width / 2 - head.x), dy: Math.abs(r.bottom - head.y) };
    });
    check("rao: today.rao+1, khách kéo tới", st1.today.rao === rao0 + 1 && st1.customers >= 1,
      `rao ${rao0}->${st1.today.rao} customers=${st1.customers}`);
    check("rao: bong bóng chữ rao neo đúng đầu nhân vật (lệch ngang <40px)",
      Boolean(bubble) && bubble.dx < 40, JSON.stringify(bubble));
    await shot(page, "rao");
    await clickSel(page, "#btn-rao"); await sleep(600);
    const rao2 = (await state(page)).today.rao;
    check("rao: bấm lại trong hồi chiêu không tính thêm", rao2 === st1.today.rao, `rao=${rao2}`);
  });

  await guard("bày rộng + công an phạt", async () => {
    const cash0 = (await state(page)).cash;
    await H(page, () => { if (!window.__hangrong.store.s.spread) document.getElementById("btn-pack").click(); });
    await sleep(400);
    const spreadOn = (await state(page)).spread;
    await H(page, () => window.__hangrong.forcePoliceNear());
    const fined = await waitFn(page, () => !window.__hangrong.state().spread, 70000);
    await sleep(900);
    const st = await state(page);
    const txt = await modalText(page);
    check("công an: bày rộng bị phạt, tiền giảm, hết bày rộng, modal hiện",
      spreadOn && fined && st.cash < cash0 && /Phạt/.test(txt),
      `cash ${cash0}->${st.cash} spread=${st.spread} modal="${txt.slice(0, 70).replace(/\n/g, " ")}"`);
    await shot(page, "police");
    await closeModal(page);
  });

  await guard("bảo kê: modal đóng tiền + đuổi khéo", async () => {
    const cash0 = (await state(page)).cash;
    await H(page, () => window.__hangrong.baoKe()); await sleep(700);
    const seen1 = await modalOpen(page);
    await clickSel(page, "#modal-btns .btn.primary"); await sleep(900);
    const cash1 = (await state(page)).cash;
    check("bảo kê: modal hiện + đóng tiền bị trừ", seen1 && cash1 < cash0, `cash ${cash0}->${cash1}`);
    const rep0 = (await state(page)).reputation;
    await H(page, () => window.__hangrong.baoKe()); await sleep(700);
    const btns = await H(page, () => [...document.querySelectorAll("#modal-btns .btn")].map((b) => b.textContent));
    await H(page, () => { const b = [...document.querySelectorAll("#modal-btns .btn")].find((x) => x.textContent.includes("Đuổi")); b?.click(); });
    await sleep(800);
    const rep1 = (await state(page)).reputation;
    check("bảo kê: chọn Đuổi khéo -> modal đóng, danh tiếng đổi (+6 hoặc -5)",
      !(await modalOpen(page)) && rep1 !== rep0, `rep ${rep0}->${rep1} btns=${btns.join("|")}`);
  });

  await guard("ăn quỵt: đuổi bắt thu tiền", async () => {
    const cash0 = (await state(page)).cash;
    await H(page, () => { window.__hangrong.movePlayer(-4, 1.4); window.__hangrong.forceRunner(); });
    let caught = false;
    for (let i = 0; i < 16 && !caught; i++) {
      await H(page, () => {
        const g = window.__hangrong.game;
        const c = g.customers.find((x) => x.state === "running");
        if (c) { const p = c.parts.root.transform.position; window.__hangrong.movePlayer(p.x, p.z); }
      });
      await sleep(650);
      caught = (await state(page)).cash > cash0;
    }
    const cash1 = (await state(page)).cash;
    check("ăn quỵt: chạm khách chạy thu được tiền + thưởng", caught, `cash ${cash0}->${cash1}`);
  });

  await guard("thời tiết đổi + banner + qua ngày tổng kết", async () => {
    for (const [w, re] of [["mua", /mưa/i], ["nang-gat", /Nắng gắt/]]) {
      await H(page, (ww) => { window.__hangrong.store.s.weather = ww; window.__hangrong.game.refreshHud(); }, w);
      await sleep(450);
      const banner = await H(page, () => ({
        text: document.getElementById("event-banner").textContent,
        shown: document.getElementById("event-banner").style.display === "block",
        clock: document.getElementById("hud-clock").textContent,
      }));
      check(`thời tiết ${w}: banner + đồng hồ HUD cập nhật`, banner.shown && re.test(banner.text),
        `banner="${banner.text.slice(0, 60)}" clock="${banner.clock}"`);
      if (w === "mua") await shot(page, "rain");
    }
    const day0 = (await state(page)).day;
    const mul0 = await H(page, () => JSON.stringify(window.__hangrong.store.s.marketMul));
    await H(page, () => window.__hangrong.endDay()); await sleep(1000);
    const st = await state(page);
    const txt = await modalText(page);
    const mul1 = await H(page, () => JSON.stringify(window.__hangrong.store.s.marketMul));
    const weather = await H(page, () => window.__hangrong.store.s.weather);
    check("qua ngày: ngày+1, modal tổng kết doanh thu, giá chợ biến động lại, thời tiết hợp lệ",
      st.day === day0 + 1 && /Doanh thu/.test(txt) && mul0 !== mul1 && ["nang", "nang-gat", "mua"].includes(weather),
      `day ${day0}->${st.day} weather=${weather}`);
    await shot(page, "endday");
    await closeModal(page);
  });

  await guard("thời trang: mua/mặc/tháo chỉ số đổi", async () => {
    await H(page, () => window.__hangrong.setCash(900000));
    const b0 = await H(page, () => window.__hangrong.store.beauty);
    await openPanel(page, "fashion");
    await clickSel(page, '[data-act="buy-fashion"][data-id="kinh-ram"]'); await sleep(800);
    const b1 = await H(page, () => window.__hangrong.store.beauty);
    check("thời trang: mua kính râm tự mặc, Beauty +12", b1 === b0 + 12, `beauty ${b0}->${b1}`);
    await shot(page, "fashion");
    await openPanel(page, "fashion");
    await clickSel(page, '[data-act="equip"][data-id="kinh-ram"]'); await sleep(600); // tháo
    const b2 = await H(page, () => window.__hangrong.store.beauty);
    await openPanel(page, "fashion");
    await clickSel(page, '[data-act="equip"][data-id="kinh-ram"]'); await sleep(600); // mặc lại
    const b3 = await H(page, () => window.__hangrong.store.beauty);
    check("thời trang: tháo/mặc lại chỉ số giảm/tăng tương ứng", b2 === b0 && b3 === b1,
      `beauty mua=${b1} thao=${b2} macLai=${b3}`);
    await closePanel(page);
  });

  await guard("Bụi Đời đấu NPC qua panel", async () => {
    await openPanel(page, "buidoi");
    const body = await page.textContent("#panel-body");
    check("Bụi Đời panel: liệt kê đối thủ + chỉ số người chơi", /Tý Chuột/.test(body) && /Damage|⚔️/.test(body),
      body.slice(0, 120).replace(/\n/g, " "));
    await clickSel(page, '[data-act="battle-npc"][data-id="ty-chuot"]');
    const seen = await waitFn(page, () => document.getElementById("modal-wrap").style.display === "flex", 20000);
    await sleep(500);
    const txt = await modalText(page);
    check("Bụi Đời: đấu Tý Chuột ra log từng lượt + kết quả", seen && /Lượt/.test(txt),
      txt.slice(0, 110).replace(/\n/g, " "));
    await shot(page, "buidoi");
    await closeModal(page);
    await H(page, () => window.__hangrong.switchArea("street")); await sleep(900);
  });

  await guard("hàng xóm: thăm/tặng/oẳn tù tì/trông hộ/trêu/hồ sơ", async () => {
    await openPanel(page, "neighbors");
    const body = await page.textContent("#panel-body");
    check("hàng xóm panel: 5 hàng xóm + đủ nút tương tác",
      /Cô Ba/.test(body) && (await H(page, () => document.querySelectorAll('[data-act="neighbor"]').length)) >= 30, "");
    await shot(page, "neighbors");
    const visits0 = await H(page, () => window.__hangrong.store.s.totals.visits);
    await clickSel(page, '[data-act="neighbor"][data-id="co-ba"][data-sub="visit"]'); await sleep(800);
    const visits1 = await H(page, () => window.__hangrong.store.s.totals.visits);
    check("hàng xóm thăm: visits+1 + modal chào", visits1 === visits0 + 1 && (await modalOpen(page)),
      `visits ${visits0}->${visits1}`);
    await closeModal(page);
    const gifts0 = await H(page, () => window.__hangrong.store.s.totals.gifts);
    await openPanel(page, "neighbors");
    await clickSel(page, '[data-act="neighbor"][data-id="co-ba"][data-sub="gift"]'); await sleep(800);
    const gifts1 = await H(page, () => window.__hangrong.store.s.totals.gifts);
    check("hàng xóm tặng quà: gifts+1", gifts1 === gifts0 + 1, `gifts ${gifts0}->${gifts1}`);
    await openPanel(page, "neighbors");
    await clickSel(page, '[data-act="neighbor"][data-id="anh-tu"][data-sub="oantuti"]'); await sleep(700);
    const oanSeen = await modalOpen(page);
    const cashOan0 = (await state(page)).cash;
    await clickSel(page, "#modal-btns .btn.primary"); await sleep(900);
    const cashOan1 = (await state(page)).cash;
    check("hàng xóm oẳn tù tì: modal ra chiêu + phân xử tiền (thắng +20k/thua -10k/hòa 0)",
      oanSeen && [20000, -10000, 0].includes(cashOan1 - cashOan0), `cash delta=${cashOan1 - cashOan0}`);
    const cashHelp0 = (await state(page)).cash;
    await openPanel(page, "neighbors");
    await clickSel(page, '[data-act="neighbor"][data-id="chi-nam"][data-sub="help"]'); await sleep(900);
    const cashHelp1 = (await state(page)).cash;
    check("hàng xóm trông hàng hộ: nhận hoa hồng", cashHelp1 > cashHelp0, `cash ${cashHelp0}->${cashHelp1}`);
    await openPanel(page, "neighbors");
    await clickSel(page, '[data-act="neighbor"][data-id="chu-sau"][data-sub="tease"]'); await sleep(700);
    check("hàng xóm trêu chọc: modal phản ứng", await modalOpen(page), (await modalText(page)).slice(0, 70));
    await closeModal(page);
    await openPanel(page, "neighbors");
    await clickSel(page, '[data-act="neighbor"][data-id="ba-bay"][data-sub="profile"]'); await sleep(700);
    const prof = await modalText(page);
    check("hàng xóm hồ sơ: modal cấp/danh tiếng/thân thiện", /Cấp/.test(prof) && /Thân thiện/.test(prof),
      prof.slice(0, 90).replace(/\n/g, " "));
    await closeModal(page); await closePanel(page);
  });

  await guard("nhiệm vụ + thành tựu: panel + nhận thưởng", async () => {
    await H(page, () => {
      const s = window.__hangrong.store.s;
      s.today.served = 15; s.today.rao = 3; s.totals.gifts = 10;
      window.__hangrong.store.save();
    });
    await openPanel(page, "quests");
    const body = await page.textContent("#panel-body");
    check("nhiệm vụ panel: nhiệm vụ ngày + thành tựu + tiến độ",
      /Nhiệm vụ ngày/.test(body) && /Thành tựu/.test(body), body.slice(0, 110).replace(/\n/g, " "));
    await shot(page, "quests");
    const cash0 = (await state(page)).cash;
    await clickSel(page, '[data-act="claim-quest"][data-id="q-serve"]'); await sleep(800);
    const cash1 = (await state(page)).cash;
    check("nhiệm vụ: nhận thưởng q-serve +50.000", cash1 === cash0 + 50000, `cash ${cash0}->${cash1}`);
    await openPanel(page, "quests");
    await clickSel(page, '[data-act="claim-ach"][data-id="a-gift10"]'); await sleep(800);
    const cash2 = (await state(page)).cash;
    check("thành tựu: nhận thưởng a-gift10 +80.000", cash2 === cash1 + 80000, `cash ${cash1}->${cash2}`);
    await closePanel(page);
  });

  await guard("xếp hạng + hồ sơ + chụp gian hàng (offline)", async () => {
    await openPanel(page, "ranking");
    const rank = await page.textContent("#panel-body");
    check("xếp hạng offline: hiện doanh thu của mình + ghi chú cần online",
      /Doanh thu hôm nay/.test(rank) && /offline/i.test(rank), rank.slice(0, 130).replace(/\n/g, " "));
    await shot(page, "ranking");
    await openPanel(page, "profile");
    const prof = await page.textContent("#panel-body");
    check("hồ sơ: 6 chỉ số Beauty/Intelligence/Health/Damage/Defense/Reputation",
      ["Beauty", "Intelligence", "Health", "Damage", "Defense", "Reputation"].every((k) => prof.includes(k)),
      prof.slice(0, 150).replace(/\n/g, " "));
    await shot(page, "profile");
    const dl = page.waitForEvent("download", { timeout: 6000 }).catch(() => null);
    await clickSel(page, '[data-act="photo"]');
    const download = await dl;
    await sleep(600);
    const toast = await page.textContent("#toast").catch(() => "");
    check("hồ sơ: chụp gian hàng tải PNG về", Boolean(download) || /Đã chụp/.test(toast || ""),
      `download=${download ? await download.suggestedFilename() : "none"} toast="${(toast || "").slice(0, 50)}"`);
    await closePanel(page);
  });

  await guard("cài đặt: âm thanh/nhạc/dark/cỡ chữ/i18n EN-VI/toàn màn hình", async () => {
    await openPanel(page, "settings");
    await shot(page, "settings");
    const sound0 = await H(page, () => window.__hangrong.store.s.soundOn);
    await clickSel(page, '[data-act="sound"]'); await sleep(500);
    const sound1 = await H(page, () => window.__hangrong.store.s.soundOn);
    await openPanel(page, "settings");
    await clickSel(page, '[data-act="sound"]'); await sleep(500);
    const sound2 = await H(page, () => window.__hangrong.store.s.soundOn);
    check("cài đặt âm thanh: tắt/bật lưu state", sound1 === !sound0 && sound2 === sound0,
      `soundOn ${sound0}->${sound1}->${sound2}`);
    await openPanel(page, "settings");
    await clickSel(page, '[data-act="music"]'); await sleep(600);
    const musicState = await H(page, () => document.getElementById("music-state")?.textContent);
    check("cài đặt nhạc nền: bật được (nhãn đổi)", musicState === "Bật", `music=${musicState}`);
    await clickSel(page, '[data-act="music"]'); await sleep(400);
    await clickSel(page, '[data-act="dark"]'); await sleep(400);
    const dark = await H(page, () => document.body.classList.contains("dark"));
    await shot(page, "settings-dark");
    await clickSel(page, '[data-act="dark"]'); await sleep(300);
    check("cài đặt dark: panel tối bật/tắt", dark === true, `body.dark=${dark}`);
    const fs0 = await H(page, () => getComputedStyle(document.documentElement).getPropertyValue("--fs"));
    await clickSel(page, '[data-act="font-inc"]'); await sleep(350);
    const fs1 = await H(page, () => document.documentElement.style.getPropertyValue("--fs"));
    await clickSel(page, '[data-act="font-dec"]'); await sleep(350);
    const fs2 = await H(page, () => document.documentElement.style.getPropertyValue("--fs"));
    check("cài đặt cỡ chữ: A+ tăng, A- giảm", fs1 !== fs2 && parseFloat(fs1) > parseFloat(fs2),
      `--fs goc=${fs0} A+=${fs1} A-=${fs2}`);
    await openPanel(page, "settings");
    await clickSel(page, '[data-act="lang"][data-id="en"]'); await sleep(700);
    const sellEn = await page.textContent("#sell-label");
    const titleEn = await page.textContent("#panel-title");
    check("i18n EN: nhãn BÁN -> SELL", sellEn === "SELL", `sell=${sellEn} panelTitle=${titleEn}`);
    await openPanel(page, "settings");
    await clickSel(page, '[data-act="lang"][data-id="vi"]'); await sleep(700);
    const sellVi = await page.textContent("#sell-label");
    check("i18n VI: nhãn quay lại BÁN", sellVi === "BÁN", `sell=${sellVi}`);
    await openPanel(page, "settings");
    await clickSel(page, '[data-act="fullscreen"]'); await sleep(900);
    const fsEl = await H(page, () => Boolean(document.fullscreenElement));
    const toastFs = await page.textContent("#toast").catch(() => "");
    check("cài đặt toàn màn hình: vào fullscreen hoặc toast báo không cho",
      fsEl || /toàn màn hình/i.test(toastFs || ""), `fullscreenElement=${fsEl} toast="${(toastFs || "").slice(0, 50)}"`);
    if (fsEl) await H(page, () => document.exitFullscreen()).catch(() => {});
    await closePanel(page);
  });

  await guard("xã hội panel offline: 7 tab render + ghi chú offline", async () => {
    await openPanel(page, "social", "friends");
    await sleep(700);
    const tabs = await H(page, () => [...document.querySelectorAll("#panel-tabs [data-tab]")].map((b) => b.dataset.tab));
    check("xã hội: đủ 7 tab bạn/hội/cặp đôi/thư/chợ/PvP/feed", tabs.length === 7, tabs.join(","));
    for (const tab of tabs) {
      await clickSel(page, `#panel-tabs [data-tab="${tab}"]`); await sleep(650);
      const body = await page.textContent("#panel-body");
      check(`xã hội tab ${tab} (offline): render nội dung, không trắng`,
        body.trim().length > 40, body.slice(0, 90).replace(/\n/g, " "));
      if (tab === "pvp") await shot(page, "social-pvp-offline");
    }
    // Cặp đôi NPC: thân thiện >=10 thì ghép đôi được ngay cả offline
    await H(page, () => { window.__hangrong.store.s.friendliness["co-ba"] = 12; window.__hangrong.store.save(); });
    await openPanel(page, "social", "couple"); await sleep(600);
    await clickSel(page, '[data-act="couple-npc"][data-id="co-ba"]'); await sleep(800);
    const toast = await page.textContent("#toast").catch(() => "");
    check("cặp đôi NPC: tỏ tình hàng xóm thân thiện>=10 thành công",
      /ghép đôi|đồng ý/.test(toast || ""), `toast="${(toast || "").slice(0, 80)}"`);
    await closePanel(page);
  });

  await guard("chat offline: gửi/NPC trả lời/lệnh /help/đổi kênh/ẩn hiện", async () => {
    await page.fill("#chat-input", `Chào phố ${TAG}`);
    await clickSel(page, "#chat-send"); await sleep(1800);
    const log1 = await page.textContent("#chat-log");
    check("chat offline: tin của mình + NPC trả lời", log1.includes(`Chào phố ${TAG}`) && log1.length > 60,
      log1.slice(-160).replace(/\n/g, " "));
    await page.fill("#chat-input", "/help");
    await page.keyboard.press("Enter"); await sleep(700);
    const log2 = await page.textContent("#chat-log");
    check("chat lệnh /help: hiện hướng dẫn lệnh", /\/rao/.test(log2), log2.slice(-140).replace(/\n/g, " "));
    await clickSel(page, '[data-chan="area"]'); await sleep(500);
    const chan = await H(page, () => window.__hangrong.ui().chatChannel);
    await clickSel(page, '[data-chan="world"]'); await sleep(400);
    check("chat: đổi kênh Thế giới/Khu phố", chan === "area", `channel=${chan}`);
    await clickSel(page, '[data-chan="hide"]'); await sleep(500);
    const hidden = await H(page, () => document.getElementById("chat-box").classList.contains("hidden"));
    await clickSel(page, "#chat-toggle"); await sleep(500);
    const shown = await H(page, () => !document.getElementById("chat-box").classList.contains("hidden"));
    check("chat: ẩn/hiện khung chat", hidden && shown, `hidden=${hidden} shown=${shown}`);
  });

  await guard("PWA manifest + SW + IndexedDB", async () => {
    const manifest = await H(page, async () => {
      const r = await fetch("manifest.webmanifest");
      const j = await r.json();
      const iconOk = [];
      for (const ic of j.icons ?? []) { const ir = await fetch(ic.src); iconOk.push(ir.ok); }
      return { ok: r.ok, name: j.short_name ?? j.name, icons: (j.icons ?? []).length, iconOk, display: j.display };
    });
    check("PWA manifest: tải được, có icon 192/512 fetch 200",
      manifest.ok && manifest.icons >= 2 && manifest.iconOk.every(Boolean), JSON.stringify(manifest));
    const sw = await H(page, async () => {
      if (!("serviceWorker" in navigator)) return "unsupported";
      const reg = await navigator.serviceWorker.getRegistration();
      return reg ? (reg.active ? "active" : "registered") : "none";
    });
    check("PWA service worker: đã đăng ký/active", sw === "active" || sw === "registered", sw);
    const idb = await H(page, () => window.__hangrong.idbTest());
    check("IndexedDB: ghi/đọc lại được", idb === true, "");
  });

  await guard("lưu tiến trình: tải lại trang còn tiền/tên, nút Chơi tiếp", async () => {
    await H(page, () => window.__hangrong.setCash(777000));
    const name0 = await H(page, () => window.__hangrong.store.s.name);
    await page.reload({ waitUntil: "load" });
    await waitFn(page, () => Boolean(window.__hangrong), 30000);
    await sleep(1100);
    const contVisible = await H(page, () => !document.getElementById("btn-continue").classList.contains("hidden"));
    check("lưu: reload xong menu hiện Chơi tiếp", contVisible, "");
    await clickSel(page, "#btn-continue"); await sleep(1600);
    const st = await state(page);
    const name1 = await H(page, () => window.__hangrong.store.s.name);
    check("lưu: Chơi tiếp giữ nguyên tiền + tên nhân vật",
      st.cash === 777000 && name1 === name0 && !st.online, `cash=${st.cash} name=${name1}`);
    await shot(page, "reload-continue");
  });

  check("offline: console/page errors = 0", page.errors.length === 0,
    page.errors.slice(0, 4).join(" | ") || "0 lỗi");
  await ctx.close();
}

// ============================================================ MOBILE ====
await guard("mobile 390px", async () => {
  const { ctx, page } = await newPage({ width: 390, height: 844 });
  await page.goto(`${BASE}/?ws=ws://127.0.0.1:9/ws`, { waitUntil: "load" });
  await waitFn(page, () => Boolean(window.__hangrong), 30000);
  await sleep(1000);
  await H(page, (n) => window.__hangrong.createAndStart(n), `Mobile ${TAG}`);
  await sleep(1800);
  await H(page, () => window.__hangrong.spawnCustomer("VIP", "banh-mi"));
  await sleep(700);
  await shot(page, "mobile-street");
  const ov1 = await H(page, () => document.documentElement.scrollWidth - window.innerWidth);
  check("mobile 390: phố không tràn ngang", ov1 <= 0, `overflow=${ov1}px`);
  await openPanel(page, "stall"); await sleep(600);
  await shot(page, "mobile-stall");
  const ov2 = await H(page, () => document.documentElement.scrollWidth - window.innerWidth);
  check("mobile 390: panel gian hàng không tràn ngang", ov2 <= 0, `overflow=${ov2}px`);
  check("mobile: console/page errors = 0", page.errors.length === 0,
    page.errors.slice(0, 4).join(" | ") || "0 lỗi");
  await ctx.close();
});

// ============================================================ ONLINE ====
await guard("online 2 client", async () => {
  const A = await newPage({ width: 960, height: 540 });
  const B = await newPage({ width: 960, height: 540 });
  const nameA = `ProbeA${TAG}`, nameB = `ProbeB${TAG}`;
  await A.page.goto(`${BASE}/`, { waitUntil: "load" });
  await B.page.goto(`${BASE}/`, { waitUntil: "load" });
  await waitFn(A.page, () => Boolean(window.__hangrong), 30000);
  await waitFn(B.page, () => Boolean(window.__hangrong), 30000);
  await sleep(800);
  await H(A.page, (n) => window.__hangrong.createAndStart(n), nameA);
  await H(B.page, (n) => window.__hangrong.createAndStart(n), nameB);
  const onA = await waitFn(A.page, () => window.__hangrong.state().online, 20000);
  const onB = await waitFn(B.page, () => window.__hangrong.state().online, 20000);
  check("online: 2 client nối server", onA && onB, `A=${onA} B=${onB} (server ${BASE})`);
  if (!onA || !onB) { await A.ctx.close(); await B.ctx.close(); return; }
  await sleep(1200);

  await H(A.page, () => window.__hangrong.movePlayer(6, 1.5));
  const seen = await waitFn(B.page, (n) => {
    const a = [...window.__hangrong.online.players.values()].find((p) => p.name === n);
    return a && Math.abs(a.x - 6) < 0.6 && Math.abs(a.z - 1.5) < 0.6;
  }, 30000).catch(() => false);
  // waitFn không truyền arg cho expr dạng hàm có tham số -> kiểm tay vòng lặp
  let remote = null;
  for (let i = 0; i < 30 && !remote; i++) {
    remote = await H(B.page, (n) => {
      const a = [...window.__hangrong.online.players.values()].find((p) => p.name === n);
      return a && Math.abs(a.x - 6) < 0.6 ? { x: a.x, z: a.z } : null;
    }, nameA);
    if (!remote) await sleep(700);
  }
  const stB = await state(B.page);
  check("online: thấy nhau + vị trí đồng bộ sai số nhỏ",
    stB.remotes >= 1 && Boolean(remote),
    `remotes=${stB.remotes} B thấy A tại ${remote ? `(${remote.x.toFixed(2)},${remote.z.toFixed(2)})` : "không thấy"} (đích 6,1.5)`);
  await shot(B.page, "online-see");

  await H(A.page, (t) => window.__hangrong.chat(t), `Chào cả phố ${TAG}!`);
  await sleep(1500);
  const bChat = await B.page.textContent("#chat-log");
  check("online chat thế giới A->B", (bChat || "").includes(`Chào cả phố ${TAG}`), "");

  // Kết bạn qua panel tìm kiếm của A + hook respond của B
  await openPanel(A.page, "social", "friends"); await sleep(900);
  await A.page.fill("#friend-search", nameB).catch(() => {});
  await clickSel(A.page, '[data-act="friend-search"]'); await sleep(1200);
  const searchHtml = await H(A.page, () => document.getElementById("friend-search-result")?.innerHTML ?? "");
  check("online tìm người chơi qua panel", searchHtml.includes(nameB), searchHtml.slice(0, 120));
  await clickSel(A.page, `[data-act="friend-request"][data-id="${nameB}"]`); await sleep(900);
  await closePanel(A.page);
  await H(B.page, (n) => window.__hangrong.social("friendRespond", { target: n, accept: true }), nameA);
  await sleep(900);
  const friendsA = await H(A.page, () => window.__hangrong.social("friends"));
  const friendNames = (friendsA?.friends || []).map((f) => f.name);
  check("online kết bạn: mời + nhận -> danh sách bạn có nhau", friendNames.includes(nameB), JSON.stringify(friendNames));

  await H(A.page, (n) => { window.__hangrong.setChannel("dm", n); }, nameB);
  await H(A.page, (t) => window.__hangrong.chat(t), `Nhắn riêng ${TAG}`);
  await sleep(1300);
  await H(B.page, (n) => window.__hangrong.setChannel("dm", n), nameA);
  await sleep(500);
  const bDm = await B.page.textContent("#chat-log");
  check("online DM A->B", (bDm || "").includes(`Nhắn riêng ${TAG}`), "");
  await H(A.page, () => window.__hangrong.setChannel("world"));
  await H(B.page, () => window.__hangrong.setChannel("world"));

  const rateRes = await H(A.page, (n) => window.__hangrong.social("rate", { target: n, stars: 5, comment: "Gian đẹp!" }), nameB);
  check("online đánh giá gian hàng bạn (5 sao)", rateRes?.ok !== false, JSON.stringify(rateRes)?.slice(0, 120));
  const teaseRes = await H(A.page, (n) => window.__hangrong.social("tease", { target: n }), nameB);
  check("online trêu bạn", teaseRes?.ok !== false, JSON.stringify(teaseRes)?.slice(0, 120));

  const fraud = await H(A.page, () => window.__hangrong.online.tx("sell", "giay-the-thao", 1, 999999));
  check("online gian lận bị server từ chối (bán món không có kho)", fraud.ok === false, `reason=${fraud.reason}`);

  // Bán thật online -> leaderboard
  await H(A.page, () => { window.__hangrong.movePlayer(0, 1.4); });
  await H(A.page, () => window.__hangrong.buy("tra-da", 5)); await sleep(900);
  await H(A.page, () => window.__hangrong.spawnCustomer("Normal", "tra-da")); await sleep(500);
  await H(A.page, () => window.__hangrong.serve());
  let servedA = 0;
  for (let i = 0; i < 40 && servedA < 1; i++) { await sleep(800); servedA = (await state(A.page)).today.served; }
  let lb = [];
  for (let i = 0; i < 25; i++) {
    lb = await H(B.page, () => window.__hangrong.online.leaderboard);
    if (Array.isArray(lb) && lb.some((r) => r.name === nameA && r.revenue > 0)) break;
    await sleep(800);
  }
  check("online bán thật + leaderboard cập nhật doanh thu",
    servedA >= 1 && lb.some((r) => r.name === nameA && r.revenue > 0),
    `served=${servedA} lb=${JSON.stringify(lb).slice(0, 160)}`);

  // Tặng quà qua thư + nhận
  const bStock0 = (await state(B.page)).inventory["tra-da"] ?? 0;
  await H(A.page, (n) => window.__hangrong.social("mailSend", {
    target: n, subject: `Quà ${"probe"}`, body: "Tặng ly trà đá", itemId: "tra-da", qty: 1, cash: 0,
  }), nameB);
  await sleep(900);
  const mailB = await H(B.page, () => window.__hangrong.social("mailList"));
  const mail = (mailB?.mail || []).find((m) => !m.claimed && m.itemId === "tra-da");
  check("online thư quà tới hộp thư B", Boolean(mail), `mail=${(mailB?.mail || []).length}`);
  if (mail) {
    await H(B.page, (id) => window.__hangrong.social("mailClaim", { id }), mail.id);
    await sleep(1000);
    const bStock1 = (await state(B.page)).inventory["tra-da"] ?? 0;
    check("online nhận quà thư: kho B +1 trà đá", bStock1 === bStock0 + 1, `tra-da ${bStock0}->${bStock1}`);
  }

  // Chợ người chơi: rao -> mua; rao nữa -> hủy
  await H(A.page, () => window.__hangrong.social("marketSell", { itemId: "tra-da", qty: 2, price: 20000 }));
  await sleep(900);
  const listings = await H(B.page, () => window.__hangrong.social("marketList"));
  const listing = (listings?.listings || []).find((l) => l.seller === nameA);
  check("chợ người chơi: A rao bán, B thấy listing", Boolean(listing), `listings=${(listings?.listings || []).length}`);
  if (listing) {
    const bCash0 = (await state(B.page)).cash;
    const buyRes = await H(B.page, (id) => window.__hangrong.social("marketBuy", { listingId: id, txId: `probeall-${Date.now()}` }), listing.id);
    await sleep(1000);
    const bCash1 = (await state(B.page)).cash;
    check("chợ người chơi: B mua trừ đúng 20.000", buyRes?.ok !== false && bCash1 === bCash0 - 20000,
      `cash ${bCash0}->${bCash1} res=${JSON.stringify(buyRes)?.slice(0, 100)}`);
  }
  await H(A.page, () => window.__hangrong.social("marketSell", { itemId: "tra-da", qty: 1, price: 15000 }));
  await sleep(900);
  const listings2 = await H(A.page, () => window.__hangrong.social("marketList"));
  const mine = (listings2?.listings || []).find((l) => l.seller === nameA);
  if (mine) {
    const cancelRes = await H(A.page, (id) => window.__hangrong.social("marketCancel", { listingId: id }), mine.id);
    check("chợ người chơi: hủy rao hoàn hàng", cancelRes?.ok !== false, JSON.stringify(cancelRes)?.slice(0, 100));
  } else check("chợ người chơi: hủy rao hoàn hàng", false, "không thấy listing của A để hủy");

  // Feed
  await H(A.page, (t) => window.__hangrong.social("feedPost", { text: t }), `khoe gian hàng ${TAG}`);
  await sleep(900);
  const feed = await H(B.page, () => window.__hangrong.social("feedList"));
  check("feed bạn bè: B thấy bài đăng của A",
    (feed?.feed || []).some((f) => (f.text || "").includes(TAG)),
    `feed=${(feed?.feed || []).length} bài`);

  // Oẳn tù tì PvP
  await H(A.page, (n) => window.__hangrong.social("rpsPlay", { target: n, choice: 1, bet: 10000 }), nameB);
  await sleep(600);
  await H(B.page, (n) => window.__hangrong.social("rpsPlay", { target: n, choice: 0, bet: 10000 }), nameA);
  await sleep(1800);
  const aModal = await modalText(A.page);
  check("PvP oẳn tù tì: phân xử + modal kết quả (Búa thắng Kéo)",
    /thắng|Búa/.test(aModal || ""), (aModal || "").slice(0, 90).replace(/\n/g, " "));
  await closeModal(A.page); await closeModal(B.page);

  // Bụi Đời PvP
  const stats = { damage: 20, defense: 10, health: 120, beauty: 15, intelligence: 15 };
  await H(A.page, ([n, s]) => window.__hangrong.social("battleReady", { target: n, stats: s }), [nameB, stats]);
  await sleep(600);
  await H(B.page, ([n, s]) => window.__hangrong.social("battleReady", { target: n, stats: s }), [nameA, stats]);
  await sleep(2200);
  const battleModalA = await modalText(A.page);
  const battleModalB = await modalText(B.page);
  check("PvP Bụi Đời: cả hai sẵn sàng -> có kết quả trận",
    /Lượt|thắng|thua/i.test(battleModalA || "") || /Lượt|thắng|thua/i.test(battleModalB || ""),
    `A="${(battleModalA || "").slice(0, 70).replace(/\n/g, " ")}" B="${(battleModalB || "").slice(0, 70).replace(/\n/g, " ")}"`);
  await closeModal(A.page); await closeModal(B.page);

  // Hội buôn: tạo (nạp tiền qua earn), gia nhập, đóng quỹ, info, chat hội, rời
  await H(A.page, async () => { for (let i = 0; i < 4; i++) await window.__hangrong.online.tx("earn", "", 1, 200000); });
  await sleep(800);
  const guildName = `HoiProbe${TAG}`;
  const guildRes = await H(A.page, (n) => window.__hangrong.social("guildCreate", { name: n, color: "#e8572a" }), guildName);
  check("hội: A tạo hội", guildRes?.ok !== false, JSON.stringify(guildRes)?.slice(0, 120));
  const joinRes = await H(B.page, (n) => window.__hangrong.social("guildJoin", { name: n }), guildName);
  check("hội: B gia nhập", joinRes?.ok !== false, JSON.stringify(joinRes)?.slice(0, 120));
  const donateRes = await H(B.page, () => window.__hangrong.social("guildDonate", { amount: 50000 }));
  check("hội: B đóng quỹ 50.000", donateRes?.ok !== false, JSON.stringify(donateRes)?.slice(0, 120));
  const guildInfo = await H(B.page, () => window.__hangrong.social("guildInfo"));
  check("hội: info có quỹ/thành viên/phúc lợi",
    Boolean(guildInfo?.guild) && typeof guildInfo?.welfarePct === "number" && (guildInfo?.members || []).length >= 2,
    `fund=${guildInfo?.guild?.fund} members=${(guildInfo?.members || []).length} welfare=${guildInfo?.welfarePct}%`);
  await openPanel(B.page, "social", "guild"); await sleep(1200);
  const guildPanel = await B.page.textContent("#panel-body");
  check("hội panel: hiện tên hội + thành viên", (guildPanel || "").includes(guildName),
    (guildPanel || "").slice(0, 110).replace(/\n/g, " "));
  await shot(B.page, "online-guild");
  await closePanel(B.page);

  // Cặp đôi online
  const propRes = await H(A.page, (n) => window.__hangrong.social("couplePropose", { target: n }), nameB);
  await sleep(700);
  const respRes = await H(B.page, (n) => window.__hangrong.social("coupleRespond", { target: n, accept: true }), nameA);
  await sleep(900);
  const coupleInfo = await H(A.page, () => window.__hangrong.social("coupleInfo"));
  check("cặp đôi online: tỏ tình + đồng ý -> partner đúng",
    coupleInfo?.partner === nameB,
    `propose=${JSON.stringify(propRes)?.slice(0, 80)} respond=${JSON.stringify(respRes)?.slice(0, 80)} partner=${coupleInfo?.partner}`);
  const giftRes = await H(A.page, () => window.__hangrong.social("coupleGift", { itemId: "tra-da" }));
  check("cặp đôi: tặng quà tăng tình cảm", giftRes?.ok !== false, JSON.stringify(giftRes)?.slice(0, 120));

  // Xếp hạng nhiều hạng mục online
  const rankings = await H(A.page, () => window.__hangrong.social("rankings"));
  check("xếp hạng online: giàu/danh tiếng/Bụi Đời/hội/cặp đôi",
    Boolean(rankings) && ["rich", "reputation", "battle", "guilds", "couples"].every((k) => Array.isArray(rankings[k])),
    `keys=${rankings ? Object.keys(rankings).join(",") : "null"}`);
  await openPanel(A.page, "ranking"); await sleep(1800);
  const rankPanel = await A.page.textContent("#panel-body");
  check("xếp hạng panel online: hiện các hạng mục", /Giàu nhất/.test(rankPanel || ""),
    (rankPanel || "").slice(0, 130).replace(/\n/g, " "));
  await shot(A.page, "online-ranking");
  await closePanel(A.page);

  // Công an dùng chung online
  const police = await H(A.page, () => ({ x: window.__hangrong.online.police?.x, event: window.__hangrong.online.serverEvent?.name ?? null }));
  check("online: server lái công an dùng chung (có tọa độ)", typeof police.x === "number", JSON.stringify(police));

  await shot(A.page, "online-street");
  await A.ctx.close();
  await sleep(2600);
  const stB2 = await state(B.page);
  check("online: A rời -> B thấy biến mất", stB2.remotes === 0, `remotes=${stB2.remotes}`);
  check("online: console/page errors B = 0", B.page.errors.length === 0,
    B.page.errors.slice(0, 4).join(" | ") || "0 lỗi");
  await B.ctx.close();
});

await browser.close();
const total = pass + fail + skip;
log(`\n=== ${pass} PASS / ${fail} FAIL / ${skip} SKIP (tổng ${total}) — base=${BASE} started=${startedAt} finished=${new Date().toISOString()} ===`);
fs.writeFileSync(path.join(HERE, "probe-all-results.txt"), results.join("\n") + "\n");
process.exit(fail ? 1 : 0);
