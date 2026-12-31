import assert from "node:assert/strict";
import { parseChordPro, songKey, transposeChord } from "./chordpro.ts";
import { type Fretboard, fretboardURL, readTuning, songChords, trackFretboard } from "./fretboard.ts";

const base = "https://fretboard.test";
const link = (what: Fretboard) => fretboardURL(base, what);
const sent = (what: Fretboard) => Object.fromEntries(new URL(link(what)).searchParams);

Deno.test("sends the key as root and scale", () => {
    assert.equal(link({ key: "G" }), `${base}/?v=1&rt=G&sc=major`);
    assert.deepEqual(sent({ key: "F#m" }), { v: "1", rt: "F#", sc: "minor" });
    assert.deepEqual(sent({ key: "Bb" }), { v: "1", rt: "Bb", sc: "major" });
    assert.deepEqual(sent({ key: "Cmaj" }), { v: "1", rt: "C", sc: "major" });
});

Deno.test("moves the root up by the capo and keeps the chord as written", () => {
    assert.equal(link({ key: "Em", capo: 2, chord: "Am" }), `${base}/?v=1&ch=Am&rt=F%23&sc=minor&cp=2`);
    assert.deepEqual(sent({ key: "G", capo: 2 }), { v: "1", rt: "A", sc: "major", cp: "2" });
    assert.deepEqual(sent({ key: "D", capo: 1 }), { v: "1", rt: "Eb", sc: "major", cp: "1" });
});

Deno.test("sends the strings from the highest to the lowest, with their number", () => {
    assert.equal(link({ strings: readTuning("D A D G B E") }), `${base}/?v=1&str=6&tn=E.B.G.D.A.D`);
    assert.deepEqual(sent({ strings: readTuning("E A D G") }), { v: "1", str: "4", tn: "G.D.A.E" });
});

Deno.test("sends slash chords and flats", () => {
    assert.equal(link({ chord: "D/F#" }), `${base}/?v=1&ch=D%2FF%23`);
    assert.equal(sent({ chord: "Bbmaj7" }).ch, "Bbmaj7");
    assert.equal(link({ chord: "C+" }), `${base}/?v=1&ch=C%2B`);
});

Deno.test("sends all chords of a song", () => {
    assert.equal(link({ capo: 3, chords: ["Am", "F#", "D/F#"] }), `${base}/?v=1&chs=Am+F%23+D%2FF%23&cp=3`);
    assert.equal(link({ chords: [] }), "");
});

Deno.test("leaves out what is not known", () => {
    assert.equal(link({}), "");
    assert.equal(link({ strings: ["E", "B", "G"], capo: 0, key: "Gsus4", chord: "N.C." }), "");
    assert.equal(link({ capo: 99 }), "");
    assert.deepEqual(sent({ key: "C7", chord: "C7" }), { v: "1", ch: "C7" });
});

Deno.test("reads tunings from low to high", () => {
    assert.deepEqual(readTuning("D A D G B E (Drop D)"), ["E", "B", "G", "D", "A", "D"]);
    assert.deepEqual(readTuning("D A D G B E"), ["E", "B", "G", "D", "A", "D"]);
    assert.deepEqual(readTuning(" drop  D "), ["E", "B", "G", "D", "A", "D"]);
    assert.deepEqual(readTuning("Standard"), ["E", "B", "G", "D", "A", "E"]);
    assert.deepEqual(readTuning("Eb-Ab-Db-Gb-Bb-Eb"), ["Eb", "Bb", "Gb", "Db", "Ab", "Eb"]);
    assert.deepEqual(readTuning("e a d g b e"), ["E", "B", "G", "D", "A", "E"]);
    assert.deepEqual(readTuning("B E A D G B E"), ["E", "B", "G", "D", "A", "E", "B"]);
    assert.deepEqual(readTuning("E A D G H E"), ["E", "B", "G", "D", "A", "E"]);
    for (const text of ["", "whatever you like", "Drop", "Drop D, capo 2", "D A D", "E A D G B E A D G", "D A D G B X", "Standard, but low"]) {
        assert.deepEqual(readTuning(text), [], text);
    }
});

Deno.test("lists each chord once, in the key that was picked", () => {
    const sheet = parseChordPro("{key: G}\n{start_of_verse}\n[G]la [D/F#]la [(Em)]la [G]la [*N.C.]la\n{end_of_verse}\n[C]la [Em]la");
    assert.deepEqual(songChords(sheet), ["G", "D/F#", "Em", "C"]);
    assert.deepEqual(songChords(sheet, 1), ["Ab", "Eb/G", "Fm", "Db"]);
    assert.deepEqual(songChords(parseChordPro("{title: One}\nla la")), []);
});

Deno.test("uses English names for a sheet with German ones", () => {
    const sheet = parseChordPro("{key: Hm}\n[Hm]la [B]la [F#]la");
    assert.deepEqual(songChords(sheet), ["Bm", "Bb", "F#"]);
    assert.deepEqual(sent({ key: songKey(sheet) }), { v: "1", rt: "B", sc: "minor" });
});

Deno.test("follows a transposed song", () => {
    const key = transposeChord("Am", "2M");
    assert.deepEqual(sent({ key, capo: 3 }), { v: "1", rt: "D", sc: "minor", cp: "3" });
});

Deno.test("reads the strings of a track", () => {
    const track = (program: number, tunings: number[], isPercussion = false, capo = 0) => trackFretboard({ playbackInfo: { program }, staves: [{ isPercussion, capo, stringTuning: { tunings } }] });
    // The order of a Guitar Pro file that is named "Guitar Dropped D Tuning"
    assert.equal(link(track(25, [64, 59, 55, 50, 45, 38], false, 2)), `${base}/?v=1&str=6&tn=E.B.G.D.A.D&cp=2`);
    assert.equal(link(track(33, [43, 38, 33, 28])), `${base}/?v=1&str=4&tn=G.D.A.E`);
    assert.equal(link(track(25, [63, 58, 54, 49, 44, 39])), `${base}/?v=1&str=6&tn=Eb.Bb.Gb.Db.Ab.Eb`);
    assert.deepEqual(track(0, [], true), {});
    assert.deepEqual(track(30, [64, 59, 55, 50, 45, 40], true), {});
    assert.deepEqual(track(10, [64, 59, 55, 50, 45, 40]), {});
    assert.deepEqual(track(25, [64, 59, 55]), {});
    assert.deepEqual(track(25, [64, 59, 55, 50, 45, 40, 35, 30, 25]), {});
});
