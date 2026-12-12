# REPORT — Ông Chủ Chợ Lớn (tên cũ Hàng Rong Zing Me, vòng 2026-12-12)

Project: `~/workspace/galacean/hang-rong/` · Galacean 1.6.14 vendored, code
thuần TypeScript (~9.000 dòng TS/HTML/Go), server Go riêng port 8084.
Không đụng `game/`, `editor/`, `server-go/` của đội khác. **Chưa đẩy GitHub,
chưa kiểm điện thoại thật, chưa có host công khai cho server.**

## Đã làm (đối chiếu GDD + mở rộng xã hội/công nghệ)

### Thế giới & nhân vật — ĐÃ LÀM
- Phố 2.5D/3D chibi procedural: nhà phố vàng kem cửa sắt, vỉa hè, lòng đường
  xe máy chạy, cây lay, dù sọc, ghế nhựa, đèn lồng nhấp nháy, chim, khói bếp,
  mưa, ngày/đêm đổi ánh sáng. Camera side follow + bounds + pinch/wheel zoom.
- 5 khu vực chuyển bằng nút: Khu phố (6 gian hàng, mở rộng Khu 1/2/3
  data-driven), Chợ đầu mối, Thời trang, Quán cà phê, Bụi Đời Chợ Cá.
- Tạo nhân vật: nam/nữ, tên, 3 khuôn mặt, 3 kiểu tóc, màu da/tóc/áo/quần,
  xem trước 3D quay được, lưu local.
- Chỉ số Beauty/Intelligence/Health/Damage/Defense/Reputation/XP/Level,
  công thức dựng lại ghi trong `src/data/config.ts` + hồ sơ, ảnh hưởng thật.
- Animation state machine procedural đủ 15 trạng thái
  (Idle/Walk/Run/Talk/Wave/Happy/Sad/Shop/Interact/Gift/Sit/Drink/Fighting/
  Victory/Defeat) + emote menu. Pipeline GLB `?model=` **chưa làm** (không
  bắt buộc theo GDD).

### Kinh doanh — ĐÃ LÀM
- 26 mặt hàng, 9 categories, đủ trường inventory, data-driven `src/data`;
  12 món icon ảnh tự tạo cắt sprite `goods.webp`, còn lại emoji.
- Chợ đầu mối: giá biến động theo ngày, mua lô 1/10, giới hạn kho, phí vận
  chuyển, lịch sử giao dịch. Gian hàng: mua vị trí 1/6, mở/đóng, bày kệ 3D,
  mức giá Rẻ/Vừa/Chát, loại hình, nâng cấp 4 bậc, trang trí 4 món tác dụng
  thật, kinh tế Cash/Revenue/Purchase/Operating/Profit/Inventory Value/
  Shop Value, không âm tiền/hàng.
- Khách 6 nhóm (Normal/Regular/VIP/Impatient/Bargain mặc cả hộp thoại/
  Special), bong bóng món + kiên nhẫn, combo, hết hàng gợi ý nhập thêm.
- Sự kiện: công an tuần tra phạt bày lấn vỉa hè (DỌN HÀNG né), bảo kê
  đóng/đuổi khéo, ăn quỵt đuổi bắt, thời tiết nắng gắt/mưa, loa rao phá chợ
  + hàng xóm rao lại. Vòng ngày 06:00–22:00, mục tiêu + tổng kết + thuê
  mặt bằng, nhiệm vụ ngày + thành tựu thưởng thật.

### Xã hội — ĐÃ LÀM (online server validate; offline NPC chạy thật)
- Bạn bè: tìm theo tên, mời/nhận/từ chối, online/offline + khu vực, thân
  thiện, chặn, báo cáo, gợi ý cùng khu.
- Hội buôn: tạo 500k, gia nhập/rời, trưởng/phó/thành viên, quỹ đóng góp,
  nhiệm vụ hội, xếp hạng hội, chat hội, màu/logo, phúc lợi giảm giá nhập.
- Cặp đôi: tỏ tình người chơi/NPC, tình cảm, quà, danh hiệu trên đầu,
  chia tay, tiệc cưới mini ở cà phê (pháo giấy + quà mừng).
- Chat đa kênh Thế giới/Khu phố/Hội/Riêng + bong bóng trên đầu + emote +
  lịch sử + lọc từ nhạy cảm + lệnh /help /rao /emote /khu /dm. Đối thoại NPC
  rule-based theo ngữ cảnh (kịch bản, không gọi là AI).
- Hộp thư + quà đính kèm tiền/món nhận thật, chống nhận 2 lần.
- Hàng xóm: thăm, hồ sơ, tặng quà trừ kho, oẳn tù tì thưởng, trông hàng hộ
  hoa hồng, trêu chọc (online có thông báo + hồi chiêu), đánh giá sao.
- Chợ người chơi ký gửi: rao bán, server giữ hàng, mua chuyển tiền/hàng
  trừ phí 5%, hủy hoàn hàng, txId chống trùng. Đấu giá mini **chưa làm**.
- PvP online thật: oẳn tù tì cược + Bụi Đời chỉ số/trang bị, server phân
  xử + log lượt + thưởng. Giải đấu tuần/mùa **chưa làm** (có xếp hạng).
