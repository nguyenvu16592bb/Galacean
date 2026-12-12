/**
 * probe-perf.mjs — Đo lag index.html khi đông người online.
 *
 * 1 browser headless (SwiftShader, mobile 390px, deviceScaleFactor tuỳ chọn)
 * + N bot WebSocket thật vào cùng server/khu phố, di chuyển 10Hz quanh
 * người chơi (đủ bậc danh hiệu -> hào quang thật). Đo theo từng mốc bot:
 * FPS trung bình, frame time p50/p95/p99, frame >50ms, draw call/frame
 * (đếm drawElements/drawArrays thật ở WebGL), longtask, disconnect,
 * snapshot bytes/giây phía bot, quality scaler + kích thước canvas thật.
 *
 * LƯU Ý: SwiftShader là render phần mềm trên VM, KHÔNG phải GPU điện thoại.
 * Số tuyệt đối không suy ra FPS máy thật; chỉ dùng so sánh tương đối
 * trước/sau trong cùng điều kiện.
 *
 * Chạy local (tự build + chạy server-go, STATIC_DIR = gốc hang-rong):
 *   node tests/probe-perf.mjs --label baseline --bots 8,16,32 --seconds 12
 * Chạy trên server sẵn (vd Railway, đo nhẹ):
 *   node tests/probe-perf.mjs --label railway --base https://host \
 *        --bots 8 --seconds 10
 * Tuỳ chọn: --dsf 2 (mặc định) --settle 4 --shot shots/perf-32.png
 *           --out tests/probe-perf-baseline.json
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire("/home/hatch/workspace/package.json");
const { chromium } = require("playwright-core");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf("--" + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const LABEL = opt("label", "run");
const BOT_STEPS = opt("bots", "8,16,32").split(",").map(Number).filter((n) => n > 0);
const SECONDS = Number(opt("seconds", "12"));
const SETTLE = Number(opt("settle", "4"));
const DSF = Number(opt("dsf", "2"));
const SHOT = opt("shot", path.join(ROOT, "shots", `perf-${LABEL}-mobile.png`));
const OUT = opt("out", "");
let BASE = opt("base", "").replace(/\/$/, "");
const TAG = Date.now().toString(36).slice(-6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10) / 10;
};
const avg = (arr) => arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null;

// ---------- server local (nếu không có --base) ----------
let serverProc = null, tmpDir = null, WS_URL = opt("ws", "");
async function startServer() {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "probe-perf-"));
  const bin = path.join(tmpDir, "hangrong-server");
  const go = fs.existsSync(`${process.env.HOME}/go/bin/go`) ? `${process.env.HOME}/go/bin/go` : "go";
  const build = spawnSync(go, ["build", "-o", bin, "."], {
    cwd: path.join(ROOT, "server-go"), encoding: "utf8", timeout: 180000,
  });
  if (build.status !== 0) throw new Error("go build lỗi: " + build.stderr);
  let port = 0;
  for (let p = 18420; p < 18520; p++) {
    const free = await new Promise((res) => {
      const s = net.createServer();
      s.once("error", () => res(false));
      s.listen(p, "127.0.0.1", () => s.close(() => res(true)));
    });
    if (free) { port = p; break; }
  }
  if (!port) throw new Error("không có cổng trống");
  serverProc = spawn(bin, [], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port),
      DATA_FILE: path.join(tmpDir, "data.json"), STATIC_DIR: ROOT },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  serverProc.stdout.on("data", (d) => { log += d; });
  serverProc.stderr.on("data", (d) => { log += d; });
  BASE = `http://127.0.0.1:${port}`;
  WS_URL = `ws://127.0.0.1:${port}/ws`;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(700) });
      if (r.ok) return;
    } catch { /* chưa lên */ }
    await sleep(250);
  }
  throw new Error("server không lên: " + log.slice(-500));
}
if (!BASE) await startServer();
if (!WS_URL) WS_URL = BASE.replace(/^http/, "ws") + "/ws";
console.log(`# probe-perf label=${LABEL} base=${BASE} ws=${WS_URL} bots=${BOT_STEPS} measure=${SECONDS}s settle=${SETTLE}s viewport=390x844 dsf=${DSF} (SwiftShader, không phải GPU điện thoại)`);

