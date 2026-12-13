/**
 * audio-pro.js — Âm thanh Hàng Rong: BGM + SE synth WebAudio nguyên bản 100%.
 * Không file nhạc, không tải ngoài, không bản quyền: mọi nốt đều sinh bằng
 * oscillator / noise buffer ngay trong trình duyệt.
 *
 * Dùng (đội client street-world import):
 *   import { initAudio, playBgm, stopBgm, sfx, mountAudioPanel } from "./audio-pro.js";
 *   initAudio();                 // gọi lúc boot — KHÔNG tạo AudioContext ngay
 *   playBgm("pho");              // xếp hàng, tự phát sau cử chỉ đầu tiên
 *   sfx("coin");                 // hiệu ứng
 *   mountAudioPanel();           // nút 🔊 + panel volume (nhớ localStorage)
 *
 * Nguyên tắc autoplay: AudioContext chỉ được tạo/resume sau user gesture
 * đầu tiên (pointerdown/keydown/touchend — module tự gắn listener khi import,
 * initAudio() gắn lại nếu cần). iOS/Android unlock bằng resume + buffer câm.
 * Chuyển zone crossfade 1.2s; tab ẩn (document.hidden) giảm BGM còn 15%.
 */

// ------------------------------------------------------------------ hằng số
export const AUDIO_STORAGE_KEY = "hangrong.audio.v1";
const CROSSFADE_S = 1.2;
const HIDDEN_FACTOR = 0.15;
const LOOKAHEAD_S = 0.14;      // scheduler nhìn trước
const TICK_MS = 27;            // chu kỳ scheduler (không chặn main thread)

/** Zone BGM loop chính thức (>=14). Alias xem ZONE_ALIAS. */
export const BGM_ZONES = [
  "sanh",        // sảnh / màn hình chính
  "pho",         // phố Hàng Rong (alias: hang-rong, street)
  "pho-chinh",   // phố chính index.html — nhạc riêng, khác "pho" (sáo + trống nhẹ)
  "cho",         // chợ (alias: cho-dau-moi, market)
  "cho-dem",     // chợ đêm
  "le-hoi",      // lễ hội
  "ben-cang",    // bến cảng / bến sông
  "cong-vien",   // công viên
  "dan-cu",      // khu dân cư
  "thuong-mai",  // khu thương mại / trung tâm mua sắm
  "battle",      // đánh đường phố
  "boss",        // boss
  "pvp",         // PvP / thách đấu
  "nha",         // trong nhà
  "xe",          // lái xe
  "mua",         // trời mưa (alias: weather, rain)
];
/** Sting một lần (không thay loop): playBgm("thang" | "thua"). */
export const BGM_STINGS = ["thang", "thua"];

const ZONE_ALIAS = {
  "hang-rong": "pho", street: "pho", pho_co: "pho",
  "main-street": "pho-chinh", "khu-pho-chinh": "pho-chinh", index: "pho-chinh",
  "cho-dau-moi": "cho", market: "cho", "cho-ben-thanh": "cho",
  night: "cho-dem", "cho-dem-2": "cho-dem",
  festival: "le-hoi", tet: "le-hoi",
  port: "ben-cang", "ben-song": "ben-cang", harbor: "ben-cang",
  park: "cong-vien",
  residential: "dan-cu", "khu-dan-cu": "dan-cu", neighborhood: "dan-cu",
  mall: "thuong-mai", shop: "thuong-mai", commercial: "thuong-mai",
  fight: "battle", combat: "battle",
  home: "nha", house: "nha", indoor: "nha",
  vehicle: "xe", drive: "xe", driving: "xe",
  weather: "mua", rain: "mua",
  lobby: "sanh", menu: "sanh", title: "sanh",
  victory: "thang", win: "thang", defeat: "thua", lose: "thua",
};

/** Tên SE chính thức (>=30). Alias: jump→qinggong riêng, horn riêng (đều có thật). */
export const SFX_NAMES = [
  "click", "open", "close", "step", "run-step", "sell", "coin", "cash",
  "quest", "levelup", "hit", "kick", "combo", "skill", "qinggong", "jump",
  "vehicle", "horn", "pet", "trade", "gift", "chat", "win", "lose",
  "error", "buy", "eat", "fish", "bell", "firework", "rain-thunder",
  "unlock", "save",
];
const SFX_ALIAS = {
  tap: "click", ui: "click", footstep: "step", run: "run-step",
  money: "cash", gold: "coin", level: "levelup", punch: "hit",
  whoosh: "skill", khinhcong: "qinggong", car: "vehicle", beep: "horn",
  message: "chat", victory: "win", defeat: "lose", fail: "error",
  purchase: "buy", thunder: "rain-thunder", rain: "rain-thunder",
  achievement: "unlock", saved: "save", fishing: "fish",
};

