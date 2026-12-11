/**
 * main.ts — Galacean Engine 1.6.14 | Pure-code wuxia mini demo (Hồi Ức Thiên Tuyệt Mini)
 * ---------------------------------------------------------------------------------------
 * Chạy thuần code TypeScript, không cần Editor. Nhưng game cũng nạp được scene do
 * Editor xuất ra: mở index.html?scene=scenes/ten-scene.galacean (xem load-editor-scene.ts).
 *
 * Chạy trên điện thoại: mở thẳng index.html (không cần build, không cần localhost).
 * Chạy kiểu dev trên PC: npm install && npm run build (tsc) rồi mở index.html.
 *
 * Game: điều khiển hiệp khách đánh 3 mục tiêu đỏ (2 hit / con), có joystick cảm ứng,
 * nút CHÉM / NHẢY, camera theo sau, điểm số, FPS, và móc WebSocket online (?ws=wss://...).
 * Không có ?ws= thì chơi offline hoàn toàn — mạng không bao giờ chặn gameplay.
 */
import {
  BackgroundMode,
  BlinnPhongMaterial,
  Camera,
  Color,
  DirectLight,
  Engine,
  Entity,
  FogMode,
  MeshRenderer,
  PrimitiveMesh,
  Scene,
  Script,
  Vector3,
  WebGLEngine,
} from "@galacean/engine";
import { findEntityInScene, loadEditorScene } from "./load-editor-scene.js";

// ===========================================================================
// HUD helpers
// ===========================================================================
const $ = (id: string): HTMLElement => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Thiếu element #${id} trong index.html`);
  return el;
};
const scoreEl = $("score");
const fpsEl = $("fps");
const statusEl = $("status");
const errorEl = $("error");
const loadingEl = $("loading");

function showError(msg: string): void {
  errorEl.style.display = "block";
  errorEl.textContent = msg;
  console.error(msg);
}

function setStatus(text: string, online: boolean): void {
  statusEl.textContent = text;
  statusEl.className = online ? "online" : "offline";
}

// ===========================================================================
// Input: bàn phím + joystick cảm ứng + nút bấm
// ===========================================================================
interface InputState {
  keys: Set<string>;
  joyX: number; // -1..1 (trái/phải)
  joyY: number; // -1..1 (lùi/tiến)
  attackQueued: boolean;
  jumpQueued: boolean;
}
const input: InputState = { keys: new Set(), joyX: 0, joyY: 0, attackQueued: false, jumpQueued: false };

function bindInput(): void {
  window.addEventListener("keydown", (e) => {
    if (e.code === "KeyJ" || e.code === "Space") input.attackQueued = true;
    if (e.code === "KeyK") input.jumpQueued = true;
    input.keys.add(e.code);
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
  });
  window.addEventListener("keyup", (e) => input.keys.delete(e.code));

  // Joystick cảm ứng (pointer events: chuột + touch đều dùng được).
  const joy = $("joystick");
  const stick = $("stick");
  const RADIUS = 44; // px — biên độ tối đa của núm
  let joyPointer: number | null = null;
  const updateStick = (clientX: number, clientY: number): void => {
    const rect = joy.getBoundingClientRect();
    let dx = clientX - (rect.left + rect.width / 2);
    let dy = clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) { dx = (dx / len) * RADIUS; dy = (dy / len) * RADIUS; }
    stick.style.transform = `translate(${dx}px, ${dy}px)`;
    input.joyX = dx / RADIUS;
    input.joyY = -dy / RADIUS; // kéo lên = tiến
  };
  joy.addEventListener("pointerdown", (e) => {
    joyPointer = e.pointerId;
    joy.setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY);
  });
  joy.addEventListener("pointermove", (e) => {
    if (e.pointerId === joyPointer) updateStick(e.clientX, e.clientY);
  });
  const endJoy = (e: PointerEvent): void => {
    if (e.pointerId !== joyPointer) return;
    joyPointer = null;
    input.joyX = 0; input.joyY = 0;
    stick.style.transform = "translate(0px, 0px)";
  };
  joy.addEventListener("pointerup", endJoy);
  joy.addEventListener("pointercancel", endJoy);
  joy.addEventListener("contextmenu", (e) => e.preventDefault());

  $("btn-attack").addEventListener("pointerdown", (e) => { e.preventDefault(); input.attackQueued = true; });
  $("btn-jump").addEventListener("pointerdown", (e) => { e.preventDefault(); input.jumpQueued = true; });
}

