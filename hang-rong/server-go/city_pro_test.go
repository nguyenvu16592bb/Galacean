package main

// Test City Pro (city_pro.go): catalog/state 15 khu, mở khóa cộng
// đồng + cá nhân, sạp mua/thuê/đặt/nâng cấp/style/giá/tồn kho thật/
// mẫu/khuyến mãi/combo/thống kê, Build Mode + vùng cấm + undo/redo/
// layout, khách NPC tick + mua trực tiếp (giao dịch thật, chống farm/
// tự mua/cùng IP), nhập sỉ, chế biến, giao hàng, nhiệm vụ, vote/thi
// đua/xếp hạng, sự kiện/thời tiết, nhân viên, admin key + audit,
// lưu bền CITY_DATA_FILE, dispatch qua socialLocked.

import (
	"encoding/json"
	mrand "math/rand"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// 2026-06-15 03:00 UTC = 10:00 VN (ban ngày, mùa hè, sự kiện Hè).
var ctT0 = time.Date(2026, 6, 15, 3, 0, 0, 0, time.UTC)

func ctTestHub(t *testing.T) *hub {
	t.Helper()
	t.Setenv("CITY_DATA_FILE", filepath.Join(t.TempDir(), "city.json"))
	t.Setenv("CITY_ADMIN_KEY", "")
	ctResetForTest()
	t.Cleanup(ctResetForTest)
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	h.rng = mrand.New(mrand.NewSource(7))
	return h
}

func ctTestPlayer(h *hub, name string, cash int64, level int) *player {
	p := addSocialPlayer(h, "p-"+name, "key-"+name, name, "street", cash)
	p.account.Level = level
	return p
}

func doCt(t *testing.T, h *hub, p *player, action string,
	payload map[string]any, now time.Time) map[string]any {
	t.Helper()
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	reply, _ := h.cityLocked(p, clientMsg{Action: action, Payload: raw}, now)
	return reply
}

func ctOK(t *testing.T, reply map[string]any, what string) map[string]any {
	t.Helper()
	if ok, _ := reply["ok"].(bool); !ok {
		t.Fatalf("%s phải ok, được %v", what, reply)
	}
	return reply
}

func ctErr(t *testing.T, reply map[string]any, reason, what string) {
	t.Helper()
	if ok, _ := reply["ok"].(bool); ok || reply["reason"] != reason {
		t.Fatalf("%s phải lỗi %s, được %v", what, reason, reply)
	}
}

func ctStallID(t *testing.T, reply map[string]any) string {
	t.Helper()
	stall, _ := reply["stall"].(map[string]any)
	id, _ := stall["id"].(string)
	if id == "" {
		t.Fatalf("reply không có stall id: %v", reply)
	}
	return id
}

// ctSetupOpenStall: mua sạp ăn ở hang-rong, đặt, nhập kho, lên hàng,
// đặt giá, mở bán. Trả stallID.
func ctSetupOpenStall(t *testing.T, h *hub, p *player, price int64, stockQty int, now time.Time) string {
	t.Helper()
	r := ctOK(t, doCt(t, h, p, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "an", "txId": "buy-" + p.name}, now), "ctStallBuy")
	id := ctStallID(t, r)
	ctOK(t, doCt(t, h, p, "ctStallPlace", map[string]any{
		"stallId": id, "x": 20.0, "z": 35.0}, now), "ctStallPlace")
	ctOK(t, doCt(t, h, p, "ctWholesale", map[string]any{
		"itemId": "banh-mi", "qty": stockQty, "txId": "ws-" + p.name}, now), "ctWholesale")
	ctOK(t, doCt(t, h, p, "ctStallStock", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": stockQty,
		"txId": "stock-" + p.name}, now), "ctStallStock")
	ctOK(t, doCt(t, h, p, "ctStallPrice", map[string]any{
		"stallId": id, "itemId": "banh-mi", "price": price}, now), "ctStallPrice")
	ctOK(t, doCt(t, h, p, "ctStallOpen", map[string]any{
		"stallId": id, "open": true}, now), "ctStallOpen")
	return id
}

func TestCtCatalogStateWeatherRankings(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 5000000, 10)

	r := ctOK(t, doCt(t, h, p, "ctCatalog", nil, ctT0), "ctCatalog")
	catalog := r["catalog"].(map[string]any)
	if got := len(catalog["districts"].([]map[string]any)); got != 15 {
		t.Fatalf("catalog phải có 15 khu, được %d", got)
	}
	if got := len(catalog["stallFeatures"].([]string)); got != 30 {
		t.Fatalf("sạp phải có 30 tính năng, được %d", got)
	}
	cats := map[string]bool{}
	for _, g := range catalog["goods"].([]map[string]any) {
		cats[g["category"].(string)] = true
	}
	for _, want := range []string{"rau", "an", "hoa", "quan-ao", "ca", "phu-kien"} {
		if !cats[want] {
			t.Fatalf("catalog thiếu loại hàng %s", want)
		}
	}

	r = ctOK(t, doCt(t, h, p, "ctState", nil, ctT0), "ctState")
	if got := len(r["districts"].([]map[string]any)); got != 15 {
		t.Fatalf("ctState phải có 15 khu, được %d", got)
	}
	weather := r["weather"].(map[string]any)
	if weather["phase"] != "day" || weather["season"] != "summer" {
		t.Fatalf("thời tiết/pha/mùa sai: %v", weather)
	}
	event := r["event"].(map[string]any)
	if event["active"] != true || event["id"] != "he" {
		t.Fatalf("tháng 6 phải có sự kiện Hè: %v", event)
	}
	if got := len(r["deliveryOffers"].([]map[string]any)); got != 6 {
		t.Fatalf("phải có 6 đơn giao hàng/ngày, được %d", got)
	}

	ctOK(t, doCt(t, h, p, "ctWeather", nil, ctT0), "ctWeather")
	r = ctOK(t, doCt(t, h, p, "ctRankings", map[string]any{"category": "districts"}, ctT0), "ctRankings")
	if got := len(r["rankings"].(map[string]any)["rows"].([]map[string]any)); got != 15 {
		t.Fatalf("xếp hạng khu phải 15 dòng, được %d", got)
	}
	ctOK(t, doCt(t, h, p, "ctStats", nil, ctT0), "ctStats")
	ctErr(t, doCt(t, h, p, "ctKhongCo", nil, ctT0), "unknown_action", "action lạ")
}

func TestCtDistrictUnlockCommunity(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 5000000, 1)

	// Khu chưa mở cộng đồng + khu lạ.
	ctErr(t, doCt(t, h, p, "ctDistrictUnlock",
		map[string]any{"district": "am-thuc", "txId": "u1"}, ctT0),
		"community_locked", "mở khu chưa đủ tiến trình")
	ctErr(t, doCt(t, h, p, "ctDistrictUnlock",
		map[string]any{"district": "khong-co", "txId": "u2"}, ctT0),
		"invalid_district", "khu lạ")

	// Đóng góp 500k = 500 điểm = đúng target am-thuc -> mở cộng đồng.
	r := ctOK(t, doCt(t, h, p, "ctCommunityContrib", map[string]any{
		"district": "am-thuc", "amount": 500000, "txId": "c1"}, ctT0), "contrib")
	if r["justUnlocked"] != true || p.account.Cash != 4500000 {
		t.Fatalf("contrib/mở khóa sai: %v cash=%d", r, p.account.Cash)
	}
	// Tx trùng: không trừ tiền lần hai.
	r = ctOK(t, doCt(t, h, p, "ctCommunityContrib", map[string]any{
		"district": "am-thuc", "amount": 500000, "txId": "c1"}, ctT0), "contrib trùng")
	if r["duplicate"] != true || p.account.Cash != 4500000 {
		t.Fatalf("tx trùng phải duplicate không trừ tiền: %v cash=%d", r, p.account.Cash)
	}
	// Cấp 1 < 3: chưa mở cá nhân được.
	ctErr(t, doCt(t, h, p, "ctDistrictUnlock",
		map[string]any{"district": "am-thuc", "txId": "u3"}, ctT0),
		"level_too_low", "cấp thấp")
	p.account.Level = 5
	r = ctOK(t, doCt(t, h, p, "ctDistrictUnlock",
		map[string]any{"district": "am-thuc", "txId": "u4"}, ctT0), "unlock")
	if p.account.Cash != 4400000 {
		t.Fatalf("phí mở khu 100k trừ sai: cash=%d", p.account.Cash)
	}
	ctErr(t, doCt(t, h, p, "ctDistrictUnlock",
		map[string]any{"district": "am-thuc", "txId": "u5"}, ctT0),
		"already_unlocked", "mở lại")

	// Thiếu tiền đóng góp / số tiền sai.
	poor := ctTestPlayer(h, "Ngheo", 1000, 1)
	ctErr(t, doCt(t, h, poor, "ctCommunityContrib", map[string]any{
		"district": "hoa", "amount": 500000, "txId": "c9"}, ctT0),
		"insufficient_cash", "contrib thiếu tiền")
	ctErr(t, doCt(t, h, p, "ctCommunityContrib", map[string]any{
		"district": "hoa", "amount": 0, "txId": "c10"}, ctT0),
		"invalid_amount", "contrib 0")
}

