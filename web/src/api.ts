import { baseURL } from "./app.ts";
import { router } from "./router.ts";

/** Calls the server and returns its answer. Without a login it opens the login page. */
export async function api<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
    let res: Response;
    try {
        res = await fetch(baseURL + "/api" + path, {
            method,
            credentials: "include",
            headers: body === undefined ? {} : { "Content-Type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    } catch {
        throw new Error("Guitarstack can't be reached. Check your connection and try again.");
    }
    const data = await res.json().catch(() => null);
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

/** The addresses of the programs next to Guitarstack. */
export const neighbours = () => api<{ freetar: string | null; tuningVisualizer: string | null }>("/find/options");

/** A song in the list: chords, a tab, or both. */
export interface Entry {
    title: string;
    artist: string;
    key?: string;
    songId?: string;
    tabId?: string;
    fav: boolean;
    openedAt?: string;
}

export const songURL = (id: string) => `/songs/${encodeURIComponent(id)}`;
export const message = (e: unknown) => e instanceof Error ? e.message : String(e);
