package main

// Đấu trường nhiều người (mapgame/battle.html mở rộng): phòng bằng mã +
// link mời, phòng công khai/riêng mật khẩu, quick match; chế độ duel
// 1v1, FFA, đội 2v2/3v3 (không đánh trúng đồng đội), sinh tồn vòng bo,
// PvE sóng NPC + boss chợ chia thưởng theo đóng góp. Server là nguồn
// chân lý: vị trí (clampMove chống teleport ở handleMove), tầm/góc/
// vật cản che đòn, cooldown, thể lực, sát thương Damage/Defense/Health,
// vật phẩm, thùng nổ, thưởng đúng 1 lần. Khóa theo SESSION tab như
// street battle nên 2 tab cùng máy đánh nhau được; reconnect cùng
// session vào lại cùng phòng giữ điểm (HP đầy lại).
//
// Giao thức (type="social"):
//   arenaList {} | arenaCreate {mode,private,password,stats,startWave,team}
//   arenaJoin {room,password,stats,team} | arenaQuick {mode,stats,team}
//   arenaLeave {} | arenaHit {move} | arenaGuard {move}
//   arenaPickup {id} | arenaChat {text} | arenaEmote {emote}
// Push event arenaState 10Hz + sau mỗi đòn: players/npcs/items/barrels/
// feed/zone/wave/teamScores/mvp/you. arenaChat/arenaEmote push riêng.

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
)

const (
	arenaMaxPlayers   = 16
	arenaRespawnDelay = 4 * time.Second
	arenaRewardCash   = 30000
	arenaTeamReward   = 20000
	arenaMinX         = -27.0
	arenaMaxX         = 27.0
	arenaMinZ         = -3.2
	arenaMaxZ         = 5.8
)

type arenaModeDef struct {
	maxPlayers int
	targetKO   int // KO cá nhân (ffa) hoặc KO đội (team); duel=1
	label      string
}

var arenaModes = map[string]arenaModeDef{
	"duel":     {maxPlayers: 2, targetKO: 1, label: "1v1 tỉ thí"},
	"ffa":      {maxPlayers: 16, targetKO: 3, label: "FFA đấu trường tự do"},
	"team2":    {maxPlayers: 4, targetKO: 5, label: "Đội 2v2"},
	"team3":    {maxPlayers: 6, targetKO: 5, label: "Đội 3v3"},
	"survival": {maxPlayers: 16, targetKO: 0, label: "Sinh tồn vòng bo"},
	"pve":      {maxPlayers: 16, targetKO: 0, label: "PvE sóng NPC + boss chợ"},
	"boss":     {maxPlayers: 16, targetKO: 0, label: "Đánh boss chợ theo cấp"},
}

// Điểm hồi sinh quanh sân chợ (tránh vật cản lớn).
var arenaSpawns = [][2]float64{
	{-24, 1}, {-16, 4.6}, {-8, -2.4}, {0, 4.8}, {8, -2.4}, {16, 4.6},
	{24, 1}, {-24, 4.6}, {24, 4.6}, {-12, 1.2}, {12, 1.2}, {0, -2.6},
	{-20, -2.2}, {20, -2.2}, {-4, 1.6}, {4, 1.6},
}

// Vật cản lớn che đòn (khớp props client battle.html): x,z,w,d.
var arenaObstacles = [][4]float64{
	{-6, 2.6, 1.8, 1.3}, {6, 2.6, 1.8, 1.3},
	{-14, 0.6, 1.8, 1.3}, {14, 0.6, 1.8, 1.3},
	{-20, 3.6, 2.2, 1.2}, {20, 3.6, 2.2, 1.2},
	{-10, -2.7, 3.2, 0.7}, {10, -2.7, 3.2, 0.7},
	{0, -2.7, 2.6, 0.7},
}

var arenaItemSpots = []struct {
	kind string
	x, z float64
}{
	{"heal", -18, 1.2}, {"speed", -3, 4.4}, {"shield", 3, -1.6},
	{"weapon", 18, 1.2}, {"heal", 0, 1.2}, {"broom", -12, 4.6},
	{"ganh", 12, 4.6}, {"pan", 22, -1.8},
}

var arenaBarrelSpots = [][2]float64{
	{-9, 3.8}, {9, 3.8}, {-17, -1.4}, {17, -1.4}, {-2.5, -1.2}, {2.5, 4.9},
}

var arenaNpcNames = []string{
	"Tý Chuột", "Béo Xẹo", "Chị Đại Loan", "Hải Lúa", "Sáu Dép",
	"Năm Quần Áo", "Tư Hủ Tiếu", "Ba Trái Cây", "Bảy Nước Mía",
}

type arenaFighter struct {
	p             *player
	stats         battleStats
	hp, maxHp     float64
	stamina       float64
	combo         int
	team          int // -1 = không đội (ffa/duel/survival), 0/1 đội, pve=0
	ko            int
	deaths        int
	assists       int
	score         int
	streak        int
	bestStreak    int
	dmgDealt      float64
	dead          bool
	eliminated    bool
	respawnAt     time.Time
	guardUntil    time.Time
	dodgeUntil    time.Time
	lastMoveAt    map[string]time.Time
	lastGuardAt   map[string]time.Time
	shield        float64
	shieldUntil   time.Time
	speedUntil    time.Time
	weaponUntil   time.Time
	weaponKind    string
	comboScore    int
	comboMoves    map[string]int
	comboLastAt   time.Time
	bestCombo     int
	rage          float64
	launchedUntil time.Time
	stunnedUntil  time.Time
	guardStartAt  time.Time
	counterUntil  time.Time
	teamCombo     int
	lastHurtBy    map[string]time.Time
	joinedAt      time.Time
}

type arenaNPC struct {
	id, name  string
	x, z, yaw float64
	hp, maxHp float64
	dmg, def  float64
	boss      bool
	dead      bool
	lastAtk   time.Time
	slamAt    time.Time
	spawnAt   time.Time
}

type arenaItem struct {
	id, kind  string
	x, z      float64
	active    bool
	respawnAt time.Time
}

type arenaBarrel struct {
	id        string
	x, z      float64
	hp        float64
	active    bool
	respawnAt time.Time
}

type arenaRoom struct {
	code          string
	mode          string
	private       bool
	password      string
	hostID        string
	fighters      map[string]*arenaFighter
	order         []string
	phase         string // waiting | fighting | finished
	created       time.Time
	started       time.Time
	lastTick      time.Time
	feed          []string
	npcs          []*arenaNPC
	wave          int
	startWave     int
	bossLevel     int
	bossPhase     int
	bossStartedAt time.Time
	waveState     string // fighting | between | ""
	betweenAt     time.Time
	waveDmg       map[string]float64
	items         []*arenaItem
	barrels       []*arenaBarrel
	teamScore     [2]int
	winnerID      string
	winnerTeam    int
	rewarded      map[string]bool
	npcSeq        int
}

type arenaSavedScore struct {
	ko, deaths, assists, score, streak, best int
	dmg                                      float64
	team                                     int
	at                                       time.Time
}

func (h *hub) arenaMapsLocked() {
	if h.arenaRooms == nil {
		h.arenaRooms = make(map[string]*arenaRoom)
	}
	if h.arenaByPlayer == nil {
		h.arenaByPlayer = make(map[string]*arenaRoom)
	}
	if h.arenaSaved == nil {
		h.arenaSaved = make(map[string]arenaSavedScore)
	}
}

func (r *arenaRoom) addFeed(text string) {
	r.feed = append(r.feed, text)
	if len(r.feed) > 12 {
		r.feed = r.feed[len(r.feed)-12:]
	}
}

func (r *arenaRoom) isTeamMode() bool { return r.mode == "team2" || r.mode == "team3" }

func (r *arenaRoom) sameSide(a, b *arenaFighter) bool {
	if a == b {
		return true
	}
	if r.mode == "pve" || r.mode == "boss" {
		return true
	}
	if r.isTeamMode() {
		return a.team == b.team
	}
	return false
}

