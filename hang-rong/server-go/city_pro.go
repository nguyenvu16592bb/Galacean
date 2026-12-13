package main

// city_pro.go — CITY PRO (module MỚI): thành phố buôn bán 15 khu,
// sạp hàng 30 tính năng, Build Mode, khách NPC AI phía server, kinh
// tế sỉ/lẻ, sự kiện luân phiên, thời tiết + ngày/đêm, nhiệm vụ, cộng
// đồng mở khóa khu, nhân viên, chế biến, giao hàng, thi đua, admin.
//
// Cùng server Go chung qua WS social hiện có: client gửi
// {"type":"social","action":"ct*","payload":{...}}; server trả
// socialResult như mọi module Pro. Điểm nối duy nhất ở social.go:
// dispatch tiền tố "ct" + readOnlyActions ctState/ctCatalog/
// ctRankings/ctWeather/ctStats. Không sửa logic cũ nào khác.
//
// Server quyết mọi số: giá mua/thuê sạp, giá sỉ, ngân sách + độ nhạy
// giá của khách NPC, hệ số nhu cầu mùa/sự kiện/thời tiết, thưởng
// nhiệm vụ/giao hàng/sự kiện đều ở catalog + ctCfg dưới đây; client
// chỉ mirror để hiển thị (ctCatalog trả đủ). Tồn kho sạp lấy THẬT từ
// account.Inventory (chuyển vào sạp thì trừ kho, rút ra thì cộng lại,
// khách mua thì trừ tồn sạp và cộng tiền cho chủ sạp) — không có
// doanh thu ảo: khách chỉ mua khi sạp mở + có tồn + giá trong ngưỡng
// sẵn lòng trả + tổng tiền trong ngân sách khách.
//
// Lưu bền riêng CITY_DATA_FILE (mặc định ./hangrong-city.json, atomic
// tmp+rename 0600) như guild_pro.go; tiền/kho vẫn nằm ở account trong
// snapshot chính (markDirtyLocked sau mỗi action ghi). Action tiền/
// kho bắt buộc txId idempotent (store.TxIDs, khóa theo account+txId,
// chỉ ghi khi thành công; gửi lại trả duplicate:true không trừ 2 lần).
//
// Chống farm/tự mua bán: không mua/vote sạp của chính mình; cooldown
// tick khách theo sạp + theo người gọi; trần bán/ngày theo sạp và
// theo nhân viên; mua NPC trực tiếp có cooldown theo cặp người mua–
// sạp + trần/ngày, cùng IP với chủ sạp bị trần chặt hơn (server không
// lưu IP bền, chỉ đếm theo ngày trong store). Sạp chỉ bán khi chủ
// online hoặc có nhân viên đang trực đã trả lương.
//
// Admin ctAdmin* yêu cầu payload.adminKey khớp env CITY_ADMIN_KEY
// (so sánh constant-time; env trống = admin tắt hẳn, không hardcode
// secret). Mọi admin action ghi (mutation) thành công ghi audit log
// trong store; action đọc (list/get/inspect/stats/audit) không ghi
// audit như ctAdminStats/ctAdminAudit sẵn có. Handler admin bổ sung
// khớp payload mapgame/city-admin.html (op + districtId/npcId/
// eventId/questId/player/priceMul/customerDensity/maxPlayers/...)
// đồng thời nhận tên action riêng: ctAdminStallReopen/Remove,
// ctAdminEventCreate/Delete, ctAdminQuestCreate/Delete. Cấu hình
// admin (giá/mật độ/giới hạn người/phí chợ/giờ game), khóa khu + hệ
// số riêng từng khu, NPC tùy chỉnh kèm hệ số, sự kiện/nhiệm vụ tùy
// chỉnh và cờ gian lận đều lưu bền trong CITY_DATA_FILE và có hiệu
// lực thật lên nhu cầu/giá/bán hàng/nhận thưởng phía server.

import (
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"math"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

// ---------- Cấu hình cân bằng (server quyết, ctCatalog công khai) ----------

type ctConfig struct {
	TZOffsetHours     int // múi giờ tính ngày/sự kiện/thời tiết (VN = 7)
	MaxStalls         int // sạp tối đa / người chơi
	MaxStallLevel     int
	StallStockBase    int // tổng tồn tối đa ở sạp cấp 1 (+theo cấp)
	StallStockPerLvl  int
	StallSlotsBase    int // số mặt hàng khác nhau ở sạp cấp 1
	RentDays          int // 1 kỳ thuê sạp (ngày)
	RentPctOfBuy      int // giá thuê 1 kỳ = % giá mua
	UpgradeBaseCost   int64
	PriceMin          int64
	PriceMaxRefMul    float64 // giá bán tối đa = hệ số × giá tham chiếu
	WholesaleBulkQty  int     // mua sỉ từ số lượng này được giảm
	WholesaleBulkPct  int     // % giảm khi mua sỉ số lượng lớn
	WholesaleMaxQty   int
	PromoMaxPct       int
	PromoFeePerDay    int64 // phí chạy khuyến mãi / ngày
	ComboMaxPct       int
	ComboMinItems     int
	NpcTickCooldown   int64 // giây, theo người gọi ctNpcTick
	NpcStallCooldown  int64 // giây, giữa 2 đợt khách của 1 sạp
	NpcBuyCooldown    int64 // giây, cặp người mua–sạp (ctNpcBuy)
	NpcBuyDailyCap    int   // ctNpcBuy tối đa / cặp / ngày
	SameIPDailyCap    int   // trần mua cùng IP với chủ sạp / ngày
	StallDailySaleCap int   // giao dịch tối đa / sạp / ngày
	EmployeeDailyCap  int   // giao dịch tự bán tối đa / nhân viên / ngày
	MaxBuildObjects   int
	BuildUndoKeep     int
	BuildRemoveRefund int // % hoàn tiền khi gỡ vật build
	MaxEmployees      int
	MaxDeliveries     int // đơn giao hàng đang nhận tối đa
	CompeteFee        int64
	VoteDailyCap      int   // vote tối đa / người / ngày
	ContribPointDiv   int64 // tiền đóng góp / điểm tiến trình cộng đồng
	DayStartHour      int
	NightStartHour    int
	TxKeep            int
	AuditKeep         int
	SalesLogKeep      int
}

var ctCfg = ctConfig{
	TZOffsetHours:     7,
	MaxStalls:         3,
	MaxStallLevel:     10,
	StallStockBase:    100,
	StallStockPerLvl:  50,
	StallSlotsBase:    6,
	RentDays:          7,
	RentPctOfBuy:      12,
	UpgradeBaseCost:   200000,
	PriceMin:          100,
	PriceMaxRefMul:    5,
	WholesaleBulkQty:  50,
	WholesaleBulkPct:  10,
	WholesaleMaxQty:   500,
	PromoMaxPct:       50,
	PromoFeePerDay:    20000,
	ComboMaxPct:       30,
	ComboMinItems:     2,
	NpcTickCooldown:   10,
	NpcStallCooldown:  20,
	NpcBuyCooldown:    60,
	NpcBuyDailyCap:    5,
	SameIPDailyCap:    3,
	StallDailySaleCap: 120,
	EmployeeDailyCap:  30,
	MaxBuildObjects:   50,
	BuildUndoKeep:     20,
	BuildRemoveRefund: 50,
	MaxEmployees:      5,
	MaxDeliveries:     3,
	CompeteFee:        100000,
	VoteDailyCap:      10,
	ContribPointDiv:   1000,
	DayStartHour:      6,
	NightStartHour:    18,
	TxKeep:            5000,
	AuditKeep:         500,
	SalesLogKeep:      200,
}

// ---------- Catalog: 15 khu ----------

type ctDistrictDef struct {
	ID              string
	Name            string
	Emoji           string
	LevelReq        int   // cấp người chơi yêu cầu để mở khóa cá nhân
	UnlockCost      int64 // phí mở khóa cá nhân (1 lần)
	CommunityTarget int64 // điểm cộng đồng để mở khóa toàn server (0 = mở sẵn)
	Tier            int   // bậc khu: ảnh hưởng giá sạp + lượng khách
	DemandMul       float64
	Focus           string // loại sạp được cộng nhu cầu ở khu này ("" = mọi loại)
	// Vùng tọa độ khu (mét): hình chữ nhật [MinX,MaxX]×[MinZ,MaxZ].
	MinX, MaxX, MinZ, MaxZ float64
}

// 15 khu xếp lưới 5×3, mỗi khu 100×100 m, cách nhau 20 m đường liên khu.
var ctDistrictList = []ctDistrictDef{
	{"hang-rong", "Phố Hàng Rong", "🧺", 1, 0, 0, 1, 1.0, "", 0, 100, 0, 100},
	{"am-thuc", "Phố Ẩm Thực", "🍜", 3, 100000, 500, 1, 1.25, "an", 120, 220, 0, 100},
	{"thoi-trang", "Phố Thời Trang", "👗", 5, 200000, 1000, 2, 1.2, "quan-ao", 240, 340, 0, 100},
	{"gia-dung", "Khu Gia Dụng", "🏠", 5, 200000, 1000, 2, 1.1, "phu-kien", 360, 460, 0, 100},
	{"hoa", "Chợ Hoa", "🌸", 8, 300000, 2000, 2, 1.2, "hoa", 480, 580, 0, 100},
	{"ca", "Chợ Cá", "🐟", 8, 300000, 2000, 2, 1.2, "ca", 0, 100, 120, 220},
	{"cho-dau-moi", "Chợ Đầu Mối", "🚛", 10, 500000, 3000, 3, 1.15, "rau", 120, 220, 120, 220},
	{"thuong-mai", "Trung Tâm Thương Mại", "🏬", 15, 1000000, 5000, 3, 1.35, "", 240, 340, 120, 220},
	{"dan-cu", "Khu Dân Cư", "🏘️", 3, 100000, 500, 1, 1.05, "rau", 360, 460, 120, 220},
	{"quang-truong", "Quảng Trường", "⛲", 12, 800000, 4000, 3, 1.3, "", 480, 580, 120, 220},
	{"vui-choi", "Khu Vui Chơi", "🎡", 12, 800000, 4000, 3, 1.3, "an", 0, 100, 240, 340},
	{"su-kien", "Khu Sự Kiện", "🎪", 15, 1000000, 5000, 3, 1.4, "", 120, 220, 240, 340},
	{"ben-xe", "Bến Xe", "🚌", 6, 250000, 1500, 2, 1.15, "an", 240, 340, 240, 340},
	{"cong-vien", "Công Viên", "🌳", 6, 250000, 1500, 2, 1.1, "hoa", 360, 460, 240, 340},
	{"vip", "Khu VIP", "👑", 30, 5000000, 20000, 5, 1.8, "", 480, 580, 240, 340},
}

var ctDistrictByID = func() map[string]*ctDistrictDef {
	m := make(map[string]*ctDistrictDef, len(ctDistrictList))
	for i := range ctDistrictList {
		m[ctDistrictList[i].ID] = &ctDistrictList[i]
	}
	return m
}()

// ctForbiddenZone: vùng cấm đặt sạp/vật build trong 1 khu (đường,
// spawn, công trình). Tọa độ tuyệt đối, suy từ khung khu.
type ctZone struct {
	Kind                   string // road|spawn|building
	MinX, MaxX, MinZ, MaxZ float64
}

func ctZonesOf(d *ctDistrictDef) []ctZone {
	cx, cz := (d.MinX+d.MaxX)/2, (d.MinZ+d.MaxZ)/2
	return []ctZone{
		// Điểm spawn ở tâm khu (vuông 12×12 quanh giao lộ) kiểm trước
		// đường để reason đúng forbidden_spawn tại tâm.
		{"spawn", cx - 6, cx + 6, cz - 6, cz + 6},
		// Đường chữ thập qua tâm khu (rộng 8 m).
		{"road", cx - 4, cx + 4, d.MinZ, d.MaxZ},
		{"road", d.MinX, d.MaxX, cz - 4, cz + 4},
		// Công trình cố định 4 góc phần tư.
		{"building", d.MinX + 6, d.MinX + 26, d.MinZ + 6, d.MinZ + 26},
		{"building", d.MaxX - 26, d.MaxX - 6, d.MinZ + 6, d.MinZ + 26},
		{"building", d.MinX + 6, d.MinX + 26, d.MaxZ - 26, d.MaxZ - 6},
		{"building", d.MaxX - 26, d.MaxX - 6, d.MaxZ - 26, d.MaxZ - 6},
	}
}

// ctPlaceCheck kiểm tọa độ đặt trong khu: trong biên (chừa lề theo
// bán kính vật) và không chồng vùng cấm. Trả "" nếu hợp lệ, ngược
// lại là reason: out_of_bounds|forbidden_road|forbidden_spawn|
// forbidden_building.
func ctPlaceCheck(d *ctDistrictDef, x, z, radius float64) string {
	if math.IsNaN(x) || math.IsNaN(z) || math.IsInf(x, 0) || math.IsInf(z, 0) {
		return "invalid_position"
	}
	if x-radius < d.MinX || x+radius > d.MaxX || z-radius < d.MinZ || z+radius > d.MaxZ {
		return "out_of_bounds"
	}
	for _, zn := range ctZonesOf(d) {
		if x+radius > zn.MinX && x-radius < zn.MaxX && z+radius > zn.MinZ && z-radius < zn.MaxZ {
			return "forbidden_" + zn.Kind
		}
	}
	return ""
}

// ---------- Catalog: loại sạp + hàng hóa ----------

type ctStallKind struct {
	ID       string
	Name     string
	Emoji    string
	BaseCost int64 // giá mua sạp ở khu bậc 1 (nhân theo bậc khu)
}

var ctStallKinds = []ctStallKind{
	{"rau", "Sạp Rau Củ", "🥬", 300000},
	{"an", "Sạp Ăn Uống", "🍜", 400000},
	{"hoa", "Sạp Hoa", "💐", 350000},
	{"quan-ao", "Sạp Quần Áo", "👕", 600000},
	{"ca", "Sạp Cá Tươi", "🐟", 450000},
	{"phu-kien", "Sạp Phụ Kiện", "👜", 550000},
}

var ctStallKindByID = func() map[string]*ctStallKind {
	m := make(map[string]*ctStallKind, len(ctStallKinds))
	for i := range ctStallKinds {
		m[ctStallKinds[i].ID] = &ctStallKinds[i]
	}
	return m
}()

// ctGood: hàng hóa bán ở sạp. ItemID là khóa trong account.Inventory
// thật — phần lớn trùng catalog inventory_pro (giá sỉ = inv Price,
// giá tham chiếu = inv Sell); món riêng của City (ct-*) khai giá tại
// đây. Wholesale = giá nhập sỉ, Ref = giá bán tham chiếu (khách NPC
// so giá sạp với Ref để quyết mua).
type ctGood struct {
	ItemID    string
	Name      string
	Emoji     string
	Category  string // rau|an|hoa|quan-ao|ca|phu-kien
	Wholesale int64
	Ref       int64
}

var ctGoods = []ctGood{
	// Rau củ
	{"ca-chua", "Cà chua vườn", "🍅", "rau", 6000, 12000},
	{"xoai-cat", "Xoài cát", "🥭", "rau", 10000, 20000},
	{"ct-rau-muong", "Rau muống", "🥬", "rau", 4000, 9000},
	{"ct-bap-cai", "Bắp cải", "🥦", "rau", 5000, 11000},
	{"ct-khoai-lang", "Khoai lang", "🍠", "rau", 4500, 10000},
	{"trung-ga", "Trứng gà ta", "🥚", "rau", 3000, 6000},
	// Ăn uống
	{"banh-mi", "Bánh mì thịt", "🥖", "an", 8000, 15000},
	{"hu-tieu", "Hủ tiếu gõ", "🍜", "an", 15000, 30000},
	{"tra-da", "Trà đá", "🍵", "an", 1000, 3000},
	{"nuoc-mia", "Nước mía", "🧃", "an", 5000, 10000},
	{"xoi", "Xôi gà", "🍙", "an", 7000, 14000},
	{"ca-phe", "Cà phê sữa đá", "☕", "an", 8000, 18000},
	{"kem-chuoi", "Kem chuối", "🍌", "an", 3000, 7000},
	{"che-dau-xanh", "Chè đậu xanh", "🍧", "an", 6000, 12000},
	// Hoa
	{"hoa-tuoi", "Hoa tươi", "💐", "hoa", 15000, 35000},
	{"ct-hoa-hong", "Hoa hồng", "🌹", "hoa", 20000, 45000},
	{"ct-hoa-cuc", "Hoa cúc", "🌼", "hoa", 12000, 28000},
	{"ct-lan-ho-diep", "Lan hồ điệp", "🪷", "hoa", 60000, 130000},
	// Quần áo
	{"ao-thun", "Áo thun", "👕", "quan-ao", 40000, 80000},
	{"quan-short", "Quần short", "🩳", "quan-ao", 50000, 100000},
	{"dep-to-ong", "Dép tổ ong", "🩴", "quan-ao", 15000, 35000},
	{"giay-the-thao", "Giày thể thao", "👟", "quan-ao", 120000, 220000},
	{"ct-ao-dai", "Áo dài", "🥻", "quan-ao", 250000, 500000},
	// Cá
	{"ct-ca-ro", "Cá rô đồng", "🐟", "ca", 25000, 50000},
	{"ct-ca-loc", "Cá lóc", "🐠", "ca", 40000, 80000},
	{"ct-tom-su", "Tôm sú", "🦐", "ca", 90000, 180000},
	{"ct-cua-bien", "Cua biển", "🦀", "ca", 150000, 300000},
	// Phụ kiện
	{"mu-luoi-trai", "Mũ lưỡi trai", "🧢", "phu-kien", 25000, 55000},
	{"kinh-mat", "Kính mát", "🕶️", "phu-kien", 30000, 70000},
	{"tui-xach", "Túi xách", "👜", "phu-kien", 80000, 160000},
	{"do-choi", "Đồ chơi trẻ em", "🧸", "phu-kien", 20000, 45000},
	{"ct-dong-ho", "Đồng hồ đeo tay", "⌚", "phu-kien", 300000, 650000},
}

var ctGoodByID = func() map[string]*ctGood {
	m := make(map[string]*ctGood, len(ctGoods))
	for i := range ctGoods {
		m[ctGoods[i].ItemID] = &ctGoods[i]
	}
	return m
}()

// ---------- Catalog: trang trí sạp (Style) ----------

// Mỗi trường style là whitelist mã -> chi phí mua 1 lần (0 = mặc định).
// Điểm thu hút khách (attract) tính từ style đã mua.
var ctStyleOptions = map[string]map[string]int64{
	"color":      {"do": 0, "xanh": 50000, "vang": 50000, "hong": 80000, "tim": 80000, "den": 100000, "trang": 60000},
	"roof":       {"bat": 0, "mai-ngoi": 150000, "mai-la": 80000, "mai-vom": 300000, "mai-den-long": 250000},
	"sign":       {"go": 0, "den-led": 200000, "neon": 350000, "chu-noi": 250000},
	"light":      {"none": 0, "bong-den": 60000, "den-long": 120000, "led-day": 180000, "hao-quang": 500000},
	"ads":        {"none": 0, "bang-nho": 50000, "bang-lon": 150000, "man-hinh": 600000},
	"cabinet":    {"go": 0, "kinh": 200000, "inox": 300000},
	"shelf":      {"go": 0, "sat": 100000, "kinh": 180000},
	"tableChair": {"none": 0, "nhua": 80000, "go": 150000, "cafe": 300000},
}

func ctStyleScore(s ctStallStyle) int {
	score := 0
	for field, code := range map[string]string{
		"color": s.Color, "roof": s.Roof, "sign": s.Sign, "light": s.Light,
		"ads": s.Ads, "cabinet": s.Cabinet, "shelf": s.Shelf, "tableChair": s.TableChair,
	} {
		if cost := ctStyleOptions[field][code]; cost > 0 {
			score++
		}
	}
	return score // 0..8
}

// 30 tính năng sạp (công khai qua ctCatalog để client dựng UI đủ).
var ctStallFeatures = []string{
	"buy", "rent", "place", "move", "rotate", "upgrade",
	"style-color", "style-roof", "style-sign", "style-name",
	"style-light", "style-ads", "style-cabinet", "style-shelf",
	"style-table-chair", "open-close", "price", "stock-in", "stock-out",
	"template-save", "template-load", "stats", "promo", "combo",
	"npc-customers", "employee", "vote", "rating", "ranking", "compete",
}

// ---------- Catalog: Build Mode ----------

type ctBuildDef struct {
	ID     string
	Name   string
	Emoji  string
	Cost   int64
	Radius float64
}

var ctBuildCatalog = []ctBuildDef{
	{"den-duong", "Đèn đường", "💡", 80000, 0.6},
	{"cay-xanh", "Cây xanh", "🌳", 60000, 1.2},
	{"ghe-da", "Ghế đá", "🪑", 50000, 0.8},
	{"ban-tra", "Bàn trà", "🍵", 70000, 1.0},
	{"tu-trung-bay", "Tủ trưng bày", "🗄️", 150000, 1.0},
	{"ke-hang", "Kệ hàng", "🪜", 90000, 1.0},
	{"bang-quang-cao", "Bảng quảng cáo", "🪧", 120000, 0.8},
	{"chau-hoa", "Chậu hoa", "🪴", 40000, 0.6},
	{"du-che", "Dù che nắng", "⛱️", 100000, 1.4},
	{"tuong-linh-vat", "Tượng linh vật", "🗿", 500000, 1.5},
	{"cong-chao", "Cổng chào", "⛩️", 800000, 2.0},
	{"dai-phun-nuoc", "Đài phun nước", "⛲", 1000000, 2.5},
}

var ctBuildByID = func() map[string]*ctBuildDef {
	m := make(map[string]*ctBuildDef, len(ctBuildCatalog))
	for i := range ctBuildCatalog {
		m[ctBuildCatalog[i].ID] = &ctBuildCatalog[i]
	}
	return m
}()

// ---------- Catalog: khách NPC ----------

type ctNpcKind struct {
	ID          string
	Name        string
	Emoji       string
	BudgetMin   int64
	BudgetMax   int64
	Sensitivity float64 // 0..1: càng cao càng nhạy giá (sẵn lòng trả thấp)
	QtyMin      int
	QtyMax      int
	Weight      int // trọng số xuất hiện khi tick
	PrefCat     string
}

var ctNpcKinds = []ctNpcKind{
	{"thuong", "Khách thường", "🚶", 50000, 300000, 0.5, 1, 3, 40, ""},
	{"vip", "Khách VIP", "🤵", 1000000, 5000000, 0.1, 1, 5, 5, ""},
	{"kho-tinh", "Khách khó tính", "🧐", 100000, 500000, 0.8, 1, 2, 10, ""},
	{"si", "Khách mua sỉ", "🚛", 2000000, 10000000, 0.7, 10, 40, 5, ""},
	{"du-lich", "Khách du lịch", "🧳", 200000, 1000000, 0.3, 1, 4, 12, ""},
	{"quen", "Khách quen", "😊", 100000, 600000, 0.35, 1, 4, 12, ""},
	{"san-giam", "Khách săn giảm giá", "🏷️", 50000, 400000, 0.9, 1, 6, 10, ""},
	{"bi-an", "Khách bí ẩn", "🎭", 500000, 3000000, 0.2, 1, 3, 2, ""},
	{"su-kien", "Khách sự kiện", "🎉", 200000, 1500000, 0.25, 1, 6, 4, ""},
}

var ctNpcByID = func() map[string]*ctNpcKind {
	m := make(map[string]*ctNpcKind, len(ctNpcKinds))
	for i := range ctNpcKinds {
		m[ctNpcKinds[i].ID] = &ctNpcKinds[i]
	}
	return m
}()

// ---------- Catalog: nhân viên / chế biến / nhiệm vụ / sự kiện ----------

type ctEmployeeRole struct {
	ID       string
	Name     string
	Emoji    string
	HireCost int64
	WageDay  int64 // lương / ngày
	SellMul  float64
}

var ctEmployeeRoles = []ctEmployeeRole{
	{"ban-hang", "Nhân viên bán hàng", "🧑‍💼", 200000, 50000, 1.0},
	{"thu-ngan", "Thu ngân", "🧾", 300000, 70000, 1.15},
	{"giao-hang", "Nhân viên giao hàng", "🛵", 250000, 60000, 0.9},
	{"quan-ly", "Quản lý sạp", "👔", 1000000, 200000, 1.5},
}

var ctEmployeeRoleByID = func() map[string]*ctEmployeeRole {
	m := make(map[string]*ctEmployeeRole, len(ctEmployeeRoles))
	for i := range ctEmployeeRoles {
		m[ctEmployeeRoles[i].ID] = &ctEmployeeRoles[i]
	}
	return m
}()

var ctUniforms = map[string]int64{
	"none": 0, "ao-do": 50000, "ao-xanh": 50000, "ao-vang": 80000,
	"vest": 200000, "ao-dai": 300000,
}

type ctRecipe struct {
	ID     string
	Name   string
	Emoji  string
	Inputs map[string]int
	Output string
	OutQty int
	Fee    int64
}

var ctRecipes = []ctRecipe{
	{"nuoc-ep", "Ép nước cam", "🍊", map[string]int{"ct-rau-muong": 1, "tra-da": 2}, "nuoc-mia", 3, 5000},
	{"xoi-trung", "Xôi trứng", "🍳", map[string]int{"xoi": 1, "trung-ga": 2}, "banh-mi", 2, 8000},
	{"ca-kho", "Cá kho tộ", "🍲", map[string]int{"ct-ca-ro": 2, "ca-chua": 1}, "hu-tieu", 2, 15000},
	{"bo-hoa", "Bó hoa cưới", "💐", map[string]int{"ct-hoa-hong": 3, "ct-hoa-cuc": 2}, "hoa-tuoi", 2, 20000},
	{"tom-rang", "Tôm rang muối", "🦐", map[string]int{"ct-tom-su": 2, "tra-da": 1}, "ct-cua-bien", 1, 30000},
	{"set-qua", "Set quà phụ kiện", "🎁", map[string]int{"mu-luoi-trai": 1, "kinh-mat": 1}, "tui-xach", 1, 25000},
	{"rau-tron", "Rau trộn thập cẩm", "🥗", map[string]int{"ct-rau-muong": 2, "ct-bap-cai": 1, "ca-chua": 1}, "banh-trang-tron", 3, 6000},
	{"che-thap-cam", "Chè thập cẩm", "🍧", map[string]int{"che-dau-xanh": 1, "kem-chuoi": 1}, "sinh-to-bo", 2, 7000},
}

var ctRecipeByID = func() map[string]*ctRecipe {
	m := make(map[string]*ctRecipe, len(ctRecipes))
	for i := range ctRecipes {
		m[ctRecipes[i].ID] = &ctRecipes[i]
	}
	return m
}()

type ctQuestDef struct {
	ID     string
	Name   string
	Emoji  string
	Metric string // soldQty|revenue|wholesale|contrib|delivery|produce|build|vote
	Target int64
	Reward int64
}

var ctQuestList = []ctQuestDef{
	{"ban-10", "Bán 10 món", "🛒", "soldQty", 10, 50000},
	{"ban-50", "Bán 50 món", "🛍️", "soldQty", 50, 200000},
	{"doanh-thu-500k", "Doanh thu 500k", "💰", "revenue", 500000, 100000},
	{"nhap-si", "Nhập sỉ 1 lần", "🚛", "wholesale", 1, 30000},
	{"dong-gop", "Đóng góp cộng đồng", "🤝", "contrib", 1, 30000},
	{"giao-hang", "Hoàn thành 1 đơn giao", "🛵", "delivery", 1, 80000},
	{"che-bien", "Chế biến 1 lần", "🍳", "produce", 1, 40000},
	{"xay-dung", "Đặt 1 vật build", "🏗️", "build", 1, 40000},
	{"binh-chon", "Bình chọn 1 sạp", "⭐", "vote", 1, 20000},
}

var ctQuestByID = func() map[string]*ctQuestDef {
	m := make(map[string]*ctQuestDef, len(ctQuestList))
	for i := range ctQuestList {
		m[ctQuestList[i].ID] = &ctQuestList[i]
	}
	return m
}()

// Sự kiện: cửa sổ lịch cố định (tháng/ngày) hoặc luân phiên cuối tuần
// theo số tuần. DemandMul nhân nhu cầu, FocusCat cộng thêm cho 1 loại.
type ctEventDef struct {
	ID        string
	Name      string
	Emoji     string
	DemandMul float64
	FocusCat  string
	FocusMul  float64
	// Cửa sổ cố định: [StartM/StartD, EndM/EndD] (0 = không cố định).
	StartM, StartD, EndM, EndD int
	WeekendSlot                int // >=0: slot luân phiên cuối tuần (mod 4)
}

var ctEventList = []ctEventDef{
	{"tet", "Tết Nguyên Đán", "🧧", 1.8, "hoa", 1.5, 1, 20, 2, 10, -1},
	{"trung-thu", "Trung Thu", "🏮", 1.5, "an", 1.5, 9, 15, 10, 5, -1},
	{"giang-sinh", "Giáng Sinh", "🎄", 1.6, "phu-kien", 1.5, 12, 20, 12, 26, -1},
	{"he", "Lễ Hội Mùa Hè", "☀️", 1.4, "an", 1.3, 6, 1, 8, 31, -1},
	{"ky-niem", "Kỷ Niệm Thành Phố", "🎂", 1.5, "", 1, 12, 12, 12, 14, -1},
	{"hoi-cho", "Hội Chợ Cuối Tuần", "🎪", 1.5, "", 1, 0, 0, 0, 0, 0},
	{"am-thuc", "Lễ Hội Ẩm Thực", "🍜", 1.4, "an", 1.6, 0, 0, 0, 0, 1},
	{"thoi-trang", "Tuần Lễ Thời Trang", "👗", 1.4, "quan-ao", 1.6, 0, 0, 0, 0, 2},
	{"cho-dem", "Chợ Đêm", "🌙", 1.45, "", 1, 0, 0, 0, 0, 3},
}

var ctEventByID = func() map[string]*ctEventDef {
	m := make(map[string]*ctEventDef, len(ctEventList))
	for i := range ctEventList {
		m[ctEventList[i].ID] = &ctEventList[i]
	}
	return m
}()

// Thưởng sự kiện theo mốc điểm (điểm = doanh thu trong sự kiện / 10000).
var ctEventRewardTiers = []struct {
	Points int64
	Reward int64
}{{10, 100000}, {50, 500000}, {200, 2000000}, {1000, 10000000}}

// ---------- Kiểu bền (CITY_DATA_FILE) ----------

type ctStallStyle struct {
	Color      string `json:"color"`
	Roof       string `json:"roof"`
	Sign       string `json:"sign"`
	Name       string `json:"name"` // tên bảng hiệu
	Light      string `json:"light"`
	Ads        string `json:"ads"`
	Cabinet    string `json:"cabinet"`
	Shelf      string `json:"shelf"`
	TableChair string `json:"tableChair"`
}

func ctDefaultStyle(ownerName string) ctStallStyle {
	return ctStallStyle{Color: "do", Roof: "bat", Sign: "go",
		Name: "Sạp " + ownerName, Light: "none", Ads: "none",
		Cabinet: "go", Shelf: "go", TableChair: "none"}
}

type ctStall struct {
	ID          string           `json:"id"`
	OwnerKey    string           `json:"ownerKey"`
	OwnerName   string           `json:"ownerName"`
	OwnerIP     string           `json:"ownerIp,omitempty"` // chống tự mua cùng IP
	District    string           `json:"district"`
	Kind        string           `json:"kind"`
	Level       int              `json:"level"`
	Owned       bool             `json:"owned"`     // false = thuê
	RentUntil   int64            `json:"rentUntil"` // unix; 0 nếu sở hữu
	Placed      bool             `json:"placed"`
	X           float64          `json:"x"`
	Z           float64          `json:"z"`
	Rot         float64          `json:"rot"`
	Open        bool             `json:"open"`
	Style       ctStallStyle     `json:"style"`
	Stock       map[string]int   `json:"stock"`
	Prices      map[string]int64 `json:"prices"`
	PromoPct    int              `json:"promoPct"`
	PromoUntil  int64            `json:"promoUntil"`
	ComboItems  []string         `json:"comboItems,omitempty"`
	ComboPct    int              `json:"comboPct"`
	Revenue     int64            `json:"revenue"`
	Cost        int64            `json:"cost"`
	SoldQty     int64            `json:"soldQty"`
	RatingSum   int64            `json:"ratingSum"`
	RatingCnt   int64            `json:"ratingCnt"`
	Votes       int64            `json:"votes"`
	AdminClosed bool             `json:"adminClosed,omitempty"` // admin đóng: chủ không tự mở lại được
	CreatedAt   int64            `json:"createdAt"`
	LastSaleAt  int64            `json:"lastSaleAt"`
	LastNpcAt   int64            `json:"lastNpcAt"`
	SalesDay    string           `json:"salesDay"`
	SalesToday  int              `json:"salesToday"`
}

func (s *ctStall) stockTotal() int {
	n := 0
	for _, q := range s.Stock {
		n += q
	}
	return n
}

func (s *ctStall) stockCap() int {
	return ctCfg.StallStockBase + (s.Level-1)*ctCfg.StallStockPerLvl
}

func (s *ctStall) slotsCap() int { return ctCfg.StallSlotsBase + (s.Level - 1) }

func (s *ctStall) rating() float64 {
	if s.RatingCnt == 0 {
		return 0
	}
	return math.Round(float64(s.RatingSum)/float64(s.RatingCnt)*10) / 10
}

// priceOf: giá hiệu dụng sau khuyến mãi (combo xử lý riêng khi mua đủ bộ).
func (s *ctStall) priceOf(itemID string, now time.Time) int64 {
	p := s.Prices[itemID]
	if p <= 0 {
		if g := ctGoodByID[itemID]; g != nil {
			p = g.Ref
		}
	}
	if s.PromoPct > 0 && now.Unix() < s.PromoUntil {
		p = p * int64(100-s.PromoPct) / 100
	}
	if p < 1 {
		p = 1
	}
	return p
}

type ctBuildObject struct {
	ID       string  `json:"id"`
	Kind     string  `json:"kind"`
	District string  `json:"district"`
	X        float64 `json:"x"`
	Z        float64 `json:"z"`
	Rot      float64 `json:"rot"`
	Scale    float64 `json:"scale"`
}

type ctTemplate struct {
	Name       string           `json:"name"`
	Style      ctStallStyle     `json:"style"`
	Prices     map[string]int64 `json:"prices"`
	ComboItems []string         `json:"comboItems,omitempty"`
	ComboPct   int              `json:"comboPct"`
}

type ctEmployee struct {
	ID         string `json:"id"`
	Role       string `json:"role"`
	Name       string `json:"name"`
	Level      int    `json:"level"`
	Uniform    string `json:"uniform"`
	StallID    string `json:"stallId"`
	HiredAt    int64  `json:"hiredAt"`
	PaidUntil  int64  `json:"paidUntil"` // đã trả lương tới mốc này
	SalesDay   string `json:"salesDay"`
	SalesToday int    `json:"salesToday"`
	SoldTotal  int64  `json:"soldTotal"`
}

type ctDelivery struct {
	ID       string `json:"id"`
	ItemID   string `json:"itemId"`
	Qty      int    `json:"qty"`
	Reward   int64  `json:"reward"`
	District string `json:"district"`
	Deadline int64  `json:"deadline"`
	Accepted int64  `json:"acceptedAt"`
}

type ctPlayer struct {
	Key        string                     `json:"key"`
	Name       string                     `json:"name"`
	Unlocks    map[string]bool            `json:"unlocks"` // khu đã mở khóa cá nhân
	Templates  map[string]*ctTemplate     `json:"templates"`
	Build      []ctBuildObject            `json:"build"`
	BuildUndo  [][]ctBuildObject          `json:"buildUndo,omitempty"`
	BuildRedo  [][]ctBuildObject          `json:"buildRedo,omitempty"`
	Layouts    map[string][]ctBuildObject `json:"layouts"`
	Employees  []*ctEmployee              `json:"employees"`
	Deliveries []*ctDelivery              `json:"deliveries"`
	// Nhiệm vụ ngày: day -> metric -> tiến trình; claimed day|quest.
	QuestDay     string           `json:"questDay"`
	QuestProg    map[string]int64 `json:"questProg"`
	QuestClaimed map[string]bool  `json:"questClaimed"`
	// Sự kiện: instanceID -> điểm / đã tham gia / đã nhận thưởng mốc.
	EventPoints  map[string]int64 `json:"eventPoints"`
	EventJoined  map[string]bool  `json:"eventJoined"`
	EventClaimed map[string]int   `json:"eventClaimed"` // instance -> số mốc đã nhận
	// Vote: day|stallID -> true; đếm vote/ngày.
	VoteMarks map[string]bool `json:"voteMarks"`
	// Thi đua tuần: weekKey -> stallID + doanh thu mốc đầu.
	CompeteWeek  string `json:"competeWeek"`
	CompeteStall string `json:"competeStall"`
	CompeteBase  int64  `json:"competeBase"`
	// Chống farm mua NPC: stallID -> lần mua cuối; day|stallID -> số lần.
	NpcBuyAt    map[string]int64 `json:"npcBuyAt"`
	NpcBuyCount map[string]int   `json:"npcBuyCount"`
	LastNpcTick int64            `json:"lastNpcTick"`
	// Thống kê trọn đời.
	StatRevenue   int64 `json:"statRevenue"`
	StatCost      int64 `json:"statCost"`
	StatSoldQty   int64 `json:"statSoldQty"`
	StatWholesale int64 `json:"statWholesale"`
	StatContrib   int64 `json:"statContrib"`
}

func ctNewPlayer(key, name string) *ctPlayer {
	return &ctPlayer{
		Key: key, Name: name,
		Unlocks:   map[string]bool{"hang-rong": true},
		Templates: map[string]*ctTemplate{}, Layouts: map[string][]ctBuildObject{},
		QuestProg: map[string]int64{}, QuestClaimed: map[string]bool{},
		EventPoints: map[string]int64{}, EventJoined: map[string]bool{},
		EventClaimed: map[string]int{}, VoteMarks: map[string]bool{},
		NpcBuyAt: map[string]int64{}, NpcBuyCount: map[string]int{},
	}
}

func (cp *ctPlayer) normalize() {
	if cp.Unlocks == nil {
		cp.Unlocks = map[string]bool{}
	}
	cp.Unlocks["hang-rong"] = true
	if cp.Templates == nil {
		cp.Templates = map[string]*ctTemplate{}
	}
	if cp.Layouts == nil {
		cp.Layouts = map[string][]ctBuildObject{}
	}
	if cp.QuestProg == nil {
		cp.QuestProg = map[string]int64{}
	}
	if cp.QuestClaimed == nil {
		cp.QuestClaimed = map[string]bool{}
	}
	if cp.EventPoints == nil {
		cp.EventPoints = map[string]int64{}
	}
	if cp.EventJoined == nil {
		cp.EventJoined = map[string]bool{}
	}
	if cp.EventClaimed == nil {
		cp.EventClaimed = map[string]int{}
	}
	if cp.VoteMarks == nil {
		cp.VoteMarks = map[string]bool{}
	}
	if cp.NpcBuyAt == nil {
		cp.NpcBuyAt = map[string]int64{}
	}
	if cp.NpcBuyCount == nil {
		cp.NpcBuyCount = map[string]int{}
	}
}

type ctDistrictState struct {
	Progress   int64 `json:"progress"`
	UnlockedAt int64 `json:"unlockedAt"`
	Sales      int64 `json:"sales"`
	Revenue    int64 `json:"revenue"`
	// Admin (ctAdminDistrict): khóa khu + ghi đè hiển thị/hệ số.
	// Con trỏ = chưa đặt (dùng mặc định catalog); đặt 0 là giá trị thật.
	Locked          bool     `json:"locked,omitempty"`
	LockReason      string   `json:"lockReason,omitempty"`
	NameOverride    string   `json:"nameOverride,omitempty"`
	PriceMul        *float64 `json:"priceMul,omitempty"`
	CustomerDensity *float64 `json:"customerDensity,omitempty"`
	MaxPlayers      *int     `json:"maxPlayers,omitempty"`
	UnlockLevel     *int     `json:"unlockLevel,omitempty"`
}

type ctSaleLog struct {
	TS        int64  `json:"ts"`
	StallID   string `json:"stallId"`
	OwnerName string `json:"ownerName"`
	District  string `json:"district"`
	ItemID    string `json:"itemId"`
	Qty       int    `json:"qty"`
	Amount    int64  `json:"amount"`
	Customer  string `json:"customer"`
}

type ctAuditEntry struct {
	TS     int64  `json:"ts"`
	Actor  string `json:"actor"`
	Action string `json:"action"`
	Detail string `json:"detail"`
}

// ctAdminConfigState: cấu hình toàn phố do ctAdminConfig đặt (lưu bền).
// Con trỏ = chưa đặt -> mặc định an toàn trong các getter ctCfg*.
type ctAdminConfigState struct {
	PriceMul              *float64 `json:"priceMul,omitempty"`
	CustomerDensity       *float64 `json:"customerDensity,omitempty"`
	NpcDensity            *float64 `json:"npcDensity,omitempty"`
	MaxPlayersPerDistrict *int     `json:"maxPlayersPerDistrict,omitempty"`
	MaxPlayersCity        *int     `json:"maxPlayersCity,omitempty"`
	MarketFeePct          *float64 `json:"marketFeePct,omitempty"`
	GameHour              *float64 `json:"gameHour,omitempty"`
}

// ctCustomNpc: NPC do admin thêm (ctAdminNpc) kèm hệ số. Kind là mã
// tự do của trang admin (vendor/customer/police/...); BaseKind là
// loại khách hệ thống dùng để tính ngân sách/độ nhạy khi NPC này kéo
// khách tới sạp cùng khu. DemandMul = phần nhu cầu cộng thêm (0.2 =
// +20% khách kỳ vọng của sạp cùng khu, tổng trần +200%).
type ctCustomNpc struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Kind        string   `json:"kind"`
	BaseKind    string   `json:"baseKind"`
	District    string   `json:"district,omitempty"`
	X           float64  `json:"x"`
	Z           float64  `json:"z"`
	Line        string   `json:"line,omitempty"`
	BudgetMul   float64  `json:"budgetMul"`
	Sensitivity *float64 `json:"sensitivity,omitempty"`
	DemandMul   float64  `json:"demandMul"`
	Weight      int      `json:"weight"`
	CreatedAt   int64    `json:"createdAt"`
	UpdatedAt   int64    `json:"updatedAt"`
}

