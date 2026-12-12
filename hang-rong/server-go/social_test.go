package main

import (
	"encoding/json"
	mrand "math/rand"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// addSocialPlayer tạo account + player online (không conn thật).
func addSocialPlayer(h *hub, id, key, name, area string, cash int64) *player {
	acc := newAccount(name, 0)
	acc.Cash = cash
	h.nextNameSeq++
	acc.NameSeq = h.nextNameSeq
	h.accounts[key] = acc
	p := &player{id: id, name: name, hello: true, account: acc,
		accountKey: key, area: area}
	h.players[id] = p
	return p
}

func doSocial(t *testing.T, h *hub, p *player, msg clientMsg) (map[string]any, []outMsg) {
	t.Helper()
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.socialLocked(p, msg, time.Now())
}

func mustOK(t *testing.T, reply map[string]any, what string) {
	t.Helper()
	if ok, _ := reply["ok"].(bool); !ok {
		t.Fatalf("%s phải ok, được %v", what, reply)
	}
}

func pushEvents(pushes []outMsg) []map[string]any {
	var out []map[string]any
	for _, push := range pushes {
		var m map[string]any
		if err := json.Unmarshal(push.payload, &m); err == nil {
			out = append(out, m)
		}
	}
	return out
}

func hasEvent(pushes []outMsg, event, toName string) bool {
	for _, push := range pushes {
		var m map[string]any
		if json.Unmarshal(push.payload, &m) != nil || m["event"] != event {
			continue
		}
		for _, to := range push.to {
			if to.name == toName {
				return true
			}
		}
	}
	return false
}

func TestSocialFriendFlow(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "p1", "k1", "An", "cho", 500000)
	binh := addSocialPlayer(h, "p2", "k2", "Bình", "cho", 500000)

	reply, pushes := doSocial(t, h, an, clientMsg{Action: "friendRequest", Target: "Bình"})
	mustOK(t, reply, "friendRequest")
	if !hasEvent(pushes, "friendRequest", "Bình") {
		t.Fatal("Bình phải nhận push friendRequest")
	}
	// Bình thấy lời mời trong friends.requests.
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "friends"})
	reqs, _ := reply["requests"].([]string)
	if len(reqs) != 1 || reqs[0] != "An" {
		t.Fatalf("requests sai: %v", reply["requests"])
	}
	reply, pushes = doSocial(t, h, binh, clientMsg{Action: "friendRespond", Target: "An", Accept: true})
	mustOK(t, reply, "friendRespond")
	if !hasEvent(pushes, "friendAccepted", "An") {
		t.Fatal("An phải nhận push friendAccepted")
	}
	if !containsStr(an.account.Friends, "Bình") || !containsStr(binh.account.Friends, "An") {
		t.Fatalf("friends 2 chiều sai: %v / %v", an.account.Friends, binh.account.Friends)
	}
	if an.account.Friendliness["Bình"] != 5 || binh.account.Friendliness["An"] != 5 {
		t.Fatal("friendliness phải +5 cả hai")
	}
	// Mời lại khi đã là bạn -> chặn. Search thấy Bình online cùng area.
	reply, _ = doSocial(t, h, an, clientMsg{Action: "friendRequest", Target: "Bình"})
	if reply["ok"] != false || reply["reason"] != "already_friends" {
		t.Fatalf("mời lại phải already_friends: %v", reply)
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "search", Q: "bình"})
	players, _ := reply["players"].([]map[string]any)
	if len(players) != 1 || players[0]["online"] != true || players[0]["area"] != "cho" {
		t.Fatalf("search sai: %v", players)
	}
}

