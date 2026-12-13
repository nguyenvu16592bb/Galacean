/**
 * probe-audio.mjs — kiểm mapgame/audio-pro.js bằng Chromium headless:
 * chưa gesture thì không tạo AudioContext, click thật -> ctx running,
 * đổi đủ 15 zone BGM + alias + sting, phát đủ 33 SE, volume/mute nhớ
 * localStorage qua reload, panel 🔊 chụp shots/audio-panel.png.
 * Chạy: node tests/probe-audio.mjs
 */
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire("/home/hatch/workspace/package.json");
const { chromium } = require("playwright-core");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const SHOTS = path.join(ROOT, "shots");
fs.mkdirSync(SHOTS, { recursive: true });

const TEST_PAGE = `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>audio test</title>
<body style="margin:0;background:#2b1d12;color:#ffe9c4;font-family:system-ui">
<h1 style="padding:16px">Hàng Rong — audio-pro test</h1>
<p style="padding:0 16px">Chạm vào trang để mở khóa âm thanh.</p>
<script type="module">
import * as A from "/mapgame/audio-pro.js";
window.A = A;
A.initAudio();
A.playBgm("pho");           // xếp hàng trước gesture
A.mountAudioPanel();
</script></body>`;

const MIME = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css" };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/__audio_test.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(TEST_PAGE);
  }
  const file = path.join(ROOT, url);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); return res.end("nf");
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

