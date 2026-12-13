# Đăng nhập Google — Ông Chủ Chợ Lớn

Đăng nhập Google giúp người chơi **giữ đúng nhân vật khi đổi máy / xóa dữ liệu trình duyệt**.
Chơi khách (guest) vẫn như cũ, không bắt buộc đăng nhập.

Cách hoạt động ngắn gọn: nút Google trong menu (Google Identity Services) trả về
ID token → server verify token với Google (kiểm `aud`/`iss`/`exp`/`sub`) → server
suy ra token tài khoản game ổn định từ `sub` của tài khoản Google → client lưu
token đó vào save rồi tải lại game. **Không cần client secret**, không lưu mật
khẩu Google ở đâu cả.

> Chưa làm các bước dưới đây thì game vẫn chạy bình thường: menu hiện dòng
> "Đăng nhập Google chưa được bật trên server (thiếu GOOGLE_CLIENT_ID)".

## Bước 1 — Tạo OAuth Client ID trên Google Cloud Console

1. Mở https://console.cloud.google.com/ , đăng nhập bằng tài khoản Google của chủ game.
2. Tạo project mới (ví dụ tên `ong-chu-cho-lon`) hoặc chọn project có sẵn.
3. Vào **APIs & Services → OAuth consent screen**:
   - User type: **External** → Create.
   - App name: `Ông Chủ Chợ Lớn`; User support email + Developer contact email: email của bạn.
   - Scopes: giữ mặc định (`openid`, `email`, `profile`) — không thêm scope nào khác.
   - Nếu app còn ở trạng thái **Testing**: chỉ các email trong danh sách **Test users**
     mới đăng nhập được. Muốn mọi người chơi đăng nhập được thì bấm **Publish app**
     (app chỉ xin email/profile cơ bản nên thường không cần Google xét duyệt dài).
4. Vào **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Name: `ong-chu-cho-lon-web`.
   - **Authorized JavaScript origins** — thêm từng dòng (chỉ scheme + host, không có đường dẫn, không dấu `/` cuối):
     - `https://galacean-production.up.railway.app` (bản online chính trên Railway)
     - `https://nguyenvu16592bb.github.io` (bản GitHub Pages, nếu còn dùng)
     - `http://localhost:8084` và `http://127.0.0.1:8084` (chỉ khi test server Go trên máy tính)
   - **Authorized redirect URIs**: để trống (luồng ID token của GIS không dùng redirect).
   - Bấm **Create**. Google hiện **Client ID** dạng `123456789012-xxxx.apps.googleusercontent.com`.
5. Chỉ copy **Client ID**. Nếu Google hiện cả Client secret thì **không dùng, không lưu vào repo/game** — luồng này không cần secret.

Lưu ý: origin phải khớp đúng nơi nút Google hiển thị. Đổi domain sau này
(ví dụ gắn domain riêng) thì quay lại đây thêm origin mới. Thay đổi origin
đôi khi cần vài phút mới có hiệu lực.

## Bước 2 — Đặt biến môi trường trên Railway

1. Mở Railway → project/service đang chạy game (bản `galacean-production`).
2. Vào **Variables** → thêm biến:
   - `GOOGLE_CLIENT_ID` = Client ID vừa copy ở Bước 1.
   - `AUTH_SECRET` (khuyến nghị đặt): một chuỗi ngẫu nhiên dài ≥ 32 ký tự do bạn tự sinh
     (ví dụ gõ bừa một câu dài + số + ký tự đặc biệt, hoặc dùng trình tạo mật khẩu).
     Đây là khóa server dùng để suy token nhân vật từ tài khoản Google.
     **Đặt một lần rồi không đổi nữa** — đổi `AUTH_SECRET` thì token suy ra sẽ khác
     và nhân vật đã liên kết Google sẽ không khớp nữa. Không ghi secret này vào
     GitHub/repo/chat công khai.
     - Nếu không đặt `AUTH_SECRET`, server tự sinh file secret cạnh `DATA_FILE`
       (`/data/hangrong-data.json.authsecret` trên Volume Railway). Cách này vẫn
       chạy, nhưng mất Volume/xóa file đó là mất khớp nhân vật Google — nên đặt
       `AUTH_SECRET` cho chắc và sao lưu Volume định kỳ.
3. Railway tự redeploy khi thêm biến (nếu không, bấm **Redeploy** thủ công).
   Cần bản code đã có tính năng này được đẩy lên trước (file
   `server-go/google_auth.go` + nút trong `index.html`).

## Bước 3 — Kiểm tra đã bật chưa

1. Mở https://galacean-production.up.railway.app/auth/config — phải thấy
   `{"googleClientId":"123456789012-xxxx.apps.googleusercontent.com"}`.
   Nếu thấy `{"googleClientId":null}` là server chưa nhận biến `GOOGLE_CLIENT_ID`
   (kiểm tra lại Variables + redeploy).
2. Mở trang game https://galacean-production.up.railway.app/ — menu chính có mục
   **Đăng nhập Google** với nút của Google.
