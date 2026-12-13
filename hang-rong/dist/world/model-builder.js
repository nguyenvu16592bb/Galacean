/**
 * world/model-builder.ts — Dựng model procedural nhân vật/xe/nhà từ
 * world/model-catalog.ts bằng khối chibi low-poly (dùng chung cache
 * material/mesh của world/character.ts nên đông người không nổ draw call
 * vì material trùng). MODULE MỚI giai đoạn 1 — chưa gắn vào main.ts/
 * district.js, chờ đội perf đẩy xong mới tích hợp (xem docs/model-expansion.md).
 *
 * Quy ước trục: nhân vật mặt +Z (như buildChibi), xe đầu +X, nhà mặt +Z.
 * Mọi builder trả detail[] (chi tiết nhỏ) để LOD xa tắt bớt draw call.
 */
import { MeshRenderer } from "@galacean/engine";
import { ball, box, buildChibi, cone, cyl, setChibiDetail } from "./character.js";
import { CHARACTER_BY_ID, HOUSE_BY_ID, VEHICLE_BY_ID, appearanceForOutfit, hexToRgb, lodForDistance, sanitizeOutfit, trafficVehicle, } from "./model-catalog.js";
const DARK = [0.16, 0.16, 0.2];
const WHITE = [0.97, 0.97, 0.95];
const GLASS = [0.45, 0.68, 0.88];
const CHROME = [0.75, 0.78, 0.82];
const TIRE = [0.13, 0.13, 0.15];
/** Bật/tắt bóng + chi tiết cho cả cây model theo LOD (chỉ gọi khi level đổi). */
export function applyLod(root, detail, dist, crowd = 0) {
    const lod = lodForDistance(dist, crowd);
    root.isActive = lod.level < 2;
    for (const e of detail)
        e.isActive = lod.detail;
    const walk = (e) => {
        const r = e.getComponent(MeshRenderer);
        if (r)
            r.castShadows = lod.shadow;
        for (const c of e.children)
            walk(c);
    };
    if (lod.level < 2)
        walk(root);
    return lod.level;
}
/** Dựng 1 nhân vật theo outfit (model nghề + màu). GLB chính: hàm này dựng
 *  bản chibi procedural cùng màu làm fallback/LOD xa; bản GLB thật nạp bằng
 *  world/glb-models.ts và chỉ dùng cho nhân vật chính gần camera. */
