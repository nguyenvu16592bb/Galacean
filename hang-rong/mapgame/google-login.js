/**
 * mapgame/google-login.js — Nút "Đăng nhập Google" trong menu chính
 * (index.html nạp file này; hộp chứa là #google-login-box).
 *
 * Luồng: GET /auth/config lấy GOOGLE_CLIENT_ID công khai -> tải Google
 * Identity Services -> người chơi chọn tài khoản -> POST /auth/google
 * {idToken, currentToken} -> server verify + trả token tài khoản game
 * -> ghi token vào save localStorage "hangrong.save.v1" rồi reload để
 * game vào đúng nhân vật (liên kết guest giữ nguyên nhân vật hiện tại).
 * Chưa cấu hình Client ID / không có server: hiện hướng dẫn ngắn,
 * chơi khách như cũ. Hướng dẫn kích hoạt: docs/GOOGLE-LOGIN.md.
 */
(function () {
  "use strict";
  var SAVE_KEY = "hangrong.save.v1";
  var GOOGLE_KEY = "hangrong.google.v1"; // {email, name, at} để hiện trạng thái menu
  var QUEUE_KEY = "hangrong.save.queue.v1"; // hàng đợi auto-save (save-core.js)
  var TOGGLE_KEY = "hangrong.google.toggle.v1"; // "1" = người chơi bật khối Google

  var box = document.getElementById("google-login-box");
  if (!box) return;

  // ---------- Giao diện nhỏ trong menu (inline style, không sửa CSS game) ----------
  // Bật/tắt khối Google: mặc định TẮT (thu gọn, không chặn vào game),
  // người chơi bấm nút toggle mới hiện + mới tải script Google.
  box.style.cssText = "width:min(420px,92vw);margin:4px 0 2px;display:none;flex-direction:column;" +
    "align-items:center;gap:7px;text-align:center";
  var toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.id = "google-toggle";
  toggleBtn.setAttribute("aria-expanded", "false");
  toggleBtn.style.cssText = "margin:6px 0 0;padding:9px 20px;border-radius:22px;font-weight:900;" +
    "font-size:14px;background:rgba(255,248,238,.95);color:#6b3a14;border:2px solid #f0dcc0;" +
    "box-shadow:0 3px 9px rgba(0,0,0,.28);min-height:42px";
  box.parentNode.insertBefore(toggleBtn, box);
  var title = document.createElement("div");
  title.textContent = "Đăng nhập Google";
  title.style.cssText = "color:#fff;font-weight:900;font-size:15px;text-shadow:0 2px 6px rgba(0,0,0,.7)";
  var accountRow = document.createElement("div");
  accountRow.style.cssText = "display:none;color:#ffe9d2;font-size:13px;font-weight:700;" +
    "text-shadow:0 1px 4px rgba(0,0,0,.8);max-width:100%;overflow-wrap:anywhere";
  var btnRow = document.createElement("div");
  btnRow.style.cssText = "display:none;gap:8px;flex-wrap:wrap;justify-content:center";
  var gisBtn = document.createElement("div");
  gisBtn.style.cssText = "min-height:44px;display:flex;justify-content:center";
  var status = document.createElement("div");
  status.setAttribute("role", "status");
  status.style.cssText = "color:#ffe9d2;font-size:12.5px;line-height:1.45;max-width:420px;" +
    "text-shadow:0 1px 4px rgba(0,0,0,.85)";
  box.append(title, accountRow, gisBtn, btnRow, status);

  function smallBtn(label) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.style.cssText = "padding:9px 16px;border-radius:20px;font-weight:800;font-size:13px;" +
      "background:rgba(255,248,238,.95);color:#6b3a14;border:2px solid #f0dcc0;" +
      "box-shadow:0 3px 9px rgba(0,0,0,.28);min-height:40px";
    return b;
  }
  var logoutBtn = smallBtn("Đăng xuất Google");
  var switchBtn = smallBtn("Đổi tài khoản Google");
  btnRow.append(logoutBtn, switchBtn);

  function setStatus(text) { status.textContent = text || ""; }

  // ---------- Save localStorage ----------
  function readSave() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function writeSave(save) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* đầy bộ nhớ */ }
    // Cập nhật token trong bản sao lưu xoay vòng, tránh khôi phục save
    // hỏng làm sống lại token tài khoản cũ sau khi đổi/đăng xuất.
    [SAVE_KEY + ".bak1", SAVE_KEY + ".bak2"].forEach(function (key) {
      try {
        var raw = localStorage.getItem(key);
        if (!raw) return;
        var bak = JSON.parse(raw);
        bak.token = save.token;
        localStorage.setItem(key, JSON.stringify(bak));
      } catch (e) { /* bỏ qua bản sao lưu hỏng */ }
    });
    // Op auto-save đang chờ thuộc tài khoản cũ: bỏ hàng đợi để không
    // replay sang tài khoản mới; trạng thái save hiện tại vẫn còn và
    // sẽ tự đồng bộ lại sau reload.
    try { localStorage.removeItem(QUEUE_KEY); } catch (e) { /* bỏ qua */ }
  }
  function googleInfo() {
    try { return JSON.parse(localStorage.getItem(GOOGLE_KEY) || "null"); } catch (e) { return null; }
  }
  function isGoogleToken(token) { return typeof token === "string" && token.indexOf("g1.") === 0; }
  function randomGuestToken() {
    var a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.from(a, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  }

  // ---------- Địa chỉ server auth (cùng logic chọn WS của game) ----------
  function authBase() {
    var ws = new URLSearchParams(location.search).get("ws");
    if (ws) {
      try {
        var u = new URL(ws);
        u.protocol = u.protocol === "wss:" ? "https:" : "http:";
        return u.origin;
      } catch (e) { /* ws hỏng: rơi xuống logic dưới */ }
    }
    var isPages = location.hostname.endsWith(".github.io");
    if (location.protocol === "https:" && !isPages) return location.origin;
    if (["localhost", "127.0.0.1", "[::1]"].indexOf(location.hostname) >= 0) {
      // Cổng 8090 là static-serve dev không có API: server Go ở 8084.
      return location.port === "8090" ? "http://localhost:8084" : location.origin;
    }
    return null; // GitHub Pages không ?ws=: bản offline, không có server
  }
  var base = authBase();

  function renderAccountState() {
    var save = readSave();
    var info = googleInfo();
    var loggedIn = isGoogleToken(save && save.token);
    if (loggedIn) {
      accountRow.textContent = "✅ Đã đăng nhập Google" +
        (info && info.email ? ": " + info.email : "") +
        " — nhân vật gắn với tài khoản này, đổi máy vẫn vào lại được.";
      accountRow.style.display = "block";
      btnRow.style.display = "flex";
      title.textContent = "Tài khoản Google";
    } else {
      accountRow.style.display = "none";
      btnRow.style.display = "none";
      title.textContent = "Đăng nhập Google";
    }
    toggleBtn.textContent = "🔐 " + (loggedIn ? "Tài khoản Google" : "Đăng nhập Google") +
      (googleOn ? " ▾" : " ▸");
    return loggedIn;
  }

  // ---------- Áp dụng kết quả đăng nhập ----------
  function applyLogin(data) {
    if (data.conflict) {
      var ok = confirm(
        "Tài khoản Google này đã có nhân vật riêng" + (data.name ? " (“" + data.name + "”)" : "") + ".\n\n" +
        "Nhân vật khách hiện tại trên máy này sẽ KHÔNG được gộp vào và máy này sẽ chuyển sang nhân vật Google. " +
        "Nhân vật khách vẫn giữ trên server nhưng không vào lại được bằng máy này nữa.\n\nTiếp tục đăng nhập Google?");
      if (!ok) {
        setStatus("Đã hủy — vẫn chơi bằng nhân vật khách hiện tại.");
        return;
      }
    }
    var save = readSave() || { version: 1, schemaVersion: 3, created: false };
    save.token = data.token;
    if (data.existingAccount && !data.linked) {
      // Máy mới vào nhân vật Google có sẵn: lấy tên nhân vật từ server
      // (hello không ghi đè tên) và rev=0 để kéo bản save server về.
      save.created = true;
      if (data.name) save.name = data.name;
      save.saveRev = 0;
    } else if (!data.existingAccount) {
      save.saveRev = 0; // nhân vật mới sẽ tạo dưới token Google
    }
    // linked: giữ nguyên tên/created/saveRev của nhân vật guest vừa liên kết.
    writeSave(save);
    try {
      localStorage.setItem(GOOGLE_KEY, JSON.stringify(
        { email: data.email || "", name: data.name || "", at: Date.now() }));
    } catch (e) { /* bỏ qua */ }
    setStatus("Đăng nhập xong, đang tải lại game…");
    alert(data.message || "Đã đăng nhập Google.");
    location.reload();
  }

  function onCredential(response) {
    var idToken = response && response.credential;
    if (!idToken || !base) return;
    var save = readSave();
    // Chỉ gửi token khách để liên kết; token Google của tài khoản khác
    // không gửi (đổi tài khoản không được chuyển nhân vật sang).
    var currentToken = save && save.token && !isGoogleToken(save.token) ? save.token : undefined;
    setStatus("Đang xác thực với server…");
    fetch(base + "/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: idToken, currentToken: currentToken }),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok || !data.ok || !data.token) {
          throw new Error(data.message || ("Server trả lỗi " + r.status));
        }
        return data;
      });
    }).then(applyLogin).catch(function (err) {
      setStatus("Đăng nhập Google thất bại — chơi khách vẫn bình thường.");
    });
  }

  // ---------- Đăng xuất / đổi tài khoản ----------
  function disableAutoSelect() {
    try {
      if (window.google && google.accounts && google.accounts.id) {
        google.accounts.id.disableAutoSelect();
      }
    } catch (e) { /* GIS chưa tải xong */ }
  }
  logoutBtn.addEventListener("click", function () {
    var ok = confirm(
      "Đăng xuất Google khỏi máy này?\n\n" +
      "Nhân vật Google vẫn giữ nguyên trên server (đăng nhập lại là vào đúng nhân vật). " +
      "Máy này chuyển sang khách mới: tiền/kho của nhân vật Google không theo sang khách.");
    if (!ok) return;
    disableAutoSelect();
    var save = readSave() || { version: 1, schemaVersion: 3 };
    save.token = randomGuestToken();
    save.created = false; // khách mới tạo nhân vật riêng, không giả danh nhân vật Google
    save.saveRev = 0;
    writeSave(save);
    try { localStorage.removeItem(GOOGLE_KEY); } catch (e) { /* bỏ qua */ }
    alert("Đã đăng xuất Google. Máy này đang là khách mới.");
    location.reload();
  });
  switchBtn.addEventListener("click", function () {
    disableAutoSelect();
    setStatus("Chọn tài khoản Google khác ở nút bên trên. Nhân vật của tài khoản cũ vẫn giữ trên server.");
    try {
      if (window.google && google.accounts && google.accounts.id) google.accounts.id.prompt();
    } catch (e) { /* người chơi bấm nút GIS là được */ }
  });

  // ---------- Bật/tắt: mặc định tắt, nhớ lựa chọn, tải Google lười ----------
  var googleOn = false;
  try { googleOn = localStorage.getItem(TOGGLE_KEY) === "1"; } catch (e) { /* mặc định tắt */ }
  var googleStarted = false;
  function applyToggle() {
    box.style.display = googleOn ? "flex" : "none";
    toggleBtn.setAttribute("aria-expanded", String(googleOn));
    renderAccountState();
    if (googleOn && !googleStarted) { googleStarted = true; initGoogle(); }
  }
  toggleBtn.addEventListener("click", function () {
    googleOn = !googleOn;
    try { localStorage.setItem(TOGGLE_KEY, googleOn ? "1" : "0"); } catch (e) { /* bỏ qua */ }
    applyToggle();
  });
  applyToggle();

  function initGoogle() {
    renderAccountState();
    if (!base) {
      setStatus("Đăng nhập Google cần bản online — chơi khách vẫn bình thường.");
      return;
    }
    setStatus("Đang kiểm tra đăng nhập Google…");
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 6000) : 0;
    fetch(base + "/auth/config", ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { return r.json(); })
      .then(function (cfg) {
        clearTimeout(timer);
        if (!cfg || !cfg.googleClientId) {
          setStatus("Đăng nhập Google chưa mở — chơi khách vẫn bình thường.");
          return;
        }
        loadGIS(cfg.googleClientId);
      })
      .catch(function () {
        clearTimeout(timer);
        setStatus("Không nối được đăng nhập Google — chơi khách vẫn bình thường.");
      });
  }

  function loadGIS(clientId) {
    var script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = function () {
      try {
        google.accounts.id.initialize({
          client_id: clientId,
          callback: onCredential,
          auto_select: false,
          cancel_on_tap_outside: true,
          ux_mode: "popup",
        });
        google.accounts.id.renderButton(gisBtn, {
          type: "standard", theme: "outline", size: "large",
          text: "signin_with", shape: "pill", logo_alignment: "left",
          locale: "vi", width: 320,
        });
        if (!renderAccountState()) {
          setStatus("Đăng nhập để giữ nhân vật khi đổi máy. Đang chơi khách thì nhân vật hiện tại sẽ được liên kết, không mất tiền/kho.");
        }
      } catch (e) {
        setStatus("Nút Google chưa dùng được — chơi khách vẫn bình thường.");
      }
    };
    script.onerror = function () {
      setStatus("Không tải được nút Google — chơi khách vẫn bình thường.");
    };
    document.head.appendChild(script);
  }
})();
