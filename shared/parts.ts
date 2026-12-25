// What a song holds: chords or words to sing from, a tab that can be played, or both.
import { parseChordPro, type Sheet } from "./chordpro.ts";
import { allConverted, tabToMusicXML } from "./tab2xml.ts";

export interface SongParts {
    sheet: Sheet;
    /** Whether there is anything to sing or strum from. */
    chords: boolean;
    tab: { xml: string; bars: number; notes: number; strings: number } | null;
    /** What to keep as the song's text. The tab is left out when it is kept on its own and no chords go with it. */
    text: string;
}

/**
 * The song without its tab, and without the names that stood over nothing else. A tab for another number of
 * strings, such as the bass next to the guitar, didn't make it into the one that plays, so it stays.
 */
function withoutTab(content: string, strings: number): string {
    return content.replace(/^\s*\{(?:start_of_tab|sot)\b.*\}\s*$([^]*?)^\s*\{(?:end_of_tab|eot)\}\s*$\n?/gim, (block, lines) => allConverted(lines, strings) ? "" : block)
        .replace(/^\{start_of_(\w+).*\}\n\s*\{end_of_\1\}\n?/gm, "").replace(/\n{3,}/g, "\n\n");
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
            const { xml, bars, notes, strings } = tabToMusicXML(text.join("\n"), sheet);
            // A few notes in a chord sheet are a hint, not something to play along with
            tab = notes >= 8 || !chordLines ? { xml, bars, notes, strings } : null;
        } catch {
            // The tab lines stay readable in the sheet
        }
    }
    // A tab may carry a few remarks, but a text of some length is worth keeping
    const chords = !tab || chordLines > 0 || wordLines >= 4;
    return { sheet, chords, tab, text: tab && chords && !chordLines ? withoutTab(content, tab.strings) : content };
}
