package main

// Test combo engine dùng chung: hạng D→SSS, scaling, đa dạng/lặp đòn,
// combo trên không, finisher, tối thượng, boss giáp/phá giáp, parry phản
// đòn + tech cắt chuỗi trong arena thật.

import (
	"path/filepath"
	"testing"
	"time"
)

func TestComboRankScalingVariety(t *testing.T) {
	if comboRankOf(0) != "" || comboRankOf(25) != "D" || comboRankOf(280) != "S" ||
		comboRankOf(420) != "SS" || comboRankOf(600) != "SSS" {
		t.Fatal("bảng hạng combo sai")
	}
	if comboScaling(4) != 1 || comboScaling(10) >= 0.6 || comboScaling(30) != 0.45 {
		t.Fatalf("scaling sai: %v %v %v", comboScaling(4), comboScaling(10), comboScaling(30))
	}
	now := time.Now()
	// Chuỗi đa dạng 7 hit phải điểm cao hơn chuỗi lặp 1 đòn 7 hit.
	varied := &arenaFighter{}
	moves := []string{"punch", "kick", "special", "punch", "kick", "special", "punch"}
	for i, m := range moves {
		varied.arenaComboRegister(m, 1, i == 3, false, now.Add(time.Duration(i)*400*time.Millisecond))
	}
	spam := &arenaFighter{}
	for i := 0; i < 7; i++ {
		spam.arenaComboRegister("punch", 1, false, false, now.Add(time.Duration(i)*400*time.Millisecond))
	}
	if varied.combo != 7 || varied.comboScore <= spam.comboScore {
		t.Fatalf("đa dạng phải hơn lặp đòn: varied=%d spam=%d", varied.comboScore, spam.comboScore)
	}
	if comboRankOf(varied.comboScore) == "" {
		t.Fatalf("chuỗi 7 hit phải có hạng, điểm=%d", varied.comboScore)
	}
	// Hết cửa sổ 2,2s -> chuỗi reset.
	varied.arenaComboRegister("punch", 1, false, false, now.Add(10*time.Second))
	if varied.combo != 1 {
		t.Fatalf("chuỗi phải reset sau cửa sổ, combo=%d", varied.combo)
	}
}

func TestComboFinisherUltimateBossArmor(t *testing.T) {
	now := time.Now()
	f := &arenaFighter{rage: 100}
	for i := 0; i < 4; i++ {
		f.arenaComboRegister("punch", 1, false, false, now.Add(time.Duration(i)*300*time.Millisecond))
	}
	res := f.arenaComboRegister("special", 0.2, true, false, now.Add(1500*time.Millisecond))
	if !res.finisher || !res.ultimate || !res.launch {
		t.Fatalf("phải có finisher+tối thượng+hất tung: %+v", res)
	}
	if f.rage != 8 { // tiêu hết nộ rồi +8 hit này
		t.Fatalf("nộ sau tối thượng phải reset, rage=%v", f.rage)
	}
	boss := &arenaFighter{}
	armored := boss.arenaComboRegister("punch", 0.9, false, true, now)
	broken := boss.arenaComboRegister("kick", 0.4, false, true, now.Add(300*time.Millisecond))
	if armored.dmgMul >= 1 {
		t.Fatalf("boss còn giáp phải kháng combo: %v", armored.dmgMul)
	}
	if broken.scoreAdd <= armored.scoreAdd {
		t.Fatalf("phá giáp điểm phải cao hơn: %d vs %d", broken.scoreAdd, armored.scoreAdd)
	}
}

func TestArenaParryTechAndComboState(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "s-an", "k1", "An", "battle", 500000)
	binh := addSocialPlayer(h, "s-binh", "k2", "Bình", "battle", 500000)
	stats := &battleStats{Damage: 30, Defense: 0, Health: 200}
	now := time.Now()
	reply, _ := doSocialAt(t, h, an, clientMsg{Action: "arenaCreate", Mode: "ffa", Stats: stats}, now)
	mustOK(t, reply, "tạo FFA")
	code := reply["room"].(string)
	reply, _ = doSocialAt(t, h, binh, clientMsg{Action: "arenaJoin", Room: code, Stats: stats}, now)
	mustOK(t, reply, "Bình vào phòng")
	an.x, an.z, binh.x, binh.z = 0, 1.2, 1.2, 1.2
	faceAt(an, binh.x, binh.z)
	faceAt(binh, an.x, an.z)
	// An đánh trúng 2 hit -> combo + điểm + hạng trong state.
	for i := 0; i < 2; i++ {
		now = now.Add(600 * time.Millisecond)
		reply, _ = doSocialAt(t, h, an, clientMsg{Action: "arenaHit", Move: "punch"}, now)
		mustOK(t, reply, "An đấm")
	}
	r := arenaRoomOf(t, h, an)
	anF := r.fighters[an.id]
	if anF.combo < 2 || anF.comboScore <= 0 {
		t.Fatalf("combo phải nối: hits=%d score=%d", anF.combo, anF.comboScore)
	}
	// Bình đỡ đúng nhịp (parry) -> An choáng + chuỗi bị cắt.
	now = now.Add(600 * time.Millisecond)
	reply, _ = doSocialAt(t, h, binh, clientMsg{Action: "arenaGuard", Move: "guard"}, now)
	mustOK(t, reply, "Bình đỡ")
	now = now.Add(100 * time.Millisecond)
	reply, _ = doSocialAt(t, h, an, clientMsg{Action: "arenaHit", Move: "punch"}, now)
	mustOK(t, reply, "An đấm vào parry")
	if anF.combo != 0 {
		t.Fatalf("parry phải cắt chuỗi An, combo=%d", anF.combo)
	}
	// An đang choáng: đánh tiếp bị từ chối.
	now = now.Add(100 * time.Millisecond)
	reply, _ = doSocialAt(t, h, an, clientMsg{Action: "arenaHit", Move: "kick"}, now)
	if reply["ok"] != false || reply["reason"] != "stunned" {
		t.Fatalf("choáng phải chặn đòn: %v", reply)
	}
}
