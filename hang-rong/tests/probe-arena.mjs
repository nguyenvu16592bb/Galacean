/**
 * probe-arena.mjs — Kiểm đấu trường nhiều người battle.html:
 * phòng riêng/mật khẩu/quick/list, FFA 4 client (2 tab cùng máy +
 * 2 context khác = máy khác, link mời ?room=), đánh lẫn nhau/KO/hồi
 * sinh/bảng điểm/killfeed/minimap/ping/chat/emote, thưởng 1 lần,
 * đội 2v2 không đánh trúng đồng đội, PvE boss 2 người chia thưởng,
 * sinh tồn vòng bo thu, PvE offline, mobile 390px.
 * Chạy: node tests/probe-arena.mjs [baseUrl] (mặc định http://127.0.0.1:8084)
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

let pass = 0, fail = 0;
const results = [];
function log(line) { results.push(line); console.log(line); }
function check(name, ok, detail = "") {
  if (ok) pass++; else fail++;
  log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}
async function guard(name, fn) {
  try { await fn(); }
  catch (e) { check(name, false, `exception: ${String(e).slice(0, 300)}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({
  executablePath: exe,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"],
});
async function newPage(ctx) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("WebSocket connection")) page.errors.push(m.text());
  });
  page.on("pageerror", (e) => page.errors.push(String(e)));
  return page;
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
async function waitFn(page, expr, timeout = 60000) {
  try { await page.waitForFunction(expr, null, { timeout }); return true; } catch { return false; }
}
const st = (page) => H(page, () => window.__mapgame.state());
const shot = async (page, name) => {
  try { await page.screenshot({ path: path.join(SHOTS, `arena-${name}.png`), timeout: 90000 }); }
  catch (e) { log(`WARN screenshot ${name}: ${String(e).slice(0, 140)}`); }
};

async function seedBattle(page, name, token) {
  await page.goto(`${BASE}/mapgame/battle.html`, { waitUntil: "commit", timeout: 120000 });
  await waitFn(page, () => Boolean(window.__mapgame), 90000);
  await H(page, ([n, tok]) => {
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name: n,
      appearance: { gender: "nam", face: 0, hairStyle: 2, hairColor: [0.2, 0.15, 0.1],
        skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
      cash: 500000, inventory: {}, shelf: ["tra-da"], priceTier: 1, stallOpen: true,
      spread: false, stallSlot: -1, stallTier: 0, decors: [], businessType: "Ăn uống vỉa hè",
      districtId: "khu1", unlockedDistricts: ["khu1"], fashionOwned: [], fashionEquipped: {},
      level: 6, xp: 0, reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: true, token: tok,
    }));
  }, [name, token]);
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  const ok = await waitFn(page, () =>
    window.__mapgame?.page === "battle" && window.__mapgame.state().online &&
    window.__mapgame.state().me && window.__mapgame.state().myId, 120000);
  return ok;
}

/** Lái nhân vật tới (x,z) bằng moveTo lặp lại (FPS headless thấp). */
async function driveTo(page, x, z, timeoutMs = 90000, tol = 1.1) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const s = await st(page);
    if (!s.me) return false;
    if (Math.hypot(s.me.x - x, s.me.z - z) <= tol) return true;
    await H(page, ([tx, tz]) => window.__mapgame.moveTo(tx, tz), [x, z]);
    await sleep(500);
  }
  return false;
}
function arenaPlayer(s, id) {
  return s.arena?.players.find((p) => p.id === id) ?? null;
}
async function waitArena(page, pred, timeoutMs = 60000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const s = await st(page);
    if (s.arena && pred(s)) return s;
    await sleep(700);
  }
  return null;
}

log(`# probe-arena base=${BASE} tag=${TAG}`);
const STRONG = { damage: 60, defense: 5, health: 60, beauty: 10, intelligence: 10 };
const WEAK = { damage: 5, defense: 0, health: 20, beauty: 10, intelligence: 10 };
const BOSS_FIGHTER = { damage: 60, defense: 50, health: 200, beauty: 10, intelligence: 10 };

