package main

// Test hướng dẫn tân thủ (tutorial_pro.go): tutState hình dạng,
// tutStep chặn nhảy cóc + idempotent + skip/làm lại, tutClaim thưởng
// 200.000đ + 50 XP đúng 1 lần/nhân vật (tx trùng + tx mới đều không
// nhân đôi), claim khi chưa đủ bước bị chặn, lưu bền
// TUTORIAL_DATA_FILE qua restart, nhân vật khác tiến trình riêng,
// characterId bịa không farm được, trần nhận/tài khoản chống xóa
// nhân vật tạo lại, dispatch tiền tố "tut" qua socialLocked.

import (
	"encoding/json"
	"path/filepath"
	"testing"
	"time"
)

// 2026-06-15 03:00 UTC = 10:00 VN.
var tutT0 = time.Date(2026, 6, 15, 3, 0, 0, 0, time.UTC)
var tutTick int

func tutTestHub(t *testing.T) *hub {
	t.Helper()
	t.Setenv("TUTORIAL_DATA_FILE", filepath.Join(t.TempDir(), "tutorial.json"))
	tutResetForTest()
	t.Cleanup(tutResetForTest)
	tutTick = 0
	return newHub(filepath.Join(t.TempDir(), "data.json"))
}

func tutTestPlayer(h *hub, name string, cash int64) *player {
	return addSocialPlayer(h, "p-"+name, "key-"+name, name, "street", cash)
}

// doTut đi qua socialLocked thật (dispatch + rate-limit); mỗi lần
// gọi tiến 1 giây để không chạm trần 30 action/10s.
func doTut(t *testing.T, h *hub, p *player, action string,
	payload map[string]any) map[string]any {
	t.Helper()
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	tutTick++
	h.mu.Lock()
	defer h.mu.Unlock()
	reply, _ := h.socialLocked(p, clientMsg{Action: action, Payload: raw},
		tutT0.Add(time.Duration(tutTick)*time.Second))
	return reply
}

func tutOK(t *testing.T, reply map[string]any, what string) map[string]any {
	t.Helper()
	if ok, _ := reply["ok"].(bool); !ok {
		t.Fatalf("%s phải ok, được %v", what, reply)
	}
	return reply
}

func tutErr(t *testing.T, reply map[string]any, reason, what string) map[string]any {
	t.Helper()
	if ok, _ := reply["ok"].(bool); ok || reply["reason"] != reason {
		t.Fatalf("%s phải lỗi %s, được %v", what, reason, reply)
	}
	return reply
}

func tutCompleteAll(t *testing.T, h *hub, p *player) {
	t.Helper()
	for _, step := range tutStepList {
		tutOK(t, doTut(t, h, p, "tutStep", map[string]any{"step": step}),
			"tutStep "+step)
	}
}

func TestTutStateShapeAndUnknown(t *testing.T) {
	h := tutTestHub(t)
	p := tutTestPlayer(h, "An", 100000)

	r := tutOK(t, doTut(t, h, p, "tutState", nil), "tutState")
	if r["total"] != 8 || r["doneCount"] != 0 || r["currentStep"] != "move" ||
		r["currentIndex"] != 0 || r["completed"] != false ||
		r["allDone"] != false || r["rewardClaimed"] != false ||
		r["claimable"] != false {
		t.Fatalf("tutState ban đầu sai: %v", r)
	}
	if r["rewardCash"] != tutRewardCash || r["rewardXp"] != tutRewardXP {
		t.Fatalf("thưởng công khai phải %dđ/%d XP: %v", tutRewardCash, tutRewardXP, r)
	}
	if r["characterId"] != "slot-1" {
		t.Fatalf("characterId phải là slot đang chơi slot-1: %v", r["characterId"])
	}
	steps, _ := r["steps"].([]map[string]any)
	if len(steps) != 8 || steps[0]["id"] != "move" || steps[7]["id"] != "quest" {
		t.Fatalf("steps phải đủ 8 theo thứ tự: %v", r["steps"])
	}
	tutErr(t, doTut(t, h, p, "tutFoo", nil), "unknown_action", "action lạ")
	tutErr(t, doTut(t, h, p, "tutStep", map[string]any{"step": "bay"}),
		"unknown_step", "bước lạ")
}

