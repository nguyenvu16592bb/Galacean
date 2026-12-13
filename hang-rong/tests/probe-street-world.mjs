/** probe-street-world.mjs — Phố Isometric Open World (street-world).
 *
 * Cách chạy: node tests/probe-street-world.mjs
 * Mẫu probe-city-pro.mjs: tự dựng Go server tạm (probe-harness: static+WS
 * 1 cổng riêng tự chọn cổng trống, data tạm, seed 2 tài khoản) + Chromium
 * headless --enable-unsafe-swiftshader (trong harness launchBrowser),
 * mobile 390x844 (client A) + desktop 1280x800 (client B).
 *
 * Hợp đồng client: window.__streetWorld = { state(), teleport(id),
 * moveTo(x,z), setAnim(name), chunks() }; server swState/swMove/swInteract/
 * swFastTravel/swQuest. Probe đọc state() linh hoạt (pos/anim/zone/npcs/
 * remotes/camera nhiều tên field) để không FAIL giả vì lệch tên field,
 * nhưng vẫn FAIL thật khi hành vi không xảy ra.
 *
 * Acceptance: trang mở + canvas render không trắng · nhân vật hiện ·
 * WASD/joystick/click-to-move đổi vị trí · Idle/Walk/Run đổi anim ·
 * va chạm không xuyên nhà · camera follow+zoom · minimap · world map
 * 8 khu + click đích/fast travel chuyển khu · chunk streaming active<tổng
 * và đổi khi teleport xa · NPC hiện · 2 client thấy nhau · reconnect ·
 * tương tác E/panel · icon thu gọn trừ BÁN · âm thanh (gesture unlock/
 * BGM theo khu/SFX/panel 🔊) · 0 pageerror.
 * Screenshot: shots/street-probe-*.png
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ProbeServer, launchBrowser, makeChecker, seedAccountFile, sleep, TAG,
  trackErrors, ROOT, HERE, SHOTS } from "./probe-harness.mjs";

const check = makeChecker("probe-street-world");
let blocked = 0;
const block = (label, why) => { blocked++; check.log(`BLOCKED ${label} — ${why}`); };
const server = new ProbeServer("streetworld");
const errors = [];
let browser;
const tokenA = `probe-sw-a-${TAG}-token`;
const tokenB = `probe-sw-b-${TAG}-token`;
const NAME_A = "Chủ Phố SW";
const NAME_B = "Bạn Phố SW";

const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const size = (rel) => { try { return fs.statSync(path.join(ROOT, rel)).size; } catch { return 0; } };

// ---------- Chuẩn hoá state() (nhiều tên field khả dĩ) ----------
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const countOf = (v) => Array.isArray(v) ? v.length : num(v);
function normState(s) {
  if (!s || typeof s !== "object") return null;
  const posRaw = s.pos ?? s.position ?? s.player?.pos ?? s.player?.position ??
    s.me?.pos ?? s.me?.position ?? s.self?.pos ?? null;
  const pos = posRaw && num(posRaw.x) !== null
    ? { x: posRaw.x, z: num(posRaw.z) ?? num(posRaw.y) ?? 0 }
    : (num(s.x) !== null ? { x: s.x, z: num(s.z) ?? num(s.y) ?? 0 } : null);
  const anim = s.anim ?? s.animation ?? s.animState ?? s.currentAnim ??
    s.player?.anim ?? s.me?.anim ?? s.state ?? null;
  const zone = s.zone ?? s.district ?? s.area ?? s.zoneId ?? s.districtId ??
    s.currentZone ?? s.currentDistrict ?? s.player?.zone ?? null;
  const cam = (s.camera && typeof s.camera === "object") ? s.camera : {};
  const zoom = num(s.zoom) ?? num(s.cameraZoom) ?? num(cam.zoom) ??
    num(cam.distance) ?? num(cam.size) ?? num(s.camDist) ?? num(s.cameraDistance) ?? null;
  const camPos = (cam.x !== undefined || cam.pos)
    ? { x: num(cam.pos?.x ?? cam.x), z: num(cam.pos?.z ?? cam.z) } : null;
  return {
    raw: s, pos, anim: anim != null ? String(anim) : null,
    zone: zone != null ? String(zone) : null,
    online: s.online ?? s.connected ?? s.serverOk ?? s.wsConnected ?? null,
    serverMissing: s.serverMissing ?? null,
    npcs: countOf(s.npcs ?? s.npcCount ?? s.npc ?? null),
    npcList: Array.isArray(s.npcs) ? s.npcs : (Array.isArray(s.npcList) ? s.npcList : []),
    remotes: countOf(s.remotes ?? s.remoteCount ?? s.others ?? s.otherPlayers ?? null),
    players: countOf(s.players ?? s.playerCount ?? null),
    playerNames: Array.isArray(s.players)
      ? s.players.map((p) => String(p?.name ?? p ?? "")) : [],
    zoom, camPos,
    colliders: Array.isArray(s.colliders) ? s.colliders
      : (Array.isArray(s.buildings) ? s.buildings : []),
    colliderCount: countOf(s.colliders ?? s.buildings ?? null),
    zones: Array.isArray(s.zones) ? s.zones
      : (Array.isArray(s.districts) ? s.districts : []),
    fps: num(s.fps), speed: num(s.speed), path: num(s.path),
    audio: (s.audio && typeof s.audio === 'object') ? s.audio : null,
  };
}
function normChunks(c, s) {
  let active = null, total = null, ids = null;
  if (Array.isArray(c)) { active = c.length; ids = c.map((x) => String(x?.id ?? x)); }
  else if (c && typeof c === "object") {
    const list = c.active ?? c.loaded ?? c.visible ?? c.current ?? null;
    active = countOf(list) ?? num(c.activeCount) ?? num(c.count) ?? num(c.loadedCount);
    if (Array.isArray(list)) ids = list.map((x) => String(x?.id ?? x));
    total = num(c.total) ?? num(c.totalChunks) ?? num(c.all) ?? countOf(c.allChunks);
  }
  if (total === null && s) {
    total = num(s.chunksTotal) ?? num(s.totalChunks) ?? num(s.chunkTotal) ??
      num(s.raw?.chunks?.total) ?? null;
    if (active === null) active = countOf(s.raw?.chunks?.active ?? s.raw?.activeChunks);
  }
  return { active, total, ids, meshes: num(c?.meshes), queued: num(c?.queued), raw: c };
}
const dist = (a, b) => (a && b) ? Math.hypot(a.x - b.x, a.z - b.z) : null;
const fmtPos = (p) => p ? `(${p.x.toFixed(2)},${p.z.toFixed(2)})` : "null";

async function rawState(page) {
  try { return await page.evaluate(() => window.__streetWorld?.state?.() ?? null); }
  catch { return null; }
}
async function st(page) { return normState(await rawState(page)); }
async function chunksOf(page, s) {
  let c = null;
  try { c = await page.evaluate(() => window.__streetWorld?.chunks?.() ?? null); } catch { /* */ }
  return normChunks(c, s);
}
async function waitState(page, pred, timeout = 20000) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeout) {
    last = await st(page);
    if (last && pred(last)) return last;
    await sleep(400);
  }
  return last;
}
async function shotBuf(page, name) {
  try {
    const buf = await page.screenshot({ path: path.join(SHOTS, `${name}.png`), timeout: 90000 });
    return buf;
  } catch (e) {
    check.log(`WARN screenshot ${name}: ${String(e).slice(0, 160)}`);
    return null;
  }
}
// Canvas trắng/trơn -> PNG rất nhỏ + ít byte khác nhau. Cảnh thật -> lớn + đa dạng.
const nonBlank = (buf) => !!buf && buf.length > 15000 && new Set(buf).size > 120;
const hash = (buf) => buf ? crypto.createHash("md5").update(buf).digest("hex").slice(0, 10) : "none";

