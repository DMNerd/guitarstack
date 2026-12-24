// deno-lint-ignore no-explicit-any
type YouTube = any;

let loading: Promise<YouTube> | undefined;

/** YouTube's own script that controls its player. Loaded once, when the first video is shown. */
export function loadYouTube(): Promise<YouTube> {
    return loading ??= new Promise((resolve, reject) => {
        const page = window as YouTube;
        page.onYouTubeIframeAPIReady = () => resolve(page.YT);
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        tag.onerror = () => {
            loading = undefined;
            tag.remove();
            reject(new Error("YouTube can't be reached."));
        };
        document.head.append(tag);
    });
}
