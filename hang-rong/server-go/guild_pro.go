package main

// guild_pro.go — BANG HỘI + CỜ BANG HIỂN THỊ (module MỚI, giai đoạn 1,
// 2026-12-13). Cùng server Go chung (WS social hiện có), KHÔNG sửa
// src/main.ts/index.html/social.go ở giai đoạn này; điểm nối dispatch 1
// chỗ tiền tố "gd" + presence/nhãn ghi ở docs/guild/INTEGRATION.md.
//
// Nền cũ GIỮ NGUYÊN, tái dùng dữ liệu (không tạo bang thứ hai):
//   - guild cũ (social.go): h.guilds[name]{Name,Color,Leader,Officers,
//     Members,Fund,CreatedDay,SoldProgress} + account.Guild vẫn là nguồn
//     sự thật cho TÊN bang/quỹ/thành viên cơ bản; guildCreate/Join/Leave/
//     Donate/Promote/List/Info/Chat cũ chạy tiếp không đổi.
//   - socGuildPro (social_pro.go): roles/warehouse/questDone cũ được
//     GƯƠNG 2 chiều với module này (gdSyncSocLocked đọc/ghi dưới socMu;
//     khóa lồng gdMu -> socMu, soc* không bao giờ gọi gd* nên không
//     khóa chéo; thực tế cả hai đều chạy dưới hub.mu).
//   - Module này giữ phần MỞ RỘNG trong store riêng GUILD_DATA_FILE
//     (mặc định ./hangrong-guild.json, atomic tmp+rename 0600): cờ bang,
//     EXP/cấp 1–200, chức vụ 5 bậc + quyền, đơn xin/mời, nhật ký quỹ/kho/
//     thành viên, nhiệm vụ ngày/tuần, trụ sở, phúc lợi, kỷ luật/cấm,
//     chiến bang/tranh khu vực, thông báo, idempotency txId.
//     Schema PostgreSQL tương lai: docs/guild/schema.sql (giao .sql,
//     hiện chạy Go + JSON — không tuyên bố Postgres).
//
// Đồng bộ: mọi action gd* ghi đều (1) sửa h.guilds/account.Guild như
// hệ cũ, (2) gdSaveLocked store riêng, (3) h.markDirtyLocked() để
// snapshot chính (account+guild cũ) cũng bền, (4) push gdPresence cho
// MỌI người online khi cờ/bang/chức đổi để nhãn trên đầu + cờ sau lưng
// người khác cập nhật realtime không chờ snapshot kế tiếp.
// Presence snapshot khi tích hợp: playerJSON thêm guildSummary (xem
// gdPresenceSummaryLocked) — client guild-core.js/guild-flag.ts đọc cả
// snapshot lẫn push gdPresence, khóa vẽ lại theo flagRev.
//
// Chống gian lận: server quyết mọi số (quỹ/EXP/thưởng/kho/chiến thắng);
// action tiền/kho/chiến BẮT BUỘC txId (idempotency, gửi lại trả
// duplicate:true không trừ/ cộng lần hai); rút quỹ có trần theo chức/
// ngày; kho rút có trần lượng/ngày theo chức; điểm chiến bang qua
// gdWarScore bị kẹp 1–10 + cooldown 60s/người + phải đứng đúng khu
// (p.area) — đường điểm thật từ battle/PvP/boss gọi gdWarScoreLocked
// nội bộ khi tích hợp, client tự khai điểm không qua được các kẹp trên.

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"math"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ---------- Catalog cờ / chức vụ / khu vực / nhiệm vụ ----------

// gdFlag: cờ bang tùy chỉnh. Mọi mã phải nằm trong catalog dưới đây
// (server validate, client sửa mã lạ bị từ chối bad_flag).
type gdFlag struct {
	Color    string `json:"color"`    // màu nền chính #rrggbb (catalog)
	Color2   string `json:"color2"`   // màu phụ (sọc/viền trong)
	Emblem   string `json:"emblem"`   // mã huy hiệu biểu tượng
	Border   string `json:"border"`   // mã viền (mở theo cấp bang)
	Pattern  string `json:"pattern"`  // mã họa tiết nền
	ShowBack bool   `json:"showBack"` // hiện cờ 3D sau lưng thành viên
}

var gdFlagColors = map[string]bool{
	"#c62828": true, "#ad1457": true, "#6a1b9a": true, "#283593": true,
	"#1565c0": true, "#00838f": true, "#2e7d32": true, "#558b2f": true,
	"#f9a825": true, "#ef6c00": true, "#4e342e": true, "#37474f": true,
	"#880e4f": true, "#1a237e": true, "#004d40": true, "#33691e": true,
	"#ff8f00": true, "#bf360c": true, "#263238": true, "#f5f5f5": true,
}

// Huy hiệu: mã -> biểu tượng vẽ trên cờ/nhãn (khớp guild-core.js +
// guild-flag.ts, sửa ở đây phải sửa cả hai file client).
var gdEmblems = map[string]string{
	"lantern": "🏮", "dragon": "🐉", "tiger": "🐯", "eagle": "🦅",
	"lotus": "🪷", "sword": "⚔️", "shield": "🛡️", "coin": "🪙",
	"star": "⭐", "moon": "🌙", "sun": "☀️", "wave": "🌊",
	"mountain": "⛰️", "phoenix": "🔥", "crown": "👑", "gem": "💎",
	"cart": "🛒", "tea": "🍵", "flower": "🌸", "bamboo": "🎋",
}

// Viền cờ mở theo cấp bang: mã -> cấp yêu cầu.
var gdBorders = map[string]int{
	"none": 1, "thin": 1, "double": 5, "gold": 10, "flame": 20,
	"dragon": 35, "royal": 50, "celestial": 80, "legend": 120,
	"mythic": 170,
}

var gdPatterns = map[string]int{ // mã -> cấp yêu cầu
	"plain": 1, "stripe": 1, "diagonal": 5, "sunburst": 10,
	"waves": 20, "clouds": 35, "scales": 50, "stars": 80,
}

// Chức vụ 5 bậc (user chốt): bang chủ/phó/trưởng lão/tinh anh/thành viên.
// Ánh xạ socGuildPro cũ: leader->leader, vice->vice, elder/treasurer/
// recruiter->elder, member->member; officer cũ (guild.Officers)->elder.
var gdRoleRank = map[string]int{
	"leader": 5, "vice": 4, "elder": 3, "elite": 2, "member": 1,
}

var gdRoleLabel = map[string]string{
	"leader": "👑 Bang chủ", "vice": "⭐ Phó bang",
	"elder": "🏮 Trưởng lão", "elite": "⚔️ Tinh anh",
	"member": "🧺 Thành viên",
}

// Quyền theo chức (leader có mọi quyền). Kiểm qua gdCan().
var gdPerms = map[string]map[string]bool{
	"vice": {
		"invite": true, "approve": true, "kick": true, "role": true,
		"flag": true, "notice": true, "settings": true,
		"fundWithdraw": true, "warehouseWithdraw": true,
		"warDeclare": true, "discipline": true, "hq": true,
	},
	"elder": {
		"invite": true, "approve": true, "kick": true,
		"warehouseWithdraw": true, "discipline": true, "notice": true,
	},
	"elite":  {"warehouseWithdraw": true},
	"member": {},
}

// Khu vực tranh đoạt (khớp area/district hiện có).
var gdAreas = map[string]string{
	"street": "🏘️ Khu phố chính", "pho-co": "🏮 Phố Cổ",
	"cho-ben-thanh": "🛍️ Chợ Bến Thành", "ben-song": "⛵ Bến Sông",
	"pho-am-thuc": "🍜 Phố Ẩm Thực", "khu-chung-cu": "🏢 Khu Chung Cư",
	"lang-que": "🌾 Làng Quê", "pho-di-bo": "🚶 Phố Đi Bộ",
	"khu-cong-nhan": "🏭 Khu Công Nhân", "san-ga": "🚉 Sân Ga",
	"bien-du-lich": "🏖️ Biển Du Lịch", "market": "🧺 Chợ đầu mối",
}

type gdQuestDef struct {
	ID, Name, Kind, Period string // Period: day|week
	Target                 int64
	RewardCash             int64 // trả TỪ QUỸ bang (không in tiền)
	RewardEXP              int64 // EXP bang khi thành viên nhận
}

var gdQuestDefs = []gdQuestDef{
	{"d-donate", "Góp quỹ bang hôm nay", "donate", "day", 500000, 30000, 30},
	{"d-warehouse", "Gửi kho bang 50 món", "warehouse", "day", 50, 20000, 20},
	{"d-chat", "Trò chuyện bang 30 lượt", "chat", "day", 30, 10000, 10},
	{"d-sell", "Cả bang bán 200 món", "sell", "day", 200, 50000, 50},
	{"d-battle", "Thắng 10 trận PvP/đường phố", "battleWin", "day", 10, 40000, 40},
	{"d-boss", "Hạ 3 boss", "boss", "day", 3, 60000, 60},
	{"w-donate", "Góp quỹ tuần 5 triệu", "donate", "week", 5000000, 200000, 300},
	{"w-sell", "Cả bang bán 1.500 món/tuần", "sell", "week", 1500, 300000, 400},
	{"w-war", "Ghi 200 điểm chiến bang/tuần", "war", "week", 200, 250000, 350},
	{"w-warehouse", "Gửi kho 500 món/tuần", "warehouse", "week", 500, 150000, 250},
}

func gdQuestByID(id string) *gdQuestDef {
	for i := range gdQuestDefs {
		if gdQuestDefs[i].ID == id {
			return &gdQuestDefs[i]
		}
	}
	return nil
}

// Trụ sở/nhà bang 0..20: tên + lợi ích (sức chứa thành viên/kho,
// phúc lợi cộng thêm). Nâng cấp trả từ quỹ, cần cấp bang tương ứng.
var gdHQNames = []string{
	"Góc chợ tạm", "Sạp bang nhỏ", "Gian hàng bang", "Nhà kho phố",
	"Trụ sở hẻm", "Hội quán nhỏ", "Hội quán Chợ Lớn", "Nhà bang 2 tầng",
	"Đình bang", "Tổng đà khu phố", "Tổng đà Chợ Lớn", "Lầu bang",
	"Cung hội quán", "Điện bang", "Tháp bang", "Thành bang nhỏ",
	"Thành bang Chợ Lớn", "Hoàng thành hội buôn", "Thiên điện bang",
	"Long điện Chợ Lớn", "👑 Cung điện Ông Chủ Chợ Lớn",
}

const (
	gdMaxLevel        = 200
	gdFlagEditCost    = 20000 // từ quỹ, chống spam đổi cờ
	gdRenameCost      = 1000000
	gdTerritoryCost   = 100000 // chiếm khu trống, từ quỹ
	gdWarDuration     = 30 * time.Minute
	gdWarAcceptTTL    = 24 * time.Hour
	gdInviteTTL       = 3 * 24 * time.Hour
	gdApplyTTL        = 7 * 24 * time.Hour
	gdKickBan         = 24 * time.Hour
	gdChatKeep        = 100
	gdLogKeep         = 300
	gdNotifyKeep      = 50
	gdTxKeep          = 5000
	gdDonateMin       = 1000
	gdDonateMax       = 100000000
	gdWarehouseQtyMax = 500
)

// gdExpNeed: EXP cần để TỪ cấp `level` lên cấp kế (1..199).
func gdExpNeed(level int) int64 {
	if level >= gdMaxLevel {
		return 0
	}
	if level < 1 {
		level = 1
	}
	return int64(math.Round(150 * math.Pow(float64(level), 1.4)))
}

// gdExpTotalForLevel: tổng EXP tích lũy để ĐẠT cấp `level`.
func gdExpTotalForLevel(level int) int64 {
	var total int64
	for l := 1; l < level && l < gdMaxLevel; l++ {
		total += gdExpNeed(l)
	}
	return total
}

func gdLevelForEXP(exp int64) int {
	level := 1
	for level < gdMaxLevel && exp >= gdExpTotalForLevel(level+1) {
		level++
	}
	return level
}

// Hạng bang theo cấp: màu tên bang trên nhãn/chat/xếp hạng.
func gdTier(level int) (name, color string) {
	switch {
	case level >= 170:
		return "Huyền thoại", "#ffd700"
	case level >= 120:
		return "Đỏ", "#ff5252"
	case level >= 80:
		return "Vàng", "#ffb300"
	case level >= 50:
		return "Tím", "#ba68c8"
	case level >= 25:
		return "Xanh dương", "#42a5f5"
	case level >= 10:
		return "Xanh lá", "#66bb6a"
	default:
		return "Thường", "#eceff1"
	}
}

func gdMemberCap(level, hq int) int {
	capN := 30 + level/2 + hq*5
	if capN > 200 {
		capN = 200
	}
	return capN
}

func gdWarehouseCap(level, hq int) int {
	return 1000 + level*10 + hq*500
}

func gdHQCost(hq int) int64 { // chi phí nâng TỪ hq lên hq+1
	return int64(200000) * int64(hq+1) * int64(hq+1)
}

func gdHQNeedLevel(hq int) int { return 1 + hq*5 } // cấp bang cần để nâng từ hq

// Phúc lợi ngày theo cấp + chức (trả từ quỹ). Tuần = ngày × 5.
func gdWelfareDaily(level int, role string) int64 {
	base := int64(5000 + level*500)
	mul := map[string]float64{
		"leader": 2, "vice": 1.6, "elder": 1.4, "elite": 1.2, "member": 1,
	}[role]
	if mul == 0 {
		mul = 1
	}
	return int64(float64(base) * mul)
}

// Trần rút quỹ/ngày theo chức (leader không trần ngày nhưng ≤80% quỹ/lần).
func gdWithdrawDailyCap(level int, role string) int64 {
	switch role {
	case "leader":
		return math.MaxInt64
	case "vice":
		return int64(1000000 + level*50000)
	default:
		return 0
	}
}

// Trần rút kho (số món/ngày) theo chức.
func gdWarehouseDailyCap(role string) int {
	switch role {
	case "leader", "vice", "elder":
		return 500
	case "elite":
		return 100
	default:
		return 20
	}
}

