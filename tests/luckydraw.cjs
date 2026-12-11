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
    '\nthis.api = { LuckyStore, rowsToPeople, pickIndex, normalize, attendanceSheet, thaiDateTime, attendanceFileName, winnersSheet, luckyWorkbook, prizesSheet, parseThaiDateTime, resultsFromSheets };', lucky);
const { LuckyStore, rowsToPeople, pickIndex, attendanceSheet, thaiDateTime, attendanceFileName, winnersSheet, luckyWorkbook, prizesSheet, parseThaiDateTime, resultsFromSheets } = lucky.api;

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
const { readXlsx, readXlsxBook } = require('../lib/sheet-reader');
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

// ---- Prizes: name + quantity, drawn in list order, stored with each winner ----
const pz = new LuckyStore(storage, 'prizes');
pz.importPeople(Array.from({ length: 8 }, (_, i) => ({ code: `P${i + 1}`, name: `คนที่ ${i + 1}`, dept: 'ผลิต' })));
pz.people.forEach(p => pz.register(p.id));
assert.equal(pz.currentPrize(), null, 'no prizes: draw without a prize name, as before');
assert.equal(pz.addPrize('   ', 2), null, 'empty name refused');
assert.equal(pz.addPrize('ร่ม', 0), null, 'quantity at least 1');
assert.equal(pz.addPrize('ร่ม', 1.5), null, 'whole numbers only');
const voucher = pz.addPrize('  บัตรกำนัล   500 บาท ', '2');
assert.deepEqual(plain(voucher), { id: voucher.id, name: 'บัตรกำนัล 500 บาท', qty: 2 });
const gold = pz.addPrize('ทองคำ 1 สลึง', 1);
assert.equal(pz.currentPrize().id, voucher.id, 'the first prize added becomes the current one');
assert.deepEqual(plain(pz.prizeSummary()), { total: 3, given: 0, left: 3 });

const t0 = new Date(2026, 11, 20, 20, 15).getTime();
assert.equal(pz.recordWinner(pz.people[0].id, voucher.id, t0), true);
assert.equal(pz.currentPrize().id, voucher.id, 'one voucher left: still drawing vouchers');
assert.equal(pz.updatePrize(voucher.id, { qty: 0 }), false);
assert.equal(pz.removePrize(voucher.id), false, 'a prize somebody already won cannot be removed');
pz.recordWinner(pz.people[1].id, voucher.id, t0 + 60000);
assert.equal(pz.currentPrize().id, gold.id, 'vouchers used up: moves on to the next prize');
assert.equal(pz.updatePrize(voucher.id, { qty: 1 }), false, 'quantity cannot go below what was given');
pz.recordWinner(pz.people[2].id, gold.id, t0 + 120000);
assert.equal(pz.currentPrize(), null, 'every prize given out');
assert.deepEqual(plain(pz.prizeSummary()), { total: 3, given: 3, left: 0 });
assert.deepEqual(plain(pz.prizes().map(p => [p.name, p.given, p.left])), [['บัตรกำนัล 500 บาท', 2, 0], ['ทองคำ 1 สลึง', 1, 0]]);
pz.recordWinner(pz.people[3].id); // an extra draw with no prize named
assert.equal(pz.updatePrize(gold.id, { name: 'ทองคำแท่ง 1 สลึง', qty: 2 }), true);
assert.equal(pz.nextOpenPrize(voucher.id).id, gold.id);
assert.equal(pz.nextOpenPrize(gold.id).id, gold.id, 'search wraps round the list');
assert.equal(pz.selectPrize(gold.id), true);
assert.equal(pz.selectPrize(999), false);
// Winners: draw order, prize (renamed prize shows its new name), time; extra draw has no prize.
assert.deepEqual(plain(pz.winners().map(w => [w.name, w.prize, w.at])), [
    ['คนที่ 1', 'บัตรกำนัล 500 บาท', t0], ['คนที่ 2', 'บัตรกำนัล 500 บาท', t0 + 60000],
    ['คนที่ 3', 'ทองคำแท่ง 1 สลึง', t0 + 120000], ['คนที่ 4', '', pz.winners()[3].at]
]);
assert.ok(Number.isFinite(pz.winners()[3].at));
const unused = pz.addPrize('ร่ม', 5);
assert.equal(pz.currentPrize().id, gold.id, 'adding a prize keeps the current one');
assert.equal(pz.selectPrize(unused.id), true);
assert.equal(pz.removePrize(unused.id), true);
assert.equal(pz.currentPrize().id, gold.id, 'removing the current prize moves to the next one left');
assert.deepEqual(plain(new LuckyStore(storage, 'prizes').state), plain(pz.state), 'prizes and winners survive a restart');

