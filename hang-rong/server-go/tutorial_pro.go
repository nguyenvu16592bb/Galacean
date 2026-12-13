package main

// tutorial_pro.go — HƯỚNG DẪN TÂN THỦ (tut*): chuỗi 8 bước tương tác
// thật (di chuyển -> rao/bán -> nhập hàng chợ đầu mối -> mở sạp ->
// tương tác NPC/người chơi -> thú cưng -> xe -> nhiệm vụ/bản đồ) +
// thưởng tân thủ 1 lần duy nhất/nhân vật. Client (mapgame/tutorial.js)
// gửi qua kênh social sẵn có: {"type":"social","action":"tutState|
// tutStep|tutSkip|tutClaim", ...} — trường nằm trong "payload":{step,
// characterId,txId,skipped} hoặc phẳng ở cấp trên (id/kind = step,
// txId). Server trả socialResult như mọi module Pro; điểm nối duy
// nhất ở social.go: dispatch tiền tố "tut" -> tutorialLocked,
// tutState vào readOnlyActions, "tut" vào savePushActions (claim đổi
// tiền nên tab/máy khác cùng tài khoản tự cập nhật hiển thị).
//
// Dung hòa kiến trúc (không Node/Postgres/Redis): store JSON riêng
// TUTORIAL_DATA_FILE (mặc định ./hangrong-tutorial.json, ghi atomic
// tmp+rename 0600, load lazy lúc action tut* đầu tiên — cùng mẫu
// street_world.go/city_pro.go). Khóa tiến trình = account id (hash
// token, p.accountKey) + slot nhân vật ĐANG chơi (account.ActiveSlot,
// mặc định slot-1): characterId client gửi chỉ để đối chiếu — server
// không tin id lạ nên không farm thưởng bằng characterId bịa. Tiền/XP
// vẫn nằm ở account chung (account.Cash/Level/XP, markDirtyLocked sau
// claim) — không ví thứ hai.
//
// Chống farm/claim trùng: thưởng chỉ khi đủ 8 bước DONE thật (bước
// skip không tính, làm lại sau qua menu ❓ vẫn được), 1 lần/nhân vật
// (cờ RewardClaimed bền trong store, qua restart), claim bắt buộc
// txId idempotent (gửi lại trả duplicate:true, không cộng lần 2) và
// trần tổng số lần nhận/tài khoản = maxSaveSlots (xóa nhân vật tạo
// lại cũng không farm vô hạn). Bước nhảy cóc bị chặn: chỉ ghi bước
// khi mọi bước trước đã done hoặc skipped (step_out_of_order kèm
// expected), ghi lại bước cũ là idempotent.

import (
	"encoding/json"
	"os"
	"strings"
	"sync"
	"time"
)

// ---------- Cấu hình (server quyết, tutState công khai) ----------

const (
	tutRewardCash = int64(200000) // thưởng tân thủ: 200.000đ
	tutRewardXP   = 50            // + 50 XP
	tutTxKeep     = 5000          // txId idempotency giữ lại tối đa
)

// tutStepList: 8 bước theo đúng thứ tự chuỗi tân thủ. id trùng mã
// action phía client (CustomEvent 'hr-action'); bước 8 "quest" phía
// client còn nhận map-open/nav-set/nav-arrive rồi mới báo tutStep.
var tutStepList = []string{
	"move",       // 1 di chuyển (joystick/chạm/WASD)
	"sell",       // 2 rao hàng / bán
	"wholesale",  // 3 nhập hàng chợ đầu mối
	"stall-open", // 4 mở sạp
	"interact",   // 5 tương tác NPC / người chơi
	"pet",        // 6 thú cưng
	"vehicle",    // 7 xe
	"quest",      // 8 nhiệm vụ / bản đồ + điều hướng
}

var tutStepIndex = func() map[string]int {
	m := make(map[string]int, len(tutStepList))
	for i, id := range tutStepList {
		m[id] = i
	}
	return m
}()

