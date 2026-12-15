// Hàng Rong Zing Me — server Go stdlib-only.
//
// Server là nguồn chân lý cho vị trí (kẹp biên + tốc độ), tài khoản
// (tiền/kho/doanh thu — mọi giao dịch validate phía server theo
// catalog giá gốc), công an tuần tra và bảng xếp hạng. Tài khoản
// nhận diện bằng hash SHA-256 của token client tự sinh (không lưu
// token thô), snapshot JSON ra file để restart còn dữ liệu.
// Giao thức JSON qua WebSocket /ws, snapshot 10 Hz. Xem README.md.
package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"math"
	mrand "math/rand"
	"net/http"
	"os"
	"os/signal"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
)

const (
	// Biên thế giới (mét).
	worldMinX, worldMaxX = -30.0, 30.0
	worldMinZ, worldMaxZ = -6.0, 6.0
	maxSpeed             = 8.0 // m/s
	moveDtMin            = 0.01
	moveDtMax            = 0.5

	// Công an tuần tra.
	policeMinX, policeMaxX = -28.0, 28.0
	policeZ                = 2.2
	policeSpeed            = 1.6 // m/s

	maxNameRunes   = 20
	maxChatRunes   = 200
	chatHistoryMax = 30
	chatSpamMax    = 5
	chatSpamWindow = 5 * time.Second
	tickInterval   = 100 * time.Millisecond // snapshot 10 Hz
	// readTimeout: không nhận frame hợp lệ nào trong chừng này mới coi
	// client chết. Pump ping WS 20s/lần (ws.go) nên client rảnh vẫn có
	// pong gia hạn; 70s cho điện thoại khóa màn hình/chuyển mạng/tunnel
	// ngắn không bị đá oan (trước 30s). Reconnect cùng session thay thế
	// bóng ma ngay nên ghost tối đa 70s không nhân đôi nhân vật.
	readTimeout = 70 * time.Second
	// Trần move/ping mỗi client (vượt thì BỎ gói thừa, không disconnect):
	// client thật move 10Hz + ping 5s/lần, trần này chỉ chặn flood làm
	// nghẽn hub.mu / hàng đợi pong khi đông người.
	moveRateMax    = 60 // move/giây/client
	pingRateMax    = 20 // ping app-level/10 giây/client
	saveDebounce   = time.Second
	startingCash   = 500000
	txIDHistoryMax = 500
	auditMax       = 200
	txRateMax      = 30 // tx/giây/account
	earnRateMax    = 20 // earn/phút/account
	maxSpendAmount = 5000000.0
	maxEarnAmount  = 200000.0
	maxTxQty       = 100
)

// catalog: giá nhập gốc / giá bán gốc (đồng), chốt cứng khớp client.
type catalogItem struct{ buy, sell int64 }

var catalog = map[string]catalogItem{
	"kem-chuoi":       {3000, 7000},
	"bap-luoc":        {4000, 8000},
	"banh-mi":         {8000, 15000},
	"hu-tieu":         {15000, 30000},
	"nuoc-mia":        {5000, 10000},
	"tra-da":          {1000, 3000},
	"xoi":             {7000, 14000},
	"banh-trang-tron": {8000, 16000},
	"che-dau-xanh":    {6000, 12000},
	"ao-thun":         {40000, 80000},
	"dep-to-ong":      {15000, 35000},
	"giay-the-thao":   {120000, 220000},
	"xoai-cat":        {10000, 20000},
	"nuoc-cam":        {8000, 16000},
	"ca-chua":         {6000, 12000},
	"trung-ga":        {3000, 6000},
	"mi-goi":          {3500, 7000},
	"ca-phe":          {8000, 18000},
	"sinh-to-bo":      {12000, 25000},
	"banh-flan":       {6000, 13000},
	"mu-luoi-trai":    {25000, 55000},
	"kinh-mat":        {30000, 70000},
	"quan-short":      {50000, 100000},
	"tui-xach":        {80000, 160000},
	"do-choi":         {20000, 45000},
	"hoa-tuoi":        {15000, 35000},
}

// ---------- Kiểu JSON trên dây ----------

type playerJSON struct {
	ID      string  `json:"id"`
	Name    string  `json:"name"`
	Char    int     `json:"char"`
	Outfit  string  `json:"outfit,omitempty"`  // mã model/trang phục (model_catalog.go)
	Vehicle string  `json:"vehicle,omitempty"` // mã xe đang lái (presence)
	X       float64 `json:"x"`
	Z       float64 `json:"z"`
	Yaw     float64 `json:"yaw"`
	Spread  bool    `json:"spread"`
	Revenue int64   `json:"revenue"`
	Area    string  `json:"area"`
	Level   int     `json:"level"`
	TitleID string  `json:"titleId"`
	// Kinh công: chỉ gửi khi đang trên không (omitempty).
	Y  float64 `json:"y,omitempty"`
	QG int     `json:"qg,omitempty"`
	// Bang hội + trang bị đang mặc (omitempty khi không bang/chưa mặc).
	GuildSummary map[string]any `json:"guildSummary,omitempty"`
	InvPresence  map[string]any `json:"invPresence,omitempty"`
	Pet          string         `json:"pet,omitempty"` // mã thú đi theo (pet_pro.go)
}

type policeJSON struct {
	X float64 `json:"x"`
	Z float64 `json:"z"`
}

type leaderboardEntry struct {
	Name    string `json:"name"`
	Revenue int64  `json:"revenue"`
}

type chatEntry struct {
	Name    string `json:"name"`
	Text    string `json:"text"`
	Level   int    `json:"level,omitempty"`
	TitleID string `json:"titleId,omitempty"`
}

type accountJSON struct {
	Cash          int64            `json:"cash"`
	Inventory     map[string]int   `json:"inventory"`
	Revenue       int64            `json:"revenue"`
	Reputation    int64            `json:"reputation"`
	Level         int              `json:"level"`
	XP            int              `json:"xp"`
	SelectedTitle string           `json:"selectedTitle"`
	TitleRewards  []string         `json:"titleRewards"`
	Potential     potential        `json:"potential"`
	BossKills     map[string]int   `json:"bossKills"`
	BossBestMs    map[string]int64 `json:"bossBestMs"`
	Friends       []string         `json:"friends"`
	Blocked       []string         `json:"blocked"`
	Guild         string           `json:"guild"`
	Couple        string           `json:"couple"`
	Affection     int              `json:"affection"`
	Title         string           `json:"title"`
	Status        string           `json:"status"`
	Frame         string           `json:"frame"`
	BattleWins    int              `json:"battleWins"`
	BattleKOs     int              `json:"battleKOs"`
	RpsWins       int              `json:"rpsWins"`
}

type welcomeMsg struct {
	Type          string             `json:"type"`
	ID            string             `json:"id"`
	Players       []playerJSON       `json:"players"`
	Police        policeJSON         `json:"police"`
	Leaderboard   []leaderboardEntry `json:"leaderboard"`
	ChatHistory   []chatEntry        `json:"chatHistory"`
	Account       accountJSON        `json:"account"`
	SpawnX        float64            `json:"spawnX"`
	SpawnZ        float64            `json:"spawnZ"`
	ServerNowMs   int64              `json:"serverNowMs"`
	GameDayT      float64            `json:"gameDayT"`
	GameHour      float64            `json:"gameHour"`
	GameVersion   string             `json:"gameVersion"`   // client cũ tự cập nhật
	SchemaVersion int                `json:"schemaVersion"` // schema save hiện tại
}

type snapshotMsg struct {
	Type        string             `json:"type"`
	Players     []playerJSON       `json:"players"`
	Police      policeJSON         `json:"police"`
	Leaderboard []leaderboardEntry `json:"leaderboard"`
	Event       map[string]any     `json:"event"`
	Community   map[string]any     `json:"community"`
	ServerNowMs int64              `json:"serverNowMs"`
	GameDayT    float64            `json:"gameDayT"`
	GameHour    float64            `json:"gameHour"`
}

