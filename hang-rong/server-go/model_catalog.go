package main

// model_catalog.go — Validate model nhân vật/outfit phía server (2026-12-12,
// vòng mở rộng model). Đã tích hợp: hello nhận outfit (sanitize),
// playerJSON/presence truyền outfit, account lưu outfit bền, action
// charSelect validate cấp mở khóa (docs/model-expansion.md).
//
// Danh sách id khớp src/world/model-catalog.ts (CHARACTER_MODELS). Chỉ
// "glb-nam-chinh" là GLB thật; còn lại procedural phía client — server
// chỉ validate id/màu/mũ, không tin client về cấp mở khóa.

import (
	"strconv"
	"strings"
	"time"
)

// characterModelIDs: id -> cấp tối thiểu để chọn (0 = tự do).
var characterModelIDs = map[string]int{
	"glb-nam-chinh": 0, "nu-ban-hang": 0, "nam-ban-hang": 0, "nu-noi-tro": 0,
	"nam-tai-xe": 0, "nu-tai-xe": 0, "bao-ve-nam": 0, "bao-ve-nu": 0,
	"hoc-sinh-nam": 0, "hoc-sinh-nu": 0, "sinh-vien-nam": 0, "sinh-vien-nu": 0,
	"cong-nhan-nam": 0, "cong-nhan-nu": 0, "doanh-nhan-nam": 20,
	"doanh-nhan-nu": 20, "van-phong-nam": 0, "van-phong-nu": 0,
	"shipper": 0, "dau-bep": 0, "nong-dan": 0, "ba-gia": 0, "ong-gia": 0,
	"be-trai": 0, "be-gai": 0, "cong-an": 0, "tho-sua-xe": 0, "y-ta": 0,
	// Thể loại mới 2026-12-13 (khớp CHARACTER_MODELS client).
	"ca-si-duong-pho": 5, "ca-si-nu": 5, "van-dong-vien": 0,
	"van-dong-vien-nu": 0, "vo-su": 10, "thay-giao": 0, "co-giao": 0,
	"bac-si": 15, "tho-dien": 0, "ngu-dan": 0, "tho-may": 0,
	"ban-hoa": 0, "ban-ve-so": 0, "dj": 10, "dau-bep-nu": 0,
	"cu-ba-ao-dai": 0, "em-be-ban-keo": 0,
	// Gangster/giang hồ 2026-12-13, unlockLevel trải 1–200 (khớp client).
	"du-con": 1, "dan-em": 5, "bao-ke-cho-dem": 10, "bao-ke": 15,
	"dan-anh-chi-xam-tro": 25, "nu-giang-ho": 35, "tay-dam": 50,
	"ve-si": 70, "xa-hoi-den-vest": 90, "sat-thu": 120,
	"trum-bang": 160, "ong-trum-gia": 200,
}

var outfitHatIDs = map[string]bool{
	"": true, "none": true, "non-la": true, "mu-luoi": true,
	"mu-bao-hiem": true, "mu-bao-ve": true, "mu-cong-an": true,
	"mu-dau-bep": true, "khan-ran": true, "no-toc": true, "tap-de": true,
	"ao-phan-quang": true, "ca-vat": true, "ba-lo": true, "cap-sach": true,
	"tui-xach": true, "thung-giao-hang": true, "gay-chong": true,
	"kinh": true, "dai-lung-nghe": true,
	"dan-guitar": true, "micro": true, "mu-the-thao": true,
	"bong-the-thao": true, "gang-tay-vo": true, "ao-dai": true,
	"hop-ve-so": true, "gio-hoa": true, "ong-nghe": true,
	"ao-blouse": true, "tai-nghe": true, "day-dien": true,
	"luoi-ca": true, "kim-chi": true, "khay-keo": true,
	// Prop gangster 2026-12-13 (khớp GANGSTER_PROP_KINDS client).
	"kinh-den": true, "xam-tay": true, "day-chuyen-vang": true,
	"vest-den": true, "gay-bong-chay": true, "dao-gam": true,
	"ao-da": true, "khau-trang-den": true,
}

