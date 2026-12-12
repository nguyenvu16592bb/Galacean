/** probe-core-pro.mjs — lõi online 2 client thật cho 4 module Pro qua WS
 * chung 1 server: Social kết bạn/chat/thông báo, Marketplace A bán B mua
 * nguyên tử, Neighbor người thật thăm/mua gian, PvP thách đấu/đánh/thưởng.
 * Chạy: node tests/probe-core-pro.mjs [wsUrl] */
const WS = process.argv[2] || "ws://127.0.0.1:8084/ws";
const TAG = Date.now().toString(36).slice(-5);
let pass = 0, fail = 0;
const check = (n, ok, d = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${n}${d ? " — " + d : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(name, token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS);
    const waiters = [];
    const pushes = [];
    const c = { ws, name, pushes,
      act(action, extra = {}) {
        return new Promise((res) => {
          const to = setTimeout(() => res(null), 8000);
          waiters.push({ action, res: (m) => { clearTimeout(to); res(m); } });
          ws.send(JSON.stringify({ type: "social", action, ...extra }));
        });
      } };
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.type === "welcome") resolve(c);
      else if (m.type === "socialResult") {
        const i = waiters.findIndex((w) => w.action === m.action);
        if (i >= 0) waiters.splice(i, 1)[0].res(m);
      } else if (m.type === "social") pushes.push(m);
    };
    ws.onerror = reject;
    ws.onopen = () => ws.send(JSON.stringify({
      type: "hello", name, token, session: `core-${token}`, char: 0,
      area: "street", level: 50, x: 0, z: 2,
    }));
  });
}

const A = await client(`CoreA${TAG}`, `core-a-${TAG}-token`);
const B = await client(`CoreB${TAG}`, `core-b-${TAG}-token`);
check("2 client hello cùng server", true);

// Social: kết bạn + chat riêng + thông báo
let r = await A.act("friendRequest", { target: B.name });
check("Social gửi lời kết bạn", r?.ok === true, r?.reason || "");
r = await B.act("friendRespond", { target: A.name, accept: true });
check("Social chấp nhận kết bạn", r?.ok === true, r?.reason || "");
r = await A.act("socChatSend", { channel: "dm", target: B.name, text: "Chào hàng xóm!" });
check("Social chat riêng DM", r?.ok === true, r?.reason || "");
await sleep(300);
r = await B.act("socChatList", { channel: "dm", target: A.name });
const msgs = r?.messages || r?.list || [];
check("Social B đọc được DM", JSON.stringify(msgs).includes("Chào hàng xóm"), `n=${msgs.length}`);
r = await B.act("socNotifyList");
check("Social B có thông báo", r?.ok === true && (r.unread >= 1 || (r.notifications || []).length >= 1),
  `unread=${r?.unread}`);

// Marketplace: A tạo shop, nhập sỉ, trưng bày; B mua nguyên tử; trùng tx chặn
r = await A.act("shpShopCreate", { id: "sap-cho", text: `Sạp ${TAG}`, channel: "pho-co" });
check("Marketplace A tạo shop", r?.ok === true, r?.reason || "");
r = await A.act("shpWholesale", { itemId: "tra-da", qty: 10, txId: `ws-${TAG}` });
check("Marketplace A nhập sỉ", r?.ok === true, r?.reason || "");
r = await A.act("shpDisplaySet", { itemId: "tra-da", channel: "do-uong", qty: 5, cash: 3000 });
check("Marketplace A trưng bày + giá", r?.ok === true, r?.reason || "");
r = await B.act("shpMarketSearch", { channel: "best-deals" });
check("Marketplace B tìm thấy hàng", r?.ok === true && JSON.stringify(r.results || []).includes("tra-da"));
r = await B.act("shpBuy", { target: A.name, itemId: "tra-da", qty: 2, txId: `buy-${TAG}` });
check("Marketplace B mua nguyên tử", r?.ok === true, r?.reason || "");
r = await B.act("shpBuy", { target: A.name, itemId: "tra-da", qty: 2, txId: `buy-${TAG}` });
check("Marketplace ghi trùng bị chặn", r?.duplicate === true || r?.ok === false, r?.reason || "");
await sleep(300);
r = await A.act("shpNotifyList");
check("Marketplace A nhận thông báo bán", r?.ok === true && JSON.stringify(r).length > 30);

// Neighbor: nhà cạnh nhau, kết hàng xóm, thăm + mua gian
r = await A.act("nbHouseClaim", { channel: "pho-co", id: "phong-tro" });
check("Neighbor A mua nhà", r?.ok === true, r?.reason || "");
r = await B.act("nbHouseClaim", { channel: "pho-co", id: "phong-tro" });
check("Neighbor B mua nhà cạnh", r?.ok === true, r?.reason || "");
await A.act("nbRequest", { target: B.name });
r = await B.act("nbRequestRespond", { target: A.name, accept: true });
check("Neighbor kết hàng xóm 2 chiều", r?.ok === true, r?.reason || "");
r = await A.act("nbVisit", { target: B.name });
check("Neighbor A ghé thăm nhà B", r?.ok === true, r?.reason || "");
// B nhập hàng để A mua gian (kho chung account)
await B.act("shpWholesale", { itemId: "tra-da", qty: 10, txId: `wsb-${TAG}` });
r = await A.act("nbShopBuy", { target: B.name, itemId: "tra-da", qty: 1 });
check("Neighbor A mua gian hàng B", r?.ok === true, r?.reason || "");

// PvP: thách đấu -> nhận -> fighting -> đánh giảm HP -> B thoát, A thắng/thưởng
r = await A.act("pvpChallenge", { target: B.name, mode: "duel" });
check("PvP A thách đấu B", r?.ok === true && Boolean(r.id), r?.reason || "");
const cid = r?.id;
r = await B.act("pvpChallengeRespond", { id: cid, accept: true });
check("PvP B chấp nhận thách đấu", r?.ok === true, r?.reason || "");
await A.act("pvpReady"); await B.act("pvpReady");
await sleep(5000);
r = await A.act("pvpState");
check("PvP vào fighting", r?.state?.phase === "fighting" || r?.phase === "fighting",
  JSON.stringify(r?.state?.phase || r?.phase || r?.reason || ""));
let hurt = false;
for (let i = 1; i <= 8 && !hurt; i++) {
  r = await A.act("pvpInput", { move: i % 2 ? "heavy" : "dashStrike", t: i });
  const s = JSON.stringify(r || {});
  if (/"damage":\s*[1-9]/.test(s) || /"hp":\s*(?!2[6-9][0-9])\d/.test(s)) hurt = true;
  await sleep(900);
}
r = await A.act("pvpState");
const fighters = r?.state?.fighters || r?.fighters || [];
hurt = hurt || fighters.some((f) => f.hp < f.maxHp);
check("PvP đánh giảm HP đối thủ (server tính)", hurt,
  fighters.map((f) => `${f.name}:${Math.round(f.hp)}/${f.maxHp}`).join(" "));
B.ws.close();
await sleep(1500);
r = await A.act("pvpHistory");
check("PvP lịch sử/thưởng sau khi đối thủ thoát", r?.ok === true && JSON.stringify(r).includes(TAG.slice(0, 2)) || (r?.history || []).length >= 1,
  `history=${(r?.history || []).length}`);

A.ws.close();
console.log(`# TOTAL ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
