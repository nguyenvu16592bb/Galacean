package main

import (
	"math"
	"testing"
)

func TestQgUnlockAndMaxY(t *testing.T) {
	cases := []struct {
		mode, level int
	}{
		{qgJump, 1}, {qgDash, 5}, {qgDouble, 10}, {qgWall, 20},
		{qgGlide, 35}, {qgFly, 50}, {qgWater, 80}, {qgTriple, 120},
	}
	for _, c := range cases {
		if got := qgUnlockLevel(c.mode); got != c.level {
			t.Errorf("unlock mode %d = %d, muốn %d", c.mode, got, c.level)
		}
	}
	if qgMaxY(1) != 1.2 || qgMaxY(50) != 6.8 || qgMaxY(200) != 12.5 {
		t.Errorf("maxY mốc sai: %v %v %v", qgMaxY(1), qgMaxY(50), qgMaxY(200))
	}
	if qgMaxY(80) < 8.2 {
		t.Errorf("Lv80 phải bay qua mái cao nhất 8,1m, maxY=%v", qgMaxY(80))
	}
}

// Move cũ (y=0, qg=0) phải hành xử như clampMove: trần 8 m/s mặt đất.
func TestQgGroundMoveUnchanged(t *testing.T) {
	st := &qgState{}
	r := qgValidateMove(st, 1, false, 0, 0, 100, 0, 0, qgGround, 0.1)
	if r.X > 8*0.1+0.35+0.001 || r.Y != 0 || r.Mode != qgGround {
		t.Errorf("move đất bị kẹp sai: %+v", r)
	}
	r = qgValidateMove(st, 1, false, r.X, 0, r.X+0.5, 0, 0, qgGround, 0.1)
	if !r.OK {
		t.Errorf("move đất hợp lệ bị báo lỗi: %+v", r)
	}
}

// Cấp thấp khai bay cao: bị hạ mode + kẹp trần độ cao theo cấp.
func TestQgLowLevelCannotFly(t *testing.T) {
	st := &qgState{}
	r := qgValidateMove(st, 10, false, 0, 0, 0, 0, 9, qgFly, 0.1)
	if r.Mode == qgFly || r.Y > qgMaxY(10)+0.001 || r.OK {
		t.Errorf("Lv10 bay gian lận không bị chặn: %+v", r)
	}
	// Nhảy đôi Lv9 cũng chưa mở.
	st2 := &qgState{}
	r = qgValidateMove(st2, 9, false, 0, 0, 0, 0, 1.5, qgDouble, 0.1)
	if r.Mode == qgDouble {
		t.Errorf("Lv9 nhảy đôi không bị chặn: %+v", r)
	}
}

// Bay hợp lệ Lv100: leo dần trong trần, tốc độ ngang theo flySpeed.
func TestQgValidFlightAndClimbCap(t *testing.T) {
	st := &qgState{}
	x, y := 0.0, 0.0
	// Nhảy lên trước rồi bay.
	r := qgValidateMove(st, 100, false, x, 0, x, 0, 0.6, qgJump, 0.1)
	y = r.Y
	for i := 0; i < 20; i++ {
		r = qgValidateMove(st, 100, false, x, 0, x+0.7, 0, y+0.3, qgFly, 0.1)
		x, y = r.X, r.Y
		if r.Mode != qgFly {
			t.Fatalf("bay hợp lệ bị hạ mode ở bước %d: %+v", i, r)
		}
	}
	if y < 4 {
		t.Errorf("bay 2s phải lên được >4m, y=%v", y)
	}
	// Leo vọt 5m trong 0,1s: bị kẹp tốc độ dọc.
	r = qgValidateMove(st, 100, false, x, 0, x, 0, y+5, qgFly, 0.1)
	if r.Y-y > qgStatsFor(100).flyClimb*0.1+0.21 || r.OK {
		t.Errorf("leo vọt không bị kẹp: %+v (y trước %v)", r, y)
	}
}