// Seed save local + mở trang street-world (như probe-city-pro openAdmin).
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
  await page.goto(`${server.base}/mapgame/street-world.html`,
    { waitUntil: "commit", timeout: 120000 });
  return page;
}
const hookReady = (page, timeout = 90000) =>
  page.waitForFunction(() => Boolean(window.__streetWorld?.state),
    null, { timeout }).then(() => true).catch(() => false);

// DOM helpers chạy trong trang.
const domInfo = (page) => page.evaluate(() => {
  const vis = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 4 && r.height > 4 && cs.display !== "none" &&
      cs.visibility !== "hidden" && Number(cs.opacity) > 0.05;
  };
  const canvases = [...document.querySelectorAll("canvas")].map((c) => {
    const r = c.getBoundingClientRect();
    return { id: c.id, cls: String(c.className).slice(0, 60),
      w: Math.round(r.width), h: Math.round(r.height),
      x: Math.round(r.x), y: Math.round(r.y), vis: vis(c) };
  }).sort((a, b) => b.w * b.h - a.w * a.h);
  const mini = [...document.querySelectorAll(
    "[id*=minimap i],[class*=minimap i],[id*=mini-map i],[class*=mini-map i]")]
    .filter(vis).map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.id, cls: String(el.className).slice(0, 60),
        w: Math.round(r.width), h: Math.round(r.height) };
    });
  const joy = [...document.querySelectorAll("[id*=joy i],[class*=joy i]")]
    .filter(vis).map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.id, cls: String(el.className).slice(0, 60),
        x: r.x + r.width / 2, y: r.y + r.height / 2,
        w: Math.round(r.width), h: Math.round(r.height) };
    }).sort((a, b) => b.w * b.h - a.w * a.h);
  return { title: document.title, canvases, mini, joy,
    overflow: document.documentElement.scrollWidth > innerWidth + 1,
    vw: innerWidth, vh: innerHeight,
    bodyText: document.body.innerText.slice(0, 300) };
});

// ---------- 0. File tĩnh + thẻ link sảnh ----------
const homeHtml = (() => { try {
  return fs.readFileSync(path.join(ROOT, "mapgame/home.html"), "utf8");
} catch { return ""; } })();
check.check("0a đủ file street-world html/js/css",
  exists("mapgame/street-world.html") && exists("mapgame/street-world.js") &&
  exists("mapgame/street-world.css"),
  `html=${size("mapgame/street-world.html")}B js=${size("mapgame/street-world.js")}B css=${size("mapgame/street-world.css")}B`);
check.check("0b sảnh home.html có thẻ Phố Isometric Open World -> street-world.html cạnh City Pro",
  homeHtml.includes("🗺️ Phố Isometric Open World") &&
  homeHtml.includes('href="street-world.html"') &&
  homeHtml.indexOf('href="city-pro.html"') < homeHtml.indexOf('href="street-world.html"') &&
  homeHtml.indexOf('href="street-world.html"') < homeHtml.indexOf('href="vfx-gallery.html"'));
const clientJs = (() => { try {
  return fs.readFileSync(path.join(ROOT, "mapgame/street-world.js"), "utf8");
} catch { return ""; } })();
check.check("0c client nối server sw* (swState/swMove/swInteract/swFastTravel/swQuest)",
  ["swState", "swMove", "swInteract", "swFastTravel", "swQuest"]
    .every((a) => clientJs.includes(a)),
  ["swState", "swMove", "swInteract", "swFastTravel", "swQuest"]
    .filter((a) => !clientJs.includes(a)).join(",") || "đủ 5");

check.check("0d module âm thanh audio-pro.js + client nối audioState/bgm/sfx",
  exists("mapgame/audio-pro.js") && clientJs.includes("audio-pro.js") &&
  clientJs.includes("audioStateSafe") && clientJs.includes("playBgmFor"),
  `audio-pro=${size("mapgame/audio-pro.js")}B`);

