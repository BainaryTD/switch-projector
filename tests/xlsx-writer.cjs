const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { buildXlsx, crc32 } = require('../lib/xlsx-writer');
const { readXlsx, readSheet } = require('../lib/sheet-reader');

// CRC-32 of "123456789" is the standard check value.
assert.equal(crc32(Buffer.from('123456789')), 0xCBF43926);

const sheet = {
    sheetName: 'ผู้เข้าร่วม',
    columns: [8, 14, 36, 26, 20],
    freezeRows: 7,
    rows: [
        [{ v: 'รายชื่อผู้เข้าร่วมงาน', s: 'title' }],
        [{ v: 'Export เมื่อ', s: 'bold' }, '4 ธ.ค. 2569 09:05 น.'],
        [{ v: 'รายชื่อทั้งหมด', s: 'bold' }, 3, 'คน'],
        [{ v: 'มา', s: 'bold' }, 2, 'คน'],
        [{ v: 'ไม่มา', s: 'bold' }, 1, 'คน'],
        [],
        ['ลำดับ', 'รหัส', 'ชื่อ-นามสกุล', 'แผนก', 'สถานะ'].map(v => ({ v, s: 'header' })),
        [1, '00123', 'นายสมชาย ใจดี', 'ไอที & ระบบ <ทดสอบ>', 'มา'].map(v => ({ v, s: 'cell' })),
        [2, '', 'Mr. "John" O\'Brien', '', 'ไม่มา'].map(v => ({ v, s: 'cell' })),
        [3, 'T3', 'แขก\u0007 หน้างาน', '', 'มา (เพิ่มหน้างาน)'].map(v => ({ v, s: 'cell' }))
    ]
};
const buf = buildXlsx(sheet, new Date(2026, 11, 4, 9, 5));

// Read it back with our own reader: same text, numbers stay numbers, leading zeros kept.
const rows = readXlsx(buf);
assert.deepEqual(rows.slice(0, 5), [
    ['รายชื่อผู้เข้าร่วมงาน'],
    ['Export เมื่อ', '4 ธ.ค. 2569 09:05 น.'],
    ['รายชื่อทั้งหมด', '3', 'คน'],
    ['มา', '2', 'คน'],
    ['ไม่มา', '1', 'คน']
]);
assert.deepEqual(rows[6], ['ลำดับ', 'รหัส', 'ชื่อ-นามสกุล', 'แผนก', 'สถานะ']);
assert.deepEqual(rows[7], ['1', '00123', 'นายสมชาย ใจดี', 'ไอที & ระบบ <ทดสอบ>', 'มา']);
assert.deepEqual(rows[8], ['2', '', 'Mr. "John" O\'Brien', '', 'ไม่มา']);
assert.deepEqual(rows[9], ['3', 'T3', 'แขก หน้างาน', '', 'มา (เพิ่มหน้างาน)'], 'control characters are dropped');

// Inspect the package: valid zip entries (CRC matches), styles used, frozen header, widths, sheet name.
const entries = {};
const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
let p = buf.readUInt32LE(eocd + 16);
for (let i = 0; i < buf.readUInt16LE(eocd + 10); i++) {
    const nameLen = buf.readUInt16LE(p + 28);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const local = buf.readUInt32LE(p + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = zlib.inflateRawSync(buf.subarray(start, start + buf.readUInt32LE(p + 20)));
    assert.equal(crc32(data), buf.readUInt32LE(p + 16), `CRC of ${name}`);
    entries[name] = data.toString('utf8');
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
}
assert.deepEqual(Object.keys(entries).sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
const ws = entries['xl/worksheets/sheet1.xml'];
assert.match(ws, /<pane ySplit="7" topLeftCell="A8" activePane="bottomLeft" state="frozen"\/>/);
assert.match(ws, /<col min="3" max="3" width="36" customWidth="1"\/>/);
assert.match(ws, /<c r="A1" s="3" t="inlineStr">/, 'title style');
assert.match(ws, /<c r="A7" s="2" t="inlineStr">/, 'header style');
assert.match(ws, /<c r="B3" ><v>3<\/v><\/c>|<c r="B3"><v>3<\/v><\/c>/, 'counts are numbers');
assert.match(ws, /<c r="B8" s="4" t="inlineStr"><is><t xml:space="preserve">00123<\/t>/, 'codes are text');
assert.match(entries['xl/workbook.xml'], /<sheet name="ผู้เข้าร่วม" sheetId="1" r:id="rId1"\/>/);

// The file on disk opens through the normal reader too.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xlsx-writer-'));
const file = path.join(tmp, 'ผู้เข้าร่วม-2026-12-04.xlsx');
fs.writeFileSync(file, buf);
assert.equal(readSheet(file)[7][2], 'นายสมชาย ใจดี');
fs.rmSync(tmp, { recursive: true, force: true });

console.log('xlsx writer: zip/CRC, Thai text, numbers vs text codes, XML escaping, styles, frozen header and column widths checks passed.');
