// Check-in program ("ลงชื่อเข้างาน"): import the name list, check people in at the desk,
// export the attendance file for the projector app. Same data rules as the lucky draw
// page (LuckyDraw.js); its own storage key and its own data folder (registration-main.js).
import { LuckyStore, rowsToPeople, normalize, MIN_QUERY, attendanceSheet } from './components/LuckyDraw.js';

const STORAGE_KEY = 'projector.registration.v1';
const IMPORT_ERRORS = {
    XLS_OLD: 'ไฟล์ .xls รุ่นเก่าอ่านไม่ได้ — เปิดใน Excel แล้วบันทึกเป็น .xlsx ก่อน',
    NOT_ZIP: 'อ่านไฟล์ Excel ไม่ได้ — ไฟล์อาจเสีย หรือตั้งรหัสผ่านไว้',
    BAD_ZIP: 'อ่านไฟล์ Excel ไม่ได้ — ไฟล์อาจเสีย หรือตั้งรหัสผ่านไว้',
    NO_SHEET: 'ไม่พบแผ่นงานในไฟล์',
    UNSUPPORTED: 'รองรับเฉพาะไฟล์ .xlsx และ .csv'
};
const COLORS = ['#e63946', '#f4a261', '#e9c46a', '#2a9d8f', '#457b9d', '#9b5de5', '#f15bb5', '#00bbf9', '#06d6a0', '#fb8500'];
const TITLES = /^(นางสาว|นาย|นาง|น\.ส\.|mr\.?\s*|mrs\.?\s*|ms\.?\s*|miss\s*)/i;

const api = window.regAPI;
const store = new LuckyStore(localStorage, STORAGE_KEY);
const $ = id => document.getElementById(id);
const el = {
    stats: $('stats'), search: $('search'), results: $('results'), regStatus: $('regStatus'), setupStatus: $('setupStatus'),
    importBtn: $('btnImport'), exportBtn: $('btnExport'), clearBtn: $('btnClear'),
    clearDialog: $('clearDialog'), clearClose: $('btnClearClose'), resetCheckins: $('btnResetCheckins'), clearAll: $('btnClearAll'),
    filters: $('filters'), filterButtons: [...document.querySelectorAll('#filters button')],
    countAll: $('countAll'), countPresent: $('countPresent'), countAbsent: $('countAbsent')
};
// Which list shows while the search box is empty: all · present (checked in) · absent.
let filter = 'all';
const FILTER_EMPTY = {
    present: ['🕒', 'ยังไม่มีใครลงชื่อ'],
    absent: ['🎉', 'ลงชื่อครบทุกคนแล้ว']
};

const node = (tag, className, text) => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
};
const fileName = p => String(p).split(/[\\/]/).pop();
const saved = text => text + (store.error ? ' — แต่บันทึกข้อมูลไม่ได้ กรุณาตรวจสอบพื้นที่จัดเก็บ' : '');
const initialOf = name => (String(name).replace(TITLES, '').replace(/^[เแโใไ]+/, '').trim()[0] || '?').toUpperCase();
const colorOf = name => COLORS[[...String(name)].reduce((h, ch) => (h * 31 + ch.codePointAt(0)) >>> 0, 7) % COLORS.length];

function renderStats() {
    const r = store.attendance();
    el.stats.replaceChildren(...[
        ['รายชื่อทั้งหมด', r.total],
        ['มาแล้ว', r.present, true],
        ['ยังไม่มา', r.absent]
    ].map(([label, value, key]) => {
        const box = node('div', key ? 'stat key' : 'stat');
        box.append(node('b', '', value.toLocaleString()), node('span', '', label));
        return box;
    }));
    el.exportBtn.disabled = r.total === 0;
}

