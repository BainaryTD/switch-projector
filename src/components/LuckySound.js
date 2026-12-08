// Lucky draw sounds. Built-in sounds are synthesized with Web Audio (no files, no
// licensing): a "tick" for every slice passing the pointer and a short fanfare for
// the winner. A chosen audio file replaces the built-in sound; if it cannot be
// played (moved/deleted/unsupported) the built-in sound is used instead.
export function toFileUrl(filePath) {
    const p = String(filePath).replace(/\\/g, '/');
    const encode = s => encodeURI(s).replace(/#/g, '%23').replace(/\?/g, '%3F');
    if (p.startsWith('//')) return `file:${encode(p)}`;
    return `file://${encode(p.startsWith('/') ? p : `/${p}`)}`;
}

export class LuckySound {
    constructor() {
        this.ctx = null;
        this.out = null;
        this.lastTick = 0;
        this.spinAudio = null;
        this.winAudio = null;
        this.spinFileActive = false;
    }

    context() {
        if (!this.ctx) {
            this.ctx = new AudioContext();
            this.out = this.ctx.createGain();
            this.out.gain.value = 0.8;
            this.out.connect(this.ctx.destination);
        }
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return this.ctx;
    }

    tick() {
        const now = performance.now();
        if (now - this.lastTick < 45) return; // many slices pass per second at full speed
        this.lastTick = now;
        const ctx = this.context();
        const t = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1500, t);
        osc.frequency.exponentialRampToValueAtTime(650, t + 0.035);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.4, t + 0.003);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
        osc.connect(gain).connect(this.out);
        osc.start(t);
        osc.stop(t + 0.07);
    }

    fanfare() {
        const ctx = this.context();
        const t0 = ctx.currentTime + 0.02;
        const note = (freq, start, dur, type, vol) => {
            const osc = ctx.createOscillator();
            const filter = ctx.createBiquadFilter();
            const gain = ctx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(freq, start);
            filter.type = 'lowpass';
            filter.frequency.value = 3200;
            gain.gain.setValueAtTime(0.0001, start);
            gain.gain.exponentialRampToValueAtTime(vol, start + 0.015);
            gain.gain.setValueAtTime(vol, start + dur * 0.6);
            gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
            osc.connect(filter).connect(gain).connect(this.out);
            osc.start(start);
            osc.stop(start + dur + 0.05);
        };
        [523.25, 659.25, 783.99].forEach((f, i) => note(f, t0 + i * 0.11, 0.15, 'square', 0.16));
        note(1046.5, t0 + 0.33, 0.24, 'square', 0.18);
        [523.25, 659.25, 783.99, 1046.5].forEach(f => note(f, t0 + 0.62, 1.2, 'sawtooth', 0.07));
    }

    // Spin sound: a chosen file loops while the wheel turns; otherwise ticks are used.
    startSpin(filePath) {
        this.stopSpin(true);
        this.spinFileActive = false;
        if (!filePath) return;
        const audio = new Audio(toFileUrl(filePath));
        audio.loop = true;
        this.spinAudio = audio;
        this.spinFileActive = true;
        const fallback = () => { if (this.spinAudio === audio) this.spinFileActive = false; };
        audio.addEventListener('error', fallback);
        audio.play().catch(fallback);
    }

    stopSpin(now = false) {
        const audio = this.spinAudio;
        this.spinAudio = null;
        this.spinFileActive = false;
        if (!audio) return;
        if (now) { audio.pause(); return; }
        const start = audio.volume;
        const steps = 8;
        let i = 0;
        const timer = setInterval(() => {
            i++;
            audio.volume = Math.max(0, start * (1 - i / steps));
            if (i >= steps) { clearInterval(timer); audio.pause(); }
        }, 30);
    }

    win(filePath) {
        if (this.winAudio) this.winAudio.pause();
        this.winAudio = null;
        if (!filePath) { this.fanfare(); return; }
        const audio = new Audio(toFileUrl(filePath));
        this.winAudio = audio;
        let fell = false;
        const fallback = () => { if (!fell) { fell = true; this.fanfare(); } };
        audio.addEventListener('error', fallback);
        audio.play().catch(fallback);
    }

    stopAll() {
        this.stopSpin(true);
        if (this.winAudio) this.winAudio.pause();
        this.winAudio = null;
    }
}
