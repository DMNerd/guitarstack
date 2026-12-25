// Reads a song that was copied from a web page: its title, artist, key, capo and tuning.
import { isChord, isChordLine, type SourceInfo, textToChordPro } from "./chordpro.ts";
import { byName, byStrings } from "./instruments.ts";
import { nameParts } from "./marks.ts";
import { takeApart } from "./mixed.ts";
import { isStaffLine, tabStrings } from "./tab2xml.ts";

export interface Pasted extends SourceInfo {
    /** The song without the lines that only describe it. */
    text: string;
}

const HEADING = /^(.{1,120}?)\s+(?:guitar |bass |ukulele |mandolin )?(?:chords|tabs?)(?:\s*\(?ver(?:sion)?\.? ?\d+\)?)?\s+by\s+(.{1,120})$/i;
/** "Mandolin tab", "tabbed for ukulele" */
const FOR = /\b(?:ukulele|uke|mandolin)\s+(?:tabs?|chords|tuning|version)\b|\b(?:tabbed|arranged|written|chords|tab)\s+for\s+(?:the\s+)?(?:ukulele|uke|mandolin)\b/i;
const PLAIN_TUNING = /^(?:[A-Ga-g][#b]?[\s-]*){4,8}$/;

export function readPasted(input: string): Pasted {
    const lines = input.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split("\n");
    const found: Pasted = { title: "", artist: "", text: "" };
    const body: string[] = [];
    lines.forEach((line, i) => {
        // Descriptions stand at the top. Further down, the same words can be lyrics.
        if (i < 40 && !isStaffLine(line)) {
            const heading = !found.title && HEADING.exec(line.trim());
            if (heading) {
                [found.title, found.artist] = [heading[1].trim(), heading[2].trim()];
                found.instrument ||= byName(heading[0].slice(heading[1].length));
                return;
            }
            const field = /^\s*(title|song|artist|key|capo|tuning|source|instrument|type)\s*[:=]\s*(.+?)\s*$/i.exec(line);
            if (field && readField(found, field[1].toLowerCase(), field[2])) {
                return;
            }
        }
        body.push(line);
    });
    // Spaces at the end of the empty lines don't count
    found.text = body.join("\n").replace(/^(?:[^\S\n]*\n)+/, "").trimEnd();
    readTitleLine(found);
    // Ultimate Guitar has it in the address, and a tab in the names of its strings
    const inAddress = /-(ukulele|mandolin)-(?:[a-z]+-)*\d+\/?$/.exec(found.source ?? "")?.[1];
    const strings = tabStrings(found.text), tuning = (found.tuning ?? "").split(" ");
    found.instrument ||= inAddress || byStrings(tuning) || byStrings(strings);
    // With six strings it is for the guitar, whatever a remark says about other versions
    if (!found.instrument && Math.max(strings.length, tuning.length) < 6) {
        found.instrument = byName(FOR.exec(found.text.split("\n", 40).join("\n"))?.[0] ?? "") || byName(/\((.*)\)/.exec(found.title)?.[1] ?? "");
    }
    return found;
}

/** "Song (Original - Artist)" on a line of its own above the words. */
function readTitleLine(found: Pasted): void {
    const [first, below, ...rest] = found.text.split("\n"), line = first.trim();
    if (found.title || line.length > 80 || below?.trim() || !rest.some((l) => l.trim()) || !/\p{L}/u.test(line) || /[\[\]{}:,;]/.test(line) || isChordLine(line) || nameParts(line) !== line) {
        return;
    }
    const parts = /^([^(]+?)\s*\((.+)$/.exec(line);
    found.title = parts?.[1] ?? line;
    // A closing bracket at the very end belongs to the opening one
    found.note = parts?.[2].replace(/^([^()]*)\)$/, "$1").trim();
    found.text = rest.join("\n").replace(/^(?:[^\S\n]*\n)+/, "");
}

function readField(found: Pasted, name: string, value: string): boolean {
    if (name === "title" || name === "song") {
        found.title ||= value;
    } else if (name === "artist") {
        found.artist ||= value;
    } else if (name === "source" && /^https?:\/\/\S+$/.test(value)) {
        found.source ||= value;
    } else if ((name === "instrument" || name === "type") && byName(value)) {
        found.instrument ||= byName(value);
    } else if (name === "key" && isChord(value)) {
        found.key ||= value;
    } else if (name === "capo") {
        const fret = /\d+/.exec(value);
        found.capo ??= fret ? Math.min(Number(fret[0]), 24) : 0;
    } else if (name === "tuning") {
        const notes = value.replace(/^.*?\bstandard\b\s*/i, "").replace(/^\((.*)\)$/, "$1").trim();
        if (notes && !PLAIN_TUNING.test(notes)) {
            return false;
        }
        if (notes) {
            found.tuning ||= notes.match(/[A-Ga-g][#b]?/g)!.join(" ");
        }
    } else {
        return false;
    }
    return true;
}

export function pastedToChordPro(song: Pasted): string {
    const apart = takeApart(song.text, [song.title, song.artist]);
    if (!apart) {
        return textToChordPro(nameParts(song.text), song);
    }
    const notes = apart.notes.map((n) => `{comment: ${n.replace(/[{}]/g, "")}}\n`).join("");
    return textToChordPro(apart.text, song) + (notes && `\n{start_of_notes: Notes}\n${notes}{end_of_notes}\n`);
}
