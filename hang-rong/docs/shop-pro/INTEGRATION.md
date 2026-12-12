# Shop & Neighbor Marketplace Pro — tích hợp chung 1 server

## Phân tích nền tái sử dụng (không sửa)
- Wallet/Inventory: `account.Cash/Inventory` (main.go) — dùng chung, không ví/kho thứ hai.
- Chợ ký gửi cũ: `social.go` marketList/Sell/Buy giữ nguyên; ShopPro thêm
  listing escrow riêng có khóa hàng + ledger.
- Chợ đầu mối client: catalog 26 mặt hàng + icon dự phòng emoji/tên khi
  goods.webp 404 (đã sửa lớp dự phòng); wholesale server giá sỉ trong shoppro.
- Neighbor/Social: presence/friend/notify dùng chung Player ID (tên account).

## File mới
server-go/shoppro_pro.go (+test), mapgame/marketplace.html, shoppro-core.js,
shoppro-admin.html, docs/shop-pro/, tests/probe-shoppro.mjs, run_shoppro_tests.py
(file phẳng mapgame/ vì static allowlist).

## 2 điểm nối cần phê duyệt
1. main.go mux: /shop-pro/ + /marketplace/ → h.handleShopProHTTP
2. social.go dispatch: action tiền tố "shp" → h.shopProLocked
   (+ readOnly: shpMarketSearch/shpHistory/shpNotifyList/shpMyShop)

Chưa nối: REST 404, shp* unknown_action, trang báo rõ không giả lập.
Nguyên tử kiểm bằng Go test: 2 người mua món cuối 1 thành công người sau
không mất tiền, txId trùng chặn, giá thao túng chặn, listing khóa hàng,
auction/trade/order/review-sau-giao-dịch-thật, load 200 giao dịch.

## API
WS: shpShopCreate/Upgrade, shpEmployeeHire, shpWholesale, shpDisplaySet,
shpPricing, shpMarketSearch, shpBuy, shpNpcCustomer, shpListingCreate/Buy/
Cancel, shpAuctionCreate/Bid/Settle, shpTradeCreate/Offer/Lock/Confirm,
shpOrderAdvance, shpReview, shpVoucherClaim, shpHistory, shpNotifyList,
shpMyShop. Push SHOP_SALE. REST GET /marketplace/shops, /shop-pro/shops,
/shop-pro/admin/overview (X-ShopPro-Admin).
