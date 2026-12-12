package main

// save_pro.go — Hệ thống lưu/load nhân vật + xe cộ + nhà cửa (2026-12-12).
// Server là nguồn chân lý tiền/kho/cấp/xe/nhà khi online. Client gửi blob
// trạng thái đầy đủ (hồ sơ, gian hàng, nhiệm vụ, cài đặt, vị trí...) qua
// action saveSync; server loại secret, ghi đè trường tiền/kho/cấp trong blob
// bằng giá trị server, khóa phiên bản (rev) chống 2 tab ghi đè nhau.
// Nhiều nhân vật/ô lưu cùng tài khoản: account giữ nhân vật đang chơi,
// Slots giữ các nhân vật còn lại + bản sao nhân vật đang chơi.

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	// Schema v3 (2026-12-12): auto-save realtime — opId chống trùng,
	// sao lưu tự động xoay vòng, push saveUpdated cho tab/máy khác.
	// Save v1/v2 cũ tự migration lên v3, không mất dữ liệu.
	saveSchemaVersion = 3
	gameVersion       = "2026.12.12-autosave1"
	maxSaveSlots      = 6
	maxBlobBytes      = 256 * 1024
	maxAutoBackups    = 8
	autoBackupEveryMs = 5 * 60 * 1000 // mốc sao lưu tự động tối thiểu 5 phút
	maxSaveOpIDs      = 200
)

type saveLogEntry struct {
	TS     int64  `json:"ts"`
	Kind   string `json:"kind"`
	Detail string `json:"detail"`
}

type vehicleState struct {
	UID         string         `json:"uid"`
	ModelID     string         `json:"modelId"`
	Name        string         `json:"name"`
	Plate       string         `json:"plate"`
	Color       string         `json:"color"`
	Fuel        float64        `json:"fuel"`       // 0..100
	Durability  float64        `json:"durability"` // 0..100
	Upgrades    map[string]int `json:"upgrades"`   // engine/brake/tire 0..5
	Accessories []string       `json:"accessories"`
	RentedUntil int64          `json:"rentedUntil,omitempty"`
	BoughtAt    int64          `json:"boughtAt"`
}

type decorItem struct {
	UID  string  `json:"uid"`
	Kind string  `json:"kind"`
	X    float64 `json:"x"` // lưới 0..11
	Y    float64 `json:"y"` // lưới 0..7
	Rot  int     `json:"rot"`
}

type houseState struct {
	Tier       string      `json:"tier"`
	WallColor  string      `json:"wallColor"`
	FloorColor string      `json:"floorColor"`
	RoofColor  string      `json:"roofColor"`
	Decor      []decorItem `json:"decor"`
	Yard       []string    `json:"yard"` // cổng/rào/đèn/cây sân/gara
	Pet        string      `json:"pet"`
	Access     string      `json:"access"` // public|friends|private
	RentRooms  int         `json:"rentRooms"`
	RentLastAt int64       `json:"rentLastAt"`
	LoanLeft   int64       `json:"loanLeft"`
	Visits     int         `json:"visits"`
	BoughtAt   int64       `json:"boughtAt"`
}

type saveSlot struct {
	ID            string           `json:"id"`
	Name          string           `json:"name"`
	Backup        bool             `json:"backup,omitempty"`
	Auto          bool             `json:"auto,omitempty"` // sao lưu tự động xoay vòng
	Char          int              `json:"char"`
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
	Blob          json.RawMessage  `json:"blob,omitempty"`
	Vehicles      []vehicleState   `json:"vehicles"`
	ActiveVehicle string           `json:"activeVehicle"`
	House         *houseState      `json:"house,omitempty"`
	SavedAt       int64            `json:"savedAt"`
	Rev           int64            `json:"rev"`
}

type vehListing struct {
	ID        string       `json:"id"`
	Seller    string       `json:"seller"`
	SellerKey string       `json:"sellerKey"`
	Vehicle   vehicleState `json:"vehicle"`
	Price     int64        `json:"price"`
	CreatedAt int64        `json:"createdAt"`
}

// ---------- Catalog xe theo cấp ----------
type vehicleModel struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Emoji      string  `json:"emoji"`
	Tier       int     `json:"tier"`
	Price      int64   `json:"price"`
	RentPerDay int64   `json:"rentPerDay"`
	LevelReq   int     `json:"levelReq"`
	Speed      float64 `json:"speed"`
	Cargo      int     `json:"cargo"`
	FuelUse    float64 `json:"fuelUse"`
	Kind       string  `json:"kind"` // carry|bike|moto|bigbike|car
	GLB        bool    `json:"glb"`
}

var vehicleCatalog = []vehicleModel{
	{"ganh-hang", "Gánh hàng rong", "🧺", 0, 0, 0, 1, 1.0, 20, 0, "carry", false},
	{"xe-dap", "Xe đạp thồ", "🚲", 1, 800000, 30000, 2, 1.5, 45, 0, "bike", false},
	{"cub-cu", "Xe Cub cũ", "🛵", 2, 4500000, 120000, 5, 2.1, 60, 0.6, "moto", false},
	{"dream-cu", "Dream cũ", "🛵", 3, 9000000, 200000, 10, 2.4, 70, 0.7, "moto", false},
	{"xe-so", "Xe số Wave", "🏍️", 4, 22000000, 400000, 18, 2.8, 85, 0.8, "moto", false},
	{"xe-ga", "Xe ga Vision", "🛵", 5, 38000000, 650000, 28, 3.1, 100, 0.9, "moto", false},
	{"con-tay", "Xe côn tay Exciter", "🏍️", 6, 55000000, 900000, 40, 3.6, 90, 1.1, "moto", false},
	{"phan-khoi-lon", "Phân khối lớn (GLB)", "🏍️", 7, 220000000, 3000000, 60, 4.6, 80, 1.8, "bigbike", true},
	{"oto-nho", "Ô tô nhỏ Morning", "🚗", 8, 380000000, 5000000, 80, 4.2, 300, 2.4, "car", false},
	{"oto-sang", "Ô tô sang Mercedes", "🚙", 9, 1800000000, 20000000, 120, 5.0, 350, 3.2, "car", false},
	{"oto-the-thao", "Siêu xe thể thao", "🏎️", 10, 6500000000, 60000000, 160, 6.2, 200, 4.5, "car", false},
}

func vehicleModelByID(id string) *vehicleModel {
	for i := range vehicleCatalog {
		if vehicleCatalog[i].ID == id {
			return &vehicleCatalog[i]
		}
	}
	return nil
}

// ---------- Catalog nhà + nội thất ----------
type houseTier struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Emoji      string `json:"emoji"`
	Price      int64  `json:"price"`
	LevelReq   int    `json:"levelReq"`
	Rooms      int    `json:"rooms"`
	Floors     int    `json:"floors"`
	Storage    int    `json:"storage"`
	DecorCap   int    `json:"decorCap"`
	RentPerDay int64  `json:"rentPerDay"`
	Style      string `json:"style"`
}