func TestCtStallLifecycle(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 10000000, 10)

	// Thiếu txId / loại sai / khu chưa mở / thiếu tiền.
	ctErr(t, doCt(t, h, p, "ctStallBuy",
		map[string]any{"district": "hang-rong", "kind": "an"}, ctT0),
		"tx_required", "mua sạp thiếu txId")
	ctErr(t, doCt(t, h, p, "ctStallBuy",
		map[string]any{"district": "hang-rong", "kind": "xyz", "txId": "b0"}, ctT0),
		"invalid_kind", "loại sạp sai")
	ctErr(t, doCt(t, h, p, "ctStallBuy",
		map[string]any{"district": "vip", "kind": "an", "txId": "b0b"}, ctT0),
		"community_locked", "mua sạp khu VIP chưa mở")
	poor := ctTestPlayer(h, "Ngheo", 1000, 10)
	ctErr(t, doCt(t, h, poor, "ctStallBuy",
		map[string]any{"district": "hang-rong", "kind": "an", "txId": "bp"}, ctT0),
		"insufficient_cash", "mua sạp thiếu tiền")

	r := ctOK(t, doCt(t, h, p, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "an", "txId": "b1"}, ctT0), "buy")
	id := ctStallID(t, r)
	if r["cost"] != int64(400000) || p.account.Cash != 9600000 {
		t.Fatalf("giá mua sạp ăn bậc1 phải 400k: %v cash=%d", r["cost"], p.account.Cash)
	}
	r = ctOK(t, doCt(t, h, p, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "an", "txId": "b1"}, ctT0), "buy trùng tx")
	if r["duplicate"] != true || p.account.Cash != 9600000 {
		t.Fatalf("mua trùng tx không được trừ tiền: %v", r)
	}

	// Vị trí cấm: đường dọc x=50, spawn tâm, công trình góc, ngoài biên.
	for _, tc := range []struct {
		x, z   float64
		reason string
	}{
		{50, 20, "forbidden_road"}, {20, 50, "forbidden_road"},
		{50, 50, "forbidden_spawn"}, {15, 15, "forbidden_building"},
		{200, 20, "out_of_bounds"}, {1, 35, "out_of_bounds"},
	} {
		ctErr(t, doCt(t, h, p, "ctStallPlace", map[string]any{
			"stallId": id, "x": tc.x, "z": tc.z}, ctT0), tc.reason, "đặt sạp vị trí cấm")
	}
	ctOK(t, doCt(t, h, p, "ctStallPlace", map[string]any{
		"stallId": id, "x": 20.0, "z": 35.0, "rot": 90.0}, ctT0), "place")
	// Sạp thứ hai đặt chồng vị trí -> occupied.
	r = ctOK(t, doCt(t, h, p, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "rau", "txId": "b2"}, ctT0), "buy2")
	id2 := ctStallID(t, r)
	ctErr(t, doCt(t, h, p, "ctStallPlace", map[string]any{
		"stallId": id2, "x": 21.0, "z": 35.0}, ctT0),
		"position_occupied", "đặt chồng sạp")
	ctOK(t, doCt(t, h, p, "ctStallMove", map[string]any{
		"stallId": id, "x": 30.0, "z": 35.0}, ctT0), "move")
	ctOK(t, doCt(t, h, p, "ctStallRotate", map[string]any{
		"stallId": id, "rot": 450.0}, ctT0), "rotate")
	// Người khác không sửa sạp của mình được.
	other := ctTestPlayer(h, "Binh", 1000000, 10)
	ctErr(t, doCt(t, h, other, "ctStallMove", map[string]any{
		"stallId": id, "x": 35.0, "z": 35.0}, ctT0), "not_owner", "sửa sạp người khác")

	// Nâng cấp + style.
	r = ctOK(t, doCt(t, h, p, "ctStallUpgrade", map[string]any{
		"stallId": id, "txId": "up1"}, ctT0), "upgrade")
	if r["cost"] != int64(200000) {
		t.Fatalf("nâng cấp 1->2 phải 200k: %v", r["cost"])
	}
	r = ctOK(t, doCt(t, h, p, "ctStallStyle", map[string]any{
		"stallId": id, "color": "xanh", "roof": "mai-la", "sign": "den-led",
		"light": "den-long", "ads": "bang-nho", "cabinet": "kinh",
		"shelf": "sat", "tableChair": "nhua", "name": "Sạp An Ngon",
		"txId": "st1"}, ctT0), "style")
	wantStyle := int64(50000 + 80000 + 200000 + 120000 + 50000 + 200000 + 100000 + 80000)
	if r["cost"] != wantStyle {
		t.Fatalf("chi phí style sai: được %v muốn %d", r["cost"], wantStyle)
	}
	ctErr(t, doCt(t, h, p, "ctStallStyle", map[string]any{
		"stallId": id, "color": "cau-vong", "txId": "st2"}, ctT0),
		"bad_style", "style lạ")

	// Giá + tồn kho thật từ inventory (mặc định 10 bánh mì).
	ctErr(t, doCt(t, h, p, "ctStallPrice", map[string]any{
		"stallId": id, "itemId": "banh-mi", "price": 999999}, ctT0),
		"invalid_price", "giá quá cao")
	ctErr(t, doCt(t, h, p, "ctStallPrice", map[string]any{
		"stallId": id, "itemId": "hoa-tuoi", "price": 10000}, ctT0),
		"invalid_category", "giá sai loại sạp")
	ctOK(t, doCt(t, h, p, "ctStallPrice", map[string]any{
		"stallId": id, "itemId": "banh-mi", "price": 12000}, ctT0), "price")
	ctErr(t, doCt(t, h, p, "ctStallStock", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 100, "txId": "sk0"}, ctT0),
		"insufficient_inventory", "lên hàng quá kho")
	ctOK(t, doCt(t, h, p, "ctStallStock", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 8, "txId": "sk1"}, ctT0), "stock in")
	if p.account.Inventory["banh-mi"] != 2 {
		t.Fatalf("lên hàng phải trừ kho thật: còn %d", p.account.Inventory["banh-mi"])
	}
	ctOK(t, doCt(t, h, p, "ctStallStock", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 3, "mode": "out",
		"txId": "sk2"}, ctT0), "stock out")
	if p.account.Inventory["banh-mi"] != 5 {
		t.Fatalf("rút hàng phải cộng kho: còn %d", p.account.Inventory["banh-mi"])
	}
	ctErr(t, doCt(t, h, p, "ctStallStock", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 99, "mode": "out",
		"txId": "sk3"}, ctT0), "insufficient_stock", "rút quá tồn sạp")

	// Mở bán + mẫu + khuyến mãi + combo + thống kê.
	ctOK(t, doCt(t, h, p, "ctStallOpen", map[string]any{
		"stallId": id, "open": true}, ctT0), "open")
	ctOK(t, doCt(t, h, p, "ctStallTemplateSave", map[string]any{
		"stallId": id, "template": "mau1"}, ctT0), "template save")
	ctOK(t, doCt(t, h, p, "ctStallPrice", map[string]any{
		"stallId": id, "itemId": "banh-mi", "price": 14000}, ctT0), "price đổi")
	r = ctOK(t, doCt(t, h, p, "ctStallTemplateLoad", map[string]any{
		"stallId": id, "template": "mau1", "txId": "tl1"}, ctT0), "template load")
	stock := r["stall"].(map[string]any)["stock"].([]map[string]any)
	if len(stock) != 1 || stock[0]["price"] != int64(12000) {
		t.Fatalf("mẫu phải khôi phục giá 12000: %v", stock)
	}
	ctErr(t, doCt(t, h, p, "ctStallTemplateLoad", map[string]any{
		"stallId": id, "template": "khong-co", "txId": "tl2"}, ctT0),
		"template_not_found", "mẫu không có")
	r = ctOK(t, doCt(t, h, p, "ctStallPromo", map[string]any{
		"stallId": id, "promoPct": 20, "days": 1, "txId": "pr1"}, ctT0), "promo")
	if r["cost"] != int64(40000) {
		t.Fatalf("phí promo 20%%/1 ngày phải 40k: %v", r["cost"])
	}
	ctErr(t, doCt(t, h, p, "ctStallPromo", map[string]any{
		"stallId": id, "promoPct": 99, "txId": "pr2"}, ctT0),
		"invalid_promo", "promo quá trần")
	ctOK(t, doCt(t, h, p, "ctStallCombo", map[string]any{
		"stallId": id, "comboItems": []string{"banh-mi", "tra-da"},
		"comboPct": 10}, ctT0), "combo")
	ctErr(t, doCt(t, h, p, "ctStallCombo", map[string]any{
		"stallId": id, "comboItems": []string{"banh-mi"}, "comboPct": 10}, ctT0),
		"combo_too_small", "combo 1 món")
	r = ctOK(t, doCt(t, h, p, "ctStallStats", map[string]any{"stallId": id}, ctT0), "stall stats")
	if r["rank"] == nil || r["history"] == nil {
		t.Fatalf("thống kê sạp thiếu rank/history: %v", r)
	}
}

func TestCtStallRentExpiryAndLimit(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 10000000, 10)

	r := ctOK(t, doCt(t, h, p, "ctStallRent", map[string]any{
		"district": "hang-rong", "kind": "an", "txId": "r1"}, ctT0), "rent")
	id := ctStallID(t, r)
	if r["cost"] != int64(48000) { // 12% của 400k
		t.Fatalf("thuê sạp phải 48k: %v", r["cost"])
	}
	// Gia hạn.
	r = ctOK(t, doCt(t, h, p, "ctStallRent", map[string]any{
		"stallId": id, "txId": "r2"}, ctT0), "rent renew")
	if r["renewed"] != true {
		t.Fatalf("gia hạn thuê sai: %v", r)
	}
	ctOK(t, doCt(t, h, p, "ctStallPlace", map[string]any{
		"stallId": id, "x": 20.0, "z": 35.0}, ctT0), "place")
	ctOK(t, doCt(t, h, p, "ctStallStock", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 5, "txId": "sk1"}, ctT0), "stock")
	// 15 ngày sau (thuê 2 kỳ = 14 ngày): hết hạn, không mở được.
	later := ctT0.Add(15 * 24 * time.Hour)
	ctErr(t, doCt(t, h, p, "ctStallOpen", map[string]any{
		"stallId": id, "open": true}, later), "rent_expired", "mở sạp hết hạn thuê")
	// Gia hạn rồi mở được.
	ctOK(t, doCt(t, h, p, "ctStallRent", map[string]any{
		"stallId": id, "txId": "r3"}, later), "rent renew sau hết hạn")
	ctOK(t, doCt(t, h, p, "ctStallOpen", map[string]any{
		"stallId": id, "open": true}, later), "open sau gia hạn")

	// Trần 3 sạp/người.
	ctOK(t, doCt(t, h, p, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "rau", "txId": "b2"}, ctT0), "buy2")
	ctOK(t, doCt(t, h, p, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "hoa", "txId": "b3"}, ctT0), "buy3")
	ctErr(t, doCt(t, h, p, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "ca", "txId": "b4"}, ctT0),
		"stall_limit", "sạp thứ 4")

	// Mở sạp chưa đặt / không hàng.
	q := ctTestPlayer(h, "Binh", 10000000, 10)
	r = ctOK(t, doCt(t, h, q, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "an", "txId": "qb1"}, ctT0), "q buy")
	qid := ctStallID(t, r)
	ctErr(t, doCt(t, h, q, "ctStallOpen", map[string]any{
		"stallId": qid, "open": true}, ctT0), "not_placed", "mở sạp chưa đặt")
	ctOK(t, doCt(t, h, q, "ctStallPlace", map[string]any{
		"stallId": qid, "x": 70.0, "z": 35.0}, ctT0), "q place")
	ctErr(t, doCt(t, h, q, "ctStallOpen", map[string]any{
		"stallId": qid, "open": true}, ctT0), "no_stock", "mở sạp trống")
}

func TestCtStallStockCaps(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 10000000, 10)
	r := ctOK(t, doCt(t, h, p, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "an", "txId": "b1"}, ctT0), "buy")
	id := ctStallID(t, r)
	// Cấp 1: tối đa 100 tồn, 6 mặt hàng.
	p.account.Inventory["banh-mi"] = 300
	ctErr(t, doCt(t, h, p, "ctStallStock", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 101, "txId": "s0"}, ctT0),
		"stall_stock_full", "tồn quá sức chứa")
	items := []string{"banh-mi", "hu-tieu", "tra-da", "nuoc-mia", "xoi", "ca-phe"}
	for i, item := range items {
		p.account.Inventory[item] = 5
		ctOK(t, doCt(t, h, p, "ctStallStock", map[string]any{
			"stallId": id, "itemId": item, "qty": 5,
			"txId": "s" + string(rune('1'+i))}, ctT0), "stock "+item)
	}
	p.account.Inventory["kem-chuoi"] = 5
	ctErr(t, doCt(t, h, p, "ctStallStock", map[string]any{
		"stallId": id, "itemId": "kem-chuoi", "qty": 5, "txId": "s9"}, ctT0),
		"stall_slots_full", "mặt hàng thứ 7")
}

