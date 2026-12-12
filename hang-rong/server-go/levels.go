package main

// levels.go — Bảng 200 cấp phía server (gương src/data/levels.ts) +
// điểm tiềm năng validate + dữ liệu boss chợ 1→200 (gương
// src/data/bosses.ts). Server là nguồn chân lý cấp/EXP/chỉ số/điểm.

import "math"

type levelRow struct {
	Level, XPNeed, XPTotal, HP, Energy, ATK, DEF, Stamina, Reputation, Potential int
	Crit, Accuracy, Evasion, Speed                                               float64
}

var levelTable [200]levelRow

func init() {
	xpTotal := 0
	for level := 1; level <= 200; level++ {
		xpNeed := 0
		if level < 200 {
			xpNeed = xpNeedFor(level)
		}
		l := float64(level - 1)
		levelTable[level-1] = levelRow{
			Level: level, XPNeed: xpNeed, XPTotal: xpTotal,
			HP:         int(math.Round(50 + l*6 + math.Pow(l, 1.35))),
			Energy:     int(math.Round(50 + l*2.5)),
			ATK:        int(math.Round(8 + l*2.2 + math.Pow(l, 1.2)*0.4)),
			DEF:        int(math.Round(5 + l*1.8 + math.Pow(l, 1.15)*0.3)),
			Crit:       math.Min(45, math.Round((5+l*0.2)*10)/10),
			Accuracy:   math.Min(98, math.Round((85+l*0.07)*10)/10),
			Evasion:    math.Min(35, math.Round((3+l*0.16)*10)/10),
			Speed:      math.Round((3.4+math.Min(1.6, l*0.008))*100) / 100,
			Stamina:    int(math.Round(100 + l*2)),
			Reputation: int(math.Round(10 + l*4 + math.Pow(l, 1.3))),
			Potential:  (level - 1) * 3,
		}
		xpTotal += xpNeed
	}
}

func levelRowOf(level int) levelRow {
	if level < 1 {
		level = 1
	}
	if level > 200 {
		level = 200
	}
	return levelTable[level-1]
}

// potential là điểm tiềm năng đã phân bổ (sức mạnh/thể lực/nhanh nhẹn/
// trí tuệ/may mắn), lưu bền trong account.
type potential struct {
	Str int `json:"str"`
	Vit int `json:"vit"`
	Agi int `json:"agi"`
	Int int `json:"int"`
	Luk int `json:"luk"`
}

func (p potential) spent() int { return p.Str + p.Vit + p.Agi + p.Int + p.Luk }

// normalizePotential kẹp điểm theo cấp (save cũ/hack không vượt tổng).
func normalizePotential(acc *account) {
	maxPts := levelRowOf(acc.Level).Potential
	p := &acc.Potential
	for _, f := range []*int{&p.Str, &p.Vit, &p.Agi, &p.Int, &p.Luk} {
		if *f < 0 {
			*f = 0
		}
		if *f > maxPts {
			*f = maxPts
		}
	}
	for p.spent() > maxPts {
		switch {
		case p.Luk > 0:
			p.Luk--
		case p.Int > 0:
			p.Int--
		case p.Agi > 0:
			p.Agi--
		case p.Vit > 0:
			p.Vit--
		default:
			p.Str--
		}
	}
}

// socialPotentialAlloc: phân bổ 1 điểm (msg.ID = str|vit|agi|int|luk)
// hoặc reset toàn bộ (msg.ID = "reset", tốn 50.000đ).
func (h *hub) socialPotentialAlloc(p *player, msg clientMsg) map[string]any {
	acc := p.account
	normalizePotential(acc)
	free := levelRowOf(acc.Level).Potential - acc.Potential.spent()
	if msg.ID == "reset" {
		if acc.Cash < 50000 {
			return errReply("potentialAlloc", "not_enough_cash")
		}
		acc.Cash -= 50000
		acc.Potential = potential{}
		return okReply("potentialAlloc", map[string]any{
			"potential": acc.Potential, "free": levelRowOf(acc.Level).Potential,
			"cash": acc.Cash})
	}
	if free <= 0 {
		return errReply("potentialAlloc", "no_points")
	}
	switch msg.ID {
	case "str":
		acc.Potential.Str++
	case "vit":
		acc.Potential.Vit++
	case "agi":
		acc.Potential.Agi++
	case "int":
		acc.Potential.Int++
	case "luk":
		acc.Potential.Luk++
	default:
		return errReply("potentialAlloc", "unknown_stat")
	}
	return okReply("potentialAlloc", map[string]any{
		"potential": acc.Potential, "free": free - 1, "cash": acc.Cash})
}