// 2 context = 2 máy; ctxA có 2 tab cùng account (cùng máy), ctxB 2 tab account khác.
const ctxA = await browser.newContext({ viewport: { width: 560, height: 315 } });
const ctxB = await browser.newContext({ viewport: { width: 560, height: 315 } });
const pageA = await newPage(ctxA);
const pageB = await newPage(ctxA);
const pageC = await newPage(ctxB);
const pageD = await newPage(ctxB);
const pages = [pageA, pageB, pageC, pageD];

await guard("4 client boot battle online (2 tab cùng máy + 2 context khác)", async () => {
  check("A boot+online", await seedBattle(pageA, `Arena A ${TAG}`, `probe-arena-${TAG}-a-token`));
  // Tab B cùng context: chung localStorage/save/account, session riêng.
  await pageB.goto(`${BASE}/mapgame/battle.html`, { waitUntil: "commit", timeout: 120000 });
  check("B (tab 2 cùng máy) boot+online", await waitFn(pageB, () =>
    window.__mapgame?.page === "battle" && window.__mapgame.state().online &&
    window.__mapgame.state().me, 120000));
  check("C (máy khác) boot+online", await seedBattle(pageC, `Arena C ${TAG}`, `probe-arena-${TAG}-c-token`));
  check("D (máy khác) boot+online", await seedBattle(pageD, `Arena D ${TAG}`, `probe-arena-${TAG}-d-token`));
  const [a, b, c] = [await st(pageA), await st(pageB), await st(pageC)];
  check("session riêng từng tab, A/B chung account tiền",
    new Set([a.myId, b.myId, c.myId]).size === 3 && a.cash === b.cash,
    `A=${a.myId} B=${b.myId} C=${c.myId} cashA=${a.cash} cashB=${b.cash}`);
  const glbOk = await waitFn(pageA, () => window.__mapgame.state().glb.loaded, 60000);
  const glb = (await st(pageA)).glb;
  check("nhân vật GLB nạp + gắn cho người chơi (fallback nếu thiếu binary)",
    glbOk && glb.attached, JSON.stringify(glb));
});

let ffaCode = "";
let cashABefore = 0;
await guard("phòng riêng mật khẩu + danh sách công khai + quick match", async () => {
  const created = await H(pageB, (stats) => window.__mapgame.arenaCreate(
    { mode: "ffa", private: true, password: "cho123", stats }), WEAK);
  check("tạo phòng riêng có mã 6 ký tự", created?.ok && created.room?.length === 6,
    JSON.stringify(created?.room));
  const wrong = await H(pageC, (code) => window.__mapgame.arenaJoin(code, "sai"), created.room);
  check("vào phòng riêng sai mật khẩu bị chặn", wrong?.ok === false && wrong.reason === "wrong_password",
    JSON.stringify(wrong?.reason));
  const rooms = await H(pageC, () => window.__mapgame.refreshRoomList());
  check("phòng riêng không hiện trong danh sách công khai",
    !rooms.some((r) => r.code === created.room), `rooms=${rooms.map((r) => r.code).join(",")}`);
  await H(pageB, () => window.__mapgame.arenaLeave());
  await sleep(800);
  const quick = await H(pageD, (stats) => window.__mapgame.arenaQuick("ffa", { stats }), WEAK);
  check("quick match vào/tạo phòng FFA công khai", quick?.ok && quick.room?.length === 6,
    JSON.stringify(quick?.room));
  const rooms2 = await H(pageC, () => window.__mapgame.refreshRoomList());
  check("danh sách công khai thấy phòng quick",
    rooms2.some((r) => r.code === quick.room), `rooms=${rooms2.map((r) => r.code).join(",")}`);
  await H(pageD, () => window.__mapgame.arenaLeave());
  await sleep(800);
});

