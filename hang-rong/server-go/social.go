// Hệ thống xã hội Hàng Rong: bạn bè, hội buôn, cặp đôi, chat kênh,
// thư + quà, chợ ký gửi người chơi, oẳn tù tì, Bụi Đời Chợ Cá,
// đánh giá, feed, xếp hạng. Giao thức: client gửi
// {"type":"social","action":"..."}; server trả
// {"type":"socialResult","action":...,"ok":bool,"reason":"..."} và
// push {"type":"social","event":...} cho người liên quan.
//
// Khóa xã hội là TÊN người chơi. Tên không duy nhất tuyệt đối: nếu
// hai account trùng tên, thao tác theo tên nhắm account đăng ký tên
// đó ĐẦU TIÊN (nameSeq nhỏ nhất) — giới hạn đã biết, xem README.
package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	mrand "math/rand"
	"sort"
	"strings"
	"time"
)

const (
	guildCreateCost  = 500000
	guildQuestTarget = 200
	marketFeePct     = 5
	battleReward     = 50000
	communityTarget  = 1000
	socialRateMax    = 30
	socialRateWindow = 10 * time.Second
	rpsWindow        = 30 * time.Second
	battleWindow     = 60 * time.Second
	teaseCooldown    = 60 * time.Second
	feedMax          = 30
	mailBoxMax       = 100
)

// ---------- Kiểu bền ----------

type mailItem struct {
	ID      string `json:"id"`
	From    string `json:"from"`
	Subject string `json:"subject"`
	Body    string `json:"body"`
	ItemID  string `json:"itemId"`
	Qty     int    `json:"qty"`
	Cash    int64  `json:"cash"`
	Claimed bool   `json:"claimed"`
	TS      int64  `json:"ts"`
}

type rating struct {
	From    string `json:"from"`
	Stars   int    `json:"stars"`
	Comment string `json:"comment"`
}

type guild struct {
	Name         string   `json:"name"`
	Color        string   `json:"color"`
	Leader       string   `json:"leader"`
	Officers     []string `json:"officers"`
	Members      []string `json:"members"`
	Fund         int64    `json:"fund"`
	CreatedDay   string   `json:"createdDay"`
	SoldProgress int64    `json:"soldProgress"`
}

func (g *guild) level() int { return 1 + int(g.Fund/2000000) }

func (g *guild) welfarePct() int {
	if w := g.level() * 2; w < 15 {
		return w
	}
	return 15
}

func (g *guild) roleOf(name string) string {
	if name == g.Leader {
		return "leader"
	}
	for _, o := range g.Officers {
		if o == name {
			return "officer"
		}
	}
	return "member"
}

type listing struct {
	ID        string `json:"id"`
	Seller    string `json:"seller"`
	SellerKey string `json:"sellerKey"` // hash token người bán; không trả client
	ItemID    string `json:"itemId"`
	Qty       int    `json:"qty"`
	Price     int64  `json:"price"`
	CreatedAt int64  `json:"createdAt"`
}

type feedEntry struct {
	From string `json:"from"`
	Text string `json:"text"`
	TS   int64  `json:"ts"`
}

type battleStats struct {
	Damage       float64 `json:"damage"`
	Defense      float64 `json:"defense"`
	Health       float64 `json:"health"`
	Beauty       float64 `json:"beauty"`
	Intelligence float64 `json:"intelligence"`
}

func (s battleStats) clamped() battleStats {
	return battleStats{
		Damage:       clamp(s.Damage, 0, 250),
		Defense:      clamp(s.Defense, 0, 250),
		Health:       clamp(s.Health, 10, 600),
		Beauty:       clamp(s.Beauty, 0, 250),
		Intelligence: clamp(s.Intelligence, 0, 250),
	}
}

// Trạng thái chờ trong bộ nhớ (không bền).
type rpsChallenge struct {
	from, to *account
	fromName string
	choice   int
	bet      int64
	at       time.Time
}

type battleChallenge struct {
	from, to *account
	fromName string
	stats    battleStats
	at       time.Time
}

type coupleProposal struct {
	from     *account
	fromName string
	at       time.Time
}

// outMsg: 1 payload gửi cho nhiều player (ghi ngoài khóa).
type outMsg struct {
	to      []*player
	payload []byte
}

// ---------- Helper ----------

func randID(prefix string) string {
	var b [6]byte
	_, _ = rand.Read(b[:])
	return prefix + hex.EncodeToString(b[:])
}

