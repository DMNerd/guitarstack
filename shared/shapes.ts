// Where the fingers go for a chord. The shapes come from chords-db (github.com/tombatossals/chords-db), or from the
// song itself: {define: Am base-fret 1 frets x 0 2 2 1 0}.

import * as Note from "@dmnerd/microtonal/note";
import { splitChord } from "./chordpro.ts";
import { readTuning } from "./fretboard.ts";
import { type InstrumentName, INSTRUMENTS } from "./instruments.ts";
import { workOut } from "./work-out.ts";

export interface Shape {
    /** From the lowest string: -1 is not played, 0 is open, 1 is the fret where the chart starts. */
    frets: number[];
    /** 1 is the index finger. 0 or nothing when it is not known. */
    fingers: number[];
    baseFret: number;
}
/** The part of chords-db that is used here. */
export interface ShapeBook {
    chords: Record<string, { suffix: string; positions: Shape[] }[]>;
}

const KEYS = ["C", "Csharp", "D", "Eb", "E", "F", "Fsharp", "G", "Ab", "A", "Bb", "B"];
const BASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];
const OPEN = INSTRUMENTS.guitar.open;

/** The kinds of chords in chords-db, with their notes in semitones above the root. The first three make the chord. */
const NOTES: Record<string, number[]> = {
    major: [0, 4, 7],
    minor: [0, 3, 7],
    dim: [0, 3, 6],
    dim7: [0, 3, 6, 9],
    sus2: [0, 2, 7],
    sus4: [0, 5, 7],
    "7sus4": [0, 5, 7, 10],
    aug: [0, 4, 8],
    "6": [0, 4, 7, 9],
    "69": [0, 4, 7, 2, 9],
    "7": [0, 4, 7, 10],
    "7b5": [0, 4, 6, 10],
    aug7: [0, 4, 8, 10],
    "9": [0, 4, 7, 2, 10],
    "9b5": [0, 4, 6, 2, 10],
    aug9: [0, 4, 8, 2, 10],
    "7b9": [0, 4, 7, 1, 10],
    "7#9": [0, 4, 7, 3, 10],
    "11": [0, 4, 7, 2, 5, 10],
    "9#11": [0, 4, 7, 2, 6, 10],
    "13": [0, 4, 7, 2, 5, 9, 10],
    maj7: [0, 4, 7, 11],
    maj7b5: [0, 4, 6, 11],
    "maj7#5": [0, 4, 8, 11],
    maj9: [0, 4, 7, 2, 11],
    maj11: [0, 4, 7, 2, 5, 11],
    maj13: [0, 4, 7, 2, 5, 9, 11],
    m6: [0, 3, 7, 9],
    m69: [0, 3, 7, 2, 9],
    m7: [0, 3, 7, 10],
    m7b5: [0, 3, 6, 10],
    m9: [0, 3, 7, 2, 10],
    m11: [0, 3, 7, 2, 5, 10],
    mmaj7: [0, 3, 7, 11],
    mmaj7b5: [0, 3, 6, 11],
    mmaj9: [0, 3, 7, 2, 11],
    mmaj11: [0, 3, 7, 2, 5, 11],
    add9: [0, 4, 7, 2],
    madd9: [0, 3, 7, 2],
};

const OTHER_NAMES: Record<string, string> = {
    "": "major",
    maj: "major",
    m: "minor",
    sus: "sus4",
    "4": "sus4",
    add2: "add9",
    "2": "add9",
    madd2: "madd9",
    "7sus": "7sus4",
    "°": "dim",
    o: "dim",
    "°7": "dim7",
    o7: "dim7",
    "ø": "m7b5",
    "ø7": "m7b5",
    "+": "aug",
    "+7": "aug7",
    "7+": "aug7",
    "7#5": "aug7",
    "+9": "aug9",
    "9#5": "aug9",
    "maj7+": "maj7#5",
    "6add9": "69",
    no3: "5",
};

