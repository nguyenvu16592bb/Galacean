/**
 * probe-disconnect.mjs — Tải WS thật để chẩn đoán/kiểm chứng lỗi
 * disconnect liên tục khi nhiều người chơi (server-go).
 *
 * Tự build + chạy server Go trên cổng trống với DATA_FILE tạm
 * (hoặc --url ws://host:port/ws để đo server đang chạy sẵn).
 * N client riêng (token/session riêng, cùng khu): hello, move 10Hz,
 * chat thưa, ping đo RTT 2s/lần; 4 client đầu vào arena FFA + đánh.
 * Tuỳ chọn: --slow 1 thêm client raw-socket hello xong KHÔNG đọc nữa
 * nhưng vẫn gửi move (mô phỏng điện thoại nghẽn đường xuống / tab treo
 * nửa vời) để xem nó có chặn snapshot của người khác không.
 * Cuối chạy: test trùng session (mở socket 2 cùng session như client
 * reconnect chồng) ghi mã đóng của socket cũ + mô phỏng vòng lặp
 * onclose-cũ -> mở socket mới của client hiện tại.
 *
 * Chạy: node tests/probe-disconnect.mjs [--clients 16] [--seconds 180]
 *       [--slow 1] [--url ws://127.0.0.1:8084/ws] [--skip-dup]
 * In JSON tóm tắt cuối: disconnect, mã đóng, snapshot gap, RTT p50/p95,
 * payload snapshot trung bình, CPU server (nếu tự dựng).
 */
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf("--" + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const N = Number(opt("clients", "16"));
const SECONDS = Number(opt("seconds", "60"));
const SLOW = Number(opt("slow", "0"));
const SKIP_DUP = args.includes("--skip-dup");
let WS_URL = opt("url", "");
const TAG = Date.now().toString(36).slice(-6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10) / 10;
};

// ---------- dựng server (nếu không có --url) ----------
let serverProc = null, serverLog = "", tmpDir = null, cpu0 = null;
function procCpuMs(pid) {
  try {
    const f = fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(" ");
    return (Number(f[13]) + Number(f[14])) * 10; // USER_HZ=100 -> ms
  } catch { return null; }
}
async function startServer() {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "probe-disc-"));
  const bin = path.join(tmpDir, "hangrong-server");
  const go = fs.existsSync(`${process.env.HOME}/go/bin/go`) ? `${process.env.HOME}/go/bin/go` : "go";
  const build = spawnSync(go, ["build", "-o", bin, "."], {
    cwd: path.join(ROOT, "server-go"), encoding: "utf8", timeout: 180000,
  });
  if (build.status !== 0) throw new Error("go build lỗi: " + build.stderr);
  let port = 0;
  for (let p = 18310; p < 18410; p++) {
    const free = await new Promise((res) => {
      const s = net.createServer();
      s.once("error", () => res(false));
      s.listen(p, "127.0.0.1", () => s.close(() => res(true)));
    });
    if (free) { port = p; break; }
  }
  if (!port) throw new Error("không có cổng trống");
  serverProc = spawn(bin, [], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port),
      DATA_FILE: path.join(tmpDir, "data.json") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  serverProc.stdout.on("data", (d) => { serverLog += d; });
  serverProc.stderr.on("data", (d) => { serverLog += d; });
  WS_URL = `ws://127.0.0.1:${port}/ws`;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`,
        { signal: AbortSignal.timeout(700) });
      if (r.ok) break;
    } catch { /* chưa lên */ }
    await sleep(250);
  }
  cpu0 = procCpuMs(serverProc.pid);
  console.log(`# server tự dựng pid=${serverProc.pid} ${WS_URL} data=${tmpDir}`);
}

