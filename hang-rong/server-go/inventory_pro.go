package main

// inventory_pro.go — INVENTORY/HÒM ĐỒ + TABLE INFO + TABLE TRANG BỊ
// (module MỚI, giai đoạn 1, 2026-12-12). Cùng server Go chung, KHÔNG sửa
// src/main.ts/index.html/dist/social.go ở giai đoạn này; điểm nối dispatch
// 1 chỗ tiền tố "inv" ghi ở docs/inventory/INTEGRATION.md.
//
// Catalog 251 món sinh tự động (tools/gen-inventory.py ->
// inventory_catalog.go + mapgame/inventory-catalog.js + atlas icon WebP):
// hàng hóa 26 (khớp catalog cũ), 10 bộ trang bị × 7 ô, vũ khí/phụ kiện lẻ,
// trang phục, quà, nội thất, xe, tiêu hao, nguyên liệu/đá khảm, đặc biệt.
//
// Mô hình dữ liệu:
//   - Đồ chồng (hàng hóa/quà/nội thất/tiêu hao/nguyên liệu): stack trong
//     3 kho Túi/Hòm nhà/Kho gian. Túi ĐỒNG BỘ 2 chiều với account.Inventory
//     (shop/marketplace/ixTrade/ixGift cũ sửa Inventory -> invState đối
//     soát stack theo tổng thật; inv* sửa stack -> ghi lại Inventory).
//   - Trang bị: instance riêng (uid, bậc nâng cấp 0–10, cường hóa +0–15,
//     ô khảm đá, độ bền, khóa, vị trí kho/đang mặc). Món trang bị lọt vào
//     account.Inventory (mua/tặng/giao dịch cũ) tự chuyển thành instance.
//   - Tiền vẫn là account.Cash duy nhất; mọi mua/bán/nâng cấp validate
//     sở hữu/cấp/tiền/khóa/sức chứa phía server, idempotency theo txId.
//   - Lưu bền riêng INVENTORY_DATA_FILE (mặc định ./hangrong-inventory.json)
//     snapshot JSON atomic tmp+rename như các module Pro khác. Schema
//     PostgreSQL tương lai: docs/inventory/schema.sql (giao .sql, hiện chạy
//     Go + JSON — không tuyên bố Postgres).
//   - Chỉ số trang bị/set bonus/buff cộng THẬT qua invCombatStatsLocked
//     (điểm nối 1 dòng cho street/PvP/arena/boss, xem INTEGRATION.md) và
//     hiện trong invInfo; mặc/tháo cập nhật outfit presence + push
//     invPresence cho người chơi khác thấy trang bị.

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ---------- Catalog ----------

type invStats struct {
	HP     float64 `json:"hp"`
	ATK    float64 `json:"atk"`
	DEF    float64 `json:"def"`
	Speed  float64 `json:"speed"`
	Crit   float64 `json:"crit"` // %
	Beauty float64 `json:"beauty"`
}

func (s *invStats) add(o invStats) {
	s.HP += o.HP
	s.ATK += o.ATK
	s.DEF += o.DEF
	s.Speed += o.Speed
	s.Crit += o.Crit
	s.Beauty += o.Beauty
}

func (s invStats) scaled(f float64) invStats {
	return invStats{s.HP * f, s.ATK * f, s.DEF * f, s.Speed * f, s.Crit * f, s.Beauty * f}
}

type invItemDef struct {
	ID       string
	Name     string
	Desc     string
	Cat      string // goods|equip|outfit|gift|furniture|vehicle|consumable|material|special
	Slot     string // hat|shirt|pants|shoes|gloves|weapon|accessory|vehicle|none
	Set      string
	LevelReq int
	Rarity   int // 0 Thường .. 5 Huyền thoại
	Price    int64
	Sell     int64
	Weight   int // gram
	Stack    int
	Emoji    string
	Color    string
	Shape    string
	IconCell int // ô trong goods.webp, -1 nếu không
	Atlas    int // ô trong inventory-atlas.webp
	Shirt    int // chỉ số SHIRT_PALETTE khi mặc áo, -1 = không đổi
	Hat      string
	Effect   string
	Stats    invStats
}

var invByID = func() map[string]*invItemDef {
	m := make(map[string]*invItemDef, len(invCatalog))
	for i := range invCatalog {
		m[invCatalog[i].ID] = &invCatalog[i]
	}
	return m
}()

var invRarityNames = []string{"Thường", "Khá", "Hiếm", "Quý", "Sử thi", "Huyền thoại"}
var invRarityColors = []string{"#9e9e9e", "#66bb6a", "#42a5f5", "#ab47bc", "#ffa726", "#ffd700"}
var invSlots = []string{"hat", "shirt", "pants", "shoes", "gloves", "weapon", "accessory", "vehicle"}
var invSlotNames = map[string]string{
	"hat": "Mũ", "shirt": "Áo", "pants": "Quần", "shoes": "Giày",
	"gloves": "Găng", "weapon": "Vũ khí", "accessory": "Phụ kiện", "vehicle": "Xe",
}

type invSetDef struct {
	ID, Name, Desc, Color string
	LevelReq, Rarity      int
}

var invSets = []invSetDef{
	{"via-he", "Vỉa Hè", "Bộ đồ bụi đời đầu tiên của dân hàng rong.", "#8d9e6a", 1, 0},
	{"cho-dem", "Chợ Đêm", "Đi chợ đêm là phải ngầu.", "#5a6fb0", 10, 1},
	{"bao-ke", "Bảo Kê Chợ", "Kính đen áo đen, ai cũng nể một phần.", "#4a4a55", 25, 1},
	{"pho-co", "Phố Cổ", "Đèn lồng đỏ, chất phố cổ.", "#c94f38", 40, 2},
	{"vo-si", "Võ Sĩ Đường Phố", "Găng quấn tay, đai đen, sẵn sàng tỉ thí.", "#b03a2e", 60, 2},
	{"dai-gia", "Đại Gia Vỉa Hè", "Vàng đeo đầy người.", "#7d4fa6", 80, 3},
	{"vo-lam", "Võ Lâm Chợ Lớn", "Trường bào xanh ngọc, kiếm gỗ giắt lưng.", "#2e7d6b", 100, 3},
	{"than-tai", "Thần Tài", "Chạm vào món nào món đó bán chạy.", "#d4a017", 130, 4},
	{"de-vuong", "Đế Vương Vỉa Hè", "Long bào chợ lớn, hào quang đỏ rực.", "#8e2434", 160, 4},
	{"ong-chu", "Ông Chủ Chợ Lớn", "Bộ trang bị huyền thoại của Ông Chủ Chợ Lớn.", "#ffd700", 190, 5},
}

func invSetByID(id string) *invSetDef {
	for i := range invSets {
		if invSets[i].ID == id {
			return &invSets[i]
		}
	}
	return nil
}

// invIsInstance: món có instance riêng (trang bị/trang phục/đặc biệt đeo được).
func invIsInstance(d *invItemDef) bool {
	return d.Slot != "none" && d.Slot != "vehicle"
}

// invQuickSellPrice: giá bán nhanh cho NPC. Hàng hóa bán nhanh thấp hơn giá
// bán lẻ ở gian (chống mua nhập rồi bán nhanh ăn chênh lệch).
func invQuickSellPrice(d *invItemDef) int64 {
	if d.Cat == "vehicle" {
		return 0
	}
	p := d.Sell
	if d.Cat == "goods" {
		p = int64(float64(d.Sell) * 0.6)
		if cap := int64(float64(d.Price) * 0.9); p > cap {
			p = cap
		}
	}
	if p < 100 {
		p = 100
	}
	return p
}

func invSocketCount(rarity int) int {
	switch {
	case rarity >= 4:
		return 3
	case rarity >= 3:
		return 2
	case rarity >= 2:
		return 1
	}
	return 0
}

// ---------- Dữ liệu bền ----------

type invInstance struct {
	UID        string   `json:"uid"`
	ItemID     string   `json:"itemId"`
	Loc        string   `json:"loc"`     // bag|home|stall|equipped
	Upgrade    int      `json:"upgrade"` // bậc 0..10
	Enhance    int      `json:"enhance"` // cường hóa +0..15
	Sockets    []string `json:"sockets"` // gem itemId, "" = ô trống
	Durability int      `json:"durability"`
	MaxDur     int      `json:"maxDurability"`
	Locked     bool     `json:"locked"`
	AcquiredAt int64    `json:"acquiredAt"`
}

type invStack struct {
	ID     string `json:"id"`
	ItemID string `json:"itemId"`
	Qty    int    `json:"qty"`
	Locked bool   `json:"locked"`
}

type invBuff struct {
	Stat  string  `json:"stat"` // hp|atk|def|speed|crit|all
	Pct   float64 `json:"pct"`
	Until int64   `json:"until"` // unix ms
	From  string  `json:"from"`
}

type invHistory struct {
	TS     int64  `json:"ts"`
	Kind   string `json:"kind"`
	ItemID string `json:"itemId"`
	Qty    int    `json:"qty"`
	Cash   int64  `json:"cash"` // + nhận / − chi
	Note   string `json:"note"`
}

