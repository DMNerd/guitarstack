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