var houseCatalog = []houseTier{
	{"phong-tro", "Phòng trọ", "🚪", 3000000, 3, 1, 1, 30, 8, 0, "Bình dân"},
	{"nha-cap-4", "Nhà cấp 4", "🏠", 60000000, 15, 3, 1, 120, 24, 200000, "Truyền thống"},
	{"nha-pho", "Nhà phố", "🏘️", 450000000, 35, 5, 3, 300, 48, 900000, "Hiện đại"},
	{"san-vuon", "Nhà sân vườn", "🌳", 1200000000, 60, 6, 2, 500, 80, 2000000, "Sân vườn"},
	{"biet-thu", "Biệt thự", "🏡", 4500000000, 90, 10, 3, 1000, 140, 6000000, "Cao cấp"},
	{"co-trang", "Dinh thự cổ trang", "🏯", 9000000000, 130, 12, 3, 1500, 200, 10000000, "Cổ trang"},
	{"penthouse", "Penthouse hiện đại", "🌆", 15000000000, 170, 8, 1, 1200, 180, 14000000, "Hiện đại cao cấp"},
}

func houseTierByID(id string) *houseTier {
	for i := range houseCatalog {
		if houseCatalog[i].ID == id {
			return &houseCatalog[i]
		}
	}
	return nil
}

type furnitureKind struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Emoji  string `json:"emoji"`
	Price  int64  `json:"price"`
	Points int    `json:"points"`
}

var furnitureCatalog = []furnitureKind{
	{"giuong", "Giường", "🛏️", 2500000, 6}, {"ban", "Bàn ăn", "🍽️", 1800000, 4},
	{"ghe", "Ghế", "🪑", 600000, 2}, {"tu", "Tủ quần áo", "🗄️", 3200000, 6},
	{"bep", "Bếp", "🍳", 4500000, 8}, {"tivi", "Tivi", "📺", 6000000, 10},
	{"cay", "Cây cảnh", "🪴", 500000, 3}, {"be-ca", "Bể cá", "🐠", 2800000, 9},
	{"sofa", "Sofa", "🛋️", 5200000, 9}, {"den", "Đèn trang trí", "💡", 900000, 4},
	{"tranh", "Tranh treo tường", "🖼️", 1500000, 5}, {"dan", "Đàn piano", "🎹", 25000000, 20},
	{"ban-tho", "Bàn thờ", "🕯️", 2000000, 7}, {"quat", "Quạt trần", "🌀", 1200000, 3},
	{"may-lanh", "Máy lạnh", "❄️", 9000000, 8}, {"tu-lanh", "Tủ lạnh", "🧊", 8000000, 7},
}

var yardCatalog = []furnitureKind{
	{"cong", "Cổng sắt", "🚪", 4000000, 6}, {"rao", "Hàng rào", "🧱", 3000000, 5},
	{"den-san", "Đèn sân", "🏮", 1500000, 4}, {"cay-san", "Cây bóng mát", "🌳", 2000000, 6},
	{"gara", "Gara xe", "🅿️", 30000000, 15}, {"ho-boi", "Hồ bơi mini", "🏊", 80000000, 25},
	{"san-thuong", "Sân thượng", "🌇", 20000000, 12}, {"chuong-thu", "Chuồng thú cưng", "🐶", 2500000, 5},
}

func furnitureByID(id string) *furnitureKind {
	for i := range furnitureCatalog {
		if furnitureCatalog[i].ID == id {
			return &furnitureCatalog[i]
		}
	}
	for i := range yardCatalog {
		if yardCatalog[i].ID == id {
			return &yardCatalog[i]
		}
	}
	return nil
}

func houseScore(hs *houseState) int {
	if hs == nil {
		return 0
	}
	score := 0
	if t := houseTierByID(hs.Tier); t != nil {
		score += t.Rooms*10 + t.Floors*15
	}
	for _, d := range hs.Decor {
		if f := furnitureByID(d.Kind); f != nil {
			score += f.Points
		}
	}
	for _, y := range hs.Yard {
		if f := furnitureByID(y); f != nil {
			score += f.Points
		}
	}
	if hs.Pet != "" {
		score += 8
	}
	return score
}

// ---------- Slot helpers (dưới hub.mu) ----------

func (acc *account) logSave(kind, detail string) {
	acc.SaveLog = append(acc.SaveLog, saveLogEntry{TS: time.Now().UnixMilli(), Kind: kind, Detail: detail})
	if len(acc.SaveLog) > 100 {
		acc.SaveLog = acc.SaveLog[len(acc.SaveLog)-100:]
	}
}

// migrateBlobMap nâng blob save cũ (v1/v2) lên schema hiện tại: giữ nguyên
// mọi trường đã có, chỉ bổ sung mặc định còn thiếu. Trả schema gốc.
func migrateBlobMap(m map[string]any) int {
	from := 1
	if v, ok := m["schemaVersion"].(float64); ok && v >= 1 {
		from = int(v)
	}
	if _, ok := m["settings"]; !ok {
		m["settings"] = map[string]any{"controls": "joystick", "effects": 2,
			"quality": "auto", "joystickSize": 118}
	}
	for _, k := range []string{"questsClaimed", "achievementsClaimed", "history",
		"titleRewardsClaimed", "fashionOwned", "decors", "unlockedDistricts"} {
		if _, ok := m[k]; !ok {
			m[k] = []any{}
		}
	}
	if _, ok := m["slotId"]; !ok {
		m["slotId"] = "slot-1"
	}
	if _, ok := m["potential"]; !ok {
		m["potential"] = map[string]any{"str": 0, "vit": 0, "agi": 0, "int": 0, "luk": 0}
	}
	m["schemaVersion"] = saveSchemaVersion
	return from
}

// autoBackupLocked: sao lưu tự động xoay vòng nhiều mốc thời gian.
// force=true (trước khôi phục/chuyển nhân vật) luôn chụp; thường chỉ chụp
// khi cách mốc trước >= autoBackupEveryMs. Giữ tối đa maxAutoBackups bản
// tự động (xóa bản cũ nhất), không đụng sao lưu thủ công/nhân vật.
func (acc *account) autoBackupLocked(now time.Time, force bool) bool {
	nowMs := now.UnixMilli()
	if !force && acc.LastAutoBackupAt > 0 && nowMs-acc.LastAutoBackupAt < autoBackupEveryMs {
		return false
	}
	acc.stashActiveLocked()
	b := acc.snapshotSlotLocked(fmt.Sprintf("autobak-%d", nowMs), true)
	b.Auto = true
	acc.Slots = append(acc.Slots, b)
	acc.LastAutoBackupAt = nowMs
	// Xoay vòng: đếm bản tự động, bỏ bản cũ nhất vượt trần.
	auto := 0
	for _, s := range acc.Slots {
		if s.Auto {
			auto++
		}
	}
	if auto > maxAutoBackups {
		kept := acc.Slots[:0]
		removed := 0
		for _, s := range acc.Slots {
			if s.Auto && removed < auto-maxAutoBackups {
				removed++
				continue
			}
			kept = append(kept, s)
		}
		acc.Slots = kept
	}
	acc.logSave("autobackup", fmt.Sprintf("rev %d · Lv%d · %dđ", acc.SaveRev, acc.Level, acc.Cash))
	return true
}

