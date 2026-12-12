package main

// Player Interaction Pro (file MỚI, chung 1 server Go — cùng hub.mu,
// tài khoản, tiền/kho với game; KHÔNG server riêng, KHÔNG ví/kho thứ hai).
//
// Phạm vi: hồ sơ tương tác + tùy chọn theo trạng thái/quyền riêng tư,
// privacy 9 mục, tặng quà nguyên tử, emote, mời, chặn/báo cáo, giao dịch
// trực tiếp 2 người (request -> offer -> lock -> confirm -> chuyển nguyên
// tử tiền + nhiều vật phẩm 2 chiều).
//
// Đánh giá shpTrade* (shoppro_pro.go): CHƯA đủ chuẩn giao dịch trực tiếp
// nên KHÔNG tái dùng làm lõi — shpTradeCreate không kiểm online/bận/
// privacy/block/spam, offer chỉ 1 món, không timeout/hủy/decline, không
// push cho đối phương, không idempotency txId khi confirm, không lịch sử
// riêng, phiên không hết hạn. ixTrade ở đây làm riêng đầy đủ các điểm đó;
// shpTrade* giữ nguyên cho client shop cũ.
//
// Dữ liệu bền riêng INTERACTION_DATA_FILE (mặc định
// ./hangrong-interaction.json), ghi nguyên tử tmp+rename như các module
// Pro khác — không sửa account struct/main.go. Tiền/kho vẫn nằm ở account
// (snapshot chính, markDirty qua socialLocked cho action ghi).
// Schema PostgreSQL: docs/player-interaction-schema.sql (giao .sql, hiện
// chạy snapshot JSON — không tuyên bố Postgres). API: docs/PLAYER-INTERACTION-API.md.
//
// Trường input: clientMsg (main.go, không sửa) đã có target/itemId/qty/
// cash/txId/kind/area/accept/reason. Trường mới (tradeId, items, card,
// message, detail, privacy...) client gửi trong "payload":{...}; server
// cũng nhận tradeId qua "id", message qua "text", detail qua "body".
// Payload có mặt thì thắng trường phẳng cùng tên.
//
// Push: {"type":"social","event":"ixGiftReceived","eventName":"GIFT_RECEIVED",...}
// — event giữ tên ix* như contract + các push hiện có, eventName là tên
// tương đương dạng PLAYER_STATUS_CHANGED/TRADE_*/GIFT_RECEIVED.
//
// Giới hạn đã biết:
//   - Khóa xã hội là TÊN (như social.go): trùng tên nhắm account đăng ký
//     tên đó đầu tiên.
//   - Không có hook disconnect riêng (không sửa main.go): phiên trade của
//     người đã ngắt kết nối bị hủy lười ở action ix* kế tiếp (của bất kỳ
//     ai) hoặc khi hết hạn — không chuyển đồ nên hủy luôn an toàn. Ngắt
//     rồi nối lại trước action ix* kế tiếp thì phiên còn nguyên.
//   - Game chưa có khái niệm sức chứa túi nên không kiểm túi đầy; offer
//     bị chặn bởi trần chống lạm dụng (số loại/số lượng) ghi ở API doc.
//   - Chưa có dữ liệu outfit trên account nên profile bỏ qua "outfit".

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	ixGiftDailyMaxCount  = 20
	ixGiftDailyMaxCash   = 2000000
	ixGiftDailyMaxItems  = 200
	ixGiftMaxCash        = 1000000
	ixGiftMaxQty         = 100
	ixTradeMaxCash       = 5000000
	ixTradeMaxItemKinds  = 20
	ixTradeMaxQtyPerItem = 500
	ixTradeMaxTotalQty   = 2000
	ixTradeRequestTTL    = 60 * time.Second
	ixTradeSessionTTL    = 10 * time.Minute
	ixHistoryMax         = 2000
	ixReportMax          = 1000
	ixNotifyMax          = 100
)

var ixPrivacyValues = map[string]bool{
	"everyone": true, "friends": true, "neighbors": true, "none": true,
}

var ixEmoteKinds = map[string]bool{
	"wave": true, "bow": true, "handshake": true,
	"dance": true, "laugh": true, "cheer": true,
}

var ixInviteKinds = map[string]bool{"area": true, "shop": true, "activity": true}

// ---------- Kiểu bền ----------

type ixPrivacy struct {
	Friend     string `json:"friend"`
	Neighbor   string `json:"neighbor"`
	Pvp        string `json:"pvp"`
	Trade      string `json:"trade"`
	Profile    string `json:"profile"`
	Visit      string `json:"visit"`
	Dm         string `json:"dm"`
	Gift       string `json:"gift"`
	ShowOnline string `json:"showOnline"`
}

func ixDefaultPrivacy() *ixPrivacy {
	return &ixPrivacy{Friend: "everyone", Neighbor: "everyone", Pvp: "everyone",
		Trade: "everyone", Profile: "everyone", Visit: "everyone",
		Dm: "everyone", Gift: "everyone", ShowOnline: "everyone"}
}

func (p *ixPrivacy) normalized() *ixPrivacy {
	d := ixDefaultPrivacy()
	if p == nil {
		return d
	}
	out := *p
	for _, f := range []*string{&out.Friend, &out.Neighbor, &out.Pvp, &out.Trade,
		&out.Profile, &out.Visit, &out.Dm, &out.Gift, &out.ShowOnline} {
		if !ixPrivacyValues[*f] {
			*f = "everyone"
		}
	}
	return &out
}

type ixGiftRecord struct {
	ID      string `json:"id"`
	TxID    string `json:"txId"`
	From    string `json:"from"`
	To      string `json:"to"`
	ItemID  string `json:"itemId,omitempty"`
	Qty     int    `json:"qty,omitempty"`
	Cash    int64  `json:"cash,omitempty"`
	Card    string `json:"card,omitempty"`
	Message string `json:"message,omitempty"`
	TS      int64  `json:"ts"`
}

type ixGiftDay struct {
	Day   string `json:"day"`
	Count int    `json:"count"`
	Cash  int64  `json:"cash"`
	Items int    `json:"items"`
}

// ixTrade: phiên giao dịch trực tiếp. Chưa chuyển đồ cho tới khi cả hai
// confirm — hủy/hết hạn/ngắt kết nối chỉ đóng phiên, không hoàn nguyên gì.
type ixTrade struct {
	ID        string         `json:"tradeId"`
	A         string         `json:"a"`      // người mời
	B         string         `json:"b"`      // người được mời
	Status    string         `json:"status"` // requested|open|completed|cancelled|declined|expired
	Reason    string         `json:"reason,omitempty"`
	OfferA    map[string]int `json:"offerA"`
	OfferB    map[string]int `json:"offerB"`
	CashA     int64          `json:"cashA"`
	CashB     int64          `json:"cashB"`
	LockA     bool           `json:"lockA"`
	LockB     bool           `json:"lockB"`
	ConfirmA  bool           `json:"confirmA"`
	ConfirmB  bool           `json:"confirmB"`
	Version   int            `json:"version"`
	CreatedAt int64          `json:"createdAt"`
	UpdatedAt int64          `json:"updatedAt"`
	ExpiresAt int64          `json:"expiresAt"`
	EndedAt   int64          `json:"endedAt,omitempty"`
}

func (tr *ixTrade) open() bool { return tr.Status == "requested" || tr.Status == "open" }
func (tr *ixTrade) party(name string) bool {
	return tr.A == name || tr.B == name
}
func (tr *ixTrade) peer(name string) string {
	if tr.A == name {
		return tr.B
	}
	return tr.A
}

type ixTradeRecord struct {
	TradeID   string         `json:"tradeId"`
	A         string         `json:"a"`
	B         string         `json:"b"`
	Status    string         `json:"status"`
	Reason    string         `json:"reason,omitempty"`
	OfferA    map[string]int `json:"offerA"`
	OfferB    map[string]int `json:"offerB"`
	CashA     int64          `json:"cashA"`
	CashB     int64          `json:"cashB"`
	TxID      string         `json:"txId,omitempty"`
	CreatedAt int64          `json:"createdAt"`
	EndedAt   int64          `json:"endedAt"`
}

