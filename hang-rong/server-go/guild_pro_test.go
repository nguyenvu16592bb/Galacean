package main

// Test Bang hội + Cờ bang (guild_pro.go): tạo/cờ/nhãn presence, gia
// nhập mở/đơn/mời, chức vụ+quyền, quỹ đóng/rút+idempotency, kho bang,
// nhiệm vụ/phúc lợi/trụ sở, kỷ luật/kick/cấm, chat/thông báo, xếp
// hạng, chiến bang/tranh khu, giải tán/đổi tên, đồng bộ guild cũ +
// socGuildPro, lưu bền file riêng.

import (
	"encoding/json"
	"path/filepath"
	"testing"
	"time"
)

func gdTestHub(t *testing.T) *hub {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("GUILD_DATA_FILE", filepath.Join(dir, "guild.json"))
	t.Setenv("SOCIAL_DATA_FILE", filepath.Join(dir, "social.json"))
	reset := func() {
		gdResetForTest()
		socMu.Lock()
		socData = nil
		socMu.Unlock()
	}
	reset()
	t.Cleanup(reset)
	return newHub(filepath.Join(dir, "data.json"))
}

func gdPlayer(h *hub, name string, cash int64, level int) *player {
	acc := newAccount(name, 1)
	acc.Cash = cash
	acc.Level = level
	acc.NameSeq = int64(len(h.accounts) + 1)
	h.accounts["key-"+name] = acc
	p := &player{id: "p-" + name, name: name, account: acc, hello: true,
		area: "street"}
	h.players[p.id] = p
	return p
}

var gdTxSeq int

