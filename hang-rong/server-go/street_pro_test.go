package main

// Test đánh nhau đường phố cấp 1–200 (street_pro.go): khu/băng/dải cấp,
// chỉ số tăng theo cấp, trùm mốc, thắng/thua thưởng-cướp, vây nhóm, khu
// cấm, chiêu khóa theo cấp, spam/cooldown, PvP tự do validate + KO cướp
// tiền, công an can thiệp, nâng cấp trang bị, nhiệm vụ/xếp hạng/lưu bền.

import (
	"encoding/json"
	"path/filepath"
	"testing"
	"time"
)

func stTestHub(t *testing.T) *hub {
	t.Helper()
	t.Setenv("STREET_DATA_FILE", filepath.Join(t.TempDir(), "street.json"))
	stResetForTest()
	t.Cleanup(stResetForTest)
	return newHub(filepath.Join(t.TempDir(), "data.json"))
}

func doSt(t *testing.T, h *hub, p *player, action, move string,
	payload map[string]any, now time.Time) (map[string]any, []outMsg) {
	t.Helper()
	msg := clientMsg{Action: action, Move: move}
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		msg.Payload = raw
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.streetProLocked(p, msg, now)
}

func TestStZonesRosterStatsBossWeaponSkill(t *testing.T) {
	// 10 khu mapgame + 4 area gốc; dải cấp tăng dần, có khu an toàn.
	if len(stZones) != 14 {
		t.Fatalf("phải 14 khu, được %d", len(stZones))
	}
	safe := 0
	for _, z := range stZones {
		if z.MinLevel < 1 || z.MaxLevel > 200 || z.MinLevel > z.MaxLevel {
			t.Fatalf("dải cấp khu %s sai: %d-%d", z.ID, z.MinLevel, z.MaxLevel)
		}
		if z.Safe {
			safe++
		}
		roster := stRosterOfZone(z)
		if len(roster) < 8 {
			t.Fatalf("khu %s phải ≥8 đối thủ, được %d", z.ID, len(roster))
		}
		for _, npc := range roster {
			if npc.Level < z.MinLevel || npc.Level > z.MaxLevel {
				t.Fatalf("NPC %s cấp %d ngoài dải khu %s", npc.ID, npc.Level, z.ID)
			}
			if _, ok := characterModelIDs[npc.ModelID]; !ok {
				t.Fatalf("NPC %s model %s không có trong catalog", npc.ID, npc.ModelID)
			}
		}
	}
	if safe < 3 {
		t.Fatalf("phải có ≥3 khu an toàn, được %d", safe)
	}
	// Khu sau cấp cao hơn khu đầu.
	phoCo, _ := stZoneByID("pho-co")
	bien, _ := stZoneByID("bien-du-lich")
	if bien.MinLevel <= phoCo.MaxLevel {
		t.Fatal("khu biển phải cấp cao hơn phố cổ")
	}
	// Chỉ số tăng theo cấp (cùng archetype).
	arch := stArchetypeByID("vo-si")
	low, high := stNPCStats(5, arch), stNPCStats(150, arch)
	if !(high.MaxHP > low.MaxHP && high.ATK > low.ATK && high.DEF > low.DEF &&
		high.AttackEvery < low.AttackEvery && high.GuardChance > low.GuardChance) {
		t.Fatalf("chỉ số phải tăng theo cấp: low=%+v high=%+v", low, high)
	}
	// Trùm đủ 6 mốc, có chiêu riêng + danh hiệu.
	if len(stBosses) != 6 {
		t.Fatalf("phải 6 trùm mốc, được %d", len(stBosses))
	}
	for _, lvl := range []int{10, 25, 50, 100, 150, 200} {
		b, ok := stBossAtLevel(lvl)
		if !ok || b.Special == "" || b.TitleID == "" {
			t.Fatalf("thiếu trùm mốc %d: %+v", lvl, b)
		}
		zone, _ := stZoneByID(b.ZoneID)
		found := false
		for _, npc := range stRosterOfZone(zone) {
			if npc.Boss && npc.Level == lvl {
				found = true
			}
		}
		if !found {
			t.Fatalf("roster khu %s thiếu trùm cấp %d", b.ZoneID, lvl)
		}
	}
	// Vũ khí theo cấp tăng dần.
	if stWeaponForLevel(1).ID != "tay-khong" || stWeaponForLevel(200).DmgMul <= stWeaponForLevel(50).DmgMul {
		t.Fatal("vũ khí phải mạnh dần theo cấp")
	}
	// Chiêu mở khóa trải 1..200.
	if s, _ := stSkillByID("punch"); s.MinLevel != 1 {
		t.Fatal("punch phải mở từ cấp 1")
	}
	if s, _ := stSkillByID("dragon"); s.MinLevel != 200 {
		t.Fatal("dragon phải khóa tới cấp 200")
	}
	// Giá trang bị tăng + cấp yêu cầu tăng.
	if !(stGearCost(10) > stGearCost(5) && stGearCost(5) > stGearCost(1) &&
		stGearLevelReq(10) > stGearLevelReq(1)) {
		t.Fatal("giá/cấp trang bị phải tăng theo bậc")
	}
	// Thưởng/cướp công thức.
	cash1, _ := stRewardForWin(10, 1, false, 1)
	cashBoss, _ := stRewardForWin(10, 1, true, 1)
	cashGroup, _ := stRewardForWin(10, 5, false, 1)
	if !(cashBoss > cash1 && cashGroup > cash1) {
		t.Fatal("thưởng trùm/nhóm phải cao hơn 1v1")
	}
	if stRobbedOnLose(100000, 10) != 6000 || stRobbedOnLose(1000, 200) != 1000 {
		t.Fatal("cướp tiền: 5% + cấp×100, không quá tiền có")
	}
}