/** The way chords-db writes the kind of a chord: "mi7", "-7" and "min7" are all "m7". */
function kindOf(quality: string): string {
    const plain = quality.replace(/[(),]/g, "").replace(/^(?:min|mi|m(?!aj)|-)/, "m").replace(/^(m?)(?:maj|M)/, "$1maj").replace(/(\d)-(\d)/g, "$1b$2").replace(/(\d)\+(\d)/g, "$1#$2");
    return OTHER_NAMES[plain] ?? plain;
}

/** Some shapes in the book are for another chord. Only those with the right notes are shown. */
function isRight(shape: Shape, root: number, kind: string, bass: number | null): boolean {
    const played = shape.frets.flatMap((f, i) => f < 0 ? [] : [OPEN[i] + (f && f + shape.baseFret - 1)]);
    const above = (note: number) => (note - root + 120) % 12, heard = new Set(played.map(above)), wanted = NOTES[kind];
    const allowed = bass === null ? wanted : [...wanted, above(bass)];
    // The fifth may be left out, the note that makes the chord what it is may not
    return [...heard].every((n) => allowed.includes(n)) && wanted.slice(0, 3).every((n) => n === 7 || heard.has(n)) && (bass === null || played[0] % 12 === bass);
}

/** The book often plays a string below the root too. Without it the chord sounds more like itself: 2 2 4 2 3 2 is Bm7 as x 2 4 2 3 2. */
function fromRoot(shapes: Shape[], root: number, kind: string): Shape[] {
    const isRoot = (s: Shape, i: number) => s.frets[i] >= 0 && (OPEN[i] + (s.frets[i] && s.frets[i] + s.baseFret - 1)) % 12 === root;
    const startsOnRoot = (s: Shape) => isRoot(s, s.frets.findIndex((f) => f >= 0));
    const better = shapes.map((s) => {
        const from = s.frets.findIndex((_, i) => isRoot(s, i)), mute = (values: number[], as: number) => values.map((v, i) => i < from ? as : v);
        const muted = { ...s, frets: mute(s.frets, -1), fingers: mute(s.fingers, 0) };
        return muted.frets.filter((f) => f >= 0).length >= 4 && isRight(muted, root, kind, null) ? muted : s;
    });
    return better.filter((s, i) => better.findIndex((o) => inWords(o) === inWords(s)) === i).sort((a, b) => Number(startsOnRoot(b)) - Number(startsOnRoot(a)));
}

/** Root, fifth and octave, which the book doesn't have. */
function powerChords(root: number): Shape[] {
    return [4, 9].map((open, muted) => {
        const fret = (root - open + 12) % 12, low = Array(muted).fill(-1), high = Array(3 - muted).fill(-1);
        const [frets, fingers] = fret ? [[1, 3, 3], [1, 3, 4]] : [[0, 2, 2], [0, 1, 2]];
        return { frets: [...low, ...frets, ...high], fingers: [...low.map(() => 0), ...fingers, ...high.map(() => 0)], baseFret: fret || 1 };
    }).sort((a, b) => a.baseFret - b.baseFret);
}

/** The shape most players use, where another one is a little easier. By strings, root and kind. */
const USUAL: Record<string, number[]> = { "ukulele 4 minor": [0, 4, 3, 2], "mandolin 5 major": [5, 3, 0, 1] };

/** From frets counted on the neck. High up, the chart starts at the lowest finger. */
function toShape(frets: number[]): Shape {
    const up = Math.max(...frets) > 5 ? Math.min(...frets.filter((f) => f > 0)) - 1 : 0;
    return { frets: frets.map((f) => f > 0 ? f - up : f), fingers: frets.map(() => 0), baseFret: 1 + up };
}

function forFourStrings(instrument: InstrumentName, root: number, kind: string): Shape[] {
    const notes = kind === "5" ? [0, 7] : NOTES[kind], usual = USUAL[`${instrument} ${root} ${kind}`];
    const found = notes ? workOut(INSTRUMENTS[instrument], root, notes) : [];
    return (usual ? [usual, ...found.filter((f) => f.join() !== usual.join())] : found).map(toShape);
}

