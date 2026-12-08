import { Playlist } from './components/Playlist.js';
import { MediaDisplay } from './components/MediaDisplay.js';
import { SyncManager } from './components/SyncManager.js';
import { MonitorSetup } from './components/MonitorSetup.js';
import { Slideshow } from './components/Slideshow.js';
import { setupLuckyPanel } from './components/LuckyPanel.js';
import { CANONICAL, canonicalYouTube, isYouTube, youTubeLabel, youTubeTitle, rememberYouTubeTitle, youTubeThumbnail } from './components/YouTube.js';
import { setupOverlayPanel } from './components/OverlayPanel.js';
import { setupAudioMeter } from './components/AudioMeter.js';

// Name shown for a library entry: YouTube title (or "YouTube · id") or the file name.
const mediaLabel = filePath => youTubeLabel(filePath) || filePath.split('\\').pop() || filePath;
let ytLive = null; // the YouTube entry currently live on the projector

const SETTINGS_KEY = 'projector.settings.v1';
const MEDIA_EXT = /\.(mp4|mkv|mov|webm|mp3|wav|png|jpe?g|gif|webp)$/i;

const loadSettings = () => {
    try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; }
    catch { return {}; }
};
const saveSettings = (patch) => {
    const cur = loadSettings();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...cur, ...patch }));
};

let currentHoldFile = null;
let playlist = null;
let syncManager = null;
let isArmed = false;
let slideshow = null;
let slideshowQueue = null;
let activeMediaMenu = 'library';
let luckyPanel = null;
let appMode = 'media'; // 'media' (library/slideshow/live) or 'lucky' (lucky draw page)
let overlayPanel = null;  // on-screen text and countdown / clock
let audioMeter = null;
let audioMuted = false;   // master mute (not kept between runs: the app always starts with sound)
const TRANSITIONS = ['fade-black', 'fade', 'slide', 'swipe', 'cut'];

const formatTime = (sec) => {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
};

const setArmed = (on) => {
    isArmed = on;
    const badge = document.getElementById('armedBadge');
    if (!badge) return;
    if (on) badge.classList.remove('hidden');
    else badge.classList.add('hidden');
};

const flash = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('ring-4', 'ring-white');
    setTimeout(() => el.classList.remove('ring-4', 'ring-white'), 200);
};

