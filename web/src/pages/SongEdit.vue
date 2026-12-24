<script setup lang="ts">
import { type ComponentPublicInstance, computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import { isChord, toGerman } from "../../../shared/chordpro.ts";
import {
    addPart,
    changeText,
    chordsFrom,
    copyChords,
    docBlocks,
    getHead,
    guessKey,
    type HeadName,
    insertSong,
    isChorus,
    keyChords,
    type Mark,
    movePart,
    nextName,
    readChord,
    readDoc,
    readPiece,
    removePart,
    renamePart,
    type Segment,
    setChordRow,
    setHead,
    type SongDoc,
    type SongPart,
    songParts,
    takeInTyped,
    tidy,
    writeDoc,
} from "../../../shared/song-doc.ts";
import { api, message, songURL } from "../api.ts";
import { getSetting } from "../app.ts";
import SongParts from "../components/SongParts.vue";
import WordsField from "../components/WordsField.vue";
import { copiedText, widthIn } from "../copied.ts";

const route = useRoute(), router = useRouter();
const id = route.params.id ? String(route.params.id) : "", url = `/song/${encodeURIComponent(id)}`;
const german = getSetting().germanNotes;

const doc = shallowRef<SongDoc>(readDoc(""));
const loaded = ref(!id);
const error = ref("");
const saving = ref(false);
let saved = writeDoc(doc.value);

/** The whole song as ChordPro, while it is edited that way. */
const asText = ref(false);
const source = ref("");

onMounted(async () => {
    if (!id) {
        return;
    }
    try {
        doc.value = tidy(readDoc((await api<{ content: string }>(url)).content)).doc;
        saved = writeDoc(doc.value);
        loaded.value = true;
    } catch (e) {
        error.value = message(e);
    }
});

// ---- Undo

const past = shallowRef<SongDoc[]>([]), future = shallowRef<SongDoc[]>([]);
let lastTyped = 0;

function change(next: SongDoc, typed = false) {
    // Typing in one go is one step back
    if (!typed || Date.now() - lastTyped > 1000 || !past.value.length) {
        past.value = [...past.value.slice(-199), doc.value];
    }
    lastTyped = typed ? Date.now() : 0;
    future.value = [];
    doc.value = next;
}

function step(from: typeof past, to: typeof past) {
    const last = from.value.at(-1);
    if (last) {
        to.value = [...to.value, doc.value];
        from.value = from.value.slice(0, -1);
        doc.value = last;
        at.value = null;
        lastTyped = 0;
    }
}
const undo = () => step(past, future), redo = () => step(future, past);

function keys(event: KeyboardEvent) {
    const field = event.target as HTMLElement;
    if (!(event.metaKey || event.ctrlKey) || event.altKey || asText.value || field.id === "title" || field.id === "artist") {
        return;
    }
    const k = event.key.toLowerCase();
    if (k === "z" || k === "y") {
        event.preventDefault();
        k === "y" || event.shiftKey ? redo() : undo();
    }
}
onMounted(() => addEventListener("keydown", keys));
onBeforeUnmount(() => removeEventListener("keydown", keys));

// ---- Parts

const show = (chord: string) => chord.startsWith("*") ? chord.slice(1) : german && isChord(chord) ? toGerman(chord) : chord;
const parts = computed(() => songParts(doc.value));
const blocks = computed(() => docBlocks(doc.value));
const active = ref(0);
const orderOpen = ref(false);
const chorus = computed(() => blocks.value.find((b) => isChorus(doc.value, b)));
const firstWords = (text: string) => {
    const words = text.trim().split(/\s+/);
    return words.slice(0, 4).join(" ") + (words.length > 4 ? "…" : "");
};
const chorusWords = computed(() => firstWords(chorus.value?.lines.find((l) => l.kind === "words" && l.text.trim())?.text ?? ""));
const again = (s: Segment) => s.text === chorus.value?.name ? `${s.text} again` : s.text;

function nameOf(p: SongPart): string {
    const s = p.segments[0];
    return p.name ||
        (!s
            ? "Empty"
            : s.kind === "repeat"
            ? again(s)
            : s.kind === "comment"
            ? s.text || "Note"
            : s.kind === "chords"
            ? "Chords"
            : s.kind === "tab"
            ? "Tab"
            : s.text.trim()
            ? firstWords(s.text)
            : "Words");
}

/** The part that has the chords this one could have, too. */
function chordsFor(p: SongPart) {
    const i = blocks.value.findIndex((b) => b.lines.some((l) => l.start >= p.from && l.start <= p.to)), from = i < 0 ? null : chordsFrom(blocks.value, i);
    return from && { from, to: blocks.value[i], name: from.name || `“${firstWords(from.lines.find((l) => l.kind === "words" && l.text.trim())!.text)}”` };
}

const root = ref<HTMLElement>();
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl+K";
const touch = matchMedia("(pointer: coarse)").matches;
type Field = InstanceType<typeof WordsField>;
const fields = new Map<string, Field>();
const keep = (key: string) => (el: Element | ComponentPublicInstance | null) => void (el ? fields.set(key, el as Field) : fields.delete(key));

/** Every place to type words in, from top to bottom. */
const wordFields = () => parts.value.flatMap((p, i) => p.segments.flatMap((s, n) => s.kind === "words" && fields.has(`${i} ${n}`) ? [{ part: i, s, el: fields.get(`${i} ${n}`)! }] : []));

async function caretTo(pos: number) {
    await nextTick();
    const found = wordFields().findLast(({ s }) => s.from <= pos && pos <= s.to);
    if (found) {
        active.value = found.part;
        found.el.focus(pos - found.s.from);
    }
}

const section = (i: number) => root.value?.querySelector<HTMLElement>(`[data-part="${i}"]`);

async function goTo(i: number) {
    active.value = i;
    orderOpen.value = false;
    at.value = null;
    await nextTick();
    section(i)?.scrollIntoView({ block: "center" });
    section(i)?.querySelector<HTMLElement>("textarea, input:not(.name)")?.focus({ preventScroll: true });
}

async function add(what: string) {
    const { doc: next, index } = addPart(doc.value, active.value, what === "repeat" ? { text: "{chorus}" } : what === "note" ? { text: "{comment: }" } : { name: nextName(doc.value, what) });
    change(next);
    await goTo(index);
}

function move(i: number, by: number) {
    change(movePart(doc.value, i, by));
    active.value = i + by;
    at.value = null;
}

function remove(i: number) {
    change(removePart(doc.value, i));
    active.value = Math.min(active.value, parts.value.length - 1);
    at.value = null;
}

function rename(i: number, event: Event) {
    change(renamePart(doc.value, i, (event.target as HTMLInputElement).value));
}

// ---- Words

function replace(from: number, to: number, value: string, caret = value.length, typed = true) {
    const text = doc.value.text.slice(0, from) + value + doc.value.text.slice(to);
    const next = tidy(changeText(doc.value, text, from + caret), from + caret);
    change(next.doc, typed);
    at.value = null;
    return next.caret;
}

/** A name was just written by hand, so the next Enter only ends its line. */
let named = false;

function type(event: Event, s: Segment) {
    const el = event.target as HTMLTextAreaElement, count = parts.value.length, wrote = s.from + el.selectionEnd;
    const caret = replace(s.from, s.to, el.value, el.selectionEnd);
    named = caret !== wrote;
    // An empty line starts a new part, and the writing goes on there
    if (named || count !== parts.value.length) {
        void caretTo(caret);
    }
}

function paste(event: ClipboardEvent, s: Segment) {
    const text = event.clipboardData && copiedText(event.clipboardData), piece = text && readPiece(text), el = event.target as HTMLTextAreaElement;
    // Plain words are pasted as always
    if (piece && piece.marks.length) {
        event.preventDefault();
        // The empty lines around it count when it goes in the middle of a song
        const before = /^\s*\n/.exec(text)?.[0].replace(/[^\n]/g, "") ?? "", after = /\n\s*$/.exec(text)?.[0].replace(/[^\n]/g, "") ?? "", from = s.from + el.selectionStart;
        const whole = { ...piece, text: before + piece.text + after, marks: piece.marks.map((m) => ({ ...m, pos: m.pos + before.length })) };
        const next = tidy(insertSong(doc.value, from, s.from + el.selectionEnd, whole), from + whole.text.length);
        change(next.doc);
        void caretTo(next.caret);
    }
}

function wordKey(event: KeyboardEvent, s: Segment, i: number) {
    const el = event.target as HTMLTextAreaElement, { key } = event, start = el.selectionStart, plain = !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey;
    if (event.isComposing) {
        return;
    }
    if (key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        pick(s.from + start - (/\S*$/.exec(s.text.slice(0, start))![0].length));
    } else if (key === "Enter" && named && !el.value) {
        event.preventDefault();
    } else if (plain && start === el.selectionEnd) {
        const all = wordFields(), here = all.findIndex((f) => f.s === s);
        const back = key === "ArrowUp" || key === "ArrowLeft", on = key === "ArrowDown" || key === "ArrowRight";
        const next = back && !start ? all[here - 1] : on && start === el.value.length ? all[here + 1] : undefined;
        if (next) {
            event.preventDefault();
            next.el.focus(back ? next.s.to - next.s.from : 0);
        } else if (key === "Backspace" && !start && i && s.from === parts.value[i].from && !parts.value[i].name) {
            // Joins the part above
            event.preventDefault();
            const above = parts.value[i - 1], gone = above.from === above.to ? 2 : 1;
            void caretTo(replace(s.from - gone, s.from, "", 0, false));
        }
    }
    named = false;
}

function setComment(s: Segment, event: Event) {
    const el = event.target as HTMLInputElement;
    replace(s.from, s.to, `{comment: ${el.value.replace(/[{}]/g, "")}}`);
}

function removeLine(s: Segment, i: number) {
    const p = parts.value[i];
    if (p.segments.length < 2) {
        remove(i);
    } else {
        s.to < p.to ? replace(s.from, s.to + 1, "", 0, false) : replace(s.from - 1, s.to, "", 0, false);
    }
}

/** Chords typed among the words become real ones. */
function takeIn() {
    if (asText.value) {
        if (source.value !== writeDoc(doc.value)) {
            change(tidy(readDoc(source.value)).doc);
        }
        return;
    }
    const el = wordFields()[0]?.el.area;
    if (el) {
        const { fontSize, fontFamily } = getComputedStyle(el), next = takeInTyped(doc.value, widthIn(`${fontSize} ${fontFamily}`));
        if (next !== doc.value) {
            change(tidy(next).doc);
        }
    }
}

function turn() {
    takeIn();
    source.value = writeDoc(doc.value);
    at.value = null;
    asText.value = !asText.value;
}

// ---- Chords

/** The letter that a chord is chosen for. */
const at = ref<number | null>(null);
const typed = ref("");
const wrong = ref("");
const input = ref<HTMLInputElement[]>([]);
const panel = ref<HTMLElement>();
const marksIn = (s: Segment) => doc.value.marks.filter((m) => m.pos >= s.from && m.pos <= s.to);
const relative = (s: Segment) => marksIn(s).map((m) => ({ ...m, pos: m.pos - s.from }));
const here = computed(() => doc.value.marks.find((m) => m.pos === at.value));
const picked = computed(() => at.value === null ? undefined : parts.value.flatMap((p) => p.segments).find((s) => at.value! >= s.from && at.value! <= s.to));
const word = computed(() => picked.value?.kind === "words" ? /^\S*/.exec(doc.value.text.slice(at.value!))![0] : "");

async function pick(pos: number, open = true) {
    at.value = pos;
    typed.value = here.value ? show(here.value.chord) : "";
    wrong.value = "";
    orderOpen.value = false;
    active.value = Math.max(0, parts.value.findIndex((p) => pos >= p.from && pos <= p.to));
    await nextTick();
    if (!open) {
        return;
    }
    const el = input.value.at(-1);
    // On a phone, the keyboard would cover the chords to choose from
    if (el && !touch) {
        el.focus({ preventScroll: true });
        el.select();
    }
    if (el && panel.value) {
        const { top, bottom } = el.getBoundingClientRect(), p = panel.value.getBoundingClientRect(), box = el.closest("section")!.getBoundingClientRect();
        const floor = p.left < box.right && p.right > box.left ? p.top : innerHeight, hidden = bottom + 48 - floor;
        if (hidden > 0 || top < 120) {
            scrollBy({ top: hidden > 0 ? hidden : top - 120, behavior: "instant" });
        }
    }
}

const setMarks = (marks: Mark[]) => change({ ...doc.value, marks: [...marks].sort((a, b) => a.pos - b.pos) });
const rowChords = (s: Segment) => marksIn(s).map((m) => m.chord);

/** Sets the chord at the picked place, or takes it away. */
function put(chord: string) {
    const s = picked.value, pos = at.value;
    if (!s || pos === null || chord === (here.value?.chord ?? "")) {
        return;
    }
    if (s.kind === "chords") {
        const chords = rowChords(s), n = pos - s.from;
        chord ? chords[Math.min(n, chords.length)] = chord : chords.splice(n, 1);
        change(chords.length ? setChordRow(doc.value, s.from, chords) : tidy(setChordRow(doc.value, s.from, [])).doc);
        at.value = chord ? s.from + Math.min(n, chords.length - 1) : null;
    } else {
        setMarks([...doc.value.marks.filter((m) => m.pos !== pos), ...chord ? [{ pos, chord }] : []]);
    }
    typed.value = show(chord);
    wrong.value = "";
}

/** Takes the chord as it is typed. Says no when it isn't one. */
function commit(): boolean {
    if (at.value === null || typed.value.trim() === (here.value ? show(here.value.chord) : "")) {
        return true;
    }
    const chord = readChord(typed.value, german);
    if (typed.value.trim() && !chord) {
        wrong.value = `“${typed.value.trim()}” is not a chord. Try something like Am7 or D/F#.`;
        return false;
    }
    put(chord);
    return true;
}

function leaveInput() {
    if (!commit()) {
        typed.value = here.value ? show(here.value.chord) : "";
    }
}

function inputKey(event: KeyboardEvent) {
    const pos = at.value;
    if (event.isComposing || pos === null) {
        return;
    }
    if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        if (event.key === "Escape") {
            typed.value = here.value ? show(here.value.chord) : "";
            wrong.value = "";
        } else if (!commit()) {
            return;
        }
        const s = picked.value;
        at.value = null;
        if (s?.kind === "chords") {
            const el = (event.target as HTMLElement).closest(".alone-row");
            void nextTick(() => el?.querySelectorAll<HTMLElement>(".alone")[pos - s.from]?.focus({ preventScroll: true }));
        } else if (!touch) {
            void caretTo(pos);
        }
    } else if (event.key === "Tab") {
        const s = picked.value;
        if (!commit()) {
            event.preventDefault();
            return;
        }
        const places = s?.kind === "words" ? wordFields().flatMap((f) => [...f.s.text.matchAll(/\S+/g)].map((m) => f.s.from + m.index)) : [];
        const next = event.shiftKey ? places.findLast((p) => p < pos) : places.find((p) => p > pos);
        if (next !== undefined) {
            event.preventDefault();
            void pick(next);
        }
    } else if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight") && commit()) {
        event.preventDefault();
        nudge(event.key === "ArrowLeft" ? -1 : 1);
    }
}