func TestCtBuildMode(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 10000000, 10)

	ctErr(t, doCt(t, h, p, "ctBuildUndo", nil, ctT0), "nothing_to_undo", "undo trống")
	ctErr(t, doCt(t, h, p, "ctBuildPlace", map[string]any{
		"buildKind": "khong-co", "district": "hang-rong", "x": 20.0, "z": 35.0,
		"txId": "bd0"}, ctT0), "invalid_build_kind", "vật lạ")
	ctErr(t, doCt(t, h, p, "ctBuildPlace", map[string]any{
		"buildKind": "den-duong", "district": "am-thuc", "x": 140.0, "z": 35.0,
		"txId": "bd0b"}, ctT0), "district_locked", "build khu chưa mở")
	ctErr(t, doCt(t, h, p, "ctBuildPlace", map[string]any{
		"buildKind": "den-duong", "district": "hang-rong", "x": 50.0, "z": 20.0,
		"txId": "bd0c"}, ctT0), "forbidden_road", "build trên đường")
	ctErr(t, doCt(t, h, p, "ctBuildPlace", map[string]any{
		"buildKind": "den-duong", "district": "hang-rong", "x": 50.0, "z": 50.0,
		"txId": "bd0d"}, ctT0), "forbidden_spawn", "build tại spawn")
	ctErr(t, doCt(t, h, p, "ctBuildPlace", map[string]any{
		"buildKind": "den-duong", "district": "hang-rong", "x": 15.0, "z": 15.0,
		"txId": "bd0e"}, ctT0), "forbidden_building", "build chồng công trình")

	r := ctOK(t, doCt(t, h, p, "ctBuildPlace", map[string]any{
		"buildKind": "den-duong", "district": "hang-rong", "x": 20.0, "z": 35.0,
		"txId": "bd1"}, ctT0), "build place")
	objID := r["objectId"].(string)
	if r["cost"] != int64(80000) || p.account.Cash != 9920000 {
		t.Fatalf("đặt đèn đường phải trừ 80k: %v cash=%d", r["cost"], p.account.Cash)
	}
	ctErr(t, doCt(t, h, p, "ctBuildPlace", map[string]any{
		"buildKind": "chau-hoa", "district": "hang-rong", "x": 20.0, "z": 35.0,
		"txId": "bd2"}, ctT0), "position_occupied", "build chồng vật")
	ctOK(t, doCt(t, h, p, "ctBuildMove", map[string]any{
		"objectId": objID, "x": 25.0, "z": 35.0}, ctT0), "build move")
	ctOK(t, doCt(t, h, p, "ctBuildRotate", map[string]any{
		"objectId": objID, "rot": 45.0}, ctT0), "build rotate")
	ctErr(t, doCt(t, h, p, "ctBuildScale", map[string]any{
		"objectId": objID, "scale": 3.0}, ctT0), "invalid_scale", "scale quá lớn")
	ctOK(t, doCt(t, h, p, "ctBuildScale", map[string]any{
		"objectId": objID, "scale": 1.5}, ctT0), "build scale")
	// Undo lùi scale, redo áp lại.
	r = ctOK(t, doCt(t, h, p, "ctBuildUndo", nil, ctT0), "undo")
	build := r["me"].(map[string]any)["build"].([]map[string]any)
	if build[0]["scale"] != 1.0 {
		t.Fatalf("undo phải lùi scale về 1: %v", build)
	}
	r = ctOK(t, doCt(t, h, p, "ctBuildRedo", nil, ctT0), "redo")
	build = r["me"].(map[string]any)["build"].([]map[string]any)
	if build[0]["scale"] != 1.5 {
		t.Fatalf("redo phải áp scale 1.5: %v", build)
	}
	// Lưu layout, gỡ vật (hoàn 50%), tải layout (trả lại tiền vật thiếu).
	ctOK(t, doCt(t, h, p, "ctBuildSave", map[string]any{"layout": "goc-pho"}, ctT0), "build save")
	r = ctOK(t, doCt(t, h, p, "ctBuildRemove", map[string]any{
		"objectId": objID, "txId": "bd3"}, ctT0), "build remove")
	if r["refund"] != int64(40000) {
		t.Fatalf("gỡ vật hoàn 50%% = 40k: %v", r["refund"])
	}
	cashBefore := p.account.Cash
	r = ctOK(t, doCt(t, h, p, "ctBuildLoad", map[string]any{
		"layout": "goc-pho", "txId": "bd4"}, ctT0), "build load")
	if r["cost"] != int64(80000) || p.account.Cash != cashBefore-80000 {
		t.Fatalf("tải layout phải trả tiền vật chưa sở hữu: %v", r)
	}
	ctErr(t, doCt(t, h, p, "ctBuildLoad", map[string]any{
		"layout": "khong-co", "txId": "bd5"}, ctT0), "layout_not_found", "layout lạ")
	ctErr(t, doCt(t, h, p, "ctBuildRemove", map[string]any{
		"objectId": "khong-co", "txId": "bd6"}, ctT0), "object_not_found", "gỡ vật lạ")

	// Trần số vật (đặt thẳng vào store cho nhanh).
	ctMu.Lock()
	cp := ctData.Players[p.accountKey]
	for len(cp.Build) < ctCfg.MaxBuildObjects {
		cp.Build = append(cp.Build, ctBuildObject{
			ID: randID("ct-obj-"), Kind: "chau-hoa", District: "hang-rong",
			X: 60, Z: 60, Scale: 1})
	}
	ctMu.Unlock()
	ctErr(t, doCt(t, h, p, "ctBuildPlace", map[string]any{
		"buildKind": "chau-hoa", "district": "hang-rong", "x": 70.0, "z": 35.0,
		"txId": "bd7"}, ctT0), "build_limit", "vượt trần vật build")
}

func TestCtNpcTickRealSales(t *testing.T) {
	h := ctTestHub(t)
	owner := ctTestPlayer(h, "An", 10000000, 10)
	id := ctSetupOpenStall(t, h, owner, 5000, 50, ctT0)
	_ = id
	cashBefore := owner.account.Cash

	r := ctOK(t, doCt(t, h, owner, "ctNpcTick", nil, ctT0), "npc tick")
	sales := r["sales"].([]map[string]any)
	if len(sales) == 0 {
		t.Fatalf("giá hời phải có khách mua: %v", r)
	}
	var amount int64
	var qty int
	for _, s := range sales {
		amount += s["amount"].(int64)
		qty += s["qty"].(int)
		if s["unitPrice"] != int64(5000) {
			t.Fatalf("giá bán phải đúng giá sạp 5000: %v", s)
		}
	}
	if owner.account.Cash != cashBefore+amount {
		t.Fatalf("tiền chủ sạp phải tăng đúng doanh thu: %d -> %d, sales=%d",
			cashBefore, owner.account.Cash, amount)
	}
	// Tồn sạp giảm đúng số đã bán.
	r = ctOK(t, doCt(t, h, owner, "ctState", nil, ctT0), "state sau bán")
	stalls := r["stalls"].([]map[string]any)
	if stalls[0]["stockTotal"] != 50-qty || stalls[0]["revenue"] != amount {
		t.Fatalf("tồn/doanh thu sạp sai: %v qty=%d amount=%d", stalls[0], qty, amount)
	}
	// Cooldown người gọi.
	ctErr(t, doCt(t, h, owner, "ctNpcTick", nil, ctT0.Add(5*time.Second)),
		"cooldown", "tick spam")
	// Người khác tick sau cooldown sạp vẫn bán tiếp.
	other := ctTestPlayer(h, "Binh", 1000000, 10)
	r = ctOK(t, doCt(t, h, other, "ctNpcTick", nil, ctT0.Add(30*time.Second)), "tick người khác")
	if len(r["sales"].([]map[string]any)) == 0 {
		t.Fatalf("tick sau cooldown phải bán tiếp: %v", r)
	}
	// Đóng sạp -> không bán nữa.
	ctOK(t, doCt(t, h, owner, "ctStallOpen", map[string]any{
		"stallId": id, "open": false}, ctT0.Add(40*time.Second)), "đóng sạp")
	r = ctOK(t, doCt(t, h, other, "ctNpcTick", nil, ctT0.Add(70*time.Second)), "tick sạp đóng")
	if len(r["sales"].([]map[string]any)) != 0 {
		t.Fatalf("sạp đóng không được có doanh thu: %v", r["sales"])
	}
}

func TestCtNpcTickOfflineNeedsEmployee(t *testing.T) {
	h := ctTestHub(t)
	owner := ctTestPlayer(h, "An", 10000000, 10)
	id := ctSetupOpenStall(t, h, owner, 5000, 50, ctT0)
	other := ctTestPlayer(h, "Binh", 1000000, 10)

	// Chủ offline + không nhân viên -> sạp không bán.
	delete(h.players, owner.id)
	r := ctOK(t, doCt(t, h, other, "ctNpcTick", nil, ctT0), "tick chủ offline")
	if len(r["sales"].([]map[string]any)) != 0 {
		t.Fatalf("chủ offline không nhân viên mà vẫn bán: %v", r["sales"])
	}
	// Thuê nhân viên gán sạp (chủ vẫn gọi action được qua kết nối cũ
	// trong test; thực tế thuê trước khi offline) -> tự bán giới hạn.
	h.players[owner.id] = owner
	ctOK(t, doCt(t, h, owner, "ctEmployeeHire", map[string]any{
		"role": "ban-hang", "stallId": id, "txId": "eh1"}, ctT0), "hire")
	delete(h.players, owner.id)
	r = ctOK(t, doCt(t, h, other, "ctNpcTick", nil, ctT0.Add(30*time.Second)),
		"tick có nhân viên trực")
	if len(r["sales"].([]map[string]any)) == 0 {
		t.Fatalf("có nhân viên trực phải tự bán được: %v", r)
	}
}

func TestCtNpcBuyAntiFarm(t *testing.T) {
	h := ctTestHub(t)
	owner := ctTestPlayer(h, "An", 10000000, 10)
	id := ctSetupOpenStall(t, h, owner, 5000, 50, ctT0)
	buyer := ctTestPlayer(h, "Binh", 1000000, 10)
	cashBefore := owner.account.Cash

	// Tự mua sạp mình bị chặn.
	ctErr(t, doCt(t, h, owner, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 1, "txId": "nb0"}, ctT0),
		"self_trade", "tự mua sạp mình")
	// Khách thường mua 2 cái giá 5000: tiền về chủ sạp thật.
	r := ctOK(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 2,
		"customerKind": "thuong", "txId": "nb1"}, ctT0), "npc buy")
	if r["bought"] != true || owner.account.Cash != cashBefore+10000 {
		t.Fatalf("mua NPC phải cộng tiền chủ sạp: %v cash=%d", r, owner.account.Cash)
	}
	// Tx trùng không bán lần hai.
	r = ctOK(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 2,
		"customerKind": "thuong", "txId": "nb1"}, ctT0), "npc buy trùng")
	if r["duplicate"] != true || owner.account.Cash != cashBefore+10000 {
		t.Fatalf("tx trùng không được bán lại: %v", r)
	}
	// Cooldown cặp người mua–sạp.
	ctErr(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 1, "txId": "nb2"}, ctT0.Add(10*time.Second)),
		"cooldown", "mua spam")
	// Hết hàng / món lạ / khách lạ.
	ctErr(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "tra-da", "qty": 1, "txId": "nb3"}, ctT0.Add(70*time.Second)),
		"out_of_stock", "mua món hết hàng")
	ctErr(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "customerKind": "nguoi-ngoai-hanh-tinh",
		"txId": "nb4"}, ctT0.Add(70*time.Second)),
		"invalid_customer", "loại khách lạ")
	// Giá quá cao: khách săn giảm từ chối, không giao dịch, tx dùng lại được.
	ctOK(t, doCt(t, h, owner, "ctStallPrice", map[string]any{
		"stallId": id, "itemId": "banh-mi", "price": 70000}, ctT0), "giá cao")
	cashBefore = owner.account.Cash
	r = ctOK(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 1,
		"customerKind": "san-giam", "txId": "nb5"}, ctT0.Add(140*time.Second)), "khách từ chối")
	if r["bought"] != false || r["refuseReason"] == "" || owner.account.Cash != cashBefore {
		t.Fatalf("giá cao khách phải từ chối, không doanh thu ảo: %v", r)
	}
	r = ctOK(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 1,
		"customerKind": "san-giam", "txId": "nb5"}, ctT0.Add(210*time.Second)), "thử lại tx từ chối")
	if r["duplicate"] == true {
		t.Fatalf("tx bị từ chối không được ghi idempotency: %v", r)
	}
	// Sạp đóng -> không mua được.
	ctOK(t, doCt(t, h, owner, "ctStallOpen", map[string]any{
		"stallId": id, "open": false}, ctT0), "đóng sạp")
	ctErr(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "txId": "nb6"}, ctT0.Add(300*time.Second)),
		"stall_closed", "mua sạp đóng")
}

