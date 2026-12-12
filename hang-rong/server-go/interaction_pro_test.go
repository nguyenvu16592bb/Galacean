package main

// Test Player Interaction Pro: profile options theo trạng thái/privacy/
// block, gift nguyên tử + idempotency + giới hạn ngày, trade trọn luồng
// vật phẩm+tiền 2 chiều, đổi offer reset lock/confirm, hủy/timeout/
// disconnect không mất đồ, thiếu tiền/hàng bị chặn, txId trùng không
// nhân đôi, spam bị rate-limit.

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func ixTestHub(t *testing.T) (*hub, *player, *player, *player) {
	t.Helper()
	dir := t.TempDir()
	os.Setenv("INTERACTION_DATA_FILE", filepath.Join(dir, "interaction.json"))
	os.Setenv("SOCIAL_DATA_FILE", filepath.Join(dir, "social.json"))
	os.Setenv("NEIGHBOR_DATA_FILE", filepath.Join(dir, "neighbor.json"))
	os.Setenv("SHOPPRO_DATA_FILE", filepath.Join(dir, "shoppro.json"))
	ixMu.Lock()
	ixData = nil
	ixRateAt = map[string][]time.Time{}
	ixMu.Unlock()
	socMu.Lock()
	socData = nil
	socMu.Unlock()
	nbMu.Lock()
	nbData = nil
	nbMu.Unlock()
	shpMu.Lock()
	shpData = nil
	shpMu.Unlock()
	pvp.rooms = map[string]*pvpRoom{}
	pvp.byPlayer = map[string]*pvpRoom{}

	h := newHub(filepath.Join(dir, "data.json"))
	an := addSocialPlayer(h, "ix-an", "k1", "An", "street", 1000000)
	binh := addSocialPlayer(h, "ix-binh", "k2", "Bình", "street", 1000000)
	cuong := addSocialPlayer(h, "ix-cuong", "k3", "Cường", "street", 1000000)
	an.account.Inventory = map[string]int{"tra-da": 20, "banh-mi": 10}
	binh.account.Inventory = map[string]int{"ca-phe": 8, "tra-da": 5}
	cuong.account.Inventory = map[string]int{"tra-da": 3}
	return h, an, binh, cuong
}

func ixDo(t *testing.T, h *hub, p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	t.Helper()
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.interactionLocked(p, msg, now)
}

func ixPayloadMsg(action string, payload map[string]any) clientMsg {
	raw, _ := json.Marshal(payload)
	return clientMsg{Action: action, Payload: raw}
}

func ixProfileOf(t *testing.T, h *hub, p *player, target string, now time.Time) (map[string]any, map[string]any) {
	t.Helper()
	reply, _ := ixDo(t, h, p, clientMsg{Action: "ixProfile", Target: target}, now)
	mustOK(t, reply, "ixProfile "+target)
	return reply["profile"].(map[string]any), reply["options"].(map[string]any)
}

func ixOpenTrade(t *testing.T, h *hub, a, b *player, now time.Time) string {
	t.Helper()
	reply, pushes := ixDo(t, h, a, clientMsg{Action: "ixTradeRequest", Target: b.account.Name}, now)
	mustOK(t, reply, "ixTradeRequest")
	if !hasEvent(pushes, "ixTradeRequested", b.account.Name) {
		t.Fatalf("phải push ixTradeRequested cho %s: %v", b.account.Name, pushEvents(pushes))
	}
	tradeID := reply["tradeId"].(string)
	reply, _ = ixDo(t, h, b, ixPayloadMsg("ixTradeRespond",
		map[string]any{"tradeId": tradeID, "accept": true}), now)
	mustOK(t, reply, "ixTradeRespond accept")
	return tradeID
}

