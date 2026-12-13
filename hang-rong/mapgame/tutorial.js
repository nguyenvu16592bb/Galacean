/**
 * mapgame/tutorial.js — HƯỚNG DẪN TÂN THỦ tương tác thật (8 bước) cho
 * Ông Chủ Chợ Lớn. Module độc lập, đội tích hợp chỉ cần gọi:
 *
 *   import { createTutorial } from "./tutorial.js"; // từ mapgame/
 *   // hoặc "./mapgame/tutorial.js" từ index.html ở gốc
 *   const tut = createTutorial({
 *     send: (action, payload) => online.social(action, payload),
 *     getCharacterId: () => activeSlotId,        // vd "slot-1"
 *     page: "index", // 'index'|'street-world'|'city-pro'|'place'
 *     onReward: (r) => {}, // r: claimedCash, claimedXp, cash, level, xp
 *   });
 *   tut.maybeAutoStart(); // chỉ tự mở lần đầu theo nhân vật
 *
 * send(action, payload) nên TRẢ Promise<reply> của socialResult
 * (online.social() trong dist/net/online.js đã đúng dạng này) để
 * module đồng bộ tiến trình + biết claim thưởng thành công. Payload
 * gửi kèm cả trường phẳng (id/txId) lẫn payload lồng {step,...} nên
 * cả hai kiểu nối dây {action,...payload} và {action,payload} đều
 * tới server đúng (server-go/tutorial_pro.go đọc cả hai). send trả
 * void/offline vẫn chơi được: tiến trình giữ ở localStorage, bước +
 * claim vẫn gửi server, chỉ onReward không chắc chắn được gọi.
 *
 * Hợp đồng với trang:
 * - Trang phát window CustomEvent 'hr-action' {detail:{action}} khi
 *   người chơi LÀM THẬT hành động; action: move, sell, wholesale,
 *   stall-open, interact, pet, vehicle, quest, map-open, nav-set,
 *   nav-arrive. Chỉ action khớp bước đang hiện mới qua bước.
 * - Nút "Đi tới" phát CustomEvent 'hr-nav-target'
 *   {detail:{name, kind, step}} để trang/mũi tên điều hướng tự
 *   setTarget (kind: stall|market|npc|pet|vehicle|questboard|square).
 * - Bước không làm được trên trang hiện tại hiện nút chuyển trang
 *   phù hợp (kèm ?tutorial=resume, giữ ?ws=) thay vì kẹt; trang đích
 *   gọi maybeAutoStart() sẽ tự resume đúng bước.
 *
 * Không khóa màn hình: thẻ hướng dẫn gọn ở đáy, luôn đóng/bỏ qua
 * bước/bỏ qua toàn bộ được, không chặn chơi khách hay Google toggle.
 * Nút 🎓 nổi chỉ hiện khi opts.showButton !== false — các trang host
 * đã có nút tân thủ trong menu/cụm icon thu gọn thì truyền
 * showButton:false để nút nổi không đè top bar/bảng khác (lỗi user
 * báo 2026-12-13). Thẻ tân thủ xếp hàng chờ khi modal/panel khác
 * đang mở (không chồng bảng), hiện lại khi bảng kia đóng.
 * Tiến trình nhớ localStorage theo nhân vật + đồng bộ server tut*
 * (tutState/tutStep/tutSkip/tutClaim); thưởng tân thủ 200.000đ +
 * 50 XP nhận 1 lần/nhân vật khi làm thật đủ 8 bước (server quyết).
 */

