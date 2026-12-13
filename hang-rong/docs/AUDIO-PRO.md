# AUDIO-PRO — BGM + SE synth WebAudio (`mapgame/audio-pro.js`)

Âm thanh nguyên bản 100%: không file nhạc, không tải ngoài, không bản quyền.
Mọi nốt sinh bằng oscillator/noise buffer trong trình duyệt (đàn tranh giả
lập pluck, sáo sine vibrato, chuông bồi âm, trống/mõ/chiêng, bass, pad,
ambience mưa/nước/chim/dế/đông người/động cơ). File duy nhất, ES module,
không phụ thuộc gì.

## Tích hợp (đội client street-world)

```js
import { initAudio, playBgm, stopBgm, sfx, mountAudioPanel, audioState }
  from "./audio-pro.js";

initAudio();          // lúc boot — KHÔNG tạo AudioContext ngay
playBgm("pho");       // xếp hàng, tự phát sau chạm/phím đầu tiên
mountAudioPanel();    // nút 🔊 góc dưới-phải + panel volume (nhớ localStorage)
// ... trong game:
playBgm("cho-dem");   // đổi zone, crossfade 1.2s
sfx("coin");          // hiệu ứng (chưa unlock thì trả false, không lỗi)
playBgm("thang");     // sting thắng/thua: duck BGM rồi khôi phục, không đổi zone
stopBgm();
```

- **Autoplay**: module tự gắn listener `pointerdown/keydown/touchend` khi
  import; AudioContext chỉ tạo/resume sau gesture đầu tiên (+ buffer câm
  unlock iOS). Gọi `playBgm`/`sfx` trước gesture là an toàn: BGM xếp hàng,
  SE bỏ qua trả `false`.
- **Tab ẩn**: BGM tự giảm còn 15% (`visibilitychange`), hiện lại khôi phục.
- **Scheduler**: lookahead 0.14s, tick 27ms — không chặn render, không lag.
  Master qua DynamicsCompressor chống vỡ tiếng khi nhiều SE chồng nhau.
- **Cài đặt** nhớ `localStorage["hangrong.audio.v1"]`
  `{bgmVol, sfxVol, muted}` (mặc định 0.7 / 0.9 / false).

## API

| Hàm | Mô tả |
|---|---|
| `initAudio()` | Gắn listener gesture, trả `audioState()`. Gọi nhiều lần vô hại. |
| `playBgm(zone)` | Phát/đổi loop (crossfade 1.2s). `"thang"/"thua"` = sting. Trả tên zone chuẩn, zone lạ trả `null`. |
| `stopBgm()` | Dừng loop (fade 0.6s), `bgmZone = null`. |
| `sfx(name)` | Phát SE, trả `true/false`; thành công tăng `sfxCount`. |
| `setBgmVolume(v)` / `setSfxVolume(v)` | `v` kẹp 0..1, lưu localStorage, trả giá trị đã kẹp. |
| `toggleMute(force?)` | Bật/tắt tiếng (hoặc ép theo `force`), trả trạng thái muted. |
| `audioState()` | `{ctxState, bgmZone, bgmVol, sfxVol, muted, unlocked, sfxCount, bgmPlaying, zones, sfxNames}` cho probe/debug. |
| `mountAudioPanel(container?)` | Nút 🔊 44px + panel trượt BGM/SE + tắt/bật. Không truyền container: cố định góc dưới-phải body. Có container: gắn absolute trong đó. Gọi nhiều lần chỉ 1 panel; trả `{el, sync, destroy}`. |
| `BGM_ZONES`, `BGM_STINGS`, `SFX_NAMES`, `normalizeZone(z)` | Hằng số/tiện ích cho client + probe. |

## BGM — 15 zone loop + 2 sting

Mỗi zone khác thang âm, nhịp (BPM), nhạc cụ chính, trống và ambience;
giai điệu đi bộ ngẫu nhiên xác định trên thang âm (biến tấu theo chu kỳ
4 bar, tiến trình hợp âm I–vi–IV–V biến thể), bass + pad theo hợp âm.

| Zone | BPM | Nhạc cụ / không khí |
|---|---|---|
| `sanh` | 76 | đàn tranh nhẹ, sảnh chính |
| `pho` (alias `hang-rong`, `street`) | 104 | đàn tranh + trống chợ + tiếng phố |
| `cho` (alias `cho-dau-moi`, `market`) | 118 | đàn tranh dày, mõ, đông người |
| `cho-dem` | 92 | chuông, thang thứ, dế kêu |
| `le-hoi` | 132 | đàn tranh + chiêng + trống hội |
| `ben-cang` (alias `ben-song`, `port`) | 84 | sáo + sóng nước |
| `cong-vien` | 80 | sáo, chim hót, không trống |
| `dan-cu` | 88 | đàn tranh ấm, chim xa |
| `thuong-mai` (alias `mall`, `shop`) | 112 | synth sáng, nhịp mua sắm |
| `battle` | 140 | synth + trống trận |
| `boss` | 128 | dây kéo + chiêng trầm, thang căng |
| `pvp` | 148 | synth nhanh nhất + tiếng cổ vũ nền |
| `nha` | 72 | chuông thưa, yên tĩnh trong nhà |
| `xe` | 122 | synth lái xe + động cơ/gió nền |
| `mua` (alias `weather`, `rain`) | 70 | sáo trầm + mưa rào nền |
| `thang` / `thua` | — | sting một lần (thắng: đàn tranh+chuông+chiêng; thua: dây trầm+chuông thấp) |

Gợi ý map street-world: vào khu nào gọi `playBgm` zone tương ứng; trời mưa
đè `playBgm("mua")` rồi trả zone khu khi tạnh; vào trận `battle`/`boss`/`pvp`,
kết trận `playBgm("thang"|"thua")` rồi `playBgm(zone khu)`.

## SE — 33 hiệu ứng

`click, open, close, step, run-step, sell, coin, cash, quest, levelup, hit,
kick, combo, skill, qinggong, jump, vehicle, horn, pet, trade, gift, chat,
win, lose, error, buy, eat, fish, bell, firework, rain-thunder, unlock, save`

Alias: `tap→click, footstep→step, money→cash, gold→coin, punch→hit,
khinhcong→qinggong, car→vehicle, beep→horn, message→chat, victory→win,
defeat→lose, fail→error, purchase→buy, thunder/rain→rain-thunder,
achievement→unlock, saved→save, fishing→fish`.

Gợi ý gắn: bước chân `step`/`run-step` theo nhịp di chuyển (client tự
throttle ~0.35s/0.25s), bán hàng `sell`+`coin`, lên cấp `levelup`,
khinh công `qinggong`, lên xe `vehicle`, còi `horn`, câu cá `fish`,
pháo hoa lễ hội `firework`, sấm khi mưa `rain-thunder`, lưu game `save`.

## Kiểm chứng

`node tests/probe-audio.mjs` — Chromium headless, click thật:
chưa gesture không tạo ctx → click ctx `running` + BGM chờ tự phát →
đổi đủ 15 zone + alias + sting → phát đủ 33 SE (`sfxCount` +33) →
volume/mute lưu + reload nhớ → panel mở không tràn màn hình phone,
chụp `shots/audio-panel.png` → `stopBgm` → 0 pageerror.
Kết quả vòng đầu: **20 PASS / 0 FAIL** (xem `tests/probe-audio-results.txt`).
Chưa kiểm trên điện thoại thật (iOS/Android unlock theo chuẩn WebAudio,
cần user chạm thử sau khi street-world tích hợp).
