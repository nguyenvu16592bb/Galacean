# Inventory/Hòm đồ + Table Info + Table Trang bị — Contract & tích hợp (giai đoạn 1)

Module mới, chưa nối dispatch/client chính (đội model/perf đang tích hợp
`src/main.ts`/`index.html`). Không tự push. Server:
`server-go/inventory_pro.go` + `inventory_catalog.go` (sinh tự động) +
`inventory_pro_test.go`. Client dùng chung: `mapgame/inventory-core.js` +
`inventory-catalog.js` (sinh tự động), trang riêng `mapgame/inventory.html`
(online thật; `?demo=1` dữ liệu mẫu có nhãn để kiểm giao diện).
Catalog nguồn duy nhất: `tools/gen-inventory.py` sinh Go + JS +
`assets/img/inventory-atlas.webp` (icon vẽ procedural 251 món, lưới 16 cột,
322.392 B, đã mở kiểm bằng mắt). Schema tương lai: `docs/inventory/schema.sql`.

**Hiện trạng thật:** server chạy Go + snapshot JSON riêng
`INVENTORY_DATA_FILE` (mặc định `./hangrong-inventory.json`, atomic
tmp+rename, quyền 0600) trên cùng server Go chung — không PostgreSQL,
không ví/kho thứ hai: tiền là `account.Cash`, túi đồ chồng đồng bộ 2 chiều
với `account.Inventory`. Chưa probe client thật/FPS điện thoại vì chưa nối
dispatch vào `social.go`/`main.ts` (probe hiện tại: Go test + trang demo
390px, xem mục cuối).

## Catalog (251 món)

| Nhóm | Số | Ghi chú |
|---|---:|---|
| Hàng hóa | 26 | Khớp `src/data/catalog.ts` + catalog giá Go; 12 món có sprite `goods.webp` |
| Bộ trang bị | 70 | 10 set × 7 ô (mũ/áo/quần/giày/găng/vũ khí/phụ kiện), cấp 1→190 |
| Vũ khí lẻ + phụ kiện lẻ | 32 | Gạch vỉa hè → Kiếm Rồng Vàng; nhẫn/dây chuyền/kính… |
| Trang phục | 18 | Áo dài/vest/nón lá/sneaker… cộng đẹp, mặc hiện trên nhân vật |
| Quà | 18 | Tăng thân thiết khi tặng qua `ixGift` |
| Nội thất/sân | 24 | Khớp `furnitureCatalog`/`yardCatalog` (save_pro.go) |
| Xe | 11 | Khớp `vehicleCatalog`; mua/chọn xe thật qua `veh*`, ô xe hiện xe đang dùng |
| Tiêu hao | 18 | Dùng thật: EXP/uy tín/buff % có hạn giờ |
| Nguyên liệu/đá khảm | 20 | 6 loại đá × 2 cấp + đá cường hóa/nâng cấp… |
| Đặc biệt/thú cưng | 14 | Mèo thần tài, cánh thiên thần, sổ đỏ gian hàng… |

Mỗi món: `id/tên/mô tả/cấp yêu cầu/độ hiếm 0–5 (Thường→Huyền thoại, màu
riêng)/giá mua/giá bán nhanh/trọng lượng gram/trần chồng/emoji/màu/hình
icon/chỉ số (máu/công/thủ/tốc/chí mạng/đẹp)/ánh xạ outfit (shirt palette +
hat id)/effect`. Icon: atlas WebP từng món + sprite goods cho 12 món gốc;
lớp dự phòng emoji + tên luôn nằm dưới, ảnh lỗi thì hiện emoji + tên.
Preview 3D procedural trên canvas (hộp xoay kéo thả + tự xoay, tôn trọng
`prefers-reduced-motion`): xem từng món, nhân vật mặc đúng màu áo/quần/mũ/
vũ khí/phụ kiện + vòng hào quang theo danh hiệu. Đây là model hộp
procedural, không phải GLB mới; khớp biến thể màu/phụ kiện của model
catalog qua `shirt`/`hat`.

## Điểm nối cần điều phối phê duyệt (chưa sửa file cũ)

1. `server-go/social.go` dispatch — **1 điểm**:
   ```go
   case strings.HasPrefix(msg.Action, "inv"):
       reply, pushes = h.inventoryLocked(p, msg, now)
   ```
   Thêm vào `readOnlyActions`: `invCatalog/invState/invInfo/invCompare/
   invPresence/invCheckTransferable/invHistory` (action ghi module tự
   `markDirtyLocked` + push `saveUpdated` cho tab/máy khác). Thêm `"inv"`
   vào `savePushActions` nếu muốn push thêm lần nữa (không bắt buộc,
   module đã tự push).
