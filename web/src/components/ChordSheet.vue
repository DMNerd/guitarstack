<script setup lang="ts">
import { computed } from "vue";
import { keyInterval, parseChordPro, songKey, toGerman, transposeChord } from "../../../shared/chordpro.ts";
import ChordLines from "./ChordLines.vue";

const props = withDefaults(defineProps<{ content: string; steps?: number; german?: boolean }>(), { steps: 0, german: false });

const sheet = computed(() => parseChordPro(props.content));
const interval = computed(() => keyInterval(songKey(sheet.value), props.steps));

function show(chord: string) {
    const moved = transposeChord(chord, interval.value);
    return props.german ? toGerman(moved) : moved;
}
</script>

<template>
    <div class="sheet">
        <section v-for="(section, i) in sheet.sections" :key="i" :class="{ chorus: section.type === 'chorus' }">
            <h2 v-if="section.name">{{ section.name }}</h2>
            <ChordLines :lines="section.lines" :show="show" />
        </section>
    </div>
</template>

<style scoped lang="scss">
.sheet {
    display: flex;
    flex-direction: column;
    gap: 1.5em;
}

h2 {
    margin: 0 0 0.35em;
    font-family: inherit;
    font-size: 0.85em;
    font-weight: 600;
    color: var(--muted);
}
</style>
