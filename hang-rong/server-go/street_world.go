package main

// street_world.go — STREET WORLD (sw*): thế giới phố đi bộ chung 8 khu
// trên CÙNG server Go hiện có. Client gửi qua kênh social sẵn có:
// {"type":"social","action":"swState|swMove|swInteract|swFastTravel|
// swQuest", ...} — trường có thể nằm phẳng ở cấp trên (x/z/kind/id/
// txId/area/emote/t) hoặc trong "payload":{x,z,district,anim,seq,
// kind,id,txId} (payload thắng khi cả hai cùng có). Server trả
// socialResult như mọi module Pro; điểm nối duy nhất ở social.go:
// dispatch tiền tố "sw" -> streetWorldLocked, swState/swQuest vào
// readOnlyActions, swMove miễn trần rate-limit social chung (như
// pvpInput) vì client gửi vị trí liên tục.
//
// Dung hòa kiến trúc (không Node/Postgres/Redis): store JSON riêng
// STREET_WORLD_DATA_FILE (mặc định ./hangrong-street-world.json, ghi
// atomic tmp+rename 0600, load lazy lúc action sw* đầu tiên — cùng
// mẫu city_pro.go), khóa theo account id (hash token, p.accountKey).
// Tiền/XP/cấp vẫn nằm ở account chung (account.Cash/Level/XP trong
// main.go, markDirtyLocked sau mỗi action ghi) — không ví thứ hai.
// Schema PostgreSQL tương lai ở street_world_schema.sql cạnh file
// này; server hiện tại KHÔNG đọc file .sql đó.
//
// Server quyết mọi số: biên map 320×240 m (x −160..160, z −120..120),
// tốc độ tối đa 9 m/s, phí fast travel, cấp mở khóa, thưởng khám phá
// + thưởng tương tác ngày đều ở bảng dưới đây; client chỉ mirror để
// hiển thị (swState trả đủ). Action tiền (swInteract/swFastTravel)
// bắt buộc txId idempotent: khóa account+txId trong store, chỉ ghi
// khi thành công, gửi lại trả duplicate:true và không cộng/trừ lần 2.

