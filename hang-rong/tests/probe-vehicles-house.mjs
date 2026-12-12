/**
 * probe-vehicles-house.mjs — Xe cộ theo cấp + nhà cửa tối đa:
 * mua/nâng từng bậc xe, lái phân khối lớn GLB (screenshot), ô tô lòng đường,
 * mua/nâng nhà + đặt nội thất + reload giữ nguyên, hàng xóm thăm nhà mới,
 * mobile 390px tràn 0, 0 pageerror. Tự dựng server riêng.
 */
import { makeChecker, ProbeServer, seedAccountFile, launchBrowser, H, waitFn,
  st, shot, trackErrors, seedPage, sleep, TAG } from "./probe-harness.mjs";

const C = makeChecker("probe-vehicles-house");
const tokenA = `veh-a-${TAG}-token`, tokenB = `veh-b-${TAG}-token`;
const nameA = `XeA ${TAG}`, nameB = `XeB ${TAG}`;
const server = new ProbeServer("veh-house-probe");
await server.start((dataFile) => {
  seedAccountFile(dataFile, { token: tokenA, name: nameA, cash: 60000000000, level: 200 });
  seedAccountFile(dataFile, { token: tokenB, name: nameB, cash: 60000000000, level: 200 });
});
C.log(`# probe-vehicles-house base=${server.base} tag=${TAG}`);
const browser = await launchBrowser();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
const page = await ctx.newPage(); trackErrors(page, errors);

await C.guard("vehicles.html: showroom đủ bậc xe theo cấp", async () => {
  C.check("boot vehicles.html online", await seedPage(page, server.url("vehicles.html"),
    { name: nameA, token: tokenA }));
  await sleep(3000);
  const s = await st(page);
  C.check("catalog 11 bậc: gánh hàng → siêu xe",
    s.catalog.length === 11 && s.catalog[0] === "ganh-hang" &&
    s.catalog.includes("phan-khoi-lon") && s.catalog.at(-1) === "oto-the-thao",
    s.catalog.join(","));
  C.check("có sẵn gánh hàng đang dùng", s.vehicles.length >= 1 && s.activeUid,
    JSON.stringify(s.vehicles.map((v) => v.modelId)));
});

await C.guard("mua + nâng cấp từng bậc xe (server validate tiền/cấp)", async () => {
  for (const model of ["xe-dap", "cub-cu", "xe-ga", "con-tay"]) {
    const res = await H(page, (m) => window.__mapgame.buy(m), model);
    C.check(`mua ${model}`, res?.ok === true, `cash còn ${res?.cash}`);
  }
  const big = await H(page, () => window.__mapgame.buy("phan-khoi-lon"));
  C.check("mua phân khối lớn GLB", big?.ok === true && big.vehicle?.plate,
    `biển ${big?.vehicle?.plate}`);
  const uid = big.vehicle.uid;
  for (const part of ["engine", "brake", "tire"]) {
    const up = await H(page, ([u, p]) => window.__mapgame.act("vehUpgrade", { uid: u, part: p }), [uid, part]);
    C.check(`nâng cấp ${part}`, up?.ok && up.vehicle.upgrades[part] === 1,
      JSON.stringify(up?.vehicle?.upgrades));
  }
  const paint = await H(page, (u) => window.__mapgame.act("vehPaint", { uid: u, color: "#e03131" }), uid);
  C.check("sơn xe", paint?.ok && paint.vehicle.color === "#e03131");
  const car = await H(page, () => window.__mapgame.buy("oto-nho"));
  C.check("mua ô tô nhỏ", car?.ok === true);
  const luxury = await H(page, () => window.__mapgame.buy("oto-sang"));
  C.check("mua ô tô sang Lv120 (đang Lv200)", luxury?.ok === true);
  await shot(page, "vehicles-showroom");
});

