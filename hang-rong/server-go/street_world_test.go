package main

// Test Street World (street_world.go): swState/swQuest 8 khu, swMove
// biên map + tốc độ/teleport bị sửa + anim lạ bị chặn + seq cũ,
// swInteract khám phá thưởng 1 lần (tx trùng + lần 2) + trần ngày,
// thưởng hoàn thành quest 8 khu 1 lần, swFastTravel thiếu cấp/tiền +
// idempotent phí, lưu bền STREET_WORLD_DATA_FILE qua restart,
// dispatch + miễn rate-limit social chung cho swMove.

import (
	"encoding/json"
	"math"
	"path/filepath"
	"testing"
	"time"
)

// 2026-06-15 03:00 UTC = 10:00 VN.
var swT0 = time.Date(2026, 6, 15, 3, 0, 0, 0, time.UTC)

func swTestHub(t *testing.T) *hub {
	t.Helper()
	t.Setenv("STREET_WORLD_DATA_FILE", filepath.Join(t.TempDir(), "street-world.json"))
	swResetForTest()
	t.Cleanup(swResetForTest)
	return newHub(filepath.Join(t.TempDir(), "data.json"))
}

func swTestPlayer(h *hub, name string, cash int64, level int) *player {
	p := addSocialPlayer(h, "p-"+name, "key-"+name, name, "street", cash)
	p.account.Level = level
	return p
}

func doSw(t *testing.T, h *hub, p *player, action string,
	payload map[string]any, now time.Time) map[string]any {
	t.Helper()
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	reply, _ := h.socialLocked(p, clientMsg{Action: action, Payload: raw}, now)
	return reply
}

func swOK(t *testing.T, reply map[string]any, what string) map[string]any {
	t.Helper()
	if ok, _ := reply["ok"].(bool); !ok {
		t.Fatalf("%s phải ok, được %v", what, reply)
	}
	return reply
}

func swErr(t *testing.T, reply map[string]any, reason, what string) {
	t.Helper()
	if ok, _ := reply["ok"].(bool); ok || reply["reason"] != reason {
		t.Fatalf("%s phải lỗi %s, được %v", what, reason, reply)
	}
}

func swPos(t *testing.T, reply map[string]any) (float64, float64, string) {
	t.Helper()
	pos, _ := reply["pos"].(map[string]any)
	x, _ := pos["x"].(float64)
	z, _ := pos["z"].(float64)
	district, _ := pos["district"].(string)
	if district == "" {
		t.Fatalf("reply thiếu pos.district: %v", reply)
	}
	return x, z, district
}

func TestSwStateQuestShape(t *testing.T) {
	h := swTestHub(t)
	p := swTestPlayer(h, "An", 100000, 1)

	r := swOK(t, doSw(t, h, p, "swState", nil, swT0), "swState")
	districts, _ := r["districts"].([]map[string]any)
	if len(districts) != 8 {
		t.Fatalf("phải có 8 khu, được %d", len(districts))
	}
	for _, d := range districts {
		for _, field := range []string{"id", "name", "unlockLevel", "fee", "fastTravel"} {
			if _, has := d[field]; !has {
				t.Fatalf("khu %v thiếu trường %s", d["id"], field)
			}
		}
	}
	if districts[0]["id"] != "pho-co" || districts[0]["fastTravel"] != true {
		t.Fatalf("khu đầu phải là pho-co mở sẵn ở cấp 1: %v", districts[0])
	}
	if got := r["explored"].([]string); len(got) != 0 {
		t.Fatalf("explored ban đầu phải rỗng, được %v", got)
	}
	quest := r["quest"].(map[string]any)
	if quest["done"] != 0 || quest["total"] != 8 || quest["rewardClaimed"] != false {
		t.Fatalf("quest ban đầu sai: %v", quest)
	}
	x, z, district := swPos(t, r)
	if x != -120 || z != -60 || district != "pho-co" {
		t.Fatalf("pos mặc định phải là spawn pho-co (-120,-60), được (%v,%v,%s)", x, z, district)
	}
	if r["serverTime"] != swT0.Unix() {
		t.Fatalf("serverTime sai: %v", r["serverTime"])
	}

	r = swOK(t, doSw(t, h, p, "swQuest", nil, swT0), "swQuest")
	if r["quest"].(map[string]any)["total"] != 8 {
		t.Fatalf("swQuest total phải 8: %v", r["quest"])
	}
	swErr(t, doSw(t, h, p, "swFoo", nil, swT0), "unknown_action", "action lạ")
}

