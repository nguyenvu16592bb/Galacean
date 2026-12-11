package main

// hub.go — trạng thái phòng chơi trong bộ nhớ (v1: KHÔNG auth, KHÔNG database).
// Mẫu anti-cheat rút gọn từ server Cửu Long (server/anticheat.go):
// kẹp biên map + kẹp tốc độ về điểm xa nhất hợp lệ, thay vì kick ngay.

import (
	"encoding/json"
	"log"
	"math"
	"sync"
	"time"
)

const (
	// Biên map của demo Galacean: sân tròn bán kính 26 m, kẹp vuông -30..30.
	mapMin = -30.0
	mapMax = 30.0
	// Tốc độ tối đa cho phép: player Galacean chạy 5,5 m/s -> giới hạn 8 m/s.
	maxSpeed   = 8.0
	speedSlack = 1.0 // dung sai (m) cho trễ mạng / lệch tick
	// Chat: tối đa 5 tin / 10 giây / người (giống Cửu Long), mỗi tin 100 ký tự.
	chatMaxPerWindow = 5
	chatWindow       = 10 * time.Second
	chatMaxLen       = 100
	// Move: tối đa 30 gói/giây/người (client gửi tối đa 10/s) thì mới tính spam.
	maxMovesPerSec = 30
)

// ---- Message client -> server (JSON) ----

type clientMessage struct {
	Type string  `json:"type"`
	X    float64 `json:"x"`
	Z    float64 `json:"z"`
	Yaw  float64 `json:"yaw"`
	Text string  `json:"text"`
}

// ---- Message server -> client (JSON) ----

type playerPos struct {
	ID  string  `json:"id"`
	X   float64 `json:"x"`
	Z   float64 `json:"z"`
	Yaw float64 `json:"yaw"`
}

type serverMessage struct {
	Type    string      `json:"type"`
	ID      string      `json:"id,omitempty"`
	X       float64     `json:"x,omitempty"`
	Z       float64     `json:"z,omitempty"`
	Yaw     float64     `json:"yaw,omitempty"`
	Text    string      `json:"text,omitempty"`
	Players []playerPos `json:"players,omitempty"`
}

// Player là 1 người chơi đang nối.
type Player struct {
	ID        string
	X, Z, Yaw float64
	LastX     float64
	LastZ     float64
	LastMove  time.Time
	ChatTimes []time.Time
	// Đếm move trong 1 giây hiện tại (chống spam).
	moveWindowStart time.Time
	moveCount       int
	// Đếm số lần bị kẹp vị trí (log + cảnh báo, không kick ở v1).
	clamps   int
	conn     *WSConn
	send     chan []byte
	done     chan struct{}
	doneOnce sync.Once
}

func (p *Player) close() {
	p.doneOnce.Do(func() { close(p.done) })
}

// Hub giữ danh sách người chơi, mọi hàm đều khóa mutex.
type Hub struct {
	mu      sync.Mutex
	players map[string]*Player
	started time.Time
}

func NewHub() *Hub {
	return &Hub{players: make(map[string]*Player), started: time.Now()}
}

func (h *Hub) Count() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.players)
}

func (h *Hub) Uptime() time.Duration { return time.Since(h.started) }

// Add đăng ký người chơi mới, gửi welcome + snapshot cho riêng họ.
func (h *Hub) Add(p *Player) {
	h.mu.Lock()
	h.players[p.ID] = p
	snap := h.snapshotLocked()
	h.mu.Unlock()

	p.sendJSON(serverMessage{Type: "welcome", ID: p.ID})
	p.sendJSON(serverMessage{Type: "snapshot", Players: snap})
	log.Printf("[hub] + %s (tổng %d)", p.ID, h.Count())
}

// Remove gỡ người chơi, báo leave cho những người còn lại.
func (h *Hub) Remove(p *Player) {
	h.mu.Lock()
	if _, ok := h.players[p.ID]; !ok {
		h.mu.Unlock()
		return
	}
	delete(h.players, p.ID)
	rest := len(h.players)
	h.mu.Unlock()

	h.broadcastExcept(serverMessage{Type: "leave", ID: p.ID}, p.ID)
	log.Printf("[hub] - %s (còn %d)", p.ID, rest)
}

// snapshotLocked trả danh sách vị trí mọi người chơi (gọi khi đã khóa).
func (h *Hub) snapshotLocked() []playerPos {
	out := make([]playerPos, 0, len(h.players))
	for _, p := range h.players {
		out = append(out, playerPos{ID: p.ID, X: p.X, Z: p.Z, Yaw: p.Yaw})
	}
	return out
}

// Snapshot trả danh sách vị trí mọi người chơi (bản sao an toàn).
func (h *Hub) Snapshot() []playerPos {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.snapshotLocked()
}

// sendJSON gửi 1 message cho 1 người chơi (không chặn: kênh đầy thì bỏ).
func (p *Player) sendJSON(msg serverMessage) {
	b, err := json.Marshal(msg)
	if err != nil {
		return
	}
	select {
	case p.send <- b:
	default:
		// Kênh gửi đầy (client chậm) -> bỏ gói này, không kẹt hub.
	}
}