const (
	defaultCharacterModelID = "nu-ban-hang"
	outfitShirtPaletteSize  = 12 // khớp SHIRT_PALETTE client
	outfitHairPaletteSize   = 8  // khớp HAIR_PALETTE client
	maxOutfitCodeLen        = 64
)

// outfitSelection là lựa chọn ngoại hình đã sanitize (lưu account + presence).
type outfitSelection struct {
	ModelID string `json:"modelId"`
	Shirt   int    `json:"shirt"` // chỉ số palette, -1 = màu gốc model
	Hair    int    `json:"hair"`
	Hat     string `json:"hat"`
}

// sanitizeOutfit chuẩn hóa outfit client gửi: model lạ -> mặc định, màu
// ngoài palette -> -1, mũ lạ -> bỏ. Không bao giờ trả lỗi để hello/save
// không vỡ vì client cũ.
func sanitizeOutfit(o outfitSelection) outfitSelection {
	if _, ok := characterModelIDs[o.ModelID]; !ok {
		o.ModelID = defaultCharacterModelID
	}
	if o.Shirt < 0 || o.Shirt >= outfitShirtPaletteSize {
		o.Shirt = -1
	}
	if o.Hair < 0 || o.Hair >= outfitHairPaletteSize {
		o.Hair = -1
	}
	if !outfitHatIDs[o.Hat] {
		o.Hat = ""
	}
	return o
}

// validateCharModelForLevel: model có tồn tại + đủ cấp mở khóa không.
// Dùng khi người chơi đổi nhân vật (action riêng), không dùng cho hello
// (hello chỉ sanitize để không đá người chơi cũ).
func validateCharModelForLevel(modelID string, level int) bool {
	req, ok := characterModelIDs[modelID]
	return ok && level >= req
}

// encodeOutfitCode: mã gọn cho presence "modelId.shirt.hair.hat"
// (khớp encodeOutfit phía client).
func encodeOutfitCode(o outfitSelection) string {
	o = sanitizeOutfit(o)
	return o.ModelID + "." + strconv.Itoa(o.Shirt) + "." +
		strconv.Itoa(o.Hair) + "." + o.Hat
}

// decodeOutfitCode: parse mã presence/save không tin cậy, luôn sanitize.
func decodeOutfitCode(code string) outfitSelection {
	if len(code) > maxOutfitCodeLen {
		return outfitSelection{ModelID: defaultCharacterModelID, Shirt: -1, Hair: -1}
	}
	parts := strings.Split(code, ".")
	o := outfitSelection{Shirt: -1, Hair: -1}
	if len(parts) > 0 {
		o.ModelID = parts[0]
	}
	if len(parts) > 1 {
		if v, err := strconv.Atoi(parts[1]); err == nil {
			o.Shirt = v
		}
	}
	if len(parts) > 2 {
		if v, err := strconv.Atoi(parts[2]); err == nil {
			o.Hair = v
		}
	}
	if len(parts) > 3 {
		o.Hat = parts[3]
	}
	return sanitizeOutfit(o)
}

// outfitFromLegacyChar: char cũ 0/1/2 của client cũ -> outfit mặc định,
// để presence lẫn client cũ/mới vẫn hiện đúng giới tính cơ bản.
func outfitFromLegacyChar(char int) outfitSelection {
	modelID := defaultCharacterModelID
	if char == 1 {
		modelID = "nam-ban-hang"
	}
	return outfitSelection{ModelID: modelID, Shirt: -1, Hair: -1}
}

