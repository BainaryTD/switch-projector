// Reads a names file for the lucky draw into rows of strings (row[col]).
// Supports .xlsx/.xlsm (readSheet: first worksheet · readWorkbook: every worksheet, e.g. the
// winners and prizes sheets of a lucky draw export) and .csv/.txt. No external dependency:
// an .xlsx file is a zip of XML files, unpacked here with Node's zlib.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function zipReader(buf) {
    const min = Math.max(0, buf.length - 65557);
    let eocd = -1;
    for (let i = buf.length - 22; i >= min; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('NOT_ZIP');
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    const entries = new Map();
    for (let n = 0; n < count; n++) {
        if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('BAD_ZIP');
        const nameLen = buf.readUInt16LE(p + 28);
        entries.set(buf.toString('utf8', p + 46, p + 46 + nameLen).toLowerCase(), {
            method: buf.readUInt16LE(p + 10),
            size: buf.readUInt32LE(p + 20),
            offset: buf.readUInt32LE(p + 42)
        });
        p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    }
    return name => {
        const e = entries.get(name.toLowerCase());
        if (!e) return null;
        if (buf.readUInt32LE(e.offset) !== 0x04034b50) throw new Error('BAD_ZIP');
        const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
        const data = buf.subarray(start, start + e.size);
        if (e.method === 0) return data.toString('utf8');
        if (e.method === 8) return zlib.inflateRawSync(data).toString('utf8');
        throw new Error('BAD_ZIP');
    };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeXml(s) {
    return s
        .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
            const k = e.toLowerCase();
            if (k[0] !== '#') return ENTITIES[k];
            return String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
        })
        .replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}

// Text of a shared/inline string: all <t> runs, without phonetic (<rPh>) hints.
function textOf(xml) {
    const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    let out = '';
    const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    let m;
    while ((m = re.exec(clean))) out += decodeXml(m[1]);
    return out;
}

function parseSharedStrings(xml) {
    if (!xml) return [];
    const list = [];
    const re = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
    let m;
    while ((m = re.exec(xml))) list.push(textOf(m[1] || ''));
    return list;
}

function colIndex(letters) {
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
}

function parseSheet(xml, shared) {
    const rows = [];
    const rowRe = /<row\b([^>]*?)(\/>|>([\s\S]*?)<\/row>)/g;
    let rm;
    let nextRow = 0;
    while ((rm = rowRe.exec(xml))) {
        const r = /\br="(\d+)"/.exec(rm[1]);
        const rowIndex = r ? parseInt(r[1], 10) - 1 : nextRow;
        nextRow = rowIndex + 1;
        if (rm[2] === '/>') continue;
        const cells = [];
        const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
        let cm;
        let nextCol = 0;
        while ((cm = cellRe.exec(rm[3]))) {
            const attrs = cm[1];
            const body = cm[2] || '';
            const ref = /\br="([A-Z]+)\d+"/.exec(attrs);
            const col = ref ? colIndex(ref[1]) : nextCol;
            nextCol = col + 1;
            const type = (/\bt="(\w+)"/.exec(attrs) || [])[1];
            let value;
            if (type === 'inlineStr') {
                value = textOf(body);
            } else {
                const v = /<v>([\s\S]*?)<\/v>/.exec(body);
                const raw = v ? decodeXml(v[1]) : '';
                if (type === 's') value = shared[parseInt(raw, 10)] ?? '';
                else if (type === 'b') value = raw === '1' ? 'TRUE' : raw ? 'FALSE' : '';
                else value = raw;
            }
            cells[col] = value.trim();
        }
        rows[rowIndex] = Array.from(cells, c => c ?? '');
    }
    return Array.from(rows, row => row || []);
}