func TestSwMoveBoundsSpeedAnimSeq(t *testing.T) {
	h := swTestHub(t)
	p := swTestPlayer(h, "Binh", 100000, 1)

	// Lần đầu của session: không kiểm tốc độ, đặt thẳng (0,0).
	r := swOK(t, doSw(t, h, p, "swMove", map[string]any{
		"x": 0.0, "z": 0.0, "district": "pho-co", "anim": "walk", "seq": 1}, swT0), "move đầu")
	if r["corrected"] != false {
		t.Fatalf("move đầu không được corrected: %v", r)
	}
	// Đi bộ hợp lệ: 5 m trong 1 s (< 9 m/s).
	r = swOK(t, doSw(t, h, p, "swMove", map[string]any{
		"x": 5.0, "z": 0.0, "anim": "run", "seq": 2}, swT0.Add(time.Second)), "move hợp lệ")
	if r["corrected"] != false {
		t.Fatalf("move 5m/1s không được corrected: %v", r)
	}
	// Teleport 95 m trong 0,1 s: bị kéo về điểm hợp lệ gần nhất
	// (cho phép 9*0,1+2 = 2,9 m từ (5,0) -> x≈7,9), không phạt/lỗi.
	r = swOK(t, doSw(t, h, p, "swMove", map[string]any{
		"x": 100.0, "z": 0.0, "anim": "run", "seq": 3},
		swT0.Add(1100*time.Millisecond)), "teleport")
	if r["corrected"] != true {
		t.Fatalf("teleport phải corrected:true: %v", r)
	}
	if x, _, _ := swPos(t, r); math.Abs(x-7.9) > 0.01 {
		t.Fatalf("pos sửa phải x≈7.9, được %v", x)
	}
	// Anim lạ bị chặn, vị trí giữ nguyên.
	swErr(t, doSw(t, h, p, "swMove", map[string]any{
		"x": 8.0, "z": 0.0, "anim": "fly-hack", "seq": 4},
		swT0.Add(2*time.Second)), "invalid_anim", "anim lạ")
	// Khu lạ bị chặn.
	swErr(t, doSw(t, h, p, "swMove", map[string]any{
		"x": 8.0, "z": 0.0, "district": "khu-ma", "anim": "idle", "seq": 4},
		swT0.Add(2*time.Second)), "unknown_district", "khu lạ")
	// Seq cũ (gói đến muộn): stale, không dời vị trí.
	r = swOK(t, doSw(t, h, p, "swMove", map[string]any{
		"x": 50.0, "z": 50.0, "anim": "idle", "seq": 2},
		swT0.Add(3*time.Second)), "seq cũ")
	if r["stale"] != true {
		t.Fatalf("seq cũ phải stale:true: %v", r)
	}
	if x, _, _ := swPos(t, r); math.Abs(x-7.9) > 0.01 {
		t.Fatalf("seq cũ không được dời pos, x=%v", x)
	}

	// Biên map: người chơi mới move lần đầu ra ngoài biên -> kẹp
	// vào góc map (160,-120) + corrected, không lỗi.
	p2 := swTestPlayer(h, "Cuong", 100000, 1)
	r = swOK(t, doSw(t, h, p2, "swMove", map[string]any{
		"x": 999.0, "z": -999.0, "anim": "idle", "seq": 1}, swT0), "ngoài biên")
	x, z, _ := swPos(t, r)
	if r["corrected"] != true || x != 160 || z != -120 {
		t.Fatalf("ngoài biên phải kẹp (160,-120) corrected, được (%v,%v) %v", x, z, r["corrected"])
	}
}

