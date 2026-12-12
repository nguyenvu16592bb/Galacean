package main

// Test đánh nhau đường phố theo SESSION (mapgame/battle.html):
// thách/chấp nhận, đánh trúng, đỡ giảm 70%, né miễn, cooldown, hụt tầm,
// KO thưởng đúng 1 lần, 2 session cùng account, ngắt kết nối đối thủ thắng.

import (
	"path/filepath"
	"testing"
	"time"
)

func doSocialAt(t *testing.T, h *hub, p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	t.Helper()
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.socialLocked(p, msg, now)
}

func streetFoeHP(t *testing.T, reply map[string]any) float64 {
	t.Helper()
	state, ok := reply["state"].(map[string]any)
	if !ok {
		t.Fatalf("reply thiếu state: %v", reply)
	}
	foe, ok := state["foe"].(map[string]any)
	if !ok {
		t.Fatalf("state thiếu foe: %v", state)
	}
	hp, _ := foe["hp"].(float64)
	return hp
}

func TestStreetChallengeHitGuardDodgeKORewardOnce(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "s-an", "k1", "An", "battle", 500000)
	binh := addSocialPlayer(h, "s-binh", "k2", "Bình", "battle", 500000)
	an.x, an.z = 0, 0.4
	binh.x, binh.z = 1.2, 0.4
	now := time.Now()
	strong := &battleStats{Damage: 20, Defense: 5, Health: 50}
	weak := &battleStats{Damage: 10, Defense: 0, Health: 30}

	// Thách: chờ + push cho đối thủ.
	reply, pushes := doSocialAt(t, h, an, clientMsg{Action: "streetChallenge",
		TargetSession: binh.id, Stats: strong}, now)
	mustOK(t, reply, "streetChallenge chờ")
	if reply["action"] != "streetWaiting" || !hasEvent(pushes, "streetChallenge", "Bình") {
		t.Fatalf("phải streetWaiting + push thách: %v", reply)
	}
	// Chấp nhận: vào trận, cả 2 nhận streetStarted.
	reply, pushes = doSocialAt(t, h, binh, clientMsg{Action: "streetChallenge",
		TargetSession: an.id, Accept: true, Stats: weak}, now)
	mustOK(t, reply, "streetChallenge chấp nhận")
	if reply["action"] != "streetStarted" ||
		!hasEvent(pushes, "streetStarted", "An") || !hasEvent(pushes, "streetStarted", "Bình") {
		t.Fatalf("phải streetStarted cho cả 2: %v", reply)
	}

	// Bình đỡ, An đấm: dmg 20 -> giảm 70% còn 6, HP 30 -> 24.
	reply, _ = doSocialAt(t, h, binh, clientMsg{Action: "streetGuard", Move: "guard"}, now)
	mustOK(t, reply, "streetGuard")
	reply, pushes = doSocialAt(t, h, an, clientMsg{Action: "streetHit", Move: "punch"}, now)
	mustOK(t, reply, "streetHit bị đỡ")
	if reply["blocked"] != true || streetFoeHP(t, reply) != 24 {
		t.Fatalf("đỡ phải giảm 70%% (HP 24): %v", reply)
	}
	if !hasEvent(pushes, "streetState", "An") || !hasEvent(pushes, "streetState", "Bình") {
		t.Fatal("cả 2 phải nhận streetState")
	}
	// Đấm ngay lại: cooldown.
	reply, _ = doSocialAt(t, h, an, clientMsg{Action: "streetHit", Move: "punch"}, now)
	if reply["ok"] != false || reply["reason"] != "cooldown" {
		t.Fatalf("đấm liên tục phải cooldown: %v", reply)
	}
	// Bình né, An đấm sau cooldown: miễn sát thương.
	now = now.Add(600 * time.Millisecond)
	reply, _ = doSocialAt(t, h, binh, clientMsg{Action: "streetGuard", Move: "dodge"}, now)
	mustOK(t, reply, "streetGuard dodge")
	reply, _ = doSocialAt(t, h, an, clientMsg{Action: "streetHit", Move: "punch"}, now)
	mustOK(t, reply, "streetHit bị né")
	if reply["dodged"] != true || streetFoeHP(t, reply) != 24 {
		t.Fatalf("né phải miễn sát thương (HP vẫn 24): %v", reply)
	}
	// Ngoài tầm: đá hụt, HP không đổi.
	now = now.Add(time.Second)
	binh.x = 12
	reply, _ = doSocialAt(t, h, an, clientMsg{Action: "streetHit", Move: "kick"}, now)
	mustOK(t, reply, "streetHit hụt tầm")
	if reply["miss"] != true || streetFoeHP(t, reply) != 24 {
		t.Fatalf("ngoài tầm phải miss: %v", reply)
	}
	// Vào tầm, chiêu đặc biệt KO: thưởng đúng 1 lần.
	binh.x = 1.2
	now = now.Add(time.Second)
	reply, pushes = doSocialAt(t, h, an, clientMsg{Action: "streetHit", Move: "special"}, now)
	mustOK(t, reply, "streetHit KO")
	if reply["ko"] != true || streetFoeHP(t, reply) != 0 {
		t.Fatalf("chiêu phải KO: %v", reply)
	}
	if an.account.Cash != 530000 || an.account.Reputation != 3 || an.account.BattleWins != 1 {
		t.Fatalf("thưởng KO sai: cash=%d rep=%d wins=%d",
			an.account.Cash, an.account.Reputation, an.account.BattleWins)
	}
	if !hasEvent(pushes, "streetState", "Bình") {
		t.Fatal("người thua phải nhận streetState finished")
	}
	// Đánh tiếp sau KO: không trận, không thưởng lần 2.
	reply, _ = doSocialAt(t, h, an, clientMsg{Action: "streetHit", Move: "punch"},
		now.Add(2*time.Second))
	if reply["ok"] != false || reply["reason"] != "no_match" {
		t.Fatalf("sau KO phải no_match: %v", reply)
	}
	if an.account.Cash != 530000 || an.account.BattleWins != 1 {
		t.Fatalf("thưởng bị cộng 2 lần: cash=%d wins=%d", an.account.Cash, an.account.BattleWins)
	}
}

