# Kinh Công + VFX — Giai đoạn 1 (module riêng) & contract tích hợp

Trạng thái 2026-12-13: module mới xong + test xanh, **chưa nối**
`src/main.ts` / `index.html` / `dist/` / `server-go/social.go`, chưa push.
Chờ điều phối báo tích hợp (đội model đang sửa main/index).

## File mới

| File | Nội dung |
|---|---|
| `src/world/qinggong.ts` | Logic kinh công thuần (không Galacean): mốc cấp, thể lực, state machine, mái/tường/nước/cấm bay, pose procedural, nút mobile, nội suy remote |
| `src/world/vfx-config.ts` | 37 loại effect cấu hình riêng, ngân sách hạt theo quality/cài đặt/đông người, cổng throttle đồng bộ |
| `src/world/vfx.ts` | Dựng VFX Galacean bằng pool tái dùng (hạt/vòng/sóng/cột) + số sát thương DOM pool |
| `server-go/qinggong.go` | Validator chống bay gian lận (gương công thức client) |
| `server-go/vfx.go` | Whitelist + throttle + relay VFX đồng bộ |
| `server-go/qinggong_test.go`, `vfx_test.go` | Test Go |
| `tests/qinggong-vfx-test.mjs` | Test logic client + bench (tự biên dịch module thuần ra /tmp) |

Test đã chạy: `node tests/qinggong-vfx-test.mjs` **47 PASS / 0 FAIL**
(bench 32 controller × 600 frame ≈ 0,21 ms/frame); `tsc --noEmit` OK;
`go test -run 'TestQg|TestVfx'` OK. Chưa có screenshot/FPS trình duyệt —
phần đó làm sau tích hợp (mục Probe dưới).

## Kinh công theo cấp 1–200

| Cấp | Mở khóa | Điều khiển |
|---|---|---|
| 1 | Nhảy thường (~0,9 m) | Space / nút ⤴ Nhảy |
| 5 | Lướt/dash 9–13 m/s, 0,22 s, hồi chiêu 1,6→0,9 s | Shift / nút 💨 Lướt |
| 10 | Nhảy đôi (lên mái sạp 2,43 m) | Space ×2 |
| 20 | Chạy tường 1,2–3,5 s + nhảy bật tường | Chạy sát mặt tiền nhà + nhảy |
| 35 | Lướt gió (rơi −1,6 m/s, tiến 7–10 m/s) | Giữ Space / giữ nút Kinh công khi rơi |
| 50 | Khinh công bay qua mái: 3 s, trần 6,8 m | Giữ F / giữ nút 🪽 Kinh công |
| 80 | Đạp nước (chạy ≥3,2 m/s trên mặt nước, chậm là chìm) | Chạy nhanh qua nước |
| 120 | Nhảy ba, bay ~6,3 s, trần 10,2 m | Space ×3 |
| 200 | Trần 12,5 m, bay tối đa 9 s, lướt 13 m/s | — |

- Trần độ cao nội suy giữa mốc: Lv1 1,2 m → Lv10 2,8 → Lv35 4,8 →
  Lv50 6,8 → Lv80 8,6 (qua mọi mái nhà phố 5,4–8,1 m) → Lv200 12,5 m.
- Thể lực = `stamina` bảng cấp (100→498): nhảy 4, nhảy đôi 8, ba 10,
  lướt 12, bay 38→28/s, lướt gió 6/s, tường 10/s, nước 8/s. Chỉ hồi
  khi chạm đất/mái (delay 0,6 s, 26→56/s; kiệt sức hồi chậm 0,55×).
- Va chạm mái: `qgShophouseRoofs()` gương vòng lặp shophouse trong
  `scene.ts` (nhà z=−6,2, mái z −7,7..−4,7, cao h+0,23);
  `qgStallRoofs(slotXs, tierOf)` mái sạp bậc ≥2. Đứng/chạy trên mái
  được, rời mép thì rơi + coyote 0,12 s. Collider 2D lọc theo độ cao
  bằng `qgColliderBlocksAtY(label, y)` (bảng `QG_COLLIDER_HEIGHTS`).
- Chạy tường: `qgStreetWalls()` mặt tiền nhà z=−5,0. Đạp nước cần
  `waterZones` của khu (khu phố hiện chưa có mặt nước — mapgame
  ben-song/bien-du-lich cấp zone khi nối).
- **Khu cấm bay**: `env.noFly` (trong nhà/battle/PvP arena qua
  `qgNoFlyForContext`) hoặc `noFlyZones` theo vùng: cấm bay/lướt gió/
  chạy tường/đạp nước, trần nhảy 1,15 m, đang bay vào vùng bị cắt rơi.
- Animation procedural `qgPose()` + `applyQinggongPose()`: nghiêng
  người, tay áo phất (`sleeveFlare`), xoay khi nhảy đôi/ba, cường độ
  vệt gió cho VFX. Gọi **sau** `updateAnim`; GLB nam chính chỉ áp
  pitch/roll lên root, giữ clip.
