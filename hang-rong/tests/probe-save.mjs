/**
 * probe-save.mjs — Hệ thống lưu/load nhân vật:
 * tạo nhân vật → đổi tiền/cấp/kho → reload giữ nguyên; server restart giữ;
 * 2 tab cùng tài khoản không ghi đè (rev conflict); xuất → xóa → nhập khớp;
 * file sửa tiền bị kẹp; save local hỏng khôi phục sao lưu; offline→online
 * đồng bộ (server thắng); mobile 390px tràn 0; 0 pageerror.
 * Tự dựng server riêng (không đụng 8084). SwiftShader flags bắt buộc.
 */
import fs from "node:fs";
import { makeChecker, ProbeServer, seedAccountFile, launchBrowser, H, waitFn,
  st, shot, trackErrors, seedPage, sleep, TAG } from "./probe-harness.mjs";

const C = makeChecker("probe-save");
const tokenA = `save-a-${TAG}-token`;
const nameA = `SaveA ${TAG}`;
const server = new ProbeServer("save-probe");
await server.start((dataFile) =>
  seedAccountFile(dataFile, { token: tokenA, name: nameA, cash: 777000000, level: 42 }));
C.log(`# probe-save base=${server.base} tag=${TAG} data=${server.tmpDir}`);
const browser = await launchBrowser();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 } });
const page = await ctx.newPage(); trackErrors(page, errors);

await C.guard("save.html boot + đồng bộ server thắng tiền/cấp/kho", async () => {
  C.check("boot save.html online", await seedPage(page, server.url("save.html"),
    { name: nameA, token: tokenA, level: 42, cash: 777000000 }));
  await sleep(2500);
  const s = await st(page);
  C.check("trang save, tiền/cấp từ server", s.cash === 777000000 && s.level === 42,
    `cash=${s.cash} lv=${s.level} rev=${s.rev}`);
  const res = await H(page, () => window.__mapgame.refresh());
  C.check("danh sách ô lưu có nhân vật đang chơi",
    res?.slots?.some((x) => x.active && x.name.includes("SaveA")),
    JSON.stringify(res?.slots?.map((x) => [x.name, x.level, x.cash])));
  const ui = await H(page, () => ({
    savedAt: document.getElementById("saved-at").textContent,
    hasButtons: ["btn-export", "btn-create"].every((id) => document.getElementById(id)),
    manual: ["btn-save-now", "btn-reload-save", "btn-backup", "btn-settings"]
      .filter((id) => document.getElementById(id)),
    pill: document.getElementById("autosave-status")?.textContent ?? "",
  }));
  C.check("UI chỉ báo auto-save, KHÔNG nút lưu thủ công, giữ xuất/tạo",
    ui.hasButtons && ui.manual.length === 0 && ui.savedAt.length > 5 && ui.pill.length > 3,
    `${ui.savedAt} pill="${ui.pill}" manual=${ui.manual}`);
  await shot(page, "save-desktop");
});

await C.guard("đổi dữ liệu → lưu → reload giữ nguyên", async () => {
  await H(page, async () => {
    const m = await import("./save-core.js");
    const { store } = await import("./common.js");
    store.s.settings = { controls: "wasd", effects: 1, quality: "auto", joystickSize: 100 };
    store.s.lastPos = { x: 3.5, z: -2, area: "street", districtId: "khu1" };
    store.s.questsClaimed = ["1:probe-quest"];
    store.save();
    await m.syncSave("probe-change", true);
  });
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await waitFn(page, () => window.__mapgame?.state().online, 90000);
  await sleep(2500);
  const got = await H(page, async () => {
    const { store } = await import("./common.js");
    return { settings: store.s.settings, lastPos: store.s.lastPos,
      quests: store.s.questsClaimed, cash: store.s.cash, level: store.s.level,
      schema: store.s.schemaVersion };
  });
  C.check("reload giữ cài đặt/vị trí/nhiệm vụ/tiền/cấp + schema v3",
    got.settings?.controls === "wasd" && got.lastPos?.x === 3.5 &&
    got.quests?.includes("1:probe-quest") && got.cash === 777000000 &&
    got.level === 42 && got.schema === 3, JSON.stringify(got));
});

