import assert from "node:assert/strict";
import { songParts } from "./parts.ts";
import { pastedToChordPro, readPasted } from "./paste.ts";

const staff = ["e|--0-1-3-|-0-----|", "B|--1-----|---1---|", "G|--0-----|-----0-|", "D|--2-----|-------|", "A|--3-----|-------|", "E|--------|-------|"].join("\n");
const verse = "[Verse 1]\nG        C\nla la la la la\nD        G\nla la la la la\n";
const read = (text: string) => songParts(pastedToChordPro(readPasted(`Title: Test\nTuning: D A D G B E\n\n${text}`)));
const lines = (parts: ReturnType<typeof read>, kind: string) => parts.sheet.sections.flatMap((s) => s.lines).filter((l) => l.kind === kind);

Deno.test("finds the chords and the tab in one song", () => {
    const parts = read(
        `Short bars = 2/4\n\n[Intro]\n\n${staff}\n\n${verse}\n[Solo]\n| G    | C  G |\n\n[Outro]\nG\nla la\n\n*****************\n\nHere's a solo from a live version\n  G      C\n${staff}\n\n   G\n${staff}\n`,
    );
    assert.equal(parts.chords, true);
    assert.equal(parts.tab?.bars, 6);
    assert.equal(parts.tab?.notes, 30);
    // The live solo is not named after the outro above it
    assert.deepEqual([...parts.tab!.xml.matchAll(/<rehearsal>(.*?)</g)].map((m) => m[1]), ["Intro", "Solo"]);
    // Low D
    assert.match(parts.tab!.xml, /line="1"><tuning-step>D</);
    // The chord names stay above the notes they belong to
    const tab = lines(parts, "tab").map((l) => l.kind === "tab" ? l.text : "");
    assert.ok(tab.includes("  G      C"));
    assert.ok(lines(parts, "comment").some((l) => l.kind === "comment" && /live version/.test(l.text)));
});

Deno.test("tells chords, tabs and plain words apart", () => {
    const kinds = (text: string) => {
        const { chords, tab } = read(text);
        return [chords, !!tab];
    };
    assert.deepEqual(kinds(verse), [true, false]);
    assert.deepEqual(kinds(staff), [false, true]);
    assert.deepEqual(kinds(`[Intro]\nPalm mute\n  Am\n${staff}`), [false, true]);
    assert.deepEqual(kinds("la la la\nla la"), [true, false]);
    // Two notes are a hint inside a chord sheet
    assert.deepEqual(kinds(`${verse}\ne|--0-1-|\nB|------|\nG|------|\nD|------|`), [true, false]);
});

Deno.test("reads tabs without string names and with slides", () => {
    assert.equal(read(staff.replace(/^\w/gm, "")).tab?.notes, 10);
    assert.equal(read(staff.replace("0-1-3-", "0s1v3-")).chords, false);
    assert.equal(read("la-la-la-la-la\nla - la - la - la - la").tab, null);
});

Deno.test("keeps a space between two tabs in one section", () => {
    const tab = lines(read(`[Solo]\n${staff}\n\n${staff}`), "tab");
    assert.equal(tab.length, 13);
    assert.deepEqual(tab[6], { kind: "tab", text: "" });
});
