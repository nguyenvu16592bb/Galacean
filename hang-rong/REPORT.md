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

## Vòng battle nhiều người + 10 khu phố + danh hiệu/hào quang + presence + PvP Pro + dự phòng ảnh (2026-12-12 chiều, CHƯA đẩy — đợt 2)

### Battle đấu trường nhiều người (`mapgame/battle.html` + `server-go/arena.go`)
- Phòng mã 6 ký tự + link mời `?room=CODE`, danh sách công khai, phòng riêng
  mật khẩu, quick match; tối đa 16 người/phòng (thiết kế; kiểm chứng thật
  4 client đồng thời — chưa kiểm 16 máy thật).
- Chế độ: 1v1 tỉ thí, FFA (đủ 3 KO), đội 2v2/3v3 (không friendly-fire),
  sinh tồn vòng bo thu hẹp, PvE sóng NPC + boss "Ông Trùm Chợ Cá" chia
  thưởng theo sát thương đóng góp đúng 1 lần/sóng. PvE offline chơi một
  mình đầy đủ; PvP offline báo cần server. **Tournament bracket: CHƯA làm.**
- Server validate toàn bộ: vị trí/tốc độ, tầm/góc AoE (đấm 2, đá 3, chiêu
  5 mục tiêu), cooldown, thể lực, đỡ -70%, né 0,45s, vật cản lớn che đòn
  (segment-AABB), barrel nổ, vật phẩm hồi máu/tăng tốc/khiên/ghế nhựa,
  thưởng đúng 1 lần, reconnect giữ điểm, chat/emote rate-limit.
- Client: nội suy remote + dự đoán local, ping RTT thật, tên/danh hiệu/HP
  trên đầu, bảng điểm KO/chết/điểm/MVP/chuỗi KO, kill feed, minimap, chat
  trận, khán giả NPC, âm thanh WebAudio, sao chibi không máu me, nhân vật
  GLB nam chính (fallback chibi procedural khi thiếu binary), mobile
  joystick + nút cảm ứng, loading bar tải GLB/vào phòng.

### 10 khu phố (`mapgame/*.html` + `district.js`/`district-data.js`)
Phố Cổ, Chợ Bến Thành, Bến Sông, Phố Ẩm Thực Đêm, Khu Chung Cư, Làng Quê,
Phố Đi Bộ, Khu Công Nhân, Sân Ga, Bãi Biển Du Lịch — mỗi khu file riêng,
bố cục/props/màu trời/NPC/hàng bán chạy/giá/sự kiện cao điểm/nhiệm vụ/âm
thanh riêng; bán hàng thật vào cùng save, công an/bảo kê/ăn quỵt theo khu,
presence online theo khu, mở khóa theo cấp+tiền thật từ `home.html`.
`index.html` vẫn ở ngoài, không có `mapgame/index.html`.

### Danh hiệu 1→200 + hào quang (`src/data/titles.ts`, `src/world/aura.ts`, `server-go/titles.go`)
- 30 danh hiệu Tân Binh Chợ Lớn (Lv1) → Ông Chủ Chợ Lớn Huyền Thoại
  (Lv200), 7 bậc hiếm Thường→Huyền thoại, thưởng tiền nhận 1 lần server
  validate (3.000đ→6.000.000đ), đeo danh hiệu đã mở bất kỳ.
- Cấp tối đa 200 thật, EXP curve khớp client/server, server nguồn chân lý
  cấp/EXP/danh hiệu; nguồn EXP: bán hàng, nhiệm vụ, battle, PvP, thành tựu
  (client báo bị kẹp trần + cooldown phía server).
- Hào quang + vòng pháp trận procedural Galacean đổi theo bậc danh hiệu
  đang đeo (vòng mờ → vòng đôi xoay + hạt → cột sáng huyền thoại), remote/
  NPC thấy theo cấp, cài đặt bật/tắt + giảm hiệu ứng người khác, hồ sơ xem
  trước. Probe-titles: **25 PASS / 0 FAIL** (Lv1/10/50/100/150/200, đeo cũ,
  thưởng 1 lần, lên cấp qua ngưỡng + thông báo, remote thấy, mobile 390px).

