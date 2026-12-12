package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func pvpTestPlayer(h *hub, id, name string) *player {
	acc := newAccount(name, 0)
	acc.Level = 50
	p := &player{id: id, name: name, account: acc, accountKey: "key-" + id, hello: true, area: "street"}
	h.players[id] = p
	return p
}

func pvpReset() {
	pvp = &pvpEngine{rooms: map[string]*pvpRoom{}, byPlayer: map[string]*pvpRoom{},
		profiles: map[string]*pvpProfile{}, challenges: map[string]*pvpChallenge{},
		blocks: map[string]map[string]bool{}, rewards: map[string]bool{},
		season: 1, config: map[string]any{"rewardMul": 1.0, "mmrK": 24.0}, loaded: true}
}

func TestPvPChallengeDuelRewardOnce(t *testing.T) {
	pvpReset()
	h := newHub(t.TempDir() + "/data.json")
	a := pvpTestPlayer(h, "pa", "Anh A")
	b := pvpTestPlayer(h, "pb", "Chị B")
	now := time.Now()
	h.mu.Lock()
	defer h.mu.Unlock()
	r, _ := h.socialPvP(a, clientMsg{Action: "pvpChallenge", Target: "Chị B", Mode: "duel"}, now)
	if r["ok"] != true {
		t.Fatalf("challenge: %v", r)
	}
	r, _ = h.socialPvP(b, clientMsg{Action: "pvpChallengeRespond", ID: r["id"].(string), Accept: true}, now)
	if r["ok"] != true || r["accepted"] != true {
		t.Fatalf("accept: %v", r)
	}
	room := pvp.byPlayer[a.id]
	if room == nil || room.phase != "countdown" {
		t.Fatalf("room phase=%v", room)
	}
	h.pvpTickLocked(now.Add(4 * time.Second))
	if room.phase != "fighting" {
		t.Fatalf("phase after countdown=%s", room.phase)
	}
	// Đứng sát nhau, A đánh B tới KO (server quyết sát thương).
	fa, fb := room.fighters[a.id], room.fighters[b.id]
	fa.x, fa.z, fa.yaw = 0, 1, 1.5708
	fb.x, fb.z = 1.2, 1
	a.x, a.z, a.yaw = fa.x, fa.z, fa.yaw
	cashA := a.account.Cash
	seq := int64(0)
	for i := 0; i < 200 && room.phase == "fighting"; i++ {
		seq++
		fa.x, fa.z, fb.x, fb.z = 0, 1, 1.2, 1 // knockback đẩy xa: đặt lại tầm
		fa.energy, fa.stamina = 100, 100
		delete(fa.cooldowns, "heavy")
		h.socialPvP(a, clientMsg{Action: "pvpInput", Move: "heavy", T: seq},
			now.Add(5*time.Second+time.Duration(i)*100*time.Millisecond))
	}
	if room.phase != "finished" || room.winnerID != a.id {
		t.Fatalf("finish phase=%s winner=%s fb.hp=%v", room.phase, room.winnerID, fb.hp)
	}
	if a.account.Cash != cashA+30000 {
		t.Fatalf("reward cash %d -> %d", cashA, a.account.Cash)
	}
	// Finish lại không thưởng lần 2 (idempotency).
	h.pvpFinishLocked(room, fa, -1, "again", now)
	if a.account.Cash != cashA+30000 {
		t.Fatalf("double reward cash=%d", a.account.Cash)
	}
	if pvp.profileLocked(a).Wins != 1 || pvp.profileLocked(b).Losses != 1 {
		t.Fatalf("profile W/L %d/%d", pvp.profileLocked(a).Wins, pvp.profileLocked(b).Losses)
	}
}