func (r *arenaRoom) aliveFighters() []*arenaFighter {
	var out []*arenaFighter
	for _, id := range r.order {
		if f := r.fighters[id]; f != nil && !f.dead && !f.eliminated {
			out = append(out, f)
		}
	}
	return out
}

func (r *arenaRoom) mvp() *arenaFighter {
	var best *arenaFighter
	for _, id := range r.order {
		f := r.fighters[id]
		if f == nil {
			continue
		}
		if best == nil || f.score > best.score ||
			(f.score == best.score && f.ko > best.ko) {
			best = f
		}
	}
	return best
}

func arenaRoomCode(h *hub) string {
	const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
	for {
		var b [6]byte
		for i := range b {
			b[i] = alphabet[h.rng.Intn(len(alphabet))]
		}
		code := string(b[:])
		if h.arenaRooms[code] == nil {
			return code
		}
	}
}

func (r *arenaRoom) spawnPoint(f *arenaFighter) (float64, float64) {
	// Điểm xa kẻ địch còn sống nhất (tránh hồi sinh ngay trước mặt địch).
	best := arenaSpawns[0]
	bestScore := -1.0
	for _, s := range arenaSpawns {
		score := 1e9
		for _, o := range r.fighters {
			if o == f || o.dead || r.sameSide(f, o) {
				continue
			}
			d := math.Hypot(s[0]-o.p.x, s[1]-o.p.z)
			if d < score {
				score = d
			}
		}
		if score > bestScore {
			bestScore, best = score, s
		}
	}
	return best[0], best[1]
}

func (h *hub) arenaNewRoomLocked(p *player, msg clientMsg, now time.Time) (*arenaRoom, string) {
	mode := strings.TrimSpace(msg.Mode)
	def, ok := arenaModes[mode]
	if !ok {
		return nil, "unknown_mode"
	}
	_ = def
	if mode == "boss" {
		bd := bossByLevel(msg.BossLevel)
		if bd == nil {
			return nil, "unknown_boss"
		}
		if p.account.Level < bd.Level {
			return nil, "boss_locked"
		}
	}
	r := &arenaRoom{
		code: arenaRoomCode(h), mode: mode, private: msg.Private,
		password: truncateRunes(msg.Password, 32), hostID: p.id,
		fighters: make(map[string]*arenaFighter), phase: "waiting",
		created: now, lastTick: now, winnerTeam: -1,
		rewarded: make(map[string]bool), waveDmg: make(map[string]float64),
	}
	if r.password != "" {
		r.private = true
	}
	r.bossLevel = msg.BossLevel
	r.startWave = msg.StartWave
	if r.startWave < 1 {
		r.startWave = 1
	}
	if r.startWave > 10 {
		r.startWave = 10
	}
	for i, s := range arenaItemSpots {
		r.items = append(r.items, &arenaItem{
			id: fmt.Sprintf("item-%d", i), kind: s.kind, x: s.x, z: s.z, active: true})
	}
	for i, s := range arenaBarrelSpots {
		r.barrels = append(r.barrels, &arenaBarrel{
			id: fmt.Sprintf("barrel-%d", i), x: s[0], z: s[1], hp: 30, active: true})
	}
	h.arenaRooms[r.code] = r
	return r, ""
}

func (h *hub) arenaJoinLocked(p *player, r *arenaRoom, msg clientMsg, now time.Time) string {
	h.arenaMapsLocked()
	if cur := h.arenaByPlayer[p.id]; cur != nil {
		if cur == r {
			return ""
		}
		return "already_in_room"
	}
	if h.streetMatches != nil && h.streetMatches[p.id] != nil {
		return "busy_street"
	}
	def := arenaModes[r.mode]
	if r.phase == "finished" {
		return "finished"
	}
	if len(r.fighters) >= def.maxPlayers {
		return "room_full"
	}
	if r.password != "" && msg.Password != r.password {
		return "wrong_password"
	}
	stats := streetStatsOf(msg)
	f := &arenaFighter{
		p: p, stats: stats, hp: stats.Health, maxHp: stats.Health,
		stamina: streetMaxStamina, team: -1, joinedAt: now,
		lastMoveAt: make(map[string]time.Time), lastGuardAt: make(map[string]time.Time),
		lastHurtBy: make(map[string]time.Time),
	}
	switch {
	case r.mode == "pve" || r.mode == "boss":
		f.team = 0
	case r.isTeamMode():
		perTeam := def.maxPlayers / 2
		counts := [2]int{}
		for _, o := range r.fighters {
			if o.team == 0 || o.team == 1 {
				counts[o.team]++
			}
		}
		want := msg.Team
		if want != 0 && want != 1 {
			want = 0
			if counts[1] < counts[0] {
				want = 1
			}
		}
		if counts[want] >= perTeam {
			want = 1 - want
		}
		if counts[want] >= perTeam {
			return "team_full"
		}
		f.team = want
	}
	// Reconnect cùng session vào lại cùng phòng: giữ điểm.
	if saved, ok := h.arenaSaved[p.id+"|"+r.code]; ok && now.Sub(saved.at) < 10*time.Minute {
		f.ko, f.deaths, f.assists, f.score = saved.ko, saved.deaths, saved.assists, saved.score
		f.streak, f.bestStreak, f.dmgDealt = saved.streak, saved.best, saved.dmg
		if r.isTeamMode() && (saved.team == 0 || saved.team == 1) {
			// Giữ đội cũ nếu còn chỗ.
			perTeam := def.maxPlayers / 2
			n := 0
			for _, o := range r.fighters {
				if o.team == saved.team {
					n++
				}
			}
			if n < perTeam {
				f.team = saved.team
			}
		}
		r.addFeed(fmt.Sprintf("🔄 %s nối lại, giữ %d điểm", p.name, f.score))
	} else {
		r.addFeed(fmt.Sprintf("👋 %s vào đấu trường", p.name))
	}
	r.fighters[p.id] = f
	r.order = append(r.order, p.id)
	h.arenaByPlayer[p.id] = r
	sx, sz := r.spawnPoint(f)
	// Duel 1v1: spawn gần nhau giữa sân (trước đây ±24m, hai người phải
	// chạy 48m mới gặp nhau — điện thoại/headless đều quá xa).
	if r.mode == "duel" {
		if len(r.order)%2 == 1 {
			sx, sz = -3.2, 0.4
		} else {
			sx, sz = 3.2, 0.4
		}
	}
	// Đội: spawn hai phía sân.
	if r.isTeamMode() {
		if f.team == 0 {
			sx, sz = -18+float64(len(r.order)%3)*2.2, 1.2
		} else {
			sx, sz = 18-float64(len(r.order)%3)*2.2, 1.2
		}
	}
	p.x, p.z = sx, sz
	p.hasMoved = true
	p.lastMove = now
	h.arenaMaybeStartLocked(r, now)
	return ""
}

func (h *hub) arenaMaybeStartLocked(r *arenaRoom, now time.Time) {
	if r.phase != "waiting" {
		return
	}
	start := false
	switch r.mode {
	case "pve", "boss":
		start = len(r.fighters) >= 1
	case "duel":
		start = len(r.fighters) >= 2
	case "team2", "team3":
		teams := [2]bool{}
		for _, f := range r.fighters {
			if f.team == 0 || f.team == 1 {
				teams[f.team] = true
			}
		}
		start = teams[0] && teams[1]
	default: // ffa, survival
		start = len(r.fighters) >= 2
	}
	if !start {
		return
	}
	r.phase = "fighting"
	r.started = now
	r.lastTick = now
	r.addFeed("🥊 Trận bắt đầu!")
	if r.mode == "pve" && r.wave == 0 {
		h.arenaSpawnWaveLocked(r, r.startWave, now)
	}
	if r.mode == "boss" && r.wave == 0 {
		h.arenaSpawnBossLocked(r, now)
	}
}

