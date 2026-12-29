<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import { isChord, toGerman } from "../../../shared/chordpro.ts";
import {
    changeText,
    chordsFrom,
    copyChords,
    docBlocks,
    getHead,
    guessKey,
    type HeadName,
    insertLine,
    insertSong,
    isChorus,
    keyChords,
    lineAt,
    lineKinds,
    type Mark,
    nextName,
    readChord,
    readDoc,
    readPiece,
    setChordRow,
    setHead,
    type SongDoc,
    takeInTyped,
    takePiece,
    withChords,
    writeDoc,
} from "../../../shared/song-doc.ts";
import { tidy } from "../../../shared/tidy.ts";
import { api, message, songURL } from "../api.ts";
import { getSetting } from "../app.ts";
import WordsField from "../components/WordsField.vue";
import { copiedText, widthIn } from "../copied.ts";

const route = useRoute(), router = useRouter();
const id = route.params.id ? String(route.params.id) : "", url = `/song/${encodeURIComponent(id)}`;
const backTo = { path: id ? songURL(id) : "/songs", query: route.query };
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
        doc.value = readDoc((await api<{ content: string }>(url)).content);
        saved = writeDoc(doc.value);
        loaded.value = true;
    } catch (e) {
        error.value = message(e);
    }
});

// ---- Undo

const past = shallowRef<SongDoc[]>([]), future = shallowRef<SongDoc[]>([]);
let lastTyped = 0;
/** What tidying up did. It goes with the next change. */
const tidied = ref("");

function change(next: SongDoc, typed = false) {
    // Typing in one go is one step back
    if (!typed || Date.now() - lastTyped > 1000 || !past.value.length) {
        past.value = [...past.value.slice(-199), doc.value];
    }
    lastTyped = typed ? Date.now() : 0;
    tidied.value = "";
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
        tidied.value = "";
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

// ---- Words

const show = (chord: string) => chord.startsWith("*") ? chord.slice(1) : german && isChord(chord) ? toGerman(chord) : chord;
const root = ref<HTMLElement>(), song = ref<InstanceType<typeof WordsField>>();
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl+K";
const touch = matchMedia("(pointer: coarse)").matches;
const kinds = computed(() => lineKinds(doc.value));
const blocks = computed(() => docBlocks(doc.value));

/** Where the writing goes on. */
const caret = ref(0);
const follow = () => {
    const area = song.value?.area;
    if (area && document.activeElement === area) {
        caret.value = area.selectionEnd;
    }
};
onMounted(() => document.addEventListener("selectionchange", follow));
onBeforeUnmount(() => document.removeEventListener("selectionchange", follow));

async function caretTo(pos: number) {
    caret.value = pos;
    await nextTick();
    song.value?.focus(pos);
    song.value?.reveal(pos);
}

function type(event: Event) {
    const el = event.target as HTMLTextAreaElement;
    change(changeText(doc.value, el.value, el.selectionEnd), true);
    at.value = null;
}

const COPIED = "application/x-guitarstack";

/** What is copied or cut takes its chords along. */
function copy(event: ClipboardEvent) {
    const el = event.target as HTMLTextAreaElement, { selectionStart: from, selectionEnd: to } = el;
    if (from === to || !event.clipboardData) {
        return;
    }
    const { piece, rest } = takePiece(doc.value, from, to);
    event.preventDefault();
    event.clipboardData.setData("text/plain", withChords(piece));
    event.clipboardData.setData(COPIED, JSON.stringify(piece));
    if (event.type === "cut") {
        change(rest);
        at.value = null;
        void caretTo(from);
    }
}

function paste(event: ClipboardEvent) {
    const own = event.clipboardData?.getData(COPIED);
    if (own) {
        const el = event.target as HTMLTextAreaElement, from = el.selectionStart, piece = JSON.parse(own) as SongDoc;
        event.preventDefault();
        change(insertSong(doc.value, from, el.selectionEnd, piece));
        void caretTo(from + piece.text.length);
        return;
    }
    const text = event.clipboardData && copiedText(event.clipboardData), piece = text && readPiece(text), el = event.target as HTMLTextAreaElement;
    // Plain words are pasted as always
    if (piece && piece.marks.length) {
        event.preventDefault();
        // The empty lines around it count when it goes in the middle of a song
        const before = /^\s*\n/.exec(text)?.[0].replace(/[^\n]/g, "") ?? "", after = /\n\s*$/.exec(text)?.[0].replace(/[^\n]/g, "") ?? "", from = el.selectionStart;
        const whole = { ...piece, text: before + piece.text + after, marks: piece.marks.map((m) => ({ ...m, pos: m.pos + before.length })) };
        change(insertSong(doc.value, from, el.selectionEnd, whole));
        void caretTo(from + whole.text.length);
    }
}

/** Enter in a name or a note goes on behind it, and doesn't cut it in two. */
function lineBreak(event: InputEvent) {
    const { selectionStart: start, selectionEnd: end } = event.target as HTMLTextAreaElement, { text } = doc.value, line = lineAt(text, start);
    const kind = kinds.value[text.slice(0, start).split("\n").length - 1];
    if (event.inputType === "insertLineBreak" && start === end && (kind === "name" || kind === "code") && start > line.from && start < line.to) {
        event.preventDefault();
        change(changeText(doc.value, text.slice(0, line.to) + "\n" + text.slice(line.to), line.to + 1), true);
        void caretTo(line.to + 1);
    }
}

function wordKey(event: KeyboardEvent) {
    const start = (event.target as HTMLTextAreaElement).selectionStart, { text } = doc.value;
    if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey) && !event.isComposing) {
        event.preventDefault();
        if (kinds.value[text.slice(0, start).split("\n").length - 1] === "words") {
            const line = lineAt(text, start);
            line.text.trim() ? void pick(start - /\S*$/.exec(line.text.slice(0, start - line.from))![0].length) : void pickInRow(start, marksIn(line).length);
        }
    }
}