// ------------------------------------------------------------- cấu hình zone
// scale: nửa cung so với root. lead: pluck (đàn tranh) | flute (sáo) |
// bell (chuông) | synth | strings. density: xác suất có nốt giai điệu mỗi
// bước 8. drums: none|soft|market|festival|battle|boss|drive.
// amb: none|rain|water|birds|crowd|night|engine.
const ZONES = {
  sanh:        { bpm: 76,  root: 62, scale: [0, 2, 4, 7, 9],          lead: "pluck",  density: 0.55, drums: "soft",     amb: "none",   bassEvery: 8, pad: 0.05, seed: 11 },
  pho:         { bpm: 104, root: 60, scale: [0, 2, 4, 7, 9],          lead: "pluck",  density: 0.72, drums: "market",   amb: "crowd",  bassEvery: 4, pad: 0.03, seed: 23 },
  // Phố chính (index): sáo dẫn giai điệu trên thang 6 nốt, nhịp chậm hơn
  // "pho", trống nhẹ + pad ấm — nghe khác hẳn phố Hàng Rong thường.
  "pho-chinh": { bpm: 96,  root: 64, scale: [0, 2, 4, 7, 9, 11],     lead: "flute",  density: 0.66, drums: "soft",     amb: "crowd",  bassEvery: 4, pad: 0.045, seed: 157 },
  cho:         { bpm: 118, root: 62, scale: [0, 2, 4, 7, 9, 11],      lead: "pluck",  density: 0.82, drums: "market",   amb: "crowd",  bassEvery: 2, pad: 0.02, seed: 37 },
  "cho-dem":   { bpm: 92,  root: 57, scale: [0, 3, 5, 7, 10],         lead: "bell",   density: 0.5,  drums: "soft",     amb: "night",  bassEvery: 4, pad: 0.06, seed: 41 },
  "le-hoi":    { bpm: 132, root: 62, scale: [0, 2, 4, 7, 9],          lead: "pluck",  density: 0.85, drums: "festival", amb: "crowd",  bassEvery: 2, pad: 0.03, seed: 53 },
  "ben-cang":  { bpm: 84,  root: 59, scale: [0, 2, 4, 6, 9, 11],      lead: "flute",  density: 0.5,  drums: "soft",     amb: "water",  bassEvery: 8, pad: 0.06, seed: 67 },
  "cong-vien": { bpm: 80,  root: 64, scale: [0, 2, 4, 7, 9],          lead: "flute",  density: 0.55, drums: "none",     amb: "birds",  bassEvery: 8, pad: 0.05, seed: 71 },
  "dan-cu":    { bpm: 88,  root: 60, scale: [0, 2, 4, 7, 9],          lead: "pluck",  density: 0.6,  drums: "soft",     amb: "birds",  bassEvery: 4, pad: 0.04, seed: 83 },
  "thuong-mai":{ bpm: 112, root: 65, scale: [0, 2, 4, 7, 9, 11],      lead: "synth",  density: 0.75, drums: "market",   amb: "crowd",  bassEvery: 2, pad: 0.04, seed: 97 },
  battle:      { bpm: 140, root: 57, scale: [0, 3, 5, 7, 10],         lead: "synth",  density: 0.8,  drums: "battle",   amb: "none",   bassEvery: 2, pad: 0.02, seed: 103 },
  boss:        { bpm: 128, root: 55, scale: [0, 1, 5, 7, 8],          lead: "strings",density: 0.7,  drums: "boss",     amb: "none",   bassEvery: 2, pad: 0.08, seed: 113 },
  pvp:         { bpm: 148, root: 59, scale: [0, 3, 5, 6, 10],         lead: "synth",  density: 0.85, drums: "battle",   amb: "crowd",  bassEvery: 1, pad: 0.02, seed: 127 },
  nha:         { bpm: 72,  root: 62, scale: [0, 2, 4, 7, 9],          lead: "bell",   density: 0.42, drums: "none",     amb: "none",   bassEvery: 8, pad: 0.06, seed: 131 },
  xe:          { bpm: 122, root: 60, scale: [0, 2, 4, 7, 9, 11],      lead: "synth",  density: 0.7,  drums: "drive",    amb: "engine", bassEvery: 2, pad: 0.03, seed: 139 },
  mua:         { bpm: 70,  root: 57, scale: [0, 3, 5, 7, 10],         lead: "flute",  density: 0.4,  drums: "none",     amb: "rain",   bassEvery: 8, pad: 0.07, seed: 149 },
};

// ------------------------------------------------------------------ trạng thái
const settings = loadSettings();
let ctx = null;            // AudioContext (chỉ tạo sau gesture)
let master = null, bgmBus = null, sfxBus = null, noiseBuf = null;
let unlocked = false;
let currentZone = null;    // zone đang phát hoặc đang chờ unlock
let session = null;        // phiên BGM hiện tại {zone, gain, timer, step, nextTime, ambNodes}
let sfxCount = 0;
let gestureArmed = false;
let panelApi = null;

function loadSettings() {
  const dflt = { bgmVol: 0.7, sfxVol: 0.9, muted: false };
  try {
    const raw = globalThis.localStorage?.getItem(AUDIO_STORAGE_KEY);
    if (!raw) return dflt;
    const p = JSON.parse(raw);
    return {
      bgmVol: clamp01(p.bgmVol ?? dflt.bgmVol),
      sfxVol: clamp01(p.sfxVol ?? dflt.sfxVol),
      muted: !!p.muted,
    };
  } catch { return dflt; }
}
function saveSettings() {
  try { globalThis.localStorage?.setItem(AUDIO_STORAGE_KEY, JSON.stringify(settings)); } catch { /* private mode */ }
}
function clamp01(v) { v = Number(v); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0; }
const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// --------------------------------------------------------------- khởi tạo ctx
function ensureCtx() {
  if (ctx) return ctx;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC({ latencyHint: "interactive" });
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18; comp.knee.value = 24;
  comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.24;
  comp.connect(ctx.destination);
  master = ctx.createGain(); master.gain.value = 0.9; master.connect(comp);
  bgmBus = ctx.createGain(); bgmBus.connect(master);
  sfxBus = ctx.createGain(); sfxBus.connect(master);
  // noise buffer dùng chung (trống, mưa, hiệu ứng)
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  applyVolumes(0);
  return ctx;
}

function applyVolumes(rampS = 0.08) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const hidden = typeof document !== "undefined" && document.hidden;
  const bgm = settings.muted ? 0 : settings.bgmVol * (hidden ? HIDDEN_FACTOR : 1);
  const sfxV = settings.muted ? 0 : settings.sfxVol;
  for (const [node, v] of [[bgmBus, bgm], [sfxBus, sfxV]]) {
    node.gain.cancelScheduledValues(t);
    node.gain.setTargetAtTime(v, t, Math.max(0.01, rampS / 3));
  }
}

