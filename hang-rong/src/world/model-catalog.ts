/**
 * world/model-catalog.ts — Catalog model nhân vật / xe / nhà (2026-12-12).
 *
 * MODULE MỚI, giai đoạn 1 của vòng "mở rộng model nhân vật/xe + map nhà-xe":
 * chỉ chứa dữ liệu thuần + hàm thuần (không import Galacean) để test bằng
 * Node và để server Go đối chiếu id (server-go/model_catalog.go giữ cùng
 * danh sách id). Chưa gắn vào main.ts/index.html/district.js — tích hợp
 * chờ đội perf đẩy xong (tránh sửa chồng src/main.ts + index.html).
 *
 * GIỚI HẠN THẬT: chỉ có 2 model GLB thật —
 *   assets/models/hangrongnhanvatchinhnam_anim.glb (Idle/Walk/Run/Dead/AttackCombo)
 *   assets/models/nhanvatlaixemay_anim.glb       (Ride/RideIdle, phân khối lớn)
 * Mọi nhân vật/xe/nhà còn lại là PROCEDURAL chibi low-poly dựng khối
 * (world/model-builder.ts), khớp phong cách phố hiện tại. Không ghi là GLB.
 *
 * Id xe 11 bậc + nhà 7 bậc khớp đúng catalog server (server-go/save_pro.go)
 * để mua/sở hữu validate như cũ. Xe traffic-only (bán tải/taxi/buýt/tải giao
 * hàng/ba gác) chỉ chạy giao thông/NPC — muốn người chơi mua phải bổ sung
 * vào vehicleCatalog phía server trước (ghi rõ purchasable=false).
 */
import type { Appearance } from "../core/state.js";

export type RGB = [number, number, number];

/** Bảng màu dùng chung cho biến thể NPC + đổi màu trang phục/sơn xe. */
export const SHIRT_PALETTE: RGB[] = [
  [0.95, 0.45, 0.35], [0.25, 0.55, 0.92], [0.35, 0.8, 0.45], [0.98, 0.8, 0.25],
  [0.92, 0.45, 0.7], [0.55, 0.4, 0.9], [0.98, 0.6, 0.25], [0.2, 0.75, 0.75],
  [0.95, 0.95, 0.92], [0.3, 0.32, 0.4], [0.85, 0.3, 0.3], [0.45, 0.65, 0.35],
];
export const HAIR_PALETTE: RGB[] = [
  [0.15, 0.12, 0.1], [0.25, 0.18, 0.12], [0.4, 0.26, 0.15], [0.55, 0.38, 0.2],
  [0.75, 0.75, 0.78], [0.92, 0.92, 0.94], [0.85, 0.45, 0.25], [0.35, 0.2, 0.45],
];
export const SKIN_PALETTE: RGB[] = [
  [0.99, 0.84, 0.7], [0.98, 0.8, 0.65], [0.95, 0.75, 0.58], [0.9, 0.68, 0.5], [0.82, 0.6, 0.44],
];
export const PANTS_PALETTE: RGB[] = [
  [0.3, 0.45, 0.8], [0.25, 0.28, 0.38], [0.45, 0.38, 0.3], [0.35, 0.55, 0.4],
  [0.7, 0.65, 0.55], [0.55, 0.35, 0.5], [0.2, 0.35, 0.45],
];
/** Màu sơn xe (hex khớp trường color của vehicleState phía server). */
export const PAINT_PALETTE: string[] = [
  "#e03131", "#1971c2", "#f08c00", "#2f9e44", "#f5f5f5", "#212529",
  "#ffd43b", "#e8590c", "#0ca678", "#7048e8", "#d6336c", "#868e96",
];

export function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0.9, 0.3, 0.28];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ---------------- Nhân vật ----------------

export type AgeGroup = "tre" | "thieu-nien" | "truong-thanh" | "trung-nien" | "gia";
/** Phụ kiện/mũ procedural theo nghề — builder dựng khối tương ứng. */
export type PropKind =
  | "none" | "non-la" | "mu-luoi" | "mu-bao-hiem" | "mu-bao-ve" | "mu-cong-an"
  | "mu-dau-bep" | "khan-ran" | "no-toc"
  | "tap-de" | "ao-phan-quang" | "ca-vat" | "ba-lo" | "cap-sach" | "tui-xach"
  | "thung-giao-hang" | "gay-chong" | "kinh" | "dai-lung-nghe"
  // Thể loại mới 2026-12-13 (ca sĩ/vận động viên/võ sư/bác sĩ/DJ…):
  // server-go/model_catalog.go outfitHatIDs PHẢI bổ sung các id này,
  // nếu không sanitizeOutfit phía server sẽ xóa mũ/phụ kiện khi chọn.
  | "dan-guitar" | "micro" | "mu-the-thao" | "bong-the-thao" | "gang-tay-vo"
  | "ao-dai" | "hop-ve-so" | "gio-hoa" | "ong-nghe" | "ao-blouse"
  | "tai-nghe" | "day-dien" | "luoi-ca" | "kim-chi" | "khay-keo"
  // Gangster/giang hồ 2026-12-13: kính đen, xăm tay, dây chuyền vàng,
  // vest đen, gậy bóng chày, dao găm, áo da, khẩu trang đen (builder dựng
  // thật trong model-builder.ts; server outfitHatIDs khớp các id này).
  | "kinh-den" | "xam-tay" | "day-chuyen-vang" | "vest-den"
  | "gay-bong-chay" | "dao-gam" | "ao-da" | "khau-trang-den";

export interface CharacterModelDef {
  id: string;
  name: string;
  emoji: string;
  gender: "nam" | "nu";
  age: AgeGroup;
  profession: string;
  /** Tỉ lệ cao so với chibi chuẩn 1.35m (trẻ 0.72, già 0.94…). */
  scale: number;
  /** Độ rộng thân (doanh nhân 1.12, trẻ 0.9…). */
  bodyWidth: number;
  appearance: Appearance;
  hat: PropKind;
  accessory: PropKind;
  /** Chỉ model GLB thật mới có; còn lại undefined = procedural. */
  glb?: string;
  clips?: string[];
  /** Cấp tối thiểu để chọn làm nhân vật chính (0 = chọn tự do). */
  unlockLevel: number;
  desc: string;
}

const app = (
  gender: "nam" | "nu", face: number, hairStyle: number,
  hairColor: RGB, skin: RGB, shirt: RGB, pants: RGB,
): Appearance => ({ gender, face, hairStyle, hairColor, skin, shirt, pants });

export const CHARACTER_GLB_URL = "assets/models/hangrongnhanvatchinhnam_anim.glb";
export const CHARACTER_GLB_CLIPS = ["Idle", "Walk", "Run", "Dead", "AttackCombo"];

