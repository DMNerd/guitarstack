<script setup lang="ts">
import { computed } from "vue";
import type { SheetLine } from "../../../shared/chordpro.ts";

// The lines of one section. A chorus that comes again holds lines of its own.
const props = defineProps<{ lines: SheetLine[]; show: (chord: string) => string; paper?: boolean }>();

/** Tab lines in a row belong in one block, so that they scroll sideways together. */
const rows = computed(() => {
    const rows: SheetLine[] = [];
    for (const line of props.lines) {
        const last = rows.at(-1);
        if (line.kind === "tab" && last?.kind === "tab") {
            last.text += "\n" + line.text;
        } else {
            rows.push({ ...line });
        }
    }
    return rows;
});

/** A tab on paper can't scroll, so its letters get smaller until the longest line fits. */
const onPaper = (text: string) => ({ fontSize: `min(0.85em, ${(170 / 0.61 / Math.max(...text.split("\n").map((l) => l.length), 1)).toFixed(2)}mm)` });
</script>

<template>
    <template v-for="(line, j) in rows" :key="j">
        <p v-if="line.kind === 'comment'" class="comment">{{ line.text }}</p>
        <pre v-else-if="line.kind === 'tab'" :tabindex="paper ? undefined : 0" :class="{ paper }" :style="paper ? onPaper(line.text) : undefined">{{ line.text }}</pre>
        <details v-else-if="line.kind === 'chorus' && line.lines.length && !paper" class="repeat">
            <summary>{{ line.text }}</summary>
            <ChordLines :lines="line.lines" :show="show" />
        </details>
        <p v-else-if="line.kind === 'chorus'" class="comment">{{ line.text }}</p>
        <p v-else class="line" :class="{ chords: line.chords }">
            <span v-for="(word, k) in line.words" :key="k"
                class="word"><span v-for="(part, l) in word" :key="l" class="part"><span v-if="line.chords" class="chord" :class="{ note: part.note }" :data-chord="part.chord || undefined">{{ part.chord ? show(part.chord) + " " : part.note ? part.note + " " : "" }}</span><span>{{ part.text }}</span></span></span>
        </p>
    </template>
</template>

<style scoped lang="scss">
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

pre.paper {
    padding: 0;
    background: none;
    overflow: visible;
}

.repeat summary {
    width: fit-content;
    padding: max(0.35em, calc((44px - 1.35em) / 2)) 0;
    font-size: 0.85em;
    font-weight: 600;
    color: var(--muted);
}

.repeat[open] {
    margin-bottom: 0.7em;
}
</style>