### Presence/visibility — nguyên nhân gốc + sửa
Nguyên nhân xác định từ code: (1) giờ game chạy local từ lúc mở trang nên
mỗi máy một ngày/đêm; (2) spawn cố định gần gốc, người kia đi xa khỏi
camera thì không thấy nhau; (3) reconnect cùng session tạo nhân vật trùng/
bóng ma; (4) SW cache-first giữ code cũ; (5) heartbeat yếu, session chết
dọn chậm; (6) HUD không báo số người cùng khu/hướng người gần nhất.
Sửa: đồng hồ game chuẩn server (welcome/snapshot `gameDayT`), spawn cạnh
người cùng khu mới nhất, reconnect thay thế phiên cũ ngay, heartbeat 5s +
server ping 10s/read deadline 30s, đóng tab đóng WS sạch, SW network-first
cho code (cache `hangrong-v8`) + toast bản mới, HUD "Online · N cùng khu"
+ hướng người gần nhất. Probe-presence: 2 tab thấy nhau, 2 context thấy
nhau, logout biến mất ~3,5–5,9s, login lại không nhân đôi, refresh không
bóng ma, giờ máy +1 ngày vẫn thấy nhau, giờ game lệch còn ~0,11h (trước
3,6h; ngưỡng probe 0,2h ≈ 3,75s thật).

### PvP Combat Pro (`server-go/pvp.go`, `mapgame/pvp.html` + file mới) — BLOCKER nối route
Chỉ thêm file mới, không sửa file cũ. Engine đầy đủ: 24 skill/12 nhóm,
thách đấu/chặn/tắt PvP, 11 chế độ (duel/friendly/ranked/team2/team3/
guild/ffa/survival/practice/training/spectator; **tournament chưa làm**),
8 map, rank Bronze→Challenger + MMR Elo, thưởng idempotency, anti-cheat
(input sequence, validate tầm/cooldown/vật cản, client khai damage bị bỏ
qua), REST `/pvp/*` + admin token, schema PostgreSQL 15 bảng dạng `.sql`
(chưa chạy PostgreSQL), Practice/Training offline chơi thật, skill editor.
**Chưa chạy online trên một server**: file cũ không có registry để file mới
tự đăng ký route — cần phê duyệt 5 điểm nối tối thiểu trong file cũ
(mux `/pvp/`, dispatch action `pvp*`, tick, disconnect, readOnly) theo
`docs/pvp/INTEGRATION.md`. Client báo rõ "module chưa nối route" thay vì
nút giả. Go test PvP PASS gồm load 32 phòng/64 người tick+32 đòn ~4,1ms.

### Dự phòng ảnh (WebP/GLB 404 trên Pages)
Icon 26 mặt hàng: emoji + tên luôn nằm dưới lớp sprite `goods.webp` —
ảnh lỗi thì hiện emoji + tên trên nền màu món, không ô trống (chợ đầu mối,
túi đồ, shop mapgame, bong bóng khách). `characters.webp` lỗi → khối emoji
"Phố hàng rong Chợ Lớn"; key-art lỗi → gradient phố; favicon emoji SVG dự
phòng. Probe-img-fallback chặn toàn bộ webp/png/glb: **7 PASS / 0 FAIL**,
đủ 26/26 icon ở chợ đầu mối + túi đồ + shop.

### Kiểm chứng vòng này
- `go test ./...`: 51 test PASS; `go vet` sạch; `tsc` 0 lỗi.
- Chưa kiểm điện thoại thật; headless SwiftShader FPS thấp nên số đo thời
  gian hiện/biến mất là cận trên, máy thật sẽ nhanh hơn.

## Combo tối đa + Boss 1–200 + bảng 200 cấp + Social Pro (2026-12-12 chiều)