2. Client `src/main.ts`: nạp động như interact-core —
   `import("../mapgame/inventory-core.js")` rồi
   `createInventoryUI({ online, fmt, base: "", toast, onSyncAccount,
   onTradeStart })`; nút menu "inventory" hiện tại mở `open("bag")`,
   thêm nút Thông tin/Trang bị mở `openInfo()`/`openEquipment()`.
   Push `invPresence` chuyển vào `handlePush` (cập nhật trang bị người
   chơi khác trên phố) + `saveUpdated` đã có.
3. Combat cộng chỉ số thật — 1 dòng ở mỗi nơi tính chỉ số người chơi
   (gọi dưới `hub.mu`, **không** giữ `stMu` để tránh khóa chéo):
   ```go
   stats, power := h.invCombatStatsLocked(acc, now) // street/PvP/arena/boss
   h.invWearLocked(acc, 2)                          // trừ độ bền sau trận
   ```
   Ưu tiên `stPlayerStats` (street_pro.go) thay nền bằng `stats` này
   (đã gồm cấp + tiềm năng + trang bị/set/buff; street gear 5 hướng
   cộng thêm trong `invInfo`, khi nối combat nên cộng cả hai phía một
   lần — ghi rõ trong code tích hợp để không cộng trùng).
4. `ixTrade`/`ixGift` tôn trọng khóa đồ: trước khi trừ kho gọi
   `invCheckTransferable{itemId,qty}` hoặc kiểm nội bộ tương đương.
   Hiện `invGift`/`invTradeStart` đã kiểm khóa rồi ủy quyền ix thật;
   đường ix trực tiếp (interact-core) chưa kiểm khóa.
5. Presence snapshot: muốn người khác thấy trang bị ngay cả khi chưa mở
   panel, thêm `invPresenceView` vào `playerJSON` (main.go) — tùy chọn,
   push `invPresence` khi mặc/tháo đã có sẵn.

## Contract action `inv*` (type="social", reply socialResult như cũ)

Trường gửi trong `payload:{...}` (server cũng nhận phẳng `itemId/qty/
target/txId/id`). Action ghi kèm `txId` = idempotency (gửi lại trả
`duplicate:true`, không trừ tiền/đồ lần 2).

| Action | Payload | Kết quả chính / lỗi |
|---|---|---|
| `invCatalog` | — | 251 món + 10 set + bậc hiếm/ô (client đã có gương JS, dùng để đối chiếu) |
| `invState` | — | 3 kho (stack + instance), đang mặc 8 ô, sức chứa/trọng lượng, buff, lịch sử |
| `invInfo` | — | Table info đầy đủ (xem dưới) + state |
| `invCompare` | `uid` hoặc `itemId` | Chỉ số ứng viên/đang mặc/delta + `powerDelta` |
| `invPresence` | `target` | Trang bị đang mặc + outfit + lực chiến của người khác |
| `invCheckTransferable` | `itemId,qty` | `unlockedQty`, `transferable` (cho ixTrade/ixGift) |
| `invHistory` | — | 200 giao dịch hòm đồ gần nhất |
| `invBuy` | `itemId,qty,txId` | Mua vào túi; lỗi `level_required/not_enough_cash/bag_full/use_veh_action` |
| `invSell` / `invDrop` | `uid` hoặc `itemId,qty,loc,txId` | Bán nhanh/vứt; khóa/đang mặc bị chặn |
| `invEquip` | `uid` hoặc `itemId=veh-*` | Mặc (đổi món cũ về túi, cập nhật outfit presence, push `invPresence`); xe = chọn xe đang sở hữu |
| `invUnequip` | `slot` hoặc `uid` | Tháo về túi (kiểm sức chứa) |
| `invUpgrade` | `uid,txId` | Bậc 0–10, +8% chỉ số/bậc, tốn tiền + đá nâng cấp (bậc ≥3), cấp yêu cầu tăng |
| `invEnhance` | `uid,txId` | Cường hóa +0–15, +5%/cấp, tỉ lệ 100%→40%, thất bại từ +8 tụt 1, tốn đá cường hóa |
| `invSocket` / `invUnsocket` | `uid,itemId(gem),socketIdx` | Khảm/tháo đá (ô theo độ hiếm: Hiếm 1, Quý 2, Sử thi+ 3) |
| `invRepair` | `uid` | Sửa độ bền đầy, giá theo % hỏng + giá món |
| `invLock` | `uid`/`stackId`/`itemId,locked,loc` | Khóa/mở khóa instance hoặc stack |
| `invMove` | `uid` hoặc `itemId,qty,from,to` | Chuyển Túi↔Hòm nhà↔Kho gian, kiểm khóa + sức chứa đích |
| `invSplit` / `invMerge` | `stackId,qty,loc` / `itemId,loc` | Tách/gộp chồng, tổng không đổi |
| `invExpand` | `txId` | Mở rộng túi +10 ô/+10kg, tối đa 10 lần, giá tăng dần |
| `invUse` | `itemId` | Tiêu hao: EXP/uy tín/buff % có hạn; hàng hóa ăn được cộng EXP nhỏ |
| `invGift` | `target,itemId,qty,txId` | Kiểm khóa rồi ủy quyền `ixGift` thật |
| `invTradeStart` | `target` | Kiểm khóa rồi ủy quyền `ixTradeRequest`; cửa sổ giao dịch do interact-core |

