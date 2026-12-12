package main

import (
	"testing"
	"time"
)

func TestTitlesCurveAndCap(t *testing.T) {
	if len(titleDefs) != 30 {
		t.Fatalf("titles=%d want 30", len(titleDefs))
	}
	if titleDefs[0].level != 1 || titleDefs[len(titleDefs)-1].level != 200 {
		t.Fatalf("title range %d..%d", titleDefs[0].level, titleDefs[len(titleDefs)-1].level)
	}
	acc := &account{Level: 1, Inventory: map[string]int{}}
	// EXP khổng lồ vẫn chặn cấp 200, xp=0.
	addAccountXP(acc, 100000000)
	if acc.Level != 200 || acc.XP != 0 {
		t.Fatalf("cap level=%d xp=%d", acc.Level, acc.XP)
	}
	if equippedTitleID(acc) != "ong-chu-huyen-thoai" {
		t.Fatalf("equipped=%s", equippedTitleID(acc))
	}
	// Đeo danh hiệu cũ đã mở.
	acc.SelectedTitle = "bui-doi-cho-lon"
	if equippedTitleID(acc) != "bui-doi-cho-lon" {
		t.Fatalf("selected old title not equipped")
	}
	// Danh hiệu chưa mở bị gỡ khi normalize.
	acc2 := &account{Level: 5, SelectedTitle: "trum-cho-lon", Inventory: map[string]int{}}
	normalizeLevelXP(acc2)
	if acc2.SelectedTitle != "" || equippedTitleID(acc2) != "bui-doi-tap-su" {
		t.Fatalf("locked title kept: %q %s", acc2.SelectedTitle, equippedTitleID(acc2))
	}
	if xpNeedFor(1) != 80 || xpNeedFor(200) <= xpNeedFor(199) {
		t.Fatalf("xp curve 1=%d 199=%d 200=%d", xpNeedFor(1), xpNeedFor(199), xpNeedFor(200))
	}
}

func TestTitleSelectClaimAndXpGain(t *testing.T) {
	h := newHub(t.TempDir() + "/data.json")
	acc := newAccount("Tester", 0)
	acc.Level = 50
	p := &player{id: "p1", account: acc, hello: true}
	// Chọn danh hiệu đã mở / chưa mở / không tồn tại.
	if r := h.socialTitleSelect(p, clientMsg{ID: "ong-bau-khu-pho"}); r["ok"] != true {
		t.Fatalf("select unlocked: %v", r)
	}
	if r := h.socialTitleSelect(p, clientMsg{ID: "trum-cho-lon"}); r["ok"] == true {
		t.Fatalf("select locked should fail: %v", r)
	}
	if r := h.socialTitleSelect(p, clientMsg{ID: "khong-co"}); r["ok"] == true {
		t.Fatalf("select unknown should fail")
	}
	// Nhận thưởng đúng 1 lần.
	cash0 := acc.Cash
	r := h.socialTitleClaim(p, clientMsg{ID: "ong-bau-khu-pho"})
	if r["ok"] != true || acc.Cash != cash0+130000 {
		t.Fatalf("claim: %v cash=%d", r, acc.Cash)
	}
	if r := h.socialTitleClaim(p, clientMsg{ID: "ong-bau-khu-pho"}); r["ok"] == true || acc.Cash != cash0+130000 {
		t.Fatalf("claim twice: %v cash=%d", r, acc.Cash)
	}
	if r := h.socialTitleClaim(p, clientMsg{ID: "trum-cho-lon"}); r["ok"] == true {
		t.Fatalf("claim locked should fail")
	}
	// xpGain kẹp trần + cooldown + nguồn lạ.
	now := time.Now()
	r = h.socialXpGain(p, clientMsg{Source: "quest", Amount: 99999}, now)
	if r["ok"] != true || r["amount"] != 60 {
		t.Fatalf("xpGain clamp: %v", r)
	}
	if r := h.socialXpGain(p, clientMsg{Source: "quest", Amount: 10}, now.Add(time.Second)); r["ok"] == true {
		t.Fatalf("xpGain cooldown should fail: %v", r)
	}
	if r := h.socialXpGain(p, clientMsg{Source: "hack", Amount: 10}, now); r["ok"] == true {
		t.Fatalf("xpGain unknown source should fail")
	}
}

func TestHelloAdoptProfileAndSellXP(t *testing.T) {
	acc := &account{Level: 3, XP: 10, Inventory: map[string]int{}}
	adoptHelloProfile(acc, 50, 100, "ong-bau-khu-pho")
	if acc.Level != 50 || acc.XP != 100 || acc.SelectedTitle != "ong-bau-khu-pho" {
		t.Fatalf("adopt higher: lv=%d xp=%d title=%q", acc.Level, acc.XP, acc.SelectedTitle)
	}
	// Hello thấp hơn không kéo cấp xuống; vượt 200 bị chặn.
	adoptHelloProfile(acc, 1, 0, "")
	if acc.Level != 50 {
		t.Fatalf("adopt lower lowered level: %d", acc.Level)
	}
	adoptHelloProfile(acc, 999, 999999, "")
	if acc.Level != 200 || acc.XP != 0 {
		t.Fatalf("adopt cap: lv=%d xp=%d", acc.Level, acc.XP)
	}
	// Bán hàng cộng EXP server: 7 EXP/món.
	seller := newAccount("Seller", 0)
	seller.Inventory["tra-da"] = 5
	ok, reason := applyTx(seller, clientMsg{TxID: "t1", Kind: "sell", ItemID: "tra-da", Qty: 2, Amount: 10000}, time.Now())
	if !ok || seller.XP != 14 {
		t.Fatalf("sell xp ok=%v reason=%s xp=%d", ok, reason, seller.XP)
	}
}

func TestGameClockUnified(t *testing.T) {
	dayT, hour := gameClock(time.Unix(0, 0))
	if dayT != 0 || hour != 6 {
		t.Fatalf("epoch clock dayT=%v hour=%v", dayT, hour)
	}
	dayT, hour = gameClock(time.Unix(150, 0))
	if dayT != 0.5 || hour != 14 {
		t.Fatalf("mid clock dayT=%v hour=%v", dayT, hour)
	}
	dayT, _ = gameClock(time.Unix(300, 0))
	if dayT != 0 {
		t.Fatalf("wrap dayT=%v", dayT)
	}
}