// ctCustomEvent: sự kiện do admin tạo (ctAdminEvent create). Đang
// chạy khi StartsAt <= now < EndsAt; thắng lịch cố định/cuối tuần
// nhưng thua sự kiện admin ép bằng ctAdminEventForce.
type ctCustomEvent struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Emoji       string  `json:"emoji,omitempty"`
	District    string  `json:"district,omitempty"` // rỗng = toàn phố
	CustomerMul float64 `json:"customerMul"`
	PriceMul    float64 `json:"priceMul"` // nhân ngưỡng sẵn lòng trả của khách
	StartsAt    int64   `json:"startsAt"`
	EndsAt      int64   `json:"endsAt"`
	CreatedAt   int64   `json:"createdAt"`
	UpdatedAt   int64   `json:"updatedAt"`
}

// ctCustomQuest: nhiệm vụ ngày do admin tạo (ctAdminQuest create),
// tiến trình theo Metric như nhiệm vụ hệ thống, nhận thưởng qua
// ctQuestClaim. District chỉ là phạm vi hiển thị (tiến trình metric
// là toàn phố, server không bịa tiến trình theo khu).
type ctCustomQuest struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Emoji     string `json:"emoji,omitempty"`
	District  string `json:"district,omitempty"`
	Metric    string `json:"metric"`
	Target    int64  `json:"target"`
	Reward    int64  `json:"reward"`
	Desc      string `json:"desc,omitempty"`
	CreatedAt int64  `json:"createdAt"`
	UpdatedAt int64  `json:"updatedAt"`
}

// ctFraudFlag: cờ gian lận (ctAdminFraud). Đang active thì người bị
// gắn không kiếm tiền qua City (khách NPC không mua sạp của họ,
// ctNpcBuy/nhận thưởng nhiệm vụ/sự kiện/giao hàng bị chặn) tới khi
// admin gỡ cờ. Gỡ cờ giữ bản ghi (active=false) để tra cứu.
type ctFraudFlag struct {
	PlayerKey  string `json:"playerKey"`
	PlayerName string `json:"playerName"`
	Reason     string `json:"reason,omitempty"`
	Active     bool   `json:"active"`
	FlaggedBy  string `json:"flaggedBy"`
	FlaggedAt  int64  `json:"flaggedAt"`
	ClearedBy  string `json:"clearedBy,omitempty"`
	ClearedAt  int64  `json:"clearedAt,omitempty"`
}

type ctStore struct {
	Version       int                         `json:"version"`
	Players       map[string]*ctPlayer        `json:"players"`
	Stalls        map[string]*ctStall         `json:"stalls"`
	Districts     map[string]*ctDistrictState `json:"districts"`
	TxIDs         map[string]string           `json:"txIds"`
	TxOrder       []string                    `json:"txOrder"`
	IPSales       map[string]int              `json:"ipSales"` // day|ip|ownerKey -> lần mua
	SalesLog      []ctSaleLog                 `json:"salesLog"`
	Audit         []ctAuditEntry              `json:"audit"`
	ForcedEvent   string                      `json:"forcedEvent,omitempty"`
	ForcedEventTo int64                       `json:"forcedEventTo,omitempty"`
	ForcedWeather string                      `json:"forcedWeather,omitempty"`
	ForcedWeaTo   int64                       `json:"forcedWeatherTo,omitempty"`
	// Admin bổ sung (lưu bền cùng CITY_DATA_FILE).
	AdminConfig  ctAdminConfigState        `json:"adminConfig"`
	CustomNPCs   map[string]*ctCustomNpc   `json:"customNpcs,omitempty"`
	CustomEvents map[string]*ctCustomEvent `json:"customEvents,omitempty"`
	CustomQuests map[string]*ctCustomQuest `json:"customQuests,omitempty"`
	FraudFlags   map[string]*ctFraudFlag   `json:"fraudFlags,omitempty"`
}

var (
	ctMu   sync.Mutex
	ctData *ctStore
	ctFile string
)

func ctLoadLocked() *ctStore {
	if ctData != nil {
		return ctData
	}
	ctFile = os.Getenv("CITY_DATA_FILE")
	if ctFile == "" {
		ctFile = "./hangrong-city.json"
	}
	ctData = &ctStore{
		Version: 1, Players: map[string]*ctPlayer{},
		Stalls: map[string]*ctStall{}, Districts: map[string]*ctDistrictState{},
		TxIDs: map[string]string{}, IPSales: map[string]int{},
	}
	if raw, err := os.ReadFile(ctFile); err == nil {
		_ = json.Unmarshal(raw, ctData)
	}
	if ctData.Players == nil {
		ctData.Players = map[string]*ctPlayer{}
	}
	if ctData.Stalls == nil {
		ctData.Stalls = map[string]*ctStall{}
	}
	if ctData.Districts == nil {
		ctData.Districts = map[string]*ctDistrictState{}
	}
	if ctData.TxIDs == nil {
		ctData.TxIDs = map[string]string{}
	}
	if ctData.IPSales == nil {
		ctData.IPSales = map[string]int{}
	}
	if ctData.CustomNPCs == nil {
		ctData.CustomNPCs = map[string]*ctCustomNpc{}
	}
	if ctData.CustomEvents == nil {
		ctData.CustomEvents = map[string]*ctCustomEvent{}
	}
	if ctData.CustomQuests == nil {
		ctData.CustomQuests = map[string]*ctCustomQuest{}
	}
	if ctData.FraudFlags == nil {
		ctData.FraudFlags = map[string]*ctFraudFlag{}
	}
	for _, cp := range ctData.Players {
		cp.normalize()
	}
	for _, s := range ctData.Stalls {
		if s.Stock == nil {
			s.Stock = map[string]int{}
		}
		if s.Prices == nil {
			s.Prices = map[string]int64{}
		}
		if s.Level < 1 {
			s.Level = 1
		}
	}
	return ctData
}

func ctSaveLocked() {
	if ctData == nil {
		return
	}
	if len(ctData.Audit) > ctCfg.AuditKeep {
		ctData.Audit = ctData.Audit[len(ctData.Audit)-ctCfg.AuditKeep:]
	}
	if len(ctData.SalesLog) > ctCfg.SalesLogKeep {
		ctData.SalesLog = ctData.SalesLog[len(ctData.SalesLog)-ctCfg.SalesLogKeep:]
	}
	raw, err := json.MarshalIndent(ctData, "", " ")
	if err != nil {
		return
	}
	tmp := ctFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, ctFile)
	}
}

func ctResetForTest() {
	ctMu.Lock()
	defer ctMu.Unlock()
	ctData = nil
	ctFile = ""
}

// ---------- Admin: cấu hình hiệu dụng / khóa khu / cờ gian lận ----------

// Giới hạn an toàn cho cấu hình admin (khớp min/max của city-admin.html).
const (
	ctAdminPriceMulMin, ctAdminPriceMulMax          = 0.1, 5.0
	ctAdminDensityMin, ctAdminDensityMax            = 0.0, 5.0
	ctAdminMaxDistrictMin, ctAdminMaxDistrict       = 1, 500
	ctAdminMaxCityMin, ctAdminMaxCity               = 1, 5000
	ctAdminFeeMax                                   = 50.0
	ctAdminUnlockLevelMax                           = 200
	ctAdminEventMinutesMax                          = 10080
	ctAdminQuestRewardMax                     int64 = 10000000
	ctAdminQuestTargetMax                     int64 = 1000000000
)

func ctFinite(v float64) bool { return !math.IsNaN(v) && !math.IsInf(v, 0) }

func ctInRange(v, lo, hi float64) bool { return ctFinite(v) && v >= lo && v <= hi }

// ctValidSlug: mã admin tự đặt (NPC/sự kiện/nhiệm vụ): chữ thường,
// số, gạch ngang, 1..48 ký tự, không bắt đầu/kết thúc bằng gạch.
func ctValidSlug(id string) bool {
	if len(id) == 0 || len(id) > 48 || id[0] == '-' || id[len(id)-1] == '-' {
		return false
	}
	for _, r := range id {
		if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-') {
			return false
		}
	}
	return true
}

func ctCfgPriceMul(store *ctStore) float64 {
	if store != nil && store.AdminConfig.PriceMul != nil {
		return *store.AdminConfig.PriceMul
	}
	return 1
}

func ctCfgCustomerDensity(store *ctStore) float64 {
	if store != nil && store.AdminConfig.CustomerDensity != nil {
		return *store.AdminConfig.CustomerDensity
	}
	return 1
}

func ctCfgNpcDensity(store *ctStore) float64 {
	if store != nil && store.AdminConfig.NpcDensity != nil {
		return *store.AdminConfig.NpcDensity
	}
	return 1
}

func ctCfgMarketFeePct(store *ctStore) float64 {
	if store != nil && store.AdminConfig.MarketFeePct != nil {
		return *store.AdminConfig.MarketFeePct
	}
	return 0
}

func ctAdminConfigView(store *ctStore) map[string]any {
	cfg := ctAdminConfigState{}
	if store != nil {
		cfg = store.AdminConfig
	}
	maxDistrict, maxCity := 0, 0 // 0 = không giới hạn thêm
	if cfg.MaxPlayersPerDistrict != nil {
		maxDistrict = *cfg.MaxPlayersPerDistrict
	}
	if cfg.MaxPlayersCity != nil {
		maxCity = *cfg.MaxPlayersCity
	}
	gameHour := -1.0 // -1 = giờ thật
	if cfg.GameHour != nil {
		gameHour = *cfg.GameHour
	}
	return map[string]any{
		"priceMul": ctCfgPriceMul(store), "customerDensity": ctCfgCustomerDensity(store),
		"npcDensity": ctCfgNpcDensity(store), "maxPlayersPerDistrict": maxDistrict,
		"maxPlayersCity": maxCity, "marketFeePct": ctCfgMarketFeePct(store),
		"gameHour": gameHour,
		"limits": map[string]any{
			"priceMul":              []float64{ctAdminPriceMulMin, ctAdminPriceMulMax},
			"density":               []float64{ctAdminDensityMin, ctAdminDensityMax},
			"maxPlayersPerDistrict": []int{ctAdminMaxDistrictMin, ctAdminMaxDistrict},
			"maxPlayersCity":        []int{ctAdminMaxCityMin, ctAdminMaxCity},
			"marketFeePct":          []float64{0, ctAdminFeeMax},
			"gameHour":              []float64{0, 24},
		},
	}
}

// Giá trị hiệu dụng của 1 khu sau ghi đè admin.
func ctDistrictLocked(store *ctStore, id string) bool {
	if store == nil {
		return false
	}
	ds := store.Districts[id]
	return ds != nil && ds.Locked
}

func ctDistrictName(store *ctStore, def *ctDistrictDef) string {
	if store != nil {
		if ds := store.Districts[def.ID]; ds != nil && ds.NameOverride != "" {
			return ds.NameOverride
		}
	}
	return def.Name
}

func ctDistrictLevelReq(store *ctStore, def *ctDistrictDef) int {
	if store != nil {
		if ds := store.Districts[def.ID]; ds != nil && ds.UnlockLevel != nil {
			return *ds.UnlockLevel
		}
	}
	return def.LevelReq
}

