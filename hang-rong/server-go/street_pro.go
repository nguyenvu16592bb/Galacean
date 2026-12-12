package main

// street_pro.go — ĐÁNH NHAU ĐƯỜNG PHỐ cấp 1–200 (module MỚI, giai đoạn 1,
// 2026-12-12). Cùng server Go chung (port/WS/account/save), KHÔNG server
// riêng, KHÔNG sửa main.ts/index.html/social.go ở giai đoạn này.
//
// Nền sẵn có (không sửa): streetChallenge/streetHit/streetGuard/streetLeave
// (PvP thách đấu theo session, social.go), combo D→SSS (combo.go:
// comboRankOf/comboScaling/comboRankReward), bảng 200 cấp (levels.go),
// danh hiệu (titles.go), model catalog (model_catalog.go), công an tuần tra
// (main.go), luật thua bị cướp tiền/bị thương của game gốc.
//
// Module này thêm: băng nhóm NPC theo khu (dải cấp tăng dần), trùm mốc
// 10/25/50/100/150/200, vây nhóm 2–5, AI đỡ/né/combo/chiêu trùm, vũ khí
// theo cấp, sự kiện ẩu đả, PvP tự do khu cho phép + khu an toàn cấm đánh,
// công an can thiệp/truy đuổi (wanted), chiêu mở khóa theo cấp, trang bị/
// võ thuật nâng cấp bằng tiền, xếp hạng/nhiệm vụ/thành tích/lịch sử.
// Server là nguồn chân lý: client chỉ gửi ý định (move/target), mọi sát
// thương/thưởng/cướp/phạt do server tính từ cấp + trang bị đã validate.
//
// Lưu bền riêng STREET_DATA_FILE (mặc định ./hangrong-street.json),
// snapshot JSON ghi atomic tmp+rename như các module Pro khác. Schema
// PostgreSQL tương lai: docs/street/schema.sql (giao dạng .sql, hiện chạy
// Go + JSON — không tuyên bố Postgres). Contract + điểm nối dispatch:
// docs/street/INTEGRATION.md. LƯU Ý dispatch: tiền tố "st" phải LOẠI TRỪ
// "street*" cũ, nếu không sẽ nuốt streetChallenge/streetHit/... :
//   case strings.HasPrefix(msg.Action, "st") &&
//        !strings.HasPrefix(msg.Action, "street"):
//       reply, pushes = h.streetProLocked(p, msg, now)
// Chưa nối điểm đó thì action st* trả unknown_action — client báo rõ,
// không giả lập kết quả.

