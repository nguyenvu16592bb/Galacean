# Bang Hội + Cờ Bang — Contract & tích hợp (giai đoạn 1)

Module mới, **chưa nối dispatch/client chính** (đội model đang tích hợp
`src/main.ts`/`index.html`). Không tự push.

- Server: `server-go/guild_pro.go` + `guild_pro_test.go` (9 test).
- Client dùng chung: `mapgame/guild-core.js` (panel quản lý bang mobile,
  nhãn/chip/cache presence) + trang `mapgame/guild.html`
  (online thật; `?demo=1` dữ liệu mẫu có nhãn + phố đông mẫu để kiểm UI).
- Cờ 3D + nhãn: `src/world/guild-flag.ts` (cờ sóng sau lưng/gian/trụ sở,
  nhãn xếp tầng LOD, CSS nhãn).
- Schema tương lai: `docs/guild/schema.sql`.

**Hiện trạng thật:** server chạy Go + snapshot JSON riêng
`GUILD_DATA_FILE` (mặc định `./hangrong-guild.json`, atomic tmp+rename,
0600) trên cùng server Go chung — không PostgreSQL. Guild cũ
(`h.guilds`, `account.Guild`, action `guildCreate/Join/Leave/Donate/
Promote/List/Info/Chat`) và `socGuildPro` (roles/warehouse) **giữ
nguyên, đồng bộ 2 chiều**: gd* ghi ngược guild cũ + `account.Guild` +
gương kho/chức soc; thay đổi qua hệ cũ/soc được hấp thụ ở lần gd* kế
tiếp (kho soc chênh lệch được nhận nguyên trạng, không nhân đôi).
Chưa probe client thật/FPS điện thoại vì chưa nối dispatch (probe hiện
tại: Go test + trang demo 390px, xem mục cuối).

## Hệ bang (server quyết mọi số)

- Tạo (500k) / vào tự do / nộp đơn duyệt / mời / rời / giải tán (quỹ
  chia đều, kho về bang chủ) / đổi tên (phí quỹ 1tr, cập nhật mọi khóa).
- Chức vụ 5 bậc: 👑 bang chủ / ⭐ phó / 🏮 trưởng lão / ⚔️ tinh anh /
  🧺 thành viên + ma trận quyền (mời, duyệt, kick, bổ nhiệm, cờ, thông
  báo, cài đặt, rút quỹ, lấy kho, thách chiến, kỷ luật, trụ sở).
  Phó không tạo phó/không đụng chức ≥ mình; bang chủ rời phải chuyển
  quyền trước.
- Cấp bang 1–200 từ EXP (đóng góp 1.000đ = 1 EXP, nhiệm vụ, chiến
  thắng); bang cũ khởi tạo EXP từ cấp quỹ cũ nên không tụt cấp. Hạng
  bang đổi màu tên: Thường → Xanh lá (10) → Xanh dương (25) → Tím (50)
  → Vàng (80) → Đỏ (120) → Huyền thoại (170).
- Quỹ: đóng 1k–100tr/lần; rút chỉ bang chủ/phó, trần ≤80%/50% quỹ/lần
  + trần ngày cho phó, ghi nhật ký + thông báo quản trị còn lại.
- Kho bang: gửi/lấy validate món/số lượng/sức chứa; trần lấy/ngày theo
  chức (thành viên 20, tinh anh 100, trưởng lão+ 500).
- Nhiệm vụ bang ngày (6) + tuần (4): tiến độ cả bang (đóng góp, kho,
  chat, bán hàng, PvP, boss, chiến), thưởng tiền **trả từ quỹ** + EXP
  bang, mỗi người 1 lần/kỳ. Phúc lợi ngày/tuần theo cấp + chức, trả từ
  quỹ. Trụ sở 0–20 nâng bằng quỹ + cấp bang, tăng sức chứa thành
  viên (30→200) và kho.
