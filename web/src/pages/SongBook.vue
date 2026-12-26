<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { keyInterval, parseChordPro, songKey, toGerman, transposeChord } from "../../../shared/chordpro.ts";
import { type SetList, songsOf } from "../../../shared/set-lists.ts";
import { type Entry, message } from "../api.ts";
import { getSetting } from "../app.ts";
import ChordSheet from "../components/ChordSheet.vue";
import { getSheets, type Song } from "../offline.ts";
import { settingsOf, takeOver } from "../song-settings.ts";

// Songs on paper: a list of contents and the chord sheets, printed by the browser, which can also make a PDF.
// Browsers can't tell which page a song lands on, so the songs are numbered instead of the pages.

const route = useRoute(), router = useRouter();
const { germanNotes: german } = getSetting();

const library = ref<Entry[]>();
const setLists = ref<SetList[]>([]);
let sheets: Record<string, Song> = {};
const error = ref("");

/** What is printed: all songs, the favourites, or a set list by its id. */
const what = computed(() => typeof route.query.set === "string" ? route.query.set : route.query.only === "fav" ? "fav" : "all");
const pick = (to: string) => router.replace({ query: to === "all" ? {} : to === "fav" ? { only: "fav" } : { set: to } });
const setList = computed(() => setLists.value.find((l) => l.id === what.value));
const name = computed(() => what.value === "all" ? "Songs" : what.value === "fav" ? "Favourites" : setList.value?.name ?? "");

const book = computed(() => {
    const all = library.value ?? [];
    const entries = setList.value ? songsOf(setList.value, all) : what.value === "all" ? all : what.value === "fav" ? all.filter((s) => s.fav) : [];
    // In a set list the numbers are the same as on the screen, so a song with only a tab keeps its place
    return entries.filter((s) => setList.value || s.songId).map((s, i) => {
        const content = s.songId && Object.hasOwn(sheets, s.songId) ? sheets[s.songId].content : "", sheet = parseChordPro(content);
        const written = songKey(sheet), steps = s.songId ? settingsOf(s.songId).key?.value ?? 0 : 0;
        const key = written && transposeChord(written, keyInterval(written, steps));
        return { id: s.songId ?? `tab ${s.tabId}`, number: i + 1, title: s.title, artist: s.artist, content, steps, capo: sheet.capo, key: german ? toGerman(key) : key };
    });
});
const printed = computed(() => book.value.filter((s) => s.content));
const onlyTabs = computed(() => {
    const songs = setList.value
        ? book.value.filter((s) => !s.content)
        : what.value === "all" || what.value === "fav"
        ? (library.value ?? []).filter((s) => !s.songId && (what.value === "all" || s.fav))
        : [];
    return songs.length;
});

const SIZES = { 10: "Small", 12: "Normal", 15: "Large" };
const savedSize = Number(localStorage.getItem("print-size"));
const size = ref(savedSize in SIZES ? savedSize : 12);
watch(size, (v) => localStorage.setItem("print-size", String(v)));
const ownPage = ref(localStorage.getItem("print-together") !== "1");
watch(ownPage, (v) => v ? localStorage.removeItem("print-together") : localStorage.setItem("print-together", "1"));

// ---- One song, one page

const paper = ref<HTMLElement>();
interface Fit {
    two: boolean;
    /** A little smaller, when that saves a second page. */
    scale: number;
}
const fits = ref<Record<string, Fit>>({});
/** Height by width of what fits on one page inside the margins, with 6 mm to spare: US Letter where that is the usual paper, else A4. */
const PAGE = /-(US|CA|MX|PH|CL|CO)$/.test(navigator.language) ? (279 - 36) / (216 - 30) : (297 - 36) / (210 - 30);