type ixReport struct {
	ID     string `json:"id"`
	From   string `json:"from"`
	Target string `json:"target"`
	Reason string `json:"reason"`
	Detail string `json:"detail,omitempty"`
	TS     int64  `json:"ts"`
	Status string `json:"status"` // open
}

type ixNotify struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	From string `json:"from"`
	Text string `json:"text"`
	Ref  string `json:"ref,omitempty"`
	TS   int64  `json:"ts"`
	Read bool   `json:"read"`
}

type ixStore struct {
	Privacy      map[string]*ixPrivacy  `json:"privacy"`
	Gifts        []*ixGiftRecord        `json:"gifts"`
	GiftTx       map[string]string      `json:"giftTx"` // "from|txId" -> gift id
	GiftDay      map[string]*ixGiftDay  `json:"giftDay"`
	Trades       map[string]*ixTrade    `json:"trades"`
	TradeHistory []*ixTradeRecord       `json:"tradeHistory"`
	TradeTx      map[string]string      `json:"tradeTx"` // "name|txId" -> tradeId đã chốt
	Reports      []*ixReport            `json:"reports"`
	Notifies     map[string][]*ixNotify `json:"notifies"`
}

var (
	ixMu     sync.Mutex
	ixData   *ixStore
	ixFile   string
	ixRateAt = map[string][]time.Time{}
)

func ixLoadLocked() *ixStore {
	if ixData != nil {
		return ixData
	}
	ixFile = os.Getenv("INTERACTION_DATA_FILE")
	if ixFile == "" {
		ixFile = "./hangrong-interaction.json"
	}
	ixData = &ixStore{
		Privacy: map[string]*ixPrivacy{}, GiftTx: map[string]string{},
		GiftDay: map[string]*ixGiftDay{}, Trades: map[string]*ixTrade{},
		TradeTx: map[string]string{}, Notifies: map[string][]*ixNotify{},
	}
	if raw, err := os.ReadFile(ixFile); err == nil {
		_ = json.Unmarshal(raw, ixData)
	}
	if ixData.Privacy == nil {
		ixData.Privacy = map[string]*ixPrivacy{}
	}
	if ixData.GiftTx == nil {
		ixData.GiftTx = map[string]string{}
	}
	if ixData.GiftDay == nil {
		ixData.GiftDay = map[string]*ixGiftDay{}
	}
	if ixData.Trades == nil {
		ixData.Trades = map[string]*ixTrade{}
	}
	if ixData.TradeTx == nil {
		ixData.TradeTx = map[string]string{}
	}
	if ixData.Notifies == nil {
		ixData.Notifies = map[string][]*ixNotify{}
	}
	for _, tr := range ixData.Trades {
		if tr.OfferA == nil {
			tr.OfferA = map[string]int{}
		}
		if tr.OfferB == nil {
			tr.OfferB = map[string]int{}
		}
	}
	return ixData
}

func ixSaveLocked() {
	if ixData == nil {
		return
	}
	if len(ixData.Gifts) > ixHistoryMax {
		ixData.Gifts = ixData.Gifts[len(ixData.Gifts)-ixHistoryMax:]
	}
	if len(ixData.TradeHistory) > ixHistoryMax {
		ixData.TradeHistory = ixData.TradeHistory[len(ixData.TradeHistory)-ixHistoryMax:]
	}
	if len(ixData.Reports) > ixReportMax {
		ixData.Reports = ixData.Reports[len(ixData.Reports)-ixReportMax:]
	}
	raw, err := json.MarshalIndent(ixData, "", " ")
	if err != nil {
		return
	}
	tmp := ixFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, ixFile)
	}
}

func ixPrivacyOf(st *ixStore, name string) *ixPrivacy {
	return st.Privacy[name].normalized()
}

func ixNotifyLocked(st *ixStore, to, kind, from, text, ref string, now time.Time) {
	st.Notifies[to] = append([]*ixNotify{{ID: socID("ixn"), Kind: kind, From: from,
		Text: text, Ref: ref, TS: now.UnixMilli()}}, st.Notifies[to]...)
	if len(st.Notifies[to]) > ixNotifyMax {
		st.Notifies[to] = st.Notifies[to][:ixNotifyMax]
	}
}

// ixRate: chống spam riêng từng loại (ngoài trần social chung 30/10s).
func ixRate(key string, now time.Time, max int, window time.Duration) bool {
	times := ixRateAt[key]
	ok := allowRate(&times, now, max, window)
	ixRateAt[key] = times
	return ok
}

// ---------- Input (trường phẳng + payload) ----------

type ixPrivacyPatch struct {
	Friend     *string `json:"friend"`
	Neighbor   *string `json:"neighbor"`
	Pvp        *string `json:"pvp"`
	Trade      *string `json:"trade"`
	Profile    *string `json:"profile"`
	Visit      *string `json:"visit"`
	Dm         *string `json:"dm"`
	Gift       *string `json:"gift"`
	ShowOnline *string `json:"showOnline"`
}

type ixPayload struct {
	Target  *string         `json:"target"`
	TradeID *string         `json:"tradeId"`
	ID      *string         `json:"id"`
	ItemID  *string         `json:"itemId"`
	Qty     *int            `json:"qty"`
	Cash    *float64        `json:"cash"`
	TxID    *string         `json:"txId"`
	Kind    *string         `json:"kind"`
	Area    *string         `json:"area"`
	Accept  *bool           `json:"accept"`
	Reason  *string         `json:"reason"`
	Detail  *string         `json:"detail"`
	Card    *string         `json:"card"`
	Message *string         `json:"message"`
	Text    *string         `json:"text"`
	Items   map[string]int  `json:"items"`
	Privacy *ixPrivacyPatch `json:"privacy"`
	ixPrivacyPatch
}

type ixInput struct {
	Target, TradeID, ItemID, TxID, Kind, Area string
	Reason, Detail, Card, Message             string
	Qty                                       int
	Cash                                      float64
	Accept                                    bool
	Items                                     map[string]int
	Privacy                                   *ixPrivacyPatch
}

func ixParseInput(msg clientMsg) ixInput {
	in := ixInput{
		Target: strings.TrimSpace(msg.Target), TradeID: strings.TrimSpace(msg.ID),
		ItemID: strings.TrimSpace(msg.ItemID), TxID: strings.TrimSpace(msg.TxID),
		Kind: strings.TrimSpace(msg.Kind), Area: msg.Area,
		Reason: strings.TrimSpace(msg.Reason), Detail: strings.TrimSpace(msg.Body),
		Message: strings.TrimSpace(msg.Text), Qty: msg.Qty, Cash: msg.Cash,
		Accept: msg.Accept,
	}
	if len(msg.Payload) == 0 {
		return in
	}
	var pl ixPayload
	if json.Unmarshal(msg.Payload, &pl) != nil {
		return in
	}
	setS := func(dst *string, src *string) {
		if src != nil {
			*dst = strings.TrimSpace(*src)
		}
	}
	setS(&in.Target, pl.Target)
	setS(&in.TradeID, pl.TradeID)
	if pl.TradeID == nil {
		setS(&in.TradeID, pl.ID)
	}
	setS(&in.ItemID, pl.ItemID)
	setS(&in.TxID, pl.TxID)
	setS(&in.Kind, pl.Kind)
	setS(&in.Area, pl.Area)
	setS(&in.Reason, pl.Reason)
	setS(&in.Detail, pl.Detail)
	setS(&in.Card, pl.Card)
	setS(&in.Message, pl.Message)
	if pl.Message == nil {
		setS(&in.Message, pl.Text)
	}
	if pl.Qty != nil {
		in.Qty = *pl.Qty
	}
	if pl.Cash != nil {
		in.Cash = *pl.Cash
	}
	if pl.Accept != nil {
		in.Accept = *pl.Accept
	}
	in.Items = pl.Items
	// Privacy: payload.privacy{...} hoặc phẳng ngay trong payload.
	patch := pl.Privacy
	flat := pl.ixPrivacyPatch
	if patch == nil && (flat.Friend != nil || flat.Neighbor != nil || flat.Pvp != nil ||
		flat.Trade != nil || flat.Profile != nil || flat.Visit != nil ||
		flat.Dm != nil || flat.Gift != nil || flat.ShowOnline != nil) {
		patch = &flat
	}
	in.Privacy = patch
	return in
}