func TestSocialBlockStopsDMAndRequest(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "p1", "k1", "An", "cho", 500000)
	binh := addSocialPlayer(h, "p2", "k2", "Bình", "cho", 500000)
	doSocial(t, h, an, clientMsg{Action: "friendRequest", Target: "Bình"})
	doSocial(t, h, binh, clientMsg{Action: "friendRespond", Target: "An", Accept: true})

	reply, _ := doSocial(t, h, binh, clientMsg{Action: "block", Target: "An"})
	mustOK(t, reply, "block")
	if containsStr(binh.account.Friends, "An") || containsStr(an.account.Friends, "Bình") {
		t.Fatal("block phải xóa bạn cả hai chiều")
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "chatChannel", Channel: "dm",
		Target: "Bình", Text: "ê"})
	if reply["ok"] != false || reply["reason"] != "blocked" {
		t.Fatalf("DM bị block phải chặn: %v", reply)
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "friendRequest", Target: "Bình"})
	if reply["ok"] != false || reply["reason"] != "blocked" {
		t.Fatalf("mời bạn bị block phải chặn: %v", reply)
	}
}

func TestSocialGuildLifecycle(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "p1", "k1", "An", "cho", 1500000)
	binh := addSocialPlayer(h, "p2", "k2", "Bình", "cho", 500000)
	poor := addSocialPlayer(h, "p3", "k3", "Chi", "cho", 100000)

	// Không đủ 500k -> không tạo được.
	reply, _ := doSocial(t, h, poor, clientMsg{Action: "guildCreate", Name: "Hội Nghèo"})
	if reply["ok"] != false || reply["reason"] != "insufficient_cash" {
		t.Fatalf("guildCreate thiếu tiền: %v", reply)
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "guildCreate", Name: "Hội Chợ", Color: "#f00"})
	mustOK(t, reply, "guildCreate")
	if an.account.Cash != 1000000 || an.account.Guild != "Hội Chợ" {
		t.Fatalf("tạo hội phải trừ 500k: cash=%d guild=%q", an.account.Cash, an.account.Guild)
	}
	// Trùng tên hội.
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "guildCreate", Name: "Hội Chợ"})
	if reply["ok"] != false || reply["reason"] != "name_taken" {
		t.Fatalf("trùng tên hội: %v", reply)
	}
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "guildJoin", Name: "Hội Chợ"})
	mustOK(t, reply, "guildJoin")
	// Donate 2tr -> fund 2tr -> level 2 -> welfare 4%.
	an.account.Cash = 3000000
	reply, _ = doSocial(t, h, an, clientMsg{Action: "guildDonate", Amount: 2000000})
	mustOK(t, reply, "guildDonate")
	if reply["fund"] != int64(2000000) || reply["level"] != 2 || reply["welfarePct"] != 4 {
		t.Fatalf("donate/level/welfare sai: %v", reply)
	}
	if an.account.Cash != 1000000 {
		t.Fatalf("donate phải trừ cash thật: %d", an.account.Cash)
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "guildInfo"})
	mustOK(t, reply, "guildInfo")
	members, _ := reply["members"].([]map[string]any)
	if len(members) != 2 || reply["welfarePct"] != 4 {
		t.Fatalf("guildInfo sai: %v", reply)
	}
	quest, _ := reply["quest"].(map[string]any)
	if quest["target"] != guildQuestTarget {
		t.Fatalf("quest sai: %v", quest)
	}
	// Leader thăng officer; người thường không thăng được.
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "guildPromote", Target: "Bình"})
	if reply["ok"] != false {
		t.Fatal("không phải leader thì không promote được")
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "guildPromote", Target: "Bình"})
	mustOK(t, reply, "guildPromote")
	if h.guilds["Hội Chợ"].roleOf("Bình") != "officer" {
		t.Fatal("Bình phải là officer")
	}
	// Guild chat tới thành viên online.
	_, pushes := doSocial(t, h, an, clientMsg{Action: "guildChat", Text: "họp hội"})
	if !hasEvent(pushes, "guildChat", "Bình") {
		t.Fatal("guildChat phải tới Bình")
	}
}

