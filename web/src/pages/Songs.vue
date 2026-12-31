<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { keyInterval, parseChordPro, songKey, toGerman, transposeChord } from "../../../shared/chordpro.ts";
import { fretboardURL, readTuning, songChords } from "../../../shared/fretboard.ts";
import { INSTRUMENTS } from "../../../shared/instruments.ts";
import type { SetList } from "../../../shared/set-lists.ts";
import { chartsOf } from "../../../shared/song-charts.ts";
import { FASTEST, LAST_CAPO, playedWith, SLOWEST, stepsIn, within } from "../../../shared/song-settings.ts";
import { api, type Entry, message, neighbours, offline, songURL } from "../api.ts";
import { getSetting, releaseWakeLock, requestWakeLock } from "../app.ts";
import ChordChart from "../components/ChordChart.vue";
import ChordSheet from "../components/ChordSheet.vue";
import PartSwitch from "../components/PartSwitch.vue";
import SetListPicker from "../components/SetListPicker.vue";
import SetNav from "../components/SetNav.vue";
import SongVideo from "../components/SongVideo.vue";
import { followOnFretboard, FRETBOARD_TAB, sendToFretboard } from "../fretboard.ts";
import { getLibrary, getSong } from "../offline.ts";
import { canOpen, canOpenTab, playedFrom, setSongURL } from "../set-list.ts";
import { choose, forgetSettings, settingsOf, takeOver } from "../song-settings.ts";

const route = useRoute(), router = useRouter();
const { germanNotes: german, groupByArtist, chartInstrument } = getSetting();

const songs = ref<Entry[] | null>(null);
const setLists = ref<SetList[]>([]);
const listError = ref("");
const query = ref("");
const plain = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
const views = { all: "All", fav: "Favourites", opened: "Opened last" };
const view = ref<keyof typeof views>("all");
const shown = computed(() => {
    const found = (songs.value ?? []).filter((s) => plain(`${s.title} ${s.artist}`).includes(plain(query.value.trim())));
    return view.value === "fav" ? found.filter((s) => s.fav) : view.value === "opened" ? found.filter((s) => s.openedAt).sort((a, b) => b.openedAt!.localeCompare(a.openedAt!)).slice(0, 20) : found;
});
const groups = computed(() => {
    if (!groupByArtist || view.value === "opened") {
        return [{ artist: "", songs: shown.value }];
    }
    const byArtist = new Map<string, { artist: string; songs: Entry[] }>();
    for (const s of shown.value) {
        const name = plain(s.artist.trim());
        byArtist.has(name) ? byArtist.get(name)!.songs.push(s) : byArtist.set(name, { artist: s.artist.trim() || "Unknown artist", songs: [s] });
    }
    return [...byArtist.values()].sort((a, b) => a.artist.localeCompare(b.artist));
});

async function toggleFav(song: Entry) {
    const { songId, tabId } = song;
    song.fav = !song.fav;
    listError.value = "";
    try {
        await api("/library/fav", { songId, tabId, fav: song.fav });
    } catch (e) {
        song.fav = !song.fav;
        listError.value = message(e);
    }
}

const id = computed(() => String(route.params.id ?? ""));
const content = ref("");
const tabId = ref<string>();
const youtube = ref<string>();
const showVideo = ref(false);
const songError = ref("");
const sheet = computed(() => parseChordPro(content.value));
const current = computed(() => songs.value?.find((s) => s.songId === id.value));

// Key, capo, speed and chord shapes are kept for each song on all devices, the size for all songs on this one
const read = (name: string, fallback: number) => Number(localStorage.getItem(name) ?? fallback) || fallback;
/** How far the song sounds from what is written, in semitones up. */
const sound = ref(0);
/** The same outside of set lists. */
const usual = ref(0);
/** The fret picked for the capo. Null is where the song itself has it. */
const pickedCapo = ref<number | null>(null);
const capo = computed(() => pickedCapo.value ?? sheet.value.capo);
/** The chords that are played for a sound: the higher the capo, the lower they are. */
const played = (sound: number) => within(sound + sheet.value.capo - capo.value);
const steps = computed(() => played(sound.value));
const size = ref(read("song-size", 20));
const speed = ref(4);
watch(size, (v) => localStorage.setItem("song-size", String(v)));

