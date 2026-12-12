# Ông Chủ Chợ Lớn — buôn bán, phá chợ, kết bạn khắp phố

> Tên cũ lúc dựng: “Hàng Rong Zing Me” (cảm hứng remake game hàng rong xã hội xưa); đổi tên 2026-12-12 theo user. Thư mục `hang-rong/` và save cũ giữ nguyên.

Game mô phỏng buôn bán hàng rong xã hội, gợi nhớ không khí game Zing Me
2011–2016: nhập hàng chợ đầu mối, bày gian hàng phố, phục vụ khách, né công
an, đối phó bảo kê, phá chợ hàng xóm, kết bạn — hội buôn — cặp đôi với người
chơi khác. **Hình ảnh, nội dung, logo đều nguyên bản tự tạo**, không dùng
asset/text của Zing/VNG.

- **Engine:** Galacean 1.6.14 code thuần, vendored trong `vendor/` (chạy tĩnh,
  không cần build server). GDD ghi "JavaScript-first" nhưng bản này viết
  **TypeScript** (biên dịch ra JS trong `dist/`) theo yêu cầu ban đầu.
- **Online:** server Go stdlib-only riêng trong `server-go/` (port 8084).
- **Phone-first:** chơi trọn bằng cảm ứng, 390px không tràn ngang; PWA cài
  được lên màn hình chính, chơi offline sau lần tải đầu.

## Cách chơi

1. Tạo nhân vật (nam/nữ, mặt, tóc, màu sắc — xem trước 3D quay được).
2. Vào **🧺 Chợ đầu mối** nhập hàng (giá biến động theo ngày, có phí vận chuyển).
3. Mua 1 trong **6 vị trí gian hàng** ở **🏪 Gian hàng**, bày món lên kệ,
   chỉnh mức giá Rẻ/Vừa/Chát, mở/đóng gian, nâng cấp Gánh hàng → Xe đẩy →
   Sạp dù → Ki-ốt, mua trang trí, mở Khu phố 2/3.
4. Khách đi dọc phố với bong bóng món muốn mua + thanh kiên nhẫn (6 nhóm:
   thường/quen/VIP/vội/mặc cả/đặc biệt). Lại gần bấm **BÁN** (hoặc Space).
5. **BÀY RỘNG** lấn vỉa hè thì đông khách nhưng công an tuần tra tới gần là
   phải **DỌN HÀNG** kịp, không là bị phạt. Dân anh chị đòi bảo kê, khách ăn
   quỵt bỏ chạy phải đuổi theo, **📣 RAO HÀNG** hút khách của hàng xóm.
6. Ngày 06:00–22:00, thời tiết nắng/nắng gắt/mưa, mục tiêu doanh thu ngày,
   tổng kết cuối ngày, nhiệm vụ + thành tựu, cấp độ mở khóa 26 mặt hàng.
7. **5 khu vực:** Khu phố · Chợ đầu mối · Thời trang (mặc đẹp tăng chỉ số
   Beauty/Intelligence/Health/Damage/Defense/Reputation) · Quán cà phê ·
   Bụi Đời Chợ Cá (đấu chỉ số minh bạch — luật gốc chưa có tư liệu xác minh,
   đây là bản dựng lại, ghi rõ trong game).
8. **Xã hội:** hàng xóm NPC (thăm/tặng quà/oẳn tù tì/trông hàng hộ/trêu),
   và khi online: kết bạn, chặn/báo cáo, hội buôn (quỹ, phúc lợi giảm giá
   nhập, chat hội), cặp đôi, chat Thế giới/Khu phố/Hội/Riêng, hộp thư quà,
   chợ người chơi ký gửi, oẳn tù tì + Bụi Đời PvP server phân xử, sự kiện
   hội chợ + mục tiêu cộng đồng, dòng hoạt động, xếp hạng nhiều hạng mục.