// ---------- Kiểu bền (TUTORIAL_DATA_FILE) ----------

type tutChar struct {
	Account       string           `json:"account"` // account id (hash token)
	Slot          string           `json:"slot"`    // slot nhân vật (ActiveSlot)
	Name          string           `json:"name"`
	Done          []string         `json:"done"`
	Skipped       []string         `json:"skipped"`
	DoneAt        map[string]int64 `json:"doneAt,omitempty"` // step -> unix giây
	RewardClaimed bool             `json:"rewardClaimed"`
	RewardAt      int64            `json:"rewardAt,omitempty"` // unix giây
	RewardTxID    string           `json:"rewardTxId,omitempty"`
	UpdatedAt     int64            `json:"updatedAt"` // unix giây
}

// normalize lọc bước lạ/trùng từ file cũ hoặc sửa tay; done thắng
// skipped; cả hai danh sách xếp theo thứ tự chuỗi.
func (tc *tutChar) normalize() {
	done := map[string]bool{}
	for _, id := range tc.Done {
		if _, ok := tutStepIndex[id]; ok {
			done[id] = true
		}
	}
	skipped := map[string]bool{}
	for _, id := range tc.Skipped {
		if _, ok := tutStepIndex[id]; ok && !done[id] {
			skipped[id] = true
		}
	}
	tc.Done, tc.Skipped = []string{}, []string{}
	for _, id := range tutStepList {
		if done[id] {
			tc.Done = append(tc.Done, id)
		}
		if skipped[id] {
			tc.Skipped = append(tc.Skipped, id)
		}
	}
	if tc.DoneAt == nil {
		tc.DoneAt = map[string]int64{}
	}
	for id := range tc.DoneAt {
		if !done[id] {
			delete(tc.DoneAt, id)
		}
	}
}

func (tc *tutChar) doneSet() map[string]bool {
	set := make(map[string]bool, len(tc.Done))
	for _, id := range tc.Done {
		set[id] = true
	}
	return set
}

func (tc *tutChar) skippedSet() map[string]bool {
	set := make(map[string]bool, len(tc.Skipped))
	for _, id := range tc.Skipped {
		set[id] = true
	}
	return set
}

// nextStep: bước đầu tiên chưa done/skipped ("" nếu đã xử lý hết).
func (tc *tutChar) nextStep() string {
	done, skipped := tc.doneSet(), tc.skippedSet()
	for _, id := range tutStepList {
		if !done[id] && !skipped[id] {
			return id
		}
	}
	return ""
}

// missingSteps: bước chưa DONE thật (kể cả đã skip) — điều kiện claim.
func (tc *tutChar) missingSteps() []string {
	done := tc.doneSet()
	out := []string{}
	for _, id := range tutStepList {
		if !done[id] {
			out = append(out, id)
		}
	}
	return out
}

func (tc *tutChar) allDone() bool { return len(tc.missingSteps()) == 0 }

// prevResolved: mọi bước trước step đã done hoặc skipped chưa.
func (tc *tutChar) prevResolved(step string) bool {
	done, skipped := tc.doneSet(), tc.skippedSet()
	for _, id := range tutStepList[:tutStepIndex[step]] {
		if !done[id] && !skipped[id] {
			return false
		}
	}
	return true
}

type tutStore struct {
	Version int                 `json:"version"`
	Chars   map[string]*tutChar `json:"chars"` // account|slot -> tiến trình
	TxIDs   map[string]string   `json:"txIds"` // account|txId -> action đã xử lý
	TxOrder []string            `json:"txOrder"`
}

var (
	tutMu   sync.Mutex
	tutData *tutStore
	tutFile string
)