// ===========================================================================
// Vật liệu / mesh phụ trợ
// ===========================================================================
function solidMat(engine: Engine, r: number, g: number, b: number, emissive = false): BlinnPhongMaterial {
  const mat = new BlinnPhongMaterial(engine);
  mat.baseColor = new Color(r, g, b, 1);
  if (emissive) mat.emissiveColor = new Color(r, g, b, 1);
  return mat;
}

function addMesh(
  parent: Entity,
  name: string,
  mesh: ReturnType<typeof PrimitiveMesh.createSphere>,
  mat: BlinnPhongMaterial,
): MeshRenderer {
  const e = parent.createChild(name);
  const r = e.addComponent(MeshRenderer);
  r.mesh = mesh;
  r.setMaterial(mat);
  return r;
}

// ===========================================================================
// Game state
// ===========================================================================
interface EnemyState {
  entity: Entity;
  mat: BlinnPhongMaterial;
  baseColor: Color;
  hp: number;
  alive: boolean;
  respawnAt: number; // giây (game time)
  target: Vector3;
  retargetAt: number;
  flashUntil: number;
}

interface GameState {
  engine: Engine | null;
  scene: Scene | null;
  player: Entity | null;
  cameraEntity: Entity | null;
  slash: Entity | null;
  enemies: EnemyState[];
  score: number;
  yaw: number; // radian, hướng mặt của player (0 = +Z)
  velY: number;
  grounded: boolean;
  lastAttackAt: number;
  spinUntil: number;
  time: number;
  frames: number;
  fpsTimer: number;
  online: OnlineHook | null;
}
const game: GameState = {
  engine: null, scene: null, player: null, cameraEntity: null, slash: null,
  enemies: [], score: 0, yaw: 0, velY: 0, grounded: true,
  lastAttackAt: -10, spinUntil: -1, time: 0, frames: 0, fpsTimer: 0, online: null,
};

const ARENA_RADIUS = 26;
const PLAYER_SPEED = 5.5;
const ATTACK_RANGE = 2.4;
const ATTACK_COOLDOWN = 0.45;

function randomArenaPos(radius = 12): Vector3 {
  const a = Math.random() * Math.PI * 2;
  const r = 3 + Math.random() * radius;
  return new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
}

// ===========================================================================
// Online hook — WebSocket tự viết (Galacean KHÔNG có netcode sẵn)
// ===========================================================================
class OnlineHook {
  private ws: WebSocket | null = null;
  private ghosts = new Map<string, Entity>();
  private lastSent = 0;

  constructor(private engine: Engine, private scene: Scene) {}

  connect(url: string): void {
    try {
      this.ws = new WebSocket(url);
    } catch (e) {
      console.warn("[Online] Không tạo được WebSocket:", e);
      return;
    }
    this.ws.onopen = () => setStatus("● Online", true);
    this.ws.onclose = () => setStatus("● Offline — chơi đơn", false);
    this.ws.onerror = () => setStatus("● Offline — chơi đơn", false);
    this.ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(String(ev.data)) as { type?: string; id?: string; x?: number; z?: number };
        if (data.type !== "move" || typeof data.id !== "string") return; // bỏ qua message lạ
        const x = Number(data.x) || 0;
        const z = Number(data.z) || 0;
        let ghost = this.ghosts.get(data.id);
        if (!ghost) {
          ghost = this.scene.createRootEntity(`Ghost:${data.id}`);
          addMesh(ghost, "body", PrimitiveMesh.createSphere(this.engine, 0.45, 16),
            solidMat(this.engine, 0.2, 0.5, 1));
          ghost.transform.setPosition(x, 0.9, z);
          this.ghosts.set(data.id, ghost);
        }
        ghost.transform.setPosition(x, 0.9, z);
      } catch {
        /* message không phải JSON hợp lệ -> bỏ qua, không crash game */
      }
    };
  }

  /** Gửi vị trí, tối đa 10 lần/giây. */
  sendMove(x: number, z: number, yaw: number, now: number): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (now - this.lastSent < 0.1) return;
    this.lastSent = now;
    try {
      this.ws.send(JSON.stringify({ type: "move", x: +x.toFixed(2), z: +z.toFixed(2), yaw: +yaw.toFixed(2) }));
    } catch {
      /* gửi lỗi -> bỏ qua, game vẫn chạy offline */
    }
  }
}

