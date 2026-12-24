<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api, message, songURL } from "../api.ts";
import { getSetting } from "../app.ts";
import ChordSheet from "../components/ChordSheet.vue";

interface Result {
    site: "akordy" | "velky";
    path: string;
    title: string;
    artist: string;
    version: number;
}
interface Song extends Result {
    source: string;
    chordPro: string;
}

const siteNames = { akordy: "Akordy", velky: "Velký zpěvník" };
const route = useRoute(), router = useRouter();
const german = getSetting().germanNotes;

const query = ref(String(route.query.q ?? ""));
const searched = ref("");
const state = ref<"start" | "busy" | "done" | "failed">("start");
const results = ref<Result[]>([]);
const problems = ref<string[]>([]);

const picked = ref<Result | null>(null);
const song = ref<Song | null>(null);
const songId = ref<string>();
const songError = ref("");
const saving = ref(false);

// Freetar can run next to Guitarstack. Its songs have a button that brings them here.
const freetar = ref<string | null>(null);
const freetarURL = computed(() => freetar.value && (searched.value ? `${freetar.value}/search?${new URLSearchParams({ search_term: searched.value })}` : freetar.value));

const elsewhere = computed(() => {
    const q = encodeURIComponent(searched.value);
    return [
        { name: "Ultimate Guitar", url: `https://www.ultimate-guitar.com/search.php?search_type=title&value=${q}` },
        { name: "Songsterr", url: `https://www.songsterr.com/?pattern=${q}` },
    ];
});

async function search() {
    const q = query.value.trim();
    if (!q) {
        return;
    }
    router.replace({ query: { q } });
    searched.value = q;
    state.value = "busy";
    picked.value = song.value = null;
    try {
        const answer = await api<{ results: Result[]; problems: string[] }>(`/find?${new URLSearchParams({ q })}`);
        // A newer search may have started while this one was running
        if (searched.value === q) {
            results.value = answer.results;
            problems.value = answer.problems;
            state.value = "done";
        }
    } catch (e) {
        problems.value = [message(e)];
        results.value = [];
        state.value = "failed";
    }
}

async function pick(result: Result) {
    picked.value = result;
    song.value = null;
    songError.value = "";
    scrollTo({ top: 0 });
    try {
        const answer = await api<{ song: Song; songId?: string }>(`/find/song?${new URLSearchParams({ site: result.site, path: result.path })}`);
        if (picked.value === result) {
            song.value = answer.song;
            songId.value = answer.songId;
        }
    } catch (e) {
        if (picked.value === result) {
            songError.value = message(e);
        }
    }
}

async function save() {
    const { site, path } = song.value!;
    saving.value = true;
    songError.value = "";
    try {
        songId.value = (await api<{ id: string }>("/find/save", { site, path })).id;
    } catch (e) {
        songError.value = message(e);
    }
    saving.value = false;
}

onMounted(() => {
    search();
    // Without an answer there is just no link
    api<{ freetar: string | null }>("/find/options").then((o) => freetar.value = o.freetar, () => {});
});
</script>

