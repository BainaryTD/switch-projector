// Lucky draw wheel on the projector (display window).
// The control panel picks the winner; this window only animates the wheel so that it
// stops on that winner, plays the sounds and reports back with LUCKY_DONE.
// The wheel sits above the Hold screen (z-index 12) and hides on Hold or Go Live.
import { LuckySound } from './components/LuckySound.js';
import { LuckyWheel, COLORS } from './components/LuckyWheel.js';

const api = window.electronAPI;
const $ = id => document.getElementById(id);
const screenEl = $('luckyScreen');
const confettiCanvas = $('luckyConfetti');
const bannerEl = $('luckyBanner');
const labelEl = $('luckyLabel');
const nameEl = $('luckyName');
const subEl = $('luckySub');
const pointerEl = $('luckyPointer');

const TAU = Math.PI * 2;
const FONT = '"Leelawadee UI", "Leelawadee", Tahoma, sans-serif';
const sound = new LuckySound();
const measure = document.createElement('canvas').getContext('2d');

let mode = 'idle'; // idle | spinning | winner
let visible = false;
let raf = 0;
let lastFrame = 0;
let current = null; // the running spin: { id, sounds, prize }
let prize = ''; // name of the prize being drawn ('' = none named)
let bannerHeight = 160;
let confetti = [];
let confettiDrawn = false;

const sanitize = list => (Array.isArray(list) ? list : [])
    .filter(p => p && typeof p.name === 'string' && p.name)
    .map(p => ({ name: p.name, dept: typeof p.dept === 'string' ? p.dept : '' }));
const prizeOf = state => (state && typeof state.prize === 'string' ? state.prize.trim().slice(0, 120) : '');

const wheel = new LuckyWheel($('luckyWheel'), {
    onIndex: (index, moving) => {
        if (moving && !sound.spinFileActive) sound.tick();
        showPerson(wheel.names[index]);
    },
    onDone: (winner, landed) => finishSpin(winner, landed)
});

function layout() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    bannerHeight = Math.max(140, Math.round(H * 0.22));
    bannerEl.style.height = `${bannerHeight}px`;
    const pointer = Math.round(Math.max(34, H * 0.055));
    pointerEl.style.setProperty('--ph', `${pointer}px`);
    wheel.resize(Math.floor(Math.max(200, Math.min(W * 0.86, H - bannerHeight - pointer * 0.45 - H * 0.07))));
    confettiCanvas.width = Math.round(W * dpr);
    confettiCanvas.height = Math.round(H * dpr);
    fitName();
}

function fitName() {
    const text = nameEl.textContent;
    const max = bannerEl.clientWidth * 0.92;
    let size = Math.round(bannerHeight * (mode === 'idle' ? (prize ? 0.36 : 0.28) : 0.44));
    measure.font = `700 ${size}px ${FONT}`;
    const width = measure.measureText(text).width;
    if (width > max && width > 0) size = Math.floor((size * max) / width);
    nameEl.style.fontSize = `${size}px`;
}

function showPerson(person) {
    nameEl.textContent = person ? person.name : '';
    subEl.textContent = person ? person.dept : '';
    fitName();
}

function setBanner(kind, person) {
    mode = kind;
    wheel.idle = kind === 'idle';
    bannerEl.classList.toggle('is-winner', kind === 'winner');
    if (kind === 'idle') {
        // With a prize: the prize is the big line and the head count goes underneath.
        const n = wheel.names.length;
        const count = n ? `ผู้มีสิทธิ์ลุ้น ${n.toLocaleString('th-TH')} คน` : 'ยังไม่มีผู้ลงทะเบียน';
        labelEl.textContent = 'พร้อมจับรางวัล';
        nameEl.textContent = prize || count;
        subEl.textContent = prize ? count : '';
        fitName();
    } else if (kind === 'spinning') {
        labelEl.textContent = prize ? `กำลังสุ่ม… · ${prize}` : 'กำลังสุ่ม…';
    } else {
        labelEl.textContent = prize ? `🎉 ผู้ได้รับ ${prize} 🎉` : '🎉 ขอแสดงความยินดี 🎉';
        showPerson(person);
    }
}

function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    wheel.tick(now);
    stepConfetti(dt);
}

function startSpin(payload) {
    const list = sanitize(payload && payload.names);
    const winner = payload && payload.winner;
    if (!list.length || !Number.isInteger(winner) || winner < 0 || winner >= list.length) return;
    show();
    confetti = [];
    wheel.setNames(list);
    wheel.spin({ winner, duration: payload.duration, offset: payload.offset });
    prize = prizeOf(payload);
    current = { id: payload.id, sounds: payload.sounds || {} };
    setBanner('spinning');
    sound.startSpin(current.sounds.spin);
}

function finishSpin(winner, landed) {
    const done = current || { id: null, sounds: {} };
    current = null;
    sound.stopSpin();
    sound.win(done.sounds.win);
    setBanner('winner', wheel.names[winner]);
    startConfetti();
    api.luckyDone({ id: done.id, winner, landed });
}

function startConfetti() {
    const W = confettiCanvas.width;
    const H = confettiCanvas.height;
    const dpr = window.devicePixelRatio || 1;
    confetti = Array.from({ length: 220 }, () => ({
        x: Math.random() * W,
        y: -Math.random() * H * 0.5,
        vx: (Math.random() - 0.5) * W * 0.12,
        vy: H * (0.12 + Math.random() * 0.2),
        w: (8 + Math.random() * 10) * dpr,
        h: (5 + Math.random() * 6) * dpr,
        rot: Math.random() * TAU,
        vr: (Math.random() - 0.5) * 10,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        life: 4 + Math.random() * 1.5
    }));
}

function stepConfetti(dt) {
    if (!confetti.length && !confettiDrawn) return;
    const g = confettiCanvas.getContext('2d');
    const H = confettiCanvas.height;
    g.clearRect(0, 0, confettiCanvas.width, H);
    for (const p of confetti) {
        p.vy += H * 0.18 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.life -= dt;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.globalAlpha = Math.min(1, p.life);
        g.fillStyle = p.color;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        g.restore();
    }
    confetti = confetti.filter(p => p.life > 0 && p.y < H + 40);
    confettiDrawn = confetti.length > 0;
}

function show() {
    if (visible) return;
    visible = true;
    screenEl.style.display = 'flex';
    layout();
    lastFrame = 0;
    wheel.resetClock();
    raf = requestAnimationFrame(frame);
}

function hide() {
    wheel.cancel();
    current = null;
    confetti = [];
    sound.stopAll();
    if (!visible) return;
    visible = false;
    screenEl.style.display = 'none';
    cancelAnimationFrame(raf);
    stepConfetti(0);
    mode = 'idle';
}

api.onLuckyShow(state => {
    wheel.cancel();
    current = null;
    confetti = [];
    sound.stopAll();
    show();
    wheel.setNames(sanitize(state && state.names));
    prize = prizeOf(state);
    setBanner('idle');
});

// Registration or prize changes while the wheel is on screen. Ignored during a spin or while a
// winner is shown (the next spin brings the current list anyway).
api.onLuckyUpdate(state => {
    if (mode !== 'idle' || wheel.spinning) return;
    wheel.setNames(sanitize(state && state.names));
    prize = prizeOf(state);
    setBanner('idle');
});

api.onLuckySpin(startSpin);
api.onShowHold(hide);
api.onPlayNow(hide);
window.addEventListener('resize', () => { if (visible) layout(); });
