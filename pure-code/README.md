# Galacean — Hồi Ức Thiên Tuyệt Mini (Pure Code) — v2

Demo game 3D nhỏ viết **thuần code TypeScript bằng Galacean Engine 1.6.14**,
kèm cách dùng **Galacean Editor** để thay scene. Không đẩy GitHub, không cần
máy tính để chơi thử — mở trên trình duyệt điện thoại là chơi được.

**v2 (hiện tại):** nâng cấp theo hướng Three.js — PBR, bóng đổ mềm, IBL,
tone-mapping ACES, đất/trúc/đá có texture, trời gradient + núi xa, camera
orbit, thanh HP quái, boss cáo GLB thật. Bản v1 (cơ bản) giữ nguyên trong
thư mục `v1/` để so sánh.

## 1. Chơi thử trên điện thoại (không cài gì)

Mở file `index.html` qua link artifact / Pages. Không cần build, không cần
localhost, không cần terminal. Engine Galacean 1.6.14 đã **vendor sẵn trong
`vendor/`** (CDN jsDelivr ESM không tải được trong trình duyệt kiểm thử nên
đã đưa engine vào hẳn trong project — chơi offline vẫn được, chỉ cần file).

- **Di chuyển:** kéo joystick góc trái dưới (cảm ứng) hoặc WASD / phím mũi tên.
- **Xoay camera:** kéo chuột / vuốt ở nửa phải màn hình (kiểu OrbitControls).
- **Chém:** nút CHÉM góc phải dưới, hoặc phím J / Space.
- **Nhảy:** nút NHẢY, hoặc phím K.
- **Mục tiêu:** 3 con quái đỏ (mỗi con 2 hit, +1 điểm, hồi sinh sau 3 giây)
  và **boss cáo Fox** (GLB thật, 4 HP, +3 điểm, thanh HP vàng).

## 2. Chạy kiểu pure-code (cần máy tính / Node.js)

```bash
npm install
npm run build   # tsc: biên dịch src/*.ts -> dist/, rồi chép vào src/*.js
```

- `src/main.ts` là source chính (tiếng Việt comment). `src/main.js` là bản
  JavaScript do `tsc` sinh ra, `index.html` nạp chính file này.
- Muốn chạy dev server trên PC: `npm run dev` (vite) hoặc `npm run serve`.

## 3. Dùng thêm Galacean Editor

Editor chính thức: **https://galacean.antgroup.com/editor**
(Không cần tải, mở trên trình duyệt là dùng.)

1. Mở Editor, đăng nhập, tạo project mới.
2. Import model vào Asset Panel: Editor nhận trực tiếp `.glb`, `.fbx`, `.hdr`
   và nhiều loại material.
3. Dựng scene: đặt đất, nhân vật, đèn. **Đặt tên entity nhân vật chính là
   `Player`** để game tự gắn bộ điều khiển vào (di chuyển / chém / nhảy /
   camera theo sau). Nếu scene không có `Player`, game tự tạo hiệp khách
   procedural.
4. Export project -> lấy file scene `.galacean`, chép vào thư mục `scenes/`,
   ví dụ `scenes/bang-nguyen.galacean`.
5. Mở: `index.html?scene=scenes/bang-nguyen.galacean`
   - Nạp được: game dùng scene Editor, giữ nguyên camera / ánh sáng của bạn
     nếu có, tự thêm player / địch / camera nếu thiếu.
   - Nạp lỗi (sai đường dẫn, file hỏng): HUD hiện lỗi đỏ, game tự fallback
     về scene procedural mặc định — vẫn chơi được.

Logic nạp scene nằm ở `src/load-editor-scene.ts`:
`engine.sceneManager.loadScene(url)` rồi fallback
`engine.resourceManager.load({ url, type: AssetType.Scene })`.

## 4. Online — server Go (`server-go/`, đã có server thật)

Galacean không có netcode / server / lobby tích hợp (đã kiểm trong repo
`galacean/engine` v1.6.14: không có module networking). Server online ở đây
là **Go thuần, chỉ dùng stdlib** (xem `server-go/README.md`), đã kiểm 2
client thật đồng bộ vị trí (xem `server-go/TEST-REPORT.md`).

```bash
cd server-go
go run .                    # port mặc định 8083 (đổi bằng PORT=...)
# hoặc: go build -o galacean-server . && ./galacean-server
```

Mở game nối server:

```
index.html?ws=ws://localhost:8083/ws
```

- Không có `?ws=`: HUD hiện `Offline — chơi đơn`, chơi bình thường.
- Có `?ws=`: HUD hiện `Online`, gửi vị trí `{type:"move", x, z, yaw}`
  tối đa 10 lần/giây; người khác hiện thành **bóng xanh** (ghost).
  Server gửi `welcome` (cấp id) + `snapshot` 1 lần/giây, broadcast
  `move` / `attack` / `chat` / `leave`. Client gửi chém thì người khác
  thấy bóng nhấp to; chat người khác hiện 1 dòng trên HUD.
- Server chết / sai địa chỉ: game vẫn boot, HUD chuyển sang Offline
  (watchdog 5 giây), chơi đơn bình thường.
- Server có anti-cheat rút gọn theo mẫu Cửu Long: kẹp biên map -30..30 m,
  kẹp tốc độ tối đa 8 m/s (+1 m dung sai), bỏ JSON hỏng / NaN / type lạ,
  chống spam move (30/s) và chat (5 tin/10s, 100 ký tự).