function moveTo(pos: number) {
    const from = at.value;
    if (pos !== from && !doc.value.marks.some((m) => m.pos === pos)) {
        setMarks(doc.value.marks.map((m) => m.pos === from ? { ...m, pos } : m));
        at.value = pos;
    }
}

/** One letter further, over a chord that is in the way. In a line of chords, they change places. */
function nudge(by: 1 | -1) {
    const s = picked.value, { text } = doc.value;
    if (!s || !here.value) {
        return;
    }
    if (s.kind === "chords") {
        const chords = rowChords(s), n = at.value! - s.from, to = n + by;
        if (to >= 0 && to < chords.length) {
            [chords[n], chords[to]] = [chords[to], chords[n]];
            change(setChordRow(doc.value, s.from, chords));
            at.value = s.from + to;
        }
        return;
    }
    let pos = at.value! + by;
    while (doc.value.marks.some((m) => m.pos === pos)) {
        pos += by;
    }
    const start = text.lastIndexOf("\n", at.value! - 1) + 1, end = text.indexOf("\n", at.value!);
    if (at.value === 0 ? pos >= 0 : pos >= start && pos <= (end < 0 ? text.length : end)) {
        moveTo(pos);
    }
}

function chordKey(event: KeyboardEvent, pos: number) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        at.value = pos;
        event.key === "ArrowLeft" ? nudge(-1) : event.key === "ArrowRight" ? nudge(1) : put("");
        if (event.key === "Delete" || event.key === "Backspace") {
            at.value = null;
            void caretTo(pos);
        } else {
            void pick(at.value!);
        }
    }
}

