// What someone picked for a song: the key, the scrolling speed, the instrument and the shapes of its chords. Each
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
    speed?: Picked<number>;
    /** The one the chord charts are for. */
    instrument?: Picked<string>;
    /** By the English name of the chord. Other instruments than the guitar follow after an @. */
    shapes?: Record<string, Picked<string>>;
}

export const SLOWEST = 1, FASTEST = 15;
const MAX_SHAPES = 200;

/** Leaves out what makes no sense. A time in the future counts as now, or it could never be changed again. */
export function readSettings(input: unknown, now = Date.now()): SongSettings {
    const { key, speed, instrument, shapes } = (input ?? {}) as Record<string, unknown>;
    function picked<T>(from: unknown, fits: (value: unknown) => boolean): Picked<T> | undefined {
        const { value, at } = (from ?? {}) as Picked<T>;
        return fits(value) && Number.isFinite(at) && at > 0 ? { value, at: Math.min(at, now) } : undefined;
    }
    const between = (min: number, max: number) => (n: unknown) => Number.isInteger(n) && Number(n) >= min && Number(n) <= max;
    const all = Object.entries(shapes && typeof shapes === "object" ? shapes : {}).filter(([chord]) => /^[A-G].{0,39}$/.test(chord))
        .map(([chord, s]) => [chord, picked<string>(s, (v) => typeof v === "string" && /^[\dx ]{1,40}$/.test(v))] as const)
        .filter(([, s]) => s).slice(0, MAX_SHAPES) as [string, Picked<string>][];
    return tidy({ key: picked(key, between(0, 11)), speed: picked(speed, between(SLOWEST, FASTEST)), instrument: picked(instrument, isInstrument), shapes: Object.fromEntries(all) });
}

function tidy({ key, speed, instrument, shapes }: SongSettings): SongSettings {
    return { ...key && { key }, ...speed && { speed }, ...instrument && { instrument }, ...shapes && Object.keys(shapes).length > 0 && { shapes } };
}

const later = <T>(a?: Picked<T>, b?: Picked<T>) => (b?.at ?? 0) > (a?.at ?? 0) ? b : a;

/** Takes each setting from where it was picked last. The first one counts when both are as old. */
export function newest(a: SongSettings, b: SongSettings): SongSettings {
    const chords = new Set([...Object.keys(a.shapes ?? {}), ...Object.keys(b.shapes ?? {})]);
    return tidy({
        key: later(a.key, b.key),
        speed: later(a.speed, b.speed),
        instrument: later(a.instrument, b.instrument),
        shapes: Object.fromEntries([...chords].map((c) => [c, later(a.shapes?.[c], b.shapes?.[c])!])),
    });
}

/** The settings that differ in their time from those in another set. */
export function changedSince(now: SongSettings, before: SongSettings): SongSettings {
    const changed = <T>(a?: Picked<T>, b?: Picked<T>) => a?.at === b?.at ? undefined : a;
    return tidy({
        key: changed(now.key, before.key),
        speed: changed(now.speed, before.speed),
        instrument: changed(now.instrument, before.instrument),
        shapes: Object.fromEntries(Object.entries(now.shapes ?? {}).filter(([c, s]) => changed(s, before.shapes?.[c]))),
    });
}

/** Whether the first set has anything that was picked later than in the second. */
export const hasNews = (a: SongSettings, b: SongSettings) => Object.keys(changedSince(newest(b, a), b)).length > 0;
