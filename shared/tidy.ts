// Tidies up a song: names its parts, shortens a chorus that is written out again, writes its chords one way and
// takes out needless spaces and empty lines. The words themselves stay.
import { isChord, sectionType } from "./chordpro.ts";
import { isCzech, nameParts, refrainHint } from "./marks.ts";
import { build, lineKinds, type Mark, readChord, readPiece, type SongDoc, withChords, writeDoc } from "./song-doc.ts";

/** A line, with its marks counted from its start. */
interface Row {
    kind: "words" | "code" | "tab";
    text: string;
    marks: Mark[];
}
interface Part {
    name: string;
    rows: Row[];
}
export interface Tidied {
    doc: SongDoc;
    /** What was done, in words. Nothing when the song was tidy. */
    done: string[];
}

/** Names of parts that often have no words of their own, so the words below them are not theirs. */
const PLAYED = /intro|outro|solo|sólo|interlude|instrumental|předehra|mezihra|dohra/i;

function toParts(doc: SongDoc): Part[] {
    const kinds = lineKinds(doc), parts: Part[] = [];
    let part: Part | null = null, start = 0;
    doc.text.split("\n").forEach((text, i) => {
        const from = start, end = start + text.length, kind = kinds[i];
        start = end + 1;
        const marks = doc.marks.filter((m) => m.pos >= from && m.pos <= end).map((m) => ({ ...m, pos: m.pos - from }));
        if (kind === "name") {
            part = { name: text.trim().slice(1, -1).trim(), rows: [] };
            parts.push(part);
        } else if (kind !== "tab" && !text.trim() && !marks.length) {
            part = null;
        } else {
            if (!part) {
                part = { name: "", rows: [] };
                parts.push(part);
            }
            part.rows.push({ kind, text, marks });
        }
    });
    return parts;
}

function fromParts(doc: SongDoc, parts: Part[]): SongDoc {
    const lines = parts.flatMap(({ name, rows }, i) => [...i ? [{ text: "", marks: [] }] : [], ...name ? [{ text: `[${name}]`, marks: [] }] : [], ...rows]);
    return { ...doc, ...build(lines) };
}

/** One space between words, and none around them. Chords that stand over spaces keep one each. */
function withoutSpaces(row: Row): Row {
    if (row.kind !== "words") {
        return { ...row, text: row.kind === "code" ? row.text.trim() : row.text };
    }
    const marks: Mark[] = [];
    let text = "";
    const loose = (from: number, to: number) => row.marks.filter((m) => m.pos >= from && m.pos < to).sort((a, b) => a.pos - b.pos);
    if (!row.text.trim()) {
        const all = loose(0, Infinity);
        return { ...row, text: " ".repeat(Math.max(0, all.length - 1)), marks: all.map((m, pos) => ({ ...m, pos })) };
    }
    const end = row.text.trimEnd().length;
    for (const m of row.text.slice(0, end).matchAll(/\s+|\S+/g)) {
        const here = loose(m.index, m.index + m[0].length), isSpace = !m[0].trim();
        marks.push(...here.map((c, i) => ({ ...c, pos: text.length + (isSpace ? i : c.pos - m.index) })));
        text += isSpace ? " ".repeat(Math.max(here.length, m.index ? 1 : 0)) : m[0];
    }
    // Behind the last word, a chord that stands apart stays apart
    for (const m of loose(end, Infinity)) {
        const pos = m.pos === end && !marks.some((o) => o.pos >= text.length) ? text.length : Math.max(text.length, marks.at(-1)?.pos ?? -1) + 1;
        text = text.padEnd(pos);
        marks.push({ ...m, pos });
    }
    return { ...row, text, marks };
}

// ---- Chords