/** Mở khóa sau gesture: tạo ctx, resume, phát buffer câm (iOS), chạy BGM chờ. */
function unlock() {
  if (!ensureCtx()) return false;
  if (ctx.state === "suspended" || ctx.state === "interrupted") void ctx.resume().catch(() => {});
  try { // buffer câm 1 frame — mẹo unlock iOS Safari cũ
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    src.connect(ctx.destination); src.start(0);
  } catch { /* bỏ qua */ }
  const was = unlocked;
  unlocked = true;
  if (!was && currentZone && !session) session = startSession(currentZone);
  return true;
}

function armGestureListeners() {
  if (gestureArmed || typeof window === "undefined") return;
  gestureArmed = true;
  const onGesture = () => { if (unlock() && ctx?.state === "running") disarm(); };
  const disarm = () => {
    window.removeEventListener("pointerdown", onGesture, true);
    window.removeEventListener("keydown", onGesture, true);
    window.removeEventListener("touchend", onGesture, true);
  };
  window.addEventListener("pointerdown", onGesture, true);
  window.addEventListener("keydown", onGesture, true);
  window.addEventListener("touchend", onGesture, true);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => applyVolumes(0.25));
  }
}
armGestureListeners(); // tự gắn ngay khi import — client không cần nhớ

/**
 * initAudio() — gọi lúc boot. Không tạo AudioContext nếu chưa có gesture
 * (tránh cảnh báo autoplay); nếu trang đã có user activation thì unlock luôn.
 * Trả về audioState().
 */
export function initAudio() {
  armGestureListeners();
  // Không tạo ctx ở đây: chỉ listener gesture (pointerdown/keydown/touchend)
  // mới unlock — đúng chính sách autoplay mọi trình duyệt.
  return audioState();
}

// ------------------------------------------------------------------ nhạc cụ
function envGain(dest, t, peak, attack, decay) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(dest);
  return g;
}

/** Đàn tranh giả lập: pluck dây — hài bậc 2, lọc quét xuống, tắt nhanh. */
function pluck(dest, midi, t, dur, vol = 0.16) {
  const f = midiHz(midi);
  const flt = ctx.createBiquadFilter();
  flt.type = "lowpass"; flt.Q.value = 2;
  flt.frequency.setValueAtTime(Math.min(6000, f * 8), t);
  flt.frequency.exponentialRampToValueAtTime(Math.max(400, f * 1.5), t + dur);
  const g = envGain(dest, t, vol, 0.004, dur);
  flt.connect(g);
  for (const [mult, amp, type] of [[1, 1, "triangle"], [2, 0.45, "sine"], [3.01, 0.14, "sine"]]) {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = f * mult;
    const og = ctx.createGain(); og.gain.value = amp;
    o.connect(og); og.connect(flt);
    o.start(t); o.stop(t + dur + 0.05);
  }
}

/** Sáo: sine + vibrato 5.2Hz vào muộn + hơi thở noise rất nhỏ. */
function flute(dest, midi, t, dur, vol = 0.13) {
  const f = midiHz(midi);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.09, dur * 0.3));
  g.gain.setValueAtTime(vol, t + Math.max(0.09, dur - 0.08));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(dest);
  const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f;
  const vib = ctx.createOscillator(); vib.frequency.value = 5.2;
  const vibG = ctx.createGain();
  vibG.gain.setValueAtTime(0, t);
  vibG.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.35, dur));
  vib.connect(vibG); vibG.connect(o.frequency);
  const harm = ctx.createOscillator(); harm.type = "sine"; harm.frequency.value = f * 2;
  const harmG = ctx.createGain(); harmG.gain.value = 0.08;
  o.connect(g); harm.connect(harmG); harmG.connect(g);
  o.start(t); o.stop(t + dur + 0.05);
  harm.start(t); harm.stop(t + dur + 0.05);
  vib.start(t); vib.stop(t + dur + 0.05);
}

/** Chuông: các bồi âm không hài 1 / 2.76 / 5.4, ngân dài. */
function bell(dest, midi, t, dur, vol = 0.12) {
  const f = midiHz(midi);
  for (const [mult, amp, dec] of [[1, 1, 1], [2.76, 0.5, 0.55], [5.4, 0.22, 0.3]]) {
    const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f * mult;
    const g = envGain(dest, t, vol * amp, 0.003, Math.max(0.15, dur * dec));
    o.connect(g); o.start(t); o.stop(t + dur + 0.1);
  }
}

/** Synth lead (thương mại / battle): saw qua lowpass, hơi detune. */
function synthLead(dest, midi, t, dur, vol = 0.09) {
  const f = midiHz(midi);
  const flt = ctx.createBiquadFilter();
  flt.type = "lowpass"; flt.Q.value = 4;
  flt.frequency.setValueAtTime(Math.min(5000, f * 6), t);
  flt.frequency.exponentialRampToValueAtTime(Math.max(500, f * 2), t + dur);
  const g = envGain(dest, t, vol, 0.01, dur);
  flt.connect(g);
  for (const det of [-6, 6]) {
    const o = ctx.createOscillator();
    o.type = "sawtooth"; o.frequency.value = f; o.detune.value = det;
    o.connect(flt); o.start(t); o.stop(t + dur + 0.05);
  }
}

/** Dây kéo (boss): saw detune rộng, attack chậm. */
function strings(dest, midi, t, dur, vol = 0.08) {
  const f = midiHz(midi);
  const flt = ctx.createBiquadFilter();
  flt.type = "lowpass"; flt.frequency.value = Math.min(3200, f * 4);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.18, dur * 0.4));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  flt.connect(g); g.connect(dest);
  for (const det of [-9, 0, 9]) {
    const o = ctx.createOscillator();
    o.type = "sawtooth"; o.frequency.value = f; o.detune.value = det;
    o.connect(flt); o.start(t); o.stop(t + dur + 0.05);
  }
}

const LEADS = { pluck, flute, bell, synth: synthLead, strings };