// savePushLocked đẩy trạng thái save mới nhất cho các tab/máy KHÁC cùng
// tài khoản (không gửi lại người vừa thay đổi): client tự cập nhật hiển
// thị qua WS, không cần reload. Gọi dưới hub.mu.
func (h *hub) savePushLocked(p *player, kind string) []outMsg {
	acc := p.account
	var to []*player
	for _, o := range h.playersOfLocked(acc) {
		if o != p {
			to = append(to, o)
		}
	}
	if len(to) == 0 {
		return nil
	}
	return []outMsg{{to: to, payload: eventMsg(map[string]any{
		"event": "saveUpdated", "kind": kind,
		"rev": acc.SaveRev, "savedAt": time.Now().UnixMilli(),
		"schemaVersion": saveSchemaVersion, "gameVersion": gameVersion,
		"activeSlot": acc.ActiveSlot, "name": acc.Name,
		"cash": acc.Cash, "level": acc.Level, "xp": acc.XP,
		"inventory": acc.Inventory, "blob": json.RawMessage(acc.SaveBlob),
		"vehicles": acc.Vehicles, "activeVehicle": acc.ActiveVehicle,
		"house": acc.House, "friends": acc.Friends, "guild": acc.Guild,
		"couple": acc.Couple,
	})}}
}

func (acc *account) snapshotSlotLocked(id string, backup bool) saveSlot {
	inv := make(map[string]int, len(acc.Inventory))
	for k, v := range acc.Inventory {
		inv[k] = v
	}
	return saveSlot{
		ID: id, Name: acc.Name, Backup: backup, Char: acc.Char, Cash: acc.Cash,
		Inventory: inv, Revenue: acc.Revenue, Reputation: acc.Reputation,
		Level: acc.Level, XP: acc.XP, SelectedTitle: acc.SelectedTitle,
		TitleRewards: append([]string(nil), acc.TitleRewards...), Potential: acc.Potential,
		BossKills: acc.BossKills, BossBestMs: acc.BossBestMs, Blob: acc.SaveBlob,
		Vehicles:      append([]vehicleState(nil), acc.Vehicles...),
		ActiveVehicle: acc.ActiveVehicle, House: acc.House,
		SavedAt: time.Now().UnixMilli(), Rev: acc.SaveRev,
	}
}

func (acc *account) applySlotLocked(s saveSlot) {
	acc.Name, acc.Char, acc.Cash = s.Name, s.Char, s.Cash
	acc.Inventory = make(map[string]int, len(s.Inventory))
	for k, v := range s.Inventory {
		acc.Inventory[k] = v
	}
	acc.Revenue, acc.Reputation, acc.Level, acc.XP = s.Revenue, s.Reputation, s.Level, s.XP
	acc.SelectedTitle, acc.TitleRewards, acc.Potential = s.SelectedTitle, s.TitleRewards, s.Potential
	acc.BossKills, acc.BossBestMs, acc.SaveBlob = s.BossKills, s.BossBestMs, s.Blob
	acc.Vehicles = append([]vehicleState(nil), s.Vehicles...)
	acc.ActiveVehicle, acc.House = s.ActiveVehicle, s.House
	if acc.Level < 1 {
		acc.Level = 1
	}
	normalizeLevelXP(acc)
}

// ensureSlotsLocked: account cũ (trước hệ save) tự có ô lưu 1 = nhân vật hiện tại.
func (acc *account) ensureSlotsLocked() {
	if acc.ActiveSlot == "" {
		acc.ActiveSlot = "slot-1"
	}
	found := false
	for _, s := range acc.Slots {
		if s.ID == acc.ActiveSlot {
			found = true
		}
	}
	if !found {
		acc.Slots = append([]saveSlot{acc.snapshotSlotLocked(acc.ActiveSlot, false)}, acc.Slots...)
	}
	if acc.Vehicles == nil {
		acc.Vehicles = []vehicleState{{UID: "veh-ganh", ModelID: "ganh-hang", Name: "Gánh hàng của tôi",
			Plate: "", Color: "#e8572a", Fuel: 100, Durability: 100,
			Upgrades: map[string]int{}, BoughtAt: time.Now().UnixMilli()}}
		acc.ActiveVehicle = "veh-ganh"
	}
}

// stashActiveLocked ghi nhân vật đang chơi vào ô của nó trước khi chuyển/xóa.
func (acc *account) stashActiveLocked() {
	acc.ensureSlotsLocked()
	for i := range acc.Slots {
		if acc.Slots[i].ID == acc.ActiveSlot {
			acc.Slots[i] = acc.snapshotSlotLocked(acc.ActiveSlot, acc.Slots[i].Backup)
			return
		}
	}
}

func slotMeta(s saveSlot, active string) map[string]any {
	stock := 0
	for _, v := range s.Inventory {
		stock += v
	}
	return map[string]any{
		"id": s.ID, "name": s.Name, "backup": s.Backup, "auto": s.Auto, "active": s.ID == active,
		"level": s.Level, "xp": s.XP, "cash": s.Cash, "stock": stock,
		"savedAt": s.SavedAt, "rev": s.Rev, "sizeBytes": len(s.Blob),
		"vehicles": len(s.Vehicles), "houseTier": func() string {
			if s.House != nil {
				return s.House.Tier
			}
			return ""
		}(),
	}
}

// sanitizeBlob: loại secret/token đệ quy, giới hạn kích thước; trả map đã sạch.
func sanitizeBlob(raw json.RawMessage) (map[string]any, bool) {
	if len(raw) == 0 {
		return map[string]any{}, true
	}
	if len(raw) > maxBlobBytes {
		return nil, false
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return nil, false
	}
	m, ok := v.(map[string]any)
	if !ok {
		return nil, false
	}
	var clean func(x any) any
	clean = func(x any) any {
		switch t := x.(type) {
		case map[string]any:
			out := make(map[string]any, len(t))
			for k, val := range t {
				lk := strings.ToLower(k)
				if lk == "token" || strings.Contains(lk, "password") ||
					strings.Contains(lk, "secret") || strings.Contains(lk, "apikey") {
					continue
				}
				out[k] = clean(val)
			}
			return out
		case []any:
			for i := range t {
				t[i] = clean(t[i])
			}
			if len(t) > 500 {
				t = t[:500]
			}
			return t
		case string:
			if len(t) > 2000 {
				return t[:2000]
			}
			return t
		default:
			return x
		}
	}
	return clean(m).(map[string]any), true
}