// Export: one workbook, attendance first (so it re-imports), winners second, prizes third.
const book = luckyWorkbook(pz.attendance(), pz.winners(), pz.prizes(), when);
assert.equal(book.fileName, 'ผู้เข้าร่วม-2026-12-04.xlsx');
assert.deepEqual(plain(book.sheets.map(s => s.sheetName)), ['ผู้เข้าร่วม', 'ผู้ได้รางวัล', 'รางวัล']);
const ps = prizesSheet(pz.prizes(), when);
assert.equal(ps.freezeRows, 7);
assert.deepEqual(plain(ps.rows.slice(2, 5).map(r => [r[0].v, r[1]])), [['รางวัลทั้งหมด', 4], ['แจกแล้ว', 3], ['เหลือ', 1]]);
assert.deepEqual(plain(ps.rows[6].map(c => c.v)), ['ลำดับ', 'รางวัล', 'จำนวน', 'แจกแล้ว', 'เหลือ']);
assert.deepEqual(plain(ps.rows.slice(7).map(r => r.map(c => c.v))), [[1, 'บัตรกำนัล 500 บาท', 2, 2, 0], [2, 'ทองคำแท่ง 1 สลึง', 2, 1, 1]]);
assert.equal(prizesSheet([], when).rows.length, 7, 'no prizes: header only');
const ws = winnersSheet(pz.winners(), when);
assert.equal(ws.freezeRows, 5);
assert.deepEqual(plain(ws.rows.slice(1, 3).map(r => [r[0].v, r[1]])), [['Export เมื่อ', '4 ธ.ค. 2569 09:05 น.'], ['ผู้ได้รางวัล', 4]]);
assert.deepEqual(plain(ws.rows[4].map(c => c.v)), ['ลำดับ', 'รางวัล', 'รหัส', 'ชื่อ-นามสกุล', 'แผนก', 'เวลา']);
assert.deepEqual(plain(ws.rows[5].map(c => c.v)), [1, 'บัตรกำนัล 500 บาท', 'P1', 'คนที่ 1', 'ผลิต', '20 ธ.ค. 2569 20:15 น.']);
assert.deepEqual(plain(ws.rows[8].map(c => c.v)).slice(0, 4), [4, '', 'P4', 'คนที่ 4']);
assert.equal(winnersSheet([], when).rows.length, 5, 'no winners yet: header only');
const file = buildXlsx(book, when);
assert.equal(rowsToPeople(readXlsx(file)).people.length, 8, 'the exported file still imports as an attendance list');

// Import of an exported file brings the results back: prize list, winners with prize + time, "มา".
assert.equal(parseThaiDateTime('20 ธ.ค. 2569 20:15 น.'), t0);
assert.equal(parseThaiDateTime(''), null);
assert.equal(parseThaiDateTime('20 XX 2569 20:15 น.'), null);
saved.set('rt-src', JSON.stringify(pz.state));
const src = new LuckyStore(storage, 'rt-src');
const guest = src.addOnSite('แขก  หน้างาน');
src.recordWinner(guest.id, gold.id, t0 + 180000); // a walk-in winner (no code: found by name)
const exported = readXlsxBook(buildXlsx(luckyWorkbook(src.attendance(), src.winners(), src.prizes(), when), when));
assert.deepEqual(plain(exported.map(s => s.name)), ['ผู้เข้าร่วม', 'ผู้ได้รางวัล', 'รางวัล']);
const results = resultsFromSheets(exported.slice(1));
assert.deepEqual(plain(results.prizes), [{ name: 'บัตรกำนัล 500 บาท', qty: 2 }, { name: 'ทองคำแท่ง 1 สลึง', qty: 2 }]);
assert.deepEqual(plain(results.winners[0]), { prize: 'บัตรกำนัล 500 บาท', code: 'P1', name: 'คนที่ 1', at: t0 });
assert.deepEqual(plain(results.winners[4]), { prize: 'ทองคำแท่ง 1 สลึง', code: '', name: 'แขก หน้างาน', at: t0 + 180000 });
const rt = new LuckyStore(storage, 'rt');
rt.addPrize('ของเดิม', 3);
rt.importPeople(rowsToPeople(exported[0].rows).people);
assert.deepEqual(plain(rt.restoreResults(results)), { winners: 5, skipped: 0, prizes: 2 });
const minute = t => Math.floor(t / 60000) * 60000;
assert.deepEqual(plain(rt.winners().map(w => [w.code, w.name, w.prize, w.at])),
    plain(src.winners().map(w => [w.code, w.name, w.prize, minute(w.at)])), 'same winners, prizes and draw times (to the minute)');