func ctDistrictPriceMul(store *ctStore, id string) float64 {
	if store != nil {
		if ds := store.Districts[id]; ds != nil && ds.PriceMul != nil {
			return *ds.PriceMul
		}
	}
	return 1
}

func ctDistrictDensity(store *ctStore, id string) float64 {
	if store != nil {
		if ds := store.Districts[id]; ds != nil && ds.CustomerDensity != nil {
			return *ds.CustomerDensity
		}
	}
	return 1
}

// ctDistrictPlayerCap: trần người/khu hiệu dụng = min(trần riêng khu,
// trần cấu hình toàn phố), 0 = không giới hạn. "Người trong khu" đếm
// theo chủ sạp phân biệt có sạp trong khu (server không có vị trí
// người chơi theo khu City để đếm trực tiếp).
func ctDistrictPlayerCap(store *ctStore, id string) int {
	capN := 0
	if store != nil {
		if ds := store.Districts[id]; ds != nil && ds.MaxPlayers != nil {
			capN = *ds.MaxPlayers
		}
		if cfg := store.AdminConfig.MaxPlayersPerDistrict; cfg != nil &&
			(capN == 0 || *cfg < capN) {
			capN = *cfg
		}
	}
	return capN
}

func ctDistrictOwnerCount(store *ctStore, district string, placedOnly bool) int {
	owners := map[string]bool{}
	for _, st := range store.Stalls {
		if st.District == district && (!placedOnly || st.Placed) {
			owners[st.OwnerKey] = true
		}
	}
	return len(owners)
}

func ctCityOwnerCount(store *ctStore, placedOnly bool) int {
	owners := map[string]bool{}
	for _, st := range store.Stalls {
		if !placedOnly || st.Placed {
			owners[st.OwnerKey] = true
		}
	}
	return len(owners)
}

// ctCheckPlayerCaps kiểm trần người khi ownerKey sắp có sạp trong khu.
// Trả "" nếu được, ngược lại district_full|city_full.
func ctCheckPlayerCaps(store *ctStore, district, ownerKey string, placedOnly bool) string {
	if capN := ctDistrictPlayerCap(store, district); capN > 0 {
		already := false
		for _, st := range store.Stalls {
			if st.District == district && st.OwnerKey == ownerKey && (!placedOnly || st.Placed) {
				already = true
				break
			}
		}
		if !already && ctDistrictOwnerCount(store, district, placedOnly) >= capN {
			return "district_full"
		}
	}
	if store != nil && store.AdminConfig.MaxPlayersCity != nil {
		capN := *store.AdminConfig.MaxPlayersCity
		already := false
		for _, st := range store.Stalls {
			if st.OwnerKey == ownerKey && (!placedOnly || st.Placed) {
				already = true
				break
			}
		}
		if !already && ctCityOwnerCount(store, placedOnly) >= capN {
			return "city_full"
		}
	}
	return ""
}

func ctFraudActive(store *ctStore, key, name string) *ctFraudFlag {
	if store == nil {
		return nil
	}
	if key != "" {
		if f := store.FraudFlags[key]; f != nil && f.Active {
			return f
		}
	}
	if name != "" {
		for _, f := range store.FraudFlags {
			if f.Active && strings.EqualFold(f.PlayerName, name) {
				return f
			}
		}
	}
	return nil
}

func ctCustomNpcView(n *ctCustomNpc) map[string]any {
	sens := -1.0
	if n.Sensitivity != nil {
		sens = *n.Sensitivity
	}
	return map[string]any{
		"id": n.ID, "npcId": n.ID, "name": n.Name, "kind": n.Kind,
		"baseKind": n.BaseKind, "district": n.District, "districtId": n.District,
		"x": n.X, "z": n.Z, "line": n.Line, "budgetMul": n.BudgetMul,
		"sensitivity": sens, "demandMul": n.DemandMul, "weight": n.Weight,
		"createdAt": n.CreatedAt, "updatedAt": n.UpdatedAt,
	}
}

func ctCustomNpcViews(store *ctStore, district string) []map[string]any {
	out := []map[string]any{}
	if store == nil {
		return out
	}
	for _, n := range store.CustomNPCs {
		if district == "" || n.District == district || n.District == "" {
			out = append(out, ctCustomNpcView(n))
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i]["id"].(string) < out[j]["id"].(string) })
	return out
}

func ctCustomEventView(e *ctCustomEvent, now time.Time) map[string]any {
	return map[string]any{
		"id": e.ID, "eventId": e.ID, "name": e.Name, "emoji": e.Emoji,
		"district": e.District, "districtId": e.District,
		"customerMul": e.CustomerMul, "demandMul": e.CustomerMul,
		"priceMul": e.PriceMul, "startsAt": e.StartsAt, "endsAt": e.EndsAt,
		"active": now.Unix() >= e.StartsAt && now.Unix() < e.EndsAt,
		"custom": true, "createdAt": e.CreatedAt, "updatedAt": e.UpdatedAt,
	}
}

func ctCustomQuestView(q *ctCustomQuest) map[string]any {
	return map[string]any{
		"id": q.ID, "questId": q.ID, "name": q.Name, "emoji": q.Emoji,
		"district": q.District, "districtId": q.District, "metric": q.Metric,
		"target": q.Target, "reward": q.Reward, "desc": q.Desc, "custom": true,
		"createdAt": q.CreatedAt, "updatedAt": q.UpdatedAt,
	}
}

var ctQuestMetrics = map[string]bool{
	"soldQty": true, "revenue": true, "wholesale": true, "contrib": true,
	"delivery": true, "produce": true, "build": true, "vote": true,
}

// ---------- Thời gian / thời tiết / sự kiện / mùa ----------

func ctLocal(now time.Time) time.Time {
	return now.In(time.FixedZone("VN", ctCfg.TZOffsetHours*3600))
}

func ctDayKey(now time.Time) string { return ctLocal(now).Format("2006-01-02") }

func ctWeekKey(now time.Time) string {
	y, w := ctLocal(now).ISOWeek()
	return fmt.Sprintf("%d-W%02d", y, w)
}

type ctWeatherDef struct {
	ID        string
	Name      string
	Emoji     string
	DemandMul float64
	FocusCat  string
	FocusMul  float64
}

var ctWeatherList = []ctWeatherDef{
	{"nang", "Nắng đẹp", "☀️", 1.15, "an", 1.2},
	{"may", "Nhiều mây", "☁️", 1.0, "", 1},
	{"mua", "Mưa", "🌧️", 0.75, "quan-ao", 1.1},
	{"bao", "Bão", "⛈️", 0.45, "", 1},
	{"nong", "Nắng nóng", "🥵", 1.05, "an", 1.35},
	{"lanh", "Se lạnh", "🧣", 0.95, "quan-ao", 1.25},
	{"suong", "Sương mù", "🌫️", 0.85, "hoa", 1.1},
}

func ctWeatherByID(id string) *ctWeatherDef {
	for i := range ctWeatherList {
		if ctWeatherList[i].ID == id {
			return &ctWeatherList[i]
		}
	}
	return nil
}

// ctWeatherAt: thời tiết xác định theo khối 3 giờ (hash ngày+khối),
// admin có thể ép qua ctAdminWeatherSet. Kèm pha ngày/đêm + mùa.
func ctWeatherAt(store *ctStore, now time.Time) map[string]any {
	local := ctLocal(now)
	var w *ctWeatherDef
	forced := false
	if store != nil && store.ForcedWeather != "" && now.Unix() < store.ForcedWeaTo {
		w = ctWeatherByID(store.ForcedWeather)
		forced = w != nil
	}
	if w == nil {
		h := fnv.New32a()
		fmt.Fprintf(h, "%s-%d", local.Format("2006-01-02"), local.Hour()/3)
		// Trọng số: nắng/mây thường gặp, bão hiếm.
		weights := []int{30, 25, 15, 3, 12, 8, 7}
		roll := int(h.Sum32() % 100)
		w = &ctWeatherList[1]
		for i, wt := range weights {
			if roll < wt {
				w = &ctWeatherList[i]
				break
			}
			roll -= wt
		}
	}
	// Giờ game admin đặt (ctAdminConfig gameHour) chỉ đổi pha
	// ngày/đêm + giờ hiển thị; khóa ngày/sự kiện vẫn theo giờ thật.
	hour := float64(local.Hour())
	if store != nil && store.AdminConfig.GameHour != nil {
		hour = *store.AdminConfig.GameHour
	}
	phase := "night"
	if hour >= float64(ctCfg.DayStartHour) && hour < float64(ctCfg.NightStartHour) {
		phase = "day"
	}
	season, seasonMul := "spring", 1.05
	switch local.Month() {
	case time.June, time.July, time.August:
		season, seasonMul = "summer", 1.15
	case time.September, time.October, time.November:
		season, seasonMul = "autumn", 1.0
	case time.December, time.January, time.February:
		season, seasonMul = "winter", 0.95
	}
	phaseMul := 1.0
	if phase == "night" {
		phaseMul = 0.8 // đêm vắng hơn, trừ chợ đêm (sự kiện bù)
	}
	return map[string]any{
		"id": w.ID, "name": w.Name, "emoji": w.Emoji, "forced": forced,
		"demandMul": w.DemandMul, "focusCat": w.FocusCat, "focusMul": w.FocusMul,
		"phase": phase, "phaseMul": phaseMul, "season": season,
		"seasonMul": seasonMul, "hour": hour,
		"serverTime": now.Unix(), "dayKey": ctDayKey(now),
	}
}

// ctDemandMul: hệ số nhu cầu tổng cho 1 loại hàng ở 1 khu tại thời điểm.
func ctDemandMul(store *ctStore, district *ctDistrictDef, category string, now time.Time) float64 {
	mul := district.DemandMul * ctCfgCustomerDensity(store) * ctDistrictDensity(store, district.ID)
	if district.Focus != "" && district.Focus == category {
		mul *= 1.25
	}
	w := ctWeatherAt(store, now)
	mul *= w["demandMul"].(float64) * w["phaseMul"].(float64) * w["seasonMul"].(float64)
	if w["focusCat"].(string) == category {
		mul *= w["focusMul"].(float64)
	}
	if inst := ctActiveEventInstance(store, now); inst != nil {
		ev := inst.Def
		// Sự kiện tùy chỉnh theo khu chỉ tác động khu đó.
		if inst.Custom == nil || inst.Custom.District == "" || inst.Custom.District == district.ID {
			mul *= ev.DemandMul
			if ev.FocusCat == category {
				mul *= ev.FocusMul
			}
			if ev.ID == "cho-dem" && w["phase"].(string) == "night" {
				mul *= 1.4
			}
		}
	}
	return mul
}

type ctEventInstance struct {
	Def    *ctEventDef
	ID     string // instance: eventID@YYYY-MM-DD (ngày bắt đầu)
	Custom *ctCustomEvent
}

func ctEventInWindow(def *ctEventDef, local time.Time) (string, bool) {
	if def.StartM == 0 {
		// Luân phiên cuối tuần: T7+CN, slot = số tuần ISO mod 4.
		wd := local.Weekday()
		if wd != time.Saturday && wd != time.Sunday {
			return "", false
		}
		_, week := local.ISOWeek()
		if week%4 != def.WeekendSlot {
			return "", false
		}
		// Ngày bắt đầu = thứ Bảy của tuần này.
		sat := local
		if wd == time.Sunday {
			sat = local.AddDate(0, 0, -1)
		}
		return def.ID + "@" + sat.Format("2006-01-02"), true
	}
	md := int(local.Month())*100 + local.Day()
	start, end := def.StartM*100+def.StartD, def.EndM*100+def.EndD
	in := false
	if start <= end {
		in = md >= start && md <= end
	} else { // cửa sổ vắt qua năm mới
		in = md >= start || md <= end
	}
	if !in {
		return "", false
	}
	year := local.Year()
	if start > end && md <= end {
		year--
	}
	return fmt.Sprintf("%s@%04d-%02d-%02d", def.ID, year, def.StartM, def.StartD), true
}

// ctActiveEvent: sự kiện đang chạy (admin ép thắng lịch). Ưu tiên sự
// kiện cố định hơn luân phiên cuối tuần.
func ctActiveEvent(store *ctStore, now time.Time) *ctEventDef {
	inst := ctActiveEventInstance(store, now)
	if inst == nil {
		return nil
	}
	return inst.Def
}

func ctActiveEventInstance(store *ctStore, now time.Time) *ctEventInstance {
	if store != nil && store.ForcedEvent != "" && now.Unix() < store.ForcedEventTo {
		if def := ctEventByID[store.ForcedEvent]; def != nil {
			return &ctEventInstance{Def: def, ID: def.ID + "@forced-" + ctDayKey(now)}
		}
	}
	// Sự kiện admin tạo đang trong cửa sổ: mới tạo nhất thắng.
	if store != nil {
		var best *ctCustomEvent
		for _, e := range store.CustomEvents {
			if now.Unix() >= e.StartsAt && now.Unix() < e.EndsAt &&
				(best == nil || e.CreatedAt > best.CreatedAt ||
					(e.CreatedAt == best.CreatedAt && e.ID > best.ID)) {
				best = e
			}
		}
		if best != nil {
			def := &ctEventDef{ID: best.ID, Name: best.Name, Emoji: best.Emoji,
				DemandMul: best.CustomerMul, FocusMul: 1, WeekendSlot: -1}
			if def.Emoji == "" {
				def.Emoji = "🎉"
			}
			return &ctEventInstance{Def: def, Custom: best,
				ID: fmt.Sprintf("%s@%d", best.ID, best.StartsAt)}
		}
	}
	local := ctLocal(now)
	var weekend *ctEventInstance
	for i := range ctEventList {
		def := &ctEventList[i]
		if id, ok := ctEventInWindow(def, local); ok {
			if def.StartM != 0 {
				return &ctEventInstance{Def: def, ID: id}
			}
			weekend = &ctEventInstance{Def: def, ID: id}
		}
	}
	return weekend
}

func ctEventView(store *ctStore, cp *ctPlayer, now time.Time) map[string]any {
	inst := ctActiveEventInstance(store, now)
	if inst == nil {
		return map[string]any{"active": false}
	}
	points := int64(0)
	joined, claimed := false, 0
	if cp != nil {
		points = cp.EventPoints[inst.ID]
		joined = cp.EventJoined[inst.ID]
		claimed = cp.EventClaimed[inst.ID]
	}
	tiers := make([]map[string]any, 0, len(ctEventRewardTiers))
	for i, t := range ctEventRewardTiers {
		tiers = append(tiers, map[string]any{
			"points": t.Points, "reward": t.Reward, "claimed": i < claimed})
	}
	view := map[string]any{
		"active": true, "id": inst.Def.ID, "instanceId": inst.ID,
		"name": inst.Def.Name, "emoji": inst.Def.Emoji,
		"demandMul": inst.Def.DemandMul, "focusCat": inst.Def.FocusCat,
		"focusMul": inst.Def.FocusMul, "joined": joined,
		"points": points, "tiers": tiers, "custom": inst.Custom != nil,
	}
	if inst.Custom != nil {
		view["district"] = inst.Custom.District
		view["customerMul"] = inst.Custom.CustomerMul
		view["priceMul"] = inst.Custom.PriceMul
		view["startsAt"] = inst.Custom.StartsAt
		view["endsAt"] = inst.Custom.EndsAt
	}
	return view
}

// ---------- View ----------

func ctDistrictStateOf(store *ctStore, id string) *ctDistrictState {
	ds := store.Districts[id]
	if ds == nil {
		ds = &ctDistrictState{}
		store.Districts[id] = ds
	}
	return ds
}

func ctCommunityUnlocked(store *ctStore, def *ctDistrictDef) bool {
	if def.CommunityTarget <= 0 {
		return true
	}
	ds := store.Districts[def.ID]
	return ds != nil && (ds.UnlockedAt > 0 || ds.Progress >= def.CommunityTarget)
}

func ctDistrictView(store *ctStore, cp *ctPlayer, def *ctDistrictDef, acc *account) map[string]any {
	ds := store.Districts[def.ID]
	progress, sales, revenue := int64(0), int64(0), int64(0)
	if ds != nil {
		progress, sales, revenue = ds.Progress, ds.Sales, ds.Revenue
	}
	stalls := 0
	for _, s := range store.Stalls {
		if s.District == def.ID && s.Placed {
			stalls++
		}
	}
	locked, lockReason := false, ""
	if ds != nil {
		locked, lockReason = ds.Locked, ds.LockReason
	}
	levelReq := ctDistrictLevelReq(store, def)
	return map[string]any{
		"id": def.ID, "districtId": def.ID, "name": ctDistrictName(store, def),
		"baseName": def.Name, "emoji": def.Emoji,
		"levelReq": levelReq, "unlockLevel": levelReq, "unlockCost": def.UnlockCost,
		"communityTarget": def.CommunityTarget, "communityProgress": progress,
		"communityUnlocked": ctCommunityUnlocked(store, def),
		"unlocked":          cp != nil && cp.Unlocks[def.ID],
		"levelOk":           acc == nil || clampLevel(acc.Level) >= levelReq,
		"locked":            locked, "adminLocked": locked, "lockReason": lockReason,
		"priceMul":        ctDistrictPriceMul(store, def.ID),
		"customerDensity": ctDistrictDensity(store, def.ID),
		"maxPlayers":      ctDistrictPlayerCap(store, def.ID),
		"players":         ctDistrictOwnerCount(store, def.ID, false),
		"tier":            def.Tier, "demandMul": def.DemandMul,
		"effectiveDemandMul": def.DemandMul * ctCfgCustomerDensity(store) * ctDistrictDensity(store, def.ID),
		"focus":              def.Focus,
		"bounds":             map[string]any{"minX": def.MinX, "maxX": def.MaxX, "minZ": def.MinZ, "maxZ": def.MaxZ},
		"stalls":             stalls, "sales": sales, "revenue": revenue,
	}
}

func ctStallView(s *ctStall, now time.Time) map[string]any {
	stock := make([]map[string]any, 0, len(s.Stock))
	for itemID, qty := range s.Stock {
		g := ctGoodByID[itemID]
		name, emoji, cat, ref := itemID, "", "", int64(0)
		if g != nil {
			name, emoji, cat, ref = g.Name, g.Emoji, g.Category, g.Ref
		}
		stock = append(stock, map[string]any{
			"itemId": itemID, "name": name, "emoji": emoji, "category": cat,
			"qty": qty, "price": s.Prices[itemID], "effectivePrice": s.priceOf(itemID, now),
			"refPrice": ref,
		})
	}
	sort.Slice(stock, func(i, j int) bool {
		return stock[i]["itemId"].(string) < stock[j]["itemId"].(string)
	})
	kindName, kindEmoji := s.Kind, ""
	if k := ctStallKindByID[s.Kind]; k != nil {
		kindName, kindEmoji = k.Name, k.Emoji
	}
	districtName := s.District
	if d := ctDistrictByID[s.District]; d != nil {
		districtName = d.Name
	}
	combo := s.ComboItems
	if combo == nil {
		combo = []string{}
	}
	return map[string]any{
		"id": s.ID, "ownerKey": s.OwnerKey, "ownerName": s.OwnerName,
		"district": s.District, "districtName": districtName,
		"kind": s.Kind, "kindName": kindName, "kindEmoji": kindEmoji,
		"level": s.Level, "owned": s.Owned, "rentUntil": s.RentUntil,
		"placed": s.Placed, "x": s.X, "z": s.Z, "rot": s.Rot, "open": s.Open,
		"adminClosed": s.AdminClosed,
		"style": map[string]any{
			"color": s.Style.Color, "roof": s.Style.Roof, "sign": s.Style.Sign,
			"name": s.Style.Name, "light": s.Style.Light, "ads": s.Style.Ads,
			"cabinet": s.Style.Cabinet, "shelf": s.Style.Shelf,
			"tableChair": s.Style.TableChair, "score": ctStyleScore(s.Style),
		},
		"stock": stock, "stockTotal": s.stockTotal(), "stockCap": s.stockCap(),
		"slotsCap": s.slotsCap(),
		"promoPct": s.PromoPct, "promoUntil": s.PromoUntil,
		"comboItems": combo, "comboPct": s.ComboPct,
		"revenue": s.Revenue, "cost": s.Cost, "profit": s.Revenue - s.Cost,
		"soldQty": s.SoldQty, "rating": s.rating(), "ratingCount": s.RatingCnt,
		"votes": s.Votes, "createdAt": s.CreatedAt, "lastSaleAt": s.LastSaleAt,
	}
}

func ctEmployeeView(e *ctEmployee, now time.Time) map[string]any {
	roleName, emoji, wage := e.Role, "", int64(0)
	if r := ctEmployeeRoleByID[e.Role]; r != nil {
		roleName, emoji, wage = r.Name, r.Emoji, r.WageDay
	}
	// Lương còn nợ: số ngày chưa trả tính từ PaidUntil.
	owedDays := int64(0)
	if now.Unix() > e.PaidUntil {
		owedDays = (now.Unix() - e.PaidUntil + 86399) / 86400
	}
	return map[string]any{
		"id": e.ID, "role": e.Role, "roleName": roleName, "emoji": emoji,
		"name": e.Name, "level": e.Level, "uniform": e.Uniform,
		"stallId": e.StallID, "hiredAt": e.HiredAt, "paidUntil": e.PaidUntil,
		"wageDay": wage * int64(e.Level), "owedDays": owedDays,
		"owed":      owedDays * wage * int64(e.Level),
		"active":    e.PaidUntil >= now.Unix()-86400, // ân hạn 1 ngày
		"soldToday": e.SalesToday, "soldTotal": e.SoldTotal,
	}
}

func ctQuestViews(store *ctStore, cp *ctPlayer, now time.Time) []map[string]any {
	day := ctDayKey(now)
	out := make([]map[string]any, 0, len(ctQuestList))
	add := func(id, name, emoji, metric, district, desc string, target, reward int64, custom bool) {
		prog := int64(0)
		if cp.QuestDay == day {
			prog = cp.QuestProg[metric]
		}
		out = append(out, map[string]any{
			"id": id, "questId": id, "name": name, "emoji": emoji, "metric": metric,
			"district": district, "desc": desc, "custom": custom,
			"target": target, "progress": prog, "reward": reward,
			"done": prog >= target, "claimed": cp.QuestClaimed[day+"|"+id],
		})
	}
	for _, q := range ctQuestList {
		add(q.ID, q.Name, q.Emoji, q.Metric, "", "", q.Target, q.Reward, false)
	}
	if store != nil {
		custom := make([]*ctCustomQuest, 0, len(store.CustomQuests))
		for _, q := range store.CustomQuests {
			custom = append(custom, q)
		}
		sort.Slice(custom, func(i, j int) bool { return custom[i].ID < custom[j].ID })
		for _, q := range custom {
			add(q.ID, q.Name, q.Emoji, q.Metric, q.District, q.Desc, q.Target, q.Reward, true)
		}
	}
	return out
}

// ctDeliveryOffers: 6 đơn giao hàng của ngày, sinh xác định từ ngày
// (server quyết hàng/số lượng/thưởng; client không tự khai được).
func ctDeliveryOffers(now time.Time) []*ctDelivery {
	day := ctDayKey(now)
	offers := make([]*ctDelivery, 0, 6)
	for i := 0; i < 6; i++ {
		h := fnv.New32a()
		fmt.Fprintf(h, "dlv-%s-%d", day, i)
		seed := h.Sum32()
		g := ctGoods[int(seed)%len(ctGoods)]
		qty := 3 + int(seed>>8)%15
		reward := g.Ref * int64(qty) * 3 / 2
		reward = (reward + 999) / 1000 * 1000
		offers = append(offers, &ctDelivery{
			ID: fmt.Sprintf("dlv-%s-%d", day, i), ItemID: g.ItemID, Qty: qty,
			Reward: reward, District: ctDistrictList[int(seed>>16)%len(ctDistrictList)].ID,
		})
	}
	return offers
}

func ctDeliveryView(d *ctDelivery) map[string]any {
	name, emoji := d.ItemID, ""
	if g := ctGoodByID[d.ItemID]; g != nil {
		name, emoji = g.Name, g.Emoji
	}
	return map[string]any{
		"id": d.ID, "itemId": d.ItemID, "name": name, "emoji": emoji,
		"qty": d.Qty, "reward": d.Reward, "district": d.District,
		"deadline": d.Deadline, "acceptedAt": d.Accepted,
	}
}

func ctPlayerView(store *ctStore, cp *ctPlayer, acc *account, now time.Time) map[string]any {
	myStalls := []map[string]any{}
	for _, s := range store.Stalls {
		if s.OwnerKey == cp.Key {
			myStalls = append(myStalls, ctStallView(s, now))
		}
	}
	sort.Slice(myStalls, func(i, j int) bool {
		return myStalls[i]["createdAt"].(int64) < myStalls[j]["createdAt"].(int64)
	})
	employees := make([]map[string]any, 0, len(cp.Employees))
	for _, e := range cp.Employees {
		employees = append(employees, ctEmployeeView(e, now))
	}
	build := make([]map[string]any, 0, len(cp.Build))
	for _, b := range cp.Build {
		name, emoji := b.Kind, ""
		if d := ctBuildByID[b.Kind]; d != nil {
			name, emoji = d.Name, d.Emoji
		}
		build = append(build, map[string]any{
			"id": b.ID, "kind": b.Kind, "name": name, "emoji": emoji,
			"district": b.District, "x": b.X, "z": b.Z, "rot": b.Rot, "scale": b.Scale,
		})
	}
	templates := make([]string, 0, len(cp.Templates))
	for name := range cp.Templates {
		templates = append(templates, name)
	}
	sort.Strings(templates)
	layouts := make([]string, 0, len(cp.Layouts))
	for name := range cp.Layouts {
		layouts = append(layouts, name)
	}
	sort.Strings(layouts)
	deliveries := make([]map[string]any, 0, len(cp.Deliveries))
	for _, d := range cp.Deliveries {
		deliveries = append(deliveries, ctDeliveryView(d))
	}
	unlocks := make([]string, 0, len(cp.Unlocks))
	for id, ok := range cp.Unlocks {
		if ok {
			unlocks = append(unlocks, id)
		}
	}
	sort.Strings(unlocks)
	inv := map[string]int{}
	if acc != nil {
		for itemID, qty := range acc.Inventory {
			if ctGoodByID[itemID] != nil && qty > 0 {
				inv[itemID] = qty
			}
		}
	}
	return map[string]any{
		"key": cp.Key, "name": cp.Name, "unlocks": unlocks,
		"stalls": myStalls, "employees": employees, "build": build,
		"buildCount": len(cp.Build), "buildMax": ctCfg.MaxBuildObjects,
		"canUndo": len(cp.BuildUndo) > 0, "canRedo": len(cp.BuildRedo) > 0,
		"templates": templates, "layouts": layouts,
		"deliveries": deliveries, "quests": ctQuestViews(store, cp, now),
		"inventory": inv,
		"stats": map[string]any{
			"revenue": cp.StatRevenue, "cost": cp.StatCost,
			"profit": cp.StatRevenue - cp.StatCost, "soldQty": cp.StatSoldQty,
			"wholesale": cp.StatWholesale, "contrib": cp.StatContrib,
		},
		"compete": map[string]any{
			"week": cp.CompeteWeek, "stallId": cp.CompeteStall,
		},
	}
}