export const CHARACTER_MODELS: CharacterModelDef[] = [
  { id: "glb-nam-chinh", name: "Nam chính (GLB thật)", emoji: "🦸", gender: "nam", age: "truong-thanh",
    profession: "Nhân vật chính", scale: 1, bodyWidth: 1,
    appearance: app("nam", 0, 2, HAIR_PALETTE[0], SKIN_PALETTE[1], [0.25, 0.55, 0.92], PANTS_PALETTE[0]),
    hat: "none", accessory: "none", glb: CHARACTER_GLB_URL, clips: CHARACTER_GLB_CLIPS, unlockLevel: 0,
    desc: "Model GLB mocap thật Idle/Walk/Run/Dead/AttackCombo. Chỉ dùng cho nhân vật chính gần camera (LOD xa thay bằng chibi procedural cùng màu)." },
  { id: "nu-ban-hang", name: "Chị bán hàng", emoji: "👩‍🍳", gender: "nu", age: "truong-thanh",
    profession: "Bán hàng", scale: 1, bodyWidth: 1,
    appearance: app("nu", 0, 0, HAIR_PALETTE[1], SKIN_PALETTE[1], [0.95, 0.45, 0.35], PANTS_PALETTE[0]),
    hat: "non-la", accessory: "tap-de", unlockLevel: 0, desc: "Nón lá + tạp dề, dáng bà chủ sạp chợ." },
  { id: "nam-ban-hang", name: "Anh bán hàng", emoji: "🧑‍🍳", gender: "nam", age: "truong-thanh",
    profession: "Bán hàng", scale: 1.02, bodyWidth: 1.04,
    appearance: app("nam", 0, 2, HAIR_PALETTE[0], SKIN_PALETTE[2], [0.35, 0.8, 0.45], PANTS_PALETTE[2]),
    hat: "mu-luoi", accessory: "tap-de", unlockLevel: 0, desc: "Mũ lưỡi trai + tạp dề đẩy xe hàng." },
  { id: "nu-noi-tro", name: "Bà nội trợ", emoji: "👩", gender: "nu", age: "trung-nien",
    profession: "Nội trợ", scale: 0.98, bodyWidth: 1.08,
    appearance: app("nu", 0, 1, HAIR_PALETTE[2], SKIN_PALETTE[1], [0.92, 0.45, 0.7], PANTS_PALETTE[5]),
    hat: "none", accessory: "tui-xach", unlockLevel: 0, desc: "Tóc búi, xách giỏ đi chợ." },
  { id: "nam-tai-xe", name: "Tài xế xe ôm", emoji: "🛵", gender: "nam", age: "truong-thanh",
    profession: "Tài xế", scale: 1.01, bodyWidth: 1,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[2], [0.98, 0.6, 0.25], PANTS_PALETTE[1]),
    hat: "mu-bao-hiem", accessory: "none", unlockLevel: 0, desc: "Mũ bảo hiểm vàng, áo cam xe ôm công nghệ." },
  { id: "nu-tai-xe", name: "Nữ tài xế", emoji: "🚕", gender: "nu", age: "truong-thanh",
    profession: "Tài xế", scale: 0.99, bodyWidth: 0.98,
    appearance: app("nu", 0, 1, HAIR_PALETTE[1], SKIN_PALETTE[0], [0.2, 0.75, 0.75], PANTS_PALETTE[1]),
    hat: "mu-bao-hiem", accessory: "none", unlockLevel: 0, desc: "Mũ bảo hiểm, áo khoác xanh ngọc." },
  { id: "bao-ve-nam", name: "Bảo vệ", emoji: "👮", gender: "nam", age: "trung-nien",
    profession: "Bảo vệ", scale: 1.04, bodyWidth: 1.1,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[2], [0.2, 0.35, 0.65], PANTS_PALETTE[1]),
    hat: "mu-bao-ve", accessory: "dai-lung-nghe", unlockLevel: 0, desc: "Đồng phục xanh, mũ kepi, đai lưng." },
  { id: "bao-ve-nu", name: "Nữ bảo vệ", emoji: "👮‍♀️", gender: "nu", age: "truong-thanh",
    profession: "Bảo vệ", scale: 1, bodyWidth: 1,
    appearance: app("nu", 0, 1, HAIR_PALETTE[0], SKIN_PALETTE[1], [0.25, 0.45, 0.75], PANTS_PALETTE[1]),
    hat: "mu-bao-ve", accessory: "dai-lung-nghe", unlockLevel: 0, desc: "Đồng phục bảo vệ nữ, tóc búi gọn." },
  { id: "hoc-sinh-nam", name: "Học sinh nam", emoji: "👦", gender: "nam", age: "thieu-nien",
    profession: "Học sinh", scale: 0.86, bodyWidth: 0.92,
    appearance: app("nam", 0, 2, HAIR_PALETTE[0], SKIN_PALETTE[0], [0.95, 0.95, 0.92], [0.2, 0.35, 0.65]),
    hat: "none", accessory: "ba-lo", unlockLevel: 0, desc: "Áo trắng quần xanh, ba lô đi học." },
  { id: "hoc-sinh-nu", name: "Học sinh nữ", emoji: "👧", gender: "nu", age: "thieu-nien",
    profession: "Học sinh", scale: 0.85, bodyWidth: 0.9,
    appearance: app("nu", 0, 0, HAIR_PALETTE[1], SKIN_PALETTE[0], [0.95, 0.95, 0.92], [0.25, 0.4, 0.75]),
    hat: "no-toc", accessory: "ba-lo", unlockLevel: 0, desc: "Áo trắng, nơ tóc, ba lô hồng." },
  { id: "sinh-vien-nam", name: "Sinh viên nam", emoji: "🎓", gender: "nam", age: "truong-thanh",
    profession: "Sinh viên", scale: 1, bodyWidth: 0.96,
    appearance: app("nam", 2, 2, HAIR_PALETTE[3], SKIN_PALETTE[1], [0.55, 0.4, 0.9], PANTS_PALETTE[0]),
    hat: "mu-luoi", accessory: "ba-lo", unlockLevel: 0, desc: "Áo tím, mũ lưỡi trai ngược, ba lô." },
  { id: "sinh-vien-nu", name: "Sinh viên nữ", emoji: "🎒", gender: "nu", age: "truong-thanh",
    profession: "Sinh viên", scale: 0.98, bodyWidth: 0.94,
    appearance: app("nu", 2, 0, HAIR_PALETTE[6], SKIN_PALETTE[0], [0.98, 0.8, 0.25], PANTS_PALETTE[4]),
    hat: "none", accessory: "tui-xach", unlockLevel: 0, desc: "Tóc nhuộm nâu đỏ, áo vàng, túi tote." },
  { id: "cong-nhan-nam", name: "Công nhân nam", emoji: "👷", gender: "nam", age: "truong-thanh",
    profession: "Công nhân", scale: 1.02, bodyWidth: 1.06,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[3], [0.98, 0.6, 0.15], PANTS_PALETTE[2]),
    hat: "mu-bao-hiem", accessory: "ao-phan-quang", unlockLevel: 0, desc: "Mũ bảo hộ + áo phản quang cam." },
  { id: "cong-nhan-nu", name: "Công nhân nữ", emoji: "👷‍♀️", gender: "nu", age: "truong-thanh",
    profession: "Công nhân", scale: 0.99, bodyWidth: 1,
    appearance: app("nu", 0, 1, HAIR_PALETTE[1], SKIN_PALETTE[2], [0.35, 0.8, 0.45], PANTS_PALETTE[1]),
    hat: "mu-bao-hiem", accessory: "ao-phan-quang", unlockLevel: 0, desc: "Mũ bảo hộ vàng, áo phản quang xanh." },
  { id: "doanh-nhan-nam", name: "Doanh nhân nam", emoji: "🤵", gender: "nam", age: "trung-nien",
    profession: "Doanh nhân", scale: 1.03, bodyWidth: 1.08,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[1], [0.22, 0.24, 0.32], [0.18, 0.2, 0.26]),
    hat: "none", accessory: "ca-vat", unlockLevel: 20, desc: "Vest đen, cà vạt đỏ, cặp da." },
  { id: "doanh-nhan-nu", name: "Doanh nhân nữ", emoji: "👩‍💼", gender: "nu", age: "truong-thanh",
    profession: "Doanh nhân", scale: 1, bodyWidth: 0.96,
    appearance: app("nu", 2, 1, HAIR_PALETTE[2], SKIN_PALETTE[0], [0.85, 0.3, 0.35], [0.25, 0.25, 0.3]),
    hat: "none", accessory: "tui-xach", unlockLevel: 20, desc: "Blazer đỏ, tóc búi, túi xách da." },
  { id: "van-phong-nam", name: "Dân văn phòng nam", emoji: "👨‍💻", gender: "nam", age: "truong-thanh",
    profession: "Văn phòng", scale: 1, bodyWidth: 0.98,
    appearance: app("nam", 0, 2, HAIR_PALETTE[1], SKIN_PALETTE[1], [0.75, 0.85, 0.98], PANTS_PALETTE[1]),
    hat: "none", accessory: "kinh", unlockLevel: 0, desc: "Sơ mi xanh nhạt, kính cận, cặp sách." },
  { id: "van-phong-nu", name: "Dân văn phòng nữ", emoji: "👩‍💻", gender: "nu", age: "truong-thanh",
    profession: "Văn phòng", scale: 0.98, bodyWidth: 0.94,
    appearance: app("nu", 0, 0, HAIR_PALETTE[1], SKIN_PALETTE[0], [0.95, 0.85, 0.9], PANTS_PALETTE[5]),
    hat: "none", accessory: "kinh", unlockLevel: 0, desc: "Áo hồng nhạt, kính, túi xách." },
  { id: "shipper", name: "Shipper giao hàng", emoji: "📦", gender: "nam", age: "truong-thanh",
    profession: "Giao hàng", scale: 1.01, bodyWidth: 1,
    appearance: app("nam", 0, 2, HAIR_PALETTE[0], SKIN_PALETTE[2], [0.2, 0.7, 0.4], PANTS_PALETTE[1]),
    hat: "mu-bao-hiem", accessory: "thung-giao-hang", unlockLevel: 0, desc: "Áo xanh lá, thùng hàng sau lưng." },
  { id: "dau-bep", name: "Đầu bếp", emoji: "👨‍🍳", gender: "nam", age: "trung-nien",
    profession: "Đầu bếp", scale: 1, bodyWidth: 1.14,
    appearance: app("nam", 0, 2, HAIR_PALETTE[1], SKIN_PALETTE[1], [0.97, 0.97, 0.95], [0.3, 0.3, 0.35]),
    hat: "mu-dau-bep", accessory: "tap-de", unlockLevel: 0, desc: "Mũ bếp cao, áo trắng, tạp dề." },
  { id: "nong-dan", name: "Nông dân", emoji: "🧑‍🌾", gender: "nam", age: "trung-nien",
    profession: "Nông dân", scale: 1, bodyWidth: 1.02,
    appearance: app("nam", 1, 2, HAIR_PALETTE[1], SKIN_PALETTE[3], [0.45, 0.65, 0.35], PANTS_PALETTE[2]),
    hat: "non-la", accessory: "khan-ran", unlockLevel: 0, desc: "Nón lá, khăn rằn, áo bà ba xanh." },
  { id: "ba-gia", name: "Bà già bán chè", emoji: "👵", gender: "nu", age: "gia",
    profession: "Bán hàng", scale: 0.92, bodyWidth: 1.02,
    appearance: app("nu", 0, 1, HAIR_PALETTE[5], SKIN_PALETTE[1], [0.65, 0.45, 0.85], PANTS_PALETTE[4]),
    hat: "none", accessory: "gay-chong", unlockLevel: 0, desc: "Tóc bạc búi, chống gậy, áo tím." },
  { id: "ong-gia", name: "Ông già trà đá", emoji: "👴", gender: "nam", age: "gia",
    profession: "Về hưu", scale: 0.94, bodyWidth: 0.98,
    appearance: app("nam", 1, 2, HAIR_PALETTE[4], SKIN_PALETTE[2], [0.7, 0.65, 0.55], PANTS_PALETTE[2]),
    hat: "mu-luoi", accessory: "gay-chong", unlockLevel: 0, desc: "Tóc muối tiêu, mũ vải, gậy gỗ." },
  { id: "be-trai", name: "Bé trai", emoji: "🧒", gender: "nam", age: "tre",
    profession: "Trẻ em", scale: 0.72, bodyWidth: 0.9,
    appearance: app("nam", 0, 2, HAIR_PALETTE[0], SKIN_PALETTE[0], [0.25, 0.55, 0.92], [0.98, 0.6, 0.25]),
    hat: "mu-luoi", accessory: "none", unlockLevel: 0, desc: "Nhỏ con, mũ lưỡi trai đỏ." },
  { id: "be-gai", name: "Bé gái", emoji: "👧", gender: "nu", age: "tre",
    profession: "Trẻ em", scale: 0.7, bodyWidth: 0.88,
    appearance: app("nu", 0, 0, HAIR_PALETTE[1], SKIN_PALETTE[0], [0.95, 0.55, 0.75], [0.98, 0.85, 0.4]),
    hat: "no-toc", accessory: "none", unlockLevel: 0, desc: "Váy hồng, nơ tóc to." },
  { id: "cong-an", name: "Công an khu phố", emoji: "🚔", gender: "nam", age: "truong-thanh",
    profession: "Công an", scale: 1.04, bodyWidth: 1.06,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[2], [0.35, 0.55, 0.35], [0.3, 0.45, 0.3]),
    hat: "mu-cong-an", accessory: "dai-lung-nghe", unlockLevel: 0, desc: "Đồng phục xanh lá, mũ kepi — NPC công an hiện tại." },
  { id: "tho-sua-xe", name: "Thợ sửa xe", emoji: "🔧", gender: "nam", age: "truong-thanh",
    profession: "Thợ sửa xe", scale: 1.01, bodyWidth: 1.05,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[3], [0.3, 0.32, 0.4], PANTS_PALETTE[1]),
    hat: "mu-luoi", accessory: "dai-lung-nghe", unlockLevel: 0, desc: "Áo xám dính dầu, đai đồ nghề." },
  { id: "y-ta", name: "Y tá", emoji: "👩‍⚕️", gender: "nu", age: "truong-thanh",
    profession: "Y tế", scale: 0.99, bodyWidth: 0.95,
    appearance: app("nu", 0, 1, HAIR_PALETTE[1], SKIN_PALETTE[0], [0.92, 0.97, 0.98], [0.6, 0.85, 0.9]),
    hat: "none", accessory: "tui-xach", unlockLevel: 0, desc: "Đồng phục trắng xanh, tóc búi." },
  // --- Thể loại mới 2026-12-13 (16 model) ---
  // LƯU Ý SERVER: characterModelIDs trong server-go/model_catalog.go chưa có
  // các id dưới đây (kèm cấp mở khóa) + outfitHatIDs chưa có prop mới +
  // legacyCharFromOutfit chưa có các id nữ mới. Chưa bổ sung phía server thì
  // charSelect các model này bị "model_not_found"/sanitize về mặc định.
  // Danh sách id chính xác: xem NEW_CHARACTER_MODEL_IDS cuối mảng này.
  { id: "ca-si-duong-pho", name: "Ca sĩ đường phố", emoji: "🎸", gender: "nam", age: "truong-thanh",
    profession: "Ca sĩ", scale: 1, bodyWidth: 0.96,
    appearance: app("nam", 2, 2, HAIR_PALETTE[6], SKIN_PALETTE[1], [0.3, 0.32, 0.4], PANTS_PALETTE[1]),
    hat: "none", accessory: "dan-guitar", unlockLevel: 5, desc: "Đàn guitar đeo chéo, hát rong vỉa hè." },
  { id: "ca-si-nu", name: "Ca sĩ nữ", emoji: "🎤", gender: "nu", age: "truong-thanh",
    profession: "Ca sĩ", scale: 0.98, bodyWidth: 0.92,
    appearance: app("nu", 2, 0, HAIR_PALETTE[7], SKIN_PALETTE[0], [0.92, 0.3, 0.55], PANTS_PALETTE[5]),
    hat: "no-toc", accessory: "micro", unlockLevel: 5, desc: "Tóc tím, váy hồng, cầm micro biểu diễn." },
  { id: "van-dong-vien", name: "Vận động viên nam", emoji: "🏃", gender: "nam", age: "truong-thanh",
    profession: "Vận động viên", scale: 1.03, bodyWidth: 1.02,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[2], [0.9, 0.25, 0.25], [0.95, 0.95, 0.92]),
    hat: "mu-the-thao", accessory: "bong-the-thao", unlockLevel: 0, desc: "Áo đỏ số áo, băng đô, ôm bóng." },
  { id: "van-dong-vien-nu", name: "Vận động viên nữ", emoji: "🏸", gender: "nu", age: "truong-thanh",
    profession: "Vận động viên", scale: 1, bodyWidth: 0.94,
    appearance: app("nu", 0, 1, HAIR_PALETTE[1], SKIN_PALETTE[1], [0.2, 0.75, 0.75], [0.25, 0.3, 0.55]),
    hat: "mu-the-thao", accessory: "bong-the-thao", unlockLevel: 0, desc: "Tóc búi cao, băng đô xanh ngọc, ôm bóng." },
  { id: "vo-su", name: "Võ sư", emoji: "🥋", gender: "nam", age: "trung-nien",
    profession: "Võ sư", scale: 1.02, bodyWidth: 1.08,
    appearance: app("nam", 1, 2, HAIR_PALETTE[4], SKIN_PALETTE[2], [0.96, 0.96, 0.94], [0.96, 0.96, 0.94]),
    hat: "none", accessory: "gang-tay-vo", unlockLevel: 10, desc: "Võ phục trắng, đai đen, găng tay đỏ." },
  { id: "thay-giao", name: "Thầy giáo", emoji: "👨‍🏫", gender: "nam", age: "trung-nien",
    profession: "Giáo viên", scale: 1.01, bodyWidth: 0.98,
    appearance: app("nam", 0, 2, HAIR_PALETTE[1], SKIN_PALETTE[1], [0.75, 0.85, 0.98], PANTS_PALETTE[1]),
    hat: "kinh", accessory: "cap-sach", unlockLevel: 0, desc: "Sơ mi, kính cận, cặp sách giáo án." },
  { id: "co-giao", name: "Cô giáo áo dài", emoji: "👩‍🏫", gender: "nu", age: "truong-thanh",
    profession: "Giáo viên", scale: 0.99, bodyWidth: 0.94,
    appearance: app("nu", 0, 0, HAIR_PALETTE[1], SKIN_PALETTE[0], [0.35, 0.6, 0.95], [0.95, 0.95, 0.92]),
    hat: "none", accessory: "ao-dai", unlockLevel: 0, desc: "Áo dài xanh, tà dài thướt tha đi dạy." },
  { id: "bac-si", name: "Bác sĩ", emoji: "👨‍⚕️", gender: "nam", age: "truong-thanh",
    profession: "Bác sĩ", scale: 1.01, bodyWidth: 0.98,
    appearance: app("nam", 0, 2, HAIR_PALETTE[0], SKIN_PALETTE[1], [0.97, 0.97, 0.95], [0.35, 0.55, 0.75]),
    hat: "none", accessory: "ong-nghe", unlockLevel: 15, desc: "Áo blouse trắng, ống nghe đeo cổ." },
  { id: "tho-dien", name: "Thợ điện", emoji: "⚡", gender: "nam", age: "truong-thanh",
    profession: "Thợ điện", scale: 1.01, bodyWidth: 1.04,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[3], [0.25, 0.45, 0.75], PANTS_PALETTE[1]),
    hat: "mu-bao-hiem", accessory: "day-dien", unlockLevel: 0, desc: "Mũ bảo hộ, cuộn dây điện đeo vai, đai đồ nghề." },
  { id: "ngu-dan", name: "Ngư dân", emoji: "🎣", gender: "nam", age: "trung-nien",
    profession: "Ngư dân", scale: 1, bodyWidth: 1.04,
    appearance: app("nam", 1, 2, HAIR_PALETTE[1], SKIN_PALETTE[4], [0.2, 0.6, 0.65], PANTS_PALETTE[2]),
    hat: "non-la", accessory: "luoi-ca", unlockLevel: 0, desc: "Nón lá, lưới cá vắt vai, da rám nắng." },
  { id: "tho-may", name: "Thợ may", emoji: "🧵", gender: "nu", age: "trung-nien",
    profession: "Thợ may", scale: 0.98, bodyWidth: 0.98,
    appearance: app("nu", 0, 1, HAIR_PALETTE[2], SKIN_PALETTE[1], [0.55, 0.4, 0.9], PANTS_PALETTE[5]),
    hat: "kinh", accessory: "kim-chi", unlockLevel: 0, desc: "Kính lão, thước dây + cuộn chỉ trước ngực." },
  { id: "ban-hoa", name: "Chị bán hoa", emoji: "💐", gender: "nu", age: "truong-thanh",
    profession: "Bán hoa", scale: 0.99, bodyWidth: 0.96,
    appearance: app("nu", 0, 0, HAIR_PALETTE[1], SKIN_PALETTE[0], [0.98, 0.75, 0.85], PANTS_PALETTE[4]),
    hat: "non-la", accessory: "gio-hoa", unlockLevel: 0, desc: "Giỏ hoa đủ màu xách tay đi bán dạo." },
  { id: "ban-ve-so", name: "Chú bán vé số", emoji: "🎟️", gender: "nam", age: "trung-nien",
    profession: "Bán vé số", scale: 0.98, bodyWidth: 0.94,
    appearance: app("nam", 1, 2, HAIR_PALETTE[4], SKIN_PALETTE[3], [0.85, 0.8, 0.65], PANTS_PALETTE[2]),
    hat: "mu-luoi", accessory: "hop-ve-so", unlockLevel: 0, desc: "Hộp vé số đeo trước ngực, xấp vé trên tay." },
  { id: "dj", name: "DJ phố", emoji: "🎧", gender: "nam", age: "truong-thanh",
    profession: "DJ", scale: 1, bodyWidth: 0.96,
    appearance: app("nam", 2, 2, HAIR_PALETTE[7], SKIN_PALETTE[1], [0.18, 0.18, 0.24], [0.25, 0.25, 0.32]),
    hat: "tai-nghe", accessory: "kinh", unlockLevel: 10, desc: "Tai nghe chụp tai, kính đen, đồ đen chất phố." },
  { id: "dau-bep-nu", name: "Đầu bếp nữ", emoji: "👩‍🍳", gender: "nu", age: "truong-thanh",
    profession: "Đầu bếp", scale: 0.99, bodyWidth: 1.02,
    appearance: app("nu", 0, 1, HAIR_PALETTE[1], SKIN_PALETTE[0], [0.97, 0.97, 0.95], [0.45, 0.3, 0.55]),
    hat: "mu-dau-bep", accessory: "tap-de", unlockLevel: 0, desc: "Mũ bếp cao, tạp dề hồng đứng bếp quán ăn." },
  { id: "cu-ba-ao-dai", name: "Cụ bà áo dài", emoji: "👵", gender: "nu", age: "gia",
    profession: "Về hưu", scale: 0.92, bodyWidth: 0.96,
    appearance: app("nu", 0, 1, HAIR_PALETTE[5], SKIN_PALETTE[1], [0.45, 0.3, 0.6], [0.95, 0.95, 0.92]),
    hat: "none", accessory: "ao-dai", unlockLevel: 0, desc: "Áo dài tím than, tóc bạc búi, dáng cụ bà phố cổ." },
  { id: "em-be-ban-keo", name: "Em bé bán kẹo", emoji: "🍬", gender: "nu", age: "tre",
    profession: "Bán kẹo", scale: 0.72, bodyWidth: 0.88,
    appearance: app("nu", 0, 0, HAIR_PALETTE[1], SKIN_PALETTE[0], [0.98, 0.8, 0.25], [0.95, 0.55, 0.75]),
    hat: "no-toc", accessory: "khay-keo", unlockLevel: 0, desc: "Khay kẹo mút đủ màu đeo trước ngực." },
  // --- Gangster/giang hồ 2026-12-13 (12 model, unlockLevel trải 1–200) ---
  // Vào CHARACTER_MODELS nên màn chọn nhân vật hiện ngay + NPC pool
  // (npcOutfit/NpcModelBag lọc !glb) tự dùng. Server model_catalog.go đã
  // bổ sung characterModelIDs/unlock + outfitHatIDs + legacyChar nữ khớp.
  { id: "du-con", name: "Du côn đầu phố", emoji: "😎", gender: "nam", age: "truong-thanh",
    profession: "Du côn", scale: 1, bodyWidth: 1.02,
    appearance: app("nam", 1, 2, HAIR_PALETTE[6], SKIN_PALETTE[2], [0.85, 0.2, 0.2], [0.2, 0.2, 0.26]),
    hat: "mu-luoi", accessory: "gay-bong-chay", unlockLevel: 1, desc: "Tóc nhuộm đỏ, mũ lưỡi trai ngược, vác gậy bóng chày." },
  { id: "dan-em", name: "Đàn em", emoji: "🧢", gender: "nam", age: "thieu-nien",
    profession: "Đàn em giang hồ", scale: 0.92, bodyWidth: 0.94,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[2], [0.25, 0.25, 0.3], [0.3, 0.45, 0.8]),
    hat: "mu-luoi", accessory: "xam-tay", unlockLevel: 5, desc: "Nhỏ con lanh lợi, xăm kín hai tay, chạy việc cho đại ca." },
  { id: "bao-ke-cho-dem", name: "Bảo kê chợ đêm", emoji: "🌃", gender: "nam", age: "truong-thanh",
    profession: "Bảo kê chợ đêm", scale: 1.02, bodyWidth: 1.12,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[3], [0.15, 0.15, 0.2], [0.22, 0.22, 0.28]),
    hat: "kinh-den", accessory: "day-chuyen-vang", unlockLevel: 10, desc: "Kính đen, dây chuyền vàng to, canh sạp chợ đêm." },
  { id: "bao-ke", name: "Bảo kê", emoji: "🕶️", gender: "nam", age: "truong-thanh",
    profession: "Bảo kê", scale: 1.04, bodyWidth: 1.18,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[2], [0.18, 0.18, 0.22], [0.2, 0.2, 0.26]),
    hat: "kinh-den", accessory: "ao-da", unlockLevel: 15, desc: "Áo da đen, kính đen, đô con đứng chắn cửa quán." },
  { id: "dan-anh-chi-xam-tro", name: "Dân anh chị xăm trổ", emoji: "🐉", gender: "nam", age: "truong-thanh",
    profession: "Dân anh chị", scale: 1.03, bodyWidth: 1.14,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[3], [0.92, 0.92, 0.9], [0.25, 0.28, 0.38]),
    hat: "kinh-den", accessory: "xam-tay", unlockLevel: 25, desc: "Áo ba lỗ trắng, xăm rồng kín hai tay, kính đen." },
  { id: "nu-giang-ho", name: "Nữ giang hồ", emoji: "💋", gender: "nu", age: "truong-thanh",
    profession: "Nữ giang hồ", scale: 1, bodyWidth: 0.96,
    appearance: app("nu", 2, 0, HAIR_PALETTE[7], SKIN_PALETTE[0], [0.16, 0.14, 0.2], [0.7, 0.18, 0.25]),
    hat: "kinh-den", accessory: "day-chuyen-vang", unlockLevel: 35, desc: "Tóc tím dài, kính đen, dây chuyền vàng, váy đỏ." },
  { id: "tay-dam", name: "Tay đấm", emoji: "🥊", gender: "nam", age: "truong-thanh",
    profession: "Tay đấm", scale: 1.06, bodyWidth: 1.26,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[3], [0.3, 0.32, 0.4], [0.85, 0.2, 0.2]),
    hat: "none", accessory: "gang-tay-vo", unlockLevel: 50, desc: "Cơ bắp cuồn cuộn, găng đấm bốc đỏ, đai đen." },
  { id: "ve-si", name: "Vệ sĩ", emoji: "🛡️", gender: "nam", age: "truong-thanh",
    profession: "Vệ sĩ", scale: 1.07, bodyWidth: 1.16,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[1], [0.95, 0.95, 0.92], [0.16, 0.16, 0.2]),
    hat: "kinh-den", accessory: "vest-den", unlockLevel: 70, desc: "Cao to, vest đen sơ mi trắng, kính đen, tai nghe ngầm." },
  { id: "xa-hoi-den-vest", name: "Xã hội đen vest", emoji: "🤵", gender: "nam", age: "trung-nien",
    profession: "Xã hội đen", scale: 1.03, bodyWidth: 1.1,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[1], [0.95, 0.95, 0.92], [0.14, 0.14, 0.18]),
    hat: "kinh-den", accessory: "vest-den", unlockLevel: 90, desc: "Vest đen cà vạt, kính đen, dây chuyền vàng lấp ló." },
  { id: "sat-thu", name: "Sát thủ", emoji: "🥷", gender: "nam", age: "truong-thanh",
    profession: "Sát thủ", scale: 1.01, bodyWidth: 0.92,
    appearance: app("nam", 1, 2, HAIR_PALETTE[0], SKIN_PALETTE[1], [0.12, 0.12, 0.16], [0.14, 0.14, 0.18]),
    hat: "khau-trang-den", accessory: "dao-gam", unlockLevel: 120, desc: "Đồ đen bó sát, khẩu trang che mặt, dao găm trên tay." },
  { id: "trum-bang", name: "Trùm băng", emoji: "👑", gender: "nam", age: "trung-nien",
    profession: "Trùm băng đảng", scale: 1.05, bodyWidth: 1.2,
    appearance: app("nam", 1, 2, HAIR_PALETTE[4], SKIN_PALETTE[2], [0.95, 0.95, 0.92], [0.14, 0.14, 0.18]),
    hat: "kinh-den", accessory: "vest-den", unlockLevel: 160, desc: "Tóc muối tiêu vuốt ngược, vest đen, kính đen, uy phong." },
  { id: "ong-trum-gia", name: "Ông trùm già", emoji: "🎩", gender: "nam", age: "gia",
    profession: "Ông trùm", scale: 0.94, bodyWidth: 1.06,
    appearance: app("nam", 1, 2, HAIR_PALETTE[5], SKIN_PALETTE[1], [0.2, 0.18, 0.26], [0.18, 0.18, 0.24]),
    hat: "kinh-den", accessory: "day-chuyen-vang", unlockLevel: 200, desc: "Tóc bạc, kính đen, dây chuyền vàng nặng, trùm cuối chợ lớn." },
];

