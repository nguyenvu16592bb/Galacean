package main

// AI Neighbor System Pro (file MỚI, chung 1 server Go port 8084/WS/tài
// khoản/save — không server riêng, không sửa file cũ).
//
// Hàng xóm = NGƯỜI CHƠI THẬT trước hết: 2 tab cùng máy (session riêng,
// chung account thì cùng nhà; khác account cùng máy là hàng xóm), người
// online máy khác cùng khu/instance nhà cạnh nhau realtime; nhà/gian bền
// khi offline để thăm/mua theo quyền, vào lại nhận thông báo + tiền.
// NPC AI 8 tính cách chỉ bổ sung, UI ghi rõ người thật vs NPC.
//
// Lưu bền riêng NEIGHBOR_DATA_FILE (mặc định ./hangrong-neighbor.json).
// Schema PostgreSQL 24 bảng: docs/neighbor/schema.sql (giao .sql, chạy
// snapshot JSON — không tuyên bố Postgres).
//
// ĐIỂM NỐI CẦN PHÊ DUYỆT (file cũ, chưa sửa — docs/neighbor/INTEGRATION.md):
//  1. main.go mux: /neighbor/ + /neighborhood/ -> h.handleNeighborHTTP
//  2. social.go dispatch: action tiền tố "nb" -> h.neighborLocked
// Chưa nối: REST 404, action nb* unknown_action; client báo rõ, không giả.

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

// 14 loại khu: 10 khu mapgame hiện có + 4 khu mới.
var nbDistricts = []map[string]any{
	{"id": "pho-co", "name": "Phố Cổ", "kind": "oldtown"},
	{"id": "cho-ben-thanh", "name": "Chợ Bến Thành", "kind": "market"},
	{"id": "ben-song", "name": "Bến Sông", "kind": "river"},
	{"id": "pho-am-thuc", "name": "Phố Ẩm Thực", "kind": "foodnight"},
	{"id": "khu-chung-cu", "name": "Khu Chung Cư", "kind": "apartment"},
	{"id": "lang-que", "name": "Làng Quê", "kind": "village"},
	{"id": "pho-di-bo", "name": "Phố Đi Bộ", "kind": "walking"},
	{"id": "khu-cong-nhan", "name": "Khu Công Nhân", "kind": "factory"},
	{"id": "san-ga", "name": "Sân Ga", "kind": "station"},
	{"id": "bien-du-lich", "name": "Biển Du Lịch", "kind": "beach"},
	{"id": "khu-vuon", "name": "Khu Vườn", "kind": "garden"},
	{"id": "pho-hoc-duong", "name": "Phố Học Đường", "kind": "school"},
	{"id": "khu-ben-xe", "name": "Khu Bến Xe", "kind": "bus"},
	{"id": "cho-dem", "name": "Chợ Đêm", "kind": "night"},
}

func nbDistrictOK(id string) bool {
	for _, d := range nbDistricts {
		if d["id"] == id {
			return true
		}
	}
	return false
}

// 7 loại nhà, giá mua lô.
var nbHouseTypes = map[string]int64{
	"phong-tro": 50000, "nha-cap-4": 150000, "nha-pho": 400000,
	"biet-thu": 1200000, "can-ho": 300000, "nha-vuon": 600000, "ki-ot": 200000,
}

// Đồ trang trí grid 8x6, điểm trang trí.
var nbDecorItems = map[string]int{
	"🪴 Chậu cây": 5, "🏮 Đèn lồng": 8, "🪑 Ghế nhựa": 3, "🧺 Gánh hàng": 6,
	"🌸 Hoa giấy": 7, "🎏 Cờ cá chép": 9, "🛵 Xe máy": 12, "🐈 Mèo thần tài": 15,
	"⛱️ Ô che nắng": 6, "📻 Radio cũ": 4, "🧧 Câu đối": 8, "🌳 Cây lộc vừng": 20,
}

// 11 công trình cộng đồng.
var nbBuildings = []string{"🏮 Cổng chào", "🌳 Công viên", "⛲ Đài phun nước",
	"📚 Thư viện phố", "🏋️ Sân thể thao", "🎭 Sân khấu chợ", "🛝 Sân chơi trẻ em",
	"🌉 Cầu đi bộ", "🏪 Chợ cộng đồng", "🕯️ Đền thờ tổ nghề", "🎡 Vòng quay mini"}