document.addEventListener('DOMContentLoaded', () => {
    syncManager = new SyncManager('livePlayer');
    MonitorSetup.init('monitorSelect');
    slideshowQueue = new Playlist('slideshowQueue', () => {}, () => {}, {
        storageKey: 'projector.slideshow.v1',
        emptyText: 'ยังไม่มีภาพ — เพิ่มภาพจากเมนูคลังสื่อ'
    });

    playlist = new Playlist(
        'playlistContainer',
        (filePath) => {
            currentHoldFile = filePath;
            document.getElementById('lblSelectedPath').innerText = mediaLabel(filePath);
            document.getElementById('btnSend').disabled = false;
            document.getElementById('btnQuickLive').disabled = false;
            MediaDisplay.setMedia(filePath, 'holdPlayer', 'holdImage', 'holdEmpty');
            setArmed(false);
            document.getElementById('btnPlay').disabled = true;
        },
        () => {
            currentHoldFile = null;
            document.getElementById('lblSelectedPath').innerText = 'None';
            MediaDisplay.setMedia(null, 'holdPlayer', 'holdImage', 'holdEmpty');
            document.getElementById('btnSend').disabled = true;
            document.getElementById('btnQuickLive').disabled = true;
            document.getElementById('btnPlay').disabled = true;
            setArmed(false);
        },
        {
            storageKey: 'projector.library.v1',
            unique: true,
            emptyText: 'คลังว่าง — กด Add หรือลากไฟล์มาเพิ่ม',
            onAddImage: filePath => {
                if (slideshowQueue.addFiles([filePath])) {
                    document.getElementById('libraryStatus').innerText = `เพิ่มในสไลด์โชว์แล้ว (${slideshowQueue.getQueue().length} ภาพ)`;
                }
            }
        }
    );
    setupMediaMenus();
    luckyPanel = setupLuckyPanel({
        // Showing the wheel first clears whatever is live, like Standby does.
        beforeShow: () => {
            emergencyHold(false);
            document.getElementById('lblLivePath').innerText = 'วงล้อจับรางวัล';
            const liveCtrlEmpty = document.getElementById('liveControlEmpty');
            liveCtrlEmpty.style.display = 'flex';
            liveCtrlEmpty.innerText = '🎡 วงล้อจับรางวัลอยู่บนจอ';
        }
    });
    setupModeSwitch();

    // Restore persisted settings
    const settings = loadSettings();
    setupSlideshow(settings);
    const numFadeTime = document.getElementById('numFadeTime');
    const chkLoop = document.getElementById('chkLoop');
    const chkKeepAudio = document.getElementById('chkKeepAudio');
    const selTransition = document.getElementById('selTransition');

    if (typeof settings.fadeTime === 'number' && numFadeTime) numFadeTime.value = settings.fadeTime;
    if (TRANSITIONS.includes(settings.transition) && selTransition) selTransition.value = settings.transition;
    if (typeof settings.loop === 'boolean' && chkLoop) chkLoop.checked = settings.loop;
    if (typeof settings.keepAudio === 'boolean' && chkKeepAudio) chkKeepAudio.checked = settings.keepAudio;

    overlayPanel = setupOverlayPanel();
    audioMeter = setupAudioMeter({
        video: document.getElementById('livePlayer'),
        meter: document.getElementById('meter'),
        fill: document.getElementById('meterFill'),
        peak: document.getElementById('meterPeak'),
        readout: document.getElementById('meterDb'),
        note: document.getElementById('meterNote')
    });
    document.getElementById('btnMute').addEventListener('click', toggleMute);

    // Send the projector settings (after a tick at start-up, and again whenever the
    // projector window is opened anew, e.g. by Switch Display: a new window starts blank)
    const sendProjectorSettings = () => {
        if (numFadeTime) {
            const t = parseFloat(numFadeTime.value);
            if (!isNaN(t) && t >= 0) window.electronAPI.setFadeTime(t);
        }
        if (selTransition) window.electronAPI.setTransition(selTransition.value);
        if (chkLoop && syncManager) syncManager.setLoop(chkLoop.checked);
        overlayPanel.resend();
    };
    setTimeout(sendProjectorSettings, 200);
    window.electronAPI.onDisplayReady(sendProjectorSettings);

    // ----- Buttons -----
    document.getElementById('btnSelectFile').addEventListener('click', async () => {
        const filePaths = await window.electronAPI.openFile();
        if (filePaths && filePaths.length > 0) {
            playlist.addFiles(filePaths);
            playlist.setActive(filePaths[0]);
        }
    });

    document.getElementById('btnSend').addEventListener('click', () => {
        if (currentHoldFile) {
            slideshow.stop();
            window.electronAPI.armMedia(currentHoldFile);
            document.getElementById('btnPlay').disabled = false;
            setArmed(true);
            flash('btnSend');
        }
    });

    document.getElementById('btnPlay').addEventListener('click', () => {
        if (currentHoldFile) {
            sendToLive(currentHoldFile);
            playlist.clearActive();
            flash('btnPlay');
        }
    });

    document.getElementById('btnQuickLive').addEventListener('click', () => {
        if (currentHoldFile) {
            sendToLive(currentHoldFile, true);
            flash('btnQuickLive');
        }
    });

    document.getElementById('btnHold').addEventListener('click', emergencyHold);

    chkLoop.addEventListener('change', (e) => {
        syncManager.setLoop(e.target.checked);
        saveSettings({ loop: e.target.checked });
    });

    chkKeepAudio.addEventListener('change', (e) => {
        saveSettings({ keepAudio: e.target.checked });
    });

    selTransition.addEventListener('change', () => {
        window.electronAPI.setTransition(selTransition.value);
        saveSettings({ transition: selTransition.value });
    });

    if (numFadeTime) {
        const sendFadeTime = () => {
            const time = parseFloat(numFadeTime.value);
            if (!isNaN(time) && time >= 0) {
                window.electronAPI.setFadeTime(time);
                saveSettings({ fadeTime: time });
            }
        };
        numFadeTime.addEventListener('input', sendFadeTime);
        sendFadeTime();
    }

    document.getElementById('btnSnapshot').addEventListener('click', async () => {
        const snapshotPath = await window.electronAPI.captureLive();
        if (snapshotPath) playlist.addFiles([snapshotPath]);
    });

    document.getElementById('btnChangeMonitor').addEventListener('click', () => {
        slideshow.stop();
        luckyPanel.cancelSpin();
        luckyPanel.markHidden();
        MonitorSetup.changeMonitor('monitorSelect');
    });

    setupTransport();
    setupYouTube();
    setupDragDrop();
    setupKeyboardShortcuts();
    setupShortcutPanel();
});

