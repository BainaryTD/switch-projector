const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const timers = new Map();
let timerId = 0;
const context = vm.createContext({
    setTimeout: (callback, delay) => { timers.set(++timerId, { callback, delay }); return timerId; },
    clearTimeout: id => timers.delete(id)
});
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
vm.runInContext(read('src/components/Slideshow.js').replace('export class', 'class') + '\nthis.Slideshow = Slideshow;', context);
const shown = [];
const slideshow = new context.Slideshow(file => shown.push(file), () => {});
const tick = () => {
    const [id, timer] = timers.entries().next().value;
    timers.delete(id);
    timer.callback();
};

assert.equal(slideshow.start(['a.PNG', 'movie.mp4', 'b.jpg'], 2, false, 0.8), true);
assert.deepEqual(shown, ['a.PNG']);
assert.equal(timers.values().next().value.delay, 3700);
tick();
assert.deepEqual(shown, ['a.PNG', 'b.jpg']);
tick();
assert.equal(slideshow.running, false);
assert.equal(timers.size, 0);
const files = ['c.webp', 'd.gif'];
slideshow.start(files, 1, true);
files.reverse();
tick();
tick();
assert.deepEqual(shown.slice(-3), ['c.webp', 'd.gif', 'c.webp']);
slideshow.stop();
assert.equal(timers.size, 0);
for (const seconds of [0, NaN, Infinity, 3601]) {
    assert.equal(slideshow.start(['a.png'], seconds, true), false);
}
assert.equal(slideshow.start(['movie.mp4'], 5, true), false);
slideshow.start(['a.png'], 1, true);
slideshow.start(['b.png'], 1, false);
assert.equal(timers.size, 1);
slideshow.stop();

// A delayed fade must use the requested file and must never override emergency Hold.
const handlers = {};
const elements = {};
for (const id of ['holdScreen', 'holdText', 'videoPlayer', 'imagePlayer', 'blackFade']) {
    elements[id] = { style: {}, pause() {}, load() {}, play: () => Promise.resolve() };
}
context.document = { getElementById: id => elements[id] };
context.window = { electronAPI: new Proxy({}, {
    get: (_, event) => callback => { handlers[event] = callback; }
}) };
vm.runInContext(read('src/display.js'), context);
handlers.onArmMedia('a.png');
handlers.onPlayNow(false);
while (timers.size) tick();
handlers.onArmMedia('b.png');
handlers.onPlayNow(false);
handlers.onArmMedia('c.png');
while (timers.size) tick();
assert.equal(elements.imagePlayer.src, 'file://b.png');
handlers.onPlayNow(false);
handlers.onShowHold();
while (timers.size) tick();
assert.equal(elements.imagePlayer.style.display, 'none');
assert.equal(elements.holdScreen.style.zIndex, '10');
assert.equal(elements.holdScreen.style.opacity, '1');
console.log('Slideshow order, filtering, loop, stop, validation, restart, and emergency fade checks passed.');