func TestIxProfileOptionsPrivacyBlock(t *testing.T) {
	h, an, binh, cuong := ixTestHub(t)
	now := time.Now()

	// Mặc định: online, được trade/pvp/gift/dm/emote, chưa là bạn.
	prof, opts := ixProfileOf(t, h, an, "Bình", now)
	if prof["status"] != "online" || prof["online"] != true || prof["area"] != "street" {
		t.Fatalf("profile mặc định sai: %v", prof)
	}
	if _, leaked := prof["cash"]; leaked {
		t.Fatal("profile người khác không được lộ tiền")
	}
	if _, leaked := prof["inventory"]; leaked {
		t.Fatal("profile người khác không được lộ kho")
	}
	for _, key := range []string{"canFriend", "canNeighbor", "canPvp", "canTrade",
		"canGift", "canDm", "canVisit", "canEmote"} {
		if opts[key] != true {
			t.Fatalf("%s phải true mặc định: %v", key, opts)
		}
	}
	if opts["canShop"] != false {
		t.Fatalf("chưa có shop thì canShop false: %v", opts)
	}

	// Privacy trade/gift = friends: người lạ bị chặn, bạn bè được.
	reply, _ := ixDo(t, h, binh, ixPayloadMsg("ixPrivacySet", map[string]any{
		"privacy": map[string]any{"trade": "friends", "gift": "friends"}}), now)
	mustOK(t, reply, "ixPrivacySet")
	_, opts = ixProfileOf(t, h, an, "Bình", now)
	if opts["canTrade"] != false || opts["canGift"] != false ||
		opts["reasons"].(map[string]string)["trade"] != "privacy" {
		t.Fatalf("privacy friends phải chặn người lạ: %v", opts)
	}
	an.account.Friends = []string{"Bình"}
	binh.account.Friends = []string{"An"}
	prof, opts = ixProfileOf(t, h, an, "Bình", now)
	if prof["isFriend"] != true || opts["canTrade"] != true || opts["canGift"] != true ||
		opts["canFriend"] != false {
		t.Fatalf("bạn bè phải qua privacy friends: prof=%v opts=%v", prof, opts)
	}
	// ixPrivacyGet trả đúng giá trị đã đặt; giá trị sai bị chặn.
	reply, _ = ixDo(t, h, binh, clientMsg{Action: "ixPrivacyGet"}, now)
	mustOK(t, reply, "ixPrivacyGet")
	if reply["trade"] != "friends" || reply["showOnline"] != "everyone" {
		t.Fatalf("ixPrivacyGet sai: %v", reply)
	}
	reply, _ = ixDo(t, h, binh, ixPayloadMsg("ixPrivacySet",
		map[string]any{"trade": "everybody"}), now)
	if reply["ok"] != false || reply["reason"] != "invalid_privacy" {
		t.Fatalf("privacy sai enum phải bị chặn: %v", reply)
	}

	// showOnline=none: người lạ thấy offline, không trade/emote được.
	ixDo(t, h, binh, ixPayloadMsg("ixPrivacySet",
		map[string]any{"showOnline": "none"}), now)
	prof, opts = ixProfileOf(t, h, cuong, "Bình", now)
	if prof["status"] != "offline" || prof["online"] != false || prof["area"] != "" ||
		opts["canTrade"] != false || opts["canEmote"] != false {
		t.Fatalf("showOnline none phải giấu trạng thái: prof=%v opts=%v", prof, opts)
	}
	ixDo(t, h, binh, ixPayloadMsg("ixPrivacySet",
		map[string]any{"showOnline": "everyone", "trade": "everyone", "gift": "everyone"}), now)

	// Busy (presence Social Pro) -> status busy, không trade/pvp.
	socMu.Lock()
	socProfileOf(socLoadLocked(), "Bình").Presence = "busy"
	socMu.Unlock()
	prof, opts = ixProfileOf(t, h, an, "Bình", now)
	if prof["status"] != "busy" || opts["canTrade"] != false || opts["canPvp"] != false {
		t.Fatalf("busy phải chặn trade/pvp: prof=%v opts=%v", prof, opts)
	}
	socMu.Lock()
	socProfileOf(socLoadLocked(), "Bình").Presence = "online"
	socMu.Unlock()

	// PvP: đang trong phòng đấu -> status pvp.
	pvp.byPlayer[binh.id] = &pvpRoom{phase: "fighting"}
	prof, opts = ixProfileOf(t, h, an, "Bình", now)
	if prof["status"] != "pvp" || opts["canTrade"] != false {
		t.Fatalf("đang PvP phải status pvp: prof=%v opts=%v", prof, opts)
	}
	delete(pvp.byPlayer, binh.id)

	// Block: mọi option tắt, đồng bộ account.Blocked, unblock mở lại.
	reply, _ = ixDo(t, h, an, clientMsg{Action: "ixBlock", Target: "Bình"}, now)
	mustOK(t, reply, "ixBlock")
	if !containsStr(an.account.Blocked, "Bình") || containsStr(an.account.Friends, "Bình") {
		t.Fatalf("block phải đồng bộ account + gỡ bạn: %v %v",
			an.account.Blocked, an.account.Friends)
	}
	prof, opts = ixProfileOf(t, h, an, "Bình", now)
	if prof["blockedByMe"] != true || opts["canTrade"] != false || opts["canGift"] != false ||
		opts["reasons"].(map[string]string)["gift"] != "blocked" {
		t.Fatalf("đã block thì option phải tắt: prof=%v opts=%v", prof, opts)
	}
	prof, _ = ixProfileOf(t, h, binh, "An", now)
	if prof["blockedMe"] != true {
		t.Fatalf("phía bị chặn phải thấy blockedMe: %v", prof)
	}
	reply, _ = ixDo(t, h, an, clientMsg{Action: "ixUnblock", Target: "Bình"}, now)
	mustOK(t, reply, "ixUnblock")
	if containsStr(an.account.Blocked, "Bình") {
		t.Fatal("unblock phải gỡ khỏi account.Blocked")
	}
}

