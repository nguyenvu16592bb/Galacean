package main

// Test ShopPro: MVP 10 bước nguyên tử, 2 người mua món cuối 1 thành công,
// ghi trùng chặn, giá client thao túng chặn, listing escrow, auction,
// trade khóa/xác nhận lại, order/delivery, review sau giao dịch thật, load.

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func shpTestHub(t *testing.T) (*hub, *player, *player, *player) {
	t.Helper()
	os.Setenv("SHOPPRO_DATA_FILE", filepath.Join(t.TempDir(), "shoppro.json"))
	shpMu.Lock()
	shpData = nil
	shpMu.Unlock()
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "s-an", "k1", "An", "street", 2000000)
	binh := addSocialPlayer(h, "s-binh", "k2", "Bình", "street", 2000000)
	cuong := addSocialPlayer(h, "s-cuong", "k3", "Cường", "street", 2000000)
	return h, an, binh, cuong
}

func shpDo(t *testing.T, h *hub, p *player, msg clientMsg, now time.Time) map[string]any {
	t.Helper()
	h.mu.Lock()
	reply, _ := h.shopProLocked(p, msg, now)
	h.mu.Unlock()
	return reply
}

func TestShopProMVPAtomicLastItem(t *testing.T) {
	h, an, binh, cuong := shpTestHub(t)
	now := time.Now()
	// A tạo shop -> nhập sỉ -> trưng bày giá -> B tìm -> B mua.
	reply := shpDo(t, h, an, clientMsg{Action: "shpShopCreate", ID: "sap-cho",
		Text: "Sạp trà đá An", Channel: "pho-co"}, now)
	mustOK(t, reply, "tạo shop")
	reply = shpDo(t, h, an, clientMsg{Action: "shpWholesale", ItemID: "tra-da",
		Qty: 10, TxID: "ws-1"}, now)
	mustOK(t, reply, "nhập sỉ")
	reply = shpDo(t, h, an, clientMsg{Action: "shpDisplaySet", ItemID: "tra-da",
		Channel: "do-uong", Qty: 1, Cash: 3000}, now)
	mustOK(t, reply, "trưng bày 1 món cuối")
	reply = shpDo(t, h, binh, clientMsg{Action: "shpMarketSearch", Channel: "best-deals"}, now)
	if fmt.Sprint(reply["results"]) == "[]" {
		t.Fatal("marketplace phải thấy hàng")
	}
	cashA, cashB, cashC := an.account.Cash, binh.account.Cash, cuong.account.Cash
	reply = shpDo(t, h, binh, clientMsg{Action: "shpBuy", Target: "An",
		ItemID: "tra-da", Qty: 1, TxID: "buy-1"}, now)
	mustOK(t, reply, "B mua món cuối")
	// C mua món cuối còn lại: hết hàng, không mất tiền.
	reply = shpDo(t, h, cuong, clientMsg{Action: "shpBuy", Target: "An",
		ItemID: "tra-da", Qty: 1, TxID: "buy-2"}, now)
	if reply["ok"] != false || cuong.account.Cash != cashC {
		t.Fatalf("2 người mua món cuối: người sau phải fail không mất tiền: %v", reply)
	}
	// Ghi trùng txId bị chặn, không trừ tiền lần 2.
	reply = shpDo(t, h, binh, clientMsg{Action: "shpBuy", Target: "An",
		ItemID: "tra-da", Qty: 1, TxID: "buy-1"}, now)
	if reply["duplicate"] != true || binh.account.Cash != cashB-3000 ||
		an.account.Cash != cashA+3000 {
		t.Fatalf("idempotency sai: %v A=%d B=%d", reply, an.account.Cash, binh.account.Cash)
	}
	// Thông báo + lịch sử + review sau giao dịch thật.
	reply = shpDo(t, h, an, clientMsg{Action: "shpNotifyList"}, now)
	if reply["unread"].(int) < 1 {
		t.Fatal("người bán phải nhận thông báo")
	}
	reply = shpDo(t, h, binh, clientMsg{Action: "shpReview", Target: "An", Qty: 5,
		Text: "Trà ngon", TxID: "buy-1"}, now)
	mustOK(t, reply, "review sau giao dịch thật")
	reply = shpDo(t, h, cuong, clientMsg{Action: "shpReview", Target: "An", Qty: 1}, now)
	if reply["ok"] != false {
		t.Fatal("review không giao dịch thật phải chặn")
	}
	// Giá thao túng bị chặn.
	reply = shpDo(t, h, an, clientMsg{Action: "shpDisplaySet", ItemID: "tra-da",
		Channel: "do-uong", Qty: 1, Cash: 999999}, now)
	if reply["ok"] != false || reply["reason"] != "price_manipulation" {
		t.Fatalf("giá thao túng phải chặn: %v", reply)
	}
}

