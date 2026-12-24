<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { pastedToChordPro, readPasted } from "../../../shared/paste.ts";
import { tabToMusicXML } from "../../../shared/tab2xml.ts";
import { api, message, songURL } from "../api.ts";
import { getSetting } from "../app.ts";
import ChordSheet from "../components/ChordSheet.vue";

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
const kind = ref<"chords" | "tab">("chords");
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
    if (now.kind !== before.kind) {
        kind.value = now.kind;
    }
});

const song = computed(() => ({ ...read.value, title: title.value.trim(), artist: artist.value.trim() }));
const chordPro = computed(() => pastedToChordPro(song.value));
const tab = computed(() => {
    try {
        return { ...tabToMusicXML(song.value.text, song.value), error: "" };
    } catch (e) {
        return { bars: 0, notes: 0, error: message(e) };
    }
});
const canSave = computed(() => read.value.text && title.value.trim() && (kind.value === "chords" || !tab.value.error));

async function save() {
    saving.value = true;
    error.value = "";
    try {
        if (kind.value === "tab") {
            const { text, tuning, capo, source } = song.value;
            const { id } = await api<{ id: string }>("/import/tab", { title: song.value.title, artist: song.value.artist, text, tuning, capo, source });
            sessionStorage.removeItem("draft");
            await router.push(`/tab/${id}`);
        } else {
            const { id } = await api<{ id: string }>("/songs", { content: chordPro.value });
            sessionStorage.removeItem("draft");
            await router.push(songURL(id));
        }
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
                    <textarea id="paste" v-model="input" class="form-control" rows="16" spellcheck="false" autocapitalize="off" autocomplete="off" aria-describedby="paste-help"></textarea>
                    <p id="paste-help" class="quiet">Copy the song from its page, together with the title if you can. Chords stay above the words they stand on.</p>
                </div>
                <div>
                    <label for="title">Title</label>
                    <input id="title" v-model="title" class="form-control" autocomplete="off" required>
                </div>
                <div>
                    <label for="artist">Artist</label>
                    <input id="artist" v-model="artist" class="form-control" autocomplete="off">
                </div>
                <fieldset>
                    <legend>Save it as</legend>
                    <div class="form-check">
                        <input id="as-chords" v-model="kind" class="form-check-input" type="radio" value="chords">
                        <label for="as-chords">A chord sheet in Songs</label>
                    </div>
                    <div class="form-check">
                        <input id="as-tab" v-model="kind" class="form-check-input" type="radio" value="tab">
                        <label for="as-tab">A tab that plays, in Tabs</label>
                    </div>
                </fieldset>
                <p v-if="error" role="alert">{{ error }}</p>
                <button class="btn btn-primary" type="submit" :disabled="!canSave || saving">{{ saving ? "Saving" : kind === "tab" ? "Save to Tabs" : "Save to Songs" }}</button>
            </div>

            <section aria-label="Preview" class="preview">
                <p v-if="!read.text" class="quiet">The song shows up here once you paste it.</p>
                <template v-else-if="kind === 'tab'">
                    <p v-if="tab.error" role="alert">{{ tab.error }}</p>
                    <p v-else>
                        {{ tab.bars }} bars, {{ tab.notes }} notes. A text tab doesn't say how long notes last, so the timing is worked out from the spacing.
                    </p>
                    <pre tabindex="0">{{ read.text }}</pre>
                </template>
                <ChordSheet v-else :content="chordPro" :german="german" />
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

fieldset {
    legend {
        margin-bottom: 4px;
        font-size: 1em;
        font-weight: 500;
    }

    .form-check {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 44px;
        margin: 0;
    }

    .form-check-input {
        width: 20px;
        height: 20px;
        margin-top: 0;
    }

    label {
        flex: 1;
        padding: 10px 0;
        font-weight: 400;
    }
}

pre {
    padding: 20px;
    font-size: 0.9rem;
    line-height: 1.5;
    background: var(--panel);
    border-radius: 6px;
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
