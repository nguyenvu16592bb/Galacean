package main

// pet_pro.go — THÚ CƯNG 1–200 (module MỚI, 2026-12-13). Cùng server Go
// chung qua WS social hiện có: client gửi {"type":"social",
// "action":"pet*","payload":{...}}; server trả socialResult như mọi
// module Pro. Điểm nối: social.go dispatch tiền tố "pet" +
// readOnlyActions petCatalog/petState + savePushActions "pet";
// main.go account.Pets/ActivePet (bền trong snapshot chính) +
// playerJSON.Pet (presence, xem petPresenceCode).
//
// Server quyết mọi số: giá/cấp yêu cầu/trọng số trứng/XP/bonus đều ở
// catalog dưới đây, client chỉ mirror để hiển thị (petCatalog trả đủ).
// Action trừ tiền theo txId (petBuy/petEgg/petTrain) idempotent qua
// acc.TxIDs dùng chung, lưu dạng "pet:"+txId để không đụng txId của
// giao dịch chợ/tx thường; chỉ ghi txId khi THÀNH CÔNG (thất bại thử
// lại cùng txId được). Gửi lại txId đã thành công -> ok:true,
// duplicate:true, không trừ tiền lần hai.
//
// Mọi handler chạy dưới hub.mu (socialLocked). Pet lưu trong account
// nên snapshot chính tự bền; cloneAccountForSave copy nông slice Pets
// nên module này LUÔN copy-on-write (petCOW) trước khi sửa bất kỳ pet
// nào — mảng cũ mà saveNow đang marshal ngoài khóa không bao giờ bị
// ghi đè. Đừng sửa acc.Pets[i] trực tiếp ngoài petCOW.

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"
	"unicode"
)

const (
	petMaxLevel  = 200
	petMaxSlots  = 6
	petNameRunes = 16
	// Decay mỗi giờ thật (áp khi đọc state/care, kẹp 0..100).
	petDecayHungerPerHour = 4.0
	petDecayHappyPerHour  = 3.0
	petDecayCleanPerHour  = 2.5
	petPlayCooldown       = 60 * time.Second
	petBathCooldown       = 60 * time.Second
	petTrainCooldown      = 30 * time.Second
)

// ---------- Kiểu bền ----------

// petState bền trong account.Pets. hunger/happy/clean float để decay
// theo thời gian thật tích lũy đúng (int + reset mốc mỗi lần đọc sẽ
// nuốt phần lẻ); view trả số đã làm tròn 1 chữ số thập phân.
// evoStage KHÔNG lưu: suy từ level (petEvoStage).
type petState struct {
	ID         string   `json:"id"`
	Species    string   `json:"species"`
	Name       string   `json:"name"`
	Level      int      `json:"level"` // 1..200
	XP         int64    `json:"xp"`    // XP trong cấp hiện tại
	Hunger     float64  `json:"hunger"`
	Happy      float64  `json:"happy"`
	Clean      float64  `json:"clean"`
	LastCareAt int64    `json:"lastCareAt"` // unix, mốc decay
	Outfit     string   `json:"outfit"`
	Skills     []string `json:"skills,omitempty"`
	BornAt     int64    `json:"bornAt"`
	// Cooldown bền (chống spam qua restart); unix giây, 0 = chưa dùng.
	LastPlayAt  int64 `json:"lastPlayAt,omitempty"`
	LastBathAt  int64 `json:"lastBathAt,omitempty"`
	LastTrainAt int64 `json:"lastTrainAt,omitempty"`
}

// petEvoStage: mốc tiến hóa 0:<20, 1:20, 2:50, 3:100, 4:150, 5:200.
func petEvoStage(level int) int {
	switch {
	case level >= 200:
		return 5
	case level >= 150:
		return 4
	case level >= 100:
		return 3
	case level >= 50:
		return 2
	case level >= 20:
		return 1
	default:
		return 0
	}
}

// petXPNeed: XP cần để TỪ cấp level lên cấp kế; 0 ở cấp 200.
// Curve: round(80 * level^1.35) — lv1:80, lv50:~15,6k, lv199:~101k.
func petXPNeed(level int) int64 {
	if level >= petMaxLevel {
		return 0
	}
	if level < 1 {
		level = 1
	}
	return int64(math.Round(80 * math.Pow(float64(level), 1.35)))
}

// ---------- Catalog loài / trứng / kỹ năng / outfit ----------

type petSpecies struct {
	ID       string
	Name     string
	Emoji    string
	Price    int64
	LevelReq int // cấp người chơi yêu cầu khi mua thẳng (trứng bỏ qua)
	Atk      int
	Def      int
	Spd      int
	Luck     int
	Skill    string // kỹ năng hỗ trợ bẩm sinh
	Color    string
}