function emergencyHold(flashButton = true) {
    slideshow.stop();
    if (luckyPanel) {
        luckyPanel.cancelSpin();
        luckyPanel.markHidden();
    }
    window.electronAPI.showHold();
    if (overlayPanel) overlayPanel.hideAll();

    const liveCtrlEmpty = document.getElementById('liveControlEmpty');
    if (liveCtrlEmpty) {
        liveCtrlEmpty.style.display = 'flex';
        liveCtrlEmpty.innerText = 'No media playing';
    }
    setLivePicture(null);
    setLiveCaption(null);
    document.getElementById('lblLivePath').innerText = 'Standby';

    const livePlayer = document.getElementById('livePlayer');
    if (livePlayer) {
        livePlayer.pause();
        livePlayer.removeAttribute('src');
        livePlayer.load();
        livePlayer.style.display = 'none';
    }

    document.getElementById('liveTransport').classList.add('hidden');
    setYtLive(null);
    setArmed(false);
    if (flashButton) flash('btnHold');
}

// The Live screen shows the picture that is on the projector: the image itself, or the
// YouTube thumbnail (YouTube plays only on the projector). It covers the video player,
// which keeps running underneath when an image goes live with Keep Audio.
function setLivePicture(src) {
    const img = document.getElementById('livePicture');
    if (!src) {
        img.style.display = 'none';
        img.removeAttribute('src');
        return;
    }
    img.onerror = () => { img.style.display = 'none'; }; // e.g. thumbnail while offline
    img.src = src;
    img.style.display = 'block';
}

// Small status line over the Live screen (YouTube state / error).
function setLiveCaption(text) {
    const caption = document.getElementById('liveCaption');
    caption.textContent = text || '';
    caption.hidden = !text;
}

function setYtLive(entry) {
    ytLive = entry;
    document.getElementById('liveYtToggle').style.display = entry ? '' : 'none';
    if (audioMeter) audioMeter.setYouTube(Boolean(entry));
}

// Master mute: silences everything the app plays, on both windows (videos, YouTube,
// lucky-draw sounds). Volume and playback keep going, so unmuting resumes at once.
function toggleMute() {
    audioMuted = !audioMuted;
    window.electronAPI.setAudioMuted(audioMuted);
    const btn = document.getElementById('btnMute');
    btn.setAttribute('aria-pressed', String(audioMuted));
    document.getElementById('btnMuteIcon').setAttribute('href', audioMuted ? '#i-mute' : '#i-volume');
    document.getElementById('btnMuteText').textContent = audioMuted ? 'เสียงปิดอยู่' : 'ปิดเสียง';
    document.getElementById('audioMixer').classList.toggle('is-muted', audioMuted);
}

