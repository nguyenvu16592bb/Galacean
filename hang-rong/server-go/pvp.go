package main

// pvp.go — FULL PvP COMBAT SYSTEM PRO (module file mới, cùng server Go).
//
// KIẾN TRÚC MỘT SERVER: module này chạy trong cùng tiến trình/port 8084,
// cùng WebSocket, cùng account/token/session/save với game chính. Không
// Node riêng, không port riêng. Lưu bền PvP bằng snapshot JSON riêng
// (PVP_DATA_FILE, mặc định ./hangrong-pvp.json); schema PostgreSQL giao
// dạng docs/pvp/schema.sql, server hiện KHÔNG chạy Postgres.
//
// ĐIỂM NỐI CẦN PHÊ DUYỆT (ràng buộc phase này: không sửa file cũ):
// main.go tạo mux cục bộ + social.go dispatch switch cố định + tickLoop/
// disconnect nằm trong file cũ, nên file mới không tự đăng ký được handler.
// Cần 5 điểm nối tối thiểu ở file cũ (xem docs/pvp/INTEGRATION.md):
//  1. mux.HandleFunc("/pvp/", h.handlePvPHTTP)
//  2. social dispatch: case pvp* -> h.socialPvP(p, msg, now)
//  3. tickLoop gọi h.pvpTickLocked(now) + gửi pushes
//  4. disconnect gọi h.pvpDisconnectLocked(p, now)
//  5. static cho phép mapgame/pvp-*.js (file phẳng đã được phép sẵn)
// Chưa có phê duyệt thì KHÔNG tự sửa file cũ; logic dưới đây vẫn biên dịch
// + go test trực tiếp được để chứng minh combat/rank/thưởng đúng.

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"os"
	"sort"
	"strings"
	"time"
)

// ---------- Skill data-driven (12 nhóm, sửa số không sửa core) ----------

type pvpSkill struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Group       string  `json:"group"` // basic|heavy|combo|dash|aoe|control|buff|heal|guard|counter|ultimate|taunt
	DamageMul   float64 `json:"damageMul"`
	Range       float64 `json:"range"`
	AngleDeg    float64 `json:"angleDeg"`
	CooldownMs  int     `json:"cooldownMs"`
	EnergyCost  int     `json:"energyCost"`
	StaminaCost int     `json:"staminaCost"`
	Effect      string  `json:"effect"` // ""|stun|root|launch|knockback|guardBreak|slow|heal|shield|speed
	EffectMs    int     `json:"effectMs"`
	Knockback   float64 `json:"knockback"`
	MaxTargets  int     `json:"maxTargets"`
	HitboxR     float64 `json:"hitboxR"`
	Anim        string  `json:"anim"`
}

var pvpSkills = []pvpSkill{
	{"punch1", "Đấm thẳng", "basic", 1.0, 1.9, 120, 420, 0, 6, "", 0, 0.3, 1, 0.55, "Attack1"},
	{"punch2", "Đấm móc", "combo", 1.1, 1.9, 120, 420, 0, 6, "", 0, 0.3, 1, 0.55, "Attack2"},
	{"punch3", "Đấm xoáy", "combo", 1.25, 2.0, 150, 480, 5, 8, "knockback", 0, 0.8, 2, 0.6, "Attack3"},
	{"kick1", "Đá quét", "basic", 1.35, 2.2, 130, 750, 0, 11, "slow", 1200, 0.5, 2, 0.65, "Attack4"},
	{"kick2", "Đá bay", "combo", 1.5, 2.4, 110, 850, 8, 13, "launch", 700, 1.1, 1, 0.6, "Attack5"},
	{"heavy", "Chưởng nặng", "heavy", 1.9, 2.1, 100, 1600, 15, 18, "guardBreak", 0, 1.4, 1, 0.7, "Heavy"},
	{"dashStrike", "Lướt đánh", "dash", 1.2, 3.2, 90, 2200, 12, 10, "", 0, 0.6, 1, 0.6, "Skill"},
	{"spin", "Xoay ghế nhựa", "aoe", 1.4, 2.6, 360, 3200, 20, 16, "knockback", 0, 1.2, 5, 0.9, "Skill"},
	{"slam", "Đập bàn chợ", "aoe", 1.7, 2.8, 360, 4200, 26, 20, "stun", 900, 0.8, 5, 1.0, "Heavy"},
	{"stunPalm", "Điểm huyệt", "control", 0.8, 1.8, 100, 5000, 22, 12, "stun", 1400, 0.2, 1, 0.5, "Skill"},
	{"rootTrap", "Trói dây thừng", "control", 0.6, 2.6, 80, 6000, 24, 12, "root", 1800, 0, 1, 0.55, "Skill"},
	{"uppercut", "Hất tung", "control", 1.3, 1.9, 110, 3800, 18, 14, "launch", 900, 0.7, 1, 0.6, "Heavy"},
	{"healTea", "Trà đá hồi sức", "heal", 0, 0, 0, 9000, 30, 0, "heal", 0, 0, 0, 0, "Skill"},
	{"shieldUmbrella", "Dù che chợ", "buff", 0, 0, 0, 11000, 26, 0, "shield", 6000, 0, 0, 0, "Block"},
	{"speedSandals", "Dép tổ ong thần tốc", "buff", 0, 0, 0, 10000, 20, 0, "speed", 5000, 0, 0, 0, "Run"},
	{"guard", "Đỡ đòn", "guard", 0, 0, 0, 900, 0, 8, "", 700, 0, 0, 0, "Block"},
	{"parry", "Phản đòn", "counter", 0, 0, 0, 2400, 10, 10, "", 350, 0, 0, 0, "Parry"},
	{"dodge", "Né lăn", "dash", 0, 0, 0, 1300, 0, 13, "", 450, 0, 0, 0, "Dodge"},
	{"counterStrike", "Phản kích", "counter", 1.6, 2.2, 130, 3000, 16, 12, "knockback", 0, 1.0, 1, 0.65, "Skill"},
	{"ultimate", "Tuyệt chiêu Chợ Lớn", "ultimate", 2.6, 3.0, 360, 12000, 60, 26, "launch", 1000, 1.8, 6, 1.1, "Skill"},
	{"taunt", "Khiêu khích", "taunt", 0, 4, 360, 4000, 0, 0, "", 0, 0, 0, 0, "Taunt"},
	{"jumpAttack", "Nhảy chém", "dash", 1.45, 2.3, 120, 2600, 14, 14, "knockback", 0, 0.9, 2, 0.65, "AirAttack"},
	{"sweep", "Quét trụ", "heavy", 1.55, 2.3, 180, 2800, 16, 16, "root", 700, 0.5, 3, 0.75, "Heavy"},
	{"rage", "Nổi giận chợ cá", "buff", 0, 0, 0, 14000, 34, 0, "speed", 6000, 0, 0, 0, "Taunt"},
}

func pvpSkillByID(id string) (pvpSkill, bool) {
	for _, s := range pvpSkills {
		if s.ID == id {
			return s, true
		}
	}
	return pvpSkill{}, false
}

// ---------- Chế độ / map / rank ----------

type pvpModeDef struct {
	maxPlayers int
	teamSize   int // 0 = không đội
	targetKO   int
	respawn    bool
	ranked     bool
	reward     int64
}

var pvpModes = map[string]pvpModeDef{
	"duel":     {2, 0, 1, false, false, 30000},
	"friendly": {2, 0, 1, false, false, 0},
	"ranked":   {2, 0, 2, true, true, 40000},
	"team2":    {4, 2, 5, true, false, 25000},
	"team3":    {6, 3, 6, true, false, 25000},
	"guild":    {6, 3, 6, true, true, 30000},
	"ffa":      {8, 0, 3, true, false, 30000},
	"survival": {8, 0, 0, false, false, 35000},
	"practice": {1, 0, 1, false, false, 5000},
	"training": {1, 0, 0, false, false, 0},
}

var pvpMaps = []string{"vo-lam", "san-thanh", "rung-truc", "dinh-nui",
	"san-chua", "vo-dai-co", "bang-hoi", "giai-dau"}