func TestSwExploreRewardOnceAndDailyCap(t *testing.T) {
	h := swTestHub(t)
	p := swTestPlayer(h, "Dung", 100000, 1)

	// Khám phá pho-co lần đầu: +30.000đ +15 XP đúng 1 lần.
	r := swOK(t, doSw(t, h, p, "swInteract", map[string]any{
		"kind": "gate", "id": "pho-co", "txId": "exp-1"}, swT0), "khám phá")
	if r["rewardCash"] != int64(30000) || r["rewardXp"] != 15 || p.account.Cash != 130000 {
		t.Fatalf("thưởng khám phá sai: %v cash=%d", r, p.account.Cash)
	}
	// Tx trùng: duplicate, không nhân đôi.
	r = swOK(t, doSw(t, h, p, "swInteract", map[string]any{
		"kind": "gate", "id": "pho-co", "txId": "exp-1"}, swT0), "tx trùng")
	if r["duplicate"] != true || r["rewardCash"] != int64(0) || p.account.Cash != 130000 {
		t.Fatalf("tx trùng không được thưởng lại: %v cash=%d", r, p.account.Cash)
	}
	// Lần 2 tx mới: alreadyExplored, vẫn không thưởng.
	r = swOK(t, doSw(t, h, p, "swInteract", map[string]any{
		"kind": "gate", "id": "pho-co", "txId": "exp-2"}, swT0), "khám phá lần 2")
	if r["alreadyExplored"] != true || r["rewardCash"] != int64(0) || p.account.Cash != 130000 {
		t.Fatalf("khám phá lần 2 không được thưởng: %v cash=%d", r, p.account.Cash)
	}
	// Khu chưa đủ cấp mở khóa: không khám phá/thưởng được.
	swErr(t, doSw(t, h, p, "swInteract", map[string]any{
		"kind": "gate", "id": "ben-song", "txId": "exp-3"}, swT0),
		"level_locked", "khám phá khu khóa cấp")
	// Kind lạ / thiếu txId bị chặn.
	swErr(t, doSw(t, h, p, "swInteract", map[string]any{
		"kind": "casino", "id": "x1", "txId": "bad-1"}, swT0),
		"invalid_kind", "kind lạ")
	swErr(t, doSw(t, h, p, "swInteract", map[string]any{
		"kind": "npc", "id": "npc-1"}, swT0), "tx_required", "thiếu txId")

	// Tương tác ngày: npc thưởng 2.000đ/lần, trần 5 lần/kind/ngày.
	cashBefore := p.account.Cash
	for i := 0; i < swDailyCapPerKind; i++ {
		r = swOK(t, doSw(t, h, p, "swInteract", map[string]any{
			"kind": "npc", "id": "npc-1", "txId": "npc-" + string(rune('a'+i))}, swT0), "npc ngày")
		if r["rewardCash"] != int64(2000) {
			t.Fatalf("npc lần %d phải thưởng 2000: %v", i+1, r)
		}
	}
	r = swOK(t, doSw(t, h, p, "swInteract", map[string]any{
		"kind": "npc", "id": "npc-1", "txId": "npc-over"}, swT0), "npc vượt trần")
	if r["capped"] != true || r["rewardCash"] != int64(0) {
		t.Fatalf("vượt trần ngày phải capped reward 0: %v", r)
	}
	if want := cashBefore + int64(swDailyCapPerKind*2000); p.account.Cash != want {
		t.Fatalf("tiền sau trần ngày phải %d, được %d", want, p.account.Cash)
	}
	// Sang ngày VN mới: trần reset, thưởng lại được.
	r = swOK(t, doSw(t, h, p, "swInteract", map[string]any{
		"kind": "npc", "id": "npc-1", "txId": "npc-next-day"},
		swT0.Add(24*time.Hour)), "npc ngày mới")
	if r["rewardCash"] != int64(2000) {
		t.Fatalf("ngày mới phải thưởng lại: %v", r)
	}
}

func TestSwQuestCompletionRewardOnce(t *testing.T) {
	h := swTestHub(t)
	p := swTestPlayer(h, "Em", 0, 10)

	var total int64
	for i, d := range swDistrictList {
		r := swOK(t, doSw(t, h, p, "swInteract", map[string]any{
			"kind": "gate", "id": d.ID, "txId": "quest-" + d.ID}, swT0), "khám phá "+d.ID)
		total += r["rewardCash"].(int64)
		if i < len(swDistrictList)-1 && r["questRewardCash"] != int64(0) {
			t.Fatalf("chưa đủ 8 khu không được thưởng quest: %v", r)
		}
		if i == len(swDistrictList)-1 {
			if r["questRewardCash"] != swQuestRewardCash {
				t.Fatalf("khu cuối phải cộng thưởng quest %d: %v", swQuestRewardCash, r)
			}
			quest := r["quest"].(map[string]any)
			if quest["done"] != 8 || quest["rewardClaimed"] != true {
				t.Fatalf("quest phải done 8/8 rewardClaimed: %v", quest)
			}
		}
	}
	if p.account.Cash != total {
		t.Fatalf("tiền cộng phải khớp tổng reward %d, được %d", total, p.account.Cash)
	}
	// Khám phá lại bất kỳ khu nào cũng không thưởng quest lần 2.
	r := swOK(t, doSw(t, h, p, "swInteract", map[string]any{
		"kind": "gate", "id": "pho-co", "txId": "quest-again"}, swT0), "quest lần 2")
	if r["rewardCash"] != int64(0) || p.account.Cash != total {
		t.Fatalf("thưởng quest không được nhân đôi: %v cash=%d", r, p.account.Cash)
	}
	r = swOK(t, doSw(t, h, p, "swQuest", nil, swT0), "swQuest đủ")
	if r["quest"].(map[string]any)["rewardClaimed"] != true {
		t.Fatalf("swQuest phải báo rewardClaimed: %v", r["quest"])
	}
}