type chatMsg struct {
	Type    string `json:"type"`
	Name    string `json:"name"`
	FromID  string `json:"fromId,omitempty"`
	Text    string `json:"text"`
	Level   int    `json:"level,omitempty"`
	TitleID string `json:"titleId,omitempty"`
}

type txResultMsg struct {
	Type      string         `json:"type"`
	TxID      string         `json:"txId"`
	OK        bool           `json:"ok"`
	Reason    string         `json:"reason"`
	Cash      int64          `json:"cash"`
	Inventory map[string]int `json:"inventory"`
	Revenue   int64          `json:"revenue"`
	Level     int            `json:"level"`
	XP        int            `json:"xp"`
}

// Tin client gửi lên; trường nào không dùng cho type đó thì bỏ qua.
type clientMsg struct {
	Type     string  `json:"type"`
	Name     string  `json:"name"`
	Char     int     `json:"char"`
	Outfit   string  `json:"outfit"`  // hello: mã outfit client chọn, server sanitize
	Vehicle  string  `json:"vehicle"` // move: mã xe đang lái, server sanitize
	Token    string  `json:"token"`
	Session  string  `json:"session"` // session riêng mỗi tab, tách khỏi account token
	X        float64 `json:"x"`
	Z        float64 `json:"z"`
	Y        float64 `json:"y"`        // move kinh công: độ cao (m), server kẹp
	QG       int     `json:"qg"`       // move kinh công: mode 0..9 (qinggong.go)
	VfxKind  int     `json:"vfxKind"`  // type="vfx": mã effect (vfx.go)
	VfxPower int     `json:"vfxPower"` // type="vfx": 0..3
	Yaw      float64 `json:"yaw"`
	Spread   bool    `json:"spread"`
	Text     string  `json:"text"`
	TxID     string  `json:"txId"`
	Kind     string  `json:"kind"`
	ItemID   string  `json:"itemId"`
	Qty      int     `json:"qty"`
	Amount   float64 `json:"amount"`
	Area     string  `json:"area"`

	// Trường social (type="social"); xem social.go.
	Action    string       `json:"action"`
	Q         string       `json:"q"`
	Target    string       `json:"target"`
	Accept    bool         `json:"accept"`
	Reason    string       `json:"reason"`
	Color     string       `json:"color"`
	Channel   string       `json:"channel"`
	Subject   string       `json:"subject"`
	Body      string       `json:"body"`
	ID        string       `json:"id"`
	ListingID string       `json:"listingId"`
	Cash      float64      `json:"cash"`
	Price     float64      `json:"price"`
	Bet       float64      `json:"bet"`
	Choice    int          `json:"choice"`
	Stars     int          `json:"stars"`
	Comment   string       `json:"comment"`
	Title     string       `json:"title"`
	Status    string       `json:"status"`
	Frame     string       `json:"frame"`
	Stats     *battleStats `json:"stats"`
	// Đánh nhau đường phố theo SESSION (mapgame/battle.html).
	TargetSession string `json:"targetSession"`
	Move          string `json:"move"` // punch|kick|special
	// Đấu trường nhiều người (arena.go).
	Room      string `json:"room"`
	Mode      string `json:"mode"`
	Password  string `json:"password"`
	Private   bool   `json:"private"`
	Team      int    `json:"team"`
	Emote     string `json:"emote"`
	StartWave int    `json:"startWave"`
	BossLevel int    `json:"bossLevel"`
	T         int64  `json:"t"` // ping RTT echo
	// Cấp/EXP/danh hiệu (hello + social title/xpGain; xem titles.go).
	Level         int             `json:"level"`
	XP            int             `json:"xp"`
	SelectedTitle string          `json:"selectedTitle"`
	Source        string          `json:"source"`
	Payload       json.RawMessage `json:"payload"` // save/xe/nhà (save_pro.go)
}

// ---------- Tài khoản + snapshot bền ----------

// account là dữ liệu bền của 1 người chơi, khóa theo hash token.
// Mọi truy cập đều dưới hub.mu. txAt/earnAt chỉ trong bộ nhớ.
type account struct {
	Name          string           `json:"name"`
	Char          int              `json:"char"`
	Outfit        string           `json:"outfit,omitempty"` // mã outfit đã sanitize, bền theo account
	Cash          int64            `json:"cash"`
	Inventory     map[string]int   `json:"inventory"`
	Revenue       int64            `json:"revenue"`
	Reputation    int64            `json:"reputation"`
	Level         int              `json:"level"`
	XP            int              `json:"xp"`
	SelectedTitle string           `json:"selectedTitle"`
	TitleRewards  []string         `json:"titleRewards"`
	Potential     potential        `json:"potential"`
	BossKills     map[string]int   `json:"bossKills"`
	BossBestMs    map[string]int64 `json:"bossBestMs"`
	TxIDs         []string         `json:"txIds"`

	// Xã hội (khóa theo tên; xem social.go).
	NameSeq          int64           `json:"nameSeq"`
	Friends          []string        `json:"friends"`
	Blocked          []string        `json:"blocked"`
	FriendRequests   []string        `json:"friendRequests"`
	Friendliness     map[string]int  `json:"friendliness"`
	Guild            string          `json:"guild"`
	Couple           string          `json:"couple"`
	Affection        int             `json:"affection"`
	Title            string          `json:"title"`
	Status           string          `json:"status"`
	Frame            string          `json:"frame"`
	BattleWins       int             `json:"battleWins"`
	BattleKOs        int             `json:"battleKOs"`
	RpsWins          int             `json:"rpsWins"`
	SaveRev          int64           `json:"saveRev"`
	SaveOpIDs        []string        `json:"saveOpIds,omitempty"` // idempotency auto-save
	LastAutoBackupAt int64           `json:"lastAutoBackupAt,omitempty"`
	LastSaveLogAt    int64           `json:"lastSaveLogAt,omitempty"`
	ActiveSlot       string          `json:"activeSlot"`
	Slots            []saveSlot      `json:"slots"`
	SaveBlob         json.RawMessage `json:"saveBlob,omitempty"`
	Vehicles         []vehicleState  `json:"vehicles"`
	ActiveVehicle    string          `json:"activeVehicle"`
	House            *houseState     `json:"house,omitempty"`
	Pets             []petState      `json:"pets,omitempty"` // thú cưng (pet_pro.go)
	ActivePet        string          `json:"activePet,omitempty"`
	SaveLog          []saveLogEntry  `json:"saveLog"`
	Reports          int             `json:"reports"`
	RatingsReceived  []rating        `json:"ratingsReceived"`
	Mail             []mailItem      `json:"mail"`

	ephemeral bool                 `json:"-"` // token không hợp lệ: không lưu file
	txAt      []time.Time          `json:"-"`
	earnAt    []time.Time          `json:"-"`
	xpAt      map[string]time.Time `json:"-"` // cooldown xpGain theo nguồn
}

func newAccount(name string, char int) *account {
	return &account{
		Name: name, Char: char, Cash: startingCash,
		Inventory: map[string]int{"tra-da": 20, "banh-mi": 10, "kem-chuoi": 10, "nuoc-mia": 10}, Level: 1,
		Friends: []string{}, Blocked: []string{}, FriendRequests: []string{},
		Friendliness: make(map[string]int), RatingsReceived: []rating{},
		Mail: []mailItem{},
	}
}

func (a *account) json() accountJSON {
	inv := make(map[string]int, len(a.Inventory))
	for k, v := range a.Inventory {
		inv[k] = v
	}
	friends := append([]string{}, a.Friends...)
	blocked := append([]string{}, a.Blocked...)
	return accountJSON{Cash: a.Cash, Inventory: inv, Revenue: a.Revenue,
		Reputation: a.Reputation, Level: a.Level, XP: a.XP,
		SelectedTitle: a.SelectedTitle,
		TitleRewards:  append([]string{}, a.TitleRewards...),
		Potential:     a.Potential, BossKills: a.BossKills, BossBestMs: a.BossBestMs,
		Friends: friends,
		Blocked: blocked, Guild: a.Guild, Couple: a.Couple,
		Affection: a.Affection, Title: a.Title, Status: a.Status,
		Frame: a.Frame, BattleWins: a.BattleWins, BattleKOs: a.BattleKOs, RpsWins: a.RpsWins}
}

