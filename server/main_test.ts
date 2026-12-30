import { assertEquals, assertExists } from "jsr:@std/assert@^1.0.17";
import * as fs from "@std/fs";
import * as path from "@std/path";

async function setupTest() {
    // Set up temporary directory for tests
    const tempDir = await Deno.makeTempDir();
    Deno.env.set("DATA_DIR", tempDir);
    Deno.env.set("MYTABS_PORT", "47778");
    return tempDir;
}

const tempDir = await setupTest();

// Ensure minimal frontend dist/index.html exists so main() won't exit
const distDir = path.join("./", "dist");
await fs.ensureDir(distDir);
const indexPath = path.join(distDir, "index.html");
await Deno.writeTextFile(indexPath, "<html><head></head><body>test</body></html>");

// Now import functions after env setup
const { createTab, addAudio, getConfigJSON, updateConfigJSON } = await import("./tab.ts");
const { main, closeServer } = await import("./main.ts");

// Start the server
await main();
// Wait a moment for server to be ready
await new Promise((res) => setTimeout(res, 5000));

const baseURL = `http://127.0.0.1:47778`;

/**
 * Ensure a user exists and sign in, returning the session cookie header pair
 * (e.g. `{ Cookie: "..." }`) for use in authed requests. Sign-up is disabled
 * after the first user is created, so sign in first and only register when the
 * user does not exist yet.
 */
async function registerAndSignIn(email: string): Promise<Record<string, string>> {
    const credentials = {
        email,
        password: "password123",
    };

    let signInRes = await fetch(`${baseURL}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
    });

    if (signInRes.status !== 200) {
        const signupRes = await fetch(`${baseURL}/api/auth/sign-up/email`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                email,
                name: email.split("@")[0],
                password: "password123",
            }),
        });
        assertEquals(signupRes.ok, true, "signup failed: " + await signupRes.text());

        signInRes = await fetch(`${baseURL}/api/auth/sign-in/email`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(credentials),
        });
    }
    assertEquals(signInRes.status, 200, "sign-in failed");

    const setCookie = signInRes.headers.get("set-cookie");
    assertExists(setCookie, "No set-cookie header from sign-in");
    const cookiePair = setCookie!.split(";", 1)[0];
    return { Cookie: cookiePair };
}

Deno.test({
    name: "private tab endpoints require authentication (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        // Create a private tab using internal API
        const tabData = new Uint8Array([200, 201, 202]);
        const id = await createTab(tabData, "gp", "Private Test", "Private Artist", "private.gp");

        const config = await getConfigJSON(id);
        assertExists(config);
        assertEquals(config!.tab.public, false);

        // 1) GET /api/tab/:id should require auth -> returns 400 with msg "Not logged in"
        const res1 = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}`, { method: "GET" });
        const j1 = await res1.json();
        assertEquals(res1.status, 400);
        assertEquals(j1.ok, false);

        // 2) GET /api/tab/:id/audio/:filename should require auth for private tab
        // Add an audio file to the tab directory directly
        const { getTab } = await import("./tab.ts");
        const tab = await getTab(id);
        await addAudio(tab, new Uint8Array([1, 2, 3]), "a.mp3");

        const res2 = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}/audio/${encodeURIComponent("a.mp3")}`, { method: "GET" });
        const j2text = await res2.text();
        // Should be JSON error body
        let j2: unknown = {};
        try {
            j2 = JSON.parse(j2text);
        } catch {
            j2 = null;
        }
        assertEquals(res2.status, 400);

        // 3) GET /api/tab/:id/file should require auth for private tab
        const res3 = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}/file`, { method: "GET" });
        const j3 = await res3.json();
        assertEquals(res3.status, 400);
    },
});