func TestIxGiftAtomicIdempotentDailyLimit(t *testing.T) {
	h, an, binh, _ := ixTestHub(t)
	now := time.Date(2026, 12, 12, 12, 0, 0, 0, time.Local) // giữa ngày: không qua nửa đêm

	// Tặng vật phẩm + tiền + thiệp: trừ/cộng khớp, push GIFT_RECEIVED.
	reply, pushes := ixDo(t, h, an, ixPayloadMsg("ixGift", map[string]any{
		"target": "Bình", "itemId": "tra-da", "qty": 5, "cash": 50000,
		"card": "sinh-nhat", "message": "Chúc mừng!", "txId": "gift-1"}), now)
	mustOK(t, reply, "ixGift")
	if an.account.Cash != 950000 || binh.account.Cash != 1050000 ||
		an.account.Inventory["tra-da"] != 15 || binh.account.Inventory["tra-da"] != 10 {
		t.Fatalf("gift chuyển sai: cashAn=%d cashBinh=%d invAn=%d invBinh=%d",
			an.account.Cash, binh.account.Cash,
			an.account.Inventory["tra-da"], binh.account.Inventory["tra-da"])
	}
	if an.account.Friendliness["Bình"] != 3 || binh.account.Friendliness["An"] != 3 {
		t.Fatal("gift phải tăng Friendliness cả hai phía")
	}
	found := false
	for _, ev := range pushEvents(pushes) {
		if ev["event"] == "ixGiftReceived" && ev["eventName"] == "GIFT_RECEIVED" {
			found = true
		}
	}
	if !found {
		t.Fatalf("phải push ixGiftReceived/GIFT_RECEIVED: %v", pushEvents(pushes))
	}

	// txId trùng: ok duplicate, không chuyển lần hai.
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixGift", map[string]any{
		"target": "Bình", "itemId": "tra-da", "qty": 5, "cash": 50000,
		"txId": "gift-1"}), now)
	if reply["duplicate"] != true || an.account.Cash != 950000 ||
		binh.account.Inventory["tra-da"] != 10 {
		t.Fatalf("gift txId trùng không được nhân đôi: %v", reply)
	}

	// Thiếu hàng: chặn toàn bộ, tiền không bị trừ một phần.
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixGift", map[string]any{
		"target": "Bình", "itemId": "tra-da", "qty": 99, "cash": 10000,
		"txId": "gift-2"}), now)
	if reply["ok"] != false || reply["reason"] != "insufficient_inventory" ||
		an.account.Cash != 950000 || binh.account.Cash != 1050000 {
		t.Fatalf("thiếu hàng phải hủy nguyên tử: %v cashAn=%d", reply, an.account.Cash)
	}
	// Thiếu tiền, quà rỗng, tự tặng: chặn.
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixGift", map[string]any{
		"target": "Bình", "cash": 999999, "txId": "gift-3"}), now)
	if reply["reason"] != "insufficient_cash" {
		t.Fatalf("thiếu tiền phải chặn: %v", reply)
	}
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixGift", map[string]any{
		"target": "Bình", "txId": "gift-4"}), now)
	if reply["reason"] != "empty_gift" {
		t.Fatalf("quà rỗng phải chặn: %v", reply)
	}
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixGift", map[string]any{
		"target": "An", "cash": 1000, "txId": "gift-5"}), now)
	if reply["reason"] != "self" {
		t.Fatalf("tự tặng phải chặn: %v", reply)
	}

	// Lịch sử hai phía thấy đúng chiều.
	reply, _ = ixDo(t, h, binh, clientMsg{Action: "ixGiftHistory"}, now)
	hist := reply["history"].([]map[string]any)
	if len(hist) != 1 || hist[0]["direction"] != "received" || hist[0]["card"] != "sinh-nhat" {
		t.Fatalf("gift history phía nhận sai: %v", hist)
	}

	// Giới hạn ngày: đã tặng 1, tặng thiệp thêm tới trần 20 rồi bị chặn.
	for i := 0; i < ixGiftDailyMaxCount-1; i++ {
		at := now.Add(time.Duration(i+1) * 13 * time.Second) // né rate 10/phút
		reply, _ = ixDo(t, h, an, ixPayloadMsg("ixGift", map[string]any{
			"target": "Bình", "card": "thiep",
			"txId": fmt.Sprintf("gift-day-%d", i)}), at)
		mustOK(t, reply, fmt.Sprintf("gift ngày %d", i))
	}
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixGift", map[string]any{
		"target": "Bình", "card": "thiep", "txId": "gift-day-over"}),
		now.Add(6*time.Minute))
	if reply["ok"] != false || reply["reason"] != "daily_limit" {
		t.Fatalf("quá trần quà/ngày phải chặn: %v", reply)
	}
}

