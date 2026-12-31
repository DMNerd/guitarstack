// Keeps the app itself on the device, so that it opens without internet. The songs are kept by
// src/offline.ts. The build fills in the version and the list of files, see vite.config.ts.
const VERSION = "__VERSION__";
const FILES = __FILES__;
/** The player of the tabs. It is large, so it is only kept once a tab is. */
const PLAYER = __PLAYER__;
const TABS = "guitarstack-tabs";
const PREFIX = "guitarstack-app-", CACHE = PREFIX + VERSION;
/** On a weak signal the kept page opens after this long. Short, because the songs are waited for next. */
const PATIENCE = 2000;

self.addEventListener("install", (e) => {
    self.skipWaiting();
    e.waitUntil((async () => add(["/", ...FILES, ...await caches.has(TABS) ? PLAYER : []]))());
});

const add = async (files) => await (await caches.open(CACHE)).addAll(files.map((f) => new Request(f, { cache: "reload" })));

// The page asks for the player before it keeps the first tab, and gives it back after the last one
self.addEventListener("message", (e) => {
    const [port] = e.ports;
    if (e.data === "keep player") {
        e.waitUntil(keepPlayer().then(() => port.postMessage({ ok: true }), () => port.postMessage({ ok: false })));
    } else if (e.data === "drop player") {
        e.waitUntil(caches.open(CACHE).then((c) => Promise.all(PLAYER.map((f) => c.delete(f)))));
    }
});

async function keepPlayer() {
    const have = await Promise.all(PLAYER.map(kept));
    await add(PLAYER.filter((_, i) => !have[i]));
}

self.addEventListener("activate", (e) => {
    e.waitUntil((async () => {
        for (const name of await caches.keys()) {
            if (name.startsWith(PREFIX) && name !== CACHE) {
                await caches.delete(name);
            }
        }
        await self.clients.claim();
    })());
});

self.addEventListener("fetch", (e) => {
    const { request } = e, url = new URL(request.url);
    // The login of single sign-on comes back to an address under /api
    if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) {
        return;
    }
    if (request.mode === "navigate") {
        e.respondWith(page(request));
    } else if (FILES.includes(url.pathname) || PLAYER.includes(url.pathname)) {
        e.respondWith(kept(url.pathname).then((file) => file ?? fetch(request)));
    }
});

const kept = async (path) => await (await caches.open(CACHE)).match(path);

/** The page from the server, or the kept one when the server is away or slow. */
async function page(request) {
    const answer = fetch(request).then((res) => res.status < 500 ? res : Promise.reject(new Error(`Error ${res.status}`)));
    const slow = new Promise((_, reject) => setTimeout(reject, PATIENCE, new Error("Too slow")));
    try {
        return await Promise.race([answer, slow]);
    } catch {
        return await kept("/") ?? await answer;
    }
}
