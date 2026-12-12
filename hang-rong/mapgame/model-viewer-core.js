/**
 * mapgame/model-viewer-core.js — Sân xem model 3D dùng chung (MODULE MỚI,
 * giai đoạn 1 vòng mở rộng model): xoay/zoom cảm ứng + chuột cho
 *   - gara/showroom xe (vehicles.html gắn sau khi đội perf đẩy xong)
 *   - sân xem nhà (house.html) + nhà hàng xóm đúng bậc/màu/nội thất
 *   - chọn nhân vật khi tạo/đổi (index.html / save.html)
 *   - trang khu phố (district.js) xem nhà/xe/nhân vật đồng bộ index
 * Model dựng bằng dist/world/model-builder.js (procedural) + 2 GLB thật
 * qua dist/world/glb-models.js. Chưa sửa trang .html hiện có nào.
 *
 * Dùng:
 *   import { createModelViewer } from "./model-viewer-core.js";
 *   const viewer = await createModelViewer(canvas, { onProgress });
 *   await viewer.showVehicle("xe-ga", { paint: "#f5f5f5", plate: "59-X1 123.45" });
 *   await viewer.showHouse("biet-thu", { wallColor, roofColor, yard, decor, interior: true });
 *   await viewer.showCharacter({ modelId: "nu-ban-hang", shirt: 2, hair: 1, hat: "" });
 *   viewer.setAutoRotate(true); viewer.dispose();
 */
import { Camera, Color, DirectLight, Script, Vector3, WebGLEngine }
  from "@galacean/engine";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// GLB path trong catalog tính từ gốc game (index.html); trang trong
// mapgame/ phải thêm ../ — viewer tự xử lý để house/vehicles dùng thẳng.
const assetUrl = (url) =>
  (typeof location !== "undefined" && location.pathname.includes("/mapgame/") ? "../" : "") + url;