func gdDefaultFlag(color string) gdFlag {
	c := strings.ToLower(strings.TrimSpace(color))
	if !gdFlagColors[c] {
		c = "#c62828"
	}
	return gdFlag{Color: c, Color2: "#f9a825", Emblem: "lantern",
		Border: "thin", Pattern: "stripe", ShowBack: true}
}

func gdValidFlag(f gdFlag, level int) string {
	if !gdFlagColors[strings.ToLower(f.Color)] ||
		!gdFlagColors[strings.ToLower(f.Color2)] {
		return "bad_flag_color"
	}
	if _, ok := gdEmblems[f.Emblem]; !ok {
		return "bad_flag_emblem"
	}
	if need, ok := gdBorders[f.Border]; !ok || level < need {
		return "flag_border_locked"
	}
	if need, ok := gdPatterns[f.Pattern]; !ok || level < need {
		return "flag_pattern_locked"
	}
	return ""
}

// ---------- Dữ liệu bền mở rộng ----------

type gdMember struct {
	Name           string            `json:"name"`
	Role           string            `json:"role"`
	JoinedAt       int64             `json:"joinedAt"`
	Contribution   int64             `json:"contribution"` // tổng đóng góp quỹ trọn đời
	ContribWeek    int64             `json:"contribWeek"`
	ContribWeekKey string            `json:"contribWeekKey"`
	Points         int               `json:"points"`  // điểm cống hiến (nhiệm vụ/chiến)
	Claimed        map[string]string `json:"claimed"` // questID -> periodKey đã nhận
	WelfareDay     string            `json:"welfareDay"`
	WelfareWeek    string            `json:"welfareWeek"`
	WithdrawDay    string            `json:"withdrawDay"`
	Withdrawn      int64             `json:"withdrawn"`
	WhDay          string            `json:"whDay"`
	WhQty          int               `json:"whQty"`
	MutedUntil     int64             `json:"mutedUntil"`
	Warns          int               `json:"warns"`
	WarScoreAt     int64             `json:"warScoreAt"` // cooldown điểm chiến
}

type gdApplication struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Text   string `json:"text"`
	TS     int64  `json:"ts"`
	Status string `json:"status"` // pending|approved|rejected|expired
}

type gdInvite struct {
	ID      string `json:"id"`
	From    string `json:"from"`
	To      string `json:"to"`
	TS      int64  `json:"ts"`
	Expires int64  `json:"expires"`
	Status  string `json:"status"` // pending|accepted|declined|expired
}

type gdLog struct {
	ID     string `json:"id"`
	TS     int64  `json:"ts"`
	Kind   string `json:"kind"` // fund|warehouse|member|war|flag|hq|quest|welfare|discipline
	Actor  string `json:"actor"`
	Target string `json:"target,omitempty"`
	Amount int64  `json:"amount,omitempty"`
	ItemID string `json:"itemId,omitempty"`
	Qty    int    `json:"qty,omitempty"`
	Text   string `json:"text"`
}

type gdChatMsg struct {
	ID   string `json:"id"`
	From string `json:"from"`
	Role string `json:"role"`
	Text string `json:"text"`
	TS   int64  `json:"ts"`
}

type gdQuestState struct {
	Period   string `json:"period"` // 2006-01-02 hoặc 2006-Www
	Progress int64  `json:"progress"`
}

type gdGuildExt struct {
	Name      string                   `json:"name"`
	Desc      string                   `json:"desc"`
	Notice    string                   `json:"notice"`
	Flag      gdFlag                   `json:"flag"`
	FlagRev   int64                    `json:"flagRev"`
	EXP       int64                    `json:"exp"`
	Members   map[string]*gdMember     `json:"members"`
	Apps      []*gdApplication         `json:"apps"`
	Invites   []*gdInvite              `json:"invites"`
	Warehouse map[string]int           `json:"warehouse"`
	Logs      []*gdLog                 `json:"logs"`
	Chat      []*gdChatMsg             `json:"chat"`
	Quests    map[string]*gdQuestState `json:"quests"`
	HQLevel   int                      `json:"hqLevel"`
	JoinMode  string                   `json:"joinMode"` // open|apply|invite
	MinLevel  int                      `json:"minLevel"`
	Bans      map[string]int64         `json:"bans"` // name -> until ms
	Wins      int                      `json:"wins"`
	Losses    int                      `json:"losses"`
	Draws     int                      `json:"draws"`
	WarPoints int                      `json:"warPoints"`
	CreatedAt int64                    `json:"createdAt"`
}

type gdWar struct {
	ID         string         `json:"id"`
	Attacker   string         `json:"attacker"`
	Defender   string         `json:"defender"`
	Area       string         `json:"area"`
	State      string         `json:"state"` // pending|active|done|declined|expired|cancelled
	Stake      int64          `json:"stake"` // mỗi bên; quỹ đã trừ khi thách/chấp nhận
	ScoreA     int            `json:"scoreA"`
	ScoreD     int            `json:"scoreD"`
	Parts      map[string]int `json:"parts"` // name -> điểm cá nhân
	CreatedAt  int64          `json:"createdAt"`
	EndsAt     int64          `json:"endsAt"`
	Winner     string         `json:"winner,omitempty"`
	RewardPaid bool           `json:"rewardPaid"`
}

type gdTerritory struct {
	Area         string         `json:"area"`
	Owner        string         `json:"owner"`
	Since        int64          `json:"since"`
	DefenseUntil int64          `json:"defenseUntil"` // không thách tranh khu trước mốc này
	Points       map[string]int `json:"points"`       // guild -> điểm tích lũy khu
}

type gdNotify struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"`
	Text  string `json:"text"`
	From  string `json:"from"`
	Guild string `json:"guild"`
	TS    int64  `json:"ts"`
	Read  bool   `json:"read"`
}

type gdStore struct {
	Guilds      map[string]*gdGuildExt  `json:"guilds"`
	Wars        map[string]*gdWar       `json:"wars"`
	Territories map[string]*gdTerritory `json:"territories"`
	Notifies    map[string][]*gdNotify  `json:"notifies"`
	TxIDs       map[string]string       `json:"txIds"` // name|txId -> action
	TxOrder     []string                `json:"txOrder"`
	Audit       []string                `json:"audit"`
}

var (
	gdMu   sync.Mutex
	gdData *gdStore
	gdFile string
)

func gdLoadLocked() *gdStore {
	if gdData != nil {
		return gdData
	}
	gdFile = os.Getenv("GUILD_DATA_FILE")
	if gdFile == "" {
		gdFile = "./hangrong-guild.json"
	}
	gdData = &gdStore{
		Guilds: map[string]*gdGuildExt{}, Wars: map[string]*gdWar{},
		Territories: map[string]*gdTerritory{},
		Notifies:    map[string][]*gdNotify{}, TxIDs: map[string]string{},
	}
	if raw, err := os.ReadFile(gdFile); err == nil {
		_ = json.Unmarshal(raw, gdData)
	}
	if gdData.Guilds == nil {
		gdData.Guilds = map[string]*gdGuildExt{}
	}
	if gdData.Wars == nil {
		gdData.Wars = map[string]*gdWar{}
	}
	if gdData.Territories == nil {
		gdData.Territories = map[string]*gdTerritory{}
	}
	if gdData.Notifies == nil {
		gdData.Notifies = map[string][]*gdNotify{}
	}
	if gdData.TxIDs == nil {
		gdData.TxIDs = map[string]string{}
	}
	return gdData
}

func gdSaveLocked() {
	if gdData == nil {
		return
	}
	if len(gdData.Audit) > 500 {
		gdData.Audit = gdData.Audit[len(gdData.Audit)-500:]
	}
	raw, err := json.MarshalIndent(gdData, "", " ")
	if err != nil {
		return
	}
	tmp := gdFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, gdFile)
	}
}

func gdResetForTest() {
	gdMu.Lock()
	defer gdMu.Unlock()
	gdData = nil
	gdFile = ""
}

func gdID(prefix string) string {
	var b [6]byte
	_, _ = rand.Read(b[:])
	return prefix + "-" + hex.EncodeToString(b[:])
}

func gdDayKey(now time.Time) string { return now.Format("2006-01-02") }
func gdWeekKey(now time.Time) string {
	y, w := now.ISOWeek()
	return strconv.Itoa(y) + "-W" + strconv.Itoa(w)
}
func gdPeriodKey(period string, now time.Time) string {
	if period == "week" {
		return gdWeekKey(now)
	}
	return gdDayKey(now)
}

// ---------- Đồng bộ với guild cũ + socGuildPro ----------

// gdEnsureExtLocked: lấy/tạo phần mở rộng cho 1 guild cũ, đồng bộ
// thành viên/chức từ hệ cũ vào (guildCreate/Join/Leave/Promote cũ vẫn
// dùng được, lần gd* kế tiếp tự hấp thụ thay đổi). EXP khởi tạo từ cấp
// quỹ cũ để bang cũ không tụt cấp khi chuyển hệ.
func gdEnsureExtLocked(store *gdStore, g *guild, now time.Time) *gdGuildExt {
	ext := store.Guilds[g.Name]
	created := false
	if ext == nil {
		legacyLevel := g.level()
		if legacyLevel > gdMaxLevel {
			legacyLevel = gdMaxLevel
		}
		ext = &gdGuildExt{
			Name: g.Name, Flag: gdDefaultFlag(g.Color), FlagRev: 1,
			EXP:     gdExpTotalForLevel(legacyLevel),
			Members: map[string]*gdMember{}, Warehouse: map[string]int{},
			Quests: map[string]*gdQuestState{}, JoinMode: "apply",
			Bans: map[string]int64{}, CreatedAt: now.UnixMilli(),
		}
		store.Guilds[g.Name] = ext
		created = true
	}
	if ext.Members == nil {
		ext.Members = map[string]*gdMember{}
	}
	if ext.Warehouse == nil {
		ext.Warehouse = map[string]int{}
	}
	if ext.Quests == nil {
		ext.Quests = map[string]*gdQuestState{}
	}
	if ext.Bans == nil {
		ext.Bans = map[string]int64{}
	}
	if ext.JoinMode == "" {
		ext.JoinMode = "apply"
	}
	// Đường nhanh cho presence snapshot 10Hz: thành viên/leader/officer
	// đã khớp hệ cũ thì khỏi đồng bộ lại toàn bộ (join/leave/promote cũ
	// đều làm lệch một trong ba điều kiện dưới nên vẫn được hấp thụ).
	if !created && len(ext.Members) == len(g.Members) {
		leaderOK := ext.Members[g.Leader] != nil &&
			ext.Members[g.Leader].Role == "leader"
		officersOK := true
		for _, off := range g.Officers {
			if m := ext.Members[off]; m == nil ||
				gdRoleRank[m.Role] < gdRoleRank["elder"] {
				officersOK = false
				break
			}
		}
		membersOK := leaderOK && officersOK
		if membersOK {
			for _, name := range g.Members {
				if ext.Members[name] == nil {
					membersOK = false
					break
				}
			}
		}
		if membersOK {
			return ext
		}
	}
	// Thành viên cũ -> ext (thêm mới, không xóa đóng góp lịch sử của
	// người đã rời qua hệ cũ: chỉ gỡ khỏi Members khi gd* xử lý; ở đây
	// người không còn trong g.Members bị gỡ để 2 hệ khớp nhau).
	inLegacy := map[string]bool{}
	for _, name := range g.Members {
		inLegacy[name] = true
		m := ext.Members[name]
		if m == nil {
			m = &gdMember{Name: name, Role: "member",
				JoinedAt: now.UnixMilli(), Claimed: map[string]string{}}
			ext.Members[name] = m
		}
		if m.Claimed == nil {
			m.Claimed = map[string]string{}
		}
	}
	for name := range ext.Members {
		if !inLegacy[name] {
			delete(ext.Members, name)
		}
	}
	// Chức: leader cũ luôn là leader; officer cũ tối thiểu elder
	// (không hạ chức cao hơn đã bổ nhiệm qua gd*).
	for _, m := range ext.Members {
		if m.Role == "leader" && m.Name != g.Leader {
			m.Role = "vice"
		}
	}
	if lm := ext.Members[g.Leader]; lm != nil {
		lm.Role = "leader"
	}
	for _, off := range g.Officers {
		if m := ext.Members[off]; m != nil &&
			gdRoleRank[m.Role] < gdRoleRank["elder"] {
			m.Role = "elder"
		}
	}
	if created {
		// Hấp thụ kho/chức socGuildPro cũ (nếu có) ngay lần đầu, sau
		// khi thành viên đã đồng bộ để chức cũ áp đúng người.
		gdPullSocLocked(ext)
		if lm := ext.Members[g.Leader]; lm != nil {
			lm.Role = "leader"
		}
	}
	return ext
}

// gdSyncLegacyLocked: ghi ngược ext -> guild cũ + account.Guild của
// thành viên (hệ cũ/guildInfo/welfare/chat kênh guild thấy ngay).
func (h *hub) gdSyncLegacyLocked(g *guild, ext *gdGuildExt) {
	names := make([]string, 0, len(ext.Members))
	for name := range ext.Members {
		names = append(names, name)
	}
	sort.Slice(names, func(i, j int) bool {
		a, b := ext.Members[names[i]], ext.Members[names[j]]
		if gdRoleRank[a.Role] != gdRoleRank[b.Role] {
			return gdRoleRank[a.Role] > gdRoleRank[b.Role]
		}
		if a.JoinedAt != b.JoinedAt {
			return a.JoinedAt < b.JoinedAt
		}
		return names[i] < names[j]
	})
	g.Members = names
	g.Officers = []string{}
	for _, name := range names {
		m := ext.Members[name]
		if m.Role == "leader" {
			g.Leader = name
		}
		if m.Role == "vice" || m.Role == "elder" {
			g.Officers = append(g.Officers, name)
		}
		if acc, _ := h.accountByNameLocked(name); acc != nil {
			acc.Guild = g.Name
		}
	}
	g.Color = ext.Flag.Color
	gdPushSocLocked(ext)
}

