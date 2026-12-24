<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { isChord, toGerman } from "../../../shared/chordpro.ts";
import { type Block, chordsFrom, copyChords, docBlocks, type DocLine, type Mark, offerChords, readChord, type SongDoc } from "../../../shared/song-doc.ts";

// The song with its chords. Pick a place in the words, then a chord for it.
const props = defineProps<{ doc: SongDoc; german: boolean }>();
const emit = defineEmits<{ change: [doc: SongDoc] }>();

interface Part {
    start: number;
    text: string;
    marks: Mark[];
}

const blocks = computed(() => docBlocks(props.doc));
const lines = computed(() => blocks.value.flatMap((b) => b.lines.filter((l) => l.kind === "words")));
const offered = computed(() => offerChords(props.doc));

const at = ref<number | null>(null);
const here = computed(() => props.doc.marks.find((m) => m.pos === at.value));
const line = computed(() => at.value === null ? undefined : lines.value.find((l) => at.value! >= l.start && at.value! <= l.start + l.text.length));
watch(() => props.doc.text, () => {
    if (!line.value) {
        at.value = null;
    }
});

function show(chord: string) {
    return chord.startsWith("*") ? chord.slice(1) : props.german && isChord(chord) ? toGerman(chord) : chord;
}

/** A line in words, and each word in parts that start with a chord. */
function wordsOf(l: DocLine): Part[][] {
    const words: Part[][] = [];
    const ends = [...l.text.matchAll(/\S+\s*|^\s+/g)].map((m) => [m.index, m.index + m[0].length]);
    if (!ends.length) {
        ends.push([0, l.text.length]);
    }
    for (const [from, to] of ends) {
        const cuts = [...new Set([from, ...l.marks.map((m) => m.pos - l.start).filter((p) => p > from && p < to)])].sort((a, b) => a - b);
        words.push(cuts.map((c, i) => ({ start: l.start + c, text: l.text.slice(c, cuts[i + 1] ?? to), marks: l.marks.filter((m) => m.pos === l.start + c) })));
    }
    const end = l.start + l.text.length, last = l.marks.filter((m) => m.pos === end);
    if (last.length && l.text.length) {
        words.push([{ start: end, text: "", marks: last }]);
    }
    return words;
}

// ---- Finding the letter under a finger

const area = ref<HTMLElement>();

interface Spot {
    pos: number;
    left: number;
    right: number;
    top: number;
    bottom: number;
}

function spots(el: Element): Spot[] {
    const found: Spot[] = [];
    for (const part of el.querySelectorAll<HTMLElement>(".part")) {
        const start = Number(part.dataset.start), { top, bottom, left } = part.getBoundingClientRect(), text = part.querySelector(".text")!.firstChild;
        const length = text?.textContent?.length ?? 0, range = document.createRange();
        let right = left;
        for (let i = 0; i < length; i++) {
            range.setStart(text!, i);
            range.setEnd(text!, i + 1);
            const box = range.getBoundingClientRect();
            found.push({ pos: start + i, left: box.left, right: box.right, top, bottom });
            right = box.right;
        }
        // Behind the last letter
        found.push({ pos: start + length, left: right, right: right, top, bottom });
    }
    return found;
}

const away = (n: number, from: number, to: number) => n < from ? from - n : n > to ? n - to : 0;

function spotAt(x: number, y: number): number | null {
    let near: Element | null = null, best = Infinity;
    for (const el of area.value!.querySelectorAll(".line")) {
        const { top, bottom } = el.getBoundingClientRect(), d = away(y, top, bottom);
        if (d < best) {
            [near, best] = [el, d];
        }
    }
    if (!near || best > 60) {
        return null;
    }
    const spot = spots(near).sort((a, b) => away(y, a.top, a.bottom) - away(y, b.top, b.bottom) || away(x, a.left, a.right) - away(x, b.left, b.right) || a.pos - b.pos)[0];
    if (!spot) {
        return null;
    }
    // Between two words, the next one is meant
    const { text } = props.doc;
    return /[^\S\n]/.test(text[spot.pos] ?? "") && /\S/.test(text[spot.pos + 1] ?? "") ? spot.pos + 1 : spot.pos;
}

