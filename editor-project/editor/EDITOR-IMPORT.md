# Đưa scene vào Galacean Editor — Hướng dẫn từng bước

> **Nói trước giới hạn thật:** Galacean Editor là **cloud editor** — không có
> format thư mục local nào để "mở thư mục này trong Editor" như mở project
> Unity/Godot. File scene `.galacean` **chỉ được tạo ra bằng Export từ Editor**,
> không tự viết tay được. Thư mục này KHÔNG chứa file `.galacean` giả.
>
> **Đăng nhập Editor hiện đang bị chặn (đã kiểm 2026-12-12):** mở
> `/editor` bị đẩy về `/editor/signin`; đăng nhập chỉ có mã email 6 ký tự
> (chữ+số), Alipay, WeChat — không mật khẩu/Google/GitHub; thử mã email 3 lần
> đều lỗi (lần 1 sai mã, lần 2–3 server error) và user đã quyết dừng đăng nhập.
> **Đừng thử đăng nhập lại khi chưa có cách khác.** Editor gần như chắc chắn
> chỉ dùng được trên desktop, không có bằng chứng dùng được ở 390px.
>
> **Xuất file cũng chưa xác minh:** tài liệu công khai chỉ liệt kê xuất H5 +
> WeChat mini-program (trang chính ghi thêm Alipay, chưa xác minh), không thấy
> mục xuất file `.galacean` rời. Nghĩa là bước 6 dưới đây là **chưa chắc chắn**
> — nếu Editor của bạn export ra được file scene thì chép vào `scenes/` và
> dùng `?scene=...`; nếu không, bản chạy trình duyệt vẫn chơi tốt bằng scene
> procedural, và script Editor vẫn dùng được khi đăng nhập được trở lại.

## Bước 1 — Mở Editor (⚠️ ĐANG BỊ CHẶN ĐĂNG NHẬP — xem đầu file)

1. Mở trình duyệt (máy tính — Editor gần như chắc chắn không dùng được
   trên điện thoại 390px):
   **https://galacean.antgroup.com/editor**
2. Đăng nhập: chỉ có mã email 6 ký tự, Alipay, WeChat. **Đã thử 3 lần
   2026-12-12 đều lỗi, user đã quyết dừng — đừng thử lại khi chưa có cách khác.**
   Các bước 2–6 dưới đây chỉ làm được khi đăng nhập được trở lại.

## Bước 2 — Import asset

1. Mở panel **Assets** (thường ở dưới hoặc bên trái).
2. Kéo file `assets/Fox.glb` trong thư mục này vào Assets Panel.
   Editor nhận trực tiếp `.glb`, `.fbx`, `.hdr` và nhiều loại material.
3. (Tùy chọn) Import thêm model nhân vật/quái của bạn thay cho cáo mẫu.

## Bước 3 — Dựng scene theo manifest

Mở file `editor/scene-manifest.json` và dựng đúng hierarchy trong panel
**Hierarchy** (kéo-thả entity, đặt tên đúng như manifest — tên rất quan
trọng, game tìm entity bằng tên):

| Entity | Ghi chú |
|---|---|
| `SunLight` | DirectLight, màu (1.2, 1.15, 1.05), xoay (-50, -30, 0), bóng SoftHigh |
| `World` → `Ground` | Plane 60×60, texture cỏ (xem `src/engine/Textures.ts`) — **KHÔNG xoay -90° X**, Galacean plane đã nằm ngang sẵn |
| `World` → `Bamboo0..11` | Trụ tròn cao 5–7.5 m, vòng tròn r 8–14 m |
| `World` → `Stone0..5` | Hộp đá, r 5–14 m, tránh khu spawn |
| `World` → `Mountain0..5` | Nón lớn r 44–54 m làm nền |
| `World` → `BigRock0..3` | Đá lớn r 19–23 m |
| `Actors` → `Player` | Hiệp khách (xem manifest chi tiết tay/chân/nón/kiếm) — **tên phải đúng "Player"** |
| `Enemy0` | Đứng ở (2, 0, 5) — ngay trước mặt player |
| `Enemy1`, `Enemy2` | Vị trí ngẫu nhiên r 4–12 m |
| `FoxBoss` | Entity **rỗng** — script tự nạp Fox.glb |
| `MainCamera` | Camera, FOV 55 — CameraFollow tự tính vị trí, không cần đặt tay |

