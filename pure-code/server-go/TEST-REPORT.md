# TEST-REPORT — Galacean Online Server (Go) + client v2

Ngày kiểm: 2026-12-12 (giờ VM UTC+7 ~22:00). Chạy bằng
`~/workspace/.shot-galacean-online-test.mjs` (Node 24 + CDP, Chrome
headless-shell `--enable-unsafe-swiftshader`) và probe tập trung
`~/workspace/.shot-galacean-badws-test.mjs`.

## Kết quả tổng: 25/27 PASS (lần chạy đầy đủ đầu) + probe D PASS

Hai mục FAIL ở lần chạy đầu đều thuộc client D (WS chết) và **đã sửa +
kiểm lại PASS bằng probe tập trung** (xem mục 4).

## 1. Server — 11/11 PASS (WebSocket thô bằng Node client)

- `GET /health` trả `{"ok":true,"players":0,"uptime_seconds":0}`.
- `welcome` cấp id riêng cho từng client: A=`p-08e4f1d0`, B=`p-efc910a8`.
- `snapshot` ngay khi nối chứa danh sách người chơi.
- B nhận `move` của A đúng số: `{x:1, z:2, yaw:0.5}`.
- JSON hỏng (`{{{không phải json`) + type lạ: server vẫn sống,
  `/health` vẫn `players:2`.
- **Kẹp biên map:** gửi `x=100` nhiều lần → B nhận `x=30` (kẹp về biên).
- `move` với `x="abc"`: không crash, `/health` vẫn `players:2`.
- B nhận `chat` (`"xin chào B"`) và `attack` của A.
- A ngắt kết nối → B nhận `leave`, `/health` còn `players:1`.

## 2. Trình duyệt thật — 2 client Galacean: 10/10 PASS

- A và B đều hiện HUD `● Online`; server `/health` thấy `players:2`.
- A giữ phím W (8 giây, SwiftShader chỉ ~2 FPS nên đi chậm): vị trí
  `(0,00; 0,00) → (0,00; 1,10)`.
- **B thấy bóng xanh của A đúng vị trí: sai số 0,00 m**
  (`ghost=(0.00,1.10)`, A=`(0.00,1.10)`).
- A chém (phím J): B không crash, bóng vẫn còn.
- **A đóng tab → bóng trên B biến mất** (`ghostCount=0`, `leave` +
  snapshot 1s), server còn `players:1`.
- Client offline (không `?ws=`): boot bình thường, HUD
  `● Offline — chơi đơn`, server vẫn `players:1` (không nối thêm).
- 0 console error / 0 pageerror / 0 failed request ở client A, B và
  client offline (thu thập qua CDP Runtime + Log + Network).
- FPS hiện `0` ở cuối bài kiểm trên client B là do SwiftShader render
  bằng CPU (~1–3 FPS thật, lúc đọc đúng nhịp 500 ms chưa kịp đếm frame) —
  không phải game đứng hình; vị trí/bóng vẫn cập nhật đúng.

Lưu ý trung thực: trong ảnh `shots/online-b.png`, bóng xanh của A không
nhìn rõ bằng mắt vì A chỉ đi được 1,1 m — bóng đứng gần như trùng vị trí
người chơi B (cùng màu xanh, bị thân B che). Đồng bộ được chứng minh bằng
số đo (`ghostPos` khớp A đúng 0,00 m + `ghostCount` 1 → 0 khi A rời),
không phải bằng ảnh.

## 3. Ảnh chụp (`shots/`)

- `online-a.png` — client A (Online) sau khi đi.
- `online-b.png` — client B (Online), thấy bóng A (số đo, xem trên).
- `online-b-after-leave.png` — B sau khi A đóng tab.
- `online-offline.png` — client không `?ws=`, HUD Offline.
- `online-bad-ws.png` — client D (WS chết), HUD Offline, game vẫn chạy.

## 4. Client D (WS chết) — FAIL ở lần đầu, ĐÃ SỬA + kiểm lại PASS

Lần chạy đầu (25/27):
- FAIL 1: HUD kẹt ở `● Đang nối online…` — port 9 nằm trong danh sách
  unsafe port của Chrome (`net::ERR_UNSAFE_PORT`) nên kết nối fail rất
  nhanh, `onerror`/`onclose` không kịp chuyển HUD.
- FAIL 2: bộ lọc log-error của script kiểm chỉ loại lỗi WS khi `entry.url`
  là URL ws — thực tế `entry.url` là URL trang, URL ws nằm trong `text`.

Sửa (client `src/main.ts`, đã build lại bằng `tsc` + đồng bộ `src/main.js`):
- Sau khi gắn handler, kiểm tra ngay `ws.readyState === CLOSED` → Offline.
- Thêm watchdog 5 giây: chưa `OPEN` thì chuyển HUD sang Offline.
- Sửa bộ lọc script kiểm: loại lỗi WS theo `text` chứa `ws://127.0.0.1:9`
  / `ERR_UNSAFE_PORT` / `ERR_CONNECTION_REFUSED`.

Kiểm lại bằng probe tập trung (1 tab, đỡ nặng CPU):
`PASS D boot xong, HUD = ● Offline — chơi đơn` + `PASS D: 0 lỗi trang
(ngoài lỗi WS mong đợi)`. Ảnh `online-bad-ws.png` đã chụp lại: HUD
Offline, game render bình thường.

Ghi chú: lần chạy lại toàn bộ sau khi sửa dừng ở bước boot client D
(timeout 60s) vì 4 tab WebGL SwiftShader chạy cùng lúc quá nặng CPU
(1,5 CPU chia sẻ) — không phải lỗi code. Đã tăng timeout boot lên 120s
và đóng tab C trước khi boot D trong script kiểm cho lần sau.

## 5. Chưa kiểm

- Điện thoại thật (TECNO SPARK 20): cảm giác joystick, FPS thật, 2 tab
  trên 2 máy cùng nối server qua mạng thật.
- Chơi online qua mạng thật: cần host công khai hoặc tunnel (chưa mở).
- Tải nhiều người chơi cùng lúc (mới kiểm 2 người).