function personRow(p) {
    const row = node('div', 'row');
    const avatar = node('div', 'avatar', initialOf(p.name));
    avatar.style.background = colorOf(p.name);
    const who = node('div', 'who');
    who.append(node('div', 'name', p.name));
    who.title = p.name;
    const meta = node('div', 'meta');
    if (p.reg) meta.append(node('span', 'ok-text', '✓ ลงชื่อแล้ว'));
    const rest = [p.code, p.dept, p.onSite ? 'เพิ่มหน้างาน' : ''].filter(Boolean).join(' · ');
    if (rest) meta.append(document.createTextNode(meta.childNodes.length ? ` · ${rest}` : rest));
    if (meta.childNodes.length) who.append(meta);
    row.append(avatar, who);
    if (p.reg) {
        row.classList.add('done');
        const undo = node('button', 'btn-undo', 'ยกเลิก');
        undo.setAttribute('aria-label', `ยกเลิกการลงชื่อ ${p.name}`);
        undo.onclick = e => { e.stopPropagation(); undoCheckin(p); };
        row.append(undo);
    } else {
        row.classList.add('can');
        const btn = node('button', 'btn-checkin', 'ลงชื่อ');
        btn.setAttribute('aria-label', `ลงชื่อ ${p.name}`);
        btn.onclick = e => { e.stopPropagation(); checkin(p); };
        row.onclick = () => checkin(p);
        row.append(btn);
    }
    return row;
}

function emptyState(icon, text) {
    const box = node('div', 'empty');
    box.append(node('div', 'empty-icon', icon), node('div', '', text));
    return box;
}

function renderFilters(searching) {
    const r = store.attendance();
    el.countAll.textContent = r.total.toLocaleString();
    el.countPresent.textContent = r.present.toLocaleString();
    el.countAbsent.textContent = r.absent.toLocaleString();
    for (const b of el.filterButtons) b.setAttribute('aria-pressed', String(b.dataset.filter === filter));
    el.filters.hidden = searching || r.total === 0;
}

function renderResults() {
    const text = el.search.value.trim();
    const searching = normalize(text).length >= MIN_QUERY;
    renderFilters(searching);
    if (!searching) {
        // Empty search box: the list chosen with the filter buttons (in list order).
        if (!store.people.length) {
            el.results.replaceChildren(emptyState('📋', 'ยังไม่มีรายชื่อ — กด "📥 นำเข้ารายชื่อ" ด้านบน\nหรือพิมพ์ชื่อเพื่อเพิ่มทีละคน'));
            return;
        }
        const list = filter === 'all' ? store.people : store.people.filter(p => Boolean(p.reg) === (filter === 'present'));
        el.results.replaceChildren(...(list.length ? list.map(personRow) : [emptyState(...FILTER_EMPTY[filter])]));
        return;
    }
    const found = store.search(text);
    const items = [];
    if (!found.length) items.push(emptyState('🤔', 'ไม่พบชื่อนี้ในรายชื่อ'));
    items.push(...found.map(personRow));
    const add = node('div', 'row add', `+ เพิ่ม “${text}” เป็นชื่อใหม่และลงชื่อ`);
    add.onclick = () => addWalkIn(text);
    items.push(add);
    el.results.replaceChildren(...items);
}

function render() {
    renderStats();
    renderResults();
    el.clearAll.disabled = store.people.length === 0;
    el.resetCheckins.disabled = store.people.length === 0;
}

function afterCheckin(message) {
    el.regStatus.textContent = saved(message);
    el.search.value = '';
    el.search.focus();
    render();
}

function checkin(p) {
    if (store.register(p.id)) afterCheckin(`✓ ลงชื่อ ${p.name} แล้ว`);
}

function undoCheckin(p) {
    if (store.unregister(p.id)) {
        el.regStatus.textContent = saved(`ยกเลิกการลงชื่อ ${p.name} แล้ว`);
        render();
    }
}

function addWalkIn(text) {
    const p = store.addOnSite(text);
    if (p) afterCheckin(`✓ เพิ่มและลงชื่อ ${p.name} แล้ว`);
}

