import { Playlist } from './components/Playlist.js';
import { MediaDisplay } from './components/MediaDisplay.js';
import { SyncManager } from './components/SyncManager.js';
import { MonitorSetup } from './components/MonitorSetup.js';
import { Slideshow } from './components/Slideshow.js';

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
            document.getElementById('lblSelectedPath').innerText = filePath.split('\\').pop() || filePath;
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

    // Restore persisted settings
    const settings = loadSettings();
    setupSlideshow(settings);
    const numFadeTime = document.getElementById('numFadeTime');
    const chkLoop = document.getElementById('chkLoop');
    const chkKeepAudio = document.getElementById('chkKeepAudio');

    if (typeof settings.fadeTime === 'number' && numFadeTime) numFadeTime.value = settings.fadeTime;
    if (typeof settings.loop === 'boolean' && chkLoop) chkLoop.checked = settings.loop;
    if (typeof settings.keepAudio === 'boolean' && chkKeepAudio) chkKeepAudio.checked = settings.keepAudio;

    // Apply restored values via IPC after a tick (display window must be ready)
    setTimeout(() => {
        if (numFadeTime) {
            const t = parseFloat(numFadeTime.value);
            if (!isNaN(t) && t >= 0) window.electronAPI.setFadeTime(t);
        }
        if (chkLoop && syncManager) syncManager.setLoop(chkLoop.checked);
    }, 200);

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
        MonitorSetup.changeMonitor('monitorSelect');
    });

    setupTransport();
    setupDragDrop();
    setupKeyboardShortcuts();
    setupShortcutPanel();
});

function emergencyHold() {
    slideshow.stop();
    window.electronAPI.showHold();

    const liveCtrlEmpty = document.getElementById('liveControlEmpty');
    if (liveCtrlEmpty) {
        liveCtrlEmpty.style.display = 'flex';
        liveCtrlEmpty.innerText = 'No media playing';
    }
    document.getElementById('lblLivePath').innerText = 'Standby';

    const livePlayer = document.getElementById('livePlayer');
    if (livePlayer) {
        livePlayer.pause();
        livePlayer.removeAttribute('src');
        livePlayer.load();
        livePlayer.style.display = 'none';
    }

    document.getElementById('liveTransport').classList.add('hidden');
    setArmed(false);
    flash('btnHold');
}

function sendToLive(filePath, isQuick = false, fromSlideshow = false) {
    if (!fromSlideshow) slideshow.stop();
    const keepAudioRaw = document.getElementById('chkKeepAudio');
    const keepAudio = keepAudioRaw ? keepAudioRaw.checked : false;

    window.electronAPI.armMedia(filePath);
    window.electronAPI.playNow(keepAudio);

    const shortName = filePath.split('\\').pop() || filePath;
    document.getElementById('lblLivePath').innerText = shortName;

    const ext = filePath.split('.').pop().toLowerCase();
    const isImg = ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext);

    const livePlayer = document.getElementById('livePlayer');
    const liveCtrlEmpty = document.getElementById('liveControlEmpty');
    const liveTransport = document.getElementById('liveTransport');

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
        liveCtrlEmpty.style.display = 'flex';
        liveCtrlEmpty.innerText = '🖼️ Image on screen';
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

function setupMediaMenus() {
    const libraryButton = document.getElementById('btnLibraryMenu');
    const slideshowButton = document.getElementById('btnSlideshowMenu');
    const show = menu => {
        activeMediaMenu = menu;
        const library = menu === 'library';
        document.getElementById('libraryPanel').classList.toggle('hidden', !library);
        document.getElementById('slideshowPanel').classList.toggle('hidden', library);
        for (const [button, selected] of [[libraryButton, library], [slideshowButton, !library]]) {
            button.setAttribute('aria-pressed', String(selected));
            button.classList.toggle('btn-primary', selected);
            button.classList.toggle('btn-slate', !selected);
        }
    };
    libraryButton.addEventListener('click', () => show('library'));
    slideshowButton.addEventListener('click', () => show('slideshow'));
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
        if (!isNaN(t)) livePlayer.currentTime = t; // SyncManager forwards via 'seeked'
        userSeeking = false;
    });

    liveVol.addEventListener('input', () => {
        const v = parseFloat(liveVol.value);
        if (!isNaN(v)) livePlayer.volume = v; // SyncManager forwards via 'volumechange'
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
        const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable);
        if (isEditable) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;

        const livePlayer = document.getElementById('livePlayer');
        const btnPlay = document.getElementById('btnPlay');
        const btnQuickLive = document.getElementById('btnQuickLive');
        const btnSend = document.getElementById('btnSend');
        const chkLoop = document.getElementById('chkLoop');
        const chkKeepAudio = document.getElementById('chkKeepAudio');
        const activeQueue = activeMediaMenu === 'library' ? playlist : slideshowQueue;

        switch (e.key) {
            case ' ':
                e.preventDefault();
                if (livePlayer && livePlayer.src && livePlayer.src !== window.location.href) {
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
