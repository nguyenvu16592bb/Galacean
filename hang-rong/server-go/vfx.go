package main

// vfx.go — Validate + throttle sự kiện VFX đồng bộ (giai đoạn 1: module +
// test riêng, CHƯA nối dispatch — xem docs/qinggong-vfx/INTEGRATION.md).
// Client gửi {type:"vfx", kind, x, y, z, yaw, power} chỉ cho effect lớn
// (lên cấp/combo hạng cao/boss/PvP/quà/tiền...); server kiểm whitelist,
// giới hạn 4 gói/s/người + cùng loại cách nhau 0,35s, rồi phát lại cho
// người cùng khu trong 22m (đông 32: chỉ priority cao đi xa). Effect nhỏ
// (hit/combo D-C/vệt gió/khói xe) không qua server — client tự dựng tại
// chỗ, presence y/qg đã đủ để người khác thấy vệt kinh công.

import (
	"math"
	"time"
)

// Mã kind khớp VFX_CODE trong src/world/vfx-config.ts (thứ tự khai báo).
// Chỉ kind sync=true mới có trong bảng này.
var vfxSyncKinds = map[int]int{ // kind -> priority 0..3
	2:  2, // crit
	6:  2, // combo-a
	7:  3, // combo-s
	8:  3, // combo-ss
	9:  3, // combo-sss
	10: 2, // skill
	11: 3, // ultimate
	14: 1, // double-jump
	18: 3, // level-up
	19: 3, // title
	20: 2, // aura-burst
	22: 2, // money-fly
	24: 1, // sell
	25: 2, // gift
	26: 2, // pvp-hit
	27: 3, // pvp-ko
	28: 3, // boss-spawn
	29: 2, // boss-hit
	30: 3, // boss-die
	34: 2, // heal
	36: 2, // parry
	37: 3, // ko
}

const (
	vfxRateMax       = 4 // gói/giây/người
	vfxSameKindGap   = 350 * time.Millisecond
	vfxRelayRadius   = 22.0
	vfxCrowdFullDist = 14.0
)

// vfxGateState: trạng thái throttle mỗi player (thêm vào struct player
// khi tích hợp).
type vfxGateState struct {
	window     []time.Time
	lastByKind map[int]time.Time
}

type vfxEvent struct {
	Kind  int     `json:"kind"`
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	Z     float64 `json:"z"`
	Yaw   float64 `json:"yaw"`
	Power int     `json:"power"`
}

// vfxValidate kiểm 1 gói VFX: whitelist, biên thế giới, power kẹp 0..3,
// throttle. Trả event đã làm sạch (vị trí làm tròn 0,1m) hoặc lý do từ chối.
func vfxValidate(st *vfxGateState, kind int, x, y, z, yaw float64, power int, now time.Time) (vfxEvent, string) {
	if _, ok := vfxSyncKinds[kind]; !ok {
		return vfxEvent{}, "kind-not-sync"
	}
	if math.IsNaN(x) || math.IsNaN(y) || math.IsNaN(z) || math.IsNaN(yaw) ||
		math.IsInf(x, 0) || math.IsInf(y, 0) || math.IsInf(z, 0) {
		return vfxEvent{}, "nan"
	}
	if math.Abs(x) > 32 || math.Abs(z) > 14 || y < -0.5 || y > 14 {
		return vfxEvent{}, "out-of-bounds"
	}
	if st.lastByKind == nil {
		st.lastByKind = map[int]time.Time{}
	}
	if last, seen := st.lastByKind[kind]; seen && now.Sub(last) < vfxSameKindGap {
		return vfxEvent{}, "same-kind-throttle"
	}
	kept := st.window[:0]
	for _, t := range st.window {
		if now.Sub(t) < time.Second {
			kept = append(kept, t)
		}
	}
	st.window = kept
	if len(st.window) >= vfxRateMax {
		return vfxEvent{}, "rate-limit"
	}
	st.window = append(st.window, now)
	st.lastByKind[kind] = now
	r1 := func(v float64) float64 { return math.Round(v*10) / 10 }
	if power < 0 {
		power = 0
	}
	if power > 3 {
		power = 3
	}
	return vfxEvent{
		Kind: kind, X: r1(x), Y: r1(y), Z: r1(z),
		Yaw: math.Round(normalizeYaw(yaw)*100) / 100, Power: power,
	}, ""
}

// vfxShouldRelay: người xem có nhận effect này không — cùng khu, trong bán
// kính; đông >24 người chỉ priority 3 đi xa 20m, priority 2 trong 14m,
// priority thấp hơn không phát (client gần vẫn tự thấy qua presence).
func vfxShouldRelay(senderArea, viewerArea string, dist float64, crowd, kind int) bool {
	priority, ok := vfxSyncKinds[kind]
	if !ok || senderArea != viewerArea || dist > vfxRelayRadius {
		return false
	}
	if crowd > 24 {
		if priority >= 3 {
			return dist <= 20
		}
		return priority >= 2 && dist <= vfxCrowdFullDist
	}
	if crowd > 16 && priority < 1 && dist > 10 {
		return false
	}
	return true
}