// ---------- bot WS di chuyển thật ----------
const LEVELS = [8, 18, 35, 65, 95, 140, 180, 12];
class Bot {
  constructor(i) {
    this.i = i;
    this.name = `PerfBot${i}`;
    this.level = LEVELS[i % LEVELS.length];
    this.homeX = -9 + (i % 8) * 2.57;
    this.homeZ = 0.2 + Math.floor(i / 8) * 0.8;
    this.phase = i * 1.37;
    this.closed = null;
    this.snapshots = 0; this.snapBytes = 0;
    this.timers = [];
  }
  pos(t) {
    const x = this.homeX + Math.sin(t * 0.4 + this.phase) * 1.15;
    const z = this.homeZ + Math.cos(t * 0.31 + this.phase) * 0.32;
    const vx = Math.cos(t * 0.4 + this.phase) * 0.46;
    const vz = -Math.sin(t * 0.31 + this.phase) * 0.1;
    return { x, z, yaw: Math.atan2(vx, vz) };
  }
  connect() {
    return new Promise((resolve) => {
      const ws = new WebSocket(WS_URL);
      this.ws = ws;
      const to = setTimeout(() => resolve(false), 15000);
      ws.onopen = () => ws.send(JSON.stringify({
        type: "hello", name: this.name, char: this.i % 4,
        token: `probe-perf-${TAG}-${this.i}-token`,
        session: `probe-perf-${TAG}-${this.i}-session`,
        area: "street", level: this.level, xp: 0, selectedTitle: "",
      }));
      ws.onmessage = (ev) => {
        const raw = String(ev.data);
        let m; try { m = JSON.parse(raw); } catch { return; }
        if (m.type === "welcome") { clearTimeout(to); resolve(true); }
        else if (m.type === "snapshot") { this.snapshots++; this.snapBytes += raw.length; }
      };
      ws.onclose = (ev) => { this.closed = { code: ev.code, reason: ev.reason || "" }; };
      ws.onerror = () => { /* onclose ghi nhận */ };
    });
  }
  start() {
    const t0 = performance.now() / 1000;
    this.timers.push(setInterval(() => {
      if (this.ws?.readyState !== WebSocket.OPEN) return;
      const p = this.pos(performance.now() / 1000 - t0 + this.phase);
      this.ws.send(JSON.stringify({ type: "move", x: p.x, z: p.z, yaw: p.yaw, spread: false, area: "street" }));
    }, 100)); // 10Hz như client thật
    this.timers.push(setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN)
        this.ws.send(JSON.stringify({ type: "ping", t: Math.round(performance.now()) }));
    }, 5000));
  }
  stop() {
    this.timers.forEach(clearInterval);
    try { this.ws?.close(); } catch { /* đã đóng */ }
  }
}

// ---------- browser đo frame ----------
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({
  executablePath: exe,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: DSF,
  isMobile: true, hasTouch: true,
});
const page = await ctx.newPage();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error" && !m.text().includes("WebSocket connection")) pageErrors.push(m.text());
});
// Đếm draw call thật + thu frame time bằng rAF (gắn trước khi trang chạy).
await page.addInitScript(() => {
  const perf = { draws: 0, samples: [], longtasks: 0, longtaskMs: 0, running: false };
  window.__perf = perf;
  for (const Ctor of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
    if (!Ctor) continue;
    for (const fn of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
      const orig = Ctor.prototype[fn];
      if (!orig) continue;
      Ctor.prototype[fn] = function (...a) { perf.draws++; return orig.apply(this, a); };
    }
  }
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) { perf.longtasks++; perf.longtaskMs += e.duration; }
    }).observe({ entryTypes: ["longtask"] });
  } catch { /* không hỗ trợ */ }
  perf.start = () => {
    perf.samples = []; perf.longtasks = 0; perf.longtaskMs = 0; perf.running = true;
    let last = performance.now(); let lastDraws = perf.draws;
    const tick = (now) => {
      if (!perf.running) return;
      perf.samples.push({ dt: now - last, draws: perf.draws - lastDraws });
      last = now; lastDraws = perf.draws;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  perf.stop = () => { perf.running = false; return { samples: perf.samples, longtasks: perf.longtasks, longtaskMs: perf.longtaskMs }; };
});

const H = (fn, arg) => page.evaluate(fn, arg);
const state = () => H(() => window.__hangrong.state()).catch(() => null);
async function waitState(pred, timeout = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await state();
    if (s && pred(s)) return { s, ms: Date.now() - t0 };
    await sleep(400);
  }
  return { s: await state(), ms: Date.now() - t0 };
}

