package main

// Công tắc tạm tắt Chat + Giao dịch trực tiếp (user yêu cầu 2026-12-15:
// "tắt tạm cho tôi chat với giao dịch"). KHÔNG gỡ tính năng: chỉ cờ
// bật/tắt phía server, mặc định TẮT, bật lại ngay qua nút ⚙️ Tính năng
// trong game (POST /api/features) hoặc action WS featSet, không sửa code.
//
// Trạng thái bền qua restart: file JSON cạnh DATA_FILE
// (hangrong-features.json, đổi bằng env FEATURE_FLAGS_FILE; Dockerfile
// đặt /data/hangrong-features.json). File chưa có: seed từ env
// CHAT_ENABLED/TRADE_ENABLED nếu đặt, không thì TẮT cả hai.
// Bảo vệ nút bật/tắt: đặt env FEATURE_ADMIN_KEY thì POST/featSet phải
// kèm đúng khóa; chưa đặt thì người chơi đã vào game bấm được (tiện cho
// chủ game trên điện thoại) — nên đặt khóa khi mở cho đông người chơi.
//
// Khi tắt, server từ chối (chống lách client):
//   - Chat: type="chat" (phố), chatChannel, guildChat, socChatSend (DM),
//     gdChat (bang), arenaChat, pvpChat, nbBoardPost, feedPost.
//     Đọc lịch sử (socChatList/gdChatList/...) vẫn được.
//   - Giao dịch trực tiếp người-với-người: ixTradeRequest/Respond/Offer/
//     Lock/Confirm + shpTradeCreate/Offer/Lock/Confirm. Hủy (ixTradeCancel)
//     + xem trạng thái/lịch sử vẫn được. Tắt giao dịch sẽ hủy an toàn mọi
//     phiên đang dở (chưa chuyển đồ/tiền nên không mất gì).
// KHÔNG đụng: bán hàng NPC/sạp/chợ đầu mối, mua bán với hệ thống, chợ
// niêm yết/đấu giá, quà tặng, thư, save/kinh tế.

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type featureFlags struct {
	ChatEnabled  bool  `json:"chatEnabled"`
	TradeEnabled bool  `json:"tradeEnabled"`
	UpdatedAt    int64 `json:"updatedAt"`
}

func envBoolSeed(name string) (bool, bool) {
	v := strings.ToLower(strings.TrimSpace(os.Getenv(name)))
	switch v {
	case "1", "true", "on", "yes":
		return true, true
	case "0", "false", "off", "no":
		return false, true
	}
	return false, false
}

// loadFeatureFlagsLocked gọi trong newHub (chưa có goroutine nào khác).
func (h *hub) loadFeatureFlags() {
	h.featFile = os.Getenv("FEATURE_FLAGS_FILE")
	if h.featFile == "" {
		h.featFile = filepath.Join(filepath.Dir(h.dataFile), "hangrong-features.json")
	}
	// Mặc định TẮT theo yêu cầu user; env chỉ seed lần đầu chưa có file.
	h.featChat, h.featTrade = false, false
	if v, ok := envBoolSeed("CHAT_ENABLED"); ok {
		h.featChat = v
	}
	if v, ok := envBoolSeed("TRADE_ENABLED"); ok {
		h.featTrade = v
	}
	if raw, err := os.ReadFile(h.featFile); err == nil {
		var f featureFlags
		if json.Unmarshal(raw, &f) == nil {
			h.featChat, h.featTrade = f.ChatEnabled, f.TradeEnabled
		}
	} else {
		h.saveFeatureFlagsLocked() // ghi file ngay để trạng thái bền từ đầu
	}
	log.Printf("tính năng: chat=%v giao dịch=%v (file %s)", h.featChat, h.featTrade, h.featFile)
}

// saveFeatureFlagsLocked: caller giữ hub.mu (hoặc lúc khởi tạo).
func (h *hub) saveFeatureFlagsLocked() {
	raw, err := json.MarshalIndent(featureFlags{
		ChatEnabled: h.featChat, TradeEnabled: h.featTrade,
		UpdatedAt: time.Now().UnixMilli(),
	}, "", " ")
	if err != nil {
		return
	}
	tmp := h.featFile + ".tmp"
	if os.WriteFile(tmp, raw, 0o600) == nil {
		_ = os.Rename(tmp, h.featFile)
	}
}

func (h *hub) featureStateLocked() map[string]any {
	return map[string]any{
		"ok": true, "chatEnabled": h.featChat, "tradeEnabled": h.featTrade,
		"needAdmin": os.Getenv("FEATURE_ADMIN_KEY") != "",
	}
}

// setFeaturesLocked đổi cờ (nil = giữ nguyên), lưu bền, hủy phiên giao
// dịch đang dở nếu vừa tắt giao dịch. Caller giữ hub.mu; trả pushes cần
// gửi SAU khi nhả khóa (push hủy trade + broadcast trạng thái mới).
func (h *hub) setFeaturesLocked(chat, trade *bool, now time.Time) []outMsg {
	wasTrade := h.featTrade
	if chat != nil {
		h.featChat = *chat
	}
	if trade != nil {
		h.featTrade = *trade
	}
	h.saveFeatureFlagsLocked()
	var pushes []outMsg
	if wasTrade && !h.featTrade {
		pushes = append(pushes, h.cancelOpenTradesLocked(now)...)
	}
	if payload, err := json.Marshal(map[string]any{
		"type": "featureFlags", "chatEnabled": h.featChat,
		"tradeEnabled": h.featTrade,
	}); err == nil {
		var all []*player
		for _, p := range h.players {
			if p.hello && p.conn != nil {
				all = append(all, p)
			}
		}
		if len(all) > 0 {
			pushes = append(pushes, outMsg{to: all, payload: payload})
		}
	}
	log.Printf("tính năng đổi: chat=%v giao dịch=%v", h.featChat, h.featTrade)
	return pushes
}

