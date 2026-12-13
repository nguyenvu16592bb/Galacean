/**
 * mapgame/city-pro.js — CLIENT 3D CITY PRO (file mới, không sửa file cũ).
 * Trang phố 3D như index/place/district: 15 khu Hàng Rong/Ẩm Thực/Thời
 * Trang/Gia Dụng/Hoa/Cá/Chợ Đầu Mối/Thương Mại/Dân Cư/Quảng Trường/Vui
 * Chơi/Sự Kiện/Bến Xe/Công Viên/VIP — chuyển khu bằng cổng 2 đầu phố +
 * bản đồ chọn khu, mỗi khu kiến trúc/màu/biển hiệu/NPC nghề/sản phẩm/đạo
 * cụ procedural chibi riêng, sạp 3D tùy chỉnh theo state server, NPC
 * khách AI đi dạo/tìm sạp/xem/hỏi/so giá/mua/từ chối/đánh giá (bong
 * bóng thoại), xe chạy + xe đậu, thú cưng đi theo, người chơi online
 * thấy nhau (presence area city-<khu>) + click tương tác (interact-core),
 * top bar gọn, chat ẩn mặc định, icon phải thu gọn trừ BÁN luôn hiện,
 * joystick + click di chuyển + va chạm, thời tiết/ngày đêm (nắng/mây/
 * mưa/sương, đèn/biển sáng tối, đường ướt), sự kiện/chợ đêm trang trí,
 * Build Mode đặt/xoay/phóng/xóa/undo/redo xem trước, panel sạp/kinh
 * doanh/nhân viên/sự kiện/nhiệm vụ/xếp hạng/giao hàng/chế biến/cộng đồng.
 * Server: module city_pro.go, actions tiền tố ct* qua online.social().
 * Graceful offline: server chưa có ct* / mất mạng -> báo rõ bằng banner,
 * vẫn đi dạo 3D + build local (localStorage), KHÔNG giả tiền/giao dịch.
 */
import { Camera, Color, MeshRenderer, Ray, Script, Vector2, Vector3, WebGLEngine } from "@galacean/engine";
import { store, online, fmt, esc, toast, pageHref, connectOnline, $,
  myTitle, titleLabelHtml, titleById, titleForLevel, titleTier,
  openInteractPlayer, refreshCash } from "./common.js";
import { nearestRemoteAt } from "./interact-core.js";
import { installTouchButtons } from "./touch-buttons.js";
installTouchButtons();
import { buildAura } from "../dist/world/aura.js";
import { GOODS, GOOD_BY_ID } from "../dist/data/catalog.js";
import { applyFashion, setAnim, updateAnim, box, ball, cyl, cone }
  from "../dist/world/character.js";
import { NpcModelBag, decodeOutfit, outfitFromLegacyChar, sanitizeOutfit }
  from "../dist/world/model-catalog.js";
import { TrafficSystem, buildCharacterModel, buildVehicleModel }
  from "../dist/world/model-builder.js";
import { buildPetFromCode } from "../dist/world/pet-builder.js";
import { PET_BY_ID } from "../dist/world/pet-catalog.js";
import { setupSkyAndLight } from "../dist/world/scene.js";
import { moveWithCollision, nearestFreePoint, steerTarget, ACTOR_RADIUS }
  from "../dist/world/collision.js";

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const SLOT_XS = [-20, -12, -4, 4, 12, 20];
const STALL_Z = -1.9;
const BUILD_KEY = "hangrong.citypro.build.v1";

// Sản phẩm riêng từng khu ngoài catalog chung (hiển thị 3D + panel).
const EXTRA_PRODUCTS = {
  "ct-hoa-hong": { id: "ct-hoa-hong", name: "Hoa hồng Đà Lạt", emoji: "🌹", color: [0.92, 0.25, 0.35], price: 45000 },
  "ct-hoa-cuc": { id: "ct-hoa-cuc", name: "Cúc vàng", emoji: "🌼", color: [0.98, 0.82, 0.25], price: 30000 },
  "ct-lan-ho-diep": { id: "ct-lan-ho-diep", name: "Lan hồ điệp", emoji: "🪷", color: [0.9, 0.5, 0.85], price: 250000 },
  "ct-ca-ro": { id: "ct-ca-ro", name: "Cá rô đồng", emoji: "🐟", color: [0.55, 0.7, 0.85], price: 60000 },
  "ct-ca-loc": { id: "ct-ca-loc", name: "Cá lóc nướng", emoji: "🐠", color: [0.4, 0.6, 0.75], price: 90000 },
  "ct-tom-su": { id: "ct-tom-su", name: "Tôm sú", emoji: "🦐", color: [0.98, 0.55, 0.4], price: 180000 },
  "noi-com": { id: "noi-com", name: "Nồi cơm điện", emoji: "🍚", color: [0.92, 0.92, 0.95], price: 650000 },
  "quat-may": { id: "quat-may", name: "Quạt máy", emoji: "🌀", color: [0.6, 0.85, 0.95], price: 450000 },
  "den-ban": { id: "den-ban", name: "Đèn bàn", emoji: "💡", color: [0.98, 0.85, 0.4], price: 220000 },
  "ve-xe": { id: "ve-xe", name: "Vé xe khách", emoji: "🎫", color: [0.95, 0.7, 0.3], price: 150000 },
  "do-choi-vip": { id: "do-choi-vip", name: "Hộp quà VIP", emoji: "🎁", color: [0.85, 0.65, 0.2], price: 999000 },
  "ct-cua-bien": { id: "ct-cua-bien", name: "Cua biển", emoji: "🦀", color: [0.92, 0.45, 0.3], price: 300000 },
  "ct-dong-ho": { id: "ct-dong-ho", name: "Đồng hồ đeo tay", emoji: "⌚", color: [0.85, 0.7, 0.3], price: 650000 },
  "ct-ao-dai": { id: "ct-ao-dai", name: "Áo dài", emoji: "🥻", color: [0.9, 0.4, 0.55], price: 500000 },
  "ct-rau-muong": { id: "ct-rau-muong", name: "Rau muống", emoji: "🥬", color: [0.4, 0.8, 0.4], price: 9000 },
  "ct-bap-cai": { id: "ct-bap-cai", name: "Bắp cải", emoji: "🥦", color: [0.55, 0.85, 0.5], price: 11000 },
  "ct-khoai-lang": { id: "ct-khoai-lang", name: "Khoai lang", emoji: "🍠", color: [0.85, 0.55, 0.4], price: 10000 },
};
const productOf = (id) => GOOD_BY_ID[id] ?? EXTRA_PRODUCTS[id] ??
  { id, name: id, emoji: "🛍️", color: [0.9, 0.6, 0.35], price: 50000 };

// ---------------- 15 khu ----------------
// arch: kiểu kiến trúc/đạo cụ riêng. npcs: [tên, model, câu thoại].
const DISTRICTS = [
  { id: "hang-rong", name: "Khu Hàng Rong", emoji: "🧺", arch: "shophouse",
    desc: "Phố hàng rong gốc: nhà ống vàng kem, gánh hàng, sạp vỉa hè đông vui.",
    sky: [0.55, 0.78, 0.97], ground: [0.9, 0.83, 0.7], accent: [0.92, 0.42, 0.2],
    palette: [[0.98, 0.85, 0.55], [0.96, 0.75, 0.5], [0.85, 0.92, 0.8], [0.98, 0.8, 0.7]],
    goods: ["banh-mi", "tra-da", "kem-chuoi", "bap-luoc", "xoi"],
    vehicles: ["xe-ba-gac", "cub-cu", "xich-lo"],
    npcs: [["Cô Sáu gánh hàng", "ganh-hang", "Gánh hàng rong nuôi cả nhà, bán rẻ mà đông khách quen."],
      ["Chú Ba vé số", "ban-ve-so", "Vé số chiều xổ, mua một tờ lấy lộc con ơi!"],
      ["Bà Tư trà đá", "ba-gia", "Trà đá 3 ngàn, ngồi tám chuyện cả buổi cũng được."]] },
  { id: "am-thuc", name: "Phố Ẩm Thực", emoji: "🍜", arch: "food",
    desc: "Bàn ghế nhựa, bếp khói nghi ngút, hủ tiếu gõ thơm nức cả phố.",
    sky: [0.98, 0.68, 0.45], ground: [0.92, 0.78, 0.62], accent: [0.9, 0.32, 0.25],
    palette: [[0.98, 0.8, 0.6], [0.95, 0.65, 0.5], [0.9, 0.85, 0.65], [0.85, 0.7, 0.6]],
    goods: ["hu-tieu", "banh-trang-tron", "che-dau-xanh", "sinh-to-bo", "banh-flan"],
    vehicles: ["xe-ga", "dream-cu", "xe-kem"],
    npcs: [["Anh Đầu Bếp", "dau-bep", "Nước lèo ninh 8 tiếng, ăn một tô là ghiền!"],
      ["Chị Loan hủ tiếu", "nu-noi-tro", "Ghế nhựa xanh đỏ là linh hồn phố ẩm thực."],
      ["Bé Trâm sinh tố", "be-gai", "Sinh tố bơ béo mịn, uống là mát cả người!"]] },
  { id: "thoi-trang", name: "Phố Thời Trang", emoji: "👗", arch: "fashion",
    desc: "Sào quần áo, ma-nơ-canh, gương soi, biển neon hồng tím rực rỡ.",
    sky: [0.72, 0.62, 0.96], ground: [0.88, 0.8, 0.88], accent: [0.9, 0.4, 0.7],
    palette: [[0.95, 0.82, 0.9], [0.85, 0.8, 0.98], [0.98, 0.88, 0.75], [0.8, 0.92, 0.95]],
    goods: ["ao-thun", "quan-short", "tui-xach", "kinh-mat", "mu-luoi-trai"],
    vehicles: ["xe-tay-ga-the-thao", "oto-nho", "xe-ga"],
    npcs: [["Chị May đo", "tho-may", "May đo vừa người, mặc lên là tự tin hẳn."],
      ["Bạn Vy fashion", "sinh-vien-nu", "Mẫu mới về mỗi tuần, chậm là hết size đẹp!"],
      ["Anh Kính mát", "doanh-nhan-nam", "Kính mát xịn đeo vào ngầu hẳn ra."]] },
  { id: "gia-dung", name: "Khu Gia Dụng", emoji: "🏠", arch: "household",
    desc: "Đồ điện gia dụng, nồi niêu xoong chảo, quạt máy chạy vù vù.",
    sky: [0.6, 0.8, 0.94], ground: [0.78, 0.82, 0.85], accent: [0.2, 0.6, 0.85],
    palette: [[0.85, 0.9, 0.97], [0.9, 0.92, 0.88], [0.8, 0.88, 0.95], [0.93, 0.9, 0.82]],
    goods: ["mu-luoi-trai", "kinh-mat", "tui-xach", "do-choi", "ct-dong-ho"],
    vehicles: ["xe-tai-giao-hang", "ban-tai", "xe-so"],
    npcs: [["Chú Điện máy", "tho-dien", "Bảo hành 2 năm, hư là đổi mới liền!"],
      ["Cô Nội trợ", "nu-noi-tro", "Nồi cơm này nấu cơm dẻo thơm lắm con."],
      ["Anh Giao hàng", "shipper", "Đồ gia dụng nặng, để anh chở tận nhà cho."]] },
  { id: "hoa", name: "Chợ Hoa", emoji: "🌸", arch: "flower",
    desc: "Hoa tươi muôn màu, chậu cây cảnh, hương thơm ngào ngạt cả khu.",
    sky: [0.65, 0.85, 0.95], ground: [0.82, 0.9, 0.72], accent: [0.95, 0.45, 0.6],
    palette: [[0.98, 0.9, 0.85], [0.9, 0.95, 0.82], [0.98, 0.85, 0.88], [0.88, 0.92, 0.98]],
    goods: ["hoa-tuoi", "ct-hoa-hong", "ct-hoa-cuc", "ct-lan-ho-diep"],
    vehicles: ["xe-dap", "xe-ba-gac", "xe-ga"],
    npcs: [["Chị Hoa tươi", "ban-hoa", "Hoa cắt sáng nay, để 3 ngày vẫn tươi rói."],
      ["Ông Cây cảnh", "ong-gia", "Chậu lan này chăm khéo là nở quanh năm."],
      ["Bé Na bó hoa", "be-gai", "Bó hoa tặng mẹ là mẹ cười cả ngày luôn!"]] },
  { id: "ca", name: "Chợ Cá", emoji: "🐟", arch: "fish",
    desc: "Thùng đá lạnh, cá tôm tươi rói, cân treo lủng lẳng, mùi biển mặn.",
    sky: [0.5, 0.78, 0.96], ground: [0.7, 0.82, 0.88], accent: [0.15, 0.55, 0.8],
    palette: [[0.82, 0.9, 0.97], [0.9, 0.95, 0.95], [0.78, 0.88, 0.92], [0.92, 0.9, 0.8]],
    goods: ["ct-ca-ro", "ct-ca-loc", "ct-tom-su", "ct-cua-bien"],
    vehicles: ["xe-ba-gac", "xe-tai-giao-hang", "xich-lo"],
    npcs: [["Chú Ngư dân", "ngu-dan", "Cá mới lên bờ lúc tờ mờ sáng, tươi rói!"],
      ["Cô Bảy cá tôm", "nu-noi-tro", "Tôm sú nhảy tanh tách, mua về hấp là hết sảy."],
      ["Anh Bốc xếp", "cong-nhan-nam", "Thùng cá nặng trịch, phụ một tay đi bà con!"]] },
  { id: "cho-dau-moi", name: "Chợ Đầu Mối", emoji: "📦", arch: "wholesale",
    desc: "Kho hàng san sát, thùng chất cao, thương lái mua sỉ từ 3 giờ sáng.",
    sky: [0.98, 0.75, 0.5], ground: [0.9, 0.8, 0.62], accent: [0.92, 0.42, 0.2],
    palette: [[0.95, 0.85, 0.62], [0.9, 0.78, 0.58], [0.85, 0.82, 0.7], [0.93, 0.8, 0.66]],
    goods: ["banh-mi", "xoai-cat", "ca-chua", "trung-ga", "mi-goi"],
    vehicles: ["xe-tai-giao-hang", "ban-tai", "xe-lam"],
    npcs: [["Anh Thương lái", "nam-tai-xe", "Mua sỉ giá thương lái, chậm là hết hàng đẹp."],
      ["Chú Ba bốc xếp", "cong-nhan-nam", "Khuân hàng cả buổi, tranh thủ ăn bánh mì."],
      ["Cô Sáu sạp rau", "nu-noi-tro", "Rau mới cắt, lấy sỉ cô để giá mềm cho."]] },
  { id: "thuong-mai", name: "Khu Thương Mại", emoji: "🏢", arch: "mall",
    desc: "Trung tâm thương mại kính sáng, biển hiệu lớn, khách văn phòng tấp nập.",
    sky: [0.55, 0.75, 0.98], ground: [0.8, 0.84, 0.9], accent: [0.2, 0.5, 0.95],
    palette: [[0.85, 0.9, 0.98], [0.92, 0.94, 0.97], [0.8, 0.88, 0.96], [0.9, 0.9, 0.85]],
    goods: ["ca-phe", "tui-xach", "kinh-mat", "ao-thun", "giay-the-thao"],
    vehicles: ["taxi", "oto-sang", "oto-nho"],
    npcs: [["Chị Văn phòng", "van-phong-nu", "Giờ nghỉ trưa là cả khu đổ ra mua cà phê."],
      ["Anh Doanh nhân", "doanh-nhan-nam", "Mặt bằng khu này đắt nhưng khách chịu chi."],
      ["Bảo vệ mall", "bao-ve-nam", "Xe để đúng ô nhé anh chị, camera khắp nơi."]] },
  { id: "dan-cu", name: "Khu Dân Cư", emoji: "🏘️", arch: "residential",
    desc: "Nhà dân ấm cúng, sân chơi nhỏ, bà con hàng xóm thân tình.",
    sky: [0.62, 0.84, 0.96], ground: [0.85, 0.88, 0.75], accent: [0.35, 0.75, 0.45],
    palette: [[0.98, 0.92, 0.8], [0.9, 0.95, 0.85], [0.98, 0.88, 0.78], [0.88, 0.92, 0.98]],
    goods: ["trung-ga", "mi-goi", "tra-da", "bap-luoc", "xoai-cat"],
    vehicles: ["xe-dap", "cub-cu", "xe-so"],
    npcs: [["Bà Năm hàng xóm", "cu-ba-ao-dai", "Khu này yên bình, tối bà con ra sân hóng mát."],
      ["Chú Tư sửa xe", "tho-sua-xe", "Xe hư ghé chú, sửa nhanh giá xóm giềng."],
      ["Bé Tí đá bóng", "be-trai", "Chiều nào tụi con cũng đá bóng ở sân này!"]] },
  { id: "quang-truong", name: "Quảng Trường", emoji: "⛲", arch: "plaza",
    desc: "Đài phun nước, tượng đài, cờ bay, sân rộng cho lễ hội thành phố.",
    sky: [0.5, 0.78, 0.98], ground: [0.88, 0.86, 0.8], accent: [0.85, 0.3, 0.3],
    palette: [[0.95, 0.92, 0.85], [0.9, 0.9, 0.88], [0.98, 0.9, 0.78], [0.88, 0.92, 0.95]],
    goods: ["kem-chuoi", "nuoc-cam", "do-choi", "hoa-tuoi"],
    vehicles: ["xe-kem", "xe-dap", "taxi"],
    npcs: [["Anh Nhạc sĩ", "ca-si-duong-pho", "Chiều cuối tuần có biểu diễn ở quảng trường."],
      ["Cô Thu kem chuối", "nu-noi-tro", "Đi dạo quảng trường ăn kem là hết ý."],
      ["Bạn Vy chụp hình", "sinh-vien-nu", "Góc đài phun nước chụp hình đẹp nhất khu!"]] },
  { id: "vui-choi", name: "Khu Vui Chơi", emoji: "🎡", arch: "play",
    desc: "Vòng quay, bóng bay, trò chơi hội chợ, trẻ con cười vang cả khu.",
    sky: [0.6, 0.82, 0.98], ground: [0.95, 0.85, 0.75], accent: [0.95, 0.55, 0.25],
    palette: [[0.98, 0.88, 0.75], [0.95, 0.82, 0.88], [0.85, 0.92, 0.98], [0.92, 0.95, 0.8]],
    goods: ["do-choi", "kem-chuoi", "banh-flan", "nuoc-cam"],
    vehicles: ["xe-kem", "xe-dap", "xe-ga"],
    npcs: [["Anh DJ hội chợ", "dj", "Nhạc lên là cả khu nhún nhảy theo!"],
      ["Bé Kẹo bán lẻ", "em-be-ban-keo", "Kẹo ngọt đây, mua ủng hộ em với!"],
      ["Chú Vòng quay", "cong-nhan-nam", "Vòng quay chậm thôi, ngắm cả thành phố."]] },
  { id: "su-kien", name: "Khu Sự Kiện", emoji: "🎪", arch: "event",
    desc: "Sân khấu lớn, đèn lồng chợ đêm, cổng chào sự kiện quanh năm.",
    sky: [0.35, 0.4, 0.75], ground: [0.82, 0.78, 0.85], accent: [0.95, 0.6, 0.2],
    palette: [[0.9, 0.82, 0.92], [0.85, 0.8, 0.95], [0.95, 0.85, 0.75], [0.8, 0.88, 0.95]],
    goods: ["banh-trang-tron", "che-dau-xanh", "do-choi", "hoa-tuoi"],
    vehicles: ["xe-buyt", "taxi", "xe-ga"],
    npcs: [["Chị Ca sĩ", "ca-si-nu", "Tối nay sân khấu chính có show lớn đó!"],
      ["Anh Bảo kê chợ đêm", "bao-ke-cho-dem", "Chợ đêm đông nhưng trật tự, cứ yên tâm bán."],
      ["Cô Đèn lồng", "ban-hoa", "Đèn lồng thắp lên là khách kéo tới chụp hình."]] },
  { id: "ben-xe", name: "Bến Xe", emoji: "🚌", arch: "bus",
    desc: "Xe khách ra vào liên tục, hành khách vội vàng mua đồ ăn mang theo.",
    sky: [0.6, 0.75, 0.92], ground: [0.75, 0.78, 0.82], accent: [0.25, 0.65, 0.85],
    palette: [[0.88, 0.9, 0.94], [0.92, 0.88, 0.8], [0.85, 0.9, 0.92], [0.9, 0.85, 0.82]],
    goods: ["banh-mi", "xoi", "nuoc-mia", "trung-ga", "tra-da"],
    vehicles: ["xe-buyt", "taxi", "xe-lam"],
    npcs: [["Bác Tài xế", "nam-tai-xe", "Xe sắp chạy, bà con lên xe ổn định chỗ ngồi!"],
      ["Chị Sen xôi gà", "nu-noi-tro", "Xôi gói lá chuối mang lên xe ăn là chuẩn."],
      ["Anh Xe ôm", "shipper", "Xuống xe cần đi đâu cứ gọi anh, giá mềm."]] },
  { id: "cong-vien", name: "Công Viên", emoji: "🌳", arch: "park",
    desc: "Cây xanh, hồ nước, thú cưng chơi đùa, câu cá, tập dưỡng sinh.",
    sky: [0.5, 0.82, 0.96], ground: [0.55, 0.85, 0.5], accent: [0.25, 0.7, 0.4],
    palette: [[0.9, 0.95, 0.85], [0.85, 0.92, 0.8], [0.95, 0.92, 0.82], [0.88, 0.95, 0.9]],
    goods: ["kem-chuoi", "nuoc-cam", "hoa-tuoi", "banh-flan"],
    vehicles: ["xe-dap", "xe-kem"],
    npcs: [["Ông Năm câu cá", "ngu-dan", "Hồ công viên cá rô nhiều, ngồi buổi là đầy giỏ."],
      ["Cô Ba dưỡng sinh", "ba-gia", "Sáng nào cũng ra tập, khỏe người lắm con."],
      ["Bạn Vy chạy bộ", "van-dong-vien-nu", "Chạy 5 vòng quanh hồ là đủ bài hôm nay."]] },
  { id: "vip", name: "Khu VIP", emoji: "👑", arch: "vip",
    desc: "Biệt thự sang, xe hơi bóng loáng, hàng hiệu giá trên trời.",
    sky: [0.45, 0.55, 0.9], ground: [0.85, 0.82, 0.75], accent: [0.9, 0.72, 0.25],
    palette: [[0.97, 0.94, 0.85], [0.94, 0.9, 0.8], [0.9, 0.9, 0.95], [0.96, 0.92, 0.88]],
    goods: ["ct-dong-ho", "tui-xach", "giay-the-thao", "ct-lan-ho-diep", "ct-ao-dai"],
    vehicles: ["oto-sang", "oto-the-thao", "taxi"],
    npcs: [["Chị Doanh nhân", "doanh-nhan-nu", "Khu VIP khách ít nhưng một đơn bằng cả ngày phố."],
      ["Anh Vệ sĩ", "ve-si", "Khu vực VIP, anh chị vui lòng giữ trật tự."],
      ["Ông Chủ lớn", "ong-trum-gia", "Làm ăn lớn phải có mặt bằng xứng tầm."]] },
];
const DISTRICT_BY_ID = Object.fromEntries(DISTRICTS.map((d) => [d.id, d]));
const STALL_STYLES = [
  { id: "do", name: "Đỏ", color: [0.92, 0.32, 0.28] },
  { id: "xanh", name: "Xanh", color: [0.3, 0.7, 0.95] },
  { id: "vang", name: "Vàng kim", color: [0.98, 0.8, 0.25] },
  { id: "hong", name: "Hồng phấn", color: [0.98, 0.6, 0.75] },
  { id: "tim", name: "Tím neon", color: [0.75, 0.45, 0.95] },
  { id: "trang", name: "Trắng", color: [0.96, 0.96, 0.94] },
  { id: "den", name: "Đen sang", color: [0.25, 0.25, 0.3] },
];
const STALL_KINDS = [
  { id: "rau", name: "Sạp Rau Củ", emoji: "🥬" }, { id: "an", name: "Sạp Ăn Uống", emoji: "🍜" },
  { id: "hoa", name: "Sạp Hoa", emoji: "💐" }, { id: "quan-ao", name: "Sạp Quần Áo", emoji: "👕" },
  { id: "ca", name: "Sạp Cá Tươi", emoji: "🐟" }, { id: "phu-kien", name: "Sạp Phụ Kiện", emoji: "👜" },
];
const DISTRICT_FOCUS = { "hang-rong": "an", "am-thuc": "an", "thoi-trang": "quan-ao",
  "gia-dung": "phu-kien", hoa: "hoa", ca: "ca", "cho-dau-moi": "rau", "thuong-mai": "phu-kien",
  "dan-cu": "rau", "quang-truong": "an", "vui-choi": "an", "su-kien": "an",
  "ben-xe": "an", "cong-vien": "hoa", vip: "phu-kien" };
// Biên khu phía server (city_pro.go ctDistrictList) để map tọa độ phố
// local (-28..28) <-> tọa độ server (khu 100x100, đường chữ thập ở tâm).
const DISTRICT_BOUNDS = { "hang-rong": [0, 0], "am-thuc": [120, 0], "thoi-trang": [240, 0],
  "gia-dung": [360, 0], hoa: [480, 0], ca: [0, 120], "cho-dau-moi": [120, 120],
  "thuong-mai": [240, 120], "dan-cu": [360, 120], "quang-truong": [480, 120],
  "vui-choi": [0, 240], "su-kien": [120, 240], "ben-xe": [240, 240],
  "cong-vien": [360, 240], vip: [480, 240] };