func TestCtNpcBuyDailyAndSameIPCap(t *testing.T) {
	h := ctTestHub(t)
	owner := ctTestPlayer(h, "An", 10000000, 10)
	id := ctSetupOpenStall(t, h, owner, 5000, 50, ctT0)
	buyer := ctTestPlayer(h, "Binh", 1000000, 10)
	// Trần cặp/ngày = 5.
	now := ctT0
	for i := 0; i < ctCfg.NpcBuyDailyCap; i++ {
		r := ctOK(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
			"stallId": id, "itemId": "banh-mi", "qty": 1,
			"customerKind": "thuong", "txId": "cap" + string(rune('a'+i))}, now), "mua trong trần")
		if r["bought"] != true {
			t.Fatalf("lần mua %d phải thành công: %v", i, r)
		}
		now = now.Add(61 * time.Second)
	}
	ctErr(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 1, "txId": "capz"}, now),
		"daily_cap", "vượt trần mua/ngày")

	// Cùng IP với chủ sạp: trần chặt 3/ngày (giả lập IP qua net.Pipe).
	h2 := ctTestHub(t)
	owner2 := ctTestPlayer(h2, "Cuong", 10000000, 10)
	id2 := ctSetupOpenStall(t, h2, owner2, 5000, 50, ctT0)
	buyer2 := ctTestPlayer(h2, "Dung", 1000000, 10)
	clientSide, serverSide := net.Pipe()
	defer clientSide.Close()
	defer serverSide.Close()
	buyer2.conn = &WSConn{conn: serverSide}
	ctMu.Lock()
	ctData.Stalls[id2].OwnerIP = ctPlayerIP(buyer2)
	ctMu.Unlock()
	if ctPlayerIP(buyer2) == "" {
		t.Fatal("IP giả lập phải khác rỗng")
	}
	now = ctT0
	for i := 0; i < ctCfg.SameIPDailyCap; i++ {
		ctOK(t, doCt(t, h2, buyer2, "ctNpcBuy", map[string]any{
			"stallId": id2, "itemId": "banh-mi", "qty": 1,
			"customerKind": "thuong", "txId": "ip" + string(rune('a'+i))}, now), "mua cùng IP trong trần")
		now = now.Add(61 * time.Second)
	}
	ctErr(t, doCt(t, h2, buyer2, "ctNpcBuy", map[string]any{
		"stallId": id2, "itemId": "banh-mi", "qty": 1, "txId": "ipz"}, now),
		"same_ip_limit", "vượt trần cùng IP")
}

func TestCtWholesaleProduceDeliveryQuest(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 50000000, 10)

	// Nhập sỉ số lượng lớn giảm 10%: 8000 -> 7200.
	r := ctOK(t, doCt(t, h, p, "ctWholesale", map[string]any{
		"itemId": "banh-mi", "qty": 50, "txId": "w1"}, ctT0), "wholesale bulk")
	if r["unitPrice"] != int64(7200) || r["cost"] != int64(360000) {
		t.Fatalf("giá sỉ bulk sai: %v", r)
	}
	if p.account.Inventory["banh-mi"] != 60 {
		t.Fatalf("nhập sỉ phải cộng kho thật: %d", p.account.Inventory["banh-mi"])
	}
	ctErr(t, doCt(t, h, p, "ctWholesale", map[string]any{
		"itemId": "khong-co", "qty": 1, "txId": "w2"}, ctT0), "invalid_item", "sỉ món lạ")
	ctErr(t, doCt(t, h, p, "ctWholesale", map[string]any{
		"itemId": "banh-mi", "qty": 0, "txId": "w3"}, ctT0), "invalid_qty", "sỉ qty 0")
	poor := ctTestPlayer(h, "Ngheo", 1000, 10)
	ctErr(t, doCt(t, h, poor, "ctWholesale", map[string]any{
		"itemId": "ct-dong-ho", "qty": 10, "txId": "w4"}, ctT0),
		"insufficient_cash", "sỉ thiếu tiền")

	// Chế biến rau-tron: 2 rau muống + 1 bắp cải + 1 cà chua -> 3 bánh tráng trộn.
	for i, item := range []string{"ct-rau-muong", "ct-bap-cai", "ca-chua"} {
		ctOK(t, doCt(t, h, p, "ctWholesale", map[string]any{
			"itemId": item, "qty": 10, "txId": "wi" + string(rune('a'+i))}, ctT0), "sỉ nguyên liệu")
	}
	r = ctOK(t, doCt(t, h, p, "ctProduce", map[string]any{
		"recipe": "rau-tron", "qty": 2, "txId": "p1"}, ctT0), "produce")
	if r["outQty"] != 6 || p.account.Inventory["banh-trang-tron"] != 6 {
		t.Fatalf("chế biến sai sản lượng: %v kho=%d", r, p.account.Inventory["banh-trang-tron"])
	}
	if p.account.Inventory["ct-rau-muong"] != 6 {
		t.Fatalf("chế biến phải trừ nguyên liệu: %d", p.account.Inventory["ct-rau-muong"])
	}
	ctErr(t, doCt(t, h, p, "ctProduce", map[string]any{
		"recipe": "ca-kho", "qty": 1, "txId": "p2"}, ctT0),
		"insufficient_inventory", "chế biến thiếu nguyên liệu")
	ctErr(t, doCt(t, h, p, "ctProduce", map[string]any{
		"recipe": "khong-co", "txId": "p3"}, ctT0), "invalid_recipe", "công thức lạ")

	// Giao hàng: nhận đơn của ngày, nhập đủ hàng, giao nhận thưởng.
	r = ctOK(t, doCt(t, h, p, "ctState", nil, ctT0), "state lấy đơn")
	offer := r["deliveryOffers"].([]map[string]any)[0]
	ctOK(t, doCt(t, h, p, "ctDeliveryAccept", map[string]any{
		"deliveryId": offer["id"]}, ctT0), "delivery accept")
	ctErr(t, doCt(t, h, p, "ctDeliveryAccept", map[string]any{
		"deliveryId": offer["id"]}, ctT0), "already_accepted", "nhận trùng đơn")
	ctErr(t, doCt(t, h, p, "ctDeliveryAccept", map[string]any{
		"deliveryId": "dlv-khong-co"}, ctT0), "delivery_not_found", "đơn lạ")
	ctOK(t, doCt(t, h, p, "ctWholesale", map[string]any{
		"itemId": offer["itemId"], "qty": offer["qty"], "txId": "wd"}, ctT0), "sỉ hàng giao")
	cashBefore := p.account.Cash
	r = ctOK(t, doCt(t, h, p, "ctDeliveryComplete", map[string]any{
		"deliveryId": offer["id"], "txId": "dc1"}, ctT0), "delivery complete")
	if r["reward"] != offer["reward"] || p.account.Cash != cashBefore+offer["reward"].(int64) {
		t.Fatalf("thưởng giao hàng sai: %v", r)
	}
	ctErr(t, doCt(t, h, p, "ctDeliveryComplete", map[string]any{
		"deliveryId": offer["id"], "txId": "dc2"}, ctT0),
		"delivery_not_found", "giao lại đơn đã xong")

	// Nhiệm vụ ngày: nhập sỉ + giao hàng + chế biến đã xong.
	r = ctOK(t, doCt(t, h, p, "ctQuestClaim", map[string]any{
		"questId": "nhap-si", "txId": "q1"}, ctT0), "quest claim")
	if r["reward"] != int64(30000) {
		t.Fatalf("thưởng nhiệm vụ nhập sỉ phải 30k: %v", r)
	}
	ctErr(t, doCt(t, h, p, "ctQuestClaim", map[string]any{
		"questId": "nhap-si", "txId": "q2"}, ctT0), "already_claimed", "nhận quest trùng")
	ctErr(t, doCt(t, h, p, "ctQuestClaim", map[string]any{
		"questId": "ban-50", "txId": "q3"}, ctT0), "quest_incomplete", "quest chưa xong")
	ctErr(t, doCt(t, h, p, "ctQuestClaim", map[string]any{
		"questId": "khong-co", "txId": "q4"}, ctT0), "invalid_quest", "quest lạ")
}

func TestCtVoteCompeteEventRankings(t *testing.T) {
	h := ctTestHub(t)
	owner := ctTestPlayer(h, "An", 10000000, 10)
	id := ctSetupOpenStall(t, h, owner, 5000, 50, ctT0)
	voter := ctTestPlayer(h, "Binh", 1000000, 10)

	ctErr(t, doCt(t, h, owner, "ctVote", map[string]any{
		"stallId": id, "stars": 5}, ctT0), "self_vote", "tự vote")
	r := ctOK(t, doCt(t, h, voter, "ctVote", map[string]any{
		"stallId": id, "stars": 5}, ctT0), "vote")
	stall := r["stall"].(map[string]any)
	if stall["votes"] != int64(1) || stall["rating"] != 5.0 {
		t.Fatalf("vote/đánh giá sai: %v", stall)
	}
	ctErr(t, doCt(t, h, voter, "ctVote", map[string]any{
		"stallId": id, "stars": 5}, ctT0), "already_voted", "vote trùng")
	ctErr(t, doCt(t, h, voter, "ctVote", map[string]any{
		"stallId": id, "stars": 9}, ctT0.Add(24*time.Hour)), "invalid_stars", "sao sai")

	// Thi đua tuần.
	cashBefore := owner.account.Cash
	ctOK(t, doCt(t, h, owner, "ctCompeteEnter", map[string]any{
		"stallId": id, "txId": "ce1"}, ctT0), "compete enter")
	if owner.account.Cash != cashBefore-ctCfg.CompeteFee {
		t.Fatalf("phí thi đua trừ sai: %d", owner.account.Cash)
	}
	ctErr(t, doCt(t, h, owner, "ctCompeteEnter", map[string]any{
		"stallId": id, "txId": "ce2"}, ctT0), "already_entered", "thi đua trùng tuần")
	for _, kind := range []string{"stalls", "players", "districts", "compete"} {
		r = ctOK(t, doCt(t, h, owner, "ctRankings",
			map[string]any{"category": kind}, ctT0), "rankings "+kind)
		if len(r["rankings"].(map[string]any)["rows"].([]map[string]any)) == 0 {
			t.Fatalf("xếp hạng %s trống", kind)
		}
	}

	// Sự kiện Hè: tham gia, bán hàng tích điểm, nhận thưởng theo mốc.
	ctOK(t, doCt(t, h, owner, "ctEventJoin", nil, ctT0), "event join")
	ctErr(t, doCt(t, h, owner, "ctEventJoin", nil, ctT0), "already_joined", "join trùng")
	ctErr(t, doCt(t, h, owner, "ctEventClaim", map[string]any{"txId": "ec0"}, ctT0),
		"no_reward", "claim khi chưa điểm")
	ctOK(t, doCt(t, h, owner, "ctNpcTick", nil, ctT0), "tick tích điểm sự kiện")
	r = ctOK(t, doCt(t, h, owner, "ctEventState", nil, ctT0), "event state")
	points := r["event"].(map[string]any)["points"].(int64)
	if points <= 0 {
		t.Fatalf("bán trong sự kiện phải tích điểm: %v", r["event"])
	}
	// Đẩy điểm lên mốc 2 (60 điểm) để kiểm thưởng cộng dồn 2 mốc.
	ctMu.Lock()
	inst := ctActiveEventInstance(ctData, ctT0)
	ctData.Players[owner.accountKey].EventPoints[inst.ID] = 60
	ctMu.Unlock()
	cashBefore = owner.account.Cash
	r = ctOK(t, doCt(t, h, owner, "ctEventClaim", map[string]any{"txId": "ec1"}, ctT0), "event claim")
	if r["reward"] != int64(600000) || owner.account.Cash != cashBefore+600000 {
		t.Fatalf("thưởng sự kiện 2 mốc phải 600k: %v", r)
	}
	ctErr(t, doCt(t, h, owner, "ctEventClaim", map[string]any{"txId": "ec2"}, ctT0),
		"no_reward", "claim lại sự kiện")
	// Người chưa tham gia không claim được.
	ctErr(t, doCt(t, h, voter, "ctEventClaim", map[string]any{"txId": "ec3"}, ctT0),
		"not_joined", "claim chưa join")
}

