import { ref } from "vue";
import type { SongSettings } from "../../shared/song-settings.ts";
import { baseURL } from "./app.ts";
import { router } from "./router.ts";

/** True while Guitarstack can't be reached: no internet, or the server is down. */
export const offline = ref(false);

/** Calls the server and returns its answer. Without a login it opens the login page. */
export async function api<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST", patience?: number): Promise<T> {
    let res: Response;
    try {
        res = await fetch(baseURL + "/api" + path, {
            method,
            credentials: "include",
            headers: body === undefined ? {} : { "Content-Type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
            redirect: "manual",
            signal: patience ? AbortSignal.timeout(patience) : undefined,
        });
    } catch {
        offline.value = true;
        throw new Error(unreachable);
    }
    // Guitarstack never redirects these. A login page in front of it does, once that login has run out.
    if (res.type === "opaqueredirect") {
        offline.value = false;
        throw new Error("Your login has run out. Reload the page to log in again.");
    }
    const data = await res.json().catch(() => null);
    // Guitarstack always answers with JSON. A proxy whose server is down does not, nor does the login page of a public Wi-Fi.
    offline.value = !data && (res.ok || res.status >= 500);
    if (offline.value) {
        throw new Error(unreachable);
    }
    if (res.ok && data?.ok) {
        return data;
    }
    const here = router.currentRoute.value;
    // Several requests can fail at once: the first one opens the login page
    if (data?.msg === "Not logged in" && here.path !== "/login") {
        await router.push({ path: "/login", query: { next: here.fullPath.split("#")[0] } });
    }
    throw new Error(data?.msg ?? `The server answered with error ${res.status}.`);
}

const unreachable = "Guitarstack can't be reached. Check your connection and try again.";

/** The addresses of the programs next to Guitarstack. */
export const neighbours = () => api<{ freetar: string | null; tuningVisualizer: string | null }>("/find/options");

/** A song in the list: chords, a tab, or both. */
export interface Entry {
    title: string;
    artist: string;
    key?: string;
    /** The fret that the song itself has the capo on. */
    capo?: number;
    songId?: string;
    tabId?: string;
    fav: boolean;
    openedAt?: string;
    settings?: SongSettings;
}

export const songURL = (id: string) => `/songs/${encodeURIComponent(id)}`;
export const message = (e: unknown) => e instanceof Error ? e.message : String(e);
