// Links that open Tuning Visualizer (github.com/DMNerd/tuning-visualizer) with a song or a track on the fretboard.
// Its docs/link-parameters.md describes the address. Whatever is not known stays out of the link.

import * as Note from "@dmnerd/microtonal/note";
import { fromGerman, isChord, keyInterval, type Sheet, songKey, transposeChord } from "./chordpro.ts";

export interface Fretboard {
    /** The open strings from the highest to the lowest, in English names. */
    strings?: string[];
    capo?: number;
    /** The key of the written chords, such as "F#m". */
    key?: string;
    /** The chord as it is written: with a capo, the shape above it. */
    chord?: string;
    /** All chords of the song, written like the chord. */
    chords?: string[];
}

const NAMED = new Map([
    ["standard", "E A D G B E"],
    ["standard tuning", "E A D G B E"],
    ["e standard", "E A D G B E"],
    ["eb standard", "Eb Ab Db Gb Bb Eb"],
    ["half step down", "Eb Ab Db Gb Bb Eb"],
    ["drop d", "D A D G B E"],
    ["drop c", "C G C F A D"],
    ["dadgad", "D A D G A D"],
    ["open d", "D A D F# A D"],
    ["open g", "D G D G B D"],
]);

const fits = (strings: unknown[]) => strings.length >= 4 && strings.length <= 8;

/** The strings of a tuning written from low to high, such as "D A D G B E" or "Drop D". Empty when it can't be read. */
export function readTuning(text: string): string[] {
    // "E A D G B E (Standard)"
    const plain = text.replace(/\([^()]*\)\s*$/, "").trim().replace(/\s+/g, " ");
    const notes = (NAMED.get(plain.toLowerCase()) ?? plain).split(/[ ,-]+/).map((n) => n.slice(0, 1).toUpperCase() + n.slice(1));
    if (!fits(notes) || !notes.every((n) => /^[A-H][#b]?$/.test(n))) {
        return [];
    }
    // As in chord sheets, an H means German names, where B is B flat
    return (notes.includes("H") ? notes.map(fromGerman) : notes).reverse();
}

interface Track {
    playbackInfo: { program: number };
    staves: { isPercussion: boolean; capo: number; stringTuning: { tunings: number[] } }[];
}

/** The strings and capo of an alphaTab track, if it is played on 4 to 8 strings. */
export function trackFretboard(track: Track): Fretboard {
    // Files give keyboards the tuning of a guitar, so the instrument decides: pianos, mallets and organs come before the guitars
    const staff = track.playbackInfo.program >= 24 && track.staves.find((s) => !s.isPercussion && fits(s.stringTuning.tunings));
    return staff ? { strings: staff.stringTuning.tunings.map((midi) => Note.pitchClass(Note.fromMidi(midi))), capo: staff.capo } : {};
}

/** Each chord of a song once, in order of appearance, moved up by a number of semitones. */
export function songChords(sheet: Sheet, steps = 0): string[] {
    const interval = keyInterval(songKey(sheet), steps);
    const written = sheet.sections.flatMap((s) => s.lines).flatMap((l) => l.kind === "words" ? l.words.flat() : []).map((p) => p.chord.replace(/^\((.*)\)$/, "$1"));
    return [...new Set(written.filter(isChord).map((c) => transposeChord(c, interval)))];
}

/** The root that sounds and the scale. A capo raises the written key. */
function scaleOf(key: string, capo: number): Record<string, string> {
    const m = /^([A-G][#b]?)(maj|M|m|mi|min|-)?$/.exec(transposeChord(key, keyInterval(key, capo)));
    return m ? { rt: m[1], sc: !m[2] || /^(maj|M)$/.test(m[2]) ? "major" : "minor" } : {};
}

/** The link for what is known, or nothing when that is nothing. */
export function fretboardURL(base: string, { strings = [], capo = 0, key = "", chord = "", chords = [] }: Fretboard): string {
    const fret = capo >= 1 && capo <= 24 ? capo : 0;
    const known = {
        ...(fits(strings) ? { str: String(strings.length), tn: strings.join(".") } : {}),
        ...(isChord(chord) ? { ch: chord } : {}),
        ...(chords.length ? { chs: chords.join(" ") } : {}),
        ...scaleOf(key, fret),
        ...(fret ? { cp: String(fret) } : {}),
    };
    return Object.keys(known).length ? `${base}/?${new URLSearchParams({ v: "1", ...known })}` : "";
}