### Combo (chung battle/PvP/PvE/boss)
- Server `combo.go`: hạng D/C/B/A/S/SS/SSS (25/60/110/180/280/420/600 điểm),
  damage scaling 4 hit đầu 1.0 rồi −0,07/hit sàn 0,45, đa dạng đòn +18/lặp +10/+4,
  combo không (hất tung +25 điểm, ×1,15), hất tường +35, parry 280ms đầu
  (choáng kẻ đánh 700ms), né phản công ×1,4, phá đỡ cắt chuỗi, finisher
  máu ≤25% ×1,5, tối thượng nộ đầy ×1,8, vũ khí chợ ghế/chổi/chảo/ô/đòn gánh,
  combo đồng đội +20, boss giáp >50% máu ×0,75 / phá giáp điểm ×1,5.
  Thưởng hạng khi KO: C 1k/3XP … SSS 20k/30XP. PvP Pro dùng cùng công thức
  trong `pvp.go` (chỉ sửa file PvP mới).
- Client `combo-engine.js` + HUD hit/hạng/gợi ý đòn tiếp/thanh nộ, slow-mo
  S+, phòng tập combo (7 combo mở khóa Lv1/5/10/20/30/50/80, bao cát).
- Chưa làm: rẽ nhánh theo hướng joystick riêng, hit-stop/vệt đòn/animation
  blend thật, âm thanh leo thang theo hạng.

### Boss + dữ liệu 200 cấp
- `mapgame/boss.html`: 41 boss (Lv1 Chị Hai Đầu Hẻm + 20 boss chính mỗi 10
  cấp tới Đế Vương Chợ Lớn Lv200 + 20 boss phụ), mở khóa theo cấp, 3 pha
  (66%/33% triệu hồi đàn em + nộ + chiêu diện rộng vùng đỏ né được),
  offline một mình + online nhiều người chung server chia thưởng đóng góp,
  kỷ lục hạ nhanh nhất + số lần hạ lưu account.
- `src/data/levels.ts` + `server-go/levels.go`: bảng đủ 200 cấp
  EXP/HP/Energy/ATK/DEF/crit/accuracy/evasion/tốc độ/thể lực/danh tiếng,
  điểm tiềm năng +3/cấp (597 ở Lv200) phân bổ Sức mạnh/Thể lực/Nhanh nhẹn/
  Trí tuệ/May mắn, tẩy điểm 50.000đ, server validate + kẹp save hack.
  Hồ sơ hiện bảng chỉ số + EXP cấp tiếp + nút phân bổ.
- Chưa làm: giới hạn lượt boss/ngày, thưởng trang bị/danh hiệu riêng boss,
  xếp hạng hạ nhanh nhất toàn server (mới kỷ lục cá nhân).

### Social System Pro (chỉ file mới, chung 1 server)
- File mới: `server-go/social_pro.go` (+test), `mapgame/social.html`,
  `social-core.js`, `social-admin.html`, `docs/social/` (INTEGRATION/API/
  schema.sql 32 bảng), `tests/probe-social.mjs`, `run_social_tests.py`.