/** The keys to choose from, by the semitones up from the song's own key, which comes first. */
const keys = computed(() => {
    const from = songKey(sheet.value);
    return from ? Array.from({ length: 12 }, (_, up) => transposeChord(from, keyInterval(from, up))).map((k) => german ? toGerman(k) : k) : [];
});
/** Where the way back leads: in a set list to the usual key, else to the one the song is written in. */
const home = computed(() => played(setId.value ? usual.value : 0));

/** Other chords with the capo where it is, so the song sounds higher or lower. */
function setKey(up: number) {
    sound.value = within(up - sheet.value.capo + capo.value);
    if (setId.value) {
        // Only for this evening. The song keeps its key everywhere else
        choose(id.value, { setKey: [setId.value, sound.value === usual.value ? null : sound.value] });
    } else {
        usual.value = sound.value;
        choose(id.value, { key: sound.value });
    }
}

const frets = computed(() => Array.from({ length: Math.max(LAST_CAPO, sheet.value.capo) + 1 }, (_, fret) => fret));

/** Moves the capo and the chords against each other, so the song sounds the same. */
function setCapo(fret: number) {
    pickedCapo.value = fret === sheet.value.capo ? null : fret;
    choose(id.value, { capo: pickedCapo.value });
}
/** The key that is heard, when it is not the one of the chords. */
const heard = computed(() => capo.value % 12 ? keys.value[within(steps.value + capo.value)] : undefined);

// ---- Instrument

const pickedInstrument = ref("");
const charts = computed(() => chartsOf(sheet.value, pickedInstrument.value, chartInstrument));

function setInstrument(name: string) {
    pickedInstrument.value = name;
    choose(id.value, { instrument: name });
}

// ---- Tuning Visualizer

const tuningVisualizer = ref<string | null>(null);
/** The song on the fretboard, or one of its chords. The names stay English, whatever the page shows. */
function fretboard(chord?: string) {
    const from = songKey(sheet.value);
    return tuningVisualizer.value
        ? fretboardURL(tuningVisualizer.value, {
            // Standard tuning is sent too, or the capo would land on whatever was set there last
            strings: readTuning(charts.value.tuning || (chords.value.length ? "standard" : "")),
            capo: capo.value,
            key: transposeChord(from, keyInterval(from, steps.value)),
            chord,
            chords: chords.value,
        })
        : "";
}
const songLink = computed(() => fretboard());
followOnFretboard(songLink);

// ---- Chords and their charts

const card = (chord: string) => ({ chord, name: german ? toGerman(chord) : chord, url: fretboard(chord), chart: charts.value.has(chord) });
const chords = computed(() => songChords(sheet.value, steps.value));
const cards = computed(() => chords.value.map(card).filter((c) => c.chart || c.url));
const showChords = ref(localStorage.getItem("song-chords") === "1");
watch(showChords, (v) => localStorage.setItem("song-chords", v ? "1" : "0"));

/** The shape picked for a chord, kept for each song. */
const shapes = ref<Record<string, string>>({});
function setShape(chord: string, shape: string) {
    const name = charts.value.shapeKey(chord);
    shapes.value[name] = shape;
    choose(id.value, { shape: [name, shape] });
}

const picked = ref<ReturnType<typeof card>>();
const bubble = ref<HTMLElement>();
async function pick(chord: string, at: Element) {
    picked.value = card(chord);
    sendToFretboard(picked.value.url);
    await nextTick();
    const el = bubble.value!;
    el.showPopover?.();
    grown?.disconnect();
    // It grows once the chart is there
    grown = new ResizeObserver(() => place(el, at));
    grown.observe(el);
}

let grown: ResizeObserver | undefined;

/** Below the chord, or above it near the end of the screen. On a low screen it goes beside it. */
function place(el: HTMLElement, at: Element) {
    const { left, right, top, bottom } = at.getBoundingClientRect(), { width, height } = el.getBoundingClientRect();
    const screen = document.documentElement.clientWidth, below = bottom + 6 + height <= innerHeight - 6, above = top - 6 - height >= 6;
    const x = below || above ? left - 12 : right + 6 + width <= screen - 12 ? right + 6 : left - 6 - width;
    const y = below ? bottom + 6 : above ? top - 6 - height : innerHeight - 6 - height;
    el.style.left = `${Math.max(12, Math.min(x, screen - width - 12))}px`;
    el.style.top = `${scrollY + Math.max(6, y)}px`;
}

// ---- Two columns

