<script setup lang="ts">
import { computed } from "vue";
import { keyInterval, parseChordPro, songKey, toGerman, transposeChord } from "../../../shared/chordpro.ts";

const props = withDefaults(defineProps<{ content: string; steps?: number; german?: boolean }>(), { steps: 0, german: false });

const sheet = computed(() => parseChordPro(props.content));
const interval = computed(() => keyInterval(songKey(sheet.value), props.steps));

function show(chord: string) {
    const moved = transposeChord(chord, interval.value);
    return props.german ? toGerman(moved) : moved;
}

/** Tab lines in a row belong in one block, so that they scroll sideways together. */
const sections = computed(() =>
    sheet.value.sections.map((s) => {
        const lines: (typeof s.lines[number])[] = [];
        for (const line of s.lines) {
            const last = lines.at(-1);
            if (line.kind === "tab" && last?.kind === "tab") {
                last.text += "\n" + line.text;
            } else {
                lines.push({ ...line });
            }
        }
        return { ...s, lines };
    })
);
</script>

<template>
    <div class="sheet">
        <section v-for="(section, i) in sections" :key="i" :class="{ chorus: section.type === 'chorus' }">
            <h2 v-if="section.name">{{ section.name }}</h2>
            <template v-for="(line, j) in section.lines" :key="j">
                <p v-if="line.kind === 'comment'" class="comment">{{ line.text }}</p>
                <pre v-else-if="line.kind === 'tab'" tabindex="0">{{ line.text }}</pre>
                <p v-else class="line" :class="{ chords: line.chords }">
                    <span v-for="(word, k) in line.words" :key="k"
                        class="word"><span v-for="(part, l) in word" :key="l" class="part"><span v-if="line.chords" class="chord" :class="{ note: part.note }">{{ part.chord ? show(part.chord) + " " : part.note ? part.note + " " : "" }}</span><span>{{ part.text }}</span></span></span>
                </p>
            </template>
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

p {
    margin: 0;
}

.line {
    line-height: 1.35;
    overflow-wrap: anywhere;

    &.chords {
        margin-bottom: 0.35em;
    }
}

.word {
    display: inline-block;
}

.part {
    display: inline-flex;
    flex-direction: column;
    vertical-align: bottom;
    white-space: pre-wrap;

    // Keeps a chord without words above the line, like the others
    > :last-child {
        min-height: 1.35em;
    }
}

.chord {
    min-height: 1.35em;
    font-family: var(--heading);
    font-weight: 700;
    color: var(--chord);
    white-space: pre;

    &.note {
        font-family: inherit;
        font-weight: 500;
        color: var(--muted);
    }
}

.comment {
    color: var(--muted);
}

pre {
    margin: 0.35em 0;
    padding: 0.9em 1em;
    font-family: var(--mono);
    font-size: 0.85em;
    line-height: 1.5;
    background: var(--panel);
    border-radius: 6px;
    overflow-x: auto;
}
</style>