let pass = 0, fail = 0;
const lines = [];
const check = (label, ok, detail = "") => {
  ok ? pass++ : fail++;
  const line = `${ok ? "PASS" : "FAIL"} ${label}${detail ? " — " + detail : ""}`;
  lines.push(line); console.log(line);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({
  executablePath: exe,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

await page.goto(`${base}/__audio_test.html`);
await page.waitForFunction(() => window.A);
await sleep(300);

let st = await page.evaluate(() => A.audioState());
check("chưa gesture: chưa tạo AudioContext", st.ctxState === "none" && !st.unlocked, JSON.stringify(st.ctxState));
check("playBgm trước gesture xếp hàng zone pho", st.bgmZone === "pho" && !st.bgmPlaying);
check("sfx trước gesture trả false, không đếm",
  await page.evaluate(() => A.sfx("coin") === false && A.audioState().sfxCount === 0));
check("danh sách zone >=14", st.zones.length >= 14, st.zones.join(","));
check("danh sách SE >=30", st.sfxNames.length >= 30, `${st.sfxNames.length} SE`);

await page.mouse.click(120, 300); // gesture thật
await page.waitForFunction(() => A.audioState().ctxState === "running", null, { timeout: 5000 })
  .catch(() => {});
st = await page.evaluate(() => A.audioState());
check("sau click: ctx running + unlocked", st.ctxState === "running" && st.unlocked, st.ctxState);
check("BGM chờ tự phát zone pho", st.bgmPlaying && st.bgmZone === "pho");

// đổi đủ mọi zone (crossfade chồng nhau không lỗi)
const zoneResults = await page.evaluate(async () => {
  const out = [];
  for (const z of A.BGM_ZONES) {
    out.push([z, A.playBgm(z), A.audioState().bgmZone]);
    await new Promise((r) => setTimeout(r, 90));
  }
  return out;
});
check("đổi đủ 15 zone BGM", zoneResults.every(([z, r, cur]) => r === z && cur === z),
  zoneResults.map(([z]) => z).join(","));
const alias = await page.evaluate(() => [
  A.playBgm("hang-rong"), A.playBgm("cho-dau-moi"), A.playBgm("weather"),
  A.playBgm("khong-co-zone-nay"), A.audioState().bgmZone,
]);
check("alias hang-rong/cho-dau-moi/weather + zone lạ null",
  alias[0] === "pho" && alias[1] === "cho" && alias[2] === "mua" && alias[3] === null && alias[4] === "mua",
  alias.join("/"));
const sting = await page.evaluate(() => {
  const before = A.audioState().bgmZone;
  const r1 = A.playBgm("thang"); const r2 = A.playBgm("thua");
  return [r1, r2, before, A.audioState().bgmZone];
});
check("sting thang/thua không đổi zone loop", sting[0] === "thang" && sting[1] === "thua" && sting[2] === sting[3]);

// phát đủ mọi SE
const sfxRes = await page.evaluate(() => {
  const before = A.audioState().sfxCount;
  const results = A.SFX_NAMES.map((n) => [n, A.sfx(n)]);
  return { before, after: A.audioState().sfxCount, bad: results.filter(([, ok]) => !ok).map(([n]) => n) };
});
check("phát đủ mọi SE, sfxCount tăng đúng", sfxRes.bad.length === 0 && sfxRes.after - sfxRes.before === st.sfxNames.length,
  `+${sfxRes.after - sfxRes.before}, lỗi: ${sfxRes.bad.join(",") || "không"}`);
check("sfx tên lạ trả false", await page.evaluate(() => A.sfx("khong-co") === false));

// volume + mute + localStorage
await page.evaluate(() => { A.setBgmVolume(0.35); A.setSfxVolume(0.55); A.toggleMute(true); });
st = await page.evaluate(() => A.audioState());
const stored = await page.evaluate(() => localStorage.getItem("hangrong.audio.v1"));
check("set volume + mute", st.bgmVol === 0.35 && st.sfxVol === 0.55 && st.muted === true, stored);
check("volume kẹp 0..1", await page.evaluate(() => A.setBgmVolume(9) === 1 && A.setBgmVolume(-2) === 0));
await page.evaluate(() => { A.setBgmVolume(0.35); }); // khôi phục cho reload check

// panel: mở, chụp ảnh
await page.evaluate(() => A.toggleMute(false));
await page.locator(".hangrong-audio-panel > button").click();
await sleep(350);
const panelVisible = await page.evaluate(() => {
  const p = document.querySelector(".hangrong-audio-panel > div");
  const r = p.getBoundingClientRect();
  return getComputedStyle(p).display !== "none" && r.width > 150 && r.right <= innerWidth + 1;
});
check("panel 🔊 mở, không tràn màn hình phone", panelVisible);
await page.screenshot({ path: path.join(SHOTS, "audio-panel.png") });

// reload: settings nhớ, ctx lại chờ gesture
await page.reload();
await page.waitForFunction(() => window.A);
await sleep(250);
st = await page.evaluate(() => A.audioState());
check("reload nhớ volume/mute từ localStorage",
  st.bgmVol === 0.35 && st.sfxVol === 0.55 && st.muted === false, JSON.stringify(st));
check("reload: ctx chờ gesture lại", st.ctxState === "none" && !st.unlocked);
const btnIcon = await page.evaluate(() =>
  document.querySelector(".hangrong-audio-panel > button")?.textContent);
check("panel tự mount lại sau reload, icon 🔊", btnIcon === "🔊", btnIcon);

// stopBgm
await page.mouse.click(120, 300);
await page.waitForFunction(() => A.audioState().ctxState === "running", null, { timeout: 5000 }).catch(() => {});
await page.evaluate(() => { A.playBgm("boss"); });
await sleep(200);
const stopped = await page.evaluate(() => { A.stopBgm(); const s = A.audioState(); return !s.bgmPlaying && s.bgmZone === null; });
check("stopBgm dừng loop, zone null", stopped);

check("0 pageerror/console error", errors.length === 0, errors.slice(0, 3).join(" | "));
console.log(`# probe-audio: ${pass} PASS / ${fail} FAIL`);
fs.writeFileSync(path.join(HERE, "probe-audio-results.txt"), lines.join("\n") + `\n# probe-audio: ${pass} PASS / ${fail} FAIL\n`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