// ---------- Quan hệ / trạng thái (đọc module khác, khóa lồng ixMu -> mu kia) ----------

func ixIsNeighbor(a, b string) bool {
	nbMu.Lock()
	defer nbMu.Unlock()
	st := nbLoadLocked()
	return containsStr(st.Neighbors[a], b) || containsStr(st.Neighbors[b], a)
}

func ixShopOf(name string) (shopName string, level int, ok bool) {
	shpMu.Lock()
	defer shpMu.Unlock()
	shop := shpLoadLocked().Shops[name]
	if shop == nil {
		return "", 0, false
	}
	return shop.Name, shop.Level, true
}

func ixPresenceOf(name string) string {
	socMu.Lock()
	defer socMu.Unlock()
	if prof := socLoadLocked().Profiles[name]; prof != nil {
		return prof.Presence
	}
	return ""
}

func ixIsFriend(viewer, owner *account) bool {
	return containsStr(viewer.Friends, owner.Name) || containsStr(owner.Friends, viewer.Name)
}

// ixAllows: quyền riêng tư của owner đối với viewer.
func ixAllows(value string, isFriend, isNeighbor bool) bool {
	switch value {
	case "everyone":
		return true
	case "friends":
		return isFriend
	case "neighbors":
		return isNeighbor
	default: // none
		return false
	}
}

func (h *hub) ixOpenTradeOf(st *ixStore, name string) *ixTrade {
	for _, tr := range st.Trades {
		if tr.open() && tr.party(name) {
			return tr
		}
	}
	return nil
}

// ixInPvpLocked: đang trong phòng PvP/trận đường phố/đấu trường.
func (h *hub) ixInPvpLocked(acc *account) bool {
	for _, p := range h.playersOfLocked(acc) {
		if room := pvp.byPlayer[p.id]; room != nil && room.phase != "finished" {
			return true
		}
		if h.streetMatches[p.id] != nil || h.arenaByPlayer[p.id] != nil {
			return true
		}
	}
	return false
}

// ixStatusLocked: online|offline|busy|trading|pvp (thật, chưa áp showOnline).
func (h *hub) ixStatusLocked(st *ixStore, acc *account) (status string, online bool, area string) {
	online, area = h.onlineInfoLocked(acc)
	if !online {
		return "offline", false, ""
	}
	if ixPresenceOf(acc.Name) == "invisible" {
		return "offline", false, ""
	}
	switch {
	case h.ixOpenTradeOf(st, acc.Name) != nil:
		return "trading", true, area
	case h.ixInPvpLocked(acc):
		return "pvp", true, area
	case ixPresenceOf(acc.Name) == "busy" || ixPresenceOf(acc.Name) == "dnd":
		return "busy", true, area
	default:
		return "online", true, area
	}
}

// ---------- Push ----------

func (h *hub) ixPushTo(acc *account, event, eventName string, fields map[string]any) []outMsg {
	if acc == nil {
		return nil
	}
	players := h.playersOfLocked(acc)
	if len(players) == 0 {
		return nil
	}
	fields["event"] = event
	fields["eventName"] = eventName
	return []outMsg{{to: players, payload: eventMsg(fields)}}
}

// ixStatusChangedPushes: PLAYER_STATUS_CHANGED cho bạn bè + người cùng khu
// đang online (tôn trọng showOnline theo từng người nhận).
func (h *hub) ixStatusChangedPushes(st *ixStore, acc *account) []outMsg {
	status, online, area := h.ixStatusLocked(st, acc)
	priv := ixPrivacyOf(st, acc.Name)
	seen := map[string]bool{}
	var to []*player
	for _, p := range h.players {
		if !p.hello || p.account == nil || seen[p.id] {
			continue
		}
		viewer := p.account
		if viewer != acc {
			isFriend := ixIsFriend(viewer, acc)
			sameArea := online && area != "" && p.area == area
			if !isFriend && !sameArea {
				continue
			}
			if containsStr(acc.Blocked, viewer.Name) || containsStr(viewer.Blocked, acc.Name) {
				continue
			}
			if !ixAllows(priv.ShowOnline, isFriend, ixIsNeighbor(viewer.Name, acc.Name)) {
				continue
			}
		}
		seen[p.id] = true
		to = append(to, p)
	}
	if len(to) == 0 {
		return nil
	}
	return []outMsg{{to: to, payload: eventMsg(map[string]any{
		"event": "ixStatusChanged", "eventName": "PLAYER_STATUS_CHANGED",
		"name": acc.Name, "status": status, "online": online, "area": area,
	})}}
}

// ---------- Quét phiên hết hạn / ngắt kết nối (lười, đầu mỗi action ix*) ----------

func ixTradeRecordOf(tr *ixTrade, txID string) *ixTradeRecord {
	return &ixTradeRecord{
		TradeID: tr.ID, A: tr.A, B: tr.B, Status: tr.Status, Reason: tr.Reason,
		OfferA: tr.OfferA, OfferB: tr.OfferB, CashA: tr.CashA, CashB: tr.CashB,
		TxID: txID, CreatedAt: tr.CreatedAt, EndedAt: tr.EndedAt,
	}
}

// ixCloseTradeLocked đóng phiên chưa chốt (cancel/decline/expire) + lịch sử
// + push cả hai phía + PLAYER_STATUS_CHANGED. Không đụng tiền/kho.
func (h *hub) ixCloseTradeLocked(st *ixStore, tr *ixTrade, status, reason string, now time.Time) []outMsg {
	tr.Status, tr.Reason = status, reason
	tr.EndedAt, tr.UpdatedAt = now.UnixMilli(), now.UnixMilli()
	tr.Version++
	st.TradeHistory = append(st.TradeHistory, ixTradeRecordOf(tr, ""))
	event, eventName := "ixTradeCancelled", "TRADE_CANCELLED"
	if status == "declined" {
		event, eventName = "ixTradeDeclined", "TRADE_DECLINED"
	} else if status == "expired" {
		event, eventName = "ixTradeExpired", "TRADE_EXPIRED"
	}
	var pushes []outMsg
	for _, name := range []string{tr.A, tr.B} {
		acc, _ := h.accountByNameLocked(name)
		pushes = append(pushes, h.ixPushTo(acc, event, eventName, map[string]any{
			"tradeId": tr.ID, "trade": ixTradeView(tr, name),
			"from": tr.peer(name), "reason": reason,
		})...)
	}
	for _, name := range []string{tr.A, tr.B} {
		if acc, _ := h.accountByNameLocked(name); acc != nil {
			pushes = append(pushes, h.ixStatusChangedPushes(st, acc)...)
		}
	}
	return pushes
}

func (h *hub) ixSweepLocked(st *ixStore, now time.Time) []outMsg {
	var pushes []outMsg
	changed := false
	for _, tr := range st.Trades {
		if !tr.open() {
			continue
		}
		switch {
		case now.UnixMilli() > tr.ExpiresAt:
			pushes = append(pushes, h.ixCloseTradeLocked(st, tr, "expired", "timeout", now)...)
			changed = true
		default:
			// Ngắt kết nối giữa chừng: 1 phía không còn phiên nào -> hủy an toàn.
			for _, name := range []string{tr.A, tr.B} {
				acc, _ := h.accountByNameLocked(name)
				if acc == nil || len(h.playersOfLocked(acc)) == 0 {
					pushes = append(pushes, h.ixCloseTradeLocked(st, tr, "cancelled", "peer_offline", now)...)
					changed = true
					break
				}
			}
		}
	}
	if changed {
		ixSaveLocked()
	}
	return pushes
}