/** Id nhân vật MỚI 2026-12-13 — server-go/model_catalog.go cần bổ sung
 *  characterModelIDs (kèm unlockLevel) + outfitHatIDs (prop mới) +
 *  legacyCharFromOutfit (id nữ) thì người chơi mới chọn/lưu được. */
export const NEW_CHARACTER_MODEL_IDS: string[] = [
  "ca-si-duong-pho", "ca-si-nu", "van-dong-vien", "van-dong-vien-nu", "vo-su",
  "thay-giao", "co-giao", "bac-si", "tho-dien", "ngu-dan", "tho-may",
  "ban-hoa", "ban-ve-so", "dj", "dau-bep-nu", "cu-ba-ao-dai", "em-be-ban-keo",
];
/** PropKind mới 2026-12-13 — server outfitHatIDs cần bổ sung tương tự. */
export const NEW_PROP_KINDS: PropKind[] = [
  "dan-guitar", "micro", "mu-the-thao", "bong-the-thao", "gang-tay-vo",
  "ao-dai", "hop-ve-so", "gio-hoa", "ong-nghe", "ao-blouse",
  "tai-nghe", "day-dien", "luoi-ca", "kim-chi", "khay-keo",
];
/** Gangster/giang hồ 2026-12-13 — server characterModelIDs/unlock +
 *  outfitHatIDs + legacyCharFromOutfit (nu-giang-ho) đã bổ sung khớp. */