func containsStr(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

func removeStr(list []string, s string) []string {
	out := list[:0]
	for _, v := range list {
		if v != s {
			out = append(out, v)
		}
	}
	return out
}

func addItem(acc *account, itemID string, qty int) {
	if qty > 0 {
		acc.Inventory[itemID] += qty
	}
}

// removeItem trừ kho; false nếu không đủ (không trừ gì).
func removeItem(acc *account, itemID string, qty int) bool {
	if qty <= 0 {
		return true
	}
	if acc.Inventory[itemID] < qty {
		return false
	}
	acc.Inventory[itemID] -= qty
	if acc.Inventory[itemID] == 0 {
		delete(acc.Inventory, itemID)
	}
	return true
}

var sensitiveWords = map[string]bool{
	"đm": true, "vcl": true, "địt": true, "lồn": true, "cặc": true,
	"fuck": true, "shit": true, "bitch": true, "đéo": true, "ngu": false,
}

// filterSensitive thay từ nhạy cảm (theo token, bỏ dấu câu quanh từ)
// bằng ***.
func filterSensitive(text string) string {
	fields := strings.Fields(text)
	for i, f := range fields {
		core := strings.Trim(strings.ToLower(f), ".,!?;:\"'()[]{}…")
		if sensitiveWords[core] {
			fields[i] = "***"
		}
	}
	return strings.Join(fields, " ")
}

// sanitizeArea cắt 16 ký tự.
func sanitizeArea(area string) string {
	return truncateRunes(strings.TrimSpace(area), 16)
}

// accountByNameLocked tìm account đăng ký tên này đầu tiên
// (nameSeq nhỏ nhất; hòa thì khóa nhỏ nhất cho ổn định).
func (h *hub) accountByNameLocked(name string) (*account, string) {
	var best *account
	bestKey := ""
	for key, acc := range h.accounts {
		if acc.Name != name {
			continue
		}
		if best == nil || acc.NameSeq < best.NameSeq ||
			(acc.NameSeq == best.NameSeq && key < bestKey) {
			best, bestKey = acc, key
		}
	}
	return best, bestKey
}

func (h *hub) accountKeyLocked(acc *account) string {
	for key, a := range h.accounts {
		if a == acc {
			return key
		}
	}
	return ""
}

// playersOfLocked: các kết nối đang online của 1 account.
func (h *hub) playersOfLocked(acc *account) []*player {
	var out []*player
	for _, p := range h.players {
		if p.hello && p.account == acc {
			out = append(out, p)
		}
	}
	return out
}

func (h *hub) onlineInfoLocked(acc *account) (online bool, area string) {
	for _, p := range h.playersOfLocked(acc) {
		return true, p.area
	}
	return false, ""
}

func eventMsg(fields map[string]any) []byte {
	fields["type"] = "social"
	payload, _ := json.Marshal(fields)
	return payload
}

func okReply(action string, extra map[string]any) map[string]any {
	r := map[string]any{"type": "socialResult", "action": action, "ok": true, "reason": ""}
	for k, v := range extra {
		r[k] = v
	}
	return r
}

func errReply(action, reason string) map[string]any {
	return map[string]any{"type": "socialResult", "action": action, "ok": false, "reason": reason}
}

// eventInfoLocked: Hội chợ phố 10 phút đầu mỗi giờ (giờ server).
func eventInfo(now time.Time) map[string]any {
	if now.Minute() < 10 {
		end := time.Date(now.Year(), now.Month(), now.Day(), now.Hour(), 10, 0, 0, now.Location())
		return map[string]any{"name": "Hội chợ phố", "customerMul": 1.5,
			"endsInSec": int(end.Sub(now).Seconds())}
	}
	next := time.Date(now.Year(), now.Month(), now.Day(), now.Hour()+1, 0, 0, 0, now.Location())
	return map[string]any{"name": "", "customerMul": 1.0,
		"endsInSec": int(next.Sub(now).Seconds())}
}

// ---------- Điểm vào ----------

func (h *hub) handleSocial(p *player, msg clientMsg) {
	h.mu.Lock()
	if !p.hello || p.account == nil {
		h.mu.Unlock()
		return
	}
	reply, pushes := h.socialLocked(p, msg, time.Now())
	h.mu.Unlock()

	if payload, err := json.Marshal(reply); err == nil && p.conn != nil {
		_ = p.conn.WriteText(payload)
	}
	h.writePushes(pushes)
}

// readOnlyActions không đổi dữ liệu bền.
var readOnlyActions = map[string]bool{
	"search": true, "friends": true, "guildList": true, "guildInfo": true,
	"coupleInfo": true, "mailList": true, "marketList": true,
	"rankings": true, "feedList": true, "chatChannel": true,
	"guildChat": true, "feedPost": true, "tease": true,
	// Street battle: chỉ thưởng khi KO mới ghi bền (finishStreetLocked tự markDirty).
	"streetChallenge": true, "streetHit": true,
	"streetGuard": true, "streetLeave": true,
	// Arena: thưởng tự markDirty ở finish/wave/KO.
	"arenaList": true, "arenaCreate": true, "arenaJoin": true,
	"arenaQuick": true, "arenaLeave": true, "arenaHit": true,
	"arenaGuard": true, "arenaPickup": true, "arenaChat": true,
	"arenaEmote": true,
	// 4 module Pro: action chỉ đọc; module tự lưu store riêng, thay đổi
	// account (tiền/kho) ở action ghi vẫn markDirty qua nhánh dưới.
	"pvpSkills": true, "pvpProfile": true, "pvpHistory": true,
	"pvpRankings": true, "pvpList": true, "pvpState": true,
	"socProfile": true, "socPresence": true, "socChatList": true,
	"socNotifyList": true, "socEventList": true, "socFeedList": true,
	"nbMap": true, "nbNeighbors": true, "nbNotifyList": true,
	"nbEventList": true, "nbRankings": true, "nbBoardList": true,
	"saveList": true, "savePull": true, "vehState": true,
	"houState": true, "houShowcase": true,
	"shpMyShop": true, "shpMarketSearch": true, "shpHistory": true,
	"shpNotifyList": true,
	// Player Interaction Pro: chỉ đọc (module tự lưu store riêng).
	"ixProfile": true, "ixPrivacyGet": true, "ixTradeState": true,
	"ixTradeHistory": true, "ixGiftHistory": true,
	// Đánh nhau đường phố Pro (st*): thưởng/tiền module tự markDirty.
	"stZones": true, "stState": true, "stNpcList": true, "stEvent": true,
	"stRankings": true, "stQuests": true, "stHistory": true,
	// Inventory Pro: action đọc; action ghi module tự markDirty + push.
	"invCatalog": true, "invState": true, "invInfo": true,
	"invCompare": true, "invPresence": true, "invCheckTransferable": true,
	"invHistory": true,
	// Bang hội Pro (gd*): action đọc (gdReadOnly trong guild_pro.go).
	"gdCatalog": true, "gdList": true, "gdInfo": true, "gdMy": true,
	"gdSummary": true, "gdPresence": true, "gdRankings": true,
	"gdChatList": true, "gdNotifyList": true, "gdHistory": true,
	"gdTerritories": true, "gdWars": true, "gdContribHistory": true,
	// Thú cưng (pet*): catalog/state chỉ đọc (decay tính lại được).
	"petCatalog": true, "petState": true,
	// City Pro (ct*): action đọc; action ghi module tự lưu store riêng
	// CITY_DATA_FILE + markDirty qua nhánh dưới.
	"ctState": true, "ctCatalog": true, "ctRankings": true,
	"ctWeather": true, "ctStats": true,
	// Street World (sw*): state/quest chỉ đọc; move/interact/
	// fastTravel module tự lưu store riêng + markDirty qua nhánh dưới.
	"swState": true, "swQuest": true,
	// Hướng dẫn tân thủ (tut*): state chỉ đọc; step/skip/claim module
	// tự lưu store riêng + markDirty qua nhánh dưới.
	"tutState": true,
	// Công tắc chat/giao dịch (feature_flags.go): đọc trạng thái.
	"featState": true,
}

// socialLocked xử lý 1 action dưới hub.mu, trả reply + các push.
func (h *hub) socialLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	// Công tắc tạm tắt chat/giao dịch (feature_flags.go): chặn ở server
	// trước mọi module, client cũ/lách cũng không gửi được.
	if reply, blocked := h.featureGateLocked(msg.Action); blocked {
		return reply, nil
	}
	if strings.HasPrefix(msg.Action, "feat") {
		return h.featLocked(p, msg, now)
	}
	// streetHit/streetGuard có cooldown riêng từng chiêu phía server nên
	// không tính vào trần social chung (đánh nhanh hợp lệ >30 action/10s).
	if msg.Action != "streetHit" && msg.Action != "streetGuard" &&
		msg.Action != "stHit" && msg.Action != "stGuard" &&
		msg.Action != "stPvpHit" &&
		msg.Action != "arenaHit" && msg.Action != "arenaGuard" &&
		msg.Action != "pvpInput" && msg.Action != "pvpGuard" &&
		msg.Action != "swMove" &&
		!allowRate(&p.socialAt, now, socialRateMax, socialRateWindow) {
		return errReply(msg.Action, "rate_limit"), nil
	}
	var reply map[string]any
	var pushes []outMsg
	// Điểm nối 4 module Pro (user duyệt 2026-12-12): dispatch theo tiền tố.
	switch {
	case strings.HasPrefix(msg.Action, "pvp"):
		reply, pushes = h.socialPvP(p, msg, now)
	case strings.HasPrefix(msg.Action, "soc"):
		reply, pushes = h.socialProLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "nb"):
		reply, pushes = h.neighborLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "save"):
		reply, pushes = h.saveProLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "veh"):
		reply, pushes = h.vehicleLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "hou"):
		reply, pushes = h.houseLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "shp"):
		reply, pushes = h.shopProLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "ix"):
		reply, pushes = h.interactionLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "char"):
		reply, pushes = h.charModelLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "st") &&
		!strings.HasPrefix(msg.Action, "street"):
		// Đánh nhau đường phố Pro; loại trừ street* cũ (socialLegacy).
		reply, pushes = h.streetProLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "inv"):
		reply, pushes = h.inventoryLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "gd"):
		reply, pushes = h.guildLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "pet"):
		reply, pushes = h.petLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "ct"):
		reply, pushes = h.cityLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "sw"):
		// Street World: thế giới phố 8 khu (street_world.go).
		reply, pushes = h.streetWorldLocked(p, msg, now)
	case strings.HasPrefix(msg.Action, "tut"):
		// Hướng dẫn tân thủ 8 bước + thưởng 1 lần (tutorial_pro.go).
		reply, pushes = h.tutorialLocked(p, msg, now)
	default:
		reply, pushes = h.socialLegacyLocked(p, msg, now)
	}
	if ok, _ := reply["ok"].(bool); ok && !readOnlyActions[msg.Action] {
		h.markDirtyLocked()
		// Auto-save realtime: thay đổi quan trọng (save/xe/nhà/cấp/danh
		// hiệu/bạn bè/hội/cặp đôi/chợ) đẩy saveUpdated cho tab/máy khác
		// cùng tài khoản tự cập nhật hiển thị, không reload. saveSync đã
		// tự push trong saveProLocked nên không push trùng.
		if msg.Action != "saveSync" && savePushActions(msg.Action) {
			pushes = append(pushes, h.savePushLocked(p, msg.Action)...)
		}
		// Trả rev hiện tại để tab vừa thay đổi không bị conflict oan ở
		// lần auto-save kế tiếp (xe/nhà tăng rev phía server).
		if _, has := reply["rev"]; !has {
			reply["rev"] = p.account.SaveRev
		}
		reply["schemaVersion"] = saveSchemaVersion
		reply["gameVersion"] = gameVersion
	}
	return reply, pushes
}

// savePushActions: action ghi làm đổi dữ liệu nhân vật bền vững.
func savePushActions(action string) bool {
	for _, prefix := range []string{"save", "veh", "hou", "shp", "nb", "inv", "gd", "pet", "tut"} {
		if strings.HasPrefix(action, prefix) {
			return true
		}
	}
	switch action {
	case "xpGain", "titleSelect", "titleClaim", "friendRespond", "friendRemove",
		"block", "guildCreate", "guildJoin", "guildLeave", "guildDonate",
		"coupleRespond", "coupleBreak", "coupleGift", "marketBuy", "marketSell":
		return true
	}
	return false
}

// socialLegacyLocked: dispatch action xã hội gốc (không đổi logic).
func (h *hub) socialLegacyLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	var reply map[string]any
	var pushes []outMsg
	switch msg.Action {
	case "search":
		reply = h.socialSearch(p, msg)
	case "friends":
		reply = h.socialFriends(p)
	case "friendRequest":
		reply, pushes = h.socialFriendRequest(p, msg)
	case "friendRespond":
		reply, pushes = h.socialFriendRespond(p, msg)
	case "friendRemove":
		reply = h.socialFriendRemove(p, msg)
	case "block":
		reply = h.socialBlock(p, msg)
	case "report":
		reply = h.socialReport(p, msg, now)
	case "guildCreate":
		reply = h.socialGuildCreate(p, msg, now)
	case "guildJoin":
		reply = h.socialGuildJoin(p, msg)
	case "guildLeave":
		reply = h.socialGuildLeave(p)
	case "guildDonate":
		reply = h.socialGuildDonate(p, msg)
	case "guildPromote":
		reply = h.socialGuildPromote(p, msg)
	case "guildList":
		reply = h.socialGuildList()
	case "guildInfo":
		reply = h.socialGuildInfo(p)
	case "guildChat":
		reply, pushes = h.socialGuildChat(p, msg)
	case "couplePropose":
		reply, pushes = h.socialCouplePropose(p, msg, now)
	case "coupleRespond":
		reply, pushes = h.socialCoupleRespond(p, msg)
	case "coupleBreak":
		reply, pushes = h.socialCoupleBreak(p)
	case "coupleInfo":
		reply = h.socialCoupleInfo(p)
	case "coupleGift":
		reply, pushes = h.socialCoupleGift(p, msg)
	case "chatChannel":
		reply, pushes = h.socialChatChannel(p, msg, now)
	case "mailList":
		reply = h.socialMailList(p)
	case "mailSend":
		reply, pushes = h.socialMailSend(p, msg, now)
	case "mailClaim":
		reply = h.socialMailClaim(p, msg)
	case "mailDelete":
		reply = h.socialMailDelete(p, msg)
	case "marketList":
		reply = h.socialMarketList()
	case "marketSell":
		reply = h.socialMarketSell(p, msg, now)
	case "marketBuy":
		reply, pushes = h.socialMarketBuy(p, msg)
	case "marketCancel":
		reply = h.socialMarketCancel(p, msg)
	case "rpsPlay":
		reply, pushes = h.socialRPS(p, msg, now)
	case "battleReady":
		reply, pushes = h.socialBattle(p, msg, now)
	case "streetChallenge":
		reply, pushes = h.socialStreetChallenge(p, msg, now)
	case "streetHit":
		reply, pushes = h.socialStreetHit(p, msg, now)
	case "streetGuard":
		reply, pushes = h.socialStreetGuard(p, msg, now)
	case "streetLeave":
		reply, pushes = h.socialStreetLeave(p, msg, now)
	case "arenaList", "arenaCreate", "arenaJoin", "arenaQuick", "arenaLeave",
		"arenaHit", "arenaGuard", "arenaPickup", "arenaChat", "arenaEmote":
		reply, pushes = h.socialArena(p, msg, now)
	case "profileSet":
		reply = h.socialProfileSet(p, msg)
	case "titleSelect":
		reply = h.socialTitleSelect(p, msg)
	case "titleClaim":
		reply = h.socialTitleClaim(p, msg)
	case "xpGain":
		reply = h.socialXpGain(p, msg, now)
	case "potentialAlloc":
		reply = h.socialPotentialAlloc(p, msg)
	case "rate":
		reply, pushes = h.socialRate(p, msg)
	case "tease":
		reply, pushes = h.socialTease(p, msg, now)
	case "feedPost":
		reply, pushes = h.socialFeedPost(p, msg, now)
	case "feedList":
		reply = okReply("feedList", map[string]any{"feed": h.feedListLocked()})
	case "rankings":
		reply = h.socialRankings()
	default:
		return errReply(msg.Action, "unknown_action"), nil
	}
	if ok, _ := reply["ok"].(bool); ok && !readOnlyActions[msg.Action] {
		h.markDirtyLocked()
	}
	return reply, pushes
}

