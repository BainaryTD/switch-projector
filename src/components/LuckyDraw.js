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

export class LuckyStore {
    constructor(storage, key = LUCKY_KEY) {
        this.storage = storage;
        this.key = key;
        this.error = null;
        this.state = { people: [], winners: [], sounds: { spin: null, win: null }, nextId: 1 };
        try {
            const saved = JSON.parse(storage.getItem(key));
            if (saved && Array.isArray(saved.people)) {
                const people = saved.people.filter(p => p && Number.isInteger(p.id) && typeof p.name === 'string' && p.name);
                const ids = new Set(people.map(p => p.id));
                this.state = {
                    people,
                    winners: (saved.winners || []).filter(id => ids.has(id)),
                    sounds: {
                        spin: typeof saved.sounds?.spin === 'string' ? saved.sounds.spin : null,
                        win: typeof saved.sounds?.win === 'string' ? saved.sounds.win : null
                    },
                    nextId: Math.max(saved.nextId || 1, ...people.map(p => p.id + 1))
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
    hasWon(id) { return this.state.winners.includes(id); }
    eligible() { return this.state.people.filter(p => p.reg && !this.hasWon(p.id)); }
    winners() { return this.state.winners.map(id => this.byId(id)).filter(Boolean); }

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
        this.state.nextId = id;
        return this.save();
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

    recordWinner(id) {
        if (!this.byId(id) || this.hasWon(id)) return false;
        this.state.winners.push(id);
        this.save();
        return true;
    }

    // After a rehearsal: clear registrations and winners, drop walk-ins, keep the imported list.
    resetEvent() {
        this.state.people = this.state.people.filter(p => !p.onSite);
        for (const p of this.state.people) p.reg = false;
        this.state.winners = [];
        return this.save();
    }

    // Remove the whole name list (with registrations and winners). Sound choices stay.
    clearAll() {
        this.state.people = [];
        this.state.winners = [];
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