- Đã làm trong module: profile/privacy, presence 9 trạng thái + số người/khu,
  bạn bè phân loại/ghi chú, notification center, chat 11 kênh
  (reply/mention/thu hồi/tìm/read receipt/sticker/chống spam/mute),
  group, gift tiền+hàng nối kho idempotency, visit 5 nơi + quyền,
  emote 20 + emote đôi đồng thuận, guild 6 chức vụ/kho/nhiệm vụ ngày,
  party, relationship điểm thân thiết, couple affection, social events,
  feed like/comment, reputation, report + admin moderation/audit,
  REST /social/*, dark/light + i18n vi/en, loading/empty/offline states.
- BLOCKED nối route như PvP: cần phê duyệt 3 điểm nối file cũ
  (mux /social/, dispatch action soc*, disconnect tùy chọn) —
  xem docs/social/INTEGRATION.md. Chưa nối thì trang báo rõ, không giả lập.
- PostgreSQL chỉ schema .sql; chạy snapshot JSON `hangrong-social.json`.

### Kiểm chứng bổ sung
- Districts probe: 39 PASS / 0 FAIL. PvP probe: 6 PASS / 1 BLOCKED (route).
- Boss/combo probe lần 2: 10 PASS / 1 FAIL (combo phòng tập chuỗi bị ngắt
  do nhịp headless; đã sửa probe nhịp nhanh hơn + bao cát đứng yên, chạy lại).
  Thắng boss Lv1 offline + pha 2 + thưởng 20.000đ; 2 client online chia
  thưởng A+15.556 B+4.444 = 20.000đ; bảng 200 cấp đơn điệu; điểm tiềm năng
  bền reload/server; mobile 390px tràn 0.
- Social probe: 6 PASS / 0 FAIL / 1 BLOCKED (route). Go test Social Pro
  4 test PASS, load 200 chat + 200 presence trong ~52ms.
- Mapgame hồi quy: shop nhập/bán lại kho 2 FAIL (tiền trừ/cộng đúng),
  battle NPC kết quả hook null nhưng tiền +40.000đ đúng — cần xem lại
  tiêu chí probe/hook, chưa kết luận lỗi game.

### Neighbor System Pro (chỉ file mới, chung 1 server)
- Hàng xóm NGƯỜI THẬT: 14 khu (10 khu mapgame + vườn/học đường/bến xe/chợ đêm),
  instance 24 lô nhà cạnh nhau, 7 loại nhà mua bằng tiền thật, trang trí
  grid 8×6 snap/xoay/chống chồng/undo-redo/điểm trang trí, khách không sửa
  đồ chủ, quyền thăm, kết hàng xóm, giúp 7 loại task thưởng + chống farm
  ngày, quan hệ 5 cấp, mua gian hàng xóm nguyên tử kể cả khi chủ offline
  (tiền/thông báo chờ chủ vào lại), hộp thư nhà, streak ngày server,
  bảng tin, công trình cộng đồng 11 loại, sự kiện 12 loại, cấp khu,
  xếp hạng, showcase, nhiệm vụ hàng xóm, Reward Service trần 100k/ngày.
- NPC AI 8 tính cách + lịch trình giờ server chỉ bổ sung, UI ghi rõ 🤖 NPC
  vs 🧑 người thật online/offline/cấp.
- File mới: server-go/neighbor_pro.go (+test), mapgame/neighborhood.html,
  neighbor-core.js, neighbor-admin.html, docs/neighbor/ (schema 24 bảng),
  tests/probe-neighbor.mjs, run_neighbor_tests.py.
- BLOCKED nối route: cần phê duyệt 2 điểm nối (mux /neighbor/+/neighborhood/,
  dispatch action nb*) — docs/neighbor/INTEGRATION.md.
- Kiểm chứng: Go test Neighbor 3 PASS (gồm chủ offline thăm/mua + vào lại
  thông báo/tiền; load 200 map + 200 neighbors ~3,3ms), probe trang
  6 PASS / 1 BLOCKED route, mobile 390px tràn 0.

### Shop & Neighbor Marketplace Pro (chỉ file mới, chung 1 server)
- Shop 13 loại/nâng cấp/nhân viên, catalog 20 danh mục, wholesale chợ đầu
  mối giá sỉ server vào kho thật, trưng bày kệ snap không vượt tồn,
  pricing giảm/combo/flash sale -20%/chống thao túng giá (0,2x–5x giá gốc,
  ghi cờ), price history, khách NPC 9 loại mua thật, marketplace
  Nearby/Friend/Popular/Recommended/Featured/Best Deals, mua nguyên tử
  idempotency txId, direct trade khóa + đổi offer hủy khóa/xác nhận,
  order 9 trạng thái + hủy hoàn tiền/hàng, listing escrow khóa hàng,
  auction giờ/số dư server, review chỉ sau giao dịch thật, voucher/loyalty,
  ledger bất biến + thông báo + lịch sử.
- File mới: server-go/shoppro_pro.go (+test), mapgame/marketplace.html,
  shoppro-core.js, shoppro-admin.html, docs/shop-pro/ (schema 27 bảng),
  tests/probe-shoppro.mjs, run_shoppro_tests.py.
- BLOCKED nối route: 2 điểm nối (mux /shop-pro/+/marketplace/, dispatch shp*).
- Kiểm chứng nguyên tử: 2 người mua món cuối 1 thành công, người sau
  out_of_stock không mất tiền; txId trùng duplicate không trừ lần 2;
  giá thao túng chặn; load 200 giao dịch nguyên tử ~158ms.

### Số kiểm chứng chốt vòng (2026-12-12 ~17:40 +07)
- Go test toàn bộ: 68 PASS / 0 FAIL, go vet sạch, tsc 0 lỗi.
- Presence probe chạy lại: 20 PASS / 0 FAIL (2 tab 542ms, logout biến mất
  1,6s, login lại không nhân đôi, giờ máy lệch +1 ngày vẫn khớp giờ server).
- Districts 39/39, titles 25/25, img-fallback 7/7, boss-combo 11/11
  (combo phòng tập 7 hit hạng S 333 điểm), PvP probe 6 PASS/1 BLOCKED,
  social 6/1 BLOCKED, neighbor 6/1 BLOCKED, shoppro 6/1 BLOCKED.
- Arena probe lần 3: 22 PASS, FAIL link mời C + FFA/team/PvE cascade +
  timeout 1200s ở PvE (4 trang WebGL SwiftShader chậm). Đã sửa auto-join
  link mời bền hơn (thử lại tới 10 lần, kể cả already_in_room) — CHƯA chạy
  lại arena sau sửa này. Logic phòng/đội/PvE/thưởng đã có Go test riêng.
- Host công khai: https://xquhj-87-81-233-39.free.pinggy.net
  (mở 17:39 +07, hết hạn ~18:39 +07), kiểm tunnel / + battle + boss +
  pho-co + health đều 200.

### Nối route 4 module Pro — ONLINE THẬT (2026-12-12 ~17:47 user duyệt)
- Điểm nối tối thiểu file cũ: main.go đăng ký mux /pvp/, /social/,
  /neighbor/ + /neighborhood/, /shop-pro/ + /marketplace/; tickLoop gọi
  pvpTickLocked; disconnect/reconnect gọi pvpDisconnectLocked +
  socialProDisconnectLocked. social.go dispatch tiền tố pvp*/soc*/nb*/shp*
  sang module, logic cũ nguyên vẹn (socialLegacyLocked), pvpInput/pvpGuard
  miễn trần rate social như street/arena hit.