export const TUTORIAL_STEPS = [
  {
    id: "move", icon: "🎮", title: "Di chuyển",
    desc: "Kéo joystick góc trái, chạm điểm muốn tới, hoặc dùng phím WASD để đi quanh phố.",
    actions: ["move"],
    pages: ["index", "street-world", "city-pro", "place"],
    selectors: ["#joystick", "#sw-joystick"],
    texts: [],
    hint: "Joystick ở góc trái dưới màn hình.",
    nav: { name: "Quảng trường", kind: "square" },
  },
  {
    id: "sell", icon: "📣", title: "Rao hàng & bán",
    desc: "Bấm RAO HÀNG để gọi khách, rồi bấm BÁN khi khách tới mua. Bán được hàng là có tiền!",
    actions: ["sell"],
    pages: ["index", "street-world", "city-pro"],
    selectors: ["#btn-rao", "#btn-sell", "#sw-btn-ban"],
    texts: ["RAO HÀNG", "BÁN"],
    hint: "Nút BÁN luôn hiện ở góc phải dưới; RAO HÀNG ngay cạnh nó.",
    nav: { name: "Sạp hàng của bạn", kind: "stall" },
    goto: { file: "index", label: "Về phố chính để rao/bán" },
  },
  {
    id: "wholesale", icon: "📦", title: "Nhập hàng chợ đầu mối",
    desc: "Mua sỉ ở chợ đầu mối giá gốc, mang về bán lẻ ăn chênh lệch. Mở tab Kinh doanh / dịch vụ Mua sỉ và nhập một lô hàng.",
    actions: ["wholesale"],
    pages: ["city-pro", "place"],
    selectors: ['[data-act="wholesale"]'],
    texts: ["Mua sỉ"],
    hint: "City Pro: panel Sạp → tab Kinh doanh → Mua sỉ. Chợ đầu mối: bấm dịch vụ Mua sỉ.",
    nav: { name: "Chợ đầu mối", kind: "market" },
    goto: { file: "city-pro.html", label: "Tới City Pro — chợ đầu mối" },
  },
  {
    id: "stall-open", icon: "🧺", title: "Mở sạp",
    desc: "Mở sạp của bạn để khách tự ghé mua. Có hàng trong kho rồi thì nạp lên sạp và mở bán.",
    actions: ["stall-open"],
    pages: ["index", "city-pro"],
    selectors: ["#btn-sell"],
    texts: ["Mở sạp", "Sạp của bạn", "BÁN"],
    hint: "Phố chính: bấm BÁN để mở sạp. City Pro: mở panel Sạp của bạn.",
    nav: { name: "Sạp hàng của bạn", kind: "stall" },
    goto: { file: "city-pro.html", label: "Tới City Pro — mở sạp" },
  },
  {
    id: "interact", icon: "👋", title: "Tương tác với NPC / người chơi",
    desc: "Chạm vào NPC hoặc người chơi khác để nói chuyện, kết bạn, giao dịch, tặng quà hay thách đấu.",
    actions: ["interact"],
    pages: ["index", "street-world", "city-pro", "place"],
    selectors: ["#sw-act-interact"],
    texts: ["Tương tác"],
    hint: "Đi lại gần rồi chạm thẳng vào nhân vật muốn tương tác.",
    nav: { name: "NPC gần nhất", kind: "npc" },
  },
  {
    id: "pet", icon: "🐶", title: "Thú cưng",
    desc: "Nhận/nuôi một thú cưng: nó đi theo bạn, lên cấp 1–200, tiến hóa và học kỹ năng.",
    actions: ["pet"],
    pages: ["index"],
    selectors: ["#btn-pet-pro", "#btn-pet"],
    texts: ["Thú cưng", "Nuôi thú cưng"],
    hint: "Phố chính: bấm 🧰 mở thêm nút → 🐾 Thú cưng.",
    nav: { name: "Thú cưng của bạn", kind: "pet" },
    goto: { file: "index", label: "Về phố chính — thú cưng" },
  },
  {
    id: "vehicle", icon: "🏍️", title: "Xe cộ",
    desc: "Bấm LÊN XE để lái xe quanh phố. Chưa có xe thì mua/thuê ngay trong panel xe.",
    actions: ["vehicle"],
    pages: ["index"],
    selectors: ["#btn-vehicle"],
    texts: ["LÊN XE", "Xe cộ"],
    hint: "Nút LÊN XE ở góc phải dưới phố chính.",
    nav: { name: "Xe của bạn", kind: "vehicle" },
    goto: { file: "index", label: "Về phố chính — LÊN XE" },
  },
  {
    id: "quest", icon: "🧭", title: "Nhiệm vụ, bản đồ & điều hướng",
    desc: "Mở Nhiệm vụ/Bản đồ, chọn một đích đến và đi theo mũi tên điều hướng. Hoàn thành bước cuối để nhận thưởng tân thủ!",
    actions: ["quest", "map-open", "nav-set", "nav-arrive"],
    pages: ["index", "street-world", "city-pro"],
    selectors: ['[data-open="quest"]', '[data-open="map"]', "#sw-quest", "#sw-act-map"],
    texts: ["Nhiệm vụ", "Bản đồ", "Khu vực"],
    hint: "Street World: icon 🧭 Nhiệm vụ / 🗺️ Bản đồ. City Pro: tab Nhiệm vụ.",
    nav: { name: "Bảng nhiệm vụ", kind: "questboard" },
    goto: { file: "street-world.html", label: "Tới Street World — nhiệm vụ/bản đồ" },
  },
];

const STEP_BY_ID = new Map(TUTORIAL_STEPS.map((s) => [s.id, s]));
const REWARD_CASH = 200000;
const REWARD_XP = 50;
const LS_PREFIX = "hangrong.tutorial.v1.";