<template>
    <main class="page">
        <form role="search" @submit.prevent="search">
            <label for="find">Song or artist</label>
            <div class="field">
                <input id="find" v-model="query" type="search" autocomplete="off" enterkeyhint="search" :autofocus="!route.query.q">
                <button class="btn btn-secondary" type="submit">Find</button>
            </div>
        </form>

        <p v-if="state === 'start'" class="quiet start">
            Searches Akordy and Velký zpěvník for chords. You can also <router-link to="/songs/new">paste a song</router-link> from any other site.
        </p>

        <div v-else class="split" :class="{ picked }">
            <section class="list-side" aria-label="Results">
                <p role="status" class="quiet">
                    <template v-if="state === 'busy'">Searching for “{{ searched }}”</template>
                    <template v-else-if="results.length">{{ results.length }} {{ results.length === 1 ? "result" : "results" }} for “{{ searched }}”</template>
                    <template v-else-if="state === 'done' && !problems.length">No chords found for “{{ searched }}”. Check the spelling or try only the title.</template>
                </p>
                <p v-for="problem in problems" :key="problem" role="alert">{{ problem }}</p>

                <ul v-if="state === 'done' && results.length" class="rows">
                    <li v-for="r in results" :key="r.site + r.path">
                        <button type="button" class="row-link" :aria-pressed="picked === r" @click="pick(r)">
                            <span class="what"><span class="title">{{ r.title }}</span><span class="quiet">{{ r.artist }}{{ r.version > 1 ? `, version ${r.version}` : "" }}</span></span>
                            <span class="side">{{ siteNames[r.site] }}</span>
                        </button>
                    </li>
                </ul>

                <div v-if="state !== 'busy'" class="elsewhere">
                    <h2>Not here, or looking for a tab?</h2>
                    <template v-if="freetarURL">
                        <a class="btn btn-secondary" :href="freetarURL" target="_blank" rel="noopener">Search Freetar</a>
                        <p>Open the song there and press “Save to Guitarstack”.</p>
                    </template>
                    <p>
                        {{ freetarURL ? "Or open" : "Open" }} it on
                        <template v-for="(site, i) in elsewhere" :key="site.name">{{ i ? " or " : "" }}<a :href="site.url" target="_blank" rel="noopener">{{ site.name }}</a></template>, copy the text and <router-link to="/songs/new">paste it here</router-link>.
                    </p>
                </div>
            </section>

            <article v-if="picked" class="song-side" aria-label="Preview">
                <button type="button" class="btn btn-secondary back" @click="picked = null">All results</button>
                <div class="song-head">
                    <div>
                        <h1>{{ picked.title }}</h1>
                        <p>
                            {{ picked.artist }}<template v-if="song">, <a :href="song.source" target="_blank" rel="noopener">see it on {{ siteNames[picked.site] }}</a></template>
                        </p>
                    </div>
                    <div v-if="song" class="actions">
                        <router-link v-if="songId" class="btn btn-secondary" :to="songURL(songId)">Open in Songs</router-link>
                        <button v-else type="button" class="btn btn-primary" :disabled="saving" @click="save">{{ saving ? "Saving" : "Save to Songs" }}</button>
                    </div>
                </div>
                <p v-if="songError" role="alert">{{ songError }}</p>
                <ChordSheet v-if="song" class="preview" :content="song.chordPro" :german="german" />
                <p v-else-if="!songError" role="status" class="quiet">Loading the chords</p>
            </article>
            <p v-else-if="results.length && state === 'done'" class="song-side quiet hint">Pick a song to see its chords.</p>
        </div>
    </main>
</template>

<style scoped lang="scss">
form {
    margin-bottom: 32px;

    label {
        margin-bottom: 6px;
        font-weight: 500;
    }

    .field {
        display: flex;
        gap: 8px;
    }

    input {
        flex: 1;
        min-width: 0;
        min-height: 60px;
        padding: 0 16px;
        border: 2px solid var(--text);
        border-radius: 6px;
        background: var(--panel);
        color: var(--text);
        font-family: var(--heading);
        font-size: 1.75rem;
        font-weight: 700;
    }

    .btn {
        min-width: 84px;
        font-size: 1.1rem;
    }
}

.start {
    max-width: 60ch;
}

.elsewhere {
    margin-top: 32px;

    .btn {
        margin: 4px 0 8px;
    }

    h2 {
        margin: 0 0 4px;
        font-family: inherit;
        font-size: 1em;
        font-weight: 600;
    }
}

.preview {
    margin-top: 28px;
    font-size: 1.1rem;
}

.back {
    display: none;
}

@media (max-width: 767.98px) {
    .back {
        display: inline-flex;
        margin-bottom: 20px;
    }
}
</style>
