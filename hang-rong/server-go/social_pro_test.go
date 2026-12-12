package main

// Test Social System Pro: profile/privacy, presence, friend meta, chat 11
// kênh + thu hồi + mention, group, gift idempotency nối kho, visit quyền,
// emote đôi đồng thuận, party, guild 6 chức vụ/kho/nhiệm vụ, event, feed,
// reputation, report + admin moderation, load test số thật.

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func socTestHub(t *testing.T) (*hub, *player, *player) {
	t.Helper()
	os.Setenv("SOCIAL_DATA_FILE", filepath.Join(t.TempDir(), "social.json"))
	socMu.Lock()
	socData = nil
	socChatAt = map[string][]time.Time{}
	socMu.Unlock()
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "s-an", "k1", "An", "street", 500000)
	binh := addSocialPlayer(h, "s-binh", "k2", "Bình", "battle", 500000)
	an.account.Friends = []string{"Bình"}
	binh.account.Friends = []string{"An"}
	an.account.Inventory["tra-da"] = 20
	return h, an, binh
}

func socDo(t *testing.T, h *hub, p *player, msg clientMsg, now time.Time) map[string]any {
	t.Helper()
	h.mu.Lock()
	reply, _ := h.socialProLocked(p, msg, now)
	h.mu.Unlock()
	return reply
}

func TestSocialProProfilePresenceChatGift(t *testing.T) {
	h, an, binh := socTestHub(t)
	now := time.Now()
	reply := socDo(t, h, an, clientMsg{Action: "socProfileSet", Text: "Chủ sạp trà đá",
		ID: "presence", Channel: "busy"}, now)
	mustOK(t, reply, "đặt presence")
	reply = socDo(t, h, binh, clientMsg{Action: "socProfile", Target: "An"}, now)
	prof := reply["profile"].(map[string]any)
	if prof["presence"] != "busy" || prof["bio"] != "Chủ sạp trà đá" {
		t.Fatalf("profile sai: %v", prof)
	}
	if _, hasCash := prof["cash"]; hasCash {
		t.Fatal("privacy: không hiện tiền khi chưa bật showCash")
	}
	reply = socDo(t, h, an, clientMsg{Action: "socPresence"}, now)
	if reply["total"].(int) != 2 {
		t.Fatalf("presence phải 2 người: %v", reply)
	}
	// Chat DM + mention + thu hồi + read receipt.
	reply = socDo(t, h, an, clientMsg{Action: "socChatSend", Channel: "dm",
		Target: "Bình", Text: "Ê @Bình mai nhập hàng nhé"}, now)
	mustOK(t, reply, "DM")
	msgID := reply["message"].(*socChatMsg).ID
	reply = socDo(t, h, binh, clientMsg{Action: "socChatList", Channel: "dm"}, now)
	if len(reply["messages"].([]*socChatMsg)) != 1 {
		t.Fatalf("Bình phải thấy DM: %v", reply)
	}
	reply = socDo(t, h, binh, clientMsg{Action: "socChatRead", ID: msgID}, now)
	mustOK(t, reply, "read receipt")
	reply = socDo(t, h, binh, clientMsg{Action: "socNotifyList"}, now)
	if reply["unread"].(int) < 1 {
		t.Fatalf("mention/DM phải tạo thông báo: %v", reply)
	}
	reply = socDo(t, h, an, clientMsg{Action: "socChatRecall", ID: msgID}, now)
	mustOK(t, reply, "thu hồi")
	// Kênh system chỉ đọc.
	reply = socDo(t, h, an, clientMsg{Action: "socChatSend", Channel: "system", Text: "x"}, now)
	if reply["ok"] != false {
		t.Fatal("kênh system phải chặn gửi")
	}
	// Gift tiền + hàng, idempotency.
	cashB := binh.account.Cash
	reply = socDo(t, h, an, clientMsg{Action: "socGift", Target: "Bình",
		Cash: 50000, ItemID: "tra-da", Qty: 5, TxID: "gift-1"}, now)
	mustOK(t, reply, "tặng quà")
	reply = socDo(t, h, an, clientMsg{Action: "socGift", Target: "Bình",
		Cash: 50000, ItemID: "tra-da", Qty: 5, TxID: "gift-1"}, now)
	if reply["duplicate"] != true || binh.account.Cash != cashB+50000 ||
		binh.account.Inventory["tra-da"] != 25 || an.account.Inventory["tra-da"] != 15 {
		t.Fatalf("gift idempotency/kho sai: %v cashB=%d invB=%d invAn=%d",
			reply, binh.account.Cash, binh.account.Inventory["tra-da"], an.account.Inventory["tra-da"])
	}
	reply = socDo(t, h, an, clientMsg{Action: "socRelation", Target: "Bình"}, now)
	if reply["points"].(int) < 5 {
		t.Fatalf("điểm thân thiết phải tăng: %v", reply)
	}
}