func ctRankingsView(store *ctStore, kind string, now time.Time) map[string]any {
	switch kind {
	case "players":
		rows := []map[string]any{}
		for _, cp := range store.Players {
			rows = append(rows, map[string]any{
				"name": cp.Name, "revenue": cp.StatRevenue,
				"soldQty": cp.StatSoldQty, "profit": cp.StatRevenue - cp.StatCost,
			})
		}
		sort.Slice(rows, func(i, j int) bool {
			return rows[i]["revenue"].(int64) > rows[j]["revenue"].(int64)
		})
		if len(rows) > 20 {
			rows = rows[:20]
		}
		return map[string]any{"kind": "players", "rows": rows}
	case "districts":
		rows := []map[string]any{}
		for i := range ctDistrictList {
			def := &ctDistrictList[i]
			ds := store.Districts[def.ID]
			sales, revenue := int64(0), int64(0)
			if ds != nil {
				sales, revenue = ds.Sales, ds.Revenue
			}
			rows = append(rows, map[string]any{
				"id": def.ID, "name": def.Name, "emoji": def.Emoji,
				"sales": sales, "revenue": revenue,
			})
		}
		sort.Slice(rows, func(i, j int) bool {
			return rows[i]["revenue"].(int64) > rows[j]["revenue"].(int64)
		})
		return map[string]any{"kind": "districts", "rows": rows}
	case "compete":
		week := ctWeekKey(now)
		rows := []map[string]any{}
		for _, cp := range store.Players {
			if cp.CompeteWeek != week || cp.CompeteStall == "" {
				continue
			}
			s := store.Stalls[cp.CompeteStall]
			if s == nil {
				continue
			}
			score := (s.Revenue - cp.CompeteBase) + s.Votes*10000
			rows = append(rows, map[string]any{
				"name": cp.Name, "stallId": s.ID, "stallName": s.Style.Name,
				"district": s.District, "score": score,
				"revenue": s.Revenue - cp.CompeteBase, "votes": s.Votes,
			})
		}
		sort.Slice(rows, func(i, j int) bool {
			return rows[i]["score"].(int64) > rows[j]["score"].(int64)
		})
		if len(rows) > 20 {
			rows = rows[:20]
		}
		return map[string]any{"kind": "compete", "week": week, "rows": rows}
	default: // stalls
		rows := []map[string]any{}
		for _, s := range store.Stalls {
			if !s.Placed {
				continue
			}
			rows = append(rows, map[string]any{
				"stallId": s.ID, "stallName": s.Style.Name, "ownerName": s.OwnerName,
				"district": s.District, "kind": s.Kind, "level": s.Level,
				"revenue": s.Revenue, "soldQty": s.SoldQty, "votes": s.Votes,
				"rating": s.rating(), "open": s.Open,
			})
		}
		sort.Slice(rows, func(i, j int) bool {
			return rows[i]["revenue"].(int64) > rows[j]["revenue"].(int64)
		})
		if len(rows) > 20 {
			rows = rows[:20]
		}
		return map[string]any{"kind": "stalls", "rows": rows}
	}
}

// ---------- Điểm vào ----------

type ctInput struct {
	TxID         string          `json:"txId"`
	District     string          `json:"district"`
	Kind         string          `json:"kind"`
	StallID      string          `json:"stallId"`
	ItemID       string          `json:"itemId"`
	Qty          int             `json:"qty"`
	Price        int64           `json:"price"`
	Amount       int64           `json:"amount"`
	Name         string          `json:"name"`
	Template     string          `json:"template"`
	Layout       string          `json:"layout"`
	ObjectID     string          `json:"objectId"`
	BuildKind    string          `json:"buildKind"`
	EmployeeID   string          `json:"employeeId"`
	Role         string          `json:"role"`
	Uniform      string          `json:"uniform"`
	Recipe       string          `json:"recipe"`
	DeliveryID   string          `json:"deliveryId"`
	QuestID      string          `json:"questId"`
	EventID      string          `json:"eventId"`
	Target       json.RawMessage `json:"target"` // tên (grant/fraud) hoặc số (quest target)
	Mode         string          `json:"mode"`
	Category     string          `json:"category"`
	CustomerKind string          `json:"customerKind"`
	Days         int             `json:"days"`
	PromoPct     *int            `json:"promoPct"`
	ComboItems   []string        `json:"comboItems"`
	ComboPct     *int            `json:"comboPct"`
	Stars        int             `json:"stars"`
	Open         *bool           `json:"open"`
	X            *float64        `json:"x"`
	Z            *float64        `json:"z"`
	Rot          *float64        `json:"rot"`
	Scale        *float64        `json:"scale"`
	AdminKey     string          `json:"adminKey"`
	Weather      string          `json:"weather"`
	// Admin (city-admin.html): op + mã/phạm vi + hệ số. Con trỏ để
	// phân biệt "không gửi" (giữ cũ) với gửi 0 hợp lệ.
	Op                    string          `json:"op"`
	DistrictID            string          `json:"districtId"`
	NpcID                 string          `json:"npcId"`
	Player                string          `json:"player"`
	Reason                string          `json:"reason"`
	Desc                  string          `json:"desc"`
	Line                  string          `json:"line"`
	Emoji                 string          `json:"emoji"`
	Metric                string          `json:"metric"`
	BaseKind              string          `json:"baseKind"`
	Reward                *int64          `json:"reward"`
	Limit                 int             `json:"limit"`
	PriceMul              *float64        `json:"priceMul"`
	CustomerDensity       *float64        `json:"customerDensity"`
	NpcDensity            *float64        `json:"npcDensity"`
	CustomerMul           *float64        `json:"customerMul"`
	DemandMul             *float64        `json:"demandMul"`
	BudgetMul             *float64        `json:"budgetMul"`
	Sensitivity           *float64        `json:"sensitivity"`
	Weight                *int            `json:"weight"`
	MaxPlayers            *int            `json:"maxPlayers"`
	MaxPlayersPerDistrict *int            `json:"maxPlayersPerDistrict"`
	MaxPlayersCity        *int            `json:"maxPlayersCity"`
	MarketFeePct          *float64        `json:"marketFeePct"`
	GameHour              *float64        `json:"gameHour"`
	UnlockLevel           *int            `json:"unlockLevel"`
	DurationMinutes       *int            `json:"durationMinutes"`
	Payload               json.RawMessage `json:"payload"` // payload lồng (city-admin.html gửi cả phẳng lẫn lồng)
	// Style sạp (ctStallStyle).
	Color      string `json:"color"`
	Roof       string `json:"roof"`
	Sign       string `json:"sign"`
	Light      string `json:"light"`
	Ads        string `json:"ads"`
	Cabinet    string `json:"cabinet"`
	Shelf      string `json:"shelf"`
	TableChair string `json:"tableChair"`
}

// targetName/targetNum đọc trường target linh hoạt: chuỗi tên người
// chơi (ctAdminGrant/ctAdminFraud) hoặc số mục tiêu (ctAdminQuest).
func (in *ctInput) targetName() string {
	var name string
	if len(in.Target) > 0 && json.Unmarshal(in.Target, &name) == nil {
		return strings.TrimSpace(name)
	}
	return ""
}

func (in *ctInput) targetNum() (int64, bool) {
	var n int64
	if len(in.Target) > 0 && json.Unmarshal(in.Target, &n) == nil {
		return n, true
	}
	var f float64
	if len(in.Target) > 0 && json.Unmarshal(in.Target, &f) == nil && ctFinite(f) {
		return int64(f), true
	}
	return 0, false
}

// Action tiền/kho bắt buộc txId idempotency.
var ctTxRequired = map[string]bool{
	"ctDistrictUnlock": true, "ctStallBuy": true, "ctStallRent": true,
	"ctStallUpgrade": true, "ctStallStyle": true, "ctStallStock": true,
	"ctStallPromo": true, "ctBuildPlace": true, "ctBuildRemove": true,
	"ctBuildLoad": true, "ctNpcBuy": true, "ctWholesale": true,
	"ctCompeteEnter": true, "ctEventClaim": true, "ctQuestClaim": true,
	"ctCommunityContrib": true, "ctEmployeeHire": true,
	"ctEmployeeUpgrade": true, "ctEmployeeUniform": true,
	"ctEmployeePay": true, "ctProduce": true, "ctDeliveryComplete": true,
}

type ctCtx struct {
	h       *hub
	p       *player
	acc     *account
	store   *ctStore
	cp      *ctPlayer
	meKey   string
	msg     clientMsg
	in      ctInput
	now     time.Time
	changed bool // ghi store riêng + snapshot chính
	public  bool // push ctUpdate cho mọi người online
	noTx    bool // ok nhưng không ghi txId (khách NPC từ chối mua)
	pushes  []outMsg
}

func (c *ctCtx) fail(reason string) map[string]any {
	return errReply(c.msg.Action, reason)
}

func (c *ctCtx) ok(extra map[string]any) map[string]any {
	if extra == nil {
		extra = map[string]any{}
	}
	extra["cash"] = c.acc.Cash
	extra["me"] = ctPlayerView(c.store, c.cp, c.acc, c.now)
	return okReply(c.msg.Action, extra)
}

// charge trừ tiền người gọi; false = không đủ (không trừ gì).
func (c *ctCtx) charge(amount int64, stall *ctStall) bool {
	if amount < 0 || c.acc.Cash < amount {
		return false
	}
	c.acc.Cash -= amount
	c.cp.StatCost += amount
	if stall != nil {
		stall.Cost += amount
	}
	c.changed = true
	return true
}

func (c *ctCtx) questAdd(cp *ctPlayer, metric string, delta int64) {
	day := ctDayKey(c.now)
	if cp.QuestDay != day {
		cp.QuestDay = day
		cp.QuestProg = map[string]int64{}
	}
	cp.QuestProg[metric] += delta
}

func (c *ctCtx) myStalls() []*ctStall {
	var out []*ctStall
	for _, s := range c.store.Stalls {
		if s.OwnerKey == c.meKey {
			out = append(out, s)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt < out[j].CreatedAt })
	return out
}

// ownStall: sạp của chính mình theo stallId (rỗng = sạp đầu tiên).
func (c *ctCtx) ownStall() (*ctStall, string) {
	if c.in.StallID != "" {
		s := c.store.Stalls[c.in.StallID]
		if s == nil {
			return nil, "stall_not_found"
		}
		if s.OwnerKey != c.meKey {
			return nil, "not_owner"
		}
		return s, ""
	}
	mine := c.myStalls()
	if len(mine) == 0 {
		return nil, "no_stall"
	}
	return mine[0], ""
}

func ctPlayerIP(p *player) string {
	if p == nil || p.conn == nil || p.conn.conn == nil {
		return ""
	}
	addr := p.conn.conn.RemoteAddr()
	if addr == nil {
		return ""
	}
	host := addr.String()
	if i := strings.LastIndex(host, ":"); i > 0 {
		host = host[:i]
	}
	return strings.Trim(host, "[]")
}

func ctSanitizeName(name string, max int) string {
	var b strings.Builder
	for _, r := range name {
		if r == '|' || r == '<' || r == '>' || r < 0x20 {
			continue
		}
		b.WriteRune(r)
	}
	name = strings.Join(strings.Fields(b.String()), " ")
	return truncateRunes(filterSensitive(name), max)
}

// cityLocked xử lý mọi action ct* dưới hub.mu (+ ctMu cho store riêng,
// cùng mẫu guild_pro: khóa lồng hub.mu -> ctMu, không gọi ngược).
func (h *hub) cityLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	ctMu.Lock()
	defer ctMu.Unlock()
	store := ctLoadLocked()
	acc := p.account
	meKey := p.accountKey
	if meKey == "" {
		meKey = h.accountKeyLocked(acc)
	}
	if meKey == "" {
		meKey = "name:" + acc.Name
	}
	cp := store.Players[meKey]
	if cp == nil {
		cp = ctNewPlayer(meKey, acc.Name)
		store.Players[meKey] = cp
	}
	cp.Name = acc.Name
	cp.normalize()

	c := &ctCtx{h: h, p: p, acc: acc, store: store, cp: cp,
		meKey: meKey, msg: msg, now: now}
	if len(msg.Payload) > 0 {
		if err := json.Unmarshal(msg.Payload, &c.in); err != nil {
			return errReply(msg.Action, "bad_payload"), nil
		}
		// Client admin gửi {...field, payload:{...field}}: đọc payload
		// lồng trước rồi field phẳng ghi đè (json chỉ đặt khóa có mặt).
		if len(c.in.Payload) > 0 {
			nested := c.in.Payload
			c.in.Payload = nil
			if err := json.Unmarshal(nested, &c.in); err != nil {
				return errReply(msg.Action, "bad_payload"), nil
			}
			if err := json.Unmarshal(msg.Payload, &c.in); err != nil {
				return errReply(msg.Action, "bad_payload"), nil
			}
			c.in.Payload = nil
		}
	}
	if c.in.TxID == "" {
		c.in.TxID = msg.TxID
	}
	c.in.TxID = strings.TrimSpace(c.in.TxID)
	c.in.District = strings.TrimSpace(c.in.District)
	c.in.Kind = strings.TrimSpace(c.in.Kind)
	c.in.StallID = strings.TrimSpace(c.in.StallID)
	c.in.ItemID = strings.TrimSpace(c.in.ItemID)
	c.in.Op = strings.ToLower(strings.TrimSpace(c.in.Op))
	c.in.DistrictID = strings.TrimSpace(c.in.DistrictID)
	if c.in.District == "" {
		c.in.District = c.in.DistrictID
	}
	c.in.NpcID = strings.TrimSpace(c.in.NpcID)
	c.in.QuestID = strings.TrimSpace(c.in.QuestID)
	c.in.EventID = strings.TrimSpace(c.in.EventID)
	c.in.Player = strings.TrimSpace(c.in.Player)

	// Idempotency: txId đã xử lý thành công -> duplicate, không lặp.
	if ctTxRequired[msg.Action] {
		if c.in.TxID == "" {
			return errReply(msg.Action, "tx_required"), nil
		}
		if len(c.in.TxID) > 128 {
			return errReply(msg.Action, "invalid_tx_id"), nil
		}
		if _, dup := store.TxIDs[meKey+"|"+c.in.TxID]; dup {
			return c.ok(map[string]any{"duplicate": true}), nil
		}
	}

	var reply map[string]any
	switch msg.Action {
	case "ctState":
		reply = c.state()
	case "ctCatalog":
		reply = okReply(msg.Action, map[string]any{"catalog": ctCatalogView(store, now), "cash": acc.Cash})
	case "ctWeather":
		reply = okReply(msg.Action, map[string]any{
			"weather": ctWeatherAt(store, now), "event": ctEventView(store, cp, now)})
	case "ctRankings":
		reply = okReply(msg.Action, map[string]any{
			"rankings": ctRankingsView(store, c.in.Category, now)})
	case "ctStats":
		reply = c.stats()
	case "ctDistrictUnlock":
		reply = c.districtUnlock()
	case "ctCommunityContrib":
		reply = c.communityContrib()
	case "ctStallBuy":
		reply = c.stallBuy(false)
	case "ctStallRent":
		reply = c.stallBuy(true)
	case "ctStallPlace":
		reply = c.stallPlaceMove(false)
	case "ctStallMove":
		reply = c.stallPlaceMove(true)
	case "ctStallRotate":
		reply = c.stallRotate()
	case "ctStallUpgrade":
		reply = c.stallUpgrade()
	case "ctStallStyle":
		reply = c.stallStyle()
	case "ctStallOpen":
		reply = c.stallOpen()
	case "ctStallPrice":
		reply = c.stallPrice()
	case "ctStallStock":
		reply = c.stallStock()
	case "ctStallTemplateSave":
		reply = c.stallTemplateSave()
	case "ctStallTemplateLoad":
		reply = c.stallTemplateLoad()
	case "ctStallStats":
		reply = c.stallStats()
	case "ctStallPromo":
		reply = c.stallPromo()
	case "ctStallCombo":
		reply = c.stallCombo()
	case "ctBuildPlace":
		reply = c.buildPlace()
	case "ctBuildMove":
		reply = c.buildMoveRotateScale("move")
	case "ctBuildRotate":
		reply = c.buildMoveRotateScale("rotate")
	case "ctBuildScale":
		reply = c.buildMoveRotateScale("scale")
	case "ctBuildRemove":
		reply = c.buildRemove()
	case "ctBuildUndo":
		reply = c.buildUndoRedo(true)
	case "ctBuildRedo":
		reply = c.buildUndoRedo(false)
	case "ctBuildSave":
		reply = c.buildSave()
	case "ctBuildLoad":
		reply = c.buildLoad()
	case "ctNpcTick":
		reply = c.npcTick()
	case "ctNpcBuy":
		reply = c.npcBuy()
	case "ctWholesale":
		reply = c.wholesale()
	case "ctVote":
		reply = c.vote()
	case "ctCompeteEnter":
		reply = c.competeEnter()
	case "ctEventState":
		reply = okReply(msg.Action, map[string]any{"event": ctEventView(store, cp, now)})
	case "ctEventJoin":
		reply = c.eventJoin()
	case "ctEventClaim":
		reply = c.eventClaim()
	case "ctQuestClaim":
		reply = c.questClaim()
	case "ctEmployeeHire":
		reply = c.employeeHire()
	case "ctEmployeeAssign":
		reply = c.employeeAssign()
	case "ctEmployeeUpgrade":
		reply = c.employeeUpgrade()
	case "ctEmployeeUniform":
		reply = c.employeeUniform()
	case "ctEmployeePay":
		reply = c.employeePay()
	case "ctProduce":
		reply = c.produce()
	case "ctDeliveryAccept":
		reply = c.deliveryAccept()
	case "ctDeliveryComplete":
		reply = c.deliveryComplete()
	default:
		if strings.HasPrefix(msg.Action, "ctAdmin") {
			reply = c.admin()
		} else {
			reply = errReply(msg.Action, "unknown_action")
		}
	}

	ok, _ := reply["ok"].(bool)
	if ok && c.changed {
		if c.in.TxID != "" && ctTxRequired[msg.Action] && !c.noTx {
			key := meKey + "|" + c.in.TxID
			if _, exists := store.TxIDs[key]; !exists {
				store.TxIDs[key] = msg.Action
				store.TxOrder = append(store.TxOrder, key)
				for len(store.TxOrder) > ctCfg.TxKeep {
					delete(store.TxIDs, store.TxOrder[0])
					store.TxOrder = store.TxOrder[1:]
				}
			}
		}
		ctSaveLocked()
		h.markDirtyLocked()
	} else if c.changed {
		// Dữ liệu đã đổi dù reply lỗi (vd hết hạn thuê tự đóng sạp).
		ctSaveLocked()
		h.markDirtyLocked()
	}
	if ok && c.public {
		var to []*player
		for _, o := range h.players {
			if o.hello && o != p {
				to = append(to, o)
			}
		}
		if len(to) > 0 {
			c.pushes = append(c.pushes, outMsg{to: to, payload: eventMsg(
				map[string]any{"event": "ctUpdate", "action": msg.Action,
					"from": acc.Name, "stallId": c.in.StallID,
					"district": c.in.District})})
		}
	}
	return reply, c.pushes
}

func (c *ctCtx) state() map[string]any {
	districts := make([]map[string]any, 0, len(ctDistrictList))
	for i := range ctDistrictList {
		districts = append(districts, ctDistrictView(c.store, c.cp, &ctDistrictList[i], c.acc))
	}
	stalls := []map[string]any{}
	for _, s := range c.store.Stalls {
		if s.Placed {
			stalls = append(stalls, ctStallView(s, c.now))
		}
	}
	sort.Slice(stalls, func(i, j int) bool {
		return stalls[i]["id"].(string) < stalls[j]["id"].(string)
	})
	offers := make([]map[string]any, 0, 6)
	for _, d := range ctDeliveryOffers(c.now) {
		offers = append(offers, ctDeliveryView(d))
	}
	return c.ok(map[string]any{
		"districts": districts, "stalls": stalls,
		"npcs": ctCustomNpcViews(c.store, ""), "adminConfig": ctAdminConfigView(c.store),
		"weather":        ctWeatherAt(c.store, c.now),
		"event":          ctEventView(c.store, c.cp, c.now),
		"deliveryOffers": offers,
		"rankings":       ctRankingsView(c.store, "stalls", c.now),
		"serverTime":     c.now.Unix(),
	})
}

func (c *ctCtx) stats() map[string]any {
	totalStalls, openStalls := 0, 0
	var totalRevenue int64
	for _, s := range c.store.Stalls {
		totalStalls++
		if s.Open && s.Placed {
			openStalls++
		}
		totalRevenue += s.Revenue
	}
	recent := []map[string]any{}
	for i := len(c.store.SalesLog) - 1; i >= 0 && len(recent) < 20; i-- {
		l := c.store.SalesLog[i]
		recent = append(recent, map[string]any{
			"ts": l.TS, "stallId": l.StallID, "ownerName": l.OwnerName,
			"district": l.District, "itemId": l.ItemID, "qty": l.Qty,
			"amount": l.Amount, "customer": l.Customer})
	}
	return c.ok(map[string]any{
		"global": map[string]any{
			"players": len(c.store.Players), "stalls": totalStalls,
			"openStalls": openStalls, "totalRevenue": totalRevenue,
		},
		"districtRankings": ctRankingsView(c.store, "districts", c.now),
		"recentSales":      recent,
	})
}

func ctCatalogView(store *ctStore, now time.Time) map[string]any {
	districts := make([]map[string]any, 0, len(ctDistrictList))
	for i := range ctDistrictList {
		d := &ctDistrictList[i]
		zones := []map[string]any{}
		for _, zn := range ctZonesOf(d) {
			zones = append(zones, map[string]any{
				"kind": zn.Kind, "minX": zn.MinX, "maxX": zn.MaxX,
				"minZ": zn.MinZ, "maxZ": zn.MaxZ})
		}
		districts = append(districts, map[string]any{
			"id": d.ID, "districtId": d.ID, "name": ctDistrictName(store, d),
			"baseName": d.Name, "emoji": d.Emoji,
			"levelReq": ctDistrictLevelReq(store, d), "unlockLevel": ctDistrictLevelReq(store, d),
			"unlockCost": d.UnlockCost, "communityTarget": d.CommunityTarget,
			"locked": ctDistrictLocked(store, d.ID), "adminLocked": ctDistrictLocked(store, d.ID),
			"priceMul":        ctDistrictPriceMul(store, d.ID),
			"customerDensity": ctDistrictDensity(store, d.ID),
			"maxPlayers":      ctDistrictPlayerCap(store, d.ID),
			"tier":            d.Tier, "demandMul": d.DemandMul,
			"effectiveDemandMul": d.DemandMul * ctCfgCustomerDensity(store) * ctDistrictDensity(store, d.ID),
			"focus":              d.Focus,
			"bounds":             map[string]any{"minX": d.MinX, "maxX": d.MaxX, "minZ": d.MinZ, "maxZ": d.MaxZ},
			"forbiddenZones":     zones,
		})
	}
	kinds := make([]map[string]any, 0, len(ctStallKinds))
	for _, k := range ctStallKinds {
		kinds = append(kinds, map[string]any{
			"id": k.ID, "name": k.Name, "emoji": k.Emoji, "baseCost": k.BaseCost})
	}
	goods := make([]map[string]any, 0, len(ctGoods))
	for _, g := range ctGoods {
		goods = append(goods, map[string]any{
			"itemId": g.ItemID, "name": g.Name, "emoji": g.Emoji,
			"category": g.Category, "wholesale": g.Wholesale, "refPrice": g.Ref})
	}
	build := make([]map[string]any, 0, len(ctBuildCatalog))
	for _, b := range ctBuildCatalog {
		build = append(build, map[string]any{
			"id": b.ID, "name": b.Name, "emoji": b.Emoji, "cost": b.Cost, "radius": b.Radius})
	}
	styles := map[string]any{}
	for field, opts := range ctStyleOptions {
		list := []map[string]any{}
		for code, cost := range opts {
			list = append(list, map[string]any{"code": code, "cost": cost})
		}
		sort.Slice(list, func(i, j int) bool {
			return list[i]["code"].(string) < list[j]["code"].(string)
		})
		styles[field] = list
	}
	npcs := make([]map[string]any, 0, len(ctNpcKinds))
	for _, n := range ctNpcKinds {
		npcs = append(npcs, map[string]any{
			"id": n.ID, "name": n.Name, "emoji": n.Emoji,
			"budgetMin": n.BudgetMin, "budgetMax": n.BudgetMax,
			"sensitivity": n.Sensitivity, "qtyMin": n.QtyMin, "qtyMax": n.QtyMax})
	}
	roles := make([]map[string]any, 0, len(ctEmployeeRoles))
	for _, r := range ctEmployeeRoles {
		roles = append(roles, map[string]any{
			"id": r.ID, "name": r.Name, "emoji": r.Emoji,
			"hireCost": r.HireCost, "wageDay": r.WageDay, "sellMul": r.SellMul})
	}
	uniforms := []map[string]any{}
	for code, cost := range ctUniforms {
		uniforms = append(uniforms, map[string]any{"code": code, "cost": cost})
	}
	sort.Slice(uniforms, func(i, j int) bool {
		return uniforms[i]["code"].(string) < uniforms[j]["code"].(string)
	})
	recipes := make([]map[string]any, 0, len(ctRecipes))
	for _, r := range ctRecipes {
		recipes = append(recipes, map[string]any{
			"id": r.ID, "name": r.Name, "emoji": r.Emoji, "inputs": r.Inputs,
			"output": r.Output, "outQty": r.OutQty, "fee": r.Fee})
	}
	quests := make([]map[string]any, 0, len(ctQuestList))
	for _, q := range ctQuestList {
		quests = append(quests, map[string]any{
			"id": q.ID, "name": q.Name, "emoji": q.Emoji, "metric": q.Metric,
			"target": q.Target, "reward": q.Reward})
	}
	events := make([]map[string]any, 0, len(ctEventList))
	for _, e := range ctEventList {
		events = append(events, map[string]any{
			"id": e.ID, "name": e.Name, "emoji": e.Emoji,
			"demandMul": e.DemandMul, "focusCat": e.FocusCat, "focusMul": e.FocusMul})
	}
	weathers := make([]map[string]any, 0, len(ctWeatherList))
	for _, w := range ctWeatherList {
		weathers = append(weathers, map[string]any{
			"id": w.ID, "name": w.Name, "emoji": w.Emoji, "demandMul": w.DemandMul})
	}
	customEvents := []map[string]any{}
	customQuests := []map[string]any{}
	if store != nil {
		for _, e := range store.CustomEvents {
			customEvents = append(customEvents, ctCustomEventView(e, now))
		}
		sort.Slice(customEvents, func(i, j int) bool {
			return customEvents[i]["id"].(string) < customEvents[j]["id"].(string)
		})
		for _, q := range store.CustomQuests {
			customQuests = append(customQuests, ctCustomQuestView(q))
		}
		sort.Slice(customQuests, func(i, j int) bool {
			return customQuests[i]["id"].(string) < customQuests[j]["id"].(string)
		})
	}
	return map[string]any{
		"districts": districts, "stallKinds": kinds, "goods": goods,
		"customNpcs": ctCustomNpcViews(store, ""), "customEvents": customEvents,
		"customQuests": customQuests, "adminConfig": ctAdminConfigView(store),
		"buildObjects": build, "styles": styles, "npcKinds": npcs,
		"employeeRoles": roles, "uniforms": uniforms, "recipes": recipes,
		"quests": quests, "events": events, "weathers": weathers,
		"stallFeatures": ctStallFeatures,
		"config": map[string]any{
			"maxStalls": ctCfg.MaxStalls, "maxStallLevel": ctCfg.MaxStallLevel,
			"rentDays": ctCfg.RentDays, "rentPctOfBuy": ctCfg.RentPctOfBuy,
			"maxBuildObjects": ctCfg.MaxBuildObjects, "maxEmployees": ctCfg.MaxEmployees,
			"promoMaxPct": ctCfg.PromoMaxPct, "comboMaxPct": ctCfg.ComboMaxPct,
			"priceMaxRefMul":   ctCfg.PriceMaxRefMul,
			"wholesaleBulkQty": ctCfg.WholesaleBulkQty,
			"wholesaleBulkPct": ctCfg.WholesaleBulkPct,
		},
	}
}

