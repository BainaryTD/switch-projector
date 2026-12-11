// Lucky draw data: imported names, on-site registration, winners and chosen sounds.
// Pure logic + localStorage persistence (no DOM), so it can be unit-tested.
export const LUCKY_KEY = 'projector.luckydraw.v1';
export const MIN_QUERY = 2;

const headerKey = s => String(s || '').toLowerCase().replace(/[\s\-_.()]/g, '');
const ROLES = [
    ['title', h => ['คำนำหน้า', 'คำนำหน้าชื่อ', 'title', 'prefix'].includes(h)],
    ['last', h => ['นามสกุล', 'สกุล', 'lastname', 'surname'].includes(h)],
    ['full', h => ['ชื่อนามสกุล', 'ชื่อสกุล', 'ชื่อและนามสกุล', 'ชื่อพนักงาน', 'fullname', 'name', 'employeename'].includes(h)],
    ['first', h => ['ชื่อ', 'ชื่อจริง', 'firstname'].includes(h)],
    ['dept', h => ['แผนก', 'ฝ่าย', 'หน่วยงาน', 'สังกัด', 'department', 'dept', 'section', 'division'].some(k => h.includes(k))],
    ['code', h => h.includes('รหัส') || ['code', 'empcode', 'employeecode', 'employeeid', 'empid', 'empno', 'id'].includes(h)],
    // attendance files exported by the check-in program (and the lucky draw page)
    ['status', h => ['สถานะ', 'การเข้าร่วม', 'status', 'attendance'].includes(h)]
];

// "มา" / "มา (เพิ่มหน้างาน)" = came; "ไม่มา" (or empty) = did not come.
const cameFrom = value => {
    const v = String(value || '').trim().toLowerCase();
    return v.startsWith('มา') || ['present', 'yes', 'y', '1', 'true', '✓'].includes(v);
};

function headerColumns(row) {
    const cols = {};
    row.forEach((cell, index) => {
        const h = headerKey(cell);
        if (!h) return;
        const role = ROLES.find(([, test]) => test(h));
        if (role && cols[role[0]] === undefined) cols[role[0]] = index;
    });
    return cols.full !== undefined || cols.first !== undefined ? cols : null;
}

// Rows of strings (from an Excel/CSV file) -> people. Looks for a header row with a
// name column ("ชื่อ-นามสกุล", "ชื่อ" + "นามสกุล", "Name" …); without one, the first
// text column is taken as names. Duplicate employee codes are skipped.
export function rowsToPeople(rows) {
    const clean = (rows || []).map(r => (r || []).map(v => String(v ?? '').trim()));
    let start = 0;
    let cols = null;
    for (let i = 0; i < Math.min(clean.length, 10); i++) {
        cols = headerColumns(clean[i]);
        if (cols) { start = i + 1; break; }
    }
    if (!cols) {
        const width = Math.max(0, ...clean.map(r => r.length));
        let nameCol = -1;
        for (let c = 0; c < width && nameCol < 0; c++) {
            if (clean.some(r => r[c] && !/^[\d\s.,-]+$/.test(r[c]))) nameCol = c;
        }
        if (nameCol < 0) return { people: [], skipped: 0, header: false };
        cols = { full: nameCol };
    }
    const at = (row, key) => (cols[key] === undefined ? '' : row[cols[key]] || '');
    const people = [];
    const codes = new Set();
    let skipped = 0;
    for (const row of clean.slice(start)) {
        let name = at(row, 'full');
        if (!name) {
            const first = `${at(row, 'title')}${at(row, 'first')}`;
            name = [first, at(row, 'last')].filter(Boolean).join(' ');
        } else if (cols.title !== undefined && at(row, 'title') && !name.startsWith(at(row, 'title'))) {
            name = at(row, 'title') + name;
        }
        name = name.replace(/\s+/g, ' ').trim();
        if (!name) continue;
        const code = at(row, 'code');
        if (code) {
            if (codes.has(code)) { skipped++; continue; }
            codes.add(code);
        }
        const person = { code, name, dept: at(row, 'dept') };
        if (cols.status !== undefined) {
            const status = at(row, 'status');
            person.reg = cameFrom(status);
            person.onSite = person.reg && status.includes('เพิ่มหน้างาน');
        }
        people.push(person);
    }
    return { people, skipped, header: start > 0, hasStatus: cols.status !== undefined };
}