// Bay quá thời gian tối đa / hết thể lực: ép rơi, cấm leo tiếp.
func TestQgFlyTimeoutAndStamina(t *testing.T) {
	st := &qgState{}
	y := 0.0
	r := qgValidateMove(st, 50, false, 0, 0, 0, 0, 0.6, qgJump, 0.1)
	y = r.Y
	forced := false
	for i := 0; i < 80; i++ { // 8s > flyMaxSec Lv50 = 3s
		r = qgValidateMove(st, 50, false, 0, 0, 0, 0, y+0.2, qgFly, 0.1)
		y = r.Y
		if r.Mode == qgFall && r.Reason == "fly-timeout" {
			forced = true
			break
		}
	}
	if !forced {
		t.Errorf("bay quá 3s ở Lv50 không bị ép rơi, y=%v mode=%d", y, r.Mode)
	}
	// Thể lực gương phải đã tiêu hao đáng kể.
	if st.stamina > qgStatsFor(50).staminaMax*0.6 {
		t.Errorf("thể lực bay không tiêu hao: %v", st.stamina)
	}
	// Chạm đất hồi thể lực.
	for i := 0; i < 60; i++ {
		qgValidateMove(st, 50, false, 0, 0, 0, 0, 0, qgGround, 0.1)
	}
	if st.stamina < qgStatsFor(50).staminaMax*0.9 {
		t.Errorf("chạm đất 6s thể lực chưa hồi: %v", st.stamina)
	}
}

// Khu cấm bay (battle/trong nhà): bay bị hạ, trần 1,15m.
func TestQgNoFlyZone(t *testing.T) {
	st := &qgState{}
	r := qgValidateMove(st, 200, true, 0, 0, 0, 0, 6, qgFly, 0.1)
	if r.Mode == qgFly || r.Y > 1.15+0.001 {
		t.Errorf("khu cấm bay vẫn bay được: %+v", r)
	}
	if !qgNoFlyArea("battle") || qgNoFlyArea("street") {
		t.Error("qgNoFlyArea sai")
	}
}

// Dash: burst nhanh hợp lệ ngắn, dash liên tục bị hạ trần tốc độ.
func TestQgDashBurstCap(t *testing.T) {
	st := &qgState{}
	x := 0.0
	r := qgValidateMove(st, 30, false, x, 0, x+1.1, 0, 0, qgDash, 0.1)
	x = r.X
	if x < 0.9 {
		t.Errorf("dash hợp lệ bị kẹp quá tay: x=%v", x)
	}
	for i := 0; i < 10; i++ { // dash 1s liên tục = gian lận tốc độ
		r = qgValidateMove(st, 30, false, x, 0, x+1.1, 0, 0, qgDash, 0.1)
		x = r.X
	}
	// Gói cuối chỉ được đi tối đa trần đất 8*0,1+0,35.
	prev := x
	r = qgValidateMove(st, 30, false, x, 0, x+5, 0, 0, qgDash, 0.1)
	if r.X-prev > 8*0.1+0.35+0.001 {
		t.Errorf("dash liên tục vẫn nhanh: đi %v m/0,1s", r.X-prev)
	}
}

// Lơ lửng không rơi (hack treo trời) bị ép rơi sau 5s; NaN bị giữ nguyên.
func TestQgHoverAndNaN(t *testing.T) {
	st := &qgState{}
	r := qgValidateMove(st, 30, false, 0, 0, 0, 0, 0.8, qgJump, 0.1)
	y := r.Y
	forced := false
	for i := 0; i < 70; i++ {
		r = qgValidateMove(st, 30, false, 0, 0, 0, 0, y, qgFall, 0.1)
		if r.Reason == "air-timeout" {
			forced = true
			break
		}
	}
	if !forced {
		t.Error("treo trời 7s không bị ép rơi")
	}
	r = qgValidateMove(st, 30, false, 1, 2, math.NaN(), 0, 0, qgGround, 0.1)
	if r.OK || r.X != 1 || r.Z != 2 {
		t.Errorf("NaN không bị giữ nguyên vị trí: %+v", r)
	}
	// Presence: trên đất rỗng (omitempty), đang bay có y/qg.
	st2 := &qgState{}
	if y, qg := qgPresence(st2); y != 0 || qg != 0 {
		t.Errorf("presence mặt đất phải rỗng: %v %d", y, qg)
	}
	qgValidateMove(st2, 100, false, 0, 0, 0, 0, 0.6, qgJump, 0.1)
	if y, qg := qgPresence(st2); y <= 0 || qg != qgJump {
		t.Errorf("presence đang nhảy sai: %v %d", y, qg)
	}
}
