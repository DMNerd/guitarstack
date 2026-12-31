import { type Ref, watch } from "vue";

// Keeps an open Tuning Visualizer up to date. Its docs/link-parameters.md describes the messages: it reports
// to the page that opened it and then takes links from there. Nothing goes through a server.

/**
 * All links open in the same tab. They must not have rel="noopener", because then the tab can't report back.
 * Its address is chosen by whoever runs Guitarstack.
 */
export const FRETBOARD_TAB = "tuning-visualizer";

let tab: Window | undefined;
/** The link of the song or track that is open, without a picked chord. */
let current = "";

export function sendToFretboard(link: string) {
    if (tab && !tab.closed && link) {
        const { origin, search } = new URL(link);
        tab.postMessage({ type: "tuning-visualizer:link", query: search.slice(1) }, origin);
    }
}

addEventListener("message", ({ data, origin, source }) => {
    if (current && data?.type === "tuning-visualizer:ready" && origin === new URL(current).origin) {
        tab = source as Window;
        sendToFretboard(current);
    }
});

/** The fretboard shows this link and each change of it. Without a link it keeps what it has. */
export function followOnFretboard(link: Ref<string> | (() => string)) {
    watch(link, (now) => {
        if (now) {
            current = now;
            sendToFretboard(now);
        }
    }, { immediate: true });
}
