<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { type Mark } from "../../../shared/song-doc.ts";
import { widthIn } from "../copied.ts";

// Words to type in, with room above every line for the chords. A copy of the text that nobody sees
// breaks its lines in the same places, and says where each letter stands.
const props = defineProps<{ text: string; marks: Mark[]; at: number | null; dragging: boolean; label: string; placeholder?: string; show: (chord: string) => string }>();
const emit = defineEmits<
    {
        type: [event: Event];
        paste: [event: ClipboardEvent];
        key: [event: KeyboardEvent];
        enter: [];
        leave: [];
        pick: [pos: number];
        grab: [event: PointerEvent, pos: number];
        chordKey: [event: KeyboardEvent, pos: number];
    }
>();

const box = ref<HTMLElement>(), copy = ref<HTMLElement>(), area = ref<HTMLTextAreaElement>();
const lines = computed(() => props.text.split("\n"));

interface Spot {
    pos: number;
    left: number;
    right: number;
}
interface Row {
    top: number;
    bottom: number;
    height: number;
    spots: Spot[];
}
const rows = ref<Row[]>([]);
const width = ref(0);
let chordWidth = (text: string) => text.length * 12;

function measure() {
    if (!copy.value || !box.value) {
        return;
    }
    const { left: x, top: y, width: w } = box.value.getBoundingClientRect(), found: Row[] = [], range = document.createRange(), style = getComputedStyle(copy.value);
    let start = 0;
    lines.value.forEach((line, i) => {
        const text = copy.value!.children[i]?.firstChild;
        let row: Row | undefined;
        for (let n = 0; text && line.trim() && n < line.length; n++) {
            range.setStart(text, n);
            range.setEnd(text, n + 1);
            const r = range.getBoundingClientRect(), top = r.top - y;
            if (!row || top > row.top + r.height / 2) {
                row = { top, bottom: r.bottom - y, height: parseFloat(style.lineHeight) - r.height, spots: [] };
                found.push(row);
            }
            row.spots.push({ pos: start + n, left: r.left - x, right: r.right - x });
        }
        // Behind the last letter
        const end = row?.spots.at(-1)?.right ?? 0;
        row?.spots.push({ pos: start + line.length, left: end, right: end });
        start += line.length + 1;
    });
    rows.value = found;
    width.value = w;
    chordWidth = widthIn(`700 ${style.fontSize} ${getComputedStyle(box.value).getPropertyValue("--heading")}`);
}
watch(() => props.text, () => nextTick(measure));
const resized = new ResizeObserver(measure);
onMounted(() => {
    resized.observe(box.value!);
    document.fonts.ready.then(measure);
});
onBeforeUnmount(() => resized.disconnect());

/** The chords of a line from left to right. One that would cover the chord before it moves aside. */
function chordsOf(row: Row) {
    let free = 0;
    return row.spots.flatMap((s) =>
        props.marks.filter((m) => m.pos === s.pos).map((m) => {
            const left = Math.max(s.left, free);
            free = left + chordWidth(props.show(m.chord)) + 6;
            return { ...m, left };
        })
    );
}
const fieldAt = (row: Row) => {
    const spot = row.spots.find((s) => s.pos === props.at);
    return spot && !props.dragging ? Math.max(0, Math.min(spot.left - 6, width.value - 80)) : null;
};

const away = (n: number, from: number, to: number) => n < from ? from - n : n > to ? n - to : 0;

function letterAt(row: Row, x: number): number {
    const { pos } = row.spots.reduce((a, b) => away(x, b.left, b.right) < away(x, a.left, a.right) ? b : a);
    // Between two words, the next one is meant
    return /[^\S\n]/.test(props.text[pos] ?? "") && /\S/.test(props.text[pos + 1] ?? "") ? pos + 1 : pos;
}

/** A tap over the first letters of a word means the whole word. */
function pick(event: MouseEvent, row: Row) {
    const pos = letterAt(row, event.clientX - box.value!.getBoundingClientRect().left), start = pos - (/\S*$/.exec(props.text.slice(0, pos))![0].length);
    emit("pick", pos - start <= 1 && !props.marks.some((m) => m.pos === pos) ? start : pos);
}

