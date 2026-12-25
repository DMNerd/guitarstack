// The instruments that chords and tabs can be for, and how to tell which one a song means.

export interface Instrument {
    name: string;
    /** The open strings as MIDI notes, in the order they lie on the neck. */
    open: number[];
}

export const INSTRUMENTS = {
    guitar: { name: "Guitar", open: [40, 45, 50, 55, 59, 64] },
    ukulele: { name: "Ukulele", open: [67, 60, 64, 69] },
    mandolin: { name: "Mandolin", open: [55, 62, 69, 76] },
} satisfies Record<string, Instrument>;
export type InstrumentName = keyof typeof INSTRUMENTS;

export const isInstrument = (name: unknown): name is InstrumentName => typeof name === "string" && Object.hasOwn(INSTRUMENTS, name);

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** The names of the open strings, the way chord sheets write them: "G D A E". */
export const stringNames = (name: InstrumentName) => INSTRUMENTS[name].open.map((n) => NAMES[n % 12]);

/** The instrument with these strings, unless it is a guitar or none that is known. The names go from left to right on the neck. */
export function byStrings(names: string[]): InstrumentName | "" {
    const all = names.join(" ").toUpperCase();
    return (["ukulele", "mandolin"] as const).find((i) => stringNames(i).join(" ") === all) ?? "";
}

/** The instrument that a word stands for: "Ukulele Chords", "Uke", "mandolin". */
export function byName(text: string): InstrumentName | "" {
    const word = /\b(uke|ukulele|mandolin|mandolína|guitar|kytara)\b/i.exec(text)?.[1].toLowerCase();
    return !word ? "" : word.startsWith("uk") ? "ukulele" : word.startsWith("mandol") ? "mandolin" : "guitar";
}

/** The instrument a song names, or the one its tuning is for. */
export const instrumentOf = (song: { instrument: string; tuning: string }): InstrumentName | "" =>
    isInstrument(song.instrument) ? song.instrument : byStrings(song.tuning.replace(/\(.*?\)/g, "").trim().split(/[\s,-]+/));