func pvpRankTier(mmr int) string {
	switch {
	case mmr >= 2400:
		return "Challenger"
	case mmr >= 2100:
		return "Grandmaster"
	case mmr >= 1900:
		return "Master"
	case mmr >= 1700:
		return "Diamond"
	case mmr >= 1500:
		return "Platinum"
	case mmr >= 1300:
		return "Gold"
	case mmr >= 1150:
		return "Silver"
	default:
		return "Bronze"
	}
}

// ---------- Trạng thái ----------

type pvpProfile struct {
	Name        string   `json:"name"`
	MMR         int      `json:"mmr"`
	Wins        int      `json:"wins"`
	Losses      int      `json:"losses"`
	Draws       int      `json:"draws"`
	KOs         int      `json:"kos"`
	Deaths      int      `json:"deaths"`
	DamageDealt int64    `json:"damageDealt"`
	BestCombo   int      `json:"bestCombo"`
	Season      int      `json:"season"`
	Enabled     bool     `json:"enabled"`
	History     []string `json:"history"`
}

type pvpFighter struct {
	p           *player // nil = NPC practice/training
	npcName     string
	x, z, yaw   float64
	stats       battleStats
	hp, maxHp   float64
	energy      float64
	stamina     float64
	team        int
	ready       bool
	spectator   bool
	state       string // idle|attack|block|parry|dodge|hit|stun|root|launch|dead|victory
	stateUntil  time.Time
	comboStep   int
	comboUntil  time.Time
	comboCount  int
	comboScore  int
	comboMoves  map[string]int
	teamCombo   int
	cooldowns   map[string]time.Time
	guardUntil  time.Time
	parryUntil  time.Time
	dodgeUntil  time.Time
	stunUntil   time.Time
	rootUntil   time.Time
	shield      float64
	shieldUntil time.Time
	speedUntil  time.Time
	ko, deaths  int
	assists     int
	score       int
	dmgDealt    float64
	dead        bool
	eliminated  bool
	respawnAt   time.Time
	lastSeq     int64
	lastInputAt time.Time
	lastHurtBy  map[string]time.Time
	afkWarned   bool
}

func (f *pvpFighter) id() string {
	if f.p != nil {
		return f.p.id
	}
	return "npc:" + f.npcName
}
func (f *pvpFighter) name() string {
	if f.p != nil {
		return f.p.name
	}
	return f.npcName
}

type pvpRoom struct {
	code        string
	mode        string
	mapID       string
	private     bool
	password    string
	phase       string // waiting|countdown|fighting|finished
	hostID      string
	fighters    map[string]*pvpFighter
	order       []string
	createdAt   time.Time
	countdownAt time.Time
	startedAt   time.Time
	matchID     string
	feed        []string
	rewarded    map[string]bool
	winnerID    string
	winnerTeam  int
	zoneR       float64
	replay      []string
	lastTickAt  time.Time
}

type pvpChallenge struct {
	id     string
	fromID string
	toName string
	mode   string
	at     time.Time
}

type pvpEngine struct {
	rooms      map[string]*pvpRoom
	byPlayer   map[string]*pvpRoom
	profiles   map[string]*pvpProfile // khóa accountKey
	challenges map[string]*pvpChallenge
	blocks     map[string]map[string]bool // accountKey -> tên bị chặn
	rewards    map[string]bool            // idempotency keys
	reports    []map[string]any
	penalties  []map[string]any
	audit      []map[string]any
	queue      []string // session ids chờ matchmaking ranked/duel
	season     int
	config     map[string]any
	loaded     bool
}

var pvp = &pvpEngine{
	rooms: map[string]*pvpRoom{}, byPlayer: map[string]*pvpRoom{},
	profiles: map[string]*pvpProfile{}, challenges: map[string]*pvpChallenge{},
	blocks: map[string]map[string]bool{}, rewards: map[string]bool{},
	season: 1, config: map[string]any{"rewardMul": 1.0, "mmrK": 24.0},
}

func pvpDataFile() string {
	if f := os.Getenv("PVP_DATA_FILE"); f != "" {
		return f
	}
	return "./hangrong-pvp.json"
}

type pvpSnapshot struct {
	Profiles  map[string]*pvpProfile `json:"profiles"`
	Rewards   map[string]bool        `json:"rewards"`
	Reports   []map[string]any       `json:"reports"`
	Penalties []map[string]any       `json:"penalties"`
	Season    int                    `json:"season"`
	Config    map[string]any         `json:"config"`
}

func (e *pvpEngine) loadLocked() {
	if e.loaded {
		return
	}
	e.loaded = true
	data, err := os.ReadFile(pvpDataFile())
	if err != nil {
		return
	}
	var snap pvpSnapshot
	if json.Unmarshal(data, &snap) == nil {
		if snap.Profiles != nil {
			e.profiles = snap.Profiles
		}
		if snap.Rewards != nil {
			e.rewards = snap.Rewards
		}
		e.reports, e.penalties = snap.Reports, snap.Penalties
		if snap.Season > 0 {
			e.season = snap.Season
		}
		if snap.Config != nil {
			e.config = snap.Config
		}
	}
}

func (e *pvpEngine) saveLocked() {
	snap := pvpSnapshot{Profiles: e.profiles, Rewards: e.rewards,
		Reports: e.reports, Penalties: e.penalties, Season: e.season, Config: e.config}
	data, err := json.Marshal(snap)
	if err != nil {
		return
	}
	tmp := pvpDataFile() + ".tmp"
	if os.WriteFile(tmp, data, 0o600) == nil {
		_ = os.Rename(tmp, pvpDataFile())
	}
}

func (e *pvpEngine) profileLocked(p *player) *pvpProfile {
	e.loadLocked()
	prof, ok := e.profiles[p.accountKey]
	if !ok {
		prof = &pvpProfile{Name: p.name, MMR: 1000, Season: e.season, Enabled: true}
		e.profiles[p.accountKey] = prof
	}
	prof.Name = p.name
	if prof.Season != e.season { // mùa mới: MMR mềm về 1000
		prof.MMR = 1000 + (prof.MMR-1000)/2
		prof.Season = e.season
	}
	return prof
}

// ---------- Phòng / trận ----------

func pvpRoomCode() string {
	const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
	b := make([]byte, 6)
	for i := range b {
		b[i] = alphabet[int(time.Now().UnixNano()>>uint(i*7))%len(alphabet)]
	}
	return string(b)
}

func (h *hub) pvpNewRoomLocked(p *player, mode, mapID string, private bool, password string, now time.Time) *pvpRoom {
	if _, ok := pvpModes[mode]; !ok {
		mode = "duel"
	}
	validMap := false
	for _, m := range pvpMaps {
		if m == mapID {
			validMap = true
		}
	}
	if !validMap {
		mapID = pvpMaps[0]
	}
	code := pvpRoomCode()
	for pvp.rooms[code] != nil {
		code = pvpRoomCode()
	}
	r := &pvpRoom{code: code, mode: mode, mapID: mapID, private: private || password != "",
		password: password, phase: "waiting", hostID: p.id,
		fighters: map[string]*pvpFighter{}, createdAt: now,
		rewarded: map[string]bool{}, winnerTeam: -1, zoneR: 26}
	pvp.rooms[code] = r
	return r
}

func (r *pvpRoom) addFeed(s string) {
	r.feed = append(r.feed, s)
	if len(r.feed) > 30 {
		r.feed = r.feed[len(r.feed)-30:]
	}
	r.replay = append(r.replay, s)
	if len(r.replay) > 500 {
		r.replay = r.replay[len(r.replay)-500:]
	}
}

