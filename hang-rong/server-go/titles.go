package main

import (
	"math"
	"time"
)

// titles.go — Hệ danh hiệu Bụi Đời Chợ Lớn cấp 1→200 phía server.
// Server là nguồn chân lý cấp/EXP/danh hiệu đang đeo/thưởng danh hiệu.
// Bảng id/cấp/thưởng PHẢI khớp src/data/titles.ts phía client.

const maxLevel = 200

type titleDef struct {
	id     string
	level  int
	reward int64
}

var titleDefs = []titleDef{
	{"tan-binh", 1, 0},
	{"ganh-rong", 3, 3000},
	{"bui-doi-tap-su", 5, 5000},
	{"ban-hang-via-he", 8, 8000},
	{"bui-doi-cho-lon", 10, 12000},
	{"rao-hang-dinh", 13, 15000},
	{"chu-sap-nho", 16, 20000},
	{"anh-chi-khu-pho", 20, 30000},
	{"tay-buon-cho", 25, 40000},
	{"trum-sap-hang", 30, 55000},
	{"dai-ca-via-he", 35, 70000},
	{"chu-cho-dem", 40, 85000},
	{"vua-rao-hang", 45, 100000},
	{"ong-bau-khu-pho", 50, 130000},
	{"trum-cho-lon", 60, 170000},
	{"dai-gia-via-he", 70, 220000},
	{"huyen-thoai-cho", 80, 280000},
	{"ba-chu-cho", 90, 350000},
	{"vo-lam-cho", 100, 450000},
	{"thien-ha-de-nhat", 110, 550000},
	{"chu-tich-cho", 120, 700000},
	{"de-nhat-bui-doi", 130, 850000},
	{"vuong-gia-cho", 140, 1000000},
	{"thanh-cho-lon", 150, 1300000},
	{"than-tai-cho", 160, 1600000},
	{"de-vuong-via-he", 170, 2000000},
	{"huyen-thoai-song", 180, 2500000},
	{"ba-vuong-cho-lon", 190, 3200000},
	{"phong-than-cho", 195, 4000000},
	{"ong-chu-huyen-thoai", 200, 6000000},
}

func titleByID(id string) (titleDef, bool) {
	for _, t := range titleDefs {
		if t.id == id {
			return t, true
		}
	}
	return titleDef{}, false
}

// xpNeedFor: EXP cần để từ cấp level lên cấp tiếp theo (khớp client).
func xpNeedFor(level int) int {
	if level >= maxLevel {
		return math.MaxInt32
	}
	l := float64(max(1, level) - 1)
	return int(math.Round(80 + l*30 + math.Pow(l, 1.65)*2))
}

func clampLevel(level int) int {
	if level < 1 {
		return 1
	}
	if level > maxLevel {
		return maxLevel
	}
	return level
}

// normalizeLevelXP kẹp cấp 1..200 và EXP trong cấp; EXP thừa tự lên cấp.
func normalizeLevelXP(acc *account) {
	acc.Level = clampLevel(acc.Level)
	if acc.XP < 0 {
		acc.XP = 0
	}
	for acc.Level < maxLevel && acc.XP >= xpNeedFor(acc.Level) {
		acc.XP -= xpNeedFor(acc.Level)
		acc.Level++
	}
	if acc.Level >= maxLevel {
		acc.Level = maxLevel
		acc.XP = 0
	}
	if sel, ok := titleByID(acc.SelectedTitle); !ok || acc.Level < sel.level {
		acc.SelectedTitle = ""
	}
}

// addAccountXP cộng EXP server-side (bán hàng/battle/PvE/nhiệm vụ validate).
// Trả true nếu lên cấp. Gọi dưới hub.mu.
func addAccountXP(acc *account, amount int) bool {
	if amount <= 0 || acc.Level >= maxLevel {
		return false
	}
	before := acc.Level
	acc.XP += amount
	normalizeLevelXP(acc)
	return acc.Level > before
}

// equippedTitleID: danh hiệu đang đeo (chọn tay nếu đã mở, không thì cao nhất theo cấp).
func equippedTitleID(acc *account) string {
	if sel, ok := titleByID(acc.SelectedTitle); ok && acc.Level >= sel.level {
		return sel.id
	}
	cur := titleDefs[0].id
	for _, t := range titleDefs {
		if acc.Level >= t.level {
			cur = t.id
		}
	}
	return cur
}