import (
	"encoding/json"
	"math"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

// ---------- Cấu hình cân bằng (server quyết, swState công khai) ----------

const (
	swMapMinX, swMapMaxX = -160.0, 160.0 // map 320 m ngang
	swMapMinZ, swMapMaxZ = -120.0, 120.0 // map 240 m sâu
	swMaxSpeed           = 9.0           // m/s tối đa khi đi bộ/chạy
	swMoveSlack          = 2.0           // m dung sai jitter mỗi lần move
	swMoveDtCapSec       = 20.0          // trần dt tính quãng đường cho phép
	swSaveThrottle       = time.Second   // ghi file tối đa 1 lần/giây khi chỉ move
	swTxKeep             = 5000          // txId idempotency giữ lại tối đa
	swDailyCapPerKind    = 5             // lần tương tác có thưởng / kind / ngày
	swDailyCapTotal      = 20            // lần tương tác có thưởng / ngày (mọi kind)
	swQuestRewardCash    = int64(500000) // thưởng khám phá đủ 8 khu (1 lần)
	swQuestRewardXP      = 120
)

// swDistrictDef: 1 trong 8 khu. Lưới 4 cột × 2 hàng, mỗi khu 80×120 m
// phủ kín map 320×240; spawn ở tâm khu. id/tên/cấp mở khóa khớp 8 khu
// đầu của mapgame/district-data.js để client dùng chung mã khu.
type swDistrictDef struct {
	ID          string
	Name        string
	UnlockLevel int
	Fee         int64 // phí fast travel tới khu này (đồng/lần)
	SpawnX      float64
	SpawnZ      float64
	MinX, MaxX  float64
	MinZ, MaxZ  float64
}

// Thưởng khám phá lần đầu từng khu (tiền/XP), tăng theo cấp mở khóa.
func (d *swDistrictDef) exploreCash() int64 { return int64(20000 + d.UnlockLevel*10000) }
func (d *swDistrictDef) exploreXP() int     { return 10 + d.UnlockLevel*5 }

var swDistrictList = []swDistrictDef{
	{"pho-co", "Phố Cổ", 1, 0, -120, -60, -160, -80, -120, 0},
	{"lang-que", "Làng Quê — Chợ Quê", 1, 3000, -40, -60, -80, 0, -120, 0},
	{"khu-chung-cu", "Khu Chung Cư", 2, 5000, 40, -60, 0, 80, -120, 0},
	{"khu-cong-nhan", "Khu Công Nhân", 2, 5000, 120, -60, 80, 160, -120, 0},
	{"cho-ben-thanh", "Chợ Bến Thành", 3, 8000, -120, 60, -160, -80, 0, 120},
	{"pho-am-thuc", "Phố Ẩm Thực Đêm", 3, 8000, -40, 60, -80, 0, 0, 120},
	{"ben-song", "Bến Sông — Chợ Nổi Mini", 4, 10000, 40, 60, 0, 80, 0, 120},
	{"pho-di-bo", "Phố Đi Bộ", 4, 10000, 120, 60, 80, 160, 0, 120},
}

var swDistrictByID = func() map[string]*swDistrictDef {
	m := make(map[string]*swDistrictDef, len(swDistrictList))
	for i := range swDistrictList {
		m[swDistrictList[i].ID] = &swDistrictList[i]
	}
	return m
}()

// swDistrictAt suy khu từ tọa độ theo lưới 4×2 (chỉ dùng khi client
// không khai district; client khai khu hợp lệ thì server giữ nguyên
// vì bố cục khu phía client có thể khác lưới tham chiếu này).
func swDistrictAt(x, z float64) string {
	for i := range swDistrictList {
		d := &swDistrictList[i]
		if x >= d.MinX && x < d.MaxX && z >= d.MinZ && z < d.MaxZ {
			return d.ID
		}
	}
	// Cạnh phải/trên cùng của map (x=160 hoặc z=120) thuộc khu biên.
	for i := range swDistrictList {
		d := &swDistrictList[i]
		if x >= d.MinX && x <= d.MaxX && z >= d.MinZ && z <= d.MaxZ {
			return d.ID
		}
	}
	return swDistrictList[0].ID
}

// Anim hợp lệ cho swMove (client mirror đúng danh sách này).
var swAnimWhitelist = map[string]bool{
	"idle": true, "walk": true, "run": true, "talk": true,
	"wave": true, "interact": true, "buy": true, "sell": true,
	"carry": true, "sit": true, "emote": true,
}

// Kind tương tác hợp lệ + thưởng ngày mỗi lần (tiền/XP) trước trần.
// id trùng mã 1 khu = khám phá khu đó (thưởng 1 lần duy nhất, không
// tính vào trần ngày); id còn lại là vật/NPC trong khu.
var swInteractKinds = map[string]struct {
	cash int64
	xp   int
}{
	"stall":      {3000, 2},
	"shop":       {3000, 2},
	"house":      {2000, 2},
	"market":     {5000, 3},
	"square":     {2000, 2},
	"questboard": {5000, 4},
	"gate":       {2000, 2},
	"event":      {8000, 5},
	"npc":        {2000, 3},
}

// ---------- Kiểu bền (STREET_WORLD_DATA_FILE) ----------

type swPlayer struct {
	Name     string  `json:"name"`
	X        float64 `json:"x"`
	Z        float64 `json:"z"`
	District string  `json:"district"`
	Anim     string  `json:"anim"`
	Seq      int64   `json:"seq"`
	HasPos   bool    `json:"hasPos"`
	// LastMoveAt: unix milli lần move/fast-travel hợp lệ gần nhất,
	// mốc tính tốc độ cho lần move kế tiếp (bền qua restart).
	LastMoveAt         int64          `json:"lastMoveAt"`
	Explored           []string       `json:"explored"`
	QuestRewardClaimed bool           `json:"questRewardClaimed"`
	QuestRewardAt      int64          `json:"questRewardAt,omitempty"` // unix giây
	DailyDay           string         `json:"dailyDay"`                // ngày VN YYYY-MM-DD
	DailyCounts        map[string]int `json:"dailyCounts"`             // kind -> lần có thưởng hôm nay
	DailyTotal         int            `json:"dailyTotal"`
	DailyCash          int64          `json:"dailyCash"`
	DailyXP            int            `json:"dailyXp"`
	UpdatedAt          int64          `json:"updatedAt"` // unix giây
}

func (sp *swPlayer) normalize() {
	if sp.Explored == nil {
		sp.Explored = []string{}
	}
	if sp.DailyCounts == nil {
		sp.DailyCounts = map[string]int{}
	}
	if _, ok := swDistrictByID[sp.District]; !ok {
		sp.District = swDistrictList[0].ID
	}
	if !swAnimWhitelist[sp.Anim] {
		sp.Anim = "idle"
	}
	// Lọc explored lạ/trùng từ file cũ hoặc sửa tay.
	seen := map[string]bool{}
	out := sp.Explored[:0]
	for _, id := range sp.Explored {
		if _, ok := swDistrictByID[id]; ok && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	sp.Explored = out
	sp.X = clamp(sp.X, swMapMinX, swMapMaxX)
	sp.Z = clamp(sp.Z, swMapMinZ, swMapMaxZ)
}

func (sp *swPlayer) exploredSet() map[string]bool {
	set := make(map[string]bool, len(sp.Explored))
	for _, id := range sp.Explored {
		set[id] = true
	}
	return set
}

// swRollDaily reset tiến trình tương tác khi sang ngày VN mới.
// Trả true nếu đã reset (store có thay đổi cần lưu khi action ghi).
func (sp *swPlayer) rollDaily(day string) bool {
	if sp.DailyDay == day {
		return false
	}
	sp.DailyDay = day
	sp.DailyCounts = map[string]int{}
	sp.DailyTotal, sp.DailyCash, sp.DailyXP = 0, 0, 0
	return true
}

type swStore struct {
	Version int                  `json:"version"`
	Players map[string]*swPlayer `json:"players"` // khóa = account id (hash token)
	TxIDs   map[string]string    `json:"txIds"`   // account|txId -> action đã xử lý
	TxOrder []string             `json:"txOrder"`
}

var (
	swMu        sync.Mutex
	swData      *swStore
	swFile      string
	swLastSave  time.Time // lần ghi file gần nhất (throttle riêng swMove)
	swSaveDirty bool      // có thay đổi move chưa ghi do throttle
	// swSessionSeen: session (tab) đã move lần đầu chưa — lần move đầu
	// của mỗi session không kiểm tốc độ (client spawn theo swState
	// hoặc điểm mặc định của nó). Chỉ trong bộ nhớ, không bền.
	swSessionSeen = map[string]bool{}
)

func swLoadLocked() *swStore {
	if swData != nil {
		return swData
	}
	swFile = os.Getenv("STREET_WORLD_DATA_FILE")
	if swFile == "" {
		swFile = "./hangrong-street-world.json"
	}
	swData = &swStore{Version: 1, Players: map[string]*swPlayer{},
		TxIDs: map[string]string{}}
	if raw, err := os.ReadFile(swFile); err == nil {
		_ = json.Unmarshal(raw, swData)
	}
	if swData.Players == nil {
		swData.Players = map[string]*swPlayer{}
	}
	if swData.TxIDs == nil {
		swData.TxIDs = map[string]string{}
	}
	for _, sp := range swData.Players {
		if sp != nil {
			sp.normalize()
		}
	}
	return swData
}

// swSaveLocked ghi atomic tmp+rename 0600 (cùng mẫu city_pro.go).
func swSaveLocked(now time.Time) {
	if swData == nil {
		return
	}
	raw, err := json.MarshalIndent(swData, "", " ")
	if err != nil {
		return
	}
	tmp := swFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil && os.Rename(tmp, swFile) == nil {
		swLastSave = now
		swSaveDirty = false
	}
}

// swSaveMoveLocked: move gửi liên tục nên ghi file tối đa 1 lần/giây;
// thay đổi tiền/thưởng/fast-travel luôn ghi ngay qua swSaveLocked
// (đồng thời xả luôn vị trí đang chờ). Crash mất tối đa ~1s vị trí.
func swSaveMoveLocked(now time.Time, force bool) {
	if force || swLastSave.IsZero() || now.Sub(swLastSave) >= swSaveThrottle {
		swSaveLocked(now)
		return
	}
	swSaveDirty = true
}

func swResetForTest() {
	swMu.Lock()
	defer swMu.Unlock()
	swData = nil
	swFile = ""
	swLastSave = time.Time{}
	swSaveDirty = false
	swSessionSeen = map[string]bool{}
}

func swDayKey(now time.Time) string {
	return now.UTC().Add(7 * time.Hour).Format("2006-01-02") // giờ VN
}

// ---------- Input: payload + trường phẳng ----------

type swInput struct {
	X          *float64        `json:"x"`
	Z          *float64        `json:"z"`
	District   string          `json:"district"`
	DistrictID string          `json:"districtId"`
	Anim       string          `json:"anim"`
	Seq        *int64          `json:"seq"`
	Kind       string          `json:"kind"`
	ID         string          `json:"id"`
	TxID       string          `json:"txId"`
	Payload    json.RawMessage `json:"payload"`
}

func swParseInput(msg clientMsg) (swInput, bool) {
	var in swInput
	if len(msg.Payload) > 0 {
		if err := json.Unmarshal(msg.Payload, &in); err != nil {
			return in, false
		}
		// Client gửi lồng {payload:{...}} trong payload: đọc lồng
		// trước, trường cấp ngoài có mặt thì ghi đè (như city_pro).
		if len(in.Payload) > 0 {
			nested := in.Payload
			in.Payload = nil
			if err := json.Unmarshal(nested, &in); err != nil {
				return in, false
			}
			if err := json.Unmarshal(msg.Payload, &in); err != nil {
				return in, false
			}
			in.Payload = nil
		}
	} else {
		// Không payload: lấy trường phẳng của clientMsg.
		x, z := msg.X, msg.Z
		in.X, in.Z = &x, &z
		if msg.T != 0 {
			seq := msg.T
			in.Seq = &seq
		}
		in.Anim = msg.Emote
		if in.Anim == "" {
			in.Anim = msg.Move
		}
		if _, ok := swDistrictByID[msg.Area]; ok {
			in.District = msg.Area
		}
	}
	if in.Kind == "" {
		in.Kind = msg.Kind
	}
	if in.ID == "" {
		in.ID = msg.ID
	}
	if in.TxID == "" {
		in.TxID = msg.TxID
	}
	if in.District == "" {
		in.District = in.DistrictID
	}
	if in.District == "" {
		if _, ok := swDistrictByID[msg.Area]; ok {
			in.District = msg.Area
		}
	}
	in.District = strings.TrimSpace(in.District)
	in.Anim = strings.ToLower(strings.TrimSpace(in.Anim))
	in.Kind = strings.ToLower(strings.TrimSpace(in.Kind))
	in.ID = strings.TrimSpace(in.ID)
	in.TxID = strings.TrimSpace(in.TxID)
	return in, true
}

// ---------- View dùng chung ----------

func (sp *swPlayer) posView() map[string]any {
	return map[string]any{"x": sp.X, "z": sp.Z, "district": sp.District}
}

func (sp *swPlayer) questView() map[string]any {
	set := sp.exploredSet()
	remaining := []string{}
	for _, d := range swDistrictList {
		if !set[d.ID] {
			remaining = append(remaining, d.ID)
		}
	}
	explored := append([]string{}, sp.Explored...)
	sort.Strings(explored)
	return map[string]any{
		"done": len(sp.Explored), "total": len(swDistrictList),
		"rewardClaimed": sp.QuestRewardClaimed,
		"rewardCash":    swQuestRewardCash, "rewardXp": swQuestRewardXP,
		"explored": explored, "remaining": remaining,
	}
}

func (sp *swPlayer) dailyView() map[string]any {
	counts := make(map[string]int, len(sp.DailyCounts))
	for k, v := range sp.DailyCounts {
		counts[k] = v
	}
	return map[string]any{
		"day": sp.DailyDay, "counts": counts, "total": sp.DailyTotal,
		"capPerKind": swDailyCapPerKind, "capTotal": swDailyCapTotal,
		"cashToday": sp.DailyCash, "xpToday": sp.DailyXP,
	}
}

func swDistrictsView(sp *swPlayer, level int) []map[string]any {
	set := sp.exploredSet()
	out := make([]map[string]any, 0, len(swDistrictList))
	for _, d := range swDistrictList {
		out = append(out, map[string]any{
			"id": d.ID, "name": d.Name, "unlockLevel": d.UnlockLevel,
			"fee": d.Fee, "fastTravel": level >= d.UnlockLevel,
			"locked": level < d.UnlockLevel, "explored": set[d.ID],
			"spawn":             map[string]any{"x": d.SpawnX, "z": d.SpawnZ},
			"bounds":            map[string]any{"minX": d.MinX, "maxX": d.MaxX, "minZ": d.MinZ, "maxZ": d.MaxZ},
			"exploreRewardCash": d.exploreCash(), "exploreRewardXp": d.exploreXP(),
		})
	}
	return out
}

// ---------- Điểm vào (dưới hub.mu từ socialLocked) ----------

type swCtx struct {
	h      *hub
	p      *player
	acc    *account
	store  *swStore
	sp     *swPlayer
	meKey  string
	msg    clientMsg
	in     swInput
	now    time.Time
	pushes []outMsg
}

// streetWorldLocked xử lý mọi action sw* dưới hub.mu (+ swMu cho
// store riêng; khóa lồng hub.mu -> swMu, không gọi ngược — như city).
func (h *hub) streetWorldLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	swMu.Lock()
	defer swMu.Unlock()
	store := swLoadLocked()
	acc := p.account
	meKey := p.accountKey
	if meKey == "" {
		meKey = h.accountKeyLocked(acc)
	}
	if meKey == "" {
		meKey = "name:" + acc.Name
	}
	sp := store.Players[meKey]
	if sp == nil {
		d0 := swDistrictList[0]
		sp = &swPlayer{Name: acc.Name, X: d0.SpawnX, Z: d0.SpawnZ,
			District: d0.ID, Anim: "idle", Explored: []string{},
			DailyCounts: map[string]int{}}
		store.Players[meKey] = sp
	}
	sp.Name = acc.Name
	sp.normalize()
	sp.rollDaily(swDayKey(now))

	in, ok := swParseInput(msg)
	if !ok {
		return errReply(msg.Action, "bad_payload"), nil
	}
	c := &swCtx{h: h, p: p, acc: acc, store: store, sp: sp,
		meKey: meKey, msg: msg, in: in, now: now}

	switch msg.Action {
	case "swState":
		return c.state(), nil
	case "swQuest":
		return okReply(msg.Action, map[string]any{
			"quest": c.sp.questView(), "explored": c.sp.questView()["explored"],
			"pos": c.sp.posView(), "serverTime": now.Unix(),
			"serverTimeMs": now.UnixMilli(),
			"cash":         acc.Cash, "level": acc.Level, "xp": acc.XP,
		}), nil
	case "swMove":
		return c.move(), nil
	case "swInteract":
		return c.interact(), c.pushes
	case "swFastTravel":
		return c.fastTravel(), c.pushes
	default:
		return errReply(msg.Action, "unknown_action"), nil
	}
}

func (c *swCtx) state() map[string]any {
	quest := c.sp.questView()
	return okReply(c.msg.Action, map[string]any{
		"districts":    swDistrictsView(c.sp, c.acc.Level),
		"explored":     quest["explored"],
		"quest":        quest,
		"pos":          c.sp.posView(),
		"anim":         c.sp.Anim,
		"seq":          c.sp.Seq,
		"daily":        c.sp.dailyView(),
		"map":          map[string]any{"minX": swMapMinX, "maxX": swMapMaxX, "minZ": swMapMinZ, "maxZ": swMapMaxZ, "width": 320, "height": 240, "maxSpeed": swMaxSpeed},
		"serverTime":   c.now.Unix(),
		"serverTimeMs": c.now.UnixMilli(),
		"cash":         c.acc.Cash, "level": c.acc.Level, "xp": c.acc.XP,
	})
}

// recordTx ghi txId đã xử lý thành công (cắt lịch sử theo swTxKeep).
func (c *swCtx) recordTx() {
	key := c.meKey + "|" + c.in.TxID
	if _, exists := c.store.TxIDs[key]; exists {
		return
	}
	c.store.TxIDs[key] = c.msg.Action
	c.store.TxOrder = append(c.store.TxOrder, key)
	for len(c.store.TxOrder) > swTxKeep {
		delete(c.store.TxIDs, c.store.TxOrder[0])
		c.store.TxOrder = c.store.TxOrder[1:]
	}
}

func (c *swCtx) txDuplicate() bool {
	_, dup := c.store.TxIDs[c.meKey+"|"+c.in.TxID]
	return dup
}

// checkTx: "" nếu txId dùng được; ngược lại reason lỗi.
func (c *swCtx) checkTx() string {
	if c.in.TxID == "" {
		return "tx_required"
	}
	if len(c.in.TxID) > 128 {
		return "invalid_tx_id"
	}
	return ""
}

// ---------- swMove ----------

func (c *swCtx) move() map[string]any {
	sp := c.sp
	if c.in.X == nil || c.in.Z == nil {
		return errReply(c.msg.Action, "invalid_position")
	}
	x, z := *c.in.X, *c.in.Z
	if math.IsNaN(x) || math.IsNaN(z) || math.IsInf(x, 0) || math.IsInf(z, 0) {
		return errReply(c.msg.Action, "invalid_position")
	}
	anim := c.in.Anim
	if anim == "" {
		anim = sp.Anim
	}
	if !swAnimWhitelist[anim] {
		return errReply(c.msg.Action, "invalid_anim")
	}
	district := c.in.District
	if district != "" {
		if _, ok := swDistrictByID[district]; !ok {
			return errReply(c.msg.Action, "unknown_district")
		}
	}

	sessionKey := c.p.id + "|" + c.meKey
	firstOfSession := !swSessionSeen[sessionKey]
	if len(swSessionSeen) > 10000 {
		swSessionSeen = map[string]bool{}
	}
	swSessionSeen[sessionKey] = true

	// Seq cũ/trùng (gói đến muộn): giữ nguyên vị trí, không phạt.
	if c.in.Seq != nil && *c.in.Seq > 0 && !firstOfSession &&
		sp.HasPos && *c.in.Seq <= sp.Seq {
		return okReply(c.msg.Action, map[string]any{
			"pos": sp.posView(), "anim": sp.Anim, "seq": sp.Seq,
			"corrected": false, "stale": true,
			"serverTime": c.now.Unix(), "serverTimeMs": c.now.UnixMilli(),
		})
	}

	corrected := false
	// Biên map: kẹp vào trong map thay vì từ chối.
	if cx := clamp(x, swMapMinX, swMapMaxX); cx != x {
		x, corrected = cx, true
	}
	if cz := clamp(z, swMapMinZ, swMapMaxZ); cz != z {
		z, corrected = cz, true
	}
	// Tốc độ: quãng đường từ vị trí hợp lệ lần trước không vượt
	// 9 m/s × dt (+ dung sai). Lần đầu (chưa có pos / session mới /
	// ngay sau fast travel — pos đã ở spawn) không kiểm. Quá nhanh
	// thì kéo về điểm hợp lệ gần nhất trên đường tới đích, không phạt.
	if sp.HasPos && !firstOfSession && sp.LastMoveAt > 0 {
		dt := float64(c.now.UnixMilli()-sp.LastMoveAt) / 1000.0
		if dt < 0 {
			dt = 0
		}
		if dt > swMoveDtCapSec {
			dt = swMoveDtCapSec
		}
		allow := swMaxSpeed*dt + swMoveSlack
		dx, dz := x-sp.X, z-sp.Z
		if dist := math.Hypot(dx, dz); dist > allow && dist > 0 {
			x = sp.X + dx/dist*allow
			z = sp.Z + dz/dist*allow
			corrected = true
		}
	}
	if district == "" {
		district = swDistrictAt(x, z)
	}
	districtChanged := district != sp.District
	sp.X, sp.Z, sp.District, sp.Anim = x, z, district, anim
	sp.HasPos = true
	sp.LastMoveAt = c.now.UnixMilli()
	sp.UpdatedAt = c.now.Unix()
	if c.in.Seq != nil && *c.in.Seq > 0 {
		sp.Seq = *c.in.Seq
	}
	swSaveMoveLocked(c.now, corrected || districtChanged)
	return okReply(c.msg.Action, map[string]any{
		"pos": sp.posView(), "anim": sp.Anim, "seq": sp.Seq,
		"corrected":  corrected,
		"serverTime": c.now.Unix(), "serverTimeMs": c.now.UnixMilli(),
	})
}

// ---------- swInteract ----------

func (c *swCtx) interact() map[string]any {
	sp, acc := c.sp, c.acc
	kind, id := c.in.Kind, c.in.ID
	reward, kindOK := swInteractKinds[kind]
	if !kindOK {
		return errReply(c.msg.Action, "invalid_kind")
	}
	if id == "" || len(id) > 64 {
		return errReply(c.msg.Action, "invalid_id")
	}
	if reason := c.checkTx(); reason != "" {
		return errReply(c.msg.Action, reason)
	}
	base := func(extra map[string]any) map[string]any {
		quest := sp.questView()
		m := map[string]any{
			"kind": kind, "id": id, "pos": sp.posView(),
			"explored": quest["explored"], "quest": quest,
			"daily": sp.dailyView(), "cash": acc.Cash,
			"level": acc.Level, "xp": acc.XP,
			"serverTime": c.now.Unix(), "serverTimeMs": c.now.UnixMilli(),
		}
		for k, v := range extra {
			m[k] = v
		}
		return okReply(c.msg.Action, m)
	}
	if c.txDuplicate() {
		return base(map[string]any{"duplicate": true,
			"rewardCash": int64(0), "rewardXp": 0})
	}

	// Khám phá khu: id là mã khu. Thưởng tiền+XP đúng 1 lần duy nhất
	// (explored set + txId); đủ 8 khu thì cộng luôn thưởng hoàn
	// thành quest 1 lần trong cùng giao dịch này.
	if d, isDistrict := swDistrictByID[id]; isDistrict {
		if acc.Level < d.UnlockLevel {
			r := errReply(c.msg.Action, "level_locked")
			r["district"], r["unlockLevel"], r["level"] = d.ID, d.UnlockLevel, acc.Level
			return r
		}
		if sp.exploredSet()[id] {
			c.recordTx()
			swSaveLocked(c.now)
			c.h.markDirtyLocked()
			return base(map[string]any{"alreadyExplored": true,
				"rewardCash": int64(0), "rewardXp": 0})
		}
		sp.Explored = append(sp.Explored, id)
		cash, xp := d.exploreCash(), d.exploreXP()
		questCash, questXP := int64(0), 0
		if len(sp.Explored) >= len(swDistrictList) && !sp.QuestRewardClaimed {
			sp.QuestRewardClaimed = true
			sp.QuestRewardAt = c.now.Unix()
			questCash, questXP = swQuestRewardCash, swQuestRewardXP
			cash += questCash
			xp += questXP
		}
		acc.Cash += cash
		leveled := addAccountXP(acc, xp)
		sp.UpdatedAt = c.now.Unix()
		c.recordTx()
		swSaveLocked(c.now)
		c.h.markDirtyLocked()
		return base(map[string]any{
			"exploredNow": true, "district": id,
			"rewardCash": cash, "rewardXp": xp, "leveled": leveled,
			"questRewardCash": questCash, "questRewardXp": questXP,
		})
	}

	// Tương tác thường: tiến trình quest ngày, trần theo kind + tổng
	// để chống farm. Vượt trần vẫn ok nhưng reward 0 + capped:true.
	if sp.DailyCounts[kind] >= swDailyCapPerKind || sp.DailyTotal >= swDailyCapTotal {
		c.recordTx()
		swSaveLocked(c.now)
		c.h.markDirtyLocked()
		return base(map[string]any{"capped": true,
			"rewardCash": int64(0), "rewardXp": 0})
	}
	sp.DailyCounts[kind]++
	sp.DailyTotal++
	sp.DailyCash += reward.cash
	sp.DailyXP += reward.xp
	acc.Cash += reward.cash
	leveled := addAccountXP(acc, reward.xp)
	sp.UpdatedAt = c.now.Unix()
	c.recordTx()
	swSaveLocked(c.now)
	c.h.markDirtyLocked()
	return base(map[string]any{
		"rewardCash": reward.cash, "rewardXp": reward.xp,
		"leveled": leveled,
	})
}

// ---------- swFastTravel ----------

func (c *swCtx) fastTravel() map[string]any {
	sp, acc := c.sp, c.acc
	district := c.in.District
	if district == "" {
		district = c.in.ID // client có thể gửi {id: district}
	}
	d, ok := swDistrictByID[district]
	if !ok {
		return errReply(c.msg.Action, "unknown_district")
	}
	if reason := c.checkTx(); reason != "" {
		return errReply(c.msg.Action, reason)
	}
	base := func(extra map[string]any) map[string]any {
		m := map[string]any{
			"district": d.ID, "fee": d.Fee, "pos": sp.posView(),
			"cash": acc.Cash, "level": acc.Level, "xp": acc.XP,
			"quest":      sp.questView(),
			"serverTime": c.now.Unix(), "serverTimeMs": c.now.UnixMilli(),
		}
		for k, v := range extra {
			m[k] = v
		}
		return okReply(c.msg.Action, m)
	}
	if c.txDuplicate() {
		return base(map[string]any{"duplicate": true, "charged": int64(0)})
	}
	if acc.Level < d.UnlockLevel {
		r := errReply(c.msg.Action, "level_locked")
		r["district"], r["unlockLevel"], r["level"], r["fee"] = d.ID, d.UnlockLevel, acc.Level, d.Fee
		return r
	}
	if acc.Cash < d.Fee {
		r := errReply(c.msg.Action, "insufficient_cash")
		r["district"], r["fee"], r["cash"] = d.ID, d.Fee, acc.Cash
		return r
	}
	// Nguyên tử dưới hub.mu + swMu: trừ phí + đặt pos spawn + ghi tx
	// + lưu store trong cùng một lượt, không trạng thái nửa vời.
	acc.Cash -= d.Fee
	sp.X, sp.Z, sp.District = d.SpawnX, d.SpawnZ, d.ID
	sp.Anim = "idle"
	sp.HasPos = true
	sp.LastMoveAt = c.now.UnixMilli()
	sp.UpdatedAt = c.now.Unix()
	c.recordTx()
	swSaveLocked(c.now)
	c.h.markDirtyLocked()
	return base(map[string]any{"charged": d.Fee})
}
