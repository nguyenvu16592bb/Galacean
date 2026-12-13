# Street World (sw*) — thế giới phố 8 khu, server Go chung

Module server mới: `server-go/street_world.go` + `street_world_test.go`
+ `street_world_schema.sql`. Điểm nối duy nhất ở `server-go/social.go`:
dispatch tiền tố `sw` → `h.streetWorldLocked`, `swState`/`swQuest` vào
`readOnlyActions`, `swMove` miễn trần rate-limit social chung (như
`pvpInput`). `Dockerfile` thêm
`STREET_WORLD_DATA_FILE=/data/hangrong-street-world.json`. Không push
trong vòng này; client đội khác gọi qua `online.social` như mọi module.

## Kiến trúc (dung hòa, không Node/Postgres/Redis)

- **1 server Go chung**: action `sw*` đi qua kênh social/WebSocket hiện
  có, reply `socialResult` như cũ. Không server riêng, không Node.
- **Store JSON riêng** `STREET_WORLD_DATA_FILE` (mặc định
  `./hangrong-street-world.json`; Railway `/data/...` trên volume),
  ghi atomic tmp+rename `0600`, load lazy ở action `sw*` đầu tiên —
  cùng mẫu `city_pro.go`. Khóa theo **account id** (hash token).
- **Tiền/XP/cấp dùng chung account** (`account.Cash/Level/XP`,
  `markDirtyLocked` sau action ghi) — không ví thứ hai.
- `street_world_schema.sql` là schema PostgreSQL **tham chiếu** cho
  tương lai; server hiện tại **không đọc** file đó, không cần chạy nó.
- Server quyết mọi số (biên map, tốc độ, phí, cấp mở khóa, thưởng);
  client chỉ mirror để hiển thị, `swState` trả đủ catalog.

## Map + 8 khu

Map phẳng 320×240 m: `x −160..160`, `z −120..120`. 8 khu lưới 4×2
(mỗi khu 80×120 m, spawn ở tâm). id/tên/cấp mở khóa khớp 8 khu đầu
của `mapgame/district-data.js`:

| id | Tên | unlockLevel | fee fast travel | spawn (x,z) | Thưởng khám phá |
|---|---|---|---|---|---|
| `pho-co` | Phố Cổ | 1 | 0 | (-120,-60) | 30.000đ + 15 XP |
| `lang-que` | Làng Quê — Chợ Quê | 1 | 3.000 | (-40,-60) | 30.000đ + 15 XP |
| `khu-chung-cu` | Khu Chung Cư | 2 | 5.000 | (40,-60) | 40.000đ + 20 XP |
| `khu-cong-nhan` | Khu Công Nhân | 2 | 5.000 | (120,-60) | 40.000đ + 20 XP |
| `cho-ben-thanh` | Chợ Bến Thành | 3 | 8.000 | (-120,60) | 50.000đ + 25 XP |
| `pho-am-thuc` | Phố Ẩm Thực Đêm | 3 | 8.000 | (-40,60) | 50.000đ + 25 XP |
| `ben-song` | Bến Sông — Chợ Nổi Mini | 4 | 10.000 | (40,60) | 60.000đ + 30 XP |
| `pho-di-bo` | Phố Đi Bộ | 4 | 10.000 | (120,60) | 60.000đ + 30 XP |

Khám phá đủ 8 khu: thưởng hoàn thành quest **500.000đ + 120 XP, đúng
1 lần**, cộng ngay trong `swInteract` khám phá khu cuối cùng
(`questRewardCash/questRewardXp` trong reply, đã gộp vào
`rewardCash/rewardXp`).

## Cách gọi (client)

Qua `online.social(action, body)`. Trường nhận cả **phẳng** ở cấp
trên lẫn trong **`payload:{...}`** (payload thắng khi trùng; payload
lồng `{payload:{...}}` cũng đọc được):

```js
await online.social("swState", { payload: {} });
await online.social("swMove", { payload: { x, z, district, anim, seq } });
await online.social("swInteract", { payload: { kind, id, txId } });
await online.social("swFastTravel", { payload: { district, txId } });
await online.social("swQuest", { payload: {} });
```

`txId` do client sinh duy nhất mỗi giao dịch (vd
`crypto.randomUUID()`), gửi lại nguyên `txId` khi retry/timeout.

## Contract từng action

Reply luôn có `type:"socialResult"`, `action`, `ok`, `reason`
(rỗng khi ok). `serverTime` = unix **giây** (quy ước chung của
server), kèm `serverTimeMs` unix milli.

### `swState` (chỉ đọc)

Trả `districts[8]` — mỗi khu `{id, name, unlockLevel, fee, fastTravel
(bool: đủ cấp để fast travel), locked, explored, spawn{x,z},
bounds{minX,maxX,minZ,maxZ}, exploreRewardCash, exploreRewardXp}` —
cùng `explored[]`, `quest{done,total,rewardClaimed,rewardCash,
rewardXp,explored,remaining}`, `pos{x,z,district}`, `anim`, `seq`,
`daily{...}`, `map{...}`, `serverTime`, `cash/level/xp`.
Người chơi mới: `pos` = spawn `pho-co` (-120,-60).

### `swMove {x, z, district?, anim?, seq?}`

- Validate biên map: ngoài biên thì **kẹp** vào biên +
  `corrected:true` (không lỗi, không phạt).
- Tốc độ tối đa **9 m/s** theo thời gian từ lần move hợp lệ trước
  (dung sai +2 m/lần, dt tính tối đa 20 s). Quá nhanh/teleport:
  `ok:true, corrected:true`, `pos` = điểm hợp lệ gần nhất trên đường
  tới đích — client nên snap nhân vật về `pos` trả về. Không phạt.