// targetAccount resolve msg.Target theo tên; nil nếu không có.
func (h *hub) targetAccount(msg clientMsg) *account {
	acc, _ := h.accountByNameLocked(strings.TrimSpace(msg.Target))
	return acc
}

// ---------- Tìm kiếm / bạn bè ----------

func (h *hub) socialSearch(p *player, msg clientMsg) map[string]any {
	q := strings.ToLower(strings.TrimSpace(msg.Q))
	seen := make(map[string]bool)
	type row struct {
		m      map[string]any
		online bool
		name   string
	}
	var rows []row
	// Duyệt theo nameSeq để trùng tên chỉ lấy account đầu tiên.
	accs := make([]*account, 0, len(h.accounts))
	for _, acc := range h.accounts {
		accs = append(accs, acc)
	}
	sort.Slice(accs, func(i, j int) bool { return accs[i].NameSeq < accs[j].NameSeq })
	for _, acc := range accs {
		if seen[acc.Name] || (q != "" && !strings.Contains(strings.ToLower(acc.Name), q)) {
			continue
		}
		seen[acc.Name] = true
		online, area := h.onlineInfoLocked(acc)
		rows = append(rows, row{online: online, name: acc.Name, m: map[string]any{
			"name": acc.Name, "level": acc.Level, "online": online,
			"area": area, "reputation": acc.Reputation,
		}})
	}
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].online != rows[j].online {
			return rows[i].online
		}
		return rows[i].name < rows[j].name
	})
	players := []map[string]any{}
	for i, r := range rows {
		if i >= 20 {
			break
		}
		players = append(players, r.m)
	}
	return okReply("search", map[string]any{"players": players})
}

func (h *hub) socialFriends(p *player) map[string]any {
	acc := p.account
	friends := []map[string]any{}
	for _, name := range acc.Friends {
		entry := map[string]any{"name": name, "online": false, "area": "",
			"level": 1, "friendliness": acc.Friendliness[name]}
		if fa, _ := h.accountByNameLocked(name); fa != nil {
			online, area := h.onlineInfoLocked(fa)
			entry["online"], entry["area"], entry["level"] = online, area, fa.Level
		}
		friends = append(friends, entry)
	}
	requests := append([]string{}, acc.FriendRequests...)
	suggestions := []map[string]any{}
	seen := map[string]bool{acc.Name: true}
	for _, other := range h.players {
		if !other.hello || other.account == nil || seen[other.name] {
			continue
		}
		if other.area != p.area || containsStr(acc.Friends, other.name) ||
			containsStr(acc.Blocked, other.name) {
			continue
		}
		seen[other.name] = true
		suggestions = append(suggestions, map[string]any{
			"name": other.name, "online": true, "area": other.area})
		if len(suggestions) >= 5 {
			break
		}
	}
	return okReply("friends", map[string]any{
		"friends": friends, "requests": requests, "suggestions": suggestions})
}

func makeFriends(a, b *account) {
	if !containsStr(a.Friends, b.Name) {
		a.Friends = append(a.Friends, b.Name)
	}
	if !containsStr(b.Friends, a.Name) {
		b.Friends = append(b.Friends, a.Name)
	}
	if a.Friendliness == nil {
		a.Friendliness = make(map[string]int)
	}
	if b.Friendliness == nil {
		b.Friendliness = make(map[string]int)
	}
	a.Friendliness[b.Name] += 5
	b.Friendliness[a.Name] += 5
	a.FriendRequests = removeStr(a.FriendRequests, b.Name)
	b.FriendRequests = removeStr(b.FriendRequests, a.Name)
}

func (h *hub) socialFriendRequest(p *player, msg clientMsg) (map[string]any, []outMsg) {
	acc := p.account
	target := h.targetAccount(msg)
	if target == nil {
		return errReply("friendRequest", "not_found"), nil
	}
	if target == acc {
		return errReply("friendRequest", "self"), nil
	}
	if containsStr(acc.Friends, target.Name) {
		return errReply("friendRequest", "already_friends"), nil
	}
	if containsStr(target.Blocked, acc.Name) || containsStr(acc.Blocked, target.Name) {
		return errReply("friendRequest", "blocked"), nil
	}
	// Đối phương đã mời mình trước: coi như đồng ý cả hai.
	if containsStr(acc.FriendRequests, target.Name) {
		makeFriends(acc, target)
		push := outMsg{to: h.playersOfLocked(target), payload: eventMsg(
			map[string]any{"event": "friendAccepted", "from": acc.Name})}
		return okReply("friendRequest", map[string]any{"accepted": true}), []outMsg{push}
	}
	if !containsStr(target.FriendRequests, acc.Name) {
		target.FriendRequests = append(target.FriendRequests, acc.Name)
	}
	push := outMsg{to: h.playersOfLocked(target), payload: eventMsg(
		map[string]any{"event": "friendRequest", "from": acc.Name})}
	return okReply("friendRequest", nil), []outMsg{push}
}

func (h *hub) socialFriendRespond(p *player, msg clientMsg) (map[string]any, []outMsg) {
	acc := p.account
	requester := h.targetAccount(msg)
	if requester == nil || !containsStr(acc.FriendRequests, requester.Name) {
		return errReply("friendRespond", "no_request"), nil
	}
	acc.FriendRequests = removeStr(acc.FriendRequests, requester.Name)
	if !msg.Accept {
		return okReply("friendRespond", map[string]any{"accepted": false}), nil
	}
	makeFriends(acc, requester)
	push := outMsg{to: h.playersOfLocked(requester), payload: eventMsg(
		map[string]any{"event": "friendAccepted", "from": acc.Name})}
	return okReply("friendRespond", map[string]any{"accepted": true}), []outMsg{push}
}

func (h *hub) socialFriendRemove(p *player, msg clientMsg) map[string]any {
	acc := p.account
	name := strings.TrimSpace(msg.Target)
	acc.Friends = removeStr(acc.Friends, name)
	if target, _ := h.accountByNameLocked(name); target != nil {
		target.Friends = removeStr(target.Friends, acc.Name)
	}
	return okReply("friendRemove", nil)
}

func (h *hub) socialBlock(p *player, msg clientMsg) map[string]any {
	acc := p.account
	name := strings.TrimSpace(msg.Target)
	if name == "" || name == acc.Name {
		return errReply("block", "invalid_target")
	}
	if !containsStr(acc.Blocked, name) {
		acc.Blocked = append(acc.Blocked, name)
	}
	acc.Friends = removeStr(acc.Friends, name)
	acc.FriendRequests = removeStr(acc.FriendRequests, name)
	if target, _ := h.accountByNameLocked(name); target != nil {
		target.Friends = removeStr(target.Friends, acc.Name)
		target.FriendRequests = removeStr(target.FriendRequests, acc.Name)
	}
	return okReply("block", nil)
}

func (h *hub) socialReport(p *player, msg clientMsg, now time.Time) map[string]any {
	target := h.targetAccount(msg)
	if target == nil {
		return errReply("report", "not_found")
	}
	target.Reports++
	h.audit = append(h.audit, auditEntry{At: now, Player: p.id, Kind: "report",
		ItemID: target.Name, OK: true, Reason: truncateRunes(msg.Reason, 200)})
	if len(h.audit) > auditMax {
		h.audit = h.audit[len(h.audit)-auditMax:]
	}
	return okReply("report", nil)
}

// ---------- Hội buôn ----------

func (h *hub) socialGuildCreate(p *player, msg clientMsg, now time.Time) map[string]any {
	acc := p.account
	name := truncateRunes(strings.TrimSpace(msg.Name), 24)
	if name == "" {
		return errReply("guildCreate", "invalid_name")
	}
	if acc.Guild != "" {
		return errReply("guildCreate", "already_in_guild")
	}
	if _, exists := h.guilds[name]; exists {
		return errReply("guildCreate", "name_taken")
	}
	if acc.Cash < guildCreateCost {
		return errReply("guildCreate", "insufficient_cash")
	}
	acc.Cash -= guildCreateCost
	g := &guild{Name: name, Color: truncateRunes(strings.TrimSpace(msg.Color), 16),
		Leader: acc.Name, Members: []string{acc.Name}, Officers: []string{},
		CreatedDay: now.Format("2006-01-02")}
	h.guilds[name] = g
	acc.Guild = name
	return okReply("guildCreate", map[string]any{"guild": h.guildJSONLocked(g), "cash": acc.Cash})
}

