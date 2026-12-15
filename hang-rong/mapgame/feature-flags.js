/*
 * Công tắc tạm tắt Chat + Giao dịch trực tiếp (user 2026-12-15).
 * Module dùng chung mọi trang: đọc trạng thái từ server (GET /api/features),
 * ẩn nút chat/giao dịch khi tắt, bấm đường cũ thì báo "đang tạm tắt",
 * nút ⚙️ Tính năng mở panel bật/tắt (POST /api/features, server lưu bền).
 * Server vẫn chặn thật ở dispatch — module này chỉ là lớp giao diện.
 */
(function () {
  "use strict";
  if (window.HRFeatures) return;

  var RAILWAY = "https://galacean-production.up.railway.app";
  var base = /railway\.app$|localhost$|^127\./.test(location.hostname)
    ? location.origin
    : RAILWAY;

  // Mặc định coi như TẮT (đúng yêu cầu user) cho tới khi server trả lời;
  // cache lần trước để mở trang không nháy nút chat rồi mới ẩn.
  var state = { chatEnabled: false, tradeEnabled: false, needAdmin: false, loaded: false };
  try {
    var cached = JSON.parse(localStorage.getItem("hrFeatures") || "null");
    if (cached) {
      state.chatEnabled = !!cached.chatEnabled;
      state.tradeEnabled = !!cached.tradeEnabled;
    }
  } catch (e) { /* bỏ qua */ }

  var toastTimer = 0;
  function toast(text) {
    var el = document.getElementById("hr-feat-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "hr-feat-toast";
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  function injectStyle() {
    if (document.getElementById("hr-feat-style")) return;
    var css = [
      /* Ẩn nút/khung chat khi tắt */
      "body.hr-chat-off #chat-toggle,body.hr-chat-off #chat-box,body.hr-chat-off #chat-preview,",
      "body.hr-chat-off #sw-btn-chat,body.hr-chat-off #sw-chat,",
      "body.hr-chat-off #cp-btn-chat,body.hr-chat-off #cp-chat-box,",
      "body.hr-chat-off #btn-arena-chat,body.hr-chat-off #arena-chat-input,",
      "body.hr-chat-off [data-ix-act='dm']{display:none!important}",
      /* Ẩn nút giao dịch trực tiếp khi tắt (lịch sử vẫn xem được) */
      "body.hr-trade-off [data-ix-act='trade'],",
      "body.hr-trade-off #btn-trade-create{display:none!important}",
      /* Nút mở panel: nhỏ, góc phải dưới thanh trên, không đè BÁN/joystick */
      "#hr-feat-btn{position:fixed;right:10px;top:calc(52px + env(safe-area-inset-top));z-index:60;",
      "height:34px;padding:0 10px;border-radius:999px;border:1px solid rgba(0,0,0,.25);",
      "background:rgba(255,255,255,.92);color:#333;font:600 12.5px system-ui,sans-serif;",
      "box-shadow:0 2px 8px rgba(0,0,0,.18);cursor:pointer;touch-action:manipulation}",
      "#hr-feat-panel{position:fixed;right:10px;top:calc(92px + env(safe-area-inset-top));z-index:61;",
      "width:min(300px,calc(100vw - 20px));background:#fff;color:#222;border-radius:14px;",
      "box-shadow:0 10px 32px rgba(0,0,0,.28);padding:14px;font:14px system-ui,sans-serif}",
      "#hr-feat-panel h3{margin:0 0 4px;font-size:15px}",
      "#hr-feat-panel p{margin:0 0 10px;color:#666;font-size:12.5px;line-height:1.45}",
      ".hr-feat-row{display:flex;align-items:center;justify-content:space-between;gap:10px;",
      "padding:10px 0;border-top:1px solid #eee}",
      ".hr-feat-row b{font-size:14px}.hr-feat-row small{display:block;color:#888;font-weight:400}",
      ".hr-feat-switch{position:relative;width:52px;height:30px;flex:0 0 auto;border-radius:999px;",
      "border:0;background:#c9ced6;cursor:pointer;touch-action:manipulation;transition:background .15s}",
      ".hr-feat-switch::after{content:'';position:absolute;top:3px;left:3px;width:24px;height:24px;",
      "border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.3);transition:left .15s}",
      ".hr-feat-switch[aria-checked='true']{background:#22a35a}",
      ".hr-feat-switch[aria-checked='true']::after{left:25px}",
      "#hr-feat-key{width:100%;box-sizing:border-box;margin-top:10px;padding:9px 10px;",
      "border:1px solid #ccc;border-radius:9px;font-size:14px}",
      "#hr-feat-close{width:100%;margin-top:12px;padding:10px;border:0;border-radius:10px;",
      "background:#f0f0f0;font:600 14px system-ui,sans-serif;cursor:pointer;touch-action:manipulation}",
      "#hr-feat-toast{position:fixed;left:50%;bottom:calc(120px + env(safe-area-inset-bottom));",
      "transform:translateX(-50%) translateY(8px);z-index:9999;background:rgba(20,20,20,.92);",
      "color:#fff;padding:10px 16px;border-radius:999px;font:600 13.5px system-ui,sans-serif;",
      "opacity:0;pointer-events:none;transition:opacity .18s,transform .18s;max-width:92vw;text-align:center}",
      "#hr-feat-toast.show{opacity:1;transform:translateX(-50%) translateY(0)}",
    ].join("");
    var style = document.createElement("style");
    style.id = "hr-feat-style";
    style.textContent = css;
    document.head.appendChild(style);
  }

  function apply() {
    document.body.classList.toggle("hr-chat-off", !state.chatEnabled);
    document.body.classList.toggle("hr-trade-off", !state.tradeEnabled);
    var btn = document.getElementById("hr-feat-btn");
    if (btn) {
      btn.textContent = (!state.chatEnabled && !state.tradeEnabled)
        ? "⚙️ Chat/Giao dịch: Tắt"
        : "⚙️ Tính năng";
    }
    if (!state.tradeEnabled) {
      // Đang mở cửa sổ giao dịch mà bị tắt: đóng lại (server đã hủy phiên).
      var title = document.getElementById("ix-trade-title");
      var modal = title && title.closest(".ix-modal-wrap,.ix-modal");
      if (modal) modal.remove();
    }
    var panel = document.getElementById("hr-feat-panel");
    if (panel) renderPanel(panel);
    try {
      localStorage.setItem("hrFeatures", JSON.stringify({
        chatEnabled: state.chatEnabled, tradeEnabled: state.tradeEnabled,
      }));
    } catch (e) { /* bỏ qua */ }
    window.dispatchEvent(new CustomEvent("hr-features", { detail: state }));
  }

  function refresh() {
    return fetch(base + "/api/features", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (data && data.ok) {
          state.chatEnabled = !!data.chatEnabled;
          state.tradeEnabled = !!data.tradeEnabled;
          state.needAdmin = !!data.needAdmin;
          state.loaded = true;
          apply();
        }
        return state;
      })
      .catch(function () { return state; }); // offline: giữ trạng thái cũ
  }

  function setFlags(patch) {
    var body = {};
    if (typeof patch.chatEnabled === "boolean") body.chatEnabled = patch.chatEnabled;
    if (typeof patch.tradeEnabled === "boolean") body.tradeEnabled = patch.tradeEnabled;
    var keyEl = document.getElementById("hr-feat-key");
    if (keyEl && keyEl.value) body.adminKey = keyEl.value;
    return fetch(base + "/api/features", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
      .then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); })
      .then(function (res) {
        if (res.data && res.data.ok) {
          state.chatEnabled = !!res.data.chatEnabled;
          state.tradeEnabled = !!res.data.tradeEnabled;
          state.needAdmin = !!res.data.needAdmin;
          apply();
          toast("Đã lưu: Chat " + (state.chatEnabled ? "BẬT" : "TẮT") +
            " · Giao dịch " + (state.tradeEnabled ? "BẬT" : "TẮT"));
        } else if (res.data && res.data.reason === "need_admin_key") {
          state.needAdmin = true;
          apply();
          toast("Cần khóa quản trị để đổi công tắc");
        } else {
          toast("Không đổi được công tắc, thử lại nhé");
        }
        return state;
      })
      .catch(function () {
        toast("Mất mạng, chưa đổi được công tắc");
        return state;
      });
  }

  function renderPanel(panel) {
    var chat = panel.querySelector("[data-feat='chatEnabled']");
    var trade = panel.querySelector("[data-feat='tradeEnabled']");
    if (chat) chat.setAttribute("aria-checked", String(state.chatEnabled));
    if (trade) trade.setAttribute("aria-checked", String(state.tradeEnabled));
    var key = panel.querySelector("#hr-feat-key");
    if (key) key.style.display = state.needAdmin ? "" : "none";
  }

  function togglePanel() {
    var panel = document.getElementById("hr-feat-panel");
    if (panel) { panel.remove(); return; }
    panel = document.createElement("div");
    panel.id = "hr-feat-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Bật tắt chat và giao dịch");
    panel.innerHTML =
      "<h3>⚙️ Tính năng</h3>" +
      "<p>Tắt tạm chat và giao dịch trực tiếp giữa người chơi. " +
      "Bán hàng cho khách/sạp/chợ vẫn bình thường. Bật lại bất cứ lúc nào.</p>" +
      "<div class='hr-feat-row'><div><b>💬 Chat</b><small>Chat phố, riêng, bang, trận đấu</small></div>" +
      "<button class='hr-feat-switch' data-feat='chatEnabled' role='switch' aria-label='Bật tắt chat'></button></div>" +
      "<div class='hr-feat-row'><div><b>🔁 Giao dịch</b><small>Trao đổi trực tiếp người-với-người</small></div>" +
      "<button class='hr-feat-switch' data-feat='tradeEnabled' role='switch' aria-label='Bật tắt giao dịch'></button></div>" +
      "<input id='hr-feat-key' type='password' placeholder='Khóa quản trị' autocomplete='off'>" +
      "<button id='hr-feat-close'>Đóng</button>";
    document.body.appendChild(panel);
    renderPanel(panel);
    panel.querySelectorAll(".hr-feat-switch").forEach(function (sw) {
      sw.addEventListener("click", function () {
        var name = sw.getAttribute("data-feat");
        var patch = {};
        patch[name] = !state[name];
        void setFlags(patch);
      });
    });
    panel.querySelector("#hr-feat-close").addEventListener("click", function () {
      panel.remove();
    });
  }

  // Bấm đường cũ khi đang tắt (nút chưa ẩn kịp / nút động) -> báo rõ,
  // không để nút chết im lặng.
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("#hr-feat-btn,#hr-feat-panel")) return;
    if (!state.chatEnabled) {
      var chatBtn = t.closest(
        "#chat-toggle,#chat-preview,#sw-btn-chat,#cp-btn-chat,#btn-arena-chat,[data-ix-act='dm']");
      if (chatBtn) {
        e.preventDefault(); e.stopPropagation();
        toast("Chat đang tạm tắt");
        return;
      }
    }
    if (!state.tradeEnabled) {
      var tradeBtn = t.closest("[data-ix-act='trade'],#btn-trade-create");
      if (!tradeBtn) {
        var btn = t.closest("button,a");
        var label = btn ? (btn.textContent || "").trim() : "";
        if (label === "🔁 Giao dịch" || label === "Giao dịch") tradeBtn = btn;
      }
      if (tradeBtn) {
        e.preventDefault(); e.stopPropagation();
        toast("Giao dịch đang tạm tắt");
      }
    }
  }, true);

  function init() {
    injectStyle();
    var btn = document.createElement("button");
    btn.id = "hr-feat-btn";
    btn.type = "button";
    btn.setAttribute("aria-label", "Bật tắt chat và giao dịch");
    btn.addEventListener("click", togglePanel);
    document.body.appendChild(btn);
    apply();
    void refresh();
    // Đồng bộ khi người khác/chủ game đổi công tắc (server cũng broadcast
    // WS featureFlags cho trang nào tự nghe; poll là lưới an toàn chung).
    setInterval(function () {
      if (!document.hidden) void refresh();
    }, 20000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) void refresh();
    });
  }

  window.HRFeatures = {
    get state() { return state; },
    refresh: refresh,
    set: setFlags,
    toast: toast,
  };

  if (document.body) init();
  else document.addEventListener("DOMContentLoaded", init);
})();