const side = ref<HTMLElement>();
const oneColumn = ref(localStorage.getItem("song-columns") === "1");
watch(oneColumn, (v) => v ? localStorage.setItem("song-columns", "1") : localStorage.removeItem("song-columns"));
/** The song is too long for the screen, but in two columns all of it fits. */
const fitsInTwo = ref(false);
const two = computed(() => fitsInTwo.value && !oneColumn.value);

/** Two columns only help when nobody has to scroll down the left one and back up for the right one. */
function measure() {
    const el = side.value?.querySelector<HTMLElement>(".sheet");
    if (!el) {
        fitsInTwo.value = false;
        return;
    }
    const now = el.classList.contains("two"), wide = el.offsetWidth >= 36 * parseFloat(getComputedStyle(el).fontSize);
    el.classList.remove("two");
    const isLong = el.getBoundingClientRect().bottom + scrollY > innerHeight;
    el.classList.add("two");
    // The lines of a tab can't wrap
    const cut = [...el.querySelectorAll("pre")].some((tab) => tab.scrollWidth > tab.clientWidth);
    fitsInTwo.value = wide && isLong && !cut && el.offsetHeight <= innerHeight - 48;
    el.classList.toggle("two", now);
}

let width = 0;
/** Not when only the height changes: opening a chorus should not move the words around. */
const resized = new ResizeObserver(([{ contentRect }]) => {
    if (contentRect.width !== width) {
        width = contentRect.width;
        measure();
    }
});
watch(side, (el) => {
    resized.disconnect();
    el && resized.observe(el);
});
watch([content, steps, size, showChords, showVideo], measure, { flush: "post" });
watch(two, (now) => {
    if (now) {
        stop(true);
        // Nothing scrolls, but the screen has to stay on while someone plays
        requestWakeLock();
    } else {
        releaseWakeLock();
    }
});

// ---- Scrolling

/** The last speed used is where a song without its own begins. */
function setSpeed(to: number) {
    speed.value = to;
    localStorage.setItem("song-speed", String(to));
    choose(id.value, { speed: to });
}

const scrolling = ref(false);
let frame = 0, last = 0, position = 0;

function step(now: number) {
    // After a pause of the browser, carry on from where the page is
    const passed = Math.min(now - last, 1000);
    last = now;
    // The reader may have scrolled by hand
    if (Math.abs(scrollY - position) > 2) {
        position = scrollY;
    }
    position += passed / 1000 * speed.value * 6;
    scrollTo({ top: position, behavior: "instant" });
    if (Math.ceil(position + innerHeight) >= document.documentElement.scrollHeight) {
        stop();
    } else {
        frame = requestAnimationFrame(step);
    }
}

function start() {
    if (scrolling.value || two.value) {
        return;
    }
    scrolling.value = true;
    // From now on this is the song's own speed, whatever the others are set to
    setSpeed(speed.value);
    last = performance.now();
    position = scrollY;
    frame = requestAnimationFrame(step);
    requestWakeLock();
}

function stop(stayAwake = false) {
    cancelAnimationFrame(frame);
    if (scrolling.value) {
        scrolling.value = false;
        stayAwake || releaseWakeLock();
    }
}

// ---- Set lists

const from = computed(() => id.value ? playedFrom(setLists.value, songs.value ?? [], route.query.set, (s) => s.songId === id.value) : undefined);
/** The set list whose key counts. It is taken from the address until the set lists are there. */
const setId = computed(() => !songs.value ? String(route.query.set ?? "") : from.value && from.value.at >= 0 ? from.value.list.id : "");
const showPicker = ref(false);
const goTo = (song?: Entry) => song && router.replace(setSongURL(song, from.value!.list.id));

/** Pedals that turn pages press the arrow keys. */
function turnPage(e: KeyboardEvent) {
    const inUse = (e.target as Element).closest?.("input, select, textarea, video, iframe, [popover], dialog");
    if (from.value && !inUse && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && /^Arrow(Left|Right)$/.test(e.key)) {
        goTo(e.key === "ArrowLeft" ? from.value.previous : from.value.next);
    }
}

let touch: { x: number; y: number } | undefined;

/** Not from the edge, where phones go back, and not on a row that scrolls sideways itself. */
function touchStart(e: TouchEvent) {
    touch = undefined;
    const { clientX: x, clientY: y } = e.touches[0];
    if (!from.value || e.touches.length > 1 || x < 24 || x > innerWidth - 24 || (visualViewport?.scale ?? 1) > 1) {
        return;
    }
    for (let el = e.target as Element | null; el && el !== e.currentTarget; el = el.parentElement) {
        if (el.matches("input, select, dialog") || (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX))) {
            return;
        }
    }
    touch = { x, y };
}

