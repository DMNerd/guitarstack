<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { keyInterval, toGerman, transposeChord } from "../../../shared/chordpro.ts";
import { isIn, MAX_SONGS, moved, type SetList, songsOf } from "../../../shared/set-lists.ts";
import { playedWith } from "../../../shared/song-settings.ts";
import { api, type Entry, message, offline } from "../api.ts";
import { getSetting } from "../app.ts";
import { getLibrary } from "../offline.ts";
import { canOpen, setSongURL } from "../set-list.ts";
import { settingsOf, takeOver } from "../song-settings.ts";

const route = useRoute(), router = useRouter();
const { germanNotes: german } = getSetting();

const library = ref<Entry[]>([]);
const lists = ref<SetList[] | null>(null);
const error = ref("");
const id = computed(() => String(route.params.id ?? ""));
const list = computed(() => lists.value?.find((l) => l.id === id.value));
const songs = computed(() => list.value ? songsOf(list.value, library.value) : []);
const count = (l: SetList) => l.songs.length === 1 ? "1 song" : `${l.songs.length} songs`;
/** What happened, for those who can't see it. */
const said = ref("");

/** The key the song is played in, which may not be the one it is written in. */
function keyOf({ key, capo: written, songId }: Entry) {
    if (!key) {
        return "";
    }
    const { steps } = playedWith(songId ? settingsOf(songId) : {}, written, id.value);
    const played = transposeChord(key, keyInterval(key, steps));
    return german ? toGerman(played) : played;
}

async function load() {
    try {
        const all = await getLibrary();
        for (const { songId, settings } of all.songs) {
            songId && takeOver(songId, settings);
        }
        library.value = all.songs;
        lists.value = all.setLists;
        return true;
    } catch (e) {
        error.value = message(e);
        return false;
    }
}

// ---- Changing

const wantsToEdit = ref(false);
/** An empty set list has nothing to play yet. */
const editing = computed(() => !offline.value && Boolean(list.value) && (wantsToEdit.value || !songs.value.length));
watch(id, () => {
    wantsToEdit.value = false;
    query.value = said.value = error.value = "";
});

const newName = ref("");
async function create() {
    error.value = "";
    try {
        const made = await api<{ id: string }>("/set-lists", { name: newName.value, songs: [] });
        newName.value = "";
        await load();
        await router.push(`/set-lists/${made.id}`);
    } catch (e) {
        error.value = message(e);
    }
}

const waiting = new Set<SetList>();
let saving = false;

/** One request at a time. What changes meanwhile goes with the next one. */
async function save(changed: SetList) {
    waiting.add(changed);
    if (saving) {
        return;
    }
    saving = true;
    error.value = "";
    try {
        for (const l of waiting) {
            waiting.delete(l);
            const { version } = await api<{ version: number }>(`/set-lists/${l.id}`, { name: l.name, songs: l.songs, version: l.version });
            l.version = version;
        }
    } catch (e) {
        // Shows what the server has, so that nobody trusts an order that isn't saved
        waiting.clear();
        await load();
        error.value = message(e);
    } finally {
        saving = false;
    }
}

function setSongs(next: Entry[]) {
    wantsToEdit.value = true;
    list.value!.songs = next.map(({ songId, tabId }) => ({ songId, tabId }));
    save(list.value!);
}

function rename(e: Event) {
    const input = e.target as HTMLInputElement, name = input.value.trim();
    if (name && name !== list.value!.name) {
        list.value!.name = name;
        save(list.value!);
    }
    input.value = list.value!.name;
}

function move(from: number, to: number) {
    if (to < 0 || to >= songs.value.length || to === from) {
        return;
    }
    const { title } = songs.value[from];
    setSongs(moved(songs.value, from, to));
    said.value = `${title} is now number ${to + 1} of ${songs.value.length}.`;
}

