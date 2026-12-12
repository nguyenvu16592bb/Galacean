/**
 * probe-chat-crowd.mjs — Kiểm chat ẩn mặc định + NPC không chồng nhau.
 * - Chat: vào game chỉ thấy nút 💬; bot gửi tin -> huy hiệu + preview;
 *   chạm nút -> khung hiện, gửi/nhận thật qua WS; chạm ngoài -> ẩn lại;
 *   trạng thái nhớ trong phiên (reload).
 * - NPC: 9 khách tự đi xếp hàng theo slot (đo khoảng cách cặp gần nhất),
 *   rồi dồn 32 khách vào 1 điểm -> separation + slot phải tản ra không xuyên.
 * Chạy: node tests/probe-chat-crowd.mjs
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
const TAG = Date.now().toString(36).slice(-6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, detail = "") => {
  if (ok) pass++; else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};

// server local
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "probe-chat-"));
const bin = path.join(tmpDir, "hangrong-server");
const go = fs.existsSync(`${process.env.HOME}/go/bin/go`) ? `${process.env.HOME}/go/bin/go` : "go";
const build = spawnSync(go, ["build", "-o", bin, "."], { cwd: path.join(ROOT, "server-go"), encoding: "utf8", timeout: 180000 });
if (build.status !== 0) throw new Error("go build: " + build.stderr);
let port = 0;
for (let p = 18530; p < 18630; p++) {
  const free = await new Promise((res) => {
    const s = net.createServer();
    s.once("error", () => res(false));
    s.listen(p, "127.0.0.1", () => s.close(() => res(true)));
  });
  if (free) { port = p; break; }
}
const serverProc = spawn(bin, [], {
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port),
    DATA_FILE: path.join(tmpDir, "data.json"), STATIC_DIR: ROOT },
  stdio: "ignore",
});
const BASE = `http://127.0.0.1:${port}`;
for (let i = 0; i < 80; i++) {
  try { const r = await fetch(`${BASE}/health`); if (r.ok) break; } catch { /* chờ */ }
  await sleep(250);
}