func TestCtEmployeeLifecycle(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 10000000, 10)
	id := ctSetupOpenStall(t, h, p, 5000, 20, ctT0)

	ctErr(t, doCt(t, h, p, "ctEmployeeHire", map[string]any{
		"role": "giam-doc", "txId": "e0"}, ctT0), "invalid_role", "vai trò lạ")
	r := ctOK(t, doCt(t, h, p, "ctEmployeeHire", map[string]any{
		"role": "ban-hang", "stallId": id, "name": "Tèo", "txId": "e1"}, ctT0), "hire")
	emp := r["employee"].(map[string]any)
	empID := emp["id"].(string)
	if r["cost"] != int64(200000) || emp["active"] != true {
		t.Fatalf("thuê nhân viên sai: %v", r)
	}
	ctErr(t, doCt(t, h, p, "ctEmployeeUniform", map[string]any{
		"employeeId": empID, "uniform": "ao-vang-xanh", "txId": "e2"}, ctT0),
		"bad_uniform", "đồng phục lạ")
	r = ctOK(t, doCt(t, h, p, "ctEmployeeUniform", map[string]any{
		"employeeId": empID, "uniform": "ao-do", "txId": "e3"}, ctT0), "uniform")
	if r["cost"] != int64(50000) {
		t.Fatalf("đồng phục áo đỏ phải 50k: %v", r)
	}
	r = ctOK(t, doCt(t, h, p, "ctEmployeeUpgrade", map[string]any{
		"employeeId": empID, "txId": "e4"}, ctT0), "employee upgrade")
	if r["cost"] != int64(100000) || r["employee"].(map[string]any)["level"] != 2 {
		t.Fatalf("nâng cấp nhân viên sai: %v", r)
	}
	// Lương cấp 2 = 100k/ngày, trả 2 ngày = 200k.
	r = ctOK(t, doCt(t, h, p, "ctEmployeePay", map[string]any{
		"employeeId": empID, "days": 2, "txId": "e5"}, ctT0), "employee pay")
	if r["cost"] != int64(200000) {
		t.Fatalf("lương 2 ngày cấp 2 phải 200k: %v", r)
	}
	ctOK(t, doCt(t, h, p, "ctEmployeeAssign", map[string]any{
		"employeeId": empID, "stallId": ""}, ctT0), "unassign")
	ctOK(t, doCt(t, h, p, "ctEmployeeAssign", map[string]any{
		"employeeId": empID, "stallId": id}, ctT0), "assign")
	ctErr(t, doCt(t, h, p, "ctEmployeeAssign", map[string]any{
		"employeeId": "khong-co", "stallId": id}, ctT0),
		"employee_not_found", "nhân viên lạ")
	// Quá hạn lương: 10 ngày sau owedDays > 0, không còn active.
	r = ctOK(t, doCt(t, h, p, "ctState", nil, ctT0.Add(10*24*time.Hour)), "state quá hạn lương")
	emps := r["me"].(map[string]any)["employees"].([]map[string]any)
	if emps[0]["owedDays"].(int64) <= 0 || emps[0]["active"] != false {
		t.Fatalf("nhân viên quá hạn lương phải inactive + nợ lương: %v", emps[0])
	}
	// Trần nhân viên.
	for i := 0; i < ctCfg.MaxEmployees-1; i++ {
		ctOK(t, doCt(t, h, p, "ctEmployeeHire", map[string]any{
			"role": "ban-hang", "txId": "eh" + string(rune('a'+i))}, ctT0), "hire thêm")
	}
	ctErr(t, doCt(t, h, p, "ctEmployeeHire", map[string]any{
		"role": "ban-hang", "txId": "ehz"}, ctT0), "employee_limit", "vượt trần nhân viên")
}

func TestCtAdminKeyAndAudit(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 10000000, 30)
	target := ctTestPlayer(h, "Binh", 100000, 10)
	id := ctSetupOpenStall(t, h, p, 5000, 20, ctT0)

	// Chưa đặt CITY_ADMIN_KEY: admin tắt hẳn.
	ctErr(t, doCt(t, h, p, "ctAdminStats", map[string]any{"adminKey": "bat-ky"}, ctT0),
		"admin_disabled", "admin chưa cấu hình key")
	t.Setenv("CITY_ADMIN_KEY", "khoa-bi-mat-test")
	// Sai key / thiếu key: forbidden.
	ctErr(t, doCt(t, h, p, "ctAdminStats", map[string]any{"adminKey": "sai"}, ctT0),
		"forbidden", "admin sai key")
	ctErr(t, doCt(t, h, p, "ctAdminGrant", map[string]any{
		"target": "Binh", "amount": 999999}, ctT0), "forbidden", "grant thiếu key")
	if target.account.Cash != 100000 {
		t.Fatalf("sai key mà vẫn grant tiền: %d", target.account.Cash)
	}
	key := map[string]any{"adminKey": "khoa-bi-mat-test"}
	ctOK(t, doCt(t, h, p, "ctAdminStats", key, ctT0), "admin stats")
	r := ctOK(t, doCt(t, h, p, "ctAdminGrant", map[string]any{
		"adminKey": "khoa-bi-mat-test", "target": "Binh",
		"amount": 500000, "itemId": "banh-mi", "qty": 5}, ctT0), "admin grant")
	if target.account.Cash != 600000 || target.account.Inventory["banh-mi"] != 15 {
		t.Fatalf("grant sai: cash=%d kho=%d", target.account.Cash, target.account.Inventory["banh-mi"])
	}
	_ = r
	ctErr(t, doCt(t, h, p, "ctAdminGrant", map[string]any{
		"adminKey": "khoa-bi-mat-test", "target": "KhongCo", "amount": 1}, ctT0),
		"target_not_found", "grant người lạ")
	// Mở khu VIP bằng admin + ép thời tiết/sự kiện + đóng sạp.
	ctOK(t, doCt(t, h, p, "ctAdminDistrictUnlock", map[string]any{
		"adminKey": "khoa-bi-mat-test", "district": "vip"}, ctT0), "admin mở VIP")
	ctOK(t, doCt(t, h, p, "ctAdminWeatherSet", map[string]any{
		"adminKey": "khoa-bi-mat-test", "weather": "mua"}, ctT0), "admin thời tiết")
	r = ctOK(t, doCt(t, h, p, "ctWeather", nil, ctT0), "weather sau ép")
	if r["weather"].(map[string]any)["id"] != "mua" {
		t.Fatalf("thời tiết ép phải là mưa: %v", r["weather"])
	}
	ctErr(t, doCt(t, h, p, "ctAdminWeatherSet", map[string]any{
		"adminKey": "khoa-bi-mat-test", "weather": "tuyet-roi"}, ctT0),
		"invalid_weather", "thời tiết lạ")
	ctOK(t, doCt(t, h, p, "ctAdminEventForce", map[string]any{
		"adminKey": "khoa-bi-mat-test", "eventId": "cho-dem"}, ctT0), "admin ép sự kiện")
	r = ctOK(t, doCt(t, h, p, "ctEventState", nil, ctT0), "event sau ép")
	if r["event"].(map[string]any)["id"] != "cho-dem" {
		t.Fatalf("sự kiện ép phải là chợ đêm: %v", r["event"])
	}
	ctOK(t, doCt(t, h, p, "ctAdminStallClose", map[string]any{
		"adminKey": "khoa-bi-mat-test", "stallId": id}, ctT0), "admin đóng sạp")
	r = ctOK(t, doCt(t, h, p, "ctAdminAudit", key, ctT0), "admin audit")
	audit := r["audit"].([]map[string]any)
	if len(audit) < 4 {
		t.Fatalf("audit log phải ghi các admin action: %v", audit)
	}
}

func TestCtPersistence(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 10000000, 10)
	id := ctSetupOpenStall(t, h, p, 5000, 20, ctT0)
	ctOK(t, doCt(t, h, p, "ctNpcTick", nil, ctT0), "tick trước restart")

	// File bền tồn tại + chứa sạp.
	raw, err := os.ReadFile(os.Getenv("CITY_DATA_FILE"))
	if err != nil {
		t.Fatalf("không đọc được CITY_DATA_FILE: %v", err)
	}
	if len(raw) == 0 {
		t.Fatal("CITY_DATA_FILE rỗng")
	}
	// Giả lập restart: nạp lại store từ file.
	ctResetForTest()
	r := ctOK(t, doCt(t, h, p, "ctState", nil, ctT0), "state sau restart")
	stalls := r["stalls"].([]map[string]any)
	if len(stalls) != 1 || stalls[0]["id"] != id {
		t.Fatalf("sạp phải bền qua restart: %v", stalls)
	}
	if stalls[0]["revenue"].(int64) <= 0 {
		t.Fatalf("doanh thu phải bền qua restart: %v", stalls[0])
	}
	// TxId cũ vẫn duplicate sau restart.
	r = ctOK(t, doCt(t, h, p, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "an", "txId": "buy-An"}, ctT0), "tx cũ sau restart")
	if r["duplicate"] != true {
		t.Fatalf("txId phải bền qua restart: %v", r)
	}
}

func TestCtWeatherEventSchedule(t *testing.T) {
	// Thời tiết xác định: cùng thời điểm luôn cùng kết quả.
	w1 := ctWeatherAt(nil, ctT0)
	w2 := ctWeatherAt(nil, ctT0)
	if w1["id"] != w2["id"] {
		t.Fatalf("thời tiết phải xác định: %v vs %v", w1, w2)
	}
	// Đêm VN (20:00 VN = 13:00 UTC).
	night := time.Date(2026, 6, 15, 13, 0, 0, 0, time.UTC)
	if ctWeatherAt(nil, night)["phase"] != "night" {
		t.Fatal("20:00 VN phải là đêm")
	}
	// Sự kiện cố định theo lịch.
	for _, tc := range []struct {
		when time.Time
		id   string
	}{
		{time.Date(2026, 1, 25, 3, 0, 0, 0, time.UTC), "tet"},
		{time.Date(2026, 9, 20, 3, 0, 0, 0, time.UTC), "trung-thu"},
		{time.Date(2026, 12, 24, 3, 0, 0, 0, time.UTC), "giang-sinh"},
		{time.Date(2026, 7, 10, 3, 0, 0, 0, time.UTC), "he"},
	} {
		inst := ctActiveEventInstance(nil, tc.when)
		if inst == nil || inst.Def.ID != tc.id {
			t.Fatalf("%v phải có sự kiện %s, được %v", tc.when, tc.id, inst)
		}
	}
	// Luân phiên cuối tuần: tìm được ngày chợ đêm trong năm.
	found := false
	for d := 0; d < 365; d++ {
		when := time.Date(2026, 3, 1, 3, 0, 0, 0, time.UTC).AddDate(0, 0, d)
		if inst := ctActiveEventInstance(nil, when); inst != nil && inst.Def.ID == "cho-dem" {
			found = true
			break
		}
	}
	if !found {
		t.Fatal("phải có cuối tuần chợ đêm trong lịch luân phiên")
	}
	// Nhu cầu khu VIP > phố hàng rong.
	vip := ctDemandMul(nil, ctDistrictByID["vip"], "an", ctT0)
	hr := ctDemandMul(nil, ctDistrictByID["hang-rong"], "an", ctT0)
	if vip <= hr {
		t.Fatalf("nhu cầu VIP (%v) phải cao hơn hàng rong (%v)", vip, hr)
	}
}