function sendToLive(filePath, isQuick = false, fromSlideshow = false) {
    if (!fromSlideshow) slideshow.stop();
    if (luckyPanel) {
        luckyPanel.cancelSpin(); // Go Live replaces the wheel on the projector
        luckyPanel.markHidden();
    }
    const keepAudioRaw = document.getElementById('chkKeepAudio');
    const keepAudio = keepAudioRaw ? keepAudioRaw.checked : false;

    if (overlayPanel) overlayPanel.hideFullScreenTimer(); // it would cover the media
    window.electronAPI.armMedia(filePath);
    window.electronAPI.playNow(keepAudio);

    document.getElementById('lblLivePath').innerText = mediaLabel(filePath);

    const ext = filePath.split('.').pop().toLowerCase();
    const isImg = ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext);

    const livePlayer = document.getElementById('livePlayer');
    const liveCtrlEmpty = document.getElementById('liveControlEmpty');
    const liveTransport = document.getElementById('liveTransport');

    if (isYouTube(filePath)) {
        // YouTube plays (with sound) only on the projector; this panel shows its state
        // and controls it through the transport bar (YT_CMD / YT_STATE).
        livePlayer.pause();
        livePlayer.removeAttribute('src');
        livePlayer.load();
        livePlayer.style.display = 'none';
        liveCtrlEmpty.style.display = 'none';
        setLivePicture(youTubeThumbnail(CANONICAL.exec(filePath)[1]));
        setLiveCaption('YouTube กำลังโหลด…');
        document.getElementById('liveTime').innerText = '0:00';
        document.getElementById('liveDuration').innerText = '0:00';
        document.getElementById('liveSeek').value = '0';
        liveTransport.classList.remove('hidden');
        setYtLive(filePath);
        setArmed(false);
        return;
    }
    setYtLive(null);
    setLiveCaption(null);
    setLivePicture(isImg ? `file://${filePath}` : null);

    const videoLoaded = livePlayer.src && livePlayer.src !== window.location.href;

    if (isImg && isQuick && videoLoaded) {
        livePlayer.style.display = 'block';
        liveCtrlEmpty.style.display = 'none';
        liveTransport.classList.remove('hidden');
    } else if (isImg && keepAudio) {
        livePlayer.style.display = 'block';
        liveCtrlEmpty.style.display = 'none';
        liveTransport.classList.remove('hidden');
    } else if (isImg) {
        livePlayer.pause();
        livePlayer.removeAttribute('src');
        livePlayer.load();
        livePlayer.style.display = 'none';
        liveCtrlEmpty.style.display = 'none';
        liveTransport.classList.add('hidden');
    } else {
        livePlayer.style.display = 'block';
        livePlayer.src = `file://${filePath}`;
        livePlayer.load();
        livePlayer.play().catch(e => console.log(e));
        liveCtrlEmpty.style.display = 'none';
        liveTransport.classList.remove('hidden');
    }

    setArmed(false);
}

// Header switch between the media console and the lucky draw page.
function setupModeSwitch() {
    const buttons = { media: document.getElementById('btnModeMedia'), lucky: document.getElementById('btnModeLucky') };
    const media = document.querySelector('main.console-layout');
    const lucky = document.getElementById('luckyWorkspace');
    // The lucky draw page fills the window between the sticky header and the Standby bar.
    const fit = () => {
        const root = document.documentElement.style;
        root.setProperty('--lw-top', `${document.querySelector('header').offsetHeight}px`);
        root.setProperty('--lw-bottom', `${document.querySelector('.emergency-bar').offsetHeight}px`);
    };
    const set = mode => {
        appMode = mode;
        media.style.display = mode === 'media' ? '' : 'none';
        lucky.style.display = mode === 'lucky' ? 'flex' : 'none';
        for (const [name, button] of Object.entries(buttons)) {
            button.classList.toggle('is-active', name === mode);
            button.setAttribute('aria-pressed', String(name === mode));
        }
        fit();
        luckyPanel.setVisible(mode === 'lucky');
        if (mode === 'lucky') document.getElementById('luckySearch').focus();
    };
    buttons.media.addEventListener('click', () => set('media'));
    buttons.lucky.addEventListener('click', () => set('lucky'));
    window.addEventListener('resize', fit);
    fit();
}