func (h *hub) pvpJoinLocked(p *player, r *pvpRoom, stats battleStats, team int, spectator bool, now time.Time) string {
	def := pvpModes[r.mode]
	if pvp.byPlayer[p.id] != nil {
		return "already_in_room"
	}
	active := 0
	teamCount := [2]int{}
	for _, f := range r.fighters {
		if !f.spectator {
			active++
			if f.team == 0 || f.team == 1 {
				teamCount[f.team]++
			}
		}
	}
	if !spectator && active >= def.maxPlayers {
		return "room_full"
	}
	if def.teamSize > 0 && !spectator {
		if team < 0 || team > 1 || teamCount[team] >= def.teamSize {
			team = 0
			if teamCount[1] < teamCount[0] {
				team = 1
			}
			if teamCount[team] >= def.teamSize {
				return "team_full"
			}
		}
	} else {
		team = -1
	}
	stats = stats.clamped()
	if stats.Health < 50 {
		stats.Health = 100
	}
	spawnX := float64(len(r.order)%4-1) * 3
	if team == 1 {
		spawnX = 6
	} else if team == 0 {
		spawnX = -6
	}
	f := &pvpFighter{p: p, x: spawnX, z: 1, yaw: math.Pi / 2, stats: stats,
		hp: stats.Health, maxHp: stats.Health, energy: 50, stamina: 100,
		team: team, spectator: spectator, state: "idle",
		cooldowns: map[string]time.Time{}, lastHurtBy: map[string]time.Time{},
		lastInputAt: now}
	if team == 1 {
		f.yaw = -math.Pi / 2
	}
	r.fighters[p.id] = f
	r.order = append(r.order, p.id)
	pvp.byPlayer[p.id] = r
	p.x, p.z, p.yaw = f.x, f.z, f.yaw
	p.hasMoved = false
	r.addFeed(fmt.Sprintf("👋 %s vào phòng%s", p.name, map[bool]string{true: " (khán giả)", false: ""}[spectator]))
	if r.mode == "practice" || r.mode == "training" {
		h.pvpAddNpcLocked(r, now)
	}
	h.pvpMaybeStartLocked(r, now)
	return ""
}

func (h *hub) pvpAddNpcLocked(r *pvpRoom, now time.Time) {
	if r.fighters["npc:Bao Cát"] != nil {
		return
	}
	hp := 220.0
	if r.mode == "training" {
		hp = 9999
	}
	npc := &pvpFighter{npcName: "Bao Cát", x: 3, z: 1, yaw: -math.Pi / 2,
		stats: battleStats{Damage: 14, Defense: 8, Health: hp},
		hp:    hp, maxHp: hp, energy: 50, stamina: 100, team: -1, state: "idle",
		cooldowns: map[string]time.Time{}, lastHurtBy: map[string]time.Time{}, lastInputAt: now}
	r.fighters[npc.id()] = npc
	r.order = append(r.order, npc.id())
}

func (h *hub) pvpMaybeStartLocked(r *pvpRoom, now time.Time) {
	if r.phase != "waiting" {
		return
	}
	def := pvpModes[r.mode]
	active, ready := 0, 0
	for _, f := range r.fighters {
		if f.spectator {
			continue
		}
		active++
		if f.ready || f.p == nil {
			ready++
		}
	}
	need := def.maxPlayers
	if r.mode == "ffa" || r.mode == "survival" {
		need = 2 // FFA/sinh tồn bắt đầu từ 2, người khác vào giữa trận
	}
	if active >= need && ready >= active {
		r.phase = "countdown"
		r.countdownAt = now.Add(3 * time.Second)
		r.addFeed("⏳ Đếm ngược 3 giây…")
	}
}

func (h *hub) pvpStartLocked(r *pvpRoom, now time.Time) {
	r.phase = "fighting"
	r.startedAt = now
	r.matchID = randID("pvp-")
	for _, f := range r.fighters {
		f.hp, f.energy, f.stamina = f.maxHp, 50, 100
		f.dead, f.eliminated = false, false
		f.state = "idle"
	}
	r.addFeed("🥊 Bắt đầu!")
}

func (r *pvpRoom) sameSide(a, b *pvpFighter) bool {
	if a == b {
		return true
	}
	def := pvpModes[r.mode]
	return def.teamSize > 0 && a.team >= 0 && a.team == b.team
}

// ---------- Sát thương / hitbox ----------

// pvpDamage: công thức minh bạch, server quyết. Trả (dmg, crit, evaded).
func (h *hub) pvpDamage(atk, def *pvpFighter, skill pvpSkill) (float64, bool, bool) {
	accuracy := 0.92 + math.Min(0.06, atk.stats.Intelligence*0.0002)
	evasion := math.Min(0.18, def.stats.Beauty*0.0006)
	if h.rng.Float64() > accuracy-evasion {
		return 0, false, true
	}
	dmg := atk.stats.Damage*skill.DamageMul - def.stats.Defense*0.55
	dmg *= 0.92 + h.rng.Float64()*0.16
	crit := h.rng.Float64() < math.Min(0.3, 0.05+atk.stats.Intelligence*0.0008)
	if crit {
		dmg *= 1.6
	}
	if dmg < 1 {
		dmg = 1
	}
	if dmg > 90 {
		dmg = 90
	}
	return dmg, crit, false
}

func pvpSegmentBlocked(x1, z1, x2, z2 float64) bool {
	for _, o := range arenaObstacles {
		// o = {cx, cz, halfW, halfD}; slab test đoạn thẳng vs AABB.
		minX, maxX := o[0]-o[2], o[0]+o[2]
		minZ, maxZ := o[1]-o[3], o[1]+o[3]
		dx, dz := x2-x1, z2-z1
		t0, t1 := 0.0, 1.0
		ok := true
		for _, axis := range [][4]float64{{x1, dx, minX, maxX}, {z1, dz, minZ, maxZ}} {
			start, d, lo, hi := axis[0], axis[1], axis[2], axis[3]
			if math.Abs(d) < 1e-9 {
				if start < lo || start > hi {
					ok = false
				}
				continue
			}
			ta, tb := (lo-start)/d, (hi-start)/d
			if ta > tb {
				ta, tb = tb, ta
			}
			t0, t1 = math.Max(t0, ta), math.Min(t1, tb)
			if t0 > t1 {
				ok = false
			}
		}
		if ok && t1 > 0.05 && t0 < 0.95 {
			return true
		}
	}
	return false
}

