package main

// Test đấu trường nhiều người: phòng/mã/mật khẩu/quick/đầy, FFA AoE +
// KO/hồi sinh/thưởng 1 lần, đội không đánh trúng đồng đội, sinh tồn
// vòng bo, PvE boss chia thưởng theo đóng góp, vật phẩm, thùng nổ,
// vật cản che đòn, reconnect giữ điểm, ngắt kết nối duel.

import (
	"math"
	"path/filepath"
	"testing"
	"time"
)

func arenaTickAt(h *hub, now time.Time) []outMsg {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.arenaTickLocked(now)
}

func arenaRoomOf(t *testing.T, h *hub, p *player) *arenaRoom {
	t.Helper()
	h.mu.Lock()
	defer h.mu.Unlock()
	r := h.arenaByPlayer[p.id]
	if r == nil {
		t.Fatalf("%s không ở phòng arena nào", p.name)
	}
	return r
}

func faceAt(p *player, x, z float64) { p.yaw = math.Atan2(x-p.x, z-p.z) }

func TestArenaRoomCreateJoinPrivateQuickListFull(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "s-an", "k1", "An", "battle", 500000)
	binh := addSocialPlayer(h, "s-binh", "k2", "Bình", "battle", 500000)
	cuong := addSocialPlayer(h, "s-cuong", "k3", "Cường", "battle", 500000)
	stats := &battleStats{Damage: 20, Defense: 5, Health: 60}
	now := time.Now()

	reply, _ := doSocialAt(t, h, an, clientMsg{Action: "arenaCreate", Mode: "ffa",
		Private: true, Password: "cho123", Stats: stats}, now)
	mustOK(t, reply, "tạo phòng riêng")
	code, _ := reply["room"].(string)
	if len(code) != 6 {
		t.Fatalf("mã phòng phải 6 ký tự: %v", reply)
	}
	// Phòng riêng không hiện trong danh sách công khai.
	reply, _ = doSocialAt(t, h, binh, clientMsg{Action: "arenaList"}, now)
	mustOK(t, reply, "arenaList")
	if rooms := reply["rooms"].([]map[string]any); len(rooms) != 0 {
		t.Fatalf("phòng riêng không được liệt kê: %v", rooms)
	}
	// Sai mật khẩu -> từ chối; đúng -> vào.
	reply, _ = doSocialAt(t, h, binh, clientMsg{Action: "arenaJoin", Room: code,
		Password: "sai", Stats: stats}, now)
	if reply["ok"] != false || reply["reason"] != "wrong_password" {
		t.Fatalf("sai mật khẩu phải bị chặn: %v", reply)
	}
	reply, _ = doSocialAt(t, h, binh, clientMsg{Action: "arenaJoin", Room: code,
		Password: "cho123", Stats: stats}, now)
	mustOK(t, reply, "vào phòng bằng mã + mật khẩu")
	// Quick match ffa: phòng riêng không dùng, tạo phòng công khai mới.
	reply, _ = doSocialAt(t, h, cuong, clientMsg{Action: "arenaQuick", Mode: "ffa",
		Stats: stats}, now)
	mustOK(t, reply, "quick match")
	if reply["room"] == code {
		t.Fatal("quick match không được vào phòng riêng")
	}
	reply, _ = doSocialAt(t, h, an, clientMsg{Action: "arenaList"}, now)
	if rooms := reply["rooms"].([]map[string]any); len(rooms) != 1 {
		t.Fatalf("danh sách công khai phải có 1 phòng quick: %v", rooms)
	}
	// Phòng duel đầy 2 người -> người thứ 3 bị báo room_full.
	d1 := addSocialPlayer(h, "s-d1", "k4", "D1", "battle", 500000)
	d2 := addSocialPlayer(h, "s-d2", "k5", "D2", "battle", 500000)
	d3 := addSocialPlayer(h, "s-d3", "k6", "D3", "battle", 500000)
	reply, _ = doSocialAt(t, h, d1, clientMsg{Action: "arenaCreate", Mode: "duel", Stats: stats}, now)
	mustOK(t, reply, "tạo duel")
	duelCode := reply["room"].(string)
	reply, _ = doSocialAt(t, h, d2, clientMsg{Action: "arenaJoin", Room: duelCode, Stats: stats}, now)
	mustOK(t, reply, "duel người 2")
	reply, _ = doSocialAt(t, h, d3, clientMsg{Action: "arenaJoin", Room: duelCode, Stats: stats}, now)
	if reply["ok"] != false || reply["reason"] != "room_full" {
		t.Fatalf("phòng đầy phải báo room_full: %v", reply)
	}
}