func TestSocialMailGiftClaimOnce(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "p1", "k1", "An", "cho", 500000)
	binh := addSocialPlayer(h, "p2", "k2", "Bình", "cho", 100000)
	an.account.Inventory["kem-chuoi"] = 5

	reply, pushes := doSocial(t, h, an, clientMsg{Action: "mailSend", Target: "Bình",
		Subject: "Quà", Body: "ăn đi", ItemID: "kem-chuoi", Qty: 3, Cash: 50000})
	mustOK(t, reply, "mailSend")
	if an.account.Inventory["kem-chuoi"] != 2 || an.account.Cash != 450000 {
		t.Fatalf("mailSend phải trừ kho+tiền người gửi: inv=%v cash=%d",
			an.account.Inventory, an.account.Cash)
	}
	if !hasEvent(pushes, "mail", "Bình") {
		t.Fatal("Bình phải nhận push mail")
	}
	// Gửi quá kho -> từ chối, không trừ.
	reply, _ = doSocial(t, h, an, clientMsg{Action: "mailSend", Target: "Bình",
		ItemID: "kem-chuoi", Qty: 99})
	if reply["ok"] != false || an.account.Inventory["kem-chuoi"] != 2 {
		t.Fatalf("mailSend quá kho: %v inv=%v", reply, an.account.Inventory)
	}
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "mailList"})
	mail, _ := reply["mail"].([]mailItem)
	if len(mail) != 1 {
		t.Fatalf("mailList phải 1 thư: %v", reply)
	}
	id := mail[0].ID
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "mailClaim", ID: id})
	mustOK(t, reply, "mailClaim")
	if binh.account.Inventory["kem-chuoi"] != 13 || binh.account.Cash != 150000 {
		t.Fatalf("claim phải cộng kho+tiền: inv=%v cash=%d",
			binh.account.Inventory, binh.account.Cash)
	}
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "mailClaim", ID: id})
	if reply["ok"] != false || reply["reason"] != "already_claimed" ||
		binh.account.Inventory["kem-chuoi"] != 13 {
		t.Fatalf("claim 2 lần phải chặn: %v", reply)
	}
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "mailDelete", ID: id})
	mustOK(t, reply, "mailDelete")
	if len(binh.account.Mail) != 0 {
		t.Fatal("mailDelete phải xóa thư")
	}
}

func TestSocialMarketSellBuyCancel(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "p1", "k1", "An", "cho", 500000)
	binh := addSocialPlayer(h, "p2", "k2", "Bình", "cho", 500000)
	an.account.Inventory["ao-thun"] = 4

	reply, _ := doSocial(t, h, an, clientMsg{Action: "marketSell",
		ItemID: "ao-thun", Qty: 2, Price: 100000})
	mustOK(t, reply, "marketSell")
	if an.account.Inventory["ao-thun"] != 2 {
		t.Fatal("ký gửi phải trừ kho người bán")
	}
	listing, _ := reply["listing"].(map[string]any)
	id, _ := listing["id"].(string)
	if id == "" {
		t.Fatalf("listing thiếu id: %v", reply)
	}
	// Không mua của chính mình.
	reply, _ = doSocial(t, h, an, clientMsg{Action: "marketBuy", ListingID: id, TxID: "mb-self"})
	if reply["ok"] != false || reply["reason"] != "own_listing" {
		t.Fatalf("mua của mình phải chặn: %v", reply)
	}
	reply, pushes := doSocial(t, h, binh, clientMsg{Action: "marketBuy", ListingID: id, TxID: "mb-1"})
	mustOK(t, reply, "marketBuy")
	if binh.account.Cash != 400000 || binh.account.Inventory["ao-thun"] != 2 {
		t.Fatalf("người mua sai: cash=%d inv=%v", binh.account.Cash, binh.account.Inventory)
	}
	if an.account.Cash != 500000+95000 {
		t.Fatalf("người bán phải nhận 95%% (phí 5%%): cash=%d", an.account.Cash)
	}
	if !hasEvent(pushes, "marketSold", "An") {
		t.Fatal("người bán phải nhận push marketSold")
	}
	if len(h.listings) != 0 {
		t.Fatal("listing phải bị xóa sau khi mua")
	}
	// txId trùng bị chặn kể cả listing khác.
	reply, _ = doSocial(t, h, an, clientMsg{Action: "marketSell",
		ItemID: "ao-thun", Qty: 1, Price: 50000})
	mustOK(t, reply, "marketSell 2")
	id2, _ := reply["listing"].(map[string]any)["id"].(string)
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "marketBuy", ListingID: id2, TxID: "mb-1"})
	if reply["ok"] != false || reply["reason"] != "duplicate" {
		t.Fatalf("txId trùng phải duplicate: %v", reply)
	}
	// Cancel hoàn hàng cho người bán; người khác không cancel được.
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "marketCancel", ListingID: id2})
	if reply["ok"] != false {
		t.Fatal("không phải người bán thì không cancel được")
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "marketCancel", ListingID: id2})
	mustOK(t, reply, "marketCancel")
	if an.account.Inventory["ao-thun"] != 2 || len(h.listings) != 0 {
		t.Fatalf("cancel phải hoàn hàng: inv=%v listings=%d",
			an.account.Inventory, len(h.listings))
	}
}