const fmtVnd = (n) => `${Number(n || 0).toLocaleString("vi-VN")}đ`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let styleInjected = false;
function injectStyle() {
  if (styleInjected || typeof document === "undefined") return;
  styleInjected = true;
  const st = document.createElement("style");
  st.id = "hr-tut-style";
  st.textContent = `
.hr-tut-help{position:fixed;top:calc(64px + env(safe-area-inset-top));right:10px;z-index:27;
 width:42px;height:42px;border-radius:50%;border:2px solid rgba(255,255,255,.85);
 background:rgba(20,24,38,.82);color:#fff;font-size:20px;line-height:1;cursor:pointer;
 box-shadow:0 2px 10px rgba(0,0,0,.45);-webkit-tap-highlight-color:transparent}
.hr-tut-help:active{transform:scale(.94)}
.hr-tut-card{pointer-events:none;position:fixed;left:50%;transform:translateX(-50%);
 bottom:calc(176px + env(safe-area-inset-bottom));z-index:28;
 width:min(92vw,384px);max-height:min(52vh,calc(100dvh - 248px));
 overflow:auto;box-sizing:border-box;
 background:rgba(18,22,36,.94);color:#f4f6ff;border:1.5px solid rgba(255,196,64,.75);
 border-radius:16px;padding:12px 14px 12px;box-shadow:0 8px 28px rgba(0,0,0,.55);
 font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.45}
.hr-tut-head{display:flex;align-items:center;gap:8px;font-weight:700;font-size:13px;color:#ffc440}
.hr-tut-head .hr-tut-count{margin-left:auto;color:#aeb8d8;font-weight:600}
.hr-tut-x{margin-left:2px;width:28px;height:28px;border-radius:50%;border:none;cursor:pointer;
 background:rgba(255,255,255,.12);color:#fff;font-size:14px;line-height:1}
.hr-tut-bar{height:6px;border-radius:3px;background:rgba(255,255,255,.16);margin:8px 0 10px;overflow:hidden}
.hr-tut-bar>i{display:block;height:100%;background:linear-gradient(90deg,#ffc440,#ff8a3d);
 border-radius:3px;transition:width .35s}
.hr-tut-title{font-size:17px;font-weight:800;margin:0 0 4px}
.hr-tut-desc{margin:0;color:#dbe2f7}
.hr-tut-hint{margin:8px 0 0;color:#9fd8ff;font-size:13px}
.hr-tut-reward{margin:8px 0 0;color:#ffe08a;font-size:13px;font-weight:600}
.hr-tut-btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.hr-tut-card button,.hr-tut-card a,.hr-tut-card input,.hr-tut-card select,.hr-tut-card textarea{pointer-events:auto;touch-action:manipulation}
.hr-tut-btn{flex:1 1 auto;min-height:42px;padding:8px 12px;border-radius:11px;cursor:pointer;
 border:1.5px solid rgba(255,255,255,.35);background:rgba(255,255,255,.10);color:#fff;
 font-size:14px;font-weight:700;-webkit-tap-highlight-color:transparent}
.hr-tut-btn:active{transform:scale(.97)}
.hr-tut-btn.primary{background:linear-gradient(180deg,#ffb03d,#ff7a1a);border-color:#ffd28a;color:#2a1600}
.hr-tut-btn.ghost{flex:0 1 auto;background:transparent;color:#aeb8d8;border-color:rgba(255,255,255,.18);font-weight:600}
.hr-tut-btn:disabled{opacity:.55}
.hr-tut-row{display:flex;align-items:center;gap:9px;width:100%;box-sizing:border-box;text-align:left;
 padding:9px 10px;margin-top:7px;border-radius:11px;cursor:pointer;color:#f4f6ff;
 border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);font-size:14px}
.hr-tut-row .st{margin-left:auto;font-size:12px;color:#aeb8d8;white-space:nowrap}
.hr-tut-arrow{position:fixed;z-index:29;pointer-events:none;color:#ffc440;font-size:30px;
 line-height:1;text-shadow:0 2px 6px rgba(0,0,0,.7);transform:translate(-50%,-100%);
 animation:hr-tut-bounce .7s ease-in-out infinite alternate}
@keyframes hr-tut-bounce{from{margin-top:0}to{margin-top:-10px}}
.hr-tut-highlight{outline:3px solid #ffc440!important;outline-offset:2px!important;
 animation:hr-tut-pulse .8s ease-in-out infinite alternate}
@keyframes hr-tut-pulse{from{box-shadow:0 0 0 0 rgba(255,196,64,.0)}
 to{box-shadow:0 0 0 7px rgba(255,196,64,.45)}}`;
  document.head.appendChild(st);
}

let activeInstance = null;

