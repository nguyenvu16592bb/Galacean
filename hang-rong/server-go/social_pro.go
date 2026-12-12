package main

// Social System Pro (file MỚI, module nạp chung server Go — cùng tiến
// trình/port 8084/WS/tài khoản/save với game; KHÔNG server riêng).
//
// Nền sẵn có (social.go, KHÔNG sửa): bạn bè/chặn/báo cáo, guild cơ bản,
// couple, chat kênh, thư+quà, chợ ký gửi, feed, xếp hạng, đánh giá.
// Module này MỞ RỘNG trên cùng Player ID (tên account — khóa xã hội hiện
// hành của social.go) + cùng account (tiền/kho/cấp/danh hiệu), lưu bền
// riêng file SOCIAL_DATA_FILE (mặc định ./hangrong-social.json) để không
// đổi schema save cũ. Schema PostgreSQL 32 bảng: docs/social/schema.sql
// (giao dạng .sql, hiện chạy snapshot JSON — không tuyên bố Postgres).
//
// ĐIỂM NỐI CẦN PHÊ DUYỆT (file cũ, chưa sửa — xem docs/social/INTEGRATION.md):
//  1. main.go mux: mux.HandleFunc("/social/", h.handleSocialProHTTP)
//  2. social.go dispatch: action tiền tố "soc" -> h.socialProLocked
//     (+ readOnly cho socProfile/socPresence/socChatList/socNotifyList)
//  3. (tùy chọn) disconnect: h.socialProDisconnectLocked(p)
// Chưa nối 3 điểm trên thì REST /social/* trả 404 và action soc* trả
// unknown_action — client social.html báo rõ trạng thái đó, không giả lập.

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ---------- Dữ liệu bền Social Pro ----------

type socProfile struct {
	Bio       string `json:"bio"`
	Presence  string `json:"presence"` // online|away|busy|dnd|invisible
	Privacy   string `json:"privacy"`  // public|friends|private
	ShowCash  bool   `json:"showCash"`
	VisitPerm string `json:"visitPerm"` // everyone|friends|guild|nobody
	UpdatedAt int64  `json:"updatedAt"`
}

type socFriendMeta struct {
	Category string `json:"category"` // close|trade|guild|other
	Note     string `json:"note"`
}

type socNotify struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"`
	Text   string `json:"text"`
	From   string `json:"from"`
	TS     int64  `json:"ts"`
	Read   bool   `json:"read"`
	RefID  string `json:"refId,omitempty"`
}

type socChatMsg struct {
	ID        string   `json:"id"`
	Channel   string   `json:"channel"` // world|area|guild|party|group|dm|trade|help|event|system|couple
	From      string   `json:"from"`
	To        string   `json:"to,omitempty"` // dm/party/group/guild key
	Text      string   `json:"text"`
	Sticker   string   `json:"sticker,omitempty"`
	ReplyTo   string   `json:"replyTo,omitempty"`
	Mentions  []string `json:"mentions,omitempty"`
	TS        int64    `json:"ts"`
	Recalled  bool     `json:"recalled,omitempty"`
	ReadBy    []string `json:"readBy,omitempty"`
	Level     int      `json:"level"`
	TitleID   string   `json:"titleId"`
}

type socGroup struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Owner   string   `json:"owner"`
	Members []string `json:"members"`
	Created int64    `json:"created"`
}

type socParty struct {
	ID      string   `json:"id"`
	Leader  string   `json:"leader"`
	Members []string `json:"members"`
	Invites []string `json:"invites"`
}

type socVisit struct {
	ID     string `json:"id"`
	From   string `json:"from"`
	To     string `json:"to"`
	Place  string `json:"place"` // home|stall|cafe|garden|guild
	Status string `json:"status"` // pending|accepted|declined
	TS     int64  `json:"ts"`
}

type socDuoEmote struct {
	ID     string `json:"id"`
	From   string `json:"from"`
	To     string `json:"to"`
	Emote  string `json:"emote"`
	Status string `json:"status"`
	TS     int64  `json:"ts"`
}

type socEvent struct {
	ID       string   `json:"id"`
	Title    string   `json:"title"`
	Place    string   `json:"place"`
	Host     string   `json:"host"`
	StartsAt int64    `json:"startsAt"`
	Joined   []string `json:"joined"`
}

type socFeedPost struct {
	ID       string              `json:"id"`
	From     string              `json:"from"`
	Text     string              `json:"text"`
	TS       int64               `json:"ts"`
	Likes    []string            `json:"likes"`
	Comments []socFeedComment    `json:"comments"`
}

type socFeedComment struct {
	From string `json:"from"`
	Text string `json:"text"`
	TS   int64  `json:"ts"`
}

type socReport struct {
	ID     string `json:"id"`
	From   string `json:"from"`
	Target string `json:"target"`
	Reason string `json:"reason"`
	TS     int64  `json:"ts"`
	Status string `json:"status"` // open|warned|muted|dismissed
}

type socGuildPro struct {
	Roles     map[string]string `json:"roles"` // name -> leader|vice|elder|treasurer|recruiter|member
	Warehouse map[string]int    `json:"warehouse"`
	QuestDone map[string]bool   `json:"questDone"` // yyyy-mm-dd -> claimed
}