/** The letter nearest to a place on the screen, and how far its line is from there. */
function spotAt(x: number, y: number): { pos: number; far: number } | null {
    const { left, top } = box.value!.getBoundingClientRect(), far = (r: Row) => away(y - top, r.top - r.height, r.bottom);
    const [row] = [...rows.value].sort((a, b) => far(a) - far(b));
    return row ? { pos: letterAt(row, x - left), far: far(row) } : null;
}

function focus(from: number, to = from) {
    if (document.activeElement !== area.value) {
        area.value!.focus({ preventScroll: true });
    }
    if (area.value!.selectionStart !== from || area.value!.selectionEnd !== to) {
        area.value!.setSelectionRange(from, to);
    }
}
defineExpose({ spotAt, focus, area });
</script>

<template>
    <div ref="box" class="field">
        <div ref="copy" class="copy" aria-hidden="true">
            <div v-for="(line, i) in lines" :key="i">{{ line || "\u200b" }}</div>
        </div>
        <textarea ref="area" :value="text" :aria-label="label" :placeholder="placeholder" rows="1" autocomplete="off" @input="emit('type', $event)" @paste="emit('paste', $event)"
            @keydown="emit('key', $event)" @focus="emit('enter')" @blur="emit('leave')"></textarea>
        <div v-for="(row, i) in rows" :key="i" class="lane" :style="{ top: `${row.top - row.height}px`, height: `${row.height}px` }" @click="pick($event, row)">
            <button v-for="(c, n) in chordsOf(row)" :key="n" type="button" class="chord" :class="{ on: c.pos === at, note: c.chord.startsWith('*') }" :style="{ left: `${c.left}px` }"
                :aria-label="`Chord ${show(c.chord)}`" @click.stop="emit('pick', c.pos)" @pointerdown="emit('grab', $event, c.pos)"
                @keydown="emit('chordKey', $event, c.pos)">{{ show(c.chord) }}</button>
            <div v-if="fieldAt(row) !== null" class="place" :style="{ left: `${fieldAt(row)}px` }" @click.stop><slot /></div>
        </div>
    </div>
</template>

<style scoped lang="scss">
.field {
    position: relative;
    display: grid;
    font-size: 1.25rem;
    // The room for the chords
    line-height: 2.6;
    padding-top: 0.6em;
}

.copy,
textarea {
    grid-area: 1 / 1;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
    font: inherit;
    letter-spacing: inherit;
    white-space: pre-wrap;
    overflow-wrap: break-word;
}

.copy {
    visibility: hidden;
}

textarea {
    width: 100%;
    height: 100%;
    overflow: hidden;
    resize: none;
    background: none;
    color: var(--text);

    &::placeholder {
        color: var(--muted);
        opacity: 1;
    }

    &:focus-visible {
        outline: 2px solid var(--chord);
        outline-offset: 4px;
        border-radius: 2px;
    }
}

.lane {
    position: absolute;
    left: 0;
    right: 0;
    border-bottom: 1px dotted var(--edge);
    line-height: 1.2;
    cursor: pointer;

    &:hover {
        border-bottom: 1px solid var(--chord);
    }
}

.chord {
    position: absolute;
    bottom: 0;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: none;
    font-family: var(--heading);
    font-size: inherit;
    font-weight: 700;
    line-height: inherit;
    color: var(--chord);
    white-space: pre;
    cursor: grab;
    // A finger on a chord moves the chord and not the page
    touch-action: none;
    user-select: none;

    // Room for a finger
    &::after {
        content: "";
        position: absolute;
        inset: -12px -8px 0;
    }

    &.on {
        background: var(--pick);
    }

    &.note {
        font-family: inherit;
        font-weight: 500;
        color: var(--muted);
    }
}

.place {
    position: absolute;
    bottom: 0;
    z-index: 1;
}

@media (pointer: coarse) {
    .field {
        line-height: 3.2;
        padding-top: 1em;
    }
}
</style>