// serverWinsBlob: tiền/kho/cấp trong blob bị ghi đè bằng giá trị server.
func (acc *account) serverWinsBlob(m map[string]any) json.RawMessage {
	migrateBlobMap(m)
	m["cash"] = acc.Cash
	inv := make(map[string]any, len(acc.Inventory))
	for k, v := range acc.Inventory {
		inv[k] = v
	}
	m["inventory"] = inv
	m["level"] = acc.Level
	m["xp"] = acc.XP
	m["name"] = acc.Name
	m["schemaVersion"] = saveSchemaVersion
	b, _ := json.Marshal(m)
	return b
}

func payloadMap(msg clientMsg) map[string]any {
	out := map[string]any{}
	if len(msg.Payload) > 0 {
		_ = json.Unmarshal(msg.Payload, &out)
	}
	return out
}
func pStr(m map[string]any, k string) string  { s, _ := m[k].(string); return strings.TrimSpace(s) }
func pNum(m map[string]any, k string) float64 { n, _ := m[k].(float64); return n }
func pBool(m map[string]any, k string) bool   { b, _ := m[k].(bool); return b }

// Khóa ký xuất save: file cạnh dataFile, tạo 1 lần, không gửi client.
func (h *hub) saveSignKey() []byte {
	if len(h.signKey) > 0 {
		return h.signKey
	}
	keyFile := h.dataFile + ".signkey"
	if b, err := os.ReadFile(keyFile); err == nil && len(b) >= 32 {
		h.signKey = b
		return b
	}
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	_ = os.MkdirAll(filepath.Dir(keyFile), 0o700)
	_ = os.WriteFile(keyFile, b, 0o600)
	h.signKey = b
	return b
}

// canonicalJSON: chuẩn hóa JSON (khóa sắp xếp) để chữ ký bền qua
// vòng xuất file -> đọc lại -> gửi lên (thứ tự khóa có thể đổi).
func canonicalJSON(raw []byte) []byte {
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return raw
	}
	out, err := json.Marshal(v)
	if err != nil {
		return raw
	}
	return out
}

func (h *hub) signSave(data []byte) string {
	mac := hmac.New(sha256.New, h.saveSignKey())
	mac.Write(data)
	return hex.EncodeToString(mac.Sum(nil))
}

// ---------- Dispatch save/veh/hou ----------