function touchEnd(e: TouchEvent) {
    const { clientX, clientY } = e.changedTouches[0], x = clientX - (touch?.x ?? clientX), y = clientY - (touch?.y ?? clientY);
    touch = undefined;
    if (Math.abs(x) > 80 && Math.abs(x) > 2 * Math.abs(y)) {
        goTo(x > 0 ? from.value?.previous : from.value?.next);
    }
}

// ---- Loading and removing

function opened() {
    if (current.value) {
        current.value.openedAt = new Date().toISOString();
    }
}

function showSettings() {
    const settings = settingsOf(id.value), { capo: at, speed: own, instrument: forOne, shapes: picks } = settings;
    sound.value = stepsIn(settings, setId.value);
    pickedCapo.value = at?.value ?? null;
    usual.value = stepsIn(settings);
    speed.value = own?.value ?? read("song-speed", 4);
    pickedInstrument.value = forOne?.value ?? "";
    shapes.value = Object.fromEntries(Object.entries(picks ?? {}).map(([chord, { value }]) => [chord, value]));
}

async function load() {
    try {
        ({ songs: songs.value, setLists: setLists.value } = await getLibrary());
        for (const { songId, settings } of songs.value) {
            songId && takeOver(songId, settings);
        }
        scrolling.value || showSettings();
        listError.value = "";
    } catch (e) {
        listError.value = message(e);
    }
}

async function open() {
    stop();
    picked.value = undefined;
    showPicker.value = false;
    content.value = songError.value = "";
    tabId.value = youtube.value = undefined;
    showVideo.value = false;
    const wanted = id.value;
    if (!wanted) {
        return;
    }
    showSettings();
    try {
        const answer = await getSong(wanted);
        if (id.value === wanted) {
            offline.value || takeOver(wanted, answer.settings);
            showSettings();
            content.value = answer.content;
            tabId.value = answer.tabId;
            youtube.value = answer.youtube;
            showVideo.value = Boolean(answer.youtube) && !localStorage.getItem(`song-video-closed:${wanted}`);
            opened();
            if (canOpenTab(answer.tabId)) {
                // Has the player ready before someone switches to the tab
                import("./Tab.vue").catch(() => {});
            }
            scrollTo({ top: 0 });
        }
    } catch (e) {
        if (id.value === wanted) {
            songError.value = message(e);
        }
    }
}

/** Picks up what was changed on another device while this page was in the background. */
async function refresh() {
    const wanted = id.value;
    if (document.hidden || !wanted || !content.value || scrolling.value) {
        return;
    }
    const answer = await getSong(wanted).catch(() => null);
    // The saved copy has nothing newer
    if (!answer || offline.value || id.value !== wanted) {
        return;
    }
    takeOver(wanted, answer.settings);
    scrolling.value || showSettings();
    content.value = answer.content;
    tabId.value = answer.tabId;
    if (youtube.value !== answer.youtube) {
        changeVideo(answer.youtube);
    }
}

/** A closed video stays closed for this song, on this device. */
function toggleVideo(show: boolean) {
    showVideo.value = show;
    if (show || !youtube.value) {
        localStorage.removeItem(`song-video-closed:${id.value}`);
    } else {
        localStorage.setItem(`song-video-closed:${id.value}`, "1");
    }
}

function changeVideo(id?: string) {
    youtube.value = id;
    showVideo.value = Boolean(id);
}

async function remove() {
    const { title } = sheet.value;
    const what = tabId.value ? `Delete the chords of “${title}”? The tab stays.` : `Delete “${title}”?`;
    if (!confirm(`${what} The file moves to the deleted folder on the server.`)) {
        return;
    }
    try {
        await api(`/song/${encodeURIComponent(id.value)}`, undefined, "DELETE");
        forgetSettings(id.value);
        await load();
        router.push("/songs");
    } catch (e) {
        songError.value = message(e);
    }
}