func ixTradeView(tr *ixTrade, viewer string) map[string]any {
	view := map[string]any{
		"tradeId": tr.ID, "id": tr.ID, "a": tr.A, "b": tr.B,
		"from": tr.A, "to": tr.B, "status": tr.Status, "reason": tr.Reason,
		"offerA": tr.OfferA, "offerB": tr.OfferB,
		"cashA": tr.CashA, "cashB": tr.CashB,
		"lockA": tr.LockA, "lockB": tr.LockB,
		"confirmA": tr.ConfirmA, "confirmB": tr.ConfirmB,
		"version": tr.Version, "createdAt": tr.CreatedAt,
		"updatedAt": tr.UpdatedAt, "expiresAt": tr.ExpiresAt,
		"peer": tr.peer(viewer),
	}
	if tr.A == viewer {
		view["myOffer"], view["myCash"] = tr.OfferA, tr.CashA
		view["peerOffer"], view["peerCash"] = tr.OfferB, tr.CashB
		view["myLock"], view["peerLock"] = tr.LockA, tr.LockB
		view["myConfirm"], view["peerConfirm"] = tr.ConfirmA, tr.ConfirmB
	} else {
		view["myOffer"], view["myCash"] = tr.OfferB, tr.CashB
		view["peerOffer"], view["peerCash"] = tr.OfferA, tr.CashA
		view["myLock"], view["peerLock"] = tr.LockB, tr.LockA
		view["myConfirm"], view["peerConfirm"] = tr.ConfirmB, tr.ConfirmA
	}
	return view
}

// ixTradePushBoth: push cùng sự kiện cho cả hai phía (view theo từng người).
func (h *hub) ixTradePushBoth(tr *ixTrade, event, eventName string, extra map[string]any) []outMsg {
	var pushes []outMsg
	for _, name := range []string{tr.A, tr.B} {
		acc, _ := h.accountByNameLocked(name)
		fields := map[string]any{"tradeId": tr.ID, "trade": ixTradeView(tr, name)}
		for k, v := range extra {
			fields[k] = v
		}
		pushes = append(pushes, h.ixPushTo(acc, event, eventName, fields)...)
	}
	return pushes
}

// ---------- Hồ sơ + tùy chọn ----------

func ixPublicID(acc *account) string {
	if acc.NameSeq > 0 {
		return fmt.Sprintf("player-%d", acc.NameSeq)
	}
	return "player-" + acc.Name
}

func (h *hub) ixProfileLocked(st *ixStore, me *account, in ixInput) (map[string]any, []outMsg) {
	targetName := in.Target
	if targetName == "" {
		targetName = me.Name
	}
	target, _ := h.accountByNameLocked(targetName)
	if target == nil {
		return errReply("ixProfile", "not_found"), nil
	}
	self := target == me
	isFriend := !self && ixIsFriend(me, target)
	isNeighbor := !self && ixIsNeighbor(me.Name, target.Name)
	blockedByMe := containsStr(me.Blocked, target.Name)
	blockedMe := containsStr(target.Blocked, me.Name)
	blocked := blockedByMe || blockedMe
	priv := ixPrivacyOf(st, target.Name)

	allows := map[string]bool{}
	for key, value := range map[string]string{
		"friend": priv.Friend, "neighbor": priv.Neighbor, "pvp": priv.Pvp,
		"trade": priv.Trade, "profile": priv.Profile, "visit": priv.Visit,
		"dm": priv.Dm, "gift": priv.Gift,
	} {
		allows[key] = self || (!blocked && ixAllows(value, isFriend, isNeighbor))
	}
	showOnline := self || (!blocked && ixAllows(priv.ShowOnline, isFriend, isNeighbor))

	status, online, area := h.ixStatusLocked(st, target)
	if !showOnline {
		status, online, area = "offline", false, ""
	}
	myStatus, _, _ := h.ixStatusLocked(st, me)
	shopName, shopLevel, hasShop := ixShopOf(target.Name)

	profile := map[string]any{
		"name": target.Name, "id": ixPublicID(target),
		"online": online, "status": status, "area": area,
		"isFriend": isFriend, "isNeighbor": isNeighbor,
		"blockedByMe": blockedByMe, "blockedMe": blockedMe,
		"privacyAllows": allows,
	}
	if allows["profile"] {
		profile["level"] = clampLevel(target.Level)
		profile["title"] = equippedTitleID(target)
		profile["titleText"] = target.Title
		profile["char"] = target.Char
		profile["friendliness"] = me.Friendliness[target.Name]
		profile["reputation"] = target.Reputation
		if hasShop && !blocked {
			profile["shop"] = map[string]any{"name": shopName, "level": shopLevel}
		}
	} else {
		// Quyền profile đóng: chỉ giữ định danh + trạng thái công khai,
		// không lộ cấp/danh hiệu/shop/thân thiết/uy tín (tiền/kho không
		// bao giờ nằm trong profile người khác).
		profile["level"], profile["title"], profile["char"] = 0, "", 0
		profile["friendliness"], profile["reputation"] = 0, int64(0)
	}

	reasons := map[string]string{}
	option := func(key string, can bool, reason string) bool {
		if !can {
			reasons[key] = reason
		}
		return can
	}
	var canFriend, canNeighbor, canPvp, canTrade, canShop, canGift, canDm, canVisit, canEmote bool
	switch {
	case self:
		for _, k := range []string{"friend", "neighbor", "pvp", "trade", "gift", "dm", "visit", "emote"} {
			reasons[k] = "self"
		}
		canShop = option("shop", hasShop, "no_shop")
	case blocked:
		for _, k := range []string{"friend", "neighbor", "pvp", "trade", "shop", "gift", "dm", "visit", "emote"} {
			reasons[k] = "blocked"
		}
	default:
		switch {
		case isFriend:
			reasons["friend"] = "already_friends"
		case containsStr(target.FriendRequests, me.Name):
			reasons["friend"] = "request_pending"
		case !allows["friend"]:
			reasons["friend"] = "privacy"
		default:
			canFriend = true
		}
		switch {
		case isNeighbor:
			reasons["neighbor"] = "already_neighbors"
		case !allows["neighbor"]:
			reasons["neighbor"] = "privacy"
		default:
			canNeighbor = true
		}
		switch {
		case !allows["pvp"]:
			reasons["pvp"] = "privacy"
		case !online:
			reasons["pvp"] = "offline"
		case status == "trading":
			reasons["pvp"] = "trading"
		case status == "pvp":
			reasons["pvp"] = "pvp"
		case status == "busy":
			reasons["pvp"] = "busy"
		case myStatus == "trading" || myStatus == "pvp":
			reasons["pvp"] = "self_busy"
		default:
			canPvp = true
		}
		switch {
		case !allows["trade"]:
			reasons["trade"] = "privacy"
		case !online:
			reasons["trade"] = "offline"
		case status != "online":
			reasons["trade"] = status // busy|trading|pvp
		case myStatus == "trading":
			reasons["trade"] = "self_trading"
		case myStatus == "pvp":
			reasons["trade"] = "self_pvp"
		default:
			canTrade = true
		}
		canShop = option("shop", hasShop && allows["profile"], map[bool]string{
			true: "privacy", false: "no_shop"}[hasShop])
		canGift = option("gift", allows["gift"], "privacy")
		canDm = option("dm", allows["dm"], "privacy")
		canVisit = option("visit", allows["visit"], "privacy")
		switch {
		case !online:
			reasons["emote"] = "offline"
		case status == "pvp":
			reasons["emote"] = "pvp"
		default:
			canEmote = true
		}
	}
	// reasons trùng khóa can* cho client đọc theo tên option.
	for _, pair := range [][2]string{
		{"friend", "canFriend"}, {"neighbor", "canNeighbor"}, {"pvp", "canPvp"},
		{"trade", "canTrade"}, {"shop", "canShop"}, {"gift", "canGift"},
		{"dm", "canDm"}, {"visit", "canVisit"}, {"emote", "canEmote"},
	} {
		if r, ok := reasons[pair[0]]; ok {
			reasons[pair[1]] = r
		}
	}
	options := map[string]any{
		"canFriend": canFriend, "canNeighbor": canNeighbor, "canPvp": canPvp,
		"canTrade": canTrade, "canShop": canShop, "canGift": canGift,
		"canDm": canDm, "canVisit": canVisit, "canEmote": canEmote,
		"reasons": reasons,
	}
	return okReply("ixProfile", map[string]any{
		"profile": profile, "options": options}), nil
}

// ---------- Privacy ----------

func ixPrivacyReply(action string, priv *ixPrivacy) map[string]any {
	return okReply(action, map[string]any{
		"privacy": priv,
		"friend":  priv.Friend, "neighbor": priv.Neighbor, "pvp": priv.Pvp,
		"trade": priv.Trade, "profile": priv.Profile, "visit": priv.Visit,
		"dm": priv.Dm, "gift": priv.Gift, "showOnline": priv.ShowOnline,
	})
}