func tutLoadLocked() *tutStore {
	if tutData != nil {
		return tutData
	}
	tutFile = os.Getenv("TUTORIAL_DATA_FILE")
	if tutFile == "" {
		tutFile = "./hangrong-tutorial.json"
	}
	tutData = &tutStore{Version: 1, Chars: map[string]*tutChar{},
		TxIDs: map[string]string{}}
	if raw, err := os.ReadFile(tutFile); err == nil {
		_ = json.Unmarshal(raw, tutData)
	}
	if tutData.Chars == nil {
		tutData.Chars = map[string]*tutChar{}
	}
	if tutData.TxIDs == nil {
		tutData.TxIDs = map[string]string{}
	}
	for _, tc := range tutData.Chars {
		if tc != nil {
			tc.normalize()
		}
	}
	return tutData
}

// tutSaveLocked ghi atomic tmp+rename 0600 (cùng mẫu street_world.go).
func tutSaveLocked() {
	if tutData == nil {
		return
	}
	raw, err := json.MarshalIndent(tutData, "", " ")
	if err != nil {
		return
	}
	tmp := tutFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, tutFile)
	}
}

func tutResetForTest() {
	tutMu.Lock()
	defer tutMu.Unlock()
	tutData = nil
	tutFile = ""
}

// ---------- Input: payload + trường phẳng ----------

type tutInput struct {
	Step        string          `json:"step"`
	CharacterID string          `json:"characterId"`
	TxID        string          `json:"txId"`
	Skipped     bool            `json:"skipped"`
	Payload     json.RawMessage `json:"payload"`
}

func tutParseInput(msg clientMsg) (tutInput, bool) {
	var in tutInput
	if len(msg.Payload) > 0 {
		if err := json.Unmarshal(msg.Payload, &in); err != nil {
			return in, false
		}
		// Client gửi lồng {payload:{...}} trong payload: đọc lồng
		// trước, trường cấp ngoài có mặt thì ghi đè (như street_world).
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
	}
	if in.Step == "" {
		in.Step = msg.ID
	}
	if in.Step == "" {
		in.Step = msg.Kind
	}
	if in.TxID == "" {
		in.TxID = msg.TxID
	}
	in.Step = strings.ToLower(strings.TrimSpace(in.Step))
	in.CharacterID = strings.TrimSpace(in.CharacterID)
	in.TxID = strings.TrimSpace(in.TxID)
	return in, true
}

// ---------- View dùng chung ----------

func (tc *tutChar) stateView(acc *account, now time.Time) map[string]any {
	done, skipped := tc.doneSet(), tc.skippedSet()
	steps := make([]map[string]any, 0, len(tutStepList))
	for _, id := range tutStepList {
		steps = append(steps, map[string]any{
			"id": id, "done": done[id], "skipped": skipped[id],
			"doneAt": tc.DoneAt[id],
		})
	}
	next := tc.nextStep()
	currentIndex := len(tutStepList)
	if next != "" {
		currentIndex = tutStepIndex[next]
	}
	return map[string]any{
		"characterId":   tc.Slot,
		"steps":         steps,
		"doneSteps":     append([]string{}, tc.Done...),
		"skippedSteps":  append([]string{}, tc.Skipped...),
		"doneCount":     len(tc.Done),
		"total":         len(tutStepList),
		"currentStep":   next,
		"currentIndex":  currentIndex,
		"completed":     next == "", // đã xử lý hết (done hoặc skip)
		"allDone":       tc.allDone(),
		"missingSteps":  tc.missingSteps(),
		"rewardClaimed": tc.RewardClaimed,
		"claimable":     tc.allDone() && !tc.RewardClaimed,
		"rewardCash":    tutRewardCash,
		"rewardXp":      tutRewardXP,
		"cash":          acc.Cash, "level": acc.Level, "xp": acc.XP,
		"serverTime": now.Unix(), "serverTimeMs": now.UnixMilli(),
	}
}

// ---------- Điểm vào (dưới hub.mu từ socialLocked) ----------

type tutCtx struct {
	h        *hub
	p        *player
	acc      *account
	store    *tutStore
	tc       *tutChar
	meKey    string // account id
	msg      clientMsg
	in       tutInput
	now      time.Time
	mismatch bool // characterId client gửi khác slot đang chơi
}

