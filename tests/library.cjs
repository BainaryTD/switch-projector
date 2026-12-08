const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function element() {
    return {
        children: [], handlers: {}, classList: { add() {}, remove() {} },
        set innerHTML(value) { this.children = []; },
        appendChild(child) { this.children.push(child); },
        addEventListener(event, callback) { this.handlers[event] = callback; },
        setAttribute() {}
    };
}
const elements = new Map();
const saved = new Map();
const context = vm.createContext({
    document: {
        createElement: element,
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, element());
            return elements.get(id);
        }
    },
    localStorage: {
        getItem: key => saved.get(key) || null,
        setItem: (key, value) => saved.set(key, value)
    },
    console: { error() {} },
    URL
});
const source = file => fs.readFileSync(path.join(__dirname, '..', 'src', 'components', file), 'utf8');
vm.runInContext(`(function () {\n${source('YouTube.js').replace(/^export /gm, '')}\n` +
    'globalThis.isYouTube = isYouTube; globalThis.youTubeLabel = youTubeLabel; })();', context);
vm.runInContext(source('Playlist.js').replace(/^import .*$/m, '')
    .replace('export class', 'class') + '\nthis.Playlist = Playlist;', context);
const create = (id, options) => new context.Playlist(id, () => {}, () => {}, options);
const slides = create('slides', { storageKey: 'slides' });
const library = create('library', {
    storageKey: 'library', unique: true, onAddImage: file => slides.addFiles([file])
});
library.addFiles(['a.png', 'b.jpg', 'clip.mp4', 'a.png']);
assert.deepEqual(Array.from(library.getQueue()), ['a.png', 'b.jpg', 'clip.mp4']);
// The image action adds to the slideshow without selecting/removing library media.
elements.get('library').children[0].children[2].onclick({ stopPropagation() {} });
assert.deepEqual(Array.from(slides.getQueue()), ['a.png']);
assert.equal(library.activeFile, null);
slides.addFiles(['b.jpg']);
slides.reorder(1, 0);
assert.deepEqual(Array.from(create('restoredSlides', { storageKey: 'slides' }).getQueue()), ['b.jpg', 'a.png']);
slides.remove(0, 'b.jpg');
assert.deepEqual(Array.from(library.getQueue()), ['a.png', 'b.jpg', 'clip.mp4']);
library.remove(0, 'a.png');
assert.deepEqual(Array.from(slides.getQueue()), ['a.png']);
assert.deepEqual(Array.from(create('restoredLibrary', { storageKey: 'library' }).getQueue()), ['b.jpg', 'clip.mp4']);
// Dragging between panels cannot accidentally reorder the other list.
assert.notEqual(library.dragType, slides.dragType);
const before = Array.from(slides.getQueue());
elements.get('slides').children[0].handlers.drop({
    dataTransfer: { getData: type => type === library.dragType ? '0' : '' }
});
assert.deepEqual(Array.from(slides.getQueue()), before);
saved.set('broken', '{invalid');
assert.equal(create('brokenList', { storageKey: 'broken' }).getQueue().length, 0);
saved.set('invalid', '[null,42,"good.png","bad.exe","https://www.youtube.com/watch?v=M7lc1UVf-VE&t=5","https://evil.com/x.mp4?"]');
assert.deepEqual(Array.from(create('validated', { storageKey: 'invalid' }).getQueue()), ['good.png', 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=5']);
// YouTube entries show a label instead of the URL and get no "+ สไลด์" button.
const withYt = create('ytList', { storageKey: 'ytList', unique: true, onAddImage: () => {} });
withYt.addFiles(['https://www.youtube.com/watch?v=M7lc1UVf-VE']);
const ytRow = elements.get('ytList').children[0];
assert.equal(ytRow.children.find(c => c.className === 'yt-badge').innerText, 'YouTube');
assert.ok(ytRow.children.every(c => c.innerText !== '+ สไลด์'));
assert.match(ytRow.children.find(c => /flex-1/.test(c.className || '')).innerText, /^YouTube · M7lc1UVf-VE$/);
context.localStorage.setItem = () => { throw new Error('Storage full'); };
assert.doesNotThrow(() => slides.addFiles(['c.webp']));
assert.match(elements.get('libraryStatus').innerText, /บันทึก/);
console.log('Library persistence, independent slideshow order/removal, add action, drag isolation, and storage error checks passed.');