/** A tap on the first letters of a word means the whole word. */
function pick(event: MouseEvent) {
    const pos = spotAt(event.clientX, event.clientY);
    if (pos === null) {
        return;
    }
    const start = pos - (/\S*$/.exec(props.doc.text.slice(0, pos))![0].length);
    const taken = props.doc.marks.some((m) => m.pos === pos);
    at.value = !taken && pos - start <= 1 ? start : pos;
}

// ---- The mark that shows the picked place

const caret = ref<{ left: number; top: number; height: number }>();

async function drawCaret() {
    await nextTick();
    const el = line.value && area.value?.querySelector(`[data-line="${line.value.start}"]`);
    const spot = el && spots(el).filter((s) => s.pos === at.value).at(-1);
    if (!spot) {
        caret.value = undefined;
        return;
    }
    const box = area.value!.getBoundingClientRect();
    caret.value = { left: spot.left - box.left, top: spot.top - box.top, height: spot.bottom - spot.top };
}
watch([at, () => props.doc], drawCaret, { flush: "post" });

const bar = ref<HTMLElement>();

/** Keeps the picked line in sight, above the chords to choose from. */
watch(at, async () => {
    await nextTick();
    const el = line.value && area.value?.querySelector(`[data-line="${line.value.start}"]`);
    if (!el || !bar.value || dragging.value) {
        return;
    }
    const { top, bottom } = el.getBoundingClientRect(), hidden = bottom + 12 - bar.value.getBoundingClientRect().top;
    if (hidden > 0 || top < 0) {
        scrollBy({ top: hidden > 0 ? hidden : top - 12, behavior: "instant" });
    }
}, { flush: "post" });
const resized = new ResizeObserver(drawCaret);
onMounted(() => resized.observe(area.value!));
onBeforeUnmount(() => resized.disconnect());

// ---- Placing, moving, removing

const other = ref("");
const error = ref("");
const input = ref<HTMLInputElement>();

function setMarks(marks: Mark[]) {
    emit("change", { ...props.doc, marks: marks.sort((a, b) => a.pos - b.pos) });
}

function put(chord: string) {
    if (at.value === null) {
        return;
    }
    error.value = other.value = "";
    setMarks([...props.doc.marks.filter((m) => m.pos !== at.value), { pos: at.value, chord }]);
}

function putOther() {
    const chord = readChord(other.value, props.german);
    if (!chord) {
        error.value = `“${other.value.trim()}” is not a chord. Try something like Am7 or D/F#.`;
        return;
    }
    put(chord);
    area.value?.focus({ preventScroll: true });
}

function remove() {
    setMarks(props.doc.marks.filter((m) => m.pos !== at.value));
}

function moveTo(pos: number) {
    const from = at.value;
    if (pos !== from && !props.doc.marks.some((m) => m.pos === pos)) {
        setMarks(props.doc.marks.map((m) => m.pos === from ? { ...m, pos } : m));
        at.value = pos;
    }
}

/** One letter further, over a chord that is in the way. */
function nudge(by: 1 | -1) {
    const l = line.value!;
    let pos = at.value! + by;
    while (props.doc.marks.some((m) => m.pos === pos)) {
        pos += by;
    }
    if (pos >= l.start && pos <= l.start + l.text.length) {
        moveTo(pos);
    }
}

let drag: { x: number; y: number; id: number; moved: boolean } | null = null;
const dragging = ref(false);

function grab(event: PointerEvent, mark: Mark) {
    at.value = mark.pos;
    drag = { x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };
    area.value!.setPointerCapture(event.pointerId);
}

function dragOver(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) {
        return;
    }
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) {
        return;
    }
    drag.moved = dragging.value = true;
    const pos = spotAt(event.clientX, event.clientY);
    if (pos !== null) {
        moveTo(pos);
    }
}