// tutorialLocked xử lý mọi action tut* dưới hub.mu (+ tutMu cho store
// riêng; khóa lồng hub.mu -> tutMu, không gọi ngược — như street_world).
func (h *hub) tutorialLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	tutMu.Lock()
	defer tutMu.Unlock()
	store := tutLoadLocked()
	acc := p.account
	meKey := p.accountKey
	if meKey == "" {
		meKey = h.accountKeyLocked(acc)
	}
	if meKey == "" {
		meKey = "name:" + acc.Name
	}
	in, ok := tutParseInput(msg)
	if !ok {
		return errReply(msg.Action, "bad_payload"), nil
	}
	// Nhân vật = slot ĐANG chơi phía server; characterId lạ/khác slot
	// không tạo tiến trình riêng (chống farm), chỉ báo mismatch.
	slot := acc.ActiveSlot
	if slot == "" {
		slot = "slot-1"
	}
	key := meKey + "|" + slot
	tc := store.Chars[key]
	if tc == nil {
		tc = &tutChar{Account: meKey, Slot: slot, Done: []string{},
			Skipped: []string{}, DoneAt: map[string]int64{}}
		store.Chars[key] = tc
	}
	tc.Account, tc.Slot, tc.Name = meKey, slot, acc.Name
	tc.normalize()

	c := &tutCtx{h: h, p: p, acc: acc, store: store, tc: tc,
		meKey: meKey, msg: msg, in: in, now: now,
		mismatch: in.CharacterID != "" && in.CharacterID != slot}

	switch msg.Action {
	case "tutState":
		return c.reply(map[string]any{}), nil
	case "tutStep":
		return c.step(), nil
	case "tutSkip":
		return c.skipAll(), nil
	case "tutClaim":
		return c.claim(), nil
	default:
		return errReply(msg.Action, "unknown_action"), nil
	}
}

func (c *tutCtx) reply(extra map[string]any) map[string]any {
	m := c.tc.stateView(c.acc, c.now)
	if c.mismatch {
		m["characterMismatch"] = true
	}
	for k, v := range extra {
		m[k] = v
	}
	return okReply(c.msg.Action, m)
}

// recordTx ghi txId đã xử lý thành công (cắt lịch sử theo tutTxKeep).
func (c *tutCtx) recordTx() {
	key := c.meKey + "|" + c.in.TxID
	if _, exists := c.store.TxIDs[key]; exists {
		return
	}
	c.store.TxIDs[key] = c.msg.Action
	c.store.TxOrder = append(c.store.TxOrder, key)
	for len(c.store.TxOrder) > tutTxKeep {
		delete(c.store.TxIDs, c.store.TxOrder[0])
		c.store.TxOrder = c.store.TxOrder[1:]
	}
}

func (c *tutCtx) txDuplicate() bool {
	_, dup := c.store.TxIDs[c.meKey+"|"+c.in.TxID]
	return dup
}

// ---------- tutStep ----------

func (c *tutCtx) step() map[string]any {
	step := c.in.Step
	if _, ok := tutStepIndex[step]; !ok {
		r := errReply(c.msg.Action, "unknown_step")
		r["step"], r["steps"] = step, tutStepList
		return r
	}
	tc := c.tc
	// Idempotent: bước đã done (kể cả gửi skipped sau) không đổi gì.
	if tc.doneSet()[step] {
		return c.reply(map[string]any{"step": step, "duplicate": true})
	}
	if c.in.Skipped && tc.skippedSet()[step] {
		return c.reply(map[string]any{"step": step, "duplicate": true})
	}
	// Chặn nhảy cóc: mọi bước trước phải done/skipped. Riêng làm lại
	// bước từng skip thì luôn được (điều kiện trên đã thỏa từ lúc skip,
	// nhưng giữ nhánh này cho file cũ bất thường).
	if !tc.prevResolved(step) && !tc.skippedSet()[step] {
		r := errReply(c.msg.Action, "step_out_of_order")
		r["step"], r["expected"] = step, tc.nextStep()
		r["doneSteps"], r["skippedSteps"] = tc.Done, tc.Skipped
		return r
	}
	if c.in.Skipped {
		tc.Skipped = append(tc.Skipped, step)
	} else {
		tc.Done = append(tc.Done, step)
		tc.DoneAt[step] = c.now.Unix()
		// Done thắng skipped khi làm lại bước đã bỏ qua.
		kept := tc.Skipped[:0]
		for _, id := range tc.Skipped {
			if id != step {
				kept = append(kept, id)
			}
		}
		tc.Skipped = kept
	}
	tc.normalize()
	tc.UpdatedAt = c.now.Unix()
	tutSaveLocked()
	return c.reply(map[string]any{"step": step, "duplicate": false})
}