// 12 loại sự kiện khu phố.
var nbEventKinds = []string{"Hội chợ phố", "Thi nấu ăn", "Thi trang trí nhà",
	"Dọn vệ sinh khu", "Đêm nhạc vỉa hè", "Chợ phiên cuối tuần", "Thi rao hàng",
	"Ngày hội trẻ em", "Trồng cây xanh", "Thi ảnh khu phố", "Lễ hội đèn lồng",
	"Ngày hàng xóm thân thiện"}

// NPC AI bổ sung: 8 tính cách + lịch trình theo giờ server.
type nbNPC struct {
	Name        string `json:"name"`
	Personality string `json:"personality"`
	District    string `json:"district"`
	Stall       string `json:"stall"`
}

var nbNPCs = []nbNPC{
	{"Cô Ba trái cây", "hiền lành", "pho-co", "Sạp trái cây"},
	{"Anh Tư hủ tiếu", "vui tính", "pho-am-thuc", "Xe hủ tiếu gõ"},
	{"Bà Sáu chè", "khó tính", "cho-ben-thanh", "Quầy chè"},
	{"Chú Năm sửa xe", "trầm lặng", "khu-cong-nhan", "Tiệm sửa xe"},
	{"Chị Mười hoa", "lãng mạn", "pho-di-bo", "Sạp hoa"},
	{"Ông Bảy trà đá", "triết lý", "san-ga", "Quán trà đá"},
	{"Bé Út bánh tráng", "năng động", "pho-hoc-duong", "Xe bánh tráng trộn"},
	{"Dì Hai vải", "sang chảnh", "cho-dem", "Sạp vải"},
}

func nbNPCState(npc nbNPC, now time.Time) map[string]any {
	hour := now.Hour()
	state, place := "ngủ", "nhà"
	switch {
	case hour >= 5 && hour < 9:
		state, place = "dọn hàng", npc.Stall
	case hour >= 9 && hour < 17:
		state, place = "bán hàng", npc.Stall
	case hour >= 17 && hour < 21:
		state, place = "đi dạo", "phố"
	case hour >= 21 && hour < 23:
		state, place = "ăn tối", "quán ăn"
	}
	return map[string]any{"name": npc.Name, "personality": npc.Personality,
		"district": npc.District, "stall": npc.Stall, "state": state,
		"place": place, "isNpc": true}
}

type nbDecor struct {
	Item string `json:"item"`
	X    int    `json:"x"`
	Y    int    `json:"y"`
	Rot  int    `json:"rot"` // 0/90/180/270
}

type nbHouse struct {
	Owner     string    `json:"owner"`
	District  string    `json:"district"`
	Instance  int       `json:"instance"`
	Lot       int       `json:"lot"`
	Type      string    `json:"type"`
	VisitPerm string    `json:"visitPerm"` // everyone|neighbors|friends|nobody
	ShopOpen  bool      `json:"shopOpen"`
	Decor     []nbDecor `json:"decor"`
	Score     int       `json:"score"`
	Visits    int       `json:"visits"`
	CreatedAt int64     `json:"createdAt"`
}

type nbNotify struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	From string `json:"from"`
	Text string `json:"text"`
	TS   int64  `json:"ts"`
	Read bool   `json:"read"`
}

type nbBoardPost struct {
	ID   string `json:"id"`
	From string `json:"from"`
	Text string `json:"text"`
	TS   int64  `json:"ts"`
}

type nbEvent struct {
	ID       string   `json:"id"`
	Kind     string   `json:"kind"`
	District string   `json:"district"`
	Host     string   `json:"host"`
	Joined   []string `json:"joined"`
	TS       int64    `json:"ts"`
}

type nbStore struct {
	Houses     map[string]*nbHouse         `json:"houses"` // owner -> house
	Neighbors  map[string][]string         `json:"neighbors"`
	Requests   map[string][]string         `json:"requests"` // to -> [from]
	Relation   map[string]int              `json:"relation"`
	Notifies   map[string][]*nbNotify      `json:"notifies"`
	Board      []*nbBoardPost              `json:"board"`
	Events     []*nbEvent                  `json:"events"`
	Buildings  map[string]map[string]int64 `json:"buildings"` // district -> building -> quỹ
	HelpDay    map[string]string           `json:"helpDay"`   // "a|b|task" -> ngày
	RewardDay  map[string]int64            `json:"rewardDay"` // name|ngày -> đã nhận
	Streak     map[string]int              `json:"streak"`
	LastActive map[string]string           `json:"lastActive"`
	HelpCount  map[string]int              `json:"helpCount"`
	ShopSales  map[string]int64            `json:"shopSales"`
	QuestDone  map[string]bool             `json:"questDone"`
	Mailbox    map[string][]string         `json:"mailbox"`
	Audit      []string                    `json:"audit"`
}