watch(() => sheet.value.title, (title) => document.title = `${title || "Songs"} - Guitarstack`);
watch(id, open);
watch(setId, showSettings);
watch(offline, (now) => {
    if (!now) {
        load();
        songError.value ? open() : refresh();
        askNeighbours();
    }
});
const askNeighbours = () => neighbours().then((n) => tuningVisualizer.value = n.tuningVisualizer, () => {});
onMounted(() => {
    open();
    load();
    askNeighbours();
    document.addEventListener("visibilitychange", refresh);
    addEventListener("resize", measure);
    addEventListener("keydown", turnPage);
    // Letters of another font are not as wide
    document.fonts.ready.then(measure);
});
onBeforeUnmount(() => {
    grown?.disconnect();
    resized.disconnect();
    removeEventListener("resize", measure);
    removeEventListener("keydown", turnPage);
    two.value && releaseWakeLock();
    document.removeEventListener("visibilitychange", refresh);
    stop();
});
</script>

<template>
    <main class="page">
        <div v-if="songs?.length === 0" class="empty">
            <h1>No songs yet</h1>
            <p>Chords and tabs you save, paste or upload show up here, ready to play.</p>
            <div class="actions">
                <router-link class="btn btn-primary" to="/find">Find a song</router-link>
                <router-link class="btn btn-secondary" to="/songs/write">Write a song</router-link>
                <router-link class="btn btn-secondary" to="/songs/new">Paste a song</router-link>
                <router-link class="btn btn-secondary" to="/new-tab">Upload tabs</router-link>
            </div>
        </div>

        <div v-else class="split" :class="{ picked: id }">
            <section v-if="from" class="list-side" :aria-label="`Songs in ${from.list.name}`">
                <h2 class="set-name">{{ from.list.name }}</h2>
                <div class="songs">
                    <ol class="rows">
                        <li v-for="(s, i) in from.songs" :key="`${s.songId} ${s.tabId}`">
                            <component :is="canOpen(s) ? 'router-link' : 'span'" class="row-link" :class="{ away: !canOpen(s) }" :to="canOpen(s) ? setSongURL(s, from.list.id) : undefined"
                                :replace="canOpen(s) || undefined" :aria-current="i === from.at ? 'true' : undefined">
                                <span class="quiet number">{{ i + 1 }}</span>
                                <span class="what"><span class="title">{{ s.title }}</span><span class="quiet">{{ canOpen(s) ? s.artist : "Tab, needs internet" }}</span></span>
                            </component>
                        </li>
                    </ol>
                </div>
            </section>
            <section v-else class="list-side" aria-label="Your songs">
                <h1 v-if="!id" class="visually-hidden">Songs</h1>
                <div class="tools">
                    <div>
                        <label for="song-search">Search your songs</label>
                        <input id="song-search" v-model="query" type="search" class="form-control" autocomplete="off">
                    </div>
                    <p v-if="offline && songs" class="quiet">These are the songs saved on this device. Adding and changing songs needs internet.</p>
                    <div v-else class="add">
                        <router-link class="btn btn-secondary" to="/songs/write">Write a song</router-link>
                        <router-link class="btn btn-secondary" to="/songs/new">Paste a song</router-link>
                        <router-link class="btn btn-secondary" to="/new-tab">Upload tabs</router-link>
                    </div>
                    <div class="views" role="group" aria-label="Show">
                        <button v-for="(name, v) in views" :key="v" type="button" :aria-pressed="view === v" @click="view = v">{{ name }}</button>
                    </div>
                </div>
                <p v-if="listError" role="alert">{{ listError }}</p>
                <p v-if="!songs && !listError" role="status" class="quiet">Loading your songs</p>
                <p v-else-if="songs && !shown.length" role="status" class="quiet">
                    <template v-if="query.trim()">No match for “{{ query.trim() }}”{{ view === "all" ? "" : ` in ${views[view]}` }}.</template>
                    <template v-else-if="view === 'fav'">Songs you mark with the star show up here.</template>
                    <template v-else>Songs you open show up here.</template>
                </p>
                <div v-else class="songs">
                    <template v-for="g in groups" :key="g.artist">
                        <h2 v-if="g.artist">{{ g.artist }}</h2>
                        <ul class="rows">
                            <li v-for="s in g.songs" :key="`${s.songId} ${s.tabId}`">
                                <span v-if="!canOpen(s)" class="row-link away">
                                    <span class="what"><span class="title">{{ s.title }}</span><span v-if="!g.artist">{{ s.artist }}</span><span>Tab, needs internet</span></span>
                                </span>
                                <router-link v-else class="row-link" :to="s.songId ? songURL(s.songId) : `/tab/${s.tabId}`" :aria-current="s.songId && s.songId === id ? 'true' : undefined">
                                    <span class="what"><span class="title">{{ s.title }}</span><span v-if="!g.artist" class="quiet">{{ s.artist }}</span></span>
                                    <span v-if="canOpenTab(s.tabId)" class="quiet">Tab</span>
                                    <span v-if="s.key" class="key">{{ german ? toGerman(s.key) : s.key }}</span>
                                </router-link>
                                <button type="button" class="star" :class="{ on: s.fav }" :aria-pressed="s.fav" :aria-label="`Favourite: ${s.title}`" :disabled="offline" @click="toggleFav(s)">
                                    <font-awesome-icon :icon="s.fav ? 'star' : ['far', 'star']" />
                                </button>
                            </li>
                        </ul>
                    </template>
                    <router-link v-if="shown.some((s) => s.songId) && view !== 'opened' && !query.trim()" class="print"
                        :to="{ path: '/print', query: view === 'fav' ? { only: 'fav' } : {} }">{{ view === "fav" ? "Print your favourites" : "Print your songs" }}</router-link>
                </div>
            </section>

            <article v-if="id" ref="side" class="song-side" @touchstart.passive="touchStart" @touchend.passive="touchEnd" @touchcancel.passive="touch = undefined">
                <SetNav v-if="from" :from="from" />
                <router-link v-else class="all" to="/songs">All songs</router-link>
                <p v-if="songError" role="alert">{{ songError }}</p>
                <p v-else-if="!content" role="status" class="quiet">Loading {{ current?.title ?? "the song" }}</p>
                <template v-if="content">
                    <div class="song-head">
                        <div>
                            <h1>{{ sheet.title || id }}</h1>
                            <p>
                                {{ sheet.artist }}<template v-if="capo && !keys.length">{{ sheet.artist ? ", " : "" }}capo {{ capo }}</template>
                            </p>
                            <PartSwitch v-if="canOpenTab(tabId)" :song-id="id" :tab-id="tabId" now="chords" :only-words="!keys.length" />
                        </div>
                        <div class="ways">
                            <button v-if="fitsInTwo && !scrolling" type="button" class="btn btn-secondary" @click="oneColumn = !oneColumn">{{ two ? "One column" : "Two columns" }}</button>
                            <button v-if="!scrolling && !two" type="button" class="btn btn-primary scroll" @click="start">Start scrolling</button>
                        </div>
                    </div>

                    <div class="controls">
                        <div v-if="keys.length" role="group" aria-label="Key">
                            <label class="quiet" for="song-key">Key</label>
                            <button type="button" class="btn btn-secondary" aria-label="Key down" @click="setKey(steps - 1)">−</button>
                            <select id="song-key" class="form-select" :value="steps" @change="setKey(Number(($event.target as HTMLSelectElement).value))">
                                <option v-for="(k, up) in keys" :key="up" :value="up">{{ k }}</option>
                            </select>
                            <button type="button" class="btn btn-secondary" aria-label="Key up" @click="setKey(steps + 1)">+</button>
                            <button v-if="steps !== home" type="button" class="reset" @click="setKey(home)">Back to {{ keys[home] }}</button>
                            <span v-if="setId && sound !== usual" class="quiet">Only in this set list</span>
                        </div>
                        <div v-if="keys.length" role="group" aria-label="Capo">
                            <label class="quiet" for="song-capo">Capo</label>
                            <select id="song-capo" class="form-select" :value="capo" @change="setCapo(Number(($event.target as HTMLSelectElement).value))">
                                <option v-for="fret in frets" :key="fret" :value="fret">{{ fret || "None" }}</option>
                            </select>
                            <button v-if="capo !== sheet.capo" type="button" class="reset" @click="setCapo(sheet.capo)">{{ sheet.capo ? `Back to ${sheet.capo}` : "Remove" }}</button>
                            <span v-if="heard" class="quiet heard" role="status">Sounds in {{ heard }}</span>
                        </div>
                        <a v-if="songLink" class="btn btn-secondary" :href="songLink" :target="FRETBOARD_TAB">Show on fretboard</a>
                        <div role="group" aria-label="Text size">
                            <span class="quiet">Text size</span>
                            <button type="button" class="btn btn-secondary" aria-label="Smaller text" :disabled="size <= 14" @click="size -= 2">−</button>
                            <output>{{ size }}</output>
                            <button type="button" class="btn btn-secondary" aria-label="Larger text" :disabled="size >= 40" @click="size += 2">+</button>
                        </div>
                        <button v-if="!offline" type="button" class="btn btn-secondary video-button" :aria-expanded="showVideo" @click="toggleVideo(!showVideo)">
                            {{ !youtube ? "Add a video" : showVideo ? "Close video" : "Show video" }}
                        </button>
                    </div>

                    <SongVideo v-if="showVideo && !offline" :key="id" :song-id="id" :youtube="youtube" :has-tab="Boolean(tabId)" :title="sheet.title || id" :artist="sheet.artist" @change="changeVideo"
                        @play="start" @pause="stop()"
                        @close="showVideo = false" />

                    <details v-if="chords.length" :key="id" class="chord-list" :open="showChords" @toggle="showChords = ($event.target as HTMLDetailsElement).open">
                        <summary>Chords in this song</summary>
                        <div v-if="showChords" class="for">
                            <label for="song-instrument" class="visually-hidden">Charts for</label>
                            <select id="song-instrument" class="form-select" :value="charts.instrument" @change="setInstrument(($event.target as HTMLSelectElement).value)">
                                <option v-for="({ name }, i) in INSTRUMENTS" :key="i" :value="i">{{ name }}</option>
                            </select>
                        </div>
                        <p v-if="showChords && !cards.length" class="no-charts">No guitar charts for the tuning {{ charts.tuning }}.</p>
                        <ul v-else-if="showChords">
                            <li v-for="c in cards" :key="c.chord">
                                <ChordChart v-bind="c" :defines="charts.defines" :instrument="charts.instrument" :picked="shapes[charts.shapeKey(c.chord)]" in-row @pick="setShape(c.chord, $event)" />
                            </li>
                        </ul>
                    </details>

                    <ChordSheet :content="content" :steps="steps" :german="german" :class="{ two }" :tappable="cards.length > 0" :style="{ fontSize: `${size}px` }" @pick="pick" />
                    <div v-if="picked" ref="bubble" class="bubble" popover role="dialog" :aria-label="`Chord ${picked.name}`">
                        <ChordChart :key="picked.chord" v-bind="picked" :defines="charts.defines" :instrument="charts.instrument" :picked="shapes[charts.shapeKey(picked.chord)]"
                            @pick="setShape(picked.chord, $event)" />
                    </div>

                    <router-link v-if="from?.next" class="btn btn-secondary next" :to="setSongURL(from.next, from.list.id)" replace>Next: {{ from.next.title }}</router-link>
                    <p v-else-if="from && from.at >= 0" class="next quiet">That was the last song in {{ from.list.name }}.</p>

                    <footer>
                        <span v-if="offline" class="quiet">Editing needs internet.</span>
                        <template v-else>
                            <router-link :to="{ path: `${songURL(id)}/edit`, query: route.query }">Edit</router-link>
                            <button type="button" @click="showPicker = true">Add to a set list</button>
                            <button type="button" @click="remove">Delete</button>
                        </template>
                        <a v-if="/^https?:/.test(sheet.source)" :href="sheet.source" target="_blank" rel="noopener">Where it came from</a>
                    </footer>
                    <SetListPicker v-if="showPicker" :song="{ songId: id, tabId }" :title="sheet.title || id" :lists="setLists" @changed="load" @close="showPicker = false" />

                    <div v-if="scrolling" class="scroll-bar" role="group" aria-label="Scrolling">
                        <span class="quiet">Speed</span>
                        <button type="button" class="btn btn-secondary" aria-label="Slower" :disabled="speed <= SLOWEST" @click="setSpeed(speed - 1)">−</button>
                        <output>{{ speed }}</output>
                        <button type="button" class="btn btn-secondary" aria-label="Faster" :disabled="speed >= FASTEST" @click="setSpeed(speed + 1)">+</button>
                        <button type="button" class="btn btn-primary" @click="stop()">Stop</button>
                    </div>
                </template>
            </article>
            <p v-else class="song-side quiet">Pick a song to play it.</p>
        </div>
    </main>
