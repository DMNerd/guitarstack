// Keeps the key, the capo, the speed and the chord shapes of each song on this device and the same on the
// others. A change made without internet is sent the next time the song list is loaded.
import { changedSince, hasNews, newest, type Picked, readSettings, type SongSettings } from "../../shared/song-settings.ts";
import { api, message, offline } from "./api.ts";

const nameOf = (id: string) => `song-settings:${id}`;

export function settingsOf(id: string): SongSettings {
    const saved = localStorage.getItem(nameOf(id));
    try {
        return saved === null ? moveOld(id) : readSettings(JSON.parse(saved), Infinity);
    } catch {
        return {};
    }
}

const save = (id: string, settings: SongSettings) => localStorage.setItem(nameOf(id), JSON.stringify(settings));

/** Until 0.11.0 they were kept one by one and without a time, so anything newer beats them. */
function moveOld(id: string): SongSettings {
    const names = [`song-key:${id}`, `song-speed:${id}`, `song-shapes:${id}`];
    const [key, speed, shapes] = names.map((n) => localStorage.getItem(n)), at = 1;
    if (key === null && speed === null && shapes === null) {
        return {};
    }
    const settings = readSettings({
        key: { value: Number(key), at },
        speed: { value: Number(speed), at },
        shapes: Object.fromEntries(Object.entries(JSON.parse(shapes ?? "{}")).map(([chord, value]) => [chord, { value, at }])),
    });
    // No key of its own is not a choice
    key === null && delete settings.key;
    save(id, settings);
    names.forEach((n) => localStorage.removeItem(n));
    return settings;
}

/** Keeps a new choice and sends it. */
export function choose(
    id: string,
    choice: { key?: number; setKey?: [setId: string, key: number | null]; capo?: number | null; speed?: number; instrument?: string; shape?: [chord: string, frets: string] },
): void {
    const old = settingsOf(id), settings = { ...old };
    // Later than what it replaces, even when the clock of this device is behind
    const next = <T>(value: T, before?: Picked<T>): Picked<T> => before?.value === value ? before : { value, at: Math.max(Date.now(), (before?.at ?? 0) + 1) };
    if (choice.key !== undefined) {
        settings.key = next(choice.key, old.key);
    }
    if (choice.setKey) {
        const [setId, key] = choice.setKey;
        settings.setKeys = { ...old.setKeys, [setId]: next(key, old.setKeys?.[setId]) };
    }
    if (choice.capo !== undefined) {
        settings.capo = next(choice.capo, old.capo);
    }
    if (choice.speed !== undefined) {
        settings.speed = next(choice.speed, old.speed);
    }
    if (choice.instrument !== undefined) {
        settings.instrument = next(choice.instrument, old.instrument);
    }
    if (choice.shape) {
        const [chord, frets] = choice.shape;
        settings.shapes = { ...old.shapes, [chord]: next(frets, old.shapes?.[chord]) };
    }
    if (hasNews(settings, old)) {
        save(id, settings);
        send(id);
    }
}

/** What the server was last known to have. */
const onServer = new Map<string, SongSettings>();

/** Takes over what was picked on other devices, and sends what the server doesn't have yet. */
export function takeOver(id: string, theirs: SongSettings = {}): void {
    onServer.set(id, theirs);
    const both = newest(theirs, settingsOf(id));
    if (Object.keys(both).length) {
        save(id, both);
    }
    send(id);
}

export function forgetSettings(id: string): void {
    localStorage.removeItem(nameOf(id));
    onServer.delete(id);
}

const sending = new Set<string>();

/** One request at a time for each song. What changes meanwhile goes with the next one. */
async function send(id: string): Promise<void> {
    if (sending.has(id)) {
        return;
    }
    sending.add(id);
    try {
        for (let own = settingsOf(id); !offline.value && hasNews(own, onServer.get(id) ?? {}); own = settingsOf(id)) {
            const { settings } = await api<{ settings: SongSettings }>(`/song/${encodeURIComponent(id)}/settings`, own);
            onServer.set(id, settings);
            // The server has the last word, except on what was changed since
            save(id, newest(settings, changedSince(settingsOf(id), own)));
        }
    } catch (e) {
        console.warn("The settings of this song stay on this device for now:", message(e));
    } finally {
        sending.delete(id);
    }
}
