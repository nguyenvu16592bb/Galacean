# Đánh nhau đường phố cấp 1–200 — Contract & tích hợp (giai đoạn 1)

Module mới, chưa nối dispatch/client chính (đội model/perf đang tích hợp
`src/main.ts`/`index.html`). Không tự push. Server: `server-go/street_pro.go`
+ `street_pro_test.go`. Client: `src/world/street-fight.ts` (thuần, không
import Galacean). Schema tương lai: `docs/street/schema.sql`.

**Hiện trạng thật:** server chạy Go + snapshot JSON riêng
`STREET_DATA_FILE` (mặc định `./hangrong-street.json`, ghi atomic
tmp+rename) trên cùng server Go chung — không PostgreSQL, không server
riêng. Model đối thủ là procedural chibi theo catalog hiện tại
(`modelId`/`shirt`/`hat` server gửi), không phải GLB mới. Chưa probe
client/PvP 2 client/FPS/mobile thật vì chưa tích hợp vào `main.ts`.

## Điểm nối cần điều phối phê duyệt (chưa sửa file cũ)

1. `server-go/social.go` dispatch — **1 điểm**, phải loại trừ `street*` cũ:
   ```go
   case strings.HasPrefix(msg.Action, "st") &&
       !strings.HasPrefix(msg.Action, "street"):
       reply, pushes = h.streetProLocked(p, msg, now)
   ```
   Đặt trước `default`. Không thêm vào `readOnlyActions` các action ghi
   (module tự `markDirtyLocked` khi đổi tiền/EXP; action đọc lọt vào nhánh
   markDirty chung cũng vô hại nhưng nên thêm `stZones/stState/stNpcList/
   stEvent/stRankings/stQuests/stHistory` vào readOnly cho sạch).
   Lưu ý rate-limit chung của `socialLocked`: `stHit/stGuard/stPvpHit`
   nên được miễn như `streetHit/streetGuard` (module tự chống spam:
   cooldown từng chiêu + trần 40 đòn/10s/session).
2. Disconnect (tùy chọn): `h.streetProDisconnectLocked(p, now)`.
3. Client `src/main.ts`: import `StreetFightHud`, `streetNpcLod`,
   `separateStreetNpcs`, `streetNpcLabelHtml` từ `world/street-fight.js`;
   dựng model đối thủ bằng `buildCharacterModel` với `modelId/shirt/hat`
   từ `stNpcList`; gửi action qua kênh social hiện có
   (`{type:"social", action:"st...", move, targetSession, payload:{...}}`).
4. Presence area: nên gửi id khu (`pho-co`, `san-ga`...) thay vì
   `street/market/...` để server biết đúng khu mapgame. Hiện tại server
   lấy `player.area` nếu là khu đã biết, không thì mới đọc
   `payload.zone` — khai khu giả khi area đã biết sẽ bị bỏ qua
   (chống né khu an toàn).

## Contract action `st*` (type="social", reply socialResult như cũ)

| Action | Payload / trường | Kết quả chính |
|---|---|---|
| `stZones` | — | 14 khu (dải cấp, safe, policeMul, affinity) + 6 trùm mốc |
| `stState` | `payload.zone?` | profile (điểm/thắng/thua/PvP/combo/bossKills/affinity/gear/skills/wanted/injured) + zone + event giờ hiện tại + fight đang đấu |
| `stNpcList` | `payload.zone?` | roster khu: 8 NPC + trùm nếu mốc trong dải (id, tên, cấp, băng, archetype, modelId/shirt/hat, vũ khí, stats) |
| `stEvent` | `payload.zone?` | sự kiện ẩu đả giờ hiện tại của khu (xác định theo giờ+khu) |
| `stNpcChallenge` | `payload.npcId`, `payload.groupSize` 1–5 | bắt đầu trận 1v1/vây nhóm/trùm; lỗi `safe_zone/injured/already_fighting/wrong_zone/npc_not_found` |
| `stEventFight` | — | trận sự kiện vây nhóm 2–5, thưởng ×1,4–2,0 |
| `stHit` | `move`, `payload.target?` (chỉ số foe) | `events[]` (đòn mình + AI phản công) + `fight`; kết thúc: `result win/lose/police`, `reward/xp` hoặc `robbed/injuredUntil` hoặc `fine` |
| `stGuard` | `move=guard\|dodge\|parry` | cửa sổ đỡ/né/parry (dùng chung NPC + PvP) |
| `stFlee` | — | bỏ chạy, bị cướp nửa mức thua |
| `stPvpHit` | `move`, `targetSession` | PvP tự do khu cho phép; `hit/miss/event/combo/rank/you/foe`, KO: `ko/robbed/reward/wanted`; push `stPvpState` cho người bị đánh; lỗi `safe_zone/wrong_zone/same_account/injured/cooldown/level_required` |
| `stUpgrade` | `payload.track` | nâng trang bị/võ thuật bậc 0–10 bằng tiền, validate cấp+tiền |
| `stHeal` | — | chữa bị thương 20.000đ |
| `stRankings` | — | top 50 điểm đường phố |
| `stQuests` / `stQuestClaim` | `payload.questId` | nhiệm vụ ngày + dài hạn, nhận thưởng đúng 1 lần |
| `stHistory` | — | 100 trận gần nhất của mình |