// ---------- Khu / cộng đồng ----------

func (c *ctCtx) districtUnlock() map[string]any {
	def := ctDistrictByID[c.in.District]
	if def == nil {
		return c.fail("invalid_district")
	}
	if ctDistrictLocked(c.store, def.ID) {
		return c.fail("district_admin_locked")
	}
	if c.cp.Unlocks[def.ID] {
		return c.fail("already_unlocked")
	}
	if !ctCommunityUnlocked(c.store, def) {
		r := c.fail("community_locked")
		ds := c.store.Districts[def.ID]
		prog := int64(0)
		if ds != nil {
			prog = ds.Progress
		}
		r["communityProgress"] = prog
		r["communityTarget"] = def.CommunityTarget
		return r
	}
	if clampLevel(c.acc.Level) < ctDistrictLevelReq(c.store, def) {
		r := c.fail("level_too_low")
		r["requiredLevel"] = ctDistrictLevelReq(c.store, def)
		return r
	}
	if !c.charge(def.UnlockCost, nil) {
		return c.fail("insufficient_cash")
	}
	c.cp.Unlocks[def.ID] = true
	c.changed, c.public = true, true
	return c.ok(map[string]any{
		"district": ctDistrictView(c.store, c.cp, def, c.acc), "cost": def.UnlockCost})
}

func (c *ctCtx) communityContrib() map[string]any {
	def := ctDistrictByID[c.in.District]
	if def == nil {
		return c.fail("invalid_district")
	}
	if ctDistrictLocked(c.store, def.ID) {
		return c.fail("district_admin_locked")
	}
	amount := c.in.Amount
	if amount <= 0 {
		return c.fail("invalid_amount")
	}
	if amount > 100000000 {
		return c.fail("amount_too_large")
	}
	if !c.charge(amount, nil) {
		return c.fail("insufficient_cash")
	}
	points := amount / ctCfg.ContribPointDiv
	if points < 1 {
		points = 1
	}
	ds := ctDistrictStateOf(c.store, def.ID)
	wasUnlocked := ctCommunityUnlocked(c.store, def)
	ds.Progress += points
	justUnlocked := false
	if !wasUnlocked && ds.Progress >= def.CommunityTarget {
		ds.UnlockedAt = c.now.Unix()
		justUnlocked = true
	}
	c.cp.StatContrib += amount
	c.questAdd(c.cp, "contrib", 1)
	c.changed, c.public = true, true
	return c.ok(map[string]any{
		"district": ctDistrictView(c.store, c.cp, def, c.acc),
		"amount":   amount, "points": points, "justUnlocked": justUnlocked})
}

// ---------- Sạp ----------

func ctStallBuyCost(def *ctDistrictDef, kind *ctStallKind) int64 {
	// Giá theo bậc khu: bậc 1 ×1, 2 ×1.8, 3 ×3, 5 ×8.
	mul := map[int]float64{1: 1, 2: 1.8, 3: 3, 5: 8}[def.Tier]
	if mul == 0 {
		mul = 1
	}
	return int64(float64(kind.BaseCost) * mul)
}

// ctStallBuyCostAdmin: giá mua/thuê sau hệ số giá toàn phố
// (ctAdminConfig) + hệ số giá riêng khu (ctAdminDistrict update).
func (c *ctCtx) stallBuyCostAdmin(def *ctDistrictDef, kind *ctStallKind) int64 {
	cost := float64(ctStallBuyCost(def, kind)) * ctCfgPriceMul(c.store) *
		ctDistrictPriceMul(c.store, def.ID)
	if cost < 1 {
		cost = 1
	}
	return int64(cost)
}

func (c *ctCtx) stallBuy(rent bool) map[string]any {
	// Thuê tiếp/gia hạn sạp thuê sẵn có nếu chỉ định stallId.
	if rent && c.in.StallID != "" {
		s, reason := c.ownStall()
		if reason != "" {
			return c.fail(reason)
		}
		if s.Owned {
			return c.fail("already_owned")
		}
		def, kind := ctDistrictByID[s.District], ctStallKindByID[s.Kind]
		cost := c.stallBuyCostAdmin(def, kind) * int64(ctCfg.RentPctOfBuy) / 100
		if !c.charge(cost, s) {
			return c.fail("insufficient_cash")
		}
		base := c.now.Unix()
		if s.RentUntil > base {
			base = s.RentUntil
		}
		s.RentUntil = base + int64(ctCfg.RentDays)*86400
		c.changed = true
		return c.ok(map[string]any{"stall": ctStallView(s, c.now), "cost": cost, "renewed": true})
	}
	def := ctDistrictByID[c.in.District]
	if def == nil {
		return c.fail("invalid_district")
	}
	kind := ctStallKindByID[c.in.Kind]
	if kind == nil {
		return c.fail("invalid_kind")
	}
	if ctDistrictLocked(c.store, def.ID) {
		return c.fail("district_admin_locked")
	}
	if !ctCommunityUnlocked(c.store, def) {
		return c.fail("community_locked")
	}
	if !c.cp.Unlocks[def.ID] {
		return c.fail("district_locked")
	}
	if len(c.myStalls()) >= ctCfg.MaxStalls {
		return c.fail("stall_limit")
	}
	if r := ctCheckPlayerCaps(c.store, def.ID, c.meKey, false); r != "" {
		return c.fail(r)
	}
	buyCost := c.stallBuyCostAdmin(def, kind)
	cost := buyCost
	if rent {
		cost = buyCost * int64(ctCfg.RentPctOfBuy) / 100
	}
	s := &ctStall{
		ID: randID("ct-stall-"), OwnerKey: c.meKey, OwnerName: c.acc.Name,
		OwnerIP: ctPlayerIP(c.p), District: def.ID, Kind: kind.ID, Level: 1,
		Owned: !rent, Style: ctDefaultStyle(c.acc.Name),
		Stock: map[string]int{}, Prices: map[string]int64{},
		CreatedAt: c.now.Unix(),
	}
	if rent {
		s.RentUntil = c.now.Unix() + int64(ctCfg.RentDays)*86400
	}
	if !c.charge(cost, s) {
		return c.fail("insufficient_cash")
	}
	c.store.Stalls[s.ID] = s
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now), "cost": cost})
}

// ctCheckOverlapStall: sạp khác (đã đặt) quá gần vị trí mới.
func (c *ctCtx) checkStallOverlap(self *ctStall, district string, x, z float64) bool {
	for _, s := range c.store.Stalls {
		if s == self || !s.Placed || s.District != district {
			continue
		}
		if math.Hypot(s.X-x, s.Z-z) < 5 {
			return true
		}
	}
	for _, cp := range c.store.Players {
		for _, b := range cp.Build {
			if b.District != district {
				continue
			}
			r := 1.0
			if d := ctBuildByID[b.Kind]; d != nil {
				r = d.Radius * b.Scale
			}
			if math.Hypot(b.X-x, b.Z-z) < 2+r {
				return true
			}
		}
	}
	return false
}

func (c *ctCtx) stallPlaceMove(move bool) map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	if move && !s.Placed {
		return c.fail("not_placed")
	}
	if c.in.X == nil || c.in.Z == nil {
		return c.fail("invalid_position")
	}
	district := s.District
	if c.in.District != "" {
		district = c.in.District
	}
	def := ctDistrictByID[district]
	if def == nil {
		return c.fail("invalid_district")
	}
	if ctDistrictLocked(c.store, def.ID) {
		return c.fail("district_admin_locked")
	}
	if !c.cp.Unlocks[def.ID] {
		return c.fail("district_locked")
	}
	if r := ctCheckPlayerCaps(c.store, def.ID, c.meKey, true); r != "" &&
		!(s.Placed && s.District == def.ID) {
		return c.fail(r)
	}
	if r := ctPlaceCheck(def, *c.in.X, *c.in.Z, 2); r != "" {
		return c.fail(r)
	}
	if c.checkStallOverlap(s, district, *c.in.X, *c.in.Z) {
		return c.fail("position_occupied")
	}
	s.District, s.X, s.Z, s.Placed = district, *c.in.X, *c.in.Z, true
	if c.in.Rot != nil {
		s.Rot = math.Mod(*c.in.Rot, 360)
	}
	s.OwnerIP = ctPlayerIP(c.p)
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now)})
}

func (c *ctCtx) stallRotate() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	if c.in.Rot == nil || math.IsNaN(*c.in.Rot) {
		return c.fail("invalid_rotation")
	}
	s.Rot = math.Mod(*c.in.Rot, 360)
	if s.Rot < 0 {
		s.Rot += 360
	}
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now)})
}

func ctUpgradeCost(level int) int64 {
	// Cấp 1->2: 200k, nhân ~1.8 mỗi cấp.
	return int64(float64(ctCfg.UpgradeBaseCost) * math.Pow(1.8, float64(level-1)))
}

func (c *ctCtx) stallUpgrade() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	if s.Level >= ctCfg.MaxStallLevel {
		return c.fail("max_level")
	}
	cost := int64(float64(ctUpgradeCost(s.Level)) * ctCfgPriceMul(c.store))
	if cost < 1 {
		cost = 1
	}
	if !c.charge(cost, s) {
		return c.fail("insufficient_cash")
	}
	s.Level++
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now), "cost": cost})
}

func (c *ctCtx) stallStyle() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	updates := map[string]string{}
	if c.in.Color != "" {
		updates["color"] = c.in.Color
	}
	if c.in.Roof != "" {
		updates["roof"] = c.in.Roof
	}
	if c.in.Sign != "" {
		updates["sign"] = c.in.Sign
	}
	if c.in.Light != "" {
		updates["light"] = c.in.Light
	}
	if c.in.Ads != "" {
		updates["ads"] = c.in.Ads
	}
	if c.in.Cabinet != "" {
		updates["cabinet"] = c.in.Cabinet
	}
	if c.in.Shelf != "" {
		updates["shelf"] = c.in.Shelf
	}
	if c.in.TableChair != "" {
		updates["tableChair"] = c.in.TableChair
	}
	current := map[string]string{
		"color": s.Style.Color, "roof": s.Style.Roof, "sign": s.Style.Sign,
		"light": s.Style.Light, "ads": s.Style.Ads, "cabinet": s.Style.Cabinet,
		"shelf": s.Style.Shelf, "tableChair": s.Style.TableChair,
	}
	var cost int64
	for field, code := range updates {
		price, valid := ctStyleOptions[field][code]
		if !valid {
			return c.fail("bad_style")
		}
		if current[field] != code {
			cost += price
		}
	}
	name := s.Style.Name
	if c.in.Name != "" {
		name = ctSanitizeName(c.in.Name, 32)
		if name == "" {
			return c.fail("invalid_name")
		}
	}
	if !c.charge(cost, s) {
		return c.fail("insufficient_cash")
	}
	for field, code := range updates {
		switch field {
		case "color":
			s.Style.Color = code
		case "roof":
			s.Style.Roof = code
		case "sign":
			s.Style.Sign = code
		case "light":
			s.Style.Light = code
		case "ads":
			s.Style.Ads = code
		case "cabinet":
			s.Style.Cabinet = code
		case "shelf":
			s.Style.Shelf = code
		case "tableChair":
			s.Style.TableChair = code
		}
	}
	s.Style.Name = name
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now), "cost": cost})
}

func (c *ctCtx) stallOpen() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	open := !s.Open
	if c.in.Open != nil {
		open = *c.in.Open
	}
	if open {
		if s.AdminClosed {
			return c.fail("admin_closed")
		}
		if ctDistrictLocked(c.store, s.District) {
			return c.fail("district_admin_locked")
		}
		if ctFraudActive(c.store, c.meKey, c.acc.Name) != nil {
			return c.fail("fraud_flagged")
		}
		if !s.Placed {
			return c.fail("not_placed")
		}
		if !s.Owned && c.now.Unix() >= s.RentUntil {
			return c.fail("rent_expired")
		}
		if s.stockTotal() == 0 {
			return c.fail("no_stock")
		}
	}
	s.Open = open
	s.OwnerIP = ctPlayerIP(c.p)
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now)})
}

func (c *ctCtx) stallPrice() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	g := ctGoodByID[c.in.ItemID]
	if g == nil {
		return c.fail("invalid_item")
	}
	if g.Category != s.Kind {
		return c.fail("invalid_category")
	}
	maxPrice := int64(float64(g.Ref) * ctCfg.PriceMaxRefMul)
	if c.in.Price < ctCfg.PriceMin || c.in.Price > maxPrice {
		r := c.fail("invalid_price")
		r["minPrice"] = ctCfg.PriceMin
		r["maxPrice"] = maxPrice
		return r
	}
	s.Prices[g.ItemID] = c.in.Price
	c.changed = true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now)})
}

func (c *ctCtx) stallStock() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	g := ctGoodByID[c.in.ItemID]
	if g == nil {
		return c.fail("invalid_item")
	}
	if g.Category != s.Kind {
		return c.fail("invalid_category")
	}
	qty := c.in.Qty
	if qty <= 0 || qty > 10000 {
		return c.fail("invalid_qty")
	}
	if c.acc.Inventory == nil {
		c.acc.Inventory = map[string]int{}
	}
	if c.in.Mode == "out" {
		if s.Stock[g.ItemID] < qty {
			return c.fail("insufficient_stock")
		}
		s.Stock[g.ItemID] -= qty
		if s.Stock[g.ItemID] == 0 {
			delete(s.Stock, g.ItemID)
		}
		addItem(c.acc, g.ItemID, qty)
	} else {
		if c.acc.Inventory[g.ItemID] < qty {
			return c.fail("insufficient_inventory")
		}
		if s.Stock[g.ItemID] == 0 && len(s.Stock) >= s.slotsCap() {
			return c.fail("stall_slots_full")
		}
		if s.stockTotal()+qty > s.stockCap() {
			return c.fail("stall_stock_full")
		}
		if !removeItem(c.acc, g.ItemID, qty) {
			return c.fail("insufficient_inventory")
		}
		s.Stock[g.ItemID] += qty
		if s.Prices[g.ItemID] <= 0 {
			s.Prices[g.ItemID] = g.Ref
		}
	}
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now)})
}

func (c *ctCtx) stallTemplateSave() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	name := ctSanitizeName(c.in.Template, 24)
	if name == "" {
		name = ctSanitizeName(c.in.Name, 24)
	}
	if name == "" {
		return c.fail("invalid_name")
	}
	prices := make(map[string]int64, len(s.Prices))
	for k, v := range s.Prices {
		prices[k] = v
	}
	c.cp.Templates[name] = &ctTemplate{
		Name: name, Style: s.Style, Prices: prices,
		ComboItems: append([]string(nil), s.ComboItems...), ComboPct: s.ComboPct,
	}
	c.changed = true
	return c.ok(map[string]any{"template": name})
}

func (c *ctCtx) stallTemplateLoad() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	name := ctSanitizeName(c.in.Template, 24)
	if name == "" {
		name = ctSanitizeName(c.in.Name, 24)
	}
	tpl := c.cp.Templates[name]
	if tpl == nil {
		return c.fail("template_not_found")
	}
	// Áp style của mẫu: phần trang trí chưa có phải trả tiền như
	// ctStallStyle (mẫu không phải đường lách chi phí).
	current := map[string]string{
		"color": s.Style.Color, "roof": s.Style.Roof, "sign": s.Style.Sign,
		"light": s.Style.Light, "ads": s.Style.Ads, "cabinet": s.Style.Cabinet,
		"shelf": s.Style.Shelf, "tableChair": s.Style.TableChair,
	}
	wanted := map[string]string{
		"color": tpl.Style.Color, "roof": tpl.Style.Roof, "sign": tpl.Style.Sign,
		"light": tpl.Style.Light, "ads": tpl.Style.Ads, "cabinet": tpl.Style.Cabinet,
		"shelf": tpl.Style.Shelf, "tableChair": tpl.Style.TableChair,
	}
	var cost int64
	for field, code := range wanted {
		price, valid := ctStyleOptions[field][code]
		if !valid {
			return c.fail("bad_style")
		}
		if current[field] != code {
			cost += price
		}
	}
	if !c.charge(cost, s) {
		return c.fail("insufficient_cash")
	}
	s.Style = tpl.Style
	for itemID, price := range tpl.Prices {
		if g := ctGoodByID[itemID]; g != nil && g.Category == s.Kind && price >= ctCfg.PriceMin {
			s.Prices[itemID] = price
		}
	}
	s.ComboItems = append([]string(nil), tpl.ComboItems...)
	s.ComboPct = tpl.ComboPct
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now), "cost": cost})
}

func (c *ctCtx) stallStats() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	history := []map[string]any{}
	for i := len(c.store.SalesLog) - 1; i >= 0 && len(history) < 30; i-- {
		l := c.store.SalesLog[i]
		if l.StallID != s.ID {
			continue
		}
		history = append(history, map[string]any{
			"ts": l.TS, "itemId": l.ItemID, "qty": l.Qty,
			"amount": l.Amount, "customer": l.Customer})
	}
	// Xếp hạng sạp theo doanh thu toàn server.
	rank := 1
	for _, o := range c.store.Stalls {
		if o.Revenue > s.Revenue {
			rank++
		}
	}
	return c.ok(map[string]any{
		"stall": ctStallView(s, c.now), "history": history, "rank": rank,
		"salesToday": s.SalesToday,
	})
}

func (c *ctCtx) stallPromo() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	pct := 0
	if c.in.PromoPct != nil {
		pct = *c.in.PromoPct
	}
	if pct < 0 || pct > ctCfg.PromoMaxPct {
		return c.fail("invalid_promo")
	}
	days := c.in.Days
	if days <= 0 {
		days = 1
	}
	if days > 30 {
		return c.fail("invalid_days")
	}
	var cost int64
	if pct > 0 {
		cost = ctCfg.PromoFeePerDay * int64(days) * int64(pct) / 10
	}
	if !c.charge(cost, s) {
		return c.fail("insufficient_cash")
	}
	s.PromoPct = pct
	s.PromoUntil = c.now.Unix() + int64(days)*86400
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now), "cost": cost})
}

func (c *ctCtx) stallCombo() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	pct := 0
	if c.in.ComboPct != nil {
		pct = *c.in.ComboPct
	}
	if pct < 0 || pct > ctCfg.ComboMaxPct {
		return c.fail("invalid_combo")
	}
	items := []string{}
	seen := map[string]bool{}
	for _, itemID := range c.in.ComboItems {
		g := ctGoodByID[strings.TrimSpace(itemID)]
		if g == nil || g.Category != s.Kind {
			return c.fail("invalid_category")
		}
		if !seen[g.ItemID] {
			seen[g.ItemID] = true
			items = append(items, g.ItemID)
		}
	}
	if pct > 0 && len(items) < ctCfg.ComboMinItems {
		return c.fail("combo_too_small")
	}
	s.ComboItems, s.ComboPct = items, pct
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now)})
}

// ---------- Build Mode ----------

func ctCloneBuild(list []ctBuildObject) []ctBuildObject {
	return append([]ctBuildObject(nil), list...)
}

func (c *ctCtx) buildPushUndo() {
	c.cp.BuildUndo = append(c.cp.BuildUndo, ctCloneBuild(c.cp.Build))
	if len(c.cp.BuildUndo) > ctCfg.BuildUndoKeep {
		c.cp.BuildUndo = c.cp.BuildUndo[len(c.cp.BuildUndo)-ctCfg.BuildUndoKeep:]
	}
	c.cp.BuildRedo = nil
}

// buildCheckPos kiểm 1 vật build: biên/vùng cấm + chồng sạp/vật khác
// (của mọi người chơi, vì không gian dùng chung).
func (c *ctCtx) buildCheckPos(selfID, district string, x, z, radius float64) string {
	def := ctDistrictByID[district]
	if def == nil {
		return "invalid_district"
	}
	if r := ctPlaceCheck(def, x, z, radius); r != "" {
		return r
	}
	for _, s := range c.store.Stalls {
		if s.Placed && s.District == district && math.Hypot(s.X-x, s.Z-z) < 2+radius {
			return "position_occupied"
		}
	}
	for _, cp := range c.store.Players {
		for _, b := range cp.Build {
			if b.ID == selfID || b.District != district {
				continue
			}
			r := 1.0
			if d := ctBuildByID[b.Kind]; d != nil {
				r = d.Radius * b.Scale
			}
			if math.Hypot(b.X-x, b.Z-z) < r+radius {
				return "position_occupied"
			}
		}
	}
	return ""
}

func (c *ctCtx) buildFind() (*ctBuildObject, string) {
	for i := range c.cp.Build {
		if c.cp.Build[i].ID == c.in.ObjectID {
			return &c.cp.Build[i], ""
		}
	}
	return nil, "object_not_found"
}

func (c *ctCtx) buildPlace() map[string]any {
	def := ctBuildByID[c.in.BuildKind]
	if def == nil {
		def = ctBuildByID[c.in.Kind]
	}
	if def == nil {
		return c.fail("invalid_build_kind")
	}
	district := c.in.District
	if district == "" {
		district = "hang-rong"
	}
	if ctDistrictByID[district] == nil {
		return c.fail("invalid_district")
	}
	if ctDistrictLocked(c.store, district) {
		return c.fail("district_admin_locked")
	}
	if !c.cp.Unlocks[district] {
		return c.fail("district_locked")
	}
	if len(c.cp.Build) >= ctCfg.MaxBuildObjects {
		return c.fail("build_limit")
	}
	if c.in.X == nil || c.in.Z == nil {
		return c.fail("invalid_position")
	}
	scale := 1.0
	if c.in.Scale != nil {
		scale = *c.in.Scale
	}
	if scale < 0.5 || scale > 2 {
		return c.fail("invalid_scale")
	}
	if r := c.buildCheckPos("", district, *c.in.X, *c.in.Z, def.Radius*scale); r != "" {
		return c.fail(r)
	}
	if !c.charge(def.Cost, nil) {
		return c.fail("insufficient_cash")
	}
	c.buildPushUndo()
	obj := ctBuildObject{
		ID: randID("ct-obj-"), Kind: def.ID, District: district,
		X: *c.in.X, Z: *c.in.Z, Scale: scale,
	}
	if c.in.Rot != nil {
		obj.Rot = math.Mod(*c.in.Rot, 360)
	}
	c.cp.Build = append(c.cp.Build, obj)
	c.questAdd(c.cp, "build", 1)
	c.changed, c.public = true, true
	return c.ok(map[string]any{"objectId": obj.ID, "cost": def.Cost})
}

func (c *ctCtx) buildMoveRotateScale(mode string) map[string]any {
	obj, reason := c.buildFind()
	if reason != "" {
		return c.fail(reason)
	}
	def := ctBuildByID[obj.Kind]
	radius := 1.0
	if def != nil {
		radius = def.Radius
	}
	switch mode {
	case "move":
		if c.in.X == nil || c.in.Z == nil {
			return c.fail("invalid_position")
		}
		district := obj.District
		if c.in.District != "" {
			district = c.in.District
		}
		if !c.cp.Unlocks[district] {
			return c.fail("district_locked")
		}
		if r := c.buildCheckPos(obj.ID, district, *c.in.X, *c.in.Z, radius*obj.Scale); r != "" {
			return c.fail(r)
		}
		c.buildPushUndo()
		obj.District, obj.X, obj.Z = district, *c.in.X, *c.in.Z
	case "rotate":
		if c.in.Rot == nil || math.IsNaN(*c.in.Rot) {
			return c.fail("invalid_rotation")
		}
		c.buildPushUndo()
		obj.Rot = math.Mod(*c.in.Rot, 360)
		if obj.Rot < 0 {
			obj.Rot += 360
		}
	case "scale":
		if c.in.Scale == nil || *c.in.Scale < 0.5 || *c.in.Scale > 2 {
			return c.fail("invalid_scale")
		}
		if r := c.buildCheckPos(obj.ID, obj.District, obj.X, obj.Z, radius**c.in.Scale); r != "" {
			return c.fail(r)
		}
		c.buildPushUndo()
		obj.Scale = *c.in.Scale
	}
	c.changed, c.public = true, true
	return c.ok(map[string]any{"objectId": obj.ID})
}

func (c *ctCtx) buildRemove() map[string]any {
	idx := -1
	for i := range c.cp.Build {
		if c.cp.Build[i].ID == c.in.ObjectID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return c.fail("object_not_found")
	}
	c.buildPushUndo()
	obj := c.cp.Build[idx]
	c.cp.Build = append(c.cp.Build[:idx], c.cp.Build[idx+1:]...)
	var refund int64
	if def := ctBuildByID[obj.Kind]; def != nil {
		refund = def.Cost * int64(ctCfg.BuildRemoveRefund) / 100
	}
	c.acc.Cash += refund
	c.changed, c.public = true, true
	return c.ok(map[string]any{"objectId": obj.ID, "refund": refund})
}

