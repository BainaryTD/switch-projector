// Transitions (display.js), on-screen text / countdown / clock (Overlay.js,
// overlay-display.js, OverlayPanel.js) and the audio meter scale.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const unexport = file => read(file).replace(/^import .*$/gm, '').replace(/^export /gm, '');

// ---- Pure helpers (src/components/Overlay.js) ----
const helpers = vm.createContext({ Date });
vm.runInContext(`(function () {\n${unexport('src/components/Overlay.js')}\n` +
    'this.api = { formatDuration, remainingMs, clockText, timerText, timeIsUp, dbToPercent, peakDb };\n}).call(this);', helpers);
const { formatDuration, remainingMs, timerText, timeIsUp, dbToPercent, peakDb } = helpers.api;

assert.equal(formatDuration(0), '00:00');
assert.equal(formatDuration(125000), '02:05');
assert.equal(formatDuration(3725000), '1:02:05');
assert.equal(formatDuration(1), '00:01', 'rounded up: 00:00 shows only when the time is up');
assert.equal(formatDuration(-5000), '00:00');
assert.equal(remainingMs({ mode: 'countdown', running: true, endAt: 50000 }, 20000), 30000);
assert.equal(remainingMs({ mode: 'countdown', running: true, endAt: 50000 }, 90000), 0);
assert.equal(remainingMs({ mode: 'countdown', running: false, remaining: 4000 }, 90000), 4000);
assert.equal(remainingMs({ mode: 'clock' }, 1), 0);
assert.equal(timerText({ mode: 'clock' }, new Date(2026, 11, 4, 9, 5, 7).getTime()), '09:05:07');
assert.equal(timerText({ mode: 'countdown', running: true, endAt: 600000 }, 0), '10:00');
assert.equal(timeIsUp({ mode: 'countdown', running: true, endAt: 1000 }, 1000), true);
assert.equal(timeIsUp({ mode: 'countdown', running: false, remaining: 0 }, 1000), false, 'a stopped timer is not "time up"');
assert.equal(timeIsUp({ mode: 'clock' }, 1000), false);
assert.equal(dbToPercent(-60), 0);
assert.equal(dbToPercent(0), 100);
assert.equal(dbToPercent(6), 100);
assert.equal(dbToPercent(-Infinity), 0);
assert.ok(Math.abs(dbToPercent(-20) - 66.667) < 0.01, '-20 dB is where green turns yellow (66.67%)');
assert.equal(dbToPercent(-9), 85, '-9 dB is where yellow turns red (85%)');
assert.equal(peakDb([0, 0.5, -1]), 0);
assert.ok(Math.abs(peakDb([0.1, -0.05]) - -20) < 1e-9);
assert.equal(peakDb([0, 0]), -Infinity);
// The CSS colour zones match the scale
const controlHtml = read('src/control.html');
assert.match(controlHtml, /#4CFF4C 0 66\.67%, #FFFF4C 66\.67% 85%, #FF4C4C 85% 100%/);

// ---- Transitions on the projector (src/display.js) ----
const timers = [];
const handlers = {};
const anims = [];
const drawn = [];
const el = extra => Object.assign({ style: {}, dataset: {}, pause() {}, load() {}, play: () => Promise.resolve() }, extra);
const animatable = name => ({
    animate(keyframes, options) {
        const a = { el: name, keyframes, options, onfinish: null, cancelled: false, cancel() { this.cancelled = true; } };
        anims.push(a);
        return a;
    },
    getAnimations() { return anims.filter(a => a.el === name && !a.cancelled); }
});
const elements = {
    holdScreen: el(), blackFade: el(),
    videoPlayer: el({ videoWidth: 1920, videoHeight: 1080 }),
    imagePlayer: el({ naturalWidth: 800, naturalHeight: 600 }),
    ytFrame: el({ src: '', contentWindow: { postMessage() {} }, addEventListener() {} }),
    mediaLayer: el(animatable('mediaLayer')),
    transitionShot: el(Object.assign(animatable('shot'), {
        getContext: () => ({ fillRect() {}, drawImage: (source, ...box) => drawn.push({ source, box }) })
    }))
};
const display = vm.createContext({
    setTimeout: cb => { timers.push(cb); return timers.length; },
    clearTimeout() {},
    document: { getElementById: key => elements[key] },
    window: {
        innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
        addEventListener() {},
        electronAPI: new Proxy({}, {
            get: (_, key) => key === 'ytBase' ? () => Promise.resolve('http://localhost:5555')
                : key === 'ytState' ? () => {}
                    : cb => { handlers[key] = cb; }
        })
    }
});
vm.runInContext(read('src/display.js'), display);
const flush = () => { while (timers.length) timers.shift()(); };
const shot = elements.transitionShot;
const play = file => { handlers.onArmMedia(file); handlers.onPlayNow(false); };

(async () => {
    await new Promise(resolve => setImmediate(resolve));
    handlers.onSetFadeTime(0.5);

    // From Standby the hold screen simply fades away, whatever the transition
    handlers.onSetTransition('fade');
    play('C:\\media\\a.png');
    assert.equal(elements.imagePlayer.src, 'file://C:\\media\\a.png', 'plays at once from Standby');
    assert.equal(shot.style.display, 'none');
    flush();

    // Fade: still of the outgoing image over the new media, faded out over the fade time
    play('C:\\media\\b.mp4');
    assert.equal(elements.videoPlayer.src, 'file://C:\\media\\b.mp4', 'the new media starts under the still');
    assert.equal(shot.style.display, 'block');
    assert.equal(shot.style.zIndex, '6');
    assert.equal(drawn.pop().source, elements.imagePlayer, 'the outgoing image is captured');
    const fade = anims.at(-1);
    assert.deepEqual(plain(fade.keyframes), [{ opacity: 1 }, { opacity: 0 }]);
    assert.equal(fade.options.duration, 500);
    fade.onfinish();
    assert.equal(shot.style.display, 'none', 'the still is removed when the fade ends');
    flush();

    // Slide: still moves out to the left while the media layer comes in from the right
    handlers.onSetTransition('slide');
    play('C:\\media\\c.png');
    assert.equal(drawn.pop().source, elements.videoPlayer, 'the outgoing video frame is captured');
    const [slideOut, slideIn] = anims.slice(-2);
    assert.equal(slideOut.el, 'shot');
    assert.deepEqual(plain(slideOut.keyframes.at(-1)), { transform: 'translateX(-100%)' });
    assert.equal(slideIn.el, 'mediaLayer');
    assert.deepEqual(plain(slideIn.keyframes[0]), { transform: 'translateX(100%)' });
    flush();

    // Swipe: the new media comes in over the still (still goes under the media layer)
    handlers.onSetTransition('swipe');
    play('C:\\media\\d.png');
    assert.equal(shot.style.zIndex, '4');
    assert.equal(anims.at(-1).el, 'mediaLayer');

    // Standby during a transition cancels it and removes the still
    handlers.onShowHold();
    assert.equal(shot.style.display, 'none');
    assert.equal(elements.mediaLayer.style.transform, '');
    assert.ok(anims.at(-1).cancelled);
    flush();

    // Cut: no fade at all (also the fade-to-black and hold layers switch instantly)
    handlers.onSetTransition('cut');
    assert.equal(elements.blackFade.style.transition, 'opacity 0s');
    play('C:\\media\\e.png');
    flush();
    const before = anims.length;
    play('C:\\media\\f.png');
    assert.equal(elements.imagePlayer.src, 'file://C:\\media\\f.png', 'cut switches at once');
    assert.equal(anims.length, before, 'cut does not animate');
    assert.notEqual(elements.blackFade.style.opacity, '1');
    flush();

    // Unknown names are ignored; fade-black is the original fade through black
    handlers.onSetTransition('spin');
    play('C:\\media\\g.png');
    assert.equal(elements.imagePlayer.src, 'file://C:\\media\\g.png', 'still "cut" after an unknown name');
    flush();
    handlers.onSetTransition('fade-black');
    assert.equal(elements.blackFade.style.transition, 'opacity 0.5s');
    play('C:\\media\\h.png');
    assert.equal(elements.blackFade.style.opacity, '1', 'fades to black first');
    assert.equal(elements.imagePlayer.src, 'file://C:\\media\\g.png', 'the new media waits for the black');
    flush();
    assert.equal(elements.imagePlayer.src, 'file://C:\\media\\h.png');

    // A YouTube picture cannot be captured: fade falls back to fade through black
    handlers.onSetTransition('fade');
    play('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    flush();
    play('C:\\media\\i.png');
    assert.equal(elements.blackFade.style.opacity, '1', 'YouTube -> fade through black');
    assert.equal(shot.style.display, 'none');
    flush();

    // Nothing to capture (video without a frame yet): also fade through black
    elements.videoPlayer.videoWidth = 0;
    play('C:\\media\\j.mp4');
    flush();
    play('C:\\media\\k.png');
    assert.equal(elements.blackFade.style.opacity, '1');
    flush();
    elements.videoPlayer.videoWidth = 1920;

    // ---- Overlays on the projector (src/overlay-display.js) ----
    const classes = () => {
        const set = new Set();
        return { toggle: (n, on) => (on ? set.add(n) : set.delete(n)), contains: n => set.has(n) };
    };
    const node = () => ({ style: {}, dataset: {}, textContent: '', classList: classes() });
    const ov = Object.fromEntries(['overlayText', 'overlayTextMain', 'overlayTextSub', 'overlayTimer', 'overlayTimerLabel', 'overlayTimerDigits'].map(k => [k, node()]));
    const ovHandlers = {};
    const intervals = [];
    let clock = 1_000_000;
    const ovCtx = vm.createContext({
        Date: class extends Date { static now() { return clock; } },
        setInterval: (cb, ms) => { intervals.push({ cb, ms, on: true }); return intervals.length; },
        clearInterval: id => { if (intervals[id - 1]) intervals[id - 1].on = false; },
        document: { getElementById: key => ov[key] },
        window: { electronAPI: new Proxy({}, { get: (_, key) => cb => { ovHandlers[key] = cb; } }) }
    });
    vm.runInContext(`(function () {\n${unexport('src/components/Overlay.js')}\n${unexport('src/overlay-display.js')}\n}).call(this);`, ovCtx);

    ovHandlers.onOverlayText({ visible: true, main: 'ยินดีต้อนรับ', sub: '', position: 'lower' });
    assert.ok(ov.overlayText.classList.contains('is-on'));
    assert.equal(ov.overlayTextMain.textContent, 'ยินดีต้อนรับ');
    assert.equal(ov.overlayTextSub.style.display, 'none', 'no empty second line');
    assert.equal(ov.overlayText.dataset.position, 'lower');
    ovHandlers.onOverlayText({ visible: true, main: 'A', sub: 'B', position: 'center' });
    assert.equal(ov.overlayText.dataset.position, 'center');
    assert.equal(ov.overlayTextSub.style.display, '');
    ovHandlers.onOverlayText({ visible: true, main: '', sub: '', position: 'lower' });
    assert.ok(!ov.overlayText.classList.contains('is-on'), 'nothing to show -> stays off');
    ovHandlers.onOverlayText({ visible: false, main: 'A', sub: '', position: 'lower' });
    assert.ok(!ov.overlayText.classList.contains('is-on'));

    ovHandlers.onOverlayTimer({ visible: true, mode: 'countdown', label: 'เริ่มงานใน', position: 'corner', running: true, endAt: clock + 65000, remaining: 0 });
    assert.ok(ov.overlayTimer.classList.contains('is-on'));
    assert.equal(ov.overlayTimer.dataset.position, 'corner');
    assert.equal(ov.overlayTimerLabel.textContent, 'เริ่มงานใน');
    assert.equal(ov.overlayTimerDigits.textContent, '01:05');
    clock += 65000;
    intervals.at(-1).cb();
    assert.equal(ov.overlayTimerDigits.textContent, '00:00');
    assert.ok(ov.overlayTimer.classList.contains('is-done'), 'time up is marked');
    ovHandlers.onOverlayTimer({ visible: false, mode: 'countdown', label: '', position: 'full', running: false, endAt: 0, remaining: 0 });
    assert.ok(!ov.overlayTimer.classList.contains('is-on'));
    assert.ok(intervals.every(i => !i.on), 'no ticking while hidden');
    assert.equal(ov.overlayTimerLabel.style.display, 'none');

    // ---- Control panel (src/components/OverlayPanel.js) ----
    const sent = { text: [], timer: [] };
    const saved = new Map();
    let now = 0;
    const ids = {};
    const control = id => ids[id] || (ids[id] = {
        id, value: '', textContent: '', hidden: false, disabled: false, focused: false, attrs: {}, on: {},
        classList: classes(),
        addEventListener(ev, cb) { (this.on[ev] ||= []).push(cb); },
        fire(ev, e = {}) { (this.on[ev] || []).forEach(cb => cb(e)); },
        click() { this.fire('click'); },
        setAttribute(k, v) { this.attrs[k] = v; },
        focus() { this.focused = true; },
        querySelectorAll() { return this.buttons || []; }
    });
    const seg = (id, attr, values) => {
        control(id).buttons = values.map(v => Object.assign(control(`${id}:${v}`), { dataset: { [attr]: v } }));
    };
    const panelCtx = vm.createContext({
        Date: class extends Date { static now() { return now; } },
        setInterval: () => 0,
        JSON,
        localStorage: { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) },
        document: { getElementById: control },
        window: { electronAPI: { overlayText: s => sent.text.push(s), overlayTimer: s => sent.timer.push(s) } }
    });
    vm.runInContext(`(function () {\n${unexport('src/components/Overlay.js')}\n${unexport('src/components/OverlayPanel.js')}\n` +
        'this.setupOverlayPanel = setupOverlayPanel;\n}).call(this);', panelCtx);
    const setup = () => {
        for (const k of Object.keys(ids)) delete ids[k];
        seg('ovTextPos', 'pos', ['lower', 'center']);
        seg('ovTimerMode', 'mode', ['countdown', 'clock']);
        seg('ovTimerPos', 'pos', ['full', 'corner']);
        return panelCtx.setupOverlayPanel();
    };
    const $ = control;
    let panel = setup();

    // Defaults: 10 minutes, nothing on screen
    assert.equal($('ovMinutes').value, '10');
    assert.equal($('ovTimerReadout').textContent, '10:00');
    assert.equal($('ovTextBadge').hidden, true);
    assert.equal($('btnTextHide').disabled, true);
    assert.equal($('ovTextPos:lower').attrs['aria-pressed'], 'true');

    // Text: nothing typed -> nothing sent; typed -> shown; edits wait for "update"
    $('btnTextShow').click();
    assert.equal(sent.text.length, 0);
    assert.ok($('ovTextMain').focused);
    $('ovTextMain').value = '  คุณสมชาย ใจดี ';
    $('ovTextSub').value = 'ประธานในพิธี';
    $('ovTextPos:center').click();
    assert.equal(sent.text.length, 0, 'choosing a position alone does not change the screen');
    $('btnTextShow').click();
    assert.deepEqual(plain(sent.text.pop()), { visible: true, main: 'คุณสมชาย ใจดี', sub: 'ประธานในพิธี', position: 'center' });
    assert.equal($('ovTextBadge').hidden, false);
    assert.equal($('btnTextShow').textContent, 'อัปเดตบนจอ');
    $('ovTextMain').value = 'คุณมาลี';
    $('ovTextMain').fire('input');
    assert.equal(sent.text.length, 0, 'typing does not change the screen');
    $('ovTextMain').fire('keydown', { key: 'Enter' });
    assert.equal(sent.text.pop().main, 'คุณมาลี', 'Enter updates the screen');
    $('btnTextHide').click();
    assert.equal(sent.text.pop().visible, false);

    // Countdown: show, start, pause, edit (ignored once started), reset
    $('ovMinutes').value = '0';
    $('ovSeconds').value = '30';
    $('ovMinutes').fire('input');
    assert.equal($('ovTimerReadout').textContent, '00:30');
    $('ovTimerLabel').value = 'เริ่มงานใน';
    $('ovTimerLabel').fire('input');
    $('btnTimerShow').click();
    assert.deepEqual(plain(sent.timer.pop()), { visible: true, mode: 'countdown', label: 'เริ่มงานใน', position: 'full', running: false, endAt: 0, remaining: 30000 });
    now = 1000;
    $('btnTimerStart').click();
    assert.deepEqual(plain(sent.timer.pop()), { visible: true, mode: 'countdown', label: 'เริ่มงานใน', position: 'full', running: true, endAt: 31000, remaining: 30000 });
    assert.equal($('btnTimerStart').textContent, '⏸ หยุดชั่วคราว');
    now = 11000;
    $('btnTimerStart').click();
    let t = sent.timer.pop();
    assert.equal(t.running, false);
    assert.equal(t.remaining, 20000);
    $('ovMinutes').value = '5';
    $('ovMinutes').fire('input');
    assert.equal($('ovTimerReadout').textContent, '00:20', 'a started countdown keeps its time until reset');
    $('btnTimerStart').click();
    assert.equal(sent.timer.pop().endAt, 31000, 'resumes from 00:20');
    $('btnTimerReset').click();
    t = sent.timer.pop();
    assert.equal(t.running, false);
    assert.equal(t.remaining, 330000, 'reset takes the time fields (5:30)');

    // Clock mode hides the countdown controls; Go Live hides only a full-screen timer
    $('ovTimerMode:clock').click();
    assert.equal($('ovTimerLabel').value, '', 'the countdown text is not carried over to the clock');
    assert.equal($('ovTimerLabel').placeholder, 'เช่น เวลาขณะนี้');
    $('ovTimerLabel').value = 'เวลาขณะนี้';
    $('ovTimerLabel').fire('input');
    assert.equal($('btnTimerStart').hidden, true);
    assert.equal($('ovCountdownRow').hidden, true);
    $('ovTimerPos:corner').click();
    $('btnTimerShow').click();
    assert.equal(sent.timer.at(-1).mode, 'clock');
    assert.equal(sent.timer.at(-1).label, 'เวลาขณะนี้');
    assert.equal(sent.timer.at(-1).position, 'corner');
    panel.hideFullScreenTimer();
    assert.equal(sent.timer.at(-1).visible, true, 'a corner clock stays on Go Live');
    $('ovTimerPos:full').click();
    $('btnTimerShow').click();
    panel.hideFullScreenTimer();
    assert.equal(sent.timer.at(-1).visible, false, 'a full-screen timer is taken off on Go Live');

    // Standby hides everything; a new projector window gets the state again
    $('btnTextShow').click();
    $('btnTimerShow').click();
    sent.text.length = 0;
    sent.timer.length = 0;
    panel.hideAll();
    assert.equal(sent.text.pop().visible, false);
    assert.equal(sent.timer.pop().visible, false);
    panel.resend();
    assert.equal(sent.text.length, 1);
    assert.equal(sent.timer.length, 1);

    // Field values are kept between runs; what was on screen is not
    sent.text.length = 0;
    panel = setup();
    assert.equal($('ovTextMain').value, 'คุณมาลี');
    assert.equal($('ovTextPos:center').attrs['aria-pressed'], 'true');
    assert.equal($('ovMinutes').value, '5');
    assert.equal($('ovTimerMode:clock').attrs['aria-pressed'], 'true');
    assert.equal($('ovTimerLabel').value, 'เวลาขณะนี้');
    $('ovTimerMode:countdown').click();
    assert.equal($('ovTimerLabel').value, 'เริ่มงานใน', 'each mode keeps its own text');
    assert.equal($('ovTextBadge').hidden, true);
    panel.resend();
    assert.equal(sent.text.pop().visible, false);

    // Wiring: preload exposes the channels, main forwards them, Standby/Go Live use the panel
    const preload = read('src/preload.js');
    for (const name of ['setTransition', 'onSetTransition', 'overlayText', 'overlayTimer', 'onOverlayText', 'onOverlayTimer', 'setAudioMuted', 'onDisplayReady']) {
        assert.match(preload, new RegExp(`\\b${name}:`), `preload exposes ${name}`);
    }
    const main = read('main.js');
    for (const channel of ['SET_TRANSITION', 'OVERLAY_TEXT', 'OVERLAY_TIMER', 'SET_AUDIO_MUTED', 'DISPLAY_READY']) {
        assert.match(main, new RegExp(`'${channel}'`), `main handles ${channel}`);
    }
    assert.match(main, /setAudioMuted\(audioMuted\)/);
    const controlJs = read('src/control.js');
    assert.match(controlJs, /overlayPanel\.hideAll\(\)/);
    assert.match(controlJs, /overlayPanel\.hideFullScreenTimer\(\)/);
    assert.match(controlJs, /case 'm':/);
    const displayHtml = read('src/display.html');
    assert.match(displayHtml, /id="mediaLayer"[\s\S]*id="videoPlayer"[\s\S]*id="ytFrame"[\s\S]*id="imagePlayer"[\s\S]*<\/div>\s*<!-- Still/);
    assert.match(displayHtml, /src="overlay-display\.js"/);

    console.log('Overlays: transitions (cut/fade/fade-black/slide/swipe, fallbacks, standby), text/lower third, countdown/clock (projector + panel), meter scale and wiring checks passed.');
})().catch(e => { console.error(e); process.exit(1); });
