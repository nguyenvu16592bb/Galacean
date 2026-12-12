# Đưa server Ông Chủ Chợ Lớn lên Railway (làm trên điện thoại)

Server Go + game chạy chung 1 cổng: mở link Railway là chơi online luôn,
WebSocket tự nối cùng địa chỉ (wss same-origin), không cần cấu hình thêm.

## Các bước bấm

1. Vào **railway.com** → **Login** → đăng nhập bằng **GitHub**
   (tài khoản `nguyenvu16592bb`, cấp quyền đọc repo `Galacean`).
2. **New Project** → **Deploy from GitHub repo** → chọn repo **Galacean**.
3. Mở service vừa tạo → **Settings** → **Root Directory** → nhập `hang-rong`
   → lưu. Railway tự nhận `Dockerfile` + `railway.json` trong thư mục đó.
4. **Settings → Volumes → Add Volume** → Mount Path nhập `/data`
   (nơi lưu dữ liệu nhân vật/tiền/kho; không có volume là mất dữ liệu khi
   server khởi động lại).
5. **Settings → Networking → Generate Domain** → Railway cấp link dạng
   `https://<tên>.up.railway.app`.
6. Mở link đó trên điện thoại → vào game online ngay. Gửi link cho bạn bè
   là chơi chung server. Kiểm tra nhanh: mở `https://<tên>.up.railway.app/health`
   thấy `{"ok":true,...}` là server sống.

Mỗi lần code mới đẩy lên GitHub, Railway tự build + deploy lại.

## Lưu ý gói miễn phí

- Gói Free có credit dùng thử rồi hạn mức nhỏ mỗi tháng; server nhỏ này
  chạy nhẹ, nhưng hết credit thì service dừng tới tháng sau hoặc phải nâng gói.
- Service có thể **ngủ khi không ai vào** (tùy cài đặt Serverless/App Sleeping
  trong Settings — muốn luôn thức thì tắt mục này, sẽ tốn credit nhanh hơn).
  Người đầu tiên vào sau khi ngủ chờ vài giây tới ~1 phút.
- Volume gói Free khoảng **0,5 GB** — đủ cho file dữ liệu JSON của game.
- **Không** nhập mật khẩu/token/secret vào repo hay file cấu hình;
  biến môi trường nhạy cảm (nếu sau này có) chỉ đặt trong Railway → Variables.
- Biến đã đặt sẵn trong Dockerfile: `HOST=0.0.0.0`, `STATIC_DIR=/app`,
  các file dữ liệu trong `/data`. Railway tự cấp `PORT`, không cần đặt tay.