// cancelOpenTradesLocked hủy an toàn mọi phiên giao dịch trực tiếp đang
// dở (ix + shp). Cả hai hệ đều chưa chuyển đồ/tiền trước khi chốt nên
// hủy không mất gì. Caller giữ hub.mu (thứ tự khóa hub -> ix/shp như
// socialLocked).
func (h *hub) cancelOpenTradesLocked(now time.Time) []outMsg {
	var pushes []outMsg
	ixMu.Lock()
	st := ixLoadLocked()
	changed := false
	for _, tr := range st.Trades {
		if tr.open() {
			pushes = append(pushes, h.ixCloseTradeLocked(st, tr, "cancelled", "trade_disabled", now)...)
			changed = true
		}
	}
	if changed {
		ixSaveLocked()
	}
	ixMu.Unlock()

	shpMu.Lock()
	sst := shpLoadLocked()
	changed = false
	for _, tr := range sst.Trades {
		if !tr.Done {
			tr.Done = true // chưa chốt = chưa chuyển đồ/tiền
			changed = true
		}
	}
	if changed {
		shpSaveLocked()
	}
	shpMu.Unlock()
	return pushes
}

// Action chat bị chặn khi tắt chat (gửi mới; đọc lịch sử vẫn được).
var chatSendActions = map[string]bool{
	"chatChannel": true, "guildChat": true, "socChatSend": true,
	"gdChat": true, "arenaChat": true, "pvpChat": true,
	"nbBoardPost": true, "feedPost": true,
}

// Action giao dịch trực tiếp bị chặn khi tắt giao dịch (hủy/xem vẫn được).
var tradeActions = map[string]bool{
	"ixTradeRequest": true, "ixTradeRespond": true, "ixTradeOffer": true,
	"ixTradeLock": true, "ixTradeConfirm": true,
	"shpTradeCreate": true, "shpTradeOffer": true, "shpTradeLock": true,
	"shpTradeConfirm": true,
}

// featureGateLocked kiểm 1 action social có bị công tắc chặn không.
// Trả (reply lỗi, true) nếu chặn. Caller giữ hub.mu (socialLocked).
func (h *hub) featureGateLocked(action string) (map[string]any, bool) {
	if !h.featChat && chatSendActions[action] {
		r := errReply(action, "chat_disabled")
		r["message"] = "Chat đang tạm tắt"
		return r, true
	}
	if !h.featTrade && tradeActions[action] {
		r := errReply(action, "trade_disabled")
		r["message"] = "Giao dịch đang tạm tắt"
		return r, true
	}
	return nil, false
}

func featureAdminOK(key string) bool {
	want := os.Getenv("FEATURE_ADMIN_KEY")
	return want == "" || (key != "" && key == want)
}

// handleFeaturesHTTP: GET /api/features đọc trạng thái;
// POST /api/features {chatEnabled?, tradeEnabled?, adminKey?} đổi cờ.
func (h *hub) handleFeaturesHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method == http.MethodGet {
		h.mu.Lock()
		state := h.featureStateLocked()
		h.mu.Unlock()
		_ = json.NewEncoder(w).Encode(state)
		return
	}
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "method"})
		return
	}
	var body struct {
		ChatEnabled  *bool  `json:"chatEnabled"`
		TradeEnabled *bool  `json:"tradeEnabled"`
		AdminKey     string `json:"adminKey"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "bad_json"})
		return
	}
	if !featureAdminOK(body.AdminKey) {
		w.WriteHeader(http.StatusForbidden)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "reason": "need_admin_key"})
		return
	}
	h.mu.Lock()
	pushes := h.setFeaturesLocked(body.ChatEnabled, body.TradeEnabled, time.Now())
	state := h.featureStateLocked()
	h.mu.Unlock()
	h.writePushes(pushes)
	_ = json.NewEncoder(w).Encode(state)
}

// featLocked: action WS featState/featSet (client dùng WS cũng đổi được).
// featSet nhận cờ qua msg.Text JSON {"chatEnabled":..,"tradeEnabled":..,
// "adminKey":..} để không thêm trường vào clientMsg.
func (h *hub) featLocked(p *player, msg clientMsg, now time.Time) (map[string]any, []outMsg) {
	switch msg.Action {
	case "featState":
		return okReply("featState", h.featureStateLocked()), nil
	case "featSet":
		var body struct {
			ChatEnabled  *bool  `json:"chatEnabled"`
			TradeEnabled *bool  `json:"tradeEnabled"`
			AdminKey     string `json:"adminKey"`
		}
		if msg.Text != "" {
			_ = json.Unmarshal([]byte(msg.Text), &body)
		}
		if !featureAdminOK(body.AdminKey) {
			return errReply("featSet", "need_admin_key"), nil
		}
		pushes := h.setFeaturesLocked(body.ChatEnabled, body.TradeEnabled, now)
		return okReply("featSet", h.featureStateLocked()), pushes
	}
	return errReply(msg.Action, "unknown_action"), nil
}