/** A chord in a line of its own. Its place is its number. */
function pickInRow(s: Segment, n: number) {
    const chords = rowChords(s);
    if (chords.length > s.to - s.from + 1 || relative(s).some((m, i) => m.pos !== i)) {
        change(setChordRow(doc.value, s.from, chords));
    }
    void pick(s.from + n);
}

function addToRow(s: Segment) {
    const next = setChordRow(doc.value, s.from, rowChords(s)), to = s.from + rowChords(s).length;
    change({ ...next, text: next.text.slice(0, to - 1) + " " + next.text.slice(to - 1), marks: next.marks.map((m) => m.pos >= to ? { ...m, pos: m.pos + 1 } : m) });
    void pick(to);
}

let drag: { x: number; y: number; id: number; pos: number; moved: boolean } | null = null;
const dragging = ref(false);

function grab(event: PointerEvent, pos: number) {
    drag = { x: event.clientX, y: event.clientY, id: event.pointerId, pos, moved: false };
}

function dragOver(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id || !drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) {
        return;
    }
    if (!drag.moved) {
        drag.moved = dragging.value = true;
        at.value = drag.pos;
        root.value!.setPointerCapture(event.pointerId);
    }
    const near = wordFields().flatMap((f) => {
        const spot = f.el.spotAt(event.clientX, event.clientY);
        return spot ? [{ pos: f.s.from + spot.pos, far: spot.far }] : [];
    }).sort((a, b) => a.far - b.far)[0];
    if (near && near.far < 60) {
        moveTo(near.pos);
    }
}