/** Ways to write the same thing. The one that the song uses most is kept, or the first one. */
const WAYS = [["m", "mi", "min", "-"], ["maj", "M"]].map((ways) => ({
    ways,
    at: ways[0] === "m" ? /^(\(*[A-H][#b]?)(min|mi|m(?!aj)|-)/ : /^(\(*[A-H][#b]?)(maj|M)(?=\d|$|\))/,
}));

/** Says what each chord of the song is called from now on. */
function oneWay(chords: string[]): (chord: string) => string {
    // "am" is meant as Am. A lone "a" could be a remark
    const read = (c: string) => !isChord(c) && /^[a-h](?:#|b|is|e?s)?m/.test(c) ? readChord(c, false) || c : c;
    const known = chords.map(read),
        best = WAYS.map(({ ways, at }) => {
            const count = (way: string) => known.filter((c) => at.exec(c)?.[2] === way).length;
            return ways.reduce((a, b) => count(b) > count(a) ? b : a);
        });
    return (chord) => WAYS.reduce((c, { at }, i) => isChord(c) ? c.replace(at, (_, root) => root + best[i]) : c, read(chord));
}

// ---- Parts

const wordsOf = (part: Part) => part.rows.filter((r) => r.kind === "words" && r.text.trim());
const plain = (part: Part) => wordsOf(part).map((r) => r.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")).join("\n");
const chordsOf = (part: Part) => JSON.stringify(part.rows.map((r) => r.marks.map((m) => [m.pos, m.chord])));

/** Names the parts when the song has no names for its verses yet. */
function named(parts: Part[], isChorus: (part: Part) => boolean, czech: boolean): Part[] {
    if (parts.some((p) => p.name && !isChorus(p) && !PLAYED.test(p.name) && sectionType(p.name) === "verse")) {
        return parts;
    }
    const open = parts.filter((p) => !p.name && wordsOf(p).length && !p.rows.some((r) => r.kind === "tab"));
    const count = new Map<string, number>();
    open.forEach((p) => count.set(plain(p), (count.get(plain(p)) ?? 0) + 1));
    // The first verse sung again at the end is no chorus
    const isAgain = (p: Part) => (count.get(plain(p)) ?? 0) > (plain(open[0]) === plain(p) && plain(open.at(-1)!) === plain(p) ? 2 : 1);
    const chorus = parts.some(isChorus) ? undefined : open.filter(isAgain).map(plain).sort((a, b) => count.get(b)! - count.get(a)!)[0];
    // A verse that is sung again keeps its number
    const verses = [...new Set(open.filter((p) => plain(p) !== chorus && wordsOf(p).length > 1).map(plain))];
    if (open.length < 2 && !parts.some(isChorus)) {
        return parts;
    }
    return parts.map((p) => {
        if (chorus !== undefined && open.includes(p) && plain(p) === chorus) {
            return { ...p, name: czech ? "Refrén" : "Chorus" };
        }
        const n = open.includes(p) ? verses.indexOf(plain(p)) : -1;
        return n >= 0 ? { ...p, name: `${czech ? "Sloka" : "Verse"}${verses.length > 1 ? ` ${n + 1}` : ""}` } : p;
    });
}

/** A name with an empty line under it gets its words back. */
function joined(parts: Part[], isChorus: (part: Part) => boolean): Part[] {
    const out: Part[] = [], known = new Set<string>();
    for (const p of parts) {
        const last = out.at(-1);
        // A chorus that the song had before is only named here, and what follows is something else
        if (last?.name && !last.rows.length && !p.name && wordsOf(p).length && !PLAYED.test(last.name) && !(isChorus(last) && known.has(last.name))) {
            out[out.length - 1] = { ...last, rows: p.rows };
        } else {
            out.push(p);
        }
        const now = out.at(-1)!;
        if (now.name && now.rows.length) {
            known.add(now.name);
        }
    }
    return out;
}

/** The same chorus again is only named. With other chords, or other words, it stays. */
function shortened(parts: Part[], isChorus: (part: Part) => boolean): { parts: Part[]; count: number } {
    let latest: Part | undefined, count = 0;
    const made = parts.map((p) => {
        const hint = latest && !p.name && p.rows.length === 1 && p.rows[0].kind === "words" && !p.rows[0].marks.length ? refrainHint(p.rows[0].text) : null;
        const same = latest && (!p.name || p.name === latest.name) && p.rows.every((r) => r.kind === "words") &&
            (p.rows.length ? plain(p) === plain(latest) && (chordsOf(p) === chordsOf(latest) || !p.rows.some((r) => r.marks.length)) : isChorus(p));
        if (same || hint !== null) {
            count++;
            return { name: "", rows: [{ kind: "code" as const, text: hint ? `{chorus: ${latest!.name} ${hint}}` : "{chorus}", marks: [] }] };
        }
        if (isChorus(p) && wordsOf(p).length) {
            latest = p;
        }
        return p;
    });
    return { parts: made, count };
}

/** "1." and "R:" before the parts become names, the way they do when a song is pasted. */
function readMarks(doc: SongDoc): SongDoc {
    const kinds = lineKinds(doc), lines = doc.text.split("\n"), first = lines.findIndex((l, i) => l.trim() && kinds[i] !== "code");
    // A remark above the song is no reason to leave it alone
    const from = lines.slice(0, Math.max(0, first)).reduce((n, l) => n + l.length + 1, 0);
    const rest = { ...doc, text: doc.text.slice(from), marks: doc.marks.filter((m) => m.pos >= from).map((m) => ({ ...m, pos: m.pos - from })) };
    const text = withChords(rest);
    if (kinds.includes("name") || nameParts(text) === text) {
        return doc;
    }
    const piece = readPiece(text);
    return { ...doc, text: doc.text.slice(0, from) + piece.text, marks: piece.marks.map((m) => ({ ...m, pos: m.pos + from })), types: { ...doc.types, ...piece.types } };
}

const amount = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

export function tidy(doc: SongDoc): Tidied {
    const marked = readMarks(doc), isChorus = (p: Part) => Boolean(p.name) && (marked.types[p.name] ?? sectionType(p.name)) === "chorus";
    const rename = oneWay(doc.marks.map((m) => m.chord));
    let chords = 0;
    const renamed = (chord: string) => {
        const now = rename(chord);
        chords += Number(now !== chord);
        return now;
    };
    // The song's own shapes and its key go by the names of the chords
    const inCode = (text: string) => text.replace(/^(\s*\{\s*(?:define|chord|key)\s*:\s*)([^\s}]+)/i, (_, before, chord) => before + rename(chord));
    const before = toParts(marked).map((p) => {
        const rows = p.rows.map(withoutSpaces).map((r) => ({ ...r, text: r.kind === "code" ? inCode(r.text) : r.text, marks: r.marks.map((m) => ({ ...m, chord: renamed(m.chord) })) }));
        // Chords alone are no verse, whatever the marks around them say
        return { name: /^(?:Verse|Sloka)$/.test(p.name) && marked !== doc && rows.length && rows.every((r) => !r.text.trim()) ? "" : p.name, rows };
    });
    const withNames = named(joined(before, isChorus), isChorus, isCzech(doc.text)), { parts, count } = shortened(withNames, isChorus);
    const made = { ...fromParts(marked, parts), head: doc.head.map(inCode) };
    if (writeDoc(made) === writeDoc(doc)) {
        return { doc, done: [] };
    }
    const names = withNames.filter((p) => p.name).length - lineKinds(doc).filter((k) => k === "name").length;
    const done = [
        ...names > 0 ? [`named ${amount(names, "part", "parts")}`] : [],
        ...count ? [`shortened ${amount(count, "repeated chorus", "repeated choruses")}`] : [],
        ...chords ? [`rewrote ${amount(chords, "chord", "chords")}`] : [],
    ];
    return { doc: made, done: done.length ? done : ["took out needless spaces and lines"] };
}
