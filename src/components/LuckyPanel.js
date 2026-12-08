// "จับรางวัล" page of the control panel: on-site registration, a live preview of the
// wheel on the projector, spinning, winners, and a settings dialog (import, sounds, reset).
// The winner is chosen here (crypto random, registered people who have not won yet)
// and recorded only when the display reports the wheel has stopped (LUCKY_DONE).
import { LuckyStore, rowsToPeople, pickIndex, normalize, MIN_QUERY, attendanceSheet } from './LuckyDraw.js';
import { LuckySound } from './LuckySound.js';
import { LuckyWheel, COLORS, randomOffset } from './LuckyWheel.js';

const SPIN_MS = 6000;
const IMPORT_ERRORS = {
    XLS_OLD: 'ไฟล์ .xls รุ่นเก่าอ่านไม่ได้ — เปิดใน Excel แล้วบันทึกเป็น .xlsx ก่อน',
    NOT_ZIP: 'อ่านไฟล์ Excel ไม่ได้ — ไฟล์อาจเสีย หรือตั้งรหัสผ่านไว้',
    BAD_ZIP: 'อ่านไฟล์ Excel ไม่ได้ — ไฟล์อาจเสีย หรือตั้งรหัสผ่านไว้',
    NO_SHEET: 'ไม่พบแผ่นงานในไฟล์',
    UNSUPPORTED: 'รองรับเฉพาะไฟล์ .xlsx และ .csv'
};
const SOUND_LABEL = { spin: 'ตอนหมุน', win: 'ตอนได้รางวัล' };
const BUILT_IN = { spin: 'เสียงโปรแกรม (ติ๊กตามช่อง)', win: 'เสียงโปรแกรม (แตรฉลอง)' };
const TITLES = /^(นางสาว|นาย|นาง|น\.ส\.|mr\.?\s*|mrs\.?\s*|ms\.?\s*|miss\s*)/i;

const node = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
};
const fileName = p => String(p).split(/[\\/]/).pop();
// Avatar letter: first consonant of the name without its title (skips leading Thai vowels).
const initialOf = name => (String(name).replace(TITLES, '').replace(/^[เแโใไ]+/, '').trim()[0] || '?').toUpperCase();
const colorOf = name => COLORS[[...String(name)].reduce((h, ch) => (h * 31 + ch.codePointAt(0)) >>> 0, 7) % COLORS.length];

