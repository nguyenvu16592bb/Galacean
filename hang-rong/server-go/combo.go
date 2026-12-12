package main

// combo.go — Combo engine dùng chung battle đấu trường (arena) + PvP Pro.
// Chuỗi dài nhiều nhánh đấm/đá/chiêu, combo trên không, hất tường, parry,
// né phản công, finisher máu thấp, tối thượng tích nộ, hạng D→SSS theo
// hit + độ đa dạng (lặp đòn giảm điểm), damage scaling chống spam,
// đối thủ tech/roll thoát chuỗi, boss kháng combo + pha phá giáp.
// Server là nguồn chân lý từng hit; client chỉ hiển thị (combo-engine.js
// là bản gương cho phòng tập offline/Practice).

import (
	"math"
	"time"
)

// comboRankOf: hạng theo điểm combo.
func comboRankOf(score int) string {
	switch {
	case score >= 600:
		return "SSS"
	case score >= 420:
		return "SS"
	case score >= 280:
		return "S"
	case score >= 180:
		return "A"
	case score >= 110:
		return "B"
	case score >= 60:
		return "C"
	case score >= 25:
		return "D"
	default:
		return ""
	}
}

// comboScaling: hệ số sát thương theo số hit đã nối (chống spam chuỗi dài).
func comboScaling(hits int) float64 {
	if hits <= 4 {
		return 1
	}
	s := 1 - float64(hits-4)*0.07
	if s < 0.45 {
		s = 0.45
	}
	return s
}

// comboRankReward: thưởng tiền/EXP khi KO bằng chuỗi đạt hạng.
func comboRankReward(rank string) (cash int, xp int) {
	switch rank {
	case "SSS":
		return 20000, 30
	case "SS":
		return 12000, 20
	case "S":
		return 8000, 14
	case "A":
		return 4000, 8
	case "B":
		return 2000, 5
	case "C":
		return 1000, 3
	default:
		return 0, 0
	}
}

// Vũ khí chợ: mỗi loại một phong cách combo (hệ số dmg + điểm đa dạng).
var comboWeapons = map[string]struct {
	label string
	mul   float64
}{
	"weapon":   {"🪑 ghế nhựa", 1.5},
	"broom":    {"🧹 chổi quét chợ", 1.35},
	"pan":      {"🍳 chảo gang", 1.65},
	"umbrella": {"☂️ ô che mưa", 1.3},
	"ganh":     {"🎋 đòn gánh", 1.55},
}

// comboHitResult mô tả 1 hit đã qua combo engine.
type comboHitResult struct {
	dmgMul   float64 // hệ số nhân thêm vào sát thương gốc
	scoreAdd int
	notes    []string
	launch   bool // hất tung đối thủ
	finisher bool
	ultimate bool
}

// arenaComboRegister đăng ký 1 hit trúng của me lên victim (fighter hoặc
// NPC/boss) và trả hệ số sát thương + điểm. victimHpFrac = hp/maxHp trước hit.
func (me *arenaFighter) arenaComboRegister(move string, victimHpFrac float64,
	victimLaunched, isBoss bool, now time.Time) comboHitResult {
	// Chuỗi hết hạn 2,2s không nối hit -> reset (tech/roll thoát chuỗi:
	// nạn nhân né/đỡ thành công cũng cắt chuỗi ở arenaDamagePlayerLocked).
	if now.Sub(me.comboLastAt) > 2200*time.Millisecond {
		me.combo = 0
		me.comboScore = 0
		me.comboMoves = map[string]int{}
	}
	if me.comboMoves == nil {
		me.comboMoves = map[string]int{}
	}
	res := comboHitResult{dmgMul: comboScaling(me.combo)}
	// Boss kháng combo khi còn giáp (hp>50%): scaling sâu hơn; phá giáp
	// (hp<=50%) điểm combo +50%.
	if isBoss {
		if victimHpFrac > 0.5 {
			res.dmgMul *= 0.75
			res.notes = append(res.notes, "boss-armor")
		} else {
			res.notes = append(res.notes, "armor-break")
		}
	}
	// Đa dạng: đổi đòn +điểm, lặp đòn giảm điểm.
	repeat := me.comboMoves[move]
	switch {
	case repeat == 0:
		res.scoreAdd += 18
		res.notes = append(res.notes, "branch")
	case repeat == 1:
		res.scoreAdd += 10
	default:
		res.scoreAdd += 4
		res.notes = append(res.notes, "repeat")
	}
	me.comboMoves[move]++
	me.combo++
	me.comboLastAt = now
	res.scoreAdd += 10 + me.combo*2
	// Combo trên không: đánh đối thủ đang bị hất tung.
	if victimLaunched {
		res.scoreAdd += 25
		res.dmgMul *= 1.15
		res.notes = append(res.notes, "air")
	}
	// Hất tung: đá khi chuỗi >=2 hoặc chiêu đặc biệt.
	if (move == "kick" && me.combo >= 2) || move == "special" {
		res.launch = true
	}
	// Né phản công: vừa né xong đánh lại trong 1,2s.
	if now.Before(me.counterUntil) {
		res.dmgMul *= 1.4
		res.scoreAdd += 30
		res.notes = append(res.notes, "counter")
		me.counterUntil = time.Time{}
	}
	// Vũ khí chợ: điểm phong cách.
	if now.Before(me.weaponUntil) && me.weaponKind != "" {
		res.scoreAdd += 8
		res.notes = append(res.notes, "weapon:"+me.weaponKind)
	}
	// Finisher: đối thủ máu thấp + chuỗi dài.
	if victimHpFrac <= 0.25 && me.combo >= 4 {
		res.finisher = true
		res.dmgMul *= 1.5
		res.scoreAdd += 60
		res.notes = append(res.notes, "finisher")
	}
	// Tối thượng: nộ đầy + chiêu đặc biệt.
	if move == "special" && me.rage >= 100 {
		res.ultimate = true
		res.dmgMul *= 1.8
		res.scoreAdd += 80
		res.notes = append(res.notes, "ultimate")
		me.rage = 0
	}
	if isBoss && victimHpFrac <= 0.5 {
		res.scoreAdd = int(float64(res.scoreAdd) * 1.5)
	}
	me.comboScore += res.scoreAdd
	if me.combo > me.bestCombo {
		me.bestCombo = me.combo
	}
	// Tích nộ khi đánh trúng.
	me.rage = math.Min(100, me.rage+8)
	return res
}

// arenaComboReset cắt chuỗi (hụt đòn, bị đánh, nạn nhân tech/roll thoát).
func (me *arenaFighter) arenaComboReset() {
	me.combo = 0
	me.comboScore = 0
	me.comboMoves = map[string]int{}
}