type socStore struct {
	Profiles    map[string]*socProfile              `json:"profiles"`
	FriendMeta  map[string]map[string]*socFriendMeta `json:"friendMeta"`
	Notifies    map[string][]*socNotify             `json:"notifies"`
	Chats       []*socChatMsg                       `json:"chats"`
	Groups      map[string]*socGroup                `json:"groups"`
	Parties     map[string]*socParty                `json:"parties"`
	Visits      []*socVisit                         `json:"visits"`
	DuoEmotes   []*socDuoEmote                      `json:"duoEmotes"`
	Events      []*socEvent                         `json:"events"`
	Feed        []*socFeedPost                      `json:"feed"`
	Reports     []*socReport                        `json:"reports"`
	GuildPro    map[string]*socGuildPro             `json:"guildPro"`
	Relation    map[string]int                      `json:"relation"` // "a|b" sorted -> điểm thân thiết
	GiftIDs     map[string]bool                     `json:"giftIds"`  // idempotency quà
	MutedUntil  map[string]int64                    `json:"mutedUntil"`
	Audit       []string                            `json:"audit"`
}

var (
	socMu    sync.Mutex
	socData  *socStore
	socFile  string
	socChatAt = map[string][]time.Time{}
)

func socLoadLocked() *socStore {
	if socData != nil {
		return socData
	}
	socFile = os.Getenv("SOCIAL_DATA_FILE")
	if socFile == "" {
		socFile = "./hangrong-social.json"
	}
	socData = &socStore{
		Profiles: map[string]*socProfile{}, FriendMeta: map[string]map[string]*socFriendMeta{},
		Notifies: map[string][]*socNotify{}, Groups: map[string]*socGroup{},
		Parties: map[string]*socParty{}, GuildPro: map[string]*socGuildPro{},
		Relation: map[string]int{}, GiftIDs: map[string]bool{}, MutedUntil: map[string]int64{},
	}
	if raw, err := os.ReadFile(socFile); err == nil {
		_ = json.Unmarshal(raw, socData)
	}
	if socData.Profiles == nil { socData.Profiles = map[string]*socProfile{} }
	if socData.FriendMeta == nil { socData.FriendMeta = map[string]map[string]*socFriendMeta{} }
	if socData.Notifies == nil { socData.Notifies = map[string][]*socNotify{} }
	if socData.Groups == nil { socData.Groups = map[string]*socGroup{} }
	if socData.Parties == nil { socData.Parties = map[string]*socParty{} }
	if socData.GuildPro == nil { socData.GuildPro = map[string]*socGuildPro{} }
	if socData.Relation == nil { socData.Relation = map[string]int{} }
	if socData.GiftIDs == nil { socData.GiftIDs = map[string]bool{} }
	if socData.MutedUntil == nil { socData.MutedUntil = map[string]int64{} }
	return socData
}

func socSaveLocked() {
	if socData == nil {
		return
	}
	if len(socData.Chats) > 2000 {
		socData.Chats = socData.Chats[len(socData.Chats)-2000:]
	}
	if len(socData.Audit) > 500 {
		socData.Audit = socData.Audit[len(socData.Audit)-500:]
	}
	raw, err := json.MarshalIndent(socData, "", " ")
	if err != nil {
		return
	}
	tmp := socFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, socFile)
	}
}

func socID(prefix string) string {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	return prefix + "-" + hex.EncodeToString(b)
}

func socRelationKey(a, b string) string {
	if a > b {
		a, b = b, a
	}
	return a + "|" + b
}

func socNotifyLocked(st *socStore, to, kind, from, text, ref string, now time.Time) {
	st.Notifies[to] = append([]*socNotify{{ID: socID("nt"), Kind: kind, From: from,
		Text: text, TS: now.UnixMilli(), RefID: ref}}, st.Notifies[to]...)
	if len(st.Notifies[to]) > 100 {
		st.Notifies[to] = st.Notifies[to][:100]
	}
}

func socProfileOf(st *socStore, name string) *socProfile {
	p := st.Profiles[name]
	if p == nil {
		p = &socProfile{Presence: "online", Privacy: "public", VisitPerm: "everyone"}
		st.Profiles[name] = p
	}
	return p
}

var socEmotes = []string{"👋 Chào", "😂 Cười", "❤️ Thả tim", "👍 Hay", "🎉 Ăn mừng",
	"🙏 Cảm ơn", "😎 Ngầu", "🥺 Xin xỏ", "🔥 Cháy", "💃 Nhảy", "🕺 Nhảy đôi",
	"🤝 Bắt tay", "🍜 Mời ăn", "☕ Cà phê", "🏮 Rao hàng", "💰 Phát tài",
	"⚔️ Thách đấu", "🛡️ Phòng thủ", "🌧️ Buồn", "🌈 Vui"}

var socChannels = map[string]bool{"world": true, "area": true, "guild": true,
	"party": true, "group": true, "dm": true, "trade": true, "help": true,
	"event": true, "system": true, "couple": true}

// socPresenceOf: trạng thái thật từ kết nối + lựa chọn người chơi.
func (h *hub) socPresenceOf(st *socStore, acc *account) (string, string) {
	online, area := h.onlineInfoLocked(acc)
	if !online {
		return "offline", ""
	}
	prof := socProfileOf(st, acc.Name)
	if prof.Presence == "invisible" {
		return "offline", "" // ẩn thân: người khác thấy offline
	}
	if prof.Presence != "" && prof.Presence != "online" {
		return prof.Presence, area
	}
	switch area {
	case "battle", "pvp":
		return "in_battle", area
	case "shop":
		return "in_shop", area
	}
	return "online", area
}

