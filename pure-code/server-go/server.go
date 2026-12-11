package main

// server.go — HTTP handlers: /health, / (trang trạng thái), /ws.

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"html"
	"net/http"
	"time"
)

// newPlayerID sinh id ngẫu nhiên "p-xxxxxxxx" (8 byte hex).
func newPlayerID() string {
	var b [4]byte
	if _, err := rand.Read(b[:]); err != nil {
		return fmt.Sprintf("p-%d", time.Now().UnixNano())
	}
	return "p-" + hex.EncodeToString(b[:])
}

// healthHandler: GET /health -> {"ok":true,"players":N,"uptime_seconds":...}
func healthHandler(hub *Hub) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"ok":true,"players":%d,"uptime_seconds":%d}`+"\n",
			hub.Count(), int(hub.Uptime().Seconds()))
	}
}

// statusHandler: GET / -> trang HTML nhỏ: số người chơi + cách nối.
func statusHandler(hub *Hub, port string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		players := hub.Snapshot()
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprintf(w, `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">`+
			`<meta name="viewport" content="width=device-width, initial-scale=1">`+
			`<title>Galacean Online Server</title></head><body style="font-family:system-ui;max-width:640px;margin:40px auto;padding:0 16px">`+
			`<h1>Galacean Online Server</h1>`+
			`<p>Đang chạy. Người chơi online: <b>%d</b> &middot; Uptime: %d giây</p>`+
			`<h2>Người chơi</h2><ul>`,
			len(players), int(hub.Uptime().Seconds()))
		if len(players) == 0 {
			fmt.Fprint(w, "<li>(chưa có ai — mở game với <code>?ws=</code> để nối)</li>")
		}
		for _, p := range players {
			fmt.Fprintf(w, "<li><code>%s</code> — x=%.2f, z=%.2f, yaw=%.2f</li>",
				html.EscapeString(p.ID), p.X, p.Z, p.Yaw)
		}
		fmt.Fprintf(w, `</ul><h2>Cách nối game</h2>`+
			`<p>Mở demo Galacean với tham số <code>?ws=ws://&lt;địa-chỉ-server&gt;:%s/ws</code>, ví dụ trên máy này:</p>`+
			`<p><code>index.html?ws=ws://localhost:%s/ws</code></p>`+
			`<p>Endpoint: <code>GET /health</code> (JSON), <code>GET /ws</code> (WebSocket).</p>`+
			`<p><i>v1: state chỉ trong bộ nhớ, không auth, không database. Tắt server là mất hết người chơi.</i></p>`+
			`</body></html>`, port, port)
	}
}

// wsHandler: GET /ws -> upgrade WebSocket, đăng ký người chơi, đọc message.
func wsHandler(hub *Hub) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		conn, err := UpgradeWebSocket(w, r)
		if err != nil {
			http.Error(w, "WebSocket upgrade thất bại: "+err.Error(), http.StatusBadRequest)
			return
		}
		p := &Player{
			ID:   newPlayerID(),
			conn: conn,
			send: make(chan []byte, 32),
			done: make(chan struct{}),
		}
		hub.Add(p)
		// Goroutine ghi: lấy message từ kênh send -> socket.
		go writePump(p)
		// Goroutine đọc (chạy ngay trong handler): đọc message -> hub.
		// Ping định kỳ để phát hiện client chết (trình duyệt tự trả pong).
		go pingPump(p)
		for {
			raw, err := conn.ReadMessage()
			if err != nil {
				break // client đóng / lỗi đọc -> ngắt
			}
			hub.HandleMessage(p, raw)
		}
		// Dọn dẹp: gỡ khỏi hub, đóng socket + kênh.
		hub.Remove(p)
		p.close()
		conn.Close()
	}
}

// writePump gửi message từ kênh p.send xuống socket; dừng khi p.done đóng.
func writePump(p *Player) {
	for {
		select {
		case msg := <-p.send:
			if err := p.conn.WriteText(msg); err != nil {
				return
			}
		case <-p.done:
			return
		}
	}
}

// pingPump gửi ping mỗi 30s; gửi lỗi (client chết) thì đóng kết nối.
func pingPump(p *Player) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-t.C:
			if err := p.conn.WritePing(); err != nil {
				p.close()
				p.conn.Close()
				return
			}
		case <-p.done:
			return
		}
	}
}