await guard("FFA 4 người: link mời, đánh lẫn nhau, KO/hồi sinh/bảng điểm/thưởng 1 lần", async () => {
  cashABefore = (await st(pageA)).cash;
  const created = await H(pageA, (stats) => window.__mapgame.arenaCreate(
    { mode: "ffa", stats }), STRONG);
  check("A tạo phòng FFA", created?.ok, JSON.stringify(created?.room));
  ffaCode = created.room;
  // B vào bằng mã (tab cùng máy), D vào bằng mã, C vào bằng LINK MỜI ?room=.
  const joinB = await H(pageB, ([code, stats]) => window.__mapgame.arenaJoin(code, "", { stats }),
    [ffaCode, WEAK]);
  check("B (tab cùng máy) vào bằng mã phòng", joinB?.ok === true);
  const joinD = await H(pageD, ([code, stats]) => window.__mapgame.arenaJoin(code, "", { stats }),
    [ffaCode, WEAK]);
  check("D (máy khác) vào bằng mã phòng", joinD?.ok === true);
  await pageC.goto(`${BASE}/mapgame/battle.html?room=${ffaCode}`, { waitUntil: "commit", timeout: 120000 });
  check("C vào bằng link mời ?room=CODE (tự vào phòng)", await pageC.waitForFunction(
    (code) => window.__mapgame?.state().arena?.room === code &&
      window.__mapgame.state().arena.players.length >= 4,
    ffaCode, { timeout: 180000 }).then(() => true).catch(() => false));
  // C stats mặc định (save) — vẫn yếu hơn A. Cả 4 thấy nhau.
  const sA = await waitArena(pageA, (s) => s.arena.players.length === 4 && s.arena.phase === "fighting");
  check("FFA 4 người cùng trận, phase fighting", Boolean(sA),
    `players=${sA?.arena.players.length} phase=${sA?.arena.phase}`);
  if (!sA) throw new Error("FFA chưa đủ 4 người/phase fighting sau timeout");
  const [idA, idB] = [(await st(pageA)).myId, (await st(pageB)).myId];
  // Chat + emote trận.
  await H(pageA, () => window.__mapgame.arenaChatSend("Đánh đẹp nhé anh em!"));
  check("chat trận tới người khác", await waitFn(pageB, () =>
    document.getElementById("arena-chat-log").textContent.includes("Đánh đẹp"), 30000));
  const emoteOk = await H(pageC, () => window.__mapgame.arenaEmote("taunt"));
  check("emote khiêu khích gửi được", emoteOk === true);
  // Ping đo thật.
  await sleep(1500);
  const ping = (await st(pageA)).pingMs;
  check("ping RTT đo thật hiển thị", ping >= 0, `ping=${ping}ms`);
  // Cả nhóm tụ về giữa sân (0,1.2) để đánh lẫn nhau + nhặt vật phẩm heal.
  await Promise.all(pages.map((p) => driveTo(p, 0, 1.2, 120000, 2.2)));
  await sleep(1200);
  await shot(pageA, "ffa-4");
  const boardVisible = await H(pageA, () =>
    !document.getElementById("arena-board").classList.contains("hidden") &&
    !document.getElementById("minimap").classList.contains("hidden") &&
    document.getElementById("arena-board").textContent.includes("KO"));
  check("bảng điểm + minimap hiện trong trận", boardVisible);
  // B/C/D đánh A (đánh lẫn nhau), A đánh B tới KO; lặp tới đủ 3 KO thắng.
  let koSeen = false;
  let respawnSeen = false;
  let hpDropSeen = false;
  for (let round = 0; round < 40; round++) {
    const s = await st(pageA);
    if (!s.arena || s.arena.phase === "finished") break;
    const meP = arenaPlayer(s, idA);
    const bP = arenaPlayer(s, idB);
    if (meP && meP.hp < meP.maxHp) hpDropSeen = true;
    if (bP?.dead) {
      koSeen = true;
      // Chờ B hồi sinh rồi B chạy lại về phía A.
      const back = await waitArena(pageB, (sb) => {
        const bp = arenaPlayer(sb, idB);
        return bp && !bp.dead && bp.hp === bp.maxHp;
      }, 30000);
      if (back) respawnSeen = true;
      const aPos = arenaPlayer(await st(pageA), idA);
      if (aPos) await driveTo(pageB, aPos.x, aPos.z, 90000, 1.6);
      continue;
    }
    if (!bP || !meP) { await sleep(800); continue; }
    const d = Math.hypot(meP.x - bP.x, meP.z - bP.z);
    if (d > 2.3) {
      await Promise.all([driveTo(pageA, bP.x, bP.z, 60000, 1.9),
        driveTo(pageB, meP.x, meP.z, 60000, 1.9)]);
      continue;
    }
    // Đánh lẫn nhau: B đấm A, A luân phiên chiêu AoE 360/đá/đấm (B HP20 -> KO).
    await H(pageB, () => window.__mapgame.attack("punch")).catch(() => {});
    await H(pageA, (m) => window.__mapgame.attack(m), ["special", "kick", "punch"][round % 3]);
    await sleep(800);
  }
  const endA = await waitArena(pageA, (s) => s.arena.phase === "finished", 60000);
  check("HP giảm khi bị đánh lẫn nhau (server chốt)", hpDropSeen || (endA && arenaPlayer(endA, idA).hp < 60),
    `A hp=${endA ? arenaPlayer(endA, idA)?.hp : "?"}`);
  check("KO + hồi sinh tại điểm spawn", koSeen && respawnSeen, `ko=${koSeen} respawn=${respawnSeen}`);
  check("FFA kết thúc khi A đủ 3 KO", Boolean(endA) && endA.arena.winnerId === idA,
    `phase=${endA?.arena.phase} winner=${endA?.arena.winnerId} A=${idA} ko=${endA ? arenaPlayer(endA, idA)?.ko : "?"}`);
  await sleep(1000);
  const cashAfter = (await st(pageA)).cash;
  check("thưởng FFA +30.000đ đúng 1 lần", cashAfter === cashABefore + 30000,
    `cash ${cashABefore} -> ${cashAfter}`);
  const feedOk = await H(pageA, () =>
    document.getElementById("killfeed").textContent.includes("KO"));
  check("kill feed hiện KO", feedOk);
  for (const p of pages) await H(p, () => window.__mapgame.arenaLeave()).catch(() => {});
  await sleep(1000);
});

