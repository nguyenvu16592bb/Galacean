/**
 * probe-battle-pages.mjs — Kiểm 2 màn hình battle riêng:
 *  - mapgame/boss-battle.html: chọn boss Lv1 (?boss=1), panel khóa theo cấp,
 *    đánh một mình (boss HP đúng bảng, đánh trúng giảm HP), phòng boss online
 *    2 client (link ?room=, thấy nhau, đánh boss giảm HP server).
 *  - mapgame/pvp-battle.html: sảnh thách đấu 1v1 (server validate HP giảm),
 *    phòng duel mặc định (bảng điểm, đánh giảm HP), link sảnh PvP Pro.
 *  - boss.html nút Vào đánh/Online 3D, pvp.html nút Vào sân PvP 3D, nav chung.
 *  - Mobile 390px: tràn ngang 0, HUD không che, screenshot desktop + mobile.
 *
 * Tự dựng server: build server-go rồi chạy 1 cổng phục vụ cả static
 * (STATIC_DIR) + WebSocket, data tạm trong /tmp — không đụng server 8084
 * đang chạy. Truyền baseUrl để dùng server ngoài: node tests/probe-battle-pages.mjs http://127.0.0.1:8084
 */
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire("/home/hatch/workspace/package.json");
const { chromium } = require("playwright-core");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const SHOTS = path.join(ROOT, "shots");
fs.mkdirSync(SHOTS, { recursive: true });
const TAG = Date.now().toString(36).slice(-5);

let pass = 0, fail = 0;
const results = [];
function log(line) { results.push(line); console.log(line); }
function check(name, ok, detail = "") {
  if (ok) pass++; else fail++;
  log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}
async function guard(name, fn) {
  try { await fn(); }
  catch (e) { check(name, false, `exception: ${String(e).slice(0, 400)}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Tự dựng Go server (static + ws chung 1 cổng) ----------
let BASE = (process.argv[2] || "").replace(/\/$/, "");
let serverProc = null;
let tmpDir = null;
async function portFree(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`,
      { signal: AbortSignal.timeout(700) });
    return !res.ok;
  } catch { return true; }
}
async function startServer() {
  if (BASE) { log(`# dùng server ngoài ${BASE}`); return; }
  let port = 0;
  for (let p = 18084; p < 18140; p++) {
    if (await portFree(p)) { port = p; break; }
  }
  if (!port) throw new Error("không tìm được cổng trống 18084-18139");
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "battle-pages-probe-"));
  const goBin = fs.existsSync(path.join(os.homedir(), "go/bin/go"))
    ? path.join(os.homedir(), "go/bin/go") : "go";
  const bin = path.join(tmpDir, "hangrong-server");
  const build = spawnSync(goBin, ["build", "-o", bin, "."],
    { cwd: path.join(ROOT, "server-go"), encoding: "utf8", timeout: 180000 });
  if (build.status !== 0) {
    throw new Error(`go build lỗi: ${(build.stderr || build.stdout || "").slice(0, 500)}`);
  }
  const logFd = fs.openSync(path.join(tmpDir, "server.log"), "w");
  serverProc = spawn(bin, [], {
    cwd: tmpDir,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port),
      STATIC_DIR: ROOT,
      DATA_FILE: path.join(tmpDir, "data.json"),
      PVP_DATA_FILE: path.join(tmpDir, "pvp.json"),
      SOCIAL_DATA_FILE: path.join(tmpDir, "social.json"),
      NEIGHBOR_DATA_FILE: path.join(tmpDir, "neighbor.json"),
      SHOPPRO_DATA_FILE: path.join(tmpDir, "shoppro.json") },
    stdio: ["ignore", logFd, logFd],
  });
  BASE = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(1000) });
      if (res.ok) { log(`# server tự dựng ${BASE} (static+ws, data ${tmpDir})`); return; }
    } catch { /* chờ server lên */ }
    await sleep(500);
  }
  throw new Error(`server không lên ở ${BASE}, log: ${path.join(tmpDir, "server.log")}`);
}
await startServer();
const WS = `ws://127.0.0.1:${new URL(BASE).port}/ws`;
const url = (page, extra = "") =>
  `${BASE}/mapgame/${page}?ws=${encodeURIComponent(WS)}${extra}`;