function setupMediaMenus() {
    const menus = {
        library: ['btnLibraryMenu', 'libraryPanel'],
        slideshow: ['btnSlideshowMenu', 'slideshowPanel']
    };
    const show = menu => {
        activeMediaMenu = menu;
        for (const [name, [buttonId, panelId]] of Object.entries(menus)) {
            const selected = name === menu;
            const button = document.getElementById(buttonId);
            document.getElementById(panelId).classList.toggle('hidden', !selected);
            button.setAttribute('aria-pressed', String(selected));
            button.classList.toggle('btn-primary', selected);
            button.classList.toggle('btn-slate', !selected);
        }
    };
    for (const [name, [buttonId]] of Object.entries(menus)) {
        document.getElementById(buttonId).addEventListener('click', () => show(name));
    }
}

function setupSlideshow(settings) {
    const seconds = document.getElementById('numSlideSeconds');
    const loop = document.getElementById('chkSlideLoop');
    const start = document.getElementById('btnStartSlideshow');
    const stop = document.getElementById('btnStopSlideshow');
    const status = document.getElementById('slideshowStatus');
    if (Number.isFinite(settings.slideSeconds) && settings.slideSeconds >= 1 && settings.slideSeconds <= 3600) seconds.value = settings.slideSeconds;
    if (typeof settings.slideLoop === 'boolean') loop.checked = settings.slideLoop;
    slideshow = new Slideshow(
        filePath => sendToLive(filePath, false, true),
        (running, index, total) => {
            start.disabled = running;
            stop.disabled = !running;
            seconds.disabled = running;
            loop.disabled = running;
            document.getElementById('numFadeTime').disabled = running;
            status.innerText = running ? `กำลังเล่นภาพ ${index} / ${total}` : 'หยุดแล้ว — ภาพล่าสุดยังอยู่บนจอ';
        }
    );
    start.addEventListener('click', () => {
        if (!seconds.reportValidity()) return;
        const duration = Number(seconds.value);
        const fade = Number(document.getElementById('numFadeTime').value);
        if (!slideshow.start(slideshowQueue.getQueue(), duration, loop.checked, fade)) {
            status.innerText = 'เพิ่มภาพจากคลังลงชุดเล่น และตรวจสอบเวลา (1–3600 วินาที) / Fade (0–3600 วินาที)';
            return;
        }
        saveSettings({ slideSeconds: duration, slideLoop: loop.checked });
    });
    stop.addEventListener('click', () => slideshow.stop());
}

function setupTransport() {
    const livePlayer = document.getElementById('livePlayer');
    const liveTime = document.getElementById('liveTime');
    const liveDuration = document.getElementById('liveDuration');
    const liveSeek = document.getElementById('liveSeek');
    const liveVol = document.getElementById('liveVol');
    if (!livePlayer || !liveSeek) return;

    let userSeeking = false;

    livePlayer.addEventListener('loadedmetadata', () => {
        const dur = livePlayer.duration || 0;
        liveDuration.innerText = formatTime(dur);
        liveSeek.max = String(dur || 100);
    });

    livePlayer.addEventListener('timeupdate', () => {
        if (userSeeking) return;
        liveTime.innerText = formatTime(livePlayer.currentTime);
        if (livePlayer.duration) liveSeek.value = String(livePlayer.currentTime);
    });

    liveSeek.addEventListener('input', () => {
        userSeeking = true;
        liveTime.innerText = formatTime(parseFloat(liveSeek.value));
    });
    liveSeek.addEventListener('change', () => {
        const t = parseFloat(liveSeek.value);
        if (!isNaN(t)) {
            if (ytLive) window.electronAPI.ytCommand({ cmd: 'seek', t });
            else livePlayer.currentTime = t; // SyncManager forwards via 'seeked'
        }
        userSeeking = false;
    });

    liveVol.addEventListener('input', () => {
        const v = parseFloat(liveVol.value);
        if (isNaN(v)) return;
        if (ytLive) window.electronAPI.ytCommand({ cmd: 'volume', v });
        else livePlayer.volume = v; // SyncManager forwards via 'volumechange'
    });

    document.getElementById('liveYtToggle').addEventListener('click', () => {
        if (ytLive) window.electronAPI.ytCommand({ cmd: 'toggle' });
    });

    // Playback state reported by the YouTube player on the projector.
    const YT_ERRORS = {
        2: 'ลิงก์วิดีโอไม่ถูกต้อง',
        5: 'เล่นวิดีโอนี้ไม่ได้',
        100: 'ไม่พบวิดีโอ (ถูกลบหรือตั้งเป็นส่วนตัว)',
        101: 'วิดีโอนี้เล่นนอก YouTube ไม่ได้ (เจ้าของไม่อนุญาต หรือไม่มีวิดีโอนี้)',
        150: 'วิดีโอนี้เล่นนอก YouTube ไม่ได้ (เจ้าของไม่อนุญาต หรือไม่มีวิดีโอนี้)',
        api: 'โหลด YouTube ไม่ได้ — ตรวจการเชื่อมต่ออินเทอร์เน็ต',
        server: 'ตัวเล่น YouTube ในแอปเริ่มไม่ได้ — ลองปิดแล้วเปิดแอปใหม่'
    };
    const YT_STATES = { 0: 'YouTube เล่นจบแล้ว', 1: '▶ YouTube กำลังเล่นบนจอ', 2: '⏸ YouTube หยุดชั่วคราว', 3: 'YouTube กำลังโหลด…' };
    const ytToggle = document.getElementById('liveYtToggle');
    window.electronAPI.onYtState(state => {
        if (!ytLive || !state) return;
        if (state.error != null) {
            setLiveCaption(`YouTube เล่นไม่ได้: ${YT_ERRORS[state.error] || `รหัส ${state.error}`}`);
            return;
        }
        setLiveCaption(YT_STATES[state.state] || 'YouTube บนจอ');
        ytToggle.innerText = state.state === 1 ? '⏸' : '▶';
        if (userSeeking) return;
        const d = Number(state.d) || 0;
        liveDuration.innerText = formatTime(d);
        liveSeek.max = String(d || 100);
        liveTime.innerText = formatTime(Number(state.t) || 0);
        liveSeek.value = String(Number(state.t) || 0);
    });
}

