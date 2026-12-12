/**
 * probe-model-expansion.mjs — Giai đoạn 1 vòng mở rộng model nhân vật/xe/nhà:
 * catalog 28 nhân vật/16 xe/7 nhà, viewer xoay-zoom (procedural + 2 GLB thật),
 * phố 32 NPC không trùng loạt + traffic đa dạng, DriveController, mobile 390px.
 * Module mới chưa gắn main/index — probe dùng bản biên dịch tạm
 * tests/.model-dist (tự tạo + tự xóa) qua ?mod= của model-preview.html.
 */
import { makeChecker, ProbeServer, seedAccountFile, launchBrowser, shot, trackErrors, sleep, seedPage, TAG }
  from "./probe-harness.mjs";

const C = makeChecker("probe-model-expansion");
const tokenA = `model-a-${TAG}-token`, tokenB = `model-b-${TAG}-token`;
const server = new ProbeServer("model-expansion-probe");
await server.start((dataFile) => {
  seedAccountFile(dataFile, { token: tokenA, name: `ModelA ${TAG}`, cash: 60000000000, level: 200 });
  seedAccountFile(dataFile, { token: tokenB, name: `ModelB ${TAG}`, cash: 60000000000, level: 200 });
});
const browser = await launchBrowser();
const errors = [];
const mod = "../dist/world/";
const url = (qs) => `${server.base}/mapgame/model-preview.html?spin=0&${qs}`;