Deno.test({
    name: "public tab endpoints accessible (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        // Create a tab and make it public
        const tabData = new Uint8Array([220, 221, 222]);
        const id = await createTab(tabData, "gp", "Public Test", "Public Artist", "public.gp");

        // Make public via updateConfigJSON
        await updateConfigJSON(id, async (config) => {
            config.tab.public = true;
        });

        const config = await getConfigJSON(id);
        assertExists(config);
        assertEquals(config!.tab.public, true);

        // GET tab info should be accessible without auth
        const res1 = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}`, { method: "GET" });
        const j1 = await res1.json();
        assertEquals(res1.status, 200, JSON.stringify(j1));
        assertEquals(j1.ok, true);

        // Add audio and request it without auth
        const { getTab } = await import("./tab.ts");
        const tab = await getTab(id);
        await addAudio(tab, new Uint8Array([9, 9, 9]), "pa.mp3");

        const res2 = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}/audio/${encodeURIComponent("pa.mp3")}`, { method: "GET" });
        assertEquals(res2.status, 200);
        await res2.body?.cancel();

        // Obtain temp token for file access (public tab allows this without auth)
        const resToken = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}/temp-token`, { method: "GET" });
        const tokenJson = await resToken.json();
        assertEquals(resToken.status, 200);
        assertEquals(!!tokenJson.token, true);
        const token = tokenJson.token;

        // Use temp token to fetch tab file
        const resFile = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}/file?tempToken=${encodeURIComponent(token)}`, { method: "GET" });
        assertEquals(resFile.status, 200);
        // close it
        await resFile.body?.cancel();
    },
});