const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({
  executablePath: exe,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"],
});
const allErrors = [];
async function newPage(ctx) {
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("WebSocket connection")) {
      allErrors.push(m.text());
    }
  });
  page.on("pageerror", (e) => allErrors.push(String(e)));
  return page;
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
async function waitFn(page, expr, timeout = 90000, arg = null) {
  try { await page.waitForFunction(expr, arg, { timeout }); return true; }
  catch { return false; }
}
const st = (page) => H(page, () => window.__mapgame.state());
const shot = async (page, name) => {
  try { await page.screenshot({ path: path.join(SHOTS, `${name}.png`), timeout: 90000 }); }
  catch (e) { log(`WARN screenshot ${name}: ${String(e).slice(0, 160)}`); }
};

async function seed(page, pageUrl, name, token, level = 10) {
  await page.goto(pageUrl, { waitUntil: "commit", timeout: 120000 });
  await waitFn(page, () => Boolean(window.__mapgame), 90000);
  await H(page, ([n, tok, lv]) => {
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name: n,
      appearance: { gender: "nam", face: 0, hairStyle: 2, hairColor: [0.2, 0.15, 0.1],
        skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
      cash: 500000, inventory: {}, shelf: ["tra-da"], priceTier: 1, stallOpen: true,
      spread: false, stallSlot: -1, stallTier: 0, decors: [], businessType: "Ăn uống vỉa hè",
      districtId: "khu1", unlockedDistricts: ["khu1"], fashionOwned: [], fashionEquipped: {},
      level: lv, xp: 0, selectedTitle: "", titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
      potential: { str: 0, vit: 0, agi: 0, int: 0, luk: 0 }, bossKills: {}, bossBestMs: {},
      reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: tok,
    }));
  }, [name, token, level]);
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  return waitFn(page, () =>
    window.__mapgame?.state().online && window.__mapgame.state().me &&
    window.__mapgame.state().myId, 120000);
}

/** Lái tới gần mục tiêu + ra đòn lặp tới khi HP mục tiêu giảm. */
async function fightUntilHpDrop(pages, getTarget, timeoutMs = 90000) {
  const first = await getTarget();
  if (!first) return { ok: false, initial: null, hp: null };
  const initial = first.hp;
  const started = Date.now();
  const moves = ["punch", "kick", "special", "punch", "kick"];
  let i = 0;
  while (Date.now() - started < timeoutMs) {
    const t = await getTarget();
    if (!t) break;
    if (t.hp < initial) return { ok: true, initial, hp: t.hp };
    for (const page of pages) {
      await H(page, ([x, z, move]) => {
        window.__mapgame.moveTo(x, z);
        return window.__mapgame.attack(move);
      }, [t.x - 1.1, t.z, moves[i % moves.length]]).catch(() => null);
    }
    i++;
    await sleep(600);
  }
  const last = await getTarget();
  return { ok: Boolean(last && last.hp < initial), initial, hp: last?.hp ?? null };
}

log(`# probe-battle-pages base=${BASE} tag=${TAG}`);
const ctxA = await browser.newContext({ viewport: { width: 1100, height: 700 } });
const ctxB = await browser.newContext({ viewport: { width: 1100, height: 700 } });
const pageA = await newPage(ctxA);
const pageB = await newPage(ctxB);