func TestSwFastTravelLevelCashIdempotent(t *testing.T) {
	h := swTestHub(t)
	p := swTestPlayer(h, "Phuc", 5000, 1)

	// Thiếu cấp: ben-song cần cấp 4.
	swErr(t, doSw(t, h, p, "swFastTravel", map[string]any{
		"district": "ben-song", "txId": "ft-1"}, swT0),
		"level_locked", "fast travel thiếu cấp")
	// Đủ cấp nhưng thiếu tiền (phí 10.000 > 5.000): không trừ, không dời pos.
	p.account.Level = 4
	swErr(t, doSw(t, h, p, "swFastTravel", map[string]any{
		"district": "ben-song", "txId": "ft-2"}, swT0),
		"insufficient_cash", "fast travel thiếu tiền")
	if p.account.Cash != 5000 {
		t.Fatalf("thiếu tiền không được trừ phí, cash=%d", p.account.Cash)
	}
	// Đủ tiền: trừ đúng phí, pos = spawn ben-song (40,60).
	// Move trước để session không còn "lần đầu" khi kiểm tốc độ sau ft.
	swOK(t, doSw(t, h, p, "swMove", map[string]any{
		"x": -120.0, "z": -60.0, "anim": "idle", "seq": 1}, swT0), "move trước ft")
	p.account.Cash = 30000
	r := swOK(t, doSw(t, h, p, "swFastTravel", map[string]any{
		"district": "ben-song", "txId": "ft-3"}, swT0), "fast travel ok")
	x, z, district := swPos(t, r)
	if r["charged"] != int64(10000) || p.account.Cash != 20000 ||
		x != 40 || z != 60 || district != "ben-song" {
		t.Fatalf("fast travel sai: %v cash=%d pos=(%v,%v,%s)", r, p.account.Cash, x, z, district)
	}
	// Tx trùng: duplicate, không trừ phí lần 2.
	r = swOK(t, doSw(t, h, p, "swFastTravel", map[string]any{
		"district": "ben-song", "txId": "ft-3"}, swT0), "fast travel tx trùng")
	if r["duplicate"] != true || r["charged"] != int64(0) || p.account.Cash != 20000 {
		t.Fatalf("tx trùng không được trừ phí lại: %v cash=%d", r, p.account.Cash)
	}
	// Ngay sau fast travel: move gần spawn hợp lệ, teleport xa bị sửa
	// (tốc độ tính từ spawn, không phạt).
	r = swOK(t, doSw(t, h, p, "swMove", map[string]any{
		"x": 43.0, "z": 60.0, "anim": "walk", "seq": 2},
		swT0.Add(time.Second)), "move sau fast travel")
	if r["corrected"] != false {
		t.Fatalf("move gần spawn sau fast travel không được corrected: %v", r)
	}
	r = swOK(t, doSw(t, h, p, "swMove", map[string]any{
		"x": -150.0, "z": -110.0, "anim": "run", "seq": 3},
		swT0.Add(1100*time.Millisecond)), "teleport sau fast travel")
	if r["corrected"] != true {
		t.Fatalf("teleport sau fast travel phải corrected: %v", r)
	}
	// Khu lạ bị chặn.
	swErr(t, doSw(t, h, p, "swFastTravel", map[string]any{
		"district": "khu-ma", "txId": "ft-4"}, swT0),
		"unknown_district", "fast travel khu lạ")
}

