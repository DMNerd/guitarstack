<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import { changeText, docBlocks, getHead, insertSong, isChorus, nextName, readDoc, readPiece, setHead, type SongDoc, takeInTyped, writeDoc } from "../../../shared/song-doc.ts";
import { api, message, songURL } from "../api.ts";
import { getSetting } from "../app.ts";
import ChordPlacer from "../components/ChordPlacer.vue";
import { copiedText, widthIn } from "../copied.ts";

const route = useRoute(), router = useRouter();
const id = route.params.id ? String(route.params.id) : "", url = `/song/${encodeURIComponent(id)}`;
const german = getSetting().germanNotes;

const doc = shallowRef<SongDoc>(readDoc(""));
const loaded = ref(!id);
const error = ref("");
const saving = ref(false);
let saved = writeDoc(doc.value);

const views = { words: "Words", chords: "Chords", source: "ChordPro" };
const view = ref<keyof typeof views>("words");
const source = ref("");
const area = ref<HTMLTextAreaElement>();

onMounted(async () => {
    if (!id) {
        return;
    }
    try {
        doc.value = readDoc((await api<{ content: string }>(url)).content);
        saved = writeDoc(doc.value);
        view.value = docBlocks(doc.value).some((b) => b.lines.some((l) => l.kind === "words")) ? "chords" : "words";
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
        lastTyped = 0;
    }
}
const undo = () => step(past, future), redo = () => step(future, past);

function keys(event: KeyboardEvent) {
    const field = event.target as HTMLElement;
    if (!(event.metaKey || event.ctrlKey) || event.altKey || view.value === "source" || field.tagName === "INPUT") {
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

function type(event: Event) {
    const el = event.target as HTMLTextAreaElement;
    change(changeText(doc.value, el.value, el.selectionEnd), true);
}

function put(piece: SongDoc) {
    const el = area.value!, from = el.selectionStart;
    change(insertSong(doc.value, from, el.selectionEnd, piece));
    nextTick(() => el.setSelectionRange(from + piece.text.length, from + piece.text.length));
}

function paste(event: ClipboardEvent) {
    const text = event.clipboardData && copiedText(event.clipboardData), piece = text && readPiece(text);
    // Plain words are pasted as always
    if (piece && piece.marks.length) {
        event.preventDefault();
        // The empty lines around it count when it goes in the middle of a song
        const before = /^\s*\n/.exec(text)?.[0].replace(/[^\n]/g, "") ?? "", after = /\n\s*$/.exec(text)?.[0].replace(/[^\n]/g, "") ?? "";
        put({ ...piece, text: before + piece.text + after, marks: piece.marks.map((m) => ({ ...m, pos: m.pos + before.length })) });
    }
}

const lineStart = (text: string, at: number) => text.lastIndexOf("\n", at - 1) + 1;

function addName(name: string) {
    const el = area.value!, start = lineStart(el.value, el.selectionStart), above = el.value.slice(0, start);
    el.setSelectionRange(start, start);
    put({ head: [], marks: [], types: {}, text: `${above && !above.endsWith("\n\n") ? "\n" : ""}[${nextName(doc.value, name)}]\n` });
    el.focus();
}

/** A remark on a line of its own, with the cursor where its text goes. */
function addNote() {
    const el = area.value!, start = lineStart(el.value, el.selectionStart), text = "{comment: }";
    el.setSelectionRange(start, start);
    put({ head: [], marks: [], types: {}, text: `${text}\n` });
    el.focus();
    nextTick(() => el.setSelectionRange(start + text.length - 1, start + text.length - 1));
}

const hasChorus = computed(() => docBlocks(doc.value).some((b) => isChorus(doc.value, b)));

function repeatChorus() {
    const el = area.value!, at = el.value.indexOf("\n", el.selectionStart), end = at < 0 ? el.value.length : at;
    const above = el.value.slice(0, end), below = el.value.slice(end);
    el.setSelectionRange(end, end);
    const before = !above || above.endsWith("\n\n") ? "" : above.endsWith("\n") ? "\n" : "\n\n";
    put({ head: [], marks: [], types: {}, text: `${before}{chorus}${below ? below.startsWith("\n\n") ? "" : "\n" : "\n\n"}` });
    el.focus();
}

/** Chords typed among the words become real ones. */
function takeIn() {
    if (view.value === "words" && area.value) {
        const { fontSize, fontFamily } = getComputedStyle(area.value), next = takeInTyped(doc.value, widthIn(`${fontSize} ${fontFamily}`));
        if (next !== doc.value) {
            change(next);
        }
    } else if (view.value === "source" && source.value !== writeDoc(doc.value)) {
        change(readDoc(source.value));
    }
}

function turnTo(to: keyof typeof views) {
    takeIn();
    source.value = writeDoc(doc.value);
    view.value = to;
}

const field = (name: "title" | "artist" | "capo") => computed({ get: () => getHead(doc.value, name), set: (v) => change(setHead(doc.value, name, v), true) });
const title = field("title"), artist = field("artist"), capo = field("capo");
const empty = computed(() => !doc.value.text.trim());

// ---- Saving

async function save() {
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

const changed = () => loaded.value && (view.value === "source" ? source.value !== saved : writeDoc(doc.value) !== saved);
onBeforeRouteLeave(() => !changed() || confirm("Leave without saving? Your changes to this song will be lost."));
const warn = (event: BeforeUnloadEvent) => changed() && event.preventDefault();
onMounted(() => addEventListener("beforeunload", warn));
onBeforeUnmount(() => removeEventListener("beforeunload", warn));
</script>

<template>
    <main class="page">
        <h1>{{ id ? "Edit the song" : "Write a song" }}</h1>
        <p v-if="!loaded && !error" role="status" class="quiet">Loading the song</p>
        <p v-if="error && !loaded" role="alert">{{ error }}</p>
        <div v-if="loaded" class="editor">
            <div class="about">
                <div class="wide">
                    <label for="title">Title</label>
                    <input id="title" v-model.lazy="title" class="form-control" autocomplete="off" aria-required="true">
                </div>
                <div class="wide">
                    <label for="artist">Artist</label>
                    <input id="artist" v-model.lazy="artist" class="form-control" autocomplete="off">
                </div>
                <div>
                    <label for="capo">Capo</label>
                    <select id="capo" v-model="capo" class="form-select">
                        <option value="">None</option>
                        <option v-for="n in 12" :key="n" :value="String(n)">{{ n }}</option>
                    </select>
                </div>
            </div>

            <div class="tools">
                <div class="views" role="group" aria-label="What to edit">
                    <button v-for="(name, v) in views" :key="v" type="button" :aria-pressed="view === v" @click="turnTo(v)">{{ name }}</button>
                </div>
                <div v-if="view !== 'source'" class="steps">
                    <button type="button" class="btn btn-secondary" :disabled="!past.length" @click="undo">Undo</button>
                    <button type="button" class="btn btn-secondary" :disabled="!future.length" @click="redo">Redo</button>
                </div>
            </div>

            <div v-if="view === 'words'">
                <div class="names" role="group" aria-labelledby="names">
                    <span id="names">Insert</span>
                    <button v-for="n in ['Verse', 'Chorus', 'Bridge', 'Intro', 'Solo']" :key="n" type="button" class="btn btn-secondary" @click="addName(n)">{{ n }}</button>
                    <button v-if="hasChorus" type="button" class="btn btn-secondary" @click="repeatChorus">Repeat the chorus</button>
                    <button type="button" class="btn btn-secondary" @click="addNote">Note</button>
                </div>
                <label for="words">Words</label>
                <textarea id="words" ref="area" :value="doc.text" class="form-control" rows="18" autocomplete="off" aria-describedby="words-help" @input="type" @paste="paste"></textarea>
                <p id="words-help" class="quiet">Leave an empty line between verses. You can paste a song with its chords, too.</p>
            </div>
            <template v-else-if="view === 'chords'">
                <p v-if="empty" class="quiet">There are no words yet. <button type="button" class="link" @click="turnTo('words')">Write them first</button></p>
                <ChordPlacer v-else :doc="doc" :german="german" @change="change" />
            </template>
            <div v-else>
                <label for="chordpro">Song text</label>
                <textarea id="chordpro" v-model="source" class="form-control source" rows="24" spellcheck="false" autocapitalize="off" aria-describedby="chordpro-help"></textarea>
                <p id="chordpro-help" class="quiet">Chords stand in square brackets right before the word they fall on, like [Am]this. This is the ChordPro format.</p>
            </div>

            <p v-if="error" role="alert">{{ error }}</p>
            <div class="actions">
                <button class="btn btn-primary" type="button" :disabled="saving" @click="save">{{ saving ? "Saving" : "Save" }}</button>
                <router-link class="btn btn-secondary" :to="id ? songURL(id) : '/songs'">Cancel</router-link>
            </div>
        </div>
    </main>
</template>

<style scoped lang="scss">
h1 {
    margin-bottom: 24px;
    font-size: 2.5rem;
}

.editor {
    display: flex;
    flex-direction: column;
    gap: 20px;
    max-width: 760px;
}

.about {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;

    .wide {
        flex: 1 1 220px;
    }
}

label {
    margin-bottom: 6px;
    font-weight: 500;
}

.tools,
.steps,
.names,
.actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.tools {
    justify-content: space-between;
}

.views {
    min-width: 280px;
}

#words {
    font-size: 1.12rem;
    line-height: 1.5;
}

.source {
    font-family: var(--mono);
    font-size: 0.9rem;
}

.quiet {
    margin: 6px 0 0;
}

.names {
    margin-bottom: 16px;
}

.link {
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--chord);
    text-decoration: underline;
}

p[role="alert"] {
    margin: 0;
}

@media (max-width: 767.98px) {
    h1 {
        margin-bottom: 12px;
        font-size: 2rem;
    }

    .editor {
        gap: 16px;
    }

    .views {
        flex: 1 1 100%;
    }
}
</style>
