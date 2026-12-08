// YouTube links in the media library. Any common link form is turned into one
// canonical entry "https://www.youtube.com/watch?v=<id>[&t=<seconds>]" so the
// library, the control panel and the display window all speak the same format.
const ID = /^[\w-]{11}$/;
const HOSTS = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)$/i;
export const CANONICAL = /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})(?:&t=(\d+))?$/;
const TITLE_KEY = 'projector.ytTitles.v1';

// "90", "90s", "1m30s", "1h2m3s" -> seconds
function seconds(value) {
    if (!value) return 0;
    if (/^\d+$/.test(value)) return Number(value);
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(value);
    return m ? (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0) : 0;
}

// Link (or canonical entry) -> { id, start } or null.
export function parseYouTube(input) {
    const text = String(input || '').trim();
    if (!text) return null;
    let url;
    try {
        url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    } catch {
        return null;
    }
    const host = url.hostname.toLowerCase();
    let id = null;
    if (host === 'youtu.be') {
        id = url.pathname.split('/')[1];
    } else if (HOSTS.test(host)) {
        const parts = url.pathname.split('/').filter(Boolean);
        if (parts[0] === 'watch') id = url.searchParams.get('v');
        else if (['embed', 'shorts', 'live', 'v', 'e'].includes(parts[0])) id = parts[1];
    }
    if (!id || !ID.test(id)) return null;
    const start = seconds(url.searchParams.get('t') || url.searchParams.get('start'));
    return { id, start };
}

export function canonicalYouTube(input) {
    const yt = parseYouTube(input);
    if (!yt) return null;
    return `https://www.youtube.com/watch?v=${yt.id}${yt.start > 0 ? `&t=${yt.start}` : ''}`;
}

export const isYouTube = entry => CANONICAL.test(String(entry || ''));
export const youTubeThumbnail = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

// Video titles are looked up once (needs internet) and remembered for the library list.
export function youTubeTitle(entry) {
    try {
        return (JSON.parse(localStorage.getItem(TITLE_KEY)) || {})[entry] || null;
    } catch {
        return null;
    }
}

export function rememberYouTubeTitle(entry, title) {
    if (!title) return;
    try {
        const titles = JSON.parse(localStorage.getItem(TITLE_KEY)) || {};
        titles[entry] = String(title).slice(0, 200);
        localStorage.setItem(TITLE_KEY, JSON.stringify(titles));
    } catch {
        // the list still shows "YouTube · <id>"
    }
}

export function youTubeLabel(entry) {
    const m = CANONICAL.exec(String(entry || ''));
    if (!m) return null;
    const time = m[2] ? ` (เริ่ม ${Math.floor(m[2] / 60)}:${String(m[2] % 60).padStart(2, '0')})` : '';
    return `${youTubeTitle(entry) || `YouTube · ${m[1]}`}${time}`;
}