// 12 loài, id CỐ ĐỊNH (client mirror; đổi id là vỡ pet đã lưu).
var petSpeciesList = []petSpecies{
	{"cho-co", "Chó Cỏ", "🐶", 50000, 1, 8, 6, 7, 5, "nhat-do", "#c98a4b"},
	{"meo-muop", "Mèo Mướp", "🐱", 60000, 1, 7, 5, 10, 8, "nhat-do", "#9aa3ad"},
	{"chim-se", "Chim Sẻ", "🐦", 40000, 1, 5, 4, 14, 7, "tang-toc", "#7ec8e3"},
	{"tho-trang", "Thỏ Trắng", "🐰", 120000, 5, 6, 6, 12, 10, "tang-toc", "#e8dcc8"},
	{"rua-nuoc", "Rùa Nước", "🐢", 150000, 8, 5, 14, 3, 6, "hoi-mau", "#4caf7d"},
	{"cao-do", "Cáo Đỏ", "🦊", 350000, 15, 12, 7, 13, 12, "tang-tien", "#e06a2c"},
	{"gau-truc", "Gấu Trúc", "🐼", 600000, 25, 11, 13, 6, 11, "hoi-mau", "#8fbc94"},
	{"khi-con", "Khỉ Con", "🐵", 800000, 35, 13, 8, 15, 14, "nhat-do", "#b07a45"},
	{"heo-dat", "Heo Đất", "🐷", 1200000, 50, 9, 12, 7, 18, "tang-tien", "#f2a7bb"},
	{"rong-con", "Rồng Con", "🐲", 3000000, 80, 20, 16, 14, 10, "chien-dau", "#3fae6a"},
	{"phuong-hoang", "Phượng Hoàng", "🦚", 5000000, 100, 19, 14, 18, 13, "hoi-mau", "#e84e3c"},
	{"ky-lan", "Kỳ Lân", "🦄", 8000000, 120, 22, 20, 16, 20, "chien-dau", "#c9a6ff"},
}

var petSpeciesByID = func() map[string]*petSpecies {
	m := make(map[string]*petSpecies, len(petSpeciesList))
	for i := range petSpeciesList {
		m[petSpeciesList[i].ID] = &petSpeciesList[i]
	}
	return m
}()

// Kỹ năng hỗ trợ bẩm sinh theo loài (hiệu ứng trong petBonusesOf).
var petSupportSkills = map[string]string{
	"nhat-do":   "Nhặt đồ",
	"tang-toc":  "Tăng tốc",
	"chien-dau": "Chiến đấu",
	"hoi-mau":   "Hồi máu",
	"tang-tien": "Tăng tiền",
}

var petStarterSpecies = map[string]bool{
	"cho-co": true, "meo-muop": true, "chim-se": true,
}

type petEgg struct {
	ID      string
	Name    string
	Emoji   string
	Price   int64
	Weights map[string]int // species -> trọng số (tổng 100)
}

// Trứng: mua + ấp ngay, loài ngẫu nhiên theo trọng số, SERVER quay
// (h.rng dưới hub.mu). Trứng bỏ qua cấp yêu cầu của loài — đó là
// phần thưởng may rủi; catalog công khai trọng số cho client hiện %.
var petEggList = []petEgg{
	{"trung-thuong", "Trứng Thường", "🥚", 80000, map[string]int{
		"cho-co": 30, "meo-muop": 25, "chim-se": 25, "tho-trang": 10,
		"rua-nuoc": 6, "cao-do": 3, "gau-truc": 1}},
	{"trung-hiem", "Trứng Hiếm", "🪺", 500000, map[string]int{
		"tho-trang": 15, "rua-nuoc": 15, "cao-do": 20, "gau-truc": 15,
		"khi-con": 15, "heo-dat": 10, "rong-con": 5, "phuong-hoang": 3,
		"ky-lan": 2}},
	{"trung-huyen-thoai", "Trứng Huyền Thoại", "🌟", 2500000, map[string]int{
		"cao-do": 10, "gau-truc": 10, "khi-con": 15, "heo-dat": 20,
		"rong-con": 20, "phuong-hoang": 15, "ky-lan": 10}},
}

var petEggByID = func() map[string]*petEgg {
	m := make(map[string]*petEgg, len(petEggList))
	for i := range petEggList {
		m[petEggList[i].ID] = &petEggList[i]
	}
	return m
}()

type petSkillDef struct {
	ID       string
	Name     string
	Emoji    string
	LevelReq int // cấp PET yêu cầu (mốc 10/30/60/100/150)
	Cost     int64
	Species  []string // rỗng = mọi loài
	Desc     string
}

// Kỹ năng mở khóa bằng petSkill (tốn tiền, 1 lần/kỹ năng/pet).
var petSkillList = []petSkillDef{
	{"ban-nang", "Bản Năng", "👃", 10, 20000, nil,
		"+5% nhặt đồ, +3 may mắn"},
	{"nhanh-nhen", "Nhanh Nhẹn", "💨", 30, 80000, nil,
		"+5 tốc độ, +5% tốc chạy"},
	{"chien-y", "Chiến Ý", "⚔️", 60, 200000,
		[]string{"cao-do", "gau-truc", "khi-con", "rong-con", "phuong-hoang", "ky-lan"},
		"+10% tấn công"},
	{"hoi-phuc", "Hồi Phục", "💚", 60, 200000,
		[]string{"tho-trang", "rua-nuoc", "gau-truc", "phuong-hoang", "ky-lan"},
		"+5 phòng thủ, +2 HP/giây hồi máu"},
	{"may-man", "May Mắn", "🍀", 100, 500000, nil,
		"+10 may mắn, +3% nhặt đồ"},
	{"tai-loc", "Tài Lộc", "🧧", 100, 500000,
		[]string{"meo-muop", "cao-do", "heo-dat", "ky-lan"},
		"+5% tiền bán hàng"},
	{"huyen-thoai", "Huyền Thoại", "👑", 150, 1500000,
		[]string{"rong-con", "phuong-hoang", "ky-lan"},
		"+15% mọi bonus"},
	{"trung-thanh", "Trung Thành", "❤️", 150, 1000000, nil,
		"+5% mọi bonus"},
}