el.search.addEventListener('input', renderResults);
for (const b of el.filterButtons) {
    b.addEventListener('click', () => {
        filter = b.dataset.filter;
        el.results.scrollTop = 0;
        renderResults();
    });
}
el.search.addEventListener('keydown', e => {
    if (e.key === 'Escape') { el.search.value = ''; renderResults(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const open = store.search(el.search.value).filter(p => !p.reg);
    if (open.length === 1) checkin(open[0]);
    else if (open.length > 1) el.regStatus.textContent = `พบ ${open.length} คน — คลิกเลือกชื่อที่ต้องการ`;
});

el.importBtn.addEventListener('click', async () => {
    const result = await api.openNames();
    if (!result) return;
    const name = fileName(result.file);
    if (result.error) {
        el.setupStatus.textContent = IMPORT_ERRORS[result.error] || `อ่านไฟล์ ${name} ไม่ได้ (${result.error})`;
        return;
    }
    const { people, skipped, hasStatus } = rowsToPeople(result.rows);
    if (!people.length) {
        el.setupStatus.textContent = `ไม่พบรายชื่อใน ${name} — ต้องมีคอลัมน์ "ชื่อ-นามสกุล" หรือ "ชื่อ" กับ "นามสกุล"`;
        return;
    }
    const total = store.counts().total;
    if (total && !window.confirm(`นำเข้า ${people.length} รายชื่อจาก ${name} แทนรายชื่อเดิม ${total} คน?\nการลงชื่อเดิมจะถูกล้าง`)) return;
    store.importPeople(people);
    const came = hasStatus ? ` · ลงชื่อมาแล้ว ${people.filter(p => p.reg).length} คน` : '';
    el.setupStatus.textContent = saved(`✓ นำเข้า ${people.length} รายชื่อจาก ${name}${came}${skipped ? ` (ข้ามรหัสซ้ำ ${skipped} แถว)` : ''}`);
    el.regStatus.textContent = '';
    el.search.focus();
    render();
});

el.exportBtn.addEventListener('click', async () => {
    const report = store.attendance();
    if (!report.total) return;
    const result = await api.exportAttendance(attendanceSheet(report, new Date()));
    if (!result) return;
    if (result.error) {
        el.setupStatus.textContent = result.error === 'BUSY'
            ? `บันทึก ${fileName(result.file)} ไม่ได้ — ไฟล์นี้เปิดอยู่ใน Excel ให้ปิดก่อนแล้ว Export ใหม่`
            : `บันทึกไฟล์ไม่ได้ (${result.error})`;
        return;
    }
    el.setupStatus.textContent = `✓ Export แล้ว: ${result.file} — มา ${report.present} · ยังไม่มา ${report.absent} · นำไฟล์นี้ไป "นำเข้ารายชื่อ" ที่เครื่องจอเวที`;
});

el.clearBtn.addEventListener('click', () => el.clearDialog.showModal());
el.clearClose.addEventListener('click', () => el.clearDialog.close());
el.clearDialog.addEventListener('click', e => { if (e.target === el.clearDialog) el.clearDialog.close(); });

el.resetCheckins.addEventListener('click', () => {
    const c = store.counts();
    if (!window.confirm(`ล้างการลงชื่อ?\nคนที่ลงชื่อแล้ว ${c.registered} คนจะกลับเป็น "ยังไม่มา" และชื่อที่เพิ่มหน้างานจะถูกลบ`)) return;
    store.resetEvent();
    el.clearDialog.close();
    el.setupStatus.textContent = saved('✓ ล้างการลงชื่อแล้ว รายชื่อยังอยู่');
    el.regStatus.textContent = '';
    render();
});

el.clearAll.addEventListener('click', () => {
    const c = store.counts();
    if (!window.confirm(`ล้างรายชื่อทั้งหมด ${c.total} คน?\nการลงชื่อ (${c.registered} คน) จะถูกลบด้วย กู้คืนไม่ได้\n\nถ้ายังไม่ได้ Export ให้กด "ยกเลิก" แล้ว Export ก่อน`)) return;
    store.clearAll();
    el.clearDialog.close();
    el.setupStatus.textContent = saved(`✓ ล้างรายชื่อทั้งหมดแล้ว (${c.total} คน) — นำเข้ารายชื่อใหม่ได้`);
    el.regStatus.textContent = '';
    render();
});

if (store.error) el.setupStatus.textContent = 'อ่านข้อมูลที่บันทึกไว้ไม่ได้ — เริ่มจากรายการว่าง';
render();
el.search.focus();