// pvpAttackLocked: validate cooldown/energy/stamina/tầm/góc/vật cản,
// áp sát thương server-side. Client gửi damage/hp đều bị bỏ qua.
func (h *hub) pvpAttackLocked(r *pvpRoom, atk *pvpFighter, skillID string, now time.Time) map[string]any {
	skill, ok := pvpSkillByID(skillID)
	if !ok {
		return map[string]any{"ok": false, "reason": "unknown_skill"}
	}
	if r.phase != "fighting" || atk.dead || atk.spectator {
		return map[string]any{"ok": false, "reason": "not_fighting"}
	}
	if now.Before(atk.stunUntil) {
		return map[string]any{"ok": false, "reason": "stunned"}
	}
	if cd, seen := atk.cooldowns[skillID]; seen && now.Before(cd) {
		return map[string]any{"ok": false, "reason": "cooldown",
			"cooldownMs": cd.Sub(now).Milliseconds()}
	}
	if atk.energy < float64(skill.EnergyCost) {
		return map[string]any{"ok": false, "reason": "no_energy"}
	}
	if atk.stamina < float64(skill.StaminaCost) {
		return map[string]any{"ok": false, "reason": "no_stamina"}
	}
	// Combo 2-5 hit: basic/combo nối chuỗi trong cửa sổ 900ms, spam ngoài
	// cửa sổ bị reset; đòn basic tự chuyển bước combo.
	if skill.Group == "basic" || skill.Group == "combo" {
		if now.After(atk.comboUntil) {
			atk.comboStep = 0
		}
		atk.comboStep++
		if atk.comboStep > 5 {
			atk.comboStep = 1
		}
		atk.comboUntil = now.Add(900 * time.Millisecond)
		skill.DamageMul *= 1 + float64(atk.comboStep-1)*0.06
	}
	atk.cooldowns[skillID] = now.Add(time.Duration(skill.CooldownMs) * time.Millisecond)
	atk.energy -= float64(skill.EnergyCost)
	atk.stamina -= float64(skill.StaminaCost)
	atk.state, atk.stateUntil = "attack", now.Add(350*time.Millisecond)
	atk.lastInputAt = now

	// Kỹ năng tự thân: hồi máu/khiên/tốc độ/khiêu khích.
	switch skill.Effect {
	case "heal":
		heal := atk.maxHp * 0.25
		atk.hp = math.Min(atk.maxHp, atk.hp+heal)
		return map[string]any{"ok": true, "skill": skillID, "healed": math.Round(heal)}
	case "shield":
		atk.shield = 40
		atk.shieldUntil = now.Add(time.Duration(skill.EffectMs) * time.Millisecond)
		return map[string]any{"ok": true, "skill": skillID, "shield": 40}
	case "speed":
		atk.speedUntil = now.Add(time.Duration(skill.EffectMs) * time.Millisecond)
		return map[string]any{"ok": true, "skill": skillID, "speed": true}
	}
	if skill.Group == "taunt" {
		r.addFeed(fmt.Sprintf("😜 %s khiêu khích!", atk.name()))
		return map[string]any{"ok": true, "skill": skillID}
	}

	type target struct {
		f    *pvpFighter
		dist float64
	}
	var targets []target
	blockedAny := false
	for _, id := range r.order {
		def := r.fighters[id]
		if def == nil || def.dead || def.spectator || r.sameSide(atk, def) {
			continue
		}
		dist := math.Hypot(def.x-atk.x, def.z-atk.z)
		if dist > skill.Range+skill.HitboxR+0.35 { // hurtbox thân ~0.35m
			continue
		}
		if skill.AngleDeg < 360 && dist > 0.9 {
			ang := math.Atan2(def.x-atk.x, def.z-atk.z)
			diff := math.Abs(normalizeYaw(ang - atk.yaw))
			if diff > skill.AngleDeg*math.Pi/360 {
				continue
			}
		}
		if pvpSegmentBlocked(atk.x, atk.z, def.x, def.z) {
			blockedAny = true
			continue
		}
		targets = append(targets, target{def, dist})
	}
	sort.Slice(targets, func(i, j int) bool { return targets[i].dist < targets[j].dist })
	if len(targets) > skill.MaxTargets {
		targets = targets[:skill.MaxTargets]
	}
	hits := []map[string]any{}
	for _, t := range targets {
		def := t.f
		if now.Before(def.dodgeUntil) {
			atk.comboCount, atk.comboScore = 0, 0 // tech/roll thoát chuỗi
			hits = append(hits, map[string]any{"id": def.id(), "dodged": true})
			continue
		}
		dmg, crit, evaded := h.pvpDamage(atk, def, skill)
		// Combo engine dùng chung: scaling theo hit, đa dạng nhóm đòn,
		// combo trên không, finisher máu thấp, tối thượng tích năng lượng.
		comboNotes := []string{}
		{
			if atk.comboMoves == nil {
				atk.comboMoves = map[string]int{}
			}
			dmg *= comboScaling(atk.comboCount)
			rep := atk.comboMoves[skill.Group]
			if rep == 0 {
				atk.comboScore += 18
				comboNotes = append(comboNotes, "branch")
			} else if rep == 1 {
				atk.comboScore += 10
			} else {
				atk.comboScore += 4
				comboNotes = append(comboNotes, "repeat")
			}
			atk.comboMoves[skill.Group]++
			atk.comboScore += 10 + (atk.comboCount+1)*2
			if def.state == "launch" && now.Before(def.stateUntil) {
				dmg *= 1.15
				atk.comboScore += 25
				comboNotes = append(comboNotes, "air")
			}
			if def.maxHp > 0 && def.hp/def.maxHp <= 0.25 && atk.comboCount >= 4 {
				dmg *= 1.5
				atk.comboScore += 60
				comboNotes = append(comboNotes, "finisher")
			}
			if skill.Group == "ultimate" {
				atk.comboScore += 80
				comboNotes = append(comboNotes, "ultimate")
			}
			for id, at := range def.lastHurtBy {
				if id != atk.id() && now.Sub(at) <= 2*time.Second {
					if mate := r.fighters[id]; mate != nil && r.sameSide(atk, mate) && mate != atk {
						atk.teamCombo++
						mate.teamCombo++
						atk.comboScore += 20
						comboNotes = append(comboNotes, "team-combo")
						break
					}
				}
			}
		}
		if evaded {
			hits = append(hits, map[string]any{"id": def.id(), "evaded": true})
			continue
		}
		parried := now.Before(def.parryUntil)
		if parried {
			atk.comboCount, atk.comboScore = 0, 0
			def.comboScore += 30
			// Phản đòn: người đỡ phản 50% sát thương, kẻ tấn công choáng ngắn.
			atk.hp -= dmg * 0.5
			atk.stunUntil = now.Add(600 * time.Millisecond)
			atk.state = "stun"
			hits = append(hits, map[string]any{"id": def.id(), "parried": true,
				"reflected": math.Round(dmg * 0.5)})
			if atk.hp <= 0 {
				h.pvpKOLocked(r, atk, def, now)
			}
			continue
		}
		if now.Before(def.guardUntil) && skill.Effect != "guardBreak" {
			dmg *= 0.3
		}
		if def.shield > 0 && now.Before(def.shieldUntil) {
			absorbed := math.Min(def.shield, dmg)
			def.shield -= absorbed
			dmg -= absorbed
		}
		def.hp -= dmg
		def.lastHurtBy[atk.id()] = now
		atk.dmgDealt += dmg
		atk.score += int(dmg)
		atk.comboCount++
		atk.energy = math.Min(100, atk.energy+6)
		def.state, def.stateUntil = "hit", now.Add(300*time.Millisecond)
		// Hiệu ứng khống chế + đẩy lùi (server đặt vị trí, chống xuyên biên).
		switch skill.Effect {
		case "stun":
			def.stunUntil = now.Add(time.Duration(skill.EffectMs) * time.Millisecond)
			def.state = "stun"
		case "root":
			def.rootUntil = now.Add(time.Duration(skill.EffectMs) * time.Millisecond)
			def.state = "root"
		case "launch":
			def.stunUntil = now.Add(time.Duration(skill.EffectMs) * time.Millisecond)
			def.state = "launch"
		}
		if skill.Knockback > 0 && t.dist > 0.01 {
			def.x, def.z = clampToWorld(
				def.x+(def.x-atk.x)/t.dist*skill.Knockback*0.4,
				def.z+(def.z-atk.z)/t.dist*skill.Knockback*0.4)
			if def.p != nil {
				def.p.x, def.p.z = def.x, def.z
				def.p.hasMoved = false
			}
		}
		hits = append(hits, map[string]any{"id": def.id(), "dmg": math.Round(dmg),
			"crit": crit, "hp": math.Max(0, math.Round(def.hp)),
			"combo": atk.comboCount, "comboScore": atk.comboScore,
			"comboRank": comboRankOf(atk.comboScore), "comboNotes": comboNotes})
		if def.hp <= 0 {
			h.pvpKOLocked(r, def, atk, now)
		}
	}
	if len(hits) == 0 {
		atk.comboCount, atk.comboScore = 0, 0
		atk.comboMoves = map[string]int{}
	}
	return map[string]any{"ok": true, "skill": skillID, "hits": hits,
		"miss": len(hits) == 0, "blockedByObstacle": blockedAny && len(hits) == 0,
		"comboStep": atk.comboStep}
}