var petSkillByID = func() map[string]*petSkillDef {
	m := make(map[string]*petSkillDef, len(petSkillList))
	for i := range petSkillList {
		m[petSkillList[i].ID] = &petSkillList[i]
	}
	return m
}()

// Outfit whitelist (đổi miễn phí; mã lạ bị từ chối bad_outfit).
var petOutfits = []struct{ ID, Name, Emoji string }{
	{"none", "Không mặc", ""},
	{"no", "Nơ xinh", "🎀"},
	{"ao-choang", "Áo choàng", "🧥"},
	{"kinh", "Kính mát", "🕶️"},
	{"mu", "Mũ chóp", "🎩"},
	{"vo-canh", "Vỗ cánh", "🪽"},
	{"hao-quang", "Hào quang", "✨"},
}

func petOutfitValid(id string) bool {
	for _, o := range petOutfits {
		if o.ID == id {
			return true
		}
	}
	return false
}

// Chi phí chăm sóc/luyện (server quyết, catalog công khai công thức).
func petFeedCost(level int) int64  { return int64(3000 + level*50) }
func petTrainCost(level int) int64 { return int64(2000 + 8*level*level) }
func petFeedXP(level int) int64    { return int64(20 + level) }
func petPlayXP(level int) int64    { return int64(12 + level/2) }
func petBathXP(level int) int64    { return int64(10 + level/2) }

// petTrainXP: ~40% XP của cấp hiện tại (3 buổi luyện ≈ 1 cấp).
func petTrainXP(level int) int64 {
	if level >= petMaxLevel {
		return 0
	}
	xp := int64(math.Round(float64(petXPNeed(level)) * 0.4))
	if xp < 30 {
		xp = 30
	}
	return xp
}

// ---------- Bonus ----------

type petBonus struct {
	Atk, Def, Spd, Luck int
	Pickup              float64 // % nhặt đồ thêm
	SpeedMul            float64 // hệ số tốc chạy (1 = thường)
	MoneyPct            float64 // % tiền bán thêm
	Regen               float64 // HP/giây hồi
}

func (b petBonus) view() map[string]any {
	return map[string]any{
		"atk": b.Atk, "def": b.Def, "spd": b.Spd, "luck": b.Luck,
		"pickup": round1(b.Pickup), "speedMul": math.Round(b.SpeedMul*1000) / 1000,
		"moneyPct": round1(b.MoneyPct), "regen": round1(b.Regen),
	}
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }

// petBonusesOf: bonus hiệu dụng của 1 pet (đã decay tới hiện tại).
// Chỉ số gốc scale theo cấp (+2%/cấp) và tiến hóa (+8%/bậc), cộng
// kỹ năng bẩm sinh + kỹ năng mở khóa, cuối cùng nhân hệ số no bụng:
// đói (hunger 0) chỉ còn 25% bonus, no (100) đủ 100%.
func petBonusesOf(pet *petState) petBonus {
	sp := petSpeciesByID[pet.Species]
	if sp == nil {
		return petBonus{SpeedMul: 1}
	}
	level := pet.Level
	if level < 1 {
		level = 1
	}
	if level > petMaxLevel {
		level = petMaxLevel
	}
	evo := float64(petEvoStage(level))
	scale := (1 + float64(level-1)*0.02) * (1 + evo*0.08)
	atk := float64(sp.Atk) * scale
	def := float64(sp.Def) * scale
	spd := float64(sp.Spd) * scale
	luck := float64(sp.Luck) * scale
	pickup := luck * 0.08
	speedMul := 1 + spd*0.0012
	moneyPct, regen := 0.0, 0.0
	switch sp.Skill {
	case "nhat-do":
		pickup += 4 + evo*1.5
	case "tang-toc":
		speedMul += 0.03 + evo*0.01
	case "chien-dau":
		atk *= 1.15
		def *= 1.05
	case "hoi-mau":
		def *= 1.10
		regen = 1 + evo*0.5 + float64(level)*0.02
	case "tang-tien":
		moneyPct = 2 + evo + float64(level)*0.02
	}
	allMul := 1.0
	for _, id := range pet.Skills {
		switch id {
		case "ban-nang":
			pickup += 5
			luck += 3
		case "nhanh-nhen":
			spd += 5
			speedMul += 0.05
		case "chien-y":
			atk *= 1.10
		case "hoi-phuc":
			def += 5
			regen += 2
		case "may-man":
			luck += 10
			pickup += 3
		case "tai-loc":
			moneyPct += 5
		case "huyen-thoai":
			allMul *= 1.15
		case "trung-thanh":
			allMul *= 1.05
		}
	}
	careMul := 0.25 + 0.75*clamp(pet.Hunger, 0, 100)/100
	atk, def, spd, luck = atk*allMul*careMul, def*allMul*careMul,
		spd*allMul*careMul, luck*allMul*careMul
	pickup, moneyPct, regen = pickup*allMul*careMul,
		moneyPct*allMul*careMul, regen*allMul*careMul
	speedMul = 1 + (speedMul-1)*careMul
	if speedMul > 1.4 {
		speedMul = 1.4
	}
	return petBonus{
		Atk: int(math.Round(atk)), Def: int(math.Round(def)),
		Spd: int(math.Round(spd)), Luck: int(math.Round(luck)),
		Pickup: pickup, SpeedMul: speedMul, MoneyPct: moneyPct, Regen: regen,
	}
}

