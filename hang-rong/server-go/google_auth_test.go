package main

// Test đăng nhập Google (google_auth.go) với verifier giả: không gọi
// mạng thật, không dùng client ID/secret thật.

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const googleTestClientID = "test-client-id.apps.googleusercontent.com"

func googleTestClaims(sub string) *googleClaims {
	return &googleClaims{
		Sub: sub, Email: "nguoi-choi@example.com", Name: "Người Chơi Google",
		Aud: googleTestClientID, Iss: "https://accounts.google.com",
		Exp: time.Now().Add(time.Hour).Unix(), EmailVerified: true,
	}
}

// googleTestHub: hub thư mục tạm + verifier giả tra theo idToken.
func googleTestHub(t *testing.T, byToken map[string]*googleClaims) *hub {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("GOOGLE_CLIENT_ID", googleTestClientID)
	t.Setenv("AUTH_SECRET", "test-auth-secret-khong-phai-secret-that-0123456789")
	t.Setenv("INVENTORY_DATA_FILE", filepath.Join(dir, "inventory.json"))
	t.Setenv("STREET_DATA_FILE", filepath.Join(dir, "street.json"))
	t.Setenv("PVP_DATA_FILE", filepath.Join(dir, "pvp.json"))
	invResetForTest()
	stResetForTest()
	oldPvP := pvp
	pvp = &pvpEngine{rooms: map[string]*pvpRoom{}, byPlayer: map[string]*pvpRoom{},
		profiles: map[string]*pvpProfile{}, challenges: map[string]*pvpChallenge{},
		blocks: map[string]map[string]bool{}, rewards: map[string]bool{},
		season: 1, config: map[string]any{}}
	oldFetch := googleFetchClaims
	googleFetchClaims = func(idToken string) (*googleClaims, error) {
		claims, ok := byToken[idToken]
		if !ok {
			return nil, errors.New("tokeninfo status 400")
		}
		cp := *claims
		return &cp, nil
	}
	authRateMu.Lock()
	authRateAt = map[string][]time.Time{}
	authRateMu.Unlock()
	t.Cleanup(func() {
		googleFetchClaims = oldFetch
		pvp = oldPvP
		invResetForTest()
		stResetForTest()
	})
	return newHub(filepath.Join(dir, "data.json"))
}

func postGoogle(t *testing.T, h *hub, body map[string]any) (int, map[string]any) {
	t.Helper()
	raw, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/auth/google", strings.NewReader(string(raw)))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.handleAuthGoogle(rec, req)
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("response không phải JSON: %s", rec.Body.String())
	}
	return rec.Code, out
}

func TestGoogleConfig(t *testing.T) {
	h := googleTestHub(t, nil)
	rec := httptest.NewRecorder()
	h.handleAuthConfig(rec, httptest.NewRequest(http.MethodGet, "/auth/config", nil))
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if out["googleClientId"] != googleTestClientID {
		t.Fatalf("config có client ID: %v", out)
	}
	t.Setenv("GOOGLE_CLIENT_ID", "")
	rec = httptest.NewRecorder()
	h.handleAuthConfig(rec, httptest.NewRequest(http.MethodGet, "/auth/config", nil))
	out = nil
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if v, present := out["googleClientId"]; !present || v != nil {
		t.Fatalf("thiếu env phải trả googleClientId=null: %v", out)
	}
	// Chưa cấu hình thì POST báo rõ, guest không bị ảnh hưởng.
	code, resp := postGoogle(t, h, map[string]any{"idToken": "bat-ky"})
	if code != http.StatusServiceUnavailable || resp["error"] != "google_not_configured" {
		t.Fatalf("chưa cấu hình: %d %v", code, resp)
	}
}

func TestGoogleLoginRejectsBadClaims(t *testing.T) {
	badAud := googleTestClaims("sub-1")
	badAud.Aud = "client-id-khac.apps.googleusercontent.com"
	expired := googleTestClaims("sub-1")
	expired.Exp = time.Now().Add(-time.Minute).Unix()
	badIss := googleTestClaims("sub-1")
	badIss.Iss = "https://evil.example.com"
	noSub := googleTestClaims("")
	h := googleTestHub(t, map[string]*googleClaims{
		"aud-sai": badAud, "het-han": expired, "iss-sai": badIss, "thieu-sub": noSub,
	})
	for token, reason := range map[string]string{
		"aud-sai": "aud_mismatch", "het-han": "expired",
		"iss-sai": "iss_mismatch", "thieu-sub": "missing_sub",
		"token-rac": "", // verifier giả trả lỗi như tokeninfo 400
	} {
		code, resp := postGoogle(t, h, map[string]any{"idToken": token})
		if code != http.StatusUnauthorized || resp["ok"] != false {
			t.Fatalf("%s: phải 401, được %d %v", token, code, resp)
		}
		if reason != "" && resp["reason"] != reason {
			t.Fatalf("%s: reason=%v, muốn %s", token, resp["reason"], reason)
		}
	}
	if len(h.accounts) != 0 {
		t.Fatalf("token xấu không được tạo account: %d", len(h.accounts))
	}
}

