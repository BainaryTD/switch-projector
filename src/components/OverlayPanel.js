// Control-panel side of the on-screen overlays: text / lower third and countdown / clock.
// This panel owns the state and sends all of it to the projector each time it changes
// (OVERLAY_TEXT / OVERLAY_TIMER). The fields are drafts: nothing on the projector changes
// until a button is pressed. Field values are kept between runs (projector.overlays.v1);
// what is on screen is not (the app always starts with the overlays off).
import { timerText, timeIsUp } from './Overlay.js';

const STORAGE_KEY = 'projector.overlays.v1';
const load = () => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; }
    catch { return {}; }
};

export function setupOverlayPanel() {
    const api = window.electronAPI;
    const $ = id => document.getElementById(id);
    const saved = load();
    const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify({
        textMain: $('ovTextMain').value,
        textSub: $('ovTextSub').value,
        textPosition: draft.textPosition,
        timerMode: draft.timerMode,
        timerPosition: draft.timerPosition,
        minutes: $('ovMinutes').value,
        seconds: $('ovSeconds').value,
        countdownLabel: draft.labels.countdown,
        clockLabel: draft.labels.clock
    }));

    const draft = {
        textPosition: saved.textPosition === 'center' ? 'center' : 'lower',
        timerMode: saved.timerMode === 'clock' ? 'clock' : 'countdown',
        timerPosition: saved.timerPosition === 'corner' ? 'corner' : 'full',
        // the text above the digits is kept per mode ("เริ่มงานใน" is not for the clock)
        labels: { countdown: saved.countdownLabel || '', clock: saved.clockLabel || '' }
    };
    const LABEL_HINT = { countdown: 'เช่น เริ่มงานใน', clock: 'เช่น เวลาขณะนี้' };
    const showLabelField = () => {
        $('ovTimerLabel').value = draft.labels[draft.timerMode];
        $('ovTimerLabel').placeholder = LABEL_HINT[draft.timerMode];
    };
    $('ovTextMain').value = saved.textMain || '';
    $('ovTextSub').value = saved.textSub || '';
    $('ovMinutes').value = saved.minutes ?? '10';
    $('ovSeconds').value = saved.seconds ?? '0';
    showLabelField();

    // ----- Segmented buttons (position / mode) -----
    function segment(groupId, key, attr, after) {
        const buttons = [...$(groupId).querySelectorAll('button')];
        const paint = () => buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset[attr] === draft[key])));
        buttons.forEach(b => b.addEventListener('click', () => {
            draft[key] = b.dataset[attr];
            paint();
            save();
            if (after) after();
            refresh();
        }));
        paint();
    }

    // ----- Text / lower third -----
    let text = { visible: false, main: '', sub: '', position: 'lower' };
    const sendText = () => api.overlayText({ ...text });
    const textDraft = () => ({ main: $('ovTextMain').value.trim(), sub: $('ovTextSub').value.trim(), position: draft.textPosition });
    function showText() {
        const d = textDraft();
        if (!d.main && !d.sub) {
            $('ovTextMain').focus();
            return;
        }
        text = { visible: true, ...d };
        sendText();
        refresh();
    }
    function hideText() {
        if (!text.visible) return;
        text = { ...text, visible: false };
        sendText();
        refresh();
    }

    // ----- Countdown / clock -----
    // remaining/endAt in ms; "fresh" = set but not started since the last reset, so the
    // time fields still decide the starting time.
    let timer = { visible: false, mode: 'countdown', label: '', position: 'full', running: false, endAt: 0, remaining: 0 };
    let fresh = true;
    const presetMs = () => {
        const m = Math.max(0, Math.min(999, parseInt($('ovMinutes').value, 10) || 0));
        const s = Math.max(0, Math.min(59, parseInt($('ovSeconds').value, 10) || 0));
        return (m * 60 + s) * 1000;
    };
    const sendTimer = () => api.overlayTimer({ ...timer });
    const applyTimerDraft = () => {
        timer.mode = draft.timerMode;
        timer.position = draft.timerPosition;
        draft.labels[draft.timerMode] = $('ovTimerLabel').value;
        timer.label = draft.labels[draft.timerMode].trim();
        if (fresh && !timer.running) timer.remaining = presetMs();
    };
    function showTimer() {
        applyTimerDraft();
        timer.visible = true;
        sendTimer();
        refresh();
    }
    function hideTimer() {
        if (!timer.visible) return;
        timer.visible = false;
        sendTimer();
        refresh();
    }
    function startPause() {
        if (draft.timerMode !== 'countdown') return;
        const now = Date.now();
        if (timer.running) {
            timer.remaining = Math.max(0, timer.endAt - now);
            timer.running = false;
        } else {
            timer.mode = 'countdown';
            if (fresh) timer.remaining = presetMs();
            if (timer.remaining <= 0) return;
            timer.endAt = now + timer.remaining;
            timer.running = true;
            fresh = false;
        }
        if (timer.visible) sendTimer();
        refresh();
    }
    function resetTimer() {
        timer.running = false;
        timer.remaining = presetMs();
        fresh = true;
        if (timer.visible) sendTimer();
        refresh();
    }

    // ----- Screen state in the panel -----
    function refresh() {
        const shownText = text.visible;
        $('ovTextBadge').hidden = !shownText;
        $('btnTextShow').textContent = shownText ? 'อัปเดตบนจอ' : 'แสดงบนจอ';
        $('btnTextHide').disabled = !shownText;

        const countdown = draft.timerMode === 'countdown';
        $('ovCountdownRow').hidden = !countdown;
        $('btnTimerStart').hidden = !countdown;
        $('btnTimerReset').hidden = !countdown;
        $('ovTimerBadge').hidden = !timer.visible;
        $('btnTimerShow').textContent = timer.visible ? 'อัปเดตบนจอ' : 'แสดงบนจอ';
        $('btnTimerHide').disabled = !timer.visible;
        $('btnTimerStart').textContent = timer.running ? '⏸ หยุดชั่วคราว' : '▶ เริ่มนับ';
        drawReadout();
    }
    function drawReadout() {
        const now = Date.now();
        const view = draft.timerMode === 'clock'
            ? { mode: 'clock' }
            : { ...timer, mode: 'countdown', remaining: fresh && !timer.running ? presetMs() : timer.remaining };
        $('ovTimerReadout').textContent = timerText(view, now);
        $('ovTimerReadout').classList.toggle('is-done', timeIsUp(view, now));
    }
    setInterval(drawReadout, 250);

    segment('ovTextPos', 'textPosition', 'pos');
    segment('ovTimerMode', 'timerMode', 'mode', showLabelField);
    segment('ovTimerPos', 'timerPosition', 'pos');
    $('btnTextShow').addEventListener('click', showText);
    $('btnTextHide').addEventListener('click', hideText);
    $('btnTimerShow').addEventListener('click', showTimer);
    $('btnTimerHide').addEventListener('click', hideTimer);
    $('btnTimerStart').addEventListener('click', startPause);
    $('btnTimerReset').addEventListener('click', resetTimer);
    for (const id of ['ovTextMain', 'ovTextSub']) $(id).addEventListener('input', save);
    $('ovTimerLabel').addEventListener('input', () => {
        draft.labels[draft.timerMode] = $('ovTimerLabel').value;
        save();
    });
    for (const id of ['ovMinutes', 'ovSeconds']) {
        $(id).addEventListener('input', () => { save(); drawReadout(); });
    }
    for (const id of ['ovTextMain', 'ovTextSub']) {
        $(id).addEventListener('keydown', e => { if (e.key === 'Enter') showText(); });
    }
    refresh();

    return {
        // Standby: take every overlay off the projector
        hideAll() {
            hideText();
            hideTimer();
        },
        // Go Live with media: a full-screen timer would cover it
        hideFullScreenTimer() {
            if (timer.visible && timer.position === 'full') hideTimer();
        },
        // A new projector window starts blank
        resend() {
            sendText();
            sendTimer();
        }
    };
}
