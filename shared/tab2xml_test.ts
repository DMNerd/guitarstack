// Reads the converter's output with alphaTab, the music engine that plays the tabs.
// deno-lint-ignore-file no-explicit-any
import assert from "node:assert/strict";
import { tabToMusicXML as convert } from "./tab2xml.ts";

// alphaTab takes Deno for a browser and stops on missing classes, so it gets the empty ones it asks for
const missing = ["Element", "Document", "HTMLElement", "Window", "NodeList", "DocumentFragment"];
missing.forEach((name) => (globalThis as any)[name] ??= class {});
(globalThis as any).window ??= { devicePixelRatio: 1 };
const alphaTab = await import("@coderline/alphatab");

const guitar = `[Intro]
e|---------0-------|-------------------|
B|-------1---1-----|-1-----------------|
G|-----0-------0---|-0-----------------|
D|---2-----------2-|-2-----------------|
A|-3---------------|-3-----------------|
E|-----------------|-------------------|`;

function play(text: string, info?: any) {
    const out = convert(text, info);
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(out.xml), new alphaTab.Settings());
    const staff = score.tracks[0].staves[0];
    const beats = staff.bars.map((b) => b.voices[0].beats);
    score.masterBars.forEach((bar, i) => assert.equal(beats[i].reduce((a, b) => a + b.playbackDuration, 0), bar.calculateDuration(), `bar ${i + 1} is full`));
    return { out, score, staff, beats, notes: beats.flat().flatMap((b) => b.notes) };
}

Deno.test("keeps every string and fret", () => {
    const { notes, out } = play(guitar);
    assert.equal(out.bars, 2);
    assert.deepEqual(notes.map((n) => `${n.string}/${n.fret}`), ["2/3", "3/2", "4/0", "5/1", "6/0", "5/1", "4/0", "3/2", "5/1", "4/0", "3/2", "2/3"]);
});

Deno.test("spaces even notes evenly", () => {
    const { beats } = play(guitar);
    assert.equal(beats[0].length, 8);
    assert.equal(new Set(beats[0].map((b) => b.playbackDuration)).size, 1);
});

Deno.test("reads bass tabs and two-digit frets", () => {
    const { staff, notes } = play("G|-----------------|\nD|---------12------|\nA|-----10----------|\nE|-0-----------0---|");
    assert.deepEqual([...staff.tuning], [43, 38, 33, 28]);
    assert.deepEqual(notes.map((n) => n.fret), [0, 10, 12, 0]);
});

Deno.test("mandolin, ukulele and banjo tabs sound as high as they should", () => {
    const tab = (strings: string) => strings.split("").map((s) => `${s}|--0--2--3--5--|`).join("\n");
    const of = (strings: string, info = {}) => {
        const { staff, out } = play(tab(strings), info);
        return [[...staff.tuning], /<part-name>(.*?)</.exec(out.xml)![1]];
    };
    assert.deepEqual(of("EADG"), [[76, 69, 62, 55], "Mandolin"]);
    assert.deepEqual(of("AECG"), [[69, 64, 60, 67], "Ukulele"]);
    assert.deepEqual(of("DBGDg"), [[62, 59, 55, 50, 67], "Banjo"]);
    assert.deepEqual(of("GDAE"), [[43, 38, 33, 28], "Bass"]);
    // Without names on the strings, the song has to say it. A lower string is still a mandolin
    assert.deepEqual(of("    ", { instrument: "mandolin" }), [[76, 69, 62, 55], "Mandolin"]);
    assert.deepEqual(of("GDAE", { instrument: "mandolin" }), [[43, 38, 33, 28], "Bass"]);
    assert.deepEqual(of("DADG", { instrument: "mandolin" }), [[74, 69, 62, 55], "Mandolin"]);
});

Deno.test("uses the given tuning", () => {
    assert.equal(play(guitar, { tuning: "D A D G B E (Drop D)" }).staff.tuning.at(-1), 38);
});

Deno.test("repeats a line marked x2", () => {
    assert.equal(play(guitar + " x2").out.bars, 4);
});

Deno.test("escapes titles", () => {
    const { score } = play(guitar, { title: 'Rock & <Roll> "Live"' });
    assert.equal(score.title.replace(/\s/g, " "), 'Rock & <Roll> "Live"');
});

Deno.test("refuses a song without tab lines", () => {
    assert.throws(() => convert("[Verse]\nC       G\nsome words here"), /No tab lines/);
});