type invProfile struct {
	Name      string                  `json:"name"`
	Instances map[string]*invInstance `json:"instances"`
	Equipped  map[string]string       `json:"equipped"` // slot -> uid
	Bag       []*invStack             `json:"bag"`
	Home      []*invStack             `json:"home"`
	Stall     []*invStack             `json:"stall"`
	BagExpand int                     `json:"bagExpand"` // 0..10 lần mở rộng túi
	Buffs     []invBuff               `json:"buffs"`
	TxIDs     map[string]bool         `json:"txIds"`
	History   []invHistory            `json:"history"`
	UpdatedAt int64                   `json:"updatedAt"`
}

type invStore struct {
	Profiles map[string]*invProfile `json:"profiles"` // accountKey -> hồ sơ
}

var (
	invMu   sync.Mutex
	invData *invStore
	invFile string
	invSeq  int
)

func invLoadLocked() *invStore {
	if invData != nil {
		return invData
	}
	invFile = os.Getenv("INVENTORY_DATA_FILE")
	if invFile == "" {
		invFile = "./hangrong-inventory.json"
	}
	invData = &invStore{Profiles: map[string]*invProfile{}}
	if raw, err := os.ReadFile(invFile); err == nil {
		_ = json.Unmarshal(raw, invData)
	}
	if invData.Profiles == nil {
		invData.Profiles = map[string]*invProfile{}
	}
	return invData
}

func invSaveLocked() {
	if invData == nil {
		return
	}
	raw, err := json.MarshalIndent(invData, "", " ")
	if err != nil {
		return
	}
	tmp := invFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, invFile)
	}
}

// invResetForTest: test đặt INVENTORY_DATA_FILE riêng rồi gọi hàm này.
func invResetForTest() {
	invMu.Lock()
	defer invMu.Unlock()
	invData = nil
}

func invProfileOf(store *invStore, key, name string) *invProfile {
	prof := store.Profiles[key]
	if prof == nil {
		prof = &invProfile{Name: name, Instances: map[string]*invInstance{},
			Equipped: map[string]string{}, TxIDs: map[string]bool{}}
		store.Profiles[key] = prof
	}
	if prof.Instances == nil {
		prof.Instances = map[string]*invInstance{}
	}
	if prof.Equipped == nil {
		prof.Equipped = map[string]string{}
	}
	if prof.TxIDs == nil {
		prof.TxIDs = map[string]bool{}
	}
	if name != "" {
		prof.Name = name
	}
	return prof
}

func invNewUID(prefix string) string {
	invSeq++
	return fmt.Sprintf("%s-%d-%s", prefix, invSeq, randID(""))
}

func (prof *invProfile) log(kind, itemID string, qty int, cash int64, note string, now time.Time) {
	prof.History = append([]invHistory{{TS: now.UnixMilli(), Kind: kind,
		ItemID: itemID, Qty: qty, Cash: cash, Note: note}}, prof.History...)
	if len(prof.History) > 200 {
		prof.History = prof.History[:200]
	}
	prof.UpdatedAt = now.UnixMilli()
}

// ---------- Đồng bộ Túi <-> account.Inventory ----------

func invStacksOf(prof *invProfile, loc string) *[]*invStack {
	switch loc {
	case "home":
		return &prof.Home
	case "stall":
		return &prof.Stall
	default:
		return &prof.Bag
	}
}

func invStackTotals(stacks []*invStack) map[string]int {
	out := map[string]int{}
	for _, s := range stacks {
		if s.Qty > 0 {
			out[s.ItemID] += s.Qty
		}
	}
	return out
}

// invAddStackLocked cộng qty vào kho (gộp vào stack chưa khóa còn chỗ trước,
// tràn thì tách stack mới theo trần chồng của catalog).
func invAddStackLocked(prof *invProfile, loc, itemID string, qty int) {
	if qty <= 0 {
		return
	}
	stacks := invStacksOf(prof, loc)
	capQty := 999
	if d := invByID[itemID]; d != nil && d.Stack > 0 {
		capQty = d.Stack
	}
	for _, s := range *stacks {
		if qty <= 0 {
			break
		}
		if s.ItemID == itemID && !s.Locked && s.Qty < capQty {
			add := min(qty, capQty-s.Qty)
			s.Qty += add
			qty -= add
		}
	}
	for qty > 0 {
		add := min(qty, capQty)
		*stacks = append(*stacks, &invStack{ID: invNewUID("stk"), ItemID: itemID, Qty: add})
		qty -= add
	}
}

// invRemoveStackLocked trừ qty khỏi kho: ưu tiên stack chưa khóa; locked=true
// mới được trừ cả stack khóa (dùng khi đối soát thay đổi từ hệ thống cũ).
// Trả false nếu không đủ (không trừ gì).
func invRemoveStackLocked(prof *invProfile, loc, itemID string, qty int, allowLocked bool) bool {
	if qty <= 0 {
		return true
	}
	stacks := invStacksOf(prof, loc)
	avail := 0
	for _, s := range *stacks {
		if s.ItemID == itemID && (allowLocked || !s.Locked) {
			avail += s.Qty
		}
	}
	if avail < qty {
		return false
	}
	for pass := 0; pass < 2 && qty > 0; pass++ {
		for _, s := range *stacks {
			if qty <= 0 {
				break
			}
			if s.ItemID != itemID || (s.Locked && pass == 0) {
				continue
			}
			take := min(qty, s.Qty)
			s.Qty -= take
			qty -= take
		}
	}
	kept := (*stacks)[:0]
	for _, s := range *stacks {
		if s.Qty > 0 {
			kept = append(kept, s)
		}
	}
	*stacks = kept
	return true
}

func invUnlockedQty(prof *invProfile, loc, itemID string) int {
	n := 0
	for _, s := range *invStacksOf(prof, loc) {
		if s.ItemID == itemID && !s.Locked {
			n += s.Qty
		}
	}
	return n
}

// invNewInstanceLocked tạo instance trang bị mới trong kho loc.
func invNewInstanceLocked(prof *invProfile, itemID, loc string, now time.Time) *invInstance {
	d := invByID[itemID]
	maxDur := 100
	if d != nil {
		maxDur = 80 + d.Rarity*20 + d.LevelReq/2
	}
	inst := &invInstance{UID: invNewUID("eq"), ItemID: itemID, Loc: loc,
		Durability: maxDur, MaxDur: maxDur, AcquiredAt: now.UnixMilli()}
	if d != nil {
		inst.Sockets = make([]string, invSocketCount(d.Rarity))
	}
	prof.Instances[inst.UID] = inst
	return inst
}

// invReconcileLocked đối soát Túi với account.Inventory (nguồn chung của
// shop/marketplace/ixTrade/ixGift cũ): trang bị trong Inventory thành
// instance; chênh lệch số lượng đồ chồng sửa stack theo tổng thật.
// Gọi đầu mọi action inv* dưới hub.mu + invMu.
func invReconcileLocked(acc *account, prof *invProfile, now time.Time) {
	if acc.Inventory == nil {
		acc.Inventory = map[string]int{}
	}
	for itemID, qty := range acc.Inventory {
		d := invByID[itemID]
		if d != nil && invIsInstance(d) && qty > 0 {
			for i := 0; i < min(qty, 200); i++ {
				invNewInstanceLocked(prof, itemID, "bag", now)
			}
			delete(acc.Inventory, itemID)
		}
	}
	totals := invStackTotals(prof.Bag)
	for itemID, qty := range acc.Inventory {
		if qty <= 0 {
			delete(acc.Inventory, itemID)
			continue
		}
		if diff := qty - totals[itemID]; diff > 0 {
			invAddStackLocked(prof, "bag", itemID, diff)
		} else if diff < 0 {
			invRemoveStackLocked(prof, "bag", itemID, -diff, true)
		}
	}
	for itemID, qty := range invStackTotals(prof.Bag) {
		if _, ok := acc.Inventory[itemID]; !ok && qty > 0 {
			// Stack còn mà Inventory đã bị hệ thống cũ trừ hết.
			invRemoveStackLocked(prof, "bag", itemID, qty, true)
		}
	}
	invSyncBagLocked(acc, prof)
}

// invSyncBagLocked ghi tổng stack Túi ngược vào account.Inventory.
func invSyncBagLocked(acc *account, prof *invProfile) {
	acc.Inventory = invStackTotals(prof.Bag)
}

// ---------- Sức chứa / trọng lượng ----------

type invCapacity struct {
	BagSlots, BagUsed, HomeSlots, HomeUsed, StallSlots, StallUsed int
	BagWeightKg, BagWeightUsedKg, HomeWeightKg, HomeWeightUsedKg  float64
	StallWeightKg, StallWeightUsedKg                              float64
	BagExpand, BagExpandMax                                       int
	ExpandCost                                                    int64
}

