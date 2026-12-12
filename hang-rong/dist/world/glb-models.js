/**
 * world/glb-models.ts — Nạp 2 model GLB thật duy nhất của game:
 *   nhân vật chính nam (Idle/Walk/Run/Dead/AttackCombo)
 *   phân khối lớn + người lái (Ride/RideIdle)
 * theo đúng mẫu loadStreetMapModel (fetch có % tiến trình + hủy, blob cho
 * resourceManager). MODULE MỚI giai đoạn 1 — chưa gắn vào main.ts.
 *
 * Quy tắc LOD/perf: GLB chỉ cho nhân vật chính + xe đang lái gần camera;
 * NPC/người chơi khác/xe traffic dùng procedural (model-builder.ts) để
 * đông người không lag. GLB lỗi/thiếu binary -> caller fallback procedural,
 * không chặn game.
 */
import { Animator, MeshRenderer } from "@galacean/engine";
import { BIGBIKE_GLB_URL, CHARACTER_GLB_URL } from "./model-catalog.js";
const cache = new Map();
export async function loadGlbModel(engine, url, onProgress, signal) {
    const hit = cache.get(url);
    if (hit) {
        onProgress?.(100, "Model đã sẵn sàng");
        return hit;
    }
    onProgress?.(0, "Tải model 3D…");
    const res = await fetch(url, { signal });
    if (!res.ok || !res.body)
        throw new Error(`HTTP ${res.status} khi tải ${url}`);
    const total = Number(res.headers.get("content-length") ?? 0);
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done)
            break;
        if (value) {
            chunks.push(value);
            received += value.length;
        }
        if (total > 0) {
            onProgress?.(Math.min(85, Math.round((received / total) * 85)), `Tải model 3D… ${Math.round(received / 1024)}/${Math.round(total / 1024)} KB`);
        }
    }
    onProgress?.(90, "Dựng model 3D…");
    const blob = new Blob(chunks, { type: "model/gltf-binary" });
    const objUrl = URL.createObjectURL(blob);
    try {
        const resource = await engine.resourceManager.load({ url: objUrl, type: "GLTF", timeout: 30000 });
        cache.set(url, resource);
        onProgress?.(100, "Model 3D xong!");
        return resource;
    }
    finally {
        URL.revokeObjectURL(objUrl);
    }
}
export function findAnimator(root) {
    const a = root.getComponent(Animator);
    if (a)
        return a;
    for (const c of root.children) {
        const f = findAnimator(c);
        if (f)
            return f;
    }
    return null;
}
export function animatorClips(animator) {
    if (!animator)
        return [];
    const states = animator.animatorController?.layers?.[0]?.stateMachine?.states ?? [];
    return states.map((s) => s.name).filter(Boolean);
}
const CHAR_CLIP = {
    Idle: "Idle", Walk: "Walk", Run: "Run", Attack: "AttackCombo", Dead: "Dead",
};
/** Nhân vật chính GLB: instantiate + chuyển clip theo tốc độ/trạng thái.
 *  scale mặc định 1 — preview đo thực tế rồi caller chỉnh nếu model lệch
 *  chiều cao chibi 1.35m (ghi rõ trong docs/model-expansion.md). */
export class GlbCharacter {
    constructor(root) {
        this.current = "";
        this.root = root;
        this.animator = findAnimator(root);
        this.clips = animatorClips(this.animator);
        const walk = (e) => {
            const r = e.getComponent(MeshRenderer);
            if (r) {
                r.castShadows = true;
                r.receiveShadows = true;
            }
            for (const c of e.children)
                walk(c);
        };
        walk(root);
    }
    static async load(engine, parent, scale = 1, onProgress, signal, url = CHARACTER_GLB_URL) {
        const resource = await loadGlbModel(engine, url, onProgress, signal);
        const root = resource.instantiateSceneRoot();
        root.name = "PlayerGLB";
        root.transform.setScale(scale, scale, scale);
        parent.addChild(root);
        const ch = new GlbCharacter(root);
        ch.play("Idle");
        return ch;
    }
    play(anim) {
        const clip = CHAR_CLIP[anim];
        if (clip === this.current)
            return true;
        if (this.clips.length > 0 && !this.clips.includes(clip))
            return false;
        try {
            this.animator?.crossFadeInFixedDuration(clip, 0.18);
            this.current = clip;
            return true;
        }
        catch {
            return false;
        }
    }
    /** Theo tốc độ di chuyển như updateAnim procedural (Walk ≤3.4 < Run). */
    updateForSpeed(speed, override) {
        if (override) {
            this.play(override);
            return;
        }
        this.play(speed > 3.4 ? "Run" : speed > 0.15 ? "Walk" : "Idle");
    }
    setVisible(v) { this.root.isActive = v; }
}
/** Phân khối lớn GLB (kèm người lái trong model): Ride khi chạy, RideIdle
 *  khi dừng. Khi người chơi lái bản GLB này thì ẩn chibi người chơi để
 *  không trùng 2 người lái. */
export class GlbBigBike {
    constructor(root) {
        this.current = "";
        this.root = root;
        this.animator = findAnimator(root);
        this.clips = animatorClips(this.animator);
    }
    static async load(engine, parent, scale = 1, onProgress, signal, url = BIGBIKE_GLB_URL) {
        const resource = await loadGlbModel(engine, url, onProgress, signal);
        const root = resource.instantiateSceneRoot();
        root.name = "BigBikeGLB";
        root.transform.setScale(scale, scale, scale);
        parent.addChild(root);
        const bike = new GlbBigBike(root);
        bike.play("RideIdle");
        return bike;
    }
    play(clip) {
        if (clip === this.current)
            return true;
        if (this.clips.length > 0 && !this.clips.includes(clip))
            return false;
        try {
            this.animator?.crossFadeInFixedDuration(clip, 0.2);
            this.current = clip;
            return true;
        }
        catch {
            return false;
        }
    }
    updateForSpeed(speed) {
        this.play(Math.abs(speed) > 0.3 ? "Ride" : "RideIdle");
    }
    setVisible(v) { this.root.isActive = v; }
}