// ---------- client thường ----------
class Client {
  constructor(i) {
    this.i = i;
    this.name = `Probe${TAG}-${i}`;
    this.token = `probe-disc-${TAG}-${i}-token`;
    this.session = `probe-${TAG}-${i}-session`;
    this.ws = null; this.welcomed = false; this.closed = null;
    this.snapshots = 0; this.snapBytes = 0; this.lastSnapAt = 0;
    this.gaps = []; this.rtts = []; this.chats = 0; this.arenaStates = 0;
    this.playersSeen = 0; this.timers = []; this.x = 0; this.z = 1.2;
    this.arenaRoom = ""; this.socialWaiters = new Map();
  }
  connect() {
    return new Promise((resolve) => {
      const ws = new WebSocket(WS_URL);
      this.ws = ws;
      const to = setTimeout(() => resolve(false), 10000);
      ws.onopen = () => ws.send(JSON.stringify({
        type: "hello", name: this.name, char: this.i % 4, token: this.token,
        session: this.session, area: "street", level: 10, xp: 0, selectedTitle: "",
      }));
      ws.onmessage = (ev) => {
        const raw = String(ev.data);
        let m; try { m = JSON.parse(raw); } catch { return; }
        const now = performance.now();
        if (m.type === "welcome") {
          this.welcomed = true; this.x = m.spawnX ?? 0; this.z = m.spawnZ ?? 1.2;
          clearTimeout(to); resolve(true);
        } else if (m.type === "snapshot") {
          this.snapshots++; this.snapBytes += raw.length;
          this.playersSeen = Math.max(this.playersSeen, (m.players || []).length);
          if (this.lastSnapAt) this.gaps.push(now - this.lastSnapAt);
          this.lastSnapAt = now;
        } else if (m.type === "pong") {
          if (m.t > 0) this.rtts.push(now - m.t);
        } else if (m.type === "chat") this.chats++;
        else if (m.type === "social" && m.event === "arenaState") this.arenaStates++;
        else if (m.type === "socialResult") {
          const w = this.socialWaiters.get(m.action) || [];
          this.socialWaiters.delete(m.action);
          w.forEach((fn) => fn(m));
        }
      };
      ws.onclose = (ev) => {
        this.closed = { code: ev.code, reason: ev.reason || "", atSec: null };
      };
      ws.onerror = () => { /* onclose ghi nhận */ };
    });
  }
  send(o) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o)); }
  social(action, payload = {}) {
    return new Promise((resolve) => {
      const arr = this.socialWaiters.get(action) || [];
      arr.push(resolve); this.socialWaiters.set(action, arr);
      this.send({ type: "social", action, ...payload });
      setTimeout(() => resolve(null), 8000);
    });
  }
  startActivity(arena) {
    let dir = this.i % 2 ? 1 : -1;
    this.timers.push(setInterval(() => { // move 10Hz như client thật
      this.x += dir * 0.35;
      if (this.x > 24 || this.x < -24) dir = -dir;
      this.send({ type: "move", x: this.x, z: this.z, yaw: dir > 0 ? 1.57 : -1.57, spread: false, area: "street" });
    }, 100));
    this.timers.push(setInterval(() => // ping đo RTT (client thật 5s)
      this.send({ type: "ping", t: Math.round(performance.now()) }), 2000));
    this.timers.push(setInterval(() =>
      this.send({ type: "chat", text: `probe ${this.i} ${Date.now() % 100000}` }),
      7000 + this.i * 613));
    if (arena) {
      this.timers.push(setInterval(() =>
        this.send({ type: "social", action: "arenaHit", move: "punch" }), 900));
      this.timers.push(setInterval(() =>
        this.send({ type: "social", action: "arenaChat", text: "đánh tiếp!" }), 11000));
    }
  }
  stop() {
    this.timers.forEach(clearInterval);
    try { this.ws?.close(); } catch { /* đã đóng */ }
  }
}

