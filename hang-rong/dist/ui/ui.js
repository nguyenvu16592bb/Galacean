/**
 * ui/ui.ts — UI 2D HTML/CSS: HUD, panel chợ/gian/túi/thời trang/xã hội/
 * nhiệm vụ/xếp hạng/hồ sơ/cài đặt, modal đối thoại, chat đa kênh, toast.
 * Mọi nút đều gọi GameApi thật (main.ts) — không nút giả.
 */
import { GOODS, GOOD_BY_ID, CATEGORY_LABEL, goodIconHtml } from "../data/catalog.js";
import { ACHIEVEMENTS, BALANCE, DAILY_QUESTS, DECORS, DISTRICTS, FASHION, FIGHTERS, NEIGHBORS, STALL_TIERS, } from "../data/config.js";
import { fmt } from "../core/state.js";
import { i18n } from "../core/i18n.js";
import { MAX_LEVEL, TITLES, equippedTitle, titleById, titleForLevel, titleTier } from "../data/titles.js";
import { POTENTIAL_LABEL } from "../data/levels.js";
const $ = (id) => document.getElementById(id);
const audioBridge = () => window.__hangrongAudio;
export const uiSfx = (name) => {
    if (!name)
        return;
    try {
        audioBridge()?.sfx(name);
    }
    catch { /* audio chưa sẵn sàng */ }
};
export const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export class UI {
    constructor(store, api) {
        this.store = store;
        this.api = api;
        this.panelName = "";
        this.panelTab = "";
        this.toastTimer = 0;
        this.chatChannel = "world";
        this.chatTarget = "";
        this.mailBadge = 0;
        // ---------------- Xã hội ----------------
        this.socialData = {};
        $("panel-close").addEventListener("click", () => this.closePanel());
        $("panel-wrap").addEventListener("click", (e) => {
            if (e.target === $("panel-wrap"))
                this.closePanel();
        });
        $("panel-body").addEventListener("click", (e) => { void this.onPanelClick(e); });
        $("panel-tabs").addEventListener("click", (e) => {
            const btn = e.target.closest("[data-tab]");
            if (btn) {
                uiSfx("click");
                this.panelTab = btn.dataset.tab;
                this.renderPanel();
            }
        });
    }
    toast(msg, ms = 3200) {
        const t = $("toast");
        t.textContent = msg;
        t.style.display = "block";
        window.clearTimeout(this.toastTimer);
        this.toastTimer = window.setTimeout(() => { t.style.display = "none"; }, ms);
    }
    modal(title, bodyHtml, buttons) {
        $("modal-title").textContent = title;
        $("modal-body").innerHTML = bodyHtml;
        const wrap = $("modal-btns");
        wrap.innerHTML = "";
        for (const b of buttons) {
            const btn = document.createElement("button");
            btn.className = `btn${b.primary ? " primary" : " ghost"}`;
            btn.textContent = b.label;
            btn.addEventListener("click", () => { this.closeModal(); b.fn?.(); });
            wrap.appendChild(btn);
        }
        $("modal-wrap").style.display = "flex";
        uiSfx("open");
    }
    closeModal() {
        if ($("modal-wrap").style.display === "flex")
            uiSfx("close");
        $("modal-wrap").style.display = "none";
    }
    modalOpen() { return $("modal-wrap").style.display === "flex"; }
    panelOpen() { return $("panel-wrap").style.display === "flex"; }
    openPanel(name, tab = "") {
        uiSfx("open");
        this.panelName = name;
        this.panelTab = tab;
        $("panel-wrap").style.display = "flex";
        this.renderPanel();
        if (name === "social")
            void this.refreshSocial();
    }
    closePanel() {
        if ($("panel-wrap").style.display === "flex")
            uiSfx("close");
        $("panel-wrap").style.display = "none";
        this.panelName = "";
    }
    goodIcon(id) {
        const g = GOOD_BY_ID[id];
        if (!g)
            return `<div class="good-icon">❓</div>`;
        return goodIconHtml(g);
    }
    tabsHtml(tabs) {
        return tabs.map(([id, label]) => `<button class="tab-btn${this.panelTab === id ? " sel" : ""}" data-tab="${id}">${label}</button>`).join("");
    }
    renderPanel() {
        const s = this.store.s;
        const titles = {
            market: `🧺 ${i18n.t("market")}`, stall: `🏪 ${i18n.t("stall")}`, inventory: `🎒 ${i18n.t("inventory")}`,
            fashion: `👗 ${i18n.t("fashion")}`, social: `👥 ${i18n.t("social")}`, quests: `📜 ${i18n.t("quests")}`,
            ranking: `🏆 ${i18n.t("ranking")}`, profile: `🧑 ${i18n.t("profile")}`, settings: `⚙️ ${i18n.t("settings")}`,
            buidoi: "🐟 Bụi Đời Chợ Cá", neighbors: "🏘️ Hàng xóm",
        };
        $("panel-title").textContent = titles[this.panelName] ?? this.panelName;
        let tabs = "";
        let body = "";
        switch (this.panelName) {
            case "market":
                body = this.renderMarket();
                break;
            case "stall":
                body = this.renderStall();
                break;
            case "inventory":
                body = this.renderInventory();
                break;
            case "fashion":
                body = this.renderFashion();
                break;
            case "quests":
                body = this.renderQuests();
                break;
            case "ranking":
                body = this.renderRanking();
                break;
            case "profile":
                body = this.renderProfile();
                break;
            case "settings":
                body = this.renderSettings();
                break;
            case "buidoi":
                body = this.renderBuidoi();
                break;
            case "neighbors":
                body = this.renderNeighbors();
                break;
            case "social": {
                if (!this.panelTab)
                    this.panelTab = "friends";
                tabs = this.tabsHtml([
                    ["friends", "👥 Bạn bè"], ["guild", "🏮 Hội buôn"], ["couple", "💕 Cặp đôi"],
                    ["mail", `✉️ Hộp thư${this.mailBadge ? ` (${this.mailBadge})` : ""}`],
                    ["playermarket", "🛒 Chợ người chơi"], ["pvp", "⚔️ PvP"], ["feed", "📰 Dòng hoạt động"],
                ]);
                body = this.renderSocial();
                break;
            }
            default: body = "";
        }
        $("panel-tabs").innerHTML = tabs;
        $("panel-body").innerHTML = body;
        void s;
    }
    // ---------------- Chợ đầu mối ----------------
    renderMarket() {
        const s = this.store.s;
        const cats = [...new Set(GOODS.map((g) => g.category))];
        let html = `<p class="muted">Giá nhập biến động theo ngày. Phí vận chuyển ${fmt(BALANCE.transportFee)}/đơn.
      Intelligence ${this.store.intelligence} giúp giảm giá nhập ${Math.min(25, Math.round(this.store.intelligence * 0.4))}%.
      ${this.api.guildWelfarePct() > 0 ? `Phúc lợi hội giảm thêm ${this.api.guildWelfarePct()}%.` : ""}
      Tiền: <b>${fmt(s.cash)}</b></p>`;
        for (const cat of cats) {
            html += `<h3 style="margin:12px 0 2px">${CATEGORY_LABEL[cat]}</h3>`;
            for (const g of GOODS.filter((x) => x.category === cat)) {
                const locked = s.level < g.unlockLevel;
                const mul = s.marketMul[g.id] ?? 1;
                const buy = this.store.buyPrice(g.id);
                const stock = this.store.stock(g.id);
                const cap = this.store.capacityOf(g.id);
                html += `<div class="card row">${this.goodIcon(g.id)}
          <div class="grow"><b>${g.name}</b> <span class="muted">${g.rarity}</span><br>
          <span class="muted">${g.desc}</span><br>
          Nhập <b>${fmt(buy)}</b> <span class="${mul > 1.05 ? "price-up" : mul < 0.95 ? "price-down" : "muted"}">
          ${mul > 1.05 ? "▲ đắt" : mul < 0.95 ? "▼ rẻ" : "— ổn định"}</span>
          · Bán ${fmt(this.store.sellPrice(g.id))} · Kho <b>${stock}/${cap}</b>
          ${locked ? `<br><span class="price-up">🔒 Mở khóa ở cấp ${g.unlockLevel}</span>` : ""}</div>
          <div style="display:flex;flex-direction:column;gap:5px">
            <button class="btn small" data-act="buy" data-id="${g.id}" data-qty="1" ${locked ? "disabled" : ""}>Mua 1</button>
            <button class="btn small primary" data-act="buy" data-id="${g.id}" data-qty="10" ${locked ? "disabled" : ""}>Mua 10</button>
          </div></div>`;
            }
        }
        return html;
    }
    // ---------------- Gian hàng ----------------
    renderStall() {
        const s = this.store.s;
        const tier = this.store.stallTierDef();
        let html = "";
        if (s.stallSlot < 0) {
            html += `<div class="card"><b>Chưa có gian hàng cố định!</b><br>
        <span class="muted">Mua 1 trong 6 vị trí gian ở khu phố hiện tại (${fmt(BALANCE.stallSlotCost)}) để bày hàng lên kệ,
        khách ghé đông hơn. Chưa mua vẫn bán rong bằng gánh/xe được.</span>
        <div class="chip-row" style="margin-top:9px">${[0, 1, 2, 3, 4, 5].map((i) => `<button class="chip" data-act="buy-slot" data-id="${i}">Gian ${i + 1}</button>`).join("")}</div></div>`;
        }
        else {
            html += `<div class="card row"><div class="grow"><b>Gian số ${s.stallSlot + 1}</b> · ${tier.name} · ${esc(s.businessType)}<br>
        <span class="muted">${tier.desc}</span></div>
        <button class="btn ${s.stallOpen ? "primary" : ""}" data-act="toggle-open">${s.stallOpen ? "Đang mở 🟢" : "Đang đóng 🔴"}</button></div>`;
        }
        // Mức giá
        html += `<div class="card"><b>Mức giá bán</b><div class="chip-row" style="margin-top:8px">
      ${BALANCE.priceTiers.map((t, i) => `<button class="chip${s.priceTier === i ? " sel" : ""}" data-act="price-tier" data-id="${i}">${t.name} ×${t.mul}</button>`).join("")}
      </div><span class="muted">Rẻ đông khách ít lời · Chát ít khách nhiều lời.</span></div>`;
        // Loại hình
        const types = ["Ăn uống vỉa hè", "Tạp hóa", "Thời trang", "Trái cây & rau củ", "Đồ uống giải khát", "Quà lưu niệm"];
        html += `<div class="card"><b>Loại hình kinh doanh</b><div class="chip-row" style="margin-top:8px">
      ${types.map((t) => `<button class="chip${s.businessType === t ? " sel" : ""}" data-act="biz-type" data-id="${esc(t)}">${t}</button>`).join("")}
      </div></div>`;
        // Kệ bày hàng
        html += `<div class="card"><b>Bày hàng lên kệ (${s.shelf.length}/${tier.shelfSlots})</b><br>
      <span class="muted">Khách chỉ hỏi mua món đang bày (hoặc món bạn có kho). Chạm để bày/gỡ.</span>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:9px">
      ${GOODS.filter((g) => s.level >= g.unlockLevel).map((g) => {
            const on = s.shelf.includes(g.id);
            return `<button class="chip${on ? " sel" : ""}" data-act="shelf" data-id="${g.id}">${g.emoji} ${g.name} (${this.store.stock(g.id)})</button>`;
        }).join("")}</div></div>`;
        // Nâng cấp
        const next = STALL_TIERS[s.stallTier + 1];
        html += `<div class="card"><b>Nâng cấp gian hàng</b><br>
      ${STALL_TIERS.map((t, i) => `<div class="row" style="padding:4px 0">
        <span>${i === s.stallTier ? "✅" : i < s.stallTier ? "✔️" : "🔒"}</span>
        <div class="grow"><b>${t.name}</b> <span class="muted">kho ×${t.capacityMul} · phục vụ ×${t.serveMul} · khách ×${t.customerMul} · kệ ${t.shelfSlots} món</span></div>
        <span>${t.cost ? fmt(t.cost) : "—"}</span></div>`).join("")}
      ${next ? `<button class="btn primary" data-act="upgrade-stall" style="margin-top:8px">Nâng lên ${next.name} · ${fmt(next.cost)}</button>` : "<p class='muted'>Đã đạt bậc cao nhất Ki-ốt!</p>"}
      </div>`;
        // Trang trí
        html += `<div class="card"><b>Trang trí gian hàng</b>${DECORS.map((d) => {
            const owned = s.decors.includes(d.id);
            return `<div class="row" style="padding:5px 0"><span style="font-size:24px">${d.emoji}</span>
        <div class="grow"><b>${d.name}</b><br><span class="muted">${d.desc}</span></div>
        ${owned ? "<span>✅ Đã có</span>" : `<button class="btn small" data-act="buy-decor" data-id="${d.id}">${fmt(d.cost)}</button>`}</div>`;
        }).join("")}</div>`;
        // Khu phố
        html += `<div class="card"><b>Khu phố kinh doanh</b>${DISTRICTS.map((d) => {
            const unlocked = s.unlockedDistricts.includes(d.id);
            const current = s.districtId === d.id;
            return `<div class="row" style="padding:5px 0"><div class="grow"><b>${d.name}</b><br>
        <span class="muted">${d.desc} Thuê ${fmt(d.rentPerDay)}/ngày · khách ×${d.customerMul} · giá ×${d.priceMul}</span></div>
        ${current ? "<span>📍 Đang ở</span>" : unlocked
                ? `<button class="btn small" data-act="switch-district" data-id="${d.id}">Chuyển tới</button>`
                : `<button class="btn small primary" data-act="unlock-district" data-id="${d.id}" ${s.level < d.unlockLevel ? "disabled" : ""}>Mở ${fmt(d.unlockCost)} (Lv${d.unlockLevel})</button>`}
        </div>`;
        }).join("")}</div>`;
        // Kinh tế
        html += `<div class="card"><b>Kinh tế hôm nay (Ngày ${s.day})</b>
      <div class="stat-grid" style="margin-top:8px">
        <div class="stat-box"><b>${fmt(s.cash)}</b>Tiền mặt</div>
        <div class="stat-box"><b>${fmt(s.today.revenue)}</b>Doanh thu</div>
        <div class="stat-box"><b>${fmt(s.today.purchase)}</b>Nhập hàng</div>
        <div class="stat-box"><b>${fmt(s.today.operating)}</b>Vận hành</div>
        <div class="stat-box"><b>${fmt(this.store.dailyProfit())}</b>Lợi nhuận ngày</div>
        <div class="stat-box"><b>${fmt(this.store.inventoryValue())}</b>Giá trị kho</div>
        <div class="stat-box"><b>${fmt(this.store.shopValue())}</b>Giá trị gian hàng</div>
        <div class="stat-box"><b>${s.today.served}</b>Khách đã phục vụ</div>
      </div></div>`;
        return html;
    }
    // ---------------- Túi đồ ----------------
    renderInventory() {
        const s = this.store.s;
        const items = GOODS.filter((g) => this.store.stock(g.id) > 0);
        let html = `<p class="muted">Tổng ${this.store.totalStock()} món · giá trị kho ${fmt(this.store.inventoryValue())}</p>`;
        if (!items.length)
            html += `<div class="card">Kho trống trơn! Qua <b>Chợ đầu mối</b> nhập hàng về bán nhé.</div>`;
        for (const g of items) {
            html += `<div class="card row">${this.goodIcon(g.id)}
        <div class="grow"><b>${g.name}</b> × ${this.store.stock(g.id)}<br>
        <span class="muted">${CATEGORY_LABEL[g.category]} · ${g.rarity} · bán ${fmt(this.store.sellPrice(g.id))}/món</span></div>
        <button class="btn small ghost" data-act="shelf" data-id="${g.id}">${s.shelf.includes(g.id) ? "Gỡ khỏi kệ" : "Bày lên kệ"}</button></div>`;
        }
        html += `<h3 style="margin:14px 0 4px">Lịch sử giao dịch</h3>`;
        if (!s.history.length)
            html += `<p class="muted">Chưa có giao dịch nào.</p>`;
        for (const h of s.history.slice(0, 30)) {
            html += `<div class="row" style="padding:4px 2px;border-bottom:1px dashed #e8d9bf">
        <span class="muted">Ngày ${h.day}</span><div class="grow">${esc(h.label)}</div>
        <b class="${h.amount >= 0 ? "price-down" : "price-up"}">${h.amount >= 0 ? "+" : ""}${fmt(h.amount)}</b></div>`;
        }
        return html;
    }
    // ---------------- Thời trang ----------------
    renderFashion() {
        const s = this.store.s;
        let html = `<p class="muted">Trang phục đổi ngoại hình 3D thật + cộng chỉ số. Đang mặc:
      ${Object.values(s.fashionEquipped).map((id) => FASHION.find((f) => f.id === id)?.name).filter(Boolean).join(", ") || "chưa có"}</p>`;
        for (const f of FASHION) {
            const owned = s.fashionOwned.includes(f.id);
            const equipped = s.fashionEquipped[f.slot] === f.id;
            const stats = [
                f.beauty ? `Đẹp +${f.beauty}` : "", f.intelligence ? `Trí +${f.intelligence}` : "",
                f.health ? `Sức +${f.health}` : "", f.damage ? `Công +${f.damage}` : "",
                f.defense ? `Thủ +${f.defense}` : "",
            ].filter(Boolean).join(" · ");
            html += `<div class="card row"><span style="font-size:34px">${f.emoji}</span>
        <div class="grow"><b>${f.name}</b><br><span class="muted">${f.desc}</span><br><span class="price-down">${stats}</span></div>
        ${equipped ? `<button class="btn small ghost" data-act="equip" data-id="${f.id}">Đang mặc ✓</button>`
                : owned ? `<button class="btn small" data-act="equip" data-id="${f.id}">${i18n.t("equip")}</button>`
                    : `<button class="btn small primary" data-act="buy-fashion" data-id="${f.id}">${fmt(f.cost)}</button>`}
        </div>`;
        }
        return html;
    }
    // ---------------- Nhiệm vụ / thành tựu ----------------
    renderQuests() {
        const s = this.store.s;
        let html = `<h3>Nhiệm vụ ngày ${s.day}</h3>`;
        for (const q of DAILY_QUESTS) {
            const prog = this.api.questProgress(q.metric);
            const claimed = s.questsClaimed.includes(`${s.day}:${q.id}`);
            const done = prog >= q.target;
            html += `<div class="card"><div class="row"><div class="grow"><b>${q.name}</b><br>
        <span class="muted">${q.desc}: ${Math.min(prog, q.target).toLocaleString("vi-VN")}/${q.target.toLocaleString("vi-VN")}</span>
        <div class="progress"><i style="width:${Math.min(100, (prog / q.target) * 100)}%"></i></div></div>
        ${claimed ? "<span>✅ Đã nhận</span>" : `<button class="btn small primary" data-act="claim-quest" data-id="${q.id}" ${done ? "" : "disabled"}>${fmt(q.rewardCash)}</button>`}
        </div></div>`;
        }
        html += `<h3 style="margin-top:14px">Thành tựu</h3>`;
        for (const a of ACHIEVEMENTS) {
            const prog = this.api.achievementProgress(a.metric);
            const claimed = s.achievementsClaimed.includes(a.id);
            const done = prog >= a.target;
            html += `<div class="card"><div class="row"><div class="grow"><b>🏅 ${a.name}</b><br>
        <span class="muted">${a.desc}: ${Math.min(prog, a.target).toLocaleString("vi-VN")}/${a.target.toLocaleString("vi-VN")}</span>
        <div class="progress"><i style="width:${Math.min(100, (prog / a.target) * 100)}%"></i></div></div>
        ${claimed ? "<span>✅</span>" : `<button class="btn small primary" data-act="claim-ach" data-id="${a.id}" ${done ? "" : "disabled"}>${fmt(a.rewardCash)}</button>`}
        </div></div>`;
        }
        return html;
    }
    // ---------------- Xếp hạng ----------------
    renderRanking() {
        const s = this.store.s;
        const lb = this.api.leaderboard();
        let html = `<h3>Doanh thu hôm nay ${this.api.online() ? "(online, server ghi nhận)" : "(offline — nối server để xếp hạng với người chơi khác)"}</h3>`;
        const rows = lb.length ? lb : [{ name: s.name, revenue: s.today.revenue }];
        rows.forEach((r, i) => {
            html += `<div class="card row"><span style="font-size:20px">${["🥇", "🥈", "🥉"][i] ?? `#${i + 1}`}</span>
        <div class="grow"><b>${esc(r.name)}</b>${r.name === s.name ? " (bạn)" : ""}</div><b>${fmt(r.revenue)}</b></div>`;
        });
        html += `<div id="rankings-extra"><p class="muted">Đang tải xếp hạng giàu nhất / danh tiếng / Bụi Đời / hội / cặp đôi…</p></div>`;
        if (this.api.online()) {
            void this.api.social("rankings").then((res) => {
                const el = document.getElementById("rankings-extra");
                if (!el || !res)
                    return;
                const section = (title, list, money = false) => `<h3 style="margin-top:12px">${title}</h3>` + ((list ?? []).slice(0, 10).map((r, i) => {
                    const t = titleById(r.titleId);
                    const badge = t ? ` <span style="color:${titleTier(t.level).color};font-weight:700">${t.icon} ${esc(t.name)}</span>` : "";
                    return `<div class="row" style="padding:3px 2px"><span>#${i + 1}</span><div class="grow"><b>${esc(r.name)}</b>${r.level ? ` <span class="muted">Lv${r.level}</span>` : ""}${badge}</div><span>${money ? fmt(r.value) : r.value.toLocaleString("vi-VN")}</span></div>`;
                }).join("") || "<p class='muted'>Chưa có dữ liệu.</p>");
                el.innerHTML =
                    section("🏅 Cấp & danh hiệu", res.level) +
                        section("💰 Giàu nhất", res.rich, true) +
                        section("🌟 Danh tiếng", res.reputation) +
                        section("🐟 Bụi Đời Chợ Cá", res.battle) +
                        section("🏮 Hội buôn", res.guilds, true) +
                        section("💕 Cặp đôi", res.couples);
            });
        }
        else {
            html = html.replace("Đang tải xếp hạng giàu nhất / danh tiếng / Bụi Đời / hội / cặp đôi…", "Xếp hạng nhiều hạng mục cần online (server tổng hợp).");
        }
        return html;
    }
    // ---------------- Hồ sơ ----------------
    renderProfile() {
        const s = this.store.s;
        const st = this.store;
        const cur = equippedTitle(s.level, s.selectedTitle);
        const curTier = titleTier(cur.level);
        const next = TITLES.find((t) => t.level > s.level);
        const claimed = new Set(s.titleRewardsClaimed ?? []);
        const titleRows = TITLES.map((t) => {
            const tier = titleTier(t.level);
            const unlocked = s.level >= t.level;
            const wearing = cur.id === t.id;
            return `<div class="card row" style="${unlocked ? "" : "opacity:.55"}">
        <span style="font-size:24px">${unlocked ? t.icon : "🔒"}</span>
        <div class="grow"><b style="color:${tier.color};${tier.glow ? `text-shadow:0 0 8px ${tier.color}` : ""}">${esc(t.name)}</b>
        <span class="muted"> · Lv${t.level} · bậc ${tier.name}</span><br>
        <span class="muted">${esc(t.desc)}${t.reward ? ` Thưởng mở khóa: ${fmt(t.reward)}.` : ""}</span>
        ${unlocked ? `<div class="chip-row" style="margin-top:6px">
          <button class="chip${wearing ? " sel" : ""}" data-act="title-select" data-id="${t.id}" ${wearing ? "disabled" : ""}>${wearing ? "Đang đeo" : "Đeo danh hiệu"}</button>
          <button class="chip" data-act="title-preview" data-id="${t.id}">👁️ Xem hào quang</button>
          ${t.reward && !claimed.has(t.id) ? `<button class="chip" data-act="title-claim" data-id="${t.id}">🎁 Nhận ${fmt(t.reward)}</button>` : t.reward ? "<span class='muted'>Đã nhận thưởng ✓</span>" : ""}
        </div>` : `<br><span class="muted">Cần cấp ${t.level} (bạn đang cấp ${s.level}).</span>`}
        </div></div>`;
        }).join("");
        return `<div class="card row"><img src="assets/img/characters.webp" alt="Nhân vật phố hàng rong" style="width:110px;border-radius:13px" onerror="this.outerHTML='<div style=\'width:110px;height:82px;border-radius:13px;background:linear-gradient(135deg,#ffd43b,#ff8a3d);display:flex;align-items:center;justify-content:center;font-size:40px\'>🧑‍🌾🏮</div>'">
      <div class="grow"><b style="font-size:18px">${esc(s.name)}</b><br>
      <span style="color:${curTier.color};font-weight:900;${curTier.glow ? `text-shadow:0 0 10px ${curTier.color}` : ""}">${cur.icon} ${esc(cur.name)}</span>
      <span class="muted"> · bậc ${curTier.name}</span><br>
      <span class="muted">Cấp ${s.level}/${MAX_LEVEL} · ${s.level >= MAX_LEVEL ? "MAX" : `${s.xp}/${st.xpNeed()} XP`} · ${esc(s.businessType)}<br>
      ${next ? `Danh hiệu tiếp theo: ${next.icon} ${esc(next.name)} ở cấp ${next.level}.` : "Đã chạm đỉnh danh hiệu!"}<br>
      ${this.store.district().name} · ${tierName(s.stallTier)}</span></div></div>
      <h3 style="margin:14px 0 4px">🏅 Danh hiệu Bụi Đời Chợ Lớn (cấp 1→${MAX_LEVEL})</h3>
      <p class="muted">Đeo danh hiệu nào, hào quang + vòng pháp trận dưới chân theo bậc danh hiệu đó. Thưởng tiền nhận 1 lần, server validate khi online.</p>
      ${titleRows}
      ${this.potentialHtml()}
      <div class="stat-grid">
        <div class="stat-box"><b>${st.beauty}</b>💄 Beauty<br><span class="muted">hút khách</span></div>
        <div class="stat-box"><b>${st.intelligence}</b>🧠 Intelligence<br><span class="muted">giảm giá nhập</span></div>
        <div class="stat-box"><b>${Math.round(s.health)}/${st.healthMax}</b>❤️ Health<br><span class="muted">sức bền ngày</span></div>
        <div class="stat-box"><b>${st.damage}</b>⚔️ Damage</div>
        <div class="stat-box"><b>${st.defense}</b>🛡️ Defense</div>
        <div class="stat-box"><b>${s.reputation}</b>🌟 Reputation</div>
        <div class="stat-box"><b>${s.totals.served}</b>Khách đã phục vụ</div>
        <div class="stat-box"><b>${s.totals.battleWins}</b>Trận Bụi Đời thắng</div>
        <div class="stat-box"><b>${s.totals.gifts}</b>Quà đã tặng</div>
        <div class="stat-box"><b>${s.totals.visits}</b>Lượt thăm hàng xóm</div>
      </div>
      <p class="muted" style="margin-top:10px">Công thức chỉ số là bản dựng lại (chưa có tư liệu gốc xác minh):
      Beauty = 10 + thời trang; Intelligence = 10 + thời trang + (cấp−1)×2, giảm giá nhập tối đa 25%;
      Health = 50 + thời trang + (cấp−1)×5; Damage/Defense tương tự cho Bụi Đời.</p>
      <div class="row" style="margin-top:10px;gap:8px">
        <button class="btn" data-act="photo">📸 Chụp gian hàng</button>
        <button class="btn ghost" data-act="open-neighbors">🏘️ Hàng xóm</button>
      </div>
      <h3 style="margin:14px 0 4px">Lịch sử thăm</h3>
      ${s.visitHistory.length ? s.visitHistory.slice(0, 10).map((v) => `<div class="row" style="padding:3px 2px"><span class="muted">Ngày ${v.day}</span><div class="grow">${esc(v.name)} — ${esc(v.note)}</div></div>`).join("")
            : "<p class='muted'>Chưa thăm ai. Qua gian hàng xóm chào hỏi đi!</p>"}`;
    }
    potentialHtml() {
        const st = this.store;
        const full = st.fullStats();
        const pot = st.potential;
        const rows = Object.keys(POTENTIAL_LABEL).map((k) => `<div class="row" style="padding:4px 0"><span class="grow">${POTENTIAL_LABEL[k]}</span>
       <b>${pot[k]}</b>
       <button class="chip" data-act="potential-alloc" data-id="${k}" ${st.potentialFree <= 0 ? "disabled" : ""}>+1</button></div>`).join("");
        return `<h3 style="margin:14px 0 4px">📊 Chỉ số cấp ${full.level}/200 + điểm tiềm năng</h3>
      <p class="muted">EXP cấp tiếp theo: ${full.level >= MAX_LEVEL ? "MAX" : `${this.store.s.xp}/${full.xpNeed}`} ·
      HP ${full.hp} · Energy ${full.energy} · ATK ${full.atk} · DEF ${full.def} ·
      Crit ${full.crit}% · Accuracy ${full.accuracy}% · Evasion ${full.evasion}% ·
      Tốc độ ${full.speed} m/s · Thể lực ${full.stamina} · Danh tiếng ${full.reputation}</p>
      <p class="muted">Điểm tiềm năng chưa dùng: <b>${st.potentialFree}</b> (mỗi cấp +3 điểm; online server validate).</p>
      ${rows}
      <div class="row" style="margin-top:6px"><button class="chip" data-act="potential-alloc" data-id="reset">↩️ Tẩy điểm (50.000đ)</button></div>`;
    }
    // ---------------- Cài đặt ----------------
    renderSettings() {
        const s = this.store.s;
        const lang = i18n.lang;
        return `<div class="card"><b>Ngôn ngữ / Language</b><div class="chip-row" style="margin-top:8px">
        <button class="chip${lang === "vi" ? " sel" : ""}" data-act="lang" data-id="vi">🇻🇳 Tiếng Việt</button>
        <button class="chip${lang === "en" ? " sel" : ""}" data-act="lang" data-id="en">🇬🇧 English</button></div></div>
      <div class="card"><b>Âm thanh &amp; nhạc</b><div class="chip-row" style="margin-top:8px">
        <button class="chip${s.soundOn ? " sel" : ""}" data-act="sound">${s.soundOn ? "🔊 Âm thanh: Bật" : "🔇 Âm thanh: Tắt"}</button>
        <button class="chip${audioBridge() ? (audioBridge().audioState().muted ? "" : " sel") : (s.musicOn ? " sel" : "")}" data-act="music">🎵 Nhạc phố chính: <span id="music-state">${audioBridge() ? (audioBridge().audioState().muted ? "Tắt" : "Bật") : (s.musicOn ? "Bật" : "Tắt")}</span></button></div>
        <p class="muted" style="margin-top:6px">Chỉnh âm lượng nhạc/hiệu ứng bằng nút 🔊 ở góc trên phải.</p></div>
      <div class="card"><b>✨ Hào quang &amp; vòng pháp trận</b><div class="chip-row" style="margin-top:8px">
        <button class="chip${s.auraOn !== false ? " sel" : ""}" data-act="aura-self">${s.auraOn !== false ? "✨ Hào quang của mình: Bật" : "🚫 Hào quang của mình: Tắt"}</button></div>
        <p class="muted" style="margin:8px 0 4px">Hiệu ứng của người chơi khác:</p><div class="chip-row">
        <button class="chip${(s.auraOthers ?? 2) === 2 ? " sel" : ""}" data-act="aura-others" data-id="2">Đầy đủ</button>
        <button class="chip${(s.auraOthers ?? 2) === 1 ? " sel" : ""}" data-act="aura-others" data-id="1">Giảm hạt</button>
        <button class="chip${(s.auraOthers ?? 2) === 0 ? " sel" : ""}" data-act="aura-others" data-id="0">Tắt</button></div></div>
      <div class="card"><b>💥 Hiệu ứng VFX (kinh công/combo/lên cấp…)</b><div class="chip-row" style="margin-top:8px">
        <button class="chip${s.vfxOn !== false ? " sel" : ""}" data-act="vfx-self">${s.vfxOn !== false ? "💥 VFX của mình: Bật" : "🚫 VFX của mình: Tắt"}</button></div>
        <p class="muted" style="margin:8px 0 4px">Mức hạt (máy yếu/đông người tự giảm thêm):</p><div class="chip-row">
        <button class="chip${(s.vfxLevel ?? 2) === 2 ? " sel" : ""}" data-act="vfx-level" data-id="2">Đầy đủ</button>
        <button class="chip${(s.vfxLevel ?? 2) === 1 ? " sel" : ""}" data-act="vfx-level" data-id="1">Giảm hạt</button>
        <button class="chip${(s.vfxLevel ?? 2) === 0 ? " sel" : ""}" data-act="vfx-level" data-id="0">Tối thiểu</button></div>
        <p class="muted" style="margin:8px 0 4px">Hiệu ứng của người chơi khác:</p><div class="chip-row">
        <button class="chip${(s.vfxOthers ?? 2) === 2 ? " sel" : ""}" data-act="vfx-others" data-id="2">Đầy đủ</button>
        <button class="chip${(s.vfxOthers ?? 2) === 1 ? " sel" : ""}" data-act="vfx-others" data-id="1">Chỉ hiệu ứng lớn</button>
        <button class="chip${(s.vfxOthers ?? 2) === 0 ? " sel" : ""}" data-act="vfx-others" data-id="0">Tắt</button></div></div>
      <div class="card"><b>Giao diện</b><div class="chip-row" style="margin-top:8px">
        <button class="chip" data-act="dark">🌙 Chế độ tối panel</button>
        <button class="chip" data-act="font-dec">A− Chữ nhỏ</button>
        <button class="chip" data-act="font-inc">A+ Chữ lớn</button>
        <button class="chip" data-act="fullscreen">⛶ Toàn màn hình</button></div></div>
      <div class="card"><b>Dữ liệu</b><p class="muted">Tiến trình lưu trên máy (localStorage + IndexedDB).
        Online thì tiền/kho do server giữ. Chơi lại từ đầu sẽ xóa tiến trình local.</p>
        <button class="btn primary" data-act="reset" style="margin-top:8px">🗑️ Chơi lại từ đầu</button></div>`;
    }
    // ---------------- Bụi Đời ----------------
    renderBuidoi() {
        const st = this.store;
        let html = `<p class="muted">Đấu chỉ số minh bạch (bản dựng lại — luật gốc Bụi Đời Chợ Cá chưa có tư liệu xác minh).
      Chỉ số của bạn: ⚔️ ${st.damage} · 🛡️ ${st.defense} · ❤️ ${st.healthMax} · 💄 ${st.beauty} · 🧠 ${st.intelligence}.
      Mặc thêm thời trang để tăng chỉ số. PvP người thật ở mục Xã hội → PvP.</p>`;
        for (const f of FIGHTERS) {
            html += `<div class="card row"><span style="font-size:32px">🐟</span>
        <div class="grow"><b>${f.name}</b> <span class="muted">Lv${f.level} · ${f.title} · ${titleForLevel(f.level).icon} ${titleForLevel(f.level).name}</span><br>
        <span class="muted">"${f.quote}"</span><br>
        ⚔️ ${f.damage} · 🛡️ ${f.defense} · ❤️ ${f.health} · Thưởng ${fmt(f.rewardCash)} + ${f.rewardRep} danh tiếng</div>
        <button class="btn primary" data-act="battle-npc" data-id="${f.id}">Đấu</button></div>`;
        }
        return html;
    }
    // ---------------- Hàng xóm NPC ----------------
    renderNeighbors() {
        const s = this.store.s;
        let html = `<p class="muted">5 gian hàng xóm cùng khu phố. Thăm, tặng quà, oẳn tù tì, trêu chọc, giúp trông hàng — thân thiện tăng theo tương tác.</p>`;
        for (const n of NEIGHBORS) {
            const friendly = s.friendliness[n.id] ?? 0;
            html += `<div class="card"><div class="row"><span style="font-size:30px">🧑‍🌾</span>
        <div class="grow"><b>${n.name}</b> <span class="muted">Lv${n.level} · ${titleForLevel(n.level).icon} ${titleForLevel(n.level).name} · 🌟 ${n.reputation}</span><br>
        <span class="muted">${n.stallName} · chuyên ${n.specialty} · thân thiện ${friendly}</span></div></div>
        <div class="chip-row" style="margin-top:8px">
          <button class="chip" data-act="neighbor" data-id="${n.id}" data-sub="visit">👋 Thăm</button>
          <button class="chip" data-act="neighbor" data-id="${n.id}" data-sub="gift">🎁 Tặng quà</button>
          <button class="chip" data-act="neighbor" data-id="${n.id}" data-sub="oantuti">✂️ Oẳn tù tì</button>
          <button class="chip" data-act="neighbor" data-id="${n.id}" data-sub="help">🛎️ Trông hàng hộ</button>
          <button class="chip" data-act="neighbor" data-id="${n.id}" data-sub="tease">😜 Trêu chọc</button>
          <button class="chip" data-act="neighbor" data-id="${n.id}" data-sub="profile">🧾 Hồ sơ</button>
        </div></div>`;
        }
        return html;
    }
    async refreshSocial() {
        if (!this.api.online()) {
            this.renderPanel();
            return;
        }
        const actions = ["friends", "guildInfo", "guildList", "coupleInfo", "mailList", "marketList", "feedList"];
        await Promise.all(actions.map(async (a) => {
            this.socialData[a] = await this.api.social(a);
        }));
        const mail = this.socialData.mailList?.mail ?? [];
        this.mailBadge = mail.filter((m) => !m.claimed).length;
        if (this.panelName === "social")
            this.renderPanel();
    }
    offlineNote() {
        return `<div class="card">📴 Đang <b>Offline</b>. Phần xã hội với người chơi thật (kết bạn, hội, chợ người chơi, PvP)
      cần nối server. Hàng xóm NPC vẫn chơi đầy đủ ở mục <button class="btn small ghost" data-act="open-neighbors">🏘️ Hàng xóm</button></div>`;
    }
    renderSocial() {
        const online = this.api.online();
        switch (this.panelTab) {
            case "friends": return this.renderFriends(online);
            case "guild": return this.renderGuild(online);
            case "couple": return this.renderCouple(online);
            case "mail": return this.renderMail(online);
            case "playermarket": return this.renderPlayerMarket(online);
            case "pvp": return this.renderPvp(online);
            case "feed": return this.renderFeed(online);
            default: return "";
        }
    }
    renderFriends(online) {
        let html = "";
        if (!online)
            html += this.offlineNote();
        html += `<div class="card"><b>Tìm người chơi</b>
      <div class="row" style="margin-top:8px"><input class="text-in grow" id="friend-search" placeholder="Tên người chơi…" ${online ? "" : "disabled"}>
      <button class="btn" data-act="friend-search" ${online ? "" : "disabled"}>Tìm</button></div>
      <div id="friend-search-result"></div></div>`;
        const data = this.socialData.friends;
        const requests = data?.requests ?? [];
        if (requests.length) {
            html += `<h3>Lời mời kết bạn</h3>` + requests.map((name) => `<div class="card row"><div class="grow"><b>${esc(name)}</b> muốn kết bạn</div>
          <button class="btn small" data-act="friend-respond" data-id="${esc(name)}" data-sub="1">Nhận</button>
          <button class="btn small ghost" data-act="friend-respond" data-id="${esc(name)}" data-sub="0">Từ chối</button></div>`).join("");
        }
        const friends = data?.friends ?? [];
        html += `<h3 style="margin-top:10px">Bạn bè (${friends.length})</h3>`;
        if (!friends.length)
            html += `<p class="muted">${online ? "Chưa có bạn nào. Tìm người chơi hoặc nhận gợi ý bên dưới!" : "Kết bạn cần online."}</p>`;
        for (const f of friends) {
            html += `<div class="card"><div class="row"><span>${f.online ? "🟢" : "⚪"}</span>
        <div class="grow"><b>${esc(f.name)}</b> <span class="muted">Lv${f.level} · ${f.online ? `đang ở ${esc(f.area || "khu phố")}` : "offline"} · thân thiện ${f.friendliness}</span></div></div>
        <div class="chip-row" style="margin-top:7px">
          <button class="chip" data-act="dm" data-id="${esc(f.name)}">💬 Nhắn riêng</button>
          <button class="chip" data-act="gift-player" data-id="${esc(f.name)}">🎁 Tặng quà</button>
          <button class="chip" data-act="rate-player" data-id="${esc(f.name)}">⭐ Đánh giá gian</button>
          <button class="chip" data-act="tease-player" data-id="${esc(f.name)}">😜 Trêu</button>
          <button class="chip" data-act="friend-remove" data-id="${esc(f.name)}">Hủy bạn</button>
          <button class="chip" data-act="block-player" data-id="${esc(f.name)}">🚫 Chặn</button>
          <button class="chip" data-act="report-player" data-id="${esc(f.name)}">⚠️ Báo cáo</button>
        </div></div>`;
        }
        const suggestions = data?.suggestions ?? [];
        if (suggestions.length) {
            html += `<h3 style="margin-top:10px">Gợi ý kết bạn (cùng khu)</h3>` + suggestions.map((p) => `<div class="card row"><div class="grow"><b>${esc(p.name)}</b> <span class="muted">đang ở ${esc(p.area || "khu phố")}</span></div>
          <button class="btn small" data-act="friend-request" data-id="${esc(p.name)}">Kết bạn</button></div>`).join("");
        }
        html += `<h3 style="margin-top:12px">Hàng xóm NPC</h3>
      <button class="btn" data-act="open-neighbors">🏘️ Mở danh sách hàng xóm</button>`;
        return html;
    }
    renderGuild(online) {
        let html = "";
        if (!online)
            html += this.offlineNote();
        const info = this.socialData.guildInfo;
        const guild = info?.guild;
        if (guild) {
            const members = info?.members ?? [];
            const quest = info?.quest;
            html += `<div class="card"><b style="font-size:17px">🏮 ${esc(guild.name)}</b>
        <span class="muted">Lv${guild.level} · quỹ ${fmt(guild.fund)} · hội trưởng ${esc(guild.leader)}</span><br>
        <span class="price-down">Phúc lợi: giảm giá nhập ${Number(info?.welfarePct ?? 0)}%</span>
        ${quest ? `<br><span class="muted">Nhiệm vụ hội: ${esc(quest.desc)} (${quest.progress}/${quest.target})</span>
        <div class="progress"><i style="width:${Math.min(100, (quest.progress / quest.target) * 100)}%"></i></div>` : ""}
        <div class="chip-row" style="margin-top:9px">
          <button class="chip" data-act="guild-donate" data-id="50000">Đóng quỹ 50k</button>
          <button class="chip" data-act="guild-donate" data-id="200000">Đóng quỹ 200k</button>
          <button class="chip" data-act="guild-chat-focus">💬 Chat hội</button>
          <button class="chip" data-act="guild-leave">Rời hội</button>
        </div>
        <h4 style="margin-top:10px">Thành viên (${members.length})</h4>
        ${members.map((m) => `<div class="row" style="padding:3px 2px"><span>${m.online ? "🟢" : "⚪"}</span>
          <div class="grow"><b>${esc(m.name)}</b></div><span class="muted">${m.role === "leader" ? "Hội trưởng" : m.role === "officer" ? "Phó hội" : "Thành viên"}</span>
          ${guild.leader === this.store.s.name && m.role === "member" ? `<button class="btn small ghost" data-act="guild-promote" data-id="${esc(m.name)}">Thăng phó</button>` : ""}
          </div>`).join("")}</div>`;
        }
        else if (online) {
            html += `<div class="card"><b>Tạo hội buôn</b> <span class="muted">(tốn 500.000đ, phúc lợi giảm giá nhập theo cấp hội)</span>
        <div class="row" style="margin-top:8px"><input class="text-in grow" id="guild-name" placeholder="Tên hội…">
        <input type="color" id="guild-color" value="#e8572a" style="width:48px;height:42px;border:none;background:none">
        <button class="btn primary" data-act="guild-create">Tạo</button></div></div>`;
        }
        const guilds = this.socialData.guildList?.guilds ?? [];
        html += `<h3 style="margin-top:10px">Bảng xếp hạng hội</h3>`;
        if (!guilds.length)
            html += `<p class="muted">${online ? "Chưa có hội nào. Hãy là người đầu tiên!" : "Cần online."}</p>`;
        guilds.forEach((g, i) => {
            html += `<div class="card row"><span>#${i + 1}</span><div class="grow"><b>🏮 ${esc(g.name)}</b>
        <span class="muted">Lv${g.level} · ${g.members} thành viên · quỹ ${fmt(g.fund)} · trưởng ${esc(g.leader)}</span></div>
        ${online && !guild ? `<button class="btn small" data-act="guild-join" data-id="${esc(g.name)}">Gia nhập</button>` : ""}</div>`;
        });
        return html;
    }
    renderCouple(online) {
        const info = this.socialData.coupleInfo;
        const partner = info?.partner;
        let html = "";
        if (partner) {
            html += `<div class="card" style="text-align:center"><div style="font-size:40px">💕</div>
        <b>${esc(this.store.s.name)} ❤️ ${esc(partner)}</b><br>
        <span class="muted">Điểm tình cảm: ${Number(info?.affection ?? 0)} · Danh hiệu: ${esc(String(info?.title ?? "Cặp đôi phố hàng rong"))}</span>
        <div class="chip-row" style="justify-content:center;margin-top:10px">
          <button class="chip" data-act="couple-gift">🎁 Tặng quà cặp đôi</button>
          <button class="chip" data-act="couple-wedding">🎉 Tiệc cưới mini ở cà phê</button>
          <button class="chip" data-act="couple-break">💔 Chia tay</button>
        </div></div>`;
        }
        else {
            html += `<div class="card"><b>Chưa có cặp đôi</b><br>
        <span class="muted">Tỏ tình với người chơi khác (online) hoặc hàng xóm NPC. Cặp đôi có danh hiệu trên đầu,
        tặng quà tăng tình cảm.</span>
        ${online ? `<div class="row" style="margin-top:9px"><input class="text-in grow" id="couple-target" placeholder="Tên người ấy…">
          <button class="btn primary" data-act="couple-propose">💌 Tỏ tình</button></div>` : ""}
        <div class="chip-row" style="margin-top:9px">
          ${NEIGHBORS.map((n) => `<button class="chip" data-act="couple-npc" data-id="${n.id}">💌 ${n.name}</button>`).join("")}
        </div></div>`;
            if (!online)
                html += this.offlineNote();
        }
        return html;
    }
    renderMail(online) {
        let html = "";
        if (!online)
            html += this.offlineNote();
        const mail = this.socialData.mailList?.mail ?? [];
        html += `<div class="card"><b>Gửi thư + quà</b>
      <input class="text-in" id="mail-to" placeholder="Người nhận…" style="margin-top:8px" ${online ? "" : "disabled"}>
      <input class="text-in" id="mail-subject" placeholder="Tiêu đề…" style="margin-top:6px" ${online ? "" : "disabled"}>
      <textarea id="mail-body" rows="2" placeholder="Nội dung…" style="margin-top:6px" ${online ? "" : "disabled"}></textarea>
      <div class="row" style="margin-top:7px">
        <select id="mail-item" class="text-in grow" ${online ? "" : "disabled"}>
          <option value="">— Không đính kèm món —</option>
          ${GOODS.filter((g) => this.store.stock(g.id) > 0).map((g) => `<option value="${g.id}">${g.emoji} ${g.name} (có ${this.store.stock(g.id)})</option>`).join("")}
        </select>
        <input class="text-in" id="mail-cash" type="number" min="0" placeholder="Tiền đính kèm" style="width:130px" ${online ? "" : "disabled"}>
        <button class="btn primary" data-act="mail-send" ${online ? "" : "disabled"}>Gửi</button>
      </div></div>`;
        html += `<h3>Hộp thư (${mail.length})</h3>`;
        if (!mail.length)
            html += `<p class="muted">Hộp thư trống.</p>`;
        for (const m of [...mail].reverse()) {
            const gift = m.itemId ? `${GOOD_BY_ID[m.itemId]?.emoji ?? ""} ${GOOD_BY_ID[m.itemId]?.name ?? m.itemId} ×${m.qty}` : "";
            const cash = m.cash ? fmt(m.cash) : "";
            html += `<div class="card"><div class="row"><div class="grow"><b>${esc(m.subject || "(không tiêu đề)")}</b>
        <span class="muted">từ ${esc(m.from)}</span><br><span>${esc(m.body)}</span>
        ${gift || cash ? `<br><span class="price-down">🎁 Đính kèm: ${gift} ${cash}</span>` : ""}</div>
        ${!m.claimed && (gift || cash) ? `<button class="btn small primary" data-act="mail-claim" data-id="${esc(m.id)}">Nhận quà</button>` : ""}
        <button class="btn small ghost" data-act="mail-delete" data-id="${esc(m.id)}">Xóa</button></div></div>`;
        }
        return html;
    }
    renderPlayerMarket(online) {
        let html = "";
        if (!online)
            html += this.offlineNote();
        const myItems = GOODS.filter((g) => this.store.stock(g.id) > 0);
        html += `<div class="card"><b>Rao bán cho người chơi khác</b>
      <span class="muted">(server giữ hàng ký gửi, phí giao dịch 5%)</span>
      <div class="row" style="margin-top:8px">
        <select id="pm-item" class="text-in grow" ${online ? "" : "disabled"}>
          ${myItems.map((g) => `<option value="${g.id}">${g.emoji} ${g.name} (có ${this.store.stock(g.id)})</option>`).join("")}
        </select>
        <input class="text-in" id="pm-qty" type="number" min="1" value="1" style="width:64px" ${online ? "" : "disabled"}>
        <input class="text-in" id="pm-price" type="number" min="1000" placeholder="Giá" style="width:110px" ${online ? "" : "disabled"}>
        <button class="btn primary" data-act="pm-sell" ${online && myItems.length ? "" : "disabled"}>Rao bán</button>
      </div></div>`;
        const listings = this.socialData.marketList?.listings ?? [];
        html += `<h3>Đang rao bán (${listings.length})</h3>`;
        if (!listings.length)
            html += `<p class="muted">${online ? "Chưa ai rao bán." : "Cần online."}</p>`;
        for (const l of listings) {
            const g = GOOD_BY_ID[l.itemId];
            const mine = l.seller === this.store.s.name;
            html += `<div class="card row">${this.goodIcon(l.itemId)}
        <div class="grow"><b>${g?.name ?? l.itemId} ×${l.qty}</b><br>
        <span class="muted">Người bán: ${esc(l.seller)}${mine ? " (bạn)" : ""}</span></div>
        <b>${fmt(l.price)}</b>
        ${mine ? `<button class="btn small ghost" data-act="pm-cancel" data-id="${esc(l.id)}">Hủy rao</button>`
                : `<button class="btn small primary" data-act="pm-buy" data-id="${esc(l.id)}">Mua</button>`}
        </div>`;
        }
        return html;
    }
    renderPvp(online) {
        let html = "";
        if (!online)
            html += this.offlineNote();
        html += `<div class="card"><b>✂️ Oẳn tù tì PvP</b><br>
      <span class="muted">Thách đấu người chơi khác, server phân xử, cược tiền tùy chọn (0–100.000đ).
      Cả hai cùng ra chiêu trong 30 giây.</span>
      <div class="row" style="margin-top:8px">
        <input class="text-in grow" id="pvp-target" placeholder="Tên đối thủ…" ${online ? "" : "disabled"}>
        <input class="text-in" id="pvp-bet" type="number" min="0" max="100000" value="10000" style="width:110px" ${online ? "" : "disabled"}>
      </div>
      <div class="chip-row" style="margin-top:8px">
        <button class="chip" data-act="pvp-rps" data-id="0" ${online ? "" : "disabled"}>✂️ Kéo</button>
        <button class="chip" data-act="pvp-rps" data-id="1" ${online ? "" : "disabled"}>✊ Búa</button>
        <button class="chip" data-act="pvp-rps" data-id="2" ${online ? "" : "disabled"}>✋ Bao</button>
      </div></div>
      <div class="card"><b>🐟 Bụi Đời Chợ Cá PvP</b><br>
      <span class="muted">Đấu chỉ số + trang bị với người thật, server tính từng lượt.
      Thắng nhận 50.000đ + 5 danh tiếng. Cả hai bấm sẵn sàng trong 60 giây.</span>
      <div class="row" style="margin-top:8px">
        <input class="text-in grow" id="pvp-battle-target" placeholder="Tên đối thủ…" ${online ? "" : "disabled"}>
        <button class="btn primary" data-act="pvp-battle" ${online ? "" : "disabled"}>⚔️ Sẵn sàng đấu</button>
      </div></div>
      <div class="card"><b>Đấu NPC</b><br><span class="muted">Không cần online: oẳn tù tì + Bụi Đời với hàng xóm/đối thủ chợ cá.</span>
      <div class="chip-row" style="margin-top:8px">
        <button class="chip" data-act="open-neighbors">✂️ Oẳn tù tì hàng xóm</button>
        <button class="chip" data-act="open-buidoi">🐟 Bụi Đời NPC</button>
      </div></div>`;
        return html;
    }
    renderFeed(online) {
        let html = "";
        if (!online)
            html += this.offlineNote();
        const feed = this.socialData.feedList?.feed ?? [];
        html += `<div class="card"><b>Đăng dòng hoạt động</b>
      <div class="row" style="margin-top:8px"><input class="text-in grow" id="feed-text" placeholder="Khoe gì đó với cả phố…" maxlength="160" ${online ? "" : "disabled"}>
      <button class="btn" data-act="feed-post" ${online ? "" : "disabled"}>Đăng</button></div></div>`;
        if (!feed.length)
            html += `<p class="muted">Chưa có hoạt động nào.</p>`;
        for (const f of [...feed].reverse()) {
            html += `<div class="card">📰 <b>${esc(f.from)}</b> ${esc(f.text)}</div>`;
        }
        return html;
    }
    // ---------------- Xử lý click panel ----------------
    val(id) {
        return document.getElementById(id)?.value?.trim() ?? "";
    }
    async onPanelClick(e) {
        const btn = e.target.closest("[data-act]");
        if (!btn || btn.disabled)
            return;
        const act = btn.dataset.act;
        // SE theo hành động chính trong panel; các act tự mở/đóng panel/modal
        // để openPanel/closePanel/modal phát tiếng, tránh chồng 2 tiếng.
        const sfxByAct = {
            buy: "buy", "buy-slot": "buy", "buy-decor": "buy", "buy-fashion": "buy",
            "pm-buy": "buy", "unlock-district": "unlock", "upgrade-stall": "unlock",
            "claim-quest": "coin", "claim-ach": "coin", "title-claim": "coin",
            "mail-claim": "coin", "pm-sell": "sell", "gift-player": "gift",
            "couple-gift": "gift", "mail-send": "chat", "feed-post": "chat",
            "battle-npc": "hit", "pvp-battle": "hit", "pvp-rps": "hit",
            "open-neighbors": "", "open-buidoi": "", dm: "", "guild-chat-focus": "",
            "switch-district": "", "title-preview": "", photo: "", reset: "", music: "",
        };
        uiSfx(sfxByAct[act] ?? "click");
        const id = btn.dataset.id ?? "";
        const sub = btn.dataset.sub ?? "";
        const api = this.api;
        switch (act) {
            case "buy":
                await api.buyGood(id, Number(btn.dataset.qty ?? 1));
                break;
            case "shelf":
                api.toggleShelf(id);
                break;
            case "price-tier":
                api.setPriceTier(Number(id));
                break;
            case "toggle-open":
                api.toggleStallOpen();
                break;
            case "biz-type":
                api.setBusinessType(id);
                break;
            case "buy-slot":
                await api.buyStallSlot(Number(id));
                break;
            case "upgrade-stall":
                await api.upgradeStall();
                break;
            case "buy-decor":
                await api.buyDecor(id);
                break;
            case "unlock-district":
                await api.unlockDistrict(id);
                break;
            case "switch-district":
                api.switchDistrict(id);
                this.closePanel();
                return;
            case "buy-fashion":
                await api.buyFashion(id);
                break;
            case "equip":
                api.equipFashion(id);
                break;
            case "claim-quest":
                await api.claimQuest(id);
                break;
            case "title-select":
                await api.selectTitle(id);
                break;
            case "title-claim":
                await api.claimTitleReward(id);
                break;
            case "potential-alloc":
                await api.allocPotential(id);
                break;
            case "title-preview":
                api.previewTitle(id);
                this.closePanel();
                return;
            case "aura-self":
                this.store.s.auraOn = this.store.s.auraOn === false;
                this.store.save();
                api.auraSettingsChanged();
                break;
            case "aura-others":
                this.store.s.auraOthers = Number(id);
                this.store.save();
                api.auraSettingsChanged();
                break;
            case "vfx-self":
                this.store.s.vfxOn = this.store.s.vfxOn === false;
                this.store.save();
                api.vfxSettingsChanged();
                break;
            case "vfx-level":
                this.store.s.vfxLevel = Number(id);
                this.store.save();
                api.vfxSettingsChanged();
                break;
            case "vfx-others":
                this.store.s.vfxOthers = Number(id);
                this.store.save();
                api.vfxSettingsChanged();
                break;
            case "claim-ach":
                await api.claimAchievement(id);
                break;
            case "neighbor":
                await api.neighborAction(id, sub);
                break;
            case "battle-npc":
                await api.battleNpc(id);
                break;
            case "open-neighbors":
                this.openPanel("neighbors");
                return;
            case "open-buidoi":
                this.openPanel("buidoi");
                return;
            case "photo":
                this.closePanel();
                api.photoMode();
                return;
            case "lang":
                i18n.setLang(id);
                api.settingsChanged();
                break;
            case "sound":
                this.store.s.soundOn = !this.store.s.soundOn;
                this.store.save();
                api.settingsChanged();
                // Đồng bộ tắt/bật tiếng với BGM+SE phố chính (panel 🔊 cùng trạng thái).
                try {
                    audioBridge()?.toggleMute(!this.store.s.soundOn);
                }
                catch { /* bỏ qua */ }
                if (this.store.s.soundOn)
                    uiSfx("unlock");
                break;
            case "music": {
                const bridge = audioBridge();
                if (bridge) { // nhạc phố chính riêng (audio-pro), không bật nhạc procedural cũ chồng lên
                    const muted = bridge.toggleMute();
                    if (!muted)
                        uiSfx("unlock");
                }
                else {
                    api.settingsChanged();
                    document.dispatchEvent(new CustomEvent("hangrong-music"));
                }
                break;
            }
            case "dark":
                document.body.classList.toggle("dark");
                break;
            case "font-inc":
            case "font-dec": {
                const cur = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fs")) || 14;
                const next = Math.max(12, Math.min(19, cur + (act === "font-inc" ? 1 : -1)));
                document.documentElement.style.setProperty("--fs", `${next}px`);
                break;
            }
            case "fullscreen":
                if (document.fullscreenElement)
                    void document.exitFullscreen();
                else
                    void document.documentElement.requestFullscreen().catch(() => this.toast("Trình duyệt không cho toàn màn hình."));
                break;
            case "reset":
                this.modal("Chơi lại từ đầu?", "Toàn bộ tiến trình local (tiền, kho, cấp…) sẽ bị xóa. Tài khoản online trên server vẫn giữ nguyên.", [{ label: "Hủy" }, { label: "Xóa & chơi lại", primary: true, fn: () => api.resetGame() }]);
                return;
            // --- Xã hội online ---
            case "friend-search": {
                const res = await api.social("search", { q: this.val("friend-search") });
                const el = document.getElementById("friend-search-result");
                if (el) {
                    const players = res?.players ?? [];
                    el.innerHTML = players.length ? players.map((p) => `<div class="row" style="padding:5px 2px"><span>${p.online ? "🟢" : "⚪"}</span>
             <div class="grow"><b>${esc(p.name)}</b> <span class="muted">Lv${p.level} ${p.online ? `· ${esc(p.area || "")}` : "· offline"}</span></div>
             <button class="btn small" data-act="friend-request" data-id="${esc(p.name)}">Kết bạn</button></div>`).join("")
                        : "<p class='muted' style='margin-top:6px'>Không tìm thấy ai.</p>";
                }
                return;
            }
            case "friend-request":
                await this.socialToast("friendRequest", { target: id }, `Đã gửi lời mời tới ${id}`);
                break;
            case "friend-respond":
                await this.socialToast("friendRespond", { target: id, accept: sub === "1" }, sub === "1" ? `Đã kết bạn với ${id}!` : "Đã từ chối.");
                break;
            case "friend-remove":
                await this.socialToast("friendRemove", { target: id }, `Đã hủy kết bạn với ${id}.`);
                break;
            case "block-player":
                await this.socialToast("block", { target: id }, `Đã chặn ${id}.`);
                break;
            case "report-player":
                await this.socialToast("report", { target: id, reason: "Hành vi không phù hợp" }, `Đã báo cáo ${id}. Cảm ơn bạn!`);
                break;
            case "dm":
                this.chatChannel = "dm";
                this.chatTarget = id;
                this.closePanel();
                document.dispatchEvent(new CustomEvent("hangrong-chat-channel"));
                this.toast(`Đang nhắn riêng với ${id} — gõ ở khung chat.`);
                return;
            case "gift-player": {
                const items = GOODS.filter((g) => this.store.stock(g.id) > 0);
                if (!items.length) {
                    this.toast("Kho trống, không có gì để tặng!");
                    return;
                }
                this.modal(`Tặng quà cho ${id}`, items.map((g) => `<button class="chip" data-gift-item="${g.id}" style="margin:3px">${g.emoji} ${g.name} (${this.store.stock(g.id)})</button>`).join(""), [{ label: "Hủy" }]);
                document.querySelectorAll("[data-gift-item]").forEach((el) => {
                    el.addEventListener("click", () => {
                        this.closeModal();
                        void api.giftItemTo(id, el.dataset.giftItem);
                    });
                });
                return;
            }
            case "rate-player":
                this.modal(`Đánh giá gian hàng của ${id}`, [1, 2, 3, 4, 5].map((n) => `<button class="chip" data-rate="${n}" style="margin:3px;font-size:18px">${"⭐".repeat(n)}</button>`).join(""), [{ label: "Hủy" }]);
                document.querySelectorAll("[data-rate]").forEach((el) => {
                    el.addEventListener("click", () => {
                        this.closeModal();
                        void this.socialToast("rate", { target: id, stars: Number(el.dataset.rate), comment: "Gian hàng đẹp!" }, `Đã đánh giá ${id}.`);
                    });
                });
                return;
            case "tease-player":
                await this.socialToast("tease", { target: id }, `Đã trêu ${id} một câu! 😜`);
                break;
            case "guild-create": {
                const name = this.val("guild-name");
                const color = this.val("guild-color") || "#e8572a";
                if (!name) {
                    this.toast("Đặt tên hội đã nhé!");
                    return;
                }
                await this.socialToast("guildCreate", { name, color }, `Đã lập hội ${name}! 🏮`);
                break;
            }
            case "guild-join":
                await this.socialToast("guildJoin", { name: id }, `Đã gia nhập hội ${id}!`);
                break;
            case "guild-leave":
                await this.socialToast("guildLeave", {}, "Đã rời hội.");
                break;
            case "guild-donate":
                await this.socialToast("guildDonate", { amount: Number(id) }, "Đã đóng quỹ hội. Cảm ơn!");
                break;
            case "guild-promote":
                await this.socialToast("guildPromote", { target: id }, `Đã thăng ${id} làm phó hội.`);
                break;
            case "guild-chat-focus":
                this.chatChannel = "guild";
                this.closePanel();
                document.dispatchEvent(new CustomEvent("hangrong-chat-channel"));
                this.toast("Đang chat kênh Hội.");
                return;
            case "couple-propose": {
                const target = this.val("couple-target");
                if (!target) {
                    this.toast("Nhập tên người ấy đã!");
                    return;
                }
                await this.socialToast("couplePropose", { target }, `Đã gửi lời tỏ tình tới ${target} 💌`);
                break;
            }
            case "couple-npc":
                await api.coupleNpc(id);
                break;
            case "couple-gift": {
                const items = GOODS.filter((g) => this.store.stock(g.id) > 0);
                if (!items.length) {
                    this.toast("Kho trống!");
                    return;
                }
                await this.socialToast("coupleGift", { itemId: items[0].id }, `Đã tặng ${items[0].name} cho người ấy 💕`);
                break;
            }
            case "couple-wedding":
                document.dispatchEvent(new CustomEvent("hangrong-wedding"));
                this.closePanel();
                return;
            case "couple-break":
                await this.socialToast("coupleBreak", {}, "Đã chia tay. Phố vẫn đông người mà…");
                break;
            case "mail-send": {
                const to = this.val("mail-to");
                if (!to) {
                    this.toast("Nhập người nhận đã!");
                    return;
                }
                await this.socialToast("mailSend", {
                    target: to, subject: this.val("mail-subject"), body: this.val("mail-body"),
                    itemId: this.val("mail-item"), qty: 1, cash: Number(this.val("mail-cash") || 0),
                }, `Đã gửi thư cho ${to} ✉️`);
                break;
            }
            case "mail-claim":
                await this.socialToast("mailClaim", { id }, "Đã nhận quà trong thư! 🎁");
                break;
            case "mail-delete":
                await this.socialToast("mailDelete", { id }, "Đã xóa thư.");
                break;
            case "pm-sell": {
                const itemId = this.val("pm-item");
                const qty = Number(this.val("pm-qty") || 1);
                const price = Number(this.val("pm-price") || 0);
                if (!itemId || price < 1000) {
                    this.toast("Chọn món và đặt giá từ 1.000đ.");
                    return;
                }
                await this.socialToast("marketSell", { itemId, qty, price }, "Đã rao bán! Server đang giữ hàng ký gửi.");
                break;
            }
            case "pm-buy":
                await this.socialToast("marketBuy", { listingId: id, txId: `pm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` }, "Mua thành công! 🎉");
                break;
            case "pm-cancel":
                await this.socialToast("marketCancel", { listingId: id }, "Đã hủy rao, hàng hoàn về kho.");
                break;
            case "pvp-rps": {
                const target = this.val("pvp-target");
                if (!target) {
                    this.toast("Nhập tên đối thủ đã!");
                    return;
                }
                const res = await api.social("rpsPlay", { target, choice: Number(id), bet: Number(this.val("pvp-bet") || 0) });
                this.toast(res?.ok === false ? `Không thách đấu được: ${String(res.reason ?? "")}` : `Đã ra chiêu! Chờ ${target} ra chiêu…`);
                break;
            }
            case "pvp-battle": {
                const target = this.val("pvp-battle-target");
                if (!target) {
                    this.toast("Nhập tên đối thủ đã!");
                    return;
                }
                const st = this.store;
                const res = await api.social("battleReady", {
                    target,
                    stats: { damage: st.damage, defense: st.defense, health: st.healthMax, beauty: st.beauty, intelligence: st.intelligence },
                });
                this.toast(res?.ok === false ? `Không đấu được: ${String(res.reason ?? "")}` : `Đã sẵn sàng! Chờ ${target} vào trận…`);
                break;
            }
            case "feed-post": {
                const text = this.val("feed-text");
                if (!text)
                    return;
                await this.socialToast("feedPost", { text }, "Đã đăng lên dòng hoạt động 📰");
                break;
            }
            default: return;
        }
        if (this.panelName === "social")
            await this.refreshSocial();
        else
            this.renderPanel();
    }
    async socialToast(action, payload, okMsg) {
        const res = await this.api.social(action, payload);
        if (!res) {
            this.toast("Cần online để làm việc này.");
            return;
        }
        if (res.ok === false)
            this.toast(`Không được: ${String(res.reason ?? "lỗi")}`);
        else
            this.toast(okMsg);
    }
}
function tierName(tier) {
    return STALL_TIERS[tier]?.name ?? "";
}
