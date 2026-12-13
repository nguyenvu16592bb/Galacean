// google_auth.go — Đăng nhập Google (Google Identity Services, ID-token
// flow) cho Ông Chủ Chợ Lớn. Hướng dẫn kích hoạt: docs/GOOGLE-LOGIN.md.
//
// Cách hoạt động (không cần client secret):
//   - Client lấy ID token từ nút GIS rồi POST /auth/google {idToken,
//     currentToken?}. Server verify ID token qua endpoint tokeninfo của
//     Google (chữ ký do Google kiểm), rồi tự kiểm aud/iss/exp/sub.
//   - Token tài khoản game suy ổn định từ `sub` bằng HMAC-SHA256 với
//     secret server (env AUTH_SECRET, hoặc secret tự sinh lưu bền cạnh
//     DATA_FILE). Cùng 1 tài khoản Google -> cùng 1 token -> cùng nhân
//     vật trên mọi máy, đi qua đúng đường tokenKey/accounts như guest.
//   - Liên kết guest: currentToken có account mà Google chưa có account
//     -> re-key account guest sang token Google (giữ tiền/kho/cấp/slot/
//     xe/nhà/thú + hồ sơ hòm đồ/street/PvP + listing chợ/xe). Cả hai đã
//     có account -> giữ account Google, KHÔNG gộp, báo linked=false,
//     merged=false, conflict=true để client hỏi người chơi trước khi
//     đổi token. Guest không đăng nhập Google chơi như cũ, không đổi gì.
//
// Env:
//
//	GOOGLE_CLIENT_ID  OAuth Client ID (Web) — thiếu thì /auth/config trả
//	                  googleClientId=null và client hiện hướng dẫn ngắn.
//	AUTH_SECRET       (tùy chọn) secret HMAC; đặt 1 lần rồi KHÔNG đổi
//	                  (đổi = token Google đổi = nhân vật cũ không khớp).
//	                  Không đặt: server tự sinh file "<DATA_FILE>.authsecret"
//	                  (0600) cạnh file save — phải nằm trên Volume bền.
package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// googleClaims: các claim cần từ ID token. tokeninfo trả exp và
// email_verified dạng chuỗi nên parse linh hoạt cả chuỗi lẫn số/bool.
type googleClaims struct {
	Sub           string
	Email         string
	Name          string
	Aud           string
	Iss           string
	Exp           int64 // unix giây
	EmailVerified bool
}

func (c *googleClaims) UnmarshalJSON(data []byte) error {
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	str := func(k string) string {
		var s string
		if v, ok := raw[k]; ok {
			_ = json.Unmarshal(v, &s)
		}
		return s
	}
	c.Sub, c.Email, c.Name, c.Aud, c.Iss = str("sub"), str("email"), str("name"), str("aud"), str("iss")
	if v, ok := raw["exp"]; ok {
		var n int64
		if json.Unmarshal(v, &n) == nil {
			c.Exp = n
		} else if s := str("exp"); s != "" {
			c.Exp, _ = strconv.ParseInt(s, 10, 64)
		}
	}
	if v, ok := raw["email_verified"]; ok {
		var b bool
		if json.Unmarshal(v, &b) == nil {
			c.EmailVerified = b
		} else {
			c.EmailVerified = str("email_verified") == "true"
		}
	}
	return nil
}

// googleTokenInfoURL: endpoint verify ID token của Google (Google kiểm
// chữ ký JWT; server kiểm tiếp aud/iss/exp/sub ở validateGoogleClaims).
var googleTokenInfoURL = "https://oauth2.googleapis.com/tokeninfo"

var googleHTTPClient = &http.Client{Timeout: 6 * time.Second}

