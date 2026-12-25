import assert from "node:assert/strict";
import { parseChordPro } from "./chordpro.ts";
import {
    changeText,
    chordsFrom,
    copyChords,
    docBlocks,
    getHead,
    guessKey,
    insertLine,
    insertSong,
    keyChords,
    lineKinds,
    nextName,
    placeByWidth,
    readChord,
    readDoc,
    readPiece,
    samePlace,
    setChordRow,
    setHead,
    takeInTyped,
    takePiece,
    withChords,
    writeDoc,
} from "./song-doc.ts";

const SONG = `{title: Test Song}
{artist: Traditional}
{x_youtube: https://youtu.be/M7lc1UVf-VE}
# Source: https://example.com/song

{comment: Play it slowly}

{start_of_verse: Verse 1}
[G]Down in the [C]valley, the [G]valley so [D]low
[*N.C.]Hang your head [G]over
{end_of_verse}

{start_of_chorus: R}
La [Am7/G]la
{end_of_chorus}

[G] [C] [D]

{start_of_tab}
e|--0--|

B|--1--|
{end_of_tab}
`;

const shown = (doc: ReturnType<typeof readDoc>) => writeDoc(doc).split("\n\n").slice(1).join("\n\n").trim();

Deno.test("a song survives being opened and saved", () => {
    const doc = readDoc(SONG);
    assert.equal(writeDoc(doc), SONG);
    assert.equal(writeDoc(readDoc(writeDoc(doc))), SONG);
    assert.match(doc.text, /^\{comment: Play it slowly\}\n\n\[Verse 1\]\nDown in the valley, the valley so low\n/);
    assert.deepEqual(docBlocks(doc).map((b) => [b.name, b.lines.length]), [["", 1], ["Verse 1", 2], ["R", 1], ["", 1], ["", 3]]);
});

Deno.test("other ways to write a section show the same after saving", () => {
    for (const text of ["{t: A}\n{soc}\n[C]la\n\n[F]la\n{eoc}\nla", "{title: A}\n[C]la\n[F]la\n\n\nla", "{title: A}\n{key: H}\n[H]la [B]la", "{title: A}\n{sov: 1}\nla\n{soc}\nlo"]) {
        assert.deepEqual(parseChordPro(writeDoc(readDoc(text))), parseChordPro(text));
    }
});

Deno.test("chords stay with their letter while the words change", () => {
    const doc = readDoc("{title: A}\n\n[G]Hello my [C]friend [D]\n[Em]again");
    const change = (text: string, caret: number) => shown(changeText(doc, text, caret));
    assert.equal(change("Oh Hello my friend \nagain", 3), "Oh [G]Hello my [C]friend [D]\n[Em]again");
    assert.equal(change("Hello my old friend \nagain", 13), "[G]Hello my old [C]friend [D]\n[Em]again");
    assert.equal(change("Hello my riend \nagain", 9), "[G]Hello my [C]riend [D]\n[Em]again");
    assert.equal(change("Hello my pal \nagain", 12), "[G]Hello my [C]pal [D]\n[Em]again");
    assert.equal(change("again", 0), "[Em]again");
    assert.equal(change("Hello my friend \n\nagain", 17), "[G]Hello my [C]friend [D]\n\n[Em]again");
});

Deno.test("a copied song brings its chords along", () => {
    const doc = readDoc("{title: A}\n\n[G]one\n[C]two");
    const piece = readPiece("[Chorus]\nAm    F\nla la la");
    assert.equal(
        shown(insertSong(doc, 3, 3, { ...piece, text: "\n\n" + piece.text, marks: piece.marks.map((m) => ({ ...m, pos: m.pos + 2 })) })),
        "[G]one\n\n{start_of_chorus: Chorus}\n[Am]la la [F]la\n[C]two\n{end_of_chorus}",
    );
    assert.equal(shown(insertSong(doc, 0, 7, readPiece("[D]three"))), "[D]three");
});

Deno.test("chords above words go by the width of the letters", () => {
    // As in most fonts: a space is half as wide as a letter
    const width = (s: string) => [...s].reduce((w, c) => w + (c === " " ? 1 : 2), 0);
    assert.equal(placeByWidth("G                   C\nDown in the valley", () => width), "[G]Down in the [C]valley");
    assert.equal(placeByWidth("Just words\nand more", () => width), "Just words\nand more");
});

