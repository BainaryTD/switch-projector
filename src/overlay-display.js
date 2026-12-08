// On-screen overlays on the projector (display window): text / lower third and the
// countdown or clock. The control panel owns the state and sends all of it each time
// (OVERLAY_TEXT / OVERLAY_TIMER); this window only draws. Overlays sit above the media,
// the fade-to-black layer and Standby (z 11, so a countdown can run on the empty screen)
// and below the lucky wheel (z 12). Standby in the control panel switches them off.
import { timerText, timeIsUp } from './components/Overlay.js';

const api = window.electronAPI;
const $ = id => document.getElementById(id);
const textBox = $('overlayText');
const textMain = $('overlayTextMain');
const textSub = $('overlayTextSub');
const timerBox = $('overlayTimer');
const timerLabel = $('overlayTimerLabel');
const timerDigits = $('overlayTimerDigits');

let timer = null;
let tick = 0;

api.onOverlayText(state => {
    const s = state || {};
    textMain.textContent = s.main || '';
    textSub.textContent = s.sub || '';
    textSub.style.display = s.sub ? '' : 'none';
    textBox.dataset.position = s.position === 'center' ? 'center' : 'lower';
    textBox.classList.toggle('is-on', Boolean(s.visible && (s.main || s.sub)));
});

function drawTimer() {
    if (!timer) return;
    const now = Date.now();
    timerDigits.textContent = timerText(timer, now);
    timerBox.classList.toggle('is-done', timeIsUp(timer, now));
}

api.onOverlayTimer(state => {
    timer = state || null;
    clearInterval(tick);
    const on = Boolean(timer && timer.visible);
    timerBox.classList.toggle('is-on', on);
    if (!timer) return;
    timerBox.dataset.position = timer.position === 'corner' ? 'corner' : 'full';
    timerLabel.textContent = timer.label || '';
    timerLabel.style.display = timer.label ? '' : 'none';
    drawTimer();
    if (on) tick = setInterval(drawTimer, 200);
});
