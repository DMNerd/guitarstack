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

const lines = (who: string) => `${who} walks along the water\n${who} waits beside the door\n${who} looks up at the morning\nAnd ${who} is here no more`;
const names = (text: string) => songParts(read(`Title: Test\n\n${text}`).text).sheet.sections.map((s) => `${s.name}: ${s.lines.length}`);

Deno.test("words under a name stay words, however short they are", () => {
    const song = `${staff}\n\n[Verse 1]\n${lines("John")}\n\nOne more for John\n\n[Chorus]\nSing me a song\nSing it all night\n\n[Chorus]\n\n[Outro]\nGood night`;
    const text = read(`Title: Test\n\n${song}`).text;
    assert.deepEqual(text.match(/^\{(?:start|chorus).*/gm), ["{start_of_verse: Verse 1}", "{start_of_chorus: Chorus}", "{chorus}", "{start_of_verse: Outro}"]);
    assert.match(text, /no more\n\nOne more for John\n\{end_of_verse\}/);
    assert.doesNotMatch(text, /Notes/);
});

Deno.test("names without brackets and marks name the parts too", () => {
    assert.deepEqual(names(`${staff}\n\nVerse 1:\n${lines("John")}\n\nChorus:\n${lines("Mary")}`), ["Verse 1: 4", "Chorus: 4"]);
    const text = read(`Title: Test\n\nPlay the riff twice.\n\n${staff}\n\n1. ${lines("John")}\n\nR: ${lines("Mary")}\n\n2. ${lines("Pete")}\n\nR:`).text;
    assert.deepEqual(text.match(/^\{(?:start|chorus|comment).*/gm), [
        "{start_of_verse: Verse 1}",
        "{start_of_chorus: Chorus}",
        "{start_of_verse: Verse 2}",
        "{chorus}",
        "{start_of_notes: Notes}",
        "{comment: Play the riff twice.}",
    ]);
    assert.doesNotMatch(text, /1\.|R:/);
});

Deno.test("only a chorus comes back as {chorus}", () => {
    const text = takeApart(`${staff}\n\n[Chorus]\n${lines("Mary")}\n\n[Verse 1]\n${lines("John")}\n\n[Verse 2]\n${lines("John")}\n\n[Chorus]\n${lines("Mary")}`)!.text;
    assert.deepEqual(text.match(/^[\[{].*/gm)?.slice(0, 4), ["[Chorus]", "[Verse 1]", "[Verse 2]", "{chorus}"]);
});

Deno.test("chords inside the words and ChordPro are left alone", () => {
    assert.equal(takeApart(`${staff}\n\n[Am]${lines("John")}\n\n${staff}`), null);
    assert.equal(takeApart(`{start_of_tab}\n${staff}\n{end_of_tab}\n\n${lines("John")}`), null);
});

Deno.test("a tab that can't go into the one that plays stays in the song", () => {
    const bass = ["G", "D", "A", "E"].map((s) => `${s}|--7--7--9--9--|`).join("\n"), { tab, text } = read(`Title: Test\n\n${staff}\n\n${staff}\n\n[Bass]\n${bass}\n\n${lines("John")}`);
    assert.equal(tab?.strings, 6);
    assert.ok(text.includes(bass) && !text.includes(staff));
});