func TestSocialRPSSettlesBet(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "p1", "k1", "An", "cho", 500000)
	binh := addSocialPlayer(h, "p2", "k2", "Bình", "cho", 500000)

	// An ra búa (1) cược 50k, chờ Bình.
	reply, pushes := doSocial(t, h, an, clientMsg{Action: "rpsPlay",
		Target: "Bình", Choice: 1, Bet: 50000})
	mustOK(t, reply, "rpsPlay chờ")
	if reply["action"] != "rpsWaiting" || !hasEvent(pushes, "rpsChallenge", "Bình") {
		t.Fatalf("phải rpsWaiting + push challenge: %v", reply)
	}
	if an.account.Cash != 500000 {
		t.Fatal("chưa phân xử thì chưa trừ tiền")
	}
	// Bình ra kéo (0) -> búa thắng kéo, An nhận 50k của Bình.
	reply, pushes = doSocial(t, h, binh, clientMsg{Action: "rpsPlay",
		Target: "An", Choice: 0, Bet: 50000})
	mustOK(t, reply, "rpsPlay phân xử")
	if reply["result"] != -1 {
		t.Fatalf("Bình phải thua (result -1): %v", reply)
	}
	if an.account.Cash != 550000 || binh.account.Cash != 450000 {
		t.Fatalf("chuyển cược sai: An=%d Bình=%d", an.account.Cash, binh.account.Cash)
	}
	if an.account.RpsWins != 1 {
		t.Fatal("rpsWins của An phải 1")
	}
	if !hasEvent(pushes, "rpsResult", "An") || !hasEvent(pushes, "rpsResult", "Bình") {
		t.Fatal("cả hai phải nhận rpsResult")
	}
	// Hòa: không chuyển tiền.
	doSocial(t, h, an, clientMsg{Action: "rpsPlay", Target: "Bình", Choice: 2, Bet: 10000})
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "rpsPlay",
		Target: "An", Choice: 2, Bet: 10000})
	if reply["result"] != 0 || an.account.Cash != 550000 || binh.account.Cash != 450000 {
		t.Fatalf("hòa không được chuyển tiền: %v An=%d Bình=%d",
			reply, an.account.Cash, binh.account.Cash)
	}
	// Cược quá tiền bị chặn.
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "rpsPlay",
		Target: "An", Choice: 0, Bet: 99999999})
	// bet kẹp 100k, Bình còn 450k nên vẫn ok chờ; kiểm kẹp:
	if reply["bet"] != int64(100000) {
		t.Fatalf("bet phải kẹp 100k: %v", reply)
	}
}

