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
import { applyFashion, ball, box, buildChibi, cone, cyl, setAnim, updateAnim } from "./world/character.js";
import { CUSTOMER_PROFILES, buyChance, paymentFor, rollCustomerKind } from "./business/customers.js";
import { OAN_LABEL, oanTuTi, simulateBattle } from "./social/battle.js";
import { OnlineClient } from "./net/online.js";
import { UI, esc } from "./ui/ui.js";
import { ACTOR_RADIUS, buildColliders, collides, moveWithCollision, nearestFreePoint, steerTarget, } from "./world/collision.js";
import { MAX_LEVEL, TITLES, equippedTitle, titleById, titleForLevel, titleTier } from "./data/titles.js";
import { LEVEL_TABLE } from "./data/levels.js";
import { buildAura } from "./world/aura.js";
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
        // ---------------- Sự kiện đời thường ----------------
        this.fining = false;
        this.tmpPoint = new Vector3();
        this.tmpScreen = new Vector3();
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
        this.engine.canvas.resizeByClientSize();
        window.addEventListener("resize", () => this.engine.canvas.resizeByClientSize());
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
    }
    buildPlayer() {
        const scene = this.engine.sceneManager.activeScene;
        if (this.player)
            this.player.root.destroy();
        this.player = buildChibi(this.engine, scene.createRootEntity("PlayerRoot"), store.s.appearance);
        applyFashion(this.engine, this.player, store.s.fashionEquipped, store.s.appearance.shirt);
        this.player.root.transform.setPosition(this.playerPos.x, 0, this.playerPos.z);
        if (!this.playerLabel) {
            this.playerLabel = this.makeLabel(store.s.name);
            this.playerLabel.classList.add("player-tag");
        }
        this.playerAura = null;
        this.playerAuraKey = "";
        this.refreshPlayerTitle(true);
        this.buildCart();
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
        this.police = buildChibi(this.engine, scene.createRootEntity("PoliceRoot"), app, 1.04);
        cone(this.police.hatSlot, this.engine, "policeHat", 0.34, 0.18, 0, 0.36, 0, [0.2, 0.42, 0.28], 14);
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
        if (this.playerLabel) {
            this.playerLabel.innerHTML = this.titleLabelHtml(store.s.name, store.s.level, t.id);
        }
        const hudTitle = document.getElementById("hud-title");
        if (hudTitle) {
            const tier = titleTier(t.level);
            hudTitle.textContent = `${t.icon} ${t.name}`;
            hudTitle.style.color = tier.color;
            hudTitle.classList.toggle("title-glow", tier.glow);
        }
        const preview = this.auraPreviewTitleId && this.time < this.auraPreviewUntil
            ? titleById(this.auraPreviewTitleId) : null;
        const auraTitle = preview ?? t;
        const key = `${auraTitle.id}|${store.s.auraOn !== false}|${this.quality}|${this.area}`;
        if (!forceAura && key === this.playerAuraKey)
            return;
        this.playerAuraKey = key;
        if (this.playerAura) {
            this.playerAura.destroy();
            this.playerAura = null;
        }
        if (store.s.auraOn === false || !this.player)
            return;
        // Trong quán cà phê (không gian hẹp) giảm hào quang cho đỡ che người.
        const quality = this.area === "cafe" ? Math.min(1, this.quality) : this.quality;
        this.playerAura = buildAura(this.engine, this.player.root, titleTier(auraTitle.level), quality);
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
            const app = { gender, face: 0, hairStyle: gender === "nu" ? 0 : 2, hairColor: hair, skin, shirt, pants: [0.35, 0.4, 0.55] };
            const parts = buildChibi(this.engine, scene.createRootEntity(`Npc-${name}`), app, scale);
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
        $("chat-box").classList.remove("hidden");
        this.refreshHud();
        this.refreshShelf();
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
                    if (key === "gender")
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
                store.s.created = true;
                store.save();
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
    refreshHud() {
        const s = store.s;
        $("hud-cash").textContent = fmt(s.cash);
        $("hud-level").textContent = String(s.level);
        this.refreshPlayerTitle();
        $("xp-bar").style.width = `${s.level >= MAX_LEVEL ? 100 : Math.min(100, (s.xp / store.xpNeed()) * 100)}%`;
        const h = Math.floor(this.hour());
        const m = Math.floor((this.hour() - h) * 60);
        const icon = h < 9 ? "🌅" : h < 16 ? "☀️" : h < 19 ? "🌇" : "🌙";
        $("hud-clock").textContent = `${icon} ${i18n.t("day")} ${s.day} · ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} · ${this.weatherLabel()}`;
        $("hud-goal").textContent = `${fmt(s.today.revenue)}/${fmt(this.goalRevenue())}`;
        $("goal-bar").style.width = `${Math.min(100, (s.today.revenue / this.goalRevenue()) * 100)}%`;
        $("hud-health").textContent = `${Math.max(0, Math.round(s.health))}/${store.healthMax}`;
        // Presence: số người CÙNG KHU thấy được + người gần nhất ở hướng nào
        // (tránh hiểu lầm "online mà không thấy ai" khi họ ở khu khác/xa camera).
        if (online.connected) {
            const sameArea = [...online.players.values()].filter((r) => !r.area || r.area === this.area);
            let nearest = null;
            for (const r of sameArea) {
                const d = Math.hypot(r.x - this.playerPos.x, r.z - this.playerPos.z);
                if (!nearest || d < nearest.d) {
                    nearest = { name: r.name, d, dir: r.x < this.playerPos.x - 1 ? "⬅️" : r.x > this.playerPos.x + 1 ? "➡️" : "📍" };
                }
            }
            $("hud-status").textContent = `🟢 ${i18n.t("online")} · 👥 ${sameArea.length + 1} cùng khu` +
                (nearest && nearest.d > 9 ? ` · ${nearest.dir} ${nearest.name} cách ${Math.round(nearest.d)}m` : "");
        }
        const banner = $("event-banner");
        if (online.connected && online.serverEvent.name) {
            banner.style.display = "block";
            banner.textContent = `🎪 ${online.serverEvent.name}: khách ×${online.serverEvent.customerMul} · Mục tiêu cộng đồng: đã bán ${online.community.sold}/${online.community.target} món`;
        }
        else if (store.s.weather === "mua") {
            banner.style.display = "block";
            banner.textContent = "🌧️ Trời mưa — khách vắng hơn, nhớ che dù cho hàng!";
        }
        else if (store.s.weather === "nang-gat") {
            banner.style.display = "block";
            banner.textContent = "☀️ Nắng gắt — nhu cầu nước mía, trà đá, kem chuối tăng cao!";
        }
        else {
            banner.style.display = "none";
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
        this.buildWorld();
        this.playerPos = { x: 0, z: 1.4 };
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
        window.addEventListener("keydown", (e) => {
            if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")
                return;
            this.keys.add(e.key.toLowerCase());
            if (e.key === " ") {
                e.preventDefault();
                this.tryServe();
            }
            if (e.key.toLowerCase() === "r")
                this.raoHang();
            if (e.key.toLowerCase() === "f")
                this.toggleSpread();
        });
        window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
        // Joystick cảm ứng
        const joy = $("joystick");
        const knob = $("joy-knob");
        let joyId = null;
        const setKnob = (dx, dy) => {
            knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        };
        joy.addEventListener("pointerdown", (e) => { joyId = e.pointerId; joy.setPointerCapture(e.pointerId); });
        joy.addEventListener("pointermove", (e) => {
            if (e.pointerId !== joyId)
                return;
            const rect = joy.getBoundingClientRect();
            let dx = e.clientX - (rect.left + rect.width / 2);
            let dy = e.clientY - (rect.top + rect.height / 2);
            const len = Math.hypot(dx, dy);
            const max = 40;
            if (len > max) {
                dx = (dx / len) * max;
                dy = (dy / len) * max;
            }
            setKnob(dx, dy);
            this.joy = { x: dx / max, y: dy / max, active: true };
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
    /** Collider tròn động: NPC/khách/công an/người chơi online đứng yên chặn đường. */
    dynamicColliders(exclude) {
        const out = [];
        const add = (parts, label) => {
            if (parts === exclude)
                return;
            const p = parts.root.transform.position;
            out.push({ kind: "circle", x: p.x, z: p.z, r: 0.26, label });
        };
        for (const n of this.npcs)
            add(n.parts, "npc");
        for (const c of this.customers)
            if (c.state === "waiting")
                add(c.parts, "customer");
        if (this.area === "street" && this.police) {
            out.push({ kind: "circle", x: this.policeX, z: 2.2, r: 0.26, label: "police" });
        }
        for (const a of this.remotes.values())
            add(a.parts, "remote");
        return out;
    }
    /** Di chuyển 1 actor có va chạm + trượt dọc vật cản. Trả vị trí mới. */
    actorMove(parts, dx, dz) {
        const p = parts.root.transform.position;
        const next = moveWithCollision({ x: p.x, z: p.z }, dx, dz, ACTOR_RADIUS, this.colliders, this.dynamicColliders(parts));
        parts.root.transform.setPosition(next.x, 0, next.z);
        return next;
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
        online.connect(url, store.s.name, store.s.appearance.gender === "nu" ? 0 : 1, store.s.token);
    }
    setOnlineStatus(on, note) {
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
        const targetX = clamp(stallX + rand(-1.6, 1.6), -28, 28);
        const skins = [[0.99, 0.85, 0.7], [0.97, 0.79, 0.63], [0.93, 0.72, 0.55]];
        const app = {
            gender: Math.random() < 0.5 ? "nu" : "nam", face: Math.floor(rand(0, 3)),
            hairStyle: Math.floor(rand(0, 3)), hairColor: pick([[0.15, 0.12, 0.1], [0.35, 0.2, 0.12], [0.6, 0.4, 0.25]]),
            skin: pick(skins), shirt: profile.shirt, pants: pick([[0.3, 0.45, 0.8], [0.4, 0.4, 0.45], [0.85, 0.75, 0.6]]),
        };
        const scene = this.engine.sceneManager.activeScene;
        const scale = kind === "Normal" && Math.random() < 0.18 ? 0.72 : profile.scale; // trẻ em
        const parts = buildChibi(this.engine, scene.createRootEntity("Customer"), app, scale);
        if (kind === "VIP")
            cone(parts.hatSlot, this.engine, "vipHat", 0.36, 0.22, 0, 0.36, 0, [0.2, 0.2, 0.25], 14);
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
            state: "walk-in", targetX, speed: rand(1.7, 2.4), bubble, bargainOffered: false, oweAmount: 0, bubbleT: 0,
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
    updateTraffic(dt) {
        if (!this.world || !this.started || this.creating)
            return;
        const p = this.playerPos;
        if (p.z < 3.9)
            return; // trên vỉa hè thì an toàn
        for (const bike of this.world.motorbikes) {
            const bp = bike.e.transform.position;
            const dx = bp.x - p.x;
            const dz = bp.z - p.z;
            const dist = Math.hypot(dx, dz);
            // Còi cảnh báo: xe cùng làn đang lao tới trong 6m phía trước
            const approaching = Math.sign(bike.speed) === -Math.sign(dx) || Math.abs(dx) < 1.2;
            if (Math.abs(dz) < 0.9 && Math.abs(dx) < 6 && approaching && this.hornCd <= 0 && this.trafficInvuln <= 0) {
                this.hornCd = 1.6;
                audio.pop();
                this.showBubbleAt(p.x, 2.35, p.z, "📯 Xe tới! Coi chừng!", 1100, this.playerAnchor(2.35));
            }
            if (dist < 0.78 && this.trafficInvuln <= 0) {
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
        // Quality scaler theo FPS đo được (thời gian thật)
        this.fpsFrames++;
        this.fpsTimer += rawDt;
        if (this.fpsTimer >= 2) {
            const fps = this.fpsFrames / this.fpsTimer;
            this.fpsFrames = 0;
            this.fpsTimer = 0;
            const scene = this.engine.sceneManager.activeScene;
            if (fps < 24 && this.quality > 0) {
                this.quality--;
                scene.castShadows = this.quality === 2;
            }
            else if (fps > 55 && this.quality < 2) {
                this.quality++;
                scene.castShadows = this.quality === 2;
            }
            this.testHooks.fps = Math.round(fps);
            this.testHooks.quality = this.quality;
        }
        const raining = store.s.weather === "mua" && this.started;
        if (this.world)
            updateEnvironment(this.world, dt, this.time, raining);
        // Camera side view follow + bounds
        const targetCamX = this.creating ? 0 : clamp(this.playerPos.x * 0.88, -21, 21);
        this.camX += (targetCamX - this.camX) * Math.min(1, dt * 4);
        const camY = this.camDist * 0.52;
        const wantShift = this.started ? clamp((this.playerPos.z - 2) * 0.55, 0, 4.6) : 0;
        this.camZShift += (wantShift - this.camZShift) * Math.min(1, dt * 3);
        this.cameraEntity.transform.setPosition(this.camX, camY, this.camDist + this.camZShift);
        this.cameraEntity.transform.lookAt(new Vector3(this.camX, 1.15, -0.6 + this.camZShift));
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
        let speedBase = input.run ? 4.6 : 2.9;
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
        const speed = Math.hypot(moveVec.x, moveVec.z) * speedBase * (store.s.health <= 0 ? 0.55 : 1);
        this.playerSpeed = speed;
        if (speed > 0.1) {
            const healthMul = store.s.health <= 0 ? 0.55 : 1;
            this.playerPos = moveWithCollision(this.playerPos, moveVec.x * speedBase * healthMul * dt, moveVec.z * speedBase * healthMul * dt, ACTOR_RADIUS, this.colliders, this.dynamicColliders(this.player));
            const targetYaw = Math.atan2(moveVec.x, moveVec.z);
            let d = targetYaw - this.playerYaw;
            while (d > Math.PI)
                d -= Math.PI * 2;
            while (d < -Math.PI)
                d += Math.PI * 2;
            this.playerYaw += d * Math.min(1, dt * 12);
        }
        this.player.root.transform.setPosition(this.playerPos.x, 0, this.playerPos.z);
        this.player.root.transform.setRotation(0, (this.playerYaw * 180) / Math.PI, 0);
        updateAnim(this.player, dt, this.time, speed);
        if (this.cart)
            this.cart.isActive = !(this.area === "street" && store.s.stallSlot >= 0);
        // Quán cà phê: nghỉ ngơi hồi sức bền thật (toast đã hứa)
        if (this.area === "cafe" && store.s.health < store.healthMax) {
            store.s.health = Math.min(store.healthMax, store.s.health + BALANCE.cafeRegenPerSec * dt);
            this.refreshHud();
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
        this.updateCustomers(dt);
        this.updateNpcs(dt);
        this.updatePolice(dt);
        this.updateRemotes(dt);
        if (this.auraPreviewTitleId && this.time >= this.auraPreviewUntil) {
            this.auraPreviewTitleId = "";
            this.refreshPlayerTitle(true);
        }
        this.playerAura?.update(this.time);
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
        if (online.connected)
            online.sendMove(this.playerPos.x, this.playerPos.z, this.playerYaw, store.s.spread);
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
        if (Math.floor(this.time * 2) !== Math.floor((this.time - dt) * 2))
            this.refreshHud();
        this.projectLabels();
    }
    applyDaylight() {
        if (!this.world?.sun)
            return;
        const h = this.hour();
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
        for (const c of [...this.customers]) {
            const p = c.parts.root.transform.position;
            let speed = 0;
            if (c.state === "walk-in") {
                const dx = c.targetX - p.x;
                if (Math.abs(dx) < 0.25) {
                    c.state = "waiting";
                    const profile = CUSTOMER_PROFILES[c.kind];
                    this.showBubbleAt(p.x, 2.15, p.z, pick(profile.lines), 2200, this.actorAnchor(c.parts, 2.15));
                }
                else {
                    speed = c.speed;
                    this.actorMove(c.parts, Math.sign(dx) * speed * dt, clamp(1.4 - p.z, -1, 1) * dt * 0.8);
                    c.parts.root.transform.setRotation(0, dx > 0 ? 90 : -90, 0);
                }
            }
            else if (c.state === "waiting") {
                c.patience -= dt;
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
            updateAnim(c.parts, dt, this.time, speed);
            // Bong bóng
            if (c.state === "waiting" || c.state === "running") {
                c.bubble.style.display = "flex";
                if (c.state === "waiting" && this.time - c.bubbleT > 0.3) {
                    c.bubbleT = this.time;
                    c.bubble.innerHTML = this.customerBubbleHtml(c);
                }
                c.bubble.dataset.wx = String(p.x);
                c.bubble.dataset.wy = "2.05";
                c.bubble.dataset.wz = String(p.z);
            }
            else {
                c.bubble.style.display = "none";
            }
        }
        // Nút BÁN sáng khi có khách chờ gần
        const near = this.nearestWaitingCustomer();
        $("btn-sell").disabled = !near && !this.customers.some((c) => c.state === "running");
    }
    updateNpcs(dt) {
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
            updateAnim(npc.parts, dt, this.time, speed);
            npc.label.dataset.wx = String(p.x);
            npc.label.dataset.wy = "1.95";
            npc.label.dataset.wz = String(p.z);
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
        this.police.root.isActive = visible;
        this.policeLabel.style.display = visible ? "block" : "none";
        if (!visible)
            return;
        this.police.root.transform.setPosition(this.policeX, 0, 2.2);
        this.police.root.transform.setRotation(0, this.policeDir > 0 ? 90 : -90, 0);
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
        const seen = new Set();
        for (const [id, rp] of online.players) {
            if (rp.area && rp.area !== this.area)
                continue;
            seen.add(id);
            let actor = this.remotes.get(id);
            if (!actor) {
                const shirts = [[0.3, 0.6, 0.95], [0.95, 0.45, 0.35], [0.4, 0.85, 0.5]];
                const app = {
                    gender: rp.char === 0 ? "nu" : "nam", face: 0, hairStyle: rp.char === 0 ? 0 : 2,
                    hairColor: [0.2, 0.15, 0.1], skin: [0.97, 0.79, 0.63],
                    shirt: shirts[Math.abs(rp.char) % shirts.length], pants: [0.35, 0.4, 0.55],
                };
                const parts = buildChibi(this.engine, scene.createRootEntity(`Remote-${id}`), app);
                // Xe hàng nhỏ cạnh người chơi online
                box(parts.root, this.engine, "remoteCart", 0.95, 0.55, 0.65, 0, 0.53, 0.92, [0.85, 0.88, 0.9], 0.45);
                box(parts.root, this.engine, "remoteCartTop", 1.05, 0.07, 0.75, 0, 0.84, 0.92, [0.3, 0.65, 0.95]);
                cone(parts.root, this.engine, "remoteUmbrella", 0.85, 0.32, 0, 1.78, 0.85, [0.3, 0.65, 0.95], 12);
                const label = this.makeLabel(rp.name);
                actor = { parts, label, tx: rp.x, tz: rp.z, yaw: rp.yaw, aura: null, auraKey: "" };
                parts.root.transform.setPosition(rp.x, 0, rp.z);
                this.remotes.set(id, actor);
                ui.toast(`👋 ${rp.name} đang ở cùng khu với bạn!`);
            }
            actor.tx = rp.x;
            actor.tz = rp.z;
            actor.yaw = rp.yaw;
            const p = actor.parts.root.transform.position;
            const nx = p.x + (actor.tx - p.x) * Math.min(1, dt * 8);
            const nz = p.z + (actor.tz - p.z) * Math.min(1, dt * 8);
            const speed = Math.hypot(actor.tx - p.x, actor.tz - p.z) * 8;
            actor.parts.root.transform.setPosition(nx, 0, nz);
            actor.parts.root.transform.setRotation(0, (actor.yaw * 180) / Math.PI, 0);
            updateAnim(actor.parts, dt, this.time, clamp(speed, 0, 5));
            actor.label.innerHTML = this.titleLabelHtml(rp.name, rp.level ?? 1, rp.titleId) +
                (this.couplePartner === rp.name ? '<span class="couple">💕 Cặp đôi của bạn</span>' : "");
            // Hào quang remote theo danh hiệu họ đeo; cài đặt giảm/tắt + quality scaler.
            const othersQuality = Math.min(store.s.auraOthers ?? 2, this.quality);
            const auraKey = `${rp.titleId ?? ""}|${rp.level ?? 1}|${othersQuality}`;
            if (auraKey !== actor.auraKey) {
                actor.auraKey = auraKey;
                if (actor.aura) {
                    actor.aura.destroy();
                    actor.aura = null;
                }
                if ((store.s.auraOthers ?? 2) > 0) {
                    const rt = titleById(rp.titleId) ?? titleForLevel(rp.level ?? 1);
                    actor.aura = buildAura(this.engine, actor.parts.root, titleTier(rt.level), othersQuality);
                }
            }
            actor.aura?.update(this.time);
            actor.label.dataset.wx = String(nx);
            actor.label.dataset.wy = "2.0";
            actor.label.dataset.wz = String(nz);
        }
        for (const [id, actor] of [...this.remotes]) {
            if (!seen.has(id)) {
                actor.aura?.destroy();
                actor.parts.root.destroy();
                actor.label.remove();
                this.remotes.delete(id);
            }
        }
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
            this.playerLabel.style.display = show ? "block" : "none";
            if (show) {
                this.playerLabel.dataset.wx = String(this.playerPos.x);
                this.playerLabel.dataset.wy = "1.98";
                this.playerLabel.dataset.wz = String(this.playerPos.z);
            }
        }
        const canvas = $("game-canvas");
        const scale = canvas.width > 0 && canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        document.querySelectorAll("#bubbles [data-wx]").forEach((el) => {
            if (el.style.display === "none")
                return;
            this.tmpPoint.set(Number(el.dataset.wx), Number(el.dataset.wy), Number(el.dataset.wz));
            this.camera.worldToScreenPoint(this.tmpPoint, this.tmpScreen);
            const sx = this.tmpScreen.x / scale;
            const sy = this.tmpScreen.y / scale;
            if (sx < -80 || sx > vw + 80 || sy < -40 || sy > vh + 40) {
                el.style.visibility = "hidden";
            }
            else {
                el.style.visibility = "visible";
                el.style.left = `${sx}px`;
                el.style.top = `${sy}px`;
            }
        });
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
        $("chat-toggle").addEventListener("click", () => {
            $("chat-box").classList.remove("hidden");
            $("chat-toggle").style.display = "none";
        });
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
                    $("chat-box").classList.add("hidden");
                    $("chat-toggle").style.display = "block";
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
        this.renderChatLog();
    }
    renderChatLog() {
        const log = $("chat-log");
        const chan = ui.chatChannel;
        const rows = this.chatLog.filter((c) => c.sys || c.channel === chan || (chan === "world" && c.channel === "area"));
        log.innerHTML = rows.slice(-40).map((c) => c.sys
            ? `<div class="sys">${esc(c.text)}</div>`
            : `<div class="${c.channel === "dm" ? "dm" : ""}"><b>${esc(c.from)}:</b> ${esc(c.text)}</div>`).join("");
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
                remotesInfo: [...online.players.values()].map((r) => ({ name: r.name, level: r.level ?? null, titleId: r.titleId ?? null, area: r.area ?? null })),
                inventory: { ...store.s.inventory }, stallSlot: store.s.stallSlot,
                area: game.area, mapModel: game.mapModelLoaded, customers: game.customers.length,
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
                fps: game.testHooks.fps, quality: game.testHooks.quality,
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
