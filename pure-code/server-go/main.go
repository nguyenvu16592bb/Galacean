package main

// main.go — Galacean Online Server (Go, stdlib-only, không cần mạng để build).
//
// Chạy:  go run ./server-go        (hoặc: go build -o galacean-server ./server-go && ./galacean-server)
// Port mặc định 8083, đổi bằng biến môi trường PORT, ví dụ: PORT=8084 go run ./server-go
//
// Endpoint:
//   GET /        trang trạng thái (số người chơi + cách nối)
//   GET /health  {"ok":true,"players":N,"uptime_seconds":...}
//   GET /ws      WebSocket: welcome -> snapshot -> move/attack/chat/leave
//
// v1: state chỉ trong bộ nhớ, không auth, không database (PostgreSQL để vòng sau).
// Raylib KHÔNG được dùng làm server: raylib là engine client 3D (render/input/
// audio), không có stack server/networking — viết server socket C bằng raylib
// khó hơn mà không lợi gì. Go + WebSocket chuẩn là đúng công cụ cho việc này.

import (
	"log"
	"net/http"
	"os"
	"time"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8083"
	}
	hub := NewHub()

	// Snapshot định kỳ mỗi 1 giây: lưới an toàn nếu 1 gói move bị mất.
	go func() {
		t := time.NewTicker(time.Second)
		defer t.Stop()
		for range t.C {
			if hub.Count() == 0 {
				continue
			}
			hub.broadcastAll(serverMessage{Type: "snapshot", Players: hub.Snapshot()})
		}
	}()

	mux := http.NewServeMux()
	mux.HandleFunc("/health", healthHandler(hub))
	mux.HandleFunc("/ws", wsHandler(hub))
	mux.HandleFunc("/", statusHandler(hub, port))

	addr := ":" + port
	log.Printf("[server] Galacean Online Server đang chạy tại http://localhost%s  (ws://localhost%s/ws)", addr, addr)
	log.Printf("[server] Mở game: index.html?ws=ws://localhost%s/ws", addr)
	if err := http.ListenAndServe(addr, mux); err != nil {
		log.Fatalf("[server] Không chạy được: %v", err)
	}
}
