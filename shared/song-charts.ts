// What the chord charts of a song are for, on the screen and on paper.

import type { Sheet } from "./chordpro.ts";
import { byStrings, type InstrumentName, instrumentOf, isInstrument, stringNames } from "./instruments.ts";
import { fitsShapes, inWords, type Shape } from "./shapes.ts";

/** The instrument that is picked for the song comes first, then the song's own, then the usual one. */
export function chartsOf(sheet: Sheet, picked: unknown, usual: InstrumentName) {
    const own = instrumentOf(sheet), instrument = isInstrument(picked) ? picked : own || usual;
    /** The song's tuning, unless it is for another instrument than the one that is picked. */
    const tuning = instrument !== "guitar" ? stringNames(instrument).join(" ") : byStrings(sheet.tuning.split(" ")) ? "" : sheet.tuning;
    /** The shapes the song brings along are for its own instrument. */
    const defines = instrument === (own || "guitar") ? sheet.defines : {};
    const fits = instrument !== "guitar" || fitsShapes(tuning);
    return {
        instrument,
        tuning,
        defines,
        /** In another tuning only the shapes that the song brings along are right. */
        has: (chord: string) => fits || Object.hasOwn(defines, chord),
        /** The name under which the picked shape of a chord is kept. */
        shapeKey: (chord: string) => instrument === "guitar" ? chord : `${chord}@${instrument}`,
    };
}

/** A chart for those who can't see it. */
export const chartInWords = (name: string, instrument: InstrumentName, shape: Shape) =>
    `${name}, from the ${instrument === "guitar" ? "lowest" : stringNames(instrument)[0]} string: ${inWords(shape)}`;
