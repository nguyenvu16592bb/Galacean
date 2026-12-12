# AI Neighbor System Pro — tích hợp chung 1 server

Hàng xóm NGƯỜI THẬT là chính: 2 tab cùng máy khác account là hàng xóm
(cùng account = cùng nhà), online máy khác cùng khu/instance lô cạnh nhau
realtime, nhà/gian bền khi offline để thăm/mua theo quyền, vào lại nhận
thông báo + tiền. NPC AI 8 tính cách chỉ bổ sung, UI ghi rõ người thật/NPC.

## File mới (không sửa file cũ)
- `server-go/neighbor_pro.go` (+test), `mapgame/neighborhood.html`,
  `neighbor-core.js`, `neighbor-admin.html`, `docs/neighbor/`,
  `tests/probe-neighbor.mjs`, `run_neighbor_tests.py`
  (file phẳng mapgame/ vì static allowlist; thư mục con cần allowlist riêng)

## 2 điểm nối cần phê duyệt
1. `main.go` mux: `/neighbor/` + `/neighborhood/` → `h.handleNeighborHTTP`
2. `social.go` dispatch: action tiền tố `nb` → `h.neighborLocked`
   (+ readOnly: nbMap/nbNeighbors/nbVisit/nbNotifyList/nbBoardList/nbEventList/nbRankings/nbShowcase/nbMailbox)

Chưa nối: REST 404, action nb* unknown_action, trang báo rõ không giả lập.
Logic kiểm bằng Go test gọi trực tiếp handler cùng hub/account, gồm kịch
bản chủ offline vẫn thăm/mua + vào lại nhận thông báo/tiền.

## API
WS actions: nbMap, nbHouseClaim/Set, nbDecorate, nbNeighbors, nbRequest/
Respond, nbVisit, nbShopBuy, nbHelp, nbGiftMailbox/Mailbox, nbNotifyList/
Read, nbBoardPost/List, nbBuildingDonate, nbEventCreate/List/Join,
nbRankings, nbQuestClaim, nbShowcase. Push: NEIGHBOR_*.
REST: GET /neighborhood/districts, GET /neighbor/house?name=,
GET /neighbor/admin/overview (X-Neighbor-Admin).
Lưu bền: NEIGHBOR_DATA_FILE snapshot JSON; Postgres chỉ schema.sql 24 bảng.