await C.guard("tạo nhân vật thứ 2 + chuyển qua lại", async () => {
  const created = await H(page, (n) => window.__mapgame.create(n), `SaveB ${TAG}`);
  C.check("tạo nhân vật 2 cùng tài khoản", created?.ok === true, JSON.stringify(created?.slot));
  await H(page, () => window.__mapgame.refresh());
  const slots = (await st(page)).slots;
  const other = slots.find((x) => !x.active && !x.backup);
  const switched = await H(page, (id) => window.__mapgame.switchSlot(id), other.id);
  C.check("chuyển sang nhân vật 2 (Lv1, tiền khởi đầu)",
    switched?.ok && switched.level === 1 && switched.cash === 500000,
    `lv=${switched?.level} cash=${switched?.cash}`);
  await H(page, () => window.__mapgame.refresh());
  const back = (await st(page)).slots.find((x) => x.name.includes("SaveA"));
  const returned = await H(page, (id) => window.__mapgame.switchSlot(id), back.id);
  C.check("chuyển về nhân vật 1 giữ nguyên tiền/cấp",
    returned?.cash === 777000000 && returned?.level === 42,
    `cash=${returned?.cash} lv=${returned?.level}`);
});

let exported = null;
await C.guard("xuất → xóa → nhập khớp; file sửa tiền bị kẹp", async () => {
  exported = await H(page, () => window.__mapgame.exportData(""));
  const text = JSON.stringify({ ...exported.data, checksum: exported.checksum, sig: exported.sig });
  C.check("xuất JSON có chữ ký, không chứa token",
    Boolean(exported.sig) && !text.includes(tokenA) && exported.data.slot.cash === 777000000,
    `sig=${exported.sig?.slice(0, 12)}…`);
  const imported = await H(page, (t) => window.__mapgame.importText(t), text);
  C.check("nhập lại file ký: giữ nguyên tiền/cấp",
    imported?.ok && imported.signed && imported.slot.cash === 777000000 && imported.slot.level === 42,
    JSON.stringify(imported?.slot));
  // Xóa ô vừa nhập (confirm tự accept qua dialog handler).
  await H(page, () => window.__mapgame.refresh());
  const del = await H(page, (id) => window.__mapgame.deleteSlot(id), imported.slot.id);
  C.check("xóa ô lưu có xác nhận", del?.ok === true, JSON.stringify(del));
  const tampered = JSON.parse(text);
  tampered.slot.cash = 999999999999;
  const bad = await H(page, (t) => window.__mapgame.importText(t), JSON.stringify(tampered));
  C.check("file sửa tiền: mất chữ ký, tiền bị kẹp khởi đầu",
    bad?.ok && bad.signed === false && bad.slot.cash === 500000,
    `signed=${bad?.signed} cash=${bad?.slot?.cash}`);
});

await C.guard("2 tab cùng tài khoản: tab kia tự cập nhật qua push, không mất dữ liệu", async () => {
  const page2 = await ctx.newPage(); trackErrors(page2, errors);
  await page2.goto(server.url("save.html"), { waitUntil: "commit", timeout: 120000 });
  await waitFn(page2, () => window.__mapgame?.state().online, 90000);
  await sleep(2500);
  // Tab 1 lưu bản mới (rev tăng).
  await H(page, async () => {
    const { store } = await import("./common.js");
    store.s.questsClaimed = ["1:tab1-moi"];
    store.save();
    const m = await import("./save-core.js");
    await m.syncSave("tab1", true);
  });
  // Tab 2 tự nhận push saveUpdated (rev mới) không reload; lưu tiếp
  // không conflict oan và không mất nhiệm vụ của tab 1.
  await sleep(1500);
  const res2 = await H(page2, async () => {
    const m = await import("./save-core.js");
    return m.syncSave("tab2-sau-push", true);
  });
  const quests2 = await H(page2, async () => (await import("./common.js")).store.s.questsClaimed);
  C.check("tab kia tự cập nhật bản mới của tab 1 qua push, lưu tiếp không conflict",
    res2?.ok === true && res2?.conflict !== true && quests2?.includes("1:tab1-moi"),
    `conflict=${res2?.conflict} quests=${JSON.stringify(quests2)}`);
  await page2.close();
});