try {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  trackErrors(page, errors);
  await page.addInitScript(() => {
    window.__draws = 0;
    for (const Ctor of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
      if (!Ctor) continue;
      for (const fn of ["drawElements", "drawArrays"]) {
        const orig = Ctor.prototype[fn];
        if (orig) Ctor.prototype[fn] = function (...a) { window.__draws++; return orig.apply(this, a); };
      }
    }
  });
  await page.goto(url("tab=character&id=nu-ban-hang&crowd=32"), { waitUntil: "load" });
  await page.waitForFunction(() => window.__modelPreview?.state().ready, null, { timeout: 180000 });
  await sleep(2500);
  let s = await page.evaluate(() => window.__modelPreview.state());
  C.check("viewer nhân vật procedural (chị bán hàng)", s.id === "nu-ban-hang" && !s.glb, s.viewer.label);
  await shot(page, "model-character-procedural");

  await C.guard("phố 32 NPC + traffic đa dạng", async () => {
    C.check("32 NPC, >=24 model khác nhau (túi không lặp)",
      s.street.crowd === 32 && s.street.uniqueModels >= 24,
      `${s.street.uniqueModels} model: ${[...new Set(s.street.models)].join(",")}`);
    C.check("traffic 10 xe, >=6 loại khác nhau",
      s.street.traffic.length === 10 && new Set(s.street.traffic).size >= 6,
      s.street.traffic.join(","));
    await page.evaluate(() => document.getElementById("street-canvas").scrollIntoView());
    await sleep(1200);
    await shot(page, "model-street-crowd32");
    // Đo FPS + draw call 4 giây (SwiftShader headless — chỉ so tương đối).
    const perf = await page.evaluate(() => new Promise((resolve) => {
      const draws0 = window.__draws;
      let frames = 0;
      const t0 = performance.now();
      const tick = () => {
        frames++;
        if (performance.now() - t0 < 4000) requestAnimationFrame(tick);
        else resolve({ fps: frames * 1000 / (performance.now() - t0),
          drawsPerFrame: (window.__draws - draws0) / frames });
      };
      requestAnimationFrame(tick);
    }));
    C.log(`# street32 perf headless: fps=${perf.fps.toFixed(1)} draws/frame=${perf.drawsPerFrame.toFixed(0)}`);
    C.check("phố 32 NPC vẫn render (fps>0, draws hữu hạn)",
      perf.fps > 0 && perf.drawsPerFrame > 0 && perf.drawsPerFrame < 2500,
      `fps=${perf.fps.toFixed(1)} draws=${perf.drawsPerFrame.toFixed(0)}`);
    await page.evaluate(() => window.__modelPreview.buildCrowd(16));
    await sleep(800);
    s = await page.evaluate(() => window.__modelPreview.state());
    C.check("16 NPC đủ 16 model khác nhau", s.street.uniqueModels === 16,
      `${s.street.uniqueModels}`);
    await page.evaluate(() => window.__modelPreview.buildCrowd(32));
  });

  await C.guard("GLB nhân vật chính + clip", async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => window.__modelPreview.show("character", "glb-nam-chinh"));
    await sleep(2000);
    s = await page.evaluate(() => window.__modelPreview.state());
    C.check("GLB nam chính nạp thật", s.glb === true, s.viewer.label);
    C.check("clip Idle/Walk/Run/Dead/AttackCombo đủ",
      ["Idle", "Walk", "Run", "Dead", "AttackCombo"].every((c) => s.clips.includes(c)),
      s.clips.join(","));
    await shot(page, "model-character-glb");
  });

  await C.guard("showroom xe procedural + GLB phân khối lớn", async () => {
    for (const id of ["xe-dap", "cub-cu", "xe-ga", "con-tay", "oto-nho", "oto-the-thao", "xe-buyt", "xe-tai-giao-hang"]) {
      await page.evaluate((v) => window.__modelPreview.show("vehicle", v), id);
      await sleep(450);
      s = await page.evaluate(() => window.__modelPreview.state());
      C.check(`xe ${id} dựng procedural`, s.id === id && !s.glb, s.viewer.label);
      if (id === "xe-ga") await shot(page, "model-vehicle-xega");
      if (id === "oto-the-thao") await shot(page, "model-vehicle-sieu-xe");
      if (id === "xe-buyt") await shot(page, "model-vehicle-buyt");
    }
    await page.evaluate(() => window.__modelPreview.show("vehicle", "phan-khoi-lon"));
    await sleep(2000);
    s = await page.evaluate(() => window.__modelPreview.state());
    C.check("GLB phân khối lớn nạp thật + Ride/RideIdle",
      s.glb === true && s.clips.includes("Ride") && s.clips.includes("RideIdle"),
      s.clips.join(","));
    await shot(page, "model-vehicle-bigbike-glb");
  });

  await C.guard("nhà 3D theo bậc + nội thất", async () => {
    for (const id of ["phong-tro", "nha-cap-4", "nha-pho", "biet-thu", "co-trang", "penthouse"]) {
      await page.evaluate((v) => window.__modelPreview.show("house", v), id);
      await sleep(450);
      s = await page.evaluate(() => window.__modelPreview.state());
      C.check(`nhà ${id} dựng 3D`, s.id === id, s.viewer.label);
      if (id === "biet-thu") await shot(page, "model-house-biet-thu");
      if (id === "nha-cap-4") await shot(page, "model-house-cap4");
    }
  });

  await C.guard("DriveController lái/chở hàng/va chạm biên", async () => {
    const drive = await page.evaluate(async (m) => {
      const b = await import(`${m}model-builder.js`);
      const d = new b.DriveController("xe-ga");
      d.mount(0, 5.6);
      for (let i = 0; i < 180; i++) d.step(1 / 60, { throttle: 1, steer: 0 });
      const fast = { speed: d.state.speed, x: d.state.x, dist: d.state.distance };
      const cargoOk = d.loadCargo(100);
      const cargoOver = d.loadCargo(1);
      for (let i = 0; i < 600; i++) d.step(1 / 60, { throttle: 1, steer: 0 });
      return { fast, cargoOk, cargoOver, endX: d.state.x, crashed: d.state.crashed,
        dismount: d.dismount() };
    }, mod);
    C.check("ga 3s đạt tốc độ xe ga + đi được quãng",
      drive.fast.speed > 6 && drive.fast.dist > 8, JSON.stringify(drive.fast));
    C.check("chở hàng đúng sức chứa 100, quá tải bị chặn",
      drive.cargoOk === true && drive.cargoOver === false);
    C.check("đâm biên phố bị kẹp trong lòng đường", drive.endX <= 29, `x=${drive.endX}`);
  });

  await C.guard("tích hợp index: outfit/traffic/lái xe phố + presence 2 người", async () => {
    const ctxA = await browser.newContext({ viewport: { width: 1100, height: 800 } });
    const pageA = await ctxA.newPage(); trackErrors(pageA, errors);
    await seedPage(pageA, `${server.base}/index.html`, { name: `ModelA ${TAG}`, token: tokenA });
    await pageA.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem("hangrong.save.v1"));
      raw.outfit = { modelId: "bao-ve-nam", shirt: 2, hair: 1, hat: "" };
      raw.vehicleMirror = [{ uid: "veh-probe", modelId: "xe-ga", name: "Vision probe",
        plate: "59-X1 999.99", color: "#1971c2", fuel: 90, durability: 95,
        upgrades: { engine: 0, brake: 0, tire: 0 }, accessories: [], boughtAt: 1 }];
      localStorage.setItem("hangrong.save.v1", JSON.stringify(raw));
    });
    await pageA.reload({ waitUntil: "load" });
    await pageA.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
    await pageA.evaluate(() => { window.__hangrong.start();
      const m = document.getElementById("menu"); if (m) m.style.display = "none"; });
    await pageA.waitForFunction(() => window.__hangrong?.state().online, null, { timeout: 90000 });
    await sleep(3000);
    let hs = await pageA.evaluate(() => window.__hangrong.state());
    C.check("index outfit bảo vệ từ save", hs.outfit.modelId === "bao-ve-nam", JSON.stringify(hs.outfit));
    C.check("index traffic đa dạng >=5 loại", new Set(hs.traffic).size >= 5, hs.traffic.join(","));
    await shot(pageA, "model-index-street");
    // Mua xe ga thật qua server (gara validate) rồi mới lên xe phố.
    await pageA.evaluate(async () => {
      await window.__hangrong.online.social("vehBuy", { payload: { modelId: "xe-ga" } });
    });
    // Lái xe phố index bằng nút LÊN XE + phím D (ga theo hướng +X khi steer).
    await pageA.evaluate(() => document.getElementById("btn-vehicle").click());
    await sleep(2500);
    hs = await pageA.evaluate(() => window.__hangrong.state());
    C.check("lên xe ga trên phố index", hs.drive?.mounted === true && hs.drive.modelId === "xe-ga",
      JSON.stringify(hs.drive));
    await pageA.keyboard.down("w");
    await sleep(9000);
    await pageA.keyboard.up("w");
    hs = await pageA.evaluate(() => window.__hangrong.state());
    C.check("lái được quãng đường trên phố", (hs.drive?.distance ?? 0) > 0.5, `dist=${(hs.drive?.distance ?? 0).toFixed(1)} speed=${(hs.drive?.speed ?? 0).toFixed(1)}`);
    await shot(pageA, "model-index-driving");
    // Người thứ hai vào khi A đang lái: thấy đúng outfit + xe qua presence.
    const ctxB = await browser.newContext({ viewport: { width: 900, height: 700 } });
    const pageB = await ctxB.newPage(); trackErrors(pageB, errors);
    await seedPage(pageB, `${server.base}/index.html`, { name: `ModelB ${TAG}`, token: tokenB });
    await pageB.waitForFunction(() => Boolean(window.__hangrong), null, { timeout: 90000 });
    await pageB.evaluate(() => { window.__hangrong.start();
      const m = document.getElementById("menu"); if (m) m.style.display = "none"; });
    await pageB.waitForFunction(() => window.__hangrong?.state().online, null, { timeout: 90000 });
    await sleep(4000);
    const bs = await pageB.evaluate(() => window.__hangrong.state());
    const seenA = bs.remotesInfo.find((r) => r.name.includes("ModelA"));
    C.check("người chơi khác thấy đúng outfit presence",
      Boolean(seenA?.outfit?.startsWith("bao-ve-nam")), JSON.stringify(bs.remotesInfo));
    C.check("người chơi khác thấy mình đang lái xe (presence vehicle)",
      Boolean(seenA?.vehicle?.startsWith("xe-ga")), JSON.stringify(bs.remotesInfo));
    await shot(pageB, "model-index-remote-driving");
    await ctxB.close();
    await pageA.evaluate(() => document.getElementById("btn-vehicle").click());
    await sleep(800);
    hs = await pageA.evaluate(() => window.__hangrong.state());
    C.check("xuống xe được", !hs.drive?.mounted, JSON.stringify(hs.drive));
    await ctxA.close();
  });

  await C.guard("tích hợp district + house/vehicles viewer", async () => {
    const ctx2 = await browser.newContext({ viewport: { width: 1100, height: 800 } });
    const dp = await ctx2.newPage(); trackErrors(dp, errors);
    await seedPage(dp, server.url("pho-co.html"), { name: `ModelA ${TAG}`, token: tokenA });
    await sleep(3500);
    const ds = await dp.evaluate(() => window.__mapgame.state());
    C.check("district traffic đa dạng", new Set(ds.traffic ?? []).size >= 4, (ds.traffic ?? []).join(","));
    await shot(dp, "model-district");
    const vp = await ctx2.newPage(); trackErrors(vp, errors);
    await seedPage(vp, server.url("vehicles.html"), { name: `ModelA ${TAG}`, token: tokenA });
    await vp.waitForFunction(() => window.__mapgame?.state().viewer?.id, null, { timeout: 90000 }).catch(() => {});
    const vs = await vp.evaluate(() => window.__mapgame.state());
    C.check("vehicles showroom 3D viewer hiện xe", Boolean(vs.viewer?.id), JSON.stringify(vs.viewer));
    await shot(vp, "model-vehicles-viewer");
    const hp = await ctx2.newPage(); trackErrors(hp, errors);
    await seedPage(hp, server.url("house.html"), { name: `ModelA ${TAG}`, token: tokenA });
    await hp.waitForFunction(() => window.__mapgame?.state().viewer?.id, null, { timeout: 90000 }).catch(() => {});
    const hst = await hp.evaluate(() => window.__mapgame.state());
    C.check("house sân 3D viewer hiện nhà", Boolean(hst.viewer?.id), JSON.stringify(hst.viewer));
    await shot(hp, "model-house-viewer");
    await ctx2.close();
  });

  await C.guard("mobile 390px không tràn ngang", async () => {
    const mctx = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    });
    const mpage = await mctx.newPage();
    trackErrors(mpage, errors);
    await mpage.goto(url("tab=vehicle&id=xe-ga&crowd=16"), { waitUntil: "load" });
    await mpage.waitForFunction(() => window.__modelPreview?.state().ready, null, { timeout: 180000 });
    await sleep(2000);
    const overflow = await mpage.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    C.check("mobile 390px tràn ngang = 0", overflow <= 0, `overflow=${overflow}`);
    await shot(mpage, "model-mobile-390");
    await mctx.close();
  });
} finally {
  await browser.close();
  await server.stop();
}
process.exit(C.finish(errors) > 0 ? 1 : 0);
