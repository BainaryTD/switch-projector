const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { readSheet } = require('../lib/sheet-reader');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

// ---- Data logic (src/components/LuckyDraw.js) ----
const lucky = vm.createContext({ crypto: webcrypto, Uint32Array });
vm.runInContext(read('src/components/LuckyDraw.js').replace(/^export /gm, '') +
    '\nthis.api = { LuckyStore, rowsToPeople, pickIndex, normalize, attendanceSheet, thaiDateTime, attendanceFileName };', lucky);
const { LuckyStore, rowsToPeople, pickIndex, attendanceSheet, thaiDateTime, attendanceFileName } = lucky.api;

// Header on row 2, title + first + last name, duplicate employee code skipped, empty row ignored.
const fromExcel = rowsToPeople(readSheet(path.join(__dirname, 'fixtures', 'names-excel.xlsx')));
assert.deepEqual(plain(fromExcel), {
    people: [
        { code: 'T001', name: 'นายสมชาย ทดสอบดี', dept: 'ฝ่ายผลิต' },
        { code: 'T002', name: 'นางสาวสมหญิง ใจงาม', dept: 'บัญชี' },
        { code: 'T003', name: 'นางมาลี ศรีสุข', dept: 'ไอที & ระบบ <ทดสอบ>' },
        { code: 'T005', name: 'Mr.John Sample', dept: 'QA' }
    ],
    skipped: 1,
    header: true,
    hasStatus: false
});
// One full-name column; no header at all; nothing usable.
assert.deepEqual(plain(rowsToPeople([['ชื่อ - นามสกุล', 'หน่วยงาน'], ['สมชาย  ใจดี', 'HR'], ['', 'x']]).people),
    [{ code: '', name: 'สมชาย ใจดี', dept: 'HR' }]);
assert.deepEqual(plain(rowsToPeople([['1', 'สมชาย ใจดี'], ['2', 'มาลี มีสุข']])).people.map(p => p.name), ['สมชาย ใจดี', 'มาลี มีสุข']);
assert.equal(rowsToPeople([['1', '2'], ['3']]).people.length, 0);