const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({ executablePath: exe,
  args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const H = (fn, arg) => page.evaluate(fn, arg);
const state = () => H(() => window.__hangrong.state()).catch(() => null);
async function waitState(pred, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await state();
    if (s && pred(s)) return s;
    await sleep(400);
  }
  return state();
}

await page.goto(`${BASE}/index.html`, { waitUntil: "commit", timeout: 120000 });
await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
await H(([tok]) => {
  localStorage.setItem("hangrong.save.v1", JSON.stringify({
    version: 1, created: true, name: "Chủ Chat",
    appearance: { gender: "nu", face: 0, hairStyle: 0, hairColor: [0.22, 0.15, 0.1],
      skin: [0.98, 0.8, 0.65], shirt: [0.95, 0.45, 0.35], pants: [0.3, 0.45, 0.8] },
    cash: 500000, inventory: { "tra-da": 10 }, shelf: ["tra-da"], priceTier: 1,
    stallOpen: true, spread: false, stallSlot: 2, stallTier: 1, decors: [],
    businessType: "Ăn uống vỉa hè", districtId: "khu1", unlockedDistricts: ["khu1"],
    fashionOwned: [], fashionEquipped: {}, level: 20, xp: 0, selectedTitle: "",
    titleRewardsClaimed: [], auraOn: true, auraOthers: 2,
    reputation: 25, health: 75, day: 1, weather: "nang", marketMul: {},
    today: { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 },
    totals: { served: 0, revenue: 0, battleWins: 0, gifts: 0, visits: 0 },
    friendliness: {}, visitHistory: [], questsClaimed: [], achievementsClaimed: [],
    history: [], soundOn: false, token: tok,
  }));
  sessionStorage.removeItem("hangrong.chatOpen");
}, [`probe-chat-${TAG}-token`]);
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
await waitState((s) => s.online);
await H(() => window.__hangrong.movePlayer(-4, 0.2));
await sleep(1500);

const chatUi = () => H(() => {
  const box = document.getElementById("chat-box");
  const tog = document.getElementById("chat-toggle");
  const badge = document.getElementById("chat-badge");
  const preview = document.getElementById("chat-preview");
  const joy = document.getElementById("joystick").getBoundingClientRect();
  const tr = tog.getBoundingClientRect();
  return {
    boxVisible: !box.classList.contains("hidden") && getComputedStyle(box).display !== "none",
    toggleVisible: getComputedStyle(tog).display !== "none",
    badge: badge.textContent, badgeVisible: getComputedStyle(badge).display !== "none",
    previewVisible: getComputedStyle(preview).display !== "none",
    previewText: preview.textContent,
    toggleAboveJoystick: tr.bottom <= joy.top + 4,
    stored: sessionStorage.getItem("hangrong.chatOpen"),
  };
});

let ui = await chatUi();
check("chat mặc định ẩn, chỉ nút 💬", !ui.boxVisible && ui.toggleVisible, JSON.stringify(ui));
check("nút chat không che joystick", ui.toggleAboveJoystick);
await page.screenshot({ path: path.join(ROOT, "shots", "chat-hidden.png") });

// Bot vào + gửi chat khi đang ẩn
const botChats = [];
const bot = new WebSocket(`ws://127.0.0.1:${port}/ws`);
await new Promise((resolve) => {
  bot.onopen = () => bot.send(JSON.stringify({
    type: "hello", name: "BotChat", char: 1,
    token: `probe-chat-${TAG}-bot-token`, session: `probe-chat-${TAG}-bot-session`,
    area: "street", level: 15, xp: 0, selectedTitle: "",
  }));
  bot.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data));
    if (m.type === "welcome") resolve();
    if (m.type === "chat") botChats.push(m);
  };
  setTimeout(resolve, 10000);
});
bot.send(JSON.stringify({ type: "move", x: -2.5, z: 1.2, yaw: 0, spread: false, area: "street" }));
await sleep(600);
bot.send(JSON.stringify({ type: "chat", text: "Chào chủ quán, trà đá ngon quá!" }));
await sleep(1500);
ui = await chatUi();
const st1 = await state();
check("tin mới khi ẩn: huy hiệu chưa đọc", ui.badgeVisible && Number(ui.badge) >= 1 && st1.chatUnread >= 1,
  `badge=${ui.badge} unread=${st1.chatUnread}`);
check("tin mới khi ẩn: preview ngắn hiện", ui.previewVisible && ui.previewText.includes("BotChat"), ui.previewText);
check("khung chat vẫn ẩn khi có tin", !ui.boxVisible);

// Chạm nút chat -> hiện, badge xóa
const togBox = await page.locator("#chat-toggle").boundingBox();
await page.mouse.click(togBox.x + togBox.width / 2, togBox.y + togBox.height / 2);
await sleep(700);
ui = await chatUi();
check("chạm nút 💬 hiện khung chat + xóa huy hiệu", ui.boxVisible && !ui.badgeVisible && ui.stored === "1", JSON.stringify(ui));
await page.screenshot({ path: path.join(ROOT, "shots", "chat-shown.png") });

// Gửi chat thật từ khung -> bot nhận
await page.fill("#chat-input", "Cảm ơn bạn, mời ghé sạp nhé!");
await page.click("#chat-send");
await sleep(1500);
check("gửi chat từ khung, bot nhận được", botChats.some((m) => String(m.text).includes("mời ghé sạp")),
  JSON.stringify(botChats.map((m) => m.text)));
bot.send(JSON.stringify({ type: "chat", text: "Ok mai mình ghé tiếp!" }));
await sleep(1500);
const logText = await H(() => document.getElementById("chat-log").textContent);
check("nhận chat hiện trong khung đang mở", logText.includes("mai mình ghé tiếp"));

