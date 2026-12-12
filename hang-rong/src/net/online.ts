/**
 * net/online.ts — Client WebSocket tới server Go (port 8084).
 * Server là nguồn chân lý khi online: giao dịch gửi ý định (tx), server
 * validate rồi trả txResult kèm cash/inventory chuẩn. Mất mạng → offline
 * chơi đơn, reconnect backoff 1s→10s.
 */
export interface RemotePlayer {
  id: string; name: string; char: number;
  /** Mã outfit "modelId.shirt.hair.hat" (world/model-catalog.ts); client cũ không có. */
  outfit?: string;
  vehicle?: string; // mã xe đang lái (presence), rỗng = đi bộ
  x: number; z: number; yaw: number; spread: boolean; revenue: number; area?: string;
  level?: number; titleId?: string; // cấp + danh hiệu đang đeo (server đồng bộ)
  y?: number; qg?: number; // kinh công: độ cao + mode (server kẹp, omitempty)
  guildSummary?: Record<string, unknown>; // bang hội + cờ (guild_pro.go)
  invPresence?: Record<string, unknown>; // trang bị đang mặc (inventory_pro.go)
  pet?: string; // mã thú cưng đi theo "species|level|evo|outfit|name" (pet_pro.go)
}
export interface AccountInfo {
  cash: number; inventory: Record<string, number>;
  revenue: number; reputation: number; level: number;
  xp?: number; selectedTitle?: string; titleRewards?: string[];
  potential?: { str: number; vit: number; agi: number; int: number; luk: number };
  bossKills?: Record<string, number>; bossBestMs?: Record<string, number>;
}
export interface TxResult {
  txId: string; ok: boolean; reason: string;
  cash: number; inventory: Record<string, number>; revenue: number;
  level?: number; xp?: number; // cấp/EXP chuẩn server sau giao dịch (bán hàng +EXP)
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
  onChat: ((name: string, text: string, meta?: { level?: number; titleId?: string; fromId?: string }) => void) | null = null;
  onStatus: ((online: boolean, note: string) => void) | null = null;
  onWelcome: ((account: AccountInfo) => void) | null = null;
  onSocial: ((msg: Record<string, unknown>) => void) | null = null;
  /** VFX đồng bộ từ người chơi khác (server validate + relay theo khu/tầm). */
  onVfx: ((msg: Record<string, unknown>) => void) | null = null;
  /** Push saveUpdated từ tab/máy khác cùng tài khoản (auto-save realtime). */
  onSavePush: ((msg: Record<string, unknown>) => void) | null = null;
  /** Phiên bản game/schema server báo trong welcome (client cũ tự cập nhật). */
  gameVersion = "";
  schemaVersion = 0;
  serverEvent: { name: string; customerMul: number; endsInSec: number } = { name: "", customerMul: 1, endsInSec: 0 };
  community: { sold: number; target: number } = { sold: 0, target: 1000 };
  area = "street";
  /** Cấp/EXP/danh hiệu từ save local gửi kèm hello để server nhận mốc cao hơn
   *  (save cũ không mất cấp); sau đó server là nguồn chân lý. */
  helloProfile: { level: number; xp: number; selectedTitle: string } = { level: 1, xp: 0, selectedTitle: "" };
  /** RTT đo thật bằng ping/pong echo timestamp (ms), -1 = chưa đo. */
  pingMs = -1;
  /** Giờ game chuẩn server (dayT 0..1, hour 6..22) + mốc performance.now
   *  lúc nhận, để client nội suy mà không phụ thuộc giờ hệ thống máy. */
  serverClock: { dayT: number; hour: number; at: number } | null = null;
  private heartbeatTimer = 0;
  /** Mốc nhận snapshot/pong gần nhất (performance.now) — watchdog nửa-mở. */
  private lastSnapshotAt: number | null = null;
  /** Server đóng với mã 4001: phiên mới thay thế, không tự nối lại nữa. */
  private replacedByNewSession = false;
  private pendingSocial = new Map<string, Array<(r: Record<string, unknown>) => void>>();

  private url = "";
  private name = "";
  private char = 0;
  /** Mã outfit gửi kèm hello để người chơi khác thấy đúng model/trang phục. */
  outfitCode = "";
  /** Mã xe đang lái gửi kèm move để người khác thấy mình lái. */
  vehicleCode = "";
  private token = "";
  private retries = 0;
  private retryTimer = 0;
  private manualClose = false;
  private pending = new Map<string, PendingTx>();
  private txSeq = 0;
  private lastMoveSent = 0;
  private lastMove = { x: NaN, z: NaN, yaw: NaN, spread: false, area: "", vehicle: "", y: 0, qg: 0 };
  private seenScratch = new Set<string>();

