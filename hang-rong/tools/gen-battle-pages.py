#!/usr/bin/env python3
"""
gen-battle-pages.py — Sinh mapgame/boss-battle.html + mapgame/pvp-battle.html
từ mapgame/battle.html (sân Galacean toàn màn hình, nhân vật GLB + fallback
chibi, arena online, offline PvE, combo HUD, joystick/nút cảm ứng).

Vì sao sinh file thay vì tách module dùng chung: battle.html đang chạy ổn
(probe-arena) — không đụng vào nó. Hai trang mới là bản copy + panel/logic
riêng từng trang (boss: chọn boss 1→200, đánh một mình pha/vùng đỏ/đàn em,
phòng boss online mode "boss"; pvp: sảnh thách đấu 1v1 + phòng
duel/ffa/team/survival). Khi battle.html đổi, chạy lại script này; mọi neo
thay thế đều assert — neo mất thì script dừng rõ ràng thay vì sinh file hỏng.

Chạy: python3 tools/gen-battle-pages.py
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "mapgame" / "battle.html"


def rep(s, old, new, count=1, label=""):
    if old not in s:
        sys.exit(f"NEO KHÔNG THẤY ({label or old[:70]!r}) — battle.html đã đổi, sửa generator trước.")
    return s.replace(old, new, count)


CSS_COMMON = r"""
  /* --- Trang battle riêng (boss-battle / pvp-battle) --- */
  .page-links { display: flex; gap: 6px; flex-wrap: wrap; margin: 7px 0; }
  .page-links a { text-decoration: none; }
  #panel .page-note { background: #fff3bf; border: 1.5px solid #f0dcc0;
    border-radius: 11px; padding: 7px 9px; margin: 6px 0; }
"""

CSS_BOSS = r"""
  #panel { width: min(308px, calc(100vw - 16px)); }
  #boss-list { max-height: 196px; overflow-y: auto; margin: 6px 0; padding-right: 2px; }
  .boss-pick { display: flex; width: 100%; align-items: center; gap: 7px; text-align: left;
    background: #fff; border: 2px solid #f0dcc0; border-radius: 12px; padding: 7px 9px;
    font-weight: 800; font-size: 12.5px; margin: 4px 0; color: var(--ink); }
  .boss-pick .grow { flex: 1; min-width: 0; }
  .boss-pick.sel { border-color: #e8572a; background: #ffe8cc; }
  .boss-pick:disabled { opacity: .5; }
  #boss-info { background: #fff; border: 2px solid #ffb300; border-radius: 12px;
    padding: 8px 10px; margin: 6px 0; font-size: 13px; line-height: 1.5; }
  #btn-boss-offline, #btn-boss-online { flex: 1; padding: 11px 8px; font-size: 13.5px; }
"""

CSS_PVP = r"""
  #panel { width: min(296px, calc(100vw - 16px)); }
  #btn-pvp-quick, #btn-pvp-duel { flex: 1; padding: 11px 8px; font-size: 13.5px; }
"""

# Panel dùng chung khung id với battle.html (wireArenaPanel/renderNpcList/
# renderOnlineList/refreshRoomList đọc các id này) — chỉ đổi thứ tự + mục riêng.
ARENA_CONTROLS_BOSS = r"""
    <h3>🌐 Phòng boss online (nhiều người cùng đánh, chia thưởng server)</h3>
    <div id="arena-info" class="mg-muted">Chưa vào phòng. Tạo phòng boss ở trên,
      vào nhanh, hoặc nhập mã/link mời ?room=MÃ bạn bè gửi.</div>
    <div class="arena-row">
      <select id="arena-mode">
        <option value="boss">👑 Đánh boss theo cấp đã chọn</option>
        <option value="pve">🌊 PvE sóng NPC + boss chợ</option>
      </select>
      <select id="arena-wave">
        <option value="1">PvE từ sóng 1</option>
        <option value="2">PvE từ sóng 2</option>
        <option value="3">PvE từ sóng 3 (boss)</option>
      </select>
      <select id="arena-team" style="display:none">
        <option value="-1">Đội: tự cân bằng</option>
      </select>
    </div>
    <div class="arena-row">
      <button class="mg-btn small primary" id="btn-arena-quick">⚡ Vào nhanh phòng boss</button>
      <button class="mg-btn small" id="btn-arena-create">➕ Tạo phòng công khai</button>
    </div>
    <div class="arena-row">
      <input id="arena-password" maxlength="32" placeholder="Mật khẩu phòng riêng…" />
      <button class="mg-btn small ghost" id="btn-arena-private">🔒 Tạo phòng riêng</button>
    </div>
    <div class="arena-row">
      <input id="arena-code" maxlength="6" placeholder="Mã phòng (6 ký tự)" style="text-transform:uppercase" />
      <button class="mg-btn small" id="btn-arena-join">🚪 Vào bằng mã</button>
    </div>
    <div class="arena-row">
      <button class="mg-btn small ghost" id="btn-arena-invite">🔗 Copy link mời</button>
      <button class="mg-btn small ghost" id="btn-arena-leave">🏳️ Rời phòng</button>
      <button class="mg-btn small ghost" id="btn-night">🌙 Đèn chợ đêm</button>
      <button class="mg-btn small ghost" id="btn-sound">🔊 Âm thanh: BẬT</button>
    </div>
    <h3>🌐 Phòng công khai đang mở</h3>
    <div id="room-list" class="mg-muted">Đang tải danh sách phòng…</div>
