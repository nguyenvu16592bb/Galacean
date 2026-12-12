package main

// Test bảng 200 cấp đơn điệu + điểm tiềm năng validate + boss mode arena
// (mở khóa theo cấp, pha 2 triệu hồi, chia thưởng đóng góp, kỷ lục).

import (
	"path/filepath"
	"testing"
	"time"
)

func TestLevelTable200Monotonic(t *testing.T) {
	if len(levelTable) != 200 {
		t.Fatalf("bảng cấp phải đủ 200, có %d", len(levelTable))
	}
	for i := 1; i < 200; i++ {
		a, b := levelTable[i-1], levelTable[i]
		if b.HP < a.HP || b.ATK < a.ATK || b.DEF < a.DEF || b.Energy < a.Energy ||
			b.Crit < a.Crit || b.Accuracy < a.Accuracy || b.Evasion < a.Evasion ||
			b.Speed < a.Speed || b.Stamina < a.Stamina || b.Reputation < a.Reputation ||
			b.Potential != a.Potential+3 || b.XPTotal <= a.XPTotal {
			t.Fatalf("cấp %d không đơn điệu: %+v -> %+v", b.Level, a, b)
		}
	}
	if levelTable[199].XPNeed != 0 || levelTable[199].Potential != 597 {
		t.Fatalf("cấp 200 sai: %+v", levelTable[199])
	}
	if len(bossDefs) != 41 {
		t.Fatalf("boss phải 41 (1 khởi đầu + 20 chính + 20 phụ), có %d", len(bossDefs))
	}
	if bossByLevel(200) == nil || bossByLevel(200).Level != 200 || bossByLevel(1).Level != 1 {
		t.Fatal("boss cấp 1/200 thiếu")
	}
}

func TestPotentialAllocValidate(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	p := addSocialPlayer(h, "s-pot", "k1", "Tiềm Năng", "street", 500000)
	p.account.Level = 10 // 27 điểm
	now := time.Now()
	for i := 0; i < 27; i++ {
		reply, _ := doSocialAt(t, h, p, clientMsg{Action: "potentialAlloc", ID: "str"}, now)
		mustOK(t, reply, "phân bổ điểm")
	}
	reply, _ := doSocialAt(t, h, p, clientMsg{Action: "potentialAlloc", ID: "str"}, now)
	if reply["ok"] != false || reply["reason"] != "no_points" {
		t.Fatalf("hết điểm phải bị chặn: %v", reply)
	}
	reply, _ = doSocialAt(t, h, p, clientMsg{Action: "potentialAlloc", ID: "reset"}, now)
	mustOK(t, reply, "tẩy điểm")
	if p.account.Potential.spent() != 0 || p.account.Cash != 450000 {
		t.Fatalf("tẩy điểm sai: pot=%+v cash=%d", p.account.Potential, p.account.Cash)
	}
	// Save hack vượt điểm -> normalize kẹp.
	p.account.Potential = potential{Str: 999}
	normalizePotential(p.account)
	if p.account.Potential.spent() > 27 {
		t.Fatalf("normalize phải kẹp điểm: %+v", p.account.Potential)
	}
}

func TestArenaBossModeUnlockPhaseReward(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "s-an", "k1", "An", "battle", 500000)
	binh := addSocialPlayer(h, "s-binh", "k2", "Bình", "battle", 500000)
	stats := &battleStats{Damage: 60, Defense: 50, Health: 500}
	now := time.Now()
	// Boss Lv10 khóa khi cấp 1.
	reply, _ := doSocialAt(t, h, an, clientMsg{Action: "arenaCreate", Mode: "boss",
		BossLevel: 10, Stats: stats}, now)
	if reply["ok"] != false || reply["reason"] != "boss_locked" {
		t.Fatalf("boss chưa mở khóa phải bị chặn: %v", reply)
	}
	an.account.Level = 10
	binh.account.Level = 10
	reply, _ = doSocialAt(t, h, an, clientMsg{Action: "arenaCreate", Mode: "boss",
		BossLevel: 1, Stats: stats}, now)
	mustOK(t, reply, "tạo phòng boss Lv1")
	code := reply["room"].(string)
	reply, _ = doSocialAt(t, h, binh, clientMsg{Action: "arenaJoin", Room: code, Stats: stats}, now)
	mustOK(t, reply, "Bình vào phòng boss")
	r := arenaRoomOf(t, h, an)
	if len(r.npcs) != 3 || !r.npcs[0].boss {
		t.Fatalf("boss + 2 đàn em phải xuất hiện: %d npcs", len(r.npcs))
	}
	// Đưa boss xuống pha 2 -> tick triệu hồi thêm đàn em.
	h.mu.Lock()
	r.npcs[0].hp = r.npcs[0].maxHp * 0.5
	h.mu.Unlock()
	arenaTickAt(h, now.Add(time.Second))
	if r.bossPhase != 2 || len(r.npcs) < 5 {
		t.Fatalf("pha 2 phải triệu hồi: phase=%d npcs=%d", r.bossPhase, len(r.npcs))
	}
	// Cả hai đánh đóng góp rồi hạ hết NPC -> chia thưởng + kỷ lục.
	an.x, an.z = r.npcs[0].x-1, r.npcs[0].z
	binh.x, binh.z = r.npcs[0].x+1, r.npcs[0].z
	faceAt(an, r.npcs[0].x, r.npcs[0].z)
	faceAt(binh, r.npcs[0].x, r.npcs[0].z)
	cashA, cashB := an.account.Cash, binh.account.Cash
	now = now.Add(2 * time.Second)
	reply, _ = doSocialAt(t, h, an, clientMsg{Action: "arenaHit", Move: "punch"}, now)
	mustOK(t, reply, "An đánh boss")
	reply, _ = doSocialAt(t, h, binh, clientMsg{Action: "arenaHit", Move: "punch"}, now)
	mustOK(t, reply, "Bình đánh boss")
	h.mu.Lock()
	for _, n := range r.npcs {
		n.hp, n.dead = 0, true
	}
	h.mu.Unlock()
	arenaTickAt(h, now.Add(time.Second))
	if r.phase != "finished" {
		t.Fatalf("hạ boss xong trận phải kết thúc, phase=%s", r.phase)
	}
	gainA, gainB := an.account.Cash-cashA, binh.account.Cash-cashB
	if gainA <= 0 || gainB <= 0 || gainA+gainB != 20000 {
		t.Fatalf("chia thưởng boss sai: A+%d B+%d", gainA, gainB)
	}
	if an.account.BossKills["boss-1"] != 1 || an.account.BossBestMs["boss-1"] <= 0 {
		t.Fatalf("kỷ lục boss chưa lưu: %+v %+v", an.account.BossKills, an.account.BossBestMs)
	}
}
