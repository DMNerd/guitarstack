import assert from "node:assert/strict";
import { parseChordPro } from "./chordpro.ts";
import { nameParts } from "./marks.ts";
import { pastedToChordPro, readPasted } from "./paste.ts";

const NUMBERED = `D           G
1. One little boat on the water,
   A7            D
   two little birds on the shore.

   G         D
R: Row, row, over the river,
   A7        D
   row till the morning is near.

   D           G
2. Three little stars in the evening,
   A7            D
   four little waves at the door.

R: Row, row...

3. Nobody knows where it ends.

R:`;

/** Each part as "name: its lines", with ↻ for a refrain that is repeated. */
const partsOf = (text: string) =>
    parseChordPro(pastedToChordPro(readPasted(text))).sections.filter((s) => s.lines.length).map((s) =>
        `${s.name}: ${s.lines.map((l) => l.kind === "chorus" ? "↻" + l.lines.length : l.kind).join(" ")}`
    );

Deno.test("numbers and R: become verses and the refrain", () => {
    assert.deepEqual(partsOf(NUMBERED), ["Verse 1: words words", "Chorus: words words", "Verse 2: words words", ": ↻2", "Verse 3: words", ": ↻2"]);
    const out = pastedToChordPro(readPasted(NUMBERED));
    // The space before the first chord was lost when copying, and still each chord is at the same letter
    assert.match(out, /^\[D\]One little b\[G\]oat on the water,$/m);
    assert.match(out, /^\[D\]Three little\[G\] stars in the evening,$/m);
    assert.match(out, /^\[G\]Row, row, \[D\]over the river,$/m);
});

Deno.test("a refrain with its mark on a line of its own, or behind the last words", () => {
    const text = "Boat (Old Boat - Nobody)\n\nG\nOne little boat\n\nREF:\nC\nRow, row\nG\ntill the morning\n\nTwo little birds\non the shore\n\nREF\n\nThree little stars   REF\nFour\n\nREF 2x";
    assert.deepEqual(partsOf(text), [": comment", "Verse: words", "Chorus: words words", "Verse: words words", ": ↻2", "Verse: words", ": ↻2", "Verse: words", ": ↻2"]);
    const song = readPasted(text);
    assert.deepEqual([song.title, song.artist, song.note], ["Boat", "", "Old Boat - Nobody"]);
    assert.match(pastedToChordPro(song), /^\{chorus: Chorus 2x\}$/m);
});

Deno.test("Czech songs get Czech names", () => {
    assert.match(
        nameParts("1. Loď pluje dál\n\nRef.: Hej, hej, řeko\n\n2. Pták letí výš\n\nRef.: Hej, hej..."),
        /^\[Sloka 1\]\nLoď pluje dál\n\n\[Refrén\]\nHej, hej, řeko\n\n\[Sloka 2\]\nPták letí výš\n\n\{chorus\}$/,
    );
});

Deno.test("two refrains stay apart", () => {
    assert.equal(nameParts("R1: Row\n\nR2: Fly\n\nR2:\n\nR1: Row"), "[Chorus 1]\nRow\n\n[Chorus 2]\nFly\n\n{chorus}\n\n[Chorus 1]\nRow");
});

Deno.test("chords that stand in the words already stay there", () => {
    assert.equal(nameParts("[D]1. One [G]boat\n   [A]two\n\nR: [G]Row"), "[Verse 1]\n[D]One [G]boat\n[A]two\n\n[Chorus]\n[G]Row");
});

Deno.test("text without such marks stays as it is", () => {
    for (
        const text of [
            "Am      G\nla la   la\n\nReferences to rain",
            "[Verse 1]\n1. la\n\n[Chorus]\nR: la",
            "{title: A}\n1. la",
            "7. la\n3. lo",
            "Refrain from talking\nRock on: la",
            "e|--1.--3--|\nB|--1-----|",
        ]
    ) {
        assert.equal(nameParts(text), text);
    }
});

Deno.test("only a line of its own at the top is the title", () => {
    const title = (text: string) => readPasted(text).title;
    assert.deepEqual(["Boat\n\nla la", "Boat\nla la", "G  C\n\nla la", "la la, lo\n\nla", "1. la\n\nla", "Boat"].map(title), ["Boat", "", "", "", "", ""]);
    assert.equal(readPasted("Test Chords by Nobody\nBoat\n\nla").title, "Test");
});
