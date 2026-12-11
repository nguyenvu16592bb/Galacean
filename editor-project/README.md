# Galacean — Hồi Ức Thiên Tuyệt Mini (Editor Project, Modular TypeScript)

Demo game 3D nhỏ viết bằng **Galacean Engine 1.6.14**, viết lại **hoàn toàn
theo module TypeScript** từ bản v2 code thuần 1 file (`galacean-pure-code/
src/main.ts`, 1183 dòng) — giữ nguyên toàn bộ hành vi v2 — kèm **script
dạng Editor** để dùng trong Galacean Editor.

## Giới hạn thật về Editor (nói trước)

Galacean Editor là **cloud editor** — không có format thư mục local nào để
"mở thư mục này trong Editor" như mở project Unity/Godot. File scene
`.galacean` **chỉ được tạo ra bằng Export từ Editor**, không tự viết tay
được, và thư mục này **không chứa file `.galacean` giả**.

**Đăng nhập Editor hiện đang bị chặn (đã kiểm 2026-12-12):** mở `/editor`
bị đẩy về `/editor/signin`; đăng nhập chỉ có mã email 6 ký tự, Alipay,
WeChat — không mật khẩu/Google/GitHub; thử mã email 3 lần đều lỗi và user
đã quyết dừng đăng nhập. Editor gần như chắc chắn chỉ dùng được trên
desktop, không có bằng chứng dùng được ở 390px.

**Xuất file cũng chưa xác minh:** tài liệu công khai chỉ liệt kê xuất H5 +
WeChat mini-program (trang chính ghi thêm Alipay, chưa xác minh), không thấy
mục xuất file `.galacean` rời. Loader `?scene=` vẫn giữ nguyên (thử
`loadScene` rồi `ResourceManager.load` kiểu Scene, lỗi thì fallback) — nếu
export cho ra file scene thì dùng được, nếu không thì bản trình duyệt vẫn
chơi tốt bằng scene procedural.

Cái thư mục này cho bạn là:

1. **Script Editor thật** — `src/scripts/*.ts` viết đúng format Editor
   (`export default class X extends Script` + `@inspect` từ
   `@galacean/editor-decorators`, hiện trong Inspector).
2. **Manifest dựng scene** — `editor/scene-manifest.json` (hierarchy + vị trí
   đúng 1:1) và `editor/scripts-manifest.json` (script nào gắn vào entity
   nào, trường `@inspect` nào).
3. **Hướng dẫn import** — `editor/EDITOR-IMPORT.md` từng bước.
4. **Browser runner** — `index.html` chạy cùng code đó trên trình duyệt,
   và nạp được scene `.galacean` export từ Editor qua `?scene=...`.

## Chơi thử trên trình duyệt (không cài gì)

Mở `index.html` qua link Pages/artifact (không cần build, không cần
localhost). Engine Galacean 1.6.14 + editor-decorators đã **vendor sẵn
trong `vendor/`** (CDN jsDelivr ESM không tải được trong trình duyệt kiểm
thử nên đã đưa engine vào hẳn trong project).

- **Di chuyển:** kéo joystick góc trái dưới (cảm ứng) hoặc WASD / phím mũi tên.
- **Xoay camera:** kéo chuột / vuốt trên màn hình (kiểu OrbitControls).
- **Chém:** nút CHÉM góc phải dưới, hoặc phím J / Space.
- **Nhảy:** nút NHẢY, hoặc phím K.
- **Mục tiêu:** 3 con quái đỏ (mỗi con 2 hit, +1 điểm, hồi sinh sau 3 giây)
  và **boss cáo Fox** (GLB thật, 4 HP, +3 điểm, thanh HP vàng).

## Chạy kiểu pure-code (cần máy tính / Node.js)

```bash
npm install
npm run build   # tsc: biên dịch src/*.ts -> dist/, index.html nạp dist/main.js
npm run dev     # vite (chạy sau khi build)
```

## Bản đồ file — refactor từ main.ts 1 file thành module