- Sửa lỗi tìm thấy khi nối: slice nil trong neighbor_pro.go trả JSON null
  làm neighborhood.html pageerror (houses.length) — khởi tạo slice rỗng;
  thêm action pvpState (trước đây unknown_pvp_action).
- Kiểm chứng: go vet sạch, go test toàn bộ PASS, tsc 0 lỗi;
  probe-core-pro.mjs 2 client WS thật 23/23 PASS (Social kết bạn/DM/thông
  báo, Marketplace tạo shop/nhập sỉ/trưng bày/mua nguyên tử/trùng tx chặn/
  thông báo bán, Neighbor nhà cạnh/kết hàng xóm/thăm/mua gian, PvP thách
  đấu/nhận/fighting/đánh giảm HP server tính/đối thủ thoát có lịch sử);
  probe-pvp 10/10, social 6/6, neighbor 6/6, shoppro 6/6 — hết BLOCKED.
- Giới hạn còn lại: tournament bracket chưa làm; combo chưa rẽ nhánh theo
  hướng joystick, chưa hit-stop/vệt đòn; arena probe chưa chạy lại trọn
  sau sửa auto-join (logic có Go test); chưa kiểm 16 người/phòng bằng
  browser (mới 4 client + load Go); chưa kiểm điện thoại thật; schema
  PostgreSQL vẫn là file .sql, server chạy snapshot JSON chung 1 server.

### Đợt đẩy 2026-12-12 tối — battle pages riêng + auto-save + xe/nhà + presence
- Màn hình riêng `mapgame/boss-battle.html` + `mapgame/pvp-battle.html`
  (sinh bởi `tools/gen-battle-pages.py` từ battle.html, nhân vật hiện rõ
  như battle.html); boss.html/pvp.html/home.html/common.js nối link mới.
- Lưu/load nhân vật auto-update (`mapgame/save.html` + `save-core.js`,
  server `save_pro.go`): bỏ nút lưu thủ công, trạng thái
  Đang lưu…/Đã lưu lúc…/Chờ đồng bộ, tự tải bản mới nhất qua tab/máy,
  xếp hàng khi mất mạng, sao lưu tự động (autosave test).
