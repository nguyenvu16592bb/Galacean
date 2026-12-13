package main

import "testing"

func TestSanitizeOutfit(t *testing.T) {
	// Model/màu/mũ hợp lệ giữ nguyên.
	o := sanitizeOutfit(outfitSelection{ModelID: "bao-ve-nam", Shirt: 3, Hair: 2, Hat: "mu-bao-ve"})
	if o.ModelID != "bao-ve-nam" || o.Shirt != 3 || o.Hair != 2 || o.Hat != "mu-bao-ve" {
		t.Fatalf("outfit hợp lệ bị đổi: %+v", o)
	}
	// Model lạ/màu ngoài palette/mũ lạ -> mặc định an toàn.
	o = sanitizeOutfit(outfitSelection{ModelID: "hacker-model", Shirt: 999, Hair: -5, Hat: "<script>"})
	if o.ModelID != defaultCharacterModelID || o.Shirt != -1 || o.Hair != -1 || o.Hat != "" {
		t.Fatalf("outfit lạ không sanitize: %+v", o)
	}
}

func TestValidateCharModelForLevel(t *testing.T) {
	if !validateCharModelForLevel("nu-ban-hang", 1) {
		t.Fatal("model tự do phải chọn được ở Lv1")
	}
	if validateCharModelForLevel("doanh-nhan-nam", 19) {
		t.Fatal("doanh nhân cần Lv20, Lv19 không được chọn")
	}
	if !validateCharModelForLevel("doanh-nhan-nu", 20) {
		t.Fatal("doanh nhân Lv20 phải chọn được")
	}
	if validateCharModelForLevel("khong-ton-tai", 200) {
		t.Fatal("model không tồn tại không được chọn")
	}
}

func TestOutfitCodeRoundTrip(t *testing.T) {
	in := outfitSelection{ModelID: "hoc-sinh-nu", Shirt: 5, Hair: 1, Hat: "no-toc"}
	code := encodeOutfitCode(in)
	if code != "hoc-sinh-nu.5.1.no-toc" {
		t.Fatalf("encode sai: %s", code)
	}
	if out := decodeOutfitCode(code); out != in {
		t.Fatalf("round-trip sai: %+v != %+v", out, in)
	}
	// Mã rác/dài bất thường -> mặc định, không panic.
	if out := decodeOutfitCode(""); out.ModelID != defaultCharacterModelID {
		t.Fatalf("mã rỗng phải về mặc định: %+v", out)
	}
	long := make([]byte, 500)
	for i := range long {
		long[i] = 'a'
	}
	if out := decodeOutfitCode(string(long)); out.ModelID != defaultCharacterModelID {
		t.Fatalf("mã quá dài phải về mặc định: %+v", out)
	}
	if out := decodeOutfitCode("nam-tai-xe.abc.xyz.mu-bao-hiem"); out.Shirt != -1 || out.Hair != -1 || out.Hat != "mu-bao-hiem" {
		t.Fatalf("màu không phải số phải về -1: %+v", out)
	}
}

func TestLegacyCharMapping(t *testing.T) {
	if outfitFromLegacyChar(1).ModelID != "nam-ban-hang" {
		t.Fatal("char=1 phải là nam")
	}
	if outfitFromLegacyChar(0).ModelID != defaultCharacterModelID {
		t.Fatal("char=0 phải là nữ mặc định")
	}
	if legacyCharFromOutfit(outfitSelection{ModelID: "glb-nam-chinh"}) != 1 {
		t.Fatal("GLB nam chính phải map char=1 cho client cũ")
	}
	if legacyCharFromOutfit(outfitSelection{ModelID: "y-ta"}) != 0 {
		t.Fatal("y tá phải map char=0 cho client cũ")
	}
}

func TestGangsterModels(t *testing.T) {
	// 12 gangster 2026-12-13: unlockLevel trải 1–200, khớp client.
	levels := map[string]int{
		"du-con": 1, "dan-em": 5, "bao-ke-cho-dem": 10, "bao-ke": 15,
		"dan-anh-chi-xam-tro": 25, "nu-giang-ho": 35, "tay-dam": 50,
		"ve-si": 70, "xa-hoi-den-vest": 90, "sat-thu": 120,
		"trum-bang": 160, "ong-trum-gia": 200,
	}
	for id, req := range levels {
		if validateCharModelForLevel(id, req-1) {
			t.Fatalf("%s phai can Lv%d", id, req)
		}
		if !validateCharModelForLevel(id, req) {
			t.Fatalf("%s phai chon duoc o Lv%d", id, req)
		}
	}
	// Prop gangster khong bi sanitize xoa; nu giang ho map char=0.
	for _, hat := range []string{"kinh-den", "xam-tay", "day-chuyen-vang",
		"vest-den", "gay-bong-chay", "dao-gam", "ao-da", "khau-trang-den"} {
		o := sanitizeOutfit(outfitSelection{ModelID: "trum-bang", Shirt: -1, Hair: -1, Hat: hat})
		if o.ModelID != "trum-bang" || o.Hat != hat {
			t.Fatalf("prop gangster bi sanitize: %+v", o)
		}
	}
	if legacyCharFromOutfit(outfitSelection{ModelID: "nu-giang-ho"}) != 0 {
		t.Fatal("nu giang ho phai map char=0 cho client cu")
	}
	// Xe moi traffic-only: ma presence phai bi chan nhu xe buyt.
	for _, id := range []string{"xe-tay-ga-the-thao", "mo-to-co",
		"xe-ba-banh-cho-khach", "xe-tai-nho", "xe-khach-16-cho",
		"xe-mui-tran", "xe-dia-hinh", "xe-dien-mini"} {
		if got := sanitizeVehicleCode(id + ".#e03131"); got != "" {
			t.Fatalf("xe traffic-only %s phai bi chan: %q", id, got)
		}
	}
}

func TestSanitizeVehicleCode(t *testing.T) {
	if got := sanitizeVehicleCode("xe-ga.#1971C2"); got != "xe-ga.#1971c2" {
		t.Fatalf("xe ga hop le: %q", got)
	}
	if got := sanitizeVehicleCode("xe-buyt.#1971c2"); got != "" {
		t.Fatalf("xe traffic-only phai bi chan: %q", got)
	}
	if got := sanitizeVehicleCode("xe-ga.javascript"); got != "xe-ga.#e03131" {
		t.Fatalf("mau hong ve mac dinh: %q", got)
	}
	if got := sanitizeVehicleCode(""); got != "" {
		t.Fatalf("rong giu rong: %q", got)
	}
}
