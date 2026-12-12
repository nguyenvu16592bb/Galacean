/**
 * probe-harness.mjs — dùng chung cho probe-save / probe-vehicles-house:
 * tự dựng Go server (static+ws 1 cổng, data tạm), seed tài khoản giàu
 * trực tiếp vào data.json (khóa sha256 token như server), mở Chromium
 * SwiftShader, seed save local rồi reload chờ online.
 */
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire("/home/hatch/workspace/package.json");
const { chromium } = require("playwright-core");
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, "..");
export const SHOTS = path.join(ROOT, "shots");
fs.mkdirSync(SHOTS, { recursive: true });
export const TAG = Date.now().toString(36).slice(-5);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeChecker(name) {
  let pass = 0, fail = 0;
  const results = [];
  const log = (line) => { results.push(line); console.log(line); };
  return {
    log,
    check(label, ok, detail = "") {
      if (ok) pass++; else fail++;
      log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? " — " + detail : ""}`);
    },
    async guard(label, fn) {
      try { await fn(); }
      catch (e) { this.check(label, false, `exception: ${String(e).slice(0, 400)}`); }
    },
    finish(errors) {
      this.check("0 pageerror", errors.length === 0, errors.slice(0, 3).join(" | "));
      log(`# ${name}: ${pass} PASS / ${fail} FAIL`);
      fs.writeFileSync(path.join(HERE, `${name}-results.txt`), results.join("\n") + "\n");
      return fail;
    },
  };
}

async function portFree(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`,
      { signal: AbortSignal.timeout(700) });
    return !res.ok;
  } catch { return true; }
}

/** Seed tài khoản vào data.json trước khi server chạy. */
export function seedAccountFile(dataFile, { token, name, cash = 50000000000, level = 200 }) {
  const key = crypto.createHash("sha256").update(token).digest("hex");
  let snap = { schemaVersion: 2, accounts: {}, guilds: {}, listings: [], communitySold: 0 };
  if (fs.existsSync(dataFile)) {
    try { snap = JSON.parse(fs.readFileSync(dataFile, "utf8")); } catch { /* tạo mới */ }
  }
  snap.accounts[key] = {
    name, char: 1, cash, inventory: { "tra-da": 50, "banh-mi": 30 },
    revenue: 0, reputation: 100, level, xp: 0, selectedTitle: "", titleRewards: [],
    potential: { str: 0, vit: 0, agi: 0, int: 0, luk: 0 },
    bossKills: {}, bossBestMs: {}, txIds: [], nameSeq: 1,
    friends: [], blocked: [], friendRequests: [], friendliness: {},
    guild: "", couple: "", affection: 0, title: "", status: "", frame: "",
    battleWins: 0, battleKOs: 0, rpsWins: 0, reports: 0, ratingsReceived: [], mail: [],
  };
  fs.writeFileSync(dataFile, JSON.stringify(snap));
  return key;
}

export class ProbeServer {
  constructor(prefix) { this.prefix = prefix; this.proc = null; }
  async start(seedFn = null) {
    let port = 0;
    for (let p = 18140; p < 18220; p++) if (await portFree(p)) { port = p; break; }
    if (!port) throw new Error("không có cổng trống");
    this.port = port;
    this.tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `${this.prefix}-`));
    this.dataFile = path.join(this.tmpDir, "data.json");
    if (seedFn) seedFn(this.dataFile);
    const goBin = fs.existsSync(path.join(os.homedir(), "go/bin/go"))
      ? path.join(os.homedir(), "go/bin/go") : "go";
    this.bin = path.join(this.tmpDir, "hangrong-server");
    const build = spawnSync(goBin, ["build", "-o", this.bin, "."],
      { cwd: path.join(ROOT, "server-go"), encoding: "utf8", timeout: 180000 });
    if (build.status !== 0) throw new Error(`go build lỗi: ${(build.stderr || "").slice(0, 500)}`);
    await this.spawnServer();
    return this.base;
  }
  async spawnServer() {
    const logFd = fs.openSync(path.join(this.tmpDir, "server.log"), "a");
    this.proc = spawn(this.bin, [], {
      cwd: this.tmpDir,
      env: { ...process.env, HOST: "127.0.0.1", PORT: String(this.port),
        STATIC_DIR: ROOT, DATA_FILE: this.dataFile,
        PVP_DATA_FILE: path.join(this.tmpDir, "pvp.json"),
        SOCIAL_DATA_FILE: path.join(this.tmpDir, "social.json"),
        NEIGHBOR_DATA_FILE: path.join(this.tmpDir, "neighbor.json"),
        SHOPPRO_DATA_FILE: path.join(this.tmpDir, "shoppro.json") },
      stdio: ["ignore", logFd, logFd],
    });
    this.base = `http://127.0.0.1:${this.port}`;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`${this.base}/health`, { signal: AbortSignal.timeout(1000) });
        if (res.ok) return;
      } catch { /* chờ */ }
      await sleep(500);
    }
    throw new Error(`server không lên, log ${this.tmpDir}/server.log`);
  }
  async restart() {
    await this.stop();
    await sleep(600);
    await this.spawnServer();
  }
  async stop() {
    if (!this.proc) return;
    const proc = this.proc;
    this.proc = null;
    proc.kill("SIGTERM");
    await Promise.race([
      new Promise((r) => proc.on("exit", r)),
      sleep(6000).then(() => proc.kill("SIGKILL")),
    ]);
  }
  url(page, extra = "") {
    const ws = `ws://127.0.0.1:${this.port}/ws`;
    return `${this.base}/mapgame/${page}?ws=${encodeURIComponent(ws)}${extra}`;
  }
}