function bassNote(dest, midi, t, dur, vol = 0.16) {
  const o = ctx.createOscillator();
  o.type = "triangle"; o.frequency.value = midiHz(midi);
  const sub = ctx.createOscillator();
  sub.type = "sine"; sub.frequency.value = midiHz(midi - 12);
  const g = envGain(dest, t, vol, 0.008, dur);
  const sg = ctx.createGain(); sg.gain.value = 0.6;
  o.connect(g); sub.connect(sg); sg.connect(g);
  o.start(t); o.stop(t + dur + 0.05);
  sub.start(t); sub.stop(t + dur + 0.05);
}

function padChord(dest, midis, t, dur, vol) {
  for (const m of midis) {
    const o = ctx.createOscillator();
    o.type = "triangle"; o.frequency.value = midiHz(m);
    o.detune.value = (Math.random() - 0.5) * 8;
    const flt = ctx.createBiquadFilter();
    flt.type = "lowpass"; flt.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(flt); flt.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }
}

// trống / bộ gõ -------------------------------------------------------------
function kick(dest, t, vol = 0.5) {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  const g = envGain(dest, t, vol, 0.002, 0.16);
  o.connect(g); o.start(t); o.stop(t + 0.2);
}
function noiseHit(dest, t, { dur = 0.08, vol = 0.15, type = "highpass", freq = 6000, q = 0.8 } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf; src.loop = true;
  src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const flt = ctx.createBiquadFilter();
  flt.type = type; flt.frequency.value = freq; flt.Q.value = q;
  const g = envGain(dest, t, vol, 0.002, dur);
  src.connect(flt); flt.connect(g);
  src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
}
const hat = (dest, t, open = false) =>
  noiseHit(dest, t, { dur: open ? 0.22 : 0.04, vol: open ? 0.07 : 0.05, freq: 7500 });
const snare = (dest, t, vol = 0.2) => {
  noiseHit(dest, t, { dur: 0.13, vol, type: "bandpass", freq: 1900, q: 0.7 });
  const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = 195;
  const g = envGain(dest, t, vol * 0.5, 0.002, 0.07);
  o.connect(g); o.start(t); o.stop(t + 0.1);
};
/** Trống cơm / mõ: sine burst ngắn, cao độ rõ. */
function woodblock(dest, t, midi = 84, vol = 0.14) {
  const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = midiHz(midi);
  const g = envGain(dest, t, vol, 0.001, 0.07);
  o.connect(g); o.start(t); o.stop(t + 0.1);
}
/** Chiêng / gong (lễ hội, boss): bồi âm thấp ngân dài. */
function gong(dest, t, vol = 0.16) {
  for (const [f, amp] of [[98, 1], [147, 0.6], [221, 0.4], [331, 0.22]]) {
    const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f;
    const g = envGain(dest, t, vol * amp, 0.005, 1.6);
    o.connect(g); o.start(t); o.stop(t + 1.8);
  }
  noiseHit(dest, t, { dur: 0.3, vol: vol * 0.35, type: "bandpass", freq: 900, q: 0.5 });
}

function drumStep(kind, dest, stepInBar, t) {
  const s = stepInBar; // 0..15 (16th), phách = s % 4 === 0
  switch (kind) {
    case "none": break;
    case "soft":
      if (s === 0 || s === 8) kick(dest, t, 0.22);
      if (s % 4 === 2) hat(dest, t);
      if (s === 14) woodblock(dest, t, 79, 0.06);
      break;
    case "market":
      if (s % 4 === 0) kick(dest, t, 0.34);
      if (s === 4 || s === 12) snare(dest, t, 0.13);
      if (s % 2 === 0) hat(dest, t, s === 14);
      if (s === 7 || s === 15) woodblock(dest, t, s === 7 ? 84 : 81, 0.09);
      break;
    case "festival":
      if (s % 4 === 0) kick(dest, t, 0.45);
      if (s === 4 || s === 12) { snare(dest, t, 0.18); woodblock(dest, t, 88, 0.12); }
      if (s % 2 === 1) hat(dest, t);
      if (s === 6 || s === 10 || s === 14) woodblock(dest, t, 84 + (s % 3) * 2, 0.11);
      break;
    case "battle":
      if (s === 0 || s === 6 || s === 8 || s === 14) kick(dest, t, 0.5);
      if (s === 4 || s === 12) snare(dest, t, 0.24);
      if (s % 2 === 0) hat(dest, t, s === 14);
      break;
    case "boss":
      if (s === 0 || s === 3 || s === 8 || s === 11) kick(dest, t, 0.55);
      if (s === 4 || s === 12) snare(dest, t, 0.26);
      if (s % 2 === 1) hat(dest, t);
      if (s === 0) woodblock(dest, t, 72, 0.16);
      break;
    case "drive":
      if (s % 4 === 0) kick(dest, t, 0.4);
      if (s === 4 || s === 12) snare(dest, t, 0.16);
      if (s % 2 === 0) hat(dest, t, s === 14);
      break;
  }
}

// ambience loop theo zone ----------------------------------------------------
function startAmbience(kind, dest) {
  const nodes = [];
  if (kind === "none" || !kind) return nodes;
  const mkNoise = (type, freq, vol, lfoHz = 0, lfoAmt = 0) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(flt); flt.connect(g); g.connect(dest);
    src.start(0, Math.random());
    nodes.push(src);
    if (lfoHz) {
      const lfo = ctx.createOscillator(); lfo.frequency.value = lfoHz;
      const lg = ctx.createGain(); lg.gain.value = lfoAmt;
      lfo.connect(lg); lg.connect(g.gain); lfo.start();
      nodes.push(lfo);
    }
    return g;
  };
  if (kind === "rain") { mkNoise("lowpass", 1600, 0.1, 0.13, 0.025); mkNoise("highpass", 4500, 0.028); }
  else if (kind === "water") mkNoise("lowpass", 700, 0.07, 0.09, 0.03);
  else if (kind === "crowd") mkNoise("bandpass", 600, 0.022, 0.21, 0.008);
  else if (kind === "night") { mkNoise("highpass", 6000, 0.006); } // dế kêu xử lý ở scheduler
  else if (kind === "engine") {
    const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = 62;
    const flt = ctx.createBiquadFilter(); flt.type = "lowpass"; flt.frequency.value = 240;
    const g = ctx.createGain(); g.gain.value = 0.035;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.4;
    const lg = ctx.createGain(); lg.gain.value = 7;
    lfo.connect(lg); lg.connect(o.frequency);
    o.connect(flt); flt.connect(g); g.connect(dest);
    o.start(); lfo.start(); nodes.push(o, lfo);
    mkNoise("lowpass", 900, 0.02, 0.3, 0.006); // gió / lốp xe
  }
  return nodes;
}