// YouTube links in the library: typed/pasted into the box, or pasted anywhere (Ctrl+V).
function setupYouTube() {
    const form = document.getElementById('ytForm');
    const input = document.getElementById('ytUrl');
    const status = document.getElementById('libraryStatus');

    const add = async (text) => {
        const entry = canonicalYouTube(text);
        if (!entry) {
            status.innerText = 'ลิงก์นี้ไม่ใช่ลิงก์วิดีโอ YouTube';
            return false;
        }
        playlist.addFiles([entry]);
        playlist.setActive(entry);
        status.innerText = 'เพิ่มวิดีโอ YouTube แล้ว — ตอนเล่นต้องต่ออินเทอร์เน็ต';
        if (!youTubeTitle(entry)) {
            const title = await window.electronAPI.ytTitle(entry);
            if (title) {
                rememberYouTubeTitle(entry, title);
                playlist.render();
                if (currentHoldFile === entry) document.getElementById('lblSelectedPath').innerText = mediaLabel(entry);
            }
        }
        return true;
    };

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (await add(input.value)) input.value = '';
    });

    window.addEventListener('paste', (e) => {
        const t = e.target;
        if (appMode !== 'media' || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable))) return;
        const text = e.clipboardData && e.clipboardData.getData('text');
        if (text && canonicalYouTube(text)) {
            e.preventDefault();
            add(text);
        }
    });
}

function setupDragDrop() {
    const overlay = document.getElementById('dropOverlay');
    let dragDepth = 0;

    const showOverlay = () => { if (overlay) { overlay.classList.remove('hidden'); overlay.classList.add('flex'); } };
    const hideOverlay = () => { if (overlay) { overlay.classList.add('hidden'); overlay.classList.remove('flex'); } };

    window.addEventListener('dragenter', (e) => {
        if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
        dragDepth++;
        showOverlay();
    });
    window.addEventListener('dragover', (e) => {
        if (e.dataTransfer && e.dataTransfer.types.includes('Files')) e.preventDefault();
    });
    window.addEventListener('dragleave', () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) hideOverlay();
    });
    window.addEventListener('drop', (e) => {
        if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragDepth = 0;
        hideOverlay();
        const paths = [...e.dataTransfer.files]
            .map(f => f.path)
            .filter(p => p && MEDIA_EXT.test(p));
        if (paths.length) {
            playlist.addFiles(paths);
            playlist.setActive(paths[0]);
        }
    });
}

function setupKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
        const t = e.target;
        const tag = t && t.tagName;
        // A focused toggle (Keep Audio / Loop checkbox) is not typing, so shortcuts still work after clicking one.
        const isToggle = tag === 'INPUT' && t.type === 'checkbox';
        const isEditable = (tag === 'INPUT' && !isToggle) || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable);
        if (isEditable) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        // On the lucky draw page only Standby (B), mute (M) and the shortcut list (?) stay
        // active, so Enter/Space press the focused button instead of sending media live.
        if (appMode === 'lucky' && !['b', 'B', 'm', 'M', '?', '/'].includes(e.key)) return;
        if (t && t.closest && t.closest('#luckySettings')) return;

        const livePlayer = document.getElementById('livePlayer');
        const btnPlay = document.getElementById('btnPlay');
        const btnQuickLive = document.getElementById('btnQuickLive');
        const btnSend = document.getElementById('btnSend');
        const chkLoop = document.getElementById('chkLoop');
        const chkKeepAudio = document.getElementById('chkKeepAudio');
        const activeQueue = { library: playlist, slideshow: slideshowQueue }[activeMediaMenu] || null;

        switch (e.key) {
            case ' ':
                e.preventDefault();
                if (ytLive) {
                    window.electronAPI.ytCommand({ cmd: 'toggle' });
                } else if (livePlayer && livePlayer.src && livePlayer.src !== window.location.href) {
                    if (livePlayer.paused) livePlayer.play().catch(() => { });
                    else livePlayer.pause();
                }
                break;
            case 'Enter':
                e.preventDefault();
                if (btnPlay && !btnPlay.disabled) btnPlay.click();
                else if (btnQuickLive && !btnQuickLive.disabled) btnQuickLive.click();
                break;
            case 's':
            case 'S':
                e.preventDefault();
                if (btnSend && !btnSend.disabled) btnSend.click();
                break;
            case 'b':
            case 'B':
                e.preventDefault();
                emergencyHold();
                break;
            case 'ArrowDown':
                e.preventDefault();
                if (activeQueue) activeQueue.moveActive(1);
                break;
            case 'ArrowUp':
                e.preventDefault();
                if (activeQueue) activeQueue.moveActive(-1);
                break;
            case 'Delete':
                e.preventDefault();
                if (activeQueue) activeQueue.removeActive();
                break;
            case 'l':
            case 'L':
                e.preventDefault();
                if (chkLoop) {
                    chkLoop.checked = !chkLoop.checked;
                    chkLoop.dispatchEvent(new Event('change'));
                }
                break;
            case 'm':
            case 'M':
                e.preventDefault();
                toggleMute();
                break;
            case 'k':
            case 'K':
                e.preventDefault();
                if (chkKeepAudio) {
                    chkKeepAudio.checked = !chkKeepAudio.checked;
                    chkKeepAudio.dispatchEvent(new Event('change'));
                }
                break;
            case '?':
            case '/':
                if (e.key === '?' || e.shiftKey) {
                    e.preventDefault();
                    toggleShortcutPanel();
                }
                break;
        }
    });
}

function toggleShortcutPanel() {
    const panel = document.getElementById('shortcutPanel');
    if (!panel) return;
    if (panel.classList.contains('hidden')) {
        panel.classList.remove('hidden');
        panel.classList.add('flex');
    } else {
        panel.classList.add('hidden');
        panel.classList.remove('flex');
    }
}

function setupShortcutPanel() {
    const panel = document.getElementById('shortcutPanel');
    const closeBtn = document.getElementById('btnCloseShortcuts');
    if (closeBtn) closeBtn.addEventListener('click', toggleShortcutPanel);
    if (panel) {
        panel.addEventListener('click', (e) => {
            if (e.target === panel) toggleShortcutPanel();
        });
    }
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && panel && !panel.classList.contains('hidden')) {
            toggleShortcutPanel();
        }
    });
}
