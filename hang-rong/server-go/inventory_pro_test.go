package main

// Test Inventory/Hòm đồ + Info + Trang bị (inventory_pro.go): catalog,
// mua/mặc/tháo/nâng cấp/cường hóa/khảm/sửa/bán/khóa/chuyển kho/tách-gộp,
// đồng bộ account.Inventory/Cash, idempotency txId, set bonus, presence,
// sức chứa, dùng tiêu hao, lưu bền file riêng.

import (
	"encoding/json"
	"path/filepath"
	"testing"
	"time"
)

func invTestHub(t *testing.T) *hub {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("INVENTORY_DATA_FILE", filepath.Join(dir, "inventory.json"))
	t.Setenv("STREET_DATA_FILE", filepath.Join(dir, "street.json"))
	t.Setenv("NEIGHBOR_DATA_FILE", filepath.Join(dir, "neighbor.json"))
	t.Setenv("SHOPPRO_DATA_FILE", filepath.Join(dir, "shoppro.json"))
	t.Setenv("INTERACTION_DATA_FILE", filepath.Join(dir, "interaction.json"))
	reset := func() {
		invResetForTest()
		stResetForTest()
		nbMu.Lock()
		nbData = nil
		nbMu.Unlock()
		shpMu.Lock()
		shpData = nil
		shpMu.Unlock()
		ixMu.Lock()
		ixData = nil
		ixMu.Unlock()
	}
	reset()
	t.Cleanup(reset)
	return newHub(filepath.Join(dir, "data.json"))
}

func doInv(t *testing.T, h *hub, p *player, action string,
	payload map[string]any) (map[string]any, []outMsg) {
	t.Helper()
	msg := clientMsg{Action: action}
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		msg.Payload = raw
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.inventoryLocked(p, msg, time.Now())
}

func invStateOf(t *testing.T, reply map[string]any) map[string]any {
	t.Helper()
	st, ok := reply["state"].(map[string]any)
	if !ok {
		t.Fatalf("reply thiếu state: %v", reply)
	}
	return st
}

func invBagInstances(reply map[string]any) []map[string]any {
	st := reply["state"].(map[string]any)
	bag := st["containers"].(map[string]any)["bag"].(map[string]any)
	return bag["instances"].([]map[string]any)
}

func TestInvCatalogComplete(t *testing.T) {
	if len(invCatalog) < 240 {
		t.Fatalf("catalog phải ≥240 món, được %d", len(invCatalog))
	}
	cats := map[string]int{}
	slots := map[string]int{}
	sets := map[string]int{}
	for _, d := range invCatalog {
		cats[d.Cat]++
		slots[d.Slot]++
		if d.Set != "" {
			sets[d.Set]++
		}
		if d.Name == "" || d.Desc == "" || d.Emoji == "" || d.Color == "" ||
			d.Rarity < 0 || d.Rarity > 5 || d.LevelReq < 1 || d.LevelReq > 200 {
			t.Fatalf("món %s thiếu trường: %+v", d.ID, d)
		}
		if d.Cat != "vehicle" && d.Price <= 0 {
			t.Fatalf("món %s giá phải >0", d.ID)
		}
	}
	for _, cat := range []string{"goods", "equip", "outfit", "gift",
		"furniture", "vehicle", "consumable", "material", "special"} {
		if cats[cat] == 0 {
			t.Fatalf("thiếu nhóm %s", cat)
		}
	}
	if cats["goods"] != 26 {
		t.Fatalf("hàng hóa phải đúng 26 món cũ, được %d", cats["goods"])
	}
	for _, slot := range []string{"hat", "shirt", "pants", "shoes",
		"gloves", "weapon", "accessory", "vehicle"} {
		if slots[slot] == 0 {
			t.Fatalf("thiếu ô trang bị %s", slot)
		}
	}
	if len(sets) != 10 {
		t.Fatalf("phải 10 set, được %d", len(sets))
	}
	for id, n := range sets {
		if n != 7 {
			t.Fatalf("set %s phải 7 món, được %d", id, n)
		}
	}
	// Giá hàng hóa khớp catalog cũ (main.go).
	for id, c := range catalog {
		d := invByID[id]
		if d == nil || d.Price != c.buy {
			t.Fatalf("giá nhập %s lệch catalog cũ: %+v vs %d", id, d, c.buy)
		}
	}
}