Deno.test({
    name: "opening a tab records last access and it appears in the tab list (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        // The /api/tabs list requires login
        const authed = await registerAndSignIn("test+ci@example.com");

        // Create a tab, make it public so it can also be opened without auth
        const tabData = new Uint8Array([230, 231, 232]);
        const id = await createTab(tabData, "gp", "Recent Test", "Recent Artist", "recent.gp");
        await updateConfigJSON(id, async (config) => {
            config.tab.public = true;
        });

        // No last access yet (kv.list leaves missing keys undefined)
        let tabs = await (await fetch(`${baseURL}/api/tabs`, { headers: authed })).json();
        let tab = tabs.tabs.find((t: { id: string }) => t.id === id);
        assertExists(tab);
        assertEquals(tab.lastAccessAt, undefined);

        // Open the tab
        const res1 = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}`, { method: "GET" });
        assertEquals(res1.status, 200);

        // lastAccessAt is now present on the tab in the list
        tabs = await (await fetch(`${baseURL}/api/tabs`, { headers: authed })).json();
        tab = tabs.tabs.find((t: { id: string }) => t.id === id);
        assertExists(tab);
        assertExists(tab.lastAccessAt);
        assertEquals(typeof tab.lastAccessAt, "string");
        assertEquals(Number.isNaN(new Date(tab.lastAccessAt).getTime()), false, "lastAccessAt is a valid date");
    },
});

Deno.test({
    name: "one list holds chords and tabs, with favourites and what was opened (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        const headers = { ...await registerAndSignIn("test+ci@example.com"), "Content-Type": "application/json" };
        const post = async (url: string, body: unknown) => await (await fetch(baseURL + url, { method: "POST", headers, body: JSON.stringify(body) })).json();
        const list = async () => (await (await fetch(`${baseURL}/api/library`, { headers })).json()).songs.filter((s: { artist: string }) => s.artist === "Library");

        const tabId = await createTab(new Uint8Array([1, 2, 3]), "gp", "Both", "Library", "both.gp");
        const { id: songId } = await post("/api/songs", { content: "{title: Both}\n{artist: Library}\n\n[Am]la" });
        assertEquals(await list(), [{ title: "Both", artist: "Library", key: "Am", capo: 0, songId, tabId, fav: false }]);

        await post("/api/library/fav", { songId, tabId, fav: true });
        await (await fetch(`${baseURL}/api/song/${encodeURIComponent(songId)}`, { headers })).body?.cancel();
        const [both] = await list();
        assertEquals([both.fav, typeof both.openedAt], [true, "string"]);

        // The tab stays, and so does its star
        await (await fetch(`${baseURL}/api/song/${encodeURIComponent(songId)}`, { method: "DELETE", headers })).body?.cancel();
        assertEquals(await list(), [{ title: "Both", artist: "Library", tabId, fav: true }]);
        assertEquals((await fetch(`${baseURL}/api/library`)).status, 400);
    },
});

Deno.test({
    name: "what is picked for a song is the same on every device (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        const headers = { ...await registerAndSignIn("test+ci@example.com"), "Content-Type": "application/json" };
        const post = async (url: string, body: unknown) => await (await fetch(baseURL + url, { method: "POST", headers, body: JSON.stringify(body) })).json();
        const get = async (url: string) => await (await fetch(baseURL + url, { headers })).json();
        const add = async () => (await post("/api/songs", { content: "{title: Picked}\n{artist: Settings}\n\n[Am]la" })).id;
        const id = await add(), address = `/api/song/${encodeURIComponent(id)}`;
        assertEquals((await get(address)).settings, undefined);

        const key = { value: 2, at: 20 }, speed = { value: 7, at: 10 }, shapes = { Am: { value: "x 0 2 2 1 0", at: 10 } };
        // At the same moment, from two devices
        await Promise.all([post(`${address}/settings`, { key }), post(`${address}/settings`, { speed, shapes })]);
        assertEquals((await get(address)).settings, { key, speed, shapes });
        // An older choice that arrives late changes nothing
        assertEquals((await post(`${address}/settings`, { key: { value: 5, at: 15 } })).settings, { key, speed, shapes });
        const inList = async (url: string) => (await get(url)).songs.find((s: { songId: string }) => s.songId === id).settings;
        assertEquals([await inList("/api/library"), await inList("/api/library/copy")], [{ key, speed, shapes }, { key, speed, shapes }]);

        assertEquals((await fetch(`${baseURL}${address}/settings`, { method: "POST", body: "{}" })).status, 400);
        assertEquals((await post("/api/song/Missing/settings", { key })).msg, "Song not found");
        // A new song of the same name starts afresh
        await (await fetch(baseURL + address, { method: "DELETE", headers })).body?.cancel();
        assertEquals(await add(), id);
        assertEquals((await get(address)).settings, undefined);
        await (await fetch(baseURL + address, { method: "DELETE", headers })).body?.cancel();
    },
});

Deno.test({
    name: "set lists keep songs in order (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        const headers = { ...await registerAndSignIn("test+ci@example.com"), "Content-Type": "application/json" };
        const post = async (url: string, body: unknown) => await (await fetch(baseURL + url, { method: "POST", headers, body: JSON.stringify(body) })).json();
        const remove = async (url: string) => await (await fetch(baseURL + url, { method: "DELETE", headers })).body?.cancel();
        const all = async (url = "/api/library") => (await (await fetch(baseURL + url, { headers })).json()).setLists;
        const add = async (title: string) => ({ songId: (await post("/api/songs", { content: `{title: ${title}}\n{artist: Set}\n\n[Am]la` })).id as string });
        const one = await add("One"), two = await add("Two"), tab = { tabId: await createTab(new Uint8Array([1, 2, 3]), "gp", "Three", "Set", "three.gp") };

        const { id, version } = await post("/api/set-lists", { name: " Friday ", songs: [one] });
        assertEquals(await all(), [{ id, name: "Friday", version: 1, songs: [one] }]);
        const address = `/api/set-lists/${id}`;
        // Two songs at the same moment, and one that is there already
        await Promise.all([post(`${address}/song`, { song: two, inside: true }), post(`${address}/song`, { song: tab, inside: true }), post(`${address}/song`, { song: one, inside: true })]);
        assertEquals((await all("/api/library/copy"))[0].songs.length, 3);

        // An order from before those changes would lose them
        assertEquals((await post(address, { name: "Friday", songs: [two], version })).msg, "This set list was changed on another device. Your last change wasn't saved.");
        const [now] = await all();
        const answer = await post(address, { name: "Saturday", songs: [tab, two, one], version: now.version });
        assertEquals(await all(), [{ id, name: "Saturday", version: answer.version, songs: [tab, two, one] }]);

        await remove(`/api/song/${encodeURIComponent(two.songId)}`);
        assertEquals((await all())[0].songs, [tab, one]);
        await post(`${address}/song`, { song: tab, inside: false });
        assertEquals((await all())[0].songs, [one]);

        assertEquals((await post("/api/set-lists", { name: "" })).msg, "The set list needs a name.");
        assertEquals((await fetch(baseURL + address, { method: "POST", body: "{}" })).status, 400);
        await remove(address);
        assertEquals(await all(), []);
        assertEquals((await post(`${address}/song`, { song: one, inside: true })).msg, "This set list was deleted.");
        await remove(`/api/song/${encodeURIComponent(one.songId)}`);
    },
});

Deno.test({
    name: "a device can keep a copy of the songs (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        const headers = { ...await registerAndSignIn("test+ci@example.com"), "Content-Type": "application/json" };
        const post = async (url: string, body: unknown) => await (await fetch(baseURL + url, { method: "POST", headers, body: JSON.stringify(body) })).json();
        const copy = async (have = "") => await (await fetch(`${baseURL}/api/library/copy?have=${have}`, { headers })).json();

        const { id } = await post("/api/songs", { content: "{title: Kept}\n{artist: Copy}\n\n[Am]la" });
        const first = await copy();
        assertEquals(first.sheets[id].content.includes("[Am]la"), true);
        const entry = first.songs.find((s: { songId: string }) => s.songId === id);
        assertEquals([entry.title, entry.openedAt], ["Kept", undefined]);

        // Nothing new: only the list comes, and keeping a copy does not count as opening the songs
        const same = await copy(first.stamp);
        assertEquals([same.stamp, same.sheets, same.songs.length], [first.stamp, undefined, first.songs.length]);
        assertEquals(same.songs.find((s: { songId: string }) => s.songId === id).openedAt, undefined);

        await post(`/api/song/${encodeURIComponent(id)}`, { content: "{title: Kept}\n{artist: Copy}\n\n[C]da" });
        assertEquals((await copy(first.stamp)).sheets[id].content.includes("[C]da"), true);

        // A video counts as a change too
        const { stamp } = await copy();
        await post(`/api/song/${encodeURIComponent(id)}/youtube`, { url: "https://youtu.be/VuKSlOT__9s" });
        assertEquals((await copy(stamp)).sheets[id].youtube, "VuKSlOT__9s");

        await (await fetch(`${baseURL}/api/song/${encodeURIComponent(id)}`, { method: "DELETE", headers })).body?.cancel();
        assertEquals((await copy(first.stamp)).sheets[id], undefined);
        assertEquals((await fetch(`${baseURL}/api/library/copy`)).status, 400);
    },
});

Deno.test({
    name: "the address of Tuning Visualizer is given when it is a web address (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        const headers = await registerAndSignIn("test+ci@example.com");
        const given = async () => (await (await fetch(`${baseURL}/api/find/options`, { headers })).json()).tuningVisualizer;

        Deno.env.delete("TUNING_VISUALIZER_URL");
        assertEquals(await given(), null);
        for (
            const [value, address] of [
                ["", null],
                ["fretboard.example.com", null],
                ["javascript:alert(1)", null],
                ["ftp://fretboard.example.com", null],
                ["https://fretboard.example.com/", "https://fretboard.example.com"],
                ["http://localhost:4173/board/?v=1#x", "http://localhost:4173/board"],
            ] as const
        ) {
            Deno.env.set("TUNING_VISUALIZER_URL", value);
            assertEquals(await given(), address, value);
        }
        Deno.env.delete("TUNING_VISUALIZER_URL");
        assertEquals((await fetch(`${baseURL}/api/find/options`)).status, 400);
    },
});

Deno.test({
    name: "tab list with more than 10 tabs still returns last access times (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        // The /api/tabs list requires login
        const authed = await registerAndSignIn("test+ci@example.com");

        // Create 12 tabs (one more than the kv.getMany 10-key limit)
        const ids: string[] = [];
        for (let i = 0; i < 12; i++) {
            const tabData = new Uint8Array([200 + i, 100, 50]);
            const id = await createTab(tabData, "gp", `Bulk ${i}`, "Bulk Artist", `bulk-${i}.gp`);
            ids.push(id);
            await updateConfigJSON(id, async (config) => {
                config.tab.public = true;
            });
        }

        // Open a handful of them so they get last access times
        for (const id of ids.slice(0, 5)) {
            const res = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}`, { method: "GET" });
            assertEquals(res.status, 200);
        }

        // The list endpoint must not 400 even with >10 tabs; the opened tabs
        // carry a lastAccessAt.
        const tabs = await (await fetch(`${baseURL}/api/tabs`, { headers: authed })).json();
        assertEquals(Array.isArray(tabs.tabs), true);
        assertEquals(tabs.tabs.length >= 12, true, `expected >= 12 tabs, got ${tabs.tabs.length}`);

        const opened = tabs.tabs.filter((t: { lastAccessAt: unknown }) => t.lastAccessAt);
        assertEquals(opened.length >= 5, true, `expected >= 5 tabs with lastAccessAt, got ${opened.length}`);
    },
});

