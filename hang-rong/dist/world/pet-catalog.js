const st = (hp, atk, def, speed, beauty, luck) => ({ hp, atk, def, speed, beauty, luck });
export const PET_SPECIES = [
    { id: "cho-co", name: "Chó cỏ", emoji: "🐶", rarity: "thuong", price: 50000, levelReq: 1,
        base: st(60, 14, 8, 12, 30, 10),
        skill: { id: "trung-thanh", name: "Trung Thành", emoji: "❤️", desc: "+10% điểm thân thiết, sủa báo khách lạ.", unlockEvo: 0 },
        colors: { body: [0.79, 0.56, 0.42], belly: [0.97, 0.9, 0.8], accent: [0.45, 0.3, 0.2] },
        size: 0.62, plan: "quadruped", ear: "flop", tail: "wag", fly: false,
        desc: "Chó cỏ vàng trung thành, tai cụp, vẫy đuôi mừng chủ." },
    { id: "meo-muop", name: "Mèo mướp", emoji: "🐱", rarity: "thuong", price: 60000, levelReq: 1,
        base: st(48, 16, 6, 16, 38, 14),
        skill: { id: "bat-chuot", name: "Bắt Chuột", emoji: "🐭", desc: "Giảm hao hụt hàng tồn, +may mắn tìm đồ rơi.", unlockEvo: 0 },
        colors: { body: [0.72, 0.68, 0.62], belly: [0.96, 0.94, 0.9], accent: [0.35, 0.33, 0.3] },
        size: 0.52, plan: "quadruped", ear: "pointy", tail: "long", fly: false,
        desc: "Mèo mướp xám vằn, tai nhọn, đuôi dài cong." },
    { id: "chim-se", name: "Chim sẻ", emoji: "🐦", rarity: "thuong", price: 40000, levelReq: 1,
        base: st(36, 10, 5, 20, 34, 12),
        skill: { id: "hot-vang", name: "Hót Vang", emoji: "🎵", desc: "Khách nghe hót vui vẻ, +điểm đẹp gian hàng.", unlockEvo: 0 },
        colors: { body: [0.62, 0.48, 0.36], belly: [0.96, 0.9, 0.78], accent: [0.4, 0.28, 0.18] },
        size: 0.38, plan: "bird", ear: "none", tail: "feather", fly: true,
        desc: "Chim sẻ nâu nhỏ, bay quanh vai chủ, hót líu lo." },
    { id: "tho-trang", name: "Thỏ trắng", emoji: "🐰", rarity: "thuong", price: 80000, levelReq: 5,
        base: st(44, 11, 7, 18, 48, 16),
        skill: { id: "nhay-nhot", name: "Nhảy Nhót", emoji: "🥕", desc: "+tốc độ di chuyển khi đi theo, hút khách trẻ em.", unlockEvo: 1 },
        colors: { body: [0.97, 0.96, 0.94], belly: [0.99, 0.92, 0.94], accent: [0.95, 0.6, 0.72] },
        size: 0.48, plan: "quadruped", ear: "long", tail: "short", fly: false,
        desc: "Thỏ trắng tai dài hồng, đuôi bông tròn, nhảy lon ton." },
    { id: "rua-nuoc", name: "Rùa nước", emoji: "🐢", rarity: "hiem", price: 150000, levelReq: 10,
        base: st(90, 9, 22, 6, 28, 20),
        skill: { id: "mai-vung", name: "Mai Vững", emoji: "🛡️", desc: "+phòng thủ, giảm mất mát khi bị cướp/trộm.", unlockEvo: 1 },
        colors: { body: [0.4, 0.72, 0.45], belly: [0.92, 0.88, 0.68], accent: [0.25, 0.5, 0.32] },
        size: 0.55, plan: "turtle", ear: "none", tail: "short", fly: false,
        desc: "Rùa nước mai xanh, chậm rãi mà chắc chắn, biểu tượng trường thọ." },
    { id: "cao-do", name: "Cáo đỏ", emoji: "🦊", rarity: "hiem", price: 280000, levelReq: 20,
        base: st(66, 24, 11, 22, 55, 18),
        skill: { id: "ranh-ma", name: "Ranh Ma", emoji: "✨", desc: "+chí mạng, thỉnh thoảng nhặt được xu rơi.", unlockEvo: 2 },
        colors: { body: [0.92, 0.48, 0.22], belly: [0.98, 0.94, 0.88], accent: [0.35, 0.22, 0.16] },
        size: 0.6, plan: "quadruped", ear: "pointy", tail: "bushy", fly: false,
        desc: "Cáo đỏ đuôi xù chóp trắng, mắt lanh, chạy nhanh." },
    { id: "gau-truc", name: "Gấu trúc", emoji: "🐼", rarity: "quy", price: 600000, levelReq: 35,
        base: st(110, 22, 20, 10, 70, 22),
        skill: { id: "de-thuong", name: "Dễ Thương", emoji: "🎋", desc: "Khách kéo đến chụp ảnh, +doanh thu cuối tuần.", unlockEvo: 2 },
        colors: { body: [0.97, 0.97, 0.95], belly: [0.97, 0.97, 0.95], accent: [0.16, 0.16, 0.2] },
        size: 0.72, plan: "quadruped", ear: "round", tail: "short", fly: false,
        desc: "Gấu trúc tròn vo tai đen mắt đen, ôm măng tre." },
    { id: "khi-con", name: "Khỉ con", emoji: "🐒", rarity: "hiem", price: 320000, levelReq: 25,
        base: st(58, 20, 10, 24, 46, 26),
        skill: { id: "leo-treo", name: "Leo Trèo", emoji: "🍌", desc: "Nhặt đồ trên cao, +may mắn mở hộp quà.", unlockEvo: 2 },
        colors: { body: [0.62, 0.45, 0.32], belly: [0.94, 0.82, 0.66], accent: [0.45, 0.32, 0.22] },
        size: 0.55, plan: "primate", ear: "round", tail: "curl", fly: false,
        desc: "Khỉ con tai tròn đuôi cong, nghịch ngợm đu nhảy." },
    { id: "heo-dat", name: "Heo đất", emoji: "🐷", rarity: "quy", price: 800000, levelReq: 45,
        base: st(96, 15, 18, 9, 52, 40),
        skill: { id: "tiet-kiem", name: "Tiết Kiệm", emoji: "🪙", desc: "Mỗi ngày tích xu lãi, giảm phí thuê sạp.", unlockEvo: 2 },
        colors: { body: [0.97, 0.72, 0.78], belly: [0.99, 0.86, 0.88], accent: [0.92, 0.5, 0.6] },
        size: 0.66, plan: "quadruped", ear: "pointy", tail: "curl", fly: false,
        desc: "Heo hồng tròn ủm mõm to đuôi xoăn, thần tài bỏ ống." },
    { id: "rong-con", name: "Rồng con", emoji: "🐲", rarity: "than-thu", price: 3000000, levelReq: 80,
        base: st(150, 42, 28, 26, 85, 35),
        skill: { id: "hoi-tho-lua", name: "Hơi Thở Lửa", emoji: "🔥", desc: "Phun lửa trợ chiến, +sát thương khi đánh boss.", unlockEvo: 3 },
        colors: { body: [0.3, 0.78, 0.5], belly: [0.98, 0.9, 0.62], accent: [0.98, 0.75, 0.25] },
        size: 0.78, plan: "quadruped", ear: "pointy", tail: "flame", fly: true,
        desc: "Rồng con xanh ngọc sừng vàng cánh nhỏ, đuôi chóp lửa." },
    { id: "phuong-hoang", name: "Phượng hoàng", emoji: "🦚", rarity: "than-thu", price: 5000000, levelReq: 100,
        base: st(135, 48, 24, 32, 98, 38),
        skill: { id: "tai-sinh", name: "Tái Sinh", emoji: "🌅", desc: "Hồi sinh 1 lần/trận, hào quang lửa quanh chủ.", unlockEvo: 3 },
        colors: { body: [0.95, 0.45, 0.2], belly: [0.99, 0.82, 0.4], accent: [0.85, 0.2, 0.3] },
        size: 0.82, plan: "bird", ear: "none", tail: "feather", fly: true,
        desc: "Phượng hoàng lửa mào đỏ đuôi dài rực rỡ, bay lượn trên phố." },
    { id: "ky-lan", name: "Kỳ lân", emoji: "🦄", rarity: "than-thu", price: 8000000, levelReq: 120,
        base: st(170, 45, 34, 30, 100, 45),
        skill: { id: "phuc-loc", name: "Phúc Lộc", emoji: "🌈", desc: "+mọi chỉ số may mắn/đẹp, cầu vồng theo bước chân.", unlockEvo: 3 },
        colors: { body: [0.97, 0.95, 0.98], belly: [0.95, 0.9, 0.98], accent: [0.92, 0.55, 0.85] },
        size: 0.88, plan: "quadruped", ear: "pointy", tail: "long", fly: false,
        desc: "Kỳ lân trắng sừng xoắn vàng, bờm hồng tím, dáng thần thú." },
];
export const PET_BY_ID = Object.fromEntries(PET_SPECIES.map((p) => [p.id, p]));
export const DEFAULT_PET_ID = "cho-co";
export const PET_MAX_LEVEL = 200;
export const PET_MAX_EVO = 5;
/** Tên bậc tiến hóa 0..4 (hiển thị UI + pet-builder gắn phụ kiện theo bậc). */
export const PET_EVO_NAMES = ["Sơ sinh", "Thiếu niên", "Trưởng thành", "Tinh anh", "Huyền thoại", "Thần thú"];
/** Bậc tiến hóa theo cấp thú: 20/50/100/150/200 mở evo 1/2/3/4/5 (khớp server pet_pro.go). */
export function evoStage(level) {
    const lv = clampLevel(level);
    if (lv >= 200)
        return 5;
    if (lv >= 150)
        return 4;
    if (lv >= 100)
        return 3;
    if (lv >= 50)
        return 2;
    if (lv >= 20)
        return 1;
    return 0;
}
export function evoName(evo) {
    return PET_EVO_NAMES[Math.max(0, Math.min(PET_MAX_EVO, Math.floor(evo) || 0))];
}
export function clampLevel(level) {
    if (!Number.isFinite(level))
        return 1;
    return Math.max(1, Math.min(PET_MAX_LEVEL, Math.floor(level)));
}
export function clampEvo(evo) {
    if (!Number.isFinite(evo))
        return 0;
    return Math.max(0, Math.min(PET_MAX_EVO, Math.floor(evo)));
}
/** XP cần để lên cấp kế tiếp (cấp 200 = 0, đã max). Đường cong ~80·lv^1.35 (khớp server):
 *  lv1=80, lv199≈101k — server phải dùng cùng công
 *  thức nếu validate xp (ghi rõ để đối chiếu, tránh client/server lệch). */