await page.goto(`${BASE}/index.html`, { waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
await H(([tok]) => {
  const save = {
    version: 1, created: true, name: "Chủ Đo Perf",
    appearance: { gender: "nu", face: 0, hairStyle: 0, hairColor: [0.22, 0.15, 0.1],
      skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
    cash: 500000, inventory: { "tra-da": 10 }, shelf: ["tra-da"], priceTier: 1,
    stallOpen: true, spread: false, stallSlot: -1, stallTier: 0, decors: [],
    businessType: "Ăn uống vỉa hè", districtId: "khu1", unlockedDistricts: ["khu1"],
    fashionOwned: [], fashionEquipped: {}, level: 65, xp: 0, selectedTitle: "",
    titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
    reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
    today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
    totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
    friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
    history: [], soundOn: false, token: tok,
  };
  localStorage.setItem("hangrong.save.v1", JSON.stringify(save));
}, [`probe-perf-${TAG}-browser-token`]);
await page.reload({ waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
for (let i = 0; i < 20; i++) {
  const inGame = await H(() => {
    const m = document.getElementById("menu");
    if (m && getComputedStyle(m).display === "none") return true;
    window.__hangrong.start(); return false;
  }).catch(() => false);
  if (inGame) break;
  await sleep(800);
}
const boot = await waitState((s) => s.online, 90000);
console.log(`# browser online=${boot.s?.online} sau ${boot.ms}ms remotes=${boot.s?.remotes}`);
await H(() => window.__hangrong.movePlayer(0, 1.2)).catch(() => {});

const bots = [];
const results = [];
for (const target of BOT_STEPS) {
  while (bots.length < target) {
    const bot = new Bot(bots.length);
    const ok = await bot.connect();
    if (!ok) console.log(`# bot ${bot.i} welcome TIMEOUT`);
    bot.start();
    bots.push(bot);
    await sleep(120); // vào lần lượt như người thật, tránh dựng 32 nhân vật 1 frame
  }
  const seen = await waitState((s) => s.renderedRemotes >= target, 60000);
  console.log(`# mốc ${target} bot: renderedRemotes=${seen.s?.renderedRemotes} remotes=${seen.s?.remotes} sau ${seen.ms}ms, settle ${SETTLE}s`);
  await sleep(SETTLE * 1000);
  const snap0 = bots.reduce((a, b) => a + b.snapBytes, 0);
  const snapN0 = bots.reduce((a, b) => a + b.snapshots, 0);
  await H(() => window.__perf.start());
  await sleep(SECONDS * 1000);
  const perf = await H(() => window.__perf.stop());
  const s = await state();
  const canvas = await H(() => {
    const c = document.getElementById("game-canvas");
    return { w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight, dpr: window.devicePixelRatio,
      labels: document.querySelectorAll("#bubbles [data-wx]").length,
      nameTags: document.querySelectorAll("#bubbles .name-tag").length };
  });
  const frames = perf.samples.slice(2); // bỏ 2 frame đầu (mốc start)
  const dts = frames.map((f) => f.dt);
  const draws = frames.map((f) => f.draws);
  const totalMs = dts.reduce((a, b) => a + b, 0);
  const row = {
    label: LABEL, bots: target,
    fps: totalMs > 0 ? Math.round((dts.length / (totalMs / 1000)) * 10) / 10 : null,
    frameP50: pct(dts, 50), frameP95: pct(dts, 95), frameP99: pct(dts, 99),
    frameMax: dts.length ? Math.round(Math.max(...dts)) : null,
    framesOver50ms: dts.filter((d) => d > 50).length,
    frames: dts.length,
    drawCallsPerFrameAvg: avg(draws), drawCallsPerFrameP95: pct(draws, 95),
    longtasks: perf.longtasks, longtaskMs: Math.round(perf.longtaskMs),
    quality: s?.quality ?? null, gameFpsHook: s?.fps ?? null,
    pixelRatio: s?.pixelRatio ?? null, lod: s?.lod ?? null,
    npcMinDist: s?.npcMinDist ?? null,
    online: s?.online ?? null, renderedRemotes: s?.renderedRemotes ?? null,
    botDisconnects: bots.filter((b) => b.closed).length,
    snapshotKBpsPerBot: Math.round(((bots.reduce((a, b) => a + b.snapBytes, 0) - snap0) / Math.max(1, target) / SECONDS) / 102.4) / 10,
    snapshotHzPerBot: Math.round(((bots.reduce((a, b) => a + b.snapshots, 0) - snapN0) / Math.max(1, target) / SECONDS) * 10) / 10,
    canvas, pageErrors: pageErrors.length,
  };
  results.push(row);
  console.log(`PERF ${JSON.stringify(row)}`);
  if (target === BOT_STEPS[BOT_STEPS.length - 1]) {
    fs.mkdirSync(path.dirname(SHOT), { recursive: true });
    await page.screenshot({ path: SHOT, timeout: 90000 }).catch((e) => console.log("# screenshot lỗi " + e));
    console.log(`# screenshot ${SHOT}`);
  }
}

const botDisconnectsFinal = bots.filter((b) => b.closed).length;
bots.forEach((b) => b.stop());
await sleep(500);
const finalState = await state();
console.log(`# cuối: browser online=${finalState?.online} botDisconnects=${botDisconnectsFinal} pageErrors=${pageErrors.length}${pageErrors.length ? " " + JSON.stringify(pageErrors.slice(0, 3)) : ""}`);
console.log("RESULT_JSON " + JSON.stringify({ label: LABEL, base: BASE, dsf: DSF, seconds: SECONDS, results }));
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ label: LABEL, base: BASE, dsf: DSF, seconds: SECONDS, results }, null, 2));
await browser.close().catch(() => {});
if (serverProc) serverProc.kill();
process.exit(0);