func doGd(t *testing.T, h *hub, p *player, action string,
	payload map[string]any) (map[string]any, []outMsg) {
	t.Helper()
	if payload == nil {
		payload = map[string]any{}
	}
	if _, has := payload["txId"]; !has && gdTxRequired[action] {
		gdTxSeq++
		payload["txId"] = "tx-test-" + itoa(gdTxSeq)
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.guildLocked(p, clientMsg{Action: action, Payload: raw}, time.Now())
}

func gdOK(t *testing.T, reply map[string]any, what string) map[string]any {
	t.Helper()
	if ok, _ := reply["ok"].(bool); !ok {
		t.Fatalf("%s phải ok, được %v", what, reply)
	}
	return reply
}

func gdFail(t *testing.T, reply map[string]any, reason, what string) {
	t.Helper()
	if ok, _ := reply["ok"].(bool); ok || reply["reason"] != reason {
		t.Fatalf("%s phải fail %s, được %v", what, reason, reply)
	}
}

func gdGuildOf(t *testing.T, reply map[string]any) map[string]any {
	t.Helper()
	g, ok := reply["guild"].(map[string]any)
	if !ok {
		t.Fatalf("reply thiếu guild: %v", reply)
	}
	return g
}

// Tạo bang + cờ + presence summary + đồng bộ guild cũ/account.Guild.
func TestGdCreateFlagPresenceSync(t *testing.T) {
	h := gdTestHub(t)
	an := gdPlayer(h, "An", 2000000, 30)
	reply, pushes := doGd(t, h, an, "gdCreate", map[string]any{
		"name": "Hội Chợ Lớn",
		"flag": map[string]any{"color": "#1565c0", "color2": "#f9a825",
			"emblem": "dragon", "border": "thin", "pattern": "stripe",
			"showBack": true},
	})
	gdOK(t, reply, "gdCreate")
	if an.account.Cash != 2000000-guildCreateCost {
		t.Fatalf("phí tạo bang sai: cash=%d", an.account.Cash)
	}
	if an.account.Guild != "Hội Chợ Lớn" || h.guilds["Hội Chợ Lớn"] == nil {
		t.Fatalf("account.Guild/guild cũ không đồng bộ: %q", an.account.Guild)
	}
	g := gdGuildOf(t, reply)
	if g["level"].(int) != 1 || g["myRole"] != "leader" {
		t.Fatalf("guild view sai: %v", g)
	}
	if len(pushes) == 0 {
		t.Fatal("tạo bang phải push gdPresence cho người online")
	}
	// Presence summary cho nhãn/cờ sau lưng.
	h.mu.Lock()
	summary := h.gdPresenceSummaryLocked(an.account)
	h.mu.Unlock()
	if summary == nil || summary["name"] != "Hội Chợ Lớn" ||
		summary["emblemIcon"] != "🐉" || summary["role"] != "leader" {
		t.Fatalf("presence summary sai: %v", summary)
	}
	// Cờ viền khóa theo cấp: cấp 1 không dùng được viền gold (Lv10).
	reply, _ = doGd(t, h, an, "gdFlagSet", map[string]any{
		"flag": map[string]any{"color": "#1565c0", "color2": "#f9a825",
			"emblem": "dragon", "border": "gold", "pattern": "stripe",
			"showBack": true}})
	gdFail(t, reply, "flag_border_locked", "viền khóa cấp")
	// Đổi cờ hợp lệ: trừ quỹ (quỹ 0 -> fund_low), góp quỹ trước.
	reply, _ = doGd(t, h, an, "gdDonate", map[string]any{"amount": 100000})
	gdOK(t, reply, "gdDonate")
	reply, pushes = doGd(t, h, an, "gdFlagSet", map[string]any{
		"flag": map[string]any{"color": "#2e7d32", "color2": "#f5f5f5",
			"emblem": "lotus", "border": "thin", "pattern": "plain",
			"showBack": false}})
	gdOK(t, reply, "gdFlagSet")
	if h.guilds["Hội Chợ Lớn"].Color != "#2e7d32" {
		t.Fatal("guild cũ Color không gương theo cờ mới")
	}
	if h.guilds["Hội Chợ Lớn"].Fund != 100000-gdFlagEditCost {
		t.Fatalf("quỹ sau đổi cờ sai: %d", h.guilds["Hội Chợ Lớn"].Fund)
	}
	foundFlagPush := false
	for _, push := range pushes {
		if len(push.payload) > 0 &&
			json.Valid(push.payload) &&
			containsStr([]string{string(push.payload)}, string(push.payload)) &&
			len(push.to) > 0 {
			var decoded map[string]any
			_ = json.Unmarshal(push.payload, &decoded)
			if decoded["event"] == "gdFlagChanged" {
				foundFlagPush = true
			}
		}
	}
	if !foundFlagPush {
		t.Fatal("đổi cờ phải push gdFlagChanged cho thành viên")
	}
	// Tên trùng không phân biệt hoa thường + đã có bang.
	binh := gdPlayer(h, "Bình", 2000000, 10)
	reply, _ = doGd(t, h, binh, "gdCreate", map[string]any{"name": "hội chợ lớn"})
	gdFail(t, reply, "name_taken", "tên trùng")
	reply, _ = doGd(t, h, an, "gdCreate", map[string]any{"name": "Bang Khác"})
	gdFail(t, reply, "already_in_guild", "đã có bang")
}

// Gia nhập: bang mở vào thẳng, bang apply qua đơn duyệt/từ chối,
// mời + chấp nhận/từ chối, cấp tối thiểu, cấm.
func TestGdJoinApplyInvite(t *testing.T) {
	h := gdTestHub(t)
	an := gdPlayer(h, "An", 5000000, 30)
	binh := gdPlayer(h, "Bình", 100000, 10)
	cuong := gdPlayer(h, "Cường", 100000, 3)
	dung := gdPlayer(h, "Dung", 100000, 20)
	gdOK(t, mustGd(t, h, an, "gdCreate", map[string]any{
		"name": "Bang Mở", "joinMode": "open"}), "create open")
	gdOK(t, mustGd(t, h, binh, "gdJoin", map[string]any{"name": "Bang Mở"}), "join open")
	if binh.account.Guild != "Bang Mở" {
		t.Fatal("join open không đồng bộ account.Guild")
	}
	// Cài đặt: chuyển apply + cấp tối thiểu 5.
	gdOK(t, mustGd(t, h, an, "gdSettings", map[string]any{
		"joinMode": "apply", "minLevel": 5}), "settings")
	reply, _ := doGd(t, h, cuong, "gdApply", map[string]any{"name": "Bang Mở"})
	gdFail(t, reply, "level_low", "cấp thấp xin vào")
	reply, _ = doGd(t, h, dung, "gdJoin", map[string]any{"name": "Bang Mở"})
	gdFail(t, reply, "need_apply", "bang apply không vào thẳng")
	reply, _ = doGd(t, h, dung, "gdApply", map[string]any{
		"name": "Bang Mở", "text": "Cho em vào với"})
	gdOK(t, reply, "apply")
	appID := reply["applicationId"].(string)
	// Thành viên thường không duyệt được.
	reply, _ = doGd(t, h, binh, "gdApplyRespond", map[string]any{
		"id": appID, "accept": true})
	gdFail(t, reply, "no_permission", "member duyệt đơn")
	gdOK(t, mustGd(t, h, an, "gdApplyRespond", map[string]any{
		"id": appID, "accept": true}), "leader duyệt")
	if dung.account.Guild != "Bang Mở" {
		t.Fatal("duyệt đơn không vào bang")
	}
	// Mời + từ chối, mời lại + chấp nhận.
	em := gdPlayer(h, "Em", 100000, 20)
	gdOK(t, mustGd(t, h, an, "gdInvite", map[string]any{"target": "Em"}), "invite")
	reply, _ = doGd(t, h, em, "gdInviteRespond", map[string]any{
		"name": "Bang Mở", "accept": false})
	gdOK(t, reply, "decline invite")
	if em.account.Guild != "" {
		t.Fatal("từ chối mời mà vẫn vào bang")
	}
	gdOK(t, mustGd(t, h, an, "gdInvite", map[string]any{"target": "Em"}), "invite 2")
	gdOK(t, mustGd(t, h, em, "gdInviteRespond", map[string]any{
		"name": "Bang Mở", "accept": true}), "accept invite")
	if em.account.Guild != "Bang Mở" {
		t.Fatal("chấp nhận mời không vào bang")
	}
	// Thông báo mời/đơn nằm trong gdNotifyList.
	reply, _ = doGd(t, h, em, "gdNotifyList", nil)
	gdOK(t, reply, "notify list")
	if len(reply["notifies"].([]*gdNotify)) == 0 {
		t.Fatal("thiếu thông báo mời bang")
	}
}

func mustGd(t *testing.T, h *hub, p *player, action string,
	payload map[string]any) map[string]any {
	t.Helper()
	reply, _ := doGd(t, h, p, action, payload)
	return reply
}

// Chức vụ + quyền + kỷ luật/kick/cấm + chuyển bang chủ.
func TestGdRolesDisciplineKick(t *testing.T) {
	h := gdTestHub(t)
	an := gdPlayer(h, "An", 5000000, 50)
	binh := gdPlayer(h, "Bình", 100000, 30)
	cuong := gdPlayer(h, "Cường", 100000, 30)
	dung := gdPlayer(h, "Dung", 100000, 30)
	gdOK(t, mustGd(t, h, an, "gdCreate", map[string]any{
		"name": "Bang Quyền", "joinMode": "open"}), "create")
	for _, p := range []*player{binh, cuong, dung} {
		gdOK(t, mustGd(t, h, p, "gdJoin", map[string]any{"name": "Bang Quyền"}), "join")
	}
	gdOK(t, mustGd(t, h, an, "gdRoleSet", map[string]any{
		"target": "Bình", "role": "vice"}), "bổ nhiệm phó")
	// Phó bổ nhiệm tinh anh được, tạo phó khác thì không.
	gdOK(t, mustGd(t, h, binh, "gdRoleSet", map[string]any{
		"target": "Cường", "role": "elite"}), "phó bổ nhiệm tinh anh")
	reply, _ := doGd(t, h, binh, "gdRoleSet", map[string]any{
		"target": "Dung", "role": "vice"})
	gdFail(t, reply, "no_permission", "phó tạo phó")
	// Tinh anh không kick được, phó kick thành viên được + cấm 24h.
	reply, _ = doGd(t, h, cuong, "gdKick", map[string]any{"target": "Dung"})
	gdFail(t, reply, "no_permission", "tinh anh kick")
	// Kỷ luật: cảnh cáo 3 lần -> cấm chat 1h; mute trực tiếp.
	for i := 0; i < 3; i++ {
		gdOK(t, mustGd(t, h, binh, "gdDiscipline", map[string]any{
			"target": "Dung", "kind": "warn"}), "warn")
	}
	reply, _ = doGd(t, h, dung, "gdChat", map[string]any{"text": "alo"})
	gdFail(t, reply, "muted", "chat khi bị cấm")
	gdOK(t, mustGd(t, h, binh, "gdDiscipline", map[string]any{
		"target": "Dung", "kind": "unmute"}), "unmute")
	gdOK(t, mustGd(t, h, dung, "gdChat", map[string]any{"text": "alo bang"}), "chat")
	reply, _ = doGd(t, h, dung, "gdChatList", nil)
	if len(reply["chat"].([]*gdChatMsg)) != 1 {
		t.Fatalf("chat bang không lưu: %v", reply)
	}
	gdOK(t, mustGd(t, h, binh, "gdKick", map[string]any{
		"target": "Dung", "reason": "phá bang"}), "kick")
	if dung.account.Guild != "" {
		t.Fatal("kick không gỡ account.Guild")
	}
	reply, _ = doGd(t, h, dung, "gdJoin", map[string]any{"name": "Bang Quyền"})
	gdFail(t, reply, "banned", "vào lại khi đang cấm")
	// Bang chủ rời khi còn thành viên -> phải chuyển quyền trước.
	reply, _ = doGd(t, h, an, "gdLeave", nil)
	gdFail(t, reply, "transfer_first", "bang chủ rời thẳng")
	gdOK(t, mustGd(t, h, an, "gdTransferLeader", map[string]any{
		"target": "Bình"}), "chuyển bang chủ")
	if h.guilds["Bang Quyền"].Leader != "Bình" {
		t.Fatal("guild cũ Leader không đồng bộ")
	}
	gdOK(t, mustGd(t, h, an, "gdLeave", nil), "cựu bang chủ rời")
	if an.account.Guild != "" {
		t.Fatal("rời bang không gỡ account.Guild")
	}
}

// Quỹ: đóng góp + EXP/cấp, rút theo quyền/trần, idempotency txId,
// tx_required, nhật ký + lịch sử đóng góp.
func TestGdFundWithdrawIdempotency(t *testing.T) {
	h := gdTestHub(t)
	an := gdPlayer(h, "An", 50000000, 50)
	binh := gdPlayer(h, "Bình", 10000000, 30)
	gdOK(t, mustGd(t, h, an, "gdCreate", map[string]any{
		"name": "Bang Quỹ", "joinMode": "open"}), "create")
	gdOK(t, mustGd(t, h, binh, "gdJoin", map[string]any{"name": "Bang Quỹ"}), "join")
	// Thiếu txId -> tx_required (gọi thẳng không qua doGd tự thêm).
	raw, _ := json.Marshal(map[string]any{"amount": 100000})
	h.mu.Lock()
	reply, _ := h.guildLocked(an, clientMsg{Action: "gdDonate", Payload: raw},
		time.Now())
	h.mu.Unlock()
	gdFail(t, reply, "tx_required", "donate thiếu txId")
	// Đóng góp + gửi lại cùng txId không trừ lần hai.
	reply, _ = doGd(t, h, an, "gdDonate", map[string]any{
		"amount": 10000000, "txId": "donate-1"})
	gdOK(t, reply, "donate")
	cashAfter := an.account.Cash
	reply, _ = doGd(t, h, an, "gdDonate", map[string]any{
		"amount": 10000000, "txId": "donate-1"})
	if reply["duplicate"] != true || an.account.Cash != cashAfter {
		t.Fatalf("idempotency donate hỏng: %v cash=%d", reply, an.account.Cash)
	}
	if h.guilds["Bang Quỹ"].Fund != 10000000 {
		t.Fatalf("quỹ sai: %d", h.guilds["Bang Quỹ"].Fund)
	}
	// EXP 10000 -> cấp bang > 1 (cấp 8 cần ~8.6k EXP tích lũy).
	reply, _ = doGd(t, h, an, "gdMy", nil)
	if gdGuildOf(t, reply)["level"].(int) < 5 {
		t.Fatalf("cấp bang không tăng theo EXP: %v", gdGuildOf(t, reply)["level"])
	}
	// Thành viên thường không rút quỹ; phó rút trong trần ngày/trần %.
	reply, _ = doGd(t, h, binh, "gdFundWithdraw", map[string]any{"amount": 100000})
	gdFail(t, reply, "no_permission", "member rút quỹ")
	gdOK(t, mustGd(t, h, an, "gdRoleSet", map[string]any{
		"target": "Bình", "role": "vice"}), "phó")
	reply, _ = doGd(t, h, binh, "gdFundWithdraw", map[string]any{"amount": 6000000})
	gdFail(t, reply, "withdraw_cap", "phó rút >50% quỹ")
	gdOK(t, mustGd(t, h, binh, "gdFundWithdraw", map[string]any{
		"amount": 1000000, "reason": "mua hàng bang"}), "phó rút hợp lệ")
	if h.guilds["Bang Quỹ"].Fund != 9000000 {
		t.Fatalf("quỹ sau rút sai: %d", h.guilds["Bang Quỹ"].Fund)
	}
	// Nhật ký quỹ + lịch sử đóng góp của An.
	reply, _ = doGd(t, h, an, "gdHistory", map[string]any{"kind": "fund"})
	gdOK(t, reply, "history")
	if len(reply["logs"].([]map[string]any)) < 2 {
		t.Fatalf("nhật ký quỹ thiếu: %v", reply["logs"])
	}
	reply, _ = doGd(t, h, an, "gdContribHistory", map[string]any{"target": "An"})
	if len(reply["logs"].([]map[string]any)) == 0 {
		t.Fatal("lịch sử đóng góp trống")
	}
}

// Kho bang gửi/lấy + trần ngày + gương socGuildPro.
func TestGdWarehouseSocMirror(t *testing.T) {
	h := gdTestHub(t)
	an := gdPlayer(h, "An", 5000000, 50)
	binh := gdPlayer(h, "Bình", 100000, 30)
	an.account.Inventory["tra-da"] = 100
	binh.account.Inventory["tra-da"] = 50
	gdOK(t, mustGd(t, h, an, "gdCreate", map[string]any{
		"name": "Bang Kho", "joinMode": "open"}), "create")
	gdOK(t, mustGd(t, h, binh, "gdJoin", map[string]any{"name": "Bang Kho"}), "join")
	gdOK(t, mustGd(t, h, an, "gdWarehouseDeposit", map[string]any{
		"itemId": "tra-da", "qty": 60}), "gửi kho")
	if an.account.Inventory["tra-da"] != 40 {
		t.Fatal("gửi kho không trừ túi")
	}
	// Gương soc: socGuildPro thấy cùng kho.
	socMu.Lock()
	gp := socLoadLocked().GuildPro["Bang Kho"]
	socMu.Unlock()
	if gp == nil || gp.Warehouse["tra-da"] != 60 {
		t.Fatalf("socGuildPro warehouse không gương: %+v", gp)
	}
	// Thành viên rút tối đa 20/ngày.
	reply, _ := doGd(t, h, binh, "gdWarehouseWithdraw", map[string]any{
		"itemId": "tra-da", "qty": 21})
	gdFail(t, reply, "warehouse_daily_cap", "member rút quá trần")
	gdOK(t, mustGd(t, h, binh, "gdWarehouseWithdraw", map[string]any{
		"itemId": "tra-da", "qty": 20}), "member rút 20")
	if binh.account.Inventory["tra-da"] != 70 {
		t.Fatal("rút kho không cộng túi")
	}
	// Rút qua soc cũ rồi gd* hấp thụ chênh lệch (không nhân đôi).
	h.mu.Lock()
	socReply, _ := h.socialProLocked(binh, clientMsg{
		Action: "socGuildWarehouse", ID: "deposit", ItemID: "tra-da", Qty: 10},
		time.Now())
	h.mu.Unlock()
	gdOK(t, socReply, "soc gửi kho")
	reply, _ = doGd(t, h, an, "gdMy", nil)
	wh := gdGuildOf(t, reply)["warehouse"].(map[string]int)
	if wh["tra-da"] != 50 { // 60 - 20 + 10
		t.Fatalf("kho sau hấp thụ soc sai: %v", wh)
	}
	// Món lạ / số lượng sai bị chặn.
	reply, _ = doGd(t, h, an, "gdWarehouseDeposit", map[string]any{
		"itemId": "Tra Da!", "qty": 1})
	gdFail(t, reply, "bad_qty", "itemId lạ")
	reply, _ = doGd(t, h, an, "gdWarehouseWithdraw", map[string]any{
		"itemId": "banh-mi", "qty": 5})
	gdFail(t, reply, "warehouse_empty", "rút món không có")
}

// Nhiệm vụ ngày/tuần + phúc lợi + trụ sở (đều trả từ quỹ).
func TestGdQuestWelfareHQ(t *testing.T) {
	h := gdTestHub(t)
	an := gdPlayer(h, "An", 100000000, 80)
	gdOK(t, mustGd(t, h, an, "gdCreate", map[string]any{"name": "Bang Nhiệm Vụ"}), "create")
	gdOK(t, mustGd(t, h, an, "gdDonate", map[string]any{"amount": 20000000}), "donate")
	// Nhiệm vụ góp quỹ ngày (500k) đã đủ tiến độ nhờ donate.
	reply, _ := doGd(t, h, an, "gdQuestClaim", map[string]any{"questId": "d-donate"})
	gdOK(t, reply, "claim quest donate")
	if reply["rewardCash"].(int64) != 30000 {
		t.Fatalf("thưởng nhiệm vụ sai: %v", reply)
	}
	reply, _ = doGd(t, h, an, "gdQuestClaim", map[string]any{"questId": "d-donate"})
	gdFail(t, reply, "already_claimed", "claim 2 lần")
	reply, _ = doGd(t, h, an, "gdQuestClaim", map[string]any{"questId": "d-boss"})
	gdFail(t, reply, "quest_not_done", "claim khi chưa xong")
	// Tiến độ từ hook tích hợp (bán hàng/boss).
	h.mu.Lock()
	h.gdQuestProgressLocked("Bang Nhiệm Vụ", "boss", 3, time.Now())
	h.mu.Unlock()
	gdOK(t, mustGd(t, h, an, "gdQuestClaim", map[string]any{
		"questId": "d-boss"}), "claim boss quest")
	// Phúc lợi ngày + tuần, mỗi kỳ 1 lần.
	gdOK(t, mustGd(t, h, an, "gdWelfareClaim", map[string]any{"kind": "day"}), "welfare day")
	reply, _ = doGd(t, h, an, "gdWelfareClaim", map[string]any{"kind": "day"})
	gdFail(t, reply, "already_claimed", "welfare 2 lần/ngày")
	gdOK(t, mustGd(t, h, an, "gdWelfareClaim", map[string]any{"kind": "week"}), "welfare week")
	// Trụ sở: cấp bang đủ (EXP 20000 -> cấp ~10), quỹ đủ.
	reply, _ = doGd(t, h, an, "gdHQUpgrade", nil)
	gdOK(t, reply, "hq upgrade")
	if reply["hqLevel"].(int) != 1 {
		t.Fatalf("hqLevel sai: %v", reply)
	}
}

// Chiến bang: thách/chấp nhận/điểm/chốt thưởng/tranh khu + xếp hạng.
func TestGdWarTerritoryRankings(t *testing.T) {
	h := gdTestHub(t)
	an := gdPlayer(h, "An", 100000000, 80)
	binh := gdPlayer(h, "Bình", 100000000, 80)
	gdOK(t, mustGd(t, h, an, "gdCreate", map[string]any{"name": "Bang A"}), "create A")
	gdOK(t, mustGd(t, h, binh, "gdCreate", map[string]any{"name": "Bang B"}), "create B")
	gdOK(t, mustGd(t, h, an, "gdDonate", map[string]any{"amount": 20000000}), "donate A")
	gdOK(t, mustGd(t, h, binh, "gdDonate", map[string]any{"amount": 20000000}), "donate B")
	// Chiếm khu trống cần cấp bang >= 5 (EXP 20000 đủ).
	gdOK(t, mustGd(t, h, binh, "gdTerritoryTake", map[string]any{
		"area": "pho-co"}), "B chiếm phố cổ")
	reply, _ := doGd(t, h, an, "gdTerritoryTake", map[string]any{"area": "pho-co"})
	gdFail(t, reply, "area_owned", "chiếm khu có chủ")
	// Khu đang bảo vệ 24h: chưa thách tranh được... defenseUntil đặt khi
	// chiếm; thách ngay bị chặn, nên dùng khu khác cho trận này.
	reply, _ = doGd(t, h, an, "gdWarDeclare", map[string]any{
		"target": "Bang B", "area": "pho-co", "stake": 1000000})
	gdFail(t, reply, "area_defended", "thách khu đang bảo vệ")
	reply, _ = doGd(t, h, an, "gdWarDeclare", map[string]any{
		"target": "Bang B", "area": "ben-song", "stake": 1000000})
	gdOK(t, reply, "declare war")
	warID := reply["war"].(map[string]any)["id"].(string)
	if h.guilds["Bang A"].Fund != 19000000 {
		t.Fatalf("ký quỹ thách sai: %d", h.guilds["Bang A"].Fund)
	}
	gdOK(t, mustGd(t, h, binh, "gdWarRespond", map[string]any{
		"warId": warID, "accept": true}), "accept war")
	// Điểm client: sai khu bị chặn, đúng khu + cooldown.
	an.area = "ben-song"
	gdOK(t, mustGd(t, h, an, "gdWarScore", map[string]any{
		"warId": warID, "points": 99}), "score kẹp 10")
	reply, _ = doGd(t, h, an, "gdWarScore", map[string]any{
		"warId": warID, "points": 5})
	gdFail(t, reply, "score_cooldown", "score liên tục")
	binh.area = "street"
	reply, _ = doGd(t, h, binh, "gdWarScore", map[string]any{
		"warId": warID, "points": 5})
	gdFail(t, reply, "wrong_area", "score sai khu")
	// Điểm nội bộ từ battle (hook tích hợp).
	h.mu.Lock()
	h.gdWarScoreLocked(binh.account, "ben-song", 3, time.Now())
	h.mu.Unlock()
	// Ép hết hạn + chốt qua gdWars (expire lười đầu action).
	gdMu.Lock()
	store := gdLoadLocked()
	store.Wars[warID].EndsAt = time.Now().Add(-time.Minute).UnixMilli()
	gdMu.Unlock()
	reply, _ = doGd(t, h, an, "gdWars", map[string]any{"kind": "mine"})
	gdOK(t, reply, "wars list")
	wars := reply["wars"].([]map[string]any)
	if len(wars) != 1 || wars[0]["state"] != "done" ||
		wars[0]["winner"] != "Bang A" {
		t.Fatalf("chốt chiến sai: %v", wars)
	}
	// A thắng 10-3: nhận 90% của 2tr = 1,8tr; quỹ A 19tr + 1,8tr.
	if h.guilds["Bang A"].Fund != 20800000 {
		t.Fatalf("thưởng chiến sai: quỹ A=%d", h.guilds["Bang A"].Fund)
	}
	// Khu bến sông thuộc Bang A.
	reply, _ = doGd(t, h, an, "gdTerritories", nil)
	found := false
	for _, row := range reply["territories"].([]map[string]any) {
		if row["area"] == "ben-song" && row["owner"] == "Bang A" {
			found = true
		}
	}
	if !found {
		t.Fatal("khu thắng chiến không đổi chủ")
	}
	// Xếp hạng theo thắng + danh sách tìm kiếm.
	reply, _ = doGd(t, h, an, "gdRankings", map[string]any{"sort": "wins"})
	rows := reply["guilds"].([]map[string]any)
	if len(rows) != 2 || rows[0]["name"] != "Bang A" || rows[0]["rank"].(int) != 1 {
		t.Fatalf("xếp hạng thắng sai: %v", rows)
	}
	reply, _ = doGd(t, h, an, "gdList", map[string]any{"q": "bang b"})
	if len(reply["guilds"].([]map[string]any)) != 1 {
		t.Fatalf("tìm bang sai: %v", reply["guilds"])
	}
}

// Đổi tên + giải tán chia quỹ/kho + hấp thụ guild cũ tạo qua hệ cũ.
func TestGdRenameDisbandLegacyAbsorb(t *testing.T) {
	h := gdTestHub(t)
	an := gdPlayer(h, "An", 100000000, 80)
	binh := gdPlayer(h, "Bình", 100000, 30)
	// Tạo bang bằng hệ CŨ (guildCreate) rồi gd* hấp thụ.
	h.mu.Lock()
	legacyReply := h.socialGuildCreate(an, clientMsg{
		Name: "Bang Cũ", Color: "#1565c0"}, time.Now())
	joinReply := h.socialGuildJoin(binh, clientMsg{Name: "Bang Cũ"})
	promoteReply := h.socialGuildPromote(an, clientMsg{Target: "Bình"})
	h.mu.Unlock()
	gdOK(t, legacyReply, "guildCreate cũ")
	gdOK(t, joinReply, "guildJoin cũ")
	gdOK(t, promoteReply, "guildPromote cũ")
	reply, _ := doGd(t, h, an, "gdMy", nil)
	g := gdGuildOf(t, reply)
	if g["name"] != "Bang Cũ" || len(g["membersList"].([]map[string]any)) != 2 {
		t.Fatalf("hấp thụ guild cũ sai: %v", g)
	}
	// Officer cũ -> trưởng lão trong hệ mới.
	for _, m := range g["membersList"].([]map[string]any) {
		if m["name"] == "Bình" && m["role"] != "elder" {
			t.Fatalf("officer cũ phải thành elder: %v", m)
		}
	}
	gdOK(t, mustGd(t, h, an, "gdDonate", map[string]any{"amount": 5000000}), "donate")
	an.account.Inventory["tra-da"] = 10
	gdOK(t, mustGd(t, h, an, "gdWarehouseDeposit", map[string]any{
		"itemId": "tra-da", "qty": 10}), "gửi kho")
	// Đổi tên: quỹ trừ phí, mọi khóa cập nhật.
	gdOK(t, mustGd(t, h, an, "gdRename", map[string]any{"name": "Bang Mới"}), "rename")
	if h.guilds["Bang Cũ"] != nil || h.guilds["Bang Mới"] == nil ||
		an.account.Guild != "Bang Mới" || binh.account.Guild != "Bang Mới" {
		t.Fatal("đổi tên không đồng bộ khóa/account")
	}
	// Giải tán cần confirm đúng tên; quỹ chia đều, kho về bang chủ.
	reply, _ = doGd(t, h, an, "gdDisband", map[string]any{"confirm": "sai"})
	gdFail(t, reply, "confirm_mismatch", "giải tán sai confirm")
	cashAn, cashBinh := an.account.Cash, binh.account.Cash
	fund := h.guilds["Bang Mới"].Fund
	gdOK(t, mustGd(t, h, an, "gdDisband", map[string]any{
		"confirm": "Bang Mới"}), "disband")
	if h.guilds["Bang Mới"] != nil || an.account.Guild != "" ||
		binh.account.Guild != "" {
		t.Fatal("giải tán không gỡ bang/account")
	}
	if binh.account.Cash-cashBinh != fund/2 {
		t.Fatalf("chia quỹ giải tán sai: Bình +%d, quỹ %d",
			binh.account.Cash-cashBinh, fund)
	}
	if an.account.Cash-cashAn < fund/2 || an.account.Inventory["tra-da"] != 10 {
		t.Fatal("bang chủ không nhận phần dư/kho khi giải tán")
	}
}

// Cấp/EXP/hạng + catalog + lưu bền nạp lại.
func TestGdLevelCatalogPersistence(t *testing.T) {
	if gdLevelForEXP(0) != 1 || gdLevelForEXP(gdExpTotalForLevel(200)) != 200 {
		t.Fatal("công thức cấp bang sai biên")
	}
	if gdLevelForEXP(gdExpTotalForLevel(50)) != 50 {
		t.Fatal("công thức cấp bang sai mốc 50")
	}
	if name, _ := gdTier(200); name != "Huyền thoại" {
		t.Fatal("hạng bang cấp 200 sai")
	}
	h := gdTestHub(t)
	an := gdPlayer(h, "An", 5000000, 50)
	reply, _ := doGd(t, h, an, "gdCatalog", nil)
	gdOK(t, reply, "catalog")
	if len(reply["emblems"].([]map[string]any)) != len(gdEmblems) {
		t.Fatal("catalog huy hiệu thiếu")
	}
	gdOK(t, mustGd(t, h, an, "gdCreate", map[string]any{"name": "Bang Bền"}), "create")
	gdOK(t, mustGd(t, h, an, "gdDonate", map[string]any{"amount": 1000000}), "donate")
	// Nạp lại store từ file (mô phỏng restart server).
	gdResetForTest()
	reply, _ = doGd(t, h, an, "gdMy", nil)
	g := gdGuildOf(t, reply)
	if g["name"] != "Bang Bền" || g["fund"].(int64) != 1000000 {
		t.Fatalf("lưu bền bang sai sau nạp lại: %v", g)
	}
	// Summary người không bang -> nil; presence toàn server.
	khach := gdPlayer(h, "Khách", 1000, 1)
	reply, _ = doGd(t, h, khach, "gdSummary", map[string]any{"target": "Khách"})
	if s, _ := reply["guildSummary"].(map[string]any); len(s) != 0 {
		t.Fatalf("người không bang phải summary rỗng/null: %v", reply)
	}
	reply, _ = doGd(t, h, khach, "gdPresence", nil)
	summaries := reply["summaries"].(map[string]any)
	if summaries["An"] == nil || summaries["Khách"] != nil {
		t.Fatalf("gdPresence sai: %v", summaries)
	}
}
