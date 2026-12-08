import { isYouTube, youTubeLabel } from './YouTube.js';

const MEDIA_FILE = /\.(mp4|mkv|mov|webm|mp3|wav|png|jpe?g|gif|webp)$/i;

export class Playlist {
    constructor(containerId, onSelectFile, onClearHold, options = {}) {
        this.container = document.getElementById(containerId);
        this.options = options;
        this.dragType = `application/x-${containerId.toLowerCase()}-index`;
        this.queue = [];
        this.onSelectFile = onSelectFile;
        this.onClearHold = onClearHold;
        this.activeFile = null;
        if (options.storageKey) {
            try {
                const saved = JSON.parse(localStorage.getItem(options.storageKey));
                if (Array.isArray(saved)) this.queue = saved.filter(file => typeof file === 'string' && (MEDIA_FILE.test(file) || isYouTube(file)));
            } catch (error) {
                this.reportStorageError(error);
            }
        }
        this.render();
    }

    reportStorageError(error) {
        console.error('Unable to persist media list:', error);
        for (const id of ['libraryStatus', 'slideshowStatus']) {
            const status = document.getElementById(id);
            if (status) status.innerText = 'อ่านหรือบันทึกรายการไม่ได้ กรุณาตรวจสอบพื้นที่จัดเก็บ';
        }
    }

    save() {
        if (!this.options.storageKey) return true;
        try {
            localStorage.setItem(this.options.storageKey, JSON.stringify(this.queue));
            return true;
        } catch (error) {
            this.reportStorageError(error);
            return false;
        }
    }

    getQueue() {
        return this.queue;
    }

    addFiles(files) {
        this.queue = this.options.unique ? [...new Set([...this.queue, ...files])] : this.queue.concat(files);
        const saved = this.save();
        this.render();
        return saved;
    }

    remove(index, filePath) {
        this.queue.splice(index, 1);
        this.save();
        if (filePath === this.activeFile) {
            this.clearActive();
        } else {
            this.render();
        }
    }

    setActive(filePath) {
        this.activeFile = filePath;
        this.onSelectFile(filePath);
        this.render();
    }

    clearActive() {
        this.activeFile = null;
        this.onClearHold();
        this.render();
    }

    moveActive(delta) {
        if (this.queue.length === 0) return;
        const curIdx = this.activeFile ? this.queue.indexOf(this.activeFile) : -1;
        let nextIdx;
        if (curIdx === -1) {
            nextIdx = delta > 0 ? 0 : this.queue.length - 1;
        } else {
            nextIdx = Math.max(0, Math.min(this.queue.length - 1, curIdx + delta));
        }
        if (this.queue[nextIdx] && this.queue[nextIdx] !== this.activeFile) {
            this.setActive(this.queue[nextIdx]);
        }
    }

    removeActive() {
        if (!this.activeFile) return;
        const idx = this.queue.indexOf(this.activeFile);
        if (idx >= 0) this.remove(idx, this.activeFile);
    }

    reorder(from, to) {
        if (from === to || from < 0 || to < 0) return;
        if (from >= this.queue.length || to >= this.queue.length) return;
        const [moved] = this.queue.splice(from, 1);
        this.queue.splice(to, 0, moved);
        this.save();
        this.render();
    }

    render() {
        this.container.innerHTML = '';

        if (this.queue.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'media-empty';
            empty.innerText = this.options.emptyText || 'Queue is empty';
            this.container.appendChild(empty);
            return;
        }

        this.queue.forEach((filePath, index) => {
            const itemObj = document.createElement('div');
            itemObj.className = 'media-row transition-colors';
            if (filePath === this.activeFile) itemObj.classList.add('is-active');
            itemObj.draggable = true;

            const grip = document.createElement('span');
            grip.className = 'text-zinc-500 mr-2 select-none cursor-grab';
            grip.innerText = '⋮⋮';

            const itemName = document.createElement('div');
            itemName.className = 'text-sm flex-1 min-w-0 whitespace-nowrap overflow-hidden text-ellipsis';
            itemName.innerText = youTubeLabel(filePath) || filePath.split('\\').pop() || filePath;
            itemName.title = filePath;

            const deleteBtn = document.createElement('button');
            deleteBtn.className = 'media-remove';
            deleteBtn.innerHTML = '×';
            deleteBtn.setAttribute('aria-label', `นำออกจากรายการ: ${itemName.innerText}`);
            deleteBtn.onclick = (e) => {
                e.stopPropagation();
                this.remove(index, filePath);
            };

            itemObj.onclick = () => {
                this.setActive(filePath);
            };

            itemObj.addEventListener('dragstart', (e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(this.dragType, String(index));
                itemObj.classList.add('opacity-50');
            });
            itemObj.addEventListener('dragend', () => {
                itemObj.classList.remove('opacity-50');
            });
            itemObj.addEventListener('dragover', (e) => {
                if (e.dataTransfer.types.includes(this.dragType)) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    itemObj.classList.add('ring-2', 'ring-blue-500');
                }
            });
            itemObj.addEventListener('dragleave', () => {
                itemObj.classList.remove('ring-2', 'ring-blue-500');
            });
            itemObj.addEventListener('drop', (e) => {
                const raw = e.dataTransfer.getData(this.dragType);
                if (raw === '') return;
                e.preventDefault();
                e.stopPropagation();
                itemObj.classList.remove('ring-2', 'ring-blue-500');
                const from = parseInt(raw, 10);
                if (!isNaN(from)) this.reorder(from, index);
            });

            itemObj.appendChild(grip);
            if (isYouTube(filePath)) {
                const badge = document.createElement('span');
                badge.className = 'yt-badge';
                badge.innerText = 'YouTube';
                itemObj.appendChild(badge);
            }
            itemObj.appendChild(itemName);
            if (this.options.onAddImage && /\.(png|jpe?g|gif|webp)$/i.test(filePath)) {
                const add = document.createElement('button');
                add.className = 'btn-slate px-2 py-1 ml-2 text-xs';
                add.innerText = '+ สไลด์';
                add.setAttribute('aria-label', `เพิ่มในสไลด์โชว์: ${itemName.innerText}`);
                add.onclick = event => {
                    event.stopPropagation();
                    this.options.onAddImage(filePath);
                };
                itemObj.appendChild(add);
            }
            itemObj.appendChild(deleteBtn);
            this.container.appendChild(itemObj);
        });
    }
}