/** Moving the row takes the focus away from its buttons. */
async function step(from: number, by: number) {
    move(from, from + by);
    await nextTick();
    const buttons = [...rows.value!.children[from + by].querySelectorAll<HTMLButtonElement>(".step")];
    (by < 0 ? buttons : buttons.reverse()).find((b) => !b.disabled)?.focus();
}

async function takeOut(at: number) {
    const { title } = songs.value[at];
    setSongs(songs.value.toSpliced(at, 1));
    said.value = `${title} was taken out.`;
    await nextTick();
    (rows.value?.children[Math.min(at, songs.value.length - 1)]?.querySelector<HTMLElement>(".out") ?? search.value)?.focus();
}

async function remove() {
    if (!confirm(`Delete the set list “${list.value!.name}”? The songs stay.`)) {
        return;
    }
    try {
        await api(`/set-lists/${id.value}`, undefined, "DELETE");
        await load();
        router.push("/set-lists");
    } catch (e) {
        error.value = message(e);
    }
}

// ---- Dragging

const rows = ref<HTMLElement>();
const drag = ref<{ from: number; to: number; by: number; height: number }>();
let grabbedAt = 0, middles: number[] = [];

function grab(e: PointerEvent, from: number) {
    if (e.button) {
        return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    grabbedAt = e.pageY;
    const boxes = [...rows.value!.children].map((row) => row.getBoundingClientRect());
    middles = boxes.map((b) => b.top + b.height / 2);
    drag.value = { from, to: from, by: 0, height: boxes[from].height };
}

/** The rows only look as if they moved. Their order changes at the end, or the finger would lose its row. */
function pull(e: PointerEvent) {
    const d = drag.value;
    if (!d) {
        return;
    }
    if (e.clientY < 80 || e.clientY > innerHeight - 140) {
        scrollBy({ top: e.clientY < 80 ? -12 : 12, behavior: "instant" });
    }
    d.by = e.pageY - grabbedAt;
    const middle = middles[d.from] + d.by;
    d.to = middles.filter((m, i) => i !== d.from && m < middle).length;
}

function drop() {
    const d = drag.value;
    drag.value = undefined;
    d && move(d.from, d.to);
}

function shift(i: number) {
    const d = drag.value;
    if (!d) {
        return undefined;
    }
    const by = i === d.from ? d.by : i > d.from && i <= d.to ? -d.height : i < d.from && i >= d.to ? d.height : 0;
    return { transform: `translateY(${by}px)` };
}

// ---- Adding songs

const query = ref("");
const search = ref<HTMLInputElement>();
const AT_ONCE = 30;
const plain = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
const others = computed(() => library.value.filter((s) => !isIn(songs.value, s) && plain(`${s.title} ${s.artist}`).includes(plain(query.value.trim()))));

function add(song: Entry) {
    setSongs([...songs.value, song]);
    said.value = `${song.title} was added as number ${songs.value.length}.`;
    // The button that was pressed is gone now
    search.value?.focus({ preventScroll: true });
}

function refresh() {
    if (!document.hidden && !editing.value && !saving) {
        load();
    }
}
watch(offline, (now) => now || refresh());
watch([list, id], () => document.title = `${list.value?.name ?? "Set lists"} - Guitarstack`);
onMounted(() => {
    load();
    document.addEventListener("visibilitychange", refresh);
});
onBeforeUnmount(() => document.removeEventListener("visibilitychange", refresh));
</script>

<template>
    <main class="page">
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-if="!lists && !error" role="status" class="quiet">Loading your set lists</p>
        <div v-if="lists" class="split" :class="{ picked: id }">
            <section class="list-side" aria-label="Your set lists">
                <h1 v-if="!id">Set lists</h1>
                <p v-if="offline" class="quiet">Changing set lists needs internet.</p>
                <form v-else class="new" @submit.prevent="create">
                    <label for="set-name">New set list</label>
                    <div>
                        <input id="set-name" v-model="newName" class="form-control" autocomplete="off" maxlength="100" required>
                        <button class="btn btn-secondary">Create</button>
                    </div>
                </form>
                <ul v-if="lists.length" class="rows">
                    <li v-for="l in lists" :key="l.id">
                        <router-link class="row-link" :to="`/set-lists/${l.id}`" :aria-current="l.id === id ? 'true' : undefined">
                            <span class="what"><span class="title">{{ l.name }}</span></span>
                            <span class="side">{{ count(l) }}</span>
                        </router-link>
                    </li>
                </ul>
                <p v-else class="quiet">Put songs in the order you play them, then go from one to the next without searching.</p>
            </section>

            <article v-if="id" class="song-side">
                <router-link class="all" to="/set-lists">All set lists</router-link>
                <p v-if="!list">This set list was deleted.</p>
                <template v-else>
                    <div class="song-head">
                        <div>
                            <h1>{{ list.name }}</h1>
                            <p>{{ count(list) }}</p>
                        </div>
                        <div class="actions">
                            <router-link v-if="!editing && songs.some((s) => s.songId)" class="btn btn-secondary" :to="{ path: '/print', query: { set: id } }">Print</router-link>
                            <button v-if="!offline && songs.length" type="button" class="btn btn-secondary" @click="wantsToEdit = !wantsToEdit">{{ editing ? "Done" : "Edit" }}</button>
                            <router-link v-if="!editing && songs.some(canOpen)" class="btn btn-primary" :to="setSongURL(songs.find(canOpen)!, id)">Start playing</router-link>
                        </div>
                    </div>
                    <p class="visually-hidden" role="status">{{ said }}</p>

                    <ol v-if="!editing" class="rows">
                        <li v-for="(s, i) in songs" :key="`${s.songId} ${s.tabId}`">
                            <component :is="canOpen(s) ? 'router-link' : 'span'" class="row-link" :class="{ away: !canOpen(s) }" :to="canOpen(s) ? setSongURL(s, id) : undefined">
                                <span class="number">{{ i + 1 }}</span>
                                <span class="what"><span class="title">{{ s.title }}</span><span class="quiet">{{ canOpen(s) ? s.artist : "Tab, needs internet" }}</span></span>
                                <span v-if="!s.songId && canOpen(s)" class="quiet">Tab</span>
                                <span v-if="keyOf(s)" class="key">{{ keyOf(s) }}</span>
                            </component>
                        </li>
                    </ol>

                    <template v-else>
                        <div class="name">
                            <label for="set-rename">Name</label>
                            <input id="set-rename" class="form-control" :value="list.name" autocomplete="off" maxlength="100" @change="rename">
                        </div>
                        <ol v-if="songs.length" ref="rows" class="rows" :class="{ dragging: drag }">
                            <li v-for="(s, i) in songs" :key="`${s.songId} ${s.tabId}`" :class="{ held: drag?.from === i }" :style="shift(i)">
                                <span class="handle" title="Drag to move" @pointerdown="grab($event, i)" @pointermove="pull" @pointerup="drop" @pointercancel="drag = undefined">{{ i + 1 }}</span>
                                <span class="what"><span class="title">{{ s.title }}</span><span class="quiet">{{ s.artist }}</span></span>
                                <button type="button" class="step" :aria-label="`Move up: ${s.title}`" :disabled="i === 0" @click="step(i, -1)">↑</button>
                                <button type="button" class="step" :aria-label="`Move down: ${s.title}`" :disabled="i === songs.length - 1" @click="step(i, 1)">↓</button>
                                <button type="button" class="out" :aria-label="`Take out: ${s.title}`" @click="takeOut(i)"><font-awesome-icon icon="xmark" /></button>
                            </li>
                        </ol>

                        <h2>Add songs</h2>
                        <p v-if="songs.length >= MAX_SONGS" class="quiet">This set list is full. It can have {{ MAX_SONGS }} songs.</p>
                        <template v-else>
                            <label for="set-search">Search your songs</label>
                            <input id="set-search" ref="search" v-model="query" type="search" class="form-control" autocomplete="off">
                            <ul v-if="others.length" class="rows more">
                                <li v-for="s in others.slice(0, AT_ONCE)" :key="`${s.songId} ${s.tabId}`">
                                    <button type="button" class="row-link" :aria-label="`Add ${s.title}`" @click="add(s)">
                                        <span class="what"><span class="title">{{ s.title }}</span><span class="quiet">{{ s.artist }}</span></span>
                                        <span v-if="!s.songId" class="quiet">Tab</span>
                                        <font-awesome-icon icon="plus" />
                                    </button>
                                </li>
                            </ul>
                            <p v-else
                                class="quiet">{{ query.trim() ? `No other song matches “${query.trim()}”.` : library.length ? "All your songs are in this set list." : "You have no songs yet." }}</p>
                            <p v-if="others.length > AT_ONCE" class="quiet">{{ others.length - AT_ONCE }} more. Search to find them.</p>
                        </template>
                        <button type="button" class="delete" @click="remove">Delete this set list</button>
                    </template>
                </template>
            </article>
            <p v-else-if="lists.length" class="song-side quiet">Pick a set list to play it.</p>
        </div>
    </main>
</template>

<style scoped lang="scss">
.list-side h1 {
    font-size: 2rem;
}

.new {
    margin-bottom: 20px;

    div {
        display: flex;
        gap: 8px;
    }
}

label {
    margin-bottom: 6px;
    font-weight: 500;
}

.song-side {
    .rows {
        margin-top: 24px;
    }

    h2 {
        margin: 40px 0 12px;
        font-size: 1.4rem;
    }

    .more {
        margin: 12px 0;
    }
}

.number {
    min-width: 1.5em;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
}

.key {
    font-family: var(--heading);
    font-size: 1.12em;
    font-weight: 700;
    color: var(--chord);
}

.away {
    color: var(--muted);

    &:hover {
        background: none;
        color: var(--muted);
    }
}

.name {
    max-width: 420px;
    margin-top: 24px;
}

ol > li:has(.handle) {
    display: flex;
    align-items: center;
    background: var(--bg);

    .what {
        flex: 1;
        min-width: 0;
        padding: 10px 8px;
        overflow-wrap: anywhere;
    }

    .title {
        display: block;
        font-size: 1.12em;
        font-weight: 600;
        line-height: 1.25;
    }

    button {
        flex: none;
        width: 44px;
        height: 44px;
        border: 0;
        border-radius: 6px;
        background: none;
        color: var(--text);

        &:hover {
            background: var(--pick);
        }

        &:disabled {
            background: none;
            color: var(--line);
        }
    }
}

.handle {
    display: flex;
    flex: none;
    align-self: stretch;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 52px;
    min-height: 44px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    cursor: grab;
    // The finger moves the row here, not the page
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;

    // Three lines, like strings
    &::before {
        content: "";
        width: 14px;
        height: 11px;
        border: solid var(--edge);
        border-width: 1px 0;
        background: linear-gradient(var(--edge), var(--edge)) center / 100% 1px no-repeat;
    }
}

.dragging > li {
    transition: transform 0.12s;

    &.held {
        position: relative;
        z-index: 1;
        background: var(--pick);
        transition: none;

        .handle {
            cursor: grabbing;
        }
    }
}

.delete {
    display: block;
    min-height: 44px;
    margin-top: 32px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--chord);
    text-decoration: underline;

    &:hover {
        color: var(--text);
    }
}

.all {
    display: none;
    align-items: center;
    min-height: 44px;
}

@media (prefers-reduced-motion: reduce) {
    .dragging > li {
        transition: none;
    }
}

@media (max-width: 767.98px) {
    .all {
        display: inline-flex;
    }
}
</style>