// ---- Names, notes and copied chords

const insertOpen = ref(false);
const inserts = computed(() => {
    const chorus = blocks.value.find((b) => isChorus(doc.value, b))?.name;
    return [...["Verse", "Chorus", "Bridge", "Intro", "Solo"].map((n) => ({ what: n, label: n })), ...chorus ? [{ what: "again", label: `${chorus} again` }] : [], { what: "Note", label: "Note" }];
});
/** There is room for them above the song. Else they come up from below. */
const wide = ref(false);
const room = matchMedia("(min-width: 1100px)"), measureRoom = () => wide.value = room.matches;
measureRoom();
onMounted(() => room.addEventListener("change", measureRoom));
onBeforeUnmount(() => room.removeEventListener("change", measureRoom));

function insert(what: string) {
    const line = what === "again" ? "{chorus}" : what === "Note" ? "{comment: }" : `[${nextName(doc.value, what)}]`;
    const next = insertLine(doc.value, Math.min(caret.value, doc.value.text.length), line);
    change(next.doc);
    at.value = null;
    insertOpen.value = false;
    void caretTo(next.caret);
}

const firstWords = (text: string) => {
    const words = text.trim().split(/\s+/);
    return words.slice(0, 4).join(" ") + (words.length > 4 ? "…" : "");
};
/** The verse with the caret, and the one whose chords it could have, too. */
const copying = computed(() => {
    const i = blocks.value.findIndex((b) => b.lines.some((l) => l.start <= caret.value && caret.value <= l.start + l.text.length)), from = i < 0 ? null : chordsFrom(blocks.value, i);
    return from && { from, to: blocks.value[i], name: from.name || `“${firstWords(from.lines.find((l) => l.kind === "words" && l.text.trim())!.text)}”` };
});

function copyHere() {
    if (copying.value) {
        change(copyChords(doc.value, copying.value.from, copying.value.to));
        insertOpen.value = false;
    }
}

/** Chords typed among the words become real ones. */
function takeIn() {
    if (asText.value) {
        if (source.value !== writeDoc(doc.value)) {
            change(readDoc(source.value));
        }
        return;
    }
    const el = song.value?.area;
    if (el) {
        const { fontSize, fontFamily } = getComputedStyle(el), next = takeInTyped(doc.value, widthIn(`${fontSize} ${fontFamily}`));
        if (next !== doc.value) {
            change(next);
        }
    }
}