  connect(url: string, name: string, char: number, token: string): void {
    this.url = url; this.name = name; this.char = char; this.token = token;
    this.manualClose = false;
    this.replacedByNewSession = false;
    this.open();
  }

  /** Socket hiện tại còn sống (đang nối hoặc đã mở) thì không mở thêm. */
  private socketAlive(): boolean {
    return Boolean(this.ws) &&
      (this.ws!.readyState === WebSocket.CONNECTING ||
       this.ws!.readyState === WebSocket.OPEN);
  }

  /** Đóng socket cũ + gỡ handler để sự kiện của nó không đá socket mới. */
  private dropSocket(): void {
    const old = this.ws;
    this.ws = null;
    if (!old) return;
    old.onopen = null;
    old.onmessage = null;
    old.onclose = null;
    old.onerror = null;
    try { old.close(); } catch { /* đã đóng */ }
  }

  private open(): void {
    if (this.socketAlive()) return;
    this.dropSocket();
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return; // socket đã bị thay: bỏ qua
      this.lastSnapshotAt = performance.now(); // ân hạn chờ welcome/snapshot
      this.startHeartbeat();
      this.send({ type: "hello", name: this.name, char: this.char, outfit: this.outfitCode, token: this.token, session: this.sessionId, area: this.area, level: this.helloProfile.level, xp: this.helloProfile.xp, selectedTitle: this.helloProfile.selectedTitle });
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.handle(String(ev.data));
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return; // socket cũ bị thay không được scheduleRetry
      this.ws = null;
      const was = this.connected;
      this.connected = false;
      window.clearInterval(this.heartbeatTimer);
      this.players.clear();
      this.failAllPending("disconnected");
      if (ev.code === 4001) {
        // replaced-by-new-session: tab/phiên mới đã thay thế, retry chỉ gây
        // vòng lặp đá socket lẫn nhau nên dừng hẳn, chờ người dùng chủ động.
        this.replacedByNewSession = true;
        this.onStatus?.(false, "Đã đăng nhập ở phiên khác — bấm Nối lại nếu muốn chơi ở tab này");
        return;
      }
      if (was || this.retries === 0) this.onStatus?.(false, "Mất kết nối — chơi Offline");
      if (!this.manualClose) this.scheduleRetry();
    };
    ws.onerror = () => {
      if (this.ws !== ws) return;
      /* onclose sẽ xử lý */
    };
  }

  private scheduleRetry(): void {
    if (this.manualClose || this.replacedByNewSession) return;
    this.retries++;
    const base = Math.min(10000, 1000 * Math.pow(1.6, Math.min(6, this.retries - 1)));
    const delay = Math.round(base * (0.8 + Math.random() * 0.4)); // jitter ±20%
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.open(), delay);
    this.onStatus?.(false, `Offline — thử nối lại sau ${Math.max(1, Math.round(delay / 1000))}s (lần ${this.retries})`);
  }

  disconnect(): void {
    this.manualClose = true;
    window.clearTimeout(this.retryTimer);
    window.clearInterval(this.heartbeatTimer);
    this.dropSocket();
    this.connected = false;
    this.players.clear();
  }

  /** Ping đều 5s + watchdog nửa-mở: OPEN mà >10s không snapshot/pong
   *  (mạng chập, NAT treo, tab ngủ) thì đóng và nối lại sạch. */
  private startHeartbeat(): void {
    window.clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.socketAlive()) return;
      if (this.connected) this.sendPing();
      this.watchdog();
    }, 5000);
  }

  private watchdog(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.lastSnapshotAt !== null && performance.now() - this.lastSnapshotAt > 10000) {
      this.dropSocket();
      this.connected = false;
      this.players.clear();
      this.failAllPending("disconnected");
      window.clearInterval(this.heartbeatTimer);
      this.onStatus?.(false, "Kết nối treo (không nhận dữ liệu 10s) — đang nối lại…");
      if (!this.manualClose && !this.replacedByNewSession) this.scheduleRetry();
    }
  }

  /** Quay lại tab/có mạng: socket còn sống thì ping + kiểm watchdog ngay,
   *  không reconnect mù (tránh đá socket tốt); chết hẳn mới mở mới. */
  private resumeCheck(): void {
    if (this.manualClose || this.replacedByNewSession || !this.url) return;
    if (this.socketAlive()) {
      if (this.ws!.readyState === WebSocket.OPEN) {
        this.sendPing();
        this.watchdog();
      }
      return;
    }
    this.reconnectNow();
  }

  /** Gọi 1 lần lúc boot trang: đóng WS sạch khi rời trang (logout biến mất
   *  khỏi máy khác ngay), tự nối lại khi có mạng / quay lại tab. */
  installLifecycleHooks(): void {
    window.addEventListener("pagehide", () => {
      // Đóng sạch + gỡ handler: không retry khi trang đã ẩn/rời đi;
      // bfcache quay lại thì pageshow/resumeCheck nối lại.
      window.clearTimeout(this.retryTimer);
      window.clearInterval(this.heartbeatTimer);
      this.dropSocket();
      this.connected = false;
      this.players.clear();
    });
    window.addEventListener("pageshow", () => this.resumeCheck());
    window.addEventListener("online", () => this.resumeCheck());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") this.resumeCheck();
    });
  }

  /** Giờ game hiện tại theo server (nội suy từ mốc nhận), null nếu chưa có. */
  gameDayTNow(dayLengthSec = 300): number | null {
    if (!this.serverClock) return null;
    const elapsed = (performance.now() - this.serverClock.at) / 1000;
    const t = this.serverClock.dayT + elapsed / dayLengthSec;
    return t - Math.floor(t);
  }

  /** Nối lại chủ động (nút Nối lại): socket còn sống thì chỉ ping kiểm tra;
   *  người dùng bấm tay cũng gỡ cờ replaced-by-new-session. */
  reconnectNow(): void {
    window.clearTimeout(this.retryTimer);
    this.retries = 0;
    this.manualClose = false;
    this.replacedByNewSession = false;
    if (this.socketAlive()) {
      if (this.ws!.readyState === WebSocket.OPEN) this.sendPing();
      return;
    }
    this.open();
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
        this.retries = 0; // chỉ reset khi server thật sự nhận phiên
        this.lastSnapshotAt = performance.now();
        this.myId = String(msg.id ?? "");
        if (typeof msg.spawnX === "number") this.spawn = { x: msg.spawnX, z: Number(msg.spawnZ ?? 1.2) };
        this.connected = true;
        this.gameVersion = String(msg.gameVersion ?? "");
        this.schemaVersion = Number(msg.schemaVersion ?? 0);
        this.account = (msg.account as AccountInfo) ?? null;
        this.applySnapshot(msg);
        const history = (msg.chatHistory as Array<{ name: string; text: string }>) ?? [];
        history.forEach((c) => this.onChat?.(c.name, c.text, c as { level?: number; titleId?: string }));
        this.onStatus?.(true, "Online");
        if (this.account) this.onWelcome?.(this.account);
        break;
      }
      case "snapshot":
        this.lastSnapshotAt = performance.now();
        this.applySnapshot(msg);
        break;
      case "chat":
        this.onChat?.(String(msg.name ?? ""), String(msg.text ?? ""), { level: Number(msg.level ?? 0) || undefined, titleId: String(msg.titleId ?? "") || undefined, fromId: String(msg.fromId ?? "") || undefined });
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
      case "pong": {
        this.lastSnapshotAt = performance.now();
        const t = Number(msg.t ?? 0);
        if (t > 0) this.pingMs = Math.max(0, Math.round(performance.now() - t));
        break;
      }
      case "social":
        if (msg.event === "saveUpdated") this.onSavePush?.(msg);
        this.onSocial?.(msg);
        break;
      case "vfx":
        this.onVfx?.(msg);
        break;
      case "socialResult": {
        // Rev save mới nhất từ mọi action ghi (xe/nhà/cấp/save): auto-save
        // cập nhật để không conflict oan ở lần lưu kế tiếp.
        if (typeof msg.rev === "number") {
          window.dispatchEvent(new CustomEvent("hangrong:social-rev",
            { detail: { rev: msg.rev, action: msg.action } }));
        }
        const action = String(msg.action ?? "");
        const waiters = this.pendingSocial.get(action) ?? [];
        this.pendingSocial.delete(action);
        waiters.forEach((fn) => fn(msg));
        // Server trả rpsWaiting/battleWaiting cho action rpsPlay/battleReady
        const alias: Record<string, string> = {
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

  private applySnapshot(msg: Record<string, unknown>): void {
    if (typeof msg.gameDayT === "number") {
      if (this.serverClock) {
        this.serverClock.dayT = msg.gameDayT;
        this.serverClock.hour = Number(msg.gameHour ?? 6);
        this.serverClock.at = performance.now();
      } else {
        this.serverClock = { dayT: msg.gameDayT, hour: Number(msg.gameHour ?? 6), at: performance.now() };
      }
    }
    // Tái dùng object RemotePlayer cũ (mutate tại chỗ) + Set scratch: snapshot
    // 10Hz × 32 người trước đây cấp phát 32 object + 1 Set + 1 mảng keys mỗi
    // lần, GC trên điện thoại yếu gây khựng đều đặn.
    const players = (msg.players as RemotePlayer[]) ?? [];
    const seen = this.seenScratch;
    seen.clear();
    for (const p of players) {
      if (p.id === this.myId) continue;
      seen.add(p.id);
      const cur = this.players.get(p.id);
      if (cur) {
        cur.name = p.name; cur.char = p.char; cur.outfit = p.outfit; cur.vehicle = p.vehicle;
        cur.x = p.x; cur.z = p.z; cur.yaw = p.yaw;
        cur.spread = p.spread; cur.revenue = p.revenue; cur.area = p.area;
        cur.level = p.level; cur.titleId = p.titleId;
        cur.y = p.y; cur.qg = p.qg;
        cur.guildSummary = p.guildSummary; cur.invPresence = p.invPresence; cur.pet = p.pet;
      } else {
        this.players.set(p.id, p);
      }
    }
    for (const id of this.players.keys()) {
      if (!seen.has(id)) this.players.delete(id);
    }
    const police = msg.police as { x: number; z: number } | undefined;
    if (police) { this.police.x = police.x; this.police.z = police.z; }
    if (Array.isArray(msg.leaderboard)) {
      this.leaderboard = msg.leaderboard as Array<{ name: string; revenue: number }>;
    }
    if (msg.event) this.serverEvent = msg.event as { name: string; customerMul: number; endsInSec: number };
    if (msg.community) this.community = msg.community as { sold: number; target: number };
  }

  sendMove(x: number, z: number, yaw: number, spread: boolean, force = false,
    y = 0, qg = 0): void {
    const now = performance.now();
    if (!force && now - this.lastMoveSent < 100) return; // 10Hz
    // Đứng yên: không gửi move trùng (chỉ heartbeat 1s giữ presence tươi),
    // đỡ băng thông + server không phải phát lại vị trí không đổi.
    const lm = this.lastMove;
    const unchanged = Math.abs(x - lm.x) < 0.005 && Math.abs(z - lm.z) < 0.005 &&
      Math.abs(yaw - lm.yaw) < 0.01 && spread === lm.spread && this.area === lm.area &&
      Math.abs(y - lm.y) < 0.02 && qg === lm.qg;
    if (!force && unchanged && now - this.lastMoveSent < 1000) return;
    this.lastMoveSent = now;
    lm.x = x; lm.z = z; lm.yaw = yaw; lm.spread = spread; lm.area = this.area;
    lm.y = y; lm.qg = qg;
    this.lastMove.vehicle = this.vehicleCode;
    this.send({ type: "move", x, z, yaw, spread, area: this.area,
      vehicle: this.vehicleCode, y, qg });
  }

  /** VFX lớn đồng bộ cho người cùng khu (server whitelist/throttle/relay). */
  sendVfx(kind: number, x: number, y: number, z: number, yaw: number, power: number): void {
    this.send({ type: "vfx", vfxKind: kind, x, y, z, yaw, vfxPower: power });
  }

  /** Đo RTT thật: server echo timestamp trong pong. */
  sendPing(): void {
    this.send({ type: "ping", t: Math.round(performance.now()) });
  }

  sendChat(text: string): void {
    this.send({ type: "chat", text: text.slice(0, 200) });
  }

  /** Gửi ý định giao dịch, chờ server validate. txId truyền vào khi gửi
   *  lại hàng đợi offline: server chống trùng theo txId, không nhân đôi. */
  tx(kind: string, itemId: string, qty: number, amount: number, fixedTxId = ""): Promise<TxResult> {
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
  social(action: string, payload: Record<string, unknown> = {}, timeoutMs = 12000): Promise<Record<string, unknown> | null> {
    if (!this.connected) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => resolve(null), timeoutMs);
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