await guard("đội 2v2: không đánh trúng đồng đội, KO địch tính điểm đội", async () => {
  for (const p of pages) await H(p, () => window.__mapgame?.arenaLeave()).catch(() => {});
  await sleep(900);
  const created = await H(pageA, (stats) => window.__mapgame.arenaCreate(
    { mode: "team2", team: 0, stats }), STRONG);
  check("A tạo phòng team2 đội Đỏ", created?.ok);
  const code = created.room;
  await H(pageB, ([c, stats]) => window.__mapgame.arenaJoin(c, "", { stats, team: 0 }), [code, WEAK]);
  await H(pageC, ([c, stats]) => window.__mapgame.arenaJoin(c, "", { stats, team: 1 }), [code, WEAK]);
  await H(pageD, ([c, stats]) => window.__mapgame.arenaJoin(c, "", { stats, team: 1 }), [code, WEAK]);
  const s = await waitArena(pageA, (x) => x.arena.players.length === 4 && x.arena.phase === "fighting");
  check("team2 đủ 4 người vào trận", Boolean(s),
    `teams=${s?.arena.players.map((p) => p.team).join(",")}`);
  const idA = (await st(pageA)).myId;
  const idB = (await st(pageB)).myId;
  const idC = (await st(pageC)).myId;
  // A + đồng đội B tụ lại, địch ở xa: A đấm không trúng B.
  await Promise.all([driveTo(pageA, -6, 1.2, 90000, 1.6), driveTo(pageB, -5, 1.2, 90000, 1.6)]);
  await sleep(800);
  const bHpBefore = arenaPlayer(await st(pageA), idB)?.hp;
  await H(pageA, () => window.__mapgame.attack("punch"));
  await sleep(1000);
  const bHpAfter = arenaPlayer(await st(pageA), idB)?.hp;
  check("đồng đội không bị đánh trúng", bHpBefore === bHpAfter && bHpAfter === 20,
    `B hp ${bHpBefore} -> ${bHpAfter}`);
  // Địch C chạy tới A, A KO C -> điểm đội Đỏ +1.
  let teamScored = false;
  for (let i = 0; i < 25; i++) {
    const cur = await st(pageA);
    if (cur.arena.teamScores[0] >= 1) { teamScored = true; break; }
    const aP = arenaPlayer(cur, idA);
    const cP = arenaPlayer(cur, idC);
    if (!aP || !cP || cP.dead) { await sleep(900); continue; }
    if (Math.hypot(aP.x - cP.x, aP.z - cP.z) > 2.3) {
      await Promise.all([driveTo(pageA, cP.x, cP.z, 45000, 1.9),
        driveTo(pageC, aP.x, aP.z, 45000, 1.9)]);
      continue;
    }
    await H(pageA, (m) => window.__mapgame.attack(m), ["special", "kick", "punch"][i % 3]);
    await sleep(900);
  }
  const end = await st(pageA);
  check("KO địch tính điểm đội Đỏ", teamScored || end.arena.teamScores[0] >= 1,
    `teamScores=${end.arena.teamScores.join("-")}`);
  await shot(pageA, "team2");
  for (const p of pages) await H(p, () => window.__mapgame.arenaLeave()).catch(() => {});
  await sleep(1000);
});