// tokenKey: hash SHA-256 của token (không bao giờ lưu token thô).
// Token hợp lệ 8..64 ký tự; không hợp lệ -> khóa ngẫu nhiên dùng 1
// phiên, account ephemeral không ghi file.
func tokenKey(token string) (key string, ephemeral bool) {
	if n := len([]rune(token)); n >= 8 && n <= 64 {
		sum := sha256.Sum256([]byte(token))
		return hex.EncodeToString(sum[:]), false
	}
	var b [16]byte
	_, _ = rand.Read(b[:])
	return "ephemeral-" + hex.EncodeToString(b[:]), true
}

type diskSnapshot struct {
	SchemaVersion int                 `json:"schemaVersion"`
	SavedAt       int64               `json:"savedAt"`
	Accounts      map[string]*account `json:"accounts"`
	VehListings   []*vehListing       `json:"vehListings"`
	Guilds        map[string]*guild   `json:"guilds"`
	Listings      []*listing          `json:"listings"`
	CommunitySold int64               `json:"communitySold"`
}

// ---------- State phiên ----------

type player struct {
	id       string // định danh SESSION (mỗi tab 1 id), không phải account
	seq      int    // thứ tự kết nối, để hậu tố tên trùng ổn định
	session  string
	name     string
	char     int
	outfit   string
	vehicle  string // mã xe đang lái (presence), rỗng = đi bộ
	x, z     float64
	yaw      float64
	spread   bool
	account  *account
	conn     *WSConn
	hello    bool // đã hello + đã nhận welcome (mới nhận snapshot/chat)
	hasMoved bool
	lastMove time.Time
	chatAt   []time.Time
	moveAt   []time.Time
	pingAt   []time.Time

	area       string
	accountKey string
	qg         qgState      // validator kinh công (qinggong.go)
	vfxGate    vfxGateState // throttle VFX đồng bộ (vfx.go)
	socialAt   []time.Time
	feedAt     []time.Time
	chatChanAt map[string][]time.Time
}

func (p *player) json() playerJSON {
	var rev int64
	level, titleID := 1, ""
	if p.account != nil {
		rev = p.account.Revenue
		level = clampLevel(p.account.Level)
		titleID = equippedTitleID(p.account)
	}
	y, qg := qgPresence(&p.qg)
	return playerJSON{ID: p.id, Name: p.name, Char: p.char, Outfit: p.outfit, Vehicle: p.vehicle, X: p.x, Z: p.z,
		Yaw: p.yaw, Spread: p.spread, Revenue: rev, Area: p.area,
		Level: level, TitleID: titleID, Y: y, QG: qg}
}

// playerJSONLocked: p.json() + guildSummary + invPresence (cần hub để
// tra account/module). Gọi dưới hub.mu (snapshot/welcome).
func (h *hub) playerJSONLocked(p *player) playerJSON {
	j := p.json()
	if p.account != nil {
		j.GuildSummary = h.gdPresenceSummaryLocked(p.account)
		j.InvPresence = h.invPresenceForLocked(p.account)
		j.Pet = petPresenceCode(p.account)
	}
	return j
}

// invPresenceForLocked: trang bị đang mặc cho presence; nil khi chưa
// mặc gì (omitempty). Không tạo profile mới cho người chưa mở hòm đồ.
func (h *hub) invPresenceForLocked(acc *account) map[string]any {
	if acc == nil {
		return nil
	}
	invMu.Lock()
	defer invMu.Unlock()
	prof := invLoadLocked().Profiles[h.accountKeyLocked(acc)]
	if prof == nil || len(prof.Equipped) == 0 {
		return nil
	}
	return invPresenceView(acc, prof)
}

type police struct {
	x   float64
	dir float64 // +1 hoặc -1
}

func (p *police) json() policeJSON { return policeJSON{X: p.x, Z: policeZ} }

// step tiến công an dt giây, ping-pong trong [policeMinX, policeMaxX]
// (phản xạ tại biên để không bao giờ vượt).
func (p *police) step(dt float64) {
	p.x += p.dir * policeSpeed * dt
	for p.x > policeMaxX || p.x < policeMinX {
		if p.x > policeMaxX {
			p.x = 2*policeMaxX - p.x
			p.dir = -1
		}
		if p.x < policeMinX {
			p.x = 2*policeMinX - p.x
			p.dir = 1
		}
	}
}

type auditEntry struct {
	At     time.Time
	Player string
	TxID   string
	Kind   string
	ItemID string
	Qty    int
	Amount float64
	OK     bool
	Reason string
}

type hub struct {
	mu       sync.Mutex
	players  map[string]*player
	accounts map[string]*account // khóa = hash token
	nextID   int
	police   police
	chat     []chatEntry
	audit    []auditEntry
	started  time.Time

	dataFile string
	// Công tắc tạm tắt chat/giao dịch (feature_flags.go), bền qua restart.
	featChat, featTrade bool
	featFile            string
	saveTimer           *time.Timer
	saveMu              sync.Mutex // tuần tự hóa saveNow (timer + shutdown không ghi chồng file tmp)
	tickSeq             int64      // chỉ tickLoop chạm

	// Thống kê disconnect (health): session bị thay khi reconnect chồng,
	// thời gian tick lâu nhất (ms) — tick phình = hub bị chặn ở đâu đó.
	replacedSessions atomic.Int64
	tickMaxMs        atomic.Int64

	// Xã hội.
	guilds        map[string]*guild
	listings      []*listing
	communitySold int64
	feed          []feedEntry
	nextNameSeq   int64
	rpsPending    map[*account]*rpsChallenge
	battlePending map[*account]*battleChallenge
	couplePending map[*account]*coupleProposal
	teaseAt       map[string]time.Time
	rng           *mrand.Rand

	// Đánh nhau đường phố: khóa theo player id (session tab), KHÔNG theo
	// account — 2 tab cùng máy/cùng token vẫn thách/đánh nhau được.
	streetPending map[string]*streetChallenge // challenger player id -> thách chờ
	streetMatches map[string]*streetMatch     // player id -> trận (cả 2 phía)
	streetSeq     int

	// Đấu trường nhiều người (arena.go), khóa theo session tab.
	arenaRooms    map[string]*arenaRoom
	arenaByPlayer map[string]*arenaRoom
	arenaSaved    map[string]arenaSavedScore
	vehListings   []*vehListing
	signKey       []byte
}

func newHub(dataFile string) *hub {
	h := &hub{
		players:       make(map[string]*player),
		accounts:      make(map[string]*account),
		police:        police{x: 0, dir: 1},
		started:       time.Now(),
		dataFile:      dataFile,
		guilds:        make(map[string]*guild),
		rpsPending:    make(map[*account]*rpsChallenge),
		battlePending: make(map[*account]*battleChallenge),
		couplePending: make(map[*account]*coupleProposal),
		teaseAt:       make(map[string]time.Time),
		streetPending: make(map[string]*streetChallenge),
		streetMatches: make(map[string]*streetMatch),
		arenaRooms:    make(map[string]*arenaRoom),
		arenaByPlayer: make(map[string]*arenaRoom),
		arenaSaved:    make(map[string]arenaSavedScore),
		rng:           mrand.New(mrand.NewSource(time.Now().UnixNano())),
	}
	h.load()
	h.loadFeatureFlags()
	return h
}