func TestStNPCWinRewardAffinityHistory(t *testing.T) {
	h := stTestHub(t)
	p := addSocialPlayer(h, "st-an", "k1", "An", "pho-co", 500000)
	p.account.Level = 20
	now := time.Now()
	reply, _ := doSt(t, h, p, "stNpcList", "", nil, now)
	mustOK(t, reply, "stNpcList")
	reply, _ = doSt(t, h, p, "stNpcChallenge", "",
		map[string]any{"npcId": "pho-co:0"}, now)
	mustOK(t, reply, "stNpcChallenge")
	var result map[string]any
	for i := 0; i < 30; i++ {
		now = now.Add(500 * time.Millisecond)
		reply, _ = doSt(t, h, p, "stHit", "punch", nil, now)
		mustOK(t, reply, "stHit")
		if reply["result"] != nil {
			result = reply
			break
		}
	}
	if result == nil || result["result"] != "win" {
		t.Fatalf("phải thắng NPC cấp thấp: %v", result)
	}
	if p.account.Cash <= 500000 {
		t.Fatalf("thắng phải được thưởng tiền: %d", p.account.Cash)
	}
	reply, _ = doSt(t, h, p, "stState", "", nil, now)
	prof := reply["profile"].(map[string]any)
	if prof["wins"] != 1 || prof["points"].(int) <= 0 {
		t.Fatalf("hồ sơ phải ghi thắng + điểm: %v", prof)
	}
	if prof["affinity"].(map[string]int)["pho-co"] <= 0 {
		t.Fatalf("thắng phải tăng thân thiết khu: %v", prof["affinity"])
	}
	reply, _ = doSt(t, h, p, "stHistory", "", nil, now)
	if len(reply["history"].([]stHistoryEntry)) != 1 {
		t.Fatalf("lịch sử phải có 1 trận: %v", reply)
	}
	// Đánh tiếp khi hết trận -> no_fight, không thưởng lần 2.
	cash := p.account.Cash
	reply, _ = doSt(t, h, p, "stHit", "punch", nil, now.Add(time.Second))
	if reply["ok"] != false || reply["reason"] != "no_fight" || p.account.Cash != cash {
		t.Fatalf("hết trận phải no_fight + không thưởng trùng: %v", reply)
	}
}