const boundsOf = (id) => DISTRICT_BOUNDS[id] ?? [0, 0];
/** Ô sạp local -> vị trí server hợp lệ (dải phố tránh đường chữ thập). */
function slotServerPos(districtId, slot) {
  const [minX, minZ] = boundsOf(districtId);
  return { x: minX + [30, 36, 42, 58, 64, 70][clamp(slot, 0, 5)], z: minZ + 64 };
}
/** Tọa độ server của sạp -> x local trên phố (hàng sạp cố định). */
function stallLocalX(districtId, serverX) {
  const [minX] = boundsOf(districtId);
  return clamp(((serverX - minX) - 50) * 0.72, -24, 24);
}
/** Vật build local <-> server (ánh xạ từng đoạn tránh đường/spawn). */
function buildServerPos(districtId, x, z) {
  const [minX, minZ] = boundsOf(districtId);
  const sx = x < 0 ? minX + 28 + ((x + 28) / 28) * 14 : minX + 58 + (x / 28) * 14;
  const sz = minZ + 58 + ((clamp(z, -3.2, 3.6) + 3.2) / 6.8) * 14;
  return { x: sx, z: sz };
}
function buildLocalPos(districtId, sx, sz) {
  const [minX, minZ] = boundsOf(districtId);
  const rx = sx - minX, rz = sz - minZ;
  const x = rx < 50 ? ((rx - 28) / 14) * 28 - 28 : ((rx - 58) / 14) * 28;
  const z = ((rz - 58) / 14) * 6.8 - 3.2;
  return { x: clamp(x, -27.5, 27.5), z: clamp(z, -3.2, 3.6) };
}
const DECOR_KINDS = [
  { id: "den-duong", name: "Đèn đường", emoji: "💡", visual: "lamp", cost: 80000 },
  { id: "cay-xanh", name: "Cây xanh", emoji: "🌳", visual: "tree", cost: 60000 },
  { id: "ghe-da", name: "Ghế đá", emoji: "🪑", visual: "bench", cost: 50000 },
  { id: "ban-tra", name: "Bàn trà", emoji: "🍵", visual: "umbrella", cost: 70000 },
  { id: "tu-trung-bay", name: "Tủ trưng bày", emoji: "🗄️", visual: "crate", cost: 150000 },
  { id: "ke-hang", name: "Kệ hàng", emoji: "🪜", visual: "crate", cost: 90000 },
  { id: "bang-quang-cao", name: "Bảng quảng cáo", emoji: "🪧", visual: "sign", cost: 120000 },
  { id: "chau-hoa", name: "Chậu hoa", emoji: "🪴", visual: "flowerpot", cost: 40000 },
  { id: "du-che", name: "Dù che nắng", emoji: "⛱️", visual: "umbrella", cost: 100000 },
  { id: "tuong-linh-vat", name: "Tượng linh vật", emoji: "🗿", visual: "statue", cost: 500000 },
  { id: "cong-chao", name: "Cổng chào", emoji: "⛩️", visual: "flag", cost: 800000 },
  { id: "dai-phun-nuoc", name: "Đài phun nước", emoji: "⛲", visual: "fountain", cost: 1000000 },
];
const decorOf = (id) => DECOR_KINDS.find((d) => d.id === id) ?? DECOR_KINDS[0];
const WEATHERS = [
  { id: "nang", name: "Nắng", emoji: "☀️" }, { id: "may", name: "Nhiều mây", emoji: "☁️" },
  { id: "mua", name: "Mưa", emoji: "🌧️" }, { id: "suong", name: "Sương mù", emoji: "🌫️" },
];
const CUSTOMER_NAMES = ["Khách quen", "Chị khách", "Anh khách", "Bé khách", "Bác khách",
  "Khách du lịch", "Sinh viên", "Dân văn phòng", "Bà nội trợ", "Khách vội", "Cô giáo", "Anh shipper"];

// ---------------- DOM ----------------
const stage = document.createElement("div");
stage.id = "cp-stage";
stage.innerHTML = `
  <canvas id="cp-canvas"></canvas>
  <div id="cp-labels"></div>
  <div id="cp-topbar">
    <a href="${pageHref("../index.html")}" title="Trang chủ">🏠</a>
    <span id="cp-title">🏙️ City Pro</span>
    <span id="cp-cash">💰 ${fmt(store.s.cash)}</span>
    <span id="cp-status">🟡 Đang nối…</span>
    <span id="cp-fps">-- FPS</span>
    <button id="cp-btn-map" title="Bản đồ 15 khu">🗺️</button>
  </div>
  <div id="cp-banner" class="hidden"></div>
  <div id="cp-event" class="hidden"></div>
  <div id="cp-chat-box" class="hidden">
    <div id="cp-chat-log"></div>
    <div class="mg-row">
      <input id="cp-chat-input" maxlength="200" placeholder="Chat với người cùng khu…" />
      <button class="mg-btn small primary" id="cp-btn-chat-send">Gửi</button>
    </div>
  </div>
  <div id="cp-panel" class="hidden">
    <div id="cp-panel-head"><b id="cp-panel-title">🏙️ City Pro</b>
      <button id="cp-panel-close">✕ Đóng</button></div>
    <div id="cp-tabs"></div>
    <div id="cp-panel-body"></div>
  </div>
  <div id="cp-buildbar" class="hidden"></div>
  <button id="cp-gate-prompt" class="hidden"></button>
  <div id="cp-joystick"><div id="cp-joy-knob"></div></div>
  <div id="cp-right">
    <div id="cp-icons" class="collapsed">
      <button class="cp-icon" data-open="map"><span class="emo">🗺️</span>Khu</button>
      <button class="cp-icon" data-open="stall"><span class="emo">🏪</span>Sạp</button>
      <button class="cp-icon" data-open="biz"><span class="emo">💼</span>K.doanh</button>
      <button class="cp-icon" data-open="build"><span class="emo">🔨</span>Build</button>
      <button class="cp-icon" data-open="event"><span class="emo">🎪</span>S.kiện</button>
      <button class="cp-icon" data-open="rank"><span class="emo">🏆</span>Hạng</button>
      <button class="cp-icon" id="cp-btn-chat"><span class="emo">💬</span>Chat
        <span class="cp-badge hidden" id="cp-chat-badge">0</span></button>
      <button class="cp-icon" id="cp-btn-nav"><span class="emo">🧭</span>Chỉ đường</button>
      <button class="cp-icon" id="cp-btn-tutorial"><span class="emo">🎓</span>Tân thủ</button>
    </div>
    <button class="cp-icon" id="cp-btn-toggle" title="Mở/thu gọn icon"><span class="emo">☰</span>Menu</button>
    <button class="cp-icon" id="cp-btn-ban"><span class="emo">🧺</span>BÁN</button>
  </div>
  <div id="cp-keys-hint">WASD/joystick/click di chuyển · E Sạp · M Bản đồ · B Build · T Nói chuyện</div>`;
document.body.appendChild(stage);
document.title = "🏙️ City Pro — Thành Phố Hàng Rong 3D";

// ---------------- Trạng thái ----------------
let engine, camera, cameraEntity, scene, lights;
let districtRoot = null, buildRoot = null, ghostRoot = null;
let colliders = [], lodItems = [], glowItems = [], signGlows = [], wetRoad = null, rainRoot = null;
let traffic = null, ferris = null, fountainJet = null;
let time = 0, frame = 0, camX = 0;
let camDist = 15.5; // responsive: portrait kéo xa hơn để thấy phố
function fitCamera() {
  const canvas = $("cp-canvas");
  const aspect = canvas.clientHeight > 0 ? canvas.clientWidth / canvas.clientHeight : 0.5;
  camDist = aspect < 0.65 ? 20 : aspect < 1 ? 17 : 15.5;
  if (camera) camera.fieldOfView = aspect < 0.65 ? 46 : 40;
}
let cur = DISTRICTS[0];
let me = null, myPet = null, myPetPos = null, myPetLabel = null, myPetCode = "";
const remotes = new Map();
let npcs = [], customers = [], stallViews = [];
const crowdBag = new NpcModelBag("city-pro-crowd");
const keys = new Set();
const joy = { active: false, x: 0, y: 0 };
let moveTarget = null, unreadChat = 0, iconsOpen = false;
let panelTab = "map";
let serverOk = false;       // ctState từng trả ok
let serverMissing = false;  // server trả unknown_action cho ct*
let weather = { kind: "nang", night: false, auto: true, label: "" };
let eventInfo = null;       // sự kiện/chợ đêm đang diễn ra (server hoặc local theo giờ)
const S = { stalls: [], myStalls: [], myStall: null, catalog: null, employees: [],
  events: [], quests: [], rankings: [], deliveries: [], deliveryOffers: [],
  community: null, templates: [], layouts: [], wholesale: [], recipes: [],
  votes: [], districts: [], unlocks: ["hang-rong"], meBuild: [], meKey: "",
  inventory: {}, raw: null };
let stallKindSel = null; // loại sạp đang chọn khi mua/thuê
const REASON_LABEL = { insufficient_cash: "không đủ tiền", district_locked: "khu chưa mở khóa",
  community_locked: "cộng đồng chưa mở khu này", level_too_low: "cấp chưa đủ",
  stall_limit: "đã đạt tối đa 3 sạp", invalid_kind: "loại sạp không hợp lệ",
  no_stall: "bạn chưa có sạp", not_placed: "sạp chưa đặt vị trí", no_stock: "sạp chưa có hàng",
  rent_expired: "sạp thuê đã hết hạn", position_occupied: "vị trí đã có sạp/vật khác",
  forbidden_road: "không đặt được trên đường", forbidden_spawn: "không đặt được ở điểm spawn",
  forbidden_building: "không đặt được trong công trình", out_of_bounds: "ngoài biên khu",
  insufficient_inventory: "kho không đủ hàng", insufficient_stock: "tồn sạp không đủ",
  invalid_category: "hàng không đúng loại sạp", invalid_item: "mặt hàng không hợp lệ",
  invalid_price: "giá ngoài khoảng cho phép", cooldown: "đang chờ hồi chiêu, thử lại sau",
  self_trade: "không tự mua sạp của mình", self_vote: "không tự vote sạp của mình",
  already_voted: "đã vote sạp này hôm nay", daily_cap: "đã chạm trần hôm nay",
  stall_closed: "sạp đang đóng", stall_unattended: "sạp không có người trực",
  out_of_stock: "sạp hết hàng", bad_style: "phong cách không hợp lệ",
  employee_limit: "đã đạt tối đa nhân viên", invalid_role: "vai trò không hợp lệ",
  build_limit: "đã đạt tối đa vật build", invalid_build_kind: "vật build không hợp lệ",
  object_not_found: "không tìm thấy vật build", nothing_to_undo: "không còn gì để hoàn tác",
  nothing_to_redo: "không còn gì để làm lại", layout_not_found: "chưa có bố cục đã lưu",
  template_not_found: "không tìm thấy mẫu sạp", no_event: "hiện không có sự kiện",
  already_joined: "đã tham gia sự kiện rồi", not_joined: "chưa tham gia sự kiện",
  no_reward: "chưa đủ điểm nhận thưởng", quest_incomplete: "nhiệm vụ chưa hoàn thành",
  already_claimed: "đã nhận thưởng rồi", delivery_not_found: "không tìm thấy đơn giao",
  already_accepted: "đã nhận đơn này rồi", delivery_limit: "đã nhận tối đa đơn giao",
  delivery_expired: "đơn giao đã hết hạn", max_level: "đã đạt cấp tối đa",
  tx_required: "thiếu mã giao dịch (lỗi client)", unknown_action: "server chưa có action này" };
const myOutfit = () => store.s.outfit ? sanitizeOutfit(store.s.outfit)
  : outfitFromLegacyChar(store.s.appearance.gender === "nam" ? 1 : 0);

