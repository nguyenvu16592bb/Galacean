/**
 * main.ts — Ông Chủ Chợ Lớn (cảm hứng Hàng Rong Zing Me): boot, vòng lặp game, gameplay
 * kinh doanh + sự kiện đời thường + xã hội + online. Module hóa theo GDD:
 * core/ (state, events, audio, i18n, storage), data/ (catalog, config),
 * world/ (scene, character), business/ (customers), social/ (battle),
 * net/ (online), ui/ (ui).
 */
import { Camera, Color, Ray, Script, Vector2, Vector3, WebGLEngine } from "@galacean/engine";
import { GOODS, GOOD_BY_ID, goodIconHtml } from "./data/catalog.js";
import { ACHIEVEMENTS, AREAS, BALANCE, DAILY_QUESTS, DECORS, DISTRICTS, FASHION, FIGHTERS, NEIGHBORS, STALL_TIERS, } from "./data/config.js";
import { Store, fmt } from "./core/state.js";
import { audio, haptic } from "./core/audio.js";
import { i18n } from "./core/i18n.js";
import { idbGet, idbSet } from "./core/storage.js";
import { buildArea, instantiateStreetMap, loadStreetMapModel, renderShelf, setupSkyAndLight, streetMapReady, updateEnvironment } from "./world/scene.js";
import { applyFashion, ball, box, cone, cyl, setAnim, setChibiDetail, updateAnim } from "./world/character.js";
import { CUSTOMER_PROFILES, buyChance, paymentFor, rollCustomerKind } from "./business/customers.js";
import { OAN_LABEL, oanTuTi, simulateBattle } from "./social/battle.js";
import { OnlineClient } from "./net/online.js";
import { UI, esc } from "./ui/ui.js";
import { ACTOR_RADIUS, buildColliders, collides, moveWithCollision, nearestFreePoint, steerTarget, } from "./world/collision.js";
import { MAX_LEVEL, TITLES, equippedTitle, titleById, titleForLevel, titleTier } from "./data/titles.js";
import { LEVEL_TABLE } from "./data/levels.js";
import { buildAura } from "./world/aura.js";
import { CHARACTER_MODELS, NpcModelBag, decodeOutfit, encodeOutfit, encodeVehicleCode, decodeVehicleCode, outfitFromLegacyChar, sanitizeOutfit, } from "./world/model-catalog.js";
import { DriveController, TrafficSystem, buildCharacterModel, buildVehicleModel, } from "./world/model-builder.js";
import { GlbBigBike, GlbCharacter } from "./world/glb-models.js";
import { StreetFightHud, separateStreetNpcs, streetNpcLabelHtml, streetNpcLod } from "./world/street-fight.js";
import { QinggongController, applyQinggongPose, createQinggongButtons, qgColliderBlocksAtY, qgPose, qgSampleRemote, qgShophouseRoofs, qgStallRoofs, qgStreetWalls, } from "./world/qinggong.js";
import { DamageNumbers, VfxSyncGate, VfxSystem, vfxComboKind, vfxParseWire } from "./world/vfx.js";
import { BlenderVfxLayer, VFX_KIND_TO_BLENDER } from "./world/vfx-blender.js";
import { GUILD_LABEL_CSS, buildGuildFlag, buildNameplateHtml, flagDetailFor, guildFlagChipHtml, guildFlagKey, labelLodFor, nameplateKey, sanitizeGuildSummary, } from "./world/guild-flag.js";
import { PET_BY_ID, PET_OUTFITS, evoName } from "./world/pet-catalog.js";
import { buildPetFromCode } from "./world/pet-builder.js";
import { buildStreetProps } from "./world/street-props.js";
import { VEHICLE_BY_ID } from "./world/model-catalog.js";
const $ = (id) => document.getElementById(id);
const SLOT_XS = [-20, -12, -4, 4, 12, 20];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const store = new Store();
const online = new OnlineClient();
let ui;
class Game {
    constructor() {
        this.world = null;
        this.area = "street";
        this.playerPos = { x: 0, z: 1.2 };
        this.playerYaw = 0;
        this.playerSpeed = 0;
        this.cart = null;
        this.keys = new Set();
        this.joy = { x: 0, y: 0, active: false };
        this.camDist = 15.5;
        this.camX = 0;
        this.time = 0;
        this.dayT = 0; // 0..1 trong ngày
        this.started = false;
        this.creating = false;
        this.customers = [];
        this.npcs = [];
        this.remotes = new Map();
        this.policeX = -26;
        this.policeDir = 1;
        this.spawnTimer = 2;
        this.eventTimer = 45;
        this.raoCooldown = 0;
        this.combo = 0;
        this.comboTimer = 0;
        this.trafficInvuln = 0; // bất tử sau xe đâm (giây)
        this.stunT = 0; // choáng sau xe đâm: khóa di chuyển
        this.hornCd = 0;
        this.camZShift = 0;
        this.serving = null;
        this.baoKeUntil = 0;
        this.fpsFrames = 0;
        this.fpsTimer = 0;
        this.quality = 2; // 2 cao, 1 vừa, 0 thấp (quality scaler theo FPS)
        this.guildWelfare = 0;
        this.couplePartner = "";
        this.chatLog = [];
        this.chatOpen = false;
        this.chatUnread = 0;
        this.chatPreviewTimer = 0;
        this.testHooks = {};
        this.colliders = [];
        this.mapModelLoaded = false; // map GLB khu phố đã nạp (false = fallback procedural)
        this.mapModelFailed = false;
        this.moveTarget = null;
        this.moveTargetT = 0;
        this.pendingInteract = null;
        this.destMarker = null;
        this.destMarkerT = 0;
        this.playerLabel = null;
        this.playerAura = null;
        this.playerAuraKey = "";
        this.auraPreviewUntil = 0;
        this.auraPreviewTitleId = "";
        this.bubbleAnchors = new Map();
        this.saveCorePromise = null;
        this.ixMod = null;
        this.ixApi = null;
        this.ixPromise = null;
        this.lastPosSavedAt = 0;
        // --- Tối ưu lag đông người ---
        this.frame = 0;
        this.pixelRatio = 1;
        this.qualityUpStreak = 0;
        this.camLookTmp = new Vector3();
        this.daylightHourApplied = -99;
        this.hudCache = new Map();
        this.playerLabelKey = "";
        this.dynCache = [];
        this.dynByParts = new Map();
        this.dynCacheFrame = -1;
        this.labelEls = [];
        this.labelElsCount = -1;
        this.sepActors = [];
        this.lodCounts = { near: 0, far: 0, hidden: 0 };
        // --- Mở rộng model nhân vật/xe/nhà ---
        this.playerModel = null;
        this.glbPlayer = null;
        this.glbPlayerLoading = false;
        this.npcBag = new NpcModelBag("index-npc");
        this.customerBag = new NpcModelBag("index-customer");
        this.traffic = null;
        this.drive = null;
        this.driveVehicle = null;
        this.driveReportedDist = 0;
        this.driveBusy = false; // chống chạm đúp LÊN XE khi đang hỏi gara/mua xe
        this.driveCrashCd = 0;
        this.glbBike = null;
        // --- Kinh công + VFX + đường phố + hòm đồ + bang hội (tích hợp Pro) ---
        this.qg = new QinggongController(1);
        this.qgButtons = null;
        this.qgFlyHeld = false;
        this.qgEvents = [];
        this.qgEnvCache = null;
        this.qgEnvArea = "";
        this.vfx = null;
        this.blenderVfx = null;
        this.dmgNums = null;
        this.vfxGate = new VfxSyncGate();
        this.streetHud = null;
        this.streetNpcs = new Map();
        this.streetFight = null;
        this.streetRefreshAt = 0;
        this.streetArea = "";
        this.invApi = null;
        this.invPromise = null;
        this.guildApi = null;
        this.guildPromise = null;
        this.streetProps = null;
        this.myPet = null;
        this.myPetCode = "";
        this.myPetLabel = null;
        this.myPetPos = { x: 0, z: 0 };
        this.myPetYaw = 0;
        this.petBonuses = {};
        this.petCatalogCache = null;
        this.myGuild = null;
        this.myFlag = null;
        this.myFlagKey = "";
        this.guildByName = new Map();
        // ---------------- Sự kiện đời thường ----------------
        this.fining = false;
        this.tmpPoint = new Vector3();
        this.tmpScreen = new Vector3();
        this.labelPosCache = new Map();
    }
    /** Outfit hiện tại từ save (save cũ suy từ giới tính appearance). */
    outfit() {
        return store.s.outfit ? sanitizeOutfit(store.s.outfit)
            : outfitFromLegacyChar(store.s.appearance.gender === "nam" ? 1 : 0);
    }
    /** Nạp module auto-save, gắn store/online thật của trang chính. */
    saveCore() {
        if (!this.saveCorePromise) {
            const spec = "../mapgame/save-core.js";
            this.saveCorePromise = import(/* @vite-ignore */ spec)
                .then((m) => {
                m.initSaveCore({
                    store, online, fmt,
                    toast: (t, ms) => ui?.toast(t, ms),
                    refresh: () => { this.refreshHud(); this.refreshPlayerTitle(true); },
                });
                return m;
            });
        }
        return this.saveCorePromise;
    }
    saveSoon(note = "") {
        void this.saveCore().then((m) => m.saveSoon(note)).catch(() => { });
    }
    /** Nạp Player Interaction Pro (bảng click nhân vật, giao dịch, popup lời mời). */
    interact() {
        if (!this.ixPromise) {
            const spec = "../mapgame/interact-core.js";
            this.ixPromise = import(/* @vite-ignore */ spec)
                .then((m) => {
                this.ixMod = m;
                this.ixApi = m.initInteract({
                    online, store, fmt, goods: GOOD_BY_ID,
                    pageHref: (page) => {
                        const ws = new URLSearchParams(location.search).get("ws");
                        const [path, hash] = page.split("#");
                        const base = path.startsWith("../") ? path.slice(3) : `mapgame/${path}`;
                        return base + (ws ? `${base.includes("?") ? "&" : "?"}ws=${encodeURIComponent(ws)}` : "")
                            + (hash ? `#${hash}` : "");
                    },
                    area: () => this.area,
                    titleLabel: (prof) => {
                        const t = titleById(String(prof.title ?? ""))
                            ?? (Number(prof.level) > 0 ? titleForLevel(Number(prof.level)) : null);
                        return t ? `${t.icon} ${t.name}` : "";
                    },
                    myStats: () => ({
                        damage: store.damage, defense: store.defense, health: store.healthMax,
                        beauty: store.beauty, intelligence: store.intelligence,
                    }),
                    onDm: (name) => {
                        ui.chatChannel = "dm";
                        ui.chatTarget = name;
                        this.setChatOpen(true);
                        this.renderChatChannels();
                    },
                    onEmote: (from, _kind, label) => {
                        const remote = [...this.remotes.entries()]
                            .find(([, r]) => r.label.textContent?.includes(from));
                        if (remote) {
                            this.showBubbleAt(remote[1].tx, 2.1, remote[1].tz, label, 2800, this.actorAnchor(remote[1].parts, 2.1), "emote");
                        }
                    },
                    onSyncAccount: async () => { await this.syncAccountFromServer(); },
                });
                return this.ixApi;
            })
                .catch(() => null);
        }
        return this.ixPromise;
    }
    // ---------------- Tích hợp Pro: kinh công/VFX/đường phố/hòm đồ/bang ----------------
    vfxSettings() {
        return {
            enabled: store.s.vfxOn !== false,
            level: clamp(store.s.vfxLevel ?? 2, 0, 2),
            others: clamp(store.s.vfxOthers ?? 2, 0, 2),
        };
    }
    /** Bắn VFX tại chỗ + đồng bộ effect lớn cho người cùng khu (gate throttle). */
    spawnVfx(kind, x, y, z, opts = {}) {
        this.vfx?.spawn(kind, x, y, z, { power: opts.power ?? 1, yaw: opts.yaw ?? this.playerYaw });
        this.playBlenderVfx(kind, x, y, z, opts.power ?? 1);
        if (opts.sync && online.connected) {
            const wire = this.vfxGate.trySend(kind, x, y, z, opts.yaw ?? this.playerYaw, opts.power ?? 1, this.time);
            if (wire)
                online.sendVfx(wire.kind, wire.x, wire.y, wire.z, wire.yaw, wire.power);
        }
    }
    /** Sprite VFX Blender đi kèm effect hạt (chiếu thế giới -> màn hình). */
    playBlenderVfx(kind, x, y, z, power = 1) {
        const id = VFX_KIND_TO_BLENDER[kind];
        if (!id || !this.blenderVfx || !this.camera)
            return;
        this.blenderVfx.enabled = this.vfxSettings().enabled;
        const canvas = $("game-canvas");
        const rect = canvas.getBoundingClientRect();
        const scale = canvas.width > 0 && canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
        const out = new Vector3();
        this.camera.worldToScreenPoint(new Vector3(x, y, z), out);
        const px = rect.left + out.x / scale, py = rect.top + out.y / scale;
        if (px < -80 || py < -80 || px > innerWidth + 80 || py > innerHeight + 80)
            return;
        this.blenderVfx.play(id, px, py, power);
    }
    /** Khởi tạo hệ Pro sau khi engine/scene sẵn sàng (boot). */
    initPro() {
        if (!document.getElementById("gd-label-css")) {
            const style = document.createElement("style");
            style.id = "gd-label-css";
            style.textContent = GUILD_LABEL_CSS;
            document.head.appendChild(style);
        }
        const scene = this.engine.sceneManager.activeScene;
        this.vfx = new VfxSystem(this.engine, scene.createRootEntity("VfxParent"), this.vfxSettings());
        this.vfx.setQuality(this.quality, online.players.size);
        this.blenderVfx = new BlenderVfxLayer();
        this.blenderVfx.setBudget(this.quality, online.players.size);
        this.dmgNums = new DamageNumbers($("bubbles"));
        this.qg.setLevel(store.s.level);
        this.qg.reset(this.playerPos.x, this.playerPos.z);
        const hudRoot = document.createElement("div");
        hudRoot.id = "street-hud";
        document.body.appendChild(hudRoot);
        this.streetHud = new StreetFightHud(hudRoot, (action, payload) => {
            void this.streetSend(action, payload);
        });
        this.streetHud.setLevel(store.s.level);
        this.qgButtons = createQinggongButtons(document.body, store.s.level, {
            onJump: () => this.qgJump(),
            onDash: () => this.qgDash(),
            onFlyHeld: (held) => { this.qgFlyHeld = held; },
        });
        this.qgButtons.root.style.display = "none";
        online.onVfx = (msg) => {
            const wire = vfxParseWire({ kind: msg.kind, x: msg.x, y: msg.y, z: msg.z,
                yaw: msg.yaw, power: msg.power });
            if (!wire || !this.vfx)
                return;
            const dist = Math.hypot(wire.x - this.playerPos.x, wire.z - this.playerPos.z);
            this.vfx.spawn(wire.kindName, wire.x, wire.y, wire.z, { power: Math.max(1, wire.power), yaw: wire.yaw, remote: true, dist });
            if (dist < 26)
                this.playBlenderVfx(wire.kindName, wire.x, wire.y, wire.z, Math.max(1, wire.power));
        };
        // Nạp sẵn hòm đồ + bang hội để push (invPresence/gdPresence/chat) xử lý ngay.
        void this.inventory();
        void this.guild();
        this.testHooks.pro = {
            qg: () => ({ mode: this.qg.mode, y: this.qg.y, stamina: Math.round(this.qg.stamina) }),
            streetNpcs: () => this.streetNpcs.size,
            streetFight: () => this.streetFight,
            vfx: () => this.vfx?.stats,
            blenderVfx: () => ({ ready: this.blenderVfx?.isReady ?? false, active: this.blenderVfx?.activeCount ?? 0, ...(this.blenderVfx?.stats ?? {}) }),
            guild: () => this.myGuild?.name ?? "",
        };
    }
    /** Môi trường kinh công theo khu (mái nhà/mái sạp/tường/cấm bay). */
    qgEnv() {
        if (this.qgEnvCache && this.qgEnvArea === this.area) {
            this.qgEnvCache.noFly = this.area === "cafe" || !!this.drive?.state.mounted;
            return this.qgEnvCache;
        }
        const stallTierOf = (i) => (i === store.s.stallSlot ? store.s.stallTier : 2);
        const env = {
            surfaces: this.area === "street"
                ? [...qgShophouseRoofs(), ...qgStallRoofs(SLOT_XS, stallTierOf)]
                : qgStallRoofs(SLOT_XS, stallTierOf),
            walls: this.area === "street" ? qgStreetWalls() : [],
            noFly: this.area === "cafe",
            bounds: { minX: -29, maxX: 29, minZ: -8.5, maxZ: 10.5 },
            collideXZ: (x, z, y) => {
                const cols = this.colliders.filter((c) => qgColliderBlocksAtY(c.label ?? "", y));
                const next = moveWithCollision({ x: this.playerPos.x, z: this.playerPos.z }, x - this.playerPos.x, z - this.playerPos.z, ACTOR_RADIUS, cols);
                return { x: next.x, z: next.z, hit: Math.hypot(next.x - x, next.z - z) > 0.01 };
            },
        };
        this.qgEnvCache = env;
        this.qgEnvArea = this.area;
        return env;
    }
    qgJump() {
        if (!this.started || this.drive?.state.mounted)
            return;
        this.qgEvents.length = 0;
        this.qg.tryJump(this.qgEnv(), this.qgEvents);
        this.handleQgEvents();
    }
    qgDash() {
        if (!this.started || this.drive?.state.mounted)
            return;
        const input = this.inputVector();
        this.qgEvents.length = 0;
        this.qg.tryDash(input.x, input.z, this.playerYaw, this.qgEnv(), this.qgEvents);
        this.handleQgEvents();
    }
    handleQgEvents() {
        for (const ev of this.qgEvents) {
            const x = this.playerPos.x, z = this.playerPos.z, y = this.qg.y;
            switch (ev.type) {
                case "double":
                case "triple":
                    this.spawnVfx("double-jump", x, y + 0.2, z, { sync: true });
                    break;
                case "dash":
                    this.spawnVfx("dash-trail", x, y + 0.7, z);
                    break;
                case "land":
                    if ((ev.impact ?? 0) > 3)
                        this.spawnVfx("land-dust", x, 0.15, z);
                    break;
                case "water":
                    this.spawnVfx("water-splash", x, 0.2, z);
                    break;
                case "denied":
                    if (ev.reason === "locked") {
                        ui.toast(`🔒 Kinh công này mở ở cấp ${ev.needLevel ?? "?"} (bạn cấp ${store.s.level})`, 2600);
                    }
                    else if (ev.reason === "no-fly-zone") {
                        ui.toast("🚫 Khu này cấm bay/lướt gió", 2200);
                    }
                    else if (ev.reason === "no-stamina") {
                        ui.toast("😮‍💨 Hết thể lực kinh công — chạm đất để hồi", 2200);
                    }
                    break;
                default:
                    break;
            }
        }
        this.qgEvents.length = 0;
    }
    /** Nạp hòm đồ/trang bị/thông tin (mapgame/inventory-core.js). */
    inventory() {
        if (!this.invPromise) {
            const spec = "../mapgame/inventory-core.js";
            this.invPromise = import(/* @vite-ignore */ spec)
                .then((m) => {
                this.invApi = m.createInventoryUI({
                    online, fmt, base: "",
                    toast: (t) => ui?.toast(t),
                    onSyncAccount: () => { void this.syncAccountFromServer(); },
                    onPresence: () => { },
                    onTradeStart: (target) => {
                        void this.interact().then((api) => api?.openPlayer(target));
                    },
                });
                return this.invApi;
            })
                .catch(() => null);
        }
        return this.invPromise;
    }
    /** Nạp bang hội (mapgame/guild-core.js). */
    guild() {
        if (!this.guildPromise) {
            const spec = "../mapgame/guild-core.js";
            this.guildPromise = import(/* @vite-ignore */ spec)
                .then((m) => {
                this.guildApi = m.createGuildUI({
                    online, fmt,
                    toast: (t) => ui?.toast(t),
                    myName: () => store.s.name,
                    onSyncAccount: () => { void this.syncAccountFromServer(); this.refreshMyGuild(); },
                    onPresence: (name, summary) => {
                        const sum = sanitizeGuildSummary(summary);
                        if (sum)
                            this.guildByName.set(name, sum);
                        else
                            this.guildByName.delete(name);
                        if (name === store.s.name) {
                            this.myGuild = sum;
                            this.refreshMyGuild();
                        }
                        for (const actor of this.remotes.values())
                            actor.labelKey = "";
                    },
                });
                return this.guildApi;
            })
                .catch(() => null);
        }
        return this.guildPromise;
    }
    /** Cập nhật cờ sau lưng + nhãn của mình theo guildSummary hiện tại. */
    refreshMyGuild() {
        const key = guildFlagKey(this.myGuild);
        if (key !== this.myFlagKey && this.player) {
            this.myFlagKey = key;
            if (this.myFlag) {
                this.myFlag.destroy();
                this.myFlag = null;
            }
            if (this.myGuild) {
                this.myFlag = buildGuildFlag(this.engine, this.player.root, this.myGuild, "back", 0);
            }
        }
        this.playerLabelKey = "";
        this.refreshPlayerTitle();
    }
    /** Gửi action đường phố st* + áp kết quả (HUD/VFX/số sát thương/thưởng). */
    async streetSend(action, payload) {
        if (!online.connected) {
            ui.toast("🥊 Đánh nhau đường phố cần online (server quyết kết quả)", 3200);
            return;
        }
        const body = { ...payload };
        if (typeof body.move === "string" && !body.payload) {
            // stHit/stGuard: move ở cấp ngoài, phần còn lại trong payload.
        }
        const res = await online.social(action, body);
        if (!res) {
            ui.toast("⚠️ Server không trả lời, thử lại nhé", 2600);
            return;
        }
        if (res.ok === false) {
            const reason = String(res.reason ?? "");
            const labels = {
                safe_zone: "🕊️ Khu an toàn — cấm đánh nhau ở đây",
                injured: "🤕 Đang bị thương, chữa trị trước đã (stHeal 20.000đ)",
                already_fighting: "🥊 Đang trong trận rồi",
                wrong_zone: "📍 Đối thủ không ở khu này",
                npc_not_found: "❓ Không thấy đối thủ đó",
                cooldown: "⏳ Chiêu chưa hồi",
                stamina: "😮‍💨 Hết thể lực",
                level_required: "🔒 Cấp chưa đủ mở chiêu này",
                no_fight: "🥊 Chưa vào trận",
                rate_limit: "⏳ Ra đòn quá nhanh",
            };
            ui.toast(labels[reason] ?? `Không được: ${reason}`, 3000);
            return;
        }
        const events = res.events ?? [];
        this.streetHud?.logEvents(events);
        for (const ev of events) {
            const dmg = Number(ev.dmg ?? 0);
            if (dmg <= 0)
                continue;
            const mine = ev.by === "you";
            const tx = mine ? this.playerPos.x + Math.sin(this.playerYaw) * 1.1 : this.playerPos.x;
            const tz = mine ? this.playerPos.z + Math.cos(this.playerYaw) * 1.1 : this.playerPos.z;
            this.spawnVfx(ev.crit ? "crit" : mine ? "hit" : "pvp-hit", tx, 1.1, tz, { sync: Boolean(ev.crit) });
            this.dmgNums?.spawn(tx, 1.9, tz, dmg, { crit: Boolean(ev.crit) });
            if (ev.ko)
                this.spawnVfx("ko", tx, 1.0, tz, { sync: true, power: 2 });
        }
        const fight = res.fight ?? null;
        const result = String(res.result ?? "");
        if (result) {
            this.streetFight = null;
            this.streetHud?.setFight(null);
            const reward = Number(res.reward ?? 0);
            const xp = Number(res.xp ?? 0);
            if (result === "win") {
                ui.toast(`🏆 Thắng trận đường phố! +${fmt(reward)}${xp ? ` +${xp} EXP` : ""}` +
                    `${res.rank ? ` · Combo hạng ${String(res.rank)}` : ""}`, 5200);
                audio.happy();
                this.confetti();
                const comboKind = vfxComboKind(String(res.rank ?? ""));
                if (comboKind) {
                    this.spawnVfx(comboKind, this.playerPos.x, 1.2, this.playerPos.z, { sync: true, power: 2 });
                }
                this.spawnVfx("money-fly", this.playerPos.x, 1.4, this.playerPos.z, { sync: true });
            }
            else if (result === "lose") {
                ui.toast(`😵 Thua trận — bị cướp ${fmt(Number(res.robbed ?? 0))}, bị thương 10 phút`, 5200);
                audio.hit();
            }
            else if (result === "police") {
                ui.toast(`🚔 Công an can thiệp! Phạt ${fmt(Number(res.fine ?? 0))}`, 5200);
            }
            else if (result === "flee") {
                ui.toast(`🏃 Bỏ chạy — mất ${fmt(Number(res.robbed ?? 0))}`, 4200);
            }
            void this.syncAccountFromServer();
            this.streetRefreshAt = 0;
        }
        else if (fight) {
            this.streetFight = fight;
            this.streetHud?.setLevel(store.s.level);
            this.streetHud?.setFight(fight);
        }
    }
    /** Tải roster NPC đường phố của khu hiện tại, dựng model thật trên phố. */
    async refreshStreetNpcs() {
        const fightArea = this.area === "street" || this.area === "fashion" || this.area === "buidoi";
        if (!online.connected || !fightArea) {
            this.clearStreetNpcs();
            this.streetArea = "";
            return;
        }
        const res = await online.social("stNpcList", { payload: {} });
        const npcs = res?.npcs ?? [];
        if (!res?.ok || npcs.length === 0)
            return;
        this.streetArea = this.area;
        const scene = this.engine.sceneManager.activeScene;
        const seen = new Set();
        npcs.forEach((raw, i) => {
            const stats = raw.stats ?? {};
            const view = {
                id: String(raw.id), name: String(raw.name), level: Number(raw.level ?? 1),
                gang: String(raw.gang ?? ""), archetype: String(raw.archetype ?? ""),
                boss: Boolean(raw.boss), modelId: String(raw.modelId ?? "nam-tai-xe"),
                shirt: Number(raw.shirt ?? -1), hat: String(raw.hat ?? ""),
                weapon: String(raw.weapon ?? ""), weaponName: String(raw.weaponName ?? ""),
                hp: Number(stats.hp ?? 100), maxHp: Number(stats.hp ?? 100), alive: true,
            };
            seen.add(view.id);
            let actor = this.streetNpcs.get(view.id);
            if (!actor) {
                const outfit = {
                    modelId: view.modelId, shirt: view.shirt, hair: -1,
                    hat: (view.hat || ""),
                };
                const parts = buildCharacterModel(this.engine, scene.createRootEntity(`StreetNpc-${view.id}`), outfit).parts;
                const homeX = -24 + i * 6.2;
                const homeZ = i % 2 === 0 ? 3.4 : -2.6;
                parts.root.transform.setPosition(homeX, 0, homeZ);
                const label = this.makeLabel(view.name);
                actor = { view, parts, label, labelKey: "", homeX, homeZ,
                    wanderT: rand(2, 6), targetX: homeX };
                this.streetNpcs.set(view.id, actor);
            }
            else {
                actor.view = view;
            }
        });
        for (const [id, actor] of this.streetNpcs) {
            if (!seen.has(id)) {
                actor.parts.root.destroy();
                actor.label.remove();
                this.streetNpcs.delete(id);
            }
        }
        // Tách NPC chồng nhau ngay từ đầu (separation).
        const actors = [...this.streetNpcs.values()];
        const pos = separateStreetNpcs(actors.map((a) => {
            const p = a.parts.root.transform.position;
            return { x: p.x, z: p.z };
        }), 0.95);
        actors.forEach((a, i) => {
            a.parts.root.transform.setPosition(pos[i].x, 0, pos[i].z);
            a.homeX = pos[i].x;
            a.homeZ = pos[i].z;
        });
    }
    clearStreetNpcs() {
        for (const actor of this.streetNpcs.values()) {
            actor.parts.root.destroy();
            actor.label.remove();
        }
        this.streetNpcs.clear();
    }
    /** Cập nhật NPC đường phố: lang thang, LOD, nhãn máu, tách nhau. */
    updateStreetNpcs(dt) {
        if (this.streetNpcs.size === 0)
            return;
        const crowd = online.players.size + this.streetNpcs.size;
        for (const actor of this.streetNpcs.values()) {
            const p = actor.parts.root.transform.position;
            const distP = Math.hypot(p.x - this.playerPos.x, p.z - this.playerPos.z);
            const lod = streetNpcLod(distP, crowd);
            const visible = lod !== "hidden" && Math.abs(p.x - this.camX) < this.viewHalfWidth() + 3;
            actor.parts.root.isActive = visible;
            actor.label.style.display = visible && lod !== "label" ? "block" : "none";
            if (!visible)
                continue;
            let speed = 0;
            actor.wanderT -= dt;
            if (actor.wanderT <= 0) {
                actor.wanderT = rand(3, 8);
                actor.targetX = clamp(actor.homeX + rand(-2.4, 2.4), -28, 28);
            }
            const dx = actor.targetX - p.x;
            if (Math.abs(dx) > 0.2 && !this.streetFight) {
                speed = 1.0;
                this.actorMove(actor.parts, Math.sign(dx) * speed * dt, 0);
                actor.parts.root.transform.setRotation(0, dx > 0 ? 90 : -90, 0);
            }
            else {
                // Quay mặt về phía người chơi khi ở gần (sẵn sàng đánh).
                const yaw = Math.atan2(this.playerPos.x - p.x, this.playerPos.z - p.z);
                actor.parts.root.transform.setRotation(0, (yaw * 180) / Math.PI, 0);
            }
            if (lod === "full" || this.frame % 2 === 0) {
                updateAnim(actor.parts, lod === "full" ? dt : dt * 2, this.time, speed);
            }
            setChibiDetail(actor.parts, lod === "full");
            const labelKey = `${actor.view.name}|${actor.view.level}|${Math.round(actor.view.hp)}`;
            if (labelKey !== actor.labelKey) {
                actor.labelKey = labelKey;
                actor.label.innerHTML = streetNpcLabelHtml(actor.view);
            }
            const np = actor.parts.root.transform.position;
            actor.label.dataset.wx = String(np.x);
            actor.label.dataset.wy = "2.05";
            actor.label.dataset.wz = String(np.z);
        }
    }
    /** Độ phân giải render theo quality: cao 1.75, vừa 1.4, thấp 1.1 (× CSS px). */
    applyPixelRatio() {
        const cap = this.quality >= 2 ? 1.75 : this.quality === 1 ? 1.4 : 1.1;
        this.pixelRatio = Math.min(window.devicePixelRatio || 1, cap);
        this.engine.canvas.resizeByClientSize(this.pixelRatio);
    }
    /** Áp quality: bóng đổ + độ phân giải + chi tiết hào quang (không dựng lại). */
    applyQuality() {
        const scene = this.engine.sceneManager.activeScene;
        scene.castShadows = this.quality >= 2;
        this.applyPixelRatio();
        this.playerAura?.setDetail(Math.min(this.quality, this.area === "cafe" ? 1 : 2));
        for (const n of this.npcs)
            n.aura?.setDetail(Math.min(1, this.quality));
        this.vfx?.setQuality(this.quality, online.players.size);
        this.testHooks.quality = this.quality;
        this.testHooks.pixelRatio = this.pixelRatio;
    }
    /** Nửa bề rộng khung hình tại mặt phố (m) theo FOV/aspect/camera hiện tại. */
    viewHalfWidth() {
        const canvas = $("game-canvas");
        const aspect = canvas.clientHeight > 0 ? canvas.clientWidth / canvas.clientHeight : 0.5;
        const depth = Math.max(6, this.camDist + this.camZShift - 1);
        return Math.tan((this.camera.fieldOfView * Math.PI) / 360) * aspect * depth;
    }
    goalRevenue() {
        return Math.round((250000 + (store.s.day - 1) * 120000) * store.district().customerMul);
    }
    hour() {
        // Online: giờ chuẩn server (performance.now nội suy, tab nền rAF treo
        // vẫn đúng); offline: dayT local.
        const t = (online.connected ? online.gameDayTNow(BALANCE.dayLengthSec) : null) ?? this.dayT;
        return BALANCE.dayStartHour + t * (BALANCE.dayEndHour - BALANCE.dayStartHour);
    }
    weatherLabel() {
        return store.s.weather === "mua" ? "🌧️ Mưa" : store.s.weather === "nang-gat" ? "☀️ Nắng gắt" : "🌤️ Nắng đẹp";
    }
    // ---------------- Boot ----------------
    async boot() {
        const loadStart = performance.now();
        let cancelled = false;
        const mapAbort = new AbortController();
        $("load-cancel").addEventListener("click", () => {
            cancelled = true;
            mapAbort.abort();
            $("loading").innerHTML = "<h1>Đã hủy tải</h1><p>Tải lại trang để chơi nhé!</p>";
        });
        const step = (pct, label) => {
            $("load-bar").style.width = `${pct}%`;
            $("load-pct").textContent = `${pct}%`;
            $("load-step").textContent = label;
            $("load-elapsed").textContent = `${((performance.now() - loadStart) / 1000).toFixed(1)}s`;
        };
        step(10, "Khởi tạo WebGL…");
        this.engine = await WebGLEngine.create({ canvas: "game-canvas" });
        // Trần độ phân giải render: điện thoại DPR 2.5-3 vẽ 3-4 lần số pixel
        // của màn 390px mà mắt khó thấy khác biệt — nguyên nhân lag fill-rate
        // lớn nhất. Quality scaler hạ tiếp khi FPS thấp, khôi phục khi ổn.
        this.applyPixelRatio();
        window.addEventListener("resize", () => this.applyPixelRatio());
        if (cancelled)
            return;
        step(35, "Tải map phố 3D…");
        const mapTimeout = window.setTimeout(() => mapAbort.abort(), 25000);
        try {
            await loadStreetMapModel(this.engine, (pct, label) => step(35 + Math.round(pct * 0.23), label), mapAbort.signal);
            this.mapModelLoaded = streetMapReady();
        }
        catch {
            if (cancelled)
                return;
            this.mapModelLoaded = false;
            this.mapModelFailed = true; // fallback map procedural cũ + toast sau khi vào game
        }
        finally {
            window.clearTimeout(mapTimeout);
        }
        if (cancelled)
            return;
        step(58, "Dựng phố hàng rong…");
        const scene = this.engine.sceneManager.activeScene;
        const lights = setupSkyAndLight(this.engine, scene);
        this.cameraEntity = scene.createRootEntity("MainCamera");
        this.camera = this.cameraEntity.addComponent(Camera);
        this.camera.fieldOfView = 40;
        this.camera.nearClipPlane = 0.1;
        this.camera.farClipPlane = 160;
        this.buildWorld();
        if (this.world) {
            this.world.sun = lights.sun;
            this.world.sunEntity = lights.sunEntity;
            this.world.skyMat = lights.skyMat;
        }
        step(60, "Gọi hàng xóm ra phố…");
        this.buildPlayer();
        this.buildPolice();
        step(80, "Chuẩn bị gian hàng…");
        this.wireUi();
        this.wireInput();
        online.installLifecycleHooks();
        this.wireOnline();
        void this.interact(); // nạp sẵn: popup lời mời + bảng click nhân vật
        this.initPro(); // kinh công + VFX + HUD đường phố + hòm đồ + bang hội
        this.refreshHud();
        this.refreshShelf();
        // Đồng bộ IndexedDB (bản sao save)
        void idbSet("save", store.s);
        void idbGet("save");
        step(100, "Xong!");
        const loop = scene.createRootEntity("GameLoop");
        const game = this;
        class Loop extends Script {
            onUpdate(dt) { game.update(dt); }
        }
        loop.addComponent(Loop);
        this.engine.run();
        window.setTimeout(() => {
            $("loading").style.display = "none";
            this.showMenu();
        }, 250);
        this.registerPwa();
        this.exposeTestHooks();
    }
    registerPwa() {
        if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
            navigator.serviceWorker.register("sw.js").then((reg) => {
                // Bản mới sẵn sàng: tự lưu tiến trình rồi tự cập nhật SW + tải lại
                // (không cần người chơi bấm, không mất tiến trình).
                const activate = async (sw) => {
                    if (!sw || !navigator.serviceWorker.controller)
                        return;
                    ui?.toast("🔄 Có bản game mới — đang lưu rồi tự cập nhật…", 6000);
                    await this.saveCore().then((m) => m.syncSave("before-sw-update", true)).catch(() => null);
                    sessionStorage.setItem("hangrong.swUpdating", "1");
                    sw.postMessage({ type: "SKIP_WAITING" });
                };
                if (reg.waiting)
                    void activate(reg.waiting);
                reg.addEventListener("updatefound", () => {
                    const sw = reg.installing;
                    sw?.addEventListener("statechange", () => {
                        if (sw.state === "installed")
                            void activate(reg.waiting ?? sw);
                    });
                });
                void reg.update().catch(() => { });
                window.setInterval(() => { void reg.update().catch(() => { }); }, 5 * 60 * 1000);
            }).catch(() => { });
        }
    }
    buildWorld() {
        const scene = this.engine.sceneManager.activeScene;
        if (this.world)
            this.world.root.destroy();
        const prevLights = this.world ? { sun: this.world.sun, sunEntity: this.world.sunEntity, skyMat: this.world.skyMat } : null;
        const useMap = this.area === "street" && this.mapModelLoaded;
        this.world = buildArea(this.engine, scene, this.area, store.district(), SLOT_XS, store.s.stallTier, store.s.stallSlot, { streetMap: useMap ? instantiateStreetMap() : null });
        this.colliders = buildColliders(this.area, SLOT_XS, store.s.stallTier, store.s.stallSlot, useMap);
        this.moveTarget = null;
        this.pendingInteract = null;
        if (prevLights && prevLights.sun) {
            this.world.sun = prevLights.sun;
            this.world.sunEntity = prevLights.sunEntity;
            this.world.skyMat = prevLights.skyMat;
        }
        // Hàng hóa mẫu trên sạp hàng xóm / chợ / thời trang
        this.world.stallShelf.forEach((shelf, slot) => {
            if (this.area === "street" && slot === store.s.stallSlot)
                return;
            const colors = GOODS.slice(slot * 2, slot * 2 + 6).map((g) => g.color);
            renderShelf(this.engine, shelf, colors, false);
        });
        this.buildNpcs();
        this.buildTraffic();
        this.buildStreetProps();
    }
    /** Giao thông đa dạng 2 làn (xe máy/ô tô/taxi/bán tải/buýt/tải...),
     *  thay 5 xe máy giống nhau của scene.ts; LOD theo camera + đông người. */
    buildTraffic() {
        if (this.traffic) {
            this.traffic.dispose();
            this.traffic = null;
        }
        if (!this.world)
            return;
        for (const bike of this.world.motorbikes)
            bike.e.isActive = false;
        if (this.area !== "street")
            return;
        const count = this.quality === 0 ? 7 : 10;
        this.traffic = new TrafficSystem(this.engine, this.world.root, [{ z: 5.6, dir: 1, speed: 6.5 }, { z: 8.8, dir: -1, speed: 7.5 }], count, 38, `street-${store.s.districtId}`);
        this.testHooks.traffic = this.traffic.cars.map((c) => c.model.def.id);
    }
    /** Xe đậu dọc phố + cây/đèn/biển hiệu/thùng rác/ghế đá (street-props),
     *  collider xe đậu gộp vào hệ va chạm, không chắn sạp/lối đi. */
    buildStreetProps() {
        if (this.streetProps) {
            this.streetProps.dispose();
            this.streetProps = null;
        }
        if (!this.world || this.area !== "street")
            return;
        this.streetProps = buildStreetProps(this.engine, this.world.root, `street-${store.s.districtId}`, this.quality);
        for (const c of this.streetProps.colliders) {
            this.colliders.push({ kind: "circle", x: c.x, z: c.z, r: c.r, label: c.label });
        }
        this.testHooks.parked = this.streetProps.parked.map((v) => v.modelId);
    }
    buildPlayer() {
        const scene = this.engine.sceneManager.activeScene;
        if (this.player)
            this.player.root.destroy();
        if (this.glbPlayer) {
            this.glbPlayer.root.destroy();
            this.glbPlayer = null;
        }
        const outfit = this.outfit();
        store.s.outfit = outfit;
        this.playerModel = buildCharacterModel(this.engine, scene.createRootEntity("PlayerRoot"), outfit);
        this.player = this.playerModel.parts;
        // Màu áo người chơi chỉnh ở creator (appearance) ghi đè màu model.
        applyFashion(this.engine, this.player, store.s.fashionEquipped, store.s.appearance.shirt);
        if (this.playerModel.def.glb)
            void this.loadGlbPlayer();
        this.player.root.transform.setPosition(this.playerPos.x, 0, this.playerPos.z);
        if (!this.playerLabel) {
            this.playerLabel = this.makeLabel(store.s.name);
            this.playerLabel.classList.add("player-tag");
        }
        this.playerAura = null;
        this.playerAuraKey = "";
        this.myFlag = null;
        this.myFlagKey = "";
        this.refreshPlayerTitle(true);
        this.refreshMyGuild();
        this.buildCart();
    }
    /** GLB nam chính thật (Idle/Walk/Run/Dead/AttackCombo) phủ lên bản
     *  chibi procedural; lỗi tải thì giữ chibi, không chặn game. */
    async loadGlbPlayer() {
        if (this.glbPlayerLoading || this.glbPlayer)
            return;
        this.glbPlayerLoading = true;
        try {
            const parent = this.player.root.parent ?? this.player.root;
            const glb = await GlbCharacter.load(this.engine, parent, 0.8);
            if (this.outfit().modelId !== "glb-nam-chinh") {
                glb.root.destroy();
                return;
            }
            this.glbPlayer = glb;
            this.player.root.isActive = false;
            this.testHooks.glbPlayerClips = glb.clips;
        }
        catch {
            ui?.toast("⚠️ Không tải được model GLB nam chính — dùng bản chibi thay thế.", 4200);
        }
        finally {
            this.glbPlayerLoading = false;
        }
    }
    /**
     * Gánh/xe hàng CĂN CHỈNH theo nhân vật (sửa lỗi lệch):
     * - Bậc 0 quang gánh: đòn tre dọc trục Z qua vai (y=0.92, sát cổ), 2 thúng
     *   cân đối trước/sau (z=±0.72), dây treo nối đòn-thúng, gắn vào Body nên
     *   nhún theo animation, không xuyên thân (thúng cách thân 0.72 > bán kính).
     * - Bậc 1+ xe đẩy/sạp dù/ki-ốt mini: xe ở TRƯỚC mặt (z=+1.02), tay cầm
     *   chĩa về phía người, bánh hai bên trục X; gắn Root (bánh chạm đất,
     *   không nhún theo thân). Xoay theo yaw nhân vật mọi hướng.
     */
    buildCart() {
        if (this.cart) {
            this.cart.destroy();
            this.cart = null;
        }
        const tier = store.s.stallTier;
        if (tier === 0) {
            const g = this.player.body.createChild("Cart");
            g.transform.setPosition(0, 0, 0);
            // Đòn gánh dọc Z qua vai phải, hơi cong bằng 3 đoạn
            const pole = cyl(g, this.engine, "pole", 0.032, 0.032, 1.72, 0.13, 0.94, 0, [0.72, 0.58, 0.35], 8);
            pole.transform.setRotation(90, 0, 0);
            for (const dz of [-0.72, 0.72]) {
                // Dây treo 2 sợi từ đầu đòn xuống miệng thúng
                for (const dx of [-0.16, 0.16]) {
                    const rope = cyl(g, this.engine, "rope", 0.012, 0.012, 0.42, 0.13 + dx * 0.55, 0.74, dz, [0.55, 0.42, 0.28], 6);
                    rope.transform.setRotation(0, 0, dx > 0 ? 22 : -22);
                }
                cyl(g, this.engine, "basket", 0.33, 0.23, 0.3, 0.13, 0.42, dz, [0.8, 0.65, 0.4], 12);
                cyl(g, this.engine, "basketRim", 0.345, 0.345, 0.05, 0.13, 0.57, dz, [0.68, 0.52, 0.32], 12);
                ball(g, this.engine, "goods", 0.25, 0.13, 0.6, dz, pick(GOODS).color, 0.68);
            }
            this.cart = g;
            return;
        }
        const g = this.player.root.createChild("Cart");
        const w = tier === 1 ? 1.15 : tier === 2 ? 1.45 : 1.7;
        g.transform.setPosition(0, 0, 1.04);
        box(g, this.engine, "cartBody", w, 0.58, 0.72, 0, 0.56, 0, [0.85, 0.88, 0.9], 0.45);
        box(g, this.engine, "cartTop", w + 0.12, 0.07, 0.84, 0, 0.89, 0, [0.95, 0.6, 0.3]);
        box(g, this.engine, "cartCloth", w + 0.13, 0.26, 0.05, 0, 0.68, 0.42, [0.92, 0.35, 0.3], 0.7);
        // Bánh hai bên + chân chống
        for (const dx of [-w / 2 - 0.04, w / 2 + 0.04]) {
            const wheel = cyl(g, this.engine, "wheel", 0.26, 0.26, 0.07, dx, 0.26, 0.05, [0.2, 0.2, 0.22], 14);
            wheel.transform.setRotation(0, 0, 90);
            cyl(g, this.engine, "hub", 0.07, 0.07, 0.09, dx, 0.26, 0.05, [0.75, 0.75, 0.78], 10).transform.setRotation(0, 0, 90);
        }
        for (const dx of [-w / 2 + 0.12, w / 2 - 0.12]) {
            cyl(g, this.engine, "leg", 0.03, 0.03, 0.42, dx, 0.21, 0.32, [0.55, 0.55, 0.58], 8);
            // Tay cầm đẩy: từ thân xe chĩa về phía người chơi (-z)
            const handle = cyl(g, this.engine, "handle", 0.028, 0.028, 0.62, dx, 0.78, -0.58, [0.6, 0.45, 0.3], 8);
            handle.transform.setRotation(78, 0, 0);
        }
        if (tier >= 2) {
            // Sạp dù: dù lớn che xe; bậc 3 ki-ốt mini thêm vách sau + mái
            cyl(g, this.engine, "cartPole", 0.032, 0.032, 1.15, 0, 1.42, -0.18, [0.6, 0.6, 0.62], 8);
            cone(g, this.engine, "cartUmbrella", tier === 2 ? 1.15 : 1.3, 0.4, 0, 2.08, -0.1, [0.95, 0.4, 0.3], 12);
            cone(g, this.engine, "cartUmbrellaWhite", 0.78, 0.3, 0, 2.15, -0.1, [0.99, 0.98, 0.95], 12);
        }
        if (tier >= 3) {
            box(g, this.engine, "kioskBack", w + 0.2, 1.5, 0.1, 0, 1.15, -0.42, [0.96, 0.9, 0.78]);
            box(g, this.engine, "kioskSign", w * 0.9, 0.34, 0.07, 0, 1.78, 0.3, [0.92, 0.32, 0.28], 0.6);
        }
        const goods = store.s.shelf.length ? store.s.shelf : GOODS.slice(0, 4).map((x) => x.id);
        goods.slice(0, 5).forEach((id, i) => {
            ball(g, this.engine, "cartGoods", 0.15, -w / 2 + 0.22 + i * (w - 0.44) / 4, 1.04, 0.05, GOOD_BY_ID[id]?.color ?? [0.9, 0.6, 0.3], 0.85);
        });
        this.cart = g;
    }
    buildPolice() {
        const scene = this.engine.sceneManager.activeScene;
        const app = {
            gender: "nam", face: 1, hairStyle: 2, hairColor: [0.12, 0.12, 0.14],
            skin: [0.96, 0.77, 0.6], shirt: [0.25, 0.45, 0.3], pants: [0.22, 0.38, 0.28],
        };
        void app;
        this.police = buildCharacterModel(this.engine, scene.createRootEntity("PoliceRoot"), { modelId: "cong-an", shirt: -1, hair: -1, hat: "" }).parts;
        this.policeLabel = this.makeLabel("👮 Công an tuần tra");
        const policeNext = moveWithCollision({ x: this.policeX, z: 2.2 }, 0, 0, ACTOR_RADIUS, this.colliders);
        this.policeX = policeNext.x;
        this.police.root.transform.setPosition(this.policeX, 0, 2.2);
    }
    makeLabel(text) {
        const el = document.createElement("div");
        el.className = "name-tag";
        el.textContent = text;
        $("bubbles").appendChild(el);
        return el;
    }
    /** Nhãn trên đầu: dòng danh hiệu màu theo bậc + Lv + tên (không che bong bóng rao/chat ở trên). */
    titleLabelHtml(name, level, titleId) {
        const t = titleById(titleId) ?? titleForLevel(level);
        const tier = titleTier(t.level);
        return `<span class="title-line${tier.glow ? " title-glow" : ""}" style="color:${tier.color}">${t.icon} ${esc(t.name)}</span>` +
            `<span class="name-line">Lv${level} · ${esc(name)}</span>`;
    }
    myTitle() { return equippedTitle(store.s.level, store.s.selectedTitle); }
    /** Cập nhật nhãn + HUD + hào quang của mình theo danh hiệu đang đeo. */
    refreshPlayerTitle(forceAura = false) {
        const t = this.myTitle();
        // Nhãn/HUD chỉ ghi DOM khi nội dung thật sự đổi (trước đây innerHTML
        // mỗi lần refreshHud 0.5s + remote mỗi frame gây layout liên tục).
        const tier0 = titleTier(t.level);
        const plateOpts = {
            name: store.s.name, level: store.s.level,
            titleName: t.name, titleIcon: t.icon, titleColor: tier0.color,
            titleGlow: tier0.glow, guild: this.myGuild, lod: 0,
        };
        const labelKey = nameplateKey(plateOpts);
        if (this.playerLabel && labelKey !== this.playerLabelKey) {
            this.playerLabelKey = labelKey;
            this.playerLabel.innerHTML = buildNameplateHtml(plateOpts);
        }
        const hudTitle = document.getElementById("hud-title");
        if (hudTitle && this.hudCache.get("title") !== labelKey) {
            this.hudCache.set("title", labelKey);
            const tier = titleTier(t.level);
            hudTitle.textContent = `${t.icon} ${t.name}`;
            hudTitle.style.color = tier.color;
            hudTitle.classList.toggle("title-glow", tier.glow);
        }
        const preview = this.auraPreviewTitleId && this.time < this.auraPreviewUntil
            ? titleById(this.auraPreviewTitleId) : null;
        const auraTitle = preview ?? t;
        // Quality/khu không còn trong key: đổi quality chỉ setDetail (tắt hạt/
        // vòng phụ) thay vì hủy+dựng lại toàn bộ hào quang gây khựng.
        const key = `${auraTitle.id}|${store.s.auraOn !== false}`;
        if (forceAura || key !== this.playerAuraKey) {
            this.playerAuraKey = key;
            if (this.playerAura) {
                this.playerAura.destroy();
                this.playerAura = null;
            }
            if (store.s.auraOn !== false && this.player) {
                this.playerAura = buildAura(this.engine, this.player.root, titleTier(auraTitle.level), 2);
            }
        }
        // Trong quán cà phê (không gian hẹp) giảm hào quang cho đỡ che người.
        this.playerAura?.setDetail(Math.min(this.quality, this.area === "cafe" ? 1 : 2));
    }
    /** Thông báo lên cấp + mở danh hiệu mới (âm thanh, confetti, bong bóng). */
    notifyLevelUp(prevLevel) {
        if (store.s.level <= prevLevel)
            return;
        const before = titleForLevel(prevLevel);
        const now = titleForLevel(store.s.level);
        const newTitle = now.id !== before.id;
        ui.toast(newTitle
            ? `🏅 Lên cấp ${store.s.level}! Mở danh hiệu mới: ${now.icon} ${now.name}${now.reward ? ` — vào Hồ sơ nhận thưởng ${fmt(now.reward)}!` : ""}`
            : `🎉 Lên cấp ${store.s.level}!`, 5200);
        audio.happy();
        this.confetti();
        this.showBubbleAt(this.playerPos.x, 2.45, this.playerPos.z, newTitle ? `${now.icon} ${now.name}` : `🎉 Lv${store.s.level}`, 3200, this.playerAnchor(2.45), "emote");
        if (online.connected)
            void online.social("feedPost", { text: `vừa lên cấp ${store.s.level}${newTitle ? `, mở danh hiệu ${now.name}` : ""}! 🎉` });
        this.spawnVfx("level-up", this.playerPos.x, 0.4, this.playerPos.z, { sync: true, power: 2 });
        if (newTitle)
            this.spawnVfx("title", this.playerPos.x, 1.6, this.playerPos.z, { sync: true });
        this.qg.setLevel(store.s.level);
        this.streetHud?.setLevel(store.s.level);
        this.refreshPlayerTitle(true);
        this.refreshHud();
    }
    /** Cộng EXP đúng nguồn: online nhiệm vụ/battle NPC qua xpGain server kẹp trần;
     *  bán hàng online server tự cộng trong tx; offline cộng local. */
    async gainXp(amount, source) {
        const prev = store.s.level;
        if (online.connected) {
            const res = await online.social("xpGain", { source, amount });
            if (res?.ok) {
                store.s.level = Number(res.level ?? store.s.level);
                store.s.xp = Number(res.xp ?? store.s.xp);
                store.save();
            }
            else {
                // Server từ chối (cooldown): không cộng local để tránh lệch nguồn chân lý.
                return false;
            }
        }
        else {
            store.addXp(amount);
            store.save();
        }
        this.notifyLevelUp(prev);
        this.refreshHud();
        return store.s.level > prev;
    }
    buildNpcs() {
        for (const n of this.npcs) {
            n.aura?.destroy();
            n.parts.root.destroy();
            n.label.remove();
        }
        this.npcs = [];
        const scene = this.engine.sceneManager.activeScene;
        const mk = (name, x, z, shirt, role, skin = [0.97, 0.79, 0.63], hair = [0.2, 0.15, 0.1], gender = "nu", scale = 1) => {
            void skin;
            void hair;
            void gender;
            const roleModel = {
                "neighbor:co-ba": "nu-noi-tro", "neighbor:anh-tu": "nam-ban-hang",
                "neighbor:chi-nam": "van-phong-nu", "neighbor:chu-sau": "tho-sua-xe",
                "neighbor:ba-bay": "ba-gia", "cafe-owner": "nu-ban-hang",
                market: "nong-dan", fashion: "sinh-vien-nu",
            };
            const outfit = role.startsWith("fighter:")
                ? { modelId: role === "fighter:chi-dai" ? "doanh-nhan-nu" : "bao-ve-nam", shirt: -1, hair: -1, hat: "" }
                : roleModel[role]
                    ? { modelId: roleModel[role], shirt: -1, hair: -1, hat: "" }
                    : this.npcBag.next();
            const model = buildCharacterModel(this.engine, scene.createRootEntity(`Npc-${name}`), outfit);
            const parts = model.parts;
            parts.root.transform.setScale(model.def.scale * model.def.bodyWidth * scale, model.def.scale * scale, model.def.scale * scale);
            void shirt;
            parts.root.transform.setPosition(x, 0, z);
            const label = this.makeLabel(name);
            // NPC quan trọng có danh hiệu + hào quang riêng theo cấp NPC.
            const npcLevel = role.startsWith("fighter:")
                ? (FIGHTERS.find((f) => `fighter:${f.id}` === role)?.level ?? 20)
                : role.startsWith("neighbor:")
                    ? (NEIGHBORS.find((n) => `neighbor:${n.id}` === role)?.level ?? 8)
                    : role === "cafe-owner" ? 25 : 0;
            let aura = null;
            if (npcLevel > 0) {
                label.innerHTML = this.titleLabelHtml(name, npcLevel);
                aura = buildAura(this.engine, parts.root, titleTier(titleForLevel(npcLevel).level), 1);
            }
            this.npcs.push({ parts, name, homeX: x, wanderT: rand(2, 6), targetX: x, role, label, aura });
        };
        if (this.area === "street") {
            const freeSlots = SLOT_XS.map((_, i) => i).filter((i) => i !== store.s.stallSlot);
            NEIGHBORS.forEach((n, i) => {
                const slot = freeSlots[i] ?? i;
                mk(n.name, SLOT_XS[slot], -0.72, n.shirt, `neighbor:${n.id}`, n.skin, n.hair, i % 2 ? "nam" : "nu");
            });
        }
        else if (this.area === "market") {
            const names = ["Cô Tư rau củ", "Chú Năm thịt cá", "Chị Sáu gia vị", "Anh Bảy trái cây", "Bà Tám trứng", "Chú Chín gạo"];
            names.forEach((name, i) => mk(name, -22.5 + i * 9, -0.78, pick([[0.9, 0.55, 0.3], [0.4, 0.75, 0.5], [0.85, 0.45, 0.65]]), "market"));
        }
        else if (this.area === "fashion") {
            const names = ["Chị Lan boutique", "Anh Phong streetwear", "Cô Hạnh áo dài", "Bạn My giày xịn", "Chị Thu phụ kiện", "Anh Khoa mũ nón"];
            names.forEach((name, i) => mk(name, -22.5 + i * 9, -0.78, pick([[0.92, 0.4, 0.6], [0.35, 0.6, 0.95], [0.98, 0.8, 0.3]]), "fashion"));
        }
        else if (this.area === "cafe") {
            const names = ["Bạn Hân", "Anh Đức", "Chị Mai", "Bạn Tuấn", "Cô Linh chủ quán"];
            names.forEach((name, i) => {
                mk(name, -18 + i * 9 + (i === 4 ? 6 : 0), i === 4 ? -0.78 : 1.9, pick([[0.55, 0.75, 0.95], [0.95, 0.65, 0.4], [0.7, 0.55, 0.9]]), i === 4 ? "cafe-owner" : "cafe-friend", [0.97, 0.79, 0.63], [0.2, 0.15, 0.1], i % 2 ? "nam" : "nu");
                const npc = this.npcs[this.npcs.length - 1];
                if (i < 4)
                    setAnim(npc.parts, i % 2 ? "Drink" : "Sit", this.time);
            });
        }
        else if (this.area === "buidoi") {
            FIGHTERS.forEach((f, i) => {
                mk(f.name, -16 + i * 8, -0.7, f.shirt, `fighter:${f.id}`, [0.94, 0.73, 0.56], [0.15, 0.12, 0.1], i === 2 ? "nu" : "nam", 1.02 + i * 0.02);
            });
        }
    }
    // ---------------- Menu / tạo nhân vật ----------------
    showMenu() {
        $("menu").style.display = "flex";
        $("btn-continue").classList.toggle("hidden", !store.s.created);
        $("lang-toggle").textContent = i18n.lang === "vi" ? "EN" : "VI";
    }
    startGame() {
        $("menu").style.display = "none";
        $("creator").classList.add("hidden");
        this.creating = false;
        this.started = true;
        $("hud").classList.remove("hidden");
        $("joystick").classList.remove("hidden");
        $("actions").classList.remove("hidden");
        // Chat mặc định ẩn gọn (chỉ nút 💬), nhớ trạng thái mở/đóng trong phiên.
        this.setChatOpen(sessionStorage.getItem("hangrong.chatOpen") === "1");
        this.refreshHud();
        this.refreshShelf();
        if (this.qgButtons)
            this.qgButtons.root.style.display = "flex";
        this.qg.setLevel(store.s.level);
        this.qg.reset(this.playerPos.x, this.playerPos.z);
        this.streetRefreshAt = 0;
        this.connectOnline();
        if (store.s.stallSlot < 0) {
            ui.toast("Chào mừng tới Chợ Lớn, ông chủ! Mua gian hàng ở mục 🏪 Gian hàng, nhập hàng ở 🧺 Chợ đầu mối nhé.", 5200);
        }
        else {
            ui.toast(`Ngày ${store.s.day} bắt đầu! ${this.weatherLabel()} · Mục tiêu doanh thu ${fmt(this.goalRevenue())}`, 4200);
        }
        if (this.mapModelFailed) {
            window.setTimeout(() => ui.toast("⚠️ Không tải được map phố 3D — đang dùng phố dự phòng, vẫn chơi bình thường nhé!", 5200), 5400);
        }
        this.addChat("world", "", `Chào ${store.s.name}! Gõ /help để xem lệnh chat.`, true);
    }
    showCreator() {
        $("menu").style.display = "none";
        this.creating = true;
        const app = { ...store.s.appearance };
        let modelId = this.outfit().modelId;
        let name = store.s.created ? store.s.name : "";
        const skins = [[0.99, 0.85, 0.7], [0.98, 0.8, 0.65], [0.94, 0.72, 0.55], [0.85, 0.62, 0.45]];
        const hairs = [[0.15, 0.12, 0.1], [0.35, 0.2, 0.12], [0.65, 0.4, 0.2], [0.85, 0.3, 0.45], [0.3, 0.5, 0.9]];
        const shirts = [[0.95, 0.45, 0.35], [0.3, 0.6, 0.95], [0.4, 0.85, 0.5], [0.98, 0.8, 0.25], [0.92, 0.45, 0.7], [0.55, 0.4, 0.9]];
        const pants = [[0.3, 0.45, 0.8], [0.25, 0.25, 0.3], [0.55, 0.4, 0.28], [0.35, 0.65, 0.5]];
        const css = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`;
        const el = $("creator");
        const render = () => {
            el.innerHTML = `<h2>🧑 ${i18n.t("createChar")}</h2>
        <p class="muted">Nhân vật 3D xem trước đang quay giữa phố — chỉnh là thấy ngay!</p>
        <label>${i18n.t("name")}</label>
        <input type="text" id="cr-name" maxlength="20" placeholder="VD: Bé Ba bán kem" value="${esc(name)}">
        <label>Model nhân vật (nghề/tuổi — GLB thật chỉ nam chính)</label>
        <div class="chip-row" style="max-height:132px;overflow-y:auto">${CHARACTER_MODELS.map((m) => `<button class="chip${modelId === m.id ? " sel" : ""}" data-cr="model" data-v="${m.id}" ${store.s.level < m.unlockLevel ? "disabled" : ""}>${m.emoji} ${m.name}${m.unlockLevel ? ` Lv${m.unlockLevel}` : ""}</button>`).join("")}</div>
        <label>Giới tính</label>
        <div class="chip-row">
          <button class="chip${app.gender === "nu" ? " sel" : ""}" data-cr="gender" data-v="nu">👩 Nữ</button>
          <button class="chip${app.gender === "nam" ? " sel" : ""}" data-cr="gender" data-v="nam">👨 Nam</button>
        </div>
        <label>Khuôn mặt</label>
        <div class="chip-row">${["😊 Dễ thương", "😎 Cá tính", "🥰 Mắt tím"].map((label, i) => `<button class="chip${app.face === i ? " sel" : ""}" data-cr="face" data-v="${i}">${label}</button>`).join("")}</div>
        <label>Kiểu tóc</label>
        <div class="chip-row">${["Tóc dài", "Búi cao", "Tóc dựng"].map((label, i) => `<button class="chip${app.hairStyle === i ? " sel" : ""}" data-cr="hairStyle" data-v="${i}">${label}</button>`).join("")}</div>
        <label>Màu da</label>
        <div class="chip-row">${skins.map((c, i) => `<button class="swatch${app.skin === c ? " sel" : ""}" data-cr="skin" data-v="${i}" style="background:${css(c)}"></button>`).join("")}</div>
        <label>Màu tóc</label>
        <div class="chip-row">${hairs.map((c, i) => `<button class="swatch${app.hairColor === c ? " sel" : ""}" data-cr="hairColor" data-v="${i}" style="background:${css(c)}"></button>`).join("")}</div>
        <label>Màu áo</label>
        <div class="chip-row">${shirts.map((c, i) => `<button class="swatch${app.shirt === c ? " sel" : ""}" data-cr="shirt" data-v="${i}" style="background:${css(c)}"></button>`).join("")}</div>
        <label>Màu quần</label>
        <div class="chip-row">${pants.map((c, i) => `<button class="swatch${app.pants === c ? " sel" : ""}" data-cr="pants" data-v="${i}" style="background:${css(c)}"></button>`).join("")}</div>
        <button class="big-btn" id="cr-start" style="width:100%;margin-top:16px">${i18n.t("start")}</button>
        <button class="big-btn secondary" id="cr-back" style="width:100%">← Quay lại</button>`;
            el.querySelectorAll("[data-cr]").forEach((btn) => {
                btn.addEventListener("click", () => {
                    const key = btn.dataset.cr;
                    const v = btn.dataset.v;
                    name = document.getElementById("cr-name").value;
                    if (key === "model") {
                        modelId = v;
                        const def = CHARACTER_MODELS.find((m) => m.id === v);
                        Object.assign(app, { ...def.appearance });
                        store.s.outfit = { modelId: v, shirt: -1, hair: -1, hat: "" };
                    }
                    else if (key === "gender")
                        app.gender = v;
                    else if (key === "face")
                        app.face = Number(v);
                    else if (key === "hairStyle")
                        app.hairStyle = Number(v);
                    else if (key === "skin")
                        app.skin = skins[Number(v)];
                    else if (key === "hairColor")
                        app.hairColor = hairs[Number(v)];
                    else if (key === "shirt")
                        app.shirt = shirts[Number(v)];
                    else if (key === "pants")
                        app.pants = pants[Number(v)];
                    store.s.appearance = { ...app };
                    this.buildPlayer();
                    render();
                });
            });
            $("cr-start").addEventListener("click", () => {
                name = document.getElementById("cr-name").value.trim();
                if (!name) {
                    ui.toast("Đặt tên nhân vật đã nhé!");
                    return;
                }
                const isNew = !store.s.created || store.s.name !== name;
                store.s.name = name;
                store.s.appearance = { ...app };
                store.s.outfit = { modelId, shirt: -1, hair: -1, hat: "" };
                store.s.created = true;
                store.save();
                // Server validate model/cấp + cập nhật presence cho người khác.
                if (online.connected) {
                    void online.social("charSelect", { payload: { ...store.s.outfit } })
                        .then((res) => {
                        if (res && !res.ok)
                            ui.toast("🚫 Model chưa mở khóa ở cấp hiện tại.", 4200);
                    });
                }
                this.buildPlayer();
                if (isNew)
                    this.addChat("world", "", `${name} vừa mở hàng ở Chợ Lớn!`, true);
                this.startGame();
            });
            $("cr-back").addEventListener("click", () => {
                el.classList.add("hidden");
                this.creating = false;
                this.showMenu();
            });
        };
        el.classList.remove("hidden");
        this.playerPos = { x: 0, z: 1.2 };
        render();
    }
    // ---------------- UI wiring ----------------
    wireUi() {
        ui = new UI(store, this.api());
        const btns = [
            ["market", `🧺 ${i18n.t("market")}`], ["stall", `🏪 ${i18n.t("stall")}`],
            ["inventory", `🎒 ${i18n.t("inventory")}`], ["fashion", `👗 ${i18n.t("fashion")}`],
            ["social", `👥 ${i18n.t("social")}`], ["neighbors", "🏘️ Hàng xóm"],
            ["quests", `📜 ${i18n.t("quests")}`], ["ranking", `🏆 ${i18n.t("ranking")}`],
            ["profile", `🧑 ${i18n.t("profile")}`], ["settings", `⚙️ ${i18n.t("settings")}`],
        ];
        $("hud-btns").innerHTML = btns.map(([id, label]) => `<button class="hud-btn" data-panel="${id}">${label}${id === "social" ? '<span class="badge hidden" id="social-badge">!</span>' : ""}</button>`).join("");
        $("hud-btns").querySelectorAll("[data-panel]").forEach((b) => {
            b.addEventListener("click", () => {
                audio.pop();
                ui.openPanel(b.dataset.panel);
            });
        });
        // Riêng tư tương tác (ixPrivacyGet/Set) + lịch sử giao dịch trực tiếp.
        const privacyBtn = document.createElement("button");
        privacyBtn.className = "hud-btn";
        privacyBtn.id = "btn-privacy-hud";
        privacyBtn.textContent = "🔒 Riêng tư";
        privacyBtn.addEventListener("click", () => {
            audio.pop();
            void this.interact().then((api) => api?.openPrivacy());
        });
        $("hud-btns").appendChild(privacyBtn);
        const tradeHistBtn = document.createElement("button");
        tradeHistBtn.className = "hud-btn";
        tradeHistBtn.id = "btn-trade-history-hud";
        tradeHistBtn.textContent = "🔁 Lịch sử giao dịch";
        tradeHistBtn.addEventListener("click", () => {
            audio.pop();
            void this.interact().then((api) => api?.openTradeHistory());
        });
        $("hud-btns").appendChild(tradeHistBtn);
        // Hòm đồ + thông tin + trang bị + bang hội + đánh nhau đường phố.
        const proBtns = [
            ["btn-inventory-pro", "🎒 Hòm đồ", () => {
                    void this.inventory().then((api) => api?.open("bag"));
                }],
            ["btn-info-pro", "🧑 Thông tin", () => {
                    void this.inventory().then((api) => api?.openInfo());
                }],
            ["btn-equip-pro", "⚔️ Trang bị", () => {
                    void this.inventory().then((api) => api?.openEquipment());
                }],
            ["btn-guild-pro", "🏮 Bang hội", () => {
                    void this.guild().then((api) => api?.open());
                }],
            ["btn-pet-pro", "🐾 Thú cưng", () => { void this.openPetPanel(); }],
            ["btn-street-pro", "🥊 Đường phố", () => {
                    if (!online.connected) {
                        ui.toast("🥊 Đánh nhau đường phố cần online — chạm vào du côn trên phố để thách đấu", 3600);
                        return;
                    }
                    void this.refreshStreetNpcs().then(() => {
                        ui.toast(this.streetNpcs.size
                            ? `🥊 Có ${this.streetNpcs.size} đối thủ trên phố — chạm vào họ để thách đấu (1v1/vây nhóm)`
                            : "🥊 Khu này an toàn, không có đối thủ đường phố", 4200);
                    });
                    void online.social("stState", { payload: {} }).then((res) => {
                        const ev = res?.event;
                        if (ev) {
                            ui.modal(`🥊 ${String(ev.name ?? "Ẩu đả đường phố")}`, `${esc(String(ev.desc ?? ""))}<br>Thưởng ×${String(ev.rewardMul ?? 1)} · vây nhóm ${String(ev.groupSize ?? "")} người`, [{ label: "Vào trận sự kiện", primary: true,
                                    fn: () => { void this.streetSend("stEventFight", { payload: {} }); } },
                                { label: "Để sau" }]);
                        }
                    });
                }],
        ];
        for (const [id, label, fn] of proBtns) {
            const b = document.createElement("button");
            b.className = "hud-btn";
            b.id = id;
            b.textContent = label;
            b.addEventListener("click", () => { audio.pop(); fn(); });
            $("hud-btns").appendChild(b);
        }
        $("area-bar").innerHTML = AREAS.map((a) => `<button class="area-btn${a.id === this.area ? " sel" : ""}" data-area="${a.id}">${a.emoji} ${a.name}</button>`).join("");
        $("area-bar").querySelectorAll("[data-area]").forEach((b) => {
            b.addEventListener("click", () => this.switchArea(b.dataset.area));
        });
        $("btn-continue").addEventListener("click", () => this.startGame());
        $("btn-new").addEventListener("click", () => this.showCreator());
        $("lang-toggle").addEventListener("click", () => {
            i18n.setLang(i18n.lang === "vi" ? "en" : "vi");
            location.reload();
        });
        $("btn-reconnect").addEventListener("click", () => {
            online.reconnectNow();
            ui.toast("Đang thử nối lại server…");
        });
        $("btn-sell").addEventListener("click", () => this.tryServe());
        $("btn-pack").addEventListener("click", () => this.toggleSpread());
        $("btn-rao").addEventListener("click", () => this.raoHang());
        $("btn-vehicle").addEventListener("click", () => this.toggleDrive());
        $("btn-emote").addEventListener("click", () => {
            const menu = $("emote-menu");
            menu.style.display = menu.style.display === "block" ? "none" : "block";
        });
        const emotes = [
            ["👋", "Wave"], ["😄", "Happy"], ["💬", "Talk"], ["🎁", "Gift"],
            ["😢", "Sad"], ["🏆", "Victory"], ["🪑", "Sit"], ["☕", "Drink"],
        ];
        $("emote-menu").innerHTML = emotes.map(([icon], i) => `<button data-emote="${i}">${icon}</button>`).join("");
        $("emote-menu").querySelectorAll("[data-emote]").forEach((b) => {
            b.addEventListener("click", () => {
                const [icon, state] = emotes[Number(b.dataset.emote)];
                setAnim(this.player, state, this.time, 2.2);
                this.showBubbleAt(this.playerPos.x, 2.05, this.playerPos.z, icon, 3500, this.playerAnchor(2.05), "emote");
                if (online.connected)
                    online.sendChat(icon);
                $("emote-menu").style.display = "none";
            });
        });
        document.addEventListener("hangrong-music", () => {
            audio.setMusic(!audio.musicOn);
            store.s.musicOn = audio.musicOn;
            store.save();
            const el = document.getElementById("music-state");
            if (el)
                el.textContent = audio.musicOn ? "Bật" : "Tắt";
            ui.toast(audio.musicOn ? "🎵 Nhạc nền procedural: Bật" : "🎵 Nhạc nền: Tắt");
        });
        document.addEventListener("hangrong-wedding", () => this.weddingParty());
        document.addEventListener("hangrong-chat-channel", () => this.renderChatChannels());
        this.wireChat();
        this.refreshActionLabels();
    }
    refreshActionLabels() {
        $("sell-label").textContent = i18n.t("sell");
        $("rao-label").textContent = i18n.t("rao");
        $("pack-label").textContent = store.s.spread ? i18n.t("pack") : i18n.t("spread");
        $("btn-pack").style.background = store.s.spread
            ? "radial-gradient(circle at 35% 30%, #ffa8a8, #e03131)"
            : "radial-gradient(circle at 35% 30%, #4cc9b8, #15917f)";
    }
    /** Ghi text HUD chỉ khi đổi (tránh layout/paint thừa khi đông người). */
    hudSet(id, value) {
        if (this.hudCache.get(id) === value)
            return;
        this.hudCache.set(id, value);
        $(id).textContent = value;
    }
    hudWidth(id, pct) {
        const v = `${Math.round(pct * 2) / 2}%`;
        if (this.hudCache.get(id) === v)
            return;
        this.hudCache.set(id, v);
        $(id).style.width = v;
    }
    refreshHud() {
        const s = store.s;
        this.hudSet("hud-cash", fmt(s.cash));
        this.hudSet("hud-level", String(s.level));
        this.refreshPlayerTitle();
        this.hudWidth("xp-bar", s.level >= MAX_LEVEL ? 100 : Math.min(100, (s.xp / store.xpNeed()) * 100));
        const hourNow = this.hour();
        const h = Math.floor(hourNow);
        const m = Math.floor((hourNow - h) * 60);
        const icon = h < 9 ? "🌅" : h < 16 ? "☀️" : h < 19 ? "🌇" : "🌙";
        this.hudSet("hud-clock", `${icon} ${i18n.t("day")} ${s.day} · ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} · ${this.weatherLabel()}`);
        const goal = this.goalRevenue();
        this.hudSet("hud-goal", `${fmt(s.today.revenue)}/${fmt(goal)}`);
        this.hudWidth("goal-bar", Math.min(100, (s.today.revenue / goal) * 100));
        this.hudSet("hud-health", `${Math.max(0, Math.round(s.health))}/${store.healthMax}`);
        // Presence: số người CÙNG KHU thấy được + người gần nhất ở hướng nào
        // (tránh hiểu lầm "online mà không thấy ai" khi họ ở khu khác/xa camera).
        if (online.connected) {
            let sameArea = 0;
            let nearestName = "";
            let nearestD = Infinity;
            let nearestDir = "📍";
            for (const r of online.players.values()) {
                if (r.area && r.area !== this.area)
                    continue;
                sameArea++;
                const d = Math.hypot(r.x - this.playerPos.x, r.z - this.playerPos.z);
                if (d < nearestD) {
                    nearestD = d;
                    nearestName = r.name;
                    nearestDir = r.x < this.playerPos.x - 1 ? "⬅️" : r.x > this.playerPos.x + 1 ? "➡️" : "📍";
                }
            }
            this.hudSet("hud-status", `🟢 ${i18n.t("online")} · 👥 ${sameArea + 1} cùng khu` +
                (nearestName && nearestD > 9 ? ` · ${nearestDir} ${nearestName} cách ${Math.round(nearestD)}m` : ""));
        }
        const banner = $("event-banner");
        let bannerText = "";
        if (online.connected && online.serverEvent.name) {
            bannerText = `🎪 ${online.serverEvent.name}: khách ×${online.serverEvent.customerMul} · Mục tiêu cộng đồng: đã bán ${online.community.sold}/${online.community.target} món`;
        }
        else if (store.s.weather === "mua") {
            bannerText = "🌧️ Trời mưa — khách vắng hơn, nhớ che dù cho hàng!";
        }
        else if (store.s.weather === "nang-gat") {
            bannerText = "☀️ Nắng gắt — nhu cầu nước mía, trà đá, kem chuối tăng cao!";
        }
        if (this.hudCache.get("banner") !== bannerText) {
            this.hudCache.set("banner", bannerText);
            banner.style.display = bannerText ? "block" : "none";
            if (bannerText)
                banner.textContent = bannerText;
        }
    }
    refreshShelf() {
        if (!this.world || this.area !== "street" || store.s.stallSlot < 0)
            return;
        const shelf = this.world.stallShelf.get(store.s.stallSlot);
        if (!shelf)
            return;
        const colors = store.s.shelf.map((id) => GOOD_BY_ID[id]?.color ?? [0.9, 0.6, 0.3]);
        renderShelf(this.engine, shelf, colors, store.s.spread);
    }
    switchArea(area) {
        if (area === this.area)
            return;
        this.area = area;
        online.area = area;
        for (const c of this.customers) {
            c.parts.root.destroy();
            c.bubble.remove();
        }
        this.customers = [];
        this.serving = null;
        this.clearStreetNpcs();
        this.streetArea = "";
        this.streetRefreshAt = 0;
        this.qgEnvCache = null;
        this.buildWorld();
        this.playerPos = { x: 0, z: 1.4 };
        this.qg.reset(this.playerPos.x, this.playerPos.z);
        this.moveTarget = null;
        this.pendingInteract = null;
        document.querySelectorAll("[data-area]").forEach((b) => {
            b.classList.toggle("sel", b.dataset.area === area);
        });
        this.refreshShelf();
        this.refreshPlayerTitle(true);
        const names = {
            street: store.district().name, market: "Chợ đầu mối — nhập hàng giá biến động theo ngày",
            fashion: "Khu thời trang — mặc đẹp, chỉ số tăng", cafe: "Quán cà phê — gặp gỡ, nghỉ ngơi hồi sức",
            buidoi: "Bụi Đời Chợ Cá — đấu chỉ số minh bạch",
        };
        ui.toast(`📍 ${names[area]}`, 2600);
        if (area === "buidoi")
            ui.openPanel("buidoi");
        if (area === "market")
            ui.openPanel("market");
        if (area === "fashion")
            ui.openPanel("fashion");
    }
    // ---------------- Input ----------------
    wireInput() {
        let fDownAt = 0;
        window.addEventListener("keydown", (e) => {
            if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")
                return;
            const k = e.key.toLowerCase();
            const repeat = this.keys.has(k);
            this.keys.add(k);
            if (e.key === " ") {
                e.preventDefault();
                // Có khách chờ gần gian thì Space phục vụ như cũ; còn lại là nhảy.
                if (this.customers.some((c) => c.state === "waiting"))
                    this.tryServe();
                else if (!repeat)
                    this.qgJump();
                else
                    this.qgFlyHeld = true; // giữ Space khi rơi = lướt gió
            }
            if (k === "shift" && !repeat)
                this.qgDash();
            if (k === "r")
                this.raoHang();
            if (k === "f" && !repeat) {
                fDownAt = performance.now();
                this.qgFlyHeld = true;
            }
        });
        window.addEventListener("keyup", (e) => {
            const k = e.key.toLowerCase();
            this.keys.delete(k);
            if (e.key === " ")
                this.qgFlyHeld = false;
            if (k === "f") {
                this.qgFlyHeld = false;
                // Chạm nhanh F = bày rộng như cũ; giữ F = kinh công bay.
                if (performance.now() - fDownAt < 260)
                    this.toggleSpread();
            }
        });
        // Joystick cảm ứng
        const joy = $("joystick");
        const knob = $("joy-knob");
        let joyId = null;
        const setKnob = (dx, dy) => {
            knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        };
        const joyMove = (e) => {
            const rect = joy.getBoundingClientRect();
            let dx = e.clientX - (rect.left + rect.width / 2);
            let dy = e.clientY - (rect.top + rect.height / 2);
            const len = Math.hypot(dx, dy);
            const max = 40;
            if (len > max) {
                dx = (dx / len) * max;
                dy = (dy / len) * max;
            }
            // Vùng chết nhỏ ở tâm: chạm giữa joystick không trôi nhân vật.
            if (Math.hypot(dx, dy) < 5) {
                dx = 0;
                dy = 0;
            }
            setKnob(dx, dy);
            this.joy = { x: dx / max, y: dy / max, active: true };
        };
        // Chạm là ăn ngay (không chờ pointermove), ngón thứ hai không cướp
        // joystick của ngón đầu — ngón còn lại vẫn bấm BÁN/menu/chat được.
        joy.addEventListener("pointerdown", (e) => {
            if (joyId !== null)
                return;
            e.preventDefault();
            joyId = e.pointerId;
            try {
                joy.setPointerCapture(e.pointerId);
            }
            catch { /* chuột cũ */ }
            joyMove(e);
        });
        joy.addEventListener("pointermove", (e) => {
            if (e.pointerId === joyId)
                joyMove(e);
        });
        const endJoy = (e) => {
            if (e.pointerId !== joyId)
                return;
            joyId = null;
            this.joy = { x: 0, y: 0, active: false };
            setKnob(0, 0);
        };
        joy.addEventListener("pointerup", endJoy);
        joy.addEventListener("pointercancel", endJoy);
        joy.addEventListener("lostpointercapture", endJoy);
        const resetJoy = () => {
            joyId = null;
            this.joy = { x: 0, y: 0, active: false };
            this.keys.clear();
            setKnob(0, 0);
        };
        window.addEventListener("blur", resetJoy);
        document.addEventListener("visibilitychange", () => {
            if (document.hidden)
                resetJoy();
        });
        // Pinch zoom + wheel zoom
        let pinchDist = 0;
        const canvas = $("game-canvas");
        canvas.addEventListener("touchmove", (e) => {
            if (e.touches.length === 2) {
                const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
                if (pinchDist > 0)
                    this.camDist = clamp(this.camDist - (d - pinchDist) * 0.05, 10, 22);
                pinchDist = d;
            }
        }, { passive: true });
        canvas.addEventListener("touchend", () => { pinchDist = 0; });
        canvas.addEventListener("wheel", (e) => {
            this.camDist = clamp(this.camDist + Math.sign(e.deltaY) * 1.2, 10, 22);
        }, { passive: true });
        // Click chuột / chạm mặt đất -> đi tới điểm đó (phân biệt kéo/pinch:
        // chỉ tính click khi di chuyển <10px, <600ms, 1 ngón/chuột trái)
        let downInfo = null;
        const activePointers = new Set();
        canvas.addEventListener("pointerdown", (e) => {
            activePointers.add(e.pointerId);
            if (e.button !== 0 || activePointers.size > 1) {
                downInfo = null;
                return;
            }
            downInfo = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
        });
        canvas.addEventListener("pointermove", (e) => {
            if (downInfo && e.pointerId === downInfo.id &&
                Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) > 10)
                downInfo = null;
        });
        const endPointer = (e) => {
            activePointers.delete(e.pointerId);
            if (!downInfo || e.pointerId !== downInfo.id)
                return;
            const quick = performance.now() - downInfo.t < 600;
            downInfo = null;
            if (quick && this.started && !this.creating && !ui.modalOpen() && !ui.panelOpen()) {
                // Click trúng nhân vật người chơi khác -> bảng tương tác, không di chuyển.
                if (this.openRemoteAt(e.clientX, e.clientY))
                    return;
                this.clickToMove(e.clientX, e.clientY);
            }
        };
        canvas.addEventListener("pointerup", endPointer);
        canvas.addEventListener("pointercancel", (e) => { activePointers.delete(e.pointerId); downInfo = null; });
        // Chuột phải vào người chơi = bảng tương tác (PC), không hiện menu trình duyệt.
        canvas.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            if (this.started && !this.creating)
                this.openRemoteAt(e.clientX, e.clientY);
        });
    }
    /** Collider tròn động dùng chung 1 frame: trước đây mỗi actor di chuyển
     *  tự dựng mảng + object cho toàn bộ NPC/khách/remote (O(n²) cấp phát khi
     *  đông). Nay dựng 1 lần/frame, actor tự loại collider của mình qua
     *  exclude. Gồm cả người chơi + khách đang đi để NPC không xuyên qua nhau. */
    dynamicColliders() {
        if (this.dynCacheFrame === this.frame)
            return this.dynCache;
        this.dynCacheFrame = this.frame;
        const out = this.dynCache;
        out.length = 0;
        this.dynByParts.clear();
        const add = (parts, x, z, label) => {
            const c = { kind: "circle", x, z, r: 0.26, label };
            out.push(c);
            this.dynByParts.set(parts, c);
        };
        if (this.player)
            add(this.player, this.playerPos.x, this.playerPos.z, "player");
        for (const n of this.npcs) {
            const p = n.parts.root.transform.position;
            add(n.parts, p.x, p.z, "npc");
        }
        for (const c of this.customers) {
            // Khách đang đi chỉ né mềm bằng separation (collider cứng giữa 2 khách
            // đang đi gây kẹt chéo khi vào slot); khách chờ/ăn quỵt mới là vật cản.
            if (c.state === "walk-in" || c.state === "leaving")
                continue;
            const p = c.parts.root.transform.position;
            add(c.parts, p.x, p.z, "customer");
        }
        if (this.area === "street" && this.police) {
            add(this.police, this.policeX, 2.2, "police");
        }
        for (const a of this.remotes.values()) {
            const p = a.parts.root.transform.position;
            add(a.parts, p.x, p.z, "remote");
        }
        return out;
    }
    /** Di chuyển 1 actor có va chạm + trượt dọc vật cản. Trả vị trí mới. */
    actorMove(parts, dx, dz) {
        const p = parts.root.transform.position;
        const dyn = this.dynamicColliders();
        const next = moveWithCollision({ x: p.x, z: p.z }, dx, dz, ACTOR_RADIUS, this.colliders, dyn, this.dynByParts.get(parts) ?? null);
        parts.root.transform.setPosition(next.x, 0, next.z);
        return next;
    }
    /**
     * Chống NPC chồng/xuyên nhau: separation steering — cặp nào gần hơn
     * 2×bán kính cá nhân (0.68m) thì đẩy nhau ra nửa phần chồng, tối đa
     * 2 vòng lặp/frame. Công an/người chơi là điểm cố định (chỉ NPC né).
     * Khách chờ có slot riêng nên sau khi bị đẩy sẽ tự trôi về slot.
     */
    separateNpcs() {
        const actors = this.sepActors;
        actors.length = 0;
        for (const c of this.customers)
            actors.push({ parts: c.parts, fixed: false });
        for (const n of this.npcs) {
            if (n.role !== "cafe-friend")
                actors.push({ parts: n.parts, fixed: false });
        }
        if (actors.length < 2)
            return;
        const MIN = 0.68;
        for (let iter = 0; iter < 2; iter++) {
            let moved = false;
            for (let i = 0; i < actors.length; i++) {
                const pa = actors[i].parts.root.transform.position;
                for (let j = i + 1; j < actors.length; j++) {
                    const pb = actors[j].parts.root.transform.position;
                    let dx = pb.x - pa.x;
                    let dz = pb.z - pa.z;
                    let d = Math.hypot(dx, dz);
                    if (d >= MIN)
                        continue;
                    if (d < 0.001) { // trùng khít: tách theo hướng xác định theo cặp
                        const ang = ((i * 7 + j * 13) % 8) * (Math.PI / 4);
                        dx = Math.cos(ang);
                        dz = Math.sin(ang);
                        d = 0.001;
                    }
                    const push = ((MIN - d) / 2) * 0.9;
                    const ux = dx / d, uz = dz / d;
                    actors[i].parts.root.transform.setPosition(clamp(pa.x - ux * push, -28.5, 28.5), 0, clamp(pa.z - uz * push, -3.2, 9.8));
                    actors[j].parts.root.transform.setPosition(clamp(pb.x + ux * push, -28.5, 28.5), 0, clamp(pb.z + uz * push, -3.2, 9.8));
                    moved = true;
                }
            }
            if (!moved)
                break;
        }
    }
    /** Chiếu điểm click/chạm xuống mặt đất y=0. */
    groundPointAt(clientX, clientY) {
        const canvas = $("game-canvas");
        const rect = canvas.getBoundingClientRect();
        if (rect.width === 0)
            return null;
        const px = (clientX - rect.left) * (canvas.width / rect.width);
        const py = (clientY - rect.top) * (canvas.height / rect.height);
        const ray = this.camera.screenPointToRay(new Vector2(px, py), new Ray());
        if (Math.abs(ray.direction.y) < 1e-5)
            return null;
        const t = -ray.origin.y / ray.direction.y;
        if (t < 0)
            return null;
        return {
            x: ray.origin.x + ray.direction.x * t,
            z: ray.origin.z + ray.direction.z * t,
        };
    }
    /**
     * Chiếu nhân vật remote lên màn hình, tìm người gần điểm click nhất theo
     * đoạn đầu→chân (ngưỡng px lớn hơn trên cảm ứng). Trúng -> mở bảng tương
     * tác neo cạnh điểm click và hủy đích di chuyển; trượt -> false để
     * clickToMove xử lý như cũ.
     */
    openRemoteAt(clientX, clientY) {
        if (!this.remotes.size || !this.camera)
            return false;
        const canvas = $("game-canvas");
        const rect = canvas.getBoundingClientRect();
        const scale = canvas.width > 0 && canvas.clientWidth > 0
            ? canvas.width / canvas.clientWidth : 1;
        const screenOf = (x, y, z) => {
            const out = new Vector3();
            this.camera.worldToScreenPoint(new Vector3(x, y, z), out);
            return { x: rect.left + out.x / scale, y: rect.top + out.y / scale };
        };
        const list = [];
        for (const [id, actor] of this.remotes) {
            const rp = online.players.get(id);
            if (!rp)
                continue;
            const p = actor.parts.root.transform.position;
            list.push({
                name: rp.name,
                presence: { ...rp },
                head: screenOf(p.x, 2.0, p.z),
                feet: screenOf(p.x, 0, p.z),
            });
        }
        const radius = window.matchMedia?.("(pointer: coarse)").matches ? 58 : 46;
        let hit = null;
        if (this.ixMod) {
            hit = this.ixMod.nearestRemoteAt(list, clientX, clientY, radius)?.item ?? null;
        }
        else {
            // Module tương tác chưa nạp xong: tự tính đoạn đầu→chân tại chỗ.
            let best = Infinity;
            for (const item of list) {
                const dx = item.feet.x - item.head.x;
                const dy = item.feet.y - item.head.y;
                const len2 = dx * dx + dy * dy;
                const t = len2 > 0
                    ? Math.max(0, Math.min(1, ((clientX - item.head.x) * dx + (clientY - item.head.y) * dy) / len2))
                    : 0;
                const dist = Math.hypot(clientX - (item.head.x + dx * t), clientY - (item.head.y + dy * t));
                if (dist <= radius && dist < best) {
                    best = dist;
                    hit = item;
                }
            }
        }
        if (!hit)
            return false;
        this.moveTarget = null;
        this.pendingInteract = null;
        const found = hit;
        void this.interact().then((api) => api?.openPlayer(found.name, { x: clientX, y: clientY }, found.presence));
        return true;
    }
    /** Click/chạm: đi tới điểm đất; click khách/NPC/gian thì tới gần + tương tác. */
    clickToMove(clientX, clientY) {
        const ground = this.groundPointAt(clientX, clientY);
        if (!ground)
            return;
        // Ưu tiên tương tác: khách chờ / NPC / gian hàng gần điểm click
        let interact = null;
        let dest = ground;
        const nearActor = (x, z, maxD) => Math.hypot(x - ground.x, z - ground.z) < maxD;
        const cust = this.customers.find((c) => {
            const p = c.parts.root.transform.position;
            return c.state === "waiting" && nearActor(p.x, p.z, 1.1);
        });
        if (cust) {
            const p = cust.parts.root.transform.position;
            dest = { x: p.x, z: p.z + 0.95 };
            interact = () => this.tryServe();
        }
        else if ([...this.streetNpcs.values()].some((a) => {
            const p = a.parts.root.transform.position;
            return nearActor(p.x, p.z, 1.15);
        })) {
            const actor = [...this.streetNpcs.values()].find((a) => {
                const p = a.parts.root.transform.position;
                return nearActor(p.x, p.z, 1.15);
            });
            const p = actor.parts.root.transform.position;
            dest = { x: p.x, z: p.z + 0.95 };
            interact = () => {
                const v = actor.view;
                ui.modal(`🥊 ${esc(v.name)} · Cấp ${v.level}`, `${esc(v.gang)} · vũ khí ${esc(v.weaponName)} · HP ${Math.round(v.maxHp)}<br>` +
                    `Thách đấu đường phố? Thắng được tiền + EXP, thua bị cướp + bị thương. ` +
                    `Đánh lâu ở khu tuần tra công an sẽ can thiệp.`, [{ label: "⚔️ Đánh 1v1", primary: true, fn: () => {
                            void this.streetSend("stNpcChallenge", { payload: { npcId: v.id, groupSize: 1 } });
                        } },
                    { label: "👥 Vây nhóm (3)", fn: () => {
                            void this.streetSend("stNpcChallenge", { payload: { npcId: v.id, groupSize: 3 } });
                        } },
                    { label: "Thôi" }]);
            };
        }
        else if (this.area === "street" && this.streetProps?.parked.some((v) => nearActor(v.x, v.z, Math.max(1.6, (VEHICLE_BY_ID[v.modelId]?.dims[0] ?? 2) * 0.55)))) {
            const v = this.streetProps.parked.find((x) => nearActor(x.x, x.z, Math.max(1.6, (VEHICLE_BY_ID[x.modelId]?.dims[0] ?? 2) * 0.55)));
            dest = { x: v.x, z: v.z + (v.z < 7 ? -1.5 : 1.5) };
            interact = () => { void this.openParkedVehicle(v); };
        }
        else {
            const npc = this.npcs.find((n) => {
                const p = n.parts.root.transform.position;
                return nearActor(p.x, p.z, 1.1);
            });
            if (npc) {
                const p = npc.parts.root.transform.position;
                dest = { x: p.x, z: p.z + 0.95 };
                interact = () => {
                    if (npc.role.startsWith("neighbor:"))
                        ui.openPanel("neighbors");
                    else if (npc.role.startsWith("fighter:"))
                        ui.openPanel("buidoi");
                    else if (npc.role === "market")
                        ui.openPanel("market");
                    else if (npc.role === "fashion")
                        ui.openPanel("fashion");
                    else
                        this.showBubbleAt(p.x, 2.1, p.z, `Chào bạn! Mình là ${npc.name} 👋`, 2200, this.actorAnchor(npc.parts, 2.1));
                };
            }
            else if (this.area === "street") {
                const slot = SLOT_XS.findIndex((x) => nearActor(x, -1.65, 1.7));
                if (slot >= 0) {
                    dest = { x: SLOT_XS[slot], z: -0.35 };
                    interact = () => ui.openPanel("stall");
                }
            }
        }
        dest = nearestFreePoint(dest, ACTOR_RADIUS, this.colliders);
        this.moveTarget = dest;
        this.moveTargetT = 0;
        this.pendingInteract = interact;
        this.showDestMarker(dest);
    }
    showDestMarker(dest) {
        if (!this.destMarker) {
            const scene = this.engine.sceneManager.activeScene;
            const g = scene.createRootEntity("DestMarker");
            const ring = cyl(g, this.engine, "ring", 0.34, 0.34, 0.03, 0, 0.03, 0, [0.2, 0.85, 0.45], 20);
            ring.transform.setScale(1, 1, 0.72);
            const dot = cyl(g, this.engine, "dot", 0.1, 0.1, 0.04, 0, 0.04, 0, [1, 1, 1], 14);
            dot.transform.setScale(1, 1, 0.72);
            this.destMarker = g;
        }
        this.destMarker.isActive = true;
        this.destMarker.transform.setPosition(dest.x, 0, dest.z);
        this.destMarkerT = 0;
    }
    inputVector() {
        let x = 0;
        let z = 0;
        if (this.keys.has("a") || this.keys.has("arrowleft"))
            x -= 1;
        if (this.keys.has("d") || this.keys.has("arrowright"))
            x += 1;
        if (this.keys.has("w") || this.keys.has("arrowup"))
            z -= 1;
        if (this.keys.has("s") || this.keys.has("arrowdown"))
            z += 1;
        if (this.joy.active) {
            x += this.joy.x;
            z += this.joy.y;
        }
        // Gamepad
        try {
            const gp = navigator.getGamepads?.()[0];
            if (gp) {
                const ax = gp.axes[0] ?? 0;
                const ay = gp.axes[1] ?? 0;
                if (Math.abs(ax) > 0.18)
                    x += ax;
                if (Math.abs(ay) > 0.18)
                    z += ay;
                if (gp.buttons[0]?.pressed)
                    this.tryServe();
            }
        }
        catch { /* không có gamepad */ }
        const len = Math.hypot(x, z);
        if (len > 1) {
            x /= len;
            z /= len;
        }
        return { x, z, run: this.keys.has("shift") || len > 0.92 };
    }
    // ---------------- Online ----------------
    connectOnline() {
        const params = new URLSearchParams(location.search);
        const isLocal = location.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
        // Host công khai (https, vd tunnel kèm server cùng origin): mặc định
        // wss cùng host; ?ws= vẫn ghi đè được. GitHub Pages là host tĩnh không
        // có server Go -> vào thẳng offline chơi đơn, không kẹt reconnect.
        const isStaticPages = location.hostname.endsWith(".github.io");
        const sameOrigin = location.protocol === "https:" && !isStaticPages ? `wss://${location.host}/ws` : null;
        // Local: WS cùng origin (server Go chung cổng tĩnh+WS); cổng 8090 là
        // static-serve dev không có WS nên mới trỏ mặc định 8084.
        const localWs = location.port === "8090" ? BALANCE.defaultWs : `ws://${location.host}/ws`;
        const url = params.get("ws") ?? (isLocal ? localWs : sameOrigin);
        // Auto-save bật ngay cả offline (xếp hàng chờ đồng bộ).
        void this.saveCore().then((m) => m.installAutosave()).catch(() => { });
        if (!url) {
            this.setOnlineStatus(false, "Offline — chơi đơn");
            return;
        }
        online.area = this.area;
        online.helloProfile = { level: store.s.level, xp: store.s.xp, selectedTitle: store.s.selectedTitle ?? "" };
        online.outfitCode = encodeOutfit(this.outfit());
        online.connect(url, store.s.name, store.s.appearance.gender === "nu" ? 0 : 1, store.s.token);
    }
    setOnlineStatus(on, note) {
        this.hudCache.delete("hud-status"); // refreshHud ghi lại bản đầy đủ
        $("hud-status").textContent = on ? `🟢 ${i18n.t("online")}` : `🟡 ${note}`;
        $("status-pill").classList.toggle("online", on);
        $("btn-reconnect").classList.toggle("hidden", on);
    }
    wireOnline() {
        online.onStatus = (on, note) => {
            this.setOnlineStatus(on, note);
            if (on)
                ui.toast("🟢 Đã nối server — thấy người chơi khác, chat, xếp hạng, giao dịch được validate!");
        };
        online.onWelcome = (account) => {
            // Tab thứ 2 cùng tài khoản: server cấp vị trí spawn lệch để không
            // chồng khít nhân vật tab kia (thấy nhau ngay khi vào).
            if (online.spawn) {
                this.playerPos = { x: online.spawn.x, z: online.spawn.z };
                this.camX = clamp(this.playerPos.x * 0.88, -21, 21);
            }
            // Đồng bộ + báo xung đột: server là nguồn chân lý tiền/kho khi online.
            const localCash = store.s.cash;
            const localStock = store.totalStock();
            const serverStock = Object.values(account.inventory).reduce((a, b) => a + b, 0);
            const diverged = Math.abs(localCash - account.cash) > 0 || localStock !== serverStock;
            // Lần đầu nối: nếu server còn nguyên 500k + kho rỗng mà local đã chơi,
            // giữ local bằng cách... không tự tạo tiền: vẫn nhận server và báo rõ.
            store.s.cash = account.cash;
            store.s.inventory = { ...account.inventory };
            // Cấp/EXP/danh hiệu: server đã nhận mốc cao hơn từ hello, giờ là chuẩn.
            if (typeof account.level === "number" && account.level >= 1) {
                store.s.level = Math.min(MAX_LEVEL, account.level);
                store.s.xp = Number(account.xp ?? store.s.xp);
                if (account.selectedTitle !== undefined)
                    store.s.selectedTitle = account.selectedTitle;
                if (Array.isArray(account.titleRewards)) {
                    store.s.titleRewardsClaimed = [...new Set([...(store.s.titleRewardsClaimed ?? []), ...account.titleRewards])];
                }
            }
            store.save();
            this.refreshPlayerTitle(true);
            this.refreshHud();
            this.buildCart();
            if (diverged) {
                ui.toast(`🔄 Đồng bộ server: tiền ${fmt(account.cash)}, kho ${serverStock} món (local trước đó ${fmt(localCash)}/${localStock} món). Server là nguồn chân lý khi online.`, 6000);
            }
            void online.social("coupleInfo").then((res) => {
                this.couplePartner = String(res?.partner ?? "");
            });
            void online.social("guildInfo").then((res) => {
                this.guildWelfare = Number(res?.welfarePct ?? 0);
            });
            // Bang hội: summary của mình + mọi người online (cờ/nhãn/chat chip),
            // NPC đường phố của khu, cấp kinh công/HUD theo cấp server.
            void online.social("gdPresence", { payload: {} }).then((res) => {
                const summaries = res?.summaries ?? {};
                for (const [name, raw] of Object.entries(summaries)) {
                    const sum = sanitizeGuildSummary(raw);
                    if (sum)
                        this.guildByName.set(name, sum);
                }
                this.myGuild = this.guildByName.get(store.s.name) ?? null;
                this.refreshMyGuild();
            });
            void this.refreshMyPet();
            this.qg.setLevel(store.s.level);
            this.streetHud?.setLevel(store.s.level);
            this.streetRefreshAt = 0;
            void this.refreshStreetNpcs();
            void ui.refreshSocial();
            // Auto-load bản save mới nhất từ server + bật auto-save realtime
            // (tab/máy khác thay đổi tự cập nhật qua push, không reload).
            void this.saveCore().then(async (m) => {
                m.installAutosave();
                await m.pullSave();
                this.refreshHud();
                this.refreshPlayerTitle(true);
                this.buildCart();
            }).catch(() => { });
        };
        online.onChat = (name, text, meta) => {
            if (name) {
                const t = titleById(meta?.titleId);
                const prefix = t ? `${t.icon} ` : meta?.level ? `Lv${meta.level} ` : "";
                this.addChat("world", `${prefix}${name}`, text);
            }
            const remote = (meta?.fromId ? [...this.remotes.entries()].find(([id]) => id === meta.fromId) : undefined) ??
                [...this.remotes.entries()].find(([, r]) => r.label.textContent?.includes(name));
            if (remote)
                this.showBubbleAt(remote[1].tx, 2.1, remote[1].tz, text.slice(0, 40), 2600, this.actorAnchor(remote[1].parts, 2.1), text.trim().length <= 2 ? "emote" : "");
        };
        online.onSocial = (msg) => this.handleSocialEvent(msg);
    }
    handleSocialEvent(msg) {
        // Player Interaction Pro xử lý trước: popup giao dịch/PvP/kết bạn/quà/emote.
        if (this.ixApi?.handlePush(msg))
            return;
        // Hòm đồ + bang hội: presence/cờ/chat/thông báo.
        this.invApi?.handlePush(msg);
        const evName = String(msg.event ?? "");
        if (evName === "gdChat") {
            const sum = sanitizeGuildSummary(msg.guildSummary);
            if (sum && msg.from)
                this.guildByName.set(String(msg.from), sum);
            this.addChat("guild", String(msg.from ?? ""), String(msg.text ?? ""));
            this.guildApi?.handlePush(msg);
            return;
        }
        if (this.guildApi?.handlePush(msg)) {
            if (evName === "gdPresence" || evName === "gdFlagChanged") {
                const sum = sanitizeGuildSummary(msg.guildSummary);
                if (msg.name) {
                    if (sum)
                        this.guildByName.set(String(msg.name), sum);
                    else
                        this.guildByName.delete(String(msg.name));
                }
                if (String(msg.name ?? "") === store.s.name) {
                    this.myGuild = sum;
                    this.refreshMyGuild();
                }
                for (const actor of this.remotes.values())
                    actor.labelKey = "";
            }
            return;
        }
        if (evName === "stPvpState") {
            const last = msg.last ?? {};
            const foe = msg.foe ?? {};
            const ko = Boolean(last.ko ?? msg.ko);
            ui.toast(ko
                ? `🥊 Bị ${String(foe.name ?? "người chơi")} hạ KO trên phố! Mất ${fmt(Number(last.robbed ?? 0))}`
                : `🥊 ${String(foe.name ?? "Người chơi")} vừa đánh bạn -${Number(last.dmg ?? 0)} HP`, 4200);
            this.spawnVfx(ko ? "pvp-ko" : "pvp-hit", this.playerPos.x, 1.1, this.playerPos.z);
            if (ko)
                void this.syncAccountFromServer();
            return;
        }
        if (evName === "invPresence")
            return; // snapshot kế tiếp cập nhật outfit/trang bị
        const event = String(msg.event ?? "");
        const from = String(msg.from ?? "");
        switch (event) {
            case "chat": {
                const channel = String(msg.channel ?? "world");
                this.addChat(channel, from, String(msg.text ?? ""));
                if (channel === "dm")
                    ui.toast(`💬 ${from} nhắn riêng cho bạn`);
                break;
            }
            case "guildChat":
                this.addChat("guild", from, String(msg.text ?? ""));
                break;
            case "friendRequest":
                ui.toast(`👥 ${from} muốn kết bạn! Vào Xã hội → Bạn bè để nhận.`, 5000);
                $("social-badge").classList.remove("hidden");
                break;
            case "notification":
                ui.toast(`🔔 ${String(msg.text ?? "")}`, 5000);
                break;
            case "mail":
                ui.toast(`✉️ Thư mới từ ${from}! Vào Xã hội → Hộp thư.`, 5000);
                $("social-badge").classList.remove("hidden");
                void ui.refreshSocial();
                break;
            case "couplePropose":
                ui.modal("💌 Lời tỏ tình", `<b>${esc(from)}</b> tỏ tình với bạn giữa phố hàng rong! Đồng ý ghép đôi không?`, [{ label: "Từ chối", fn: () => { void online.social("coupleRespond", { accept: false }); } },
                    { label: "Đồng ý 💕", primary: true, fn: () => {
                            void online.social("coupleRespond", { accept: true }).then(() => {
                                this.couplePartner = from;
                                this.confetti();
                                ui.toast(`💕 Bạn và ${from} đã thành cặp đôi!`);
                            });
                        } }]);
                break;
            case "tease":
                ui.toast(`😜 ${from} trêu bạn: "Bán chậm thôi, để người ta còn có khách chứ!"`, 4500);
                break;
            case "rpsChallenge":
                ui.toast(`✂️ ${from} thách oẳn tù tì cược ${fmt(Number(msg.bet ?? 0))}! Vào Xã hội → PvP ra chiêu đáp lại.`, 6000);
                break;
            case "rpsResult": {
                const result = Number(msg.result ?? 0);
                const opp = String(msg.opponent ?? "");
                ui.modal("✂️ Oẳn tù tì PvP", `Bạn ra <b>${OAN_LABEL[Number(msg.myChoice ?? 0)]}</b> · ${esc(opp)} ra <b>${OAN_LABEL[Number(msg.oppChoice ?? 0)]}</b><br>` +
                    (result > 0 ? `🏆 Bạn thắng ${fmt(Number(msg.bet ?? 0))}!` : result < 0 ? `😵 Bạn thua ${fmt(Number(msg.bet ?? 0))}.` : "🤝 Hòa!"), [{ label: "OK", primary: true }]);
                if (result > 0) {
                    audio.happy();
                    this.confetti();
                }
                void this.syncAccountFromServer();
                break;
            }
            case "battleChallenge":
                ui.toast(`🐟 ${from} thách đấu Bụi Đời PvP! Vào Xã hội → PvP bấm sẵn sàng.`, 6000);
                break;
            case "battleResult": {
                const win = Boolean(msg.win);
                const log = msg.log ?? [];
                ui.modal(`🐟 Bụi Đời PvP vs ${esc(String(msg.opponent ?? ""))}`, `<div class="log-box">${log.map(esc).join("<br>")}</div>` +
                    (win ? `<p style="margin-top:8px">🏆 Thắng! Nhận ${fmt(Number(msg.reward ?? 0))} + danh tiếng.</p>` : "<p style='margin-top:8px'>😵 Thua trận này, mặc thêm đồ xịn rồi phục thù!</p>"), [{ label: "OK", primary: true }]);
                if (win) {
                    store.s.totals.battleWins++;
                    store.save();
                    audio.happy();
                    this.confetti();
                }
                void this.syncAccountFromServer();
                break;
            }
            case "feed":
                this.addChat("world", "", `📰 ${from} ${String(msg.text ?? "")}`, true);
                break;
            default:
                break;
        }
    }
    /** Sau giao dịch xã hội làm đổi tiền/kho phía server: kéo account về đồng bộ. */
    async syncAccountFromServer() {
        // Server trả account trong txResult; với social, dùng tx earn 0 để lấy số dư chuẩn.
        if (!online.connected)
            return;
        const res = await online.tx("earn", "", 0, 0);
        if (res.cash >= 0) {
            store.s.cash = res.cash;
            store.s.inventory = { ...res.inventory };
            store.save();
            this.refreshHud();
        }
    }
    /**
     * Giao dịch tiền/kho: online gửi ý định cho server validate rồi áp kết quả;
     * offline áp local. Trả true nếu thành công.
     */
    async transact(kind, label, amount, itemId = "", qtyDelta = 0) {
        if (online.connected && navigator.onLine) {
            const serverKind = kind === "buy" || kind === "sell" || kind === "gift" ? kind
                : amount < 0 ? "spend" : "earn";
            const qty = Math.abs(qtyDelta) || 1;
            const res = await online.tx(serverKind, itemId, qty, Math.abs(amount));
            if (!res.ok) {
                ui.toast(`🚫 Server từ chối giao dịch (${res.reason}). Tiền/kho giữ nguyên.`);
                return false;
            }
            // Áp lịch sử + thống kê local, tiền/kho lấy chuẩn server.
            const beforeCash = store.s.cash;
            const prevLevel = store.s.level;
            store.s.cash = res.cash;
            store.s.inventory = { ...res.inventory };
            if (typeof res.level === "number" && res.level >= 1) {
                store.s.level = Math.min(MAX_LEVEL, res.level);
                store.s.xp = Number(res.xp ?? store.s.xp);
            }
            if (kind === "sell") {
                store.s.today.revenue += amount;
                store.s.totals.revenue += amount;
            }
            if (kind === "buy")
                store.s.today.purchase += -amount;
            if (["rent", "fine", "baoke", "transport"].includes(kind))
                store.s.today.operating += -amount;
            store.s.history.unshift({ t: Date.now(), day: store.s.day, kind, label, amount: res.cash - beforeCash, itemId: itemId || undefined, qty: qtyDelta || undefined });
            if (store.s.history.length > 200)
                store.s.history.length = 200;
            store.save();
            this.refreshHud();
            this.saveSoon("tx:" + kind); // auto-save ngay, không nút lưu
            this.notifyLevelUp(prevLevel);
            return true;
        }
        const ok = store.applyTx(kind, label, amount, itemId || undefined, qtyDelta);
        if (ok) {
            this.refreshHud();
            const serverKind = kind === "buy" || kind === "sell" || kind === "gift" ? kind
                : amount < 0 ? "spend" : "earn";
            void this.saveCore().then((m) => {
                m.enqueueOfflineTx({ kind, serverKind, label, amount, itemId, qtyDelta });
                m.saveSoon("tx-offline:" + kind);
            }).catch(() => { });
        }
        return ok;
    }
    // ---------------- Khách hàng ----------------
    sellableItems() {
        return store.s.shelf.filter((id) => store.stock(id) > 0);
    }
    spawnCustomer(forceKind, forceItem) {
        if (this.area !== "street" || !store.s.stallOpen)
            return null;
        const kind = forceKind ?? rollCustomerKind(store.s.reputation);
        const profile = CUSTOMER_PROFILES[kind];
        // Chọn món: 72% món đang bày có kho, còn lại món đã mở khóa bất kỳ (gợi ý nhập thêm)
        const sellable = this.sellableItems();
        let itemId = forceItem ?? "";
        if (!itemId) {
            if (sellable.length && Math.random() < 0.72) {
                // Nắng gắt tăng cầu đồ uống/kem
                const cold = sellable.filter((id) => ["nuoc-mia", "tra-da", "kem-chuoi", "nuoc-cam", "sinh-to-bo", "che-dau-xanh"].includes(id));
                itemId = store.s.weather === "nang-gat" && cold.length && Math.random() < 0.6 ? pick(cold) : pick(sellable);
            }
            else {
                const unlocked = GOODS.filter((g) => store.s.level >= g.unlockLevel);
                itemId = pick(unlocked).id;
            }
        }
        const fromLeft = Math.random() < 0.5;
        const startX = fromLeft ? -29 : 29;
        const stallX = store.s.stallSlot >= 0 ? SLOT_XS[store.s.stallSlot] : this.playerPos.x;
        // Slot xếp hàng riêng từng khách (không 2 khách cùng tọa độ đích):
        // hàng trước 5 chỗ z=0.85, hàng sau 4 chỗ z=1.7 lệch nửa bước, đông
        // hơn nữa thêm hàng z=2.55/3.4. Cách nhau 0.75m > 2×bán kính cá nhân.
        const taken = new Set(this.customers.map((c) => c.slotIdx));
        let slotIdx = 0;
        while (taken.has(slotIdx))
            slotIdx++;
        const slotRow = Math.floor(slotIdx / 5);
        const slotCol = slotIdx % 5;
        const slotX = clamp(stallX + (slotCol - 2) * 0.75 + (slotRow % 2) * 0.375, -28, 28);
        const slotZ = 0.85 + slotRow * 0.85;
        const targetX = slotX;
        const scene = this.engine.sceneManager.activeScene;
        const isKid = kind === "Normal" && Math.random() < 0.18;
        const outfit = kind === "VIP"
            ? { modelId: Math.random() < 0.5 ? "doanh-nhan-nam" : "doanh-nhan-nu", shirt: -1, hair: -1, hat: "" }
            : isKid
                ? { modelId: Math.random() < 0.5 ? "be-trai" : "be-gai", shirt: -1, hair: -1, hat: "" }
                : this.customerBag.next();
        const parts = buildCharacterModel(this.engine, scene.createRootEntity("Customer"), outfit).parts;
        void profile.scale;
        const z = rand(0.4, 2.4);
        parts.root.transform.setPosition(startX, 0, z);
        const bubble = document.createElement("div");
        bubble.className = `bubble${kind === "VIP" ? " vip" : ""}`;
        bubble.style.display = "none";
        $("bubbles").appendChild(bubble);
        const patienceMul = store.s.decors.includes("den-long") ? 1.25 : store.s.decors.includes("ghe-nhua") ? 1.1 : 1;
        const customer = {
            parts, kind, itemId, qty: profile.qty,
            patience: profile.patienceSec * patienceMul, patienceMax: profile.patienceSec * patienceMul,
            state: "walk-in", targetX, speed: rand(1.7, 2.4), bubble, bubbleBar: null, bubbleKey: "",
            slotIdx, slotX, slotZ, bargainOffered: false, oweAmount: 0, bubbleT: 0,
        };
        this.customers.push(customer);
        return customer;
    }
    customerBubbleHtml(c) {
        const g = GOOD_BY_ID[c.itemId];
        const pct = clamp((c.patience / c.patienceMax) * 100, 0, 100);
        const color = pct > 50 ? "#37b24d" : pct > 25 ? "#f59f00" : "#e03131";
        const icon = goodIconHtml(g, "", "icon");
        return `${icon}<span>${g.name}${c.qty > 1 ? ` ×${c.qty}` : ""}<br>
      <span class="patience"><i style="width:${pct}%;background:${color}"></i></span></span>`;
    }
    nearestWaitingCustomer() {
        let best = null;
        let bestDist = 3.4;
        for (const c of this.customers) {
            if (c.state !== "waiting")
                continue;
            const p = c.parts.root.transform.position;
            const d = Math.hypot(p.x - this.playerPos.x, p.z - this.playerPos.z);
            if (d < bestDist) {
                bestDist = d;
                best = c;
            }
        }
        return best;
    }
    tryServe() {
        if (!this.started || this.serving || ui.modalOpen() || ui.panelOpen())
            return;
        // Đuổi khách ăn quỵt: chạm gần là thu tiền (xử lý trong update), nút BÁN cũng bắt được
        const runner = this.customers.find((c) => c.state === "running");
        if (runner) {
            const p = runner.parts.root.transform.position;
            if (Math.hypot(p.x - this.playerPos.x, p.z - this.playerPos.z) < 2.2) {
                void this.catchRunner(runner);
                return;
            }
        }
        const c = this.nearestWaitingCustomer();
        if (!c) {
            ui.toast(this.area !== "street" ? "Khách chỉ ghé ở Khu phố. Về khu phố bán hàng nhé!" : "Chưa có khách nào chờ gần bạn. Lại gần khách có bong bóng món ăn rồi bấm BÁN!");
            return;
        }
        const g = GOOD_BY_ID[c.itemId];
        if (store.stock(c.itemId) < c.qty) {
            ui.toast(`😅 Hết ${g.name} rồi! Qua Chợ đầu mối nhập thêm (khách đang chờ ${Math.ceil(c.patience)}s).`, 3800);
            setAnim(c.parts, "Sad", this.time, 1.2);
            return;
        }
        if (store.s.health <= 0) {
            ui.toast("🥵 Kiệt sức rồi! Qua quán cà phê nghỉ ngơi hoặc chờ qua ngày mới.");
            return;
        }
        const profile = CUSTOMER_PROFILES[c.kind];
        if (c.kind === "Bargain" && !c.bargainOffered && Math.random() < profile.bargainRate) {
            c.bargainOffered = true;
            const price = store.sellPrice(c.itemId) * c.qty;
            ui.modal("🙏 Khách mặc cả", `"${pick(profile.lines)}"<br>Giá hiện tại <b>${fmt(price)}</b>, khách xin bớt 20% còn <b>${fmt(price * 0.8)}</b>.`, [{ label: "Không bớt", fn: () => {
                        if (Math.random() < 0.45) {
                            this.customerLeave(c, "Thôi để tui qua sạp bên kia vậy!");
                        }
                        else {
                            ui.toast("Khách gật đầu mua giá gốc.");
                            this.beginServe(c, false);
                        }
                    } },
                { label: "Bớt 20% cho vui", primary: true, fn: () => this.beginServe(c, true) }]);
            return;
        }
        this.beginServe(c, false);
    }
    beginServe(c, bargainAccepted) {
        const g = GOOD_BY_ID[c.itemId];
        const tier = BALANCE.priceTiers[store.s.priceTier];
        if (Math.random() > buyChance(c.kind, tier.buyChance) && c.kind !== "VIP") {
            this.customerLeave(c, store.s.priceTier === 2 ? "Giá chát quá, tui đi chỗ khác!" : "Thôi, để bữa khác vậy.");
            return;
        }
        const dur = g.serveSec / store.stallTierDef().serveMul * (store.s.health < 15 ? 1.5 : 1);
        this.serving = { customer: c, t: 0, dur };
        setAnim(this.player, "Shop", this.time, dur + 0.2);
        c.bargainAccepted = bargainAccepted;
    }
    async finishServe(c) {
        const g = GOOD_BY_ID[c.itemId];
        const bargainAccepted = Boolean(c.bargainAccepted);
        const amount = paymentFor(c.kind, store.sellPrice(c.itemId), c.qty, bargainAccepted);
        // Ăn quỵt?
        if (Math.random() < CUSTOMER_PROFILES[c.kind].runRate) {
            c.state = "running";
            c.oweAmount = amount;
            c.bubble.innerHTML = "🏃💨 Ăn quỵt! Đuổi theo!";
            ui.toast(`🏃 Khách ăn quỵt ${fmt(amount)} bỏ chạy! Đuổi theo chạm vào để thu tiền!`, 4200);
            audio.whistle();
            haptic(80);
            return;
        }
        const ok = await this.transact("sell", `Bán ${g.name} ×${c.qty} cho ${CUSTOMER_PROFILES[c.kind].label}`, amount, c.itemId, -c.qty);
        if (!ok) {
            this.customerLeave(c, "Ủa, hết hàng hả chủ quán?");
            return;
        }
        this.combo = this.comboTimer > 0 ? this.combo + 1 : 1;
        this.comboTimer = 6;
        const comboBonus = this.combo >= 3 ? Math.round(amount * 0.05 * Math.min(5, this.combo)) : 0;
        if (comboBonus > 0)
            await this.transact("earn", `Thưởng combo ×${this.combo}`, comboBonus);
        store.s.today.served++;
        store.s.today.items += c.qty;
        store.s.totals.served++;
        store.s.health = Math.max(0, store.s.health - 1.2);
        store.s.reputation += c.kind === "VIP" ? 3 : 1;
        const prevLevel = store.s.level;
        if (!online.connected)
            store.addXp(7 * c.qty + (c.kind === "VIP" ? 7 : 0));
        store.save();
        const p = c.parts.root.transform.position;
        this.floatMoney(p.x, 2.0, p.z, `+${fmt(amount + comboBonus)}${this.combo >= 2 ? ` 🔥×${this.combo}` : ""}`);
        this.showBubbleAt(p.x, 2.2, p.z, pick(CUSTOMER_PROFILES[c.kind].thanks), 1900, this.actorAnchor(c.parts, 2.2));
        setAnim(c.parts, "Happy", this.time, 1.4);
        setAnim(this.player, "Happy", this.time, 0.9);
        audio.ting();
        haptic(25);
        this.notifyLevelUp(prevLevel);
        this.checkAchievements();
        this.customerLeave(c);
        this.refreshHud();
        this.buildCart();
    }
    async catchRunner(c) {
        const reward = Math.round(c.oweAmount * 0.5);
        await this.transact("earn", "Thu tiền khách ăn quỵt + thưởng", c.oweAmount + reward);
        store.s.reputation += 2;
        store.save();
        ui.toast(`💪 Bắt được khách ăn quỵt! Thu ${fmt(c.oweAmount)} + thưởng ${fmt(reward)}.`);
        audio.coin();
        haptic(60);
        this.floatMoney(this.playerPos.x, 2.1, this.playerPos.z, `+${fmt(c.oweAmount + reward)}`);
        this.removeCustomer(c);
        this.refreshHud();
    }
    customerLeave(c, line) {
        if (line) {
            const p = c.parts.root.transform.position;
            this.showBubbleAt(p.x, 2.1, p.z, line, 2100, this.actorAnchor(c.parts, 2.1));
            setAnim(c.parts, "Sad", this.time, 1.2);
        }
        c.state = "leaving";
        c.bubble.style.display = "none";
    }
    removeCustomer(c) {
        c.parts.root.destroy();
        c.bubble.remove();
        this.customers = this.customers.filter((x) => x !== c);
        if (this.serving?.customer === c)
            this.serving = null;
    }
    toggleSpread() {
        store.s.spread = !store.s.spread;
        store.save();
        this.refreshShelf();
        this.refreshActionLabels();
        ui.toast(store.s.spread
            ? "🧺 Bày rộng lấn vỉa hè: khách đông hơn nhưng công an tới là phải DỌN kịp!"
            : "🧺 Đã dọn gọn vào trong, an toàn trước công an.");
        audio.pop();
    }
    raoHang() {
        if (this.raoCooldown > 0) {
            ui.toast(`📣 Loa đang hồi chiêu ${Math.ceil(this.raoCooldown)}s…`);
            return;
        }
        const cdMul = store.s.decors.includes("loa-rao") ? 0.6 : 1;
        this.raoCooldown = BALANCE.raoCooldownSec * cdMul;
        store.s.today.rao++;
        store.save();
        audio.rao();
        haptic(40);
        setAnim(this.player, "Wave", this.time, 1.6);
        const lines = [
            "Ai kem chuối, bắp luộc, bánh mì nóng hổi hông…!",
            "Hàng ngon giá rẻ đây bà con ơi, ghé vô ghé vô!",
            "Trà đá, nước mía mát lạnh giải khát đây…!",
        ];
        this.showBubbleAt(this.playerPos.x, 2.3, this.playerPos.z, `📣 ${pick(lines)}`, 4200, this.playerAnchor(2.3));
        // Hút khách đang chờ/đi qua gần hàng xóm về phía mình + gọi thêm khách
        let attracted = 0;
        for (const c of this.customers) {
            if (c.state === "walk-in" || c.state === "waiting") {
                const stallX = store.s.stallSlot >= 0 ? SLOT_XS[store.s.stallSlot] : this.playerPos.x;
                c.targetX = clamp(stallX + rand(-1.6, 1.6), -28, 28);
                if (c.state === "waiting")
                    c.state = "walk-in";
                attracted++;
            }
        }
        const extra = 1 + Math.floor(Math.random() * 2);
        for (let i = 0; i < extra; i++)
            this.spawnCustomer();
        ui.toast(`📣 Rao vang phố! ${attracted} khách quay đầu ghé gian bạn, thêm ${extra} khách mới kéo tới.`);
        // Hàng xóm phản ứng
        const neighbor = pick(NEIGHBORS);
        window.setTimeout(() => ui.toast(`🏘️ ${neighbor.name}: "${pick(neighbor.tease)}"`, 3600), 1600);
    }
    async policeFine() {
        if (this.fining)
            return;
        this.fining = true;
        store.s.spread = false;
        const fine = BALANCE.policeFineBase + store.s.day * 5000;
        const paid = Math.min(fine, store.s.cash);
        await this.transact("fine", "Phạt bày bán lấn vỉa hè", -paid);
        store.s.reputation = Math.max(0, store.s.reputation - 8);
        store.save();
        this.refreshShelf();
        this.refreshActionLabels();
        audio.fine();
        haptic(120);
        ui.modal("👮 Công an nhắc nhở", `"Bày hàng lấn hết vỉa hè rồi đó! Phạt <b>${fmt(paid)}</b>, lần sau nhớ dọn gọn khi thấy công an tuần tra nhé."<br>
       <span class="muted">Danh tiếng −8. Bấm nút DỌN HÀNG khi công an tới gần để né phạt.</span>`, [{ label: "Dạ, em rút kinh nghiệm", primary: true }]);
        this.refreshHud();
        this.fining = false;
    }
    baoKeEvent() {
        if (this.time < this.baoKeUntil || ui.modalOpen())
            return;
        this.baoKeUntil = this.time + 240;
        const fee = BALANCE.baoKeFeeBase + store.s.level * 5000;
        audio.hit();
        ui.modal("🕶️ Dân anh chị ghé thăm", `"Ê chủ quán, khu này anh bảo kê. Mỗi ngày đóng <b>${fmt(fee)}</b> thì yên ổn buôn bán, không thì… khách tự nhiên vắng đó."`, [{ label: `Đóng ${fmt(fee)} cho yên`, primary: true, fn: () => {
                    void this.transact("baoke", "Tiền bảo kê", -Math.min(fee, store.s.cash)).then(() => {
                        ui.toast("🕶️ Anh chị gật đầu: \"Biết điều đấy.\" Hôm nay yên ổn.");
                        this.refreshHud();
                    });
                } },
            { label: "Đuổi khéo", fn: () => {
                    const successChance = 0.45 + store.s.reputation / 400 + store.damage / 200;
                    if (Math.random() < successChance) {
                        store.s.reputation += 6;
                        store.save();
                        ui.toast("💪 Bạn đuổi khéo thành công! Hàng xóm nể phục, danh tiếng +6.");
                        audio.happy();
                    }
                    else {
                        store.s.reputation = Math.max(0, store.s.reputation - 5);
                        store.save();
                        ui.toast("😤 Anh chị quậy một trận, khách sợ bỏ đi một lúc. Danh tiếng −5.", 4500);
                        for (const c of [...this.customers])
                            if (c.state === "waiting")
                                this.customerLeave(c, "Thôi tui đi chỗ khác…");
                        audio.sad();
                    }
                    this.refreshHud();
                } }]);
    }
    neighborRaoEvent() {
        const neighbor = pick(NEIGHBORS);
        ui.toast(`📣 ${neighbor.name} rao hàng phá chợ: "${pick(neighbor.lines)}"`, 4000);
        // Một khách đang chờ bị hút qua hàng xóm
        const waiting = this.customers.filter((c) => c.state === "waiting");
        if (waiting.length && Math.random() < 0.6) {
            this.customerLeave(pick(waiting), "Qua bên kia xem thử coi…");
        }
    }
    async endDay() {
        const s = store.s;
        const rent = s.stallSlot >= 0 ? store.district().rentPerDay : 0;
        if (rent > 0)
            await this.transact("rent", `Thuê mặt bằng ${store.district().name}`, -Math.min(rent, s.cash));
        const goal = this.goalRevenue();
        const metGoal = s.today.revenue >= goal;
        if (metGoal) {
            await this.transact("earn", "Thưởng đạt mục tiêu doanh thu ngày", 50000);
            store.s.reputation += 5;
        }
        const summary = `<div class="stat-grid">
      <div class="stat-box"><b>${fmt(s.today.revenue)}</b>Doanh thu</div>
      <div class="stat-box"><b>${fmt(s.today.purchase)}</b>Nhập hàng</div>
      <div class="stat-box"><b>${fmt(s.today.operating)}</b>Vận hành (thuê/phạt)</div>
      <div class="stat-box"><b>${fmt(store.dailyProfit())}</b>Lợi nhuận</div>
      <div class="stat-box"><b>${s.today.served}</b>Khách phục vụ</div>
      <div class="stat-box"><b>${s.today.lost}</b>Khách bỏ đi</div>
      </div>
      <p style="margin-top:10px">${metGoal
            ? `🎯 Đạt mục tiêu ${fmt(goal)}! Thưởng 50.000đ + 5 danh tiếng.`
            : `🎯 Chưa đạt mục tiêu ${fmt(goal)}. Mai cố lên nhé!`}</p>`;
        // Qua ngày mới
        s.day++;
        s.today = { revenue: 0, purchase: 0, operating: 0, served: 0, items: 0, rao: 0, lost: 0 };
        s.health = store.healthMax;
        store.rollMarket();
        store.rollWeather();
        if (!online.connected)
            this.dayT = 0;
        this.baoKeUntil = 0;
        store.save();
        void idbSet("save", store.s);
        ui.modal(`🌙 Tổng kết ngày ${s.day - 1}`, summary +
            `<p class="muted" style="margin-top:8px">Ngày ${s.day}: ${this.weatherLabel()} · mục tiêu ${fmt(this.goalRevenue())} · giá chợ đã biến động mới.</p>`, [{ label: `Bắt đầu ngày ${s.day} 🌅`, primary: true }]);
        audio.happy();
        this.refreshHud();
    }
    checkAchievements() {
        for (const a of ACHIEVEMENTS) {
            if (store.s.achievementsClaimed.includes(a.id))
                continue;
            if (this.api().achievementProgress(a.metric) >= a.target) {
                ui.toast(`🏅 Đạt thành tựu "${a.name}"! Vào Nhiệm vụ nhận ${fmt(a.rewardCash)}.`, 4500);
            }
        }
    }
    weddingParty() {
        this.switchArea("cafe");
        this.confetti();
        audio.happy();
        setAnim(this.player, "Victory", this.time, 3);
        ui.toast("🎉 Tiệc cưới mini ở quán cà phê! Bạn bè gửi quà mừng, pháo giấy tung bay!", 5200);
        void this.transact("earn", "Quà mừng cưới từ bạn bè", 30000);
        if (online.connected)
            void online.social("feedPost", { text: "vừa tổ chức tiệc cưới mini ở quán cà phê! 🎉💕" });
    }
    confetti() {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
            return;
        const colors = ["#e8572a", "#ffd43b", "#37b24d", "#4dabf7", "#f783ac"];
        for (let i = 0; i < 42; i++) {
            const el = document.createElement("div");
            el.className = "confetti";
            el.style.left = `${rand(4, 96)}vw`;
            el.style.top = "-16px";
            el.style.background = pick(colors);
            el.style.animationDelay = `${rand(0, 0.7)}s`;
            $("bubbles").appendChild(el);
            window.setTimeout(() => el.remove(), 3400);
        }
    }
    /**
     * Lòng đường + xe đâm: nhân vật đi xuống đường được (WALK_BOUNDS mở tới
     * vỉa hè bên kia z=10.2); xe máy 2 làn (z=5.6/8.8) là collider chuyển
     * động — đâm trúng thì văng về phía vỉa hè, choáng khóa di chuyển,
     * trừ tiền thuốc/phạt qua transact (online server validate, không âm),
     * bất tử trafficInvulnSec tránh trừ liên tục. Xe gần người giữa đường
     * bấm còi cảnh báo. Khách/NPC không xuống đường nên không bị đâm oan.
     */
    /** Lên/xuống xe ngay trên phố index: xe đang dùng từ gara (vehicleMirror
     *  đồng bộ từ vehicles.html/server). Chưa có xe -> hướng sang gara mua. */
    // ---------- Thú cưng 1-200 (pet_pro.go, server validate) ----------
    async petSend(action, payload = {}) {
        if (!online.connected) {
            ui.toast("🐾 Thú cưng cần online — server giữ cấp/tiền/chỉ số", 3600);
            return null;
        }
        const res = await online.social(action, { payload });
        if (!res) {
            ui.toast("⚠️ Server không trả lời, thử lại nhé", 2600);
            return null;
        }
        if (res.ok === false) {
            const labels = {
                insufficient_cash: "💸 Không đủ tiền", level_too_low: "🔒 Cấp chưa đủ",
                pet_slots_full: "🐾 Đã đủ 6 thú cưng", cooldown: "⏳ Chờ một chút rồi chăm tiếp",
                starter_claimed: "🐾 Đã nhận thú khởi đầu rồi", max_level: "👑 Thú đã cấp 200 tối đa",
                already_unlocked: "✅ Kỹ năng đã mở", species_not_allowed: "🚫 Loài này không học được kỹ năng đó",
                invalid_name: "✏️ Tên thú chưa hợp lệ", rate_limit: "⏳ Thao tác quá nhanh",
            };
            ui.toast(labels[String(res.reason ?? "")] ?? `Không được: ${String(res.reason ?? "")}`, 3200);
            return res;
        }
        if (typeof res.cash === "number") {
            store.s.cash = res.cash;
            this.refreshHud();
        }
        if (res.bonuses && typeof res.bonuses === "object") {
            this.petBonuses = res.bonuses;
        }
        if (typeof res.presence === "string")
            this.setMyPetCode(res.presence);
        return res;
    }
    /** Dựng/gỡ thú đi theo của mình theo mã presence server trả. */
    setMyPetCode(code) {
        if (code === this.myPetCode && (code === "" || this.myPet))
            return;
        this.myPetCode = code;
        if (this.myPet) {
            this.myPet.dispose();
            this.myPet = null;
        }
        if (this.myPetLabel) {
            this.myPetLabel.remove();
            this.myPetLabel = null;
        }
        if (!code)
            return;
        const scene = this.engine.sceneManager.activeScene;
        const { pet, instance } = buildPetFromCode(this.engine, scene.createRootEntity("MyPet"), code, this.quality > 0);
        this.myPet = pet;
        this.myPetPos = { x: this.playerPos.x - 0.9, z: this.playerPos.z + 0.5 };
        pet.root.transform.setPosition(this.myPetPos.x, 0, this.myPetPos.z);
        const def = PET_BY_ID[instance.speciesId];
        this.myPetLabel = this.makeLabel(`${def?.emoji ?? "🐾"} ${instance.name || def?.name || "Thú cưng"} Lv${instance.level}`);
        this.testHooks.myPet = code;
    }
    async refreshMyPet() {
        const res = await this.petSend("petState");
        if (res?.ok && typeof res.presence === "string")
            this.setMyPetCode(res.presence);
    }
    /** Thú đi theo: bám sau lưng lệch trái, chạy đuổi khi xa, bay theo kinh công. */
    updateMyPet(dt) {
        if (!this.myPet)
            return;
        const back = 0.95;
        const tx = this.playerPos.x - Math.sin(this.playerYaw) * back - Math.cos(this.playerYaw) * 0.55;
        const tz = this.playerPos.z - Math.cos(this.playerYaw) * back + Math.sin(this.playerYaw) * 0.55;
        const dx = tx - this.myPetPos.x;
        const dz = tz - this.myPetPos.z;
        const dist = Math.hypot(dx, dz);
        let speed = 0;
        if (dist > 6) {
            this.myPetPos = { x: tx, z: tz };
        }
        else if (dist > 0.12) {
            speed = Math.min(6.5, dist * 3.2);
            this.myPetPos.x += (dx / dist) * Math.min(dist, speed * dt);
            this.myPetPos.z += (dz / dist) * Math.min(dist, speed * dt);
            const wantYaw = Math.atan2(dx, dz);
            let d = wantYaw - this.myPetYaw;
            while (d > Math.PI)
                d -= Math.PI * 2;
            while (d < -Math.PI)
                d += Math.PI * 2;
            this.myPetYaw += d * Math.min(1, dt * 10);
        }
        const flying = this.qg.y > 0.3;
        const py = flying ? this.qg.y : 0;
        this.myPet.root.transform.setPosition(this.myPetPos.x, py, this.myPetPos.z);
        this.myPet.root.transform.setRotation(0, (this.myPetYaw * 180) / Math.PI, 0);
        this.myPet.setDetail(this.quality > 0);
        this.myPet.update(dt, this.time, speed, flying);
        if (this.myPetLabel) {
            this.myPetLabel.dataset.wx = String(this.myPetPos.x);
            this.myPetLabel.dataset.wy = String(1.05 + py);
            this.myPetLabel.dataset.wz = String(this.myPetPos.z);
        }
    }
    /** Bảng thú cưng: danh sách của tôi + cửa hàng loài/trứng + chăm sóc. */
    async openPetPanel() {
        if (!online.connected) {
            ui.toast("🐾 Thú cưng cần online — server giữ cấp/tiền/chỉ số", 3600);
            return;
        }
        if (!this.petCatalogCache) {
            const cat = await this.petSend("petCatalog");
            if (cat?.catalog)
                this.petCatalogCache = cat.catalog;
        }
        const res = await this.petSend("petState");
        if (!res?.ok)
            return;
        this.renderPetPanel(res);
    }
    renderPetPanel(state) {
        const pets = state.pets ?? [];
        const bonuses = state.bonuses ?? {};
        const cat = this.petCatalogCache ?? {};
        const species = cat.species ?? [];
        const eggs = cat.eggs ?? [];
        const bar = (v, color) => `<span style="display:inline-block;width:64px;height:8px;background:#e9e2d0;border-radius:4px;vertical-align:middle">` +
            `<i style="display:block;height:100%;width:${Math.max(0, Math.min(100, v))}%;background:${color};border-radius:4px"></i></span>`;
        let html = `<div style="text-align:left;max-height:58dvh;overflow-y:auto;padding-right:4px">`;
        html += `<p>💰 ${fmt(store.s.cash)} · Thú đi theo hỗ trợ: ⚔️+${Math.round(bonuses.atk ?? 0)} ` +
            `🛡️+${Math.round(bonuses.def ?? 0)} 🏃×${(bonuses.speedMul ?? 1).toFixed(2)} ` +
            `🧺 nhặt đồ +${Math.round(bonuses.pickup ?? 0)}% · 💵 +${Math.round(bonuses.moneyPct ?? 0)}%</p>`;
        if (!pets.length) {
            html += `<p><b>Chưa có thú cưng.</b> Nhận miễn phí 1 bé khởi đầu:</p><p>` +
                ["cho-co", "meo-muop", "chim-se"].map((id) => `<button class="btn ghost" data-pet-act="starter" data-id="${id}">${PET_BY_ID[id].emoji} ${PET_BY_ID[id].name}</button>`).join(" ") + `</p>`;
        }
        for (const pet of pets) {
            const id = String(pet.id);
            html += `<div style="border:2px solid ${pet.active ? "#37b24d" : "#e5d5bd"};border-radius:14px;padding:9px;margin:8px 0">` +
                `<b>${String(pet.emoji)} ${esc(String(pet.name))}</b> · ${esc(String(pet.speciesName))} · ` +
                `Lv${Number(pet.level)}/200 · ${evoName(Number(pet.evoStage))}${pet.active ? " · 🐾 đang đi theo" : ""}<br>` +
                `EXP ${bar(Number(pet.xpPct ?? 0), "#7048e8")} ${Number(pet.xp)}/${Number(pet.xpNeed) || "MAX"}<br>` +
                `🍖 ${bar(Number(pet.hunger), "#f08c00")} 😊 ${bar(Number(pet.happy), "#e8590c")} 🛁 ${bar(Number(pet.clean), "#1971c2")}<br>` +
                `<small>Kỹ năng: ${esc(String(pet.supportName ?? ""))}${Array.isArray(pet.skills) && pet.skills.length ? " · " + pet.skills.join(", ") : ""}</small><br>` +
                `<button class="btn ghost" data-pet-act="feed" data-id="${id}">🍖 Cho ăn ${fmt(Number(pet.feedCost ?? 0))}</button> ` +
                `<button class="btn ghost" data-pet-act="play" data-id="${id}">🎾 Chơi</button> ` +
                `<button class="btn ghost" data-pet-act="bath" data-id="${id}">🛁 Tắm</button> ` +
                `<button class="btn ghost" data-pet-act="train" data-id="${id}">🏋️ Luyện ${fmt(Number(pet.trainCost ?? 0))}</button><br>` +
                `<button class="btn ghost" data-pet-act="active" data-id="${pet.active ? "" : id}">${pet.active ? "🏠 Cất thú" : "🐾 Đi theo"}</button> ` +
                `<button class="btn ghost" data-pet-act="rename" data-id="${id}">✏️ Đặt tên</button> ` +
                `<button class="btn ghost" data-pet-act="outfit" data-id="${id}">🎀 Trang phục</button> ` +
                `<button class="btn ghost" data-pet-act="skill" data-id="${id}">⭐ Kỹ năng</button> ` +
                `<button class="btn ghost" data-pet-act="release" data-id="${id}">🕊️ Thả</button></div>`;
        }
        html += `<h3>🥚 Ấp trứng (may rủi, bỏ qua cấp loài)</h3><p>` + eggs.map((e) => `<button class="btn ghost" data-pet-act="egg" data-id="${String(e.id)}">${String(e.emoji ?? "🥚")} ${esc(String(e.name))} · ${fmt(Number(e.price))}</button>`).join(" ") + `</p>`;
        html += `<h3>🏪 Mua thú cưng (${pets.length}/${Number(state.maxPets ?? 6)})</h3>`;
        for (const sp of species) {
            const locked = store.s.level < Number(sp.levelReq);
            html += `<div style="display:flex;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px dashed #e5d5bd">` +
                `<span>${String(sp.emoji)} <b>${esc(String(sp.name))}</b> <small>${esc(String(sp.supportName ?? ""))}${locked ? ` · 🔒 Lv${Number(sp.levelReq)}` : ""}</small></span>` +
                `<button class="btn ghost" data-pet-act="buy" data-id="${String(sp.id)}" ${locked ? "disabled" : ""}>${fmt(Number(sp.price))}</button></div>`;
        }
        html += `</div>`;
        ui.modal("🐾 Thú cưng cấp 1–200", html, [{ label: "Đóng" }]);
        const body = $("modal-body");
        body.querySelectorAll("[data-pet-act]").forEach((b) => {
            b.addEventListener("click", () => {
                const el = b;
                void this.petPanelAction(el.dataset.petAct, el.dataset.id ?? "", state);
            });
        });
    }
    async petPanelAction(act, id, state) {
        const txId = `pet-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        let res = null;
        if (act === "starter")
            res = await this.petSend("petStarter", { species: id });
        else if (act === "buy")
            res = await this.petSend("petBuy", { species: id, txId });
        else if (act === "egg")
            res = await this.petSend("petEgg", { egg: id, txId });
        else if (act === "feed")
            res = await this.petSend("petFeed", { petId: id });
        else if (act === "play")
            res = await this.petSend("petPlay", { petId: id });
        else if (act === "bath")
            res = await this.petSend("petBath", { petId: id });
        else if (act === "train")
            res = await this.petSend("petTrain", { petId: id, txId });
        else if (act === "active")
            res = await this.petSend("petSetActive", { petId: id });
        else if (act === "rename") {
            const name = window.prompt("Đặt tên cho thú cưng (tối đa 16 ký tự):", "");
            if (!name)
                return;
            res = await this.petSend("petRename", { petId: id, name });
        }
        else if (act === "outfit") {
            const pick = window.prompt("Trang phục: " + PET_OUTFITS.map((o) => `${o.id} (${o.name})`).join(", "), "no");
            if (!pick)
                return;
            res = await this.petSend("petOutfit", { petId: id, outfit: pick.trim() });
        }
        else if (act === "skill") {
            const skills = (this.petCatalogCache?.skills ?? [])
                .map((sk) => `${String(sk.id)} (Lv${Number(sk.levelReq)}, ${fmt(Number(sk.cost))})`).join(", ");
            const pick = window.prompt("Kỹ năng mở khóa: " + skills, "");
            if (!pick)
                return;
            res = await this.petSend("petSkill", { petId: id, skill: pick.trim() });
        }
        else if (act === "release") {
            if (!window.confirm("Thả thú cưng này? Không hoàn tiền."))
                return;
            res = await this.petSend("petRelease", { petId: id });
        }
        if (res?.ok) {
            const pet = res.pet;
            if (res.leveledUp)
                ui.toast(`🎉 ${String(pet?.name ?? "Thú cưng")} lên cấp ${Number(pet?.level)}!`, 4200);
            if (res.evolved) {
                ui.toast(`✨ Tiến hóa: ${evoName(Number(pet?.evoStage ?? 0))}!`, 5200);
                this.confetti();
            }
            if (act === "egg" && pet)
                ui.toast(`🥚 Nở ra ${String(pet.emoji)} ${String(pet.speciesName)}!`, 5200);
            audio.happy();
            this.renderPetPanel(res);
        }
        else if (res) {
            this.renderPetPanel(state);
        }
    }
    /** Chạm xe đậu dọc phố: xem thông tin, mua/lái thử nếu đủ điều kiện. */
    async openParkedVehicle(v) {
        const def = VEHICLE_BY_ID[v.modelId];
        if (!def)
            return;
        let priceLine = def.purchasable ? "" : "Xe giao thông của phố — chưa bán cho người chơi.";
        let catalog = [];
        if (online.connected && def.purchasable) {
            const res = await online.social("vehState", { payload: {} });
            catalog = res?.catalog ?? [];
            const row = catalog.find((c) => c.id === v.modelId);
            if (row)
                priceLine = `Giá mua ${fmt(Number(row.price))} · thuê ${fmt(Number(row.rentPerDay))}/ngày · cần Lv${Number(row.levelReq)}`;
        }
        const owned = (store.s.vehicleMirror ?? [])
            .some((x) => x.modelId === v.modelId);
        const buttons = [];
        if (def.purchasable && online.connected) {
            buttons.push({ label: "🛒 Mua xe này", primary: true, fn: () => {
                    void online.social("vehBuy", { payload: { modelId: v.modelId } }).then((res) => {
                        if (res?.ok) {
                            store.s.vehicleMirror = res.vehicles;
                            if (typeof res.cash === "number")
                                store.s.cash = res.cash;
                            store.save();
                            this.refreshHud();
                            ui.toast(`🎉 Đã mua ${def.name}! Bấm LÊN XE để lái.`, 5200);
                        }
                        else
                            ui.toast(`Chưa mua được: ${String(res?.reason ?? "lỗi")}`, 3600);
                    });
                } });
        }
        if (owned)
            buttons.push({ label: "🏍️ Lái xe của mình", fn: () => { void this.toggleDrive(); } });
        buttons.push({ label: "Đóng" });
        ui.modal(`${def.emoji} ${def.name}`, `${esc(def.desc)}<br>Biển số ${esc(v.plate)} · chở ${def.cargo} món · tốc độ ×${def.speedMul}<br>${esc(priceLine)}`, buttons);
    }
    /** Chưa có xe mà bấm LÊN XE: bảng mua/thuê xe rẻ nhất đủ cấp ngay tại
     *  phố, mua xong tự lên xe. Offline thì hướng sang gara Xe cộ. */
    openVehicleBuyModal(catalog) {
        const goGarage = () => {
            const ws = new URLSearchParams(location.search).get("ws");
            location.href = "mapgame/vehicles.html" + (ws ? `?ws=${encodeURIComponent(ws)}` : "");
        };
        if (!online.connected || !catalog.length) {
            ui.modal("🏍️ Chưa có xe để lái", "Bạn chưa sở hữu xe nào. Vào gara <b>Xe cộ</b> mua xe đạp/Cub rồi quay lại bấm LÊN XE nhé." +
                (online.connected ? "" : "<br>Đang offline — mua xe cần online để server giữ gara."), [{ label: "🏍️ Vào gara Xe cộ", primary: true, fn: goGarage }, { label: "Đóng" }]);
            return;
        }
        const buyable = catalog
            .filter((c) => Number(c.price) > 0 && Number(c.levelReq) <= store.s.level)
            .sort((a, b) => Number(a.price) - Number(b.price))
            .slice(0, 3);
        const buy = (modelId, rent) => {
            if (this.driveBusy)
                return;
            this.driveBusy = true;
            void online.social(rent ? "vehRent" : "vehBuy", { payload: { modelId } })
                .then((res) => {
                this.driveBusy = false;
                if (res?.ok) {
                    store.s.vehicleMirror = res.vehicles;
                    if (typeof res.cash === "number")
                        store.s.cash = res.cash;
                    store.save();
                    this.refreshHud();
                    ui.toast(`🎉 Đã ${rent ? "thuê" : "mua"} xe — lên xe luôn!`, 4200);
                    void this.toggleDrive();
                }
                else {
                    const reasons = {
                        not_enough_cash: "💸 Không đủ tiền mua xe này",
                        level_required: "🔒 Cấp chưa đủ cho xe này",
                        model_not_found: "🚫 Mẫu xe không còn bán",
                    };
                    ui.toast(reasons[String(res?.reason ?? "")] ?? "Chưa mua được xe, thử lại nhé", 4200);
                }
            })
                .catch(() => { this.driveBusy = false; ui.toast("⚠️ Server không trả lời, thử lại nhé", 3600); });
        };
        const lines = buyable.map((c) => `${String(c.emoji ?? "🏍️")} <b>${esc(String(c.name))}</b> — mua ${fmt(Number(c.price))}` +
            ` · thuê ${fmt(Number(c.rentPerDay))}/ngày · chở ${Number(c.cargo)} món`).join("<br>");
        const buttons = buyable.map((c, i) => ({
            label: `🛒 Mua ${String(c.name)} ${fmt(Number(c.price))}`,
            primary: i === 0,
            fn: () => buy(String(c.id), false),
        }));
        if (buyable.length) {
            const c = buyable[0];
            buttons.push({ label: `🔑 Thuê ${String(c.name)} ${fmt(Number(c.rentPerDay))}/ngày`,
                fn: () => buy(String(c.id), true) });
        }
        buttons.push({ label: "🏍️ Xem gara đầy đủ", fn: goGarage }, { label: "Đóng" });
        ui.modal("🏍️ Chưa có xe — mua/thuê để lái ngay", `Bạn đang có <b>${fmt(store.s.cash)}</b> · Lv${store.s.level}.<br>${lines || "Chưa có xe nào đủ cấp — vào gara xem thêm."}`, buttons);
    }
    async toggleDrive() {
        if (this.drive?.state.mounted) {
            const pos = this.drive.dismount();
            this.playerPos = { x: pos.x, z: Math.max(1.2, pos.z - 2.5) };
            this.reportDrive(true);
            this.driveVehicle?.root.destroy();
            this.driveVehicle = null;
            if (this.glbBike) {
                this.glbBike.root.destroy();
                this.glbBike = null;
            }
            this.player.root.isActive = true;
            if (this.glbPlayer)
                this.player.root.isActive = false;
            $("vehicle-label").textContent = "LÊN XE";
            online.vehicleCode = "";
            online.sendMove(this.playerPos.x, this.playerPos.z, this.playerYaw, store.s.spread, true);
            ui.toast("🚶 Đã xuống xe, đi bộ bán hàng tiếp!");
            return;
        }
        if (this.area !== "street") {
            ui.toast("🏍️ Chỉ lái xe ở khu phố chính nhé!");
            return;
        }
        if (this.driveBusy)
            return;
        let mirror = (store.s.vehicleMirror ?? []);
        let owned = mirror.filter((v) => v.modelId && v.modelId !== "ganh-hang");
        let catalog = [];
        if (!owned.length && online.connected) {
            // Mirror local có thể bị save server ghi đè: hỏi thẳng gara server,
            // ưu tiên xe đang dùng (activeVehicle) của gara.
            this.driveBusy = true;
            try {
                const res = await online.social("vehState", { payload: {} });
                if (res?.ok) {
                    catalog = res.catalog ?? [];
                    if (Array.isArray(res.vehicles)) {
                        mirror = res.vehicles;
                        store.s.vehicleMirror = mirror;
                        store.save();
                        owned = mirror.filter((v) => v.modelId && v.modelId !== "ganh-hang");
                        const active = owned.find((v) => v.uid === res.activeVehicle);
                        if (active)
                            owned = [...owned.filter((v) => v !== active), active];
                    }
                }
            }
            finally {
                this.driveBusy = false;
            }
        }
        const veh = owned[owned.length - 1];
        if (!veh) {
            // Chưa có xe: mở bảng mua/thuê ngay tại chỗ (toast cũ dễ bị bỏ qua
            // khiến người chơi tưởng nút hỏng), mua xong tự lên xe luôn.
            this.openVehicleBuyModal(catalog);
            return;
        }
        const modelId = String(veh.modelId);
        this.drive = new DriveController(modelId);
        const startZ = clamp(this.playerPos.z, 4.6, 9.6);
        this.drive.mount(this.playerPos.x, startZ);
        this.drive.state.yawDeg = 0;
        this.driveReportedDist = 0;
        const scene = this.engine.sceneManager.activeScene;
        this.driveVehicle = buildVehicleModel(this.engine, scene.createRootEntity("PlayerVehicle"), modelId, {
            paint: typeof veh.color === "string" ? veh.color : undefined,
            plate: typeof veh.plate === "string" ? veh.plate : "",
        });
        this.driveVehicle.root.transform.setPosition(this.playerPos.x, 0, startZ);
        this.playerPos = { x: this.playerPos.x, z: startZ };
        setAnim(this.player, "Sit", this.time);
        // Presence: người chơi khác thấy mình đang lái đúng xe/màu sơn.
        online.vehicleCode = encodeVehicleCode(modelId, typeof veh.color === "string" ? veh.color : undefined);
        online.sendMove(this.playerPos.x, this.playerPos.z, Math.PI / 2, store.s.spread, true);
        $("vehicle-label").textContent = "XUỐNG XE";
        ui.toast(`🏍️ Đang lái ${this.drive.def.name}${veh.plate ? ` · ${String(veh.plate)}` : ""} — joystick/WASD lái, chở tối đa ${this.drive.def.cargo} món.`);
        if (modelId === "phan-khoi-lon")
            void this.loadGlbBike();
        this.testHooks.drive = { mounted: true, modelId };
    }
    /** Phân khối lớn GLB thật khi lái (kèm người lái trong model nên ẩn chibi). */
    async loadGlbBike() {
        try {
            const scene = this.engine.sceneManager.activeScene;
            const bike = await GlbBigBike.load(this.engine, scene.createRootEntity("PlayerBigBikeGLB"), 1);
            if (!this.drive?.state.mounted || this.drive.modelId !== "phan-khoi-lon") {
                bike.root.destroy();
                return;
            }
            this.glbBike = bike;
            if (this.driveVehicle)
                this.driveVehicle.root.isActive = false;
            this.player.root.isActive = false;
            this.testHooks.glbBikeClips = bike.clips;
        }
        catch {
            ui?.toast("⚠️ GLB phân khối lớn lỗi — lái bản procedural thay thế.", 4200);
        }
    }
    /** Báo quãng đường lái lên server (vehDrive: xăng/độ bền/thu nhập chở hàng). */
    reportDrive(final = false) {
        if (!this.drive || !online.connected)
            return;
        const dist = Math.floor(this.drive.state.distance - this.driveReportedDist);
        if (dist < (final ? 1 : 50))
            return;
        this.driveReportedDist += dist;
        void online.social("vehDrive", {
            payload: { distance: dist, delivery: this.drive.state.cargo > 0 },
        }).then((res) => {
            if (res?.earn)
                ui.toast(`📦 Giao hàng +${fmt(Number(res.earn))}!`);
        });
    }
    updateTraffic(dt) {
        if (!this.world || !this.started || this.creating)
            return;
        const p = this.playerPos;
        if (p.z < 3.9 || this.drive?.state.mounted)
            return; // vỉa hè/đang lái thì an toàn
        for (const car of this.traffic?.cars ?? []) {
            const bp = { x: car.x, z: car.lane.z };
            const dx = bp.x - p.x;
            const dz = bp.z - p.z;
            const dist = Math.hypot(dx, dz);
            const bike = { speed: car.speed * car.lane.dir };
            // Còi cảnh báo: xe cùng làn đang lao tới trong 6m phía trước
            const approaching = Math.sign(bike.speed) === -Math.sign(dx) || Math.abs(dx) < 1.2;
            if (Math.abs(dz) < 0.9 && Math.abs(dx) < 6 && approaching && this.hornCd <= 0 && this.trafficInvuln <= 0) {
                this.hornCd = 1.6;
                audio.pop();
                this.showBubbleAt(p.x, 2.35, p.z, "📯 Xe tới! Coi chừng!", 1100, this.playerAnchor(2.35));
            }
            if (dist < Math.max(0.78, car.model.def.dims[1] * 0.55) && this.trafficInvuln <= 0) {
                this.trafficInvuln = BALANCE.trafficInvulnSec;
                this.stunT = 1.25;
                this.moveTarget = null;
                this.pendingInteract = null;
                if (this.destMarker)
                    this.destMarker.isActive = false;
                // Văng nhẹ về phía vỉa hè gần nhất + theo chiều xe chạy
                const toSidewalk = p.z < 7.2 ? -1 : 1;
                this.playerPos = moveWithCollision(p, Math.sign(bike.speed) * 0.9, toSidewalk * 1.15, ACTOR_RADIUS, this.colliders, []);
                const paid = Math.min(BALANCE.trafficFine, store.s.cash);
                store.s.health = Math.max(0, store.s.health - 8);
                audio.hit();
                haptic(180);
                this.showBubbleAt(this.playerPos.x, 2.3, this.playerPos.z, "💫 Ái da! Xe đâm!", 2000, this.playerAnchor(2.3));
                this.floatMoney(this.playerPos.x, 2.0, this.playerPos.z, `-${fmt(paid)} tiền thuốc`);
                ui.toast(`🚑 Xe máy đâm trúng! Trừ ${fmt(paid)} tiền thuốc/phạt đi ẩu dưới lòng đường, choáng một lúc. Sang đường nhớ nhìn xe!`, 4600);
                if (paid > 0)
                    void this.transact("fine", "Tiền thuốc/phạt bị xe đâm dưới lòng đường", -paid);
                this.refreshHud();
                break;
            }
        }
        void dt;
    }
    floatMoney(x, y, z, text) {
        if (text.startsWith("+")) {
            this.spawnVfx("money-fly", x, y - 0.5, z, { sync: true });
        }
        const el = document.createElement("div");
        el.className = "float-money";
        el.textContent = text;
        el.dataset.wx = String(x);
        el.dataset.wy = String(y);
        el.dataset.wz = String(z);
        $("bubbles").appendChild(el);
        window.setTimeout(() => el.remove(), 1300);
    }
    /** Neo bong bóng theo nhân vật: cập nhật tọa độ mỗi frame (hết lệch khi đi). */
    playerAnchor(y = 2.15) {
        return () => ({ x: this.playerPos.x, y, z: this.playerPos.z });
    }
    actorAnchor(parts, y = 2.1) {
        return () => {
            const p = parts.root.transform.position;
            return { x: p.x, y, z: p.z };
        };
    }
    showBubbleAt(x, y, z, text, ms, anchor, cls = "") {
        const el = document.createElement("div");
        el.className = cls ? `bubble ${cls}` : "bubble";
        el.textContent = text;
        el.dataset.wx = String(x);
        el.dataset.wy = String(y);
        el.dataset.wz = String(z);
        if (anchor)
            this.bubbleAnchors.set(el, anchor);
        $("bubbles").appendChild(el);
        window.setTimeout(() => { this.bubbleAnchors.delete(el); el.remove(); }, ms);
        return el;
    }
    // ---------------- Vòng lặp ----------------
    update(rawDt) {
        const dt = Math.min(rawDt, 0.1);
        this.time += dt;
        this.frame++;
        // Quality scaler thích ứng: FPS <28 hạ bậc ngay (tắt bóng, giảm độ phân
        // giải render, giảm chi tiết hào quang); FPS >52 giữ 2 cửa sổ liên tiếp
        // mới nâng lại (tránh dao động qua lại gây khựng resize).
        this.fpsFrames++;
        this.fpsTimer += rawDt;
        if (this.fpsTimer >= 1.5) {
            const fps = this.fpsFrames / this.fpsTimer;
            this.fpsFrames = 0;
            this.fpsTimer = 0;
            if (fps < 28 && this.quality > 0) {
                this.quality--;
                this.qualityUpStreak = 0;
                this.applyQuality();
            }
            else if (fps > 52 && this.quality < 2) {
                if (++this.qualityUpStreak >= 2) {
                    this.quality++;
                    this.qualityUpStreak = 0;
                    this.applyQuality();
                }
            }
            else {
                this.qualityUpStreak = 0;
            }
            this.testHooks.fps = Math.round(fps);
            this.testHooks.quality = this.quality;
        }
        const raining = store.s.weather === "mua" && this.started;
        if (this.world)
            updateEnvironment(this.world, dt, this.time, raining, this.frame, this.camX, this.viewHalfWidth());
        this.traffic?.update(dt, this.camX, this.remotes.size + this.customers.length);
        // Camera side view follow + bounds
        const targetCamX = this.creating ? 0 : clamp(this.playerPos.x * 0.88, -21, 21);
        this.camX += (targetCamX - this.camX) * Math.min(1, dt * 4);
        const camY = this.camDist * 0.52 + clamp(this.qg.y * 0.55, 0, 5.5);
        const wantShift = this.started ? clamp((this.playerPos.z - 2) * 0.55, 0, 4.6) : 0;
        this.camZShift += (wantShift - this.camZShift) * Math.min(1, dt * 3);
        this.cameraEntity.transform.setPosition(this.camX, camY, this.camDist + this.camZShift);
        this.cameraEntity.transform.lookAt(this.camLookTmp.set(this.camX, 1.15 + clamp(this.qg.y * 0.5, 0, 5), -0.6 + this.camZShift));
        // Ngày/đêm + ánh sáng: online dùng giờ game chuẩn SERVER (mọi máy
        // thống nhất, lệch giờ hệ thống không ảnh hưởng); offline chạy local.
        {
            const serverDayT = online.connected ? online.gameDayTNow(BALANCE.dayLengthSec) : null;
            if (serverDayT !== null) {
                // Đồng bộ giờ server ngay cả ở menu (mọi máy cùng ngày/đêm).
                const prev = this.dayT;
                this.dayT = serverDayT;
                // Chu kỳ server qua ngày mới (wrap 0.99→0.01): tổng kết ngày 1 lần.
                if (this.started && !ui.modalOpen() && prev > 0.9 && serverDayT < 0.1 && this.time > 5)
                    void this.endDay();
            }
            else if (this.started && !ui.modalOpen()) {
                this.dayT += dt / BALANCE.dayLengthSec;
                if (this.dayT >= 1) {
                    this.dayT = 0.999;
                    void this.endDay();
                }
            }
        }
        this.applyDaylight();
        if (this.creating) {
            // Xem trước nhân vật quay
            this.player.root.transform.setPosition(0, 0, 1.2);
            this.player.root.transform.setRotation(0, (this.time * 40) % 360, 0);
            updateAnim(this.player, dt, this.time, 0);
            this.projectLabels();
            return;
        }
        if (!this.started) {
            updateAnim(this.player, dt, this.time, 0);
            this.updateNpcs(dt);
            this.separateNpcs();
            this.projectLabels();
            return;
        }
        // Di chuyển người chơi: joystick/WASD hủy đích click; click-to-move
        // lái né vật cản (steerTarget) + va chạm trượt dọc vật (moveWithCollision)
        if (this.trafficInvuln > 0)
            this.trafficInvuln -= dt;
        if (this.hornCd > 0)
            this.hornCd -= dt;
        const stunned = this.stunT > 0;
        if (stunned)
            this.stunT -= dt;
        const input = stunned ? { x: 0, z: 0, run: false } : this.inputVector();
        const manual = Math.hypot(input.x, input.z) > 0.12;
        if (manual && this.moveTarget) {
            this.moveTarget = null;
            this.pendingInteract = null;
            if (this.destMarker)
                this.destMarker.isActive = false;
        }
        let moveVec = { x: input.x, z: input.z };
        let speedBase = (input.run ? 4.6 : 2.9) *
            Math.max(1, Math.min(1.4, this.petBonuses.speedMul ?? 1));
        if (!manual && !stunned && this.moveTarget) {
            const dist = Math.hypot(this.moveTarget.x - this.playerPos.x, this.moveTarget.z - this.playerPos.z);
            this.moveTargetT += dt;
            if (dist < 0.3 || (this.moveTargetT > 14 && dist < 1.3)) {
                this.moveTarget = null;
                if (this.destMarker)
                    this.destMarker.isActive = false;
                const act = this.pendingInteract;
                this.pendingInteract = null;
                if (act)
                    act();
                moveVec = { x: 0, z: 0 };
            }
            else {
                const steer = steerTarget(this.playerPos, this.moveTarget, ACTOR_RADIUS, this.colliders);
                const dx = steer.x - this.playerPos.x;
                const dz = steer.z - this.playerPos.z;
                const len = Math.hypot(dx, dz) || 1;
                moveVec = { x: dx / len, z: dz / len };
                speedBase = dist > 4 ? 4.2 : 3.1;
            }
        }
        if (this.destMarker?.isActive) {
            this.destMarkerT += dt;
            const pulse = 1 + Math.sin(this.destMarkerT * 7) * 0.18;
            this.destMarker.transform.setScale(pulse, 1, pulse);
        }
        // Đang lái xe: joystick/WASD = ga/lái, click đích = tự lái tới điểm.
        if (this.drive?.state.mounted && !stunned) {
            let throttle = -input.z;
            let steer = input.x;
            if (!manual && this.moveTarget) {
                const dx = this.moveTarget.x - this.playerPos.x;
                const dz = this.moveTarget.z - this.playerPos.z;
                const wantYaw = (Math.atan2(-dz, dx) * 180) / Math.PI;
                let dy = wantYaw - this.drive.state.yawDeg;
                while (dy > 180)
                    dy -= 360;
                while (dy < -180)
                    dy += 360;
                steer = clamp(dy / 45, -1, 1);
                throttle = Math.hypot(dx, dz) > 1.2 ? 0.85 : 0;
                if (Math.hypot(dx, dz) <= 1.2)
                    this.moveTarget = null;
            }
            const before = { x: this.drive.state.x, z: this.drive.state.z };
            const st = this.drive.step(dt, { throttle, steer }, this.traffic ?? undefined);
            this.playerPos = { x: st.x, z: st.z };
            this.playerSpeed = Math.abs(st.speed);
            const rad = (st.yawDeg * Math.PI) / 180;
            this.playerYaw = Math.atan2(Math.cos(rad), -Math.sin(rad));
            this.player.root.transform.setPosition(st.x, this.driveVehicle?.seat.y ?? 0.8, st.z);
            this.player.root.transform.setRotation(0, (this.playerYaw * 180) / Math.PI, 0);
            setAnim(this.player, "Sit", this.time);
            updateAnim(this.player, dt, this.time, 0);
            if (this.driveVehicle) {
                this.driveVehicle.root.transform.setPosition(st.x, 0, st.z);
                this.driveVehicle.root.transform.setRotation(0, st.yawDeg, 0);
                this.driveVehicle.spinWheels(Math.hypot(st.x - before.x, st.z - before.z));
            }
            if (this.glbBike) {
                this.glbBike.root.transform.setPosition(st.x, 0, st.z);
                this.glbBike.root.transform.setRotation(0, st.yawDeg + 90, 0);
                this.glbBike.updateForSpeed(st.speed);
            }
            if (this.glbPlayer) {
                this.glbPlayer.root.transform.setPosition(st.x, 0, st.z);
                this.glbPlayer.root.transform.setRotation(0, (this.playerYaw * 180) / Math.PI, 0);
                this.glbPlayer.updateForSpeed(0, "Idle");
            }
            if (this.cart)
                this.cart.isActive = false;
            if (st.crashed && this.driveCrashCd <= 0) {
                this.driveCrashCd = 2;
                const paid = Math.min(BALANCE.trafficFine, store.s.cash);
                audio.hit();
                haptic(160);
                ui.toast(`💥 Đâm xe! Trừ ${fmt(paid)} tiền sửa/phạt (luật xe đâm cũ).`, 4600);
                if (paid > 0)
                    void this.transact("fine", "Tiền sửa xe/phạt đâm xe khi lái", -paid);
                this.refreshHud();
            }
            if (this.driveCrashCd > 0)
                this.driveCrashCd -= dt;
            this.reportDrive();
            this.testHooks.drive = { mounted: true, modelId: this.drive.modelId,
                x: st.x, z: st.z, speed: st.speed, distance: st.distance };
            // Bỏ qua di chuyển đi bộ + phục vụ khi đang lái, vẫn chạy phần còn lại.
            moveVec = { x: 0, z: 0 };
            speedBase = 0;
        }
        const speed = this.drive?.state.mounted
            ? this.playerSpeed
            : Math.hypot(moveVec.x, moveVec.z) * speedBase * (store.s.health <= 0 ? 0.55 : 1);
        if (!this.drive?.state.mounted)
            this.playerSpeed = speed;
        // Kinh công: controller lái XZ khi nhảy/lướt/bay/tường/nước (ownsXZ),
        // mặt đất vẫn đi bộ + va chạm như cũ rồi đồng bộ lại cho controller.
        let qgOwns = false;
        if (!this.drive?.state.mounted) {
            if (this.qg.mode === "ground" || this.qg.mode === "water") {
                this.qg.syncGround(this.playerPos.x, this.playerPos.z, this.qg.y);
            }
            this.qgEvents.length = 0;
            const step = this.qg.update(dt, {
                moveX: moveVec.x, moveZ: moveVec.z,
                groundSpeed: speedBase * (store.s.health <= 0 ? 0.55 : 1),
                flyHeld: this.qgFlyHeld, yaw: this.playerYaw,
            }, this.qgEnv(), this.qgEvents);
            qgOwns = step.ownsXZ;
            this.handleQgEvents();
            if (qgOwns)
                this.playerPos = { x: this.qg.x, z: this.qg.z };
        }
        else if (this.qg.y > 0 || this.qg.mode !== "ground") {
            this.qg.reset(this.playerPos.x, this.playerPos.z);
        }
        if (speed > 0.1 && !this.drive?.state.mounted) {
            if (!qgOwns) {
                const healthMul = store.s.health <= 0 ? 0.55 : 1;
                // Trên mái (y>0) collider thấp không chặn; mặt đất giữ va chạm đầy đủ.
                const cols = this.qg.y > 0.45
                    ? this.colliders.filter((c) => qgColliderBlocksAtY(c.label ?? "", this.qg.y))
                    : this.colliders;
                this.playerPos = moveWithCollision(this.playerPos, moveVec.x * speedBase * healthMul * dt, moveVec.z * speedBase * healthMul * dt, ACTOR_RADIUS, cols, this.qg.y > 0.45 ? [] : this.dynamicColliders(), this.dynByParts.get(this.player) ?? null);
                this.qg.syncGround(this.playerPos.x, this.playerPos.z, this.qg.y);
            }
            const targetYaw = Math.atan2(moveVec.x, moveVec.z);
            let d = targetYaw - this.playerYaw;
            while (d > Math.PI)
                d -= Math.PI * 2;
            while (d < -Math.PI)
                d += Math.PI * 2;
            this.playerYaw += d * Math.min(1, dt * 12);
        }
        if (!this.drive?.state.mounted) {
            const py = this.qg.y;
            this.player.root.transform.setPosition(this.playerPos.x, py, this.playerPos.z);
            this.player.root.transform.setRotation(0, (this.playerYaw * 180) / Math.PI, 0);
            updateAnim(this.player, dt, this.time, py > 0.05 ? 0 : speed);
            if (py > 0.03 || this.qg.mode !== "ground") {
                const pose = qgPose(this.qg.mode, this.qg.vy, speed, this.time);
                applyQinggongPose(this.player, pose, 0, 1);
                if (pose.windTrail > 0.15) {
                    this.vfx?.emitTrail("qg-trail", this.playerPos.x, py + 0.7, this.playerPos.z, dt, pose.windTrail * 26, this.playerYaw);
                }
            }
            if (this.cart) {
                this.cart.isActive = py <= 0.05 &&
                    !(this.area === "street" && store.s.stallSlot >= 0);
            }
            if (this.glbPlayer) {
                this.glbPlayer.root.transform.setPosition(this.playerPos.x, py, this.playerPos.z);
                this.glbPlayer.root.transform.setRotation(0, (this.playerYaw * 180) / Math.PI, 0);
                this.glbPlayer.updateForSpeed(py > 0.05 ? 0 : speed);
            }
            this.myFlag?.update(this.time, 2);
            this.qgButtons?.update(this.qg);
        }
        // Quán cà phê: nghỉ ngơi hồi sức bền thật (toast đã hứa)
        if (this.area === "cafe" && store.s.health < store.healthMax) {
            store.s.health = Math.min(store.healthMax, store.s.health + BALANCE.cafeRegenPerSec * dt);
            // HUD đồng hồ 0.5s ở cuối update đã đủ, không refresh mỗi frame.
        }
        this.updateTraffic(dt);
        // Phục vụ
        if (this.serving) {
            this.serving.t += dt;
            if (this.serving.t >= this.serving.dur) {
                const c = this.serving.customer;
                this.serving = null;
                void this.finishServe(c);
            }
        }
        if (this.raoCooldown > 0) {
            this.raoCooldown -= dt;
            const cd = $("rao-cd");
            const total = BALANCE.raoCooldownSec * (store.s.decors.includes("loa-rao") ? 0.6 : 1);
            cd.style.height = `${clamp((this.raoCooldown / total) * 100, 0, 100)}%`;
        }
        if (this.comboTimer > 0) {
            this.comboTimer -= dt;
            if (this.comboTimer <= 0)
                this.combo = 0;
        }
        // Sinh khách
        this.spawnTimer -= dt;
        if (this.area === "street" && store.s.stallOpen && this.spawnTimer <= 0) {
            const beautyMul = 1 + store.beauty / 200;
            const weatherMul = store.s.weather === "mua" ? 0.45 : store.s.weather === "nang-gat" ? 1.15 : 1;
            const spreadMul = store.s.spread ? 1.45 : 1;
            const eventMul = online.connected ? online.serverEvent.customerMul : 1;
            const rate = store.district().customerMul * store.stallTierDef().customerMul *
                beautyMul * weatherMul * spreadMul * eventMul *
                (store.s.decors.includes("du-dep") ? 1.1 : 1) * (store.s.decors.includes("ghe-nhua") ? 1.05 : 1);
            this.spawnTimer = clamp(rand(3.2, 5.5) / rate, 1.4, 9);
            if (this.customers.length < 9)
                this.spawnCustomer();
        }
        this.updateMyPet(dt);
        this.updateCustomers(dt);
        this.updateNpcs(dt);
        this.updatePolice(dt);
        this.updateRemotes(dt);
        this.updateStreetNpcs(dt);
        if (online.connected && this.time >= this.streetRefreshAt) {
            this.streetRefreshAt = this.time + 45;
            if (this.streetArea !== this.area || this.streetNpcs.size === 0) {
                void this.refreshStreetNpcs();
            }
        }
        this.vfx?.update(dt);
        if (this.frame % 30 === 0) {
            this.vfx?.setQuality(this.quality, online.players.size);
            this.blenderVfx?.setBudget(this.quality, online.players.size);
        }
        this.dmgNums?.update(dt, (x, y, z) => {
            const canvas = $("game-canvas");
            const scale = canvas.width > 0 && canvas.clientWidth > 0
                ? canvas.width / canvas.clientWidth : 1;
            this.tmpPoint.set(x, y, z);
            this.camera.worldToScreenPoint(this.tmpPoint, this.tmpScreen);
            return { px: this.tmpScreen.x / scale, py: this.tmpScreen.y / scale,
                visible: this.tmpScreen.z >= 0 && this.tmpScreen.z <= 1 };
        });
        if (this.auraPreviewTitleId && this.time >= this.auraPreviewUntil) {
            this.auraPreviewTitleId = "";
            this.refreshPlayerTitle(true);
        }
        this.separateNpcs();
        this.playerAura?.update(this.time);
        // Hào quang NPC: 1/2 frame (vị trí hạt tính từ thời gian tuyệt đối).
        if (this.frame % 2 === 0)
            for (const n of this.npcs)
                n.aura?.update(this.time);
        // Sự kiện ngẫu nhiên
        this.eventTimer -= dt;
        if (this.eventTimer <= 0 && this.area === "street") {
            this.eventTimer = rand(50, 95);
            const roll = Math.random();
            if (roll < 0.4)
                this.baoKeEvent();
            else if (roll < 0.75)
                this.neighborRaoEvent();
            else
                ui.toast(pick([
                    "🌤️ Gió mát, khách đi dạo đông hẳn lên!",
                    "📰 Báo phố đưa tin gian hàng của bạn ngon bổ rẻ!",
                    "🎒 Học sinh tan trường kéo nhau ra phố!",
                ]), 3800);
        }
        // Online: gửi vị trí
        if (online.connected) {
            const wire = this.qg.toWire();
            online.sendMove(this.playerPos.x, this.playerPos.z, this.playerYaw, store.s.spread, false, wire.y, wire.qg);
        }
        // Vị trí cuối vào save (auto-save debounce, tối đa 1 lần/3s khi di chuyển)
        if (this.started && performance.now() - this.lastPosSavedAt > 3000) {
            const lp = store.s.lastPos;
            if (!lp || Math.hypot(lp.x - this.playerPos.x, lp.z - this.playerPos.z) > 0.6 ||
                lp.area !== this.area || lp.districtId !== store.s.districtId) {
                this.lastPosSavedAt = performance.now();
                store.s.lastPos = { x: this.playerPos.x, z: this.playerPos.z,
                    area: this.area, districtId: store.s.districtId };
                this.saveSoon("position");
            }
        }
        // HUD đồng hồ cập nhật mỗi ~0.5s
        if (Math.floor(this.time * 2) !== Math.floor((this.time - dt) * 2)) {
            this.refreshHud();
            // Đông người: tắt animation glow nhãn tên (text-shadow repaint đắt).
            document.body.classList.toggle("crowded", this.remotes.size > 12);
        }
        this.projectLabels();
    }
    applyDaylight() {
        if (!this.world?.sun)
            return;
        const h = this.hour();
        // Ánh sáng đổi rất chậm: chỉ áp lại khi giờ game lệch >0.01h (~0.2s thật)
        // thay vì cấp phát 3 Color + ghi uniform mỗi frame.
        if (Math.abs(h - this.daylightHourApplied) < 0.01)
            return;
        this.daylightHourApplied = h;
        // 6h sáng → 12h trưa → 18h hoàng hôn → 22h tối
        const dayFactor = clamp(Math.sin(((h - 6) / 16) * Math.PI), 0.08, 1);
        const warm = h > 16.5 ? clamp((h - 16.5) / 3, 0, 1) : 0;
        const sun = this.world.sun;
        sun.color = new Color(0.35 + dayFactor * 0.95, 0.32 + dayFactor * 0.86 - warm * 0.25, 0.45 + dayFactor * 0.62 - warm * 0.3, 1);
        const scene = this.engine.sceneManager.activeScene;
        scene.ambientLight.diffuseIntensity = 0.35 + dayFactor * 0.65;
        if (this.world.skyMat) {
            const tint = store.district().skyTint;
            this.world.skyMat.skyTint = new Color(tint[0] * (0.25 + dayFactor * 0.75) + warm * 0.35, tint[1] * (0.25 + dayFactor * 0.75) - warm * 0.1, tint[2] * (0.3 + dayFactor * 0.7) - warm * 0.25, 1);
        }
        if (this.world.sunEntity) {
            const angle = -18 - dayFactor * 42;
            this.world.sunEntity.transform.setRotation(angle, -28 + (h - 12) * 4, 0);
        }
    }
    updateCustomers(dt) {
        const halfW = this.viewHalfWidth() + 3;
        let bubbleShown = 0; // tối đa 8 bong bóng gọi món cùng lúc (đông không che màn)
        for (const c of [...this.customers]) {
            const p = c.parts.root.transform.position;
            let speed = 0;
            if (c.state === "walk-in") {
                // Đi 2D tới slot xếp hàng riêng của mình.
                const dx = c.slotX - p.x;
                const dz = c.slotZ - p.z;
                const dist = Math.hypot(dx, dz);
                if (dist < 0.3) {
                    c.state = "waiting";
                    const profile = CUSTOMER_PROFILES[c.kind];
                    this.showBubbleAt(p.x, 2.15, p.z, pick(profile.lines), 2200, this.actorAnchor(c.parts, 2.15));
                }
                else {
                    speed = c.speed;
                    const step = Math.min(dist, speed * dt);
                    this.actorMove(c.parts, (dx / dist) * step, (dz / dist) * step);
                    c.parts.root.transform.setRotation(0, (Math.atan2(dx, dz) * 180) / Math.PI, 0);
                }
            }
            else if (c.state === "waiting") {
                c.patience -= dt;
                // Bị separation đẩy lệch slot thì trôi nhẹ về đúng chỗ đứng.
                const dx = c.slotX - p.x;
                const dz = c.slotZ - p.z;
                const dist = Math.hypot(dx, dz);
                if (dist > 0.05) {
                    speed = 0.9;
                    const step = Math.min(dist, speed * dt);
                    this.actorMove(c.parts, (dx / dist) * step, (dz / dist) * step);
                }
                c.parts.root.transform.setRotation(0, 180, 0);
                if (c.patience <= 0) {
                    store.s.today.lost++;
                    store.s.reputation = Math.max(0, store.s.reputation - 2);
                    store.save();
                    this.customerLeave(c, "Chờ lâu quá, tui đi đây! 😤");
                    ui.toast("😤 Khách hết kiên nhẫn bỏ đi. Danh tiếng −2.");
                    this.combo = 0;
                    this.refreshHud();
                }
            }
            else if (c.state === "leaving") {
                speed = 2.3;
                const dir = p.x > 0 ? 1 : -1;
                const next = this.actorMove(c.parts, dir * speed * dt, clamp(1.6 - p.z, -1, 1) * dt);
                c.parts.root.transform.setRotation(0, dir > 0 ? 90 : -90, 0);
                if (Math.abs(next.x) > 28.4) {
                    this.removeCustomer(c);
                    continue;
                }
            }
            else if (c.state === "running") {
                speed = 3.6;
                const dir = p.x >= this.playerPos.x ? 1 : -1;
                const next = this.actorMove(c.parts, dir * speed * dt, Math.sin(this.time * 3) * dt * 1.2);
                const nx = next.x;
                const nz = next.z;
                c.parts.root.transform.setRotation(0, dir > 0 ? 90 : -90, 0);
                c.patience -= dt;
                // Chạm vào là bắt được
                if (Math.hypot(nx - this.playerPos.x, nz - this.playerPos.z) < 1.1) {
                    void this.catchRunner(c);
                    continue;
                }
                if (c.patience < -18) {
                    ui.toast("🏃 Khách ăn quỵt chạy mất tiêu rồi…");
                    this.removeCustomer(c);
                    continue;
                }
            }
            // LOD animation: ngoài khung hình bỏ qua pose, xa thì 1/2 frame.
            const adx = Math.abs(p.x - this.camX);
            if (adx < halfW) {
                if (adx < halfW * 0.75 || this.frame % 2 === 0) {
                    updateAnim(c.parts, adx < halfW * 0.75 ? dt : dt * 2, this.time, speed);
                }
                setChibiDetail(c.parts, adx < 9);
            }
            // Bong bóng: innerHTML chỉ khi món/số lượng đổi, thanh kiên nhẫn
            // cập nhật width/background tại chỗ (không parse lại DOM).
            if ((c.state === "waiting" || c.state === "running") && bubbleShown < 8) {
                bubbleShown++;
                if (c.bubble.style.display !== "flex")
                    c.bubble.style.display = "flex";
                const key = `${c.itemId}|${c.qty}|${c.state}`;
                if (key !== c.bubbleKey) {
                    c.bubbleKey = key;
                    c.bubble.innerHTML = this.customerBubbleHtml(c);
                    c.bubbleBar = c.bubble.querySelector(".patience i");
                }
                else if (c.state === "waiting" && c.bubbleBar && this.time - c.bubbleT > 0.25) {
                    c.bubbleT = this.time;
                    const pct = clamp((c.patience / c.patienceMax) * 100, 0, 100);
                    c.bubbleBar.style.width = `${pct}%`;
                    c.bubbleBar.style.background = pct > 50 ? "#37b24d" : pct > 25 ? "#f59f00" : "#e03131";
                }
                c.bubble.dataset.wx = String(p.x);
                c.bubble.dataset.wy = "2.05";
                c.bubble.dataset.wz = String(p.z);
            }
            else if (c.bubble.style.display !== "none") {
                c.bubble.style.display = "none";
                c.bubbleKey = "";
            }
        }
        // Nút BÁN sáng khi có khách chờ gần
        const near = this.nearestWaitingCustomer();
        $("btn-sell").disabled = !near && !this.customers.some((c) => c.state === "running");
    }
    updateNpcs(dt) {
        const halfW = this.viewHalfWidth() + 3;
        for (const npc of this.npcs) {
            const p = npc.parts.root.transform.position;
            let speed = 0;
            npc.wanderT -= dt;
            if (npc.wanderT <= 0) {
                npc.wanderT = rand(3, 8);
                npc.targetX = clamp(npc.homeX + rand(-2.2, 2.2), -28, 28);
                if (Math.random() < 0.3 && npc.role !== "cafe-friend")
                    setAnim(npc.parts, pick(["Wave", "Talk", "Happy"]), this.time, 1.8);
            }
            const dx = npc.targetX - p.x;
            if (Math.abs(dx) > 0.2 && npc.role !== "cafe-friend") {
                speed = 1.1;
                this.actorMove(npc.parts, Math.sign(dx) * speed * dt, 0);
                npc.parts.root.transform.setRotation(0, dx > 0 ? 90 : -90, 0);
            }
            else if (npc.role !== "cafe-friend") {
                npc.parts.root.transform.setRotation(0, 180 + Math.sin(this.time * 0.7 + npc.homeX) * 24, 0);
            }
            const adx = Math.abs(p.x - this.camX);
            if (adx < halfW) {
                if (adx < halfW * 0.75 || this.frame % 2 === 1) {
                    updateAnim(npc.parts, adx < halfW * 0.75 ? dt : dt * 2, this.time, speed);
                }
                setChibiDetail(npc.parts, adx < 9);
                npc.label.dataset.wx = String(p.x);
                npc.label.dataset.wy = "1.95";
                npc.label.dataset.wz = String(p.z);
                if (npc.label.style.display === "none")
                    npc.label.style.display = "block";
            }
            else if (npc.label.style.display !== "none") {
                npc.label.style.display = "none";
            }
        }
    }
    updatePolice(dt) {
        if (online.connected) {
            // Server lái công an dùng chung
            const target = online.police.x;
            this.policeDir = target >= this.policeX ? 1 : -1;
            this.policeX += clamp(target - this.policeX, -dt * 3, dt * 3);
        }
        else {
            this.policeX += this.policeDir * 1.6 * dt;
            if (this.policeX > 28) {
                this.policeX = 28;
                this.policeDir = -1;
            }
            if (this.policeX < -28) {
                this.policeX = -28;
                this.policeDir = 1;
            }
        }
        const visible = this.area === "street";
        const onScreen = visible && Math.abs(this.policeX - this.camX) < this.viewHalfWidth() + 3;
        this.police.root.isActive = visible;
        this.policeLabel.style.display = onScreen ? "block" : "none";
        if (!visible)
            return;
        this.police.root.transform.setPosition(this.policeX, 0, 2.2);
        this.police.root.transform.setRotation(0, this.policeDir > 0 ? 90 : -90, 0);
        if (onScreen)
            updateAnim(this.police, dt, this.time, 1.6);
        this.policeLabel.dataset.wx = String(this.policeX);
        this.policeLabel.dataset.wy = "2.05";
        this.policeLabel.dataset.wz = "2.2";
        // Phạt nếu bày rộng mà công an tới gần gian
        if (store.s.spread && store.s.stallSlot >= 0 && this.started) {
            const stallX = SLOT_XS[store.s.stallSlot];
            if (Math.abs(this.policeX - stallX) < 2.4 && !ui.modalOpen()) {
                void this.policeFine();
            }
        }
    }
    updateRemotes(dt) {
        const scene = this.engine.sceneManager.activeScene;
        const now = performance.now() / 1000;
        const halfW = this.viewHalfWidth();
        const crowd = online.players.size;
        // Đông người thì ngưỡng chi tiết/hào quang thu hẹp dần (không giảm
        // tính năng: người gần vẫn đầy đủ, người xa mới giảm).
        const detailDist = crowd > 24 ? 7 : crowd > 16 ? 9 : crowd > 8 ? 12 : 16;
        const auraDist = crowd > 24 ? 8 : crowd > 16 ? 11 : crowd > 8 ? 15 : 22;
        let near = 0, far = 0, hidden = 0;
        for (const [id, rp] of online.players) {
            if (rp.area && rp.area !== this.area)
                continue;
            let actor = this.remotes.get(id);
            if (!actor) {
                const outfit = rp.outfit ? decodeOutfit(rp.outfit) : outfitFromLegacyChar(rp.char);
                // GLB chỉ cho nhân vật chính của mình; remote dùng bản procedural
                // cùng model/màu để đông người không lag.
                if (outfit.modelId === "glb-nam-chinh")
                    outfit.modelId = "nam-ban-hang";
                const parts = buildCharacterModel(this.engine, scene.createRootEntity(`Remote-${id}`), outfit).parts;
                // Xe hàng nhỏ cạnh người chơi online
                const cartParts = [
                    box(parts.root, this.engine, "remoteCart", 0.95, 0.55, 0.65, 0, 0.53, 0.92, [0.85, 0.88, 0.9], 0.45),
                    box(parts.root, this.engine, "remoteCartTop", 1.05, 0.07, 0.75, 0, 0.84, 0.92, [0.3, 0.65, 0.95], 0.85, false),
                    cone(parts.root, this.engine, "remoteUmbrella", 0.85, 0.32, 0, 1.78, 0.85, [0.3, 0.65, 0.95], 12),
                ];
                const label = this.makeLabel(rp.name);
                actor = {
                    parts, label, labelKey: "", tx: rp.x, tz: rp.z, yaw: rp.yaw,
                    aura: null, auraKey: "",
                    samples: [{ t: now, x: rp.x, z: rp.z, yaw: rp.yaw, y: rp.y ?? 0, qg: rp.qg ?? 0 }],
                    speedSm: 0, lod: 0, phase: this.remotes.size % 4, cartParts,
                    vehicleCode: "", vehicleRoot: null,
                    petCode: "", pet: null, petLabel: null, petX: rp.x, petZ: rp.z, petYaw: 0,
                    flag: null, flagKey: "", guildName: "",
                };
                parts.root.transform.setPosition(rp.x, 0, rp.z);
                this.remotes.set(id, actor);
                ui.toast(`👋 ${rp.name} đang ở cùng khu với bạn!`);
            }
            // Mẫu snapshot mới (vị trí/độ cao đổi) -> đẩy vào buffer nội suy.
            const rpY = rp.y ?? 0;
            const rpQg = rp.qg ?? 0;
            const lastSample = actor.samples[actor.samples.length - 1];
            if (rp.x !== actor.tx || rp.z !== actor.tz || rp.yaw !== actor.yaw ||
                rpY !== (lastSample?.y ?? 0) || rpQg !== (lastSample?.qg ?? 0)) {
                const last = actor.samples[actor.samples.length - 1];
                if (last && Math.hypot(rp.x - last.x, rp.z - last.z) > 6) {
                    actor.samples.length = 0; // dịch chuyển xa/spawn: nhảy thẳng
                    actor.parts.root.transform.setPosition(rp.x, rpY, rp.z);
                }
                actor.samples.push({ t: now, x: rp.x, z: rp.z, yaw: rp.yaw, y: rpY, qg: rpQg });
                if (actor.samples.length > 5)
                    actor.samples.shift();
                actor.tx = rp.x;
                actor.tz = rp.z;
                actor.yaw = rp.yaw;
            }
            // Render tại now-120ms, nội suy tuyến tính giữa 2 mẫu kề (ngoại suy
            // tối đa 80ms khi snapshot chậm) — mượt thay vì giật theo nấc 10Hz.
            const renderT = now - 0.12;
            const sm = actor.samples;
            let nx = actor.tx, nz = actor.tz, nyaw = actor.yaw, speed = 0;
            if (sm.length >= 2) {
                let i = sm.length - 1;
                while (i > 0 && sm[i].t > renderT)
                    i--;
                const a = sm[i];
                const b = sm[Math.min(i + 1, sm.length - 1)];
                const span = Math.max(0.001, b.t - a.t);
                const f = clamp((renderT - a.t) / span, 0, 1.8);
                nx = a.x + (b.x - a.x) * f;
                nz = a.z + (b.z - a.z) * f;
                let dy = b.yaw - a.yaw;
                while (dy > Math.PI)
                    dy -= Math.PI * 2;
                while (dy < -Math.PI)
                    dy += Math.PI * 2;
                nyaw = a.yaw + dy * Math.min(1, f);
                // Mẫu cuối quá cũ = người đã đứng yên (không còn snapshot đổi vị trí).
                speed = now - sm[sm.length - 1].t > 0.35 ? 0
                    : Math.hypot(b.x - a.x, b.z - a.z) / span;
            }
            actor.speedSm += (clamp(speed, 0, 5) - actor.speedSm) * Math.min(1, dt * 6);
            const qgSample = qgSampleRemote(actor.samples, renderT);
            const remoteY = qgSample.y;
            actor.parts.root.transform.setPosition(nx, remoteY, nz);
            actor.parts.root.transform.setRotation(0, (nyaw * 180) / Math.PI, 0);
            // Presence xe: remote đang lái thì dựng xe procedural đúng model/màu,
            // ẩn xe hàng, ngồi lái; xuống xe thì gỡ. GLB phân khối lớn của remote
            // cũng dùng bản procedural (đông người không nạp GLB lặp).
            const vCode = rp.vehicle ?? "";
            if (vCode !== actor.vehicleCode) {
                actor.vehicleCode = vCode;
                if (actor.vehicleRoot) {
                    actor.vehicleRoot.destroy();
                    actor.vehicleRoot = null;
                }
                const dec = decodeVehicleCode(vCode);
                for (const e of actor.cartParts)
                    e.isActive = !dec;
                if (dec) {
                    const vm = buildVehicleModel(this.engine, actor.parts.root.createChild("RemoteVehicle"), dec.modelId, { paint: dec.paint, plate: "" });
                    // Xe dựng đầu +X, nhân vật mặt +Z: xoay -90° cho cùng hướng.
                    vm.root.transform.setRotation(0, -90, 0);
                    vm.root.transform.setPosition(0, 0, 0.1);
                    actor.vehicleRoot = vm.root;
                    setAnim(actor.parts, "Sit", this.time);
                }
            }
            // Thú cưng remote (presence pet): dựng/gỡ theo mã, đi theo chủ.
            const petCode = rp.pet ?? "";
            if (petCode !== actor.petCode) {
                actor.petCode = petCode;
                if (actor.pet) {
                    actor.pet.dispose();
                    actor.pet = null;
                }
                if (actor.petLabel) {
                    actor.petLabel.remove();
                    actor.petLabel = null;
                }
                if (petCode) {
                    const built = buildPetFromCode(this.engine, scene.createRootEntity(`RemotePet-${id}`), petCode, true);
                    actor.pet = built.pet;
                    actor.petX = nx - 0.9;
                    actor.petZ = nz + 0.5;
                    const pdef = PET_BY_ID[built.instance.speciesId];
                    actor.petLabel = this.makeLabel(`${pdef?.emoji ?? "🐾"} ${built.instance.name || pdef?.name || ""} Lv${built.instance.level}`);
                }
            }
            if (actor.pet) {
                const ptx = nx - Math.sin(nyaw) * 0.95 - Math.cos(nyaw) * 0.55;
                const ptz = nz - Math.cos(nyaw) * 0.95 + Math.sin(nyaw) * 0.55;
                const pdx = ptx - actor.petX;
                const pdz = ptz - actor.petZ;
                const pdist = Math.hypot(pdx, pdz);
                let pspeed = 0;
                if (pdist > 6) {
                    actor.petX = ptx;
                    actor.petZ = ptz;
                }
                else if (pdist > 0.12) {
                    pspeed = Math.min(6.5, pdist * 3.2);
                    actor.petX += (pdx / pdist) * Math.min(pdist, pspeed * dt);
                    actor.petZ += (pdz / pdist) * Math.min(pdist, pspeed * dt);
                    actor.petYaw = Math.atan2(pdx, pdz);
                }
                actor.pet.root.transform.setPosition(actor.petX, remoteY, actor.petZ);
                actor.pet.root.transform.setRotation(0, (actor.petYaw * 180) / Math.PI, 0);
                actor.pet.setDetail(actor.lod === 0);
                if (actor.lod === 0 || (this.frame + actor.phase) % 2 === 0) {
                    actor.pet.update(dt, this.time + actor.phase, pspeed, remoteY > 0.3);
                }
                if (actor.petLabel) {
                    actor.petLabel.dataset.wx = String(actor.petX);
                    actor.petLabel.dataset.wy = String(1.05 + remoteY);
                    actor.petLabel.dataset.wz = String(actor.petZ);
                    actor.petLabel.style.display = actor.lod < 2 ? "block" : "none";
                }
            }
            // LOD theo khung hình + khoảng cách tới camera (có hysteresis 1.5m).
            const adx = Math.abs(nx - this.camX);
            const distP = Math.hypot(nx - this.playerPos.x, nz - this.playerPos.z);
            const hyst = actor.lod === 2 ? 1.5 : 0;
            const lod = adx > halfW + 3.5 + hyst || distP > 30 + hyst ? 2
                : adx > halfW * 0.8 || distP > detailDist ? 1 : 0;
            if (lod !== actor.lod) {
                actor.lod = lod;
                actor.parts.root.isActive = lod < 2;
                actor.label.style.display = lod < 2 ? "block" : "none";
                setChibiDetail(actor.parts, lod === 0);
                for (const e of actor.cartParts)
                    e.isActive = lod === 0 || crowd <= 16;
            }
            if (lod === 2) {
                hidden++;
                continue;
            }
            if (lod === 0)
                near++;
            else
                far++;
            // Animation: gần mỗi frame, xa 1/2 frame lệch pha theo người.
            if (actor.vehicleRoot) {
                if (actor.parts.state !== "Sit")
                    setAnim(actor.parts, "Sit", this.time);
                updateAnim(actor.parts, dt, this.time, 0);
            }
            else if (lod === 0) {
                updateAnim(actor.parts, dt, this.time, remoteY > 0.05 ? 0 : actor.speedSm);
            }
            else if ((this.frame + actor.phase) % 2 === 0) {
                updateAnim(actor.parts, dt * 2, this.time, remoteY > 0.05 ? 0 : actor.speedSm);
            }
            if (remoteY > 0.03 && !actor.vehicleRoot) {
                const pose = qgPose(qgSample.mode, 0, actor.speedSm, this.time + actor.phase);
                applyQinggongPose(actor.parts, pose, 0, 1);
                if (lod === 0 && pose.windTrail > 0.3) {
                    this.vfx?.emitTrail("qg-trail", nx, remoteY + 0.7, nz, dt, pose.windTrail * 18, nyaw);
                }
            }
            // Nhãn xếp tầng: dòng bang (chip cờ + tên bang màu hạng) / danh
            // hiệu / Lv+tên, LOD theo khoảng cách + đông người (không chồng chữ).
            const guildSum = sanitizeGuildSummary(rp.guildSummary) ??
                this.guildByName.get(rp.name) ?? null;
            if (guildSum)
                this.guildByName.set(rp.name, guildSum);
            const labelLod = labelLodFor({
                dist: distP, crowd,
                sameGuild: Boolean(guildSum && this.myGuild && guildSum.name === this.myGuild.name),
                quality: this.quality,
            });
            const rt2 = titleById(rp.titleId) ?? titleForLevel(rp.level ?? 1);
            const tier2 = titleTier(rt2.level);
            const plateOpts = {
                name: rp.name, level: rp.level ?? 1,
                titleName: rt2.name, titleIcon: rt2.icon, titleColor: tier2.color,
                titleGlow: tier2.glow, guild: guildSum,
                couple: this.couplePartner === rp.name, lod: Math.min(labelLod, 2),
            };
            const labelKey = nameplateKey(plateOpts);
            if (labelKey !== actor.labelKey) {
                actor.labelKey = labelKey;
                actor.label.innerHTML = buildNameplateHtml(plateOpts);
            }
            actor.label.style.display = labelLod >= 3 ? "none" : "block";
            // Cờ bang sau lưng: dựng lại khi flagRev/khóa đổi, LOD sóng/ẩn xa.
            const flagKey = guildFlagKey(guildSum);
            if (flagKey !== actor.flagKey) {
                actor.flagKey = flagKey;
                actor.guildName = guildSum?.name ?? "";
                if (actor.flag) {
                    actor.flag.destroy();
                    actor.flag = null;
                }
                if (guildSum) {
                    actor.flag = buildGuildFlag(this.engine, actor.parts.root, guildSum, "back", actor.phase * 1.7);
                }
            }
            if (actor.flag) {
                const detail = flagDetailFor({ dist: distP, crowd, quality: this.quality });
                actor.flag.setDetail(detail);
                actor.flag.setVisible(detail > 0 && !actor.vehicleRoot);
                if (detail > 0 && (lod === 0 || (this.frame + actor.phase) % 2 === 0)) {
                    actor.flag.update(this.time, detail);
                }
            }
            // Hào quang remote theo danh hiệu họ đeo; cài đặt giảm/tắt + quality
            // scaler + khoảng cách/đông người quyết định mức chi tiết (setDetail,
            // không hủy/dựng lại khi quality đổi).
            const othersSetting = store.s.auraOthers ?? 2;
            const auraKey = `${rp.titleId ?? ""}|${rp.level ?? 1}|${othersSetting > 0}`;
            if (auraKey !== actor.auraKey) {
                actor.auraKey = auraKey;
                if (actor.aura) {
                    actor.aura.destroy();
                    actor.aura = null;
                }
                if (othersSetting > 0) {
                    const rt = titleById(rp.titleId) ?? titleForLevel(rp.level ?? 1);
                    actor.aura = buildAura(this.engine, actor.parts.root, titleTier(rt.level), 2);
                }
            }
            if (actor.aura) {
                const wantDetail = distP > auraDist ? 0
                    : Math.min(othersSetting, this.quality, lod === 0 ? 2 : 1);
                actor.aura.setDetail(wantDetail);
                actor.aura.setVisible(distP <= auraDist + 6);
                // Hạt/vòng quay: gần mỗi frame, xa 1/3 frame lệch pha.
                if (lod === 0 || (this.frame + actor.phase) % 3 === 0)
                    actor.aura.update(this.time);
            }
            actor.label.dataset.wx = String(nx);
            actor.label.dataset.wy = String(2.0 + remoteY);
            actor.label.dataset.wz = String(nz);
        }
        // Dọn actor đã rời khu/offline (duyệt Map, xóa tại chỗ không cấp phát).
        for (const [id, actor] of this.remotes) {
            const rp = online.players.get(id);
            if (!rp || (rp.area && rp.area !== this.area)) {
                actor.aura?.destroy();
                actor.flag?.destroy();
                actor.pet?.dispose();
                actor.petLabel?.remove();
                actor.parts.root.destroy();
                actor.label.remove();
                this.remotes.delete(id);
            }
        }
        this.lodCounts = { near, far, hidden };
    }
    projectLabels() {
        // Cập nhật neo bong bóng + tên người chơi theo vị trí hiện tại mỗi frame
        for (const [el, get] of this.bubbleAnchors) {
            if (!el.isConnected) {
                this.bubbleAnchors.delete(el);
                continue;
            }
            const a = get();
            el.dataset.wx = String(a.x);
            el.dataset.wy = String(a.y);
            el.dataset.wz = String(a.z);
        }
        if (this.playerLabel) {
            const show = this.started && !this.creating;
            const disp = show ? "block" : "none";
            if (this.playerLabel.style.display !== disp)
                this.playerLabel.style.display = disp;
            if (show) {
                this.playerLabel.dataset.wx = String(this.playerPos.x);
                this.playerLabel.dataset.wy = String(1.98 + this.qg.y);
                this.playerLabel.dataset.wz = String(this.playerPos.z);
            }
        }
        const canvas = $("game-canvas");
        const scale = canvas.width > 0 && canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        // Cache danh sách nhãn (querySelectorAll mỗi frame khi 40 nhãn là thừa),
        // chỉ quét lại khi số phần tử con của #bubbles đổi.
        const bubblesEl = $("bubbles");
        if (bubblesEl.childElementCount !== this.labelElsCount) {
            this.labelElsCount = bubblesEl.childElementCount;
            this.labelEls = [...bubblesEl.querySelectorAll(".name-tag, .bubble")];
        }
        for (const el of this.labelEls) {
            if (!el.isConnected || el.style.display === "none" || el.dataset.wx === undefined)
                continue;
            this.tmpPoint.set(Number(el.dataset.wx), Number(el.dataset.wy), Number(el.dataset.wz));
            this.camera.worldToScreenPoint(this.tmpPoint, this.tmpScreen);
            const sx = this.tmpScreen.x / scale;
            const sy = this.tmpScreen.y / scale;
            if (sx < -80 || sx > vw + 80 || sy < -40 || sy > vh + 40) {
                if (el.style.visibility !== "hidden")
                    el.style.visibility = "hidden";
            }
            else {
                if (el.style.visibility !== "visible")
                    el.style.visibility = "visible";
                // transform (compositor) thay left/top (layout), làm tròn 0.5px và
                // bỏ qua ghi style khi vị trí không đổi.
                const pos = `${Math.round(sx * 2) / 2},${Math.round(sy * 2) / 2}`;
                if (this.labelPosCache.get(el) !== pos) {
                    this.labelPosCache.set(el, pos);
                    el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -100%)`;
                }
            }
        }
    }
    // ---------------- Chat ----------------
    wireChat() {
        this.renderChatChannels();
        const send = () => {
            const input = $("chat-input");
            const text = input.value.trim();
            if (!text)
                return;
            input.value = "";
            this.sendChat(text);
        };
        $("chat-send").addEventListener("click", send);
        $("chat-input").addEventListener("keydown", (e) => {
            if (e.key === "Enter")
                send();
        });
        $("chat-toggle").addEventListener("click", () => this.setChatOpen(true));
        $("chat-preview").addEventListener("click", () => this.setChatOpen(true));
        // Chạm/click ngoài khung chat -> thu gọn lại (không chặn thao tác game).
        document.addEventListener("pointerdown", (e) => {
            if (!this.chatOpen || !this.started)
                return;
            const t = e.target;
            if (t.closest("#chat-box, #chat-toggle, #chat-preview"))
                return;
            this.setChatOpen(false);
        }, true);
    }
    /** Mở/đóng chat: đóng = chỉ nút 💬 + huy hiệu chưa đọc; nhớ trong phiên. */
    setChatOpen(open) {
        this.chatOpen = open;
        try {
            sessionStorage.setItem("hangrong.chatOpen", open ? "1" : "0");
        }
        catch { /* riêng tư */ }
        $("chat-box").classList.toggle("hidden", !open);
        $("chat-toggle").style.display = open || !this.started ? "none" : "block";
        if (open) {
            this.chatUnread = 0;
            this.updateChatBadge();
            $("chat-preview").style.display = "none";
            this.renderChatLog();
        }
    }
    updateChatBadge() {
        const badge = $("chat-badge");
        badge.textContent = this.chatUnread > 99 ? "99+" : String(this.chatUnread);
        badge.style.display = this.chatUnread > 0 ? "flex" : "none";
    }
    renderChatChannels() {
        const channels = [
            ["world", "🌍 Thế giới"], ["area", "🏘️ Khu phố"], ["guild", "🏮 Hội"], ["dm", "💬 Riêng"],
        ];
        $("chat-channels").innerHTML = channels.map(([id, label]) => `<button class="chan-btn${ui.chatChannel === id ? " sel" : ""}" data-chan="${id}">${label}${id === "dm" && ui.chatTarget ? `: ${esc(ui.chatTarget)}` : ""}</button>`).join("") +
            `<button class="chan-btn" data-chan="hide">▾ Ẩn</button>`;
        $("chat-channels").querySelectorAll("[data-chan]").forEach((b) => {
            b.addEventListener("click", () => {
                const chan = b.dataset.chan;
                if (chan === "hide") {
                    this.setChatOpen(false);
                    return;
                }
                ui.chatChannel = chan;
                this.renderChatChannels();
                this.renderChatLog();
            });
        });
        this.renderChatLog();
    }
    addChat(channel, from, text, sys = false) {
        this.chatLog.push({ channel, from, text, sys });
        if (this.chatLog.length > 120)
            this.chatLog.shift();
        void idbSet("chat-cache", this.chatLog.slice(-40));
        if (this.chatOpen) {
            this.renderChatLog();
        }
        else if (this.started && !sys && from && from !== store.s.name) {
            // Chat đang ẩn: chỉ huy hiệu + thông báo ngắn cạnh nút chat (4s),
            // không che nhân vật/joystick/top bar.
            this.chatUnread++;
            this.updateChatBadge();
            const preview = $("chat-preview");
            preview.textContent = `💬 ${from}: ${text}`;
            preview.style.display = "block";
            window.clearTimeout(this.chatPreviewTimer);
            this.chatPreviewTimer = window.setTimeout(() => { preview.style.display = "none"; }, 4000);
        }
    }
    renderChatLog() {
        const log = $("chat-log");
        const chan = ui.chatChannel;
        const rows = this.chatLog.filter((c) => c.sys || c.channel === chan || (chan === "world" && c.channel === "area"));
        log.innerHTML = rows.slice(-40).map((c) => {
            if (c.sys)
                return `<div class="sys">${esc(c.text)}</div>`;
            const bare = c.from.replace(/^\S+\s+/, "");
            const sum = this.guildByName.get(c.from) ?? this.guildByName.get(bare);
            const chip = sum ? guildFlagChipHtml(sum) : "";
            return `<div class="${c.channel === "dm" ? "dm" : ""}">${chip}<b>${esc(c.from)}:</b> ${esc(c.text)}</div>`;
        }).join("");
        log.scrollTop = log.scrollHeight;
    }
    sendChat(text) {
        if (text.startsWith("/")) {
            this.chatCommand(text);
            return;
        }
        const chan = ui.chatChannel;
        if (!online.connected) {
            this.addChat(chan, store.s.name, text);
            // NPC trả lời rule-based theo ngữ cảnh (đối thoại kịch bản, không phải AI)
            window.setTimeout(() => {
                const neighbor = pick(NEIGHBORS);
                const replies = [
                    ...neighbor.lines,
                    store.s.weather === "mua" ? "Mưa vầy bán chậm quá con ơi…" : "Trời đẹp, khách đông ghê!",
                    store.s.priceTier === 2 ? "Giá chát vậy khách chạy hết đó nghen." : "Giá vậy là hợp lý rồi.",
                    `Hôm nay bán được ${store.s.today.served} khách rồi hả? Giỏi quá!`,
                ];
                this.addChat(chan, neighbor.name, pick(replies));
            }, 700);
            return;
        }
        if (chan === "world") {
            online.sendChat(text);
        }
        else {
            void online.social("chatChannel", {
                channel: chan, target: ui.chatTarget, text, area: this.area,
            }).then((res) => {
                if (res?.ok === false)
                    ui.toast(`Không gửi được: ${String(res.reason ?? "")}`);
                // Server echo tin của chính người gửi qua event chat — không thêm local để tránh trùng.
            });
        }
        this.showBubbleAt(this.playerPos.x, 2.15, this.playerPos.z, text.slice(0, 40), 2600, this.playerAnchor(2.15));
    }
    chatCommand(text) {
        const [cmd, ...rest] = text.slice(1).split(" ");
        const arg = rest.join(" ");
        switch (cmd.toLowerCase()) {
            case "help":
                this.addChat(ui.chatChannel, "", "Lệnh: /rao (rao hàng) · /emote wave|happy|dance · /khu street|market|fashion|cafe|buidoi · /dm <tên> <tin>", true);
                break;
            case "rao":
                this.raoHang();
                break;
            case "emote": {
                const map = { wave: "Wave", happy: "Happy", dance: "Victory", sad: "Sad", sit: "Sit" };
                setAnim(this.player, map[arg.toLowerCase()] ?? "Wave", this.time, 2.2);
                break;
            }
            case "khu": {
                const areas = ["street", "market", "fashion", "cafe", "buidoi"];
                const target = areas.find((a) => a === arg.toLowerCase());
                if (target)
                    this.switchArea(target);
                else
                    this.addChat(ui.chatChannel, "", "Khu hợp lệ: street, market, fashion, cafe, buidoi", true);
                break;
            }
            case "dm": {
                const [target, ...msg] = arg.split(" ");
                if (target && msg.length) {
                    ui.chatChannel = "dm";
                    ui.chatTarget = target;
                    this.renderChatChannels();
                    this.sendChat(msg.join(" "));
                }
                break;
            }
            default:
                this.addChat(ui.chatChannel, "", `Không biết lệnh /${cmd}. Gõ /help nhé.`, true);
        }
    }
    // ---------------- GameApi cho UI ----------------
    api() {
        const game = this;
        return {
            online: () => online.connected,
            leaderboard: () => online.leaderboard,
            guildWelfarePct: () => game.guildWelfare,
            questProgress: (metric) => {
                const t = store.s.today;
                return metric === "served" ? t.served : metric === "revenue" ? t.revenue
                    : metric === "items" ? t.items : metric === "rao" ? t.rao : 0;
            },
            achievementProgress: (metric) => {
                const s = store.s;
                return metric === "totalServed" ? s.totals.served : metric === "totalRevenue" ? s.totals.revenue
                    : metric === "level" ? s.level : metric === "rep" ? s.reputation
                        : metric === "battleWins" ? s.totals.battleWins : metric === "gifts" ? s.totals.gifts : 0;
            },
            async buyGood(id, qty) {
                const g = GOOD_BY_ID[id];
                const welfareMul = 1 - game.guildWelfare / 100;
                const unit = Math.round(store.buyPrice(id) * welfareMul);
                const goodsCost = unit * qty;
                const total = goodsCost + BALANCE.transportFee;
                if (store.s.cash < total) {
                    ui.toast(`Không đủ tiền! Cần ${fmt(total)} (hàng ${fmt(goodsCost)} + vận chuyển ${fmt(BALANCE.transportFee)}).`);
                    return;
                }
                if (store.stock(id) + qty > store.capacityOf(id)) {
                    ui.toast(`Kho ${g.name} đầy (${store.stock(id)}/${store.capacityOf(id)}). Nâng cấp gian để chứa thêm.`);
                    return;
                }
                const ok = await game.transact("buy", `Nhập ${g.name} ×${qty} từ chợ đầu mối`, -goodsCost, id, qty);
                if (!ok)
                    return;
                await game.transact("transport", "Phí vận chuyển chợ đầu mối", -BALANCE.transportFee);
                audio.coin();
                ui.toast(`🧺 Đã nhập ${g.name} ×${qty}. Kho hiện có ${store.stock(id)}.`);
                if (!store.s.shelf.includes(id) && store.s.shelf.length < store.stallTierDef().shelfSlots) {
                    store.s.shelf.push(id);
                    store.save();
                    game.refreshShelf();
                    game.buildCart();
                }
            },
            toggleShelf(id) {
                const shelf = store.s.shelf;
                if (shelf.includes(id)) {
                    store.s.shelf = shelf.filter((x) => x !== id);
                }
                else {
                    if (shelf.length >= store.stallTierDef().shelfSlots) {
                        ui.toast(`Kệ đầy (${store.stallTierDef().shelfSlots} món). Gỡ món khác hoặc nâng cấp gian.`);
                        return;
                    }
                    shelf.push(id);
                }
                store.save();
                game.refreshShelf();
                game.buildCart();
            },
            setPriceTier(i) {
                store.s.priceTier = i;
                store.save();
                ui.toast(`💲 Mức giá: ${BALANCE.priceTiers[i].name} (×${BALANCE.priceTiers[i].mul})`);
            },
            toggleStallOpen() {
                store.s.stallOpen = !store.s.stallOpen;
                store.save();
                ui.toast(store.s.stallOpen ? "🟢 Gian hàng đã mở, khách bắt đầu ghé!" : "🔴 Đã đóng gian, khách sẽ không ghé nữa.");
            },
            setBusinessType(t) {
                store.s.businessType = t;
                store.save();
                ui.toast(`🏪 Loại hình kinh doanh: ${t}`);
            },
            async buyStallSlot(slot) {
                if (store.s.cash < BALANCE.stallSlotCost) {
                    ui.toast(`Cần ${fmt(BALANCE.stallSlotCost)} để mua vị trí gian.`);
                    return;
                }
                const ok = await game.transact("spend", `Mua vị trí gian hàng số ${slot + 1}`, -BALANCE.stallSlotCost);
                if (!ok)
                    return;
                store.s.stallSlot = slot;
                store.save();
                game.buildWorld();
                game.refreshShelf();
                game.buildCart();
                ui.toast(`🏪 Chúc mừng! Gian số ${slot + 1} là của bạn. Bày hàng lên kệ và bán thôi!`);
                audio.happy();
                game.confetti();
                if (online.connected)
                    void online.social("feedPost", { text: `vừa mua gian hàng số ${slot + 1}! 🏪` });
            },
            async upgradeStall() {
                const next = STALL_TIERS[store.s.stallTier + 1];
                if (!next)
                    return;
                if (store.s.cash < next.cost) {
                    ui.toast(`Cần ${fmt(next.cost)} để nâng lên ${next.name}.`);
                    return;
                }
                const ok = await game.transact("spend", `Nâng cấp gian hàng: ${next.name}`, -next.cost);
                if (!ok)
                    return;
                store.s.stallTier++;
                store.save();
                game.buildWorld();
                game.refreshShelf();
                game.buildCart();
                ui.toast(`⬆️ Gian hàng đã thành ${next.name}! Kho ×${next.capacityMul}, phục vụ ×${next.serveMul}.`);
                audio.happy();
                game.confetti();
            },
            async buyDecor(id) {
                const decor = DECORS.find((d) => d.id === id);
                if (!decor || store.s.decors.includes(id))
                    return;
                if (store.s.cash < decor.cost) {
                    ui.toast(`Cần ${fmt(decor.cost)}.`);
                    return;
                }
                const ok = await game.transact("spend", `Trang trí: ${decor.name}`, -decor.cost);
                if (!ok)
                    return;
                store.s.decors.push(id);
                store.save();
                ui.toast(`${decor.emoji} Đã mua ${decor.name}! ${decor.desc}`);
                audio.coin();
            },
            async unlockDistrict(id) {
                const district = DISTRICTS.find((d) => d.id === id);
                if (!district)
                    return;
                if (store.s.level < district.unlockLevel) {
                    ui.toast(`Cần cấp ${district.unlockLevel}.`);
                    return;
                }
                if (store.s.cash < district.unlockCost) {
                    ui.toast(`Cần ${fmt(district.unlockCost)} để mở ${district.name}.`);
                    return;
                }
                const ok = await game.transact("spend", `Mở khóa ${district.name}`, -district.unlockCost);
                if (!ok)
                    return;
                store.s.unlockedDistricts.push(id);
                store.save();
                ui.toast(`🗺️ Đã mở ${district.name}! Bấm "Chuyển tới" để qua bán.`);
                audio.happy();
                game.confetti();
            },
            switchDistrict(id) {
                store.s.districtId = id;
                store.save();
                game.area = "street";
                online.area = "street";
                document.querySelectorAll("[data-area]").forEach((b) => b.classList.toggle("sel", b.dataset.area === "street"));
                game.buildWorld();
                game.refreshShelf();
                ui.toast(`📍 Đã chuyển tới ${store.district().name}. Thuê ${fmt(store.district().rentPerDay)}/ngày.`, 4200);
            },
            async buyFashion(id) {
                const item = FASHION.find((f) => f.id === id);
                if (!item || store.s.fashionOwned.includes(id))
                    return;
                if (store.s.cash < item.cost) {
                    ui.toast(`Cần ${fmt(item.cost)}.`);
                    return;
                }
                const ok = await game.transact("spend", `Mua thời trang: ${item.name}`, -item.cost);
                if (!ok)
                    return;
                store.s.fashionOwned.push(id);
                store.s.fashionEquipped[item.slot] = id;
                store.save();
                applyFashion(game.engine, game.player, store.s.fashionEquipped, store.s.appearance.shirt);
                ui.toast(`${item.emoji} Đã mua & mặc ${item.name}! Chỉ số đã tăng.`);
                audio.happy();
                game.refreshHud();
            },
            equipFashion(id) {
                const item = FASHION.find((f) => f.id === id);
                if (!item)
                    return;
                if (store.s.fashionEquipped[item.slot] === id)
                    delete store.s.fashionEquipped[item.slot];
                else
                    store.s.fashionEquipped[item.slot] = id;
                store.save();
                applyFashion(game.engine, game.player, store.s.fashionEquipped, store.s.appearance.shirt);
                audio.pop();
                game.refreshHud();
            },
            async claimQuest(id) {
                const quest = DAILY_QUESTS.find((q) => q.id === id);
                if (!quest || store.s.questsClaimed.includes(`${store.s.day}:${id}`))
                    return;
                store.s.questsClaimed.push(`${store.s.day}:${id}`);
                store.save();
                await game.transact("earn", `Thưởng nhiệm vụ: ${quest.name}`, quest.rewardCash);
                const leveled = await game.gainXp(quest.rewardXp, "quest");
                ui.toast(`📜 Hoàn thành "${quest.name}"! +${fmt(quest.rewardCash)} +${quest.rewardXp} XP${leveled ? ` · Lên cấp ${store.s.level}!` : ""}`);
                audio.happy();
                game.refreshHud();
            },
            async claimAchievement(id) {
                const ach = ACHIEVEMENTS.find((a) => a.id === id);
                if (!ach || store.s.achievementsClaimed.includes(id))
                    return;
                store.s.achievementsClaimed.push(id);
                store.save();
                await game.transact("earn", `Thưởng thành tựu: ${ach.name}`, ach.rewardCash);
                await game.gainXp(30, "achievement");
                ui.toast(`🏅 Thành tựu "${ach.name}"! +${fmt(ach.rewardCash)} +30 XP`);
                audio.happy();
                game.confetti();
            },
            async neighborAction(id, action) {
                const neighbor = NEIGHBORS.find((n) => n.id === id);
                if (!neighbor)
                    return;
                const friendly = (delta) => {
                    store.s.friendliness[id] = (store.s.friendliness[id] ?? 0) + delta;
                    store.save();
                };
                if (action === "visit") {
                    ui.closePanel();
                    if (game.area !== "street")
                        game.switchArea("street");
                    const npc = game.npcs.find((n) => n.role === `neighbor:${id}`);
                    if (npc)
                        game.playerPos.x = clamp(npc.homeX + 1.6, -28, 28);
                    store.s.totals.visits++;
                    store.s.visitHistory.unshift({ name: neighbor.name, day: store.s.day, note: "ghé thăm, chào hỏi" });
                    friendly(2);
                    setAnim(game.player, "Wave", game.time, 2);
                    ui.modal(`👋 ${neighbor.name}`, `"${pick(neighbor.lines)}"<br><span class="muted">${neighbor.stallName} · chuyên ${neighbor.specialty} · thân thiện ${store.s.friendliness[id]}</span>`, [{ label: "Chào hàng xóm! 👋", primary: true }]);
                }
                else if (action === "gift") {
                    const items = GOODS.filter((g) => store.stock(g.id) > 0);
                    if (!items.length) {
                        ui.toast("Kho trống, không có gì để tặng!");
                        return;
                    }
                    const item = items[0];
                    const ok = await game.transact("gift", `Tặng ${item.name} cho ${neighbor.name}`, 0, item.id, -1);
                    if (!ok)
                        return;
                    store.s.totals.gifts++;
                    friendly(5);
                    setAnim(game.player, "Gift", game.time, 1.8);
                    ui.toast(`🎁 Tặng ${item.emoji} ${item.name} cho ${neighbor.name}. "${neighbor.name} cảm ơn rối rít!" Thân thiện +5.`);
                    audio.happy();
                    game.checkAchievements();
                }
                else if (action === "oantuti") {
                    ui.modal(`✂️ Oẳn tù tì với ${neighbor.name}`, "Thắng nhận 20.000đ, hòa chơi lại, thua mất 10.000đ. Ra chiêu nào?", [0, 1, 2].map((choice) => ({
                        label: OAN_LABEL[choice],
                        primary: choice === 1,
                        fn: () => {
                            const npcChoice = Math.floor(Math.random() * 3);
                            const result = oanTuTi(choice, npcChoice);
                            friendly(1);
                            if (result > 0) {
                                void game.transact("earn", `Thắng oẳn tù tì ${neighbor.name}`, 20000);
                                ui.toast(`🏆 Bạn ${OAN_LABEL[choice]} thắng ${neighbor.name} ${OAN_LABEL[npcChoice]}! +20.000đ`);
                                audio.happy();
                            }
                            else if (result < 0) {
                                void game.transact("spend", `Thua oẳn tù tì ${neighbor.name}`, -Math.min(10000, store.s.cash));
                                ui.toast(`😵 Bạn ${OAN_LABEL[choice]} thua ${neighbor.name} ${OAN_LABEL[npcChoice]}. −10.000đ`);
                                audio.sad();
                            }
                            else {
                                ui.toast(`🤝 Hòa! Cả hai cùng ${OAN_LABEL[choice]}.`);
                            }
                            game.refreshHud();
                        },
                    })));
                }
                else if (action === "help") {
                    const commission = Math.round(rand(25000, 60000));
                    await game.transact("earn", `Hoa hồng trông hàng hộ ${neighbor.name}`, commission);
                    friendly(4);
                    store.s.visitHistory.unshift({ name: neighbor.name, day: store.s.day, note: "trông hàng hộ" });
                    store.save();
                    setAnim(game.player, "Shop", game.time, 2);
                    ui.toast(`🛎️ Trông hàng hộ ${neighbor.name} một lúc, bán được mấy món. Hoa hồng ${fmt(commission)}! Thân thiện +4.`, 4500);
                    audio.coin();
                }
                else if (action === "tease") {
                    friendly(1);
                    ui.modal(`😜 Trêu ${neighbor.name}`, `Bạn rao to át cả phố. ${neighbor.name} cười: "${pick(neighbor.tease)}"`, [{ label: "Haha 😆", primary: true }]);
                    audio.pop();
                }
                else if (action === "profile") {
                    ui.modal(`🧾 Hồ sơ ${neighbor.name}`, `<b>${neighbor.stallName}</b><br>Cấp ${neighbor.level} · Danh tiếng ${neighbor.reputation} · Chuyên ${neighbor.specialty}<br>
             Thân thiện với bạn: ${store.s.friendliness[id] ?? 0}<br>
             <span class="muted">"${pick(neighbor.lines)}"</span>`, [{ label: "Đóng", primary: true }]);
                }
            },
            async social(action, payload = {}) {
                const res = await online.social(action, payload);
                // Các action làm đổi tiền/kho phía server → đồng bộ lại
                if (res && res.ok !== false && ["guildCreate", "guildDonate", "mailSend", "mailClaim",
                    "marketSell", "marketBuy", "marketCancel", "coupleGift"].includes(action)) {
                    await game.syncAccountFromServer();
                    if (action === "guildCreate" || action === "guildDonate") {
                        const info = await online.social("guildInfo");
                        game.guildWelfare = Number(info?.welfarePct ?? 0);
                    }
                }
                return res;
            },
            async giftItemTo(name, itemId) {
                const res = await online.social("mailSend", {
                    target: name, subject: "Quà tặng từ hàng xóm 🎁",
                    body: `${store.s.name} tặng bạn món này, chúc buôn may bán đắt!`,
                    itemId, qty: 1, cash: 0,
                });
                if (res?.ok === false) {
                    ui.toast(`Không tặng được: ${String(res.reason ?? "")}`);
                    return;
                }
                store.s.totals.gifts++;
                store.save();
                await game.syncAccountFromServer();
                ui.toast(`🎁 Đã gửi ${GOOD_BY_ID[itemId]?.name} cho ${name} qua hộp thư.`);
                audio.happy();
            },
            async battleNpc(fighterId) {
                const fighter = FIGHTERS.find((f) => f.id === fighterId);
                if (!fighter)
                    return;
                ui.closePanel();
                if (game.area !== "buidoi")
                    game.switchArea("buidoi");
                game.playerPos = { x: -1.6, z: 0.4 };
                const npc = game.npcs.find((n) => n.role === `fighter:${fighterId}`);
                if (npc) {
                    npc.targetX = 1.6;
                    npc.homeX = 1.6;
                }
                setAnim(game.player, "Fighting", game.time, 3.2);
                if (npc)
                    setAnim(npc.parts, "Fighting", game.time, 3.2);
                audio.hit();
                const result = simulateBattle({ name: store.s.name, damage: store.damage, defense: store.defense, health: store.healthMax, beauty: store.beauty, intelligence: store.intelligence }, { name: fighter.name, damage: fighter.damage, defense: fighter.defense, health: fighter.health, beauty: fighter.beauty, intelligence: fighter.intelligence });
                window.setTimeout(() => {
                    void (async () => {
                        if (result.win) {
                            store.s.totals.battleWins++;
                            store.s.reputation += fighter.rewardRep;
                            store.save();
                            await game.transact("earn", `Thắng Bụi Đời: ${fighter.name}`, fighter.rewardCash);
                            await game.gainXp(20, "battleNpc");
                            setAnim(game.player, "Victory", game.time, 2.4);
                            if (npc)
                                setAnim(npc.parts, "Defeat", game.time, 2.4);
                            audio.happy();
                            game.confetti();
                            if (online.connected)
                                void online.social("feedPost", { text: `vừa thắng ${fighter.name} ở Bụi Đời Chợ Cá! 🐟🏆` });
                        }
                        else {
                            await game.gainXp(6, "battleNpc");
                            store.s.health = Math.max(5, store.s.health - 15);
                            store.save();
                            setAnim(game.player, "Defeat", game.time, 2.4);
                            if (npc)
                                setAnim(npc.parts, "Victory", game.time, 2.4);
                            audio.sad();
                        }
                        ui.modal(`🐟 Bụi Đời Chợ Cá vs ${fighter.name}`, `<div class="log-box">${result.log.map(esc).join("<br>")}</div>` +
                            (result.win
                                ? `<p style="margin-top:8px">🏆 Nhận ${fmt(fighter.rewardCash)} + ${fighter.rewardRep} danh tiếng.</p>`
                                : `<p style="margin-top:8px">😵 Thua rồi, sức bền −15. Mặc thêm thời trang tăng chỉ số rồi phục thù!</p>`), [{ label: "OK", primary: true }]);
                        game.refreshHud();
                        game.checkAchievements();
                    })();
                }, 900);
            },
            async selectTitle(id) {
                if (!id) { // bỏ chọn: tự đeo danh hiệu cao nhất theo cấp
                    if (online.connected)
                        await online.social("titleSelect", { id: "" });
                    store.s.selectedTitle = "";
                    store.save();
                    game.refreshPlayerTitle(true);
                    if (ui.panelOpen())
                        ui.renderPanel();
                    return;
                }
                const t = titleById(id);
                if (!t || store.s.level < t.level) {
                    ui.toast("🔒 Danh hiệu chưa mở khóa.");
                    return;
                }
                if (online.connected) {
                    const res = await online.social("titleSelect", { id });
                    if (!res?.ok) {
                        ui.toast(`🚫 Server từ chối đeo danh hiệu (${String(res?.reason ?? "lỗi")}).`);
                        return;
                    }
                }
                store.s.selectedTitle = id;
                store.save();
                game.refreshPlayerTitle(true);
                audio.happy();
                ui.toast(`🏅 Đã đeo danh hiệu ${t.icon} ${t.name} — hào quang đã đổi theo bậc!`);
                if (ui.panelOpen())
                    ui.renderPanel();
            },
            async claimTitleReward(id) {
                const t = titleById(id);
                if (!t || store.s.level < t.level) {
                    ui.toast("🔒 Danh hiệu chưa mở khóa.");
                    return;
                }
                if ((store.s.titleRewardsClaimed ?? []).includes(id)) {
                    ui.toast("Đã nhận thưởng danh hiệu này rồi.");
                    return;
                }
                if (online.connected) {
                    const res = await online.social("titleClaim", { id });
                    if (!res?.ok) {
                        ui.toast(`🚫 Server từ chối nhận thưởng (${String(res?.reason ?? "lỗi")}).`);
                        return;
                    }
                    store.s.cash = Number(res.cash ?? store.s.cash);
                    if (Array.isArray(res.titleRewards))
                        store.s.titleRewardsClaimed = res.titleRewards;
                }
                else {
                    store.s.titleRewardsClaimed = [...(store.s.titleRewardsClaimed ?? []), id];
                    store.applyTx("earn", `Thưởng danh hiệu ${t.name}`, t.reward);
                }
                if (!(store.s.titleRewardsClaimed ?? []).includes(id)) {
                    store.s.titleRewardsClaimed = [...(store.s.titleRewardsClaimed ?? []), id];
                }
                store.save();
                audio.coin();
                game.confetti();
                ui.toast(`🎁 Nhận thưởng danh hiệu ${t.icon} ${t.name}: +${fmt(t.reward)}!`);
                game.refreshHud();
                if (ui.panelOpen())
                    ui.renderPanel();
            },
            async allocPotential(key) {
                if (online.connected) {
                    const res = await online.social("potentialAlloc", { id: key });
                    if (!res?.ok) {
                        ui.toast(`🚫 Server từ chối phân bổ điểm (${String(res?.reason ?? "lỗi")}).`);
                        return;
                    }
                    if (res.potential)
                        store.s.potential = res.potential;
                    if (typeof res.cash === "number")
                        store.s.cash = res.cash;
                }
                else if (key === "reset") {
                    if (store.s.cash < 50000) {
                        ui.toast("Không đủ 50.000đ để tẩy điểm.");
                        return;
                    }
                    store.applyTx("spend", "Tẩy điểm tiềm năng", -50000);
                    store.s.potential = { str: 0, vit: 0, agi: 0, int: 0, luk: 0 };
                }
                else if (!store.allocPotential(key)) {
                    ui.toast("Hết điểm tiềm năng — lên cấp để có thêm (+3/cấp).");
                    return;
                }
                store.save();
                audio.happy();
                ui.toast(key === "reset" ? "↩️ Đã tẩy điểm tiềm năng." : "✨ Đã cộng điểm tiềm năng!");
                game.refreshHud();
                if (ui.panelOpen())
                    ui.renderPanel();
            },
            previewTitle(id) {
                const t = titleById(id);
                if (!t || store.s.level < t.level) {
                    ui.toast("🔒 Mở khóa danh hiệu rồi mới xem trước được.");
                    return;
                }
                game.auraPreviewTitleId = id;
                game.auraPreviewUntil = game.time + 6;
                game.refreshPlayerTitle(true);
                ui.toast(`👁️ Xem trước hào quang ${t.icon} ${t.name} trong 6 giây.`, 4200);
            },
            auraSettingsChanged() {
                game.refreshPlayerTitle(true);
                for (const actor of game.remotes.values())
                    actor.auraKey = "";
                if (ui.panelOpen())
                    ui.renderPanel();
            },
            vfxSettingsChanged() {
                game.vfx?.setSettings(game.vfxSettings());
                game.vfx?.setQuality(game.quality, online.players.size);
                if (ui.panelOpen())
                    ui.renderPanel();
            },
            settingsChanged() {
                audio.enabled = store.s.soundOn;
                if (!store.s.soundOn) {
                    audio.setMusic(false);
                    store.s.musicOn = false;
                }
                game.refreshActionLabels();
                if (ui.panelOpen())
                    ui.renderPanel();
            },
            photoMode() {
                // Chụp canvas: render 1 frame rồi lấy ảnh (preserveDrawingBuffer không bật
                // nên chụp ngay sau frame bằng toDataURL trong rAF).
                requestAnimationFrame(() => {
                    const canvas = $("game-canvas");
                    try {
                        const url = canvas.toDataURL("image/png");
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `hang-rong-ngay${store.s.day}.png`;
                        a.click();
                        ui.toast("📸 Đã chụp gian hàng và tải ảnh về máy!");
                        if (navigator.share) {
                            void fetch(url).then((r) => r.blob()).then((blob) => {
                                const file = new File([blob], "hang-rong.png", { type: "image/png" });
                                if (navigator.canShare?.({ files: [file] })) {
                                    return navigator.share({ files: [file], title: "Gian hàng của tôi ở Ông Chủ Chợ Lớn" });
                                }
                                return undefined;
                            }).catch(() => { });
                        }
                    }
                    catch {
                        ui.toast("Trình duyệt không cho chụp canvas lúc này.");
                    }
                });
            },
            resetGame() {
                store.reset();
                location.reload();
            },
            async coupleNpc(neighborId) {
                const neighbor = NEIGHBORS.find((n) => n.id === neighborId);
                if (!neighbor)
                    return;
                const friendly = store.s.friendliness[neighborId] ?? 0;
                if (friendly < 10) {
                    ui.toast(`💌 ${neighbor.name} cười: "Mới quen mà đòi ghép đôi hả? Thân thiện thêm đi (hiện ${friendly}/10)."`, 4500);
                    return;
                }
                game.couplePartner = neighbor.name;
                game.confetti();
                audio.happy();
                ui.toast(`💕 ${neighbor.name} đồng ý ghép đôi với bạn! Danh hiệu cặp đôi hiện trên đầu.`, 5000);
                if (online.connected)
                    void online.social("feedPost", { text: `vừa ghép đôi với ${neighbor.name}! 💕` });
                if (ui.panelOpen())
                    ui.renderPanel();
            },
        };
    }
    /** Khoảng cách cặp NPC/khách gần nhất (kiểm chứng không chồng nhau). */
    npcMinPairDist() {
        const pts = [];
        for (const c of this.customers) {
            const p = c.parts.root.transform.position;
            pts.push({ x: p.x, z: p.z });
        }
        for (const n of this.npcs) {
            if (n.role === "cafe-friend")
                continue;
            const p = n.parts.root.transform.position;
            pts.push({ x: p.x, z: p.z });
        }
        if (pts.length < 2)
            return null;
        let best = Infinity;
        for (let i = 0; i < pts.length; i++) {
            for (let j = i + 1; j < pts.length; j++) {
                best = Math.min(best, Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z));
            }
        }
        return Math.round(best * 100) / 100;
    }
    // ---------------- Hook kiểm chứng ----------------
    exposeTestHooks() {
        const game = this;
        window.__hangrong = {
            game, store, online, ui: () => ui,
            start: () => { store.s.created = true; game.startGame(); },
            createAndStart: (name) => {
                store.s.name = name;
                store.s.created = true;
                store.save();
                game.startGame();
            },
            state: () => ({
                cash: store.s.cash, day: store.s.day, level: store.s.level, xp: store.s.xp,
                title: game.myTitle(), selectedTitle: store.s.selectedTitle ?? "",
                titleRewardsClaimed: [...(store.s.titleRewardsClaimed ?? [])],
                aura: { on: store.s.auraOn !== false, others: store.s.auraOthers ?? 2,
                    tier: game.playerAura?.tierName ?? null, preview: game.auraPreviewTitleId },
                remotesInfo: [...online.players.values()].map((r) => ({ name: r.name, level: r.level ?? null, titleId: r.titleId ?? null, area: r.area ?? null, outfit: r.outfit ?? null, vehicle: r.vehicle ?? null })),
                inventory: { ...store.s.inventory }, stallSlot: store.s.stallSlot,
                area: game.area, mapModel: game.mapModelLoaded, customers: game.customers.length,
                outfit: game.outfit(), glbPlayer: Boolean(game.glbPlayer),
                traffic: game.traffic?.cars.map((c) => c.model.def.id) ?? [],
                drive: game.drive ? { mounted: game.drive.state.mounted, modelId: game.drive.modelId,
                    speed: game.drive.state.speed, distance: game.drive.state.distance } : null,
                npcModels: game.npcs.map((n) => n.parts.root.name),
                waiting: game.customers.filter((c) => c.state === "waiting").length,
                playerX: game.playerPos.x, playerZ: game.playerPos.z,
                online: online.connected, remotes: online.players.size, sessionId: online.sessionId, myId: online.myId,
                remotesHere: [...online.players.values()].filter((r) => !r.area || r.area === game.area).length,
                renderedRemotes: game.remotes.size, dayT: game.dayT, hour: game.hour(),
                serverClock: online.serverClock ? { dayT: online.gameDayTNow(), hour: online.serverClock.hour } : null,
                pingMs: online.pingMs,
                schemaVersion: store.s.schemaVersion ?? 3, saveRev: store.s.saveRev ?? 0,
                gameVersion: online.gameVersion,
                policeX: game.policeX, spread: store.s.spread,
                today: { ...store.s.today }, reputation: store.s.reputation,
                moveTarget: game.moveTarget ? { ...game.moveTarget } : null,
                colliders: game.colliders.length, stun: game.stunT, trafficInvuln: game.trafficInvuln,
                bikes: game.world ? game.world.motorbikes.map((b) => ({ x: b.e.transform.position.x, z: b.lane, speed: b.speed })) : [],
                playerColliding: collides(game.playerPos.x, game.playerPos.z, ACTOR_RADIUS, game.colliders)?.label ?? null,
                fps: game.testHooks.fps, quality: game.quality, pixelRatio: game.pixelRatio,
                chatOpen: game.chatOpen, chatUnread: game.chatUnread,
                lod: { ...game.lodCounts },
                npcMinDist: game.npcMinPairDist(),
                parked: game.streetProps?.parked.map((v) => v.modelId) ?? [],
                myPet: game.myPetCode || null,
                remotePets: [...game.remotes.values()].filter((r) => r.pet).length,
                characterModels: CHARACTER_MODELS.length,
            }),
            spawnCustomer: (kind, item) => {
                const c = game.spawnCustomer(kind, item);
                if (c) {
                    c.state = "waiting";
                    c.parts.root.transform.setPosition(game.playerPos.x + 1.2, 0, game.playerPos.z);
                    c.targetX = game.playerPos.x + 1.2;
                }
                return Boolean(c);
            },
            serve: () => game.tryServe(),
            buy: (id, qty) => game.api().buyGood(id, qty),
            buySlot: (slot) => game.api().buyStallSlot(slot),
            setSpread: (v) => { if (store.s.spread !== v)
                game.toggleSpread(); },
            forcePoliceNear: () => {
                game.policeX = store.s.stallSlot >= 0 ? SLOT_XS[store.s.stallSlot] + 5 : game.playerPos.x + 5;
                game.policeDir = -1;
            },
            baoKe: () => { game.baoKeUntil = 0; game.baoKeEvent(); },
            forceRunner: () => {
                const c = game.spawnCustomer("Normal", game.sellableItems()[0]);
                if (c) {
                    c.state = "running";
                    c.oweAmount = 15000;
                    c.patience = 20;
                    c.parts.root.transform.setPosition(game.playerPos.x + 3, 0, game.playerPos.z);
                }
                return Boolean(c);
            },
            endDay: () => game.endDay(),
            switchArea: (area) => game.switchArea(area),
            rao: () => game.raoHang(),
            battle: (id) => game.api().battleNpc(id),
            neighbor: (id, action) => game.api().neighborAction(id, action),
            movePlayer: (x, z) => { game.playerPos = { x, z }; },
            setCash: (n) => { store.s.cash = n; store.save(); game.refreshHud(); },
            social: (action, payload) => game.api().social(action, payload),
            levelTable: () => LEVEL_TABLE.map((r) => ({ ...r })),
            potential: () => ({ ...store.potential, free: store.potentialFree }),
            allocPotential: (key) => game.api().allocPotential(key),
            titles: () => TITLES.map((t) => ({ ...t, tier: titleTier(t.level).name, color: titleTier(t.level).color })),
            selectTitle: (id) => game.api().selectTitle(id),
            claimTitle: (id) => game.api().claimTitleReward(id),
            previewTitle: (id) => game.api().previewTitle(id),
            gainXp: (n, source = "quest") => game.gainXp(n, source),
            setLevel: (level, xp = 0) => {
                store.s.level = Math.max(1, Math.min(MAX_LEVEL, Math.round(level)));
                store.s.xp = xp;
                store.save();
                game.refreshPlayerTitle(true);
                game.refreshHud();
            },
            openProfile: () => ui.openPanel("profile"),
            chat: (text) => game.sendChat(text),
            setChannel: (chan, target = "") => { ui.chatChannel = chan; ui.chatTarget = target; game.renderChatChannels(); },
            idbTest: async () => {
                await idbSet("probe", { value: 42 });
                const got = await idbGet("probe");
                return got?.value === 42;
            },
            forceQualityCheck: () => ({ quality: game.quality, fps: game.testHooks.fps }),
            screenOf: (x, y, z) => {
                const canvas = $("game-canvas");
                const out = new Vector3();
                game.camera.worldToScreenPoint(new Vector3(x, y, z), out);
                const scale = canvas.width > 0 && canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
                return { x: out.x / scale, y: out.y / scale };
            },
            bubbleInfo: () => {
                const bubbles = [...document.querySelectorAll("#bubbles .bubble")]
                    .filter((el) => el.style.display !== "none" && el.style.visibility !== "hidden");
                const el = bubbles[bubbles.length - 1];
                const head = window
                    .__hangrong.screenOf(game.playerPos.x, 1.92, game.playerPos.z);
                if (!el)
                    return { bubble: null, head };
                const r = el.getBoundingClientRect();
                return { bubble: { x: r.x + r.width / 2, y: r.y + r.height, text: el.textContent }, head };
            },
            setTier: (n) => { store.s.stallTier = n; store.save(); game.buildCart(); game.buildWorld(); },
            clickGround: (x, y) => game.clickToMove(x, y),
            colliders: () => game.colliders,
            interact: () => game.interact(),
            interactState: () => game.ixApi?.state() ?? null,
            openPlayer: (name) => {
                const rp = [...online.players.values()].find((r) => r.name === name);
                void game.interact().then((api) => api?.openPlayer(name, { x: window.innerWidth / 2, y: window.innerHeight / 2 }, rp ? { ...rp } : null));
            },
            remoteScreen: (name) => {
                const entry = [...game.remotes.entries()]
                    .find(([id]) => online.players.get(id)?.name === name);
                if (!entry)
                    return null;
                const p = entry[1].parts.root.transform.position;
                const canvas = $("game-canvas");
                const scale = canvas.width > 0 && canvas.clientWidth > 0
                    ? canvas.width / canvas.clientWidth : 1;
                const out = new Vector3();
                game.camera.worldToScreenPoint(new Vector3(p.x, 1.0, p.z), out);
                return { x: out.x / scale, y: out.y / scale, wx: p.x, wz: p.z };
            },
        };
    }
}
const game = new Game();
audio.enabled = store.s.soundOn;
game.boot().catch((e) => {
    $("loading").innerHTML = `<h1>Không khởi tạo được WebGL</h1><p>${esc(e instanceof Error ? e.message : String(e))}</p><p>Thử trình duyệt Chrome/Firefox mới nhé.</p>`;
});
