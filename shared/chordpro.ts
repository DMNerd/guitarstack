// Chord sheets: reads and transposes ChordPro, and converts Ultimate Guitar text to it.
// The conversion is a TypeScript port of ug2chordpro.py from Dissonance (GPL-3.0, github.com/wilderMann/dissonance).

import * as GermanNotation from "@dmnerd/microtonal/german-notation";
import * as Key from "@dmnerd/microtonal/key";
import * as Note from "@dmnerd/microtonal/note";
import { isStaffLine } from "./tab2xml.ts";
import { youtubeID, youtubeURL } from "./youtube.ts";

// Root, quality, optional bass. The quality alphabet keeps words like "Dad" out.
const CHORD = /^([A-H][#b]?)((?:maj|min|mi|dim|aug|sus|add|no|omit|alt|M|m|\+|°|ø|o|\d|\(|\)|#|b|-|,)*)(?:\/([A-H][#b]?))?$/;
const MARKER = /^(?:n\.?\s?c\.?|\|+:?|:?\|+|x\d+|\(x\d+\)|\d+x|\(\d+x\)|[-–—*/%~>.]+|\(|\))$/i;
const SECTION = /^\s*\[(?!\/?(?:ch|tab)\])([^\]\[]{1,40})\]\s*$/i;
const DIVIDER = /^\s*([*=_~-])\1{4,}\s*$/;
const MINOR = /^(?:m(?!aj)|-)/;

export function isChord(text: string): boolean {
    const t = text.replace(/^[()]+|[()]+$/g, "");
    return t !== "" && CHORD.test(t);
}

const isSign = (t: string) => /^(?:[-–—|:.,/*%~]+|\(?x?\d+x?\)?|n\.?c\.?)$/i.test(t);

export function isChordLine(line: string): boolean {
    const items = line.trim().split(/\s+/);
    return items.some(isChord) && items.every((t) => isChord(t) || isSign(t));
}

/** Root, quality and bass of a chord, or null when it is not one. */
export function splitChord(chord: string): { root: string; quality: string; bass: string } | null {
    const m = CHORD.exec(chord);
    return m && { root: m[1], quality: m[2], bass: m[3] ?? "" };
}

/** Applies a change to the root and the bass of a chord. Anything that is not a chord stays as it is. */
function mapNotes(chord: string, change: (note: string) => string): string {
    const m = CHORD.exec(chord);
    return m ? change(m[1]) + m[2] + (m[3] ? "/" + change(m[3]) : "") : chord;
}

/** The interval that moves this key by a number of semitones, to the spelling with the fewest sharps or flats. */
export function keyInterval(key: string, steps: number): string {
    const m = CHORD.exec(key);
    if (!m || steps % 12 === 0) {
        return "1P";
    }
    const midi = 60 + ((Note.chroma(m[1]) + steps) % 12 + 12) % 12;
    const signs = (tonic: string) => Math.abs((MINOR.test(m[2]) ? Key.minorKey(tonic) : Key.majorKey(tonic)).alteration);
    const sharp = Note.pitchClass(Note.fromMidiSharps(midi)), flat = Note.pitchClass(Note.fromMidi(midi));
    return Note.distance(m[1], signs(flat) < signs(sharp) ? flat : sharp);
}

export function transposeChord(chord: string, interval: string): string {
    return mapNotes(chord, (note) => {
        const moved = Note.transpose(note, interval);
        // Rare double sharps and flats are easier to read as plain notes
        return /##|bb/.test(moved) ? Note.simplify(moved) : moved;
    });
}

/** Czech and German names (H, B, Cis, Es) to international ones (B, Bb, C#, Eb). */
export function fromGerman(chord: string): string {
    return mapNotes(chord, (note) => GermanNotation.fromGerman(note) || note);
}

export function toGerman(chord: string): string {
    return mapNotes(chord, (note) => GermanNotation.toGerman(note) || note);
}

// ---------------------------------------------------------------- Ultimate Guitar text to ChordPro

interface Item {
    col: number;
    text: string;
    chord: boolean;
    glued: boolean;
}
type Line =
    | { kind: "blank" }
    | { kind: "divider" }
    | { kind: "section"; name: string }
    | { kind: "tab"; text: string }
    | { kind: "text"; text: string; inline: boolean }
    | { kind: "chords"; items: Item[] };

function parseSourceLine(raw: string, inTab: boolean): Line {
    const line = raw.replace(/\t/g, "    ").replace(/\[\/?tab\]/gi, "").trimEnd();
    if (!line.trim()) {
        return { kind: "blank" };
    }
    const section = SECTION.exec(line);
    if (section) {
        return { kind: "section", name: section[1].trim() };
    }

    // Take out the [ch] tags and remember where the chords sit
    let plain = "", pos = 0;
    const tagged: [number, number][] = [];
    for (const m of line.matchAll(/\[ch\](.*?)\[\/ch\]/g)) {
        plain += line.slice(pos, m.index);
        tagged.push([plain.length, m[1].length]);
        plain += m[1];
        pos = m.index + m[0].length;
    }
    plain += line.slice(pos);
    if (isStaffLine(plain, inTab)) {
        return { kind: "tab", text: plain };
    }
    if (DIVIDER.test(plain)) {
        return { kind: "divider" };
    }

    let items: (Item & { marker: boolean })[] = [];
    for (const m of plain.matchAll(/\S+/g)) {
        const tag = tagged.find(([c]) => c === m.index);
        const add = (col: number, text: string, isTagged: boolean, glued: boolean) => items.push({ col, text, glued, chord: isTagged || isChord(text), marker: MARKER.test(text) });
        if (tag && m[0].length > tag[1]) {
            // "G*" is one strum of G: the marker stays with its chord
            add(m.index, m[0].slice(0, tag[1]), true, false);
            add(m.index, m[0].slice(tag[1]), false, true);
        } else {
            add(m.index, m[0], !!tag, false);
        }
    }

    // "E  B  F#  (only once)": chords with a note behind them
    let n = 0;
    while (n < items.length && (items[n].chord || items[n].marker)) {
        n++;
    }
    let note: Item | null = null;
    if (n < items.length && items.slice(0, n).filter((i) => i.chord).length >= 2 && "([".includes(items[n].text[0])) {
        note = { col: items[n].col, text: plain.slice(items[n].col).trim(), chord: false, glued: false };
        items = items.slice(0, n);
        n = items.length;
    }
    if (items.length && n === items.length && items.some((i) => i.chord || /^n\.?\s?c\.?$/i.test(i.text))) {
        const list: Item[] = items.map(({ col, text, chord, glued }) => ({ col, chord, glued, text: chord ? text.replace(/^\(+|\)+$/g, "") : text }));
        return { kind: "chords", items: note ? [...list, note] : list };
    }
    if (tagged.length) {
        return { kind: "text", text: line.replace(/\[ch\](.*?)\[\/ch\]/g, "[$1]"), inline: true };
    }
    const inner = [...plain.matchAll(/\[([^\]\[]*)\]/g)].map((m) => m[1]);
    return { kind: "text", text: plain, inline: inner.length > 0 && inner.every((c) => isChord(c) || c.startsWith("*")) };
}

const noBrackets = (text: string) => text.replaceAll("[", "(").replaceAll("]", ")");
const mark = (i: Item) => i.chord ? `[${i.text}]` : `[*${noBrackets(i.text)}]`;

function merge(items: Item[], lyric: string): string {
    let out = lyric;
    // From the right, so that the columns to the left stay valid
    for (const i of [...items].sort((a, b) => b.col - a.col || Number(b.glued) - Number(a.glued))) {
        out = out.padEnd(i.col);
        out = out.slice(0, i.col) + mark(i) + out.slice(i.col);
    }
    return out.trimEnd();
}

export function sectionType(name: string): string {
    if (/pre|post/i.test(name)) {
        return "verse";
    }
    return /chorus|refrain|refr[eé]n|^ref\b|hook/i.test(name) ? "chorus" : /bridge/i.test(name) ? "bridge" : "verse";
}

function bodyToChordPro(content: string): string {
    const raw = content.replace(/\r\n?/g, "\n").split("\n"), lines: Line[] = [];
    raw.forEach((line) => lines.push(parseSourceLine(line, lines.at(-1)?.kind === "tab")));
    // Chord names over a tab stay above their notes
    lines.forEach((l, i) => {
        if (l.kind === "chords" && lines[i + 1]?.kind === "tab") {
            lines[i] = { kind: "tab", text: raw[i].replace(/\[\/?(?:ch|tab)\]/gi, "").trimEnd() };
        }
    });
    const out: string[] = [];
    let env = "", inTab = false;
    // Lines before the first section are notes, but only if the song has sections
    let started = !lines.some((l) => l.kind === "section");
    const endTab = () => {
        if (inTab) {
            out.push("{end_of_tab}");
            inTab = false;
        }
    };
    const close = () => {
        endTab();
        while (out.at(-1) === "") {
            out.pop();
        }
        if (env) {
            out.push(`{end_of_${env}}`);
            env = "";
        }
    };
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (l.kind !== "tab") {
            endTab();
        }
        if (l.kind === "section") {
            close();
            if (out.length) {
                out.push("");
            }
            env = sectionType(l.name);
            out.push(`{start_of_${env}: ${l.name.replace(/[{}]/g, "")}}`);
            started = true;
        } else if (l.kind === "divider") {
            // What follows a line across the page is a remark, until the next section
            started = !env;
            close();
            out.push("");
        } else if (l.kind === "blank") {
            if (out.length && out.at(-1) !== "" && !out.at(-1)!.startsWith("{start_of")) {
                out.push("");
            }
        } else if (l.kind === "tab") {
            if (!inTab) {
                out.push("{start_of_tab}");
                inTab = true;
            }
            out.push(l.text);
        } else if (l.kind === "chords") {
            const next = lines[i + 1];
            if (next?.kind === "text" && !next.inline) {
                out.push(merge(l.items, noBrackets(next.text)));
                i++;
            } else {
                out.push(l.items.reduce((s, x) => s + (x.glued || !s ? "" : " ") + mark(x), ""));
            }
        } else if (/^\s*\{chorus(?::[^{}]*)?\}\s*$/.test(l.text)) {
            // Stands for a whole part, so it is never inside another one
            close();
            out.push("", l.text.trim(), "");
        } else if (!l.inline && (!started || l.text.trimStart().startsWith("#"))) {
            out.push(`{comment: ${l.text.trim().replace(/^#+/, "").replace(/[{}]/g, "").trim()}}`);
        } else {
            out.push(l.inline ? l.text : noBrackets(l.text));
        }
    }
    close();
    return out.join("\n").trim() + "\n";
}

export interface SourceInfo {
    title: string;
    artist: string;
    key?: string;
    capo?: number;
    tuning?: string;
    source?: string;
    instrument?: string;
    /** A remark about the song, shown above it. */
    note?: string;
}

export function textToChordPro(content: string, info: SourceInfo): string {
    const head = [];
    for (const name of ["title", "artist", "key"] as const) {
        const value = info[name]?.replace(/[{}\n]/g, " ").trim();
        if (value) {
            head.push(`{${name}: ${value}}`);
        }
    }
    if (info.capo) {
        head.push(`{capo: ${info.capo}}`);
    }
    if (info.instrument && info.instrument !== "guitar") {
        head.push(`{x_instrument: ${info.instrument}}`);
    }
    if (info.tuning) {
        head.push(`{comment: Tuning: ${info.tuning}}`);
    }
    const note = info.note?.replace(/[{}\n]/g, " ").trim();
    if (note) {
        head.push(`{comment: ${note}}`);
    }
    if (info.source) {
        head.push(`# Source: ${info.source}`);
    }
    return head.join("\n") + "\n\n" + bodyToChordPro(content);
}

// ---------------------------------------------------------------- reading ChordPro

export interface Part {
    chord: string;
    note: string;
    text: string;
}
/** Parts that must stay on one line: a word and the chords inside it. */
export type Word = Part[];
export type SheetLine =
    | { kind: "words"; words: Word[]; chords: boolean }
    | { kind: "tab"; text: string }
    | { kind: "comment"; text: string }
    /** The chorus once more: its name, and its lines to look at. */
    | { kind: "chorus"; text: string; lines: SheetLine[] };
export interface Section {
    type: string;
    name: string;
    lines: SheetLine[];
}
export interface Sheet {
    title: string;
    artist: string;
    key: string;
    capo: number;
    tuning: string;
    source: string;
    /** The instrument its chords and tabs are for, when the song says so. */
    instrument: string;
    /** The id of the video that goes with the song. */
    youtube: string;
    /** Finger positions that the song brings along, by chord. */
    defines: Record<string, string>;
    sections: Section[];
}

const SHORT: Record<string, string> = {
    t: "title",
    st: "artist",
    subtitle: "artist",
    c: "comment",
    ci: "comment",
    cb: "comment",
    comment_italic: "comment",
    comment_box: "comment",
    sov: "start_of_verse",
    soc: "start_of_chorus",
    sob: "start_of_bridge",
    sot: "start_of_tab",
    eov: "end_of_verse",
    eoc: "end_of_chorus",
    eob: "end_of_bridge",
    eot: "end_of_tab",
};

export function toWords(line: string): Word[] {
    const words: Word[] = [];
    let word: Word = [];
    const push = () => {
        if (word.length) {
            words.push(word);
        }
        word = [];
    };
    for (const m of line.matchAll(/(?:\[([^\]\n]*)\])?([^\[]*|\[)/g)) {
        if (!m[0]) {
            continue;
        }
        const mark = m[1] ?? "";
        const pieces = m[2].match(/\S*\s+|\S+$/g) ?? [""];
        pieces.forEach((text, i) => {
            const first = i === 0;
            word.push({ chord: first && !mark.startsWith("*") ? mark : "", note: first && mark.startsWith("*") ? mark.slice(1) : "", text });
            if (/\s$/.test(text)) {
                push();
            }
        });
    }
    push();
    // A chord written over the space before a word belongs to that word: there it takes no extra room
    words.forEach((w, i) => {
        const last = w.at(-1)!, next = words[i + 1]?.[0];
        if (w.length > 1 && last.text === " " && next && !next.chord && !next.note) {
            next.chord = last.chord;
            next.note = last.note;
            last.chord = last.note = "";
        }
    });
    return words;
}

export function parseChordPro(content: string): Sheet {
    const sheet: Sheet = { title: "", artist: "", key: "", capo: 0, tuning: "", source: "", instrument: "", youtube: "", defines: {}, sections: [] };
    let section: Section | null = null, inTab = false;
    const repeats: { line: SheetLine & { kind: "chorus" }; after: number }[] = [];
    const add = (line: SheetLine) => {
        if (!section) {
            section = { type: "", name: "", lines: [] };
            sheet.sections.push(section);
        }
        section.lines.push(line);
    };
    for (const raw of content.replace(/\r\n?/g, "\n").split("\n")) {
        const line = raw.trimEnd();
        const d = /^\s*\{\s*([a-zA-Z_]+)\s*:?\s*(.*?)\s*\}\s*$/.exec(line);
        if (d) {
            const name = SHORT[d[1].toLowerCase()] ?? d[1].toLowerCase(), value = d[2];
            if (name === "title" || name === "artist" || name === "key") {
                sheet[name] ||= value;
            } else if (name === "capo") {
                sheet.capo = parseInt(value) || 0;
            } else if (name === "x_instrument") {
                sheet.instrument ||= value.toLowerCase();
            } else if (name === "x_youtube") {
                sheet.youtube ||= youtubeID(value);
            } else if (name === "define" || name === "chord") {
                const [chord, ...shape] = value.split(/\s+/);
                sheet.defines[chord] = shape.join(" ");
            } else if (name === "comment") {
                sheet.tuning ||= /^Tuning:\s*(.+)$/i.exec(value)?.[1] ?? "";
                add({ kind: "comment", text: value });
            } else if (name === "start_of_tab") {
                inTab = true;
                // Two tabs in a row keep a space between them
                if (section?.lines.at(-1)?.kind === "tab") {
                    add({ kind: "tab", text: "" });
                }
            } else if (name === "end_of_tab") {
                inTab = false;
            } else if (name.startsWith("start_of_")) {
                section = { type: name.slice(9), name: value.replace(/^label="(.*)"$/, "$1") || name.slice(9, 10).toUpperCase() + name.slice(10), lines: [] };
                sheet.sections.push(section);
            } else if (name.startsWith("end_of_")) {
                section = null;
            } else if (name === "chorus") {
                const line = { kind: "chorus" as const, text: value.replace(/^label="(.*)"$/, "$1"), lines: [] };
                repeats.push({ line, after: sheet.sections.length });
                add(line);
            }
        } else if (/^\s*#/.test(line) && !inTab) {
            const source = /^\s*#\s*(?:Source|Quelle):\s*(\S+)/.exec(line);
            if (source) {
                sheet.source = source[1];
            }
        } else if (inTab) {
            add({ kind: "tab", text: line });
        } else if (line) {
            const words = toWords(line);
            add({ kind: "words", words, chords: words.some((w) => w.some((p) => p.chord || p.note)) });
        } else if (section && !section.type) {
            // Without named sections, a blank line starts a new block
            section = null;
        }
    }
    for (const { line, after } of repeats) {
        // The chorus before it, or the first one when the song only gets to it later
        const isChorus = (s: Section) => s.type === "chorus" && s.lines.some((l) => l.kind !== "chorus");
        const chorus = sheet.sections.slice(0, after).findLast(isChorus) ?? sheet.sections.find(isChorus);
        line.text ||= chorus?.name || "Chorus";
        line.lines = chorus?.lines.filter((l) => l.kind !== "chorus") ?? [];
    }
    sheet.sections = sheet.sections.filter((s) => s.lines.length || s.name);
    // An H chord means that the sheet uses Czech or German names, where B is B flat
    const parts = sheet.sections.flatMap((s) => s.lines).flatMap((l) => l.kind === "words" ? l.words.flat() : []);
    if (/^H/.test(sheet.key) || parts.some((p) => /^H/.test(p.chord) && isChord(p.chord))) {
        sheet.key = fromGerman(sheet.key);
        parts.forEach((p) => p.chord = fromGerman(p.chord));
        sheet.defines = Object.fromEntries(Object.entries(sheet.defines).map(([chord, shape]) => [fromGerman(chord), shape]));
    }
    return sheet;
}

/** Puts the video into the song, in place of the one it has. No id takes it out. */
export function setYoutube(content: string, id: string): string {
    const lines = content.split("\n").filter((line) => !/^\s*\{\s*x_youtube\b.*\}\s*$/i.test(line));
    if (id) {
        const title = lines.findIndex((line) => /^\s*\{\s*(?:title|t)\s*:/i.test(line));
        lines.splice(title + 1, 0, `{x_youtube: ${youtubeURL(id)}}`);
    }
    return lines.join("\n");
}

/** The notes of a chord without its sevenths and other colours, which would point a blues to another key. */
function triad(root: string, quality: string): string[] {
    const low = /^(?:dim|°|ø|o(?!mit))/.test(quality);
    return [root, Note.transpose(root, low || MINOR.test(quality) ? "3m" : "3M"), Note.transpose(root, low || /b5/.test(quality) ? "5d" : "5P")];
}

/** The key the song names, or else a guess from all its chords, like "G" or "Em". */
export function songKey(sheet: Sheet): string {
    if (sheet.key && isChord(sheet.key)) {
        return sheet.key;
    }
    const chords = sheet.sections.flatMap((s) => s.lines).flatMap((l) => l.kind === "words" ? l.words.flat() : [])
        .map((p) => CHORD.exec(p.chord.replace(/^[()]+|[()]+$/g, ""))).filter((m) => m !== null);
    if (!chords.length) {
        return "";
    }
    const names = chords.map((m) => m[1] + (MINOR.test(m[2]) ? "m" : ""));
    // One or two chords fit too many keys
    const best = new Set(names).size > 2 ? Key.detect(chords.flatMap((m) => triad(m[1], m[2])))[0] : undefined;
    if (!best) {
        return names[0];
    }
    // A key and its relative share their notes: the one the song starts and ends on is home
    const relative = best.type === "major" ? Note.transpose(best.tonic, "6M") + "m" : Note.transpose(best.tonic, "3m");
    const same = (a: string, b: string) => a.endsWith("m") === b.endsWith("m") && Note.chroma(a.replace("m", "")) === Note.chroma(b.replace("m", ""));
    const key = same(names[0], relative) && same(names.at(-1)!, relative) ? relative : best.tonic + (best.type === "minor" ? "m" : "");
    // Spelled as in the song: F# stays F#
    return names.find((n) => same(n, key)) ?? key;
}
