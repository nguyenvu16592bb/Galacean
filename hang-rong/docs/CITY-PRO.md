# CITY PRO — Thành phố Hàng Rong mở rộng (Ông Chủ Chợ Lớn)

> Vòng admin/docs/probe giao 4 file mới: `mapgame/city-admin.html`,
> `docs/CITY-PRO.md` (file này), `server-go/city_schema.sql`,
> `tests/probe-city-pro.mjs`. Server `server-go/city_pro.go` và client
> `mapgame/city-pro.html` + `city-pro.js` + `city-pro.css` làm song song ở
> vòng khác và đã land trong lúc viết tài liệu này; mục nào server chưa có
> action đều ghi rõ **đề xuất/chưa có**, không giả lập.

## 1. Đối chiếu: cũ / đã có / thiếu / mới

| Hạng mục | Bản cũ (Hàng Rong gốc + GDD) | Đã có trước City Pro | City Pro mới (server `ct*` + client) | Còn thiếu / đề xuất |
|---|---|---|---|---|
| Khu phố | Khu kinh doanh 6 gian/khu, mở Khu 1/2/3 theo cấp+tiền | 10 khu mapgame (`district-data.js`) + phố chính + 5 địa điểm (bệnh viện/đồn/chợ/ngân hàng/công viên), mở khóa local | **15 khu** server: hang-rong, am-thuc, thoi-trang, gia-dung, hoa, ca, cho-dau-moi, thuong-mai, dan-cu, quang-truong, vui-choi, su-kien, ben-xe, cong-vien, vip; mở khóa theo cấp+tiền+cộng đồng (`ctDistrictUnlock`, `ctCommunityContrib`), admin mở khóa (`ctAdminDistrictUnlock`) | Admin chưa khóa khu/đổi hệ số giá/mật độ/giới hạn người lúc chạy (đề xuất `ctAdminDistrict`/`ctAdminConfig` trong trang admin, server trả `unknown_action`) |
| Sạp | Mua vị trí gian, mở/đóng, bày kệ, nâng cấp, trang trí | Sạp phố chính (`stallSlot/stallTier/decors/shelf`), Shop Pro `shp*` | Mua/thuê/đặt/dời/xoay/nâng cấp/style/giá/kho/khuyến mãi/combo/mẫu sạp (`ctStallBuy/Rent/Place/Move/Rotate/Upgrade/Style/Price/Stock/Promo/Combo/TemplateSave/Load`), tồn kho lấy thật từ `account.Inventory`, admin đóng sạp (`ctAdminStallClose`) | Admin chưa mở lại/gỡ sạp (đề xuất `ctAdminStall`) |
| Build | Bố trí gian hàng | Trang trí sạp/nhà | Build Mode đặt/dời/xoay/scale/gỡ/undo/redo/lưu-tải bố cục (`ctBuildPlace/Move/Rotate/Scale/Remove/Undo/Redo/Save/Load`), vùng cấm đường/spawn/công trình bị từ chối (`forbidden_road`…) | — |
| NPC / khách | Hàng xóm NPC; khách 6 nhóm | NPC cố định 3/khu mapgame, crowd, NPC đường phố cấp 1–200 | 9 loại khách server (thường/VIP/khó tính/sỉ/du lịch/quen/săn giảm giá/bí ẩn/sự kiện), khách mua thật theo ngân sách+độ nhạy giá (`ctNpcTick`, `ctNpcBuy`), chống tự mua/cùng IP/trần ngày | Admin chưa thêm/sửa/gỡ NPC lúc chạy (đề xuất `ctAdminNpc`); lịch trình NPC chỉ có trong schema tham chiếu |
| Sự kiện / nhiệm vụ | Sự kiện đời thường, nhiệm vụ thưởng thật | Sự kiện khu, quest bán N món, community sold | 9 sự kiện luân phiên (Tết/Trung Thu/Giáng Sinh/Hè/Kỷ Niệm/Hội Chợ/Ẩm Thực/Thời Trang/Chợ Đêm), tham gia/nhận thưởng (`ctEventState/Join/Claim`), nhiệm vụ (`ctQuestClaim`), admin ép sự kiện (`ctAdminEventForce`) | Admin chưa tạo/xóa sự kiện/nhiệm vụ tùy biến (đề xuất `ctAdminEvent`/`ctAdminQuest`) |
| Kinh tế | Chợ đầu mối giá biến động; Profit = Revenue − Purchase − Operating | Catalog, giá sỉ Shop Pro, transact chống trùng `txId` | Giá sỉ/lẻ, nhân viên, chế biến, giao hàng, vote, thi đua (`ctWholesale`, `ctEmployee*`, `ctProduce`, `ctDelivery*`, `ctVote`, `ctCompeteEnter`), thống kê doanh thu toàn phố + bán gần nhất (`ctStats`/`ctAdminStats`), xếp hạng (`ctRankings`) | Chưa chỉnh giá cấu hình/mật độ/phí lúc chạy; chưa có cờ gian lận riêng (đề xuất `ctAdminConfig`/`ctAdminFraud`), phạt tiền qua `ctAdminGrant` số âm |
| Thời tiết / ngày đêm | Mưa, ngày/đêm | Giờ game server, tông trời cố định/khu | 7 thời tiết (nắng/mây/mưa/bão/nóng/lạnh/sương) + pha ngày/đêm + mùa (`ctWeather`), admin ép thời tiết (`ctAdminWeatherSet`) | — |
| Online | Thăm gian, chat, xếp hạng | Presence theo area, 2 client thấy nhau, reconnect | Presence khu `city-<district>`, push `ctUpdate`, reconnect giữ sạp/bố cục | Giới hạn người/khu chưa enforce riêng cho City Pro |
| Admin | (không có) | Admin PvP/Social/ShopPro/Neighbor (token env riêng) | `mapgame/city-admin.html`: tổng quan/doanh thu/giao dịch (`ctAdminStats`), khu, sạp, NPC (catalog), sự kiện, nhiệm vụ, cấu hình/thời tiết, cấp tiền/hàng (`ctAdminGrant`), audit (`ctAdminAudit`) | Các nút đề xuất ở trên chờ server bổ sung action |
| Dữ liệu | — | Snapshot JSON trên volume Railway | Store riêng `CITY_DATA_FILE` (mặc định `./hangrong-city.json`, atomic tmp+rename) + ví/kho account chung; `city_schema.sql` 22 bảng lõi + audit | Postgres chưa dùng (schema chỉ tham chiếu) |