// ---------------- Điều hướng 🧭 + tân thủ 🎓 ----------------
// nav-guide.js/tutorial.js nạp động + try/catch (thiếu/lỗi không vỡ trang).
// Đích khu khác: mũi tên dẫn tới cổng đông/tây thật (±28.5, z=0.6), tới nơi
// chuyển khu rồi trỏ tiếp tâm khu/sạp thật. nav-guide tự phát hr-action
// nav-set/nav-arrive; trang phát các action còn lại từ hành động thật.
let hrNav = null, hrTutorial = null, hrNavFailed = false, hrTutFailed = false;
let hrDests = [], hrDestSig = "", hrMoveAcc = 0, hrLastPos = null, hrPetEmitted = false;
function hrEmit(action, extra = {}) {
  try { window.dispatchEvent(new CustomEvent("hr-action",
    { detail: { action, ...extra } })); } catch { /* bỏ qua */ }
}
// ---- A* pathfinding (pathfind-pro.js qua helper nav-guide.js) ----
// Nav dựng từ colliders thật của khu (nhà/sạp/đạo cụ/xe đậu + vật Build
// Mode là collider build-*); biên = biên kẹp actor trong actorMove.
// Chưa có PathPro -> walker đi thẳng như cũ + nhãn ghi rõ chim bay.
let pathNav = null, walker = null;
const hrRouteCache = new Map();
function hrRouteDistance(target, pos) {
  if (walker?.active()) {
    const st = walker.state();
    if (!st.planning && st.dest && Math.hypot(st.dest.x - target.x, st.dest.z - target.z) < 2.6)
      return { ok: true, meters: walker.remaining(), fallback: st.fallback };
  }
  if (!pathNav) return null;
  const key = `${target.id ?? ""}|${Math.round(target.x * 2)},${Math.round(target.z * 2)}|` +
    `${Math.round(pos.x / 2)},${Math.round(pos.z / 2)}|${pathNav.version()}`;
  const hit = hrRouteCache.get(key);
  if (hit && Date.now() - hit.at < 1500) return hit.value;
  const value = pathNav.routeDistance(pos, target);
  hrRouteCache.set(key, { at: Date.now(), value });
  if (hrRouteCache.size > 60) hrRouteCache.clear();
  return value;
}
function walkToPoint(x, z, label = "điểm đến", wopts = {}) {
  const dest = nearestFreePoint({ x, z }, ACTOR_RADIUS, colliders);
  if (walker && walker.walkTo(dest, { label, ...wopts })) return dest;
  moveTarget = dest; // chưa nạp walker / Build Mode: đi thẳng như cũ
  return dest;
}
function hrOnSetTarget(t, meta = {}) {
  if (!walker || !t) return;
  if (build.on) setBuildMode(false); // chọn đích = rời Build Mode để đi
  const pid = t.playerId ?? (t.kind === "player" ? String(t.id).replace(/^player:/, "") : null);
  walker.walkTo(t, { label: t.name, announce: !meta.silent,
    arriveRadius: pid != null ? 2.0 : 0.4,
    follow: pid != null ? () => {
      const live = [...online.players.values()].find((pl) => String(pl.id) === String(pid));
      return live && live.area === `city-${cur.id}` ? { x: live.x, z: live.z } : null;
    } : null });
}
/** Vật cản đổi (sạp/Build/khu): bỏ tuyến cũ của khách + tái tính walker. */
function invalidatePath() {
  pathNav?.invalidate();
  hrRouteCache.clear();
  for (const a of [...customers, ...npcs]) a.path = null;
  if (walker?.active()) walker.replan();
}
const hrGateFor = (districtId) => {
  const idx = DISTRICTS.indexOf(cur);
  const target = DISTRICTS.findIndex((d) => d.id === districtId);
  const fwd = (target - idx + DISTRICTS.length) % DISTRICTS.length;
  return fwd <= DISTRICTS.length / 2 ? { x: 26.5, z: 0.6 } : { x: -26.5, z: 0.6 };
};
function hrBuildDestinations() {
  const list = [];
  const mine = myStallHere();
  if (mine) list.push({ id: "stall-mine", kind: "stall", emoji: "🏪",
    name: "Sạp của mình", x: mine.x, z: 0.5 });
  for (const s of S.myStalls) {
    if (s.district === cur.id) continue;
    const d = DISTRICT_BY_ID[s.district];
    list.push({ id: `stall-${s.district}`, kind: "stall", emoji: "🏪",
      name: `Sạp của mình · ${d?.name ?? s.district}`, ...hrGateFor(s.district) });
  }
  for (const d of DISTRICTS) {
    const here = d.id === cur.id;
    list.push({ id: `district-${d.id}`,
      kind: here ? (d.id === "cho-dau-moi" ? "market" : "district") : "gate",
      emoji: d.emoji, name: d.name,
      ...(here ? { x: 0, z: 0.6 } : hrGateFor(d.id)) });
  }
  return list;
}
function hrRefreshDestinations(force = false) {
  const sig = `${cur.id}|${S.myStalls.map((s) => `${s.district}:${s.x}`).join(",")}`;
  if (!force && sig === hrDestSig) return;
  hrDestSig = sig;
  hrDests = hrBuildDestinations();
  try { hrNav?.registerDestinations(hrDests); } catch { /* module lỗi */ }
}
async function hrOnArrive(target) {
  const id = String(target?.id ?? "");
  if (id.startsWith("district-")) {
    const districtId = id.slice(9);
    if (districtId !== cur.id && DISTRICT_BY_ID[districtId]) {
      await gotoDistrict(districtId);
      hrRefreshDestinations(true);
      const d = DISTRICT_BY_ID[districtId];
      try { hrNav?.setTarget({ id, name: d.name, emoji: d.emoji,
        kind: districtId === "cho-dau-moi" ? "market" : "district",
        x: 0, z: 0.6 }, { source: "gate", silent: true }); } catch { /* bỏ qua */ }
    }
  } else if (id.startsWith("stall-") && id !== "stall-mine") {
    const districtId = id.slice(6);
    if (districtId !== cur.id && DISTRICT_BY_ID[districtId]) {
      await gotoDistrict(districtId);
      hrRefreshDestinations(true);
      const mine = myStallHere();
      if (mine) try { hrNav?.setTarget({ id: "stall-mine", name: "Sạp của mình",
        emoji: "🏪", kind: "stall", x: mine.x, z: 0.5 },
        { source: "gate", silent: true }); } catch { /* bỏ qua */ }
    }
  }
}
function hrFeedPlayers() {
  try {
    // Chỉ cùng khu: khác khu tọa độ local của scene kia, mét sẽ giả.
    const players = [...online.players.values()]
      .filter((p) => p.id !== online.myId && p.name !== store.s.name)
      .filter((p) => p.area === `city-${cur.id}`)
      .filter((p) => !(p.blockedMe || p.hidden ||
        p.presence === "invisible" || p.privacy === "private"))
      .map((p) => {
        const areaId = p.area ?? `city-${cur.id}`;
        const district = areaId.startsWith("city-")
          ? DISTRICT_BY_ID[areaId.slice(5)] : null;
        return { id: p.id, name: p.name, level: p.level ?? null,
          area: district ? district.name : areaId, areaId,
          sameArea: areaId === `city-${cur.id}`, x: p.x, z: p.z,
          blocked: Boolean(p.blockedByMe || p.blocked),
          hidden: Boolean(p.hidden) };
      });
    hrNav?.setPlayers?.(players);
  } catch { /* module chưa có setPlayers */ }
}
async function initNavTutorial() {
  const send = (a, p) => {
    if (a && typeof a === "object")
      return online.social(a.action ?? a.type, a.payload ?? a);
    return online.social(a, p ?? {});
  };
  try {
    const m = await import("./nav-guide.js");
    if (m.createPathNav && m.createAutoWalker) {
      pathNav = m.createPathNav({ minX: -28.2, maxX: 28.2, minZ: -3.35, maxZ: 5.4,
        cell: 0.5, radius: ACTOR_RADIUS, getColliders: () => colliders,
        costAt: (x, z) => z > 4 ? 2.2 : z < -2.6 ? 1.4 : 1 });
      walker = m.createAutoWalker({ pathNav, toast, speed: 3.7,
        getPos: () => me?.pos ?? null,
        setTarget: (pt) => { moveTarget = pt; },
        getTarget: () => moveTarget,
        screenOf: (x, y, z) => screenOf(x, y, z),
        canWalk: () => Boolean(me) && !build.on,
        watchExternal: true });
      pathNav.setDynamicObstacles(build.items.map((it) =>
        ({ x: it.x, z: it.z, r: 0.42 * it.scale, label: `build-${it.id}` })));
    }
    hrNav = m.createNavGuide({
      getPlayerPos: () => ({ x: me?.pos.x ?? 0, z: me?.pos.z ?? 0 }),
      getScreenDir: (dx, dz) => {
        const len = Math.hypot(dx, dz) || 1;
        const a = screenOf(me.pos.x, 1.0, me.pos.z);
        const b = screenOf(me.pos.x + dx / len, 1.0, me.pos.z + dz / len);
        return Math.atan2(b.y - a.y, b.x - a.x);
      },
      getPlayerScreenPos: () => screenOf(me.pos.x, 1.0, me.pos.z),
      onArrive: (t) => void hrOnArrive(t),
      onSetTarget: hrOnSetTarget, // bấm đích/tutorial "Đi tới" -> auto-walk A*
      onClearTarget: () => walker?.cancel("nav-clear"),
      getRouteDistance: hrRouteDistance,
      getNextWaypoint: () => walker?.nextWaypoint() ?? null,
      routeSpeed: 3.7,
      showButton: false, // nút 🧭 trong cụm icon thu gọn
      toast,
    });
    hrRefreshDestinations(true);
    hrFeedPlayers();
    // Nuôi presence theo thời gian thật (không theo frame: FPS thấp vẫn tươi).
    window.setInterval(hrFeedPlayers, 1000);
  } catch (e) { hrNavFailed = true; console.warn("[nav-guide]", e); }
  try {
    const m = await import("./tutorial.js");
    hrTutorial = m.createTutorial({
      send, page: "city-pro", showButton: false, // nút 🎓 trong cụm icon
      getCharacterId: () => store.s.created && store.s.name
        ? `name:${store.s.name}` : (online.myId || "guest"),
      onReward: (r) => {
        const msg = typeof r === "string" ? r : r?.message ?? r?.text ??
          (r?.amount ? `🎓 Thưởng tân thủ +${fmt(r.amount)}!` : "");
        if (msg) toast(msg, 4200);
      },
    });
    // maybeAutoStart tự quyết theo nhân vật (đã bắt đầu ở index thì thôi).
    setTimeout(() => { try { hrTutorial?.maybeAutoStart(); } catch { /* bỏ qua */ } }, 1500);
  } catch (e) { hrTutFailed = true; console.warn("[tutorial]", e); }
  window.__cityProNav = { nav: () => hrNav, tutorial: () => hrTutorial,
    destinations: () => hrDests.map((d) => ({ ...d })),
    path: () => ({ ready: pathNav?.ready() ?? false, version: pathNav?.version() ?? 0,
      walker: walker?.state() ?? null }) };
}
window.addEventListener("hr-nav-target", (e) => {
  const d = e.detail ?? {};
  hrRefreshDestinations();
  let dyn = null;
  if (d.kind === "npc" && me && npcs.length) {
    const near = [...npcs].sort((a, b) =>
      dist2d(me.pos, a.pos) - dist2d(me.pos, b.pos))[0];
    dyn = { id: "npc-nearest", name: d.name ?? near.name, kind: "npc",
      emoji: "🧑", x: near.pos.x, z: near.pos.z + 0.9 };
  } else if (d.kind === "pet" && myPetPos) {
    dyn = { id: "my-pet", name: d.name ?? "Thú cưng của bạn", kind: "point",
      emoji: "🐾", x: myPetPos.x, z: myPetPos.z };
  } else if (d.kind === "questboard") {
    dyn = { id: "questboard", name: d.name ?? "Bảng nhiệm vụ",
      kind: "questboard", emoji: "📜", x: 0, z: 0.6 };
  }
  let dest = dyn ?? hrDests.find((x) => x.id === d.id) ??
    hrDests.find((x) => d.name && x.name.toLowerCase()
      .includes(String(d.name).toLowerCase())) ??
    hrDests.find((x) => d.kind && (x.kind === d.kind ||
      x.id === `district-${d.kind}` ||
      (d.kind === "market" && x.id === "district-cho-dau-moi") ||
      (d.kind === "stall" && x.id === "stall-mine")));
  if (!dest && Number.isFinite(d.x) && Number.isFinite(d.z))
    dest = { id: d.id ?? "tutorial", name: d.name ?? "Điểm đến",
      kind: d.kind ?? "point", x: d.x, z: d.z };
  if (dest) try { hrNav?.setTarget(dest); } catch { /* bỏ qua */ }
});
window.addEventListener("hr-player-interact", (e) => {
  const d = e.detail ?? {};
  const rp = [...online.players.values()].find((p) =>
    p.id === d.id || p.name === d.name);
  // nav-guide đã phát hr-action interact, không phát trùng.
  openInteractPlayer(rp?.name ?? d.name,
    { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    rp ? { ...rp } : null);
});

function mkActor(parts, pos, name) {
  return { parts, pos: { ...pos }, yaw: 0, speed: 0, name, label: null, target: null };
}
function makeLabel(html, cls = "cp-tag") {
  const el = document.createElement("div");
  el.className = cls;
  el.innerHTML = html;
  $("cp-labels").appendChild(el);
  return el;
}
const aabb = (cx, cz, w, d, label) => ({ kind: "aabb", minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, label });
const circle = (x, z, r, label) => ({ kind: "circle", x, z, r, label });

// ---------------- Server ct* (graceful offline) ----------------
function offlineReason() {
  if (!online.connected) return "Offline — chưa nối server";
  if (serverMissing) return "Server chưa có module City Pro (ct*)";
  return "";
}
function updateBanner() {
  const b = $("cp-banner");
  const reason = offlineReason();
  if (reason) {
    b.textContent = `⚠️ ${reason}: vẫn đi dạo 3D + Build local được, tiền/sạp/nhân viên cần server quyết nên tạm khóa.`;
    b.classList.remove("hidden");
  } else b.classList.add("hidden");
  const ev = $("cp-event");
  if (eventInfo) {
    ev.textContent = `🎪 ${eventInfo.name}${eventInfo.desc ? " · " + eventInfo.desc : ""}`;
    ev.classList.remove("hidden");
  } else ev.classList.add("hidden");
}
/** Gọi action ct*: payload lồng {payload:{txId,district,...}} như
 *  guild-core (server city_pro.go đọc msg.Payload + txId idempotent). */
let ctSeq = 0;
async function ct(action, payload = {}, opts = {}) {
  if (!online.connected) {
    if (!opts.quiet) toast(`⚠️ Offline — ${action} cần server, chưa thực hiện. Vẫn đi dạo/build local được.`);
    updateBanner();
    return null;
  }
  const body = { district: cur.id, txId: `ct-${Date.now().toString(36)}-${++ctSeq}-${Math.random().toString(36).slice(2, 8)}`, ...payload };
  let res = null;
  try {
    res = await online.social(action, { payload: body }, 12000);
  } catch { res = null; }
  if (!res) {
    if (!opts.quiet) toast(`⏳ Server không trả lời ${action} (timeout) — thử lại sau.`);
    return null;
  }
  if (res.ok === false) {
    if (/unknown/i.test(String(res.reason ?? ""))) {
      serverMissing = true;
      if (!opts.quiet) toast("⚠️ Server chưa có module City Pro (ct*) — đi dạo + build local, tiền/sạp tạm khóa.", 6000);
    } else if (!opts.quiet) {
      toast(`🚫 ${REASON_LABEL[res.reason] ?? res.reason ?? "Server từ chối"} (${action})`);
    }
    updateBanner();
    return res;
  }
  serverOk = true;
  serverMissing = false;
  absorb(res);
  updateBanner();
  return res;
}
const asArray = (v) => Array.isArray(v) ? v
  : v && typeof v === "object" ? Object.entries(v).map(([k, x]) =>
      x && typeof x === "object" ? { id: k, ...x } : { id: k, value: x }) : [];
function normStall(raw, i) {
  if (!raw || typeof raw !== "object") return null;
  const district = String(raw.district ?? raw.districtId ?? cur.id);
  const styleObj = raw.style && typeof raw.style === "object" ? raw.style : null;
  const products = asArray(raw.stock ?? raw.products ?? raw.items).map((p) => ({
    itemId: String(p.itemId ?? p.goodId ?? p.id ?? ""),
    qty: Number(p.qty ?? p.quantity ?? p.count ?? 0),
    price: Number(p.effectivePrice ?? p.price ?? 0),
    refPrice: Number(p.refPrice ?? 0),
  })).filter((p) => p.itemId);
  const placed = raw.placed !== false && (raw.x !== undefined || raw.placed === true);
  const localX = placed && typeof raw.x === "number"
    ? stallLocalX(district, raw.x) : SLOT_XS[clamp(i, 0, 5)];
  // Ô hiển thị: ô trống gần x local nhất (gán tham lam ở displayStalls).
  let slot = 0, best = 1e9;
  SLOT_XS.forEach((sx, si) => { const d = Math.abs(sx - localX); if (d < best) { best = d; slot = si; } });
  return {
    id: String(raw.id ?? raw.stallId ?? `slot-${slot}`),
    slot, district,
    kind: String(raw.kind ?? ""), kindName: String(raw.kindName ?? ""),
    owner: String(raw.ownerKey ?? raw.owner ?? ""),
    ownerName: String(raw.ownerName ?? raw.owner ?? ""),
    mine: Boolean(raw.mine ?? (S.meKey && raw.ownerKey === S.meKey) ??
      S.myStalls.some((m) => m.id === raw.id)),
    tier: clamp(Number(raw.level ?? raw.tier ?? 1) || 1, 1, 10),
    style: String(styleObj?.color ?? raw.style ?? "do"),
    styleObj, color: null,
    sign: String(styleObj?.name ?? raw.sign ?? raw.name ?? ""),
    open: raw.open === true,
    placed, owned: raw.owned !== false, rentUntil: Number(raw.rentUntil ?? 0),
    x: SLOT_XS[slot], z: STALL_Z, rot: Number(raw.rot ?? 0),
    serverX: Number(raw.x ?? 0), serverZ: Number(raw.z ?? 0),
    priceMul: 1, rating: Number(raw.rating ?? 0),
    revenue: Number(raw.revenue ?? 0), soldQty: Number(raw.soldQty ?? 0),
    promoPct: Number(raw.promoPct ?? 0), votes: Number(raw.votes ?? 0),
    products, demo: Boolean(raw.demo),
  };
}
/** Hấp thụ mọi shape state server có thể trả (state/city/data lồng nhau). */
function absorb(res) {
  if (!res || typeof res !== "object") return;
  const roots = [res, res.state, res.city, res.data].filter((x) => x && typeof x === "object");
  for (const r of roots) {
    if (r.me && typeof r.me === "object") {
      const me = r.me;
      S.meKey = String(me.key ?? S.meKey);
      if (Array.isArray(me.stalls)) {
        S.myStalls = me.stalls.map((x, i) => normStall({ ...x, mine: true }, i)).filter(Boolean);
      }
      if (Array.isArray(me.employees)) S.employees = me.employees;
      if (Array.isArray(me.quests)) S.quests = me.quests;
      if (Array.isArray(me.deliveries)) S.deliveries = me.deliveries;
      if (Array.isArray(me.templates)) S.templates = me.templates.map((t) =>
        typeof t === "string" ? { id: t, name: t } : t);
      if (Array.isArray(me.layouts)) S.layouts = me.layouts;
      if (Array.isArray(me.unlocks)) S.unlocks = me.unlocks;
      if (Array.isArray(me.build)) {
        S.meBuild = me.build;
        if (serverOk || online.connected) syncBuildFromServer();
      }
      if (me.inventory) S.inventory = me.inventory;
    }
    if (Array.isArray(r.stalls)) {
      const seenIds = new Set();
      S.stalls = r.stalls.map((x, i) => normStall(x, i)).filter((x) =>
        x && !seenIds.has(x.id) && seenIds.add(x.id));
    }
    if (r.stall && typeof r.stall === "object") {
      const one = normStall({ ...r.stall, mine: true }, 0);
      if (one) {
        S.myStalls = [one, ...S.myStalls.filter((m) => m.id !== one.id)];
        S.stalls = [one, ...S.stalls.filter((m) => m.id !== one.id)];
      }
    }
    if (Array.isArray(r.districts)) S.districts = r.districts;
    if (r.district && typeof r.district === "object" && r.district.id) {
      S.districts = [r.district, ...S.districts.filter((d) => d.id !== r.district.id)];
    }
    if (r.catalog) {
      S.catalog = r.catalog;
      if (Array.isArray(r.catalog.recipes)) S.recipes = r.catalog.recipes;
      if (Array.isArray(r.catalog.events)) S.events = r.catalog.events;
    }
    if (Array.isArray(r.deliveryOffers)) S.deliveryOffers = r.deliveryOffers;
    if (r.rankings) S.rankings = asArray(r.rankings.rows ?? r.rankings);
    if (r.weather) applyWeather(r.weather, true);
    if (r.event !== undefined) eventInfo = normEvent(r.event);
    if (typeof r.cash === "number" && r.cash >= 0) {
      store.s.cash = r.cash;
      store.save(); refreshCash(); renderTop();
    }
    if (r.employee) {
      S.employees = [r.employee, ...S.employees.filter((e) => e.id !== r.employee.id)];
    }
  }
  // Sạp của mình ở khu hiện tại (ưu tiên đã đặt).
  const mineHere = S.myStalls.filter((m) => m.district === cur.id);
  S.myStall = mineHere.find((m) => m.placed) ?? mineHere[0] ?? null;
  S.raw = res;
  if (districtRoot) refreshStalls();
  if (!$("cp-panel").classList.contains("hidden")) renderPanel();
}
function syncBuildFromServer() {
  const here = (S.meBuild ?? []).filter((b) => b.district === cur.id);
  build.items = here.map((b) => {
    const local = buildLocalPos(cur.id, Number(b.x ?? 0), Number(b.z ?? 0));
    return { id: String(b.id), kind: String(b.kind), x: local.x, z: local.z,
      rot: Number(b.rot ?? 0), scale: clamp(Number(b.scale ?? 1) || 1, 0.5, 2) };
  });
  if (districtRoot) renderBuildItems();
}
function normEvent(e) {
  if (!e || e.active === false) return null;
  if (typeof e === "string") return { name: e, desc: "" };
  return { id: String(e.id ?? ""), name: String(e.name ?? e.title ?? "Sự kiện"),
    desc: String(e.desc ?? e.description ?? (e.demandMul ? `nhu cầu ×${e.demandMul}` : "")), joined: Boolean(e.joined),
    progress: Number(e.points ?? e.progress ?? 0), goal: Number(e.goal ?? e.target ?? 0),
    reward: Number(e.reward ?? 0) };
}
async function fetchState(quiet = true) {
  const res = await ct("ctState", {}, { quiet });
  await ct("ctCatalog", {}, { quiet: true });
  await ct("ctWeather", {}, { quiet: true });
  return res;
}
/** Sạp hiển thị: state server nếu có; offline/chưa có server -> sạp NPC
 *  demo cho phố sống động (ghi rõ demo, không giả tiền). */
function displayStalls() {
  if (serverOk) {
    const here = S.stalls.filter((s) => s.district === cur.id && s.placed);
    const used = new Set();
    for (const s of here) {
      if (used.has(s.slot)) {
        const free = SLOT_XS.map((_, i) => i).filter((i) => !used.has(i))
          .sort((a, b) => Math.abs(SLOT_XS[a] - s.x) - Math.abs(SLOT_XS[b] - s.x))[0];
        if (free === undefined) { s.slot = -1; continue; }
        s.slot = free;
      }
      used.add(s.slot);
      s.x = SLOT_XS[s.slot];
      s.z = STALL_Z;
    }
    return here.filter((s) => s.slot >= 0);
  }
  const demoOwners = ["Cô Sáu", "Anh Bảy", "Chị Hoa", "Bà Tư", "Chú Ba", "Cô Lan"];
  return SLOT_XS.map((x, i) => {
    if (i === 2) return null; // ô trống cho người chơi ngắm vị trí
    return { id: `demo-${i}`, slot: i, district: cur.id, kind: DISTRICT_FOCUS[cur.id],
      owner: demoOwners[i], ownerName: demoOwners[i], mine: false, tier: 1 + (i % 3),
      style: STALL_STYLES[i % STALL_STYLES.length].id, styleObj: null, color: null,
      sign: `${cur.emoji} Sạp ${demoOwners[i]}`, open: i !== 4, placed: true, owned: true,
      rentUntil: 0, x, z: STALL_Z, rot: 0, serverX: 0, serverZ: 0,
      priceMul: 0.9 + (i % 4) * 0.15, rating: 3.5 + (i % 3) * 0.5,
      revenue: 0, soldQty: 0, promoPct: 0, votes: 0,
      products: cur.goods.map((g, j) => ({ itemId: g, qty: 5 + ((i + j) % 9),
        price: Math.round(productOf(g).price * (0.9 + (i % 4) * 0.15)) })), demo: true };
  }).filter(Boolean);
}
const myStallHere = () => displayStalls().find((s) => s.mine) ??
  S.myStalls.find((m) => m.district === cur.id) ?? null;
const districtState = (id) => S.districts.find((d) => d.id === id) ?? null;
const districtUnlocked = (id) => id === "hang-rong" || S.unlocks.includes(id);

// ---------------- Dựng 3D procedural ----------------
function tree(root, x, z, s = 1, extra, lod = true) {
  const g = root.createChild("Tree");
  g.transform.setPosition(x, 0, z);
  cyl(g, engine, "trunk", 0.09 * s, 0.14 * s, 1.9 * s, 0, 0.95 * s, 0, [0.5, 0.38, 0.25], 8);
  ball(g, engine, "canopy", 1.05 * s, 0, 2.5 * s, 0, [0.3, 0.72, 0.35], 0.85);
  ball(g, engine, "canopy2", 0.7 * s, 0.6 * s, 2.0 * s, 0.2, [0.38, 0.8, 0.4], 0.85);
  extra?.push(circle(x, z, 0.32 * s, "tree"));
  if (lod) lodItems.push({ e: g, x, far: 17 });
  return g;
}
function lamp(root, x, z, extra) {
  const g = root.createChild("Lamp");
  g.transform.setPosition(x, 0, z);
  cyl(g, engine, "post", 0.05, 0.07, 3.1, 0, 1.55, 0, [0.35, 0.38, 0.45], 8);
  ball(g, engine, "bulb", 0.2, 0, 3.25, 0, [0.98, 0.88, 0.55]);
  const glow = ball(g, engine, "glow", 0.3, 0, 3.25, 0, [1, 0.85, 0.45], 1, false, 10);
  glow.isActive = false;
  glowItems.push(glow);
  extra?.push(circle(x, z, 0.2, "lamp"));
  lodItems.push({ e: g, x, far: 17 });
  return g;
}
function bench(root, x, z, extra, rotY = 0) {
  const g = root.createChild("Bench");
  g.transform.setPosition(x, 0, z);
  g.transform.setRotation(0, rotY, 0);
  box(g, engine, "seat", 1.9, 0.12, 0.55, 0, 0.48, 0, [0.65, 0.45, 0.3]);
  box(g, engine, "back", 1.9, 0.55, 0.1, 0, 0.85, -0.28, [0.65, 0.45, 0.3]);
  extra?.push(aabb(x, z, 1.9, 0.6, "bench"));
  return g;
}
function lanternString(root, y, z, colors, x0 = -24, x1 = 24, step = 4) {
  for (let x = x0; x <= x1; x += step) {
    const c = colors[Math.abs(Math.round(x)) % colors.length];
    ball(root, engine, "lantern", 0.24, x, y - Math.abs((x % 8)) * 0.04, z, c, 0.85, false, 10);
    const glow = ball(root, engine, "lanternGlow", 0.3, x, y - Math.abs((x % 8)) * 0.04, z,
      [1, 0.8, 0.45], 0.85, false, 8);
    glow.isActive = false;
    glowItems.push(glow);
  }
}
/** Vật trang trí Build Mode (cũng dùng cho đạo cụ khu). Trả entity gốc. */
function buildDecor(parent, kind, x, z, rotDeg = 0, scale = 1, accent = [0.95, 0.5, 0.3]) {
  const g = parent.createChild(`Decor-${kind}`);
  g.transform.setPosition(x, 0, z);
  g.transform.setRotation(0, rotDeg, 0);
  g.transform.setScale(scale, scale, scale);
  if (kind === "tree") {
    cyl(g, engine, "trunk", 0.09, 0.14, 1.9, 0, 0.95, 0, [0.5, 0.38, 0.25], 8);
    ball(g, engine, "canopy", 1.05, 0, 2.5, 0, [0.3, 0.72, 0.35], 0.85);
    ball(g, engine, "canopy2", 0.7, 0.6, 2.0, 0.2, [0.38, 0.8, 0.4], 0.85);
  } else if (kind === "lantern") {
    cyl(g, engine, "pole", 0.05, 0.07, 2.6, 0, 1.3, 0, [0.45, 0.35, 0.28], 8);
    ball(g, engine, "lantern", 0.42, 0, 2.75, 0, accent, 0.85);
    ball(g, engine, "lanternTop", 0.2, 0, 3.18, 0, [0.98, 0.82, 0.3], 0.5);
    const glow = ball(g, engine, "glow", 0.52, 0, 2.75, 0, [1, 0.8, 0.45], 0.85, false, 10);
    glow.isActive = weather.night;
    glowItems.push(glow);
  } else if (kind === "bench") {
    box(g, engine, "seat", 1.9, 0.12, 0.55, 0, 0.48, 0, [0.65, 0.45, 0.3]);
    box(g, engine, "back", 1.9, 0.55, 0.1, 0, 0.85, -0.28, [0.65, 0.45, 0.3]);
    box(g, engine, "legL", 0.12, 0.45, 0.5, -0.8, 0.22, 0, [0.4, 0.32, 0.25]);
    box(g, engine, "legR", 0.12, 0.45, 0.5, 0.8, 0.22, 0, [0.4, 0.32, 0.25]);
  } else if (kind === "flowerpot") {
    cyl(g, engine, "pot", 0.42, 0.3, 0.55, 0, 0.28, 0, [0.8, 0.45, 0.3], 12);
    ball(g, engine, "bush", 0.45, 0, 0.85, 0, [0.35, 0.78, 0.4], 0.8);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ball(g, engine, "flower", 0.14, Math.cos(a) * 0.32, 1.05, Math.sin(a) * 0.32,
        [[0.95, 0.45, 0.55], [0.98, 0.82, 0.3], [0.85, 0.5, 0.9]][i % 3], 0.8, false, 8);
    }
  } else if (kind === "umbrella") {
    cyl(g, engine, "pole", 0.04, 0.04, 2.3, 0, 1.15, 0, [0.6, 0.55, 0.5], 8);
    cone(g, engine, "canopy", 1.5, 0.55, 0, 2.45, 0, accent, 12);
    cyl(g, engine, "table", 0.5, 0.5, 0.07, 0, 0.68, 0, [0.95, 0.92, 0.85], 14);
    cyl(g, engine, "tableLeg", 0.05, 0.08, 0.68, 0, 0.34, 0, [0.5, 0.45, 0.4], 8);
  } else if (kind === "sign") {
    cyl(g, engine, "postL", 0.05, 0.05, 1.9, -0.7, 0.95, 0, [0.5, 0.42, 0.35], 8);
    cyl(g, engine, "postR", 0.05, 0.05, 1.9, 0.7, 0.95, 0, [0.5, 0.42, 0.35], 8);
    box(g, engine, "board", 1.9, 0.85, 0.1, 0, 1.75, 0, accent);
    box(g, engine, "boardIn", 1.65, 0.6, 0.06, 0, 1.75, 0.06, [0.98, 0.95, 0.88]);
    const glow = box(g, engine, "signGlow", 2.0, 0.95, 0.04, 0, 1.75, -0.08, [1, 0.85, 0.45], 0.4, false);
    glow.isActive = weather.night;
    signGlows.push(glow);
  } else if (kind === "crate") {
    box(g, engine, "crate1", 0.85, 0.6, 0.85, 0, 0.3, 0, [0.8, 0.62, 0.4]);
    box(g, engine, "crate2", 0.7, 0.5, 0.7, 0.15, 0.85, 0.05, [0.85, 0.68, 0.45]);
    ball(g, engine, "goods", 0.3, 0.15, 1.2, 0.05, accent, 0.75);
  } else if (kind === "balloon") {
    cyl(g, engine, "pole", 0.035, 0.035, 1.6, 0, 0.8, 0, [0.6, 0.6, 0.62], 8);
    [[-0.35, 2.15, 0], [0.35, 2.3, 0.1], [0, 2.55, -0.15]].forEach(([bx, by, bz], i) => {
      ball(g, engine, "balloon", 0.36, bx, by, bz,
        [[0.95, 0.4, 0.45], [0.35, 0.7, 0.95], [0.98, 0.82, 0.3]][i], 1.15, false, 12);
    });
  } else if (kind === "statue") {
    box(g, engine, "base", 1.1, 0.8, 1.1, 0, 0.4, 0, [0.82, 0.84, 0.88]);
    cyl(g, engine, "body", 0.3, 0.45, 1.5, 0, 1.55, 0, [0.62, 0.68, 0.75], 12);
    ball(g, engine, "head", 0.36, 0, 2.6, 0, [0.68, 0.73, 0.8]);
    ball(g, engine, "orb", 0.22, 0.55, 2.0, 0.2, [0.98, 0.82, 0.25], 1, false, 10);
  } else if (kind === "fountain") {
    cyl(g, engine, "basin", 1.15, 1.3, 0.5, 0, 0.25, 0, [0.78, 0.84, 0.9], 18);
    cyl(g, engine, "water", 1.0, 1.0, 0.1, 0, 0.52, 0, [0.4, 0.78, 0.98], 18);
    cyl(g, engine, "jet", 0.07, 0.14, 0.95, 0, 1.0, 0, [0.75, 0.92, 0.99], 8);
    ball(g, engine, "top", 0.3, 0, 1.6, 0, [0.65, 0.9, 0.98]);
  } else if (kind === "lamp") {
    cyl(g, engine, "post", 0.05, 0.07, 3.1, 0, 1.55, 0, [0.35, 0.38, 0.45], 8);
    ball(g, engine, "bulb", 0.2, 0, 3.25, 0, [0.98, 0.88, 0.55]);
    const glow = ball(g, engine, "glow", 0.3, 0, 3.25, 0, [1, 0.85, 0.45], 1, false, 10);
    glow.isActive = weather.night;
    glowItems.push(glow);
  } else if (kind === "flag") {
    cyl(g, engine, "pole", 0.045, 0.06, 3.6, 0, 1.8, 0, [0.8, 0.82, 0.85], 8);
    box(g, engine, "flag", 1.35, 0.8, 0.05, 0.72, 3.15, 0, accent);
    ball(g, engine, "star", 0.2, 0.72, 3.15, 0.05, [0.98, 0.85, 0.25], 0.4, false, 10);
  }
  return g;
}
/** Sạp 3D tùy chỉnh theo state: tier cao = to/cao/thêm tầng, style/màu mái,
 *  biển hiệu sáng tối, hàng hóa trên quầy, đóng cửa = cửa cuốn + biển ĐÓNG. */
function buildStallView(stall) {
  const style = STALL_STYLES.find((s) => s.id === stall.style) ?? STALL_STYLES[0];
  const roofColor = stall.color ?? style.color;
  const tier = stall.tier;
  const w = 2.8 + tier * 0.45;
  const g = districtRoot.createChild(`Stall-${stall.id}`);
  g.transform.setPosition(stall.x, 0, stall.z);
  g.transform.setRotation(0, stall.rot, 0);
  // Nền ô sạp + viền phát sáng nếu sạp của mình.
  box(g, engine, "plot", w + 0.7, 0.05, 2.6, 0, 0.03, 0.25,
    stall.mine ? [0.98, 0.85, 0.4] : [0.85, 0.8, 0.7], 0.9, false);
  box(g, engine, "counter", w, 0.85, 1.1, 0, 0.48, 0, [0.72, 0.52, 0.35]);
  box(g, engine, "counterTop", w + 0.25, 0.09, 1.3, 0, 0.95, 0, [0.92, 0.78, 0.55]);
  for (const dx of [-w / 2 - 0.1, w / 2 + 0.1]) {
    cyl(g, engine, "post", 0.06, 0.06, 2.3 + tier * 0.22, dx, (2.3 + tier * 0.22) / 2, -0.4, [0.55, 0.45, 0.35], 8);
  }
  const roofY = 2.45 + tier * 0.24;
  const roof = box(g, engine, "roof", w + 1.1, 0.1, 2.5, 0, roofY, 0.05, roofColor);
  roof.transform.setRotation(-7, 0, 0);
  if (tier >= 3) { // tầng 2 + mái phụ
    box(g, engine, "floor2", w * 0.8, 0.85, 1.3, 0, roofY + 0.55, -0.35, [0.95, 0.9, 0.82]);
    const roof2 = box(g, engine, "roof2", w * 0.95, 0.09, 1.8, 0, roofY + 1.15, -0.3, roofColor);
    roof2.transform.setRotation(-7, 0, 0);
  }
  if (tier >= 4) { // cột đèn trang trí 2 bên
    for (const dx of [-w / 2 - 0.45, w / 2 + 0.45]) {
      cyl(g, engine, "decoPole", 0.04, 0.04, 2.2, dx, 1.1, 0.75, [0.5, 0.42, 0.35], 8);
      ball(g, engine, "decoBall", 0.2, dx, 2.35, 0.75, [0.98, 0.75, 0.3], 0.9, false, 10);
      const glow = ball(g, engine, "decoGlow", 0.28, dx, 2.35, 0.75, [1, 0.82, 0.45], 0.9, false, 8);
      glow.isActive = weather.night;
      glowItems.push(glow);
    }
  }
  if (tier >= 5) { // vương miện VIP trên mái
    cone(g, engine, "crown", 0.55, 0.7, 0, roofY + 1.85, -0.3, [0.98, 0.82, 0.25], 6);
    ball(g, engine, "crownGem", 0.18, 0, roofY + 2.3, -0.3, [0.92, 0.3, 0.4], 1, false, 10);
  }
  // Biển hiệu + quầng sáng ban đêm.
  box(g, engine, "sign", Math.min(w + 0.4, 4.6), 0.62, 0.12, 0, roofY - 0.42, 0.95, roofColor);
  box(g, engine, "signIn", Math.min(w + 0.15, 4.35), 0.42, 0.06, 0, roofY - 0.42, 1.02, [0.98, 0.96, 0.9]);
  const sGlow = box(g, engine, "signGlow", Math.min(w + 0.55, 4.75), 0.75, 0.04, 0, roofY - 0.42, 0.86,
    [1, 0.85, 0.45], 0.4, false);
  sGlow.isActive = weather.night;
  signGlows.push(sGlow);
  if (stall.open) {
    // Hàng hóa trên quầy theo stock (tối đa 10 món, màu theo sản phẩm).
    const items = stall.products.length ? stall.products
      : cur.goods.map((id) => ({ itemId: id, qty: 5, price: productOf(id).price }));
    items.slice(0, 10).forEach((p, i) => {
      const prod = productOf(p.itemId);
      const gx = -w / 2 + 0.45 + (i % 5) * ((w - 0.9) / 4);
      const gz = i < 5 ? 0.22 : -0.28;
      ball(g, engine, "goods", 0.23, gx, 1.18, gz, prod.color, 0.85, false, 10);
      if (p.qty > 8) ball(g, engine, "goodsTop", 0.17, gx, 1.48, gz, prod.color, 0.85, false, 8);
    });
    for (let i = 0; i < 3; i++) {
      box(g, engine, "crate", 0.55, 0.4, 0.55, -w / 2 + 0.5 + i * (w / 2 - 0.2), 0.2, 1.05, [0.8, 0.62, 0.4]);
    }
  } else {
    // Cửa cuốn đóng sạp.
    box(g, engine, "shutter", w, 1.7, 0.1, 0, 1.15, 0.62, [0.62, 0.66, 0.72]);
    for (let i = 0; i < 5; i++) {
      box(g, engine, "shutterLine", w, 0.06, 0.05, 0, 0.55 + i * 0.32, 0.68, [0.5, 0.54, 0.6], 0.8, false);
    }
  }
  const label = makeLabel(
    `<span class="cp-sign">${stall.mine ? "⭐ " : ""}${esc(stall.sign || stall.ownerName || "Sạp hàng")}` +
    `${stall.open ? "" : " · 🔒 ĐÓNG"}</span>` +
    `<span class="cp-price">${stall.ownerName ? esc(stall.ownerName) + " · " : ""}Cấp ${tier}` +
    `${stall.rating ? ` · ⭐${stall.rating.toFixed(1)}` : ""}` +
    `${stall.products[0] ? ` · ${productOf(stall.products[0].itemId).emoji} ${fmt(stall.products[0].price || productOf(stall.products[0].itemId).price)}` : ""}</span>`);
  const view = { stall, root: g, label, labelY: roofY + (tier >= 3 ? 1.7 : 0.55) };
  lodItems.push({ e: g, x: stall.x, far: 19 });
  return view;
}
function buildEmptyPlot(slot) {
  const x = SLOT_XS[slot];
  const g = districtRoot.createChild(`Plot-${slot}`);
  g.transform.setPosition(x, 0, STALL_Z);
  box(g, engine, "plot", 3.6, 0.05, 2.6, 0, 0.03, 0.25, [0.78, 0.85, 0.72], 0.9, false);
  for (const [dx, dz] of [[-1.7, -0.9], [1.7, -0.9], [-1.7, 1.4], [1.7, 1.4]]) {
    cyl(g, engine, "peg", 0.05, 0.05, 0.5, dx, 0.25, dz, [0.95, 0.6, 0.25], 8);
  }
  buildDecor(g, "sign", 0, 0.6, 0, 0.9, cur.accent);
  const label = makeLabel(`<span class="cp-sign">🏪 Ô sạp trống #${slot + 1}</span>` +
    `<span class="cp-price">Chạm để mua/thuê sạp</span>`);
  return { stall: null, slot, x, root: g, label, labelY: 2.3 };
}