export const GANGSTER_CHARACTER_MODEL_IDS: string[] = [
  "du-con", "dan-em", "bao-ke-cho-dem", "bao-ke", "dan-anh-chi-xam-tro",
  "nu-giang-ho", "tay-dam", "ve-si", "xa-hoi-den-vest", "sat-thu",
  "trum-bang", "ong-trum-gia",
];
export const GANGSTER_PROP_KINDS: PropKind[] = [
  "kinh-den", "xam-tay", "day-chuyen-vang", "vest-den",
  "gay-bong-chay", "dao-gam", "ao-da", "khau-trang-den",
];

export const CHARACTER_BY_ID: Record<string, CharacterModelDef> =
  Object.fromEntries(CHARACTER_MODELS.map((m) => [m.id, m]));
export const DEFAULT_CHARACTER_ID = "nu-ban-hang";

/** Lựa chọn ngoại hình lưu trong save + truyền qua presence.
 *  shirt/hair là chỉ số palette (-1 = màu gốc của model). */
export interface OutfitSelection {
  modelId: string;
  shirt: number;
  hair: number;
  hat: PropKind | "";
}

export const DEFAULT_OUTFIT: OutfitSelection = { modelId: DEFAULT_CHARACTER_ID, shirt: -1, hair: -1, hat: "" };