func (h *hub) pvpKOLocked(r *pvpRoom, victim, killer *pvpFighter, now time.Time) {
	if victim.dead {
		return
	}
	victim.hp, victim.dead, victim.state = 0, true, "dead"
	victim.deaths++
	victim.comboCount, victim.comboScore = 0, 0
	def := pvpModes[r.mode]
	if killer != nil && killer != victim {
		killer.ko++
		killer.score += 100
		killer.energy = math.Min(100, killer.energy+20)
		if killer.p != nil {
			prof := pvp.profileLocked(killer.p)
			prof.KOs++
			if killer.comboCount > prof.BestCombo {
				prof.BestCombo = killer.comboCount
			}
		}
		for id, at := range victim.lastHurtBy {
			if id == killer.id() || now.Sub(at) > 6*time.Second {
				continue
			}
			if helper := r.fighters[id]; helper != nil && !r.sameSide(helper, victim) {
				helper.assists++
				helper.score += 25
			}
		}
		if rank := comboRankOf(killer.comboScore); rank != "" && killer.comboCount >= 4 {
			_, xp := comboRankReward(rank)
			killer.score += xp * 2
			r.addFeed(fmt.Sprintf("🏅 %s KO hạng %s (%d hit)!", killer.name(), rank, killer.comboCount))
		}
		r.addFeed(fmt.Sprintf("⭐ %s KO %s!", killer.name(), victim.name()))
	} else {
		r.addFeed(fmt.Sprintf("😵 %s bị loại!", victim.name()))
	}
	if victim.p != nil {
		pvp.profileLocked(victim.p).Deaths++
	}
	// Phân xử thắng thua.
	if def.teamSize > 0 {
		teamKO := [2]int{}
		for _, f := range r.fighters {
			if f.team == 0 || f.team == 1 {
				teamKO[f.team] += f.ko
			}
		}
		for team := 0; team < 2; team++ {
			if teamKO[team] >= def.targetKO {
				h.pvpFinishLocked(r, nil, team, "đủ KO đội", now)
				return
			}
		}
	} else if r.mode == "survival" {
		victim.eliminated = true
		alive := []*pvpFighter{}
		for _, f := range r.fighters {
			if !f.spectator && !f.dead {
				alive = append(alive, f)
			}
		}
		if len(alive) <= 1 {
			var winner *pvpFighter
			if len(alive) == 1 {
				winner = alive[0]
			}
			h.pvpFinishLocked(r, winner, -1, "người sống cuối cùng", now)
			return
		}
	} else if killer != nil && killer.ko >= def.targetKO && def.targetKO > 0 {
		h.pvpFinishLocked(r, killer, -1, "đủ KO", now)
		return
	}
	if def.respawn {
		victim.respawnAt = now.Add(4 * time.Second)
	} else if r.mode == "practice" && victim.p == nil {
		h.pvpFinishLocked(r, killer, -1, "thắng NPC luyện tập", now)
	} else if !def.respawn && def.teamSize == 0 && r.mode != "training" {
		h.pvpFinishLocked(r, killer, -1, "KO quyết định", now)
	}
}

// pvpFinishLocked: thưởng + MMR + lịch sử đúng 1 lần (idempotency key).
func (h *hub) pvpFinishLocked(r *pvpRoom, winner *pvpFighter, winnerTeam int, reason string, now time.Time) {
	if r.phase == "finished" {
		return
	}
	r.phase = "finished"
	r.winnerTeam = winnerTeam
	if winner != nil {
		r.winnerID = winner.id()
		winner.state = "victory"
	}
	def := pvpModes[r.mode]
	rewardMul, _ := pvp.config["rewardMul"].(float64)
	if rewardMul <= 0 {
		rewardMul = 1
	}
	isWinner := func(f *pvpFighter) bool {
		if winnerTeam >= 0 {
			return f.team == winnerTeam
		}
		return winner != nil && f == winner
	}
	// MMR Elo cho ranked/guild 1v1 hoặc đội (trung bình đội).
	avgMMR := func(team int) float64 {
		sum, n := 0.0, 0
		for _, f := range r.fighters {
			if f.p == nil || f.spectator {
				continue
			}
			if def.teamSize == 0 || f.team == team {
				sum += float64(pvp.profileLocked(f.p).MMR)
				n++
			}
		}
		if n == 0 {
			return 1000
		}
		return sum / float64(n)
	}
	for _, id := range r.order {
		f := r.fighters[id]
		if f == nil || f.p == nil || f.spectator {
			continue
		}
		prof := pvp.profileLocked(f.p)
		prof.DamageDealt += int64(f.dmgDealt)
		won := isWinner(f)
		key := r.matchID + "|" + f.p.accountKey
		if r.rewarded[f.id()] || pvp.rewards[key] {
			continue
		}
		r.rewarded[f.id()] = true
		pvp.rewards[key] = true
		if won {
			prof.Wins++
			cash := int64(float64(def.reward) * rewardMul)
			if cash > 0 {
				f.p.account.Cash += cash
			}
			addAccountXP(f.p.account, 25)
			f.score += 50
		} else if winner != nil || winnerTeam >= 0 {
			prof.Losses++
			addAccountXP(f.p.account, 8)
		} else {
			prof.Draws++
		}
		if def.ranked {
			myTeam := f.team
			oppAvg := avgMMR(1 - myTeam)
			if def.teamSize == 0 {
				// 1v1: MMR đối thủ là người còn lại.
				for _, o := range r.fighters {
					if o.p != nil && o != f {
						oppAvg = float64(pvp.profileLocked(o.p).MMR)
					}
				}
			}
			expected := 1 / (1 + math.Pow(10, (oppAvg-float64(prof.MMR))/400))
			actual := 0.0
			if won {
				actual = 1
			} else if winner == nil && winnerTeam < 0 {
				actual = 0.5
			}
			k, _ := pvp.config["mmrK"].(float64)
			if k <= 0 {
				k = 24
			}
			delta := int(math.Round(k * (actual - expected)))
			prof.MMR += delta
			if prof.MMR < 100 {
				prof.MMR = 100
			}
			prof.History = append([]string{fmt.Sprintf("%s %s MMR %+d -> %d (%s)",
				now.Format("02/01 15:04"), map[bool]string{true: "Thắng", false: "Thua"}[won],
				delta, prof.MMR, pvpRankTier(prof.MMR))}, prof.History...)
		} else {
			prof.History = append([]string{fmt.Sprintf("%s %s %s",
				now.Format("02/01 15:04"), r.mode,
				map[bool]string{true: "Thắng", false: "Thua"}[won])}, prof.History...)
		}
		if len(prof.History) > 30 {
			prof.History = prof.History[:30]
		}
	}
	if winner != nil {
		r.addFeed(fmt.Sprintf("🏆 %s thắng trận PvP! (%s)", winner.name(), reason))
	} else if winnerTeam >= 0 {
		r.addFeed(fmt.Sprintf("🏆 Đội %s thắng trận PvP! (%s)",
			map[int]string{0: "Đỏ", 1: "Xanh"}[winnerTeam], reason))
	} else {
		r.addFeed("🏁 Trận PvP kết thúc: " + reason)
	}
	pvp.saveLocked()
	h.markDirtyLocked()
}

// pvpTickLocked: countdown, hồi thể lực/energy, respawn, vòng bo, AFK,
// NPC practice. Gọi từ tickLoop (điểm nối cần phê duyệt).
func (h *hub) pvpTickLocked(now time.Time) []outMsg {
	pvp.loadLocked()
	var pushes []outMsg
	for code, r := range pvp.rooms {
		changed := false
		if r.phase == "countdown" && !now.Before(r.countdownAt) {
			h.pvpStartLocked(r, now)
			changed = true
		}
		if r.phase == "fighting" {
			dt := 0.1
			if !r.lastTickAt.IsZero() {
				dt = math.Min(1, now.Sub(r.lastTickAt).Seconds())
			}
			r.lastTickAt = now
			if r.mode == "survival" && r.zoneR > 4 {
				r.zoneR = math.Max(4, r.zoneR-0.22*dt)
			}
			for _, f := range r.fighters {
				if f.spectator {
					continue
				}
				// Đồng bộ vị trí từ move chung (server đã clamp tốc độ).
				if f.p != nil && now.After(f.rootUntil) {
					f.x, f.z, f.yaw = f.p.x, f.p.z, f.p.yaw
				}
				if f.dead {
					if pvpModes[r.mode].respawn && !f.eliminated && !now.Before(f.respawnAt) {
						f.dead, f.hp, f.state = false, f.maxHp, "idle"
						f.x, f.z = clampToWorld(f.x, 1)
						if f.p != nil {
							f.p.x, f.p.z, f.p.hasMoved = f.x, f.z, false
						}
						changed = true
					}
					continue
				}
				f.stamina = math.Min(100, f.stamina+14*dt)
				f.energy = math.Min(100, f.energy+4*dt)
				if r.mode == "survival" && math.Hypot(f.x, f.z-1) > r.zoneR {
					f.hp -= 4 * dt
					if f.hp <= 0 {
						h.pvpKOLocked(r, f, nil, now)
					}
					changed = true
				}
				// AFK: 45s không input -> cảnh báo, 75s -> xử thua/rời phòng.
				if f.p != nil && now.Sub(f.lastInputAt) > 75*time.Second {
					r.addFeed(fmt.Sprintf("💤 %s AFK quá lâu, bị xử thua.", f.name()))
					f.hp = 0
					h.pvpKOLocked(r, f, nil, now)
					changed = true
				} else if f.p != nil && !f.afkWarned && now.Sub(f.lastInputAt) > 45*time.Second {
					f.afkWarned = true
					r.addFeed(fmt.Sprintf("⚠️ %s sắp bị xử AFK!", f.name()))
					changed = true
				}
				// NPC practice tự đánh khi người chơi trong tầm.
				if f.p == nil && r.mode == "practice" && !f.dead {
					for _, o := range r.fighters {
						if o.p != nil && !o.dead && math.Hypot(o.x-f.x, o.z-f.z) < 2.0 {
							f.yaw = math.Atan2(o.x-f.x, o.z-f.z)
							h.pvpAttackLocked(r, f, "punch1", now)
						}
					}
				}
			}
			changed = true // snapshot 10Hz khi đang đấu
		}
		if r.phase == "finished" && now.Sub(r.startedAt) > 10*time.Minute {
			for id := range r.fighters {
				delete(pvp.byPlayer, id)
			}
			delete(pvp.rooms, code)
			continue
		}
		if changed {
			pushes = append(pushes, h.pvpStatePushLocked(r, now)...)
		}
	}
	// Matchmaking queue: ghép theo MMR gần nhất.
	h.pvpMatchmakeLocked(now)
	return pushes
}