// Worksheets in workbook order: [{ name, path }] (falls back to sheet1.xml without a name).
function sheetPaths(read) {
    const workbook = read('xl/workbook.xml');
    const rels = read('xl/_rels/workbook.xml.rels');
    const targets = new Map();
    const relRe = /<Relationship\b[^>]*>/g;
    let m;
    while (rels && (m = relRe.exec(rels))) {
        const id = /\bId="([^"]+)"/.exec(m[0]);
        const target = /\bTarget="([^"]+)"/.exec(m[0]);
        if (id && target) {
            const t = decodeXml(target[1]);
            targets.set(id[1], t.startsWith('/') ? t.slice(1) : `xl/${t}`);
        }
    }
    const sheets = [];
    const sheetRe = /<sheet\b[^>]*>/g;
    while (workbook && (m = sheetRe.exec(workbook))) {
        const rid = /\b[\w]+:id="([^"]+)"/.exec(m[0]);
        const name = /\bname="([^"]*)"/.exec(m[0]);
        if (rid && targets.has(rid[1])) sheets.push({ name: name ? decodeXml(name[1]) : '', path: targets.get(rid[1]) });
    }
    return sheets.length ? sheets : [{ name: '', path: 'xl/worksheets/sheet1.xml' }];
}

// Every worksheet: [{ name, rows }]. The first one must exist; later missing ones are skipped.
function readXlsxBook(buf) {
    const read = zipReader(buf);
    const shared = parseSharedStrings(read('xl/sharedStrings.xml'));
    const book = [];
    sheetPaths(read).forEach(({ name, path: sheetPath }, index) => {
        const xml = read(sheetPath);
        if (!xml && index === 0) throw new Error('NO_SHEET');
        if (xml) book.push({ name, rows: parseSheet(xml, shared) });
    });
    return book;
}

// First worksheet only (the names / attendance list).
const readXlsx = buf => readXlsxBook(buf)[0].rows;

// Windows-874 (Thai) - what Excel uses for "CSV (Comma delimited)" on Thai Windows.
const CP874_EXTRA = {
    0x80: '€', 0x85: '…', 0x91: '‘', 0x92: '’', 0x93: '“',
    0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0xA0: ' '
};
function decodeWindows874(buf) {
    let s = '';
    for (const b of buf) {
        if (b < 0x80) s += String.fromCharCode(b);
        else if (b >= 0xA1 && b <= 0xFB) s += String.fromCharCode(b + 0x0D60);
        else s += CP874_EXTRA[b] || '�';
    }
    return s;
}

function decodeText(buf) {
    if (buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) return buf.toString('utf8', 3);
    if (buf[0] === 0xFF && buf[1] === 0xFE) return buf.toString('utf16le', 2);
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
        return decodeWindows874(buf);
    }
}

function parseCsv(text) {
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const count = d => firstLine.split(d).length;
    const delim = [',', '\t', ';'].reduce((best, d) => (count(d) > count(best) ? d : best), ',');
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c !== '"') field += c;
            else if (text[i + 1] === '"') { field += '"'; i++; }
            else quoted = false;
        } else if (c === '"' && field === '') {
            quoted = true;
        } else if (c === delim) {
            row.push(field.trim()); field = '';
        } else if (c === '\r' || c === '\n') {
            row.push(field.trim()); rows.push(row); row = []; field = '';
            if (c === '\r' && text[i + 1] === '\n') i++;
        } else {
            field += c;
        }
    }
    if (field !== '' || row.length) { row.push(field.trim()); rows.push(row); }
    return rows;
}

// Every sheet of a file: [{ name, rows }] (a CSV is one sheet without a name).
function readWorkbook(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.xls') throw new Error('XLS_OLD');
    if (!['.xlsx', '.xlsm', '.csv', '.txt'].includes(ext)) throw new Error('UNSUPPORTED');
    const buf = fs.readFileSync(filePath);
    if (ext === '.csv' || ext === '.txt') return [{ name: '', rows: parseCsv(decodeText(buf)) }];
    return readXlsxBook(buf);
}

const readSheet = filePath => readWorkbook(filePath)[0].rows;

module.exports = { readSheet, readWorkbook, readXlsx, readXlsxBook, parseCsv, decodeText, parseSheet, parseSharedStrings };