await C.guard("lái phân khối lớn GLB + screenshot", async () => {
  await H(page, () => window.__mapgame.refresh());
  const s0 = await st(page);
  const big = s0.vehicles.find((v) => v.modelId === "phan-khoi-lon");
  await H(page, (u) => window.__mapgame.act("vehSelect", { uid: u }), big.uid);
  const glbOk = await waitFn(page, () => window.__mapgame.state().glb.loaded ||
    window.__mapgame.state().glb.failed, 90000);
  const s = await st(page);
  C.check("GLB nhanvatlaixemay_anim nạp (Ride/RideIdle)",
    glbOk && s.glb.loaded && s.glb.clips.some((c) => /ride/i.test(c)),
    `loaded=${s.glb.loaded} clips=${s.glb.clips.join(",")} clip=${s.glb.clip}`);
  await H(page, () => document.getElementById("glb-card").scrollIntoView());
  await sleep(1200);
  await shot(page, "vehicles-bigbike-glb");
  // Lái thật: lên xe + giữ ga.
  await H(page, () => { window.scrollTo(0, 0); window.__mapgame.mount(); });
  await H(page, () => window.__mapgame.driveKeys({ up: true }));
  await waitFn(page, () => window.__mapgame.state().drive.dist > 24, 45000);
  await H(page, () => window.__mapgame.driveKeys({ up: false, left: true }));
  await sleep(700);
  await H(page, () => window.__mapgame.driveKeys({ left: false }));
  const d = (await st(page)).drive;
  C.check("lái xe lòng đường: quãng đường tăng, đang trên xe",
    d.mounted && d.dist > 20, `dist=${Math.round(d.dist)}m speed=${d.speed.toFixed(1)}`);
  await shot(page, "vehicles-driving");
});

await C.guard("ô tô lòng đường + chở hàng giao kiếm tiền", async () => {
  const s0 = await st(page);
  const car = s0.vehicles.find((v) => v.modelId === "oto-nho");
  await H(page, (u) => window.__mapgame.act("vehSelect", { uid: u }), car.uid);
  const before = (await st(page)).cash;
  const res = await H(page, () => window.__mapgame.act("vehDrive", { distance: 300, delivery: true }));
  C.check("ô tô chở hàng giao: server cộng thu nhập theo sức chứa",
    res?.ok && res.earn > 0 && res.cash > before, `earn=${res?.earn}`);
  await H(page, () => window.scrollTo(0, 0));
  await sleep(600);
  await shot(page, "vehicles-car-road");
});

await C.guard("chợ xe cũ giữa người chơi", async () => {
  const s0 = await st(page);
  const bike = s0.vehicles.find((v) => v.modelId === "xe-dap");
  const listed = await H(page, (u) =>
    window.__mapgame.act("vehMarketSell", { uid: u, price: 500000 }), bike.uid);
  C.check("rao bán xe đạp lên chợ xe cũ", listed?.ok && listed.listings.length >= 1);
  const ctxB = await browser.newContext({ viewport: { width: 1000, height: 760 } });
  const pageB = await ctxB.newPage(); trackErrors(pageB, errors);
  await seedPage(pageB, server.url("vehicles.html"), { name: nameB, token: tokenB });
  await sleep(3000);
  const sB = await st(pageB);
  const listing = sB.listings >= 1;
  C.check("người chơi B thấy xe rao", listing, `listings=${sB.listings}`);
  const bought = await H(pageB, async () => {
    const res = await window.__mapgame.refresh();
    const l = res.listings[0];
    return window.__mapgame.act("vehMarketBuy", { id: l.id });
  });
  C.check("B mua xe cũ, sở hữu chuyển server-side",
    bought?.ok && bought.vehicles.some((v) => v.modelId === "xe-dap"));
  await ctxB.close();
});