export function xpNeed(level) {
    const lv = clampLevel(level);
    if (lv >= PET_MAX_LEVEL)
        return 0;
    return Math.round(80 * Math.pow(lv, 1.35));
}
/** Tổng XP tích lũy để đạt cấp `level` từ cấp 1 (hiển thị tiến trình). */
export function xpForLevel(level) {
    const lv = clampLevel(level);
    let sum = 0;
    for (let i = 1; i < lv; i++)
        sum += xpNeed(i);
    return sum;
}
/** Chỉ số tại cấp/evo: gốc × (1 + (lv-1)·0.045) × (1 + evo·0.18), làm tròn.
 *  evo mặc định suy từ cấp; truyền evo thật từ save nếu server chốt khác. */
export function statsAtLevel(speciesId, level, evo) {
    const def = PET_BY_ID[speciesId] ?? PET_BY_ID[DEFAULT_PET_ID];
    const lv = clampLevel(level);
    const ev = evo === undefined ? evoStage(lv) : clampEvo(evo);
    const mul = (1 + (lv - 1) * 0.045) * (1 + ev * 0.18);
    const b = def.base;
    return {
        hp: Math.round(b.hp * mul), atk: Math.round(b.atk * mul),
        def: Math.round(b.def * mul), speed: Math.round(b.speed * mul),
        beauty: Math.round(b.beauty * mul), luck: Math.round(b.luck * mul),
    };
}
/** Hệ số kích thước model theo evo (pet-builder dùng): lớn dần 12%/bậc. */
export function petScaleAt(speciesId, evo) {
    const def = PET_BY_ID[speciesId] ?? PET_BY_ID[DEFAULT_PET_ID];
    return def.size * (1 + clampEvo(evo) * 0.12);
}
export const PET_OUTFITS = [
    { id: "none", name: "Không mặc", emoji: "➖", price: 0, desc: "Để nguyên lông tự nhiên." },
    { id: "no", name: "Nơ đỏ", emoji: "🎀", price: 20000, desc: "Nơ đỏ trên đầu/cổ, xinh xắn." },
    { id: "ao-choang", name: "Áo choàng", emoji: "🧥", price: 80000, desc: "Áo choàng đỏ anh hùng bay phấp phới." },
    { id: "kinh", name: "Kính râm", emoji: "🕶️", price: 50000, desc: "Kính đen ngầu như dân phố." },
    { id: "mu", name: "Mũ len", emoji: "🧶", price: 40000, desc: "Mũ len hồng ấm áp mùa đông." },
    { id: "vo-canh", name: "Cánh thiên thần", emoji: "🪽", price: 250000, desc: "Đôi cánh trắng sau lưng (chỉ trang trí, loài không bay vẫn không bay)." },
    { id: "hao-quang", name: "Hào quang", emoji: "✨", price: 0, desc: "Vòng sáng quanh cổ." },
];
export const PET_OUTFIT_BY_ID = Object.fromEntries(PET_OUTFITS.map((o) => [o.id, o]));
export const DEFAULT_PET = { speciesId: DEFAULT_PET_ID, level: 1, evo: 0, outfit: "none", name: "" };
/** Chuẩn hóa pet từ save/presence không tin cậy. evo thiếu/hỏng thì suy từ
 *  cấp; evo có giá trị thì giữ (server là nguồn chốt tiến hóa thật). */
