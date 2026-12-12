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
        this.serverEvent = { name: "", customerMul: 1, endsInSec: 0 };
        this.community = { sold: 0, target: 1000 };
        this.area = "street";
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
            this.send({ type: "hello", name: this.name, char: this.char, token: this.token, session: this.sessionId, area: this.area });
        };
        this.ws.onmessage = (ev) => this.handle(String(ev.data));
        this.ws.onclose = () => {
            const was = this.connected;
            this.connected = false;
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
        this.ws?.close();
        this.connected = false;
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
                this.account = msg.account ?? null;
                this.applySnapshot(msg);
                const history = msg.chatHistory ?? [];
                history.forEach((c) => this.onChat?.(c.name, c.text));
                this.onStatus?.(true, "Online");
                if (this.account)
                    this.onWelcome?.(this.account);
                break;
            }
            case "snapshot":
                this.applySnapshot(msg);
                break;
            case "chat":
                this.onChat?.(String(msg.name ?? ""), String(msg.text ?? ""));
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
            case "pong":
                break;
            case "social":
                this.onSocial?.(msg);
                break;
            case "socialResult": {
                const action = String(msg.action ?? "");
                const waiters = this.pendingSocial.get(action) ?? [];
                this.pendingSocial.delete(action);
                waiters.forEach((fn) => fn(msg));
                // Server trả rpsWaiting/battleWaiting cho action rpsPlay/battleReady
                const alias = { rpsWaiting: "rpsPlay", battleWaiting: "battleReady" };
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
    sendMove(x, z, yaw, spread) {
        const now = performance.now();
        if (now - this.lastMoveSent < 100)
            return; // 10Hz
        this.lastMoveSent = now;
        this.send({ type: "move", x, z, yaw, spread, area: this.area });
    }
    sendChat(text) {
        this.send({ type: "chat", text: text.slice(0, 200) });
    }
    /** Gửi ý định giao dịch, chờ server validate. Timeout 4s → ok=false. */
    tx(kind, itemId, qty, amount) {
        const txId = `${Date.now().toString(36)}-${(++this.txSeq).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        return new Promise((resolve) => {
            const timer = window.setTimeout(() => {
                this.pending.delete(txId);
                resolve({ txId, ok: false, reason: "timeout", cash: -1, inventory: {}, revenue: -1 });
            }, 12000);
            this.pending.set(txId, { resolve, timer });
            this.send({ type: "tx", txId, kind, itemId, qty, amount });
        });
    }
    /** Gửi action xã hội, chờ socialResult cùng action (timeout 12s). */
    social(action, payload = {}) {
        if (!this.connected)
            return Promise.resolve(null);
        return new Promise((resolve) => {
            const timer = window.setTimeout(() => resolve(null), 12000);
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
