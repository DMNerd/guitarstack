// Takes a page apart that has a tab, the words of the song and remarks all in one text, as the older
// tab files do. Pages with chords over the words are left alone: there the tab belongs to its place.
import { isChord, isChordLine, sectionType } from "./chordpro.ts";
import { markedAs, nameParts } from "./marks.ts";
import { isStaffLine } from "./tab2xml.ts";

export interface Apart {
    /** The tab, then the parts of the song with their names. In this order no tab ends up inside a verse. */
    text: string;
    /** Everything else, one paragraph each. */
    notes: string[];
}

const HEADING = /^\s*\[([^\[\]]{2,40})\]\s*:?\s*$/;
/** "Verse 1:" and "Chorus:" on a line of their own */
const PLAIN_HEADING = /^\s*((?:(?:pre|post)[ -]?)?(?:verse|chorus|refrain|refr[ée]n|sloka|bridge|hook|intro|outro|solo|interlude|ending|coda)(?: \d{1,2})?)\s*:\s*$/i;
/** Names of parts that have words */
const SUNG = /verse|chorus|refrain|refr[ée]n|^ref\b|sloka|bridge|hook|outro|ending|coda/i;
const MAIL = /^\s*(?:<[^<>\s]+@[^<>\s]+>|(?:date|mailer|x-mailer|message-id|received|reply-to|organization)\s*:.*)\s*$/i;
const DIRECTIVE = /^\s*\{\s*[a-z_]+\s*(?::.*)?\}\s*$/im;
/** Words that people use about a song, and rarely in one. */
const ABOUT =
    /\b(?:tab(?:s|bed|lature)?|chords?|frets?|capo|tuning|tuned|strum\w*|pick(?:ed|ing)|finger\w*|riff|solo|intro|verses?|chorus|version|singers?|band|album|guitars?|banjo|mandolin|ukulele|rhythm|notes?|tempo|transcri\w+|arranged|copyright|written|e-?mail|corrections?)\b|\S@\S|https?:/gi;