// googleFetchClaims lấy claims từ ID token qua tokeninfo. Biến hàm để
// test thay verifier giả (không gọi mạng thật trong go test).
var googleFetchClaims = func(idToken string) (*googleClaims, error) {
	u := googleTokenInfoURL + "?id_token=" + url.QueryEscape(idToken)
	resp, err := googleHTTPClient.Get(u)
	if err != nil {
		return nil, fmt.Errorf("tokeninfo: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("tokeninfo status %d", resp.StatusCode)
	}
	var claims googleClaims
	if err := json.Unmarshal(body, &claims); err != nil {
		return nil, fmt.Errorf("tokeninfo parse: %w", err)
	}
	return &claims, nil
}

// validateGoogleClaims kiểm claims sau khi Google đã xác thực chữ ký.
// Trả mã lý do ngắn để client/docs gỡ lỗi (không lộ dữ liệu nhạy cảm).
func validateGoogleClaims(c *googleClaims, clientID string, now time.Time) (reason string, ok bool) {
	switch {
	case c == nil || strings.TrimSpace(c.Sub) == "":
		return "missing_sub", false
	case len(c.Sub) > 255:
		return "sub_too_long", false
	case c.Aud != clientID:
		return "aud_mismatch", false
	case c.Iss != "accounts.google.com" && c.Iss != "https://accounts.google.com":
		return "iss_mismatch", false
	case c.Exp <= now.Unix():
		return "expired", false
	}
	return "", true
}

func googleClientID() string {
	return strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_ID"))
}

// authSecret: env AUTH_SECRET nếu có; không thì secret tự sinh lưu bền
// cạnh DATA_FILE ("<DATA_FILE>.authsecret", 0600, tạo 1 lần). Đọc lại
// mỗi lần đăng nhập (rẻ) để không giữ trạng thái package-level và test
// dùng thư mục tạm riêng được. KHÔNG bao giờ ghi secret vào repo/log.
func (h *hub) authSecret() ([]byte, error) {
	if s := os.Getenv("AUTH_SECRET"); s != "" {
		if len(s) < 16 {
			log.Print("⚠️ AUTH_SECRET quá ngắn (<16 ký tự) — nên đặt chuỗi ngẫu nhiên dài ≥32 ký tự")
		}
		return []byte(s), nil
	}
	secretFile := h.dataFile + ".authsecret"
	for attempt := 0; attempt < 20; attempt++ {
		if b, err := os.ReadFile(secretFile); err == nil && len(b) >= 32 {
			return b, nil
		}
		// Tạo độc quyền: 2 đăng nhập đầu tiên cùng lúc chỉ 1 bên ghi,
		// bên còn lại đọc lại file của bên thắng ở vòng sau.
		f, err := os.OpenFile(secretFile, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err != nil {
			if os.IsExist(err) {
				time.Sleep(10 * time.Millisecond) // bên kia đang ghi dở
				continue
			}
			if mkErr := os.MkdirAll(filepath.Dir(secretFile), 0o700); mkErr == nil && attempt == 0 {
				continue
			}
			return nil, err
		}
		b := make([]byte, 32)
		if _, err := rand.Read(b); err != nil {
			_ = f.Close()
			_ = os.Remove(secretFile)
			return nil, err
		}
		if _, err := f.Write(b); err != nil {
			_ = f.Close()
			_ = os.Remove(secretFile)
			return nil, err
		}
		if err := f.Close(); err != nil {
			return nil, err
		}
		log.Printf("đã sinh secret đăng nhập Google tại %s (giữ file này trên Volume bền, đừng xóa/đổi)", secretFile)
		return b, nil
	}
	return nil, errors.New("không đọc/tạo được file secret cạnh DATA_FILE")
}

// googleAccountToken suy token tài khoản ổn định từ sub. Tiền tố "g1."
// để client/server nhận diện token Google (guest là 32 ký tự hex, không
// bao giờ trùng tiền tố này); độ dài 59 nằm trong khoảng tokenKey 8..64.
func googleAccountToken(secret []byte, sub string) string {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte("hangrong-google-v1:" + sub))
	return "g1." + hex.EncodeToString(mac.Sum(nil))[:56]
}

func authCORS(w http.ResponseWriter) {
	// Client có thể ở origin khác server (GitHub Pages -> Railway) nên
	// phải cho POST cross-origin; không dùng cookie nên "*" an toàn.
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
	w.Header().Set("Cache-Control", "no-store")
}

func writeAuthJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// handleAuthConfig: GET /auth/config -> {googleClientId: string|null}.
// Client ID là thông tin công khai (nằm trong nút GIS), không phải secret.
func (h *hub) handleAuthConfig(w http.ResponseWriter, r *http.Request) {
	authCORS(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodGet {
		writeAuthJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "method_not_allowed"})
		return
	}
	var clientID any
	if id := googleClientID(); id != "" {
		clientID = id
	}
	writeAuthJSON(w, http.StatusOK, map[string]any{"googleClientId": clientID})
}

// Chống spam /auth/google (mỗi lần gọi là 1 request tokeninfo tới
// Google): tối đa 60 lần/phút/IP. Sau proxy Railway lấy X-Forwarded-For.
var (
	authRateMu sync.Mutex
	authRateAt = map[string][]time.Time{}
)

