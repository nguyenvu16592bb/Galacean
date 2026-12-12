# GDD-SPEC — HÀNG RONG ZING ME · LEGACY REMAKE 2.5D/3D (bản tóm tắt spec chính thức)

User giao 2026-12-12: brief đầu "viết bằng Galacean game hàng rong Zing Me giống hệt
game Zing Me" + GDD đầy đủ 10 phần/25 mục gửi bổ sung cùng ngày. File này ghi lại
spec để đối chiếu khi báo cáo. Asset/text/logo đều nguyên bản tự tạo, không copy
của Zing/VNG. GDD ghi "JavaScript-first" nhưng user giao ban đầu là TypeScript —
giữ **TypeScript** (biên dịch ra JS), ghi rõ trong README.

## Định hướng
- Faithful Remake, Social Business Simulation. Visual hybrid 2.5D: thế giới 3D
  low-poly chibi toon/cel màu sáng, phố Việt hoài niệm 2011–2016; UI/HUD/dialog/
  inventory/shop/social 2D HTML/CSS.
- Camera side view follow + bounds + zoom cảm ứng; di chuyển trên mặt phẳng phố
  cố định; layer: Sky > Background Buildings > Environment > Main Street >
  Sidewalk > Stalls > Characters > Foreground > Effects > UI.
- Environment animation: cây lay, đèn nhấp nháy, xe máy, NPC đi lại, chim, khói
  bếp, mưa, ngày/đêm.

## Thế giới (khu vực tới được, chuyển bằng nút/map)
1. Khu phố kinh doanh: đúng 6 gian hàng/khu; mua vị trí gian, đặt hàng, quản lý,
   thăm hàng xóm; mở rộng Khu phố 1/2/3... data-driven (giá thuê/khách/loại hàng
   khác nhau, mở khóa theo cấp/tiền).
2. Chợ đầu mối: danh mục, giá nhập biến động theo ngày/nguồn cung, mua theo lô,
   giới hạn tồn kho, lịch sử giao dịch, phí vận chuyển.
3. Khu thời trang: áo/quần/giày dép/mũ/kính/phụ kiện/trang phục đặc biệt; đổi
   ngoại hình nhân vật 3D procedural (màu/tóc/mũ/kính) + cộng chỉ số.
4. Quán cà phê: gặp gỡ, chat, hồ sơ bạn bè/hàng xóm, tặng quà, sự kiện.
5. Bụi Đời Chợ Cá: khu đối kháng xã hội. GDD yêu cầu nghiên cứu luật gốc trước;
   chưa có tư liệu xác minh → bản đấu chỉ số minh bạch (Damage/Defense/Health/
   Beauty/Intelligence + trang bị, log từng lượt, thưởng + danh tiếng + xếp hạng),
   ghi rõ trong game/README là bản dựng lại, không bịa là luật gốc.

## Nhân vật
- Tạo nhân vật thật: nam/nữ, tên, khuôn mặt, kiểu tóc, trang phục đầu, màu sắc,
  xem trước 3D quay được, lưu.
- Chỉ số: Beauty, Intelligence, Health, Damage, Defense, Reputation, Experience,
  Level. Công thức trong docs + data config, ghi rõ là công thức dựng lại.
  Ảnh hưởng thật: Beauty hút khách, Intelligence giảm giá nhập/tăng lời, Health
  sức bền ngày bán, Damage/Defense cho Bụi Đời, Reputation mở khu/khách VIP.
- Animation state machine procedural: Idle/Walk/Run/Talk/Wave/Happy/Sad/Shop/
  Interact/Gift/Sit/Drink/Fighting/Victory/Defeat. Pipeline GLB ngoài qua
  `?model=` nếu gọn, không bắt buộc; ghi giới hạn thật.
- Emote/greeting khi gặp hàng xóm.

## Kinh doanh
- Inventory đủ trường (id/tên/category/icon/model/giá nhập/giá bán/số lượng/
  max stack/mô tả/rarity/cấp mở khóa), data-driven trong `src/data`.
- Categories: Food/Drinks/Fruits/Vegetables/Household/Fashion/Shoes/Accessories/
  Special; ≥24 mặt hàng (12 món đầu có icon ảnh tự tạo, còn lại emoji/CSS).
- Gian hàng: mở/đóng, chọn + bố trí sản phẩm lên kệ (hiển thị 3D), số lượng bày,
  doanh thu/tồn kho, nâng cấp diện tích, trang trí, đổi loại hình kinh doanh.
- Khách 6 nhóm: Normal/Regular/VIP/Impatient/Bargain (mặc cả — hộp thoại chấp
  nhận/trả giá)/Special. AI khách tách logic giao dịch để test độc lập.
- Economy: Cash/Income/Expense/Inventory Value/Daily Profit/Transaction History/
  Shop Value; Profit = Revenue − Purchase − Operating; không âm tiền/hàng;
  mọi giao dịch ghi lịch sử.
- Sự kiện đời thường: công an phạt bày lấn vỉa hè, dân anh chị bảo kê, khách ăn
  quỵt, thời tiết nắng/mưa, loa rao phá chợ hàng xóm. Chỉnh giá Rẻ/Vừa/Chát.

## Xã hội
Hàng xóm NPC + người chơi online: thăm gian, hồ sơ (avatar/tên/cấp/danh tiếng/
gian hàng/thời trang/thành tựu), chat, tặng quà (trừ kho thật, tăng thân thiện),
chào hỏi/emote, oẳn tù tì thật có thưởng nhỏ, trêu chọc hài hước, cạnh tranh
gian hàng, bảng xếp hạng xã hội, lịch sử thăm. Nhiệm vụ + thành tựu thưởng thật.

## Kiến trúc + Online
- Module hóa Core/World/Character/Business/Social/UI/Online/Testing trong `src/`,
  EventBus, data config tách logic.
- Server Go nguồn chân lý khi online: tài khoản phiên/tiền/inventory/giao dịch/
  gian hàng/xếp hạng; client gửi ý định, server validate (đủ tiền/kho, rate
  limit, chống trùng tx id, audit log). Offline chơi đơn lưu local; nối lại đồng
  bộ + báo xung đột, không tự tạo tiền.
- Auth production/DB thật là Phase 8 — vòng này: tên + token phiên local + server
  snapshot JSON ra file (bền qua restart), ghi rõ giới hạn, không giả lập production.
- Không UI giả: nút hiện là chạy thật; chưa làm thì không hiện nút.

## MVP Acceptance (probe số đo bắt buộc)
Tạo nhân vật, map khu phố 2.5D, nhân vật 3D, Idle+Walk, chợ đầu mối, ≥10 mặt
hàng (làm ≥24), inventory, gian hàng, đặt hàng hóa, khách mua, tính tiền, nâng
cấp gian hàng, UI 2D, save/load, không lỗi nghiêm trọng, trọn vòng lặp kinh doanh.
Cộng: đổi trang phục chỉ số đổi, oẳn tù tì, tặng quà, đấu Bụi Đời, chuyển 4 khu
vực, mở Khu phố 2, giao dịch online server validate (gian lận bị từ chối),
restart server còn dữ liệu.

## Báo cáo cuối
Đối chiếu từng mục GDD: ĐÃ LÀM / LÀM MỘT PHẦN (giới hạn) / CHƯA LÀM (lý do).
Không đẩy GitHub khi chưa được user duyệt.