// ---- Boss chợ 1→200 (gương src/data/bosses.ts) ----

type bossDef struct {
	ID     string
	Name   string
	Emoji  string
	Level  int
	Main   bool
	HP     float64
	Dmg    float64
	Def    float64
	Reward int64
	XP     int
}

var bossDefs []bossDef

func init() {
	mains := []struct {
		name, emoji string
	}{
		{"Anh Chị Đầu Chợ", "🧕"}, {"Trùm Bảo Kê Vỉa Hè", "🕶️"},
		{"Bà Trùm Sạp Vàng", "👵"}, {"Ông Trùm Bến Xe", "🚌"},
		{"Vua Chợ Đêm", "🌙"}, {"Chúa Tể Chợ Cá", "🐟"},
		{"Bá Chủ Bến Sông", "⛵"}, {"Đại Ca Khu Công Nhân", "🏭"},
		{"Nữ Hoàng Phố Ẩm Thực", "🍜"}, {"Trùm Sân Ga", "🚂"},
		{"Vua Biển Du Lịch", "🏖️"}, {"Chúa Chợ Đầu Mối", "📦"},
		{"Bá Vương Phố Cổ", "🏮"}, {"Đế Chế Chung Cư", "🏢"},
		{"Thánh Rao Hàng", "📣"}, {"Thần Tài Chợ Lớn", "🧧"},
		{"Võ Lâm Minh Chủ Chợ", "🥋"}, {"Bá Chủ Thiên Hạ Hàng Rong", "👑"},
		{"Phong Thần Bụi Đời", "🪽"}, {"Đế Vương Chợ Lớn", "🌈"},
	}
	subs := []string{"Đệ Tử", "Tay Sai", "Phó Trùm", "Hộ Pháp"}
	{
		row := levelRowOf(1)
		bossDefs = append(bossDefs, bossDef{
			ID: "boss-1", Name: "Chị Hai Đầu Hẻm", Emoji: "🧺", Level: 1, Main: true,
			HP: float64(row.HP) * 6, Dmg: 7, Def: 2, Reward: 20000, XP: 50,
		})
	}
	for i, m := range mains {
		level := (i + 1) * 10
		row := levelRowOf(level)
		bossDefs = append(bossDefs, bossDef{
			ID: bossID(level, true), Name: m.name, Emoji: m.emoji, Level: level, Main: true,
			HP: float64(row.HP) * 14, Dmg: float64(row.ATK) * 0.85, Def: float64(row.DEF) * 0.7,
			Reward: int64(30000 + level*2500), XP: 60 + level*4,
		})
		subLevel := level - 5
		srow := levelRowOf(subLevel)
		bossDefs = append(bossDefs, bossDef{
			ID: bossID(subLevel, false), Name: subs[i%len(subs)] + " " + m.name,
			Emoji: "🥊", Level: subLevel, Main: false,
			HP: float64(srow.HP) * 8, Dmg: float64(srow.ATK) * 0.75, Def: float64(srow.DEF) * 0.6,
			Reward: int64(15000 + subLevel*1500), XP: 40 + subLevel*3,
		})
	}
}

func bossID(level int, main bool) string {
	if main {
		return "boss-" + itoa(level)
	}
	return "boss-sub-" + itoa(level)
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	s := ""
	for n > 0 {
		s = string(rune('0'+n%10)) + s
		n /= 10
	}
	return s
}

func bossByLevel(level int) *bossDef {
	for i := range bossDefs {
		if bossDefs[i].Level == level && bossDefs[i].Main {
			return &bossDefs[i]
		}
	}
	// Cấp lẻ: boss phụ gần nhất không vượt cấp yêu cầu +5.
	var best *bossDef
	for i := range bossDefs {
		if bossDefs[i].Level <= level+5 && (best == nil || bossDefs[i].Level > best.Level) {
			best = &bossDefs[i]
		}
	}
	return best
}
