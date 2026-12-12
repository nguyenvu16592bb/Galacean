# Hàng Rong Zing Me — server Go

Server online cho game Hàng Rong Zing Me (Galacean TS). Go stdlib-only
(không module ngoài), WebSocket RFC 6455 tự viết (`ws.go`).

## Chạy

```bash
cd server-go
go run .                 # hoặc: go build -o hangrong-server . && ./hangrong-server
```

Mặc định bind `127.0.0.1:8084`. Đổi bằng biến môi trường:

| Env | Mặc định | Ý nghĩa |
|---|---|---|
| `HOST` | `127.0.0.1` | địa chỉ bind |
| `PORT` | `8084` | cổng |
| `DATA_FILE` | `./hangrong-data.json` | file snapshot tài khoản |

Endpoint: `GET /` (số người online), `GET /health`
(`{"ok":true,"players":N,"uptime_seconds":...}`, CORS `*`),
`GET /ws` (WebSocket).

## Tài khoản + persistence

Client tự sinh `token` (8–64 ký tự) lưu local và gửi trong `hello`.
Server chỉ giữ **hash SHA-256** của token, không lưu token thô.
Account mới: `cash=500000`, kho rỗng, `level=1`, `reputation=0`.
Snapshot JSON ghi ra `DATA_FILE` (debounce ~1s sau thay đổi + khi
shutdown SIGINT/SIGTERM, ghi nguyên tử qua file tạm + rename);
khởi động nạp lại nên restart còn dữ liệu. Token thiếu/không hợp lệ
→ account tạm 1 phiên, không ghi file. File dữ liệu đã có trong
`.gitignore`, không commit.

## Giao thức JSON

Client → Server:

```jsonc
{"type":"hello","name":"...","char":0,"token":"..."}   // char 0..2, name cắt 20 ký tự, rỗng -> "Người bán"
{"type":"move","x":1.2,"z":0.5,"yaw":1.57,"spread":true}
{"type":"chat","text":"..."}                            // cắt 200 ký tự, tối đa 5 tin/5s/client
{"type":"tx","txId":"...","kind":"buy|sell|gift|spend|earn","itemId":"kem-chuoi","qty":1,"amount":7000}
{"type":"ping"}
```

Server → Client:

```jsonc
{"type":"welcome","id":"p1","players":[...],"police":{"x":0,"z":2.2},
 "leaderboard":[...],"chatHistory":[{"name":"...","text":"..."}],
 "account":{"cash":500000,"inventory":{},"revenue":0,"reputation":0,"level":1}}
{"type":"snapshot","players":[{"id","name","char","x","z","yaw","spread","revenue"}],
 "police":{"x","z"},"leaderboard":[{"name","revenue"}]}   // 10 Hz, người đã hello
{"type":"chat","name":"...","text":"..."}                  // broadcast kể cả người gửi, giữ 30 tin gần nhất
{"type":"txResult","txId":"...","ok":true,"reason":"","cash":123,"inventory":{...},"revenue":456}
{"type":"pong"}
```

## Server là nguồn chân lý

- **Vị trí:** kẹp biên `x∈[-30,30]`, `z∈[-6,6]`; tốc độ tối đa
  8 m/s theo thời gian giữa 2 gói move (dt kẹp [0.01, 0.5]s; gói
  move đầu tiên sau hello đặt tự do trong biên). `yaw` chuẩn hóa
  về [-π, π].
- **Công an:** server lái, ping-pong `x∈[-28,28]` tại `z=2.2`,
  1.6 m/s, cập nhật theo tick 10 Hz, gửi trong snapshot + welcome.
- **Leaderboard:** top 10 account đang online theo `revenue` giảm dần.
- **Giao dịch `tx`** (validate phía server, không tin `amount` client;
  catalog 26 món giá nhập/bán gốc chốt trong `main.go`):
  - `txId` chống trùng: nhớ tối đa 500 txId gần nhất/account (lưu
    trong snapshot); trùng → `ok=false, reason="duplicate"`, không áp lại.
  - `buy`: chi phí = `clamp(amount, round(0.7·giáNhập·qty), round(1.4·giáNhập·qty))`;
    đủ cash mới trừ tiền + cộng kho. `qty` kẹp 1..100.
  - `sell`: kho đủ mới trừ; tiền nhận = `clamp(amount, 0, round(3·giáBán·qty))`,
    cộng cả `cash` lẫn `revenue` (leaderboard).
  - `gift`: kho đủ mới trừ, không cộng tiền.
  - `spend`: `amount` kẹp 0..5.000.000, đủ cash mới trừ.
  - `earn`: `amount` kẹp 0..200.000 cộng cash; tối đa 20 lần/phút/account.
  - Item lạ → `reason="unknown_item"`; thiếu tiền/kho →
    `insufficient_cash` / `insufficient_inventory`; vượt rate limit
    (30 tx/giây/account) → `rate_limit`.
  - Mọi tx ghi audit log trong bộ nhớ (200 gần nhất) + log stdout.
