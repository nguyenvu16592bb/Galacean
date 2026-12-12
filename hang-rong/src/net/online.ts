/**
 * net/online.ts — Client WebSocket tới server Go (port 8084).
 * Server là nguồn chân lý khi online: giao dịch gửi ý định (tx), server
 * validate rồi trả txResult kèm cash/inventory chuẩn. Mất mạng → offline
 * chơi đơn, reconnect backoff 1s→10s.
 */
export interface RemotePlayer {
  id: string; name: string; char: number;
  x: number; z: number; yaw: number; spread: boolean; revenue: number; area?: string;
}
export interface AccountInfo {
  cash: number; inventory: Record<string, number>;
  revenue: number; reputation: number; level: number;
}
export interface TxResult {
  txId: string; ok: boolean; reason: string;
  cash: number; inventory: Record<string, number>; revenue: number;
}

interface PendingTx { resolve: (r: TxResult) => void; timer: number; }

export class OnlineClient {
  ws: WebSocket | null = null;
  connected = false;
  myId = "";
  /** Session riêng mỗi tab/lần load trang — KHÔNG lưu localStorage, nên
   * 2 tab cùng máy/cùng tài khoản vẫn là 2 nhân vật thấy nhau online. */
  readonly sessionId: string =
    (globalThis.crypto?.randomUUID?.() ??
      `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`);
  spawn: { x: number; z: number } | null = null;
  players = new Map<string, RemotePlayer>();
  police = { x: 0, z: 2.2 };
  leaderboard: Array<{ name: string; revenue: number }> = [];
  account: AccountInfo | null = null;
  onChat: ((name: string, text: string) => void) | null = null;
  onStatus: ((online: boolean, note: string) => void) | null = null;
  onWelcome: ((account: AccountInfo) => void) | null = null;
  onSocial: ((msg: Record<string, unknown>) => void) | null = null;
  serverEvent: { name: string; customerMul: number; endsInSec: number } = { name: "", customerMul: 1, endsInSec: 0 };
  community: { sold: number; target: number } = { sold: 0, target: 1000 };
  area = "street";
  private pendingSocial = new Map<string, Array<(r: Record<string, unknown>) => void>>();

  private url = "";
  private name = "";
  private char = 0;
  private token = "";
  private retries = 0;
  private retryTimer = 0;
  private manualClose = false;
  private pending = new Map<string, PendingTx>();
  private txSeq = 0;
  private lastMoveSent = 0;

  connect(url: string, name: string, char: number, token: string): void {
    this.url = url; this.name = name; this.char = char; this.token = token;
    this.manualClose = false;
    this.open();
  }

  private open(): void {
    try {
      this.ws = new WebSocket(this.url);
    } catch {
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
      if (was || this.retries === 0) this.onStatus?.(false, "Mất kết nối — chơi Offline");
      if (!this.manualClose) this.scheduleRetry();
    };
    this.ws.onerror = () => { /* onclose sẽ xử lý */ };
  }

  private scheduleRetry(): void {
    if (this.manualClose) return;
    this.retries++;
    const delay = Math.min(10000, 1000 * Math.pow(1.6, Math.min(6, this.retries - 1)));
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.open(), delay);
    this.onStatus?.(false, `Offline — thử nối lại sau ${Math.round(delay / 1000)}s (lần ${this.retries})`);
  }

  disconnect(): void {
    this.manualClose = true;
    window.clearTimeout(this.retryTimer);
    this.ws?.close();
    this.connected = false;
  }

  reconnectNow(): void {
    window.clearTimeout(this.retryTimer);
    this.retries = 0;
    this.manualClose = false;
    if (!this.connected) this.open();
  }

  private send(obj: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    }
  }

  private handle(raw: string): void {
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    switch (msg.type) {
      case "welcome": {
        this.myId = String(msg.id ?? "");
        if (typeof msg.spawnX === "number") this.spawn = { x: msg.spawnX, z: Number(msg.spawnZ ?? 1.2) };
        this.connected = true;
        this.account = (msg.account as AccountInfo) ?? null;
        this.applySnapshot(msg);
        const history = (msg.chatHistory as Array<{ name: string; text: string }>) ?? [];
        history.forEach((c) => this.onChat?.(c.name, c.text));
        this.onStatus?.(true, "Online");
        if (this.account) this.onWelcome?.(this.account);
        break;
      }
      case "snapshot":
        this.applySnapshot(msg);
        break;
      case "chat":
        this.onChat?.(String(msg.name ?? ""), String(msg.text ?? ""));
        break;
      case "txResult": {
        const r = msg as unknown as TxResult;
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
        const alias: Record<string, string> = { rpsWaiting: "rpsPlay", battleWaiting: "battleReady" };
        if (alias[action]) {
          const w2 = this.pendingSocial.get(alias[action]) ?? [];
          this.pendingSocial.delete(alias[action]);
          w2.forEach((fn) => fn(msg));
        }
        break;
      }
    }
  }

  private applySnapshot(msg: Record<string, unknown>): void {
    const players = (msg.players as RemotePlayer[]) ?? [];
    const seen = new Set<string>();
    for (const p of players) {
      if (p.id === this.myId) continue;
      seen.add(p.id);
      this.players.set(p.id, p);
    }
    for (const id of [...this.players.keys()]) {
      if (!seen.has(id)) this.players.delete(id);
    }
    const police = msg.police as { x: number; z: number } | undefined;
    if (police) this.police = police;
    if (Array.isArray(msg.leaderboard)) {
      this.leaderboard = msg.leaderboard as Array<{ name: string; revenue: number }>;
    }
    if (msg.event) this.serverEvent = msg.event as { name: string; customerMul: number; endsInSec: number };
    if (msg.community) this.community = msg.community as { sold: number; target: number };
  }

  sendMove(x: number, z: number, yaw: number, spread: boolean): void {
    const now = performance.now();
    if (now - this.lastMoveSent < 100) return; // 10Hz
    this.lastMoveSent = now;
    this.send({ type: "move", x, z, yaw, spread, area: this.area });
  }

  sendChat(text: string): void {
    this.send({ type: "chat", text: text.slice(0, 200) });
  }

  /** Gửi ý định giao dịch, chờ server validate. Timeout 4s → ok=false. */
  tx(kind: string, itemId: string, qty: number, amount: number): Promise<TxResult> {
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
  social(action: string, payload: Record<string, unknown> = {}): Promise<Record<string, unknown> | null> {
    if (!this.connected) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => resolve(null), 12000);
      const waiters = this.pendingSocial.get(action) ?? [];
      waiters.push((r) => { window.clearTimeout(timer); resolve(r); });
      this.pendingSocial.set(action, waiters);
      this.send({ type: "social", action, ...payload });
    });
  }

  private failAllPending(reason: string): void {
    for (const [txId, p] of this.pending) {
      window.clearTimeout(p.timer);
      p.resolve({ txId, ok: false, reason, cash: -1, inventory: {}, revenue: -1 });
    }
    this.pending.clear();
  }
}