- **Giới hạn v1:** state chỉ trong bộ nhớ, không auth, không database
  (PostgreSQL để vòng sau); chạy localhost — muốn chơi từ điện thoại
  thật cần host công khai hoặc tunnel (vòng này KHÔNG mở tunnel); server
  chỉ đồng bộ vị trí/chém/chat, quái/boss vẫn là logic local từng client.

**Vì sao Go, không phải raylib làm server:** raylib là engine client 3D
(render/input/audio), không có stack server/networking — viết server
socket C bằng raylib khó hơn mà không lợi gì.

## 5. v2 có gì mới so với v1 (điểm đã đạt chuẩn Three.js)

- **Ánh sáng/bóng:** DirectLight + AmbientLight, bóng mềm SoftHigh, độ phân
  giải High, `PBRMaterial` cho đất/người/quái/đá (roughness/metallic hợp lý,
  kim loại = 0 cho đồ không phải kim loại).
- **Môi trường:** trời gradient thật (`BackgroundMode.Sky` +
  `SkyProceduralMaterial`), sương mù nhẹ Linear 30–75 m, đất có texture cỏ
  procedural (canvas, repeat 10×10), trúc 3 biến thể màu + texture thân,
  đá có texture noise, 6 núi xa + 4 đá lớn làm nền.
- **Nhân vật:** hiệp khách primitive cải tỉ lệ, idle thở (bob nhẹ), đi thì
  nghiêng người + vung tay chân procedural, chém có vệt kiếm (đĩa sáng +
  vòng torus nở ra), bóng dưới chân.
- **Boss thật:** `assets/Fox.glb` (mẫu Khronos glTF-Sample-Models) nạp qua
  GLTFLoader, chạy clip `Run`, 4 HP. Nếu nạp lỗi thì tự dùng boss dummy đỏ.
- **Camera:** follow mượt (lerp), lùi ra xa hơn v1, FOV 55, spawn ở đất trống,
  kéo chuột/touch nửa phải để xoay quanh nhân vật.
- **HUD:** chữ có outline (`text-shadow`) đọc được trên nền sáng, thanh HP
  nổi trên đầu quái (đỏ) và boss (vàng), điểm số, FPS thật, trạng thái
  Online/Offline.

## 6. Ba lỗi đã sửa trong v2 (ghi lại để khỏi tái phạm)

1. **Đất thành tường dọc (v1+v2):** `PrimitiveMesh.createPlane()` của
   Galacean đã nằm ngang sẵn (mặt XZ, pháp tuyến +Y), khác
   `PlaneGeometry` của Three.js (mặt XY). Xoay `-90° X` theo thói quen
   Three.js làm đất thành bức tường chắn hết khung hình, che mất trời.
   Sửa: bỏ luôn `setRotation(-90, 0, 0)` ở đất.
2. **Đất/trúc/đá đen kịt ở xa:** `setImageSource(canvas)` chỉ nạp mip 0;
   không gọi `generateMipmaps()` thì các mip dưới đen thui, mặt xa (minify)
   lấy mip đen → dải đen. Sửa: gọi `tex.generateMipmaps()` sau
   `setImageSource` trong `canvasTexture()`.
3. **Boss cáo vô hình:** `Fox.glb` viết theo đơn vị cm (mesh dài ~155 đơn
   vị ≈ 1,55 m). Scale 1.6 ra con cáo dài 248 m, xương văng tới ~100 m.
   Sửa: scale `0.01` → cáo dài 1,55 m, cao 0,79 m; thanh HP boss hạ từ
   2,6 m xuống 1,3 m.

## 7. Giới hạn thật (nói trước)

- Game là demo mini procedural (đất, trúc, đá, hiệp khách ghép từ hình khối),
  không phải đồ họa / map / nhân vật thật của Hồi Ức Thiên Tuyệt.
- Không có multiplayer sẵn; móc `?ws=` chỉ là demo đồng bộ vị trí.
- IBL chỉ là cubemap procedural tự vẽ (6 mặt gradient), không phải file HDR
  thật; ACES qua PostProcess (bật trong try/catch, lỗi thì game vẫn chạy).
- Boss cáo là model mẫu của Khronos (con cáo, không phải nhân vật võ hiệp);
  thanh HP boss đặt trên gốc entity nên lệch nhẹ so với tâm thân cáo.
- Núi xa là hình nón trơn, bị sương làm trắng nhiều (hợp tuyết nhưng hơi
  chói); đá BossCamp vẫn là hộp.
- FPS hiện 2–3 trên Chromium headless là do SwiftShader (render bằng CPU),
  không phải tốc độ trên điện thoại thật — cần kiểm trên TECNO SPARK 20.
- Scene Editor `.galacean` cần export đúng từ Editor 1.6.x; file từ bản
  Editor quá cũ/mới có thể nạp lỗi (game sẽ báo lỗi và fallback).
- Hiệu năng trên điện thoại thật chưa kiểm — mới chỉ kiểm trên Chromium
  headless của máy kiểm thử (xem `shots/`).

## Cấu trúc file

```
index.html                  Trang chơi thử (không cần build)
src/main.ts                 Source TypeScript chính (v2)
src/main.js                 JS đã biên dịch, index.html nạp file này
src/load-editor-scene.ts    Nạp scene .galacean của Editor (+ bản .js)
package.json / tsconfig.json
vendor/                     Engine Galacean 1.6.14 (npm, đưa vào local)
assets/Fox.glb              Boss cáo mẫu Khronos (162.852 B)
scenes/                     Chép file .galacean export từ Editor vào đây
shots/                      Ảnh chụp kiểm thử v2 (desktop + mobile 390px)
v1/                         Bản v1 cơ bản (lưu trữ để so sánh)
```

Galacean Engine: MIT, Ant Group. `npm install @galacean/engine` (1.6.14).