function shophouse(root, x, w, h, wall, sign, seed, arch) {
  const g = root.createChild("Shophouse");
  g.transform.setPosition(x, 0, -6.4);
  box(g, engine, "body", w, h, 2.8, 0, h / 2, 0, wall);
  const roofC = arch === "vip" ? [0.55, 0.45, 0.3] : arch === "residential" ? [0.75, 0.4, 0.32]
    : arch === "mall" ? [0.35, 0.5, 0.75] : [0.72, 0.4, 0.3];
  if (arch === "residential" || arch === "vip" || arch === "shophouse") {
    const roof = cone(g, engine, "roof", w * 0.72, 1.3, 0, h + 0.62, 0, roofC, 4);
    roof.transform.setRotation(0, 45, 0);
    roof.transform.setScale(1, 1, 0.55);
  } else {
    box(g, engine, "roofSlab", w + 0.3, 0.28, 3.1, 0, h + 0.14, 0, roofC);
  }
  box(g, engine, "sign", Math.min(w * 0.82, 5.2), 0.85, 0.22, 0, h - 0.75, 1.5, sign);
  const sGlow = box(g, engine, "signGlow", Math.min(w * 0.88, 5.5), 1.0, 0.05, 0, h - 0.75, 1.38,
    [1, 0.85, 0.45], 0.4, false);
  sGlow.isActive = weather.night;
  signGlows.push(sGlow);
  const floors = Math.max(1, Math.floor(h / 2.7));
  for (let f = 0; f < floors; f++) {
    for (let i = 0; i < Math.max(1, Math.floor(w / 1.9)); i++) {
      const lit = (i + f + seed) % 3 === 0;
      box(g, engine, "win", 1.05, 1.25, 0.1, -w / 2 + 1.15 + i * 1.9, 1.9 + f * 2.7, 1.43,
        lit ? [0.98, 0.87, 0.5] : [0.45, 0.65, 0.88], 0.5, false);
    }
  }
  box(g, engine, "door", 1.7, 2.5, 0.14, (seed % 2 ? -1 : 1) * w * 0.22, 1.25, 1.43, [0.35, 0.45, 0.6]);
  if (arch === "mall" || arch === "vip") { // cột + kính mặt tiền
    for (const dx of [-w / 2 + 0.5, w / 2 - 0.5]) {
      cyl(g, engine, "column", 0.24, 0.28, h * 0.72, dx, h * 0.36, 1.65, [0.96, 0.97, 0.98], 12);
    }
    box(g, engine, "glass", w * 0.7, 2.2, 0.08, 0, 1.35, 1.48, [0.65, 0.85, 0.95], 0.35, false);
  }
  if (arch === "food") { // ống khói bếp
    cyl(g, engine, "chimney", 0.16, 0.2, 1.1, w * 0.3, h + 0.7, -0.5, [0.6, 0.58, 0.6], 10);
  }
  lodItems.push({ e: g, x, far: 21 });
  return g;
}
/** Đạo cụ đặc trưng từng arch (kiến trúc riêng từng khu). */
function buildArchProps(root, extra) {
  const a = cur.arch, acc = cur.accent;
  const R = (n) => ((n * 2654435761) % 1000) / 1000;
  if (a === "food") {
    for (let i = 0; i < 5; i++) {
      const x = -18 + i * 9;
      buildDecor(root, "umbrella", x, 2.2, 0, 1, [acc, [0.3, 0.7, 0.9], [0.98, 0.8, 0.3]][i % 3]);
      for (const dx of [-0.95, 0.95]) {
        box(root, engine, "plasticChair", 0.45, 0.5, 0.45, x + dx, 0.3, 2.2,
          [[0.2, 0.55, 0.95], [0.92, 0.3, 0.28], [0.4, 0.85, 0.45]][i % 3]);
      }
      cyl(root, engine, "pot", 0.42, 0.36, 0.55, x + 1.9, 0.35, 0.6, [0.75, 0.78, 0.82], 14);
      ball(root, engine, "steam", 0.3, x + 1.9, 1.0, 0.6, [0.95, 0.96, 0.97], 0.75, false, 10);
      extra.push(circle(x, 2.2, 0.75, "food-table"));
    }
    lanternString(root, 4.1, 0.4, [[0.95, 0.4, 0.3], [0.98, 0.8, 0.3]]);
  } else if (a === "fashion") {
    for (let i = 0; i < 5; i++) {
      const x = -18 + i * 9;
      cyl(root, engine, "rackL", 0.04, 0.04, 1.7, x - 1.4, 0.85, 1.1, [0.6, 0.6, 0.62], 8);
      cyl(root, engine, "rackR", 0.04, 0.04, 1.7, x + 1.4, 0.85, 1.1, [0.6, 0.6, 0.62], 8);
      cyl(root, engine, "rackBar", 0.035, 0.035, 2.8, x, 1.68, 1.1, [0.6, 0.6, 0.62], 8)
        .transform.setRotation(0, 0, 90);
      for (let c = 0; c < 5; c++) {
        box(root, engine, "clothes", 0.4, 0.75, 0.07, x - 1.1 + c * 0.55, 1.25, 1.1,
          [[0.95, 0.5, 0.65], [0.4, 0.7, 0.95], [0.98, 0.82, 0.35], [0.5, 0.9, 0.6], [0.8, 0.55, 0.95]][(c + i) % 5], 0.75, false);
      }
      cyl(root, engine, "mannequinStand", 0.05, 0.16, 0.9, x + 2.2, 0.45, 0.3, [0.5, 0.5, 0.52], 10);
      ball(root, engine, "mannequinHead", 0.2, x + 2.2, 1.62, 0.3, [0.95, 0.88, 0.8]);
      box(root, engine, "mannequinBody", 0.42, 0.62, 0.26, x + 2.2, 1.18, 0.3, acc);
      extra.push(aabb(x, 1.1, 2.9, 0.4, "rack"), circle(x + 2.2, 0.3, 0.35, "mannequin"));
    }
  } else if (a === "household") {
    for (let i = 0; i < 6; i++) {
      const x = -20 + i * 8;
      box(root, engine, "fridge", 0.85, 1.8, 0.7, x, 0.9, 0.9, [0.92, 0.94, 0.96]);
      box(root, engine, "fridgeLine", 0.85, 0.05, 0.05, x, 1.25, 1.27, [0.6, 0.65, 0.7], 0.6, false);
      cyl(root, engine, "fanPole", 0.04, 0.16, 1.1, x + 1.6, 0.55, 0.9, [0.5, 0.55, 0.6], 8);
      cyl(root, engine, "fanHead", 0.42, 0.42, 0.12, x + 1.6, 1.45, 0.9, [0.7, 0.88, 0.95], 16)
        .transform.setRotation(90, 0, 0);
      box(root, engine, "tv", 1.25, 0.75, 0.08, x + 3.1, 1.05, 0.9, [0.2, 0.25, 0.32]);
      box(root, engine, "tvScreen", 1.12, 0.62, 0.04, x + 3.1, 1.05, 0.95, [0.4, 0.8, 0.95], 0.4, false);
      extra.push(aabb(x, 0.9, 0.9, 0.75, "fridge"), circle(x + 1.6, 0.9, 0.35, "fan"));
    }
  } else if (a === "flower") {
    for (let i = 0; i < 9; i++) {
      const x = -22 + i * 5.5;
      buildDecor(root, "flowerpot", x, 1.6 + (i % 2) * 1.1, i * 30, 1.15, acc);
      cyl(root, engine, "bucket", 0.34, 0.26, 0.6, x + 1.8, 0.3, 0.7, [0.45, 0.65, 0.85], 12);
      for (let f = 0; f < 4; f++) {
        ball(root, engine, "bouquet", 0.17, x + 1.8 + (f % 2 - 0.5) * 0.3, 0.85 + (f > 1 ? 0.22 : 0),
          0.7 + (Math.floor(f / 2) - 0.5) * 0.3,
          [[0.95, 0.45, 0.55], [0.98, 0.82, 0.3], [0.9, 0.5, 0.85], [0.98, 0.6, 0.35]][(f + i) % 4], 0.85, false, 8);
      }
      extra.push(circle(x, 1.9, 0.5, "flowerpot"));
    }
    tree(root, -25, 2.6, 1.2, extra); tree(root, 25, 2.6, 1.2, extra);
  } else if (a === "fish") {
    for (let i = 0; i < 6; i++) {
      const x = -20 + i * 8;
      box(root, engine, "iceBox", 1.7, 0.55, 1.0, x, 0.3, 1.0, [0.85, 0.92, 0.98], 0.4);
      for (let f = 0; f < 3; f++) {
        const fish = ball(root, engine, "fish", 0.3, x - 0.5 + f * 0.5, 0.66, 1.0,
          [0.65, 0.78, 0.9], 0.45, false, 10);
        fish.transform.setScale(1.5, 0.45, 0.6);
        cone(root, engine, "tail", 0.16, 0.3, x - 0.95 + f * 0.5, 0.66, 1.0, [0.5, 0.68, 0.85], 8)
          .transform.setRotation(0, 0, 90);
      }
      cyl(root, engine, "scalePole", 0.035, 0.035, 1.5, x + 1.7, 0.75, 0.7, [0.6, 0.62, 0.65], 8);
      cyl(root, engine, "scalePan", 0.32, 0.2, 0.1, x + 1.7, 1.45, 0.7, [0.85, 0.72, 0.35], 14);
      extra.push(aabb(x, 1.0, 1.7, 1.0, "icebox"));
    }
    box(root, engine, "waterChannel", 76, 0.05, 1.6, 0, 0.03, 3.3, [0.4, 0.72, 0.92], 0.3, false);
  } else if (a === "wholesale") {
    for (let i = 0; i < 7; i++) {
      const x = -21 + i * 7;
      for (let s = 0; s < 3 + (i % 3); s++) {
        box(root, engine, "crateStack", 1.0, 0.55, 1.0, x + (s % 2) * 0.25, 0.3 + s * 0.57, 1.2,
          [0.8, 0.62, 0.4]);
      }
      ball(root, engine, "sack", 0.45, x + 1.7, 0.4, 1.0, [0.88, 0.8, 0.62], 0.85);
      extra.push(aabb(x, 1.2, 1.3, 1.1, "crates"));
    }
    box(root, engine, "gateSign", 11, 0.9, 0.3, 0, 5.0, -4.2, acc);
    for (const dx of [-5.2, 5.2]) cyl(root, engine, "gatePost", 0.15, 0.15, 5.0, dx, 2.5, -4.2, [0.75, 0.3, 0.25], 10);
  } else if (a === "mall") {
    buildDecor(root, "fountain", 0, 2.4, 0, 1.25, acc);
    extra.push(circle(0, 2.4, 1.6, "fountain"));
    for (const x of [-16, -8, 8, 16]) { bench(root, x, 2.4, extra); lamp(root, x + 2.4, 1.6, extra); }
    for (let i = 0; i < 6; i++) buildDecor(root, "flowerpot", -20 + i * 8, 0.6, 0, 1, acc);
  } else if (a === "residential") {
    for (const x of [-22, -14, 14, 22]) tree(root, x, 2.8, 1.15, extra);
    for (const x of [-9, 0, 9]) bench(root, x, 2.6, extra);
    // Sân chơi nhỏ + cầu trượt
    box(root, engine, "slideBase", 0.7, 1.5, 0.7, -17, 0.75, 0.8, [0.95, 0.6, 0.3]);
    const slide = box(root, engine, "slide", 0.6, 0.1, 2.4, -17, 0.8, 2.2, [0.35, 0.7, 0.95]);
    slide.transform.setRotation(28, 0, 0);
    cyl(root, engine, "swingBar", 0.04, 0.04, 3.2, 17, 2.0, 1.2, [0.6, 0.62, 0.65], 8)
      .transform.setRotation(0, 0, 90);
    for (const dx of [-1.6, 1.6]) cyl(root, engine, "swingLeg", 0.04, 0.04, 2.0, 17 + dx, 1.0, 1.2, [0.6, 0.62, 0.65], 8);
    box(root, engine, "swingSeat", 0.55, 0.07, 0.4, 17, 0.75, 1.2, [0.92, 0.4, 0.35]);
    extra.push(aabb(-17, 1.4, 1.0, 2.6, "slide"), aabb(17, 1.2, 3.2, 0.5, "swing"));
    for (let x = -24; x <= 24; x += 8) buildDecor(root, "flowerpot", x, -3.6, 0, 0.9, acc);
  } else if (a === "plaza") {
    const f = buildDecor(root, "fountain", 0, 1.6, 0, 1.9, acc);
    fountainJet = f;
    extra.push(circle(0, 1.6, 2.5, "fountain"));
    buildDecor(root, "statue", -14, 0.6, 0, 1.5, acc);
    buildDecor(root, "flag", 14, 0.6, 0, 1.3, acc);
    buildDecor(root, "flag", -20, 0.6, 0, 1.3, [0.25, 0.55, 0.9]);
    buildDecor(root, "flag", 20, 0.6, 0, 1.3, [0.35, 0.8, 0.45]);
    extra.push(circle(-14, 0.6, 0.9, "statue"));
    for (const x of [-9, 9]) bench(root, x, 2.8, extra);
    lanternString(root, 4.4, -0.6, [[0.92, 0.32, 0.28], [0.98, 0.8, 0.25], [0.35, 0.7, 0.95]]);
  } else if (a === "play") {
    // Vòng quay mini (quay trong update)
    const wheel = root.createChild("Ferris");
    wheel.transform.setPosition(-17, 3.6, -3.4);
    cyl(wheel, engine, "rim", 2.9, 2.9, 0.12, 0, 0, 0, [0.95, 0.55, 0.3], 28)
      .transform.setRotation(90, 0, 0);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      ball(wheel, engine, "cabin", 0.42, Math.cos(ang) * 2.9, Math.sin(ang) * 2.9, 0.25,
        [[0.95, 0.45, 0.5], [0.4, 0.75, 0.95], [0.98, 0.82, 0.3], [0.5, 0.9, 0.6]][i % 4], 0.9, false, 10);
    }
    ferris = wheel;
    for (const dx of [-1.6, 1.6]) {
      const leg = cyl(root, engine, "ferrisLeg", 0.09, 0.09, 4.4, -17 + dx * 0.6, 1.9, -3.4, [0.6, 0.62, 0.68], 8);
      leg.transform.setRotation(0, 0, dx > 0 ? 20 : -20);
    }
    extra.push(aabb(-17, -3.4, 3.4, 1.2, "ferris"));
    for (let i = 0; i < 6; i++) buildDecor(root, "balloon", -10 + i * 6.5, 1.8 + (i % 2), i * 40, 1, acc);
    // Quầy ném vòng + vòng tròn
    box(root, engine, "gameCounter", 3.2, 0.9, 1.0, 15, 0.45, 1.4, [0.9, 0.55, 0.35]);
    for (let i = 0; i < 4; i++) {
      cyl(root, engine, "ring", 0.24, 0.24, 0.06, 14 + i * 0.7, 1.15, 1.4,
        [[0.95, 0.4, 0.4], [0.4, 0.8, 0.5], [0.4, 0.65, 0.95], [0.98, 0.82, 0.3]][i], 16)
        .transform.setRotation(90, 0, 0);
    }
    extra.push(aabb(15, 1.4, 3.2, 1.0, "game"));
    lanternString(root, 4.2, 0.2, [[0.95, 0.5, 0.65], [0.98, 0.82, 0.3], [0.45, 0.85, 0.9]]);
  } else if (a === "event") {
    // Sân khấu lớn + cổng chào + đèn lồng chợ đêm
    box(root, engine, "stage", 10, 0.8, 3.6, 0, 0.4, -3.6, [0.5, 0.38, 0.55]);
    box(root, engine, "stageBack", 10, 3.4, 0.25, 0, 2.4, -5.2, [0.35, 0.28, 0.6]);
    box(root, engine, "stageRoof", 11, 0.18, 4.2, 0, 4.5, -3.9, acc);
    for (const dx of [-5.2, 5.2]) cyl(root, engine, "stagePost", 0.09, 0.09, 4.5, dx, 2.25, -2.2, [0.5, 0.42, 0.35], 8);
    for (const dx of [-6.4, 6.4]) {
      box(root, engine, "speaker", 0.9, 1.7, 0.8, dx, 0.85, -2.6, [0.25, 0.25, 0.3]);
      cyl(root, engine, "speakerCone", 0.3, 0.3, 0.08, dx, 1.1, -2.15, [0.45, 0.45, 0.55], 14)
        .transform.setRotation(90, 0, 0);
    }
    extra.push(aabb(0, -3.6, 10, 3.6, "stage"));
    lanternString(root, 4.3, 0.6, [[0.95, 0.4, 0.3], [0.98, 0.8, 0.3], [0.9, 0.5, 0.85]], -26, 26, 3.25);
    lanternString(root, 3.7, 2.6, [[0.98, 0.75, 0.35], [0.95, 0.5, 0.6]], -24, 24, 4);
    for (const x of [-18, -12, 12, 18]) buildDecor(root, "lantern", x, 1.4, 0, 1.1, acc);
  } else if (a === "bus") {
    // Mái che bến + bảng tuyến + ghế chờ dài + quầy vé
    box(root, engine, "canopy", 26, 0.16, 3.4, 0, 3.6, -3.4, acc);
    for (let x = -12; x <= 12; x += 6) {
      cyl(root, engine, "canopyPost", 0.08, 0.08, 3.6, x, 1.8, -2.0, [0.55, 0.6, 0.68], 8);
      extra.push(circle(x, -2.0, 0.22, "canopy-post"));
    }
    box(root, engine, "routeBoard", 4.6, 2.0, 0.16, -16, 1.7, -3.2, [0.95, 0.96, 0.97]);
    for (let i = 0; i < 4; i++) {
      box(root, engine, "routeLine", 3.9, 0.28, 0.05, -16, 2.35 - i * 0.45, -3.1,
        [[0.9, 0.4, 0.3], [0.3, 0.65, 0.9], [0.4, 0.8, 0.45], [0.95, 0.75, 0.3]][i], 0.7, false);
    }
    box(root, engine, "ticketBooth", 2.6, 2.5, 1.6, 16, 1.25, -3.2, [0.9, 0.88, 0.82]);
    box(root, engine, "ticketWindow", 1.7, 0.95, 0.08, 16, 1.55, -2.38, [0.65, 0.85, 0.95], 0.4, false);
    box(root, engine, "ticketSign", 2.6, 0.55, 0.12, 16, 2.75, -2.6, acc);
    extra.push(aabb(16, -3.2, 2.6, 1.7, "ticket"), aabb(-16, -3.2, 4.6, 0.4, "route-board"));
    for (const x of [-9, -3, 3, 9]) bench(root, x, -1.2, extra);
    for (let i = 0; i < 5; i++) {
      box(root, engine, "luggage", 0.55, 0.75, 0.3, -11 + i * 5.5, 0.38, 0.9,
        [[0.9, 0.45, 0.4], [0.4, 0.65, 0.95], [0.5, 0.85, 0.55], [0.95, 0.75, 0.35], [0.8, 0.55, 0.9]][i]);
    }
  } else if (a === "park") {
    box(root, engine, "lake", 76, 0.05, 5.5, 0, 0.03, 9.6, [0.35, 0.72, 0.92], 0.3, false);
    for (const [x, z, s] of [[-23, -2, 1.35], [-17, 2.4, 1.15], [-7, -3.4, 1.25], [7, -3.6, 1.3],
      [17, 2.2, 1.2], [23, -2.4, 1.35], [3, 3.2, 1.0], [-3, 3.2, 1.05]]) tree(root, x, z, s, extra);
    buildDecor(root, "fountain", 0, -1.2, 0, 1.4, acc);
    extra.push(circle(0, -1.2, 1.85, "fountain"));
    for (const x of [-13, -5, 5, 13]) { bench(root, x, 1.8, extra); lamp(root, x + 2.3, 1.0, extra); }
    for (let i = 0; i < 14; i++) {
      ball(root, engine, "flower", 0.17, -23 + i * 3.5, 0.22, 4.1,
        [[0.95, 0.45, 0.55], [0.98, 0.82, 0.3], [0.85, 0.5, 0.9]][i % 3], 0.8, false, 8);
    }
    // Khu thú cưng: rào thấp + hầm + bóng
    for (let x = -21; x <= -13; x += 2) box(root, engine, "petFence", 1.8, 0.5, 0.1, x, 0.3, 4.6, [0.95, 0.75, 0.45]);
    cyl(root, engine, "petTunnel", 0.55, 0.55, 1.8, -17, 0.55, 3.4, [0.95, 0.55, 0.3], 14)
      .transform.setRotation(0, 0, 90);
    ball(root, engine, "petBall", 0.32, -14.5, 0.32, 3.2, [0.95, 0.4, 0.4]);
    // Thuyền trên hồ
    for (const x of [-12, 8, 18]) {
      const boat = root.createChild("Boat");
      boat.transform.setPosition(x, 0.08, 9.4 + (Math.abs(x) % 3) * 0.4);
      box(boat, engine, "hull", 3.2, 0.5, 1.1, 0, 0.28, 0, [0.55, 0.38, 0.22]);
      cone(boat, engine, "canopy", 1.0, 0.65, -0.3, 0.95, 0, [0.9, 0.55, 0.3], 10);
    }
  } else if (a === "vip") {
    for (const x of [-20, -10, 10, 20]) {
      buildDecor(root, "statue", x, 0.8, 0, 1.1, acc);
      extra.push(circle(x, 0.8, 0.7, "statue"));
    }
    for (let i = 0; i < 7; i++) buildDecor(root, "flowerpot", -21 + i * 7, 2.6, 0, 1.1, acc);
    buildDecor(root, "fountain", 0, 2.2, 0, 1.5, acc);
    extra.push(circle(0, 2.2, 2.0, "fountain"));
    // Thảm đỏ + cột vàng
    box(root, engine, "redCarpet", 7, 0.04, 5.5, 0, 0.04, -0.4, [0.82, 0.18, 0.25], 0.9, false);
    for (const dx of [-3.8, 3.8]) for (let i = 0; i < 3; i++) {
      cyl(root, engine, "goldPost", 0.07, 0.07, 0.95, dx, 0.48, -2.6 + i * 2.2, [0.98, 0.82, 0.3], 10);
      ball(root, engine, "goldBall", 0.13, dx, 1.02, -2.6 + i * 2.2, [0.98, 0.85, 0.35], 1, false, 10);
    }
    lanternString(root, 4.5, -0.8, [[0.98, 0.82, 0.3], [0.95, 0.6, 0.75]]);
  } else { // shophouse (Hàng Rong)
    for (let x = -24; x <= 24; x += 8) {
      tree(root, x + 2, -3.6, 1.05, extra);
      lamp(root, x - 2, 3.1, extra);
    }
    lanternString(root, 4.3, -1.2, [[0.95, 0.45, 0.3], [0.98, 0.8, 0.3], [0.4, 0.8, 0.7]]);
    for (let i = 0; i < 4; i++) {
      const v = buildVehicleModel(engine, root, "ganh-hang", {});
      v.root.transform.setPosition(-15 + i * 10, 0, 2.4);
      v.root.transform.setRotation(0, 20 + i * 15, 0);
      extra.push(circle(-15 + i * 10, 2.4, 0.8, "ganh-hang"));
    }
  }
  void R;
}