function drop() {
    const moved = drag?.moved;
    drag = null;
    dragging.value = false;
    if (moved && at.value !== null) {
        void pick(at.value, false);
    }
}

// ---- Key

const key = computed(() => getHead(doc.value, "key"));
const guess = computed(() => guessKey(doc.value));
const allKeys = computed(() => {
    const major = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"], minor = ["Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"];
    return { major, minor, other: key.value && ![...major, ...minor].includes(key.value) ? [key.value] : [] };
});
const fitting = computed(() => keyChords(key.value || guess.value));
const others = computed(() => [...new Set(doc.value.marks.map((m) => m.chord).filter((c) => isChord(c) && !fitting.value.includes(c)))]);

const field = (name: HeadName) => computed({ get: () => getHead(doc.value, name), set: (v) => change(setHead(doc.value, name, v), true) });
const title = field("title"), artist = field("artist"), capo = field("capo");
const empty = computed(() => !doc.value.text.trim());

// ---- Saving

async function save() {
    if (!commit()) {
        return;
    }
    takeIn();
    source.value = writeDoc(doc.value);
    if (!title.value) {
        error.value = "Give the song a title.";
        return;
    }
    if (empty.value && !doc.value.marks.length) {
        error.value = "Write or paste the words first.";
        return;
    }
    saving.value = true;
    error.value = "";
    try {
        const content = writeDoc(doc.value);
        if (id) {
            await api(url, { content });
            saved = content;
            await router.push(songURL(id));
        } else {
            const made = await api<{ id?: string; tabId?: string }>("/songs", { content });
            saved = content;
            await router.push(made.id ? songURL(made.id) : `/tab/${made.tabId}`);
        }
    } catch (e) {
        error.value = message(e);
    }
    saving.value = false;
}