func TestStNPCLoseRobbedInjuredHealGroupFlee(t *testing.T) {
	h := stTestHub(t)
	p := addSocialPlayer(h, "st-be", "k1", "Bé", "bien-du-lich", 400000)
	p.account.Level = 1
	now := time.Now()
	reply, _ := doSt(t, h, p, "stNpcChallenge", "",
		map[string]any{"npcId": "bien-du-lich:boss-200"}, now)
	mustOK(t, reply, "thách trùm 200")
	var result map[string]any
	for i := 0; i < 20; i++ {
		now = now.Add(500 * time.Millisecond)
		reply, _ = doSt(t, h, p, "stHit", "punch", nil, now)
		mustOK(t, reply, "stHit trùm")
		if reply["result"] != nil {
			result = reply
			break
		}
	}
	if result == nil || result["result"] != "lose" {
		t.Fatalf("cấp 1 đánh trùm 200 phải thua: %v", result)
	}
	if result["robbed"].(int64) <= 0 || p.account.Cash >= 400000 {
		t.Fatalf("thua phải bị cướp tiền: %v cash=%d", result, p.account.Cash)
	}
	// Bị thương: không thách tiếp được, chữa tốn tiền rồi đánh lại được.
	p.area = "pho-co"
	reply, _ = doSt(t, h, p, "stNpcChallenge", "",
		map[string]any{"npcId": "pho-co:0"}, now)
	if reply["reason"] != "injured" {
		t.Fatalf("bị thương phải chặn thách đấu: %v", reply)
	}
	reply, _ = doSt(t, h, p, "stHeal", "", nil, now)
	mustOK(t, reply, "stHeal")
	// Vây nhóm 5 + bỏ chạy.
	reply, _ = doSt(t, h, p, "stNpcChallenge", "",
		map[string]any{"npcId": "pho-co:7", "groupSize": 5}, now)
	mustOK(t, reply, "vây nhóm 5")
	fight := reply["fight"].(map[string]any)
	if len(fight["foes"].([]map[string]any)) != 5 || fight["kind"] != "group" {
		t.Fatalf("phải 5 foe kind=group: %v", fight)
	}
	reply, _ = doSt(t, h, p, "stFlee", "", nil, now)
	mustOK(t, reply, "stFlee")
	if reply["result"] != "flee" {
		t.Fatalf("bỏ chạy phải result=flee: %v", reply)
	}
}

func TestStSafeZoneSkillLockCooldownSpamPolice(t *testing.T) {
	h := stTestHub(t)
	p := addSocialPlayer(h, "st-cu", "k1", "Cư", "cho-ben-thanh", 500000)
	p.account.Level = 1
	now := time.Now()
	// Khu an toàn cấm thách NPC + sự kiện.
	reply, _ := doSt(t, h, p, "stNpcChallenge", "",
		map[string]any{"npcId": "cho-ben-thanh:0"}, now)
	if reply["reason"] != "safe_zone" {
		t.Fatalf("khu an toàn phải chặn thách NPC: %v", reply)
	}
	reply, _ = doSt(t, h, p, "stEventFight", "", nil, now)
	if reply["reason"] != "safe_zone" {
		t.Fatalf("khu an toàn phải chặn sự kiện ẩu đả: %v", reply)
	}
	// Khai khu giả qua payload khi area đã biết -> vẫn bị chặn.
	reply, _ = doSt(t, h, p, "stNpcChallenge", "",
		map[string]any{"npcId": "pho-co:0", "zone": "pho-co"}, now)
	if reply["reason"] != "safe_zone" {
		t.Fatalf("khai khu giả phải bị chặn: %v", reply)
	}
	// Chiêu khóa theo cấp + cooldown + spam.
	p.area = "pho-co"
	reply, _ = doSt(t, h, p, "stNpcChallenge", "",
		map[string]any{"npcId": "pho-co:0"}, now)
	mustOK(t, reply, "thách phố cổ")
	reply, _ = doSt(t, h, p, "stHit", "kick", nil, now) // kick cần cấp 3
	if reply["reason"] != "level_required" {
		t.Fatalf("chiêu chưa mở phải level_required: %v", reply)
	}
	reply, _ = doSt(t, h, p, "stHit", "dragon", nil, now)
	if reply["reason"] != "level_required" {
		t.Fatalf("dragon cấp 1 phải khóa: %v", reply)
	}
	reply, _ = doSt(t, h, p, "stHit", "punch", nil, now)
	mustOK(t, reply, "punch đầu")
	reply, _ = doSt(t, h, p, "stHit", "punch", nil, now)
	if reply["reason"] != "cooldown" {
		t.Fatalf("đấm liên tục phải cooldown: %v", reply)
	}
	// Đỡ/né hợp lệ, parry khóa cấp 15.
	reply, _ = doSt(t, h, p, "stGuard", "guard", nil, now)
	mustOK(t, reply, "stGuard")
	reply, _ = doSt(t, h, p, "stGuard", "parry", nil, now)
	if reply["reason"] != "level_required" {
		t.Fatalf("parry cấp 1 phải khóa: %v", reply)
	}
	// Spam: >40 đòn/10s bị rate_limit (kể cả khi cooldown chặn trước).
	limited := false
	for i := 0; i < 45; i++ {
		reply, _ = doSt(t, h, p, "stHit", "punch", nil, now)
		if reply["reason"] == "rate_limit" {
			limited = true
			break
		}
	}
	if !limited {
		t.Fatal("spam stHit phải bị rate_limit")
	}
	// Công an can thiệp: đánh quá lâu ở sân ga (policeMul 1,2 -> 75s).
	q := addSocialPlayer(h, "st-du", "k2", "Dư", "san-ga", 500000)
	q.account.Level = 150
	reply, _ = doSt(t, h, q, "stNpcChallenge", "",
		map[string]any{"npcId": "san-ga:0"}, now)
	mustOK(t, reply, "thách sân ga")
	reply, _ = doSt(t, h, q, "stHit", "punch", nil, now.Add(76*time.Second))
	mustOK(t, reply, "stHit sau khi công an tới")
	if reply["result"] != "police" || reply["fine"].(int64) <= 0 {
		t.Fatalf("công an phải can thiệp + phạt: %v", reply)
	}
}