export const PROP_KINDS: PropKind[] = [
  "none", "non-la", "mu-luoi", "mu-bao-hiem", "mu-bao-ve", "mu-cong-an", "mu-dau-bep",
  "khan-ran", "no-toc", "tap-de", "ao-phan-quang", "ca-vat", "ba-lo", "cap-sach",
  "tui-xach", "thung-giao-hang", "gay-chong", "kinh", "dai-lung-nghe",
  ...NEW_PROP_KINDS,
  ...GANGSTER_PROP_KINDS,
];

/** Chuẩn hóa outfit từ save/presence không tin cậy: id lạ -> mặc định,
 *  chỉ số màu kẹp trong palette, mũ lạ -> bỏ. Server Go validate tương tự. */
export function sanitizeOutfit(raw: unknown): OutfitSelection {
  const o = (raw ?? {}) as Partial<OutfitSelection>;
  const modelId = typeof o.modelId === "string" && CHARACTER_BY_ID[o.modelId]
    ? o.modelId : DEFAULT_CHARACTER_ID;
  const idx = (v: unknown, n: number): number =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 && v < n ? Math.floor(v) : -1;
  return {
    modelId,
    shirt: idx(o.shirt, SHIRT_PALETTE.length),
    hair: idx(o.hair, HAIR_PALETTE.length),
    hat: typeof o.hat === "string" && (PROP_KINDS as string[]).includes(o.hat)
      ? (o.hat as PropKind) : "",
  };
}

/** Mã outfit gọn cho presence: "modelId.shirt.hair.hat" (~≤40 ký tự). */
export function encodeOutfit(o: OutfitSelection): string {
  const s = sanitizeOutfit(o);
  return `${s.modelId}.${s.shirt}.${s.hair}.${s.hat}`;
}
export function decodeOutfit(code: unknown): OutfitSelection {
  if (typeof code !== "string") return { ...DEFAULT_OUTFIT };
  const [modelId, shirt, hair, hat] = code.split(".");
  return sanitizeOutfit({ modelId, shirt: Number(shirt), hair: Number(hair), hat: hat ?? "" });
}

/** Appearance cuối cùng của 1 outfit (màu palette ghi đè màu gốc model). */
export function appearanceForOutfit(o: OutfitSelection): { model: CharacterModelDef; appearance: Appearance } {
  const s = sanitizeOutfit(o);
  const model = CHARACTER_BY_ID[s.modelId];
  const appearance: Appearance = { ...model.appearance };
  if (s.shirt >= 0) appearance.shirt = SHIRT_PALETTE[s.shirt];
  if (s.hair >= 0) appearance.hairColor = HAIR_PALETTE[s.hair];
  return { model, appearance };
}

/** Map char cũ 0/1/2 (presence hiện tại) -> outfit, để client cũ/mới lẫn nhau. */
export function outfitFromLegacyChar(char: number): OutfitSelection {
  return { modelId: char === 1 ? "nam-ban-hang" : DEFAULT_CHARACTER_ID, shirt: -1, hair: -1, hat: "" };
}
export function legacyCharFromOutfit(o: OutfitSelection): number {
  return CHARACTER_BY_ID[sanitizeOutfit(o).modelId].gender === "nam" ? 1 : 0;
}