export function setupLuckyPanel({ beforeShow }) {
    const api = window.electronAPI;
    const store = new LuckyStore(localStorage);
    const sound = new LuckySound();
    const $ = id => document.getElementById(id);
    const el = {
        counts: $('luckyCounts'), search: $('luckySearch'), results: $('luckyResults'), regStatus: $('luckyRegStatus'),
        show: $('btnLuckyShow'), spin: $('btnLuckySpin'), status: $('luckyStatus'), onAir: $('luckyOnAir'),
        previewBox: $('luckyPreviewBox'), previewBanner: $('luckyPreviewBanner'),
        previewLabel: $('luckyPreviewLabel'), previewName: $('luckyPreviewName'),
        winners: $('luckyWinners'), winnerCount: $('luckyWinnerCount'),
        settings: $('luckySettings'), settingsBtn: $('btnLuckySettings'), settingsClose: $('btnLuckySettingsClose'),
        sounds: $('luckySounds'), importBtn: $('btnLuckyImport'), reset: $('btnLuckyReset'), setupStatus: $('luckySetupStatus'),
        exportBtn: $('btnLuckyExport'), clearAll: $('btnLuckyClearAll')
    };
    let onScreen = false;
    let pending = null;
    let pendingTimer = 0;
    let visible = false;
    let raf = 0;
    let previewSize = 0;
    let previewMode = 'idle'; // idle | spinning | winner — mirrors the projector

    const eligibleNames = () => store.eligible().map(p => ({ name: p.name, dept: p.dept }));
    const saved = text => text + (store.error ? ' — แต่บันทึกข้อมูลไม่ได้ กรุณาตรวจสอบพื้นที่จัดเก็บ' : '');

    // ---- Live preview of the projector wheel ----
    const preview = new LuckyWheel($('luckyPreview'), {
        bulbs: 20,
        onIndex: index => { if (previewMode === 'spinning') setPreviewBanner('กำลังสุ่ม…', preview.names[index]?.name || ''); },
        onDone: winner => {
            previewMode = 'winner';
            setPreviewBanner('🎉 ผู้ได้รางวัล', preview.names[winner]?.name || '', true);
        }
    });

    function setPreviewBanner(label, name, winner = false) {
        el.previewLabel.textContent = label;
        el.previewName.textContent = name;
        el.previewName.title = name;
        el.previewBanner.classList.toggle('is-winner', winner);
    }

    function previewIdle() {
        preview.cancel();
        previewMode = 'idle';
        preview.idle = true;
        preview.setNames(eligibleNames());
        const n = preview.names.length;
        setPreviewBanner('พร้อมจับรางวัล', n ? `ผู้มีสิทธิ์ลุ้น ${n.toLocaleString()} คน` : 'ยังไม่มีผู้ลงทะเบียน');
    }

    function sizePreview() {
        const box = el.previewBox;
        const room = Math.min(box.clientWidth - 32, box.clientHeight - el.previewBanner.offsetHeight - 44);
        const size = Math.floor(Math.max(80, room));
        if (size !== previewSize) {
            previewSize = size;
            preview.resize(size);
        }
    }

    const loop = now => {
        raf = requestAnimationFrame(loop);
        preview.tick(now);
    };

    new ResizeObserver(() => { if (visible) sizePreview(); }).observe(el.previewBox);

    // ---- Rendering ----
    function pushUpdate() {
        if (onScreen) api.luckyUpdate({ names: eligibleNames() });
        if (previewMode === 'idle' && !preview.spinning) previewIdle();
    }
    const changed = () => { render(); pushUpdate(); };

    function renderCounts() {
        const c = store.counts();
        el.counts.replaceChildren(...[
            ['📋', 'รายชื่อทั้งหมด', c.total],
            ['✅', 'ลงทะเบียนแล้ว', c.registered],
            ['🎯', 'มีสิทธิ์ลุ้น', c.eligible, true],
            ['🏆', 'ได้รางวัลแล้ว', c.winners]
        ].map(([icon, label, value, key]) => {
            const tile = node('div', key ? 'lw-stat is-key' : 'lw-stat');
            const text = node('div');
            text.append(node('b', '', value.toLocaleString()), node('span', '', label));
            tile.append(node('div', 'lw-stat-icon', icon), text);
            return tile;
        }));
    }

    function avatar(name) {
        const a = node('div', 'lw-avatar', initialOf(name));
        a.style.background = colorOf(name);
        a.setAttribute('aria-hidden', 'true');
        return a;
    }

    function personRow(p) {
        const row = node('div', 'lucky-row');
        const info = node('div', 'min-w-0 flex-1');
        info.style.minWidth = '0';
        info.style.flex = '1';
        info.append(node('div', 'lucky-name', p.name));
        info.title = p.name;
        const meta = node('div', 'lucky-meta');
        const won = store.hasWon(p.id);
        if (won) meta.append(node('span', 'lucky-won', '🏆 ได้รางวัลแล้ว'));
        else if (p.reg) meta.append(node('span', 'lucky-ok', '✓ ลงทะเบียนแล้ว'));
        const rest = [p.code, p.dept, p.onSite ? 'เพิ่มหน้างาน' : ''].filter(Boolean).join(' · ');
        if (rest) meta.append(document.createTextNode(meta.childNodes.length ? ` · ${rest}` : rest));
        if (meta.childNodes.length) info.append(meta);
        row.append(avatar(p.name), info);
        if (won) {
            row.classList.add('is-reg');
        } else if (p.reg) {
            row.classList.add('is-reg');
            const undo = node('button', 'lucky-link', 'ยกเลิก');
            undo.setAttribute('aria-label', `ยกเลิกการลงทะเบียน ${p.name}`);
            undo.onclick = event => { event.stopPropagation(); unregister(p); };
            row.append(undo);
        } else {
            row.classList.add('can-register');
            const add = node('button', 'lw-btn-register', 'ลงทะเบียน');
            add.setAttribute('aria-label', `ลงทะเบียน ${p.name}`);
            add.onclick = event => { event.stopPropagation(); register(p); };
            row.onclick = () => register(p);
            row.append(add);
        }
        return row;
    }

    function emptyState(icon, text) {
        const box = node('div', 'lw-empty');
        box.append(node('div', 'lw-empty-icon', icon), node('div', '', text));
        return box;
    }

    function renderResults() {
        const text = el.search.value.trim();
        if (normalize(text).length < MIN_QUERY) {
            if (!store.people.length) {
                // No import button here: "⚙ ตั้งค่า" (top right) already has it, and an extra
                // button made this box overflow (scrollbar, half-hidden button) in small windows.
                el.results.replaceChildren(emptyState('📋', 'ยังไม่มีรายชื่อ — นำเข้าไฟล์ที่ ⚙ ตั้งค่า\nหรือพิมพ์ชื่อเพื่อเพิ่มทีละคน'));
            } else {
                el.results.replaceChildren(emptyState('🔍', 'พิมพ์ชื่อหรือรหัสอย่างน้อย 2 ตัวอักษร\nเหลือคนเดียวกด Enter ได้เลย'));
            }
            return;
        }
        const found = store.search(text);
        const items = [];
        if (!found.length) items.push(node('div', 'lucky-hint', 'ไม่พบชื่อนี้ในรายชื่อ'));
        items.push(...found.map(personRow));
        const add = node('div', 'lucky-row lucky-add', `+ เพิ่ม “${text}” เป็นชื่อใหม่และลงทะเบียน`);
        add.onclick = () => addWalkIn(text);
        items.push(add);
        el.results.replaceChildren(...items);
    }

    function renderWinners() {
        const list = store.winners();
        el.winnerCount.textContent = list.length.toLocaleString();
        if (!list.length) {
            const li = node('li', 'lw-empty');
            li.append(node('div', 'lw-empty-icon', '🏆'), node('div', '', 'ยังไม่มีผู้ได้รางวัล'));
            el.winners.replaceChildren(li);
            return;
        }
        el.winners.replaceChildren(...list.map((p, i) => {
            const li = node('li', i === list.length - 1 ? 'is-latest' : '');
            const who = node('div');
            who.style.minWidth = '0';
            who.append(node('div', 'lucky-name', p.name));
            if (p.dept) who.append(node('div', 'lucky-meta', p.dept));
            li.append(node('span', 'lucky-num', `${i + 1}`), who);
            if (i === list.length - 1) li.append(node('span', 'lw-latest-tag', 'ล่าสุด'));
            return li;
        }).reverse());
    }

    function renderSounds() {
        el.sounds.replaceChildren(...['spin', 'win'].map(kind => {
            const file = store.state.sounds[kind];
            const box = node('div', 'lucky-sound');
            const head = node('div', 'lucky-sound-head', `${SOUND_LABEL[kind]}: `);
            const current = node('b', '', file ? fileName(file) : BUILT_IN[kind]);
            if (file) current.title = file;
            head.append(current);
            const buttons = node('div', 'lw-sound-buttons');
            const choose = node('button', 'lw-btn-chip', '📁 เลือกไฟล์เสียง');
            choose.onclick = async () => {
                const picked = await api.luckyOpenSound();
                if (picked) { store.setSound(kind, picked); el.setupStatus.textContent = saved(`ใช้ไฟล์ ${fileName(picked)} เป็นเสียง${SOUND_LABEL[kind]}`); renderSounds(); }
            };
            const listen = node('button', 'lw-btn-chip', '▶ ลองฟัง');
            listen.onclick = () => previewSound(kind);
            buttons.append(choose, listen);
            if (file) {
                const builtIn = node('button', 'lw-btn-chip', '↺ ใช้เสียงโปรแกรม');
                builtIn.onclick = () => { store.setSound(kind, null); el.setupStatus.textContent = saved(`กลับไปใช้เสียงโปรแกรม${SOUND_LABEL[kind]}`); renderSounds(); };
                buttons.append(builtIn);
            }
            box.append(head, buttons);
            return box;
        }));
    }

    function renderOnAir() {
        el.onAir.textContent = onScreen ? 'วงล้ออยู่บนจอเวที' : 'จอเวทียังไม่แสดงวงล้อ';
        el.onAir.classList.toggle('is-live', onScreen);
    }

    function renderButtons() {
        const busy = Boolean(pending);
        el.spin.disabled = busy || store.eligible().length === 0;
        el.spin.classList.toggle('is-busy', busy);
        el.spin.textContent = busy ? 'กำลังหมุน…' : '▶ หมุนวงล้อ';
        el.show.disabled = busy;
        el.importBtn.disabled = busy;
        el.reset.disabled = busy;
        el.exportBtn.disabled = store.people.length === 0;
        el.clearAll.disabled = busy || store.people.length === 0;
    }

    function render() {
        renderCounts();
        renderResults();
        renderWinners();
        renderSounds();
        renderOnAir();
        renderButtons();
    }

    // ---- Registration ----
    function afterRegistration(message) {
        el.regStatus.textContent = saved(message);
        el.search.value = '';
        el.search.focus();
        changed();
    }

    function register(p) {
        if (store.register(p.id)) afterRegistration(`✓ ลงทะเบียน ${p.name} แล้ว`);
    }

    function unregister(p) {
        if (store.unregister(p.id)) {
            el.regStatus.textContent = saved(`ยกเลิกการลงทะเบียน ${p.name} แล้ว`);
            changed();
        }
    }

    function addWalkIn(text) {
        const p = store.addOnSite(text);
        if (p) afterRegistration(`✓ เพิ่มและลงทะเบียน ${p.name} แล้ว`);
    }

    // ---- Wheel on the projector ----
    function showWheel() {
        beforeShow();
        api.luckyShow({ names: eligibleNames() });
        onScreen = true;
        previewIdle();
        renderOnAir();
        el.status.textContent = 'วงล้ออยู่บนจอแล้ว — กด "หมุนวงล้อ" เมื่อพิธีกรพร้อม';
    }

    function spin() {
        const eligible = store.eligible();
        if (pending || !eligible.length) return;
        if (!onScreen) showWheel();
        const winner = pickIndex(eligible.length);
        const id = Date.now();
        const names = eligible.map(p => ({ name: p.name, dept: p.dept }));
        const offset = randomOffset();
        pending = { id, personId: eligible[winner].id };
        api.luckySpin({ id, names, winner, duration: SPIN_MS, offset, sounds: { ...store.state.sounds } });
        preview.setNames(names);
        preview.spin({ winner, duration: SPIN_MS, offset });
        previewMode = 'spinning';
        setPreviewBanner('กำลังสุ่ม…', '');
        el.status.textContent = 'กำลังหมุน…';
        // Keep waiting: a covered/minimised projector window pauses the animation and
        // finishes later; that result must still be recorded. Hold (B) cancels the spin.
        pendingTimer = setTimeout(() => {
            if (pending && pending.id === id) {
                el.status.textContent = 'จอวงล้อยังไม่ตอบกลับ — ตรวจว่าวงล้อแสดงอยู่บนจอ ถ้าไม่แสดง กด "พักหน้าจอ" (B) แล้วหมุนใหม่';
            }
        }, SPIN_MS + 5000);
        renderButtons();
    }

    // Hold / Go Live / Switch Display during a spin: the wheel is gone, nothing is recorded.
    function cancelSpin() {
        if (!pending) return;
        clearTimeout(pendingTimer);
        pending = null;
        previewIdle();
        el.status.textContent = 'หยุดการหมุนกลางคัน — ยังไม่บันทึกผล หมุนใหม่ได้';
        renderButtons();
    }

    api.onLuckyDone(result => {
        if (!pending || !result || result.id !== pending.id) return;
        clearTimeout(pendingTimer);
        const person = store.byId(pending.personId);
        pending = null;
        if (person && store.recordWinner(person.id)) {
            el.status.textContent = saved(`🎉 รางวัลที่ ${store.state.winners.length}: ${person.name}`);
        }
        changed();
    });

    // ---- Settings dialog ----
    function openSettings() {
        if (!el.settings.open) el.settings.showModal();
    }

    function previewSound(kind) {
        const file = store.state.sounds[kind];
        if (kind === 'win') { sound.win(file); return; }
        if (file) {
            sound.startSpin(file);
            setTimeout(() => {
                if (!sound.spinFileActive) el.setupStatus.textContent = `เล่นไฟล์ ${fileName(file)} ไม่ได้ — ตอนหมุนจริงจะใช้เสียงโปรแกรมแทน`;
            }, 400);
            setTimeout(() => sound.stopSpin(), 3000);
            return;
        }
        let delay = 50;
        const step = () => {
            sound.tick();
            delay *= 1.12;
            if (delay < 450) setTimeout(step, delay);
        };
        step();
    }

    el.search.addEventListener('input', renderResults);
    el.search.addEventListener('keydown', event => {
        if (event.key === 'Escape') { el.search.value = ''; renderResults(); return; }
        if (event.key !== 'Enter') return;
        event.preventDefault();
        const open = store.search(el.search.value).filter(p => !p.reg && !store.hasWon(p.id));
        if (open.length === 1) register(open[0]);
        else if (open.length > 1) el.regStatus.textContent = `พบ ${open.length} คน — คลิกเลือกชื่อที่ต้องการ`;
    });
    el.show.addEventListener('click', showWheel);
    el.spin.addEventListener('click', spin);
    el.settingsBtn.addEventListener('click', openSettings);
    el.settingsClose.addEventListener('click', () => el.settings.close());
    el.settings.addEventListener('click', event => { if (event.target === el.settings) el.settings.close(); });

    el.importBtn.addEventListener('click', async () => {
        const result = await api.luckyOpenNames();
        if (!result) return;
        const name = fileName(result.file);
        if (result.error) {
            el.setupStatus.textContent = IMPORT_ERRORS[result.error] || `อ่านไฟล์ ${name} ไม่ได้ (${result.error})`;
            return;
        }
        const { people, skipped, hasStatus } = rowsToPeople(result.rows);
        // attendance file from the check-in program: people marked มา come in already registered
        const came = hasStatus ? ` · ลงชื่อมาแล้ว ${people.filter(p => p.reg).length} คน` : '';
        if (!people.length) {
            el.setupStatus.textContent = `ไม่พบรายชื่อใน ${name} — ต้องมีคอลัมน์ "ชื่อ-นามสกุล" หรือ "ชื่อ" กับ "นามสกุล"`;
            return;
        }
        const total = store.counts().total;
        if (total && !window.confirm(`นำเข้า ${people.length} รายชื่อจาก ${name} แทนรายชื่อเดิม ${total} คน?${came ? `\n(ไฟล์จากโปรแกรมลงชื่อ${came})` : ''}\nการลงทะเบียนและผู้ได้รางวัลเดิมจะถูกล้าง`)) return;
        store.importPeople(people);
        el.setupStatus.textContent = saved(`✓ นำเข้า ${people.length} รายชื่อจาก ${name}${came}${skipped ? ` (ข้ามรหัสซ้ำ ${skipped} แถว)` : ''}`);
        el.regStatus.textContent = '';
        el.status.textContent = '';
        previewIdle();
        changed();
    });

    el.reset.addEventListener('click', () => {
        if (!window.confirm('เริ่มใหม่?\nการลงทะเบียน ผู้ได้รางวัล และชื่อที่เพิ่มหน้างานจะถูกล้าง (รายชื่อที่นำเข้ายังอยู่)')) return;
        store.resetEvent();
        el.setupStatus.textContent = saved('✓ ล้างการลงทะเบียนและผู้ได้รางวัลแล้ว');
        el.regStatus.textContent = '';
        el.status.textContent = '';
        previewIdle();
        changed();
    });

    el.exportBtn.addEventListener('click', async () => {
        const report = store.attendance();
        if (!report.total) return;
        const result = await api.luckyExportAttendance(attendanceSheet(report, new Date()));
        if (!result) return; // cancelled
        if (result.error) {
            el.setupStatus.textContent = result.error === 'BUSY'
                ? `บันทึก ${fileName(result.file)} ไม่ได้ — ไฟล์นี้เปิดอยู่ใน Excel ให้ปิดก่อนแล้ว Export ใหม่`
                : `บันทึกไฟล์ไม่ได้ (${result.error})`;
            return;
        }
        el.setupStatus.textContent = `✓ Export แล้ว: ${fileName(result.file)} — รายชื่อ ${report.total} คน · มา ${report.present} · ไม่มา ${report.absent}`;
    });

    el.clearAll.addEventListener('click', () => {
        const c = store.counts();
        if (!c.total) return;
        if (!window.confirm(`ล้างรายชื่อทั้งหมด ${c.total} คน?\nการลงทะเบียน (${c.registered} คน) และผู้ได้รางวัล (${c.winners} คน) จะถูกลบด้วย กู้คืนไม่ได้\n\nถ้ายังไม่ได้ Export ให้กด "ยกเลิก" แล้ว Export ก่อน`)) return;
        store.clearAll();
        el.setupStatus.textContent = saved(`✓ ล้างรายชื่อทั้งหมดแล้ว (${c.total} คน) — นำเข้ารายชื่อใหม่ได้`);
        el.regStatus.textContent = '';
        el.status.textContent = '';
        previewIdle();
        changed();
    });

    if (store.error) el.status.textContent = 'อ่านข้อมูลจับรางวัลที่บันทึกไว้ไม่ได้ — เริ่มจากรายการว่าง';
    previewIdle();
    render();

    return {
        cancelSpin,
        markHidden: () => {
            onScreen = false;
            renderOnAir();
            if (!pending && previewMode !== 'idle') previewIdle();
        },
        // The preview animates only while the lucky draw page is on screen.
        setVisible: on => {
            visible = on;
            cancelAnimationFrame(raf);
            if (!on) return;
            previewSize = 0;
            sizePreview();
            preview.resetClock();
            raf = requestAnimationFrame(loop);
        }
    };
}