func TestStPvPFreeValidateKOTransfer(t *testing.T) {
	h := stTestHub(t)
	an := addSocialPlayer(h, "st-p1", "k1", "An", "street", 500000)
	binh := addSocialPlayer(h, "st-p2", "k2", "Bình", "street", 400000)
	an.account.Level = 100
	binh.account.Level = 1
	an.x, an.z, binh.x, binh.z = 0, 0, 1.2, 0
	now := time.Now()
	pvpHit := func(p *player, target string, at time.Time) (map[string]any, []outMsg) {
		msg := clientMsg{Action: "stPvpHit", Move: "punch", TargetSession: target}
		h.mu.Lock()
		defer h.mu.Unlock()
		return h.streetProLocked(p, msg, at)
	}
	// Ngoài tầm: miss, không mất máu.
	binh.x = 20
	reply, _ := pvpHit(an, binh.id, now)
	mustOK(t, reply, "PvP ngoài tầm")
	if reply["miss"] != true {
		t.Fatalf("ngoài tầm phải miss: %v", reply)
	}
	binh.x = 1.2
	// Khu an toàn cấm PvP tự do.
	an.area, binh.area = "market", "market"
	reply, _ = pvpHit(an, binh.id, now)
	if reply["reason"] != "safe_zone" {
		t.Fatalf("khu an toàn phải chặn PvP: %v", reply)
	}
	an.area, binh.area = "street", "street"
	// Đánh trúng tới KO: cướp tiền chuyển tay, wanted tăng, thua bị thương.
	var ko map[string]any
	var pushes []outMsg
	for i := 0; i < 40; i++ {
		now = now.Add(500 * time.Millisecond)
		reply, pushes = pvpHit(an, binh.id, now)
		mustOK(t, reply, "stPvpHit")
		if reply["ko"] == true {
			ko = reply
			break
		}
	}
	if ko == nil {
		t.Fatal("cấp 100 đánh cấp 1 phải KO được")
	}
	if ko["robbed"].(int64) <= 0 || binh.account.Cash >= 400000 ||
		an.account.Cash <= 500000 {
		t.Fatalf("KO phải cướp tiền chuyển tay: %v an=%d binh=%d",
			ko, an.account.Cash, binh.account.Cash)
	}
	if ko["wanted"].(int) < 1 {
		t.Fatalf("KO PvP phải tăng wanted: %v", ko)
	}
	if !hasEvent(pushes, "stPvpState", "Bình") {
		t.Fatal("người thua phải nhận push stPvpState")
	}
	// Người thua bị thương không đánh tiếp được.
	reply, _ = pvpHit(binh, an.id, now.Add(time.Second))
	if reply["reason"] != "injured" {
		t.Fatalf("bị thương phải chặn PvP: %v", reply)
	}
	// Truy đuổi: wanted ≥3 vào khu an toàn bị công an bắt phạt.
	stMu.Lock()
	anProf := stProfileOf(stLoadLocked(), an.accountKey, an.account.Name)
	anProf.Wanted = 3
	stMu.Unlock()
	an.area = "market"
	cashBefore := an.account.Cash
	reply, _ = doSt(t, h, an, "stState", "", nil, now.Add(90*time.Second))
	mustOK(t, reply, "stState khu an toàn wanted cao")
	if reply["policeFine"].(int64) <= 0 || an.account.Cash >= cashBefore {
		t.Fatalf("wanted ≥3 vào khu an toàn phải bị phạt: %v", reply)
	}
	an.area = "street"
	// Cùng account 2 tab: chặn tự farm.
	tab := addSocialPlayer(h, "st-p3", "k1b", "An", "street", 0)
	tab.account = an.account
	tab.accountKey = an.accountKey
	tab.x = 0.5
	reply, _ = pvpHit(an, tab.id, now.Add(2*time.Second))
	if reply["reason"] != "same_account" {
		t.Fatalf("cùng account phải chặn PvP farm: %v", reply)
	}
}