func (c *ctCtx) buildUndoRedo(undo bool) map[string]any {
	if undo {
		if len(c.cp.BuildUndo) == 0 {
			return c.fail("nothing_to_undo")
		}
		c.cp.BuildRedo = append(c.cp.BuildRedo, ctCloneBuild(c.cp.Build))
		last := len(c.cp.BuildUndo) - 1
		c.cp.Build = c.cp.BuildUndo[last]
		c.cp.BuildUndo = c.cp.BuildUndo[:last]
	} else {
		if len(c.cp.BuildRedo) == 0 {
			return c.fail("nothing_to_redo")
		}
		c.cp.BuildUndo = append(c.cp.BuildUndo, ctCloneBuild(c.cp.Build))
		last := len(c.cp.BuildRedo) - 1
		c.cp.Build = c.cp.BuildRedo[last]
		c.cp.BuildRedo = c.cp.BuildRedo[:last]
	}
	c.changed, c.public = true, true
	return c.ok(nil)
}

func (c *ctCtx) buildSave() map[string]any {
	name := ctSanitizeName(c.in.Layout, 24)
	if name == "" {
		name = ctSanitizeName(c.in.Name, 24)
	}
	if name == "" {
		return c.fail("invalid_name")
	}
	c.cp.Layouts[name] = ctCloneBuild(c.cp.Build)
	c.changed = true
	return c.ok(map[string]any{"layout": name, "objects": len(c.cp.Build)})
}

func (c *ctCtx) buildLoad() map[string]any {
	name := ctSanitizeName(c.in.Layout, 24)
	if name == "" {
		name = ctSanitizeName(c.in.Name, 24)
	}
	layout, exists := c.cp.Layouts[name]
	if !exists {
		return c.fail("layout_not_found")
	}
	if len(layout) > ctCfg.MaxBuildObjects {
		return c.fail("build_limit")
	}
	// Kiểm toàn bộ vị trí trước khi áp (không áp nửa vời). Vật của
	// chính mình trong layout cũ không tính chồng với hiện tại: tạm
	// gỡ build hiện tại khỏi phép kiểm bằng cách kiểm thủ công.
	saved := c.cp.Build
	c.cp.Build = nil
	for _, obj := range layout {
		def := ctBuildByID[obj.Kind]
		if def == nil {
			c.cp.Build = saved
			return c.fail("invalid_build_kind")
		}
		if !c.cp.Unlocks[obj.District] {
			c.cp.Build = saved
			return c.fail("district_locked")
		}
		if obj.Scale < 0.5 || obj.Scale > 2 {
			c.cp.Build = saved
			return c.fail("invalid_scale")
		}
		if r := c.buildCheckPos(obj.ID, obj.District, obj.X, obj.Z, def.Radius*obj.Scale); r != "" {
			c.cp.Build = saved
			return c.fail(r)
		}
		// Chồng nhau ngay trong layout.
		for _, other := range layout {
			if other.ID <= obj.ID || other.District != obj.District {
				continue
			}
			od := ctBuildByID[other.Kind]
			or := 1.0
			if od != nil {
				or = od.Radius * other.Scale
			}
			if math.Hypot(other.X-obj.X, other.Z-obj.Z) < or+def.Radius*obj.Scale {
				c.cp.Build = saved
				return c.fail("position_occupied")
			}
		}
	}
	c.cp.Build = saved
	// Tính tiền phần vật vượt số đang sở hữu theo loại (layout không
	// phải đường nhân bản vật miễn phí).
	owned := map[string]int{}
	for _, b := range saved {
		owned[b.Kind]++
	}
	var cost int64
	want := map[string]int{}
	for _, obj := range layout {
		want[obj.Kind]++
	}
	for kind, n := range want {
		if extra := n - owned[kind]; extra > 0 {
			cost += ctBuildByID[kind].Cost * int64(extra)
		}
	}
	if !c.charge(cost, nil) {
		return c.fail("insufficient_cash")
	}
	c.buildPushUndo()
	c.cp.Build = ctCloneBuild(layout)
	c.changed, c.public = true, true
	return c.ok(map[string]any{"layout": name, "objects": len(layout), "cost": cost})
}

// ---------- Khách NPC + giao dịch thật ----------

// ctAttendedEmployee: nhân viên đang trực sạp (đã gán + lương còn
// hạn/ân hạn 1 ngày + chưa chạm trần tự bán/ngày).
func (c *ctCtx) attendedEmployee(s *ctStall) *ctEmployee {
	owner := c.store.Players[s.OwnerKey]
	if owner == nil {
		return nil
	}
	day := ctDayKey(c.now)
	for _, e := range owner.Employees {
		if e.StallID != s.ID || e.PaidUntil < c.now.Unix()-86400 {
			continue
		}
		if e.SalesDay == day && e.SalesToday >= ctCfg.EmployeeDailyCap*max(1, e.Level) {
			continue
		}
		return e
	}
	return nil
}

func (c *ctCtx) stallAttended(s *ctStall) bool {
	if ownerAcc := c.h.accounts[s.OwnerKey]; ownerAcc != nil {
		if len(c.h.playersOfLocked(ownerAcc)) > 0 {
			return true
		}
	}
	return c.attendedEmployee(s) != nil
}

// ctExecuteSale thực hiện 1 giao dịch thật: trừ tồn sạp, cộng tiền +
// doanh thu cho chủ sạp, cập nhật thống kê/nhiệm vụ/điểm sự kiện/khu,
// ghi log bán. Caller đã kiểm tra sạp mở + tồn + ngân sách + giá.
func (c *ctCtx) executeSale(s *ctStall, itemID string, qty int, unitPrice int64, customer string, emp *ctEmployee) map[string]any {
	amount := unitPrice * int64(qty)
	s.Stock[itemID] -= qty
	if s.Stock[itemID] <= 0 {
		delete(s.Stock, itemID)
	}
	s.Revenue += amount
	s.SoldQty += int64(qty)
	s.LastSaleAt = c.now.Unix()
	day := ctDayKey(c.now)
	if s.SalesDay != day {
		s.SalesDay, s.SalesToday = day, 0
	}
	s.SalesToday++
	// Đánh giá khách: giá càng hời so với tham chiếu càng nhiều sao.
	stars := 3
	if g := ctGoodByID[itemID]; g != nil && g.Ref > 0 {
		ratio := float64(unitPrice) / float64(g.Ref)
		switch {
		case ratio <= 0.8:
			stars = 5
		case ratio <= 1.0:
			stars = 4
		case ratio <= 1.4:
			stars = 3
		default:
			stars = 2
		}
	}
	s.RatingSum += int64(stars)
	s.RatingCnt++
	// Phí chợ admin đặt (ctAdminConfig marketFeePct): trừ vào tiền
	// chủ sạp nhận; doanh thu ghi nhận vẫn là số gộp.
	fee := int64(float64(amount) * ctCfgMarketFeePct(c.store) / 100)
	if fee < 0 {
		fee = 0
	}
	if fee > amount {
		fee = amount
	}
	if ownerAcc := c.h.accounts[s.OwnerKey]; ownerAcc != nil {
		ownerAcc.Cash += amount - fee
		ownerAcc.Revenue += amount
	}
	if owner := c.store.Players[s.OwnerKey]; owner != nil {
		owner.StatRevenue += amount
		owner.StatSoldQty += int64(qty)
		c.questAdd(owner, "soldQty", int64(qty))
		c.questAdd(owner, "revenue", amount)
		if inst := ctActiveEventInstance(c.store, c.now); inst != nil && owner.EventJoined[inst.ID] {
			owner.EventPoints[inst.ID] += amount / 10000
		}
	}
	ds := ctDistrictStateOf(c.store, s.District)
	ds.Sales++
	ds.Revenue += amount
	// Bán hàng cũng góp tiến trình cộng đồng mở khóa khu (nhỏ).
	if def := ctDistrictByID[s.District]; def != nil && !ctCommunityUnlocked(c.store, def) {
		ds.Progress += amount / (ctCfg.ContribPointDiv * 10)
		if ds.Progress >= def.CommunityTarget {
			ds.UnlockedAt = c.now.Unix()
		}
	}
	if emp != nil {
		if emp.SalesDay != day {
			emp.SalesDay, emp.SalesToday = day, 0
		}
		emp.SalesToday++
		emp.SoldTotal += int64(qty)
	}
	c.store.SalesLog = append(c.store.SalesLog, ctSaleLog{
		TS: c.now.Unix(), StallID: s.ID, OwnerName: s.OwnerName,
		District: s.District, ItemID: itemID, Qty: qty, Amount: amount,
		Customer: customer,
	})
	c.changed = true
	// Báo cho chủ sạp online (nếu không phải người gọi).
	if s.OwnerKey != c.meKey {
		if ownerAcc := c.h.accounts[s.OwnerKey]; ownerAcc != nil {
			if to := c.h.playersOfLocked(ownerAcc); len(to) > 0 {
				c.pushes = append(c.pushes, outMsg{to: to, payload: eventMsg(
					map[string]any{"event": "ctSale", "stallId": s.ID,
						"itemId": itemID, "qty": qty, "amount": amount,
						"customer": customer})})
			}
		}
	}
	return map[string]any{
		"stallId": s.ID, "ownerName": s.OwnerName, "district": s.District,
		"itemId": itemID, "qty": qty, "unitPrice": unitPrice,
		"amount": amount, "marketFee": fee, "netAmount": amount - fee,
		"customer": customer, "stars": stars,
	}
}

// ctCustomerAttempt: 1 khách NPC cân nhắc mua 1 món ở sạp. Trả
// (sale, refuseReason). Không bán nếu giá vượt ngưỡng sẵn lòng trả,
// vượt ngân sách, hết hàng, khách săn giảm mà không có khuyến mãi...
func (c *ctCtx) customerAttempt(s *ctStall, kind *ctNpcKind, itemID string, wantQty int) (map[string]any, string) {
	g := ctGoodByID[itemID]
	if g == nil || s.Stock[itemID] <= 0 {
		return nil, "out_of_stock"
	}
	unit := s.priceOf(itemID, c.now)
	// Combo: mua món trong bộ combo khi sạp còn đủ bộ -> giảm thêm.
	if s.ComboPct > 0 && containsStr(s.ComboItems, itemID) {
		full := true
		for _, ci := range s.ComboItems {
			if s.Stock[ci] <= 0 {
				full = false
				break
			}
		}
		if full {
			unit = unit * int64(100-s.ComboPct) / 100
			if unit < 1 {
				unit = 1
			}
		}
	}
	def := ctDistrictByID[s.District]
	demand := 1.0
	if def != nil {
		demand = ctDemandMul(c.store, def, g.Category, c.now)
	}
	// Ngưỡng sẵn lòng trả: nhạy giá càng cao ngưỡng càng thấp; nhu
	// cầu cao + sạp đẹp/uy tín đẩy ngưỡng lên (kẹp hệ số nhu cầu).
	will := (1.6 - kind.Sensitivity) * clamp(math.Sqrt(demand), 0.8, 1.3)
	will *= 1 + float64(ctStyleScore(s.Style))*0.02 + float64(s.Level-1)*0.01
	if inst := ctActiveEventInstance(c.store, c.now); inst != nil && inst.Custom != nil &&
		(inst.Custom.District == "" || inst.Custom.District == s.District) {
		will *= inst.Custom.PriceMul
	}
	if s.RatingCnt > 0 {
		will *= 0.9 + s.rating()/5*0.2
	}
	switch kind.ID {
	case "san-giam":
		promoActive := s.PromoPct > 0 && c.now.Unix() < s.PromoUntil
		if !promoActive && float64(unit) > float64(g.Ref)*0.9 {
			return nil, "no_discount"
		}
	case "kho-tinh":
		if s.RatingCnt > 0 && s.rating() < 3 {
			return nil, "bad_rating"
		}
		if ctStyleScore(s.Style) < 1 && s.Level < 3 {
			will *= 0.9
		}
	case "si":
		if float64(unit) > float64(g.Ref)*0.95 {
			return nil, "wholesale_price"
		}
	case "bi-an":
		will *= 1.4
	case "quen":
		if s.RatingCnt > 0 && s.rating() >= 4 {
			will *= 1.15
		}
	case "vip":
		if s.District == "vip" {
			will *= 1.2
		}
	}
	if float64(unit) > float64(g.Ref)*will {
		return nil, "price_too_high"
	}
	budget := kind.BudgetMin
	if kind.BudgetMax > kind.BudgetMin {
		budget += c.h.rng.Int63n(kind.BudgetMax - kind.BudgetMin)
	}
	qty := wantQty
	if qty <= 0 {
		qty = kind.QtyMin
		if kind.QtyMax > kind.QtyMin {
			qty += c.h.rng.Intn(kind.QtyMax - kind.QtyMin + 1)
		}
	}
	if qty > s.Stock[itemID] {
		qty = s.Stock[itemID]
	}
	if unit > 0 && int64(qty) > budget/unit {
		qty = int(budget / unit)
	}
	if qty <= 0 {
		return nil, "over_budget"
	}
	emp := c.attendedEmployee(s)
	return c.executeSale(s, itemID, qty, unit, kind.ID, emp), ""
}

// pickNpcKindForStall: nếu khu sạp có NPC admin thêm, một phần khách
// mang hệ số của NPC đó (ngân sách/độ nhạy/loại gốc, trọng số weight
// so với tổng trọng số khách hệ thống).
func (c *ctCtx) pickNpcKindForStall(s *ctStall) *ctNpcKind {
	var customs []*ctCustomNpc
	totalW := 0
	for _, n := range c.store.CustomNPCs {
		if n.District == "" || n.District == s.District {
			customs = append(customs, n)
			totalW += max(1, n.Weight)
		}
	}
	if len(customs) == 0 {
		return c.pickNpcKind()
	}
	sort.Slice(customs, func(i, j int) bool { return customs[i].ID < customs[j].ID })
	// Trần ảnh hưởng: NPC tùy chỉnh tối đa ~1/3 khách.
	if c.h.rng.Intn(3) != 0 {
		return c.pickNpcKind()
	}
	roll := c.h.rng.Intn(totalW)
	var chosen *ctCustomNpc
	for _, n := range customs {
		if roll < max(1, n.Weight) {
			chosen = n
			break
		}
		roll -= max(1, n.Weight)
	}
	if chosen == nil {
		chosen = customs[0]
	}
	base := ctNpcByID[chosen.BaseKind]
	if base == nil {
		base = ctNpcByID["thuong"]
	}
	kind := *base
	if chosen.BudgetMul > 0 {
		kind.BudgetMin = int64(float64(kind.BudgetMin) * chosen.BudgetMul)
		kind.BudgetMax = int64(float64(kind.BudgetMax) * chosen.BudgetMul)
	}
	if chosen.Sensitivity != nil {
		kind.Sensitivity = *chosen.Sensitivity
	}
	return &kind
}

// ctCustomNpcDemandBonus: tổng phần nhu cầu cộng thêm của NPC admin
// trong khu (trần +200%).
func (c *ctCtx) customNpcDemandBonus(district string) float64 {
	bonus := 0.0
	for _, n := range c.store.CustomNPCs {
		if n.District == "" || n.District == district {
			bonus += n.DemandMul
		}
	}
	if bonus > 2 {
		bonus = 2
	}
	if bonus < 0 {
		bonus = 0
	}
	return bonus
}

func (c *ctCtx) pickNpcKind() *ctNpcKind {
	eventActive := ctActiveEvent(c.store, c.now) != nil
	total := 0
	for _, k := range ctNpcKinds {
		w := k.Weight
		if k.ID == "su-kien" && eventActive {
			w *= 6
		}
		total += w
	}
	roll := c.h.rng.Intn(total)
	for i := range ctNpcKinds {
		w := ctNpcKinds[i].Weight
		if ctNpcKinds[i].ID == "su-kien" && eventActive {
			w *= 6
		}
		if roll < w {
			return &ctNpcKinds[i]
		}
		roll -= w
	}
	return &ctNpcKinds[0]
}

// ctNpcTick: mô phỏng đợt khách cho mọi sạp đang mở (server quyết).
// Chống farm: cooldown người gọi + cooldown từng sạp + trần bán/ngày.
func (c *ctCtx) npcTick() map[string]any {
	if left := c.cp.LastNpcTick + ctCfg.NpcTickCooldown - c.now.Unix(); c.cp.LastNpcTick > 0 && left > 0 {
		r := c.fail("cooldown")
		r["retryAfterSec"] = left
		return r
	}
	c.cp.LastNpcTick = c.now.Unix()
	c.changed = true
	day := ctDayKey(c.now)
	stalls := []*ctStall{}
	for _, s := range c.store.Stalls {
		if s.Open && s.Placed {
			stalls = append(stalls, s)
		}
	}
	sort.Slice(stalls, func(i, j int) bool { return stalls[i].LastNpcAt < stalls[j].LastNpcAt })
	if len(stalls) > 20 {
		stalls = stalls[:20]
	}
	sales := []map[string]any{}
	customers, processed := 0, 0
	for _, s := range stalls {
		if s.AdminClosed || ctDistrictLocked(c.store, s.District) ||
			ctFraudActive(c.store, s.OwnerKey, s.OwnerName) != nil {
			continue
		}
		if !s.Owned && c.now.Unix() >= s.RentUntil {
			s.Open = false // hết hạn thuê tự đóng
			continue
		}
		if s.LastNpcAt > 0 && c.now.Unix()-s.LastNpcAt < ctCfg.NpcStallCooldown {
			continue
		}
		if s.SalesDay == day && s.SalesToday >= ctCfg.StallDailySaleCap {
			continue
		}
		if s.stockTotal() == 0 || !c.stallAttended(s) {
			continue
		}
		s.LastNpcAt = c.now.Unix()
		processed++
		def := ctDistrictByID[s.District]
		demand := 1.0
		if def != nil {
			demand = ctDemandMul(c.store, def, s.Kind, c.now)
		}
		emp := c.attendedEmployee(s)
		empMul := 1.0
		if emp != nil {
			if r := ctEmployeeRoleByID[emp.Role]; r != nil {
				empMul = r.SellMul * (1 + float64(emp.Level-1)*0.1)
			}
		}
		expected := demand * (1 + float64(s.Level-1)*0.15 +
			float64(ctStyleScore(s.Style))*0.12) * empMul *
			ctCfgNpcDensity(c.store) * (1 + c.customNpcDemandBonus(s.District))
		if s.PromoPct > 0 && c.now.Unix() < s.PromoUntil {
			expected *= 1 + float64(s.PromoPct)/100
		}
		n := int(math.Round(expected))
		if expected > 0 && n < 1 {
			n = 1
		}
		if n < 0 {
			n = 0
		}
		if n > 8 {
			n = 8
		}
		for i := 0; i < n && s.stockTotal() > 0; i++ {
			if s.SalesDay == day && s.SalesToday >= ctCfg.StallDailySaleCap {
				break
			}
			// Chọn món theo trọng số tồn kho.
			items := make([]string, 0, len(s.Stock))
			for itemID, qty := range s.Stock {
				if qty > 0 {
					items = append(items, itemID)
				}
			}
			if len(items) == 0 {
				break
			}
			sort.Strings(items)
			itemID := items[c.h.rng.Intn(len(items))]
			customers++
			if sale, _ := c.customerAttempt(s, c.pickNpcKindForStall(s), itemID, 0); sale != nil {
				sales = append(sales, sale)
			}
		}
		if s.stockTotal() == 0 {
			s.Open = false // hết hàng tự đóng, tránh khách tới sạp trống
		}
	}
	return c.ok(map[string]any{
		"sales": sales, "customers": customers, "stallsProcessed": processed,
		"weather": ctWeatherAt(c.store, c.now),
		"event":   ctEventView(c.store, c.cp, c.now),
	})
}

// ctNpcBuy: 1 khách NPC cụ thể ghé sạp chỉ định (người gọi là người
// chứng kiến/điều phối, KHÔNG phải người mua — tiền về chủ sạp từ
// ngân sách khách). Chống tự mua: sạp của mình/cùng IP bị chặn/trần.
func (c *ctCtx) npcBuy() map[string]any {
	s := c.store.Stalls[c.in.StallID]
	if s == nil {
		return c.fail("stall_not_found")
	}
	if s.OwnerKey == c.meKey {
		return c.fail("self_trade")
	}
	if ctFraudActive(c.store, c.meKey, c.acc.Name) != nil ||
		ctFraudActive(c.store, s.OwnerKey, s.OwnerName) != nil {
		return c.fail("fraud_flagged")
	}
	if s.AdminClosed {
		return c.fail("admin_closed")
	}
	if ctDistrictLocked(c.store, s.District) {
		return c.fail("district_admin_locked")
	}
	if !s.Placed || !s.Open {
		return c.fail("stall_closed")
	}
	if !s.Owned && c.now.Unix() >= s.RentUntil {
		s.Open = false
		c.changed = true
		return c.fail("rent_expired")
	}
	if !c.stallAttended(s) {
		return c.fail("stall_unattended")
	}
	day := ctDayKey(c.now)
	if s.SalesDay == day && s.SalesToday >= ctCfg.StallDailySaleCap {
		return c.fail("daily_cap")
	}
	if last := c.cp.NpcBuyAt[s.ID]; last > 0 && c.now.Unix()-last < ctCfg.NpcBuyCooldown {
		r := c.fail("cooldown")
		r["retryAfterSec"] = last + ctCfg.NpcBuyCooldown - c.now.Unix()
		return r
	}
	if c.cp.NpcBuyCount[day+"|"+s.ID] >= ctCfg.NpcBuyDailyCap {
		return c.fail("daily_cap")
	}
	buyerIP := ctPlayerIP(c.p)
	sameIP := buyerIP != "" && s.OwnerIP != "" && buyerIP == s.OwnerIP
	ipKey := day + "|" + buyerIP + "|" + s.OwnerKey
	if sameIP && c.store.IPSales[ipKey] >= ctCfg.SameIPDailyCap {
		return c.fail("same_ip_limit")
	}
	itemID := c.in.ItemID
	if itemID == "" {
		items := make([]string, 0, len(s.Stock))
		for id, qty := range s.Stock {
			if qty > 0 {
				items = append(items, id)
			}
		}
		if len(items) == 0 {
			return c.fail("out_of_stock")
		}
		sort.Strings(items)
		itemID = items[0]
	}
	if ctGoodByID[itemID] == nil {
		return c.fail("invalid_item")
	}
	if s.Stock[itemID] <= 0 {
		return c.fail("out_of_stock")
	}
	kind := ctNpcByID[c.in.CustomerKind]
	if c.in.CustomerKind != "" && kind == nil {
		return c.fail("invalid_customer")
	}
	if kind == nil {
		kind = c.pickNpcKind()
	}
	c.cp.NpcBuyAt[s.ID] = c.now.Unix()
	c.changed = true
	sale, refuse := c.customerAttempt(s, kind, itemID, c.in.Qty)
	if sale == nil {
		c.noTx = true
		// Khách từ chối: không giao dịch, txId không bị ghi (thử lại
		// được sau cooldown) — đánh dấu qua duplicate=false + bought.
		return c.ok(map[string]any{
			"bought": false, "refuseReason": refuse, "customer": kind.ID,
			"stall": ctStallView(s, c.now)})
	}
	c.cp.NpcBuyCount[day+"|"+s.ID]++
	if sameIP {
		c.store.IPSales[ipKey]++
	}
	if s.stockTotal() == 0 {
		s.Open = false
	}
	c.public = true
	return c.ok(map[string]any{
		"bought": true, "sale": sale, "customer": kind.ID,
		"stall": ctStallView(s, c.now)})
}

// ---------- Kinh tế: sỉ / vote / thi đua ----------

func (c *ctCtx) wholesale() map[string]any {
	g := ctGoodByID[c.in.ItemID]
	if g == nil {
		return c.fail("invalid_item")
	}
	qty := c.in.Qty
	if qty <= 0 || qty > ctCfg.WholesaleMaxQty {
		return c.fail("invalid_qty")
	}
	unit := g.Wholesale
	if qty >= ctCfg.WholesaleBulkQty {
		unit = unit * int64(100-ctCfg.WholesaleBulkPct) / 100
	}
	// Nhập tại chợ đầu mối (đã mở khóa) rẻ thêm 5%.
	if c.in.District == "cho-dau-moi" && c.cp.Unlocks["cho-dau-moi"] {
		unit = unit * 95 / 100
	}
	// Hệ số giá admin: toàn phố + riêng khu nhập (nếu chỉ định khu).
	unit = int64(float64(unit) * ctCfgPriceMul(c.store) *
		ctDistrictPriceMul(c.store, c.in.District))
	if unit < 1 {
		unit = 1
	}
	total := unit * int64(qty)
	if !c.charge(total, nil) {
		return c.fail("insufficient_cash")
	}
	if c.acc.Inventory == nil {
		c.acc.Inventory = map[string]int{}
	}
	addItem(c.acc, g.ItemID, qty)
	c.cp.StatWholesale += total
	c.questAdd(c.cp, "wholesale", 1)
	c.changed = true
	return c.ok(map[string]any{
		"itemId": g.ItemID, "qty": qty, "unitPrice": unit, "cost": total,
		"inventoryQty": c.acc.Inventory[g.ItemID]})
}

func (c *ctCtx) vote() map[string]any {
	s := c.store.Stalls[c.in.StallID]
	if s == nil {
		return c.fail("stall_not_found")
	}
	if s.OwnerKey == c.meKey {
		return c.fail("self_vote")
	}
	stars := c.in.Stars
	if stars == 0 {
		stars = 5
	}
	if stars < 1 || stars > 5 {
		return c.fail("invalid_stars")
	}
	day := ctDayKey(c.now)
	key := day + "|" + s.ID
	if c.cp.VoteMarks[key] {
		return c.fail("already_voted")
	}
	today := 0
	for k := range c.cp.VoteMarks {
		if strings.HasPrefix(k, day+"|") {
			today++
		}
	}
	if today >= ctCfg.VoteDailyCap {
		return c.fail("daily_cap")
	}
	// Dọn dấu vote ngày cũ để store không phình.
	for k := range c.cp.VoteMarks {
		if !strings.HasPrefix(k, day+"|") {
			delete(c.cp.VoteMarks, k)
		}
	}
	c.cp.VoteMarks[key] = true
	s.Votes++
	s.RatingSum += int64(stars)
	s.RatingCnt++
	c.questAdd(c.cp, "vote", 1)
	c.changed, c.public = true, true
	return c.ok(map[string]any{"stall": ctStallView(s, c.now)})
}

func (c *ctCtx) competeEnter() map[string]any {
	s, reason := c.ownStall()
	if reason != "" {
		return c.fail(reason)
	}
	week := ctWeekKey(c.now)
	if c.cp.CompeteWeek == week && c.cp.CompeteStall != "" {
		return c.fail("already_entered")
	}
	if !c.charge(ctCfg.CompeteFee, s) {
		return c.fail("insufficient_cash")
	}
	c.cp.CompeteWeek, c.cp.CompeteStall, c.cp.CompeteBase = week, s.ID, s.Revenue
	c.changed, c.public = true, true
	return c.ok(map[string]any{
		"week": week, "stallId": s.ID, "cost": ctCfg.CompeteFee,
		"rankings": ctRankingsView(c.store, "compete", c.now)})
}