/** Chim hót / dế kêu lác đác — gọi từ scheduler theo xác suất. */
function ambienceChirp(kind, dest, t) {
  if (kind === "birds" && Math.random() < 0.1) {
    const base = 2400 + Math.random() * 1400;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(); o.type = "sine";
      const tt = t + i * 0.11;
      o.frequency.setValueAtTime(base, tt);
      o.frequency.exponentialRampToValueAtTime(base * 1.35, tt + 0.05);
      o.frequency.exponentialRampToValueAtTime(base * 0.9, tt + 0.09);
      const g = envGain(dest, tt, 0.028, 0.01, 0.08);
      o.connect(g); o.start(tt); o.stop(tt + 0.12);
    }
  } else if (kind === "night" && Math.random() < 0.16) {
    for (let i = 0; i < 4; i++) { // dế: xung 4.4kHz
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = 4400;
      const g = envGain(dest, t + i * 0.07, 0.012, 0.005, 0.04);
      o.connect(g); o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.06);
    }
  }
}

// ------------------------------------------------------------------ BGM engine
// PRNG xác định theo (seed zone, bar) -> giai điệu lặp có biến tấu 4 bar.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
// Tiến trình hợp âm theo bậc thang âm (I–vi–IV–V biến thể theo zone seed).
const PROGRESSIONS = [[0, 5, 3, 4], [0, 3, 4, 4], [0, 4, 5, 3], [0, 0, 3, 4]];

function scheduleStep(sess, step, t) {
  const cfg = sess.cfg;
  const stepInBar = step % 16;
  const bar = Math.floor(step / 16);
  const barInPhrase = bar % 4;
  const prog = PROGRESSIONS[cfg.seed % PROGRESSIONS.length];
  const degree = prog[barInPhrase] % cfg.scale.length;
  const chordRoot = cfg.root - 12 + cfg.scale[degree];
  const dest = sess.gain;
  const secPerStep = 60 / cfg.bpm / 4;

  drumStep(cfg.drums, dest, stepInBar, t);
  if (stepInBar === 0 && (cfg.drums === "festival" || cfg.drums === "boss") && barInPhrase === 0) {
    gong(dest, t, cfg.drums === "boss" ? 0.2 : 0.13);
  }
  // bass: gốc hợp âm, xen kẽ quãng 5
  if (stepInBar % cfg.bassEvery === 0) {
    const fifth = (stepInBar / cfg.bassEvery) % 2 === 1;
    bassNote(dest, chordRoot + (fifth ? 7 : 0), t, secPerStep * cfg.bassEvery * 0.95,
      cfg.drums === "battle" || cfg.drums === "boss" ? 0.2 : 0.15);
  }
  // pad đầu mỗi bar
  if (stepInBar === 0 && cfg.pad > 0) {
    const triad = [0, 2, 4].map((i) => cfg.root + cfg.scale[(degree + i) % cfg.scale.length]
      + (degree + i >= cfg.scale.length ? 12 : 0));
    padChord(dest, triad, t, secPerStep * 16, cfg.pad);
  }
  // giai điệu: bước chẵn (móc đơn), đi bộ ngẫu nhiên xác định trên thang âm.
  // Phát lại từ đầu bar để trạng thái đi bộ nhất quán bất kể scheduler trễ.
  if (stepInBar % 2 === 0) {
    const rand = rng(cfg.seed * 100003 + Math.floor(bar / 4) * 7919 + barInPhrase * 104729);
    let idx = 2 + (cfg.seed % 3); // vị trí trong thang (có thể vượt -> quãng 8)
    for (let s = 0; s <= stepInBar; s += 2) {
      const play = rand() < cfg.density || s === 0;
      const move = Math.floor(rand() * 5) - 2;       // -2..+2 bậc
      const long = rand() < 0.22;
      if (s === stepInBar && play) {
        const oct = Math.floor(idx / cfg.scale.length);
        const midi = cfg.root + 12 + cfg.scale[((idx % cfg.scale.length) + cfg.scale.length) % cfg.scale.length] + oct * 12;
        const dur = secPerStep * (long ? 4 : 2) * 1.6;
        LEADS[cfg.lead](dest, midi, t, dur);
        if (cfg.lead === "pluck" && rand() < 0.3) { // vuốt đàn tranh: nốt phụ thấp hơn
          pluck(dest, midi - 5, t + secPerStep * 0.5, dur * 0.7, 0.07);
        }
      }
      idx = Math.max(-1, Math.min(cfg.scale.length + 2, idx + move));
    }
  }
  if (stepInBar % 4 === 0) ambienceChirp(cfg.amb, dest, t);
}

