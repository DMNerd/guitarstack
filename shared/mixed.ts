// Takes a page apart that has a tab, the words of the song and remarks all in one text, as the older
// tab files do. Pages with chords over the words are left alone: there the tab belongs to its place.
import { isChordLine } from "./chordpro.ts";
import { isStaffLine } from "./tab2xml.ts";

export interface Apart {
    /** The parts of the song with their names, then the tab. */
    text: string;
    /** Everything else, one paragraph each. */
    notes: string[];
}

const HEADING = /^\s*\[([^\[\]]{2,40})\]\s*:?\s*$/;
const MAIL = /^\s*(?:<[^<>\s]+@[^<>\s]+>|(?:date|mailer|x-mailer|message-id|received|reply-to|organization)\s*:.*)\s*$/i;
/** Words that people use about a song, and rarely in one. */
const ABOUT =
    /\b(?:tab(?:s|bed|lature)?|chords?|frets?|capo|tuning|tuned|strum\w*|pick(?:ed|ing)|finger\w*|riff|solo|intro|verses?|chorus|version|songs?|sing(?:er|ers)?|sung|band|album|guitars?|banjo|mandolin|ukulele|rhythm|notes?|tempo|transcri\w+|arranged|copyright|written|e-?mail|corrections?)\b|\S@\S|https?:/gi;
const NEW_SENTENCE = /[.!?]["')]*\s+\p{Lu}/gu;

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Without the lines and boxes drawn around it. */
const bare = (s: string) => s.replace(/^[\s#*=_~|-]+|[\s#*=_~|-]+$/g, "");

type Block = { kind: "tab" | "words" | "note"; name: string; lines: string[] };

export function takeApart(input: string, known: string[] = []): Apart | null {
    const lines = input.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
    if (/\[ch\]/.test(input)) {
        return null;
    }
    const blocks: Block[] = [];
    let now = null as Block | null, name = "", inTab = false;
    for (const [i, raw] of lines.entries()) {
        const line = raw.replace(/^>From\b/, "From").trimEnd(), heading = HEADING.exec(line), staff = isStaffLine(line, inTab);
        if (!staff && isChordLine(line)) {
            // Chord names over a tab stay with it, all others say that this is a chord sheet
            if (!isStaffLine(lines[i + 1] ?? "")) {
                return null;
            }
            blocks.push(now = { kind: "tab", name, lines: [line] });
            [name, inTab] = ["", true];
        } else if (heading) {
            [now, name, inTab] = [null, heading[1].trim(), false];
        } else if (!staff && !/[\p{L}\p{N}]/u.test(line)) {
            // Empty, or a line drawn across the page
            [now, inTab] = [null, false];
        } else if (!MAIL.test(line)) {
            const kind = staff ? "tab" : line.startsWith("#") ? "note" : "words";
            if (now?.kind !== kind) {
                now = { kind, name, lines: [] };
                blocks.push(now);
                name = "";
            }
            now!.lines.push(line);
            inTab = staff;
        }
    }
    if (blocks.reduce((n, b) => n + (b.kind === "tab" ? b.lines.length : 0), 0) < 4) {
        return null;
    }
    tellWords(blocks);
    const words = blocks.filter((b) => b.kind === "words");
    if (words.reduce((n, b) => n + b.lines.length, 0) < 4) {
        return null;
    }

    const said = new Set(known.map(plain).filter(Boolean));
    const notes = blocks.filter((b) => b.kind === "note")
        .map((b) => b.lines.map(bare).filter((l) => l && !said.has(plain(l.replace(/^(?:title|song|artist|performer|band)\s*:/i, "")))).join(" ")).filter(Boolean);
    return { text: [...nameWords(words, input), ...blocks.filter((b) => b.kind === "tab").map(withName)].join("\n\n"), notes };
}

const withName = (b: Block) => [...b.name ? [`[${b.name}]`] : [], ...b.lines].join("\n");

/** Decides which of the texts are the words of the song. The others become notes. */
function tellWords(blocks: Block[]): void {
    const texts = blocks.filter((b) => b.kind !== "tab"), seen = new Map<string, number>();
    texts.forEach((b) => new Set(b.lines.map(plain)).forEach((l) => l.length > 8 && seen.set(l, (seen.get(l) ?? 0) + 1)));
    const signs = (b: Block) => {
        const all = b.lines.join("\n");
        return (all.match(ABOUT)?.length ?? 0) + (all.match(NEW_SENTENCE)?.length ?? 0);
    };
    const sung = texts.map((b) => {
        const n = b.lines.length, length = b.lines.reduce((sum, l) => sum + l.trim().length, 0) / n;
        // A line that comes back in another verse
        const repeats = b.lines.some((l) => (seen.get(plain(l)) ?? 0) > 1);
        return b.kind === "words" && n >= 3 && length <= 55 && signs(b) / n < (repeats ? 0.5 : 0.25);
    });
    texts.forEach((b, i) => {
        // One or two lines count when they stand between verses
        const between = b.kind === "words" && b.lines.length < 3 && sung[i - 1] && sung[i + 1] && !signs(b);
        b.kind = sung[i] || between ? "words" : "note";
    });
}

/** Verse 1, Verse 2 and so on, and {chorus} for a part that comes back word for word. */
function nameWords(words: Block[], input: string): string[] {
    const czech = /[ěščřžůťďň]/i.test(input), VERSE = czech ? "Sloka" : "Verse", CHORUS = czech ? "Refrén" : "Chorus";
    const key = (b: Block) => plain(b.lines.join("")), count = new Map<string, number>();
    words.forEach((b) => count.set(key(b), (count.get(key(b)) ?? 0) + 1));
    const chorus = [...count].find(([, n]) => n > 1)?.[0];
    let verse = 0, started = false;
    return words.map((b) => {
        const isChorus = key(b) === chorus;
        if (isChorus && started) {
            return "{chorus}";
        }
        started ||= isChorus;
        return withName({ ...b, name: b.name || (isChorus ? CHORUS : `${VERSE} ${++verse}`), lines: b.lines.map((l) => l.trim()) });
    });
}