// ---------- 1) Boss-battle offline ----------
await guard("boss-battle: boot, chọn boss Lv1, đánh một mình giảm HP", async () => {
  check("A boot boss-battle.html?boss=1 + online",
    await seed(pageA, url("boss-battle.html", "&boss=1"), `BossA ${TAG}`, `bp-a-${TAG}-token`));
  const s0 = await st(pageA);
  check("hook page=boss-battle, ?boss=1 chọn sẵn Chị Hai Đầu Hẻm HP300",
    s0.page === "boss-battle" && s0.boss.selected.level === 1 &&
    s0.boss.selected.name === "Chị Hai Đầu Hẻm" && s0.boss.selected.hp === 300,
    JSON.stringify(s0.boss.selected));
  const panel = await H(pageA, () => ({
    picks: document.querySelectorAll(".boss-pick").length,
    locked: document.querySelectorAll(".boss-pick:disabled").length,
    info: document.getElementById("boss-info").textContent,
    panelOpen: !document.getElementById("panel").classList.contains("hidden"),
    navBoss: Boolean(document.querySelector('[data-nav="boss-battle"].sel')),
    navPvp: Boolean(document.querySelector('[data-nav="pvp-battle"]')),
    offlineBtn: document.getElementById("btn-boss-offline").textContent,
    onlineBtn: document.getElementById("btn-boss-online").textContent,
  }));
  check("panel 41 boss, khóa theo cấp Lv10, hiện HP/ATK/DEF/thưởng",
    panel.picks === 41 && panel.locked > 0 && panel.panelOpen &&
    panel.info.includes("HP 300") && panel.info.includes("ATK 7") &&
    panel.info.includes("DEF 2") && panel.info.includes("20.000"),
    `picks=${panel.picks} locked=${panel.locked} info=${panel.info.slice(0, 120)}`);
  check("nav chung có Sân Boss 3D (đang chọn) + Sân PvP 3D, nút offline/online rõ",
    panel.navBoss && panel.navPvp &&
    panel.offlineBtn.includes("Đánh boss một mình") &&
    panel.onlineBtn.includes("Tạo phòng boss online"),
    `${panel.offlineBtn} | ${panel.onlineBtn}`);
  check("camera gần camDist=13.5 như battle.html", s0.camDist === 13.5, `camDist=${s0.camDist}`);
  const glbOk = await waitFn(pageA, () => window.__mapgame.state().glb.loaded, 60000);
  check("nhân vật GLB nạp + gắn (fallback chibi nếu thiếu binary)",
    glbOk && (await st(pageA)).glb.attached, JSON.stringify((await st(pageA)).glb));
  await H(pageA, () => document.getElementById("btn-boss-offline").click());
  const inFight = await waitFn(pageA, () =>
    window.__mapgame.state().boss.offline?.boss?.hp === 300 &&
    window.__mapgame.state().boss.offline.minionsAlive === 2, 30000);
  const s1 = await st(pageA);
  check("vào sân offline: boss HP đúng 300/300 + 2 đàn em, panel đóng",
    inFight && s1.boss.offline.boss.maxHp === 300 && !s1.panelOpen,
    JSON.stringify(s1.boss.offline));
  const foeHud = await H(pageA, () => document.getElementById("foe-name").textContent);
  check("HUD đối thủ hiện tên boss + cấp + pha",
    foeHud.includes("Chị Hai Đầu Hẻm") && foeHud.includes("Lv1"), foeHud);
  const hit = await fightUntilHpDrop([pageA], async () => {
    const s = await st(pageA);
    return s.boss.offline?.boss ?? null;
  });
  check("đánh trúng boss một mình: HP giảm", hit.ok, `HP ${hit.initial} -> ${hit.hp}`);
  await sleep(800);
  await shot(pageA, "boss-battle-desktop");
  await H(pageA, () => window.__mapgame.leaveFight());
  await sleep(600);
});

// ---------- 2) Boss online 2 client ----------
await guard("boss-battle online: 2 client cùng phòng thấy nhau, đánh boss giảm HP", async () => {
  const created = await H(pageA, () => window.__mapgame.startBossOnline(1));
  check("A tạo phòng boss online (mode boss, bossLevel 1)",
    created?.ok && created.room?.length === 6 && created.mode === "boss",
    JSON.stringify(created && { room: created.room, mode: created.mode }));
  if (!created?.room) throw new Error("không tạo được phòng boss online");
  check("B vào bằng link mời ?room= + ?boss=1",
    await seed(pageB, url("boss-battle.html", `&boss=1&room=${created.room}`),
      `BossB ${TAG}`, `bp-b-${TAG}-token`));
  const both = await waitFn(pageA, () =>
    window.__mapgame.state().arena?.players.length === 2 &&
    window.__mapgame.state().arena.phase === "fighting" &&
    window.__mapgame.state().arena.npcs.some((n) => n.boss), 60000);
  const sA = await st(pageA);
  const sB = await st(pageB);
  check("2 client cùng sân boss, thấy nhau, bossLevel/pha từ server",
    both && sB.arena?.room === created.room &&
    sA.boss.arenaBossLevel === 1 && sA.boss.arenaBossPhase >= 1,
    `room=${created.room} playersA=${sA.arena?.players.length} playersB=${sB.arena?.players.length} bossLv=${sA.boss.arenaBossLevel} pha=${sA.boss.arenaBossPhase}`);
  const hit = await fightUntilHpDrop([pageA, pageB], async () => {
    const s = await st(pageA);
    return s.arena?.npcs.find((n) => n.boss) ?? null;
  });
  check("2 người cùng đánh boss online: HP boss giảm (server)", hit.ok,
    `HP ${hit.initial} -> ${hit.hp}`);
  await sleep(800);
  await shot(pageA, "boss-battle-online");
  await H(pageA, () => window.__mapgame.arenaLeave());
  await H(pageB, () => window.__mapgame.arenaLeave());
  await sleep(800);
});