/** A shape that a song brings along, or null when it can't be read. */
export function readShape(text: string): Shape | null {
    const numbers = (name: string) => new RegExp(`\\b${name}((?:\\s+(?:-?\\d+|[xXnN]))+)`).exec(text)?.[1].trim().split(/\s+/).map((n) => /^\d+$/.test(n) ? Number(n) : -1);
    const frets = numbers("frets"), fingers = numbers("fingers") ?? [], base = Number(/\bbase-fret\s+(\d+)/.exec(text)?.[1] ?? 1) || 1;
    if (!frets || frets.length < 4 || frets.length > 8 || Math.max(...frets) > 24) {
        return null;
    }
    const shape = toShape(frets);
    return { ...shape, fingers: frets.map((_, i) => Math.max(fingers[i] ?? 0, 0)), baseFret: base + shape.baseFret - 1 };
}

/**
 * The shapes for a chord, the usual one first. When there are none with its bass note, they are for the
 * chord alone and `without` names the bass.
 */
export function shapesFor(chord: string, book: ShapeBook, defines: Record<string, string> = {}, instrument: InstrumentName = "guitar"): { shapes: Shape[]; without: string } {
    const own = Object.hasOwn(defines, chord) ? readShape(defines[chord]) : null;
    if (own) {
        return { shapes: [own], without: "" };
    }
    const parts = splitChord(chord);
    if (!parts) {
        return { shapes: [], without: "" };
    }
    const root = Note.chroma(parts.root), kind = kindOf(parts.quality), bass = parts.bass ? Note.chroma(parts.bass) : root;
    if (instrument !== "guitar") {
        const shapes = forFourStrings(instrument, root, kind);
        // Nobody hears a bass on four high strings, but the chord has to be right without it
        return { shapes, without: shapes.length && bass !== root ? parts.bass : "" };
    }
    const find = (name: string, bass: number | null) => (book.chords[KEYS[root]]?.find((c) => c.suffix === name)?.positions ?? []).filter((s) => isRight(s, root, kind, bass));
    if (bass !== root && (kind === "major" || kind === "minor")) {
        const shapes = find(`${kind === "minor" ? "m" : ""}/${BASSES[bass]}`, bass);
        if (shapes.length) {
            return { shapes, without: "" };
        }
    }
    const shapes = kind === "5" ? powerChords(root) : Object.hasOwn(NOTES, kind) ? fromRoot(find(kind, null), root, kind) : [];
    return { shapes, without: shapes.length && bass !== root ? parts.bass : "" };
}

/** Whether the shapes fit a song: the strings are as far apart as in standard tuning. No tuning means standard. */
export function fitsShapes(tuning: string): boolean {
    if (!tuning.trim()) {
        return true;
    }
    const strings = readTuning(tuning).map((n) => Note.chroma(n));
    return strings.length === 6 && [4, 11, 7, 2, 9, 4].every((n, i) => (strings[i] - strings[0] + 12) % 12 === (n - 4 + 12) % 12);
}

/** The frets as they are counted on the neck, from the lowest string: "x 3 2 0 1 0". */
export const inWords = (shape: Shape) => shape.frets.map((f) => f < 0 ? "x" : f && f + shape.baseFret - 1).join(" ");

/** What SVGuitar draws. Its strings are counted from the highest. */
export function toChart({ frets, fingers, baseFret }: Shape) {
    const string = (i: number) => frets.length - i;
    const barres: { fromString: number; toString: number; fret: number; text: string }[] = [], held = new Set<number>();
    for (const finger of new Set(fingers.filter(Boolean))) {
        const at = fingers.flatMap((f, i) => f === finger && frets[i] > 0 ? [i] : []);
        // One finger over several strings of a fret
        if (at.length > 1 && at.every((i) => frets[i] === frets[at[0]])) {
            barres.push({ fromString: string(at[0]), toString: string(at.at(-1)!), fret: frets[at[0]], text: String(finger) });
            at.forEach((i) => held.add(i));
        }
    }
    const dots = frets.flatMap((f, i): [number, number | "x", string?][] =>
        held.has(i) ? [] : f < 0 ? [[string(i), "x"]] : f ? [[string(i), f, fingers[i] ? String(fingers[i]) : ""]] : [[string(i), 0]]
    );
    return { fingers: dots, barres, position: baseFret, strings: frets.length, frets: Math.max(4, ...frets) };
}