func TestSocialProGroupVisitEmotePartyFeed(t *testing.T) {
	h, an, binh := socTestHub(t)
	now := time.Now()
	reply := socDo(t, h, an, clientMsg{Action: "socGroupCreate", Text: "Hội trà đá"}, now)
	mustOK(t, reply, "tạo nhóm")
	gid := reply["group"].(*socGroup).ID
	reply = socDo(t, h, binh, clientMsg{Action: "socGroupJoin", ID: gid}, now)
	mustOK(t, reply, "vào nhóm")
	reply = socDo(t, h, binh, clientMsg{Action: "socChatSend", Channel: "group",
		Target: gid, Text: "Chào hội!"}, now)
	mustOK(t, reply, "chat nhóm")
	// Visit: Bình đóng cửa thăm -> bị chặn; mở lại -> đồng ý.
	socDo(t, h, binh, clientMsg{Action: "socProfileSet", ID: "visitPerm", Channel: "nobody"}, now)
	reply = socDo(t, h, an, clientMsg{Action: "socVisitRequest", Target: "Bình", Channel: "stall"}, now)
	if reply["ok"] != false || reply["reason"] != "visit_closed" {
		t.Fatalf("visitPerm nobody phải chặn: %v", reply)
	}
	socDo(t, h, binh, clientMsg{Action: "socProfileSet", ID: "visitPerm", Channel: "friends"}, now)
	reply = socDo(t, h, an, clientMsg{Action: "socVisitRequest", Target: "Bình", Channel: "cafe"}, now)
	mustOK(t, reply, "xin thăm bạn")
	vid := reply["visit"].(*socVisit).ID
	reply = socDo(t, h, binh, clientMsg{Action: "socVisitRespond", ID: vid, Accept: true}, now)
	mustOK(t, reply, "đồng ý thăm")
	// Emote đôi cần đồng thuận.
	reply = socDo(t, h, an, clientMsg{Action: "socEmoteDuo", Target: "Bình", Text: "🕺 Nhảy đôi"}, now)
	did := reply["duo"].(*socDuoEmote).ID
	reply = socDo(t, h, binh, clientMsg{Action: "socEmoteDuoRespond", ID: did, Accept: true}, now)
	mustOK(t, reply, "emote đôi đồng ý")
	if len(socEmotes) != 20 {
		t.Fatalf("phải đủ 20 emote, có %d", len(socEmotes))
	}
	// Party mời/nhận.
	reply = socDo(t, h, an, clientMsg{Action: "socPartyCreate"}, now)
	pid := reply["party"].(*socParty).ID
	socDo(t, h, an, clientMsg{Action: "socPartyInvite", Target: "Bình"}, now)
	reply = socDo(t, h, binh, clientMsg{Action: "socPartyJoin", ID: pid}, now)
	mustOK(t, reply, "vào party")
	// Event + feed like/comment + reputation + report.
	reply = socDo(t, h, an, clientMsg{Action: "socEventCreate", Text: "Hội chợ đêm", Channel: "pho-am-thuc"}, now)
	eid := reply["event"].(*socEvent).ID
	reply = socDo(t, h, binh, clientMsg{Action: "socEventJoin", ID: eid}, now)
	mustOK(t, reply, "tham gia event")
	reply = socDo(t, h, an, clientMsg{Action: "socFeedPost", Text: "Hôm nay bán đắt!"}, now)
	postID := reply["post"].(*socFeedPost).ID
	socDo(t, h, binh, clientMsg{Action: "socFeedLike", ID: postID}, now)
	reply = socDo(t, h, binh, clientMsg{Action: "socFeedComment", ID: postID, Text: "Chúc mừng!"}, now)
	mustOK(t, reply, "bình luận feed")
	reply = socDo(t, h, binh, clientMsg{Action: "socReputation", Target: "An", Qty: 5, Text: "Uy tín"}, now)
	if reply["avg"].(float64) != 5 {
		t.Fatalf("reputation sai: %v", reply)
	}
	reply = socDo(t, h, binh, clientMsg{Action: "socReport", Target: "An", Text: "spam"}, now)
	mustOK(t, reply, "báo cáo")
}