func TestArenaFFAAoEKOrespawnRewardOnce(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	players := []*player{
		addSocialPlayer(h, "s-a", "k1", "A", "battle", 500000),
		addSocialPlayer(h, "s-b", "k2", "B", "battle", 500000),
		addSocialPlayer(h, "s-c", "k3", "C", "battle", 500000),
		addSocialPlayer(h, "s-d", "k4", "D", "battle", 500000),
	}
	strong := &battleStats{Damage: 60, Defense: 0, Health: 60}
	weak := &battleStats{Damage: 5, Defense: 0, Health: 20}
	now := time.Now()
	reply, _ := doSocialAt(t, h, players[0], clientMsg{Action: "arenaCreate",
		Mode: "ffa", Stats: strong}, now)
	mustOK(t, reply, "tạo FFA")
	code := reply["room"].(string)
	for _, p := range players[1:] {
		reply, _ = doSocialAt(t, h, p, clientMsg{Action: "arenaJoin", Room: code, Stats: weak}, now)
		mustOK(t, reply, "vào FFA "+p.name)
	}
	r := arenaRoomOf(t, h, players[0])
	if r.phase != "fighting" || len(r.fighters) != 4 {
		t.Fatalf("FFA 4 người phải fighting: phase=%s n=%d", r.phase, len(r.fighters))
	}
	// A đứng giữa B,C trong tầm đấm: AoE trúng cả 2 (trần punch=2), KO cả 2.
	players[0].x, players[0].z = 0, 1.2
	players[1].x, players[1].z = 1.1, 1.2
	players[2].x, players[2].z = 1.2, 1.9
	players[3].x, players[3].z = 20, 1.2
	faceAt(players[0], 2, 1.5)
	reply, pushes := doSocialAt(t, h, players[0], clientMsg{Action: "arenaHit", Move: "punch"}, now)
	mustOK(t, reply, "đấm AoE")
	hits := reply["hits"].([]map[string]any)
	if len(hits) != 2 {
		t.Fatalf("punch AoE phải trúng 2 mục tiêu: %v", hits)
	}
	if !hasEvent(pushes, "arenaState", "B") || !hasEvent(pushes, "arenaState", "D") {
		t.Fatal("mọi người trong phòng phải nhận arenaState")
	}
	if r.fighters["s-a"].ko != 2 || !r.fighters["s-b"].dead || !r.fighters["s-c"].dead {
		t.Fatalf("KO sai: a.ko=%d b.dead=%v c.dead=%v",
			r.fighters["s-a"].ko, r.fighters["s-b"].dead, r.fighters["s-c"].dead)
	}
	// Cooldown: đấm ngay lại bị chặn.
	reply, _ = doSocialAt(t, h, players[0], clientMsg{Action: "arenaHit", Move: "punch"}, now)
	if reply["reason"] != "cooldown" {
		t.Fatalf("đấm liên tục phải cooldown: %v", reply)
	}
	// Hồi sinh sau 4s qua tick.
	arenaTickAt(h, now.Add(5*time.Second))
	if r.fighters["s-b"].dead || r.fighters["s-b"].hp != 20 {
		t.Fatalf("B phải hồi sinh đầy HP: dead=%v hp=%v",
			r.fighters["s-b"].dead, r.fighters["s-b"].hp)
	}
	// KO thứ 3 -> đủ target FFA, thắng + thưởng đúng 1 lần.
	players[1].x, players[1].z = players[0].x+1.1, players[0].z
	faceAt(players[0], players[1].x, players[1].z)
	now = now.Add(6 * time.Second)
	reply, _ = doSocialAt(t, h, players[0], clientMsg{Action: "arenaHit", Move: "punch"}, now)
	mustOK(t, reply, "KO thứ 3")
	if r.phase != "finished" || r.winnerID != "s-a" {
		t.Fatalf("FFA phải kết thúc A thắng: phase=%s winner=%s", r.phase, r.winnerID)
	}
	if players[0].account.Cash != 530000 || players[0].account.BattleWins != 1 ||
		players[0].account.BattleKOs != 3 {
		t.Fatalf("thưởng/BattleKOs sai: cash=%d wins=%d kos=%d",
			players[0].account.Cash, players[0].account.BattleWins, players[0].account.BattleKOs)
	}
	reply, _ = doSocialAt(t, h, players[0], clientMsg{Action: "arenaHit",
		Move: "kick"}, now.Add(time.Second))
	if reply["ok"] != false || players[0].account.Cash != 530000 {
		t.Fatalf("sau kết thúc không đánh/thưởng lại: %v cash=%d", reply, players[0].account.Cash)
	}
}