export function buildCharacterModel(engine, parent, outfitRaw) {
    const outfit = typeof outfitRaw === "string"
        ? sanitizeOutfit({ modelId: outfitRaw }) : sanitizeOutfit(outfitRaw);
    const { model: def, appearance } = appearanceForOutfit(outfit);
    const parts = buildChibi(engine, parent, appearance, def.scale);
    parts.root.name = `Char-${def.id}`;
    parts.root.transform.setScale(def.scale * def.bodyWidth, def.scale, def.scale);
    const detail = [...parts.detail];
    const hat = outfit.hat || def.hat;
    buildProp(engine, parts, hat, appearance.shirt, detail);
    if (def.accessory !== hat)
        buildProp(engine, parts, def.accessory, appearance.shirt, detail);
    const cm = {
        root: parts.root, parts, def, outfit, detail, lodLevel: 0,
        setLod(dist, crowd = 0) {
            const level = lodForDistance(dist, crowd).level;
            if (level === cm.lodLevel)
                return;
            cm.lodLevel = level;
            setChibiDetail(parts, level === 0);
            applyLod(parts.root, detail, dist, crowd);
        },
    };
    return cm;
}
/** Mũ/phụ kiện nghề nghiệp bằng khối đơn giản, gắn vào slot sẵn của chibi. */
function buildProp(engine, parts, kind, shirt, detail) {
    const head = parts.hatSlot;
    const body = parts.accSlot;
    switch (kind) {
        case "none": return;
        case "non-la":
            cone(head, engine, "nonla", 0.44, 0.2, 0, 0.34, 0, [0.92, 0.82, 0.55], 18);
            return;
        case "mu-luoi":
            ball(head, engine, "cap", 0.29, 0, 0.2, -0.01, shirt, 0.7);
            box(head, engine, "visor", 0.3, 0.03, 0.22, 0, 0.22, 0.32, shirt);
            return;
        case "mu-bao-hiem":
            ball(head, engine, "helmet", 0.31, 0, 0.16, -0.01, [0.98, 0.8, 0.2], 0.85);
            detail.push(box(head, engine, "helmetStripe", 0.1, 0.05, 0.5, 0, 0.38, 0, [0.9, 0.3, 0.25], 0.6, false));
            return;
        case "mu-bao-ve":
        case "mu-cong-an": {
            const c = kind === "mu-cong-an" ? [0.3, 0.5, 0.3] : [0.2, 0.35, 0.65];
            cyl(head, engine, "kepi", 0.27, 0.29, 0.16, 0, 0.32, 0, c, 14);
            box(head, engine, "kepiVisor", 0.34, 0.03, 0.2, 0, 0.26, 0.3, DARK);
            detail.push(ball(head, engine, "badge", 0.05, 0, 0.34, 0.27, [0.98, 0.8, 0.25], 1, false, 8));
            return;
        }
        case "mu-dau-bep":
            cyl(head, engine, "chefBand", 0.28, 0.28, 0.14, 0, 0.3, 0, WHITE, 14);
            ball(head, engine, "chefTop", 0.3, 0, 0.48, 0, WHITE, 0.9);
            return;
        case "khan-ran":
            box(body, engine, "scarf", 0.36, 0.13, 0.36, 0, 0.93, 0, [0.25, 0.25, 0.3]);
            detail.push(box(body, engine, "scarfTail", 0.14, 0.3, 0.04, 0.14, 0.72, 0.17, [0.9, 0.9, 0.88], 0.85, false));
            return;
        case "no-toc":
            detail.push(box(head, engine, "bowL", 0.14, 0.09, 0.05, 0.16, 0.34, 0.1, [0.95, 0.4, 0.55], 0.85, false));
            detail.push(box(head, engine, "bowR", 0.14, 0.09, 0.05, 0.3, 0.34, 0.1, [0.95, 0.4, 0.55], 0.85, false));
            return;
        case "tap-de":
            box(body, engine, "apron", 0.4, 0.46, 0.04, 0, 0.62, 0.17, [0.95, 0.9, 0.8]);
            detail.push(box(body, engine, "apronPocket", 0.2, 0.14, 0.05, 0, 0.5, 0.18, shirt, 0.85, false));
            return;
        case "ao-phan-quang":
            box(body, engine, "vest", 0.48, 0.42, 0.32, 0, 0.68, 0, [0.98, 0.6, 0.15]);
            detail.push(box(body, engine, "vestStripe", 0.49, 0.07, 0.33, 0, 0.68, 0, [0.85, 0.88, 0.9], 0.4, false));
            return;
        case "ca-vat":
            detail.push(box(body, engine, "tie", 0.09, 0.34, 0.03, 0, 0.72, 0.16, [0.85, 0.2, 0.25], 0.7, false));
            box(body, engine, "briefcase", 0.42, 0.32, 0.12, 0.42, 0.32, 0.05, [0.4, 0.26, 0.16], 0.6);
            return;
        case "ba-lo":
            box(body, engine, "backpack", 0.4, 0.48, 0.2, 0, 0.68, -0.26, shirt);
            detail.push(box(body, engine, "backpackPocket", 0.26, 0.22, 0.05, 0, 0.6, -0.37, WHITE, 0.85, false));
            return;
        case "cap-sach":
            box(body, engine, "schoolbag", 0.4, 0.34, 0.14, 0.42, 0.36, 0.02, [0.45, 0.3, 0.2], 0.7);
            return;
        case "tui-xach":
            box(body, engine, "handbag", 0.34, 0.28, 0.13, 0.42, 0.4, 0.04, [0.75, 0.45, 0.3], 0.6);
            detail.push(box(body, engine, "handbagStrap", 0.04, 0.3, 0.04, 0.42, 0.66, 0.04, [0.5, 0.32, 0.2], 0.7, false));
            return;
        case "thung-giao-hang":
            box(body, engine, "deliveryBox", 0.52, 0.52, 0.42, 0, 0.78, -0.38, [0.2, 0.7, 0.4]);
            detail.push(box(body, engine, "deliveryStripe", 0.53, 0.1, 0.43, 0, 0.92, -0.38, WHITE, 0.7, false));
            return;
        case "gay-chong": {
            const cane = cyl(body, engine, "cane", 0.025, 0.025, 0.95, 0.42, 0.48, 0.1, [0.5, 0.35, 0.2], 8);
            cane.transform.setRotation(8, 0, 6);
            return;
        }
        case "kinh":
            detail.push(box(parts.glassesSlot, engine, "lensL", 0.13, 0.1, 0.03, -0.1, 0.08, 0.26, DARK, 0.3, false));
            detail.push(box(parts.glassesSlot, engine, "lensR", 0.13, 0.1, 0.03, 0.1, 0.08, 0.26, DARK, 0.3, false));
            detail.push(box(parts.glassesSlot, engine, "bridge", 0.08, 0.025, 0.03, 0, 0.1, 0.26, DARK, 0.3, false));
            return;
        case "dai-lung-nghe":
            box(body, engine, "belt", 0.48, 0.1, 0.32, 0, 0.46, 0, [0.3, 0.22, 0.15]);
            detail.push(box(body, engine, "beltPouch", 0.16, 0.16, 0.08, 0.28, 0.4, 0.1, [0.55, 0.4, 0.25], 0.8, false));
            return;
        case "dan-guitar": {
            const gtr = body.createChild("guitar");
            gtr.transform.setPosition(0.08, 0.62, 0.24);
            gtr.transform.setRotation(0, 0, -32);
            const gbody = ball(gtr, engine, "guitarBody", 0.21, -0.12, -0.1, 0, [0.82, 0.55, 0.28], 1.05);
            gbody.transform.setScale(1, 1.15, 0.42);
            detail.push(ball(gtr, engine, "guitarHole", 0.07, -0.12, -0.06, 0.09, DARK, 1, false, 10));
            box(gtr, engine, "guitarNeck", 0.62, 0.06, 0.05, 0.24, 0.1, 0, [0.45, 0.3, 0.18]);
            detail.push(box(gtr, engine, "guitarHead", 0.14, 0.09, 0.05, 0.58, 0.13, 0, [0.35, 0.22, 0.14], 0.7, false));
            return;
        }
        case "micro": {
            const mic = cyl(body, engine, "microHandle", 0.03, 0.035, 0.3, 0.42, 0.72, 0.22, DARK, 8);
            mic.transform.setRotation(18, 0, -22);
            ball(body, engine, "microHead", 0.09, 0.48, 0.9, 0.27, [0.55, 0.58, 0.65], 1, true, 10);
            return;
        }
        case "mu-the-thao":
            ball(head, engine, "headbandTop", 0.285, 0, 0.2, -0.01, shirt, 0.55);
            detail.push(box(head, engine, "headbandStripe", 0.5, 0.07, 0.5, 0, 0.24, 0, WHITE, 0.7, false));
            return;
        case "bong-the-thao":
            ball(body, engine, "ball", 0.17, 0.38, 0.52, 0.2, [0.95, 0.55, 0.2], 1, true, 12);
            detail.push(box(body, engine, "ballStripe", 0.36, 0.05, 0.36, 0.38, 0.52, 0.2, WHITE, 0.7, false));
            return;
        case "gang-tay-vo":
            ball(body, engine, "gloveL", 0.11, -0.42, 0.52, 0.14, [0.88, 0.2, 0.22], 1, true, 10);
            ball(body, engine, "gloveR", 0.11, 0.42, 0.52, 0.14, [0.88, 0.2, 0.22], 1, true, 10);
            box(body, engine, "voBelt", 0.49, 0.09, 0.33, 0, 0.46, 0, DARK);
            detail.push(box(body, engine, "voCollar", 0.3, 0.2, 0.04, 0, 0.82, 0.16, [0.88, 0.2, 0.22], 0.8, false));
            return;
        case "ao-dai": {
            // Tà áo dài phủ trước/sau từ eo xuống gần gót + cổ cao (màu = màu áo).
            const front = box(body, engine, "aoDaiFront", 0.4, 0.62, 0.035, 0, 0.34, 0.19, shirt, 0.75);
            front.transform.setRotation(4, 0, 0);
            const back = box(body, engine, "aoDaiBack", 0.42, 0.68, 0.035, 0, 0.32, -0.19, shirt, 0.75);
            back.transform.setRotation(-4, 0, 0);
            detail.push(cyl(body, engine, "aoDaiCollar", 0.13, 0.15, 0.09, 0, 0.95, 0, shirt, 12, false));
            detail.push(box(body, engine, "aoDaiTrim", 0.41, 0.05, 0.04, 0, 0.06, 0.21, [0.98, 0.85, 0.4], 0.6, false));
            return;
        }
        case "hop-ve-so":
            box(body, engine, "ticketBox", 0.44, 0.36, 0.16, 0, 0.58, 0.26, [0.72, 0.5, 0.3], 0.7);
            detail.push(box(body, engine, "ticketStack", 0.34, 0.06, 0.1, 0, 0.79, 0.26, [0.98, 0.9, 0.6], 0.8, false));
            detail.push(box(body, engine, "ticketStrap", 0.05, 0.42, 0.03, -0.16, 0.82, 0.2, DARK, 0.8, false));
            return;
        case "gio-hoa": {
            cyl(body, engine, "flowerBasket", 0.24, 0.17, 0.3, 0.44, 0.42, 0.1, [0.82, 0.64, 0.4], 12);
            const cols = [[0.95, 0.4, 0.55], [0.98, 0.8, 0.25], [0.92, 0.45, 0.7], [0.98, 0.6, 0.25], [0.95, 0.95, 0.92]];
            cols.forEach((c, i) => {
                detail.push(ball(body, engine, "flower", 0.075, 0.44 + Math.cos(i * 1.26) * 0.13, 0.62, 0.1 + Math.sin(i * 1.26) * 0.13, c, 1, false, 8));
            });
            ball(body, engine, "flowerLeaves", 0.18, 0.44, 0.56, 0.1, [0.35, 0.75, 0.4], 0.6);
            return;
        }
        case "ong-nghe":
        case "ao-blouse": {
            box(body, engine, "blouse", 0.49, 0.52, 0.33, 0, 0.66, 0, WHITE, 0.8);
            const tube = cyl(body, engine, "stethTube", 0.022, 0.022, 0.42, 0.14, 0.68, 0.2, DARK, 6);
            tube.transform.setRotation(0, 0, 14);
            detail.push(cyl(body, engine, "stethHead", 0.055, 0.055, 0.03, 0.2, 0.48, 0.21, CHROME, 10, false));
            detail.push(box(body, engine, "blousePocket", 0.14, 0.14, 0.04, -0.13, 0.56, 0.18, [0.85, 0.9, 0.95], 0.8, false));
            return;
        }
        case "tai-nghe":
            ball(head, engine, "headphoneBand", 0.3, 0, 0.18, 0, DARK, 0.62);
            cyl(head, engine, "earCupL", 0.11, 0.11, 0.08, -0.28, 0.02, 0, [0.9, 0.3, 0.3], 12)
                .transform.setRotation(0, 0, 90);
            cyl(head, engine, "earCupR", 0.11, 0.11, 0.08, 0.28, 0.02, 0, [0.9, 0.3, 0.3], 12)
                .transform.setRotation(0, 0, 90);
            return;
        case "day-dien": {
            const coil = cyl(body, engine, "wireCoil", 0.2, 0.2, 0.12, -0.4, 0.62, 0.05, [0.2, 0.2, 0.24], 14);
            coil.transform.setRotation(0, 0, 90);
            const coilIn = cyl(body, engine, "wireCoilIn", 0.11, 0.11, 0.14, -0.4, 0.62, 0.05, [0.98, 0.6, 0.15], 12, false);
            coilIn.transform.setRotation(0, 0, 90);
            detail.push(coilIn);
            buildProp(engine, parts, "dai-lung-nghe", shirt, detail);
            return;
        }
        case "luoi-ca": {
            const net = box(body, engine, "fishNet", 0.5, 0.55, 0.06, -0.3, 0.62, -0.2, [0.75, 0.82, 0.8], 0.9);
            net.transform.setRotation(0, 18, 10);
            detail.push(ball(body, engine, "fish", 0.09, -0.3, 0.5, -0.26, [0.65, 0.8, 0.9], 0.7, false, 8));
            cyl(body, engine, "netFloat", 0.05, 0.05, 0.4, -0.3, 0.92, -0.2, [0.98, 0.6, 0.25], 8)
                .transform.setRotation(0, 0, 90);
            return;
        }
        case "kim-chi":
            detail.push(cyl(body, engine, "threadSpool", 0.06, 0.06, 0.12, 0.16, 0.72, 0.2, [0.9, 0.3, 0.4], 10, false));
            box(body, engine, "measureTape", 0.34, 0.05, 0.03, 0, 0.88, 0.18, [0.98, 0.85, 0.3], 0.8);
            detail.push(box(body, engine, "fabricRoll", 0.36, 0.1, 0.1, -0.4, 0.45, 0.08, [0.45, 0.75, 0.9], 0.85, false));
            return;
        case "khay-keo": {
            box(body, engine, "candyTray", 0.48, 0.07, 0.34, 0, 0.58, 0.3, [0.72, 0.5, 0.3], 0.7);
            const cols = [[0.95, 0.4, 0.55], [0.35, 0.8, 0.9], [0.98, 0.8, 0.25], [0.55, 0.9, 0.45], [0.92, 0.45, 0.7], [0.98, 0.6, 0.25]];
            cols.forEach((c, i) => {
                detail.push(ball(body, engine, "candy", 0.055, -0.16 + (i % 3) * 0.16, 0.68, 0.22 + Math.floor(i / 3) * 0.16, c, 1, false, 8));
            });
            detail.push(box(body, engine, "trayStrap", 0.05, 0.4, 0.03, 0.18, 0.82, 0.18, DARK, 0.8, false));
            return;
        }
        // --- Gangster/giang hồ 2026-12-13 ---
        case "kinh-den":
            // Kính đen to bản che mắt + gọng hai bên tai (khác "kinh" cận nhỏ).
            box(parts.glassesSlot, engine, "shadesL", 0.17, 0.13, 0.035, -0.11, 0.07, 0.265, [0.08, 0.08, 0.1], 0.25);
            box(parts.glassesSlot, engine, "shadesR", 0.17, 0.13, 0.035, 0.11, 0.07, 0.265, [0.08, 0.08, 0.1], 0.25);
            detail.push(box(parts.glassesSlot, engine, "shadesBridge", 0.07, 0.03, 0.03, 0, 0.1, 0.265, [0.08, 0.08, 0.1], 0.3, false));
            detail.push(box(parts.glassesSlot, engine, "shadesArmL", 0.03, 0.03, 0.3, -0.2, 0.1, 0.12, [0.08, 0.08, 0.1], 0.3, false));
            detail.push(box(parts.glassesSlot, engine, "shadesArmR", 0.03, 0.03, 0.3, 0.2, 0.1, 0.12, [0.08, 0.08, 0.1], 0.3, false));
            detail.push(box(parts.glassesSlot, engine, "shadesGlint", 0.05, 0.025, 0.04, -0.15, 0.1, 0.27, [0.85, 0.9, 0.95], 0.2, false));
            return;
        case "xam-tay":
            // Xăm kín cẳng tay: ống xăm ôm tay (gắn pivot tay nên vung theo anim)
            // + vạch sóng/dấu rồng màu mực xanh đen, chi tiết tắt theo LOD.
            for (const arm of [parts.armL, parts.armR]) {
                box(arm, engine, "tattooSleeve", 0.135, 0.3, 0.145, 0, -0.3, 0, [0.22, 0.32, 0.42], 0.85);
                detail.push(box(arm, engine, "tattooBand1", 0.145, 0.045, 0.155, 0, -0.2, 0, [0.12, 0.18, 0.28], 0.85, false));
                detail.push(box(arm, engine, "tattooBand2", 0.145, 0.045, 0.155, 0, -0.38, 0, [0.75, 0.25, 0.25], 0.85, false));
                detail.push(ball(arm, engine, "tattooDragon", 0.05, 0, -0.29, 0.075, [0.15, 0.45, 0.4], 1.3, false, 8));
            }
            return;
        case "day-chuyen-vang": {
            // Dây chuyền vàng: chuỗi hạt vàng vòng cổ trước ngực + mặt dây to.
            const gold = [0.98, 0.78, 0.22];
            for (let i = 0; i <= 8; i++) {
                const t = i / 8; // 0..1 quanh nửa vòng trước cổ
                const a = Math.PI * (0.08 + t * 0.84);
                detail.push(ball(body, engine, "goldBead", 0.032, Math.cos(a) * 0.19, 0.88 - Math.sin(a) * 0.16, 0.13 + Math.sin(a) * 0.07, gold, 1, false, 8));
            }
            ball(body, engine, "goldPendant", 0.075, 0, 0.68, 0.21, gold, 1.15, true, 10);
            detail.push(ball(body, engine, "goldGem", 0.035, 0, 0.68, 0.27, [0.85, 0.2, 0.3], 1, false, 8));
            return;
        }
        case "vest-den": {
            // Vest đen phủ thân + sơ mi trắng chữ V + cà vạt đen + khăn túi vàng
            // + dây chuyền vàng nhỏ lấp ló (điểm nhận diện xã hội đen/trùm).
            box(body, engine, "vestBody", 0.49, 0.52, 0.33, 0, 0.66, 0, [0.13, 0.13, 0.17], 0.65);
            box(body, engine, "vestShirtV", 0.2, 0.34, 0.04, 0, 0.76, 0.16, WHITE, 0.8);
            detail.push(box(body, engine, "vestTie", 0.07, 0.3, 0.045, 0, 0.72, 0.175, [0.35, 0.1, 0.18], 0.6, false));
            detail.push(box(body, engine, "vestPocketSq", 0.09, 0.06, 0.04, -0.15, 0.82, 0.17, [0.98, 0.78, 0.22], 0.6, false));
            detail.push(box(body, engine, "vestButton", 0.05, 0.05, 0.04, 0.1, 0.58, 0.17, [0.98, 0.78, 0.22], 0.4, false));
            for (let i = 0; i <= 4; i++) {
                const a = Math.PI * (0.2 + (i / 4) * 0.6);
                detail.push(ball(body, engine, "vestChain", 0.024, Math.cos(a) * 0.13, 0.9 - Math.sin(a) * 0.09, 0.17, [0.98, 0.78, 0.22], 1, false, 8));
            }
            return;
        }
        case "ao-da":
            // Áo da đen: thân bóng + khóa kéo bạc giữa + cổ bẻ + cầu vai.
            box(body, engine, "leatherBody", 0.49, 0.52, 0.33, 0, 0.66, 0, [0.16, 0.15, 0.18], 0.35);
            detail.push(box(body, engine, "leatherZip", 0.035, 0.46, 0.04, 0, 0.66, 0.17, CHROME, 0.3, false));
            const collarL = box(body, engine, "leatherCollarL", 0.16, 0.12, 0.04, -0.13, 0.93, 0.15, [0.22, 0.2, 0.24], 0.4);
            collarL.transform.setRotation(0, 0, 24);
            const collarR = box(body, engine, "leatherCollarR", 0.16, 0.12, 0.04, 0.13, 0.93, 0.15, [0.22, 0.2, 0.24], 0.4);
            collarR.transform.setRotation(0, 0, -24);
            detail.push(box(body, engine, "leatherBelt", 0.5, 0.07, 0.34, 0, 0.44, 0, [0.3, 0.22, 0.15], 0.6, false));
            return;
        case "gay-bong-chay": {
            // Gậy bóng chày gỗ cầm tay phải (gắn pivot tay, vung theo anim):
            // thân thon dần + tay cầm quấn đen + đầu gậy to.
            const bat = parts.armR.createChild("baseballBat");
            bat.transform.setPosition(0, -0.47, 0.04);
            bat.transform.setRotation(-38, 0, -52);
            cyl(bat, engine, "batBarrel", 0.055, 0.028, 0.58, 0, 0.34, 0, [0.82, 0.64, 0.4], 10);
            ball(bat, engine, "batTip", 0.055, 0, 0.63, 0, [0.82, 0.64, 0.4], 0.8);
            detail.push(cyl(bat, engine, "batGrip", 0.03, 0.03, 0.18, 0, 0.02, 0, DARK, 8, false));
            detail.push(cyl(bat, engine, "batStripe", 0.057, 0.05, 0.07, 0, 0.5, 0, [0.85, 0.2, 0.2], 10, false));
            return;
        }
        case "dao-gam": {
            // Dao găm cầm tay phải: lưỡi bạc nhọn + chắn tay vàng + cán đen.
            const knife = parts.armR.createChild("dagger");
            knife.transform.setPosition(0, -0.47, 0.05);
            knife.transform.setRotation(-72, 0, -18);
            cyl(knife, engine, "daggerGrip", 0.028, 0.028, 0.16, 0, 0.02, 0, DARK, 8);
            detail.push(box(knife, engine, "daggerGuard", 0.16, 0.03, 0.05, 0, 0.11, 0, [0.98, 0.78, 0.22], 0.4, false));
            const blade = cone(knife, engine, "daggerBlade", 0.045, 0.34, 0, 0.3, 0, CHROME, 4);
            blade.transform.setScale(1, 1, 0.32);
            return;
        }
        case "khau-trang-den":
            // Khẩu trang đen che nửa mặt dưới + dây đeo tai.
            box(parts.glassesSlot, engine, "mask", 0.34, 0.2, 0.06, 0, -0.09, 0.23, [0.1, 0.1, 0.13], 0.9);
            detail.push(box(parts.glassesSlot, engine, "maskFold", 0.35, 0.035, 0.065, 0, -0.09, 0.23, [0.22, 0.22, 0.28], 0.9, false));
            detail.push(box(parts.glassesSlot, engine, "maskStrapL", 0.03, 0.03, 0.3, -0.2, -0.04, 0.1, DARK, 0.9, false));
            detail.push(box(parts.glassesSlot, engine, "maskStrapR", 0.03, 0.03, 0.3, 0.2, -0.04, 0.1, DARK, 0.9, false));
            return;
    }
}
function wheel(parent, engine, x, z, r, w = 0.09) {
    const pivot = parent.createChild("Wheel");
    pivot.transform.setPosition(x, r, z);
    const tire = cyl(pivot, engine, "tire", r, r, w, 0, 0, 0, TIRE, 16);
    tire.transform.setRotation(90, 0, 0);
    const hub = cyl(pivot, engine, "hub", r * 0.45, r * 0.45, w + 0.02, 0, 0, 0, CHROME, 10);
    hub.transform.setRotation(90, 0, 0);
    return pivot;
}
/** Người lái/ngồi đơn giản cho traffic (không phải nhân vật chính):
 *  thân + đầu + mũ bảo hiểm, ~5 khối, tắt theo LOD xa cùng detail xe. */
