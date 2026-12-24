// Reads the converter's output with alphaTab, the music engine inside It's MyTabs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import * as alphaTab from "@coderline/alphatab";

const convert = createRequire(import.meta.url)("../gateway/bridge/tab2xml.js");
const guitar = `[Intro]
e|---------0-------|-------------------|
B|-------1---1-----|-1-----------------|
G|-----0-------0---|-0-----------------|
D|---2-----------2-|-2-----------------|
A|-3---------------|-3-----------------|
E|-----------------|-------------------|`;

function play(text, info) {
  const out = convert(text, info);
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(out.xml), new alphaTab.Settings());
  const staff = score.tracks[0].staves[0];
  const beats = staff.bars.map(b => b.voices[0].beats);
  score.masterBars.forEach((bar, i) => assert.equal(beats[i].reduce((a, b) => a + b.playbackDuration, 0), bar.calculateDuration(), `bar ${i + 1} is full`));
  return { out, score, staff, beats, notes: beats.flat().flatMap(b => b.notes) };
}

test("keeps every string and fret", () => {
  const { notes, out } = play(guitar);
  assert.equal(out.bars, 2);
  assert.deepEqual(notes.map(n => `${n.string}/${n.fret}`), ["2/3", "3/2", "4/0", "5/1", "6/0", "5/1", "4/0", "3/2", "5/1", "4/0", "3/2", "2/3"]);
});

test("spaces even notes evenly", () => {
  const { beats } = play(guitar);
  assert.equal(beats[0].length, 8);
  assert.equal(new Set(beats[0].map(b => b.playbackDuration)).size, 1);
});

test("reads bass tabs and two-digit frets", () => {
  const { staff, notes } = play("G|-----------------|\nD|---------12------|\nA|-----10----------|\nE|-0-----------0---|");
  assert.deepEqual([...staff.tuning], [43, 38, 33, 28]);
  assert.deepEqual(notes.map(n => n.fret), [0, 10, 12, 0]);
});

test("uses the given tuning", () => {
  assert.equal(play(guitar, { tuning: "D A D G B E (Drop D)" }).staff.tuning.at(-1), 38);
});

test("repeats a line marked x2", () => {
  assert.equal(play(guitar + " x2").out.bars, 4);
});

test("escapes titles", () => {
  const { score } = play(guitar, { title: 'Rock & <Roll> "Live"' });
  assert.equal(score.title.replace(/\s/g, " "), 'Rock & <Roll> "Live"');
});

test("refuses a song without tab lines", () => {
  assert.throws(() => convert("[Verse]\nC       G\nsome words here"), /No tab lines/);
});