export async function createModelViewer(canvas, opts = {}) {
  const moduleBase = opts.moduleBase ?? "../dist/world/";
  const [catalog, builder, glb] = await Promise.all([
    import(`${moduleBase}model-catalog.js`),
    import(`${moduleBase}model-builder.js`),
    import(`${moduleBase}glb-models.js`),
  ]);
  const engine = await WebGLEngine.create({ canvas });
  engine.canvas.resizeByClientSize();
  const scene = engine.sceneManager.activeScene;
  scene.background.solidColor = new Color(0.62, 0.8, 0.95, 1);
  scene.ambientLight.diffuseSolidColor = new Color(0.7, 0.74, 0.8, 1);
  scene.ambientLight.diffuseIntensity = 1.0;

  const camE = scene.createRootEntity("ViewerCam");
  const cam = camE.addComponent(Camera);
  cam.fieldOfView = 40;
  cam.nearClipPlane = 0.1;
  cam.farClipPlane = 120;
  const sunE = scene.createRootEntity("ViewerSun");
  sunE.transform.setRotation(-52, -30, 0);
  const sun = sunE.addComponent(DirectLight);
  sun.intensity = 1.2;
  // Không bật shadow map trong viewer: SwiftShader che mất dải giữa model.

  // Không sân nền: cylinder nền lớn từng che model trong SwiftShader.

  const stage = scene.createRootEntity("ViewerStage");
  const state = {
    kind: "", id: "", yaw: 28, pitch: 18, dist: 7, targetY: 0.8,
    autoRotate: opts.autoRotate ?? true, glbClips: [], label: "",
  };
  let current = null;      // entity/model đang trưng
  let currentAnim = null;  // GlbCharacter/GlbBigBike nếu là GLB
  let disposed = false;

  function frameCamera() {
    const yaw = (state.yaw * Math.PI) / 180;
    const pitch = (state.pitch * Math.PI) / 180;
    camE.transform.setPosition(
      Math.sin(yaw) * Math.cos(pitch) * state.dist,
      state.targetY + Math.sin(pitch) * state.dist,
      Math.cos(yaw) * Math.cos(pitch) * state.dist,
    );
    camE.transform.lookAt(new Vector3(0, state.targetY, 0));
  }
  frameCamera();

  class ViewerTick extends Script {
    onUpdate(dt) {
      if (disposed) return;
      if (state.autoRotate && !dragging) state.yaw = (state.yaw + dt * 16) % 360;
      frameCamera();
      if (current?.parts) {
        // Nhân vật procedural: Idle thở nhẹ (updateAnim từ character.js qua builder re-export không có,
        // nên dùng phase thủ công tối thiểu: nhún body).
        const t = performance.now() / 1000;
        current.parts.body.transform.setPosition(0, Math.sin(t * 2.2) * 0.015, 0);
      }
    }
  }
  scene.createRootEntity("ViewerTick").addComponent(ViewerTick);
  engine.run();

  // --- Điều khiển xoay/zoom: kéo 1 ngón/chuột, lăn chuột, chụm 2 ngón ---
  let dragging = false;
  const pointers = new Map();
  let lastPinch = 0;
  const onPointerDown = (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging = true;
    canvas.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      state.yaw -= (e.clientX - prev.x) * 0.45;
      state.pitch = clamp(state.pitch + (e.clientY - prev.y) * 0.3, 4, 62);
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastPinch > 0) state.dist = clamp(state.dist * (lastPinch / d), 2.6, 26);
      lastPinch = d;
    }
  };
  const onPointerUp = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) { dragging = false; lastPinch = 0; }
  };
  const onWheel = (e) => {
    e.preventDefault();
    state.dist = clamp(state.dist * (e.deltaY > 0 ? 1.1 : 0.9), 2.6, 26);
  };
  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  const ro = typeof ResizeObserver !== "undefined"
    ? new ResizeObserver(() => { if (!disposed) engine.canvas.resizeByClientSize(); })
    : null;
  ro?.observe(canvas);

  function clearStage() {
    if (current?.root) current.root.destroy();
    else if (current?.destroy) current.destroy();
    current = null;
    currentAnim = null;
    state.glbClips = [];
  }
  function setView(dist, targetY) {
    state.dist = dist;
    state.targetY = targetY;
    frameCamera();
  }

  const api = {
    catalog,
    state: () => ({ ...state }),
    setAutoRotate(on) { state.autoRotate = Boolean(on); },
    /** Nhân vật procedural theo outfit; model GLB chính thì nạp GLB thật,
     *  lỗi GLB -> fallback chibi procedural cùng outfit (không vỡ trang). */
    async showCharacter(outfitRaw, showOpts = {}) {
      clearStage();
      const outfit = catalog.sanitizeOutfit(
        typeof outfitRaw === "string" ? { modelId: outfitRaw } : outfitRaw);
      const def = catalog.CHARACTER_BY_ID[outfit.modelId];
      state.kind = "character"; state.id = def.id;
      state.label = `${def.emoji} ${def.name}${def.glb ? " · GLB thật" : " · procedural"}`;
      setView(4.4, 0.8);
      if (def.glb && !showOpts.procedural) {
        try {
          const ch = await glb.GlbCharacter.load(engine, stage, showOpts.scale ?? 1,
            opts.onProgress, showOpts.signal, assetUrl(def.glb));
          current = ch; currentAnim = ch; state.glbClips = ch.clips;
          ch.play(showOpts.anim ?? "Idle");
          return { ok: true, glb: true, clips: ch.clips };
        } catch (err) {
          opts.onProgress?.(100, "GLB lỗi — hiện bản procedural");
          console.warn("[viewer] GLB nhân vật lỗi, fallback procedural:", err);
        }
      }
      current = builder.buildCharacterModel(engine, stage, outfit);
      return { ok: true, glb: false, clips: [] };
    },
    /** Xe theo catalog; phân khối lớn nạp GLB thật, còn lại procedural. */
    async showVehicle(modelId, showOpts = {}) {
      clearStage();
      const def = catalog.VEHICLE_BY_ID[modelId] ?? catalog.VEHICLE_BY_ID["xe-so"];
      state.kind = "vehicle"; state.id = def.id;
      state.label = `${def.emoji} ${def.name}${showOpts.plate ? ` · ${showOpts.plate}` : ""}` +
        `${def.glb ? " · GLB thật" : " · procedural"}`;
      setView(Math.max(4.2, def.dims[0] * 1.15), Math.min(1.1, def.dims[2] * 0.55));
      if (def.glb && !showOpts.procedural) {
        try {
          const bike = await glb.GlbBigBike.load(engine, stage, showOpts.scale ?? 1,
            opts.onProgress, showOpts.signal, assetUrl(def.glb));
          current = bike; currentAnim = bike; state.glbClips = bike.clips;
          bike.play(showOpts.anim ?? "RideIdle");
          return { ok: true, glb: true, clips: bike.clips };
        } catch (err) {
          opts.onProgress?.(100, "GLB lỗi — hiện bản procedural");
          console.warn("[viewer] GLB xe lỗi, fallback procedural:", err);
        }
      }
      current = builder.buildVehicleModel(engine, stage, def.id, {
        paint: showOpts.paint, plate: showOpts.plate, rider: showOpts.rider ?? false,
      });
      // Xe đầu +X: xoay sân để thấy 3/4 đầu xe.
      current.root.transform.setRotation(0, -18, 0);
      return { ok: true, glb: false, clips: [] };
    },
    /** Nhà theo bậc + màu/sân/nội thất thật (nhà mình hoặc hàng xóm). */
    async showHouse(tierId, showOpts = {}) {
      clearStage();
      const def = catalog.HOUSE_BY_ID[tierId] ?? catalog.HOUSE_BY_ID["nha-cap-4"];
      state.kind = "house"; state.id = def.id;
      state.label = `${def.emoji} ${def.name} · ${def.floors} tầng · procedural`;
      current = builder.buildHouseModel(engine, stage, def.id, {
        wallColor: showOpts.wallColor, floorColor: showOpts.floorColor,
        roofColor: showOpts.roofColor, yard: showOpts.yard,
        decor: showOpts.decor, interior: showOpts.interior ?? true,
      });
      setView(Math.max(19, def.dims[0] * 2.6), def.dims[2] * def.floors * 0.5);
      return { ok: true, glb: false, clips: [] };
    },
    /** Đổi clip GLB đang trưng (Idle/Walk/Run/Attack/Dead hoặc Ride/RideIdle). */
    playAnim(name) {
      if (!currentAnim) return false;
      return currentAnim.play(name);
    },
    dispose() {
      disposed = true;
      ro?.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      clearStage();
      engine.destroy?.();
    },
  };
  return api;
}