**Trời + sương + IBL:** game tự bật khi chạy code thuần (`WorldBuilder.setupEnvironment`).
Trong Editor, bạn có thể tự set Background = Sky + Fog Linear 30–75 m cho giống.

## Bước 4 — Gắn script

1. Trong thư mục này, kéo từng file `src/scripts/*.ts` vào **Assets Panel**
   (Editor nhận file script TypeScript).
2. Kéo script từ Assets Panel thả vào entity tương ứng (xem
   `editor/scripts-manifest.json`):

| Script | Gắn vào | Chỉnh trong Inspector |
|---|---|---|
| `PlayerController` | `Player` | Tốc độ 5.5, lực nhảy 7.5, tầm chém 2.6, hồi chém 0.45, sát thương 1 |
| `SlashEffect` | `Player` (cùng entity) | Không có trường chỉnh — tự quản lý vòng chém |
| `CameraFollow` | `MainCamera` | Khoảng cách 10, cao điểm nhìn 1.7, FOV 55, độ mượt 10 |
| `EnemyController` | `Enemy0/1/2` | Máu 2, tốc độ 0.9, bán kính 12, hồi sinh 3s, Là boss = tắt |
| `EnemyController` | `BossDummy` (nếu có) | Máu 4, Là boss = **bật** |
| `FoxBossController` | `FoxBoss` | Máu 4, Scale GLB **0.01** (Fox.glb tính bằng cm — đừng để 1), đường dẫn `assets/Fox.glb` |

3. **Lưu ý:** các file trong `src/engine/`, `src/input/`, `src/net/`,
   `src/ui/`, `src/editor/` là module thường — **KHÔNG** kéo vào Editor,
   chúng chỉ dùng khi chạy code thuần. Trong Editor, mỗi script phải tự lo
   logic của nó (xem ghi chú trong từng file script).

## Bước 5 — Chạy thử trong Editor

Bấm nút **Play/Preview** trong Editor. Kiểm tra:
- Player đi được (WASD trên PC / joystick trong preview mobile).
- Quái lang thang, chém trúng trừ máu, chết hồi sinh sau 3s.
- Cáo xuất hiện, chạy clip Run, thanh HP vàng trên đầu.

Nếu cáo không hiện: kiểm tra `foxScale` = 0.01 và file Fox.glb đã import
chưa. Nếu script báo lỗi: kiểm tra đã gắn đủ `PlayerController` +
`SlashEffect` vào `Player` chưa.

## Bước 6 — Export scene `.galacean` và dùng lại trong bản trình duyệt
(⚠️ CHƯA XÁC MINH — xem đầu file)

1. Trong Editor: **Export / Export Project**. Theo tài liệu công khai, Editor
   xuất H5 + WeChat mini-program — **chưa thấy mục xuất file `.galacean`
   rời**, nên không chắc bước này cho ra file scene. Nếu export cho ra file
   scene (ví dụ `bang-nguyen.galacean`) thì làm tiếp bước 2; nếu không, dừng
   ở đây — bản trình duyệt vẫn chơi tốt bằng scene procedural.
2. Chép file đó vào thư mục `scenes/` của project này.
3. Mở bản chạy trình duyệt với tham số scene:
   ```
   index.html?scene=scenes/bang-nguyen.galacean
   ```
4. Game sẽ dùng scene Editor của bạn (giữ camera/ánh sáng của bạn nếu có),
   tự thêm player/địch/camera nếu thiếu. Nạp lỗi → HUD hiện lỗi đỏ và game
   fallback về scene procedural — vẫn chơi được.

## Bước 7 — Online (server Go, tùy chọn)

Server Go có sẵn ở `../galacean-pure-code/server-go/` (port 8083):

```bash
cd ../galacean-pure-code/server-go && go run .
```

Mở game với:

```
index.html?ws=ws://localhost:8083/ws
```

Không có `?ws=` thì chơi đơn. Muốn chơi từ điện thoại thật cần host công
khai hoặc tunnel (chưa có trong vòng này).