/** One column when the song fits on a page that way, else two. The lines of a tab are too long for two. */
function measure() {
    const found: Record<string, Fit> = {};
    for (const song of paper.value?.querySelectorAll<HTMLElement>(".song") ?? []) {
        const words = song.querySelector(".sheet")!, wasTwo = words.classList.contains("two"), wasSize = song.style.fontSize;
        const fitsAs = ({ two, scale }: Fit) => {
            words.classList.toggle("two", two);
            song.style.fontSize = `${scale}em`;
            const { bottom, width } = words.getBoundingClientRect();
            return (bottom - song.querySelector("header")!.getBoundingClientRect().top) / width <= PAGE;
        };
        const ways = [{ two: false, scale: 1 }, ...words.querySelector("pre") ? [] : [1, 0.94, 0.88].map((scale) => ({ two: true, scale }))];
        found[song.dataset.song!] = ways.find(fitsAs) ?? ways[1] ?? ways[0];
        // Vue only changes what is different from what it drew last
        words.classList.toggle("two", wasTwo);
        song.style.fontSize = wasSize;
    }
    fits.value = found;
}
watch([book, size], measure, { flush: "post" });

/** A small screen shows the whole width of the paper, only smaller. */
const fit = ref(1);
const preview = ref<HTMLElement>();
const resized = new ResizeObserver(([{ contentRect }]) => fit.value = Math.min(1, contentRect.width / (210 / 25.4 * 96)));
watch(preview, (el) => {
    resized.disconnect();
    el && resized.observe(el);
});

// ---- Loading

// The name of the page becomes the name of the PDF
watch(name, (n) => document.title = n || "Print songs");
onMounted(async () => {
    try {
        const all = await getSheets();
        for (const { songId, settings } of all.songs) {
            songId && takeOver(songId, settings);
        }
        sheets = all.sheets;
        setLists.value = all.setLists;
        library.value = all.songs;
        await nextTick();
        document.title = name.value || "Print songs";
        // The words take more or less room once their font is there
        await document.fonts.ready;
        measure();
    } catch (e) {
        error.value = message(e);
    }
});
onBeforeUnmount(() => resized.disconnect());

const print = () => window.print();
</script>

<template>
    <main class="page">
        <div class="setup">
            <router-link class="back" :to="setList ? `/set-lists/${setList.id}` : '/songs'">{{ setList ? setList.name : "All songs" }}</router-link>
            <h1>Print songs</h1>
            <p v-if="error" role="alert">{{ error }}</p>
            <p v-else-if="!library" role="status" class="quiet">Loading your songs</p>
            <template v-else>
                <div class="choices">
                    <div>
                        <label for="print-what">Songs</label>
                        <select id="print-what" class="form-select" :value="what" @change="pick(($event.target as HTMLSelectElement).value)">
                            <option value="all">All songs</option>
                            <option value="fav">Favourites</option>
                            <optgroup v-if="setLists.length" label="Set lists">
                                <option v-for="l in setLists" :key="l.id" :value="l.id">{{ l.name }}</option>
                            </optgroup>
                        </select>
                    </div>
                    <div>
                        <label for="print-size">Text size</label>
                        <select id="print-size" v-model.number="size" class="form-select">
                            <option v-for="(text, points) in SIZES" :key="points" :value="Number(points)">{{ text }}</option>
                        </select>
                    </div>
                    <label class="own-page"><input v-model="ownPage" type="checkbox" class="form-check-input"> Start each song on a new page</label>
                    <button v-if="printed.length" type="button" class="btn btn-primary" @click="print">Print or save as PDF</button>
                </div>
                <p v-if="!printed.length" role="status">
                    {{ !name ? "This set list was deleted." : what === "fav" ? "None of your favourites has chords to print." : "There are no chord sheets to print here." }}
                </p>
                <p v-if="printed.length && onlyTabs"
                    class="quiet">{{ onlyTabs === 1 ? "1 song has only a tab, which can't be printed here." : `${onlyTabs} songs have only a tab, which can't be printed here.` }}</p>
            </template>
        </div>

        <div v-if="printed.length" ref="preview" class="preview" role="region" aria-label="Preview">
            <!-- Paper is white, also when the app is dark -->
            <div ref="paper" class="paper" :class="{ together: !ownPage }" data-bs-theme="light" :style="{ fontSize: `${size}pt`, '--fit': fit }">
                <section v-if="book.length > 1" class="contents">
                    <h2>{{ name }}</h2>
                    <ol :class="{ long: book.length > 25 }">
                        <li v-for="s in book" :key="s.id">
                            <span class="number">{{ s.number }}</span>
                            <a v-if="s.content" :href="`#song-${s.number}`">{{ s.title }}</a>
                            <span v-else>{{ s.title }}</span>
                            <span class="by">{{ s.content ? s.artist : "only a tab" }}</span>
                        </li>
                    </ol>
                </section>
                <article v-for="s in printed" :id="`song-${s.number}`" :key="s.id" class="song" :data-song="s.id" :style="{ fontSize: `${fits[s.id]?.scale ?? 1}em` }">
                    <header>
                        <h2><span v-if="book.length > 1" class="number">{{ s.number }}</span> {{ s.title }}</h2>
                        <p>{{ [s.artist, s.key && `key ${s.key}`, s.capo && `capo ${s.capo}`].filter(Boolean).join(", ") }}</p>
                    </header>
                    <ChordSheet :content="s.content" :steps="s.steps" :german="german" :class="{ two: fits[s.id]?.two }" paper />
                </article>
            </div>
        </div>
    </main>