// gdPullSocLocked: hấp thụ roles/warehouse socGuildPro cũ vào ext mới.
// Gọi dưới gdMu; lấy socMu bên trong (thứ tự khóa gdMu -> socMu).
func gdPullSocLocked(ext *gdGuildExt) {
	socMu.Lock()
	defer socMu.Unlock()
	st := socLoadLocked()
	gp := st.GuildPro[ext.Name]
	if gp == nil {
		return
	}
	for item, qty := range gp.Warehouse {
		if qty > 0 {
			ext.Warehouse[item] += qty
		}
	}
	// Roles cũ áp khi thành viên được đồng bộ ở gdEnsureExtLocked:
	// lưu tạm vào Bans? Không — áp trực tiếp nếu member đã có, còn
	// không ghi vào một map chờ qua Warehouse? Đơn giản: giữ nguyên
	// soc roles, gdPushSocLocked sẽ ghi đè theo ext sau đồng bộ đầu;
	// để không mất chức cũ, áp ở đây cho member sẵn có.
	for name, role := range gp.Roles {
		if m := ext.Members[name]; m != nil {
			switch role {
			case "vice":
				m.Role = "vice"
			case "elder", "treasurer", "recruiter":
				if gdRoleRank[m.Role] < gdRoleRank["elder"] {
					m.Role = "elder"
				}
			}
		}
	}
}

// gdPushSocLocked: gương roles/warehouse ext -> socGuildPro để
// socGuildPro/socGuildWarehouse/socGuildQuestClaim cũ không lệch dữ
// liệu (kho dùng chung một nguồn sự thật là ext.Warehouse; soc cũ rút/
// gửi kho sẽ được hấp thụ lại ở gdReconcileSocLocked trước mỗi gd*).
func gdPushSocLocked(ext *gdGuildExt) {
	socMu.Lock()
	defer socMu.Unlock()
	st := socLoadLocked()
	gp := socGuildProOf(st, ext.Name)
	gp.Warehouse = map[string]int{}
	for item, qty := range ext.Warehouse {
		if qty > 0 {
			gp.Warehouse[item] = qty
		}
	}
	gp.Roles = map[string]string{}
	for name, m := range ext.Members {
		if m.Role != "member" && m.Role != "leader" {
			role := m.Role
			if role == "elite" {
				role = "recruiter" // soc cũ không có elite
			}
			gp.Roles[name] = role
		}
	}
	socSaveLocked()
}

// gdReconcileSocLocked: nếu socGuildWarehouse cũ đã sửa kho (gửi/rút
// qua soc*), chênh lệch so với ext được hấp thụ vào ext trước khi gd*
// xử lý, để không nhân đôi/mất đồ. So sánh theo tổng từng món: soc là
// bản gương sau lần gd* cuối; mọi thay đổi soc-only đều là giao dịch
// thật đã trừ/cộng inventory người chơi nên nhận nguyên trạng soc.
func gdReconcileSocLocked(ext *gdGuildExt) {
	socMu.Lock()
	defer socMu.Unlock()
	st := socLoadLocked()
	gp := st.GuildPro[ext.Name]
	if gp == nil {
		return
	}
	same := len(gp.Warehouse) == len(ext.Warehouse)
	if same {
		for item, qty := range gp.Warehouse {
			if ext.Warehouse[item] != qty {
				same = false
				break
			}
		}
	}
	if same {
		return
	}
	ext.Warehouse = map[string]int{}
	for item, qty := range gp.Warehouse {
		if qty > 0 {
			ext.Warehouse[item] = qty
		}
	}
}

func gdLevelOf(ext *gdGuildExt) int { return gdLevelForEXP(ext.EXP) }

func gdCan(m *gdMember, perm string) bool {
	if m == nil {
		return false
	}
	if m.Role == "leader" {
		return true
	}
	return gdPerms[m.Role][perm]
}

func gdLogLocked(ext *gdGuildExt, now time.Time, kind, actor, target string,
	amount int64, itemID string, qty int, text string) {
	ext.Logs = append([]*gdLog{{
		ID: gdID("log"), TS: now.UnixMilli(), Kind: kind, Actor: actor,
		Target: target, Amount: amount, ItemID: itemID, Qty: qty, Text: text,
	}}, ext.Logs...)
	if len(ext.Logs) > gdLogKeep {
		ext.Logs = ext.Logs[:gdLogKeep]
	}
}

func gdNotifyLocked(store *gdStore, to, kind, from, guildName, text string,
	now time.Time) {
	if to == "" {
		return
	}
	list := append([]*gdNotify{{
		ID: gdID("nt"), Kind: kind, Text: text, From: from,
		Guild: guildName, TS: now.UnixMilli(),
	}}, store.Notifies[to]...)
	if len(list) > gdNotifyKeep {
		list = list[:gdNotifyKeep]
	}
	store.Notifies[to] = list
}

// gdAddEXPLocked cộng EXP bang, trả cấp mới nếu lên cấp (0 nếu không).
func gdAddEXPLocked(ext *gdGuildExt, exp int64) int {
	if exp <= 0 {
		return 0
	}
	before := gdLevelOf(ext)
	ext.EXP += exp
	after := gdLevelOf(ext)
	if after > before {
		ext.FlagRev++ // viền/họa tiết mở khóa + màu tên đổi: vẽ lại nhãn
		return after
	}
	return 0
}

// gdQuestProgressLocked: tiến độ nhiệm vụ bang theo loại hành động.
// Điểm nối tích hợp: bán hàng/PvP/boss gọi hàm này (dưới hub.mu) —
// xem docs/guild/INTEGRATION.md. Tự lấy gdMu.
func (h *hub) gdQuestProgressLocked(guildName, kind string, n int64, now time.Time) {
	if guildName == "" || n <= 0 {
		return
	}
	gdMu.Lock()
	defer gdMu.Unlock()
	store := gdLoadLocked()
	g := h.guilds[guildName]
	if g == nil {
		return
	}
	ext := gdEnsureExtLocked(store, g, now)
	gdQuestProgressInner(ext, kind, n, now)
	gdSaveLocked()
}

func gdQuestProgressInner(ext *gdGuildExt, kind string, n int64, now time.Time) {
	for _, def := range gdQuestDefs {
		if def.Kind != kind {
			continue
		}
		period := gdPeriodKey(def.Period, now)
		st := ext.Quests[def.ID]
		if st == nil || st.Period != period {
			st = &gdQuestState{Period: period}
			ext.Quests[def.ID] = st
		}
		st.Progress += n
		if st.Progress > def.Target*3 {
			st.Progress = def.Target * 3
		}
	}
}

// ---------- View / presence summary ----------

// gdSummaryMap: tóm tắt bang cho presence/nhãn/chat/xếp hạng/hồ sơ.
// Nhỏ gọn để nằm trong snapshot 10Hz; flagRev để client bỏ qua vẽ lại.
func gdSummaryMap(g *guild, ext *gdGuildExt, role string) map[string]any {
	level := gdLevelOf(ext)
	tierName, tierColor := gdTier(level)
	return map[string]any{
		"name": g.Name, "level": level, "role": role,
		"roleLabel": gdRoleLabel[role],
		"tier":      tierName, "nameColor": tierColor,
		"flag": ext.Flag, "flagRev": ext.FlagRev,
		"emblemIcon": gdEmblems[ext.Flag.Emblem],
		"members":    len(ext.Members), "hqLevel": ext.HQLevel,
		"welfarePct": g.welfarePct(),
	}
}

// gdPresenceSummaryLocked: điểm nối presence snapshot (playerJSON thêm
// trường guildSummary). Tự lấy gdMu — gọi dưới hub.mu khi tích hợp.
// Trả nil nếu người chơi không có bang (omitempty -> không tốn băng thông).
func (h *hub) gdPresenceSummaryLocked(acc *account) map[string]any {
	if acc == nil || acc.Guild == "" {
		return nil
	}
	gdMu.Lock()
	defer gdMu.Unlock()
	g := h.guilds[acc.Guild]
	if g == nil {
		return nil
	}
	store := gdLoadLocked()
	ext := gdEnsureExtLocked(store, g, time.Now())
	role := "member"
	if m := ext.Members[acc.Name]; m != nil {
		role = m.Role
	}
	return gdSummaryMap(g, ext, role)
}

// gdSummaryForNameInner: caller đã giữ gdMu (và hub.mu).
func (h *hub) gdSummaryForNameInner(name string, now time.Time) map[string]any {
	acc, _ := h.accountByNameLocked(name)
	if acc == nil || acc.Guild == "" {
		return nil
	}
	g := h.guilds[acc.Guild]
	if g == nil {
		return nil
	}
	store := gdLoadLocked()
	ext := gdEnsureExtLocked(store, g, now)
	role := "member"
	if m := ext.Members[name]; m != nil {
		role = m.Role
	}
	return gdSummaryMap(g, ext, role)
}

func (h *hub) gdMemberViewLocked(m *gdMember, now time.Time) map[string]any {
	online, area := false, ""
	level := 0
	if acc, _ := h.accountByNameLocked(m.Name); acc != nil {
		online, area = h.onlineInfoLocked(acc)
		level = clampLevel(acc.Level)
	}
	week := m.ContribWeek
	if m.ContribWeekKey != gdWeekKey(now) {
		week = 0
	}
	return map[string]any{
		"name": m.Name, "role": m.Role, "roleLabel": gdRoleLabel[m.Role],
		"online": online, "area": area, "level": level,
		"joinedAt": m.JoinedAt, "contribution": m.Contribution,
		"contribWeek": week, "points": m.Points, "warns": m.Warns,
		"mutedUntil": m.MutedUntil,
	}
}

func gdQuestViews(ext *gdGuildExt, me *gdMember, now time.Time) []map[string]any {
	out := []map[string]any{}
	for _, def := range gdQuestDefs {
		period := gdPeriodKey(def.Period, now)
		progress := int64(0)
		if st := ext.Quests[def.ID]; st != nil && st.Period == period {
			progress = st.Progress
		}
		claimed := me != nil && me.Claimed[def.ID] == period
		out = append(out, map[string]any{
			"id": def.ID, "name": def.Name, "kind": def.Kind,
			"period": def.Period, "progress": progress, "target": def.Target,
			"rewardCash": def.RewardCash, "rewardExp": def.RewardEXP,
			"claimed": claimed, "claimable": progress >= def.Target && !claimed,
		})
	}
	return out
}

// gdGuildViewLocked: hồ sơ bang. full=true cho thành viên (thêm thành
// viên/nhiệm vụ/kho/trụ sở/phúc lợi/quyền của tôi); quản trị thấy thêm
// đơn xin/mời/nhật ký. full=false là hồ sơ công khai (bảng tương tác,
// xếp hạng, gian hàng/hàng xóm).
func (h *hub) gdGuildViewLocked(store *gdStore, g *guild, ext *gdGuildExt,
	viewer string, full bool, now time.Time) map[string]any {
	level := gdLevelOf(ext)
	tierName, tierColor := gdTier(level)
	me := ext.Members[viewer]
	view := map[string]any{
		"name": g.Name, "desc": ext.Desc, "notice": ext.Notice,
		"leader": g.Leader, "level": level, "exp": ext.EXP,
		"expNeed":    gdExpNeed(level),
		"expInLevel": ext.EXP - gdExpTotalForLevel(level),
		"tier":       tierName, "nameColor": tierColor,
		"flag": ext.Flag, "flagRev": ext.FlagRev,
		"emblemIcon": gdEmblems[ext.Flag.Emblem],
		"fund":       g.Fund, "members": len(ext.Members),
		"memberCap":  gdMemberCap(level, ext.HQLevel),
		"welfarePct": g.welfarePct(), "createdDay": g.CreatedDay,
		"joinMode": ext.JoinMode, "minLevel": ext.MinLevel,
		"hqLevel": ext.HQLevel, "hqName": gdHQNames[ext.HQLevel],
		"wins": ext.Wins, "losses": ext.Losses, "draws": ext.Draws,
		"warPoints": ext.WarPoints,
		"summary": gdSummaryMap(g, ext, func() string {
			if me != nil {
				return me.Role
			}
			return ""
		}()),
	}
	// Khu vực đang giữ.
	owned := []string{}
	for area, terr := range store.Territories {
		if terr.Owner == g.Name {
			owned = append(owned, area)
		}
	}
	sort.Strings(owned)
	view["territories"] = owned
	if !full {
		return view
	}
	members := []map[string]any{}
	for _, m := range ext.Members {
		members = append(members, h.gdMemberViewLocked(m, now))
	}
	sort.Slice(members, func(i, j int) bool {
		ri := gdRoleRank[members[i]["role"].(string)]
		rj := gdRoleRank[members[j]["role"].(string)]
		if ri != rj {
			return ri > rj
		}
		return members[i]["contribution"].(int64) >
			members[j]["contribution"].(int64)
	})
	view["membersList"] = members
	view["quests"] = gdQuestViews(ext, me, now)
	view["warehouse"] = ext.Warehouse
	whTotal := 0
	for _, qty := range ext.Warehouse {
		whTotal += qty
	}
	view["warehouseTotal"] = whTotal
	view["warehouseCap"] = gdWarehouseCap(level, ext.HQLevel)
	view["hqCost"] = gdHQCost(ext.HQLevel)
	view["hqNeedLevel"] = gdHQNeedLevel(ext.HQLevel)
	if me != nil {
		perms := []string{}
		for _, perm := range []string{"invite", "approve", "kick", "role",
			"flag", "notice", "settings", "fundWithdraw",
			"warehouseWithdraw", "warDeclare", "discipline", "hq"} {
			if gdCan(me, perm) {
				perms = append(perms, perm)
			}
		}
		view["myRole"] = me.Role
		view["myRoleLabel"] = gdRoleLabel[me.Role]
		view["myPerms"] = perms
		view["myContribution"] = me.Contribution
		view["myPoints"] = me.Points
		view["welfareDaily"] = gdWelfareDaily(level, me.Role)
		view["welfareDailyClaimed"] = me.WelfareDay == gdDayKey(now)
		view["welfareWeekly"] = gdWelfareDaily(level, me.Role) * 5
		view["welfareWeeklyClaimed"] = me.WelfareWeek == gdWeekKey(now)
		view["withdrawDailyCap"] = gdWithdrawDailyCap(level, me.Role)
		view["warehouseDailyCap"] = gdWarehouseDailyCap(me.Role)
	}
	if gdCan(me, "approve") {
		apps := []map[string]any{}
		for _, app := range ext.Apps {
			if app.Status == "pending" {
				apps = append(apps, map[string]any{
					"id": app.ID, "name": app.Name, "text": app.Text, "ts": app.TS})
			}
		}
		view["applications"] = apps
	}
	if gdCan(me, "invite") {
		invites := []map[string]any{}
		for _, inv := range ext.Invites {
			if inv.Status == "pending" {
				invites = append(invites, map[string]any{
					"id": inv.ID, "from": inv.From, "to": inv.To,
					"ts": inv.TS, "expires": inv.Expires})
			}
		}
		view["invites"] = invites
	}
	if me != nil {
		logs := []map[string]any{}
		for _, entry := range ext.Logs {
			logs = append(logs, map[string]any{
				"id": entry.ID, "ts": entry.TS, "kind": entry.Kind,
				"actor": entry.Actor, "target": entry.Target,
				"amount": entry.Amount, "itemId": entry.ItemID,
				"qty": entry.Qty, "text": entry.Text})
			if len(logs) >= 50 {
				break
			}
		}
		view["logs"] = logs
	}
	return view
}