func (h *hub) socPublicProfileLocked(st *socStore, viewer, name string) map[string]any {
	acc, _ := h.accountByNameLocked(name)
	if acc == nil {
		return nil
	}
	prof := socProfileOf(st, name)
	presence, area := h.socPresenceOf(st, acc)
	out := map[string]any{"name": name, "level": acc.Level, "titleId": equippedTitleID(acc),
		"presence": presence, "area": area, "guild": acc.Guild, "couple": acc.Couple,
		"battleWins": acc.BattleWins, "battleKOs": acc.BattleKOs,
		"reputation": acc.Reputation, "bio": prof.Bio, "privacy": prof.Privacy,
		"visitPerm": prof.VisitPerm, "friends": len(acc.Friends)}
	if prof.ShowCash || viewer == name {
		out["cash"] = acc.Cash
	}
	if prof.Privacy == "private" && viewer != name {
		delete(out, "bio")
		out["area"] = ""
	}
	return out
}

func socBlocked(acc *account, name string) bool {
	for _, b := range acc.Blocked {
		if b == name {
			return true
		}
	}
	return false
}

// ---------- Điểm vào WS (cần nối dispatch — xem đầu file) ----------

func (h *hub) socialProLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	socMu.Lock()
	defer socMu.Unlock()
	st := socLoadLocked()
	me := p.account
	myName := me.Name
	prof := socProfileOf(st, myName)
	targetAcc, _ := h.accountByNameLocked(msg.Target)

	switch msg.Action {
	case "socProfile":
		name := msg.Target
		if name == "" {
			name = myName
		}
		prof2 := h.socPublicProfileLocked(st, myName, name)
		if prof2 == nil {
			return errReply(msg.Action, "not_found"), nil
		}
		return okReply(msg.Action, map[string]any{"profile": prof2,
			"relation": st.Relation[socRelationKey(myName, name)]}), nil

	case "socProfileSet":
		if msg.Text != "" {
			prof.Bio = truncateRunes(filterSensitive(msg.Text), 160)
		}
		switch msg.ID { // id = trường: presence|privacy|visitPerm|showCash
		case "presence":
			if !map[string]bool{"online": true, "away": true, "busy": true, "dnd": true, "invisible": true}[msg.Channel] {
				return errReply(msg.Action, "bad_presence"), nil
			}
			prof.Presence = msg.Channel
		case "privacy":
			if !map[string]bool{"public": true, "friends": true, "private": true}[msg.Channel] {
				return errReply(msg.Action, "bad_privacy"), nil
			}
			prof.Privacy = msg.Channel
		case "visitPerm":
			if !map[string]bool{"everyone": true, "friends": true, "guild": true, "nobody": true}[msg.Channel] {
				return errReply(msg.Action, "bad_visit_perm"), nil
			}
			prof.VisitPerm = msg.Channel
		case "showCash":
			prof.ShowCash = msg.Accept
		}
		prof.UpdatedAt = now.UnixMilli()
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"profile": h.socPublicProfileLocked(st, myName, myName)}), nil

	case "socPresence":
		byArea := map[string]int{}
		people := []map[string]any{}
		seen := map[string]bool{}
		for _, pl := range h.players {
			if !pl.hello || pl.account == nil || seen[pl.account.Name] {
				continue
			}
			seen[pl.account.Name] = true
			presence, area := h.socPresenceOf(st, pl.account)
			if presence == "offline" {
				continue
			}
			byArea[area]++
			people = append(people, map[string]any{"name": pl.account.Name,
				"presence": presence, "area": area, "level": pl.account.Level,
				"titleId": equippedTitleID(pl.account)})
		}
		sort.Slice(people, func(i, j int) bool { return people[i]["name"].(string) < people[j]["name"].(string) })
		return okReply(msg.Action, map[string]any{"people": people, "byArea": byArea,
			"total": len(people)}), nil

	case "socFriendMeta":
		if targetAcc == nil {
			return errReply(msg.Action, "not_found"), nil
		}
		if st.FriendMeta[myName] == nil {
			st.FriendMeta[myName] = map[string]*socFriendMeta{}
		}
		meta := st.FriendMeta[myName][msg.Target]
		if meta == nil {
			meta = &socFriendMeta{Category: "other"}
			st.FriendMeta[myName][msg.Target] = meta
		}
		if msg.Channel != "" {
			if !map[string]bool{"close": true, "trade": true, "guild": true, "other": true}[msg.Channel] {
				return errReply(msg.Action, "bad_category"), nil
			}
			meta.Category = msg.Channel
		}
		meta.Note = truncateRunes(msg.Text, 80)
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"category": meta.Category, "note": meta.Note}), nil

	case "socFriends":
		friends := []map[string]any{}
		for _, name := range me.Friends {
			acc, _ := h.accountByNameLocked(name)
			if acc == nil {
				continue
			}
			presence, area := h.socPresenceOf(st, acc)
			meta := st.FriendMeta[myName][name]
			cat, note := "other", ""
			if meta != nil {
				cat, note = meta.Category, meta.Note
			}
			friends = append(friends, map[string]any{"name": name, "presence": presence,
				"area": area, "level": acc.Level, "category": cat, "note": note,
				"relation": st.Relation[socRelationKey(myName, name)]})
		}
		return okReply(msg.Action, map[string]any{"friends": friends,
			"requests": me.FriendRequests, "blocked": me.Blocked}), nil

	case "socNotifyList":
		list := st.Notifies[myName]
		unread := 0
		for _, n := range list {
			if !n.Read {
				unread++
			}
		}
		page := list
		if len(page) > 50 {
			page = page[:50]
		}
		return okReply(msg.Action, map[string]any{"notifies": page, "unread": unread}), nil

	case "socNotifyRead":
		for _, n := range st.Notifies[myName] {
			if msg.ID == "" || n.ID == msg.ID {
				n.Read = true
			}
		}
		socSaveLocked()
		return okReply(msg.Action, nil), nil

	case "socChatSend":
		if !socChannels[msg.Channel] {
			return errReply(msg.Action, "bad_channel"), nil
		}
		if until := st.MutedUntil[myName]; until > now.UnixMilli() {
			return errReply(msg.Action, "muted"), nil
		}
		if !allowRatePtr(&socChatAt, myName, now, 10, 10*time.Second) {
			return errReply(msg.Action, "rate_limit"), nil
		}
		text := truncateRunes(strings.TrimSpace(filterSensitive(msg.Text)), 300)
		if text == "" && msg.Subject == "" { // subject = sticker
			return errReply(msg.Action, "empty"), nil
		}
		to := msg.Target
		switch msg.Channel {
		case "dm", "couple":
			if targetAcc == nil {
				return errReply(msg.Action, "not_found"), nil
			}
			if socBlocked(targetAcc, myName) {
				return errReply(msg.Action, "blocked"), nil
			}
			if msg.Channel == "couple" && me.Couple != msg.Target {
				return errReply(msg.Action, "not_couple"), nil
			}
		case "guild":
			if me.Guild == "" {
				return errReply(msg.Action, "no_guild"), nil
			}
			to = me.Guild
		case "party":
			party := socPartyOf(st, myName)
			if party == nil {
				return errReply(msg.Action, "no_party"), nil
			}
			to = party.ID
		case "group":
			g := st.Groups[msg.Target]
			if g == nil || !containsStr(g.Members, myName) {
				return errReply(msg.Action, "not_member"), nil
			}
			to = g.ID
		case "area":
			to = p.area
		case "system":
			return errReply(msg.Action, "system_readonly"), nil
		}
		var mentions []string
		for _, f := range strings.Fields(text) {
			if strings.HasPrefix(f, "@") && len(f) > 1 {
				mentions = append(mentions, strings.Trim(f[1:], ".,!?"))
			}
		}
		cm := &socChatMsg{ID: socID("cm"), Channel: msg.Channel, From: myName, To: to,
			Text: text, Sticker: truncateRunes(msg.Subject, 8), ReplyTo: msg.ID,
			Mentions: mentions, TS: now.UnixMilli(), Level: me.Level,
			TitleID: equippedTitleID(me)}
		st.Chats = append(st.Chats, cm)
		for _, m := range mentions {
			if m != myName {
				socNotifyLocked(st, m, "mention", myName, myName+" nhắc bạn: "+text, cm.ID, now)
			}
		}
		if msg.Channel == "dm" {
			st.Relation[socRelationKey(myName, msg.Target)]++
			socNotifyLocked(st, msg.Target, "dm", myName, myName+": "+text, cm.ID, now)
		}
		socSaveLocked()
		pushes := h.socChatPushLocked(st, cm)
		return okReply(msg.Action, map[string]any{"message": cm}), pushes

	case "socChatList":
		if !socChannels[msg.Channel] {
			return errReply(msg.Action, "bad_channel"), nil
		}
		var out []*socChatMsg
		for i := len(st.Chats) - 1; i >= 0 && len(out) < 50; i-- {
			cm := st.Chats[i]
			if cm.Channel != msg.Channel {
				continue
			}
			if msg.Q != "" && !strings.Contains(strings.ToLower(cm.Text), strings.ToLower(msg.Q)) {
				continue
			}
			if !h.socCanSeeChatLocked(st, me, p, cm) {
				continue
			}
			out = append(out, cm)
		}
		for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
			out[i], out[j] = out[j], out[i]
		}
		return okReply(msg.Action, map[string]any{"messages": out}), nil

	case "socChatRecall":
		for _, cm := range st.Chats {
			if cm.ID == msg.ID {
				if cm.From != myName {
					return errReply(msg.Action, "not_owner"), nil
				}
				if now.UnixMilli()-cm.TS > 5*60*1000 {
					return errReply(msg.Action, "too_late"), nil
				}
				cm.Recalled = true
				cm.Text = ""
				socSaveLocked()
				return okReply(msg.Action, nil), nil
			}
		}
		return errReply(msg.Action, "not_found"), nil

	case "socChatRead":
		for _, cm := range st.Chats {
			if cm.ID == msg.ID && !containsStr(cm.ReadBy, myName) {
				cm.ReadBy = append(cm.ReadBy, myName)
				socSaveLocked()
				return okReply(msg.Action, map[string]any{"readBy": cm.ReadBy}), nil
			}
		}
		return errReply(msg.Action, "not_found"), nil

	case "socGroupCreate":
		name := truncateRunes(strings.TrimSpace(msg.Text), 40)
		if name == "" {
			return errReply(msg.Action, "empty"), nil
		}
		g := &socGroup{ID: socID("grp"), Name: name, Owner: myName,
			Members: []string{myName}, Created: now.UnixMilli()}
		st.Groups[g.ID] = g
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"group": g}), nil

	case "socGroupList":
		var groups []*socGroup
		for _, g := range st.Groups {
			groups = append(groups, g)
		}
		sort.Slice(groups, func(i, j int) bool { return groups[i].Created > groups[j].Created })
		return okReply(msg.Action, map[string]any{"groups": groups}), nil

	case "socGroupJoin":
		g := st.Groups[msg.ID]
		if g == nil {
			return errReply(msg.Action, "not_found"), nil
		}
		if !containsStr(g.Members, myName) {
			if len(g.Members) >= 50 {
				return errReply(msg.Action, "group_full"), nil
			}
			g.Members = append(g.Members, myName)
			socNotifyLocked(st, g.Owner, "group", myName, myName+" vào nhóm "+g.Name, g.ID, now)
			socSaveLocked()
		}
		return okReply(msg.Action, map[string]any{"group": g}), nil

	case "socGroupLeave":
		g := st.Groups[msg.ID]
		if g == nil {
			return errReply(msg.Action, "not_found"), nil
		}
		g.Members = removeStr(g.Members, myName)
		if len(g.Members) == 0 {
			delete(st.Groups, g.ID)
		} else if g.Owner == myName {
			g.Owner = g.Members[0]
		}
		socSaveLocked()
		return okReply(msg.Action, nil), nil

	case "socGift":
		// Quà tiền/hàng thật: trừ kho/tiền người gửi, cộng người nhận,
		// idempotency theo txId client gửi (msg.TxID).
		if targetAcc == nil || msg.Target == myName {
			return errReply(msg.Action, "bad_target"), nil
		}
		if socBlocked(targetAcc, myName) {
			return errReply(msg.Action, "blocked"), nil
		}
		if msg.TxID != "" && st.GiftIDs[msg.TxID] {
			return okReply(msg.Action, map[string]any{"duplicate": true}), nil
		}
		cash := int64(msg.Cash)
		if cash < 0 || cash > 1000000 {
			return errReply(msg.Action, "bad_cash"), nil
		}
		if cash > me.Cash {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		if msg.ItemID != "" {
			if msg.Qty <= 0 || msg.Qty > 100 || me.Inventory[msg.ItemID] < msg.Qty {
				return errReply(msg.Action, "not_enough_item"), nil
			}
		}
		if cash == 0 && msg.ItemID == "" {
			return errReply(msg.Action, "empty_gift"), nil
		}
		me.Cash -= cash
		targetAcc.Cash += cash
		if msg.ItemID != "" {
			me.Inventory[msg.ItemID] -= msg.Qty
			if targetAcc.Inventory == nil {
				targetAcc.Inventory = map[string]int{}
			}
			targetAcc.Inventory[msg.ItemID] += msg.Qty
		}
		if msg.TxID != "" {
			st.GiftIDs[msg.TxID] = true
		}
		st.Relation[socRelationKey(myName, msg.Target)] += 5
		if me.Couple == msg.Target {
			me.Affection += 3
			targetAcc.Affection += 3
		}
		socNotifyLocked(st, msg.Target, "gift", myName,
			myName+" tặng bạn quà!", msg.TxID, now)
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"cash": me.Cash,
			"relation": st.Relation[socRelationKey(myName, msg.Target)]}),
			h.socPushToNameLocked(msg.Target, map[string]any{"event": "SOCIAL_GIFT", "from": myName})

	case "socVisitRequest":
		if targetAcc == nil || msg.Target == myName {
			return errReply(msg.Action, "bad_target"), nil
		}
		place := msg.Channel
		if !map[string]bool{"home": true, "stall": true, "cafe": true, "garden": true, "guild": true}[place] {
			place = "stall"
		}
		tp := socProfileOf(st, msg.Target)
		switch tp.VisitPerm {
		case "nobody":
			return errReply(msg.Action, "visit_closed"), nil
		case "friends":
			if !containsStr(targetAcc.Friends, myName) {
				return errReply(msg.Action, "friends_only"), nil
			}
		case "guild":
			if me.Guild == "" || me.Guild != targetAcc.Guild {
				return errReply(msg.Action, "guild_only"), nil
			}
		}
		v := &socVisit{ID: socID("visit"), From: myName, To: msg.Target, Place: place,
			Status: "pending", TS: now.UnixMilli()}
		st.Visits = append(st.Visits, v)
		socNotifyLocked(st, msg.Target, "visit", myName, myName+" muốn thăm "+place, v.ID, now)
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"visit": v}), nil

	case "socVisitRespond":
		for _, v := range st.Visits {
			if v.ID == msg.ID && v.To == myName && v.Status == "pending" {
				if msg.Accept {
					v.Status = "accepted"
					st.Relation[socRelationKey(myName, v.From)] += 3
				} else {
					v.Status = "declined"
				}
				socNotifyLocked(st, v.From, "visit", myName,
					myName+" "+v.Status+" lượt thăm", v.ID, now)
				socSaveLocked()
				return okReply(msg.Action, map[string]any{"visit": v}), nil
			}
		}
		return errReply(msg.Action, "not_found"), nil

	case "socEmote":
		idx := -1
		for i, e := range socEmotes {
			if e == msg.Text || strconv.Itoa(i) == msg.ID {
				idx = i
			}
		}
		if idx < 0 {
			return errReply(msg.Action, "bad_emote"), nil
		}
		return okReply(msg.Action, map[string]any{"emote": socEmotes[idx]}),
			h.socPushAreaLocked(p, map[string]any{"event": "SOCIAL_EMOTE",
				"from": myName, "emote": socEmotes[idx]})

	case "socEmoteDuo":
		if targetAcc == nil {
			return errReply(msg.Action, "not_found"), nil
		}
		d := &socDuoEmote{ID: socID("duo"), From: myName, To: msg.Target,
			Emote: truncateRunes(msg.Text, 30), Status: "pending", TS: now.UnixMilli()}
		st.DuoEmotes = append(st.DuoEmotes, d)
		socNotifyLocked(st, msg.Target, "emote", myName, myName+" mời emote đôi "+d.Emote, d.ID, now)
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"duo": d}), nil

	case "socEmoteDuoRespond":
		for _, d := range st.DuoEmotes {
			if d.ID == msg.ID && d.To == myName && d.Status == "pending" {
				if msg.Accept {
					d.Status = "accepted"
					st.Relation[socRelationKey(myName, d.From)] += 2
				} else {
					d.Status = "declined"
				}
				socSaveLocked()
				return okReply(msg.Action, map[string]any{"duo": d}), nil
			}
		}
		return errReply(msg.Action, "not_found"), nil

	case "socPartyCreate":
		if socPartyOf(st, myName) != nil {
			return errReply(msg.Action, "already_party"), nil
		}
		party := &socParty{ID: socID("party"), Leader: myName, Members: []string{myName}}
		st.Parties[party.ID] = party
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"party": party}), nil

	case "socPartyInvite":
		party := socPartyOf(st, myName)
		if party == nil || party.Leader != myName {
			return errReply(msg.Action, "not_leader"), nil
		}
		if targetAcc == nil {
			return errReply(msg.Action, "not_found"), nil
		}
		if !containsStr(party.Invites, msg.Target) {
			party.Invites = append(party.Invites, msg.Target)
		}
		socNotifyLocked(st, msg.Target, "party", myName, myName+" mời vào tổ đội", party.ID, now)
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"party": party}), nil

	case "socPartyJoin":
		party := st.Parties[msg.ID]
		if party == nil || !containsStr(party.Invites, myName) {
			return errReply(msg.Action, "no_invite"), nil
		}
		if len(party.Members) >= 6 {
			return errReply(msg.Action, "party_full"), nil
		}
		party.Members = append(party.Members, myName)
		party.Invites = removeStr(party.Invites, myName)
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"party": party}), nil

	case "socPartyLeave":
		party := socPartyOf(st, myName)
		if party == nil {
			return errReply(msg.Action, "no_party"), nil
		}
		party.Members = removeStr(party.Members, myName)
		if len(party.Members) == 0 {
			delete(st.Parties, party.ID)
		} else if party.Leader == myName {
			party.Leader = party.Members[0]
		}
		socSaveLocked()
		return okReply(msg.Action, nil), nil

	case "socGuildPro":
		if me.Guild == "" {
			return errReply(msg.Action, "no_guild"), nil
		}
		g := h.guilds[me.Guild]
		gp := socGuildProOf(st, me.Guild)
		out := map[string]any{"guild": me.Guild, "roles": gp.Roles,
			"warehouse": gp.Warehouse, "myRole": socGuildRole(g, gp, myName)}
		if g != nil {
			out["fund"] = g.Fund
			out["members"] = g.Members
			out["level"] = g.level()
		}
		return okReply(msg.Action, out), nil

	case "socGuildRole":
		// 6 chức vụ: leader|vice|elder|treasurer|recruiter|member.
		g := h.guilds[me.Guild]
		if g == nil || g.Leader != myName {
			return errReply(msg.Action, "not_leader"), nil
		}
		if !map[string]bool{"vice": true, "elder": true, "treasurer": true,
			"recruiter": true, "member": true}[msg.Channel] {
			return errReply(msg.Action, "bad_role"), nil
		}
		if !containsStr(g.Members, msg.Target) {
			return errReply(msg.Action, "not_member"), nil
		}
		gp := socGuildProOf(st, me.Guild)
		gp.Roles[msg.Target] = msg.Channel
		socNotifyLocked(st, msg.Target, "guild", myName,
			"Bạn được bổ nhiệm "+msg.Channel+" trong "+me.Guild, "", now)
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"roles": gp.Roles}), nil

	case "socGuildWarehouse":
		// id=deposit|withdraw, itemId, qty — kho bang thật nối inventory.
		if me.Guild == "" {
			return errReply(msg.Action, "no_guild"), nil
		}
		gp := socGuildProOf(st, me.Guild)
		if msg.Qty <= 0 || msg.Qty > 500 || msg.ItemID == "" {
			return errReply(msg.Action, "bad_qty"), nil
		}
		switch msg.ID {
		case "deposit":
			if me.Inventory[msg.ItemID] < msg.Qty {
				return errReply(msg.Action, "not_enough_item"), nil
			}
			me.Inventory[msg.ItemID] -= msg.Qty
			gp.Warehouse[msg.ItemID] += msg.Qty
		case "withdraw":
			role := socGuildRole(h.guilds[me.Guild], gp, myName)
			if role != "leader" && role != "vice" && role != "treasurer" {
				return errReply(msg.Action, "no_permission"), nil
			}
			if gp.Warehouse[msg.ItemID] < msg.Qty {
				return errReply(msg.Action, "warehouse_empty"), nil
			}
			gp.Warehouse[msg.ItemID] -= msg.Qty
			me.Inventory[msg.ItemID] += msg.Qty
		default:
			return errReply(msg.Action, "bad_op"), nil
		}
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"warehouse": gp.Warehouse}), nil

	case "socGuildQuestClaim":
		// Nhiệm vụ bang ngày: quỹ >= 100k thì mỗi thành viên nhận 20k/ngày.
		g := h.guilds[me.Guild]
		if g == nil {
			return errReply(msg.Action, "no_guild"), nil
		}
		gp := socGuildProOf(st, me.Guild)
		day := now.Format("2006-01-02") + "|" + myName
		if gp.QuestDone[day] {
			return errReply(msg.Action, "already_claimed"), nil
		}
		if g.Fund < 20000 {
			return errReply(msg.Action, "fund_low"), nil
		}
		g.Fund -= 20000
		me.Cash += 20000
		gp.QuestDone[day] = true
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"cash": me.Cash, "fund": g.Fund}), nil

	case "socEventCreate":
		title := truncateRunes(strings.TrimSpace(msg.Text), 60)
		if title == "" {
			return errReply(msg.Action, "empty"), nil
		}
		ev := &socEvent{ID: socID("ev"), Title: title,
			Place: truncateRunes(msg.Channel, 30), Host: myName,
			StartsAt: now.Add(time.Hour).UnixMilli(), Joined: []string{myName}}
		st.Events = append(st.Events, ev)
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"event": ev}), nil

	case "socEventList":
		return okReply(msg.Action, map[string]any{"events": st.Events}), nil

	case "socEventJoin":
		for _, ev := range st.Events {
			if ev.ID == msg.ID {
				if !containsStr(ev.Joined, myName) {
					ev.Joined = append(ev.Joined, myName)
					socNotifyLocked(st, ev.Host, "event", myName,
						myName+" tham gia "+ev.Title, ev.ID, now)
					socSaveLocked()
				}
				return okReply(msg.Action, map[string]any{"event": ev}), nil
			}
		}
		return errReply(msg.Action, "not_found"), nil

	case "socFeedPost":
		text := truncateRunes(strings.TrimSpace(filterSensitive(msg.Text)), 280)
		if text == "" {
			return errReply(msg.Action, "empty"), nil
		}
		post := &socFeedPost{ID: socID("post"), From: myName, Text: text,
			TS: now.UnixMilli()}
		st.Feed = append([]*socFeedPost{post}, st.Feed...)
		if len(st.Feed) > 200 {
			st.Feed = st.Feed[:200]
		}
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"post": post}), nil

	case "socFeedList":
		page := st.Feed
		if len(page) > 30 {
			page = page[:30]
		}
		return okReply(msg.Action, map[string]any{"posts": page}), nil

	case "socFeedLike":
		for _, post := range st.Feed {
			if post.ID == msg.ID {
				if containsStr(post.Likes, myName) {
					post.Likes = removeStr(post.Likes, myName)
				} else {
					post.Likes = append(post.Likes, myName)
					socNotifyLocked(st, post.From, "feed", myName, myName+" thích bài của bạn", post.ID, now)
				}
				socSaveLocked()
				return okReply(msg.Action, map[string]any{"likes": len(post.Likes)}), nil
			}
		}
		return errReply(msg.Action, "not_found"), nil

	case "socFeedComment":
		for _, post := range st.Feed {
			if post.ID == msg.ID {
				text := truncateRunes(strings.TrimSpace(filterSensitive(msg.Text)), 160)
				if text == "" {
					return errReply(msg.Action, "empty"), nil
				}
				post.Comments = append(post.Comments, socFeedComment{From: myName, Text: text, TS: now.UnixMilli()})
				socNotifyLocked(st, post.From, "feed", myName, myName+" bình luận bài của bạn", post.ID, now)
				socSaveLocked()
				return okReply(msg.Action, map[string]any{"comments": post.Comments}), nil
			}
		}
		return errReply(msg.Action, "not_found"), nil

	case "socReputation":
		// Đánh giá uy tín 1-5 sao, mỗi người 1 lượt/cặp (ghi đè).
		stars := msg.Qty
		if targetAcc == nil || stars < 1 || stars > 5 || msg.Target == myName {
			return errReply(msg.Action, "bad_rating"), nil
		}
		found := false
		for i, r := range targetAcc.RatingsReceived {
			if r.From == myName {
				targetAcc.RatingsReceived[i].Stars = stars
				targetAcc.RatingsReceived[i].Comment = truncateRunes(msg.Text, 100)
				found = true
			}
		}
		if !found {
			targetAcc.RatingsReceived = append(targetAcc.RatingsReceived,
				rating{From: myName, Stars: stars, Comment: truncateRunes(msg.Text, 100)})
		}
		total := 0
		for _, r := range targetAcc.RatingsReceived {
			total += r.Stars
		}
		avg := float64(total) / float64(len(targetAcc.RatingsReceived))
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"avg": avg,
			"count": len(targetAcc.RatingsReceived)}), nil

	case "socReport":
		if targetAcc == nil {
			return errReply(msg.Action, "not_found"), nil
		}
		rep := &socReport{ID: socID("rep"), From: myName, Target: msg.Target,
			Reason: truncateRunes(msg.Text, 160), TS: now.UnixMilli(), Status: "open"}
		st.Reports = append(st.Reports, rep)
		targetAcc.Reports++
		socSaveLocked()
		return okReply(msg.Action, map[string]any{"reportId": rep.ID}), nil

	case "socRelation":
		if targetAcc == nil {
			return errReply(msg.Action, "not_found"), nil
		}
		pts := st.Relation[socRelationKey(myName, msg.Target)]
		tier := "Người lạ"
		switch {
		case pts >= 200:
			tier = "Tri kỷ"
		case pts >= 100:
			tier = "Thân thiết"
		case pts >= 50:
			tier = "Bạn thân"
		case pts >= 10:
			tier = "Quen biết"
		}
		return okReply(msg.Action, map[string]any{"points": pts, "tier": tier,
			"couple": me.Couple, "affection": me.Affection}), nil
	}
	return errReply(msg.Action, "unknown_action"), nil
}