"""

ARENA_CONTROLS_PVP = r"""
    <h3>🏟️ Phòng PvP (server validate, bảng điểm/kill feed)</h3>
    <div id="arena-info" class="mg-muted">Chưa vào phòng. Vào nhanh, tạo phòng,
      hoặc nhập mã/link mời ?room=MÃ bạn bè gửi.</div>
    <div class="arena-row">
      <select id="arena-mode">
        <option value="duel">🥊 1v1 tỉ thí trong phòng</option>
        <option value="ffa">⚔️ FFA đấu trường tự do (đủ 3 KO thắng)</option>
        <option value="team2">🔴🔵 Đội 2v2 (đội đủ 5 KO)</option>
        <option value="team3">🔴🔵 Đội 3v3 (đội đủ 5 KO)</option>
        <option value="survival">⭕ Sinh tồn vòng bo thu hẹp</option>
      </select>
    </div>
    <div class="arena-row">
      <select id="arena-team">
        <option value="-1">Đội: tự cân bằng</option>
        <option value="0">🔴 Đội Đỏ</option>
        <option value="1">🔵 Đội Xanh</option>
      </select>
      <select id="arena-wave" style="display:none">
        <option value="1">PvE từ sóng 1</option>
      </select>
    </div>
    <div class="arena-row">
      <button class="mg-btn small primary" id="btn-pvp-quick">⚡ Vào nhanh</button>
      <button class="mg-btn small primary" id="btn-pvp-duel">🥊 Tạo phòng 1v1</button>
    </div>
    <div class="arena-row">
      <button class="mg-btn small" id="btn-arena-quick">⚡ Vào nhanh (chế độ đã chọn)</button>
      <button class="mg-btn small" id="btn-arena-create">➕ Tạo phòng công khai</button>
    </div>
    <div class="arena-row">
      <input id="arena-password" maxlength="32" placeholder="Mật khẩu phòng riêng…" />
      <button class="mg-btn small ghost" id="btn-arena-private">🔒 Tạo phòng riêng</button>
    </div>
    <div class="arena-row">
      <input id="arena-code" maxlength="6" placeholder="Mã phòng (6 ký tự)" style="text-transform:uppercase" />
      <button class="mg-btn small" id="btn-arena-join">🚪 Vào bằng mã</button>
    </div>
    <div class="arena-row">
      <button class="mg-btn small ghost" id="btn-arena-invite">🔗 Copy link mời</button>
      <button class="mg-btn small ghost" id="btn-arena-leave">🏳️ Rời phòng</button>
      <button class="mg-btn small ghost" id="btn-night">🌙 Đèn chợ đêm</button>
      <button class="mg-btn small ghost" id="btn-sound">🔊 Âm thanh: BẬT</button>
    </div>
    <h3>🌐 Phòng công khai đang mở</h3>
    <div id="room-list" class="mg-muted">Đang tải danh sách phòng…</div>
"""

CHAT_EMOTE = r"""
    <h3>😏 Emote khiêu khích + chat trận</h3>
    <div class="arena-row" id="emote-row">
      <button class="emote-btn" data-emote="wave">👋</button>
      <button class="emote-btn" data-emote="taunt">😏</button>
      <button class="emote-btn" data-emote="laugh">😂</button>
      <button class="emote-btn" data-emote="heart">❤️</button>
      <button class="emote-btn" data-emote="fire">🔥</button>
      <button class="emote-btn" data-emote="clap">👏</button>
    </div>
    <div id="arena-chat-log">Chat trận hiện ở đây khi vào phòng.</div>
    <div class="arena-row">
      <input id="arena-chat-input" maxlength="200" placeholder="Chat trong trận…" />
      <button class="mg-btn small primary" id="btn-arena-chat">Gửi</button>
    </div>
"""

COMBO_PVE = r"""
    <h3>🥋 Phòng tập combo</h3>
    <div id="combo-list" class="mg-muted"></div>
    <div class="arena-row">
      <button class="mg-btn small primary" id="btn-combo-training">🎯 Tập combo lên bao cát</button>
    </div>
    <h3>🌊 PvE sóng NPC (offline vẫn chơi được)</h3>
    <div class="arena-row">
      <button class="mg-btn small primary" id="btn-pve-offline">🌊 Đánh sóng NPC + boss (local)</button>
    </div>
"""

PANEL_BOSS = r"""<div id="panel">
    <h3>👑 Sân Boss 3D — chọn boss cấp 1→200</h3>
    <p class="mg-muted">Boss chính mỗi 10 cấp + boss phụ giữa mốc, mở khóa theo
      cấp nhân vật. Boss to rõ trong sân, tên + cấp + máu trên đầu; pha máu
      66%/33% (pha 2 triệu hồi đàn em), vùng đỏ báo chiêu diện rộng — chạy ra
      ngoài hoặc né.</p>
    <div id="boss-info" class="mg-muted">Đang tải danh sách boss…</div>
    <div id="boss-list"></div>
    <div class="arena-row">
      <button class="mg-btn primary" id="btn-boss-offline">⚔️ Đánh boss một mình</button>
      <button class="mg-btn" id="btn-boss-online">🌐 Tạo phòng boss online</button>
    </div>
    <p class="mg-muted">Một mình: thắng nhận thưởng + EXP đúng boss đã chọn,
      lưu số lần hạ + kỷ lục nhanh nhất (offline vẫn chơi được). Online: nhiều
      người cùng sân thấy nhau, server chia thưởng theo đóng góp.</p>
    <div class="page-links">
      <a class="mg-btn small ghost" id="link-boss-list" href="boss.html">👑 Danh sách boss</a>
      <a class="mg-btn small ghost" id="link-battle" href="battle.html">🥊 Sân đường phố</a>
      <a class="mg-btn small ghost" id="link-pvp-battle" href="pvp-battle.html">🥊 Sân PvP 3D</a>
      <a class="mg-btn small ghost" id="link-home" href="home.html">🏮 Về sảnh</a>
    </div>
""" + ARENA_CONTROLS_BOSS + CHAT_EMOTE + COMBO_PVE + r"""
    <h3>🏘️ Luyện tập NPC hàng xóm</h3>
    <div id="npc-list"></div>
    <h3>🌐 Người chơi online (thách đấu 1v1)</h3>
    <div id="online-list" class="mg-muted">Đang nối server…</div>
    <p class="mg-muted" style="margin-top:8px">Thách đấu: bấm tên người chơi.
      Đối thủ bấm <b>Chấp nhận</b> là vào trận ngay trong sân này.</p>
  </div>
"""

PANEL_PVP = r"""<div id="panel">
    <h3>🥊 Sân PvP 3D — sảnh thách đấu</h3>
    <p class="mg-muted">Thách người online đánh 1v1 ngay trong sân 3D này, hoặc
      vào phòng duel/FFA/đội/sinh tồn. Server giữ HP, tầm đánh, hồi chiêu,
      bảng điểm, kill feed và thưởng.</p>
    <div class="page-note mg-muted" id="pvp-offline-note">🌐 PvP cần online
      (server Go chung cổng 8084). Khi offline vẫn đấu NPC luyện tập +
      tập combo được ở dưới — nút phòng/thách đấu sẽ báo rõ, không nút giả.</div>
    <h3>👥 Người online — bấm để thách đấu 1v1</h3>
    <div id="online-list" class="mg-muted">Đang nối server…</div>
    <div class="page-links">
      <a class="mg-btn small ghost" id="link-pvp-pro" href="pvp.html">🏆 Sảnh PvP Pro / Rank / Hồ sơ</a>
      <a class="mg-btn small ghost" id="link-battle" href="battle.html">🥊 Sân đường phố</a>
      <a class="mg-btn small ghost" id="link-boss-battle" href="boss-battle.html">👑 Sân Boss 3D</a>
      <a class="mg-btn small ghost" id="link-home" href="home.html">🏮 Về sảnh</a>
    </div>