await guard("PvE boss 2 người: cùng đánh boss, chia thưởng theo đóng góp", async () => {
  for (const p of pages) await H(p, () => window.__mapgame?.arenaLeave()).catch(() => {});
  await sleep(900);
  const cashA0 = (await st(pageA)).cash;
  const cashC0 = (await st(pageC)).cash;
  const created = await H(pageA, (stats) => window.__mapgame.arenaCreate(
    { mode: "pve", startWave: 3, stats }), BOSS_FIGHTER);
  check("A tạo PvE từ sóng boss", created?.ok);
  const code = created.room;
  await H(pageC, ([c, stats]) => window.__mapgame.arenaJoin(c, "", { stats }), [code, BOSS_FIGHTER]);
  const s = await waitArena(pageA, (x) =>
    x.arena.wave === 3 && x.arena.npcs.some((n) => n.boss && !n.dead));
  check("boss Ông Trùm xuất hiện sóng 3", Boolean(s),
    `wave=${s?.arena.wave} npcs=${s?.arena.npcs.length}`);
  await shot(pageA, "pve-boss");
  let cleared = false;
  for (let i = 0; i < 60; i++) {
    const cur = await st(pageA);
    if (!cur.arena) break;
    if (cur.arena.waveState === "between" || cur.arena.wave > 3) { cleared = true; break; }
    const alive = cur.arena.npcs.filter((n) => !n.dead);
    if (!alive.length) { await sleep(900); continue; }
    const target = alive.find((n) => n.boss) ?? alive[0];
    const aP = arenaPlayer(cur, (await st(pageA)).myId);
    const cP = arenaPlayer(cur, (await st(pageC)).myId);
    const near = (p) => p && Math.hypot(p.x - target.x, p.z - target.z) <= 2.4;
    const jobs = [];
    if (near(aP)) jobs.push(H(pageA, (m) => window.__mapgame.attack(m), ["special", "kick", "punch"][i % 3]));
    else jobs.push(driveTo(pageA, target.x, target.z, 30000, 1.9));
    if (near(cP)) jobs.push(H(pageC, (m) => window.__mapgame.attack(m), ["kick", "special", "punch"][i % 3]));
    else jobs.push(driveTo(pageC, target.x, target.z, 30000, 1.9));
    await Promise.all(jobs);
    await sleep(700);
  }
  const end = await waitArena(pageA, (x) => x.arena.waveState === "between" || x.arena.wave > 3, 45000);
  check("qua sóng boss", cleared || Boolean(end),
    `wave=${end?.arena.wave} state=${end?.arena.waveState}`);
  await sleep(1200);
  const gainA = (await st(pageA)).cash - cashA0;
  const gainC = (await st(pageC)).cash - cashC0;
  check("chia thưởng sóng boss cho cả 2 theo đóng góp (tổng ~75.000)",
    gainA > 0 && gainC > 0 && Math.abs(gainA + gainC - 75000) <= 4,
    `A+${gainA} C+${gainC} tổng=${gainA + gainC}`);
  for (const p of [pageA, pageC]) await H(p, () => window.__mapgame.arenaLeave()).catch(() => {});
  await sleep(900);
});