// ---------- Push realtime ----------

func (h *hub) gdAllOnlineLocked() []*player {
	var out []*player
	for _, pl := range h.players {
		if pl.hello && pl.account != nil {
			out = append(out, pl)
		}
	}
	return out
}

func (h *hub) gdOnlineOfLocked(names ...string) []*player {
	want := map[string]bool{}
	for _, n := range names {
		want[n] = true
	}
	var out []*player
	for _, pl := range h.players {
		if pl.hello && pl.account != nil && want[pl.account.Name] {
			out = append(out, pl)
		}
	}
	return out
}

// gdPresencePushLocked: báo mọi người online tóm tắt bang mới của 1
// người (đổi bang/cờ/chức/cấp) để nhãn + cờ sau lưng cập nhật ngay.
func (h *hub) gdPresencePushLocked(name string, now time.Time) []outMsg {
	summary := h.gdSummaryForNameInner(name, now)
	to := h.gdAllOnlineLocked()
	if len(to) == 0 {
		return nil
	}
	return []outMsg{{to: to, payload: eventMsg(map[string]any{
		"event": "gdPresence", "name": name, "guildSummary": summary,
	})}}
}

// gdGuildPushLocked: push 1 sự kiện cho thành viên online của bang.
func (h *hub) gdGuildPushLocked(ext *gdGuildExt, fields map[string]any) []outMsg {
	names := make([]string, 0, len(ext.Members))
	for name := range ext.Members {
		names = append(names, name)
	}
	to := h.gdOnlineOfLocked(names...)
	if len(to) == 0 {
		return nil
	}
	fields["guild"] = ext.Name
	return []outMsg{{to: to, payload: eventMsg(fields)}}
}

func (h *hub) gdNotifyPushLocked(name, kind, from, guildName, text string) []outMsg {
	to := h.gdOnlineOfLocked(name)
	if len(to) == 0 {
		return nil
	}
	return []outMsg{{to: to, payload: eventMsg(map[string]any{
		"event": "gdNotify", "kind": kind, "from": from,
		"guild": guildName, "text": text,
	})}}
}

// ---------- Input (payload thắng trường phẳng cùng tên) ----------

type gdPayload struct {
	Name     *string  `json:"name"`
	Target   *string  `json:"target"`
	Text     *string  `json:"text"`
	Desc     *string  `json:"desc"`
	Notice   *string  `json:"notice"`
	Role     *string  `json:"role"`
	Kind     *string  `json:"kind"`
	Area     *string  `json:"area"`
	ID       *string  `json:"id"`
	WarID    *string  `json:"warId"`
	QuestID  *string  `json:"questId"`
	ItemID   *string  `json:"itemId"`
	TxID     *string  `json:"txId"`
	Reason   *string  `json:"reason"`
	Confirm  *string  `json:"confirm"`
	JoinMode *string  `json:"joinMode"`
	Sort     *string  `json:"sort"`
	Q        *string  `json:"q"`
	Amount   *float64 `json:"amount"`
	Stake    *float64 `json:"stake"`
	Qty      *int     `json:"qty"`
	Points   *int     `json:"points"`
	MinLevel *int     `json:"minLevel"`
	Limit    *int     `json:"limit"`
	Accept   *bool    `json:"accept"`
	Flag     *gdFlag  `json:"flag"`
}

type gdInput struct {
	Name, Target, Text, Desc, Notice, Role, Kind, Area string
	ID, WarID, QuestID, ItemID, TxID, Reason, Confirm  string
	JoinMode, Sort, Q                                  string
	Amount, Stake                                      float64
	Qty, Points, MinLevel, Limit                       int
	Accept                                             bool
	Flag                                               *gdFlag
}

func gdParseInput(msg clientMsg) gdInput {
	in := gdInput{
		Name: strings.TrimSpace(msg.Name), Target: strings.TrimSpace(msg.Target),
		Text: msg.Text, Role: strings.TrimSpace(msg.Channel),
		Kind: strings.TrimSpace(msg.Kind), Area: strings.TrimSpace(msg.Area),
		ID: strings.TrimSpace(msg.ID), ItemID: strings.TrimSpace(msg.ItemID),
		TxID: strings.TrimSpace(msg.TxID), Reason: msg.Reason,
		Q:      strings.TrimSpace(msg.Q),
		Amount: msg.Amount, Qty: msg.Qty, Accept: msg.Accept,
	}
	if msg.Color != "" {
		f := gdDefaultFlag(msg.Color)
		in.Flag = &f
	}
	if len(msg.Payload) == 0 {
		return in
	}
	var pl gdPayload
	if json.Unmarshal(msg.Payload, &pl) != nil {
		return in
	}
	setS := func(dst *string, src *string) {
		if src != nil {
			*dst = strings.TrimSpace(*src)
		}
	}
	setS(&in.Name, pl.Name)
	setS(&in.Target, pl.Target)
	if pl.Text != nil {
		in.Text = *pl.Text
	}
	if pl.Desc != nil {
		in.Desc = *pl.Desc
	}
	if pl.Notice != nil {
		in.Notice = *pl.Notice
	}
	setS(&in.Role, pl.Role)
	setS(&in.Kind, pl.Kind)
	setS(&in.Area, pl.Area)
	setS(&in.ID, pl.ID)
	setS(&in.WarID, pl.WarID)
	setS(&in.QuestID, pl.QuestID)
	setS(&in.ItemID, pl.ItemID)
	setS(&in.TxID, pl.TxID)
	if pl.Reason != nil {
		in.Reason = *pl.Reason
	}
	setS(&in.Confirm, pl.Confirm)
	setS(&in.JoinMode, pl.JoinMode)
	setS(&in.Sort, pl.Sort)
	setS(&in.Q, pl.Q)
	if pl.Amount != nil {
		in.Amount = *pl.Amount
	}
	if pl.Stake != nil {
		in.Stake = *pl.Stake
	}
	if pl.Qty != nil {
		in.Qty = *pl.Qty
	}
	if pl.Points != nil {
		in.Points = *pl.Points
	}
	if pl.MinLevel != nil {
		in.MinLevel = *pl.MinLevel
	}
	if pl.Limit != nil {
		in.Limit = *pl.Limit
	}
	if pl.Accept != nil {
		in.Accept = *pl.Accept
	}
	if pl.Flag != nil {
		in.Flag = pl.Flag
	}
	return in
}

// Action chỉ đọc (không markDirty ở dispatch khi tích hợp).
var gdReadOnly = map[string]bool{
	"gdCatalog": true, "gdList": true, "gdInfo": true, "gdMy": true,
	"gdSummary": true, "gdPresence": true, "gdRankings": true,
	"gdChatList": true, "gdNotifyList": true, "gdHistory": true,
	"gdTerritories": true, "gdWars": true, "gdContribHistory": true,
}

// Action tiền/kho/chiến bắt buộc txId idempotency.
var gdTxRequired = map[string]bool{
	"gdCreate": true, "gdDonate": true, "gdFundWithdraw": true,
	"gdWarehouseDeposit": true, "gdWarehouseWithdraw": true,
	"gdQuestClaim": true, "gdWelfareClaim": true, "gdHQUpgrade": true,
	"gdFlagSet": true, "gdRename": true, "gdWarDeclare": true,
	"gdWarRespond": true, "gdTerritoryTake": true,
}

