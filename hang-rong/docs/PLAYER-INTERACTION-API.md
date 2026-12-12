# Player Interaction Pro — API (server Go chung, `server-go/interaction_pro.go`)

Chung 1 server/hub/tài khoản/tiền/kho với game — không server riêng, không
ví/kho thứ hai. Dữ liệu riêng (privacy, quà, phiên/lịch sử giao dịch, báo
cáo, thông báo, idempotency) lưu bền `INTERACTION_DATA_FILE`
(mặc định `./hangrong-interaction.json`, ghi nguyên tử tmp+rename).
Schema PostgreSQL: `docs/player-interaction-schema.sql` (giao .sql; hiện
chạy snapshot JSON, không tuyên bố Postgres).

## Giao thức

Client gửi `{"type":"social","action":"ix…", …}`; server trả
`{"type":"socialResult","action":"ix…","ok":bool,"reason":"…"}` và push
`{"type":"social","event":"ix…","eventName":"TRADE_…", …}` cho người liên quan.
`event` giữ tên `ix*` theo contract, `eventName` là tên tương đương dạng
`PLAYER_STATUS_CHANGED` / `TRADE_*` / `GIFT_RECEIVED` — client nghe một trong hai.

**Trường input:** `clientMsg` phía server đã có sẵn `target, itemId, qty,
cash, txId, kind, area, accept, reason, text, id`. Trường mới
(`tradeId, items, card, message, detail, privacy…`) gửi trong
`"payload":{…}` (payload thắng trường phẳng cùng tên). Ngoài ra server
nhận `tradeId` qua `id`, `message` qua `text`, `detail` qua `body`.
Ví dụ: `{"type":"social","action":"ixTradeOffer","payload":{"tradeId":"ixt-…","items":{"tra-da":5},"cash":100000}}`

Trần social chung vẫn áp: 30 action/10s/người chơi, cộng rate-limit riêng
từng loại ở dưới.

## Action

| Action | Input | Trả về / ghi chú |
|---|---|---|
| `ixProfile` | `target` (trống = chính mình) | `{profile, options}` — xem dưới |
| `ixPrivacyGet` | — | `{privacy:{…}, friend, neighbor, …, showOnline}` |
| `ixPrivacySet` | payload `privacy:{friend,neighbor,pvp,trade,profile,visit,dm,gift,showOnline}` (hoặc phẳng trong payload), mỗi giá trị `everyone\|friends\|neighbors\|none`, cập nhật một phần | privacy mới; đổi `showOnline` thì push `PLAYER_STATUS_CHANGED` |
| `ixGift` | `target, itemId?, qty?, cash?, card?, message?, txId` | `{gift, cash, inventory, friendliness, daily}`; push `ixGiftReceived`/`GIFT_RECEIVED` |
| `ixGiftHistory` | — | `{history:[{…,direction:sent\|received}], gifts:[…]}` tối đa 50, mới nhất trước |
| `ixEmote` | `target, kind: wave\|bow\|handshake\|dance\|laugh\|cheer` | push `ixEmoteReceived`/`EMOTE_RECEIVED` cho target + người cùng khu |
| `ixInvite` | `target, kind: area\|shop\|activity, area?` | push `ixInviteReceived`/`INVITE_RECEIVED` (kèm `shop` nếu mời vào shop của mình) |
| `ixBlock` / `ixUnblock` | `target` | `{target, blocked:[…]}`; đồng bộ `account.Blocked`, gỡ bạn bè hai phía, đóng phiên trade đang mở giữa hai người |
| `ixReport` | `target, reason, detail?` | `{reportId}`; lưu nhật ký + tăng bộ đếm report của target |
| `ixTradeRequest` | `target` | `{tradeId, trade}`; push `ixTradeRequested`/`TRADE_REQUESTED` |
| `ixTradeRespond` | payload `tradeId, accept` | `{accepted, trade}`; push `ixTradeAccepted`/`TRADE_ACCEPTED` hoặc `ixTradeDeclined`/`TRADE_DECLINED` |
| `ixTradeState` | payload `tradeId?` (trống = phiên đang mở của mình) | `{trade}` hoặc `{trade:null}` |
| `ixTradeOffer` | payload `tradeId, items:{itemId:qty}, cash` | `{trade}`; push `ixTradeUpdated`/`TRADE_UPDATED` cả hai phía |
| `ixTradeLock` | payload `tradeId` | `{trade, bothLocked}`; push `ixTradeUpdated`/`TRADE_LOCKED` |
| `ixTradeConfirm` | payload `tradeId, txId` | `{waitingPeer:true, trade}` hoặc `{completed:true, tradeId, txId, trade, cash, inventory}`; push `ixTradeCompleted`/`TRADE_COMPLETED` |
| `ixTradeCancel` | payload `tradeId` | `{trade}`; push `ixTradeCancelled`/`TRADE_CANCELLED` |
| `ixTradeHistory` | — | `{history:[…], trades:[…]}` tối đa 50, mới nhất trước |

