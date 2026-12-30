// Routes for finding songs and for the chord songbook. Everything here needs a login.
import { createHash } from "node:crypto";
import { Context, Hono } from "@hono/hono";
import { parseChordPro, setYoutube } from "../shared/chordpro.ts";
import { type SongParts, songParts } from "../shared/parts.ts";
import { newest, readSettings, type SongSettings } from "../shared/song-settings.ts";
import { youtubeID } from "../shared/youtube.ts";
import { checkLogin } from "./auth.ts";
import { kv } from "./db.ts";
import { getSong, search } from "./find.ts";
import { allSetLists, createSetList, deleteSetList, putInSetList, updateSetList } from "./set-lists.ts";
import { checkSong, createSong, deleteSong, getSongFile, listSongs, pairUp, sameSong, updateSong } from "./songs.ts";
import { createTab, getAllTabs, getConfigJSON, getTab, removeYoutube, updateTabFav, writeTabInfo } from "./tab.ts";
import { type TabInfo, type Youtube, YoutubeSchema } from "./zod.ts";

type Fail = (c: Context, e: unknown) => Response;

// Saves run one after another, so a double click can't save a song twice
let saving: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
    const next = saving.then(job, job);
    saving = next.catch(() => {});
    return next;
}

/** Saves the tab inside a song as a tab that plays. */
async function saveTab({ sheet, tab }: SongParts): Promise<string | undefined> {
    return tab ? await createTab(new TextEncoder().encode(tab.xml), "musicxml", sheet.title, sheet.artist, `${sheet.title}.musicxml`, sheet.source || "text") : undefined;
}

/** Saves a song and its tab. Without its tab the song would be only half of what was sent, so then neither is kept. */
async function saveNew(parts: SongParts, withSong = parts.chords): Promise<{ id?: string; tabId?: string }> {
    const id = withSong ? await createSong(parts.text) : undefined;
    try {
        return { id, tabId: await saveTab(parts) };
    } catch (e) {
        id && await deleteSong(id);
        throw e;
    }
}

/** Gives the tab that was made from the text of a song the song's new name, unless another song goes with it. */
async function renameTab(tab: TabInfo | undefined, songId: string, { title, artist }: { title: string; artist: string }): Promise<string | undefined> {
    if (!tab?.source || sameSong(tab, (await listSongs()).filter((s) => s.id !== songId))) {
        return undefined;
    }
    await writeTabInfo({ ...tab, title, artist });
    return tab.id;
}

// Chord sheets are plain files, so what the list needs to remember about them is in the database.
// Tabs keep the same facts in their own config.
async function remembered<T>(what: "song_fav" | "song_opened" | "song_settings"): Promise<Map<string, T>> {
    const all = new Map<string, T>();
    for await (const { key, value } of kv.list<T>({ prefix: [what] })) {
        all.set(String(key[1]), value);
    }
    return all;
}

async function library() {
    const [songs, tabs, favs, opened, settings] = await Promise.all([
        listSongs(),
        getAllTabs(),
        remembered<boolean>("song_fav"),
        remembered<string>("song_opened"),
        remembered<SongSettings>("song_settings"),
    ]);
    return pairUp(songs, tabs).map(({ song, tab }) => ({
        title: (song ?? tab)!.title,
        artist: (song ?? tab)!.artist,
        key: song?.key,
        capo: song?.capo,
        songId: song?.id,
        tabId: tab?.id,
        fav: Boolean((song && favs.get(song.id)) || tab?.fav),
        openedAt: [song && opened.get(song.id), tab?.lastAccessAt].filter(Boolean).sort().at(-1),
        settings: song && settings.get(song.id),
    })).sort((a, b) => a.title.localeCompare(b.title) || a.artist.localeCompare(b.artist));
}

/**
 * Everything a device keeps to show the songs without internet. The songs themselves are left out
 * when the device has them already. Unlike opening a song, this leaves "Opened last" alone.
 */