func TestIxTradeFullFlowTwoWay(t *testing.T) {
	h, an, binh, cuong := ixTestHub(t)
	now := time.Now()
	tradeID := ixOpenTrade(t, h, an, binh, now)

	// Đang giao dịch: profile thấy trading, người thứ ba không mời được.
	prof, opts := ixProfileOf(t, h, cuong, "Bình", now)
	if prof["status"] != "trading" || opts["canTrade"] != false {
		t.Fatalf("đang trade phải status trading: prof=%v opts=%v", prof, opts)
	}
	reply, _ := ixDo(t, h, cuong, clientMsg{Action: "ixTradeRequest", Target: "Bình"}, now)
	if reply["ok"] != false || reply["reason"] != "target_trading" {
		t.Fatalf("mời người đang trade phải chặn: %v", reply)
	}

	// Offer hai chiều: An 5 trà đá + 100k <-> Bình 3 cà phê + 30k.
	reply, pushes := ixDo(t, h, an, ixPayloadMsg("ixTradeOffer", map[string]any{
		"tradeId": tradeID, "items": map[string]int{"tra-da": 5}, "cash": 100000}), now)
	mustOK(t, reply, "offer An")
	if !hasEvent(pushes, "ixTradeUpdated", "Bình") {
		t.Fatalf("đổi offer phải push ixTradeUpdated: %v", pushEvents(pushes))
	}
	reply, _ = ixDo(t, h, binh, ixPayloadMsg("ixTradeOffer", map[string]any{
		"tradeId": tradeID, "items": map[string]int{"ca-phe": 3}, "cash": 30000}), now)
	mustOK(t, reply, "offer Bình")

	// Confirm trước khi lock đủ: chặn.
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixTradeConfirm",
		map[string]any{"tradeId": tradeID, "txId": "cf-early"}), now)
	if reply["ok"] != false || reply["reason"] != "not_locked" {
		t.Fatalf("confirm khi chưa lock phải chặn: %v", reply)
	}
	ixDo(t, h, an, ixPayloadMsg("ixTradeLock", map[string]any{"tradeId": tradeID}), now)
	reply, _ = ixDo(t, h, binh, ixPayloadMsg("ixTradeLock",
		map[string]any{"tradeId": tradeID}), now)
	mustOK(t, reply, "lock Bình")
	if reply["bothLocked"] != true {
		t.Fatalf("cả hai lock phải bothLocked: %v", reply)
	}

	// An confirm trước: chờ; Bình confirm: chốt nguyên tử.
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixTradeConfirm",
		map[string]any{"tradeId": tradeID, "txId": "cf-an"}), now)
	mustOK(t, reply, "confirm An")
	if reply["waitingPeer"] != true || an.account.Cash != 1000000 {
		t.Fatalf("confirm một phía chưa được chuyển đồ: %v cash=%d", reply, an.account.Cash)
	}
	reply, pushes = ixDo(t, h, binh, ixPayloadMsg("ixTradeConfirm",
		map[string]any{"tradeId": tradeID, "txId": "cf-binh"}), now)
	mustOK(t, reply, "confirm Bình chốt")
	if reply["completed"] != true {
		t.Fatalf("cả hai confirm phải completed: %v", reply)
	}
	// An: 1.000.000 -100.000 +30.000; Bình ngược lại. Kho khớp hai chiều.
	if an.account.Cash != 930000 || binh.account.Cash != 1070000 {
		t.Fatalf("tiền sau trade sai: An=%d Bình=%d", an.account.Cash, binh.account.Cash)
	}
	if an.account.Inventory["tra-da"] != 15 || an.account.Inventory["ca-phe"] != 3 ||
		binh.account.Inventory["tra-da"] != 10 || binh.account.Inventory["ca-phe"] != 5 {
		t.Fatalf("kho sau trade sai: An=%v Bình=%v",
			an.account.Inventory, binh.account.Inventory)
	}
	found := false
	for _, ev := range pushEvents(pushes) {
		if ev["event"] == "ixTradeCompleted" && ev["eventName"] == "TRADE_COMPLETED" {
			found = true
		}
	}
	if !found {
		t.Fatalf("phải push ixTradeCompleted/TRADE_COMPLETED: %v", pushEvents(pushes))
	}

	// Confirm lại cùng txId / phiên đã chốt: duplicate, không nhân đôi.
	reply, _ = ixDo(t, h, binh, ixPayloadMsg("ixTradeConfirm",
		map[string]any{"tradeId": tradeID, "txId": "cf-binh"}), now)
	if reply["duplicate"] != true || binh.account.Cash != 1070000 ||
		an.account.Inventory["ca-phe"] != 3 {
		t.Fatalf("txId trùng không được chốt lần hai: %v", reply)
	}

	// Lịch sử giao dịch có bản ghi completed.
	reply, _ = ixDo(t, h, an, clientMsg{Action: "ixTradeHistory"}, now)
	hist := reply["history"].([]*ixTradeRecord)
	if len(hist) != 1 || hist[0].Status != "completed" || hist[0].CashA != 100000 {
		t.Fatalf("trade history sai: %+v", hist)
	}
	// Hết phiên: status về online.
	prof, _ = ixProfileOf(t, h, cuong, "Bình", now)
	if prof["status"] != "online" {
		t.Fatalf("trade xong status phải online: %v", prof)
	}
}