// ---------- Sự kiện / nhiệm vụ ----------

func (c *ctCtx) eventJoin() map[string]any {
	inst := ctActiveEventInstance(c.store, c.now)
	if inst == nil {
		return c.fail("no_event")
	}
	if c.cp.EventJoined[inst.ID] {
		return c.fail("already_joined")
	}
	c.cp.EventJoined[inst.ID] = true
	c.changed, c.public = true, true
	return c.ok(map[string]any{"event": ctEventView(c.store, c.cp, c.now)})
}

func (c *ctCtx) eventClaim() map[string]any {
	if ctFraudActive(c.store, c.meKey, c.acc.Name) != nil {
		return c.fail("fraud_flagged")
	}
	inst := ctActiveEventInstance(c.store, c.now)
	if inst == nil {
		return c.fail("no_event")
	}
	if !c.cp.EventJoined[inst.ID] {
		return c.fail("not_joined")
	}
	points := c.cp.EventPoints[inst.ID]
	claimed := c.cp.EventClaimed[inst.ID]
	var reward int64
	for claimed < len(ctEventRewardTiers) && points >= ctEventRewardTiers[claimed].Points {
		reward += ctEventRewardTiers[claimed].Reward
		claimed++
	}
	if reward == 0 {
		return c.fail("no_reward")
	}
	c.cp.EventClaimed[inst.ID] = claimed
	c.acc.Cash += reward
	c.changed = true
	return c.ok(map[string]any{
		"event": ctEventView(c.store, c.cp, c.now), "reward": reward})
}

func (c *ctCtx) questClaim() map[string]any {
	if ctFraudActive(c.store, c.meKey, c.acc.Name) != nil {
		return c.fail("fraud_flagged")
	}
	q := ctQuestByID[c.in.QuestID]
	if q == nil {
		if cq := c.store.CustomQuests[c.in.QuestID]; cq != nil {
			q = &ctQuestDef{ID: cq.ID, Name: cq.Name, Emoji: cq.Emoji,
				Metric: cq.Metric, Target: cq.Target, Reward: cq.Reward}
		}
	}
	if q == nil {
		return c.fail("invalid_quest")
	}
	day := ctDayKey(c.now)
	if c.cp.QuestClaimed[day+"|"+q.ID] {
		return c.fail("already_claimed")
	}
	prog := int64(0)
	if c.cp.QuestDay == day {
		prog = c.cp.QuestProg[q.Metric]
	}
	if prog < q.Target {
		r := c.fail("quest_incomplete")
		r["progress"] = prog
		r["target"] = q.Target
		return r
	}
	c.cp.QuestClaimed[day+"|"+q.ID] = true
	c.acc.Cash += q.Reward
	c.changed = true
	return c.ok(map[string]any{"questId": q.ID, "reward": q.Reward})
}

// ---------- Nhân viên ----------

func (c *ctCtx) employeeFind() (*ctEmployee, string) {
	for _, e := range c.cp.Employees {
		if e.ID == c.in.EmployeeID {
			return e, ""
		}
	}
	return nil, "employee_not_found"
}

func (c *ctCtx) employeeHire() map[string]any {
	role := ctEmployeeRoleByID[c.in.Role]
	if role == nil {
		return c.fail("invalid_role")
	}
	if len(c.cp.Employees) >= ctCfg.MaxEmployees {
		return c.fail("employee_limit")
	}
	stallID := ""
	if c.in.StallID != "" {
		s, reason := c.ownStall()
		if reason != "" {
			return c.fail(reason)
		}
		stallID = s.ID
	}
	if !c.charge(role.HireCost, nil) {
		return c.fail("insufficient_cash")
	}
	name := ctSanitizeName(c.in.Name, 24)
	if name == "" {
		name = role.Name
	}
	e := &ctEmployee{
		ID: randID("ct-emp-"), Role: role.ID, Name: name, Level: 1,
		Uniform: "none", StallID: stallID, HiredAt: c.now.Unix(),
		PaidUntil: c.now.Unix() + 86400, // lương ngày đầu gồm trong phí thuê
	}
	c.cp.Employees = append(c.cp.Employees, e)
	c.changed = true
	return c.ok(map[string]any{
		"employee": ctEmployeeView(e, c.now), "cost": role.HireCost})
}

func (c *ctCtx) employeeAssign() map[string]any {
	e, reason := c.employeeFind()
	if reason != "" {
		return c.fail(reason)
	}
	if c.in.StallID == "" {
		e.StallID = ""
	} else {
		s, r := c.ownStall()
		if r != "" {
			return c.fail(r)
		}
		e.StallID = s.ID
	}
	c.changed = true
	return c.ok(map[string]any{"employee": ctEmployeeView(e, c.now)})
}

func (c *ctCtx) employeeUpgrade() map[string]any {
	e, reason := c.employeeFind()
	if reason != "" {
		return c.fail(reason)
	}
	if e.Level >= 10 {
		return c.fail("max_level")
	}
	role := ctEmployeeRoleByID[e.Role]
	cost := role.HireCost * int64(e.Level) / 2
	if !c.charge(cost, nil) {
		return c.fail("insufficient_cash")
	}
	e.Level++
	c.changed = true
	return c.ok(map[string]any{"employee": ctEmployeeView(e, c.now), "cost": cost})
}

func (c *ctCtx) employeeUniform() map[string]any {
	e, reason := c.employeeFind()
	if reason != "" {
		return c.fail(reason)
	}
	cost, valid := ctUniforms[c.in.Uniform]
	if !valid {
		return c.fail("bad_uniform")
	}
	if e.Uniform == c.in.Uniform {
		cost = 0
	}
	if !c.charge(cost, nil) {
		return c.fail("insufficient_cash")
	}
	e.Uniform = c.in.Uniform
	c.changed = true
	return c.ok(map[string]any{"employee": ctEmployeeView(e, c.now), "cost": cost})
}

// ctEmployeePay: trả lương còn nợ (theo ngày × lương × cấp). Không nợ
// thì trả trước 1 ngày. Nhân viên quá hạn lương >1 ngày không tự bán.
func (c *ctCtx) employeePay() map[string]any {
	e, reason := c.employeeFind()
	if reason != "" {
		return c.fail(reason)
	}
	role := ctEmployeeRoleByID[e.Role]
	wage := role.WageDay * int64(e.Level)
	days := c.in.Days
	if days <= 0 {
		// Mặc định: trả đủ phần nợ, tối thiểu 1 ngày.
		days = 1
		if c.now.Unix() > e.PaidUntil {
			days = int((c.now.Unix() - e.PaidUntil + 86399) / 86400)
		}
	}
	if days > 30 {
		return c.fail("invalid_days")
	}
	cost := wage * int64(days)
	if !c.charge(cost, nil) {
		return c.fail("insufficient_cash")
	}
	base := e.PaidUntil
	if base < c.now.Unix() {
		base = c.now.Unix()
	}
	e.PaidUntil = base + int64(days)*86400
	c.changed = true
	return c.ok(map[string]any{
		"employee": ctEmployeeView(e, c.now), "cost": cost, "days": days})
}

// ---------- Chế biến / giao hàng ----------

func (c *ctCtx) produce() map[string]any {
	r := ctRecipeByID[c.in.Recipe]
	if r == nil {
		return c.fail("invalid_recipe")
	}
	batches := c.in.Qty
	if batches <= 0 {
		batches = 1
	}
	if batches > 100 {
		return c.fail("invalid_qty")
	}
	if c.acc.Inventory == nil {
		c.acc.Inventory = map[string]int{}
	}
	for itemID, qty := range r.Inputs {
		if c.acc.Inventory[itemID] < qty*batches {
			err := c.fail("insufficient_inventory")
			err["itemId"] = itemID
			err["need"] = qty * batches
			return err
		}
	}
	fee := r.Fee * int64(batches)
	if !c.charge(fee, nil) {
		return c.fail("insufficient_cash")
	}
	for itemID, qty := range r.Inputs {
		removeItem(c.acc, itemID, qty*batches)
	}
	addItem(c.acc, r.Output, r.OutQty*batches)
	c.questAdd(c.cp, "produce", int64(batches))
	c.changed = true
	return c.ok(map[string]any{
		"recipe": r.ID, "output": r.Output, "outQty": r.OutQty * batches,
		"cost": fee, "inventoryQty": c.acc.Inventory[r.Output]})
}

func (c *ctCtx) deliveryAccept() map[string]any {
	// Dọn đơn hết hạn trước khi đếm trần.
	kept := c.cp.Deliveries[:0]
	for _, d := range c.cp.Deliveries {
		if c.now.Unix() <= d.Deadline {
			kept = append(kept, d)
		}
	}
	c.cp.Deliveries = kept
	if len(c.cp.Deliveries) >= ctCfg.MaxDeliveries {
		return c.fail("delivery_limit")
	}
	var offer *ctDelivery
	for _, d := range ctDeliveryOffers(c.now) {
		if d.ID == c.in.DeliveryID {
			offer = d
			break
		}
	}
	if offer == nil {
		return c.fail("delivery_not_found")
	}
	for _, d := range c.cp.Deliveries {
		if d.ID == offer.ID {
			return c.fail("already_accepted")
		}
	}
	accepted := *offer
	accepted.Accepted = c.now.Unix()
	accepted.Deadline = c.now.Unix() + 12*3600
	c.cp.Deliveries = append(c.cp.Deliveries, &accepted)
	c.changed = true
	return c.ok(map[string]any{"delivery": ctDeliveryView(&accepted)})
}

func (c *ctCtx) deliveryComplete() map[string]any {
	if ctFraudActive(c.store, c.meKey, c.acc.Name) != nil {
		return c.fail("fraud_flagged")
	}
	idx := -1
	for i, d := range c.cp.Deliveries {
		if d.ID == c.in.DeliveryID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return c.fail("delivery_not_found")
	}
	d := c.cp.Deliveries[idx]
	if c.now.Unix() > d.Deadline {
		c.cp.Deliveries = append(c.cp.Deliveries[:idx], c.cp.Deliveries[idx+1:]...)
		c.changed = true
		return c.fail("delivery_expired")
	}
	if c.acc.Inventory == nil || c.acc.Inventory[d.ItemID] < d.Qty {
		err := c.fail("insufficient_inventory")
		err["itemId"] = d.ItemID
		err["need"] = d.Qty
		return err
	}
	removeItem(c.acc, d.ItemID, d.Qty)
	c.cp.Deliveries = append(c.cp.Deliveries[:idx], c.cp.Deliveries[idx+1:]...)
	c.acc.Cash += d.Reward
	c.cp.StatRevenue += d.Reward
	c.questAdd(c.cp, "delivery", 1)
	c.changed = true
	return c.ok(map[string]any{
		"delivery": ctDeliveryView(d), "reward": d.Reward})
}

// ---------- Admin (CITY_ADMIN_KEY) ----------

// adminAudit ghi audit log cho 1 mutation admin thành công (action đọc
// không ghi, như ctAdminStats/ctAdminAudit sẵn có).
func (c *ctCtx) adminAudit(detail string) {
	c.store.Audit = append(c.store.Audit, ctAuditEntry{
		TS: c.now.Unix(), Actor: c.acc.Name, Action: c.msg.Action, Detail: detail})
	c.changed = true
}

func (c *ctCtx) admin() map[string]any {
	envKey := os.Getenv("CITY_ADMIN_KEY")
	if envKey == "" {
		return c.fail("admin_disabled")
	}
	if subtle.ConstantTimeCompare([]byte(c.in.AdminKey), []byte(envKey)) != 1 {
		return c.fail("forbidden")
	}
	switch c.msg.Action {
	case "ctAdminStats":
		return c.adminStats()
	case "ctAdminAudit":
		limit := c.in.Limit
		if limit <= 0 {
			limit = 50
		}
		if limit > 200 {
			limit = 200
		}
		entries := []map[string]any{}
		for i := len(c.store.Audit) - 1; i >= 0 && len(entries) < limit; i-- {
			a := c.store.Audit[i]
			entries = append(entries, map[string]any{
				"ts": a.TS, "actor": a.Actor, "action": a.Action, "detail": a.Detail})
		}
		return c.ok(map[string]any{"audit": entries, "rows": entries})
	case "ctAdminGrant":
		return c.adminGrant()
	case "ctAdminDistrict":
		return c.adminDistrict()
	case "ctAdminDistrictUnlock":
		def := ctDistrictByID[c.in.District]
		if def == nil {
			return c.fail("invalid_district")
		}
		ds := ctDistrictStateOf(c.store, def.ID)
		ds.Progress = def.CommunityTarget
		ds.UnlockedAt = c.now.Unix()
		ds.Locked, ds.LockReason = false, ""
		c.adminAudit("district unlock " + def.ID)
		c.public = true
		return c.ok(map[string]any{"district": ctDistrictView(c.store, c.cp, def, c.acc)})
	case "ctAdminConfig":
		return c.adminConfig()
	case "ctAdminStall":
		return c.adminStall(c.in.Op)
	case "ctAdminStallClose":
		return c.adminStall("close")
	case "ctAdminStallReopen", "ctAdminStallOpen":
		return c.adminStall("reopen")
	case "ctAdminStallRemove":
		return c.adminStall("remove")
	case "ctAdminNpc":
		return c.adminNpc()
	case "ctAdminEvent":
		return c.adminEvent(c.in.Op)
	case "ctAdminEventCreate":
		return c.adminEvent("create")
	case "ctAdminEventDelete":
		return c.adminEvent("delete")
	case "ctAdminEventForce":
		return c.adminEventForce()
	case "ctAdminQuest":
		return c.adminQuest(c.in.Op)
	case "ctAdminQuestCreate":
		return c.adminQuest("create")
	case "ctAdminQuestDelete":
		return c.adminQuest("delete")
	case "ctAdminFraud":
		return c.adminFraud()
	case "ctAdminWeatherSet":
		if c.in.Weather == "" {
			c.store.ForcedWeather, c.store.ForcedWeaTo = "", 0
			c.adminAudit("weather cleared")
			c.public = true
			return c.ok(map[string]any{"weather": ctWeatherAt(c.store, c.now)})
		}
		if ctWeatherByID(c.in.Weather) == nil {
			return c.fail("invalid_weather")
		}
		hours := c.in.Days * 24
		if hours <= 0 {
			hours = 24
		}
		c.store.ForcedWeather = c.in.Weather
		c.store.ForcedWeaTo = c.now.Unix() + int64(hours)*3600
		c.adminAudit("weather set " + c.in.Weather)
		c.public = true
		return c.ok(map[string]any{"weather": ctWeatherAt(c.store, c.now)})
	default:
		return c.fail("unknown_action")
	}
}

// adminStats: ctAdminStats + lọc khu/người chơi/giới hạn dòng bán gần
// đây mà city-admin.html gửi (district/days/player/limit). days chỉ
// lọc log bán còn lưu (SalesLogKeep dòng gần nhất).
func (c *ctCtx) adminStats() map[string]any {
	reply := c.stats()
	limit := c.in.Limit
	if limit <= 0 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	since := int64(0)
	if c.in.Days > 0 {
		since = c.now.Unix() - int64(c.in.Days)*86400
	}
	player := c.in.Player
	if player == "" {
		player = c.in.targetName()
	}
	recent := []map[string]any{}
	var filteredRevenue int64
	filteredSales := 0
	for i := len(c.store.SalesLog) - 1; i >= 0; i-- {
		l := c.store.SalesLog[i]
		if since > 0 && l.TS < since {
			continue
		}
		if c.in.District != "" && l.District != c.in.District {
			continue
		}
		if player != "" && !strings.EqualFold(l.OwnerName, player) {
			continue
		}
		filteredSales++
		filteredRevenue += l.Amount
		if len(recent) < limit {
			recent = append(recent, map[string]any{
				"ts": l.TS, "stallId": l.StallID, "ownerName": l.OwnerName,
				"district": l.District, "itemId": l.ItemID, "qty": l.Qty,
				"amount": l.Amount, "customer": l.Customer})
		}
	}
	reply["recentSales"] = recent
	reply["rows"] = recent
	reply["filtered"] = map[string]any{
		"district": c.in.District, "player": player, "days": c.in.Days,
		"sales": filteredSales, "revenue": filteredRevenue,
	}
	reply["adminConfig"] = ctAdminConfigView(c.store)
	reply["fraudActive"] = 0
	for _, f := range c.store.FraudFlags {
		if f.Active {
			reply["fraudActive"] = reply["fraudActive"].(int) + 1
		}
	}
	return reply
}

func (c *ctCtx) adminGrant() map[string]any {
	name := c.in.targetName()
	if name == "" {
		name = c.in.Player
	}
	target, _ := c.h.accountByNameLocked(name)
	if target == nil {
		return c.fail("target_not_found")
	}
	if c.in.Amount != 0 && (c.in.Amount < -100000000 || c.in.Amount > 100000000) {
		return c.fail("invalid_amount")
	}
	if c.in.Qty < 0 || c.in.Qty > 100000 {
		return c.fail("invalid_qty")
	}
	if c.in.ItemID != "" && c.in.Qty > 0 && ctGoodByID[c.in.ItemID] == nil {
		return c.fail("invalid_item")
	}
	if c.in.Amount != 0 {
		target.Cash += c.in.Amount
		if target.Cash < 0 {
			target.Cash = 0
		}
	}
	if c.in.ItemID != "" && c.in.Qty > 0 {
		if target.Inventory == nil {
			target.Inventory = map[string]int{}
		}
		addItem(target, c.in.ItemID, c.in.Qty)
	}
	c.adminAudit(fmt.Sprintf("grant %s cash=%d item=%s qty=%d",
		target.Name, c.in.Amount, c.in.ItemID, c.in.Qty))
	return c.ok(map[string]any{"target": target.Name, "targetCash": target.Cash})
}

// adminDistrict: ctAdminDistrict op=lock|unlock|update|list.
// update nhận name/priceMul/customerDensity/maxPlayers/unlockLevel
// (trống = giữ cũ, ngoài giới hạn an toàn = từ chối, không kẹp lặng).
func (c *ctCtx) adminDistrict() map[string]any {
	op := c.in.Op
	if op == "" || op == "list" || op == "get" {
		rows := make([]map[string]any, 0, len(ctDistrictList))
		for i := range ctDistrictList {
			rows = append(rows, ctDistrictView(c.store, c.cp, &ctDistrictList[i], c.acc))
		}
		if op == "get" && c.in.District != "" {
			def := ctDistrictByID[c.in.District]
			if def == nil {
				return c.fail("invalid_district")
			}
			return c.ok(map[string]any{
				"district": ctDistrictView(c.store, c.cp, def, c.acc), "rows": rows})
		}
		return c.ok(map[string]any{"districts": rows, "rows": rows})
	}
	def := ctDistrictByID[c.in.District]
	if def == nil {
		return c.fail("invalid_district")
	}
	ds := ctDistrictStateOf(c.store, def.ID)
	switch op {
	case "lock":
		ds.Locked = true
		ds.LockReason = ctSanitizeName(c.in.Reason, 120)
		closed := 0
		for _, s := range c.store.Stalls {
			if s.District == def.ID && s.Open {
				s.Open = false
				closed++
			}
		}
		c.adminAudit(fmt.Sprintf("district lock %s closedStalls=%d reason=%s",
			def.ID, closed, ds.LockReason))
		c.public = true
		return c.ok(map[string]any{
			"district": ctDistrictView(c.store, c.cp, def, c.acc),
			"locked":   true, "closedStalls": closed})
	case "unlock", "open":
		ds.Locked, ds.LockReason = false, ""
		c.adminAudit("district admin-unlock " + def.ID)
		c.public = true
		return c.ok(map[string]any{
			"district": ctDistrictView(c.store, c.cp, def, c.acc), "locked": false})
	case "update", "set":
		// Validate toàn bộ trước khi áp (không áp nửa vời).
		name := ""
		if c.in.Name != "" {
			name = ctSanitizeName(c.in.Name, 40)
			if name == "" {
				return c.fail("invalid_name")
			}
		}
		if c.in.PriceMul != nil && !ctInRange(*c.in.PriceMul, ctAdminPriceMulMin, ctAdminPriceMulMax) {
			return c.fail("invalid_price_mul")
		}
		if c.in.CustomerDensity != nil &&
			!ctInRange(*c.in.CustomerDensity, ctAdminDensityMin, ctAdminDensityMax) {
			return c.fail("invalid_density")
		}
		if c.in.MaxPlayers != nil &&
			(*c.in.MaxPlayers < ctAdminMaxDistrictMin || *c.in.MaxPlayers > ctAdminMaxDistrict) {
			return c.fail("invalid_max_players")
		}
		if c.in.UnlockLevel != nil &&
			(*c.in.UnlockLevel < 1 || *c.in.UnlockLevel > ctAdminUnlockLevelMax) {
			return c.fail("invalid_unlock_level")
		}
		if name == "" && c.in.PriceMul == nil && c.in.CustomerDensity == nil &&
			c.in.MaxPlayers == nil && c.in.UnlockLevel == nil {
			return c.fail("no_changes")
		}
		changed := []string{}
		if name != "" {
			ds.NameOverride = name
			changed = append(changed, "name="+name)
		}
		if c.in.PriceMul != nil {
			v := *c.in.PriceMul
			ds.PriceMul = &v
			changed = append(changed, fmt.Sprintf("priceMul=%g", v))
		}
		if c.in.CustomerDensity != nil {
			v := *c.in.CustomerDensity
			ds.CustomerDensity = &v
			changed = append(changed, fmt.Sprintf("customerDensity=%g", v))
		}
		if c.in.MaxPlayers != nil {
			v := *c.in.MaxPlayers
			ds.MaxPlayers = &v
			changed = append(changed, fmt.Sprintf("maxPlayers=%d", v))
		}
		if c.in.UnlockLevel != nil {
			v := *c.in.UnlockLevel
			ds.UnlockLevel = &v
			changed = append(changed, fmt.Sprintf("unlockLevel=%d", v))
		}
		c.adminAudit("district update " + def.ID + " " + strings.Join(changed, " "))
		c.public = true
		return c.ok(map[string]any{"district": ctDistrictView(c.store, c.cp, def, c.acc)})
	default:
		return c.fail("unknown_op")
	}
}

// adminConfig: ctAdminConfig op=get|set|reset. set nhận priceMul/
// customerDensity/npcDensity/maxPlayersPerDistrict/maxPlayersCity/
// marketFeePct/gameHour (+weather ép như ctAdminWeatherSet).
func (c *ctCtx) adminConfig() map[string]any {
	op := c.in.Op
	if op == "" || op == "get" || op == "list" {
		return c.ok(map[string]any{"config": ctAdminConfigView(c.store),
			"adminConfig": ctAdminConfigView(c.store)})
	}
	if op == "reset" || op == "clear" {
		c.store.AdminConfig = ctAdminConfigState{}
		c.adminAudit("config reset")
		c.public = true
		return c.ok(map[string]any{"config": ctAdminConfigView(c.store)})
	}
	if op != "set" && op != "update" {
		return c.fail("unknown_op")
	}
	if c.in.PriceMul != nil && !ctInRange(*c.in.PriceMul, ctAdminPriceMulMin, ctAdminPriceMulMax) {
		return c.fail("invalid_price_mul")
	}
	if c.in.CustomerDensity != nil &&
		!ctInRange(*c.in.CustomerDensity, ctAdminDensityMin, ctAdminDensityMax) {
		return c.fail("invalid_density")
	}
	if c.in.NpcDensity != nil &&
		!ctInRange(*c.in.NpcDensity, ctAdminDensityMin, ctAdminDensityMax) {
		return c.fail("invalid_density")
	}
	if c.in.MaxPlayersPerDistrict != nil &&
		(*c.in.MaxPlayersPerDistrict < ctAdminMaxDistrictMin ||
			*c.in.MaxPlayersPerDistrict > ctAdminMaxDistrict) {
		return c.fail("invalid_max_players")
	}
	if c.in.MaxPlayersCity != nil &&
		(*c.in.MaxPlayersCity < ctAdminMaxCityMin || *c.in.MaxPlayersCity > ctAdminMaxCity) {
		return c.fail("invalid_max_players")
	}
	if c.in.MarketFeePct != nil && !ctInRange(*c.in.MarketFeePct, 0, ctAdminFeeMax) {
		return c.fail("invalid_market_fee")
	}
	if c.in.GameHour != nil && !ctInRange(*c.in.GameHour, 0, 24) {
		return c.fail("invalid_game_hour")
	}
	if c.in.Weather != "" && ctWeatherByID(c.in.Weather) == nil {
		return c.fail("invalid_weather")
	}
	cfg := &c.store.AdminConfig
	changed := []string{}
	setF := func(dst **float64, src *float64, label string) {
		if src != nil {
			v := *src
			*dst = &v
			changed = append(changed, fmt.Sprintf("%s=%g", label, v))
		}
	}
	setI := func(dst **int, src *int, label string) {
		if src != nil {
			v := *src
			*dst = &v
			changed = append(changed, fmt.Sprintf("%s=%d", label, v))
		}
	}
	setF(&cfg.PriceMul, c.in.PriceMul, "priceMul")
	setF(&cfg.CustomerDensity, c.in.CustomerDensity, "customerDensity")
	setF(&cfg.NpcDensity, c.in.NpcDensity, "npcDensity")
	setI(&cfg.MaxPlayersPerDistrict, c.in.MaxPlayersPerDistrict, "maxPlayersPerDistrict")
	setI(&cfg.MaxPlayersCity, c.in.MaxPlayersCity, "maxPlayersCity")
	setF(&cfg.MarketFeePct, c.in.MarketFeePct, "marketFeePct")
	setF(&cfg.GameHour, c.in.GameHour, "gameHour")
	if c.in.Weather != "" {
		hours := c.in.Days * 24
		if hours <= 0 {
			hours = 24
		}
		c.store.ForcedWeather = c.in.Weather
		c.store.ForcedWeaTo = c.now.Unix() + int64(hours)*3600
		changed = append(changed, "weather="+c.in.Weather)
	}
	if len(changed) == 0 {
		return c.fail("no_changes")
	}
	c.adminAudit("config set " + strings.Join(changed, " "))
	c.public = true
	return c.ok(map[string]any{"config": ctAdminConfigView(c.store),
		"weather": ctWeatherAt(c.store, c.now)})
}