function tidyUp() {
    if (!commit()) {
        return;
    }
    takeIn();
    const { doc: next, done } = tidy(doc.value);
    if (done.length) {
        change(next);
        at.value = null;
        caret.value = Math.min(caret.value, next.text.length);
    }
    tidied.value = done.length ? `Tidied up: ${done.join(", ")}.` : "Nothing to tidy up.";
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
const input = ref<HTMLInputElement>();
const panel = ref<HTMLElement>();
interface Line {
    from: number;
    to: number;
    text: string;
}
const marksIn = (s: Line) => doc.value.marks.filter((m) => m.pos >= s.from && m.pos <= s.to);
const here = computed(() => doc.value.marks.find((m) => m.pos === at.value));
const picked = computed(() => at.value === null ? undefined : lineAt(doc.value.text, at.value));
/** The line has only chords, one on each of its spaces. */
const inRow = computed(() => Boolean(picked.value && !picked.value.text.trim()));
const word = computed(() => picked.value && !inRow.value ? /^\S*/.exec(doc.value.text.slice(at.value!))![0] : "");

async function pick(pos: number, open = true) {
    at.value = pos;
    typed.value = here.value ? show(here.value.chord) : "";
    wrong.value = "";
    insertOpen.value = false;
    caret.value = pos;
    await nextTick();
    if (!open) {
        return;
    }
    const el = input.value;
    // On a phone, the keyboard would cover the chords to choose from
    if (el && !touch) {
        el.focus({ preventScroll: true });
        el.select();
    }
    if (el && panel.value) {
        const { top, bottom } = el.getBoundingClientRect(), p = panel.value.getBoundingClientRect(), box = el.closest(".sheet")!.getBoundingClientRect();
        const floor = p.left < box.right && p.right > box.left ? p.top : innerHeight, hidden = bottom + 48 - floor;
        if (hidden > 0 || top < 120) {
            scrollBy({ top: hidden > 0 ? hidden : top - 120, behavior: "instant" });
        }
    }
}

const setMarks = (marks: Mark[]) => change({ ...doc.value, marks: [...marks].sort((a, b) => a.pos - b.pos) });
const rowChords = (s: Line) => marksIn(s).map((m) => m.chord);

/** Sets the chord at the picked place, or takes it away. */
function put(chord: string) {
    const s = picked.value, pos = at.value;
    if (!s || pos === null || chord === (here.value?.chord ?? "")) {
        return;
    }
    if (inRow.value) {
        const chords = rowChords(s), n = pos - s.from;
        chord ? chords[Math.min(n, chords.length)] = chord : chords.splice(n, 1);
        change(setChordRow(doc.value, s.from, chords));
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
        at.value = null;
        if (!touch) {
            void caretTo(pos);
        }
    } else if (event.key === "Tab") {
        const s = picked.value;
        if (!commit()) {
            event.preventDefault();
            return;
        }
        if (s && !s.text.trim()) {
            // On to the next chord of the line, or a new one
            const count = marksIn(s).length, n = pos - s.from + (event.shiftKey ? -1 : 1);
            if (n >= 0 && n <= count) {
                event.preventDefault();
                void pickInRow(s.from, n);
            }
            return;
        }
        let from = 0;
        const places = doc.value.text.split("\n").flatMap((line, i) => {
            const start = from;
            from += line.length + 1;
            return kinds.value[i] === "words" ? [...line.matchAll(/\S+/g)].map((m) => start + m.index) : [];
        });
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
    if (inRow.value) {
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

/** A chord in a line of its own, or the next one there. Its place is its number. */
function pickInRow(pos: number, n: number) {
    const s = lineAt(doc.value.text, pos), chords = rowChords(s), size = Math.max(n, chords.length - 1);
    if (s.text.length !== size || marksIn(s).some((m, i) => m.pos !== s.from + i)) {
        const next = setChordRow(doc.value, s.from, chords), end = s.from + Math.max(0, chords.length - 1);
        // One space more for the new chord
        change(n < chords.length || !n ? next : { ...next, text: next.text.slice(0, end) + " " + next.text.slice(end), marks: next.marks.map((m) => m.pos > end ? { ...m, pos: m.pos + 1 } : m) });
    }
    return pick(s.from + n);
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
    const near = song.value?.spotAt(event.clientX, event.clientY);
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
            await router.push(backTo);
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
                <button v-if="!asText" type="button" class="btn btn-secondary" :disabled="empty" @click="tidyUp">Tidy up</button>
                <div v-if="wide && !asText" class="names" role="group" aria-label="Insert where you write" @mousedown.prevent>
                    <button v-for="i in inserts" :key="i.what" type="button" class="btn btn-secondary" @click="insert(i.what)">{{ i.label }}</button>
                </div>
                <router-link class="btn btn-secondary cancel" :to="backTo">Cancel</router-link>
                <button class="btn btn-primary" type="button" :disabled="saving" @click="save">{{ saving ? "Saving" : "Save" }}</button>
                <p v-if="error" role="alert">{{ error }}</p>
                <p class="tidied" role="status">{{ asText ? "" : tidied }}</p>
            </div>

            <div v-if="asText" class="as-text">
                <label for="chordpro">Song text</label>
                <textarea id="chordpro" v-model="source" class="form-control" rows="24" spellcheck="false" autocapitalize="off" aria-describedby="chordpro-help"></textarea>
                <p id="chordpro-help" class="quiet">Chords stand in square brackets right before the word they fall on, like [Am]this. This is the ChordPro format.</p>
                <button type="button" class="link" @click="turn">Back to the song</button>
            </div>
            <div v-else class="desk">
                <div class="song">
                    <div class="sheet">
                        <WordsField ref="song" :text="doc.text" :kinds="kinds" :marks="doc.marks" :at="at" :dragging="dragging" :show="show" label="Words" placeholder="Write or paste the song"
                            @type="type" @paste="paste" @copy="copy" @before="lineBreak" @key="wordKey" @enter="at = null" @leave="takeIn" @pick="pick" @pick-in-row="pickInRow" @grab="grab"
                            @chord-key="chordKey">
                            <input ref="input" v-model="typed" class="chord-input" :aria-label="word ? `Chord over ${word}` : inRow ? 'Chord in this line' : 'Chord at the end of the line'"
                                autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done" :aria-invalid="Boolean(wrong)" @input="wrong = ''" @keydown="inputKey"
                                @blur="leaveInput">
                        </WordsField>
                    </div>
                    <button type="button" class="link" @click="turn">Edit as ChordPro</button>
                </div>

                <div class="side">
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
                            role="status">{{ at === null ? `Click above a word to give it a chord, or press ${shortcut} while you write.` : word ? `Chord over “${word}”` : inRow ? "Chord in this line" : "Chord at the end of the line" }}</p>
                        <button type="button" class="btn btn-secondary done" @click="commit() && (at = null)">Done</button>
                        <p v-if="wrong" class="wrong" role="alert">{{ wrong }}</p>
                        <button v-if="wide && copying && at === null" type="button" class="link" @mousedown.prevent @click="copyHere">Use the chords of {{ copying.name }} here</button>
                        <div class="choose" role="group" aria-label="Chords to choose from" @mousedown.prevent>
                            <button v-for="c in fitting" :key="c" type="button" class="btn btn-secondary" :disabled="at === null" :aria-pressed="here?.chord === c"
                                @click="put(c)">{{ show(c) }}</button>
                        </div>
                        <div v-if="others.length" class="choose" role="group" aria-label="Other chords in this song" @mousedown.prevent>
                            <button v-for="c in others" :key="c" type="button" class="btn btn-secondary" :disabled="at === null" :aria-pressed="here?.chord === c"
                                @click="put(c)">{{ show(c) }}</button>
                        </div>
                        <div class="shift" @mousedown.prevent>
                            <button type="button" class="btn btn-secondary" aria-label="Move the chord to the left" :disabled="!here" @click="nudge(-1)">←</button>
                            <button type="button" class="btn btn-secondary" aria-label="Move the chord to the right" :disabled="!here" @click="nudge(1)">→</button>
                            <button type="button" class="btn btn-secondary" :disabled="!here" @click="put('')">Remove</button>
                        </div>
                    </aside>
                    <div v-if="!wide && insertOpen && at === null" class="insert" @mousedown.prevent>
                        <h2 id="insert">Insert where you write</h2>
                        <button type="button" class="btn btn-secondary" @click="insertOpen = false">Done</button>
                        <div role="group" aria-labelledby="insert">
                            <button v-for="i in inserts" :key="i.what" type="button" class="btn btn-secondary" @click="insert(i.what)">{{ i.label }}</button>
                        </div>
                        <button v-if="copying" type="button" class="link" @click="copyHere">Use the chords of {{ copying.name }} here</button>
                    </div>
                    <div v-if="at === null && !insertOpen" class="dock" @mousedown.prevent>
                        <p class="quiet">Tap above a word for a chord.</p>
                        <button type="button" class="btn btn-secondary" @click="insertOpen = true">Insert</button>
                    </div>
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

    .names {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-left: 24px;
    }

    p {
        flex: 1 1 100%;
    }

    // Takes no room while it says nothing, but screen readers still know it is there
    .tidied:empty {
        position: absolute;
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
    grid-template-columns: minmax(0, 1fr) 280px;
    align-items: start;
    gap: 48px;
}

.side {
    position: sticky;
    top: 92px;
    display: flex;
    flex-direction: column;
    gap: 24px;
}

.song {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-bottom: 32px;
}

.sheet {
    padding: 4px 20px 16px;
    border: 1px solid var(--edge);
    border-radius: 8px;
    background: var(--panel);

    &:focus-within {
        border-color: var(--chord);
        box-shadow: inset 0 0 0 1px var(--chord);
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

// The chords, and what can be inserted, come up from below, one at a time
@media (max-width: 1099.98px) {
    .desk {
        display: block;
    }

    .side {
        top: auto;
        bottom: calc(88px + env(safe-area-inset-bottom));
        z-index: 2;
        margin: 0 -12px;
    }

    .chords,
    .insert,
    .dock {
        padding: 12px;
        border: 1px solid var(--edge);
        border-radius: 8px;
        background: var(--panel);
    }

    .chords:not(.open) {
        display: none;
    }

    .insert {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;

        h2 {
            margin: 0;
            font-family: inherit;
            font-size: 1rem;
            font-weight: 600;
            color: var(--muted);
        }

        [role="group"] {
            display: flex;
            flex: 1 0 100%;
            flex-wrap: wrap;
            gap: 8px;
        }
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

    // All five in one row, down to a 360px screen
    .tools {
        gap: 6px;

        .btn {
            padding: 0 6px;
        }
    }

    .sheet {
        margin: 0 -12px;
        padding: 4px 12px 16px;
    }
}
</style>
