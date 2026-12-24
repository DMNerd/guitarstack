// Reads a song that was copied from a web page: its title, artist, key, capo and tuning.
import { isChord, type SourceInfo, textToChordPro } from "./chordpro.ts";
import { isStaffLine } from "./tab2xml.ts";

export interface Pasted extends SourceInfo {
    /** The song without the lines that only describe it. */
    text: string;
}

const HEADING = /^(.{1,120}?)\s+(?:guitar |bass |ukulele )?(?:chords|tabs?)(?:\s*\(?ver(?:sion)?\.? ?\d+\)?)?\s+by\s+(.{1,120})$/i;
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
                return;
            }
            const field = /^\s*(title|song|artist|key|capo|tuning|source)\s*[:=]\s*(.+?)\s*$/i.exec(line);
            if (field && readField(found, field[1].toLowerCase(), field[2])) {
                return;
            }
        }
        body.push(line);
    });
    found.text = body.join("\n").replace(/^\s*\n/, "").trimEnd();
    return found;
}

function readField(found: Pasted, name: string, value: string): boolean {
    if (name === "title" || name === "song") {
        found.title ||= value;
    } else if (name === "artist") {
        found.artist ||= value;
    } else if (name === "source" && /^https?:\/\/\S+$/.test(value)) {
        found.source ||= value;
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
    return textToChordPro(song.text, song);
}