const NEW_SENTENCE = /[.!?]["')]*\s+\p{Lu}/gu;

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Without the lines and boxes drawn around it. */
const bare = (s: string) => s.replace(/^[\s#*=_~|-]+|[\s#*=_~|-]+$/g, "");

interface Block {
    kind: "tab" | "words" | "note";
    /** The name right above it. */
    name: string;
    /** The name it stands under, also further down. */
    part: string;
    /** Counts the names, to tell two parts with the same one apart. */
    partNo: number;
    lines: string[];
}

export function takeApart(input: string, known: string[] = []): Apart | null {
    const lines = input.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
    // Chords inside the words, and songs that are ChordPro already
    if (/\[ch\]/.test(input) || DIRECTIVE.test(input) || [...input.matchAll(/\[([^\[\]\n]+)\]/g)].some((m) => isChord(m[1].trim()))) {
        return null;
    }
    const blocks: Block[] = [];
    let now = null as Block | null, name = "", part = "", partNo = 0, inTab = false;
    const begin = (kind: Block["kind"]) => {
        blocks.push(now = { kind, name, part, partNo, lines: [] });
        name = "";
        return now;
    };
    // "[Chorus]" with nothing below it means the one before
    const endPart = () => name && sectionType(name) === "chorus" && begin("words");
    for (const [i, raw] of lines.entries()) {
        const line = raw.replace(/^>From\b/, "From").trimEnd(), heading = HEADING.exec(line) ?? PLAIN_HEADING.exec(line), staff = isStaffLine(line, inTab);
        if (!staff && isChordLine(line)) {
            // Chord names over a tab stay with it, all others say that this is a chord sheet
            if (!isStaffLine(lines[i + 1] ?? "")) {
                return null;
            }
            begin("tab").lines.push(line);
            inTab = true;
        } else if (heading) {
            endPart();
            [now, name, inTab] = [null, heading[1].trim(), false];
            [part, partNo] = [name, partNo + 1];
        } else if (!staff && !/[\p{L}\p{N}]/u.test(line)) {
            // Empty, or a line drawn across the page
            if (line) {
                endPart();
                [name, part] = ["", ""];
            }
            [now, inTab] = [null, false];
        } else if (!MAIL.test(line)) {
            const kind = staff ? "tab" : line.startsWith("#") ? "note" : "words";
            (now?.kind === kind ? now : begin(kind)).lines.push(line);
            inTab = staff;
        }
    }
    endPart();
    if (blocks.reduce((n, b) => n + (b.kind === "tab" ? b.lines.length : 0), 0) < 4) {
        return null;
    }
    const marked = tellWords(blocks), words = blocks.filter((b) => b.kind === "words");
    if (words.reduce((n, b) => n + b.lines.length, 0) < 4) {
        return null;
    }

    const said = new Set(known.map(plain).filter(Boolean));
    const notes = blocks.filter((b) => b.kind === "note")
        .map((b) => b.lines.map(bare).filter((l) => l && !said.has(plain(l.replace(/^(?:title|song|artist|performer|band)\s*:/i, "")))).join(" ")).filter(Boolean);
    const sung = words.map((b) => b.lines.map((l) => l.trim()).join("\n")).join("\n\n"), byMarks = marked ? nameParts(sung) : sung;
    return { text: [...blocks.filter((b) => b.kind === "tab").map((b) => withName(b.name, b.lines)), ...byMarks !== sung ? [byMarks] : nameWords(words, input)].join("\n\n"), notes };
}

const withName = (name: string, lines: string[]) => [...name ? [`[${name}]`] : [], ...lines].join("\n");

/** Decides which of the texts are the words of the song. The others become notes. Says whether marks like "1." and "R:" name the parts. */
function tellWords(blocks: Block[]): boolean {
    const texts = blocks.filter((b) => b.kind !== "tab"), seen = new Map<string, number>();
    texts.forEach((b) => new Set(b.lines.map(plain)).forEach((l) => l.length > 8 && seen.set(l, (seen.get(l) ?? 0) + 1)));
    const signs = (b: Block) => {
        // The point of "1." ends no sentence
        const all = b.lines.join("\n").replace(/^\s*\d+[.)]\s+/gm, "");
        return (all.match(ABOUT)?.length ?? 0) + (all.match(NEW_SENTENCE)?.length ?? 0);
    };
    const marks = texts.map((b) => b.kind === "words" && b.lines.length > 0 && !signs(b) ? markedAs(b.lines[0].trim()) : undefined);
    const marked = !texts.some((b) => SUNG.test(b.part)) && (marks.includes("refrain") || marks.filter(Boolean).length > 1);
    const sung: boolean[] = [];
    texts.forEach((b, i) => {
        const n = b.lines.length, length = b.lines.reduce((sum, l) => sum + l.trim().length, 0) / n, before = texts[i - 1];
        // A line that comes back in another verse
        const repeats = b.lines.some((l) => (seen.get(plain(l)) ?? 0) > 1);
        const named = SUNG.test(b.part) && (Boolean(b.name) || sung[i - 1] && before.partNo === b.partNo && !signs(b));
        sung.push(b.kind === "words" && (named || marked && Boolean(marks[i]) || n >= 3 && length <= 55 && signs(b) / n < (repeats ? 0.5 : 0.25)));
    });
    texts.forEach((b, i) => {
        // One or two lines count when they stand between verses
        const between = b.kind === "words" && b.lines.length < 3 && sung[i - 1] && sung[i + 1] && !signs(b);
        b.kind = sung[i] || between ? "words" : "note";
    });
    return marked;
}

/** Verse 1, Verse 2 and so on for parts without a name, and {chorus} for a chorus that comes back word for word. */
function nameWords(words: Block[], input: string): string[] {
    const czech = /[ěščřžůťďň]/i.test(input), VERSE = czech ? "Sloka" : "Verse", CHORUS = czech ? "Refrén" : "Chorus";
    const parts: { name: string; partNo: number; lines: string[] }[] = [];
    for (const b of words) {
        const last = parts.at(-1), lines = b.lines.map((l) => l.trim()), inPart = SUNG.test(b.part);
        if (inPart && last?.partNo === b.partNo) {
            // An empty line inside a verse
            last.lines.push("", ...lines);
        } else {
            parts.push({ name: b.name || (inPart ? b.part : ""), partNo: inPart ? b.partNo : -1, lines });
        }
    }
    const key = (lines: string[]) => plain(lines.join("")), count = new Map<string, number>();
    parts.filter((p) => !p.name).forEach((p) => count.set(key(p.lines), (count.get(key(p.lines)) ?? 0) + 1));
    // Without any names, what comes back is the chorus
    const chorus = parts.some((p) => p.name && sectionType(p.name) === "chorus") ? undefined : [...count].find(([, n]) => n > 1)?.[0];
    let verse = 0, latest = "";
    return parts.flatMap((p) => {
        const said = key(p.lines), name = p.name || (said === chorus ? CHORUS : `${VERSE} ${++verse}`);
        if (sectionType(name) === "chorus") {
            if (!said || said === latest) {
                return latest ? ["{chorus}"] : [];
            }
            latest = said;
        }
        return [withName(name, p.lines)];
    });
}