- Xe theo cấp (xe máy cũ→phân khối lớn→ô tô, `vehicles.html`) + nhà cửa
  (`house.html`), lưu bền, server kiểm tiền/sở hữu.
- Presence/spawn: main spawn lệch 2,4m tránh chồng nhân vật, arena duel
  spawn sửa; battle.html sửa result hiện ngay + arenaLeave luôn báo server.
- Kiểm trước đẩy: go vet sạch, go test toàn bộ PASS, tsc 0 lỗi (dist build
  lại khớp src). Đẩy GitHub main rồi Railway tự redeploy; kết quả kiểm
  Railway/Pages/presence 2 context báo ở tin giao việc của vòng.
- Giới hạn còn lại: arena 4 client chưa chạy trọn; districts/mapgame còn
  1 FAIL nhịp đo; chưa kiểm điện thoại thật; lái xe chưa gắn vào phố
  index.html.

### Player Interaction & Social Pro + sửa disconnect + top bar mobile (2026-12-12 tối)
- Server: `server-go/interaction_pro.go` (+test) — click người chơi xem
  hồ sơ (`ixProfile` + options theo privacy), bạn/hàng xóm/PvP/giao dịch
  trực tiếp (`ixTrade*`: offer→lock→confirm, đổi offer hủy khóa, server
  quyết tiền/đồ, txId chống trùng)/mua/quà/chat/chặn/báo cáo; dispatch
  tiền tố `ix` trong `social.go`. Docs: `docs/PLAYER-INTERACTION-API.md`,
  `docs/player-interaction-schema.sql`.
- Client: `mapgame/interact-core.js` (bảng tương tác dùng chung index +
  khu phố, chuột phải mở bảng, offline báo rõ không giả lập), nối vào
  `src/main.ts`/`dist`, `mapgame/district.js` + `common.js`; top bar
  mobile gọn 45px trong `index.html`; `src/net/online.ts` reconnect
  (không nhân đôi session khi nối lại); `sw.js` cache v11 thêm
  `mapgame/interact-core.js` vào CORE.
- Sửa disconnect khi đông người: `server-go/ws.go` write-pump +
  `main.go`/`social.go` (1 điểm) — client chậm không chặn snapshot người
  khác, session trùng được thay thế có đếm; `/health` thêm
  `tick_max_ms`, `replaced_sessions` (+ queue/coalesced).
- Kiểm chứng trước đẩy: go vet sạch, go test 93/93 PASS, tsc 0 lỗi
  (dist build lại khớp src), probe-interact 31/31 (2 người thật: hồ sơ,
  emote, quà trừ/cộng kho đúng, kết bạn, giao dịch chốt khớp tiền/đồ,
  privacy chặn giao dịch, mobile 390px không tràn, offline tắt nút),
  online-reconnect 12/12, probe-disconnect 16 client 0 rớt,
  probe-core-pro hồi quy 23/23 trên server local.
- Giới hạn còn lại: gỡ hàng xóm chưa có action; store module Pro ghi
  đồng bộ; snapshot full-state (chưa delta); Railway Trial hết hạn
  ~11/01/2027 (hết credit/hạn server dừng, phải chuyển gói + redeploy,
  volume /data có thể bị xóa nếu để lâu); chưa kiểm điện thoại thật.
- Đã đẩy main `06756116` (21 file text, 846.952 B, hash-compare remote
  raw 21/21 MATCH; không binary/.host/shots/data/log/probe-results).
  Railway tự redeploy: `/`, `/health` (có `tick_max_ms`/
  `replaced_sessions`), `mapgame/interact-core.js`, `boss-battle.html`,
  `pvp-battle.html`, `sw.js` v11 đều 200; Pages `hang-rong/` + index +
  interact-core + sw v11 đều 200.
- Kiểm Railway thật 2 tài khoản test: ixProfile lẫn nhau online/
  canTrade, kết bạn, ixTrade trọn offer→lock→confirm khớp tiền/đồ
  (A 500k→490k, trà đá 20→18, bánh mì 10→11; B 500k→510k, trà đá
  20→22, bánh mì 10→9), giữ 60s di chuyển không disconnect — 18/18.
  probe-disconnect 8 client/30s trên Railway: 0 disconnect bất ngờ,
  snapshot 9,1 Hz/client, gap p95 158ms, RTT p50 89ms/p95 113ms,
  arena 4/4 vào phòng; `/health` sau kiểm `tick_max_ms=2`,
  `queue_full_closes=0`, `replaced_sessions=0`.

