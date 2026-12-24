import assert from "node:assert/strict";
import { fromGerman, isChord, keyInterval, parseChordPro, songKey, textToChordPro, toGerman, toWords, transposeChord } from "./chordpro.ts";

const info = { title: "Test song", artist: "Nobody" };
const body = (text: string) => textToChordPro(text, info).split("\n\n").slice(1).join("\n\n").trim();

Deno.test("tells chords from words", () => {
    for (const c of ["Am", "G7", "F#m7b5", "C/E", "Dsus4", "Bbmaj7", "Dmi", "Hmi7", "(Am)"]) {
        assert.ok(isChord(c), c);
    }
    for (const w of ["Dad", "Bad", "Hello", "I", ""]) {
        assert.ok(!isChord(w), w);
    }
});

Deno.test("transposes with bass notes and the key's own spelling", () => {
    const move = (key: string, steps: number, ...chords: string[]) => chords.map((c) => transposeChord(c, keyInterval(key, steps)));
    assert.deepEqual(move("C", 2, "C/E", "Am7", "G"), ["D/F#", "Bm7", "A"]);
    assert.deepEqual(move("D", 1, "D/F#", "F#m", "A7"), ["Eb/G", "Gm", "Bb7"]);
    assert.deepEqual(move("Am", -2, "Am", "E7", "Fmaj7"), ["Gm", "D7", "Ebmaj7"]);
    assert.deepEqual(move("G", 12, "G", "N.C."), ["G", "N.C."]);
    assert.deepEqual(move("", 3, "G"), ["G"]);
    for (let steps = -11; steps <= 11; steps++) {
        assert.ok(move("E", steps, "E", "G#m", "B7", "D#dim").every((c) => isChord(c) && !/##|bb/.test(c)), String(steps));
    }
});

Deno.test("reads and writes Czech note names", () => {
    assert.deepEqual(["H7", "Bmaj7", "Hmi/F#", "C#m", "D"].map(fromGerman), ["B7", "Bbmaj7", "Bmi/F#", "C#m", "D"]);
    assert.deepEqual(["B7", "Bbmaj7", "F#m/C#", "Eb"].map(toGerman), ["H7", "Bmaj7", "Fism/Cis", "Es"]);
    const chords = (text: string) => parseChordPro(text).sections[0].lines.flatMap((l) => l.kind === "words" ? l.words.flat().map((p) => p.chord) : []);
    assert.deepEqual(chords("[H]a [B]b [Em]c"), ["B", "Bb", "Em"]);
    assert.deepEqual(chords("[B]a [Em]b"), ["B", "Em"]);
});

Deno.test("puts chords into the lyric line below", () => {
    assert.equal(body("[Verse]\n[ch]Am[/ch]     [ch]G[/ch]\nwords here now"), "{start_of_verse: Verse}\n[Am]words h[G]ere now\n{end_of_verse}");
    assert.equal(body("Am     G\nwords here now"), "[Am]words h[G]ere now");
});

Deno.test("keeps chord-only lines, markers and tab lines", () => {
    assert.equal(body("[Intro]\n[ch]G[/ch]* [ch]D[/ch] x2"), "{start_of_verse: Intro}\n[G][**] [D] [*x2]\n{end_of_verse}");
    assert.equal(body("[Solo]\ne|--0--2--|\nB|--1--3--|"), "{start_of_verse: Solo}\n{start_of_tab}\ne|--0--2--|\nB|--1--3--|\n{end_of_tab}\n{end_of_verse}");
});

Deno.test("a title cannot add its own directives", () => {
    assert.match(textToChordPro("la", { title: "A}\n{artist: B", artist: "C" }), /^\{title: A {2,}artist: B\}\n\{artist: C\}/);
});

Deno.test("reads the header, sections and source", () => {
    const s = parseChordPro("{t: One}\n{st: Two}\n{capo: 3}\n# Source: https://example.com/x\n\n{soc}\n[Am]la\n{eoc}\n\n[C]end");
    assert.deepEqual([s.title, s.artist, s.capo, s.source], ["One", "Two", 3, "https://example.com/x"]);
    assert.deepEqual(s.sections.map((x) => [x.type, x.name, x.lines.length]), [["chorus", "Chorus", 1], ["", "", 1]]);
    assert.equal(songKey(s), "Am");
});

Deno.test("keeps a word together when a chord falls inside it", () => {
    assert.equal(toWords("lid v[C] blahy klid").flat().find((p) => p.chord)?.text, "blahy ");
    const words = toWords("A[G]mazing [C]day");
    assert.deepEqual(words.map((w) => w.map((p) => [p.chord, p.text])), [[["", "A"], ["G", "mazing "]], [["C", "day"]]]);
});

Deno.test("text survives a round trip", () => {
    const line = "one [Am]two th[G]ree [*x2] four";
    assert.equal(toWords(line).flat().map((p) => (p.chord ? `[${p.chord}]` : p.note ? `[*${p.note}]` : "") + p.text).join(""), line);
});

Deno.test("a repeated chorus has the name and the lines of the chorus", () => {
    const s = parseChordPro("{title: A}\n{chorus}\n\n{start_of_chorus: Refrén}\n[H]la\n{end_of_chorus}\n\nla\n\n{chorus}\n{chorus: 3x Refrén}");
    const repeats = s.sections.flatMap((x) => x.lines).filter((l) => l.kind === "chorus");
    assert.deepEqual(repeats.map((l) => [l.text, l.lines.length]), [["Refrén", 1], ["Refrén", 1], ["3x Refrén", 1]]);
    const [line] = repeats[1].lines;
    assert.ok(line.kind === "words" && line.words[0][0].chord === "B");
    const none = parseChordPro("{chorus}").sections[0].lines[0];
    assert.ok(none.kind === "chorus" && none.text === "Chorus" && !none.lines.length);
});

Deno.test("guesses the key from all the chords", () => {
    const key = (chords: string, head = "") => songKey(parseChordPro(head + chords.split(" ").map((c) => `[${c}]la`).join(" ")));
    assert.equal(key("Dm Bb F C Dm Bb F C"), "F");
    assert.equal(key("Em C G D Em C G D Em"), "Em");
    assert.equal(key("Am Dm E7 Am"), "Am");
    assert.equal(key("A7 D7 A7 E7 D7 A7"), "A");
    assert.equal(key("F# B C# F#"), "F#");
    assert.equal(key("Gb Cb Db Gb"), "Gb");
    assert.equal(key("Hmi G D A Hmi"), "Bm");
    assert.deepEqual([key("G C"), key("(Am) (F)"), key("la")], ["G", "Am", ""]);
    assert.equal(key("Dm Bb F C", "{key: Dm}\n"), "Dm");
});
