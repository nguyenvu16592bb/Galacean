package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// Auto-save: retry cùng opId không tăng rev (idempotency).
func TestAutoSaveOpIDIdempotent(t *testing.T) {
	h, p := saveTestHub(t)
	blob := map[string]any{"name": "Tester", "questsClaimed": []any{"1:a"}}
	res := callSave(t, h, p, "saveSync", map[string]any{
		"rev": 0, "opId": "op-1", "blob": blob, "note": "quest"})
	if res["ok"] != true || res["duplicate"] != false {
		t.Fatalf("sync đầu: %v", res)
	}
	rev := p.account.SaveRev
	res = callSave(t, h, p, "saveSync", map[string]any{
		"rev": rev, "opId": "op-1", "blob": blob, "note": "quest"})
	if res["duplicate"] != true || p.account.SaveRev != rev {
		t.Fatalf("retry cùng opId phải duplicate, rev giữ nguyên: %v rev=%d", res, p.account.SaveRev)
	}
}

// Auto-save: blob schema cũ v1 tự migration lên v3, giữ dữ liệu.
func TestAutoSaveMigrationOldBlob(t *testing.T) {
	h, p := saveTestHub(t)
	blob := map[string]any{"name": "Tester", "schemaVersion": 1,
		"questsClaimed": []any{"1:old"}, "cash": 123}
	res := callSave(t, h, p, "saveSync", map[string]any{"rev": 0, "opId": "op-mig", "blob": blob})
	if res["ok"] != true || res["schemaVersion"] != saveSchemaVersion {
		t.Fatalf("sync migration: %v", res)
	}
	var stored map[string]any
	if err := json.Unmarshal(p.account.SaveBlob, &stored); err != nil {
		t.Fatal(err)
	}
	if int(stored["schemaVersion"].(float64)) != saveSchemaVersion {
		t.Fatalf("blob chưa lên schema mới: %v", stored["schemaVersion"])
	}
	if stored["settings"] == nil || stored["slotId"] == nil {
		t.Fatalf("migration thiếu mặc định: %v", stored)
	}
	quests := stored["questsClaimed"].([]any)
	if len(quests) != 1 || quests[0] != "1:old" {
		t.Fatalf("migration mất nhiệm vụ cũ: %v", quests)
	}
}

// Sao lưu tự động xoay vòng: giữ tối đa maxAutoBackups, mốc mới nhất còn.
func TestAutoBackupRotation(t *testing.T) {
	_, p := saveTestHub(t)
	acc := p.account
	now := time.Now()
	for i := 0; i < maxAutoBackups+4; i++ {
		acc.Cash = int64(1000 + i)
		if !acc.autoBackupLocked(now.Add(time.Duration(i)*time.Minute), true) {
			t.Fatalf("autoBackup %d không chụp", i)
		}
	}
	auto := 0
	var lastCash int64
	for _, s := range acc.Slots {
		if s.Auto {
			auto++
			lastCash = s.Cash
		}
	}
	if auto != maxAutoBackups {
		t.Fatalf("xoay vòng giữ %d bản, muốn %d", auto, maxAutoBackups)
	}
	if lastCash != int64(1000+maxAutoBackups+3) {
		t.Fatalf("mốc mới nhất cash=%d", lastCash)
	}
	// Chưa tới mốc 5 phút và không force: không chụp thêm.
	if acc.autoBackupLocked(now.Add(time.Duration(maxAutoBackups+3)*time.Minute), false) {
		t.Fatal("chụp dày hơn mốc tối thiểu")
	}
}

// Push saveUpdated chỉ tới tab/máy khác cùng tài khoản.
func TestSavePushToOtherSessionsOnly(t *testing.T) {
	h, p := saveTestHub(t)
	other := &player{id: "p2", name: "Tester", account: p.account, accountKey: "k1", hello: true}
	strangerAcc := newAccount("Người Lạ", 1)
	stranger := &player{id: "p3", name: "Người Lạ", account: strangerAcc, accountKey: "k2", hello: true}
	h.players["p1"] = p
	h.players["p2"] = other
	h.players["p3"] = stranger
	pushes := h.savePushLocked(p, "tx:earn")
	if len(pushes) != 1 || len(pushes[0].to) != 1 || pushes[0].to[0] != other {
		t.Fatalf("push phải chỉ tới tab khác cùng tài khoản: %+v", pushes)
	}
	if !strings.Contains(string(pushes[0].payload), `"event":"saveUpdated"`) {
		t.Fatalf("payload thiếu event saveUpdated: %s", pushes[0].payload)
	}
}