await guard("sinh tồn vòng bo thu hẹp", async () => {
  for (const p of pages) await H(p, () => window.__mapgame?.arenaLeave()).catch(() => {});
  await sleep(900);
  const created = await H(pageA, (stats) => window.__mapgame.arenaCreate(
    { mode: "survival", stats }), STRONG);
  check("A tạo phòng sinh tồn", created?.ok);
  await H(pageC, ([c, stats]) => window.__mapgame.arenaJoin(c, "", { stats }), [created.room, WEAK]);
  const s1 = await waitArena(pageA, (x) => x.arena.phase === "fighting" && x.arena.zone);
  const r1 = s1?.arena.zone.r;
  await sleep(7000);
  const r2 = (await st(pageA)).arena.zone.r;
  check("vòng bo thu hẹp theo thời gian", r1 > r2, `r ${r1} -> ${r2}`);
  for (const p of [pageA, pageC]) await H(p, () => window.__mapgame.arenaLeave()).catch(() => {});
  await sleep(800);
});

await guard("PvE một mình offline (không server): boss + đánh giảm HP", async () => {
  const page = await newPage(ctxB);
  await page.goto(`${BASE}/mapgame/battle.html?ws=ws://127.0.0.1:9/ws`, { waitUntil: "commit", timeout: 120000 });
  check("battle offline boot", await waitFn(page, () =>
    window.__mapgame?.page === "battle" && window.__mapgame.state().me, 120000));
  await sleep(1500);
  const off = await st(page);
  check("offline báo rõ, PvP cần server", off.online === false, `online=${off.online}`);
  await H(page, () => window.__mapgame.startOfflinePve(3));
  const bossOk = await waitFn(page, () =>
    window.__mapgame.state().offlinePve?.npcs.some((n) => n.boss && !n.dead), 30000);
  check("PvE offline sóng boss xuất hiện", bossOk);
  let hpDropped = false;
  for (let i = 0; i < 30 && !hpDropped; i++) {
    const cur = await st(page);
    const boss = cur.offlinePve?.npcs.find((n) => n.boss);
    if (!boss) break;
    if (boss.hp < boss.maxHp) { hpDropped = true; break; }
    if (Math.hypot(cur.me.x - boss.x, cur.me.z - boss.z) > 1.9) {
      await driveTo(page, boss.x, boss.z, 45000, 1.6);
      continue;
    }
    await H(page, () => window.__mapgame.attack("kick"));
    await sleep(950);
  }
  check("đánh boss offline HP giảm", hpDropped);
  await shot(page, "pve-offline");
  check("offline 0 pageerror", page.errors.length === 0, page.errors.slice(0, 2).join(" | "));
  await page.close();
});

await guard("mobile 390px battle: tràn ngang 0 + joystick/nút đấu", async () => {
  const mctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mp = await newPage(mctx);
  await mp.goto(`${BASE}/mapgame/battle.html`, { waitUntil: "commit", timeout: 120000 });
  check("mobile battle boot", await waitFn(mp, () =>
    window.__mapgame?.page === "battle" && window.__mapgame.state().me, 120000));
  await sleep(900);
  const w = await H(mp, () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
  check("mobile battle tràn ngang 0", w <= 391, `scrollWidth=${w}`);
  const controls = await H(mp, () => {
    const vis = (id) => {
      const r = document.getElementById(id)?.getBoundingClientRect();
      return Boolean(r && r.width > 0 && r.height > 0);
    };
    return { joy: vis("joystick"), punch: vis("btn-punch"), kick: vis("btn-kick"),
      guard: vis("btn-guard"), dodge: vis("btn-dodge"), special: vis("btn-special") };
  });
  check("mobile đủ joystick + Đấm/Đá/Đỡ/Né/Chiêu",
    Object.values(controls).every(Boolean), JSON.stringify(controls));
  await shot(mp, "mobile");
  check("mobile 0 pageerror", mp.errors.length === 0, mp.errors.slice(0, 2).join(" | "));
  await mctx.close();
});

for (const [name, page] of [["A", pageA], ["B", pageB], ["C", pageC], ["D", pageD]]) {
  check(`client ${name} 0 pageerror/console error`, page.errors.length === 0,
    page.errors.slice(0, 3).join(" | "));
}
await ctxA.close();
await ctxB.close();
await browser.close();
log(`# TỔNG: ${pass} PASS / ${fail} FAIL`);
fs.writeFileSync(path.join(HERE, "probe-arena-results.txt"), results.join("\n") + "\n");
process.exit(fail ? 1 : 0);