func (h *hub) guildJSONLocked(g *guild) map[string]any {
	return map[string]any{
		"name": g.Name, "color": g.Color, "leader": g.Leader,
		"members": len(g.Members), "fund": g.Fund, "level": g.level(),
		"welfarePct": g.welfarePct(), "createdDay": g.CreatedDay,
	}
}

func (h *hub) socialGuildJoin(p *player, msg clientMsg) map[string]any {
	acc := p.account
	g, exists := h.guilds[strings.TrimSpace(msg.Name)]
	if !exists {
		return errReply("guildJoin", "not_found")
	}
	if acc.Guild != "" {
		return errReply("guildJoin", "already_in_guild")
	}
	if !containsStr(g.Members, acc.Name) {
		g.Members = append(g.Members, acc.Name)
	}
	acc.Guild = g.Name
	return okReply("guildJoin", map[string]any{"guild": h.guildJSONLocked(g)})
}

func (h *hub) socialGuildLeave(p *player) map[string]any {
	acc := p.account
	g, exists := h.guilds[acc.Guild]
	acc.Guild = ""
	if !exists {
		return errReply("guildLeave", "no_guild")
	}
	g.Members = removeStr(g.Members, acc.Name)
	g.Officers = removeStr(g.Officers, acc.Name)
	if len(g.Members) == 0 {
		delete(h.guilds, g.Name)
	} else if g.Leader == acc.Name {
		// Leader rời: thăng officer đầu tiên, không có thì thành viên đầu.
		if len(g.Officers) > 0 {
			g.Leader = g.Officers[0]
			g.Officers = removeStr(g.Officers, g.Leader)
		} else {
			g.Leader = g.Members[0]
		}
	}
	return okReply("guildLeave", nil)
}

func (h *hub) socialGuildDonate(p *player, msg clientMsg) map[string]any {
	acc := p.account
	g, exists := h.guilds[acc.Guild]
	if !exists {
		return errReply("guildDonate", "no_guild")
	}
	amount := int64(math.Round(msg.Amount))
	if amount <= 0 {
		return errReply("guildDonate", "invalid_amount")
	}
	if acc.Cash < amount {
		return errReply("guildDonate", "insufficient_cash")
	}
	acc.Cash -= amount
	g.Fund += amount
	return okReply("guildDonate", map[string]any{
		"fund": g.Fund, "level": g.level(), "welfarePct": g.welfarePct(), "cash": acc.Cash})
}

func (h *hub) socialGuildPromote(p *player, msg clientMsg) map[string]any {
	acc := p.account
	g, exists := h.guilds[acc.Guild]
	if !exists {
		return errReply("guildPromote", "no_guild")
	}
	if g.Leader != acc.Name {
		return errReply("guildPromote", "not_leader")
	}
	name := strings.TrimSpace(msg.Target)
	if !containsStr(g.Members, name) || name == g.Leader {
		return errReply("guildPromote", "not_member")
	}
	if !containsStr(g.Officers, name) {
		g.Officers = append(g.Officers, name)
	}
	return okReply("guildPromote", nil)
}

func (h *hub) socialGuildList() map[string]any {
	guilds := []map[string]any{}
	for _, g := range h.guilds {
		guilds = append(guilds, h.guildJSONLocked(g))
	}
	sort.Slice(guilds, func(i, j int) bool {
		return guilds[i]["fund"].(int64) > guilds[j]["fund"].(int64)
	})
	return okReply("guildList", map[string]any{"guilds": guilds})
}

func (h *hub) socialGuildInfo(p *player) map[string]any {
	g, exists := h.guilds[p.account.Guild]
	if !exists {
		return errReply("guildInfo", "no_guild")
	}
	members := []map[string]any{}
	for _, name := range g.Members {
		online := false
		if ma, _ := h.accountByNameLocked(name); ma != nil {
			online, _ = h.onlineInfoLocked(ma)
		}
		members = append(members, map[string]any{
			"name": name, "role": g.roleOf(name), "online": online})
	}
	quest := map[string]any{"desc": "Cả hội bán 200 món",
		"progress": g.SoldProgress, "target": guildQuestTarget}
	info := h.guildJSONLocked(g)
	info["membersList"] = members
	info["quest"] = quest
	return okReply("guildInfo", map[string]any{
		"guild": info, "members": members,
		"welfarePct": g.welfarePct(), "quest": quest})
}

func (h *hub) guildMembersOnlineLocked(g *guild) []*player {
	var out []*player
	for _, pl := range h.players {
		if pl.hello && pl.account != nil && pl.account.Guild == g.Name {
			out = append(out, pl)
		}
	}
	return out
}

func (h *hub) socialGuildChat(p *player, msg clientMsg) (map[string]any, []outMsg) {
	g, exists := h.guilds[p.account.Guild]
	if !exists {
		return errReply("guildChat", "no_guild"), nil
	}
	text := filterSensitive(sanitizeChat(msg.Text))
	if text == "" {
		return errReply("guildChat", "empty"), nil
	}
	push := outMsg{to: h.guildMembersOnlineLocked(g), payload: eventMsg(
		map[string]any{"event": "guildChat", "from": p.account.Name, "text": text})}
	return okReply("guildChat", nil), []outMsg{push}
}

// ---------- Cặp đôi ----------

func (h *hub) socialCouplePropose(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	acc := p.account
	target := h.targetAccount(msg)
	if target == nil {
		return errReply("couplePropose", "not_found"), nil
	}
	if target == acc {
		return errReply("couplePropose", "self"), nil
	}
	if acc.Couple != "" || target.Couple != "" {
		return errReply("couplePropose", "already_couple"), nil
	}
	if containsStr(target.Blocked, acc.Name) {
		return errReply("couplePropose", "blocked"), nil
	}
	h.couplePending[target] = &coupleProposal{from: acc, fromName: acc.Name, at: now}
	push := outMsg{to: h.playersOfLocked(target), payload: eventMsg(
		map[string]any{"event": "couplePropose", "from": acc.Name})}
	return okReply("couplePropose", nil), []outMsg{push}
}

func (h *hub) socialCoupleRespond(p *player, msg clientMsg) (map[string]any, []outMsg) {
	acc := p.account
	prop := h.couplePending[acc]
	if prop == nil {
		return errReply("coupleRespond", "no_proposal"), nil
	}
	delete(h.couplePending, acc)
	if !msg.Accept {
		return okReply("coupleRespond", map[string]any{"accepted": false}), nil
	}
	if acc.Couple != "" || prop.from.Couple != "" {
		return errReply("coupleRespond", "already_couple"), nil
	}
	acc.Couple, prop.from.Couple = prop.from.Name, acc.Name
	acc.Affection, prop.from.Affection = 10, 10
	push := outMsg{to: h.playersOfLocked(prop.from), payload: eventMsg(
		map[string]any{"event": "coupleAccepted", "from": acc.Name})}
	return okReply("coupleRespond", map[string]any{
		"accepted": true, "partner": prop.from.Name, "affection": 10}), []outMsg{push}
}

func (h *hub) socialCoupleBreak(p *player) (map[string]any, []outMsg) {
	acc := p.account
	if acc.Couple == "" {
		return errReply("coupleBreak", "no_couple"), nil
	}
	var pushes []outMsg
	if partner, _ := h.accountByNameLocked(acc.Couple); partner != nil {
		partner.Couple, partner.Affection = "", 0
		pushes = append(pushes, outMsg{to: h.playersOfLocked(partner), payload: eventMsg(
			map[string]any{"event": "coupleBreak", "from": acc.Name})})
	}
	acc.Couple, acc.Affection = "", 0
	return okReply("coupleBreak", nil), pushes
}

func (h *hub) socialCoupleInfo(p *player) map[string]any {
	acc := p.account
	title := ""
	if acc.Couple != "" {
		title = "Cặp đôi phố hàng rong"
	}
	return okReply("coupleInfo", map[string]any{
		"partner": acc.Couple, "affection": acc.Affection, "title": title})
}

func (h *hub) socialCoupleGift(p *player, msg clientMsg) (map[string]any, []outMsg) {
	acc := p.account
	if acc.Couple == "" {
		return errReply("coupleGift", "no_couple"), nil
	}
	partner, _ := h.accountByNameLocked(acc.Couple)
	if partner == nil {
		return errReply("coupleGift", "not_found"), nil
	}
	if _, known := catalog[msg.ItemID]; !known {
		return errReply("coupleGift", "unknown_item"), nil
	}
	qty := msg.Qty
	if qty < 1 {
		qty = 1
	}
	if qty > 50 {
		qty = 50
	}
	if !removeItem(acc, msg.ItemID, qty) {
		return errReply("coupleGift", "insufficient_inventory"), nil
	}
	addItem(partner, msg.ItemID, qty)
	acc.Affection += 3
	partner.Affection += 3
	push := outMsg{to: h.playersOfLocked(partner), payload: eventMsg(
		map[string]any{"event": "coupleGift", "from": acc.Name,
			"itemId": msg.ItemID, "qty": qty, "affection": partner.Affection})}
	return okReply("coupleGift", map[string]any{"affection": acc.Affection}), []outMsg{push}
}

// ---------- Chat kênh ----------