func (h *hub) arenaSpawnWaveLocked(r *arenaRoom, wave int, now time.Time) {
	r.wave = wave
	r.waveState = "fighting"
	r.waveDmg = make(map[string]float64)
	players := len(r.fighters)
	if players < 1 {
		players = 1
	}
	bossWave := wave%3 == 0
	count := 2 + wave
	if count > 8 {
		count = 8
	}
	if bossWave {
		count = 2
		bossHp := 260 + float64(players-1)*120 + float64(wave)*20
		r.npcSeq++
		r.npcs = append(r.npcs, &arenaNPC{
			id: fmt.Sprintf("npc-%d", r.npcSeq), name: "👑 Ông Trùm Chợ Cá",
			x: 14, z: 1.2, hp: bossHp, maxHp: bossHp,
			dmg: 16 + float64(wave), def: 8 + float64(wave), boss: true,
			spawnAt: now, slamAt: now.Add(5 * time.Second),
		})
		r.addFeed(fmt.Sprintf("👑 Sóng %d: BOSS Ông Trùm Chợ Cá xuất hiện!", wave))
	} else {
		r.addFeed(fmt.Sprintf("🌊 Sóng %d: %d anh chị chợ kéo tới!", wave, count))
	}
	for i := 0; i < count; i++ {
		r.npcSeq++
		hp := 35 + float64(wave)*12 + float64(players-1)*8
		sx := arenaSpawns[(r.npcSeq*3)%len(arenaSpawns)]
		r.npcs = append(r.npcs, &arenaNPC{
			id:   fmt.Sprintf("npc-%d", r.npcSeq),
			name: arenaNpcNames[(r.npcSeq-1)%len(arenaNpcNames)],
			x:    sx[0], z: sx[1], hp: hp, maxHp: hp,
			dmg: 6 + float64(wave)*1.5, def: 2 + float64(wave),
			spawnAt: now,
		})
	}
}

// arenaFinishLocked kết thúc trận + thưởng đúng 1 lần cho người/đội thắng.
func (h *hub) arenaFinishLocked(r *arenaRoom, winner *arenaFighter, winnerTeam int, reason string) {
	if r.phase == "finished" {
		return
	}
	r.phase = "finished"
	r.winnerTeam = winnerTeam
	if winner != nil {
		r.winnerID = winner.p.id
	}
	reward := func(f *arenaFighter, cash int64) {
		if f == nil || r.rewarded[f.p.id] {
			return
		}
		r.rewarded[f.p.id] = true
		f.p.account.Cash += cash
		f.p.account.Reputation += 3
		f.p.account.BattleWins++
		addAccountXP(f.p.account, 25)
		h.markDirtyLocked()
	}
	if winnerTeam >= 0 {
		for _, f := range r.fighters {
			if f.team == winnerTeam {
				reward(f, arenaTeamReward)
			}
		}
		r.addFeed(fmt.Sprintf("🏆 Đội %s thắng trận! (%s)",
			map[int]string{0: "Đỏ", 1: "Xanh"}[winnerTeam], reason))
	} else if winner != nil {
		reward(winner, arenaRewardCash)
		r.addFeed(fmt.Sprintf("🏆 %s thắng trận! +%sđ (%s)",
			winner.p.name, fmt.Sprint(arenaRewardCash), reason))
	} else {
		r.addFeed("🏁 Trận kết thúc: " + reason)
	}
	if m := r.mvp(); m != nil {
		r.addFeed(fmt.Sprintf("🌟 MVP: %s (%d điểm, %d KO)", m.p.name, m.score, m.ko))
	}
}

// arenaSpawnBossLocked: boss theo cấp + 2 đàn em; HP scale theo số người.
func (h *hub) arenaSpawnBossLocked(r *arenaRoom, now time.Time) {
	bd := bossByLevel(r.bossLevel)
	if bd == nil {
		return
	}
	r.wave = 1
	r.waveState = "fighting"
	r.waveDmg = make(map[string]float64)
	r.bossPhase = 1
	r.bossStartedAt = now
	players := len(r.fighters)
	if players < 1 {
		players = 1
	}
	hp := bd.HP * (1 + float64(players-1)*0.6)
	r.npcSeq++
	r.npcs = append(r.npcs, &arenaNPC{
		id: fmt.Sprintf("npc-%d", r.npcSeq), name: bd.Emoji + " " + bd.Name,
		x: 10, z: 1.2, hp: hp, maxHp: hp, dmg: bd.Dmg, def: bd.Def, boss: true,
		spawnAt: now, slamAt: now.Add(6 * time.Second),
	})
	for i := 0; i < 2; i++ {
		r.npcSeq++
		mhp := hp * 0.08
		r.npcs = append(r.npcs, &arenaNPC{
			id: fmt.Sprintf("npc-%d", r.npcSeq), name: "🥊 Đàn em " + bd.Name,
			x: 8 + float64(i)*4, z: 3.4, hp: mhp, maxHp: mhp,
			dmg: bd.Dmg * 0.5, def: bd.Def * 0.5, spawnAt: now,
		})
	}
	r.addFeed(fmt.Sprintf("%s %s (Lv%d) xuất hiện! HP %.0f", bd.Emoji, bd.Name, bd.Level, hp))
}

// arenaKOLocked xử lý 1 KO người chơi: điểm/chuỗi/hỗ trợ/hồi sinh/kết trận.
func (h *hub) arenaKOLocked(r *arenaRoom, victim, killer *arenaFighter, now time.Time, cause string) {
	victim.hp = 0
	victim.dead = true
	victim.deaths++
	victim.streak = 0
	victim.arenaComboReset()
	victim.shield = 0
	if killer != nil && killer != victim {
		killer.ko++
		killer.score += 100
		killer.streak++
		if killer.streak > killer.bestStreak {
			killer.bestStreak = killer.streak
		}
		killer.p.account.BattleKOs++
		addAccountXP(killer.p.account, 6)
		// Thưởng hạng combo khi KO bằng chuỗi dài (tiền/EXP/danh tiếng).
		if cash, xp := comboRankReward(comboRankOf(killer.comboScore)); cash > 0 {
			killer.p.account.Cash += int64(cash)
			addAccountXP(killer.p.account, xp)
			killer.score += cash / 100
			r.addFeed(fmt.Sprintf("🏅 %s KO hạng %s (%d hit) +%dđ!",
				killer.p.name, comboRankOf(killer.comboScore), killer.combo, cash))
		}
		h.markDirtyLocked()
		// Hỗ trợ: người gây sát thương trong 6s trước KO (trừ người KO).
		for id, at := range victim.lastHurtBy {
			if id == killer.p.id || now.Sub(at) > 6*time.Second {
				continue
			}
			if helper := r.fighters[id]; helper != nil && !r.sameSide(helper, victim) {
				helper.assists++
				helper.score += 25
			}
		}
		streakText := ""
		if killer.streak >= 2 {
			streakText = fmt.Sprintf(" 🔥 chuỗi %d KO!", killer.streak)
		}
		r.addFeed(fmt.Sprintf("💥 %s KO %s%s", killer.p.name, victim.p.name, streakText))
	} else {
		r.addFeed(fmt.Sprintf("😵 %s bị KO (%s)", victim.p.name, cause))
	}
	victim.lastHurtBy = make(map[string]time.Time)

	switch r.mode {
	case "duel":
		if killer != nil {
			h.arenaFinishLocked(r, killer, -1, "KO quyết định")
		}
	case "ffa":
		victim.respawnAt = now.Add(arenaRespawnDelay)
		if killer != nil && killer.ko >= arenaModes["ffa"].targetKO {
			h.arenaFinishLocked(r, killer, -1, fmt.Sprintf("đủ %d KO", arenaModes["ffa"].targetKO))
		}
	case "team2", "team3":
		victim.respawnAt = now.Add(arenaRespawnDelay)
		if killer != nil && (killer.team == 0 || killer.team == 1) {
			r.teamScore[killer.team]++
			if r.teamScore[killer.team] >= arenaModes[r.mode].targetKO {
				h.arenaFinishLocked(r, nil, killer.team,
					fmt.Sprintf("đội đủ %d KO", arenaModes[r.mode].targetKO))
			}
		}
	case "survival":
		victim.eliminated = true
		alive := r.aliveFighters()
		if r.phase == "fighting" && len(alive) == 1 && len(r.fighters) >= 2 {
			h.arenaFinishLocked(r, alive[0], -1, "người sống sót cuối cùng")
		} else if len(alive) == 0 && r.phase == "fighting" {
			h.arenaFinishLocked(r, killer, -1, "vòng bo khép lại")
		}
	case "pve", "boss":
		victim.respawnAt = now.Add(5 * time.Second)
		if len(r.aliveFighters()) == 0 && len(r.fighters) > 0 {
			h.arenaFinishLocked(r, nil, -1, fmt.Sprintf("cả đội gục ở sóng %d", r.wave))
		}
	}
}