import (
	"encoding/json"
	"fmt"
	"math"
	mrand "math/rand"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

// ---------- Khu vực / băng nhóm ----------

// stZone: 1 khu phố có băng nhóm riêng, dải cấp đối thủ tăng dần theo khu.
// Safe = khu an toàn cấm đánh nhau (PvP tự do + thách NPC đều bị chặn,
// công an can thiệp ngay). PoliceMul cao = công an tới nhanh, wanted tăng.
type stZone struct {
	ID        string
	Name      string
	Gang      string
	MinLevel  int
	MaxLevel  int
	Safe      bool
	PoliceMul float64
}

// stZones khớp 10 khu mapgame/district-data.js + 4 area gốc của index
// (street/market/cafe/fashion). Dải cấp chồng nhau có chủ đích: người chơi
// cấp thấp vẫn gặp đối thủ vừa sức ở khu đầu, khu sau luôn có cấp cao hơn.
var stZones = []stZone{
	{"lang-que", "Làng Quê — Chợ Quê", "Bà Con Hiền Lành", 1, 10, true, 0.4},
	{"pho-co", "Phố Cổ", "Hội Đèn Lồng Đỏ", 1, 20, false, 1.0},
	{"khu-chung-cu", "Khu Chung Cư", "Đội Sân Chung Cư", 10, 35, false, 0.8},
	{"khu-cong-nhan", "Khu Công Nhân", "Hội Tan Ca", 25, 55, false, 0.7},
	{"cho-ben-thanh", "Chợ Bến Thành", "Đội Trật Tự Chợ", 40, 75, true, 1.6},
	{"pho-am-thuc", "Phố Ẩm Thực Đêm", "Hội Ghế Nhựa Đêm", 60, 95, false, 1.1},
	{"ben-song", "Bến Sông — Chợ Nổi Mini", "Hội Ghe Thuyền", 85, 120, false, 0.5},
	{"pho-di-bo", "Phố Đi Bộ", "Đội Tuần Tra Quảng Trường", 110, 145, true, 1.3},
	{"san-ga", "Sân Ga — Bến Xe", "Hội Cò Vé Sân Ga", 135, 170, false, 1.2},
	{"bien-du-lich", "Bãi Biển Du Lịch", "Hội Sóng Biển", 160, 200, false, 0.9},
	// Area gốc index.html (presence area hiện tại của game chính).
	{"street", "Đường Phố Chợ Lớn", "Hội Vỉa Hè", 1, 200, false, 1.0},
	{"market", "Trong Chợ", "Ban Quản Lý Chợ", 1, 200, true, 1.4},
	{"cafe", "Khu Cà Phê", "Hội Quán Cà Phê", 1, 200, true, 1.0},
	{"fashion", "Khu Thời Trang", "Đội Bảo Kê Shop", 1, 200, false, 1.1},
}

func stZoneByID(id string) (stZone, bool) {
	for _, z := range stZones {
		if z.ID == id {
			return z, true
		}
	}
	return stZone{}, false
}

// stZoneOfPlayer: khu thật của người chơi. Presence area là nguồn chính;
// payload.zone chỉ dùng khi area không phải khu đã biết (mapgame district
// hiện gửi area="street"/"market"... chứ chưa gửi id khu — tích hợp nên
// đổi presence area thành id khu, xem INTEGRATION.md). Nếu area đã biết
// mà payload.zone khác -> vẫn lấy area (chống khai khu giả để né khu cấm).
func stZoneOfPlayer(p *player, pl map[string]any) (stZone, bool) {
	if z, ok := stZoneByID(strings.TrimSpace(p.area)); ok {
		return z, true
	}
	if z, ok := stZoneByID(pStr(pl, "zone")); ok {
		return z, true
	}
	return stZone{}, false
}

// ---------- Loại đối thủ (archetype) + model ----------

// stArchetype: loại đối thủ đường phố. ModelID dùng catalog procedural
// hiện có (model_catalog.go) + shirt/hat biến thể; đội model đang bổ sung
// biến thể du côn/võ sĩ riêng — khi có id mới chỉ cần đổi ModelID ở đây,
// client street-fight.ts giữ bảng gương + fallback theo archetype.
type stArchetype struct {
	ID       string
	Name     string
	Emoji    string
	ModelID  string
	Shirt    int // chỉ số SHIRT_PALETTE client, -1 = màu gốc
	Hat      string
	HPMul    float64
	ATKMul   float64
	DEFMul   float64
	SpeedMul float64
	GuardAdd float64 // cộng xác suất đỡ (0..1)
	DodgeAdd float64 // cộng xác suất né
	MinLevel int     // cấp tối thiểu loại này xuất hiện
}

var stArchetypes = []stArchetype{
	{"du-con", "Du côn vỉa hè", "🧢", "nam-tai-xe", 9, "mu-luoi", 1.5, 0.85, 0.7, 1.05, 0.02, 0.05, 1},
	{"bao-ke", "Bảo kê chợ", "🕶️", "bao-ve-nam", 9, "kinh", 1.9, 0.95, 1.0, 0.95, 0.08, 0.02, 8},
	{"vo-si", "Võ sĩ đường phố", "🥊", "cong-nhan-nam", 10, "", 1.8, 1.1, 0.9, 1.12, 0.10, 0.08, 20},
	{"ve-si", "Vệ sĩ riêng", "🤵", "doanh-nhan-nam", 9, "kinh", 2.3, 1.05, 1.25, 1.0, 0.14, 0.05, 45},
	{"trum-khu", "Trùm khu", "👑", "doanh-nhan-nam", 4, "ca-vat", 4.2, 1.2, 1.15, 1.05, 0.16, 0.08, 10},
	{"cong-an", "Công an khu phố", "👮", "cong-an", -1, "mu-cong-an", 3.0, 1.0, 1.3, 1.15, 0.18, 0.06, 1},
}

func stArchetypeByID(id string) stArchetype {
	for _, a := range stArchetypes {
		if a.ID == id {
			return a
		}
	}
	return stArchetypes[0]
}

// ---------- Vũ khí theo cấp ----------

type stWeapon struct {
	ID       string
	Name     string
	Emoji    string
	MinLevel int
	DmgMul   float64
}

var stWeapons = []stWeapon{
	{"tay-khong", "Tay không", "✊", 1, 1.0},
	{"gach", "Gạch vỉa hè", "🧱", 10, 1.15},
	{"gay", "Gậy gỗ", "🏏", 25, 1.3},
	{"chai", "Chai thủy tinh", "🍾", 50, 1.45},
	{"dao", "Dao găm", "🔪", 80, 1.65},
	{"tuyp-sat", "Tuýp sắt", "🔩", 120, 1.85},
	{"kiem-go", "Kiếm gỗ võ đường", "⚔️", 160, 2.05},
}

func stWeaponForLevel(level int) stWeapon {
	w := stWeapons[0]
	for _, cand := range stWeapons {
		if level >= cand.MinLevel {
			w = cand
		}
	}
	return w
}

// ---------- Trùm mốc cấp ----------

type stBoss struct {
	Level     int
	Name      string
	Emoji     string
	ZoneID    string
	Special   string // id chiêu riêng
	SpecialVN string
	TitleID   string // danh hiệu đường phố khi thắng
	TitleVN   string
}

var stBosses = []stBoss{
	{10, "Anh Chị Đầu Hẻm", "🧺", "pho-co", "quet-choi", "Quét chổi đầu hẻm", "thang-dau-hem", "Thắng Đầu Hẻm"},
	{25, "Trùm Bảo Kê Vỉa Hè", "🕶️", "khu-chung-cu", "dam-moc", "Đấm móc bảo kê", "pha-bao-ke", "Phá Bảo Kê"},
	{50, "Ông Trùm Bến Xe", "🚌", "khu-cong-nhan", "hut-xe", "Húc vai bến xe", "chu-ben-xe", "Chủ Bến Xe"},
	{100, "Võ Lâm Minh Chủ Chợ", "🥋", "ben-song", "chuong-giang-long", "Chưởng Giáng Long Chợ", "minh-chu-duong-pho", "Minh Chủ Đường Phố"},
	{150, "Thánh Rao Hàng", "📣", "san-ga", "song-am-rao", "Sóng âm rao hàng", "thanh-duong-pho", "Thánh Đường Phố"},
	{200, "Đế Vương Chợ Lớn", "🌈", "bien-du-lich", "de-vuong-chuong", "Đế Vương Chưởng", "de-vuong-duong-pho", "Đế Vương Đường Phố"},
}

func stBossAtLevel(level int) (stBoss, bool) {
	for _, b := range stBosses {
		if b.Level == level {
			return b, true
		}
	}
	return stBoss{}, false
}

// ---------- Chiêu người chơi mở khóa theo cấp ----------

type stSkill struct {
	ID        string
	Name      string
	MinLevel  int
	DmgMul    float64
	RangeM    float64
	Cooldown  time.Duration
	Stamina   float64
	GuardMove bool // đỡ/né/parry (không gây sát thương trực tiếp)
	Window    time.Duration
}

var stSkills = []stSkill{
	{"punch", "Đấm thẳng", 1, 1.0, 1.9, 450 * time.Millisecond, 6, false, 0},
	{"guard", "Đỡ đòn", 1, 0, 0, 900 * time.Millisecond, 8, true, 1000 * time.Millisecond},
	{"dodge", "Né lăn", 1, 0, 0, 1400 * time.Millisecond, 14, true, 450 * time.Millisecond},
	{"kick", "Đá quét", 3, 1.45, 2.2, 800 * time.Millisecond, 12, false, 0},
	{"elbow", "Chỏ ngang", 10, 1.6, 1.8, 1100 * time.Millisecond, 14, false, 0},
	{"parry", "Phản đòn", 15, 0, 0, 2400 * time.Millisecond, 10, true, 350 * time.Millisecond},
	{"sweep", "Quét trụ", 20, 1.7, 2.3, 1800 * time.Millisecond, 16, false, 0},
	{"dash", "Lướt đánh", 35, 1.8, 3.2, 2200 * time.Millisecond, 18, false, 0},
	{"spin", "Xoay ghế nhựa", 50, 2.0, 2.6, 3200 * time.Millisecond, 22, false, 0},
	{"uppercut", "Hất tung", 75, 2.2, 1.9, 3800 * time.Millisecond, 24, false, 0},
	{"palm", "Chưởng chợ lớn", 100, 2.5, 2.4, 5000 * time.Millisecond, 28, false, 0},
	{"whirl", "Loạn đả vỉa hè", 130, 2.8, 2.8, 6500 * time.Millisecond, 32, false, 0},
	{"ultimate", "Tuyệt chiêu Chợ Lớn", 160, 3.4, 3.0, 10000 * time.Millisecond, 40, false, 0},
	{"dragon", "Giáng Long Đường Phố", 200, 4.2, 3.2, 14000 * time.Millisecond, 50, false, 0},
}

func stSkillByID(id string) (stSkill, bool) {
	for _, s := range stSkills {
		if s.ID == id {
			return s, true
		}
	}
	return stSkill{}, false
}

// ---------- Trang bị / võ thuật nâng cấp ----------

// stGearTrack: 5 hướng nâng cấp, mỗi hướng bậc 0..10, mua bằng tiền,
// server validate cấp + tiền. Bonus cộng vào chỉ số khi đánh (cả NPC/PvP).
type stGearTrack struct {
	ID      string
	Name    string
	Emoji   string
	PerTier float64 // % bonus mỗi bậc (hiển thị + tính)
	Stat    string  // atk|def|hp|speed|all
}

var stGearTracks = []stGearTrack{
	{"weapon", "Vũ khí chợ", "🏏", 4, "atk"},
	{"gloves", "Găng tay võ", "🥊", 3, "atk"},
	{"armor", "Áo giáp chợ", "🦺", 4, "def"},
	{"shoes", "Dép tổ ong thần tốc", "🩴", 2, "speed"},
	{"martial", "Võ thuật đường phố", "🥋", 3, "all"},
}

const stGearMaxTier = 10

func stGearTrackByID(id string) (stGearTrack, bool) {
	for _, g := range stGearTracks {
		if g.ID == id {
			return g, true
		}
	}
	return stGearTrack{}, false
}

// stGearCost: giá lên bậc nextTier (1..10). Công thức: 20.000 × bậc^2,2
// (bậc 1: 20k, bậc 5: ~688k, bậc 10: ~3,17tr) — khớp thang tiền game.
func stGearCost(nextTier int) int64 {
	if nextTier < 1 {
		nextTier = 1
	}
	return int64(math.Round(20000 * math.Pow(float64(nextTier), 2.2)))
}

// stGearLevelReq: bậc cao cần cấp tương ứng (bậc 10 cần cấp 180).
func stGearLevelReq(nextTier int) int { return 1 + (nextTier-1)*20 }

// ---------- Chỉ số chiến đấu ----------

// stStats: chỉ số 1 phía trong trận đường phố (NPC hoặc người chơi).
// Công thức nền từ levelTable (levels.go):
//
//	HP  = row.HP × HPMul archetype (người chơi HPMul=2,2 để chịu vây nhóm)
//	ATK = row.ATK × ATKMul × vũ khí theo cấp
//	DEF = row.DEF × DEFMul ; sát thương nhận = max(1, dmg − DEF×0,35)
//	Tốc độ đánh: khoảng cách 2 đòn NPC = clamp(1,6 − cấp×0,004, 0,75..1,6)s
//	Đỡ = 4% + cấp×0,05% (tối đa 18%) + archetype; Né tương tự (tối đa 16%).
type stStats struct {
	HP, MaxHP   float64
	ATK, DEF    float64
	Speed       float64 // m/s di chuyển (client hiển thị/AI đuổi)
	AttackEvery time.Duration
	GuardChance float64
	DodgeChance float64
	CritChance  float64
}

func stNPCStats(level int, arch stArchetype) stStats {
	level = clampLevel(level)
	row := levelRowOf(level)
	hp := float64(row.HP) * arch.HPMul
	return stStats{
		HP: hp, MaxHP: hp,
		ATK:         float64(row.ATK) * arch.ATKMul * stWeaponForLevel(level).DmgMul,
		DEF:         float64(row.DEF) * arch.DEFMul,
		Speed:       row.Speed * arch.SpeedMul,
		AttackEvery: time.Duration(clamp(1600-float64(level)*4, 750, 1600)) * time.Millisecond,
		GuardChance: math.Min(0.18, 0.04+float64(level)*0.0005) + arch.GuardAdd,
		DodgeChance: math.Min(0.16, 0.03+float64(level)*0.0004) + arch.DodgeAdd,
		CritChance:  row.Crit / 100,
	}
}

// stPlayerStats: chỉ số người chơi từ cấp + điểm tiềm năng + trang bị.
// Không tin stats client gửi (khác street* cũ nhận battleStats đã clamp).
func stPlayerStats(acc *account, prof *stProfile) stStats {
	level := clampLevel(acc.Level)
	row := levelRowOf(level)
	gearMul := func(stat string) float64 {
		mul := 1.0
		for _, g := range stGearTracks {
			if g.Stat == stat || g.Stat == "all" {
				mul += float64(prof.Gear[g.ID]) * g.PerTier / 100
			}
		}
		return mul
	}
	hp := (float64(row.HP)*2.2 + float64(acc.Potential.Vit)*8) * gearMul("hp")
	return stStats{
		HP: hp, MaxHP: hp,
		ATK:         (float64(row.ATK) + float64(acc.Potential.Str)*1.5) * gearMul("atk"),
		DEF:         (float64(row.DEF) + float64(acc.Potential.Vit)*0.8) * gearMul("def"),
		Speed:       row.Speed * gearMul("speed"),
		AttackEvery: 450 * time.Millisecond,
		GuardChance: 0, DodgeChance: row.Evasion / 200, CritChance: row.Crit / 100,
	}
}

// stPlayerStatsInv: nền chỉ số lấy từ inventory (cấp + tiềm năng +
// trang bị/set/buff thật qua invCombatStatsLocked), rồi nhân trang bị/
// võ thuật đường phố 5 hướng. Không cộng trùng nền: invTotalStats dùng
// đúng công thức nền của stPlayerStats, street gear chỉ nhân thêm 1 lần
// ở đây (invCombatStatsLocked không gồm street gear).
func (h *hub) stPlayerStatsInv(acc *account, prof *stProfile, now time.Time) stStats {
	inv, _ := h.invCombatStatsLocked(acc, now)
	base := stPlayerStats(acc, prof)
	gearMul := func(stat string) float64 {
		mul := 1.0
		for _, g := range stGearTracks {
			if g.Stat == stat || g.Stat == "all" {
				mul += float64(prof.Gear[g.ID]) * g.PerTier / 100
			}
		}
		return mul
	}
	hp := inv.HP * gearMul("hp")
	return stStats{
		HP: hp, MaxHP: hp,
		ATK:         inv.ATK * gearMul("atk"),
		DEF:         inv.DEF * gearMul("def"),
		Speed:       inv.Speed * gearMul("speed"),
		AttackEvery: base.AttackEvery,
		GuardChance: 0, DodgeChance: base.DodgeChance,
		CritChance: inv.Crit / 100,
	}
}

// stDamage: sát thương 1 đòn sau giáp. Tối thiểu 1 để trận luôn kết thúc.
func stDamage(rawATK, mul, targetDEF float64) float64 {
	dmg := rawATK*mul - targetDEF*0.35
	if dmg < 1 {
		dmg = 1
	}
	return math.Round(dmg*10) / 10
}

// ---------- Đối thủ NPC theo khu (roster xác định) ----------

type stNPC struct {
	ID        string      `json:"id"`
	Name      string      `json:"name"`
	ZoneID    string      `json:"zoneId"`
	Gang      string      `json:"gang"`
	Archetype string      `json:"archetype"`
	Level     int         `json:"level"`
	Boss      bool        `json:"boss,omitempty"`
	ModelID   string      `json:"modelId"`
	Shirt     int         `json:"shirt"`
	Hat       string      `json:"hat"`
	Weapon    string      `json:"weapon"`
	WeaponVN  string      `json:"weaponName"`
	Stats     stStatsView `json:"stats"`
}

type stStatsView struct {
	HP    float64 `json:"hp"`
	ATK   float64 `json:"atk"`
	DEF   float64 `json:"def"`
	Speed float64 `json:"speed"`
}

var stNPCNames = []string{
	"Tý Đầu Hẻm", "Ba Gác Chợ", "Sáu Vé Số", "Tư Xe Ôm", "Năm Trà Đá",
	"Bảy Giữ Xe", "Út Bánh Mì", "Hai Cà Phê", "Chín Hủ Tiếu", "Mười Vé Tàu",
	"Đại Ca Sạp Vải", "Chị Hai Đầu Chợ", "Anh Ba Bến Sông", "Cô Tư Ghế Nhựa",
	"Chú Năm Sân Ga", "Bà Sáu Chợ Đêm", "Ông Bảy Vỉa Hè", "Thím Tám Ăn Khuya",
}

// stRosterOfZone: danh sách đối thủ của khu — xác định theo khu (không
// random theo thời gian) để client/server/test khớp nhau: 8 NPC thường
// rải đều dải cấp của khu + trùm mốc cấp nếu mốc nằm trong dải.
// Archetype theo cấp: <8 du côn, 8–19 bảo kê, 20–44 võ sĩ, ≥45 vệ sĩ
// (xen kẽ loại thấp hơn để đa dạng model/trang phục).
func stRosterOfZone(zone stZone) []stNPC {
	const count = 8
	out := make([]stNPC, 0, count+1)
	for i := 0; i < count; i++ {
		level := zone.MinLevel
		if count > 1 && zone.MaxLevel > zone.MinLevel {
			level = zone.MinLevel + (zone.MaxLevel-zone.MinLevel)*i/(count-1)
		}
		archID := "du-con"
		switch {
		case level >= 45:
			archID = []string{"ve-si", "vo-si", "bao-ke"}[i%3]
		case level >= 20:
			archID = []string{"vo-si", "bao-ke", "du-con"}[i%3]
		case level >= 8:
			archID = []string{"bao-ke", "du-con"}[i%2]
		}
		arch := stArchetypeByID(archID)
		stats := stNPCStats(level, arch)
		weapon := stWeaponForLevel(level)
		nameIdx := (i*3 + len(zone.ID)) % len(stNPCNames)
		out = append(out, stNPC{
			ID: fmt.Sprintf("%s:%d", zone.ID, i), Name: stNPCNames[nameIdx],
			ZoneID: zone.ID, Gang: zone.Gang, Archetype: archID, Level: level,
			ModelID: arch.ModelID, Shirt: (arch.Shirt + i) % outfitShirtPaletteSize,
			Hat: arch.Hat, Weapon: weapon.ID, WeaponVN: weapon.Name,
			Stats: stStatsView{stats.MaxHP, math.Round(stats.ATK*10) / 10,
				math.Round(stats.DEF*10) / 10, stats.Speed},
		})
	}
	for _, boss := range stBosses {
		if boss.ZoneID == zone.ID {
			arch := stArchetypeByID("trum-khu")
			stats := stNPCStats(boss.Level, arch)
			weapon := stWeaponForLevel(boss.Level)
			out = append(out, stNPC{
				ID:   fmt.Sprintf("%s:boss-%d", zone.ID, boss.Level),
				Name: boss.Name, ZoneID: zone.ID, Gang: zone.Gang,
				Archetype: "trum-khu", Level: boss.Level, Boss: true,
				ModelID: arch.ModelID, Shirt: arch.Shirt, Hat: arch.Hat,
				Weapon: weapon.ID, WeaponVN: weapon.Name,
				Stats: stStatsView{stats.MaxHP, math.Round(stats.ATK*10) / 10,
					math.Round(stats.DEF*10) / 10, stats.Speed},
			})
		}
	}
	return out
}

func stNPCByID(id string) (stNPC, bool) {
	zoneID, _, found := strings.Cut(id, ":")
	if !found {
		return stNPC{}, false
	}
	zone, ok := stZoneByID(zoneID)
	if !ok {
		return stNPC{}, false
	}
	for _, npc := range stRosterOfZone(zone) {
		if npc.ID == id {
			return npc, true
		}
	}
	return stNPC{}, false
}

// ---------- Dữ liệu bền (STREET_DATA_FILE) ----------

type stProfile struct {
	Name         string          `json:"name"`
	Points       int             `json:"points"` // điểm xếp hạng đường phố
	Wins         int             `json:"wins"`
	Losses       int             `json:"losses"`
	PvPWins      int             `json:"pvpWins"`
	PvPLosses    int             `json:"pvpLosses"`
	KOs          int             `json:"kos"`
	BestCombo    int             `json:"bestCombo"`
	BestRank     string          `json:"bestRank"`
	BossKills    map[string]int  `json:"bossKills"` // level trùm -> số lần thắng
	Affinity     map[string]int  `json:"affinity"`  // zoneId -> thân thiết khu
	Gear         map[string]int  `json:"gear"`      // trackId -> bậc 0..10
	StreetTitles []string        `json:"streetTitles"`
	Wanted       int             `json:"wanted"`       // mức truy đuổi 0..5
	InjuredUntil int64           `json:"injuredUntil"` // unix ms, 0 = khỏe
	QuestClaimed map[string]bool `json:"questClaimed"` // questId hoặc questId@yyyy-mm-dd
	UpdatedAt    int64           `json:"updatedAt"`
}

type stHistoryEntry struct {
	ID       string `json:"id"`
	At       int64  `json:"at"`
	Kind     string `json:"kind"` // npc|group|boss|event|pvp|police
	ZoneID   string `json:"zoneId"`
	Opponent string `json:"opponent"`
	OppLevel int    `json:"oppLevel"`
	Result   string `json:"result"` // win|lose|flee|police
	Cash     int64  `json:"cash"`   // + thưởng / − bị cướp, phạt
	XP       int    `json:"xp"`
	Combo    int    `json:"combo"`
	Rank     string `json:"rank"`
}

type stStore struct {
	Profiles map[string]*stProfile       `json:"profiles"` // accountKey -> hồ sơ
	History  map[string][]stHistoryEntry `json:"history"`  // accountKey -> 100 trận gần nhất
}

var (
	stMu     sync.Mutex
	stData   *stStore
	stFile   string
	stFights = map[string]*stFight{}    // player session id -> trận NPC đang đấu
	stPvPHP  = map[string]*stPvPState{} // player session id -> HP PvP tự do
	stGuard  = map[string]*stGuardState{}
	stRate   = map[string][]time.Time{} // chống spam theo session+nhóm action
	stSeq    int
)

func stLoadLocked() *stStore {
	if stData != nil {
		return stData
	}
	stFile = os.Getenv("STREET_DATA_FILE")
	if stFile == "" {
		stFile = "./hangrong-street.json"
	}
	stData = &stStore{Profiles: map[string]*stProfile{},
		History: map[string][]stHistoryEntry{}}
	if raw, err := os.ReadFile(stFile); err == nil {
		_ = json.Unmarshal(raw, stData)
	}
	if stData.Profiles == nil {
		stData.Profiles = map[string]*stProfile{}
	}
	if stData.History == nil {
		stData.History = map[string][]stHistoryEntry{}
	}
	return stData
}

func stSaveLocked() {
	if stData == nil {
		return
	}
	raw, err := json.MarshalIndent(stData, "", " ")
	if err != nil {
		return
	}
	tmp := stFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, stFile)
	}
}