func invActiveVehicle(acc *account) *vehicleModel {
	for _, v := range acc.Vehicles {
		if v.UID == acc.ActiveVehicle {
			return vehicleModelByID(v.ModelID)
		}
	}
	if len(acc.Vehicles) > 0 {
		return vehicleModelByID(acc.Vehicles[0].ModelID)
	}
	return nil
}

func invCapacityOf(acc *account, prof *invProfile) invCapacity {
	level := clampLevel(acc.Level)
	c := invCapacity{BagExpand: prof.BagExpand, BagExpandMax: 10}
	c.BagSlots = 40 + level/2 + prof.BagExpand*10
	c.BagWeightKg = 30 + float64(level)*0.5 + float64(prof.BagExpand)*10
	if vm := invActiveVehicle(acc); vm != nil {
		c.BagSlots += vm.Cargo / 10
		c.BagWeightKg += float64(vm.Cargo)
	}
	c.HomeSlots = 20
	if acc.House != nil {
		if t := houseTierByID(acc.House.Tier); t != nil {
			c.HomeSlots = t.Storage
		}
	}
	c.HomeWeightKg = float64(c.HomeSlots) * 5
	c.StallSlots = 30 + level/3
	c.StallWeightKg = 100 + float64(level)*2
	if prof.BagExpand < 10 {
		c.ExpandCost = int64(200000 * (prof.BagExpand + 1) * (prof.BagExpand + 1))
	}
	used := func(loc string) (int, float64) {
		slots, grams := 0, 0
		for _, s := range *invStacksOf(prof, loc) {
			slots++
			if d := invByID[s.ItemID]; d != nil {
				grams += d.Weight * s.Qty
			}
		}
		for _, inst := range prof.Instances {
			if inst.Loc == loc {
				slots++
				if d := invByID[inst.ItemID]; d != nil {
					grams += d.Weight
				}
			}
		}
		return slots, float64(grams) / 1000
	}
	c.BagUsed, c.BagWeightUsedKg = used("bag")
	c.HomeUsed, c.HomeWeightUsedKg = used("home")
	c.StallUsed, c.StallWeightUsedKg = used("stall")
	return c
}

// invCanFitLocked: thêm addSlots ô + addGrams vào kho loc còn vừa không.
// Đồ cũ vượt sức chứa (grandfather) không bị xóa, chỉ chặn thêm mới.
func invCanFitLocked(acc *account, prof *invProfile, loc string, addSlots, addGrams int) bool {
	c := invCapacityOf(acc, prof)
	var slots, used int
	var weightCap, weightUsed float64
	switch loc {
	case "home":
		slots, used, weightCap, weightUsed = c.HomeSlots, c.HomeUsed, c.HomeWeightKg, c.HomeWeightUsedKg
	case "stall":
		slots, used, weightCap, weightUsed = c.StallSlots, c.StallUsed, c.StallWeightKg, c.StallWeightUsedKg
	default:
		slots, used, weightCap, weightUsed = c.BagSlots, c.BagUsed, c.BagWeightKg, c.BagWeightUsedKg
	}
	return used+addSlots <= slots && weightUsed+float64(addGrams)/1000 <= weightCap+0.001
}

// ---------- Chỉ số trang bị / set bonus / buff ----------

// invInstanceStats: chỉ số thật của 1 instance (bậc + cường hóa + đá khảm,
// độ bền thấp giảm hiệu quả, hỏng hẳn còn một nửa).
func invInstanceStats(inst *invInstance) invStats {
	d := invByID[inst.ItemID]
	if d == nil {
		return invStats{}
	}
	f := 1 + float64(inst.Upgrade)*0.08 + float64(inst.Enhance)*0.05
	st := d.Stats.scaled(f)
	for _, gemID := range inst.Sockets {
		if gemID != "" {
			if g := invByID[gemID]; g != nil {
				st.add(g.Stats)
			}
		}
	}
	if inst.MaxDur > 0 {
		ratio := float64(inst.Durability) / float64(inst.MaxDur)
		if ratio <= 0 {
			st = st.scaled(0.5)
		} else if ratio < 0.2 {
			st = st.scaled(0.75)
		}
	}
	return st
}

// invSetBonus: đếm món đang mặc theo set -> bonus % + mô tả bậc đã kích.
func invSetBonus(prof *invProfile) (map[string]int, []map[string]any, invStats) {
	counts := map[string]int{}
	for _, uid := range prof.Equipped {
		if inst := prof.Instances[uid]; inst != nil {
			if d := invByID[inst.ItemID]; d != nil && d.Set != "" {
				counts[d.Set]++
			}
		}
	}
	var views []map[string]any
	var flat invStats
	for setID, n := range counts {
		set := invSetByID(setID)
		name := setID
		if set != nil {
			name = set.Name
		}
		tiers := []map[string]any{
			{"pieces": 2, "desc": "+5% máu, +5% phòng thủ", "active": n >= 2},
			{"pieces": 4, "desc": "+8% tấn công, +2% chí mạng", "active": n >= 4},
			{"pieces": 6, "desc": "+12% mọi chỉ số, +0.15 tốc độ", "active": n >= 6},
		}
		if n >= 4 {
			flat.Crit += 2
		}
		if n >= 6 {
			flat.Speed += 0.15
		}
		views = append(views, map[string]any{"setId": setID, "name": name,
			"pieces": n, "tiers": tiers})
	}
	sort.Slice(views, func(i, j int) bool {
		return views[i]["setId"].(string) < views[j]["setId"].(string)
	})
	return counts, views, flat
}

// invEquipStatsLocked: tổng chỉ số trang bị đang mặc + set bonus % áp sau.
func invEquipStatsLocked(prof *invProfile) (invStats, map[string]int, []map[string]any) {
	var st invStats
	for _, uid := range prof.Equipped {
		if inst := prof.Instances[uid]; inst != nil {
			st.add(invInstanceStats(inst))
		}
	}
	counts, views, flat := invSetBonus(prof)
	st.add(flat)
	// Set bonus % tính trên phần chỉ số trang bị.
	var pct invStats
	for _, n := range counts {
		if n >= 2 {
			pct.HP += 5
			pct.DEF += 5
		}
		if n >= 4 {
			pct.ATK += 8
		}
		if n >= 6 {
			pct.HP += 12
			pct.ATK += 12
			pct.DEF += 12
			pct.Beauty += 12
		}
	}
	st.HP *= 1 + pct.HP/100
	st.ATK *= 1 + pct.ATK/100
	st.DEF *= 1 + pct.DEF/100
	st.Beauty *= 1 + pct.Beauty/100
	return st, counts, views
}

func invActiveBuffs(prof *invProfile, now time.Time) []invBuff {
	var out []invBuff
	for _, b := range prof.Buffs {
		if b.Until > now.UnixMilli() {
			out = append(out, b)
		}
	}
	return out
}

// invTotalStatsLocked: chỉ số tổng thật của nhân vật (nền cấp + tiềm năng +
// trang bị/set + buff tiêu hao). streetGearPct đọc trước ngoài invMu để
// tránh khóa chéo với street_pro (nil nếu chưa tích hợp/không có).
func invTotalStatsLocked(acc *account, prof *invProfile, now time.Time,
	streetGearPct map[string]float64) (total, base, equip invStats) {
	level := clampLevel(acc.Level)
	row := levelRowOf(level)
	normalizePotential(acc)
	base = invStats{
		HP:     float64(row.HP)*2.2 + float64(acc.Potential.Vit)*8,
		ATK:    float64(row.ATK) + float64(acc.Potential.Str)*1.5,
		DEF:    float64(row.DEF) + float64(acc.Potential.Vit)*0.8,
		Speed:  row.Speed + float64(acc.Potential.Agi)*0.01,
		Crit:   row.Crit + float64(acc.Potential.Luk)*0.15,
		Beauty: 10 + float64(level)/2,
	}
	equip, _, _ = invEquipStatsLocked(prof)
	total = base
	total.add(equip)
	for stat, pct := range streetGearPct {
		switch stat {
		case "atk":
			total.ATK *= 1 + pct/100
		case "def":
			total.DEF *= 1 + pct/100
		case "hp":
			total.HP *= 1 + pct/100
		case "speed":
			total.Speed *= 1 + pct/100
		}
	}
	for _, b := range invActiveBuffs(prof, now) {
		f := 1 + b.Pct/100
		switch b.Stat {
		case "hp":
			total.HP *= f
		case "atk":
			total.ATK *= f
		case "def":
			total.DEF *= f
		case "speed":
			total.Speed *= f
		case "crit":
			total.Crit *= f
		case "all":
			total.HP *= f
			total.ATK *= f
			total.DEF *= f
			total.Speed *= f
		}
	}
	total.Crit = math.Min(75, total.Crit)
	return total, base, equip
}

func invPower(st invStats) int {
	return int(math.Round(st.HP/10 + st.ATK*3 + st.DEF*2.5 + st.Crit*20 +
		st.Speed*100 + st.Beauty*2))
}

func invRoundStats(st invStats) invStats {
	r := func(v float64) float64 { return math.Round(v*100) / 100 }
	return invStats{r(st.HP), r(st.ATK), r(st.DEF), r(st.Speed), r(st.Crit), r(st.Beauty)}
}