// broadcastExcept gửi cho mọi người chơi trừ người có id loại trừ.
func (h *Hub) broadcastExcept(msg serverMessage, exceptID string) {
	b, err := json.Marshal(msg)
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for id, p := range h.players {
		if id == exceptID {
			continue
		}
		select {
		case p.send <- b:
		default:
		}
	}
}

// broadcastAll gửi cho mọi người chơi (dùng cho snapshot định kỳ).
func (h *Hub) broadcastAll(msg serverMessage) {
	h.broadcastExcept(msg, "")
}

// clampFloat kẹp v về [lo, hi]; NaN/Inf thì trả về fallback.
func clampFloat(v, lo, hi, fallback float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return fallback
	}
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// ValidateMove kiểm tra 1 gói move, trả về vị trí đã hiệu chỉnh.
// Không tin client: kẹp biên map, kẹp tốc độ về điểm xa nhất hợp lệ.
func (h *Hub) ValidateMove(p *Player, m clientMessage, now time.Time) (x, z, yaw float64) {
	x = clampFloat(m.X, mapMin, mapMax, p.LastX)
	z = clampFloat(m.Z, mapMin, mapMax, p.LastZ)
	yaw = clampFloat(m.Yaw, -math.Pi*4, math.Pi*4, p.Yaw)
	if math.IsNaN(yaw) || math.IsInf(yaw, 0) {
		yaw = p.Yaw
	}

	if !p.LastMove.IsZero() {
		dt := now.Sub(p.LastMove).Seconds()
		if dt <= 0 {
			dt = 0.001
		}
		dx, dz := x-p.LastX, z-p.LastZ
		dist := math.Hypot(dx, dz)
		allowed := maxSpeed*dt + speedSlack
		if dist > allowed {
			ratio := allowed / dist
			x = p.LastX + dx*ratio
			z = p.LastZ + dz*ratio
			p.clamps++
			// Log thưa: chỉ log lần kẹp thứ 1, 10, 50, 100... để khỏi ngập log.
			if p.clamps == 1 || p.clamps%50 == 0 {
				log.Printf("[anti-cheat] %s di chuyển quá nhanh (%.1fm > cho phép %.1fm), đã kẹp vị trí (lần %d)",
					p.ID, dist, allowed, p.clamps)
			}
		}
	}
	return x, z, yaw
}

// moveAllowed chống spam move: quá maxMovesPerSec gói trong 1 giây thì bỏ gói.
func (p *Player) moveAllowed(now time.Time) bool {
	if now.Sub(p.moveWindowStart) >= time.Second {
		p.moveWindowStart = now
		p.moveCount = 0
	}
	p.moveCount++
	return p.moveCount <= maxMovesPerSec
}

// chatAllowed: tối đa chatMaxPerWindow tin trong chatWindow (sliding window).
func (p *Player) chatAllowed(now time.Time) bool {
	cutoff := now.Add(-chatWindow)
	kept := p.ChatTimes[:0]
	for _, t := range p.ChatTimes {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	p.ChatTimes = kept
	if len(p.ChatTimes) >= chatMaxPerWindow {
		return false
	}
	p.ChatTimes = append(p.ChatTimes, now)
	return true
}

// HandleMessage xử lý 1 message từ 1 người chơi. Chạy trong goroutine đọc của họ.
// Message lạ / sai định dạng: bỏ qua, không bao giờ crash server.
func (h *Hub) HandleMessage(p *Player, raw []byte) {
	var m clientMessage
	if err := json.Unmarshal(raw, &m); err != nil {
		return // JSON hỏng -> bỏ qua
	}
	now := time.Now()
	switch m.Type {
	case "move":
		h.mu.Lock()
		if !p.moveAllowed(now) {
			h.mu.Unlock()
			return
		}
		x, z, yaw := h.ValidateMove(p, m, now)
		p.X, p.Z, p.Yaw = x, z, yaw
		p.LastX, p.LastZ, p.LastMove = x, z, now
		h.mu.Unlock()
		h.broadcastExcept(serverMessage{Type: "move", ID: p.ID, X: x, Z: z, Yaw: yaw}, p.ID)
	case "attack":
		// Chém: chỉ báo cho người khác thấy (không có logic sát thương ở v1).
		h.broadcastExcept(serverMessage{Type: "attack", ID: p.ID}, p.ID)
	case "chat":
		text := m.Text
		if len([]rune(text)) > chatMaxLen {
			text = string([]rune(text)[:chatMaxLen])
		}
		if text == "" {
			return
		}
		h.mu.Lock()
		ok := p.chatAllowed(now)
		h.mu.Unlock()
		if !ok {
			return // spam chat -> bỏ qua lặng lẽ
		}
		h.broadcastExcept(serverMessage{Type: "chat", ID: p.ID, Text: text}, p.ID)
	default:
		// Type lạ -> bỏ qua.
	}
}