async function copyFor(have?: string) {
    const [songs, info] = await Promise.all([library(), listSongs()]);
    const setLists = await allSetLists(songs);
    const byId = new Map(info.map((s) => [s.id, s]));
    const withChords = await Promise.all(
        songs.filter((s) => s.songId).map(async ({ songId, tabId }) => {
            const song = byId.get(songId!);
            return { songId, tabId, youtube: await videoFor(song?.youtube, tabId), changedAt: song?.changedAt };
        }),
    );
    const stamp = createHash("sha256").update(JSON.stringify(withChords.map((s) => [s.songId, s.tabId, s.youtube, s.changedAt]).sort())).digest("hex");
    if (stamp === have) {
        return { songs, setLists, stamp };
    }
    const sheets: Record<string, { content: string; tabId?: string; youtube?: string }> = {};
    for (const { songId, tabId, youtube } of withChords) {
        // A song that is deleted right now is no reason to go without the others
        const file = await getSongFile(songId!).catch(() => null);
        if (file) {
            sheets[songId!] = { content: file.content, tabId, youtube };
        }
    }
    return { songs, setLists, stamp, sheets };
}

/** The video of a song: its own, or else the first one of its tab. */
async function videoFor(own?: string, tabId?: string): Promise<string | undefined> {
    return own || (tabId && (await getConfigJSON(tabId, true))?.youtube[0]?.videoID) || undefined;
}

/** The tab for a song. One that was uploaded beats one made from text. */
async function tabOf(song: { title: string; artist: string }) {
    const tabs = await getAllTabs();
    return sameSong(song, tabs.filter((t) => !t.source)) ?? sameSong(song, tabs);
}

/** The videos of a tab, with the one kept in its song. Saving the sync of that one adds it to the tab. */
export async function videosOf(tabVideos: Youtube[], songId?: string): Promise<Youtube[]> {
    const id = songId && parseChordPro((await getSongFile(songId)).content).youtube;
    return id && !tabVideos.some((v) => v.videoID === id) ? [YoutubeSchema.parse({ videoID: id }), ...tabVideos] : tabVideos;
}

/** Takes the video out of the song, if it is the one the song has. */
export async function removeSongVideo(songId: string, videoID: string): Promise<void> {
    await inTurn(async () => {
        const { content } = await getSongFile(songId);
        if (parseChordPro(content).youtube === videoID) {
            await updateSong(songId, setYoutube(content, ""));
        }
    });
}

/** An http or https address without a slash at the end. Anything else counts as not set. */
function webAddress(text = ""): string | null {
    const url = URL.parse(text.trim());
    return url && /^https?:$/.test(url.protocol) ? (url.origin + url.pathname).replace(/\/+$/, "") : null;
}

