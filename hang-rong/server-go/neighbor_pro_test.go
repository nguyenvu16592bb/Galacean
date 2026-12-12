package main

// Test Neighbor Pro: người thật 2 account hàng xóm nhà cạnh nhau, thăm/mua
// khi chủ offline + thông báo/tiền khi vào lại, trang trí chủ mới sửa,
// giúp đỡ chống farm, quan hệ, công trình/sự kiện/nhiệm vụ, load số thật.

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func nbTestHub(t *testing.T) (*hub, *player, *player) {
	t.Helper()
	os.Setenv("NEIGHBOR_DATA_FILE", filepath.Join(t.TempDir(), "neighbor.json"))
	nbMu.Lock()
	nbData = nil
	nbMu.Unlock()
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "s-an", "k1", "An", "street", 2000000)
	binh := addSocialPlayer(h, "s-binh", "k2", "Bình", "street", 2000000)
	binh.account.Inventory["tra-da"] = 20
	return h, an, binh
}

func nbDo(t *testing.T, h *hub, p *player, msg clientMsg, now time.Time) map[string]any {
	t.Helper()
	h.mu.Lock()
	reply, _ := h.neighborLocked(p, msg, now)
	h.mu.Unlock()
	return reply
}

func TestNeighborRealPlayersVisitShopOffline(t *testing.T) {
	h, an, binh := nbTestHub(t)
	now := time.Now()
	reply := nbDo(t, h, an, clientMsg{Action: "nbHouseClaim", Channel: "pho-co", ID: "nha-pho"}, now)
	mustOK(t, reply, "An mua nhà")
	reply = nbDo(t, h, binh, clientMsg{Action: "nbHouseClaim", Channel: "pho-co", ID: "ki-ot"}, now)
	mustOK(t, reply, "Bình mua nhà cạnh An")
	houseB := reply["house"].(map[string]any)
	if houseB["lot"].(int) != 1 || houseB["isNpc"] != false {
		t.Fatalf("nhà hàng xóm người thật phải lô cạnh nhau: %v", houseB)
	}
	// Kết hàng xóm 2 chiều.
	nbDo(t, h, an, clientMsg{Action: "nbRequest", Target: "Bình"}, now)
	reply = nbDo(t, h, binh, clientMsg{Action: "nbRequestRespond", Target: "An", Accept: true}, now)
	mustOK(t, reply, "nhận hàng xóm")
	// Bình offline (xóa kết nối): An vẫn thăm + mua gian được.
	delete(h.players, binh.id)
	reply = nbDo(t, h, an, clientMsg{Action: "nbVisit", Target: "Bình"}, now)
	mustOK(t, reply, "thăm nhà khi chủ offline")
	if reply["house"].(map[string]any)["online"] != false {
		t.Fatal("presence phải offline khi Bình thoát")
	}
	cashA, cashB := an.account.Cash, binh.account.Cash
	reply = nbDo(t, h, an, clientMsg{Action: "nbShopBuy", Target: "Bình",
		ItemID: "tra-da", Qty: 5}, now)
	mustOK(t, reply, "mua gian hàng xóm offline")
	if an.account.Cash != cashA-15000 || binh.account.Cash != cashB+15000 ||
		an.account.Inventory["tra-da"] < 5 || binh.account.Inventory["tra-da"] != 15 {
		t.Fatalf("giao dịch nguyên tử sai: A %d->%d B %d->%d invB=%d",
			cashA, an.account.Cash, cashB, binh.account.Cash, binh.account.Inventory["tra-da"])
	}
	// Bình vào lại: nhận thông báo bán hàng + tiền đúng.
	h.players[binh.id] = binh
	reply = nbDo(t, h, binh, clientMsg{Action: "nbNotifyList"}, now)
	if reply["unread"].(int) < 1 {
		t.Fatalf("vào lại phải có thông báo: %v", reply)
	}
	// Giúp đỡ + chống farm cùng ngày.
	reply = nbDo(t, h, an, clientMsg{Action: "nbHelp", Target: "Bình", ID: "tuoi-cay"}, now)
	mustOK(t, reply, "giúp tưới cây")
	reply = nbDo(t, h, an, clientMsg{Action: "nbHelp", Target: "Bình", ID: "tuoi-cay"}, now)
	if reply["ok"] != false {
		t.Fatal("giúp cùng task/ngày phải chặn farm")
	}
	// Nhiệm vụ hàng xóm.
	reply = nbDo(t, h, an, clientMsg{Action: "nbQuestClaim"}, now)
	mustOK(t, reply, "nhiệm vụ hàng xóm")
}