function simpleRider(engine, parent, x, y, z, shirt, helmet, detail) {
    const g = parent.createChild("Rider");
    g.transform.setPosition(x, y, z);
    box(g, engine, "riderBody", 0.34, 0.5, 0.3, 0, 0.28, 0, shirt);
    ball(g, engine, "riderHead", 0.2, 0.04, 0.72, 0, [0.97, 0.79, 0.63]);
    ball(g, engine, "riderHelmet", 0.22, 0.03, 0.8, 0, helmet, 0.78);
    const armL = box(g, engine, "riderArmL", 0.42, 0.11, 0.11, 0.22, 0.42, 0.2, shirt);
    armL.transform.setRotation(0, -18, -24);
    const armR = box(g, engine, "riderArmR", 0.42, 0.11, 0.11, 0.22, 0.42, -0.2, shirt);
    armR.transform.setRotation(0, 18, -24);
    detail.push(g);
}
/** Dựng xe procedural theo catalog. Phân khối lớn: bản procedural này là
 *  fallback/LOD xa — bản chính là GLB (glb-models.ts). Biển số: khối trắng
 *  + vạch màu (chữ biển hiện ở UI/viewer, không vẽ text lên mesh). */
export function buildVehicleModel(engine, parent, modelId, opts = {}) {
    const def = VEHICLE_BY_ID[modelId] ?? VEHICLE_BY_ID["xe-so"];
    const paint = opts.paint ?? def.paint;
    const c = hexToRgb(paint);
    const [L, W, H] = def.dims;
    const root = parent.createChild(`Vehicle-${def.id}`);
    const wheels = [];
    const detail = [];
    let seat = { x: -0.1, y: 0.75, z: 0 };
    const plate = opts.plate ?? "";
    const addPlate = (x, y, wdt) => {
        detail.push(box(root, engine, "plate", 0.03, 0.16, wdt, x, y, 0, WHITE, 0.5, false));
        detail.push(box(root, engine, "plateStripe", 0.035, 0.05, wdt * 0.8, x, y, 0, [0.15, 0.3, 0.7], 0.5, false));
    };
    const headlight = (x, y, z) => {
        detail.push(ball(root, engine, "headlight", 0.09, x, y, z, [1, 0.95, 0.75], 1, false, 10));
    };
    const taillight = (x, y, z) => {
        detail.push(box(root, engine, "taillight", 0.04, 0.09, 0.16, x, y, z, [0.9, 0.15, 0.15], 0.4, false));
    };
    if (def.kind === "carry") {
        // Gánh hàng: đòn tre + 2 thúng, không bánh.
        const pole = cyl(root, engine, "pole", 0.035, 0.035, L, 0, 1.02, 0, [0.72, 0.55, 0.35], 8);
        pole.transform.setRotation(0, 0, 90);
        for (const dx of [-L / 2 + 0.22, L / 2 - 0.22]) {
            cyl(root, engine, "basket", 0.3, 0.22, 0.34, dx, 0.62, 0, [0.82, 0.64, 0.4], 12);
            ball(root, engine, "goods", 0.24, dx, 0.82, 0, [0.98, 0.7, 0.25], 0.7);
            detail.push(cyl(root, engine, "rope", 0.015, 0.015, 0.26, dx, 0.9, 0, DARK, 6, false));
        }
        seat = { x: 0, y: 0, z: 0 };
    }
    else if (def.kind === "bike") {
        wheels.push(wheel(root, engine, L / 2 - 0.35, 0, def.wheelR, 0.05));
        wheels.push(wheel(root, engine, -L / 2 + 0.35, 0, def.wheelR, 0.05));
        const frame = box(root, engine, "frame", L * 0.62, 0.07, 0.07, 0, 0.62, 0, c, 0.45);
        frame.transform.setRotation(0, 0, 7);
        box(root, engine, "seat", 0.34, 0.07, 0.24, -0.32, 0.92, 0, DARK);
        const bar = cyl(root, engine, "handlebar", 0.025, 0.025, 0.5, 0.48, 1.0, 0, CHROME, 8);
        bar.transform.setRotation(90, 0, 0);
        box(root, engine, "frontBasket", 0.36, 0.3, 0.42, 0.68, 0.78, 0, [0.82, 0.64, 0.4]);
        box(root, engine, "rearCrate", 0.44, 0.36, 0.5, -0.62, 0.72, 0, [0.9, 0.6, 0.3]);
        ball(root, engine, "crateGoods", 0.2, -0.62, 0.95, 0, [0.4, 0.85, 0.45], 0.7);
        seat = { x: -0.3, y: 0.95, z: 0 };
    }
    else if (def.kind === "ba-gac") {
        wheels.push(wheel(root, engine, L / 2 - 0.35, 0, def.wheelR));
        wheels.push(wheel(root, engine, -L / 2 + 0.4, W / 2 - 0.15, def.wheelR));
        wheels.push(wheel(root, engine, -L / 2 + 0.4, -W / 2 + 0.15, def.wheelR));
        box(root, engine, "cargoBed", L * 0.58, 0.5, W, -L * 0.18, 0.62, 0, [0.72, 0.55, 0.35]);
        ball(root, engine, "vegPile", 0.42, -L * 0.18, 0.95, 0, [0.4, 0.8, 0.4], 0.6);
        box(root, engine, "cab", 0.7, 0.55, 0.7, L * 0.32, 0.62, 0, c, 0.5);
        headlight(L / 2 - 0.02, 0.72, 0);
        addPlate(-L / 2 - 0.02, 0.45, 0.4);
        seat = { x: L * 0.3, y: 0.9, z: 0 };
    }
    else if (def.kind === "xich-lo") {
        // Xích lô: ghế khách 2 bánh phía trước (+X), người đạp 1 bánh sau.
        wheels.push(wheel(root, engine, L * 0.32, W / 2 - 0.12, def.wheelR, 0.05));
        wheels.push(wheel(root, engine, L * 0.32, -W / 2 + 0.12, def.wheelR, 0.05));
        wheels.push(wheel(root, engine, -L * 0.42, 0, def.wheelR, 0.05));
        box(root, engine, "cycloSeat", 0.62, 0.16, W * 0.86, L * 0.3, 0.58, 0, [0.85, 0.3, 0.35], 0.7);
        box(root, engine, "cycloBack", 0.14, 0.55, W * 0.86, L * 0.08, 0.85, 0, [0.85, 0.3, 0.35], 0.7);
        box(root, engine, "cycloFoot", 0.4, 0.06, W * 0.8, L * 0.44, 0.28, 0, DARK, 0.6);
        const canopy = box(root, engine, "cycloCanopy", 0.85, 0.07, W * 0.95, L * 0.24, H - 0.08, 0, c, 0.8);
        canopy.transform.setRotation(0, 0, -10);
        for (const dz of [W / 2 - 0.08, -W / 2 + 0.08]) {
            cyl(root, engine, "canopyPost", 0.025, 0.025, 0.85, L * 0.02, 1.05, dz, CHROME, 6);
        }
        box(root, engine, "cycloFrame", L * 0.55, 0.07, 0.07, -L * 0.18, 0.55, 0, c, 0.45);
        box(root, engine, "cycloSaddle", 0.34, 0.08, 0.26, -L * 0.3, 0.92, 0, DARK, 0.7);
        const bar = cyl(root, engine, "handlebar", 0.025, 0.025, 0.52, -L * 0.12, 1.02, 0, CHROME, 8);
        bar.transform.setRotation(90, 0, 0);
        detail.push(ball(root, engine, "cycloBell", 0.05, -L * 0.12, 1.08, 0.2, [0.98, 0.85, 0.3], 1, false, 8));
        headlight(L / 2 - 0.02, 0.55, 0);
        seat = { x: -L * 0.3, y: 0.95, z: 0 };
    }
    else if (def.kind === "xe-lam") {
        // Xe lam: đầu máy 1 bánh trước, thùng khách/hàng 2 bánh sau có mui.
        wheels.push(wheel(root, engine, L * 0.42, 0, def.wheelR, 0.09));
        wheels.push(wheel(root, engine, -L * 0.34, W / 2 - 0.14, def.wheelR, 0.1));
        wheels.push(wheel(root, engine, -L * 0.34, -W / 2 + 0.14, def.wheelR, 0.1));
        const shield = box(root, engine, "lamShield", 0.16, 0.7, W * 0.55, L * 0.36, 0.72, 0, c, 0.45);
        shield.transform.setRotation(0, 0, -12);
        box(root, engine, "lamFloor", L * 0.72, 0.14, W * 0.92, -L * 0.08, 0.48, 0, DARK, 0.7);
        box(root, engine, "lamBench", 0.5, 0.42, W * 0.85, -L * 0.32, 0.76, 0, [0.85, 0.45, 0.3], 0.7);
        box(root, engine, "lamDriverSeat", 0.45, 0.14, 0.55, L * 0.14, 0.82, 0, DARK, 0.7);
        const roof = box(root, engine, "lamRoof", L * 0.62, 0.08, W, -L * 0.16, H - 0.06, 0, [0.92, 0.88, 0.78], 0.85);
        roof.transform.setRotation(0, 0, 3);
        for (const dx of [L * 0.1, -L * 0.42]) {
            for (const dz of [W / 2 - 0.07, -W / 2 + 0.07]) {
                cyl(root, engine, "lamPost", 0.03, 0.03, H - 0.62, dx, (H + 0.5) / 2, dz, CHROME, 6);
            }
        }
        detail.push(box(root, engine, "lamStripe", L * 0.6, 0.14, W + 0.03, -L * 0.16, 0.62, 0, WHITE, 0.6, false));
        headlight(L * 0.46, 0.95, 0);
        taillight(-L / 2 + 0.02, 0.62, W * 0.36);
        taillight(-L / 2 + 0.02, 0.62, -W * 0.36);
        addPlate(-L / 2 - 0.02, 0.42, 0.4);
        seat = { x: L * 0.14, y: 0.88, z: 0 };
    }
    else if (def.kind === "xe-ba-banh") {
        // Xe ba bánh chở khách (tuk-tuk): 1 bánh trước lái, cabin mui cong +
        // ghế khách 2 bánh sau, kính chắn gió trước.
        wheels.push(wheel(root, engine, L * 0.42, 0, def.wheelR, 0.09));
        wheels.push(wheel(root, engine, -L * 0.36, W / 2 - 0.14, def.wheelR, 0.11));
        wheels.push(wheel(root, engine, -L * 0.36, -W / 2 + 0.14, def.wheelR, 0.11));
        const nose = box(root, engine, "tukNose", 0.55, 0.62, W * 0.62, L * 0.34, 0.62, 0, c, 0.45);
        nose.transform.setRotation(0, 0, -10);
        const windshield = box(root, engine, "tukWindshield", 0.05, 0.62, W * 0.66, L * 0.3, 1.22, 0, GLASS, 0.2);
        windshield.transform.setRotation(0, 0, -14);
        box(root, engine, "tukFloor", L * 0.78, 0.14, W * 0.94, -L * 0.06, 0.46, 0, DARK, 0.7);
        box(root, engine, "tukBench", 0.55, 0.45, W * 0.86, -L * 0.34, 0.78, 0, [0.55, 0.3, 0.2], 0.7);
        box(root, engine, "tukDriverSeat", 0.45, 0.14, 0.55, L * 0.08, 0.84, 0, DARK, 0.7);
        const canopy = ball(root, engine, "tukCanopy", W * 0.58, -L * 0.14, H - 0.32, 0, c, 0.55);
        canopy.transform.setScale(L * 0.62 / (W * 0.58), 0.55, 1);
        for (const dx of [L * 0.22, -L * 0.46]) {
            for (const dz of [W / 2 - 0.07, -W / 2 + 0.07]) {
                cyl(root, engine, "tukPost", 0.03, 0.03, H - 0.7, dx, (H + 0.45) / 2, dz, CHROME, 6);
            }
        }
        detail.push(box(root, engine, "tukStripe", L * 0.7, 0.16, W + 0.03, -L * 0.1, 0.6, 0, WHITE, 0.6, false));
        headlight(L * 0.48, 0.78, 0);
        taillight(-L / 2 + 0.02, 0.66, W * 0.36);
        taillight(-L / 2 + 0.02, 0.66, -W * 0.36);
        addPlate(-L / 2 - 0.02, 0.44, 0.4);
        seat = { x: L * 0.08, y: 0.9, z: 0 };
    }
    else if (["cub", "dream", "moto-so", "moto-ga", "moto-con", "bigbike",
        "moto-ga-the-thao", "moto-co"].includes(def.kind)) {
        const big = def.kind === "bigbike" || def.kind === "moto-con";
        const sportScooter = def.kind === "moto-ga-the-thao";
        const classic = def.kind === "moto-co";
        wheels.push(wheel(root, engine, L / 2 - 0.34, 0, def.wheelR, big ? 0.13 : 0.09));
        wheels.push(wheel(root, engine, -L / 2 + 0.34, 0, def.wheelR, big ? 0.15 : 0.09));
        // Thân xe: yếm trước + sàn/bình xăng + đuôi.
        const shield = box(root, engine, "frontShield", 0.16, 0.62, W * 0.82, L * 0.34, 0.68, 0, def.kind === "cub" ? WHITE : c, 0.4);
        shield.transform.setRotation(0, 0, -14);
        box(root, engine, "body", L * 0.62, 0.34, W * 0.78, -L * 0.05, 0.55, 0, c, 0.4);
        if (def.kind === "moto-ga" || sportScooter)
            box(root, engine, "floorboard", 0.55, 0.07, W * 0.7, L * 0.18, 0.34, 0, DARK);
        if (classic) {
            // Mô tô cổ: bình xăng giọt nước + yên da nâu lò xo + dè chrome.
            const tank = ball(root, engine, "classicTank", 0.27, L * 0.1, 0.8, 0, c, 0.72);
            tank.transform.setScale(1.55, 0.72, 0.85);
            detail.push(box(root, engine, "classicTankStripe", 0.62, 0.06, W * 0.62, L * 0.1, 0.84, 0, [0.98, 0.85, 0.5], 0.4, false));
            const fenderF = box(root, engine, "classicFenderF", 0.62, 0.05, 0.2, L / 2 - 0.34, def.wheelR * 2 + 0.04, 0, CHROME, 0.35);
            fenderF.transform.setRotation(0, 0, -8);
            const fenderR = box(root, engine, "classicFenderR", 0.66, 0.05, 0.22, -L / 2 + 0.34, def.wheelR * 2 + 0.06, 0, CHROME, 0.35);
            fenderR.transform.setRotation(0, 0, 10);
        }
        if (sportScooter) {
            // Tay ga thể thao: kính chắn gió cao + tem sọc + đuôi cánh nhỏ.
            const screen = box(root, engine, "sportScreen", 0.04, 0.42, W * 0.72, L * 0.42, 1.18, 0, GLASS, 0.2);
            screen.transform.setRotation(0, 0, -18);
            detail.push(box(root, engine, "sportScooterStripe", L * 0.55, 0.09, W * 0.82, -L * 0.02, 0.66, 0, WHITE, 0.4, false));
            const wing = box(root, engine, "sportScooterWing", 0.34, 0.05, W * 0.7, -L * 0.44, 1.0, 0, DARK, 0.4);
            wing.transform.setRotation(0, 0, 14);
        }
        if (big) {
            const tank = ball(root, engine, "tank", 0.3, L * 0.12, 0.82, 0, c, 0.75);
            tank.transform.setScale(1.5, 0.75, 0.9);
            const tail = box(root, engine, "tail", 0.55, 0.16, W * 0.6, -L * 0.36, 0.86, 0, c, 0.4);
            tail.transform.setRotation(0, 0, 16);
            detail.push(box(root, engine, "fairingStripe", 0.7, 0.08, W * 0.8, L * 0.05, 0.62, 0, WHITE, 0.4, false));
        }
        box(root, engine, "seat", L * 0.42, 0.13, W * 0.66, -L * 0.14, 0.82, 0, classic ? [0.5, 0.32, 0.2] : DARK, 0.7);
        const barPost = box(root, engine, "handlePost", 0.07, 0.42, 0.07, L * 0.36, 0.95, 0, CHROME, 0.4);
        barPost.transform.setRotation(0, 0, -16);
        const bar = cyl(root, engine, "handlebar", 0.025, 0.025, W * 0.95, L * 0.4, 1.12, 0, DARK, 8);
        bar.transform.setRotation(90, 0, 0);
        detail.push(ball(root, engine, "mirrorL", 0.07, L * 0.4, 1.26, W * 0.48, CHROME, 1, false, 8));
        detail.push(ball(root, engine, "mirrorR", 0.07, L * 0.4, 1.26, -W * 0.48, CHROME, 1, false, 8));
        // Ống pô + thùng hàng sau (xe chở hàng phố Việt).
        const exhaust = cyl(root, engine, "exhaust", 0.06, 0.07, 0.62, -L * 0.28, 0.34, W * 0.42, CHROME, 10);
        exhaust.transform.setRotation(0, 0, 90);
        if (sportScooter) {
            const exhaust2 = cyl(root, engine, "exhaust2", 0.055, 0.065, 0.55, -L * 0.28, 0.46, W * 0.42, DARK, 10);
            exhaust2.transform.setRotation(0, 0, 90);
        }
        if (def.kind !== "bigbike" && !sportScooter && !classic) {
            box(root, engine, "deliveryCrate", 0.44, 0.4, 0.5, -L * 0.42, 0.98, 0, def.kind === "moto-ga" ? [0.2, 0.7, 0.4] : [0.9, 0.6, 0.3]);
        }
        if (classic) {
            // Đèn pha tròn to viền chrome — dấu hiệu mô tô cổ.
            detail.push(ball(root, engine, "classicHeadlight", 0.14, L * 0.45, 0.95, 0, [1, 0.95, 0.75], 1, false, 12));
            const rim = cyl(root, engine, "classicHeadlightRim", 0.15, 0.15, 0.05, L * 0.44, 0.95, 0, CHROME, 14, false);
            rim.transform.setRotation(0, 0, 90);
            detail.push(rim);
        }
        else {
            headlight(L * 0.44, 0.92, 0);
        }
        taillight(-L / 2 + 0.02, 0.72, 0);
        addPlate(-L / 2 - 0.02, 0.5, 0.34);
        seat = { x: -L * 0.08, y: 0.88, z: 0 };
    }
    else {
        // Ô tô / bán tải / taxi / buýt / tải: thân hộp + cabin kính + 4 bánh.
        const isBus = def.kind === "xe-buyt" || def.kind === "xe-khach-16";
        const isTruck = def.kind === "xe-tai" || def.kind === "xe-rac" || def.kind === "xe-tai-nho";
        const isConvertible = def.kind === "car-mui-tran";
        const isOffroad = def.kind === "car-dia-hinh";
        const isEvMini = def.kind === "xe-dien-mini";
        const isAmbulance = def.kind === "cuu-thuong";
        const isPolice = def.kind === "canh-sat";
        const isIceCream = def.kind === "xe-kem";
        const isPickup = def.kind === "ban-tai";
        const sport = def.kind === "car-sieu";
        const wheelX = L * (isBus ? 0.36 : 0.34);
        for (const dx of [wheelX, -wheelX]) {
            wheels.push(wheel(root, engine, dx, W / 2 - 0.12, def.wheelR, 0.2));
            wheels.push(wheel(root, engine, dx, -W / 2 + 0.12, def.wheelR, 0.2));
        }
        if (isBus) {
            box(root, engine, "busBody", L, H * 0.82, W, 0, H * 0.55, 0, c, 0.5);
            box(root, engine, "busGlass", L * 0.94, H * 0.3, W + 0.04, 0, H * 0.72, 0, GLASS, 0.25);
            box(root, engine, "busStripe", L, 0.22, W + 0.04, 0, H * 0.34, 0, WHITE, 0.5);
            detail.push(box(root, engine, "busDoor", 0.9, H * 0.62, 0.05, L * 0.36, H * 0.42, W / 2 + 0.02, GLASS, 0.3, false));
            if (def.kind === "xe-khach-16") {
                // Xe khách 16 chỗ: sọc xanh + cửa lùa hông + gương tai to.
                detail.push(box(root, engine, "khachStripe", L, 0.2, W + 0.05, 0, H * 0.5, 0, [0.15, 0.45, 0.85], 0.5, false));
                detail.push(box(root, engine, "khachSlideDoor", 1.0, H * 0.58, 0.05, L * 0.05, H * 0.42, W / 2 + 0.03, [0.75, 0.88, 0.95], 0.3, false));
                detail.push(box(root, engine, "khachMirrorL", 0.08, 0.3, 0.16, L * 0.48, H * 0.68, W / 2 + 0.12, DARK, 0.5, false));
                detail.push(box(root, engine, "khachMirrorR", 0.08, 0.3, 0.16, L * 0.48, H * 0.68, -W / 2 - 0.12, DARK, 0.5, false));
            }
        }
        else if (isTruck) {
            const garbage = def.kind === "xe-rac";
            box(root, engine, "cab", L * 0.26, H * 0.62, W * 0.92, L * 0.35, H * 0.42, 0, c, 0.45);
            box(root, engine, "cabGlass", L * 0.2, H * 0.26, W * 0.94, L * 0.38, H * 0.62, 0, GLASS, 0.25);
            const smallTruck = def.kind === "xe-tai-nho";
            const cargo = box(root, engine, "cargoBox", L * 0.62, H * 0.78, W, -L * 0.16, H * 0.55, 0, garbage ? [0.25, 0.62, 0.35] : smallTruck ? [0.35, 0.55, 0.85] : WHITE, 0.6);
            if (smallTruck) {
                // Tải nhỏ thùng bạt: gân bạt dọc + thùng hàng lộ trên nóc thùng.
                for (let i = 0; i < 4; i++) {
                    detail.push(box(root, engine, "tarpRib", 0.06, H * 0.78, W + 0.04, -L * 0.42 + i * L * 0.17, H * 0.55, 0, [0.25, 0.42, 0.7], 0.7, false));
                }
                detail.push(box(root, engine, "smallTruckCrates", L * 0.4, 0.32, W * 0.7, -L * 0.16, H * 0.98, 0, [0.82, 0.64, 0.4], 0.8, false));
            }
            if (garbage)
                cargo.transform.setRotation(0, 0, 2);
            detail.push(box(root, engine, "cargoStripe", L * 0.62, 0.3, W + 0.04, -L * 0.16, H * 0.62, 0, garbage ? [0.98, 0.85, 0.3] : [0.2, 0.7, 0.4], 0.5, false));
            if (garbage) {
                detail.push(box(root, engine, "compactorDoor", 0.08, H * 0.6, W * 0.85, -L * 0.48, H * 0.5, 0, [0.18, 0.45, 0.28], 0.6, false));
                detail.push(ball(root, engine, "trashBag", 0.3, -L * 0.3, H * 0.98, 0.3, [0.2, 0.22, 0.25], 0.8, false, 10));
            }
        }
        else if (isAmbulance || isIceCream) {
            // Van hộp: cứu thương trắng sọc đỏ / xe kem hồng cửa sổ bán hàng.
            box(root, engine, "vanBody", L, H * 0.8, W, 0, H * 0.52, 0, c, 0.45);
            box(root, engine, "vanGlass", L * 0.3, H * 0.3, W * 0.92, L * 0.33, H * 0.66, 0, GLASS, 0.25);
            if (isAmbulance) {
                box(root, engine, "ambStripe", L, 0.34, W + 0.04, 0, H * 0.42, 0, [0.9, 0.2, 0.22], 0.5);
                detail.push(box(root, engine, "crossV", 0.16, 0.62, 0.05, -L * 0.18, H * 0.68, W / 2 + 0.03, [0.9, 0.2, 0.22], 0.5, false));
                detail.push(box(root, engine, "crossH", 0.5, 0.16, 0.05, -L * 0.18, H * 0.68, W / 2 + 0.03, [0.9, 0.2, 0.22], 0.5, false));
                detail.push(box(root, engine, "ambLightRed", 0.34, 0.14, 0.3, L * 0.3, H * 0.98, W * 0.22, [0.95, 0.2, 0.2], 0.35, false));
                detail.push(box(root, engine, "ambLightBlue", 0.34, 0.14, 0.3, L * 0.3, H * 0.98, -W * 0.22, [0.2, 0.45, 0.95], 0.35, false));
            }
            else {
                box(root, engine, "kemStripe", L, 0.3, W + 0.04, 0, H * 0.3, 0, [0.95, 0.45, 0.65], 0.5);
                detail.push(box(root, engine, "kemWindow", L * 0.44, H * 0.34, 0.05, -L * 0.12, H * 0.62, W / 2 + 0.03, [0.75, 0.92, 0.98], 0.3, false));
                const awning = box(root, engine, "kemAwning", L * 0.5, 0.05, 0.55, -L * 0.12, H * 0.84, W / 2 + 0.24, [0.95, 0.45, 0.65], 0.8);
                awning.transform.setRotation(18, 0, 0);
                const coneSign = cone(root, engine, "kemCone", 0.26, 0.62, L * 0.18, H * 0.98, 0, [0.85, 0.62, 0.38], 12);
                coneSign.transform.setRotation(0, 0, 180);
                detail.push(ball(root, engine, "kemScoop", 0.27, L * 0.18, H * 0.98 + 0.42, 0, [0.98, 0.65, 0.8], 1, false, 12));
            }
        }
        else {
            const bodyH = sport ? H * 0.52 : H * 0.48;
            box(root, engine, "carBody", L, bodyH, W, 0, def.wheelR + bodyH / 2 - 0.08, 0, c, 0.35);
            const cabinL = isPickup ? L * 0.34
                : isOffroad ? L * 0.62 : isEvMini ? L * 0.72
                    : L * (sport ? 0.42 : 0.52);
            const cabinX = isPickup ? L * 0.18 : isOffroad ? -L * 0.06 : -L * 0.03;
            if (isConvertible) {
                // Mui trần: KHÔNG nóc/cabin kín — kính chắn gió thấp + ghế da lộ
                // thiên + thanh chống lật sau ghế.
                const windshield = box(root, engine, "convWindshield", 0.05, H * 0.34, W * 0.82, L * 0.16, def.wheelR + bodyH + H * 0.16, 0, GLASS, 0.2);
                windshield.transform.setRotation(0, 0, -20);
                for (const dz of [W * 0.24, -W * 0.24]) {
                    box(root, engine, "convSeat", 0.55, 0.42, 0.52, -L * 0.08, def.wheelR + bodyH + 0.12, dz, [0.55, 0.32, 0.2], 0.7);
                    detail.push(box(root, engine, "convHeadrest", 0.16, 0.24, 0.4, -L * 0.2, def.wheelR + bodyH + 0.42, dz, [0.45, 0.26, 0.16], 0.7, false));
                }
                const rollBar = cyl(root, engine, "convRollBar", 0.045, 0.045, W * 0.8, -L * 0.3, def.wheelR + bodyH + H * 0.3, 0, CHROME, 10);
                rollBar.transform.setRotation(90, 0, 0);
                detail.push(box(root, engine, "convStripe", L * 0.85, 0.07, W + 0.03, 0, def.wheelR + 0.3, 0, WHITE, 0.45, false));
            }
            else {
                const cabin = box(root, engine, "cabin", cabinL, H * 0.42, W * 0.88, cabinX, def.wheelR + bodyH + H * 0.18, 0, GLASS, 0.2);
                if (sport)
                    cabin.transform.setRotation(0, 0, -4);
                box(root, engine, "roof", cabinL * 0.92, 0.07, W * 0.84, cabinX, def.wheelR + bodyH + H * 0.4, 0, isEvMini ? WHITE : c, 0.35);
            }
            if (isOffroad) {
                // Địa hình: giá nóc + lốp dự phòng sau + cản thép trước + đèn nóc.
                box(root, engine, "roofRack", cabinL * 0.8, 0.09, W * 0.78, cabinX, def.wheelR + bodyH + H * 0.47, 0, DARK, 0.6);
                detail.push(box(root, engine, "roofCargo", cabinL * 0.55, 0.26, W * 0.6, cabinX - L * 0.05, def.wheelR + bodyH + H * 0.47 + 0.17, 0, [0.72, 0.55, 0.35], 0.8, false));
                const spare = cyl(root, engine, "spareTire", def.wheelR * 0.92, def.wheelR * 0.92, 0.18, -L / 2 - 0.12, def.wheelR + bodyH * 0.75, 0, TIRE, 16);
                spare.transform.setRotation(0, 0, 90);
                box(root, engine, "bullBar", 0.1, 0.42, W * 0.8, L / 2 + 0.1, def.wheelR + 0.28, 0, CHROME, 0.35);
                for (const dz of [W * 0.26, 0, -W * 0.26]) {
                    detail.push(ball(root, engine, "roofLight", 0.09, cabinX + cabinL * 0.42, def.wheelR + bodyH + H * 0.47, dz, [1, 0.92, 0.65], 1, false, 10));
                }
                detail.push(box(root, engine, "offroadStripe", L, 0.18, W + 0.03, 0, def.wheelR + 0.2, 0, DARK, 0.6, false));
            }
            if (isEvMini) {
                // Điện mini: sọc xanh lá + cổng sạc tròn hông + mặt trước kín
                // (không lưới tản nhiệt/ống xả), logo tia điện vàng.
                detail.push(box(root, engine, "evStripe", L, 0.16, W + 0.03, 0, def.wheelR + 0.26, 0, [0.2, 0.85, 0.5], 0.45, false));
                const port = cyl(root, engine, "evChargePort", 0.11, 0.11, 0.05, L * 0.3, def.wheelR + bodyH * 0.7, W / 2 + 0.02, WHITE, 12, false);
                port.transform.setRotation(90, 0, 0);
                detail.push(port);
                detail.push(ball(root, engine, "evBolt", 0.09, L / 2 + 0.03, def.wheelR + bodyH * 0.62, 0, [0.98, 0.85, 0.2], 1.3, false, 8));
                detail.push(box(root, engine, "evFrontPanel", 0.04, bodyH * 0.5, W * 0.7, L / 2 + 0.01, def.wheelR + bodyH * 0.45, 0, WHITE, 0.4, false));
            }
            if (isPickup) {
                box(root, engine, "bedWalls", L * 0.42, 0.42, W * 0.96, -L * 0.27, def.wheelR + bodyH + 0.1, 0, c, 0.45);
                box(root, engine, "bedCargo", L * 0.36, 0.4, W * 0.8, -L * 0.27, def.wheelR + bodyH + 0.42, 0, [0.82, 0.64, 0.4]);
            }
            if (def.kind === "taxi") {
                detail.push(box(root, engine, "taxiSign", 0.55, 0.18, 0.3, cabinX, def.wheelR + bodyH + H * 0.4 + 0.14, 0, [1, 0.9, 0.3], 0.4, false));
                box(root, engine, "taxiStripe", L, 0.16, W + 0.03, 0, def.wheelR + 0.32, 0, DARK, 0.5);
            }
            if (isPolice) {
                box(root, engine, "policeStripe", L, 0.3, W + 0.03, 0, def.wheelR + 0.42, 0, [0.15, 0.35, 0.8], 0.45);
                detail.push(box(root, engine, "policeLightBlue", 0.4, 0.15, 0.34, cabinX, def.wheelR + bodyH + H * 0.4 + 0.14, W * 0.2, [0.2, 0.45, 0.95], 0.35, false));
                detail.push(box(root, engine, "policeLightRed", 0.4, 0.15, 0.34, cabinX, def.wheelR + bodyH + H * 0.4 + 0.14, -W * 0.2, [0.95, 0.2, 0.2], 0.35, false));
            }
            if (sport) {
                const wing = box(root, engine, "spoiler", 0.4, 0.06, W * 0.92, -L * 0.46, H * 0.82, 0, DARK, 0.4);
                wing.transform.setRotation(0, 0, 10);
                detail.push(box(root, engine, "sportStripe", L * 0.9, 0.05, 0.34, 0, def.wheelR + bodyH + 0.02, 0, WHITE, 0.4, false));
            }
            if (def.kind === "car-sang") {
                detail.push(box(root, engine, "grille", 0.05, 0.3, W * 0.55, L / 2 + 0.01, def.wheelR + 0.3, 0, CHROME, 0.3, false));
            }
        }
        headlight(L / 2 + 0.02, def.wheelR + 0.42, W * 0.34);
        headlight(L / 2 + 0.02, def.wheelR + 0.42, -W * 0.34);
        taillight(-L / 2 - 0.02, def.wheelR + 0.45, W * 0.34);
        taillight(-L / 2 - 0.02, def.wheelR + 0.45, -W * 0.34);
        addPlate(L / 2 + 0.03, def.wheelR + 0.18, 0.5);
        addPlate(-L / 2 - 0.03, def.wheelR + 0.2, 0.5);
        seat = { x: L * 0.12, y: def.wheelR + 0.55, z: W * 0.22 };
    }
    if (opts.rider && def.kind !== "carry") {
        simpleRider(engine, root, seat.x, seat.y, seat.z, opts.riderShirt ?? [0.35, 0.6, 0.9], [0.95, 0.8, 0.2], detail);
    }
    const vm = {
        root, def, paint, plate, wheels, detail, seat, lodLevel: 0,
        spinWheels(distance) {
            if (def.wheelR <= 0)
                return;
            const deg = (distance / def.wheelR) * (180 / Math.PI);
            for (const w of wheels)
                w.transform.rotate(0, 0, -deg);
        },
        setLod(dist, crowd = 0) {
            const level = lodForDistance(dist, crowd).level;
            if (level === vm.lodLevel)
                return;
            vm.lodLevel = level;
            applyLod(root, detail, dist, crowd);
        },
    };
    return vm;
}
const FURNITURE_STYLE = {
    giuong: { size: [1.5, 0.45, 2.1], color: [0.55, 0.7, 0.95] },
    ban: { size: [1.4, 0.75, 0.9], color: [0.72, 0.52, 0.35] },
    ghe: { size: [0.45, 0.85, 0.45], color: [0.9, 0.55, 0.3] },
    tu: { size: [1.2, 2.0, 0.55], color: [0.6, 0.42, 0.28] },
    bep: { size: [1.6, 0.9, 0.65], color: [0.9, 0.9, 0.92] },
    tivi: { size: [1.5, 0.9, 0.1], color: [0.15, 0.18, 0.25] },
    cay: { size: [0.4, 0.8, 0.4], color: [0.35, 0.75, 0.4] },
    "be-ca": { size: [1.1, 0.9, 0.5], color: [0.5, 0.8, 0.95] },
    sofa: { size: [2.0, 0.85, 0.9], color: [0.85, 0.45, 0.5] },
    den: { size: [0.35, 1.5, 0.35], color: [0.98, 0.8, 0.4] },
    tranh: { size: [1.0, 0.8, 0.06], color: [0.95, 0.7, 0.4] },
    dan: { size: [1.5, 1.0, 0.65], color: [0.2, 0.18, 0.22] },
    "ban-tho": { size: [1.2, 1.1, 0.5], color: [0.55, 0.3, 0.18] },
    quat: { size: [0.5, 1.4, 0.5], color: [0.85, 0.88, 0.9] },
    "may-lanh": { size: [1.0, 0.35, 0.25], color: [0.95, 0.95, 0.97] },
    "tu-lanh": { size: [0.8, 1.8, 0.7], color: [0.8, 0.88, 0.92] },
};
/** Dựng nhà 3D theo bậc + màu sơn + sân + nội thất cơ bản (lưới 12×8 của
 *  house.html: x 0..11, y 0..7). Nhà hàng xóm dùng cùng hàm với tier/màu/
 *  decor thật của họ nên hiện đúng bậc. */