assert.deepEqual(plain(rt.prizes().map(p => [p.name, p.qty, p.given, p.left])), [['บัตรกำนัล 500 บาท', 2, 2, 0], ['ทองคำแท่ง 1 สลึง', 2, 2, 0]], 'file prizes replace the old list');
assert.equal(rt.currentPrize(), null, 'every prize given out');
assert.deepEqual(plain(rt.counts()), { total: 9, registered: 9, winners: 5, eligible: 4 });
assert.equal(rt.people.find(p => p.name === 'แขก หน้างาน').onSite, true, 'walk-in stays a walk-in');
assert.deepEqual(plain(new LuckyStore(storage, 'rt').state), plain(rt.state), 'restored results survive a restart');

// Restore rules: missing / repeated winners skipped, unknown prize name kept as text,
// over-given prize grows, drawing goes on from the first prize left, winners become "มา".
const small = new LuckyStore(storage, 'rt-small');
small.importPeople([{ code: 'A1', name: 'เอ หนึ่ง' }, { code: 'A2', name: 'เอ สอง' }, { code: '', name: 'บี ไม่มีรหัส' }]);
assert.deepEqual(plain(small.restoreResults({
    prizes: [{ name: 'ร่ม', qty: 3 }, { name: 'พัดลม', qty: 1 }, { name: '', qty: 1 }, { name: 'ผิด', qty: 0 }],
    winners: [
        { prize: 'พัดลม', code: 'A2', name: 'เอ สอง', at: t0 },
        { prize: 'พัดลม', code: '', name: 'บี  ไม่มีรหัส', at: null },
        { prize: 'ร่ม', code: 'A9', name: 'ไม่มีในรายชื่อ', at: t0 },
        { prize: 'ร่ม', code: 'A2', name: 'เอ สอง', at: t0 },
        { prize: 'ของที่ไม่มีในรายการ', code: 'A1', name: 'เอ หนึ่ง', at: t0 }
    ]
})), { winners: 3, skipped: 2, prizes: 2 });
assert.deepEqual(plain(small.prizes().map(p => [p.name, p.qty, p.given, p.left])), [['ร่ม', 3, 0, 3], ['พัดลม', 2, 2, 0]]);
assert.equal(small.currentPrize().name, 'ร่ม');
assert.deepEqual(plain(small.winners().map(w => [w.name, w.prize])), [['เอ สอง', 'พัดลม'], ['บี ไม่มีรหัส', 'พัดลม'], ['เอ หนึ่ง', 'ของที่ไม่มีในรายการ']]);
assert.equal(small.counts().registered, 3);
small.restoreResults({ prizes: null, winners: [{ prize: 'ร่ม', code: 'A1', name: 'เอ หนึ่ง', at: t0 }] });
assert.deepEqual(plain(small.prizes().map(p => [p.name, p.given])), [['ร่ม', 1], ['พัดลม', 0]], 'prizes: null keeps the current list');
// Files without results (plain names list, check-in file, empty sheets) restore nothing.
const asRows = sheet => sheet.rows.map(r => r.map(c => String(c && typeof c === 'object' ? c.v : c ?? '')));
assert.equal(resultsFromSheets(undefined), null);
assert.equal(resultsFromSheets([{ name: 'อื่น', rows: [['ชื่อ'], ['ก ข']] }]), null);
assert.equal(resultsFromSheets([{ name: 'ผู้ได้รางวัล', rows: asRows(winnersSheet([], when)) }, { name: 'รางวัล', rows: asRows(prizesSheet([], when)) }]), null);
assert.deepEqual(plain(resultsFromSheets([{ name: 'ผู้ได้รางวัล', rows: asRows(winnersSheet(pz.winners(), when)) }, { name: 'รางวัล', rows: asRows(prizesSheet([], when)) }])).prizes, null,
    'export from before any prize was set: winners only, current prize list stays');

