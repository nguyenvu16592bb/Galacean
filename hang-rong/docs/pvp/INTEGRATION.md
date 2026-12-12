# PvP Pro — Hướng dẫn tích hợp (điểm nối tối thiểu, cần phê duyệt)

Ràng buộc phase PvP: **chỉ thêm file mới, không sửa file cũ**. Module đã
hoàn chỉnh dạng file mới + go test trực tiếp. Để PvP chạy thật trên cùng
server 8084 cần phê duyệt 5 điểm nối sau ở file cũ (mỗi điểm vài dòng):

1. `server-go/main.go` (mux): thêm
   `mux.HandleFunc("/pvp/", h.handlePvPHTTP)`
2. `server-go/social.go` (dispatch): thêm case cho action tiền tố `pvp`
   gọi `h.socialPvP(p, msg, now)`; thêm các action PvP vào
   `readOnlyActions` (thưởng tự markDirty trong finish).
3. `server-go/main.go` (tickLoop): gọi `h.pvpTickLocked(now)` cạnh
   `arenaTickLocked`, gửi pushes ngoài khóa như arena.
4. `server-go/main.go` (disconnect defer): gọi
   `h.pvpDisconnectLocked(p, time.Now())` cạnh street/arena disconnect.
5. Static: `mapgame/pvp.html`, `pvp-admin.html`, `pvp-skills.js`,
   `pvp-core.js` là file phẳng nên allowlist hiện tại đã phục vụ — không
   cần sửa. (Nếu muốn thư mục `mapgame/pvp/` mới cần sửa allowlist.)

Lý do không tự nối bằng `init()`: `main()` tạo `http.NewServeMux()` cục bộ,
dispatch social là switch cố định, tick/disconnect nằm trong vòng đời cũ —
file mới không có registry nào để đăng ký vào. Hack qua kênh chat/feed sẽ
không đạt server-authoritative nên không làm.

Sau khi nối, kiểm chứng một server:
```bash
cd server-go && go build -o ../.host/hangrong-server .
HOST=127.0.0.1 PORT=8084 STATIC_DIR=.. DATA_FILE=../.host/hangrong-data.json \
  PVP_DATA_FILE=../.host/hangrong-pvp.json ../.host/hangrong-server
curl localhost:8084/health
curl localhost:8084/pvp/skills
curl localhost:8084/mapgame/pvp.html
node ../tests/probe-pvp.mjs http://127.0.0.1:8084
```