// ===========================================================================
// Dựng scene
// ===========================================================================
function buildPlayer(engine: Engine, parent: Entity): Entity {
  const player = parent.createChild("Player");
  // Thân (áo lam) — capsule
  const body = addMesh(player, "Body",
    PrimitiveMesh.createCapsule(engine, 0.35, 0.9, 8, 8), solidMat(engine, 0.15, 0.25, 0.65));
  body.entity.transform.setPosition(0, 1.05, 0);
  // Đầu
  const head = addMesh(player, "Head",
    PrimitiveMesh.createSphere(engine, 0.32, 16), solidMat(engine, 0.95, 0.8, 0.65));
  head.entity.transform.setPosition(0, 2.0, 0);
  // Nón lá võ hiệp
  const hat = addMesh(player, "Hat",
    PrimitiveMesh.createCone(engine, 0.55, 0.28, 16), solidMat(engine, 0.3, 0.2, 0.1));
  hat.entity.transform.setPosition(0, 2.32, 0);
  // Kiếm bên tay phải
  const sword = addMesh(player, "Sword",
    PrimitiveMesh.createCuboid(engine, 0.08, 1.2, 0.03), solidMat(engine, 0.85, 0.85, 0.9));
  sword.entity.transform.setPosition(0.58, 1.15, 0.15);
  sword.entity.transform.setRotation(0, 0, -0.5);
  // Vòng chém (ẩn mặc định, chỉ hiện 0.3s khi chém)
  const slash = player.createChild("Slash");
  const slashR = slash.addComponent(MeshRenderer);
  slashR.mesh = PrimitiveMesh.createCylinder(engine, 2.0, 2.0, 0.06, 32);
  slashR.setMaterial(solidMat(engine, 1, 0.8, 0.2, true));
  slash.transform.setPosition(0, 1.1, 0);
  slash.isActive = false;
  game.slash = slash;
  player.transform.setPosition(0, 0, 0);
  return player;
}

function spawnEnemy(engine: Engine, scene: Scene, index: number): EnemyState {
  const entity = scene.createRootEntity(`Enemy${index}`);
  const mat = solidMat(engine, 0.85, 0.2, 0.2);
  const body = addMesh(entity, "Body", PrimitiveMesh.createSphere(engine, 0.6, 16), mat);
  body.entity.transform.setPosition(0, 0.6, 0);
  const head = addMesh(entity, "Head", PrimitiveMesh.createCuboid(engine, 0.5, 0.4, 0.5),
    solidMat(engine, 0.4, 0.05, 0.05));
  head.entity.transform.setPosition(0, 1.35, 0);
  // Con đầu tiên đứng ngay trước mặt player để người chơi thấy mục tiêu ngay.
  const pos = index === 0 ? new Vector3(2, 0, 5) : randomArenaPos();
  entity.transform.setPosition(pos.x, 0, pos.z);
  return {
    entity, mat, baseColor: new Color(0.85, 0.2, 0.2, 1), hp: 2, alive: true,
    respawnAt: 0, target: randomArenaPos(), retargetAt: 4, flashUntil: -1,
  };
}