- Kỷ luật: cảnh cáo (3 lần → cấm chat 1h), cấm chat, kick + cấm vào
  lại 24h, cấm dài hạn/gỡ cấm. Chat bang lưu 100 tin, thông báo lưu
  50/người. Nhật ký quỹ/kho/thành viên/chiến/cờ/trụ sở/nhiệm vụ/phúc
  lợi/kỷ luật + lịch sử đóng góp từng người.
- Chiến bang/tranh khu: thách + ký quỹ (100k–50tr/bên), chấp nhận
  trong 24h, trận 30 phút, thắng nhận 90% tổng cược + khu vực + EXP,
  hòa hoàn 45%/bên; khu có chủ bảo vệ 24h sau khi đổi chủ; chiếm khu
  trống 100k quỹ (cấp bang ≥5). Điểm client khai bị kẹp 1–10 +
  cooldown 60s + phải đứng đúng khu; điểm thật từ battle/PvP/boss qua
  hook nội bộ (dưới đây).
- Xếp hạng bang theo cấp/EXP, quỹ, thành viên, chiến thắng, điểm chiến.
- **Idempotency:** action tiền/kho/chiến/cờ/đổi tên/trụ sở **bắt buộc
  `txId`** (thiếu → `tx_required`; gửi lại → `duplicate:true`, không
  trừ/cộng lần hai). Client `guild-core.js` tự sinh txId.

## Cờ bang + nhãn hiển thị

- Cờ tùy chỉnh: 20 màu chính/phụ, 20 huy hiệu biểu tượng, 10 viền +
  8 họa tiết **mở theo cấp bang** (server validate), bật/tắt cờ sau
  lưng; đổi cờ phí quỹ 20k, push `gdFlagChanged` + `gdPresence` cho
  mọi người online thấy ngay.
- Nhãn trên đầu xếp tầng không chồng chữ: dòng bang (chip cờ +
  `[Tên bang] LvX` + icon chức, màu theo hạng bang) / danh hiệu /
  `Lv + tên`. LOD đông người (`labelLodFor`/`gdLabelLod`, khớp ngưỡng
  `detailDist` hiện tại): gần đủ 3 dòng, xa bỏ danh hiệu, rất xa/đông
  1 dòng chip+Lv+tên, ngoài tầm ẩn; cùng bang/bạn bè được ưu tiên 1
  bậc; chữ mobile nhỏ + ellipsis + `body.crowded` thu hẹp thêm.
- Cờ 3D (`buildGuildFlag`): cột + vải plane phân đoạn sóng vertex,
  texture canvas vẽ cờ (màu/họa tiết/viền/huy hiệu/tên), cache
  texture/material theo `flagKey`; preset `back` (sau lưng), `stall`
  (gian hàng), `hq` (trụ sở/nhà bang), `banner` (cờ dọc mặt tiền).
  `flagDetailFor`: gần sóng đủ, xa sóng thưa, rất xa/đông ẩn cờ lưng
  (nhãn vẫn còn chip) để FPS không tụt.
- Hiện mọi nơi qua `guildSummary`: nhãn phố, battle/PvP/boss (chip +
  dòng bang cạnh tên), bảng tương tác/hồ sơ (`gdProfileHtml`), chat
  (`gdChatPrefixHtml`), xếp hạng, gian hàng/hàng xóm (chip + cờ gian).

## Contract gd* (WS social hiện có)

Client gửi `online.social(action, {payload: {...}})` — tham số nằm
trong `payload` (server cũng nhận trường phẳng tương đương). Reply
`socialResult` như hệ cũ; lỗi `ok:false, reason` (bảng dịch tiếng Việt
`GD_REASON_LABEL` trong guild-core.js). Action ghi trả thêm `cash`,
`guildSummary` của người gọi.

