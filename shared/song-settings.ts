// What someone picked for a song: the key, the capo, the scrolling speed, the instrument and the shapes of its chords. Each
// carries the time it was changed, so that several devices, also without internet, end up the same.
import { isInstrument } from "./instruments.ts";

export interface Picked<T> {
    value: T;
    /** When it was picked, in milliseconds. */
    at: number;
}

export interface SongSettings {
    /** Semitones up from the song's own key. */
    key?: Picked<number>;
    /** The key in a set list, by the id of the set list. Null is the key that the song has everywhere else. */
    setKeys?: Record<string, Picked<number | null>>;
    /** The fret of the capo, 0 without one. Null is where the song itself has it. */
    capo?: Picked<number | null>;
    speed?: Picked<number>;
    /** The one the chord charts are for. */
    instrument?: Picked<string>;
    /** By the English name of the chord. Other instruments than the guitar follow after an @. */
    shapes?: Record<string, Picked<string>>;
}

export const SLOWEST = 1, FASTEST = 15;
export const LAST_CAPO = 12;
const MAX_SHAPES = 200, MAX_SET_KEYS = 200;

/** The key a song is played in, in semitones up from its own: the one for this set list, or the one it has everywhere. */
export const stepsIn = ({ key, setKeys }: SongSettings, setId = "") => setKeys?.[setId]?.value ?? key?.value ?? 0;

/**
 * Where the capo sits, and how many semitones the written chords move for it. A capo that moves takes the chords the
 * other way, so the song sounds the same.
 */
export function playedWith(settings: SongSettings, written = 0, setId = ""): { capo: number; steps: number } {
    const capo = settings.capo?.value ?? written;
    return { capo, steps: within(stepsIn(settings, setId) + written - capo) };
}

/** Semitones, all in the same octave. */
export const within = (n: number) => ((n % 12) + 12) % 12;

/** Leaves out what makes no sense. A time in the future counts as now, or it could never be changed again. */
export function readSettings(input: unknown, now = Date.now()): SongSettings {
    const { key, setKeys, capo, speed, instrument, shapes } = (input ?? {}) as Record<string, unknown>;
    function picked<T>(from: unknown, fits: (value: unknown) => boolean): Picked<T> | undefined {
        const { value, at } = (from ?? {}) as Picked<T>;
        return fits(value) && Number.isFinite(at) && at > 0 ? { value, at: Math.min(at, now) } : undefined;
    }
    const between = (min: number, max: number) => (n: unknown) => Number.isInteger(n) && Number(n) >= min && Number(n) <= max;
    const each = <T>(from: unknown, name: RegExp, fits: (value: unknown) => boolean) =>
        Object.entries(from && typeof from === "object" ? from : {}).filter(([n]) => name.test(n))
            .map(([n, s]) => [n, picked<T>(s, fits)] as const).filter((e): e is [string, Picked<T>] => Boolean(e[1]));
    const inKey = between(0, 11);
    return tidy({
        key: picked(key, inKey),
        // Those of deleted set lists stay here, so the oldest ones have to go
        setKeys: Object.fromEntries(each<number | null>(setKeys, /^[\w-]{1,64}$/, (v) => v === null || inKey(v)).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_SET_KEYS)),
        capo: picked(capo, (v) => v === null || between(0, LAST_CAPO)(v)),
        speed: picked(speed, between(SLOWEST, FASTEST)),
        instrument: picked(instrument, isInstrument),
        shapes: Object.fromEntries(each<string>(shapes, /^[A-G].{0,39}$/, (v) => typeof v === "string" && /^[\dx ]{1,40}$/.test(v)).slice(0, MAX_SHAPES)),
    });
}

function tidy({ key, setKeys, capo, speed, instrument, shapes }: SongSettings): SongSettings {
    const some = (of?: object) => of && Object.keys(of).length > 0;
    return { ...key && { key }, ...some(setKeys) && { setKeys }, ...capo && { capo }, ...speed && { speed }, ...instrument && { instrument }, ...some(shapes) && { shapes } };
}

const later = <T>(a?: Picked<T>, b?: Picked<T>) => (b?.at ?? 0) > (a?.at ?? 0) ? b : a;

type Each<T> = Record<string, Picked<T>>;
const laterEach = <T>(a: Each<T> = {}, b: Each<T> = {}): Each<T> => Object.fromEntries(Object.keys({ ...a, ...b }).map((n) => [n, later(a[n], b[n])!]));

/** Takes each setting from where it was picked last. The first one counts when both are as old. */
export function newest(a: SongSettings, b: SongSettings): SongSettings {
    return tidy({
        key: later(a.key, b.key),
        setKeys: laterEach(a.setKeys, b.setKeys),
        capo: later(a.capo, b.capo),
        speed: later(a.speed, b.speed),
        instrument: later(a.instrument, b.instrument),
        shapes: laterEach(a.shapes, b.shapes),
    });
}

/** The settings that differ in their time from those in another set. */
export function changedSince(now: SongSettings, before: SongSettings): SongSettings {
    const changed = <T>(a?: Picked<T>, b?: Picked<T>) => a?.at === b?.at ? undefined : a;
    const changedEach = <T>(a: Each<T> = {}, b: Each<T> = {}): Each<T> => Object.fromEntries(Object.entries(a).filter(([n, s]) => changed(s, b[n])));
    return tidy({
        key: changed(now.key, before.key),
        setKeys: changedEach(now.setKeys, before.setKeys),
        capo: changed(now.capo, before.capo),
        speed: changed(now.speed, before.speed),
        instrument: changed(now.instrument, before.instrument),
        shapes: changedEach(now.shapes, before.shapes),
    });
}

/** Whether the first set has anything that was picked later than in the second. */
export const hasNews = (a: SongSettings, b: SongSettings) => Object.keys(changedSince(newest(b, a), b)).length > 0;