// ---------- Helper nội bộ (dưới hub.mu) ----------

// petCOW copy sâu Pets+Skills sang mảng mới trước mọi sửa đổi (xem
// ghi chú đầu file về cloneAccountForSave copy nông).
func petCOW(acc *account) {
	if acc.Pets == nil {
		return
	}
	cp := make([]petState, len(acc.Pets))
	for i, p := range acc.Pets {
		p.Skills = append([]string(nil), p.Skills...)
		cp[i] = p
	}
	acc.Pets = cp
}

// petNormalize kẹp dữ liệu pet nạp từ file cũ/lạ về miền hợp lệ.
// Gọi sau petCOW. Pet loài lạ bị loại; ActivePet trỏ hụt thì xóa.
func petNormalize(acc *account) {
	kept := acc.Pets[:0]
	for _, p := range acc.Pets {
		if petSpeciesByID[p.Species] == nil || p.ID == "" {
			continue
		}
		if p.Level < 1 {
			p.Level = 1
		}
		if p.Level > petMaxLevel {
			p.Level = petMaxLevel
		}
		if p.XP < 0 || p.Level >= petMaxLevel {
			p.XP = 0
		}
		p.Hunger = clamp(p.Hunger, 0, 100)
		p.Happy = clamp(p.Happy, 0, 100)
		p.Clean = clamp(p.Clean, 0, 100)
		if !petOutfitValid(p.Outfit) {
			p.Outfit = "none"
		}
		if p.Name = sanitizePetName(p.Name); p.Name == "" {
			p.Name = petSpeciesByID[p.Species].Name
		}
		skills := p.Skills[:0]
		for _, id := range p.Skills {
			if petSkillByID[id] != nil && !containsStr(skills, id) {
				skills = append(skills, id)
			}
		}
		p.Skills = skills
		kept = append(kept, p)
		if len(kept) >= petMaxSlots {
			break
		}
	}
	acc.Pets = kept
	if acc.ActivePet != "" && petFind(acc, acc.ActivePet) == nil {
		acc.ActivePet = ""
	}
}

// petApplyDecay trừ đói/vui/sạch theo thời gian thật kể từ LastCareAt
// (không âm). Gọi sau petCOW+petNormalize, trước mọi đọc/ghi pet.
func petApplyDecay(acc *account, now time.Time) {
	for i := range acc.Pets {
		p := &acc.Pets[i]
		if p.LastCareAt <= 0 {
			p.LastCareAt = now.Unix()
			continue
		}
		hours := float64(now.Unix()-p.LastCareAt) / 3600
		if hours <= 0 {
			continue
		}
		p.Hunger = clamp(p.Hunger-petDecayHungerPerHour*hours, 0, 100)
		p.Happy = clamp(p.Happy-petDecayHappyPerHour*hours, 0, 100)
		p.Clean = clamp(p.Clean-petDecayCleanPerHour*hours, 0, 100)
		p.LastCareAt = now.Unix()
	}
}

func petFind(acc *account, id string) *petState {
	for i := range acc.Pets {
		if acc.Pets[i].ID == id {
			return &acc.Pets[i]
		}
	}
	return nil
}

// sanitizePetName: bỏ ký tự điều khiển, | < >, gộp khoảng trắng,
// lọc từ nhạy cảm, cắt 16 ký tự. Rỗng -> "" (caller quyết).
func sanitizePetName(name string) string {
	var b strings.Builder
	for _, r := range name {
		if unicode.IsControl(r) || r == '|' || r == '<' || r == '>' {
			continue
		}
		b.WriteRune(r)
	}
	name = strings.Join(strings.Fields(b.String()), " ")
	name = filterSensitive(name)
	return truncateRunes(name, petNameRunes)
}