func TestSwPersistenceRestart(t *testing.T) {
	h := swTestHub(t)
	p := swTestPlayer(h, "Giang", 100000, 4)

	swOK(t, doSw(t, h, p, "swMove", map[string]any{
		"x": 10.0, "z": 20.0, "district": "khu-chung-cu", "anim": "sit", "seq": 7}, swT0), "move trước restart")
	swOK(t, doSw(t, h, p, "swInteract", map[string]any{
		"kind": "gate", "id": "pho-co", "txId": "persist-exp"}, swT0), "khám phá trước restart")
	r := swOK(t, doSw(t, h, p, "swFastTravel", map[string]any{
		"district": "pho-di-bo", "txId": "persist-ft"}, swT0), "fast travel trước restart")
	if r["charged"] != int64(10000) {
		t.Fatalf("phí pho-di-bo phải 10000: %v", r)
	}

	// Restart: xả store trong bộ nhớ, hub + player mới cùng account
	// key, file STREET_WORLD_DATA_FILE giữ nguyên (env không đổi).
	swResetForTest()
	h2 := newHub(filepath.Join(t.TempDir(), "data2.json"))
	p2 := swTestPlayer(h2, "Giang", 120000, 4)
	r = swOK(t, doSw(t, h2, p2, "swState", nil, swT0.Add(time.Hour)), "swState sau restart")
	x, z, district := swPos(t, r)
	if x != 120 || z != 60 || district != "pho-di-bo" {
		t.Fatalf("pos bền sau restart phải spawn pho-di-bo (120,60), được (%v,%v,%s)", x, z, district)
	}
	if got := r["explored"].([]string); len(got) != 1 || got[0] != "pho-co" {
		t.Fatalf("explored bền sau restart sai: %v", got)
	}
	if r["quest"].(map[string]any)["done"] != 1 {
		t.Fatalf("quest bền sau restart sai: %v", r["quest"])
	}
	// Tx cũ sau restart vẫn duplicate: không thưởng/trừ lại.
	cash := p2.account.Cash
	r = swOK(t, doSw(t, h2, p2, "swInteract", map[string]any{
		"kind": "gate", "id": "pho-co", "txId": "persist-exp"}, swT0.Add(time.Hour)), "tx cũ sau restart")
	if r["duplicate"] != true || p2.account.Cash != cash {
		t.Fatalf("tx bền sau restart phải duplicate: %v cash=%d", r, p2.account.Cash)
	}
	r = swOK(t, doSw(t, h2, p2, "swFastTravel", map[string]any{
		"district": "pho-di-bo", "txId": "persist-ft"}, swT0.Add(time.Hour)), "ft tx cũ sau restart")
	if r["duplicate"] != true || p2.account.Cash != cash {
		t.Fatalf("ft tx bền sau restart phải duplicate: %v cash=%d", r, p2.account.Cash)
	}
}

func TestSwMoveRateLimitExemptFlatAndNested(t *testing.T) {
	h := swTestHub(t)
	p := swTestPlayer(h, "Ha", 100000, 1)

	// 40 swMove cùng thời điểm qua socialLocked: vượt trần social
	// chung 30/10s nhưng swMove được miễn như pvpInput.
	for i := 0; i < 40; i++ {
		r := swOK(t, doSw(t, h, p, "swMove", map[string]any{
			"x": float64(i) * 0.1, "z": 0.0, "anim": "walk", "seq": int64(i + 1)},
			swT0.Add(time.Duration(i)*100*time.Millisecond)), "move miễn rate limit")
		if r["reason"] == "rate_limit" {
			t.Fatalf("swMove lần %d bị rate_limit", i+1)
		}
	}
	// Trường phẳng (không payload): x/z/kind/id/txId ở cấp trên.
	h.mu.Lock()
	reply, _ := h.socialLocked(p, clientMsg{Action: "swInteract",
		Kind: "npc", ID: "npc-flat", TxID: "flat-1"}, swT0.Add(5*time.Second))
	h.mu.Unlock()
	if r := swOK(t, reply, "interact phẳng"); r["rewardCash"] != int64(2000) {
		t.Fatalf("interact trường phẳng phải thưởng 2000: %v", r)
	}
	// Payload lồng {payload:{...}} trong payload vẫn đọc được.
	r := swOK(t, doSw(t, h, p, "swInteract", map[string]any{
		"payload": map[string]any{"kind": "shop", "id": "shop-1", "txId": "nested-1"}},
		swT0.Add(6*time.Second)), "interact payload lồng")
	if r["rewardCash"] != int64(3000) {
		t.Fatalf("interact payload lồng phải thưởng 3000: %v", r)
	}
}