func TestIxTradeOfferChangeResetsConfirmAndCancelSafe(t *testing.T) {
	h, an, binh, _ := ixTestHub(t)
	now := time.Now()
	tradeID := ixOpenTrade(t, h, an, binh, now)
	ixDo(t, h, an, ixPayloadMsg("ixTradeOffer", map[string]any{
		"tradeId": tradeID, "items": map[string]int{"banh-mi": 2}, "cash": 0}), now)
	ixDo(t, h, an, ixPayloadMsg("ixTradeLock", map[string]any{"tradeId": tradeID}), now)
	ixDo(t, h, binh, ixPayloadMsg("ixTradeLock", map[string]any{"tradeId": tradeID}), now)
	reply, _ := ixDo(t, h, an, ixPayloadMsg("ixTradeConfirm",
		map[string]any{"tradeId": tradeID, "txId": "cf-1"}), now)
	mustOK(t, reply, "confirm An trước khi đổi offer")

	// Bình đổi offer phút chót: lock + confirm cả hai bị reset.
	reply, _ = ixDo(t, h, binh, ixPayloadMsg("ixTradeOffer", map[string]any{
		"tradeId": tradeID, "items": map[string]int{"ca-phe": 1}, "cash": 5000}), now)
	mustOK(t, reply, "Bình đổi offer")
	trade := reply["trade"].(map[string]any)
	if trade["lockA"] != false || trade["lockB"] != false ||
		trade["confirmA"] != false || trade["confirmB"] != false {
		t.Fatalf("đổi offer phải reset lock/confirm cả hai: %v", trade)
	}
	reply, _ = ixDo(t, h, binh, ixPayloadMsg("ixTradeConfirm",
		map[string]any{"tradeId": tradeID, "txId": "cf-2"}), now)
	if reply["ok"] != false || reply["reason"] != "not_locked" {
		t.Fatalf("sau reset confirm phải bị chặn not_locked: %v", reply)
	}

	// Hủy: không ai mất đồ/tiền.
	reply, pushes := ixDo(t, h, an, ixPayloadMsg("ixTradeCancel",
		map[string]any{"tradeId": tradeID}), now)
	mustOK(t, reply, "ixTradeCancel")
	if !hasEvent(pushes, "ixTradeCancelled", "Bình") {
		t.Fatalf("hủy phải push ixTradeCancelled: %v", pushEvents(pushes))
	}
	if an.account.Cash != 1000000 || binh.account.Cash != 1000000 ||
		an.account.Inventory["banh-mi"] != 10 || binh.account.Inventory["ca-phe"] != 8 {
		t.Fatalf("hủy trade không được mất đồ: An=%d/%v Bình=%d/%v",
			an.account.Cash, an.account.Inventory, binh.account.Cash, binh.account.Inventory)
	}
	reply, _ = ixDo(t, h, an, clientMsg{Action: "ixTradeState"}, now)
	if reply["trade"] != nil {
		t.Fatalf("hủy xong không còn phiên mở: %v", reply)
	}
}

