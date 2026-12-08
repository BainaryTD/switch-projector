// Helpers for the on-screen overlays (countdown / clock) and the audio meter.
// Pure functions (no DOM) so they can be unit-tested.
//
// Timer state (control panel -> projector):
//   { visible, mode: 'countdown' | 'clock', label, position: 'full' | 'corner',
//     running, endAt (ms timestamp while running), remaining (ms while paused) }
// Text state: { visible, main, sub, position: 'lower' | 'center' }
const pad2 = n => String(n).padStart(2, '0');

// 125000 -> "02:05", 3725000 -> "1:02:05" (rounded up, so 00:00 only when time is up)
export function formatDuration(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

export function remainingMs(timer, now) {
    if (!timer || timer.mode !== 'countdown') return 0;
    return Math.max(0, timer.running ? timer.endAt - now : timer.remaining || 0);
}

export const clockText = date => `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;

export function timerText(timer, now) {
    return timer && timer.mode === 'clock' ? clockText(new Date(now)) : formatDuration(remainingMs(timer, now));
}

export const timeIsUp = (timer, now) => Boolean(timer && timer.mode === 'countdown' && timer.running && remainingMs(timer, now) === 0);

// Audio meter (OBS mixer style): -60 dBFS .. 0 dBFS across the bar.
export const METER_MIN_DB = -60;
export function dbToPercent(db) {
    if (!Number.isFinite(db)) return 0;
    return Math.max(0, Math.min(100, ((db - METER_MIN_DB) / -METER_MIN_DB) * 100));
}

export function peakDb(samples) {
    let peak = 0;
    for (const s of samples) {
        const a = Math.abs(s);
        if (a > peak) peak = a;
    }
    return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}