export const normalize = s => String(s || '').normalize('NFC').toLowerCase().replace(/[\s​]/g, '');
const TITLES = /^(นางสาว|นาย|นาง|น\.ส\.|mr\.?|mrs\.?|ms\.?|miss)/;

// Unbiased random index in [0, n) from a 32-bit random source (crypto by default).
export function pickIndex(n, rand32 = () => crypto.getRandomValues(new Uint32Array(1))[0]) {
    if (!Number.isInteger(n) || n < 1) return -1;
    const limit = Math.floor(0x100000000 / n) * n;
    let x;
    do { x = rand32(); } while (x >= limit);
    return x % n;
}

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const pad = n => String(n).padStart(2, '0');
// "4 ธ.ค. 2569 10:05 น."
export const thaiDateTime = d => `${d.getDate()} ${TH_MONTHS[d.getMonth()]} ${d.getFullYear() + 543} ${pad(d.getHours())}:${pad(d.getMinutes())} น.`;
export const attendanceFileName = d => `ผู้เข้าร่วม-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.xlsx`;

// Attendance report -> one worksheet: summary on top, then everyone with มา/ไม่มา.
export function attendanceSheet(report, now = new Date()) {
    const header = ['ลำดับ', 'รหัส', 'ชื่อ-นามสกุล', 'แผนก', 'สถานะ'].map(v => ({ v, s: 'header' }));
    return {
        fileName: attendanceFileName(now),
        sheetName: 'ผู้เข้าร่วม',
        columns: [8, 14, 36, 26, 20],
        freezeRows: 7,
        rows: [
            [{ v: 'รายชื่อผู้เข้าร่วมงาน', s: 'title' }],
            [{ v: 'Export เมื่อ', s: 'bold' }, thaiDateTime(now)],
            [{ v: 'รายชื่อทั้งหมด', s: 'bold' }, report.total, 'คน'],
            [{ v: 'มา', s: 'bold' }, report.present, 'คน'],
            [{ v: 'ไม่มา', s: 'bold' }, report.absent, 'คน'],
            [],
            header,
            ...report.rows.map(r => [r.no, r.code, r.name, r.dept, r.status].map(v => ({ v, s: 'cell' })))
        ]
    };
}

// Winners -> second worksheet "ผู้ได้รางวัล" in draw order, with the prize and the time.
export function winnersSheet(winners, now = new Date()) {
    const header = ['ลำดับ', 'รางวัล', 'รหัส', 'ชื่อ-นามสกุล', 'แผนก', 'เวลา'].map(v => ({ v, s: 'header' }));
    return {
        sheetName: 'ผู้ได้รางวัล',
        columns: [8, 30, 14, 36, 26, 22],
        freezeRows: 5,
        rows: [
            [{ v: 'รายชื่อผู้ได้รางวัล', s: 'title' }],
            [{ v: 'Export เมื่อ', s: 'bold' }, thaiDateTime(now)],
            [{ v: 'ผู้ได้รางวัล', s: 'bold' }, winners.length, 'คน'],
            [],
            header,
            ...winners.map((w, i) => [i + 1, w.prize || '', w.code || '', w.name, w.dept || '',
                Number.isFinite(w.at) ? thaiDateTime(new Date(w.at)) : ''].map(v => ({ v, s: 'cell' })))
        ]
    };
}