export async function launchBrowser() {
  const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
  return chromium.launch({
    executablePath: exe,
    args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"],
  });
}

export const H = (page, fn, arg) => page.evaluate(fn, arg);
export async function waitFn(page, expr, timeout = 90000, arg = null) {
  try { await page.waitForFunction(expr, arg, { timeout }); return true; }
  catch { return false; }
}
export const st = (page) => H(page, () => window.__mapgame.state());
export async function shot(page, name) {
  try { await page.screenshot({ path: path.join(SHOTS, `${name}.png`), timeout: 90000 }); }
  catch (e) { console.log(`WARN screenshot ${name}: ${String(e).slice(0, 160)}`); }
}
export function trackErrors(page, errors) {
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("WebSocket connection")) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => d.accept().catch(() => {}));
}

/** Seed save local (schema v1 cũ để kiểm migration) TRƯỚC khi trang chạy
 * (addInitScript) để autosave của lần tải đầu không ghi đè token seed.
 * Marker theo token: chỉ seed 1 lần/context, reload sau giữ dữ liệu thật. */
export async function seedPage(page, pageUrl, { name, token, level = 200, cash = 50000000000 }) {
  await page.addInitScript(([n, tok, lv, c]) => {
    const marker = `hangrong.probe.seeded.${tok}`;
    if (localStorage.getItem(marker)) return;
    localStorage.setItem(marker, "1");
    localStorage.setItem("hangrong.save.v1", JSON.stringify({
      version: 1, created: true, name: n,
      appearance: { gender: "nam", face: 0, hairStyle: 2, hairColor: [0.2, 0.15, 0.1],
        skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
      cash: c, inventory: { "tra-da": 50, "banh-mi": 30 }, shelf: ["tra-da"], priceTier: 1,
      stallOpen: true, spread: false, stallSlot: -1, stallTier: 0, decors: [],
      businessType: "Ăn uống vỉa hè", districtId: "khu1", unlockedDistricts: ["khu1"],
      fashionOwned: [], fashionEquipped: {}, level: lv, xp: 0, selectedTitle: "",
      titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
      potential: { str: 0, vit: 0, agi: 0, int: 0, luk: 0 }, bossKills: {}, bossBestMs: {},
      reputation: 100, health: 75, day: 1, weather: "nang", marketMul: {},
      today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
      totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
      friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
      history: [], soundOn: false, token: tok,
    }));
  }, [name, token, level, cash]);
  await page.goto(pageUrl, { waitUntil: "commit", timeout: 120000 });
  return waitFn(page, () => window.__mapgame?.state().online, 120000);
}