## 2. Kiến trúc dung hòa (1 server Go + JSON)

```
Điện thoại / trình duyệt
  index.html · mapgame/city-pro.html (15 khu 3D) · mapgame/city-admin.html
        │  WebSocket /ws  {type:"social", action:"ct…", payload:{...}}
        ▼
server-go/  (MỘT binary Go duy nhất, Railway)
  social.go dispatch tiền tố ct -> cityLocked (city_pro.go)
  account.Cash / account.Inventory = ví/kho DUY NHẤT (không ví thứ hai)
        │
        ▼
  JSON bền trên volume: snapshot chính + CITY_DATA_FILE (hangrong-city.json)
  KHÔNG Node, KHÔNG Postgres, KHÔNG Redis.
```

Nguyên tắc giữ nguyên của dự án:

- **Server quyết mọi số**: giá sạp/sỉ, ngân sách khách, hệ số nhu cầu
  mùa/sự kiện/thời tiết, thưởng nhiệm vụ đều ở server (`ctCatalog` công khai
  để client hiển thị). Khách chỉ mua khi sạp mở + có tồn + giá trong ngưỡng
  sẵn lòng trả; không doanh thu ảo.
- **Chống trùng/gian lận**: action tiền/kho bắt buộc `txId` idempotent
  (gửi lại trả `duplicate:true`, không trừ 2 lần); không mua/vote sạp của
  chính mình; cooldown + trần bán/ngày theo sạp/nhân viên/cặp mua–sạp/cùng IP.
- **Không nút giả**: action chưa có trả `unknown_action`, trang admin báo rõ;
  offline báo offline. GitHub Pages tĩnh không có WS → admin/client online
  phải mở qua link Railway/server Go (hoặc `?ws=`).
- **Secret không vào repo**: admin key là env **`CITY_ADMIN_KEY`** phía server
  (so sánh constant-time; env trống = admin tắt hẳn, `admin_disabled`; key
  sai = `forbidden`). Trang admin chỉ giữ key trong `sessionStorage` của tab,
  gửi kèm `adminKey`, đóng tab là mất; không ghi key vào audit/URL/file.