// ---------- client chậm: raw socket, hello xong không đọc, vẫn gửi move ----------
function maskedFrame(text) {
  const payload = Buffer.from(text);
  const mask = crypto.randomBytes(4);
  let header;
  if (payload.length < 126) header = Buffer.from([0x81, 0x80 | payload.length]);
  else header = Buffer.from([0x81, 0xfe, payload.length >> 8, payload.length & 0xff]);
  const masked = Buffer.from(payload.map((b, i) => b ^ mask[i % 4]));
  return Buffer.concat([header, mask, masked]);
}
function slowClient(i) {
  return new Promise((resolve) => {
    const u = new URL(WS_URL);
    const sock = net.connect(Number(u.port), u.hostname);
    const key = crypto.randomBytes(16).toString("base64");
    let buf = Buffer.alloc(0), upgraded = false, timer = null, dead = false;
    sock.on("error", () => { dead = true; });
    sock.on("close", () => { dead = true; if (timer) clearInterval(timer); });
    sock.on("connect", () => {
      sock.write(`GET ${u.pathname} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\n` +
        `Connection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    sock.on("data", (d) => {
      if (upgraded) return;
      buf = Buffer.concat([buf, d]);
      if (!buf.includes("\r\n\r\n")) return;
      upgraded = true;
      sock.write(maskedFrame(JSON.stringify({
        type: "hello", name: `Slow${TAG}-${i}`, char: 1,
        token: `probe-slow-${TAG}-${i}-token`, session: `probe-slow-${TAG}-${i}`,
        area: "street", level: 5,
      })));
      // Đọc welcome ~1s rồi ngừng đọc hẳn; vẫn gửi move 2Hz để read
      // deadline phía server không hết hạn (nghẽn chỉ ở đường xuống).
      setTimeout(() => {
        sock.pause();
        let x = 0;
        timer = setInterval(() => {
          x = x > 20 ? -20 : x + 1;
          try { sock.write(maskedFrame(JSON.stringify(
            { type: "move", x, z: 1.2, yaw: 0, spread: false, area: "street" }))); }
          catch { /* socket chết */ }
        }, 500);
        resolve({ sock, isDead: () => dead,
          stop: () => { if (timer) clearInterval(timer); sock.destroy(); } });
      }, 1000);
    });
    setTimeout(() => { if (!upgraded) resolve(null); }, 8000);
  });
}

// ---------- trùng session: socket mới cùng session đá socket cũ ----------
async function dupSessionTest() {
  const session = `probe-dup-${TAG}-session`;
  const token = `probe-dup-${TAG}-token`;
  const events = [];
  const open = (label) => new Promise((resolve) => {
    const ws = new WebSocket(WS_URL);
    const rec = { label, ws, closeCode: null, closeReason: "", welcomed: false };
    ws.onopen = () => ws.send(JSON.stringify({
      type: "hello", name: `Dup${TAG}`, char: 0, token, session, area: "street",
    }));
    ws.onmessage = (ev) => {
      try { if (JSON.parse(String(ev.data)).type === "welcome") { rec.welcomed = true; resolve(rec); } }
      catch { /* bỏ */ }
    };
    ws.onclose = (ev) => {
      rec.closeCode = ev.code; rec.closeReason = ev.reason || "";
      events.push(`${label} đóng code=${ev.code} reason="${rec.closeReason}"`);
    };
    setTimeout(() => resolve(rec), 6000);
  });
  const a = await open("A");
  await sleep(500);
  const b = await open("B(cùng session)"); // reconnect chồng khi A còn sống
  await sleep(1500);
  events.push(`sau B: A.closeCode=${a.closeCode} B.welcomed=${b.welcomed} B.closeCode=${b.closeCode}`);
  // Mô phỏng client hiện tại: onclose của socket CŨ (A) vẫn gọi
  // scheduleRetry -> mở C cùng session -> B bị đá -> onclose B -> D...
  let cur = b, replacements = 0;
  for (let k = 0; k < 4; k++) {
    const prev = cur;
    cur = await open(`retry${k + 1}`);
    await sleep(700);
    if (prev.closeCode !== null) replacements++;
    events.push(`retry${k + 1}: socket trước closeCode=${prev.closeCode} socket mới welcomed=${cur.welcomed}`);
  }
  try { cur.ws.close(); } catch { /* đã đóng */ }
  return { events, replacements };
}

// ---------- chạy ----------
if (!WS_URL) await startServer();
console.log(`# probe-disconnect clients=${N} seconds=${SECONDS} slow=${SLOW} url=${WS_URL} tag=${TAG}`);
const t0 = Date.now();
const clients = [];
for (let i = 0; i < N; i++) {
  const c = new Client(i);
  const ok = await c.connect();
  console.log(`client ${i} welcome=${ok}`);
  clients.push(c);
}
// 4 client đầu vào arena FFA (1 tạo phòng, 3 vào), còn lại ở phố.
let arenaInfo = "không arena";
if (N >= 4) {
  const stats = { damage: 60, defense: 40, health: 300, beauty: 10, intelligence: 10 };
  const created = await clients[0].social("arenaCreate", { mode: "ffa", stats });
  if (created?.ok && created.room) {
    let joined = 1;
    for (let i = 1; i < 4; i++) {
      const r = await clients[i].social("arenaJoin", { room: created.room, stats });
      if (r?.ok) joined++;
    }
    arenaInfo = `phòng ${created.room} ${joined}/4 vào`;
  } else arenaInfo = `arenaCreate fail: ${JSON.stringify(created)?.slice(0, 160)}`;
}
console.log("# arena:", arenaInfo);
clients.forEach((c, i) => c.startActivity(i < 4));

const slows = [];
if (SLOW > 0) {
  await sleep(5000);
  for (let i = 0; i < SLOW; i++) {
    const s = await slowClient(i);
    if (s) slows.push(s);
    console.log(`# slow client ${i} đã vào + ngừng đọc lúc t=${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}
const remain = SECONDS * 1000 - (Date.now() - t0);
if (remain > 0) await sleep(remain);

const elapsed = (Date.now() - t0) / 1000;
const allGaps = clients.flatMap((c) => c.gaps);
const allRtts = clients.flatMap((c) => c.rtts);
const disconnected = clients.filter((c) => c.closed);
const summary = {
  clients: N, seconds: Math.round(elapsed), slowClients: slows.length,
  slowStillConnected: slows.filter((s) => !s.isDead()).length,
  unexpectedDisconnects: disconnected.length,
  closeCodes: disconnected.map((c) => ({ i: c.i, ...c.closed })),
  snapshotsPerClientAvg: Math.round(clients.reduce((a, c) => a + c.snapshots, 0) / N),
  snapshotHzAvg: Math.round((clients.reduce((a, c) => a + c.snapshots, 0) / N / elapsed) * 100) / 100,
  snapshotPayloadAvgBytes: Math.round(
    clients.reduce((a, c) => a + c.snapBytes, 0) /
    Math.max(1, clients.reduce((a, c) => a + c.snapshots, 0))),
  playersSeenMax: Math.max(...clients.map((c) => c.playersSeen)),
  snapshotGapMs: { p50: pct(allGaps, 50), p95: pct(allGaps, 95),
    p99: pct(allGaps, 99), max: allGaps.length ? Math.round(Math.max(...allGaps)) : null,
    over1s: allGaps.filter((g) => g > 1000).length,
    over3s: allGaps.filter((g) => g > 3000).length },
  rttMs: { p50: pct(allRtts, 50), p95: pct(allRtts, 95),
    max: allRtts.length ? Math.round(Math.max(...allRtts)) : null, samples: allRtts.length },
  chatsReceivedAvg: Math.round(clients.reduce((a, c) => a + c.chats, 0) / N),
  arenaStates: clients.slice(0, 4).map((c) => c.arenaStates),
  serverCpuMs: serverProc && cpu0 !== null ? procCpuMs(serverProc.pid) - cpu0 : null,
};
console.log("SUMMARY " + JSON.stringify(summary, null, 1));
clients.forEach((c) => c.stop());
slows.forEach((s) => s.stop());
await sleep(500);

if (!SKIP_DUP) {
  const dup = await dupSessionTest();
  console.log("# trùng session:\n  " + dup.events.join("\n  "));
  console.log(`# vòng lặp retry mô phỏng: ${dup.replacements}/4 lần socket đang tốt bị đá`);
}
if (serverProc) {
  serverProc.kill("SIGTERM");
  await sleep(700);
  const tail = serverLog.trim().split("\n").slice(-6).join("\n");
  console.log("# server log tail:\n" + tail);
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
}
process.exit(summary.unexpectedDisconnects === 0 ? 0 : 2);