var (
	nbMu   sync.Mutex
	nbData *nbStore
	nbFile string
)

func nbLoadLocked() *nbStore {
	if nbData != nil {
		return nbData
	}
	nbFile = os.Getenv("NEIGHBOR_DATA_FILE")
	if nbFile == "" {
		nbFile = "./hangrong-neighbor.json"
	}
	nbData = &nbStore{
		Houses: map[string]*nbHouse{}, Neighbors: map[string][]string{},
		Requests: map[string][]string{}, Relation: map[string]int{},
		Notifies:  map[string][]*nbNotify{},
		Buildings: map[string]map[string]int64{}, HelpDay: map[string]string{},
		RewardDay: map[string]int64{}, Streak: map[string]int{},
		LastActive: map[string]string{}, HelpCount: map[string]int{},
		ShopSales: map[string]int64{}, QuestDone: map[string]bool{},
		Mailbox: map[string][]string{},
	}
	if raw, err := os.ReadFile(nbFile); err == nil {
		_ = json.Unmarshal(raw, nbData)
	}
	if nbData.Houses == nil {
		nbData.Houses = map[string]*nbHouse{}
	}
	if nbData.Neighbors == nil {
		nbData.Neighbors = map[string][]string{}
	}
	if nbData.Requests == nil {
		nbData.Requests = map[string][]string{}
	}
	if nbData.Relation == nil {
		nbData.Relation = map[string]int{}
	}
	if nbData.Notifies == nil {
		nbData.Notifies = map[string][]*nbNotify{}
	}
	if nbData.Buildings == nil {
		nbData.Buildings = map[string]map[string]int64{}
	}
	if nbData.HelpDay == nil {
		nbData.HelpDay = map[string]string{}
	}
	if nbData.RewardDay == nil {
		nbData.RewardDay = map[string]int64{}
	}
	if nbData.Streak == nil {
		nbData.Streak = map[string]int{}
	}
	if nbData.LastActive == nil {
		nbData.LastActive = map[string]string{}
	}
	if nbData.HelpCount == nil {
		nbData.HelpCount = map[string]int{}
	}
	if nbData.ShopSales == nil {
		nbData.ShopSales = map[string]int64{}
	}
	if nbData.QuestDone == nil {
		nbData.QuestDone = map[string]bool{}
	}
	if nbData.Mailbox == nil {
		nbData.Mailbox = map[string][]string{}
	}
	return nbData
}

func nbSaveLocked() {
	if nbData == nil {
		return
	}
	if len(nbData.Audit) > 500 {
		nbData.Audit = nbData.Audit[len(nbData.Audit)-500:]
	}
	raw, err := json.MarshalIndent(nbData, "", " ")
	if err != nil {
		return
	}
	tmp := nbFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, nbFile)
	}
}

func nbNotifyLocked(st *nbStore, to, kind, from, text string, now time.Time) {
	st.Notifies[to] = append([]*nbNotify{{ID: socID("nb"), Kind: kind, From: from,
		Text: text, TS: now.UnixMilli()}}, st.Notifies[to]...)
	if len(st.Notifies[to]) > 100 {
		st.Notifies[to] = st.Notifies[to][:100]
	}
}

func nbRelationTier(pts int) string {
	switch {
	case pts >= 200:
		return "Tri kỷ xóm"
	case pts >= 100:
		return "Thân thiết"
	case pts >= 50:
		return "Bạn xóm"
	case pts >= 10:
		return "Quen mặt"
	default:
		return "Người lạ"
	}
}

// nbRewardLocked: Reward Service giới hạn ngày 100.000đ/người.
func nbRewardLocked(st *nbStore, acc *account, amount int64, now time.Time) int64 {
	key := acc.Name + "|" + now.Format("2006-01-02")
	if st.RewardDay[key]+amount > 100000 {
		amount = 100000 - st.RewardDay[key]
	}
	if amount <= 0 {
		return 0
	}
	st.RewardDay[key] += amount
	acc.Cash += amount
	return amount
}

func (h *hub) nbHouseViewLocked(st *nbStore, house *nbHouse) map[string]any {
	acc, _ := h.accountByNameLocked(house.Owner)
	online, area := false, ""
	level, titleID := 1, ""
	if acc != nil {
		online, area = h.onlineInfoLocked(acc)
		level, titleID = acc.Level, equippedTitleID(acc)
	}
	return map[string]any{"owner": house.Owner, "district": house.District,
		"instance": house.Instance, "lot": house.Lot, "type": house.Type,
		"visitPerm": house.VisitPerm, "shopOpen": house.ShopOpen,
		"decor": house.Decor, "score": house.Score, "visits": house.Visits,
		"online": online, "area": area, "level": level, "titleId": titleID,
		"isNpc": false}
}