/** Dựng cảnh procedural: đất, trúc, đá, nắng, sương. Chỉ dùng khi không có scene Editor. */
function buildProceduralWorld(engine: Engine, scene: Scene): void {
  const root = scene.createRootEntity("World");
  const ground = addMesh(root, "Ground",
    PrimitiveMesh.createPlane(engine, 60, 60), solidMat(engine, 0.25, 0.55, 0.3));
  ground.entity.transform.setRotation(-90, 0, 0);
  // Trúc — 12 cây trụ xanh quanh sân (vòng trong gần hơn để nhìn thấy ngay)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
    const r = 8 + Math.random() * 6;
    const h = 5 + Math.random() * 2.5;
    const bamboo = addMesh(root, `Bamboo${i}`,
      PrimitiveMesh.createCylinder(engine, 0.12, 0.17, h, 8), solidMat(engine, 0.2, 0.6, 0.25));
    bamboo.entity.transform.setPosition(Math.cos(a) * r, h / 2, Math.sin(a) * r);
  }
  // Đá — 6 tảng đá xám
  for (let i = 0; i < 6; i++) {
    const s = 0.8 + Math.random() * 0.9;
    const stone = addMesh(root, `Stone${i}`,
      PrimitiveMesh.createCuboid(engine, s, s * 0.7, s), solidMat(engine, 0.55, 0.55, 0.58));
    const p = randomArenaPos(14);
    stone.entity.transform.setPosition(p.x, (s * 0.7) / 2, p.z);
    stone.entity.transform.setRotation(0, Math.random() * 90, 0);
  }
}

function walkEntities(entity: Entity, fn: (e: Entity) => void): void {
  fn(entity);
  for (const child of entity.children) walkEntities(child, fn);
}

function sceneHasCamera(scene: Scene): Entity | null {
  let found: Entity | null = null;
  for (const root of scene.rootEntities) {
    walkEntities(root, (e) => {
      if (!found && e.getComponent(Camera)) found = e;
    });
    if (found) break;
  }
  return found;
}

/** Đảm bảo scene (dù procedural hay Editor) luôn có đủ ánh sáng, camera, player, địch. */
function ensureGameplay(engine: Engine, scene: Scene, procedural: boolean): void {
  // Nền trời + sương (chỉ set khi là scene procedural để không phá scene Editor).
  if (procedural) {
    scene.background.mode = BackgroundMode.SolidColor;
    scene.background.solidColor = new Color(0.72, 0.84, 0.92, 1);
    scene.fogMode = FogMode.Linear;
    scene.fogColor = new Color(0.72, 0.84, 0.92, 1);
    scene.fogStart = 25;
    scene.fogEnd = 55;
    buildProceduralWorld(engine, scene);
  }
  // Ánh sáng mặt trời + sáng môi trường cho đỡ tối.
  const sun = scene.createRootEntity("SunLight");
  const light = sun.addComponent(DirectLight);
  light.color = new Color(1, 0.98, 0.9, 1);
  sun.transform.setRotation(-45, -45, 0);
  scene.ambientLight.diffuseSolidColor = new Color(0.55, 0.6, 0.65, 1);
  scene.ambientLight.diffuseIntensity = 0.7;

  // Player: dùng entity "Player" của Editor nếu có, không thì dựng mới.
  let player = findEntityInScene(scene, "Player");
  if (!player) player = buildPlayer(engine, scene.createRootEntity("Actors"));
  else {
    // Editor scene đã có Player: gắn vòng chém nếu chưa có.
    if (!player.findByName("Slash")) {
      const slash = player.createChild("Slash");
      const r = slash.addComponent(MeshRenderer);
      r.mesh = PrimitiveMesh.createCylinder(engine, 2.0, 2.0, 0.06, 32);
      r.setMaterial(solidMat(engine, 1, 0.8, 0.2, true));
      slash.transform.setPosition(0, 1.1, 0);
      slash.isActive = false;
      game.slash = slash;
    } else {
      game.slash = player.findByName("Slash");
    }
  }
  game.player = player;
  player.transform.setPosition(0, 0, 0);

  // Camera: dùng camera của Editor nếu có, không thì tạo camera theo sau.
  let camEntity = sceneHasCamera(scene);
  if (!camEntity) {
    camEntity = scene.createRootEntity("MainCamera");
    const cam = camEntity.addComponent(Camera);
    cam.fieldOfView = 60;
    cam.nearClipPlane = 0.1;
    cam.farClipPlane = 120;
  }
  game.cameraEntity = camEntity;

  // Địch: luôn spawn 3 con nếu scene chưa có Enemy*.
  const hasEnemy = !!findEntityInScene(scene, "Enemy0");
  if (!hasEnemy) {
    for (let i = 0; i < 3; i++) game.enemies.push(spawnEnemy(engine, scene, i));
  }
}

