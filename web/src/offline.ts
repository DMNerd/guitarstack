// Keeps a copy of the songs on this device, for when Guitarstack can't be reached. The app itself
// is kept by ../service-worker.js. Browsers allow both only at https addresses and on localhost.
import type { SetList } from "../../shared/set-lists.ts";
import type { SongSettings } from "../../shared/song-settings.ts";
import { api, type Entry, message, offline } from "./api.ts";
import { isFirefox } from "./app.ts";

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
        await caches.delete(CACHE).catch(() => {});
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