func (h *hub) socialChatChannel(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	channel := msg.Channel
	if channel != "world" && channel != "area" && channel != "guild" && channel != "dm" {
		return errReply("chatChannel", "invalid_channel"), nil
	}
	text := filterSensitive(sanitizeChat(msg.Text))
	if text == "" {
		return errReply("chatChannel", "empty"), nil
	}
	if p.chatChanAt == nil {
		p.chatChanAt = make(map[string][]time.Time)
	}
	times := p.chatChanAt[channel]
	if !allowRate(&times, now, chatSpamMax, chatSpamWindow) {
		p.chatChanAt[channel] = times
		return errReply("chatChannel", "rate_limit"), nil
	}
	p.chatChanAt[channel] = times

	var recipients []*player
	switch channel {
	case "world":
		for _, pl := range h.players {
			if pl.hello {
				recipients = append(recipients, pl)
			}
		}
	case "area":
		area := sanitizeArea(msg.Area)
		if area == "" {
			area = p.area
		}
		for _, pl := range h.players {
			if pl.hello && pl.area == area {
				recipients = append(recipients, pl)
			}
		}
	case "guild":
		g, exists := h.guilds[p.account.Guild]
		if !exists {
			return errReply("chatChannel", "no_guild"), nil
		}
		recipients = h.guildMembersOnlineLocked(g)
	case "dm":
		target := h.targetAccount(msg)
		if target == nil {
			return errReply("chatChannel", "not_found"), nil
		}
		if containsStr(target.Blocked, p.account.Name) {
			return errReply("chatChannel", "blocked"), nil
		}
		recipients = append(h.playersOfLocked(target), p) // cả người gửi để hiện bong bóng
		delivered := len(recipients) > 1
		push := outMsg{to: recipients, payload: eventMsg(map[string]any{
			"event": "chat", "channel": channel, "from": p.account.Name,
			"target": target.Name, "text": text})}
		return okReply("chatChannel", map[string]any{"delivered": delivered}), []outMsg{push}
	}
	push := outMsg{to: recipients, payload: eventMsg(map[string]any{
		"event": "chat", "channel": channel, "from": p.account.Name, "text": text})}
	return okReply("chatChannel", map[string]any{"delivered": true}), []outMsg{push}
}

// ---------- Thư + quà ----------

func (h *hub) socialMailList(p *player) map[string]any {
	mail := p.account.Mail
	if mail == nil {
		mail = []mailItem{}
	}
	return okReply("mailList", map[string]any{"mail": mail})
}

func (h *hub) socialMailSend(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	acc := p.account
	target := h.targetAccount(msg)
	if target == nil {
		return errReply("mailSend", "not_found"), nil
	}
	if len(target.Mail) >= mailBoxMax {
		return errReply("mailSend", "mailbox_full"), nil
	}
	qty := 0
	if msg.ItemID != "" {
		if _, known := catalog[msg.ItemID]; !known {
			return errReply("mailSend", "unknown_item"), nil
		}
		qty = msg.Qty
		if qty < 1 {
			qty = 1
		}
		if qty > 50 {
			qty = 50
		}
		if acc.Inventory[msg.ItemID] < qty {
			return errReply("mailSend", "insufficient_inventory"), nil
		}
	}
	cash := int64(math.Round(clamp(msg.Cash, 0, maxSpendAmount)))
	if acc.Cash < cash {
		return errReply("mailSend", "insufficient_cash"), nil
	}
	// Đủ hết mới trừ thật.
	if qty > 0 {
		removeItem(acc, msg.ItemID, qty)
	}
	acc.Cash -= cash
	m := mailItem{
		ID: randID("m"), From: acc.Name,
		Subject: truncateRunes(strings.TrimSpace(msg.Subject), 80),
		Body:    truncateRunes(strings.TrimSpace(msg.Body), 500),
		ItemID:  msg.ItemID, Qty: qty, Cash: cash, TS: now.Unix(),
	}
	target.Mail = append(target.Mail, m)
	push := outMsg{to: h.playersOfLocked(target), payload: eventMsg(
		map[string]any{"event": "mail", "from": acc.Name, "subject": m.Subject, "id": m.ID})}
	return okReply("mailSend", map[string]any{"id": m.ID, "cash": acc.Cash}), []outMsg{push}
}

func (h *hub) socialMailClaim(p *player, msg clientMsg) map[string]any {
	acc := p.account
	for i := range acc.Mail {
		if acc.Mail[i].ID != msg.ID {
			continue
		}
		if acc.Mail[i].Claimed {
			return errReply("mailClaim", "already_claimed")
		}
		acc.Mail[i].Claimed = true
		if acc.Mail[i].Qty > 0 && acc.Mail[i].ItemID != "" {
			addItem(acc, acc.Mail[i].ItemID, acc.Mail[i].Qty)
		}
		acc.Cash += acc.Mail[i].Cash
		return okReply("mailClaim", map[string]any{
			"itemId": acc.Mail[i].ItemID, "qty": acc.Mail[i].Qty,
			"cash": acc.Cash, "inventory": acc.json().Inventory})
	}
	return errReply("mailClaim", "not_found")
}

func (h *hub) socialMailDelete(p *player, msg clientMsg) map[string]any {
	acc := p.account
	for i := range acc.Mail {
		if acc.Mail[i].ID == msg.ID {
			acc.Mail = append(acc.Mail[:i], acc.Mail[i+1:]...)
			return okReply("mailDelete", nil)
		}
	}
	return errReply("mailDelete", "not_found")
}

// ---------- Chợ ký gửi ----------

func listingJSON(l *listing) map[string]any {
	return map[string]any{"id": l.ID, "seller": l.Seller, "itemId": l.ItemID,
		"qty": l.Qty, "price": l.Price}
}

func (h *hub) socialMarketList() map[string]any {
	listings := []map[string]any{}
	for _, l := range h.listings {
		listings = append(listings, listingJSON(l))
	}
	return okReply("marketList", map[string]any{"listings": listings})
}

func (h *hub) socialMarketSell(p *player, msg clientMsg, now time.Time) map[string]any {
	acc := p.account
	if _, known := catalog[msg.ItemID]; !known {
		return errReply("marketSell", "unknown_item")
	}
	qty := msg.Qty
	if qty < 1 {
		qty = 1
	}
	if qty > 50 {
		qty = 50
	}
	price := int64(math.Round(clamp(msg.Price, 1000, 5000000)))
	if !removeItem(acc, msg.ItemID, qty) {
		return errReply("marketSell", "insufficient_inventory")
	}
	l := &listing{ID: randID("l"), Seller: acc.Name,
		SellerKey: h.accountKeyLocked(acc), ItemID: msg.ItemID,
		Qty: qty, Price: price, CreatedAt: now.Unix()}
	h.listings = append(h.listings, l)
	return okReply("marketSell", map[string]any{"listing": listingJSON(l)})
}

func (h *hub) findListing(id string) (*listing, int) {
	for i, l := range h.listings {
		if l.ID == id {
			return l, i
		}
	}
	return nil, -1
}

func (h *hub) socialMarketBuy(p *player, msg clientMsg) (map[string]any, []outMsg) {
	acc := p.account
	// txId chống trùng (dùng chung lịch sử tx của account).
	if msg.TxID != "" {
		for _, id := range acc.TxIDs {
			if id == msg.TxID {
				return errReply("marketBuy", "duplicate"), nil
			}
		}
		acc.TxIDs = append(acc.TxIDs, msg.TxID)
		if len(acc.TxIDs) > txIDHistoryMax {
			acc.TxIDs = acc.TxIDs[len(acc.TxIDs)-txIDHistoryMax:]
		}
	}
	l, idx := h.findListing(msg.ListingID)
	if l == nil {
		return errReply("marketBuy", "not_found"), nil
	}
	seller := h.accounts[l.SellerKey]
	if seller == nil {
		seller, _ = h.accountByNameLocked(l.Seller)
	}
	if seller == acc {
		return errReply("marketBuy", "own_listing"), nil
	}
	if acc.Cash < l.Price {
		return errReply("marketBuy", "insufficient_cash"), nil
	}
	acc.Cash -= l.Price
	addItem(acc, l.ItemID, l.Qty)
	sellerGain := l.Price * (100 - marketFeePct) / 100
	var pushes []outMsg
	if seller != nil {
		seller.Cash += sellerGain
		pushes = append(pushes, outMsg{to: h.playersOfLocked(seller), payload: eventMsg(
			map[string]any{"event": "marketSold", "from": acc.Name, "itemId": l.ItemID,
				"qty": l.Qty, "price": l.Price, "received": sellerGain})})
	}
	h.listings = append(h.listings[:idx], h.listings[idx+1:]...)
	return okReply("marketBuy", map[string]any{
		"itemId": l.ItemID, "qty": l.Qty, "price": l.Price, "cash": acc.Cash,
		"inventory": acc.json().Inventory}), pushes
}

func (h *hub) socialMarketCancel(p *player, msg clientMsg) map[string]any {
	l, idx := h.findListing(msg.ListingID)
	if l == nil {
		return errReply("marketCancel", "not_found")
	}
	seller := h.accounts[l.SellerKey]
	if seller == nil {
		seller, _ = h.accountByNameLocked(l.Seller)
	}
	if seller != p.account {
		return errReply("marketCancel", "not_seller")
	}
	addItem(p.account, l.ItemID, l.Qty)
	h.listings = append(h.listings[:idx], h.listings[idx+1:]...)
	return okReply("marketCancel", map[string]any{"itemId": l.ItemID, "qty": l.Qty})
}

// ---------- Oẳn tù tì ----------

// rpsOutcome: 1 a thắng, 0 hòa, -1 a thua. 0 kéo, 1 búa, 2 bao.
func rpsOutcome(a, b int) int {
	if a == b {
		return 0
	}
	if (a == 0 && b == 2) || (a == 1 && b == 0) || (a == 2 && b == 1) {
		return 1
	}
	return -1
}

