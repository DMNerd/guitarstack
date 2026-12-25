import assert from "node:assert/strict";
import { parseChordPro } from "./chordpro.ts";
import { fitsShapes, inWords, readShape, type ShapeBook, shapesFor, toChart } from "./shapes.ts";

const shape = (frets: number[], fingers: number[], baseFret = 1) => ({ frets, fingers, baseFret });
const F = shape([1, 3, 3, 2, 1, 1], [1, 3, 4, 2, 1, 1]);
const book: ShapeBook = {
    chords: {
        C: [{ suffix: "major", positions: [shape([-1, 3, 2, 0, 1, 0], [0, 3, 2, 0, 1, 0]), shape([-1, 3, 2, 0, 2, 0], [0, 3, 1, 0, 2, 0])] }],
        D: [{ suffix: "/F#", positions: [shape([2, -1, 0, 2, 3, 2], [1, 0, 0, 2, 4, 3]), shape([-1, -1, 0, 2, 3, 2], [0, 0, 0, 1, 3, 2])] }],
        F: [{ suffix: "major", positions: [F] }],
        Bb: [{ suffix: "m7", positions: [shape([1, 1, 3, 1, 2, 1], [1, 1, 3, 1, 2, 1]), shape([-1, 1, 3, 1, 2, 1], [0, 1, 3, 1, 2, 1])] }],
    },
};
const words = (chord: string, defines?: Record<string, string>) => shapesFor(chord, book, defines).shapes.map(inWords);

Deno.test("finds shapes, and leaves out those with a wrong note or bass", () => {
    assert.deepEqual(words("C"), ["x 3 2 0 1 0"]);
    assert.deepEqual(words("D/F#"), ["2 x 0 2 3 2"]);
    for (const same of ["Bbm7", "A#mi7", "Bb-7", "Bbmin7", "Bbm(7)"]) {
        // The string below the root is left out, which makes both shapes the same
        assert.deepEqual(words(same), ["x 1 3 1 2 1"], same);
    }
    assert.deepEqual(["Cm", "C13b9", "hello"].map((c) => words(c)), [[], [], []]);
});

Deno.test("says when the bass note is missing", () => {
    assert.deepEqual(shapesFor("F/G", book), { shapes: [F], without: "G" });
    assert.equal(shapesFor("C/C", book).without, "");
});

Deno.test("power chords are worked out", () => {
    assert.deepEqual(words("E5"), ["0 2 2 x x x", "x 7 9 9 x x"]);
    assert.deepEqual(words("C5"), ["x 3 5 5 x x", "8 10 10 x x x"]);
});

Deno.test("a song's own shape comes first", () => {
    const { defines } = parseChordPro("{title: A}\n{define: C base-fret 8 frets 1 3 3 2 1 1 fingers 1 3 4 2 1 1}\n{define: Hm frets x 2 4 4 3 2}\n[C]la [H]la");
    assert.deepEqual(words("C", defines), ["8 10 10 9 8 8"]);
    assert.deepEqual(words("Bm", defines), ["x 2 4 4 3 2"]);
    assert.deepEqual(readShape("frets 7 9 9 8 7 7"), shape([1, 3, 3, 2, 1, 1], [0, 0, 0, 0, 0, 0], 7));
    assert.equal(readShape("frets 1 2"), null);
});

Deno.test("only tunings with the same steps between the strings fit", () => {
    assert.deepEqual(["", "Standard", "E A D G B E (Standard)", "Eb Ab Db Gb Bb Eb"].map(fitsShapes), [true, true, true, true]);
    assert.deepEqual(["D A D G B E", "DADGAD", "E A D G", "as you like"].map(fitsShapes), [false, false, false, false]);
});

Deno.test("one finger over several strings is a barre", () => {
    assert.deepEqual(toChart(F), {
        fingers: [[5, 3, "3"], [4, 3, "4"], [3, 2, "2"]],
        barres: [{ fromString: 6, toString: 1, fret: 1, text: "1" }],
        position: 1,
        strings: 6,
        frets: 4,
    });
    assert.deepEqual(toChart(readShape("frets x 0 2 2 1 0")!).fingers.slice(0, 3), [[6, "x"], [5, 0], [4, 2, ""]]);
});

Deno.test("ukulele and mandolin shapes are worked out, the usual ones first", () => {
    const usual = {
        ukulele: {
            C: "0 0 0 3",
            G: "0 2 3 2",
            F: "2 0 1 0",
            D: "2 2 2 0",
            A: "2 1 0 0",
            E: "4 4 4 2",
            Am: "2 0 0 0",
            Dm: "2 2 1 0",
            Em: "0 4 3 2",
            Bm: "4 2 2 2",
            Bb: "3 2 1 1",
            G7: "0 2 1 2",
            C7: "0 0 0 1",
            A7: "0 1 0 0",
            F7: "2 3 1 3",
        },
        mandolin: {
            G: "0 0 2 3",
            C: "0 2 3 0",
            D: "2 0 0 2",
            E: "1 2 2 0",
            F: "5 3 0 1",
            Am: "2 2 3 0",
            Em: "0 2 2 0",
            Dm: "2 0 0 1",
            Bm: "4 0 2 2",
            Gm: "0 0 1 3",
            D7: "2 0 3 2",
            G7: "0 0 2 1",
            A7: "2 2 4 3",
        },
    };
    for (const [instrument, chords] of Object.entries(usual) as ["ukulele" | "mandolin", Record<string, string>][]) {
        for (const [chord, frets] of Object.entries(chords)) {
            assert.equal(inWords(shapesFor(chord, book, {}, instrument).shapes[0]), frets, `${instrument} ${chord}`);
        }
        // Every kind of chord has some, also those with more notes than strings
        for (const kind of ["dim7", "m7b5", "maj7", "9", "13", "maj13", "sus2", "aug", "5"]) {
            assert.ok(shapesFor(`F#${kind}`, book, {}, instrument).shapes.length, `${instrument} F#${kind}`);
        }
        assert.equal(shapesFor("D/F#", book, {}, instrument).without, "F#");
    }
    // The song's own shape counts here too
    assert.equal(inWords(shapesFor("G", book, { G: "frets 7 5 5 3" }, "mandolin").shapes[0]), "7 5 5 3");
});