Deno.test("chords typed among the words are taken in", () => {
    const typed = (text: string) => shown(takeInTyped({ head: ["{title: A}"], text, marks: [], types: {} }, (s) => s.length));
    assert.equal(typed("la [Am]la la"), "la [Am]la la");
    assert.equal(typed("G     C\nla la la"), "[G]la la [C]la");
    assert.equal(typed("G C D"), "[G] [C] [D]");
    assert.equal(typed("[Chorus]\nA day"), "{start_of_chorus: Chorus}\nA day\n{end_of_chorus}");
});

Deno.test("chords are read the way people type them", () => {
    const read = (s: string, german = false) => readChord(s, german);
    assert.deepEqual(["am", "g/h", "F#m7", "Asus4", "hello", "", "nc"].map((s) => read(s)), ["Am", "G/B", "F#m7", "Asus4", "", "", "*N.C."]);
    assert.deepEqual(["B", "Hm", "Cis", "Es", "As", "fismi"].map((s) => read(s, true)), ["Bb", "Bm", "C#", "Eb", "Ab", "F#mi"]);
});

Deno.test("the song's own chords are offered first, then those of its key", () => {
    assert.deepEqual(keyChords("G"), ["G", "C", "D", "Em", "Am", "Bm"]);
    assert.deepEqual(keyChords("Em"), ["Em", "G", "Am", "B", "C", "D"]);
    assert.ok(keyChords("").includes("Am"));
    assert.equal(guessKey(readDoc("{title: A}\n{key: Dm}\n[G]la [C]la [D]la [G]la")), "G");
});

Deno.test("chords are copied to the next verse by syllables", () => {
    const doc = readDoc("{title: A}\n\n[G]Down in the [C]valley\n\n[Chorus]\nla\n\nBirds of a feather [D]\nmore");
    const blocks = docBlocks({ ...doc, marks: doc.marks.filter((m) => m.chord !== "D") });
    const from = chordsFrom(blocks, blocks.length - 1);
    assert.equal(from, blocks[0]);
    const plain = { ...doc, marks: doc.marks.filter((m) => m.chord !== "D") };
    assert.match(writeDoc(copyChords(plain, from!, blocks.at(-1)!)), /\[G\]Birds of a \[C\]feather\nmore/);
    assert.equal(chordsFrom(blocks, 0), null);
    // As many words: word for word, whatever the syllables
    const to = "The evening rain is falling low";
    assert.equal(samePlace("The morning train is leaving slow", 21, to), to.indexOf("falling"));
});

Deno.test("title, artist and capo are kept above the song", () => {
    let doc = readDoc("la");
    doc = setHead(setHead(setHead(doc, "capo", "2"), "artist", "Me"), "title", "My {Song}");
    assert.equal(writeDoc(doc), "{title: My  Song}\n{artist: Me}\n{capo: 2}\n\nla\n");
    assert.equal(getHead(setHead(doc, "capo", ""), "capo"), "");
});

Deno.test("a repeated chorus is kept, and named after the chorus", () => {
    const song = "{title: A}\n\n{start_of_chorus: R}\nla\n{end_of_chorus}\n\n{chorus}\n\n{chorus: 2x}\n", doc = readDoc(song);
    assert.equal(writeDoc(doc), song);
    assert.deepEqual(docBlocks(doc).flatMap((b) => b.lines.map((l) => l.text)), ["la", "R", "2x"]);
});

Deno.test("new sections are called what the song calls them", () => {
    const next = (text: string, name: string) => nextName(readDoc(text), name);
    assert.deepEqual(["Verse", "Chorus", "Solo"].map((n) => next("la", n)), ["Verse 1", "Chorus", "Solo"]);
    const song = "{sov: Sloka 1}\nla\n{eov}\n{soc: Refrén 2}\nla\n{eoc}\n{sov: Sloka 2}\nla\n{eov}";
    assert.deepEqual(["Verse", "Chorus"].map((n) => next(song, n)), ["Sloka 3", "Refrén 2"]);
});

const plain = (text: string) => ({ head: [], types: {}, marks: [], text });
Deno.test("a chord alone in brackets is a chord, and a section named like one stays", () => {
    assert.equal(writeDoc(takeInTyped(plain("[Am]\nla"), (t) => t.length)).trim(), "[Am]\nla");
    const named = "{start_of_verse: A}\nla\n{end_of_verse}\n";
    assert.equal(writeDoc(readDoc(named)), named);
});