Push event: `stPvpState` (người bị PvP đánh/KO). Trận NPC không cần push
(AI phản công nằm trong reply `stHit.events`).

## Luật chơi đã cài phía server

- **Khu/băng/dải cấp:** 10 khu mapgame + 4 area gốc; dải cấp tăng dần
  (Làng Quê 1–10 … Biển Du Lịch 160–200; `street` 1–200). Khu an toàn
  cấm đánh: `lang-que`, `cho-ben-thanh`, `pho-di-bo`, `market`, `cafe`.
- **Archetype:** du côn / bảo kê / võ sĩ / vệ sĩ / trùm khu / công an,
  model+trang phục đa dạng qua catalog procedural + shirt/hat biến thể.
- **Chỉ số:** nền `levelTable` (levels.go). NPC: HP=`row.HP×HPMul`
  (1,5–4,2), ATK=`row.ATK×ATKMul×vũ khí theo cấp`, DEF=`row.DEF×DEFMul`,
  tốc độ đánh 1,6s→0,75s theo cấp, đỡ 4%+cấp×0,05% (trần 18%+archetype),
  né tương tự. Sát thương nhận `max(1, dmg − DEF×0,35)`. Người chơi:
  HP=`row.HP×2,2+Vit×8`, ATK/DEF cộng điểm tiềm năng + trang bị.
  Bảng mốc (vo-si): cấp 5 HP≈… xem `stNPCStats`; test kiểm tăng đơn điệu.
- **Vũ khí theo cấp:** tay không 1, gạch 10, gậy 25, chai 50, dao 80,
  tuýp sắt 120, kiếm gỗ 160 (hệ số 1,0→2,05).
- **Trùm mốc 10/25/50/100/150/200:** chiêu riêng (Quét chổi/Đấm móc/
  Húc vai/Chưởng Giáng Long/Sóng âm rao/Đế Vương Chưởng), giáp giảm 25%
  sát thương khi HP>50%, thắng được danh hiệu đường phố riêng.
- **AI:** đánh/đá/combo 2 hit (cấp ≥50)/chiêu trùm/dựng thế đỡ khi máu
  thấp/né-đỡ theo xác suất; vây nhóm 2–5 cùng băng.
- **Thắng:** tiền `(8.000+cấp×1.200)×nhóm×trùm×sự kiện×chống-farm` +
  thưởng combo D→SSS (`comboRankReward`), EXP, uy tín +2, thân thiết
  khu +3, điểm xếp hạng. Chống farm: đối thủ yếu hơn nhiều → thưởng
  giảm tới còn 20%.
- **Thua:** bị cướp `5% tiền + cấp đối thủ×100đ` (trần 300k), bị thương
  10 phút (không thách/PvP được, chữa 20k), uy tín −2.
- **Công an:** đánh quá lâu ở khu policeMul ≥1,0 → công an tới can thiệp
  sau `90/policeMul` giây, phạt tiền + xóa wanted. KO PvP/thắng NPC ở
  khu tuần tra gắt tăng `wanted` 0–5.
- **PvP tự do:** khu cho phép đánh trực tiếp không cần accept; server
  validate khu/tầm theo vị trí/cooldown/chiêu theo cấp/thể lực/sát
  thương; KO cướp tiền chuyển tay + bị thương + wanted; chặn cùng
  account tự farm; máu PvP hồi đầy sau 10s không bị đánh.
- **Chiêu mở khóa:** Đấm/Đỡ/Né 1, Đá 3, Chỏ 10, Parry 15, Quét trụ 20,
  Lướt 35, Xoay ghế 50, Hất tung 75, Chưởng 100, Loạn đả 130,
  Tuyệt chiêu 160, Giáng Long 200. Combo D→SSS dùng `combo.go`.
- **Trang bị/võ thuật:** 5 hướng (vũ khí/găng/áo giáp/dép/võ thuật)
  bậc 0–10, giá `20.000×bậc^2,2`, cấp yêu cầu `1+(bậc−1)×20`.
- **Chống spam/gian lận:** không tin stats client; cooldown từng chiêu,
  thể lực, trần 40 đòn/10s + 30 action đọc/10s mỗi session; thưởng
  đúng 1 lần (trận bị xóa khi kết thúc).

## Probe sau tích hợp (chưa làm — chờ nối main.ts/dispatch)

NPC cấp thấp/cao/trùm trên điện thoại, PvP 2 client thật, FPS khi đông
người (LOD/separation), mobile 390px HUD không tràn, khu an toàn bị
chặn trên client thật. Hiện mới có test Go + tsc.