func TestArenaTeamFriendlyFireAndScore(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	a := addSocialPlayer(h, "s-a", "k1", "A", "battle", 500000)
	b := addSocialPlayer(h, "s-b", "k2", "B", "battle", 500000)
	c := addSocialPlayer(h, "s-c", "k3", "C", "battle", 500000)
	d := addSocialPlayer(h, "s-d", "k4", "D", "battle", 500000)
	strong := &battleStats{Damage: 60, Defense: 0, Health: 60}
	weak := &battleStats{Damage: 5, Defense: 0, Health: 20}
	now := time.Now()
	reply, _ := doSocialAt(t, h, a, clientMsg{Action: "arenaCreate", Mode: "team2",
		Team: 0, Stats: strong}, now)
	mustOK(t, reply, "tạo team2")
	code := reply["room"].(string)
	for _, join := range []struct {
		p    *player
		team int
		st   *battleStats
	}{{b, 0, weak}, {c, 1, weak}, {d, 1, weak}} {
		reply, _ = doSocialAt(t, h, join.p, clientMsg{Action: "arenaJoin", Room: code,
			Team: join.team, Stats: join.st}, now)
		mustOK(t, reply, "vào đội "+join.p.name)
	}
	r := arenaRoomOf(t, h, a)
	if r.phase != "fighting" {
		t.Fatalf("team2 đủ 2 đội phải fighting: %s", r.phase)
	}
	// Đồng đội B đứng ngay trước mặt, địch C ở xa: đấm không trúng B.
	a.x, a.z = 0, 1.2
	b.x, b.z = 1.1, 1.2
	c.x, c.z = 20, 1.2
	d.x, d.z = 22, 1.2
	faceAt(a, b.x, b.z)
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaHit", Move: "punch"}, now)
	mustOK(t, reply, "đấm về phía đồng đội")
	if r.fighters["s-b"].hp != 20 || len(reply["hits"].([]map[string]any)) != 0 {
		t.Fatalf("không được đánh trúng đồng đội: hp=%v hits=%v",
			r.fighters["s-b"].hp, reply["hits"])
	}
	// Địch C vào tầm: KO tính điểm đội Đỏ.
	c.x, c.z = 1.1, 1.2
	faceAt(a, c.x, c.z)
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaHit", Move: "kick"},
		now.Add(time.Second))
	mustOK(t, reply, "đá địch")
	if r.teamScore[0] != 1 || r.teamScore[1] != 0 || !r.fighters["s-c"].dead {
		t.Fatalf("điểm đội sai: %v c.dead=%v", r.teamScore, r.fighters["s-c"].dead)
	}
}