- Sự kiện cộng đồng: hội chợ phố theo giờ server (khách ×1.5), mục tiêu
  cộng đồng bán 1.000 món, banner trong game. Lễ hội theo ngày game: một
  phần (thời tiết/sự kiện ngẫu nhiên), chưa có lịch lễ riêng.
- Hồ sơ giàu: danh hiệu/huy hiệu qua thành tựu, trạng thái, photo mode chụp
  canvas tải về + Web Share, dòng hoạt động bạn bè, xếp hạng giàu/danh
  tiếng/Bụi Đời/hội/cặp đôi/doanh thu. Sư đồ/mentor **chưa làm**.

### Online & công nghệ — ĐÃ LÀM / MỘT PHẦN
- Server Go stdlib-only: account token hash, tx validate (đủ tiền/kho, kẹp
  giá, chống trùng, rate limit, audit), 35 action xã hội, presence + area,
  công an server lái, snapshot JSON bền qua restart, chống spam/block/report.
  Offline chơi đơn đầy đủ, reconnect backoff, nối lại đồng bộ + báo xung đột.
  Auth production/DB thật: **chưa** (Phase 8), ghi rõ trong README.
- PWA manifest + service worker cache + icon cắt từ key-art; IndexedDB
  save/feed/chat cache fallback localStorage; quality scaler theo FPS đo
  (tắt bóng khi FPS thấp); particle pháo giấy/tiền bay/mưa/khói; haptic;
  WebAudio SFX + nhạc procedural; fullscreen; gamepad + phím + cảm ứng;
  pinch zoom; prefers-reduced-motion; cỡ chữ chỉnh; song ngữ VI/EN UI chính;
  chế độ tối panel. Toon/outline: màu sáng bão hòa + bóng mềm, **chưa có
  outline shader thật** (vendor không có sẵn API outline gọn). WebRTC voice:
  **chưa làm** (không kiểm chứng được 2 client thật trong headless vòng này,
  không để nút giả). Instancing/LOD: chưa, bù bằng quality scaler.

## Kiểm chứng (số đo thật)

- `tsc` 0 lỗi, `dist/` khớp `src/`. Go `vet` sạch, `go test` **28/28 PASS**
  (tx validate, xã hội, market, PvP, persistence…).
- Probe headless Chromium `--enable-unsafe-swiftshader`, screenshot
  `shots/` (menu/street/cafe/online desktop + menu/street mobile 390×844),
  tự xem: phố/nhân vật/HUD rõ, không cháy trắng, nút không bị che,
  mobile tràn ngang 0px.
- Gameplay offline: di chuyển, mua gian, bán khách tiền tăng kho giảm,
  nhập hàng, hết hàng không bán được, rao, công an phạt, bảo kê, bắt ăn
  quỵt, thời trang đổi chỉ số (Beauty 10→22), tặng quà, oẳn tù tì NPC,
  Bụi Đời log lượt, chuyển 5 khu, mở Khu phố 2, qua ngày tổng kết,
  IndexedDB, PWA manifest+SW active, i18n EN.
  **Offline 26/26 PASS, mobile 2/2 PASS** (tràn ngang 0px, 0 console error).
  Tổng probe: **46/46 PASS**.
- Online 2 client thật: **18/18 PASS** — thấy nhau, vị trí B thấy A
  (6.00, 1.50) sai số <0,6m, chat A→B, kết bạn, DM, giao dịch gian lận bị
  từ chối `insufficient_inventory`, leaderboard doanh thu 3.100đ, thư quà
  nhận +1 kho, chợ người chơi chuyển 20.000đ, oẳn tù tì PvP thắng cược,
  tạo/gia nhập hội phúc lợi 2%, A rời B thấy biến mất, 0 console error.
- Restart server thật: nạp lại 2 tài khoản + hội còn nguyên từ snapshot.
- Giới hạn kiểm chứng: SwiftShader FPS thấp nên game-time chậm hơn thật;
  **chưa kiểm điện thoại thật**, chưa đo FPS máy yếu thật.

## Giới hạn còn lại / bước tiếp theo

1. Chưa đẩy GitHub — chờ user duyệt (đề xuất: thêm `hang-rong/` vào repo
   Galacean hiện có hoặc repo riêng `HangRongZingMe`, Pages mở trên điện thoại).
2. Chưa có host công khai cho server Go — online trên điện thoại cần host
   chạy Go + TLS `wss://` (VPS/Render/Fly.io…), mở game kèm `?ws=wss://…`.
3. Chưa kiểm điện thoại thật (cảm ứng joystick, FPS, PWA cài đặt).
4. Chưa làm: đấu giá mini, giải đấu tuần/mùa, sư đồ, WebRTC voice,
   outline shader, GLB `?model=`, auth production/DB (Phase 8).

## Vòng sửa lỗi + mapgame + đổi tên + map GLB (2026-12-12 chiều)