// guildLocked: điểm vào duy nhất (dispatch tiền tố "gd" ở social.go khi
// tích hợp). Chạy dưới hub.mu như mọi social action.
func (h *hub) guildLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	gdMu.Lock()
	defer gdMu.Unlock()
	store := gdLoadLocked()
	acc := p.account
	myName := acc.Name
	in := gdParseInput(msg)

	// Hết hạn đơn/mời/chiến chờ + kết thúc chiến tới hạn (lười, mỗi gd*).
	gdExpireLocked(h, store, now)

	// Idempotency: txId đã xử lý -> duplicate, không lặp giao dịch.
	if gdTxRequired[msg.Action] {
		if in.TxID == "" {
			return errReply(msg.Action, "tx_required"), nil
		}
		if _, dup := store.TxIDs[myName+"|"+in.TxID]; dup {
			return okReply(msg.Action, map[string]any{
				"duplicate": true, "cash": acc.Cash}), nil
		}
	}

	// Bang của tôi (nếu có) + hấp thụ kho soc cũ trước khi xử lý.
	var myGuild *guild
	var myExt *gdGuildExt
	var me *gdMember
	if acc.Guild != "" {
		if g := h.guilds[acc.Guild]; g != nil {
			myGuild = g
			myExt = gdEnsureExtLocked(store, g, now)
			gdReconcileSocLocked(myExt)
			me = myExt.Members[myName]
		}
	}
	needGuild := func() bool { return myGuild != nil && me != nil }

	var reply map[string]any
	var pushes []outMsg
	changed := false // ghi store riêng + snapshot chính
	presenceNames := []string{}

	markTx := func() {
		if in.TxID != "" {
			key := myName + "|" + in.TxID
			if _, exists := store.TxIDs[key]; !exists {
				store.TxIDs[key] = msg.Action
				store.TxOrder = append(store.TxOrder, key)
				for len(store.TxOrder) > gdTxKeep {
					delete(store.TxIDs, store.TxOrder[0])
					store.TxOrder = store.TxOrder[1:]
				}
			}
		}
	}
	// finish bọc cuối: lưu bền + presence push + rev cho auto-save.
	finish := func() (map[string]any, []outMsg) {
		if changed {
			// Lưu bền kể cả khi reply là lỗi nhưng dữ liệu đã đổi
			// (vd đơn xin bị đóng vì người xin đã vào bang khác).
			gdSaveLocked()
			h.markDirtyLocked()
		}
		if ok, _ := reply["ok"].(bool); ok && changed {
			markTx()
			if myGuild != nil && myExt != nil &&
				h.guilds[myGuild.Name] == myGuild {
				h.gdSyncLegacyLocked(myGuild, myExt)
			}
			gdSaveLocked()
			h.markDirtyLocked()
			for _, name := range presenceNames {
				pushes = append(pushes, h.gdPresencePushLocked(name, now)...)
			}
			if _, has := reply["cash"]; !has {
				reply["cash"] = acc.Cash
			}
			reply["guildSummary"] = h.gdSummaryForNameInner(myName, now)
		}
		return reply, pushes
	}
	fail := func(reason string) (map[string]any, []outMsg) {
		reply = errReply(msg.Action, reason)
		return finish()
	}

	switch msg.Action {

	// ----- Catalog / danh sách / hồ sơ / xếp hạng / presence -----
	case "gdCatalog":
		emblems := []map[string]any{}
		for id, icon := range gdEmblems {
			emblems = append(emblems, map[string]any{"id": id, "icon": icon})
		}
		sort.Slice(emblems, func(i, j int) bool {
			return emblems[i]["id"].(string) < emblems[j]["id"].(string)
		})
		colors := []string{}
		for c := range gdFlagColors {
			colors = append(colors, c)
		}
		sort.Strings(colors)
		borders := []map[string]any{}
		for id, need := range gdBorders {
			borders = append(borders, map[string]any{"id": id, "needLevel": need})
		}
		patterns := []map[string]any{}
		for id, need := range gdPatterns {
			patterns = append(patterns, map[string]any{"id": id, "needLevel": need})
		}
		areas := []map[string]any{}
		for id, label := range gdAreas {
			areas = append(areas, map[string]any{"id": id, "label": label})
		}
		sort.Slice(areas, func(i, j int) bool {
			return areas[i]["id"].(string) < areas[j]["id"].(string)
		})
		roles := []map[string]any{}
		for _, role := range []string{"leader", "vice", "elder", "elite", "member"} {
			roles = append(roles, map[string]any{
				"id": role, "label": gdRoleLabel[role], "rank": gdRoleRank[role]})
		}
		reply = okReply(msg.Action, map[string]any{
			"colors": colors, "emblems": emblems, "borders": borders,
			"patterns": patterns, "areas": areas, "roles": roles,
			"createCost": guildCreateCost, "flagEditCost": gdFlagEditCost,
			"renameCost": gdRenameCost, "territoryCost": gdTerritoryCost,
			"hqNames": gdHQNames, "maxLevel": gdMaxLevel,
		})

	case "gdList", "gdRankings":
		rows := []map[string]any{}
		q := strings.ToLower(in.Q)
		for _, g := range h.guilds {
			if q != "" && !strings.Contains(strings.ToLower(g.Name), q) {
				continue
			}
			ext := gdEnsureExtLocked(store, g, now)
			row := h.gdGuildViewLocked(store, g, ext, myName, false, now)
			rows = append(rows, row)
		}
		sortKey := in.Sort
		if msg.Action == "gdRankings" && sortKey == "" {
			sortKey = "level"
		}
		keyOf := func(r map[string]any) int64 {
			switch sortKey {
			case "fund":
				return r["fund"].(int64)
			case "members":
				return int64(r["members"].(int))
			case "wins":
				return int64(r["wins"].(int))
			case "warPoints":
				return int64(r["warPoints"].(int))
			default: // level -> EXP
				return r["exp"].(int64)
			}
		}
		sort.Slice(rows, func(i, j int) bool {
			if keyOf(rows[i]) != keyOf(rows[j]) {
				return keyOf(rows[i]) > keyOf(rows[j])
			}
			return rows[i]["name"].(string) < rows[j]["name"].(string)
		})
		limit := in.Limit
		if limit <= 0 || limit > 100 {
			limit = 50
		}
		if len(rows) > limit {
			rows = rows[:limit]
		}
		for i, r := range rows {
			r["rank"] = i + 1
		}
		reply = okReply(msg.Action, map[string]any{
			"guilds": rows, "sort": sortKey, "myGuild": acc.Guild})

	case "gdMy":
		if !needGuild() {
			// Kèm đơn/mời đang chờ của tôi để panel hiện trạng thái.
			pendingApps, pendingInvites := gdMyPendingLocked(store, myName)
			reply = okReply(msg.Action, map[string]any{
				"guild": nil, "applications": pendingApps,
				"invites": pendingInvites})
			break
		}
		reply = okReply(msg.Action, map[string]any{
			"guild": h.gdGuildViewLocked(store, myGuild, myExt, myName, true, now)})

	case "gdInfo":
		name := in.Name
		if name == "" {
			name = acc.Guild
		}
		g := h.guilds[name]
		if g == nil {
			return fail("not_found")
		}
		ext := gdEnsureExtLocked(store, g, now)
		full := name == acc.Guild && me != nil
		reply = okReply(msg.Action, map[string]any{
			"guild": h.gdGuildViewLocked(store, g, ext, myName, full, now)})

	case "gdSummary":
		// Hồ sơ/bảng tương tác/chat/xếp hạng/gian: tóm tắt bang 1 người.
		target := in.Target
		if target == "" {
			target = myName
		}
		reply = okReply(msg.Action, map[string]any{
			"name":         target,
			"guildSummary": h.gdSummaryForNameInner(target, now)})

	case "gdPresence":
		// Mọi người online: name -> guildSummary (battle/chat/trang phụ
		// không có snapshot phố vẫn hiện cờ/tên bang đúng).
		summaries := map[string]any{}
		for _, pl := range h.gdAllOnlineLocked() {
			if s := h.gdSummaryForNameInner(pl.account.Name, now); s != nil {
				summaries[pl.account.Name] = s
			}
		}
		reply = okReply(msg.Action, map[string]any{"summaries": summaries})

	// ----- Tạo / gia nhập / đơn / mời / rời / giải tán / đổi tên -----
	case "gdCreate":
		name := truncateRunes(strings.TrimSpace(in.Name), 24)
		if len([]rune(name)) < 3 {
			return fail("invalid_name")
		}
		if filterSensitive(name) != name {
			return fail("invalid_name")
		}
		if acc.Guild != "" {
			return fail("already_in_guild")
		}
		for existing := range h.guilds {
			if strings.EqualFold(existing, name) {
				return fail("name_taken")
			}
		}
		if acc.Cash < guildCreateCost {
			return fail("insufficient_cash")
		}
		flag := gdDefaultFlag("")
		if in.Flag != nil {
			flag = *in.Flag
			flag.Color = strings.ToLower(flag.Color)
			flag.Color2 = strings.ToLower(flag.Color2)
			if reason := gdValidFlag(flag, 1); reason != "" {
				return fail(reason)
			}
		}
		acc.Cash -= guildCreateCost
		g := &guild{Name: name, Color: flag.Color, Leader: myName,
			Members: []string{myName}, Officers: []string{},
			CreatedDay: now.Format("2006-01-02")}
		h.guilds[name] = g
		acc.Guild = name
		ext := gdEnsureExtLocked(store, g, now)
		ext.Flag = flag
		ext.Desc = truncateRunes(filterSensitive(strings.TrimSpace(in.Desc)), 200)
		if in.JoinMode == "open" || in.JoinMode == "invite" {
			ext.JoinMode = in.JoinMode
		}
		gdLogLocked(ext, now, "member", myName, "", guildCreateCost, "", 0,
			myName+" lập bang "+name)
		myGuild, myExt, me = g, ext, ext.Members[myName]
		changed = true
		presenceNames = append(presenceNames, myName)
		reply = okReply(msg.Action, map[string]any{
			"guild": h.gdGuildViewLocked(store, g, ext, myName, true, now)})

	case "gdJoin":
		// Vào thẳng bang mở (joinMode=open); bang apply/invite phải qua
		// gdApply/gdInviteRespond.
		if acc.Guild != "" {
			return fail("already_in_guild")
		}
		g := h.guilds[in.Name]
		if g == nil {
			return fail("not_found")
		}
		ext := gdEnsureExtLocked(store, g, now)
		if reason := gdJoinCheckLocked(ext, acc, now); reason != "" {
			return fail(reason)
		}
		if ext.JoinMode != "open" {
			return fail("need_apply")
		}
		gdAddMemberLocked(h, store, g, ext, myName, now)
		myGuild, myExt, me = g, ext, ext.Members[myName]
		changed = true
		presenceNames = append(presenceNames, myName)
		pushes = append(pushes, h.gdGuildPushLocked(ext, map[string]any{
			"event": "gdMemberJoined", "name": myName})...)
		reply = okReply(msg.Action, map[string]any{
			"guild": h.gdGuildViewLocked(store, g, ext, myName, true, now)})

	case "gdApply":
		if acc.Guild != "" {
			return fail("already_in_guild")
		}
		g := h.guilds[in.Name]
		if g == nil {
			return fail("not_found")
		}
		ext := gdEnsureExtLocked(store, g, now)
		if reason := gdJoinCheckLocked(ext, acc, now); reason != "" {
			return fail(reason)
		}
		if ext.JoinMode == "invite" {
			return fail("invite_only")
		}
		for _, app := range ext.Apps {
			if app.Name == myName && app.Status == "pending" {
				return fail("already_applied")
			}
		}
		app := &gdApplication{ID: gdID("app"), Name: myName,
			Text: truncateRunes(filterSensitive(strings.TrimSpace(in.Text)), 160),
			TS:   now.UnixMilli(), Status: "pending"}
		ext.Apps = append(ext.Apps, app)
		changed = true
		// Thông báo quản trị online + lưu notify cho người vắng.
		for _, m := range ext.Members {
			if gdCan(m, "approve") {
				gdNotifyLocked(store, m.Name, "guild_apply", myName, g.Name,
					myName+" xin gia nhập "+g.Name, now)
				pushes = append(pushes, h.gdNotifyPushLocked(m.Name,
					"guild_apply", myName, g.Name,
					myName+" xin gia nhập "+g.Name)...)
			}
		}
		reply = okReply(msg.Action, map[string]any{"applicationId": app.ID})

	case "gdApplyRespond":
		if !needGuild() || !gdCan(me, "approve") {
			return fail("no_permission")
		}
		var app *gdApplication
		for _, a := range myExt.Apps {
			if a.ID == in.ID && a.Status == "pending" {
				app = a
			}
		}
		if app == nil {
			return fail("not_found")
		}
		targetAcc, _ := h.accountByNameLocked(app.Name)
		if !in.Accept {
			app.Status = "rejected"
			gdNotifyLocked(store, app.Name, "guild_apply", myName, myGuild.Name,
				myGuild.Name+" đã từ chối đơn của bạn", now)
			pushes = append(pushes, h.gdNotifyPushLocked(app.Name,
				"guild_apply", myName, myGuild.Name,
				myGuild.Name+" đã từ chối đơn của bạn")...)
			changed = true
			reply = okReply(msg.Action, nil)
			break
		}
		if targetAcc == nil {
			return fail("not_found")
		}
		if targetAcc.Guild != "" {
			app.Status = "rejected"
			changed = true
			return fail("already_in_guild")
		}
		if reason := gdJoinCheckLocked(myExt, targetAcc, now); reason != "" {
			return fail(reason)
		}
		app.Status = "approved"
		gdAddMemberLocked(h, store, myGuild, myExt, app.Name, now)
		gdNotifyLocked(store, app.Name, "guild_apply", myName, myGuild.Name,
			"Bạn đã vào bang "+myGuild.Name+"!", now)
		pushes = append(pushes, h.gdNotifyPushLocked(app.Name,
			"guild_apply", myName, myGuild.Name,
			"Bạn đã vào bang "+myGuild.Name+"!")...)
		changed = true
		presenceNames = append(presenceNames, app.Name)
		reply = okReply(msg.Action, map[string]any{"member": app.Name})

	case "gdInvite":
		if !needGuild() || !gdCan(me, "invite") {
			return fail("no_permission")
		}
		targetAcc, _ := h.accountByNameLocked(in.Target)
		if targetAcc == nil {
			return fail("not_found")
		}
		if targetAcc.Guild != "" {
			return fail("already_in_guild")
		}
		if until := myExt.Bans[in.Target]; until > now.UnixMilli() {
			return fail("banned")
		}
		for _, inv := range myExt.Invites {
			if inv.To == in.Target && inv.Status == "pending" {
				return fail("already_invited")
			}
		}
		inv := &gdInvite{ID: gdID("inv"), From: myName, To: in.Target,
			TS: now.UnixMilli(), Expires: now.Add(gdInviteTTL).UnixMilli(),
			Status: "pending"}
		myExt.Invites = append(myExt.Invites, inv)
		gdNotifyLocked(store, in.Target, "guild_invite", myName, myGuild.Name,
			myName+" mời bạn vào bang "+myGuild.Name, now)
		pushes = append(pushes, h.gdNotifyPushLocked(in.Target,
			"guild_invite", myName, myGuild.Name,
			myName+" mời bạn vào bang "+myGuild.Name)...)
		changed = true
		reply = okReply(msg.Action, map[string]any{"inviteId": inv.ID})

	case "gdInviteRespond":
		if acc.Guild != "" {
			return fail("already_in_guild")
		}
		// Tìm lời mời theo id (hoặc theo tên bang nếu client gửi name).
		var foundG *guild
		var foundExt *gdGuildExt
		var foundInv *gdInvite
		for _, g := range h.guilds {
			ext := gdEnsureExtLocked(store, g, now)
			for _, inv := range ext.Invites {
				if inv.To == myName && inv.Status == "pending" &&
					(inv.ID == in.ID || (in.ID == "" && g.Name == in.Name)) {
					foundG, foundExt, foundInv = g, ext, inv
				}
			}
		}
		if foundInv == nil {
			return fail("not_found")
		}
		if !in.Accept {
			foundInv.Status = "declined"
			changed = true
			// finish() đồng bộ myGuild (rỗng) — lưu store thủ công.
			gdSaveLocked()
			reply = okReply(msg.Action, nil)
			break
		}
		if reason := gdJoinCheckLocked(foundExt, acc, now); reason != "" {
			return fail(reason)
		}
		foundInv.Status = "accepted"
		gdAddMemberLocked(h, store, foundG, foundExt, myName, now)
		myGuild, myExt, me = foundG, foundExt, foundExt.Members[myName]
		changed = true
		presenceNames = append(presenceNames, myName)
		pushes = append(pushes, h.gdGuildPushLocked(foundExt, map[string]any{
			"event": "gdMemberJoined", "name": myName})...)
		reply = okReply(msg.Action, map[string]any{
			"guild": h.gdGuildViewLocked(store, foundG, foundExt, myName, true, now)})

	case "gdLeave":
		if !needGuild() {
			return fail("no_guild")
		}
		if me.Role == "leader" && len(myExt.Members) > 1 {
			return fail("transfer_first") // bang chủ phải chuyển quyền/giải tán
		}
		guildName := myGuild.Name
		gdRemoveMemberLocked(h, myGuild, myExt, myName, now, "rời bang")
		acc.Guild = ""
		changed = true
		presenceNames = append(presenceNames, myName)
		if len(myExt.Members) == 0 {
			gdDissolveLocked(h, store, myGuild, myExt, now, true)
			myGuild, myExt, me = nil, nil, nil
		}
		reply = okReply(msg.Action, map[string]any{"left": guildName})

	case "gdDisband":
		if !needGuild() || me.Role != "leader" {
			return fail("not_leader")
		}
		if in.Confirm != myGuild.Name {
			return fail("confirm_mismatch")
		}
		guildName := myGuild.Name
		memberNames := []string{}
		for name := range myExt.Members {
			memberNames = append(memberNames, name)
		}
		gdDissolveLocked(h, store, myGuild, myExt, now, true)
		myGuild, myExt, me = nil, nil, nil
		changed = true
		presenceNames = append(presenceNames, memberNames...)
		reply = okReply(msg.Action, map[string]any{"disbanded": guildName})

	case "gdRename":
		if !needGuild() || me.Role != "leader" {
			return fail("not_leader")
		}
		newName := truncateRunes(strings.TrimSpace(in.Name), 24)
		if len([]rune(newName)) < 3 || filterSensitive(newName) != newName {
			return fail("invalid_name")
		}
		for existing := range h.guilds {
			if existing != myGuild.Name && strings.EqualFold(existing, newName) {
				return fail("name_taken")
			}
		}
		if myGuild.Fund < gdRenameCost {
			return fail("fund_low")
		}
		oldName := myGuild.Name
		myGuild.Fund -= gdRenameCost
		delete(h.guilds, oldName)
		myGuild.Name = newName
		h.guilds[newName] = myGuild
		delete(store.Guilds, oldName)
		myExt.Name = newName
		myExt.FlagRev++
		store.Guilds[newName] = myExt
		for _, terr := range store.Territories {
			if terr.Owner == oldName {
				terr.Owner = newName
			}
			if pts, ok := terr.Points[oldName]; ok {
				terr.Points[newName] += pts
				delete(terr.Points, oldName)
			}
		}
		for _, war := range store.Wars {
			if war.Attacker == oldName {
				war.Attacker = newName
			}
			if war.Defender == oldName {
				war.Defender = newName
			}
			if war.Winner == oldName {
				war.Winner = newName
			}
		}
		// socGuildPro key cũ -> mới.
		socMu.Lock()
		socStore := socLoadLocked()
		if gp, ok := socStore.GuildPro[oldName]; ok {
			socStore.GuildPro[newName] = gp
			delete(socStore.GuildPro, oldName)
			socSaveLocked()
		}
		socMu.Unlock()
		gdLogLocked(myExt, now, "member", myName, "", gdRenameCost, "", 0,
			"Đổi tên bang "+oldName+" -> "+newName)
		changed = true
		for name := range myExt.Members {
			presenceNames = append(presenceNames, name)
		}
		reply = okReply(msg.Action, map[string]any{
			"guild": h.gdGuildViewLocked(store, myGuild, myExt, myName, true, now)})

	// ----- Chức vụ / kỷ luật / chuyển bang chủ -----
	case "gdRoleSet":
		if !needGuild() || !gdCan(me, "role") {
			return fail("no_permission")
		}
		target := myExt.Members[in.Target]
		if target == nil {
			return fail("not_member")
		}
		if _, ok := gdRoleRank[in.Role]; !ok || in.Role == "leader" {
			return fail("bad_role")
		}
		// Không bổ nhiệm chức >= chức của mình (phó không tạo phó),
		// không đụng người chức >= mình (trừ bang chủ).
		if me.Role != "leader" &&
			(gdRoleRank[in.Role] >= gdRoleRank[me.Role] ||
				gdRoleRank[target.Role] >= gdRoleRank[me.Role]) {
			return fail("no_permission")
		}
		if target.Role == "leader" {
			return fail("no_permission")
		}
		target.Role = in.Role
		gdLogLocked(myExt, now, "member", myName, in.Target, 0, "", 0,
			myName+" bổ nhiệm "+in.Target+" làm "+gdRoleLabel[in.Role])
		gdNotifyLocked(store, in.Target, "guild_role", myName, myGuild.Name,
			"Bạn được bổ nhiệm "+gdRoleLabel[in.Role]+" trong "+myGuild.Name, now)
		pushes = append(pushes, h.gdNotifyPushLocked(in.Target, "guild_role",
			myName, myGuild.Name,
			"Bạn được bổ nhiệm "+gdRoleLabel[in.Role]+" trong "+myGuild.Name)...)
		changed = true
		presenceNames = append(presenceNames, in.Target)
		reply = okReply(msg.Action, map[string]any{"member": in.Target, "role": in.Role})

	case "gdTransferLeader":
		if !needGuild() || me.Role != "leader" {
			return fail("not_leader")
		}
		target := myExt.Members[in.Target]
		if target == nil || in.Target == myName {
			return fail("not_member")
		}
		me.Role = "vice"
		target.Role = "leader"
		myGuild.Leader = in.Target
		gdLogLocked(myExt, now, "member", myName, in.Target, 0, "", 0,
			myName+" chuyển bang chủ cho "+in.Target)
		gdNotifyLocked(store, in.Target, "guild_role", myName, myGuild.Name,
			"Bạn là bang chủ mới của "+myGuild.Name+"!", now)
		pushes = append(pushes, h.gdNotifyPushLocked(in.Target, "guild_role",
			myName, myGuild.Name, "Bạn là bang chủ mới của "+myGuild.Name+"!")...)
		changed = true
		presenceNames = append(presenceNames, myName, in.Target)
		reply = okReply(msg.Action, map[string]any{"leader": in.Target})

	case "gdKick":
		if !needGuild() || !gdCan(me, "kick") {
			return fail("no_permission")
		}
		target := myExt.Members[in.Target]
		if target == nil {
			return fail("not_member")
		}
		if target.Role == "leader" || in.Target == myName ||
			gdRoleRank[target.Role] >= gdRoleRank[me.Role] {
			return fail("no_permission")
		}
		reason := truncateRunes(filterSensitive(strings.TrimSpace(in.Reason)), 120)
		gdRemoveMemberLocked(h, myGuild, myExt, in.Target, now, "bị trục xuất")
		myExt.Bans[in.Target] = now.Add(gdKickBan).UnixMilli()
		gdLogLocked(myExt, now, "discipline", myName, in.Target, 0, "", 0,
			myName+" trục xuất "+in.Target+" "+reason)
		gdNotifyLocked(store, in.Target, "guild_kick", myName, myGuild.Name,
			"Bạn bị trục xuất khỏi "+myGuild.Name+" "+reason, now)
		pushes = append(pushes, h.gdNotifyPushLocked(in.Target, "guild_kick",
			myName, myGuild.Name, "Bạn bị trục xuất khỏi "+myGuild.Name)...)
		changed = true
		presenceNames = append(presenceNames, in.Target)
		reply = okReply(msg.Action, map[string]any{"kicked": in.Target})

	case "gdDiscipline":
		// kind: warn|mute|unmute|ban|unban. mute/ban theo qty giờ (1..720).
		if !needGuild() || !gdCan(me, "discipline") {
			return fail("no_permission")
		}
		target := myExt.Members[in.Target]
		switch in.Kind {
		case "warn", "mute", "unmute":
			if target == nil {
				return fail("not_member")
			}
			if target.Role == "leader" ||
				gdRoleRank[target.Role] >= gdRoleRank[me.Role] {
				return fail("no_permission")
			}
			switch in.Kind {
			case "warn":
				target.Warns++
				if target.Warns >= 3 {
					target.MutedUntil = now.Add(time.Hour).UnixMilli()
					target.Warns = 0
				}
			case "mute":
				hours := in.Qty
				if hours < 1 {
					hours = 1
				}
				if hours > 720 {
					hours = 720
				}
				target.MutedUntil = now.Add(time.Duration(hours) * time.Hour).UnixMilli()
			case "unmute":
				target.MutedUntil = 0
			}
		case "ban":
			if target != nil {
				return fail("kick_first")
			}
			hours := in.Qty
			if hours < 1 {
				hours = 24
			}
			if hours > 24*365 {
				hours = 24 * 365
			}
			myExt.Bans[in.Target] = now.Add(time.Duration(hours) * time.Hour).UnixMilli()
		case "unban":
			delete(myExt.Bans, in.Target)
		default:
			return fail("bad_kind")
		}
		gdLogLocked(myExt, now, "discipline", myName, in.Target, 0, "", in.Qty,
			myName+" kỷ luật "+in.Kind+" "+in.Target)
		gdNotifyLocked(store, in.Target, "guild_discipline", myName, myGuild.Name,
			"Kỷ luật bang: "+in.Kind+" bởi "+myName, now)
		pushes = append(pushes, h.gdNotifyPushLocked(in.Target,
			"guild_discipline", myName, myGuild.Name,
			"Kỷ luật bang: "+in.Kind+" bởi "+myName)...)
		changed = true
		reply = okReply(msg.Action, map[string]any{"target": in.Target, "kind": in.Kind})

	// ----- Cờ bang / thông báo / cài đặt -----
	case "gdFlagSet":
		if !needGuild() || !gdCan(me, "flag") {
			return fail("no_permission")
		}
		if in.Flag == nil {
			return fail("bad_flag")
		}
		flag := *in.Flag
		flag.Color = strings.ToLower(strings.TrimSpace(flag.Color))
		flag.Color2 = strings.ToLower(strings.TrimSpace(flag.Color2))
		if reason := gdValidFlag(flag, gdLevelOf(myExt)); reason != "" {
			return fail(reason)
		}
		if flag == myExt.Flag {
			reply = okReply(msg.Action, map[string]any{
				"flag": flag, "flagRev": myExt.FlagRev, "unchanged": true})
			break
		}
		if myGuild.Fund < gdFlagEditCost {
			return fail("fund_low")
		}
		myGuild.Fund -= gdFlagEditCost
		myExt.Flag = flag
		myExt.FlagRev++
		gdLogLocked(myExt, now, "flag", myName, "", gdFlagEditCost, "", 0,
			myName+" đổi cờ bang")
		changed = true
		for name := range myExt.Members {
			presenceNames = append(presenceNames, name)
		}
		pushes = append(pushes, h.gdGuildPushLocked(myExt, map[string]any{
			"event": "gdFlagChanged", "flag": flag, "flagRev": myExt.FlagRev,
			"by": myName})...)
		reply = okReply(msg.Action, map[string]any{
			"flag": flag, "flagRev": myExt.FlagRev, "fund": myGuild.Fund})

	case "gdNoticeSet":
		if !needGuild() || !gdCan(me, "notice") {
			return fail("no_permission")
		}
		if in.Notice != "" || in.Text != "" {
			text := in.Notice
			if text == "" {
				text = in.Text
			}
			myExt.Notice = truncateRunes(filterSensitive(strings.TrimSpace(text)), 300)
		}
		if in.Desc != "" {
			myExt.Desc = truncateRunes(filterSensitive(strings.TrimSpace(in.Desc)), 200)
		}
		changed = true
		pushes = append(pushes, h.gdGuildPushLocked(myExt, map[string]any{
			"event": "gdNotice", "notice": myExt.Notice, "by": myName})...)
		reply = okReply(msg.Action, map[string]any{
			"notice": myExt.Notice, "desc": myExt.Desc})

	case "gdSettings":
		if !needGuild() || !gdCan(me, "settings") {
			return fail("no_permission")
		}
		if in.JoinMode != "" {
			if in.JoinMode != "open" && in.JoinMode != "apply" &&
				in.JoinMode != "invite" {
				return fail("bad_join_mode")
			}
			myExt.JoinMode = in.JoinMode
		}
		if in.MinLevel != 0 {
			if in.MinLevel < 1 || in.MinLevel > gdMaxLevel {
				return fail("bad_min_level")
			}
			myExt.MinLevel = in.MinLevel
		}
		changed = true
		reply = okReply(msg.Action, map[string]any{
			"joinMode": myExt.JoinMode, "minLevel": myExt.MinLevel})

	// ----- Quỹ bang -----
	case "gdDonate":
		if !needGuild() {
			return fail("no_guild")
		}
		amount := int64(math.Round(in.Amount))
		if amount < gdDonateMin || amount > gdDonateMax {
			return fail("invalid_amount")
		}
		if acc.Cash < amount {
			return fail("insufficient_cash")
		}
		acc.Cash -= amount
		myGuild.Fund += amount
		week := gdWeekKey(now)
		if me.ContribWeekKey != week {
			me.ContribWeekKey = week
			me.ContribWeek = 0
		}
		me.Contribution += amount
		me.ContribWeek += amount
		expGain := amount / 1000
		if expGain < 1 {
			expGain = 1
		}
		levelUp := gdAddEXPLocked(myExt, expGain)
		gdQuestProgressInner(myExt, "donate", amount, now)
		gdLogLocked(myExt, now, "fund", myName, "", amount, "", 0,
			myName+" đóng góp quỹ")
		changed = true
		if levelUp > 0 {
			pushes = append(pushes, gdLevelUpPushes(h, myExt, levelUp)...)
			for name := range myExt.Members {
				presenceNames = append(presenceNames, name)
			}
		}
		reply = okReply(msg.Action, map[string]any{
			"fund": myGuild.Fund, "level": gdLevelOf(myExt),
			"expGain": expGain, "levelUp": levelUp,
			"contribution": me.Contribution})

	case "gdFundWithdraw":
		if !needGuild() || !gdCan(me, "fundWithdraw") {
			return fail("no_permission")
		}
		amount := int64(math.Round(in.Amount))
		if amount <= 0 {
			return fail("invalid_amount")
		}
		if amount > myGuild.Fund {
			return fail("fund_low")
		}
		// Trần/lần: phó ≤50% quỹ, bang chủ ≤80% quỹ (chống rút sạch).
		pctCap := myGuild.Fund / 2
		if me.Role == "leader" {
			pctCap = myGuild.Fund * 4 / 5
		}
		if amount > pctCap {
			return fail("withdraw_cap")
		}
		day := gdDayKey(now)
		if me.WithdrawDay != day {
			me.WithdrawDay = day
			me.Withdrawn = 0
		}
		if capDay := gdWithdrawDailyCap(gdLevelOf(myExt), me.Role); me.Withdrawn+amount > capDay {
			return fail("withdraw_daily_cap")
		}
		myGuild.Fund -= amount
		acc.Cash += amount
		me.Withdrawn += amount
		reason := truncateRunes(filterSensitive(strings.TrimSpace(in.Reason)), 120)
		gdLogLocked(myExt, now, "fund", myName, "", -amount, "", 0,
			myName+" rút quỹ "+reason)
		// Báo mọi quản trị khác (minh bạch quỹ).
		for _, m := range myExt.Members {
			if m.Name != myName && gdCan(m, "fundWithdraw") {
				gdNotifyLocked(store, m.Name, "guild_fund", myName, myGuild.Name,
					myName+" rút quỹ "+strconv.FormatInt(amount, 10)+"đ "+reason, now)
				pushes = append(pushes, h.gdNotifyPushLocked(m.Name,
					"guild_fund", myName, myGuild.Name,
					myName+" rút quỹ "+strconv.FormatInt(amount, 10)+"đ")...)
			}
		}
		changed = true
		reply = okReply(msg.Action, map[string]any{"fund": myGuild.Fund})

	// ----- Kho bang -----
	case "gdWarehouseDeposit", "gdWarehouseWithdraw":
		if !needGuild() {
			return fail("no_guild")
		}
		itemID := strings.TrimSpace(in.ItemID)
		if !gdValidItemID(itemID) || in.Qty <= 0 || in.Qty > gdWarehouseQtyMax {
			return fail("bad_qty")
		}
		if acc.Inventory == nil {
			acc.Inventory = map[string]int{}
		}
		if msg.Action == "gdWarehouseDeposit" {
			if acc.Inventory[itemID] < in.Qty {
				return fail("not_enough_item")
			}
			total := 0
			for _, qty := range myExt.Warehouse {
				total += qty
			}
			if total+in.Qty > gdWarehouseCap(gdLevelOf(myExt), myExt.HQLevel) {
				return fail("warehouse_full")
			}
			acc.Inventory[itemID] -= in.Qty
			if acc.Inventory[itemID] == 0 {
				delete(acc.Inventory, itemID)
			}
			myExt.Warehouse[itemID] += in.Qty
			gdQuestProgressInner(myExt, "warehouse", int64(in.Qty), now)
			me.Points += in.Qty / 10
			gdLogLocked(myExt, now, "warehouse", myName, "", 0, itemID, in.Qty,
				myName+" gửi kho "+itemID)
		} else {
			day := gdDayKey(now)
			if me.WhDay != day {
				me.WhDay = day
				me.WhQty = 0
			}
			if me.WhQty+in.Qty > gdWarehouseDailyCap(me.Role) {
				return fail("warehouse_daily_cap")
			}
			if myExt.Warehouse[itemID] < in.Qty {
				return fail("warehouse_empty")
			}
			myExt.Warehouse[itemID] -= in.Qty
			if myExt.Warehouse[itemID] == 0 {
				delete(myExt.Warehouse, itemID)
			}
			acc.Inventory[itemID] += in.Qty
			me.WhQty += in.Qty
			gdLogLocked(myExt, now, "warehouse", myName, "", 0, itemID, -in.Qty,
				myName+" lấy kho "+itemID)
		}
		changed = true
		reply = okReply(msg.Action, map[string]any{
			"warehouse": myExt.Warehouse, "inventory": acc.Inventory})

	// ----- Nhiệm vụ / phúc lợi / trụ sở -----
	case "gdQuestClaim":
		if !needGuild() {
			return fail("no_guild")
		}
		def := gdQuestByID(in.QuestID)
		if def == nil {
			def = gdQuestByID(in.ID)
		}
		if def == nil {
			return fail("not_found")
		}
		period := gdPeriodKey(def.Period, now)
		progress := int64(0)
		if st := myExt.Quests[def.ID]; st != nil && st.Period == period {
			progress = st.Progress
		}
		if progress < def.Target {
			return fail("quest_not_done")
		}
		if me.Claimed[def.ID] == period {
			return fail("already_claimed")
		}
		if myGuild.Fund < def.RewardCash {
			return fail("fund_low")
		}
		myGuild.Fund -= def.RewardCash
		acc.Cash += def.RewardCash
		me.Claimed[def.ID] = period
		me.Points += int(def.RewardEXP)
		levelUp := gdAddEXPLocked(myExt, def.RewardEXP)
		gdLogLocked(myExt, now, "quest", myName, "", -def.RewardCash, "", 0,
			myName+" nhận thưởng nhiệm vụ "+def.Name)
		changed = true
		if levelUp > 0 {
			pushes = append(pushes, gdLevelUpPushes(h, myExt, levelUp)...)
			for name := range myExt.Members {
				presenceNames = append(presenceNames, name)
			}
		}
		reply = okReply(msg.Action, map[string]any{
			"questId": def.ID, "rewardCash": def.RewardCash,
			"fund": myGuild.Fund, "level": gdLevelOf(myExt), "levelUp": levelUp})

	case "gdWelfareClaim":
		// kind: day|week. Trả từ quỹ theo cấp + chức.
		if !needGuild() {
			return fail("no_guild")
		}
		amount := gdWelfareDaily(gdLevelOf(myExt), me.Role)
		switch in.Kind {
		case "week":
			if me.WelfareWeek == gdWeekKey(now) {
				return fail("already_claimed")
			}
			amount *= 5
		default:
			if me.WelfareDay == gdDayKey(now) {
				return fail("already_claimed")
			}
		}
		if myGuild.Fund < amount {
			return fail("fund_low")
		}
		myGuild.Fund -= amount
		acc.Cash += amount
		if in.Kind == "week" {
			me.WelfareWeek = gdWeekKey(now)
		} else {
			me.WelfareDay = gdDayKey(now)
		}
		gdLogLocked(myExt, now, "welfare", myName, "", -amount, "", 0,
			myName+" nhận phúc lợi "+in.Kind)
		changed = true
		reply = okReply(msg.Action, map[string]any{
			"amount": amount, "fund": myGuild.Fund, "kind": in.Kind})

	case "gdHQUpgrade":
		if !needGuild() || !gdCan(me, "hq") {
			return fail("no_permission")
		}
		if myExt.HQLevel >= len(gdHQNames)-1 {
			return fail("hq_max")
		}
		if gdLevelOf(myExt) < gdHQNeedLevel(myExt.HQLevel) {
			return fail("guild_level_low")
		}
		cost := gdHQCost(myExt.HQLevel)
		if myGuild.Fund < cost {
			return fail("fund_low")
		}
		myGuild.Fund -= cost
		myExt.HQLevel++
		myExt.FlagRev++
		gdLogLocked(myExt, now, "hq", myName, "", -cost, "", 0,
			"Nâng trụ sở lên "+gdHQNames[myExt.HQLevel])
		changed = true
		for name := range myExt.Members {
			presenceNames = append(presenceNames, name)
		}
		pushes = append(pushes, h.gdGuildPushLocked(myExt, map[string]any{
			"event": "gdHQUpgraded", "hqLevel": myExt.HQLevel,
			"hqName": gdHQNames[myExt.HQLevel], "by": myName})...)
		reply = okReply(msg.Action, map[string]any{
			"hqLevel": myExt.HQLevel, "hqName": gdHQNames[myExt.HQLevel],
			"fund": myGuild.Fund})

	// ----- Chat bang / thông báo / lịch sử -----
	case "gdChat":
		if !needGuild() {
			return fail("no_guild")
		}
		if me.MutedUntil > now.UnixMilli() {
			return fail("muted")
		}
		text := truncateRunes(filterSensitive(sanitizeChat(in.Text)), 300)
		if text == "" {
			return fail("empty")
		}
		chatMsg := &gdChatMsg{ID: gdID("gc"), From: myName, Role: me.Role,
			Text: text, TS: now.UnixMilli()}
		myExt.Chat = append(myExt.Chat, chatMsg)
		if len(myExt.Chat) > gdChatKeep {
			myExt.Chat = myExt.Chat[len(myExt.Chat)-gdChatKeep:]
		}
		gdQuestProgressInner(myExt, "chat", 1, now)
		changed = true
		pushes = append(pushes, h.gdGuildPushLocked(myExt, map[string]any{
			"event": "gdChat", "from": myName, "role": me.Role,
			"text": text, "ts": chatMsg.TS,
			"guildSummary": h.gdSummaryForNameInner(myName, now)})...)
		reply = okReply(msg.Action, map[string]any{"chatId": chatMsg.ID})

	case "gdChatList":
		if !needGuild() {
			return fail("no_guild")
		}
		reply = okReply(msg.Action, map[string]any{"chat": myExt.Chat})

	case "gdNotifyList":
		reply = okReply(msg.Action, map[string]any{
			"notifies": store.Notifies[myName]})

	case "gdNotifyRead":
		for _, n := range store.Notifies[myName] {
			if in.ID == "" || n.ID == in.ID {
				n.Read = true
			}
		}
		gdSaveLocked()
		reply = okReply(msg.Action, nil)

	case "gdHistory", "gdContribHistory":
		if !needGuild() {
			return fail("no_guild")
		}
		limit := in.Limit
		if limit <= 0 || limit > 100 {
			limit = 50
		}
		logs := []map[string]any{}
		for _, entry := range myExt.Logs {
			if msg.Action == "gdContribHistory" {
				target := in.Target
				if target == "" {
					target = myName
				}
				if entry.Actor != target || entry.Kind != "fund" {
					continue
				}
			} else if in.Kind != "" && in.Kind != "all" && entry.Kind != in.Kind {
				continue
			}
			logs = append(logs, map[string]any{
				"id": entry.ID, "ts": entry.TS, "kind": entry.Kind,
				"actor": entry.Actor, "target": entry.Target,
				"amount": entry.Amount, "itemId": entry.ItemID,
				"qty": entry.Qty, "text": entry.Text})
			if len(logs) >= limit {
				break
			}
		}
		reply = okReply(msg.Action, map[string]any{"logs": logs})

	// ----- Chiến bang / tranh khu vực -----
	case "gdTerritories":
		rows := []map[string]any{}
		for area, label := range gdAreas {
			row := map[string]any{"area": area, "label": label, "owner": ""}
			if terr := store.Territories[area]; terr != nil {
				row["owner"] = terr.Owner
				row["since"] = terr.Since
				row["defenseUntil"] = terr.DefenseUntil
				row["points"] = terr.Points
				if g := h.guilds[terr.Owner]; g != nil {
					ext := gdEnsureExtLocked(store, g, now)
					row["ownerSummary"] = gdSummaryMap(g, ext, "")
				}
			}
			rows = append(rows, row)
		}
		sort.Slice(rows, func(i, j int) bool {
			return rows[i]["area"].(string) < rows[j]["area"].(string)
		})
		reply = okReply(msg.Action, map[string]any{"territories": rows})

	case "gdTerritoryTake":
		if !needGuild() || !gdCan(me, "warDeclare") {
			return fail("no_permission")
		}
		if _, ok := gdAreas[in.Area]; !ok {
			return fail("bad_area")
		}
		if gdLevelOf(myExt) < 5 {
			return fail("guild_level_low")
		}
		if terr := store.Territories[in.Area]; terr != nil && terr.Owner != "" {
			return fail("area_owned") // khu có chủ phải chiến bang tranh
		}
		if myGuild.Fund < gdTerritoryCost {
			return fail("fund_low")
		}
		myGuild.Fund -= gdTerritoryCost
		store.Territories[in.Area] = &gdTerritory{
			Area: in.Area, Owner: myGuild.Name, Since: now.UnixMilli(),
			DefenseUntil: now.Add(24 * time.Hour).UnixMilli(),
			Points:       map[string]int{myGuild.Name: 10}}
		gdLogLocked(myExt, now, "war", myName, in.Area, -gdTerritoryCost, "", 0,
			"Chiếm khu trống "+gdAreas[in.Area])
		changed = true
		reply = okReply(msg.Action, map[string]any{
			"area": in.Area, "owner": myGuild.Name, "fund": myGuild.Fund})

	case "gdWarDeclare":
		if !needGuild() || !gdCan(me, "warDeclare") {
			return fail("no_permission")
		}
		defG := h.guilds[in.Target]
		if defG == nil || in.Target == myGuild.Name {
			return fail("not_found")
		}
		if _, ok := gdAreas[in.Area]; !ok {
			return fail("bad_area")
		}
		stake := int64(math.Round(in.Stake))
		if stake < 100000 || stake > 50000000 {
			return fail("invalid_stake")
		}
		if myGuild.Fund < stake {
			return fail("fund_low")
		}
		if terr := store.Territories[in.Area]; terr != nil &&
			terr.Owner == in.Target && terr.DefenseUntil > now.UnixMilli() {
			return fail("area_defended")
		}
		for _, war := range store.Wars {
			if (war.State == "pending" || war.State == "active") &&
				((war.Attacker == myGuild.Name && war.Defender == in.Target) ||
					(war.Attacker == in.Target && war.Defender == myGuild.Name)) {
				return fail("war_exists")
			}
		}
		defExt := gdEnsureExtLocked(store, defG, now)
		myGuild.Fund -= stake // ký quỹ thách đấu
		war := &gdWar{ID: gdID("war"), Attacker: myGuild.Name,
			Defender: in.Target, Area: in.Area, State: "pending",
			Stake: stake, Parts: map[string]int{},
			CreatedAt: now.UnixMilli()}
		store.Wars[war.ID] = war
		gdLogLocked(myExt, now, "war", myName, in.Target, -stake, "", 0,
			"Thách chiến bang "+in.Target+" tại "+gdAreas[in.Area])
		for _, m := range defExt.Members {
			if gdCan(m, "warDeclare") {
				gdNotifyLocked(store, m.Name, "guild_war", myName, myGuild.Name,
					myGuild.Name+" thách chiến tại "+gdAreas[in.Area], now)
				pushes = append(pushes, h.gdNotifyPushLocked(m.Name,
					"guild_war", myName, myGuild.Name,
					myGuild.Name+" thách chiến tại "+gdAreas[in.Area])...)
			}
		}
		changed = true
		reply = okReply(msg.Action, map[string]any{
			"war": gdWarView(war), "fund": myGuild.Fund})

	case "gdWarRespond":
		if !needGuild() || !gdCan(me, "warDeclare") {
			return fail("no_permission")
		}
		war := store.Wars[in.WarID]
		if war == nil {
			war = store.Wars[in.ID]
		}
		if war == nil || war.State != "pending" || war.Defender != myGuild.Name {
			return fail("not_found")
		}
		atkG := h.guilds[war.Attacker]
		if !in.Accept {
			war.State = "declined"
			if atkG != nil {
				atkG.Fund += war.Stake // hoàn ký quỹ
			}
			changed = true
			reply = okReply(msg.Action, map[string]any{"war": gdWarView(war)})
			break
		}
		if myGuild.Fund < war.Stake {
			return fail("fund_low")
		}
		myGuild.Fund -= war.Stake
		war.State = "active"
		war.EndsAt = now.Add(gdWarDuration).UnixMilli()
		gdLogLocked(myExt, now, "war", myName, war.Attacker, -war.Stake, "", 0,
			"Chấp nhận chiến bang với "+war.Attacker)
		if atkG != nil {
			atkExt := gdEnsureExtLocked(store, atkG, now)
			pushes = append(pushes, h.gdGuildPushLocked(atkExt, map[string]any{
				"event": "gdWarStarted", "war": gdWarView(war)})...)
		}
		pushes = append(pushes, h.gdGuildPushLocked(myExt, map[string]any{
			"event": "gdWarStarted", "war": gdWarView(war)})...)
		changed = true
		reply = okReply(msg.Action, map[string]any{
			"war": gdWarView(war), "fund": myGuild.Fund})

	case "gdWarScore":
		// Điểm từ client bị kẹp chặt (xem đầu file); điểm thật từ
		// battle/PvP/boss đi qua gdWarScoreLocked nội bộ khi tích hợp.
		if !needGuild() {
			return fail("no_guild")
		}
		war := store.Wars[in.WarID]
		if war == nil {
			war = store.Wars[in.ID]
		}
		if war == nil || war.State != "active" {
			return fail("war_not_active")
		}
		if war.Attacker != myGuild.Name && war.Defender != myGuild.Name {
			return fail("not_participant")
		}
		if p.area != war.Area {
			return fail("wrong_area")
		}
		if me.WarScoreAt > now.Add(-60*time.Second).UnixMilli() {
			return fail("score_cooldown")
		}
		points := in.Points
		if points < 1 {
			points = 1
		}
		if points > 10 {
			points = 10
		}
		me.WarScoreAt = now.UnixMilli()
		gdApplyWarScoreLocked(store, war, myGuild.Name, myName, points, now)
		changed = true
		reply = okReply(msg.Action, map[string]any{"war": gdWarView(war)})

	case "gdWars":
		rows := []map[string]any{}
		for _, war := range store.Wars {
			if in.Kind == "mine" && acc.Guild != "" &&
				war.Attacker != acc.Guild && war.Defender != acc.Guild {
				continue
			}
			rows = append(rows, gdWarView(war))
		}
		sort.Slice(rows, func(i, j int) bool {
			return rows[i]["createdAt"].(int64) > rows[j]["createdAt"].(int64)
		})
		if len(rows) > 50 {
			rows = rows[:50]
		}
		reply = okReply(msg.Action, map[string]any{"wars": rows})

	default:
		return errReply(msg.Action, "unknown_action"), nil
	}
	return finish()
}