Deno.test("a line of chords is rewritten", () => {
    const doc = setChordRow(readDoc("[C][G]\n[F]la"), 0, ["C", "G", "Am"]);
    assert.equal(writeDoc(doc), "[C] [G] [Am]\n[F]la\n");
});

Deno.test("the lines of a song are told apart", () => {
    const doc = readDoc("{start_of_verse: One}\n[Am]Words\n{end_of_verse}\n\n{comment: Slowly}\n{start_of_tab}\ne|--0--|\n{end_of_tab}\n[Am] [F]");
    assert.deepEqual(lineKinds(doc), ["name", "words", "words", "code", "tab", "tab", "tab", "words"]);
});

Deno.test("a name or a note goes where the caret is", () => {
    /** The caret is written as "|" */
    const insert = (text: string, line: string) => {
        const at = text.indexOf("|"), made = insertLine(readDoc(text.replace("|", "")), at, line);
        return made.doc.text.slice(0, made.caret) + "|" + made.doc.text.slice(made.caret);
    };
    assert.equal(insert("|", "[Verse 1]"), "[Verse 1]\n|");
    // Behind a verse, a new part starts
    assert.equal(insert("One\nTwo|", "[Chorus]"), "One\nTwo\n\n[Chorus]\n|");
    assert.equal(insert("One|\n\nTwo", "{chorus}"), "One\n\n{chorus}|\n\nTwo");
    // Inside one, the line goes above
    assert.equal(insert("One\nT|wo", "[Chorus]"), "One\n[Chorus]\nT|wo");
    assert.equal(insert("|One\nTwo", "[Verse 1]"), "[Verse 1]\n|One\nTwo");
    assert.equal(insert("One|\n\nTwo", "{comment: }"), "One\n\n{comment: |}\n\nTwo");
    const doc = readDoc("One\n\nTwo");
    assert.equal(insertLine(doc, 4, "[B]").doc.text, "One\n\n[B]\nTwo");
});

Deno.test("chords stay when a line is put in", () => {
    const doc = readDoc("[Am]One [G]two[E]\n[F]Three");
    assert.equal(writeDoc(insertLine(doc, 0, "{comment: }").doc), "{comment: }\n[Am]One [G]two[E]\n[F]Three\n");
    assert.equal(writeDoc(insertLine(readDoc("One [G]two[E]"), 7, "{chorus}").doc), "One [G]two[E]\n\n{chorus}\n");
});

Deno.test("a verse that is cut and pasted takes its chords along", () => {
    const doc = readDoc("{start_of_verse: One}\n[Am]First [G]line[E]\n{end_of_verse}\n\n{start_of_verse: Two}\n[F]Second\n{end_of_verse}\n");
    const { piece, rest } = takePiece(doc, 0, doc.text.indexOf("[Two]"));
    assert.equal(withChords(piece), "[One]\n[Am]First [G]line[E]\n\n".trimEnd());
    assert.equal(writeDoc(rest), "{start_of_verse: Two}\n[F]Second\n{end_of_verse}\n");
    const end = insertSong(rest, rest.text.length, rest.text.length, readDoc("")),
        moved = insertSong(end, end.text.length, end.text.length, { ...piece, text: "\n\n" + piece.text, marks: piece.marks.map((m) => ({ ...m, pos: m.pos + 2 })) });
    assert.equal(writeDoc(moved), "{start_of_verse: Two}\n[F]Second\n{end_of_verse}\n\n{start_of_verse: One}\n[Am]First [G]line[E]\n{end_of_verse}\n");
    // And back where it was
    assert.equal(writeDoc(insertSong(rest, 0, 0, piece)), writeDoc(doc));
});

Deno.test("a chord goes with its own line only", () => {
    const doc = readDoc("[Am]One[G]\n[F]Two");
    assert.equal(withChords(takePiece(doc, 3, 7).piece), "\n[F]Two");
    assert.equal(writeDoc(takePiece(doc, 3, 7).rest), "[Am]One[G]\n");
    assert.equal(withChords(takePiece(doc, 0, 4).piece), "[Am]One[G]");
});

Deno.test("empty lines stay when a song is pasted", () => {
    assert.equal(readPiece("[Verse 1]\nAm\nOne\n\nG\nTwo\n\nThree").text, "[Verse 1]\nOne\n\nTwo\n\nThree");
});