- Không kiểm tốc độ ở lần move đầu tiên của mỗi session (tab) và
  ngay sau fast travel (pos server đã ở spawn khu đích; các move sau
  tính tốc độ từ spawn).
- `anim` whitelist: `idle walk run talk wave interact buy sell carry
  sit emote`; anim lạ → `ok:false, reason:"invalid_anim"`, vị trí
  không đổi. Bỏ trống = giữ anim cũ.
- `district` khai hợp lệ thì server giữ nguyên (bố cục khu phía
  client có thể khác lưới tham chiếu); bỏ trống server suy từ tọa
  độ; mã lạ → `unknown_district`.
- `seq` cũ/trùng (gói đến muộn) → `ok:true, stale:true`, không dời
  vị trí.
- Vị trí lưu bền theo account; ghi file throttle tối đa 1 lần/giây
  khi chỉ move (crash mất tối đa ~1 s vị trí; action tiền/fast
  travel ghi ngay). Client nên gửi move ≤ 5 lần/giây.

### `swInteract {kind, id, txId}` (bắt buộc txId)

- `kind` ∈ `stall shop house market square questboard gate event
  npc`; kind lạ → `invalid_kind`, thiếu txId → `tx_required`.
- **`id` là mã khu** (vd `kind:"gate", id:"pho-co"`): khám phá khu.
  Lần đầu thưởng tiền+XP theo bảng trên, đúng 1 lần duy nhất
  (explored set + idempotency txId). Đã khám phá → `ok:true,
  alreadyExplored:true, rewardCash:0`. Khu chưa đủ `unlockLevel` →
  `level_locked` (kèm `unlockLevel/level`), không ghi explored.
  Khám phá không tính vào trần ngày. Khu thứ 8 cộng luôn thưởng
  quest hoàn thành (xem trên).
- **`id` là vật/NPC trong khu**: ghi tiến trình quest ngày (ngày
  theo giờ VN) + thưởng thật cộng vào account:
  `stall/shop` 3.000đ+2XP, `house/square/gate` 2.000đ+2XP,
  `market` 5.000đ+3XP, `questboard` 5.000đ+4XP, `event`
  8.000đ+5XP, `npc` 2.000đ+3XP.
  Trần chống farm: **5 lần có thưởng/kind/ngày** và **20 lần/ngày**
  mọi kind; vượt trần → `ok:true, capped:true, rewardCash:0`.
- Tx trùng (đã xử lý thành công) → `ok:true, duplicate:true,
  rewardCash:0`, không cộng tiền lần 2 — kể cả sau restart server.
- Reply: `kind, id, rewardCash, rewardXp, leveled, cash, level, xp,
  pos, explored, quest, daily{day,counts,total,capPerKind,capTotal,
  cashToday,xpToday}`.

Giới hạn đã biết: server chưa có tọa độ vật/NPC của client nên
không kiểm khoảng cách tương tác; rủi ro farm bị chặn bởi thưởng
khám phá 1 lần + trần ngày + txId idempotent.

### `swFastTravel {district, txId}` (bắt buộc txId; `id` thay district cũng nhận)

- Kiểm `unlockLevel` → thiếu cấp: `level_locked` (kèm
  `unlockLevel/level/fee`). Kiểm tiền → thiếu: `insufficient_cash`
  (kèm `fee/cash`). Cả hai trường hợp không trừ tiền, không dời pos,
  txId **không** bị ghi (sửa điều kiện rồi gửi lại cùng txId được).
- Thành công là nguyên tử dưới khóa hub+store: trừ phí, đặt `pos` =
  spawn khu, `anim:"idle"`, ghi txId, lưu store. Reply:
  `district, fee, charged, pos, cash, level, xp, quest`.
- Tx trùng → `duplicate:true, charged:0`, không trừ phí lần 2.
- Phí thu theo bảng kể cả khi đang ở chính khu đích (teleport về
  spawn của khu); `pho-co` phí 0.

### `swQuest` (chỉ đọc)

Trả `quest{done,total:8,rewardClaimed,rewardCash,rewardXp,explored,
remaining}` + `explored`, `pos`, `serverTime`, `cash/level/xp`.
Thưởng hoàn thành đã cộng tự động lúc khám phá khu thứ 8 (không có
bước claim riêng, nên `swQuest` giữ tính chỉ-đọc).

## Lỗi (`reason`)

`bad_payload`, `unknown_action`, `invalid_position`, `invalid_anim`,
`unknown_district`, `invalid_kind`, `invalid_id`, `tx_required`,
`invalid_tx_id`, `level_locked`, `insufficient_cash`.
(`rate_limit` không áp cho `swMove`; các action sw* còn lại chịu
trần social chung 30 action/10 s như mọi module.)

## Kiểm chứng

`server-go/street_world_test.go` (chạy qua `socialLocked` thật):
hình dạng `swState/swQuest` 8 khu; biên map bị kẹp; teleport bị sửa
về điểm hợp lệ gần nhất; anim/khu lạ bị chặn; seq cũ stale; thưởng
khám phá không nhân đôi (tx trùng + lần 2 + khu khóa cấp); trần
tương tác ngày + reset ngày mới; thưởng quest 8 khu 1 lần; fast
travel thiếu cấp/tiền, idempotent phí, move sau fast travel; lưu
bền pos/explored/quest/tx qua restart (xả store, hub mới cùng file);
`swMove` miễn rate-limit (40 move/4 s), trường phẳng + payload lồng.
Chạy: `cd server-go && go vet ./... && go test ./...`.