</template>

<style scoped lang="scss">
h1 {
    font-size: 2rem;
}

.back {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
}

.choices {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 16px 24px;
    margin: 16px 0;

    label:not(.own-page) {
        display: block;
        margin-bottom: 6px;
        font-weight: 500;
    }

    select {
        min-width: 140px;
        max-width: 280px;
    }
}

.own-page {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    cursor: pointer;

    input {
        width: 1.25em;
        height: 1.25em;
        margin: 0;
    }
}

.preview {
    margin-top: 32px;
}

.paper {
    zoom: var(--fit);
    width: 210mm;
    margin: 0 auto;
    line-height: 1.5;
    color: #000;

    > * {
        padding: 15mm;
        margin-bottom: 8mm;
        background: #fff;
        border: 1px solid var(--line);
    }

    &.together > .song {
        margin-bottom: 0;
        border-block-width: 0;

        &:last-child {
            border-bottom-width: 1px;
        }

        + .song {
            padding-top: 0;
        }
    }

    h2 {
        margin: 0;
        font-family: var(--heading);
        font-size: 1.8em;
        font-weight: 700;
        line-height: 1.1;
        overflow-wrap: anywhere;
    }

    .number {
        color: var(--chord);
    }
}

.contents {
    h2 {
        margin-bottom: 0.7em;
        font-size: 2.4em;
    }

    ol {
        list-style: none;
        margin: 0;
        padding: 0;

        &.long {
            columns: 2;
            column-gap: 10mm;
        }
    }

    li {
        display: flex;
        gap: 0.6em;
        padding: 0.2em 0;
        break-inside: avoid;
    }

    .number {
        flex: none;
        min-width: 1.8em;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
    }

    a {
        color: inherit;
        text-decoration: none;

        &:hover {
            text-decoration: underline;
        }
    }

    .by {
        margin-left: auto;
        text-align: right;
        color: var(--muted);
    }
}

.song header {
    margin-bottom: 1.2em;

    p {
        margin: 0.2em 0 0;
        color: var(--muted);
    }
}

@media print {
    .setup {
        display: none;
    }

    .page,
    .preview {
        display: block;
        max-width: none;
        margin: 0;
        padding: 0;
    }

    .paper {
        zoom: 1;
        width: auto;

        > *,
        &.together > .song {
            margin: 0;
            padding: 0;
            border: 0;
        }

        > :not(:last-child) {
            break-after: page;
        }

        // Short songs follow each other. One that doesn't fit any more goes to the next page as a whole.
        &.together > .song {
            break-after: auto;
            break-inside: avoid;

            + .song {
                margin-top: 12mm;
            }
        }
    }

    .song header {
        break-inside: avoid;
        break-after: avoid;
    }
}
</style>