// Reset after a rehearsal / clear all: prizes stay, all of them available again from the first.
pz.resetEvent();
assert.deepEqual(plain(pz.prizeSummary()), { total: 4, given: 0, left: 4 });
assert.equal(pz.currentPrize().id, voucher.id);
pz.selectPrize(gold.id);
pz.clearAll();
assert.equal(pz.prizes().length, 2);
assert.equal(pz.currentPrize().id, voucher.id);

// Saves from before prizes existed (winners as plain ids) load as winners without a prize.
saved.set('old', JSON.stringify({
    people: [{ id: 1, name: 'ก ข', reg: true }, { id: 2, name: 'ค ง', reg: true }, { id: 3, name: 'จ ฉ', reg: true }],
    winners: [2, 2, 9], sounds: { spin: null, win: null }, nextId: 4
}));
const old = new LuckyStore(storage, 'old');
assert.deepEqual(plain(old.state.winners), [{ id: 2, prizeId: null, prize: '', at: null }], 'duplicates and unknown ids dropped');
assert.equal(old.hasWon(2), true);
assert.deepEqual(plain(old.eligible().map(p => p.id)), [1, 3]);
assert.deepEqual(plain(old.state.prizes), []);
assert.deepEqual(plain(old.winners().map(w => [w.name, w.prize])), [['ค ง', '']]);
assert.equal(winnersSheet(old.winners(), when).rows[5][5].v, '', 'unknown draw time stays empty');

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

// Prize on the stage: big line before the spin (head count underneath), in the label while
// spinning, and with the winner. Without a prize the banner stays as before.
handlers.onLuckyShow({ names: names(3), prize: 'ทองคำ 1 สลึง' });
assert.equal(elements.luckyLabel.textContent, 'พร้อมจับรางวัล');
assert.equal(elements.luckyName.textContent, 'ทองคำ 1 สลึง');
assert.equal(elements.luckySub.textContent, 'ผู้มีสิทธิ์ลุ้น 3 คน');
handlers.onLuckyUpdate({ names: names(4), prize: 'บัตรกำนัล 500 บาท' });
assert.equal(elements.luckyName.textContent, 'บัตรกำนัล 500 บาท');
assert.equal(elements.luckySub.textContent, 'ผู้มีสิทธิ์ลุ้น 4 คน');
handlers.onLuckySpin({ id: ++spinId, names: names(4), winner: 2, duration: 6000, sounds: {}, prize: 'บัตรกำนัล 500 บาท' });
assert.equal(elements.luckyLabel.textContent, 'กำลังสุ่ม… · บัตรกำนัล 500 บาท');
for (let i = 0; i < 1000 && done.length < spinId; i++) { clock += 16; frameCallback(clock); }
assert.equal(elements.luckyLabel.textContent, '🎉 ผู้ได้รับ บัตรกำนัล 500 บาท 🎉');
assert.equal(elements.luckyName.textContent, 'คนที่ 3');
handlers.onLuckyShow({ names: names(3) });
assert.equal(elements.luckyName.textContent, 'ผู้มีสิทธิ์ลุ้น 3 คน', 'no prize: head count is the big line');
assert.equal(elements.luckySub.textContent, '');
runSpin(3, 1, ++spinId);
assert.equal(elements.luckyLabel.textContent, '🎉 ขอแสดงความยินดี 🎉');

// Hold during a spin: nothing is reported.
handlers.onLuckySpin({ id: 999, names: names(5), winner: 2, duration: 6000, sounds: {} });
handlers.onShowHold();
assert.equal(frameCallback, null);
assert.equal(done.length, spinId);
// Invalid spin requests are ignored.
handlers.onLuckySpin({ id: 1000, names: [], winner: 0 });
handlers.onLuckySpin({ id: 1001, names: names(3), winner: 3 });
assert.equal(frameCallback, null);

console.log('Lucky draw: import mapping, search, registration, walk-ins, winners, prizes (order, auto-advance, old saves), 3-sheet export + import of results, persistence, reset, fair pick, wheel landing and stage prize banner checks passed.');