const changed = () => loaded.value && (asText.value ? source.value !== saved : writeDoc(doc.value) !== saved);
onBeforeRouteLeave(() => !changed() || confirm("Leave without saving? Your changes to this song will be lost."));
const warn = (event: BeforeUnloadEvent) => changed() && event.preventDefault();
onMounted(() => addEventListener("beforeunload", warn));
onBeforeUnmount(() => removeEventListener("beforeunload", warn));
</script>

<template>
    <main class="page">
        <h1 class="visually-hidden">{{ id ? "Edit the song" : "Write a song" }}</h1>
        <p v-if="!loaded && !error" role="status" class="quiet">Loading the song</p>
        <p v-if="error && !loaded" role="alert">{{ error }}</p>
        <div v-if="loaded" ref="root" @pointermove="dragOver" @pointerup="drop" @pointercancel="drop">
            <div class="about">
                <input id="title" v-model.lazy="title" class="title" aria-label="Title" placeholder="Title" autocomplete="off" aria-required="true">
                <input id="artist" v-model.lazy="artist" class="form-control" aria-label="Artist" placeholder="Artist" autocomplete="off">
                <select id="capo" v-model="capo" class="form-select" aria-label="Capo">
                    <option value="">No capo</option>
                    <option v-for="n in 12" :key="n" :value="String(n)">Capo {{ n }}</option>
                </select>
            </div>
            <div class="tools">
                <button v-if="!asText" type="button" class="btn btn-secondary" :disabled="!past.length" @click="undo">Undo</button>
                <button v-if="!asText" type="button" class="btn btn-secondary" :disabled="!future.length" @click="redo">Redo</button>
                <router-link class="btn btn-secondary cancel" :to="id ? songURL(id) : '/songs'">Cancel</router-link>
                <button class="btn btn-primary" type="button" :disabled="saving" @click="save">{{ saving ? "Saving" : "Save" }}</button>
                <p v-if="error" role="alert">{{ error }}</p>
            </div>

            <div v-if="asText" class="as-text">
                <label for="chordpro">Song text</label>
                <textarea id="chordpro" v-model="source" class="form-control" rows="24" spellcheck="false" autocapitalize="off" aria-describedby="chordpro-help"></textarea>
                <p id="chordpro-help" class="quiet">Chords stand in square brackets right before the word they fall on, like [Am]this. This is the ChordPro format.</p>
                <button type="button" class="link" @click="turn">Back to the song</button>
            </div>
            <div v-else class="desk">
                <SongParts class="order" :class="{ open: orderOpen }" :parts="parts.map(nameOf)" :active="active" :chorus="chorus?.name ?? ''" @go="goTo" @move="move" @remove="remove" @add="add"
                    @close="orderOpen = false" />

                <div class="song">
                    <section v-for="(p, i) in parts" :key="i" :data-part="i" @focusin="active = i">
                        <div class="heading">
                            <input v-if="p.name || p.segments.some((s) => s.kind === 'words' && s.text.trim())" class="name" :value="p.name"
                                :aria-label="p.name ? 'Name of this part' : 'Give this part a name'"
                                placeholder="Name" autocomplete="off" @change="rename(i, $event)" @keydown.enter="($event.target as HTMLElement).blur()">
                            <template v-for="from in [chordsFor(p)]" :key="0">
                                <button v-if="from" type="button" class="link" @click="change(copyChords(doc, from.from, from.to))">Use the chords of {{ from.name }}</button>
                            </template>
                        </div>
                        <template v-for="(s, n) in p.segments" :key="n">
                            <WordsField v-if="s.kind === 'words'" :ref="keep(`${i} ${n}`)" :text="s.text" :marks="relative(s)" :at="picked === s ? at! - s.from : null" :dragging="dragging"
                                :show="show"
                                :label="p.name ? `Words, ${p.name}` : 'Words'" :placeholder="empty && parts.length === 1 ? 'Write or paste the words' : p.name ? 'Words' : undefined"
                                @type="type($event, s)"
                                @paste="paste($event, s)" @key="wordKey($event, s, i)" @enter="at = null" @leave="takeIn" @pick="pick(s.from + $event)"
                                @grab="(event, pos) => grab(event, s.from + pos)" @chord-key="(event, pos) => chordKey(event, s.from + pos)">
                                <input ref="input" v-model="typed" class="chord-input" :aria-label="word ? `Chord over ${word}` : 'Chord at the end of the line'" autocomplete="off"
                                    autocapitalize="characters"
                                    spellcheck="false" enterkeyhint="done" :aria-invalid="Boolean(wrong)" @input="wrong = ''" @keydown="inputKey" @blur="leaveInput">
                            </WordsField>
                            <div v-else-if="s.kind === 'chords'" class="alone-row">
                                <template v-for="(m, c) in marksIn(s)" :key="c">
                                    <input v-if="picked === s && at === s.from + c" ref="input" v-model="typed" class="chord-input" aria-label="Chord" autocomplete="off" autocapitalize="characters"
                                        spellcheck="false"
                                        enterkeyhint="done" @input="wrong = ''" @keydown="inputKey" @blur="leaveInput">
                                    <button v-else type="button" class="alone" :aria-label="`Chord ${show(m.chord)}`" @click="pickInRow(s, c)">{{ show(m.chord) }}</button>
                                </template>
                                <input v-if="picked === s && !here" ref="input" v-model="typed" class="chord-input" aria-label="Chord" autocomplete="off" autocapitalize="characters" spellcheck="false"
                                    enterkeyhint="done"
                                    @input="wrong = ''" @keydown="inputKey" @blur="leaveInput">
                                <button v-else type="button" class="alone more" aria-label="Add a chord to this line" @click="addToRow(s)">+</button>
                            </div>
                            <input v-else-if="s.kind === 'comment'" class="comment" :value="s.text" aria-label="Note" placeholder="A note, like “slowly”" autocomplete="off"
                                @input="setComment(s, $event)"
                                @keydown.backspace="s.text || ($event.preventDefault(), removeLine(s, i))">
                            <p v-else-if="s.kind === 'repeat'" class="again"><strong>{{ again(s) }}</strong> <span v-if="chorus">{{ chorusWords }}</span></p>
                            <textarea v-else class="raw" :value="s.text" :rows="s.text.split('\n').length" :aria-label="s.kind === 'tab' ? 'Tab' : 'ChordPro line'" wrap="off" spellcheck="false"
                                autocomplete="off"
                                @input="replace(s.from, s.to, ($event.target as HTMLTextAreaElement).value, ($event.target as HTMLTextAreaElement).selectionEnd)"></textarea>
                        </template>
                    </section>
                    <button type="button" class="link" @click="turn">Edit as ChordPro</button>
                </div>

                <aside ref="panel" class="chords" :class="{ open: at !== null }" aria-label="Chords">
                    <label for="key">Key</label>
                    <select id="key" class="form-select" :value="key" @change="change(setHead(doc, 'key', ($event.target as HTMLSelectElement).value))">
                        <option value="">{{ guess ? `Guessed: ${show(guess)}` : "Not known yet" }}</option>
                        <option v-for="k in allKeys.other" :key="k" :value="k">{{ show(k) }}</option>
                        <optgroup label="Major">
                            <option v-for="k in allKeys.major" :key="k" :value="k">{{ show(k) }}</option>
                        </optgroup>
                        <optgroup label="Minor">
                            <option v-for="k in allKeys.minor" :key="k" :value="k">{{ show(k) }}</option>
                        </optgroup>
                    </select>
                    <p class="over"
                        role="status">{{ at === null ? `Click above a word to give it a chord, or press ${shortcut} while you write.` : word ? `Chord over “${word}”` : picked?.kind === "chords" ? "Chord in this line" : "Chord at the end of the line" }}</p>
                    <button type="button" class="btn btn-secondary done" @click="commit() && (at = null)">Done</button>
                    <p v-if="wrong" class="wrong" role="alert">{{ wrong }}</p>
                    <div class="choose" role="group" aria-label="Chords to choose from" @mousedown.prevent>
                        <button v-for="c in fitting" :key="c" type="button" class="btn btn-secondary" :disabled="at === null" :aria-pressed="here?.chord === c" @click="put(c)">{{ show(c) }}</button>
                    </div>
                    <div v-if="others.length" class="choose" role="group" aria-label="Other chords in this song" @mousedown.prevent>
                        <button v-for="c in others" :key="c" type="button" class="btn btn-secondary" :disabled="at === null" :aria-pressed="here?.chord === c" @click="put(c)">{{ show(c) }}</button>
                    </div>
                    <div class="shift" @mousedown.prevent>
                        <button type="button" class="btn btn-secondary" aria-label="Move the chord to the left" :disabled="!here" @click="nudge(-1)">←</button>
                        <button type="button" class="btn btn-secondary" aria-label="Move the chord to the right" :disabled="!here" @click="nudge(1)">→</button>
                        <button type="button" class="btn btn-secondary" :disabled="!here" @click="put('')">Remove</button>
                    </div>
                </aside>
                <div v-if="at === null && !orderOpen" class="dock">
                    <p class="quiet">Tap above a word for a chord.</p>
                    <button type="button" class="btn btn-secondary" @click="orderOpen = true">Parts</button>
                </div>
            </div>
        </div>
    </main>
