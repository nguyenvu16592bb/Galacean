/**
 * core/audio.ts — Âm thanh WebAudio tự sinh: ting bán hàng, rao, phạt,
 * nhạc nền procedural nhẹ (giai điệu pentatonic lặp), tắt/bật được.
 */
export class GameAudio {
    constructor() {
        this.ctx = null;
        this.master = null;
        this.musicTimer = 0;
        this.enabled = true;
        this.musicOn = false;
    }
    ensure() {
        if (!this.enabled)
            return null;
        try {
            if (!this.ctx) {
                const AC = window.AudioContext || window.webkitAudioContext;
                this.ctx = new AC();
                this.master = this.ctx.createGain();
                this.master.gain.value = 0.5;
                this.master.connect(this.ctx.destination);
            }
            if (this.ctx.state === "suspended")
                void this.ctx.resume();
            return this.ctx;
        }
        catch {
            return null;
        }
    }
    tone(freq, dur, type, vol, delay = 0, slideTo) {
        const ctx = this.ensure();
        if (!ctx || !this.master)
            return;
        const t0 = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t0);
        if (slideTo)
            osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
        gain.gain.setValueAtTime(vol, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        osc.connect(gain).connect(this.master);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
    }
    ting() { this.tone(1568, 0.16, "sine", 0.22); this.tone(2093, 0.22, "sine", 0.16, 0.06); }
    coin() { this.tone(988, 0.1, "square", 0.06); this.tone(1319, 0.18, "square", 0.06, 0.07); }
    rao() { this.tone(660, 0.16, "sawtooth", 0.07); this.tone(880, 0.2, "sawtooth", 0.07, 0.15); this.tone(660, 0.26, "sawtooth", 0.07, 0.32); }
    fine() { this.tone(392, 0.25, "square", 0.09); this.tone(311, 0.35, "square", 0.09, 0.2); }
    happy() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, "triangle", 0.14, i * 0.09)); }
    sad() { [440, 392, 330].forEach((f, i) => this.tone(f, 0.24, "triangle", 0.12, i * 0.14)); }
    pop() { this.tone(740, 0.08, "sine", 0.12, 0, 1180); }
    hit() { this.tone(180, 0.12, "square", 0.1, 0, 90); }
    whistle() { this.tone(2200, 0.3, "sine", 0.08, 0, 2600); this.tone(2200, 0.25, "sine", 0.08, 0.35, 2600); }
    setMusic(on) {
        this.musicOn = on;
        window.clearInterval(this.musicTimer);
        if (!on)
            return;
        const scale = [523.25, 587.33, 659.25, 783.99, 880, 783.99, 659.25, 587.33];
        let i = 0;
        const play = () => {
            if (!this.musicOn)
                return;
            this.tone(scale[i % scale.length], 0.5, "triangle", 0.045);
            if (i % 4 === 0)
                this.tone(scale[i % scale.length] / 2, 1.1, "sine", 0.05);
            i++;
        };
        play();
        this.musicTimer = window.setInterval(play, 460);
    }
}
export const audio = new GameAudio();
/** Rung haptic nếu thiết bị hỗ trợ. */
export function haptic(ms) {
    try {
        if ("vibrate" in navigator)
            navigator.vibrate(ms);
    }
    catch { /* bỏ qua */ }
}
