// Songs written with "1." and "R:" before the verses and the refrain, as in songbooks: finds the parts by those marks.
import { isChordLine } from "./chordpro.ts";
import { isStaffLine } from "./tab2xml.ts";

const REFRAIN = "[Rr]ef(?:r(?:[ée]n|ain)?)?|REF(?:R(?:[ÉE]N|AIN)?)?|[Cc]horus|CHORUS";
const VERSE_MARK = /^(\d{1,2})[.)](?:\s+|$)/;
/** "R:", "Ref.", "(Refrén)" */
const REFRAIN_MARK = new RegExp(`^(?:\\((?:R|${REFRAIN}) ?(\\d?)[.:]*\\)[.:]*|R(\\d?)[.]?:|(?:${REFRAIN}) ?(\\d?)[.:]+)(?:\\s+|$)`);
/** Without a colon it is a mark only when nothing else but "2x" is on the line. */
const REFRAIN_ALONE = new RegExp(`^(?:${REFRAIN})( \\d)?(?=\\s*(?:$|\\(?(?:\\d+\\s?[x×]|[x×]\\s?\\d+)))`);
const AT_THE_END = new RegExp(`^(.*\\S)\\s{2,}(R:|(?:${REFRAIN})[.:]?|\\((?:R|${REFRAIN})[.:]?\\))\\s*$`);
const COUNT = /^\(?(\d+\s?[x×]|[x×]\s?\d+)\)?$/i;
const NAME = /^(?:intro|outro|bridge|interlude|solo|sólo|předehra|mezihra|dohra)\s*:?$/i;
export const isCzech = (text: string) => /[ěščřžůťďň]|\bSloka\b/i.test(text);
/** Chords that stand in the line already, before the mark. */
const CHORDS_BEFORE = /^\s*(?:\[[^\[\]]*\]\s*)*/;

interface Mark {
    kind: "verse" | "refrain";
    number: string;
    /** How much of the line the mark takes, with the spaces before and behind it. */
    width: number;
    /** The line without the mark. */
    rest: string;
    colon: boolean;
}

function markOf(line: string): Mark | null {
    const before = CHORDS_BEFORE.exec(line)![0], text = line.slice(before.length), verse = VERSE_MARK.exec(text), refrain = REFRAIN_MARK.exec(text) ?? REFRAIN_ALONE.exec(text);
    const m = verse ?? refrain;
    return m && {
        kind: verse ? "verse" : "refrain",
        number: m.slice(1).find(Boolean)?.trim() ?? "",
        width: before.length + m[0].length,
        rest: before.trim() + text.slice(m[0].length),
        colon: m[0].includes(":"),
    };
}

/** What a line is marked as: "1. First words" is a verse, "R:" a refrain. */
export const markedAs = (line: string) => markOf(line)?.kind;

/** What stands behind a refrain that is only hinted at: nothing in "(Ref.)", "2x" in "R: 2x". Null for any other line. */
export function refrainHint(line: string): string | null {
    const mark = markOf(line), rest = mark?.rest.trim() ?? "";
    return mark?.kind !== "refrain" || mark.number ? null : rest ? COUNT.exec(rest)?.[1].replace(/\s/g, "") ?? null : "";
}