func TestIxTradeInsufficientAtSettleAndOfferValidation(t *testing.T) {
	h, an, binh, _ := ixTestHub(t)
	now := time.Now()
	tradeID := ixOpenTrade(t, h, an, binh, now)

	// Offer vượt sở hữu/tiền: chặn ngay khi đặt.
	reply, _ := ixDo(t, h, an, ixPayloadMsg("ixTradeOffer", map[string]any{
		"tradeId": tradeID, "items": map[string]int{"tra-da": 100}}), now)
	if reply["reason"] != "insufficient_inventory" {
		t.Fatalf("offer thiếu hàng phải chặn: %v", reply)
	}
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixTradeOffer", map[string]any{
		"tradeId": tradeID, "cash": 2000000}), now)
	if reply["reason"] != "insufficient_cash" {
		t.Fatalf("offer thiếu tiền phải chặn: %v", reply)
	}

	// Offer hợp lệ, lock đủ, rồi An tiêu mất tiền ngoài phiên -> chốt bị
	// hủy an toàn, hàng của Bình không chuyển.
	ixDo(t, h, an, ixPayloadMsg("ixTradeOffer", map[string]any{
		"tradeId": tradeID, "items": map[string]int{"tra-da": 5}, "cash": 900000}), now)
	ixDo(t, h, binh, ixPayloadMsg("ixTradeOffer", map[string]any{
		"tradeId": tradeID, "items": map[string]int{"ca-phe": 2}, "cash": 0}), now)
	ixDo(t, h, an, ixPayloadMsg("ixTradeLock", map[string]any{"tradeId": tradeID}), now)
	ixDo(t, h, binh, ixPayloadMsg("ixTradeLock", map[string]any{"tradeId": tradeID}), now)
	an.account.Cash = 100000 // đã tiêu ở nơi khác sau khi lock
	ixDo(t, h, an, ixPayloadMsg("ixTradeConfirm",
		map[string]any{"tradeId": tradeID, "txId": "cf-a"}), now)
	reply, pushes := ixDo(t, h, binh, ixPayloadMsg("ixTradeConfirm",
		map[string]any{"tradeId": tradeID, "txId": "cf-b"}), now)
	if reply["ok"] != false || reply["reason"] != "insufficient_cash" {
		t.Fatalf("chốt thiếu tiền phải hủy: %v", reply)
	}
	if !hasEvent(pushes, "ixTradeCancelled", "An") {
		t.Fatalf("hủy khi chốt phải push cả hai: %v", pushEvents(pushes))
	}
	if an.account.Inventory["tra-da"] != 20 || binh.account.Inventory["ca-phe"] != 8 ||
		binh.account.Cash != 1000000 {
		t.Fatalf("hủy khi chốt không được chuyển gì: An=%v Bình=%d/%v",
			an.account.Inventory, binh.account.Cash, binh.account.Inventory)
	}
}

