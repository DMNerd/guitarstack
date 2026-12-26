<script setup lang="ts">
import { computed } from "vue";
import { isChord, keyInterval, parseChordPro, songKey, toGerman, transposeChord } from "../../../shared/chordpro.ts";
import ChordLines from "./ChordLines.vue";

const props = withDefaults(defineProps<{ content: string; steps?: number; german?: boolean; tappable?: boolean; paper?: boolean }>(), { steps: 0, german: false });
const emit = defineEmits<{ pick: [chord: string, at: Element] }>();

const sheet = computed(() => parseChordPro(props.content));
/** Remarks are folded on the screen, and paper has nothing to unfold. */
const sections = computed(() => props.paper ? sheet.value.sections.filter((s) => s.type !== "notes") : sheet.value.sections);
const interval = computed(() => keyInterval(songKey(sheet.value), props.steps));

function show(chord: string) {
    const moved = transposeChord(chord, interval.value);
    return props.german ? toGerman(moved) : moved;
}
/** A tap on a chord. The same chords are in the list above the song, which works with a keyboard. */
function tap(e: MouseEvent) {
    const at = props.tappable && (e.target as Element).closest("[data-chord]");
    const chord = at && (at as HTMLElement).dataset.chord!.replace(/^\((.*)\)$/, "$1");
    // Marking text to copy it is not a tap
    if (chord && isChord(chord) && !getSelection()?.toString()) {
        emit("pick", transposeChord(chord, interval.value), at);
    }
}
</script>

<template>
    <div class="sheet" :class="{ tappable, 'on-paper': paper }" @click="tap">
        <section v-for="(section, i) in sections" :key="i" :class="{ chorus: section.type === 'chorus' }">
            <details v-if="section.type === 'notes'">
                <summary>{{ section.name }}</summary>
                <ChordLines :lines="section.lines" :show="show" />
            </details>
            <template v-else>
                <h2 v-if="section.name">{{ section.name }}</h2>
                <ChordLines :lines="section.lines" :show="show" :paper="paper" />
            </template>
        </section>
    </div>
</template>

<style scoped lang="scss">
.sheet {
    display: flex;
    flex-direction: column;
    gap: 1.5em;

    // Set by the song page when the whole song fits on the screen this way
    &.two {
        display: block;
        columns: 2;
        column-gap: 64px;
        column-rule: 1px solid var(--line);

        > section {
            break-inside: avoid;

            &:not(:last-child) {
                margin-bottom: 1.5em;
            }
        }
    }
}

.on-paper {
    display: block;

    > section {
        break-inside: avoid;

        &:not(:last-child) {
            margin-bottom: 1.2em;
        }
    }

    &.two {
        column-gap: 12mm;
    }

    h2 {
        break-after: avoid;
    }

    :deep(.line) {
        break-inside: avoid;
    }
}

.tappable :deep([data-chord]) {
    position: relative;
    cursor: pointer;

    // Room for a thumb
    &::after {
        content: "";
        position: absolute;
        inset: -8px -4px;
    }

    @media (hover: hover) {
        &:hover {
            text-decoration: underline;
        }
    }
}

summary {
    width: fit-content;
    min-height: 44px;
    font-size: 0.85em;
    font-weight: 600;
    line-height: 44px;
    color: var(--muted);
}

details :deep(p) {
    max-width: 65ch;
    margin-bottom: 0.7em;
}

h2 {
    margin: 0 0 0.35em;
    font-family: inherit;
    font-size: 0.85em;
    font-weight: 600;
    color: var(--muted);
}
</style>
