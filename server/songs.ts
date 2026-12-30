// The chord songbook: one ChordPro file per song in data/songs. The files are the only copy,
// so a folder of .cho files from another songbook can be dropped in.
import * as fs from "@std/fs";
import * as path from "@std/path";
import sanitize from "sanitize-filename";
import { parseChordPro, songKey } from "../shared/chordpro.ts";
import { checkFilename, dataDir } from "./util.ts";

export const songDir = path.join(dataDir, "songs");
const deletedDir = path.join(songDir, "deleted");
await fs.ensureDir(songDir);

export interface SongInfo {
    id: string;
    title: string;
    artist: string;
    key: string;
    capo: number;
    source: string;
    youtube: string;
    changedAt: string;
}

const MAX = 1024 * 1024;

function fileOf(id: string): string {
    checkFilename(id);
    if (id.includes("\0")) {
        throw new Error("Invalid filename");
    }
    return path.join(songDir, id + ".cho");
}

function toInfo(id: string, content: string, changed: Date | null): SongInfo {
    const sheet = parseChordPro(content);
    return {
        id,
        title: sheet.title || id,
        artist: sheet.artist,
        key: songKey(sheet),
        capo: sheet.capo,
        source: sheet.source,
        youtube: sheet.youtube,
        changedAt: (changed ?? new Date(0)).toISOString(),
    };
}

// Parsed files by name, valid as long as the file has not changed
const known = new Map<string, { stamp: string; info: SongInfo }>();

export async function listSongs(): Promise<SongInfo[]> {
    const songs: SongInfo[] = [];
    for await (const entry of Deno.readDir(songDir)) {
        if (!entry.isFile || !entry.name.endsWith(".cho") || entry.name.startsWith(".")) {
            continue;
        }
        const id = entry.name.slice(0, -4), file = path.join(songDir, entry.name);
        try {
            const stat = await Deno.stat(file), stamp = `${stat.mtime?.getTime()} ${stat.size}`;
            let hit = known.get(id);
            if (hit?.stamp !== stamp) {
                hit = { stamp, info: toInfo(id, await Deno.readTextFile(file), stat.mtime) };
                known.set(id, hit);
            }
            songs.push(hit.info);
        } catch (e) {
            console.error(`Skipping song ${entry.name}:`, e);
        }
    }
    return songs.sort((a, b) => a.title.localeCompare(b.title) || a.artist.localeCompare(b.artist));
}

export async function getSongFile(id: string): Promise<{ song: SongInfo; content: string }> {
    const file = fileOf(id);
    try {
        const content = await Deno.readTextFile(file);
        return { song: toInfo(id, content, (await Deno.stat(file)).mtime), content };
    } catch (e) {
        if (e instanceof Deno.errors.NotFound) {
            throw new Error("Song not found");
        }
        throw e;
    }
}

export function checkSong(content: unknown): string {
    if (typeof content !== "string" || !content.trim()) {
        throw new Error("The song is empty.");
    }
    if (content.length > MAX) {
        throw new Error("The song is too long.");
    }
    if (!parseChordPro(content).title) {
        throw new Error("The song needs a title. Add a line like {title: My song} at the top.");
    }
    return content.replace(/\r\n?/g, "\n").trimEnd() + "\n";
}

export async function createSong(input: unknown): Promise<string> {
    const content = checkSong(input), sheet = parseChordPro(content);
    // 80 characters keep the name under the 255 bytes a file name may have, in any script
    const base = sanitize([sheet.artist, sheet.title].filter(Boolean).join(" - ")).replace(/^\.+/, "").replaceAll("..", ".").slice(0, 80).trim() || "Song";
    for (let n = 1;; n++) {
        const id = n === 1 ? base : `${base} (${n})`;
        try {
            await Deno.writeTextFile(fileOf(id), content, { createNew: true });
            return id;
        } catch (e) {
            if (!(e instanceof Deno.errors.AlreadyExists)) {
                throw e;
            }
        }
    }
}

export async function updateSong(id: string, input: unknown): Promise<void> {
    const content = checkSong(input), file = fileOf(id);
    await getSongFile(id);
    // Written next to the song and then swapped in, so a crash can't leave half a song
    const temp = path.join(songDir, `.${crypto.randomUUID()}.tmp`);
    await Deno.writeTextFile(temp, content);
    await Deno.rename(temp, file);
}

/** Moves the song to songs/deleted, where it can be fetched back by hand. */
export async function deleteSong(id: string): Promise<void> {
    await getSongFile(id);
    await fs.ensureDir(deletedDir);
    await Deno.rename(fileOf(id), path.join(deletedDir, `${id}.${Date.now()}.cho`));
}

const plain = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\(.*?\)/g, "").replace(/[^\p{L}\p{N}]/gu, "");

/** Finds the entry for the same song, so chords and tab can link to each other. */
export function sameSong<T extends { title: string; artist: string }>(song: { title: string; artist: string }, list: T[]): T | undefined {
    const title = plain(song.title), artist = plain(song.artist);
    const named = title ? list.filter((x) => plain(x.title) === title) : [];
    // An entry without an artist can only be told by its title
    return named.find((x) => plain(x.artist) === artist) ?? named.find((x) => !artist || !plain(x.artist));
}

/** Puts the chords and the tab of a song together. What has no other half stands on its own. */
export function pairUp<S extends { title: string; artist: string }, T extends { title: string; artist: string; source?: string }>(songs: S[], tabs: T[]): { song?: S; tab?: T }[] {
    const byTitle = new Map<string, T[]>(), used = new Set<T>();
    // A tab that was uploaded beats one made from text
    for (const tab of [...tabs.filter((t) => !t.source), ...tabs.filter((t) => t.source)]) {
        const title = plain(tab.title), named = byTitle.get(title);
        named ? named.push(tab) : byTitle.set(title, [tab]);
    }
    const pairs = songs.map((song) => {
        const tab = sameSong(song, byTitle.get(plain(song.title)) ?? []);
        if (tab) {
            used.add(tab);
        }
        return { song, tab };
    });
    return [...pairs, ...tabs.filter((t) => !used.has(t)).map((tab) => ({ tab }))];
}
