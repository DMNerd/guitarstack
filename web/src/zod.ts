import * as z from "zod";

/** The values of alphaTab, without loading all of it for the settings. */
export const ScrollMode = { Off: 0, Continuous: 1, OffScreen: 2, Smooth: 3 } as const;

export const SettingSchema = z.object({
    scoreStyle: z.enum(["tab", "score-tab", "score", "auto", "horizontal-tab"]).default("tab"),
    scoreColor: z.enum(["auto", "light", "dark"]).default("auto"),
    noteColor: z.enum(["rocksmith", "louis-bass-v", "none"]).default("none"),
    cursor: z.enum(["animated", "instant", "bar", "invisible"]).default(
        "animated",
    ),
    scrollMode: z.enum(ScrollMode).default(ScrollMode.Continuous),
    groupByArtist: z.boolean().default(false),
    showKeySignature: z.boolean().default(false),
    showSyncOffset: z.boolean().default(true),
    scale: z.number().min(0.1).default(1),
    toolbarAutoHide: z.boolean().default(false),
    /** Czech and German note names: H for B, B for B flat. */
    germanNotes: z.boolean().default(false),
    /** Chord charts the other way round. */
    leftHanded: z.boolean().default(false),
    /** What the chord charts are for, when neither the song nor its reader says otherwise. */
    chartInstrument: z.enum(["guitar", "ukulele", "mandolin"]).default("guitar"),
    preferredInstrument: z.enum(["none", "bass", "guitar"]).default("none"),
});
export type Setting = z.infer<typeof SettingSchema>;