func TestNeighborDecorateOwnerOnlyAndCommunity(t *testing.T) {
	h, an, binh := nbTestHub(t)
	now := time.Now()
	nbDo(t, h, an, clientMsg{Action: "nbHouseClaim", Channel: "lang-que", ID: "nha-vuon"}, now)
	reply := nbDo(t, h, an, clientMsg{Action: "nbDecorate", ID: "place",
		Text: "🏮 Đèn lồng", Qty: 0}, now)
	mustOK(t, reply, "trang trí")
	reply = nbDo(t, h, an, clientMsg{Action: "nbDecorate", ID: "place",
		Text: "🪴 Chậu cây", Qty: 0}, now)
	if reply["ok"] != false {
		t.Fatal("chồng ô grid phải chặn")
	}
	// Khách không sửa đồ chủ.
	reply = nbDo(t, h, binh, clientMsg{Action: "nbDecorate", ID: "place",
		Target: "An", Text: "🪴 Chậu cây", Qty: 1}, now)
	if reply["ok"] != false {
		t.Fatal("khách sửa nhà chủ phải chặn")
	}
	// Quyền thăm nobody.
	nbDo(t, h, an, clientMsg{Action: "nbHouseSet", ID: "visitPerm", Channel: "nobody"}, now)
	reply = nbDo(t, h, binh, clientMsg{Action: "nbVisit", Target: "An"}, now)
	if reply["ok"] != false || reply["reason"] != "visit_closed" {
		t.Fatalf("visitPerm nobody phải chặn: %v", reply)
	}
	// Công trình + sự kiện + bảng tin + xếp hạng.
	reply = nbDo(t, h, an, clientMsg{Action: "nbBuildingDonate", Channel: "lang-que",
		Text: "🌳 Công viên", Cash: 100000}, now)
	mustOK(t, reply, "quyên công trình")
	reply = nbDo(t, h, an, clientMsg{Action: "nbEventCreate", Channel: "lang-que",
		Text: "Hội chợ phố"}, now)
	eid := reply["event"].(*nbEvent).ID
	reply = nbDo(t, h, binh, clientMsg{Action: "nbEventJoin", ID: eid}, now)
	mustOK(t, reply, "tham gia sự kiện khu")
	nbDo(t, h, an, clientMsg{Action: "nbBoardPost", Text: "Chào cả xóm!"}, now)
	reply = nbDo(t, h, binh, clientMsg{Action: "nbRankings"}, now)
	mustOK(t, reply, "xếp hạng")
	reply = nbDo(t, h, binh, clientMsg{Action: "nbNeighbors"}, now)
	if len(reply["npcs"].([]map[string]any)) != 8 {
		t.Fatal("NPC bổ sung phải đủ 8 tính cách")
	}
	// REST districts + admin.
	req := httptest.NewRequest(http.MethodGet, "/neighborhood/districts", nil)
	rec := httptest.NewRecorder()
	h.handleNeighborHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("REST districts phải 200, got %d", rec.Code)
	}
}

func TestNeighborLoad(t *testing.T) {
	h, an, _ := nbTestHub(t)
	now := time.Now()
	nbDo(t, h, an, clientMsg{Action: "nbHouseClaim", Channel: "pho-co", ID: "phong-tro"}, now)
	start := time.Now()
	for i := 0; i < 200; i++ {
		nbDo(t, h, an, clientMsg{Action: "nbMap", Channel: "pho-co"}, now)
		nbDo(t, h, an, clientMsg{Action: "nbNeighbors"}, now)
		_ = fmt.Sprint(i)
	}
	t.Logf("load neighbor: 200 map + 200 neighbors trong %v", time.Since(start))
}