`trade` (view theo người xem): `{tradeId, id, a, b, from, to, peer, status,
reason, offerA, offerB, cashA, cashB, myOffer, myCash, peerOffer, peerCash,
lockA, lockB, myLock, peerLock, confirmA, confirmB, myConfirm, peerConfirm,
version, createdAt, updatedAt, expiresAt}` — thời gian là unix ms.

### ixProfile

```json
{"profile":{"name":"Bình","id":"player-2","level":12,"title":"…","titleText":"…",
  "char":0,"online":true,"status":"online|offline|busy|trading|pvp","area":"street",
  "friendliness":15,"reputation":120,"shop":{"name":"Sạp Bình","level":3},
  "isFriend":true,"isNeighbor":false,"blockedByMe":false,"blockedMe":false,
  "privacyAllows":{"friend":true,"neighbor":true,"pvp":true,"trade":true,
                   "profile":true,"visit":true,"dm":true,"gift":true}},
 "options":{"canFriend":false,"canNeighbor":true,"canPvp":true,"canTrade":true,
  "canShop":true,"canGift":true,"canDm":true,"canVisit":true,"canEmote":true,
  "reasons":{"friend":"already_friends","canFriend":"already_friends"}}}
```

- `status`: `trading` = đang có phiên ixTrade mở (kể cả đang chờ trả lời),
  `pvp` = đang trong phòng PvP/trận đường phố/đấu trường, `busy` = presence
  Social Pro `busy|dnd`, `offline` = không kết nối, ẩn thân, hoặc
  `showOnline` không cho người xem thấy (khi đó `online:false, area:""`).
- Không bao giờ lộ tiền/kho của người khác. Quyền `profile` đóng thì
  `level/title/char/friendliness/reputation` về 0/rỗng và bỏ `shop`.
- `shop` lấy từ Shop Pro (`shp*`), `isNeighbor` từ Neighbor Pro (`nb*`),
  `busy`/ẩn thân từ Social Pro (`soc*`). Chưa có dữ liệu outfit trên
  account nên không có trường `outfit`.
- `reasons` chỉ chứa option đang tắt, khóa cả dạng ngắn (`trade`) lẫn
  dạng `canTrade`. Giá trị: `self, blocked, privacy, offline, busy,
  trading, pvp, self_trading, self_pvp, self_busy, already_friends,
  request_pending, already_neighbors, no_shop`.
- `canGift/canDm/canVisit/canFriend/canNeighbor/canShop` không đòi target
  online; `canTrade/canPvp/canEmote` thì có.

## Quy tắc server (authoritative)

**Privacy:** mặc định mọi mục `everyone`. `friends`/`neighbors` xét quan
hệ của người xem với chủ privacy; chặn (block) một trong hai chiều thì mọi
tương tác bị chặn bất kể privacy. Mời vào shop xét quyền `visit`, mời
khu/hoạt động xét `dm`; emote chỉ xét block + online.