</template>

<style scoped lang="scss">
p {
    margin: 0;
}

.about {
    display: flex;
    margin-bottom: 6px;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;

    .title {
        flex: 1 1 320px;
        min-width: 0;
        min-height: 56px;
        padding: 0;
        border: 0;
        background: none;
        color: var(--text);
        font-family: var(--heading);
        font-size: 2.5rem;
        font-weight: 700;

        &::placeholder {
            color: var(--muted);
            opacity: 1;
        }
    }

    #artist {
        flex: 0 1 220px;
    }

    #capo {
        width: 130px;
    }
}

// Stays in reach in a long song
.tools {
    position: sticky;
    top: 0;
    z-index: 3;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 20px;
    padding: 12px 0;
    border-bottom: 1px solid var(--line);
    background: var(--bg);

    .cancel {
        margin-left: auto;
    }

    p {
        flex: 1 1 100%;
    }
}

.as-text {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 760px;

    textarea {
        font-family: var(--mono);
        font-size: 0.9rem;
    }
}

.desk {
    display: grid;
    grid-template-columns: 270px minmax(0, 1fr) 260px;
    align-items: start;
    gap: 48px;
}

.order,
.chords {
    position: sticky;
    top: 92px;
}

.song {
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding-bottom: 32px;
}

.heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.name {
    flex: 1 1 120px;
    min-width: 0;
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-weight: 600;

    &::placeholder {
        color: var(--muted);
        font-weight: 400;
        opacity: 1;
    }
}