3. Bấm nút, chọn tài khoản Google. Xong game báo kết quả rồi tự tải lại:
   - Đang chơi khách có nhân vật: *"Đã liên kết nhân vật hiện tại với tài khoản
     Google — tiền, kho và tiến trình giữ nguyên."*
   - Tài khoản Google chưa có nhân vật và máy chưa có nhân vật khách: tạo nhân
     vật mới như thường, nhân vật đó gắn với tài khoản Google.
   - Máy khác đăng nhập cùng tài khoản Google: vào lại đúng nhân vật cũ.
4. Menu lúc đã đăng nhập hiện email Google + nút **Đăng xuất Google** /
   **Đổi tài khoản Google**.

## Hành vi liên kết nhân vật (quan trọng)

| Tình huống | Kết quả |
|---|---|
| Khách có nhân vật + Google chưa có nhân vật | Nhân vật khách được **liên kết** sang Google: giữ tiền, kho, cấp, slot nhân vật, xe, nhà, thú, hòm đồ/trang bị, hồ sơ PvP/đường phố, listing đang rao. Tên nhân vật giữ nguyên. |
| Khách có nhân vật + Google **đã có** nhân vật riêng | **Không gộp** hai nhân vật. Game hỏi xác nhận trước: tiếp tục thì máy chuyển sang nhân vật Google; nhân vật khách vẫn nằm trên server nhưng máy này không vào lại được nữa. Hủy thì vẫn chơi khách như cũ. |
| Chưa có nhân vật nào | Đăng nhập xong tạo nhân vật mới gắn với Google. |
| Đăng xuất Google | Nhân vật Google giữ nguyên trên server. Máy chuyển sang **khách mới** (tạo nhân vật riêng; tiền/kho Google không theo sang). Đăng nhập lại là vào đúng nhân vật Google. |
| Đổi tài khoản Google | Chọn tài khoản Google khác; nhân vật của tài khoản cũ giữ nguyên trên server, **không** chuyển sang tài khoản mới. |
| Không đăng nhập | Chơi khách như trước giờ, không thay đổi gì. |

Bản GitHub Pages là bản offline (không nối server) nên ở đó nút Google chỉ hiện
hướng dẫn sang bản Railway. Muốn đăng nhập ngay trên Pages thì mở kèm tham số
server, ví dụ `?ws=wss://galacean-production.up.railway.app/ws`, và origin Pages
phải có trong Authorized JavaScript origins ở Bước 1.

## Gỡ lỗi thường gặp

- **Bấm nút Google báo `origin_mismatch` / nút không hiện**: origin của trang
  chưa có trong Authorized JavaScript origins, hoặc gõ thừa đường dẫn/dấu `/`.
  Thêm đúng `https://galacean-production.up.railway.app` rồi chờ vài phút.
- **Menu báo "chưa được bật trên server (thiếu GOOGLE_CLIENT_ID)"**: chưa đặt
  biến trên Railway hoặc chưa redeploy. Kiểm tra `/auth/config` như Bước 3.
- **Đăng nhập xong báo `aud_mismatch`**: `GOOGLE_CLIENT_ID` trên Railway không
  khớp Client ID của nút (copy nhầm ID của project/app khác). Dán lại đúng ID.
- **Báo `expired`**: ID token hết hạn (để popup quá lâu). Bấm đăng nhập lại.
- **Google báo app chưa được xác minh / `access_denied`**: OAuth consent screen
  còn ở Testing và email người chơi chưa nằm trong Test users, hoặc chưa Publish app.
- **Đổi máy đăng nhập Google mà ra nhân vật mới**: thường do đã đổi
  `AUTH_SECRET`, mất file `*.authsecret` trên Volume, hoặc đăng nhập nhầm tài
  khoản Google khác. Khôi phục đúng secret cũ là nhân vật khớp lại.

## Ghi chú kỹ thuật cho người bảo trì

- Server: `server-go/google_auth.go` — `GET /auth/config`,
  `POST /auth/google {idToken, currentToken?}` verify qua
  `https://oauth2.googleapis.com/tokeninfo`, kiểm `aud` = `GOOGLE_CLIENT_ID`,
  `iss` là Google, `exp` còn hạn, có `sub`. Token game =
  `g1.` + HMAC-SHA256(secret, `hangrong-google-v1:` + `sub`) rút gọn, đi qua
  đúng cơ chế hash-token/`accounts` như guest.
- Client: `mapgame/google-login.js` + hộp `#google-login-box` trong `index.html`;
  token ghi vào save `hangrong.save.v1` rồi reload. Không sửa `src/main.ts`.
- Test: `cd server-go && go test -run TestGoogle -v .` (verifier giả, không gọi
  mạng thật, không dùng Client ID/secret thật).
- Không commit Client secret / `AUTH_SECRET` / file `*.authsecret` vào repo.
  Client ID là thông tin công khai, chỉ đặt qua biến môi trường server.