func TestInvBuyEquipUpgradeEnhanceSocketRepairSell(t *testing.T) {
	h := invTestHub(t)
	p := addSocialPlayer(h, "inv-an", "k1", "An", "street", 500000000)
	p.account.Level = 100
	other := addSocialPlayer(h, "inv-binh", "k2", "Bình", "street", 100000)

	// Mua vũ khí set võ lâm (cấp 100) + đá khảm + đá cường hóa/nâng cấp.
	reply, _ := doInv(t, h, p, "invBuy", map[string]any{"itemId": "set-vo-lam-weapon", "txId": "b1"})
	mustOK(t, reply, "invBuy weapon")
	cashAfterBuy := p.account.Cash
	// Idempotency: mua lại cùng txId không trừ tiền lần 2.
	reply, _ = doInv(t, h, p, "invBuy", map[string]any{"itemId": "set-vo-lam-weapon", "txId": "b1"})
	if reply["duplicate"] != true || p.account.Cash != cashAfterBuy {
		t.Fatalf("txId trùng phải duplicate, không trừ tiền: %v cash=%d", reply, p.account.Cash)
	}
	insts := invBagInstances(reply)
	if len(insts) != 1 {
		t.Fatalf("phải có 1 instance trong túi: %v", insts)
	}
	uid := insts[0]["uid"].(string)
	atkBefore := insts[0]["stats"].(invStats).ATK

	// Mặc -> chỉ số tổng tăng, presence push cho người khác, outfit cập nhật.
	reply, pushes := doInv(t, h, p, "invEquip", map[string]any{"uid": uid})
	mustOK(t, reply, "invEquip")
	if reply["power"].(int) <= 0 {
		t.Fatalf("mặc xong lực chiến phải >0: %v", reply)
	}
	foundPresence := false
	for _, ev := range pushEvents(pushes) {
		if ev["event"] == "invPresence" {
			foundPresence = true
		}
	}
	if !foundPresence {
		t.Fatal("mặc trang bị phải push invPresence cho người khác")
	}
	_ = other

	// Nâng cấp bậc + cường hóa (cấp thấp tỉ lệ 100%) -> ATK tăng thật.
	reply, _ = doInv(t, h, p, "invBuy", map[string]any{"itemId": "mat-da-cuong-hoa", "qty": 10})
	mustOK(t, reply, "buy enhance stone")
	reply, _ = doInv(t, h, p, "invUpgrade", map[string]any{"uid": uid})
	mustOK(t, reply, "invUpgrade")
	reply, _ = doInv(t, h, p, "invEnhance", map[string]any{"uid": uid})
	mustOK(t, reply, "invEnhance")
	if reply["success"] != true {
		t.Fatalf("cường hóa +0 phải thành công 100%%: %v", reply)
	}
	atkAfter := reply["instance"].(map[string]any)["stats"].(invStats).ATK
	if atkAfter <= atkBefore {
		t.Fatalf("nâng/cường hóa phải tăng ATK: %v -> %v", atkBefore, atkAfter)
	}
	// Đá cường hóa đã bị trừ khỏi account.Inventory (đồng bộ túi).
	if p.account.Inventory["mat-da-cuong-hoa"] != 9 {
		t.Fatalf("đá cường hóa phải còn 9: %v", p.account.Inventory)
	}

	// Khảm đá đỏ cấp 1 vào ô 0 (set rarity 3 -> 2 ô), tháo đá trả lại túi.
	reply, _ = doInv(t, h, p, "invBuy", map[string]any{"itemId": "gem-da-do-1", "qty": 1})
	mustOK(t, reply, "buy gem")
	reply, _ = doInv(t, h, p, "invSocket", map[string]any{
		"uid": uid, "itemId": "gem-da-do-1", "socketIdx": 0})
	mustOK(t, reply, "invSocket")
	if p.account.Inventory["gem-da-do-1"] != 0 {
		t.Fatalf("khảm xong đá phải rời túi: %v", p.account.Inventory)
	}
	reply, _ = doInv(t, h, p, "invUnsocket", map[string]any{"uid": uid, "socketIdx": 0})
	mustOK(t, reply, "invUnsocket")
	if p.account.Inventory["gem-da-do-1"] != 1 {
		t.Fatalf("tháo đá phải trả về túi: %v", p.account.Inventory)
	}

	// Độ bền: combat wear -> sửa tốn tiền, đầy lại.
	h.mu.Lock()
	h.invWearLocked(p.account, 50)
	h.mu.Unlock()
	reply, _ = doInv(t, h, p, "invRepair", map[string]any{"uid": uid})
	mustOK(t, reply, "invRepair")
	if reply["instance"].(map[string]any)["durability"].(int) !=
		reply["instance"].(map[string]any)["maxDurability"].(int) {
		t.Fatalf("sửa xong độ bền phải đầy: %v", reply["instance"])
	}

	// Đang mặc không bán được; tháo + khóa không bán được; mở khóa bán được.
	reply, _ = doInv(t, h, p, "invSell", map[string]any{"uid": uid})
	if reply["ok"] != false {
		t.Fatal("đang mặc không được bán")
	}
	reply, _ = doInv(t, h, p, "invUnequip", map[string]any{"slot": "weapon"})
	mustOK(t, reply, "invUnequip")
	reply, _ = doInv(t, h, p, "invLock", map[string]any{"uid": uid, "locked": true})
	mustOK(t, reply, "invLock")
	reply, _ = doInv(t, h, p, "invSell", map[string]any{"uid": uid})
	if reply["ok"] != false || reply["reason"] != "item_locked" {
		t.Fatalf("đồ khóa không được bán: %v", reply)
	}
	reply, _ = doInv(t, h, p, "invLock", map[string]any{"uid": uid, "locked": false})
	mustOK(t, reply, "invUnlock")
	cashBeforeSell := p.account.Cash
	reply, _ = doInv(t, h, p, "invSell", map[string]any{"uid": uid, "txId": "s1"})
	mustOK(t, reply, "invSell")
	if p.account.Cash <= cashBeforeSell {
		t.Fatal("bán xong tiền phải tăng")
	}
}

