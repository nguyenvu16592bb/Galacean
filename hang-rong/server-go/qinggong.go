package main

// qinggong.go — Validate KINH CÔNG phía server (giai đoạn 1: module +
// test riêng, CHƯA nối handleMove — xem docs/qinggong-vfx/INTEGRATION.md).
// Gương đúng công thức src/world/qinggong.ts: mốc mở khóa theo cấp, trần
// độ cao, tốc độ ngang/dọc, thời gian bay/chạy tường tối đa, thể lực tiêu
// hao/hồi. Client sửa số không bay gian lận được: gói move mở rộng
// {x,z,yaw,spread,area, y, qg} đi qua qgValidateMove, kết quả đã kẹp mới
// ghi vào presence (playerJSON thêm y/qg omitempty cho người khác thấy).
// Move cũ không có y/qg: y=0, qg=0 -> hành vi y hệt clampMove hiện tại
// (trần ngang mặt đất vẫn 8 m/s).

import "math"

// Mã trạng thái kinh công (khớp QG_CODE phía client).
const (
	qgGround = iota
	qgJump
	qgDouble
	qgDash
	qgGlide
	qgFly
	qgWall
	qgWater
	qgFall
	qgTriple
)

// qgUnlockLevel: cấp mở khóa từng mode (0 = không hợp lệ).
func qgUnlockLevel(mode int) int {
	switch mode {
	case qgGround, qgJump, qgFall:
		return 1
	case qgDash:
		return 5
	case qgDouble:
		return 10
	case qgWall:
		return 20
	case qgGlide:
		return 35
	case qgFly:
		return 50
	case qgWater:
		return 80
	case qgTriple:
		return 120
	}
	return 0
}

// qgMaxY: trần độ cao theo cấp, nội suy tuyến tính giữa các mốc (khớp TS).
func qgMaxY(level int) float64 {
	pts := [][2]float64{
		{1, 1.2}, {5, 1.6}, {10, 2.8}, {20, 3.6}, {35, 4.8},
		{50, 6.8}, {80, 8.6}, {120, 10.2}, {160, 11.2}, {200, 12.5},
	}
	lv := float64(clampLevel(level))
	for i := 1; i < len(pts); i++ {
		if lv <= pts[i][0] {
			l0, y0 := pts[i-1][0], pts[i-1][1]
			l1, y1 := pts[i][0], pts[i][1]
			return y0 + (y1-y0)*(lv-l0)/(l1-l0)
		}
	}
	return 12.5
}

type qgStats struct {
	staminaMax, jumpVel, dashSpeed, flySpeed, flyClimb, flyMaxSec, flyDrain float64
	glideSpeed, wallMaxSec, regenPerSec                                     float64
}

func qgStatsFor(level int) qgStats {
	lv := clampLevel(level)
	t := float64(lv-1) / 199
	st := qgStats{
		staminaMax:  100 + float64(lv-1)*2,
		jumpVel:     5.0 + 2.6*math.Pow(t, 0.7),
		dashSpeed:   9 + 4*t,
		flySpeed:    6.5 + 4.5*t,
		flyClimb:    2.6 + 1.4*t,
		flyDrain:    38 - 10*t,
		glideSpeed:  7 + 3*t,
		regenPerSec: 26 + 30*t,
	}
	if lv >= 50 {
		st.flyMaxSec = 3 + 6*clamp(float64(lv-50)/150, 0, 1)
	}
	if lv >= 20 {
		st.wallMaxSec = 1.2 + 2.3*clamp(float64(lv-20)/180, 0, 1)
	}
	return st
}

// qgMaxHorizSpeed: trần tốc độ ngang theo mode (+15% biên mạng), khớp TS.
// Dash bị giới hạn thêm theo thời gian dash liên tục trong validator.
func qgMaxHorizSpeed(mode, level int) float64 {
	st := qgStatsFor(level)
	switch mode {
	case qgDash:
		return st.dashSpeed * 1.15
	case qgFly:
		return st.flySpeed * 1.15
	case qgGlide:
		return st.glideSpeed * 1.15
	case qgWall:
		return 8.5
	case qgWater, qgJump, qgDouble, qgTriple, qgFall:
		return 9.5
	}
	return maxSpeed // mặt đất: 8 m/s như move cũ
}

