# PvP Combat System Pro — Kiến trúc (một server duy nhất)

## Nguyên tắc chốt với user
- **Một server Go duy nhất**: cùng tiến trình, cùng port 8084, cùng WebSocket,
  cùng account/token/session/save/tiền/kho. Một link host cho game chính +
  battle + 10 khu phố + PvP. Không Node riêng, không port riêng.
- Backend Go + snapshot JSON: PvP lưu `hangrong-pvp.json` riêng
  (`PVP_DATA_FILE`). PostgreSQL chỉ là schema giao kèm (`schema.sql`, 15 bảng)
  cho tương lai phía sau cùng server — hiện **không** chạy Postgres.
- Client không quyết sát thương/máu/thắng/thưởng: server validate tầm/góc/
  hitbox/vật cản/cooldown/energy/stamina/seq, tính damage/crit/evasion,
  phân xử KO/thắng, thưởng idempotency theo `matchId|accountKey`, MMR Elo.

## File mới (phase PvP không sửa file cũ)
| File | Vai trò |
|---|---|
| `server-go/pvp.go` | Engine: skill data-driven 24 skill/12 nhóm, phòng, thách đấu, matchmaking, combat state machine, hitbox/hurtbox, damage calculator, rank/MMR, thưởng, report/block, REST `/pvp/*`, admin + audit, snapshot JSON |
| `server-go/pvp_test.go` | Test thách đấu/KO/thưởng 1 lần, anti-cheat seq/cooldown/tầm/vật cản/dodge, đội không friendly-fire, ranked MMR, quit penalty, REST/admin, load 32 phòng/64 người |
| `mapgame/pvp.html` | Trang PvP: Practice/Training chơi thật offline, panel online thách đấu/phòng/queue/rank/hồ sơ/lịch sử, skill editor, joystick + nút skill, phím PC |
| `mapgame/pvp-skills.js` | Skill data + editor localStorage (test cân bằng Practice) |
| `mapgame/pvp-core.js` | Combat state machine/damage/hitbox phía client cho Practice + dự đoán hiển thị |
| `mapgame/pvp-admin.html` | Admin panel REST (token header, audit) |
| `docs/pvp/*` | Kiến trúc, API/event contracts, schema PostgreSQL, hướng dẫn tích hợp |
| `tests/probe-pvp.mjs`, `tests/run_pvp_tests.py` | QA tự động + runner lưu log |

Lưu ý kiến trúc file client: dùng file phẳng `mapgame/pvp-*.js` thay vì
thư mục `mapgame/pvp/` vì static server hiện chỉ phục vụ file phẳng trong
`mapgame/` — như vậy không cần sửa file cũ để nạp module.

## Chế độ
1v1, Friendly (không thưởng/rank), Ranked (MMR, KO 2), Đội 2v2/3v3,
Guild Battle 3v3 ranked, FFA 8, Sinh tồn vòng bo 8, Practice NPC,
Training bao cát, Spectator (vào phòng khán giả). Tournament bracket:
chưa triển khai vòng loại nhiều trận — ghi rõ CHƯA LÀM, không nút giả.

## Network
- Input sequence chống packet trùng/phát lại; server snapshot `pvpState`
  qua tick 10Hz khi đang đấu; vị trí dùng move chung đã clamp tốc độ
  (chống teleport); reconnect cùng session thay phiên cũ (presence fix);
  AFK cảnh báo 45s/xử thua 75s; quit ranked −15 MMR.
- Prediction/interpolation: client Practice nội suy local; online hiển thị
  snapshot server (chưa có reconciliation đầy đủ — ghi MỘT PHẦN).

## Điểm nối cần phê duyệt
Xem `INTEGRATION.md`: 5 điểm nối tối thiểu ở file cũ. Chưa phê duyệt thì
module chưa chạy online thật; Practice/Training + go test vẫn kiểm chứng
được logic. Không tuyên bố PvP online đã chạy khi chưa nối.