await C.guard("server restart giữ nguyên dữ liệu", async () => {
  await H(page, async () => (await import("./save-core.js")).syncSave("probe-restart", true));
  await sleep(1800); // chờ debounce ghi file
  await server.restart();
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await waitFn(page, () => window.__mapgame?.state().online, 90000);
  await sleep(2500);
  const s = await st(page);
  C.check("sau restart: tiền/cấp/nhân vật nguyên vẹn",
    s.cash === 777000000 && s.level === 42 && s.name.includes("SaveA"),
    `cash=${s.cash} lv=${s.level} name=${s.name}`);
  C.check("có sao lưu xoay vòng .bak1 cạnh data file",
    fs.existsSync(server.dataFile + ".bak1"), server.dataFile + ".bak1");
});

await C.guard("save local hỏng → khôi phục sao lưu + báo rõ", async () => {
  await H(page, () => {
    const raw = localStorage.getItem("hangrong.save.v1");
    localStorage.setItem("hangrong.save.v1.bak1", raw);
    sessionStorage.setItem("corrupt-next", "1");
  });
  // Hỏng file ngay trước khi module trang chạy (autosave beforeunload
  // không kịp ghi đè bản hỏng như khi đĩa thật sự hỏng).
  await page.addInitScript(() => {
    if (sessionStorage.getItem("corrupt-next")) {
      sessionStorage.removeItem("corrupt-next");
      localStorage.setItem("hangrong.save.v1", "{hỏng-json!!!");
    }
  });
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await waitFn(page, () => window.__mapgame?.state().online, 90000);
  await sleep(2000);
  const got = await H(page, async () => {
    const { store } = await import("./common.js");
    return { name: store.s.name, recovered: store.recoveredFromBackup };
  });
  C.check("khôi phục từ .bak1, cờ recovered bật",
    got.recovered === true && got.name.includes("SaveA"), JSON.stringify(got));
});

await C.guard("offline → online đồng bộ (server thắng tiền/kho/cấp)", async () => {
  // Giả lập offline: sửa tiền local sai lệch rồi nối lại (reload).
  await H(page, () => sessionStorage.setItem("tamper-next", "1"));
  await page.addInitScript(() => {
    if (sessionStorage.getItem("tamper-next")) {
      sessionStorage.removeItem("tamper-next");
      const s = JSON.parse(localStorage.getItem("hangrong.save.v1"));
      s.cash = 12345; s.level = 1;
      localStorage.setItem("hangrong.save.v1", JSON.stringify(s));
    }
  });
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await waitFn(page, () => window.__mapgame?.state().online, 90000);
  await sleep(3000);
  const s = await st(page);
  C.check("nối lại: tiền/cấp bị server ghi đè đúng chuẩn",
    s.cash === 777000000 && s.level === 42, `cash=${s.cash} lv=${s.level}`);
});

await C.guard("mobile 390px save.html tràn ngang 0", async () => {
  const mctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  const mp = await mctx.newPage(); trackErrors(mp, errors);
  await seedPage(mp, server.url("save.html"), { name: nameA, token: tokenA, level: 42, cash: 777000000 });
  await sleep(2000);
  const overflow = await H(mp, () =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  C.check("mobile 390px tràn ngang 0", overflow <= 0, `overflow=${overflow}px`);
  await shot(mp, "save-mobile");
  await mctx.close();
});

await browser.close();
await server.stop();
process.exit(C.finish(errors) ? 1 : 0);