function drop() {
    // The click that follows would pick another place
    const moved = drag;
    dragging.value = false;
    setTimeout(() => drag === moved && (drag = null));
}

const click = (event: MouseEvent) => drag || pick(event);

// ---- The same with the keyboard

function key(event: KeyboardEvent) {
    if (event.target !== area.value || event.metaKey) {
        return;
    }
    const all = lines.value;
    const i = line.value ? all.indexOf(line.value) : -1, l = all[i];
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step && l && event.shiftKey) {
        if (here.value) {
            nudge(step);
        }
    } else if (step && l) {
        const end = l.start + l.text.length;
        let pos = at.value! + step;
        if (event.altKey || event.ctrlKey) {
            const starts = [...l.text.matchAll(/\S+/g)].map((m) => m.index + l.start).concat(end);
            pos = (step > 0 ? starts.find((s) => s > at.value!) : starts.findLast((s) => s < at.value!)) ?? pos;
        }
        at.value = pos > end ? all[i + 1]?.start ?? at.value : pos < l.start ? (all[i - 1] ? all[i - 1].start + all[i - 1].text.length : at.value) : pos;
    } else if (step || event.key === "ArrowDown" || event.key === "ArrowUp") {
        const next = all[i < 0 ? 0 : event.key === "ArrowUp" ? i - 1 : i + 1];
        if (next) {
            at.value = Math.min(next.start + (l ? at.value! - l.start : 0), next.start + next.text.length);
        }
    } else if ((event.key === "Delete" || event.key === "Backspace") && here.value) {
        remove();
    } else if (event.key === "Escape") {
        at.value = null;
    } else if (at.value !== null && !event.ctrlKey && !event.altKey && /^[a-h]$/i.test(event.key)) {
        other.value = event.key.toUpperCase();
        input.value?.focus();
    } else {
        return;
    }
    event.preventDefault();
}

const status = computed(() => {
    if (!line.value) {
        return "";
    }
    const word = /^\S*/.exec(props.doc.text.slice(at.value!))![0];
    return `${here.value ? `Chord ${show(here.value.chord)}` : "No chord"} ${word ? `on “${word}”` : "at the end of the line"}`;
});

const source = (i: number) => chordsFrom(blocks.value, i);
const sourceName = (b: Block) => b.name ? `“${b.name}”` : `“${b.lines.find((l) => l.kind === "words")!.text.trim().split(/\s+/).slice(0, 3).join(" ")}…”`;
</script>

<template>
    <div class="placer">
        <p id="placer-help" class="quiet">Tap a word, then choose its chord. Drag a chord to move it.</p>
        <div ref="area" class="area" :class="{ dragging }" tabindex="0" role="application" aria-label="Words and chords" aria-describedby="placer-help placer-keys" @click="click"
            @pointermove="dragOver" @pointerup="drop" @pointercancel="drop" @keydown="key">
            <section v-for="(block, i) in blocks" :key="i">
                <h2 v-if="block.name">{{ block.name }}</h2>
                <button v-if="source(i)" type="button" class="same" @click.stop="emit('change', copyChords(doc, source(i)!, block))">Same chords as {{ sourceName(source(i)!) }}</button>
                <template v-for="l in block.lines" :key="l.start">
                    <pre v-if="l.kind === 'tab'">{{ l.text || " " }}</pre>
                    <p v-else-if="l.kind === 'comment'" class="quiet">{{ l.text }}</p>
                    <p v-else-if="l.kind === 'words'" class="line" :data-line="l.start">
                        <span v-for="(word, w) in wordsOf(l)" :key="w"
                            class="word"><span v-for="part in word" :key="part.start" class="part" :data-start="part.start"><span class="chords"><span v-for="(m, n) in part.marks" :key="n" class="chord" :class="{ on: m.pos === at, note: m.chord.startsWith('*') }" @pointerdown="grab($event, m)">{{ show(m.chord) }}</span></span><span class="text">{{ part.text }}</span></span></span>
                    </p>
                </template>
            </section>
            <i v-if="caret" class="caret" aria-hidden="true" :style="{ left: `${caret.left}px`, top: `${caret.top}px`, height: `${caret.height}px` }"></i>
        </div>
        <p id="placer-keys" class="visually-hidden">Arrow keys move letter by letter, with Alt word by word. Type a chord and press Enter. Shift and an arrow key move a chord, Delete removes it.</p>
        <p class="visually-hidden" role="status">{{ status }}</p>

        <div v-if="at !== null" ref="bar" class="bar" role="group" aria-label="Chord">
            <div class="offered">
                <button v-for="c in offered" :key="c" type="button" class="btn btn-secondary" :aria-pressed="here?.chord === c" @click="put(c)">{{ show(c) }}</button>
            </div>
            <div class="more">
                <form @submit.prevent="putOther">
                    <input ref="input" v-model="other" class="form-control" aria-label="Another chord" placeholder="Other" autocomplete="off" autocapitalize="characters" spellcheck="false"
                        enterkeyhint="done"
                        :aria-invalid="Boolean(error)" @input="error = ''" @keydown.esc.stop="area?.focus()">
                    <button type="submit" class="btn btn-secondary" :disabled="!other.trim()">Add</button>
                </form>
                <div v-if="here" class="move">
                    <button type="button" class="btn btn-secondary" aria-label="Move the chord to the left" @click="nudge(-1)">←</button>
                    <button type="button" class="btn btn-secondary" aria-label="Move the chord to the right" @click="nudge(1)">→</button>
                    <button type="button" class="btn btn-secondary" @click="remove">Remove</button>
                </div>
            </div>
            <p v-if="error" role="alert">{{ error }}</p>
        </div>
    </div>
