/* vfx-blender.js — 36 VFX render bằng Blender (Cycles) đóng atlas WebP.
   Mỗi hiệu ứng 4 frame, lưới 12x12 ô 160px: assets/img/vfx-blender-atlas.webp
   Dùng: BlenderVfx.play('fire', x, y, {size:140}) tại tọa độ màn hình;
   BlenderVfx.catalog = danh sách {id,name,use}. Tắt/bật: BlenderVfx.enabled.
   Atlas lỗi/chưa upload -> tự ẩn, effect hạt cũ vẫn chạy (không mất hình). */
(function () {
  var CATALOG = [
    ["fire","Lửa","Chiêu lửa, xe cháy, boss hệ hỏa"],["ice","Băng","Chiêu băng, đóng băng"],
    ["lightning","Sét","Chiêu sét, trời mưa giông"],["wind","Gió kinh công","Lướt, bay, nhảy đôi"],
    ["shockwave","Sóng xung kích","Tiếp đất, chiêu diện rộng"],["explosion","Nổ","Thùng nổ, chiêu cuối"],
    ["smoke","Khói","Xe khói, boss xuất hiện"],["lightbeam","Tia sáng","Chiêu chưởng, kiếm khí xa"],
    ["magic-circle","Vòng pháp trận","Triệu hồi, danh hiệu, bang hội"],["aura","Hào quang","Danh hiệu, cấp cao"],
    ["levelup","Lên cấp","Nhân vật/thú cưng lên cấp"],["money","Mưa tiền","Bán hàng, nhận thưởng"],
    ["heart","Tim","Tặng quà, thân thiết, thú cưng"],["star","Sao","Thành tích, combo"],
    ["bubble","Bong bóng","Công viên, hồ nước, vui chơi"],["leaves","Lá rơi","Công viên, mùa thu"],
    ["rain","Mưa","Thời tiết mưa"],["snow","Tuyết","Thời tiết tuyết, sự kiện đông"],
    ["rainbow","Cầu vồng","Sự kiện, combo SSS"],["poison","Độc","Boss độc, trúng độc"],
    ["heal","Hồi máu","Bệnh viện, thuốc, kỹ năng thú"],["shield","Khiên","Đỡ đòn, phòng thủ"],
    ["sword","Kiếm khí","Vũ khí kiếm, chiêu kiếm"],["punch","Vệt đấm đá","Đấm/đá thường"],
    ["combo-sss","Combo SSS","Combo hạng cao nhất"],["boss-aoe","Boss chiêu diện rộng","Vùng đỏ chiêu boss"],
    ["gift","Quà tặng","Tặng quà người chơi"],["fireworks","Pháo hoa","Lễ hội, thắng trận, bang hội"],
    ["dust","Bụi đường xe","Xe chạy, tiếp đất"],["splash","Nước bắn","Đạp nước, câu cá, hồ"],
    ["electric","Điện","Chiêu điện, thú hệ điện"],["dark","Bóng tối","Boss bóng tối, PvP KO"],
    ["holy","Ánh sáng thánh","Hồi sinh, chiêu thánh"],["vortex","Xoáy","Kinh công xoáy, cổng dịch chuyển"],
    ["flower","Hoa nở","Tặng hoa, công viên, cưới hỏi"],["pet-spark","Thú cưng lấp lánh","Thú cưng lên cấp/tiến hóa"]
  ].map(function (r, i) { return { id: r[0], name: r[1], use: r[2], index: i }; });
  var base = location.pathname.indexOf("/mapgame/") >= 0 ? "../" : "./";
  var atlasUrl = base + "assets/img/vfx-blender-atlas.webp";
  var ready = false, failed = false, active = 0;
  var img = new Image();
  img.onload = function () { ready = true; };
  img.onerror = function () { failed = true; };
  img.src = atlasUrl;
  function tilePos(index, frame, size) {
    var idx = index * 4 + frame, col = idx % 12, row = Math.floor(idx / 12);
    return (-col * size) + "px " + (-row * size) + "px";
  }
  window.BlenderVfx = {
    catalog: CATALOG, enabled: true, maxActive: 14,
    get ready() { return ready; }, get failed() { return failed; },
    get active() { return active; },
    play: function (id, x, y, opts) {
      opts = opts || {};
      if (!this.enabled || failed || active >= this.maxActive) return false;
      var item = CATALOG.filter(function (c) { return c.id === id; })[0];
      if (!item) return false;
      var size = opts.size || 150, dur = opts.duration || 640;
      var el = document.createElement("div");
      el.className = "blender-vfx-sprite"; el.dataset.vfx = id;
      el.style.cssText = "position:fixed;left:" + (x - size / 2) + "px;top:" + (y - size / 2) +
        "px;width:" + size + "px;height:" + size + "px;pointer-events:none;z-index:60;" +
        "background-image:url(" + atlasUrl + ");background-size:" + (size * 12) + "px " +
        (size * 12) + "px;background-repeat:no-repeat;mix-blend-mode:screen;";
      document.body.appendChild(el); active++;
      var t0 = performance.now();
      function step(now) {
        var p = Math.min(1, (now - t0) / dur);
        var frame = Math.min(3, Math.floor(p * 4));
        el.style.backgroundPosition = tilePos(item.index, frame, size);
        el.style.opacity = String(p < .75 ? 1 : 1 - (p - .75) / .25);
        el.style.transform = "scale(" + (0.72 + p * 0.5) + ")";
        if (p < 1) requestAnimationFrame(step);
        else { el.remove(); active--; }
      }
      requestAnimationFrame(step);
      return true;
    }
  };
})();
