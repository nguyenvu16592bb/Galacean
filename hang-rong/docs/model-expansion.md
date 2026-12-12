# Mở rộng model nhân vật/xe + map nhà-xe (2026-12-12)

Vòng user yêu cầu ~23:14. Giai đoạn 1 tạo module riêng trong lúc đội perf
sửa lag; sau khi perf xong local (~23:23, chưa đẩy) đã tích hợp vào
`src/main.ts`/`index.html`/`mapgame/*` giữ nguyên LOD/quality scaler/
interpolation/NPC slot 0,75m/chat ẩn của perf. **Chưa push** — điều phối
đẩy gộp perf + model rồi kiểm Railway.

## Giới hạn thật (ghi rõ)

- Chỉ có **2 model GLB thật**: nhân vật nam chính
  (`assets/models/hangrongnhanvatchinhnam_anim.glb`, Idle/Walk/Run/Dead/
  AttackCombo) và phân khối lớn + người lái
  (`assets/models/nhanvatlaixemay_anim.glb`, Ride/RideIdle).
- Mọi nhân vật/xe/nhà còn lại là **procedural chibi low-poly** dựng khối,
  khớp phong cách phố, dùng chung cache material/mesh theo engine.
- Biển số xe: khối biển trắng + vạch màu trên mesh, chữ biển hiện ở UI/
  viewer (không vẽ text lên mesh).
- Xe bán tải/taxi/buýt/tải giao hàng/ba gác là **traffic-only** (chạy phố/
  NPC), chưa bán cho người chơi vì server `vehicleCatalog` chưa có các id
  này. Muốn bán phải bổ sung catalog + giá/cấp phía server trước.

## Module mới

| File | Nội dung |
|---|---|
| `src/world/model-catalog.ts` | Dữ liệu thuần: 28 nhân vật (nam/nữ/trẻ/già + bán hàng/tài xế/bảo vệ/học sinh/sinh viên/công nhân/doanh nhân/văn phòng/nội trợ/shipper/đầu bếp/nông dân/công an/thợ sửa xe/y tá), 16 xe (11 bậc server + 5 traffic), 7 nhà đúng id server, outfit encode/decode/sanitize, túi NPC không lặp, traffic theo seed, chính sách LOD |
| `src/world/model-builder.ts` | Dựng procedural nhân vật (mũ/phụ kiện nghề), xe (bánh quay, biển, người lái traffic), nhà (bậc/màu/sân/nội thất lưới 12×8, mặt mở xem nội thất), `TrafficSystem`, `DriveController` (ga/lái/click đích/va chạm/chở hàng) |
| `src/world/glb-models.ts` | Nạp 2 GLB thật có % tiến trình + hủy, chuyển clip theo tốc độ, fallback procedural khi lỗi |
| `mapgame/model-viewer-core.js` | Sân xem 3D xoay/zoom cảm ứng+chuột dùng chung gara/sân nhà/chọn nhân vật |
| `mapgame/model-preview.html` | Trang xem catalog + phố 16/32 NPC kiểm LOD/FPS |
| `server-go/model_catalog.go` | Validate id/cấp mở khóa, sanitize outfit, action `charSelect`/`charState` |
| `tests/probe-model-expansion.mjs` | Probe tự dựng server: viewer, GLB, phố đông, lái xe index, presence 2 người, district/house/vehicles, mobile 390px |

## Tích hợp

- **Nhân vật**: màn tạo nhân vật có chọn model nghề/tuổi (doanh nhân Lv20,
  server `charSelect` validate); outfit lưu trong save (`store.s.outfit`)
  + account server; presence truyền mã outfit, người chơi khác dựng đúng
  model/màu (GLB chính của người khác hiện bản procedural cùng màu để
  đông người không lag). NPC/khách rút túi model không lặp — 32 NPC có
  27 model khác nhau trước khi lặp.
- **GLB chính**: chọn `glb-nam-chinh` thì nhân vật chính dùng GLB thật
  Idle/Walk/Run theo tốc độ (Attack/Dead qua viewer/clip), lỗi tải tự
  fallback chibi.
- **Xe**: traffic phố index + 10 khu phố đa dạng 2 làn thay 5 xe máy
  giống nhau, LOD theo camera/đông người; nút **LÊN XE** trên phố index
  lái xe đang dùng từ gara (joystick/WASD/click đích, va chạm biên +
  traffic, luật đâm trừ tiền cũ, báo `vehDrive` quãng đường/chở hàng lên
  server); phân khối lớn lái bằng GLB thật Ride/RideIdle. Lái được mọi
  bậc xe đã sở hữu (đạp/Cub/Dream/số/ga/côn/phân khối lớn/ô tô), ưu tiên
  xe đang dùng trong gara; mirror local trống thì hỏi thẳng `vehState`.
  **Presence xe** (bổ sung 23:56): move gửi mã `modelId.#màu`, server
  `sanitizeVehicleCode` chỉ nhận 11 bậc mua được, người chơi khác dựng
  xe procedural đúng model/màu + ngồi lái, xuống xe gỡ xe.
- **Nhà/xe map**: trang khu phố có nhà 3 bậc (nhà mình đúng bậc/màu/sân
  nếu đã mua) + xe đậu + traffic; `house.html` thêm sân 3D xoay/zoom
  (nhà mình/hàng xóm đúng bậc/màu/nội thất), `vehicles.html` thêm
  showroom 3D xoay/zoom theo xe/màu sơn/biển.
- **Cache material/mesh theo engine** (`src/world/character.ts`): trang
  2 canvas/engine (viewer + phố) dùng chung cache cũ làm hỏng render
  (mất dải giữa model, đo thật ở preview) — nay cache theo từng engine,
  trong 1 engine vẫn dùng chung nên không mất tối ưu draw call của perf.

## Kiểm chứng

- `tsc --noEmit` 0 lỗi, `tsc` build `dist/` gồm `dist/world/model-*.js`.
- `go vet` + `go test -run TestSanitizeOutfit|...` (model_catalog_test.go).
- Probe: `node tests/probe-model-expansion.mjs` → kết quả ở
  `tests/probe-model-expansion-results.txt`, ảnh ở `shots/model-*.png`.
- FPS headless SwiftShader chỉ so tương đối (baseline perf 16/32 người
  cũng ~1,6–1,8 FPS trên cùng máy); số đo phố 32 NPC ghi trong probe log.
  Chưa kiểm điện thoại thật/Railway — chờ điều phối đẩy gộp.