// stResetForTest: test đặt STREET_DATA_FILE riêng rồi gọi hàm này.
func stResetForTest() {
	stMu.Lock()
	defer stMu.Unlock()
	stData = nil
	stFights = map[string]*stFight{}
	stPvPHP = map[string]*stPvPState{}
	stGuard = map[string]*stGuardState{}
	stRate = map[string][]time.Time{}
}

func stProfileOf(store *stStore, key, name string) *stProfile {
	prof := store.Profiles[key]
	if prof == nil {
		prof = &stProfile{Name: name, BossKills: map[string]int{},
			Affinity: map[string]int{}, Gear: map[string]int{},
			QuestClaimed: map[string]bool{}}
		store.Profiles[key] = prof
	}
	if prof.BossKills == nil {
		prof.BossKills = map[string]int{}
	}
	if prof.Affinity == nil {
		prof.Affinity = map[string]int{}
	}
	if prof.Gear == nil {
		prof.Gear = map[string]int{}
	}
	if prof.QuestClaimed == nil {
		prof.QuestClaimed = map[string]bool{}
	}
	if name != "" {
		prof.Name = name
	}
	return prof
}

func stAddHistoryLocked(store *stStore, key string, e stHistoryEntry) {
	list := append([]stHistoryEntry{e}, store.History[key]...)
	if len(list) > 100 {
		list = list[:100]
	}
	store.History[key] = list
}