// ---------- 3) PvP-battle: thách đấu 1v1 + phòng duel ----------
await guard("pvp-battle: sảnh thách đấu 1v1, đánh giảm HP server", async () => {
  await pageA.goto(url("pvp-battle.html"), { waitUntil: "commit", timeout: 120000 });
  await pageB.goto(url("pvp-battle.html"), { waitUntil: "commit", timeout: 120000 });
  const readyA = await waitFn(pageA, () =>
    window.__mapgame?.page === "pvp-battle" && window.__mapgame.state().online &&
    window.__mapgame.state().me && window.__mapgame.state().pvp.opponents.length >= 1, 120000);
  const readyB = await waitFn(pageB, () =>
    window.__mapgame?.page === "pvp-battle" && window.__mapgame.state().online &&
    window.__mapgame.state().me, 120000);
  const sA = await st(pageA);
  check("2 client vào sân PvP 3D, thấy nhau ở sảnh thách đấu, mặc định duel",
    readyA && readyB && sA.pvp.defaultMode === "duel" && sA.camDist === 13.5,
    `opponents=${JSON.stringify(sA.pvp.opponents.map((o) => o.name))} mode=${sA.pvp.defaultMode}`);
  const panel = await H(pageA, () => ({
    onlineList: document.getElementById("online-list").textContent,
    proLink: document.getElementById("link-pvp-pro")?.getAttribute("href") ?? "",
    modes: [...document.getElementById("arena-mode").options].map((o) => o.value),
    navSel: Boolean(document.querySelector('[data-nav="pvp-battle"].sel')),
  }));
  check("panel: danh sách thách đấu + link sảnh PvP Pro + đủ duel/ffa/team/survival",
    panel.onlineList.includes("thách đấu") && panel.proLink.includes("pvp.html") &&
    ["duel", "ffa", "team2", "team3", "survival"].every((m) => panel.modes.includes(m)) &&
    panel.navSel,
    `modes=${panel.modes.join(",")} pro=${panel.proLink}`);
  const idB = (await st(pageB)).myId;
  await H(pageA, (id) => window.__mapgame.challenge(id), idB);
  const challenged = await waitFn(pageB, () =>
    Boolean(window.__mapgame.state().incomingChallenge), 30000);
  check("B nhận thách đấu 1v1", challenged,
    JSON.stringify((await st(pageB)).incomingChallenge));
  await H(pageB, () => window.__mapgame.acceptChallenge());
  const inMatch = await waitFn(pageA, () =>
    window.__mapgame.state().mode === "pvp" && window.__mapgame.state().foe, 30000);
  const sMatch = await st(pageA);
  check("vào trận 1v1 trong sân 3D, panel đóng, foe đúng người",
    inMatch && !sMatch.panelOpen && sMatch.foe.kind === "pvp",
    `mode=${sMatch.mode} foe=${sMatch.foe?.name} hp=${sMatch.foe?.hp}/${sMatch.foe?.maxHp}`);
  const hit = await fightUntilHpDrop([pageA], async () => {
    const s = await st(pageA);
    return s.foe ? { x: s.foe.x, z: s.foe.z, hp: s.foe.hp } : null;
  });
  check("đánh trúng PvP 1v1: HP đối thủ giảm (server validate)", hit.ok,
    `HP ${hit.initial} -> ${hit.hp}`);
  await sleep(800);
  await shot(pageA, "pvp-battle-desktop");
  await H(pageA, () => window.__mapgame.leaveFight());
  await sleep(1200);
});