func TestArenaSurvivalZoneAndLastAlive(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	a := addSocialPlayer(h, "s-a", "k1", "A", "battle", 500000)
	b := addSocialPlayer(h, "s-b", "k2", "B", "battle", 500000)
	stats := &battleStats{Damage: 10, Defense: 0, Health: 30}
	now := time.Now()
	reply, _ := doSocialAt(t, h, a, clientMsg{Action: "arenaCreate", Mode: "survival",
		Stats: stats}, now)
	mustOK(t, reply, "tạo survival")
	code := reply["room"].(string)
	reply, _ = doSocialAt(t, h, b, clientMsg{Action: "arenaJoin", Room: code, Stats: stats}, now)
	mustOK(t, reply, "vào survival")
	r := arenaRoomOf(t, h, a)
	a.x, a.z = 0, 1
	b.x, b.z = 26, 1 // ngoài bo khi bo thu về 4m
	if radius := r.zoneRadius(now.Add(200 * time.Second)); radius != 4 {
		t.Fatalf("bo phải thu tối thiểu 4m: %v", radius)
	}
	// Tick lúc bo đã nhỏ: B mất máu ngoài bo; tick tiếp đủ lâu B bị loại, A thắng.
	for i := 0; i < 40 && r.phase != "finished"; i++ {
		arenaTickAt(h, now.Add(200*time.Second+time.Duration(i)*time.Second))
	}
	if r.phase != "finished" || r.winnerID != "s-a" || !r.fighters["s-b"].eliminated {
		t.Fatalf("sinh tồn phải A thắng B bị loại: phase=%s winner=%s elim=%v",
			r.phase, r.winnerID, r.fighters["s-b"].eliminated)
	}
	if a.account.Cash != 530000 {
		t.Fatalf("thắng sinh tồn +30k: cash=%d", a.account.Cash)
	}
}

func TestArenaPvEBossWaveSplitReward(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	a := addSocialPlayer(h, "s-a", "k1", "A", "battle", 500000)
	b := addSocialPlayer(h, "s-b", "k2", "B", "battle", 500000)
	strong := &battleStats{Damage: 60, Defense: 50, Health: 200}
	now := time.Now()
	// Bắt đầu thẳng sóng boss (sóng 3) bằng tùy chọn startWave.
	reply, _ := doSocialAt(t, h, a, clientMsg{Action: "arenaCreate", Mode: "pve",
		StartWave: 3, Stats: strong}, now)
	mustOK(t, reply, "tạo PvE sóng boss")
	code := reply["room"].(string)
	reply, _ = doSocialAt(t, h, b, clientMsg{Action: "arenaJoin", Room: code, Stats: strong}, now)
	mustOK(t, reply, "B vào PvE")
	r := arenaRoomOf(t, h, a)
	bossCount := 0
	for _, n := range r.npcs {
		if n.boss {
			bossCount++
		}
	}
	if r.wave != 3 || bossCount != 1 || len(r.npcs) != 3 {
		t.Fatalf("sóng 3 phải có 1 boss + 2 lính: wave=%d boss=%d npcs=%d",
			r.wave, bossCount, len(r.npcs))
	}
	// Hai người cùng đánh: A gây ~2/3, B ~1/3 sát thương bằng cách đặt
	// đóng góp qua đòn thật lên boss/lính cho tới khi sạch sóng.
	cashA, cashB := a.account.Cash, b.account.Cash
	attackers := []*player{a, b, a}
	turn := 0
	for i := 0; i < 80; i++ {
		alive := 0
		var target *arenaNPC
		for _, n := range r.npcs {
			if !n.dead {
				alive++
				target = n
			}
		}
		if alive == 0 {
			break
		}
		atk := attackers[turn%len(attackers)]
		turn++
		atk.x, atk.z = target.x-1.1, target.z
		faceAt(atk, target.x, target.z)
		now = now.Add(900 * time.Millisecond)
		reply, _ = doSocialAt(t, h, atk, clientMsg{Action: "arenaHit", Move: "kick"}, now)
		mustOK(t, reply, "đánh NPC/boss")
	}
	for _, n := range r.npcs {
		if !n.dead {
			t.Fatalf("NPC %s chưa chết hp=%v", n.name, n.hp)
		}
	}
	// Tick xử lý qua sóng + chia thưởng.
	arenaTickAt(h, now.Add(time.Second))
	gainA := a.account.Cash - cashA
	gainB := b.account.Cash - cashB
	pool := int64(60000 + 3*5000)
	if gainA+gainB < pool-2 || gainA+gainB > pool+2 {
		t.Fatalf("tổng thưởng sóng boss phải ~%d: A+%d B+%d", pool, gainA, gainB)
	}
	if gainA <= gainB || gainB <= 0 {
		t.Fatalf("chia theo đóng góp: A đánh nhiều hơn phải nhận nhiều hơn: A+%d B+%d", gainA, gainB)
	}
	// Tick lại không chia lần 2.
	arenaTickAt(h, now.Add(2*time.Second))
	if a.account.Cash-cashA != gainA || b.account.Cash-cashB != gainB {
		t.Fatal("thưởng sóng bị chia 2 lần")
	}
}