func (h *hub) saveProLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	acc := p.account
	acc.ensureSlotsLocked()
	pl := payloadMap(msg)
	switch msg.Action {

	case "saveList":
		acc.stashActiveLocked()
		metas := []map[string]any{}
		autoMetas := []map[string]any{}
		for _, s := range acc.Slots {
			metas = append(metas, slotMeta(s, acc.ActiveSlot))
			if s.Auto {
				autoMetas = append(autoMetas, slotMeta(s, acc.ActiveSlot))
			}
		}
		return okReply(msg.Action, map[string]any{
			"slots": metas, "autoBackups": autoMetas,
			"activeSlot": acc.ActiveSlot, "rev": acc.SaveRev,
			"schemaVersion": saveSchemaVersion, "gameVersion": gameVersion,
			"log": acc.SaveLog, "cash": acc.Cash, "level": acc.Level,
		}), nil

	case "saveSync":
		// Idempotency: retry cùng opId (mạng chập chờn) không tăng rev,
		// không ghi lại, không nhân đôi — trả đúng rev đã lưu.
		opID := pStr(pl, "opId")
		if opID != "" {
			for _, id := range acc.SaveOpIDs {
				if id == opID {
					return okReply(msg.Action, map[string]any{
						"conflict": false, "duplicate": true, "rev": acc.SaveRev,
						"savedAt": now.UnixMilli(), "cash": acc.Cash,
						"level": acc.Level, "activeSlot": acc.ActiveSlot,
						"schemaVersion": saveSchemaVersion, "gameVersion": gameVersion,
					}), nil
				}
			}
		}
		// Khóa phiên bản: tab cũ (rev nhỏ hơn server) không ghi đè.
		clientRev := int64(pNum(pl, "rev"))
		if clientRev > 0 && clientRev < acc.SaveRev {
			acc.logSave("conflict", fmt.Sprintf("tab cũ rev %d < server rev %d",
				clientRev, acc.SaveRev))
			return okReply(msg.Action, map[string]any{
				"conflict": true, "rev": acc.SaveRev, "cash": acc.Cash,
				"level": acc.Level, "xp": acc.XP, "inventory": acc.Inventory,
				"blob": json.RawMessage(acc.SaveBlob), "activeSlot": acc.ActiveSlot,
				"reason": "stale_tab", "schemaVersion": saveSchemaVersion,
				"gameVersion": gameVersion,
			}), nil
		}
		raw, _ := json.Marshal(pl["blob"])
		m, ok := sanitizeBlob(raw)
		if !ok {
			return errReply(msg.Action, "blob_invalid"), nil
		}
		if from := migrateBlobMap(m); from < saveSchemaVersion {
			acc.logSave("migration", fmt.Sprintf("blob v%d -> v%d", from, saveSchemaVersion))
		}
		acc.SaveBlob = acc.serverWinsBlob(m)
		acc.SaveRev++
		acc.stashActiveLocked()
		if opID != "" {
			acc.SaveOpIDs = append(acc.SaveOpIDs, opID)
			if len(acc.SaveOpIDs) > maxSaveOpIDs {
				acc.SaveOpIDs = acc.SaveOpIDs[len(acc.SaveOpIDs)-maxSaveOpIDs:]
			}
		}
		// Nhật ký auto-save: việc quan trọng ghi ngay, autosave thường
		// ghi tối đa 1 dòng/phút để nhật ký kiểm được mà không ngập.
		if pBool(pl, "important") || now.UnixMilli()-acc.LastSaveLogAt >= 60000 {
			acc.logSave("autosave", fmt.Sprintf("%s · rev %d",
				pStr(pl, "note"), acc.SaveRev))
			acc.LastSaveLogAt = now.UnixMilli()
		}
		acc.autoBackupLocked(now, false)
		return okReply(msg.Action, map[string]any{
			"conflict": false, "duplicate": false, "rev": acc.SaveRev,
			"savedAt": now.UnixMilli(), "cash": acc.Cash, "level": acc.Level,
			"activeSlot": acc.ActiveSlot, "schemaVersion": saveSchemaVersion,
			"gameVersion": gameVersion,
		}), h.savePushLocked(p, "saveSync")

	case "savePull":
		return okReply(msg.Action, map[string]any{
			"rev": acc.SaveRev, "cash": acc.Cash, "level": acc.Level, "xp": acc.XP,
			"inventory": acc.Inventory, "blob": json.RawMessage(acc.SaveBlob),
			"activeSlot": acc.ActiveSlot, "name": acc.Name,
			"vehicles": acc.Vehicles, "activeVehicle": acc.ActiveVehicle, "house": acc.House,
			"schemaVersion": saveSchemaVersion, "gameVersion": gameVersion,
			"savedAt": now.UnixMilli(),
		}), nil

	case "saveCreate":
		chars := 0
		for _, s := range acc.Slots {
			if !s.Backup {
				chars++
			}
		}
		if chars >= maxSaveSlots {
			return errReply(msg.Action, "slot_full"), nil
		}
		name := pStr(pl, "name")
		if name == "" || len([]rune(name)) > 24 {
			return errReply(msg.Action, "name_invalid"), nil
		}
		acc.stashActiveLocked()
		id := fmt.Sprintf("slot-%d", now.UnixMilli())
		fresh := saveSlot{
			ID: id, Name: name, Char: int(pNum(pl, "char")), Cash: startingCash,
			Inventory: map[string]int{"tra-da": 20, "banh-mi": 10, "kem-chuoi": 10, "nuoc-mia": 10},
			Level:     1, Reputation: 10, SavedAt: now.UnixMilli(),
			Vehicles: []vehicleState{{UID: "veh-ganh-" + id, ModelID: "ganh-hang",
				Name: "Gánh hàng của tôi", Color: "#e8572a", Fuel: 100, Durability: 100,
				Upgrades: map[string]int{}, BoughtAt: now.UnixMilli()}},
		}
		fresh.ActiveVehicle = fresh.Vehicles[0].UID
		acc.Slots = append(acc.Slots, fresh)
		acc.logSave("create", name)
		return okReply(msg.Action, map[string]any{"slot": slotMeta(fresh, acc.ActiveSlot)}), nil

	case "saveSwitch":
		id := pStr(pl, "id")
		acc.autoBackupLocked(now, true) // mốc trước khi chuyển nhân vật
		acc.stashActiveLocked()
		for _, s := range acc.Slots {
			if s.ID == id && !s.Backup {
				acc.applySlotLocked(s)
				acc.ActiveSlot = id
				acc.SaveRev++
				acc.stashActiveLocked()
				acc.logSave("switch", s.Name)
				p.name = acc.Name
				return okReply(msg.Action, map[string]any{
					"activeSlot": id, "rev": acc.SaveRev, "name": acc.Name,
					"cash": acc.Cash, "level": acc.Level, "xp": acc.XP,
					"inventory": acc.Inventory, "blob": json.RawMessage(acc.SaveBlob),
				}), nil
			}
		}
		return errReply(msg.Action, "slot_not_found"), nil

	case "saveDelete":
		id := pStr(pl, "id")
		if !pBool(pl, "confirm") {
			return errReply(msg.Action, "confirm_required"), nil
		}
		if id == acc.ActiveSlot {
			return errReply(msg.Action, "cannot_delete_active"), nil
		}
		for i, s := range acc.Slots {
			if s.ID == id {
				acc.Slots = append(acc.Slots[:i], acc.Slots[i+1:]...)
				acc.logSave("delete", s.Name)
				return okReply(msg.Action, map[string]any{"deleted": id}), nil
			}
		}
		return errReply(msg.Action, "slot_not_found"), nil

	case "saveBackup":
		acc.stashActiveLocked()
		id := fmt.Sprintf("backup-%d", now.UnixMilli())
		b := acc.snapshotSlotLocked(id, true)
		// Giữ tối đa 5 bản sao lưu thủ công (không đụng bản tự động).
		kept := []saveSlot{}
		backups := 0
		for _, s := range acc.Slots {
			if s.Backup && !s.Auto {
				backups++
				if backups > 4 {
					continue
				}
			}
			kept = append(kept, s)
		}
		acc.Slots = append(kept, b)
		acc.logSave("backup", acc.Name)
		return okReply(msg.Action, map[string]any{"slot": slotMeta(b, acc.ActiveSlot)}), nil

	case "saveRestore":
		id := pStr(pl, "id")
		for _, s := range acc.Slots {
			if s.ID == id {
				// Chụp mốc hiện tại trước khi khôi phục: khôi phục nhầm
				// vẫn quay lại được bằng bản tự động mới nhất.
				if s.ID != acc.ActiveSlot {
					acc.autoBackupLocked(now, true)
				}
				acc.applySlotLocked(s)
				acc.SaveRev++
				acc.stashActiveLocked()
				acc.logSave("restore", s.Name)
				p.name = acc.Name
				return okReply(msg.Action, map[string]any{
					"rev": acc.SaveRev, "cash": acc.Cash, "level": acc.Level,
					"blob": json.RawMessage(acc.SaveBlob),
				}), nil
			}
		}
		return errReply(msg.Action, "slot_not_found"), nil

	case "saveExport":
		acc.stashActiveLocked()
		id := pStr(pl, "id")
		if id == "" {
			id = acc.ActiveSlot
		}
		for _, s := range acc.Slots {
			if s.ID == id {
				export := map[string]any{
					"kind": "hangrong-save", "schemaVersion": saveSchemaVersion,
					"exportedAt": now.UnixMilli(), "slot": s,
				}
				raw0, _ := json.Marshal(export)
				raw := canonicalJSON(raw0)
				sum := sha256.Sum256(raw)
				return okReply(msg.Action, map[string]any{
					"data":     json.RawMessage(raw),
					"checksum": hex.EncodeToString(sum[:]),
					"sig":      h.signSave(raw),
				}), nil
			}
		}
		return errReply(msg.Action, "slot_not_found"), nil

	case "saveImport":
		raw0, _ := json.Marshal(pl["data"])
		raw := canonicalJSON(raw0)
		if len(raw) > maxBlobBytes*2 {
			return errReply(msg.Action, "too_large"), nil
		}
		var export struct {
			Kind          string   `json:"kind"`
			SchemaVersion int      `json:"schemaVersion"`
			Slot          saveSlot `json:"slot"`
		}
		if err := json.Unmarshal(raw, &export); err != nil || export.Kind != "hangrong-save" {
			return errReply(msg.Action, "save_invalid"), nil
		}
		if export.SchemaVersion < 1 || export.SchemaVersion > saveSchemaVersion {
			return errReply(msg.Action, "schema_unsupported"), nil
		}
		// Chữ ký server: file xuất từ server này mới giữ nguyên tiền/cấp/kho.
		// File lạ/sửa tay: nhập thành nhân vật mới, tiền/cấp/kho bị kẹp về đầu.
		signed := hmac.Equal([]byte(h.signSave(raw)), []byte(pStr(pl, "sig")))
		s := export.Slot
		if s.Name == "" || len([]rune(s.Name)) > 24 {
			return errReply(msg.Action, "name_invalid"), nil
		}
		if m, ok := sanitizeBlob(s.Blob); ok {
			// Save cũ (schema v1/v2) tự migration lên hiện tại khi nhập.
			if from := migrateBlobMap(m); from < saveSchemaVersion {
				acc.logSave("migration", fmt.Sprintf("nhập file v%d -> v%d",
					from, saveSchemaVersion))
			}
			s.Blob, _ = json.Marshal(m)
		} else {
			s.Blob = nil
		}
		if !signed {
			s.Cash, s.Level, s.XP = startingCash, 1, 0
			s.Inventory = map[string]int{"tra-da": 20, "banh-mi": 10, "kem-chuoi": 10, "nuoc-mia": 10}
			s.Vehicles, s.House, s.BossKills, s.BossBestMs = nil, nil, nil, nil
		}
		if s.Cash < 0 {
			s.Cash = 0
		}
		if s.Level < 1 {
			s.Level = 1
		}
		if s.Level > 200 {
			s.Level = 200
		}
		for k, v := range s.Inventory {
			if v < 0 || v > 100000 {
				delete(s.Inventory, k)
			}
		}
		s.ID = fmt.Sprintf("slot-%d", now.UnixMilli())
		s.Backup = false
		s.SavedAt = now.UnixMilli()
		acc.Slots = append(acc.Slots, s)
		acc.logSave("import", s.Name)
		return okReply(msg.Action, map[string]any{
			"slot": slotMeta(s, acc.ActiveSlot), "signed": signed,
			"note": map[bool]string{true: "File có chữ ký server — giữ nguyên tiền/cấp/kho.",
				false: "File không có chữ ký server — tiền/cấp/kho đặt lại mức khởi đầu để chống sửa save."}[signed],
		}), nil
	}
	return errReply(msg.Action, "unknown_action"), nil
}

