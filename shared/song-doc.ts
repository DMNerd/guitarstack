// A song while it is being edited: plain words, and chords that each belong to a letter.
// It is read from ChordPro and written back to it.
import * as Key from "@dmnerd/microtonal/key";
import * as Note from "@dmnerd/microtonal/note";
import { fromGerman, isChord, parseChordPro, sectionType, songKey, textToChordPro } from "./chordpro.ts";

export interface Mark {
    /** The place in the text that the chord stands on. */
    pos: number;
    /** A chord, or a remark that starts with "*". */
    chord: string;
}
export interface SongDoc {
    /** Title, artist and everything else that stands above the song. */
    head: string[];
    /** The words. A name in brackets on its own line, like [Chorus], names the lines up to the next empty one. */
    text: string;
    marks: Mark[];
    /** What kind of section a name stood for in the file, when the name alone doesn't say. */
    types: Record<string, string>;
}
export interface DocLine {
    kind: "words" | "comment" | "tab" | "raw";
    start: number;
    text: string;
    marks: Mark[];
}
export interface Block {
    name: string;
    lines: DocLine[];
}

const DIRECTIVE = /^\s*\{\s*([a-zA-Z_]+)\s*:?\s*(.*?)\s*\}\s*$/;
const HEAD = /^(?:t|title|st|subtitle|artist|key|capo|tempo|time|duration|album|year|composer|lyricist|copyright|x_\w+)$/i;
const SECTION_START = /^(?:start_of_(verse|chorus|bridge)|so([vcb]))$/i;
const SECTION_END = /^(?:end_of_(?:verse|chorus|bridge)|eo[vcb])$/i;
const TAB_START = /^\s*\{\s*(?:start_of_tab|sot)\b/i;
const TAB_END = /^\s*\{\s*(?:end_of_tab|eot)\b/i;
const NAME = /^\s*\[([^\[\]]+)\]\s*$/;
const LETTER: Record<string, string> = { v: "verse", c: "chorus", b: "bridge" };

/** The name on a line of its own. [Am] is a chord there, unless the file has a section called that. */
function nameIn(text: string, types: SongDoc["types"]): string | null {
    const name = NAME.exec(text)?.[1].trim();
    return name && (!isChord(name) || Object.hasOwn(types, name)) ? name : null;
}

const isHead = (line: string) => {
    const d = DIRECTIVE.exec(line);
    return d ? HEAD.test(d[1]) || /^c(omment)?$/i.test(d[1]) && /^Tuning:/i.test(d[2]) : /^\s*#/.test(line);
};

/** Takes the chords out of a line and says where they stood. */
function takeOut(line: string): { text: string; marks: Mark[] } {
    let text = "", last = 0;
    const marks: Mark[] = [];
    for (const m of line.matchAll(/\[([^\[\]]*)\]/g)) {
        text += line.slice(last, m.index);
        if (m[1].trim()) {
            marks.push({ pos: text.length, chord: m[1].trim() });
        }
        last = m.index + m[0].length;
    }
    return { text: text + line.slice(last), marks };
}

function build(lines: { text: string; marks: Mark[] }[]): { text: string; marks: Mark[] } {
    const marks: Mark[] = [];
    let start = 0;
    for (const l of lines) {
        marks.push(...l.marks.map((m) => ({ ...m, pos: m.pos + start })));
        start += l.text.length + 1;
    }
    return { text: lines.map((l) => l.text).join("\n"), marks };
}

export function readDoc(content: string): SongDoc {
    const lines = content.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trimEnd());
    const head: string[] = [], types: Record<string, string> = {}, body: { text: string; marks: Mark[] }[] = [];
    let i = 0;
    for (; i < lines.length && (!lines[i] || isHead(lines[i])); i++) {
        if (lines[i]) {
            head.push(lines[i]);
        }
    }
    let inSection = false, ended = false, inTab = false;
    const add = (text: string, marks: Mark[] = []) => {
        if (ended && body.at(-1)?.text) {
            body.push({ text: "", marks: [] });
        }
        ended = false;
        body.push({ text, marks });
    };
    for (; i < lines.length; i++) {
        const line = lines[i], d = DIRECTIVE.exec(line), start = d && SECTION_START.exec(d[1]);
        if (inTab || TAB_START.test(line)) {
            add(line);
            inTab = !TAB_END.test(line);
        } else if (start) {
            const type = start[1]?.toLowerCase() ?? LETTER[start[2].toLowerCase()];
            const name = d[2].replace(/^label="(.*)"$/, "$1").replace(/[\[\]]/g, "").trim() || type[0].toUpperCase() + type.slice(1);
            types[name] = type;
            ended = body.length > 0;
            add(`[${name}]`);
            inSection = true;
        } else if (d && SECTION_END.test(d[1])) {
            inSection = false;
            ended = true;
        } else if (!line) {
            // An empty line inside a section shows nowhere, and here it would end the section
            if (!inSection) {
                ended = false;
                body.push({ text: "", marks: [] });
            }
        } else if (d || /^\s*#/.test(line)) {
            add(line);
        } else {
            const { text, marks } = takeOut(line);
            add(text, marks);
        }
    }
    while (body.length && !body.at(-1)!.text && !body.at(-1)!.marks.length) {
        body.pop();
    }
    const doc = { head, types, ...build(body) };
    // Files with an H chord use Czech or German names
    if (doc.marks.some((m) => /^H/.test(m.chord) && isChord(m.chord))) {
        doc.marks = doc.marks.map((m) => ({ ...m, chord: isChord(m.chord) ? fromGerman(m.chord) : m.chord }));
        doc.head = head.map((l) => l.replace(/^(\s*\{\s*key\s*:\s*)([^}\s]+)/i, (_, a, key) => a + fromGerman(key)));
    }
    return doc;
}

export const isChorus = (doc: SongDoc, block: Block) => Boolean(block.name) && (doc.types[block.name] ?? sectionType(block.name)) === "chorus";

/** What to call another verse or chorus: the way the song calls them already, with the next number. */
export function nextName(doc: SongDoc, name: string): string {
    const blocks = docBlocks(doc).filter((b) => b.name);
    if (name === "Chorus") {
        return blocks.find((b) => isChorus(doc, b))?.name ?? name;
    }
    if (name !== "Verse") {
        return name;
    }
    const numbered = blocks.filter((b) => !isChorus(doc, b)).map((b) => /^(.*\D)(\d+)$/.exec(b.name)).filter((m) => m !== null).at(-1);
    return numbered ? numbered[1] + (Number(numbered[2]) + 1) : "Verse 1";
}

/** The song in blocks, the way it is shown: an empty line or a name starts a new one. */
export function docBlocks(doc: SongDoc): Block[] {
    const blocks: Block[] = [], repeats: { line: DocLine; after: number }[] = [];
    let block: Block | null = null, start = 0, inTab = false;
    for (const text of doc.text.split("\n")) {
        const from = start, end = start + text.length;
        start = end + 1;
        const marks = doc.marks.filter((m) => m.pos >= from && m.pos <= end);
        const name = inTab ? null : nameIn(text, doc.types);
        if (!inTab && !text.trim() && !marks.length) {
            block = null;
            continue;
        }
        if (!block || name) {
            block = { name: name ?? "", lines: [] };
            blocks.push(block);
        }
        if (name) {
            continue;
        }
        const d = DIRECTIVE.exec(text);
        if (inTab || TAB_START.test(text)) {
            inTab = !TAB_END.test(text);
            if (!d) {
                block.lines.push({ kind: "tab", start: from, text, marks: [] });
            }
        } else if (d && /^chorus$/i.test(d[1])) {
            const line: DocLine = { kind: "comment", start: from, text: d[2], marks: [] };
            block.lines.push(line);
            repeats.push({ line, after: blocks.length });
        } else if (d) {
            const comment = /^(?:c|ci|cb|comment\w*)$/i.test(d[1]);
            block.lines.push({ kind: comment ? "comment" : "raw", start: from, text: comment ? d[2] : text.trim(), marks: [] });
        } else if (/^\s*#/.test(text)) {
            block.lines.push({ kind: "raw", start: from, text: text.trim(), marks: [] });
        } else {
            block.lines.push({ kind: "words", start: from, text, marks });
        }
    }
    for (const { line, after } of repeats) {
        line.text ||= (blocks.slice(0, after).findLast((b) => isChorus(doc, b)) ?? blocks.find((b) => isChorus(doc, b)))?.name ?? "Chorus";
    }
    return blocks;
}

function putIn(text: string, marks: Mark[], start: number): string {
    let out = "", last = 0;
    for (const m of [...marks].sort((a, b) => a.pos - b.pos)) {
        out += text.slice(last, m.pos - start) + `[${m.chord}]`;
        last = m.pos - start;
    }
    return (out + text.slice(last)).trimEnd();
}

export function writeDoc(doc: SongDoc): string {
    const out: string[] = [];
    let section = "", start = 0, inTab = false;
    const close = () => {
        if (section) {
            out.push(`{end_of_${section}}`);
            section = "";
        }
    };
    for (const text of doc.text.split("\n")) {
        const from = start, end = start + text.length;
        start = end + 1;
        const marks = doc.marks.filter((m) => m.pos >= from && m.pos <= end), name = inTab ? null : nameIn(text, doc.types);
        if (inTab || TAB_START.test(text)) {
            out.push(text.trimEnd());
            inTab = !TAB_END.test(text);
        } else if (name) {
            close();
            if (out.length && out.at(-1)) {
                out.push("");
            }
            section = doc.types[name] ?? sectionType(name);
            out.push(`{start_of_${section}: ${name.replace(/[{}]/g, "").trim()}}`);
        } else if (!text.trim() && !marks.length) {
            close();
            out.push("");
        } else {
            out.push(DIRECTIVE.test(text) || /^\s*#/.test(text) ? text.trimEnd() : putIn(text, marks, from));
        }
    }
    close();
    return [...doc.head, "", out.join("\n").trim()].join("\n").trim() + "\n";
}

// ---- What stands above the song

export type HeadName = "title" | "artist" | "key" | "capo";
const names: Record<HeadName, RegExp> = {
    title: /^\s*\{\s*(?:title|t)\s*:\s*(.*?)\s*\}\s*$/i,
    artist: /^\s*\{\s*(?:artist|subtitle|st)\s*:\s*(.*?)\s*\}\s*$/i,
    key: /^\s*\{\s*key\s*:\s*(.*?)\s*\}\s*$/i,
    capo: /^\s*\{\s*capo\s*:\s*(.*?)\s*\}\s*$/i,
};

export function getHead(doc: SongDoc, name: HeadName): string {
    return doc.head.map((l) => names[name].exec(l)?.[1]).find((v) => v !== undefined) ?? "";
}

export function setHead(doc: SongDoc, name: HeadName, value: string): SongDoc {
    const head = [...doc.head], at = head.findIndex((l) => names[name].test(l)), clean = value.replace(/[{}\n]/g, " ");
    const line = clean.trim() ? [`{${name}: ${clean.trim()}}`] : [];
    if (at >= 0) {
        head.splice(at, 1, ...line);
    } else {
        // Title first, then the artist
        head.splice(name === "title" ? 0 : head.filter((l) => names.title.test(l) || name !== "artist" && names.artist.test(l)).length, 0, ...line);
    }
    return { ...doc, head };
}

// ---- Changing the words

/** Follows a change of the words, so that every chord stays with its letter. `caret` is where the change ended. */
export function changeText(doc: SongDoc, text: string, caret = text.length): SongDoc {
    const old = doc.text;
    if (text === old) {
        return doc;
    }
    const most = Math.min(old.length, text.length);
    let after = 0;
    while (after < Math.min(most, text.length - caret) && old.at(-1 - after) === text.at(-1 - after)) {
        after++;
    }
    let before = 0;
    while (before < most - after && old[before] === text[before]) {
        before++;
    }
    const oldEnd = old.length - after, added = text.length - after - before, gone = old.slice(before, oldEnd);
    const wholeLines = !added && gone.length > 1 && gone.includes("\n");
    const marks: Mark[] = [];
    for (const m of doc.marks) {
        const atLineEnd = m.pos === old.length || old[m.pos] === "\n";
        if (m.pos < before || m.pos === before && atLineEnd) {
            marks.push(m);
        } else if (m.pos >= oldEnd) {
            marks.push({ ...m, pos: m.pos - gone.length + added });
        } else if (!wholeLines) {
            marks.push({ ...m, pos: before + Math.min(m.pos - before, added) });
        }
    }
    return { ...doc, text, marks };
}

/** Puts a piece of ChordPro into the words, in place of what is selected there. */
export function insertSong(doc: SongDoc, from: number, to: number, piece: SongDoc): SongDoc {
    const text = doc.text.slice(0, from) + piece.text + doc.text.slice(to);
    const cut = changeText(doc, doc.text.slice(0, from) + doc.text.slice(to), from);
    const moved = cut.marks.map((m) => m.pos > from || m.pos === from && cut.text[from] !== "\n" && from < cut.text.length ? { ...m, pos: m.pos + piece.text.length } : m);
    const marks = [...moved, ...piece.marks.map((m) => ({ ...m, pos: m.pos + from }))].sort((a, b) => a.pos - b.pos);
    return { ...doc, text, marks, types: { ...piece.types, ...doc.types } };
}

// ---- Chords written on a line of their own

export type Width = (text: string) => number;

const isMarker = (t: string) => /^(?:[-–—|:.,/*%~]+|\(?x?\d+x?\)?|n\.?c\.?)$/i.test(t);

export function isChordLine(line: string): boolean {
    const items = line.trim().split(/\s+/);
    return items.some(isChord) && items.every((t) => isChord(t) || isMarker(t));
}

/** Which letter each chord stands over, going by how wide the letters are and not by how many there are. */
export function overWords(chords: string, words: string, width: Width): Mark[] {
    const edges = Array.from({ length: words.length + 1 }, (_, i) => width(words.slice(0, i)));
    const marks: Mark[] = [];
    for (const m of chords.matchAll(/\S+/g)) {
        const x = width(chords.slice(0, m.index));
        let pos = edges.reduce((best, e, i) => Math.abs(e - x) < Math.abs(edges[best] - x) ? i : best, 0);
        // Nobody aims at the second letter or at the space before a word
        if (pos > 0 && /\s/.test(words[pos] ?? "") && /\S/.test(words[pos + 1] ?? "")) {
            pos++;
        } else if (pos === 1 && /\S/.test(words[0]) || pos > 1 && /\s/.test(words[pos - 2]) && /\S/.test(words[pos - 1])) {
            pos--;
        }
        marks.push({ pos, chord: isChord(m[0]) ? m[0].replace(/^\(+|\)+$/g, "") : "*" + m[0] });
    }
    return marks;
}

/** Turns text with chords above the words into ChordPro lines, for a font whose letters are not all as wide. */
export function placeByWidth(text: string, width: Width): string {
    const lines = text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split("\n"), out: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        const next = lines[i + 1];
        if (isChordLine(lines[i]) && next?.trim() && !isChordLine(next)) {
            out.push(putIn(next, overWords(lines[i], next, width), 0));
            i++;
        } else {
            out.push(lines[i]);
        }
    }
    return out.join("\n");
}

/** A copied song or a part of one, with chords above the words or in brackets. */
export function readPiece(text: string): SongDoc {
    return readDoc(/^\s*\{\s*\w+\s*:?.*\}\s*$/m.test(text) ? text : textToChordPro(text, { title: "", artist: "" }));
}

/** Makes chords out of those typed among the words: in brackets, or on a line above them. */
export function takeInTyped(doc: SongDoc, width: Width): SongDoc {
    const rows: { text: string; marks: Mark[] }[] = [];
    let start = 0, inTab = false;
    for (const text of doc.text.split("\n")) {
        const from = start, end = start + text.length;
        start = end + 1;
        const marks = doc.marks.filter((m) => m.pos >= from && m.pos <= end).map((m) => ({ ...m, pos: m.pos - from }));
        const raw = inTab || DIRECTIVE.test(text) || nameIn(text, doc.types) !== null;
        inTab = TAB_START.test(text) || inTab && !TAB_END.test(text);
        const above = rows.at(-1);
        if (!raw && text.trim() && !marks.length && above && !above.marks.length && isChordLine(above.text) && !isChordLine(text)) {
            rows[rows.length - 1] = { text, marks: overWords(above.text, text, width) };
        } else if (!raw && /\[[^\[\]]+\]/.test(text)) {
            const typed = takeOut(text);
            // The brackets are gone, so the chords behind them move to the left
            const shift = (pos: number) => takeOut(text.slice(0, pos)).text.length;
            rows.push({ text: typed.text, marks: [...marks.map((m) => ({ ...m, pos: shift(m.pos) })), ...typed.marks].sort((a, b) => a.pos - b.pos) });
        } else {
            rows.push({ text, marks });
        }
    }
    const alone = rows.map((r) => {
        const items = r.text.trim().split(/\s+/);
        return !r.marks.length && items.length > 1 && isChordLine(r.text) ? { text: " ".repeat(items.length - 1), marks: items.map((t, pos) => ({ pos, chord: isChord(t) ? t : "*" + t })) } : r;
    });
    const made = build(alone);
    return made.text === doc.text ? doc : { ...doc, ...made };
}

// ---- Choosing and copying chords

/** Reads a chord the way people type it: "am", "Cis", "Hm". Returns nothing when it is not a chord. */
export function readChord(input: string, german: boolean): string {
    const typed = input.trim().replace(/\s+/g, "");
    if (/^n\.?c\.?$/i.test(typed)) {
        return "*N.C.";
    }
    const parts = typed.split("/");
    const plain = parts.map((p) => {
        const s = p.slice(0, 1).toUpperCase() + p.slice(1);
        return s.replace(/^([A-H])is/, "$1#").replace(/^([EA])s(?!us)/, "$1b").replace(/^([CDFGH])es/, "$1b");
    }).join("/");
    if (!isChord(plain)) {
        return "";
    }
    return german || parts.some((p) => /^h/i.test(p)) ? fromGerman(plain) : plain;
}

const NATURAL = ["C", "D", "E", "F", "G", "A", "Am", "Dm", "Em"];

/** The key that fits the chords, whatever the song says about itself. */
export function guessKey(doc: SongDoc): string {
    return songKey(parseChordPro(writeDoc({ ...doc, head: doc.head.filter((l) => !names.key.test(l)) })));
}

/** The chords that go with a key. In major, the three that most songs use come first. */
export function keyChords(name: string): string[] {
    const key = /^([A-G][#b]?)(m?)/.exec(name);
    if (!key) {
        return NATURAL;
    }
    const scale = key[2] ? Key.minorKey(key[1]).natural.scale : Key.majorKey(key[1]).scale;
    const kinds = key[2] ? ["m", "", "", "m", "", "", ""] : ["", "m", "m", "", "", "m"];
    const order = key[2] ? [0, 2, 3, 4, 5, 6] : [0, 3, 4, 5, 1, 2];
    return order.map((i) => Note.simplify(scale[i]) + kinds[i]);
}

const VOWELS = /[aeiouyáàâäéèêěëíìîóòôöúùûůüý]+/gi;
const starts = (text: string) => [...text.matchAll(/\S+/g)].map((m) => m.index);

/** The same place in other words, counted in syllables. */
export function samePlace(from: string, pos: number, to: string): number {
    if (pos >= from.trimEnd().length) {
        return to.trimEnd().length;
    }
    // Lines with as many words mostly go word for word
    const words = starts(from), others = starts(to), word = words.indexOf(pos);
    if (word >= 0 && words.length === others.length) {
        return others[word];
    }
    const sung = [...from.matchAll(VOWELS)].filter((m) => m.index + m[0].length <= pos).length;
    if (!sung) {
        return Math.min(pos, starts(to)[0] ?? 0);
    }
    const vowels = [...to.matchAll(VOWELS)];
    if (sung >= vowels.length) {
        return to.trimEnd().length;
    }
    const end = vowels[sung - 1].index + vowels[sung - 1][0].length, next = vowels[sung].index;
    const start = others.filter((s) => s >= end && s <= next).at(-1);
    if (start !== undefined) {
        return start;
    }
    // Inside a word, a syllable starts with the last letter before its vowel
    return word >= 0 ? others.reduce((a, b) => Math.abs(b - next) < Math.abs(a - next) ? b : a, 0) : Math.max(end, next - 1);
}

/** The block to copy chords from: the last one of the same kind, or else the first one that has any. */
export function chordsFrom(blocks: Block[], index: number): Block | null {
    const words = (b: Block) => b.lines.filter((l) => l.kind === "words");
    if (!words(blocks[index]).length || words(blocks[index]).some((l) => l.marks.length)) {
        return null;
    }
    const kind = (b: Block) => b.name ? sectionType(b.name) : "verse";
    const before = blocks.slice(0, index).filter((b) => words(b).some((l) => l.marks.length && l.text.trim()));
    return before.filter((b) => kind(b) === kind(blocks[index])).at(-1) ?? null;
}

export function copyChords(doc: SongDoc, from: Block, to: Block): SongDoc {
    const source = from.lines.filter((l) => l.kind === "words" && l.text.trim()), target = to.lines.filter((l) => l.kind === "words" && l.text.trim());
    const added = target.flatMap((line, i) => (source[i]?.marks ?? []).map((m) => ({ chord: m.chord, pos: line.start + samePlace(source[i].text, m.pos - source[i].start, line.text) })));
    return { ...doc, marks: [...doc.marks, ...added].sort((a, b) => a.pos - b.pos) };
}

// ---- The parts of a song, to edit each on its own

/** Lines of one kind in a row. `from` and `to` are places in the whole text. */
export interface Segment {
    kind: "words" | "chords" | "comment" | "repeat" | "raw" | "tab";
    from: number;
    to: number;
    /** The words as they are, or what a remark or a repeated chorus says. */
    text: string;
}
export interface SongPart {
    name: string;
    /** Where its lines are. Its name stands above them. */
    from: number;
    to: number;
    segments: Segment[];
}

/** A note as it is typed. The space after a word must stay, or the next word can't be started. */
const asTyped = (note: string) => /:\s?(.*)\}\s*$/.exec(note)?.[1] ?? "";

/**
 * The same blocks as in `docBlocks`, together with their empty lines, so that nothing jumps while someone types.
 * Between two parts stands one empty line that belongs to neither.
 */
export function songParts(doc: SongDoc): SongPart[] {
    interface Row {
        from: number;
        to: number;
        kind: Segment["kind"] | "blank" | "skip";
        text: string;
    }
    const known = new Map(docBlocks(doc).flatMap((b) => b.lines).map((l) => [l.start, l]));
    const parts: SongPart[] = [];
    let name = "", below = 0, rows: Row[] = [], start = 0, inTab = false;
    const close = (last = false) => {
        if (!last && rows.at(-1)?.kind === "blank") {
            rows.pop();
        }
        if (!name && !rows.length) {
            return;
        }
        const segments: Segment[] = [];
        const onlyWords = rows.every((r) => r.kind === "words" || r.kind === "blank");
        for (const row of rows) {
            // Empty lines go with the words before them
            const kind = row.kind === "blank" ? onlyWords || segments.at(-1)?.kind === "words" ? "words" : "skip" : row.kind, above = segments.at(-1);
            if (kind === "skip") {
                continue;
            }
            if (above && above.kind === kind && (kind === "words" || kind === "tab") && above.to + 1 === row.from) {
                above.to = row.to;
                above.text = doc.text.slice(above.from, above.to);
            } else {
                segments.push({ kind, from: row.from, to: row.to, text: row.text });
            }
        }
        const from = rows[0]?.from ?? below;
        parts.push({ name, from, to: rows.at(-1)?.to ?? from, segments: rows.length ? segments : [{ kind: "words", from, to: from, text: "" }] });
    };
    for (const text of doc.text.split("\n")) {
        const from = start, to = from + text.length, line = known.get(from), next = inTab ? null : nameIn(text, doc.types);
        start = to + 1;
        const tab: boolean = inTab || TAB_START.test(text);
        inTab = tab && !TAB_END.test(text);
        if (next !== null || !tab && line && rows.at(-1)?.kind === "blank") {
            close();
            [name, rows, below] = [next ?? "", [], to];
        }
        if (next !== null) {
            continue;
        }
        const kind = !line ? tab ? "skip" : "blank" : line.kind === "comment" && /^\s*\{\s*chorus\b/i.test(text) ? "repeat" : line.kind === "words" && !text.trim() ? "chords" : line.kind;
        rows.push({ from, to, kind, text: kind === "comment" ? asTyped(text) : kind === "repeat" ? line!.text : text });
    }
    close(true);
    return parts;
}

/** Gives every name a line below it to write on. The caret moves along. */
export function tidy(doc: SongDoc, caret = 0): { doc: SongDoc; caret: number } {
    for (;;) {
        // A name without lines says that it starts where its name ends
        const bare = songParts(doc).find((p) => p.name && p.from === p.to && doc.text[p.from - 1] === "]");
        if (!bare) {
            return { doc, caret };
        }
        const at = bare.from;
        doc = { ...doc, text: doc.text.slice(0, at) + "\n" + doc.text.slice(at), marks: doc.marks.map((m) => m.pos > at ? { ...m, pos: m.pos + 1 } : m) };
        caret += caret >= at ? 1 : 0;
    }
}

interface Piece {
    name: string;
    text: string;
    marks: Mark[];
}

const pieces = (doc: SongDoc): Piece[] =>
    songParts(doc).map((p) => ({ name: p.name, text: doc.text.slice(p.from, p.to), marks: doc.marks.filter((m) => m.pos >= p.from && m.pos <= p.to).map((m) => ({ ...m, pos: m.pos - p.from })) }));

function join(doc: SongDoc, all: Piece[]): SongDoc {
    const kept = all.map((p) => {
        const text = p.text.replace(/\n+$/, "");
        return p.marks.some((m) => m.pos > text.length) ? p : { ...p, text };
    }).filter((p) => p.name || p.text || p.marks.length);
    const made = build(kept.flatMap((p) => [...p.name ? [{ text: `[${p.name}]`, marks: [] }] : [], { text: p.text, marks: p.marks }, { text: "", marks: [] }]).slice(0, -1));
    return tidy({ ...doc, ...made }).doc;
}

export function movePart(doc: SongDoc, index: number, by: number): SongDoc {
    const all = pieces(doc), [part] = all.splice(index, 1);
    all.splice(index + by, 0, part);
    return join(doc, all);
}

export function removePart(doc: SongDoc, index: number): SongDoc {
    return join(doc, pieces(doc).toSpliced(index, 1));
}

/** Adds a part below another one: a name to write under, or a line like {chorus}. */
export function addPart(doc: SongDoc, after: number, part: { name?: string; text?: string }): { doc: SongDoc; index: number } {
    const all = pieces(doc), made = { name: part.name ?? "", text: part.text ?? "", marks: [] };
    all.splice(after + 1, 0, made);
    return { doc: join(doc, all), index: all.slice(0, after + 1).filter((p) => p.name || p.text.trim() || p.marks.length).length };
}

export function renamePart(doc: SongDoc, index: number, value: string): SongDoc {
    const all = pieces(doc), old = all[index].name, name = value.replace(/[\[\]{}\n]/g, " ").trim();
    if (name === old) {
        return doc;
    }
    all[index] = { ...all[index], name };
    const types = { ...doc.types };
    if (name) {
        // A chorus stays one under a name that says nothing about it
        const was = old ? types[old] ?? sectionType(old) : "verse", says = sectionType(name);
        types[name] ??= says === "verse" && !/verse|slok|intro|solo|\d/i.test(name) ? was : says;
    }
    return join({ ...doc, types }, all);
}

/** Writes the chords of a line that has no words. */
export function setChordRow(doc: SongDoc, from: number, chords: string[]): SongDoc {
    const end = doc.text.indexOf("\n", from), to = end < 0 ? doc.text.length : end, text = " ".repeat(Math.max(0, chords.length - 1)), by = text.length - (to - from);
    const others = doc.marks.filter((m) => m.pos < from || m.pos > to).map((m) => m.pos > to ? { ...m, pos: m.pos + by } : m);
    return { ...doc, text: doc.text.slice(0, from) + text + doc.text.slice(to), marks: [...others, ...chords.map((chord, i) => ({ chord, pos: from + i }))].sort((a, b) => a.pos - b.pos) };
}