func TestGoogleLoginNewTokenStable(t *testing.T) {
	h := googleTestHub(t, map[string]*googleClaims{
		"tok-a": googleTestClaims("sub-a"),
		"tok-b": googleTestClaims("sub-b"),
	})
	code, resp := postGoogle(t, h, map[string]any{"idToken": "tok-a"})
	if code != http.StatusOK || resp["ok"] != true {
		t.Fatalf("đăng nhập mới: %d %v", code, resp)
	}
	token, _ := resp["token"].(string)
	if !strings.HasPrefix(token, "g1.") {
		t.Fatalf("token Google phải có tiền tố g1.: %q", token)
	}
	if _, ephemeral := tokenKey(token); ephemeral {
		t.Fatalf("token Google phải hợp lệ với tokenKey (8..64): %q", token)
	}
	if resp["linked"] != false || resp["merged"] != false || resp["conflict"] != false ||
		resp["existingAccount"] != false || resp["email"] != "nguoi-choi@example.com" {
		t.Fatalf("đăng nhập mới không currentToken: %v", resp)
	}
	// Cùng sub -> cùng token (máy khác vào lại đúng nhân vật);
	// sub khác -> token khác. Chưa hello thì chưa tạo account.
	_, again := postGoogle(t, h, map[string]any{"idToken": "tok-a"})
	if again["token"] != token {
		t.Fatalf("cùng sub phải cùng token: %v != %v", again["token"], token)
	}
	_, other := postGoogle(t, h, map[string]any{"idToken": "tok-b"})
	if other["token"] == token {
		t.Fatal("sub khác phải ra token khác")
	}
	if len(h.accounts) != 0 {
		t.Fatalf("chưa tạo nhân vật thì chưa có account: %d", len(h.accounts))
	}
}

func TestGoogleLinkGuestKeepsCashAndInventory(t *testing.T) {
	h := googleTestHub(t, map[string]*googleClaims{"tok-a": googleTestClaims("sub-a")})
	guestToken := "0123456789abcdef0123456789abcdef"
	guestKey, _ := tokenKey(guestToken)
	guest := newAccount("Chủ Quán Trà Đá", 1)
	guest.Cash = 777000
	guest.Inventory = map[string]int{"tra-da": 99, "banh-mi": 5}
	guest.Level = 7
	h.accounts[guestKey] = guest
	h.listings = []*listing{{ID: "l1", Seller: guest.Name, SellerKey: guestKey, ItemID: "tra-da", Qty: 3}}
	h.vehListings = []*vehListing{{ID: "v1", Seller: guest.Name, SellerKey: guestKey, Price: 1000}}
	online := &player{id: "p1", account: guest, accountKey: guestKey, hello: true}
	h.players[online.id] = online
	invMu.Lock()
	invProfileOf(invLoadLocked(), guestKey, guest.Name).Instances["uid-1"] = &invInstance{UID: "uid-1"}
	invMu.Unlock()
	stMu.Lock()
	stProfileOf(stLoadLocked(), guestKey, guest.Name).Wins = 12
	stLoadLocked().History[guestKey] = []stHistoryEntry{{Result: "win"}}
	stMu.Unlock()
	pvp.profiles[guestKey] = &pvpProfile{Name: guest.Name, MMR: 1234}

	code, resp := postGoogle(t, h, map[string]any{"idToken": "tok-a", "currentToken": guestToken})
	if code != http.StatusOK || resp["linked"] != true || resp["merged"] != false ||
		resp["conflict"] != false || resp["existingAccount"] != true {
		t.Fatalf("liên kết guest: %d %v", code, resp)
	}
	if resp["name"] != guest.Name {
		t.Fatalf("tên trả về phải là tên nhân vật, được %v", resp["name"])
	}
	googleToken, _ := resp["token"].(string)
	googleKey, _ := tokenKey(googleToken)
	if _, stillGuest := h.accounts[guestKey]; stillGuest {
		t.Fatal("khóa guest cũ phải biến mất sau re-key")
	}
	moved := h.accounts[googleKey]
	if moved != guest || moved.Cash != 777000 || moved.Inventory["tra-da"] != 99 || moved.Level != 7 {
		t.Fatalf("liên kết phải giữ nguyên tiền/kho/cấp: %+v", moved)
	}
	if online.accountKey != googleKey {
		t.Fatal("player đang online phải theo khóa mới")
	}
	if h.listings[0].SellerKey != googleKey || h.vehListings[0].SellerKey != googleKey {
		t.Fatal("listing chợ/xe phải chuyển sang khóa Google")
	}
	invMu.Lock()
	prof := invLoadLocked().Profiles[googleKey]
	_, oldProf := invLoadLocked().Profiles[guestKey]
	invMu.Unlock()
	if prof == nil || prof.Instances["uid-1"] == nil || oldProf {
		t.Fatal("hồ sơ hòm đồ phải chuyển sang khóa Google")
	}
	stMu.Lock()
	stProf := stLoadLocked().Profiles[googleKey]
	stHist := stLoadLocked().History[googleKey]
	stMu.Unlock()
	if stProf == nil || stProf.Wins != 12 || len(stHist) != 1 {
		t.Fatal("hồ sơ street phải chuyển sang khóa Google")
	}
	if pvp.profiles[googleKey] == nil || pvp.profiles[googleKey].MMR != 1234 || pvp.profiles[guestKey] != nil {
		t.Fatal("hồ sơ PvP phải chuyển sang khóa Google")
	}
	// Đăng nhập lại bằng token Google: existing, không conflict.
	_, again := postGoogle(t, h, map[string]any{"idToken": "tok-a", "currentToken": googleToken})
	if again["existingAccount"] != true || again["conflict"] != false || again["token"] != googleToken {
		t.Fatalf("đăng nhập lại: %v", again)
	}
}