func (h *hub) pvpMatchmakeLocked(now time.Time) {
	// Dọn queue chết.
	kept := pvp.queue[:0]
	for _, id := range pvp.queue {
		if h.players[id] != nil && pvp.byPlayer[id] == nil {
			kept = append(kept, id)
		}
	}
	pvp.queue = kept
	for len(pvp.queue) >= 2 {
		a := h.players[pvp.queue[0]]
		best, bestDiff := -1, 1e18
		for i := 1; i < len(pvp.queue); i++ {
			b := h.players[pvp.queue[i]]
			diff := math.Abs(float64(pvp.profileLocked(a).MMR - pvp.profileLocked(b).MMR))
			if diff < bestDiff {
				best, bestDiff = i, diff
			}
		}
		b := h.players[pvp.queue[best]]
		pvp.queue = append(pvp.queue[:best], pvp.queue[best+1:]...)
		pvp.queue = pvp.queue[1:]
		r := h.pvpNewRoomLocked(a, "ranked", "giai-dau", true, "", now)
		stats := battleStats{Damage: 20, Defense: 10, Health: 220, Beauty: 10, Intelligence: 10}
		h.pvpJoinLocked(a, r, stats, -1, false, now)
		h.pvpJoinLocked(b, r, stats, -1, false, now)
		for _, f := range r.fighters {
			f.ready = true
		}
		h.pvpMaybeStartLocked(r, now)
	}
}

func (h *hub) pvpStateLocked(r *pvpRoom, now time.Time) map[string]any {
	players := []map[string]any{}
	for _, id := range r.order {
		f := r.fighters[id]
		if f == nil {
			continue
		}
		level, titleID := 1, ""
		mmr, rank := 1000, "Bronze"
		if f.p != nil {
			level = clampLevel(f.p.account.Level)
			titleID = equippedTitleID(f.p.account)
			prof := pvp.profileLocked(f.p)
			mmr, rank = prof.MMR, pvpRankTier(prof.MMR)
		}
		players = append(players, map[string]any{
			"id": f.id(), "name": f.name(), "x": math.Round(f.x*100) / 100,
			"z": math.Round(f.z*100) / 100, "yaw": math.Round(f.yaw*100) / 100,
			"hp": math.Max(0, math.Round(f.hp)), "maxHp": f.maxHp,
			"energy": math.Round(f.energy), "stamina": math.Round(f.stamina),
			"team": f.team, "ready": f.ready, "spectator": f.spectator,
			"state": f.state, "combo": f.comboCount, "comboStep": f.comboStep, "comboScore": f.comboScore, "comboRank": comboRankOf(f.comboScore), "teamCombo": f.teamCombo,
			"ko": f.ko, "deaths": f.deaths, "assists": f.assists, "score": f.score,
			"dead": f.dead, "shield": math.Round(f.shield),
			"level": level, "titleId": titleID, "mmr": mmr, "rank": rank,
			"host": f.id() == r.hostID,
		})
	}
	return map[string]any{
		"event": "pvpState", "room": r.code, "mode": r.mode, "map": r.mapID,
		"phase": r.phase, "players": players, "feed": r.feed,
		"winnerId": r.winnerID, "winnerTeam": r.winnerTeam,
		"zoneR": math.Round(r.zoneR*10) / 10, "matchId": r.matchID,
		"countdownMs": math.Max(0, float64(r.countdownAt.Sub(now).Milliseconds())),
		"replay":      r.replay,
	}
}

func (h *hub) pvpStatePushLocked(r *pvpRoom, now time.Time) []outMsg {
	var to []*player
	for _, f := range r.fighters {
		if f.p != nil {
			to = append(to, f.p)
		}
	}
	if len(to) == 0 {
		return nil
	}
	return []outMsg{{to: to, payload: eventMsg(h.pvpStateLocked(r, now))}}
}

func (h *hub) pvpDisconnectLocked(p *player, now time.Time) []outMsg {
	r := pvp.byPlayer[p.id]
	if r == nil {
		return nil
	}
	delete(pvp.byPlayer, p.id)
	f := r.fighters[p.id]
	delete(r.fighters, p.id)
	for i, id := range r.order {
		if id == p.id {
			r.order = append(r.order[:i], r.order[i+1:]...)
			break
		}
	}
	r.addFeed(fmt.Sprintf("🚪 %s rời trận PvP.", p.name))
	if r.phase == "fighting" && f != nil && !f.spectator {
		// Rời giữa trận = thua; đối thủ/đội còn lại thắng.
		def := pvpModes[r.mode]
		if def.teamSize > 0 {
			remaining := [2]int{}
			for _, o := range r.fighters {
				if !o.spectator && (o.team == 0 || o.team == 1) {
					remaining[o.team]++
				}
			}
			if remaining[f.team] == 0 {
				h.pvpFinishLocked(r, nil, 1-f.team, "đội đối thủ rời hết", now)
			}
		} else {
			for _, o := range r.fighters {
				if !o.spectator && !o.dead {
					h.pvpFinishLocked(r, o, -1, "đối thủ rời trận", now)
					break
				}
			}
		}
		// Phạt quit ranked: -15 MMR.
		if def.ranked {
			prof := pvp.profileLocked(p)
			prof.MMR = int(math.Max(100, float64(prof.MMR-15)))
			pvp.saveLocked()
		}
	}
	if len(r.fighters) == 0 {
		delete(pvp.rooms, r.code)
		return nil
	}
	if r.hostID == p.id {
		for _, id := range r.order {
			if r.fighters[id] != nil && r.fighters[id].p != nil {
				r.hostID = id
				break
			}
		}
	}
	return h.pvpStatePushLocked(r, now)
}

// ---------- Social dispatch (WS) ----------
// Giao thức type="social", action pvp*:
//  pvpList | pvpCreate{mode,room=map,private,password,stats,team}
//  pvpJoin{room,password,stats,team,accept=spectator} | pvpQuick{mode,stats}
//  pvpQueue{stats} | pvpReady | pvpLeave | pvpInput{move=skillId,t=seq}
//  pvpGuard{move=guard|parry|dodge,t=seq} | pvpChat{text}
//  pvpChallenge{target,mode} | pvpChallengeRespond{id,accept}
//  pvpBlock{target} | pvpToggle{accept=enabled} | pvpReport{target,reason}
//  pvpProfile | pvpRankings | pvpHistory | pvpSkills
// Client gửi damage/hp/winner/reward đều bị bỏ qua (không có trường đọc).