func TestIxTradeDeclineTimeoutDisconnect(t *testing.T) {
	h, an, binh, _ := ixTestHub(t)
	now := time.Now()

	// Từ chối: phiên đóng, mời lại được.
	reply, _ := ixDo(t, h, an, clientMsg{Action: "ixTradeRequest", Target: "Bình"}, now)
	mustOK(t, reply, "mời trade")
	tradeID := reply["tradeId"].(string)
	reply, pushes := ixDo(t, h, binh, ixPayloadMsg("ixTradeRespond",
		map[string]any{"tradeId": tradeID, "accept": false}), now)
	mustOK(t, reply, "từ chối trade")
	if !hasEvent(pushes, "ixTradeDeclined", "An") {
		t.Fatalf("từ chối phải push ixTradeDeclined: %v", pushEvents(pushes))
	}

	// Timeout lời mời (60s): action ix* kế tiếp quét và đóng phiên.
	reply, _ = ixDo(t, h, an, clientMsg{Action: "ixTradeRequest", Target: "Bình"},
		now.Add(2*time.Second))
	mustOK(t, reply, "mời lại")
	tradeID = reply["tradeId"].(string)
	reply, pushes = ixDo(t, h, an, ixPayloadMsg("ixTradeState",
		map[string]any{"tradeId": tradeID}), now.Add(2*time.Minute))
	mustOK(t, reply, "state sau timeout")
	if reply["trade"].(map[string]any)["status"] != "expired" ||
		!hasEvent(pushes, "ixTradeExpired", "Bình") {
		t.Fatalf("quá hạn phải expired + push: %v %v", reply, pushEvents(pushes))
	}

	// Disconnect giữa phiên open: action kế tiếp hủy an toàn, không mất đồ.
	tradeID = ixOpenTrade(t, h, an, binh, now.Add(3*time.Minute))
	ixDo(t, h, an, ixPayloadMsg("ixTradeOffer", map[string]any{
		"tradeId": tradeID, "items": map[string]int{"tra-da": 5}, "cash": 50000}),
		now.Add(3*time.Minute))
	h.mu.Lock()
	delete(h.players, binh.id)
	h.mu.Unlock()
	reply, pushes = ixDo(t, h, an, ixPayloadMsg("ixTradeState",
		map[string]any{"tradeId": tradeID}), now.Add(3*time.Minute+time.Second))
	if reply["trade"].(map[string]any)["status"] != "cancelled" ||
		!hasEvent(pushes, "ixTradeCancelled", "An") {
		t.Fatalf("disconnect phải hủy phiên: %v %v", reply, pushEvents(pushes))
	}
	if an.account.Cash != 1000000 || an.account.Inventory["tra-da"] != 20 {
		t.Fatal("disconnect hủy phiên không được mất đồ")
	}
}