func TestCtDispatchViaSocial(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 10000000, 10)
	for _, action := range []string{"ctState", "ctCatalog", "ctRankings", "ctWeather", "ctStats"} {
		if !readOnlyActions[action] {
			t.Fatalf("%s phải nằm trong readOnlyActions", action)
		}
	}
	h.mu.Lock()
	reply, _ := h.socialLocked(p, clientMsg{Action: "ctState"}, ctT0)
	h.mu.Unlock()
	ctOK(t, reply, "dispatch ctState qua socialLocked")
	raw, _ := json.Marshal(map[string]any{
		"district": "hang-rong", "kind": "an", "txId": "soc1"})
	h.mu.Lock()
	reply, _ = h.socialLocked(p, clientMsg{Action: "ctStallBuy", Payload: raw}, ctT0)
	h.mu.Unlock()
	ctOK(t, reply, "dispatch ctStallBuy qua socialLocked")
	if reply["rev"] == nil {
		t.Fatalf("action ghi qua social phải kèm rev auto-save: %v", reply)
	}
}

const ctAdminTestKey = "khoa-admin-test-2"

func ctAdminDo(t *testing.T, h *hub, p *player, action string,
	payload map[string]any, now time.Time) map[string]any {
	t.Helper()
	merged := map[string]any{"adminKey": ctAdminTestKey}
	for k, v := range payload {
		merged[k] = v
	}
	return doCt(t, h, p, action, merged, now)
}

func ctAuditActions(t *testing.T, h *hub, p *player) map[string]bool {
	t.Helper()
	r := ctOK(t, ctAdminDo(t, h, p, "ctAdminAudit",
		map[string]any{"limit": 200}, ctT0), "ctAdminAudit")
	actions := map[string]bool{}
	for _, e := range r["audit"].([]map[string]any) {
		actions[e["action"].(string)] = true
		if e["actor"] == "" || e["detail"] == "" {
			t.Fatalf("audit entry thiếu actor/detail: %v", e)
		}
	}
	return actions
}

func TestCtAdminNewHandlersRequireKey(t *testing.T) {
	h := ctTestHub(t)
	p := ctTestPlayer(h, "An", 10000000, 30)
	cases := []struct {
		action  string
		payload map[string]any
	}{
		{"ctAdminDistrict", map[string]any{"op": "lock", "districtId": "hoa"}},
		{"ctAdminConfig", map[string]any{"op": "set", "priceMul": 2.0}},
		{"ctAdminStall", map[string]any{"op": "remove", "stallId": "x"}},
		{"ctAdminStallReopen", map[string]any{"stallId": "x"}},
		{"ctAdminStallRemove", map[string]any{"stallId": "x"}},
		{"ctAdminNpc", map[string]any{"op": "spawn", "npcId": "npc-1"}},
		{"ctAdminEvent", map[string]any{"op": "create", "eventId": "ev-1"}},
		{"ctAdminEventCreate", map[string]any{"eventId": "ev-1"}},
		{"ctAdminEventDelete", map[string]any{"eventId": "ev-1"}},
		{"ctAdminQuest", map[string]any{"op": "create", "questId": "q-1", "target": 1}},
		{"ctAdminQuestCreate", map[string]any{"questId": "q-1", "target": 1}},
		{"ctAdminQuestDelete", map[string]any{"questId": "q-1"}},
		{"ctAdminFraud", map[string]any{"op": "flag", "player": "An"}},
	}
	// Chưa đặt CITY_ADMIN_KEY: tắt hẳn.
	for _, tc := range cases {
		payload := map[string]any{"adminKey": "bat-ky"}
		for k, v := range tc.payload {
			payload[k] = v
		}
		ctErr(t, doCt(t, h, p, tc.action, payload, ctT0),
			"admin_disabled", tc.action+" khi admin tắt")
	}
	t.Setenv("CITY_ADMIN_KEY", ctAdminTestKey)
	// Sai key / thiếu key: forbidden và không mutation nào lọt.
	for _, tc := range cases {
		payload := map[string]any{"adminKey": "sai"}
		for k, v := range tc.payload {
			payload[k] = v
		}
		ctErr(t, doCt(t, h, p, tc.action, payload, ctT0),
			"forbidden", tc.action+" sai key")
		ctErr(t, doCt(t, h, p, tc.action, tc.payload, ctT0),
			"forbidden", tc.action+" thiếu key")
	}
	r := ctOK(t, ctAdminDo(t, h, p, "ctAdminConfig",
		map[string]any{"op": "get"}, ctT0), "config get sau sai key")
	if r["config"].(map[string]any)["priceMul"] != 1.0 {
		t.Fatalf("sai key mà config vẫn đổi: %v", r["config"])
	}
	r = ctOK(t, ctAdminDo(t, h, p, "ctAdminNpc",
		map[string]any{"op": "list"}, ctT0), "npc list sau sai key")
	if len(r["npcs"].([]map[string]any)) != 0 {
		t.Fatalf("sai key mà NPC vẫn được thêm: %v", r["npcs"])
	}
	// Op lạ bị từ chối rõ ràng, không unknown_action mơ hồ.
	ctErr(t, ctAdminDo(t, h, p, "ctAdminDistrict",
		map[string]any{"op": "pha", "districtId": "hoa"}, ctT0),
		"unknown_op", "district op lạ")
	ctErr(t, ctAdminDo(t, h, p, "ctAdminFraud",
		map[string]any{"op": "pha", "player": "An"}, ctT0),
		"unknown_op", "fraud op lạ")
	// Payload lồng {payload:{...}} như city-admin.html gửi kèm.
	r = ctOK(t, doCt(t, h, p, "ctAdminConfig", map[string]any{
		"payload": map[string]any{"adminKey": ctAdminTestKey, "op": "get"}}, ctT0),
		"config payload lồng")
	if r["config"] == nil {
		t.Fatalf("payload lồng phải đọc được: %v", r)
	}
}

func TestCtAdminDistrictLockUpdateAndConfig(t *testing.T) {
	h := ctTestHub(t)
	t.Setenv("CITY_ADMIN_KEY", ctAdminTestKey)
	p := ctTestPlayer(h, "An", 50000000, 10)
	id := ctSetupOpenStall(t, h, p, 5000, 20, ctT0)

	// Cập nhật khu: tên/hệ số/trần/cấp mở khóa + validate giới hạn.
	r := ctOK(t, ctAdminDo(t, h, p, "ctAdminDistrict", map[string]any{
		"op": "update", "districtId": "am-thuc", "name": "Phố Ăn Ngon",
		"priceMul": 2.0, "customerDensity": 0.5, "maxPlayers": 1,
		"unlockLevel": 3}, ctT0), "district update")
	d := r["district"].(map[string]any)
	if d["name"] != "Phố Ăn Ngon" || d["priceMul"] != 2.0 ||
		d["customerDensity"] != 0.5 || d["maxPlayers"] != 1 || d["unlockLevel"] != 3 {
		t.Fatalf("district update không áp đủ: %v", d)
	}
	for _, tc := range []struct {
		payload map[string]any
		reason  string
	}{
		{map[string]any{"op": "update", "districtId": "am-thuc", "priceMul": 99.0}, "invalid_price_mul"},
		{map[string]any{"op": "update", "districtId": "am-thuc", "customerDensity": -1.0}, "invalid_density"},
		{map[string]any{"op": "update", "districtId": "am-thuc", "maxPlayers": 0}, "invalid_max_players"},
		{map[string]any{"op": "update", "districtId": "am-thuc", "maxPlayers": 501}, "invalid_max_players"},
		{map[string]any{"op": "update", "districtId": "am-thuc", "unlockLevel": 201}, "invalid_unlock_level"},
		{map[string]any{"op": "update", "districtId": "khong-co", "priceMul": 1.0}, "invalid_district"},
		{map[string]any{"op": "update", "districtId": "am-thuc"}, "no_changes"},
	} {
		ctErr(t, ctAdminDo(t, h, p, "ctAdminDistrict", tc.payload, ctT0),
			tc.reason, "district update "+tc.reason)
	}
	// Hệ số giá khu nhân vào giá mua sạp; trần người/khu chặn chủ thứ hai.
	ctOK(t, ctAdminDo(t, h, p, "ctAdminDistrictUnlock",
		map[string]any{"district": "am-thuc"}, ctT0), "admin mở cộng đồng am-thuc")
	ctOK(t, doCt(t, h, p, "ctDistrictUnlock", map[string]any{
		"district": "am-thuc", "txId": "du-am"}, ctT0), "mở am-thuc cá nhân")
	r = ctOK(t, doCt(t, h, p, "ctStallBuy", map[string]any{
		"district": "am-thuc", "kind": "rau", "txId": "buy-am"}, ctT0), "mua sạp am-thuc")
	if r["cost"] != int64(600000) { // 300k × bậc1 × priceMul khu 2
		t.Fatalf("giá sạp phải nhân priceMul khu: %v", r["cost"])
	}
	other := ctTestPlayer(h, "Binh", 50000000, 10)
	ctOK(t, doCt(t, h, other, "ctDistrictUnlock", map[string]any{
		"district": "am-thuc", "txId": "du-am-b"}, ctT0), "Binh mở am-thuc")
	ctErr(t, doCt(t, h, other, "ctStallBuy", map[string]any{
		"district": "am-thuc", "kind": "rau", "txId": "buy-am-b"}, ctT0),
		"district_full", "trần người/khu = 1")

	// Cấp mở khóa admin đặt chặn mở khóa cá nhân thật.
	ctOK(t, ctAdminDo(t, h, p, "ctAdminDistrict", map[string]any{
		"op": "update", "districtId": "hoa", "unlockLevel": 30}, ctT0), "hoa cấp 30")
	ctOK(t, ctAdminDo(t, h, p, "ctAdminDistrictUnlock",
		map[string]any{"district": "hoa"}, ctT0), "admin mở cộng đồng hoa")
	r = doCt(t, h, p, "ctDistrictUnlock", map[string]any{
		"district": "hoa", "txId": "du-hoa"}, ctT0)
	ctErr(t, r, "level_too_low", "cấp mở khóa admin")
	if r["requiredLevel"] != 30 {
		t.Fatalf("requiredLevel phải là 30: %v", r)
	}

	// Khóa khu: đóng sạp đang mở, chặn mua/mở; mở lại thì dùng tiếp.
	r = ctOK(t, ctAdminDo(t, h, p, "ctAdminDistrict", map[string]any{
		"op": "lock", "districtId": "hang-rong", "reason": "bảo trì"}, ctT0), "khóa hang-rong")
	if r["locked"] != true || r["closedStalls"] != 1 {
		t.Fatalf("khóa khu phải đóng sạp đang mở: %v", r)
	}
	ctErr(t, doCt(t, h, p, "ctStallOpen", map[string]any{
		"stallId": id, "open": true}, ctT0), "district_admin_locked", "mở sạp khu khóa")
	ctErr(t, doCt(t, h, other, "ctStallBuy", map[string]any{
		"district": "hang-rong", "kind": "an", "txId": "buy-locked"}, ctT0),
		"district_admin_locked", "mua sạp khu khóa")
	ctOK(t, ctAdminDo(t, h, p, "ctAdminDistrict", map[string]any{
		"op": "unlock", "districtId": "hang-rong"}, ctT0), "mở khóa hang-rong")
	ctOK(t, doCt(t, h, p, "ctStallOpen", map[string]any{
		"stallId": id, "open": true}, ctT0), "mở sạp sau mở khóa khu")

	// Cấu hình toàn phố: validate + hiệu lực giá sỉ/giờ game + reset.
	for _, tc := range []struct {
		payload map[string]any
		reason  string
	}{
		{map[string]any{"op": "set", "priceMul": 0.01}, "invalid_price_mul"},
		{map[string]any{"op": "set", "customerDensity": 6.0}, "invalid_density"},
		{map[string]any{"op": "set", "npcDensity": -0.5}, "invalid_density"},
		{map[string]any{"op": "set", "maxPlayersPerDistrict": 501}, "invalid_max_players"},
		{map[string]any{"op": "set", "maxPlayersCity": 5001}, "invalid_max_players"},
		{map[string]any{"op": "set", "marketFeePct": 51.0}, "invalid_market_fee"},
		{map[string]any{"op": "set", "gameHour": 25.0}, "invalid_game_hour"},
		{map[string]any{"op": "set"}, "no_changes"},
	} {
		ctErr(t, ctAdminDo(t, h, p, "ctAdminConfig", tc.payload, ctT0),
			tc.reason, "config "+tc.reason)
	}
	r = ctOK(t, ctAdminDo(t, h, p, "ctAdminConfig", map[string]any{
		"op": "set", "priceMul": 2.0, "customerDensity": 0.5, "npcDensity": 1.5,
		"maxPlayersPerDistrict": 100, "maxPlayersCity": 1000,
		"marketFeePct": 10.0, "gameHour": 20.0}, ctT0), "config set")
	cfg := r["config"].(map[string]any)
	if cfg["priceMul"] != 2.0 || cfg["marketFeePct"] != 10.0 || cfg["gameHour"] != 20.0 {
		t.Fatalf("config set không áp: %v", cfg)
	}
	r = ctOK(t, doCt(t, h, p, "ctWeather", nil, ctT0), "weather giờ game")
	if w := r["weather"].(map[string]any); w["phase"] != "night" || w["hour"] != 20.0 {
		t.Fatalf("gameHour=20 phải là đêm: %v", w)
	}
	r = ctOK(t, doCt(t, h, p, "ctWholesale", map[string]any{
		"itemId": "banh-mi", "qty": 1, "txId": "ws-cfg"}, ctT0), "sỉ theo priceMul")
	if r["unitPrice"] != int64(16000) { // 8000 × priceMul toàn phố 2
		t.Fatalf("giá sỉ phải nhân priceMul cấu hình: %v", r["unitPrice"])
	}
	ctOK(t, ctAdminDo(t, h, p, "ctAdminConfig",
		map[string]any{"op": "reset"}, ctT0), "config reset")
	r = ctOK(t, ctAdminDo(t, h, p, "ctAdminConfig",
		map[string]any{"op": "get"}, ctT0), "config get sau reset")
	if r["config"].(map[string]any)["priceMul"] != 1.0 {
		t.Fatalf("reset phải về mặc định: %v", r["config"])
	}
	actions := ctAuditActions(t, h, p)
	for _, want := range []string{"ctAdminDistrict", "ctAdminConfig", "ctAdminDistrictUnlock"} {
		if !actions[want] {
			t.Fatalf("audit thiếu %s: %v", want, actions)
		}
	}
}