// legacyCharFromOutfit: outfit -> char cũ cho client chưa cập nhật.
func legacyCharFromOutfit(o outfitSelection) int {
	switch sanitizeOutfit(o).ModelID {
	case "nu-ban-hang", "nu-noi-tro", "nu-tai-xe", "bao-ve-nu", "hoc-sinh-nu",
		"sinh-vien-nu", "cong-nhan-nu", "doanh-nhan-nu", "van-phong-nu",
		"ba-gia", "be-gai", "y-ta",
		"ca-si-nu", "van-dong-vien-nu", "co-giao", "tho-may", "ban-hoa",
		"dau-bep-nu", "cu-ba-ao-dai", "em-be-ban-keo", "nu-giang-ho":
		return 0
	default:
		return 1
	}
}

// charModelLocked: action charSelect {modelId, shirt, hair, hat} — đổi
// nhân vật/trang phục, server validate model tồn tại + cấp mở khóa rồi
// cập nhật account + presence ngay (snapshot kế tiếp người khác thấy đúng).
// charState: đọc outfit hiện tại. Chạy dưới hub.mu như social khác.
func (h *hub) charModelLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	_ = now
	acc := p.account
	switch msg.Action {
	case "charState":
		return okReply(msg.Action, map[string]any{
			"outfit": p.outfit, "level": acc.Level,
		}), nil
	case "charSelect":
		pl := payloadMap(msg)
		o := sanitizeOutfit(outfitSelection{
			ModelID: pStr(pl, "modelId"),
			Shirt:   int(pNum(pl, "shirt")),
			Hair:    int(pNum(pl, "hair")),
			Hat:     pStr(pl, "hat"),
		})
		// Model lạ bị sanitize về mặc định; phân biệt với chọn thật bằng
		// cách kiểm tra id gốc trước khi chấp nhận.
		if _, ok := characterModelIDs[pStr(pl, "modelId")]; !ok {
			return errReply(msg.Action, "model_not_found"), nil
		}
		if !validateCharModelForLevel(o.ModelID, acc.Level) {
			return errReply(msg.Action, "level_required"), nil
		}
		p.outfit = encodeOutfitCode(o)
		p.char = legacyCharFromOutfit(o)
		acc.Outfit = p.outfit
		acc.Char = p.char
		if !acc.ephemeral {
			h.markDirtyLocked()
		}
		return okReply(msg.Action, map[string]any{"outfit": p.outfit}), nil
	}
	return errReply(msg.Action, "unknown_action"), nil
}

// sanitizeVehicleCode: mã presence xe đang lái "modelId.#rrggbb".
// Chỉ nhận xe mua được trong catalog server (11 bậc); lạ/hỏng -> rỗng
// (đi bộ). Không kiểm sở hữu ở đây (presence hiển thị), tiền/xe thật do
// vehBuy/vehDrive validate riêng.
// Xe mới 2026-12-13 (xe-tay-ga-the-thao/mo-to-co/xe-ba-banh-cho-khach/
// xe-tai-nho/xe-khach-16-cho/xe-mui-tran/xe-dia-hinh/xe-dien-mini) là
// traffic-only phía client (purchasable=false) nên CỐ Ý không có ở đây:
// sanitizeVehicleCode sẽ chặn mã presence của chúng như xe buýt/taxi.
var purchasableVehicleIDs = map[string]bool{
	"ganh-hang": true, "xe-dap": true, "cub-cu": true, "dream-cu": true,
	"xe-so": true, "xe-ga": true, "con-tay": true, "phan-khoi-lon": true,
	"oto-nho": true, "oto-sang": true, "oto-the-thao": true,
}

func sanitizeVehicleCode(code string) string {
	if code == "" || len(code) > 40 {
		return ""
	}
	parts := strings.SplitN(code, ".", 2)
	if !purchasableVehicleIDs[parts[0]] {
		return ""
	}
	paint := "#e03131"
	if len(parts) == 2 && len(parts[1]) == 7 && parts[1][0] == '#' {
		ok := true
		for _, c := range parts[1][1:] {
			if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f' || c >= 'A' && c <= 'F') {
				ok = false
			}
		}
		if ok {
			paint = strings.ToLower(parts[1])
		}
	}
	return parts[0] + "." + paint
}