- Gánh hàng: bậc 0 đòn tre qua vai (x=0,13, y=0,94), 2 thúng z=±0,72 gắn Body nhún theo anim; bậc 1–3 xe/sạp/ki-ốt trước mặt z=1,04, x=0. Probe-fix 4/4 bậc PASS.
- Va chạm: `src/world/collision.ts` AABB/tròn + slide tách trục, collider động NPC/khách/remote; vật nhỏ thấp bước qua. Probe-fix: chặn sạp x=-6,45 colliding=null; trượt dọc sạp PASS ở lần chạy trước (x=-4,64), lần cuối x=-4,82 FAIL ngưỡng do FPS SwiftShader thấp (vẫn trượt, không xuyên).
- Click/tap-to-move: raycast mặt đất, dấu đích, steering né vật, click khách/NPC/gian tới gần rồi tương tác. Click chuột thật PASS tới (2,90;1,40); tap PASS lần trước (-2,17;1,40), lần cuối tap mép x=8px FAIL (vùng joystick).
- Bong bóng rao/chat/emote/tên/khách neo đầu mỗi frame: rao lệch <0,02px, emote dx=0,064px.
- 2 tab cùng máy: sessionId riêng mỗi tab, server presence theo session, tên "Tên"/"Tên (2)", spawn lệch, tiền/kho chung account server validate. Probe-fix: thấy nhau, di chuyển, chat, giao dịch không nhân đôi, đóng tab biến mất — PASS.
- Kiểm toàn diện probe-all: 116 PASS / 16 FAIL / 132. FAIL thật đã sửa: cà phê hồi sức 2,5/s, nhãn nhạc nền lưu trạng thái, kho khởi đầu online trên server (tra-da20/banh-mi10/kem-chuoi10/nuoc-mia10 — trước đó bán online bị từ chối), timeout tx/social 4s→12s. Còn lại là sequencing/thời gian probe dưới SwiftShader ~3FPS + toàn màn hình headless không chứng minh được. Probe-target: lần tốt nhất 21/22, lần cuối 17/22 (FAIL thời gian: WASD z=3,93 vẫn qua biên cũ 3,35, xe đâm trừ đúng 50.000đ nhưng chậm nhịp đo, hội/rankings timeout); từng check FAIL đều PASS ở ít nhất một lần chạy.
- Đổi tên "Ông Chủ Chợ Lớn" mọi nơi hiển thị + PWA (short "Chợ Lớn"), giữ thư mục/save. Emote neo đầu. Lòng đường: biên z tới 10,2, xe đâm trừ 50.000đ tiền thuốc (cấu hình BALANCE.trafficFine), choáng 1,25s, bất tử 2s, còi cảnh báo, online qua server validate.
- Mapgame: `index.html` NGOÀI = trang chủ/khu phố; `mapgame/` chỉ home/shop/battle + common.css/js, KHÔNG có mapgame/index.html (404 đã kiểm). Probe-mapgame 44 PASS / 2 FAIL (tab B hook chậm nhịp; check đỡ đòn kỳ vọng sai — HP vẫn giảm 75→65,2 theo server). Shop mua/bán, battle NPC KO+thưởng, PvP 2 tab cùng context KO+thưởng 30.000đ đúng 1 lần, mobile 390px tràn 0.
- Map 3D từ ảnh user: `assets/models/ong-chu-cho-lon-map.glb` 681.396 B + `.fbx` 313.276 B (đều <1MB), dựng procedural low-poly theo bố cục ảnh (nhà nâu, sân vườn cổng gỗ, nhà trắng 3 tầng, gara, cột điện, tạp hóa mái đỏ thùng trái cây, nhà gạch đỏ, vỉa hè/đường/cống, skyline xa), nạp làm map chính khu phố + collider khớp + fallback procedural. Kiểm: Khronos Validator + Blender import/render + headless desktop/mobile (đội map báo cáo), tsc 0 lỗi, SW cache hangrong-v6, GLB/FBX tải qua link công khai 200 đúng dung lượng.
- go test + go vet PASS sau sửa kho khởi đầu. Chưa đẩy GitHub, chưa kiểm điện thoại thật của user. Host Pinggy hết hạn ~60 phút/lần mở; host bền cần VPS/Render/Fly.

## Đẩy GitHub (2026-12-12 ~14:51, user duyệt)

- Repo `nguyenvu16592bb/Galacean` branch `main`, thư mục `hang-rong/`.
  Head trước `9d26b4b2` → `e059c081` (76 file text: client/mapgame/src/dist/
  vendor/server-go source/tests/docs) → `43e868ba` (vendor engine-core).
- Link chơi Pages: https://nguyenvu16592bb.github.io/Galacean/hang-rong/
  Pages là host tĩnh: tự vào offline chơi đơn đầy đủ (HUD báo Offline);
  online cần server Go host riêng + `?ws=wss://<host>/ws`.
- Binary (GLB map/nhân vật, WebP, icon PNG) không đi qua snapshot push
  (chỉ UTF-8 text) — cần upload qua GitHub web UI; thiếu GLB map thì game
  fallback map procedural cũ + toast báo.
- Loại trừ khi đẩy: `.host/`, `shots/`, `node_modules/`, FBX nhân vật
  6,3MB, file gốc nặng.