// ---------- Nhiệm vụ + thành tích ----------

type stQuest struct {
	ID       string
	Name     string
	Daily    bool
	Goal     int
	Progress func(*stProfile) int
	Cash     int64
	XP       int
}

var stQuests = []stQuest{
	{"thang-3-ngay", "Thắng 3 trận đường phố hôm nay", true, 3,
		func(p *stProfile) int { return p.Wins }, 30000, 30},
	{"thang-10", "Thắng 10 trận đường phố", false, 10,
		func(p *stProfile) int { return p.Wins }, 100000, 80},
	{"thang-50", "Thắng 50 trận đường phố", false, 50,
		func(p *stProfile) int { return p.Wins }, 500000, 300},
	{"pvp-5", "Thắng 5 trận PvP đường phố", false, 5,
		func(p *stProfile) int { return p.PvPWins }, 200000, 150},
	{"combo-8", "Đạt combo 8 hit", false, 8,
		func(p *stProfile) int { return p.BestCombo }, 80000, 60},
	{"trum-1", "Hạ 1 trùm khu", false, 1,
		func(p *stProfile) int { return stBossKillTotal(p) }, 150000, 120},
	{"trum-6", "Hạ đủ 6 trùm mốc cấp", false, 6,
		func(p *stProfile) int { return len(p.BossKills) }, 2000000, 1000},
	{"diem-1000", "Đạt 1.000 điểm đường phố", false, 1000,
		func(p *stProfile) int { return p.Points }, 300000, 200},
}

func stBossKillTotal(p *stProfile) int {
	n := 0
	for _, c := range p.BossKills {
		n += c
	}
	return n
}

// stAchievements: thành tích suy ra từ hồ sơ (không lưu riêng, luôn đúng).
func stAchievements(p *stProfile) []map[string]any {
	defs := []struct {
		id, name string
		done     bool
	}{
		{"tran-dau-tien", "Trận đầu tiên", p.Wins+p.Losses >= 1},
		{"thang-10", "10 trận thắng", p.Wins >= 10},
		{"thang-100", "100 trận thắng", p.Wins >= 100},
		{"combo-s", "Combo hạng S", stRankScore(p.BestRank) >= stRankScore("S")},
		{"combo-sss", "Combo hạng SSS", p.BestRank == "SSS"},
		{"ha-trum-200", "Hạ Đế Vương Chợ Lớn (cấp 200)", p.BossKills["200"] > 0},
		{"pvp-20", "20 trận PvP thắng", p.PvPWins >= 20},
		{"vo-trang-day-du", "Nâng 1 trang bị lên bậc 10", stMaxGearTier(p) >= stGearMaxTier},
	}
	out := make([]map[string]any, 0, len(defs))
	for _, d := range defs {
		out = append(out, map[string]any{"id": d.id, "name": d.name, "done": d.done})
	}
	return out
}

func stMaxGearTier(p *stProfile) int {
	maxTier := 0
	for _, t := range p.Gear {
		if t > maxTier {
			maxTier = t
		}
	}
	return maxTier
}

func stRankScore(rank string) int {
	switch rank {
	case "D":
		return 1
	case "C":
		return 2
	case "B":
		return 3
	case "A":
		return 4
	case "S":
		return 5
	case "SS":
		return 6
	case "SSS":
		return 7
	}
	return 0
}

// ---------- Trận NPC (1v1 / vây nhóm / trùm / sự kiện) ----------

type stFighterNPC struct {
	npc        stNPC
	stats      stStats
	nextActAt  time.Time
	guardUntil time.Time
	combo      int // chuỗi đòn NPC đang nối lên người chơi
}

type stFight struct {
	id         string
	player     *player
	zone       stZone
	kind       string // npc|group|boss|event
	foes       []*stFighterNPC
	playerHP   float64
	playerMax  float64
	stamina    float64
	combo      int
	comboScore int
	comboMoves map[string]int
	comboLast  time.Time
	bestCombo  int
	rage       float64
	lastMoveAt map[string]time.Time
	startedAt  time.Time
	policeAt   time.Time // công an tới can thiệp (khu policeMul cao)
	rewardMul  float64
	rng        *mrand.Rand
	lastTick   time.Time
	finished   bool
}

type stPvPState struct {
	hp, maxHp  float64
	stamina    float64
	lastTick   time.Time
	lastHitAt  time.Time
	lastMoveAt map[string]time.Time
	combo      int
	comboScore int
	comboMoves map[string]int
	comboLast  time.Time
	bestCombo  int
}

type stGuardState struct {
	kind       string // guard|dodge|parry
	until      time.Time
	lastAt     map[string]time.Time
	counterTil time.Time // parry thành công -> phản công x1,4
}

// stRewardForWin: thưởng thắng NPC theo cấp đối thủ cao nhất + số lượng.
// Tiền = (8.000 + cấp×1.200) × hệ số nhóm/trùm/sự kiện; EXP = 15 + cấp×1,5.
func stRewardForWin(maxLevel, foeCount int, boss bool, rewardMul float64) (cash int64, xp int) {
	mul := rewardMul
	if mul <= 0 {
		mul = 1
	}
	groupMul := 1 + float64(foeCount-1)*0.6
	bossMul := 1.0
	if boss {
		bossMul = 4
	}
	cash = int64(math.Round(float64(8000+maxLevel*1200) * groupMul * bossMul * mul))
	xp = int(math.Round((15 + float64(maxLevel)*1.5) * groupMul * bossMul * mul))
	return cash, xp
}

// stRobbedOnLose: thua bị cướp tiền theo luật cũ — 5% tiền mặt + cấp đối
// thủ×100đ, trần 300.000đ, không cướp quá số tiền đang có.
func stRobbedOnLose(cash int64, foeLevel int) int64 {
	robbed := cash*5/100 + int64(foeLevel)*100
	if robbed > 300000 {
		robbed = 300000
	}
	if robbed > cash {
		robbed = cash
	}
	if robbed < 0 {
		robbed = 0
	}
	return robbed
}

const (
	stMaxStamina   = 100.0
	stStaminaRegen = 14.0 // điểm/giây, khớp street* cũ
	stInjuredMs    = 10 * 60 * 1000
	stHealCost     = 20000
	stPvPRangeM    = 2.6
	stFightTimeout = 5 * time.Minute
)

// stPoliceDelay: thời gian công an tới khi đánh nhau ở khu có tuần tra.
// policeMul ≥1,2: 45–60s; 1,0–1,1: ~90s; thấp hơn: không can thiệp trận
// NPC (chỉ wanted khi PvP KO). Khu an toàn: chặn từ đầu, không cần tới.
func stPoliceDelay(zone stZone) time.Duration {
	if zone.Safe || zone.PoliceMul < 1.0 {
		return 0
	}
	return time.Duration(90/zone.PoliceMul) * time.Second
}

func stFightView(f *stFight) map[string]any {
	foes := make([]map[string]any, 0, len(f.foes))
	for _, foe := range f.foes {
		foes = append(foes, map[string]any{
			"id": foe.npc.ID, "name": foe.npc.Name, "level": foe.npc.Level,
			"gang": foe.npc.Gang, "archetype": foe.npc.Archetype,
			"boss": foe.npc.Boss, "modelId": foe.npc.ModelID,
			"shirt": foe.npc.Shirt, "hat": foe.npc.Hat,
			"weapon": foe.npc.Weapon, "weaponName": foe.npc.WeaponVN,
			"hp":    math.Max(0, math.Round(foe.stats.HP*10)/10),
			"maxHp": foe.stats.MaxHP, "alive": foe.stats.HP > 0,
		})
	}
	return map[string]any{
		"fightId": f.id, "kind": f.kind, "zoneId": f.zone.ID,
		"zoneName": f.zone.Name, "gang": f.zone.Gang,
		"you": map[string]any{"hp": math.Max(0, math.Round(f.playerHP*10)/10),
			"maxHp": f.playerMax, "stamina": math.Round(f.stamina),
			"combo": f.combo, "comboScore": f.comboScore,
			"rank": comboRankOf(f.comboScore), "rage": math.Round(f.rage)},
		"foes": foes,
		"policeInSec": func() int {
			if f.policeAt.IsZero() {
				return -1
			}
			return int(time.Until(f.policeAt).Seconds())
		}(),
	}
}

func stProfileView(p *player, prof *stProfile) map[string]any {
	gear := make([]map[string]any, 0, len(stGearTracks))
	for _, g := range stGearTracks {
		tier := prof.Gear[g.ID]
		row := map[string]any{"id": g.ID, "name": g.Name, "emoji": g.Emoji,
			"tier": tier, "maxTier": stGearMaxTier, "perTier": g.PerTier,
			"stat": g.Stat}
		if tier < stGearMaxTier {
			row["nextCost"] = stGearCost(tier + 1)
			row["nextLevelReq"] = stGearLevelReq(tier + 1)
		}
		gear = append(gear, row)
	}
	skills := make([]map[string]any, 0, len(stSkills))
	for _, s := range stSkills {
		skills = append(skills, map[string]any{"id": s.ID, "name": s.Name,
			"minLevel": s.MinLevel, "dmgMul": s.DmgMul, "rangeM": s.RangeM,
			"cooldownMs": s.Cooldown.Milliseconds(), "stamina": s.Stamina,
			"guard": s.GuardMove, "unlocked": p.account.Level >= s.MinLevel})
	}
	return map[string]any{
		"name": prof.Name, "level": clampLevel(p.account.Level),
		"points": prof.Points, "wins": prof.Wins, "losses": prof.Losses,
		"pvpWins": prof.PvPWins, "pvpLosses": prof.PvPLosses,
		"kos": prof.KOs, "bestCombo": prof.BestCombo, "bestRank": prof.BestRank,
		"bossKills": prof.BossKills, "affinity": prof.Affinity,
		"streetTitles": prof.StreetTitles, "wanted": prof.Wanted,
		"injuredUntil": prof.InjuredUntil, "gear": gear, "skills": skills,
		"achievements": stAchievements(prof),
		"cash":         p.account.Cash, "reputation": p.account.Reputation,
	}
}

func stClampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// ---------- Chống spam ----------

func stRateCheck(key string, now time.Time, max int, window time.Duration) bool {
	times := stRate[key][:0]
	for _, t := range stRate[key] {
		if now.Sub(t) < window {
			times = append(times, t)
		}
	}
	if len(times) >= max {
		stRate[key] = times
		return false
	}
	stRate[key] = append(times, now)
	return true
}

// ---------- Sự kiện ẩu đả ngẫu nhiên (xác định theo giờ + khu) ----------

type stEventDef struct {
	ID, Name, Desc string
	GroupSize      int
	RewardMul      float64
}

var stEventDefs = []stEventDef{
	{"au-da-via-he", "Ẩu đả vỉa hè", "Hai nhóm xô xát tranh chỗ bày hàng, can ngăn thì bị vây đánh.", 3, 1.5},
	{"bao-ke-thu-phi", "Bảo kê thu phí", "Nhóm bảo kê đòi phí chỗ ngồi, không nộp thì đánh.", 2, 1.4},
	{"tranh-sap", "Tranh sạp chợ", "Đối thủ giành sạp đẹp nhất khu, thắng giữ sạp + thưởng.", 4, 1.7},
	{"dua-xe-gay-su", "Đua xe gây sự", "Nhóm đua xe chặn đường gây sự với người bán rong.", 5, 2.0},
	{"say-ruou-gay-roi", "Say rượu gây rối", "Nhóm say rượu đập phá quán, đuổi đi được thưởng lớn.", 3, 1.6},
}

// stEventOfZone: sự kiện của khu trong giờ hiện tại (server + client +
// test cùng thấy 1 sự kiện, không cần lưu). Khu an toàn không có ẩu đả.
func stEventOfZone(zone stZone, now time.Time) (stEventDef, bool) {
	if zone.Safe {
		return stEventDef{}, false
	}
	seed := now.Unix()/3600 + int64(len(zone.ID)*7+zone.MinLevel)
	return stEventDefs[int(seed)%len(stEventDefs)], true
}

// ---------- Điểm vào WS (cần nối dispatch — xem đầu file) ----------

