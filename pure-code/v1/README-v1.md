# Galacean — Hồi Ức Thiên Tuyệt Mini (Pure Code)

Demo game 3D nhỏ viết **thuần code TypeScript bằng Galacean Engine 1.6.14**,
kèm cách dùng **Galacean Editor** để thay scene. Không đẩy GitHub, không cần
máy tính để chơi thử — mở trên trình duyệt điện thoại là chơi được.

## 1. Chơi thử trên điện thoại (không cài gì)

Mở file `index.html` qua link artifact / Pages. Không cần build, không cần
localhost, không cần terminal. Game tự tải Galacean 1.6.14 từ jsDelivr qua
importmap trong `index.html`.

- **Di chuyển:** kéo joystick góc trái dưới (cảm ứng) hoặc WASD / phím mũi tên.
- **Chém:** nút CHÉM góc phải dưới, hoặc phím J / Space.
- **Nhảy:** nút NHẢY, hoặc phím K.
- **Mục tiêu:** 3 con quái đỏ, mỗi con 2 hit. Hạ 1 con = +1 điểm, quái hồi sinh
  sau 3 giây ở chỗ khác.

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

## 4. Online (móc WebSocket — Galacean KHÔNG có multiplayer sẵn)

Galacean không có netcode / server / lobby tích hợp (đã kiểm trong repo
`galacean/engine` v1.6.14: không có module networking). Phần online ở đây là
móc tự viết, **không bao giờ chặn gameplay**:

- Không có `?ws=`: HUD hiện `Offline — chơi đơn`, chơi bình thường.
- Có `?ws=wss://dia-chi-server-cua-ban`: game nối WebSocket, hiện `Online`,
  gửi vị trí `{type:"move", x, z, yaw}` tối đa 10 lần/giây. Server gửi lại
  vị trí người khác dạng `{type:"move", id, x, z}` thì hiện bóng xanh (ghost).
  Message lạ / server sập -> bỏ qua, game vẫn chạy offline.
- Ví dụ: `index.html?ws=wss://example.com/game`

Muốn làm MMORPG thật thì server phải tự viết (Go + WebSocket + PostgreSQL,
giống server Cửu Long / Hồi Ức Thiên Tuyệt hiện có): tick, đồng bộ snapshot,
lưu nhân vật. Galacean chỉ thay Three.js ở phía client.

## 5. Giới hạn thật (nói trước)

- Game là demo mini procedural (đất, trúc, đá, hiệp khách ghép từ hình khối),
  không phải đồ họa / map / nhân vật thật của Hồi Ức Thiên Tuyệt.
- Không có multiplayer sẵn; móc `?ws=` chỉ là demo đồng bộ vị trí.
- Scene Editor `.galacean` cần export đúng từ Editor 1.6.x; file từ bản
  Editor quá cũ/mới có thể nạp lỗi (game sẽ báo lỗi và fallback).
- Hiệu năng trên điện thoại thật chưa kiểm — mới chỉ kiểm trên Chromium
  headless của máy kiểm thử (xem `shots/`).

## Cấu trúc file

```
index.html                  Trang chơi thử (không cần build)
src/main.ts                 Source TypeScript chính
src/main.js                 JS đã biên dịch, index.html nạp file này
src/load-editor-scene.ts    Nạp scene .galacean của Editor (+ bản .js)
package.json / tsconfig.json
scenes/                     Chép file .galacean export từ Editor vào đây
shots/                      Ảnh chụp kiểm thử (desktop + mobile 390px)
```

Galacean Engine: MIT, Ant Group. `npm install @galacean/engine` (1.6.14).