export function buildHouseModel(engine, parent, tierId, opts = {}) {
    const def = HOUSE_BY_ID[tierId] ?? HOUSE_BY_ID["nha-cap-4"];
    const wall = hexToRgb(opts.wallColor ?? def.wall);
    const floorC = hexToRgb(opts.floorColor ?? def.floor);
    const roofC = hexToRgb(opts.roofColor ?? def.roofColor);
    const [W, D, floorH] = def.dims;
    const root = parent.createChild(`House-${def.id}`);
    const detail = [];
    const interiorGroup = root.createChild("Interior");
    const totalH = floorH * def.floors;
    // Sàn + sân trước.
    box(root, engine, "yardGround", W + 4, 0.12, D + 5, 0, -0.06, 1.2, [0.55, 0.8, 0.45]);
    box(root, engine, "floorSlab", W, 0.18, D, 0, 0.09, 0, floorC);
    // Tường sau + 2 bên (mặt trước tùy interior).
    box(root, engine, "wallBack", W, totalH, 0.22, 0, totalH / 2, -D / 2, wall);
    box(root, engine, "wallL", 0.22, totalH, D, -W / 2, totalH / 2, 0, wall);
    box(root, engine, "wallR", 0.22, totalH, D, W / 2, totalH / 2, 0, wall);
    for (let f = 1; f < def.floors; f++) {
        box(root, engine, "floorSlabUp", W - 0.2, 0.14, D - 0.2, 0, f * floorH, 0, floorC);
    }
    if (opts.interior) {
        // Mặt trước mở: lan can thấp + cột góc, thấy nội thất từ sân.
        box(root, engine, "frontRail", W, 0.85, 0.18, 0, 0.42, D / 2, wall);
        for (const dx of [-W / 2 + 0.15, W / 2 - 0.15]) {
            box(root, engine, "frontPillar", 0.3, totalH, 0.3, dx, totalH / 2, D / 2, wall);
        }
        if (def.floors > 1)
            box(root, engine, "frontBeam", W, 0.35, 0.22, 0, floorH, D / 2, wall);
    }
    else {
        box(root, engine, "wallFront", W, totalH, 0.22, 0, totalH / 2, D / 2, wall);
        box(root, engine, "door", 1.05, 2.15, 0.1, -W * 0.22, 1.08, D / 2 + 0.12, [0.5, 0.35, 0.22], 0.6);
        detail.push(ball(root, engine, "doorKnob", 0.055, -W * 0.22 + 0.38, 1.05, D / 2 + 0.2, [0.98, 0.8, 0.25], 1, false, 8));
        for (let f = 0; f < def.floors; f++) {
            for (const dx of [W * 0.24, -W * 0.38]) {
                if (f === 0 && dx < 0)
                    continue;
                const y = f * floorH + floorH * 0.58;
                box(root, engine, "window", 1.05, 1.15, 0.09, dx, y, D / 2 + 0.12, GLASS, 0.25);
                detail.push(box(root, engine, "windowFrame", 1.18, 0.09, 0.1, dx, y + 0.62, D / 2 + 0.12, WHITE, 0.7, false));
            }
            if (f > 0)
                box(root, engine, "balcony", W * 0.7, 0.1, 0.85, 0, f * floorH + 0.12, D / 2 + 0.45, WHITE);
        }
    }
    // Mái theo phong cách bậc nhà.
    const roofY = totalH + 0.15;
    if (def.roof === "ngoi" || def.roof === "cong" || def.roof === "co-trang") {
        const slabL = box(root, engine, "roofL", W + 1.0, 0.16, D * 0.62, 0, roofY + D * 0.14, -D * 0.24, roofC, 0.8);
        slabL.transform.setRotation(24, 0, 0);
        const slabR = box(root, engine, "roofR", W + 1.0, 0.16, D * 0.62, 0, roofY + D * 0.14, D * 0.24, roofC, 0.8);
        slabR.transform.setRotation(-24, 0, 0);
        cyl(root, engine, "roofRidge", 0.14, 0.14, W + 1.0, 0, roofY + D * 0.28, 0, roofC, 10)
            .transform.setRotation(0, 0, 90);
        if (def.roof !== "ngoi") {
            for (const dx of [-W / 2 - 0.4, W / 2 + 0.4]) {
                const tip = cone(root, engine, "roofTip", 0.22, 0.7, dx, roofY + D * 0.3, 0, [0.98, 0.8, 0.25], 8);
                tip.transform.setRotation(0, 0, dx < 0 ? 35 : -35);
            }
        }
    }
    else if (def.roof === "kinh") {
        box(root, engine, "glassRoof", W + 0.5, 0.14, D + 0.5, 0, roofY + 0.25, 0, GLASS, 0.2);
        box(root, engine, "roofEdge", W + 0.7, 0.18, 0.3, 0, roofY + 0.1, D / 2 + 0.2, roofC, 0.5);
    }
    else {
        box(root, engine, "flatRoof", W + 0.6, 0.22, D + 0.6, 0, roofY, 0, roofC, 0.8);
        detail.push(box(root, engine, "waterTank", 0.9, 0.8, 0.9, W * 0.3, roofY + 0.5, -D * 0.25, CHROME, 0.5, false));
    }
    // Cầu thang đơn giản khi nhiều tầng (thấy trong chế độ interior).
    if (def.floors > 1) {
        for (let i = 0; i < 7; i++) {
            box(interiorGroup, engine, "stair", 0.95, 0.14, 0.42, W / 2 - 0.75, 0.3 + i * (floorH / 7), -D / 2 + 0.7 + i * 0.44, floorC);
        }
    }
    // Nội thất: decor thật (lưới 12×8) hoặc mẫu theo bậc.
    const decor = opts.decor && opts.decor.length > 0
        ? opts.decor
        : def.interior.map((kind, i) => ({ kind, x: 1 + (i % 4) * 3, y: 1 + Math.floor(i / 4) * 3 }));
    for (const item of decor.slice(0, 40)) {
        const st = FURNITURE_STYLE[item.kind];
        if (!st)
            continue;
        const gx = -W / 2 + 0.8 + (Math.max(0, Math.min(11, item.x)) / 11) * (W - 1.6);
        const gz = -D / 2 + 0.8 + (Math.max(0, Math.min(7, item.y)) / 7) * (D - 1.6);
        const e = box(interiorGroup, engine, `furn-${item.kind}`, st.size[0], st.size[1], st.size[2], gx, st.size[1] / 2 + 0.18, gz, st.color, 0.8);
        if (item.rot)
            e.transform.setRotation(0, item.rot * 90, 0);
        if (item.kind === "cay")
            ball(interiorGroup, engine, "plantTop", 0.34, gx, 1.05, gz, [0.3, 0.75, 0.38], 0.9);
        if (item.kind === "den")
            detail.push(ball(interiorGroup, engine, "lampGlow", 0.16, gx, 1.6, gz, [1, 0.9, 0.6], 1, false, 10));
    }
    interiorGroup.isActive = opts.interior !== false || decor.length > 0;
    // Sân: cổng/rào/đèn/cây/gara/hồ bơi/sân thượng/chuồng thú.
    const yard = opts.yard ?? def.yard;
    const frontZ = D / 2 + 2.6;
    for (const kind of yard) {
        if (kind === "rao") {
            for (let x = -W / 2 - 1.6; x <= W / 2 + 1.6; x += 0.85) {
                if (Math.abs(x) < 1.1)
                    continue;
                detail.push(box(root, engine, "fencePost", 0.09, 0.95, 0.09, x, 0.48, frontZ, WHITE, 0.8, false));
            }
            box(root, engine, "fenceRail", W + 3.4, 0.08, 0.06, 0, 0.82, frontZ, WHITE, 0.8);
        }
        else if (kind === "cong") {
            for (const dx of [-1.05, 1.05])
                box(root, engine, "gatePost", 0.28, 1.7, 0.28, dx, 0.85, frontZ, wall);
            box(root, engine, "gateL", 0.95, 1.25, 0.07, -0.52, 0.72, frontZ, [0.35, 0.4, 0.48], 0.45);
            box(root, engine, "gateR", 0.95, 1.25, 0.07, 0.52, 0.72, frontZ, [0.35, 0.4, 0.48], 0.45);
        }
        else if (kind === "cay-san") {
            cyl(root, engine, "treeTrunk", 0.13, 0.18, 1.7, -W / 2 - 1.2, 0.85, frontZ - 1.4, [0.45, 0.32, 0.22], 8);
            ball(root, engine, "treeTop", 1.05, -W / 2 - 1.2, 2.5, frontZ - 1.4, [0.32, 0.72, 0.38], 0.9);
            ball(root, engine, "treeTop2", 0.7, -W / 2 - 0.6, 2.1, frontZ - 1.2, [0.4, 0.8, 0.42], 0.9);
        }
        else if (kind === "den-san") {
            cyl(root, engine, "yardLampPost", 0.05, 0.07, 2.1, W / 2 + 1.3, 1.05, frontZ - 0.8, DARK, 8);
            detail.push(ball(root, engine, "yardLamp", 0.2, W / 2 + 1.3, 2.25, frontZ - 0.8, [1, 0.85, 0.55], 1.1, false, 12));
        }
        else if (kind === "gara") {
            box(root, engine, "garage", 3.4, 2.5, 4.6, W / 2 + 2.4, 1.25, 0.4, wall);
            box(root, engine, "garageDoor", 2.7, 2.0, 0.1, W / 2 + 2.4, 1.0, 2.75, [0.55, 0.6, 0.66], 0.5);
            box(root, engine, "garageRoof", 3.8, 0.18, 5.0, W / 2 + 2.4, 2.6, 0.4, roofC, 0.8);
        }
        else if (kind === "ho-boi") {
            box(root, engine, "poolEdge", 4.2, 0.35, 2.6, W * 0.22, 0.18, frontZ - 1.5, WHITE, 0.6);
            box(root, engine, "poolWater", 3.9, 0.3, 2.3, W * 0.22, 0.3, frontZ - 1.5, [0.35, 0.75, 0.95], 0.25);
        }
        else if (kind === "san-thuong") {
            box(root, engine, "terrace", W * 0.7, 0.14, 2.2, 0, totalH + 0.45, D / 2 - 0.8, floorC);
            detail.push(ball(root, engine, "terracePlant", 0.4, -W * 0.28, totalH + 0.95, D / 2 - 0.8, [0.35, 0.75, 0.4], 0.85, false, 10));
        }
        else if (kind === "chuong-thu") {
            box(root, engine, "petHouse", 0.95, 0.75, 0.9, -W / 2 - 1.1, 0.38, D / 2 + 0.6, [0.85, 0.6, 0.35]);
            const petRoof = cone(root, engine, "petRoof", 0.75, 0.45, -W / 2 - 1.1, 0.98, D / 2 + 0.6, roofC, 4);
            petRoof.transform.setRotation(0, 45, 0);
        }
    }
    const hm = {
        root, def, detail, interiorGroup, lodLevel: 0,
        setLod(dist, crowd = 0) {
            const level = lodForDistance(dist, crowd).level;
            if (level === hm.lodLevel)
                return;
            hm.lodLevel = level;
            applyLod(root, detail, dist, crowd);
        },
    };
    return hm;
}
/** Dòng xe đa dạng chạy 2 làn phố: model/màu/biển theo seed, LOD theo
 *  khoảng cách camera, không cấp phát mới trong update. */