func TestInvContainersSplitMergeLockMoveUseExpand(t *testing.T) {
	h := invTestHub(t)
	p := addSocialPlayer(h, "inv-cuong", "k1", "Cường", "street", 100000000)
	p.account.Level = 50
	p.account.House = &houseState{Tier: "nha-cap-4"}

	// Túi đồng bộ account.Inventory sẵn có (tra-da 20 từ newAccount).
	reply, _ := doInv(t, h, p, "invState", nil)
	mustOK(t, reply, "invState")
	if p.account.Inventory["tra-da"] != 20 {
		t.Fatalf("đối soát không được làm mất hàng cũ: %v", p.account.Inventory)
	}
	// Chuyển 5 trà đá túi -> hòm nhà: Inventory giảm, hòm tăng.
	reply, _ = doInv(t, h, p, "invMove", map[string]any{
		"itemId": "tra-da", "qty": 5, "from": "bag", "to": "home"})
	mustOK(t, reply, "invMove home")
	if p.account.Inventory["tra-da"] != 15 {
		t.Fatalf("chuyển hòm xong túi phải còn 15: %v", p.account.Inventory)
	}
	// Chuyển tiếp hòm -> kho gian, rồi gian -> túi (liên thông 3 kho).
	reply, _ = doInv(t, h, p, "invMove", map[string]any{
		"itemId": "tra-da", "qty": 5, "from": "home", "to": "stall"})
	mustOK(t, reply, "invMove stall")
	reply, _ = doInv(t, h, p, "invMove", map[string]any{
		"itemId": "tra-da", "qty": 5, "from": "stall", "to": "bag"})
	mustOK(t, reply, "invMove back")
	if p.account.Inventory["tra-da"] != 20 {
		t.Fatalf("chuyển vòng 3 kho phải về 20: %v", p.account.Inventory)
	}
	// Khóa stack trà đá: không chuyển/bán/tặng được.
	reply, _ = doInv(t, h, p, "invLock", map[string]any{
		"itemId": "tra-da", "locked": true, "loc": "bag"})
	mustOK(t, reply, "lock stack")
	reply, _ = doInv(t, h, p, "invMove", map[string]any{
		"itemId": "tra-da", "qty": 1, "from": "bag", "to": "home"})
	if reply["ok"] != false {
		t.Fatal("stack khóa không được chuyển kho")
	}
	reply, _ = doInv(t, h, p, "invCheckTransferable", map[string]any{
		"itemId": "tra-da", "qty": 1})
	if reply["transferable"] != false {
		t.Fatalf("stack khóa không transferable: %v", reply)
	}
	reply, _ = doInv(t, h, p, "invLock", map[string]any{
		"itemId": "tra-da", "locked": false, "loc": "bag"})
	mustOK(t, reply, "unlock stack")

	// Tách chồng rồi gộp lại: tổng không đổi.
	st := invStateOf(t, reply)
	bag := st["containers"].(map[string]any)["bag"].(map[string]any)
	var stackID string
	for _, s := range bag["stacks"].([]map[string]any) {
		if s["itemId"] == "tra-da" {
			stackID = s["stackId"].(string)
		}
	}
	reply, _ = doInv(t, h, p, "invSplit", map[string]any{
		"stackId": stackID, "qty": 7, "loc": "bag"})
	mustOK(t, reply, "invSplit")
	if p.account.Inventory["tra-da"] != 20 {
		t.Fatalf("tách chồng tổng phải giữ 20: %v", p.account.Inventory)
	}
	reply, _ = doInv(t, h, p, "invMerge", map[string]any{"itemId": "tra-da", "loc": "bag"})
	mustOK(t, reply, "invMerge")
	st = invStateOf(t, reply)
	bag = st["containers"].(map[string]any)["bag"].(map[string]any)
	count := 0
	for _, s := range bag["stacks"].([]map[string]any) {
		if s["itemId"] == "tra-da" {
			count++
			if s["qty"].(int) != 20 {
				t.Fatalf("gộp xong stack phải 20: %v", s)
			}
		}
	}
	if count != 1 {
		t.Fatalf("gộp xong phải 1 stack trà đá, được %d", count)
	}

	// Dùng tiêu hao buff + EXP; mở rộng túi tốn tiền tăng sức chứa.
	reply, _ = doInv(t, h, p, "invBuy", map[string]any{"itemId": "use-keo-sam", "qty": 1})
	mustOK(t, reply, "buy consumable")
	reply, _ = doInv(t, h, p, "invUse", map[string]any{"itemId": "use-keo-sam"})
	mustOK(t, reply, "invUse buff")
	if reply["effect"] != "buff:atk:10:900" {
		t.Fatalf("effect buff sai: %v", reply)
	}
	capBefore := invStateOf(t, reply)["capacity"].(map[string]any)["bagSlots"].(int)
	reply, _ = doInv(t, h, p, "invExpand", nil)
	mustOK(t, reply, "invExpand")
	capAfter := invStateOf(t, reply)["capacity"].(map[string]any)["bagSlots"].(int)
	if capAfter != capBefore+10 {
		t.Fatalf("mở rộng túi phải +10 ô: %d -> %d", capBefore, capAfter)
	}
}

