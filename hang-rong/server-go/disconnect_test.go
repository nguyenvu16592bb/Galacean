package main

// disconnect_test.go — hồi quy lỗi disconnect liên tục khi nhiều người
// chơi (2026-12-12): write-pump không chặn hub, state coalesce, client
// chậm chỉ bị đá khi nghẽn kéo dài, session bị thay đóng mã 4001,
// rate-limit không disconnect, save copy sâu ngoài khóa.

import (
	"bufio"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// pipeConn tạo WSConn trên net.Pipe; đầu peer do test kiểm soát đọc/không.
func pipeConn() (*WSConn, net.Conn) {
	server, peer := net.Pipe()
	return &WSConn{conn: server, reader: bufio.NewReader(server)}, peer
}

// readFrame đọc 1 frame server->client (không mask) từ peer.
func readFrame(t *testing.T, peer net.Conn) (byte, []byte) {
	t.Helper()
	_ = peer.SetReadDeadline(time.Now().Add(5 * time.Second))
	var hdr [2]byte
	if _, err := io.ReadFull(peer, hdr[:]); err != nil {
		t.Fatalf("đọc header frame: %v", err)
	}
	n := int64(hdr[1] & 0x7F)
	switch n {
	case 126:
		var ext [2]byte
		if _, err := io.ReadFull(peer, ext[:]); err != nil {
			t.Fatalf("đọc ext len: %v", err)
		}
		n = int64(binary.BigEndian.Uint16(ext[:]))
	case 127:
		var ext [8]byte
		if _, err := io.ReadFull(peer, ext[:]); err != nil {
			t.Fatalf("đọc ext len: %v", err)
		}
		n = int64(binary.BigEndian.Uint64(ext[:]))
	}
	payload := make([]byte, n)
	if n > 0 {
		if _, err := io.ReadFull(peer, payload); err != nil {
			t.Fatalf("đọc payload frame: %v", err)
		}
	}
	return hdr[0] & 0x0F, payload
}

// Client chậm (không đọc) không được chặn broadcast/tick của người khác:
// trước sửa broadcast ghi đồng bộ kẹt tới write deadline 10s.
func TestBroadcastNotBlockedBySlowClient(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	slowConn, slowPeer := pipeConn()
	defer slowPeer.Close()
	fastConn, fastPeer := pipeConn()
	defer fastPeer.Close()
	h.players["slow"] = &player{id: "slow", hello: true, conn: slowConn}
	h.players["fast"] = &player{id: "fast", hello: true, conn: fastConn}

	done := make(chan struct{})
	go func() {
		for i := 0; i < 30; i++ {
			h.broadcastState("snapshot", []byte(fmt.Sprintf(`{"type":"snapshot","i":%d}`, i)))
			h.broadcast([]byte(`{"type":"chat","text":"hi"}`))
		}
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("broadcast bị chặn bởi client chậm")
	}
	// Client nhanh vẫn nhận được frame (event ưu tiên trước state).
	op, payload := readFrame(t, fastPeer)
	if op != opText || !strings.Contains(string(payload), `"chat"`) {
		t.Fatalf("client nhanh nhận sai frame op=%d payload=%s", op, payload)
	}
	// Client chậm: state coalesce còn tối đa 1 bản chờ, phần lớn bị bỏ.
	coalesced, _, _, pending := slowConn.Stats()
	if pending > 1 {
		t.Fatalf("state chờ của client chậm = %d, muốn <=1", pending)
	}
	if coalesced < 20 {
		t.Fatalf("coalesced = %d, muốn >=20/30 snapshot", coalesced)
	}
}

// Snapshot xếp hàng cho client chậm: chỉ bản mới nhất được gửi tiếp,
// không dồn 50 bản cũ.
func TestStateCoalesceKeepsLatestOnly(t *testing.T) {
	conn, peer := pipeConn()
	defer peer.Close()
	for i := 0; i < 50; i++ {
		conn.WriteState("snapshot", []byte(fmt.Sprintf(`{"i":%d}`, i)))
	}
	coalesced, _, _, pending := conn.Stats()
	if pending != 1 || coalesced < 40 {
		t.Fatalf("pending=%d coalesced=%d, muốn pending=1 coalesced>=40", pending, coalesced)
	}
	// Đọc hết: tối đa 2 frame (bản pump đã lấy + bản mới nhất #49).
	seen := []string{}
	for len(seen) < 3 {
		_, payload := readFrame(t, peer)
		seen = append(seen, string(payload))
		if string(payload) == `{"i":49}` {
			break
		}
	}
	if seen[len(seen)-1] != `{"i":49}` {
		t.Fatalf("frame cuối = %v, muốn bản mới nhất {\"i\":49}", seen)
	}
	if len(seen) > 2 {
		t.Fatalf("client chậm nhận %d frame state, muốn <=2 (coalesce)", len(seen))
	}
}

// Event queue đầy kéo dài mới đá, bằng Close 1013 có mã (không cắt trần).
func TestEventQueueFullCloses1013(t *testing.T) {
	conn, peer := pipeConn()
	defer peer.Close()
	// Frame đầu kẹt trong pump (peer chưa đọc), rồi lấp đầy FIFO.
	for i := 0; i < eventQueueCap+10; i++ {
		_ = conn.WriteText([]byte(fmt.Sprintf(`{"i":%d}`, i)))
	}
	if _, queueFull, _, _ := conn.Stats(); queueFull == 0 {
		t.Fatal("event queue đầy mà không ghi nhận queueFull")
	}
	// Xả peer: Close 1013 phải tới (ưu tiên sau frame đang ghi dở).
	for i := 0; i < eventQueueCap+10; i++ {
		op, payload := readFrame(t, peer)
		if op == opClose {
			code := int(binary.BigEndian.Uint16(payload[:2]))
			if code != 1013 {
				t.Fatalf("close code = %d, muốn 1013", code)
			}
			return
		}
	}
	t.Fatal("không nhận được Close frame khi event queue đầy")
}

// Reconnect cùng session: phiên cũ bị vô hiệu hóa + Close 4001 có lý do
// (client phân biệt với rớt mạng 1006 để không retry đá vòng lặp),
// phiên mới giữ nguyên, không nhân đôi nhân vật.
func TestReplacedSessionGetsClose4001(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	mk := func() (*player, chan []byte, chan int) {
		conn, peer := pipeConn()
		frames := make(chan []byte, 16)
		closes := make(chan int, 4)
		go func() {
			defer peer.Close()
			for {
				_ = peer.SetReadDeadline(time.Now().Add(5 * time.Second))
				var hdr [2]byte
				if _, err := io.ReadFull(peer, hdr[:]); err != nil {
					return
				}
				n := int64(hdr[1] & 0x7F)
				if n == 126 {
					var ext [2]byte
					if _, err := io.ReadFull(peer, ext[:]); err != nil {
						return
					}
					n = int64(binary.BigEndian.Uint16(ext[:]))
				}
				payload := make([]byte, n)
				if n > 0 {
					if _, err := io.ReadFull(peer, payload); err != nil {
						return
					}
				}
				if hdr[0]&0x0F == opClose && n >= 2 {
					closes <- int(binary.BigEndian.Uint16(payload[:2]))
					return
				}
				frames <- payload
			}
		}()
		return &player{conn: conn}, frames, closes
	}
	msg := clientMsg{Type: "hello", Name: "Chủ Quán", Token: "dup-token-123456",
		Session: "dup-session-1234", Area: "street"}
	oldP, _, oldCloses := mk()
	h.handleHello(oldP, msg)
	newP, newFrames, _ := mk()
	h.handleHello(newP, msg) // reconnect chồng khi phiên cũ còn sống

	select {
	case code := <-oldCloses:
		if code != 4001 {
			t.Fatalf("phiên cũ close code = %d, muốn 4001", code)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("phiên cũ không nhận Close frame")
	}
	if oldP.hello {
		t.Fatal("phiên cũ vẫn hello=true (move/chat của socket cũ còn hiệu lực)")
	}
	h.mu.Lock()
	registered := h.players[newP.id]
	count := len(h.players)
	h.mu.Unlock()
	if registered != newP || count != 1 {
		t.Fatalf("players đăng ký sai: count=%d registeredOK=%v", count, registered == newP)
	}
	if h.replacedSessions.Load() != 1 {
		t.Fatalf("replacedSessions = %d, muốn 1", h.replacedSessions.Load())
	}
	select {
	case payload := <-newFrames:
		if !strings.Contains(string(payload), `"welcome"`) {
			t.Fatalf("phiên mới frame đầu không phải welcome: %s", payload)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("phiên mới không nhận welcome")
	}
}

// Rate-limit move/chat vượt trần: bỏ gói/trả lỗi, KHÔNG disconnect.
func TestRateLimitDoesNotDisconnect(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	conn, peer := pipeConn()
	defer peer.Close()
	go func() { // nuốt mọi frame server gửi
		buf := make([]byte, 8192)
		for {
			if _, err := peer.Read(buf); err != nil {
				return
			}
		}
	}()
	p := &player{id: "p1", hello: true, conn: conn, account: newAccount("A", 0)}
	h.players["p1"] = p
	for i := 0; i < 300; i++ {
		h.handleMove(p, clientMsg{Type: "move", X: float64(i % 10), Z: 1})
	}
	for i := 0; i < 50; i++ {
		h.handleChat(p, clientMsg{Type: "chat", Text: "spam"})
	}
	if conn.isClosed() {
		t.Fatal("rate-limit làm đóng kết nối")
	}
	if !p.hello {
		t.Fatal("rate-limit làm mất trạng thái hello")
	}
}

// Heartbeat: ping đủ dày cho proxy idle, read deadline đủ dài cho
// điện thoại khóa màn hình ngắn (ít nhất 2 nhịp ping + dư).
func TestHeartbeatTiming(t *testing.T) {
	if pingInterval > 30*time.Second {
		t.Fatalf("pingInterval %v quá thưa, proxy idle có thể cắt", pingInterval)
	}
	if readTimeout < 2*pingInterval+10*time.Second {
		t.Fatalf("readTimeout %v quá ngắn so với ping %v", readTimeout, pingInterval)
	}
}

// tickLoop thật với 1 client chậm không đọc: client nhanh vẫn nhận
// snapshot đều ~10Hz, tick không kẹt.
func TestTickLoopUnaffectedBySlowClient(t *testing.T) {
	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	slowConn, slowPeer := pipeConn()
	defer slowPeer.Close()
	fastConn, fastPeer := pipeConn()
	defer fastPeer.Close()
	h.players["slow"] = &player{id: "slow", hello: true, conn: slowConn, name: "Slow"}
	h.players["fast"] = &player{id: "fast", hello: true, conn: fastConn, name: "Fast"}
	go h.tickLoop()

	snapshots := 0
	deadline := time.Now().Add(1200 * time.Millisecond)
	for time.Now().Before(deadline) && snapshots < 8 {
		op, payload := readFrame(t, fastPeer)
		if op == opText && strings.Contains(string(payload), `"snapshot"`) {
			snapshots++
		}
	}
	if snapshots < 8 {
		t.Fatalf("client nhanh chỉ nhận %d snapshot trong ~1.2s khi có client chậm", snapshots)
	}
	if h.tickMaxMs.Load() > 500 {
		t.Fatalf("tickMaxMs = %d, tick bị chặn", h.tickMaxMs.Load())
	}
}

// saveNow copy sâu: sửa account gốc sau khi clone không lọt vào bản lưu;
// saveNow đồng thời với mutation không race/panic (chạy -race để kiểm).
func TestSaveDeepCopyAndConcurrentSave(t *testing.T) {
	acc := newAccount("Chủ Quán", 1)
	acc.Inventory["tra-da"] = 7
	acc.SaveBlob = json.RawMessage(`{"cash":1}`)
	acc.Vehicles = []vehicleState{{UID: "v1", Upgrades: map[string]int{"engine": 2},
		Accessories: []string{"a"}}}
	acc.House = &houseState{Tier: "nha-go", Yard: []string{"cong"}}
	acc.Slots = []saveSlot{{ID: "s1", Inventory: map[string]int{"banh-mi": 3},
		Blob:     json.RawMessage(`{"x":1}`),
		Vehicles: []vehicleState{{UID: "v2", Upgrades: map[string]int{"brake": 1}}},
		House:    &houseState{Tier: "biet-thu", Decor: []decorItem{{UID: "d1"}}}}}

	cp := cloneAccountForSave(acc)
	acc.Inventory["tra-da"] = 99
	acc.SaveBlob[8] = '9'
	acc.Vehicles[0].Upgrades["engine"] = 5
	acc.Vehicles[0].Accessories[0] = "b"
	acc.House.Yard[0] = "san"
	acc.Slots[0].Inventory["banh-mi"] = 99
	acc.Slots[0].Blob[5] = '9'
	acc.Slots[0].Vehicles[0].Upgrades["brake"] = 5
	acc.Slots[0].House.Decor[0].UID = "d2"
	if cp.Inventory["tra-da"] != 7 || string(cp.SaveBlob) != `{"cash":1}` ||
		cp.Vehicles[0].Upgrades["engine"] != 2 || cp.Vehicles[0].Accessories[0] != "a" ||
		cp.House.Yard[0] != "cong" || cp.Slots[0].Inventory["banh-mi"] != 3 ||
		string(cp.Slots[0].Blob) != `{"x":1}` ||
		cp.Slots[0].Vehicles[0].Upgrades["brake"] != 1 ||
		cp.Slots[0].House.Decor[0].UID != "d1" {
		t.Fatalf("clone save không sâu: %+v", cp)
	}

	h := newHub(filepath.Join(t.TempDir(), "data.json"))
	h.accounts["k1"] = acc
	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < 20; j++ {
				h.saveNow()
			}
		}()
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		for j := 0; j < 200; j++ {
			h.mu.Lock()
			acc.Inventory["tra-da"] = j
			acc.Slots[0].Inventory["banh-mi"] = j
			h.mu.Unlock()
		}
	}()
	wg.Wait()
}