function startSession(zone) {
  const cfg = ZONES[zone];
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(1, ctx.currentTime + CROSSFADE_S);
  gain.connect(bgmBus);
  const sess = {
    zone, cfg, gain, step: 0,
    nextTime: ctx.currentTime + 0.06,
    ambNodes: startAmbience(cfg.amb, gain),
    timer: null,
  };
  const secPerStep = 60 / cfg.bpm / 4;
  const tick = () => {
    if (!ctx || ctx.state !== "running") { sess.nextTime = ctx ? ctx.currentTime + 0.06 : 0; return; }
    while (sess.nextTime < ctx.currentTime + LOOKAHEAD_S) {
      scheduleStep(sess, sess.step, sess.nextTime);
      sess.step++;
      sess.nextTime += secPerStep;
    }
  };
  sess.timer = setInterval(tick, TICK_MS);
  tick();
  return sess;
}

function endSession(sess, fadeS = CROSSFADE_S) {
  if (!sess) return;
  clearInterval(sess.timer);
  const t = ctx.currentTime;
  sess.gain.gain.cancelScheduledValues(t);
  sess.gain.gain.setTargetAtTime(0.0001, t, fadeS / 3);
  const amb = sess.ambNodes;
  setTimeout(() => {
    amb.forEach((n) => { try { n.stop(); } catch { /* đã dừng */ } });
    try { sess.gain.disconnect(); } catch { /* bỏ qua */ }
  }, fadeS * 1000 + 250);
}

export function normalizeZone(zone) {
  const z = String(zone ?? "").trim().toLowerCase();
  if (ZONES[z] || BGM_STINGS.includes(z)) return z;
  return ZONE_ALIAS[z] ?? null;
}

/**
 * playBgm(zone) — phát/đổi BGM loop (crossfade 1.2s). Chưa unlock thì xếp
 * hàng, tự phát sau gesture đầu tiên. "thang"/"thua": sting một lần, duck
 * BGM hiện tại rồi khôi phục (không đổi zone loop). Trả zone chuẩn hoặc null.
 */
export function playBgm(zone) {
  const z = normalizeZone(zone);
  if (!z) return null;
  if (BGM_STINGS.includes(z)) {
    if (unlocked && ensureCtx()) playSting(z);
    return z;
  }
  if (z === currentZone && (session || !unlocked)) return z;
  currentZone = z;
  if (unlocked && ensureCtx()) {
    const old = session;
    session = startSession(z);
    endSession(old);
  }
  panelApi?.sync();
  return z;
}

export function stopBgm() {
  currentZone = null;
  endSession(session, 0.6);
  session = null;
  panelApi?.sync();
}

function playSting(kind) {
  const t = ctx.currentTime + 0.02;
  // duck BGM 2.2s
  if (bgmBus) {
    const target = settings.muted ? 0 : settings.bgmVol;
    bgmBus.gain.cancelScheduledValues(t);
    bgmBus.gain.setTargetAtTime(target * 0.25, t, 0.05);
    bgmBus.gain.setTargetAtTime(target, t + 2.0, 0.3);
  }
  if (kind === "thang") {
    [60, 64, 67, 72, 76, 79].forEach((m, i) => {
      pluck(sfxBus, m, t + i * 0.11, 0.9, 0.16);
      bell(sfxBus, m + 12, t + i * 0.11, 1.1, 0.05);
    });
    gong(sfxBus, t, 0.1);
    noiseHit(sfxBus, t + 0.55, { dur: 0.5, vol: 0.05, freq: 8000 }); // pháo giấy
  } else {
    [57, 55, 53, 50].forEach((m, i) => strings(sfxBus, m, t + i * 0.28, 0.85, 0.11));
    bell(sfxBus, 45, t + 1.1, 1.8, 0.14);
    kick(sfxBus, t, 0.3);
  }
}

// ------------------------------------------------------------------ volume/mute
export function setBgmVolume(v) {
  settings.bgmVol = clamp01(v); saveSettings(); applyVolumes(); panelApi?.sync();
  return settings.bgmVol;
}
export function setSfxVolume(v) {
  settings.sfxVol = clamp01(v); saveSettings(); applyVolumes(); panelApi?.sync();
  return settings.sfxVol;
}
export function toggleMute(force) {
  settings.muted = typeof force === "boolean" ? force : !settings.muted;
  saveSettings(); applyVolumes(0.12); panelApi?.sync();
  return settings.muted;
}

export function audioState() {
  return {
    ctxState: ctx ? ctx.state : "none",
    bgmZone: currentZone,
    bgmVol: settings.bgmVol,
    sfxVol: settings.sfxVol,
    muted: settings.muted,
    unlocked,
    sfxCount,
    bgmPlaying: !!session,
    zones: [...BGM_ZONES],
    sfxNames: [...SFX_NAMES],
  };
}

// ------------------------------------------------------------------ SE synth
function tone({ f = 440, f2 = null, t, dur = 0.15, type = "sine", vol = 0.18, dest = sfxBus }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
  const g = envGain(dest, t, vol, 0.005, dur);
  o.connect(g); o.start(t); o.stop(t + dur + 0.05);
}
const arp = (midis, t, gap, fn) => midis.forEach((m, i) => fn(m, t + i * gap));

