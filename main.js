const { app, BrowserWindow, ipcMain, dialog, screen, net } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { readWorkbook } = require('./lib/sheet-reader');
const { buildXlsx } = require('./lib/xlsx-writer');

// YouTube refuses to play embeds from file:// pages (error 152/153), so the YouTube
// player page is served from a tiny local web server (loopback only, one page).
// The page is opened as http://localhost:<port>, not http://127.0.0.1:<port>: YouTube
// refuses music-label videos (error 150) on sites whose address is a bare IP.
let ytBase = null;
const ytPage = (req, res) => {
    if (req.method !== 'GET' || !req.url.startsWith('/yt-player.html')) {
        res.writeHead(404).end();
        return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(path.join(__dirname, 'src', 'yt-player.html')));
};
const ytServer = http.createServer(ytPage);
const ytServer6 = http.createServer(ytPage); // "localhost" may resolve to IPv6 ::1 first
const ytReady = new Promise(resolve => {
    ytServer.on('error', () => resolve(null));
    ytServer.listen(0, '127.0.0.1', () => {
        const port = ytServer.address().port;
        ytBase = `http://localhost:${port}`;
        ytServer6.once('error', () => resolve(ytBase)); // no IPv6 here: IPv4 alone is enough
        ytServer6.listen(port, '::1', () => resolve(ytBase));
    });
});

let controlWindow = null;
let displayWindow = null;
let displays = [];
let audioMuted = false; // master mute: both windows (control preview + projector)

// Send to a window only while it still exists. While the app closes (or after the
// projector window was closed on its own) messages can still arrive for a window that
// is already destroyed; touching it throws "Object has been destroyed".
const alive = win => Boolean(win && !win.isDestroyed());
function sendTo(win, channel, ...args) {
    if (alive(win)) win.webContents.send(channel, ...args);
}

function createControlWindow() {
    controlWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 900,
        minHeight: 700,
        title: 'Projector Control - Control Panel',
        webPreferences: {
            preload: path.join(__dirname, 'src', 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: false // allow local files
        }
    });

    controlWindow.loadFile(path.join(__dirname, 'src', 'control.html'));

    controlWindow.on('closed', () => {
        controlWindow = null;
        // close the projector right away so a playing video/YouTube stops with the app
        if (alive(displayWindow)) displayWindow.close();
        app.quit();
    });
}

function createDisplayWindow(monitorIndex = null) {
    if (alive(displayWindow)) {
        displayWindow.close();
    }

    displays = screen.getAllDisplays();

    // Choose target monitor, default to secondary display if monitorIndex not specified
    let targetDisplay = displays[0];
    if (monitorIndex !== null && displays[monitorIndex]) {
        targetDisplay = displays[monitorIndex];
    } else if (displays.length > 1) {
        targetDisplay = displays[1];
    }

    const win = new BrowserWindow({
        x: targetDisplay.bounds.x,
        y: targetDisplay.bounds.y,
        width: targetDisplay.bounds.width,
        height: targetDisplay.bounds.height,
        title: 'Projector Control - Display',
        fullscreen: true,
        autoHideMenuBar: true,
        webPreferences: {
            preload: path.join(__dirname, 'src', 'preload.js'),
            contextIsolation: true,
            webSecurity: false
        }
    });

    displayWindow = win;
    win.webContents.setAudioMuted(audioMuted);
    win.loadFile(path.join(__dirname, 'src', 'display.html'));
    // A new projector window starts blank: the control panel sends transition, fade time,
    // loop and on-screen text/timer again.
    win.webContents.on('did-finish-load', () => {
        if (displayWindow === win) sendTo(controlWindow, 'DISPLAY_READY');
    });

    // Forget the window once it is gone (closed on its own, or replaced by Switch Display).
    win.on('closed', () => {
        if (displayWindow === win) displayWindow = null;
    });

    win.webContents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown') return;
        if (input.key === 'Escape') {
            win.setFullScreen(false);
        } else if (input.key === 'F11') {
            win.setFullScreen(!win.isFullScreen());
        }
    });
}

