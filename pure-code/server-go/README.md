# Galacean Online Server (Go)

Server online cho demo Galacean `galacean-pure-code` — **Go thuần, chỉ dùng
stdlib, không cần mạng để build** (`go build` chạy offline, không có
dependency ngoài).

## Chạy

```bash
cd server-go
go run .                    # port mặc định 8083
PORT=8084 go run .          # đổi port
# hoặc build 1 lần rồi chạy binary:
go build -o galacean-server .
./galacean-server
```

Mở game nối server (mở `index.html` qua static server / Pages, thay
`localhost` bằng địa chỉ máy chạy server):

```
index.html?ws=ws://localhost:8083/ws
```

Thử 2 người: mở 2 tab (hoặc 2 điện thoại/máy) với cùng URL `?ws=...` —
mỗi tab thấy người kia là **bóng xanh**, đi đâu bóng đi theo đó.

## Endpoint

| Endpoint | Mô tả |
|---|---|
| `GET /` | Trang trạng thái: số người chơi + vị trí + cách nối |
| `GET /health` | `{"ok":true,"players":N,"uptime_seconds":...}` |
| `GET /ws` | WebSocket game |

## Giao thức (JSON qua WebSocket)

Client gửi (tối đa 10 lần/giây, game tự giới hạn):

```json
{"type":"move","x":1.23,"z":4.56,"yaw":0.5}
{"type":"attack"}
{"type":"chat","text":"xin chào"}
```

Server gửi:

```json
{"type":"welcome","id":"p-xxxxxxxx"}            // id của mình, ngay khi nối
{"type":"snapshot","players":[{"id":"...","x":0,"z":0,"yaw":0}]}  // toàn bộ người chơi, 1 lần/giây + ngay khi nối
{"type":"move","id":"...","x":1.23,"z":4.56,"yaw":0.5}  // người khác di chuyển (không gửi lại cho chính người đó)
{"type":"attack","id":"..."}                    // người khác chém
{"type":"chat","id":"...","text":"..."}         // chat người khác
{"type":"leave","id":"..."}                     // người chơi rời phòng
```

## Anti-cheat (rút gọn từ server Cửu Long)

- **Kẹp biên map:** x/z ngoài -30..30 m thì kẹp về biên (không tin client).
- **Kẹp tốc độ:** tối đa 8 m/s + dung sai 1 m (player chạy 5,5 m/s);
  đi quá nhanh thì kẹp về điểm xa nhất hợp lệ trên hướng di chuyển, không
  kick ngay — chỉ log (lần 1, rồi mỗi 50 lần).
- **NaN/Inf:** bỏ, giữ vị trí hợp lệ cuối cùng. JSON hỏng / type lạ: bỏ qua,
  không bao giờ crash server.
- **Spam:** move quá 30 gói/giây/người thì bỏ gói thừa; chat tối đa 5 tin /
  10 giây / người, mỗi tin 100 ký tự.

## File

- `main.go` — chạy server, snapshot định kỳ 1s, cấu hình PORT.
- `server.go` — handler `/`, `/health`, `/ws`, vòng ghi + ping 30s.
- `hub.go` — phòng chơi (map người chơi), validate move, broadcast, chat.
- `ws.go` — WebSocket RFC 6455 bằng stdlib (hijack + frame text/ping/pong).
- `go.mod` — module `galacean-server`, go 1.23, **0 dependency**.

## Vì sao dùng Go, không dùng raylib làm server?

Raylib là **engine client 3D** (render / input / audio) — nó không có stack
server/networking nào (không có HTTP server, không có WebSocket, không có
quản lý phòng/tick). Viết server socket C bằng raylib khó hơn mà không lợi
gì. Go + WebSocket chuẩn là đúng công cụ cho việc này, giống server Cửu
Long / Hồi Ức Thiên Tuyệt hiện có (Go + WebSocket + PostgreSQL).

## Giới hạn thật (v1)

- **State chỉ trong bộ nhớ:** không auth, không database (PostgreSQL để
  vòng sau) — tắt server là mất hết người chơi.
- **Chạy localhost:** muốn chơi từ điện thoại thật cần host công khai hoặc
  tunnel (giống Cửu Long) — vòng này KHÔNG mở tunnel.
- **Chỉ đồng bộ vị trí/chém/chat:** không có sát thương, HP, quái, vật phẩm
  phía server — quái/boss vẫn là logic local của từng client.