func TestCtAdminStallReopenRemoveAndMarketFee(t *testing.T) {
	h := ctTestHub(t)
	t.Setenv("CITY_ADMIN_KEY", ctAdminTestKey)
	owner := ctTestPlayer(h, "An", 10000000, 10)
	id := ctSetupOpenStall(t, h, owner, 5000, 20, ctT0)
	buyer := ctTestPlayer(h, "Binh", 1000000, 10)

	// Inspect theo tên chủ sạp như ô nhập admin.
	r := ctOK(t, ctAdminDo(t, h, owner, "ctAdminStall", map[string]any{
		"op": "inspect", "stallId": "An"}, ctT0), "inspect theo tên")
	if r["stall"].(map[string]any)["id"] != id {
		t.Fatalf("inspect theo tên phải ra đúng sạp: %v", r["stall"])
	}
	// Đóng bởi admin: chủ không tự mở, khách không mua.
	ctOK(t, ctAdminDo(t, h, owner, "ctAdminStall", map[string]any{
		"op": "close", "stallId": id, "reason": "kiểm tra"}, ctT0), "admin đóng sạp")
	ctErr(t, doCt(t, h, owner, "ctStallOpen", map[string]any{
		"stallId": id, "open": true}, ctT0), "admin_closed", "chủ tự mở sạp admin đóng")
	ctErr(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 1, "txId": "fee0"}, ctT0),
		"admin_closed", "mua sạp admin đóng")
	// Mở lại + phí chợ 10% trừ vào tiền chủ nhận.
	ctOK(t, ctAdminDo(t, h, owner, "ctAdminConfig", map[string]any{
		"op": "set", "marketFeePct": 10.0}, ctT0), "đặt phí chợ")
	r = ctOK(t, ctAdminDo(t, h, owner, "ctAdminStallReopen",
		map[string]any{"stallId": id}, ctT0), "admin mở lại sạp")
	if r["opened"] != true {
		t.Fatalf("reopen phải mở sạp đủ điều kiện: %v", r)
	}
	cashBefore := owner.account.Cash
	r = ctOK(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 2,
		"customerKind": "thuong", "txId": "fee1"}, ctT0), "mua sau reopen")
	sale := r["sale"].(map[string]any)
	if r["bought"] != true || sale["amount"] != int64(10000) ||
		sale["marketFee"] != int64(1000) || sale["netAmount"] != int64(9000) ||
		owner.account.Cash != cashBefore+9000 {
		t.Fatalf("phí chợ 10%% phải trừ tiền chủ nhận: %v cash=%d", sale, owner.account.Cash)
	}
	// Gỡ sạp: tồn còn lại hoàn về kho chủ, sạp biến mất.
	invBefore := owner.account.Inventory["banh-mi"]
	r = ctOK(t, ctAdminDo(t, h, owner, "ctAdminStallRemove", map[string]any{
		"stallId": id, "reason": "vi phạm"}, ctT0), "admin gỡ sạp")
	if r["removed"] != true ||
		r["returnedStock"].(map[string]int)["banh-mi"] != 18 ||
		owner.account.Inventory["banh-mi"] != invBefore+18 {
		t.Fatalf("gỡ sạp phải hoàn tồn 18 về kho: %v kho=%v", r, owner.account.Inventory)
	}
	r = ctOK(t, doCt(t, h, owner, "ctState", nil, ctT0), "state sau gỡ sạp")
	if len(r["stalls"].([]map[string]any)) != 0 {
		t.Fatalf("sạp đã gỡ không được còn trong state: %v", r["stalls"])
	}
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminStallRemove",
		map[string]any{"stallId": id}, ctT0), "stall_not_found", "gỡ sạp lần hai")
	actions := ctAuditActions(t, h, owner)
	for _, want := range []string{"ctAdminStall", "ctAdminStallReopen", "ctAdminStallRemove"} {
		if !actions[want] {
			t.Fatalf("audit thiếu %s: %v", want, actions)
		}
	}
}

func TestCtAdminNpcEventQuest(t *testing.T) {
	h := ctTestHub(t)
	t.Setenv("CITY_ADMIN_KEY", ctAdminTestKey)
	owner := ctTestPlayer(h, "An", 10000000, 10)
	id := ctSetupOpenStall(t, h, owner, 5000, 20, ctT0)
	buyer := ctTestPlayer(h, "Binh", 1000000, 10)

	// NPC tùy chỉnh kèm hệ số.
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminNpc", map[string]any{
		"op": "spawn", "npcId": "npc-x", "districtId": "khong-co"}, ctT0),
		"invalid_district", "npc khu lạ")
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminNpc", map[string]any{
		"op": "spawn", "npcId": "npc-x", "budgetMul": 99.0}, ctT0),
		"invalid_budget_mul", "npc hệ số quá lớn")
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminNpc", map[string]any{
		"op": "spawn", "npcId": "NPC X!"}, ctT0),
		"invalid_npc_id", "npc id xấu")
	r := ctOK(t, ctAdminDo(t, h, owner, "ctAdminNpc", map[string]any{
		"op": "spawn", "npcId": "ba-tam", "name": "Bà Tám", "kind": "vendor",
		"districtId": "hang-rong", "x": 30.0, "z": 35.0, "line": "Mua đi con!",
		"budgetMul": 2.0, "sensitivity": 0.2, "demandMul": 0.5, "weight": 20}, ctT0),
		"npc spawn")
	npc := r["npc"].(map[string]any)
	if npc["baseKind"] != "thuong" || npc["budgetMul"] != 2.0 || npc["demandMul"] != 0.5 {
		t.Fatalf("npc spawn sai hệ số: %v", npc)
	}
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminNpc", map[string]any{
		"op": "spawn", "npcId": "ba-tam"}, ctT0), "npc_exists", "npc trùng id")
	r = ctOK(t, doCt(t, h, owner, "ctState", nil, ctT0), "state có npc admin")
	if len(r["npcs"].([]map[string]any)) != 1 {
		t.Fatalf("ctState phải hiện NPC admin: %v", r["npcs"])
	}
	ctMu.Lock()
	bonus := (&ctCtx{store: ctData}).customNpcDemandBonus("hang-rong")
	ctMu.Unlock()
	if bonus != 0.5 {
		t.Fatalf("NPC demandMul phải cộng nhu cầu khu: %v", bonus)
	}
	r = ctOK(t, ctAdminDo(t, h, owner, "ctAdminNpc", map[string]any{
		"op": "update", "npcId": "ba-tam", "name": "Bà Tám Chợ",
		"kind": "vip", "demandMul": 0.25}, ctT0), "npc update")
	if r["npc"].(map[string]any)["name"] != "Bà Tám Chợ" ||
		r["npc"].(map[string]any)["baseKind"] != "vip" {
		t.Fatalf("npc update không áp: %v", r["npc"])
	}
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminNpc", map[string]any{
		"op": "update", "npcId": "khong-co", "name": "X"}, ctT0),
		"npc_not_found", "npc update lạ")

	// Sự kiện tùy chỉnh: tạo -> đang chạy -> sửa -> xóa.
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminEventCreate", map[string]any{
		"eventId": "tet"}, ctT0), "event_exists", "event trùng hệ thống")
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminEventCreate", map[string]any{
		"eventId": "hoi-cho-dem", "customerMul": 99.0}, ctT0),
		"invalid_customer_mul", "event hệ số quá lớn")
	r = ctOK(t, ctAdminDo(t, h, owner, "ctAdminEventCreate", map[string]any{
		"eventId": "hoi-cho-dem", "name": "Hội Chợ Đêm Admin",
		"districtId": "hang-rong", "customerMul": 2.0, "priceMul": 1.5,
		"durationMinutes": 60}, ctT0), "event create")
	if r["event"].(map[string]any)["id"] != "hoi-cho-dem" ||
		r["customEvent"].(map[string]any)["active"] != true {
		t.Fatalf("sự kiện admin phải đang chạy: %v", r["event"])
	}
	ctOK(t, doCt(t, h, owner, "ctEventJoin", nil, ctT0), "join sự kiện admin")
	r = ctOK(t, ctAdminDo(t, h, owner, "ctAdminEvent", map[string]any{
		"op": "update", "eventId": "hoi-cho-dem", "customerMul": 3.0}, ctT0),
		"event update")
	if r["customEvent"].(map[string]any)["customerMul"] != 3.0 {
		t.Fatalf("event update không áp: %v", r["customEvent"])
	}
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminEventDelete", map[string]any{
		"eventId": "tet"}, ctT0), "cannot_delete_builtin", "xóa sự kiện hệ thống")

	// Nhiệm vụ tùy chỉnh: target số như city-admin.html, bán đủ -> nhận.
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminQuestCreate", map[string]any{
		"questId": "ban-10", "target": 1}, ctT0), "quest_exists", "quest trùng hệ thống")
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminQuestCreate", map[string]any{
		"questId": "q-x", "target": 1, "reward": 99999999}, ctT0),
		"invalid_reward", "quest thưởng quá lớn")
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminQuestCreate", map[string]any{
		"questId": "q-x", "target": 1, "metric": "bay"}, ctT0),
		"invalid_metric", "quest metric lạ")
	r = ctOK(t, ctAdminDo(t, h, owner, "ctAdminQuestCreate", map[string]any{
		"questId": "ban-2-mon", "name": "Bán 2 món (admin)", "districtId": "hang-rong",
		"metric": "soldQty", "target": 2, "reward": 123000, "desc": "Bán 2 món bất kỳ"},
		ctT0), "quest create")
	if r["customQuest"].(map[string]any)["target"] != int64(2) {
		t.Fatalf("quest create sai target: %v", r["customQuest"])
	}
	r = ctOK(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 2,
		"customerKind": "thuong", "txId": "qbuy1"}, ctT0), "bán 2 món cho quest")
	if r["bought"] != true {
		t.Fatalf("phải bán được 2 món: %v", r)
	}
	cashBefore := owner.account.Cash
	r = ctOK(t, doCt(t, h, owner, "ctQuestClaim", map[string]any{
		"questId": "ban-2-mon", "txId": "qclaim1"}, ctT0), "nhận quest admin")
	if r["reward"] != int64(123000) || owner.account.Cash != cashBefore+123000 {
		t.Fatalf("thưởng quest admin sai: %v cash=%d", r, owner.account.Cash)
	}
	ctErr(t, doCt(t, h, owner, "ctQuestClaim", map[string]any{
		"questId": "ban-2-mon", "txId": "qclaim2"}, ctT0),
		"already_claimed", "nhận quest hai lần")
	r = ctOK(t, ctAdminDo(t, h, owner, "ctAdminQuest", map[string]any{
		"op": "update", "questId": "ban-2-mon", "target": 5, "reward": 200000}, ctT0),
		"quest update")
	if r["customQuest"].(map[string]any)["target"] != int64(5) {
		t.Fatalf("quest update không áp: %v", r["customQuest"])
	}
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminQuestDelete", map[string]any{
		"questId": "ban-10"}, ctT0), "cannot_delete_builtin", "xóa quest hệ thống")

	// Gỡ NPC / xóa sự kiện / xóa nhiệm vụ.
	ctOK(t, ctAdminDo(t, h, owner, "ctAdminNpc", map[string]any{
		"op": "remove", "npcId": "ba-tam"}, ctT0), "npc remove")
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminNpc", map[string]any{
		"op": "remove", "npcId": "ba-tam"}, ctT0), "npc_not_found", "npc remove hai lần")
	ctOK(t, ctAdminDo(t, h, owner, "ctAdminEventDelete", map[string]any{
		"eventId": "hoi-cho-dem"}, ctT0), "event delete")
	r = ctOK(t, doCt(t, h, owner, "ctEventState", nil, ctT0), "event sau xóa")
	if r["event"].(map[string]any)["id"] == "hoi-cho-dem" {
		t.Fatalf("sự kiện đã xóa không được còn chạy: %v", r["event"])
	}
	ctOK(t, ctAdminDo(t, h, owner, "ctAdminQuestDelete", map[string]any{
		"questId": "ban-2-mon"}, ctT0), "quest delete")
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminQuestDelete", map[string]any{
		"questId": "ban-2-mon"}, ctT0), "quest_not_found", "quest delete hai lần")
	actions := ctAuditActions(t, h, owner)
	for _, want := range []string{"ctAdminNpc", "ctAdminEventCreate",
		"ctAdminEventDelete", "ctAdminQuestCreate", "ctAdminQuestDelete"} {
		if !actions[want] {
			t.Fatalf("audit thiếu %s: %v", want, actions)
		}
	}
}