func TestStreetBothChallengeStartsAndLeaveForfeits(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "s-an", "k1", "An", "battle", 500000)
	binh := addSocialPlayer(h, "s-binh", "k2", "Bình", "battle", 500000)
	stats := &battleStats{Damage: 10, Defense: 5, Health: 60}
	reply, _ := doSocial(t, h, an, clientMsg{Action: "streetChallenge",
		TargetSession: binh.id, Stats: stats})
	mustOK(t, reply, "thách 1")
	// Cả 2 cùng bấm thách nhau (không cần accept) -> vào trận.
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "streetChallenge",
		TargetSession: an.id, Stats: stats})
	mustOK(t, reply, "thách ngược")
	if reply["action"] != "streetStarted" {
		t.Fatalf("thách ngược phải vào trận: %v", reply)
	}
	// Rời trận = thua, đối thủ nhận thưởng.
	reply, pushes := doSocial(t, h, binh, clientMsg{Action: "streetLeave"})
	mustOK(t, reply, "streetLeave")
	if an.account.Cash != 530000 || an.account.BattleWins != 1 {
		t.Fatalf("đối thủ rời trận phải thắng + thưởng: cash=%d wins=%d",
			an.account.Cash, an.account.BattleWins)
	}
	if !hasEvent(pushes, "streetState", "An") {
		t.Fatal("người thắng phải nhận streetState")
	}
}

func TestStreetSameAccountTwoSessions(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	tabA := addSocialPlayer(h, "s-tab-a", "shared", "Bé Ba", "battle", 500000)
	tabB := addSocialPlayer(h, "s-tab-b", "shared2", "Bé Ba", "battle", 500000)
	// Cùng token -> chung account (như handleHello), khác session.
	tabB.account = tabA.account
	tabB.accountKey = tabA.accountKey
	tabA.x, tabB.x = 0, 1.2
	strong := &battleStats{Damage: 40, Defense: 5, Health: 60}
	weak := &battleStats{Damage: 5, Defense: 0, Health: 20}

	reply, _ := doSocial(t, h, tabA, clientMsg{Action: "streetChallenge",
		TargetSession: tabB.id, Stats: strong})
	mustOK(t, reply, "2 tab cùng account thách nhau không bị chặn self")
	reply, _ = doSocial(t, h, tabB, clientMsg{Action: "streetChallenge",
		TargetSession: tabA.id, Accept: true, Stats: weak})
	mustOK(t, reply, "tab B chấp nhận")
	reply, _ = doSocial(t, h, tabA, clientMsg{Action: "streetHit", Move: "special"})
	mustOK(t, reply, "tab A KO tab B")
	if reply["ko"] != true {
		t.Fatalf("phải KO: %v", reply)
	}
	// Chung account: thưởng cộng đúng 1 lần vào account chung.
	if tabA.account.Cash != 530000 || tabA.account.BattleWins != 1 {
		t.Fatalf("thưởng account chung phải +30k đúng 1 lần: cash=%d wins=%d",
			tabA.account.Cash, tabA.account.BattleWins)
	}
}

func TestStreetDisconnectOpponentWinsOnce(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "s-an", "k1", "An", "battle", 500000)
	binh := addSocialPlayer(h, "s-binh", "k2", "Bình", "battle", 500000)
	stats := &battleStats{Damage: 10, Defense: 5, Health: 60}
	doSocial(t, h, an, clientMsg{Action: "streetChallenge", TargetSession: binh.id, Stats: stats})
	reply, _ := doSocial(t, h, binh, clientMsg{Action: "streetChallenge",
		TargetSession: an.id, Accept: true, Stats: stats})
	mustOK(t, reply, "vào trận")

	h.mu.Lock()
	pushes := h.streetDisconnectLocked(binh, time.Now())
	again := h.streetDisconnectLocked(binh, time.Now())
	h.mu.Unlock()
	if len(pushes) == 0 || !hasEvent(pushes, "streetState", "An") {
		t.Fatal("ngắt kết nối: đối thủ phải nhận streetState thắng")
	}
	if len(again) != 0 {
		t.Fatal("ngắt kết nối lần 2 không được phân xử lại")
	}
	if an.account.Cash != 530000 || an.account.BattleWins != 1 {
		t.Fatalf("thắng do đối thủ ngắt phải thưởng 1 lần: cash=%d wins=%d",
			an.account.Cash, an.account.BattleWins)
	}
}

func TestStreetInvalidTargets(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "s-an", "k1", "An", "battle", 500000)
	reply, _ := doSocial(t, h, an, clientMsg{Action: "streetChallenge", TargetSession: an.id})
	if reply["ok"] != false {
		t.Fatalf("thách chính session của mình phải lỗi: %v", reply)
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "streetChallenge", TargetSession: "s-khong-co"})
	if reply["ok"] != false || reply["reason"] != "not_found" {
		t.Fatalf("thách session không tồn tại phải not_found: %v", reply)
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "streetHit", Move: "punch"})
	if reply["ok"] != false || reply["reason"] != "no_match" {
		t.Fatalf("đánh khi chưa có trận phải no_match: %v", reply)
	}
}