func authRateAllow(r *http.Request, now time.Time) bool {
	ip := r.Header.Get("X-Forwarded-For")
	if i := strings.Index(ip, ","); i >= 0 {
		ip = ip[:i]
	}
	ip = strings.TrimSpace(ip)
	if ip == "" {
		host, _, err := net.SplitHostPort(r.RemoteAddr)
		if err != nil {
			host = r.RemoteAddr
		}
		ip = host
	}
	authRateMu.Lock()
	defer authRateMu.Unlock()
	cutoff := now.Add(-time.Minute)
	kept := authRateAt[ip][:0]
	for _, at := range authRateAt[ip] {
		if at.After(cutoff) {
			kept = append(kept, at)
		}
	}
	if len(kept) >= 60 {
		authRateAt[ip] = kept
		return false
	}
	authRateAt[ip] = append(kept, now)
	if len(authRateAt) > 4096 { // dọn map phình do IP rác
		for k, v := range authRateAt {
			if len(v) == 0 || !v[len(v)-1].After(cutoff) {
				delete(authRateAt, k)
			}
		}
	}
	return true
}

type googleLoginRequest struct {
	IDToken      string `json:"idToken"`
	CurrentToken string `json:"currentToken"`
}

// handleAuthGoogle: POST /auth/google {idToken, currentToken?} ->
// {ok, token, name, email, linked, merged, conflict, existingAccount,
// message}. merged luôn false: server không bao giờ tự gộp 2 nhân vật.
func (h *hub) handleAuthGoogle(w http.ResponseWriter, r *http.Request) {
	authCORS(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		writeAuthJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "method_not_allowed"})
		return
	}
	clientID := googleClientID()
	if clientID == "" {
		writeAuthJSON(w, http.StatusServiceUnavailable, map[string]any{
			"ok": false, "error": "google_not_configured",
			"message": "Đăng nhập Google chưa được bật trên server (thiếu GOOGLE_CLIENT_ID). Chơi khách vẫn bình thường.",
		})
		return
	}
	if !authRateAllow(r, time.Now()) {
		writeAuthJSON(w, http.StatusTooManyRequests, map[string]any{
			"ok": false, "error": "rate_limit", "message": "Đăng nhập quá nhiều lần, chờ 1 phút rồi thử lại.",
		})
		return
	}
	var req googleLoginRequest
	dec := json.NewDecoder(io.LimitReader(r.Body, 16<<10))
	if err := dec.Decode(&req); err != nil || strings.TrimSpace(req.IDToken) == "" || len(req.IDToken) > 4096 {
		writeAuthJSON(w, http.StatusBadRequest, map[string]any{
			"ok": false, "error": "bad_request", "message": "Thiếu ID token Google.",
		})
		return
	}
	claims, err := googleFetchClaims(req.IDToken)
	if err != nil {
		log.Printf("google login: verify ID token lỗi: %v", err)
		writeAuthJSON(w, http.StatusUnauthorized, map[string]any{
			"ok": false, "error": "invalid_id_token",
			"message": "Không xác thực được tài khoản Google, thử đăng nhập lại.",
		})
		return
	}
	if reason, ok := validateGoogleClaims(claims, clientID, time.Now()); !ok {
		log.Printf("google login: ID token bị từ chối (%s)", reason)
		writeAuthJSON(w, http.StatusUnauthorized, map[string]any{
			"ok": false, "error": "invalid_id_token", "reason": reason,
			"message": "ID token Google không hợp lệ (" + reason + "), thử đăng nhập lại.",
		})
		return
	}
	secret, err := h.authSecret()
	if err != nil {
		log.Printf("google login: không lấy được secret: %v", err)
		writeAuthJSON(w, http.StatusInternalServerError, map[string]any{
			"ok": false, "error": "server_secret_unavailable",
			"message": "Server chưa sẵn sàng cho đăng nhập Google, thử lại sau.",
		})
		return
	}
	googleToken := googleAccountToken(secret, claims.Sub)
	googleKey, _ := tokenKey(googleToken)

	h.mu.Lock()
	googleAcc, hasGoogle := h.accounts[googleKey]
	// Token hiện tại chỉ dùng để liên kết khi là token guest thật:
	// token Google của tài khoản KHÁC (đổi tài khoản) không được re-key
	// nhân vật sang tài khoản mới.
	var currentKey string
	var currentAcc *account
	if ct := strings.TrimSpace(req.CurrentToken); ct != "" && !strings.HasPrefix(ct, "g1.") {
		if key, ephemeral := tokenKey(ct); !ephemeral {
			currentKey = key
			currentAcc = h.accounts[key]
		}
	}
	linked, conflict, rekeyed := false, false, false
	acc := googleAcc
	switch {
	case hasGoogle && currentAcc != nil && currentKey != googleKey:
		// Cả hai đã có nhân vật: giữ nhân vật Google, không gộp, không
		// xóa nhân vật khách (vẫn nằm trên server dưới token cũ).
		conflict = true
	case !hasGoogle && currentAcc != nil:
		// Liên kết: chuyển nguyên account guest sang khóa Google.
		delete(h.accounts, currentKey)
		h.accounts[googleKey] = currentAcc
		currentAcc.ephemeral = false
		h.rekeyAccountRefsLocked(currentKey, googleKey)
		for _, p := range h.players {
			if p.accountKey == currentKey {
				p.accountKey = googleKey
			}
		}
		acc, linked, rekeyed = currentAcc, true, true
		h.markDirtyLocked()
	case hasGoogle:
		// Đăng nhập lại đúng tài khoản Google đang dùng / máy mới.
		linked = strings.TrimSpace(req.CurrentToken) == googleToken
	}
	existing := acc != nil
	name := truncateRunes(strings.TrimSpace(claims.Name), 100)
	if existing && acc.Name != "" {
		name = acc.Name // tên nhân vật trong game, không phải tên Google
	}
	email := truncateRunes(strings.TrimSpace(claims.Email), 254)
	char, outfit := 0, ""
	if existing {
		char, outfit = acc.Char, acc.Outfit
	}
	h.mu.Unlock()

	var message string
	switch {
	case conflict:
		message = "Tài khoản Google này đã có nhân vật riêng. Nhân vật khách hiện tại sẽ KHÔNG được gộp (vẫn giữ trên server dưới token cũ)."
	case rekeyed:
		message = "Đã liên kết nhân vật hiện tại với tài khoản Google — tiền, kho và tiến trình giữ nguyên."
	case existing:
		message = "Đã đăng nhập Google — vào lại đúng nhân vật của tài khoản này."
	default:
		message = "Đã đăng nhập Google — tạo nhân vật mới sẽ gắn với tài khoản này."
	}
	log.Printf("google login: linked=%v conflict=%v existing=%v", linked, conflict, existing)
	resp := map[string]any{
		"ok": true, "token": googleToken, "name": name, "email": email,
		"linked": linked, "merged": false, "conflict": conflict,
		"existingAccount": existing, "message": message,
	}
	if existing {
		resp["char"] = char
		resp["outfit"] = outfit
	}
	writeAuthJSON(w, http.StatusOK, resp)
}