func (h *hub) ixPrivacySetLocked(st *ixStore, me *account, in ixInput) (map[string]any, []outMsg) {
	if in.Privacy == nil {
		return errReply("ixPrivacySet", "invalid_privacy"), nil
	}
	priv := ixPrivacyOf(st, me.Name)
	oldShowOnline := priv.ShowOnline
	fields := []struct {
		dst *string
		src *string
	}{
		{&priv.Friend, in.Privacy.Friend}, {&priv.Neighbor, in.Privacy.Neighbor},
		{&priv.Pvp, in.Privacy.Pvp}, {&priv.Trade, in.Privacy.Trade},
		{&priv.Profile, in.Privacy.Profile}, {&priv.Visit, in.Privacy.Visit},
		{&priv.Dm, in.Privacy.Dm}, {&priv.Gift, in.Privacy.Gift},
		{&priv.ShowOnline, in.Privacy.ShowOnline},
	}
	for _, f := range fields {
		if f.src == nil {
			continue
		}
		value := strings.TrimSpace(*f.src)
		if !ixPrivacyValues[value] {
			return errReply("ixPrivacySet", "invalid_privacy"), nil
		}
		*f.dst = value
	}
	st.Privacy[me.Name] = priv
	ixSaveLocked()
	var pushes []outMsg
	if priv.ShowOnline != oldShowOnline {
		pushes = h.ixStatusChangedPushes(st, me)
	}
	return ixPrivacyReply("ixPrivacySet", priv), pushes
}

// ---------- Tặng quà ----------

// ixCheckInteract: kiểm chung target/block/privacy cho gift/emote/invite.
// Trả (target, reason). privacyKey "" = không kiểm privacy riêng.
func (h *hub) ixCheckInteract(st *ixStore, me *account, targetName, privacyKey string) (*account, string) {
	target, _ := h.accountByNameLocked(targetName)
	if target == nil {
		return nil, "not_found"
	}
	if target == me {
		return nil, "self"
	}
	if containsStr(me.Blocked, target.Name) || containsStr(target.Blocked, me.Name) {
		return nil, "blocked"
	}
	if privacyKey != "" {
		priv := ixPrivacyOf(st, target.Name)
		value := map[string]string{
			"friend": priv.Friend, "neighbor": priv.Neighbor, "pvp": priv.Pvp,
			"trade": priv.Trade, "profile": priv.Profile, "visit": priv.Visit,
			"dm": priv.Dm, "gift": priv.Gift,
		}[privacyKey]
		if !ixAllows(value, ixIsFriend(me, target), ixIsNeighbor(me.Name, target.Name)) {
			return nil, "privacy"
		}
	}
	return target, ""
}

func (h *hub) ixGiftLocked(st *ixStore, me *account, in ixInput, now time.Time) (map[string]any, []outMsg) {
	// Idempotency trước mọi kiểm khác: gửi lại cùng txId trả kết quả cũ.
	if in.TxID != "" {
		if giftID, dup := st.GiftTx[me.Name+"|"+in.TxID]; dup {
			for _, g := range st.Gifts {
				if g.ID == giftID {
					return okReply("ixGift", map[string]any{
						"duplicate": true, "gift": g, "cash": me.Cash}), nil
				}
			}
			return okReply("ixGift", map[string]any{"duplicate": true, "cash": me.Cash}), nil
		}
	}
	target, reason := h.ixCheckInteract(st, me, in.Target, "gift")
	if reason != "" {
		return errReply("ixGift", reason), nil
	}
	cash := int64(math.Round(in.Cash))
	qty := in.Qty
	card := truncateRunes(in.Card, 32)
	message := filterSensitive(truncateRunes(in.Message, 200))
	if cash < 0 || cash > ixGiftMaxCash {
		return errReply("ixGift", "invalid_amount"), nil
	}
	if in.ItemID != "" {
		if len(in.ItemID) > 64 {
			return errReply("ixGift", "unknown_item"), nil
		}
		if qty < 1 {
			qty = 1
		}
		if qty > ixGiftMaxQty {
			return errReply("ixGift", "invalid_qty"), nil
		}
	} else {
		qty = 0
	}
	if in.ItemID == "" && cash == 0 && card == "" && message == "" {
		return errReply("ixGift", "empty_gift"), nil
	}
	if !ixRate("gift|"+me.Name, now, 10, time.Minute) {
		return errReply("ixGift", "rate_limit"), nil
	}
	// Giới hạn ngày (giờ server).
	day := st.GiftDay[me.Name]
	today := now.Format("2006-01-02")
	if day == nil || day.Day != today {
		day = &ixGiftDay{Day: today}
	}
	switch {
	case day.Count+1 > ixGiftDailyMaxCount:
		return errReply("ixGift", "daily_limit"), nil
	case day.Cash+cash > ixGiftDailyMaxCash:
		return errReply("ixGift", "daily_cash_limit"), nil
	case day.Items+qty > ixGiftDailyMaxItems:
		return errReply("ixGift", "daily_item_limit"), nil
	}
	// Validate tài sản đầy đủ trước khi trừ bất cứ thứ gì (nguyên tử).
	if me.Cash < cash {
		return errReply("ixGift", "insufficient_cash"), nil
	}
	if qty > 0 && me.Inventory[in.ItemID] < qty {
		return errReply("ixGift", "insufficient_inventory"), nil
	}
	if qty > 0 && !h.invTransferableLocked(me, in.ItemID, qty, now) {
		return errReply("ixGift", "item_locked"), nil
	}
	me.Cash -= cash
	target.Cash += cash
	if qty > 0 {
		removeItem(me, in.ItemID, qty)
		if target.Inventory == nil {
			target.Inventory = map[string]int{}
		}
		addItem(target, in.ItemID, qty)
	}
	if me.Friendliness == nil {
		me.Friendliness = map[string]int{}
	}
	if target.Friendliness == nil {
		target.Friendliness = map[string]int{}
	}
	me.Friendliness[target.Name] += 3
	target.Friendliness[me.Name] += 3
	day.Count++
	day.Cash += cash
	day.Items += qty
	st.GiftDay[me.Name] = day

	gift := &ixGiftRecord{
		ID: socID("gift"), TxID: in.TxID, From: me.Name, To: target.Name,
		ItemID: in.ItemID, Qty: qty, Cash: cash, Card: card,
		Message: message, TS: now.UnixMilli(),
	}
	st.Gifts = append(st.Gifts, gift)
	if in.TxID != "" {
		st.GiftTx[me.Name+"|"+in.TxID] = gift.ID
	}
	ixNotifyLocked(st, target.Name, "gift", me.Name,
		me.Name+" tặng bạn một món quà", gift.ID, now)
	ixSaveLocked()
	pushes := h.ixPushTo(target, "ixGiftReceived", "GIFT_RECEIVED", map[string]any{
		"from": me.Name, "gift": gift, "cash": target.Cash,
		"inventory":    target.json().Inventory,
		"friendliness": target.Friendliness[me.Name],
	})
	return okReply("ixGift", map[string]any{
		"gift": gift, "cash": me.Cash, "inventory": me.json().Inventory,
		"friendliness": me.Friendliness[target.Name],
		"daily": map[string]any{"count": day.Count, "cash": day.Cash, "items": day.Items,
			"maxCount": ixGiftDailyMaxCount, "maxCash": ixGiftDailyMaxCash,
			"maxItems": ixGiftDailyMaxItems},
	}), pushes
}

func ixGiftHistoryLocked(st *ixStore, me *account) map[string]any {
	history := []map[string]any{}
	for i := len(st.Gifts) - 1; i >= 0 && len(history) < 50; i-- {
		g := st.Gifts[i]
		if g.From != me.Name && g.To != me.Name {
			continue
		}
		direction := "received"
		if g.From == me.Name {
			direction = "sent"
		}
		history = append(history, map[string]any{
			"id": g.ID, "txId": g.TxID, "from": g.From, "to": g.To,
			"itemId": g.ItemID, "qty": g.Qty, "cash": g.Cash,
			"card": g.Card, "message": g.Message, "ts": g.TS,
			"direction": direction,
		})
	}
	return okReply("ixGiftHistory", map[string]any{
		"history": history, "gifts": history})
}