await C.guard("house.html: mua/nâng nhà + nội thất + reload giữ nguyên", async () => {
  await page.goto(server.url("house.html"), { waitUntil: "commit", timeout: 120000 });
  await waitFn(page, () => window.__mapgame?.state().online, 90000);
  await sleep(3000);
  const s0 = await st(page);
  C.check("catalog 7 bậc nhà phòng trọ → penthouse",
    s0.catalog.length === 7 && s0.catalog[0] === "phong-tro" && s0.catalog.at(-1) === "penthouse",
    s0.catalog.join(","));
  const buy = await H(page, () => window.__mapgame.buy("nha-cap-4"));
  C.check("mua nhà cấp 4", buy?.ok && buy.house.tier === "nha-cap-4");
  const up = await H(page, () => window.__mapgame.buy("nha-pho"));
  C.check("nâng cấp nhà phố (trừ 70% giá cũ)", up?.ok && up.house.tier === "nha-pho",
    `paid=${up?.paid}`);
  for (const [kind, x, y] of [["giuong", 1, 1], ["tivi", 5, 1], ["be-ca", 8, 3], ["sofa", 4, 5]]) {
    const placed = await H(page, ([k, px, py]) => window.__mapgame.place(k, px, py), [kind, x, y]);
    C.check(`đặt nội thất ${kind}`, placed?.ok === true);
  }
  const yard = await H(page, () => window.__mapgame.act("houYardBuy", { kind: "gara" }));
  C.check("xây gara ngoại thất", yard?.ok && yard.house.yard.includes("gara"));
  const paint = await H(page, () => window.__mapgame.act("houPaint",
    { wallColor: "#ffe3e3", floorColor: "#a9744f", roofColor: "#1971c2" }));
  C.check("sơn tường/sàn/mái", paint?.ok && paint.house.wallColor === "#ffe3e3");
  const settings = await H(page, () => window.__mapgame.act("houSettings",
    { access: "public", rentRooms: 2, pet: "Mực" }));
  C.check("cho thuê 2 phòng + thú cưng", settings?.ok && settings.house.rentRooms === 2 &&
    settings.house.pet === "Mực");
  const rent = await H(page, () => window.__mapgame.act("houCollectRent"));
  C.check("thu tiền thuê phòng", rent?.ok && rent.earn > 0, `earn=${rent?.earn}`);
  const s1 = await st(page);
  C.check("điểm trang trí > 0", s1.score > 30, `score=${s1.score}`);
  await H(page, () => { window.__mapgame.setView(false); window.scrollTo(0, 0); });
  await sleep(700);
  await shot(page, "house-exterior");
  await H(page, () => window.__mapgame.setView(true));
  await sleep(500);
  await shot(page, "house-interior");
  // Reload giữ nguyên.
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await waitFn(page, () => window.__mapgame?.state().online, 90000);
  await sleep(3000);
  const s2 = await st(page);
  C.check("reload: nhà/nội thất/sơn/thú cưng giữ nguyên",
    s2.house?.tier === "nha-pho" && s2.house.decor.length === 4 &&
    s2.house.wallColor === "#ffe3e3" && s2.house.pet === "Mực",
    `tier=${s2.house?.tier} decor=${s2.house?.decor?.length}`);
});

await C.guard("hàng xóm thăm nhà mới + thi nhà đẹp", async () => {
  const ctxB = await browser.newContext({ viewport: { width: 1000, height: 760 } });
  const pageB = await ctxB.newPage(); trackErrors(pageB, errors);
  await seedPage(pageB, server.url("house.html"), { name: nameB, token: tokenB });
  await sleep(3000);
  const show = await H(pageB, () => window.__mapgame.showcase());
  C.check("bảng thi nhà đẹp có nhà của A",
    show?.houses?.some((h) => h.name === nameA && h.score > 30),
    JSON.stringify(show?.houses));
  const visit = await H(pageB, (n) => window.__mapgame.visit(n), nameA);
  C.check("B thăm nhà A thấy nội thất",
    visit?.ok && visit.house.decor.length === 4 && visit.house.tier === "nha-pho");
  await shot(pageB, "house-visit-neighbor");
  await ctxB.close();
});

await C.guard("mobile 390px vehicles + house tràn ngang 0", async () => {
  const mctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  const mp = await mctx.newPage(); trackErrors(mp, errors);
  for (const [file, shotName] of [["vehicles.html", "vehicles-mobile"], ["house.html", "house-mobile"]]) {
    await seedPage(mp, server.url(file), { name: nameA, token: tokenA });
    await sleep(2500);
    const overflow = await H(mp, () =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    C.check(`mobile 390px ${file} tràn ngang 0`, overflow <= 0, `overflow=${overflow}px`);
    await shot(mp, shotName);
  }
  await mctx.close();
});

await browser.close();
await server.stop();
process.exit(C.finish(errors) ? 1 : 0);