// arenaDamagePlayerLocked: đỡ -70%, né miễn, khiên hấp thụ. Trả sát thương thật.
func (h *hub) arenaDamagePlayerLocked(r *arenaRoom, victim, source *arenaFighter,
	dmg float64, now time.Time, cause string) (float64, string) {
	if victim.dead || victim.eliminated || r.phase == "finished" {
		return 0, "dead"
	}
	if now.Before(victim.dodgeUntil) {
		// Né thành công: mở cửa sổ phản công + cắt chuỗi kẻ tấn công (tech).
		victim.counterUntil = now.Add(1200 * time.Millisecond)
		if source != nil {
			source.arenaComboReset()
		}
		return 0, "dodged"
	}
	note := ""
	if now.Before(victim.guardUntil) {
		// Parry: đỡ đúng nhịp 280ms đầu -> phản đòn, choáng kẻ tấn công.
		if now.Sub(victim.guardStartAt) <= 280*time.Millisecond && source != nil && source != victim {
			source.stunnedUntil = now.Add(700 * time.Millisecond)
			source.arenaComboReset()
			victim.counterUntil = now.Add(1200 * time.Millisecond)
			victim.comboScore += 30
			return 0, "parried"
		}
		dmg *= 0.3
		note = "blocked"
		if source != nil {
			source.arenaComboReset() // phá đỡ/tech: chuỗi dài bị cắt khi bị đỡ
		}
	}
	if victim.shield > 0 && now.Before(victim.shieldUntil) {
		absorbed := math.Min(victim.shield, dmg)
		victim.shield -= absorbed
		dmg -= absorbed
		if absorbed > 0 {
			note = "shielded"
		}
	}
	if dmg < 0 {
		dmg = 0
	}
	dmg = math.Round(dmg*10) / 10
	victim.hp -= dmg
	victim.arenaComboReset()
	victim.rage = math.Min(100, victim.rage+12) // tích nộ khi bị đánh
	if source != nil && source != victim {
		victim.lastHurtBy[source.p.id] = now
		source.dmgDealt += dmg
		source.score += int(dmg)
		if r.mode == "pve" {
			// Sát thương lên người không tính đóng góp PvE.
		}
	}
	if victim.hp <= 0 {
		h.arenaKOLocked(r, victim, source, now, cause)
		return dmg, "ko"
	}
	return dmg, note
}

func arenaSegBlocked(x1, z1, x2, z2 float64) bool {
	// Đoạn thẳng có cắt vật cản lớn nào không (slab test), bỏ qua khi
	// một đầu nằm trong vật cản (đứng sát/leo lên sạp).
	for _, o := range arenaObstacles {
		minX, maxX := o[0]-o[2]/2, o[0]+o[2]/2
		minZ, maxZ := o[1]-o[3]/2, o[1]+o[3]/2
		inside := func(x, z float64) bool {
			return x > minX-0.05 && x < maxX+0.05 && z > minZ-0.05 && z < maxZ+0.05
		}
		if inside(x1, z1) || inside(x2, z2) {
			continue
		}
		dx, dz := x2-x1, z2-z1
		tmin, tmax := 0.0, 1.0
		ok := true
		for _, axis := range []struct{ p, d, lo, hi float64 }{
			{x1, dx, minX, maxX}, {z1, dz, minZ, maxZ},
		} {
			if math.Abs(axis.d) < 1e-9 {
				if axis.p < axis.lo || axis.p > axis.hi {
					ok = false
				}
				continue
			}
			t1 := (axis.lo - axis.p) / axis.d
			t2 := (axis.hi - axis.p) / axis.d
			if t1 > t2 {
				t1, t2 = t2, t1
			}
			if t1 > tmin {
				tmin = t1
			}
			if t2 < tmax {
				tmax = t2
			}
			if tmin > tmax {
				ok = false
			}
		}
		if ok && tmax > 0.02 && tmin < 0.98 {
			return true
		}
	}
	return false
}

func arenaDamageFormula(atkDamage, mul, defDefense float64) float64 {
	dmg := atkDamage*mul - defDefense*0.55
	if dmg < 1 {
		dmg = 1
	}
	if dmg > 60 {
		dmg = 60
	}
	return math.Round(dmg*10) / 10
}