const SFX = {
  click: (t) => { tone({ f: 1250, f2: 900, t, dur: 0.05, type: "triangle", vol: 0.14 }); noiseHit(sfxBus, t, { dur: 0.02, vol: 0.05, freq: 5000 }); },
  open: (t) => arp([72, 76, 79], t, 0.055, (m, tt) => pluck(sfxBus, m, tt, 0.35, 0.12)),
  close: (t) => arp([79, 76, 72], t, 0.055, (m, tt) => pluck(sfxBus, m, tt, 0.3, 0.1)),
  step: (t) => noiseHit(sfxBus, t, { dur: 0.07, vol: 0.1, type: "lowpass", freq: 700 }),
  "run-step": (t) => { noiseHit(sfxBus, t, { dur: 0.06, vol: 0.16, type: "lowpass", freq: 1000 }); kick(sfxBus, t, 0.12); },
  sell: (t) => { arp([76, 79, 84], t, 0.07, (m, tt) => bell(sfxBus, m, tt, 0.5, 0.1)); SFX.coin(t + 0.18); },
  coin: (t) => { tone({ f: 1976, t, dur: 0.09, vol: 0.13 }); tone({ f: 2637, t: t + 0.07, dur: 0.22, vol: 0.13 }); },
  cash: (t) => { noiseHit(sfxBus, t, { dur: 0.16, vol: 0.13, type: "bandpass", freq: 3200, q: 0.6 }); noiseHit(sfxBus, t + 0.13, { dur: 0.2, vol: 0.15, type: "bandpass", freq: 2600, q: 0.6 }); SFX.coin(t + 0.3); },
  quest: (t) => arp([67, 72, 76, 79], t, 0.1, (m, tt) => { pluck(sfxBus, m, tt, 0.7, 0.14); bell(sfxBus, m + 12, tt, 0.6, 0.04); }),
  levelup: (t) => { arp([60, 64, 67, 72, 76, 79, 84], t, 0.085, (m, tt) => pluck(sfxBus, m, tt, 0.9, 0.15)); gong(sfxBus, t + 0.5, 0.08); },
  hit: (t) => { kick(sfxBus, t, 0.5); noiseHit(sfxBus, t, { dur: 0.1, vol: 0.22, type: "bandpass", freq: 1100, q: 0.7 }); tone({ f: 220, f2: 90, t, dur: 0.12, type: "triangle", vol: 0.2 }); },
  kick: (t) => { tone({ f: 500, f2: 120, t, dur: 0.16, type: "sine", vol: 0.3 }); noiseHit(sfxBus, t + 0.03, { dur: 0.12, vol: 0.2, type: "lowpass", freq: 500 }); },
  combo: (t) => arp([72, 76, 79, 84, 88], t, 0.045, (m, tt) => tone({ f: midiHz(m), t: tt, dur: 0.14, type: "square", vol: 0.06 })),
  skill: (t) => { noiseHit(sfxBus, t, { dur: 0.35, vol: 0.16, type: "bandpass", freq: 700, q: 2 }); tone({ f: 300, f2: 1400, t, dur: 0.32, type: "sawtooth", vol: 0.05 }); },
  qinggong: (t) => { // khinh công: vút gió lên + chuông gió
    noiseHit(sfxBus, t, { dur: 0.55, vol: 0.13, type: "bandpass", freq: 1100, q: 1.4 });
    tone({ f: 500, f2: 1900, t, dur: 0.5, type: "sine", vol: 0.07 });
    bell(sfxBus, 91, t + 0.42, 0.7, 0.05);
  },
  jump: (t) => tone({ f: 320, f2: 760, t, dur: 0.18, type: "triangle", vol: 0.16 }),
  vehicle: (t) => { // đề máy + rồ ga
    tone({ f: 55, f2: 110, t, dur: 0.5, type: "sawtooth", vol: 0.12 });
    tone({ f: 110, f2: 165, t: t + 0.45, dur: 0.4, type: "sawtooth", vol: 0.1 });
    noiseHit(sfxBus, t, { dur: 0.8, vol: 0.05, type: "lowpass", freq: 600 });
  },
  horn: (t) => { for (const f of [370, 466]) tone({ f, t, dur: 0.38, type: "square", vol: 0.07 }); },
  pet: (t) => { tone({ f: 880, f2: 1320, t, dur: 0.12, vol: 0.12 }); tone({ f: 1175, f2: 1568, t: t + 0.13, dur: 0.16, vol: 0.12 }); },
  trade: (t) => { arp([72, 79], t, 0.09, (m, tt) => bell(sfxBus, m, tt, 0.45, 0.1)); SFX.cash(t + 0.2); },
  gift: (t) => arp([79, 84, 88, 91], t, 0.08, (m, tt) => bell(sfxBus, m, tt, 0.7, 0.09)),
  chat: (t) => { tone({ f: 1047, t, dur: 0.09, vol: 0.1 }); tone({ f: 1319, t: t + 0.09, dur: 0.14, vol: 0.1 }); },
  win: (t) => playSting("thang"),
  lose: (t) => playSting("thua"),
  error: (t) => { tone({ f: 196, t, dur: 0.16, type: "square", vol: 0.08 }); tone({ f: 165, t: t + 0.15, dur: 0.24, type: "square", vol: 0.08 }); },
  buy: (t) => { SFX.coin(t); arp([72, 76], t + 0.16, 0.07, (m, tt) => pluck(sfxBus, m, tt, 0.4, 0.12)); },
  eat: (t) => { for (let i = 0; i < 3; i++) noiseHit(sfxBus, t + i * 0.16, { dur: 0.09, vol: 0.16, type: "bandpass", freq: 500 + i * 120, q: 1 }); },
  fish: (t) => { noiseHit(sfxBus, t, { dur: 0.3, vol: 0.14, type: "lowpass", freq: 1200 }); tone({ f: 700, f2: 1500, t: t + 0.22, dur: 0.18, type: "triangle", vol: 0.12 }); SFX.coin(t + 0.42); },
  bell: (t) => { bell(sfxBus, 72, t, 2.2, 0.16); bell(sfxBus, 60, t, 2.6, 0.1); },
  firework: (t) => {
    tone({ f: 900, f2: 2400, t, dur: 0.45, type: "sine", vol: 0.05 });
    noiseHit(sfxBus, t + 0.48, { dur: 0.7, vol: 0.3, type: "lowpass", freq: 900 });
    for (let i = 0; i < 7; i++) noiseHit(sfxBus, t + 0.6 + Math.random() * 0.7, { dur: 0.05, vol: 0.07, freq: 6000 });
  },
  "rain-thunder": (t) => {
    noiseHit(sfxBus, t, { dur: 1.6, vol: 0.32, type: "lowpass", freq: 380 });
    noiseHit(sfxBus, t, { dur: 0.25, vol: 0.2, type: "bandpass", freq: 1600, q: 0.5 });
    noiseHit(sfxBus, t + 0.4, { dur: 2.2, vol: 0.16, type: "lowpass", freq: 240 });
  },
  unlock: (t) => { tone({ f: 1568, t, dur: 0.1, vol: 0.1 }); tone({ f: 2093, t: t + 0.09, dur: 0.28, vol: 0.11 }); noiseHit(sfxBus, t, { dur: 0.04, vol: 0.08, freq: 7000 }); },
  save: (t) => arp([72, 79, 84], t, 0.07, (m, tt) => bell(sfxBus, m, tt, 0.55, 0.09)),
};