// rekeyAccountRefsLocked chuyển mọi dữ liệu khóa theo accountKey từ
// khóa guest sang khóa Google khi liên kết, để nhân vật không mất hòm
// đồ/trang bị (inventory_pro), hồ sơ đánh đường phố (street_pro), hồ sơ
// PvP (pvp) và listing chợ/xe đang rao. Các module khóa theo TÊN nhân
// vật (bang hội, xã hội, hàng xóm, shop...) không cần chuyển vì liên
// kết không đổi tên. Gọi dưới hub.mu (thứ tự khóa hub -> inv/st như các
// handler hiện có).
func (h *hub) rekeyAccountRefsLocked(oldKey, newKey string) {
	for _, l := range h.listings {
		if l.SellerKey == oldKey {
			l.SellerKey = newKey
		}
	}
	for _, l := range h.vehListings {
		if l.SellerKey == oldKey {
			l.SellerKey = newKey
		}
	}

	invMu.Lock()
	invStore := invLoadLocked()
	if prof, ok := invStore.Profiles[oldKey]; ok {
		if _, taken := invStore.Profiles[newKey]; !taken {
			invStore.Profiles[newKey] = prof
			delete(invStore.Profiles, oldKey)
			invSaveLocked()
		}
	}
	invMu.Unlock()

	stMu.Lock()
	stStore := stLoadLocked()
	movedStreet := false
	if prof, ok := stStore.Profiles[oldKey]; ok {
		if _, taken := stStore.Profiles[newKey]; !taken {
			stStore.Profiles[newKey] = prof
			delete(stStore.Profiles, oldKey)
			movedStreet = true
		}
	}
	if hist, ok := stStore.History[oldKey]; ok {
		if _, taken := stStore.History[newKey]; !taken {
			stStore.History[newKey] = hist
			delete(stStore.History, oldKey)
			movedStreet = true
		}
	}
	if movedStreet {
		stSaveLocked()
	}
	stMu.Unlock()

	pvp.loadLocked()
	movedPvP := false
	if prof, ok := pvp.profiles[oldKey]; ok {
		if _, taken := pvp.profiles[newKey]; !taken {
			pvp.profiles[newKey] = prof
			delete(pvp.profiles, oldKey)
			movedPvP = true
		}
	}
	if blocks, ok := pvp.blocks[oldKey]; ok {
		if pvp.blocks[newKey] == nil {
			pvp.blocks[newKey] = blocks
		} else {
			for name := range blocks {
				pvp.blocks[newKey][name] = true
			}
		}
		delete(pvp.blocks, oldKey)
		movedPvP = true
	}
	if movedPvP {
		pvp.saveLocked()
	}
}