func TestSocialBattleSettles(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	h.rng = mrand.New(mrand.NewSource(42))
	an := addSocialPlayer(h, "p1", "k1", "An", "cho", 500000)
	binh := addSocialPlayer(h, "p2", "k2", "Bình", "cho", 500000)

	strong := &battleStats{Damage: 200, Defense: 100, Health: 500, Beauty: 50, Intelligence: 50}
	weak := &battleStats{Damage: 10, Defense: 0, Health: 50, Beauty: 0, Intelligence: 0}
	reply, pushes := doSocial(t, h, an, clientMsg{Action: "battleReady",
		Target: "Bình", Stats: strong})
	mustOK(t, reply, "battleReady chờ")
	if reply["action"] != "battleWaiting" || !hasEvent(pushes, "battleChallenge", "Bình") {
		t.Fatalf("phải battleWaiting + push: %v", reply)
	}
	reply, pushes = doSocial(t, h, binh, clientMsg{Action: "battleReady",
		Target: "An", Stats: weak})
	mustOK(t, reply, "battleReady phân xử")
	if reply["win"] != false {
		t.Fatalf("Bình yếu phải thua: %v", reply)
	}
	log, _ := reply["log"].([]string)
	if len(log) < 2 {
		t.Fatalf("battle phải có log: %v", log)
	}
	if an.account.BattleWins != 1 || an.account.Cash != 550000 || an.account.Reputation != 5 {
		t.Fatalf("thắng phải +battleWins +50k +5 reputation: wins=%d cash=%d rep=%d",
			an.account.BattleWins, an.account.Cash, an.account.Reputation)
	}
	if !hasEvent(pushes, "battleResult", "An") || !hasEvent(pushes, "battleResult", "Bình") {
		t.Fatal("cả hai phải nhận battleResult")
	}
	// Stats kẹp: damage 9999 -> 250.
	if got := (battleStats{Damage: 9999, Health: 1}).clamped(); got.Damage != 250 || got.Health != 10 {
		t.Fatalf("clamp stats sai: %+v", got)
	}
}

func TestSocialCoupleFlow(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "p1", "k1", "An", "cho", 500000)
	binh := addSocialPlayer(h, "p2", "k2", "Bình", "cho", 500000)
	an.account.Inventory["hoa-tuoi"] = 2

	reply, pushes := doSocial(t, h, an, clientMsg{Action: "couplePropose", Target: "Bình"})
	mustOK(t, reply, "couplePropose")
	if !hasEvent(pushes, "couplePropose", "Bình") {
		t.Fatal("Bình phải nhận push couplePropose")
	}
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "coupleRespond", Accept: true})
	mustOK(t, reply, "coupleRespond")
	if an.account.Couple != "Bình" || binh.account.Couple != "An" ||
		an.account.Affection != 10 || binh.account.Affection != 10 {
		t.Fatalf("couple/affection sai: %q %q %d %d", an.account.Couple,
			binh.account.Couple, an.account.Affection, binh.account.Affection)
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "coupleInfo"})
	if reply["partner"] != "Bình" || reply["title"] != "Cặp đôi phố hàng rong" {
		t.Fatalf("coupleInfo sai: %v", reply)
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "coupleGift", ItemID: "hoa-tuoi"})
	mustOK(t, reply, "coupleGift")
	if an.account.Inventory["hoa-tuoi"] != 1 || binh.account.Inventory["hoa-tuoi"] != 1 ||
		an.account.Affection != 13 || binh.account.Affection != 13 {
		t.Fatalf("gift phải chuyển kho + affection+3: %v %v %d",
			an.account.Inventory, binh.account.Inventory, an.account.Affection)
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "coupleGift", ItemID: "ao-thun"})
	if reply["ok"] != false {
		t.Fatal("gift thiếu kho phải chặn")
	}
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "coupleBreak"})
	mustOK(t, reply, "coupleBreak")
	if an.account.Couple != "" || binh.account.Couple != "" {
		t.Fatal("break phải xóa cả hai")
	}
}