.link {
    align-self: flex-start;
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--chord);
    text-align: left;
    text-decoration: underline;

    &:hover,
    &:focus-visible {
        color: var(--text);
    }
}

.chord-input {
    display: block;
    width: 80px;
    height: 27px;
    padding: 0 4px;
    border: 2px solid var(--chord);
    border-radius: 4px;
    background: var(--pick);
    color: var(--chord);
    font-family: var(--heading);
    font-size: 1.25rem;
    font-weight: 700;
    line-height: 1.2;

    // Its frame says enough, and one around it would cover the words above
    &:focus-visible {
        outline: 0;
    }
}

.alone-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
}

.alone {
    min-width: 44px;
    min-height: 44px;
    padding: 0 8px 0 0;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--chord);
    font-family: var(--heading);
    font-size: 1.25rem;
    font-weight: 700;
    text-align: left;

    &:hover,
    &:focus-visible {
        background: var(--pick);
    }

    &.more {
        padding: 0;
        color: var(--muted);
        text-align: center;
    }
}

.comment {
    width: 100%;
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 1.15rem;
    font-style: italic;

    &::placeholder {
        color: var(--muted);
        opacity: 1;
    }
}

.again {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
    padding: 12px 14px;
    border-radius: 6px;
    background: var(--pick);

    strong {
        font-weight: 600;
    }
}

