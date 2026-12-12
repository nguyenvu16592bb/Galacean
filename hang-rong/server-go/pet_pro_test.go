package main

// Test Thú cưng 1–200 (pet_pro.go): mua trừ tiền đúng/thiếu tiền/cấp
// bị chặn, tx trùng không trừ 2 lần, starter 1 lần, feed/play/bath/
// train lên cấp + tiến hóa mốc + cooldown, cap 200, skill khóa theo
// cấp/loài, rename sanitize, outfit whitelist, presence code, decay,
// trứng trọng số, đầy slot, catalog/curve, dispatch qua socialLocked.

import (
	"encoding/json"
	mrand "math/rand"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var petT0 = time.Unix(1_800_000_000, 0)

func petTestHub(t *testing.T) *hub {
	t.Helper()
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	h.rng = mrand.New(mrand.NewSource(42)) // trứng quay ổn định
	return h
}

func petPlayer(h *hub, name string, cash int64, level int) *player {
	p := addSocialPlayer(h, "p-"+name, "key-"+name, name, "street", cash)
	p.account.Level = level
	return p
}

func doPet(t *testing.T, h *hub, p *player, action string,
	payload map[string]any, now time.Time) map[string]any {
	t.Helper()
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	reply, _ := h.petLocked(p, clientMsg{Action: action, Payload: raw}, now)
	return reply
}

func petOK(t *testing.T, reply map[string]any, what string) map[string]any {
	t.Helper()
	if ok, _ := reply["ok"].(bool); !ok {
		t.Fatalf("%s phải ok, được %v", what, reply)
	}
	return reply
}

func petErr(t *testing.T, reply map[string]any, reason, what string) {
	t.Helper()
	if ok, _ := reply["ok"].(bool); ok || reply["reason"] != reason {
		t.Fatalf("%s phải lỗi %s, được %v", what, reason, reply)
	}
}

// petFirstID lấy id pet đầu tiên trong reply state.
func petFirstID(t *testing.T, reply map[string]any) string {
	t.Helper()
	pets, _ := reply["pets"].([]map[string]any)
	if len(pets) == 0 {
		t.Fatalf("reply không có pets: %v", reply)
	}
	id, _ := pets[0]["id"].(string)
	return id
}

func TestPetBuyDeductsAndValidates(t *testing.T) {
	h := petTestHub(t)
	p := petPlayer(h, "An", 500000, 1)

	// Mua chó cỏ 50.000: trừ đúng, pet lv1, tự đi theo, presence đúng.
	r := petOK(t, doPet(t, h, p, "petBuy",
		map[string]any{"species": "cho-co", "txId": "b1"}, petT0), "petBuy")
	if p.account.Cash != 450000 || r["cash"] != int64(450000) {
		t.Fatalf("tiền sau mua sai: acc=%d reply=%v", p.account.Cash, r["cash"])
	}
	if len(p.account.Pets) != 1 || p.account.Pets[0].Level != 1 ||
		p.account.ActivePet != p.account.Pets[0].ID {
		t.Fatalf("pet sau mua sai: %+v active=%q", p.account.Pets, p.account.ActivePet)
	}
	if code := petPresenceCode(p.account); code != "cho-co|1|0|none|Chó Cỏ" {
		t.Fatalf("presence sai: %q", code)
	}
	bonus, _ := r["bonuses"].(map[string]any)
	if bonus["atk"] == 0 || bonus["speedMul"] == 1.0 {
		t.Fatalf("bonuses phải >0 khi có pet đi theo: %v", bonus)
	}

	// Thiếu tiền: mèo 60.000 > 40.000 còn lại sau khi... đặt tiền thấp.
	p.account.Cash = 40000
	r = doPet(t, h, p, "petBuy",
		map[string]any{"species": "meo-muop", "txId": "b2"}, petT0)
	petErr(t, r, "insufficient_cash", "mua thiếu tiền")
	if p.account.Cash != 40000 || len(p.account.Pets) != 1 {
		t.Fatalf("thiếu tiền vẫn bị trừ/thêm pet: cash=%d pets=%d",
			p.account.Cash, len(p.account.Pets))
	}

	// Cấp người chơi chưa đủ (rồng cần 80) dù đủ tiền.
	p.account.Cash = 10000000
	r = doPet(t, h, p, "petBuy",
		map[string]any{"species": "rong-con", "txId": "b3"}, petT0)
	petErr(t, r, "level_too_low", "mua loài cấp cao")
	if r["requiredLevel"] != 80 {
		t.Fatalf("requiredLevel sai: %v", r)
	}
	// Loài lạ + thiếu txId.
	petErr(t, doPet(t, h, p, "petBuy",
		map[string]any{"species": "khung-long", "txId": "b4"}, petT0),
		"invalid_species", "loài lạ")
	petErr(t, doPet(t, h, p, "petBuy",
		map[string]any{"species": "cho-co"}, petT0),
		"missing_tx_id", "thiếu txId")
	if p.account.Cash != 10000000 || len(p.account.Pets) != 1 {
		t.Fatal("action lỗi vẫn đổi tiền/pet")
	}
}

func TestPetBuyDuplicateTx(t *testing.T) {
	h := petTestHub(t)
	p := petPlayer(h, "Bình", 500000, 1)
	petOK(t, doPet(t, h, p, "petBuy",
		map[string]any{"species": "chim-se", "txId": "dup-1"}, petT0), "mua lần 1")
	// Gửi lại cùng txId (retry mạng): duplicate, không trừ lần hai.
	r := petOK(t, doPet(t, h, p, "petBuy",
		map[string]any{"species": "chim-se", "txId": "dup-1"}, petT0), "mua trùng tx")
	if r["duplicate"] != true {
		t.Fatalf("phải duplicate:true, được %v", r)
	}
	if p.account.Cash != 460000 || len(p.account.Pets) != 1 {
		t.Fatalf("tx trùng trừ 2 lần: cash=%d pets=%d",
			p.account.Cash, len(p.account.Pets))
	}
	// txId qua msg.TxID (ngoài payload) cũng được.
	h.mu.Lock()
	r2, _ := h.petLocked(p, clientMsg{Action: "petBuy", TxID: "dup-2",
		Payload: json.RawMessage(`{"species":"cho-co"}`)}, petT0)
	h.mu.Unlock()
	petOK(t, r2, "txId ngoài payload")
	if p.account.Cash != 410000 || len(p.account.Pets) != 2 {
		t.Fatalf("mua bằng msg.TxID sai: cash=%d pets=%d",
			p.account.Cash, len(p.account.Pets))
	}
}

func TestPetStarterOnce(t *testing.T) {
	h := petTestHub(t)
	p := petPlayer(h, "Cúc", 12345, 1)
	// Loài ngoài starter bị chặn, không tốn lượt.
	petErr(t, doPet(t, h, p, "petStarter",
		map[string]any{"species": "cao-do"}, petT0),
		"invalid_species", "starter loài hiếm")
	r := petOK(t, doPet(t, h, p, "petStarter",
		map[string]any{"species": "meo-muop"}, petT0), "starter")
	if p.account.Cash != 12345 || len(p.account.Pets) != 1 {
		t.Fatalf("starter phải miễn phí 1 pet: cash=%d pets=%d",
			p.account.Cash, len(p.account.Pets))
	}
	id := petFirstID(t, r)
	petErr(t, doPet(t, h, p, "petStarter",
		map[string]any{"species": "cho-co"}, petT0),
		"starter_claimed", "starter lần 2 khi đang có pet")
	// Thả hết pet cũng không nhận lại (1 lần duy nhất).
	petOK(t, doPet(t, h, p, "petRelease",
		map[string]any{"petId": id}, petT0), "thả starter")
	if len(p.account.Pets) != 0 || p.account.ActivePet != "" {
		t.Fatal("thả pet đi theo phải xóa active")
	}
	petErr(t, doPet(t, h, p, "petStarter",
		map[string]any{"species": "cho-co"}, petT0),
		"starter_claimed", "starter sau khi thả hết")
}

func TestPetCareTrainLevelEvoCooldown(t *testing.T) {
	h := petTestHub(t)
	p := petPlayer(h, "Dũng", 10000000, 30)
	r := petOK(t, doPet(t, h, p, "petStarter",
		map[string]any{"species": "cho-co"}, petT0), "starter")
	id := petFirstID(t, r)

	// Feed: tốn 3000+1*50, hunger tăng, +21 XP.
	p.account.Pets[0].Hunger = 50
	r = petOK(t, doPet(t, h, p, "petFeed",
		map[string]any{"petId": id}, petT0), "feed")
	if r["cost"] != int64(3050) || r["xpGained"] != int64(21) {
		t.Fatalf("feed cost/xp sai: %v", r)
	}
	if p.account.Pets[0].Hunger != 85 || p.account.Pets[0].XP != 21 {
		t.Fatalf("feed không tăng hunger/xp: %+v", p.account.Pets[0])
	}

	// Play/bath: tăng happy/clean, lần 2 ngay bị cooldown, sau 61s ok.
	p.account.Pets[0].Happy, p.account.Pets[0].Clean = 40, 40
	petOK(t, doPet(t, h, p, "petPlay", map[string]any{"petId": id}, petT0), "play")
	petErr(t, doPet(t, h, p, "petPlay", map[string]any{"petId": id}, petT0),
		"cooldown", "play spam")
	petOK(t, doPet(t, h, p, "petBath", map[string]any{"petId": id}, petT0), "bath")
	petErr(t, doPet(t, h, p, "petBath", map[string]any{"petId": id}, petT0),
		"cooldown", "bath spam")
	if p.account.Pets[0].Happy < 70 || p.account.Pets[0].Clean < 75 {
		t.Fatalf("play/bath không tăng chỉ số: %+v", p.account.Pets[0])
	}
	petOK(t, doPet(t, h, p, "petPlay",
		map[string]any{"petId": id}, petT0.Add(61*time.Second)), "play sau cooldown")

	// Tiến hóa mốc 20: đặt lv19 sát ngưỡng, feed -> lv20, evolved.
	pet := &p.account.Pets[0]
	pet.Level, pet.XP = 19, petXPNeed(19)-5
	r = petOK(t, doPet(t, h, p, "petFeed",
		map[string]any{"petId": id}, petT0.Add(2*time.Minute)), "feed lên 20")
	if r["leveledUp"] != true || r["evolved"] != true ||
		p.account.Pets[0].Level != 20 || petEvoStage(20) != 1 {
		t.Fatalf("lên cấp/tiến hóa 20 sai: %v pet=%+v", r, p.account.Pets[0])
	}

	// Train: tốn theo cấp, +XP lớn, cooldown 30s, tx trùng không trừ.
	before := p.account.Cash
	r = petOK(t, doPet(t, h, p, "petTrain",
		map[string]any{"petId": id, "txId": "tr1"}, petT0.Add(3*time.Minute)), "train")
	if r["cost"] != petTrainCost(20) || r["xpGained"] != petTrainXP(20) ||
		p.account.Cash != before-petTrainCost(20) {
		t.Fatalf("train cost/xp sai: %v cash=%d", r, p.account.Cash)
	}
	r = petOK(t, doPet(t, h, p, "petTrain",
		map[string]any{"petId": id, "txId": "tr1"}, petT0.Add(4*time.Minute)),
		"train trùng tx")
	if r["duplicate"] != true || p.account.Cash != before-petTrainCost(20) {
		t.Fatal("train trùng tx trừ tiền 2 lần")
	}
	petErr(t, doPet(t, h, p, "petTrain",
		map[string]any{"petId": id, "txId": "tr2"}, petT0.Add(3*time.Minute+10*time.Second)),
		"cooldown", "train spam")
	// Pet không tồn tại.
	petErr(t, doPet(t, h, p, "petFeed",
		map[string]any{"petId": "pet-khong-co"}, petT0),
		"pet_not_found", "feed pet lạ")
}

func TestPetCap200(t *testing.T) {
	h := petTestHub(t)
	p := petPlayer(h, "Hà", 100000000, 200)
	r := petOK(t, doPet(t, h, p, "petStarter",
		map[string]any{"species": "chim-se"}, petT0), "starter")
	id := petFirstID(t, r)
	p.account.Pets[0].Level = 199
	p.account.Pets[0].XP = petXPNeed(199) - 1
	r = petOK(t, doPet(t, h, p, "petTrain",
		map[string]any{"petId": id, "txId": "cap1"}, petT0), "train lên 200")
	pet := p.account.Pets[0]
	if pet.Level != 200 || pet.XP != 0 || petEvoStage(pet.Level) != 5 ||
		r["evolved"] != true {
		t.Fatalf("cap 200 sai: %+v reply=%v", pet, r)
	}
	// Train ở 200 bị chặn; feed vẫn chăm được nhưng xpGained=0.
	petErr(t, doPet(t, h, p, "petTrain",
		map[string]any{"petId": id, "txId": "cap2"}, petT0.Add(time.Minute)),
		"max_level", "train ở 200")
	r = petOK(t, doPet(t, h, p, "petFeed",
		map[string]any{"petId": id}, petT0.Add(time.Minute)), "feed ở 200")
	if r["xpGained"] != int64(0) || p.account.Pets[0].Level != 200 {
		t.Fatalf("feed ở 200 phải xp=0 giữ cấp: %v", r)
	}
	if petXPNeed(200) != 0 || petXPNeed(1) != 80 {
		t.Fatal("curve đầu/cuối sai")
	}
}

func TestPetSkillLockByLevelAndSpecies(t *testing.T) {
	h := petTestHub(t)
	p := petPlayer(h, "Khoa", 10000000, 1)
	r := petOK(t, doPet(t, h, p, "petStarter",
		map[string]any{"species": "cho-co"}, petT0), "starter")
	id := petFirstID(t, r)

	// Lv9 chưa mở ban-nang (mốc 10).
	p.account.Pets[0].Level = 9
	r = doPet(t, h, p, "petSkill",
		map[string]any{"petId": id, "skill": "ban-nang"}, petT0)
	petErr(t, r, "level_too_low", "skill chưa đủ cấp pet")
	if r["requiredLevel"] != 10 || p.account.Cash != 10000000 {
		t.Fatalf("skill khóa vẫn trừ tiền/required sai: %v", r)
	}
	// Lv10 mở được, trừ đúng 20.000; mở lại không trừ nữa.
	p.account.Pets[0].Level = 10
	petOK(t, doPet(t, h, p, "petSkill",
		map[string]any{"petId": id, "skill": "ban-nang"}, petT0), "mở ban-nang")
	if p.account.Cash != 10000000-20000 ||
		!containsStr(p.account.Pets[0].Skills, "ban-nang") {
		t.Fatalf("mở skill sai: cash=%d skills=%v",
			p.account.Cash, p.account.Pets[0].Skills)
	}
	petErr(t, doPet(t, h, p, "petSkill",
		map[string]any{"petId": id, "skill": "ban-nang"}, petT0),
		"already_unlocked", "mở skill trùng")
	if p.account.Cash != 10000000-20000 {
		t.Fatal("mở skill trùng vẫn trừ tiền")
	}
	// Loài không hợp: chó lv150 không mở huyen-thoai (chỉ rồng/phượng/kỳ lân),
	// nhưng trung-thanh (mọi loài, mốc 150) mở được.
	p.account.Pets[0].Level = 150
	petErr(t, doPet(t, h, p, "petSkill",
		map[string]any{"petId": id, "skill": "huyen-thoai"}, petT0),
		"species_not_allowed", "skill sai loài")
	petOK(t, doPet(t, h, p, "petSkill",
		map[string]any{"petId": id, "skill": "trung-thanh"}, petT0),
		"mở trung-thanh")
	petErr(t, doPet(t, h, p, "petSkill",
		map[string]any{"petId": id, "skill": "bay-luon"}, petT0),
		"invalid_skill", "skill lạ")
}

func TestPetRenameOutfitPresence(t *testing.T) {
	h := petTestHub(t)
	p := petPlayer(h, "Lan", 500000, 1)
	r := petOK(t, doPet(t, h, p, "petStarter",
		map[string]any{"species": "meo-muop"}, petT0), "starter")
	id := petFirstID(t, r)

	// Rename sanitize: bỏ | < > ký tự điều khiển, gộp trắng, cắt 16.
	r = petOK(t, doPet(t, h, p, "petRename",
		map[string]any{"petId": id, "name": "  Miu|<> \x01\x02  Xinh   Đẹp Quá Trời Luôn  "},
		petT0), "rename")
	name := p.account.Pets[0].Name
	if strings.ContainsAny(name, "|<>") || len([]rune(name)) > 16 ||
		!strings.HasPrefix(name, "Miu Xinh") {
		t.Fatalf("rename chưa sanitize: %q", name)
	}
	petErr(t, doPet(t, h, p, "petRename",
		map[string]any{"petId": id, "name": "|||   "}, petT0),
		"invalid_name", "rename rỗng sau sanitize")

	// Outfit whitelist.
	petErr(t, doPet(t, h, p, "petOutfit",
		map[string]any{"petId": id, "outfit": "giap-vang"}, petT0),
		"bad_outfit", "outfit lạ")
	petOK(t, doPet(t, h, p, "petOutfit",
		map[string]any{"petId": id, "outfit": "no"}, petT0), "outfit nơ")
	want := "meo-muop|1|0|no|" + name
	if code := petPresenceCode(p.account); code != want {
		t.Fatalf("presence sai: %q muốn %q", code, want)
	}
	if j := h.playerJSONLocked(p); j.Pet != want {
		t.Fatalf("playerJSON.Pet sai: %q", j.Pet)
	}
	// Cất pet: presence rỗng, bonuses về 0/speedMul 1.
	r = petOK(t, doPet(t, h, p, "petSetActive",
		map[string]any{"petId": ""}, petT0), "cất pet")
	if petPresenceCode(p.account) != "" || r["presence"] != "" {
		t.Fatal("cất pet presence phải rỗng")
	}
	bonus, _ := r["bonuses"].(map[string]any)
	if bonus["atk"] != 0 || bonus["speedMul"] != 1.0 {
		t.Fatalf("không pet đi theo bonus phải 0: %v", bonus)
	}
	petErr(t, doPet(t, h, p, "petSetActive",
		map[string]any{"petId": "pet-la"}, petT0),
		"pet_not_found", "setActive pet lạ")
}

func TestPetDecayAndHungryBonus(t *testing.T) {
	h := petTestHub(t)
	p := petPlayer(h, "Minh", 500000, 1)
	petOK(t, doPet(t, h, p, "petStarter",
		map[string]any{"species": "cho-co"}, petT0), "starter")
	pet := &p.account.Pets[0]
	pet.Hunger, pet.Happy, pet.Clean = 90, 90, 90
	pet.LastCareAt = petT0.Unix()
	fullAtk := petBonusesOf(pet).Atk

	// 10 giờ sau: hunger 90-40=50, happy 90-30=60, clean 90-25=65.
	r := petOK(t, doPet(t, h, p, "petState", nil,
		petT0.Add(10*time.Hour)), "petState decay")
	pets, _ := r["pets"].([]map[string]any)
	if pets[0]["hunger"] != 50.0 || pets[0]["happy"] != 60.0 ||
		pets[0]["clean"] != 65.0 {
		t.Fatalf("decay 10h sai: %v", pets[0])
	}
	// Đói hơn -> bonus thấp hơn lúc no.
	hungryAtk := petBonusesOf(&p.account.Pets[0]).Atk
	if hungryAtk >= fullAtk {
		t.Fatalf("pet đói bonus phải giảm: no=%d đói=%d", fullAtk, hungryAtk)
	}
	// Decay rất lâu: kẹp 0, không âm.
	r = petOK(t, doPet(t, h, p, "petState", nil,
		petT0.Add(24*365*time.Hour)), "petState decay dài")
	pets, _ = r["pets"].([]map[string]any)
	if pets[0]["hunger"] != 0.0 || pets[0]["happy"] != 0.0 ||
		pets[0]["clean"] != 0.0 {
		t.Fatalf("decay phải kẹp 0: %v", pets[0])
	}
}

func TestPetEggAndSlotsFull(t *testing.T) {
	h := petTestHub(t)
	p := petPlayer(h, "Nga", 10000000, 1) // cấp 1 vẫn ấp trứng được
	r := petOK(t, doPet(t, h, p, "petEgg",
		map[string]any{"egg": "trung-huyen-thoai", "txId": "e1"}, petT0), "ấp trứng")
	if p.account.Cash != 10000000-2500000 || len(p.account.Pets) != 1 {
		t.Fatalf("trứng trừ tiền sai: cash=%d pets=%d",
			p.account.Cash, len(p.account.Pets))
	}
	hatched, _ := r["hatched"].(string)
	if _, ok := petEggByID["trung-huyen-thoai"].Weights[hatched]; !ok {
		t.Fatalf("loài nở %q không nằm trong bảng trọng số", hatched)
	}
	// Trùng tx trứng: không trừ/nở lần hai.
	r = petOK(t, doPet(t, h, p, "petEgg",
		map[string]any{"egg": "trung-huyen-thoai", "txId": "e1"}, petT0),
		"trứng trùng tx")
	if r["duplicate"] != true || len(p.account.Pets) != 1 ||
		p.account.Cash != 10000000-2500000 {
		t.Fatal("trứng trùng tx vẫn trừ/nở")
	}
	petErr(t, doPet(t, h, p, "petEgg",
		map[string]any{"egg": "trung-vang", "txId": "e2"}, petT0),
		"invalid_egg", "trứng lạ")

	// Đầy 6 slot: mua/ấp đều bị chặn, không trừ tiền.
	for len(p.account.Pets) < petMaxSlots {
		p.account.Pets = append(p.account.Pets, petNew("cho-co", petT0))
	}
	before := p.account.Cash
	petErr(t, doPet(t, h, p, "petBuy",
		map[string]any{"species": "cho-co", "txId": "full1"}, petT0),
		"pet_slots_full", "mua khi đầy slot")
	petErr(t, doPet(t, h, p, "petEgg",
		map[string]any{"egg": "trung-thuong", "txId": "full2"}, petT0),
		"pet_slots_full", "ấp khi đầy slot")
	if p.account.Cash != before {
		t.Fatal("đầy slot vẫn trừ tiền")
	}
}

func TestPetCatalogCurveAndDispatch(t *testing.T) {
	h := petTestHub(t)
	p := petPlayer(h, "Phúc", 500000, 1)
	r := petOK(t, doPet(t, h, p, "petCatalog", nil, petT0), "catalog")
	catalog, _ := r["catalog"].(map[string]any)
	species, _ := catalog["species"].([]map[string]any)
	wantIDs := []string{"cho-co", "meo-muop", "chim-se", "tho-trang",
		"rua-nuoc", "cao-do", "gau-truc", "khi-con", "heo-dat",
		"rong-con", "phuong-hoang", "ky-lan"}
	if len(species) != len(wantIDs) {
		t.Fatalf("catalog phải 12 loài, được %d", len(species))
	}
	for i, id := range wantIDs {
		if species[i]["id"] != id {
			t.Fatalf("loài %d sai: %v muốn %s", i, species[i]["id"], id)
		}
	}
	eggs, _ := catalog["eggs"].([]map[string]any)
	if len(eggs) != 3 {
		t.Fatalf("catalog phải 3 trứng: %v", eggs)
	}
	for _, egg := range eggs {
		total := 0
		for _, w := range egg["weights"].([]map[string]any) {
			total += w["weight"].(int)
		}
		if total != 100 {
			t.Fatalf("trọng số trứng %v tổng %d != 100", egg["id"], total)
		}
	}
	curve, _ := catalog["curve"].(map[string]any)
	xpNeed, _ := curve["xpNeed"].([]int64)
	if len(xpNeed) != 199 {
		t.Fatalf("curve xpNeed phải 199 mốc, được %d", len(xpNeed))
	}
	for i := 1; i < len(xpNeed); i++ {
		if xpNeed[i] <= xpNeed[i-1] {
			t.Fatalf("curve không tăng dần tại %d: %d <= %d", i, xpNeed[i], xpNeed[i-1])
		}
	}
	// Evo mốc đúng spec.
	for level, stage := range map[int]int{1: 0, 19: 0, 20: 1, 49: 1,
		50: 2, 99: 2, 100: 3, 149: 3, 150: 4, 199: 4, 200: 5} {
		if petEvoStage(level) != stage {
			t.Fatalf("evo lv%d = %d, muốn %d", level, petEvoStage(level), stage)
		}
	}
	// Dispatch qua socialLocked + readOnly/savePush nối đúng.
	if !readOnlyActions["petCatalog"] || !readOnlyActions["petState"] ||
		!savePushActions("petBuy") || savePushActions("petState") == false {
		t.Fatal("readOnly/savePush pet nối sai")
	}
	h.mu.Lock()
	reply, _ := h.socialLocked(p, clientMsg{Action: "petState"}, petT0)
	h.mu.Unlock()
	petOK(t, reply, "dispatch petState qua socialLocked")
	if reply["rev"] != nil {
		t.Fatal("petState readOnly không được gắn rev như action ghi")
	}
	// Action pet lạ.
	petErr(t, doPet(t, h, p, "petBay", nil, petT0),
		"unknown_action", "action pet lạ")
}