/**
 * sfx(name) — phát hiệu ứng. Chưa unlock (chưa gesture) thì trả false,
 * không đếm. Tên lạ trả false. Thành công trả true và tăng sfxCount.
 */
export function sfx(name) {
  const key = SFX[name] ? name : SFX_ALIAS[String(name ?? "").toLowerCase()];
  if (!key || !SFX[key]) return false;
  if (!unlocked) return false; // chờ gesture đầu tiên (listener tự unlock)
  if (!ensureCtx()) return false;
  if (ctx.state !== "running") void ctx.resume().catch(() => {});
  try {
    SFX[key](ctx.currentTime + 0.01);
    sfxCount++;
    return true;
  } catch { return false; }
}

// ------------------------------------------------------------------ panel UI
/**
 * mountAudioPanel(container?) — nút 🔊 (44px, chạm tốt trên điện thoại) +
 * panel trượt volume BGM/SE + tắt/bật tiếng. Không truyền container: gắn
 * cố định góc dưới-phải body. Có container: gắn vào đó (position:relative
 * nếu chưa có). Gọi nhiều lần chỉ tạo một panel. Trả {el, destroy, sync}.
 */
export function mountAudioPanel(container) {
  if (typeof document === "undefined") return null;
  if (panelApi) return panelApi;
  const host = container ?? document.body;
  const fixed = !container;
  if (!fixed && getComputedStyle(host).position === "static") host.style.position = "relative";

  const wrap = document.createElement("div");
  wrap.className = "hangrong-audio-panel";
  wrap.style.cssText = fixed
    ? "position:fixed;right:12px;bottom:12px;z-index:9999;font-family:system-ui,sans-serif"
    : "position:absolute;right:8px;bottom:8px;z-index:50;font-family:system-ui,sans-serif";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.setAttribute("aria-label", "Âm thanh");
  btn.style.cssText = "width:44px;height:44px;border-radius:50%;border:2px solid #8a5a2b;"
    + "background:rgba(255,248,230,.95);font-size:20px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.35)";

  const panel = document.createElement("div");
  panel.style.cssText = "display:none;position:absolute;right:0;bottom:52px;width:216px;padding:12px;"
    + "border-radius:14px;background:rgba(38,26,16,.94);color:#ffe9c4;box-shadow:0 6px 24px rgba(0,0,0,.45);"
    + "border:1px solid #8a5a2b;font-size:14px";
  panel.innerHTML = `
    <div style="font-weight:700;margin-bottom:8px">🔊 Âm thanh</div>
    <label style="display:block;margin:8px 0 2px">Nhạc nền <span data-v="bgm"></span></label>
    <input data-r="bgm" type="range" min="0" max="100" step="1" style="width:100%;accent-color:#f5b942">
    <label style="display:block;margin:10px 0 2px">Hiệu ứng <span data-v="sfx"></span></label>
    <input data-r="sfx" type="range" min="0" max="100" step="1" style="width:100%;accent-color:#f5b942">
    <button data-r="mute" type="button" style="margin-top:12px;width:100%;min-height:40px;border-radius:10px;
      border:1px solid #8a5a2b;background:#5a3d1e;color:#ffe9c4;font-size:14px;cursor:pointer"></button>
    <div data-r="zone" style="margin-top:8px;font-size:12px;opacity:.8"></div>`;

  wrap.append(panel, btn);
  host.appendChild(wrap);

  const bgmRange = panel.querySelector('[data-r="bgm"]');
  const sfxRange = panel.querySelector('[data-r="sfx"]');
  const muteBtn = panel.querySelector('[data-r="mute"]');
  const zoneEl = panel.querySelector('[data-r="zone"]');

  const sync = () => {
    btn.textContent = settings.muted ? "🔇" : "🔊";
    bgmRange.value = String(Math.round(settings.bgmVol * 100));
    sfxRange.value = String(Math.round(settings.sfxVol * 100));
    panel.querySelector('[data-v="bgm"]').textContent = `${Math.round(settings.bgmVol * 100)}%`;
    panel.querySelector('[data-v="sfx"]').textContent = `${Math.round(settings.sfxVol * 100)}%`;
    muteBtn.textContent = settings.muted ? "Bật tiếng" : "Tắt tiếng";
    zoneEl.textContent = currentZone ? `Nhạc: ${currentZone}` : "Nhạc: chưa phát";
  };
  btn.addEventListener("click", () => {
    initAudio();
    panel.style.display = panel.style.display === "none" ? "block" : "none";
    sync();
    if (panel.style.display === "block") sfx("open");
  });
  bgmRange.addEventListener("input", () => setBgmVolume(Number(bgmRange.value) / 100));
  sfxRange.addEventListener("input", () => setSfxVolume(Number(sfxRange.value) / 100));
  sfxRange.addEventListener("change", () => sfx("coin")); // nghe thử mức SE
  muteBtn.addEventListener("click", () => { toggleMute(); if (!settings.muted) sfx("unlock"); });

  panelApi = {
    el: wrap,
    sync,
    destroy() { wrap.remove(); panelApi = null; },
  };
  sync();
  return panelApi;
}

export default {
  initAudio, playBgm, stopBgm, sfx, setBgmVolume, setSfxVolume,
  toggleMute, audioState, mountAudioPanel, normalizeZone, BGM_ZONES, BGM_STINGS, SFX_NAMES,
};
