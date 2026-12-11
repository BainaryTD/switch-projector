const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readSheet, readWorkbook, parseCsv, decodeText } = require('../lib/sheet-reader');

// Both fixtures were saved by Microsoft Excel from the same sheet (fake names).
const expected = [
    ['รายชื่อพนักงาน (ข้อมูลสมมติสำหรับทดสอบ)'],
    ['ลำดับ', 'รหัสพนักงาน', 'คำนำหน้า', 'ชื่อ', 'นามสกุล', 'แผนก'],
    ['1', 'T001', 'นาย', 'สมชาย', 'ทดสอบดี', 'ฝ่ายผลิต'],
    ['2', 'T002', 'นางสาว', 'สมหญิง', 'ใจงาม', 'บัญชี'],
    ['3', 'T003', 'นาง', 'มาลี', 'ศรีสุข', 'ไอที & ระบบ <ทดสอบ>'],
    ['4', 'T002', 'นาย', 'ซ้ำ', 'รหัสเดิม', 'บัญชี'],
    [],
    ['5', 'T005', 'Mr.', 'John', 'Sample', 'QA']
];
const fixture = name => path.join(__dirname, 'fixtures', name);
const trimRow = row => { const r = [...row]; while (r.length && r[r.length - 1] === '') r.pop(); return r; };

// .xlsx: first worksheet only (the fixture has a 2nd sheet that must be ignored), entities decoded.
assert.deepEqual(readSheet(fixture('names-excel.xlsx')), expected);
// readWorkbook: every sheet in workbook order with its tab name (first one = readSheet).
const book = readWorkbook(fixture('names-excel.xlsx'));
assert.deepEqual(book.map(s => s.name), ['รายชื่อ', 'อื่น']);
assert.deepEqual(book[0].rows, expected);
assert.deepEqual(book[1].rows[0], ['ชื่อ']);
assert.deepEqual(readWorkbook(fixture('names-excel-thai.csv')).map(s => s.name), [''], 'a CSV is one sheet without a name');
// Excel "CSV (Comma delimited)" on Thai Windows is Windows-874, not UTF-8.
assert.deepEqual(readSheet(fixture('names-excel-thai.csv')).map(trimRow), expected);

// UTF-8 CSV with BOM, quotes, embedded comma/newline and CRLF.
assert.deepEqual(parseCsv(decodeText(Buffer.from('﻿ชื่อ,แผนก\r\n"ใจดี, สมชาย","บัญชี\r\nการเงิน"\r\n"a ""b""",x', 'utf8'))), [
    ['ชื่อ', 'แผนก'], ['ใจดี, สมชาย', 'บัญชี\r\nการเงิน'], ['a "b"', 'x']
]);
// Tab-separated (copy from Excel into a .txt) is detected.
assert.deepEqual(parseCsv('ชื่อ\tรหัส\nสมชาย\t1'), [['ชื่อ', 'รหัส'], ['สมชาย', '1']]);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lucky-sheet-'));
const write = (name, data) => { const p = path.join(tmp, name); fs.writeFileSync(p, data); return p; };
assert.throws(() => readSheet(write('old.xls', 'x')), /XLS_OLD/);
assert.throws(() => readSheet(write('broken.xlsx', 'not a zip file at all')), /NOT_ZIP/);
assert.throws(() => readSheet(write('names.pdf', 'x')), /UNSUPPORTED/);
fs.rmSync(tmp, { recursive: true, force: true });

console.log('Sheet reader: Excel xlsx (first sheet + all sheets with names), Thai Windows-874 CSV, UTF-8 CSV quoting, tab detection and error checks passed.');
