import assert from "node:assert/strict";
import { takeApart } from "./mixed.ts";
import { songParts } from "./parts.ts";
import { pastedToChordPro, readPasted } from "./paste.ts";
import { readDoc, writeDoc } from "./song-doc.ts";

const staff = ["e|--0-1-3-|-0-----|", "B|--1-----|---1---|", "G|--0-----|-----0-|", "D|--2-----|-1st---|", "A|--3-----|-------|", "E|--------|-------|"].join("\n");
const verse = (place: string) => `Down by the ${place} the little boats go,\nup with the morning and home with the snow,\n>From here to the harbour\nrow, my darling, row.\n`;
const page = `Artist: Nobody
Title: Little Boats

#-------------PLEASE NOTE-------------#
# This file is the author's own work. #
#-------------------------------------#
 <1994.AA1@example.com>
Date: Wed, 23 Feb 94
Title: LITTLE BOATS

This is a song that my friend, a singer
in a band, taught me. Then I made a tab
of it for the guitar.

[INTRO]

${staff}

[MAIN]

${staff}

${staff}
...or so!

Play the INTRO first, then MAIN twice.

--------------------------------------

LITTLE BOATS

# Can be played over C and G too

${verse("river")}
Heave, ho!

${verse("valley")}
#### That is all

Picking pattern:
(slow, then fast,
 then slow)
`;
const read = (text: string) => songParts(pastedToChordPro(readPasted(text)));

Deno.test("takes the words, the tab and the remarks apart", () => {
    const { sheet, chords, tab, text } = read(page), kept = songParts(text);
    assert.equal(sheet.title, "Little Boats");
    assert.equal(chords, true);
    // "1st" between the strings is no note
    assert.equal(tab?.notes, 30);
    assert.deepEqual([...tab!.xml.matchAll(/<rehearsal>(.*?)</g)].map((m) => m[1]), ["INTRO", "MAIN"]);
    assert.deepEqual(kept.sheet.sections.map((s) => [s.type, s.name, s.lines.length]), [["verse", "Verse 1", 4], ["verse", "Verse 2", 1], ["verse", "Verse 3", 4], ["notes", "Notes", 7]]);
    assert.equal(kept.tab, null);
    assert.match(text, /\nFrom here to the harbour\n/);
    assert.match(text, /\{comment: PLEASE NOTE This file is the author's own work\.\}/);
    assert.doesNotMatch(text, /1994|LITTLE BOATS|start_of_tab/);
    // The notes survive the editor
    assert.deepEqual(songParts(writeDoc(readDoc(text))).sheet.sections.at(-1), kept.sheet.sections.at(-1));
});

Deno.test("a part that comes back word for word is the chorus", () => {
    const text = takeApart(`${staff}\n\n${verse("river")}\nRow, row, row\nover the water\nrow till the day\n\n${verse("valley")}\nRow, row, row\nover the water\nrow till the day`)!.text;
    assert.deepEqual(text.match(/^[\[{].*/gm), ["[Verse 1]", "[Chorus]", "[Verse 2]", "{chorus}"]);
});

Deno.test("leaves other songs as they are", () => {
    // Chords over the words: the tab belongs to its place in the song
    const withChords = `G      C\nla la la la\nD      G\nla la la la\n\n${staff}\n`;
    assert.equal(takeApart(withChords), null);
    const { text, tab } = read(`Title: Test\n\n${withChords}`);
    assert.ok(tab && text.includes("{start_of_tab}"));
    // A tab with a few remarks, and words alone
    assert.equal(takeApart(`Palm mute this riff.\nIt is played twice.\n\n${staff}`), null);
    assert.equal(takeApart(verse("river")), null);
    assert.equal(read(`Title: Test\n\n${staff}`).chords, false);
});