- **Giới hạn WS:** frame/message tối đa 64KB, tối đa 16 fragment,
  ping/pong + close frame chuẩn RFC 6455, read deadline 60s
  (server ping WS mỗi 20s).

## Giới hạn đã biết

- Không auth thật: ai biết token là vào được account đó (token là
  bí mật phía client). Không DB — 1 file JSON, 1 tiến trình.
- `reputation`/`level` hiện chỉ lưu + trả về, chưa có luật tăng.
- Chưa có host công khai; bind mặc định localhost.

## Test

```bash
go vet ./... && go test ./...
```

## Xã hội (social)

Client gửi `{"type":"social","action":"...", ...}`; server trả
`{"type":"socialResult","action":...,"ok":bool,"reason":"..."}` (kèm
payload riêng theo action) và push `{"type":"social","event":...}`
cho người liên quan. Rate limit 30 action/10s/client. `hello`/`move`
nhận thêm `"area"` (≤16 ký tự), snapshot `players[]` có `area`,
snapshot thêm `event` (Hội chợ phố: phút server <10 mỗi giờ,
`customerMul=1.5`, `endsInSec` = giây còn lại của sự kiện, ngoài giờ
là giây tới sự kiện kế) và `community` (`sold` bền, tăng theo tx
`sell` thành công, `target=1000`).

Action: `search{q}`, `friends`, `friendRequest{target}`,
`friendRespond{target,accept}` (friendliness +5), `friendRemove`,
`block` (xóa bạn, chặn DM/mời), `report{target,reason}`,
`guildCreate{name,color}` (500.000 cash, tên duy nhất ≤24),
`guildJoin{name}`, `guildLeave` (leader rời thì thăng officer/thành
viên đầu; hội rỗng bị xóa), `guildDonate{amount}` (level =
1+fund/2.000.000, phúc lợi giảm giá nhập `welfarePct=min(15,level*2)`
trong `guildInfo` kèm `members[{name,role,online}]` + quest
"Cả hội bán 200 món", progress = món thành viên bán qua tx sell từ
lúc hội tồn tại), `guildPromote{target}` (leader), `guildList`,
`guildInfo`, `guildChat{text}`, `couplePropose{target}`,
`coupleRespond{accept}` (affection=10), `coupleBreak`, `coupleInfo`,
`coupleGift{itemId,qty?}` (affection +3), `chatChannel{channel:
world|area|guild|dm,target,text,area}` (lọc từ nhạy cảm → `***`,
5 tin/5s/kênh, DM tôn trọng block, trả `delivered`), `mailList`,
`mailSend{target,subject,body,itemId,qty,cash}` (trừ kho/tiền người
gửi thật, kể cả người nhận offline), `mailClaim{id}` (chống nhận 2
lần), `mailDelete{id}`, `marketList`, `marketSell{itemId,qty,price}`
(server giữ hàng, price kẹp 1.000–5.000.000, qty 1..50),
`marketBuy{listingId,txId}` (người bán nhận 95%, phí 5%, txId chống
trùng, không mua của mình), `marketCancel{listingId}` (hoàn hàng),
`rpsPlay{target,choice 0 kéo/1 búa/2 bao,bet}` (bet kẹp
0..100.000, hai bên gửi trong 30s thì phân xử chuyển cược — cược
hiệu lực là min hai cược, kẹp theo số dư người thua; chưa đủ hai
người trả action `rpsWaiting` + push `rpsChallenge`),
`battleReady{target,stats{damage,defense,health,beauty,
intelligence}}` (kẹp 0..250, health 10..600; hai bên sẵn sàng trong
60s server mô phỏng tối đa 30 lượt, thắng +50.000 cash +
reputation 5; chưa đủ trả `battleWaiting`), `profileSet{title,
status,frame}`, `rate{target,stars,comment}`, `tease{target}` (hồi
chiêu 60s/cặp), `feedPost{text}` (3/phút, giữ 30 gần nhất trong bộ
nhớ), `feedList`, `rankings` (rich/reputation/battle/guilds/couples
top 10).

Bền trong snapshot JSON: friends/blocked/friendRequests/
friendliness/guild/couple/affection/title/status/frame/battleWins/
rpsWins/reports/ratingsReceived/mail của account + guilds +
listings ký gửi + communitySold. Không bền: lời thách rps/battle/
couple đang chờ, feed, cooldown tease (restart là mất, không mất
tiền/hàng).

Giới hạn khóa tên: thao tác xã hội nhắm theo TÊN; nếu hai account
trùng tên, server nhắm account đăng ký tên đó đầu tiên (nameSeq).
Đổi tên qua hello không tự cập nhật danh sách bạn/hội/cặp đôi đang
lưu tên cũ.