func (h *hub) socialRPS(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	acc := p.account
	target := h.targetAccount(msg)
	if target == nil {
		return errReply("rpsPlay", "not_found"), nil
	}
	if target == acc {
		return errReply("rpsPlay", "self"), nil
	}
	if msg.Choice < 0 || msg.Choice > 2 {
		return errReply("rpsPlay", "invalid_choice"), nil
	}
	bet := int64(math.Round(clamp(msg.Bet, 0, 100000)))
	if acc.Cash < bet {
		return errReply("rpsPlay", "insufficient_cash"), nil
	}
	// Đối thủ đã thách mình trước trong 30s -> phân xử ngay.
	if pend := h.rpsPending[target]; pend != nil && pend.to == acc &&
		now.Sub(pend.at) <= rpsWindow {
		delete(h.rpsPending, target)
		delete(h.rpsPending, acc)
		effBet := bet
		if pend.bet < effBet {
			effBet = pend.bet
		}
		myResult := rpsOutcome(msg.Choice, pend.choice)
		transfer := int64(0)
		if myResult == 1 {
			transfer = effBet
			if target.Cash < transfer {
				transfer = target.Cash
			}
			target.Cash -= transfer
			acc.Cash += transfer
			acc.RpsWins++
		} else if myResult == -1 {
			transfer = effBet
			if acc.Cash < transfer {
				transfer = acc.Cash
			}
			acc.Cash -= transfer
			target.Cash += transfer
			target.RpsWins++
		}
		push := outMsg{to: h.playersOfLocked(target), payload: eventMsg(
			map[string]any{"event": "rpsResult", "opponent": acc.Name,
				"myChoice": pend.choice, "oppChoice": msg.Choice,
				"result": -myResult, "bet": effBet, "transfer": transfer})}
		// Người vừa gửi cũng nhận event (ngoài socialResult).
		selfPush := outMsg{to: []*player{p}, payload: eventMsg(
			map[string]any{"event": "rpsResult", "opponent": target.Name,
				"myChoice": msg.Choice, "oppChoice": pend.choice,
				"result": myResult, "bet": effBet, "transfer": transfer})}
		return okReply("rpsPlay", map[string]any{"resolved": true,
				"opponent": target.Name, "myChoice": msg.Choice,
				"oppChoice": pend.choice, "result": myResult,
				"bet": effBet, "transfer": transfer, "cash": acc.Cash}),
			[]outMsg{push, selfPush}
	}
	h.rpsPending[acc] = &rpsChallenge{from: acc, to: target, fromName: acc.Name,
		choice: msg.Choice, bet: bet, at: now}
	push := outMsg{to: h.playersOfLocked(target), payload: eventMsg(
		map[string]any{"event": "rpsChallenge", "from": acc.Name, "bet": bet})}
	reply := okReply("rpsWaiting", map[string]any{"forAction": "rpsPlay",
		"waiting": true, "opponent": target.Name, "bet": bet})
	return reply, []outMsg{push}
}

// ---------- Bụi Đời Chợ Cá ----------

// simulateBattle mô phỏng lượt; trả (aWin, bWin, log). a đánh trước
// nếu intelligence >= b. dmg = damage*(0.85..1.15) − defense*0.55,
// tối thiểu 1; né theo chênh beauty; chí mạng theo intelligence.
func simulateBattle(rng *mrand.Rand, aName string, a battleStats, bName string, b battleStats) (bool, bool, []string) {
	hpA, hpB := a.Health, b.Health
	log := []string{fmt.Sprintf("%s (HP %.0f) đấu %s (HP %.0f)", aName, hpA, bName, hpB)}
	turn := 0 // 0 = a đánh, 1 = b đánh
	if b.Intelligence > a.Intelligence {
		turn = 1
	}
	strike := func(atkName string, atk battleStats, defName string, def battleStats, defHP *float64) {
		dodge := clamp(0.05+(def.Beauty-atk.Beauty)*0.002, 0, 0.35)
		if rng.Float64() < dodge {
			log = append(log, fmt.Sprintf("%s né đòn của %s!", defName, atkName))
			return
		}
		dmg := atk.Damage*(0.85+rng.Float64()*0.3) - def.Defense*0.55
		if dmg < 1 {
			dmg = 1
		}
		crit := rng.Float64() < math.Min(0.3, atk.Intelligence*0.001)
		if crit {
			dmg *= 1.5
		}
		*defHP -= dmg
		note := ""
		if crit {
			note = " (chí mạng!)"
		}
		log = append(log, fmt.Sprintf("%s đánh %s mất %.0f HP%s, còn %.0f",
			atkName, defName, dmg, note, math.Max(0, *defHP)))
	}
	for i := 0; i < 30 && hpA > 0 && hpB > 0; i++ {
		if turn == 0 {
			strike(aName, a, bName, b, &hpB)
		} else {
			strike(bName, b, aName, a, &hpA)
		}
		turn = 1 - turn
	}
	if hpB <= 0 {
		log = append(log, aName+" thắng!")
		return true, false, log
	}
	if hpA <= 0 {
		log = append(log, bName+" thắng!")
		return false, true, log
	}
	// Hết 30 lượt: so tỉ lệ HP còn lại.
	fracA, fracB := hpA/a.Health, hpB/b.Health
	if fracA > fracB {
		log = append(log, aName+" thắng điểm HP!")
		return true, false, log
	}
	if fracB > fracA {
		log = append(log, bName+" thắng điểm HP!")
		return false, true, log
	}
	log = append(log, "Hòa!")
	return false, false, log
}

func (h *hub) socialBattle(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	acc := p.account
	target := h.targetAccount(msg)
	if target == nil {
		return errReply("battleReady", "not_found"), nil
	}
	if target == acc {
		return errReply("battleReady", "self"), nil
	}
	stats := battleStats{Health: 100}
	if msg.Stats != nil {
		stats = *msg.Stats
	}
	stats = stats.clamped()

	if pend := h.battlePending[target]; pend != nil && pend.to == acc &&
		now.Sub(pend.at) <= battleWindow {
		delete(h.battlePending, target)
		delete(h.battlePending, acc)
		// pend.from là người thách trước (a), mình là b.
		aWin, bWin, log := simulateBattle(h.rng, target.Name, pend.stats, acc.Name, stats)
		rewardA, rewardB := int64(0), int64(0)
		if aWin {
			target.BattleWins++
			target.Cash += battleReward
			target.Reputation += 5
			rewardA = battleReward
		}
		if bWin {
			acc.BattleWins++
			acc.Cash += battleReward
			acc.Reputation += 5
			rewardB = battleReward
		}
		if aWin {
			addAccountXP(target, 15)
			addAccountXP(acc, 5)
		} else if bWin {
			addAccountXP(acc, 15)
			addAccountXP(target, 5)
		}
		push := outMsg{to: h.playersOfLocked(target), payload: eventMsg(
			map[string]any{"event": "battleResult", "opponent": acc.Name,
				"win": aWin, "log": log, "reward": rewardA})}
		selfPush := outMsg{to: []*player{p}, payload: eventMsg(
			map[string]any{"event": "battleResult", "opponent": target.Name,
				"win": bWin, "log": log, "reward": rewardB})}
		return okReply("battleReady", map[string]any{"resolved": true,
			"opponent": target.Name, "win": bWin, "log": log,
			"reward": rewardB, "cash": acc.Cash}), []outMsg{push, selfPush}
	}
	h.battlePending[acc] = &battleChallenge{from: acc, to: target,
		fromName: acc.Name, stats: stats, at: now}
	push := outMsg{to: h.playersOfLocked(target), payload: eventMsg(
		map[string]any{"event": "battleChallenge", "from": acc.Name})}
	reply := okReply("battleWaiting", map[string]any{"forAction": "battleReady",
		"waiting": true, "opponent": target.Name})
	return reply, []outMsg{push}
}

// ---------- Hồ sơ / đánh giá / chọc / feed / xếp hạng ----------

func (h *hub) socialProfileSet(p *player, msg clientMsg) map[string]any {
	acc := p.account
	acc.Title = truncateRunes(strings.TrimSpace(msg.Title), 32)
	acc.Status = truncateRunes(strings.TrimSpace(msg.Status), 80)
	acc.Frame = truncateRunes(strings.TrimSpace(msg.Frame), 32)
	return okReply("profileSet", map[string]any{
		"title": acc.Title, "status": acc.Status, "frame": acc.Frame})
}

func (h *hub) socialRate(p *player, msg clientMsg) (map[string]any, []outMsg) {
	target := h.targetAccount(msg)
	if target == nil {
		return errReply("rate", "not_found"), nil
	}
	if target == p.account {
		return errReply("rate", "self"), nil
	}
	stars := msg.Stars
	if stars < 1 {
		stars = 1
	}
	if stars > 5 {
		stars = 5
	}
	comment := filterSensitive(truncateRunes(strings.TrimSpace(msg.Comment), 200))
	target.RatingsReceived = append(target.RatingsReceived,
		rating{From: p.account.Name, Stars: stars, Comment: comment})
	if len(target.RatingsReceived) > 100 {
		target.RatingsReceived = target.RatingsReceived[len(target.RatingsReceived)-100:]
	}
	push := outMsg{to: h.playersOfLocked(target), payload: eventMsg(
		map[string]any{"event": "rating", "from": p.account.Name,
			"stars": stars, "comment": comment})}
	return okReply("rate", map[string]any{"stars": stars}), []outMsg{push}
}

func (h *hub) socialTease(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	target := h.targetAccount(msg)
	if target == nil {
		return errReply("tease", "not_found"), nil
	}
	key := p.account.Name + "\x00" + target.Name
	if last, ok := h.teaseAt[key]; ok && now.Sub(last) < teaseCooldown {
		return errReply("tease", "cooldown"), nil
	}
	h.teaseAt[key] = now
	recipients := h.playersOfLocked(target)
	push := outMsg{to: recipients, payload: eventMsg(
		map[string]any{"event": "tease", "from": p.account.Name})}
	return okReply("tease", map[string]any{"delivered": len(recipients) > 0}), []outMsg{push}
}

func (h *hub) feedListLocked() []feedEntry {
	out := make([]feedEntry, len(h.feed))
	copy(out, h.feed)
	return out
}