func TestIxEmoteInviteReportSpamRateLimit(t *testing.T) {
	h, an, binh, _ := ixTestHub(t)
	now := time.Now()

	reply, pushes := ixDo(t, h, an, clientMsg{
		Action: "ixEmote", Target: "Bình", Kind: "wave"}, now)
	mustOK(t, reply, "ixEmote")
	if !hasEvent(pushes, "ixEmoteReceived", "Bình") {
		t.Fatalf("emote phải push cho target: %v", pushEvents(pushes))
	}
	reply, _ = ixDo(t, h, an, clientMsg{
		Action: "ixEmote", Target: "Bình", Kind: "kick"}, now)
	if reply["reason"] != "invalid_kind" {
		t.Fatalf("emote sai kind phải chặn: %v", reply)
	}
	// Spam emote cùng thời điểm: trần 3/10s theo cặp.
	blocked := false
	for i := 0; i < 6; i++ {
		reply, _ = ixDo(t, h, an, clientMsg{
			Action: "ixEmote", Target: "Bình", Kind: "dance"}, now)
		if reply["ok"] == false && reply["reason"] == "rate_limit" {
			blocked = true
		}
	}
	if !blocked {
		t.Fatal("spam emote phải bị rate_limit")
	}

	reply, pushes = ixDo(t, h, an, clientMsg{
		Action: "ixInvite", Target: "Bình", Kind: "area", Area: "pho-co"}, now)
	mustOK(t, reply, "ixInvite")
	if !hasEvent(pushes, "ixInviteReceived", "Bình") {
		t.Fatalf("invite phải push: %v", pushEvents(pushes))
	}

	// Report: lưu nhật ký + rate limit theo cặp 1/giờ.
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixReport", map[string]any{
		"target": "Bình", "reason": "spam", "detail": "rao hàng liên tục"}), now)
	mustOK(t, reply, "ixReport")
	if binh.account.Reports != 1 {
		t.Fatal("report phải tăng bộ đếm của target")
	}
	reply, _ = ixDo(t, h, an, ixPayloadMsg("ixReport", map[string]any{
		"target": "Bình", "reason": "spam"}), now)
	if reply["reason"] != "rate_limit" {
		t.Fatalf("report trùng cặp phải rate_limit: %v", reply)
	}

	// Spam mời trade (bị từ chối liên tục): trần 3/phút theo cặp.
	blocked = false
	for i := 0; i < 6; i++ {
		reply, _ = ixDo(t, h, an, clientMsg{Action: "ixTradeRequest", Target: "Bình"}, now)
		if reply["ok"] == false && reply["reason"] == "rate_limit" {
			blocked = true
			break
		}
		mustOK(t, reply, "mời trade spam vòng")
		ixDo(t, h, binh, ixPayloadMsg("ixTradeRespond", map[string]any{
			"tradeId": reply["tradeId"], "accept": false}), now)
	}
	if !blocked {
		t.Fatal("spam mời trade phải bị rate_limit")
	}
}

func TestIxDispatchViaSocialLocked(t *testing.T) {
	h, an, _, _ := ixTestHub(t)
	reply, _ := doSocial(t, h, an, clientMsg{Action: "ixProfile", Target: "Bình"})
	mustOK(t, reply, "dispatch ix qua socialLocked")
	if reply["profile"] == nil || reply["options"] == nil {
		t.Fatalf("ixProfile qua dispatch thiếu profile/options: %v", reply)
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "ixNope"})
	if reply["ok"] != false || reply["reason"] != "unknown_action" {
		t.Fatalf("action ix lạ phải unknown_action: %v", reply)
	}
}