// adoptHelloProfile: hello mang cấp/EXP/danh hiệu từ save local; server nhận
// mốc CAO HƠN (save cũ không mất cấp khi mới nối server), sau đó server giữ
// quyền quyết. Không cho vượt cấp 200.
func adoptHelloProfile(acc *account, level, xp int, selectedTitle string) {
	level = clampLevel(level)
	if xp < 0 {
		xp = 0
	}
	if level > acc.Level || (level == acc.Level && xp > acc.XP) {
		acc.Level, acc.XP = level, xp
	}
	if sel, ok := titleByID(selectedTitle); ok && acc.Level >= sel.level && acc.SelectedTitle == "" {
		acc.SelectedTitle = sel.id
	}
	normalizeLevelXP(acc)
}

// --- Social actions: titleSelect / titleClaim / xpGain ---

func (h *hub) socialTitleSelect(p *player, msg clientMsg) map[string]any {
	acc := p.account
	id := msg.ID
	if id == "" {
		id = msg.Target
	}
	if id == "" { // bỏ chọn -> tự đeo danh hiệu cao nhất
		acc.SelectedTitle = ""
		h.markDirtyLocked()
		return okReply("titleSelect", map[string]any{
			"selectedTitle": "", "titleId": equippedTitleID(acc), "level": acc.Level})
	}
	def, ok := titleByID(id)
	if !ok {
		return errReply("titleSelect", "unknown_title")
	}
	if acc.Level < def.level {
		return errReply("titleSelect", "title_locked")
	}
	acc.SelectedTitle = def.id
	h.markDirtyLocked()
	return okReply("titleSelect", map[string]any{
		"selectedTitle": def.id, "titleId": def.id, "level": acc.Level})
}

func (h *hub) socialTitleClaim(p *player, msg clientMsg) map[string]any {
	acc := p.account
	id := msg.ID
	if id == "" {
		id = msg.Target
	}
	def, ok := titleByID(id)
	if !ok {
		return errReply("titleClaim", "unknown_title")
	}
	if acc.Level < def.level {
		return errReply("titleClaim", "title_locked")
	}
	for _, claimed := range acc.TitleRewards {
		if claimed == def.id {
			return errReply("titleClaim", "already_claimed")
		}
	}
	acc.TitleRewards = append(acc.TitleRewards, def.id)
	acc.Cash += def.reward
	h.markDirtyLocked()
	return okReply("titleClaim", map[string]any{
		"id": def.id, "reward": def.reward, "cash": acc.Cash,
		"titleRewards": append([]string{}, acc.TitleRewards...)})
}

// xpGain: EXP từ nguồn client báo (nhiệm vụ ngày/khu, battle NPC offline-online)
// bị kẹp trần theo nguồn + cooldown theo account để chống farm spam.
// Nguồn server tự cộng (bán hàng, arena, street) không qua đây.
var xpGainRules = map[string]struct {
	maxAmount int
	cooldown  time.Duration
}{
	"quest":        {60, 5 * time.Minute},
	"districtQuest": {40, 5 * time.Minute},
	"battleNpc":    {25, 90 * time.Second},
	"achievement":  {60, 5 * time.Minute},
}

func (h *hub) socialXpGain(p *player, msg clientMsg, now time.Time) map[string]any {
	acc := p.account
	rule, ok := xpGainRules[msg.Source]
	if !ok {
		return errReply("xpGain", "unknown_source")
	}
	if acc.xpAt == nil {
		acc.xpAt = make(map[string]time.Time)
	}
	if last, seen := acc.xpAt[msg.Source]; seen && now.Sub(last) < rule.cooldown {
		return errReply("xpGain", "cooldown")
	}
	amount := int(msg.Amount)
	if amount < 1 {
		amount = 1
	}
	if amount > rule.maxAmount {
		amount = rule.maxAmount
	}
	acc.xpAt[msg.Source] = now
	leveled := addAccountXP(acc, amount)
	h.markDirtyLocked()
	return okReply("xpGain", map[string]any{
		"amount": amount, "level": acc.Level, "xp": acc.XP,
		"leveled": leveled, "titleId": equippedTitleID(acc)})
}