// ---------------- Xe ----------------

export type VehicleKind =
  | "carry" | "bike" | "cub" | "dream" | "moto-so" | "moto-ga" | "moto-con"
  | "bigbike" | "car-nho" | "car-sang" | "car-sieu" | "ban-tai" | "taxi"
  | "xe-buyt" | "xe-tai" | "ba-gac"
  // Traffic/đậu phố mới 2026-12-13 (purchasable=false, server chưa bán):
  | "xe-lam" | "xich-lo" | "cuu-thuong" | "canh-sat" | "xe-kem" | "xe-rac"
  // Xe mới đợt gangster 2026-12-13 (traffic-only, purchasable=false):
  | "moto-ga-the-thao" | "moto-co" | "xe-ba-banh" | "xe-tai-nho"
  | "xe-khach-16" | "car-mui-tran" | "car-dia-hinh" | "xe-dien-mini";

export interface VehicleModelDef {
  id: string;
  name: string;
  emoji: string;
  kind: VehicleKind;
  /** Bậc server (0..10); -1 = traffic-only chưa bán. */
  tier: number;
  purchasable: boolean;
  /** Kích thước [dài x, rộng z, cao y] mét — trục +X là đầu xe. */
  dims: [number, number, number];
  wheelR: number;
  /** Hệ số tốc độ khớp vehicleCatalog server (traffic-only: ước lượng). */
  speedMul: number;
  cargo: number;
  paint: string;
  glb?: string;
  clips?: string[];
  desc: string;
}

export const BIGBIKE_GLB_URL = "assets/models/nhanvatlaixemay_anim.glb";
export const BIGBIKE_GLB_CLIPS = ["Ride", "RideIdle"];

export const VEHICLE_MODELS: VehicleModelDef[] = [
  { id: "ganh-hang", name: "Gánh hàng rong", emoji: "🧺", kind: "carry", tier: 0, purchasable: true,
    dims: [1.5, 0.7, 1.1], wheelR: 0, speedMul: 1.0, cargo: 20, paint: "#c98a4b",
    desc: "Đòn gánh + 2 thúng hàng, đi bộ đẩy theo người." },
  { id: "xe-dap", name: "Xe đạp thồ", emoji: "🚲", kind: "bike", tier: 1, purchasable: true,
    dims: [1.7, 0.55, 1.05], wheelR: 0.34, speedMul: 1.5, cargo: 45, paint: "#2f9e44",
    desc: "Xe đạp thồ giỏ trước, thùng hàng sau." },
  { id: "cub-cu", name: "Xe Cub cũ", emoji: "🛵", kind: "cub", tier: 2, purchasable: true,
    dims: [1.85, 0.6, 1.05], wheelR: 0.3, speedMul: 2.1, cargo: 60, paint: "#1971c2",
    desc: "Cub 50 huyền thoại, yếm trắng, đèn tròn." },
  { id: "dream-cu", name: "Dream cũ", emoji: "🛵", kind: "dream", tier: 3, purchasable: true,
    dims: [1.9, 0.62, 1.08], wheelR: 0.3, speedMul: 2.4, cargo: 70, paint: "#7048e8",
    desc: "Dream Thái tím, tem sọc, baga sau." },
  { id: "xe-so", name: "Xe số Wave", emoji: "🏍️", kind: "moto-so", tier: 4, purchasable: true,
    dims: [1.95, 0.65, 1.1], wheelR: 0.31, speedMul: 2.8, cargo: 85, paint: "#e03131",
    desc: "Wave đỏ, đầu đèn góc cạnh, ống pô bạc." },
  { id: "xe-ga", name: "Xe ga Vision", emoji: "🛵", kind: "moto-ga", tier: 5, purchasable: true,
    dims: [1.9, 0.68, 1.12], wheelR: 0.29, speedMul: 3.1, cargo: 100, paint: "#f5f5f5",
    desc: "Vision trắng, sàn để chân phẳng, cốp to." },
  { id: "con-tay", name: "Xe côn tay Exciter", emoji: "🏍️", kind: "moto-con", tier: 6, purchasable: true,
    dims: [2.05, 0.7, 1.15], wheelR: 0.32, speedMul: 3.6, cargo: 90, paint: "#212529",
    desc: "Exciter đen, đuôi nhọn, lốp to." },
  { id: "phan-khoi-lon", name: "Phân khối lớn (GLB)", emoji: "🏍️", kind: "bigbike", tier: 7, purchasable: true,
    dims: [2.2, 0.8, 1.25], wheelR: 0.34, speedMul: 4.6, cargo: 80, paint: "#e8590c",
    glb: BIGBIKE_GLB_URL, clips: BIGBIKE_GLB_CLIPS,
    desc: "GLB thật kèm người lái Ride/RideIdle; procedural chỉ là fallback khi GLB lỗi/LOD xa." },
  { id: "oto-nho", name: "Ô tô nhỏ Morning", emoji: "🚗", kind: "car-nho", tier: 8, purchasable: true,
    dims: [3.6, 1.6, 1.5], wheelR: 0.31, speedMul: 4.2, cargo: 300, paint: "#ffd43b",
    desc: "Hatchback nhỏ gọn, chở hàng gấp 3 xe máy." },
  { id: "oto-sang", name: "Ô tô sang Mercedes", emoji: "🚙", kind: "car-sang", tier: 9, purchasable: true,
    dims: [4.8, 1.85, 1.45], wheelR: 0.34, speedMul: 5.0, cargo: 350, paint: "#212529",
    desc: "Sedan đen dài, mâm bạc, kính tối." },
  { id: "oto-the-thao", name: "Siêu xe thể thao", emoji: "🏎️", kind: "car-sieu", tier: 10, purchasable: true,
    dims: [4.5, 1.95, 1.15], wheelR: 0.35, speedMul: 6.2, cargo: 200, paint: "#e03131",
    desc: "Siêu xe đỏ thấp, cánh gió sau, đèn LED." },
  // Traffic-only: chạy đường phố/NPC, CHƯA bán cho người chơi (server chưa có catalog).
  { id: "ban-tai", name: "Xe bán tải", emoji: "🛻", kind: "ban-tai", tier: -1, purchasable: false,
    dims: [5.0, 1.9, 1.8], wheelR: 0.38, speedMul: 4.4, cargo: 600, paint: "#868e96",
    desc: "Bán tải thùng hở chở thùng hàng — traffic/NPC." },
  { id: "taxi", name: "Taxi", emoji: "🚕", kind: "taxi", tier: -1, purchasable: false,
    dims: [4.4, 1.75, 1.45], wheelR: 0.32, speedMul: 4.6, cargo: 250, paint: "#ffd43b",
    desc: "Taxi vàng biển nóc — traffic/NPC." },
  { id: "xe-buyt", name: "Xe buýt", emoji: "🚌", kind: "xe-buyt", tier: -1, purchasable: false,
    dims: [9.5, 2.5, 3.0], wheelR: 0.48, speedMul: 3.4, cargo: 0, paint: "#0ca678",
    desc: "Buýt xanh dài, nhiều cửa sổ — traffic làn ngoài." },
  { id: "xe-tai-giao-hang", name: "Xe tải giao hàng", emoji: "🚚", kind: "xe-tai", tier: -1, purchasable: false,
    dims: [6.2, 2.2, 2.8], wheelR: 0.45, speedMul: 3.8, cargo: 1200, paint: "#f5f5f5",
    desc: "Tải thùng trắng giao hàng chợ đầu mối — traffic/NPC." },
  { id: "xe-ba-gac", name: "Xe ba gác", emoji: "🛺", kind: "ba-gac", tier: -1, purchasable: false,
    dims: [2.6, 1.3, 1.3], wheelR: 0.3, speedMul: 2.0, cargo: 400, paint: "#2f9e44",
    desc: "Ba gác máy chở rau củ — traffic/NPC." },
  { id: "xe-lam", name: "Xe lam", emoji: "🛺", kind: "xe-lam", tier: -1, purchasable: false,
    dims: [3.0, 1.4, 1.8], wheelR: 0.3, speedMul: 2.2, cargo: 350, paint: "#1971c2",
    desc: "Xe lam 3 bánh chở khách/chở hàng, thùng sau có mui — traffic/đậu phố." },
  { id: "xich-lo", name: "Xích lô", emoji: "🚲", kind: "xich-lo", tier: -1, purchasable: false,
    dims: [2.4, 1.2, 1.6], wheelR: 0.34, speedMul: 1.4, cargo: 120, paint: "#2f9e44",
    desc: "Xích lô đạp ghế khách phía trước, mui xếp — traffic/đậu phố." },
  { id: "xe-cuu-thuong", name: "Xe cứu thương", emoji: "🚑", kind: "cuu-thuong", tier: -1, purchasable: false,
    dims: [5.2, 2.0, 2.6], wheelR: 0.38, speedMul: 4.8, cargo: 0, paint: "#f5f5f5",
    desc: "Cứu thương trắng sọc đỏ + đèn nóc — traffic hiếm/đậu phố." },
  { id: "xe-canh-sat", name: "Xe cảnh sát", emoji: "🚓", kind: "canh-sat", tier: -1, purchasable: false,
    dims: [4.5, 1.8, 1.5], wheelR: 0.32, speedMul: 5.0, cargo: 0, paint: "#f5f5f5",
    desc: "Xe cảnh sát trắng xanh, đèn xanh-đỏ nóc — traffic hiếm/đậu phố." },
  { id: "xe-kem", name: "Xe kem dạo", emoji: "🍦", kind: "xe-kem", tier: -1, purchasable: false,
    dims: [3.6, 1.7, 2.2], wheelR: 0.32, speedMul: 2.6, cargo: 150, paint: "#f8c8dc",
    desc: "Xe kem hồng cửa sổ bán + ốc quế trên nóc — traffic/đậu phố." },
  { id: "xe-cho-rac", name: "Xe chở rác", emoji: "🚛", kind: "xe-rac", tier: -1, purchasable: false,
    dims: [6.0, 2.2, 2.7], wheelR: 0.45, speedMul: 3.2, cargo: 1500, paint: "#2f9e44",
    desc: "Xe rác xanh thùng ép phía sau — traffic/đậu phố." },
  // Xe mới 2026-12-13: TẤT CẢ traffic-only (purchasable=false, tier=-1) như
  // tiền lệ bán tải/taxi/buýt — muốn người chơi mua phải bổ sung
  // vehicleCatalog + purchasableVehicleIDs phía server trước.
  { id: "xe-tay-ga-the-thao", name: "Tay ga thể thao", emoji: "🛵", kind: "moto-ga-the-thao", tier: -1, purchasable: false,
    dims: [2.05, 0.72, 1.22], wheelR: 0.31, speedMul: 3.8, cargo: 70, paint: "#e03131",
    desc: "Tay ga thể thao đỏ, kính chắn gió cao, đuôi nhọn, pô đôi — traffic/đậu phố, chưa bán." },
  { id: "mo-to-co", name: "Mô tô cổ", emoji: "🏍️", kind: "moto-co", tier: -1, purchasable: false,
    dims: [2.1, 0.72, 1.15], wheelR: 0.33, speedMul: 3.2, cargo: 50, paint: "#5c3d2e",
    desc: "Mô tô cổ đèn tròn to, bình xăng giọt nước, yên da nâu, pô chrome — traffic/đậu phố, chưa bán." },
  { id: "xe-ba-banh-cho-khach", name: "Xe ba bánh chở khách", emoji: "🛺", kind: "xe-ba-banh", tier: -1, purchasable: false,
    dims: [2.9, 1.45, 1.85], wheelR: 0.3, speedMul: 2.3, cargo: 250, paint: "#f08c00",
    desc: "Ba bánh kiểu tuk-tuk: cabin mui cong, ghế khách sau, kính trước — traffic/đậu phố, chưa bán." },
  { id: "xe-tai-nho", name: "Xe tải nhỏ", emoji: "🚚", kind: "xe-tai-nho", tier: -1, purchasable: false,
    dims: [4.6, 1.8, 2.15], wheelR: 0.36, speedMul: 3.9, cargo: 800, paint: "#1971c2",
    desc: "Tải nhỏ 1 tấn thùng bạt xanh giao hàng sạp chợ — traffic/đậu phố, chưa bán." },
  { id: "xe-khach-16-cho", name: "Xe khách 16 chỗ", emoji: "🚐", kind: "xe-khach-16", tier: -1, purchasable: false,
    dims: [5.9, 2.0, 2.65], wheelR: 0.4, speedMul: 4.0, cargo: 400, paint: "#f5f5f5",
    desc: "Xe khách 16 chỗ trắng, dải kính dài, cửa lùa — traffic/đậu phố, chưa bán." },
  { id: "xe-mui-tran", name: "Xe mui trần", emoji: "🚗", kind: "car-mui-tran", tier: -1, purchasable: false,
    dims: [4.4, 1.85, 1.2], wheelR: 0.34, speedMul: 5.4, cargo: 120, paint: "#d6336c",
    desc: "Mui trần hồng không nóc, ghế da lộ thiên, thanh chống lật — traffic/đậu phố, chưa bán." },
  { id: "xe-dia-hinh", name: "Xe địa hình", emoji: "🛻", kind: "car-dia-hinh", tier: -1, purchasable: false,
    dims: [4.7, 2.0, 1.95], wheelR: 0.44, speedMul: 4.3, cargo: 500, paint: "#2b8a3e",
    desc: "SUV địa hình gầm cao, lốp to, giá nóc, lốp dự phòng sau, cản thép — traffic/đậu phố, chưa bán." },
  { id: "xe-dien-mini", name: "Xe điện mini", emoji: "🔋", kind: "xe-dien-mini", tier: -1, purchasable: false,
    dims: [2.9, 1.45, 1.55], wheelR: 0.28, speedMul: 3.3, cargo: 150, paint: "#0ca678",
    desc: "Xe điện mini 2 chỗ hộp vuông, kính lớn, cổng sạc hông, không ống xả — traffic/đậu phố, chưa bán." },
];

