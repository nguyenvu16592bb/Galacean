package main

import (
	"math"
	"testing"
	"time"
)

func TestVfxValidateWhitelistAndBounds(t *testing.T) {
	st := &vfxGateState{}
	now := time.Now()
	// combo-sss (9) sync được; hit (1) và qg-trail (12) không qua server.
	if _, reason := vfxValidate(st, 9, 1, 2, 0, 0, 2, now); reason != "" {
		t.Errorf("combo-sss bị từ chối: %s", reason)
	}
	if _, reason := vfxValidate(st, 1, 0, 1, 0, 0, 1, now); reason != "kind-not-sync" {
		t.Errorf("hit phải bị chặn khỏi server, got %s", reason)
	}
	if _, reason := vfxValidate(st, 12, 0, 1, 0, 0, 1, now); reason != "kind-not-sync" {
		t.Errorf("qg-trail phải bị chặn khỏi server, got %s", reason)
	}
	if _, reason := vfxValidate(st, 18, 100, 1, 0, 0, 1, now); reason != "out-of-bounds" {
		t.Errorf("ngoài biên phải bị chặn, got %s", reason)
	}
	if _, reason := vfxValidate(st, 18, math.NaN(), 1, 0, 0, 1, now); reason != "nan" {
		t.Errorf("NaN phải bị chặn, got %s", reason)
	}
	ev, reason := vfxValidate(st, 18, 1.26, 2.04, -0.26, 0, 99, now.Add(time.Second))
	if reason != "" || ev.Power != 3 || ev.X != 1.3 || ev.Z != -0.3 {
		t.Errorf("làm sạch gói sai: %+v %s", ev, reason)
	}
}

func TestVfxThrottle(t *testing.T) {
	st := &vfxGateState{}
	now := time.Now()
	// Cùng loại cách nhau <0,35s bị throttle.
	if _, r := vfxValidate(st, 18, 0, 1, 0, 0, 1, now); r != "" {
		t.Fatal(r)
	}
	if _, r := vfxValidate(st, 18, 0, 1, 0, 0, 1, now.Add(100*time.Millisecond)); r != "same-kind-throttle" {
		t.Errorf("cùng loại spam không bị throttle: %s", r)
	}
	// Trần 4 gói/s: 4 loại khác nhau qua, gói thứ 5 bị chặn.
	st2 := &vfxGateState{}
	for i, kind := range []int{9, 18, 19, 30} {
		if _, r := vfxValidate(st2, kind, 0, 1, 0, 0, 1, now.Add(time.Duration(i)*50*time.Millisecond)); r != "" {
			t.Fatalf("gói %d hợp lệ bị chặn: %s", i, r)
		}
	}
	if _, r := vfxValidate(st2, 27, 0, 1, 0, 0, 1, now.Add(250*time.Millisecond)); r != "rate-limit" {
		t.Errorf("gói thứ 5 trong 1s không bị chặn: %s", r)
	}
	// Sau 1s lại gửi được.
	if _, r := vfxValidate(st2, 27, 0, 1, 0, 0, 1, now.Add(1100*time.Millisecond)); r != "" {
		t.Errorf("sau 1s vẫn bị chặn: %s", r)
	}
}

func TestVfxRelayCrowd(t *testing.T) {
	// Cùng khu, gần: nhận. Khác khu / quá xa: không.
	if !vfxShouldRelay("street", "street", 5, 4, 18) {
		t.Error("level-up gần cùng khu phải relay")
	}
	if vfxShouldRelay("street", "market", 5, 4, 18) {
		t.Error("khác khu không được relay")
	}
	if vfxShouldRelay("street", "street", 25, 4, 18) {
		t.Error("quá 22m không được relay")
	}
	// Đông 32: priority thấp (double-jump 14) không phát, priority 2 chỉ
	// trong 14m, priority 3 tới 20m.
	if vfxShouldRelay("street", "street", 5, 32, 14) {
		t.Error("đông 32 vẫn phát effect priority thấp")
	}
	if !vfxShouldRelay("street", "street", 12, 32, 25) || vfxShouldRelay("street", "street", 18, 32, 25) {
		t.Error("đông 32 priority 2 phải giới hạn 14m")
	}
	if !vfxShouldRelay("street", "street", 19, 32, 30) {
		t.Error("đông 32 boss-die priority 3 phải tới 20m")
	}
}