// ---------- Emote / mời ----------

func (h *hub) ixEmoteLocked(st *ixStore, p *player, me *account, in ixInput, now time.Time) (map[string]any, []outMsg) {
	if !ixEmoteKinds[in.Kind] {
		return errReply("ixEmote", "invalid_kind"), nil
	}
	target, reason := h.ixCheckInteract(st, me, in.Target, "")
	if reason != "" {
		return errReply("ixEmote", reason), nil
	}
	if _, online, _ := h.ixStatusLocked(st, target); !online {
		return errReply("ixEmote", "target_offline"), nil
	}
	if !ixRate("emote|"+me.Name, now, 5, 10*time.Second) ||
		!ixRate("emote|"+me.Name+"|"+target.Name, now, 3, 10*time.Second) {
		return errReply("ixEmote", "rate_limit"), nil
	}
	// Người nhận + người cùng khu với người gửi (hiệu ứng quanh nhân vật).
	seen := map[string]bool{}
	var to []*player
	for _, pl := range h.playersOfLocked(target) {
		seen[pl.id] = true
		to = append(to, pl)
	}
	for _, pl := range h.players {
		if pl.hello && pl.account != nil && p.area != "" && pl.area == p.area && !seen[pl.id] {
			seen[pl.id] = true
			to = append(to, pl)
		}
	}
	push := outMsg{to: to, payload: eventMsg(map[string]any{
		"event": "ixEmoteReceived", "eventName": "EMOTE_RECEIVED",
		"from": me.Name, "target": target.Name, "kind": in.Kind,
	})}
	return okReply("ixEmote", map[string]any{
		"kind": in.Kind, "delivered": len(to)}), []outMsg{push}
}

func (h *hub) ixInviteLocked(st *ixStore, p *player, me *account, in ixInput, now time.Time) (map[string]any, []outMsg) {
	if !ixInviteKinds[in.Kind] {
		return errReply("ixInvite", "invalid_kind"), nil
	}
	privacyKey := "dm"
	if in.Kind == "shop" {
		privacyKey = "visit"
	}
	target, reason := h.ixCheckInteract(st, me, in.Target, privacyKey)
	if reason != "" {
		return errReply("ixInvite", reason), nil
	}
	if _, online, _ := h.ixStatusLocked(st, target); !online {
		return errReply("ixInvite", "target_offline"), nil
	}
	if !ixRate("invite|"+me.Name, now, 5, time.Minute) ||
		!ixRate("invite|"+me.Name+"|"+target.Name, now, 2, time.Minute) {
		return errReply("ixInvite", "rate_limit"), nil
	}
	area := sanitizeArea(in.Area)
	if area == "" {
		area = p.area
	}
	fields := map[string]any{
		"from": me.Name, "target": target.Name, "kind": in.Kind, "area": area,
	}
	if in.Kind == "shop" {
		if shopName, shopLevel, ok := ixShopOf(me.Name); ok {
			fields["shop"] = map[string]any{"name": shopName, "level": shopLevel}
		}
	}
	ixNotifyLocked(st, target.Name, "invite", me.Name,
		me.Name+" mời bạn ("+in.Kind+")", "", now)
	ixSaveLocked()
	pushes := h.ixPushTo(target, "ixInviteReceived", "INVITE_RECEIVED", fields)
	return okReply("ixInvite", map[string]any{
		"kind": in.Kind, "area": area, "delivered": len(pushes) > 0}), pushes
}

// ---------- Chặn / báo cáo ----------

func (h *hub) ixBlockLocked(st *ixStore, me *account, in ixInput, now time.Time, block bool) (map[string]any, []outMsg) {
	action := "ixUnblock"
	if block {
		action = "ixBlock"
	}
	name := in.Target
	if name == "" || name == me.Name {
		return errReply(action, "invalid_target"), nil
	}
	var pushes []outMsg
	if block {
		if !containsStr(me.Blocked, name) {
			me.Blocked = append(me.Blocked, name)
		}
		me.Friends = removeStr(me.Friends, name)
		me.FriendRequests = removeStr(me.FriendRequests, name)
		if target, _ := h.accountByNameLocked(name); target != nil {
			target.Friends = removeStr(target.Friends, me.Name)
			target.FriendRequests = removeStr(target.FriendRequests, me.Name)
		}
		// Chặn giữa phiên giao dịch: đóng phiên an toàn, không mất đồ.
		if tr := h.ixOpenTradeOf(st, me.Name); tr != nil && tr.party(name) {
			pushes = append(pushes, h.ixCloseTradeLocked(st, tr, "cancelled", "blocked", now)...)
			ixSaveLocked()
		}
	} else {
		me.Blocked = removeStr(me.Blocked, name)
	}
	blocked := append([]string{}, me.Blocked...)
	return okReply(action, map[string]any{
		"target": name, "blocked": blocked}), pushes
}

func (h *hub) ixReportLocked(st *ixStore, p *player, me *account, in ixInput, now time.Time) (map[string]any, []outMsg) {
	target, _ := h.accountByNameLocked(in.Target)
	if target == nil {
		return errReply("ixReport", "not_found"), nil
	}
	if target == me {
		return errReply("ixReport", "self"), nil
	}
	reason := truncateRunes(in.Reason, 100)
	if reason == "" {
		return errReply("ixReport", "invalid_reason"), nil
	}
	if !ixRate("report|"+me.Name, now, 5, time.Hour) ||
		!ixRate("report|"+me.Name+"|"+target.Name, now, 1, time.Hour) {
		return errReply("ixReport", "rate_limit"), nil
	}
	report := &ixReport{
		ID: socID("rep"), From: me.Name, Target: target.Name, Reason: reason,
		Detail: truncateRunes(in.Detail, 500), TS: now.UnixMilli(), Status: "open",
	}
	st.Reports = append(st.Reports, report)
	target.Reports++
	h.audit = append(h.audit, auditEntry{At: now, Player: p.id, Kind: "ixReport",
		ItemID: target.Name, OK: true, Reason: reason})
	if len(h.audit) > auditMax {
		h.audit = h.audit[len(h.audit)-auditMax:]
	}
	ixSaveLocked()
	return okReply("ixReport", map[string]any{"reportId": report.ID}), nil
}

// ---------- Giao dịch trực tiếp ----------

func (h *hub) ixTradeRequestLocked(st *ixStore, me *account, in ixInput, now time.Time) (map[string]any, []outMsg) {
	target, reason := h.ixCheckInteract(st, me, in.Target, "trade")
	if reason != "" {
		return errReply("ixTradeRequest", reason), nil
	}
	if !ixRate("tradeReq|"+me.Name, now, 5, time.Minute) ||
		!ixRate("tradeReq|"+me.Name+"|"+target.Name, now, 3, time.Minute) {
		return errReply("ixTradeRequest", "rate_limit"), nil
	}
	myStatus, _, _ := h.ixStatusLocked(st, me)
	switch myStatus {
	case "trading":
		return errReply("ixTradeRequest", "self_trading"), nil
	case "pvp":
		return errReply("ixTradeRequest", "self_pvp"), nil
	case "offline":
		return errReply("ixTradeRequest", "self_offline"), nil
	}
	targetStatus, targetOnline, _ := h.ixStatusLocked(st, target)
	switch {
	case !targetOnline:
		return errReply("ixTradeRequest", "target_offline"), nil
	case targetStatus == "trading":
		return errReply("ixTradeRequest", "target_trading"), nil
	case targetStatus == "pvp":
		return errReply("ixTradeRequest", "target_pvp"), nil
	case targetStatus == "busy":
		return errReply("ixTradeRequest", "target_busy"), nil
	}
	tr := &ixTrade{
		ID: socID("ixt"), A: me.Name, B: target.Name, Status: "requested",
		OfferA: map[string]int{}, OfferB: map[string]int{},
		Version: 1, CreatedAt: now.UnixMilli(), UpdatedAt: now.UnixMilli(),
		ExpiresAt: now.Add(ixTradeRequestTTL).UnixMilli(),
	}
	st.Trades[tr.ID] = tr
	ixNotifyLocked(st, target.Name, "trade", me.Name,
		me.Name+" mời giao dịch trực tiếp", tr.ID, now)
	ixSaveLocked()
	pushes := h.ixPushTo(target, "ixTradeRequested", "TRADE_REQUESTED", map[string]any{
		"from": me.Name, "tradeId": tr.ID, "trade": ixTradeView(tr, target.Name),
	})
	pushes = append(pushes, h.ixStatusChangedPushes(st, me)...)
	pushes = append(pushes, h.ixStatusChangedPushes(st, target)...)
	return okReply("ixTradeRequest", map[string]any{
		"tradeId": tr.ID, "trade": ixTradeView(tr, me.Name)}), pushes
}

