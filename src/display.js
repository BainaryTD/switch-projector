const holdScreen = document.getElementById('holdScreen');
const videoPlayer = document.getElementById('videoPlayer');
const imagePlayer = document.getElementById('imagePlayer');
const blackFade = document.getElementById('blackFade');

let currentIsImage = false;
let armedFilePath = null;
let isLivePlaying = false; // Track if we are currently displaying something on projector
let currentFadeTimeMs = 800; // default 0.8s * 1000
let playbackVersion = 0;

// Transitions between two pieces of media (OBS-style):
//   'cut'        switch instantly
//   'fade'       cross-fade: the outgoing picture fades away over the incoming one
//   'fade-black' fade through black (the original behaviour, default)
//   'slide'      outgoing slides out to the left while the incoming slides in
//   'swipe'      incoming swipes in from the right over the outgoing
// fade/slide/swipe use a still of the outgoing picture (#transitionShot). A YouTube
// picture cannot be captured (cross-origin), so those fall back to fade-black.
const TRANSITIONS = ['cut', 'fade', 'fade-black', 'slide', 'swipe'];
const mediaLayer = document.getElementById('mediaLayer');
const shot = document.getElementById('transitionShot');
let transition = 'fade-black';

function applyFadeDurations() {
    const seconds = transition === 'cut' ? 0 : currentFadeTimeMs / 1000;
    if (blackFade) blackFade.style.transition = `opacity ${seconds}s`;
    if (holdScreen) holdScreen.style.transition = `opacity ${seconds}s`;
}

function resetTransition() {
    if (shot) {
        if (shot.getAnimations) shot.getAnimations().forEach(a => a.cancel());
        shot.style.display = 'none';
    }
    if (mediaLayer) {
        if (mediaLayer.getAnimations) mediaLayer.getAnimations().forEach(a => a.cancel());
        mediaLayer.style.transform = '';
    }
}

// Draw what is on screen now (video frame or image, letterboxed) into #transitionShot.
function takeSnapshot() {
    if (!shot || !shot.getContext || ytOn) return false;
    const source = currentIsImage ? imagePlayer : videoPlayer;
    const w = currentIsImage ? source.naturalWidth : source.videoWidth;
    const h = currentIsImage ? source.naturalHeight : source.videoHeight;
    if (!w || !h || source.style.display === 'none') return false;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(window.innerWidth * dpr);
    const H = Math.round(window.innerHeight * dpr);
    shot.width = W;
    shot.height = H;
    const g = shot.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    const scale = Math.min(W / w, H / h);
    try {
        g.drawImage(source, (W - w * scale) / 2, (H - h * scale) / 2, w * scale, h * scale);
    } catch {
        return false;
    }
    shot.style.zIndex = '6';
    shot.style.opacity = '1';
    shot.style.display = 'block';
    return true;
}

function animateTransition(type, version) {
    const options = { duration: Math.max(1, currentFadeTimeMs), easing: 'ease-in-out', fill: 'forwards' };
    const done = () => { if (version === playbackVersion) resetTransition(); };
    let main = null;
    if (type === 'fade') {
        main = shot.animate([{ opacity: 1 }, { opacity: 0 }], options);
    } else if (type === 'slide') {
        main = shot.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-100%)' }], options);
        mediaLayer.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], options);
    } else if (type === 'swipe') {
        shot.style.zIndex = '4'; // under the incoming media
        main = mediaLayer.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], options);
    }
    if (main) main.onfinish = done;
    else setTimeout(done, options.duration);
}

window.electronAPI.onSetTransition((type) => {
    if (TRANSITIONS.includes(type)) transition = type;
    applyFadeDurations();
});

// YouTube entries ("https://www.youtube.com/watch?v=<id>[&t=<s>]") play in an iframe with
// the local YouTube player page (yt-player.html served by main.js at http://localhost:<port>).
const ytFrame = document.getElementById('ytFrame');
const YT_ENTRY = /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})(?:&t=(\d+))?$/;
let ytBase = null;
let ytOn = false;
let ytLoop = false;
let ytPending = null;
if (window.electronAPI.ytBase) {
    Promise.resolve(window.electronAPI.ytBase()).then(base => { ytBase = base || null; });
}

function ytFrameReady() {
    return Boolean(ytFrame && ytBase && ytFrame.dataset.ready === '1');
}

function showYouTube(id, start) {
    if (!ytFrame) return;
    ytOn = true;
    ytFrame.style.display = 'block';
    if (!ytBase) {
        window.electronAPI.ytState({ yt: 'state', t: 0, d: 0, state: -1, error: 'server' });
        return;
    }
    const msg = { cmd: 'load', id, start, loop: ytLoop, volume: 1 };
    if (ytFrameReady()) {
        ytFrame.contentWindow.postMessage(msg, ytBase);
    } else {
        ytPending = msg;
        if (!ytFrame.src || !ytFrame.src.startsWith(ytBase)) ytFrame.src = `${ytBase}/yt-player.html`;
    }
}

function hideYouTube() {
    if (!ytFrame || !ytOn) return;
    ytOn = false;
    ytPending = null;
    ytFrame.style.display = 'none';
    if (ytFrameReady()) ytFrame.contentWindow.postMessage({ cmd: 'stop' }, ytBase);
}