</template>

<style scoped lang="scss">
.empty {
    max-width: 50ch;
    padding: 40px 0;

    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 24px;
    }
}

.tools {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 16px;

    > div {
        width: 100%;
    }

    label {
        margin-bottom: 6px;
        font-weight: 500;
    }
}

.add {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

.songs {
    h2 {
        margin: 24px 0 8px;
        font-size: 1.12rem;
    }

    li {
        display: flex;
        align-items: center;
    }
}

.print {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-top: 8px;
}

.star {
    flex: none;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--muted);

    &:hover {
        background: var(--pick);
        color: var(--text);
    }

    &.on {
        color: var(--chord);
    }

    &:disabled {
        background: none;
    }
}

.away {
    color: var(--muted);

    .what > span {
        display: block;
    }

    &:hover {
        background: none;
    }
}

.key {
    font-family: var(--heading);
    font-size: 1.12em;
    font-weight: 700;
    color: var(--chord);
}

.set-name {
    margin-bottom: 12px;
    font-size: 1.4rem;
    overflow-wrap: anywhere;
}

.number {
    min-width: 1.2em;
    font-variant-numeric: tabular-nums;
}

.next {
    margin-top: 40px;
}

.all {
    display: none;
    align-items: center;
    min-height: 44px;
}

.controls {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 24px;
    margin: 24px 0 28px;
    padding: 12px 0;
    border: solid var(--line);
    border-width: 1px 0;

    > div {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
    }

    .quiet {
        margin-right: 6px;
        white-space: nowrap;
    }
}