export class TrafficSystem {
    constructor(engine, parent, lanes = [
        { z: 5.6, dir: 1, speed: 6.5 }, { z: 8.8, dir: -1, speed: 7.5 },
    ], count = 10, bounds = 38, seed = "traffic") {
        this.engine = engine;
        this.parent = parent;
        this.bounds = bounds;
        this.cars = [];
        for (let i = 0; i < count; i++) {
            const lane = lanes[i % lanes.length];
            const v = trafficVehicle(`${seed}:${i}`);
            // Buýt/tải chỉ làn ngoài (xa vỉa hè) để không che gian hàng.
            const model = buildVehicleModel(engine, parent, v.modelId, {
                paint: v.paint, plate: v.plate,
                rider: !["xe-buyt", "xe-tai-giao-hang", "taxi", "ban-tai", "oto-nho", "oto-sang", "oto-the-thao",
                    "xe-cuu-thuong", "xe-canh-sat", "xe-kem", "xe-cho-rac",
                    "xe-tai-nho", "xe-khach-16-cho", "xe-mui-tran", "xe-dia-hinh", "xe-dien-mini"].includes(v.modelId),
                riderShirt: [0.3 + (i % 5) * 0.13, 0.55, 0.9 - (i % 4) * 0.15],
            });
            const x = -bounds + (i * (bounds * 2)) / Math.max(1, count) + (i % 3);
            model.root.transform.setPosition(x, 0, lane.z);
            model.root.transform.setRotation(0, lane.dir > 0 ? 0 : 180, 0);
            this.cars.push({ model, x, lane, speed: lane.speed * (0.8 + (i % 4) * 0.12) });
        }
    }
    update(dt, camX, crowd = 0) {
        for (const car of this.cars) {
            const step = car.speed * car.lane.dir * dt;
            car.x += step;
            if (car.x > this.bounds + 6)
                car.x = -this.bounds - 6;
            if (car.x < -this.bounds - 6)
                car.x = this.bounds + 6;
            const dist = Math.abs(car.x - camX);
            car.model.setLod(dist, crowd);
            if (car.model.lodLevel < 2) {
                car.model.root.transform.setPosition(car.x, Math.abs(Math.sin(car.x * 2.2)) * 0.015, car.lane.z);
                car.model.spinWheels(Math.abs(step));
            }
        }
    }
    /** Xe gần điểm nhất trong bán kính (va chạm/còi cảnh báo khi lái/đi bộ). */
    nearest(x, z, radius) {
        let best = null;
        let bestD = radius;
        for (const car of this.cars) {
            const d = Math.hypot(car.x - x, car.lane.z - z);
            if (d < bestD) {
                bestD = d;
                best = car;
            }
        }
        return best;
    }
    dispose() {
        for (const car of this.cars)
            car.model.root.destroy();
        this.cars = [];
        void this.engine;
        void this.parent;
    }
}
/** Động học lái xe gắn phố index: lên/xuống xe, ga/phanh/lùi, lái theo
 *  joystick/WASD/click (main quy về throttle/steer), kẹp biên phố, chở hàng
 *  theo sức chứa catalog. Tiền/xăng/độ bền vẫn server validate (vehDrive). */