// petPresenceCode: "species|level|evo|outfit|name" của pet đang đi
// theo, "" nếu không có. Thuần đọc, rẻ (gọi mỗi snapshot 10Hz),
// không sửa account. Tên/outfit sanitize tại chỗ để mã luôn 5 trường.
func petPresenceCode(acc *account) string {
	if acc == nil || acc.ActivePet == "" {
		return ""
	}
	pet := petFind(acc, acc.ActivePet)
	if pet == nil || petSpeciesByID[pet.Species] == nil {
		return ""
	}
	level := pet.Level
	if level < 1 {
		level = 1
	}
	if level > petMaxLevel {
		level = petMaxLevel
	}
	outfit := pet.Outfit
	if !petOutfitValid(outfit) {
		outfit = "none"
	}
	name := sanitizePetName(pet.Name)
	if name == "" {
		name = petSpeciesByID[pet.Species].Name
	}
	return fmt.Sprintf("%s|%d|%d|%s|%s",
		pet.Species, level, petEvoStage(level), outfit, name)
}

// petGainXP cộng XP, lên cấp theo curve, cap 200 (XP thừa ở 200 bỏ).
// Trả (leveledUp, evolved).
func petGainXP(pet *petState, gain int64) (bool, bool) {
	if gain <= 0 || pet.Level >= petMaxLevel {
		return false, false
	}
	beforeLevel, beforeEvo := pet.Level, petEvoStage(pet.Level)
	pet.XP += gain
	for pet.Level < petMaxLevel && pet.XP >= petXPNeed(pet.Level) {
		pet.XP -= petXPNeed(pet.Level)
		pet.Level++
	}
	if pet.Level >= petMaxLevel {
		pet.Level, pet.XP = petMaxLevel, 0
	}
	return pet.Level > beforeLevel, petEvoStage(pet.Level) > beforeEvo
}

func petNew(species string, now time.Time) petState {
	sp := petSpeciesByID[species]
	return petState{
		ID: randID("pet"), Species: species, Name: sp.Name,
		Level: 1, Hunger: 85, Happy: 90, Clean: 90,
		LastCareAt: now.Unix(), Outfit: "none", BornAt: now.Unix(),
	}
}

// petAdd thêm pet mới (đã COW); chưa có pet đi theo thì tự đặt.
func petAdd(acc *account, pet petState) {
	acc.Pets = append(acc.Pets, pet)
	if acc.ActivePet == "" {
		acc.ActivePet = pet.ID
	}
}

// petTxSeen/petTxRecord: idempotency qua acc.TxIDs (namespace "pet:").
func petTxSeen(acc *account, txID string) bool {
	return containsStr(acc.TxIDs, "pet:"+txID)
}

func petTxRecord(acc *account, txID string) {
	acc.TxIDs = append(acc.TxIDs, "pet:"+txID)
	if len(acc.TxIDs) > txIDHistoryMax {
		acc.TxIDs = acc.TxIDs[len(acc.TxIDs)-txIDHistoryMax:]
	}
}

// ---------- View ----------

func petView(acc *account, pet *petState, now time.Time) map[string]any {
	sp := petSpeciesByID[pet.Species]
	bonus := petBonusesOf(pet)
	need := petXPNeed(pet.Level)
	xpPct := 100.0
	if need > 0 {
		xpPct = round1(float64(pet.XP) / float64(need) * 100)
	}
	skills := pet.Skills
	if skills == nil {
		skills = []string{}
	}
	cd := func(last int64, d time.Duration) int64 {
		if last <= 0 {
			return 0
		}
		if left := last + int64(d/time.Second) - now.Unix(); left > 0 {
			return left
		}
		return 0
	}
	return map[string]any{
		"id": pet.ID, "species": pet.Species, "speciesName": sp.Name,
		"emoji": sp.Emoji, "color": sp.Color, "name": pet.Name,
		"level": pet.Level, "xp": pet.XP, "xpNeed": need, "xpPct": xpPct,
		"evoStage": petEvoStage(pet.Level),
		"hunger":   round1(pet.Hunger), "happy": round1(pet.Happy),
		"clean": round1(pet.Clean), "outfit": pet.Outfit,
		"skills": skills, "supportSkill": sp.Skill,
		"supportName": petSupportSkills[sp.Skill],
		"bornAt":      pet.BornAt, "lastCareAt": pet.LastCareAt,
		"active": acc.ActivePet == pet.ID,
		"stats": map[string]any{"atk": bonus.Atk, "def": bonus.Def,
			"spd": bonus.Spd, "luck": bonus.Luck},
		"bonuses": bonus.view(),
		"cooldowns": map[string]any{
			"play":  cd(pet.LastPlayAt, petPlayCooldown),
			"bath":  cd(pet.LastBathAt, petBathCooldown),
			"train": cd(pet.LastTrainAt, petTrainCooldown),
		},
		"feedCost": petFeedCost(pet.Level), "trainCost": petTrainCost(pet.Level),
	}
}

// petStateView: pets + active + bonuses TỔNG của pet đang đi theo
// (chỉ pet đi theo mới hỗ trợ; không có -> bonus 0, speedMul 1).
func petStateView(acc *account, now time.Time) map[string]any {
	pets := make([]map[string]any, 0, len(acc.Pets))
	for i := range acc.Pets {
		pets = append(pets, petView(acc, &acc.Pets[i], now))
	}
	bonus := petBonus{SpeedMul: 1}
	if active := petFind(acc, acc.ActivePet); active != nil {
		bonus = petBonusesOf(active)
	}
	return map[string]any{
		"pets": pets, "activePet": acc.ActivePet,
		"bonuses": bonus.view(), "cash": acc.Cash,
		"maxPets": petMaxSlots, "presence": petPresenceCode(acc),
	}
}

