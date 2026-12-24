// Routes for finding songs and for the chord songbook. Everything here needs a login.
import { Context, Hono } from "@hono/hono";
import * as z from "zod";
import { tabToMusicXML } from "../shared/tab2xml.ts";
import { checkLogin } from "./auth.ts";
import { getSong, search } from "./find.ts";
import { createSong, deleteSong, getSongFile, listSongs, sameSong, updateSong } from "./songs.ts";
import { createTab, getAllTabs } from "./tab.ts";

const PastedTabSchema = z.object({
    title: z.string().trim().min(1, "The tab needs a title.").max(200),
    artist: z.string().trim().max(200).default(""),
    text: z.string().min(1).max(500_000, "The tab is too long."),
    tuning: z.string().max(40).optional(),
    capo: z.number().int().min(0).max(24).optional(),
    source: z.string().max(500).optional(),
});

type Fail = (c: Context, e: unknown) => Response;

// Saves run one after another, so a double click can't save a song twice
let saving: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
    const next = saving.then(job, job);
    saving = next.catch(() => {});
    return next;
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

    // The address of a Freetar that runs next to Guitarstack, if there is one
    route("get", "/api/find/options", () => Promise.resolve({ freetar: Deno.env.get("FREETAR_URL")?.replace(/\/+$/, "") || null }));

    route("get", "/api/find/song", async (c) => {
        const song = await getSong(c.req.query("site") ?? "", c.req.query("path") ?? "");
        return { song, songId: (await listSongs()).find((s) => s.source === song.source)?.id };
    });

    route("post", "/api/find/save", async (c) => {
        const { site, path } = await c.req.json();
        const song = await getSong(String(site), String(path));
        return await inTurn(async () => {
            const saved = (await listSongs()).find((s) => s.source === song.source);
            return { id: saved?.id ?? await createSong(song.chordPro) };
        });
    });

    // Turns a pasted text tab into a tab that plays
    route("post", "/api/import/tab", async (c) => {
        const tab = PastedTabSchema.parse(await c.req.json());
        const { xml, bars } = tabToMusicXML(tab.text, tab);
        const id = await inTurn(() => createTab(new TextEncoder().encode(xml), "musicxml", tab.title, tab.artist, `${tab.title}.musicxml`, tab.source || "text"));
        return { id, bars };
    });

    route("get", "/api/songs", async () => ({ songs: await listSongs() }));
    route("post", "/api/songs", async (c) => {
        const { content } = await c.req.json();
        return { id: await inTurn(() => createSong(content)) };
    });
    route("get", "/api/song/:id", async (c) => {
        const found = await getSongFile(c.req.param("id")!);
        return { ...found, tabId: sameSong(found.song, await getAllTabs())?.id };
    });
    route("post", "/api/song/:id", async (c) => {
        const { content } = await c.req.json();
        await updateSong(c.req.param("id")!, content);
        return {};
    });
    route("delete", "/api/song/:id", async (c) => {
        await deleteSong(c.req.param("id")!);
        return {};
    });
}
