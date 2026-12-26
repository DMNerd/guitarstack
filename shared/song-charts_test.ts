import { assertEquals } from "jsr:@std/assert@^1.0.17";
import { parseChordPro } from "./chordpro.ts";
import { chartsOf } from "./song-charts.ts";

Deno.test("charts are for the picked instrument, then the song's own, then the usual one", () => {
    const plain = parseChordPro("[C]la"), uke = parseChordPro("{x_instrument: ukulele}\n{define: C frets 0 0 0 3}\n[C]la");
    assertEquals(chartsOf(plain, undefined, "mandolin").instrument, "mandolin");
    assertEquals(chartsOf(uke, undefined, "mandolin").instrument, "ukulele");
    assertEquals(chartsOf(uke, "guitar", "mandolin").instrument, "guitar");
    // Its shapes are of no use on another instrument
    assertEquals(Object.keys(chartsOf(uke, undefined, "guitar").defines), ["C"]);
    assertEquals(chartsOf(uke, "guitar", "guitar").defines, {});
    assertEquals(chartsOf(plain, undefined, "guitar").shapeKey("C"), "C");
    assertEquals(chartsOf(uke, undefined, "guitar").shapeKey("C"), "C@ukulele");
});

Deno.test("in another tuning only the song's own shapes are right", () => {
    const { has, tuning } = chartsOf(parseChordPro("{comment: Tuning: D A D G A D}\n{define: G frets 5 5 0 0 0 5}\n[C]la [G]la"), "", "guitar");
    assertEquals(tuning, "D A D G A D");
    assertEquals(has("G"), true);
    assertEquals(has("C"), false);
});