func gdWarView(war *gdWar) map[string]any {
	return map[string]any{
		"id": war.ID, "attacker": war.Attacker, "defender": war.Defender,
		"area": war.Area, "areaLabel": gdAreas[war.Area],
		"state": war.State, "stake": war.Stake,
		"scoreA": war.ScoreA, "scoreD": war.ScoreD,
		"createdAt": war.CreatedAt, "endsAt": war.EndsAt,
		"winner": war.Winner,
	}
}

func gdValidItemID(itemID string) bool {
	if itemID == "" || len(itemID) > 40 {
		return false
	}
	for _, r := range itemID {
		if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-') {
			return false
		}
	}
	return true
}

func gdJoinCheckLocked(ext *gdGuildExt, acc *account, now time.Time) string {
	if until := ext.Bans[acc.Name]; until > now.UnixMilli() {
		return "banned"
	}
	if clampLevel(acc.Level) < ext.MinLevel {
		return "level_low"
	}
	if len(ext.Members) >= gdMemberCap(gdLevelOf(ext), ext.HQLevel) {
		return "guild_full"
	}
	return ""
}

func gdAddMemberLocked(h *hub, store *gdStore, g *guild, ext *gdGuildExt,
	name string, now time.Time) {
	if !containsStr(g.Members, name) {
		g.Members = append(g.Members, name)
	}
	ext.Members[name] = &gdMember{Name: name, Role: "member",
		JoinedAt: now.UnixMilli(), Claimed: map[string]string{}}
	if acc, _ := h.accountByNameLocked(name); acc != nil {
		acc.Guild = g.Name
	}
	// Đơn/mời của người này vào bang coi như xong.
	for _, app := range ext.Apps {
		if app.Name == name && app.Status == "pending" {
			app.Status = "approved"
		}
	}
	for _, inv := range ext.Invites {
		if inv.To == name && inv.Status == "pending" {
			inv.Status = "accepted"
		}
	}
	gdLogLocked(ext, now, "member", name, "", 0, "", 0, name+" gia nhập bang")
}

