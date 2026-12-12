package main

import (
	"bufio"
	"math"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func approx(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestClampToWorld(t *testing.T) {
	x, z := clampToWorld(100, -100)
	if x != 30 || z != -6 {
		t.Fatalf("kẹp biên sai: (%v,%v), muốn (30,-6)", x, z)
	}
	x, z = clampToWorld(-100, 100)
	if x != -30 || z != 6 {
		t.Fatalf("kẹp biên sai: (%v,%v), muốn (-30,6)", x, z)
	}
	x, z = clampToWorld(1.2, 0.5)
	if x != 1.2 || z != 0.5 {
		t.Fatalf("trong biên phải giữ nguyên: (%v,%v)", x, z)
	}
}

func TestClampMoveFirstFree(t *testing.T) {
	// Gói move đầu tiên: đặt tự do trong biên, ngoài biên thì kẹp.
	x, z := clampMove(0, 0, 25, 5, 0, false)
	if x != 25 || z != 5 {
		t.Fatalf("move đầu phải tự do: (%v,%v)", x, z)
	}
	x, z = clampMove(0, 0, 999, 999, 0, false)
	if x != 30 || z != 6 {
		t.Fatalf("move đầu vẫn kẹp biên: (%v,%v)", x, z)
	}
}

func TestClampMoveSpeed(t *testing.T) {
	// dt=0.1s -> tối đa 0.8m. Nhảy 10m chỉ đi được 0.8m.
	x, z := clampMove(0, 0, 10, 0, 0.1, true)
	if !approx(x, 0.8) || !approx(z, 0) {
		t.Fatalf("kẹp tốc độ sai: (%v,%v), muốn (0.8,0)", x, z)
	}
	// dt rất nhỏ bị kẹp tối thiểu 0.01s -> tối đa 0.08m.
	x, _ = clampMove(0, 0, 10, 0, 0.0001, true)
	if !approx(x, 0.08) {
		t.Fatalf("dt tối thiểu sai: x=%v, muốn 0.08", x)
	}
	// dt rất lớn bị kẹp tối đa 0.5s -> tối đa 4m.
	x, _ = clampMove(0, 0, 10, 0, 60, true)
	if !approx(x, 4) {
		t.Fatalf("dt tối đa sai: x=%v, muốn 4", x)
	}
	// Trong tốc độ cho phép: tới đích, kể cả chéo.
	x, z = clampMove(0, 0, 0.3, 0.4, 0.1, true)
	if !approx(x, 0.3) || !approx(z, 0.4) {
		t.Fatalf("move hợp lệ phải tới đích: (%v,%v)", x, z)
	}
	// Chéo quá nhanh: hướng giữ nguyên, độ dài = 0.8m.
	x, z = clampMove(0, 0, 3, 4, 0.1, true)
	if !approx(math.Hypot(x, z), 0.8) || !approx(z/x, 4.0/3.0) {
		t.Fatalf("move chéo sai: (%v,%v)", x, z)
	}
}

func TestNormalizeYaw(t *testing.T) {
	cases := []struct{ in, want float64 }{
		{0, 0},
		{math.Pi, -math.Pi}, // π chuẩn hóa về -π (biên [-π,π])
		{3 * math.Pi, -math.Pi},
		{-3 * math.Pi / 2, math.Pi / 2},
		{math.NaN(), 0},
	}
	for _, c := range cases {
		if got := normalizeYaw(c.in); !approx(got, c.want) {
			t.Errorf("normalizeYaw(%v)=%v, muốn %v", c.in, got, c.want)
		}
	}
}

func TestSanitizeNameChat(t *testing.T) {
	if got := sanitizeName(""); got != "Người bán" {
		t.Errorf("name rỗng = %q, muốn Người bán", got)
	}
	if got := sanitizeName("   "); got != "Người bán" {
		t.Errorf("name toàn khoảng trắng = %q", got)
	}
	long := strings.Repeat("ấ", 30) // ký tự Unicode nhiều byte
	if got := sanitizeName(long); len([]rune(got)) != 20 {
		t.Errorf("name phải cắt 20 ký tự, được %d", len([]rune(got)))
	}
	if got := sanitizeChat(strings.Repeat("a", 300)); len([]rune(got)) != 200 {
		t.Errorf("chat phải cắt 200 ký tự, được %d", len([]rune(got)))
	}
	if got := sanitizeChat("  chào  "); got != "chào" {
		t.Errorf("chat trim sai: %q", got)
	}
}

func TestPolicePingPong(t *testing.T) {
	p := police{x: 27.9, dir: 1}
	p.step(0.1) // +0.16 -> vượt 28, phản xạ về 27.94, đổi chiều
	if p.x > policeMaxX || p.dir != -1 {
		t.Fatalf("biên phải sai: x=%v dir=%v", p.x, p.dir)
	}
	if !approx(p.x, 27.94) {
		t.Fatalf("phản xạ sai: x=%v, muốn 27.94", p.x)
	}
	p = police{x: -27.9, dir: -1}
	p.step(0.1)
	if p.x < policeMinX || p.dir != 1 || !approx(p.x, -27.94) {
		t.Fatalf("biên trái sai: x=%v dir=%v", p.x, p.dir)
	}
	// Chạy dài 10000 tick: không bao giờ ra ngoài biên, z cố định.
	p = police{x: 0, dir: 1}
	for i := 0; i < 10000; i++ {
		p.step(0.1)
		if p.x < policeMinX || p.x > policeMaxX {
			t.Fatalf("tick %d công an ra ngoài biên: x=%v", i, p.x)
		}
	}
	if p.json().Z != 2.2 {
		t.Fatalf("police z phải 2.2, được %v", p.json().Z)
	}
}

func TestLeaderboardSort(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	add := func(id, name string, revenue int64, hello bool) {
		h.players[id] = &player{id: id, name: name, hello: hello,
			account: &account{Name: name, Revenue: revenue, Inventory: map[string]int{}, Level: 1}}
	}
	add("p1", "An", 100, true)
	add("p2", "Bình", 300, true)
	add("p3", "Chi", 200, true)
	add("p4", "Dũng", 999999, false) // chưa hello: không tính
	lb := h.leaderboardLocked()
	if len(lb) != 3 || lb[0].Name != "Bình" || lb[1].Name != "Chi" || lb[2].Name != "An" {
		t.Fatalf("leaderboard sai thứ tự: %+v", lb)
	}
	// Top 10: thêm 12 người nữa, chỉ giữ 10.
	for i := 0; i < 12; i++ {
		add("px"+string(rune('a'+i)), "X", int64(1000+i), true)
	}
	if lb := h.leaderboardLocked(); len(lb) != 10 {
		t.Fatalf("leaderboard phải tối đa 10, được %d", len(lb))
	}
}

func TestChatSpamRate(t *testing.T) {
	var times []time.Time
	now := time.Now()
	for i := 0; i < 5; i++ {
		if !allowRate(&times, now, chatSpamMax, chatSpamWindow) {
			t.Fatalf("tin %d phải được phép", i+1)
		}
	}
	if allowRate(&times, now, chatSpamMax, chatSpamWindow) {
		t.Fatal("tin thứ 6 trong 5s phải bị bỏ")
	}
	if !allowRate(&times, now.Add(6*time.Second), chatSpamMax, chatSpamWindow) {
		t.Fatal("sau cửa sổ 5s phải gửi lại được")
	}
}

// ---------- Giao dịch ----------

func testAccount(cash int64) *account {
	a := newAccount("Tester", 0)
	a.Cash = cash
	return a
}

func TestTxBuyEnoughAndInsufficient(t *testing.T) {
	now := time.Now()
	acc := testAccount(500000)
	// Mua 2 kem-chuoi, amount đúng giá gốc 3000*2=6000.
	ok, reason := applyTx(acc, clientMsg{TxID: "t1", Kind: "buy", ItemID: "kem-chuoi", Qty: 2, Amount: 6000}, now)
	if !ok || acc.Cash != 494000 || acc.Inventory["kem-chuoi"] != 12 {
		t.Fatalf("buy đủ tiền sai: ok=%v reason=%s cash=%d inv=%v", ok, reason, acc.Cash, acc.Inventory)
	}
	// Amount client khai khống 1 đồng -> server kẹp lên 0.7*giá gốc.
	ok, _ = applyTx(acc, clientMsg{TxID: "t2", Kind: "buy", ItemID: "kem-chuoi", Qty: 1, Amount: 1}, now)
	if !ok || acc.Cash != 494000-2100 {
		t.Fatalf("buy amount thấp phải kẹp 2100: ok=%v cash=%d", ok, acc.Cash)
	}
	// Thiếu tiền: giay-the-thao giá gốc 120000, cash chỉ còn 1000.
	poor := testAccount(1000)
	ok, reason = applyTx(poor, clientMsg{TxID: "t3", Kind: "buy", ItemID: "giay-the-thao", Qty: 1, Amount: 120000}, now)
	if ok || reason != "insufficient_cash" || poor.Cash != 1000 || poor.Inventory["giay-the-thao"] != 0 {
		t.Fatalf("buy thiếu tiền phải từ chối nguyên trạng: ok=%v reason=%s cash=%d inv=%v",
			ok, reason, poor.Cash, poor.Inventory)
	}
	// Item lạ.
	ok, reason = applyTx(acc, clientMsg{TxID: "t4", Kind: "buy", ItemID: "khong-co", Qty: 1, Amount: 100}, now)
	if ok || reason != "unknown_item" {
		t.Fatalf("item lạ: ok=%v reason=%s", ok, reason)
	}
}

func TestTxSellAndGiftInventory(t *testing.T) {
	now := time.Now()
	acc := testAccount(500000)
	// Bán quá kho khởi đầu (20 tra-da) -> từ chối.
	ok, reason := applyTx(acc, clientMsg{TxID: "s1", Kind: "sell", ItemID: "tra-da", Qty: 21, Amount: 63000}, now)
	if ok || reason != "insufficient_inventory" || acc.Cash != 500000 || acc.Revenue != 0 {
		t.Fatalf("sell thiếu kho: ok=%v reason=%s cash=%d rev=%d", ok, reason, acc.Cash, acc.Revenue)
	}
	// Mua 3 tra-da (1000/cái) rồi bán 2 với amount khống 999999
	// -> kẹp trần 3*3000*2=18000, revenue cộng theo tiền thật nhận.
	applyTx(acc, clientMsg{TxID: "s2", Kind: "buy", ItemID: "tra-da", Qty: 3, Amount: 3000}, now)
	ok, _ = applyTx(acc, clientMsg{TxID: "s3", Kind: "sell", ItemID: "tra-da", Qty: 2, Amount: 999999}, now)
	if !ok || acc.Inventory["tra-da"] != 21 || acc.Cash != 497000+18000 || acc.Revenue != 18000 {
		t.Fatalf("sell kẹp trần sai: ok=%v cash=%d rev=%d inv=%v", ok, acc.Cash, acc.Revenue, acc.Inventory)
	}
	// Gift: trừ kho, không cộng tiền; gift quá số kho bị từ chối.
	cashBefore := acc.Cash
	ok, _ = applyTx(acc, clientMsg{TxID: "s4", Kind: "gift", ItemID: "tra-da", Qty: 21}, now)
	if !ok || acc.Cash != cashBefore || acc.Inventory["tra-da"] != 0 {
		t.Fatalf("gift sai: ok=%v cash=%d inv=%v", ok, acc.Cash, acc.Inventory)
	}
	ok, reason = applyTx(acc, clientMsg{TxID: "s5", Kind: "gift", ItemID: "tra-da", Qty: 1}, now)
	if ok || reason != "insufficient_inventory" {
		t.Fatalf("gift thiếu kho: ok=%v reason=%s", ok, reason)
	}
}

func TestTxDuplicateNotAppliedTwice(t *testing.T) {
	now := time.Now()
	acc := testAccount(500000)
	msg := clientMsg{TxID: "dup-1", Kind: "buy", ItemID: "banh-mi", Qty: 1, Amount: 8000}
	ok, _ := applyTx(acc, msg, now)
	if !ok || acc.Cash != 492000 {
		t.Fatalf("tx đầu sai: ok=%v cash=%d", ok, acc.Cash)
	}
	ok, reason := applyTx(acc, msg, now)
	if ok || reason != "duplicate" || acc.Cash != 492000 || acc.Inventory["banh-mi"] != 11 {
		t.Fatalf("tx trùng phải không áp lại: ok=%v reason=%s cash=%d inv=%v",
			ok, reason, acc.Cash, acc.Inventory)
	}
}

func TestTxEarnClampAndSpend(t *testing.T) {
	now := time.Now()
	acc := testAccount(500000)
	// Earn vượt trần 200000 bị kẹp.
	ok, _ := applyTx(acc, clientMsg{TxID: "e1", Kind: "earn", Amount: 99999999}, now)
	if !ok || acc.Cash != 700000 {
		t.Fatalf("earn kẹp trần sai: ok=%v cash=%d, muốn 700000", ok, acc.Cash)
	}
	// Earn âm kẹp về 0.
	ok, _ = applyTx(acc, clientMsg{TxID: "e2", Kind: "earn", Amount: -5000}, now)
	if !ok || acc.Cash != 700000 {
		t.Fatalf("earn âm sai: ok=%v cash=%d", ok, acc.Cash)
	}
	// Spend đủ tiền trừ; spend quá cash bị từ chối.
	ok, _ = applyTx(acc, clientMsg{TxID: "e3", Kind: "spend", Amount: 200000}, now)
	if !ok || acc.Cash != 500000 {
		t.Fatalf("spend sai: ok=%v cash=%d", ok, acc.Cash)
	}
	ok, reason := applyTx(acc, clientMsg{TxID: "e4", Kind: "spend", Amount: 5000000}, now)
	if ok || reason != "insufficient_cash" || acc.Cash != 500000 {
		t.Fatalf("spend thiếu tiền: ok=%v reason=%s cash=%d", ok, reason, acc.Cash)
	}
}

func TestTxRateLimits(t *testing.T) {
	now := time.Now()
	acc := testAccount(500000)
	// Earn tối đa 20/phút: lần 21 bị rate_limit.
	for i := 0; i < 20; i++ {
		ok, reason := applyTx(acc, clientMsg{TxID: "earn-" + string(rune('a'+i)), Kind: "earn", Amount: 1}, now)
		if !ok {
			t.Fatalf("earn %d phải ok, reason=%s", i+1, reason)
		}
	}
	ok, reason := applyTx(acc, clientMsg{TxID: "earn-21", Kind: "earn", Amount: 1}, now)
	if ok || reason != "rate_limit" {
		t.Fatalf("earn 21 phải rate_limit: ok=%v reason=%s", ok, reason)
	}
}

// ---------- Persistence ----------

func TestSnapshotSaveLoad(t *testing.T) {
	file := filepath.Join(t.TempDir(), "hangrong-data.json")
	h1 := newHub(file)
	key, ephemeral := tokenKey("token-bi-mat-123")
	if ephemeral {
		t.Fatal("token 16 ký tự phải hợp lệ")
	}
	acc := newAccount("Chị Ba", 1)
	h1.accounts[key] = acc
	now := time.Now()
	applyTx(acc, clientMsg{TxID: "persist-1", Kind: "buy", ItemID: "hu-tieu", Qty: 4, Amount: 60000}, now)
	applyTx(acc, clientMsg{TxID: "persist-2", Kind: "sell", ItemID: "hu-tieu", Qty: 1, Amount: 30000}, now)
	h1.saveNow()

	// File không được chứa token thô.
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "token-bi-mat-123") {
		t.Fatal("snapshot chứa token thô!")
	}

	// Hub mới (mô phỏng restart) nạp lại đúng account.
	h2 := newHub(file)
	loaded, exists := h2.accounts[key]
	if !exists {
		t.Fatal("restart xong mất account")
	}
	if loaded.Cash != 500000-60000+30000 || loaded.Inventory["hu-tieu"] != 3 ||
		loaded.Revenue != 30000 || loaded.Name != "Chị Ba" || loaded.Level != 1 {
		t.Fatalf("account nạp lại sai: %+v", loaded)
	}
	// txId cũ vẫn chống trùng sau restart.
	ok, reason := applyTx(loaded, clientMsg{TxID: "persist-1", Kind: "buy", ItemID: "hu-tieu", Qty: 4, Amount: 60000}, now)
	if ok || reason != "duplicate" {
		t.Fatalf("txId sau restart phải duplicate: ok=%v reason=%s", ok, reason)
	}
}

func TestTokenKeyValidation(t *testing.T) {
	if _, eph := tokenKey("ngan"); !eph {
		t.Error("token <8 ký tự phải ephemeral")
	}
	if _, eph := tokenKey(strings.Repeat("a", 65)); !eph {
		t.Error("token >64 ký tự phải ephemeral")
	}
	k1, eph1 := tokenKey("token-hop-le-1")
	k2, _ := tokenKey("token-hop-le-1")
	if eph1 || k1 != k2 || len(k1) != 64 {
		t.Errorf("hash token phải ổn định 64 hex: %q %q", k1, k2)
	}
}

func TestCatalogComplete(t *testing.T) {
	if len(catalog) != 26 {
		t.Fatalf("catalog phải 26 món, được %d", len(catalog))
	}
	if catalog["kem-chuoi"] != (catalogItem{3000, 7000}) ||
		catalog["hoa-tuoi"] != (catalogItem{15000, 35000}) {
		t.Fatal("giá catalog lệch spec")
	}
}

// 2 tab cùng máy: chung account token + tên, khác session -> 2 nhân vật
// cùng tồn tại, tên hiển thị có hậu tố, spawn lệch nhau.
func TestSameAccountTwoSessionsSeeEachOther(t *testing.T) {
	h := newHub("")
	mk := func(session string) *player {
		client, server := net.Pipe()
		go func() { // nuốt welcome frame
			buf := make([]byte, 8192)
			for {
				if _, err := client.Read(buf); err != nil {
					return
				}
			}
		}()
		p := &player{conn: &WSConn{conn: server, reader: bufio.NewReader(server)}}
		h.handleHello(p, clientMsg{Type: "hello", Name: "Bé Ba", Token: "shared-token-123", Session: session, Area: "street"})
		return p
	}
	a := mk("session-aaaa-1111")
	b := mk("session-bbbb-2222")
	if a.id == b.id {
		t.Fatalf("2 session trùng id %q", a.id)
	}
	if a.account != b.account {
		t.Fatal("cùng token phải chung account (tiền/kho không nhân đôi)")
	}
	if b.x == a.x {
		t.Fatalf("spawn chồng khít x=%v", a.x)
	}
	players := h.playersLocked()
	if len(players) != 2 {
		t.Fatalf("playersLocked=%d, muốn 2", len(players))
	}
	names := map[string]bool{}
	for _, pl := range players {
		names[pl.Name] = true
	}
	if !names["Bé Ba"] || !names["Bé Ba (2)"] {
		t.Fatalf("tên hiển thị không phân biệt: %v", names)
	}
	if sanitizeSession("bad session!") != "" || sanitizeSession("ok-session-1") == "" {
		t.Fatal("sanitizeSession sai")
	}
}