app.whenReady().then(() => {
    createControlWindow();
    createDisplayWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createControlWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

// IPC: Select File
ipcMain.handle('dialog:openFile', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(controlWindow, {
        properties: ['openFile', 'multiSelections'],
        filters: [
            { name: 'Media', extensions: ['mp4', 'mkv', 'mov', 'webm', 'mp3', 'wav', 'png', 'jpg', 'jpeg', 'gif', 'webp'] }
        ]
    });
    if (canceled) { return []; } else { return filePaths; }
});

// IPC: Get Monitors
ipcMain.handle('get-monitors', () => {
    displays = screen.getAllDisplays();
    return displays.map((d, index) => ({ id: index, bounds: d.bounds }));
});

// IPC: Change Monitor
ipcMain.on('set-monitor', (event, index) => {
    createDisplayWindow(index);
});

// IPC: Send media to display (Hold state)
ipcMain.on('ARM_MEDIA', (event, filePath) => {
    sendTo(displayWindow, 'ARM_MEDIA', filePath);
});

// IPC: Play the loaded media
ipcMain.on('PLAY_NOW', (event, keepAudio) => {
    sendTo(displayWindow, 'PLAY_NOW', keepAudio);
});

// IPC: Toggle Loop
ipcMain.on('SET_LOOP', (event, loopValue) => {
    sendTo(displayWindow, 'SET_LOOP', loopValue);
});

// IPC: Set Fade Time
ipcMain.on('SET_FADE_TIME', (event, time) => {
    sendTo(displayWindow, 'SET_FADE_TIME', time);
});

// IPC: Transition type, on-screen text / timer (control -> projector)
ipcMain.on('SET_TRANSITION', (event, type) => { sendTo(displayWindow, 'SET_TRANSITION', type); });
ipcMain.on('OVERLAY_TEXT', (event, state) => { sendTo(displayWindow, 'OVERLAY_TEXT', state); });
ipcMain.on('OVERLAY_TIMER', (event, state) => { sendTo(displayWindow, 'OVERLAY_TIMER', state); });

// IPC: Master mute - silences everything this app plays (videos, YouTube, lucky-draw sounds)
ipcMain.on('SET_AUDIO_MUTED', (event, muted) => {
    audioMuted = Boolean(muted);
    for (const win of [controlWindow, displayWindow]) {
        if (alive(win)) win.webContents.setAudioMuted(audioMuted);
    }
});

// IPC: Media Controls sync
ipcMain.on('MEDIA_PLAY', () => { sendTo(displayWindow, 'MEDIA_PLAY'); });
ipcMain.on('MEDIA_PAUSE', () => { sendTo(displayWindow, 'MEDIA_PAUSE'); });
ipcMain.on('MEDIA_SEEK', (event, time) => { sendTo(displayWindow, 'MEDIA_SEEK', time); });
ipcMain.on('MEDIA_VOLUME', (event, vol) => { sendTo(displayWindow, 'MEDIA_VOLUME', vol); });

// IPC: Emergency Hold
ipcMain.on('SHOW_HOLD', () => {
    sendTo(displayWindow, 'SHOW_HOLD');
});

// IPC: Lucky draw - pick and read a names file (Excel/CSV), or a lucky draw export (all its sheets)
ipcMain.handle('lucky:openNames', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(controlWindow, {
        title: 'นำเข้ารายชื่อหรือผลรางวัล',
        properties: ['openFile'],
        filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'xlsm', 'csv', 'xls'] }]
    });
    if (canceled || !filePaths.length) return null;
    try {
        // rows = first sheet (names / attendance); sheets = the rest (winners + prizes of an export)
        const [first, ...rest] = readWorkbook(filePaths[0]);
        return { file: filePaths[0], rows: first.rows, sheets: rest };
    } catch (e) {
        return { file: filePaths[0], error: e.message };
    }
});

// IPC: Lucky draw - pick a sound file (path only; played from its original location)
ipcMain.handle('lucky:openSound', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(controlWindow, {
        title: 'เลือกไฟล์เสียง',
        properties: ['openFile'],
        filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a'] }]
    });
    return canceled || !filePaths.length ? null : filePaths[0];
});

// IPC: Lucky draw - save the attendance list (+ winners and prizes sheets) as .xlsx where the operator chooses.
// `sheet` is one worksheet ({ rows }) or a workbook ({ sheets: [{ rows }, ...] }).
ipcMain.handle('lucky:exportAttendance', async (event, sheet) => {
    const sheets = sheet && (Array.isArray(sheet.sheets) ? sheet.sheets : [sheet]);
    if (!sheets || !sheets.length || !sheets.every(s => s && Array.isArray(s.rows))) return { error: 'INVALID' };
    const fileName = String(sheet.fileName || 'ผู้เข้าร่วม.xlsx').replace(/[\\/:*?"<>|]/g, '-');
    const { canceled, filePath } = await dialog.showSaveDialog(controlWindow, {
        title: 'Export ผู้เข้าร่วมและผลรางวัล',
        defaultPath: path.join(app.getPath('documents'), fileName),
        filters: [{ name: 'Excel', extensions: ['xlsx'] }]
    });
    if (canceled || !filePath) return null;
    try {
        fs.writeFileSync(filePath, buildXlsx(sheet));
        return { file: filePath };
    } catch (e) {
        return { file: filePath, error: e.code === 'EBUSY' || e.code === 'EPERM' ? 'BUSY' : e.message };
    }
});

// IPC: Lucky draw wheel - control -> display, and the spin result display -> control
ipcMain.on('LUCKY_SHOW', (event, state) => { sendTo(displayWindow, 'LUCKY_SHOW', state); });
ipcMain.on('LUCKY_UPDATE', (event, state) => { sendTo(displayWindow, 'LUCKY_UPDATE', state); });
ipcMain.on('LUCKY_SPIN', (event, spin) => { sendTo(displayWindow, 'LUCKY_SPIN', spin); });
ipcMain.on('LUCKY_DONE', (event, result) => { sendTo(controlWindow, 'LUCKY_DONE', result); });

// IPC: YouTube - local player address, video title, commands and playback state
ipcMain.handle('yt:base', () => ytReady);
ipcMain.handle('yt:title', async (event, url) => {
    try {
        const res = await net.fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`);
        if (!res.ok) return null;
        const data = await res.json();
        return typeof data.title === 'string' ? data.title : null;
    } catch {
        return null; // offline: the library shows "YouTube · <id>"
    }
});
ipcMain.on('YT_CMD', (event, cmd) => { sendTo(displayWindow, 'YT_CMD', cmd); });
ipcMain.on('YT_STATE', (event, state) => { sendTo(controlWindow, 'YT_STATE', state); });

// IPC: Capture Live Screen
ipcMain.handle('capture-live', async () => {
    if (!alive(displayWindow)) return null;
    try {
        const image = await displayWindow.webContents.capturePage();
        const buffer = image.toPNG();
        // save to temp directory
        const tempPath = path.join(app.getPath('temp'), `snapshot_${Date.now()}.png`);
        fs.writeFileSync(tempPath, buffer);
        return tempPath;
    } catch (e) {
        console.error("Capture failure:", e);
        return null;
    }
});