// invCombatStatsLocked: ĐIỂM NỐI COMBAT — street/PvP/arena/boss gọi hàm này
// (dưới hub.mu, KHÔNG giữ stMu) để cộng chỉ số trang bị/set/buff thật vào
// trận. Trả chỉ số tổng + lực chiến. Xem docs/inventory/INTEGRATION.md.
func (h *hub) invCombatStatsLocked(acc *account, now time.Time) (invStats, int) {
	invMu.Lock()
	defer invMu.Unlock()
	store := invLoadLocked()
	key := h.accountKeyLocked(acc)
	prof := invProfileOf(store, key, acc.Name)
	invReconcileLocked(acc, prof, now)
	total, _, _ := invTotalStatsLocked(acc, prof, now, nil)
	return invRoundStats(total), invPower(total)
}

// invWearLocked: combat trừ độ bền trang bị đang mặc sau trận (điểm nối).
func (h *hub) invWearLocked(acc *account, amount int) {
	if amount <= 0 {
		return
	}
	invMu.Lock()
	defer invMu.Unlock()
	store := invLoadLocked()
	prof := invProfileOf(store, h.accountKeyLocked(acc), acc.Name)
	for _, uid := range prof.Equipped {
		if inst := prof.Instances[uid]; inst != nil {
			inst.Durability = max(0, inst.Durability-amount)
		}
	}
	invSaveLocked()
}

// ---------- Đọc dữ liệu module khác (ngoài invMu, tránh khóa chéo) ----------

type invExternal struct {
	streetGearPct map[string]float64
	streetPoints  int
	streetWins    int
	streetPvPWins int
	bestCombo     int
	bestRank      string
	affinityTotal int
	neighbors     int
	shopName      string
}

func invReadExternal(h *hub, acc *account) invExternal {
	ext := invExternal{streetGearPct: map[string]float64{}}
	key := h.accountKeyLocked(acc)
	// Street Pro: trang bị/võ thuật 5 hướng bậc 0–10 + thành tích đường phố.
	stMu.Lock()
	if prof := stLoadLocked().Profiles[key]; prof != nil {
		for _, g := range stGearTracks {
			pct := float64(prof.Gear[g.ID]) * g.PerTier
			if g.Stat == "all" {
				for _, s := range []string{"hp", "atk", "def", "speed"} {
					ext.streetGearPct[s] += pct
				}
			} else {
				ext.streetGearPct[g.Stat] += pct
			}
		}
		ext.streetPoints, ext.streetWins = prof.Points, prof.Wins
		ext.streetPvPWins, ext.bestCombo, ext.bestRank = prof.PvPWins, prof.BestCombo, prof.BestRank
		for _, v := range prof.Affinity {
			ext.affinityTotal += v
		}
	}
	stMu.Unlock()
	nbMu.Lock()
	ext.neighbors = len(nbLoadLocked().Neighbors[acc.Name])
	nbMu.Unlock()
	shpMu.Lock()
	if shop := shpLoadLocked().Shops[acc.Name]; shop != nil {
		ext.shopName = shop.Name
	}
	shpMu.Unlock()
	return ext
}

// ---------- View cho client ----------

func invDefView(d *invItemDef) map[string]any {
	return map[string]any{
		"id": d.ID, "name": d.Name, "desc": d.Desc, "cat": d.Cat, "slot": d.Slot,
		"set": d.Set, "levelReq": d.LevelReq, "rarity": d.Rarity,
		"rarityName": invRarityNames[d.Rarity], "rarityColor": invRarityColors[d.Rarity],
		"price": d.Price, "sell": invQuickSellPrice(d), "weight": d.Weight,
		"stack": d.Stack, "emoji": d.Emoji, "color": d.Color, "shape": d.Shape,
		"iconCell": d.IconCell, "atlas": d.Atlas, "shirt": d.Shirt, "hat": d.Hat,
		"effect": d.Effect, "stats": invRoundStats(d.Stats),
	}
}

func invInstanceView(inst *invInstance) map[string]any {
	d := invByID[inst.ItemID]
	v := map[string]any{
		"uid": inst.UID, "itemId": inst.ItemID, "loc": inst.Loc,
		"upgrade": inst.Upgrade, "enhance": inst.Enhance, "sockets": inst.Sockets,
		"durability": inst.Durability, "maxDurability": inst.MaxDur,
		"locked": inst.Locked, "acquiredAt": inst.AcquiredAt,
		"stats": invRoundStats(invInstanceStats(inst)),
	}
	if d != nil {
		v["slot"] = d.Slot
		v["sellPrice"] = invInstanceSellPrice(inst)
		v["repairCost"] = invRepairCost(inst)
		v["upgradeCost"] = invUpgradeCost(inst)
		v["enhanceCost"] = invEnhanceCost(inst)
		v["enhanceRate"] = invEnhanceRate(inst.Enhance)
	}
	return v
}

func invInstanceSellPrice(inst *invInstance) int64 {
	d := invByID[inst.ItemID]
	if d == nil {
		return 0
	}
	f := 1 + float64(inst.Upgrade)*0.15 + float64(inst.Enhance)*0.1
	return int64(float64(invQuickSellPrice(d)) * f)
}

func invRepairCost(inst *invInstance) int64 {
	d := invByID[inst.ItemID]
	if d == nil || inst.Durability >= inst.MaxDur {
		return 0
	}
	missing := float64(inst.MaxDur-inst.Durability) / float64(max(1, inst.MaxDur))
	return int64(math.Max(1000, float64(d.Price)*0.08*missing))
}

func invUpgradeCost(inst *invInstance) int64 {
	if inst.Upgrade >= 10 {
		return 0
	}
	d := invByID[inst.ItemID]
	base := int64(50000)
	if d != nil {
		base = d.Price / 4
	}
	return base * int64(inst.Upgrade+1) * int64(inst.Upgrade+1) / 2
}

func invEnhanceCost(inst *invInstance) int64 {
	if inst.Enhance >= 15 {
		return 0
	}
	d := invByID[inst.ItemID]
	base := int64(30000)
	if d != nil {
		base = d.Price / 6
	}
	return base * int64(inst.Enhance+1)
}

func invEnhanceRate(enhance int) int {
	return max(40, 100-enhance*4)
}

func invStackView(s *invStack) map[string]any {
	return map[string]any{"stackId": s.ID, "itemId": s.ItemID, "qty": s.Qty,
		"locked": s.Locked}
}

func invStateView(acc *account, prof *invProfile, now time.Time) map[string]any {
	containers := map[string]any{}
	for _, loc := range []string{"bag", "home", "stall"} {
		stacks := []map[string]any{}
		for _, s := range *invStacksOf(prof, loc) {
			stacks = append(stacks, invStackView(s))
		}
		insts := []map[string]any{}
		for _, inst := range prof.Instances {
			if inst.Loc == loc {
				insts = append(insts, invInstanceView(inst))
			}
		}
		sort.Slice(insts, func(i, j int) bool {
			return insts[i]["uid"].(string) < insts[j]["uid"].(string)
		})
		containers[loc] = map[string]any{"stacks": stacks, "instances": insts}
	}
	equipped := map[string]any{}
	for _, slot := range invSlots {
		if uid := prof.Equipped[slot]; uid != "" {
			if inst := prof.Instances[uid]; inst != nil {
				equipped[slot] = invInstanceView(inst)
				continue
			}
		}
		equipped[slot] = nil
	}
	if vm := invActiveVehicle(acc); vm != nil {
		equipped["vehicle"] = map[string]any{"itemId": "veh-" + vm.ID,
			"modelId": vm.ID, "name": vm.Name, "emoji": vm.Emoji, "tier": vm.Tier,
			"speed": vm.Speed, "cargo": vm.Cargo, "levelReq": vm.LevelReq}
	}
	c := invCapacityOf(acc, prof)
	return map[string]any{
		"containers": containers, "equipped": equipped,
		"capacity": map[string]any{
			"bagSlots": c.BagSlots, "bagUsed": c.BagUsed,
			"homeSlots": c.HomeSlots, "homeUsed": c.HomeUsed,
			"stallSlots": c.StallSlots, "stallUsed": c.StallUsed,
			"bagWeightKg": c.BagWeightKg, "bagWeightUsedKg": math.Round(c.BagWeightUsedKg*10) / 10,
			"homeWeightKg": c.HomeWeightKg, "homeWeightUsedKg": math.Round(c.HomeWeightUsedKg*10) / 10,
			"stallWeightKg": c.StallWeightKg, "stallWeightUsedKg": math.Round(c.StallWeightUsedKg*10) / 10,
			"bagExpand": c.BagExpand, "bagExpandMax": c.BagExpandMax, "expandCost": c.ExpandCost,
		},
		"cash": acc.Cash, "level": clampLevel(acc.Level),
		"buffs":   invActiveBuffs(prof, now),
		"history": prof.History,
	}
}

