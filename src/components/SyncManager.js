export class SyncManager {
    constructor(livePlayerId) {
        this.livePlayer = document.getElementById(livePlayerId);
        this.isSyncingSeek = false;
        this.throttleSeekTimer = null;
        this.isLocalSyncing = false;

        this.setupListeners(this.livePlayer);
    }

    syncSeeking(time) {
        if (!this.throttleSeekTimer) {
            this.throttleSeekTimer = setTimeout(() => {
                window.electronAPI.mediaSeek(time);
                this.throttleSeekTimer = null;
            }, 150);
        }
    }

    setupListeners(sourceElement) {
        sourceElement.addEventListener('play', () => {
            window.electronAPI.mediaPlay();
        });

        sourceElement.addEventListener('pause', () => {
            window.electronAPI.mediaPause();
        });

        sourceElement.addEventListener('volumechange', () => {
            window.electronAPI.mediaVolume(sourceElement.volume);
        });

        sourceElement.addEventListener('seeking', () => {
            this.syncSeeking(sourceElement.currentTime);
        });

        sourceElement.addEventListener('seeked', () => {
            if (!this.isSyncingSeek) {
                this.isSyncingSeek = true;
                window.electronAPI.mediaSeek(sourceElement.currentTime);
                setTimeout(() => { this.isSyncingSeek = false; }, 100);
            }
        });
    }

    setLoop(isLoop) {
        this.livePlayer.loop = isLoop;
        document.getElementById('holdPlayer').loop = isLoop;
        window.electronAPI.setLoop(isLoop);
    }
}