func (h *hub) socialPvP(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	pvp.loadLocked()
	prof := pvp.profileLocked(p)
	stats := battleStats{Damage: 20, Defense: 10, Health: 220, Beauty: 10, Intelligence: 10}
	if msg.Stats != nil {
		stats = *msg.Stats
	}
	switch msg.Action {
	case "pvpSkills":
		return okReply("pvpSkills", map[string]any{"skills": pvpSkills, "maps": pvpMaps,
			"modes": []string{"duel", "friendly", "ranked", "team2", "team3", "guild",
				"ffa", "survival", "practice", "training"}}), nil
	case "pvpProfile":
		return okReply("pvpProfile", map[string]any{"profile": prof,
			"rank": pvpRankTier(prof.MMR), "season": pvp.season}), nil
	case "pvpHistory":
		return okReply("pvpHistory", map[string]any{"history": prof.History}), nil
	case "pvpRankings":
		type row struct {
			Name string `json:"name"`
			MMR  int    `json:"mmr"`
			Rank string `json:"rank"`
			Wins int    `json:"wins"`
		}
		rows := []row{}
		for _, pr := range pvp.profiles {
			rows = append(rows, row{pr.Name, pr.MMR, pvpRankTier(pr.MMR), pr.Wins})
		}
		sort.Slice(rows, func(i, j int) bool { return rows[i].MMR > rows[j].MMR })
		if len(rows) > 50 {
			rows = rows[:50]
		}
		return okReply("pvpRankings", map[string]any{"rankings": rows, "season": pvp.season}), nil
	case "pvpToggle":
		prof.Enabled = msg.Accept
		pvp.saveLocked()
		return okReply("pvpToggle", map[string]any{"enabled": prof.Enabled}), nil
	case "pvpBlock":
		if pvp.blocks[p.accountKey] == nil {
			pvp.blocks[p.accountKey] = map[string]bool{}
		}
		pvp.blocks[p.accountKey][strings.TrimSpace(msg.Target)] = true
		return okReply("pvpBlock", map[string]any{"blocked": msg.Target}), nil
	case "pvpReport":
		pvp.reports = append(pvp.reports, map[string]any{
			"reporter": p.name, "reported": msg.Target, "reason": truncateRunes(msg.Reason, 200),
			"at": now.Unix(), "status": "open"})
		pvp.saveLocked()
		return okReply("pvpReport", map[string]any{"reported": msg.Target}), nil
	case "pvpState":
		for _, r := range pvp.rooms {
			for _, f := range r.fighters {
				if f.p == p {
					return okReply("pvpState", map[string]any{
						"state": h.pvpStateLocked(r, now)}), nil
				}
			}
		}
		return errReply("pvpState", "not_in_room"), nil
	case "pvpList":
		rooms := []map[string]any{}
		for _, r := range pvp.rooms {
			if r.private || r.phase == "finished" {
				continue
			}
			rooms = append(rooms, map[string]any{"code": r.code, "mode": r.mode,
				"map": r.mapID, "players": len(r.fighters),
				"maxPlayers": pvpModes[r.mode].maxPlayers, "phase": r.phase})
		}
		return okReply("pvpList", map[string]any{"rooms": rooms}), nil
	case "pvpCreate":
		if !prof.Enabled {
			return errReply("pvpCreate", "pvp_disabled"), nil
		}
		if pvp.byPlayer[p.id] != nil {
			return errReply("pvpCreate", "already_in_room"), nil
		}
		r := h.pvpNewRoomLocked(p, msg.Mode, msg.Room, msg.Private, msg.Password, now)
		if reason := h.pvpJoinLocked(p, r, stats, msg.Team, false, now); reason != "" {
			delete(pvp.rooms, r.code)
			return errReply("pvpCreate", reason), nil
		}
		return okReply("pvpCreate", map[string]any{"room": r.code,
			"state": h.pvpStateLocked(r, now)}), h.pvpStatePushLocked(r, now)
	case "pvpJoin":
		r := pvp.rooms[strings.ToUpper(strings.TrimSpace(msg.Room))]
		if r == nil {
			return errReply("pvpJoin", "room_not_found"), nil
		}
		if r.password != "" && msg.Password != r.password {
			return errReply("pvpJoin", "wrong_password"), nil
		}
		if reason := h.pvpJoinLocked(p, r, stats, msg.Team, msg.Accept, now); reason != "" {
			return errReply("pvpJoin", reason), nil
		}
		return okReply("pvpJoin", map[string]any{"room": r.code,
			"state": h.pvpStateLocked(r, now)}), h.pvpStatePushLocked(r, now)
	case "pvpQuick":
		mode := msg.Mode
		if _, ok := pvpModes[mode]; !ok {
			mode = "ffa"
		}
		var best *pvpRoom
		for _, r := range pvp.rooms {
			if r.mode == mode && !r.private && r.phase != "finished" &&
				len(r.fighters) < pvpModes[mode].maxPlayers {
				if best == nil || len(r.fighters) > len(best.fighters) {
					best = r
				}
			}
		}
		if best == nil {
			best = h.pvpNewRoomLocked(p, mode, msg.Room, false, "", now)
		}
		if reason := h.pvpJoinLocked(p, best, stats, msg.Team, false, now); reason != "" {
			return errReply("pvpQuick", reason), nil
		}
		return okReply("pvpQuick", map[string]any{"room": best.code,
			"state": h.pvpStateLocked(best, now)}), h.pvpStatePushLocked(best, now)
	case "pvpQueue":
		if !prof.Enabled {
			return errReply("pvpQueue", "pvp_disabled"), nil
		}
		for _, id := range pvp.queue {
			if id == p.id {
				return okReply("pvpQueue", map[string]any{"queued": true, "position": len(pvp.queue)}), nil
			}
		}
		pvp.queue = append(pvp.queue, p.id)
		h.pvpMatchmakeLocked(now)
		if r := pvp.byPlayer[p.id]; r != nil {
			return okReply("pvpQueue", map[string]any{"queued": false, "room": r.code,
				"state": h.pvpStateLocked(r, now)}), h.pvpStatePushLocked(r, now)
		}
		return okReply("pvpQueue", map[string]any{"queued": true, "position": len(pvp.queue)}), nil
	case "pvpReady":
		r := pvp.byPlayer[p.id]
		if r == nil || r.fighters[p.id] == nil {
			return errReply("pvpReady", "not_in_room"), nil
		}
		r.fighters[p.id].ready = true
		h.pvpMaybeStartLocked(r, now)
		return okReply("pvpReady", map[string]any{"state": h.pvpStateLocked(r, now)}),
			h.pvpStatePushLocked(r, now)
	case "pvpLeave":
		pushes := h.pvpDisconnectLocked(p, now)
		return okReply("pvpLeave", map[string]any{}), pushes
	case "pvpInput", "pvpGuard":
		r := pvp.byPlayer[p.id]
		if r == nil || r.fighters[p.id] == nil {
			return errReply(msg.Action, "not_in_room"), nil
		}
		f := r.fighters[p.id]
		// Chống packet trùng/phát lại: seq phải tăng.
		if msg.T > 0 && msg.T <= f.lastSeq {
			return errReply(msg.Action, "duplicate_seq"), nil
		}
		if msg.T > 0 {
			f.lastSeq = msg.T
		}
		f.x, f.z, f.yaw = p.x, p.z, p.yaw
		var result map[string]any
		if msg.Action == "pvpGuard" {
			result = h.pvpGuardLocked(r, f, msg.Move, now)
		} else {
			result = h.pvpAttackLocked(r, f, msg.Move, now)
		}
		reply := okReply(msg.Action, map[string]any{"result": result,
			"state": h.pvpStateLocked(r, now)})
		if result["ok"] != true {
			reply["ok"] = false
			reply["reason"] = result["reason"]
		}
		return reply, h.pvpStatePushLocked(r, now)
	case "pvpChat":
		r := pvp.byPlayer[p.id]
		if r == nil {
			return errReply("pvpChat", "not_in_room"), nil
		}
		if !allowRate(&p.chatAt, now, chatSpamMax, chatSpamWindow) {
			return errReply("pvpChat", "rate_limit"), nil
		}
		text := filterSensitive(sanitizeChat(msg.Text))
		if text == "" {
			return errReply("pvpChat", "empty"), nil
		}
		r.addFeed(fmt.Sprintf("💬 %s: %s", p.name, text))
		return okReply("pvpChat", map[string]any{}), h.pvpStatePushLocked(r, now)
	case "pvpChallenge":
		targetName := strings.TrimSpace(msg.Target)
		if targetName == "" || targetName == p.name {
			return errReply("pvpChallenge", "invalid_target"), nil
		}
		if pvp.blocks[p.accountKey][targetName] {
			return errReply("pvpChallenge", "blocked"), nil
		}
		var target *player
		for _, o := range h.players {
			if o.hello && o.name == targetName {
				target = o
				break
			}
		}
		if target == nil {
			return errReply("pvpChallenge", "target_offline"), nil
		}
		if pvp.blocks[target.accountKey][p.name] {
			return errReply("pvpChallenge", "blocked_by_target"), nil
		}
		if !pvp.profileLocked(target).Enabled {
			return errReply("pvpChallenge", "target_pvp_disabled"), nil
		}
		id := randID("chal-")
		mode := msg.Mode
		if _, ok := pvpModes[mode]; !ok {
			mode = "duel"
		}
		pvp.challenges[id] = &pvpChallenge{id: id, fromID: p.id, toName: targetName, mode: mode, at: now}
		push := outMsg{to: []*player{target}, payload: eventMsg(map[string]any{
			"event": "pvpChallenge", "id": id, "from": p.name, "mode": mode,
			"level": clampLevel(p.account.Level), "titleId": equippedTitleID(p.account)})}
		return okReply("pvpChallenge", map[string]any{"id": id}), []outMsg{push}
	case "pvpChallengeRespond":
		chal := pvp.challenges[msg.ID]
		if chal == nil || chal.toName != p.name {
			return errReply("pvpChallengeRespond", "challenge_not_found"), nil
		}
		delete(pvp.challenges, msg.ID)
		if now.Sub(chal.at) > 60*time.Second {
			return errReply("pvpChallengeRespond", "challenge_expired"), nil
		}
		from := h.players[chal.fromID]
		if from == nil {
			return errReply("pvpChallengeRespond", "challenger_offline"), nil
		}
		if !msg.Accept {
			push := outMsg{to: []*player{from}, payload: eventMsg(map[string]any{
				"event": "pvpChallengeDeclined", "from": p.name})}
			return okReply("pvpChallengeRespond", map[string]any{"accepted": false}), []outMsg{push}
		}
		r := h.pvpNewRoomLocked(from, chal.mode, "vo-dai-co", true, "", now)
		if reason := h.pvpJoinLocked(from, r, stats, -1, false, now); reason != "" {
			return errReply("pvpChallengeRespond", reason), nil
		}
		if reason := h.pvpJoinLocked(p, r, stats, -1, false, now); reason != "" {
			return errReply("pvpChallengeRespond", reason), nil
		}
		for _, f := range r.fighters {
			f.ready = true
		}
		h.pvpMaybeStartLocked(r, now)
		pushes := h.pvpStatePushLocked(r, now)
		pushes = append(pushes, outMsg{to: []*player{from}, payload: eventMsg(map[string]any{
			"event": "pvpChallengeAccepted", "room": r.code, "from": p.name})})
		return okReply("pvpChallengeRespond", map[string]any{"accepted": true, "room": r.code,
			"state": h.pvpStateLocked(r, now)}), pushes
	}
	return errReply(msg.Action, "unknown_pvp_action"), nil
}