// Chạm ngoài (canvas) -> ẩn lại
await page.mouse.click(330, 300);
await sleep(700);
ui = await chatUi();
check("chạm ngoài ẩn chat lại + nhớ trạng thái", !ui.boxVisible && ui.toggleVisible && ui.stored === "0", JSON.stringify(ui));

// Mở rồi reload -> nhớ mở trong phiên
await page.mouse.click(togBox.x + togBox.width / 2, togBox.y + togBox.height / 2);
await sleep(500);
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
await waitState((s) => s.online);
await sleep(1000);
ui = await chatUi();
check("reload nhớ trạng thái chat đang mở", ui.boxVisible, JSON.stringify(ui));
await H(() => { sessionStorage.setItem("hangrong.chatOpen", "0"); });

// ---------- NPC đông: 9 khách tự xếp hàng ----------
await H(() => {
  const g = window.__hangrong.game;
  g.customers.slice().forEach((c) => g.removeCustomer(c));
  window.__hangrong.movePlayer(-4, -0.4);
  for (let i = 0; i < 9; i++) window.__hangrong.spawnCustomer();
  // Đặt điểm xuất phát gần hơn (SwiftShader game-time chậm ~5x, đi từ x=±29
  // quá lâu) — vẫn tự đi vào slot bằng steering thật.
  g.customers.forEach((c, i) => {
    c.state = "walk-in"; c.patience = 600; c.patienceMax = 600;
    c.parts.root.transform.setPosition(c.slotX + (i % 2 ? 3 : -3), 0, c.slotZ + 1.2);
  });
});
const queueState = await waitState((s) => s.waiting >= 7, 90000);
await sleep(2500);
const q = await H(() => {
  const g = window.__hangrong.game;
  return {
    customers: g.customers.length, waiting: g.customers.filter((c) => c.state === "waiting").length,
    slots: g.customers.map((c) => c.slotIdx),
    minDist: g.npcMinPairDist(),
    pos: g.customers.map((c) => {
      const p = c.parts.root.transform.position;
      return [Math.round(p.x * 100) / 100, Math.round(p.z * 100) / 100, c.state];
    }),
  };
});
check("9 khách xếp hàng slot riêng", new Set(q.slots).size === q.slots.length && q.waiting >= 7,
  `waiting=${q.waiting} slots=${q.slots.join(",")}`);
check("hàng khách không chồng (cặp gần nhất ≥0,55m)", q.minDist >= 0.55,
  `minDist=${q.minDist}m pos=${JSON.stringify(q.pos)}`);
await page.screenshot({ path: path.join(ROOT, "shots", "npc-queue-9.png") });

// ---------- Dồn 32 khách 1 điểm -> phải tản ra ----------
await H(() => {
  const g = window.__hangrong.game;
  while (g.customers.length < 32) window.__hangrong.spawnCustomer();
  g.customers.forEach((c) => {
    c.state = "waiting"; c.patience = 600; c.patienceMax = 600;
    c.parts.root.transform.setPosition(-4, 0, 1.3); // trùng khít 1 điểm
  });
});
await sleep(6000);
const crowd = await H(() => {
  const g = window.__hangrong.game;
  return { customers: g.customers.length, minDist: g.npcMinPairDist(),
    fps: g.testHooks.fps, quality: g.quality };
});
check("32 NPC dồn 1 điểm tản ra không xuyên (≥0,5m)", crowd.minDist >= 0.5,
  `customers=${crowd.customers} minDist=${crowd.minDist}m fpsHook=${crowd.fps} quality=${crowd.quality}`);
await page.screenshot({ path: path.join(ROOT, "shots", "npc-crowd-32.png") });
check("không pageerror", errors.length === 0, errors.slice(0, 2).join(" | "));

console.log(`# probe-chat-crowd: ${pass} PASS / ${fail} FAIL`);
try { bot.close(); } catch { /* đóng */ }
await browser.close().catch(() => {});
serverProc.kill();
process.exit(fail ? 1 : 0);