/** Id xe MỚI 2026-12-13 (traffic-only): server purchasableVehicleIDs /
 *  vehicleCatalog KHÔNG cần bổ sung chừng nào chưa bán cho người chơi;
 *  muốn bán phải thêm catalog + giá/tier phía server trước. */
export const NEW_VEHICLE_MODEL_IDS: string[] = [
  "xe-lam", "xich-lo", "xe-cuu-thuong", "xe-canh-sat", "xe-kem", "xe-cho-rac",
];
/** Xe mới đợt gangster 2026-12-13 (traffic-only): server purchasableVehicleIDs /
 *  vehicleCatalog KHÔNG cần bổ sung chừng nào chưa bán cho người chơi. */
export const GANGSTER_VEHICLE_MODEL_IDS: string[] = [
  "xe-tay-ga-the-thao", "mo-to-co", "xe-ba-banh-cho-khach", "xe-tai-nho",
  "xe-khach-16-cho", "xe-mui-tran", "xe-dia-hinh", "xe-dien-mini",
];

export const VEHICLE_BY_ID: Record<string, VehicleModelDef> =
  Object.fromEntries(VEHICLE_MODELS.map((m) => [m.id, m]));

/** Trọng số xuất hiện trong giao thông phố (xe máy đông nhất như phố Việt). */
export const TRAFFIC_WEIGHTS: Array<{ id: string; w: number }> = [
  { id: "xe-so", w: 22 }, { id: "xe-ga", w: 20 }, { id: "dream-cu", w: 12 },
  { id: "cub-cu", w: 8 }, { id: "con-tay", w: 8 }, { id: "xe-dap", w: 6 },
  { id: "phan-khoi-lon", w: 3 }, { id: "oto-nho", w: 7 }, { id: "taxi", w: 4 },
  { id: "ban-tai", w: 3 }, { id: "xe-ba-gac", w: 3 }, { id: "xe-tai-giao-hang", w: 2 },
  { id: "oto-sang", w: 1.5 }, { id: "xe-buyt", w: 1 }, { id: "oto-the-thao", w: 0.5 },
  { id: "xe-lam", w: 2 }, { id: "xich-lo", w: 2 }, { id: "xe-kem", w: 1 },
  { id: "xe-cho-rac", w: 1 }, { id: "xe-canh-sat", w: 0.8 }, { id: "xe-cuu-thuong", w: 0.7 },
  { id: "xe-tay-ga-the-thao", w: 4 }, { id: "mo-to-co", w: 1.5 },
  { id: "xe-ba-banh-cho-khach", w: 2 }, { id: "xe-tai-nho", w: 2.5 },
  { id: "xe-khach-16-cho", w: 1.2 }, { id: "xe-mui-tran", w: 0.6 },
  { id: "xe-dia-hinh", w: 1.5 }, { id: "xe-dien-mini", w: 2 },
];

// ---------------- Nhà ----------------

export interface HouseModelDef {
  id: string;
  name: string;
  emoji: string;
  floors: number;
  rooms: number;
  /** Kích thước [rộng x, sâu z, cao 1 tầng y] mét. */
  dims: [number, number, number];
  roof: "phang" | "ngoi" | "cong" | "kinh" | "co-trang";
  wall: string; floor: string; roofColor: string;
  yard: string[];        // kind sân mặc định khi xem mẫu
  interior: string[];    // kind nội thất mẫu (khớp furnitureCatalog server)
  desc: string;
}