// streetProLocked xử lý action st* dưới hub.mu (như socialProLocked).
// Contract đầy đủ: docs/street/INTEGRATION.md.
func (h *hub) streetProLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	stMu.Lock()
	defer stMu.Unlock()
	store := stLoadLocked()
	key := p.accountKey
	if key == "" {
		key = "name:" + p.account.Name
	}
	prof := stProfileOf(store, key, p.account.Name)
	pl := payloadMap(msg)
	zone, zoneOK := stZoneOfPlayer(p, pl)

	// Chống spam: đọc dữ liệu 30/10s; ra đòn có cooldown riêng từng chiêu
	// + trần 40 đòn/10s (đánh nhanh hợp lệ vẫn qua, spam script bị chặn).
	switch msg.Action {
	case "stHit", "stGuard", "stPvpHit":
		if !stRateCheck(p.id+":hit", now, 40, 10*time.Second) {
			return errReply(msg.Action, "rate_limit"), nil
		}
	default:
		if !stRateCheck(p.id+":read", now, 30, 10*time.Second) {
			return errReply(msg.Action, "rate_limit"), nil
		}
	}

	switch msg.Action {
	case "stZones":
		zones := make([]map[string]any, 0, len(stZones))
		for _, z := range stZones {
			zones = append(zones, map[string]any{"id": z.ID, "name": z.Name,
				"gang": z.Gang, "minLevel": z.MinLevel, "maxLevel": z.MaxLevel,
				"safe": z.Safe, "policeMul": z.PoliceMul,
				"affinity": prof.Affinity[z.ID]})
		}
		bosses := make([]map[string]any, 0, len(stBosses))
		for _, b := range stBosses {
			bosses = append(bosses, map[string]any{"level": b.Level,
				"name": b.Name, "emoji": b.Emoji, "zoneId": b.ZoneID,
				"special": b.Special, "specialName": b.SpecialVN,
				"titleId": b.TitleID, "titleName": b.TitleVN,
				"kills": prof.BossKills[itoa(b.Level)]})
		}
		return okReply(msg.Action, map[string]any{"zones": zones, "bosses": bosses}), nil

	case "stState":
		out := map[string]any{}
		// Truy đuổi: wanted ≥3 mà bước vào khu an toàn (có công an) thì
		// bị bắt phạt, xóa wanted — client gọi stState khi đổi khu.
		if zoneOK && zone.Safe && prof.Wanted >= 3 {
			fine := int64(30000 + prof.Wanted*15000)
			if fine > p.account.Cash {
				fine = p.account.Cash
			}
			p.account.Cash -= fine
			prof.Wanted = 0
			out["policeFine"] = fine
			stSaveLocked()
			h.markDirtyLocked()
		}
		out["profile"] = stProfileView(p, prof)
		if zoneOK {
			out["zone"] = map[string]any{"id": zone.ID, "name": zone.Name,
				"gang": zone.Gang, "minLevel": zone.MinLevel,
				"maxLevel": zone.MaxLevel, "safe": zone.Safe,
				"policeMul": zone.PoliceMul}
			if ev, ok := stEventOfZone(zone, now); ok {
				out["event"] = map[string]any{"id": ev.ID, "name": ev.Name,
					"desc": ev.Desc, "groupSize": ev.GroupSize,
					"rewardMul": ev.RewardMul}
			}
		}
		if f := stFights[p.id]; f != nil && !f.finished {
			out["fight"] = stFightView(f)
		}
		return okReply(msg.Action, out), nil

	case "stNpcList":
		if !zoneOK {
			return errReply(msg.Action, "unknown_zone"), nil
		}
		return okReply(msg.Action, map[string]any{"zoneId": zone.ID,
			"safe": zone.Safe, "npcs": stRosterOfZone(zone)}), nil

	case "stEvent":
		if !zoneOK {
			return errReply(msg.Action, "unknown_zone"), nil
		}
		ev, ok := stEventOfZone(zone, now)
		if !ok {
			return errReply(msg.Action, "safe_zone"), nil
		}
		return okReply(msg.Action, map[string]any{"zoneId": zone.ID,
			"event": map[string]any{"id": ev.ID, "name": ev.Name,
				"desc": ev.Desc, "groupSize": ev.GroupSize,
				"rewardMul": ev.RewardMul}}), nil

	case "stNpcChallenge", "stEventFight":
		return h.stStartFightLocked(p, prof, zone, zoneOK, pl, msg, now)

	case "stHit":
		return h.stHitNPCLocked(p, prof, store, key, pl, msg, now)

	case "stGuard":
		return h.stGuardLocked(p, prof, msg, now)

	case "stFlee":
		return h.stFleeLocked(p, prof, store, key, msg, now)

	case "stPvpHit":
		return h.stPvpHitLocked(p, prof, store, key, zone, zoneOK, pl, msg, now)

	case "stUpgrade":
		track, ok := stGearTrackByID(pStr(pl, "track"))
		if !ok {
			return errReply(msg.Action, "unknown_track"), nil
		}
		tier := prof.Gear[track.ID]
		if tier >= stGearMaxTier {
			return errReply(msg.Action, "max_tier"), nil
		}
		if p.account.Level < stGearLevelReq(tier+1) {
			return errReply(msg.Action, "level_required"), nil
		}
		cost := stGearCost(tier + 1)
		if p.account.Cash < cost {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		p.account.Cash -= cost
		prof.Gear[track.ID] = tier + 1
		prof.UpdatedAt = now.UnixMilli()
		stSaveLocked()
		h.markDirtyLocked()
		return okReply(msg.Action, map[string]any{"track": track.ID,
			"tier": tier + 1, "cost": cost, "cash": p.account.Cash,
			"profile": stProfileView(p, prof)}), nil

	case "stHeal":
		if prof.InjuredUntil <= now.UnixMilli() {
			return errReply(msg.Action, "not_injured"), nil
		}
		if p.account.Cash < stHealCost {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		p.account.Cash -= stHealCost
		prof.InjuredUntil = 0
		stSaveLocked()
		h.markDirtyLocked()
		return okReply(msg.Action, map[string]any{"cost": stHealCost,
			"cash": p.account.Cash}), nil

	case "stRankings":
		type row struct {
			name   string
			points int
			prof   *stProfile
		}
		rows := make([]row, 0, len(store.Profiles))
		for _, pr := range store.Profiles {
			rows = append(rows, row{pr.Name, pr.Points, pr})
		}
		sort.Slice(rows, func(i, j int) bool {
			if rows[i].points != rows[j].points {
				return rows[i].points > rows[j].points
			}
			return rows[i].name < rows[j].name
		})
		if len(rows) > 50 {
			rows = rows[:50]
		}
		out := make([]map[string]any, 0, len(rows))
		for i, r := range rows {
			out = append(out, map[string]any{"rank": i + 1, "name": r.name,
				"points": r.points, "wins": r.prof.Wins,
				"pvpWins": r.prof.PvPWins, "bestCombo": r.prof.BestCombo,
				"bestRank":  r.prof.BestRank,
				"bossKills": stBossKillTotal(r.prof)})
		}
		return okReply(msg.Action, map[string]any{"rankings": out,
			"you": map[string]any{"points": prof.Points}}), nil

	case "stQuests":
		day := now.Format("2006-01-02")
		out := make([]map[string]any, 0, len(stQuests))
		for _, q := range stQuests {
			claimKey := q.ID
			if q.Daily {
				claimKey = q.ID + "@" + day
			}
			out = append(out, map[string]any{"id": q.ID, "name": q.Name,
				"daily": q.Daily, "goal": q.Goal,
				"progress": q.Progress(prof), "cash": q.Cash, "xp": q.XP,
				"claimed": prof.QuestClaimed[claimKey]})
		}
		return okReply(msg.Action, map[string]any{"quests": out}), nil

	case "stQuestClaim":
		questID := pStr(pl, "questId")
		for _, q := range stQuests {
			if q.ID != questID {
				continue
			}
			claimKey := q.ID
			if q.Daily {
				claimKey = q.ID + "@" + now.Format("2006-01-02")
			}
			if prof.QuestClaimed[claimKey] {
				return errReply(msg.Action, "already_claimed"), nil
			}
			if q.Progress(prof) < q.Goal {
				return errReply(msg.Action, "not_completed"), nil
			}
			prof.QuestClaimed[claimKey] = true
			p.account.Cash += q.Cash
			addAccountXP(p.account, q.XP)
			stSaveLocked()
			h.markDirtyLocked()
			return okReply(msg.Action, map[string]any{"questId": q.ID,
				"cash": q.Cash, "xp": q.XP, "balance": p.account.Cash}), nil
		}
		return errReply(msg.Action, "unknown_quest"), nil

	case "stHistory":
		return okReply(msg.Action, map[string]any{
			"history": store.History[key]}), nil
	}
	return errReply(msg.Action, "unknown_action"), nil
}

// stStartFightLocked: thách NPC / trùm / vây nhóm / sự kiện ẩu đả.
func (h *hub) stStartFightLocked(p *player, prof *stProfile, zone stZone,
	zoneOK bool, pl map[string]any, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	if !zoneOK {
		return errReply(msg.Action, "unknown_zone"), nil
	}
	if zone.Safe {
		return errReply(msg.Action, "safe_zone"), nil
	}
	if stFights[p.id] != nil && !stFights[p.id].finished {
		return errReply(msg.Action, "already_fighting"), nil
	}
	if prof.InjuredUntil > now.UnixMilli() {
		return errReply(msg.Action, "injured"), nil
	}
	var foes []*stFighterNPC
	kind := "npc"
	rewardMul := 1.0
	mkFoe := func(npc stNPC) *stFighterNPC {
		arch := stArchetypeByID(npc.Archetype)
		return &stFighterNPC{npc: npc, stats: stNPCStats(npc.Level, arch),
			nextActAt: now.Add(stNPCStats(npc.Level, arch).AttackEvery)}
	}
	if msg.Action == "stEventFight" {
		ev, ok := stEventOfZone(zone, now)
		if !ok {
			return errReply(msg.Action, "safe_zone"), nil
		}
		kind, rewardMul = "event", ev.RewardMul
		roster := stRosterOfZone(zone)
		// Đối thủ sự kiện quanh cấp người chơi, kẹp trong dải khu.
		base := stClampInt(p.account.Level, zone.MinLevel, zone.MaxLevel)
		for i := 0; i < ev.GroupSize; i++ {
			npc := roster[i%len(roster)]
			npc.Level = stClampInt(base+i-1, zone.MinLevel, zone.MaxLevel)
			npc.Name = ev.Name + " — " + npc.Name
			foes = append(foes, mkFoe(npc))
		}
	} else {
		npc, ok := stNPCByID(pStr(pl, "npcId"))
		if !ok {
			return errReply(msg.Action, "npc_not_found"), nil
		}
		if npc.ZoneID != zone.ID {
			return errReply(msg.Action, "wrong_zone"), nil
		}
		groupSize := int(pNum(pl, "groupSize"))
		if groupSize < 1 {
			groupSize = 1
		}
		if groupSize > 5 {
			groupSize = 5
		}
		foes = append(foes, mkFoe(npc))
		if npc.Boss {
			kind = "boss"
		} else if groupSize > 1 {
			kind = "group"
		}
		// Vây nhóm: thêm đệ cùng băng, cấp thấp hơn hoặc bằng đối thủ chính.
		roster := stRosterOfZone(zone)
		for i := 1; i < groupSize; i++ {
			minion := roster[(i*2)%len(roster)]
			if minion.Boss || minion.ID == npc.ID {
				minion = roster[0]
			}
			minion.Level = stClampInt(npc.Level-2*i, zone.MinLevel, npc.Level)
			foes = append(foes, mkFoe(minion))
		}
	}
	stats := h.stPlayerStatsInv(p.account, prof, now)
	stSeq++
	f := &stFight{
		id: fmt.Sprintf("stfight-%d", stSeq), player: p, zone: zone,
		kind: kind, foes: foes, playerHP: stats.MaxHP, playerMax: stats.MaxHP,
		stamina: stMaxStamina, comboMoves: map[string]int{},
		lastMoveAt: map[string]time.Time{}, startedAt: now, lastTick: now,
		rewardMul: rewardMul,
		rng:       mrand.New(mrand.NewSource(now.UnixNano() + int64(stSeq)*7919)),
	}
	if delay := stPoliceDelay(zone); delay > 0 {
		f.policeAt = now.Add(delay)
	}
	stFights[p.id] = f
	return okReply(msg.Action, map[string]any{"fight": stFightView(f)}), nil
}

// stComboRegister: đăng ký hit trúng vào chuỗi combo (gương combo.go:
// đa dạng đòn +điểm, lặp đòn giảm, scaling chống spam, finisher/ultimate).
func stComboRegister(combo *int, score *int, moves map[string]int,
	last *time.Time, move string, victimHPFrac float64, rage *float64,
	now time.Time) (dmgMul float64, notes []string) {
	if now.Sub(*last) > 2200*time.Millisecond {
		*combo, *score = 0, 0
		for k := range moves {
			delete(moves, k)
		}
	}
	dmgMul = comboScaling(*combo)
	repeat := moves[move]
	switch {
	case repeat == 0:
		*score += 18
		notes = append(notes, "branch")
	case repeat == 1:
		*score += 10
	default:
		*score += 4
		notes = append(notes, "repeat")
	}
	moves[move]++
	*combo++
	*last = now
	*score += 10 + *combo*2
	if victimHPFrac <= 0.25 && *combo >= 4 {
		dmgMul *= 1.5
		*score += 60
		notes = append(notes, "finisher")
	}
	if (move == "ultimate" || move == "dragon") && *rage >= 100 {
		dmgMul *= 1.8
		*score += 80
		notes = append(notes, "ultimate")
		*rage = 0
	}
	*rage = math.Min(100, *rage+8)
	return dmgMul, notes
}

// stFinishFightLocked: kết thúc trận NPC đúng 1 lần — thưởng/cướp/phạt,
// điểm, thân thiết khu, danh hiệu trùm, lịch sử. result: win|lose|flee|police.
func (h *hub) stFinishFightLocked(p *player, prof *stProfile, store *stStore,
	key string, f *stFight, result string, now time.Time) map[string]any {
	if f.finished {
		return map[string]any{"result": result}
	}
	f.finished = true
	delete(stFights, p.id)
	maxLevel, boss := 0, false
	oppName := ""
	for _, foe := range f.foes {
		if foe.npc.Level > maxLevel {
			maxLevel, oppName = foe.npc.Level, foe.npc.Name
		}
		if foe.npc.Boss {
			boss = true
		}
	}
	rank := comboRankOf(f.comboScore)
	out := map[string]any{"result": result, "rank": rank,
		"bestCombo": f.bestCombo, "fight": stFightView(f)}
	var cashDelta int64
	xpGain := 0
	switch result {
	case "win":
		// Chống farm đối thủ quá yếu: thưởng giảm dần khi chênh cấp.
		farmMul := clamp(1-float64(p.account.Level-maxLevel)*0.03, 0.2, 1)
		cash, xp := stRewardForWin(maxLevel, len(f.foes), boss, f.rewardMul*farmMul)
		comboCash, comboXP := comboRankReward(rank)
		cash += int64(comboCash)
		xp += comboXP
		p.account.Cash += cash
		p.account.Reputation += 2
		addAccountXP(p.account, xp)
		prof.Wins++
		prof.KOs += len(f.foes)
		prof.Points += int(math.Round(float64(10+maxLevel) * farmMul))
		prof.Affinity[f.zone.ID] += 3
		if boss {
			prof.BossKills[itoa(maxLevel)]++
			if b, ok := stBossAtLevel(maxLevel); ok &&
				!containsStr(prof.StreetTitles, b.TitleID) {
				prof.StreetTitles = append(prof.StreetTitles, b.TitleID)
				out["streetTitle"] = map[string]any{"id": b.TitleID, "name": b.TitleVN}
			}
		}
		if f.zone.PoliceMul >= 1.2 && prof.Wanted < 5 {
			prof.Wanted++ // đánh nhau khu tuần tra gắt -> bị truy đuổi
		}
		cashDelta, xpGain = cash, xp
		out["reward"] = cash
		out["xp"] = xp
	case "lose":
		robbed := stRobbedOnLose(p.account.Cash, maxLevel)
		p.account.Cash -= robbed
		p.account.Reputation -= 2
		prof.Losses++
		prof.Points = max(0, prof.Points-5)
		prof.InjuredUntil = now.UnixMilli() + stInjuredMs
		cashDelta = -robbed
		out["robbed"] = robbed
		out["injuredUntil"] = prof.InjuredUntil
	case "flee":
		robbed := stRobbedOnLose(p.account.Cash, maxLevel) / 2
		p.account.Cash -= robbed
		prof.Losses++
		cashDelta = -robbed
		out["robbed"] = robbed
	case "police":
		fine := int64(20000 + prof.Wanted*10000 + maxLevel*200)
		if fine > p.account.Cash {
			fine = p.account.Cash
		}
		p.account.Cash -= fine
		p.account.Reputation -= 5
		prof.Wanted = 0
		cashDelta = -fine
		out["fine"] = fine
		out["police"] = true
	}
	if f.bestCombo > prof.BestCombo {
		prof.BestCombo = f.bestCombo
	}
	if stRankScore(rank) > stRankScore(prof.BestRank) {
		prof.BestRank = rank
	}
	prof.UpdatedAt = now.UnixMilli()
	stAddHistoryLocked(store, key, stHistoryEntry{
		ID: fmt.Sprintf("sthist-%d", now.UnixNano()), At: now.UnixMilli(),
		Kind: f.kind, ZoneID: f.zone.ID, Opponent: oppName,
		OppLevel: maxLevel, Result: result, Cash: cashDelta, XP: xpGain,
		Combo: f.bestCombo, Rank: rank})
	stSaveLocked()
	h.markDirtyLocked()
	out["cash"] = p.account.Cash
	out["wanted"] = prof.Wanted
	out["points"] = prof.Points
	return out
}

// stHitNPCLocked: người chơi ra đòn lên NPC; NPC sống sót phản công theo
// AI (đánh/đỡ thế/combo 2 hit cấp cao/chiêu riêng trùm) trong cùng lượt
// xử lý — server quyết mọi số, client chỉ hiển thị events trả về.
func (h *hub) stHitNPCLocked(p *player, prof *stProfile, store *stStore,
	key string, pl map[string]any, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	f := stFights[p.id]
	if f == nil || f.finished {
		return errReply(msg.Action, "no_fight"), nil
	}
	if now.Sub(f.startedAt) > stFightTimeout {
		out := h.stFinishFightLocked(p, prof, store, key, f, "flee", now)
		out["timeout"] = true
		return okReply(msg.Action, out), nil
	}
	// Công an can thiệp khi đánh quá lâu ở khu tuần tra.
	if !f.policeAt.IsZero() && now.After(f.policeAt) {
		out := h.stFinishFightLocked(p, prof, store, key, f, "police", now)
		return okReply(msg.Action, out), nil
	}
	skill, ok := stSkillByID(msg.Move)
	if !ok || skill.GuardMove {
		return errReply(msg.Action, "unknown_move"), nil
	}
	if p.account.Level < skill.MinLevel {
		return errReply(msg.Action, "level_required"), nil
	}
	if last, seen := f.lastMoveAt[skill.ID]; seen && now.Sub(last) < skill.Cooldown {
		return errReply(msg.Action, "cooldown"), nil
	}
	f.stamina = clamp(f.stamina+stStaminaRegen*now.Sub(f.lastTick).Seconds(), 0, stMaxStamina)
	f.lastTick = now
	if f.stamina < skill.Stamina {
		return errReply(msg.Action, "stamina"), nil
	}
	// Mục tiêu: payload.target = chỉ số foe, mặc định foe sống đầu tiên.
	targetIdx := int(pNum(pl, "target"))
	var target *stFighterNPC
	if targetIdx >= 0 && targetIdx < len(f.foes) && f.foes[targetIdx].stats.HP > 0 {
		target = f.foes[targetIdx]
	} else {
		for _, foe := range f.foes {
			if foe.stats.HP > 0 {
				target = foe
				break
			}
		}
	}
	if target == nil {
		out := h.stFinishFightLocked(p, prof, store, key, f, "win", now)
		return okReply(msg.Action, out), nil
	}
	f.stamina -= skill.Stamina
	f.lastMoveAt[skill.ID] = now
	playerStats := h.stPlayerStatsInv(p.account, prof, now)
	events := []map[string]any{}
	hit := map[string]any{"by": "you", "move": skill.ID, "target": target.npc.Name}

	// NPC né/đỡ theo xác suất cấp + archetype (+ thế đỡ AI dựng trước).
	roll := f.rng.Float64()
	switch {
	case roll < target.stats.DodgeChance:
		hit["dodged"] = true
		hit["dmg"] = 0.0
		f.combo, f.comboScore = 0, 0
		f.comboMoves = map[string]int{}
	default:
		dmgMul, notes := stComboRegister(&f.combo, &f.comboScore,
			f.comboMoves, &f.comboLast, skill.ID,
			target.stats.HP/target.stats.MaxHP, &f.rage, now)
		if f.combo > f.bestCombo {
			f.bestCombo = f.combo
		}
		dmg := stDamage(playerStats.ATK, skill.DmgMul*dmgMul, target.stats.DEF)
		if target.npc.Boss && target.stats.HP > target.stats.MaxHP*0.5 {
			dmg = math.Round(dmg*0.75*10) / 10 // giáp trùm (combo.go)
			notes = append(notes, "boss-armor")
		}
		if f.rng.Float64() < playerStats.CritChance {
			dmg = math.Round(dmg*1.6*10) / 10
			hit["crit"] = true
		}
		guarded := now.Before(target.guardUntil) ||
			f.rng.Float64() < target.stats.GuardChance
		if guarded {
			dmg = math.Round(dmg*0.3*10) / 10
			hit["blocked"] = true
		}
		target.stats.HP -= dmg
		hit["dmg"] = dmg
		hit["notes"] = notes
		if target.stats.HP <= 0 {
			target.stats.HP = 0
			hit["ko"] = true
		}
	}
	events = append(events, hit)

	// Thắng khi hạ hết foe.
	alive := 0
	for _, foe := range f.foes {
		if foe.stats.HP > 0 {
			alive++
		}
	}
	if alive == 0 {
		out := h.stFinishFightLocked(p, prof, store, key, f, "win", now)
		out["events"] = events
		return okReply(msg.Action, out), nil
	}

	// AI phản công: mỗi foe sống tới lượt hành động 1 lần.
	guard := stGuard[p.id]
	for _, foe := range f.foes {
		if foe.stats.HP <= 0 || now.Before(foe.nextActAt) {
			continue
		}
		foe.nextActAt = now.Add(foe.stats.AttackEvery)
		// AI dựng thế đỡ khi máu thấp hoặc ngẫu nhiên theo cấp.
		if foe.stats.HP < foe.stats.MaxHP*0.35 && f.rng.Float64() < 0.35 {
			foe.guardUntil = now.Add(900 * time.Millisecond)
			events = append(events, map[string]any{"by": foe.npc.Name,
				"move": "guard", "dmg": 0.0})
			continue
		}
		hits := 1
		moveName := "punch"
		mul := 1.0
		if foe.npc.Level >= 50 && f.rng.Float64() < 0.3 {
			hits = 2 // combo 2 hit của đối thủ cấp cao
			moveName = "combo"
		}
		if foe.npc.Boss && f.rng.Float64() < 0.25 {
			if b, ok := stBossAtLevel(foe.npc.Level); ok {
				moveName = b.Special
			}
			mul = 1.9
			hits = 1
		} else if foe.npc.Level >= 20 && f.rng.Float64() < 0.35 {
			moveName, mul = "kick", 1.4
		}
		for i := 0; i < hits; i++ {
			ev := map[string]any{"by": foe.npc.Name, "move": moveName}
			switch {
			case guard != nil && guard.kind == "dodge" && now.Before(guard.until):
				ev["dodged"] = true
				ev["dmg"] = 0.0
				guard.counterTil = now.Add(1200 * time.Millisecond)
				foe.combo = 0
			case guard != nil && guard.kind == "parry" && now.Before(guard.until):
				ev["parried"] = true
				ev["dmg"] = 0.0
				guard.counterTil = now.Add(1200 * time.Millisecond)
				foe.combo = 0
			default:
				dmg := stDamage(foe.stats.ATK, mul*comboScaling(foe.combo),
					playerStats.DEF)
				if guard != nil && guard.kind == "guard" && now.Before(guard.until) {
					dmg = math.Round(dmg*0.3*10) / 10
					ev["blocked"] = true
				}
				if f.rng.Float64() < foe.stats.CritChance {
					dmg = math.Round(dmg*1.6*10) / 10
					ev["crit"] = true
				}
				f.playerHP -= dmg
				ev["dmg"] = dmg
				foe.combo++
				// Bị đánh trúng cắt combo người chơi (tech/roll thoát chuỗi).
				f.combo, f.comboScore = 0, 0
				f.comboMoves = map[string]int{}
			}
			events = append(events, ev)
			if f.playerHP <= 0 {
				break
			}
		}
		if f.playerHP <= 0 {
			break
		}
	}
	if f.playerHP <= 0 {
		f.playerHP = 0
		out := h.stFinishFightLocked(p, prof, store, key, f, "lose", now)
		out["events"] = events
		return okReply(msg.Action, out), nil
	}
	return okReply(msg.Action, map[string]any{"events": events,
		"fight": stFightView(f)}), nil
}

// stGuardLocked: đỡ/né/parry — dùng chung trận NPC + PvP tự do.
func (h *hub) stGuardLocked(p *player, prof *stProfile, msg clientMsg,
	now time.Time) (map[string]any, []outMsg) {
	skill, ok := stSkillByID(msg.Move)
	if !ok || !skill.GuardMove {
		return errReply(msg.Action, "unknown_move"), nil
	}
	if p.account.Level < skill.MinLevel {
		return errReply(msg.Action, "level_required"), nil
	}
	guard := stGuard[p.id]
	if guard == nil {
		guard = &stGuardState{lastAt: map[string]time.Time{}}
		stGuard[p.id] = guard
	}
	if last, seen := guard.lastAt[skill.ID]; seen && now.Sub(last) < skill.Cooldown {
		return errReply(msg.Action, "cooldown"), nil
	}
	if f := stFights[p.id]; f != nil && !f.finished {
		f.stamina = clamp(f.stamina+stStaminaRegen*now.Sub(f.lastTick).Seconds(), 0, stMaxStamina)
		f.lastTick = now
		if f.stamina < skill.Stamina {
			return errReply(msg.Action, "stamina"), nil
		}
		f.stamina -= skill.Stamina
	}
	guard.kind = skill.ID
	guard.until = now.Add(skill.Window)
	guard.lastAt[skill.ID] = now
	return okReply(msg.Action, map[string]any{"move": skill.ID,
		"windowMs": skill.Window.Milliseconds()}), nil
}

func (h *hub) stFleeLocked(p *player, prof *stProfile, store *stStore,
	key string, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	f := stFights[p.id]
	if f == nil || f.finished {
		return errReply(msg.Action, "no_fight"), nil
	}
	out := h.stFinishFightLocked(p, prof, store, key, f, "flee", now)
	return okReply(msg.Action, out), nil
}

// ---------- PvP đường phố tự do (khu cho phép) ----------

// stPvpHitLocked: đánh trực tiếp người chơi khác trong khu cho phép —
// không cần thách/accept như street* cũ, nhưng khu an toàn cấm tuyệt đối,
// server validate khu/tầm/cooldown/chiêu theo cấp/sát thương/kết quả.
// KO: người thua bị cướp tiền chuyển cho người thắng + bị thương, người
// thắng tăng wanted (công an truy đuổi: wanted ≥3 vào khu an toàn bị
// bắt phạt ở stState).
func (h *hub) stPvpHitLocked(p *player, prof *stProfile, store *stStore,
	key string, zone stZone, zoneOK bool, pl map[string]any,
	msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	if !zoneOK {
		return errReply(msg.Action, "unknown_zone"), nil
	}
	if zone.Safe {
		return errReply(msg.Action, "safe_zone"), nil
	}
	if prof.InjuredUntil > now.UnixMilli() {
		return errReply(msg.Action, "injured"), nil
	}
	target := h.players[strings.TrimSpace(msg.TargetSession)]
	if target == nil || !target.hello || target.id == p.id {
		return errReply(msg.Action, "not_found"), nil
	}
	if target.account == p.account {
		return errReply(msg.Action, "same_account"), nil
	}
	targetZone, targetZoneOK := stZoneOfPlayer(target, pl)
	if !targetZoneOK || targetZone.ID != zone.ID || targetZone.Safe {
		return errReply(msg.Action, "wrong_zone"), nil
	}
	skill, ok := stSkillByID(msg.Move)
	if !ok || skill.GuardMove {
		return errReply(msg.Action, "unknown_move"), nil
	}
	if p.account.Level < skill.MinLevel {
		return errReply(msg.Action, "level_required"), nil
	}
	dist := math.Hypot(p.x-target.x, p.z-target.z)
	if dist > skill.RangeM+0.6 { // dung sai vị trí move gần nhất
		return okReply(msg.Action, map[string]any{"hit": false,
			"miss": true, "dist": math.Round(dist*100) / 100}), nil
	}
	me := stPvPHP[p.id]
	if me == nil {
		stats := h.stPlayerStatsInv(p.account, prof, now)
		me = &stPvPState{hp: stats.MaxHP, maxHp: stats.MaxHP,
			stamina: stMaxStamina, lastTick: now,
			lastMoveAt: map[string]time.Time{}, comboMoves: map[string]int{}}
		stPvPHP[p.id] = me
	}
	if last, seen := me.lastMoveAt[skill.ID]; seen && now.Sub(last) < skill.Cooldown {
		return errReply(msg.Action, "cooldown"), nil
	}
	me.stamina = clamp(me.stamina+stStaminaRegen*now.Sub(me.lastTick).Seconds(), 0, stMaxStamina)
	me.lastTick = now
	if me.stamina < skill.Stamina {
		return errReply(msg.Action, "stamina"), nil
	}
	targetKey := target.accountKey
	if targetKey == "" {
		targetKey = "name:" + target.account.Name
	}
	targetProf := stProfileOf(store, targetKey, target.account.Name)
	foe := stPvPHP[target.id]
	if foe == nil {
		stats := h.stPlayerStatsInv(target.account, targetProf, now)
		foe = &stPvPState{hp: stats.MaxHP, maxHp: stats.MaxHP,
			stamina: stMaxStamina, lastTick: now,
			lastMoveAt: map[string]time.Time{}, comboMoves: map[string]int{}}
		stPvPHP[target.id] = foe
	}
	// Hồi máu PvP khi lâu không bị đánh (10s không trúng đòn -> đầy máu).
	if now.Sub(foe.lastHitAt) > 10*time.Second {
		foe.hp = foe.maxHp
	}
	me.stamina -= skill.Stamina
	me.lastMoveAt[skill.ID] = now
	myStats := h.stPlayerStatsInv(p.account, prof, now)
	foeStats := h.stPlayerStatsInv(target.account, targetProf, now)
	guard := stGuard[target.id]
	hit := map[string]any{"by": p.name, "move": skill.ID, "target": target.name}
	rage := 0.0
	switch {
	case guard != nil && guard.kind == "dodge" && now.Before(guard.until):
		hit["dodged"] = true
		hit["dmg"] = 0.0
		me.combo, me.comboScore = 0, 0
		me.comboMoves = map[string]int{}
	case guard != nil && guard.kind == "parry" && now.Before(guard.until):
		hit["parried"] = true
		hit["dmg"] = 0.0
		guard.counterTil = now.Add(1200 * time.Millisecond)
		me.combo, me.comboScore = 0, 0
		me.comboMoves = map[string]int{}
	default:
		dmgMul, notes := stComboRegister(&me.combo, &me.comboScore,
			me.comboMoves, &me.comboLast, skill.ID, foe.hp/foe.maxHp, &rage, now)
		if me.combo > me.bestCombo {
			me.bestCombo = me.combo
		}
		dmg := stDamage(myStats.ATK, skill.DmgMul*dmgMul, foeStats.DEF)
		if guard != nil && guard.kind == "guard" && now.Before(guard.until) {
			dmg = math.Round(dmg*0.3*10) / 10
			hit["blocked"] = true
		}
		foe.hp -= dmg
		foe.lastHitAt = now
		hit["dmg"] = dmg
		hit["notes"] = notes
	}
	rank := comboRankOf(me.comboScore)
	out := map[string]any{"hit": hit["dmg"] != 0.0, "event": hit,
		"combo": me.combo, "comboScore": me.comboScore, "rank": rank,
		"you": map[string]any{"hp": math.Max(0, me.hp), "maxHp": me.maxHp},
		"foe": map[string]any{"id": target.id, "name": target.name,
			"hp": math.Max(0, math.Round(foe.hp*10)/10), "maxHp": foe.maxHp,
			"level": clampLevel(target.account.Level)},
		"zoneId": zone.ID}
	push := map[string]any{"event": "stPvpState", "zoneId": zone.ID,
		"last": hit,
		"you": map[string]any{"hp": math.Max(0, math.Round(foe.hp*10)/10),
			"maxHp": foe.maxHp},
		"foe": map[string]any{"id": p.id, "name": p.name,
			"level": clampLevel(p.account.Level)}}

	if foe.hp <= 0 {
		// KO: cướp tiền chuyển tay + điểm + wanted + lịch sử 2 phía.
		robbed := stRobbedOnLose(target.account.Cash, p.account.Level)
		target.account.Cash -= robbed
		p.account.Cash += robbed
		comboCash, comboXP := comboRankReward(rank)
		p.account.Cash += int64(comboCash)
		addAccountXP(p.account, 20+comboXP)
		prof.PvPWins++
		prof.KOs++
		prof.Points += 15 + target.account.Level/2
		if prof.Wanted < 5 {
			prof.Wanted++
		}
		targetProf.PvPLosses++
		targetProf.Points = max(0, targetProf.Points-8)
		targetProf.InjuredUntil = now.UnixMilli() + stInjuredMs
		if me.bestCombo > prof.BestCombo {
			prof.BestCombo = me.bestCombo
		}
		if stRankScore(rank) > stRankScore(prof.BestRank) {
			prof.BestRank = rank
		}
		stAddHistoryLocked(store, key, stHistoryEntry{
			ID: fmt.Sprintf("sthist-%d", now.UnixNano()), At: now.UnixMilli(),
			Kind: "pvp", ZoneID: zone.ID, Opponent: target.name,
			OppLevel: target.account.Level, Result: "win",
			Cash: robbed + int64(comboCash), XP: 20 + comboXP,
			Combo: me.bestCombo, Rank: rank})
		stAddHistoryLocked(store, targetKey, stHistoryEntry{
			ID: fmt.Sprintf("sthist-%d-l", now.UnixNano()), At: now.UnixMilli(),
			Kind: "pvp", ZoneID: zone.ID, Opponent: p.name,
			OppLevel: p.account.Level, Result: "lose", Cash: -robbed})
		foe.hp = foe.maxHp // hồi sinh tại chỗ sau KO
		me.combo, me.comboScore, me.bestCombo = 0, 0, 0
		me.comboMoves = map[string]int{}
		out["ko"] = true
		out["robbed"] = robbed
		out["reward"] = robbed + int64(comboCash)
		out["cash"] = p.account.Cash
		out["wanted"] = prof.Wanted
		push["ko"] = true
		push["robbed"] = robbed
		push["injuredUntil"] = targetProf.InjuredUntil
		stSaveLocked()
		h.markDirtyLocked()
	}
	return okReply(msg.Action, out),
		[]outMsg{{to: []*player{target}, payload: eventMsg(push)}}
}

// streetProDisconnectLocked: ngắt kết nối giữa trận NPC = bỏ chạy (không
// cướp thêm), xóa trạng thái PvP/đỡ của session. Điểm nối tùy chọn ở
// disconnect như các module Pro khác (xem INTEGRATION.md).
func (h *hub) streetProDisconnectLocked(p *player, now time.Time) {
	stMu.Lock()
	defer stMu.Unlock()
	delete(stFights, p.id)
	delete(stPvPHP, p.id)
	delete(stGuard, p.id)
}