func (h *hub) socialArenaHit(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	h.arenaMapsLocked()
	r := h.arenaByPlayer[p.id]
	if r == nil {
		return errReply("arenaHit", "no_room"), nil
	}
	me := r.fighters[p.id]
	if me == nil || me.dead || me.eliminated {
		return errReply("arenaHit", "dead"), nil
	}
	if now.Before(me.stunnedUntil) {
		return errReply("arenaHit", "stunned"), nil
	}
	if r.phase != "fighting" {
		return errReply("arenaHit", "not_fighting"), nil
	}
	def, known := streetMoves[msg.Move]
	if !known {
		return errReply("arenaHit", "unknown_move"), nil
	}
	if last, ok := me.lastMoveAt[msg.Move]; ok && now.Sub(last) < def.cooldown {
		return errReply("arenaHit", "cooldown"), nil
	}
	if me.stamina < def.stamina {
		return errReply("arenaHit", "stamina"), nil
	}
	me.lastMoveAt[msg.Move] = now
	me.stamina -= def.stamina
	maxTargets := map[string]int{"punch": 2, "kick": 3, "special": 5}[msg.Move]
	weaponMul := 1.0
	if now.Before(me.weaponUntil) {
		if w, ok := comboWeapons[me.weaponKind]; ok {
			weaponMul = w.mul
		} else {
			weaponMul = 1.5
		}
	}
	ultimateReady := msg.Move == "special" && me.rage >= 100
	if ultimateReady {
		maxTargets = 8
	}
	type target struct {
		dist    float64
		fighter *arenaFighter
		npc     *arenaNPC
		barrel  *arenaBarrel
	}
	var targets []target
	blockedAny := false
	inArc := func(tx, tz float64) bool {
		if msg.Move == "special" {
			return true // chiêu diện rộng 360°
		}
		dx, dz := tx-p.x, tz-p.z
		if math.Hypot(dx, dz) < 0.9 {
			return true
		}
		ang := math.Atan2(dx, dz)
		diff := math.Abs(normalizeYaw(ang - p.yaw))
		return diff <= 2.1 // ~120°
	}
	for _, o := range r.fighters {
		if o == me || o.dead || o.eliminated || r.sameSide(me, o) {
			continue
		}
		d := math.Hypot(p.x-o.p.x, p.z-o.p.z)
		if d > def.rangeM || !inArc(o.p.x, o.p.z) {
			continue
		}
		if arenaSegBlocked(p.x, p.z, o.p.x, o.p.z) {
			blockedAny = true
			continue
		}
		targets = append(targets, target{dist: d, fighter: o})
	}
	if r.mode == "pve" || r.mode == "boss" {
		for _, n := range r.npcs {
			if n.dead {
				continue
			}
			d := math.Hypot(p.x-n.x, p.z-n.z)
			if d > def.rangeM+0.3 || !inArc(n.x, n.z) {
				continue
			}
			if arenaSegBlocked(p.x, p.z, n.x, n.z) {
				blockedAny = true
				continue
			}
			targets = append(targets, target{dist: d, npc: n})
		}
	}
	for _, b := range r.barrels {
		if !b.active {
			continue
		}
		d := math.Hypot(p.x-b.x, p.z-b.z)
		if d <= def.rangeM && inArc(b.x, b.z) && !arenaSegBlocked(p.x, p.z, b.x, b.z) {
			targets = append(targets, target{dist: d, barrel: b})
		}
	}
	sort.Slice(targets, func(i, j int) bool { return targets[i].dist < targets[j].dist })
	if len(targets) > maxTargets {
		targets = targets[:maxTargets]
	}
	hits := []map[string]any{}
	hitAny := false
	for _, t := range targets {
		switch {
		case t.fighter != nil:
			frac := 1.0
			if t.fighter.maxHp > 0 {
				frac = t.fighter.hp / t.fighter.maxHp
			}
			cr := me.arenaComboRegister(msg.Move, frac, now.Before(t.fighter.launchedUntil), false, now)
			dmg := arenaDamageFormula(me.stats.Damage*weaponMul, def.mul, t.fighter.stats.Defense) * cr.dmgMul
			real, note := h.arenaDamagePlayerLocked(r, t.fighter, me, dmg, now, "đòn đánh")
			if real > 0 || note == "dodged" || note == "parried" {
				hitAny = true
			}
			if real > 0 {
				if cr.launch {
					t.fighter.launchedUntil = now.Add(900 * time.Millisecond)
				}
				// Đẩy lùi + hất tường nảy: chạm biên/vật cản thì thêm dmg + điểm.
				dx, dz := t.fighter.p.x-p.x, t.fighter.p.z-p.z
				dl := math.Hypot(dx, dz)
				if dl > 0.01 {
					kb := 0.3
					if msg.Move == "kick" {
						kb = 0.55
					} else if msg.Move == "special" {
						kb = 0.8
					}
					nx := t.fighter.p.x + dx/dl*kb
					nz := t.fighter.p.z + dz/dl*kb
					if nx < -27 || nx > 27 || nz < -3.2 || nz > 5.8 || arenaSegBlocked(t.fighter.p.x, t.fighter.p.z, nx, nz) {
						me.comboScore += 35
						cr.notes = append(cr.notes, "wall-bounce")
						h.arenaDamagePlayerLocked(r, t.fighter, me, 5, now, "hất tường")
					}
					t.fighter.p.x = math.Max(-27, math.Min(27, nx))
					t.fighter.p.z = math.Max(-3.2, math.Min(5.8, nz))
				}
				// Combo đồng đội: đồng đội vừa đánh cùng mục tiêu trong 2s.
				for id, at := range t.fighter.lastHurtBy {
					if id != p.id && now.Sub(at) <= 2*time.Second {
						if mate := r.fighters[id]; mate != nil && r.sameSide(me, mate) && mate != me {
							me.teamCombo++
							mate.teamCombo++
							me.comboScore += 20
							cr.notes = append(cr.notes, "team-combo")
							break
						}
					}
				}
			}
			hits = append(hits, map[string]any{
				"targetId": t.fighter.p.id, "name": t.fighter.p.name,
				"dmg": real, "note": note, "ko": note == "ko",
				"combo": me.combo, "comboScore": me.comboScore,
				"comboRank": comboRankOf(me.comboScore), "comboNotes": cr.notes,
				"x": t.fighter.p.x, "z": t.fighter.p.z})
		case t.npc != nil:
			frac := 1.0
			if t.npc.maxHp > 0 {
				frac = t.npc.hp / t.npc.maxHp
			}
			cr := me.arenaComboRegister(msg.Move, frac, false, t.npc.boss, now)
			dmg := arenaDamageFormula(me.stats.Damage*weaponMul, def.mul, t.npc.def) * cr.dmgMul
			if now.Before(t.npc.spawnAt.Add(300 * time.Millisecond)) {
				dmg = 0
			}
			t.npc.hp -= dmg
			me.dmgDealt += dmg
			me.score += int(dmg)
			r.waveDmg[p.id] += dmg
			hitAny = true
			ko := false
			if t.npc.hp <= 0 && !t.npc.dead {
				t.npc.hp = 0
				t.npc.dead = true
				ko = true
				me.ko++
				me.score += 50
				me.p.account.BattleKOs++
				h.markDirtyLocked()
				r.addFeed(fmt.Sprintf("💥 %s hạ %s!", p.name, t.npc.name))
			}
			hits = append(hits, map[string]any{
				"targetId": t.npc.id, "name": t.npc.name, "dmg": dmg,
				"note": "", "ko": ko, "combo": me.combo,
				"comboScore": me.comboScore, "comboRank": comboRankOf(me.comboScore),
				"comboNotes": cr.notes, "x": t.npc.x, "z": t.npc.z})
		case t.barrel != nil:
			dmg := arenaDamageFormula(me.stats.Damage*weaponMul, def.mul, 0)
			t.barrel.hp -= dmg
			hitAny = true
			note := ""
			if t.barrel.hp <= 0 && t.barrel.active {
				t.barrel.active = false
				t.barrel.respawnAt = now.Add(30 * time.Second)
				note = "explosion"
				r.addFeed(fmt.Sprintf("🧨 %s phá thùng nổ!", p.name))
				// Nổ diện rộng: địch quanh thùng ăn 12 sát thương.
				for _, o := range r.fighters {
					if o == me || o.dead || r.sameSide(me, o) {
						continue
					}
					if math.Hypot(t.barrel.x-o.p.x, t.barrel.z-o.p.z) <= 2.2 {
						h.arenaDamagePlayerLocked(r, o, me, 12, now, "thùng nổ")
					}
				}
				if r.mode == "pve" {
					for _, n := range r.npcs {
						if !n.dead && math.Hypot(t.barrel.x-n.x, t.barrel.z-n.z) <= 2.2 {
							n.hp -= 18
							r.waveDmg[p.id] += 18
							if n.hp <= 0 {
								n.hp, n.dead = 0, true
								me.ko++
								me.score += 50
								r.addFeed(fmt.Sprintf("🧨 Thùng nổ hạ %s!", n.name))
							}
						}
					}
				}
			}
			hits = append(hits, map[string]any{
				"targetId": t.barrel.id, "name": "Thùng nổ", "dmg": dmg,
				"note": note, "ko": note == "explosion", "x": t.barrel.x, "z": t.barrel.z})
		}
	}
	if !hitAny {
		me.arenaComboReset()
	}
	last := map[string]any{
		"by": p.id, "move": msg.Move, "hits": hits,
		"miss": !hitAny, "blockedByObstacle": blockedAny && !hitAny,
	}
	reply := okReply("arenaHit", map[string]any{
		"hit": hitAny, "hits": hits, "miss": !hitAny,
		"blockedByObstacle": blockedAny && !hitAny,
		"state":             h.arenaStateForLocked(r, me, last, now),
	})
	return reply, h.arenaPushesLocked(r, last, now)
}

func (h *hub) socialArenaGuard(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	h.arenaMapsLocked()
	r := h.arenaByPlayer[p.id]
	if r == nil {
		return errReply("arenaGuard", "no_room"), nil
	}
	me := r.fighters[p.id]
	if me == nil || me.dead || me.eliminated {
		return errReply("arenaGuard", "dead"), nil
	}
	def, known := streetGuardMoves[msg.Move]
	if !known {
		return errReply("arenaGuard", "unknown_move"), nil
	}
	if last, ok := me.lastGuardAt[msg.Move]; ok && now.Sub(last) < def.cooldown {
		return errReply("arenaGuard", "cooldown"), nil
	}
	if me.stamina < def.stamina {
		return errReply("arenaGuard", "stamina"), nil
	}
	me.lastGuardAt[msg.Move] = now
	me.stamina -= def.stamina
	if msg.Move == "guard" {
		me.guardUntil = now.Add(def.window)
		me.guardStartAt = now
	} else {
		me.dodgeUntil = now.Add(def.window)
	}
	last := map[string]any{"by": p.id, "move": msg.Move, "hits": []map[string]any{}}
	reply := okReply("arenaGuard", map[string]any{
		"move": msg.Move, "state": h.arenaStateForLocked(r, me, last, now)})
	return reply, h.arenaPushesLocked(r, last, now)
}

