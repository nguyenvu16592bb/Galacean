# Social System Pro — tích hợp chung 1 server

## Phân tích module sẵn có (nền, không sửa)
| Module cũ | Đã có | Social Pro mở rộng (file mới) |
|---|---|---|
| `server-go/social.go` | bạn bè/chặn/báo cáo, guild cơ bản (leader/officer/member, quỹ), couple + affection, chat kênh world/area/guild/dm, thư + quà đính kèm, chợ ký gửi, feed 30 tin, đánh giá sao, xếp hạng | profile/privacy, presence 9 trạng thái, phân loại/ghi chú bạn, notification center, chat 11 kênh + reply/mention/thu hồi/tìm/read receipt/sticker, group, gift tức thì nối kho, visit quyền, emote 20 + đôi đồng thuận, guild 6 chức vụ/kho/nhiệm vụ, party, relationship, event, feed like/comment, reputation, moderation admin |
| `server-go/main.go` | account (tiền/kho/cấp/danh hiệu), WS, snapshot JSON | dùng chung account; lưu xã hội Pro riêng `SOCIAL_DATA_FILE` (mặc định `./hangrong-social.json`) |
| `mapgame/common.js` | session mỗi tab, `online.social()` | `social.html` dùng chung, area `social` |
| PvP/battle/boss | presence area battle/pvp | presence hiện `in_battle`/`in_shop` theo area thật |

Player ID: tên account (khóa xã hội hiện hành của social.go — giới hạn trùng
tên đã biết: thao tác theo tên nhắm account đăng ký đầu tiên). Không tạo hệ
ID trùng lặp lệch dữ liệu.

## File mới (không sửa file cũ)
- `server-go/social_pro.go`, `server-go/social_pro_test.go`
- `mapgame/social.html`, `mapgame/social-core.js`, `mapgame/social-admin.html`
  (file phẳng vì static allowlist chỉ cho file phẳng trong mapgame/)
- `docs/social/` (file này, API.md, schema.sql 32 bảng)
- `tests/probe-social.mjs`, `tests/run_social_tests.py`

## 3 điểm nối cần phê duyệt (chưa sửa file cũ)
1. `main.go` mux: `mux.HandleFunc("/social/", h.handleSocialProHTTP)`
2. `social.go` dispatch: action tiền tố `soc` → `h.socialProLocked(p,msg,now)`
   (+ thêm readOnly: socProfile/socPresence/socFriends/socNotifyList/socChatList/socGroupList/socFeedList/socEventList/socGuildPro/socRelation)
3. Tùy chọn disconnect: `h.socialProDisconnectLocked(p)` (presence tự hết
   theo kết nối nên không bắt buộc).

Chưa nối: REST `/social/*` 404, action `soc*` trả `unknown_action`;
`social.html` hiện cảnh báo rõ, không dữ liệu giả. Logic đã kiểm bằng
Go test gọi trực tiếp handler (cùng hub/account).

## Vận hành
- Chung tiến trình Go, port 8084, WS, tài khoản/token/session/save.
- `SOCIAL_DATA_FILE` snapshot JSON; `SOCIAL_ADMIN_TOKEN` cho admin.
- PostgreSQL: chỉ schema `schema.sql` + migration khi chuyển DB.