| File | Việc gì (trước đây nằm ở đâu trong main.ts) |
|---|---|
| `src/main.ts` | **Bootstrap duy nhất:** tạo engine, nạp scene, setupGame, móc online, `engine.run()` |
| `src/config.ts` | Mọi hằng số cân bằng: tốc độ 5.5, tầm chém 2.6, HP quái 2 / boss 4, camera, sương, WS |
| `src/types.ts` | Kiểu dùng chung: `PlayerParts`, `EnemyState`, `GameState`, `NetMsg` |
| `src/engine/Game.ts` | `setupGame()` + Script `Game` (thời gian game, FPS thật, HP bar, gửi vị trí online) |
| `src/engine/GameContext.ts` | Singleton `ctx` — trạng thái game dùng chung cho mọi module |
| `src/engine/WorldBuilder.ts` | Đất/trúc/đá/núi + trời gradient + sương + đèn mặt trời + IBL |
| `src/engine/Materials.ts` | `pbrMat`, `glowMat`, `addMesh` |
| `src/engine/Textures.ts` | Texture procedural canvas (cỏ/trúc/đá/cubemap IBL) — **giữ `generateMipmaps()`** |
| `src/engine/PlayerFactory.ts` | `buildPlayer()` + `resolvePlayerParts()` (scene Editor) |
| `src/engine/EnemyFactory.ts` | `spawnEnemy()`, `spawnBossDummy()`, `createEnemyState()`, `updateEnemyState()` |
| `src/engine/utils.ts` | `randomArenaPos`, `lerpAngle`, `walkEntities` |
| `src/scripts/PlayerController.ts` | **Script Editor:** di chuyển/nhảy/chém/animation (`@inspect` 5 trường) |
| `src/scripts/CameraFollow.ts` | **Script Editor:** camera follow + orbit (`@inspect` 4 trường) |
| `src/scripts/EnemyController.ts` | **Script Editor:** địch lang thang/hồi sinh (`@inspect` 5 trường) |
| `src/scripts/FoxBossController.ts` | **Script Editor:** nạp Fox.glb, clip Run (`@inspect` 5 trường) |
| `src/scripts/SlashEffect.ts` | **Script Editor:** đĩa + vòng chém nở ra |
| `src/input/InputManager.ts` | Bàn phím + joystick + nút + kéo orbit (singleton `input`, `orbit`) |
| `src/net/OnlineHook.ts` | WebSocket client (welcome/snapshot/move/attack/chat/leave, bóng xanh) |
| `src/ui/Hud.ts` | Điểm/FPS/trạng thái/lỗi/chat/thanh HP nổi (singleton `hud`) |
| `src/editor/loadEditorScene.ts` | Nạp `.galacean` (2 cách) + `findEntityInScene` |
| `editor/EDITOR-IMPORT.md` | Hướng dẫn đưa scene vào Editor từng bước |
| `editor/scene-manifest.json` | Hierarchy + vị trí để dựng lại scene 1:1 trong Editor |
| `editor/scripts-manifest.json` | Script nào gắn vào entity nào, trường `@inspect` nào |
| `assets/Fox.glb` | Boss cáo mẫu Khronos (162.852 B) |
| `scenes/` | Chép file `.galacean` export từ Editor vào đây |
| `vendor/` | Engine Galacean 1.6.14 + editor-decorators (npm, đưa vào local) |

**Không mất hành vi nào so với bản v2** (đối chiếu ở cuối README): PBR, bóng
đổ mềm SoftHigh, IBL cubemap + ACES, texture đất/trúc/đá, trời gradient +
sương 30–75 m, cáo GLB clip Run, thở/vung tay, vệt chém, HP bar, orbit FOV
55, joystick + CHÉM/NHẢY + WASD/J/K, 3 địch HP 2 + boss HP 4, điểm, WS
`?ws=`, scene `?scene=`, chơi offline.

## Dùng trong Galacean Editor

Xem `editor/EDITOR-IMPORT.md` (tóm tắt):

1. Mở https://galacean.antgroup.com/editor → tạo project 3D. (⚠️ Đăng nhập
   đang bị chặn — xem mục "Giới hạn thật về Editor" ở trên; các bước sau chỉ
   làm được khi đăng nhập được trở lại.)
2. Import `assets/Fox.glb` vào Assets Panel.
3. Dựng scene theo `editor/scene-manifest.json` (tên entity **phải đúng**,
   nhất là `Player`).
4. Kéo `src/scripts/*.ts` vào Assets Panel, gắn vào entity theo
   `editor/scripts-manifest.json`, chỉnh số trong Inspector.
5. Play thử trong Editor → Export scene (⚠️ chưa xác minh có file
   `.galacean` rời hay không) → nếu có file thì chép vào `scenes/` →
   mở `index.html?scene=scenes/<tên>.galacean`.

## Online — server Go

Galacean không có netcode/server/lobby tích hợp (đã kiểm trong repo
`galacean/engine` v1.6.14). Server online là **Go thuần, chỉ dùng stdlib**
ở `../galacean-pure-code/server-go/` (port 8083, đã kiểm 2 client thật):

```bash
cd ../galacean-pure-code/server-go && go run .
# mở: index.html?ws=ws://localhost:8083/ws
```