// adminFindStall: theo stallId, hoặc tên chủ sạp/tên sạp như ô nhập
// của city-admin.html ("stallId hoặc tên người chơi").
func (c *ctCtx) adminFindStall() *ctStall {
	id := c.in.StallID
	if id == "" {
		id = c.in.targetName()
	}
	if id == "" {
		id = c.in.Player
	}
	if id == "" {
		return nil
	}
	if s := c.store.Stalls[id]; s != nil {
		return s
	}
	var best *ctStall
	for _, s := range c.store.Stalls {
		if strings.EqualFold(s.OwnerName, id) || strings.EqualFold(s.Style.Name, id) {
			if best == nil || s.CreatedAt < best.CreatedAt ||
				(s.CreatedAt == best.CreatedAt && s.ID < best.ID) {
				best = s
			}
		}
	}
	return best
}

// adminStall: ctAdminStall op=inspect|open|close|remove|list +
// ctAdminStallClose/Reopen/Remove. remove hoàn tồn kho về kho chủ sạp.
func (c *ctCtx) adminStall(op string) map[string]any {
	if op == "list" {
		rows := []map[string]any{}
		for _, s := range c.store.Stalls {
			if c.in.District == "" || s.District == c.in.District {
				rows = append(rows, ctStallView(s, c.now))
			}
		}
		sort.Slice(rows, func(i, j int) bool {
			return rows[i]["id"].(string) < rows[j]["id"].(string)
		})
		return c.ok(map[string]any{"stalls": rows, "rows": rows})
	}
	if op == "" {
		op = "inspect"
	}
	s := c.adminFindStall()
	if s == nil {
		return c.fail("stall_not_found")
	}
	reason := ctSanitizeName(c.in.Reason, 120)
	switch op {
	case "inspect", "get":
		return c.ok(map[string]any{"stall": ctStallView(s, c.now)})
	case "close":
		s.Open = false
		s.AdminClosed = true
		c.adminAudit(fmt.Sprintf("stall close %s owner=%s reason=%s", s.ID, s.OwnerName, reason))
		c.public = true
		return c.ok(map[string]any{"stall": ctStallView(s, c.now), "closed": true})
	case "open", "reopen":
		s.AdminClosed = false
		blocked := ""
		switch {
		case ctDistrictLocked(c.store, s.District):
			blocked = "district_admin_locked"
		case ctFraudActive(c.store, s.OwnerKey, s.OwnerName) != nil:
			blocked = "fraud_flagged"
		case !s.Placed:
			blocked = "not_placed"
		case !s.Owned && c.now.Unix() >= s.RentUntil:
			blocked = "rent_expired"
		case s.stockTotal() == 0:
			blocked = "no_stock"
		}
		s.Open = blocked == ""
		c.adminAudit(fmt.Sprintf("stall reopen %s owner=%s opened=%v blocked=%s reason=%s",
			s.ID, s.OwnerName, s.Open, blocked, reason))
		c.public = true
		return c.ok(map[string]any{"stall": ctStallView(s, c.now),
			"opened": s.Open, "openBlockedReason": blocked})
	case "remove", "delete":
		view := ctStallView(s, c.now)
		returned := map[string]int{}
		ownerAcc := c.h.accounts[s.OwnerKey]
		if ownerAcc == nil {
			ownerAcc, _ = c.h.accountByNameLocked(s.OwnerName)
		}
		if ownerAcc != nil {
			if ownerAcc.Inventory == nil {
				ownerAcc.Inventory = map[string]int{}
			}
			for itemID, qty := range s.Stock {
				if qty > 0 {
					addItem(ownerAcc, itemID, qty)
					returned[itemID] = qty
				}
			}
		} else {
			for itemID, qty := range s.Stock {
				returned[itemID] = qty // chủ không còn account: ghi nhận, tồn mất theo sạp
			}
		}
		if owner := c.store.Players[s.OwnerKey]; owner != nil {
			for _, e := range owner.Employees {
				if e.StallID == s.ID {
					e.StallID = ""
				}
			}
		}
		delete(c.store.Stalls, s.ID)
		c.adminAudit(fmt.Sprintf("stall remove %s owner=%s returned=%v reason=%s",
			s.ID, s.OwnerName, returned, reason))
		c.public = true
		return c.ok(map[string]any{"stall": view, "removed": true,
			"removedStallId": s.ID, "returnedStock": returned})
	default:
		return c.fail("unknown_op")
	}
}

// adminNpc: ctAdminNpc op=spawn|update|remove|list (thêm/sửa/gỡ NPC
// kèm hệ số budgetMul/sensitivity/demandMul/weight).
func (c *ctCtx) adminNpc() map[string]any {
	op := c.in.Op
	if op == "" || op == "list" || op == "get" {
		rows := ctCustomNpcViews(c.store, c.in.District)
		return c.ok(map[string]any{"npcs": rows, "rows": rows})
	}
	// Validate hệ số dùng chung cho spawn/update.
	if c.in.BudgetMul != nil && !ctInRange(*c.in.BudgetMul, 0.1, 10) {
		return c.fail("invalid_budget_mul")
	}
	if c.in.Sensitivity != nil && !ctInRange(*c.in.Sensitivity, 0, 1) {
		return c.fail("invalid_sensitivity")
	}
	demandMul := c.in.DemandMul
	if demandMul == nil {
		demandMul = c.in.CustomerMul
	}
	if demandMul != nil && !ctInRange(*demandMul, 0, 2) {
		return c.fail("invalid_demand_mul")
	}
	if c.in.Weight != nil && (*c.in.Weight < 1 || *c.in.Weight > 100) {
		return c.fail("invalid_weight")
	}
	if c.in.District != "" && ctDistrictByID[c.in.District] == nil {
		return c.fail("invalid_district")
	}
	baseKind := strings.TrimSpace(c.in.BaseKind)
	if baseKind == "" {
		baseKind = strings.TrimSpace(c.in.CustomerKind)
	}
	if baseKind != "" && ctNpcByID[baseKind] == nil {
		return c.fail("invalid_customer")
	}
	checkPos := func(district string, x, z float64) bool {
		if !ctFinite(x) || !ctFinite(z) {
			return false
		}
		if def := ctDistrictByID[district]; def != nil {
			return x >= def.MinX && x <= def.MaxX && z >= def.MinZ && z <= def.MaxZ
		}
		return true
	}
	switch op {
	case "spawn", "create", "add":
		if len(c.store.CustomNPCs) >= 200 {
			return c.fail("npc_limit")
		}
		id := c.in.NpcID
		if id == "" {
			id = randID("ct-npc-")
		}
		if !ctValidSlug(id) {
			return c.fail("invalid_npc_id")
		}
		if c.store.CustomNPCs[id] != nil {
			return c.fail("npc_exists")
		}
		kind := strings.ToLower(strings.TrimSpace(c.in.Kind))
		if kind == "" {
			kind = "customer"
		}
		kind = truncateRunes(kind, 32)
		if baseKind == "" {
			if ctNpcByID[kind] != nil {
				baseKind = kind
			} else {
				baseKind = "thuong"
			}
		}
		name := ctSanitizeName(c.in.Name, 40)
		if name == "" {
			name = ctNpcByID[baseKind].Name
		}
		x, z := 0.0, 0.0
		if def := ctDistrictByID[c.in.District]; def != nil {
			x, z = (def.MinX+def.MaxX)/2, (def.MinZ+def.MaxZ)/2
		}
		if c.in.X != nil {
			x = *c.in.X
		}
		if c.in.Z != nil {
			z = *c.in.Z
		}
		if !checkPos(c.in.District, x, z) {
			return c.fail("invalid_position")
		}
		n := &ctCustomNpc{
			ID: id, Name: name, Kind: kind, BaseKind: baseKind,
			District: c.in.District, X: x, Z: z,
			Line:      ctSanitizeName(c.in.Line, 120),
			BudgetMul: 1, DemandMul: 0.2, Weight: 10,
			CreatedAt: c.now.Unix(), UpdatedAt: c.now.Unix(),
		}
		if c.in.BudgetMul != nil {
			n.BudgetMul = *c.in.BudgetMul
		}
		if c.in.Sensitivity != nil {
			v := *c.in.Sensitivity
			n.Sensitivity = &v
		}
		if demandMul != nil {
			n.DemandMul = *demandMul
		}
		if c.in.Weight != nil {
			n.Weight = *c.in.Weight
		}
		c.store.CustomNPCs[id] = n
		c.adminAudit(fmt.Sprintf("npc spawn %s kind=%s base=%s district=%s budgetMul=%g demandMul=%g weight=%d",
			id, kind, baseKind, n.District, n.BudgetMul, n.DemandMul, n.Weight))
		c.public = true
		return c.ok(map[string]any{"npc": ctCustomNpcView(n),
			"npcs": ctCustomNpcViews(c.store, "")})
	case "update", "set":
		n := c.store.CustomNPCs[c.in.NpcID]
		if n == nil {
			return c.fail("npc_not_found")
		}
		district := n.District
		if c.in.District != "" {
			district = c.in.District
		}
		x, z := n.X, n.Z
		if c.in.X != nil {
			x = *c.in.X
		}
		if c.in.Z != nil {
			z = *c.in.Z
		}
		if !checkPos(district, x, z) {
			return c.fail("invalid_position")
		}
		if c.in.Name != "" {
			name := ctSanitizeName(c.in.Name, 40)
			if name == "" {
				return c.fail("invalid_name")
			}
			n.Name = name
		}
		if c.in.Kind != "" {
			n.Kind = truncateRunes(strings.ToLower(strings.TrimSpace(c.in.Kind)), 32)
			if baseKind == "" && ctNpcByID[n.Kind] != nil {
				n.BaseKind = n.Kind
			}
		}
		if baseKind != "" {
			n.BaseKind = baseKind
		}
		n.District, n.X, n.Z = district, x, z
		if c.in.Line != "" {
			n.Line = ctSanitizeName(c.in.Line, 120)
		}
		if c.in.BudgetMul != nil {
			n.BudgetMul = *c.in.BudgetMul
		}
		if c.in.Sensitivity != nil {
			v := *c.in.Sensitivity
			n.Sensitivity = &v
		}
		if demandMul != nil {
			n.DemandMul = *demandMul
		}
		if c.in.Weight != nil {
			n.Weight = *c.in.Weight
		}
		n.UpdatedAt = c.now.Unix()
		c.adminAudit(fmt.Sprintf("npc update %s district=%s budgetMul=%g demandMul=%g weight=%d",
			n.ID, n.District, n.BudgetMul, n.DemandMul, n.Weight))
		c.public = true
		return c.ok(map[string]any{"npc": ctCustomNpcView(n),
			"npcs": ctCustomNpcViews(c.store, "")})
	case "remove", "delete":
		n := c.store.CustomNPCs[c.in.NpcID]
		if n == nil {
			return c.fail("npc_not_found")
		}
		delete(c.store.CustomNPCs, n.ID)
		c.adminAudit("npc remove " + n.ID + " name=" + n.Name)
		c.public = true
		return c.ok(map[string]any{"npc": ctCustomNpcView(n), "removed": true,
			"npcs": ctCustomNpcViews(c.store, "")})
	default:
		return c.fail("unknown_op")
	}
}

// adminEvent: ctAdminEvent op=create|update|delete|list +
// ctAdminEventCreate/Delete. Sự kiện hệ thống không xóa được (dùng
// ctAdminEventForce để ép/tắt).
func (c *ctCtx) adminEvent(op string) map[string]any {
	if op == "" || op == "list" || op == "get" {
		rows := []map[string]any{}
		for _, e := range ctEventList {
			rows = append(rows, map[string]any{
				"id": e.ID, "eventId": e.ID, "name": e.Name, "emoji": e.Emoji,
				"demandMul": e.DemandMul, "customerMul": e.DemandMul,
				"focusCat": e.FocusCat, "focusMul": e.FocusMul, "custom": false})
		}
		custom := []map[string]any{}
		for _, e := range c.store.CustomEvents {
			v := ctCustomEventView(e, c.now)
			custom = append(custom, v)
			rows = append(rows, v)
		}
		sort.Slice(custom, func(i, j int) bool {
			return custom[i]["id"].(string) < custom[j]["id"].(string)
		})
		return c.ok(map[string]any{"events": rows, "customEvents": custom,
			"rows": rows, "event": ctEventView(c.store, c.cp, c.now)})
	}
	customerMul := c.in.CustomerMul
	if customerMul == nil {
		customerMul = c.in.DemandMul
	}
	if customerMul != nil && !ctInRange(*customerMul, ctAdminDensityMin, ctAdminDensityMax) {
		return c.fail("invalid_customer_mul")
	}
	if c.in.PriceMul != nil && !ctInRange(*c.in.PriceMul, ctAdminPriceMulMin, ctAdminPriceMulMax) {
		return c.fail("invalid_price_mul")
	}
	if c.in.District != "" && ctDistrictByID[c.in.District] == nil {
		return c.fail("invalid_district")
	}
	durationMin := 0
	if c.in.DurationMinutes != nil {
		durationMin = *c.in.DurationMinutes
	} else if c.in.Days > 0 {
		durationMin = c.in.Days * 1440
	}
	if durationMin < 0 || durationMin > ctAdminEventMinutesMax {
		return c.fail("invalid_duration")
	}
	switch op {
	case "create", "add":
		id := c.in.EventID
		if !ctValidSlug(id) {
			return c.fail("invalid_event_id")
		}
		if ctEventByID[id] != nil || c.store.CustomEvents[id] != nil {
			return c.fail("event_exists")
		}
		if len(c.store.CustomEvents) >= 100 {
			return c.fail("event_limit")
		}
		name := ctSanitizeName(c.in.Name, 60)
		if name == "" {
			name = id
		}
		if durationMin == 0 {
			durationMin = 1440
		}
		e := &ctCustomEvent{
			ID: id, Name: name, Emoji: truncateRunes(strings.TrimSpace(c.in.Emoji), 8),
			District: c.in.District, CustomerMul: 1.4, PriceMul: 1,
			StartsAt: c.now.Unix(), EndsAt: c.now.Unix() + int64(durationMin)*60,
			CreatedAt: c.now.Unix(), UpdatedAt: c.now.Unix(),
		}
		if customerMul != nil {
			e.CustomerMul = *customerMul
		}
		if c.in.PriceMul != nil {
			e.PriceMul = *c.in.PriceMul
		}
		c.store.CustomEvents[id] = e
		c.adminAudit(fmt.Sprintf("event create %s district=%s customerMul=%g priceMul=%g minutes=%d",
			id, e.District, e.CustomerMul, e.PriceMul, durationMin))
		c.public = true
		return c.ok(map[string]any{"customEvent": ctCustomEventView(e, c.now),
			"event": ctEventView(c.store, c.cp, c.now)})
	case "update", "set":
		e := c.store.CustomEvents[c.in.EventID]
		if e == nil {
			if ctEventByID[c.in.EventID] != nil {
				return c.fail("cannot_update_builtin")
			}
			return c.fail("event_not_found")
		}
		if c.in.Name != "" {
			name := ctSanitizeName(c.in.Name, 60)
			if name == "" {
				return c.fail("invalid_name")
			}
			e.Name = name
		}
		if c.in.District != "" {
			e.District = c.in.District
		}
		if customerMul != nil {
			e.CustomerMul = *customerMul
		}
		if c.in.PriceMul != nil {
			e.PriceMul = *c.in.PriceMul
		}
		if durationMin > 0 {
			if e.StartsAt > c.now.Unix() || e.EndsAt <= c.now.Unix() {
				e.StartsAt = c.now.Unix()
			}
			e.EndsAt = c.now.Unix() + int64(durationMin)*60
		}
		e.UpdatedAt = c.now.Unix()
		c.adminAudit(fmt.Sprintf("event update %s customerMul=%g priceMul=%g endsAt=%d",
			e.ID, e.CustomerMul, e.PriceMul, e.EndsAt))
		c.public = true
		return c.ok(map[string]any{"customEvent": ctCustomEventView(e, c.now),
			"event": ctEventView(c.store, c.cp, c.now)})
	case "delete", "remove":
		e := c.store.CustomEvents[c.in.EventID]
		if e == nil {
			if ctEventByID[c.in.EventID] != nil {
				return c.fail("cannot_delete_builtin")
			}
			return c.fail("event_not_found")
		}
		delete(c.store.CustomEvents, e.ID)
		if c.store.ForcedEvent == e.ID {
			c.store.ForcedEvent, c.store.ForcedEventTo = "", 0
		}
		c.adminAudit("event delete " + e.ID + " name=" + e.Name)
		c.public = true
		return c.ok(map[string]any{"customEvent": ctCustomEventView(e, c.now),
			"deleted": true, "event": ctEventView(c.store, c.cp, c.now)})
	default:
		return c.fail("unknown_op")
	}
}

func (c *ctCtx) adminEventForce() map[string]any {
	if c.in.EventID == "" {
		c.store.ForcedEvent, c.store.ForcedEventTo = "", 0
		c.adminAudit("event force cleared")
		c.public = true
		return c.ok(map[string]any{"event": ctEventView(c.store, c.cp, c.now)})
	}
	hours := c.in.Days * 24
	if c.in.DurationMinutes != nil && *c.in.DurationMinutes > 0 {
		hours = (*c.in.DurationMinutes + 59) / 60
	}
	if hours <= 0 {
		hours = 24
	}
	if hours > ctAdminEventMinutesMax/60 {
		return c.fail("invalid_duration")
	}
	if e := c.store.CustomEvents[c.in.EventID]; e != nil {
		// Ép sự kiện tùy chỉnh: mở lại cửa sổ từ bây giờ.
		e.StartsAt = c.now.Unix()
		e.EndsAt = c.now.Unix() + int64(hours)*3600
		e.UpdatedAt = c.now.Unix()
		c.adminAudit("event force custom " + e.ID)
		c.public = true
		return c.ok(map[string]any{"event": ctEventView(c.store, c.cp, c.now),
			"customEvent": ctCustomEventView(e, c.now)})
	}
	if ctEventByID[c.in.EventID] == nil {
		return c.fail("invalid_event")
	}
	c.store.ForcedEvent = c.in.EventID
	c.store.ForcedEventTo = c.now.Unix() + int64(hours)*3600
	c.adminAudit("event force " + c.in.EventID)
	c.public = true
	return c.ok(map[string]any{"event": ctEventView(c.store, c.cp, c.now)})
}

// adminQuest: ctAdminQuest op=list|create|update|delete +
// ctAdminQuestCreate/Delete. target là số (payload city-admin.html),
// reward trong giới hạn an toàn, metric theo nhiệm vụ hệ thống.
func (c *ctCtx) adminQuest(op string) map[string]any {
	if op == "" || op == "list" || op == "get" {
		rows := []map[string]any{}
		for _, q := range ctQuestList {
			rows = append(rows, map[string]any{
				"id": q.ID, "questId": q.ID, "name": q.Name, "emoji": q.Emoji,
				"metric": q.Metric, "target": q.Target, "reward": q.Reward,
				"custom": false})
		}
		custom := []map[string]any{}
		for _, q := range c.store.CustomQuests {
			v := ctCustomQuestView(q)
			custom = append(custom, v)
			rows = append(rows, v)
		}
		sort.Slice(custom, func(i, j int) bool {
			return custom[i]["id"].(string) < custom[j]["id"].(string)
		})
		return c.ok(map[string]any{"quests": rows, "customQuests": custom, "rows": rows})
	}
	if c.in.District != "" && ctDistrictByID[c.in.District] == nil {
		return c.fail("invalid_district")
	}
	metric := strings.TrimSpace(c.in.Metric)
	if metric != "" && !ctQuestMetrics[metric] {
		return c.fail("invalid_metric")
	}
	target, hasTarget := c.in.targetNum()
	if !hasTarget && c.in.Qty > 0 {
		target, hasTarget = int64(c.in.Qty), true
	}
	if hasTarget && (target < 1 || target > ctAdminQuestTargetMax) {
		return c.fail("invalid_target")
	}
	if c.in.Reward != nil && (*c.in.Reward < 0 || *c.in.Reward > ctAdminQuestRewardMax) {
		return c.fail("invalid_reward")
	}
	switch op {
	case "create", "add":
		id := c.in.QuestID
		if !ctValidSlug(id) {
			return c.fail("invalid_quest_id")
		}
		if ctQuestByID[id] != nil || c.store.CustomQuests[id] != nil {
			return c.fail("quest_exists")
		}
		if len(c.store.CustomQuests) >= 100 {
			return c.fail("quest_limit")
		}
		if !hasTarget {
			return c.fail("invalid_target")
		}
		name := ctSanitizeName(c.in.Name, 60)
		if name == "" {
			name = id
		}
		if metric == "" {
			metric = "soldQty"
		}
		q := &ctCustomQuest{
			ID: id, Name: name, Emoji: truncateRunes(strings.TrimSpace(c.in.Emoji), 8),
			District: c.in.District, Metric: metric, Target: target,
			Desc:      ctSanitizeName(c.in.Desc, 200),
			CreatedAt: c.now.Unix(), UpdatedAt: c.now.Unix(),
		}
		if q.Emoji == "" {
			q.Emoji = "📜"
		}
		if c.in.Reward != nil {
			q.Reward = *c.in.Reward
		}
		c.store.CustomQuests[id] = q
		c.adminAudit(fmt.Sprintf("quest create %s metric=%s target=%d reward=%d district=%s",
			id, metric, target, q.Reward, q.District))
		c.public = true
		return c.ok(map[string]any{"customQuest": ctCustomQuestView(q),
			"quests": ctQuestViews(c.store, c.cp, c.now)})
	case "update", "set":
		q := c.store.CustomQuests[c.in.QuestID]
		if q == nil {
			if ctQuestByID[c.in.QuestID] != nil {
				return c.fail("cannot_update_builtin")
			}
			return c.fail("quest_not_found")
		}
		if c.in.Name != "" {
			name := ctSanitizeName(c.in.Name, 60)
			if name == "" {
				return c.fail("invalid_name")
			}
			q.Name = name
		}
		if c.in.District != "" {
			q.District = c.in.District
		}
		if metric != "" {
			q.Metric = metric
		}
		if hasTarget {
			q.Target = target
		}
		if c.in.Reward != nil {
			q.Reward = *c.in.Reward
		}
		if c.in.Desc != "" {
			q.Desc = ctSanitizeName(c.in.Desc, 200)
		}
		q.UpdatedAt = c.now.Unix()
		c.adminAudit(fmt.Sprintf("quest update %s metric=%s target=%d reward=%d",
			q.ID, q.Metric, q.Target, q.Reward))
		c.public = true
		return c.ok(map[string]any{"customQuest": ctCustomQuestView(q),
			"quests": ctQuestViews(c.store, c.cp, c.now)})
	case "delete", "remove":
		q := c.store.CustomQuests[c.in.QuestID]
		if q == nil {
			if ctQuestByID[c.in.QuestID] != nil {
				return c.fail("cannot_delete_builtin")
			}
			return c.fail("quest_not_found")
		}
		delete(c.store.CustomQuests, q.ID)
		c.adminAudit("quest delete " + q.ID + " name=" + q.Name)
		c.public = true
		return c.ok(map[string]any{"customQuest": ctCustomQuestView(q), "deleted": true,
			"quests": ctQuestViews(c.store, c.cp, c.now)})
	default:
		return c.fail("unknown_op")
	}
}

func ctFraudView(f *ctFraudFlag) map[string]any {
	return map[string]any{
		"player": f.PlayerName, "playerName": f.PlayerName, "playerKey": f.PlayerKey,
		"reason": f.Reason, "active": f.Active, "flaggedBy": f.FlaggedBy,
		"flaggedAt": f.FlaggedAt, "clearedBy": f.ClearedBy, "clearedAt": f.ClearedAt,
	}
}

// adminFraud: ctAdminFraud op=list|flag|clear|penalty. flag/clear theo
// tên người chơi (player/target); penalty trừ tiền thật qua account.
func (c *ctCtx) adminFraud() map[string]any {
	op := c.in.Op
	if op == "" || op == "list" || op == "get" {
		rows := []map[string]any{}
		for _, f := range c.store.FraudFlags {
			rows = append(rows, ctFraudView(f))
		}
		sort.Slice(rows, func(i, j int) bool {
			return rows[i]["flaggedAt"].(int64) > rows[j]["flaggedAt"].(int64)
		})
		return c.ok(map[string]any{"flags": rows, "fraud": rows, "rows": rows})
	}
	name := c.in.Player
	if name == "" {
		name = c.in.targetName()
	}
	if name == "" {
		return c.fail("invalid_player")
	}
	// Khóa bền: account thật > ctPlayer cùng tên > khóa theo tên
	// (gắn cờ trước khi người chơi từng vào City).
	key, canonical := "", name
	if acc, accKey := c.h.accountByNameLocked(name); acc != nil {
		key, canonical = accKey, acc.Name
	} else {
		for k, cp := range c.store.Players {
			if strings.EqualFold(cp.Name, name) {
				key, canonical = k, cp.Name
				break
			}
		}
		if key == "" {
			key = "name:" + strings.ToLower(name)
		}
	}
	reason := ctSanitizeName(c.in.Reason, 200)
	switch op {
	case "flag", "add":
		f := c.store.FraudFlags[key]
		already := f != nil && f.Active
		if f == nil {
			f = &ctFraudFlag{PlayerKey: key}
			c.store.FraudFlags[key] = f
		}
		f.PlayerName, f.Reason, f.Active = canonical, reason, true
		f.FlaggedBy, f.FlaggedAt = c.acc.Name, c.now.Unix()
		f.ClearedBy, f.ClearedAt = "", 0
		c.adminAudit(fmt.Sprintf("fraud flag %s reason=%s", canonical, reason))
		c.public = true
		return c.ok(map[string]any{"flag": ctFraudView(f), "alreadyFlagged": already})
	case "clear", "remove":
		f := c.store.FraudFlags[key]
		if f == nil || !f.Active {
			// Cờ có thể lưu dưới khóa tên nếu gắn trước khi có account.
			if alt := ctFraudActive(c.store, "", name); alt != nil {
				f = alt
			}
		}
		if f == nil || !f.Active {
			return c.fail("fraud_not_found")
		}
		f.Active = false
		f.ClearedBy, f.ClearedAt = c.acc.Name, c.now.Unix()
		c.adminAudit("fraud clear " + f.PlayerName)
		c.public = true
		return c.ok(map[string]any{"flag": ctFraudView(f), "cleared": true})
	case "penalty":
		amount := c.in.Amount
		if amount <= 0 || amount > 100000000 {
			return c.fail("invalid_amount")
		}
		acc, _ := c.h.accountByNameLocked(name)
		if acc == nil {
			return c.fail("target_not_found")
		}
		acc.Cash -= amount
		if acc.Cash < 0 {
			acc.Cash = 0
		}
		c.adminAudit(fmt.Sprintf("fraud penalty %s amount=%d reason=%s",
			acc.Name, amount, reason))
		c.public = true
		return c.ok(map[string]any{"target": acc.Name, "targetCash": acc.Cash,
			"penalty": amount})
	default:
		return c.fail("unknown_op")
	}
}