- **Payload**: server đọc `payload` lồng (`{type:"social", action, payload:{...}}`,
  `txId` cũng đọc được ở cấp ngoài). Trang admin gửi cả field phẳng + `payload`
  lồng cho chắc; client mới nên gửi `payload` lồng.

## 3. Danh sách actions `ct*`

Gửi `{type:"social", action, payload:{...}}`, nhận `socialResult` cùng
`action`: `{ok:true, cash, me, ...}` hoặc `{ok:false, reason:"..."}`
(`unknown_action`, `admin_disabled`, `forbidden`, `district_locked`,
`community_locked`, `no_stock`, `stall_closed`, `forbidden_road`,
`out_of_bounds`, `duplicate` qua `duplicate:true`, `rate_limit`, …).

### Đọc (không cần admin key)

| Action | Trả về |
|---|---|
| `ctState` | 15 khu (khóa/mở, tiến độ cộng đồng, bounds), sạp đã đặt, thời tiết, sự kiện, đơn giao hàng, xếp hạng, `me`, `cash` |
| `ctCatalog` | Khu, loại sạp, hàng hóa (giá sỉ/tham chiếu), vật build, style, loại khách NPC, vai nhân viên, công thức, nhiệm vụ, sự kiện, thời tiết, cấu hình cân bằng |
| `ctRankings` | Xếp hạng (`payload.category`: stalls/districts…) |
| `ctWeather` | Thời tiết + sự kiện hiện tại |
| `ctStats` | Toàn phố: số người/sạp/sạp mở/doanh thu, xếp hạng khu, bán gần nhất |
| `ctEventState` | Sự kiện đang chạy + điểm/đã tham gia |

### Người chơi (ghi; action tiền/kho bắt buộc `txId`)

| Nhóm | Actions |
|---|---|
| Khu/cộng đồng | `ctDistrictUnlock {district}`, `ctCommunityContrib {district, amount}` |
| Sạp | `ctStallBuy {district, kind}`, `ctStallRent`, `ctStallPlace/Move {stallId, x, z, rot?}`, `ctStallRotate`, `ctStallUpgrade`, `ctStallStyle`, `ctStallOpen {stallId, open}`, `ctStallPrice {stallId, itemId, price}`, `ctStallStock {stallId, itemId, qty, mode?:"out"}`, `ctStallPromo`, `ctStallCombo`, `ctStallTemplateSave/Load`, `ctStallStats` |
| Build | `ctBuildPlace {district, buildKind, x, z, rot?, scale?}`, `ctBuildMove/Rotate/Scale {objectId,...}`, `ctBuildRemove`, `ctBuildUndo/Redo`, `ctBuildSave/Load {layout}` |
| Khách/kinh tế | `ctNpcTick`, `ctNpcBuy {stallId, itemId?, qty?, customerKind?}`, `ctWholesale {itemId, qty}`, `ctVote`, `ctCompeteEnter` |
| Sự kiện/nhiệm vụ | `ctEventJoin`, `ctEventClaim`, `ctQuestClaim {questId}` |
| Nhân viên/sản xuất/giao hàng | `ctEmployeeHire/Assign/Upgrade/Uniform/Pay`, `ctProduce {recipe}`, `ctDeliveryAccept/Complete {deliveryId}` |

### Admin (kèm `payload.adminKey` khớp env `CITY_ADMIN_KEY`; ghi audit log)

| Action | Payload | Việc |
|---|---|---|
| `ctAdminStats` | `{}` | Tổng quan + doanh thu toàn phố + giao dịch bán gần nhất |
| `ctAdminAudit` | `{}` | 50 dòng audit gần nhất (không chứa key) |
| `ctAdminGrant` | `{target, amount?, itemId?, qty?}` | Cấp/trừ tiền (±100 triệu/lần) và/hoặc hàng cho người chơi |
| `ctAdminDistrictUnlock` | `{district}` | Mở khóa cộng đồng cho 1 khu |
| `ctAdminEventForce` | `{eventId, days?}` | Ép sự kiện (rỗng = xóa ép) |
| `ctAdminWeatherSet` | `{weather, days?}` | Ép thời tiết (rỗng = xóa ép) |
| `ctAdminStallClose` | `{stallId}` | Đóng sạp bất kỳ |