| Nhóm | Action |
|---|---|
| Đọc | `gdCatalog`, `gdList{q,sort,limit}`, `gdRankings{sort}`, `gdMy`, `gdInfo{name}`, `gdSummary{target}`, `gdPresence`, `gdChatList`, `gdNotifyList`, `gdHistory{kind,limit}`, `gdContribHistory{target}`, `gdTerritories`, `gdWars{kind:"mine"}` |
| Thành viên | `gdCreate{name,desc,joinMode,flag,txId}`, `gdJoin{name}`, `gdApply{name,text}`, `gdApplyRespond{id,accept}`, `gdInvite{target}`, `gdInviteRespond{id\|name,accept}`, `gdLeave`, `gdDisband{confirm}`, `gdRename{name,txId}` |
| Chức/kỷ luật | `gdRoleSet{target,role}`, `gdTransferLeader{target}`, `gdKick{target,reason}`, `gdDiscipline{target,kind:warn\|mute\|unmute\|ban\|unban,qty}` |
| Cờ/cài đặt | `gdFlagSet{flag,txId}`, `gdNoticeSet{notice,desc}`, `gdSettings{joinMode,minLevel}` |
| Quỹ/kho | `gdDonate{amount,txId}`, `gdFundWithdraw{amount,reason,txId}`, `gdWarehouseDeposit{itemId,qty,txId}`, `gdWarehouseWithdraw{itemId,qty,txId}` |
| Nhiệm vụ/phúc lợi/trụ sở | `gdQuestClaim{questId,txId}`, `gdWelfareClaim{kind:day\|week,txId}`, `gdHQUpgrade{txId}` |
| Chat/thông báo | `gdChat{text}`, `gdNotifyRead{id}` |
| Chiến/khu | `gdTerritoryTake{area,txId}`, `gdWarDeclare{target,area,stake,txId}`, `gdWarRespond{warId,accept,txId}`, `gdWarScore{warId,points}` |

Push (`type:"social"`): `gdPresence{name,guildSummary}` (mọi người
online khi đổi bang/cờ/chức/cấp), `gdFlagChanged`, `gdChat{from,role,
text,guildSummary}`, `gdNotify`, `gdLevelUp`, `gdMemberJoined`,
`gdNotice`, `gdHQUpgraded`, `gdWarStarted`.

`guildSummary` (presence/nhãn/chat/hồ sơ/xếp hạng):
`{name, level, role, roleLabel, tier, nameColor, flag{color,color2,
emblem,border,pattern,showBack}, flagRev, emblemIcon, members,
hqLevel, welfarePct}` — client chỉ vẽ lại khi `flagRev`/khóa đổi.

## Điểm nối cần điều phối phê duyệt (chưa sửa file cũ)

1. **`server-go/social.go` dispatch — 1 điểm:**
   ```go
   case strings.HasPrefix(msg.Action, "gd"):
       reply, pushes = h.guildLocked(p, msg, now)
   ```
   Thêm vào `readOnlyActions`: các action đọc ở bảng trên (hoặc dùng
   sẵn map `gdReadOnly` trong guild_pro.go). Thêm `"gd"` vào
   `savePushActions` nếu muốn push `saveUpdated` (không bắt buộc —
   module tự `markDirtyLocked` + push `gdPresence`).
2. **Presence snapshot** (`server-go/main.go`): `playerJSON` thêm
   `GuildSummary map[string]any \`json:"guildSummary,omitempty"\``;
   trong `player.json()` gán `h.gdPresenceSummaryLocked(p.account)`
   (nil khi không bang → omitempty, không tốn băng thông; đã có đường
   nhanh tránh đồng bộ lại toàn bộ thành viên mỗi snapshot 10Hz).
   Welcome/account cũng nên kèm `guildSummary` của chính mình.
