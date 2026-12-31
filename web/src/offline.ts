// Keeps a copy of the songs and of the picked tabs on this device, for when Guitarstack can't be reached. The app itself
// is kept by ../service-worker.js. Browsers allow both only at https addresses and on localhost.
import { ref } from "vue";
import type { SetList } from "../../shared/set-lists.ts";
import type { SongSettings } from "../../shared/song-settings.ts";
import { api, type Entry, message, offline } from "./api.ts";
import { baseURL, isFirefox } from "./app.ts";

export interface Song {
    content: string;
    tabId?: string;
    youtube?: string;
    /** Only from the server. The device has them already, see song-settings.ts. */
    settings?: SongSettings;
}

interface Copy {
    /** Changes with the songs, so that they are only sent again when something is new. */
    stamp: string;
    songs: Entry[];
    /** Missing in copies from before 0.14.0. */
    setLists?: SetList[];
    sheets: Record<string, Song>;
}

const CACHE = "guitarstack-songs", FILE = "/offline-songs.json";
export const canKeep = "caches" in globalThis && !window.isDemo;
/** On a weak signal the copy opens after this long. */
const PATIENCE = 4000;

async function readCopy(): Promise<Copy | undefined> {
    try {
        return canKeep ? await (await caches.match(FILE, { cacheName: CACHE }))?.json() : undefined;
    } catch {
        return undefined;
    }
}

let loggedOut = 0;

/** Brings the copy up to date. A failure only means that the older copy stays. */
async function keep(): Promise<void> {
    if (!canKeep) {
        return;
    }
    try {
        const turn = loggedOut, old = await readCopy();
        const { stamp, songs, setLists, sheets = old?.sheets } = await api<Partial<Copy>>(`/library/copy?${new URLSearchParams({ have: old?.stamp ?? "" })}`);
        if (turn === loggedOut && sheets) {
            await (await caches.open(CACHE)).put(FILE, Response.json({ stamp, songs, setLists, sheets }));
        }
        // Someone may have logged out while it was written
        if (turn !== loggedOut) {
            await caches.delete(CACHE);
            return;
        }
        // Asks the browser not to clear it when space runs low. Firefox would bother the user with a question.
        if (!old && !isFirefox()) {
            await navigator.storage?.persist?.();
        }
    } catch (e) {
        console.warn("The songs were not saved for offline use:", message(e));
    }
}

/** Removes the copy. Needed when someone logs out: without internet nobody can check a login. */
export async function forget(): Promise<void> {
    loggedOut++;
    if (canKeep) {
        // Fails only where the browser keeps nothing for this site
        await Promise.all([CACHE, TABS].map((name) => caches.delete(name).catch(() => {})));
        keptTabs.value = new Set();
        dropPlayer();
    }
}

export const keptSongs = async () => Object.keys((await readCopy())?.sheets ?? {}).length;

/** Asks the server, or the copy when the server can't be reached. */
async function ask<T>(path: string, fromCopy: (copy: Copy) => T): Promise<T> {
    const copy = await readCopy();
    if (offline.value && copy) {
        checkConnection();
        return fromCopy(copy);
    }
    try {
        return await api<T>(path, undefined, "GET", copy && PATIENCE);
    } catch (e) {
        if (offline.value && copy) {
            return fromCopy(copy);
        }
        throw e;
    }
}

export async function getLibrary(): Promise<{ songs: Entry[]; setLists: SetList[] }> {
    const { songs, setLists = [] } = await ask<Pick<Copy, "songs" | "setLists">>("/library", (copy) => copy);
    if (!offline.value) {
        keep();
        refreshTabs(songs);
    }
    return { songs, setLists };
}

export const getSong = (id: string): Promise<Song> =>
    ask(`/song/${encodeURIComponent(id)}`, ({ sheets }) => {
        if (!Object.hasOwn(sheets, id)) {
            throw new Error("This song isn't saved on this device yet. Open it when you're online.");
        }
        return sheets[id];
    });

/** All songs with their words at once, for printing. */
export async function getSheets(): Promise<{ songs: Entry[]; setLists: SetList[]; sheets: Record<string, Song> }> {
    const { songs, setLists = [], sheets } = await ask<Pick<Copy, "songs" | "setLists" | "sheets">>("/library/copy", (copy) => copy);
    return { songs, setLists, sheets };
}

// ---- Tabs

/** What the server says about a tab. */
export interface TabInfo {
    tab: { id: string; title: string; artist: string; source?: string };
    youtubeList: unknown[];
    audioList: unknown[];
    songId?: string;
    onlyWords?: boolean;
}

/** The service worker looks for this one too: with it, an update of the app brings the player along. */
const TABS = "guitarstack-tabs";
const tabFile = (id: string) => `/offline-tabs/${encodeURIComponent(id)}`;
export const canKeepTabs = canKeep && "serviceWorker" in navigator;

/** The tabs that open without internet, by their id. */
export const keptTabs = ref(new Set<string>());
const tabsRead = (async () => {
    // Opening it would create it
    if (canKeepTabs && await caches.has(TABS)) {
        const files = await (await caches.open(TABS)).keys();
        keptTabs.value = new Set(files.map(({ url }) => decodeURIComponent(new URL(url).pathname.split("/")[2])));
    }
})().catch(() => {});