func (h *hub) vehicleLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	acc := p.account
	acc.ensureSlotsLocked()
	pl := payloadMap(msg)
	findVeh := func(uid string) *vehicleState {
		for i := range acc.Vehicles {
			if acc.Vehicles[i].UID == uid {
				return &acc.Vehicles[i]
			}
		}
		return nil
	}
	state := func() map[string]any {
		return map[string]any{"catalog": vehicleCatalog, "vehicles": acc.Vehicles,
			"activeVehicle": acc.ActiveVehicle, "cash": acc.Cash, "level": acc.Level,
			"listings": h.vehListingsPublic()}
	}
	switch msg.Action {
	case "vehState":
		return okReply(msg.Action, state()), nil
	case "vehBuy", "vehRent":
		m := vehicleModelByID(pStr(pl, "modelId"))
		if m == nil {
			return errReply(msg.Action, "model_not_found"), nil
		}
		if acc.Level < m.LevelReq {
			return errReply(msg.Action, "level_required"), nil
		}
		price := m.Price
		if msg.Action == "vehRent" {
			price = m.RentPerDay
		}
		if acc.Cash < price {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		acc.Cash -= price
		v := vehicleState{
			UID: fmt.Sprintf("veh-%d", now.UnixMilli()), ModelID: m.ID,
			Name: m.Name, Plate: fmt.Sprintf("59-%c%c %03d.%02d", byte('A'+now.Unix()%26), byte('A'+now.Unix()/7%26), now.Unix()%1000, now.Unix()%100),
			Color: "#2f9e44", Fuel: 100, Durability: 100,
			Upgrades: map[string]int{}, BoughtAt: now.UnixMilli(),
		}
		if msg.Action == "vehRent" {
			v.RentedUntil = now.Add(24 * time.Hour).UnixMilli()
		}
		acc.Vehicles = append(acc.Vehicles, v)
		acc.ActiveVehicle = v.UID
		acc.SaveRev++
		acc.stashActiveLocked()
		acc.logSave("vehicle_buy", m.Name)
		out := state()
		out["vehicle"] = v
		return okReply(msg.Action, out), nil
	case "vehSelect":
		v := findVeh(pStr(pl, "uid"))
		if v == nil {
			return errReply(msg.Action, "vehicle_not_found"), nil
		}
		acc.ActiveVehicle = v.UID
		acc.SaveRev++
		acc.stashActiveLocked()
		return okReply(msg.Action, state()), nil
	case "vehUpgrade", "vehPaint", "vehRepair", "vehFuel", "vehRename", "vehAccessory":
		v := findVeh(pStr(pl, "uid"))
		if v == nil {
			return errReply(msg.Action, "vehicle_not_found"), nil
		}
		m := vehicleModelByID(v.ModelID)
		switch msg.Action {
		case "vehUpgrade":
			part := pStr(pl, "part")
			if part != "engine" && part != "brake" && part != "tire" {
				return errReply(msg.Action, "part_invalid"), nil
			}
			if v.Upgrades == nil {
				v.Upgrades = map[string]int{}
			}
			lv := v.Upgrades[part]
			if lv >= 5 {
				return errReply(msg.Action, "max_upgrade"), nil
			}
			cost := int64(float64(m.Price) * 0.08 * float64(lv+1))
			if cost < 200000 {
				cost = 200000
			}
			if acc.Cash < cost {
				return errReply(msg.Action, "not_enough_cash"), nil
			}
			acc.Cash -= cost
			v.Upgrades[part] = lv + 1
		case "vehPaint":
			c := pStr(pl, "color")
			if len(c) != 7 || c[0] != '#' {
				return errReply(msg.Action, "color_invalid"), nil
			}
			if acc.Cash < 500000 {
				return errReply(msg.Action, "not_enough_cash"), nil
			}
			acc.Cash -= 500000
			v.Color = c
		case "vehRepair":
			cost := int64((100 - v.Durability) * 20000)
			if acc.Cash < cost {
				return errReply(msg.Action, "not_enough_cash"), nil
			}
			acc.Cash -= cost
			v.Durability = 100
		case "vehFuel":
			cost := int64((100 - v.Fuel) * 15000)
			if acc.Cash < cost {
				return errReply(msg.Action, "not_enough_cash"), nil
			}
			acc.Cash -= cost
			v.Fuel = 100
		case "vehRename":
			name := pStr(pl, "name")
			if name == "" || len([]rune(name)) > 30 {
				return errReply(msg.Action, "name_invalid"), nil
			}
			v.Name = name
			if plate := pStr(pl, "plate"); plate != "" && len([]rune(plate)) <= 12 {
				v.Plate = plate
			}
		case "vehAccessory":
			accName := pStr(pl, "accessory")
			if accName == "" {
				return errReply(msg.Action, "accessory_invalid"), nil
			}
			if acc.Cash < 1000000 {
				return errReply(msg.Action, "not_enough_cash"), nil
			}
			acc.Cash -= 1000000
			v.Accessories = append(v.Accessories, accName)
		}
		acc.SaveRev++
		acc.stashActiveLocked()
		out := state()
		out["vehicle"] = *v
		return okReply(msg.Action, out), nil
	case "vehDrive":
		// Lái xe: trừ xăng/độ bền theo quãng đường, chở hàng giao tăng thu.
		v := findVeh(acc.ActiveVehicle)
		if v == nil {
			return errReply(msg.Action, "no_vehicle"), nil
		}
		m := vehicleModelByID(v.ModelID)
		dist := pNum(pl, "distance")
		if dist < 0 || dist > 5000 {
			return errReply(msg.Action, "distance_invalid"), nil
		}
		v.Fuel -= dist * m.FuelUse / 100
		if v.Fuel < 0 {
			v.Fuel = 0
		}
		v.Durability -= dist / 500
		if v.Durability < 0 {
			v.Durability = 0
		}
		earn := int64(0)
		if pBool(pl, "delivery") && dist >= 50 {
			earn = int64(float64(m.Cargo) * dist * 2)
			if earn > 2000000 {
				earn = 2000000
			}
			acc.Cash += earn
		}
		acc.SaveRev++
		acc.stashActiveLocked()
		out := state()
		out["earn"] = earn
		out["vehicle"] = *v
		return okReply(msg.Action, out), nil
	case "vehSell":
		uid := pStr(pl, "uid")
		for i, v := range acc.Vehicles {
			if v.UID == uid {
				m := vehicleModelByID(v.ModelID)
				if m.Price == 0 {
					return errReply(msg.Action, "cannot_sell"), nil
				}
				acc.Cash += int64(float64(m.Price) * 0.6 * v.Durability / 100)
				acc.Vehicles = append(acc.Vehicles[:i], acc.Vehicles[i+1:]...)
				if acc.ActiveVehicle == uid && len(acc.Vehicles) > 0 {
					acc.ActiveVehicle = acc.Vehicles[0].UID
				}
				acc.SaveRev++
				acc.stashActiveLocked()
				return okReply(msg.Action, state()), nil
			}
		}
		return errReply(msg.Action, "vehicle_not_found"), nil
	case "vehMarketSell":
		uid := pStr(pl, "uid")
		price := int64(pNum(pl, "price"))
		if price <= 0 {
			return errReply(msg.Action, "price_invalid"), nil
		}
		for i, v := range acc.Vehicles {
			if v.UID == uid {
				h.vehListings = append(h.vehListings, &vehListing{
					ID: fmt.Sprintf("vl-%d", now.UnixMilli()), Seller: acc.Name,
					SellerKey: p.accountKey, Vehicle: v, Price: price, CreatedAt: now.UnixMilli()})
				acc.Vehicles = append(acc.Vehicles[:i], acc.Vehicles[i+1:]...)
				acc.SaveRev++
				acc.stashActiveLocked()
				return okReply(msg.Action, state()), nil
			}
		}
		return errReply(msg.Action, "vehicle_not_found"), nil
	case "vehMarketBuy":
		id := pStr(pl, "id")
		for i, l := range h.vehListings {
			if l.ID == id {
				if l.SellerKey == p.accountKey {
					return errReply(msg.Action, "own_listing"), nil
				}
				if acc.Cash < l.Price {
					return errReply(msg.Action, "not_enough_cash"), nil
				}
				acc.Cash -= l.Price
				if seller := h.accounts[l.SellerKey]; seller != nil {
					seller.Cash += int64(float64(l.Price) * 0.95)
					seller.logSave("vehicle_sold", l.Vehicle.Name)
				}
				v := l.Vehicle
				v.UID = fmt.Sprintf("veh-%d", now.UnixMilli())
				acc.Vehicles = append(acc.Vehicles, v)
				h.vehListings = append(h.vehListings[:i], h.vehListings[i+1:]...)
				acc.SaveRev++
				acc.stashActiveLocked()
				return okReply(msg.Action, state()), nil
			}
		}
		return errReply(msg.Action, "listing_not_found"), nil
	case "vehMarketCancel":
		id := pStr(pl, "id")
		for i, l := range h.vehListings {
			if l.ID == id && l.SellerKey == p.accountKey {
				acc.Vehicles = append(acc.Vehicles, l.Vehicle)
				h.vehListings = append(h.vehListings[:i], h.vehListings[i+1:]...)
				acc.SaveRev++
				acc.stashActiveLocked()
				return okReply(msg.Action, state()), nil
			}
		}
		return errReply(msg.Action, "listing_not_found"), nil
	}
	return errReply(msg.Action, "unknown_action"), nil
}

