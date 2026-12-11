/**
 * main.ts — Bootstrap: chỉ khởi tạo, không chứa logic game.
 * ---------------------------------------------------------------------------
 * 1. Gắn input (bàn phím/joystick/nút/orbit) + khởi tạo HUD.
 * 2. Tạo WebGLEngine trên canvas #game-canvas.
 * 3. Nạp scene: ?scene=<file .galacean> (Editor export) hoặc scene procedural.
 * 4. setupGame() — dựng/bổ sung gameplay (xem engine/Game.ts).
 * 5. Móc online: ?ws=<ws-url> (server Go) hoặc chơi offline.
 * 6. engine.run() + nạp boss cáo (async, trong FoxBossController).
 *
 * Toàn bộ logic game nằm ở: engine/Game.ts, engine/WorldBuilder.ts,
 * engine/PlayerFactory.ts, engine/EnemyFactory.ts, scripts/*.ts,
 * input/InputManager.ts, net/OnlineHook.ts, ui/Hud.ts.
 */
import { WebGLEngine } from "@galacean/engine";
import { ctx } from "./engine/GameContext.js";
import { setupGame } from "./engine/Game.js";
import { loadEditorScene } from "./editor/loadEditorScene.js";
import { bindInput, input, orbit } from "./input/InputManager.js";
import { OnlineHook } from "./net/OnlineHook.js";
import { getEl, hud } from "./ui/Hud.js";
async function boot() {
    // Galacean loader tự reject thêm 1 promise nội bộ khi nạp scene lỗi, dù code
    // mình đã catch và hiện lỗi ra HUD. Chặn đúng rejection đó để nó không hiện
    // thành pageerror; các lỗi khác vẫn báo bình thường.
    window.addEventListener("unhandledrejection", (e) => {
        const msg = e.reason instanceof Error ? e.reason.message : String(e.reason);
        if (msg.includes("Request failed from:"))
            e.preventDefault();
    });
    hud.init();
    bindInput();
    const params = new URLSearchParams(location.search);
    let engine;
    try {
        engine = await WebGLEngine.create({ canvas: "game-canvas" });
    }
    catch (e) {
        hud.hideLoading();
        hud.showError(`Không khởi tạo được WebGL: ${e instanceof Error ? e.message : String(e)}. Thử trình duyệt khác (Chrome/Firefox mới).`);
        return;
    }
    engine.canvas.resizeByClientSize();
    const updateHpScale = () => {
        const c = getEl("game-canvas");
        ctx.hpScale = c.width > 0 && c.clientWidth > 0 ? c.width / c.clientWidth : 1;
    };
    window.addEventListener("resize", () => {
        engine.canvas.resizeByClientSize();
        updateHpScale();
    });
    let scene = engine.sceneManager.activeScene;
    let procedural = true;
    const sceneUrl = params.get("scene");
    if (sceneUrl) {
        try {
            scene = await loadEditorScene(engine, sceneUrl);
            procedural = false;
            hud.setStatus("● Offline — chơi đơn (scene Editor)", false);
        }
        catch (e) {
            hud.showError(`Không nạp được scene Editor (${sceneUrl}): ${e instanceof Error ? e.message : String(e)} — dùng scene mặc định.`);
        }
    }
    setupGame(engine, scene, procedural);
    updateHpScale();
    // Móc online: ?ws=wss://... — không có thì chơi offline, không chặn game.
    const wsUrl = params.get("ws");
    if (wsUrl) {
        const hook = new OnlineHook(engine, scene);
        ctx.online = hook;
        hud.setStatus("● Đang nối online…", false);
        hook.connect(wsUrl);
    }
    else {
        hud.setStatus("● Offline — chơi đơn", false);
    }
    engine.run();
    hud.hideLoading();
    // Hook cho kiểm thử headless (không ảnh hưởng gameplay).
    window.__game = { game: ctx, input, orbit };
}
boot().catch((e) => {
    hud.hideLoading();
    hud.showError(`Lỗi khởi động: ${e instanceof Error ? e.message : String(e)}`);
});
