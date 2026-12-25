<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { INSTRUMENTS, isInstrument } from "../../../shared/instruments.ts";
import { songParts } from "../../../shared/parts.ts";
import { pastedToChordPro, readPasted } from "../../../shared/paste.ts";
import { api, message, songURL } from "../api.ts";
import { getSetting } from "../app.ts";
import ChordSheet from "../components/ChordSheet.vue";
import { copiedText } from "../copied.ts";

const router = useRouter();
const german = getSetting().germanNotes;

// Another program can hand a song over in the address, after #text=. The part behind the # stays
// in the browser. The draft is kept until it is saved, so that a login in between can't lose it.
const handed = /^#text=(.+)/s.exec(location.hash);
if (handed) {
    sessionStorage.setItem("draft", decodeURIComponent(handed[1]));
    history.replaceState(history.state, "", location.pathname);
}
const input = ref("");
onMounted(() => input.value = sessionStorage.getItem("draft") ?? "");
watch(input, (text) => sessionStorage.setItem("draft", text));
const title = ref(""), artist = ref("");
const error = ref("");
const saving = ref(false);

const read = computed(() => readPasted(input.value));
// What the text says fills the fields, until someone changes them
watch(read, (now, before) => {
    if (!title.value || title.value === before.title) {
        title.value = now.title;
    }
    if (!artist.value || artist.value === before.artist) {
        artist.value = now.artist;
    }
});

const song = computed(() => ({ ...read.value, title: title.value.trim(), artist: artist.value.trim() }));
const chordPro = computed(() => pastedToChordPro(song.value));
const parts = computed(() => songParts(chordPro.value));
/** The words and the tab go separate ways. */
const split = computed(() => parts.value.chords && parts.value.text !== chordPro.value);

/** Songs from Word and the like: puts the chords where they stood. */
function paste(event: ClipboardEvent) {
    const text = event.clipboardData && copiedText(event.clipboardData), el = event.target as HTMLTextAreaElement;
    if (text && text !== event.clipboardData!.getData("text/plain")) {
        event.preventDefault();
        input.value = el.value.slice(0, el.selectionStart) + text + el.value.slice(el.selectionEnd);
    }
}

async function save() {
    if (!read.value.text || !song.value.title) {
        error.value = read.value.text ? "Give the song a title." : "Paste the chords or the tab first.";
        return;
    }
    saving.value = true;
    error.value = "";
    try {
        const { id, tabId } = await api<{ id?: string; tabId?: string }>("/songs", { content: chordPro.value });
        sessionStorage.removeItem("draft");
        // A page made for its tab opens there
        await router.push(id && !(split.value && tabId) ? songURL(id) : `/tab/${tabId}`);
    } catch (e) {
        error.value = message(e);
    }
    saving.value = false;
}
</script>

<template>
    <main class="page">
        <h1>Paste a song</h1>
        <form @submit.prevent="save">
            <div class="fields">
                <div>
                    <label for="paste">Chords or tab, as text</label>
                    <textarea id="paste" v-model="input" class="form-control" rows="16" @paste="paste" spellcheck="false" autocapitalize="off" autocomplete="off"
                        aria-describedby="paste-help"></textarea>
                    <p id="paste-help" class="quiet">Copy the song from its page, together with the title if you can. Chords stay above the words they stand on.</p>
                </div>
                <div>
                    <label for="title">Title</label>
                    <input id="title" v-model="title" class="form-control" autocomplete="off" aria-required="true">
                </div>
                <div>
                    <label for="artist">Artist</label>
                    <input id="artist" v-model="artist" class="form-control" autocomplete="off">
                </div>
                <p v-if="read.text" role="status" class="found">
                    <template v-if="split">Has a tab, and the words of the song. Each is saved on its own, and you can switch between them.</template>
                    <template v-else-if="parts.chords && parts.tab">Has chords and a tab. You can switch between them on the song's page.</template>
                    <template v-else-if="parts.tab">This is a tab. You can play it once it is saved.</template>
                    <template v-else>This is a chord sheet.</template>
                    <template v-if="isInstrument(read.instrument) && read.instrument !== 'guitar'"> It is for {{ INSTRUMENTS[read.instrument].name.toLowerCase() }}.</template>
                    <template v-if="parts.tab"> A text tab doesn't say how long notes last, so the timing is worked out from the spacing.</template>
                </p>
                <p v-if="error" role="alert">{{ error }}</p>
                <button class="btn btn-primary" type="submit" :disabled="saving">{{ saving ? "Saving" : "Save" }}</button>
            </div>

            <section aria-label="Preview" class="preview">
                <p v-if="!read.text" class="quiet">The song shows up here once you paste it.</p>
                <ChordSheet v-else :content="parts.chords ? parts.text : chordPro" :german="german" />
            </section>
        </form>
    </main>
</template>

<style scoped lang="scss">
h1 {
    margin-bottom: 24px;
    font-size: 2.5rem;
}

form {
    display: grid;
    grid-template-columns: minmax(300px, 5fr) minmax(0, 6fr);
    gap: 48px;
    align-items: start;
}

.fields {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

label {
    font-weight: 500;
}

.fields > div > label {
    margin-bottom: 6px;
}

textarea {
    font-family: var(--mono);
    font-size: 0.9rem;
    white-space: pre;
    overflow-x: auto;
}

#paste-help {
    margin: 6px 0 0;
}

.found {
    margin: 0;
}

@media (max-width: 767.98px) {
    form {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 32px;
    }
}
</style>