await guard("pvp-battle: phòng duel, bảng điểm, đánh giảm HP", async () => {
  // Sau khi A rời trận thách đấu, B thắng (finished) — cả hai tạo/vào duel được.
  await waitFn(pageB, () => window.__mapgame.state().mode !== "pvp", 30000);
  const created = await H(pageA, () => window.__mapgame.arenaCreate({ mode: "duel" }));
  check("A tạo phòng duel", created?.ok && created.mode === "duel",
    JSON.stringify(created && { room: created.room, mode: created.mode }));
  if (!created?.room) throw new Error("không tạo được phòng duel");
  const joined = await H(pageB, (code) => window.__mapgame.arenaJoin(code), created.room);
  check("B vào phòng duel bằng mã", joined?.ok === true, JSON.stringify(joined?.reason ?? "ok"));
  const fighting = await waitFn(pageA, () =>
    window.__mapgame.state().arena?.phase === "fighting" &&
    window.__mapgame.state().arena.players.length === 2, 60000);
  const board = await H(pageA, () => ({
    visible: !document.getElementById("arena-board").classList.contains("hidden"),
    text: document.getElementById("arena-board").textContent,
    minimap: !document.getElementById("minimap").classList.contains("hidden"),
  }));
  check("duel fighting 2 người + bảng điểm/minimap hiện",
    fighting && board.visible && board.minimap && board.text.includes("KO"),
    board.text.slice(0, 110).replace(/\s+/g, " "));
  const idB = (await st(pageB)).myId;
  // Cả hai cùng về 1 điểm hẹn cố định rồi ra đòn diện rộng (headless
  // SwiftShader chậm + ping vài giây: đuổi theo vị trí cũ không bao giờ
  // vào tầm server; điểm hẹn cố định thì hai người chồng gần nhau).
  const hit = await (async () => {
    const first = (await st(pageA)).arena?.players.find((p) => p.id === idB);
    const initial = first?.hp ?? null;
    const started = Date.now();
    while (Date.now() - started < 180000) {
      const cur = (await st(pageA)).arena?.players.find((p) => p.id === idB);
      if (cur && cur.hp < initial) return { ok: true, initial, hp: cur.hp };
      for (const page of [pageA, pageB]) {
        await H(page, () => {
          window.__mapgame.moveTo(0, 0.4);
          return window.__mapgame.attack("special");
        }).catch(() => null);
      }
      await sleep(800);
    }
    const last = (await st(pageA)).arena?.players.find((p) => p.id === idB);
    return { ok: Boolean(last && last.hp < initial), initial, hp: last?.hp ?? null };
  })();
  check("đánh trúng trong phòng duel: HP đối thủ giảm (server)", hit.ok,
    `HP ${hit.initial} -> ${hit.hp}`);
  await sleep(600);
  await shot(pageA, "pvp-battle-duel");
  await H(pageA, () => window.__mapgame.arenaLeave());
  await H(pageB, () => window.__mapgame.arenaLeave());
  await sleep(600);
});

// ---------- 4) Link từ boss.html / pvp.html / home ----------
await guard("boss.html + pvp.html + home link sang sân 3D", async () => {
  await pageA.goto(url("boss.html"), { waitUntil: "commit", timeout: 120000 });
  await waitFn(pageA, () => Boolean(window.__boss), 60000);
  await sleep(800);
  const bossLinks = await H(pageA, () => ({
    enter: document.querySelector('[data-enter="1"]')?.textContent ?? "",
    enterOnline: document.querySelector('[data-enter-online="1"]')?.textContent ?? "",
    hero: document.getElementById("btn-boss-battle-3d")?.getAttribute("href") ?? "",
    href1: window.__boss.bossBattleHref(1),
    hrefOnline: window.__boss.bossBattleHref(10, true),
    cards: document.querySelectorAll(".boss-card").length,
  }));
  check("boss.html giữ danh sách 41 boss, nút Vào đánh/Online 3D đúng ?boss=<level>",
    bossLinks.cards === 41 && bossLinks.enter.includes("Vào đánh") &&
    bossLinks.enterOnline.includes("Online 3D") &&
    bossLinks.href1.includes("boss-battle.html") && bossLinks.href1.includes("boss=1") &&
    bossLinks.hrefOnline.includes("boss=10") && bossLinks.hrefOnline.includes("online=1") &&
    bossLinks.hero.includes("boss-battle.html"),
    JSON.stringify(bossLinks));
  await pageA.goto(url("pvp.html"), { waitUntil: "commit", timeout: 120000 });
  await waitFn(pageA, () => Boolean(window.__pvp), 60000);
  const pvpLink = await H(pageA, () => ({
    text: document.getElementById("link-pvp-battle")?.textContent ?? "",
    href: document.getElementById("link-pvp-battle")?.getAttribute("href") ?? "",
    navSel: Boolean(document.querySelector('[data-nav="pvp"].sel')),
  }));
  check("pvp.html nút Vào sân PvP 3D + nav PvP Pro đang chọn",
    pvpLink.text.includes("Vào sân PvP 3D") && pvpLink.href.includes("pvp-battle.html") &&
    pvpLink.navSel, JSON.stringify(pvpLink));
  await pageA.goto(url("home.html"), { waitUntil: "commit", timeout: 120000 });
  await sleep(800);
  const homeLinks = await H(pageA, () => ({
    boss: document.querySelector('[data-big="boss-battle"]')?.getAttribute("href") ?? "",
    pvp: document.querySelector('[data-big="pvp-battle"]')?.getAttribute("href") ?? "",
  }));
  check("home sảnh có nút Sân Boss 3D + Sân PvP 3D",
    homeLinks.boss.includes("boss-battle.html") && homeLinks.pvp.includes("pvp-battle.html"),
    JSON.stringify(homeLinks));
});