- Không có `?ws=`: HUD `Offline — chơi đơn`.
- Có `?ws=`: HUD `Online`, gửi `{type:"move", x, z, yaw}` tối đa 10 lần/giây;
  người khác hiện thành **bóng xanh**. Server gửi `welcome` + `snapshot`
  1 lần/giây, broadcast `move`/`attack`/`chat`/`leave`.
- Server chết: game vẫn boot, HUD chuyển Offline sau watchdog 5s.
- **Giới hạn:** state chỉ trong bộ nhớ, không auth, không database; quái/
  boss vẫn là logic local từng client; chơi từ điện thoại thật cần host
  công khai hoặc tunnel (chưa có).

**Vì sao Go, không phải raylib làm server:** raylib là engine client 3D
(render/input/audio), không có stack server/networking.

## Ba lỗi đã sửa trong v2 (ghi lại để khỏi tái phạm — code mới vẫn giữ fix)

1. **Đất thành tường dọc:** `PrimitiveMesh.createPlane()` của Galacean đã nằm
   ngang sẵn (mặt XZ), khác `PlaneGeometry` của Three.js (mặt XY). Xoay
   `-90° X` làm đất thành bức tường chắn hết khung hình. Sửa: không xoay.
2. **Texture đen ở xa:** `setImageSource(canvas)` chỉ nạp mip 0; không gọi
   `generateMipmaps()` thì mặt xa (minify) lấy mip đen. Sửa: gọi
   `tex.generateMipmaps()` trong `canvasTexture()` (`src/engine/Textures.ts`).
3. **Boss cáo vô hình:** `Fox.glb` tính bằng cm (dài ~155 đơn vị). Scale 1.6
   ra cáo dài 248 m. Sửa: scale `0.01` → dài 1,55 m, cao 0,79 m; thanh HP
   boss ở 1,3 m (`src/scripts/FoxBossController.ts`, `CONFIG.FOX_SCALE`).

## Giới hạn thật (nói trước)

- Demo mini procedural, không phải đồ họa/map/nhân vật thật của Hồi Ức Thiên Tuyệt.
- IBL chỉ là cubemap procedural tự vẽ, không phải file HDR thật.
- Boss cáo là model mẫu Khronos, không phải nhân vật võ hiệp.
- Núi xa là hình nón trơn, bị sương làm trắng nhiều.
- FPS 2–3 trên Chromium headless là do SwiftShader (render bằng CPU),
  không phải tốc độ trên điện thoại thật — cần kiểm trên TECNO SPARK 20.
- Scene Editor `.galacean` cần export đúng từ Editor 1.6.x; file từ bản
  Editor quá cũ/mới có thể nạp lỗi (game báo lỗi và fallback).
- Bản cũ vẫn nguyên vẹn ở `../galacean-pure-code/` (không ghi đè).

## Đối chiếu refactor (v2 → modular, không mất gì)

| Hành vi v2 | Ở đâu trong code mới | Kiểm |
|---|---|---|
| PBR + bóng SoftHigh + IBL + ACES | `WorldBuilder.setupLights`, `Materials.pbrMat`, `Game.setupGame` (PostProcess) | xem `shots/` |
| Texture cỏ/trúc/đá + generateMipmaps | `Textures.ts` | đất sáng đều tới chân trời |
| Trời gradient + sương 30–75 m | `WorldBuilder.setupProceduralSky` | ảnh desktop |
| Cáo GLB Run, scale 0.01, 4 HP | `FoxBossController.ts` | ảnh fox-boss |
| Thở/vung tay, vệt chém | `PlayerController.ts`, `SlashEffect.ts` | chém thấy vòng sáng |
| HP bar nổi, điểm, FPS thật | `Hud.ts`, `Game.ts` | HP 2→1→0, điểm +1 |
| Orbit FOV 55, joystick, CHÉM/NHẢY | `CameraFollow.ts`, `InputManager.ts` | yaw 0→0,5 khi kéo |
| 3 địch HP 2 + boss, hồi sinh 3s | `EnemyFactory.ts`, `EnemyController.ts` | địch hồi sinh |
| WS welcome/snapshot/move/attack/chat/leave | `OnlineHook.ts` | 2 client thấy nhau |
| `?scene=` fallback + lỗi đỏ | `editor/loadEditorScene.ts`, `main.ts` | scene sai → fallback |
| Offline khi không có `?ws=` | `main.ts`, `OnlineHook.ts` (watchdog 5s) | HUD Offline |

Galacean Engine: MIT, Ant Group. `npm install @galacean/engine` (1.6.14),
`npm install @galacean/editor-decorators` (0.1.1).