// invAuraTier: hào quang theo cấp danh hiệu (gương titleTier client).
func invAuraTier(titleLevel int) map[string]any {
	switch {
	case titleLevel >= 170:
		return map[string]any{"name": "Huyền thoại", "color": "#ffd700", "rings": 3, "particles": 26, "column": true}
	case titleLevel >= 120:
		return map[string]any{"name": "Đỏ", "color": "#ff5252", "rings": 3, "particles": 18, "column": true}
	case titleLevel >= 80:
		return map[string]any{"name": "Vàng", "color": "#ffb300", "rings": 2, "particles": 14, "column": false}
	case titleLevel >= 50:
		return map[string]any{"name": "Tím", "color": "#ba68c8", "rings": 2, "particles": 10, "column": false}
	case titleLevel >= 25:
		return map[string]any{"name": "Xanh dương", "color": "#42a5f5", "rings": 2, "particles": 6, "column": false}
	case titleLevel >= 10:
		return map[string]any{"name": "Xanh lá", "color": "#66bb6a", "rings": 1, "particles": 4, "column": false}
	default:
		return map[string]any{"name": "Thường", "color": "#eceff1", "rings": 1, "particles": 0, "column": false}
	}
}

func invAchievements(acc *account, prof *invProfile, ext invExternal) []map[string]any {
	bossTotal := 0
	for _, n := range acc.BossKills {
		bossTotal += n
	}
	maxEnhance, equipCount := 0, 0
	for _, inst := range prof.Instances {
		equipCount++
		if inst.Enhance > maxEnhance {
			maxEnhance = inst.Enhance
		}
	}
	setPieces := 0
	if counts, _, _ := invSetBonus(prof); counts != nil {
		for _, n := range counts {
			if n > setPieces {
				setPieces = n
			}
		}
	}
	type ach struct {
		id, name, icon string
		progress, goal int
	}
	list := []ach{
		{"level-10", "Đạt cấp 10", "🌱", clampLevel(acc.Level), 10},
		{"level-50", "Đạt cấp 50", "🔥", clampLevel(acc.Level), 50},
		{"level-100", "Đạt cấp 100", "🥋", clampLevel(acc.Level), 100},
		{"level-200", "Ông Chủ Chợ Lớn cấp 200", "🌈", clampLevel(acc.Level), 200},
		{"cash-10m", "Giữ 10 triệu đồng", "💰", int(min(acc.Cash, 10000000)), 10000000},
		{"cash-1b", "Tỷ phú Chợ Lớn (1 tỷ)", "💎", int(min(acc.Cash, 1000000000)), 1000000000},
		{"revenue-100m", "Doanh thu 100 triệu", "📈", int(min(acc.Revenue, 100000000)), 100000000},
		{"boss-10", "Hạ 10 boss chợ", "👑", bossTotal, 10},
		{"boss-100", "Hạ 100 boss chợ", "⚔️", bossTotal, 100},
		{"battle-50", "Thắng 50 trận đấu", "🥊", acc.BattleWins + ext.streetWins, 50},
		{"pvp-20", "Thắng 20 trận PvP", "🏆", ext.streetPvPWins, 20},
		{"combo-10", "Combo 10 hit đường phố", "💥", ext.bestCombo, 10},
		{"friends-10", "Kết bạn 10 người", "🤝", len(acc.Friends), 10},
		{"neighbors-5", "Có 5 hàng xóm", "🏡", ext.neighbors, 5},
		{"equip-20", "Sở hữu 20 trang bị", "🎒", equipCount, 20},
		{"enhance-10", "Cường hóa +10", "✨", maxEnhance, 10},
		{"set-6", "Mặc đủ 6 món 1 bộ", "👑", setPieces, 6},
		{"vehicles-3", "Sở hữu 3 xe", "🏍️", len(acc.Vehicles), 3},
		{"house", "Có nhà riêng", "🏠", map[bool]int{true: 1, false: 0}[acc.House != nil], 1},
		{"titles-10", "Nhận thưởng 10 danh hiệu", "🏅", len(acc.TitleRewards), 10},
	}
	out := make([]map[string]any, 0, len(list))
	for _, a := range list {
		out = append(out, map[string]any{"id": a.id, "name": a.name, "icon": a.icon,
			"progress": min(a.progress, a.goal), "goal": a.goal, "done": a.progress >= a.goal})
	}
	return out
}

// invInfoView: TABLE INFO nhân vật đầy đủ.
func invInfoView(acc *account, prof *invProfile, ext invExternal, now time.Time) map[string]any {
	level := clampLevel(acc.Level)
	row := levelRowOf(level)
	total, base, equip := invTotalStatsLocked(acc, prof, now, ext.streetGearPct)
	_, setViews, _ := invSetBonus(prof)
	titleID := equippedTitleID(acc)
	titleLevel := 1
	if t, ok := titleByID(titleID); ok {
		titleLevel = t.level
	}
	affection := acc.Affection
	friendliness := 0
	for _, v := range acc.Friendliness {
		friendliness += v
	}
	vehicle := map[string]any(nil)
	if vm := invActiveVehicle(acc); vm != nil {
		vehicle = map[string]any{"modelId": vm.ID, "name": vm.Name, "emoji": vm.Emoji,
			"tier": vm.Tier, "speed": vm.Speed, "cargo": vm.Cargo, "count": len(acc.Vehicles)}
	}
	house := map[string]any(nil)
	if acc.House != nil {
		name, emoji := acc.House.Tier, "🏠"
		if t := houseTierByID(acc.House.Tier); t != nil {
			name, emoji = t.Name, t.Emoji
		}
		house = map[string]any{"tier": acc.House.Tier, "name": name, "emoji": emoji,
			"score": houseScore(acc.House), "visits": acc.House.Visits}
	}
	bossTotal := 0
	for _, n := range acc.BossKills {
		bossTotal += n
	}
	xpNeed := 0
	if level < maxLevel {
		xpNeed = xpNeedFor(level)
	}
	return map[string]any{
		"name": acc.Name, "char": acc.Char, "outfit": acc.Outfit,
		"level": level, "xp": acc.XP, "xpNeed": xpNeed,
		"cash": acc.Cash, "revenue": acc.Revenue, "reputation": acc.Reputation,
		"affection": affection, "friendliness": friendliness,
		"affinityTotal": ext.affinityTotal,
		"stats":         invRoundStats(total), "baseStats": invRoundStats(base),
		"equipStats": invRoundStats(equip), "power": invPower(total),
		"accuracy": row.Accuracy, "evasion": row.Evasion, "energy": row.Energy,
		"stamina":   row.Stamina,
		"potential": acc.Potential, "potentialFree": row.Potential - acc.Potential.spent(),
		"comboBest": ext.bestCombo, "comboRank": ext.bestRank,
		"streetPoints": ext.streetPoints, "streetWins": ext.streetWins,
		"streetPvPWins": ext.streetPvPWins, "streetGearPct": ext.streetGearPct,
		"titleId": titleID, "titleLevel": titleLevel, "aura": invAuraTier(titleLevel),
		"vehicle": vehicle, "house": house, "shopName": ext.shopName,
		"friends": len(acc.Friends), "neighbors": ext.neighbors,
		"guild": acc.Guild, "couple": acc.Couple,
		"battleWins": acc.BattleWins, "battleKOs": acc.BattleKOs, "bossKills": bossTotal,
		"setBonus": setViews, "buffs": invActiveBuffs(prof, now),
		"achievements": invAchievements(acc, prof, ext),
		"presence":     invPresenceView(acc, prof),
	}
}

// invPresenceView: tóm tắt trang bị người khác thấy (outfit + món đang mặc).
func invPresenceView(acc *account, prof *invProfile) map[string]any {
	equipped := map[string]any{}
	for slot, uid := range prof.Equipped {
		if inst := prof.Instances[uid]; inst != nil {
			d := invByID[inst.ItemID]
			name, color, rarity := inst.ItemID, "#90a4ae", 0
			if d != nil {
				name, color, rarity = d.Name, d.Color, d.Rarity
			}
			equipped[slot] = map[string]any{"itemId": inst.ItemID, "name": name,
				"color": color, "rarity": rarity, "upgrade": inst.Upgrade,
				"enhance": inst.Enhance}
		}
	}
	total, _, _ := invTotalStatsLocked(acc, prof, time.Now(), nil)
	return map[string]any{
		"name": acc.Name, "level": clampLevel(acc.Level),
		"titleId": equippedTitleID(acc), "outfit": acc.Outfit,
		"equipped": equipped, "power": invPower(total),
	}
}

// invTransferableLocked: ixTrade/ixGift kiểm khóa đồ trước khi chuyển
// (đồ đang khóa trong hòm không tặng/giao dịch được). Đối soát stack với
// account.Inventory trước để không chặn oan đồ mới mua qua shop cũ.
func (h *hub) invTransferableLocked(acc *account, itemID string, qty int, now time.Time) bool {
	if qty <= 0 || itemID == "" {
		return true
	}
	invMu.Lock()
	defer invMu.Unlock()
	prof := invLoadLocked().Profiles[h.accountKeyLocked(acc)]
	if prof == nil {
		return true // chưa từng mở hòm đồ: không có khóa nào
	}
	invReconcileLocked(acc, prof, now)
	ok := invUnlockedQty(prof, "bag", itemID) >= qty
	invSaveLocked()
	return ok
}