function clearActors(list) {
  for (const a of list) {
    a.label?.remove();
    a.bubble?.remove();
    a.parts?.root?.destroy();
  }
  list.length = 0;
}
function refreshStalls() {
  if (!districtRoot) return;
  for (const v of stallViews) { v.root.destroy(); v.label?.remove(); }
  stallViews = [];
  // Bỏ collider sạp cũ, dựng lại theo sạp hiện tại.
  colliders = colliders.filter((c) => !String(c.label ?? "").startsWith("stall-"));
  const stalls = displayStalls();
  const occupied = new Set(stalls.map((s) => s.slot));
  for (const s of stalls) {
    stallViews.push(buildStallView(s));
    colliders.push(aabb(s.x, s.z, 3.4 + s.tier * 0.4, 1.5, `stall-${s.id}`));
  }
  for (let slot = 0; slot < 6; slot++) {
    if (!occupied.has(slot)) stallViews.push(buildEmptyPlot(slot));
  }
  renderTop();
  const sig = stalls.map((x) => `${x.id}:${x.x}:${x.tier}`).join(",");
  if (sig !== refreshStalls._sig) { refreshStalls._sig = sig; invalidatePath(); }
}
function buildDistrict(district, spawnX = 0) {
  cur = district;
  walker?.cancel("district", false); // tuyến khu cũ không dùng ở khu mới
  pathNav?.invalidate();
  // Dọn khu cũ.
  clearActors(npcs); clearActors(customers);
  for (const v of stallViews) { v.root.destroy(); v.label?.remove(); }
  stallViews = [];
  traffic?.dispose(); traffic = null;
  districtRoot?.destroy();
  lodItems = []; glowItems = []; signGlows = []; ferris = null; fountainJet = null;
  districtRoot = scene.createRootEntity(`City-${cur.id}`);
  const root = districtRoot;
  const extra = [];
  const plane = (w, d, x, y, z, c, rough = 0.95) =>
    box(root, engine, "ground", w, 0.04, d, x, y, z, c, rough, false);
  // Vỉa hè + lòng đường + vạch kẻ + lề.
  plane(80, 9.5, 0, 0, -0.4, cur.ground);
  for (let x = -36; x <= 36; x += 4) {
    box(root, engine, "tileLine", 0.06, 0.012, 9.5, x, 0.026, -0.4,
      cur.ground.map((v) => v * 0.88), 0.9, false);
  }
  plane(80, 7, 0, -0.02, 7.4, [0.32, 0.33, 0.38]);
  for (let x = -36; x <= 36; x += 4) {
    box(root, engine, "laneMark", 1.8, 0.015, 0.16, x, 0.005, 7.4, [0.98, 0.9, 0.55], 0.85, false);
  }
  box(root, engine, "curb", 80, 0.14, 0.35, 0, 0.05, 3.95, [0.75, 0.72, 0.68]);
  plane(80, 6, 0, -0.01, 13.8, cur.ground.map((v) => v * 0.94));
  // Đường ướt (mưa): lớp bóng tối + vũng nước phản sáng.
  wetRoad = root.createChild("WetRoad");
  box(wetRoad, engine, "wet", 80, 0.02, 7, 0, 0.012, 7.4, [0.16, 0.18, 0.24], 0.25, false);
  box(wetRoad, engine, "wetWalk", 80, 0.02, 9.5, 0, 0.032, -0.4, cur.ground.map((v) => v * 0.72), 0.35, false);
  for (let i = 0; i < 9; i++) {
    const puddle = cyl(wetRoad, engine, "puddle", 0.55 + (i % 3) * 0.2, 0.55 + (i % 3) * 0.2,
      0.015, -28 + i * 7, 0.045, 1.2 + (i % 3) * 1.6, [0.62, 0.78, 0.95], 18, false);
    puddle.transform.setScale(1.5, 1, 0.75);
  }
  wetRoad.isActive = weather.kind === "mua";
  // Dãy nhà nền theo arch (chiều cao/biển hiệu riêng từng khu).
  const heights = { mall: 10, vip: 8.5, bus: 6, event: 7, wholesale: 6.5, plaza: 7.5,
    park: 5, residential: 6, play: 6.5 };
  let bx = -36, seed = 0;
  while (bx < 36) {
    const w = 5.5 + ((seed * 37) % 3);
    const h = (heights[cur.arch] ?? 6.2) + ((seed * 53) % 4) * 0.85;
    shophouse(root, bx + w / 2, w - 0.25, h, cur.palette[seed % cur.palette.length],
      [cur.accent, [0.92, 0.32, 0.28], [0.2, 0.55, 0.9], [0.98, 0.75, 0.2],
        [0.35, 0.8, 0.45], [0.9, 0.45, 0.7]][seed % 6], seed, cur.arch);
    bx += w; seed++;
  }
  for (let i = 0; i < 7; i++) { // nhà xa bên kia đường (thấp, không che phố)
    const x = -30 + i * 10;
    box(root, engine, "farHouse", 7, 3.1, 2, x, 1.55, 16.8, cur.palette[(i + 2) % cur.palette.length]);
    box(root, engine, "farRoof", 7.5, 0.25, 2.6, x, 3.25, 16.8, [0.72, 0.36, 0.28]);
  }
  buildArchProps(root, extra);
  // Đèn đường + cây ven phố (trừ công viên đã nhiều cây).
  if (cur.arch !== "park") {
    for (let x = -27; x <= 27; x += 9) lamp(root, x, 3.35, extra);
  }
  // Cổng chuyển khu 2 đầu phố (khu trước/sau).
  const idx = DISTRICTS.indexOf(cur);
  const prev = DISTRICTS[(idx + DISTRICTS.length - 1) % DISTRICTS.length];
  const next = DISTRICTS[(idx + 1) % DISTRICTS.length];
  for (const [gx, target, dir] of [[-28.5, prev, "⬅️"], [28.5, next, "➡️"]]) {
    const gate = root.createChild("Gate");
    gate.transform.setPosition(gx, 0, 0.6);
    for (const dx of [-2.2, 2.2]) {
      cyl(gate, engine, "gatePost", 0.16, 0.2, 4.6, dx, 2.3, 0, target.accent, 12);
      ball(gate, engine, "gateBall", 0.3, dx, 4.85, 0, [0.98, 0.82, 0.3], 1, false, 12);
      extra.push(circle(gx + dx, 0.6, 0.3, "gate-post"));
    }
    box(gate, engine, "gateBeam", 5.6, 0.85, 0.35, 0, 4.35, 0, target.accent);
    box(gate, engine, "gateBeamIn", 5.1, 0.58, 0.1, 0, 4.35, 0.2, [0.98, 0.96, 0.9]);
    const gGlow = box(gate, engine, "gateGlow", 5.8, 1.0, 0.05, 0, 4.35, -0.2, [1, 0.85, 0.45], 0.4, false);
    gGlow.isActive = weather.night;
    signGlows.push(gGlow);
    const label = makeLabel(`<span class="cp-sign">${dir} ${target.emoji} ${esc(target.name)}</span>`);
    stallViews.push({ stall: null, gate: target, x: gx, z: 0.6, root: gate, label, labelY: 5.6 });
  }
  // Xe đậu riêng từng khu + giao thông chạy 2 làn.
  cur.vehicles.forEach((id, i) => {
    const v = buildVehicleModel(engine, root, id, { plate: `59-C${idx + 1} ${100 + i}.0${i}` });
    const vx = -22 + i * 7.5 + (idx % 3);
    v.root.transform.setPosition(vx, 0, 4.75);
    v.root.transform.setRotation(0, 8, 0);
    extra.push(aabb(vx, 4.75, 2.8, 1.5, `parked-${id}`));
    lodItems.push({ e: v.root, x: vx, far: 18 });
  });
  traffic = new TrafficSystem(engine, root,
    [{ z: 6.3, dir: 1, speed: 6 }, { z: 9.5, dir: -1, speed: 7.2 }],
    cur.arch === "park" || cur.arch === "plaza" ? 4 : 8, 40, `city-${cur.id}`);
  // Mưa (ẩn/bật theo thời tiết).
  rainRoot = root.createChild("Rain");
  rainRoot.isActive = weather.kind === "mua";
  for (let i = 0; i < 70; i++) {
    const drop = box(rainRoot, engine, "drop", 0.02, 0.42, 0.02,
      -34 + Math.random() * 68, Math.random() * 9.5, -4 + Math.random() * 13,
      [0.65, 0.8, 0.98], 0.3, false);
    drop.transform.setRotation(0, 0, 12);
  }
  colliders = extra;
  refreshStalls();
  renderBuildItems();
  // NPC nghề riêng từng khu.
  cur.npcs.forEach(([name, model, line], i) => {
    const parts = buildCharacterModel(engine, scene.createRootEntity("NpcRoot"),
      { modelId: model, shirt: -1, hair: -1, hat: "" }).parts;
    const actor = mkActor(parts, { x: -14 + i * 14, z: 0.9 + (i % 2) * 1.3 }, name);
    actor.def = { name, model, line };
    actor.home = { ...actor.pos };
    actor.wanderAt = Math.random() * 3;
    actor.label = makeLabel(`${cur.emoji} ${esc(name)}`);
    actor.parts.root.transform.setPosition(actor.pos.x, 0, actor.pos.z);
    npcs.push(actor);
  });
  // NPC khách AI.
  const crowdCount = cur.arch === "wholesale" || cur.arch === "event" ? 12
    : cur.arch === "vip" ? 6 : 9;
  for (let i = 0; i < crowdCount; i++) spawnCustomer(i, crowdCount);
  // Người chơi về điểm spawn, presence sang area mới.
  if (me) {
    me.pos = { x: clamp(spawnX, -26, 26), z: 1.7 };
    me.parts.root.transform.setPosition(me.pos.x, 0, me.pos.z);
    moveTarget = null;
    camX = clamp(me.pos.x * 0.88, -21, 21);
  }
  online.area = `city-${cur.id}`;
  if (online.connected && me) online.sendMove(me.pos.x, me.pos.z, me.yaw, false, true);
  applyWeatherVisual();
  renderTop();
  updateBanner();
  if (!$("cp-panel").classList.contains("hidden")) renderPanel();
}
function spawnCustomer(i = 0, total = 9) {
  const parts = buildCharacterModel(engine, scene.createRootEntity("CustomerRoot"),
    crowdBag.next()).parts;
  const actor = mkActor(parts,
    { x: -25 + i * (50 / Math.max(1, total)) + Math.random() * 2, z: 1.4 + (i % 3) * 0.9 },
    CUSTOMER_NAMES[i % CUSTOMER_NAMES.length]);
  actor.ai = { state: "stroll", until: time + 1 + Math.random() * 3, stall: null,
    product: null, compared: false, budget: 0.85 + Math.random() * 0.9 };
  actor.wanderAt = 0;
  actor.label = makeLabel(`🛍️ ${esc(actor.name)}`);
  actor.parts.root.transform.setPosition(actor.pos.x, 0, actor.pos.z);
  customers.push(actor);
  return actor;
}

// ---------------- Thời tiết / ngày đêm ----------------
function applyWeather(raw, fromServer = false) {
  if (!raw) return;
  if (fromServer && !weather.auto) return; // đang xem trước thủ công
  const kindRaw = String(raw.kind ?? raw.weather ?? raw.type ?? raw.id ?? raw).toLowerCase();
  const kind = /mua|rain|bao/.test(kindRaw) ? "mua" : /suong|fog/.test(kindRaw) ? "suong"
    : /may|cloud|lanh/.test(kindRaw) ? "may" : "nang";
  weather.kind = kind;
  if (raw.phase) weather.night = raw.phase === "night";
  else if (raw.night !== undefined) weather.night = Boolean(raw.night);
  else if (raw.isNight !== undefined) weather.night = Boolean(raw.isNight);
  else if (raw.hour !== undefined) weather.night = Number(raw.hour) < 6 || Number(raw.hour) >= 18;
  else if (fromServer && weather.auto) weather.night = isNightByClock();
  weather.label = String(raw.label ?? (raw.name ? `${raw.emoji ?? ""} ${raw.name}` : ""));
  applyWeatherVisual();
}
const isNightByClock = () => { const h = new Date().getHours(); return h < 6 || h >= 18; };
function applyWeatherVisual() {
  if (!lights || !scene) return;
  const night = weather.night || cur.arch === "event" && weather.auto && isNightByClock();
  const dim = weather.kind === "may" ? 0.72 : weather.kind === "mua" ? 0.55
    : weather.kind === "suong" ? 0.62 : 1;
  const sky = cur.sky.map((v) => clamp(v * dim * (night ? 0.28 : 1) + (night ? 0.03 : 0), 0, 1));
  lights.skyMat.skyTint = new Color(sky[0], sky[1], sky[2], 1);
  lights.sun.intensity = (night ? 0.32 : 1.12) * dim;
  lights.sun.color = night ? new Color(0.55, 0.65, 0.95, 1)
    : weather.kind === "mua" ? new Color(0.85, 0.9, 1.0, 1) : new Color(1.28, 1.18, 1.02, 1);
  scene.ambientLight.diffuseIntensity = night ? 0.5 : 0.95 * (0.7 + dim * 0.3);
  scene.fogColor = new Color(sky[0], sky[1], sky[2], 1);
  scene.fogStart = weather.kind === "suong" ? 9 : weather.kind === "mua" ? 26 : 45;
  scene.fogEnd = weather.kind === "suong" ? 34 : weather.kind === "mua" ? 70 : 110;
  if (rainRoot) rainRoot.isActive = weather.kind === "mua";
  if (wetRoad) wetRoad.isActive = weather.kind === "mua";
  for (const g of glowItems) g.isActive = night || weather.kind === "mua";
  for (const g of signGlows) g.isActive = night;
  renderTop();
}
function setWeather(kind, night, auto = false) {
  weather.kind = kind;
  weather.night = night;
  weather.auto = auto;
  applyWeatherVisual();
  // Xem trước thủ công ở máy này; thời tiết chuẩn server lấy bằng
  // nút "Hỏi server" (ctWeather) hoặc khi fetchState lúc auto.
}

// ---------------- Build Mode ----------------
const build = { on: false, kind: "den-duong", items: [], selected: null,
  undo: [], redo: [], ghost: null, ghostPos: null, seq: 0 };
function loadBuildLocal() {
  try { return JSON.parse(localStorage.getItem(BUILD_KEY)) ?? {}; } catch { return {}; }
}
function saveBuildLocal() {
  const all = loadBuildLocal();
  all[cur.id] = build.items.map(({ id, kind, x, z, rot, scale }) => ({ id, kind, x, z, rot, scale }));
  try { localStorage.setItem(BUILD_KEY, JSON.stringify(all)); } catch { /* đầy */ }
}
function absorbBuild() { syncBuildFromServer(); }
function renderBuildItems() {
  if (!scene) return;
  buildRoot?.destroy();
  buildRoot = scene.createRootEntity("CityBuild");
  colliders = colliders.filter((c) => !String(c.label ?? "").startsWith("build-"));
  for (const it of build.items) {
    it.entity = buildDecor(buildRoot, decorOf(it.kind).visual, it.x, it.z, it.rot, it.scale, cur.accent);
    if (build.selected === it.id) {
      const ring = cyl(it.entity, engine, "selRing", 0.95, 0.95, 0.05, 0, 0.04, 0,
        [0.98, 0.82, 0.25], 24, false);
      ring.transform.setScale(1, 1, 1);
    }
    colliders.push(circle(it.x, it.z, 0.42 * it.scale, `build-${it.id}`));
  }
  updateBuildBar();
  // Vật Build Mode = vật cản động: đổi vị trí/số lượng -> nav + tuyến khách
  // + walker tái tính (chọn vật chỉ vẽ vòng chọn thì chữ ký không đổi).
  const sig = build.items.map((it) =>
    `${it.id}:${it.x.toFixed(2)},${it.z.toFixed(2)},${it.scale}`).join(";");
  if (sig !== renderBuildItems._sig) {
    renderBuildItems._sig = sig;
    pathNav?.setDynamicObstacles(build.items.map((it) =>
      ({ x: it.x, z: it.z, r: 0.42 * it.scale, label: `build-${it.id}` })));
    hrRouteCache.clear();
    for (const a of [...customers, ...npcs]) a.path = null;
    if (walker?.active()) walker.replan();
  }
}
function pushUndo() {
  build.undo.push(JSON.stringify(build.items.map(({ entity, ...rest }) => rest)));
  if (build.undo.length > 40) build.undo.shift();
  build.redo = [];
}
async function buildPlace(kind = build.kind, x = null, z = null) {
  const pos = x !== null ? { x, z }
    : build.ghostPos ?? { x: me.pos.x + Math.sin(me.yaw) * 1.8, z: me.pos.z + Math.cos(me.yaw) * 1.8 };
  const item = { id: `b${Date.now().toString(36)}${++build.seq}`, kind,
    x: clamp(pos.x, -27.5, 27.5), z: clamp(pos.z, -3.2, 3.6), rot: 0, scale: 1 };
  pushUndo();
  build.items.push(item);
  build.selected = item.id;
  renderBuildItems();
  saveBuildLocal();
  const sp = buildServerPos(cur.id, item.x, item.z);
  const res = await ct("ctBuildPlace", { buildKind: kind, kind, x: sp.x, z: sp.z, rot: 0, scale: 1 },
    { quiet: true });
  const d = decorOf(kind);
  if (res?.ok) {
    if (res.objectId) item.id = String(res.objectId);
    build.selected = item.id;
    renderBuildItems();
    toast(`🔨 Đã đặt ${d.emoji} ${d.name} (server đã lưu, −${fmt(res.cost ?? d.cost)}).`);
  } else if (online.connected && res) {
    // Server từ chối (khu khóa/chồng vị trí/thiếu tiền): gỡ bản local, không giả.
    build.items = build.items.filter((i) => i !== item);
    build.selected = null;
    renderBuildItems(); saveBuildLocal();
    toast(`🚫 Không đặt được ${d.name}: ${REASON_LABEL[res.reason] ?? res.reason}`);
  } else {
    toast(`🔨 Đã đặt ${d.emoji} ${d.name} (lưu local — offline/chưa có server).`);
  }
  return item;
}
async function buildMutate(action, item, extra = {}) {
  renderBuildItems();
  saveBuildLocal();
  const sp = buildServerPos(cur.id, item.x, item.z);
  const res = await ct(action, { objectId: item.id, buildKind: item.kind, kind: item.kind,
    x: sp.x, z: sp.z, rot: item.rot, scale: item.scale, ...extra }, { quiet: true });
  if (online.connected && res && !res.ok) {
    toast(`🚫 ${REASON_LABEL[res.reason] ?? res.reason} — đồng bộ lại từ server.`);
    await fetchState(true);
  }
  return res;
}
function selectedItem() { return build.items.find((i) => i.id === build.selected) ?? null; }
async function buildRotate(deg = 30) {
  const it = selectedItem(); if (!it) return;
  pushUndo(); it.rot = (it.rot + deg) % 360;
  await buildMutate("ctBuildRotate", it);
}
async function buildScale(factor = 1.15) {
  const it = selectedItem(); if (!it) return;
  pushUndo(); it.scale = clamp(it.scale * factor, 0.5, 2.2);
  await buildMutate("ctBuildScale", it);
}
async function buildRemove() {
  const it = selectedItem(); if (!it) return;
  pushUndo();
  build.items = build.items.filter((i) => i.id !== it.id);
  build.selected = null;
  renderBuildItems(); saveBuildLocal();
  const res = await ct("ctBuildRemove", { objectId: it.id }, { quiet: true });
  toast(res?.ok ? `🗑️ Đã xóa vật trang trí${res.refund ? ` (hoàn ${fmt(res.refund)})` : ""}.`
    : "🗑️ Đã xóa vật trang trí (local).");
}
async function buildUndoRedo(which) {
  if (online.connected && serverOk) {
    const res = await ct(which === "undo" ? "ctBuildUndo" : "ctBuildRedo", {}, { quiet: true });
    if (res?.ok) {
      toast(which === "undo" ? "↩️ Đã hoàn tác (server)." : "↪️ Đã làm lại (server).");
      return;
    }
    if (res) { toast(`🚫 ${REASON_LABEL[res.reason] ?? res.reason}`); return; }
  }
  const from = which === "undo" ? build.undo : build.redo;
  const to = which === "undo" ? build.redo : build.undo;
  if (!from.length) { toast(which === "undo" ? "↩️ Không còn gì để hoàn tác." : "↪️ Không còn gì để làm lại."); return; }
  to.push(JSON.stringify(build.items.map(({ entity, ...rest }) => rest)));
  build.items = JSON.parse(from.pop());
  build.selected = null;
  renderBuildItems(); saveBuildLocal();
}
function setBuildMode(on) {
  build.on = on;
  $("cp-buildbar").classList.toggle("hidden", !on);
  if (!on) { ghostRoot?.destroy(); ghostRoot = null; build.ghostPos = null; }
  updateBuildBar();
  if (on) toast("🔨 Build Mode: chạm mặt đất để xem trước, nút Đặt để đặt vật. Chạm vật đã đặt để chọn.", 5200);
}
function updateGhost(x, z) {
  build.ghostPos = { x: clamp(x, -27.5, 27.5), z: clamp(z, -3.2, 3.6) };
  ghostRoot?.destroy();
  ghostRoot = scene.createRootEntity("BuildGhost");
  const g = buildDecor(ghostRoot, decorOf(build.kind).visual, build.ghostPos.x, build.ghostPos.z, 0, 1, [0.98, 0.85, 0.35]);
  cyl(g, engine, "ghostRing", 0.95, 0.95, 0.05, 0, 0.04, 0, [0.98, 0.82, 0.25], 24, false);
}
function updateBuildBar() {
  const bar = $("cp-buildbar");
  if (!build.on) { bar.classList.add("hidden"); return; }
  bar.classList.remove("hidden");
  const sel = selectedItem();
  const kind = DECOR_KINDS.find((d) => d.id === build.kind);
  bar.innerHTML = `
    <button data-b="kind">${kind.emoji} ${kind.name} ▾</button>
    <button data-b="place" class="primary">✅ Đặt</button>
    <button data-b="rot" ${sel ? "" : "disabled"}>🔄 Xoay</button>
    <button data-b="big" ${sel ? "" : "disabled"}>➕ To</button>
    <button data-b="small" ${sel ? "" : "disabled"}>➖ Nhỏ</button>
    <button data-b="del" ${sel ? "" : "disabled"}>🗑️ Xóa</button>
    <button data-b="undo" ${build.undo.length ? "" : "disabled"}>↩️</button>
    <button data-b="redo" ${build.redo.length ? "" : "disabled"}>↪️</button>
    <button data-b="save">💾 Lưu</button>
    <button data-b="exit">✕ Thoát</button>`;
  bar.querySelectorAll("[data-b]").forEach((b) => {
    b.onclick = () => {
      const act = b.dataset.b;
      if (act === "kind") openPanel("build");
      else if (act === "place") void buildPlace();
      else if (act === "rot") void buildRotate(30);
      else if (act === "big") void buildScale(1.15);
      else if (act === "small") void buildScale(1 / 1.15);
      else if (act === "del") void buildRemove();
      else if (act === "undo") void buildUndoRedo("undo");
      else if (act === "redo") void buildUndoRedo("redo");
      else if (act === "save") void buildSave();
      else if (act === "exit") setBuildMode(false);
    };
  });
}
async function buildSave() {
  saveBuildLocal();
  const layout = `city-pro-${cur.id}`;
  const res = await ct("ctBuildSave", { layout, name: layout });
  if (res?.ok) toast(`💾 Đã lưu bố cục "${layout}" lên server (${res.objects ?? build.items.length} vật).`);
}
async function buildLoad() {
  const layout = `city-pro-${cur.id}`;
  const res = await ct("ctBuildLoad", { layout, name: layout }, { quiet: true });
  if (res?.ok) {
    await fetchState(true);
    toast(`📂 Đã tải bố cục "${layout}" từ server.`);
  } else if (online.connected && res) {
    toast(`🚫 ${REASON_LABEL[res.reason] ?? res.reason} — giữ nguyên bố cục hiện tại.`);
  } else {
    const local = loadBuildLocal()[cur.id] ?? [];
    build.items = local;
    renderBuildItems();
    toast(local.length ? `📂 Đã tải ${local.length} vật trang trí từ bản lưu local.`
      : "📂 Chưa có bố cục trang trí nào ở khu này.");
  }
}

// ---------------- Nhãn / bong bóng / hiệu ứng chữ ----------------
function screenOf(x, y, z) {
  const canvas = $("cp-canvas");
  const out = new Vector3();
  camera.worldToScreenPoint(new Vector3(x, y, z), out);
  const scale = canvas.width > 0 && canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
  return { x: out.x / scale, y: out.y / scale };
}
function placeLabelAt(el, x, y, z, farDist = 30) {
  if (!el || !me) return;
  const far = Math.hypot(x - me.pos.x, z - me.pos.z) > farDist;
  el.style.display = far ? "none" : "";
  if (far) return;
  const p = screenOf(x, y, z);
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
}
function bubble(actor, text, ms = 2600) {
  if (!actor) return;
  actor.bubble?.remove();
  const el = makeLabel(esc(text), "cp-bubble");
  actor.bubble = el;
  actor.bubbleUntil = time + ms / 1000;
  placeLabelAt(el, actor.pos.x, 2.15, actor.pos.z);
}
function floater(actor, text) {
  if (!actor) return;
  const p = screenOf(actor.pos.x, 2.0, actor.pos.z);
  const el = document.createElement("div");
  el.className = "cp-floater";
  el.textContent = text;
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
  $("cp-labels").appendChild(el);
  window.setTimeout(() => el.remove(), 1550);
}

// ---------------- Di chuyển + va chạm ----------------
function actorMove(a, dx, dz) {
  const others = [...npcs, ...customers, ...remotes.values()];
  if (me && a !== me) others.push(me);
  const dynamic = others.filter((o) => o !== a)
    .map((o) => ({ kind: "circle", x: o.pos.x, z: o.pos.z, r: 0.42 }));
  a.pos = moveWithCollision(a.pos, dx, dz, ACTOR_RADIUS, colliders, dynamic);
  a.pos.x = clamp(a.pos.x, -28.2, 28.2);
  a.pos.z = clamp(a.pos.z, -3.35, 5.4);
  a.parts.root.transform.setPosition(a.pos.x, 0, a.pos.z);
}
function faceToward(a, tx, tz, dt, rate = 12) {
  const target = Math.atan2(tx - a.pos.x, tz - a.pos.z);
  let d = target - a.yaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  a.yaw += d * Math.min(1, dt * rate);
  a.parts.root.transform.setRotation(0, (a.yaw * 180) / Math.PI, 0);
}
function moveActorTo(a, target, dt, speed) {
  const d = dist2d(a.pos, target);
  if (d < 0.22) { a.speed = 0; a.path = null; a.pathFailed = false; return true; }
  // Tuyến A* theo từng actor: tính lại khi đích đổi hoặc collider đổi
  // (version), đi theo waypoint; steerTarget vẫn né người/vật động tức thì.
  // Không có tuyến -> a.pathFailed (khách tìm sạp sẽ bỏ sạp đó), vẫn steer
  // thẳng + va chạm giữ không xuyên sạp/nhà cho các đích dạo chơi.
  let steerPt = target;
  if (pathNav?.ready()) {
    const key = `${target.x.toFixed(1)},${target.z.toFixed(1)}`;
    if (!a.path || a.path.key !== key || a.path.version !== pathNav.version()) {
      const r = pathNav.findPath(a.pos, target);
      a.path = { key, version: pathNav.version(), points: r.ok ? r.points : [], idx: 0 };
      a.pathFailed = !r.ok;
    }
    if (a.path.points.length) {
      while (a.path.idx < a.path.points.length - 1 &&
             dist2d(a.pos, a.path.points[a.path.idx]) < 0.45) a.path.idx++;
      steerPt = a.path.points[a.path.idx];
    }
  }
  const steer = steerTarget(a.pos, steerPt, ACTOR_RADIUS, colliders);
  const dx = steer.x - a.pos.x, dz = steer.z - a.pos.z;
  const len = Math.hypot(dx, dz) || 1;
  a.speed = speed;
  actorMove(a, (dx / len) * speed * dt, (dz / len) * speed * dt);
  faceToward(a, steerPt.x, steerPt.z, dt);
  return dist2d(a.pos, target) < 0.3;
}

// ---------------- NPC khách AI ----------------
const SAY = {
  look: ["👀 Sạp này trông hay nè…", "👀 Để xem có gì ngon không.", "👀 Hàng bày đẹp ghê!"],
  ask: (p, price) => [`💬 ${p.emoji} ${p.name} bao nhiêu vậy chủ sạp?`,
    `💬 Giá ${p.name} sao ạ?`, `💬 ${fmt(price)} hả, để em nghĩ chút…`],
  compare: ["🤔 Để qua sạp bên kia so giá đã…", "🤔 Bên kia hình như rẻ hơn thì phải."],
  buy: (p) => [`😍 Lấy em ${p.emoji} ${p.name} nhé!`, `🛍️ Mua luôn, gói lại giùm em!`],
  reject: ["😅 Hơi mắc, để em đi vòng vòng đã…", "🙏 Cảm ơn, em xem thêm chút nữa."],
  rate: (s) => [`⭐${s} Sạp này đáng ghé lại!`, `⭐${s} Phục vụ dễ thương ghé!`],
  stroll: ["🚶 Phố hôm nay đông vui ghê.", "🎵 Đi dạo chợ thích thật.", "☀️ Trời đẹp, đi mua sắm thôi."],
};
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function openStallsForAI() {
  return displayStalls().filter((s) => s.open && s.products.length);
}
/** Sạp tới được gần nhất THEO ĐƯỜNG A* (nearestTarget + kiểm từng sạp);
 *  trong nhóm cách sạp gần nhất <=4m thì chọn ngẫu nhiên cho đỡ dồn 1 sạp.
 *  Không sạp nào tới được -> null. Chưa có PathPro -> ngẫu nhiên như cũ. */