// Prize list -> third worksheet "รางวัล" (quantity, given out, left), so an export can be
// imported back with the prizes (see resultsFromSheets).
export function prizesSheet(prizes, now = new Date()) {
    const header = ['ลำดับ', 'รางวัล', 'จำนวน', 'แจกแล้ว', 'เหลือ'].map(v => ({ v, s: 'header' }));
    const sum = key => prizes.reduce((total, p) => total + p[key], 0);
    return {
        sheetName: PRIZES_SHEET,
        columns: [8, 36, 12, 12, 12],
        freezeRows: 7,
        rows: [
            [{ v: 'รายการรางวัล', s: 'title' }],
            [{ v: 'Export เมื่อ', s: 'bold' }, thaiDateTime(now)],
            [{ v: 'รางวัลทั้งหมด', s: 'bold' }, sum('qty'), 'รางวัล'],
            [{ v: 'แจกแล้ว', s: 'bold' }, sum('given'), 'รางวัล'],
            [{ v: 'เหลือ', s: 'bold' }, sum('left'), 'รางวัล'],
            [],
            header,
            ...prizes.map((p, i) => [i + 1, p.name, p.qty, p.given, p.left].map(v => ({ v, s: 'cell' })))
        ]
    };
}

// The lucky draw export: one file, attendance first (a names import reads the first sheet),
// then winners and prizes (an import of this file restores them too).
export const luckyWorkbook = (report, winners, prizes, now = new Date()) => ({
    fileName: attendanceFileName(now),
    sheets: [attendanceSheet(report, now), winnersSheet(winners, now), prizesSheet(prizes, now)]
});

// "4 ธ.ค. 2569 10:05 น." (thaiDateTime) -> timestamp, or null.
export function parseThaiDateTime(text) {
    const m = /^(\d{1,2}) (\S+) (\d{4}) (\d{1,2}):(\d{2})/.exec(String(text ?? '').trim());
    const month = m ? TH_MONTHS.indexOf(m[2]) : -1;
    if (month < 0) return null;
    const time = new Date(Number(m[3]) - 543, month, Number(m[1]), Number(m[4]), Number(m[5])).getTime();
    return Number.isFinite(time) ? time : null;
}

// Header row (within the first 10 rows) that has every given header; -> { row index, column of each }.
function findHeader(rows, wanted) {
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
        const keys = (rows[i] || []).map(headerKey);
        const cols = Object.fromEntries(Object.entries(wanted).map(([k, test]) => [k, keys.findIndex(test)]));
        if (Object.values(cols).every(c => c >= 0)) return { start: i + 1, cols };
    }
    return null;
}

// Rows of the "รางวัล" sheet -> [{ name, qty }] (rows without a name or a valid quantity are skipped).
export function rowsToPrizes(rows) {
    const found = findHeader(rows || [], { name: h => h === 'รางวัล', qty: h => h === 'จำนวน' });
    if (!found) return [];
    return rows.slice(found.start)
        .map(r => ({ name: cleanPrizeName((r || [])[found.cols.name]), qty: cleanQty((r || [])[found.cols.qty]) }))
        .filter(p => p.name && p.qty);
}

// Rows of the "ผู้ได้รางวัล" sheet -> [{ prize, code, name, at }] in draw order.
export function rowsToWinners(rows) {
    const found = findHeader(rows || [], {
        prize: h => h === 'รางวัล',
        name: h => ['ชื่อนามสกุล', 'ชื่อสกุล', 'ชื่อ', 'name', 'fullname'].includes(h),
        code: h => h.includes('รหัส') || h === 'code',
        time: h => h === 'เวลา' || h === 'time'
    });
    if (!found) return [];
    const at = (r, key) => String((r || [])[found.cols[key]] ?? '').trim();
    return rows.slice(found.start)
        .map(r => ({ prize: cleanPrizeName(at(r, 'prize')), code: at(r, 'code'), name: at(r, 'name').replace(/\s+/g, ' '), at: parseThaiDateTime(at(r, 'time')) }))
        .filter(w => w.name);
}

export const WINNERS_SHEET = 'ผู้ได้รางวัล';
export const PRIZES_SHEET = 'รางวัล';

// The extra sheets of an imported file -> results to restore, or null when it has none
// (a plain names list, or a check-in file). An empty prize sheet keeps the current prizes.
export function resultsFromSheets(sheets) {
    const find = name => (sheets || []).find(s => s && String(s.name).trim() === name);
    const winners = find(WINNERS_SHEET) ? rowsToWinners(find(WINNERS_SHEET).rows) : [];
    const prizes = find(PRIZES_SHEET) ? rowsToPrizes(find(PRIZES_SHEET).rows) : [];
    if (!winners.length && !prizes.length) return null;
    return { winners, prizes: prizes.length ? prizes : null };
}