3. **Client phố `src/main.ts`:**
   - Chèn `GUILD_LABEL_CSS` (guild-flag.ts) 1 lần; nhãn mình + remote
     dùng `buildNameplateHtml({name, level, titleName/Icon/Color,
     guild: summary, couple, lod})`, khóa vẽ lại `nameplateKey(...)`
     (thay `titleLabelHtml` hiện tại, giữ nguyên class title/name).
     LOD nhãn từ `labelLodFor({dist: distP, crowd, sameGuild, quality})`
     cạnh LOD actor hiện có; lod 3 → ẩn nhãn.
   - Cờ sau lưng: mỗi remote + mình 1 `buildGuildFlag(engine,
     parts.root, summary, "back", phase)`; `setSummary` khi snapshot/
     push `gdPresence` đổi `flagRev`; `update(time, flagDetailFor(...))`
     throttle theo phase như hào quang; `setDetail(0)` khi xa/đông;
     destroy cùng actor. Cờ gian: preset `stall` gắn cart/gian của
     chủ gian có bang; cờ nhà/trụ sở: preset `hq`/`banner`.
   - Nạp panel như interact-core: `import("../mapgame/guild-core.js")`
     → `createGuildUI({online, fmt, toast, myName: () => store.s.name,
     onSyncAccount, onPresence: (name, summary) => cập nhật nhãn/cờ
     remote ngay})`; nút menu "🏮 Bang hội" mở `open()`; push chuyển
     vào `handlePush(msg)` trong handler social hiện có.
   - Chat: tiền tố `gdChatPrefixHtml(summaryOf(from))` trước tên người
     gửi (cache từ snapshot/push; thiếu thì `gdSummary{target}`).
4. **Bảng tương tác/hồ sơ** (interact-core): dòng bang dùng
   `gdProfileHtml(summary)` (presence truyền vào `openPlayer` thêm
   `guildSummary`, hoặc gọi `gdSummary{target}`); thêm nút "🏮 Bang
   hội" mở panel + "⚔️ Thách chiến bang" khi cả hai có bang.
5. **Battle/PvP/boss/đường phố:** tên đấu thủ kèm chip/dòng bang từ
   `gdPresence` (trang phụ không có snapshot phố) hoặc `gdSummary`;
   khi thắng trận/hạ boss gọi hook server (dưới `hub.mu`):
   ```go
   h.gdQuestProgressLocked(acc.Guild, "battleWin", 1, now) // hoặc "boss"
   h.gdWarScoreLocked(acc, area, points, now)              // điểm chiến thật
   ```
   Bán hàng thành công: `gdQuestProgressLocked(acc.Guild, "sell", qty, now)`
   (đồng thời cân nhắc cộng `guild.SoldProgress` cũ ở cùng điểm).
6. **Gian hàng/hàng xóm/nhà:** chip cờ + tên bang của chủ gian/chủ nhà
   từ `gdSummary{target}`; cờ 3D preset `stall`/`banner` trên gian/nhà
   của thành viên bang; trụ sở bang hiển thị cờ `hq` + tên bang màu hạng.
7. **Railway:** thêm env `GUILD_DATA_FILE=/data/hangrong-guild.json`
   (cùng Volume `/data` với save chính) trước khi đẩy, nếu không file
   nằm thư mục làm việc và mất khi redeploy.

## Kiểm thử đã chạy (giai đoạn 1)

- `go test -run TestGd` — 9/9 PASS: tạo/cờ/presence/đồng bộ guild cũ,
  gia nhập mở/đơn/mời, chức vụ/quyền/kỷ luật/kick/chuyển bang chủ,
  quỹ/rút/idempotency, kho + gương soc, nhiệm vụ/phúc lợi/trụ sở,
  chiến bang/tranh khu/xếp hạng, đổi tên/giải tán/hấp thụ guild cũ,
  cấp/catalog/lưu bền nạp lại.
- `tsc --noEmit` toàn project sạch (guild-flag.ts).
- Probe `tests/probe-guild.mjs`: trang demo 390px — panel các tab, cờ
  xem trước sóng, phố đông mẫu 24 nhãn LOD, không tràn ngang, FPS rAF.
  Screenshot `shots/guild-*.png`.
- **Sau tích hợp dispatch + presence:** chạy lại probe với 2 client
  thật (đổi cờ/vào bang người kia thấy nhãn + cờ sau lưng ngay), phố
  đông 16/32 người đo FPS trước/sau, kiểm điện thoại thật 390px.
