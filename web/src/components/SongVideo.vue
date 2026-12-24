<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from "vue";
import { youtubeSearch, youtubeURL } from "../../../shared/youtube.ts";
import { api, message } from "../api.ts";
import { loadYouTube } from "../youtube-player.ts";

// The video that goes with a song. It stays in view while the song scrolls.
const props = defineProps<{ songId: string; youtube?: string; hasTab: boolean; title: string; artist: string }>();
const emit = defineEmits<{ change: [youtube?: string]; close: []; play: []; pause: [] }>();

const editing = ref(!props.youtube);
const link = ref("");
const error = ref("");
const saving = ref(false);
const input = ref<HTMLInputElement>();
const url = `/song/${encodeURIComponent(props.songId)}/youtube`;

async function edit() {
    link.value = props.youtube ? youtubeURL(props.youtube) : "";
    error.value = "";
    editing.value = true;
    await nextTick();
    input.value?.select();
}

function cancel() {
    if (props.youtube) {
        editing.value = false;
    } else {
        emit("close");
    }
}

async function run(job: () => Promise<string | undefined>) {
    saving.value = true;
    error.value = "";
    try {
        emit("change", await job());
        editing.value = false;
    } catch (e) {
        error.value = message(e);
    }
    saving.value = false;
}

const save = () => run(async () => (await api<{ youtube: string }>(url, { url: link.value })).youtube);

function remove() {
    if (confirm(props.hasTab ? "Remove this video from the chords and the tab?" : "Remove this video from the song?")) {
        run(async () => {
            await api(`${url}/${props.youtube}`, undefined, "DELETE");
            return undefined;
        });
    }
}

// Tells the song when the video starts and stops, so that it can scroll along
const frame = ref<HTMLIFrameElement>();
const origin = encodeURIComponent(location.origin);

watch(frame, async (el) => {
    if (!el) {
        return;
    }
    // Without this script the video still plays, only the scrolling is left to the reader
    const YT = await loadYouTube().catch(() => null);
    if (!YT || frame.value !== el) {
        return;
    }
    let playing = false;
    new YT.Player(el, {
        events: {
            onStateChange({ data }: { data: number }) {
                const { PLAYING, PAUSED, ENDED } = YT.PlayerState;
                // Loading more of the video in between changes nothing
                if (frame.value !== el || ![PLAYING, PAUSED, ENDED].includes(data) || playing === (data === PLAYING)) {
                    return;
                }
                playing = !playing;
                playing ? emit("play") : emit("pause");
            },
        },
    });
}, { immediate: true });

onMounted(() => input.value?.focus());
</script>

<template>
    <section class="video" :class="{ playing: !editing }" aria-label="Video">
        <form v-if="editing" @submit.prevent="save">
            <label for="video-link">YouTube link</label>
            <input
                id="video-link"
                ref="input"
                v-model="link"
                class="form-control"
                type="text"
                inputmode="url"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                required
                :aria-invalid="Boolean(error)"
                :aria-describedby="error ? 'video-error' : undefined"
            >
            <p v-if="error" id="video-error" role="alert">{{ error }}</p>
            <div class="actions">
                <button type="submit" class="btn btn-primary" :disabled="saving">{{ saving ? "Saving" : "Save" }}</button>
                <button type="button" class="btn btn-secondary" @click="cancel">Cancel</button>
                <a class="btn btn-secondary" :href="youtubeSearch({ title, artist })" target="_blank" rel="noopener">Search YouTube</a>
            </div>
        </form>
        <template v-else-if="youtube">
            <div class="player">
                <iframe
                    :key="youtube"
                    ref="frame"
                    :src="`https://www.youtube-nocookie.com/embed/${youtube}?playsinline=1&enablejsapi=1&origin=${origin}`"
                    title="YouTube video"
                    allow="encrypted-media; fullscreen; picture-in-picture"
                    referrerpolicy="strict-origin-when-cross-origin"
                    allowfullscreen
                ></iframe>
            </div>
            <p v-if="error" role="alert">{{ error }}</p>
            <div class="links">
                <button type="button" @click="edit">Change video</button>
                <button type="button" :disabled="saving" @click="remove">Remove video</button>
            </div>
        </template>
    </section>
</template>

<style scoped lang="scss">
.video {
    margin-bottom: 28px;

    // Lets the player stick to the top for the whole song, while the links scroll away
    &.playing {
        display: contents;
    }
}

.player {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 8px 0;
    background: var(--bg);
}

form {
    max-width: 480px;
}

label {
    margin-bottom: 6px;
    font-weight: 500;
}

p {
    margin: 8px 0 0;
}

.actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
}

iframe {
    display: block;
    width: min(100%, 400px);
    aspect-ratio: 16 / 9;
    border: 0;
}

.links {
    display: flex;
    gap: 24px;
    margin-bottom: 20px;

    button {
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
</style>