func TestPvPAntiCheatSeqCooldownRangeObstacle(t *testing.T) {
	pvpReset()
	h := newHub(t.TempDir() + "/data.json")
	a := pvpTestPlayer(h, "pa", "Anh A")
	b := pvpTestPlayer(h, "pb", "Chị B")
	now := time.Now()
	h.mu.Lock()
	defer h.mu.Unlock()
	r, _ := h.socialPvP(a, clientMsg{Action: "pvpCreate", Mode: "duel", Room: "vo-lam"}, now)
	code := r["room"].(string)
	h.socialPvP(b, clientMsg{Action: "pvpJoin", Room: code}, now)
	h.socialPvP(a, clientMsg{Action: "pvpReady"}, now)
	h.socialPvP(b, clientMsg{Action: "pvpReady"}, now)
	room := pvp.byPlayer[a.id]
	h.pvpTickLocked(now.Add(4 * time.Second))
	fa, fb := room.fighters[a.id], room.fighters[b.id]
	// Đánh xa: hụt, HP không đổi dù client "khai" damage qua Amount.
	fa.x, fa.z, fa.yaw = -20, 1, 1.5708
	fb.x, fb.z = 20, 1
	a.x, a.z, a.yaw = fa.x, fa.z, fa.yaw
	hp0 := fb.hp
	r, _ = h.socialPvP(a, clientMsg{Action: "pvpInput", Move: "heavy", T: 1, Amount: 999999}, now.Add(5*time.Second))
	if fb.hp != hp0 {
		t.Fatalf("far hit changed hp %v -> %v reply=%v", hp0, fb.hp, r)
	}
	// Packet trùng seq bị từ chối.
	r, _ = h.socialPvP(a, clientMsg{Action: "pvpInput", Move: "punch1", T: 1}, now.Add(6*time.Second))
	if r["ok"] == true || r["reason"] != "duplicate_seq" {
		t.Fatalf("duplicate seq: %v", r)
	}
	// Cooldown: đòn nặng liên tiếp bị chặn.
	fa.x, fb.x = 0, 1.2
	a.x = 0
	h.socialPvP(a, clientMsg{Action: "pvpInput", Move: "heavy", T: 2}, now.Add(7*time.Second))
	r, _ = h.socialPvP(a, clientMsg{Action: "pvpInput", Move: "heavy", T: 3}, now.Add(7*time.Second+100*time.Millisecond))
	if r["ok"] == true {
		t.Fatalf("cooldown bypass: %v", r)
	}
	// Vật cản che đòn: vật cản (-6,2.6) giữa A(-8,2.6) và B(-4,2.6).
	fa.x, fa.z, fa.yaw = -8, 2.6, 1.5708
	fb.x, fb.z = -4.2, 2.6
	a.x, a.z, a.yaw = fa.x, fa.z, fa.yaw
	fa.energy, fa.stamina = 100, 100
	delete(fa.cooldowns, "dashStrike")
	hp0 = fb.hp
	h.socialPvP(a, clientMsg{Action: "pvpInput", Move: "dashStrike", T: 4}, now.Add(9*time.Second))
	if fb.hp != hp0 {
		t.Fatalf("hit through obstacle hp %v -> %v", hp0, fb.hp)
	}
	// Guard giảm sát thương, dodge miễn.
	fa.x, fa.z = 0, 1
	fb.x, fb.z = 1.2, 1
	a.x, a.z = 0, 1
	h.socialPvP(b, clientMsg{Action: "pvpGuard", Move: "dodge", T: 1}, now.Add(10*time.Second))
	hp0 = fb.hp
	fa.energy, fa.stamina = 100, 100
	delete(fa.cooldowns, "heavy")
	h.socialPvP(a, clientMsg{Action: "pvpInput", Move: "heavy", T: 5}, now.Add(10*time.Second+100*time.Millisecond))
	if fb.hp != hp0 {
		t.Fatalf("dodge failed hp %v -> %v", hp0, fb.hp)
	}
}

func TestPvPTeamFriendlyFireAndRankedMMR(t *testing.T) {
	pvpReset()
	h := newHub(t.TempDir() + "/data.json")
	now := time.Now()
	h.mu.Lock()
	defer h.mu.Unlock()
	players := []*player{}
	for i := 0; i < 4; i++ {
		players = append(players, pvpTestPlayer(h, fmt.Sprintf("p%d", i), fmt.Sprintf("Người %d", i)))
	}
	r, _ := h.socialPvP(players[0], clientMsg{Action: "pvpCreate", Mode: "team2", Team: 0}, now)
	code := r["room"].(string)
	h.socialPvP(players[1], clientMsg{Action: "pvpJoin", Room: code, Team: 0}, now)
	h.socialPvP(players[2], clientMsg{Action: "pvpJoin", Room: code, Team: 1}, now)
	h.socialPvP(players[3], clientMsg{Action: "pvpJoin", Room: code, Team: 1}, now)
	for _, p := range players {
		h.socialPvP(p, clientMsg{Action: "pvpReady"}, now)
	}
	room := pvp.byPlayer[players[0].id]
	h.pvpTickLocked(now.Add(4 * time.Second))
	f0, f1 := room.fighters[players[0].id], room.fighters[players[1].id]
	f0.x, f0.z, f0.yaw = 0, 1, 1.5708
	f1.x, f1.z = 1.2, 1
	players[0].x, players[0].z, players[0].yaw = 0, 1, 1.5708
	hp0 := f1.hp
	h.socialPvP(players[0], clientMsg{Action: "pvpInput", Move: "spin", T: 1}, now.Add(5*time.Second))
	if f1.hp != hp0 {
		t.Fatalf("friendly fire hp %v -> %v", hp0, f1.hp)
	}
	// Ranked MMR: thắng +MMR, thua -MMR.
	pvpReset()
	a := pvpTestPlayer(h, "ra", "Rank A")
	b := pvpTestPlayer(h, "rb", "Rank B")
	r, _ = h.socialPvP(a, clientMsg{Action: "pvpCreate", Mode: "ranked"}, now)
	h.socialPvP(b, clientMsg{Action: "pvpJoin", Room: r["room"].(string)}, now)
	h.socialPvP(a, clientMsg{Action: "pvpReady"}, now)
	h.socialPvP(b, clientMsg{Action: "pvpReady"}, now)
	room = pvp.byPlayer[a.id]
	h.pvpTickLocked(now.Add(4 * time.Second))
	h.pvpFinishLocked(room, room.fighters[a.id], -1, "test", now.Add(5*time.Second))
	if pvp.profileLocked(a).MMR <= 1000 || pvp.profileLocked(b).MMR >= 1000 {
		t.Fatalf("mmr a=%d b=%d", pvp.profileLocked(a).MMR, pvp.profileLocked(b).MMR)
	}
	if pvpRankTier(2500) != "Challenger" || pvpRankTier(1000) != "Bronze" {
		t.Fatalf("rank tiers")
	}
}