func (h *hub) pvpGuardLocked(r *pvpRoom, f *pvpFighter, move string, now time.Time) map[string]any {
	skillID := move
	if skillID != "guard" && skillID != "parry" && skillID != "dodge" {
		return map[string]any{"ok": false, "reason": "unknown_guard"}
	}
	skill, _ := pvpSkillByID(skillID)
	if cd, seen := f.cooldowns[skillID]; seen && now.Before(cd) {
		return map[string]any{"ok": false, "reason": "cooldown"}
	}
	if f.stamina < float64(skill.StaminaCost) || f.energy < float64(skill.EnergyCost) {
		return map[string]any{"ok": false, "reason": "no_stamina"}
	}
	f.cooldowns[skillID] = now.Add(time.Duration(skill.CooldownMs) * time.Millisecond)
	f.stamina -= float64(skill.StaminaCost)
	f.energy -= float64(skill.EnergyCost)
	f.lastInputAt = now
	until := now.Add(time.Duration(skill.EffectMs) * time.Millisecond)
	switch skillID {
	case "guard":
		f.guardUntil, f.state = until, "block"
	case "parry":
		f.parryUntil, f.state = until, "parry"
	case "dodge":
		f.dodgeUntil, f.state = until, "dodge"
	}
	f.stateUntil = until
	return map[string]any{"ok": true, "skill": skillID}
}

// ---------- REST /pvp/* + Admin ----------
// GET /pvp/skills | /pvp/rooms | /pvp/rankings | /pvp/profile?name=
// POST /pvp/admin/season | /pvp/admin/config | /pvp/admin/penalty
// Admin cần header X-PvP-Admin = env PVP_ADMIN_TOKEN (không có env = khóa).

func (h *hub) handlePvPHTTP(w http.ResponseWriter, r *http.Request) {
	cors(w)
	if r.Method == http.MethodOptions {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	pvp.loadLocked()
	writeJSON := func(v any) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(v)
	}
	isAdmin := os.Getenv("PVP_ADMIN_TOKEN") != "" &&
		r.Header.Get("X-PvP-Admin") == os.Getenv("PVP_ADMIN_TOKEN")
	switch {
	case r.URL.Path == "/pvp/skills":
		writeJSON(map[string]any{"ok": true, "skills": pvpSkills, "maps": pvpMaps})
	case r.URL.Path == "/pvp/rooms":
		rooms := []map[string]any{}
		for _, room := range pvp.rooms {
			if room.private {
				continue
			}
			rooms = append(rooms, map[string]any{"code": room.code, "mode": room.mode,
				"map": room.mapID, "players": len(room.fighters), "phase": room.phase})
		}
		writeJSON(map[string]any{"ok": true, "rooms": rooms})
	case r.URL.Path == "/pvp/rankings":
		rows := []map[string]any{}
		for _, pr := range pvp.profiles {
			rows = append(rows, map[string]any{"name": pr.Name, "mmr": pr.MMR,
				"rank": pvpRankTier(pr.MMR), "wins": pr.Wins, "losses": pr.Losses})
		}
		sort.Slice(rows, func(i, j int) bool { return rows[i]["mmr"].(int) > rows[j]["mmr"].(int) })
		writeJSON(map[string]any{"ok": true, "season": pvp.season, "rankings": rows})
	case r.URL.Path == "/pvp/profile":
		name := r.URL.Query().Get("name")
		for _, pr := range pvp.profiles {
			if pr.Name == name {
				writeJSON(map[string]any{"ok": true, "profile": pr, "rank": pvpRankTier(pr.MMR)})
				return
			}
		}
		writeJSON(map[string]any{"ok": false, "reason": "not_found"})
	case strings.HasPrefix(r.URL.Path, "/pvp/admin/"):
		if !isAdmin {
			w.WriteHeader(http.StatusForbidden)
			writeJSON(map[string]any{"ok": false, "reason": "admin_required"})
			return
		}
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		action := strings.TrimPrefix(r.URL.Path, "/pvp/admin/")
		switch action {
		case "overview":
			writeJSON(map[string]any{"ok": true, "rooms": len(pvp.rooms),
				"profiles": len(pvp.profiles), "reports": pvp.reports,
				"penalties": pvp.penalties, "season": pvp.season,
				"config": pvp.config, "audit": pvp.audit})
		case "season":
			pvp.season++
			pvp.audit = append(pvp.audit, map[string]any{"action": "season", "at": time.Now().Unix()})
			pvp.saveLocked()
			writeJSON(map[string]any{"ok": true, "season": pvp.season})
		case "config":
			for k, v := range body {
				pvp.config[k] = v
			}
			pvp.audit = append(pvp.audit, map[string]any{"action": "config", "at": time.Now().Unix()})
			pvp.saveLocked()
			writeJSON(map[string]any{"ok": true, "config": pvp.config})
		case "penalty":
			pvp.penalties = append(pvp.penalties, body)
			pvp.audit = append(pvp.audit, map[string]any{"action": "penalty", "at": time.Now().Unix()})
			pvp.saveLocked()
			writeJSON(map[string]any{"ok": true, "penalties": len(pvp.penalties)})
		default:
			w.WriteHeader(http.StatusNotFound)
			writeJSON(map[string]any{"ok": false, "reason": "unknown_admin_action"})
		}
	default:
		w.WriteHeader(http.StatusNotFound)
		writeJSON(map[string]any{"ok": false, "reason": "not_found"})
	}
}
