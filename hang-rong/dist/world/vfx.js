/**
 * world/vfx.ts — Lớp dựng VFX Galacean bằng POOL tái dùng (giai đoạn 1:
 * chưa nối main.ts). Hạt/vòng/sóng xung kích/cột sáng đều lấy từ pool
 * entity dựng sẵn, geometry+material dùng chung theo hình/màu — spawn/
 * update không cấp phát entity/material mới (pool chỉ lớn tới đỉnh dùng
 * rồi tái dùng mãi). Mờ dần bằng thu nhỏ scale nên không cần material
 * riêng từng hạt. Cấu hình/ngân sách/throttle: world/vfx-config.ts.
 *
 * Main tích hợp: new VfxSystem(engine, sceneRoot, settings); mỗi frame
 * update(dt); setQuality(game.quality, online.players.size) khi đổi;
 * spawn(...) tại điểm đánh/lên cấp/mua bán/...; emitTrail cho kinh công/
 * xe; damageNumbers.spawn(...) cho số sát thương.
 */
import { Color, MeshRenderer, PBRMaterial, PrimitiveMesh } from "@galacean/engine";
import { VFX_DEFS, VFX_DEFAULT_SETTINGS, vfxBudget, vfxShouldShowRemote, vfxSpawnCount, } from "./vfx-config.js";
export * from "./vfx-config.js";
const POOL_CAP = 640;
const RING_CAP = 64;
export class VfxSystem {
    constructor(engine, parent, settings = VFX_DEFAULT_SETTINGS) {
        this.particles = [];
        this.rings = [];
        this.matCache = new Map();
        this.geoCache = new Map();
        this.trailAcc = new Map();
        this.activeCount = 0;
        this.stats = { spawned: 0, dropped: 0, peak: 0, poolSize: 0 };
        this.lastQuality = 2;
        this.lastCrowd = 0;
        this.engine = engine;
        this.settings = { ...settings };
        this.root = parent.createChild("VfxRoot");
        this.budget = vfxBudget(this.settings, 2, 0);
    }
    setSettings(settings) {
        this.settings = { ...settings };
        this.refreshBudget(this.lastQuality, this.lastCrowd);
    }
    /** Quality scaler FPS + đông người quyết định trần hạt (vfx-config). */
    setQuality(quality, crowd) {
        this.lastQuality = quality;
        this.lastCrowd = crowd;
        this.refreshBudget(quality, crowd);
    }
    refreshBudget(quality, crowd) {
        this.budget = vfxBudget(this.settings, quality, crowd);
        if (this.budget.maxActive === 0)
            this.clear();
    }
    clear() {
        for (const p of this.particles)
            if (p.alive) {
                p.alive = false;
                p.e.isActive = false;
            }
        for (const r of this.rings)
            if (r.alive) {
                r.alive = false;
                r.e.isActive = false;
            }
        this.activeCount = 0;
    }
    destroy() { this.root.destroy(); }
    material(rgb, alpha) {
        const key = `${rgb.map((v) => Math.round(v * 255)).join(",")}|${alpha}`;
        let m = this.matCache.get(key);
        if (!m) {
            m = new PBRMaterial(this.engine);
            m.baseColor = new Color(rgb[0], rgb[1], rgb[2], alpha);
            const anyM = m;
            anyM.isTransparent = true;
            anyM.emissiveColor = new Color(rgb[0] * 0.85, rgb[1] * 0.85, rgb[2] * 0.85, 1);
            m.roughness = 1;
            m.metallic = 0;
            this.matCache.set(key, m);
        }
        return m;
    }
    geometry(shape) {
        let g = this.geoCache.get(shape);
        if (!g) {
            const e = this.engine;
            g = shape === "orb" || shape === "puff" ? PrimitiveMesh.createSphere(e, 0.5, 8)
                : shape === "coin" ? PrimitiveMesh.createCylinder(e, 0.5, 0.5, 0.12, 12)
                    : shape === "streak" ? PrimitiveMesh.createCuboid(e, 0.16, 0.16, 1)
                        : shape === "flat" ? PrimitiveMesh.createCuboid(e, 1, 0.04, 1.6)
                            : PrimitiveMesh.createCuboid(e, 0.22, 0.22, 0.7); // spark
            this.geoCache.set(shape, g);
        }
        return g;
    }
    obtain(shape) {
        for (const p of this.particles) {
            if (!p.alive && p.shape === shape)
                return p;
        }
        if (this.particles.length >= POOL_CAP) {
            // Pool đầy: tái dùng hạt sắp chết nhất thay vì cấp phát thêm.
            let oldest = null;
            for (const p of this.particles) {
                if (p.shape === shape && (!oldest || p.life < oldest.life))
                    oldest = p;
            }
            return oldest;
        }
        const e = this.root.createChild("VfxParticle");
        const r = e.addComponent(MeshRenderer);
        r.mesh = this.geometry(shape);
        r.castShadows = false;
        r.receiveShadows = false;
        e.isActive = false;
        const p = {
            e, shape, alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
            life: 0, maxLife: 1, size: 0.06, gravity: 0, spin: 0, yaw: 0,
            tx: 0, ty: 0, tz: 0, homing: 0,
        };
        this.particles.push(p);
        this.stats.poolSize = this.particles.length;
        return p;
    }
    obtainRing(kind, rgb) {
        for (const r of this.rings) {
            if (!r.alive && r.kind === kind) {
                r.e.getComponent(MeshRenderer)?.setMaterial(this.material(rgb, kind === "column" ? 0.16 : 0.75));
                return r;
            }
        }
        if (this.rings.length >= RING_CAP)
            return null;
        const e = this.root.createChild(`Vfx-${kind}`);
        const mr = e.addComponent(MeshRenderer);
        mr.mesh = kind === "ring"
            ? PrimitiveMesh.createTorus(this.engine, 0.5, 0.035, 8, 36)
            : PrimitiveMesh.createCylinder(this.engine, 0.5, 0.5, kind === "column" ? 1 : 0.03, 28);
        mr.setMaterial(this.material(rgb, kind === "column" ? 0.16 : 0.75));
        mr.castShadows = false;
        mr.receiveShadows = false;
        e.isActive = false;
        const r = { e, kind, alive: false, life: 0, maxLife: 1, maxR: 1, x: 0, y: 0, z: 0 };
        this.rings.push(r);
        return r;
    }
    /**
     * Bắn 1 effect. opts.remote+dist: effect người khác (lọc theo cài đặt/
     * đông người). opts.target: tiền bay về điểm đích. Trả số hạt đã spawn
     * (0 = bị ngân sách/cài đặt chặn — main không cần xử lý thêm).
     */
    spawn(kind, x, y, z, opts = {}) {
        const def = VFX_DEFS[kind];
        if (!def || !this.settings.enabled)
            return 0;
        if (opts.remote && !vfxShouldShowRemote(kind, this.settings, opts.dist ?? 0, this.lastCrowd)) {
            this.stats.dropped++;
            return 0;
        }
        const power = opts.power ?? 1;
        const count = vfxSpawnCount(kind, this.budget, this.activeCount, power);
        if (count <= 0 && !def.ring && !def.shockwave) {
            this.stats.dropped++;
            return 0;
        }
        const yaw = opts.yaw ?? 0;
        let spawned = 0;
        for (let i = 0; i < count; i++) {
            const p = this.obtain(def.shape);
            if (!p)
                break;
            const rgb = opts.color ?? def.colors[i % def.colors.length];
            p.e.getComponent(MeshRenderer)?.setMaterial(this.material(rgb, def.shape === "puff" ? 0.42 : def.shape === "flat" ? 0.55 : 0.92));
            const ang = Math.random() * Math.PI * 2;
            const radial = def.speed * (0.35 + Math.random() * 0.85) * Math.sqrt(power);
            p.x = x + (Math.random() - 0.5) * 0.24;
            p.y = y + (Math.random() - 0.5) * 0.24;
            p.z = z + (Math.random() - 0.5) * 0.24;
            p.vx = Math.cos(ang) * radial + (opts.dirX ?? 0) * def.speed * 0.55;
            p.vz = Math.sin(ang) * radial + (opts.dirZ ?? 0) * def.speed * 0.55;
            p.vy = def.up * (0.55 + Math.random() * 0.9);
            p.maxLife = def.life * (0.7 + Math.random() * 0.6);
            p.life = p.maxLife;
            p.size = def.size * (0.75 + Math.random() * 0.7) * (0.85 + power * 0.15);
            p.gravity = def.gravity;
            p.spin = (Math.random() - 0.5) * 720;
            p.yaw = yaw;
            p.homing = opts.target ? 2.6 : 0;
            if (opts.target) {
                p.tx = opts.target.x;
                p.ty = opts.target.y;
                p.tz = opts.target.z;
            }
            p.alive = true;
            p.e.isActive = true;
            spawned++;
        }
        this.activeCount += spawned;
        this.stats.spawned += spawned;
        if (this.activeCount > this.stats.peak)
            this.stats.peak = this.activeCount;
        const rgb = opts.color ?? def.colors[0];
        if (def.ring && this.budget.allowShockwave) {
            const r = this.obtainRing("ring", rgb);
            if (r) {
                r.alive = true;
                r.maxLife = Math.max(0.35, def.life);
                r.life = r.maxLife;
                r.maxR = def.ring * Math.sqrt(power);
                r.x = x;
                r.y = Math.max(0.06, y);
                r.z = z;
                r.e.isActive = true;
                r.e.transform.setPosition(r.x, r.y, r.z);
                r.e.transform.setRotation(90, 0, 0);
            }
        }
        if (def.shockwave && this.budget.allowShockwave) {
            const r = this.obtainRing("shock", rgb);
            if (r) {
                r.alive = true;
                r.maxLife = 0.55;
                r.life = r.maxLife;
                r.maxR = def.shockwave * Math.sqrt(power);
                r.x = x;
                r.y = 0.04;
                r.z = z;
                r.e.isActive = true;
                r.e.transform.setPosition(r.x, r.y, r.z);
                r.e.transform.setRotation(0, 0, 0);
            }
        }
        if (def.column && this.budget.allowColumn) {
            const r = this.obtainRing("column", rgb);
            if (r) {
                r.alive = true;
                r.maxLife = 1.1;
                r.life = r.maxLife;
                r.maxR = 1.1 * Math.sqrt(power);
                r.x = x;
                r.y = y + 1.4;
                r.z = z;
                r.e.isActive = true;
                r.e.transform.setPosition(r.x, r.y, r.z);
                r.e.transform.setRotation(0, 0, 0);
            }
        }
        return spawned;
    }
    /** Vệt liên tục (kinh công/dash/khói xe/lửa xe/vệt bánh): gọi mỗi frame
     *  với rate hạt/giây; accumulator giữ đúng mật độ mọi FPS. */
    emitTrail(kind, x, y, z, dt, ratePerSec, yaw = 0) {
        if (!this.settings.enabled || ratePerSec <= 0)
            return;
        const acc = (this.trailAcc.get(kind) ?? 0) + ratePerSec * dt;
        const n = Math.floor(acc);
        this.trailAcc.set(kind, acc - n);
        for (let i = 0; i < n; i++)
            this.spawn(kind, x, y, z, { yaw, power: 0.8 });
    }
    update(dtRaw) {
        const dt = Math.max(0, Math.min(0.05, dtRaw));
        if (dt === 0)
            return;
        let active = 0;
        for (const p of this.particles) {
            if (!p.alive)
                continue;
            p.life -= dt;
            if (p.life <= 0) {
                p.alive = false;
                p.e.isActive = false;
                continue;
            }
            active++;
            if (p.homing > 0) {
                const k = Math.min(1, dt * p.homing);
                p.vx += ((p.tx - p.x) * 3.2 - p.vx) * k;
                p.vy += ((p.ty - p.y) * 3.2 - p.vy) * k;
                p.vz += ((p.tz - p.z) * 3.2 - p.vz) * k;
            }
            else {
                p.vy -= p.gravity * dt;
                const drag = Math.max(0, 1 - dt * 1.6);
                p.vx *= drag;
                p.vz *= drag;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            if (p.y < 0.03 && p.shape !== "flat") {
                p.y = 0.03;
                p.vy = Math.abs(p.vy) * 0.35;
            }
            const f = p.life / p.maxLife;
            const grow = p.shape === "puff" ? 1 + (1 - f) * 1.8 : 1;
            const s = p.size * grow * (f < 0.35 ? f / 0.35 : 1);
            p.e.transform.setPosition(p.x, p.y, p.z);
            if (p.shape === "streak" || p.shape === "spark") {
                const speedYaw = Math.atan2(p.vx, p.vz) * 180 / Math.PI;
                p.e.transform.setRotation(0, speedYaw, 0);
                p.e.transform.setScale(s * 2, s * 2, s * 7);
            }
            else if (p.shape === "coin") {
                p.e.transform.setRotation(p.spin * (1 - f), p.yaw * 180 / Math.PI, 0);
                p.e.transform.setScale(s * 2, s * 2, s * 2);
            }
            else if (p.shape === "flat") {
                p.e.transform.setRotation(0, p.yaw * 180 / Math.PI, 0);
                p.e.transform.setScale(s, 1, s);
            }
            else {
                p.e.transform.setScale(s * 2, s * 2, s * 2);
            }
        }
        this.activeCount = active;
        for (const r of this.rings) {
            if (!r.alive)
                continue;
            r.life -= dt;
            if (r.life <= 0) {
                r.alive = false;
                r.e.isActive = false;
                continue;
            }
            const f = 1 - r.life / r.maxLife;
            const ease = 1 - (1 - f) * (1 - f);
            if (r.kind === "column") {
                const shrink = 1 - f * 0.55;
                r.e.transform.setScale(r.maxR * 2 * shrink, 3.2, r.maxR * 2 * shrink);
                r.e.transform.setPosition(r.x, r.y + f * 0.7, r.z);
            }
            else {
                const rad = Math.max(0.05, r.maxR * ease);
                r.e.transform.setScale(rad * 2, rad * 2, rad * 2);
            }
        }
    }
}
export class DamageNumbers {
    constructor(container, cap = 28) {
        this.slots = [];
        for (let i = 0; i < cap; i++) {
            const el = document.createElement("div");
            el.className = "vfx-dmg";
            el.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;font-weight:900;"
                + "text-shadow:0 2px 0 rgba(0,0,0,.55),0 0 8px rgba(0,0,0,.35);display:none;z-index:40;"
                + "transform:translate(-50%,-50%);white-space:nowrap";
            container.appendChild(el);
            this.slots.push({ el, alive: false, x: 0, y: 0, z: 0, life: 0, maxLife: 1, vy: 1 });
        }
    }
    spawn(x, y, z, amount, opts = {}) {
        const slot = this.slots.find((s) => !s.alive)
            ?? this.slots.reduce((a, b) => (a.life < b.life ? a : b));
        slot.alive = true;
        slot.x = x + (Math.random() - 0.5) * 0.35;
        slot.y = y;
        slot.z = z;
        slot.maxLife = opts.crit ? 1.15 : 0.9;
        slot.life = slot.maxLife;
        slot.vy = opts.crit ? 1.5 : 1.1;
        const text = opts.label ?? (opts.money
            ? `${amount >= 0 ? "+" : ""}${amount.toLocaleString("vi-VN")}đ`
            : `${opts.heal ? "+" : "-"}${Math.abs(Math.round(amount))}`);
        slot.el.textContent = opts.crit ? `💥 ${text}` : text;
        slot.el.style.color = opts.heal ? "#4dff7a" : opts.money ? "#ffd94d"
            : opts.crit ? "#ffcf3f" : "#ffffff";
        slot.el.style.fontSize = opts.crit ? "26px" : opts.money ? "17px" : "19px";
        slot.el.style.display = "block";
    }
    /** project: main chiếu (x,y,z) -> {px,py,visible} (dùng tmpPoint sẵn có). */
    update(dt, project) {
        for (const s of this.slots) {
            if (!s.alive)
                continue;
            s.life -= dt;
            if (s.life <= 0) {
                s.alive = false;
                s.el.style.display = "none";
                continue;
            }
            s.y += s.vy * dt;
            s.vy *= Math.max(0, 1 - dt * 1.8);
            const p = project(s.x, s.y, s.z);
            if (!p.visible) {
                s.el.style.display = "none";
                continue;
            }
            const f = s.life / s.maxLife;
            s.el.style.display = "block";
            s.el.style.opacity = String(Math.min(1, f * 2.2));
            const pop = f > 0.85 ? 1 + (f - 0.85) * 2.2 : 1;
            s.el.style.transform =
                `translate(${p.px}px,${p.py}px) translate(-50%,-50%) scale(${pop.toFixed(3)})`;
        }
    }
    destroy() { for (const s of this.slots)
        s.el.remove(); }
}
