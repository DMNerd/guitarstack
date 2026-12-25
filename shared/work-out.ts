// Works out where the fingers go on instruments with four strings, from their tuning.
import type { Instrument } from "./instruments.ts";

const HIGHEST = 10, MOST = 8;
const known = new Map<string, number[][]>();

/** Fingers that are needed. One can hold neighbouring strings, or lie across all of them when none is open. */
function fingersFor(frets: number[]): number {
    const lowest = Math.min(...frets);
    return frets.filter((f, i) => f > 0 && f !== frets[i - 1] && !(f === lowest && frets.indexOf(lowest) < i)).length;
}

/**
 * The frets for a chord, the easiest first. `notes` are semitones above the root. Only the fifth may be
 * missing, and the root when the chord has more notes than there are strings.
 */
export function workOut({ name, open }: Instrument, root: number, notes: number[]): number[][] {
    const id = `${name} ${root} ${notes}`;
    if (known.has(id)) {
        return known.get(id)!;
    }
    let needed = notes.filter((n) => n !== 7 || notes.length < 3);
    for (const spare of [0, 5, 2]) {
        needed = needed.length > open.length ? needed.filter((n) => n !== spare) : needed;
    }
    // The frets of a mandolin are closer together
    const reach = open[0] < 60 ? 4 : 3;
    const strings = open.map((note) => Array.from({ length: HIGHEST + 1 }, (_, f) => f).filter((f) => notes.includes((note + f - root + 120) % 12)));
    const all = strings.reduce<number[][]>((found, frets) => found.flatMap((f) => frets.map((x) => [...f, x])), [[]]);
    const rated = all.flatMap((frets) => {
        const heard = frets.map((f, i) => (open[i] + f - root + 120) % 12), pressed = frets.filter(Boolean), top = Math.max(0, ...pressed);
        const span = pressed.length ? top - Math.min(...pressed) : 0, fingers = fingersFor(frets);
        if (span > reach || fingers > 4 || !needed.every((n) => heard.includes(n))) {
            return [];
        }
        const lowest = frets.reduce((low, f, i) => open[i] + f < open[low] + frets[low] ? i : low, 0);
        const effort = top + Math.max(0, top - 4) + span + fingers * 1.2 - (frets.length - pressed.length) * 0.5;
        const sound = (notes.includes(7) && !heard.includes(7) ? 3 : 0) + (heard.includes(0) ? 0 : 2) - (heard[lowest] === 0 ? 0.7 : 0);
        return [{ frets, rate: effort + sound }];
    });
    const best = rated.sort((a, b) => a.rate - b.rate).slice(0, MOST).map((r) => r.frets);
    known.set(id, best);
    return best;
}