func TestArenaItemBarrelObstacleReconnect(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	a := addSocialPlayer(h, "s-a", "k1", "A", "battle", 500000)
	b := addSocialPlayer(h, "s-b", "k2", "B", "battle", 500000)
	stats := &battleStats{Damage: 30, Defense: 0, Health: 60}
	now := time.Now()
	reply, _ := doSocialAt(t, h, a, clientMsg{Action: "arenaCreate", Mode: "ffa", Stats: stats}, now)
	mustOK(t, reply, "tạo FFA")
	code := reply["room"].(string)
	reply, _ = doSocialAt(t, h, b, clientMsg{Action: "arenaJoin", Room: code, Stats: stats}, now)
	mustOK(t, reply, "B vào")
	r := arenaRoomOf(t, h, a)

	// Vật cản che đòn: A và B hai phía thùng hàng (-6,2.6).
	a.x, a.z = 4.4, 2.6
	b.x, b.z = 7.0, 2.6 // A->B đoạn qua vật cản (6,2.6), dist 2.6 = tầm special
	faceAt(a, b.x, b.z)
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaHit", Move: "special"}, now)
	mustOK(t, reply, "chiêu qua vật cản")
	if reply["blockedByObstacle"] != true || r.fighters["s-b"].hp != 60 {
		t.Fatalf("đòn không xuyên vật cản lớn: %v hp=%v", reply, r.fighters["s-b"].hp)
	}

	// Nhặt vật phẩm: heal ở (0,1.2) — xa thì bị chặn, gần thì hồi máu.
	r.fighters["s-a"].hp = 20
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaPickup", ID: "item-4"}, now)
	if reply["reason"] != "too_far" {
		t.Fatalf("nhặt xa phải too_far: %v", reply)
	}
	a.x, a.z = 0, 1.2
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaPickup", ID: "item-4"}, now)
	mustOK(t, reply, "nhặt heal")
	if r.fighters["s-a"].hp != 44 { // 20 + 40% của 60
		t.Fatalf("heal phải +40%% maxHp: hp=%v", r.fighters["s-a"].hp)
	}
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaPickup", ID: "item-4"}, now)
	if reply["reason"] != "taken" {
		t.Fatalf("nhặt lại vật đã lấy phải taken: %v", reply)
	}

	// Thùng nổ: B đứng cạnh thùng (-9,3.8), A phá thùng -> B ăn nổ.
	b.x, b.z = -8.2, 3.8
	a.x, a.z = -10.2, 3.8
	faceAt(a, -9, 3.8)
	hpBefore := r.fighters["s-b"].hp
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaHit", Move: "special"},
		now.Add(4*time.Second))
	mustOK(t, reply, "phá thùng nổ")
	if r.fighters["s-b"].hp >= hpBefore {
		t.Fatalf("thùng nổ phải gây sát thương quanh thùng: hp %v -> %v",
			hpBefore, r.fighters["s-b"].hp)
	}

	// Reconnect giữ điểm: A rời rồi vào lại cùng session/phòng.
	r.fighters["s-a"].score = 250
	r.fighters["s-a"].ko = 2
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaLeave"}, now.Add(5*time.Second))
	mustOK(t, reply, "A rời phòng")
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaJoin", Room: code, Stats: stats},
		now.Add(6*time.Second))
	mustOK(t, reply, "A vào lại")
	r2 := arenaRoomOf(t, h, a)
	if r2.fighters["s-a"].score != 250 || r2.fighters["s-a"].ko != 2 ||
		r2.fighters["s-a"].hp != 60 {
		t.Fatalf("reconnect phải giữ điểm + HP đầy: score=%d ko=%d hp=%v",
			r2.fighters["s-a"].score, r2.fighters["s-a"].ko, r2.fighters["s-a"].hp)
	}
}