// ---------- 5) Mobile 390px ----------
await guard("mobile 390px: boss-battle + pvp-battle tràn 0, HUD không che", async () => {
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 780 } });
  const pageM = await newPage(ctxM);
  check("mobile boot boss-battle ?boss=1",
    await seed(pageM, url("boss-battle.html", "&boss=1"), `BossM ${TAG}`, `bp-m-${TAG}-token`));
  await H(pageM, () => window.__mapgame.startBossOffline(1));
  await waitFn(pageM, () => Boolean(window.__mapgame.state().boss.offline?.boss), 30000);
  await sleep(1200);
  const mobBoss = await H(pageM, () => {
    const hud = document.getElementById("hud").getBoundingClientRect();
    const joy = document.getElementById("joystick").getBoundingClientRect();
    const acts = document.getElementById("actions").getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      panelOpen: !document.getElementById("panel").classList.contains("hidden"),
      hudIn: hud.left >= 0 && hud.right <= innerWidth + 1,
      joyIn: joy.left >= 0 && joy.bottom <= innerHeight + 1,
      actsIn: acts.right <= innerWidth + 1 && acts.bottom <= innerHeight + 1,
      canvas: [document.getElementById("battle-canvas").clientWidth,
        document.getElementById("battle-canvas").clientHeight],
    };
  });
  check("boss-battle mobile 390px tràn 0, panel đóng khi đánh, HUD/joystick/nút trong màn",
    mobBoss.overflow <= 0 && !mobBoss.panelOpen && mobBoss.hudIn && mobBoss.joyIn && mobBoss.actsIn,
    JSON.stringify(mobBoss));
  await shot(pageM, "boss-battle-mobile");
  await pageM.goto(url("pvp-battle.html"), { waitUntil: "commit", timeout: 120000 });
  await waitFn(pageM, () =>
    window.__mapgame?.page === "pvp-battle" && window.__mapgame.state().me, 120000);
  await H(pageM, () => window.__mapgame.startNpcPractice());
  await sleep(1200);
  const mobPvp = await H(pageM, () => ({
    overflow: document.documentElement.scrollWidth - innerWidth,
    panelOpen: !document.getElementById("panel").classList.contains("hidden"),
    mode: window.__mapgame.state().mode,
    foe: window.__mapgame.state().foe?.name ?? null,
  }));
  check("pvp-battle mobile 390px tràn 0, NPC luyện tập vào trận, panel đóng",
    mobPvp.overflow <= 0 && !mobPvp.panelOpen && mobPvp.mode === "npc" && Boolean(mobPvp.foe),
    JSON.stringify(mobPvp));
  await shot(pageM, "pvp-battle-mobile");
  await ctxM.close();
});

check("0 pageerror", allErrors.length === 0, allErrors.slice(0, 3).join(" | "));
log(`# probe-battle-pages: ${pass} PASS / ${fail} FAIL`);
fs.writeFileSync(path.join(HERE, "probe-battle-pages-results.txt"), results.join("\n") + "\n");
await browser.close();
if (serverProc) {
  serverProc.kill("SIGTERM");
  await sleep(600);
  if (!serverProc.killed) serverProc.kill("SIGKILL");
}
process.exit(fail ? 1 : 0);