function pickReachableStall(c, stalls) {
  if (!stalls.length) return null;
  if (!pathNav?.ready()) return pick(stalls);
  const stands = stalls.map((s) => ({ id: s.id, x: s.x, z: s.z + 1.85, stall: s }));
  const near = pathNav.nearestTarget(c.pos, stands);
  const scored = [];
  for (const st of stands) {
    const r = pathNav.findPath(c.pos, st);
    if (r.ok) scored.push({ stall: st.stall, length: r.length });
  }
  if (!scored.length) return null;
  scored.sort((a, b) => a.length - b.length);
  if (near?.target?.stall && Math.random() < 0.6) return near.target.stall;
  return pick(scored.filter((x) => x.length <= scored[0].length + 4)).stall;
}
const stallStand = (s) => ({ x: s.x + (Math.random() - 0.5) * 1.2, z: s.z + 1.85 });
function customerAI(c, dt) {
  const ai = c.ai;
  const done = (next, wait) => { ai.state = next; ai.until = time + wait; };
  if (ai.state === "stroll") {
    if (!c.target || dist2d(c.pos, c.target) < 0.4 || time >= ai.until) {
      c.target = { x: clamp(c.pos.x + (Math.random() - 0.5) * 22, -25, 25),
        z: 0.8 + Math.random() * 2.6 };
      ai.until = time + 6;
      if (Math.random() < 0.35) bubble(c, pick(SAY.stroll), 2200);
      // Quyết định tìm sạp.
      const stalls = openStallsForAI();
      if (stalls.length && Math.random() < 0.75) {
        ai.stall = pickReachableStall(c, stalls);
        if (ai.stall) {
          ai.stand = stallStand(ai.stall);
          ai.compared = false;
          done("seek", 20);
        }
      }
    }
    if (ai.state === "stroll" && c.target) moveActorTo(c, c.target, dt, 1.55);
    else c.speed = 0;
  } else if (ai.state === "seek") {
    const s = ai.stall;
    if (!s || time > ai.until) { done("stroll", 2); c.speed = 0; }
    else {
      const arrived = moveActorTo(c, ai.stand ?? stallStand(s), dt, 1.9);
      if (arrived) {
        faceToward(c, s.x, s.z, dt, 20);
        c.speed = 0;
        bubble(c, pick(SAY.look));
        done("look", 1.6 + Math.random() * 1.4);
      } else if (c.pathFailed && pathNav?.ready()) {
        // Sạp bị vật Build/nhà chắn kín: bỏ sạp, đi dạo tiếp, không kẹt.
        bubble(c, "🚧 Sạp này bị chắn đường rồi…");
        ai.stall = null; c.path = null; c.pathFailed = false;
        done("stroll", 2); c.speed = 0;
      }
    }
  } else if (ai.state === "look" && time >= ai.until) {
    const s = ai.stall;
    const p = s ? pick(s.products) : null;
    if (!p) { done("stroll", 1); }
    else {
      ai.product = p;
      const prod = productOf(p.itemId);
      bubble(c, pick(SAY.ask(prod, p.price || prod.price)));
      setAnim(c.parts, "Talk", time, 1.2);
      done("ask", 1.8 + Math.random() * 1.2);
    }
  } else if (ai.state === "ask" && time >= ai.until) {
    const s = ai.stall, p = ai.product;
    if (!s || !p) { done("stroll", 1); }
    else {
      const prod = productOf(p.itemId);
      const price = p.price || prod.price;
      const fair = prod.price * ai.budget;
      // So giá: nếu giá cao và chưa so, đi sạp khác rẻ hơn cùng món.
      if (price > fair && !ai.compared && Math.random() < 0.65) {
        const alt = openStallsForAI().filter((x) => x.id !== s.id &&
          x.products.some((y) => y.itemId === p.itemId &&
            (y.price || prod.price) < price));
        const altStall = alt.length ? pickReachableStall(c, alt) : null;
        if (altStall) {
          bubble(c, pick(SAY.compare));
          ai.stall = altStall;
          ai.stand = stallStand(altStall);
          ai.compared = true;
          done("seek", 20);
        } else { bubble(c, pick(SAY.reject)); done("leave", 1.4); }
      } else if (price <= fair * 1.25) {
        bubble(c, pick(SAY.buy(prod)));
        setAnim(c.parts, "Happy", time, 0.9);
        void customerBuy(c, s, p);
        done("rate", 2.0);
      } else {
        bubble(c, pick(SAY.reject));
        setAnim(c.parts, "Sad", time, 0.8);
        done("leave", 1.4);
      }
    }
  } else if (ai.state === "rate" && time >= ai.until) {
    const stars = (4 + Math.random()).toFixed(1);
    bubble(c, pick(SAY.rate(stars)));
    done("leave", 1.6);
  } else if (ai.state === "leave") {
    c.target = { x: clamp(c.pos.x + (Math.random() - 0.5) * 26, -25, 25), z: 1.6 + Math.random() * 2 };
    moveActorTo(c, c.target, dt, 1.7);
    if (time >= ai.until) { ai.stall = null; ai.product = null; done("stroll", 3 + Math.random() * 4); }
  }
  updateAnim(c.parts, dt, time, c.speed);
  placeLabelAt(c.label, c.pos.x, 1.78, c.pos.z, 26);
  if (c.bubble) {
    if (time > c.bubbleUntil) { c.bubble.remove(); c.bubble = null; }
    else placeLabelAt(c.bubble, c.pos.x, 2.2, c.pos.z, 26);
  }
}
/** Khách mua thật qua server: sạp mình -> ctNpcTick (khách NPC server
 *  mua ở các sạp đang mở, tiền về chủ sạp); sạp người khác -> ctNpcBuy
 *  (khách NPC ghé sạp đó, chống tự mua/trần ngày phía server).
 *  Sạp demo/offline -> chỉ bong bóng, không giả tiền. */
let lastNpcTickAt = 0;
const npcBuyAt = new Map();
async function npcTick(force = false) {
  if (!online.connected || !serverOk) return null;
  if (!force && Date.now() - lastNpcTickAt < 22000) return null;
  lastNpcTickAt = Date.now();
  const res = await ct("ctNpcTick", {}, { quiet: true });
  const sales = res?.sales ?? [];
  const mine = myStallHere();
  for (const sale of sales) {
    if (mine && sale.stallId === mine.id) {
      hrEmit("sell");
      floater(me, `💰 +${fmt(sale.amount)} ${productOf(sale.itemId).emoji} ⭐${sale.stars}`);
      toast(`🛍️ Khách NPC mua ${sale.qty} × ${productOf(sale.itemId).name} ở sạp của bạn: +${fmt(sale.amount)}!`);
    }
  }
  if (sales.length) void fetchState(true);
  return res;
}
async function customerBuy(c, stall, p) {
  const prod = productOf(p.itemId);
  const price = p.price || prod.price;
  if (!stall.demo && online.connected && serverOk) {
    if (stall.mine) { void npcTick(true); return; }
    const last = npcBuyAt.get(stall.id) ?? 0;
    if (Date.now() - last < 65000) { floater(c, `${prod.emoji} −${fmt(price)}`); return; }
    npcBuyAt.set(stall.id, Date.now());
    const kinds = ["thuong", "du-lich", "quen", "san-giam", "kho-tinh"];
    const res = await ct("ctNpcBuy", { stallId: stall.id, itemId: p.itemId, qty: 1,
      customerKind: kinds[Math.floor(Math.random() * kinds.length)] }, { quiet: true });
    if (res?.ok && res.bought) {
      floater(c, `${prod.emoji} −${fmt(res.sale?.amount ?? price)} ⭐${res.sale?.stars ?? ""}`);
      void fetchState(true);
    } else if (res?.ok) {
      bubble(c, "😅 Giá này em chưa ưng lắm…");
    }
    return;
  }
  floater(c, `${prod.emoji} −${fmt(price)}`);
}

// ---------------- Thú cưng đi theo ----------------
async function refreshMyPet() {
  if (!online.connected) return;
  const res = await online.social("petState", {});
  if (res?.ok && typeof res.presence === "string") setMyPet(res.presence);
}
function setMyPet(code) {
  if (code === myPetCode && (code === "" || myPet)) return;
  myPetCode = code;
  myPet?.dispose?.(); myPet = null;
  myPetLabel?.remove(); myPetLabel = null;
  if (!code) return;
  if (!hrPetEmitted) { hrPetEmitted = true; hrEmit("pet"); }
  const { pet, instance } = buildPetFromCode(engine, scene.createRootEntity("MyPet"), code, true);
  myPet = pet;
  myPetPos = { x: me.pos.x - 0.9, z: me.pos.z + 0.5 };
  pet.root.transform.setPosition(myPetPos.x, 0, myPetPos.z);
  const def = PET_BY_ID[instance.speciesId];
  myPetLabel = makeLabel(`${def?.emoji ?? "🐾"} ${esc(instance.name || def?.name || "Thú cưng")} Lv${instance.level}`);
}
function updatePetFollow(pet, pos, ownerPos, ownerYaw, dt, label) {
  const tx = ownerPos.x - Math.sin(ownerYaw) * 0.95 - Math.cos(ownerYaw) * 0.55;
  const tz = ownerPos.z - Math.cos(ownerYaw) * 0.95 + Math.sin(ownerYaw) * 0.55;
  const dx = tx - pos.x, dz = tz - pos.z;
  const d = Math.hypot(dx, dz);
  let speed = 0;
  if (d > 7) { pos.x = tx; pos.z = tz; }
  else if (d > 0.14) {
    speed = Math.min(6.5, d * 3.2);
    pos.x += (dx / d) * Math.min(d, speed * dt);
    pos.z += (dz / d) * Math.min(d, speed * dt);
    pet.root.transform.setRotation(0, (Math.atan2(dx, dz) * 180) / Math.PI, 0);
  }
  pet.root.transform.setPosition(pos.x, 0, pos.z);
  pet.update?.(dt, time, speed);
  if (label) placeLabelAt(label, pos.x, 1.05, pos.z, 26);
}

// ---------------- Người chơi online (presence city-<khu>) ----------------
function syncRemotes(dt) {
  const area = `city-${cur.id}`;
  const seen = new Set();
  for (const p of online.players.values()) {
    if (p.area !== area) continue;
    seen.add(p.id);
    let r = remotes.get(p.id);
    if (!r) {
      const outfit = p.outfit ? decodeOutfit(p.outfit) : outfitFromLegacyChar(p.char);
      if (outfit.modelId === "glb-nam-chinh") outfit.modelId = "nam-ban-hang";
      const parts = buildCharacterModel(engine, scene.createRootEntity("RemoteRoot"), outfit).parts;
      r = mkActor(parts, { x: p.x, z: p.z }, p.name);
      r.target = { x: p.x, z: p.z };
      r.label = makeLabel(titleLabelHtml(p.name, p.level ?? 1, p.titleId));
      r.parts.root.transform.setPosition(p.x, 0, p.z);
      remotes.set(p.id, r);
    }
    r.name = p.name;
    r.label.innerHTML = titleLabelHtml(p.name, p.level ?? 1, p.titleId);
    const auraKey = `${p.titleId ?? ""}|${store.s.auraOthers ?? 2}`;
    if (r.auraKey !== auraKey) {
      r.auraKey = auraKey;
      r.aura?.destroy(); r.aura = null;
      if ((store.s.auraOthers ?? 2) > 0) {
        const rt = titleById(p.titleId) ?? titleForLevel(p.level ?? 1);
        r.aura = buildAura(engine, r.parts.root, titleTier(rt.level), store.s.auraOthers ?? 2);
      }
    }
    r.aura?.update(time);
    r.target = { x: p.x, z: p.z };
    const before = { ...r.pos };
    const k = Math.min(1, dt * 10);
    r.pos.x += (r.target.x - r.pos.x) * k;
    r.pos.z += (r.target.z - r.pos.z) * k;
    r.speed = dt > 0 ? Math.hypot(r.pos.x - before.x, r.pos.z - before.z) / dt : 0;
    r.parts.root.transform.setPosition(r.pos.x, 0, r.pos.z);
    if (r.speed > 0.3) faceToward(r, r.target.x, r.target.z, dt);
    updateAnim(r.parts, dt, time, r.speed);
    placeLabelAt(r.label, r.pos.x, 1.85, r.pos.z, 30);
    const petCode = p.pet ?? "";
    if (petCode !== (r.petCode ?? "")) {
      r.petCode = petCode;
      r.pet?.dispose?.(); r.pet = null;
      r.petLabel?.remove(); r.petLabel = null;
      if (petCode) {
        const built = buildPetFromCode(engine, scene.createRootEntity("RemotePet"), petCode, true);
        r.pet = built.pet;
        r.petPos = { x: r.pos.x - 0.9, z: r.pos.z + 0.5 };
        const def = PET_BY_ID[built.instance.speciesId];
        r.petLabel = makeLabel(`${def?.emoji ?? "🐾"} ${esc(built.instance.name || def?.name || "Thú cưng")} Lv${built.instance.level}`);
      }
    }
    if (r.pet && r.petPos) updatePetFollow(r.pet, r.petPos, r.pos, r.yaw, dt, r.petLabel);
  }
  for (const [id, r] of [...remotes.entries()]) {
    if (!seen.has(id)) {
      r.pet?.dispose?.(); r.petLabel?.remove();
      r.parts.root.destroy(); r.label?.remove();
      remotes.delete(id);
    }
  }
}

