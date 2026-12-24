<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api, message, neighbours, offline, songURL } from "../api.ts";
import { getSetting } from "../app.ts";
import ChordSheet from "../components/ChordSheet.vue";

interface Result {
    site: Site;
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
type Site = keyof typeof siteNames;
const route = useRoute(), router = useRouter();
const german = getSetting().germanNotes;

const query = ref(String(route.query.q ?? ""));
const searched = ref("");
const state = ref<"start" | "busy" | "done" | "failed">("start");
const results = ref<Result[]>([]);
const problem = ref("");
const site = ref<Site>("akordy");

const picked = ref<Result | null>(null);
const song = ref<Song | null>(null);
const songId = ref<string>();
const songError = ref("");
const saving = ref(false);

// The first one is the main one, which Enter uses. Ultimate Guitar and Songsterr allow no searches
// by other programs, so their own pages open. A Freetar that runs next to Guitarstack takes the
// place of Ultimate Guitar. Undefined until the server has said whether there is one.
const freetar = ref<string | null>();
const providers = computed(() => [
    freetar.value
        ? { name: "Freetar", open: (q: string) => `${freetar.value}/search?${new URLSearchParams({ search_term: q })}` }
        : { name: "Ultimate Guitar", open: (q: string) => `https://www.ultimate-guitar.com/search.php?${new URLSearchParams({ search_type: "title", value: q })}` },
    { name: "Songsterr", open: (q: string) => `https://www.songsterr.com/?${new URLSearchParams({ pattern: q })}` },
    { name: siteNames.akordy, site: "akordy" as const },
    { name: siteNames.velky, site: "velky" as const },
]);
const input = useTemplateRef("input");

function searchOn(provider: typeof providers.value[number]) {
    const q = query.value.trim();
    if (!q) {
        input.value?.focus();
    } else if ("open" in provider) {
        open(provider.open!(q), "_blank", "noopener");
    } else {
        search(provider.site!, q);
    }
}

async function search(from: Site, q: string) {
    router.replace({ query: { q, site: from } });
    searched.value = q;
    site.value = from;
    state.value = "busy";
    problem.value = "";
    results.value = [];
    picked.value = song.value = null;
    // A newer search may start while this one runs
    const current = () => searched.value === q && site.value === from;
    try {
        const answer = await api<{ results: Result[] }>(`/find?${new URLSearchParams({ q, site: from })}`);
        if (current()) {
            results.value = answer.results;
            state.value = "done";
        }
    } catch (e) {
        if (current()) {
            problem.value = message(e);
            state.value = "failed";
        }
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
    const from = String(route.query.site ?? "");
    if (query.value && Object.hasOwn(siteNames, from)) {
        search(from as Site, query.value);
    }
    askNeighbours();
});
const askNeighbours = () => neighbours().then((o) => freetar.value = o.freetar, () => freetar.value = null);
watch(offline, (now) => !now && askNeighbours());
</script>

<template>
    <main class="page">
        <h1 class="visually-hidden">Find a song</h1>
        <p v-if="offline">Finding new songs needs internet. <router-link to="/songs">Your saved songs</router-link> open without it.</p>
        <form v-else role="search" @submit.prevent="freetar !== undefined && searchOn(providers[0])">
            <label for="find">Song or artist</label>
            <input id="find" ref="input" v-model="query" type="search" autocomplete="off" enterkeyhint="search" :autofocus="!route.query.q">
            <div class="ways" role="group" aria-labelledby="search-on">
                <span id="search-on">Search on</span>
                <template v-if="freetar !== undefined">
                    <button v-for="(p, i) in providers" :key="p.name" :type="i ? 'button' : 'submit'" class="btn" :class="i ? 'btn-secondary' : 'btn-primary'"
                        @click="i && searchOn(p)">{{ p.name }}</button>
                </template>
            </div>
            <p class="quiet">
                <template v-if="freetar">Freetar and Songsterr open in a new tab. In Freetar, press “Save to Guitarstack” on the song you want.</template>
                <template v-else-if="freetar === null">Ultimate Guitar and Songsterr open in a new tab.</template>
                You can <router-link to="/songs/new">paste a song</router-link> from any site.
            </p>
        </form>

        <div v-if="state !== 'start'" class="split" :class="{ picked }">
            <section class="list-side" aria-label="Results">
                <p role="status" class="quiet">
                    <template v-if="state === 'busy'">Searching {{ siteNames[site] }} for “{{ searched }}”</template>
                    <template v-else-if="results.length">{{ results.length }} {{ results.length === 1 ? "result" : "results" }} on {{ siteNames[site] }} for “{{ searched }}”</template>
                    <template v-else-if="state === 'done'">{{ siteNames[site] }} has no chords for “{{ searched }}”. Check the spelling or try only the title.</template>
                </p>
                <p v-if="problem" role="alert">{{ problem }}</p>

                <ul v-if="state === 'done' && results.length" class="rows">
                    <li v-for="r in results" :key="r.site + r.path">
                        <button type="button" class="row-link" :aria-pressed="picked === r" @click="pick(r)">
                            <span class="what"><span class="title">{{ r.title }}</span><span class="quiet">{{ r.artist }}{{ r.version > 1 ? `, version ${r.version}` : "" }}</span></span>
                        </button>
                    </li>
                </ul>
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
    margin-bottom: 40px;

    label {
        margin-bottom: 6px;
        font-weight: 500;
    }

    input {
        width: 100%;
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

    p {
        margin: 12px 0 0;
    }
}

.ways {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 48px;
    margin-top: 12px;

    span {
        margin-right: 4px;
    }

    .btn {
        min-height: 48px;
        padding-inline: 20px;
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