func (h *hub) socialFeedPost(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	text := filterSensitive(sanitizeChat(msg.Text))
	if text == "" {
		return errReply("feedPost", "empty"), nil
	}
	if !allowRate(&p.feedAt, now, 3, time.Minute) {
		return errReply("feedPost", "rate_limit"), nil
	}
	entry := feedEntry{From: p.account.Name, Text: text, TS: now.Unix()}
	h.feed = append(h.feed, entry)
	if len(h.feed) > feedMax {
		h.feed = h.feed[len(h.feed)-feedMax:]
	}
	var recipients []*player
	for _, pl := range h.players {
		if pl.hello {
			recipients = append(recipients, pl)
		}
	}
	push := outMsg{to: recipients, payload: eventMsg(
		map[string]any{"event": "feed", "from": entry.From, "text": entry.Text})}
	return okReply("feedPost", nil), []outMsg{push}
}

func (h *hub) socialRankings() map[string]any {
	// Trùng tên chỉ tính account đăng ký đầu tiên.
	accs := make([]*account, 0, len(h.accounts))
	for _, acc := range h.accounts {
		accs = append(accs, acc)
	}
	sort.Slice(accs, func(i, j int) bool { return accs[i].NameSeq < accs[j].NameSeq })
	seen := make(map[string]bool)
	uniq := accs[:0]
	for _, acc := range accs {
		if !seen[acc.Name] {
			seen[acc.Name] = true
			uniq = append(uniq, acc)
		}
	}
	top := func(value func(*account) int64) []map[string]any {
		sorted := append([]*account{}, uniq...)
		sort.Slice(sorted, func(i, j int) bool {
			if value(sorted[i]) != value(sorted[j]) {
				return value(sorted[i]) > value(sorted[j])
			}
			return sorted[i].Name < sorted[j].Name
		})
		out := []map[string]any{}
		for i, acc := range sorted {
			if i >= 10 {
				break
			}
			out = append(out, map[string]any{"name": acc.Name, "value": value(acc),
				"level": clampLevel(acc.Level), "titleId": equippedTitleID(acc)})
		}
		return out
	}
	guildRows := []map[string]any{}
	for _, g := range h.guilds {
		guildRows = append(guildRows, map[string]any{"name": g.Name, "value": g.Fund})
	}
	sort.Slice(guildRows, func(i, j int) bool {
		return guildRows[i]["value"].(int64) > guildRows[j]["value"].(int64)
	})
	if len(guildRows) > 10 {
		guildRows = guildRows[:10]
	}
	coupleRows := []map[string]any{}
	paired := make(map[string]bool)
	for _, acc := range uniq {
		if acc.Couple == "" || paired[acc.Name] {
			continue
		}
		paired[acc.Name], paired[acc.Couple] = true, true
		coupleRows = append(coupleRows, map[string]any{
			"name": acc.Name + " & " + acc.Couple, "value": int64(acc.Affection)})
	}
	sort.Slice(coupleRows, func(i, j int) bool {
		return coupleRows[i]["value"].(int64) > coupleRows[j]["value"].(int64)
	})
	if len(coupleRows) > 10 {
		coupleRows = coupleRows[:10]
	}
	return okReply("rankings", map[string]any{
		"level":      top(func(a *account) int64 { return int64(clampLevel(a.Level)) }),
		"rich":       top(func(a *account) int64 { return a.Cash }),
		"reputation": top(func(a *account) int64 { return a.Reputation }),
		"battle":     top(func(a *account) int64 { return int64(a.BattleWins) }),
		"battleKOs":  top(func(a *account) int64 { return int64(a.BattleKOs) }),
		"guilds":     guildRows,
		"couples":    coupleRows,
	})
}

// ---------- Đánh nhau đường phố (mapgame/battle.html) ----------
//
// Khác Bụi Đời (battleReady, khóa theo account + mô phỏng lượt): street
// battle khóa theo SESSION của tab (player.id) nên 2 tab cùng máy/cùng
// token vẫn đánh nhau được; server giữ HP/cooldown/tầm đánh và phân xử
// KO + thưởng đúng 1 lần. Client chỉ hiển thị HP server trả.
//
// Giao thức (type="social"):
//   streetChallenge {targetSession, accept, stats} — thách hoặc chấp nhận.
//     Cả 2 cùng thách nhau cũng vào trận. accept=true khi đã nhận event
//     streetChallenge từ đối thủ. Reply action streetWaiting khi đang chờ,
//     streetStarted khi vào trận; push event streetChallenge/streetStarted.
//   streetHit {move:"punch"|"kick"|"special"} — ra đòn, server validate
//     tầm theo vị trí move gần nhất + cooldown chiêu + thể lực.
//   streetGuard {move:"guard"|"dodge"} — đỡ (giảm 70% trong 0.7s) hoặc
//     né (miễn sát thương trong 0.35s), có cooldown + thể lực.
//   streetLeave {} — rời trận (đang đấu = thua, đối thủ thắng).
// Push event streetState cho cả 2 sau mỗi đòn/đỡ/KO:
//   {event:"streetState", matchId, phase:"fighting"|"finished",
//    you:{id,name,hp,maxHp,stamina,combo}, foe:{...},
//    last:{by,move,dmg,blocked,dodged,miss,ko}, winnerId, reward, reason}

const (
	streetChallengeWindow = 180 * time.Second
	streetRewardCash      = 30000
	streetRewardRep       = 3
	streetMaxStamina      = 100.0
	streetStaminaRegen    = 14.0 // điểm/giây
	streetGuardWindow     = 1000 * time.Millisecond
	streetDodgeWindow     = 450 * time.Millisecond
)

type streetMoveDef struct {
	mul      float64 // hệ số sát thương nhân Damage
	rangeM   float64 // tầm đánh (mét, theo vị trí server biết)
	cooldown time.Duration
	stamina  float64
}

var streetMoves = map[string]streetMoveDef{
	"punch":   {mul: 1.0, rangeM: 1.9, cooldown: 450 * time.Millisecond, stamina: 6},
	"kick":    {mul: 1.45, rangeM: 2.2, cooldown: 800 * time.Millisecond, stamina: 12},
	"special": {mul: 2.3, rangeM: 2.6, cooldown: 3500 * time.Millisecond, stamina: 30},
}

var streetGuardMoves = map[string]struct {
	window   time.Duration
	cooldown time.Duration
	stamina  float64
}{
	"guard": {window: streetGuardWindow, cooldown: 900 * time.Millisecond, stamina: 8},
	"dodge": {window: streetDodgeWindow, cooldown: 1400 * time.Millisecond, stamina: 14},
}

type streetChallenge struct {
	from, to *player
	stats    battleStats
	at       time.Time
}

type streetFighter struct {
	p           *player
	stats       battleStats
	hp, maxHp   float64
	stamina     float64
	combo       int
	guardUntil  time.Time
	dodgeUntil  time.Time
	lastMoveAt  map[string]time.Time
	lastGuardAt map[string]time.Time
}

type streetMatch struct {
	id       string
	a, b     *streetFighter
	finished bool
	winner   *streetFighter
	rewarded bool
	started  time.Time
	lastTick time.Time
}

func (m *streetMatch) foeOf(f *streetFighter) *streetFighter {
	if f == m.a {
		return m.b
	}
	return m.a
}

func (m *streetMatch) fighterOf(p *player) *streetFighter {
	if m.a.p == p {
		return m.a
	}
	if m.b.p == p {
		return m.b
	}
	return nil
}

func streetStatsOf(msg clientMsg) battleStats {
	stats := battleStats{Damage: 8, Defense: 5, Health: 60}
	if msg.Stats != nil {
		stats = *msg.Stats
	}
	return stats.clamped()
}

func (h *hub) streetMapsLocked() {
	if h.streetPending == nil {
		h.streetPending = make(map[string]*streetChallenge)
	}
	if h.streetMatches == nil {
		h.streetMatches = make(map[string]*streetMatch)
	}
}

// streetStateFor dựng payload streetState theo góc nhìn 1 phía.
func streetStateFor(m *streetMatch, me *streetFighter, last map[string]any, reason string) map[string]any {
	foe := m.foeOf(me)
	side := func(f *streetFighter) map[string]any {
		return map[string]any{
			"id": f.p.id, "name": f.p.name,
			"hp": math.Max(0, math.Round(f.hp*10)/10), "maxHp": f.maxHp,
			"stamina": math.Round(f.stamina), "combo": f.combo,
			"level": clampLevel(f.p.account.Level), "titleId": equippedTitleID(f.p.account),
		}
	}
	phase := "fighting"
	winnerID := ""
	reward := int64(0)
	if m.finished {
		phase = "finished"
		if m.winner != nil {
			winnerID = m.winner.p.id
			if m.winner == me {
				reward = streetRewardCash
			}
		}
	}
	out := map[string]any{
		"event": "streetState", "matchId": m.id, "phase": phase,
		"you": side(me), "foe": side(foe),
		"winnerId": winnerID, "reward": reward, "reason": reason,
		// Số dư chuẩn sau thưởng (2 tab cùng account cùng đọc 1 số).
		"cash": me.p.account.Cash, "reputation": me.p.account.Reputation,
		"battleWins": me.p.account.BattleWins,
	}
	if last != nil {
		out["last"] = last
	}
	return out
}

func streetPushes(m *streetMatch, last map[string]any, reason string) []outMsg {
	return []outMsg{
		{to: []*player{m.a.p}, payload: eventMsg(streetStateFor(m, m.a, last, reason))},
		{to: []*player{m.b.p}, payload: eventMsg(streetStateFor(m, m.b, last, reason))},
	}
}