// ---------------- Top bar / chat ----------------
function renderTop() {
  $("cp-title").textContent = `${cur.emoji} ${cur.name}`;
  $("cp-cash").textContent = `💰 ${fmt(store.s.cash)}`;
  const w = WEATHERS.find((x) => x.id === weather.kind);
  $("cp-status").textContent = online.connected
    ? `🟢 ${remotes.size + 1} cùng khu · ${w?.emoji ?? ""}${weather.night ? "🌙" : "☀️"}`
    : `⚪ Offline · ${w?.emoji ?? ""}${weather.night ? "🌙" : "☀️"}`;
  const mine = myStallHere();
  const ban = $("cp-btn-ban");
  ban.classList.toggle("open", Boolean(mine?.open));
  ban.innerHTML = `<span class="emo">${mine?.open ? "🟢" : "🧺"}</span>${mine?.open ? "ĐANG BÁN" : "BÁN"}`;
}
function addChat(name, text) {
  const log = $("cp-chat-log");
  const div = document.createElement("div");
  div.innerHTML = `<b>${esc(name)}:</b> ${esc(text)}`;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
  if ($("cp-chat-box").classList.contains("hidden")) {
    unreadChat++;
    const badge = $("cp-chat-badge");
    badge.textContent = String(unreadChat);
    badge.classList.remove("hidden");
  }
}
function toggleChat(force) {
  const boxEl = $("cp-chat-box");
  const show = force ?? boxEl.classList.contains("hidden");
  boxEl.classList.toggle("hidden", !show);
  if (show) {
    unreadChat = 0;
    $("cp-chat-badge").classList.add("hidden");
    $("cp-chat-input").focus();
  }
}
function sendChat() {
  const input = $("cp-chat-input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  addChat(store.s.name, text);
  if (online.connected) online.sendChat(text);
  else toast("⚠️ Offline — chat chỉ hiện ở máy bạn, người khác không thấy.");
  bubble(me, `💬 ${text.slice(0, 44)}`, 3000);
}

// ---------------- Panel ----------------
const TABS = [
  ["map", "🗺️ Khu"], ["stall", "🏪 Sạp"], ["biz", "💼 Kinh doanh"],
  ["staff", "👥 Nhân viên"], ["event", "🎪 Sự kiện"], ["quest", "📋 Nhiệm vụ"],
  ["rank", "🏆 Xếp hạng"], ["build", "🔨 Build"], ["weather", "🌦️ Thời tiết"],
];
function openPanel(tab = panelTab) {
  panelTab = tab;
  $("cp-panel").classList.remove("hidden");
  renderPanel();
  if (tab === "map") hrEmit("map-open");
  else if (tab === "quest") hrEmit("quest");
  else if (tab === "stall") hrEmit("stall-open");
}
function closePanel() { $("cp-panel").classList.add("hidden"); }
const offNote = () => offlineReason()
  ? `<div class="cp-off-note">⚠️ ${esc(offlineReason())} — mục tiền/sạp/nhân viên cần server quyết nên tạm khóa. Bạn vẫn đi dạo 3D, chuyển khu, build local được.</div>`
  : "";
const nameOf = (x) => String(x?.name ?? x?.title ?? x?.label ?? x?.id ?? "Mục");
const descOf = (x) => String(x?.desc ?? x?.description ?? x?.detail ?? "");
function genericRows(list, btnLabel, act, emptyText) {
  if (!list.length) return `<p class="mg-muted">${emptyText}</p>`;
  return list.map((x, i) => `<div class="cp-list-row"><span class="grow">
    <b>${esc(x.emoji ?? "")} ${esc(nameOf(x))}</b>
    ${descOf(x) ? `<br><span class="mg-muted">${esc(descOf(x))}</span>` : ""}
    ${x.progress !== undefined && x.goal ? `<div class="cp-bar"><i style="width:${clamp((x.progress / x.goal) * 100, 0, 100)}%"></i></div>
      <span class="mg-muted">${fmt(x.progress)}/${fmt(x.goal)}</span>` : ""}
    ${x.reward ? `<br><span class="mg-muted">Thưởng ${fmt(x.reward)}</span>` : ""}
    ${x.cost || x.price ? `<br><span class="mg-muted">Giá ${fmt(x.cost ?? x.price)}</span>` : ""}
    </span>${btnLabel ? `<button class="mg-btn small" data-act="${act}" data-i="${i}">${btnLabel}</button>` : ""}
    </div>`).join("");
}
function renderPanel() {
  $("cp-tabs").innerHTML = TABS.map(([id, label]) =>
    `<button class="cp-tab ${id === panelTab ? "sel" : ""}" data-tab="${id}">${label}</button>`).join("");
  $("cp-tabs").querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = () => { panelTab = b.dataset.tab; renderPanel(); };
  });
  const titles = { map: "🗺️ Bản đồ 15 khu City Pro", stall: "🏪 Sạp hàng của bạn",
    biz: "💼 Kinh doanh: sỉ · chế biến · giao hàng", staff: "👥 Nhân viên",
    event: "🎪 Sự kiện & chợ đêm", quest: "📋 Nhiệm vụ & cộng đồng",
    rank: "🏆 Xếp hạng thành phố", build: "🔨 Build Mode trang trí",
    weather: "🌦️ Thời tiết & ngày đêm" };
  $("cp-panel-title").textContent = titles[panelTab] ?? "🏙️ City Pro";
  const body = $("cp-panel-body");
  if (panelTab === "map") body.innerHTML = panelMap();
  else if (panelTab === "stall") body.innerHTML = panelStall();
  else if (panelTab === "biz") body.innerHTML = panelBiz();
  else if (panelTab === "staff") body.innerHTML = panelStaff();
  else if (panelTab === "event") body.innerHTML = panelEvent();
  else if (panelTab === "quest") body.innerHTML = panelQuest();
  else if (panelTab === "rank") body.innerHTML = panelRank();
  else if (panelTab === "build") body.innerHTML = panelBuild();
  else if (panelTab === "weather") body.innerHTML = panelWeather();
  body.querySelectorAll("[data-act]").forEach((b) => {
    b.onclick = () => void panelAction(b.dataset.act, b.dataset, b);
  });
  renderTop();
}
function panelMap() {
  return `${offNote()}
    <p class="mg-muted">Đang ở <b>${cur.emoji} ${esc(cur.name)}</b> — ${esc(cur.desc)}
    Chuyển khu bằng bản đồ này hoặc đi qua cổng ⬅️➡️ hai đầu phố.</p>
    <div class="cp-grid">${DISTRICTS.map((d) => {
      const here = d.id === cur.id;
      const count = [...online.players.values()].filter((p) => p.area === `city-${d.id}`).length;
      const ds = districtState(d.id);
      const locked = serverOk && !districtUnlocked(d.id);
      return `<button class="cp-card ${here ? "sel" : ""}" data-act="goto" data-id="${d.id}" ${here ? "disabled" : ""}>
        <span class="big">${d.emoji}</span><b>${locked ? "🔒 " : ""}${esc(d.name.replace("Khu ", "").replace("Phố ", ""))}</b><br>
        <span class="mg-muted">${here ? "📍 Đang ở đây" : esc(d.goods.slice(0, 3).map((g) => productOf(g).emoji).join(" "))}
        ${online.connected && count ? ` · 👥${count}` : ""}
        ${locked && ds ? `<br>mở khóa ${fmt(ds.unlockCost)} · Lv${ds.levelReq}` : ""}</span></button>`;
    }).join("")}</div>
    ${serverOk && !districtUnlocked(cur.id) ? `<div class="cp-off-note">🔒 Khu này chưa mở khóa:
      cần cấp ${districtState(cur.id)?.levelReq ?? "?"} + phí ${fmt(districtState(cur.id)?.unlockCost ?? 0)}
      ${districtState(cur.id) && !districtState(cur.id).communityUnlocked
        ? `· cộng đồng ${fmt(districtState(cur.id).communityProgress)}/${fmt(districtState(cur.id).communityTarget)} điểm` : ""}.
      Vẫn đi dạo được, mua sạp/build cần mở khóa.
      <div class="cp-row"><button class="mg-btn small primary" data-act="district-unlock">🔓 Mở khóa khu này</button></div></div>` : ""}
    <h3>🚶 Đi nhanh</h3>
    <div class="cp-row">
      <a class="mg-btn small ghost" href="${pageHref("../index.html")}">🏠 Trang chủ</a>
      <a class="mg-btn small ghost" href="${pageHref("home.html")}">🏮 Sảnh Mapgame</a>
      <a class="mg-btn small ghost" href="${pageHref("shop.html")}">🧺 Chợ bán đồ</a>
      <a class="mg-btn small" href="${pageHref("battle.html")}">🥊 Đấu trường</a>
    </div>
    <p class="mg-muted">Click/chạm người chơi khác để kết bạn, giao dịch, thách đấu, tặng quà…
    Click sạp để xem, click NPC để nói chuyện, click mặt đất để đi tới.</p>`;
}
function panelStall() {
  const mine = myStallHere();
  const stalls = displayStalls();
  const emptySlots = SLOT_XS.map((_, i) => i).filter((i) => !stalls.some((s) => s.slot === i));
  let html = offNote();
  if (mine && !mine.placed) {
    html += `<h3>📍 Sạp ${esc(mine.kindName || mine.kind)} chưa đặt vị trí</h3>
      <p class="mg-muted">Chọn ô trống ở ${esc(cur.name)} để đặt sạp xuống phố rồi mới mở bán được.</p>
      ${emptySlots.length ? emptySlots.map((slot) => `
        <div class="cp-list-row"><span class="grow">🏪 <b>Ô sạp #${slot + 1}</b></span>
        <button class="mg-btn small primary" data-act="stall-place" data-slot="${slot}">📍 Đặt sạp tại đây</button></div>`).join("")
        : `<p class="mg-muted">Khu này hết ô trống — chuyển khu khác đặt sạp.</p>`}`;
  } else if (mine) {
    html += `<h3>⭐ Sạp của bạn — cấp ${mine.tier} ${mine.open ? "🟢 Đang mở" : "🔒 Đang đóng"}</h3>
      <p class="mg-muted">Biển: <b>${esc(mine.sign || "Chưa đặt tên")}</b> · Ô #${mine.slot + 1}
      ${mine.rating ? ` · ⭐${mine.rating.toFixed(1)}` : ""} · Hệ số giá ×${mine.priceMul}</p>
      <div class="cp-row">
        <button class="mg-btn small primary" data-act="stall-open">${mine.open ? "🔒 Đóng sạp" : "🟢 Mở sạp BÁN"}</button>
        <button class="mg-btn small" data-act="stall-upgrade">⬆️ Nâng cấp</button>
        <button class="mg-btn small ghost" data-act="stall-rotate">🔄 Xoay sạp</button>
        <button class="mg-btn small ghost" data-act="stall-promo">🏷️ Khuyến mãi −10%</button>
        ${mine.owned ? "" : `<button class="mg-btn small ghost" data-act="stall-rent-renew">📅 Gia hạn thuê</button>`}
      </div>
      <p class="mg-muted">Doanh thu ${fmt(mine.revenue)} · đã bán ${mine.soldQty} món
      ${mine.promoPct ? ` · đang khuyến mãi −${mine.promoPct}%` : ""}
      ${mine.owned ? " · sạp sở hữu" : " · sạp thuê"}</p>
      <h3>🪧 Biển hiệu & phong cách</h3>
      <div class="cp-row">
        <input class="cp-input" type="text" id="cp-sign-input" maxlength="28"
          placeholder="Tên biển hiệu…" value="${esc(mine.sign)}" />
        <button class="mg-btn small" data-act="stall-style">Lưu biển</button>
      </div>
      <div class="cp-row">${STALL_STYLES.map((s) =>
        `<button class="mg-btn small ${mine.style === s.id ? "primary" : "ghost"}"
          data-act="stall-style-id" data-id="${s.id}">${s.name}</button>`).join("")}</div>
      <h3>🏷️ Giá & tồn kho</h3>
      ${mine.products.length ? mine.products.map((p, i) => {
        const prod = productOf(p.itemId);
        return `<div class="cp-list-row"><span class="grow">${prod.emoji} <b>${esc(prod.name)}</b>
          <span class="mg-muted">tồn sạp ${p.qty} · giá ${fmt(p.price || prod.price)} · kho bạn ${S.inventory[p.itemId] ?? store.s.inventory[p.itemId] ?? 0}</span></span>
          <input class="cp-input" type="number" id="cp-price-${i}" value="${p.price || prod.price}" min="1000" step="1000" />
          <button class="mg-btn small" data-act="stall-price" data-i="${i}">Đặt giá</button>
          <button class="mg-btn small ghost" data-act="stall-stock" data-i="${i}">+10 kho</button></div>`;
      }).join("") : `<p class="mg-muted">Chưa có hàng trên sạp — nhập hàng ở tab Kinh doanh hoặc bấm nạp hàng mẫu của khu.</p>
        <button class="mg-btn small" data-act="stall-stock-all">📦 Nạp hàng từ kho lên sạp</button>`}
      <h3>🧩 Mẫu sạp (template)</h3>
      <div class="cp-row">
        <input class="cp-input" type="text" id="cp-template-name" maxlength="24" placeholder="Tên mẫu…" />
        <button class="mg-btn small" data-act="template-save">💾 Lưu mẫu</button>
      </div>
      ${genericRows(S.templates, "Áp dụng", "template-load", "Chưa có mẫu nào (server trả về khi có).")}`;
  } else {
    const kindSel = stallKindSel ?? DISTRICT_FOCUS[cur.id];
    html += `<h3>🏪 Bạn chưa có sạp ở ${esc(cur.name)}</h3>
      <p class="mg-muted">Chọn loại sạp rồi ô trống để mua đứt/thuê (server quyết giá/tiền, tối đa 3 sạp).
      ${serverOk ? "" : "Hiện đang xem phố demo offline — sạp NPC chỉ để ngắm, không giả giao dịch."}</p>
      <div class="cp-row">${STALL_KINDS.map((k) =>
        `<button class="mg-btn small ${kindSel === k.id ? "primary" : "ghost"}"
          data-act="stall-kind" data-id="${k.id}">${k.emoji} ${k.name}</button>`).join("")}</div>
      ${emptySlots.length ? emptySlots.map((slot) => `
        <div class="cp-list-row"><span class="grow">🏪 <b>Ô sạp #${slot + 1}</b>
        <span class="mg-muted">gần ${slot < 3 ? "cổng trái" : "cổng phải"} phố</span></span>
        <button class="mg-btn small primary" data-act="stall-buy" data-slot="${slot}">💰 Mua sạp</button>
        <button class="mg-btn small" data-act="stall-rent" data-slot="${slot}">📅 Thuê sạp</button></div>`).join("")
        : `<p class="mg-muted">Khu này hết ô trống — thử khu khác trên bản đồ.</p>`}`;
  }
  html += `<h3>🏘️ Sạp trong khu (${stalls.length}/6)</h3>` +
    (stalls.length ? stalls.map((s) => `<div class="cp-list-row">
      <span class="grow">${s.mine ? "⭐" : "🏪"} <b>${esc(s.sign || s.ownerName || "Sạp")}</b>
      <span class="mg-muted">${esc(s.ownerName)} · cấp ${s.tier} · ${s.open ? "🟢 mở" : "🔒 đóng"}
      ${s.demo ? " · demo" : ""}${s.rating ? ` · ⭐${s.rating.toFixed(1)}` : ""}</span></span>
      <button class="mg-btn small ghost" data-act="stall-visit" data-x="${s.x}">🚶 Tới xem</button></div>`).join("")
      : `<p class="mg-muted">Chưa có sạp nào trong khu.</p>`);
  return html;
}
function catalogGoods() {
  const fromCatalog = asArray(S.catalog?.goods);
  if (fromCatalog.length) {
    return fromCatalog.map((g) => ({ id: String(g.itemId ?? g.id ?? ""),
      name: String(g.name ?? g.itemId ?? ""), emoji: g.emoji ?? productOf(g.itemId).emoji,
      category: g.category ?? "", wholesale: Number(g.wholesale ?? 0),
      price: Number(g.refPrice ?? g.price ?? productOf(g.itemId).price) }))
      .filter((g) => g.id);
  }
  return [...new Set([...cur.goods, ...GOODS.slice(0, 8).map((g) => g.id)])]
    .map((id) => ({ ...productOf(id), wholesale: Math.round(productOf(id).price / 2) }));
}
function panelBiz() {
  const goods = catalogGoods();
  return `${offNote()}
    <h3>📦 Mua sỉ (chợ đầu mối giao tận sạp)</h3>
    ${goods.map((g, i) => `<div class="cp-list-row"><span class="grow">${g.emoji} <b>${esc(g.name)}</b>
      <span class="mg-muted">giá sỉ ${fmt(g.wholesale || g.price)} · bán tham chiếu ${fmt(g.price)} · kho bạn có ${S.inventory[g.id] ?? store.s.inventory[g.id] ?? 0}</span></span>
      <input class="cp-input" type="number" id="cp-ws-qty-${i}" value="10" min="1" max="999" />
      <button class="mg-btn small" data-act="wholesale" data-i="${i}">Mua sỉ</button></div>`).join("")}
    <h3>🍳 Chế biến / sản xuất</h3>
    ${S.recipes.length ? genericRows(S.recipes, "Chế biến", "produce", "")
      : `<p class="mg-muted">Server chưa trả công thức — thử chế biến món đặc trưng khu:</p>
        <div class="cp-row">${cur.goods.map((id) => {
          const g = productOf(id);
          return `<button class="mg-btn small ghost" data-act="produce-good" data-id="${id}">${g.emoji} ${esc(g.name)}</button>`;
        }).join("")}</div>`}
    <h3>🚚 Đơn giao hàng hôm nay</h3>
    ${S.deliveryOffers.length ? S.deliveryOffers.map((d, i) => `<div class="cp-list-row">
      <span class="grow">${d.emoji ?? "📦"} <b>${esc(d.name ?? d.itemId)}</b> ×${d.qty}
      <span class="mg-muted">giao tới ${esc(DISTRICT_BY_ID[d.district]?.name ?? d.district ?? "")}
      · thưởng ${fmt(d.reward)} · kho bạn có ${S.inventory[d.itemId] ?? store.s.inventory[d.itemId] ?? 0}</span></span>
      <button class="mg-btn small" data-act="delivery-accept" data-i="${i}">Nhận đơn</button></div>`).join("")
      : `<p class="mg-muted">Server chưa trả đơn giao hàng.</p>`}
    <h3>🛵 Đơn bạn đang giao (${S.deliveries.length})</h3>
    ${S.deliveries.length ? S.deliveries.map((d, i) => `<div class="cp-list-row">
      <span class="grow">${d.emoji ?? "📦"} <b>${esc(d.name ?? d.itemId)}</b> ×${d.qty}
      <span class="mg-muted">thưởng ${fmt(d.reward)}</span></span>
      <button class="mg-btn small primary" data-act="delivery-complete" data-i="${i}">Hoàn thành</button></div>`).join("")
      : `<p class="mg-muted">Chưa nhận đơn nào.</p>
        <button class="mg-btn small ghost" data-act="refresh">🔄 Làm mới dữ liệu</button>`}`;
}
function panelStaff() {
  const roles = asArray(S.catalog?.employeeRoles).length
    ? S.catalog.employeeRoles
    : [{ id: "ban-hang", name: "Nhân viên bán hàng", emoji: "🧑‍💼", hireCost: 200000, wageDay: 50000 },
       { id: "thu-ngan", name: "Thu ngân", emoji: "🧾", hireCost: 300000, wageDay: 70000 },
       { id: "giao-hang", name: "Nhân viên giao hàng", emoji: "🛵", hireCost: 250000, wageDay: 60000 },
       { id: "quan-ly", name: "Quản lý sạp", emoji: "👔", hireCost: 1000000, wageDay: 200000 }];
  const mine = myStallHere();
  return `${offNote()}
    <h3>👥 Nhân viên của bạn (${S.employees.length})</h3>
    ${S.employees.length ? S.employees.map((e, i) => `<div class="cp-list-row">
      <span class="grow">${e.emoji ?? "🧑‍💼"} <b>${esc(e.name ?? nameOf(e))}</b>
      <span class="mg-muted">${esc(e.roleName ?? e.role ?? "")} · Lv${e.level ?? 1}
      · lương ${fmt(e.wageDay ?? 0)}/ngày${e.owed ? ` · nợ lương ${fmt(e.owed)}` : ""}
      ${e.stallId ? " · đang trực sạp" : " · chưa phân công"}
      ${e.soldTotal ? ` · đã bán ${e.soldTotal} món` : ""}</span></span>
      <button class="mg-btn small" data-act="employee-assign" data-i="${i}" ${mine ? "" : "disabled"}>Trực sạp này</button>
      <button class="mg-btn small ghost" data-act="employee-pay" data-i="${i}">Trả lương</button>
      <button class="mg-btn small ghost" data-act="employee-upgrade" data-i="${i}">⬆️</button></div>`).join("")
      : `<p class="mg-muted">Chưa có nhân viên — thuê người trực sạp để sạp bán được cả khi bạn đi khu khác.</p>`}
    <h3>📝 Tuyển nhân viên</h3>
    <div class="cp-row">
      ${roles.map((r) => `<button class="mg-btn small" data-act="employee-hire" data-role="${r.id}">
        ${r.emoji} ${esc(r.name)} · thuê ${fmt(r.hireCost)}</button>`).join("")}
    </div>
    <p class="mg-muted">Lương/kỹ năng do server quyết. Sạp chỉ bán khi chủ online hoặc có nhân viên đang trực đã trả lương.</p>`;
}
function panelEvent() {
  const localNight = isNightByClock();
  const catalogEvents = asArray(S.catalog?.events);
  return `${offNote()}
    ${eventInfo ? `<div class="cp-off-note">🎪 Đang diễn ra: <b>${esc(eventInfo.name)}</b>
      ${esc(eventInfo.desc)}${eventInfo.progress ? ` · điểm của bạn ${fmt(eventInfo.progress)}` : ""}
      ${eventInfo.joined ? " · đã tham gia" : ""}</div>
      <div class="cp-row">
        <button class="mg-btn small" data-act="event-join">🎪 Tham gia sự kiện</button>
        <button class="mg-btn small primary" data-act="event-claim">🎁 Nhận thưởng mốc điểm</button>
      </div>` : `<p class="mg-muted">Hiện không có sự kiện đang diễn ra (server luân phiên theo lịch/cuối tuần).</p>`}
    <h3>🗓️ Lịch sự kiện thành phố</h3>
    ${catalogEvents.length ? catalogEvents.map((e) => `<div class="cp-list-row">
      <span class="grow">${e.emoji ?? "🎪"} <b>${esc(e.name)}</b>
      <span class="mg-muted">nhu cầu ×${e.demandMul ?? 1}${e.focusCat ? ` · ngành ${esc(e.focusCat)} ×${e.focusMul}` : ""}</span></span>
      ${eventInfo && eventInfo.id === e.id ? "<b>Đang diễn ra</b>" : ""}</div>`).join("")
      : `<p class="mg-muted">Server chưa trả lịch sự kiện.</p>`}
    <h3>🌙 Chợ đêm</h3>
    <p class="mg-muted">${localNight
      ? "Đang là ban đêm — đèn lồng/biển hiệu đã sáng, khách chợ đêm đông hơn ở Khu Sự Kiện + Phố Ẩm Thực."
      : "Chợ đêm sáng đèn khi trời tối (tab Thời tiết bật 🌙 để xem trước). Khu Sự Kiện trang trí đèn lồng quanh năm."}</p>
    <div class="cp-row">
      <button class="mg-btn small" data-act="goto" data-id="su-kien">🎪 Tới Khu Sự Kiện</button>
      <button class="mg-btn small ghost" data-act="night-preview">🌙 Xem phố ban đêm</button>
      <button class="mg-btn small ghost" data-act="refresh">🔄 Làm mới</button>
    </div>`;
}
function panelQuest() {
  const ds = districtState(cur.id);
  const otherStalls = displayStalls().filter((s) => !s.mine && !s.demo);
  return `${offNote()}
    <h3>📋 Nhiệm vụ ngày</h3>
    ${S.quests.length ? S.quests.map((q, i) => `<div class="cp-list-row">
      <span class="grow">${q.emoji ?? "📋"} <b>${esc(q.name)}</b>
      <span class="mg-muted">thưởng ${fmt(q.reward)}${q.claimed ? " · đã nhận" : q.done ? " · hoàn thành!" : ""}</span>
      <div class="cp-bar"><i style="width:${clamp(((q.progress ?? 0) / (q.target || 1)) * 100, 0, 100)}%"></i></div>
      <span class="mg-muted">${fmt(q.progress ?? 0)}/${fmt(q.target ?? 0)}</span></span>
      <button class="mg-btn small" data-act="quest-claim" data-i="${i}" ${q.done && !q.claimed ? "" : "disabled"}>Nhận thưởng</button></div>`).join("")
      : `<p class="mg-muted">Server chưa trả nhiệm vụ — bán hàng/giao hàng để mở nhiệm vụ.</p>`}
    <h3>🤝 Cộng đồng ${esc(cur.name)}</h3>
    ${ds ? `<p class="mg-muted">${ds.communityUnlocked
        ? "Khu đã được cộng đồng mở khóa 🎉"
        : `Tiến trình mở khu: ${fmt(ds.communityProgress)}/${fmt(ds.communityTarget)} điểm`}
      · doanh thu khu ${fmt(ds.revenue ?? 0)} · ${ds.stalls ?? 0} sạp đang đặt</p>
      ${!ds.communityUnlocked && ds.communityTarget ? `<div class="cp-bar"><i style="width:${clamp((ds.communityProgress / ds.communityTarget) * 100, 0, 100)}%"></i></div>` : ""}`
      : `<p class="mg-muted">Đóng góp xây dựng khu phố để mở khóa khu mới cho cả cộng đồng.</p>`}
    <div class="cp-row">
      <input class="cp-input" type="number" id="cp-contrib-amt" value="50000" min="1000" step="10000" />
      <button class="mg-btn small primary" data-act="community-contrib">❤️ Đóng góp</button>
    </div>
    <h3>⭐ Bình chọn sạp trong khu</h3>
    ${otherStalls.length ? otherStalls.map((s) => `<div class="cp-list-row">
      <span class="grow">🏪 <b>${esc(s.sign || s.ownerName)}</b>
      <span class="mg-muted">${esc(s.ownerName)} · ⭐${(s.rating || 0).toFixed(1)} · ${s.votes} vote</span></span>
      <button class="mg-btn small" data-act="vote-stall" data-id="${s.id}">⭐ Vote 5 sao</button></div>`).join("")
      : `<p class="mg-muted">Chưa có sạp người chơi khác trong khu để bình chọn (không tự vote sạp mình).</p>`}`;
}
function panelRank() {
  return `${offNote()}
    <h3>🏆 Bảng xếp hạng chủ sạp</h3>
    ${S.rankings.length ? S.rankings.slice(0, 20).map((r, i) => `<div class="cp-list-row">
      <span class="grow">${["🥇", "🥈", "🥉"][i] ?? `#${i + 1}`} <b>${esc(r.stallName || r.name || r.ownerName || "Chủ sạp")}</b>
      <span class="mg-muted">${r.district ? esc(r.district) + " · " : ""}
      ${r.score !== undefined ? fmt(r.score) + " điểm" : r.revenue !== undefined ? fmt(r.revenue) : ""}
      ${r.rating ? ` · ⭐${Number(r.rating).toFixed(1)}` : ""}</span></span></div>`).join("")
      : `<p class="mg-muted">Server chưa trả xếp hạng — bấm làm mới sau khi bán hàng.</p>`}
    <div class="cp-row"><button class="mg-btn small" data-act="rankings">🔄 Tải xếp hạng</button></div>
    <p class="mg-muted">Bạn: Lv${store.s.level} · 💰 ${fmt(store.s.cash)} · ${esc(cur.emoji)} ${esc(cur.name)}</p>`;
}
function panelBuild() {
  return `<p class="mg-muted">Chọn vật → chạm mặt đất xem trước (vòng vàng) → <b>Đặt</b>.
    Chạm vật đã đặt để chọn rồi xoay/phóng/xóa. Undo/redo đủ cả.
    ${offlineReason() ? "Offline: lưu local trên máy này." : "Online: đồng bộ server ctBuild*."}</p>
    <div class="cp-grid">${DECOR_KINDS.map((d) =>
      `<button class="cp-card ${build.kind === d.id ? "sel" : ""}" data-act="build-kind" data-id="${d.id}">
        <span class="big">${d.emoji}</span><b>${d.name}</b><br><span class="mg-muted">${serverOk ? fmt(d.cost) : "local"}</span></button>`).join("")}</div>
    <div class="cp-row" style="margin-top:8px">
      <button class="mg-btn small primary" data-act="build-on">${build.on ? "🔨 Đang Build (chạm để tắt)" : "🔨 Bật Build Mode"}</button>
      <button class="mg-btn small" data-act="build-place">✅ Đặt trước mặt</button>
      <button class="mg-btn small ghost" data-act="build-undo">↩️ Undo</button>
      <button class="mg-btn small ghost" data-act="build-redo">↪️ Redo</button>
    </div>
    <div class="cp-row">
      <button class="mg-btn small" data-act="build-save">💾 Lưu bố cục</button>
      <button class="mg-btn small ghost" data-act="build-load">📂 Tải bố cục</button>
      <span class="mg-muted">Đã đặt ${build.items.length} vật ở khu này</span>
    </div>
    ${build.items.length ? build.items.map((it) => {
      const d = DECOR_KINDS.find((x) => x.id === it.kind);
      return `<div class="cp-list-row"><span class="grow">${d?.emoji ?? "🧱"} <b>${d?.name ?? it.kind}</b>
        <span class="mg-muted">(${it.x.toFixed(1)}, ${it.z.toFixed(1)}) · xoay ${Math.round(it.rot)}° · ×${it.scale.toFixed(2)}</span></span>
        <button class="mg-btn small ghost" data-act="build-select" data-id="${it.id}">Chọn</button></div>`;
    }).join("") : `<p class="mg-muted">Chưa đặt vật nào ở khu này.</p>`}`;
}
function panelWeather() {
  const w = WEATHERS.find((x) => x.id === weather.kind);
  return `<p class="mg-muted">Hiện tại: <b>${w?.emoji} ${w?.name}</b> · ${weather.night ? "🌙 Ban đêm (đèn/biển sáng)" : "☀️ Ban ngày"}
    ${weather.label ? `· ${esc(weather.label)}` : ""}${weather.auto ? " · tự động theo giờ thật" : " · xem trước thủ công"}</p>
    <h3>🌦️ Đổi thời tiết xem trước</h3>
    <div class="cp-grid">${WEATHERS.map((x) =>
      `<button class="cp-card ${weather.kind === x.id ? "sel" : ""}" data-act="weather" data-id="${x.id}">
        <span class="big">${x.emoji}</span><b>${x.name}</b></button>`).join("")}</div>
    <div class="cp-row" style="margin-top:8px">
      <button class="mg-btn small ${weather.night ? "ghost" : "primary"}" data-act="daynight" data-id="day">☀️ Ban ngày</button>
      <button class="mg-btn small ${weather.night ? "primary" : "ghost"}" data-act="daynight" data-id="night">🌙 Ban đêm</button>
      <button class="mg-btn small ghost" data-act="weather-auto">🕐 Tự động theo giờ</button>
      <button class="mg-btn small ghost" data-act="weather-server">📡 Hỏi server</button>
    </div>
    <p class="mg-muted">Mưa: đường ướt + vũng nước + đèn sáng. Sương: tầm nhìn ngắn lại.
    Thời tiết chuẩn do server quyết (ctWeather) — nút trên chỉ xem trước ở máy bạn.</p>`;
}

async function gotoDistrict(id, spawnX = 0) {
  const d = DISTRICT_BY_ID[id];
  if (!d || d.id === cur.id) return false;
  build.selected = null; build.undo = []; build.redo = [];
  buildDistrict(d, spawnX);
  hrEmit("map-open");
  hrRefreshDestinations(true);
  if (serverOk) syncBuildFromServer();
  else { build.items = loadBuildLocal()[d.id] ?? []; renderBuildItems(); }
  toast(`${d.emoji} Đã tới ${d.name} — ${d.desc}`, 4200);
  bubble(me, `${d.emoji} ${d.name}!`, 2400);
  await fetchState(true);
  refreshStalls();
  return true;
}
async function afterMutation(res, okText) {
  if (res?.ok) {
    if (okText) toast(okText);
    await fetchState(true);
    refreshStalls();
    renderPanel();
    renderTop();
  }
  return res;
}
async function panelAction(act, data) {
  const mine = myStallHere();
  const stallPayload = mine ? { stallId: mine.id, id: mine.id, slot: mine.slot } : {};
  if (act === "goto") { closePanel(); stallKindSel = DISTRICT_FOCUS[data.id]; await gotoDistrict(data.id); }
  else if (act === "refresh") { await fetchState(false); renderPanel(); }
  else if (act === "district-unlock") {
    await afterMutation(await ct("ctDistrictUnlock", {}), `🔓 Đã mở khóa ${cur.name}!`);
  } else if (act === "stall-kind") {
    stallKindSel = data.id; renderPanel();
  } else if (act === "stall-buy" || act === "stall-rent") {
    const slot = Number(data.slot);
    const kind = stallKindSel ?? DISTRICT_FOCUS[cur.id];
    const res = await ct(act === "stall-buy" ? "ctStallBuy" : "ctStallRent", { kind });
    if (res?.ok) {
      const stallId = res.stall?.id ?? S.myStall?.id ?? "";
      const pos = slotServerPos(cur.id, slot);
      const placed = await ct("ctStallPlace", { stallId, x: pos.x, z: pos.z, rot: 0 });
      await afterMutation(placed?.ok ? placed : res,
        placed?.ok ? `🎉 Đã ${act === "stall-buy" ? "mua" : "thuê"} + đặt sạp ở ô #${slot + 1}! Nạp hàng rồi BÁN nhé.`
          : "🎉 Đã có sạp nhưng chưa đặt được vị trí — chọn ô trống trong panel Sạp.");
    }
  } else if (act === "stall-place") {
    const slot = Number(data.slot);
    const pos = slotServerPos(cur.id, slot);
    await afterMutation(await ct("ctStallPlace", { ...stallPayload, x: pos.x, z: pos.z, rot: 0 }),
      `📍 Đã đặt sạp ở ô #${slot + 1}!`);
  } else if (act === "stall-rent-renew") {
    await afterMutation(await ct("ctStallRent", stallPayload), "📅 Đã gia hạn thuê sạp thêm 7 ngày.");
  } else if (act === "stall-promo") {
    await afterMutation(await ct("ctStallPromo", { ...stallPayload, promoPct: 10, days: 1 }),
      "🏷️ Đã chạy khuyến mãi −10% trong 1 ngày.");
  } else if (act === "stall-open") {
    const res = await ct("ctStallOpen", { ...stallPayload, open: !mine?.open });
    await afterMutation(res, mine?.open ? "🔒 Đã đóng sạp." : "🟢 Sạp đã mở — khách đang tới!");
    if (res?.ok && !mine?.open) { hrEmit("stall-open"); void npcTick(true); }
  } else if (act === "stall-upgrade") {
    await afterMutation(await ct("ctStallUpgrade", stallPayload), "⬆️ Sạp đã nâng cấp, trông hoành tráng hơn!");
  } else if (act === "stall-move") {
    let slot = 0, best = 1e9;
    SLOT_XS.forEach((sx, i) => { const d = Math.abs(sx - me.pos.x); if (d < best) { best = d; slot = i; } });
    const pos = slotServerPos(cur.id, slot);
    await afterMutation(await ct("ctStallMove", { ...stallPayload, x: pos.x, z: pos.z }),
      `📍 Đã dời sạp tới ô #${slot + 1}.`);
  } else if (act === "stall-rotate") {
    const rot = ((mine?.rot ?? 0) + 15) % 360;
    await afterMutation(await ct("ctStallRotate", { ...stallPayload, rot }), "🔄 Đã xoay sạp.");
  } else if (act === "stall-style" || act === "stall-style-id") {
    const sign = $("cp-sign-input")?.value?.trim() ?? mine?.sign ?? "";
    const color = act === "stall-style-id" ? data.id : mine?.style ?? "do";
    await afterMutation(await ct("ctStallStyle",
      { ...stallPayload, name: sign, color }), "🪧 Đã cập nhật biển hiệu/màu sạp.");
  } else if (act === "stall-price") {
    const p = mine?.products[Number(data.i)];
    const price = Number($(`cp-price-${data.i}`)?.value ?? 0);
    if (!p || !(price > 0)) { toast("🏷️ Giá không hợp lệ."); return; }
    await afterMutation(await ct("ctStallPrice",
      { ...stallPayload, itemId: p.itemId, price }), `🏷️ Đã đặt giá ${productOf(p.itemId).name}: ${fmt(price)}.`);
  } else if (act === "stall-stock") {
    const p = mine?.products[Number(data.i)];
    if (!p) return;
    const have = S.inventory[p.itemId] ?? store.s.inventory[p.itemId] ?? 0;
    if (have <= 0) { toast(`📦 Kho không có ${productOf(p.itemId).name} — mua sỉ ở tab Kinh doanh trước.`); return; }
    await afterMutation(await ct("ctStallStock",
      { ...stallPayload, itemId: p.itemId, qty: Math.min(10, have) }), "📦 Đã nạp hàng từ kho lên sạp.");
  } else if (act === "stall-stock-all") {
    // Nạp mọi món đúng loại sạp đang có trong kho (server kiểm category).
    const goods = catalogGoods().filter((g) => !mine?.kind || g.category === mine.kind);
    let moved = 0;
    for (const g of goods) {
      const have = S.inventory[g.id] ?? store.s.inventory[g.id] ?? 0;
      if (have <= 0) continue;
      const r = await ct("ctStallStock", { ...stallPayload, itemId: g.id, qty: Math.min(20, have) },
        { quiet: true });
      if (r?.ok) moved++;
    }
    if (moved) await afterMutation({ ok: true }, `📦 Đã nạp ${moved} mặt hàng từ kho lên sạp.`);
    else toast("📦 Kho chưa có hàng đúng loại sạp — mua sỉ ở tab Kinh doanh trước.", 5200);
  } else if (act === "stall-visit") {
    closePanel();
    walkToPoint(Number(data.x), 0.4, "sạp");
  } else if (act === "template-save") {
    const name = $("cp-template-name")?.value?.trim() || `Mẫu ${cur.name}`;
    await afterMutation(await ct("ctStallTemplateSave", { ...stallPayload, template: name, name }),
      `🧩 Đã lưu mẫu sạp "${name}".`);
  } else if (act === "template-load") {
    const t = S.templates[Number(data.i)];
    await afterMutation(await ct("ctStallTemplateLoad",
      { ...stallPayload, template: t?.name ?? t?.id ?? "", name: nameOf(t) }), "🧩 Đã áp dụng mẫu sạp.");
  } else if (act === "wholesale") {
    const g = catalogGoods()[Number(data.i)];
    const qty = clamp(Number($(`cp-ws-qty-${data.i}`)?.value ?? 10) || 10, 1, 999);
    const res = await ct("ctWholesale", { itemId: g.id, qty });
    await afterMutation(res, `📦 Đã mua sỉ ${qty} × ${g.emoji} ${g.name}.`);
    if (res?.ok) hrEmit("wholesale");
  } else if (act === "produce" || act === "produce-good") {
    const recipe = act === "produce" ? S.recipes[Number(data.i)] : null;
    if (!recipe) { toast("🍳 Chưa có công thức từ server — mở lại tab Kinh doanh sau khi nối server."); return; }
    await afterMutation(await ct("ctProduce", { recipe: recipe.id, qty: 1 }),
      `🍳 Đã chế biến ${recipe.emoji ?? ""} ${recipe.name}.`);
  } else if (act === "delivery-accept" || act === "delivery-complete") {
    const d = act === "delivery-accept"
      ? S.deliveryOffers[Number(data.i)] : S.deliveries[Number(data.i)];
    await afterMutation(await ct(act === "delivery-accept" ? "ctDeliveryAccept" : "ctDeliveryComplete",
      { deliveryId: d?.id ?? "" }),
      act === "delivery-accept" ? "🚚 Đã nhận đơn giao hàng." : "✅ Đã hoàn thành đơn giao hàng!");
  } else if (act === "employee-hire") {
    await afterMutation(await ct("ctEmployeeHire",
      { role: data.role, ...(mine ? { stallId: mine.id } : {}) }),
      "👥 Đã thuê nhân viên mới!");
  } else if (act === "employee-assign" || act === "employee-pay" || act === "employee-upgrade") {
    const e = S.employees[Number(data.i)];
    const action = act === "employee-assign" ? "ctEmployeeAssign"
      : act === "employee-pay" ? "ctEmployeePay" : "ctEmployeeUpgrade";
    await afterMutation(await ct(action,
      { employeeId: e?.id ?? "", ...(act === "employee-assign" && mine ? { stallId: mine.id } : {}),
        ...(act === "employee-pay" ? { days: 7 } : {}) }),
      act === "employee-assign" ? `👥 Đã phân công ${e?.name ?? "nhân viên"} trực sạp ${cur.name}.`
        : act === "employee-pay" ? "💵 Đã trả lương nhân viên 7 ngày."
        : "⬆️ Đã nâng cấp nhân viên.");
  } else if (act === "event-join" || act === "event-claim") {
    await afterMutation(await ct(act === "event-join" ? "ctEventJoin" : "ctEventClaim",
      { eventId: eventInfo?.id ?? "" }),
      act === "event-join" ? "🎪 Đã tham gia sự kiện!" : "🎁 Đã nhận thưởng sự kiện!");
  } else if (act === "quest-claim") {
    const q = S.quests[Number(data.i)];
    const res = await ct("ctQuestClaim", { questId: q?.id ?? "" });
    await afterMutation(res, "📋 Đã nhận thưởng nhiệm vụ!");
    if (res?.ok) hrEmit("quest");
  } else if (act === "community-contrib") {
    const amount = Number($("cp-contrib-amt")?.value ?? 0);
    if (!(amount > 0)) { toast("❤️ Số tiền đóng góp không hợp lệ."); return; }
    await afterMutation(await ct("ctCommunityContrib", { amount }),
      `❤️ Cảm ơn bạn đóng góp ${fmt(amount)} cho khu phố!`);
  } else if (act === "vote-stall") {
    await afterMutation(await ct("ctVote", { stallId: data.id, stars: 5 }),
      "⭐ Đã vote 5 sao cho sạp này!");
  } else if (act === "rankings") {
    const res = await ct("ctRankings", { mode: "stalls" });
    if (res?.ok) renderPanel();
  } else if (act === "night-preview") {
    setWeather(weather.kind, true); renderPanel();
  } else if (act === "weather") {
    setWeather(data.id, weather.night); renderPanel();
  } else if (act === "daynight") {
    setWeather(weather.kind, data.id === "night"); renderPanel();
  } else if (act === "weather-auto") {
    weather.auto = true;
    weather.night = isNightByClock();
    applyWeatherVisual(); renderPanel();
    toast("🕐 Thời tiết tự động theo giờ thật.");
  } else if (act === "weather-server") {
    weather.auto = true;
    const res = await ct("ctWeather", {});
    if (res?.ok) { toast("📡 Đã cập nhật thời tiết từ server."); renderPanel(); }
  } else if (act === "build-kind") {
    build.kind = data.id;
    if (build.ghostPos) updateGhost(build.ghostPos.x, build.ghostPos.z);
    updateBuildBar(); renderPanel();
  } else if (act === "build-on") {
    setBuildMode(!build.on); renderPanel();
  } else if (act === "build-place") {
    if (!build.on) setBuildMode(true);
    await buildPlace(); renderPanel();
  } else if (act === "build-undo") { await buildUndoRedo("undo"); renderPanel(); }
  else if (act === "build-redo") { await buildUndoRedo("redo"); renderPanel(); }
  else if (act === "build-save") { await buildSave(); }
  else if (act === "build-load") { await buildLoad(); renderPanel(); }
  else if (act === "build-select") {
    build.selected = data.id;
    if (!build.on) setBuildMode(true);
    renderBuildItems();
  }
}
/** Nút BÁN luôn hiện: chưa có sạp -> mở panel sạp; có sạp -> mở/đóng bán. */
async function pressSell() {
  const mine = myStallHere();
  if (mine && !mine.placed) {
    openPanel("stall");
    toast("📍 Sạp chưa đặt vị trí — chọn ô trống trong panel Sạp để đặt xuống phố.", 5200);
    return false;
  }
  if (mine && !mine.open && mine.products.length === 0 && serverOk) {
    openPanel("biz");
    toast("📦 Sạp chưa có hàng — mua sỉ rồi nạp lên sạp (panel Sạp) mới mở bán được.", 5600);
    return false;
  }
  if (!mine) {
    openPanel("stall");
    toast(serverOk ? "🏪 Chọn ô trống để mua/thuê sạp rồi BÁN nhé!"
      : "⚠️ Chưa có sạp + server chưa sẵn sàng — xem panel Sạp để biết cách mở bán.", 5200);
    return false;
  }
  const res = await ct("ctStallOpen", { stallId: mine.id, open: !mine.open });
  if (res?.ok) {
    await fetchState(true);
    refreshStalls(); renderTop();
    toast(mine.open ? "🔒 Đã đóng sạp." : "🟢 Sạp đang BÁN — khách AI sẽ ghé mua!");
    if (!mine.open) {
      hrEmit("stall-open");
      setAnim(me.parts, "Happy", time, 0.9);
      bubble(me, "📣 Mại dô! Hàng ngon giá tốt đây!", 3000);
      void npcTick(true);
    }
    return true;
  }
  openPanel("stall");
  return false;
}
function talk() {
  const near = [...npcs].sort((a, b) => dist2d(me.pos, a.pos) - dist2d(me.pos, b.pos))[0];
  if (!near || dist2d(me.pos, near.pos) > 4.5) {
    if (near) walkToPoint(near.pos.x, near.pos.z + 1, near.name);
    toast(near ? `Chạy tới nói chuyện với ${near.name}…` : "Không có ai gần đây.");
    return false;
  }
  hrEmit("interact");
  setAnim(near.parts, "Talk", time, 1.6);
  bubble(near, `💬 ${near.def.line}`, 4200);
  toast(`${cur.emoji} ${near.name}: "${near.def.line}"`, 6500);
  return true;
}