async function readTab(id: string): Promise<{ info: TabInfo; file: Blob } | undefined> {
    await tabsRead;
    if (!keptTabs.value.has(id)) {
        return undefined;
    }
    const res = await caches.match(tabFile(id), { cacheName: TABS }).catch(() => undefined), info = res?.headers.get("Tab-Info");
    return res && info ? { info: JSON.parse(decodeURIComponent(info)), file: await res.blob() } : undefined;
}

const tabAddress = async (id: string) => `${baseURL}/api/tab/${id}/file?tempToken=${(await api<{ token: string }>(`/tab/${id}/temp-token`)).token}`;

/** Gets the file of a tab and keeps it. The info goes along with it, so that the two can't come apart. */
async function saveTab(id: string, info: TabInfo, turn = loggedOut): Promise<Blob> {
    const res = await fetch(await tabAddress(id), { redirect: "manual" });
    if (!res.ok) {
        throw new Error("The file of this tab didn't load. Try again.");
    }
    const file = await res.blob();
    if (turn !== loggedOut) {
        return file;
    }
    // Videos and recordings don't play without internet
    const kept = encodeURIComponent(JSON.stringify({ ...info, youtubeList: [], audioList: [] }));
    await (await caches.open(TABS)).put(tabFile(id), new Response(file, { headers: { "Tab-Info": kept } }));
    // Someone may have logged out while it was written
    if (turn !== loggedOut) {
        await caches.delete(TABS);
    } else if (!keptTabs.value.has(id)) {
        keptTabs.value = new Set([...keptTabs.value, id]);
    }
    return file;
}

/** Keeps a tab on this device, and the player with the first one. */
export async function keepTab(id: string, info: TabInfo): Promise<void> {
    const turn = loggedOut;
    const { active } = await navigator.serviceWorker.ready, { port1, port2 } = new MessageChannel();
    const hasPlayer = new Promise<boolean>((resolve) => {
        port1.onmessage = ({ data }) => resolve(data.ok);
        // An older service worker doesn't answer
        setTimeout(resolve, 60_000, false);
    });
    active!.postMessage("keep player", [port2]);
    if (!await hasPlayer) {
        throw new Error("The player didn't load completely, so the tab isn't saved. Try again on a better connection.");
    }
    await saveTab(id, info, turn);
    if (!isFirefox()) {
        await navigator.storage?.persist?.();
    }
}

export async function dropTab(id: string): Promise<void> {
    await (await caches.open(TABS)).delete(tabFile(id));
    keptTabs.value = new Set([...keptTabs.value].filter((t) => t !== id));
    if (!keptTabs.value.size) {
        await caches.delete(TABS);
        dropPlayer();
    }
}

const dropPlayer = () => navigator.serviceWorker?.controller?.postMessage("drop player");

/** A tab with the address of its file: from the server, or the copy when the server can't be reached. */
export async function getTab(id: string): Promise<{ info: TabInfo; file: string }> {
    const copy = await readTab(id);
    const fromCopy = ({ info, file }: { info: TabInfo; file: Blob }) => ({ info, file: URL.createObjectURL(file) });
    if (offline.value && copy) {
        checkConnection();
        return fromCopy(copy);
    }
    try {
        const info = await api<TabInfo>(`/tab/${id}`, undefined, "GET", copy && PATIENCE);
        return copy ? fromCopy({ info, file: await saveTab(id, info) }) : { info, file: await tabAddress(id) };
    } catch (e) {
        if (offline.value && copy) {
            return fromCopy(copy);
        }
        throw offline.value ? new Error("This tab isn't saved on this device. Open it when you're online.") : e;
    }
}

let refreshed = false;

/** Once after the app was opened: brings the kept tabs up to date and removes those that were deleted. */
async function refreshTabs(library: Entry[]): Promise<void> {
    const turn = loggedOut;
    await tabsRead;
    if (refreshed) {
        return;
    }
    refreshed = true;
    try {
        for (const id of keptTabs.value) {
            // Shared tabs could still be fetched after logging out
            if (turn !== loggedOut) {
                return;
            }
            const entry = library.find((s) => s.tabId === id), info = (await readTab(id))?.info;
            if (!entry) {
                await dropTab(id);
            } else if (info) {
                await saveTab(id, { ...info, tab: { ...info.tab, title: entry.title, artist: entry.artist }, songId: entry.songId }, turn);
            }
        }
    } catch (e) {
        console.warn("The saved tabs were not brought up to date:", message(e));
    }
}

let checking = false;

/** Any answer of the server ends the offline state, see api.ts. */
async function checkConnection(): Promise<void> {
    if (offline.value && !checking && !document.hidden) {
        checking = true;
        await api("/login-options", undefined, "GET", PATIENCE).catch(() => {});
        checking = false;
    }
}

setInterval(checkConnection, 20_000);
addEventListener("online", checkConnection);
document.addEventListener("visibilitychange", checkConnection);