func petCatalogView() map[string]any {
	species := make([]map[string]any, 0, len(petSpeciesList))
	for _, sp := range petSpeciesList {
		species = append(species, map[string]any{
			"id": sp.ID, "name": sp.Name, "emoji": sp.Emoji,
			"price": sp.Price, "levelReq": sp.LevelReq, "color": sp.Color,
			"baseStats": map[string]any{"atk": sp.Atk, "def": sp.Def,
				"spd": sp.Spd, "luck": sp.Luck},
			"supportSkill": sp.Skill, "supportName": petSupportSkills[sp.Skill],
			"starter": petStarterSpecies[sp.ID],
		})
	}
	eggs := make([]map[string]any, 0, len(petEggList))
	for _, egg := range petEggList {
		weights := make([]map[string]any, 0, len(egg.Weights))
		for _, sp := range petSpeciesList { // thứ tự catalog, ổn định
			if w, ok := egg.Weights[sp.ID]; ok {
				weights = append(weights, map[string]any{
					"species": sp.ID, "weight": w, "pct": w}) // tổng 100
			}
		}
		eggs = append(eggs, map[string]any{
			"id": egg.ID, "name": egg.Name, "emoji": egg.Emoji,
			"price": egg.Price, "weights": weights})
	}
	skills := make([]map[string]any, 0, len(petSkillList))
	for _, sk := range petSkillList {
		spList := sk.Species
		if spList == nil {
			spList = []string{} // rỗng = mọi loài
		}
		skills = append(skills, map[string]any{
			"id": sk.ID, "name": sk.Name, "emoji": sk.Emoji,
			"levelReq": sk.LevelReq, "cost": sk.Cost,
			"species": spList, "desc": sk.Desc})
	}
	outfits := make([]map[string]any, 0, len(petOutfits))
	for _, o := range petOutfits {
		outfits = append(outfits, map[string]any{
			"id": o.ID, "name": o.Name, "emoji": o.Emoji})
	}
	xpNeed := make([]int64, 0, petMaxLevel-1)
	for level := 1; level < petMaxLevel; level++ {
		xpNeed = append(xpNeed, petXPNeed(level))
	}
	return map[string]any{
		"species": species, "eggs": eggs, "skills": skills,
		"outfits": outfits, "maxPets": petMaxSlots,
		"starterSpecies": []string{"cho-co", "meo-muop", "chim-se"},
		"curve": map[string]any{
			"maxLevel": petMaxLevel,
			"formula":  "xpNeed(level) = round(80 * level^1.35)",
			"xpNeed":   xpNeed, // xpNeed[level-1], level 1..199
			"evoStages": []map[string]any{
				{"stage": 0, "level": 1}, {"stage": 1, "level": 20},
				{"stage": 2, "level": 50}, {"stage": 3, "level": 100},
				{"stage": 4, "level": 150}, {"stage": 5, "level": 200},
			},
		},
		"care": map[string]any{
			"feedCostFormula":  "3000 + level*50",
			"trainCostFormula": "2000 + 8*level^2",
			"playCooldownSec":  int(petPlayCooldown / time.Second),
			"bathCooldownSec":  int(petBathCooldown / time.Second),
			"trainCooldownSec": int(petTrainCooldown / time.Second),
			"decayPerHour": map[string]any{
				"hunger": petDecayHungerPerHour, "happy": petDecayHappyPerHour,
				"clean": petDecayCleanPerHour},
		},
	}
}

// ---------- Điểm vào ----------

type petInput struct {
	Species string `json:"species"`
	Egg     string `json:"egg"`
	PetID   string `json:"petId"`
	Name    string `json:"name"`
	Outfit  string `json:"outfit"`
	Skill   string `json:"skill"`
	TxID    string `json:"txId"`
}