- Nút mobile `createQinggongButtons()`: Nhảy/Lướt/Kinh công (giữ để
  bay) + thanh thể lực; chưa mở khóa hiện 🔒Lv. Phím: `QG_KEYS`.

## Contract mạng (không phá move cũ)

Client → server, mở rộng gói move hiện tại (trường mới optional,
client/server cũ bỏ qua an toàn):

```json
{ "type": "move", "x": 1.2, "z": -4.9, "yaw": 3.14, "spread": false,
  "area": "street", "y": 6.43, "qg": 5 }
```

`qg`: 0 ground · 1 jump · 2 double · 3 dash · 4 glide · 5 fly ·
6 wall · 7 water · 8 fall · 9 triple. `y` làm tròn 0,01 m
(`QinggongController.toWire()`). Gửi move vẫn ≤10 Hz như cũ, trần
60 gói/s không đổi.

Server `qgValidateMove(state, level, noFly, curX, curZ, x, z, y, qg, dt)`
kẹp mọi gói: mở khóa theo cấp, trần độ cao, tốc độ ngang theo mode
(mặt đất vẫn 8 m/s như `clampMove` cũ; dash burst chỉ 0,45 s), tốc độ
leo dọc, thời gian bay/chạy tường tối đa, treo trời >5 s ép rơi, thể
lực gương tiêu hao/hồi, khu cấm bay, NaN giữ nguyên vị trí. Gói gian
lận bị **kẹp + hạ mode**, không disconnect. Kết quả `OK=false` kèm
`Reason` để log/đếm vi phạm.

Presence: `playerJSON` thêm `y`/`qg` **omitempty** (`qgPresence()`) —
chỉ người đang trên không mới tốn payload snapshot. Client remote thêm
`y/qg` vào sample nội suy 120 ms sẵn có, dùng `qgSampleRemote()` +
pose theo mode → người khác thấy mình bay/chạy tường/đạp nước, vệt gió
dựng tại chỗ từ mode (không qua server).

VFX đồng bộ: client gửi `{type:"vfx", kind, x, y, z, yaw, power}` chỉ
effect lớn (`sync=true` trong `VFX_DEFS`: crit, combo A→SSS, skill,
ultimate, nhảy đôi, lên cấp, danh hiệu, hào quang, tiền bay, bán, quà,
PvP hit/KO, boss spawn/hit/die, heal, parry, KO). `VfxSyncGate` phía
gửi: ≤4 gói/s, cùng loại ≥0,35 s. Server `vfxValidate` whitelist +
rate + biên; `vfxShouldRelay` chỉ phát cùng khu trong 22 m, đông >24
chỉ priority ≥2 trong 14 m / priority 3 tới 20 m. Mã `kind` =
`VFX_CODE` (thứ tự khai báo `VFX_DEFS`, chỉ thêm cuối; Go gương ở
`vfxSyncKinds` — test client chốt mã crit=2, combo-sss=9, level-up=18,
boss-die=30, ko=37).

## VFX

37 hệ effect cấu hình riêng trong `VFX_DEFS` (màu/hạt/tốc độ/trọng
lực/hình hạt/vòng/sóng xung kích/cột sáng/priority/sync): đòn đánh,
crit, combo D/C/B/A/S/SS/SSS, chiêu, tối thượng, vệt kinh công/lướt,
vòng nhảy đôi, bụi tiếp đất, tia lửa tường, tóe nước, lên cấp, danh
hiệu, hào quang bùng, vòng chân, tiền bay (homing về đích), mua, bán,
tặng quà, PvP hit/KO, boss spawn/hit/die, khói xe, lửa xe, vệt bánh,
hồi máu, choáng, parry, KO. Số sát thương: `DamageNumbers` DOM pool
28 ô (crit to/vàng, heal xanh, tiền vàng).

- Pool: entity/geometry/material dùng chung, tái dùng mãi (trần 640
  hạt + 64 vòng); spawn/update không cấp phát entity/material mới;
  mờ dần bằng thu nhỏ scale. `emitTrail()` accumulator theo rate/s
  cho vệt gió/khói/lửa/vệt bánh đúng mật độ mọi FPS.
- Ngân sách `vfxBudget(settings, quality, crowd)`: quality scaler
  0/1/2 → trần 140/320/600 hạt × mức cài đặt (0,35/0,65/1) × đông
  người (>24: 0,55). Quality 0 + đông 32: tối đa 77 hạt. Cột sáng/
  sóng xung kích tự tắt ở quality thấp. Effect người khác lọc thêm
  `vfxShouldShowRemote` (cài đặt others + khoảng cách + đông người).
- Cài đặt đề xuất thêm vào `store.s` + màn Cài đặt (cạnh hào quang):
  `vfxOn: boolean` (mặc định true), `vfxLevel: 0|1|2` (mặc định 2),
  `vfxOthers: 0|1|2` (mặc định 2) — khớp mẫu `auraOn/auraOthers`.

## Điểm nối khi tích hợp (main.ts / online.ts / server)