export class DriveController {
    constructor(modelId, bounds = { minX: -29, maxX: 29, minZ: 3.9, maxZ: 10.6 }) {
        this.modelId = modelId;
        this.bounds = bounds;
        this.state = {
            mounted: false, x: 0, z: 5.6, yawDeg: 0, speed: 0, distance: 0, cargo: 0, crashed: false,
        };
    }
    get def() { return VEHICLE_BY_ID[this.modelId] ?? VEHICLE_BY_ID["xe-so"]; }
    get maxSpeed() { return 2.2 * this.def.speedMul; }
    mount(x, z) {
        this.state.mounted = true;
        this.state.x = x;
        this.state.z = z;
        this.state.speed = 0;
    }
    dismount() {
        this.state.mounted = false;
        this.state.speed = 0;
        return { x: this.state.x, z: this.state.z - 1.1 }; // bước xuống phía vỉa hè
    }
    loadCargo(qty) {
        if (qty < 0 || this.state.cargo + qty > this.def.cargo)
            return false;
        this.state.cargo += qty;
        return true;
    }
    step(dt, input, traffic) {
        const s = this.state;
        s.crashed = false;
        if (!s.mounted)
            return s;
        const throttle = Math.max(-1, Math.min(1, input.throttle));
        const steer = Math.max(-1, Math.min(1, input.steer));
        if (throttle > 0)
            s.speed = Math.min(this.maxSpeed, s.speed + throttle * 4.5 * dt);
        else if (throttle < 0)
            s.speed = Math.max(-this.maxSpeed * 0.3, s.speed + throttle * 7 * dt);
        else
            s.speed *= Math.max(0, 1 - 1.4 * dt); // thả ga: trôi chậm lại
        if (Math.abs(s.speed) > 0.05) {
            const turn = steer * 55 * Math.min(1, Math.abs(s.speed) / 3) * Math.sign(s.speed);
            s.yawDeg = ((s.yawDeg + turn * dt) % 360 + 360) % 360;
            const rad = (s.yawDeg * Math.PI) / 180;
            const step = s.speed * dt;
            s.x += Math.cos(rad) * step;
            s.z -= Math.sin(rad) * step;
            s.distance += Math.abs(step);
        }
        // Va chạm biên lòng đường: dừng + báo crash (main trừ tiền theo luật cũ).
        if (s.x < this.bounds.minX || s.x > this.bounds.maxX ||
            s.z < this.bounds.minZ || s.z > this.bounds.maxZ) {
            s.x = Math.max(this.bounds.minX, Math.min(this.bounds.maxX, s.x));
            s.z = Math.max(this.bounds.minZ, Math.min(this.bounds.maxZ, s.z));
            if (Math.abs(s.speed) > 2.5)
                s.crashed = true;
            s.speed = 0;
        }
        if (traffic && Math.abs(s.speed) > 0.5) {
            const hit = traffic.nearest(s.x, s.z, Math.max(1.1, this.def.dims[0] * 0.42));
            if (hit) {
                s.crashed = true;
                s.speed = 0;
            }
        }
        return s;
    }
}
export { CHARACTER_BY_ID, HOUSE_BY_ID, VEHICLE_BY_ID };