Push event: `invPresence` (mặc/tháo/đổi xe — mọi người online),
`saveUpdated` (auto-save cho tab/máy khác cùng tài khoản, dùng lại cơ chế
save_pro).

## Luật đã cài phía server

- **Đồng bộ kho chung:** stack Túi đối soát với `account.Inventory` đầu
  mọi action: shop/marketplace/ixTrade/ixGift cũ cộng/trừ thẳng Inventory
  thì stack sửa theo tổng thật; trang bị lọt vào Inventory tự thành
  instance. `inv*` sửa stack thì ghi lại Inventory + `markDirtyLocked`.
- **Sức chứa/trọng lượng:** túi 40 ô + cấp/2 + mở rộng×10 + cargo xe/10;
  cân nặng 30kg + cấp×0,5 + mở rộng×10 + cargo xe. Hòm nhà theo
  `houseTier.Storage` (chưa nhà: hòm trọ 20 ô), kho gian 30 + cấp/3.
  Đồ cũ vượt sức chứa được giữ (grandfather), chỉ chặn thêm mới.
- **Chỉ số:** nền cấp (`levelTable`, HP×2,2 như street) + tiềm năng +
  trang bị (bậc/cường hóa/đá, độ bền <20% còn 75%, hỏng còn 50%) +
  set bonus 2/4/6 món + buff tiêu hao + street gear 5 hướng (đọc từ
  street_pro). Lực chiến = HP/10 + ATK×3 + DEF×2,5 + Crit×20 +
  Speed×100 + Beauty×2.
- **Table info:** cấp/EXP/tiền/doanh thu/uy tín/thân thiết (bạn + khu +
  cặp đôi)/máu/công/thủ/tốc/chí mạng/chính xác/né/combo tốt nhất/danh
  hiệu/hào quang/xe/nhà/gian/bạn/hàng xóm/hội/cặp đôi/boss/PvP/set
  bonus/buff/20 thành tích + model 3D xoay.
- **Table trang bị:** 8 ô quanh nhân vật 3D, mặc/tháo/nâng bậc/cường
  hóa/khảm/sửa, so sánh delta với món đang mặc, set bonus, độ bền,
  màu hiếm. Mặc áo/mũ cập nhật outfit presence (shirt palette/hat id)
  nên người khác thấy đổi trang phục ngay ở snapshot kế tiếp.
- **Chống gian lận:** không tin giá/chỉ số client; validate sở hữu/cấp/
  tiền/khóa/sức chứa mọi action ghi; idempotency `txId`; lịch sử giao
  dịch 200 mục; rate-limit chung của `socialLocked` áp dụng như cũ.

## Giới hạn đã biết (nói thẳng)

- Trang bị instance chưa tặng/giao dịch trực tiếp qua ix (ix chỉ chuyển
  đồ chồng theo `itemId`); `invGift` trả `instance_not_transferable`.
  Muốn chuyển instance cần mở rộng ixTrade nhận `uid` — vòng tích hợp.
- Mua xe/nội thất đặt trong nhà vẫn qua `veh*`/`hou*`; catalog inv hiện
  xe/nội thất để xem/so sánh, `invBuy` xe trả `use_veh_action`.
- Chưa nối dispatch nên trên Railway hiện tại `inv*` trả
  `unknown_action`; UI báo rõ, không giả lập. Chưa kiểm điện thoại thật/
  FPS khi đông người — probe sau tích hợp: mặc/nâng/bán/khóa/chuyển kho
  2 client khớp số, screenshot inventory/info/trang bị 390px, FPS phố đông.
