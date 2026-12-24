// What a song holds: chords or words to sing from, a tab that can be played, or both.
import { parseChordPro, type Sheet } from "./chordpro.ts";
import { tabToMusicXML } from "./tab2xml.ts";

export interface SongParts {
    sheet: Sheet;
    /** Whether there is anything to sing or strum from. */
    chords: boolean;
    tab: { xml: string; bars: number; notes: number } | null;
}

export function songParts(content: string): SongParts {
    const sheet = parseChordPro(content), text: string[] = [];
    let chordLines = 0, wordLines = 0;
    for (const section of sheet.sections) {
        text.push(section.name ? `[${section.name}]` : "");
        for (const line of section.lines) {
            if (line.kind === "words") {
                wordLines++;
                chordLines += line.chords ? 1 : 0;
                text.push(line.words.flat().map((p) => p.text).join("") || ".");
            } else {
                text.push(line.text);
            }
        }
    }
    let tab: SongParts["tab"] = null;
    if (sheet.sections.some((s) => s.lines.some((l) => l.kind === "tab"))) {
        try {
            const { xml, bars, notes } = tabToMusicXML(text.join("\n"), sheet);
            // A few notes in a chord sheet are a hint, not something to play along with
            tab = notes >= 8 || !chordLines ? { xml, bars, notes } : null;
        } catch {
            // The tab lines stay readable in the sheet
        }
    }
    // A tab may carry a few remarks, but a text of some length is worth keeping
    return { sheet, chords: !tab || chordLines > 0 || wordLines >= 4, tab };
}