func TestTutStepOrderSkipRedo(t *testing.T) {
	h := tutTestHub(t)
	p := tutTestPlayer(h, "Binh", 100000)

	// Nhảy cóc: chưa move đã sell -> chặn, expected = move.
	r := tutErr(t, doTut(t, h, p, "tutStep", map[string]any{"step": "sell"}),
		"step_out_of_order", "nhảy cóc sell")
	if r["expected"] != "move" {
		t.Fatalf("expected phải move: %v", r)
	}
	// Claim khi chưa làm gì: chặn, thiếu đủ 8 bước.
	r = tutErr(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-early"}),
		"tutorial_incomplete", "claim sớm")
	if missing, _ := r["missingSteps"].([]string); len(missing) != 8 {
		t.Fatalf("missingSteps phải đủ 8: %v", r)
	}
	if p.account.Cash != 100000 {
		t.Fatalf("claim sớm không được cộng tiền: %d", p.account.Cash)
	}

	// Làm đúng thứ tự + ghi lại bước cũ idempotent.
	tutOK(t, doTut(t, h, p, "tutStep", map[string]any{"step": "move"}), "move")
	r = tutOK(t, doTut(t, h, p, "tutStep", map[string]any{"step": "move"}), "move lại")
	if r["duplicate"] != true || r["doneCount"] != 1 {
		t.Fatalf("ghi lại bước cũ phải duplicate, doneCount 1: %v", r)
	}
	// Skip sell rồi làm wholesale: không kẹt thứ tự.
	r = tutOK(t, doTut(t, h, p, "tutStep",
		map[string]any{"step": "sell", "skipped": true}), "skip sell")
	if r["currentStep"] != "wholesale" {
		t.Fatalf("skip sell xong currentStep phải wholesale: %v", r)
	}
	tutOK(t, doTut(t, h, p, "tutStep", map[string]any{"step": "wholesale"}), "wholesale")
	// Làm lại bước đã skip: done thắng skipped.
	r = tutOK(t, doTut(t, h, p, "tutStep", map[string]any{"step": "sell"}), "làm lại sell")
	if r["doneCount"] != 3 || len(r["skippedSteps"].([]string)) != 0 {
		t.Fatalf("làm lại sell phải done 3, hết skipped: %v", r)
	}
}