// load nạp snapshot từ file nếu có. File chính hỏng: khôi phục sao lưu
// xoay vòng gần nhất (.bak1..bak3) và báo rõ trong log; hỏng hết mới trống.
func (h *hub) load() {
	for _, candidate := range []string{h.dataFile, h.dataFile + ".bak1", h.dataFile + ".bak2", h.dataFile + ".bak3"} {
		data, err := os.ReadFile(candidate)
		if err != nil {
			if candidate == h.dataFile && !os.IsNotExist(err) {
				log.Printf("đọc %s lỗi: %v", candidate, err)
			}
			continue
		}
		var snap diskSnapshot
		if err := json.Unmarshal(data, &snap); err != nil {
			log.Printf("parse %s lỗi: %v — thử sao lưu kế tiếp", candidate, err)
			continue
		}
		for key, acc := range snap.Accounts {
			if acc.Inventory == nil {
				acc.Inventory = make(map[string]int)
			}
			normalizeLevelXP(acc)
			if acc.Friendliness == nil {
				acc.Friendliness = make(map[string]int)
			}
			if acc.NameSeq > h.nextNameSeq {
				h.nextNameSeq = acc.NameSeq
			}
			acc.ensureSlotsLocked()
			if snap.SchemaVersion < saveSchemaVersion {
				// Migration save cũ lên schema hiện tại: giữ nguyên mọi
				// trường, chỉ bổ sung mặc định còn thiếu + ghi nhật ký.
				acc.logSave("migration", fmt.Sprintf("schema v%d -> v%d",
					snap.SchemaVersion, saveSchemaVersion))
			}
			h.accounts[key] = acc
		}
		for name, g := range snap.Guilds {
			h.guilds[name] = g
		}
		h.listings = snap.Listings
		h.vehListings = snap.VehListings
		h.communitySold = snap.CommunitySold
		if candidate != h.dataFile {
			log.Printf("⚠️ File save chính hỏng/thiếu — ĐÃ KHÔI PHỤC từ sao lưu %s (%d tài khoản)", candidate, len(h.accounts))
		} else {
			log.Printf("đã nạp %d tài khoản từ %s (schema v%d)", len(h.accounts), h.dataFile, snap.SchemaVersion)
		}
		return
	}
	log.Printf("không có file save hợp lệ ở %s (bắt đầu trống)", h.dataFile)
}

// markDirtyLocked lên lịch ghi file sau saveDebounce (gộp nhiều thay
// đổi liên tiếp thành 1 lần ghi). Gọi dưới hub.mu.
func (h *hub) markDirtyLocked() {
	if h.saveTimer != nil {
		return
	}
	h.saveTimer = time.AfterFunc(saveDebounce, func() {
		h.mu.Lock()
		h.saveTimer = nil
		h.mu.Unlock()
		h.saveNow()
	})
}

// stashAllLocked: ghi nhân vật đang chơi vào ô lưu của nó trước khi snapshot.
func (h *hub) stashAllLocked() {
	for _, acc := range h.accounts {
		if !acc.ephemeral {
			acc.stashActiveLocked()
		}
	}
}

// clone*ForSave: sao chép SÂU mọi trường tham chiếu (map/slice/RawMessage/
// con trỏ) dưới hub.mu để saveNow marshal + ghi file NGOÀI khóa mà không
// đua dữ liệu với handler đang sửa account (bản cũ copy nông Slots/
// Vehicles/House/SaveBlob: marshal ngoài khóa có thể đọc map đang bị ghi
// -> panic concurrent map iteration/write, giết cả server).
func cloneStrIntMap(m map[string]int) map[string]int {
	if m == nil {
		return nil
	}
	out := make(map[string]int, len(m))
	for k, v := range m {
		out[k] = v
	}
	return out
}

func cloneStrI64Map(m map[string]int64) map[string]int64 {
	if m == nil {
		return nil
	}
	out := make(map[string]int64, len(m))
	for k, v := range m {
		out[k] = v
	}
	return out
}

func cloneVehicle(v vehicleState) vehicleState {
	v.Upgrades = cloneStrIntMap(v.Upgrades)
	v.Accessories = append([]string(nil), v.Accessories...)
	return v
}

func cloneVehicles(vs []vehicleState) []vehicleState {
	if vs == nil {
		return nil
	}
	out := make([]vehicleState, len(vs))
	for i, v := range vs {
		out[i] = cloneVehicle(v)
	}
	return out
}

func cloneHouse(hs *houseState) *houseState {
	if hs == nil {
		return nil
	}
	cp := *hs
	cp.Decor = append([]decorItem(nil), hs.Decor...)
	cp.Yard = append([]string(nil), hs.Yard...)
	return &cp
}

func cloneSlot(sl saveSlot) saveSlot {
	sl.Inventory = cloneStrIntMap(sl.Inventory)
	sl.TitleRewards = append([]string(nil), sl.TitleRewards...)
	sl.BossKills = cloneStrIntMap(sl.BossKills)
	sl.BossBestMs = cloneStrI64Map(sl.BossBestMs)
	sl.Blob = append(json.RawMessage(nil), sl.Blob...)
	sl.Vehicles = cloneVehicles(sl.Vehicles)
	sl.House = cloneHouse(sl.House)
	return sl
}

func cloneAccountForSave(acc *account) *account {
	cp := *acc
	cp.Inventory = cloneStrIntMap(acc.Inventory)
	cp.TxIDs = append([]string(nil), acc.TxIDs...)
	cp.SaveOpIDs = append([]string(nil), acc.SaveOpIDs...)
	cp.Friends = append([]string(nil), acc.Friends...)
	cp.Blocked = append([]string(nil), acc.Blocked...)
	cp.FriendRequests = append([]string(nil), acc.FriendRequests...)
	cp.Friendliness = cloneStrIntMap(acc.Friendliness)
	cp.TitleRewards = append([]string(nil), acc.TitleRewards...)
	cp.BossKills = cloneStrIntMap(acc.BossKills)
	cp.BossBestMs = cloneStrI64Map(acc.BossBestMs)
	cp.RatingsReceived = append([]rating(nil), acc.RatingsReceived...)
	cp.Mail = append([]mailItem(nil), acc.Mail...)
	cp.SaveLog = append([]saveLogEntry(nil), acc.SaveLog...)
	cp.SaveBlob = append(json.RawMessage(nil), acc.SaveBlob...)
	cp.Vehicles = cloneVehicles(acc.Vehicles)
	cp.House = cloneHouse(acc.House)
	if acc.Slots != nil {
		cp.Slots = make([]saveSlot, len(acc.Slots))
		for i, sl := range acc.Slots {
			cp.Slots[i] = cloneSlot(sl)
		}
	}
	return &cp
}

// saveNow ghi snapshot nguyên tử (file tạm + rename). Account
// ephemeral không được ghi.
func (h *hub) saveNow() {
	h.saveMu.Lock()
	defer h.saveMu.Unlock()
	h.mu.Lock()
	h.stashAllLocked()
	snap := diskSnapshot{
		SchemaVersion: saveSchemaVersion,
		SavedAt:       time.Now().UnixMilli(),
		Accounts:      make(map[string]*account, len(h.accounts)),
		Guilds:        make(map[string]*guild, len(h.guilds)),
		CommunitySold: h.communitySold,
	}
	for key, acc := range h.accounts {
		if acc.ephemeral {
			continue
		}
		snap.Accounts[key] = cloneAccountForSave(acc)
	}
	for name, g := range h.guilds {
		cp := *g
		cp.Officers = append([]string(nil), g.Officers...)
		cp.Members = append([]string(nil), g.Members...)
		snap.Guilds[name] = &cp
	}
	for _, l := range h.vehListings {
		cp := *l
		cp.Vehicle = cloneVehicle(l.Vehicle)
		snap.VehListings = append(snap.VehListings, &cp)
	}
	for _, l := range h.listings {
		cp := *l
		snap.Listings = append(snap.Listings, &cp)
	}
	h.mu.Unlock()

	data, err := json.Marshal(snap)
	if err != nil {
		log.Printf("marshal snapshot lỗi: %v", err)
		return
	}
	tmp := h.dataFile + ".tmp"
	f, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		log.Printf("ghi %s lỗi: %v", tmp, err)
		return
	}
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		log.Printf("ghi %s lỗi: %v", tmp, err)
		return
	}
	if err := f.Sync(); err != nil {
		log.Printf("fsync %s lỗi: %v", tmp, err)
	}
	if err := f.Close(); err != nil {
		log.Printf("đóng %s lỗi: %v", tmp, err)
		return
	}
	// Sao lưu xoay vòng: bak3 <- bak2 <- bak1 <- file chính hiện tại.
	_ = os.Rename(h.dataFile+".bak2", h.dataFile+".bak3")
	_ = os.Rename(h.dataFile+".bak1", h.dataFile+".bak2")
	_ = os.Rename(h.dataFile, h.dataFile+".bak1")
	if err := os.Rename(tmp, h.dataFile); err != nil {
		log.Printf("rename snapshot lỗi: %v — khôi phục bak1", err)
		_ = os.Rename(h.dataFile+".bak1", h.dataFile)
	}
}