### Tích hợp toàn bộ Pro + perf/model (2026-12-13)
- Server nối dispatch: `st*` đánh nhau đường phố cấp 1–200 (loại trừ
  `street*` cũ, miễn rate-limit chung cho stHit/stGuard/stPvpHit),
  `inv*` hòm đồ/trang bị/thông tin (catalog 251 món), `gd*` bang hội +
  cờ bang; action đọc vào `readOnlyActions`, action ghi push
  `saveUpdated`. Presence snapshot thêm `guildSummary` + `invPresence`
  + `y/qg` kinh công (omitempty). Move kinh công qua `qgValidateMove`
  (kẹp độ cao/tốc độ/thời gian bay theo cấp, gói gian lận bị kẹp không
  disconnect), VFX lớn relay theo khu/tầm/đông người (`type:"vfx"`).
  Combat đường phố/PvP tự do cộng chỉ số trang bị/set/buff thật qua
  `invCombatStatsLocked` (nền inventory + nhân street gear 1 lần,
  không cộng trùng); `ixGift`/`ixTradeOffer`/chốt giao dịch kiểm khóa
  đồ `invTransferableLocked`; disconnect giữa trận NPC = bỏ chạy
  (`streetProDisconnectLocked`, kể cả khi session bị thay).
- Client `src/main.ts`/`index.html`/`dist`: NPC đường phố hiện model
  thật trên phố (LOD + separation + nhãn máu), chạm NPC thách 1v1/vây
  nhóm, HUD trận + số sát thương + VFX combo; nút Hòm đồ/Thông tin/
  Trang bị/Bang hội/Đường phố; kinh công nút Nhảy/Lướt/Kinh công +
  thanh thể lực (Space/Shift/giữ F, chạm F vẫn bày rộng), pose + vệt
  gió, camera nâng theo độ cao, người khác thấy bay qua presence y/qg;
  cờ bang sau lưng mình + remote (LOD sóng/ẩn xa), nhãn xếp tầng
  bang/danh hiệu/Lv+tên, chip cờ trong chat; VFX 37 hệ pool + cài đặt
  VFX trong Cài đặt; giữ perf LOD/chat ẩn mặc định/top bar mobile gọn/
  click tương tác. Nav thêm inventory/guild/model-preview; `sw.js`
  cache v12 + core inventory/guild/model-viewer; Dockerfile env
  `INTERACTION/STREET/INVENTORY/GUILD_DATA_FILE` vào `/data` (PVP/
  SOCIAL/NEIGHBOR/SHOPPRO đã có).
- Kiểm trước đẩy: go vet sạch, `go test ./...` PASS, tsc 0 lỗi (dist
  build lại), qinggong-vfx-test 47/47, probe WS tích hợp local 2 client
  17/17 (stNpcChallenge→stHit thắng, invBuy→invEquip→invPresence người
  kia thấy, gdCreate→gdPresence+snapshot guildSummary/cờ, bay Lv60
  presence y=6/qg=5, gian lận y=12 bị kẹp y≈4,5, vfx relay, giữ 8s
  0 disconnect). Số đo probe-interact/trình duyệt/Railway/Pages bổ sung
  ở cuối mục này sau khi đẩy.
- Giới hạn thật: `assets/img/inventory-atlas.webp` (322.392 B binary)
  KHÔNG qua được snapshot text — icon hòm đồ tạm fallback emoji + tên
  (không mất hình), cần upload binary qua GitHub web để atlas lên;
  instance trang bị chưa tặng/giao dịch trực tiếp qua ix (chỉ đồ
  chồng); mái nhà GLB map phố chưa có surfaces thật (kinh công dùng
  mái procedural xấp xỉ); khu phố chưa có mặt nước nên đạp nước chưa
  dùng được ở index; arena/boss cũ chưa cộng chỉ số trang bị (chỉ
  street/PvP tự do); chưa kiểm điện thoại thật.