// invPresencePushesLocked: báo mọi người online trang bị mới của mình.
func (h *hub) invPresencePushesLocked(p *player, prof *invProfile) []outMsg {
	var to []*player
	for _, o := range h.players {
		if o.hello && o != p {
			to = append(to, o)
		}
	}
	if len(to) == 0 {
		return nil
	}
	return []outMsg{{to: to, payload: eventMsg(map[string]any{
		"event": "invPresence", "playerId": p.id,
		"presence": invPresenceView(p.account, prof),
	})}}
}

// invApplyOutfitLocked: mặc mũ/áo có ánh xạ outfit -> cập nhật presence
// (shirt palette + hat id của model catalog) cho mọi tab của account.
func (h *hub) invApplyOutfitLocked(p *player, prof *invProfile) {
	acc := p.account
	sel := decodeOutfitCode(acc.Outfit)
	if uid := prof.Equipped["shirt"]; uid != "" {
		if inst := prof.Instances[uid]; inst != nil {
			if d := invByID[inst.ItemID]; d != nil && d.Shirt >= 0 {
				sel.Shirt = d.Shirt
			}
		}
	}
	if uid := prof.Equipped["hat"]; uid != "" {
		if inst := prof.Instances[uid]; inst != nil {
			if d := invByID[inst.ItemID]; d != nil && d.Hat != "" {
				sel.Hat = d.Hat
			}
		}
	}
	acc.Outfit = encodeOutfitCode(sel)
	for _, o := range h.playersOfLocked(acc) {
		o.outfit = acc.Outfit
	}
}

// ---------- Handler action inv* ----------

type invInput struct {
	itemID, uid, stackID, loc, from, to, slot, target, txID string
	qty, socketIdx                                          int
	locked                                                  bool
	hasLocked                                               bool
}

func invParseInput(msg clientMsg) invInput {
	pl := payloadMap(msg)
	in := invInput{
		itemID: msg.ItemID, uid: msg.ID, target: msg.Target, txID: msg.TxID,
		qty: msg.Qty, socketIdx: -1,
	}
	if v := pStr(pl, "itemId"); v != "" {
		in.itemID = v
	}
	if v := pStr(pl, "uid"); v != "" {
		in.uid = v
	}
	in.stackID = pStr(pl, "stackId")
	in.loc = pStr(pl, "loc")
	in.from = pStr(pl, "from")
	in.to = pStr(pl, "to")
	in.slot = pStr(pl, "slot")
	if v := pStr(pl, "target"); v != "" {
		in.target = v
	}
	if v := pStr(pl, "txId"); v != "" {
		in.txID = v
	}
	if v := int(pNum(pl, "qty")); v != 0 {
		in.qty = v
	}
	if _, ok := pl["socketIdx"]; ok {
		in.socketIdx = int(pNum(pl, "socketIdx"))
	}
	if _, ok := pl["locked"]; ok {
		in.locked, in.hasLocked = pBool(pl, "locked"), true
	}
	if in.qty <= 0 {
		in.qty = 1
	}
	if in.qty > 999 {
		in.qty = 999
	}
	return in
}

func invValidLoc(loc string) bool {
	return loc == "bag" || loc == "home" || loc == "stall"
}