// displayNameLocked: 2 tab cùng tài khoản/tên -> "Tên", "Tên (2)", "Tên (3)"
// theo thứ tự kết nối, để phân biệt nhân vật trên phố + chat.
func (h *hub) displayNameLocked(p *player) string {
	idx := 0
	for _, o := range h.players {
		if o.accountKey == p.accountKey && o.name == p.name && o.seq < p.seq {
			idx++
		}
	}
	if idx == 0 {
		return p.name
	}
	return fmt.Sprintf("%s (%d)", p.name, idx+1)
}

// playersLocked: mọi SESSION đã hello (2 tab cùng account = 2 nhân vật),
// sắp theo thứ tự kết nối để snapshot ổn định.
func (h *hub) playersLocked() []playerJSON {
	ps := make([]*player, 0, len(h.players))
	for _, p := range h.players {
		if p.hello {
			ps = append(ps, p)
		}
	}
	sort.Slice(ps, func(i, j int) bool { return ps[i].seq < ps[j].seq })
	out := make([]playerJSON, 0, len(ps))
	for _, p := range ps {
		j := h.playerJSONLocked(p)
		j.Name = h.displayNameLocked(p)
		out = append(out, j)
	}
	return out
}

// sanitizeSession: giữ [a-zA-Z0-9-], dài 8..64; không hợp lệ -> "".
func sanitizeSession(s string) string {
	if len(s) < 8 || len(s) > 64 {
		return ""
	}
	for _, r := range s {
		ok := (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') ||
			(r >= '0' && r <= '9') || r == '-'
		if !ok {
			return ""
		}
	}
	return s
}

func idNum(id string) int {
	n := 0
	fmt.Sscanf(id, "p%d", &n)
	return n
}

// leaderboardLocked: top 10 account đang online theo revenue giảm dần
// (hòa thì theo tên; 1 account 2 kết nối chỉ tính 1 lần).
func (h *hub) leaderboardLocked() []leaderboardEntry {
	seen := make(map[*account]bool)
	out := make([]leaderboardEntry, 0, len(h.players))
	for _, p := range h.players {
		if p.hello && p.account != nil && !seen[p.account] {
			seen[p.account] = true
			out = append(out, leaderboardEntry{Name: p.name, Revenue: p.account.Revenue})
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Revenue != out[j].Revenue {
			return out[i].Revenue > out[j].Revenue
		}
		return out[i].Name < out[j].Name
	})
	if len(out) > 10 {
		out = out[:10]
	}
	return out
}

func (h *hub) onlineCount() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	n := 0
	for _, p := range h.players {
		if p.hello {
			n++
		}
	}
	return n
}

// broadcast gửi payload lớp EVENT cho mọi client đã hello (chat...).
// Chỉ xếp hàng vào write-pump từng client: không chặn hub/tick, client
// chậm không kéo người khác (xem ws.go).
func (h *hub) broadcast(payload []byte) {
	for _, c := range h.helloConns() {
		_ = c.WriteText(payload)
	}
}

// broadcastState như broadcast nhưng lớp STATE theo key: client chậm
// chỉ giữ bản mới nhất (snapshot cũ bị coalesce bỏ, không tích lũy).
func (h *hub) broadcastState(key string, payload []byte) {
	for _, c := range h.helloConns() {
		c.WriteState(key, payload)
	}
}

func (h *hub) helloConns() []*WSConn {
	h.mu.Lock()
	defer h.mu.Unlock()
	conns := make([]*WSConn, 0, len(h.players))
	for _, p := range h.players {
		if p.hello && p.conn != nil {
			conns = append(conns, p.conn)
		}
	}
	return conns
}

// stateKeyFor phân loại push trạng thái tần suất cao để coalesce theo
// key; payload khác là event (FIFO, không bỏ). Chỉ xét push nội bộ
// server sinh (arena/pvp tick + sau đòn), không phải text người dùng.
func stateKeyFor(payload []byte) string {
	switch {
	case bytes.Contains(payload, []byte(`"event":"arenaState"`)):
		return "arenaState"
	case bytes.Contains(payload, []byte(`"event":"pvpState"`)):
		return "pvpState"
	}
	return ""
}

// writePush gửi 1 push cho 1 người nhận đúng lớp của nó.
func writePush(to *player, payload []byte) {
	if to == nil || to.conn == nil {
		return
	}
	if key := stateKeyFor(payload); key != "" {
		to.conn.WriteState(key, payload)
	} else {
		_ = to.conn.WriteText(payload)
	}
}

func (h *hub) writePushes(pushes []outMsg) {
	for _, push := range pushes {
		for _, to := range push.to {
			writePush(to, push.payload)
		}
	}
}

// tickLoop: cập nhật công an + phát snapshot 10 Hz.
func (h *hub) tickLoop() {
	ticker := time.NewTicker(tickInterval)
	defer ticker.Stop()
	last := time.Now()
	for now := range ticker.C {
		tickStart := time.Now()
		dt := now.Sub(last).Seconds()
		last = now
		h.tickSeq++
		h.mu.Lock()
		h.police.step(dt)
		arenaPushes := h.arenaTickLocked(now)
		arenaPushes = append(arenaPushes, h.pvpTickLocked(now)...)
		dayT, gameHour := gameClock(now)
		snap := snapshotMsg{
			Type:        "snapshot",
			Players:     h.playersLocked(),
			Police:      h.police.json(),
			ServerNowMs: now.UnixMilli(), GameDayT: dayT, GameHour: gameHour,
		}
		// Leaderboard/event/community đổi chậm: gửi 1Hz thay vì 10Hz
		// (cắt ~11% payload snapshot khi đông; client giữ bản cũ khi
		// trường vắng/null — applySnapshot đã kiểm Array.isArray/if).
		if h.tickSeq%10 == 1 {
			snap.Leaderboard = h.leaderboardLocked()
			snap.Event = eventInfo(now)
			snap.Community = map[string]any{"sold": h.communitySold,
				"target": communityTarget}
		}
		h.mu.Unlock()
		// Xếp hàng không chặn: client chậm coalesce state, tick không
		// bao giờ chờ socket của bất kỳ ai.
		h.writePushes(arenaPushes)
		if len(snap.Players) > 0 {
			if payload, err := json.Marshal(snap); err == nil {
				h.broadcastState("snapshot", payload)
			}
		}
		if ms := time.Since(tickStart).Milliseconds(); ms > h.tickMaxMs.Load() {
			h.tickMaxMs.Store(ms)
		}
	}
}

// ---------- Hàm thuần (có test) ----------