const plain = (line: string) => line.replace(/\[[^\[\]]*\]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const indent = (line: string) => line.length - line.trimStart().length;

/** Moves the chords of a line to the left. Those that stood over the mark go to the start. */
function moveLeft(chords: string, by: number): string {
    let out = "";
    for (const m of chords.matchAll(/\S+/g)) {
        out = (out && out + " ").padEnd(m.index - by) + m[0];
    }
    return out;
}

/** The lines of a part without its mark, and without the space that made room for the mark. */
function withoutMark(lines: string[], at: number, mark: Mark, isStart: boolean): string[] {
    const others = lines.filter((_, i) => i > at), room = Math.min(mark.width, ...others.map(indent));
    return lines.map((line, i) => {
        if (i > at) {
            return line.slice(room);
        }
        // Copying often starts at the first letter, so the space before the very first chord is lost
        const cut = isStart && indent(line) === 0 && others.length > 0 && room > 0;
        return i === at ? mark.rest : moveLeft(line, cut ? mark.width - room : mark.width);
    }).filter((line) => line.trim());
}

/**
 * Gives the parts of a song names, as in [Verse 1] and [Chorus], and turns a refrain that is only
 * hinted at ("R: First words...") into {chorus}. A text without such marks stays as it is.
 */
export function nameParts(input: string): string {
    const all = input.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").replace(/\t/g, "    ").split("\n");
    if (all.some((l) => /^\s*(?:\{.*\}|\[[^\[\]]{3,40}\])\s*$/.test(l) && !isChordLine(l.replace(/[\[\]]/g, " ")))) {
        return input;
    }
    // "... the last words   REF"
    const lines = all.flatMap((l) => {
        const m = AT_THE_END.exec(l);
        return m ? [m[1], "", m[2], ""] : [l];
    });
    const numbers = lines.map(markOf).filter((m) => m?.kind === "verse").map((m) => Number(m!.number));
    const inOrder = numbers.every((n, i) => !i || n > numbers[i - 1]);
    const mark = (line: string) => {
        const m = markOf(line);
        return m?.kind === "verse" && !inOrder ? null : m;
    };
    if (!lines.some(mark)) {
        return input;
    }

    const parts: string[][] = [[]];
    lines.forEach((line, i) => {
        const now = parts.at(-1)!, before = now.at(-1);
        if (!line.trim()) {
            if (now.length) {
                parts.push([]);
            }
        } else if (mark(line) && now.length && !(now.length === 1 && isChordLine(before!))) {
            parts.push([...(isChordLine(before!) ? [now.pop()!] : []), line]);
        } else {
            now.push(line);
        }
    });

    const czech = isCzech(input), [VERSE, CHORUS, BETWEEN] = czech ? ["Sloka", "Refrén", "Mezihra"] : ["Verse", "Chorus", "Interlude"];
    const out: string[] = [], known = new Map<string, string>();
    let last: "" | "numbered" | "verse" | "refrain" = "", latest = "";
    const firstWords = (part: string[]) => plain(part.find((l) => !isChordLine(l)) ?? "");
    parts.forEach((part, n) => {
        if (!part.length) {
            return;
        }
        if (out.length) {
            out.push("");
        }
        const at = part.findIndex((l) => !isChordLine(l)), m = at >= 0 && at < 2 && !part.some((l) => isStaffLine(l)) ? mark(part[at]) : null;
        if (!m) {
            const words = at >= 0 && !part.some((l) => isStaffLine(l));
            if (words && NAME.test(part[0].trim())) {
                out.push(`[${part[0].trim().replace(/\s*:$/, "")}]`, ...part.slice(1));
                last = "verse";
                return;
            }
            // More words after a numbered verse still belong to it
            if (words && last !== "numbered") {
                out.push(`[${VERSE}]`);
                last = "verse";
            } else if (!words && last === "refrain") {
                out.push(`[${BETWEEN}]`);
                last = "verse";
            }
            out.push(...part);
            return;
        }
        const own = withoutMark(part, at, m, n === 0);
        if (m.kind === "verse") {
            out.push(`[${VERSE} ${m.number}]`, ...own);
            last = "numbered";
            return;
        }
        const name = m.number ? `${CHORUS} ${m.number}` : CHORUS, said = own.join(" ").trim(), count = COUNT.exec(said)?.[1];
        const hint = own.length === 1 && at === 0 && (/(?:\.\.+|…|\batd\.?)\s*$/.test(said) || known.get(name)?.startsWith(plain(said)));
        if (known.has(name) && latest === name && (!said || count || hint)) {
            out.push(count ? `{chorus: ${name} ${count.replace(/\s/g, "")}}` : "{chorus}");
        } else if (known.has(name) && latest === name && !m.colon && at === 0 && !m.rest.trim()) {
            // "REF" with the next verse right below it
            out.push("{chorus}", "", `[${VERSE}]`, ...own);
            last = "verse";
            return;
        } else {
            out.push(`[${name}]`, ...own);
            if (said) {
                known.set(name, firstWords(own));
                latest = name;
            }
        }
        last = "refrain";
    });
    return out.join("\n");
}