Điều khiển: joystick cảm ứng + nút BÁN/DỌN/RAO/Emote; WASD/mũi tên + Space
bán, R rao, F bày/dọn; pinch/wheel zoom; gamepad hỗ trợ.

## Mở trên điện thoại

**Chơi ngay trên điện thoại:** https://nguyenvu16592bb.github.io/Galacean/hang-rong/
(đã đẩy GitHub 2026-12-12 theo duyệt của user). Mở link trên trình duyệt
điện thoại là chơi, không cần cài gì. Có thể
"Thêm vào màn hình chính" để cài như app (PWA). Chơi đơn offline đầy đủ;
online cần server Go có host công khai (xem dưới) và mở kèm
`?ws=wss://<host-server>/ws`.

## Chạy server online

```bash
cd server-go
go run .            # hoặc: go build -o hangrong-server . && ./hangrong-server
# Bind 127.0.0.1:8084; đổi HOST/PORT/DATA_FILE bằng biến môi trường.
# GET /health kiểm tra; WebSocket ở /ws.
```

Client tự nối `ws://localhost:8084/ws` khi chạy local http; trang https
mặc định nối `wss://<cùng host>/ws` (ghi đè bằng `?ws=`). Riêng GitHub
Pages là host tĩnh không có server nên tự vào offline chơi đơn.

## Host công khai kiểm thử (tunnel Pinggy)

Một cổng phục vụ cả client + WS: đặt `STATIC_DIR=<thư mục hang-rong>` cho
server, rồi mở tunnel. Script tự làm toàn bộ (build nếu cần, chạy server,
mở tunnel, in URL):

```bash
bash .host/open-host.sh
```

Tunnel Pinggy miễn phí hết hạn ~60 phút, URL đổi mỗi lần mở, lần đầu mở
bấm qua trang cảnh báo Pinggy một lần. Trạng thái/PID/lệnh dừng:
`.host/HOST-STATUS.md`. Host bền lâu dài vẫn cần VPS/Render/Fly… + TLS.

Server là nguồn chân lý khi online: tài khoản phiên (tên + token lưu local,
server lưu hash), tiền/kho/giao dịch validate (đủ tiền/kho, chống trùng
tx id, rate limit, audit log), gian hàng chợ người chơi ký gửi, PvP phân
xử, công an tuần tra dùng chung, xếp hạng, snapshot JSON bền qua restart.
**Giới hạn:** chưa auth production/DB thật (Phase 8 theo GDD) — token phiên
là danh tính duy nhất, mất token là mất tài khoản online; khóa xã hội theo
tên người chơi (trùng tên nhắm account đăng ký trước).

## Cấu trúc

```
index.html          vỏ UI 2D (HUD/panel/chat/modal) + importmap vendor
manifest.webmanifest, sw.js   PWA
assets/img/         key-art, characters, goods (tự tạo), icon PWA
src/data/           catalog 26 mặt hàng, config khu vực/thời trang/nhiệm vụ/công thức
src/core/           state+kinh tế+save, EventBus, audio WebAudio, i18n VI/EN, IndexedDB
src/world/          phố 2.5D/3D procedural, nhân vật chibi + animation 15 trạng thái
src/business/       AI khách 6 nhóm (tách logic giao dịch)
src/social/         Bụi Đời đấu chỉ số, oẳn tù tì
src/net/            client WebSocket + reconnect + tx validate
src/ui/             panel HTML/CSS (chợ/gian/túi/thời trang/xã hội/…)
server-go/          server Go: account, tx, xã hội 35 action, snapshot bền
docs/GDD-SPEC.md    spec GDD đã chốt
tests/probe.mjs     probe kiểm chứng tự động (offline + online 2 client + PWA)
shots/              screenshot kiểm chứng
```

Build lại client: `npm run build` (tsc → `dist/`). Kiểm chứng:
`node tests/probe.mjs` (cần serve tĩnh + server Go 8084 đang chạy).
Chi tiết số đo: xem `REPORT.md`.