""" + ARENA_CONTROLS_PVP + CHAT_EMOTE + r"""
    <h3>🏘️ Đấu NPC luyện tập (offline được)</h3>
    <div id="npc-list"></div>
""" + COMBO_PVE + r"""
    <p class="mg-muted" style="margin-top:8px">Thách đấu 1v1: thắng +30.000đ,
      +3 danh tiếng (server cộng). Phòng duel/FFA/đội/sinh tồn: thưởng theo
      kết quả trận, MVP hiện ở bảng điểm.</p>
  </div>
"""

# ---------------------------------------------------------------------------
# JS riêng từng trang, chèn cuối module (sau window.__mapgame). Các hàm
# function-declaration được hoist nên code battle gốc gọi được pageStats()/
# bossNpcLabel(); biến let chỉ dùng sau khi module chạy xong (tương tác/boot).
# ---------------------------------------------------------------------------
JS_BOSS = r"""
// ================= SÂN BOSS 3D (boss-battle.html) =================
// Chung save/account/session/server 8084 với battle.html; area online vẫn
// "battle" để thấy/thách được người ở battle.html + pvp-battle.html.
function pageStats() {
  const s = myStats();
  const row = levelRow(store.s.level);
  return { damage: Math.max(s.damage, Math.round(row.atk * 0.55)),
    defense: s.defense, health: Math.max(s.health, Math.round(row.hp * 0.8)),
    beauty: s.beauty, intelligence: s.intelligence };
}
let selectedBoss = BOSSES[0];
const num = (n) => Math.round(n).toLocaleString("vi-VN");
let bossPreview = null;
let bossListSig = "";
let bossAutoOnlineTried = false;