func TestInvSetBonusInfoPresenceGift(t *testing.T) {
	h := invTestHub(t)
	p := addSocialPlayer(h, "inv-dung", "k1", "Dung", "street", 1000000000)
	p.account.Level = 60
	q := addSocialPlayer(h, "inv-em", "k2", "Em", "street", 100000)
	q.account.Level = 60
	p.account.Friends = []string{"Em"}

	// Mua + mặc 6 món set Võ Sĩ (cấp 60) -> set bonus 6 món kích hoạt.
	for _, slot := range []string{"hat", "shirt", "pants", "shoes", "gloves", "weapon"} {
		reply, _ := doInv(t, h, p, "invBuy", map[string]any{"itemId": "set-vo-si-" + slot})
		mustOK(t, reply, "buy set "+slot)
		insts := invBagInstances(reply)
		var uid string
		for _, inst := range insts {
			if inst["itemId"] == "set-vo-si-"+slot {
				uid = inst["uid"].(string)
			}
		}
		reply, _ = doInv(t, h, p, "invEquip", map[string]any{"uid": uid})
		mustOK(t, reply, "equip set "+slot)
	}
	reply, _ := doInv(t, h, p, "invInfo", nil)
	mustOK(t, reply, "invInfo")
	info := reply["info"].(map[string]any)
	if info["power"].(int) <= 0 || info["level"].(int) != 60 {
		t.Fatalf("info sai: power=%v level=%v", info["power"], info["level"])
	}
	sets := info["setBonus"].([]map[string]any)
	if len(sets) != 1 || sets[0]["pieces"].(int) != 6 {
		t.Fatalf("set bonus phải 6 món: %v", sets)
	}
	if len(info["achievements"].([]map[string]any)) < 15 {
		t.Fatal("info phải có danh sách thành tích")
	}
	if info["titleId"] == "" || info["aura"] == nil {
		t.Fatal("info phải có danh hiệu + hào quang")
	}
	// Chỉ số combat (điểm nối street/PvP/boss) gồm trang bị.
	h.mu.Lock()
	stats, power := h.invCombatStatsLocked(p.account, time.Now())
	h.mu.Unlock()
	base := levelRowOf(60)
	if stats.ATK <= float64(base.ATK) || power != info["power"].(int) {
		t.Fatalf("combat stats phải cộng trang bị: atk=%v base=%d power=%d info=%v",
			stats.ATK, base.ATK, power, info["power"])
	}
	// Presence người khác xem được trang bị đang mặc.
	reply, _ = doInv(t, h, q, "invPresence", map[string]any{"target": "Dung"})
	mustOK(t, reply, "invPresence")
	pres := reply["presence"].(map[string]any)
	if len(pres["equipped"].(map[string]any)) != 6 {
		t.Fatalf("presence phải thấy 6 món đang mặc: %v", pres)
	}
	// Tặng quà từ ô đồ qua ixGift thật: mua hoa, tặng Em, kho 2 bên khớp.
	reply, _ = doInv(t, h, p, "invBuy", map[string]any{"itemId": "gift-hoa-hong", "qty": 2})
	mustOK(t, reply, "buy gift")
	reply, _ = doInv(t, h, p, "invGift", map[string]any{
		"target": "Em", "itemId": "gift-hoa-hong", "qty": 1, "txId": "gift-1"})
	mustOK(t, reply, "invGift via ixGift")
	if p.account.Inventory["gift-hoa-hong"] != 1 || q.account.Inventory["gift-hoa-hong"] != 1 {
		t.Fatalf("tặng xong kho phải khớp: Dung=%v Em=%v",
			p.account.Inventory, q.account.Inventory)
	}
	// Cấp không đủ không mua/mặc được đồ cấp cao; tiền không đủ bị chặn.
	poor := addSocialPlayer(h, "inv-phuc", "k3", "Phúc", "street", 1000)
	poor.account.Level = 1
	reply, _ = doInv(t, h, poor, "invBuy", map[string]any{"itemId": "set-ong-chu-weapon"})
	if reply["ok"] != false || reply["reason"] != "level_required" {
		t.Fatalf("cấp thấp mua đồ huyền thoại phải bị chặn: %v", reply)
	}
	reply, _ = doInv(t, h, poor, "invBuy", map[string]any{"itemId": "set-via-he-weapon"})
	if reply["ok"] != false || reply["reason"] != "not_enough_cash" {
		t.Fatalf("không đủ tiền phải bị chặn: %v", reply)
	}
}

