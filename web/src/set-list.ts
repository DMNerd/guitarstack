import { type SetList, songsOf } from "../../shared/set-lists.ts";
import { type Entry, offline, songURL } from "./api.ts";

/** Opens a song so that it knows which set list it is played from. Its chords come before its tab. */
export const setSongURL = (song: { songId?: string; tabId?: string }, setId: string) => ({ path: song.songId ? songURL(song.songId) : `/tab/${song.tabId}`, query: { set: setId } });

/** Tabs are not kept on the device. */
export const canOpen = (song: Entry) => Boolean(song.songId) || !offline.value;

export interface PlayedFrom {
    list: SetList;
    songs: Entry[];
    /** The place of the open song, or -1 when it was taken out. */
    at: number;
    previous?: Entry;
    next?: Entry;
}

/** The set list a song is played from, with the songs around it. */
export function playedFrom(lists: SetList[], library: Entry[], setId: unknown, isNow: (song: Entry) => boolean): PlayedFrom | undefined {
    const list = lists.find((l) => l.id === setId);
    if (!list) {
        return undefined;
    }
    const songs = songsOf(list, library), at = songs.findIndex(isNow);
    return { list, songs, at, previous: at < 0 ? undefined : songs.slice(0, at).findLast(canOpen), next: at < 0 ? undefined : songs.slice(at + 1).find(canOpen) };
}