func TestCtAdminFraudFlagClearPenalty(t *testing.T) {
	h := ctTestHub(t)
	t.Setenv("CITY_ADMIN_KEY", ctAdminTestKey)
	owner := ctTestPlayer(h, "An", 10000000, 10)
	id := ctSetupOpenStall(t, h, owner, 5000, 20, ctT0)
	buyer := ctTestPlayer(h, "Binh", 1000000, 10)

	ctErr(t, ctAdminDo(t, h, owner, "ctAdminFraud", map[string]any{
		"op": "flag"}, ctT0), "invalid_player", "flag thiếu người")
	r := ctOK(t, ctAdminDo(t, h, owner, "ctAdminFraud", map[string]any{
		"op": "flag", "player": "An", "reason": "tự mua bán"}, ctT0), "flag An")
	if r["flag"].(map[string]any)["active"] != true {
		t.Fatalf("cờ phải active: %v", r["flag"])
	}
	r = ctOK(t, ctAdminDo(t, h, owner, "ctAdminFraud",
		map[string]any{"op": "list"}, ctT0), "fraud list")
	if len(r["flags"].([]map[string]any)) != 1 {
		t.Fatalf("fraud list phải có 1 cờ: %v", r["flags"])
	}
	// Đang bị gắn cờ: khách không mua sạp, chủ không mở sạp/nhận thưởng.
	ctErr(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 1, "txId": "fr1"}, ctT0),
		"fraud_flagged", "mua sạp người bị gắn cờ")
	ctOK(t, doCt(t, h, owner, "ctStallOpen", map[string]any{
		"stallId": id, "open": false}, ctT0), "đóng sạp khi bị cờ")
	ctErr(t, doCt(t, h, owner, "ctStallOpen", map[string]any{
		"stallId": id, "open": true}, ctT0), "fraud_flagged", "mở sạp khi bị cờ")
	ctErr(t, doCt(t, h, owner, "ctQuestClaim", map[string]any{
		"questId": "ban-10", "txId": "frq1"}, ctT0),
		"fraud_flagged", "nhận thưởng khi bị cờ")
	// Gỡ cờ -> buôn bán lại bình thường.
	ctOK(t, ctAdminDo(t, h, owner, "ctAdminFraud", map[string]any{
		"op": "clear", "player": "An"}, ctT0), "clear cờ An")
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminFraud", map[string]any{
		"op": "clear", "player": "An"}, ctT0), "fraud_not_found", "clear hai lần")
	ctOK(t, doCt(t, h, owner, "ctStallOpen", map[string]any{
		"stallId": id, "open": true}, ctT0), "mở sạp sau gỡ cờ")
	r = ctOK(t, doCt(t, h, buyer, "ctNpcBuy", map[string]any{
		"stallId": id, "itemId": "banh-mi", "qty": 1,
		"customerKind": "thuong", "txId": "fr2"}, ctT0), "mua sau gỡ cờ")
	if r["bought"] != true {
		t.Fatalf("gỡ cờ xong phải bán lại được: %v", r)
	}
	// Hình phạt trừ tiền thật + gắn cờ người chưa vào City.
	cashBefore := buyer.account.Cash
	r = ctOK(t, ctAdminDo(t, h, owner, "ctAdminFraud", map[string]any{
		"op": "penalty", "player": "Binh", "amount": 50000,
		"reason": "spam"}, ctT0), "penalty Binh")
	if buyer.account.Cash != cashBefore-50000 || r["penalty"] != int64(50000) {
		t.Fatalf("penalty phải trừ tiền thật: %v cash=%d", r, buyer.account.Cash)
	}
	ctErr(t, ctAdminDo(t, h, owner, "ctAdminFraud", map[string]any{
		"op": "penalty", "player": "Binh", "amount": -5}, ctT0),
		"invalid_amount", "penalty âm")
	ctOK(t, ctAdminDo(t, h, owner, "ctAdminFraud", map[string]any{
		"op": "flag", "player": "NguoiLa", "reason": "chặn trước"}, ctT0),
		"flag người chưa vào City")
	actions := ctAuditActions(t, h, owner)
	if !actions["ctAdminFraud"] {
		t.Fatalf("audit thiếu ctAdminFraud: %v", actions)
	}
}

func TestCtAdminPersistenceAndAudit(t *testing.T) {
	h := ctTestHub(t)
	t.Setenv("CITY_ADMIN_KEY", ctAdminTestKey)
	p := ctTestPlayer(h, "An", 10000000, 10)
	ctOK(t, ctAdminDo(t, h, p, "ctAdminConfig", map[string]any{
		"op": "set", "priceMul": 1.5, "maxPlayersCity": 777}, ctT0), "config bền")
	ctOK(t, ctAdminDo(t, h, p, "ctAdminDistrict", map[string]any{
		"op": "lock", "districtId": "hoa", "reason": "bền"}, ctT0), "khóa khu bền")
	ctOK(t, ctAdminDo(t, h, p, "ctAdminNpc", map[string]any{
		"op": "spawn", "npcId": "npc-ben", "districtId": "hang-rong"}, ctT0), "npc bền")
	ctOK(t, ctAdminDo(t, h, p, "ctAdminEventCreate", map[string]any{
		"eventId": "ev-ben", "durationMinutes": 120}, ctT0), "event bền")
	ctOK(t, ctAdminDo(t, h, p, "ctAdminQuestCreate", map[string]any{
		"questId": "q-ben", "target": 3, "reward": 1000}, ctT0), "quest bền")
	ctOK(t, ctAdminDo(t, h, p, "ctAdminFraud", map[string]any{
		"op": "flag", "player": "An", "reason": "bền"}, ctT0), "fraud bền")

	// Giả lập restart: nạp lại từ CITY_DATA_FILE.
	ctResetForTest()
	r := ctOK(t, ctAdminDo(t, h, p, "ctAdminConfig",
		map[string]any{"op": "get"}, ctT0), "config sau restart")
	cfg := r["config"].(map[string]any)
	if cfg["priceMul"] != 1.5 || cfg["maxPlayersCity"] != 777 {
		t.Fatalf("config phải bền qua restart: %v", cfg)
	}
	r = ctOK(t, ctAdminDo(t, h, p, "ctAdminDistrict",
		map[string]any{"op": "list"}, ctT0), "district sau restart")
	locked := false
	for _, d := range r["districts"].([]map[string]any) {
		if d["id"] == "hoa" && d["locked"] == true {
			locked = true
		}
	}
	if !locked {
		t.Fatalf("khóa khu phải bền qua restart: %v", r["districts"])
	}
	r = ctOK(t, ctAdminDo(t, h, p, "ctAdminNpc",
		map[string]any{"op": "list"}, ctT0), "npc sau restart")
	if len(r["npcs"].([]map[string]any)) != 1 {
		t.Fatalf("NPC phải bền qua restart: %v", r["npcs"])
	}
	r = ctOK(t, ctAdminDo(t, h, p, "ctAdminEvent",
		map[string]any{"op": "list"}, ctT0), "event sau restart")
	if len(r["customEvents"].([]map[string]any)) != 1 ||
		r["event"].(map[string]any)["id"] != "ev-ben" {
		t.Fatalf("sự kiện phải bền + còn chạy sau restart: %v", r["customEvents"])
	}
	r = ctOK(t, ctAdminDo(t, h, p, "ctAdminQuest",
		map[string]any{"op": "list"}, ctT0), "quest sau restart")
	if len(r["customQuests"].([]map[string]any)) != 1 {
		t.Fatalf("nhiệm vụ phải bền qua restart: %v", r["customQuests"])
	}
	r = ctOK(t, ctAdminDo(t, h, p, "ctAdminFraud",
		map[string]any{"op": "list"}, ctT0), "fraud sau restart")
	flags := r["flags"].([]map[string]any)
	if len(flags) != 1 || flags[0]["active"] != true {
		t.Fatalf("cờ gian lận phải bền qua restart: %v", flags)
	}
	actions := ctAuditActions(t, h, p)
	for _, want := range []string{"ctAdminConfig", "ctAdminDistrict",
		"ctAdminNpc", "ctAdminEventCreate", "ctAdminQuestCreate", "ctAdminFraud"} {
		if !actions[want] {
			t.Fatalf("audit bền thiếu %s: %v", want, actions)
		}
	}
}