func (h *hub) socialArenaPickup(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	h.arenaMapsLocked()
	r := h.arenaByPlayer[p.id]
	if r == nil {
		return errReply("arenaPickup", "no_room"), nil
	}
	me := r.fighters[p.id]
	if me == nil || me.dead || me.eliminated {
		return errReply("arenaPickup", "dead"), nil
	}
	for _, it := range r.items {
		if it.id != msg.ID {
			continue
		}
		if !it.active {
			return errReply("arenaPickup", "taken"), nil
		}
		if math.Hypot(p.x-it.x, p.z-it.z) > 1.7 {
			return errReply("arenaPickup", "too_far"), nil
		}
		it.active = false
		it.respawnAt = now.Add(20 * time.Second)
		label := ""
		switch it.kind {
		case "heal":
			me.hp = math.Min(me.maxHp, me.hp+me.maxHp*0.4)
			label = "❤️ hồi máu"
		case "speed":
			me.speedUntil = now.Add(8 * time.Second)
			label = "💨 tăng tốc 8s"
		case "shield":
			me.shield = 30
			me.shieldUntil = now.Add(15 * time.Second)
			label = "🛡️ khiên 30"
		default:
			if w, ok := comboWeapons[it.kind]; ok {
				me.weaponUntil = now.Add(15 * time.Second)
				me.weaponKind = it.kind
				label = w.label + " combo vũ khí chợ 15s"
			}
		}
		r.addFeed(fmt.Sprintf("%s nhặt %s", p.name, label))
		last := map[string]any{"by": p.id, "move": "pickup", "kind": it.kind,
			"label": label, "hits": []map[string]any{}}
		reply := okReply("arenaPickup", map[string]any{
			"kind": it.kind, "label": label,
			"state": h.arenaStateForLocked(r, me, last, now)})
		return reply, h.arenaPushesLocked(r, last, now)
	}
	return errReply("arenaPickup", "not_found"), nil
}

func (h *hub) arenaLeaveLocked(p *player, now time.Time, cause string) []outMsg {
	h.arenaMapsLocked()
	r := h.arenaByPlayer[p.id]
	if r == nil {
		return nil
	}
	me := r.fighters[p.id]
	if me != nil {
		h.arenaSaved[p.id+"|"+r.code] = arenaSavedScore{
			ko: me.ko, deaths: me.deaths, assists: me.assists, score: me.score,
			streak: me.streak, best: me.bestStreak, dmg: me.dmgDealt,
			team: me.team, at: now,
		}
	}
	delete(r.fighters, p.id)
	delete(h.arenaByPlayer, p.id)
	for i, id := range r.order {
		if id == p.id {
			r.order = append(r.order[:i], r.order[i+1:]...)
			break
		}
	}
	r.addFeed(fmt.Sprintf("🏳️ %s rời đấu trường (%s)", p.name, cause))
	if r.hostID == p.id && len(r.order) > 0 {
		r.hostID = r.order[0]
	}
	if len(r.fighters) == 0 {
		delete(h.arenaRooms, r.code)
		return nil
	}
	// Phân xử khi rời/ngắt giữa trận.
	if r.phase == "fighting" {
		switch {
		case r.mode == "duel":
			for _, f := range r.fighters {
				h.arenaFinishLocked(r, f, -1, "đối thủ rời trận")
			}
		case r.isTeamMode():
			teams := [2]int{}
			for _, f := range r.fighters {
				if f.team == 0 || f.team == 1 {
					teams[f.team]++
				}
			}
			if teams[0] == 0 && teams[1] > 0 {
				h.arenaFinishLocked(r, nil, 1, "đội Đỏ rời hết")
			} else if teams[1] == 0 && teams[0] > 0 {
				h.arenaFinishLocked(r, nil, 0, "đội Xanh rời hết")
			}
		case r.mode == "survival":
			alive := r.aliveFighters()
			if len(alive) == 1 {
				h.arenaFinishLocked(r, alive[0], -1, "người sống sót cuối cùng")
			}
		}
	}
	return h.arenaPushesLocked(r, nil, now)
}

func (h *hub) arenaDisconnectLocked(p *player, now time.Time) []outMsg {
	return h.arenaLeaveLocked(p, now, "ngắt kết nối")
}

func (h *hub) arenaRoomJSONLocked(r *arenaRoom) map[string]any {
	hostName := ""
	if host := r.fighters[r.hostID]; host != nil {
		hostName = host.p.name
	}
	return map[string]any{
		"code": r.code, "mode": r.mode, "modeLabel": arenaModes[r.mode].label,
		"players": len(r.fighters), "maxPlayers": arenaModes[r.mode].maxPlayers,
		"phase": r.phase, "private": r.private, "host": hostName,
		"wave": r.wave, "targetKO": arenaModes[r.mode].targetKO,
	}
}

func (h *hub) socialArena(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	h.arenaMapsLocked()
	switch msg.Action {
	case "arenaList":
		rooms := []map[string]any{}
		for _, r := range h.arenaRooms {
			if r.private || r.phase == "finished" {
				continue
			}
			rooms = append(rooms, h.arenaRoomJSONLocked(r))
		}
		sort.Slice(rooms, func(i, j int) bool {
			return rooms[i]["players"].(int) > rooms[j]["players"].(int)
		})
		if len(rooms) > 30 {
			rooms = rooms[:30]
		}
		return okReply("arenaList", map[string]any{"rooms": rooms}), nil
	case "arenaCreate":
		if h.arenaByPlayer[p.id] != nil {
			return errReply("arenaCreate", "already_in_room"), nil
		}
		r, reason := h.arenaNewRoomLocked(p, msg, now)
		if r == nil {
			return errReply("arenaCreate", reason), nil
		}
		if reason := h.arenaJoinLocked(p, r, msg, now); reason != "" {
			delete(h.arenaRooms, r.code)
			return errReply("arenaCreate", reason), nil
		}
		me := r.fighters[p.id]
		reply := okReply("arenaCreate", map[string]any{
			"room": r.code, "mode": r.mode,
			"state": h.arenaStateForLocked(r, me, nil, now)})
		return reply, h.arenaPushesLocked(r, nil, now)
	case "arenaJoin":
		code := strings.ToUpper(strings.TrimSpace(msg.Room))
		r := h.arenaRooms[code]
		if r == nil {
			return errReply("arenaJoin", "not_found"), nil
		}
		if reason := h.arenaJoinLocked(p, r, msg, now); reason != "" {
			return errReply("arenaJoin", reason), nil
		}
		me := r.fighters[p.id]
		reply := okReply("arenaJoin", map[string]any{
			"room": r.code, "mode": r.mode,
			"state": h.arenaStateForLocked(r, me, nil, now)})
		return reply, h.arenaPushesLocked(r, nil, now)
	case "arenaQuick":
		if h.arenaByPlayer[p.id] != nil {
			return errReply("arenaQuick", "already_in_room"), nil
		}
		mode := strings.TrimSpace(msg.Mode)
		if _, ok := arenaModes[mode]; !ok {
			return errReply("arenaQuick", "unknown_mode"), nil
		}
		var best *arenaRoom
		for _, r := range h.arenaRooms {
			if r.private || r.mode != mode || r.phase == "finished" {
				continue
			}
			if len(r.fighters) >= arenaModes[mode].maxPlayers {
				continue
			}
			if best == nil || len(r.fighters) > len(best.fighters) {
				best = r
			}
		}
		if best == nil {
			r, reason := h.arenaNewRoomLocked(p, msg, now)
			if r == nil {
				return errReply("arenaQuick", reason), nil
			}
			best = r
		}
		if reason := h.arenaJoinLocked(p, best, msg, now); reason != "" {
			return errReply("arenaQuick", reason), nil
		}
		me := best.fighters[p.id]
		reply := okReply("arenaQuick", map[string]any{
			"room": best.code, "mode": best.mode,
			"state": h.arenaStateForLocked(best, me, nil, now)})
		return reply, h.arenaPushesLocked(best, nil, now)
	case "arenaLeave":
		pushes := h.arenaLeaveLocked(p, now, "rời trận")
		return okReply("arenaLeave", map[string]any{"left": true}), pushes
	case "arenaHit":
		return h.socialArenaHit(p, msg, now)
	case "arenaGuard":
		return h.socialArenaGuard(p, msg, now)
	case "arenaPickup":
		return h.socialArenaPickup(p, msg, now)
	case "arenaChat":
		r := h.arenaByPlayer[p.id]
		if r == nil {
			return errReply("arenaChat", "no_room"), nil
		}
		text := filterSensitive(sanitizeChat(msg.Text))
		if text == "" {
			return errReply("arenaChat", "empty"), nil
		}
		if !allowRate(&p.chatAt, now, chatSpamMax, chatSpamWindow) {
			return errReply("arenaChat", "rate_limit"), nil
		}
		push := outMsg{to: r.memberPlayers(), payload: eventMsg(map[string]any{
			"event": "arenaChat", "room": r.code, "fromId": p.id,
			"from": h.displayNameLocked(p), "text": text})}
		return okReply("arenaChat", map[string]any{"sent": true}), []outMsg{push}
	case "arenaEmote":
		r := h.arenaByPlayer[p.id]
		if r == nil {
			return errReply("arenaEmote", "no_room"), nil
		}
		allowed := map[string]string{
			"wave": "👋", "taunt": "😏", "laugh": "😂",
			"heart": "❤️", "fire": "🔥", "clap": "👏",
		}
		emoji, ok := allowed[msg.Emote]
		if !ok {
			return errReply("arenaEmote", "unknown_emote"), nil
		}
		if !allowRate(&p.chatAt, now, 8, 5*time.Second) {
			return errReply("arenaEmote", "rate_limit"), nil
		}
		push := outMsg{to: r.memberPlayers(), payload: eventMsg(map[string]any{
			"event": "arenaEmote", "room": r.code, "fromId": p.id,
			"from": h.displayNameLocked(p), "emote": msg.Emote, "emoji": emoji})}
		return okReply("arenaEmote", map[string]any{"sent": true}), []outMsg{push}
	}
	return errReply(msg.Action, "unknown_action"), nil
}