func TestShopProListingAuctionTradeOrder(t *testing.T) {
	h, an, binh, _ := shpTestHub(t)
	now := time.Now()
	an.account.Inventory["banh-mi"] = 10
	// Listing escrow: khóa hàng, mua nguyên tử.
	reply := shpDo(t, h, an, clientMsg{Action: "shpListingCreate", ItemID: "banh-mi",
		Qty: 4, Cash: 15000}, now)
	lid := reply["listing"].(*shpListing).ID
	if an.account.Inventory["banh-mi"] != 6 {
		t.Fatal("listing phải khóa hàng khỏi kho")
	}
	reply = shpDo(t, h, binh, clientMsg{Action: "shpListingBuy", ID: lid, TxID: "lst-1"}, now)
	mustOK(t, reply, "mua listing")
	if binh.account.Inventory["banh-mi"] < 4 {
		t.Fatal("người mua phải nhận hàng listing")
	}
	// Auction: đặt giá + chốt.
	reply = shpDo(t, h, an, clientMsg{Action: "shpAuctionCreate", ItemID: "banh-mi",
		Qty: 2, Cash: 20000}, now)
	aid := reply["auction"].(*shpAuction).ID
	reply = shpDo(t, h, binh, clientMsg{Action: "shpAuctionBid", ID: aid, Cash: 25000}, now)
	mustOK(t, reply, "đặt giá")
	reply = shpDo(t, h, an, clientMsg{Action: "shpAuctionSettle", ID: aid}, now)
	if reply["sold"] != true {
		t.Fatalf("chốt đấu giá sai: %v", reply)
	}
	// Trade: offer -> khóa 2 bên -> đổi offer hủy khóa -> khóa lại -> xác nhận.
	binh.account.Inventory["tra-da"] = 10
	reply = shpDo(t, h, an, clientMsg{Action: "shpTradeCreate", Target: "Bình"}, now)
	tid := reply["trade"].(*shpTrade).ID
	shpDo(t, h, an, clientMsg{Action: "shpTradeOffer", ID: tid, ItemID: "banh-mi", Qty: 1}, now)
	shpDo(t, h, binh, clientMsg{Action: "shpTradeOffer", ID: tid, ItemID: "tra-da", Qty: 2}, now)
	shpDo(t, h, an, clientMsg{Action: "shpTradeLock", ID: tid}, now)
	reply = shpDo(t, h, binh, clientMsg{Action: "shpTradeOffer", ID: tid, ItemID: "tra-da", Qty: 3}, now)
	if reply["trade"].(*shpTrade).LockA {
		t.Fatal("đổi offer phải hủy khóa cả 2")
	}
	shpDo(t, h, an, clientMsg{Action: "shpTradeLock", ID: tid}, now)
	shpDo(t, h, binh, clientMsg{Action: "shpTradeLock", ID: tid}, now)
	shpDo(t, h, an, clientMsg{Action: "shpTradeConfirm", ID: tid}, now)
	reply = shpDo(t, h, binh, clientMsg{Action: "shpTradeConfirm", ID: tid}, now)
	if !reply["trade"].(*shpTrade).Done {
		t.Fatal("trade phải hoàn tất sau 2 xác nhận")
	}
	// NPC customer + order advance.
	shpDo(t, h, an, clientMsg{Action: "shpShopCreate", ID: "xe-day", Text: "Xe An"}, now)
	an.account.Inventory["tra-da"] = 5
	shpDo(t, h, an, clientMsg{Action: "shpDisplaySet", ItemID: "tra-da",
		Channel: "do-uong", Qty: 5, Cash: 3000}, now)
	reply = shpDo(t, h, an, clientMsg{Action: "shpNpcCustomer"}, now)
	mustOK(t, reply, "khách NPC mua")
	// REST shops.
	req := httptest.NewRequest(http.MethodGet, "/marketplace/shops", nil)
	rec := httptest.NewRecorder()
	h.handleShopProHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("REST marketplace phải 200, got %d", rec.Code)
	}
}

func TestShopProLoad(t *testing.T) {
	h, an, binh, _ := shpTestHub(t)
	now := time.Now()
	shpDo(t, h, an, clientMsg{Action: "shpShopCreate", ID: "sap-cho", Text: "Sạp An"}, now)
	shpDo(t, h, an, clientMsg{Action: "shpWholesale", ItemID: "tra-da", Qty: 500, TxID: "ws-load"}, now)
	shpDo(t, h, an, clientMsg{Action: "shpDisplaySet", ItemID: "tra-da",
		Channel: "do-uong", Qty: 500, Cash: 3000}, now)
	start := time.Now()
	for i := 0; i < 200; i++ {
		shpDo(t, h, binh, clientMsg{Action: "shpBuy", Target: "An", ItemID: "tra-da",
			Qty: 1, TxID: fmt.Sprintf("load-%d", i)}, now)
	}
	t.Logf("load shoppro: 200 giao dịch nguyên tử trong %v", time.Since(start))
}