func gdRemoveMemberLocked(h *hub, g *guild, ext *gdGuildExt, name string,
	now time.Time, how string) {
	delete(ext.Members, name)
	g.Members = removeStr(g.Members, name)
	g.Officers = removeStr(g.Officers, name)
	if acc, _ := h.accountByNameLocked(name); acc != nil && acc.Guild == g.Name {
		acc.Guild = ""
	}
	gdLogLocked(ext, now, "member", name, "", 0, "", 0, name+" "+how)
}

// gdDissolveLocked: giải tán (distribute=true: quỹ chia đều thành viên,
// kho về bang chủ, hoàn ký quỹ chiến chờ, thả khu vực). Gọi khi leader
// giải tán hoặc thành viên cuối rời bang.
func gdDissolveLocked(h *hub, store *gdStore, g *guild, ext *gdGuildExt,
	now time.Time, distribute bool) {
	members := []string{}
	for name := range ext.Members {
		members = append(members, name)
	}
	if distribute && len(members) > 0 {
		share := g.Fund / int64(len(members))
		remainder := g.Fund - share*int64(len(members))
		for _, name := range members {
			if acc, _ := h.accountByNameLocked(name); acc != nil {
				acc.Cash += share
				if name == g.Leader {
					acc.Cash += remainder
					if acc.Inventory == nil {
						acc.Inventory = map[string]int{}
					}
					for item, qty := range ext.Warehouse {
						acc.Inventory[item] += qty
					}
				}
				acc.Guild = ""
			}
		}
	}
	for _, war := range store.Wars {
		if war.State != "pending" && war.State != "active" {
			continue
		}
		if war.Attacker == g.Name || war.Defender == g.Name {
			// Hoàn ký quỹ cho bên còn lại (bên giải tán mất phần đã ký
			// nếu chiến đang active; pending thì hoàn cả hai phía còn).
			other := war.Defender
			if other == g.Name {
				other = war.Attacker
			}
			if og := h.guilds[other]; og != nil && war.State == "active" {
				og.Fund += war.Stake * 2
			} else if og := h.guilds[war.Attacker]; og != nil &&
				war.Attacker != g.Name {
				og.Fund += war.Stake
			}
			war.State = "cancelled"
			war.RewardPaid = true
		}
	}
	for area, terr := range store.Territories {
		if terr.Owner == g.Name {
			delete(store.Territories, area)
		}
	}
	for _, name := range members {
		gdNotifyLocked(store, name, "guild_disband", g.Leader, g.Name,
			"Bang "+g.Name+" đã giải tán", now)
	}
	delete(h.guilds, g.Name)
	delete(store.Guilds, g.Name)
	socMu.Lock()
	socStore := socLoadLocked()
	delete(socStore.GuildPro, g.Name)
	socSaveLocked()
	socMu.Unlock()
}