const cleanPrizeName = name => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
const cleanQty = qty => {
    const n = Number(qty);
    return Number.isInteger(n) && n >= 1 && n <= 9999 ? n : null;
};

export class LuckyStore {
    constructor(storage, key = LUCKY_KEY) {
        this.storage = storage;
        this.key = key;
        this.error = null;
        // winners: [{ id, prizeId, prize, at }] in draw order · prizes: [{ id, name, qty }] in draw order
        // currentPrize: id of the prize being drawn now (null = no prize named)
        this.state = { people: [], winners: [], prizes: [], currentPrize: null, sounds: { spin: null, win: null }, nextId: 1, nextPrizeId: 1 };
        try {
            const saved = JSON.parse(storage.getItem(key));
            if (saved && Array.isArray(saved.people)) {
                const people = saved.people.filter(p => p && Number.isInteger(p.id) && typeof p.name === 'string' && p.name);
                const ids = new Set(people.map(p => p.id));
                const prizes = (Array.isArray(saved.prizes) ? saved.prizes : [])
                    .filter(p => p && Number.isInteger(p.id) && cleanPrizeName(p.name) && cleanQty(p.qty))
                    .map(p => ({ id: p.id, name: cleanPrizeName(p.name), qty: cleanQty(p.qty) }));
                const won = new Set();
                // Older saves kept winners as plain person ids (no prize, no time).
                const winners = (Array.isArray(saved.winners) ? saved.winners : [])
                    .map(w => (Number.isInteger(w) ? { id: w } : w))
                    .filter(w => w && ids.has(w.id) && !won.has(w.id) && won.add(w.id))
                    .map(w => ({
                        id: w.id,
                        prizeId: Number.isInteger(w.prizeId) ? w.prizeId : null,
                        prize: typeof w.prize === 'string' ? w.prize : '',
                        at: Number.isFinite(w.at) ? w.at : null
                    }));
                this.state = {
                    people,
                    winners,
                    prizes,
                    currentPrize: prizes.some(p => p.id === saved.currentPrize) ? saved.currentPrize : null,
                    sounds: {
                        spin: typeof saved.sounds?.spin === 'string' ? saved.sounds.spin : null,
                        win: typeof saved.sounds?.win === 'string' ? saved.sounds.win : null
                    },
                    nextId: Math.max(saved.nextId || 1, ...people.map(p => p.id + 1)),
                    nextPrizeId: Math.max(saved.nextPrizeId || 1, ...prizes.map(p => p.id + 1))
                };
            }
        } catch (error) {
            this.error = error;
        }
    }

    save() {
        try {
            this.storage.setItem(this.key, JSON.stringify(this.state));
            this.error = null;
            return true;
        } catch (error) {
            this.error = error;
            return false;
        }
    }

    get people() { return this.state.people; }
    byId(id) { return this.state.people.find(p => p.id === id) || null; }
    hasWon(id) { return this.state.winners.some(w => w.id === id); }
    eligible() { return this.state.people.filter(p => p.reg && !this.hasWon(p.id)); }

    // Winners in draw order with their prize (current prize name, so a fixed typo shows
    // everywhere; the name saved at the draw is the fallback) and the time of the draw.
    winners() {
        return this.state.winners.map(w => {
            const p = this.byId(w.id);
            return p && { ...p, prize: this.prizeById(w.prizeId)?.name || w.prize, at: w.at };
        }).filter(Boolean);
    }

    // ---- Prizes: name + quantity, drawn in list order ----
    prizeById(id) { return this.state.prizes.find(p => p.id === id) || null; }
    given(prizeId) { return this.state.winners.filter(w => w.prizeId === prizeId).length; }
    prizes() {
        return this.state.prizes.map(p => {
            const given = this.given(p.id);
            return { ...p, given, left: Math.max(0, p.qty - given) };
        });
    }
    prizeSummary() {
        const list = this.prizes();
        const total = list.reduce((sum, p) => sum + p.qty, 0);
        const left = list.reduce((sum, p) => sum + p.left, 0);
        return { total, given: total - left, left };
    }
    // The prize being drawn now, or null (none set, all given out, or "no prize" chosen).
    currentPrize() {
        const p = this.prizes().find(x => x.id === this.state.currentPrize);
        return p && p.left > 0 ? p : null;
    }
    // Next prize with some left, after `afterId` in list order (wrapping round), else null.
    nextOpenPrize(afterId = null) {
        const list = this.prizes();
        const start = list.findIndex(p => p.id === afterId) + 1;
        return [...list.slice(start), ...list.slice(0, start)].find(p => p.left > 0) || null;
    }

