const HOSTS = /^(?:(?:www|m|music)\.)?(?:youtube\.com|youtube-nocookie\.com)$/;

/** The video a YouTube link points to, or "" when it is no such link. Takes every form YouTube hands out. */
export function youtubeID(link: string): string {
    let url: URL;
    try {
        url = new URL(/^https?:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`);
    } catch {
        return "";
    }
    const [, first, second] = url.pathname.split("/");
    let id: string | null | undefined;
    if (/^(?:www\.)?youtu\.be$/.test(url.hostname)) {
        id = first;
    } else if (HOSTS.test(url.hostname)) {
        id = /^(?:shorts|live|embed|v)$/.test(first) ? second : first === "watch" ? url.searchParams.get("v") : "";
    }
    return /^[\w-]{11}$/.test(id ?? "") ? id! : "";
}

export const youtubeSearch = (song: { title: string; artist: string }) => "https://www.youtube.com/results?" + new URLSearchParams({ search_query: `${song.artist} ${song.title}`.trim() });
export const youtubeURL = (id: string) => `https://www.youtube.com/watch?v=${id}`;
