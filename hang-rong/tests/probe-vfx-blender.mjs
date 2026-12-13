/* Probe 36 VFX Blender: gallery đủ 36, atlas tải, phát sprite, tắt/bật,
   index boot + hook blenderVfx sẵn sàng. Chạy: node tests/probe-vfx-blender.mjs [baseUrl] */
import { createRequire } from "node:module";
const { chromium } = createRequire("/home/hatch/workspace/package.json")("playwright-core");
const base = process.argv[2] || "http://127.0.0.1:8099";
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log((cond ? "PASS" : "FAIL"), name, extra); };
const browser = await chromium.launch({ executablePath: process.env.HOME + "/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell", args: ["--enable-unsafe-swiftshader", "--no-sandbox", "--disable-dev-shm-usage"] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(base + "/mapgame/vfx-gallery.html", { waitUntil: "networkidle" });
await page.waitForFunction(() => window.__vfxGallery && window.__vfxGallery.ready(), null, { timeout: 15000 }).catch(() => {});
const g = await page.evaluate(() => ({
  count: window.__vfxGallery?.count, ready: window.__vfxGallery?.ready(),
  cards: document.querySelectorAll(".card").length,
  names: [...document.querySelectorAll(".card b")].map((e) => e.textContent),
}));
ok("gallery 36 thẻ", g.count === 36 && g.cards === 36, JSON.stringify(g.count));
ok("atlas tải được", g.ready === true);
await page.evaluate(() => { BlenderVfx.maxActive = 40; });
const played = await page.evaluate(async () => {
  let n = 0;
  for (const c of BlenderVfx.catalog) if (BlenderVfx.play(c.id, 195, 300, { size: 120 })) n++;
  await new Promise((r) => setTimeout(r, 250));
  return { n, sprites: document.querySelectorAll(".blender-vfx-sprite").length };
});
ok("phát đủ 36 sprite", played.n === 36 && played.sprites > 20, JSON.stringify(played));
await page.screenshot({ path: "shots/vfx-gallery-mobile.png" });
const toggle = await page.evaluate(() => {
  BlenderVfx.enabled = false;
  const off = BlenderVfx.play("fire", 100, 100);
  BlenderVfx.enabled = true;
  return off;
});
ok("tắt VFX chặn phát", toggle === false);
ok("không pageerror gallery", errors.length === 0, errors.join(";"));
// index: hook blenderVfx
await page.goto(base + "/index.html", { waitUntil: "commit" });
await page.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 60000 });
await page.evaluate(() => window.__hangrong.start());
await page.waitForTimeout(5000);
const idx = await page.evaluate(async () => {
  const g = window.__hangrong.game;
  g.spawnVfx("level-up", g.playerPos.x, 1.4, g.playerPos.z, { power: 1.6 });
  g.spawnVfx("combo-sss", g.playerPos.x, 1.2, g.playerPos.z, { power: 1.4 });
  await new Promise((r) => setTimeout(r, 300));
  return { ready: g.blenderVfx?.isReady, stats: g.blenderVfx?.stats,
    sprites: document.querySelectorAll(".blender-vfx-sprite").length,
    kinds: [...document.querySelectorAll(".blender-vfx-sprite")].map((e) => e.dataset.vfx) };
});
console.log("index blenderVfx:", JSON.stringify(idx));
ok("index sprite Blender phát kèm effect", idx.sprites >= 1 && idx.kinds.includes("levelup"), JSON.stringify(idx.kinds));
await page.screenshot({ path: "shots/vfx-index-mobile.png" });
ok("index không pageerror mới", errors.length === 0, errors.join(";"));
await browser.close();
console.log(`VFX-BLENDER ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