if (ytFrame) {
    ytFrame.addEventListener('load', () => {
        if (!ytBase || !ytFrame.src.startsWith(ytBase)) return;
        ytFrame.dataset.ready = '1';
        if (ytPending) {
            ytFrame.contentWindow.postMessage(ytPending, ytBase);
            ytPending = null;
        }
    });
}
if (window.addEventListener) {
    window.addEventListener('message', (e) => {
        if (!ytOn || !ytBase || e.origin !== ytBase || !e.data || e.data.yt !== 'state') return;
        window.electronAPI.ytState(e.data);
    });
}
window.electronAPI.onYtCommand((cmd) => {
    if (ytOn && cmd && typeof cmd.cmd === 'string' && ytFrameReady()) ytFrame.contentWindow.postMessage(cmd, ytBase);
});

window.electronAPI.onSetFadeTime((seconds) => {
    currentFadeTimeMs = seconds * 1000;
    applyFadeDurations();
});

window.electronAPI.onArmMedia((filePath) => {
    armedFilePath = filePath;

    // If nothing is playing on projector right now, we can show Standby.
    // If something IS playing, we do nothing visibly so we don't interrupt it.
    if (!isLivePlaying) {
        holdScreen.style.zIndex = '10';
        holdScreen.style.opacity = '1';
    }
});

window.electronAPI.onPlayNow((keepAudio) => {
    if (!armedFilePath) return;
    const filePath = armedFilePath;
    const version = ++playbackVersion;

    const executePlay = () => {
        if (version !== playbackVersion) return;
        isLivePlaying = true;

        const yt = YT_ENTRY.exec(filePath);
        if (yt) {
            currentIsImage = false;
            videoPlayer.pause();
            videoPlayer.src = '';
            videoPlayer.style.display = 'none';
            imagePlayer.style.display = 'none';
            showYouTube(yt[1], Number(yt[2] || 0));
            holdScreen.style.opacity = '0';
            setTimeout(() => {
                if (version !== playbackVersion) return;
                holdScreen.style.zIndex = '-1';
            }, currentFadeTimeMs);
            if (blackFade) {
                setTimeout(() => {
                    if (version !== playbackVersion) return;
                    blackFade.style.opacity = '0';
                }, 50);
            }
            return;
        }
        hideYouTube();

        // Determine type of the queued file
        const ext = filePath.split('.').pop().toLowerCase();
        currentIsImage = ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext);

        // Stop and hide current media
        if (!currentIsImage || !keepAudio) {
            videoPlayer.pause();
        }
        videoPlayer.style.display = 'none';
        imagePlayer.style.display = 'none';

        // Set and play new media
        if (currentIsImage) {
            imagePlayer.src = `file://${filePath}`;
            imagePlayer.style.display = 'block';
            imagePlayer.style.zIndex = '5';

            // Ensure old video src is cleared if we shouldn't keep audio
            if (!keepAudio) {
                videoPlayer.src = '';
            }
        } else {
            videoPlayer.src = `file://${filePath}`;
            videoPlayer.style.display = 'block';
            videoPlayer.style.zIndex = '5';
            videoPlayer.load();
            videoPlayer.play().catch(e => console.log(e));
        }

        // Hide hold screen smoothly
        holdScreen.style.opacity = '0';
        setTimeout(() => {
            if (version !== playbackVersion) return;
            holdScreen.style.zIndex = '-1';
        }, currentFadeTimeMs); // fade out effect

        if (blackFade) {
            setTimeout(() => {
                if (version !== playbackVersion) return;
                blackFade.style.opacity = '0';
            }, 50); // fade black screen out smoothly
        }
    };

    // Nothing on screen yet (Standby): the hold screen simply fades away (instantly for 'cut').
    const holdIsVisible = holdScreen.style.opacity === '1' || holdScreen.style.zIndex === '10';
    resetTransition();
    if (!isLivePlaying || holdIsVisible || transition === 'cut') {
        executePlay();
        return;
    }
    if (transition !== 'fade-black' && mediaLayer && takeSnapshot()) {
        executePlay();
        animateTransition(transition, version);
        return;
    }
    // Fade through black first (also the fallback when the outgoing picture can't be captured)
    if (blackFade) {
        blackFade.style.opacity = '1';
        setTimeout(executePlay, currentFadeTimeMs); // Wait for blackFade to appear
    } else {
        executePlay();
    }
});

window.electronAPI.onShowHold(() => {
    playbackVersion++;
    resetTransition();
    if (blackFade) blackFade.style.opacity = '0';
    isLivePlaying = false;
    armedFilePath = null; // Clear armed queue if cut

    videoPlayer.pause();
    videoPlayer.style.display = 'none';
    videoPlayer.style.zIndex = '-1';
    imagePlayer.style.display = 'none';
    imagePlayer.style.zIndex = '-1';
    hideYouTube();
    holdScreen.style.zIndex = '10';
    holdScreen.style.opacity = '1';
});

window.electronAPI.onSetLoop((isLoop) => {
    videoPlayer.loop = isLoop;
    ytLoop = isLoop;
    if (ytOn && ytFrameReady()) ytFrame.contentWindow.postMessage({ cmd: 'loop', on: isLoop }, ytBase);
});

window.electronAPI.onMediaPlay(() => {
    if (isLivePlaying) videoPlayer.play().catch(e => console.log(e));
});

window.electronAPI.onMediaPause(() => {
    if (isLivePlaying) videoPlayer.pause();
});

window.electronAPI.onMediaSeek((time) => {
    if (isLivePlaying) videoPlayer.currentTime = time;
});

window.electronAPI.onMediaVolume((vol) => {
    videoPlayer.volume = vol;
});