export function createTutorial(opts = {}) {
  if (typeof document === "undefined") {
    // Ngoài trình duyệt (test Node): instance rỗng, không vỡ hợp đồng.
    const noop = () => {};
    return { maybeAutoStart: noop, start: noop, skip: noop, resume: noop,
      openMenu: noop, getProgress: () => ({ done: [], skipped: [], doneCount: 0,
        total: TUTORIAL_STEPS.length, currentStep: "move", currentIndex: 0,
        completed: false, allDone: false, rewardClaimed: false, claimable: false,
        active: false }), destroy: noop };
  }
  if (activeInstance) activeInstance.destroy();
  injectStyle();

  const page = ["index", "street-world", "city-pro", "place"].includes(opts.page)
    ? opts.page : "index";
  const send = typeof opts.send === "function" ? opts.send : null;
  const onReward = typeof opts.onReward === "function" ? opts.onReward : null;

  // ---------- Trạng thái theo nhân vật (localStorage + server) ----------
  function charId() {
    try {
      const id = opts.getCharacterId ? opts.getCharacterId() : "";
      return String(id || "guest").slice(0, 64);
    } catch { return "guest"; }
  }
  let loadedFor = null;
  let state = null;
  function freshState() {
    return { v: 1, done: [], skipped: [], started: false, dismissed: false,
      rewardClaimed: false, claimSent: false, updatedAt: 0 };
  }
  function loadState() {
    const id = charId();
    if (state && loadedFor === id) return state;
    loadedFor = id;
    state = freshState();
    try {
      const raw = localStorage.getItem(LS_PREFIX + id);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          state = { ...freshState(), ...parsed };
          state.done = (state.done || []).filter((s) => STEP_BY_ID.has(s));
          state.skipped = (state.skipped || [])
            .filter((s) => STEP_BY_ID.has(s) && !state.done.includes(s));
        }
      }
    } catch { /* localStorage hỏng/không có: chơi bằng bộ nhớ */ }
    return state;
  }
  function saveState() {
    state.updatedAt = Date.now();
    try { localStorage.setItem(LS_PREFIX + loadedFor, JSON.stringify(state)); }
    catch { /* đầy bộ nhớ: bỏ qua */ }
  }

  const doneSet = () => new Set(loadState().done);
  const skippedSet = () => new Set(loadState().skipped);
  function nextUnresolved() {
    const d = doneSet(), s = skippedSet();
    return TUTORIAL_STEPS.find((st) => !d.has(st.id) && !s.has(st.id)) || null;
  }
  function nextNotDone() {
    const d = doneSet();
    return TUTORIAL_STEPS.find((st) => !d.has(st.id)) || null;
  }
  const allDone = () => loadState().done.length >= TUTORIAL_STEPS.length;

  // ---------- Gửi server (tut*) ----------
  let txSeq = 0;
  function callSend(action, fields = {}) {
    if (!send) return Promise.resolve(null);
    const payload = { ...fields, payload: { characterId: charId(), ...fields } };
    try {
      const r = send(action, payload);
      return Promise.resolve(r).then((reply) => {
        if (reply && typeof reply === "object" && reply.ok) mergeServer(reply);
        return reply ?? null;
      }).catch(() => null);
    } catch { return Promise.resolve(null); }
  }
  function mergeServer(reply) {
    // Server là chuẩn: hợp nhất done/skipped/đã nhận thưởng.
    loadState();
    if (Array.isArray(reply.doneSteps)) {
      for (const id of reply.doneSteps) {
        if (STEP_BY_ID.has(id) && !state.done.includes(id)) state.done.push(id);
      }
      state.done.sort((a, b) =>
        TUTORIAL_STEPS.findIndex((s) => s.id === a) -
        TUTORIAL_STEPS.findIndex((s) => s.id === b));
      state.skipped = state.skipped.filter((id) => !state.done.includes(id));
    }
    if (Array.isArray(reply.skippedSteps)) {
      for (const id of reply.skippedSteps) {
        if (STEP_BY_ID.has(id) && !state.done.includes(id) &&
            !state.skipped.includes(id)) state.skipped.push(id);
      }
    }
    if (reply.rewardClaimed) state.rewardClaimed = true;
    if (state.done.length || state.skipped.length) state.started = true;
    saveState();
  }
  function syncState(timeoutMs = 1600) {
    if (!send) return Promise.resolve(null);
    return Promise.race([
      callSend("tutState"),
      new Promise((res) => setTimeout(() => res(null), timeoutMs)),
    ]);
  }

  // ---------- DOM ----------
  const helpBtn = document.createElement("button");
  helpBtn.className = "hr-tut-help";
  helpBtn.type = "button";
  helpBtn.textContent = "🎓";
  helpBtn.title = "Hướng dẫn tân thủ";
  helpBtn.setAttribute("aria-label", "Mở hướng dẫn tân thủ");
  // Host đã có nút 🎓 trong menu/cụm icon: không gắn nút nổi nữa.
  if (opts.showButton !== false) document.body.appendChild(helpBtn);

  let card = null;          // thẻ đang hiện (bước/menu/thưởng)
  let cardSide = "bottom";  // thẻ neo đáy; lật lên trên nếu che nút đích
  let activeStepId = null;  // bước đang chờ làm thật
  let highlightEl = null;
  let arrowEl = null;
  let pollTimer = 0;
  let advanceTimer = 0;
  let cardSuspended = false; // thẻ đang xếp hàng chờ modal khác đóng
  let modalPoll = 0;
  let destroyed = false;

  function clearHighlight() {
    if (highlightEl) highlightEl.classList.remove("hr-tut-highlight");
    highlightEl = null;
    if (arrowEl) { arrowEl.remove(); arrowEl = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = 0; }
  }
  // Modal/panel của host: thẻ tân thủ không bao giờ chồng lên các
  // bảng này — đang mở thì thẻ ẩn xếp hàng, đóng xong tự hiện lại.
  const MODAL_SELECTORS = ["#modal-wrap", "#panel-wrap", "#sw-panel",
    "#cp-panel", ".hr-nav-picker"];
  function otherModalOpen() {
    for (const sel of MODAL_SELECTORS) {
      for (const el of document.querySelectorAll(sel)) {
        if (card && (el === card || card.contains(el))) continue;
        if (el.classList.contains("hidden") ||
            el.classList.contains("hr-nav-hidden")) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const cs = getComputedStyle(el);
        if (cs.display !== "none" && cs.visibility !== "hidden" &&
            Number(cs.opacity) > 0.05) return true;
      }
    }
    return false;
  }
  function syncCardVisibility() {
    if (!card) return;
    const blocked = otherModalOpen();
    if (blocked === cardSuspended && card.style.display !== "") return;
    cardSuspended = blocked;
    card.style.display = blocked ? "none" : "";
    if (arrowEl) arrowEl.style.display = blocked ? "none" : arrowEl.style.display;
    if (!blocked && activeStepId) {
      const step = STEP_BY_ID.get(activeStepId);
      if (step) refreshHighlight(step);
    }
  }
  function hideCard() {
    clearHighlight();
    if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = 0; }
    if (modalPoll) { clearInterval(modalPoll); modalPoll = 0; }
    cardSuspended = false;
    if (card) { card.remove(); card = null; }
    activeStepId = null;
  }
  function applyCardSide() {
    if (!card) return;
    if (cardSide === "top") {
      card.style.top = "calc(64px + env(safe-area-inset-top))";
      card.style.bottom = "auto";
    } else {
      card.style.top = "auto";
      // 176px: mép dưới thẻ nằm trên joystick/BÁN/cụm icon phải.
      card.style.bottom = "calc(176px + env(safe-area-inset-bottom))";
    }
  }
  function showCard(html) {
    hideCard();
    cardSide = "bottom";
    card = document.createElement("div");
    card.className = "hr-tut-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Hướng dẫn tân thủ");
    card.innerHTML = html;
    document.body.appendChild(card);
    applyCardSide();
    // Canh modal khác mở/đóng trong lúc thẻ đang hiện: xếp hàng chờ
    // thay vì chồng bảng (vd bảng Tổng kết ngày ở index).
    syncCardVisibility();
    modalPoll = setInterval(() => {
      if (destroyed || !card) return;
      syncCardVisibility();
    }, 300);
    return card;
  }
  function headHtml(countText) {
    return `<div class="hr-tut-head"><span>🎓 Tân thủ</span>` +
      `<span class="hr-tut-count">${esc(countText)}</span>` +
      `<button class="hr-tut-x" data-tut="close" aria-label="Đóng hướng dẫn">✕</button></div>` +
      `<div class="hr-tut-bar"><i style="width:${Math.round(
        loadState().done.length / TUTORIAL_STEPS.length * 100)}%"></i></div>`;
  }
  function wireCard(handlers) {
    card.querySelectorAll("[data-tut]").forEach((el) => {
      el.addEventListener("click", () => {
        const fn = handlers[el.getAttribute("data-tut")];
        if (fn) fn(el);
      });
    });
  }

  // ---------- Highlight nút cần bấm + mũi tên CSS ----------
  function isVisible(el) {
    if (!el || (card && card.contains(el)) || el === helpBtn) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" &&
      Number(cs.opacity) > 0.05;
  }
  function findTarget(step) {
    for (const sel of step.selectors) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          if (isVisible(el)) return el;
        }
      } catch { /* selector lạ: bỏ qua */ }
    }
    if (step.texts.length) {
      const cands = document.querySelectorAll(
        'button, a, [role="button"], .sw-icon, .act-btn, .mg-btn');
      for (const text of step.texts) {
        for (const el of cands) {
          if (isVisible(el) && (el.textContent || "").includes(text)) return el;
        }
      }
    }
    return null;
  }
  function placeArrow() {
    if (cardSuspended || !highlightEl || !isVisible(highlightEl)) {
      if (arrowEl) arrowEl.style.display = "none";
      return;
    }
    if (!arrowEl) {
      arrowEl = document.createElement("div");
      arrowEl.className = "hr-tut-arrow";
      arrowEl.textContent = "▼";
      document.body.appendChild(arrowEl);
    }
    const r = highlightEl.getBoundingClientRect();
    arrowEl.style.display = "block";
    arrowEl.style.left = `${r.left + r.width / 2}px`;
    arrowEl.style.top = `${Math.max(34, r.top - 4)}px`;
  }
  function refreshHighlight(step) {
    const el = findTarget(step);
    if (el !== highlightEl) {
      if (highlightEl) highlightEl.classList.remove("hr-tut-highlight");
      highlightEl = el;
      if (highlightEl) highlightEl.classList.add("hr-tut-highlight");
    }
    // Thẻ không được che nút đang highlight: chồng nhau thì lật thẻ
    // sang phía đối diện (đáy <-> trên), chỉ lật khi phía kia trống.
    if (el && card) {
      const c = card.getBoundingClientRect();
      const t = el.getBoundingClientRect();
      const overlap = t.left < c.right + 8 && t.right > c.left - 8 &&
        t.top < c.bottom + 8 && t.bottom > c.top - 8;
      if (overlap) {
        const other = cardSide === "bottom" ? "top" : "bottom";
        cardSide = other;
        applyCardSide();
        const c2 = card.getBoundingClientRect();
        const stillOverlap = t.left < c2.right + 8 && t.right > c2.left - 8 &&
          t.top < c2.bottom + 8 && t.bottom > c2.top - 8;
        if (stillOverlap) { // cả hai phía đều che: giữ phía cũ
          cardSide = other === "top" ? "bottom" : "top";
          applyCardSide();
        }
      }
    }
    placeArrow();
    return el;
  }
  function watchHighlight(step) {
    refreshHighlight(step);
    // Nút có thể xuất hiện sau khi mở panel/menu thu gọn: dò lại nhẹ.
    pollTimer = setInterval(() => {
      if (destroyed || activeStepId !== step.id) return;
      refreshHighlight(step);
    }, 450);
  }

  // ---------- Chuyển trang khi bước không làm được ở đây ----------
  function inMapgame() {
    return /\/mapgame\//.test(location.pathname);
  }
  function gotoHref(step) {
    const file = step.goto.file;
    let href;
    if (file === "index") href = inMapgame() ? "../index.html" : "index.html";
    else href = (inMapgame() ? "./" : "mapgame/") + file;
    const params = new URLSearchParams(location.search);
    const keep = new URLSearchParams();
    if (params.get("ws")) keep.set("ws", params.get("ws"));
    keep.set("tutorial", "resume");
    return `${href}?${keep.toString()}`;
  }

  // ---------- Hiện bước ----------
  function showStep(step) {
    loadState();
    state.started = true;
    state.dismissed = false;
    saveState();
    const idx = TUTORIAL_STEPS.indexOf(step);
    const feasible = step.pages.includes(page);
    const alreadyDone = doneSet().has(step.id);
    const btns = [];
    if (step.nav) {
      btns.push(`<button class="hr-tut-btn primary" data-tut="nav">🧭 Đi tới: ${esc(step.nav.name)}</button>`);
    }
    if (!feasible && step.goto) {
      btns.push(`<button class="hr-tut-btn primary" data-tut="goto">➡️ ${esc(step.goto.label)}</button>`);
    }
    btns.push(`<button class="hr-tut-btn ghost" data-tut="skip-step">Bỏ qua bước</button>`);
    btns.push(`<button class="hr-tut-btn ghost" data-tut="skip-all">Bỏ qua hết</button>`);

    showCard(
      headHtml(`Bước ${idx + 1}/${TUTORIAL_STEPS.length}`) +
      `<p class="hr-tut-title">${step.icon} ${esc(step.title)}${alreadyDone ? " ✅" : ""}</p>` +
      `<p class="hr-tut-desc">${esc(step.desc)}</p>` +
      (feasible
        ? `<p class="hr-tut-hint">👉 ${esc(step.hint)}</p>`
        : `<p class="hr-tut-hint">👉 Bước này làm ở trang khác — bấm nút chuyển trang, làm xong quay lại bấm 🎓 để tiếp tục.</p>`) +
      `<p class="hr-tut-reward">🎁 Làm thật đủ 8 bước nhận ${fmtVnd(REWARD_CASH)} + ${REWARD_XP} XP (1 lần/nhân vật)</p>` +
      `<div class="hr-tut-btns">${btns.join("")}</div>`);
    activeStepId = step.id;
    wireCard({
      close: () => { hideCard(); },
      nav: () => {
        window.dispatchEvent(new CustomEvent("hr-nav-target", {
          detail: { name: step.nav.name, kind: step.nav.kind, step: step.id },
        }));
        const hint = card && card.querySelector(".hr-tut-hint");
        if (hint) hint.textContent =
          `🧭 Đã đặt đích “${step.nav.name}” — đi theo mũi tên điều hướng nhé!`;
      },
      goto: () => { location.href = gotoHref(step); },
      "skip-step": () => skipStep(step),
      "skip-all": () => skip(),
    });
    if (feasible) watchHighlight(step);
  }

  function advanceAfter(step) {
    // Bước chưa xử lý tiếp theo; hết thì tới bước đã skip còn thiếu
    // (để đủ điều kiện thưởng), đủ hết thì claim/menu.
    const next = nextUnresolved() || nextNotDone();
    if (next && next.id !== step.id) { showStep(next); return; }
    if (allDone()) { claimReward(); return; }
    openMenu();
  }

  function completeStep(step) {
    loadState();
    if (!state.done.includes(step.id)) state.done.push(step.id);
    state.done.sort((a, b) =>
      TUTORIAL_STEPS.findIndex((s) => s.id === a) -
      TUTORIAL_STEPS.findIndex((s) => s.id === b));
    state.skipped = state.skipped.filter((id) => id !== step.id);
    saveState();
    void callSend("tutStep", { id: step.id, step: step.id });
    clearHighlight();
    activeStepId = null;
    if (card) {
      const title = card.querySelector(".hr-tut-title");
      if (title) title.textContent = `✅ Xong: ${step.title}!`;
      const hint = card.querySelector(".hr-tut-hint");
      if (hint) hint.textContent = allDone()
        ? "🎉 Đủ 8 bước rồi — đang nhận thưởng tân thủ…"
        : "Giỏi lắm, qua bước tiếp theo nhé!";
      const btns = card.querySelector(".hr-tut-btns");
      if (btns) btns.innerHTML = "";
    }
    advanceTimer = setTimeout(() => { if (!destroyed) advanceAfter(step); }, 750);
  }

  function skipStep(step) {
    loadState();
    if (!state.done.includes(step.id) && !state.skipped.includes(step.id)) {
      state.skipped.push(step.id);
    }
    saveState();
    void callSend("tutStep", { id: step.id, step: step.id, skipped: true });
    advanceAfter(step);
  }

  // ---------- Thưởng tân thủ ----------
  async function claimReward() {
    loadState();
    if (state.rewardClaimed) { showRewardCard(null, true); return; }
    showCard(headHtml("Hoàn thành!") +
      `<p class="hr-tut-title">🎉 Đủ 8 bước tân thủ!</p>` +
      `<p class="hr-tut-desc">Đang nhận thưởng ${fmtVnd(REWARD_CASH)} + ${REWARD_XP} XP…</p>`);
    wireCard({ close: () => hideCard() });
    const txId = `tut-${Date.now().toString(36)}-${(++txSeq).toString(36)}-` +
      Math.random().toString(36).slice(2, 8);
    const reply = await callSend("tutClaim", { txId });
    if (destroyed) return;
    if (reply && reply.ok && Number(reply.claimedCash) > 0) {
      state.rewardClaimed = true;
      saveState();
      showRewardCard(reply, false);
      if (onReward) { try { onReward(reply); } catch { /* callback lỗi: bỏ qua */ } }
    } else if (reply && reply.ok && reply.alreadyClaimed) {
      state.rewardClaimed = true;
      saveState();
      showRewardCard(reply, true);
    } else if (reply && !reply.ok && reply.reason === "tutorial_incomplete") {
      // Server còn thiếu bước (vd bước skip chưa làm lại): về menu.
      openMenu();
    } else {
      // Offline / send không trả reply: giữ nút nhận lại, không tự
      // đánh dấu đã nhận để tránh mất thưởng.
      state.claimSent = true;
      saveState();
      showCard(headHtml("Hoàn thành!") +
        `<p class="hr-tut-title">🎉 Đủ 8 bước tân thủ!</p>` +
        `<p class="hr-tut-desc">Chưa xác nhận được thưởng từ server (có thể đang offline). ` +
        `Bấm nhận lại khi có mạng — thưởng ${fmtVnd(REWARD_CASH)} + ${REWARD_XP} XP chỉ nhận 1 lần/nhân vật.</p>` +
        `<div class="hr-tut-btns">` +
        `<button class="hr-tut-btn primary" data-tut="claim">🎁 Nhận thưởng</button>` +
        `<button class="hr-tut-btn ghost" data-tut="menu">Xem các bước</button></div>`);
      wireCard({ close: () => hideCard(), claim: () => claimReward(),
        menu: () => openMenu() });
    }
  }
  function showRewardCard(reply, already) {
    const cash = reply && Number(reply.claimedCash) > 0
      ? Number(reply.claimedCash) : REWARD_CASH;
    const xp = reply && Number(reply.claimedXp) > 0
      ? Number(reply.claimedXp) : REWARD_XP;
    showCard(headHtml("Hoàn thành!") +
      `<p class="hr-tut-title">🎁 ${already ? "Đã nhận thưởng tân thủ" : "Nhận thưởng tân thủ!"}</p>` +
      `<p class="hr-tut-desc">${already
        ? `Nhân vật này đã nhận ${fmtVnd(cash)} + ${xp} XP trước đó rồi.`
        : `Bạn nhận được <b>${fmtVnd(cash)}</b> + <b>${xp} XP</b>. Chúc buôn may bán đắt!`}</p>` +
      `<div class="hr-tut-btns">` +
      `<button class="hr-tut-btn primary" data-tut="close">Chơi tiếp</button>` +
      `<button class="hr-tut-btn ghost" data-tut="menu">Xem lại các bước</button></div>`);
    wireCard({ close: () => hideCard(), menu: () => openMenu() });
  }

  // ---------- Menu xem lại / làm lại ----------
  function openMenu() {
    loadState();
    const d = doneSet(), s = skippedSet();
    const rows = TUTORIAL_STEPS.map((step, i) => {
      const st = d.has(step.id) ? "✅ Đã xong"
        : s.has(step.id) ? "⏭️ Đã bỏ qua" : "⬜ Chưa làm";
      return `<button class="hr-tut-row" data-tut="step" data-step="${step.id}">` +
        `<span>${step.icon} ${i + 1}. ${esc(step.title)}</span>` +
        `<span class="st">${st}</span></button>`;
    }).join("");
    const claimable = allDone() && !state.rewardClaimed;
    showCard(headHtml(`${state.done.length}/${TUTORIAL_STEPS.length} bước`) +
      `<p class="hr-tut-title">🎓 Hướng dẫn tân thủ</p>` +
      `<p class="hr-tut-desc">Chạm một bước để xem/làm lại. Làm thật đủ 8 bước nhận ` +
      `${fmtVnd(REWARD_CASH)} + ${REWARD_XP} XP${state.rewardClaimed ? " (đã nhận ✅)" : ""}.</p>` +
      rows +
      `<div class="hr-tut-btns">` +
      (claimable
        ? `<button class="hr-tut-btn primary" data-tut="claim">🎁 Nhận thưởng</button>` : "") +
      `<button class="hr-tut-btn ${claimable ? "ghost" : "primary"}" data-tut="resume">▶️ Làm tiếp</button>` +
      `<button class="hr-tut-btn ghost" data-tut="skip-all">Bỏ qua hết</button></div>`);
    activeStepId = null;
    wireCard({
      close: () => hideCard(),
      step: (el) => {
        const step = STEP_BY_ID.get(el.getAttribute("data-step"));
        if (step) showStep(step);
      },
      claim: () => claimReward(),
      resume: () => resume(),
      "skip-all": () => skip(),
    });
  }

  // ---------- API instance ----------
  function start(force = false) {
    loadState();
    if (force) { showStep(TUTORIAL_STEPS[0]); return; }
    resume();
  }
  function resume() {
    loadState();
    const next = nextUnresolved() || nextNotDone();
    if (next) { showStep(next); return; }
    if (allDone() && !state.rewardClaimed) { claimReward(); return; }
    openMenu();
  }
  function skip() {
    loadState();
    for (const step of TUTORIAL_STEPS) {
      if (!state.done.includes(step.id) && !state.skipped.includes(step.id)) {
        state.skipped.push(step.id);
      }
    }
    state.started = true;
    state.dismissed = true;
    saveState();
    void callSend("tutSkip", {});
    hideCard();
  }
  async function maybeAutoStart() {
    loadState();
    const wantResume =
      new URLSearchParams(location.search).get("tutorial") === "resume";
    await syncState();
    if (destroyed) return;
    loadState();
    if (wantResume) { resume(); return; }
    // Chỉ lần đầu theo nhân vật: đã bắt đầu/bỏ qua/hoàn thành (local
    // hoặc server) thì không tự mở nữa, nút 🎓 vẫn mở lại được.
    if (state.started || state.dismissed || state.done.length ||
        state.skipped.length || state.rewardClaimed) return;
    showStep(TUTORIAL_STEPS[0]);
  }
  function getProgress() {
    loadState();
    const next = nextUnresolved();
    return {
      characterId: loadedFor,
      page,
      done: [...state.done],
      skipped: [...state.skipped],
      doneCount: state.done.length,
      total: TUTORIAL_STEPS.length,
      currentStep: activeStepId || (next ? next.id : ""),
      currentIndex: next ? TUTORIAL_STEPS.indexOf(next) : TUTORIAL_STEPS.length,
      completed: !next,
      allDone: allDone(),
      rewardClaimed: !!state.rewardClaimed,
      claimable: allDone() && !state.rewardClaimed,
      active: !!card && !cardSuspended,
      suspended: cardSuspended,
      started: !!state.started,
      dismissed: !!state.dismissed,
    };
  }
  function destroy() {
    destroyed = true;
    hideCard();
    helpBtn.remove();
    window.removeEventListener("hr-action", onAction);
    window.removeEventListener("keydown", onKeydown);
    window.removeEventListener("resize", onResize);
    if (activeInstance === instance) activeInstance = null;
  }

  // ---------- Nghe hành động thật từ trang ----------
  function onAction(ev) {
    if (destroyed || !activeStepId) return;
    const action = ev && ev.detail && ev.detail.action;
    if (!action) return;
    const step = STEP_BY_ID.get(activeStepId);
    if (step && step.actions.includes(action)) completeStep(step);
  }
  function onKeydown(ev) {
    // Dự phòng bước di chuyển nếu trang chưa phát 'hr-action' move.
    if (destroyed || activeStepId !== "move") return;
    const k = String(ev.key || "").toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"]
      .includes(k)) {
      completeStep(STEP_BY_ID.get("move"));
    }
  }
  function onResize() {
    if (activeStepId) {
      const step = STEP_BY_ID.get(activeStepId);
      if (step) refreshHighlight(step);
    }
  }
  window.addEventListener("hr-action", onAction);
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("resize", onResize);
  helpBtn.addEventListener("click", () => { void syncState(800).then(openMenu); });

  const instance = { maybeAutoStart, start, skip, resume, openMenu,
    getProgress, destroy };
  activeInstance = instance;
  loadState();
  return instance;
}