func allowRatePtr(m *map[string][]time.Time, key string, now time.Time, max int, window time.Duration) bool {
	list := (*m)[key]
	cut := now.Add(-window)
	kept := list[:0]
	for _, t := range list {
		if t.After(cut) {
			kept = append(kept, t)
		}
	}
	if len(kept) >= max {
		(*m)[key] = kept
		return false
	}
	(*m)[key] = append(kept, now)
	return true
}

func socPartyOf(st *socStore, name string) *socParty {
	for _, party := range st.Parties {
		if containsStr(party.Members, name) {
			return party
		}
	}
	return nil
}

func socGuildProOf(st *socStore, guildName string) *socGuildPro {
	gp := st.GuildPro[guildName]
	if gp == nil {
		gp = &socGuildPro{Roles: map[string]string{}, Warehouse: map[string]int{},
			QuestDone: map[string]bool{}}
		st.GuildPro[guildName] = gp
	}
	return gp
}

func socGuildRole(g *guild, gp *socGuildPro, name string) string {
	if g != nil && g.Leader == name {
		return "leader"
	}
	if r := gp.Roles[name]; r != "" {
		return r
	}
	if g != nil {
		return g.roleOf(name)
	}
	return "member"
}

func (h *hub) socCanSeeChatLocked(st *socStore, me *account, p *player, cm *socChatMsg) bool {
	switch cm.Channel {
	case "dm", "couple":
		return cm.From == me.Name || cm.To == me.Name
	case "guild":
		return me.Guild != "" && cm.To == me.Guild
	case "party":
		party := st.Parties[cm.To]
		return party != nil && containsStr(party.Members, me.Name)
	case "group":
		g := st.Groups[cm.To]
		return g != nil && containsStr(g.Members, me.Name)
	case "area":
		return cm.To == p.area
	}
	return true
}

