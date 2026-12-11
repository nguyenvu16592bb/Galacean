/**
 * loadEditorScene.ts — Nạp scene do Galacean Editor xuất ra (.galacean).
 * ----------------------------------------------------------------------
 * Cách dùng Editor (xem editor/EDITOR-IMPORT.md):
 *   1. Mở Galacean Editor online: https://galacean.antgroup.com/editor
 *   2. Tạo project, import GLB / FBX / HDR vào Asset Panel.
 *   3. Dựng scene theo editor/scene-manifest.json, đặt tên nhân vật chính là "Player".
 *   4. Gắn các script src/scripts/*.ts vào đúng entity (xem editor/scripts-manifest.json).
 *   5. Export project -> lấy file scene `.galacean`, chép vào thư mục scenes/.
 *   6. Mở: index.html?scene=scenes/ten-scene.galacean
 *
 * GIỚI HẠN THẬT: Editor là cloud editor — không có format thư mục local nào
 * để "mở thư mục này trong Editor". File .galacean chỉ được tạo ra bằng
 * Export từ Editor, không tự viết tay được. Thư mục này cung cấp script +
 * manifest để dựng lại scene 1:1 trong Editor, rồi export ra .galacean.
 *
 * Hàm này thử 2 cách nạp (SceneManager.loadScene rồi ResourceManager.load
 * với AssetType.Scene) vì tùy phiên bản Editor, file .galacean có thể cần
 * cách khác nhau. Nạp lỗi -> throw, caller sẽ fallback về scene procedural.
 */
import { AssetType, Scene, WebGLEngine } from "@galacean/engine";

/** Nạp scene Editor, trả về Scene đã load. Throw nếu cả 2 cách đều lỗi. */
export async function loadEditorScene(engine: WebGLEngine, url: string): Promise<Scene> {
  // Cách 1 (khuyên dùng): SceneManager.loadScene tự đăng ký loader theo đuôi file.
  try {
    const scene = await engine.sceneManager.loadScene(url, true);
    return scene;
  } catch (e1) {
    console.warn("[EditorScene] loadScene thất bại, thử ResourceManager.load:", e1);
  }
  // Cách 2: nạp tường minh kiểu Scene rồi đặt làm active scene.
  const scene = await engine.resourceManager.load<Scene>({ url, type: AssetType.Scene });
  engine.sceneManager.activeScene = scene;
  return scene;
}

/** Tìm entity theo tên trong toàn bộ scene (đệ quy qua các root entity). */
export function findEntityInScene(scene: Scene, name: string): ReturnType<Scene["rootEntities"][number]["findByName"]> | null {
  for (const root of scene.rootEntities) {
    const found = root.findByName(name);
    if (found) return found;
  }
  return null;
}
