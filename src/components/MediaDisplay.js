import { CANONICAL, youTubeThumbnail } from './YouTube.js';

export class MediaDisplay {
    static setMedia(filePath, videoID, imageID, emptyID, keepAudio = false) {
        const videoElem = document.getElementById(videoID);
        const imageElem = document.getElementById(imageID);
        const emptyElem = document.getElementById(emptyID);

        if (!filePath) {
            if (!keepAudio) {
                videoElem.style.display = 'none';
                videoElem.pause();
            }
            imageElem.style.display = 'none';
            emptyElem.style.display = 'flex';
            return false;
        }

        emptyElem.style.display = 'none';
        const yt = CANONICAL.exec(filePath);
        if (yt) {
            // YouTube: the preview is the video thumbnail (it plays only on the projector)
            if (!keepAudio) {
                videoElem.style.display = 'none';
                videoElem.pause();
            }
            imageElem.style.display = 'block';
            // no thumbnail (unknown video / offline): show the empty preview instead of a broken image
            imageElem.onerror = () => {
                imageElem.style.display = 'none';
                emptyElem.style.display = 'flex';
            };
            imageElem.src = youTubeThumbnail(yt[1]);
            return true;
        }
        imageElem.onerror = null;
        const ext = filePath.split('.').pop().toLowerCase();
        const isImage = ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext);

        if (isImage) {
            if (!keepAudio) {
                videoElem.style.display = 'none';
                videoElem.style.height = '100%';
                videoElem.style.top = '0';
                videoElem.pause();
            } else {
                // Keep the video playing in the background by making it a small audio player
                videoElem.style.display = 'block';
                videoElem.style.height = '50px';
                videoElem.style.top = 'auto';
                videoElem.style.bottom = '0';
                videoElem.style.zIndex = '10';
                videoElem.style.backgroundColor = 'rgba(0,0,0,0.7)';
            }
            imageElem.style.display = 'block';
            imageElem.src = `file://${filePath}`;
        } else {
            imageElem.style.display = 'none';
            videoElem.style.display = 'block';
            videoElem.style.height = '100%';
            videoElem.style.top = '0';
            videoElem.style.bottom = 'auto';
            videoElem.style.zIndex = '1';
            videoElem.style.backgroundColor = 'transparent';
            videoElem.src = `file://${filePath}`;
            videoElem.load();
        }
        return isImage;
    }
}