// ixTradeOf: lấy phiên theo tradeId (hoặc phiên mở của mình khi trống),
// kiểm người gọi là một phía. Trả (trade, reason).
func (h *hub) ixTradeOf(st *ixStore, me *account, tradeID string) (*ixTrade, string) {
	if tradeID == "" {
		if tr := h.ixOpenTradeOf(st, me.Name); tr != nil {
			return tr, ""
		}
		return nil, "no_trade"
	}
	tr := st.Trades[tradeID]
	if tr == nil {
		return nil, "not_found"
	}
	if !tr.party(me.Name) {
		return nil, "not_party"
	}
	return tr, ""
}

func (h *hub) ixTradeRespondLocked(st *ixStore, me *account, in ixInput, now time.Time) (map[string]any, []outMsg) {
	tr, reason := h.ixTradeOf(st, me, in.TradeID)
	if reason != "" {
		return errReply("ixTradeRespond", reason), nil
	}
	if tr.Status != "requested" || tr.B != me.Name {
		return errReply("ixTradeRespond", "not_requested"), nil
	}
	if !in.Accept {
		pushes := h.ixCloseTradeLocked(st, tr, "declined", "declined", now)
		ixSaveLocked()
		return okReply("ixTradeRespond", map[string]any{
			"accepted": false, "trade": ixTradeView(tr, me.Name)}), pushes
	}
	// Chấp nhận: kiểm lại cả hai còn online, không bị chặn giữa chừng.
	peer, _ := h.accountByNameLocked(tr.A)
	if peer == nil || len(h.playersOfLocked(peer)) == 0 {
		pushes := h.ixCloseTradeLocked(st, tr, "cancelled", "peer_offline", now)
		ixSaveLocked()
		return errReply("ixTradeRespond", "peer_offline"), pushes
	}
	if containsStr(me.Blocked, peer.Name) || containsStr(peer.Blocked, me.Name) {
		pushes := h.ixCloseTradeLocked(st, tr, "cancelled", "blocked", now)
		ixSaveLocked()
		return errReply("ixTradeRespond", "blocked"), pushes
	}
	tr.Status = "open"
	tr.Version++
	tr.UpdatedAt = now.UnixMilli()
	tr.ExpiresAt = now.Add(ixTradeSessionTTL).UnixMilli()
	ixSaveLocked()
	pushes := h.ixTradePushBoth(tr, "ixTradeAccepted", "TRADE_ACCEPTED",
		map[string]any{"from": me.Name})
	return okReply("ixTradeRespond", map[string]any{
		"accepted": true, "trade": ixTradeView(tr, me.Name)}), pushes
}

func (h *hub) ixTradeOfferLocked(st *ixStore, me *account, in ixInput, now time.Time) (map[string]any, []outMsg) {
	tr, reason := h.ixTradeOf(st, me, in.TradeID)
	if reason != "" {
		return errReply("ixTradeOffer", reason), nil
	}
	if tr.Status != "open" {
		return errReply("ixTradeOffer", "not_open"), nil
	}
	cash := int64(math.Round(in.Cash))
	if cash < 0 || cash > ixTradeMaxCash {
		return errReply("ixTradeOffer", "invalid_amount"), nil
	}
	if me.Cash < cash {
		return errReply("ixTradeOffer", "insufficient_cash"), nil
	}
	items := map[string]int{}
	total := 0
	for itemID, qty := range in.Items {
		itemID = strings.TrimSpace(itemID)
		if itemID == "" || len(itemID) > 64 || qty <= 0 || qty > ixTradeMaxQtyPerItem {
			return errReply("ixTradeOffer", "invalid_qty"), nil
		}
		if me.Inventory[itemID] < qty {
			return errReply("ixTradeOffer", "insufficient_inventory"), nil
		}
		if !h.invTransferableLocked(me, itemID, qty, now) {
			return errReply("ixTradeOffer", "item_locked"), nil
		}
		items[itemID] = qty
		total += qty
	}
	if len(items) > ixTradeMaxItemKinds || total > ixTradeMaxTotalQty {
		return errReply("ixTradeOffer", "offer_too_large"), nil
	}
	// Đổi offer (kể cả đặt lại y hệt): reset lock + confirm CẢ HAI phía,
	// chống tráo hàng phút chót.
	if tr.A == me.Name {
		tr.OfferA, tr.CashA = items, cash
	} else {
		tr.OfferB, tr.CashB = items, cash
	}
	tr.LockA, tr.LockB, tr.ConfirmA, tr.ConfirmB = false, false, false, false
	tr.Version++
	tr.UpdatedAt = now.UnixMilli()
	tr.ExpiresAt = now.Add(ixTradeSessionTTL).UnixMilli()
	ixSaveLocked()
	pushes := h.ixTradePushBoth(tr, "ixTradeUpdated", "TRADE_UPDATED",
		map[string]any{"from": me.Name})
	return okReply("ixTradeOffer", map[string]any{
		"trade": ixTradeView(tr, me.Name)}), pushes
}

func (h *hub) ixTradeLockLocked(st *ixStore, me *account, in ixInput, now time.Time) (map[string]any, []outMsg) {
	tr, reason := h.ixTradeOf(st, me, in.TradeID)
	if reason != "" {
		return errReply("ixTradeLock", reason), nil
	}
	if tr.Status != "open" {
		return errReply("ixTradeLock", "not_open"), nil
	}
	if tr.A == me.Name {
		tr.LockA = true
	} else {
		tr.LockB = true
	}
	tr.Version++
	tr.UpdatedAt = now.UnixMilli()
	tr.ExpiresAt = now.Add(ixTradeSessionTTL).UnixMilli()
	ixSaveLocked()
	pushes := h.ixTradePushBoth(tr, "ixTradeUpdated", "TRADE_LOCKED",
		map[string]any{"from": me.Name, "bothLocked": tr.LockA && tr.LockB})
	return okReply("ixTradeLock", map[string]any{
		"trade": ixTradeView(tr, me.Name), "bothLocked": tr.LockA && tr.LockB}), pushes
}

// ixSettleTradeLocked: cả hai đã lock+confirm -> validate lại toàn bộ rồi
// chuyển nguyên tử. Thiếu tiền/hàng: hủy phiên, không ai mất gì.
func (h *hub) ixSettleTradeLocked(st *ixStore, tr *ixTrade, txID string, now time.Time) (string, []outMsg) {
	accA, _ := h.accountByNameLocked(tr.A)
	accB, _ := h.accountByNameLocked(tr.B)
	fail := func(reason string) (string, []outMsg) {
		pushes := h.ixCloseTradeLocked(st, tr, "cancelled", reason, now)
		ixSaveLocked()
		return reason, pushes
	}
	if accA == nil || accB == nil ||
		len(h.playersOfLocked(accA)) == 0 || len(h.playersOfLocked(accB)) == 0 {
		return fail("peer_offline")
	}
	if accA.Cash < tr.CashA || accB.Cash < tr.CashB {
		return fail("insufficient_cash")
	}
	for itemID, qty := range tr.OfferA {
		if accA.Inventory[itemID] < qty {
			return fail("insufficient_inventory")
		}
		if !h.invTransferableLocked(accA, itemID, qty, now) {
			return fail("item_locked")
		}
	}
	for itemID, qty := range tr.OfferB {
		if accB.Inventory[itemID] < qty {
			return fail("insufficient_inventory")
		}
		if !h.invTransferableLocked(accB, itemID, qty, now) {
			return fail("item_locked")
		}
	}
	// Mọi validate xong mới chuyển (dưới hub.mu + ixMu nên nguyên tử).
	accA.Cash += tr.CashB - tr.CashA
	accB.Cash += tr.CashA - tr.CashB
	if accA.Inventory == nil {
		accA.Inventory = map[string]int{}
	}
	if accB.Inventory == nil {
		accB.Inventory = map[string]int{}
	}
	for itemID, qty := range tr.OfferA {
		removeItem(accA, itemID, qty)
		addItem(accB, itemID, qty)
	}
	for itemID, qty := range tr.OfferB {
		removeItem(accB, itemID, qty)
		addItem(accA, itemID, qty)
	}
	tr.Status = "completed"
	tr.EndedAt, tr.UpdatedAt = now.UnixMilli(), now.UnixMilli()
	tr.Version++
	st.TradeHistory = append(st.TradeHistory, ixTradeRecordOf(tr, txID))
	ixSaveLocked()
	var pushes []outMsg
	for _, acc := range []*account{accA, accB} {
		pushes = append(pushes, h.ixPushTo(acc, "ixTradeCompleted", "TRADE_COMPLETED",
			map[string]any{
				"tradeId": tr.ID, "trade": ixTradeView(tr, acc.Name),
				"cash": acc.Cash, "inventory": acc.json().Inventory,
			})...)
	}
	pushes = append(pushes, h.ixStatusChangedPushes(st, accA)...)
	pushes = append(pushes, h.ixStatusChangedPushes(st, accB)...)
	return "", pushes
}

