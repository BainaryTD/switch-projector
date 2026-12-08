const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const saved = new Map();
const context = vm.createContext({
    URL,
    localStorage: { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)) }
});
vm.runInContext(`(function () {\n${read('src/components/YouTube.js').replace(/^export /gm, '')}\n` +
    'globalThis.yt = { parseYouTube, canonicalYouTube, isYouTube, youTubeLabel, rememberYouTubeTitle, youTubeThumbnail }; })();', context);
const { parseYouTube, canonicalYouTube, isYouTube, youTubeLabel, rememberYouTubeTitle, youTubeThumbnail } = context.yt;
const plain = v => JSON.parse(JSON.stringify(v));

// Every common link form -> one canonical entry
const id = 'M7lc1UVf-VE';
const forms = {
    [`https://www.youtube.com/watch?v=${id}`]: 0,
    [`https://youtube.com/watch?v=${id}&list=PL123&index=2`]: 0,
    [`https://m.youtube.com/watch?v=${id}&t=90`]: 90,
    [`https://www.youtube.com/watch?v=${id}&t=1m30s`]: 90,
    [`https://youtu.be/${id}?si=abc&t=75`]: 75,
    [`youtu.be/${id}`]: 0,
    [`https://www.youtube.com/shorts/${id}`]: 0,
    [`https://www.youtube.com/embed/${id}?start=3723`]: 3723,
    [`https://www.youtube-nocookie.com/embed/${id}`]: 0,
    [`https://www.youtube.com/live/${id}?feature=share`]: 0,
    [`https://music.youtube.com/watch?v=${id}&t=1h2m3s`]: 3723,
    [`  https://www.youtube.com/watch?v=${id}  `]: 0
};
for (const [link, start] of Object.entries(forms)) {
    assert.deepEqual(plain(parseYouTube(link)), { id, start }, link);
    assert.equal(canonicalYouTube(link), `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}` : ''}`, link);
}
for (const bad of ['', 'hello', 'https://vimeo.com/123', 'https://www.youtube.com/watch?v=short', `https://evil.com/watch?v=${id}`,
    'https://www.youtube.com/@channel', 'D:\\video\\clip.mp4', `https://youtube.com.evil.com/watch?v=${id}`]) {
    assert.equal(parseYouTube(bad), null, bad);
}
assert.equal(isYouTube(`https://www.youtube.com/watch?v=${id}&t=5`), true);
assert.equal(isYouTube(`https://youtu.be/${id}`), false, 'only canonical entries are library entries');
assert.equal(isYouTube('C:\\media\\a.mp4'), false);
assert.equal(youTubeThumbnail(id), `https://i.ytimg.com/vi/${id}/hqdefault.jpg`);

// Library label: title once known, start time shown
const entry = `https://www.youtube.com/watch?v=${id}&t=90`;
assert.equal(youTubeLabel(entry), `YouTube · ${id} (เริ่ม 1:30)`);
rememberYouTubeTitle(entry, 'วิดีโอเปิดงาน');
assert.equal(youTubeLabel(entry), 'วิดีโอเปิดงาน (เริ่ม 1:30)');
assert.equal(youTubeLabel('D:\\a.mp4'), null);

// ---- Projector (src/display.js): YouTube plays in the local player iframe ----
const timers = [];
const posted = [];
const states = [];
const handlers = {};
const listeners = {};
const BASE = 'http://127.0.0.1:5555';
const el = () => ({ style: {}, dataset: {}, pause() {}, load() {}, play: () => Promise.resolve() });
const elements = { holdScreen: el(), videoPlayer: el(), imagePlayer: el(), blackFade: el() };
elements.ytFrame = Object.assign(el(), {
    src: '',
    contentWindow: { postMessage: (msg, origin) => posted.push({ msg, origin }) },
    addEventListener: (event, cb) => { listeners[`frame:${event}`] = cb; }
});
const display = vm.createContext({
    setTimeout: cb => { timers.push(cb); return timers.length; },
    clearTimeout() {},
    document: { getElementById: key => elements[key] },
    window: {
        addEventListener: (event, cb) => { listeners[event] = cb; },
        electronAPI: new Proxy({}, {
            get: (_, key) => key === 'ytBase' ? () => Promise.resolve(BASE)
                : key === 'ytState' ? s => states.push(s)
                    : cb => { handlers[key] = cb; }
        })
    }
});
vm.runInContext(read('src/display.js'), display);
const flush = () => { while (timers.length) timers.shift()(); };

(async () => {
    await new Promise(resolve => setImmediate(resolve)); // ytBase() resolves
    const yt = `https://www.youtube.com/watch?v=${id}&t=12`;
    handlers.onArmMedia(yt);
    handlers.onPlayNow(false);
    flush();
    assert.equal(elements.ytFrame.src, `${BASE}/yt-player.html`, 'the local player page is loaded');
    assert.equal(elements.ytFrame.style.display, 'block');
    assert.equal(posted.length, 0, 'nothing is sent before the player page has loaded');
    listeners['frame:load']();
    assert.deepEqual(plain(posted.pop()), { msg: { cmd: 'load', id, start: 12, loop: false, volume: 1 }, origin: BASE });
    assert.equal(elements.holdScreen.style.opacity, '0');

    // Commands from the control panel and state back to it (only from the local player)
    handlers.onYtCommand({ cmd: 'pause' });
    assert.deepEqual(plain(posted.pop()), { msg: { cmd: 'pause' }, origin: BASE });
    handlers.onSetLoop(true);
    assert.deepEqual(plain(posted.pop()), { msg: { cmd: 'loop', on: true }, origin: BASE });
    listeners.message({ origin: 'https://evil.example', data: { yt: 'state', t: 1 } });
    listeners.message({ origin: BASE, data: { yt: 'state', t: 3, d: 10, state: 1, error: null } });
    assert.deepEqual(plain(states), [{ yt: 'state', t: 3, d: 10, state: 1, error: null }]);

    // Hold stops YouTube and hides it
    handlers.onShowHold();
    assert.deepEqual(plain(posted.pop()), { msg: { cmd: 'stop' }, origin: BASE });
    assert.equal(elements.ytFrame.style.display, 'none');
    listeners.message({ origin: BASE, data: { yt: 'state', t: 4 } });
    assert.equal(states.length, 1, 'no state is forwarded once YouTube is off');

    // A second video reuses the loaded page; a normal file afterwards stops YouTube
    handlers.onArmMedia(`https://www.youtube.com/watch?v=${id}`);
    handlers.onPlayNow(false);
    flush();
    assert.deepEqual(plain(posted.pop()), { msg: { cmd: 'load', id, start: 0, loop: true, volume: 1 }, origin: BASE });
    handlers.onArmMedia('C:\\media\\clip.mp4');
    handlers.onPlayNow(false);
    flush();
    assert.deepEqual(plain(posted.pop()), { msg: { cmd: 'stop' }, origin: BASE });
    assert.equal(elements.ytFrame.style.display, 'none');
    assert.equal(elements.videoPlayer.src, 'file://C:\\media\\clip.mp4');

    // The Hold/standby screen has no text any more
    assert.doesNotMatch(read('src/display.html'), /HOLD SCREEN|READY \/\/ STANDBY|Projector App Standby/);
    assert.doesNotMatch(read('src/display.js'), /HOLD SCREEN|READY \/\/ STANDBY/);

    console.log('YouTube: link forms, canonical entries, labels, projector iframe load/commands/state/hold/switch and text-free hold screen checks passed.');
})().catch(e => { console.error(e); process.exit(1); });