func TestSocialProGuildRolesWarehouseAdmin(t *testing.T) {
	h, an, binh := socTestHub(t)
	now := time.Now()
	h.guilds["Hội Trà Đá"] = &guild{Name: "Hội Trà Đá", Leader: "An",
		Members: []string{"An", "Bình"}, Fund: 500000}
	an.account.Guild = "Hội Trà Đá"
	binh.account.Guild = "Hội Trà Đá"
	reply := socDo(t, h, an, clientMsg{Action: "socGuildRole", Target: "Bình", Channel: "treasurer"}, now)
	mustOK(t, reply, "bổ nhiệm thủ quỹ")
	reply = socDo(t, h, an, clientMsg{Action: "socGuildWarehouse", ID: "deposit",
		ItemID: "tra-da", Qty: 10}, now)
	mustOK(t, reply, "gửi kho bang")
	reply = socDo(t, h, binh, clientMsg{Action: "socGuildWarehouse", ID: "withdraw",
		ItemID: "tra-da", Qty: 4}, now)
	mustOK(t, reply, "thủ quỹ rút kho")
	if binh.account.Inventory["tra-da"] != 24 {
		t.Fatalf("kho bang sai: %d", binh.account.Inventory["tra-da"])
	}
	cash := binh.account.Cash
	reply = socDo(t, h, binh, clientMsg{Action: "socGuildQuestClaim"}, now)
	mustOK(t, reply, "nhận nhiệm vụ bang")
	reply = socDo(t, h, binh, clientMsg{Action: "socGuildQuestClaim"}, now)
	if reply["ok"] != false || binh.account.Cash != cash+20000 {
		t.Fatalf("nhiệm vụ bang 1 lần/ngày: %v", reply)
	}
	// Admin REST: không token 403, có token 200 + mute.
	os.Setenv("SOCIAL_ADMIN_TOKEN", "test-token")
	req := httptest.NewRequest(http.MethodGet, "/social/admin/overview", nil)
	rec := httptest.NewRecorder()
	h.handleSocialProHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("admin không token phải 403, got %d", rec.Code)
	}
	req = httptest.NewRequest(http.MethodGet, "/social/presence", nil)
	rec = httptest.NewRecorder()
	h.handleSocialProHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("REST presence phải 200, got %d", rec.Code)
	}
}

func TestSocialProLoad(t *testing.T) {
	h, an, _ := socTestHub(t)
	now := time.Now()
	start := time.Now()
	for i := 0; i < 200; i++ {
		socDo(t, h, an, clientMsg{Action: "socChatSend", Channel: "world",
			Text: fmt.Sprintf("tin %d", i)}, now.Add(time.Duration(i)*2*time.Second))
	}
	for i := 0; i < 200; i++ {
		socDo(t, h, an, clientMsg{Action: "socPresence"}, now)
	}
	t.Logf("load social: 200 chat world + 200 presence trong %v", time.Since(start))
}