func clamp(v, lo, hi float64) float64 {
	if math.IsNaN(v) {
		return lo
	}
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// clampToWorld kẹp vị trí vào biên thế giới.
func clampToWorld(x, z float64) (float64, float64) {
	return clamp(x, worldMinX, worldMaxX), clamp(z, worldMinZ, worldMaxZ)
}

// clampMove tính vị trí mới từ gói move: kẹp biên trước, rồi giới hạn
// quãng đường theo maxSpeed * dt (dt kẹp [0.01, 0.5]s). Gói đầu tiên
// (hasMoved=false) được đặt tự do trong biên.
func clampMove(curX, curZ, targetX, targetZ, dt float64, hasMoved bool) (float64, float64) {
	tx, tz := clampToWorld(targetX, targetZ)
	if !hasMoved {
		return tx, tz
	}
	dt = clamp(dt, moveDtMin, moveDtMax)
	maxDist := maxSpeed * dt
	dx, dz := tx-curX, tz-curZ
	dist := math.Hypot(dx, dz)
	if dist <= maxDist || dist == 0 {
		return tx, tz
	}
	scale := maxDist / dist
	return curX + dx*scale, curZ + dz*scale
}

// normalizeYaw đưa yaw về [-π, π].
func normalizeYaw(yaw float64) float64 {
	if math.IsNaN(yaw) || math.IsInf(yaw, 0) {
		return 0
	}
	yaw = math.Mod(yaw+math.Pi, 2*math.Pi)
	if yaw < 0 {
		yaw += 2 * math.Pi
	}
	return yaw - math.Pi
}

// gameClock: giờ game chuẩn server — 1 ngày game = 300 giây thật, giờ
// 6:00→22:00 theo chu kỳ epoch server. Mọi client online dùng chung mốc
// này nên lệch giờ hệ thống máy khách không làm lệch ngày/đêm/sự kiện.
func gameClock(now time.Time) (dayT, hour float64) {
	const dayLengthSec = 300.0
	sec := float64(now.UnixMilli()) / 1000.0
	dayT = math.Mod(sec, dayLengthSec) / dayLengthSec
	if dayT < 0 {
		dayT += 1
	}
	return dayT, 6 + dayT*16
}

func truncateRunes(s string, max int) string {
	r := []rune(s)
	if len(r) > max {
		r = r[:max]
	}
	return string(r)
}

// sanitizeName cắt 20 ký tự; rỗng (sau trim) -> "Người bán".
func sanitizeName(name string) string {
	name = truncateRunes(strings.TrimSpace(name), maxNameRunes)
	if name == "" {
		return "Người bán"
	}
	return name
}

// sanitizeChat cắt 200 ký tự.
func sanitizeChat(text string) string {
	return truncateRunes(strings.TrimSpace(text), maxChatRunes)
}

func clampChar(c int) int {
	if c < 0 {
		return 0
	}
	if c > 2 {
		return 2
	}
	return c
}

func clampQty(q int) int {
	if q < 1 {
		return 1
	}
	if q > maxTxQty {
		return maxTxQty
	}
	return q
}

// allowRate ghi nhận 1 sự kiện lúc now; trả false nếu đã chạm trần
// max sự kiện trong cửa sổ window (sự kiện bị từ chối không ghi nhận).
func allowRate(times *[]time.Time, now time.Time, max int, window time.Duration) bool {
	cutoff := now.Add(-window)
	kept := (*times)[:0]
	for _, t := range *times {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	*times = kept
	if len(kept) >= max {
		return false
	}
	*times = append(*times, now)
	return true
}

// ---------- Giao dịch (server validate) ----------

// applyTx xử lý 1 tx trên account, trả (ok, reason). Gọi dưới hub.mu.
// Không tin amount client: buy/sell kẹp amount quanh giá gốc catalog.
func applyTx(acc *account, msg clientMsg, now time.Time) (bool, string) {
	// Chống trùng: txId đã xử lý thì không áp lại.
	for _, id := range acc.TxIDs {
		if id == msg.TxID {
			return false, "duplicate"
		}
	}
	// Rate limit tổng; tx bị rate-limit không ghi txId (client thử lại được).
	if !allowRate(&acc.txAt, now, txRateMax, time.Second) {
		return false, "rate_limit"
	}
	// Từ đây tx được coi là đã xử lý (kể cả thất bại) để chống trùng.
	acc.TxIDs = append(acc.TxIDs, msg.TxID)
	if len(acc.TxIDs) > txIDHistoryMax {
		acc.TxIDs = acc.TxIDs[len(acc.TxIDs)-txIDHistoryMax:]
	}

	qty := clampQty(msg.Qty)
	switch msg.Kind {
	case "buy", "sell", "gift":
		item, known := catalog[msg.ItemID]
		if !known {
			return false, "unknown_item"
		}
		switch msg.Kind {
		case "buy":
			lo := math.Round(0.7 * float64(item.buy) * float64(qty))
			hi := math.Round(1.4 * float64(item.buy) * float64(qty))
			cost := int64(math.Round(clamp(msg.Amount, lo, hi)))
			if acc.Cash < cost {
				return false, "insufficient_cash"
			}
			acc.Cash -= cost
			acc.Inventory[msg.ItemID] += qty
		case "sell":
			if acc.Inventory[msg.ItemID] < qty {
				return false, "insufficient_inventory"
			}
			hi := math.Round(3 * float64(item.sell) * float64(qty))
			gain := int64(math.Round(clamp(msg.Amount, 0, hi)))
			acc.Inventory[msg.ItemID] -= qty
			if acc.Inventory[msg.ItemID] == 0 {
				delete(acc.Inventory, msg.ItemID)
			}
			acc.Cash += gain
			acc.Revenue += gain
			addAccountXP(acc, 7*qty) // bán hàng +EXP server quyết
		case "gift":
			if acc.Inventory[msg.ItemID] < qty {
				return false, "insufficient_inventory"
			}
			acc.Inventory[msg.ItemID] -= qty
			if acc.Inventory[msg.ItemID] == 0 {
				delete(acc.Inventory, msg.ItemID)
			}
		}
		return true, ""
	case "spend":
		amount := int64(math.Round(clamp(msg.Amount, 0, maxSpendAmount)))
		if acc.Cash < amount {
			return false, "insufficient_cash"
		}
		acc.Cash -= amount
		return true, ""
	case "earn":
		if !allowRate(&acc.earnAt, now, earnRateMax, time.Minute) {
			return false, "rate_limit"
		}
		acc.Cash += int64(math.Round(clamp(msg.Amount, 0, maxEarnAmount)))
		return true, ""
	default:
		return false, "unknown_kind"
	}
}

func (h *hub) handleTx(p *player, msg clientMsg) {
	now := time.Now()
	h.mu.Lock()
	if !p.hello || p.account == nil {
		h.mu.Unlock()
		return
	}
	acc := p.account
	var ok bool
	var reason string
	if msg.TxID == "" || len(msg.TxID) > 128 {
		ok, reason = false, "invalid_tx_id"
	} else {
		ok, reason = applyTx(acc, msg, now)
	}
	// Audit: giữ 200 gần nhất trong bộ nhớ + log ngắn ra stdout.
	h.audit = append(h.audit, auditEntry{
		At: now, Player: p.id, TxID: msg.TxID, Kind: msg.Kind,
		ItemID: msg.ItemID, Qty: msg.Qty, Amount: msg.Amount,
		OK: ok, Reason: reason,
	})
	if len(h.audit) > auditMax {
		h.audit = h.audit[len(h.audit)-auditMax:]
	}
	log.Printf("tx player=%s id=%s kind=%s item=%s qty=%d amount=%.0f ok=%v reason=%s cash=%d",
		p.id, msg.TxID, msg.Kind, msg.ItemID, msg.Qty, msg.Amount, ok, reason, acc.Cash)
	if ok {
		if msg.Kind == "sell" {
			qty := int64(clampQty(msg.Qty))
			h.communitySold += qty
			if g, exists := h.guilds[acc.Guild]; exists {
				g.SoldProgress += qty
			}
		}
		h.markDirtyLocked()
	}
	result := txResultMsg{
		Type: "txResult", TxID: msg.TxID, OK: ok, Reason: reason,
		Cash: acc.Cash, Inventory: acc.json().Inventory, Revenue: acc.Revenue,
		Level: acc.Level, XP: acc.XP,
	}
	// Tiền/kho/cấp vừa đổi: đẩy saveUpdated cho tab/máy khác cùng tài
	// khoản tự cập nhật hiển thị ngay, không reload (txId chống trùng
	// đã chặn nhân đôi giao dịch khi retry).
	var pushes []outMsg
	if ok && (msg.Amount != 0 || msg.Qty != 0) {
		pushes = h.savePushLocked(p, "tx:"+msg.Kind)
	}
	h.mu.Unlock()

	if payload, err := json.Marshal(result); err == nil {
		_ = p.conn.WriteText(payload) // chỉ client gửi
	}
	h.writePushes(pushes)
}

// ---------- HTTP / WebSocket handlers ----------

func cors(w http.ResponseWriter) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
}

func (h *hub) handleRoot(w http.ResponseWriter, r *http.Request) {
	cors(w)
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	fmt.Fprintf(w, "Hàng Rong Zing Me server — %d người đang online\n", h.onlineCount())
}

func (h *hub) handleHealth(w http.ResponseWriter, r *http.Request) {
	cors(w)
	w.Header().Set("Content-Type", "application/json")
	h.mu.Lock()
	var coalesced, queueFull int64
	for _, p := range h.players {
		if p.conn != nil {
			c, q, _, _ := p.conn.Stats()
			coalesced += c
			queueFull += q
		}
	}
	chatOn, tradeOn := h.featChat, h.featTrade
	h.mu.Unlock()
	json.NewEncoder(w).Encode(map[string]any{
		"ok":                true,
		"chat_enabled":      chatOn,
		"trade_enabled":     tradeOn,
		"players":           h.onlineCount(),
		"uptime_seconds":    int64(time.Since(h.started).Seconds()),
		"tick_max_ms":       h.tickMaxMs.Load(),
		"replaced_sessions": h.replacedSessions.Load(),
		"state_coalesced":   coalesced,
		"queue_full_closes": queueFull,
	})
}

func (h *hub) handleWS(w http.ResponseWriter, r *http.Request) {
	cors(w)
	conn, err := UpgradeWebSocket(w, r)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	h.serveClient(conn)
}

// serveClient vòng đời 1 kết nối: đọc tin, xử lý, ngắt thì xóa player
// (account vẫn giữ trong bộ nhớ + file).
func (h *hub) serveClient(conn *WSConn) {
	p := &player{conn: conn}
	// Write-pump tự ping WS 20s/lần (ws.go); read deadline readTimeout
	// gia hạn mỗi frame hợp lệ kể cả pong (client chết bị phát hiện,
	// client rảnh/khóa màn hình ngắn không rớt, proxy không cắt idle).
	conn.Start()
	conn.SetReadDeadline(time.Now().Add(readTimeout))
	conn.SetActivityCallback(func() {
		conn.SetReadDeadline(time.Now().Add(readTimeout))
	})
	defer func() {
		conn.Close()
		h.mu.Lock()
		// Ngắt kết nối giữa trận đường phố: đối thủ thắng (thưởng 1 lần).
		pushes := h.streetDisconnectLocked(p, time.Now())
		h.streetProDisconnectLocked(p, time.Now())
		pushes = append(pushes, h.arenaDisconnectLocked(p, time.Now())...)
		pushes = append(pushes, h.pvpDisconnectLocked(p, time.Now())...)
		h.socialProDisconnectLocked(p)
		if p.id != "" && h.players[p.id] == p {
			delete(h.players, p.id)
		}
		h.mu.Unlock()
		h.writePushes(pushes)
	}()

	for {
		raw, err := conn.ReadMessage()
		if err != nil {
			return
		}
		var msg clientMsg
		if err := json.Unmarshal(raw, &msg); err != nil {
			continue // JSON hỏng: bỏ qua, không ngắt kết nối
		}
		switch msg.Type {
		case "ping":
			if allowRate(&p.pingAt, time.Now(), pingRateMax, 10*time.Second) {
				pong, _ := json.Marshal(map[string]any{"type": "pong", "t": msg.T})
				_ = conn.WriteText(pong)
			}
		case "hello":
			h.handleHello(p, msg)
		case "move":
			h.handleMove(p, msg)
		case "chat":
			h.handleChat(p, msg)
		case "tx":
			h.handleTx(p, msg)
		case "social":
			h.handleSocial(p, msg)
		case "vfx":
			h.handleVfx(p, msg)
		}
	}
}

func (h *hub) handleHello(p *player, msg clientMsg) {
	h.mu.Lock()
	if p.id != "" {
		h.mu.Unlock()
		return // hello lần 2: bỏ qua, giữ id cũ
	}
	h.nextID++
	p.seq = h.nextID
	// Định danh theo SESSION của tab, tách khỏi account token: 2 tab cùng
	// máy (chung localStorage/token/tên) vẫn là 2 nhân vật thấy nhau.
	p.session = sanitizeSession(msg.Session)
	if p.session != "" {
		p.id = "s-" + p.session
	} else {
		p.id = fmt.Sprintf("p%d", h.nextID)
	}
	// Reconnect cùng session (cùng tab rớt mạng nối lại): thay thế phiên cũ
	// ngay, không để bóng ma nhân đôi. Đóng socket cũ; defer của nó chỉ xóa
	// nếu còn là player đăng ký (đã kiểm ở serveClient).
	var replacedPushes []outMsg
	if old, taken := h.players[p.id]; taken && old != p {
		replacedPushes = h.streetDisconnectLocked(old, time.Now())
		h.streetProDisconnectLocked(old, time.Now())
		replacedPushes = append(replacedPushes, h.arenaDisconnectLocked(old, time.Now())...)
		replacedPushes = append(replacedPushes, h.pvpDisconnectLocked(old, time.Now())...)
		h.socialProDisconnectLocked(old)
		delete(h.players, p.id)
		// Vô hiệu hóa socket cũ ngay (move/chat/tx/social đều kiểm
		// hello) rồi đóng CÓ MÃ 4001 + lý do thay vì cắt TCP trần
		// (1006): client phân biệt được "bị phiên mới thay" với rớt
		// mạng để không retry đá vòng lặp phiên đang tốt. Socket đóng
		// sau khi Close frame ra dây (pump) hoặc cưỡng bức 2s (ws.go).
		old.hello = false
		h.replacedSessions.Add(1)
		log.Printf("session %s reconnect chồng: thay phiên cũ (Close 4001)", p.id)
		if old.conn != nil {
			_ = old.conn.WriteClose(4001, "replaced-by-new-session")
		}
	}
	defer func() { h.writePushes(replacedPushes) }()
	p.name = sanitizeName(msg.Name)
	p.char = clampChar(msg.Char)
	// Outfit: client mới gửi mã model/trang phục; client cũ không gửi thì
	// suy từ char cũ. Luôn sanitize, không đá người chơi vì outfit lạ.
	if msg.Outfit != "" {
		p.outfit = encodeOutfitCode(decodeOutfitCode(msg.Outfit))
		p.char = legacyCharFromOutfit(decodeOutfitCode(p.outfit))
	} else {
		p.outfit = encodeOutfitCode(outfitFromLegacyChar(p.char))
	}

	p.area = sanitizeArea(msg.Area)
	key, ephemeral := tokenKey(msg.Token)
	p.accountKey = key
	acc, exists := h.accounts[key]
	if !exists {
		acc = newAccount(p.name, p.char)
		acc.Outfit = p.outfit
		acc.ephemeral = ephemeral
		h.nextNameSeq++
		acc.NameSeq = h.nextNameSeq
		h.accounts[key] = acc
		if !ephemeral {
			h.markDirtyLocked()
		}
	} else {
		// Đồng bộ tên/char/outfit mới nhất client chọn vào account.
		acc.Name, acc.Char, acc.Outfit = p.name, p.char, p.outfit
		if acc.NameSeq == 0 {
			h.nextNameSeq++
			acc.NameSeq = h.nextNameSeq
		}
		if !acc.ephemeral {
			h.markDirtyLocked()
		}
	}
	adoptHelloProfile(acc, msg.Level, msg.XP, msg.SelectedTitle)
	p.account = acc
	// Spawn: ưu tiên đứng cạnh người chơi đang online CÙNG KHU (thấy nhau
	// ngay, không spawn ở gốc trong khi người kia đã đi xa khỏi camera).
	// Không có ai cùng khu: lệch theo số session cùng account.
	sameAccount := 0
	var near *player
	for _, o := range h.players {
		if o.accountKey == key {
			sameAccount++
		}
		if o.hello && o.area == p.area && (near == nil || o.seq > near.seq) {
			near = o
		}
	}
	if near != nil {
		p.x, p.z = clampToWorld(near.x+2.4, near.z+0.9)
		if math.Abs(p.x-near.x) < 0.8 {
			p.x, p.z = clampToWorld(near.x-2.4, near.z+0.9)
		}
	} else {
		p.x = float64(sameAccount) * 1.7
		if p.x > 6.8 {
			p.x = 6.8
		}
		p.z = 1.2
	}
	h.players[p.id] = p

	history := make([]chatEntry, len(h.chat))
	copy(history, h.chat)
	if !h.featChat {
		history = []chatEntry{} // chat tạm tắt: không gửi lịch sử chat cũ
	}
	dayT, gameHour := gameClock(time.Now())
	welcome := welcomeMsg{
		Type:        "welcome",
		ID:          p.id,
		Players:     append(h.playersLocked(), func() playerJSON { j := h.playerJSONLocked(p); j.Name = h.displayNameLocked(p); return j }()),
		SpawnX:      p.x,
		SpawnZ:      p.z,
		Police:      h.police.json(),
		Leaderboard: h.leaderboardLocked(),
		ChatHistory: history,
		Account:     acc.json(),
		ServerNowMs: time.Now().UnixMilli(), GameDayT: dayT, GameHour: gameHour,
		GameVersion: gameVersion, SchemaVersion: saveSchemaVersion,
	}
	// playersLocked/leaderboardLocked chỉ gồm người đã hello; người mới
	// chưa hello nên players tự thêm ở trên, leaderboard snapshot
	// 100ms sau sẽ gồm người mới.
	h.mu.Unlock()

	payload, err := json.Marshal(welcome)
	if err != nil {
		return
	}
	if err := p.conn.WriteText(payload); err != nil {
		return
	}
	// Chỉ sau khi welcome đã xếp hàng mới nhận snapshot/chat; pump ưu
	// tiên event trước state nên snapshot không chạy trước welcome.
	h.mu.Lock()
	p.hello = true
	h.mu.Unlock()
}

func (h *hub) handleMove(p *player, msg clientMsg) {
	now := time.Now()
	h.mu.Lock()
	defer h.mu.Unlock()
	if !p.hello {
		return
	}
	if !allowRate(&p.moveAt, now, moveRateMax, time.Second) {
		return // flood move: bỏ gói thừa, giữ kết nối
	}
	dt := 0.0
	if p.hasMoved {
		dt = now.Sub(p.lastMove).Seconds()
	}
	if msg.Area != "" {
		p.area = sanitizeArea(msg.Area)
	}
	p.vehicle = sanitizeVehicleCode(msg.Vehicle)
	if msg.QG != 0 || msg.Y != 0 || p.qg.y > 0.01 {
		// Kinh công: server kẹp độ cao/tốc độ/thời gian bay theo cấp;
		// gói gian lận bị kẹp + hạ mode, không disconnect (qinggong.go).
		noFly := qgNoFlyArea(p.area) || p.vehicle != ""
		res := qgValidateMove(&p.qg, clampLevel(p.account.Level), noFly,
			p.x, p.z, msg.X, msg.Z, msg.Y, msg.QG, dt)
		p.x, p.z = res.X, res.Z
	} else {
		p.x, p.z = clampMove(p.x, p.z, msg.X, msg.Z, dt, p.hasMoved)
		p.qg.y, p.qg.mode = 0, 0
	}
	p.yaw = normalizeYaw(msg.Yaw)
	p.spread = msg.Spread
	p.hasMoved = true
	p.lastMove = now
}

// handleVfx: VFX đồng bộ — validate whitelist/throttle (vfx.go) rồi
// phát cho người cùng khu trong bán kính (đông người thì lọc priority).
func (h *hub) handleVfx(p *player, msg clientMsg) {
	now := time.Now()
	h.mu.Lock()
	if !p.hello {
		h.mu.Unlock()
		return
	}
	ev, reason := vfxValidate(&p.vfxGate, msg.VfxKind, msg.X, msg.Y, msg.Z,
		msg.Yaw, msg.VfxPower, now)
	if reason != "" {
		h.mu.Unlock()
		return
	}
	crowd := 0
	var to []*player
	for _, o := range h.players {
		if o.hello && o.area == p.area {
			crowd++
		}
	}
	for _, o := range h.players {
		if !o.hello || o == p {
			continue
		}
		dist := math.Hypot(o.x-ev.X, o.z-ev.Z)
		if vfxShouldRelay(p.area, o.area, dist, crowd, ev.Kind) {
			to = append(to, o)
		}
	}
	h.mu.Unlock()
	if len(to) == 0 {
		return
	}
	payload, err := json.Marshal(map[string]any{
		"type": "vfx", "fromId": p.id, "kind": ev.Kind,
		"x": ev.X, "y": ev.Y, "z": ev.Z, "yaw": ev.Yaw, "power": ev.Power,
	})
	if err != nil {
		return
	}
	for _, o := range to {
		if o.conn != nil {
			_ = o.conn.WriteText(payload)
		}
	}
}

func (h *hub) handleChat(p *player, msg clientMsg) {
	h.mu.Lock()
	chatOn := h.featChat
	h.mu.Unlock()
	if !chatOn {
		// Chat đang tạm tắt: báo riêng người gửi, không lưu/không phát.
		if p.conn != nil {
			payload, _ := json.Marshal(map[string]any{
				"type": "chatBlocked", "reason": "chat_disabled",
				"message": "Chat đang tạm tắt"})
			_ = p.conn.WriteText(payload)
		}
		return
	}
	text := filterSensitive(sanitizeChat(msg.Text))
	if text == "" {
		return
	}
	h.mu.Lock()
	if !p.hello || !allowRate(&p.chatAt, time.Now(), chatSpamMax, chatSpamWindow) {
		h.mu.Unlock()
		return
	}
	entry := chatEntry{Name: h.displayNameLocked(p), Text: text,
		Level: clampLevel(p.account.Level), TitleID: equippedTitleID(p.account)}
	h.chat = append(h.chat, entry)
	if len(h.chat) > chatHistoryMax {
		h.chat = h.chat[len(h.chat)-chatHistoryMax:]
	}
	h.mu.Unlock()

	payload, err := json.Marshal(chatMsg{Type: "chat", Name: entry.Name, FromID: p.id, Text: entry.Text,
		Level: entry.Level, TitleID: entry.TitleID})
	if err == nil {
		h.broadcast(payload) // kể cả người gửi
	}
}

func main() {
	host := os.Getenv("HOST")
	if host == "" {
		host = "127.0.0.1"
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8084"
	}
	dataFile := os.Getenv("DATA_FILE")
	if dataFile == "" {
		dataFile = "./hangrong-data.json"
	}
	h := newHub(dataFile)
	go h.tickLoop()

	mux := http.NewServeMux()
	if staticDir := os.Getenv("STATIC_DIR"); staticDir != "" {
		// Một cổng phục vụ cả client tĩnh + /health + /ws (host công khai).
		mux.HandleFunc("/", staticHandler(staticDir))
		log.Printf("phục vụ client tĩnh từ %s", staticDir)
	} else {
		mux.HandleFunc("/", h.handleRoot)
	}
	mux.HandleFunc("/health", h.handleHealth)
	mux.HandleFunc("/api/features", h.handleFeaturesHTTP)
	mux.HandleFunc("/ws", h.handleWS)
	mux.HandleFunc("/auth/config", h.handleAuthConfig)
	mux.HandleFunc("/auth/google", h.handleAuthGoogle)
	// Điểm nối 4 module Pro (user duyệt 2026-12-12): chung 1 server.
	mux.HandleFunc("/pvp/", h.handlePvPHTTP)
	mux.HandleFunc("/social/", h.handleSocialProHTTP)
	mux.HandleFunc("/neighbor/", h.handleNeighborHTTP)
	mux.HandleFunc("/neighborhood/", h.handleNeighborHTTP)
	mux.HandleFunc("/shop-pro/", h.handleShopProHTTP)
	mux.HandleFunc("/marketplace/", h.handleShopProHTTP)

	addr := host + ":" + port
	srv := &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}

	// Shutdown sạch: ghi snapshot lần cuối trước khi thoát.
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		<-sigCh
		log.Print("đang tắt server, ghi snapshot...")
		h.saveNow()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}()

	log.Printf("Hàng Rong Zing Me server nghe tại http://%s (ws: /ws, health: /health, data: %s)", addr, dataFile)
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}