.ways {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

.controls div .btn,
.scroll-bar .btn-secondary {
    width: 44px;
    padding: 0;
    font-size: 1.2rem;
}

.controls select {
    width: 88px;
    padding: 0 28px 0 10px;
    background-position: right 8px center;
    font-weight: 600;
}

.controls .heard {
    margin-left: 6px;
}

.reset {
    min-height: 44px;
    padding: 0 8px;
    border: 0;
    background: none;
    color: var(--chord);
    text-decoration: underline;
    white-space: nowrap;

    &:hover {
        color: var(--text);
    }
}

.chord-list {
    position: relative;
    margin: -16px 0 28px;

    summary {
        width: fit-content;
        padding: 10px 0;
        font-weight: 500;
    }

    // On the line of the heading, so that the charts don't move the words down any further
    .for {
        position: absolute;
        top: 0;
        left: 180px;
    }

    .no-charts {
        margin: 8px 0 0;
        color: var(--muted);
    }

    ul {
        display: flex;
        gap: 12px;
        margin: 4px 0 0;
        padding: 0 0 8px;
        // One row that scrolls sideways, so that the words stay in sight
        overflow-x: auto;
        list-style: none;
    }
}

.bubble {
    position: absolute;
    inset: auto;
    margin: 0;
    padding: 10px 14px;
    border: 1px solid var(--edge);
    border-radius: 6px;
    background: var(--bg);
    color: var(--text);
}

output {
    min-width: 48px;
    text-align: center;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}

footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 24px;
    margin-top: 48px;
    padding-top: 12px;
    border-top: 1px solid var(--line);

    a,
    button {
        display: inline-flex;
        align-items: center;
        min-height: 44px;
        padding: 0;
        border: 0;
        background: none;
        color: var(--chord);
        text-decoration: underline;

        &:hover {
            color: var(--text);
        }
    }
}

