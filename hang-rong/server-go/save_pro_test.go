package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func saveTestHub(t *testing.T) (*hub, *player) {
	t.Helper()
	dir := t.TempDir()
	h := newHub(filepath.Join(dir, "data.json"))
	acc := newAccount("Tester", 1)
	acc.Level = 100
	acc.Cash = 5000000000
	acc.ensureSlotsLocked()
	h.accounts["k1"] = acc
	p := &player{id: "p1", name: "Tester", account: acc, accountKey: "k1", hello: true}
	return h, p
}

func callSave(t *testing.T, h *hub, p *player, action string, payload any) map[string]any {
	t.Helper()
	raw, _ := json.Marshal(payload)
	msg := clientMsg{Type: "social", Action: action, Payload: raw}
	var reply map[string]any
	switch {
	case len(action) >= 4 && action[:4] == "save":
		reply, _ = h.saveProLocked(p, msg, time.Now())
	case len(action) >= 3 && action[:3] == "veh":
		reply, _ = h.vehicleLocked(p, msg, time.Now())
	default:
		reply, _ = h.houseLocked(p, msg, time.Now())
	}
	return reply
}

func TestSaveSyncServerWinsAndRevLock(t *testing.T) {
	h, p := saveTestHub(t)
	blob := map[string]any{"name": "Tester", "cash": 999999999999, "level": 200,
		"token": "secret-token", "settings": map[string]any{"controls": "wasd"}}
	res := callSave(t, h, p, "saveSync", map[string]any{"rev": 0, "blob": blob})
	if res["ok"] != true || res["conflict"] != false {
		t.Fatalf("sync: %v", res)
	}
	var stored map[string]any
	if err := json.Unmarshal(p.account.SaveBlob, &stored); err != nil {
		t.Fatal(err)
	}
	if int64(stored["cash"].(float64)) != 5000000000 {
		t.Fatalf("server phải thắng tiền, blob cash=%v", stored["cash"])
	}
	if _, leaked := stored["token"]; leaked {
		t.Fatal("token lọt vào blob save")
	}
	// Tab cũ rev nhỏ hơn -> conflict, không ghi đè.
	res = callSave(t, h, p, "saveSync", map[string]any{"rev": 0, "blob": blob})
	_ = res // rev 0 = chưa biết rev, được phép (lần đầu)
	rev := p.account.SaveRev
	res = callSave(t, h, p, "saveSync", map[string]any{"rev": rev - 1, "blob": blob})
	if res["conflict"] != true {
		t.Fatalf("tab cũ phải conflict: %v", res)
	}
}

func TestSaveSlotsExportImportSigned(t *testing.T) {
	h, p := saveTestHub(t)
	res := callSave(t, h, p, "saveCreate", map[string]any{"name": "Nhân vật 2", "char": 0})
	if res["ok"] != true {
		t.Fatalf("create: %v", res)
	}
	exp := callSave(t, h, p, "saveExport", map[string]any{})
	if exp["ok"] != true || exp["sig"] == "" {
		t.Fatalf("export: %v", exp)
	}
	var data any
	rawData, _ := json.Marshal(exp["data"])
	_ = json.Unmarshal(rawData, &data)
	imp := callSave(t, h, p, "saveImport", map[string]any{"data": data, "sig": exp["sig"]})
	if imp["ok"] != true || imp["signed"] != true {
		t.Fatalf("import signed: %v", imp)
	}
	// Sửa tiền trong file -> mất chữ ký -> bị kẹp về khởi đầu.
	var tampered map[string]any
	_ = json.Unmarshal(rawData, &tampered)
	tampered["slot"].(map[string]any)["cash"] = float64(999999999999)
	imp = callSave(t, h, p, "saveImport", map[string]any{"data": tampered, "sig": exp["sig"]})
	if imp["signed"] != false {
		t.Fatalf("file sửa tiền phải mất chữ ký: %v", imp)
	}
	if slot := imp["slot"].(map[string]any); slot["cash"].(int64) != startingCash {
		t.Fatalf("tiền nhập lậu phải bị kẹp: %v", slot["cash"])
	}
}

func TestVehicleBuyUpgradeDrive(t *testing.T) {
	h, p := saveTestHub(t)
	res := callSave(t, h, p, "vehBuy", map[string]any{"modelId": "phan-khoi-lon"})
	if res["ok"] != true {
		t.Fatalf("buy bigbike: %v", res)
	}
	uid := p.account.ActiveVehicle
	res = callSave(t, h, p, "vehUpgrade", map[string]any{"uid": uid, "part": "engine"})
	if res["ok"] != true {
		t.Fatalf("upgrade: %v", res)
	}
	before := p.account.Cash
	res = callSave(t, h, p, "vehDrive", map[string]any{"distance": 200, "delivery": true})
	if res["ok"] != true || p.account.Cash <= before {
		t.Fatalf("drive delivery phải có thu: %v cash %d->%d", res, before, p.account.Cash)
	}
	// Chưa đủ cấp mua siêu xe ở Lv100 (cần 160).
	res = callSave(t, h, p, "vehBuy", map[string]any{"modelId": "oto-the-thao"})
	if res["ok"] == true {
		t.Fatal("Lv100 không được mua siêu xe Lv160")
	}
}

func TestHouseBuyDecorVisit(t *testing.T) {
	h, p := saveTestHub(t)
	res := callSave(t, h, p, "houBuy", map[string]any{"tier": "nha-pho"})
	if res["ok"] != true {
		t.Fatalf("buy house: %v", res)
	}
	res = callSave(t, h, p, "houDecorPlace", map[string]any{"kind": "tivi", "x": 3, "y": 2})
	if res["ok"] != true || houseScore(p.account.House) == 0 {
		t.Fatalf("decor: %v", res)
	}
	// Người thứ hai thăm nhà.
	acc2 := newAccount("Hàng xóm", 0)
	acc2.ensureSlotsLocked()
	h.accounts["k2"] = acc2
	p2 := &player{id: "p2", name: "Hàng xóm", account: acc2, accountKey: "k2", hello: true}
	res = callSave(t, h, p2, "houVisit", map[string]any{"target": "Tester"})
	if res["ok"] != true {
		t.Fatalf("visit: %v", res)
	}
}

func TestSnapshotBackupRecovery(t *testing.T) {
	dir := t.TempDir()
	dataFile := filepath.Join(dir, "data.json")
	h := newHub(dataFile)
	acc := newAccount("Bền", 1)
	acc.Cash = 123456
	h.accounts["k"] = acc
	h.saveNow()
	h.saveNow() // lần 2 tạo .bak1
	if _, err := os.Stat(dataFile + ".bak1"); err != nil {
		t.Fatalf("thiếu sao lưu xoay vòng: %v", err)
	}
	if err := os.WriteFile(dataFile, []byte("{hỏng"), 0o600); err != nil {
		t.Fatal(err)
	}
	h2 := newHub(dataFile)
	if got := h2.accounts["k"]; got == nil || got.Cash != 123456 {
		t.Fatalf("khôi phục sao lưu thất bại: %+v", got)
	}
}