// ===========================================================================
// Vòng lặp game (chạy qua Script của Galacean)
// ===========================================================================
function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

class GameController extends Script {
  override onUpdate(deltaTime: number): void {
    updateGame(Math.min(deltaTime, 0.05));
  }
}

function updateGame(dt: number): void {
  const player = game.player;
  const camEntity = game.cameraEntity;
  if (!player || !camEntity) return;
  game.time += dt;

  // --- Di chuyển: WASD/mũi tên + joystick, theo hướng camera (sau lưng player) ---
  let ix = (input.keys.has("KeyD") || input.keys.has("ArrowRight") ? 1 : 0)
    - (input.keys.has("KeyA") || input.keys.has("ArrowLeft") ? 1 : 0) + input.joyX;
  let iz = (input.keys.has("KeyW") || input.keys.has("ArrowUp") ? 1 : 0)
    - (input.keys.has("KeyS") || input.keys.has("ArrowDown") ? 1 : 0) + input.joyY;
  const len = Math.hypot(ix, iz);
  if (len > 1) { ix /= len; iz /= len; }
  const fx = Math.sin(game.yaw), fz = Math.cos(game.yaw); // hướng mặt player
  const rx = Math.cos(game.yaw), rz = -Math.sin(game.yaw); // hướng phải
  const mx = fx * iz + rx * ix;
  const mz = fz * iz + rz * ix;
  const pos = player.transform.position;
  pos.x += mx * PLAYER_SPEED * dt;
  pos.z += mz * PLAYER_SPEED * dt;
  // Giới hạn trong sân
  const dist = Math.hypot(pos.x, pos.z);
  if (dist > ARENA_RADIUS) { pos.x *= ARENA_RADIUS / dist; pos.z *= ARENA_RADIUS / dist; }
  // Xoay mặt theo hướng di chuyển
  if (Math.hypot(mx, mz) > 0.1) {
    game.yaw = lerpAngle(game.yaw, Math.atan2(mx, mz), Math.min(1, dt * 12));
  }

  // --- Nhảy: vật lý đơn giản ---
  if (input.jumpQueued) {
    input.jumpQueued = false;
    if (game.grounded) { game.velY = 7.5; game.grounded = false; }
  }
  if (!game.grounded) {
    game.velY -= 22 * dt;
    pos.y += game.velY * dt;
    if (pos.y <= 0) { pos.y = 0; game.velY = 0; game.grounded = true; }
  }
  player.transform.position = pos;

  // --- Chém: xoay 360° + vòng chém + trừ máu địch trong tầm ---
  if (input.attackQueued) {
    input.attackQueued = false;
    if (game.time - game.lastAttackAt >= ATTACK_COOLDOWN) {
      game.lastAttackAt = game.time;
      game.spinUntil = game.time + 0.35;
      if (game.slash) game.slash.isActive = true;
      for (const e of game.enemies) {
        if (!e.alive) continue;
        const ep = e.entity.transform.position;
        if (Math.hypot(ep.x - pos.x, ep.z - pos.z) <= ATTACK_RANGE) {
          e.hp -= 1;
          e.mat.baseColor = new Color(1, 1, 1, 1); // nhấp trắng khi trúng
          e.flashUntil = game.time + 0.15;
          if (e.hp <= 0) {
            e.alive = false;
            e.entity.isActive = false;
            e.respawnAt = game.time + 3;
            game.score += 1;
            scoreEl.textContent = String(game.score);
          }
        }
      }
    }
  }
  const spinning = game.time < game.spinUntil;
  if (game.slash) game.slash.isActive = spinning;
  const yawDeg = (game.yaw * 180) / Math.PI + (spinning ? ((game.time - game.lastAttackAt) / 0.35) * 360 : 0);
  player.transform.setRotation(0, yawDeg, 0);

  // --- Địch: lang thang chậm, hồi sinh sau 3s ---
  for (const e of game.enemies) {
    if (!e.alive) {
      if (game.time >= e.respawnAt) {
        const p = randomArenaPos();
        e.entity.transform.setPosition(p.x, 0, p.z);
        e.hp = 2;
        e.alive = true;
        e.entity.isActive = true;
        e.mat.baseColor = e.baseColor;
      }
      continue;
    }
    if (game.time > e.flashUntil && e.flashUntil > 0) {
      e.mat.baseColor = e.baseColor;
      e.flashUntil = -1;
    }
    const ep = e.entity.transform.position;
    const dx = e.target.x - ep.x, dz = e.target.z - ep.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.5 || game.time > e.retargetAt) {
      e.target = randomArenaPos();
      e.retargetAt = game.time + 4;
    } else {
      ep.x += (dx / d) * 0.9 * dt;
      ep.z += (dz / d) * 0.9 * dt;
      e.entity.transform.position = ep;
    }
  }

  // --- Camera theo sau lưng player ---
  const camPos = camEntity.transform.position;
  const wantX = pos.x - fx * 7.5, wantY = 3.8, wantZ = pos.z - fz * 7.5;
  const k = 1 - Math.exp(-8 * dt);
  camPos.x += (wantX - camPos.x) * k;
  camPos.y += (wantY - camPos.y) * k;
  camPos.z += (wantZ - camPos.z) * k;
  camEntity.transform.position = camPos;
  camEntity.transform.lookAt(new Vector3(pos.x, pos.y + 1.6, pos.z));

  // --- FPS + gửi vị trí online (throttle trong OnlineHook) ---
  game.frames += 1;
  if (game.time - game.fpsTimer >= 0.5) {
    fpsEl.textContent = String(Math.round(game.frames / (game.time - game.fpsTimer)));
    game.frames = 0;
    game.fpsTimer = game.time;
  }
  game.online?.sendMove(pos.x, pos.z, game.yaw, game.time);
}

