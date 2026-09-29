export class Slideshow {
    constructor(onShow, onStateChange) {
        this.onShow = onShow;
        this.onStateChange = onStateChange;
        this.timer = null;
        this.running = false;
    }

    start(files, seconds, loop, fadeSeconds = 0) {
        this.stop();
        this.files = files.filter(path => /\.(png|jpe?g|gif|webp)$/i.test(path));
        if (!this.files.length || !Number.isFinite(seconds) || seconds < 1 || seconds > 3600) return false;
        if (!Number.isFinite(fadeSeconds) || fadeSeconds < 0 || fadeSeconds > 3600) return false;
        this.delay = (seconds + fadeSeconds * 2) * 1000 + 100;
        this.loop = loop;
        this.index = 0;
        this.running = true;
        this.showNext();
        return true;
    }

    showNext() {
        this.onShow(this.files[this.index]);
        this.onStateChange(true, this.index + 1, this.files.length);
        this.timer = setTimeout(() => {
            this.index++;
            if (this.index === this.files.length) {
                if (!this.loop) {
                    this.stop();
                    return;
                }
                this.index = 0;
            }
            this.showNext();
        }, this.delay);
    }

    stop() {
        clearTimeout(this.timer);
        this.timer = null;
        this.running = false;
        this.onStateChange(false);
    }
}