**Gift:** nguyên tử dưới `hub.mu` — validate block/privacy, đủ tiền/hàng,
giới hạn ngày rồi mới trừ/cộng. Trần: mỗi quà `cash ≤ 1.000.000`,
`qty ≤ 100`; mỗi ngày/người gửi tối đa 20 quà, 2.000.000 tiền,
200 vật phẩm (ngày theo giờ server); rate 10 quà/phút. Quà chỉ thiệp/
lời nhắn được phép, quà rỗng bị chặn (`empty_gift`). Tặng cho người
offline được (cộng thẳng vào account + thông báo lưu). `txId` trùng trả
`{ok:true, duplicate:true, gift:<bản gốc>}`, không chuyển lần hai.
Friendliness +3 cả hai phía.

**Trade trực tiếp:** một người tối đa một phiên mở. Lời mời hết hạn 60s,
phiên đã chấp nhận hết hạn sau 10 phút không hoạt động (offer/lock/
confirm gia hạn). Chưa chuyển đồ cho tới khi chốt nên hủy/từ chối/hết
hạn/ngắt kết nối chỉ đóng phiên — không ai mất gì, không cần hoàn nguyên.

- Request kiểm: target online, không `busy/trading/pvp`, privacy `trade`,
  không block, mình không đang trade/PvP; rate 5/phút/người gửi và
  3/phút/cặp. Lý do chặn: `target_offline, target_busy, target_trading,
  target_pvp, self_trading, self_pvp, privacy, blocked, rate_limit`.
- Offer validate sở hữu/tiền ngay (`insufficient_inventory`,
  `insufficient_cash`); trần chống lạm dụng: tối đa 20 loại vật phẩm,
  500/loại, 2000 tổng, `cash ≤ 5.000.000`. **Đổi offer reset lock +
  confirm cả hai phía** (chống tráo hàng phút chót).
- Confirm đòi cả hai đã lock (`not_locked`). Người confirm thứ hai kích
  hoạt chốt: server khóa, validate lại tiền/hàng cả hai phía + cả hai
  còn online, rồi chuyển nguyên tử tiền + vật phẩm hai chiều, ghi lịch
  sử, push `TRADE_COMPLETED` kèm `cash/inventory` mới của từng người.
  Thiếu tiền/hàng hoặc đối phương offline lúc chốt → phiên bị hủy
  (`ixTradeCancelled`, reason tương ứng), không chuyển gì.
- Idempotency: `txId` đã chốt trả `{ok:true, duplicate:true}`;
  confirm lại phiên đã `completed` cũng `duplicate`, không nhân đôi.
- Game chưa có khái niệm sức chứa túi nên không kiểm "túi đầy" (chỉ có
  trần offer ở trên).

**Emote/invite/report rate-limit:** emote 5/10s/người gửi và 3/10s/cặp;
invite 5/phút và 2/phút/cặp; report 5/giờ và 1/giờ/cặp.

**Push trạng thái:** mở/đóng phiên trade và đổi `showOnline` push
`ixStatusChanged`/`PLAYER_STATUS_CHANGED {name,status,online,area}` cho
bạn bè + người cùng khu đang online (tôn trọng `showOnline` từng người).

## Đánh giá shpTrade* (Shop Pro)

Chưa đủ chuẩn giao dịch trực tiếp nên ixTrade làm riêng, không tái dùng
lõi: `shpTradeCreate` không kiểm online/bận/privacy/block/spam, offer chỉ
1 món, không timeout/hủy/từ chối, không push cho đối phương, confirm
không idempotency `txId`, không lịch sử riêng, phiên không hết hạn.
`shpTrade*` giữ nguyên cho client shop cũ.

## Giới hạn đã biết

- Khóa xã hội là **tên** (như `social.go`): trùng tên nhắm account đăng
  ký tên đó đầu tiên.
- Không có hook disconnect riêng (không sửa `main.go`): phiên trade của
  người đã ngắt kết nối bị hủy **lười** ở action `ix*` kế tiếp của bất kỳ
  ai, hoặc khi hết hạn. Ngắt rồi nối lại trước action `ix*` kế tiếp thì
  phiên còn nguyên. Hủy luôn an toàn vì chưa chuyển đồ.
- `ixProfile, ixPrivacyGet, ixTradeState, ixTradeHistory, ixGiftHistory`
  là read-only trong dispatch (không markDirty snapshot chính); action
  ghi đổi tiền/kho được `socialLocked` markDirty như thường.
