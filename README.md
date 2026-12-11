# Galacean — Hồi Ức Thiên Tuyệt Mini

Demo game võ hiệp 3D mini bằng Galacean Engine 1.6.14 (TypeScript, WebGL) + server online Go.
Repo: https://github.com/nguyenvu16592bb/Galacean

## Có gì trong repo

- **`editor-project/` — bản hiện tại (khuyến dùng).** Bản demo viết lại dạng TypeScript modular
  (20 module: config, engine, scripts, input, net, ui, editor), 5 script dạng Editor có `@inspect`,
  kèm manifest + hướng dẫn import vào Galacean Editor (`editor/EDITOR-IMPORT.md`).
  Kiểm headless 24/24 PASS: đi W, chém trừ HP + cộng điểm, nhảy, orbit, mobile 390px không tràn,
  online 2 client thấy nhau sai số 0,00 m.
- **`pure-code/` — bản demo v1 + v2 gốc.** Scene võ hiệp mini (đất, tre, đá, núi, nhân vật đội nón,
  3 quái HP 2 + boss cáo Fox HP 4, joystick + nút CHÉM/NHẢY), kèm `server-go/` — server online Go
  (stdlib-only WebSocket RFC 6455, port 8083, `/health` + `/ws`, welcome/snapshot/move/attack/chat/leave).
  Bản `v1/` là bản đầu giữ lại để đối chiếu.
- **`docs/galacean-features-changelog.md`** — toàn bộ tính năng Galacean theo changelog chính thức (v0.4–v1.6).

## Cách chơi

**Bắt buộc mở qua HTTP, không mở file `index.html` trực tiếp.**
Mở dạng `file://` sẽ kẹt ở màn "Đang tải Galacean…" vì ES module + importmap bị trình duyệt chặn.
Chạy local:

```bash
cd editor-project
npx --yes serve -l 8080 .
# rồi mở http://localhost:8080/
```

Hoặc bật GitHub Pages cho repo này (Settings → Pages → Deploy from branch `main`, thư mục `/`),
rồi mở:

- https://nguyenvu16592bb.github.io/Galacean/editor-project/
- https://nguyenvu16592bb.github.io/Galacean/pure-code/

Chơi online: chạy server Go trong `pure-code/server-go/` (`go run .`, port 8083),
rồi mở trang với `?ws=ws://localhost:8083/ws` (2 tab = 2 người chơi).
Không có `?ws=` thì chơi đơn offline. Scene từ Editor export (nếu có file `.galacean`)
thì mở với `?scene=scenes/<tên>.galacean`, lỗi sẽ fallback về scene procedural.

## Lưu ý

- **Boss cáo Fox sẽ không hiện trên Pages trong bản đẩy này.** File `assets/Fox.glb`
  không có trong repo vì công cụ đẩy snapshot của GitHub chỉ chấp nhận file text UTF-8,
  không đẩy được file nhị phân. Muốn cáo hiện lại, cần thêm `assets/Fox.glb` vào
  `editor-project/assets/` và `pure-code/assets/` bằng cách upload trực tiếp trên GitHub
  (hoặc git push từ máy có Git). Game vẫn chơi được bình thường, chỉ thiếu boss cáo.
- Ảnh chụp màn hình (`shots/*.png`) và `node_modules/` không đẩy lên repo.
- Galacean Editor là cloud editor, cần đăng nhập (email/Alipay/WeChat); đăng nhập bằng
  email đã từng lỗi server khi kiểm ngày 2026-12-12. Editor gần như chắc chắn desktop-only,
  điện thoại chỉ hợp để chơi bản đã xuất.
- Server Go chỉ lưu trạng thái trong bộ nhớ, không auth, không database.
