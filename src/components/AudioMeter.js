// Audio level meter (OBS mixer style) for the sound that goes out.
// Video/audio files are heard from the control window's live player (the projector's copy
// is muted), so that element is measured. YouTube plays inside a cross-origin frame on
// the projector and cannot be measured; the meter says so.
import { dbToPercent, peakDb } from './Overlay.js';

const DECAY_DB_PER_S = 24;  // how fast the bar falls back (OBS "fast" ~ 23.5 dB/s)
const PEAK_HOLD_MS = 1500;

export function setupAudioMeter({ video, meter, fill, peak, readout, note }) {
    let ctx = null;
    let analyser = null;
    let buffer = null;
    let level = -Infinity;
    let peakLevel = -Infinity;
    let peakAt = 0;
    let last = 0;
    let youtube = false;

    // Created on first play: an AudioContext made before any sound may start suspended.
    // createMediaElementSource can run only once per element; from then on the element's
    // sound goes through the context, so it must stay connected to the speakers.
    function connect() {
        if (!ctx) {
            try {
                ctx = new AudioContext();
                const source = ctx.createMediaElementSource(video);
                analyser = ctx.createAnalyser();
                analyser.fftSize = 2048;
                buffer = new Float32Array(analyser.fftSize);
                source.connect(analyser);
                source.connect(ctx.destination);
            } catch (e) {
                console.warn('Audio meter unavailable:', e);
                ctx = null;
                analyser = null;
                return;
            }
        }
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    }
    video.addEventListener('play', connect);

    function draw(now) {
        const dt = last ? (now - last) / 1000 : 0;
        last = now;
        let current = -Infinity;
        if (analyser && !youtube) {
            analyser.getFloatTimeDomainData(buffer);
            current = peakDb(buffer);
        }
        level = Math.max(current, Number.isFinite(level) ? level - DECAY_DB_PER_S * dt : -Infinity);
        if (level < -60) level = -Infinity;
        if (level >= peakLevel || now - peakAt > PEAK_HOLD_MS) {
            peakLevel = level;
            peakAt = now;
        }
        const pct = dbToPercent(level);
        fill.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
        const peakPct = dbToPercent(peakLevel);
        peak.style.left = `calc(${peakPct}% - 1px)`;
        peak.style.display = peakPct > 0 ? '' : 'none';
        readout.textContent = youtube ? '— dB' : Number.isFinite(level) ? `${level.toFixed(1)} dB` : '-∞ dB';
        requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);

    return {
        // YouTube is live: no level to show
        setYouTube(on) {
            youtube = Boolean(on);
            meter.classList.toggle('is-unavailable', youtube);
            note.hidden = !youtube;
        }
    };
}
