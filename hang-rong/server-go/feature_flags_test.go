package main

// Test công tắc tạm tắt chat + giao dịch (feature_flags.go).
// TestMain seed CHAT_ENABLED/TRADE_ENABLED=1 để suite cũ (chat/trade)
// vẫn chạy như trước; test ở đây tự tắt/bật qua setFeaturesLocked.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMain(m *testing.M) {
	_ = os.Setenv("CHAT_ENABLED", "1")
	_ = os.Setenv("TRADE_ENABLED", "1")
	os.Exit(m.Run())
}

func featTestHub(t *testing.T) (*hub, *player, *player) {
	t.Helper()
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	mk := func(id, name string) *player {
		acc := newAccount(name, 0)
		acc.Cash = 1000000
		h.accounts["k-"+id] = acc
		p := &player{id: id, name: name, hello: true, account: acc, accountKey: "k-" + id}
		h.players[id] = p
		return p
	}
	return h, mk("p1", "An"), mk("p2", "Binh")
}

func TestFeatureFlagsDefaultOffAndPersist(t *testing.T) {
	dir := t.TempDir()
	// Không env seed + chưa có file -> mặc định TẮT cả hai.
	t.Setenv("CHAT_ENABLED", "")
	t.Setenv("TRADE_ENABLED", "")
	t.Setenv("FEATURE_FLAGS_FILE", "")
	h := newHub(filepath.Join(dir, "data.json"))
	if h.featChat || h.featTrade {
		t.Fatalf("mặc định phải tắt chat+giao dịch, got chat=%v trade=%v", h.featChat, h.featTrade)
	}
	// Bật chat, giữ giao dịch tắt -> bền qua hub mới (restart).
	on := true
	h.mu.Lock()
	h.setFeaturesLocked(&on, nil, time.Now())
	h.mu.Unlock()
	h2 := newHub(filepath.Join(dir, "data.json"))
	if !h2.featChat || h2.featTrade {
		t.Fatalf("restart phải giữ chat=bật trade=tắt, got chat=%v trade=%v", h2.featChat, h2.featTrade)
	}
}

func TestFeatureGateBlocksChatAndTrade(t *testing.T) {
	h, a, b := featTestHub(t)
	off := false
	h.mu.Lock()
	h.setFeaturesLocked(&off, &off, time.Now())
	// Chat mọi kênh + giao dịch mọi bước đều bị từ chối đúng lý do.
	for _, act := range []string{"chatChannel", "guildChat", "socChatSend",
		"gdChat", "arenaChat", "pvpChat", "nbBoardPost", "feedPost"} {
		reply, _ := h.socialLocked(a, clientMsg{Action: act, Text: "hi", Target: b.account.Name}, time.Now())
		if reply["ok"] != false || reply["reason"] != "chat_disabled" {
			t.Fatalf("%s phải bị chat_disabled, got %v", act, reply)
		}
	}
	for _, act := range []string{"ixTradeRequest", "ixTradeRespond", "ixTradeOffer",
		"ixTradeLock", "ixTradeConfirm", "shpTradeCreate", "shpTradeOffer",
		"shpTradeLock", "shpTradeConfirm"} {
		reply, _ := h.socialLocked(a, clientMsg{Action: act, Target: b.account.Name}, time.Now())
		if reply["ok"] != false || reply["reason"] != "trade_disabled" {
			t.Fatalf("%s phải bị trade_disabled, got %v", act, reply)
		}
	}
	// Hủy giao dịch + đọc trạng thái vẫn qua được cổng (không bị chặn).
	if _, blocked := h.featureGateLocked("ixTradeCancel"); blocked {
		t.Fatal("ixTradeCancel không được bị chặn")
	}
	if _, blocked := h.featureGateLocked("socChatList"); blocked {
		t.Fatal("đọc lịch sử chat không được bị chặn")
	}
	// Bán hàng hệ thống không bị ảnh hưởng: featState đọc được, bật lại
	// thì cổng mở.
	reply, _ := h.socialLocked(a, clientMsg{Action: "featState"}, time.Now())
	if reply["ok"] != true || reply["chatEnabled"] != false {
		t.Fatalf("featState sai: %v", reply)
	}
	on := true
	h.setFeaturesLocked(&on, &on, time.Now())
	if _, blocked := h.featureGateLocked("socChatSend"); blocked {
		t.Fatal("bật lại chat thì không được chặn nữa")
	}
	if _, blocked := h.featureGateLocked("ixTradeRequest"); blocked {
		t.Fatal("bật lại giao dịch thì không được chặn nữa")
	}
	h.mu.Unlock()
}

func TestFeatureTradeOffCancelsOpenTrades(t *testing.T) {
	h, a, b := featTestHub(t)
	// Mở phiên ix trade thật khi đang bật.
	h.mu.Lock()
	reply, _ := h.socialLocked(a, clientMsg{Action: "ixTradeRequest", Target: b.account.Name}, time.Now())
	if reply["ok"] != true {
		h.mu.Unlock()
		t.Fatalf("mở trade khi bật phải ok: %v", reply)
	}
	cashA, cashB := a.account.Cash, b.account.Cash
	off := false
	pushes := h.setFeaturesLocked(nil, &off, time.Now())
	h.mu.Unlock()
	if len(pushes) == 0 {
		t.Fatal("tắt giao dịch phải push hủy phiên đang dở")
	}
	ixMu.Lock()
	st := ixLoadLocked()
	for _, tr := range st.Trades {
		if tr.open() {
			ixMu.Unlock()
			t.Fatalf("phiên trade %s vẫn mở sau khi tắt giao dịch", tr.ID)
		}
	}
	ixMu.Unlock()
	if a.account.Cash != cashA || b.account.Cash != cashB {
		t.Fatal("hủy phiên không được đụng tiền")
	}
}

func TestFeatureHTTP(t *testing.T) {
	h, _, _ := featTestHub(t)
	// GET trạng thái.
	rec := httptest.NewRecorder()
	h.handleFeaturesHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/features", nil))
	var state map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &state); err != nil || state["ok"] != true {
		t.Fatalf("GET /api/features sai: %s", rec.Body.String())
	}
	// POST tắt cả hai (chưa đặt FEATURE_ADMIN_KEY -> không cần khóa).
	rec = httptest.NewRecorder()
	h.handleFeaturesHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/features",
		strings.NewReader(`{"chatEnabled":false,"tradeEnabled":false}`)))
	if err := json.Unmarshal(rec.Body.Bytes(), &state); err != nil ||
		state["chatEnabled"] != false || state["tradeEnabled"] != false {
		t.Fatalf("POST tắt sai: %s", rec.Body.String())
	}
	// Đặt khóa admin: POST không khóa bị 403, đúng khóa thì qua.
	t.Setenv("FEATURE_ADMIN_KEY", "khoa-test")
	rec = httptest.NewRecorder()
	h.handleFeaturesHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/features",
		strings.NewReader(`{"chatEnabled":true}`)))
	if rec.Code != http.StatusForbidden {
		t.Fatalf("POST không khóa phải 403, got %d", rec.Code)
	}
	rec = httptest.NewRecorder()
	h.handleFeaturesHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/features",
		strings.NewReader(`{"chatEnabled":true,"adminKey":"khoa-test"}`)))
	if err := json.Unmarshal(rec.Body.Bytes(), &state); err != nil || state["chatEnabled"] != true {
		t.Fatalf("POST đúng khóa sai: %s", rec.Body.String())
	}
}