// ===========================================================================
// Khởi động
// ===========================================================================
async function boot(): Promise<void> {
  // Galacean loader tự reject thêm 1 promise nội bộ khi nạp scene lỗi, dù code
  // mình đã catch và hiện lỗi ra HUD. Chặn đúng rejection đó để nó không hiện
  // thành pageerror; các lỗi khác vẫn báo bình thường.
  window.addEventListener("unhandledrejection", (e) => {
    const msg = e.reason instanceof Error ? e.reason.message : String(e.reason);
    if (msg.includes("Request failed from:")) e.preventDefault();
  });
  bindInput();
  const params = new URLSearchParams(location.search);
  let engine: WebGLEngine;
  try {
    engine = await WebGLEngine.create({ canvas: "game-canvas" });
  } catch (e) {
    loadingEl.style.display = "none";
    showError(`Không khởi tạo được WebGL: ${e instanceof Error ? e.message : String(e)}. Thử trình duyệt khác (Chrome/Firefox mới).`);
    return;
  }
  engine.canvas.resizeByClientSize();
  window.addEventListener("resize", () => engine.canvas.resizeByClientSize());
  game.engine = engine;

  let scene = engine.sceneManager.activeScene;
  let procedural = true;
  const sceneUrl = params.get("scene");
  if (sceneUrl) {
    try {
      scene = await loadEditorScene(engine, sceneUrl);
      procedural = false;
      setStatus("● Offline — chơi đơn (scene Editor)", false);
    } catch (e) {
      showError(`Không nạp được scene Editor (${sceneUrl}): ${e instanceof Error ? e.message : String(e)} — dùng scene mặc định.`);
    }
  }
  game.scene = scene;
  ensureGameplay(engine, scene, procedural);

  // Móc online: ?ws=wss://... — không có thì chơi offline, không chặn game.
  const wsUrl = params.get("ws");
  if (wsUrl) {
    const hook = new OnlineHook(engine, scene);
    game.online = hook;
    setStatus("● Đang nối online…", false);
    hook.connect(wsUrl);
  } else {
    setStatus("● Offline — chơi đơn", false);
  }

  // Gắn vòng lặp game vào entity gốc qua Script của Galacean.
  scene.createRootEntity("GameController").addComponent(GameController);
  engine.run();
  loadingEl.style.display = "none";

  // Hook cho kiểm thử headless (không ảnh hưởng gameplay).
  (window as unknown as { __game: unknown }).__game = { game, input };
}

boot().catch((e) => {
  loadingEl.style.display = "none";
  showError(`Lỗi khởi động: ${e instanceof Error ? e.message : String(e)}`);
});