**Đề xuất chưa có trên server** (trang admin đã có nút, bấm sẽ báo
`unknown_action` thật): `ctAdminDistrict` (khóa khu/đổi hệ số),
`ctAdminStall` (mở lại/gỡ sạp), `ctAdminNpc` (thêm/sửa/gỡ NPC),
`ctAdminEvent`/`ctAdminQuest` (tạo/xóa tùy biến), `ctAdminConfig`
(giá cấu hình/mật độ khách-NPC/giới hạn người/phí chợ), `ctAdminFraud`
(cờ gian lận). Muốn có thật phải bổ sung handler trong `city_pro.go`.

## 4. Hướng dẫn chơi (người chơi)

1. Mở link Railway trên điện thoại → `mapgame/city-pro.html` (15 khu 3D).
2. Chọn khu trên bản đồ; khu chưa mở cần đủ cấp + tiền + tiến độ cộng đồng.
3. Mua/thuê sạp theo loại hàng, đặt sạp ở vị trí hợp lệ (không lòng đường/
   điểm spawn/công trình), nhập hàng từ kho, đặt giá, mở sạp. Sạp hết hàng
   tự đóng/không mở được — nhập thêm rồi mở lại.
4. Khách NPC mua thật theo ngân sách; doanh thu cộng ví server. Nâng cấp
   sạp, trang trí/build, thuê nhân viên, chạy khuyến mãi/combo để hút khách.
5. Tham gia sự kiện + nhiệm vụ, giao hàng, chế biến, thi đua, xem xếp hạng.
6. Offline: đi dạo/build local được; tiền/sạp cần server quyết nên tạm khóa,
   reconnect đồng bộ lại, `txId` chống nhân đôi.

## 5. Hướng dẫn admin

1. Đặt env `CITY_ADMIN_KEY` trên Railway (tự chọn, không commit repo),
   redeploy. Không đặt = admin tắt hẳn.
2. Mở `mapgame/city-admin.html` qua link Railway, nhập key → **Dùng key này**
   (chỉ session của tab) → **Tổng quan** (`ctAdminStats`).
3. Tab **Khu**: xem 15 khu/catalog, mở khóa khu. **Sạp**: xem sạp, đóng sạp
   (`ctAdminStallClose`). **NPC**: xem loại khách trong catalog. **Sự kiện/
   Nhiệm vụ**: ép/tắt sự kiện. **Cấu hình**: xem catalog cấu hình, ép thời
   tiết. **Tiền/Audit**: doanh thu + bán gần nhất, cấp/trừ tiền-hàng
   (`ctAdminGrant`, phạt = số âm), audit log.
4. Nút ghi "(đề xuất)" chưa có action server — bấm sẽ báo `unknown_action`,
   không có tác dụng. Xong việc bấm **Xóa khỏi session** hoặc đóng tab.

## 6. Giới hạn thật (đọc trước khi báo "xong")

- **Chưa kiểm trên điện thoại thật**: probe chạy Chromium headless 390px +
  server Go tạm; user mở link Railway trên điện thoại mới là kiểm thật.
  GitHub Pages tĩnh không có WS → báo offline.
- **Dữ liệu JSON trên volume Railway**: hết trial mà không chuyển gói thì
  server dừng, `/data` (gồm `hangrong-city.json`) có thể mất. Schema
  `city_schema.sql` chỉ là bản đồ tham chiếu, server không đọc.
- **Admin key qua payload WS**: chỉ dùng trên WSS (Railway HTTPS), không qua
  `ws://` công khai. Key sai bị `forbidden`, env trống bị `admin_disabled`.
- **Rate limit social** (30 action/10s) áp cho cả admin: bấm dồn dập sẽ nhận
  `rate_limit`, chờ vài giây rồi thử lại.
- **Giới hạn người/khu, mật độ, giá cấu hình** chưa chỉnh được lúc chạy
  (cố định trong `ctCfg`/catalog server); trang admin ghi rõ nút đề xuất.
- **Probe** `tests/probe-city-pro.mjs` (mục 18): tự dựng server tạm + tự đặt
  `CITY_ADMIN_KEY` cho server tạm, kiểm đủ chuyển khu/NPC/sạp đóng-hết-nhập-
  nâng/build cấm/lưu bố cục/khách mua-doanh thu/sự kiện/thời tiết/2 client/
  reconnect/chống trùng + client `city-pro.html` thật. Chạy:
  `node tests/probe-city-pro.mjs`.