</template>

<style scoped lang="scss">
p {
    margin: 0;
}

.area {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 1.5em;
    margin-top: 16px;
    padding: 4px 0 24px;
    font-size: 1.25rem;
    border-radius: 6px;
    cursor: text;

    &.dragging {
        cursor: grabbing;
        user-select: none;
    }
}

h2 {
    margin: 0 0 0.35em;
    font-family: inherit;
    font-size: 0.85em;
    font-weight: 600;
    color: var(--muted);
}

.same {
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--chord);
    font-size: 1.0625rem;
    text-align: left;
    text-decoration: underline;

    &:hover {
        color: var(--text);
    }
}

.line {
    margin-bottom: 0.35em;
    line-height: 1.35;
    overflow-wrap: anywhere;
}

.word {
    display: inline-block;
}

.part {
    display: inline-flex;
    flex-direction: column;
    vertical-align: bottom;
    white-space: pre-wrap;
}

.text {
    min-height: 1.35em;
}

.chords {
    display: flex;
    gap: 0.3em;
    min-height: 1.35em;
}

.chord {
    position: relative;
    padding-right: 0.3em;
    border-radius: 4px;
    font-family: var(--heading);
    font-weight: 700;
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
        inset: -8px -10px 0;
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

pre {
    margin: 0;
    font-family: var(--mono);
    font-size: 0.85em;
    overflow-x: auto;
}

.caret {
    position: absolute;
    width: 2px;
    background: var(--act);
    pointer-events: none;
}

.bar {
    position: sticky;
    bottom: 16px;
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--edge);
    border-radius: 6px;
    background: var(--bg);
}

.offered,
.more,
.more form,
.move {
    display: flex;
    gap: 8px;
}

.offered {
    flex-wrap: wrap;

    .btn {
        min-width: 48px;
        padding: 0 10px;
        font-weight: 700;
    }

    [aria-pressed="true"] {
        background: var(--pick);
        color: var(--text);
    }
}

.more {
    flex-wrap: wrap;
    justify-content: space-between;

    input {
        width: 104px;
    }
}

@media (max-width: 767.98px) {
    .bar {
        bottom: calc(88px + env(safe-area-inset-bottom));
        margin: 0 -12px;
    }

    // One row that slides, so that the words keep the room
    .offered {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;

        .btn {
            flex: none;
        }
    }

    .more .btn {
        padding: 0 12px;
    }
}
</style>
