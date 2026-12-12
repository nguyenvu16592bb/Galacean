export class OnlineClient {
    constructor() {
        this.ws = null;
        this.connected = false;
        this.myId = "";
        /** Session riêng mỗi tab/lần load trang — KHÔNG lưu localStorage, nên
         * 2 tab cùng máy/cùng tài khoản vẫn là 2 nhân vật thấy nhau online. */
        this.sessionId = (globalThis.crypto?.randomUUID?.() ??
            `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`);
        this.spawn = null;
        this.players = new Map();
        this.police = { x: 0, z: 2.2 };
        this.leaderboard = [];
        this.account = null;
        this.onChat = null;
        this.onStatus = null;
        this.onWelcome = null;
        this.onSocial = null;
        /** Push saveUpdated từ tab/máy khác cùng tài khoản (auto-save realtime). */
        this.onSavePush = null;
        /** Phiên bản game/schema server báo trong welcome (client cũ tự cập nhật). */
        this.gameVersion = "";
        this.schemaVersion = 0;
        this.serverEvent = { name: "", customerMul: 1, endsInSec: 0 };
        this.community = { sold: 0, target: 1000 };
        this.area = "street";
        /** Cấp/EXP/danh hiệu từ save local gửi kèm hello để server nhận mốc cao hơn
         *  (save cũ không mất cấp); sau đó server là nguồn chân lý. */
        this.helloProfile = { level: 1, xp: 0, selectedTitle: "" };
        /** RTT đo thật bằng ping/pong echo timestamp (ms), -1 = chưa đo. */
        this.pingMs = -1;
        /** Giờ game chuẩn server (dayT 0..1, hour 6..22) + mốc performance.now
         *  lúc nhận, để client nội suy mà không phụ thuộc giờ hệ thống máy. */
        this.serverClock = null;
        this.heartbeatTimer = 0;
        this.pendingSocial = new Map();
        this.url = "";
        this.name = "";
        this.char = 0;
        this.token = "";
        this.retries = 0;
        this.retryTimer = 0;
        this.manualClose = false;
        this.pending = new Map();
        this.txSeq = 0;
        this.lastMoveSent = 0;
    }
    connect(url, name, char, token) {
        this.url = url;
        this.name = name;
        this.char = char;
        this.token = token;
        this.manualClose = false;
        this.open();
    }
    open() {
        try {
            this.ws = new WebSocket(this.url);
        }
        catch {
            this.scheduleRetry();
            return;
        }
        this.ws.onopen = () => {
            this.retries = 0;
            this.startHeartbeat();
            this.send({ type: "hello", name: this.name, char: this.char, token: this.token, session: this.sessionId, area: this.area, level: this.helloProfile.level, xp: this.helloProfile.xp, selectedTitle: this.helloProfile.selectedTitle });
        };
        this.ws.onmessage = (ev) => this.handle(String(ev.data));
        this.ws.onclose = () => {
            const was = this.connected;
            this.connected = false;
            window.clearInterval(this.heartbeatTimer);
            this.players.clear();
            this.failAllPending("disconnected");
            if (was || this.retries === 0)
                this.onStatus?.(false, "Mất kết nối — chơi Offline");
            if (!this.manualClose)
                this.scheduleRetry();
        };
        this.ws.onerror = () => { };
    }
    scheduleRetry() {
        if (this.manualClose)
            return;
        this.retries++;
        const delay = Math.min(10000, 1000 * Math.pow(1.6, Math.min(6, this.retries - 1)));
        window.clearTimeout(this.retryTimer);
        this.retryTimer = window.setTimeout(() => this.open(), delay);
        this.onStatus?.(false, `Offline — thử nối lại sau ${Math.round(delay / 1000)}s (lần ${this.retries})`);
    }
    disconnect() {
        this.manualClose = true;
        window.clearTimeout(this.retryTimer);
        window.clearInterval(this.heartbeatTimer);
        try {
            this.ws?.close();
        }
        catch { /* đã đóng */ }
        this.connected = false;
        this.players.clear();
    }
    /** Ping đều 5s: giữ kết nối + server phát hiện client chết nhanh (30s). */
    startHeartbeat() {
        window.clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = window.setInterval(() => {
            if (this.connected)
                this.sendPing();
        }, 5000);
    }
    /** Gọi 1 lần lúc boot trang: đóng WS sạch khi rời trang (logout biến mất
     *  khỏi máy khác ngay), tự nối lại khi có mạng / quay lại tab. */
    installLifecycleHooks() {
        window.addEventListener("pagehide", () => {
            // Không manualClose: bfcache quay lại trang vẫn nối lại được.
            try {
                this.ws?.close();
            }
            catch { /* đã đóng */ }
            this.connected = false;
        });
        window.addEventListener("pageshow", () => {
            if (!this.connected && !this.manualClose && this.url)
                this.reconnectNow();
        });
        window.addEventListener("online", () => {
            if (!this.connected && !this.manualClose && this.url)
                this.reconnectNow();
        });
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible" && !this.connected &&
                !this.manualClose && this.url)
                this.reconnectNow();
        });
    }
    /** Giờ game hiện tại theo server (nội suy từ mốc nhận), null nếu chưa có. */
    gameDayTNow(dayLengthSec = 300) {
        if (!this.serverClock)
            return null;
        const elapsed = (performance.now() - this.serverClock.at) / 1000;
        const t = this.serverClock.dayT + elapsed / dayLengthSec;
        return t - Math.floor(t);
    }
    reconnectNow() {
        window.clearTimeout(this.retryTimer);
        this.retries = 0;
        this.manualClose = false;
        if (!this.connected)
            this.open();
    }
    send(obj) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify(obj));
        }
    }
    handle(raw) {
        let msg;
        try {
            msg = JSON.parse(raw);
        }
        catch {
            return;
        }
        switch (msg.type) {
            case "welcome": {
                this.myId = String(msg.id ?? "");
                if (typeof msg.spawnX === "number")
                    this.spawn = { x: msg.spawnX, z: Number(msg.spawnZ ?? 1.2) };
                this.connected = true;
                this.gameVersion = String(msg.gameVersion ?? "");
                this.schemaVersion = Number(msg.schemaVersion ?? 0);
                this.account = msg.account ?? null;
                this.applySnapshot(msg);
                const history = msg.chatHistory ?? [];
                history.forEach((c) => this.onChat?.(c.name, c.text, c));
                this.onStatus?.(true, "Online");
                if (this.account)
                    this.onWelcome?.(this.account);
                break;
            }
            case "snapshot":
                this.applySnapshot(msg);
                break;
            case "chat":
                this.onChat?.(String(msg.name ?? ""), String(msg.text ?? ""), { level: Number(msg.level ?? 0) || undefined, titleId: String(msg.titleId ?? "") || undefined, fromId: String(msg.fromId ?? "") || undefined });
                break;
            case "txResult": {
                const r = msg;
                const p = this.pending.get(r.txId);
                if (p) {
                    window.clearTimeout(p.timer);
                    this.pending.delete(r.txId);
                    p.resolve(r);
                }
                break;
            }
            case "pong": {
                const t = Number(msg.t ?? 0);
                if (t > 0)
                    this.pingMs = Math.max(0, Math.round(performance.now() - t));
                break;
            }
            case "social":
                if (msg.event === "saveUpdated")
                    this.onSavePush?.(msg);
                this.onSocial?.(msg);
                break;
            case "socialResult": {
                // Rev save mới nhất từ mọi action ghi (xe/nhà/cấp/save): auto-save
                // cập nhật để không conflict oan ở lần lưu kế tiếp.
                if (typeof msg.rev === "number") {
                    window.dispatchEvent(new CustomEvent("hangrong:social-rev", { detail: { rev: msg.rev, action: msg.action } }));
                }
                const action = String(msg.action ?? "");
                const waiters = this.pendingSocial.get(action) ?? [];
                this.pendingSocial.delete(action);
                waiters.forEach((fn) => fn(msg));
                // Server trả rpsWaiting/battleWaiting cho action rpsPlay/battleReady
                const alias = {
                    rpsWaiting: "rpsPlay", battleWaiting: "battleReady",
                    streetWaiting: "streetChallenge", streetStarted: "streetChallenge",
                };
                if (alias[action]) {
                    const w2 = this.pendingSocial.get(alias[action]) ?? [];
                    this.pendingSocial.delete(alias[action]);
                    w2.forEach((fn) => fn(msg));
                }
                break;
            }
        }
    }
    applySnapshot(msg) {
        if (typeof msg.gameDayT === "number") {
            this.serverClock = { dayT: msg.gameDayT, hour: Number(msg.gameHour ?? 6), at: performance.now() };
        }
        const players = msg.players ?? [];
        const seen = new Set();
        for (const p of players) {
            if (p.id === this.myId)
                continue;
            seen.add(p.id);
            this.players.set(p.id, p);
        }
        for (const id of [...this.players.keys()]) {
            if (!seen.has(id))
                this.players.delete(id);
        }
        const police = msg.police;
        if (police)
            this.police = police;
        if (Array.isArray(msg.leaderboard)) {
            this.leaderboard = msg.leaderboard;
        }
        if (msg.event)
            this.serverEvent = msg.event;
        if (msg.community)
            this.community = msg.community;
    }
    sendMove(x, z, yaw, spread, force = false) {
        const now = performance.now();
        if (!force && now - this.lastMoveSent < 100)
            return; // 10Hz
        this.lastMoveSent = now;
        this.send({ type: "move", x, z, yaw, spread, area: this.area });
    }
    /** Đo RTT thật: server echo timestamp trong pong. */
    sendPing() {
        this.send({ type: "ping", t: Math.round(performance.now()) });
    }
    sendChat(text) {
        this.send({ type: "chat", text: text.slice(0, 200) });
    }
    /** Gửi ý định giao dịch, chờ server validate. txId truyền vào khi gửi
     *  lại hàng đợi offline: server chống trùng theo txId, không nhân đôi. */
    tx(kind, itemId, qty, amount, fixedTxId = "") {
        const txId = fixedTxId ||
            `${Date.now().toString(36)}-${(++this.txSeq).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        return new Promise((resolve) => {
            const timer = window.setTimeout(() => {
                this.pending.delete(txId);
                resolve({ txId, ok: false, reason: "timeout", cash: -1, inventory: {}, revenue: -1 });
            }, 12000);
            this.pending.set(txId, { resolve, timer });
            this.send({ type: "tx", txId, kind, itemId, qty, amount });
        });
    }
    /** Gửi action xã hội, chờ socialResult cùng action (timeout 12s mặc định;
     *  action nặng như vào đấu trường truyền timeout dài hơn cho máy chậm). */
    social(action, payload = {}, timeoutMs = 12000) {
        if (!this.connected)
            return Promise.resolve(null);
        return new Promise((resolve) => {
            const timer = window.setTimeout(() => resolve(null), timeoutMs);
            const waiters = this.pendingSocial.get(action) ?? [];
            waiters.push((r) => { window.clearTimeout(timer); resolve(r); });
            this.pendingSocial.set(action, waiters);
            this.send({ type: "social", action, ...payload });
        });
    }
    failAllPending(reason) {
        for (const [txId, p] of this.pending) {
            window.clearTimeout(p.timer);
            p.resolve({ txId, ok: false, reason, cash: -1, inventory: {}, revenue: -1 });
        }
        this.pending.clear();
    }
}