func TestStUpgradeQuestRankingEventPersistence(t *testing.T) {
	h := stTestHub(t)
	p := addSocialPlayer(h, "st-e", "k1", "Em", "pho-am-thuc", 1000000)
	p.account.Level = 30
	now := time.Now()
	// Nâng trang bị: trừ tiền đúng, bậc tăng; thiếu cấp/tiền bị chặn.
	reply, _ := doSt(t, h, p, "stUpgrade", "",
		map[string]any{"track": "weapon"}, now)
	mustOK(t, reply, "stUpgrade weapon bậc 1")
	if reply["tier"] != 1 || p.account.Cash != 1000000-stGearCost(1) {
		t.Fatalf("nâng cấp phải trừ đúng giá: %v cash=%d", reply, p.account.Cash)
	}
	reply, _ = doSt(t, h, p, "stUpgrade", "",
		map[string]any{"track": "khong-co"}, now)
	if reply["reason"] != "unknown_track" {
		t.Fatalf("track lạ phải chặn: %v", reply)
	}
	poor := addSocialPlayer(h, "st-f", "k2", "Phúc", "pho-co", 1000)
	reply, _ = doSt(t, h, poor, "stUpgrade", "",
		map[string]any{"track": "armor"}, now)
	if reply["reason"] != "not_enough_cash" {
		t.Fatalf("thiếu tiền phải chặn nâng cấp: %v", reply)
	}
	// Sự kiện ẩu đả: nhóm 2–5, thưởng nhân hệ số.
	reply, _ = doSt(t, h, p, "stEvent", "", nil, now)
	mustOK(t, reply, "stEvent")
	reply, _ = doSt(t, h, p, "stEventFight", "", nil, now)
	mustOK(t, reply, "stEventFight")
	fight := reply["fight"].(map[string]any)
	foes := fight["foes"].([]map[string]any)
	if fight["kind"] != "event" || len(foes) < 2 || len(foes) > 5 {
		t.Fatalf("sự kiện phải vây nhóm 2-5: %v", fight)
	}
	reply, _ = doSt(t, h, p, "stFlee", "", nil, now)
	mustOK(t, reply, "flee sự kiện")
	// Nhiệm vụ: chưa đủ không nhận được; đủ thì nhận đúng 1 lần.
	reply, _ = doSt(t, h, p, "stQuestClaim", "",
		map[string]any{"questId": "thang-10"}, now)
	if reply["reason"] != "not_completed" {
		t.Fatalf("chưa đủ nhiệm vụ phải chặn: %v", reply)
	}
	stMu.Lock()
	prof := stProfileOf(stLoadLocked(), p.accountKey, p.account.Name)
	prof.Wins = 10
	prof.Points = 500
	stSaveLocked()
	stMu.Unlock()
	cashBefore := p.account.Cash
	reply, _ = doSt(t, h, p, "stQuestClaim", "",
		map[string]any{"questId": "thang-10"}, now)
	mustOK(t, reply, "nhận nhiệm vụ thang-10")
	if p.account.Cash != cashBefore+100000 {
		t.Fatalf("thưởng nhiệm vụ sai: %d", p.account.Cash)
	}
	reply, _ = doSt(t, h, p, "stQuestClaim", "",
		map[string]any{"questId": "thang-10"}, now)
	if reply["reason"] != "already_claimed" {
		t.Fatalf("nhận 2 lần phải chặn: %v", reply)
	}
	// Xếp hạng + lưu bền: nạp lại store từ file vẫn còn hồ sơ/trang bị.
	reply, _ = doSt(t, h, p, "stRankings", "", nil, now)
	mustOK(t, reply, "stRankings")
	if len(reply["rankings"].([]map[string]any)) == 0 {
		t.Fatal("xếp hạng phải có người chơi")
	}
	stMu.Lock()
	stData = nil // ép nạp lại từ STREET_DATA_FILE
	reloaded := stProfileOf(stLoadLocked(), p.accountKey, p.account.Name)
	stMu.Unlock()
	if reloaded.Wins != 10 || reloaded.Gear["weapon"] != 1 || reloaded.Points != 500 {
		t.Fatalf("lưu bền STREET_DATA_FILE sai: %+v", reloaded)
	}
	// Ngắt kết nối giữa trận: dọn trạng thái, không kẹt already_fighting.
	reply, _ = doSt(t, h, p, "stNpcChallenge", "",
		map[string]any{"npcId": "pho-am-thuc:0"}, now)
	mustOK(t, reply, "thách lại trước disconnect")
	h.mu.Lock()
	h.streetProDisconnectLocked(p, now)
	h.mu.Unlock()
	reply, _ = doSt(t, h, p, "stNpcChallenge", "",
		map[string]any{"npcId": "pho-am-thuc:0"}, now)
	mustOK(t, reply, "thách lại sau disconnect")
}
