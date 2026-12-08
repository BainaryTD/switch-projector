const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    openFile: () => ipcRenderer.invoke('dialog:openFile'),
    getMonitors: () => ipcRenderer.invoke('get-monitors'),
    setMonitor: (index) => ipcRenderer.send('set-monitor', index),
    armMedia: (filePath) => ipcRenderer.send('ARM_MEDIA', filePath),
    playNow: (keepAudio) => ipcRenderer.send('PLAY_NOW', keepAudio),
    showHold: () => ipcRenderer.send('SHOW_HOLD'),

    // New Feature APIs
    captureLive: () => ipcRenderer.invoke('capture-live'),
    setLoop: (loopValue) => ipcRenderer.send('SET_LOOP', loopValue),
    setFadeTime: (time) => ipcRenderer.send('SET_FADE_TIME', time),

    // Sync Media Control
    mediaPlay: () => ipcRenderer.send('MEDIA_PLAY'),
    mediaPause: () => ipcRenderer.send('MEDIA_PAUSE'),
    mediaSeek: (time) => ipcRenderer.send('MEDIA_SEEK', time),
    mediaVolume: (vol) => ipcRenderer.send('MEDIA_VOLUME', vol),

    // For Receiving on Display window
    onArmMedia: (callback) => ipcRenderer.on('ARM_MEDIA', (event, path) => callback(path)),
    onPlayNow: (callback) => ipcRenderer.on('PLAY_NOW', (event, keepAudio) => callback(keepAudio)),
    onShowHold: (callback) => ipcRenderer.on('SHOW_HOLD', () => callback()),
    onSetLoop: (callback) => ipcRenderer.on('SET_LOOP', (event, loopValue) => callback(loopValue)),
    onSetFadeTime: (callback) => ipcRenderer.on('SET_FADE_TIME', (event, time) => callback(time)),

    onMediaPlay: (callback) => ipcRenderer.on('MEDIA_PLAY', () => callback()),
    onMediaPause: (callback) => ipcRenderer.on('MEDIA_PAUSE', () => callback()),
    onMediaSeek: (callback) => ipcRenderer.on('MEDIA_SEEK', (event, time) => callback(time)),
    onMediaVolume: (callback) => ipcRenderer.on('MEDIA_VOLUME', (event, vol) => callback(vol)),

    // Lucky draw
    luckyOpenNames: () => ipcRenderer.invoke('lucky:openNames'),
    luckyOpenSound: () => ipcRenderer.invoke('lucky:openSound'),
    luckyExportAttendance: (sheet) => ipcRenderer.invoke('lucky:exportAttendance', sheet),
    luckyShow: (state) => ipcRenderer.send('LUCKY_SHOW', state),
    luckyUpdate: (state) => ipcRenderer.send('LUCKY_UPDATE', state),
    luckySpin: (spin) => ipcRenderer.send('LUCKY_SPIN', spin),
    luckyDone: (result) => ipcRenderer.send('LUCKY_DONE', result),
    onLuckyShow: (callback) => ipcRenderer.on('LUCKY_SHOW', (event, state) => callback(state)),
    onLuckyUpdate: (callback) => ipcRenderer.on('LUCKY_UPDATE', (event, state) => callback(state)),
    onLuckySpin: (callback) => ipcRenderer.on('LUCKY_SPIN', (event, spin) => callback(spin)),
    onLuckyDone: (callback) => ipcRenderer.on('LUCKY_DONE', (event, result) => callback(result)),

    // YouTube
    ytBase: () => ipcRenderer.invoke('yt:base'),
    ytTitle: (url) => ipcRenderer.invoke('yt:title', url),
    ytCommand: (cmd) => ipcRenderer.send('YT_CMD', cmd),
    ytState: (state) => ipcRenderer.send('YT_STATE', state),
    onYtCommand: (callback) => ipcRenderer.on('YT_CMD', (event, cmd) => callback(cmd)),
    onYtState: (callback) => ipcRenderer.on('YT_STATE', (event, state) => callback(state)),

    // Transition between two pieces of media, on-screen text / timer, master mute
    setTransition: (type) => ipcRenderer.send('SET_TRANSITION', type),
    onSetTransition: (callback) => ipcRenderer.on('SET_TRANSITION', (event, type) => callback(type)),
    overlayText: (state) => ipcRenderer.send('OVERLAY_TEXT', state),
    overlayTimer: (state) => ipcRenderer.send('OVERLAY_TIMER', state),
    onOverlayText: (callback) => ipcRenderer.on('OVERLAY_TEXT', (event, state) => callback(state)),
    onOverlayTimer: (callback) => ipcRenderer.on('OVERLAY_TIMER', (event, state) => callback(state)),
    setAudioMuted: (muted) => ipcRenderer.send('SET_AUDIO_MUTED', muted),
    // control window: the projector window was (re)opened -> send the current settings again
    onDisplayReady: (callback) => ipcRenderer.on('DISPLAY_READY', () => callback())
});