func (h *hub) socPushToNameLocked(name string, fields map[string]any) []outMsg {
	acc, _ := h.accountByNameLocked(name)
	if acc == nil {
		return nil
	}
	players := h.playersOfLocked(acc)
	if len(players) == 0 {
		return nil
	}
	return []outMsg{{to: players, payload: eventMsg(fields)}}
}

func (h *hub) socPushAreaLocked(p *player, fields map[string]any) []outMsg {
	var to []*player
	for _, pl := range h.players {
		if pl.hello && pl.area == p.area && pl != p {
			to = append(to, pl)
		}
	}
	if len(to) == 0 {
		return nil
	}
	return []outMsg{{to: to, payload: eventMsg(fields)}}
}

func (h *hub) socChatPushLocked(st *socStore, cm *socChatMsg) []outMsg {
	var to []*player
	for _, pl := range h.players {
		if pl.hello && pl.account != nil && pl.account.Name != cm.From &&
			h.socCanSeeChatLocked(st, pl.account, pl, cm) {
			to = append(to, pl)
		}
	}
	if len(to) == 0 {
		return nil
	}
	return []outMsg{{to: to, payload: eventMsg(map[string]any{
		"event": "SOCIAL_CHAT", "message": cm})}}
}

// socialProDisconnectLocked: presence tự hết theo kết nối; party giữ chỗ
// reconnect (không xóa) — điểm nối tùy chọn.
func (h *hub) socialProDisconnectLocked(p *player) {}