func TestSocialChatFilterAndChannels(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "p1", "k1", "An", "cho", 500000)
	binh := addSocialPlayer(h, "p2", "k2", "Bình", "cho", 500000)
	chi := addSocialPlayer(h, "p3", "k3", "Chi", "pho", 500000)
	_ = chi

	_, pushes := doSocial(t, h, an, clientMsg{Action: "chatChannel",
		Channel: "world", Text: "fuck bán rẻ đây"})
	events := pushEvents(pushes)
	if len(events) != 1 || !strings.Contains(events[0]["text"].(string), "***") ||
		strings.Contains(events[0]["text"].(string), "fuck") {
		t.Fatalf("chat phải lọc từ nhạy cảm: %v", events)
	}
	// Kênh area: chỉ người cùng area nhận.
	_, pushes = doSocial(t, h, an, clientMsg{Action: "chatChannel",
		Channel: "area", Text: "ai ở chợ không"})
	if !hasEvent(pushes, "chat", "Bình") || hasEvent(pushes, "chat", "Chi") {
		t.Fatal("chat area chỉ tới người cùng area")
	}
	// DM tới đúng người.
	_, pushes = doSocial(t, h, an, clientMsg{Action: "chatChannel",
		Channel: "dm", Target: "Chi", Text: "riêng nè"})
	if !hasEvent(pushes, "chat", "Chi") || hasEvent(pushes, "chat", "Bình") {
		t.Fatal("DM chỉ tới người nhận (+ người gửi)")
	}
	// Spam world: đã gửi 1, gửi thêm 4 ok, tin thứ 6 trong 5s bị chặn.
	for i := 0; i < 4; i++ {
		reply, _ := doSocial(t, h, binh, clientMsg{Action: "chatChannel",
			Channel: "world", Text: "spam"})
		mustOK(t, reply, "chat spam trong hạn")
	}
	reply, _ := doSocial(t, h, binh, clientMsg{Action: "chatChannel",
		Channel: "world", Text: "spam"})
	mustOK(t, reply, "tin thứ 5")
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "chatChannel",
		Channel: "world", Text: "spam"})
	if reply["ok"] != false || reply["reason"] != "rate_limit" {
		t.Fatalf("tin thứ 6 phải rate_limit: %v", reply)
	}
}

func TestSocialSnapshotPersistsSocial(t *testing.T) {
	file := filepath.Join(t.TempDir(), "hangrong-data.json")
	h1 := newHub(file)
	an := addSocialPlayer(h1, "p1", "k1", "An", "cho", 2000000)
	binh := addSocialPlayer(h1, "p2", "k2", "Bình", "cho", 500000)
	an.account.Inventory["ao-thun"] = 3
	doSocial(t, h1, an, clientMsg{Action: "friendRequest", Target: "Bình"})
	doSocial(t, h1, binh, clientMsg{Action: "friendRespond", Target: "An", Accept: true})
	doSocial(t, h1, an, clientMsg{Action: "guildCreate", Name: "Hội Chợ"})
	doSocial(t, h1, an, clientMsg{Action: "marketSell", ItemID: "ao-thun", Qty: 1, Price: 80000})
	doSocial(t, h1, an, clientMsg{Action: "mailSend", Target: "Bình", Subject: "hi", Cash: 10000})
	h1.communitySold = 123
	h1.saveNow()

	h2 := newHub(file)
	loadedAn := h2.accounts["k1"]
	loadedBinh := h2.accounts["k2"]
	if loadedAn == nil || loadedBinh == nil {
		t.Fatal("restart mất account")
	}
	if !containsStr(loadedAn.Friends, "Bình") || loadedAn.Friendliness["Bình"] != 5 {
		t.Fatalf("friends không bền: %v %v", loadedAn.Friends, loadedAn.Friendliness)
	}
	if loadedAn.Guild != "Hội Chợ" || h2.guilds["Hội Chợ"] == nil ||
		h2.guilds["Hội Chợ"].Leader != "An" {
		t.Fatal("guild không bền")
	}
	if len(h2.listings) != 1 || h2.listings[0].ItemID != "ao-thun" ||
		h2.listings[0].Price != 80000 {
		t.Fatalf("listings không bền: %+v", h2.listings)
	}
	if len(loadedBinh.Mail) != 1 || loadedBinh.Mail[0].Cash != 10000 {
		t.Fatalf("mail không bền: %+v", loadedBinh.Mail)
	}
	if h2.communitySold != 123 {
		t.Fatalf("communitySold không bền: %d", h2.communitySold)
	}
}