// ---------------- Input ----------------
function groundPointAt(clientX, clientY) {
  const canvas = $("cp-canvas");
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0) return null;
  const px = (clientX - rect.left) * (canvas.width / rect.width);
  const py = (clientY - rect.top) * (canvas.height / rect.height);
  const ray = camera.screenPointToRay(new Vector2(px, py), new Ray());
  if (Math.abs(ray.direction.y) < 1e-5) return null;
  const t = -ray.origin.y / ray.direction.y;
  if (t < 0) return null;
  return { x: ray.origin.x + ray.direction.x * t, z: ray.origin.z + ray.direction.z * t };
}
function wireInput() {
  window.addEventListener("keydown", (e) => {
    if (e.target?.tagName === "INPUT") {
      if (e.key === "Enter" && e.target.id === "cp-chat-input") sendChat();
      return;
    }
    const k = e.key.toLowerCase();
    keys.add(k);
    if (e.repeat) return;
    if (k === "e") openPanel("stall");
    else if (k === "m") openPanel("map");
    else if (k === "b") { setBuildMode(!build.on); if (build.on) openPanel("build"); }
    else if (k === "t") talk();
    else if (k === "escape") { closePanel(); toggleChat(false); }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
  const canvas = $("cp-canvas");
  const pickRemote = (clientX, clientY) => {
    if (!camera || !remotes.size) return null;
    const rect = canvas.getBoundingClientRect();
    const list = [];
    for (const [id, r] of remotes) {
      const rp = online.players.get(id);
      if (!rp) continue;
      const head = screenOf(r.pos.x, 2.0, r.pos.z);
      const feet = screenOf(r.pos.x, 0, r.pos.z);
      list.push({ id, name: rp.name, presence: rp,
        head: { x: rect.left + head.x, y: rect.top + head.y },
        feet: { x: rect.left + feet.x, y: rect.top + feet.y } });
    }
    const radius = window.matchMedia?.("(pointer: coarse)").matches ? 58 : 46;
    return nearestRemoteAt(list, clientX, clientY, radius)?.item ?? null;
  };
  let downInfo = null;
  const activePointers = new Set();
  canvas.addEventListener("pointerdown", (e) => {
    activePointers.add(e.pointerId);
    if (e.button !== 0 || activePointers.size > 1) { downInfo = null; return; }
    downInfo = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (downInfo && e.pointerId === downInfo.id &&
      Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) > 12) downInfo = null;
  });
  const endPointer = (e) => {
    activePointers.delete(e.pointerId);
    if (!downInfo || e.pointerId !== downInfo.id) return;
    const quick = performance.now() - downInfo.t < 600;
    downInfo = null;
    if (!quick) return;
    const hit = pickRemote(e.clientX, e.clientY);
    if (hit) {
      moveTarget = null;
      hrEmit("interact");
      openInteractPlayer(hit.name, { x: e.clientX, y: e.clientY }, hit.presence);
      return;
    }
    const g = groundPointAt(e.clientX, e.clientY);
    if (!g) return;
    if (build.on) {
      // Chạm vật đã đặt gần điểm chạm -> chọn; còn lại xem trước vị trí đặt.
      const nearItem = build.items
        .map((it) => ({ it, d: Math.hypot(it.x - g.x, it.z - g.z) }))
        .filter((x) => x.d < 1.1).sort((a, b) => a.d - b.d)[0];
      if (nearItem) {
        build.selected = nearItem.it.id;
        renderBuildItems();
        toast(`🔨 Đã chọn ${DECOR_KINDS.find((d) => d.id === nearItem.it.kind)?.name} — xoay/phóng/xóa ở thanh Build.`);
      } else {
        updateGhost(g.x, g.z);
        toast("👀 Xem trước vị trí — bấm ✅ Đặt ở thanh Build để đặt vật.", 2600);
      }
      return;
    }
    // Chạm cổng -> chuyển khu; chạm sạp/ô trống -> panel sạp; chạm NPC -> nói.
    const gateView = stallViews.find((v) => v.gate && Math.hypot(v.x - g.x, v.z - g.z) < 3.2);
    if (gateView) { void gotoDistrict(gateView.gate.id, gateView.x < 0 ? 24 : -24); return; }
    const stallView = stallViews.find((v) => !v.gate &&
      Math.abs((v.stall?.x ?? v.x) - g.x) < 2.4 && g.z > -4.2 && g.z < 0.6);
    if (stallView) {
      hrEmit("interact");
      if (stallView.stall && !stallView.stall.mine) {
        const s = stallView.stall;
        const p = s.products[0];
        toast(`🏪 ${s.sign || s.ownerName} · cấp ${s.tier} · ${s.open ? "🟢 đang mở" : "🔒 đang đóng"}` +
          `${p ? ` · ${productOf(p.itemId).emoji} ${productOf(p.itemId).name} ${fmt(p.price || productOf(p.itemId).price)}` : ""}` +
          `${s.demo ? " (sạp demo offline)" : ""}`, 5200);
        walkToPoint(s.x, 0.6, s.sign || s.ownerName || "sạp hàng");
      } else openPanel("stall");
      return;
    }
    const nearNpc = npcs.find((n) => dist2d(n.pos, g) < 1.3);
    if (nearNpc) {
      if (dist2d(me.pos, nearNpc.pos) > 4.5) {
        walkToPoint(nearNpc.pos.x, nearNpc.pos.z + 1, nearNpc.name);
      } else talk();
      return;
    }
    walkToPoint(g.x, g.z, "điểm đã chạm", { announce: false });
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const hit = pickRemote(e.clientX, e.clientY);
    if (hit) openInteractPlayer(hit.name, { x: e.clientX, y: e.clientY }, hit.presence);
  });
  // Joystick cảm ứng.
  const joyEl = $("cp-joystick"), knob = $("cp-joy-knob");
  let joyId = null;
  const joyMove = (e) => {
    const rect = joyEl.getBoundingClientRect();
    let dx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    let dy = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    if (Math.hypot(dx, dy) < 0.12) { dx = 0; dy = 0; } // vùng chết tâm
    joy.x = dx; joy.y = dy;
    knob.style.transform = `translate(calc(-50% + ${dx * 32}px), calc(-50% + ${dy * 32}px))`;
  };
  joyEl.addEventListener("pointerdown", (e) => {
    if (joyId !== null) return; // ngón 2 không cướp joystick, để bấm nút
    e.preventDefault();
    joyId = e.pointerId; joy.active = true;
    try { joyEl.setPointerCapture(e.pointerId); } catch { /* bỏ qua */ }
    joyMove(e);
  });
  joyEl.addEventListener("pointermove", (e) => { if (e.pointerId === joyId) joyMove(e); });
  const joyEnd = (e) => {
    if (e.pointerId !== joyId) return;
    joyId = null; joy.active = false; joy.x = 0; joy.y = 0;
    knob.style.transform = "translate(-50%,-50%)";
  };
  joyEl.addEventListener("pointerup", joyEnd);
  joyEl.addEventListener("pointercancel", joyEnd);
  joyEl.addEventListener("lostpointercapture", joyEnd);
  const joyReset = () => {
    joyId = null; joy.active = false; joy.x = 0; joy.y = 0; keys.clear();
    knob.style.transform = "translate(-50%,-50%)";
  };
  window.addEventListener("blur", joyReset);
  document.addEventListener("visibilitychange", () => { if (document.hidden) joyReset(); });

  $("cp-btn-map").onclick = () => openPanel("map");
  $("cp-panel-close").onclick = () => closePanel();
  $("cp-btn-toggle").onclick = () => {
    iconsOpen = !iconsOpen;
    $("cp-icons").classList.toggle("collapsed", !iconsOpen);
    $("cp-btn-toggle").innerHTML = `<span class="emo">${iconsOpen ? "✕" : "☰"}</span>${iconsOpen ? "Thu" : "Menu"}`;
  };
  document.querySelectorAll("#cp-icons [data-open]").forEach((b) => {
    b.onclick = () => {
      if (b.dataset.open === "build") setBuildMode(true);
      openPanel(b.dataset.open);
    };
  });
  $("cp-btn-ban").onclick = () => void pressSell();
  $("cp-btn-nav").onclick = () => {
    if (!hrNav) { toast(hrNavFailed
      ? "🧭 Module chỉ đường chưa tải được — thử tải lại trang nhé."
      : "🧭 Đang tải chỉ đường…"); return; }
    hrRefreshDestinations(true);
    hrFeedPlayers();
    try { hrNav.openPicker(); } catch { toast("🧭 Chưa mở được bảng đích nhanh."); }
  };
  $("cp-btn-tutorial").onclick = () => {
    if (!hrTutorial) { toast(hrTutFailed
      ? "🎓 Module hướng dẫn chưa tải được — thử tải lại trang nhé."
      : "🎓 Đang tải hướng dẫn…"); return; }
    closePanel(); // tránh bảng tân thủ chồng panel City Pro
    try { (hrTutorial.openMenu ?? (() => hrTutorial.start(true)))(); }
    catch { try { hrTutorial.start(true); } catch { /* bỏ qua */ } }
  };
  $("cp-btn-chat").onclick = () => toggleChat();
  $("cp-btn-chat-send").onclick = () => sendChat();
  $("cp-gate-prompt").onclick = (e) => {
    const id = e.currentTarget.dataset.id;
    const fromLeft = e.currentTarget.dataset.from === "left";
    if (id) void gotoDistrict(id, fromLeft ? 24 : -24);
  };
}

// ---------------- Vòng lặp ----------------
let fpsFrames = 0, fpsTimer = 0, fpsValue = 0, quality = 2, qualityUpStreak = 0;
function applyQuality() {
  if (!scene || !engine) return;
  scene.castShadows = quality >= 2;
  try {
    engine.canvas.setPixelRatio?.(quality >= 2 ? Math.min(window.devicePixelRatio || 1, 2)
      : quality === 1 ? 1 : 0.75);
    engine.canvas.resizeByClientSize();
  } catch { /* canvas chưa sẵn sàng */ }
}
function inputVector() {
  let x = 0, z = 0;
  if (keys.has("a") || keys.has("arrowleft")) x -= 1;
  if (keys.has("d") || keys.has("arrowright")) x += 1;
  if (keys.has("w") || keys.has("arrowup")) z -= 1;
  if (keys.has("s") || keys.has("arrowdown")) z += 1;
  if (joy.active) { x += joy.x; z += joy.y; }
  const len = Math.hypot(x, z);
  if (len > 1) { x /= len; z /= len; }
  return { x, z };
}
function update(rawDt) {
  const dt = Math.min(rawDt, 0.1);
  time += dt;
  frame++;
  fpsFrames++; fpsTimer += rawDt;
  if (fpsTimer >= 1.5) {
    fpsValue = Math.round(fpsFrames / fpsTimer);
    fpsFrames = 0; fpsTimer = 0;
    $("cp-fps").textContent = `${fpsValue} FPS`;
    // Quality scaler như index: FPS thấp tắt bóng + giảm pixel ratio.
    if (fpsValue < 28 && quality > 0) { quality--; applyQuality(); }
    else if (fpsValue > 52 && quality < 2 && ++qualityUpStreak >= 2) {
      quality++; qualityUpStreak = 0; applyQuality();
    } else if (fpsValue <= 52) qualityUpStreak = 0;
  }
  traffic?.update(dt, camX, remotes.size + customers.length);
  if (ferris) ferris.transform.setRotation(0, 0, (time * 14) % 360);
  if (rainRoot?.isActive && frame % 2 === 0) {
    for (const drop of rainRoot.children) {
      const p = drop.transform.position;
      let y = p.y - dt * 22;
      if (y < 0) y = 9.5;
      drop.transform.setPosition(p.x - dt * 4.4, y, p.z);
    }
  }
  if (!me) return;
  const input = inputVector();
  const manual = Math.hypot(input.x, input.z) > 0.12;
  if (manual) moveTarget = null;
  let moveVec = input;
  if (!manual && moveTarget) {
    const d = dist2d(me.pos, moveTarget);
    if (d < 0.18) { moveTarget = null; moveVec = { x: 0, z: 0 }; }
    else {
      const steer = steerTarget(me.pos, moveTarget, ACTOR_RADIUS, colliders);
      const dx = steer.x - me.pos.x, dz = steer.z - me.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      moveVec = { x: dx / len, z: dz / len };
    }
  }
  const speedBase = weather.kind === "mua" ? 3.3 : 3.7;
  me.speed = Math.hypot(moveVec.x, moveVec.z) * speedBase;
  if (me.speed > 0.1) {
    actorMove(me, moveVec.x * speedBase * dt, moveVec.z * speedBase * dt);
    faceToward(me, me.pos.x + moveVec.x, me.pos.z + moveVec.z, dt);
  }
  updateAnim(me.parts, dt, time, me.speed);
  me.aura?.update(time);
  placeLabelAt(me.label, me.pos.x, 1.9, me.pos.z, 999);
  if (me.bubble) {
    if (time > me.bubbleUntil) { me.bubble.remove(); me.bubble = null; }
    else placeLabelAt(me.bubble, me.pos.x, 2.35, me.pos.z, 999);
  }
  if (myPet && myPetPos) updatePetFollow(myPet, myPetPos, me.pos, me.yaw, dt, myPetLabel);
  // NPC nghề dạo quanh điểm đứng.
  for (const n of npcs) {
    if (time >= n.wanderAt) {
      n.wanderAt = time + 4 + Math.random() * 4;
      n.target = { x: clamp(n.home.x + (Math.random() - 0.5) * 7, -25, 25),
        z: clamp(n.home.z + (Math.random() - 0.5) * 2.6, -2.4, 3.6) };
    }
    if (n.target && dist2d(n.pos, n.target) > 0.35) moveActorTo(n, n.target, dt, 1.3);
    else n.speed = 0;
    updateAnim(n.parts, dt, time, n.speed);
    placeLabelAt(n.label, n.pos.x, 1.85, n.pos.z, 28);
    if (n.bubble) {
      if (time > n.bubbleUntil) { n.bubble.remove(); n.bubble = null; }
      else placeLabelAt(n.bubble, n.pos.x, 2.3, n.pos.z, 28);
    }
  }
  for (const c of customers) customerAI(c, dt);
  syncRemotes(dt);
  // Nhãn sạp/cổng + LOD ẩn xa chống lag.
  for (const v of stallViews) {
    placeLabelAt(v.label, v.stall?.x ?? v.x, v.labelY, v.stall?.z ?? v.z ?? STALL_Z, 32);
  }
  if (frame % 6 === 0) {
    for (const item of lodItems) {
      const far = Math.abs(item.x - camX) > item.far;
      if (item.e.isActive === far) item.e.isActive = !far;
    }
    renderTop();
  }
  // Gợi ý qua cổng khi đứng gần.
  const idx = DISTRICTS.indexOf(cur);
  const gatePrompt = $("cp-gate-prompt");
  let gateTarget = null, fromLeft = false;
  if (me.pos.x < -25.2) { gateTarget = DISTRICTS[(idx + DISTRICTS.length - 1) % DISTRICTS.length]; fromLeft = true; }
  else if (me.pos.x > 25.2) { gateTarget = DISTRICTS[(idx + 1) % DISTRICTS.length]; }
  if (gateTarget && !build.on) {
    gatePrompt.textContent = `🚪 Qua ${gateTarget.emoji} ${gateTarget.name}`;
    gatePrompt.dataset.id = gateTarget.id;
    gatePrompt.dataset.from = fromLeft ? "left" : "right";
    gatePrompt.classList.remove("hidden");
  } else gatePrompt.classList.add("hidden");
  const targetCamX = clamp(me.pos.x * 0.88, -21, 21);
  camX += (targetCamX - camX) * Math.min(1, dt * 4);
  cameraEntity.transform.setPosition(camX, camDist * 0.52, camDist);
  cameraEntity.transform.lookAt(new Vector3(camX, 1.15, -0.6));
  if (online.connected) online.sendMove(me.pos.x, me.pos.z, me.yaw, false);
  // 🧭/🎓: mũi tên theo frame game, đích/người chơi làm mới thưa.
  try { hrNav?.update(); } catch { /* module lỗi */ }
  if (hrLastPos) {
    const d = Math.hypot(me.pos.x - hrLastPos.x, me.pos.z - hrLastPos.z);
    if (d < 6) {
      hrMoveAcc += d;
      if (hrMoveAcc >= 3) { hrMoveAcc = 0; hrEmit("move"); }
    }
  }
  hrLastPos = { x: me.pos.x, z: me.pos.z };
  if (frame % 30 === 0) hrFeedPlayers();
  if (frame % 120 === 0) hrRefreshDestinations();
}

// ---------------- Boot ----------------
function localEventByClock() {
  const h = new Date().getHours();
  if (h >= 18 || h < 6) return { name: "🌙 Chợ đêm City Pro", desc: "đèn lồng sáng, khách đêm đông" };
  if (h >= 6 && h < 9) return { name: "🌅 Chợ sáng đầu mối", desc: "thương lái mua sỉ tấp nập" };
  return null;
}
async function boot() {
  engine = await WebGLEngine.create({ canvas: "cp-canvas" });
  engine.canvas.resizeByClientSize();
  window.addEventListener("resize", () => engine.canvas.resizeByClientSize());
  scene = engine.sceneManager.activeScene;
  lights = setupSkyAndLight(engine, scene);
  cameraEntity = scene.createRootEntity("MainCamera");
  camera = cameraEntity.addComponent(Camera);
  camera.fieldOfView = 40;
  camera.nearClipPlane = 0.1;
  camera.farClipPlane = 180;
  fitCamera();
  window.addEventListener("resize", fitCamera);
  weather.night = isNightByClock();
  eventInfo = localEventByClock();
  const params = new URLSearchParams(location.search);
  const startDistrict = DISTRICT_BY_ID[params.get("khu") ?? params.get("district")] ?? DISTRICTS[0];
  build.items = loadBuildLocal()[startDistrict.id] ?? [];
  stallKindSel = DISTRICT_FOCUS[startDistrict.id];
  // Nhân vật chính.
  const parts = buildCharacterModel(engine, scene.createRootEntity("PlayerRoot"), myOutfit()).parts;
  applyFashion(engine, parts, store.s.fashionEquipped, store.s.appearance.shirt);
  me = mkActor(parts, { x: 0, z: 1.7 }, store.s.name);
  me.label = makeLabel(titleLabelHtml(store.s.name, store.s.level, myTitle().id));
  if (store.s.auraOn !== false) me.aura = buildAura(engine, me.parts.root, titleTier(myTitle().level), 2);
  me.parts.root.transform.setPosition(me.pos.x, 0, me.pos.z);
  buildDistrict(startDistrict, 0);
  wireInput();
  void initNavTutorial();
  renderTop();
  updateBanner();
  connectOnline(`city-${cur.id}`, {
    onStatus: (on, note) => {
      renderTop(); updateBanner();
      if (on) {
        online.area = `city-${cur.id}`;
        online.sendMove(me.pos.x, me.pos.z, me.yaw, false, true);
        void refreshMyPet();
        void fetchState(true).then(() => { refreshStalls(); renderTop(); });
      } else if (note) {
        $("cp-status").textContent = `⚪ ${note}`;
      }
    },
    onChat: (name, text) => addChat(name, text),
    onWelcome: () => {
      renderTop();
      void refreshMyPet();
      void fetchState(true).then(() => { refreshStalls(); renderTop(); });
    },
    onSocial: (msg) => {
      // Push từ server City Pro (state/sự kiện/thời tiết) nếu có.
      if (msg && (String(msg.action ?? "").startsWith("ct") || msg.city || msg.state)) {
        absorb(msg);
        updateBanner();
      }
      if (msg?.event === "ctSale") {
        hrEmit("sell");
        floater(me, `💰 +${fmt(msg.amount ?? 0)} ${productOf(msg.itemId).emoji}`);
        toast(`🛍️ Khách mua ${msg.qty ?? 1} × ${productOf(msg.itemId).name}: +${fmt(msg.amount ?? 0)}!`);
        void fetchState(true);
      } else if (msg?.event === "ctUpdate") {
        void fetchState(true);
      }
    },
  });
  if (!store.s.created) {
    toast("Chưa có nhân vật — về Trang chủ tạo nhân vật, tiền/kho dùng chung save. Vẫn đi dạo City Pro được.", 7000);
  } else {
    toast(`🏙️ City Pro: 15 khu phố 3D! Bấm 🗺️ chọn khu, 🧺 BÁN để mở sạp, ☰ mở icon.`, 5600);
  }
  // Làm mới state định kỳ nhẹ (30s) khi online.
  window.setInterval(() => {
    if (!online.connected) return;
    void fetchState(true);
    if (myStallHere()?.open) void npcTick();
  }, 30000);
  const loop = scene.createRootEntity("CityProLoop");
  class Loop extends Script { onUpdate(dt) { update(dt); } }
  loop.addComponent(Loop);
  engine.run();
  // Móc kiểm thử tự động (probe-city-pro).
  window.__cityPro = {
    districts: DISTRICTS.map((d) => d.id),
    state: () => ({ district: cur.id, area: online.area, online: online.connected,
      serverOk, serverMissing, offline: offlineReason(), remotes: remotes.size,
      npcs: npcs.length, customers: customers.length,
      customerStates: customers.map((c) => c.ai.state),
      stalls: displayStalls().length, myStall: myStallHere()?.id ?? null,
      buildItems: build.items.length, buildOn: build.on,
      weather: { ...weather }, fps: fpsValue, cash: store.s.cash,
      pet: myPetCode, pos: { ...me.pos },
      drawEstimate: countMeshes(), quality }),
    goto: (id) => gotoDistrict(id),
    openPanel, closePanel, pressSell, talk,
    setWeather: (kind, night) => setWeather(kind, night),
    buildMode: (on) => setBuildMode(on),
    buildPlace: (kind, x, z) => buildPlace(kind, x, z),
    buildRotate, buildScale, buildRemove,
    buildUndo: () => buildUndoRedo("undo"),
    buildRedo: () => buildUndoRedo("redo"),
    moveTo: (x, z) => walkToPoint(x, z, "điểm đến", { announce: false }),
    path: () => ({ ready: pathNav?.ready() ?? false, walker: walker?.state() ?? null }),
    ct: (action, payload) => ct(action, payload ?? {}, { quiet: true }),
  };
}
function countMeshes() {
  let n = 0;
  const walk = (e) => {
    if (!e || e.isActive === false) return;
    try { if (e.getComponent?.(MeshRenderer)) n++; } catch { /* bỏ qua */ }
    for (const child of e.children ?? []) walk(child);
  };
  for (const root of [districtRoot, buildRoot, me?.parts?.root]) walk(root);
  for (const a of [...npcs, ...customers, ...remotes.values()]) walk(a.parts?.root);
  return n;
}

void boot().catch((err) => {
  console.error(err);
  toast("Lỗi tải cảnh 3D City Pro — thử tải lại trang.", 8000);
});