// ---------- REST /social/* (cần nối mux — xem đầu file) ----------

func (h *hub) handleSocialProHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	socMu.Lock()
	defer socMu.Unlock()
	st := socLoadLocked()
	h.mu.Lock()
	defer h.mu.Unlock()
	path := strings.TrimPrefix(r.URL.Path, "/social/")
	switch {
	case path == "presence" && r.Method == http.MethodGet:
		byArea := map[string]int{}
		total := 0
		seen := map[string]bool{}
		for _, pl := range h.players {
			if !pl.hello || pl.account == nil || seen[pl.account.Name] {
				continue
			}
			seen[pl.account.Name] = true
			presence, area := h.socPresenceOf(st, pl.account)
			if presence != "offline" {
				total++
				byArea[area]++
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"total": total, "byArea": byArea})
	case path == "profile" && r.Method == http.MethodGet:
		prof := h.socPublicProfileLocked(st, "", r.URL.Query().Get("name"))
		if prof == nil {
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "not_found"})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "profile": prof})
	case path == "feed" && r.Method == http.MethodGet:
		page := st.Feed
		if len(page) > 30 {
			page = page[:30]
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "posts": page})
	case path == "events" && r.Method == http.MethodGet:
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "events": st.Events})
	case path == "admin/overview" && r.Method == http.MethodGet:
		if !socAdminOK(r) {
			w.WriteHeader(http.StatusForbidden)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "forbidden"})
			return
		}
		open := 0
		for _, rep := range st.Reports {
			if rep.Status == "open" {
				open++
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true,
			"profiles": len(st.Profiles), "groups": len(st.Groups),
			"parties": len(st.Parties), "chats": len(st.Chats),
			"feed": len(st.Feed), "events": len(st.Events),
			"reportsOpen": open, "reports": st.Reports,
			"muted": st.MutedUntil, "audit": st.Audit})
	case path == "admin/moderate" && r.Method == http.MethodPost:
		if !socAdminOK(r) {
			w.WriteHeader(http.StatusForbidden)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "forbidden"})
			return
		}
		var body struct {
			ReportID string `json:"reportId"`
			Action   string `json:"action"` // warn|mute60|dismiss
			Target   string `json:"target"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		for _, rep := range st.Reports {
			if rep.ID == body.ReportID {
				body.Target = rep.Target
				switch body.Action {
				case "warn":
					rep.Status = "warned"
				case "mute60":
					rep.Status = "muted"
					st.MutedUntil[rep.Target] = time.Now().Add(60 * time.Minute).UnixMilli()
				case "dismiss":
					rep.Status = "dismissed"
				}
			}
		}
		st.Audit = append(st.Audit, time.Now().Format(time.RFC3339)+
			" moderate "+body.Action+" "+body.Target+" report="+body.ReportID)
		socSaveLocked()
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true})
	default:
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "not_found"})
	}
}

func socAdminOK(r *http.Request) bool {
	token := os.Getenv("SOCIAL_ADMIN_TOKEN")
	return token != "" && r.Header.Get("X-Social-Admin") == token
}