func TestSocialRankingsAndFeedRateTease(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	an := addSocialPlayer(h, "p1", "k1", "An", "cho", 900000)
	binh := addSocialPlayer(h, "p2", "k2", "Bình", "cho", 100000)
	an.account.BattleWins = 3
	an.account.Reputation = 20

	reply, _ := doSocial(t, h, binh, clientMsg{Action: "rankings"})
	mustOK(t, reply, "rankings")
	rich, _ := reply["rich"].([]map[string]any)
	if len(rich) != 2 || rich[0]["name"] != "An" {
		t.Fatalf("rankings rich sai: %v", rich)
	}
	battle, _ := reply["battle"].([]map[string]any)
	if battle[0]["value"] != int64(3) {
		t.Fatalf("rankings battle sai: %v", battle)
	}
	// Rate + profile + tease cooldown + feed.
	reply, pushes := doSocial(t, h, binh, clientMsg{Action: "rate",
		Target: "An", Stars: 9, Comment: "ngon"})
	mustOK(t, reply, "rate")
	if len(an.account.RatingsReceived) != 1 || an.account.RatingsReceived[0].Stars != 5 {
		t.Fatalf("stars phải kẹp 5: %+v", an.account.RatingsReceived)
	}
	if !hasEvent(pushes, "rating", "An") {
		t.Fatal("rate phải push notification")
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "profileSet",
		Title: "Vua hàng rong", Status: "đang bán", Frame: "vang"})
	mustOK(t, reply, "profileSet")
	if an.account.Title != "Vua hàng rong" {
		t.Fatal("profileSet không lưu")
	}
	reply, pushes = doSocial(t, h, an, clientMsg{Action: "tease", Target: "Bình"})
	mustOK(t, reply, "tease")
	if !hasEvent(pushes, "tease", "Bình") {
		t.Fatal("tease phải push")
	}
	reply, _ = doSocial(t, h, an, clientMsg{Action: "tease", Target: "Bình"})
	if reply["ok"] != false || reply["reason"] != "cooldown" {
		t.Fatalf("tease lần 2 phải cooldown: %v", reply)
	}
	reply, pushes = doSocial(t, h, an, clientMsg{Action: "feedPost", Text: "mở hàng!"})
	mustOK(t, reply, "feedPost")
	if !hasEvent(pushes, "feed", "Bình") {
		t.Fatal("feed phải broadcast")
	}
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "feedList"})
	feed, _ := reply["feed"].([]feedEntry)
	if len(feed) != 1 || feed[0].Text != "mở hàng!" {
		t.Fatalf("feedList sai: %v", feed)
	}
	// Report đếm.
	reply, _ = doSocial(t, h, binh, clientMsg{Action: "report", Target: "An", Reason: "spam"})
	mustOK(t, reply, "report")
	if an.account.Reports != 1 {
		t.Fatal("reports phải đếm")
	}
}

func TestSocialEventInfo(t *testing.T) {
	loc := time.FixedZone("ICT", 7*3600)
	active := eventInfo(time.Date(2026, 12, 12, 10, 5, 0, 0, loc))
	if active["name"] != "Hội chợ phố" || active["customerMul"] != 1.5 ||
		active["endsInSec"] != 300 {
		t.Fatalf("event đang diễn ra sai: %v", active)
	}
	inactive := eventInfo(time.Date(2026, 12, 12, 10, 30, 0, 0, loc))
	if inactive["name"] != "" || inactive["customerMul"] != 1.0 {
		t.Fatalf("event ngoài giờ sai: %v", inactive)
	}
	if got := sanitizeArea("12345678901234567890"); len([]rune(got)) != 16 {
		t.Fatalf("area phải cắt 16: %q", got)
	}
}