func (r *arenaRoom) memberPlayers() []*player {
	out := make([]*player, 0, len(r.order))
	for _, id := range r.order {
		if f := r.fighters[id]; f != nil {
			out = append(out, f.p)
		}
	}
	return out
}

func (r *arenaRoom) zoneRadius(now time.Time) float64 {
	if r.mode != "survival" || r.phase == "waiting" {
		return 30
	}
	elapsed := now.Sub(r.started).Seconds()
	radius := 26 - elapsed*0.22
	if radius < 4 {
		radius = 4
	}
	return radius
}

func (h *hub) arenaStateForLocked(r *arenaRoom, me *arenaFighter, last map[string]any, now time.Time) map[string]any {
	fighterJSON := func(f *arenaFighter) map[string]any {
		respawnIn := 0.0
		if f.dead && !f.eliminated && r.phase == "fighting" {
			respawnIn = math.Max(0, f.respawnAt.Sub(now).Seconds())
		}
		return map[string]any{
			"id": f.p.id, "name": h.displayNameLocked(f.p), "char": f.p.char,
			"x": math.Round(f.p.x*100) / 100, "z": math.Round(f.p.z*100) / 100,
			"yaw": math.Round(f.p.yaw*100) / 100,
			"hp":  math.Max(0, math.Round(f.hp*10)/10), "maxHp": f.maxHp,
			"stamina": math.Round(f.stamina), "combo": f.combo, "team": f.team,
			"comboScore": f.comboScore, "comboRank": comboRankOf(f.comboScore),
			"bestCombo": f.bestCombo, "rage": math.Round(f.rage),
			"launched": now.Before(f.launchedUntil), "stunned": now.Before(f.stunnedUntil),
			"weaponKind": f.weaponKind, "teamCombo": f.teamCombo,
			"ko": f.ko, "deaths": f.deaths, "assists": f.assists,
			"score": f.score, "streak": f.streak, "bestStreak": f.bestStreak,
			"dmgDealt": math.Round(f.dmgDealt), "dead": f.dead,
			"eliminated": f.eliminated, "respawnIn": math.Round(respawnIn*10) / 10,
			"shield": math.Round(f.shield),
			"buffs": map[string]any{
				"speed":  now.Before(f.speedUntil),
				"weapon": now.Before(f.weaponUntil),
				"shield": f.shield > 0 && now.Before(f.shieldUntil),
			},
			"host":  f.p.id == r.hostID,
			"level": clampLevel(f.p.account.Level), "titleId": equippedTitleID(f.p.account),
		}
	}
	players := []map[string]any{}
	for _, id := range r.order {
		if f := r.fighters[id]; f != nil {
			players = append(players, fighterJSON(f))
		}
	}
	npcs := []map[string]any{}
	for _, n := range r.npcs {
		npcs = append(npcs, map[string]any{
			"id": n.id, "name": n.name,
			"x": math.Round(n.x*100) / 100, "z": math.Round(n.z*100) / 100,
			"yaw": math.Round(n.yaw*100) / 100,
			"hp":  math.Max(0, math.Round(n.hp*10)/10), "maxHp": n.maxHp,
			"boss": n.boss, "dead": n.dead,
		})
	}
	items := []map[string]any{}
	for _, it := range r.items {
		items = append(items, map[string]any{
			"id": it.id, "kind": it.kind, "x": it.x, "z": it.z, "active": it.active})
	}
	barrels := []map[string]any{}
	for _, b := range r.barrels {
		barrels = append(barrels, map[string]any{
			"id": b.id, "x": b.x, "z": b.z, "hp": math.Max(0, b.hp), "active": b.active})
	}
	mvpID, mvpName := "", ""
	if m := r.mvp(); m != nil {
		mvpID, mvpName = m.p.id, m.p.name
	}
	out := map[string]any{
		"event": "arenaState", "room": r.code, "mode": r.mode,
		"modeLabel": arenaModes[r.mode].label, "phase": r.phase,
		"maxPlayers": arenaModes[r.mode].maxPlayers,
		"targetKO":   arenaModes[r.mode].targetKO,
		"players":    players, "npcs": npcs, "items": items, "barrels": barrels,
		"feed": append([]string{}, r.feed...),
		"zone": map[string]any{"x": 0.0, "z": 1.0, "r": math.Round(r.zoneRadius(now)*10) / 10},
		"wave": r.wave, "waveState": r.waveState, "bossLevel": r.bossLevel, "bossPhase": r.bossPhase,
		"teamScores": []int{r.teamScore[0], r.teamScore[1]},
		"winnerId":   r.winnerID, "winnerTeam": r.winnerTeam,
		"mvpId": mvpID, "mvpName": mvpName,
		"hostId": r.hostID, "private": r.private,
	}
	if me != nil {
		out["you"] = fighterJSON(me)
		out["cash"] = me.p.account.Cash
		out["battleWins"] = me.p.account.BattleWins
		out["battleKOs"] = me.p.account.BattleKOs
	}
	if last != nil {
		out["last"] = last
	}
	return out
}

func (h *hub) arenaPushesLocked(r *arenaRoom, last map[string]any, now time.Time) []outMsg {
	var pushes []outMsg
	for _, id := range r.order {
		f := r.fighters[id]
		if f == nil {
			continue
		}
		pushes = append(pushes, outMsg{
			to:      []*player{f.p},
			payload: eventMsg(h.arenaStateForLocked(r, f, last, now)),
		})
	}
	return pushes
}