func nbDistrictLevel(st *nbStore, district string) int {
	total := int64(0)
	for _, fund := range st.Buildings[district] {
		total += fund
	}
	houses := 0
	for _, house := range st.Houses {
		if house.District == district {
			houses++
		}
	}
	return 1 + int(total/500000) + houses/5
}

// ---------- Điểm vào WS (cần nối dispatch) ----------

func (h *hub) neighborLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	nbMu.Lock()
	defer nbMu.Unlock()
	st := nbLoadLocked()
	me := p.account
	myName := me.Name
	// Streak hoạt động theo ngày server.
	today := now.Format("2006-01-02")
	if st.LastActive[myName] != today {
		yesterday := now.AddDate(0, 0, -1).Format("2006-01-02")
		if st.LastActive[myName] == yesterday {
			st.Streak[myName]++
		} else {
			st.Streak[myName] = 1
		}
		st.LastActive[myName] = today
	}
	targetAcc, _ := h.accountByNameLocked(msg.Target)
	myHouse := st.Houses[myName]

	switch msg.Action {
	case "nbMap":
		district := msg.Channel
		if district == "" {
			district = "pho-co"
		}
		if !nbDistrictOK(district) {
			return errReply(msg.Action, "bad_district"), nil
		}
		houses := []map[string]any{}
		for _, house := range st.Houses {
			if house.District == district {
				houses = append(houses, h.nbHouseViewLocked(st, house))
			}
		}
		sort.Slice(houses, func(i, j int) bool {
			return houses[i]["lot"].(int) < houses[j]["lot"].(int)
		})
		npcs := []map[string]any{}
		for _, npc := range nbNPCs {
			if npc.District == district {
				npcs = append(npcs, nbNPCState(npc, now))
			}
		}
		return okReply(msg.Action, map[string]any{"districts": nbDistricts,
			"district": district, "level": nbDistrictLevel(st, district),
			"houses": houses, "npcs": npcs, "buildings": st.Buildings[district],
			"buildingKinds": nbBuildings, "myHouse": myHouse}), nil

	case "nbHouseClaim":
		// Mua lô + nhà: trừ tiền thật, lô trống đầu tiên cùng khu/instance
		// (hàng xóm người thật nhà cạnh nhau theo thứ tự lô).
		if myHouse != nil {
			return errReply(msg.Action, "already_house"), nil
		}
		district := msg.Channel
		if !nbDistrictOK(district) {
			return errReply(msg.Action, "bad_district"), nil
		}
		price, ok := nbHouseTypes[msg.ID]
		if !ok {
			return errReply(msg.Action, "bad_house_type"), nil
		}
		if me.Cash < price {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		used := map[int]bool{}
		for _, house := range st.Houses {
			if house.District == district && house.Instance == 0 {
				used[house.Lot] = true
			}
		}
		lot, instance := 0, 0
		for used[lot] {
			lot++
		}
		if lot >= 24 { // instance đầy 24 lô -> instance mới
			instance, lot = 1, 0
		}
		me.Cash -= price
		house := &nbHouse{Owner: myName, District: district, Instance: instance,
			Lot: lot, Type: msg.ID, VisitPerm: "everyone", ShopOpen: true,
			CreatedAt: now.UnixMilli()}
		st.Houses[myName] = house
		nbSaveLocked()
		return okReply(msg.Action, map[string]any{"house": h.nbHouseViewLocked(st, house),
				"cash": me.Cash}), h.nbPushDistrictLocked(st, district,
				map[string]any{"event": "NEIGHBOR_HOUSE_CLAIMED", "owner": myName, "lot": lot})

	case "nbHouseSet":
		if myHouse == nil {
			return errReply(msg.Action, "no_house"), nil
		}
		switch msg.ID {
		case "visitPerm":
			if !map[string]bool{"everyone": true, "neighbors": true, "friends": true, "nobody": true}[msg.Channel] {
				return errReply(msg.Action, "bad_perm"), nil
			}
			myHouse.VisitPerm = msg.Channel
		case "shopOpen":
			myHouse.ShopOpen = msg.Accept
		}
		nbSaveLocked()
		return okReply(msg.Action, map[string]any{"house": h.nbHouseViewLocked(st, myHouse)}), nil

	case "nbDecorate":
		// Chỉ chủ nhà sửa đồ; grid 8x6 snap, rotation 90°, chống chồng ô.
		if myHouse == nil {
			return errReply(msg.Action, "no_house"), nil
		}
		if msg.Target != "" && msg.Target != myName {
			return errReply(msg.Action, "not_owner"), nil
		}
		switch msg.ID {
		case "place":
			score, ok := nbDecorItems[msg.Text]
			if !ok {
				return errReply(msg.Action, "bad_decor"), nil
			}
			x, y := msg.Qty%8, msg.Qty/8
			if msg.Qty < 0 || msg.Qty >= 48 {
				return errReply(msg.Action, "bad_cell"), nil
			}
			for _, d := range myHouse.Decor {
				if d.X == x && d.Y == y {
					return errReply(msg.Action, "cell_occupied"), nil
				}
			}
			rot := 0
			if msg.Accept {
				rot = 90
			}
			myHouse.Decor = append(myHouse.Decor, nbDecor{Item: msg.Text, X: x, Y: y, Rot: rot})
			myHouse.Score += score
		case "remove":
			x, y := msg.Qty%8, msg.Qty/8
			kept := myHouse.Decor[:0]
			for _, d := range myHouse.Decor {
				if d.X == x && d.Y == y {
					myHouse.Score -= nbDecorItems[d.Item]
					continue
				}
				kept = append(kept, d)
			}
			myHouse.Decor = kept
		case "clear":
			myHouse.Decor = nil
			myHouse.Score = 0
		default:
			return errReply(msg.Action, "bad_op"), nil
		}
		nbSaveLocked()
		return okReply(msg.Action, map[string]any{"house": h.nbHouseViewLocked(st, myHouse),
			"decorItems": nbDecorItems}), nil

	case "nbNeighbors":
		// Người thật: hàng xóm đã kết + nhà cạnh lô + gợi ý cùng khu.
		list := []map[string]any{}
		seen := map[string]bool{myName: true}
		add := func(name, why string) {
			if seen[name] {
				return
			}
			seen[name] = true
			acc, _ := h.accountByNameLocked(name)
			if acc == nil {
				return
			}
			online, area := h.onlineInfoLocked(acc)
			house := st.Houses[name]
			entry := map[string]any{"name": name, "why": why, "online": online,
				"area": area, "level": acc.Level, "titleId": equippedTitleID(acc),
				"isNpc": false, "relation": st.Relation[socRelationKey(myName, name)],
				"tier":       nbRelationTier(st.Relation[socRelationKey(myName, name)]),
				"isNeighbor": containsStr(st.Neighbors[myName], name)}
			if house != nil {
				entry["district"] = house.District
				entry["lot"] = house.Lot
				entry["score"] = house.Score
			}
			list = append(list, entry)
		}
		for _, name := range st.Neighbors[myName] {
			add(name, "hàng xóm")
		}
		if myHouse != nil {
			for _, house := range st.Houses {
				if house.District == myHouse.District && house.Instance == myHouse.Instance {
					add(house.Owner, "cùng khu/instance")
				}
			}
		}
		for name := range st.Houses {
			add(name, "gợi ý")
		}
		npcs := []map[string]any{}
		for _, npc := range nbNPCs {
			npcs = append(npcs, nbNPCState(npc, now))
		}
		return okReply(msg.Action, map[string]any{"neighbors": list, "npcs": npcs,
			"requests": st.Requests[myName], "streak": st.Streak[myName]}), nil

	case "nbRequest":
		if targetAcc == nil || msg.Target == myName {
			return errReply(msg.Action, "bad_target"), nil
		}
		if containsStr(st.Neighbors[myName], msg.Target) {
			return errReply(msg.Action, "already_neighbor"), nil
		}
		if !containsStr(st.Requests[msg.Target], myName) {
			st.Requests[msg.Target] = append(st.Requests[msg.Target], myName)
		}
		nbNotifyLocked(st, msg.Target, "neighbor_request", myName,
			myName+" muốn kết hàng xóm với bạn", now)
		nbSaveLocked()
		return okReply(msg.Action, nil), h.nbPushNameLocked(msg.Target,
			map[string]any{"event": "NEIGHBOR_REQUEST", "from": myName})

	case "nbRequestRespond":
		if !containsStr(st.Requests[myName], msg.Target) {
			return errReply(msg.Action, "no_request"), nil
		}
		st.Requests[myName] = removeStr(st.Requests[myName], msg.Target)
		if msg.Accept {
			st.Neighbors[myName] = append(st.Neighbors[myName], msg.Target)
			st.Neighbors[msg.Target] = append(st.Neighbors[msg.Target], myName)
			st.Relation[socRelationKey(myName, msg.Target)] += 10
			nbNotifyLocked(st, msg.Target, "neighbor_accept", myName,
				myName+" đã nhận làm hàng xóm!", now)
		}
		nbSaveLocked()
		return okReply(msg.Action, map[string]any{"neighbors": st.Neighbors[myName]}), nil

	case "nbVisit":
		house := st.Houses[msg.Target]
		if house == nil {
			return errReply(msg.Action, "no_house"), nil
		}
		switch house.VisitPerm {
		case "nobody":
			if msg.Target != myName {
				return errReply(msg.Action, "visit_closed"), nil
			}
		case "neighbors":
			if msg.Target != myName && !containsStr(st.Neighbors[msg.Target], myName) {
				return errReply(msg.Action, "neighbors_only"), nil
			}
		case "friends":
			if msg.Target != myName && targetAcc != nil && !containsStr(targetAcc.Friends, myName) {
				return errReply(msg.Action, "friends_only"), nil
			}
		}
		house.Visits++
		if msg.Target != myName {
			st.Relation[socRelationKey(myName, msg.Target)] += 2
			nbNotifyLocked(st, msg.Target, "visit", myName, myName+" ghé thăm nhà bạn", now)
		}
		nbSaveLocked()
		// Gian hàng của chủ: hàng thật trong kho + giá server.
		shop := []map[string]any{}
		if targetAcc != nil && house.ShopOpen {
			for itemID, qty := range targetAcc.Inventory {
				if qty > 0 {
					shop = append(shop, map[string]any{"itemId": itemID, "qty": qty,
						"price": nbItemPrice(itemID)})
				}
			}
			sort.Slice(shop, func(i, j int) bool {
				return shop[i]["itemId"].(string) < shop[j]["itemId"].(string)
			})
		}
		return okReply(msg.Action, map[string]any{"house": h.nbHouseViewLocked(st, house),
				"shop": shop}), h.nbPushNameLocked(msg.Target,
				map[string]any{"event": "NEIGHBOR_VISIT", "from": myName})

	case "nbShopBuy":
		// Mua ở gian hàng xóm (kể cả khi chủ offline): giao dịch nguyên tử
		// tiền người mua -> chủ, hàng kho chủ -> người mua, giá server.
		house := st.Houses[msg.Target]
		if house == nil || !house.ShopOpen || targetAcc == nil || msg.Target == myName {
			return errReply(msg.Action, "shop_closed"), nil
		}
		if msg.Qty <= 0 || msg.Qty > 100 || targetAcc.Inventory[msg.ItemID] < msg.Qty {
			return errReply(msg.Action, "not_enough_item"), nil
		}
		total := nbItemPrice(msg.ItemID) * int64(msg.Qty)
		if me.Cash < total {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		me.Cash -= total
		targetAcc.Cash += total
		targetAcc.Inventory[msg.ItemID] -= msg.Qty
		if me.Inventory == nil {
			me.Inventory = map[string]int{}
		}
		me.Inventory[msg.ItemID] += msg.Qty
		st.ShopSales[msg.Target] += total
		st.Relation[socRelationKey(myName, msg.Target)] += 3
		nbNotifyLocked(st, msg.Target, "shop_sale", myName,
			fmt.Sprintf("%s mua %s x%d, bạn nhận %dđ", myName, msg.ItemID, msg.Qty, total), now)
		nbSaveLocked()
		return okReply(msg.Action, map[string]any{"cash": me.Cash, "total": total}),
			h.nbPushNameLocked(msg.Target, map[string]any{
				"event": "NEIGHBOR_SHOP_SALE", "from": myName, "total": total})

	case "nbHelp":
		// Giúp hàng xóm: tưới cây/dọn sân/trông gian/sửa nhà/cho mèo ăn...
		tasks := map[string]int64{"tuoi-cay": 5000, "don-san": 8000,
			"trong-gian": 10000, "sua-nha": 15000, "cho-meo-an": 5000,
			"nhan-hang": 8000, "rao-ho": 6000}
		reward, ok := tasks[msg.ID]
		if !ok || targetAcc == nil || msg.Target == myName {
			return errReply(msg.Action, "bad_task"), nil
		}
		key := myName + "|" + msg.Target + "|" + msg.ID
		if st.HelpDay[key] == today {
			return errReply(msg.Action, "already_helped_today"), nil
		}
		st.HelpDay[key] = today
		st.HelpCount[myName]++
		st.Relation[socRelationKey(myName, msg.Target)] += 5
		got := nbRewardLocked(st, me, reward, now)
		nbNotifyLocked(st, msg.Target, "help", myName,
			myName+" giúp bạn: "+msg.ID, now)
		nbSaveLocked()
		return okReply(msg.Action, map[string]any{"reward": got, "cash": me.Cash,
			"relation": st.Relation[socRelationKey(myName, msg.Target)]}), nil

	case "nbGiftMailbox":
		if targetAcc == nil {
			return errReply(msg.Action, "not_found"), nil
		}
		text := truncateRunes(strings.TrimSpace(filterSensitive(msg.Text)), 160)
		if text == "" {
			return errReply(msg.Action, "empty"), nil
		}
		st.Mailbox[msg.Target] = append(st.Mailbox[msg.Target],
			myName+": "+text)
		nbNotifyLocked(st, msg.Target, "mailbox", myName, myName+" để thư/quà ở hộp thư nhà", now)
		nbSaveLocked()
		return okReply(msg.Action, nil), nil

	case "nbMailbox":
		return okReply(msg.Action, map[string]any{"mail": st.Mailbox[myName]}), nil

	case "nbNotifyList":
		list := st.Notifies[myName]
		unread := 0
		for _, n := range list {
			if !n.Read {
				unread++
			}
		}
		return okReply(msg.Action, map[string]any{"notifies": list, "unread": unread}), nil

	case "nbNotifyRead":
		for _, n := range st.Notifies[myName] {
			n.Read = true
		}
		nbSaveLocked()
		return okReply(msg.Action, nil), nil

	case "nbBoardPost":
		text := truncateRunes(strings.TrimSpace(filterSensitive(msg.Text)), 200)
		if text == "" {
			return errReply(msg.Action, "empty"), nil
		}
		st.Board = append([]*nbBoardPost{{ID: socID("bd"), From: myName, Text: text,
			TS: now.UnixMilli()}}, st.Board...)
		if len(st.Board) > 100 {
			st.Board = st.Board[:100]
		}
		nbSaveLocked()
		return okReply(msg.Action, map[string]any{"board": st.Board}), nil

	case "nbBoardList":
		return okReply(msg.Action, map[string]any{"board": st.Board}), nil

	case "nbBuildingDonate":
		district := msg.Channel
		if !nbDistrictOK(district) || !containsStr(nbBuildings, msg.Text) {
			return errReply(msg.Action, "bad_building"), nil
		}
		amount := int64(msg.Cash)
		if amount <= 0 || amount > me.Cash {
			return errReply(msg.Action, "bad_amount"), nil
		}
		me.Cash -= amount
		if st.Buildings[district] == nil {
			st.Buildings[district] = map[string]int64{}
		}
		st.Buildings[district][msg.Text] += amount
		nbSaveLocked()
		return okReply(msg.Action, map[string]any{"cash": me.Cash,
			"fund":          st.Buildings[district][msg.Text],
			"districtLevel": nbDistrictLevel(st, district)}), nil

	case "nbEventCreate":
		if !containsStr(nbEventKinds, msg.Text) || !nbDistrictOK(msg.Channel) {
			return errReply(msg.Action, "bad_event"), nil
		}
		ev := &nbEvent{ID: socID("nbev"), Kind: msg.Text, District: msg.Channel,
			Host: myName, Joined: []string{myName}, TS: now.UnixMilli()}
		st.Events = append(st.Events, ev)
		nbSaveLocked()
		return okReply(msg.Action, map[string]any{"event": ev, "kinds": nbEventKinds}), nil

	case "nbEventList":
		return okReply(msg.Action, map[string]any{"events": st.Events, "kinds": nbEventKinds}), nil

	case "nbEventJoin":
		for _, ev := range st.Events {
			if ev.ID == msg.ID {
				if !containsStr(ev.Joined, myName) {
					ev.Joined = append(ev.Joined, myName)
					got := nbRewardLocked(st, me, 10000, now)
					nbNotifyLocked(st, ev.Host, "event", myName,
						myName+" tham gia "+ev.Kind, now)
					nbSaveLocked()
					return okReply(msg.Action, map[string]any{"event": ev, "reward": got}), nil
				}
				return okReply(msg.Action, map[string]any{"event": ev, "reward": 0}), nil
			}
		}
		return errReply(msg.Action, "not_found"), nil

	case "nbRankings":
		// 8 hạng mục: trang trí, lượt thăm, giúp đỡ, bán gian, thân thiết,
		// streak, cấp khu, sự kiện tham gia.
		byScore := []map[string]any{}
		byVisits := []map[string]any{}
		for _, house := range st.Houses {
			byScore = append(byScore, map[string]any{"name": house.Owner, "value": house.Score})
			byVisits = append(byVisits, map[string]any{"name": house.Owner, "value": house.Visits})
		}
		sortDesc := func(list []map[string]any) {
			sort.Slice(list, func(i, j int) bool {
				return fmt.Sprint(list[i]["value"]) > fmt.Sprint(list[j]["value"])
			})
		}
		sortDesc(byScore)
		sortDesc(byVisits)
		help := []map[string]any{}
		for name, n := range st.HelpCount {
			help = append(help, map[string]any{"name": name, "value": n})
		}
		sales := []map[string]any{}
		for name, n := range st.ShopSales {
			sales = append(sales, map[string]any{"name": name, "value": n})
		}
		streak := []map[string]any{}
		for name, n := range st.Streak {
			streak = append(streak, map[string]any{"name": name, "value": n})
		}
		return okReply(msg.Action, map[string]any{"decor": byScore, "visits": byVisits,
			"help": help, "sales": sales, "streak": streak}), nil

	case "nbQuestClaim":
		// Nhiệm vụ hàng xóm: có nhà + 1 hàng xóm + giúp 1 lần -> 30k 1 lần.
		if st.QuestDone[myName] {
			return errReply(msg.Action, "already_claimed"), nil
		}
		if myHouse == nil || len(st.Neighbors[myName]) == 0 || st.HelpCount[myName] == 0 {
			return errReply(msg.Action, "quest_incomplete"), nil
		}
		st.QuestDone[myName] = true
		got := nbRewardLocked(st, me, 30000, now)
		nbSaveLocked()
		return okReply(msg.Action, map[string]any{"reward": got, "cash": me.Cash}), nil

	case "nbShowcase":
		houses := []map[string]any{}
		for _, house := range st.Houses {
			houses = append(houses, h.nbHouseViewLocked(st, house))
		}
		sort.Slice(houses, func(i, j int) bool {
			return houses[i]["score"].(int) > houses[j]["score"].(int)
		})
		if len(houses) > 12 {
			houses = houses[:12]
		}
		return okReply(msg.Action, map[string]any{"showcase": houses}), nil
	}
	return errReply(msg.Action, "unknown_action"), nil
}

// Giá hàng gian hàng xóm phía server (không tin giá client).
func nbItemPrice(itemID string) int64 {
	prices := map[string]int64{"tra-da": 3000, "banh-mi": 15000, "kem-chuoi": 8000,
		"nuoc-mia": 10000, "ca-phe": 20000, "pho": 35000, "com-tam": 30000}
	if p, ok := prices[itemID]; ok {
		return p
	}
	return 10000
}

func (h *hub) nbPushNameLocked(name string, fields map[string]any) []outMsg {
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

func (h *hub) nbPushDistrictLocked(st *nbStore, district string, fields map[string]any) []outMsg {
	var to []*player
	for _, pl := range h.players {
		if !pl.hello || pl.account == nil {
			continue
		}
		if house := st.Houses[pl.account.Name]; house != nil && house.District == district {
			to = append(to, pl)
		}
	}
	if len(to) == 0 {
		return nil
	}
	return []outMsg{{to: to, payload: eventMsg(fields)}}
}

// ---------- REST /neighbor/* + /neighborhood/* (cần nối mux) ----------

func (h *hub) handleNeighborHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	nbMu.Lock()
	defer nbMu.Unlock()
	st := nbLoadLocked()
	h.mu.Lock()
	defer h.mu.Unlock()
	path := r.URL.Path
	switch {
	case (path == "/neighborhood/districts" || path == "/neighbor/districts") && r.Method == http.MethodGet:
		out := []map[string]any{}
		for _, d := range nbDistricts {
			houses := 0
			for _, house := range st.Houses {
				if house.District == d["id"] {
					houses++
				}
			}
			out = append(out, map[string]any{"id": d["id"], "name": d["name"],
				"kind": d["kind"], "houses": houses,
				"level": nbDistrictLevel(st, d["id"].(string))})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "districts": out})
	case path == "/neighbor/house" && r.Method == http.MethodGet:
		house := st.Houses[r.URL.Query().Get("name")]
		if house == nil {
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "no_house"})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true,
			"house": h.nbHouseViewLocked(st, house)})
	case path == "/neighbor/admin/overview" && r.Method == http.MethodGet:
		if !nbAdminOK(r) {
			w.WriteHeader(http.StatusForbidden)
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "forbidden"})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true,
			"houses": len(st.Houses), "events": len(st.Events),
			"board": len(st.Board), "audit": st.Audit})
	default:
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "not_found"})
	}
}

func nbAdminOK(r *http.Request) bool {
	token := os.Getenv("NEIGHBOR_ADMIN_TOKEN")
	return token != "" && r.Header.Get("X-Neighbor-Admin") == token
}
