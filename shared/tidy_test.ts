import assert from "node:assert/strict";
import { readDoc, writeDoc } from "./song-doc.ts";
import { tidy } from "./tidy.ts";

const run = (text: string) => {
    const { doc, done } = tidy(readDoc(text));
    // A second time there is nothing left to do
    assert.deepEqual(tidy(doc).done, []);
    assert.deepEqual(tidy(readDoc(writeDoc(doc))).done, []);
    return { text: writeDoc(doc).trim(), done };
};

Deno.test("parts get names, and a chorus that comes again is only named", () => {
    const { text, done } = run(
        "[C]One little boat\non the water\n\n[G]Row, row\nover the river\n\nTwo little birds\non the shore\n\n[G]Row, row\nover the river!\n\nThree little stars\nin the sky\n\nRow, row\nover the river",
    );
    assert.equal(
        text,
        "{start_of_verse: Verse 1}\n[C]One little boat\non the water\n{end_of_verse}\n\n{start_of_chorus: Chorus}\n[G]Row, row\nover the river\n{end_of_chorus}\n\n{start_of_verse: Verse 2}\nTwo little birds\non the shore\n{end_of_verse}\n\n{chorus}\n\n{start_of_verse: Verse 3}\nThree little stars\nin the sky\n{end_of_verse}\n\n{chorus}",
    );
    assert.deepEqual(done, ["named 6 parts", "shortened 2 repeated choruses"]);
});

Deno.test("the first verse sung again at the end is no chorus, and keeps its number", () => {
    const { text } = run("One\nboat\n\nTwo\nbirds\n\nOne\nboat");
    assert.deepEqual([...text.matchAll(/start_of_\w+: ([^}]+)/g)].map((m) => m[1]), ["Verse 1", "Verse 2", "Verse 1"]);
});

Deno.test("marks before the parts become names, also below a remark", () => {
    const { text } = run("{comment: Slowly}\n\n1. [D]Šla lodička\npo vodě\n\nR: [G]Ráno, ráno\nuž je den\n\n2. Tři hvězdy\nna nebi\n\nR:");
    assert.equal(
        text,
        "{comment: Slowly}\n\n{start_of_verse: Sloka 1}\n[D]Šla lodička\npo vodě\n{end_of_verse}\n\n{start_of_chorus: Refrén}\n[G]Ráno, ráno\nuž je den\n{end_of_chorus}\n\n{start_of_verse: Sloka 2}\nTři hvězdy\nna nebi\n{end_of_verse}\n\n{chorus}",
    );
});

Deno.test("names that are there stay, and so do other words or chords", () => {
    const song =
        "{start_of_verse: Verse 1}\n[C]la la\n{end_of_verse}\n\nmore of it\nand more\n\n{start_of_chorus: R}\n[G]lo lo\n{end_of_chorus}\n\n{start_of_chorus: R}\n[D]lo lo\n{end_of_chorus}\n\n{start_of_chorus: R}\nlo li\n{end_of_chorus}";
    assert.deepEqual(run(song), { text: song, done: [] });
    for (const alone of ["la la\nla", "[C] [G]\n\nla la\nla", "{start_of_tab}\ne|--0--|\n\nB|--1--|\n{end_of_tab}\n\n{comment: Slowly}"]) {
        assert.deepEqual(run(alone).done, []);
    }
});

Deno.test("a chorus without its words is the one from before", () => {
    const doc = tidy({ ...readDoc(""), text: "[Chorus]\n\nlo lo\nlo\n\nla la\nla\n\n[Chorus]\n\nli li\nli" }).doc;
    assert.equal(doc.text, "[Chorus]\nlo lo\nlo\n\n[Verse 1]\nla la\nla\n\n{chorus}\n\n[Verse 2]\nli li\nli");
    assert.equal(
        tidy({ ...readDoc(""), text: "[Ref]\nlo lo\n\nla la\nla\n\n(Ref.)\n\nli li\nli\n\nR: 2x" }).doc.text,
        "[Ref]\nlo lo\n\n[Verse 1]\nla la\nla\n\n{chorus}\n\n[Verse 2]\nli li\nli\n\n{chorus: Ref 2x}",
    );
    // Nobody sings below a solo
    assert.match(tidy({ ...readDoc(""), text: "[Solo]\n\nla la\nla\n\nli li\nli" }).doc.text, /^\[Solo\]\n\n\[Verse 1\]\nla la/);
});

Deno.test("needless spaces and empty lines go, and the chords stay in place", () => {
    const { text, done } = run("{title: A}\n\n\n  Down   in the   [G]valley   \n\n\n\n[C]so[D]   low [E]  [F]\n\n[C][G]   [Am]");
    assert.equal(text, "{title: A}\n\nDown in the [G]valley\n\n[C]so[D] low [E] [F]\n\n[C] [G] [Am]");
    assert.deepEqual(done, ["took out needless spaces and lines"]);
    assert.equal(run("la  [G]  [C]  la").text, "la[G] [C] la");
});

Deno.test("chords are written the way the song mostly writes them", () => {
    assert.deepEqual(run("{key: Amin}\n\n{define: A- frets 0 0 2 2 1 0}\n[Ami]la [Dmi7]la [Gmi]la [Em]la [A-]la [Cmaj7]la [CM7]la [em]la [*Ami]la"), {
        text: "{key: Ami}\n\n{define: Ami frets 0 0 2 2 1 0}\n[Ami]la [Dmi7]la [Gmi]la [Emi]la [Ami]la [Cmaj7]la [Cmaj7]la [Emi]la [*Ami]la",
        done: ["rewrote 4 chords"],
    });
    assert.deepEqual(run("[Am]la [Gmaj7]la [Bdim]la [G/B]la [Am7b5]la").done, []);
});