func gdMyPendingLocked(store *gdStore, myName string) ([]map[string]any, []map[string]any) {
	apps := []map[string]any{}
	invites := []map[string]any{}
	for guildName, ext := range store.Guilds {
		for _, app := range ext.Apps {
			if app.Name == myName && app.Status == "pending" {
				apps = append(apps, map[string]any{
					"id": app.ID, "guild": guildName, "ts": app.TS})
			}
		}
		for _, inv := range ext.Invites {
			if inv.To == myName && inv.Status == "pending" {
				invites = append(invites, map[string]any{
					"id": inv.ID, "guild": guildName, "from": inv.From,
					"ts": inv.TS, "expires": inv.Expires})
			}
		}
	}
	return apps, invites
}

func gdLevelUpPushes(h *hub, ext *gdGuildExt, level int) []outMsg {
	tierName, _ := gdTier(level)
	return h.gdGuildPushLocked(ext, map[string]any{
		"event": "gdLevelUp", "level": level, "tier": tierName,
		"text": "Bang lên cấp " + strconv.Itoa(level) + " (" + tierName + ")!"})
}

// gdApplyWarScoreLocked: cộng điểm chiến (đã validate ở caller).
func gdApplyWarScoreLocked(store *gdStore, war *gdWar, guildName, playerName string,
	points int, now time.Time) {
	if war.Attacker == guildName {
		war.ScoreA += points
	} else {
		war.ScoreD += points
	}
	if war.Parts == nil {
		war.Parts = map[string]int{}
	}
	war.Parts[playerName] += points
	if terr := store.Territories[war.Area]; terr != nil {
		if terr.Points == nil {
			terr.Points = map[string]int{}
		}
		terr.Points[guildName] += points
	}
	if ext := store.Guilds[guildName]; ext != nil {
		gdQuestProgressInner(ext, "war", int64(points), now)
		if m := ext.Members[playerName]; m != nil {
			m.Points += points
		}
	}
}

// gdWarScoreLocked: điểm nối nội bộ cho battle/PvP/boss khi tích hợp —
// cộng điểm cho bang của người chơi trong mọi chiến đang active của
// bang đó tại khu `area`. Tự lấy gdMu, gọi dưới hub.mu.
func (h *hub) gdWarScoreLocked(acc *account, area string, points int, now time.Time) {
	if acc == nil || acc.Guild == "" || points <= 0 {
		return
	}
	gdMu.Lock()
	defer gdMu.Unlock()
	store := gdLoadLocked()
	gdExpireLocked(h, store, now)
	for _, war := range store.Wars {
		if war.State == "active" && war.Area == area &&
			(war.Attacker == acc.Guild || war.Defender == acc.Guild) {
			gdApplyWarScoreLocked(store, war, acc.Guild, acc.Name, points, now)
		}
	}
	gdSaveLocked()
}

// gdExpireLocked: hết hạn đơn/mời/chiến chờ (hoàn ký quỹ), kết thúc
// chiến tới hạn và trả thưởng. Chạy lười đầu mỗi gd* dưới gdMu+hub.mu.
func gdExpireLocked(h *hub, store *gdStore, now time.Time) {
	changed := false
	for _, ext := range store.Guilds {
		for _, app := range ext.Apps {
			if app.Status == "pending" &&
				now.UnixMilli()-app.TS > gdApplyTTL.Milliseconds() {
				app.Status = "expired"
				changed = true
			}
		}
		for _, inv := range ext.Invites {
			if inv.Status == "pending" && inv.Expires < now.UnixMilli() {
				inv.Status = "expired"
				changed = true
			}
		}
	}
	for _, war := range store.Wars {
		switch war.State {
		case "pending":
			if now.UnixMilli()-war.CreatedAt > gdWarAcceptTTL.Milliseconds() {
				war.State = "expired"
				if atkG := h.guilds[war.Attacker]; atkG != nil {
					atkG.Fund += war.Stake
				}
				changed = true
			}
		case "active":
			if war.EndsAt > 0 && now.UnixMilli() >= war.EndsAt {
				gdSettleWarLocked(h, store, war, now)
				changed = true
			}
		}
	}
	if changed {
		gdSaveLocked()
		h.markDirtyLocked()
	}
}

// gdSettleWarLocked: chốt chiến — thắng nhận 90% tổng ký quỹ (10% phí
// đốt), EXP bang, thắng/thua/hòa, chủ khu = bên thắng (hòa giữ chủ cũ),
// bảo vệ khu 24h. Idempotent qua RewardPaid.
func gdSettleWarLocked(h *hub, store *gdStore, war *gdWar, now time.Time) {
	if war.RewardPaid {
		war.State = "done"
		return
	}
	war.RewardPaid = true
	war.State = "done"
	atkG, defG := h.guilds[war.Attacker], h.guilds[war.Defender]
	var atkExt, defExt *gdGuildExt
	if atkG != nil {
		atkExt = gdEnsureExtLocked(store, atkG, now)
	}
	if defG != nil {
		defExt = gdEnsureExtLocked(store, defG, now)
	}
	pot := war.Stake * 2
	prize := pot * 9 / 10
	switch {
	case war.ScoreA > war.ScoreD:
		war.Winner = war.Attacker
		if atkG != nil {
			atkG.Fund += prize
		}
		if atkExt != nil {
			atkExt.Wins++
			atkExt.WarPoints += war.ScoreA
			gdAddEXPLocked(atkExt, 500)
			gdLogLocked(atkExt, now, "war", "", war.Defender, prize, "", 0,
				"Thắng chiến bang "+war.Defender+" tại "+gdAreas[war.Area])
		}
		if defExt != nil {
			defExt.Losses++
			defExt.WarPoints += war.ScoreD
			gdAddEXPLocked(defExt, 100)
		}
		gdCaptureTerritoryLocked(store, war, war.Attacker, now)
	case war.ScoreD > war.ScoreA:
		war.Winner = war.Defender
		if defG != nil {
			defG.Fund += prize
		}
		if defExt != nil {
			defExt.Wins++
			defExt.WarPoints += war.ScoreD
			gdAddEXPLocked(defExt, 500)
			gdLogLocked(defExt, now, "war", "", war.Attacker, prize, "", 0,
				"Thắng chiến bang "+war.Attacker+" tại "+gdAreas[war.Area])
		}
		if atkExt != nil {
			atkExt.Losses++
			atkExt.WarPoints += war.ScoreA
			gdAddEXPLocked(atkExt, 100)
		}
		gdCaptureTerritoryLocked(store, war, war.Defender, now)
	default:
		// Hòa: hoàn mỗi bên 45% tổng (phí 10% vẫn đốt), giữ chủ khu cũ.
		if atkG != nil {
			atkG.Fund += pot * 45 / 100
		}
		if defG != nil {
			defG.Fund += pot * 45 / 100
		}
		if atkExt != nil {
			atkExt.Draws++
			atkExt.WarPoints += war.ScoreA
		}
		if defExt != nil {
			defExt.Draws++
			defExt.WarPoints += war.ScoreD
		}
	}
	for _, ext := range []*gdGuildExt{atkExt, defExt} {
		if ext == nil {
			continue
		}
		for name := range ext.Members {
			gdNotifyLocked(store, name, "guild_war", "", ext.Name,
				"Chiến bang kết thúc: "+war.Attacker+" "+
					strconv.Itoa(war.ScoreA)+"-"+strconv.Itoa(war.ScoreD)+
					" "+war.Defender, now)
		}
	}
}

func gdCaptureTerritoryLocked(store *gdStore, war *gdWar, owner string, now time.Time) {
	terr := store.Territories[war.Area]
	if terr == nil {
		terr = &gdTerritory{Area: war.Area, Points: map[string]int{}}
		store.Territories[war.Area] = terr
	}
	terr.Owner = owner
	terr.Since = now.UnixMilli()
	terr.DefenseUntil = now.Add(24 * time.Hour).UnixMilli()
}