const saved = new Map();
const storage = { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
const store = new LuckyStore(storage);
store.importPeople(fromExcel.people);
const id = name => store.people.find(p => p.name.includes(name)).id;

// Search: at least 2 characters, titles ignored for "starts with", code works, unregistered first.
assert.equal(store.search('ส').length, 0);
assert.deepEqual(plain(store.search('สม').map(p => p.code)), ['T001', 'T002']);
assert.deepEqual(plain(store.search('t003').map(p => p.code)), ['T003']);
assert.deepEqual(plain(store.search('ศรีสุข').map(p => p.code)), ['T003']);
store.register(id('สมชาย'));
assert.deepEqual(plain(store.search('สม').map(p => p.code)), ['T002', 'T001']);

// Registration, walk-ins, eligibility, winners.
assert.equal(store.register(id('สมชาย')), false, 'double registration is ignored');
store.register(id('มาลี'));
const walkIn = store.addOnSite('  แขก   รับเชิญ ');
assert.equal(walkIn.name, 'แขก รับเชิญ');
assert.equal(store.addOnSite('   '), null);
assert.deepEqual(plain(store.eligible().map(p => p.name)), ['นายสมชาย ทดสอบดี', 'นางมาลี ศรีสุข', 'แขก รับเชิญ']);
assert.equal(store.recordWinner(id('มาลี')), true);
assert.equal(store.recordWinner(id('มาลี')), false, 'a person wins once');
assert.equal(store.unregister(id('มาลี')), false, 'a winner cannot be unregistered');
assert.deepEqual(plain(store.counts()), { total: 5, registered: 3, winners: 1, eligible: 2 });

// Everything survives an app restart.
store.setSound('win', 'D:\\sounds\\ปรบมือ.mp3');
const restored = new LuckyStore(storage);
assert.deepEqual(plain(restored.state), plain(store.state));

// After a rehearsal: registrations/winners cleared, walk-ins removed, imported list and sounds kept.
restored.resetEvent();
assert.deepEqual(plain(restored.counts()), { total: 4, registered: 0, winners: 0, eligible: 0 });
assert.equal(restored.state.sounds.win, 'D:\\sounds\\ปรบมือ.mp3');
const newcomer = restored.addOnSite('คนใหม่');
assert.ok(restored.people.every(p => p === newcomer || p.id < newcomer.id), 'ids are never reused');

// Attendance export: everyone with มา/ไม่มา, walk-ins marked, summary counts.
const att = new LuckyStore(storage, 'attendance');
att.importPeople(fromExcel.people);
att.register(att.people[0].id);
att.register(att.people[2].id);
att.addOnSite('แขก หน้างาน');
const report = att.attendance();
assert.deepEqual(plain({ total: report.total, present: report.present, absent: report.absent }), { total: 5, present: 3, absent: 2 });
assert.deepEqual(plain(report.rows.map(r => [r.no, r.code, r.status])), [
    [1, 'T001', 'มา'], [2, 'T002', 'ไม่มา'], [3, 'T003', 'มา'], [4, 'T005', 'ไม่มา'], [5, '', 'มา (เพิ่มหน้างาน)']
]);
const when = new Date(2026, 11, 4, 9, 5);
assert.equal(thaiDateTime(when), '4 ธ.ค. 2569 09:05 น.');
assert.equal(attendanceFileName(when), 'ผู้เข้าร่วม-2026-12-04.xlsx');
const sheet = attendanceSheet(report, when);
assert.equal(sheet.fileName, 'ผู้เข้าร่วม-2026-12-04.xlsx');
assert.deepEqual(plain(sheet.rows.slice(2, 5).map(r => [r[0].v, r[1]])), [['รายชื่อทั้งหมด', 5], ['มา', 3], ['ไม่มา', 2]]);
assert.deepEqual(plain(sheet.rows[6].map(c => c.v)), ['ลำดับ', 'รหัส', 'ชื่อ-นามสกุล', 'แผนก', 'สถานะ']);
assert.equal(sheet.rows.length, 7 + 5, 'header block + one row per person');
assert.equal(sheet.freezeRows, 7);

// Check-in program -> attendance .xlsx -> projector app import: who came arrives registered.
const { buildXlsx } = require('../lib/xlsx-writer');
const { readXlsx } = require('../lib/sheet-reader');
const desk = new LuckyStore(storage, 'projector.registration.v1');
desk.importPeople(fromExcel.people);
desk.register(desk.people[1].id);
desk.register(desk.people[3].id);
desk.addOnSite('แขก ลงชื่อที่โต๊ะ');
const handOver = readXlsx(buildXlsx(attendanceSheet(desk.attendance(), when)));
const imported = rowsToPeople(handOver);
assert.equal(imported.hasStatus, true);
assert.equal(imported.people.length, 5);
const stage = new LuckyStore(storage, 'stage');
stage.importPeople(imported.people);
assert.deepEqual(plain(stage.eligible().map(p => p.name)), ['นางสาวสมหญิง ใจงาม', 'Mr.John Sample', 'แขก ลงชื่อที่โต๊ะ']);
assert.equal(stage.people.find(p => p.name === 'แขก ลงชื่อที่โต๊ะ').onSite, true);
assert.equal(stage.people.find(p => p.code === 'T001').reg, false, 'ไม่มา stays unregistered');
// A plain name list (no "สถานะ" column) still imports everyone as not registered.
const plainList = rowsToPeople([['รหัส', 'ชื่อ-นามสกุล'], ['A1', 'ก ข']]);
assert.equal(plainList.hasStatus, false);
assert.equal(plainList.people[0].reg, undefined);

// Clear all: names, registrations and winners gone; sounds and id counter kept.
att.setSound('spin', 'D:\\s.mp3');
att.recordWinner(att.people[0].id);
const lastId = att.state.nextId;
assert.equal(att.clearAll(), true);
assert.deepEqual(plain(att.counts()), { total: 0, registered: 0, winners: 0, eligible: 0 });
assert.equal(att.state.sounds.spin, 'D:\\s.mp3');
assert.equal(new LuckyStore(storage, 'attendance').people.length, 0, 'cleared list stays cleared after restart');
assert.ok(att.addOnSite('คนใหม่').id >= lastId, 'ids are never reused');

// Broken or full storage does not crash.
saved.set('broken', '{oops');
assert.equal(new LuckyStore(storage, 'broken').people.length, 0);
const full = new LuckyStore({ getItem: () => null, setItem: () => { throw new Error('full'); } });
assert.equal(full.importPeople([{ name: 'ก ข' }]), false);
assert.ok(full.error);

// Fair pick: rejection sampling never returns a biased index; real crypto covers every index.
const seq = [0xFFFFFFFF, 7];
assert.equal(pickIndex(3, () => seq.shift()), 1, 'values above the last full block are redrawn');
assert.equal(pickIndex(0), -1);
const hits = new Array(7).fill(0);
for (let i = 0; i < 7000; i++) hits[pickIndex(7)]++;
assert.ok(hits.every(h => h > 800 && h < 1200), `uneven draw: ${hits}`);

// ---- Wheel on the projector (src/lucky-display.js): always stops on the chosen winner ----
let clock = 0;
let frameCallback = null;
const handlers = {};
const done = [];
const ctx2d = new Proxy({}, {
    get: (_, key) => key === 'measureText' ? () => ({ width: 100 })
        : String(key).startsWith('create') ? () => ({ addColorStop() {} }) : () => {},
    set: () => true
});
const element = () => ({ style: { setProperty() {} }, classList: { toggle() {} }, clientWidth: 1600, textContent: '', getContext: () => ctx2d });
const elements = {};
const display = vm.createContext({
    document: {
        getElementById: key => (elements[key] = elements[key] || element()),
        createElement: element
    },
    window: {
        innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1, addEventListener() {},
        electronAPI: new Proxy({}, {
            get: (_, key) => key === 'luckyDone' ? result => done.push(result) : callback => { handlers[key] = callback; }
        })
    },
    performance: { now: () => clock },
    requestAnimationFrame: callback => { frameCallback = callback; return 1; },
    cancelAnimationFrame: () => { frameCallback = null; },
    LuckySound: class { startSpin() {} stopSpin() {} win() {} tick() {} stopAll() {} },
    Math
});
vm.runInContext(`(function () {\n${read('src/components/LuckyWheel.js').replace(/^export /gm, '')}\n` +
    'globalThis.LuckyWheel = LuckyWheel; globalThis.COLORS = COLORS; })();', display);
vm.runInContext(read('src/lucky-display.js').replace(/^import .*$/gm, ''), display);
const names = n => Array.from({ length: n }, (_, i) => ({ name: `คนที่ ${i + 1}`, dept: '' }));
const runSpin = (n, winner, spinId) => {
    handlers.onLuckySpin({ id: spinId, names: names(n), winner, duration: 6000, sounds: {} });
    for (let i = 0; i < 1000 && done.length < spinId; i++) { clock += 16; frameCallback(clock); }
    return done[spinId - 1];
};
handlers.onLuckyShow({ names: names(3) });
let spinId = 0;
for (const n of [1, 2, 3, 10, 230, 400]) {
    for (const winner of [0, n - 1, Math.floor(n / 2), pickIndex(n)]) {
        const result = runSpin(n, winner, ++spinId);
        assert.deepEqual(plain(result), { id: spinId, winner, landed: winner }, `n=${n} winner=${winner}`);
        assert.equal(elements.luckyName.textContent, `คนที่ ${winner + 1}`, 'banner shows the winner');
    }
}
// The control panel preview and the projector use the same stop position (offset) and
// both land on the winner: run a second wheel side by side with the display.
const previewDone = [];
const preview = new display.LuckyWheel(element(), { onDone: (winner, landed) => previewDone.push({ winner, landed }) });
preview.resize(300);
for (const offset of [-0.34, 0, 0.34]) {
    const names30 = names(30);
    preview.setNames(names30);
    assert.equal(preview.spin({ winner: 17, duration: 6000, offset }), true);
    handlers.onLuckySpin({ id: ++spinId, names: names30, winner: 17, duration: 6000, offset, sounds: {} });
    for (let i = 0; i < 1000 && done.length < spinId; i++) { clock += 16; frameCallback(clock); preview.tick(clock); }
    assert.equal(done[spinId - 1].landed, 17);
    assert.deepEqual(previewDone.pop(), { winner: 17, landed: 17 });
}
assert.equal(preview.spin({ winner: 30, duration: 6000 }), false, 'winner outside the list is refused');

// Hold during a spin: nothing is reported.
handlers.onLuckySpin({ id: 999, names: names(5), winner: 2, duration: 6000, sounds: {} });
handlers.onShowHold();
assert.equal(frameCallback, null);
assert.equal(done.length, spinId);
// Invalid spin requests are ignored.
handlers.onLuckySpin({ id: 1000, names: [], winner: 0 });
handlers.onLuckySpin({ id: 1001, names: names(3), winner: 3 });
assert.equal(frameCallback, null);

console.log('Lucky draw: import mapping, search, registration, walk-ins, winners, persistence, reset, fair pick and wheel landing checks passed.');