    selectPrize(id) {
        if (id !== null && !this.prizeById(id)) return false;
        this.state.currentPrize = id;
        return this.save();
    }

    addPrize(name, qty) {
        const clean = cleanPrizeName(name);
        const n = cleanQty(qty);
        if (!clean || !n) return null;
        const prize = { id: this.state.nextPrizeId++, name: clean, qty: n };
        this.state.prizes.push(prize);
        if (!this.currentPrize()) this.state.currentPrize = prize.id;
        this.save();
        return prize;
    }

    // Rename or change the quantity. The quantity cannot go below what was already given.
    updatePrize(id, { name, qty } = {}) {
        const prize = this.prizeById(id);
        if (!prize) return false;
        const clean = name === undefined ? prize.name : cleanPrizeName(name);
        const n = qty === undefined ? prize.qty : cleanQty(qty);
        if (!clean || !n || n < this.given(id)) return false;
        prize.name = clean;
        prize.qty = n;
        if (this.state.currentPrize === id && this.given(id) >= n) this.state.currentPrize = this.nextOpenPrize(id)?.id ?? null;
        return this.save();
    }

    // Only a prize nobody has won yet can be removed (winners keep their prize).
    removePrize(id) {
        if (!this.prizeById(id) || this.given(id) > 0) return false;
        const next = this.state.currentPrize === id ? this.nextOpenPrize(id) : null;
        this.state.prizes = this.state.prizes.filter(p => p.id !== id);
        if (this.state.currentPrize === id) this.state.currentPrize = next && next.id !== id ? next.id : null;
        return this.save();
    }

    // After winners are cleared, drawing starts again from the first prize.
    restartPrizes() {
        this.state.currentPrize = this.state.prizes.length ? this.state.prizes[0].id : null;
    }

    counts() {
        const registered = this.state.people.filter(p => p.reg).length;
        return {
            total: this.state.people.length,
            registered,
            winners: this.state.winners.length,
            eligible: this.eligible().length
        };
    }

    importPeople(list) {
        let id = this.state.nextId;
        // reg/onSite come from an attendance file (column "สถานะ"); a plain name list has none
        this.state.people = list.map(p => ({ id: id++, code: p.code || '', name: p.name, dept: p.dept || '', reg: Boolean(p.reg), onSite: Boolean(p.onSite) }));
        this.state.winners = [];
        this.restartPrizes();
        this.state.nextId = id;
        return this.save();
    }

    // After importPeople from a lucky draw export: put back the prize list (null = keep the
    // current one) and the winners in draw order. A winner is found by employee code, or by
    // name when the row has no code (walk-ins); one not on the list is skipped. Winners count
    // as "มา", and drawing goes on from the first prize with some left.
    restoreResults({ prizes = null, winners = [] } = {}) {
        if (prizes) {
            this.state.prizes = prizes
                .map(p => ({ name: cleanPrizeName(p.name), qty: cleanQty(p.qty) }))
                .filter(p => p.name && p.qty)
                .map(p => ({ id: this.state.nextPrizeId++, ...p }));
        }
        const byCode = new Map(this.state.people.filter(p => p.code).map(p => [p.code, p]));
        const won = new Set();
        let skipped = 0;
        this.state.winners = [];
        for (const w of winners) {
            const person = w.code
                ? byCode.get(w.code)
                : this.state.people.find(p => !won.has(p.id) && normalize(p.name) === normalize(w.name));
            if (!person || won.has(person.id)) { skipped++; continue; }
            won.add(person.id);
            person.reg = true;
            const name = cleanPrizeName(w.prize);
            const same = this.state.prizes.filter(p => p.name === name);
            const prize = same.find(p => this.given(p.id) < p.qty) || same[0] || null;
            this.state.winners.push({ id: person.id, prizeId: prize ? prize.id : null, prize: name, at: Number.isFinite(w.at) ? w.at : null });
        }
        // a prize given out more often than its quantity (edited file) grows to fit
        for (const p of this.state.prizes) p.qty = Math.max(p.qty, this.given(p.id));
        this.state.currentPrize = this.nextOpenPrize(null)?.id ?? null;
        this.save();
        return { winners: this.state.winners.length, skipped, prizes: this.state.prizes.length };
    }