function bossDefOf(level) {
  return BOSSES.find((b) => b.level === Number(level)) ?? bossByLevel(Number(level)) ?? BOSSES[0];
}
function bossAppearance(def) {
  const female = /^(Chị|Bà|Nữ)/.test(def.name);
  return { gender: female ? "nu" : "nam", face: 1, hairStyle: female ? 0 : 2,
    hairColor: [0.1, 0.1, 0.1], skin: [0.95, 0.75, 0.58],
    shirt: def.main ? [0.32, 0.16, 0.45] : [0.85, 0.35, 0.25],
    pants: [0.22, 0.2, 0.3] };
}
function bossLabelHtml(def, hp, maxHp, phase) {
  const pct = clamp((hp / Math.max(1, maxHp)) * 100, 0, 100);
  return `👑 ${esc(def.name)} Lv${def.level} · Pha ${phase}` +
    `<div class="hpbar"><i style="width:${pct}%;${pct <= 30 ? "background:#e03131" : ""}"></i></div>`;
}
function bossNpcLabel(n) {
  if (n.boss && offlinePve?.bossDef) {
    return bossLabelHtml(offlinePve.bossDef, Math.max(0, n.hp), n.maxHp, offlinePve.bossPhase);
  }
  return arenaLabelHtml(n.name, Math.max(0, n.hp), n.maxHp, -1);
}
function selectBoss(level, announce = false) {
  selectedBoss = bossDefOf(level);
  if (bossPreview && bossPreview.bossId !== selectedBoss.id) removeBossPreview();
  renderBossPanel(true);
  if (announce) {
    toast(store.s.level < selectedBoss.level
      ? `🔒 ${selectedBoss.emoji} ${selectedBoss.name} cần cấp ${selectedBoss.level} (bạn Lv${store.s.level}).`
      : `👑 Đã chọn ${selectedBoss.emoji} ${selectedBoss.name} Lv${selectedBoss.level} — HP ${num(selectedBoss.hp)}.`);
  }
  return { ...selectedBoss };
}
function renderBossPanel(force = false) {
  const sig = `${selectedBoss.id}|${store.s.level}|${store.s.bossKills?.[selectedBoss.id] ?? 0}`;
  if (!force && sig === bossListSig) return;
  bossListSig = sig;
  const def = selectedBoss;
  const locked = store.s.level < def.level;
  const kills = store.s.bossKills?.[def.id] ?? 0;
  const best = store.s.bossBestMs?.[def.id];
  const info = $("boss-info");
  if (info) {
    info.innerHTML = `<b style="font-size:15px">${def.emoji} ${esc(def.name)}</b> ` +
      `<span class="mg-muted">${def.main ? "👑 Boss chính" : "Boss phụ"} · Lv${def.level}` +
      `${locked ? ` · 🔒 cần Lv${def.level}` : ""}</span><br>` +
      `HP <b>${num(def.hp)}</b> · ATK <b>${def.dmg}</b> · DEF <b>${def.def}</b><br>` +
      `Thưởng <b>${fmt(def.reward)}</b> + <b>${def.xp} EXP</b>` +
      `${kills ? ` · đã hạ ${kills} lần` : ""}${best ? ` · kỷ lục ${(best / 1000).toFixed(1)}s` : ""}` +
      `<br><span class="mg-muted">Bạn Lv${store.s.level} · HP ${pageStats().health} · ATK ${pageStats().damage}</span>`;
  }
  const list = $("boss-list");
  if (list) {
    list.innerHTML = BOSSES.map((b) => {
      const bLocked = store.s.level < b.level;
      return `<button class="boss-pick ${b.id === def.id ? "sel" : ""}" data-boss-level="${b.level}" ${bLocked ? "disabled" : ""}>` +
        `<span>${b.emoji}</span><span class="grow"><b>${esc(b.name)}</b> Lv${b.level}` +
        `${b.main ? " 👑" : ""}<br><span class="mg-muted">HP ${num(b.hp)} · ATK ${b.dmg} · DEF ${b.def} · thưởng ${fmt(b.reward)}đ + ${b.xp} EXP</span></span>` +
        `<span>${bLocked ? `🔒 Lv${b.level}` : b.id === def.id ? "✅" : "›"}</span></button>`;
    }).join("");
    for (const btn of list.querySelectorAll("[data-boss-level]")) {
      btn.onclick = () => selectBoss(Number(btn.dataset.bossLevel), true);
    }
    list.querySelector(".boss-pick.sel")?.scrollIntoView({ block: "nearest" });
  }
  const off = $("btn-boss-offline"), on = $("btn-boss-online");
  if (off) { off.disabled = locked; off.textContent = locked ? `🔒 Cần Lv${def.level}` : "⚔️ Đánh boss một mình"; }
  if (on) { on.disabled = locked; on.textContent = locked ? `🔒 Cần Lv${def.level}` : "🌐 Tạo phòng boss online"; }
}
function removeBossPreview() {
  if (!bossPreview) return;
  bossPreview.parts.root.destroy();
  bossPreview.label?.remove();
  npcActors.delete("boss-preview");
  bossPreview = null;
}
function spawnBossPreview() {
  if (!me || arena || offlinePve || bossPreview || mode !== "idle") return;
  const def = selectedBoss;
  const scene = engine.sceneManager.activeScene;
  const parts = buildChibi(engine, scene.createRootEntity("BossPreviewRoot"),
    bossAppearance(def), def.main ? 1.9 : 1.65);
  const actor = mkActor(parts, { x: me.pos.x - 2.9, z: 0.4 }, def.name);
  actor.boss = true;
  actor.bossId = def.id;
  actor.labelY = 3.05;
  actor.target = { ...actor.pos };
  actor.label = makeLabel(bossLabelHtml(def, def.hp, def.hp, 1));
  actor.aura = buildAura(engine, actor.parts.root, titleTier(titleForLevel(def.level).level), 1);
  actor.parts.root.transform.setPosition(actor.pos.x, 0, actor.pos.z);
  actor.yaw = Math.PI / 2;
  actor.parts.root.transform.setRotation(0, 90, 0);
  npcActors.set("boss-preview", actor);
  bossPreview = actor;
}
function spawnBossNpc(name, x, z, hp, dmg, def, boss) {
  const scene = engine.sceneManager.activeScene;
  const id = `boss-npc-${offlinePve.npcs.length}-${Math.round(time * 1000)}`;
  const parts = buildChibi(engine, scene.createRootEntity("BossNpcRoot"),
    boss ? bossAppearance(selectedBoss)
      : { gender: "nam", face: 1, hairStyle: 2, hairColor: [0.1, 0.1, 0.1],
          skin: [0.95, 0.75, 0.58], shirt: [0.85, 0.35, 0.25], pants: [0.25, 0.25, 0.3] },
    boss ? (selectedBoss.main ? 1.9 : 1.65) : 1.08);
  const actor = mkActor(parts, { x, z }, name);
  actor.boss = boss;
  actor.labelY = boss ? 3.05 : 1.95;
  actor.label = makeLabel(boss
    ? bossLabelHtml(selectedBoss, hp, hp, offlinePve.bossPhase)
    : arenaLabelHtml(name, hp, hp, -1));
  if (boss) actor.aura = buildAura(engine, actor.parts.root,
    titleTier(titleForLevel(selectedBoss.level).level), 1);
  actor.parts.root.transform.setPosition(x, 0, z);
  actor.yaw = -Math.PI / 2;
  actor.parts.root.transform.setRotation(0, -90, 0);
  npcActors.set(id, actor);
  const npc = { id, name, x, z, hp, maxHp: hp, dmg, def, boss, dead: false,
    lastAtk: 0, slamAt: time + 5, actor, speedMul: 1 };
  actor.npcRef = npc;
  offlinePve.npcs.push(npc);
  return npc;
}
function startBossOffline(level = selectedBoss.level) {
  const def = bossDefOf(level);
  selectedBoss = def;
  renderBossPanel(true);
  if (!me) { toast("Sân 3D đang tải — chờ một chút rồi đánh."); return false; }
  if (store.s.level < def.level) {
    toast(`🔒 Cần cấp ${def.level} để đánh ${def.name} (bạn Lv${store.s.level}).`);
    return false;
  }
  if (mode === "pvp" || mode === "pvp-wait") { toast("Đang đấu PvP — rời trận trước đã."); return false; }
  if (arena) { toast("Đang trong phòng online — rời phòng trước khi đánh một mình."); return false; }
  removeBossPreview();
  stopOfflinePve(false);
  if (foe?.kind === "npc") { foe.actor.parts.root.destroy(); foe.actor.label?.remove(); foe = null; }
  const st = pageStats();
  resetFighter(me, st.health);
  me.dead = false;
  me.pos = { x: clamp(me.pos.x, -6, 6), z: 0.4 };
  me.parts.root.transform.setPosition(me.pos.x, 0, me.pos.z);
  moveTarget = null;
  comboTracker = new ComboTracker();
  renderComboHud(0, 0, 0, {});
  offlinePve = {
    wave: 1, npcs: [], state: "fighting", betweenAt: 0, startWave: 1, ko: 0, score: 0,
    speedUntil: 0, weaponUntil: 0, shield: 0,
    barrels: BARREL_SPOTS.map(([x, z], i) => ({ id: `barrel-${i}`, x, z, hp: 30, active: true, respawnAt: 0 })),
    items: ITEM_SPOTS.map(([kind, x, z], i) => ({ id: `item-${i}`, kind, x, z, active: true, respawnAt: 0 })),
    bossDef: def, bossStartedAt: performance.now(), bossPhase: 1,
    bossRewarded: false, bossTelegraph: false,
  };
  mode = "pve-offline";
  result = null;
  hideResult();
  $("panel").classList.add("hidden");
  $("arena-board").classList.remove("hidden");
  $("minimap").classList.remove("hidden");
  rebuildColliders();
  spawnBossNpc(`${def.emoji} ${def.name}`, me.pos.x + 3.4, 0.4, def.hp, def.dmg, def.def, true);
  spawnBossNpc("🥊 Đàn em", me.pos.x + 5.0, 2.6, Math.round(def.hp * 0.08), def.dmg * 0.5, def.def * 0.5, false);
  spawnBossNpc("🥊 Đàn em", me.pos.x + 3.0, -1.7, Math.round(def.hp * 0.08), def.dmg * 0.5, def.def * 0.5, false);
  $("foe-name").textContent = `👑 ${def.name} Lv${def.level} · Pha 1`;
  $("foe-hp").style.width = "100%";
  $("foe-hp-text").textContent = `HP ${num(def.hp)}/${num(def.hp)}`;
  toast(`⚔️ ${def.emoji} ${def.name} Lv${def.level} xuất hiện! HP ${num(def.hp)} — combo + né vùng đỏ!`, 6000);
  renderHud();
  return true;
}
async function bossOfflineWin() {
  if (!offlinePve?.bossDef || offlinePve.bossRewarded) return false;
  offlinePve.bossRewarded = true;
  const def = offlinePve.bossDef;
  const elapsed = Math.round(performance.now() - offlinePve.bossStartedAt);
  mode = "finished";
  setAnim(me.parts, "Victory", time, 2.4);
  playSound("ko");
  store.s.bossKills = store.s.bossKills ?? {};
  store.s.bossBestMs = store.s.bossBestMs ?? {};
  store.s.bossKills[def.id] = (store.s.bossKills[def.id] ?? 0) + 1;
  if (!store.s.bossBestMs[def.id] || elapsed < store.s.bossBestMs[def.id]) {
    store.s.bossBestMs[def.id] = elapsed;
  }
  store.save();
  await transact("earn", `Hạ boss ${def.name}`, def.reward);
  const leveled = await gainXp(def.xp, "achievement");
  store.save();
  renderBossPanel(true);
  showResult(true, `🏆 Hạ ${def.emoji} ${esc(def.name)}!`,
    `Boss Lv${def.level} gục sau <b>${(elapsed / 1000).toFixed(1)}s</b> ` +
    `(kỷ lục ${(store.s.bossBestMs[def.id] / 1000).toFixed(1)}s, đã hạ ${store.s.bossKills[def.id]} lần).<br>` +
    `Thưởng <b>${fmt(def.reward)}</b> + <b>${def.xp} EXP</b>${leveled ? ` · Lên cấp ${store.s.level}!` : ""}<br>` +
    `Tiền hiện có: <b>${fmt(store.s.cash)}</b>`);
  renderHud();
  return true;
}
async function startBossOnline(level = selectedBoss.level) {
  const def = bossDefOf(level);
  selectedBoss = def;
  renderBossPanel(true);
  if (store.s.level < def.level) {
    toast(`🔒 Cần cấp ${def.level} để tạo phòng ${def.name} (bạn Lv${store.s.level}).`);
    return null;
  }
  if (!online.connected) {
    toast("🌐 Phòng boss online cần server Go — hiện đang offline. Đánh boss một mình vẫn được.", 6500);
    return null;
  }
  removeBossPreview();
  return arenaCreate({ mode: "boss", bossLevel: def.level, stats: pageStats() });
}
function bossPageTick() {
  renderBossPanel();
  if (arena || offlinePve) bossPreview = null; // actor đã bị sync/stop dọn
  else spawnBossPreview();
  const params = new URLSearchParams(location.search);
  if (params.get("online") === "1" && !bossAutoOnlineTried && me && online.connected && !arena) {
    bossAutoOnlineTried = true;
    void startBossOnline(selectedBoss.level);
  }
  if (!offlinePve?.bossDef || !me) return;
  const boss = offlinePve.npcs.find((n) => n.boss);
  if (!boss) return;
  if (boss.dead) { void bossOfflineWin(); return; }
  const frac = boss.hp / boss.maxHp;
  const phase = frac <= 0.33 ? 3 : frac <= 0.66 ? 2 : 1;
  if (phase > offlinePve.bossPhase) {
    offlinePve.bossPhase = phase;
    boss.speedMul = phase === 2 ? 1.35 : 1.7;
    boss.dmg = offlinePve.bossDef.dmg * (phase === 2 ? 1.15 : 1.35);
    boss.actor.label.innerHTML = bossNpcLabel(boss);
    floater(boss.actor, `🔥 PHA ${phase}!`, "hurt");
    toast(phase === 2
      ? "🔥 Boss vào pha 2 — triệu hồi đàn em, nhanh hơn!"
      : "🔥 Boss vào pha 3 — NỘ gần chết, nhanh và đau hơn!", 5500);
    if (phase === 2) {
      spawnBossNpc("🥊 Đàn em triệu hồi", boss.x - 2.4, 3.2,
        Math.round(boss.maxHp * 0.06), offlinePve.bossDef.dmg * 0.5, offlinePve.bossDef.def * 0.5, false);
      spawnBossNpc("🥊 Đàn em triệu hồi", boss.x + 2.4, -1.8,
        Math.round(boss.maxHp * 0.06), offlinePve.bossDef.dmg * 0.5, offlinePve.bossDef.def * 0.5, false);
    }
  }
  // Vùng đỏ: hiện vòng đỏ 0,9s trước chiêu diện rộng để chạy ra/nén.
  const distBoss = Math.hypot(me.pos.x - boss.x, me.pos.z - boss.z);
  if (zoneRing) {
    if (time >= boss.slamAt - 0.9 && time < boss.slamAt && distBoss <= 4.2 && !me.dead) {
      if (!offlinePve.bossTelegraph) {
        offlinePve.bossTelegraph = true;
        toast("⚠️ Vùng đỏ! Boss sắp đập diện rộng — chạy ra ngoài vòng hoặc né (Shift)!", 2600);
        floater(me, "⚠️ VÙNG ĐỎ!", "hurt");
      }
      zoneRing.isActive = true;
      zoneRing.transform.setPosition(boss.x, 0.08, boss.z);
      zoneRing.transform.setScale(3.2, 1, 3.2);
    } else if (offlinePve.bossTelegraph && time >= boss.slamAt) {
      offlinePve.bossTelegraph = false;
      zoneRing.isActive = false;
      if (distBoss > 3.4) { boss.slamAt = time + 3; floater(me, "💨 Né được chiêu diện rộng!", "note"); }
    }
  }
}
(function initBossPage() {
  const params = new URLSearchParams(location.search);
  const bossParam = Number(params.get("boss"));
  if (bossParam > 0) selectedBoss = bossDefOf(bossParam);
  for (const [id, page] of [["link-boss-list", "boss.html"], ["link-battle", "battle.html"],
      ["link-pvp-battle", "pvp-battle.html"], ["link-home", "home.html"]]) {
    const a = $(id);
    if (a) a.href = pageHref(page);
  }
  $("btn-boss-offline").onclick = () => startBossOffline(selectedBoss.level);
  $("btn-boss-online").onclick = () => void startBossOnline(selectedBoss.level);
  renderBossPanel(true);
  window.setInterval(bossPageTick, 250);
  const baseState = window.__mapgame.state;
  const baseArenaCreate = window.__mapgame.arenaCreate;
  const baseArenaQuick = window.__mapgame.arenaQuick;
  Object.assign(window.__mapgame, {
    page: "boss-battle",
    bosses: () => BOSSES.map((b) => ({ ...b })),
    selectedBoss: () => ({ ...selectedBoss }),
    selectBoss, startBossOffline, startOfflineBoss: startBossOffline,
    startBossOnline, startOnlineBoss: startBossOnline,
    arenaCreate: (opts = {}) => baseArenaCreate(
      { mode: "boss", bossLevel: selectedBoss.level, stats: pageStats(), ...opts }),
    arenaQuick: (modeValue, opts = {}) => baseArenaQuick(modeValue ?? "boss",
      { bossLevel: selectedBoss.level, stats: pageStats(), ...opts }),
    state: () => ({
      ...baseState(), page: "boss-battle", camDist,
      panelOpen: !$("panel").classList.contains("hidden"),
      boss: {
        selected: { ...selectedBoss },
        locked: store.s.level < selectedBoss.level,
        preview: Boolean(bossPreview),
        offline: offlinePve?.bossDef ? {
          level: offlinePve.bossDef.level, name: offlinePve.bossDef.name,
          phase: offlinePve.bossPhase, rewarded: offlinePve.bossRewarded,
          telegraph: offlinePve.bossTelegraph,
          boss: (() => { const b = offlinePve.npcs.find((n) => n.boss);
            return b ? { x: b.x, z: b.z, hp: Math.max(0, b.hp), maxHp: b.maxHp, dead: b.dead } : null; })(),
          minionsAlive: offlinePve.npcs.filter((n) => !n.boss && !n.dead).length,
        } : null,
        arenaBossLevel: arena?.bossLevel ?? null,
        arenaBossPhase: arena?.bossPhase ?? null,
      },
      bossKills: store.s.bossKills ?? {}, bossBestMs: store.s.bossBestMs ?? {},
    }),
  });
})();
"""

JS_PVP = r"""
// ================= SÂN PvP 3D (pvp-battle.html) =================
// Chung save/account/session/server 8084 với battle.html; area online vẫn
// "battle" để thấy/thách được người ở battle.html + boss-battle.html.
function pageStats() { return myStats(); }
function startNpcPractice(id) {
  if (arena) { toast("Đang trong phòng PvP — rời phòng trước khi luyện tập NPC."); return false; }
  if (mode === "pvp" || mode === "pvp-wait") { toast("Đang đấu PvP — rời trận trước đã."); return false; }
  stopOfflinePve(false);
  buildNpcFoe(id || lastNpcId, true);
  $("panel").classList.add("hidden");
  toast("🏘️ Đấu NPC luyện tập — offline vẫn chơi được, không cần server.");
  return true;
}
async function quickPvp(modeValue) {
  const m = modeValue || $("arena-mode").value || "duel";
  if (!online.connected) {
    toast("🌐 PvP cần online (server Go) — hiện đang offline. Đấu NPC luyện tập vẫn được.", 6500);
    return null;
  }
  return arenaQuick(m);
}
async function createPvpRoom(modeValue) {
  const m = modeValue || $("arena-mode").value || "duel";
  if (!online.connected) {
    toast("🌐 PvP cần online (server Go) — hiện đang offline. Đấu NPC luyện tập vẫn được.", 6500);
    return null;
  }
  return arenaCreate({ mode: m });
}
(function initPvpPage() {
  for (const [id, page] of [["link-pvp-pro", "pvp.html"], ["link-battle", "battle.html"],
      ["link-boss-battle", "boss-battle.html"], ["link-home", "home.html"]]) {
    const a = $(id);
    if (a) a.href = pageHref(page);
  }
  $("btn-pvp-quick").onclick = () => void quickPvp();
  $("btn-pvp-duel").onclick = () => void createPvpRoom("duel");
  const baseState = window.__mapgame.state;
  const baseArenaCreate = window.__mapgame.arenaCreate;
  const baseArenaQuick = window.__mapgame.arenaQuick;
  Object.assign(window.__mapgame, {
    page: "pvp-battle",
    startNpcPractice, quickPvp, createPvpRoom,
    arenaCreate: (opts = {}) => baseArenaCreate({ mode: "duel", ...opts }),
    arenaQuick: (modeValue, opts = {}) => baseArenaQuick(modeValue ?? "duel", opts),
    state: () => ({
      ...baseState(), page: "pvp-battle", camDist,
      panelOpen: !$("panel").classList.contains("hidden"),
      pvp: {
        defaultMode: $("arena-mode")?.value ?? "duel",
        online: online.connected,
        opponents: battlePlayers().map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z })),
        arenaMode: arena?.mode ?? null,
        arenaPhase: arena?.phase ?? null,
      },
    }),
  });
})();
"""


def common(s, page, title, desc, panel_label, panel_html, css, foe_empty):
    s = rep(s, "<title>Đánh nhau đường phố — Ông Chủ Chợ Lớn</title>",
            f"<title>{title}</title>\n<meta name=\"description\" content=\"{desc}\" />", label="title")
    s = rep(s, "</style>", CSS_COMMON + css + "</style>", label="css")
    s = rep(s, '<button class="mg-btn small primary" id="btn-panel">👥 Đối thủ</button>',
            f'<button class="mg-btn small primary" id="btn-panel">{panel_label}</button>', label="btn-panel")
    # Thay toàn bộ panel (giữ nguyên mọi id mà script battle gốc cần).
    s2, n = re.subn(r'<div id="panel" class="hidden">.*?\n  </div>\n\n  <div id="challenge-banner"',
                    panel_html + '\n  <div id="challenge-banner"', s, count=1, flags=re.DOTALL)
    if n != 1:
        sys.exit("NEO panel không thấy — battle.html đã đổi.")
    s = s2
    s = rep(s, 'renderNav("battle");', f'renderNav("{page}");', label="renderNav")
    s = rep(s, 'page: "battle",', f'page: "{page}",', label="hook page")
    s = rep(s, """  } else {
    $("foe-name").textContent = "Chưa có đối thủ";
    setBar("foe-hp", "foe-hp-text", null, "Chọn đối thủ ở bảng 👥");
    $("foe-st").style.width = "100%";
  }""",
            """  } else if (offlinePve?.bossDef) {
    const b = offlinePve.npcs.find((n) => n.boss);
    $("foe-name").textContent =
      `👑 ${offlinePve.bossDef.name} Lv${offlinePve.bossDef.level} · Pha ${offlinePve.bossPhase}`;
    if (b) {
      $("foe-hp").style.width = `${clamp((b.hp / b.maxHp) * 100, 0, 100)}%`;
      $("foe-hp-text").textContent = `HP ${Math.ceil(Math.max(0, b.hp))}/${b.maxHp}`;
    }
    $("foe-st").style.width = "100%";
  } else if (arena || offlinePve) {
    // HUD đối thủ do applyArenaState/updateOfflinePve chốt theo địch gần
    // nhất — renderHud chạy mỗi frame không được ghi đè thành "chưa có".
  } else {
    $("foe-name").textContent = "Chưa có đối thủ";
    setBar("foe-hp", "foe-hp-text", null, "FOE_EMPTY");
    $("foe-st").style.width = "100%";
  }""".replace("FOE_EMPTY", foe_empty), label="foe hud")
    # Nhãn trên đầu đúng chiều cao từng actor (boss to scale 1.9 -> labelY 3.05).
    s = rep(s, """  const place = (a) => {
    if (!a?.label) return;
    const p = screenOf(a.pos.x, 1.78, a.pos.z);""",
            """  const place = (a, y = 1.78) => {
    if (!a?.label) return;
    const p = screenOf(a.pos.x, y, a.pos.z);""", label="label y")
    s = rep(s, "for (const a of arenaActors.values()) place(a);",
            "for (const a of arenaActors.values()) place(a, a.labelY ?? 1.78);", label="arena label y")
    s = rep(s, "place(a, a.boss ? 2.5 : 1.95);",
            "place(a, a.labelY ?? (a.boss ? 2.5 : 1.95));", label="npc label y")
    # Vào trận thách đấu thì đóng panel cho thấy rõ hai nhân vật.
    s = rep(s, """  mode = "pvp";
  result = null;
  hideResult();""",
            """  mode = "pvp";
  result = null;
  hideResult();
  $("panel").classList.add("hidden");""", label="pvp hide panel")
    # Chỉ số gửi server theo trang (boss: pageStats nâng theo bảng cấp như boss.html).
    s = rep(s, "stats: opts.stats ?? myStats(),", "stats: opts.stats ?? pageStats(),", label="arena stats")
    return s


def boss_page(src):
    s = common(src, "boss-battle",
               "👑 Sân Boss 3D cấp 1→200 — Ông Chủ Chợ Lớn",
               "Đánh boss chợ cấp 1→200 trong sân 3D Galacean: một mình pha máu/vùng đỏ/đàn em hoặc phòng online nhiều người cùng đánh chia thưởng.",
               "👑 Boss", PANEL_BOSS, CSS_BOSS, "Chọn boss ở bảng 👑")
    s = rep(s, '<div class="vs">🥊 VS</div>', '<div class="vs">👑 BOSS</div>', label="vs")
    s = rep(s, 'import { ComboTracker, COMBO_LIST, comboRankOf, nextMoveHint } from "./combo-engine.js";',
            'import { ComboTracker, COMBO_LIST, comboRankOf, nextMoveHint } from "./combo-engine.js";\n'
            'import { BOSSES, bossByLevel } from "../dist/data/bosses.js";\n'
            'import { levelRow } from "../dist/data/levels.js";', label="boss imports")
    # Sân boss không dựng NPC hàng xóm mặc định — boss xem trước đứng trong sân.
    s = rep(s, "  buildNpcFoe(lastNpcId, false);\n  if (pendingPvpEvents.length) {",
            "  foe = null; // sân boss: boss xem trước (spawnBossPreview) thay NPC mặc định\n"
            "  if (pendingPvpEvents.length) {", label="boot no npc")
    # Bấm đánh khi đang chờ = vào đánh boss đã chọn (không phải NPC).
    s = rep(s, """  if (mode === "idle" || mode === "finished") {
    if (!startNpcFight()) return false;
  }""",
            """  if (mode === "idle" || mode === "finished") {
    if (offlinePve?.bossDef && mode === "finished") { toast("Trận boss đã xong — bấm Đánh lại hoặc mở bảng 👑."); return false; }
    if (!startBossOffline(selectedBoss.level)) return false;
  }""", label="attack idle boss")
    # Phòng boss online: payload mang bossLevel (server mode "boss").
    s = rep(s, """const arenaCreate = (opts = {}) => arenaOp("arenaCreate",
  { mode: opts.mode ?? $("arena-mode").value, private: Boolean(opts.private),
    password: opts.password ?? "" }, opts);""",
            """const arenaCreate = (opts = {}) => arenaOp("arenaCreate",
  { mode: opts.mode ?? $("arena-mode").value, private: Boolean(opts.private),
    password: opts.password ?? "",
    bossLevel: opts.bossLevel ?? selectedBoss.level }, opts);""", label="arenaCreate bossLevel")
    s = rep(s, """const arenaQuick = (modeValue, opts = {}) => arenaOp("arenaQuick",
  { mode: modeValue ?? $("arena-mode").value }, opts);""",
            """const arenaQuick = (modeValue, opts = {}) => arenaOp("arenaQuick",
  { mode: modeValue ?? $("arena-mode").value,
    bossLevel: opts.bossLevel ?? selectedBoss.level }, opts);""", label="arenaQuick bossLevel")
    # Link mời kèm boss đã chọn.
    s = rep(s, 'const link = `${location.origin}${location.pathname}?room=${arena.room}` +',
            'const link = `${location.origin}${location.pathname}?room=${arena.room}` +\n'
            '      (arena.mode === "boss" ? `&boss=${arena.bossLevel ?? selectedBoss.level}` : "") +',
            label="invite boss link")
    # Boss online to rõ + nhãn tên/cấp/pha/máu trên đầu.
    s = rep(s, "const scale = n.boss ? 1.5 : 1.08;", "const scale = n.boss ? 1.9 : 1.08;", label="boss scale")
    s = rep(s, "    actor.boss = n.boss;",
            "    actor.boss = n.boss;\n    actor.labelY = n.boss ? 3.05 : 1.95;", label="boss labelY")
    s = rep(s, """    const key = `${n.name}|${Math.ceil(n.hp)}|${n.dead}`;
    if (actor.labelKey !== key) {
      actor.labelKey = key;
      actor.label.innerHTML = arenaLabelHtml(n.name, n.hp, n.maxHp, -1);
    }""",
            """    const key = `${n.name}|${Math.ceil(n.hp)}|${n.dead}|${st.bossLevel}|${st.bossPhase}`;
    if (actor.labelKey !== key) {
      actor.labelKey = key;
      actor.label.innerHTML = n.boss && st.mode === "boss"
        ? arenaLabelHtml(`${n.name} Lv${st.bossLevel ?? selectedBoss.level} · Pha ${st.bossPhase || 1}`,
            n.hp, n.maxHp, -1)
        : arenaLabelHtml(n.name, n.hp, n.maxHp, -1);
    }""", label="online boss label")
    # Offline boss: sát thương theo pageStats, nhãn boss, tốc độ theo pha.
    s = rep(s, "{ damage: myStats().damage * weaponMul }",
            "{ damage: pageStats().damage * weaponMul }", label="offline dmg stats")
    s = rep(s, "n.actor.label.innerHTML = arenaLabelHtml(n.name, Math.max(0, n.hp), n.maxHp, -1);",
            "n.actor.label.innerHTML = bossNpcLabel(n);", label="offline boss label")
    s = rep(s, "const speed = n.boss ? 1.7 : 2.2;",
            "const speed = (n.boss ? 1.7 : 2.2) * (n.speedMul ?? 1);", label="boss phase speed")
    s = rep(s, """async function offlineWaveCleared() {
  const wave = offlinePve.wave;""",
            """async function offlineWaveCleared() {
  if (offlinePve.bossDef) { void bossOfflineWin(); return; }
  const wave = offlinePve.wave;""", label="boss win guard")
    # Bảng điểm/HUD offline ghi đúng boss + pha.
    s = rep(s, 'room: "LOCAL", mode: "pve", modeLabel: "PvE một mình (offline)",',
            'room: "LOCAL", mode: "pve",\n      modeLabel: offlinePve.bossDef\n'
            '        ? `👑 Boss Lv${offlinePve.bossDef.level} · Pha ${offlinePve.bossPhase} (một mình)`\n'
            '        : "PvE một mình (offline)",', label="offline board label")
    s = rep(s, "feed: [`🌊 Sóng ${offlinePve.wave} · KO ${offlinePve.ko} · điểm ${offlinePve.score}`],",
            "feed: [offlinePve.bossDef\n"
            "        ? `👑 ${offlinePve.bossDef.name} Lv${offlinePve.bossDef.level} · Pha ${offlinePve.bossPhase} · KO ${offlinePve.ko}`\n"
            "        : `🌊 Sóng ${offlinePve.wave} · KO ${offlinePve.ko} · điểm ${offlinePve.score}`],",
            label="offline feed label")
    s = rep(s, '      $("foe-name").textContent = focus.boss ? `👑 ${focus.name}` : `⚔️ ${focus.name}`;',
            '      $("foe-name").textContent = focus.boss && offlinePve.bossDef\n'
            '        ? `👑 ${offlinePve.bossDef.name} Lv${offlinePve.bossDef.level} · Pha ${offlinePve.bossPhase}`\n'
            '        : focus.boss ? `👑 ${focus.name}` : `⚔️ ${focus.name}`;', label="offline foe hud")
    s = rep(s, 'showResult(false, "😵 Gục ở sóng " + offlinePve.wave,',
            'showResult(false, offlinePve.bossDef\n'
            '        ? `😵 Gục trước ${offlinePve.bossDef.name} Lv${offlinePve.bossDef.level}`\n'
            '        : "😵 Gục ở sóng " + offlinePve.wave,', label="boss lose title")
    # Rời trận boss / rời phòng: về sân chờ boss, mở panel, không dựng NPC.
    s = rep(s, """    stopOfflinePve(true);
    mode = "idle";
    me.dead = false;
    resetFighter(me, store.healthMax);
    buildNpcFoe(lastNpcId, false);
    renderHud();
    return true;""",
            """    stopOfflinePve(true);
    mode = "idle";
    me.dead = false;
    resetFighter(me, store.healthMax);
    foe = null;
    $("panel").classList.remove("hidden");
    renderHud();
    return true;""", label="leave boss offline")
    s = rep(s, """  mode = "idle";
  me.dead = false;
  resetFighter(me, store.healthMax);
  buildNpcFoe(lastNpcId, false);
  $("arena-info").textContent = "Đã rời phòng. Tạo phòng / vào nhanh / nhập mã để đấu tiếp.";""",
            """  mode = "idle";
  me.dead = false;
  resetFighter(me, store.healthMax);
  foe = null;
  $("panel").classList.remove("hidden");
  $("arena-info").textContent = "Đã rời phòng. Tạo phòng boss / vào nhanh / nhập mã để đấu tiếp.";""",
            label="leave boss arena")
    # Đánh lại sau trận boss = đánh lại đúng boss đã chọn.
    s = rep(s, """    } else if (mode === "finished" && offlinePve) {
      stopOfflinePve(false);
      startOfflinePve(1);""",
            """    } else if (mode === "finished" && offlinePve?.bossDef) {
      const lv = offlinePve.bossDef.level;
      stopOfflinePve(false);
      mode = "idle";
      startBossOffline(lv);
    } else if (mode === "finished" && offlinePve) {
      stopOfflinePve(false);
      startOfflinePve(1);""", label="boss rematch")
    s = rep(s, ': `🟡 ${note} · đấu NPC + PvE một mình được`;',
            ': `🟡 ${note} · đánh boss một mình được, phòng online cần server`;', label="boss status")
    s = rep(s, 'toast("🌐 PvP nhiều người cần server Go — hiện đang offline. PvE một mình vẫn chơi được ở nút 👑.", 6500);',
            'toast("🌐 Phòng online cần server Go — hiện đang offline. Đánh boss một mình vẫn được.", 6500);',
            label="boss offline toast")
    s = rep(s, "</script>\n</body>", JS_BOSS + "</script>\n</body>", label="boss js")
    return s


def pvp_page(src):
    s = common(src, "pvp-battle",
               "🥊 Sân PvP 3D — Ông Chủ Chợ Lớn",
               "PvP trong sân 3D Galacean: thách đấu 1v1 người online, phòng duel/FFA/đội/sinh tồn server validate, bảng điểm/kill feed; offline đấu NPC luyện tập.",
               "🥊 Sảnh PvP", PANEL_PVP, CSS_PVP, "Chọn đối thủ ở sảnh 🥊")
    s = rep(s, ': `🟡 ${note} · đấu NPC + PvE một mình được`;',
            ': `🟡 ${note} · PvP cần online, đấu NPC luyện tập được`;', label="pvp status")
    s = rep(s, 'toast("🌐 PvP nhiều người cần server Go — hiện đang offline. PvE một mình vẫn chơi được ở nút 👑.", 6500);',
            'toast("🌐 PvP cần online (server Go) — hiện đang offline. Đấu NPC luyện tập vẫn được.", 6500);',
            label="pvp offline toast")
    s = rep(s, 'box.textContent = "Offline — chỉ đấu NPC hàng xóm được. Nối server để thách người chơi khác.";',
            'box.textContent = "Offline — PvP cần online. Đấu NPC luyện tập ở dưới vẫn được; nối server để thách người chơi khác.";',
            label="pvp online list offline")
    s = rep(s, '"<span class=\'mg-muted\'>Mở thêm tab/trang battle.html (cùng máy cũng được) để thách nhau.</span>";',
            '"<span class=\'mg-muted\'>Mở thêm tab/trang pvp-battle.html hoặc battle.html (cùng máy cũng được) để thách nhau.</span>";',
            label="pvp empty list")
    s = rep(s, "</script>\n</body>", JS_PVP + "</script>\n</body>", label="pvp js")
    return s


def main():
    src = SRC.read_text(encoding="utf-8")
    header = ("<!-- FILE SINH TỰ ĐỘNG bởi tools/gen-battle-pages.py từ battle.html —\n"
              "     đừng sửa tay; sửa battle.html hoặc generator rồi chạy lại script. -->\n")
    for name, fn in [("boss-battle.html", boss_page), ("pvp-battle.html", pvp_page)]:
        out = fn(src)
        out = rep(out, "<!DOCTYPE html>\n", "<!DOCTYPE html>\n" + header, label="header")
        path = ROOT / "mapgame" / name
        path.write_text(out, encoding="utf-8")
        print(f"{path.relative_to(ROOT)}: {len(out.encode('utf-8'))} bytes, {out.count(chr(10)) + 1} dòng")


if __name__ == "__main__":
    main()