func (h *hub) vehListingsPublic() []map[string]any {
	out := []map[string]any{}
	for _, l := range h.vehListings {
		out = append(out, map[string]any{"id": l.ID, "seller": l.Seller,
			"vehicle": l.Vehicle, "price": l.Price, "createdAt": l.CreatedAt})
	}
	return out
}

func (h *hub) houseLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	acc := p.account
	acc.ensureSlotsLocked()
	pl := payloadMap(msg)
	state := func() map[string]any {
		return map[string]any{"catalog": houseCatalog, "furniture": furnitureCatalog,
			"yardCatalog": yardCatalog, "house": acc.House, "score": houseScore(acc.House),
			"cash": acc.Cash, "level": acc.Level}
	}
	switch msg.Action {
	case "houState":
		return okReply(msg.Action, state()), nil
	case "houBuy":
		t := houseTierByID(pStr(pl, "tier"))
		if t == nil {
			return errReply(msg.Action, "tier_not_found"), nil
		}
		if acc.Level < t.LevelReq {
			return errReply(msg.Action, "level_required"), nil
		}
		curIdx, newIdx := -1, -1
		for i := range houseCatalog {
			if acc.House != nil && houseCatalog[i].ID == acc.House.Tier {
				curIdx = i
			}
			if houseCatalog[i].ID == t.ID {
				newIdx = i
			}
		}
		if newIdx <= curIdx {
			return errReply(msg.Action, "must_upgrade"), nil
		}
		price := t.Price
		if curIdx >= 0 {
			price -= int64(float64(houseCatalog[curIdx].Price) * 0.7)
		}
		loan := pBool(pl, "loan")
		upfront := price
		if loan {
			upfront = price / 5
		}
		if acc.Cash < upfront {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		acc.Cash -= upfront
		if acc.House == nil {
			acc.House = &houseState{WallColor: "#fff3e0", FloorColor: "#c98a4b",
				RoofColor: "#b23c14", Access: "public", BoughtAt: now.UnixMilli()}
		}
		acc.House.Tier = t.ID
		if loan {
			acc.House.LoanLeft += price - upfront
		}
		acc.SaveRev++
		acc.stashActiveLocked()
		acc.logSave("house_buy", t.Name)
		out := state()
		out["paid"] = upfront
		return okReply(msg.Action, out), nil
	case "houPaint":
		if acc.House == nil {
			return errReply(msg.Action, "no_house"), nil
		}
		for _, k := range []string{"wallColor", "floorColor", "roofColor"} {
			if c := pStr(pl, k); len(c) == 7 && c[0] == '#' {
				switch k {
				case "wallColor":
					acc.House.WallColor = c
				case "floorColor":
					acc.House.FloorColor = c
				case "roofColor":
					acc.House.RoofColor = c
				}
			}
		}
		if acc.Cash < 1000000 {
			return errReply(msg.Action, "not_enough_cash"), nil
		}
		acc.Cash -= 1000000
		acc.SaveRev++
		acc.stashActiveLocked()
		return okReply(msg.Action, state()), nil
	case "houDecorPlace", "houDecorMove", "houDecorRemove", "houYardBuy":
		if acc.House == nil {
			return errReply(msg.Action, "no_house"), nil
		}
		t := houseTierByID(acc.House.Tier)
		switch msg.Action {
		case "houDecorPlace":
			f := furnitureByID(pStr(pl, "kind"))
			if f == nil {
				return errReply(msg.Action, "furniture_not_found"), nil
			}
			if t != nil && len(acc.House.Decor) >= t.DecorCap {
				return errReply(msg.Action, "decor_full"), nil
			}
			if acc.Cash < f.Price {
				return errReply(msg.Action, "not_enough_cash"), nil
			}
			x, y := pNum(pl, "x"), pNum(pl, "y")
			if x < 0 || x > 11 || y < 0 || y > 7 {
				return errReply(msg.Action, "pos_invalid"), nil
			}
			acc.Cash -= f.Price
			acc.House.Decor = append(acc.House.Decor, decorItem{
				UID: fmt.Sprintf("dc-%d", now.UnixMilli()), Kind: f.ID, X: x, Y: y,
				Rot: int(pNum(pl, "rot")) % 4})
		case "houDecorMove":
			found := false
			for i := range acc.House.Decor {
				if acc.House.Decor[i].UID == pStr(pl, "uid") {
					x, y := pNum(pl, "x"), pNum(pl, "y")
					if x < 0 || x > 11 || y < 0 || y > 7 {
						return errReply(msg.Action, "pos_invalid"), nil
					}
					acc.House.Decor[i].X, acc.House.Decor[i].Y = x, y
					acc.House.Decor[i].Rot = int(pNum(pl, "rot")) % 4
					found = true
				}
			}
			if !found {
				return errReply(msg.Action, "decor_not_found"), nil
			}
		case "houDecorRemove":
			found := false
			for i, d := range acc.House.Decor {
				if d.UID == pStr(pl, "uid") {
					if f := furnitureByID(d.Kind); f != nil {
						acc.Cash += int64(float64(f.Price) * 0.5)
					}
					acc.House.Decor = append(acc.House.Decor[:i], acc.House.Decor[i+1:]...)
					found = true
				}
			}
			if !found {
				return errReply(msg.Action, "decor_not_found"), nil
			}
		case "houYardBuy":
			f := furnitureByID(pStr(pl, "kind"))
			if f == nil {
				return errReply(msg.Action, "furniture_not_found"), nil
			}
			for _, y := range acc.House.Yard {
				if y == f.ID {
					return errReply(msg.Action, "already_owned"), nil
				}
			}
			if acc.Cash < f.Price {
				return errReply(msg.Action, "not_enough_cash"), nil
			}
			acc.Cash -= f.Price
			acc.House.Yard = append(acc.House.Yard, f.ID)
		}
		acc.SaveRev++
		acc.stashActiveLocked()
		return okReply(msg.Action, state()), nil
	case "houSettings":
		if acc.House == nil {
			return errReply(msg.Action, "no_house"), nil
		}
		if a := pStr(pl, "access"); a == "public" || a == "friends" || a == "private" {
			acc.House.Access = a
		}
		if pet := pStr(pl, "pet"); pet != "" && len([]rune(pet)) <= 20 {
			if acc.House.Pet == "" {
				if acc.Cash < 2000000 {
					return errReply(msg.Action, "not_enough_cash"), nil
				}
				acc.Cash -= 2000000
			}
			acc.House.Pet = pet
		}
		t := houseTierByID(acc.House.Tier)
		rooms := int(pNum(pl, "rentRooms"))
		if t != nil && rooms >= 0 && rooms < t.Rooms {
			acc.House.RentRooms = rooms
		}
		acc.SaveRev++
		acc.stashActiveLocked()
		return okReply(msg.Action, state()), nil
	case "houCollectRent":
		if acc.House == nil {
			return errReply(msg.Action, "no_house"), nil
		}
		t := houseTierByID(acc.House.Tier)
		if t == nil || acc.House.RentRooms == 0 {
			return errReply(msg.Action, "no_rent_rooms"), nil
		}
		days := float64(now.UnixMilli()-acc.House.RentLastAt) / 86400000
		if acc.House.RentLastAt == 0 {
			days = 1
		}
		if days > 7 {
			days = 7
		}
		earn := int64(float64(t.RentPerDay) * float64(acc.House.RentRooms) * days)
		// Trả góp tự trừ 30% tiền thuê.
		if acc.House.LoanLeft > 0 {
			pay := earn * 3 / 10
			if pay > acc.House.LoanLeft {
				pay = acc.House.LoanLeft
			}
			acc.House.LoanLeft -= pay
			earn -= pay
		}
		acc.Cash += earn
		acc.House.RentLastAt = now.UnixMilli()
		acc.SaveRev++
		acc.stashActiveLocked()
		out := state()
		out["earn"] = earn
		return okReply(msg.Action, out), nil
	case "houVisit", "houShowcase":
		type row struct {
			name  string
			hs    *houseState
			level int
		}
		rows := []row{}
		for _, a := range h.accounts {
			if a.House != nil && a.House.Access != "private" {
				rows = append(rows, row{a.Name, a.House, a.Level})
			}
		}
		sort.Slice(rows, func(i, j int) bool { return houseScore(rows[i].hs) > houseScore(rows[j].hs) })
		if msg.Action == "houShowcase" {
			out := []map[string]any{}
			for _, r := range rows {
				out = append(out, map[string]any{"name": r.name, "level": r.level,
					"tier": r.hs.Tier, "score": houseScore(r.hs), "visits": r.hs.Visits,
					"decor": len(r.hs.Decor)})
			}
			return okReply(msg.Action, map[string]any{"houses": out}), nil
		}
		target := pStr(pl, "target")
		for _, r := range rows {
			if r.name == target {
				r.hs.Visits++
				return okReply(msg.Action, map[string]any{
					"name": r.name, "level": r.level, "house": r.hs,
					"score": houseScore(r.hs)}), nil
			}
		}
		return errReply(msg.Action, "house_not_found"), nil
	}
	return errReply(msg.Action, "unknown_action"), nil
}