func (h *hub) ixTradeConfirmLocked(st *ixStore, me *account, in ixInput, now time.Time) (map[string]any, []outMsg) {
	tr, reason := h.ixTradeOf(st, me, in.TradeID)
	if reason != "" {
		return errReply("ixTradeConfirm", reason), nil
	}
	// Idempotency: txId đã chốt phiên khác, hoặc phiên này đã completed
	// (confirm lại) -> ok duplicate, không chuyển lần hai.
	if in.TxID != "" {
		if doneID, dup := st.TradeTx[me.Name+"|"+in.TxID]; dup {
			return okReply("ixTradeConfirm", map[string]any{
				"duplicate": true, "tradeId": doneID,
				"trade": ixTradeView(tr, me.Name), "cash": me.Cash}), nil
		}
	}
	if tr.Status == "completed" {
		return okReply("ixTradeConfirm", map[string]any{
			"duplicate": true, "trade": ixTradeView(tr, me.Name),
			"cash": me.Cash, "inventory": me.json().Inventory}), nil
	}
	if tr.Status != "open" {
		return errReply("ixTradeConfirm", "not_open"), nil
	}
	if !tr.LockA || !tr.LockB {
		return errReply("ixTradeConfirm", "not_locked"), nil
	}
	if tr.A == me.Name {
		tr.ConfirmA = true
	} else {
		tr.ConfirmB = true
	}
	tr.Version++
	tr.UpdatedAt = now.UnixMilli()
	tr.ExpiresAt = now.Add(ixTradeSessionTTL).UnixMilli()
	if !(tr.ConfirmA && tr.ConfirmB) {
		ixSaveLocked()
		pushes := h.ixTradePushBoth(tr, "ixTradeUpdated", "TRADE_CONFIRMED",
			map[string]any{"from": me.Name, "waitingPeer": true})
		return okReply("ixTradeConfirm", map[string]any{
			"waitingPeer": true, "trade": ixTradeView(tr, me.Name)}), pushes
	}
	txID := in.TxID
	if txID == "" {
		txID = socID("ixtx")
	}
	failReason, pushes := h.ixSettleTradeLocked(st, tr, txID, now)
	if failReason != "" {
		reply := errReply("ixTradeConfirm", failReason)
		reply["trade"] = ixTradeView(tr, me.Name)
		return reply, pushes
	}
	if in.TxID != "" {
		st.TradeTx[me.Name+"|"+in.TxID] = tr.ID
		ixSaveLocked()
	}
	return okReply("ixTradeConfirm", map[string]any{
		"completed": true, "tradeId": tr.ID, "txId": txID,
		"trade": ixTradeView(tr, me.Name),
		"cash":  me.Cash, "inventory": me.json().Inventory}), pushes
}

func (h *hub) ixTradeCancelLocked(st *ixStore, me *account, in ixInput, now time.Time) (map[string]any, []outMsg) {
	tr, reason := h.ixTradeOf(st, me, in.TradeID)
	if reason != "" {
		return errReply("ixTradeCancel", reason), nil
	}
	if tr.Status == "completed" {
		return errReply("ixTradeCancel", "already_completed"), nil
	}
	if !tr.open() {
		return okReply("ixTradeCancel", map[string]any{
			"duplicate": true, "trade": ixTradeView(tr, me.Name)}), nil
	}
	pushes := h.ixCloseTradeLocked(st, tr, "cancelled", "cancelled_by_"+me.Name, now)
	ixSaveLocked()
	return okReply("ixTradeCancel", map[string]any{
		"trade": ixTradeView(tr, me.Name)}), pushes
}

func ixTradeHistoryLocked(st *ixStore, me *account) map[string]any {
	history := []*ixTradeRecord{}
	for i := len(st.TradeHistory) - 1; i >= 0 && len(history) < 50; i-- {
		rec := st.TradeHistory[i]
		if rec.A == me.Name || rec.B == me.Name {
			history = append(history, rec)
		}
	}
	sort.Slice(history, func(i, j int) bool { return history[i].EndedAt > history[j].EndedAt })
	return okReply("ixTradeHistory", map[string]any{
		"history": history, "trades": history})
}

// ---------- Điểm vào (dispatch tiền tố "ix" trong social.go) ----------

// interactionLocked chạy dưới hub.mu (socialLocked giữ), tự giữ ixMu.
func (h *hub) interactionLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	ixMu.Lock()
	defer ixMu.Unlock()
	st := ixLoadLocked()
	me := p.account
	in := ixParseInput(msg)

	// Quét hết hạn/ngắt kết nối trước mọi action; push của phiên bị đóng
	// đi kèm reply của action hiện tại.
	pushes := h.ixSweepLocked(st, now)
	var reply map[string]any
	var more []outMsg
	switch msg.Action {
	case "ixProfile":
		reply, more = h.ixProfileLocked(st, me, in)
	case "ixPrivacyGet":
		reply = ixPrivacyReply("ixPrivacyGet", ixPrivacyOf(st, me.Name))
	case "ixPrivacySet":
		reply, more = h.ixPrivacySetLocked(st, me, in)
	case "ixGift":
		reply, more = h.ixGiftLocked(st, me, in, now)
	case "ixGiftHistory":
		reply = ixGiftHistoryLocked(st, me)
	case "ixEmote":
		reply, more = h.ixEmoteLocked(st, p, me, in, now)
	case "ixInvite":
		reply, more = h.ixInviteLocked(st, p, me, in, now)
	case "ixBlock":
		reply, more = h.ixBlockLocked(st, me, in, now, true)
	case "ixUnblock":
		reply, more = h.ixBlockLocked(st, me, in, now, false)
	case "ixReport":
		reply, more = h.ixReportLocked(st, p, me, in, now)
	case "ixTradeRequest":
		reply, more = h.ixTradeRequestLocked(st, me, in, now)
	case "ixTradeRespond":
		reply, more = h.ixTradeRespondLocked(st, me, in, now)
	case "ixTradeState":
		tr, reason := h.ixTradeOf(st, me, in.TradeID)
		if reason == "no_trade" {
			reply = okReply("ixTradeState", map[string]any{"trade": nil})
		} else if reason != "" {
			reply = errReply("ixTradeState", reason)
		} else {
			reply = okReply("ixTradeState", map[string]any{
				"tradeId": tr.ID, "trade": ixTradeView(tr, me.Name)})
		}
	case "ixTradeOffer":
		reply, more = h.ixTradeOfferLocked(st, me, in, now)
	case "ixTradeLock":
		reply, more = h.ixTradeLockLocked(st, me, in, now)
	case "ixTradeConfirm":
		reply, more = h.ixTradeConfirmLocked(st, me, in, now)
	case "ixTradeCancel":
		reply, more = h.ixTradeCancelLocked(st, me, in, now)
	case "ixTradeHistory":
		reply = ixTradeHistoryLocked(st, me)
	default:
		reply = errReply(msg.Action, "unknown_action")
	}
	return reply, append(pushes, more...)
}