// qgState: trạng thái kinh công server giữ cho mỗi player (thêm vào struct
// player khi tích hợp). Thể lực là bản gương chống gian lận, không lưu bền.
type qgState struct {
	init     bool
	y        float64
	mode     int
	stamina  float64
	airSec   float64 // liên tục trên không (không tính glide/fly/wall riêng)
	flySec   float64
	wallSec  float64
	dashSec  float64
	grounded bool
}

type qgResult struct {
	X, Z, Y float64
	Mode    int
	OK      bool   // false nếu phải kẹp/sửa gói (vẫn áp vị trí đã kẹp)
	Reason  string // "" | locked | no-fly-zone | too-high | too-fast | fly-timeout | wall-timeout | air-timeout | no-stamina | nan
}

// qgValidateMove kẹp 1 gói move mở rộng. curX/curZ là vị trí server hiện
// tại, dt giây từ gói move trước (tự kẹp [0.01, 0.5] như clampMove),
// noFly = trong nhà/battle/khu cấm bay. Không bao giờ disconnect: gói gian
// lận bị kẹp về giới hạn hợp lệ và mode bị hạ xuống fall/ground.
func qgValidateMove(st *qgState, level int, noFly bool,
	curX, curZ, targetX, targetZ, targetY float64, mode int, dt float64) qgResult {

	stats := qgStatsFor(level)
	if !st.init {
		st.init = true
		st.stamina = stats.staminaMax
		st.grounded = true
	}
	res := qgResult{OK: true}
	if math.IsNaN(targetX) || math.IsNaN(targetZ) || math.IsNaN(targetY) ||
		math.IsInf(targetX, 0) || math.IsInf(targetZ, 0) || math.IsInf(targetY, 0) {
		return qgResult{X: curX, Z: curZ, Y: st.y, Mode: st.mode, OK: false, Reason: "nan"}
	}
	dt = clamp(dt, moveDtMin, moveDtMax)
	prevY, prevMode := st.y, st.mode

	// Mode lạ / chưa mở khóa cấp -> hạ xuống fall/ground, không cho bay.
	if qgUnlockLevel(mode) == 0 || level < qgUnlockLevel(mode) {
		if targetY > 0.03 {
			mode = qgFall
		} else {
			mode = qgGround
		}
		res.OK, res.Reason = false, "locked"
	}
	// Khu cấm bay: cấm bay/lướt gió/chạy tường/đạp nước, trần nhảy thấp.
	if noFly && (mode == qgFly || mode == qgGlide || mode == qgWall || mode == qgWater) {
		if targetY > 0.03 {
			mode = qgFall
		} else {
			mode = qgGround
		}
		res.OK, res.Reason = false, "no-fly-zone"
	}

	grounded := targetY <= 0.03 && (mode == qgGround || mode == qgWater)
	// Chi phí chuyển trạng thái (nhảy/nhảy đôi/ba/lướt) trừ 1 lần.
	if mode != prevMode {
		cost := 0.0
		switch mode {
		case qgJump:
			cost = 4
		case qgDouble:
			cost = 8
		case qgTriple:
			cost = 10
		case qgDash:
			cost = 12
		}
		if cost > 0 {
			if st.stamina < cost && mode != qgJump {
				mode = qgFall
				res.OK, res.Reason = false, "no-stamina"
			} else {
				st.stamina = math.Max(0, st.stamina-cost)
			}
		}
	}

	if grounded {
		// Hồi thể lực chỉ khi gói trước cũng trên đất (không hồi giữa trời).
		if st.grounded {
			st.stamina = math.Min(stats.staminaMax, st.stamina+stats.regenPerSec*dt)
		}
		st.airSec, st.flySec, st.wallSec, st.dashSec = 0, 0, 0, 0
	} else {
		// Tiêu hao liên tục theo mode.
		drain := 0.0
		switch mode {
		case qgFly:
			drain = stats.flyDrain
			st.flySec += dt
		case qgGlide:
			drain = 6
		case qgWall:
			drain = 10
			st.wallSec += dt
		case qgWater:
			drain = 8
		}
		if drain > 0 {
			st.stamina = math.Max(0, st.stamina-drain*dt)
		}
		if mode == qgDash {
			st.dashSec += dt
		} else {
			st.dashSec = 0
		}
		if mode != qgFly {
			st.flySec = 0
		}
		if mode != qgWall {
			st.wallSec = 0
		}
		// Hết thể lực / quá thời gian bay / chạy tường: ép rơi, cấm leo cao.
		forceFall := ""
		if st.stamina <= 0 && (mode == qgFly || mode == qgGlide || mode == qgWall || mode == qgWater) {
			forceFall = "no-stamina"
		}
		if mode == qgFly && st.flySec > stats.flyMaxSec+0.35 {
			forceFall = "fly-timeout"
		}
		if mode == qgWall && st.wallSec > stats.wallMaxSec+0.35 {
			forceFall = "wall-timeout"
		}
		st.airSec += dt
		// Nhảy/nhảy đôi/ba/rơi thuần túy không thể lơ lửng quá 5s.
		if (mode == qgJump || mode == qgDouble || mode == qgTriple || mode == qgFall) &&
			st.airSec > 5 && targetY >= prevY-0.01 {
			forceFall = "air-timeout"
		}
		if forceFall != "" {
			mode = qgFall
			if targetY > prevY {
				targetY = prevY
			}
			res.OK, res.Reason = false, forceFall
		}
	}

	// Trần độ cao theo cấp (khu cấm bay trần 1,15m).
	capY := qgMaxY(level)
	if noFly && capY > 1.15 {
		capY = 1.15
	}
	y := clamp(targetY, 0, capY)
	if y != targetY {
		res.OK = false
		if res.Reason == "" {
			res.Reason = "too-high"
		}
	}
	// Tốc độ dọc: leo cao không nhanh hơn nhảy/bay hợp lệ (+ slack mạng).
	if !grounded && y > prevY {
		maxRise := 0.0
		switch mode {
		case qgJump, qgDouble, qgTriple:
			maxRise = (stats.jumpVel+0.8)*dt + 0.3
		case qgFly:
			maxRise = stats.flyClimb*dt + 0.2
		case qgWall:
			maxRise = 1.4*dt + 0.15
		case qgGlide, qgDash:
			maxRise = 0.6*dt + 0.1
		default:
			maxRise = 0.1
		}
		if y-prevY > maxRise {
			y = prevY + maxRise
			res.OK = false
			if res.Reason == "" {
				res.Reason = "too-fast"
			}
		}
	}
	// Rơi xuống: cho phép chạm đất/mái (hạ độ cao không phải gian lận),
	// nhưng không xuyên xuống dưới 0 (đã kẹp ở trên).

	// Tốc độ ngang theo mode; dash liên tục quá 0,45s mất trần dash.
	speedCap := qgMaxHorizSpeed(mode, level)
	if mode == qgDash && st.dashSec > 0.45 {
		speedCap = maxSpeed
		res.OK = false
		if res.Reason == "" {
			res.Reason = "too-fast"
		}
	}
	tx, tz := clampToWorld(targetX, targetZ)
	dx, dz := tx-curX, tz-curZ
	dist := math.Hypot(dx, dz)
	maxDist := speedCap*dt + 0.35 // slack 0,35m cho jitter snapshot
	x, z := tx, tz
	if dist > maxDist && dist > 0 {
		scale := maxDist / dist
		x, z = curX+dx*scale, curZ+dz*scale
		res.OK = false
		if res.Reason == "" {
			res.Reason = "too-fast"
		}
	}

	st.y, st.mode, st.grounded = y, mode, grounded
	res.X, res.Z, res.Y, res.Mode = x, z, y, mode
	return res
}

// qgPresence: trường presence gửi cho người khác (omitempty khi trên đất
// để snapshot không phình — đông 32 người chỉ người đang bay mới có y/qg).
func qgPresence(st *qgState) (y float64, qg int) {
	if st == nil || (st.y <= 0.01 && st.mode == qgGround) {
		return 0, 0
	}
	return math.Round(st.y*100) / 100, st.mode
}

// qgNoFlyArea: khu vực cấm bay theo tên area hiện tại. Phố/chợ/cafe/bụi
// đời mở; battle/arena/trong nhà (area tương lai) cấm. Client gương bằng
// qgNoFlyForContext khi vào battle/nhà.
func qgNoFlyArea(area string) bool {
	switch area {
	case "battle", "arena", "pvp", "indoor", "house", "home":
		return true
	}
	return false
}
