// Prize wheel drawing + spin animation, shared by the projector (display window) and
// the live preview in the control panel. The pointer sits under the wheel, pointing up.
// The owner runs requestAnimationFrame and calls tick(now) every frame.
const TAU = Math.PI * 2;
export const POINTER = Math.PI / 2;
export const COLORS = ['#e63946', '#f4a261', '#e9c46a', '#2a9d8f', '#457b9d', '#9b5de5', '#f15bb5', '#00bbf9', '#06d6a0', '#fb8500'];
const mod = (a, m) => ((a % m) + m) % m;

export function colorFor(i, n) {
    let c = i % COLORS.length;
    if (n > 1 && i === n - 1) {
        // the last slice touches the first one: avoid two equal colours side by side
        while (c === 0 || c === (n - 2) % COLORS.length) c = (c + 1) % COLORS.length;
    }
    return COLORS[c];
}

// Where inside the winner's slice the wheel stops (visual only, ±35% of a slice).
export const randomOffset = () => (Math.random() - 0.5) * 0.7;

export class LuckyWheel {
    constructor(canvas, { onIndex = () => {}, onDone = () => {}, idleSpeed = 0.12, bulbs = 28 } = {}) {
        this.canvas = canvas;
        this.onIndex = onIndex;
        this.onDone = onDone;
        this.idleSpeed = idleSpeed;
        this.bulbs = bulbs;
        this.names = [];
        this.angle = 0;
        this.idle = true;
        this.spinState = null;
        this.image = null;
        this.lastIndex = -1;
        this.lastTime = 0;
    }

    get spinning() { return Boolean(this.spinState); }

    resize(cssSize) {
        const dpr = window.devicePixelRatio || 1;
        this.canvas.style.width = `${cssSize}px`;
        this.canvas.style.height = `${cssSize}px`;
        this.canvas.width = this.canvas.height = Math.max(1, Math.round(cssSize * dpr));
        this.render();
    }

    setNames(names) {
        this.names = names;
        this.render();
    }

    // Slices + rim, drawn once per name list; rotated as an image every frame.
    render() {
        const px = this.canvas.width;
        if (!px) return;
        const img = document.createElement('canvas');
        img.width = img.height = px;
        const g = img.getContext('2d');
        const r = px / 2;
        const inner = r * 0.93;
        g.translate(r, r);
        const rim = g.createLinearGradient(-r, -r, r, r);
        rim.addColorStop(0, '#ffe8a3');
        rim.addColorStop(0.5, '#c9932b');
        rim.addColorStop(1, '#ffe08a');
        g.beginPath();
        g.arc(0, 0, r, 0, TAU);
        g.fillStyle = rim;
        g.fill();
        const n = this.names.length;
        if (!n) {
            g.beginPath();
            g.arc(0, 0, inner, 0, TAU);
            g.fillStyle = '#334155';
            g.fill();
        } else {
            const w = TAU / n;
            for (let i = 0; i < n; i++) {
                g.beginPath();
                g.moveTo(0, 0);
                g.arc(0, 0, inner, i * w, (i + 1) * w + (n > 1 ? 0.003 : 0));
                g.closePath();
                g.fillStyle = colorFor(i, n);
                g.fill();
            }
            if (w > 0.06) {
                g.strokeStyle = 'rgba(255,255,255,0.55)';
                g.lineWidth = Math.max(1, px * 0.0025);
                for (let i = 0; i < n; i++) {
                    g.beginPath();
                    g.moveTo(0, 0);
                    g.lineTo(Math.cos(i * w) * inner, Math.sin(i * w) * inner);
                    g.stroke();
                }
            }
        }
        const shade = g.createRadialGradient(0, 0, inner * 0.2, 0, 0, inner);
        shade.addColorStop(0, 'rgba(255,255,255,0.18)');
        shade.addColorStop(0.7, 'rgba(255,255,255,0)');
        shade.addColorStop(1, 'rgba(0,0,0,0.28)');
        g.beginPath();
        g.arc(0, 0, inner, 0, TAU);
        g.fillStyle = shade;
        g.fill();
        this.image = img;
        this.draw(0);
    }

    indexAtPointer() {
        const n = this.names.length;
        if (!n) return -1;
        return Math.min(n - 1, Math.floor(mod(POINTER - this.angle, TAU) / (TAU / n)));
    }

    // Start a spin that ends on names[winner]. Returns false for an invalid request.
    spin({ winner, duration, offset }) {
        const n = this.names.length;
        if (!n || !Number.isInteger(winner) || winner < 0 || winner >= n) return false;
        const time = Math.max(1000, Number(duration) || 6000);
        const off = Number.isFinite(offset) && Math.abs(offset) <= 0.45 ? offset : randomOffset();
        const target = (winner + 0.5 + off) * (TAU / n);
        const minimum = this.angle + TAU * Math.max(4, Math.round(time / 1000));
        let to = POINTER - target;
        to += TAU * Math.ceil((minimum - to) / TAU);
        this.spinState = { from: this.angle, to, start: performance.now(), duration: time, winner };
        this.lastIndex = -1;
        this.idle = false;
        return true;
    }

    cancel() { this.spinState = null; }
    resetClock() { this.lastTime = 0; }

    tick(now) {
        const dt = this.lastTime ? Math.min(0.1, (now - this.lastTime) / 1000) : 0;
        this.lastTime = now;
        const s = this.spinState;
        if (s) {
            const t = Math.min(1, (now - s.start) / s.duration);
            this.angle = s.from + (s.to - s.from) * (1 - Math.pow(1 - t, 4));
            const index = this.indexAtPointer();
            if (index !== this.lastIndex) {
                this.lastIndex = index;
                this.onIndex(index, t < 1);
            }
            if (t >= 1) {
                this.spinState = null;
                this.angle = mod(this.angle, TAU);
                this.onDone(s.winner, this.indexAtPointer());
            }
        } else if (this.idle && this.names.length) {
            this.angle = mod(this.angle + dt * this.idleSpeed, TAU);
        }
        this.draw(now);
    }

    draw(now) {
        const px = this.canvas.width;
        if (!px) return;
        const g = this.canvas.getContext('2d');
        const r = px / 2;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, px, px);
        g.translate(r, r);
        if (this.image) {
            g.save();
            g.rotate(this.angle);
            g.drawImage(this.image, -r, -r, px, px);
            g.restore();
        }
        // Rim lights (fixed, blinking faster while spinning)
        const ring = r * 0.965;
        const phase = Math.floor(now / (this.spinState ? 90 : 500)) % 2;
        for (let k = 0; k < this.bulbs; k++) {
            const a = (k / this.bulbs) * TAU;
            g.beginPath();
            g.arc(Math.cos(a) * ring, Math.sin(a) * ring, r * 0.017, 0, TAU);
            g.fillStyle = k % 2 === phase ? '#fffbe6' : '#9a6b12';
            g.fill();
        }
        // Hub
        const hub = r * 0.14;
        const hubFill = g.createRadialGradient(-hub * 0.3, -hub * 0.3, hub * 0.1, 0, 0, hub);
        hubFill.addColorStop(0, '#fff3c4');
        hubFill.addColorStop(1, '#c08a1e');
        g.beginPath();
        g.arc(0, 0, hub, 0, TAU);
        g.fillStyle = hubFill;
        g.fill();
        g.lineWidth = Math.max(2, px * 0.006);
        g.strokeStyle = '#fff7da';
        g.stroke();
        g.font = `${Math.round(hub * 1.05)}px "Segoe UI Emoji", sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('🎁', 0, hub * 0.08);
    }
}