// petLocked xử lý mọi action pet* dưới hub.mu. Mọi reply ok đều kèm
// state đầy đủ (pets/activePet/bonuses/cash) để client vẽ lại ngay.
func (h *hub) petLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	acc := p.account
	var in petInput
	if len(msg.Payload) > 0 {
		if err := json.Unmarshal(msg.Payload, &in); err != nil {
			return errReply(msg.Action, "bad_payload"), nil
		}
	}
	if in.TxID == "" {
		in.TxID = msg.TxID
	}
	in.Species = strings.TrimSpace(in.Species)
	in.Egg = strings.TrimSpace(in.Egg)
	in.PetID = strings.TrimSpace(in.PetID)
	in.Outfit = strings.TrimSpace(in.Outfit)
	in.Skill = strings.TrimSpace(in.Skill)
	in.TxID = strings.TrimSpace(in.TxID)

	petCOW(acc)
	petNormalize(acc)
	petApplyDecay(acc, now)

	okState := func(extra map[string]any) map[string]any {
		if extra == nil {
			extra = map[string]any{}
		}
		for k, v := range petStateView(acc, now) {
			extra[k] = v
		}
		return okReply(msg.Action, extra)
	}
	// checkTx: "" nếu txId dùng được; lý do lỗi nếu thiếu/dài/trùng.
	// Trùng trả riêng duplicate (ok) ở caller.
	checkTx := func() string {
		if in.TxID == "" {
			return "missing_tx_id"
		}
		if len(in.TxID) > 128 {
			return "invalid_tx_id"
		}
		return ""
	}
	dupReply := func() map[string]any {
		return okState(map[string]any{"duplicate": true})
	}
	findPet := func() *petState { return petFind(acc, in.PetID) }

	switch msg.Action {
	case "petCatalog":
		return okReply(msg.Action, map[string]any{
			"catalog": petCatalogView(), "cash": acc.Cash}), nil

	case "petState":
		return okState(nil), nil

	case "petStarter":
		if !petStarterSpecies[in.Species] {
			return errReply(msg.Action, "invalid_species"), nil
		}
		// 1 lần duy nhất: marker bền trong TxIDs (kể cả sau khi thả
		// hết pet cũng không nhận lại; marker có thể bị đẩy khỏi lịch
		// sử 500 tx — khi đó vẫn phải đang không có pet nào mới nhận).
		if len(acc.Pets) > 0 || containsStr(acc.TxIDs, "pet-starter") {
			return errReply(msg.Action, "starter_claimed"), nil
		}
		pet := petNew(in.Species, now)
		petAdd(acc, pet)
		acc.TxIDs = append(acc.TxIDs, "pet-starter")
		if len(acc.TxIDs) > txIDHistoryMax {
			acc.TxIDs = acc.TxIDs[len(acc.TxIDs)-txIDHistoryMax:]
		}
		return okState(map[string]any{
			"pet": petView(acc, petFind(acc, pet.ID), now), "cost": int64(0)}), nil

	case "petBuy":
		if reason := checkTx(); reason != "" {
			return errReply(msg.Action, reason), nil
		}
		if petTxSeen(acc, in.TxID) {
			return dupReply(), nil
		}
		sp := petSpeciesByID[in.Species]
		if sp == nil {
			return errReply(msg.Action, "invalid_species"), nil
		}
		if clampLevel(acc.Level) < sp.LevelReq {
			r := errReply(msg.Action, "level_too_low")
			r["requiredLevel"] = sp.LevelReq
			return r, nil
		}
		if len(acc.Pets) >= petMaxSlots {
			return errReply(msg.Action, "pet_slots_full"), nil
		}
		if acc.Cash < sp.Price {
			return errReply(msg.Action, "insufficient_cash"), nil
		}
		acc.Cash -= sp.Price
		pet := petNew(sp.ID, now)
		petAdd(acc, pet)
		petTxRecord(acc, in.TxID)
		return okState(map[string]any{
			"pet": petView(acc, petFind(acc, pet.ID), now), "cost": sp.Price}), nil

	case "petEgg":
		if reason := checkTx(); reason != "" {
			return errReply(msg.Action, reason), nil
		}
		if petTxSeen(acc, in.TxID) {
			return dupReply(), nil
		}
		egg := petEggByID[in.Egg]
		if egg == nil {
			return errReply(msg.Action, "invalid_egg"), nil
		}
		if len(acc.Pets) >= petMaxSlots {
			return errReply(msg.Action, "pet_slots_full"), nil
		}
		if acc.Cash < egg.Price {
			return errReply(msg.Action, "insufficient_cash"), nil
		}
		// Quay loài theo trọng số (thứ tự catalog cho ổn định).
		total := 0
		for _, w := range egg.Weights {
			total += w
		}
		roll := h.rng.Intn(total)
		species := ""
		for _, sp := range petSpeciesList {
			w, ok := egg.Weights[sp.ID]
			if !ok {
				continue
			}
			if roll < w {
				species = sp.ID
				break
			}
			roll -= w
		}
		if species == "" { // không thể xảy ra khi total>0; phòng thủ
			return errReply(msg.Action, "invalid_egg"), nil
		}
		acc.Cash -= egg.Price
		pet := petNew(species, now)
		petAdd(acc, pet)
		petTxRecord(acc, in.TxID)
		return okState(map[string]any{
			"pet": petView(acc, petFind(acc, pet.ID), now),
			"egg": egg.ID, "hatched": species, "cost": egg.Price}), nil

	case "petFeed", "petPlay", "petBath", "petTrain":
		pet := findPet()
		if pet == nil {
			return errReply(msg.Action, "pet_not_found"), nil
		}
		var cost, xpGain int64
		switch msg.Action {
		case "petFeed":
			cost = petFeedCost(pet.Level)
			if acc.Cash < cost {
				return errReply(msg.Action, "insufficient_cash"), nil
			}
			xpGain = petFeedXP(pet.Level)
		case "petPlay":
			if left := pet.LastPlayAt + int64(petPlayCooldown/time.Second) - now.Unix(); pet.LastPlayAt > 0 && left > 0 {
				r := errReply(msg.Action, "cooldown")
				r["retryAfterSec"] = left
				return r, nil
			}
			xpGain = petPlayXP(pet.Level)
		case "petBath":
			if left := pet.LastBathAt + int64(petBathCooldown/time.Second) - now.Unix(); pet.LastBathAt > 0 && left > 0 {
				r := errReply(msg.Action, "cooldown")
				r["retryAfterSec"] = left
				return r, nil
			}
			xpGain = petBathXP(pet.Level)
		case "petTrain":
			if reason := checkTx(); reason != "" {
				return errReply(msg.Action, reason), nil
			}
			if petTxSeen(acc, in.TxID) {
				return dupReply(), nil
			}
			if pet.Level >= petMaxLevel {
				return errReply(msg.Action, "max_level"), nil
			}
			if left := pet.LastTrainAt + int64(petTrainCooldown/time.Second) - now.Unix(); pet.LastTrainAt > 0 && left > 0 {
				r := errReply(msg.Action, "cooldown")
				r["retryAfterSec"] = left
				return r, nil
			}
			cost = petTrainCost(pet.Level)
			if acc.Cash < cost {
				return errReply(msg.Action, "insufficient_cash"), nil
			}
			xpGain = petTrainXP(pet.Level)
		}
		acc.Cash -= cost
		switch msg.Action {
		case "petFeed":
			pet.Hunger = clamp(pet.Hunger+35, 0, 100)
			pet.Happy = clamp(pet.Happy+5, 0, 100)
		case "petPlay":
			pet.Happy = clamp(pet.Happy+30, 0, 100)
			pet.Hunger = clamp(pet.Hunger-5, 0, 100)
			pet.Clean = clamp(pet.Clean-5, 0, 100)
			pet.LastPlayAt = now.Unix()
		case "petBath":
			pet.Clean = clamp(pet.Clean+40, 0, 100)
			pet.Happy = clamp(pet.Happy+5, 0, 100)
			pet.LastBathAt = now.Unix()
		case "petTrain":
			pet.Hunger = clamp(pet.Hunger-10, 0, 100)
			pet.Happy = clamp(pet.Happy-5, 0, 100)
			pet.LastTrainAt = now.Unix()
			petTxRecord(acc, in.TxID)
		}
		pet.LastCareAt = now.Unix()
		if pet.Level >= petMaxLevel {
			xpGain = 0
		}
		leveledUp, evolved := petGainXP(pet, xpGain)
		return okState(map[string]any{
			"pet": petView(acc, pet, now), "cost": cost,
			"xpGained": xpGain, "leveledUp": leveledUp, "evolved": evolved}), nil

	case "petRename":
		pet := findPet()
		if pet == nil {
			return errReply(msg.Action, "pet_not_found"), nil
		}
		name := sanitizePetName(in.Name)
		if name == "" {
			return errReply(msg.Action, "invalid_name"), nil
		}
		pet.Name = name
		return okState(map[string]any{"pet": petView(acc, pet, now)}), nil

	case "petOutfit":
		pet := findPet()
		if pet == nil {
			return errReply(msg.Action, "pet_not_found"), nil
		}
		if !petOutfitValid(in.Outfit) {
			return errReply(msg.Action, "bad_outfit"), nil
		}
		pet.Outfit = in.Outfit
		return okState(map[string]any{"pet": petView(acc, pet, now)}), nil

	case "petSetActive":
		if in.PetID == "" {
			acc.ActivePet = ""
			return okState(nil), nil
		}
		if findPet() == nil {
			return errReply(msg.Action, "pet_not_found"), nil
		}
		acc.ActivePet = in.PetID
		return okState(nil), nil

	case "petSkill":
		pet := findPet()
		if pet == nil {
			return errReply(msg.Action, "pet_not_found"), nil
		}
		def := petSkillByID[in.Skill]
		if def == nil {
			return errReply(msg.Action, "invalid_skill"), nil
		}
		if containsStr(pet.Skills, def.ID) {
			return errReply(msg.Action, "already_unlocked"), nil
		}
		if pet.Level < def.LevelReq {
			r := errReply(msg.Action, "level_too_low")
			r["requiredLevel"] = def.LevelReq
			return r, nil
		}
		if len(def.Species) > 0 && !containsStr(def.Species, pet.Species) {
			return errReply(msg.Action, "species_not_allowed"), nil
		}
		if acc.Cash < def.Cost {
			return errReply(msg.Action, "insufficient_cash"), nil
		}
		acc.Cash -= def.Cost
		pet.Skills = append(pet.Skills, def.ID)
		return okState(map[string]any{
			"pet": petView(acc, pet, now), "skill": def.ID, "cost": def.Cost}), nil

	case "petRelease":
		pet := findPet()
		if pet == nil {
			return errReply(msg.Action, "pet_not_found"), nil
		}
		released := pet.ID
		kept := make([]petState, 0, len(acc.Pets)-1)
		for _, q := range acc.Pets {
			if q.ID != released {
				kept = append(kept, q)
			}
		}
		acc.Pets = kept
		if acc.ActivePet == released {
			acc.ActivePet = ""
		}
		return okState(map[string]any{"released": released}), nil

	default:
		return errReply(msg.Action, "unknown_action"), nil
	}
}