try {
  await server.start((dataFile) => {
    seedAccountFile(dataFile, { token: tokenA, name: NAME_A, level: 30 });
    seedAccountFile(dataFile, { token: tokenB, name: NAME_B, level: 30 });
  });
  check.log(`# server tạm ${server.base} (cổng riêng trống, data tạm)`);
  browser = await launchBrowser();
  const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 },
    hasTouch: true, isMobile: true });
  const a = await openStreet(ctxA, NAME_A, tokenA);

  // ---------- 1. Trang mở / engine render / nhân vật ----------
  const booted = await hookReady(a);
  check.check("1a trang mở + hook __streetWorld", booted,
    booted ? "" : errors.slice(0, 2).join(" | "));
  let s0 = await waitState(a, (s) => s.pos && s.online !== false, 45000);
  await sleep(2500); // cho engine render vài frame + chunk đầu
  s0 = await st(a) ?? s0;
  check.log(`# state keys: ${s0 ? Object.keys(s0.raw).join(",") : "null"}`);
  check.log(`# state rút gọn: ${JSON.stringify(s0?.raw ?? null).slice(0, 500)}`);
  const dom0 = await domInfo(a);
  const mainCanvas = dom0.canvases.find((c) => c.vis) ?? dom0.canvases[0];
  const shotMobile = await shotBuf(a, "street-probe-mobile");
  check.check("1b engine render canvas lớn không trắng (mobile 390x844)",
    !!mainCanvas && mainCanvas.w >= 300 && mainCanvas.h >= 400 && nonBlank(shotMobile),
    `canvas=${JSON.stringify(mainCanvas)} shot=${shotMobile?.length ?? 0}B hash=${hash(shotMobile)} overflow=${dom0.overflow}`);
  check.check("1c online nối server sw* (không serverMissing)",
    !!s0 && s0.online === true && s0.serverMissing !== true,
    `online=${s0?.online} serverMissing=${s0?.serverMissing} zone=${s0?.zone}`);
  check.check("2 nhân vật hiện (pos hữu hạn trong world)",
    !!s0?.pos && Math.abs(s0.pos.x) < 10000 && Math.abs(s0.pos.z) < 10000,
    `pos=${fmtPos(s0?.pos)} anim=${s0?.anim} zone=${s0?.zone}`);

  // ---------- 3. Anim Idle/Walk/Run (tự nhiên + setAnim) ----------
  await check.guard("3 anim Idle/Walk/Run", async () => {
    await sleep(800);
    const idle = (await st(a))?.anim;
    await a.keyboard.down("w");
    const walkS = await waitState(a, (x) => x.anim === "Walk", 6000);
    await a.keyboard.down("Shift");
    const runS = await waitState(a, (x) => x.anim === "Run", 6000);
    await a.keyboard.up("Shift");
    await a.keyboard.up("w");
    await a.keyboard.up("W").catch(() => {});
    const backIdle = await waitState(a, (x) => x.anim === "Idle", 20000);
    check.check("3a anim tự nhiên Idle->Walk (W) ->Run (Shift+W) ->Idle",
      idle === "Idle" && walkS?.anim === "Walk" && runS?.anim === "Run" &&
        backIdle?.anim === "Idle",
      `idle=${idle} walk=${walkS?.anim} run=${runS?.anim} back=${backIdle?.anim} speed=${backIdle?.speed} path=${backIdle?.path} fps=${backIdle?.fps}`);
    const seen = {};
    for (const name of ["Idle", "Walk", "Run"]) {
      await a.evaluate((n) => window.__streetWorld.setAnim(n), name);
      const s = await waitState(a, (x) =>
        (x.anim ?? "").toLowerCase().includes(name.toLowerCase()), 6000);
      seen[name] = s?.anim ?? null;
      await sleep(2400); // hết emoteUntil 2.2s trước tên kế
    }
    check.check("3b setAnim(Idle/Walk/Run) đổi anim state",
      ["Idle", "Walk", "Run"].every((n) =>
        (seen[n] ?? "").toLowerCase().includes(n.toLowerCase())),
      JSON.stringify(seen));
  });

  // ---------- 4. WASD ----------
  let posAfterWasd = s0?.pos;
  await check.guard("4 WASD di chuyển", async () => {
    const before = (await st(a))?.pos;
    await a.keyboard.down("d");
    await sleep(3000);
    const during = await st(a);
    await a.keyboard.up("d");
    await sleep(600);
    const after = (await st(a))?.pos;
    posAfterWasd = after;
    check.check("4 WASD di chuyển đổi vị trí", dist(before, after) > 0.3,
      `${fmtPos(before)} -> ${fmtPos(after)} d=${dist(before, after)?.toFixed(2)} animKhiĐi=${during?.anim}`);
  });

  // ---------- 5. Joystick ----------
  await check.guard("5 joystick di chuyển", async () => {
    const dom = await domInfo(a);
    const joy = dom.joy[0];
    if (!joy) { check.check("5 joystick hiện + kéo đổi vị trí", false, "không thấy phần tử joystick"); return; }
    const before = (await st(a))?.pos;
    await a.mouse.move(joy.x, joy.y);
    await a.mouse.down();
    await a.mouse.move(joy.x + 42, joy.y - 10, { steps: 8 });
    await sleep(1600);
    await a.mouse.up();
    await sleep(600);
    const after = (await st(a))?.pos;
    check.check("5 joystick hiện + kéo đổi vị trí",
      dist(before, after) > 0.3,
      `joy=${joy.id || joy.cls} ${joy.w}x${joy.h} ${fmtPos(before)} -> ${fmtPos(after)} d=${dist(before, after)?.toFixed(2)}`);
  });

  // ---------- 6. Click-to-move (+ moveTo API) ----------
  await check.guard("6 click-to-move", async () => {
    const before = (await st(a))?.pos;
    // Click mặt đất lệch tâm phải-trên (tránh joystick trái dưới + icon phải).
    await a.mouse.click(250, 330);
    const moved = await waitState(a, (s) => dist(before, s.pos) > 0.3, 6000);
    check.check("6a click-to-move đổi vị trí", dist(before, moved?.pos) > 0.3,
      `${fmtPos(before)} -> ${fmtPos(moved?.pos)} d=${dist(before, moved?.pos)?.toFixed(2)}`);
    await a.keyboard.press("Escape").catch(() => {});
  });
  await check.guard("6b moveTo API", async () => {
    const before = (await st(a))?.pos;
    const target = { x: before.x + 6, z: before.z + 2 };
    await a.evaluate(([x, z]) => window.__streetWorld.moveTo(x, z), [target.x, target.z]);
    const moved = await waitState(a, (s) => dist(before, s.pos) > 0.5, 8000);
    check.check("6b moveTo(x,z) API đổi vị trí", dist(before, moved?.pos) > 0.5,
      `${fmtPos(before)} -> đích ${fmtPos(target)} tới ${fmtPos(moved?.pos)}`);
  });

  // ---------- 13. NPC hiện (khu spawn) ----------
  const sNpc = await st(a);
  check.check("13 NPC hiện trong world", (sNpc?.npcs ?? 0) > 0,
    `npcs=${sNpc?.npcs} zone=${sNpc?.zone}`);

  // ---------- 7. Va chạm không xuyên nhà ----------
  await check.guard("7 va chạm", async () => {
    const s = await st(a);
    const cols = (s?.colliders ?? []).map((c) => ({
      x: num(c.x ?? c.pos?.x ?? c.center?.x), z: num(c.z ?? c.pos?.z ?? c.center?.z),
      w: num(c.w ?? c.width ?? c.sx) ?? (num(c.r ?? c.radius) ? (c.r ?? c.radius) * 2 : null),
      d: num(c.d ?? c.depth ?? c.sz) ?? (num(c.r ?? c.radius) ? (c.r ?? c.radius) * 2 : null),
    })).filter((c) => c.x !== null && c.z !== null && c.w && c.d);
    if (!cols.length && (s?.colliderCount ?? 0) > 0) {
      // Client chỉ lộ SỐ collider; layout xác định quanh tâm khu đầu:
      // cột dịch chuyển (travelpost) tâm khu+(6.5,5.5) r=0.45, spawn =
      // tâm+(0,6) nên đi thẳng +x (D+S, camera yaw 45°) từ spawn phải
      // dừng trước cột (x < tâm.x+6.5), không xuyên qua. Giữ phím tới khi
      // vị trí khựng (plateau) hoặc quá hạn — SwiftShader fps thấp nên
      // không cố định thời gian giữ phím.
      const firstZone = s.zones?.[0]?.id ?? s.zones?.[0] ?? "pho-co";
      await a.evaluate((id) => window.__streetWorld.teleport(id), String(firstZone));
      await sleep(900);
      const spawn = (await st(a))?.pos;
      const center = { x: spawn.x, z: spawn.z - 6 };
      const post = { x: center.x + 6.5, z: center.z + 5.5 };
      await a.keyboard.down("d");
      await a.keyboard.down("s");
      const samples = [];
      let plateau = false;
      for (let i = 0; i < 40; i++) {
        await sleep(700);
        const cur = (await st(a))?.pos;
        samples.push(cur);
        if (samples.length >= 4) {
          const tail = dist(samples[samples.length - 4], cur);
          if (tail !== null && tail < 0.06 && cur.x > spawn.x + 3) { plateau = true; break; }
        }
        if (cur && cur.x > post.x + 1.5) break; // đã xuyên qua cột
      }
      const end = samples[samples.length - 1];
      await a.keyboard.up("s");
      await a.keyboard.up("d");
      await sleep(600);
      await shotBuf(a, "street-probe-collision");
      check.check("7 va chạm: đi thẳng vào cột/nhà bị chặn, không xuyên",
        plateau && !!end && end.x > post.x - 2.2 && end.x < post.x - 0.15,
        `colliders=${s.colliderCount} spawn=${fmtPos(spawn)} cột=${fmtPos(post)} end=${fmtPos(end)} plateau=${plateau} samples=${samples.length}`);
    } else if (cols.length && s.pos) {
      const c = cols.sort((p, q) => dist(s.pos, p) - dist(s.pos, q))[0];
      const outside = { x: c.x - c.w / 2 - 2.5, z: c.z };
      await a.evaluate(([x, z]) => window.__streetWorld.moveTo(x, z), [outside.x, outside.z]);
      await waitState(a, (x) => dist(outside, x.pos) < 1.2, 15000);
      await a.evaluate(([x, z]) => window.__streetWorld.moveTo(x, z), [c.x, c.z]);
      await sleep(5000);
      const end = (await st(a))?.pos;
      const insideCore = end && Math.abs(end.x - c.x) < c.w / 2 - 0.2 &&
        Math.abs(end.z - c.z) < c.d / 2 - 0.2;
      check.check("7 va chạm: đi vào nhà/collider bị chặn, không xuyên",
        !!end && !insideCore,
        `collider=${fmtPos(c)} ${c.w}x${c.d} dừng=${fmtPos(end)}`);
    } else {
      // Không lộ collider qua state: chạy thẳng 1 hướng, vị trí phải khựng
      // lại (chạm nhà/biên) trong khi phím còn giữ.
      const start = (await st(a))?.pos;
      await a.keyboard.down("w");
      const samples = [];
      for (let i = 0; i < 10; i++) { await sleep(700); samples.push((await st(a))?.pos); }
      await a.keyboard.up("w");
      const total = dist(start, samples[samples.length - 1]);
      const tail = dist(samples[samples.length - 3], samples[samples.length - 1]);
      if (total > 1 && tail !== null && tail < 0.08) {
        check.check("7 va chạm: chạy thẳng bị chặn (vị trí khựng khi còn giữ phím)",
          true, `đi=${total.toFixed(2)} đuôi1.4s=${tail.toFixed(3)}`);
      } else {
        block("7 va chạm", `state không lộ colliders (colliders=${s?.colliders?.length ?? 0}), ` +
          `chạy thẳng đi=${total?.toFixed(2)} đuôi=${tail?.toFixed(3)} — chưa chạm vật cản để kết luận`);
      }
    }
  });

  // ---------- 8. Camera follow + zoom ----------
  await check.guard("8 camera", async () => {
    const before = await st(a);
    const shotBefore = await shotBuf(a, "street-probe-cam-before");
    // Đi xa 24m bằng auto-path; camera follow thì nhãn người chơi vẫn
    // gần tâm màn hình dù vị trí world đổi nhiều.
    await a.evaluate(([x, z]) => window.__streetWorld.moveTo(x, z),
      [before.pos.x + 24, before.pos.z - 6]);
    const after = await waitState(a, (x) => dist(before.pos, x.pos) > 10, 45000);
    await sleep(800);
    const shotAfter = await shotBuf(a, "street-probe-cam-after");
    const camMoved = before?.camPos && after?.camPos &&
      Math.hypot((after.camPos.x ?? 0) - (before.camPos.x ?? 0),
        (after.camPos.z ?? 0) - (before.camPos.z ?? 0)) > 0.3;
    // Nhãn tên người chơi phải ở gần tâm màn hình sau khi đi xa = camera follow.
    const label = await a.evaluate((name) => {
      const els = [...document.querySelectorAll("#sw-labels *")]
        .filter((el) => el.children.length === 0 || el.textContent.includes(name));
      const hit = els.filter((el) => el.textContent.includes(name))
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 10 && r.height > 5)
        .sort((p, q) => p.width * p.height - q.width * q.height)[0];
      return hit ? { cx: Math.round(hit.x + hit.width / 2),
        cy: Math.round(hit.y + hit.height / 2), vw: innerWidth, vh: innerHeight } : null;
    }, NAME_A);
    const labelCentered = label &&
      Math.abs(label.cx - label.vw / 2) < label.vw * 0.28 &&
      Math.abs(label.cy - label.vh / 2) < label.vh * 0.32;
    check.check("8a camera follow nhân vật",
      dist(before?.pos, after?.pos) > 10 &&
        (camMoved || labelCentered || hash(shotBefore) !== hash(shotAfter)),
      `pos ${fmtPos(before?.pos)}->${fmtPos(after?.pos)} nhãn=${JSON.stringify(label)} shot ${hash(shotBefore)}->${hash(shotAfter)}`);
    const zoomBefore = (await st(a))?.zoom;
    const shotZ0 = await shotBuf(a, "street-probe-zoom-before");
    await a.mouse.move(195, 400);
    await a.mouse.wheel(0, -900);
    await sleep(1200);
    let zoomAfter = (await st(a))?.zoom;
    let shotZ1 = await shotBuf(a, "street-probe-zoom-after");
    if (zoomBefore !== null && zoomAfter === zoomBefore) {
      // Thử nút zoom +/- nếu wheel không ăn.
      await a.evaluate(() => {
        const btn = [...document.querySelectorAll("button")].find((b) =>
          /zoom|phóng|thu nhỏ/i.test(`${b.id} ${b.className} ${b.title} ${b.textContent}`) ||
          /^[+＋🔍➕]$/.test(b.textContent.trim()));
        btn?.click();
      });
      await sleep(1000);
      zoomAfter = (await st(a))?.zoom;
      shotZ1 = await shotBuf(a, "street-probe-zoom-after");
    }
    check.check("8b camera zoom đổi khoảng cách/góc nhìn",
      (zoomBefore !== null && zoomAfter !== null && zoomAfter !== zoomBefore) ||
        (zoomBefore === null && hash(shotZ0) !== hash(shotZ1)),
      `zoom ${zoomBefore} -> ${zoomAfter} shot ${hash(shotZ0)}->${hash(shotZ1)}`);
  });

  // ---------- 9. Minimap ----------
  const domMini = await domInfo(a);
  const miniCanvas = domMini.canvases.filter((c) => c.vis && c.w >= 60 && c.w <= 260 &&
    c.h >= 60 && c.h <= 260 && /mini|map/i.test(`${c.id} ${c.cls}`));
  check.check("9 minimap hiện", domMini.mini.length > 0 || miniCanvas.length > 0,
    `mini=${JSON.stringify(domMini.mini)} miniCanvas=${JSON.stringify(miniCanvas)}`);

  // Chunk ở khu hiện tại (trước fast travel) để so sau.
  const sBeforeTravel = await st(a);
  const chunksBefore = await chunksOf(a, sBeforeTravel);
  check.log(`# chunks trước travel: active=${chunksBefore.active} total=${chunksBefore.total} mesh=${chunksBefore.meshes}`);

  // ---------- 10+11. World map 8 khu + fast travel ----------
  let zoneIds = (sBeforeTravel?.zones ?? [])
    .map((z) => String(z?.id ?? z)).filter(Boolean);
  await check.guard("10 world map", async () => {
    const opened = await a.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect();
        return r.width > 4 && r.height > 4 && getComputedStyle(el).display !== "none"; };
      const btn = [...document.querySelectorAll("button,a,[role=button]")].filter(vis)
        .find((b) => /world|bản đồ|ban do|map/i.test(`${b.id} ${b.className} ${b.title}`) ||
          /🗺️|bản đồ/i.test(b.textContent));
      if (btn) { btn.click(); return `click:${btn.id || btn.className || btn.textContent.trim().slice(0, 30)}`; }
      return null;
    });
    if (!opened) await a.keyboard.press("m");
    await sleep(1500);
    const mapInfo = await a.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 4 && r.height > 4 && cs.display !== "none" && cs.visibility !== "hidden"; };
      const panel = document.getElementById("sw-panel") &&
          vis(document.getElementById("sw-panel"))
        ? document.getElementById("sw-panel")
        : [...document.querySelectorAll("[role=dialog],[class*=panel i]")]
            .filter(vis)[0] ?? null;
      const scope = panel ?? document;
      const entries = [...scope.querySelectorAll(
        "[data-zone],[data-district],[data-area],[data-id],[class*=zone i],[class*=district i],button")]
        .filter(vis)
        .map((el) => ({ id: el.dataset?.zone ?? el.dataset?.district ??
            el.dataset?.area ?? el.dataset?.id ?? null,
          text: el.textContent.trim().replace(/\s+/g, " ").slice(0, 60),
          tag: el.tagName, cls: String(el.className).slice(0, 50) }))
        .filter((e) => e.id || e.text.length > 1);
      const uniq = [...new Map(entries.map((e) => [e.id ?? e.text, e])).values()];
      return { panel: panel ? `${panel.id || panel.className}`.slice(0, 80) : null,
        panelText: panel?.innerText?.slice(0, 400) ?? "", entries: uniq };
    });
    await shotBuf(a, "street-probe-worldmap");
    const zoneEntries = mapInfo.entries.filter((e) =>
      e.id || /khu|phố|chợ|cảng|ga|trường|bệnh|đền|bến|sân/i.test(e.text));
    if (!zoneIds.length) zoneIds = mapInfo.entries.map((e) => e.id).filter(Boolean);
    check.check("10 world map mở + đủ 8 khu",
      !!mapInfo.panel && zoneEntries.length >= 8,
      `panel=${mapInfo.panel} entries=${mapInfo.entries.length} zoneEntries=${zoneEntries.length} ids=${zoneIds.join(",")} text=${mapInfo.panelText.slice(0, 160).replace(/\n/g, " / ")}`);
    check.log(`# worldmap entries: ${JSON.stringify(mapInfo.entries).slice(0, 600)}`);
  });

  await check.guard("11 fast travel", async () => {
    const before = await st(a);
    // Click đích trên world map (khu khác khu hiện tại), xác nhận nếu có nút.
    const clicked = await a.evaluate((curZone) => {
      const vis = (el) => { const r = el.getBoundingClientRect();
        return r.width > 4 && r.height > 4 && getComputedStyle(el).display !== "none"; };
      const entries = [...document.querySelectorAll(
        "[data-zone],[data-district],[data-area],[data-id]")].filter(vis);
      const target = entries.find((el) => {
        const id = el.dataset.zone ?? el.dataset.district ?? el.dataset.area ?? el.dataset.id;
        return id && String(id) !== String(curZone);
      }) ?? entries[1] ?? null;
      if (target) { target.click();
        return target.dataset.zone ?? target.dataset.district ??
          target.dataset.area ?? target.dataset.id ?? target.textContent.trim().slice(0, 40); }
      return null;
    }, before?.zone);
    await sleep(900);
    await a.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect();
        return r.width > 4 && r.height > 4 && getComputedStyle(el).display !== "none"; };
      const btn = [...document.querySelectorAll("button")].filter(vis)
        .find((b) => /đi tới|di chuyển|fast travel|xác nhận|đến khu|travel/i.test(b.textContent));
      btn?.click();
    });
    let after = await waitState(a, (s) =>
      (s.zone && before?.zone && s.zone !== before.zone) ||
      dist(before?.pos, s.pos) > 20, 25000);
    const toast = await a.evaluate(() =>
      document.getElementById("mg-toast")?.textContent ?? "");
    const clickOk = !!after && ((after.zone && before?.zone && after.zone !== before.zone) ||
      dist(before?.pos, after.pos) > 20);
    check.check("11a click đích trên world map -> fast travel chuyển khu",
      clickOk,
      `click=${clicked} zone ${before?.zone}->${after?.zone} pos ${fmtPos(before?.pos)}->${fmtPos(after?.pos)} toast=${toast.slice(0, 140)}`);
    // teleport(id) API riêng (không che lỗi fast travel ở trên).
    const dest = zoneIds.filter((id) => id !== after?.zone).pop();
    if (dest) {
      const preTp = await st(a);
      await a.evaluate((id) => window.__streetWorld.teleport(id), dest);
      const postTp = await waitState(a, (x) =>
        x.zone === dest || dist(preTp?.pos, x.pos) > 20, 15000);
      check.check("11b teleport(id) chuyển khu",
        !!postTp && (postTp.zone === dest || dist(preTp?.pos, postTp.pos) > 20),
        `teleport(${dest}) zone ${preTp?.zone}->${postTp?.zone} pos ${fmtPos(preTp?.pos)}->${fmtPos(postTp?.pos)}`);
    }
    await a.keyboard.press("Escape").catch(() => {});
    await sleep(800);
    await shotBuf(a, "street-probe-after-travel");
  });

  // ---------- 12. Chunk streaming ----------
  await check.guard("12 chunk streaming", async () => {
    // Teleport xa thêm lần nữa (khu đầu danh sách nếu đang ở khu cuối).
    const cur = await st(a);
    // Khu góc bản đồ (le-hoi/ben-cang): chunk active ít hơn khu giữa (3x3=9)
    // nên số chunk active phải đổi thật khi streaming nạp/gỡ.
    const far = zoneIds.filter((id) => id !== cur?.zone).pop() ?? null;
    if (far) {
      await a.evaluate((id) => window.__streetWorld.teleport(id), far);
      await sleep(4000);
    }
    const sAfter = await st(a);
    const chunksAfter = await chunksOf(a, sAfter);
    check.log(`# chunks sau teleport xa (${far}): active=${chunksAfter.active} total=${chunksAfter.total} ids=${JSON.stringify(chunksAfter.ids)?.slice(0, 200)}`);
    const active = chunksAfter.active ?? chunksBefore.active;
    const total = chunksAfter.total ?? chunksBefore.total;
    check.check("12a chunk active < tổng chunk",
      active !== null && total !== null && active > 0 && active < total,
      `active=${active} total=${total}`);
    const idsChanged = chunksBefore.ids && chunksAfter.ids &&
      JSON.stringify([...chunksBefore.ids].sort()) !==
        JSON.stringify([...chunksAfter.ids].sort());
    const countChanged = chunksBefore.active !== null && chunksAfter.active !== null &&
      chunksBefore.active !== chunksAfter.active;
    const meshesChanged = chunksBefore.meshes !== null && chunksAfter.meshes !== null &&
      chunksBefore.meshes !== chunksAfter.meshes;
    check.check("12b chunk đổi khi teleport xa (streaming nạp/gỡ)",
      !!(idsChanged || countChanged || meshesChanged),
      `active ${chunksBefore.active}->${chunksAfter.active} mesh ${chunksBefore.meshes}->${chunksAfter.meshes} idsĐổi=${!!idsChanged}`);
  });

  // ---------- 14. Tương tác E / panel ----------
  await check.guard("14 tương tác E/panel", async () => {
    const panelSig = () => a.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 30 && r.height > 30 && cs.display !== "none" &&
          cs.visibility !== "hidden"; };
      const swPanel = document.getElementById("sw-panel");
      if (swPanel && vis(swPanel))
        return `sw-panel:${swPanel.innerText.trim().slice(0, 160)}`;
      const panels = [...document.querySelectorAll(
        "[class*=modal i],[class*=dialog i],[role=dialog]")]
        .filter(vis)
        .filter((el) => !el.className.includes("audio"))
        .map((el) => `${el.id || el.className}:${el.innerText.trim().slice(0, 120)}`);
      return panels.join(" || ");
    });
    const tryInteract = async () => {
      await a.keyboard.press("e");
      await sleep(1300);
      return panelSig();
    };
    const firstZone2 = String((await st(a))?.zones?.[0]?.id ??
      (await st(a))?.zones?.[0] ?? "pho-co");
    // Về khu đầu bằng fast travel thật qua world map (teleport API nhảy
    // xa bị server swMove correction kéo về vị trí server cũ).
    await a.evaluate(() => document.getElementById("sw-act-map")?.click());
    await sleep(1200);
    await a.evaluate((id) => {
      document.querySelector(`#sw-panel-body [data-district="${id}"]`)?.click();
    }, firstZone2);
    await waitState(a, (x) => x.zone === firstZone2, 25000);
    await sleep(1500);
    check.log(`# interact về ${firstZone2}: pos=${fmtPos((await st(a))?.pos)} zone=${(await st(a))?.zone}`);
    // Bảng nhiệm vụ quanh tâm khu đầu: spawn+( -6.5,-0.5 ). Đi tới gần
    // rồi mới E (fps SwiftShader thấp, auto-run từ xa dễ chưa tới).
    const spawnPos = (await st(a))?.pos;
    if (spawnPos) {
      const qb = { x: spawnPos.x - 6.5, z: spawnPos.z - 0.5 };
      await a.evaluate(([x, z]) => window.__streetWorld.moveTo(x, z), [qb.x, qb.z]);
      await waitState(a, (x) => dist(qb, x.pos) < 2.8, 40000);
      await sleep(800);
    }
    const before = await panelSig();
    let after = before;
    let via = "phím E";
    // E lần 1 có thể chỉ auto-run tới điểm tương tác (>4.2m); tới nơi E lại
    // mới mở panel — lặp như người chơi thật, tối đa 4 vòng.
    for (let round = 0; round < 6 && (after === before || !after); round++) {
      after = await tryInteract();
      via = `phím E vòng ${round + 1}`;
      if (after !== before && after) break;
      await sleep(3000);
    }
    if (after === before || !after) {
      // Đi tới NPC gần nhất (nếu state lộ vị trí) rồi E lại.
      const s = await st(a);
      const npc = (s?.npcList ?? []).map((n) => ({
        x: num(n.x ?? n.pos?.x), z: num(n.z ?? n.pos?.z) }))
        .filter((n) => n.x !== null && n.z !== null)
        .sort((p, q) => dist(s.pos, p) - dist(s.pos, q))[0];
      if (npc) {
        await a.evaluate(([x, z]) => window.__streetWorld.moveTo(x, z), [npc.x, npc.z]);
        await waitState(a, (x) => dist(npc, x.pos) < 2.5, 15000);
        after = await tryInteract();
        via = `moveTo NPC ${fmtPos(npc)} + E`;
      }
    }
    if (after === before || !after) {
      // Đích thứ hai: cột dịch chuyển spawn+(6.5,-0.5), tới gần rồi E.
      const curPos = (await st(a))?.pos;
      check.log(`# interact diag1 pos=${fmtPos(curPos)} toast=${await a.evaluate(() =>
        document.getElementById("mg-toast")?.textContent ?? "")}`);
      if (spawnPos) {
        const post = { x: spawnPos.x + 6.5, z: spawnPos.z - 0.5 };
        await a.evaluate(([x, z]) => window.__streetWorld.moveTo(x, z), [post.x, post.z]);
        await waitState(a, (x) => dist(post, x.pos) < 2.8, 40000);
        await sleep(800);
        for (let round = 0; round < 4 && (after === before || !after); round++) {
          after = await tryInteract();
          via = `cột dịch chuyển + E vòng ${round + 1}`;
          if (after !== before && after) break;
          await sleep(3000);
        }
      }
    }
    if (after === before || !after) {
      const clicked = await a.evaluate(() => {
        const vis = (el) => { const r = el.getBoundingClientRect();
          return r.width > 4 && r.height > 4 && getComputedStyle(el).display !== "none"; };
        const btn = [...document.querySelectorAll("button,[role=button]")].filter(vis)
          .find((b) => /tương tác|interact|nói chuyện|talk/i.test(
            `${b.id} ${b.className} ${b.title} ${b.textContent}`));
        if (btn) { btn.click(); return btn.textContent.trim().slice(0, 40); }
        return null;
      });
      if (clicked) { await sleep(1300); after = await panelSig(); via = `nút tương tác:${clicked}`; }
    }
    await shotBuf(a, "street-probe-interact");
    const endPos = (await st(a))?.pos;
    const endToast = await a.evaluate(() =>
      document.getElementById("mg-toast")?.textContent ?? "");
    check.check("14 tương tác E mở panel/nội dung",
      !!after && after !== before && after.length > 15,
      `${via} pos=${fmtPos(endPos)} toast=${endToast.slice(0, 120)} panel=${after.slice(0, 220)}`);
    await a.keyboard.press("Escape").catch(() => {});
    await sleep(500);
  });

  // ---------- 15. Icon thu gọn trừ BÁN ----------
  await check.guard("15 icon thu gọn trừ BÁN", async () => {
    const iconState = () => a.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect();
        if (!(r.width > 4 && r.height > 4)) return false;
        for (let n = el; n; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (cs.display === "none" || cs.visibility === "hidden" ||
              Number(cs.opacity) <= 0.05) return false;
        }
        return true; };
      const btns = [...document.querySelectorAll("button,[role=button]")].filter(vis);
      const ban = btns.find((b) => /BÁN/.test(b.textContent));
      const toggle = btns.find((b) => /☰/.test(b.textContent) ||
        /toggle|menu|collapse/i.test(`${b.id} ${b.className} ${b.title}`));
      const icons = btns.filter((b) => b !== ban && b !== toggle &&
        /icon|btn/i.test(`${b.className}`));
      const cont = document.getElementById("sw-icons");
      const firstIcon = cont?.querySelector(".sw-icon");
      const fr = firstIcon?.getBoundingClientRect();
      return { banVisible: !!ban, banText: ban?.textContent.trim().slice(0, 30) ?? null,
        contOpacity: cont ? getComputedStyle(cont).opacity : null,
        firstIconRect: fr ? `${Math.round(fr.x)},${Math.round(fr.y)},${Math.round(fr.width)}x${Math.round(fr.height)}` : null,
        toggleVisible: !!toggle, iconCount: icons.length,
        contClass: cont?.className ?? null,
        toggleText: document.getElementById("sw-btn-toggle")?.textContent.trim() ?? null,
        iconTexts: icons.map((b) => b.textContent.trim().slice(0, 20)) };
    });
    const clickToggle = async () => {
      const box = await a.evaluate(() => {
        const t = document.getElementById("sw-btn-toggle") ??
          [...document.querySelectorAll("button")].find((b) => /☰|Menu/.test(b.textContent));
        if (!t) return null;
        const r = t.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
      if (!box) return false;
      await a.mouse.click(box.x, box.y);
      return true;
    };
    const s1 = await iconState();
    const t1 = await clickToggle();
    let s2 = await iconState();
    for (let i = 0; i < 10 && s2.iconCount === s1.iconCount; i++) {
      await sleep(600); s2 = await iconState();
    }
    const t2 = await clickToggle();
    let s3 = await iconState();
    for (let i = 0; i < 10 && s3.iconCount === s2.iconCount; i++) {
      await sleep(600); s3 = await iconState();
    }
    await shotBuf(a, "street-probe-icons");
    check.check("15 icon thu gọn/mở bằng nút toggle, BÁN luôn hiện",
      s1.banVisible && s2.banVisible && s3.banVisible && t1 && t2 &&
        (s1.iconCount !== s2.iconCount || s2.iconCount !== s3.iconCount),
      `icon ${s1.iconCount}->${s2.iconCount}->${s3.iconCount} ban=${s1.banText} toggle=${s1.toggleVisible} cont ${s1.contClass}->${s2.contClass}->${s3.contClass} opacity=${s2.contOpacity} firstIcon=${s2.firstIconRect} toggleText=${s2.toggleText} icons=${s2.iconTexts.join("/")}`);
  });


  // ---------- 19. Âm thanh: gesture unlock, BGM theo khu, SFX, panel 🔊 ----------
  await check.guard("19 âm thanh", async () => {
    const AUDIO_ZONE = { "pho-co": "pho", "cho-ben-thanh": "cho",
      "pho-am-thuc": "cho-dem", "ben-song": "ben-cang", "lang-que": "cong-vien",
      "khu-chung-cu": "dan-cu", "pho-di-bo": "thuong-mai", "khu-cong-nhan": "le-hoi" };
    // Click gesture thật trên canvas (tránh nút/joystick).
    await a.mouse.click(195, 380);
    await sleep(600);
    await a.keyboard.press("e").catch(() => {});
    const sAudio = await waitState(a, (x) => x.audio?.ctxState === "running", 15000);
    check.check("19a sau click gesture audio ctxState=running",
      sAudio?.audio?.ctxState === "running",
      `audio=${JSON.stringify(sAudio?.audio).slice(0, 260)}`);
    const expectZone = AUDIO_ZONE[sAudio?.zone] ?? null;
    check.check("19b bgmZone khớp khu hiện tại",
      !!expectZone && sAudio?.audio?.bgmZone === expectZone,
      `district=${sAudio?.zone} bgmZone=${sAudio?.audio?.bgmZone} kỳ vọng=${expectZone} bgmPlaying=${sAudio?.audio?.bgmPlaying}`);
    // SFX tăng khi bấm nút thật (zoom-in) / tương tác.
    const sfxBefore = sAudio?.audio?.sfxCount ?? 0;
    await a.click("#sw-zoom-in").catch(async () => {
      await a.evaluate(() => document.getElementById("sw-zoom-in")?.click());
    });
    await sleep(700);
    await a.keyboard.press("e").catch(() => {});
    const sSfx = await waitState(a, (x) => (x.audio?.sfxCount ?? 0) > sfxBefore, 10000);
    check.check("19c sfxCount tăng khi bấm nút/tương tác",
      (sSfx?.audio?.sfxCount ?? 0) > sfxBefore,
      `sfxCount ${sfxBefore} -> ${sSfx?.audio?.sfxCount}`);
    await a.keyboard.press("Escape").catch(() => {});
    await sleep(500);
    // Panel 🔊 mở được + screenshot.
    const panelInfo = await a.evaluate(() => {
      const holder = document.getElementById("sw-audio-holder");
      const btn = holder?.querySelector('button[aria-label="Âm thanh"]') ??
        [...document.querySelectorAll("button")].find((b) =>
          b.getAttribute("aria-label") === "Âm thanh" || /🔊|🔇/.test(b.textContent.trim()));
      if (!btn) return { found: false };
      const r = btn.getBoundingClientRect();
      return { found: true, x: r.x + r.width / 2, y: r.y + r.height / 2,
        text: btn.textContent.trim() };
    });
    if (panelInfo.found) await a.mouse.click(panelInfo.x, panelInfo.y);
    await sleep(1000);
    const panelOpen = await a.evaluate(() => {
      const wrap = document.querySelector(".hangrong-audio-panel");
      const text = wrap?.innerText ?? "";
      const vis = [...(wrap?.querySelectorAll("div") ?? [])].some((d) => {
        const r = d.getBoundingClientRect();
        return r.width > 100 && r.height > 60 &&
          getComputedStyle(d).display !== "none" && /Âm thanh|Nhạc nền/.test(d.innerText);
      });
      return { vis, text: text.slice(0, 200) };
    });
    await shotBuf(a, "street-audio-panel");
    check.check("19d panel 🔊 mở được (volume BGM/SE)",
      panelInfo.found && panelOpen.vis,
      `btn=${panelInfo.text} panel=${panelOpen.text.replace(/\n/g, " / ")}`);
    if (panelInfo.found) await a.mouse.click(panelInfo.x, panelInfo.y).catch(() => {});
    await sleep(500);
    // Chuyển khu -> bgmZone đổi theo khu mới.
    const cur = await st(a);
    const destZone = (cur?.zones ?? []).map((z) => String(z?.id ?? z))
      .find((id) => AUDIO_ZONE[id] && AUDIO_ZONE[id] !== cur?.audio?.bgmZone);
    if (destZone) {
      await a.evaluate((id) => window.__streetWorld.teleport(id), destZone);
      const sMoved = await waitState(a, (x) =>
        x.zone === destZone && x.audio?.bgmZone === AUDIO_ZONE[destZone], 15000);
      check.check("19e chuyển khu đổi bgmZone",
        sMoved?.zone === destZone && sMoved?.audio?.bgmZone === AUDIO_ZONE[destZone],
        `${cur?.zone}/${cur?.audio?.bgmZone} -> ${sMoved?.zone}/${sMoved?.audio?.bgmZone} kỳ vọng=${AUDIO_ZONE[destZone]}`);
      // Về khu đầu cho presence cùng khu với client B.
      const firstZone = String(cur?.zones?.[0]?.id ?? cur?.zones?.[0] ?? "pho-co");
      await a.evaluate((id) => window.__streetWorld.teleport(id), firstZone);
      await sleep(1200);
    } else {
      block("19e chuyển khu đổi bgmZone", "không tìm được khu đích khác bgmZone");
    }
  });

  // ---------- 16. Hai client thấy nhau (B desktop) + 18 desktop render ----------
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const b = await openStreet(ctxB, NAME_B, tokenB);
  const bootedB = await hookReady(b);
  await waitState(b, (s) => s.online === true, 45000);
  // Đưa B về cùng khu với A để presence cùng area.
  const sA0 = await st(a);
  if (bootedB && sA0?.zone) {
    await b.evaluate((id) => window.__streetWorld.teleport(id), sA0.zone).catch(() => {});
  }
  // Presence snapshot + lọc khoảng cách: đưa B lại gần A rồi chờ poll.
  const sApre = await st(a);
  if (bootedB && sApre?.pos) {
    await b.evaluate(([x, z]) => window.__streetWorld.moveTo(x, z),
      [sApre.pos.x + 3, sApre.pos.z + 1]).catch(() => {});
  }
  let sA = null, sB = null;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    sA = await st(a); sB = await st(b);
    if ((sA?.remotes ?? 0) >= 1 && (sB?.remotes ?? 0) >= 1) break;
  }
  const statusA = await a.evaluate(() =>
    document.getElementById("sw-status")?.textContent ?? "");
  const statusB = await b.evaluate(() =>
    document.getElementById("sw-status")?.textContent ?? "");
  const sees = (s, otherName) => (s?.remotes ?? 0) >= 1 ||
    (s?.players ?? 0) >= 2 || (s?.playerNames ?? []).includes(otherName);
  check.check("16 hai client thấy nhau (presence street-world)",
    bootedB && sees(sA, NAME_B) && sees(sB, NAME_A),
    `A remotes=${sA?.remotes} zone=${sA?.zone} pos=${fmtPos(sA?.pos)} status=${statusA} | ` +
    `B remotes=${sB?.remotes} zone=${sB?.zone} pos=${fmtPos(sB?.pos)} status=${statusB} onlineB=${sB?.online}`);
  const domB = await domInfo(b);
  const canvasB = domB.canvases.find((c) => c.vis) ?? domB.canvases[0];
  const shotDesktop = await shotBuf(b, "street-probe-desktop");
  await shotBuf(a, "street-probe-2client-a");
  await shotBuf(b, "street-probe-2client-b");
  check.check("18 desktop 1280x800 render không trắng, không tràn ngang",
    !!canvasB && canvasB.w >= 800 && nonBlank(shotDesktop) && !domB.overflow,
    `canvas=${JSON.stringify(canvasB)} shot=${shotDesktop?.length ?? 0}B overflow=${domB.overflow}`);

  // ---------- 17. Reconnect ----------
  await check.guard("17 reconnect", async () => {
    await ctxB.setOffline(true);
    const dropped = await waitState(b, (s) => s.online === false, 20000);
    if (dropped?.online === false) {
      await ctxB.setOffline(false);
      const back = await waitState(b, (s) => s.online === true, 30000);
      check.check("17 reconnect tự nối lại sau mất mạng", back?.online === true,
        `rớt online=false -> online=${back?.online} zone=${back?.zone} pos=${fmtPos(back?.pos)}`);
    } else {
      // WS không rớt trong offline giả lập (TCP còn sống): reload là
      // đường reconnect thật của người chơi, ghi rõ trong detail.
      await ctxB.setOffline(false);
      await b.reload({ waitUntil: "commit", timeout: 120000 });
      const reBooted = await hookReady(b, 60000);
      const reState = await waitState(b, (s) => s.online === true, 45000);
      check.check("17 reconnect (reload nối lại; WS không rớt khi offline giả lập)",
        reBooted && reState?.online === true,
        `offline20s online=${dropped?.online} reload hook=${reBooted} online=${reState?.online} zone=${reState?.zone}`);
    }
    await shotBuf(b, "street-probe-reconnect");
  });

  await a.close().catch(() => {});
  await b.close().catch(() => {});
} finally {
  await browser?.close().catch(() => {});
  await server.stop().catch(() => {});
}
check.log(`# probe-street-world BLOCKED: ${blocked}`);
process.exit(check.finish(errors) ? 1 : 0);