1. `src/main.ts`: import `QinggongController, qgShophouseRoofs,
   qgStallRoofs, qgStreetWalls, qgPose, applyQinggongPose,
   createQinggongButtons, qgColliderBlocksAtY` + `VfxSystem,
   DamageNumbers, VfxSyncGate, vfxComboKind`. Khởi tạo cạnh
   `playerAura`; env surfaces theo khu (street: mái nhà + mái sạp;
   khu khác: mái sạp), `noFly` khi battle/trong nhà/lái xe (đang lái
   xe thì tắt kinh công).
2. Vòng update người chơi (~dòng 2298–2430): khi đi bộ thường
   `qg.syncGround(playerPos.x, playerPos.z, groundY)`; phím/nút gọi
   `tryJump/tryDash`, giữ F/Space/nút Kinh công set `flyHeld`;
   `const {ownsXZ} = qg.update(dt, input, env, events)` — `ownsXZ`
   thì lấy `qg.x/z` thay `moveWithCollision` thường (env.collideXZ
   bọc `moveWithCollision` với collider đã lọc `qgColliderBlocksAtY`),
   đặt root `(x, qg.y, z)` cho cả chibi + GLB + hào quang (hào quang
   vòng chân nên ở lại mặt đất/mái: tách root aura theo groundY).
   Events → VFX (`double-jump`, `land-dust` theo impact, `dash-trail`,
   `water-splash`...) + toast khi `denied` (khóa cấp/cấm bay/hết lực).
   Mỗi frame `vfx.emitTrail("qg-trail", ...)` theo `pose.windTrail`,
   `vfx.update(dt)`, `damageNumbers.update(dt, project)`,
   `vfx.setQuality(quality, online.players.size)` khi quality đổi.
3. Điểm bắn VFX sẵn có: đòn đánh/combo hạng (street-fight/battle),
   lên cấp/danh hiệu, `floatMoney` → `money-fly` + damage number tiền,
   mua/bán/quà, PvP/boss, xe (`vehicle-smoke/fire` theo tốc độ,
   `tire-track` khi phanh/lái gấp). Effect sync qua `VfxSyncGate`
   rồi `online.sendVfx(wire)`.
4. `src/net/online.ts`: `sendMove` thêm `y/qg` optional; nhận snapshot
   giữ `y/qg` vào player; thêm `sendVfx` + callback `onVfx` (parse
   bằng `vfxParseWire`, spawn remote với dist).
5. Remote trong `updateRemotes`: sample thêm `y/qg`, đặt root y theo
   `qgSampleRemote`, pose theo mode, vệt gió khi mode fly/dash/glide.
6. Server: `clientMsg` thêm `Y float64`, `QG int`, trường vfx
   (`Kind int, Power int` — chú ý `Kind` đã dùng cho tx, dùng tên
   `VfxKind`/`VfxPower`); `player` thêm `qg qgState`, `vfxGate
   vfxGateState`; `handleMove` gọi `qgValidateMove` thay `clampMove`
   (level từ `p.account.Level`, noFly từ `qgNoFlyArea(area)`),
   `playerJSON` thêm `Y/QG omitempty` từ `qgPresence`; dispatch thêm
   `case "vfx"` → `vfxValidate` → phát cho người cùng khu theo
   `vfxShouldRelay`. Build `dist/` bằng `tsc` như thường lệ.

## Cần đội khác cấp / chưa rõ

- **Map GLB khu phố** (`ong-chu-cho-lon-map.glb`): mái nhà thật của
  model chưa có surfaces — hiện chỉ đúng cho nhà procedural. Đội model
  cần cấp danh sách AABB mái (minX/maxX/minZ/maxZ/topY) của map GLB,
  hoặc xác nhận dùng mái procedural xấp xỉ khi map GLB bật.
- **Mặt nước**: khu phố/chợ chưa có water zone; đạp nước sẵn sàng khi
  có zone (bến sông/biển) hoặc thêm ao/hồ vào một khu.
- Camera khi bay cao: main cần nâng camera theo `qg.y` (hiện camX
  theo x, y cố định) — quyết ở vòng tích hợp để không vỡ khung hình
  mobile.

## Probe sau tích hợp (chưa chạy — chờ nối main)

1. Screenshot: Lv80 bay qua mái nhà phố + đáp mái; combo SSS VFX +
   số sát thương; nút mobile 390 px không tràn; người thứ hai thấy
   mình bay (2 client).
2. FPS 16/32 người trước/sau: dùng `tests/probe-perf.mjs` sẵn có, thêm
   kịch bản cả đám bay + spam combo; kỳ vọng trần hạt tự giảm
   (quality 0/đông 32 ≤77 hạt) giữ FPS không tụt hơn baseline perf.
3. Gian lận thật qua WS: client sửa gửi `y=12,qg=5` ở Lv10 và bay
   30 s ở Lv50 → presence người khác thấy bị kẹp/ép rơi (đã có unit
   test Go tương đương).