.raw {
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text);
    font-family: var(--mono);
    font-size: 0.95rem;
    resize: none;
}

.chords {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);

    label {
        font-weight: 600;
        color: var(--muted);
    }
}

.choose {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;

    .btn {
        padding: 0;
        font-weight: 700;
    }

    [aria-pressed="true"] {
        background: var(--pick);
        color: var(--text);
    }
}

.shift {
    display: flex;
    gap: 8px;
}

.done,
.dock {
    display: none;
}

// The order and the chords come up from below, one at a time
@media (max-width: 1099.98px) {
    .desk {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 0;
    }

    .order,
    .chords,
    .dock {
        position: sticky;
        top: auto;
        bottom: calc(88px + env(safe-area-inset-bottom));
        z-index: 2;
        margin: 0 -12px;
        padding: 12px;
        border: 1px solid var(--edge);
        border-radius: 8px;
        background: var(--panel);
    }

    .order {
        order: 1;
    }

    .order:not(.open),
    .chords:not(.open) {
        display: none;
    }

    .chords {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: 10px;

        label {
            display: none;
        }

        .over {
            order: -2;
        }

        .done {
            display: inline-flex;
            order: -1;
            justify-self: end;
        }

        .wrong,
        .choose {
            grid-column: 1 / -1;
        }

        .form-select {
            order: 1;
        }

        .shift {
            order: 2;
            gap: 6px;

            .btn {
                padding: 0 10px;
            }
        }
    }

    // One row that slides, so that the words keep the room
    .choose {
        display: flex;
        gap: 6px;
        overflow-x: auto;
        scrollbar-width: none;

        .btn {
            flex: 1 0 48px;
            max-width: 72px;
        }
    }

    .dock {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
    }
}

@media (max-width: 767.98px) {
    .about .title {
        flex-basis: 100%;
        font-size: 2rem;
    }

    .about #artist {
        flex: 1;
    }

    .tools .btn {
        padding: 0 12px;
    }
}
</style>