func TestArenaDuelDisconnectRewardOnceAndChatEmote(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	a := addSocialPlayer(h, "s-a", "k1", "A", "battle", 500000)
	b := addSocialPlayer(h, "s-b", "k2", "B", "battle", 500000)
	stats := &battleStats{Damage: 10, Defense: 5, Health: 60}
	now := time.Now()
	reply, _ := doSocialAt(t, h, a, clientMsg{Action: "arenaCreate", Mode: "duel", Stats: stats}, now)
	mustOK(t, reply, "tạo duel")
	code := reply["room"].(string)
	reply, _ = doSocialAt(t, h, b, clientMsg{Action: "arenaJoin", Room: code, Stats: stats}, now)
	mustOK(t, reply, "B vào duel")
	reply, pushes := doSocialAt(t, h, a, clientMsg{Action: "arenaChat", Text: "Đánh đẹp nhé!"}, now)
	mustOK(t, reply, "chat trận")
	if !hasEvent(pushes, "arenaChat", "B") {
		t.Fatal("chat trận phải tới đối thủ")
	}
	reply, pushes = doSocialAt(t, h, b, clientMsg{Action: "arenaEmote", Emote: "taunt"}, now)
	mustOK(t, reply, "emote khiêu khích")
	if !hasEvent(pushes, "arenaEmote", "A") {
		t.Fatal("emote phải tới đối thủ")
	}
	h.mu.Lock()
	pushes = h.arenaDisconnectLocked(b, now)
	again := h.arenaDisconnectLocked(b, now)
	h.mu.Unlock()
	if len(pushes) == 0 || len(again) != 0 {
		t.Fatal("ngắt kết nối duel: phân xử đúng 1 lần")
	}
	if a.account.Cash != 530000 || a.account.BattleWins != 1 {
		t.Fatalf("thắng do đối thủ ngắt +30k 1 lần: cash=%d wins=%d",
			a.account.Cash, a.account.BattleWins)
	}
}

func TestArenaGuardDodgeStamina(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	a := addSocialPlayer(h, "s-a", "k1", "A", "battle", 500000)
	b := addSocialPlayer(h, "s-b", "k2", "B", "battle", 500000)
	stats := &battleStats{Damage: 20, Defense: 0, Health: 60}
	now := time.Now()
	reply, _ := doSocialAt(t, h, a, clientMsg{Action: "arenaCreate", Mode: "duel", Stats: stats}, now)
	code := reply["room"].(string)
	doSocialAt(t, h, b, clientMsg{Action: "arenaJoin", Room: code, Stats: stats}, now)
	r := arenaRoomOf(t, h, a)
	a.x, a.z = 0, 1.2
	b.x, b.z = 1.1, 1.2
	faceAt(a, b.x, b.z)
	// B đỡ (sau cửa sổ parry 280ms): dmg 20 -> 6.
	doSocialAt(t, h, b, clientMsg{Action: "arenaGuard", Move: "guard"}, now)
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaHit", Move: "punch"}, now.Add(400*time.Millisecond))
	mustOK(t, reply, "đấm bị đỡ")
	if r.fighters["s-b"].hp != 54 {
		t.Fatalf("đỡ -70%%: hp=%v muốn 54", r.fighters["s-b"].hp)
	}
	// B né: miễn sát thương.
	doSocialAt(t, h, b, clientMsg{Action: "arenaGuard", Move: "dodge"}, now.Add(time.Second))
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaHit", Move: "punch"}, now.Add(time.Second))
	mustOK(t, reply, "đấm bị né")
	if r.fighters["s-b"].hp != 54 {
		t.Fatalf("né miễn sát thương: hp=%v", r.fighters["s-b"].hp)
	}
	// Hết thể lực: chiêu bị chặn.
	r.fighters["s-a"].stamina = 5
	reply, _ = doSocialAt(t, h, a, clientMsg{Action: "arenaHit", Move: "special"},
		now.Add(2*time.Second))
	if reply["reason"] != "stamina" {
		t.Fatalf("thiếu thể lực phải bị chặn: %v", reply)
	}
}