// finishStreetLocked kết thúc trận + thưởng đúng 1 lần cho người thắng.
func (h *hub) finishStreetLocked(m *streetMatch, winner *streetFighter, reason string) []outMsg {
	if m.finished {
		return nil
	}
	m.finished = true
	m.winner = winner
	if winner != nil && !m.rewarded {
		m.rewarded = true
		winner.p.account.Cash += streetRewardCash
		winner.p.account.Reputation += streetRewardRep
		winner.p.account.BattleWins++
		addAccountXP(winner.p.account, 20)
		loser := m.a
		if loser == winner {
			loser = m.b
		}
		if loser != nil && loser.p.account != winner.p.account {
			addAccountXP(loser.p.account, 6)
		}
		h.markDirtyLocked()
	}
	delete(h.streetMatches, m.a.p.id)
	delete(h.streetMatches, m.b.p.id)
	return streetPushes(m, map[string]any{"ko": true, "by": winnerIDOf(winner)}, reason)
}

func winnerIDOf(f *streetFighter) string {
	if f == nil {
		return ""
	}
	return f.p.id
}

// streetDisconnectLocked: ngắt kết nối/rời trận giữa chừng -> đối thủ thắng.
func (h *hub) streetDisconnectLocked(p *player, now time.Time) []outMsg {
	h.streetMapsLocked()
	delete(h.streetPending, p.id)
	for id, ch := range h.streetPending {
		if ch.to == p {
			delete(h.streetPending, id)
		}
	}
	m := h.streetMatches[p.id]
	if m == nil || m.finished {
		return nil
	}
	me := m.fighterOf(p)
	if me == nil {
		return nil
	}
	return h.finishStreetLocked(m, m.foeOf(me), "disconnect")
}

func (h *hub) socialStreetChallenge(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	h.streetMapsLocked()
	targetID := strings.TrimSpace(msg.TargetSession)
	if targetID == "" || targetID == p.id {
		return errReply("streetChallenge", "invalid_target"), nil
	}
	target := h.players[targetID]
	if target == nil || !target.hello {
		return errReply("streetChallenge", "not_found"), nil
	}
	if h.streetMatches[p.id] != nil {
		return errReply("streetChallenge", "already_fighting"), nil
	}
	h.arenaMapsLocked()
	if h.arenaByPlayer[p.id] != nil {
		return errReply("streetChallenge", "in_arena"), nil
	}
	if h.streetMatches[target.id] != nil {
		return errReply("streetChallenge", "target_busy"), nil
	}
	stats := streetStatsOf(msg)
	// Đối thủ đã thách mình trước (hoặc mình bấm Chấp nhận): vào trận ngay.
	if pend := h.streetPending[target.id]; pend != nil && pend.to == p &&
		now.Sub(pend.at) <= streetChallengeWindow {
		delete(h.streetPending, target.id)
		delete(h.streetPending, p.id)
		h.streetSeq++
		mk := func(pl *player, st battleStats) *streetFighter {
			return &streetFighter{p: pl, stats: st, hp: st.Health, maxHp: st.Health,
				stamina:    streetMaxStamina,
				lastMoveAt: make(map[string]time.Time), lastGuardAt: make(map[string]time.Time)}
		}
		m := &streetMatch{id: fmt.Sprintf("street-%d", h.streetSeq),
			a: mk(target, pend.stats), b: mk(p, stats),
			started: now, lastTick: now}
		h.streetMatches[m.a.p.id] = m
		h.streetMatches[m.b.p.id] = m
		started := func(me, foe *streetFighter) map[string]any {
			st := streetStateFor(m, me, nil, "")
			st["event"] = "streetStarted"
			st["opponentId"] = foe.p.id
			st["opponentName"] = foe.p.name
			return st
		}
		pushes := []outMsg{
			{to: []*player{m.a.p}, payload: eventMsg(started(m.a, m.b))},
			{to: []*player{m.b.p}, payload: eventMsg(started(m.b, m.a))},
		}
		reply := okReply("streetStarted", map[string]any{
			"started": true, "matchId": m.id,
			"opponentId": target.id, "opponentName": target.name,
			"state": streetStateFor(m, m.b, nil, ""),
		})
		return reply, pushes
	}
	if msg.Accept {
		return errReply("streetChallenge", "no_challenge"), nil
	}
	h.streetPending[p.id] = &streetChallenge{from: p, to: target, stats: stats, at: now}
	push := outMsg{to: []*player{target}, payload: eventMsg(map[string]any{
		"event": "streetChallenge", "fromId": p.id, "from": p.name,
	})}
	reply := okReply("streetWaiting", map[string]any{
		"waiting": true, "opponentId": target.id, "opponentName": target.name,
	})
	return reply, []outMsg{push}
}

func (h *hub) streetRegenLocked(m *streetMatch, now time.Time) {
	dt := now.Sub(m.lastTick).Seconds()
	if dt < 0 {
		dt = 0
	}
	if dt > 2 {
		dt = 2
	}
	m.lastTick = now
	for _, f := range []*streetFighter{m.a, m.b} {
		f.stamina = clamp(f.stamina+streetStaminaRegen*dt, 0, streetMaxStamina)
	}
}

func (h *hub) socialStreetHit(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	h.streetMapsLocked()
	m := h.streetMatches[p.id]
	if m == nil || m.finished {
		return errReply("streetHit", "no_match"), nil
	}
	me := m.fighterOf(p)
	if me == nil {
		return errReply("streetHit", "no_match"), nil
	}
	def, known := streetMoves[msg.Move]
	if !known {
		return errReply("streetHit", "unknown_move"), nil
	}
	h.streetRegenLocked(m, now)
	if last, ok := me.lastMoveAt[msg.Move]; ok && now.Sub(last) < def.cooldown {
		return errReply("streetHit", "cooldown"), nil
	}
	if me.stamina < def.stamina {
		return errReply("streetHit", "stamina"), nil
	}
	foe := m.foeOf(me)
	// Tầm đánh theo vị trí server biết (move gần nhất của 2 phía).
	dist := math.Hypot(me.p.x-foe.p.x, me.p.z-foe.p.z)
	me.lastMoveAt[msg.Move] = now
	me.stamina -= def.stamina
	last := map[string]any{"by": p.id, "move": msg.Move, "dmg": 0.0,
		"blocked": false, "dodged": false, "miss": false, "ko": false}
	if dist > def.rangeM {
		last["miss"] = true
		me.combo = 0
		reply := okReply("streetHit", map[string]any{"hit": false, "miss": true,
			"dist": math.Round(dist*100) / 100, "state": streetStateFor(m, me, last, "")})
		return reply, streetPushes(m, last, "")
	}
	if now.Before(foe.dodgeUntil) {
		last["dodged"] = true
		me.combo = 0
		reply := okReply("streetHit", map[string]any{"hit": false, "dodged": true,
			"state": streetStateFor(m, me, last, "")})
		return reply, streetPushes(m, last, "")
	}
	// Sát thương = max(1, Damage*hệ số − Defense*0.55), trần 60/đòn.
	dmg := me.stats.Damage*def.mul - foe.stats.Defense*0.55
	if dmg < 1 {
		dmg = 1
	}
	if dmg > 60 {
		dmg = 60
	}
	if now.Before(foe.guardUntil) {
		dmg *= 0.3 // đỡ giảm 70%
		if dmg < 1 {
			dmg = 1
		}
		last["blocked"] = true
	}
	dmg = math.Round(dmg*10) / 10
	foe.hp -= dmg
	me.combo++
	last["dmg"] = dmg
	if foe.hp <= 0 {
		foe.hp = 0
		last["ko"] = true
		pushes := h.finishStreetLocked(m, me, "ko")
		reply := okReply("streetHit", map[string]any{"hit": true, "dmg": dmg, "ko": true,
			"state": streetStateFor(m, me, last, "ko")})
		return reply, pushes
	}
	reply := okReply("streetHit", map[string]any{"hit": true, "dmg": dmg,
		"blocked": last["blocked"], "state": streetStateFor(m, me, last, "")})
	return reply, streetPushes(m, last, "")
}

func (h *hub) socialStreetGuard(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	h.streetMapsLocked()
	m := h.streetMatches[p.id]
	if m == nil || m.finished {
		return errReply("streetGuard", "no_match"), nil
	}
	me := m.fighterOf(p)
	if me == nil {
		return errReply("streetGuard", "no_match"), nil
	}
	def, known := streetGuardMoves[msg.Move]
	if !known {
		return errReply("streetGuard", "unknown_move"), nil
	}
	h.streetRegenLocked(m, now)
	if last, ok := me.lastGuardAt[msg.Move]; ok && now.Sub(last) < def.cooldown {
		return errReply("streetGuard", "cooldown"), nil
	}
	if me.stamina < def.stamina {
		return errReply("streetGuard", "stamina"), nil
	}
	me.lastGuardAt[msg.Move] = now
	me.stamina -= def.stamina
	if msg.Move == "guard" {
		me.guardUntil = now.Add(def.window)
	} else {
		me.dodgeUntil = now.Add(def.window)
	}
	last := map[string]any{"by": p.id, "move": msg.Move, "dmg": 0.0,
		"blocked": false, "dodged": false, "miss": false, "ko": false}
	reply := okReply("streetGuard", map[string]any{"move": msg.Move,
		"state": streetStateFor(m, me, last, "")})
	return reply, streetPushes(m, last, "")
}

func (h *hub) socialStreetLeave(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	h.streetMapsLocked()
	delete(h.streetPending, p.id)
	m := h.streetMatches[p.id]
	if m == nil || m.finished {
		return okReply("streetLeave", map[string]any{"left": true}), nil
	}
	me := m.fighterOf(p)
	if me == nil {
		return okReply("streetLeave", map[string]any{"left": true}), nil
	}
	pushes := h.finishStreetLocked(m, m.foeOf(me), "leave")
	return okReply("streetLeave", map[string]any{"left": true, "forfeit": true}), pushes
}