    register(id) {
        const p = this.byId(id);
        if (!p || p.reg) return false;
        p.reg = true;
        this.save();
        return true;
    }

    unregister(id) {
        const p = this.byId(id);
        if (!p || !p.reg || this.hasWon(id)) return false;
        p.reg = false;
        this.save();
        return true;
    }

    // A walk-in who is not on the imported list: added and registered at once.
    addOnSite(name) {
        const clean = String(name || '').replace(/\s+/g, ' ').trim();
        if (!clean) return null;
        const person = { id: this.state.nextId++, code: '', name: clean, dept: '', reg: true, onSite: true };
        this.state.people.push(person);
        this.save();
        return person;
    }

    // A drawn winner, with the prize drawn for (null = none). When that prize runs out,
    // the next prize with some left becomes the current one.
    recordWinner(id, prizeId = null, at = Date.now()) {
        if (!this.byId(id) || this.hasWon(id)) return false;
        const prize = this.prizeById(prizeId);
        this.state.winners.push({ id, prizeId: prize ? prize.id : null, prize: prize ? prize.name : '', at });
        if (prize && this.given(prize.id) >= prize.qty && this.state.currentPrize === prize.id) {
            this.state.currentPrize = this.nextOpenPrize(prize.id)?.id ?? null;
        }
        this.save();
        return true;
    }

    // After a rehearsal: clear registrations and winners, drop walk-ins, keep the imported list.
    // The prize list stays (setup, like the sounds); drawing starts again from the first prize.
    resetEvent() {
        this.state.people = this.state.people.filter(p => !p.onSite);
        for (const p of this.state.people) p.reg = false;
        this.state.winners = [];
        this.restartPrizes();
        return this.save();
    }

    // Remove the whole name list (with registrations and winners). Sounds and prizes stay.
    clearAll() {
        this.state.people = [];
        this.state.winners = [];
        this.restartPrizes();
        return this.save();
    }

    // Everyone on the list with "มา"/"ไม่มา", for the attendance export.
    attendance() {
        const rows = this.state.people.map((p, i) => ({
            no: i + 1,
            code: p.code || '',
            name: p.name,
            dept: p.dept || '',
            status: p.reg ? (p.onSite ? 'มา (เพิ่มหน้างาน)' : 'มา') : 'ไม่มา'
        }));
        const present = this.state.people.filter(p => p.reg).length;
        return { total: rows.length, present, absent: rows.length - present, rows };
    }

    setSound(kind, filePath) {
        if (kind !== 'spin' && kind !== 'win') return false;
        this.state.sounds[kind] = filePath || null;
        return this.save();
    }

    // Name or code search for the registration desk (at least MIN_QUERY characters).
    search(query, limit = 30) {
        const q = normalize(query);
        if (q.length < MIN_QUERY) return [];
        const ranked = [];
        for (const p of this.state.people) {
            const name = normalize(p.name);
            const code = normalize(p.code);
            let rank = -1;
            if (code.startsWith(q) || name.startsWith(q) || name.replace(TITLES, '').startsWith(q)) rank = 0;
            else if (name.includes(q)) rank = 1;
            else if (code.includes(q)) rank = 2;
            if (rank >= 0) ranked.push({ p, rank, key: name.replace(TITLES, '') });
        }
        ranked.sort((a, b) => a.rank - b.rank || Number(a.p.reg) - Number(b.p.reg) || a.key.localeCompare(b.key, 'th'));
        return ranked.slice(0, limit).map(r => r.p);
    }
}
