<script setup lang="ts">
import { computed } from "vue";
import { type InstrumentName } from "../../../shared/instruments.ts";
import { inWords, type Shape } from "../../../shared/shapes.ts";
import { chartInWords } from "../../../shared/song-charts.ts";
import { getSetting } from "../app.ts";

// The chords of a song on paper: one chart each, in the shape that is picked for the song.
export interface PaperChord {
    chord: string;
    name: string;
    picked?: string;
}
const props = defineProps<{ chords: PaperChord[]; defines: Record<string, string>; instrument: InstrumentName; charts: typeof import("../charts.ts") }>();
const { leftHanded } = getSetting();

/** A chord without a chart is left out: paper has no room for a remark about it. */
const cards = computed(() =>
    props.chords.flatMap(({ chord, name, picked }) => {
        const { shapes, without } = props.charts.findShapes(chord, props.defines, props.instrument);
        const shape = shapes.find((s) => inWords(s) === picked) ?? shapes[0];
        return shape ? [{ chord, name, shape, without: without && name.split("/")[1] }] : [];
    })
);

const drawn = new WeakMap<Element, Shape>();
const board = (el: unknown, shape: Shape) => {
    if (el instanceof HTMLElement && drawn.get(el) !== shape) {
        drawn.set(el, shape);
        props.charts.draw(el, shape, leftHanded);
    }
};
</script>

<template>
    <ul v-if="cards.length" class="charts" aria-label="Chords in this song">
        <li v-for="c in cards" :key="c.chord">
            <span class="name">{{ c.name }}</span>
            <div :ref="(el) => board(el, c.shape)" class="board" role="img" :aria-label="chartInWords(c.name, instrument, c.shape)"></div>
            <span v-if="c.without" class="without">without {{ c.without }}</span>
        </li>
    </ul>
</template>

<style scoped lang="scss">
.charts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.8em 0.9em;
    margin: 0;
    padding: 0;
    list-style: none;
}

li {
    width: var(--chart, 4.4em);
    text-align: center;
}

.name {
    display: block;
    font-family: var(--heading);
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    color: var(--chord);
}

.board {
    // Its room is known before it is drawn
    aspect-ratio: 400 / 372;

    :deep(svg) {
        display: block;
        width: 100%;
        height: auto;
    }
}

.without {
    display: block;
    font-size: 0.7em;
    line-height: 1.2;
    color: var(--muted);
}
</style>