func TestInvReconcileExternalAndPersistence(t *testing.T) {
	h := invTestHub(t)
	p := addSocialPlayer(h, "inv-giang", "k1", "Giang", "street", 100000000)
	p.account.Level = 30
	// Hệ thống cũ (shop/trade) cộng thẳng vào Inventory: trang bị thành
	// instance, hàng hóa thành stack; trừ thẳng cũng đối soát đúng.
	p.account.Inventory["set-bao-ke-weapon"] = 1
	p.account.Inventory["ca-phe"] = 7
	reply, _ := doInv(t, h, p, "invState", nil)
	mustOK(t, reply, "invState reconcile")
	if _, ok := p.account.Inventory["set-bao-ke-weapon"]; ok {
		t.Fatal("trang bị trong Inventory phải chuyển thành instance")
	}
	if len(invBagInstances(reply)) != 1 || p.account.Inventory["ca-phe"] != 7 {
		t.Fatalf("đối soát sai: inst=%v inv=%v", invBagInstances(reply), p.account.Inventory)
	}
	p.account.Inventory["ca-phe"] = 2 // bán qua shop cũ
	reply, _ = doInv(t, h, p, "invState", nil)
	mustOK(t, reply, "invState reconcile 2")
	st := invStateOf(t, reply)
	bag := st["containers"].(map[string]any)["bag"].(map[string]any)
	total := 0
	for _, s := range bag["stacks"].([]map[string]any) {
		if s["itemId"] == "ca-phe" {
			total += s["qty"].(int)
		}
	}
	if total != 2 {
		t.Fatalf("stack cà phê phải đối soát về 2, được %d", total)
	}
	// Lưu bền: reset bộ nhớ, đọc lại file riêng vẫn còn instance.
	invResetForTest()
	reply, _ = doInv(t, h, p, "invState", nil)
	mustOK(t, reply, "invState after reload")
	if len(invBagInstances(reply)) != 1 {
		t.Fatalf("instance phải còn sau khi nạp lại file: %v", invBagInstances(reply))
	}
	// So sánh chỉ số món ứng viên với ô trống.
	reply, _ = doInv(t, h, p, "invCompare", map[string]any{"itemId": "set-bao-ke-weapon"})
	mustOK(t, reply, "invCompare")
	if reply["powerDelta"].(int) <= 0 {
		t.Fatalf("so sánh với ô trống powerDelta phải dương: %v", reply)
	}
}