// arenaTickLocked chạy mỗi tick 100ms: hồi thể lực/hồi sinh/vòng bo/
// NPC PvE/vật phẩm/thùng + broadcast trạng thái 10Hz cho từng phòng.
func (h *hub) arenaTickLocked(now time.Time) []outMsg {
	h.arenaMapsLocked()
	var pushes []outMsg
	for code, r := range h.arenaRooms {
		if len(r.fighters) == 0 {
			delete(h.arenaRooms, code)
			continue
		}
		dt := now.Sub(r.lastTick).Seconds()
		if dt < 0 {
			dt = 0
		}
		if dt > 1 {
			dt = 1
		}
		r.lastTick = now
		h.arenaMaybeStartLocked(r, now)
		for _, f := range r.fighters {
			// Kẹp biên đấu trường (chống đi xuyên ra ngoài sân).
			f.p.x = clamp(f.p.x, arenaMinX, arenaMaxX)
			f.p.z = clamp(f.p.z, arenaMinZ, arenaMaxZ)
			if !f.dead && !f.eliminated {
				f.stamina = clamp(f.stamina+streetStaminaRegen*dt, 0, streetMaxStamina)
			}
			if f.dead && !f.eliminated && r.phase == "fighting" &&
				r.mode != "duel" && !now.Before(f.respawnAt) {
				f.dead = false
				f.hp = f.maxHp
				f.stamina = streetMaxStamina
				sx, sz := r.spawnPoint(f)
				f.p.x, f.p.z = sx, sz
				f.p.hasMoved = true
				f.p.lastMove = now
				r.addFeed(fmt.Sprintf("✨ %s hồi sinh", f.p.name))
			}
		}
		for _, it := range r.items {
			if !it.active && !now.Before(it.respawnAt) {
				it.active = true
			}
		}
		for _, b := range r.barrels {
			if !b.active && !now.Before(b.respawnAt) {
				b.active = true
				b.hp = 30
			}
		}
		if r.phase == "fighting" && r.mode == "survival" {
			radius := r.zoneRadius(now)
			for _, f := range r.aliveFighters() {
				if math.Hypot(f.p.x-0, f.p.z-1) > radius {
					h.arenaDamagePlayerLocked(r, f, nil, 4*dt, now, "ngoài vòng bo")
				}
			}
		}
		if r.phase == "fighting" && (r.mode == "pve" || r.mode == "boss") {
			h.arenaPveTickLocked(r, now, dt)
		}
		pushes = append(pushes, h.arenaPushesLocked(r, nil, now)...)
	}
	return pushes
}

func (h *hub) arenaPveTickLocked(r *arenaRoom, now time.Time, dt float64) {
	// Sóng xong: chia thưởng theo đóng góp sát thương, đúng 1 lần/sóng.
	aliveNpc := 0
	for _, n := range r.npcs {
		if !n.dead {
			aliveNpc++
		}
	}
	if r.waveState == "fighting" && aliveNpc == 0 && r.wave > 0 {
		bossWave := r.wave%3 == 0
		pool := int64(15000 * r.wave)
		if bossWave {
			pool = 60000 + int64(r.wave)*5000
		}
		bd := bossByLevel(r.bossLevel)
		if r.mode == "boss" && bd != nil {
			pool = bd.Reward
		}
		total := 0.0
		for _, dmg := range r.waveDmg {
			total += dmg
		}
		if total > 0 {
			for id, dmg := range r.waveDmg {
				f := r.fighters[id]
				if f == nil || dmg <= 0 {
					continue
				}
				share := int64(math.Round(float64(pool) * dmg / total))
				if share > 0 {
					f.p.account.Cash += share
					if r.mode == "boss" && bd != nil {
						addAccountXP(f.p.account, bd.XP)
						if f.p.account.BossKills == nil {
							f.p.account.BossKills = map[string]int{}
						}
						if f.p.account.BossBestMs == nil {
							f.p.account.BossBestMs = map[string]int64{}
						}
						f.p.account.BossKills[bd.ID]++
						elapsed := now.Sub(r.bossStartedAt).Milliseconds()
						if best, ok := f.p.account.BossBestMs[bd.ID]; !ok || elapsed < best {
							f.p.account.BossBestMs[bd.ID] = elapsed
						}
					} else {
						addAccountXP(f.p.account, 10+r.wave)
					}
					f.score += int(share / 1000)
					r.addFeed(fmt.Sprintf("💰 %s nhận %sđ (đóng góp %.0f%% sóng %d)",
						f.p.name, fmt.Sprint(share), dmg/total*100, r.wave))
				}
			}
			h.markDirtyLocked()
		}
		if r.mode == "boss" && bd != nil {
			r.addFeed(fmt.Sprintf("🏆 Hạ %s! Chia thưởng theo đóng góp.", bd.Name))
			r.waveState = "done"
			r.npcs = nil
			h.arenaFinishLocked(r, nil, -1, "hạ boss "+bd.Name)
			return
		}
		r.addFeed(fmt.Sprintf("🎉 Qua sóng %d! Sóng tiếp theo sau 5 giây…", r.wave))
		r.waveState = "between"
		r.betweenAt = now.Add(5 * time.Second)
		r.npcs = nil
		return
	}
	if r.waveState == "between" && !now.Before(r.betweenAt) {
		h.arenaSpawnWaveLocked(r, r.wave+1, now)
		return
	}
	// NPC đuổi người chơi gần nhất còn sống + ra đòn; boss chiêu diện rộng.
	for _, n := range r.npcs {
		if n.dead {
			continue
		}
		var target *arenaFighter
		best := 1e18
		for _, f := range r.aliveFighters() {
			d := math.Hypot(n.x-f.p.x, n.z-f.p.z)
			if d < best {
				best, target = d, f
			}
		}
		if target == nil {
			continue
		}
		n.yaw = math.Atan2(target.p.x-n.x, target.p.z-n.z)
		speed := 2.2
		if n.boss {
			speed = 1.7
			if r.mode == "boss" {
				// Pha máu: <66% pha 2 nhanh+triệu hồi, <33% pha 3 nộ.
				frac := n.hp / n.maxHp
				phase := 1
				if frac <= 0.33 {
					phase = 3
				} else if frac <= 0.66 {
					phase = 2
				}
				if phase > r.bossPhase {
					r.bossPhase = phase
					r.addFeed(fmt.Sprintf("🔥 Boss vào pha %d!", phase))
					if phase == 2 {
						for i := 0; i < 2; i++ {
							r.npcSeq++
							mhp := n.maxHp * 0.06
							r.npcs = append(r.npcs, &arenaNPC{
								id: fmt.Sprintf("npc-%d", r.npcSeq), name: "🥊 Đàn em triệu hồi",
								x: n.x - 3 + float64(i)*6, z: 3.6, hp: mhp, maxHp: mhp,
								dmg: n.dmg * 0.5, def: n.def * 0.5, spawnAt: now,
							})
						}
					}
				}
				if phase == 2 {
					speed = 2.3
				} else if phase == 3 {
					speed = 2.9 // nộ gần chết
				}
			}
		}
		if best > 1.25 {
			n.x += (target.p.x - n.x) / best * speed * dt
			n.z += (target.p.z - n.z) / best * speed * dt
			n.x = clamp(n.x, arenaMinX, arenaMaxX)
			n.z = clamp(n.z, arenaMinZ, arenaMaxZ)
		}
		if n.boss && !now.Before(n.slamAt) && best <= 3.4 {
			slamCd := 7 * time.Second
			if r.mode == "boss" && r.bossPhase >= 2 {
				slamCd = 5 * time.Second
			}
			if r.mode == "boss" && r.bossPhase >= 3 {
				slamCd = 3800 * time.Millisecond
			}
			n.slamAt = now.Add(slamCd)
			r.addFeed("⚠️ Boss chiêu diện rộng — né vùng đỏ!")
			for _, f := range r.aliveFighters() {
				if math.Hypot(n.x-f.p.x, n.z-f.p.z) <= 3.2 {
					dmg := arenaDamageFormula(n.dmg, 1.2, f.stats.Defense)
					h.arenaDamagePlayerLocked(r, f, nil, dmg, now, "chiêu boss")
				}
			}
			continue
		}
		if best <= 1.7 && now.Sub(n.lastAtk) >= 1100*time.Millisecond {
			n.lastAtk = now
			dmg := arenaDamageFormula(n.dmg, 1.0, target.stats.Defense)
			h.arenaDamagePlayerLocked(r, target, nil, dmg, now, n.name)
		}
	}
}