export function sanitizePet(raw) {
    const o = raw ?? {};
    const speciesId = typeof o.speciesId === "string" && PET_BY_ID[o.speciesId]
        ? o.speciesId : DEFAULT_PET_ID;
    const level = clampLevel(typeof o.level === "number" ? o.level : 1);
    const evo = typeof o.evo === "number" && Number.isFinite(o.evo)
        ? clampEvo(o.evo) : evoStage(level);
    const outfit = typeof o.outfit === "string" && PET_OUTFIT_BY_ID[o.outfit]
        ? o.outfit : "none";
    const name = typeof o.name === "string"
        ? o.name.replace(/[|\r\n]/g, " ").trim().slice(0, 20) : "";
    return { speciesId, level, evo, outfit, name };
}
/** Mã gọn "species|level|evo|outfit|name" (name có thể rỗng -> đuôi "|"). */
export function encodePetCode(pet) {
    const p = sanitizePet(pet);
    return `${p.speciesId}|${p.level}|${p.evo}|${p.outfit}|${p.name}`;
}
/** Parse mã pet; mã rác/loài lạ -> pet mặc định an toàn, không ném lỗi.
 *  Tên chứa "|" bị cắt tại dấu đầu tiên (encode đã loại "|" khỏi tên). */
export function parsePetCode(code) {
    if (typeof code !== "string" || code.length > 80)
        return { ...DEFAULT_PET };
    const [speciesId, level, evo, outfit, ...rest] = code.split("|");
    return sanitizePet({
        speciesId,
        level: Number(level),
        evo: evo === undefined || evo === "" ? undefined : Number(evo),
        outfit,
        name: rest.join(" "),
    });
}