func TestTutClaimOnceIdempotent(t *testing.T) {
	h := tutTestHub(t)
	p := tutTestPlayer(h, "Cuong", 100000)
	tutCompleteAll(t, h, p)

	r := tutOK(t, doTut(t, h, p, "tutState", nil), "tutState đủ bước")
	if r["allDone"] != true || r["claimable"] != true || r["completed"] != true {
		t.Fatalf("đủ 8 bước phải claimable: %v", r)
	}
	// Claim thiếu txId bị chặn, không cộng tiền.
	tutErr(t, doTut(t, h, p, "tutClaim", nil), "tx_required", "claim thiếu txId")
	if p.account.Cash != 100000 {
		t.Fatalf("claim thiếu txId không được cộng tiền: %d", p.account.Cash)
	}

	r = tutOK(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-claim-1"}), "claim")
	if r["claimedCash"] != tutRewardCash || r["claimedXp"] != tutRewardXP ||
		r["rewardClaimed"] != true || r["claimable"] != false {
		t.Fatalf("claim phải thưởng %dđ/%d XP: %v", tutRewardCash, tutRewardXP, r)
	}
	if p.account.Cash != 100000+tutRewardCash {
		t.Fatalf("ví phải +%d: %d", tutRewardCash, p.account.Cash)
	}
	if r["cash"] != p.account.Cash || r["xp"] != p.account.XP {
		t.Fatalf("reply phải khớp ví account: %v", r)
	}

	// Cùng txId gửi lại: duplicate, không nhân đôi.
	r = tutOK(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-claim-1"}),
		"claim trùng txId")
	if r["duplicate"] != true || r["claimedCash"] != int64(0) {
		t.Fatalf("claim trùng txId phải duplicate thưởng 0: %v", r)
	}
	// TxId mới cũng không nhân đôi.
	r = tutOK(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-claim-2"}),
		"claim txId mới")
	if r["alreadyClaimed"] != true || r["claimedCash"] != int64(0) {
		t.Fatalf("claim lần 2 phải alreadyClaimed thưởng 0: %v", r)
	}
	if p.account.Cash != 100000+tutRewardCash {
		t.Fatalf("claim trùng không được nhân đôi tiền: %d", p.account.Cash)
	}
}

func TestTutSkipAllThenRedoClaim(t *testing.T) {
	h := tutTestHub(t)
	p := tutTestPlayer(h, "Dung", 50000)

	r := tutOK(t, doTut(t, h, p, "tutSkip", nil), "tutSkip")
	if r["completed"] != true || r["allDone"] != false || r["claimable"] != false {
		t.Fatalf("skip toàn bộ: completed nhưng chưa allDone/claimable: %v", r)
	}
	tutErr(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-skip"}),
		"tutorial_incomplete", "claim sau skip")
	if p.account.Cash != 50000 {
		t.Fatalf("skip không được thưởng: %d", p.account.Cash)
	}
	// Làm lại đủ 8 bước qua menu: nhận thưởng bình thường.
	tutCompleteAll(t, h, p)
	r = tutOK(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-redo"}),
		"claim sau làm lại")
	if r["claimedCash"] != tutRewardCash || p.account.Cash != 50000+tutRewardCash {
		t.Fatalf("làm lại đủ bước phải nhận thưởng: %v cash=%d", r, p.account.Cash)
	}
}

func TestTutPersistenceRestart(t *testing.T) {
	h := tutTestHub(t)
	p := tutTestPlayer(h, "Em", 70000)
	tutOK(t, doTut(t, h, p, "tutStep", map[string]any{"step": "move"}), "move")
	tutOK(t, doTut(t, h, p, "tutStep", map[string]any{"step": "sell"}), "sell")

	// Restart giữa chừng: tiến trình còn nguyên.
	tutResetForTest()
	r := tutOK(t, doTut(t, h, p, "tutState", nil), "tutState sau restart")
	if r["doneCount"] != 2 || r["currentStep"] != "wholesale" {
		t.Fatalf("restart phải giữ tiến trình 2/8: %v", r)
	}
	for _, step := range tutStepList[2:] {
		tutOK(t, doTut(t, h, p, "tutStep", map[string]any{"step": step}), "step "+step)
	}
	tutOK(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-restart"}), "claim")
	cashAfter := p.account.Cash

	// Restart sau claim: cờ đã nhận còn, claim lại không nhân đôi.
	tutResetForTest()
	r = tutOK(t, doTut(t, h, p, "tutState", nil), "tutState sau restart 2")
	if r["rewardClaimed"] != true || r["allDone"] != true {
		t.Fatalf("restart phải giữ cờ đã nhận thưởng: %v", r)
	}
	r = tutOK(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-restart"}),
		"claim lại sau restart")
	if r["claimedCash"] != int64(0) || p.account.Cash != cashAfter {
		t.Fatalf("claim sau restart không được nhân đôi: %v cash=%d", r, p.account.Cash)
	}
}

func TestTutPerCharacterAndAntiFarm(t *testing.T) {
	h := tutTestHub(t)
	p := tutTestPlayer(h, "Phuc", 0)

	// characterId bịa: server vẫn dùng slot đang chơi, không tạo
	// tiến trình riêng để farm.
	r := tutOK(t, doTut(t, h, p, "tutState",
		map[string]any{"characterId": "fake-999"}), "tutState characterId bịa")
	if r["characterId"] != "slot-1" || r["characterMismatch"] != true {
		t.Fatalf("characterId bịa phải về slot-1 + mismatch: %v", r)
	}

	// Nhân vật 1 nhận thưởng; chuyển slot-2 là tiến trình mới,
	// nhận thưởng riêng của nhân vật đó.
	tutCompleteAll(t, h, p)
	tutOK(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-slot1"}), "claim slot-1")
	p.account.ActiveSlot = "slot-2"
	r = tutOK(t, doTut(t, h, p, "tutState", nil), "tutState slot-2")
	if r["characterId"] != "slot-2" || r["doneCount"] != 0 ||
		r["rewardClaimed"] != false {
		t.Fatalf("slot-2 phải tiến trình mới: %v", r)
	}
	tutCompleteAll(t, h, p)
	tutOK(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-slot2"}), "claim slot-2")
	if p.account.Cash != 2*tutRewardCash {
		t.Fatalf("2 nhân vật phải nhận 2 lần thưởng: %d", p.account.Cash)
	}

	// Trần/tài khoản: nhận đủ maxSaveSlots lần thì slot mới (xóa
	// nhân vật tạo lại) cũng không nhận thêm.
	for i := 3; i <= maxSaveSlots; i++ {
		p.account.ActiveSlot = "slot-x" + string(rune('0'+i))
		tutCompleteAll(t, h, p)
		tutOK(t, doTut(t, h, p, "tutClaim",
			map[string]any{"txId": "tx-slot-x" + string(rune('0'+i))}), "claim slot phụ")
	}
	cashCapped := p.account.Cash
	p.account.ActiveSlot = "slot-farm"
	tutCompleteAll(t, h, p)
	tutErr(t, doTut(t, h, p, "tutClaim", map[string]any{"txId": "tx-farm"}),
		"reward_limit", "claim vượt trần tài khoản")
	if p.account.Cash != cashCapped {
		t.Fatalf("vượt trần không được cộng tiền: %d", p.account.Cash)
	}
}