// ---------- tutSkip ----------

// skipAll bỏ qua toàn bộ bước chưa done (bước đã done giữ nguyên).
// Không nhận thưởng cho tới khi làm lại đủ 8 bước qua menu hướng dẫn.
func (c *tutCtx) skipAll() map[string]any {
	tc := c.tc
	if tc.nextStep() == "" {
		return c.reply(map[string]any{"duplicate": true})
	}
	done := tc.doneSet()
	for _, id := range tutStepList {
		if !done[id] && !tc.skippedSet()[id] {
			tc.Skipped = append(tc.Skipped, id)
		}
	}
	tc.normalize()
	tc.UpdatedAt = c.now.Unix()
	tutSaveLocked()
	return c.reply(map[string]any{"duplicate": false})
}

// ---------- tutClaim ----------

func (c *tutCtx) claim() map[string]any {
	tc, acc := c.tc, c.acc
	if c.in.TxID == "" {
		return errReply(c.msg.Action, "tx_required")
	}
	if len(c.in.TxID) > 128 {
		return errReply(c.msg.Action, "invalid_tx_id")
	}
	// Gửi lại cùng txId: không cộng lần 2.
	if c.txDuplicate() {
		return c.reply(map[string]any{"duplicate": true,
			"claimedCash": int64(0), "claimedXp": 0})
	}
	// Nhân vật này đã nhận rồi (txId khác cũng không nhân đôi).
	if tc.RewardClaimed {
		c.recordTx()
		tutSaveLocked()
		return c.reply(map[string]any{"alreadyClaimed": true,
			"claimedCash": int64(0), "claimedXp": 0})
	}
	// Phải làm thật đủ 8 bước; bước skip không tính.
	if !tc.allDone() {
		r := errReply(c.msg.Action, "tutorial_incomplete")
		r["missingSteps"] = tc.missingSteps()
		r["doneCount"], r["total"] = len(tc.Done), len(tutStepList)
		return r
	}
	// Trần chống farm: tổng lần nhận/tài khoản không vượt số nhân
	// vật tối đa, kể cả xóa nhân vật tạo lại slot mới.
	claims := 0
	for _, other := range c.store.Chars {
		if other != nil && other.Account == c.meKey && other.RewardClaimed {
			claims++
		}
	}
	if claims >= maxSaveSlots {
		return errReply(c.msg.Action, "reward_limit")
	}
	// Nguyên tử dưới hub.mu + tutMu: cộng tiền/XP vào ví account
	// chung + cờ đã nhận + txId + lưu store trong cùng một lượt.
	acc.Cash += tutRewardCash
	leveled := addAccountXP(acc, tutRewardXP)
	tc.RewardClaimed = true
	tc.RewardAt = c.now.Unix()
	tc.RewardTxID = c.in.TxID
	tc.UpdatedAt = c.now.Unix()
	c.recordTx()
	tutSaveLocked()
	c.h.markDirtyLocked()
	return c.reply(map[string]any{"duplicate": false,
		"claimedCash": tutRewardCash, "claimedXp": tutRewardXP,
		"leveled": leveled})
}
