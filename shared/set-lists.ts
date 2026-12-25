// Set lists: songs in the order they are played in one evening.

/** A song in a set list, by its chords, its tab or both, like in the list of all songs. */
export interface SetSong {
    songId?: string;
    tabId?: string;
}

export interface SetList {
    id: string;
    name: string;
    /** Goes up with every change, so that one device can't undo what another one just did. */
    version: number;
    songs: SetSong[];
}

const MAX_NAME = 100, MAX_ID = 255;
// All of it has to fit into one entry of the database, which holds 64 KB
export const MAX_SONGS = 200;

export function readName(input: unknown): string {
    const name = typeof input === "string" ? input.trim().replace(/\s+/g, " ") : "";
    if (!name) {
        throw new Error("The set list needs a name.");
    }
    if (name.length > MAX_NAME) {
        throw new Error(`The name is too long. It can have ${MAX_NAME} letters.`);
    }
    return name;
}

const same = (a: SetSong, b: SetSong) => Boolean(a.songId && a.songId === b.songId) || Boolean(a.tabId && a.tabId === b.tabId);
export const isIn = (songs: SetSong[], song: SetSong) => songs.some((s) => same(s, song));

/** Leaves out what makes no sense, and a song that is there twice. */
export function readSongs(input: unknown): SetSong[] {
    const songs: SetSong[] = [], id = (from: unknown) => typeof from === "string" && from && from.length <= MAX_ID ? from : undefined;
    for (const s of Array.isArray(input) ? input : []) {
        const songId = id(s?.songId), tabId = id(s?.tabId), song = { ...songId && { songId }, ...tabId && { tabId } };
        if ((songId || tabId) && !isIn(songs, song)) {
            songs.push(song);
        }
    }
    if (songs.length > MAX_SONGS) {
        throw new Error(`A set list can have ${MAX_SONGS} songs.`);
    }
    return songs;
}

/** The songs of a set list as they are in the library now, in order. Deleted ones are left out. */
export function songsOf<T extends SetSong>(list: { songs: SetSong[] }, library: T[]): T[] {
    const found = list.songs.map((s) => library.find((x) => s.songId && x.songId === s.songId) ?? library.find((x) => s.tabId && x.tabId === s.tabId));
    return [...new Set(found.filter((x) => x !== undefined))];
}

/** Moves one entry to another place. */
export function moved<T>(list: T[], from: number, to: number): T[] {
    const rest = list.toSpliced(from, 1);
    return rest.toSpliced(Math.max(0, Math.min(to, rest.length)), 0, list[from]);
}