func TestGoogleConflictKeepsGoogleAccountNoMerge(t *testing.T) {
	h := googleTestHub(t, map[string]*googleClaims{"tok-a": googleTestClaims("sub-a")})
	// Nhân vật Google đã tồn tại (đăng nhập lần đầu không currentToken,
	// rồi hello tạo account — mô phỏng bằng cách tự đặt account).
	_, first := postGoogle(t, h, map[string]any{"idToken": "tok-a"})
	googleToken, _ := first["token"].(string)
	googleKey, _ := tokenKey(googleToken)
	googleAcc := newAccount("Nhân Vật Google", 0)
	googleAcc.Cash = 111000
	h.accounts[googleKey] = googleAcc
	// Nhân vật khách riêng trên máy này.
	guestToken := "fedcba9876543210fedcba9876543210"
	guestKey, _ := tokenKey(guestToken)
	guest := newAccount("Nhân Vật Khách", 1)
	guest.Cash = 222000
	h.accounts[guestKey] = guest

	code, resp := postGoogle(t, h, map[string]any{"idToken": "tok-a", "currentToken": guestToken})
	if code != http.StatusOK || resp["conflict"] != true || resp["linked"] != false ||
		resp["merged"] != false || resp["existingAccount"] != true {
		t.Fatalf("cả hai có nhân vật: %d %v", code, resp)
	}
	if resp["name"] != googleAcc.Name || resp["token"] != googleToken {
		t.Fatalf("phải giữ nhân vật Google: %v", resp)
	}
	if h.accounts[googleKey] != googleAcc || googleAcc.Cash != 111000 {
		t.Fatal("account Google không được bị ghi đè/gộp")
	}
	if h.accounts[guestKey] != guest || guest.Cash != 222000 {
		t.Fatal("account khách không được bị xóa khi conflict")
	}
}

func TestGoogleSwitchAccountDoesNotRekey(t *testing.T) {
	h := googleTestHub(t, map[string]*googleClaims{
		"tok-a": googleTestClaims("sub-a"),
		"tok-b": googleTestClaims("sub-b"),
	})
	_, first := postGoogle(t, h, map[string]any{"idToken": "tok-a"})
	tokenA, _ := first["token"].(string)
	keyA, _ := tokenKey(tokenA)
	accA := newAccount("Nhân Vật A", 0)
	h.accounts[keyA] = accA
	// Đang dùng Google A mà đăng nhập Google B (chưa có nhân vật):
	// không được chuyển nhân vật A sang B.
	code, resp := postGoogle(t, h, map[string]any{"idToken": "tok-b", "currentToken": tokenA})
	if code != http.StatusOK || resp["linked"] != false || resp["existingAccount"] != false {
		t.Fatalf("đổi tài khoản Google: %d %v", code, resp)
	}
	if h.accounts[keyA] != accA {
		t.Fatal("nhân vật A phải ở nguyên khóa A")
	}
}

func TestGoogleSecretFilePersistsToken(t *testing.T) {
	h := googleTestHub(t, map[string]*googleClaims{"tok-a": googleTestClaims("sub-a")})
	t.Setenv("AUTH_SECRET", "") // dùng secret tự sinh cạnh DATA_FILE
	_, first := postGoogle(t, h, map[string]any{"idToken": "tok-a"})
	info, err := os.Stat(h.dataFile + ".authsecret")
	if err != nil {
		t.Fatalf("phải sinh file secret cạnh DATA_FILE: %v", err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("file secret phải 0600, được %v", info.Mode().Perm())
	}
	// Hub mới (restart server) cùng DATA_FILE -> cùng token.
	h2 := newHub(h.dataFile)
	_, second := postGoogle(t, h2, map[string]any{"idToken": "tok-a"})
	if second["token"] != first["token"] {
		t.Fatal("restart server phải giữ nguyên token Google")
	}
}

func TestGoogleClaimsParseTokeninfoShape(t *testing.T) {
	// tokeninfo trả exp/email_verified dạng chuỗi.
	var claims googleClaims
	raw := []byte(`{"sub":"123","email":"a@example.com","name":"A","aud":"x",` +
		`"iss":"accounts.google.com","exp":"1893456000","email_verified":"true"}`)
	if err := json.Unmarshal(raw, &claims); err != nil {
		t.Fatal(err)
	}
	if claims.Exp != 1893456000 || !claims.EmailVerified || claims.Sub != "123" {
		t.Fatalf("parse tokeninfo: %+v", claims)
	}
}