export function addLibraryRoutes(app: Hono, fail: Fail) {
    const route = (method: "get" | "post" | "delete", url: string, answer: (c: Context) => Promise<Record<string, unknown>>) =>
        app[method](url, async (c) => {
            try {
                await checkLogin(c);
                return c.json({ ok: true, ...await answer(c) });
            } catch (e) {
                return fail(c, e);
            }
        });

    route("get", "/api/find", async (c) => {
        const query = (c.req.query("q") ?? "").trim().slice(0, 200);
        if (!query) {
            throw new Error("Type a song or an artist.");
        }
        return { results: await search(c.req.query("site") ?? "", query) };
    });

    // The addresses of a Freetar that runs next to Guitarstack and of a Tuning Visualizer, if there are any
    route("get", "/api/find/options", () =>
        Promise.resolve({
            freetar: Deno.env.get("FREETAR_URL")?.replace(/\/+$/, "") || null,
            tuningVisualizer: webAddress(Deno.env.get("TUNING_VISUALIZER_URL")),
        }));

    route("get", "/api/find/song", async (c) => {
        const song = await getSong(c.req.query("site") ?? "", c.req.query("path") ?? "");
        return { song, songId: (await listSongs()).find((s) => s.source === song.source)?.id };
    });

    route("post", "/api/find/save", async (c) => {
        const { site, path } = await c.req.json();
        const song = await getSong(String(site), String(path));
        return await inTurn(async () => {
            const saved = (await listSongs()).find((s) => s.source === song.source);
            if (saved) {
                return { id: saved.id };
            }
            return { id: (await saveNew(songParts(song.chordPro), true)).id };
        });
    });

    // Everything in one list: chords, tabs, and songs that have both
    route("get", "/api/library", async () => {
        const songs = await library();
        return { songs, setLists: await allSetLists(songs) };
    });
    route("get", "/api/library/copy", (c) => copyFor(c.req.query("have")));
    route("post", "/api/library/fav", async (c) => {
        const { songId, tabId, fav } = await c.req.json();
        // Both halves follow, so that the star stays right when one of them is deleted
        if (songId) {
            const { song } = await getSongFile(String(songId));
            await (fav ? kv.set(["song_fav", song.id], true) : kv.delete(["song_fav", song.id]));
        }
        if (tabId) {
            await updateTabFav(await getTab(String(tabId)), { fav: Boolean(fav) });
        }
        return {};
    });

    route("post", "/api/set-lists", async (c) => {
        const { name, songs } = await c.req.json();
        return await createSetList(name, songs);
    });
    route("post", "/api/set-lists/:id", async (c) => {
        const sent = await c.req.json();
        return await inTurn(() => updateSetList(c.req.param("id")!, sent));
    });
    route("post", "/api/set-lists/:id/song", async (c) => {
        const { song, inside } = await c.req.json();
        return await inTurn(() => putInSetList(c.req.param("id")!, song, Boolean(inside)));
    });
    route("delete", "/api/set-lists/:id", async (c) => {
        await inTurn(() => deleteSetList(c.req.param("id")!));
        return {};
    });

    route("get", "/api/songs", async () => ({ songs: await listSongs() }));
    route("post", "/api/songs", async (c) => {
        const content = checkSong((await c.req.json()).content), parts = songParts(content);
        return await inTurn(() => saveNew(parts));
    });
    route("get", "/api/song/:id", async (c) => {
        const found = await getSongFile(c.req.param("id")!);
        await kv.set(["song_opened", found.song.id], new Date().toISOString());
        const tabId = (await tabOf(found.song))?.id;
        const settings = (await kv.get<SongSettings>(["song_settings", found.song.id])).value ?? undefined;
        return { ...found, tabId, youtube: await videoFor(found.song.youtube, tabId), settings };
    });
    // The key, the speed and the chord shapes of a song, the same on every device
    route("post", "/api/song/:id/settings", async (c) => {
        const sent = readSettings(await c.req.json());
        return await inTurn(async () => {
            const { song } = await getSongFile(c.req.param("id")!), key = ["song_settings", song.id];
            const settings = readSettings(newest((await kv.get<SongSettings>(key)).value ?? {}, sent));
            await kv.set(key, settings);
            return { settings };
        });
    });
    route("post", "/api/song/:id", async (c) => {
        const { content } = await c.req.json();
        return await inTurn(async () => {
            const id = c.req.param("id")!, tab = await tabOf((await getSongFile(id)).song);
            await updateSong(id, content);
            // A tab that exists already may have its own sound and settings, so it stays as it is
            const parts = songParts(content);
            return { tabId: (await tabOf(parts.sheet))?.id ?? await renameTab(tab, id, parts.sheet) ?? await saveTab(parts) };
        });
    });
    route("post", "/api/song/:id/youtube", async (c) => {
        const youtube = youtubeID(String((await c.req.json()).url ?? "")), id = c.req.param("id")!;
        if (!youtube) {
            throw new Error("This is not a link to a YouTube video.");
        }
        await inTurn(async () => await updateSong(id, setYoutube((await getSongFile(id)).content, youtube)));
        return { youtube };
    });
    route("delete", "/api/song/:id/youtube/:videoID", async (c) => {
        const id = c.req.param("id")!, videoID = c.req.param("videoID")!;
        const tab = await tabOf((await getSongFile(id)).song);
        await removeSongVideo(id, videoID);
        if (tab) {
            await removeYoutube(tab.id, videoID);
        }
        return {};
    });
    route("delete", "/api/song/:id", async (c) => {
        const id = c.req.param("id")!;
        await deleteSong(id);
        await kv.delete(["song_fav", id]);
        await kv.delete(["song_opened", id]);
        await kv.delete(["song_settings", id]);
        return {};
    });
}
