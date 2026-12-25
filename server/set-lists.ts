// Set lists live in the database, because the songs in them can be files or tabs.
import { isIn, readName, readSongs, type SetList, type SetSong, songsOf } from "../shared/set-lists.ts";
import { kv } from "./db.ts";

const keyOf = (id: string) => ["set_list", id];

/** All set lists by name. Songs that are gone are left out. */
export async function allSetLists(library: SetSong[]): Promise<SetList[]> {
    const lists: SetList[] = [];
    for await (const { value } of kv.list<SetList>({ prefix: ["set_list"] })) {
        lists.push({ ...value, songs: songsOf(value, library).map(({ songId, tabId }) => ({ songId, tabId })) });
    }
    return lists.sort((a, b) => a.name.localeCompare(b.name));
}

async function getSetList(id: string): Promise<SetList> {
    const { value } = await kv.get<SetList>(keyOf(id));
    if (!value) {
        throw new Error("This set list was deleted.");
    }
    return value;
}

async function save(list: SetList): Promise<{ id: string; version: number }> {
    await kv.set(keyOf(list.id), list);
    return { id: list.id, version: list.version };
}

export const createSetList = (name: unknown, songs: unknown) => save({ id: crypto.randomUUID(), name: readName(name), version: 1, songs: readSongs(songs) });

/** Takes the new name and order, unless the set list was changed since they were loaded. */
export async function updateSetList(id: string, { name, songs, version }: Record<string, unknown>) {
    const old = await getSetList(id);
    if (version !== old.version) {
        throw new Error("This set list was changed on another device. Your last change wasn't saved.");
    }
    return await save({ id, name: readName(name), version: old.version + 1, songs: readSongs(songs) });
}

/** Puts one song at the end, or takes it out. */
export async function putInSetList(id: string, input: unknown, isInside: boolean) {
    const old = await getSetList(id), [song] = readSongs([input]);
    if (!song) {
        throw new Error("Song not found");
    }
    const without = old.songs.filter((s) => !isIn([s], song));
    const songs = !isInside ? without : isIn(old.songs, song) ? old.songs : [...old.songs, song];
    return await save({ ...old, version: old.version + 1, songs: readSongs(songs) });
}

export async function deleteSetList(id: string): Promise<void> {
    await kv.delete(keyOf(id));
}