.scroll-bar {
    position: sticky;
    bottom: 16px;
    display: flex;
    align-items: center;
    gap: 4px;
    width: fit-content;
    margin: 24px 0 0 auto;
    padding: 8px 8px 8px 16px;
    border: 1px solid var(--edge);
    border-radius: 6px;
    background: var(--bg);

    .btn-primary {
        margin-left: 12px;
    }
}

@media (min-width: 1200px) {
    .chord-list ul {
        flex-wrap: wrap;
    }
}

@media (min-width: 768px) {
    .list-side {
        position: sticky;
        top: 24px;
        display: flex;
        flex-direction: column;
        max-height: calc(100vh - 48px);
    }

    .songs {
        overflow-y: auto;
    }
}

@media (max-width: 767.98px) {
    .all {
        display: inline-flex;
    }

    // Text size and video share a line, so that the song starts higher up
    .controls {
        gap: 12px;
        margin: 16px 0 20px;

        output {
            min-width: 36px;
        }
    }

    a.next {
        width: 100%;
        min-height: 56px;
    }

    .ways,
    .scroll {
        width: 100%;
        min-height: 56px;
        font-size: 1.12rem;
    }

    .scroll-bar {
        bottom: calc(96px + env(safe-area-inset-bottom));
    }
}
</style>
