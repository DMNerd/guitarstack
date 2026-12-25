// Chord charts: the drawing and the shapes. Loaded when the first chart is opened, see components/ChordChart.vue.
import book from "@tombatossals/chords-db/lib/guitar.json";
import { SVGuitarChord } from "svguitar";
import type { InstrumentName } from "../../shared/instruments.ts";
import { type Shape, type ShapeBook, shapesFor, toChart } from "../../shared/shapes.ts";

export const findShapes = (chord: string, defines: Record<string, string>, instrument: InstrumentName) => shapesFor(chord, book as unknown as ShapeBook, defines, instrument);

export function draw(into: HTMLElement, shape: Shape, leftHanded: boolean): void {
    const { fingers, barres, position, strings, frets } = toChart(shape);
    into.replaceChildren();
    new SVGuitarChord(into).configure({
        strings,
        frets,
        leftHanded,
        color: "currentColor",
        fingerColor: "currentColor",
        // The page's background, so that the numbers show in light and dark
        fingerTextColor: "var(--bg)",
        fingerTextSize: 40,
        fingerSize: 0.95,
        fretSize: 1.25,
        fretLabelFontSize: 44,
        fretLabelFormat: "number",
        strokeWidth: 3,
        // The strings are as far apart on every instrument
        sidePadding: 0.5 - 0.076 * (strings - 1),
        // All charts are as high, also those without x and o above. The name stands in the page, not in here
        fixedDiagramPosition: true,
        titleFontSize: 1,
        titleBottomMargin: 0,
        fontFamily: "inherit",
    }).chord({ fingers, barres, position }).draw();
    // The element around it says what the chart shows
    into.querySelector("svg")?.setAttribute("aria-hidden", "true");
}