// inventoryLocked: điểm vào duy nhất (dispatch tiền tố "inv" ở social.go khi
// tích hợp). Chạy dưới hub.mu như mọi social action.
func (h *hub) inventoryLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	acc := p.account
	in := invParseInput(msg)
	ext := invReadExternal(h, acc)

	// Tặng/giao dịch từ ô đồ: kiểm khóa ở đây rồi ủy quyền ixGift/ixTrade
	// thật (không giữ invMu khi gọi interactionLocked để tránh khóa chéo).
	if msg.Action == "invGift" || msg.Action == "invTradeStart" {
		invMu.Lock()
		store := invLoadLocked()
		prof := invProfileOf(store, h.accountKeyLocked(acc), acc.Name)
		invReconcileLocked(acc, prof, now)
		reason := ""
		if in.itemID != "" {
			if d := invByID[in.itemID]; d != nil && invIsInstance(d) {
				reason = "instance_not_transferable" // instance chưa qua ix (xem INTEGRATION)
			} else if invUnlockedQty(prof, "bag", in.itemID) < in.qty {
				reason = "item_locked"
			}
		}
		invSaveLocked()
		invMu.Unlock()
		if reason != "" {
			return errReply(msg.Action, reason), nil
		}
		ixMsg := msg
		if msg.Action == "invGift" {
			ixMsg.Action = "ixGift"
		} else {
			ixMsg.Action = "ixTradeRequest"
		}
		reply, pushes := h.interactionLocked(p, ixMsg, now)
		reply["action"] = msg.Action
		reply["via"] = ixMsg.Action
		return reply, pushes
	}

	invMu.Lock()
	defer invMu.Unlock()
	store := invLoadLocked()
	prof := invProfileOf(store, h.accountKeyLocked(acc), acc.Name)
	invReconcileLocked(acc, prof, now)

	// Idempotency: action ghi kèm txId đã xử lý -> trả duplicate, không lặp.
	mutating := !map[string]bool{
		"invCatalog": true, "invState": true, "invInfo": true,
		"invCompare": true, "invPresence": true, "invCheckTransferable": true,
		"invHistory": true,
	}[msg.Action]
	if mutating && in.txID != "" && prof.TxIDs[in.txID] {
		return okReply(msg.Action, map[string]any{"duplicate": true,
			"state": invStateView(acc, prof, now), "cash": acc.Cash}), nil
	}

	var reply map[string]any
	var pushes []outMsg
	changed := false
	presenceChanged := false

	stateReply := func(extra map[string]any) map[string]any {
		if extra == nil {
			extra = map[string]any{}
		}
		extra["state"] = invStateView(acc, prof, now)
		extra["cash"] = acc.Cash
		extra["inventory"] = acc.Inventory
		return okReply(msg.Action, extra)
	}
	findInst := func() *invInstance {
		if in.uid != "" {
			return prof.Instances[in.uid]
		}
		return nil
	}

	switch msg.Action {
	case "invCatalog":
		catalog := make([]map[string]any, 0, len(invCatalog))
		for i := range invCatalog {
			catalog = append(catalog, invDefView(&invCatalog[i]))
		}
		sets := make([]map[string]any, 0, len(invSets))
		for _, s := range invSets {
			sets = append(sets, map[string]any{"id": s.ID, "name": s.Name,
				"desc": s.Desc, "color": s.Color, "levelReq": s.LevelReq, "rarity": s.Rarity,
				"bonus": []string{"2 món: +5% máu, +5% phòng thủ",
					"4 món: +8% tấn công, +2% chí mạng",
					"6 món: +12% mọi chỉ số, +0.15 tốc độ"}})
		}
		reply = okReply(msg.Action, map[string]any{"catalog": catalog, "sets": sets,
			"rarityNames": invRarityNames, "rarityColors": invRarityColors,
			"slots": invSlots, "slotNames": invSlotNames, "atlasCols": 16,
			"atlasRows": (len(invCatalog) + 15) / 16})
	case "invState":
		reply = stateReply(nil)
	case "invInfo":
		reply = okReply(msg.Action, map[string]any{
			"info":  invInfoView(acc, prof, ext, now),
			"state": invStateView(acc, prof, now), "cash": acc.Cash})
	case "invHistory":
		reply = okReply(msg.Action, map[string]any{"history": prof.History})
	case "invPresence":
		target, _ := h.accountByNameLocked(in.target)
		if target == nil {
			reply = errReply(msg.Action, "not_found")
			break
		}
		tprof := invProfileOf(store, h.accountKeyLocked(target), target.Name)
		reply = okReply(msg.Action, map[string]any{
			"presence": invPresenceView(target, tprof)})
	case "invCheckTransferable":
		avail := invUnlockedQty(prof, "bag", in.itemID)
		reply = okReply(msg.Action, map[string]any{"itemId": in.itemID,
			"unlockedQty": avail, "transferable": avail >= in.qty})
	case "invCompare":
		// So sánh món ứng viên (uid instance hoặc itemId catalog) với món
		// đang mặc cùng ô: delta chỉ số + lực chiến trước/sau.
		var candStats invStats
		var slot string
		if inst := findInst(); inst != nil {
			candStats = invInstanceStats(inst)
			if d := invByID[inst.ItemID]; d != nil {
				slot = d.Slot
			}
		} else if d := invByID[in.itemID]; d != nil {
			candStats, slot = d.Stats, d.Slot
		} else {
			reply = errReply(msg.Action, "not_found")
			break
		}
		var curStats invStats
		if uid := prof.Equipped[slot]; uid != "" {
			if inst := prof.Instances[uid]; inst != nil {
				curStats = invInstanceStats(inst)
			}
		}
		delta := invStats{candStats.HP - curStats.HP, candStats.ATK - curStats.ATK,
			candStats.DEF - curStats.DEF, candStats.Speed - curStats.Speed,
			candStats.Crit - curStats.Crit, candStats.Beauty - curStats.Beauty}
		reply = okReply(msg.Action, map[string]any{"slot": slot,
			"candidate": invRoundStats(candStats), "current": invRoundStats(curStats),
			"delta":      invRoundStats(delta),
			"powerDelta": invPower(candStats) - invPower(curStats)})
	case "invBuy":
		d := invByID[in.itemID]
		if d == nil {
			reply = errReply(msg.Action, "unknown_item")
			break
		}
		if d.Cat == "vehicle" {
			reply = errReply(msg.Action, "use_veh_action")
			break
		}
		if acc.Level < d.LevelReq {
			reply = errReply(msg.Action, "level_required")
			break
		}
		qty := in.qty
		if invIsInstance(d) && qty > 20 {
			qty = 20
		}
		total := d.Price * int64(qty)
		if acc.Cash < total {
			reply = errReply(msg.Action, "not_enough_cash")
			break
		}
		addSlots := qty
		if !invIsInstance(d) {
			// Gộp vào stack cũ có thể không tốn ô mới; tính ô mới tối đa.
			addSlots = (qty + d.Stack - 1) / d.Stack
			if invUnlockedQty(prof, "bag", d.ID) > 0 {
				addSlots = max(0, addSlots-1)
			}
		}
		if !invCanFitLocked(acc, prof, "bag", addSlots, d.Weight*qty) {
			reply = errReply(msg.Action, "bag_full")
			break
		}
		acc.Cash -= total
		if invIsInstance(d) {
			for i := 0; i < qty; i++ {
				invNewInstanceLocked(prof, d.ID, "bag", now)
			}
		} else {
			invAddStackLocked(prof, "bag", d.ID, qty)
			invSyncBagLocked(acc, prof)
		}
		prof.log("buy", d.ID, qty, -total, "Mua "+d.Name, now)
		changed = true
		reply = stateReply(map[string]any{"bought": d.ID, "qty": qty, "total": total})
	case "invSell", "invDrop":
		sell := msg.Action == "invSell"
		if inst := findInst(); inst != nil {
			if inst.Loc == "equipped" {
				reply = errReply(msg.Action, "equipped")
				break
			}
			if inst.Locked {
				reply = errReply(msg.Action, "item_locked")
				break
			}
			gain := int64(0)
			if sell {
				gain = invInstanceSellPrice(inst)
				acc.Cash += gain
			}
			delete(prof.Instances, inst.UID)
			prof.log(map[bool]string{true: "sell", false: "drop"}[sell],
				inst.ItemID, 1, gain, "", now)
			changed = true
			reply = stateReply(map[string]any{"gain": gain})
			break
		}
		d := invByID[in.itemID]
		if d == nil {
			reply = errReply(msg.Action, "unknown_item")
			break
		}
		loc := in.loc
		if !invValidLoc(loc) {
			loc = "bag"
		}
		if invUnlockedQty(prof, loc, d.ID) < in.qty {
			reply = errReply(msg.Action, "item_locked_or_not_enough")
			break
		}
		invRemoveStackLocked(prof, loc, d.ID, in.qty, false)
		if loc == "bag" {
			invSyncBagLocked(acc, prof)
		}
		gain := int64(0)
		if sell {
			gain = invQuickSellPrice(d) * int64(in.qty)
			acc.Cash += gain
		}
		prof.log(map[bool]string{true: "sell", false: "drop"}[sell], d.ID, in.qty, gain, "", now)
		changed = true
		reply = stateReply(map[string]any{"gain": gain})
	case "invEquip":
		// Ô xe: chọn xe đang sở hữu làm xe dùng (đồng bộ save_pro veh*).
		if d := invByID[in.itemID]; d != nil && d.Cat == "vehicle" {
			modelID := strings.TrimPrefix(d.ID, "veh-")
			found := false
			for _, v := range acc.Vehicles {
				if v.ModelID == modelID {
					acc.ActiveVehicle = v.UID
					found = true
					break
				}
			}
			if !found {
				reply = errReply(msg.Action, "vehicle_not_owned")
				break
			}
			changed, presenceChanged = true, true
			reply = stateReply(map[string]any{"equippedVehicle": modelID})
			break
		}
		inst := findInst()
		if inst == nil {
			reply = errReply(msg.Action, "not_found")
			break
		}
		d := invByID[inst.ItemID]
		if d == nil || !invIsInstance(d) {
			reply = errReply(msg.Action, "not_equippable")
			break
		}
		if inst.Loc == "equipped" {
			reply = stateReply(map[string]any{"alreadyEquipped": true})
			break
		}
		if inst.Loc != "bag" {
			reply = errReply(msg.Action, "not_in_bag")
			break
		}
		if acc.Level < d.LevelReq {
			reply = errReply(msg.Action, "level_required")
			break
		}
		if oldUID := prof.Equipped[d.Slot]; oldUID != "" {
			if old := prof.Instances[oldUID]; old != nil {
				old.Loc = "bag"
			}
		}
		inst.Loc = "equipped"
		prof.Equipped[d.Slot] = inst.UID
		h.invApplyOutfitLocked(p, prof)
		prof.log("equip", d.ID, 1, 0, "Mặc "+d.Name, now)
		changed, presenceChanged = true, true
		total, _, _ := invTotalStatsLocked(acc, prof, now, ext.streetGearPct)
		reply = stateReply(map[string]any{"equipped": invInstanceView(inst),
			"stats": invRoundStats(total), "power": invPower(total),
			"outfit": acc.Outfit})
	case "invUnequip":
		slot := in.slot
		if slot == "" {
			if inst := findInst(); inst != nil {
				if d := invByID[inst.ItemID]; d != nil {
					slot = d.Slot
				}
			}
		}
		uid := prof.Equipped[slot]
		inst := prof.Instances[uid]
		if inst == nil {
			reply = errReply(msg.Action, "not_equipped")
			break
		}
		d := invByID[inst.ItemID]
		weight := 0
		if d != nil {
			weight = d.Weight
		}
		if !invCanFitLocked(acc, prof, "bag", 1, weight) {
			reply = errReply(msg.Action, "bag_full")
			break
		}
		inst.Loc = "bag"
		delete(prof.Equipped, slot)
		prof.log("unequip", inst.ItemID, 1, 0, "", now)
		changed, presenceChanged = true, true
		reply = stateReply(nil)
	case "invUpgrade", "invEnhance":
		inst := findInst()
		if inst == nil {
			reply = errReply(msg.Action, "not_found")
			break
		}
		upgrade := msg.Action == "invUpgrade"
		var cost int64
		var matID string
		var matQty int
		if upgrade {
			if inst.Upgrade >= 10 {
				reply = errReply(msg.Action, "max_upgrade")
				break
			}
			if acc.Level < 1+inst.Upgrade*18 {
				reply = errReply(msg.Action, "level_required")
				break
			}
			cost, matID, matQty = invUpgradeCost(inst), "mat-da-nang-cap", inst.Upgrade/3
		} else {
			if inst.Enhance >= 15 {
				reply = errReply(msg.Action, "max_enhance")
				break
			}
			cost, matID, matQty = invEnhanceCost(inst), "mat-da-cuong-hoa", 1+inst.Enhance/4
		}
		if acc.Cash < cost {
			reply = errReply(msg.Action, "not_enough_cash")
			break
		}
		if matQty > 0 && invUnlockedQty(prof, "bag", matID) < matQty {
			reply = errReply(msg.Action, "not_enough_material")
			break
		}
		acc.Cash -= cost
		if matQty > 0 {
			invRemoveStackLocked(prof, "bag", matID, matQty, false)
			invSyncBagLocked(acc, prof)
		}
		success := true
		if upgrade {
			inst.Upgrade++
		} else {
			rate := invEnhanceRate(inst.Enhance)
			roll := 0
			if h.rng != nil {
				roll = h.rng.Intn(100)
			}
			success = roll < rate
			if success {
				inst.Enhance++
			} else if inst.Enhance >= 8 {
				inst.Enhance-- // cường hóa cao thất bại tụt 1 cấp
			}
		}
		prof.log(map[bool]string{true: "upgrade", false: "enhance"}[upgrade],
			inst.ItemID, 1, -cost, fmt.Sprintf("success=%v", success), now)
		changed = true
		reply = stateReply(map[string]any{"success": success, "cost": cost,
			"instance": invInstanceView(inst)})
	case "invSocket", "invUnsocket":
		inst := findInst()
		if inst == nil {
			reply = errReply(msg.Action, "not_found")
			break
		}
		idx := in.socketIdx
		if idx < 0 || idx >= len(inst.Sockets) {
			reply = errReply(msg.Action, "no_socket")
			break
		}
		if msg.Action == "invSocket" {
			gem := invByID[in.itemID]
			if gem == nil || !strings.HasPrefix(gem.Effect, "socket:") {
				reply = errReply(msg.Action, "not_a_gem")
				break
			}
			if inst.Sockets[idx] != "" {
				reply = errReply(msg.Action, "socket_occupied")
				break
			}
			if acc.Level < gem.LevelReq {
				reply = errReply(msg.Action, "level_required")
				break
			}
			if invUnlockedQty(prof, "bag", gem.ID) < 1 {
				reply = errReply(msg.Action, "not_enough_material")
				break
			}
			invRemoveStackLocked(prof, "bag", gem.ID, 1, false)
			invSyncBagLocked(acc, prof)
			inst.Sockets[idx] = gem.ID
			prof.log("socket", gem.ID, 1, 0, "", now)
		} else {
			gemID := inst.Sockets[idx]
			if gemID == "" {
				reply = errReply(msg.Action, "socket_empty")
				break
			}
			cost := int64(50000)
			if acc.Cash < cost {
				reply = errReply(msg.Action, "not_enough_cash")
				break
			}
			acc.Cash -= cost
			inst.Sockets[idx] = ""
			invAddStackLocked(prof, "bag", gemID, 1)
			invSyncBagLocked(acc, prof)
			prof.log("unsocket", gemID, 1, -cost, "", now)
		}
		changed = true
		reply = stateReply(map[string]any{"instance": invInstanceView(inst)})
	case "invRepair":
		inst := findInst()
		if inst == nil {
			reply = errReply(msg.Action, "not_found")
			break
		}
		cost := invRepairCost(inst)
		if cost == 0 {
			reply = stateReply(map[string]any{"alreadyFull": true})
			break
		}
		if acc.Cash < cost {
			reply = errReply(msg.Action, "not_enough_cash")
			break
		}
		acc.Cash -= cost
		inst.Durability = inst.MaxDur
		prof.log("repair", inst.ItemID, 1, -cost, "", now)
		changed = true
		reply = stateReply(map[string]any{"cost": cost, "instance": invInstanceView(inst)})
	case "invLock":
		locked := true
		if in.hasLocked {
			locked = in.locked
		}
		if inst := findInst(); inst != nil {
			inst.Locked = locked
			changed = true
			reply = stateReply(map[string]any{"locked": locked})
			break
		}
		loc := in.loc
		if !invValidLoc(loc) {
			loc = "bag"
		}
		found := false
		for _, s := range *invStacksOf(prof, loc) {
			if (in.stackID != "" && s.ID == in.stackID) ||
				(in.stackID == "" && s.ItemID == in.itemID) {
				s.Locked = locked
				found = true
			}
		}
		if !found {
			reply = errReply(msg.Action, "not_found")
			break
		}
		changed = true
		reply = stateReply(map[string]any{"locked": locked})
	case "invMove":
		from, to := in.from, in.to
		if !invValidLoc(from) || !invValidLoc(to) || from == to {
			reply = errReply(msg.Action, "bad_container")
			break
		}
		if to == "home" && acc.House == nil && invCapacityOf(acc, prof).HomeUsed >= 20 {
			reply = errReply(msg.Action, "no_house")
			break
		}
		if inst := findInst(); inst != nil {
			if inst.Loc != from {
				reply = errReply(msg.Action, "not_in_container")
				break
			}
			if inst.Locked {
				reply = errReply(msg.Action, "item_locked")
				break
			}
			d := invByID[inst.ItemID]
			weight := 0
			if d != nil {
				weight = d.Weight
			}
			if !invCanFitLocked(acc, prof, to, 1, weight) {
				reply = errReply(msg.Action, "container_full")
				break
			}
			inst.Loc = to
			changed = true
			reply = stateReply(nil)
			break
		}
		d := invByID[in.itemID]
		if d == nil || invUnlockedQty(prof, from, d.ID) < in.qty {
			reply = errReply(msg.Action, "item_locked_or_not_enough")
			break
		}
		addSlots := 0
		if invUnlockedQty(prof, to, d.ID) == 0 {
			addSlots = 1
		}
		if !invCanFitLocked(acc, prof, to, addSlots, d.Weight*in.qty) {
			reply = errReply(msg.Action, "container_full")
			break
		}
		invRemoveStackLocked(prof, from, d.ID, in.qty, false)
		invAddStackLocked(prof, to, d.ID, in.qty)
		invSyncBagLocked(acc, prof)
		prof.log("move", d.ID, in.qty, 0, from+"->"+to, now)
		changed = true
		reply = stateReply(nil)
	case "invSplit":
		loc := in.loc
		if !invValidLoc(loc) {
			loc = "bag"
		}
		stacks := invStacksOf(prof, loc)
		var src *invStack
		for _, s := range *stacks {
			if s.ID == in.stackID {
				src = s
			}
		}
		if src == nil || in.qty >= src.Qty {
			reply = errReply(msg.Action, "bad_split")
			break
		}
		if !invCanFitLocked(acc, prof, loc, 1, 0) {
			reply = errReply(msg.Action, "container_full")
			break
		}
		src.Qty -= in.qty
		*stacks = append(*stacks, &invStack{ID: invNewUID("stk"),
			ItemID: src.ItemID, Qty: in.qty, Locked: src.Locked})
		changed = true
		reply = stateReply(nil)
	case "invMerge":
		loc := in.loc
		if !invValidLoc(loc) {
			loc = "bag"
		}
		stacks := invStacksOf(prof, loc)
		total, lockedTotal := 0, 0
		kept := (*stacks)[:0]
		for _, s := range *stacks {
			if s.ItemID == in.itemID {
				if s.Locked {
					lockedTotal += s.Qty
				} else {
					total += s.Qty
				}
			} else {
				kept = append(kept, s)
			}
		}
		*stacks = kept
		if total > 0 {
			invAddStackLocked(prof, loc, in.itemID, total)
		}
		if lockedTotal > 0 {
			// Stack khóa giữ nguyên dạng 1 stack khóa.
			*stacks = append(*stacks, &invStack{ID: invNewUID("stk"),
				ItemID: in.itemID, Qty: lockedTotal, Locked: true})
		}
		if loc == "bag" {
			invSyncBagLocked(acc, prof)
		}
		changed = true
		reply = stateReply(nil)
	case "invExpand":
		if prof.BagExpand >= 10 {
			reply = errReply(msg.Action, "max_expand")
			break
		}
		cost := invCapacityOf(acc, prof).ExpandCost
		if acc.Cash < cost {
			reply = errReply(msg.Action, "not_enough_cash")
			break
		}
		acc.Cash -= cost
		prof.BagExpand++
		prof.log("expand", "", 1, -cost, "Mở rộng túi +10 ô", now)
		changed = true
		reply = stateReply(map[string]any{"cost": cost})
	case "invUse":
		d := invByID[in.itemID]
		if d == nil || (d.Cat != "consumable" && d.Cat != "goods") {
			reply = errReply(msg.Action, "not_usable")
			break
		}
		if invUnlockedQty(prof, "bag", d.ID) < 1 {
			reply = errReply(msg.Action, "item_locked_or_not_enough")
			break
		}
		invRemoveStackLocked(prof, "bag", d.ID, 1, false)
		invSyncBagLocked(acc, prof)
		effect := d.Effect
		if effect == "" && d.Cat == "goods" {
			effect = "xp:" + strconv.Itoa(max(5, int(d.Price/1000)))
		}
		parts := strings.Split(effect, ":")
		leveled := false
		switch {
		case len(parts) == 2 && parts[0] == "xp":
			xp, _ := strconv.Atoi(parts[1])
			leveled = addAccountXP(acc, xp)
		case len(parts) == 2 && parts[0] == "rep":
			rep, _ := strconv.ParseInt(parts[1], 10, 64)
			acc.Reputation += rep
		case len(parts) == 4 && parts[0] == "buff":
			pct, _ := strconv.ParseFloat(parts[2], 64)
			secs, _ := strconv.ParseInt(parts[3], 10, 64)
			prof.Buffs = append(invActiveBuffs(prof, now), invBuff{
				Stat: parts[1], Pct: pct, From: d.ID,
				Until: now.UnixMilli() + secs*1000})
		}
		prof.log("use", d.ID, 1, 0, effect, now)
		changed = true
		reply = stateReply(map[string]any{"effect": effect, "leveledUp": leveled,
			"level": clampLevel(acc.Level), "xp": acc.XP})
	default:
		reply = errReply(msg.Action, "unknown_action")
	}

	if changed {
		if in.txID != "" {
			if len(prof.TxIDs) > 1000 {
				prof.TxIDs = map[string]bool{}
			}
			prof.TxIDs[in.txID] = true
		}
		prof.UpdatedAt = now.UnixMilli()
		invSaveLocked()
		if !acc.ephemeral {
			h.markDirtyLocked()
		}
		// Auto-save push: tab/máy khác cùng tài khoản cập nhật ngay.
		pushes = append(pushes, h.savePushLocked(p, msg.Action)...)
		if presenceChanged {
			pushes = append(pushes, h.invPresencePushesLocked(p, prof)...)
		}
	} else {
		invSaveLocked() // đối soát có thể đã tạo instance/stack
	}
	return reply, pushes
}