func TestPvPLeaveQuitPenaltyAndRestAdmin(t *testing.T) {
	pvpReset()
	h := newHub(t.TempDir() + "/data.json")
	now := time.Now()
	a := pvpTestPlayer(h, "pa", "Anh A")
	b := pvpTestPlayer(h, "pb", "Chị B")
	h.mu.Lock()
	r, _ := h.socialPvP(a, clientMsg{Action: "pvpCreate", Mode: "ranked"}, now)
	h.socialPvP(b, clientMsg{Action: "pvpJoin", Room: r["room"].(string)}, now)
	h.socialPvP(a, clientMsg{Action: "pvpReady"}, now)
	h.socialPvP(b, clientMsg{Action: "pvpReady"}, now)
	room := pvp.byPlayer[a.id]
	h.pvpTickLocked(now.Add(4 * time.Second))
	mmrB := pvp.profileLocked(b).MMR
	h.pvpDisconnectLocked(b, now.Add(5*time.Second))
	if room.phase != "finished" || room.winnerID != a.id {
		t.Fatalf("quit finish phase=%s winner=%s", room.phase, room.winnerID)
	}
	if pvp.profileLocked(b).MMR >= mmrB {
		t.Fatalf("quit penalty mmr %d -> %d", mmrB, pvp.profileLocked(b).MMR)
	}
	h.mu.Unlock()
	// REST skills/rankings + admin khóa khi không có token.
	req := httptest.NewRequest("GET", "/pvp/skills", nil)
	rec := httptest.NewRecorder()
	h.handlePvPHTTP(rec, req)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "ultimate") {
		t.Fatalf("rest skills code=%d body=%s", rec.Code, rec.Body.String()[:120])
	}
	os.Unsetenv("PVP_ADMIN_TOKEN")
	req = httptest.NewRequest("GET", "/pvp/admin/overview", nil)
	rec = httptest.NewRecorder()
	h.handlePvPHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("admin without token code=%d", rec.Code)
	}
	t.Setenv("PVP_ADMIN_TOKEN", "secret-test")
	req = httptest.NewRequest("GET", "/pvp/admin/overview", nil)
	req.Header.Set("X-PvP-Admin", "secret-test")
	rec = httptest.NewRecorder()
	h.handlePvPHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("admin with token code=%d", rec.Code)
	}
}

func TestPvPLoadManyRooms(t *testing.T) {
	pvpReset()
	h := newHub(t.TempDir() + "/data.json")
	now := time.Now()
	h.mu.Lock()
	defer h.mu.Unlock()
	// 32 phòng duel = 64 người, tick + đánh đồng loạt.
	for i := 0; i < 32; i++ {
		a := pvpTestPlayer(h, fmt.Sprintf("la%d", i), fmt.Sprintf("Load A%d", i))
		b := pvpTestPlayer(h, fmt.Sprintf("lb%d", i), fmt.Sprintf("Load B%d", i))
		r, _ := h.socialPvP(a, clientMsg{Action: "pvpCreate", Mode: "duel"}, now)
		h.socialPvP(b, clientMsg{Action: "pvpJoin", Room: r["room"].(string)}, now)
		h.socialPvP(a, clientMsg{Action: "pvpReady"}, now)
		h.socialPvP(b, clientMsg{Action: "pvpReady"}, now)
	}
	start := time.Now()
	pushes := h.pvpTickLocked(now.Add(4 * time.Second))
	for i := 0; i < 32; i++ {
		a := h.players[fmt.Sprintf("la%d", i)]
		room := pvp.byPlayer[a.id]
		fa, fb := room.fighters[a.id], room.fighters[fmt.Sprintf("lb%d", i)]
		fa.x, fa.z, fa.yaw, fb.x, fb.z = 0, 1, 1.5708, 1.2, 1
		a.x, a.z, a.yaw = 0, 1, 1.5708
		h.socialPvP(a, clientMsg{Action: "pvpInput", Move: "punch1", T: 1}, now.Add(5*time.Second))
	}
	elapsed := time.Since(start)
	if len(pvp.rooms) != 32 {
		t.Fatalf("rooms=%d", len(pvp.rooms))
	}
	t.Logf("32 phòng/64 người tick+32 đòn: %v, pushes=%d", elapsed, len(pushes))
	if elapsed > 5*time.Second {
		t.Fatalf("load too slow: %v", elapsed)
	}
}