Deno.test({
    name: "logged-in user can access private resources (HTTP)",
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
        const authed = await registerAndSignIn("test+ci@example.com");

        // Create a private tab
        const tabData = new Uint8Array([240, 241, 242]);
        const id = await createTab(tabData, "gp", "Private For Auth", "Auth Artist", "auth.gp");

        const config = await getConfigJSON(id);
        assertExists(config);
        assertEquals(config!.tab.public, false);

        // Access protected /api/tab/:id with cookie
        const resTab = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}`, {
            method: "GET",
            headers: authed,
        });
        assertEquals(resTab.status, 200);
        const tabJson = await resTab.json();
        assertEquals(tabJson.ok, true);

        // Add audio and request it with cookie
        const { getTab } = await import("./tab.ts");
        const tab = await getTab(id);
        await addAudio(tab, new Uint8Array([5, 5, 5]), "auth.mp3");

        const resAudio = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}/audio/${encodeURIComponent("auth.mp3")}`, {
            method: "GET",
            headers: authed,
        });
        assertEquals(resAudio.status, 200);
        await resAudio.body?.cancel();

        await addAudio(tab, new Uint8Array([0x00, 0x66, 0x74, 0x79, 0x70]), "auth.m4a");
        const resM4a = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}/audio/${encodeURIComponent("auth.m4a")}`, {
            method: "GET",
            headers: authed,
        });
        assertEquals(resM4a.status, 200);
        assertEquals(resM4a.headers.get("content-type"), "audio/mp4");
        await resM4a.body?.cancel();

        // Fetch the tab file with cookie
        const resFile = await fetch(`${baseURL}/api/tab/${encodeURIComponent(id)}/file`, {
            method: "GET",
            headers: authed,
        });
        assertEquals(resFile.status, 200);
        await resFile.body?.cancel();
    },
});

Deno.test.afterAll(async () => {
    closeServer();

    try {
        await Deno.remove(indexPath);
        await Deno.remove(distDir);
    } catch {
        // ignore
    }

    await fs.emptyDir(tempDir);
    await Deno.remove(tempDir);
});