/** 7 bậc khớp houseCatalog server (id/floors/rooms). */
export const HOUSE_MODELS: HouseModelDef[] = [
  { id: "phong-tro", name: "Phòng trọ", emoji: "🚪", floors: 1, rooms: 1, dims: [4, 5, 2.8],
    roof: "phang", wall: "#ffe8cc", floor: "#c98a4b", roofColor: "#868e96",
    yard: [], interior: ["giuong", "ban", "quat"], desc: "Phòng trọ nhỏ, giường + bàn + quạt." },
  { id: "nha-cap-4", name: "Nhà cấp 4", emoji: "🏠", floors: 1, rooms: 3, dims: [7, 6, 3.1],
    roof: "ngoi", wall: "#fff3e0", floor: "#d9a05b", roofColor: "#b23c14",
    yard: ["rao", "cay-san"], interior: ["giuong", "ban", "ghe", "tivi", "ban-tho"],
    desc: "Nhà cấp 4 mái ngói đỏ, sân rào cây xanh." },
  { id: "nha-pho", name: "Nhà phố", emoji: "🏘️", floors: 3, rooms: 5, dims: [5, 7, 3.0],
    roof: "phang", wall: "#e7f5ff", floor: "#b08968", roofColor: "#495057",
    yard: ["cong"], interior: ["sofa", "tivi", "ban", "bep", "tu", "may-lanh"],
    desc: "Nhà phố 3 tầng hẹp ngang, ban công, cổng sắt." },
  { id: "san-vuon", name: "Nhà sân vườn", emoji: "🌳", floors: 2, rooms: 6, dims: [9, 8, 3.1],
    roof: "ngoi", wall: "#ebfbee", floor: "#c98a4b", roofColor: "#2b8a3e",
    yard: ["cong", "rao", "cay-san", "den-san", "gara"], interior: ["sofa", "ban", "bep", "giuong", "be-ca"],
    desc: "Nhà 2 tầng sân vườn rộng, gara, đèn sân." },
  { id: "biet-thu", name: "Biệt thự", emoji: "🏡", floors: 3, rooms: 10, dims: [12, 10, 3.3],
    roof: "cong", wall: "#fff9db", floor: "#e6ccb2", roofColor: "#7048e8",
    yard: ["cong", "rao", "cay-san", "den-san", "gara", "ho-boi"],
    interior: ["sofa", "dan", "tivi", "ban", "bep", "tu", "tranh"],
    desc: "Biệt thự 3 tầng, hồ bơi mini, đàn piano." },
  { id: "co-trang", name: "Dinh thự cổ trang", emoji: "🏯", floors: 3, rooms: 12, dims: [13, 10, 3.2],
    roof: "co-trang", wall: "#f8f0dc", floor: "#8d6e63", roofColor: "#7f1d1d",
    yard: ["cong", "rao", "cay-san", "den-san"], interior: ["ban-tho", "ban", "ghe", "tranh", "den"],
    desc: "Mái cong cổ trang, đèn lồng, bàn thờ." },
  { id: "penthouse", name: "Penthouse hiện đại", emoji: "🌆", floors: 1, rooms: 8, dims: [12, 9, 3.6],
    roof: "kinh", wall: "#e7f5ff", floor: "#ced4da", roofColor: "#1971c2",
    yard: ["san-thuong", "ho-boi"], interior: ["sofa", "tivi", "dan", "be-ca", "may-lanh"],
    desc: "Penthouse kính toàn cảnh, sân thượng hồ bơi." },
];

export const HOUSE_BY_ID: Record<string, HouseModelDef> =
  Object.fromEntries(HOUSE_MODELS.map((m) => [m.id, m]));

// ---------------- Biến thể NPC / traffic xác định theo seed ----------------

/** Hash chuỗi/số -> [0,1) ổn định (cùng seed = cùng model mọi máy). */
export function seedRand(seed: string | number, salt = 0): number {
  let h = 2166136261 ^ (salt * 16777619);
  const s = String(seed);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822519);
  h ^= h >>> 13; h = Math.imul(h, 3266489917);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Outfit NPC theo seed: model nghề + màu áo/tóc biến thể, không trùng loạt
 *  khi seed khác nhau. excludeGlb: NPC không dùng GLB nhân vật chính. */
export function npcOutfit(seed: string | number): OutfitSelection {
  const pool = CHARACTER_MODELS.filter((m) => !m.glb);
  const model = pool[Math.floor(seedRand(seed, 1) * pool.length)];
  return {
    modelId: model.id,
    shirt: Math.floor(seedRand(seed, 2) * SHIRT_PALETTE.length),
    hair: Math.floor(seedRand(seed, 3) * HAIR_PALETTE.length),
    hat: "",
  };
}

/** Túi rút model NPC không lặp: rút hết catalog mới lặp lại (shuffle-bag),
 *  tránh cảnh 10 NPC cùng 1 model/màu đứng cạnh nhau. */
export class NpcModelBag {
  private bag: OutfitSelection[] = [];
  private seq = 0;
  constructor(private seed: string | number = "npc") {}
  next(): OutfitSelection {
    if (this.bag.length === 0) {
      const pool = CHARACTER_MODELS.filter((m) => !m.glb);
      this.bag = pool.map((m, i) => ({
        modelId: m.id,
        shirt: Math.floor(seedRand(`${this.seed}:${this.seq}:${m.id}`, i) * SHIRT_PALETTE.length),
        hair: Math.floor(seedRand(`${this.seed}:${this.seq}:h:${m.id}`, i) * HAIR_PALETTE.length),
        hat: "" as const,
      }));
      // Xáo trộn xác định theo seq (Fisher-Yates với seedRand).
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(seedRand(`${this.seed}:${this.seq}:s`, i) * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
      this.seq++;
    }
    return this.bag.pop()!;
  }
}

/** Xe giao thông theo seed + màu sơn + biển số VN giả lập (59-X1 123.45). */
export function trafficVehicle(seed: string | number): { modelId: string; paint: string; plate: string } {
  const total = TRAFFIC_WEIGHTS.reduce((a, t) => a + t.w, 0);
  let r = seedRand(seed, 7) * total;
  let modelId = TRAFFIC_WEIGHTS[0].id;
  for (const t of TRAFFIC_WEIGHTS) { r -= t.w; if (r <= 0) { modelId = t.id; break; } }
  const paint = PAINT_PALETTE[Math.floor(seedRand(seed, 8) * PAINT_PALETTE.length)];
  const series = ["59-X1", "59-Y2", "51-H3", "60-A1", "61-B2"][Math.floor(seedRand(seed, 9) * 5)];
  const num = 10000 + Math.floor(seedRand(seed, 10) * 89999);
  const plate = `${series} ${Math.floor(num / 100)}.${String(num % 100).padStart(2, "0")}`;
  return { modelId, paint, plate };
}

// ---------------- LOD ----------------

export interface LodPolicy {
  level: 0 | 1 | 2;       // 0 gần đầy đủ, 1 xa gọn, 2 ẩn
  detail: boolean;        // mắt/má/phụ kiện nhỏ/biển số
  shadow: boolean;
  animEveryFrames: number; // cập nhật anim mỗi N frame
}

/** LOD theo khoảng cách camera + mật độ đám đông: đông người thì rút
 *  ngưỡng gần lại để giữ FPS (khớp tinh thần LOD remotes hiện tại). */
export function lodForDistance(dist: number, crowd = 0): LodPolicy {
  const near = crowd > 24 ? 11 : crowd > 12 ? 15 : 20;
  const far = crowd > 24 ? 30 : 42;
  if (dist <= near) return { level: 0, detail: true, shadow: true, animEveryFrames: 1 };
  if (dist <= far) return { level: 1, detail: false, shadow: false, animEveryFrames: crowd > 16 ? 3 : 2 };
  return { level: 2, detail: false, shadow: false, animEveryFrames: 6 };
}

/** Mã presence xe đang lái: "modelId.#rrggbb" (rỗng = đi bộ). Server
 *  sanitize cùng luật trong model_catalog.go. */
export function encodeVehicleCode(modelId: string, paint?: string): string {
  if (!VEHICLE_BY_ID[modelId]) return "";
  const hex = paint && /^#[0-9a-fA-F]{6}$/.test(paint) ? paint.toLowerCase() : "#e03131";
  return `${modelId}.${hex}`;
}
export function decodeVehicleCode(code: string | undefined | null):
  { modelId: string; paint: string } | null {
  if (!code) return null;
  const [modelId, paint] = code.split(".");
  if (!VEHICLE_BY_ID[modelId]) return null;
  return { modelId, paint: paint && /^#[0-9a-fA-F]{6}$/.test(paint) ? paint : "#e03131" };
}
