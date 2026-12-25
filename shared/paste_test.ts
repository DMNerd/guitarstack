import assert from "node:assert/strict";
import { parseChordPro } from "./chordpro.ts";
import { pastedToChordPro, readPasted } from "./paste.ts";

Deno.test("reads the heading and the facts above a chord sheet", () => {
    const song = readPasted("Test Song Chords by The Nobodies\nSource: https://example.com/x\nTuning: E A D G B E\nKey: Am\nCapo: 2nd fret\n\n[Verse]\nAm      G\nla la   la");
    assert.deepEqual([song.title, song.artist, song.key, song.capo, song.tuning, song.source], ["Test Song", "The Nobodies", "Am", 2, "E A D G B E", "https://example.com/x"]);
    const sheet = parseChordPro(pastedToChordPro(song));
    assert.deepEqual([sheet.title, sheet.capo, sheet.sections.at(-1)?.name], ["Test Song", 2, "Verse"]);
});

Deno.test("leaves lyrics alone and reads no capo", () => {
    const song = readPasted("Capo: none\nTuning: whatever you like\nKey: to my heart\nla la by la");
    assert.equal(song.capo, 0);
    assert.equal(song.title, "");
    assert.match(song.text, /^Tuning: whatever you like\nKey: to my heart\nla la by la$/);
});

Deno.test("tells which instrument a song is for", () => {
    const of = (text: string) => readPasted(text).instrument || "";
    assert.equal(of("Test Song Ukulele Chords by The Nobodies\nC\nla"), "ukulele");
    assert.equal(of("Test Song Chords by The Nobodies\nC\nla"), "");
    assert.equal(of("Source: https://tabs.example.com/tab/nobody/test-song-ukulele-123456\nC\nla"), "ukulele");
    assert.equal(of("Tuning: G D A E\nC\nla"), "mandolin");
    assert.equal(of("Type: Ukulele Chords\nC\nla"), "ukulele");
    assert.equal(of("Test Song\n\nA mandolin tab, by ear\n\nC\nla"), "mandolin");
    assert.equal(of(["E", "A", "D", "G"].map((s) => `${s}|--0--2--3--5--|`).join("\n")), "mandolin");
    assert.equal(of("Tuning: E A D G B E\nI also like the ukulele version.\n\nC\nla"), "");
    assert.equal(of(`There is a ukulele version too.\n\n${["e", "B", "G", "D", "A", "E"].map((s) => `${s}|--0--2--3--5--|`).join("\n")}`), "");
    assert.equal(of("It sounds better with a mandolin.\nC\nla"), "");
    const sheet = parseChordPro(pastedToChordPro(readPasted("Title: Test\nInstrument: Mandolin\n\nC\nla")));
    assert.equal(sheet.instrument, "mandolin");
});
