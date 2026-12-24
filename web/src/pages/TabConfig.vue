<script>
import { defineComponent } from "vue";
import { baseURL, checkFetch, convertAlphaTexSyncPoint, generalError } from "../app.js";
import { notify } from "@kyvg/vue3-notification";
import { supportedAudioFormatList, supportedFormatList } from "../../../shared/common.ts";
import { youtubeID, youtubeSearch, youtubeURL } from "../../../shared/youtube.ts";
import FileDrop from "../components/FileDrop.vue";
import SyncOptions from "../components/SyncOptions.vue";

const alphaTab = await import("@coderline/alphatab");

/** The older addresses of this page's sections. */
const SECTIONS = { audio: "recordings", "tab-file": "file" };
const infoOf = ({ title, artist, public: open }) => ({ title, artist, public: open });
const syncOf = ({ syncMethod, simpleSync, advancedSync }) => JSON.stringify([syncMethod, simpleSync, advancedSync]);
const nameOf = (item) => item.videoID ?? item.filename;

export default defineComponent({
    components: { FileDrop, SyncOptions },
    data() {
        return {
            tabID: -1,
            tab: {},
            info: { title: "", artist: "", public: false },
            newVideo: "",
            youtubeList: [],
            audioList: [],
            /** How each recording was synced when it was loaded or saved. */
            synced: {},
            supportedFormatList,
            supportedAudioFormatList,
            filePath: "",
            isLoading: true,
            isUploading: false,
            showOpenButtons: false,
            separateBusy: false,
            separateJob: null,
            separatePollTimer: null,
        };
    },
    async mounted() {
        this.tabID = this.$route.params.id;

        try {
            await this.load();
            this.info = infoOf(this.tab);
            this.isLoading = false;
            await this.$nextTick();
            document.getElementById(SECTIONS[this.$route.path.split("/").pop()])?.scrollIntoView({ behavior: "instant" });
        } catch (e) {
            generalError(e);
        }

        // Resume polling if a separation job is already running (e.g. page reload)
        try {
            const status = await this.getSeparateStatus();
            if (status.busy) {
                this.startSeparatePolling();
            }
        } catch (e) {
            // Ignore, the user can still press the button
        }
    },
    beforeUnmount() {
        this.stopSeparatePolling();
    },
    computed: {
        infoChanged() {
            return JSON.stringify(this.info) !== JSON.stringify(infoOf(this.tab));
        },
        // YouTube refuses to play inside pages opened by a bare address
        onBareAddress: () => /^[\d.]+$|^\[/.test(location.hostname),
    },
    methods: {
        youtubeSearch,
        youtubeURL,
        async load() {
            const res = await fetch(baseURL + `/api/tab/${this.tabID}`, {
                credentials: "include",
            });
            await checkFetch(res);
            const data = await res.json();
            // What was changed here and not saved yet stays
            const keep = (now, before) => now.map((item) => before.find((b) => nameOf(b) === nameOf(item) && this.syncChanged(b)) ?? item);
            const videos = keep(data.youtubeList, this.youtubeList), audio = keep(data.audioList, this.audioList);
            this.synced = Object.fromEntries([...data.youtubeList, ...data.audioList].map((item) => [nameOf(item), syncOf(item)]));
            this.tab = data.tab;
            this.youtubeList = videos;
            this.audioList = audio;
            this.filePath = data.filePath;
            this.showOpenButtons = data.showOpenButtons;
        },

        syncChanged(item) {
            return syncOf(item) !== this.synced[nameOf(item)];
        },

        async submitInfo() {
            try {
                const tabID = this.$route.params.id;
                const res = await fetch(baseURL + `/api/tab/${tabID}`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(this.info),
                });

                await checkFetch(res);
                Object.assign(this.tab, this.info);

                notify({
                    text: "Saved",
                    type: "success",
                });
            } catch (e) {
                generalError(e);
            }
        },
        async deleteTab() {
            if (!confirm(`Delete the tab “${this.tab.title}”? It moves to the deleted folder on the server.`)) {
                return;
            }
            try {
                await checkFetch(await fetch(baseURL + `/api/tab/${this.tab.id}`, { method: "DELETE", credentials: "include" }));
                this.$router.push("/songs");
            } catch (e) {
                generalError(e);
            }
        },
        async addYoutube() {
            try {
                const videoID = youtubeID(this.newVideo);
                if (!videoID) {
                    throw new Error("This is not a link to a YouTube video.");
                }

                // Send to api (/tab/:id/youtube)
                const tabID = this.tab.id;

                const res = await fetch(baseURL + `/api/tab/${tabID}/youtube`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        videoID,
                    }),
                });

                await checkFetch(res);
                this.newVideo = "";

                await this.load();
            } catch (e) {
                generalError(e);
            }
        },

        async saveYoutube(video) {
            let res;
            try {
                const tabID = this.tab.id;
                res = await fetch(baseURL + `/api/tab/${tabID}/youtube/${video.videoID}`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        syncMethod: video.syncMethod,
                        simpleSync: video.simpleSync,
                        advancedSync: video.advancedSync,
                    }),
                });

                await checkFetch(res);
                this.synced[nameOf(video)] = syncOf(video);

                notify({
                    text: "Saved",
                    type: "success",
                });
            } catch (e) {
                generalError(e);
            }
        },

        async removeYoutube(video) {
            try {
                if (!confirm("Remove this video from the tab?")) {
                    return;
                }

                const tabID = this.tab.id;

                const res = await fetch(baseURL + `/api/tab/${tabID}/youtube/${video.videoID}`, {
                    method: "DELETE",
                    credentials: "include",
                });

                await checkFetch(res);

                notify({
                    text: "Video removed",
                    type: "success",
                });

                await this.load();
            } catch (e) {
                generalError(e);
            }
        },

        async uploadTab([file]) {
            if (!confirm(`Replace the tab with “${file.name}”? The old file stays on the server as a copy.`)) {
                return;
            }
            this.isUploading = true;
            try {
                // Try to parse the file with AlphaTab to ensure it's valid
                const data = await file.arrayBuffer();

                alphaTab.importer.ScoreLoader.loadScoreFromBytes(
                    new Uint8Array(data),
                    new alphaTab.Settings(),
                );

                const formData = new FormData();
                formData.append("file", file);

                const response = await fetch(baseURL + `/api/tab/${this.tabID}/replace`, {
                    method: "POST",
                    credentials: "include",
                    body: formData,
                });

                await checkFetch(response);
                notify({
                    text: "Tab replaced",
                    type: "success",
                });
                this.$router.push(`/tab/${this.tabID}`);
            } catch (error) {
                notify({
                    text: error.message,
                    type: "error",
                });
            } finally {
                this.isUploading = false;
            }
        },

        async uploadAudio([file]) {
            this.isUploading = true;
            try {
                const formData = new FormData();
                formData.append("file", file);

                const response = await fetch(baseURL + `/api/tab/${this.tabID}/audio`, {
                    method: "POST",
                    credentials: "include",
                    body: formData,
                });

                await checkFetch(response);
                notify({
                    text: "Recording added",
                    type: "success",
                });
                await this.load();
            } catch (error) {
                notify({
                    text: error.message,
                    type: "error",
                });
            } finally {
                this.isUploading = false;
            }
        },

        async saveAudio(audio) {
            let res;
            try {
                const tabID = this.tab.id;
                const encoded = encodeURIComponent(audio.filename);
                res = await fetch(baseURL + `/api/tab/${tabID}/audio/${encoded}`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        syncMethod: audio.syncMethod,
                        simpleSync: audio.simpleSync,
                        advancedSync: audio.advancedSync,
                    }),
                });

                await checkFetch(res);
                this.synced[nameOf(audio)] = syncOf(audio);

                notify({
                    text: "Saved",
                    type: "success",
                });
            } catch (e) {
                generalError(e);
            }
        },

        async removeAudio(audio) {
            try {
                if (!confirm(`Delete the recording “${audio.filename}”? This can't be undone.`)) {
                    return;
                }

                const tabID = this.tab.id;
                const encoded = encodeURIComponent(audio.filename);

                const res = await fetch(baseURL + `/api/tab/${tabID}/audio/${encoded}`, {
                    method: "DELETE",
                    credentials: "include",
                });

                await checkFetch(res);

                notify({
                    text: "Recording deleted",
                    type: "success",
                });

                await this.load();
            } catch (e) {
                generalError(e);
            }
        },

        async getSeparateStatus() {
            const res = await fetch(baseURL + "/api/separate/status", {
                credentials: "include",
            });
            await checkFetch(res);
            return await res.json();
        },

        /**
         * Whether the filename is already a separated stem (e.g. song_bass.ogg)
         * or a muted mix (e.g. song_muted-bass.ogg). Those are outputs of the
         * separation feature and cannot be separated again.
         */
        isSeparatedStem(filename) {
            return /_(bass|guitar|drums|muted-(bass|guitar|drums))(\.[^.]+)?$/.test(filename);
        },

        async separateAudio(audio) {
            await this.startSeparationJob(
                audio,
                "Separate this audio into bass, drums and guitar tracks?",
                "separate",
                {},
            );
        },

        async muteAudio(audio, stem) {
            await this.startSeparationJob(
                audio,
                `Mute the ${stem} track? This creates a new audio file without it.`,
                "mute",
                { stem },
            );
        },

        /**
         * Common flow for starting a separation (or mute) job: confirm, check
         * the server is not busy, ask for the AI model download consent, then
         * POST to the matching endpoint and begin polling.
         */
        async startSeparationJob(audio, confirmText, operation, extraBody) {
            if (this.separateBusy) {
                return;
            }

            const confirmed = confirm(
                confirmText + "\n\nThis may take a few minutes and will use high CPU/RAM while running.",
            );
            if (!confirmed) {
                return;
            }

            let status;
            try {
                status = await this.getSeparateStatus();
            } catch (e) {
                generalError(e);
                return;
            }

            if (status.busy) {
                notify({
                    text: "Another separation task is already in progress. Please wait for it to finish.",
                    type: "error",
                });
                return;
            }

            let downloadModel = false;
            const missing = [];
            if (!status.modelInstalled) {
                missing.push("- htdemucs_6s_fp16weights.onnx (~136 MB)");
            }
            if (!status.ortInstalled) {
                missing.push("- onnxruntime-node v1.27.0 (~96 MB)");
            }
            if (missing.length > 0) {
                const agree = confirm(
                    "The AI model / runtime is not downloaded yet.\n\n" +
                        "Files to download:\n" +
                        missing.join("\n") +
                        "\n\nDownload them now?",
                );
                if (!agree) {
                    return;
                }
                downloadModel = true;
            }

            try {
                const tabID = this.tab.id;
                const encoded = encodeURIComponent(audio.filename);
                const res = await fetch(baseURL + `/api/tab/${tabID}/audio/${encoded}/${operation}`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({ downloadModel, ...extraBody }),
                });
                await checkFetch(res);
                this.startSeparatePolling();
            } catch (e) {
                generalError(e);
            }
        },

        startSeparatePolling() {
            this.separateBusy = true;
            this.separateJob = null;

            const poll = async () => {
                let status;
                try {
                    status = await this.getSeparateStatus();
                } catch (e) {
                    this.stopSeparatePolling();
                    generalError(e);
                    return;
                }
                this.separateJob = status.job;
                if (status.busy) {
                    return;
                }
                this.stopSeparatePolling();

                const job = status.job;
                if (job && job.phase === "done") {
                    const names = Object.values(job.result || {}).map((p) => p.split(/[\\/]/).pop());
                    const isMute = job.operation === "mute";
                    notify({
                        text: (isMute ? "Mute completed: " : "Separation completed: ") + names.join(", "),
                        type: "success",
                    });
                    await this.load();
                } else if (job && job.phase === "error") {
                    notify({
                        text: (job.operation === "mute" ? "Mute failed: " : "Separation failed: ") + (job.error || "Unknown error"),
                        type: "error",
                    });
                }
            };

            poll();
            this.separatePollTimer = setInterval(poll, 5000);
        },

        stopSeparatePolling() {
            if (this.separatePollTimer) {
                clearInterval(this.separatePollTimer);
                this.separatePollTimer = null;
            }
            this.separateBusy = false;
        },

        separatePhaseLabel() {
            if (!this.separateJob) {
                return "";
            }
            const isMute = this.separateJob.operation === "mute";
            switch (this.separateJob.phase) {
                case "download":
                    return "Downloading AI model";
                case "decode":
                    return "Decoding";
                case "separate":
                    return isMute ? `Muting ${this.separateJob.stem} track` : "Separating tracks";
                case "encode":
                    return "Encoding";
                case "done":
                    return "Done";
                case "error":
                    return "Failed";
                default:
                    return this.separateJob.phase;
            }
        },

        separatePercent() {
            const job = this.separateJob;
            if (!job) {
                return 100;
            }
            if (typeof job.overall === "number") {
                return Math.min(100, Math.max(0, Math.round(job.overall)));
            }
            if (job.total <= 0) {
                return 100;
            }
            return Math.min(100, Math.round((job.current / job.total) * 100));
        },

        formatEta(ms) {
            if (!ms || ms <= 0) {
                return "";
            }
            const totalSeconds = Math.round(ms / 1000);
            const minutes = Math.floor(totalSeconds / 60);
            const seconds = totalSeconds % 60;
            return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
        },

        getAudioURL(tabID, filename) {
            return baseURL + `/api/tab/${tabID}/audio/${encodeURIComponent(filename)}`;
        },

        async openFolder() {
            try {
                const res = await fetch(baseURL + `/api/tab/${this.tabID}/open-folder`, {
                    method: "POST",
                    credentials: "include",
                });
                await checkFetch(res);
                notify({ text: "Opened folder in file manager", type: "success" });
            } catch (e) {
                notify({ text: e.message || e, type: "error" });
            }
        },

        async openExternal() {
            try {
                const res = await fetch(baseURL + `/api/tab/${this.tabID}/open-external`, {
                    method: "POST",
                    credentials: "include",
                });
                await checkFetch(res);
                notify({ text: "Opened with external application", type: "success" });
            } catch (e) {
                notify({ text: e.message || e, type: "error" });
            }
        },
    },
});
</script>

<template>
    <main v-if="!isLoading" class="page">
        <div class="song-head">
            <div>
                <h1>{{ tab.title }}</h1>
                <p>{{ tab.artist }}</p>
            </div>
            <router-link :to="`/tab/${tab.id}`" class="btn btn-secondary">Back to the tab</router-link>
        </div>

        <div class="desk">
            <section class="details">
                <h2>Details</h2>
                <form @submit.prevent="submitInfo">
                    <label for="tabName">Title</label>
                    <input id="tabName" v-model="info.title" class="form-control" autocomplete="off" required>
                    <label for="tabArtist">Artist</label>
                    <input id="tabArtist" v-model="info.artist" class="form-control" autocomplete="off">
                    <label class="switch" for="tabPublic">
                        <span>Open to everyone<span class="quiet">Anyone with the link can play it without logging in.</span></span>
                        <span class="form-check form-switch"><input id="tabPublic" v-model="info.public" class="form-check-input" type="checkbox" role="switch"></span>
                    </label>
                    <button type="submit" class="btn btn-primary" :disabled="!infoChanged">Save</button>
                </form>
            </section>

            <section id="recordings" class="recordings">
                <h2>Recordings to play along with</h2>

                <ul class="rows">
                    <li v-for="video in youtubeList" :key="video.videoID" class="youtube-item">
                        <iframe :src="`https://www.youtube.com/embed/${video.videoID}`" title="YouTube video player" loading="lazy" allow="encrypted-media; picture-in-picture"
                            allowfullscreen></iframe>
                        <div class="about">
                            <a class="what" :href="youtubeURL(video.videoID)" target="_blank" rel="noopener">YouTube video {{ video.videoID }}</a>
                            <SyncOptions v-model:sync-method="video.syncMethod" v-model:simple-sync="video.simpleSync" v-model:advanced-sync="video.advancedSync" />
                            <div class="actions">
                                <button v-if="syncChanged(video)" type="button" class="btn btn-primary" @click="saveYoutube(video)">Save</button>
                                <button type="button" class="btn btn-secondary" @click="removeYoutube(video)">Remove</button>
                            </div>
                        </div>
                    </li>

                    <li v-for="audio in audioList" :key="audio.filename" class="audio-item">
                        <audio :src="getAudioURL(tabID, audio.filename)" :aria-label="audio.filename" controls preload="none"></audio>
                        <div class="about">
                            <a class="what" :href="getAudioURL(tabID, audio.filename)" target="_blank">{{ audio.filename }}</a>
                            <SyncOptions v-model:sync-method="audio.syncMethod" v-model:simple-sync="audio.simpleSync" v-model:advanced-sync="audio.advancedSync" />
                            <div v-if="!isSeparatedStem(audio.filename)" class="copies" role="group" aria-label="Make copies to practise with">
                                <p>Make copies to practise with</p>
                                <button type="button" class="btn btn-secondary" :disabled="separateBusy" @click="muteAudio(audio, 'guitar')">Without guitar</button>
                                <button type="button" class="btn btn-secondary" :disabled="separateBusy" @click="muteAudio(audio, 'bass')">Without bass</button>
                                <button type="button" class="btn btn-secondary" :disabled="separateBusy" @click="separateAudio(audio)">Bass, drums and guitar apart</button>

                                <div v-if="separateBusy && separateJob && separateJob.filename === audio.filename" class="separate-progress" role="status">
                                    {{ separatePhaseLabel() }}<template v-if="typeof separateJob.overall === 'number'"> ({{ separatePercent() }}%)</template>
                                    <progress :value="separatePercent()" max="100"></progress>
                                    <span v-if="separateJob.etaMs > 0" class="quiet">About {{ formatEta(separateJob.etaMs) }} left</span>
                                </div>
                            </div>
                            <div class="actions">
                                <button v-if="syncChanged(audio)" type="button" class="btn btn-primary" @click="saveAudio(audio)">Save</button>
                                <button type="button" class="btn btn-secondary" @click="removeAudio(audio)">Delete</button>
                            </div>
                        </div>
                    </li>
                </ul>

                <form class="add" @submit.prevent="addYoutube">
                    <label for="new-video">Add a YouTube video</label>
                    <div>
                        <input id="new-video" v-model="newVideo" class="form-control" inputmode="url" autocomplete="off" placeholder="Paste its link">
                        <button type="submit" class="btn btn-secondary" :disabled="!newVideo.trim()">Add</button>
                        <a class="btn btn-secondary" :href="youtubeSearch(tab)" target="_blank" rel="noopener">Search YouTube</a>
                    </div>
                    <p v-if="onBareAddress" class="quiet">YouTube videos may not play while the app is opened by a number address. Use <strong>localhost</strong> or a name instead.</p>
                </form>
                <FileDrop button="Add an audio file" label="Or drop it here." :formats="supportedAudioFormatList" :megabytes="100" :busy="isUploading" @pick="uploadAudio" />
            </section>

            <section id="file" class="file">
                <h2>Tab file</h2>
                <FileDrop button="Replace the file" label="Or drop the new one here." :formats="supportedFormatList" :megabytes="500" :busy="isUploading" @pick="uploadTab" />
                <div v-if="showOpenButtons" class="actions">
                    <button type="button" class="btn btn-secondary" @click="openFolder">Open its folder</button>
                    <button type="button" class="btn btn-secondary" @click="openExternal">Open in another app</button>
                </div>
                <p v-if="filePath" class="quiet">On the server it is <code>{{ filePath }}</code></p>
                <button type="button" class="btn btn-secondary" @click="deleteTab">Delete the tab</button>
            </section>
        </div>
    </main>
</template>

<style scoped lang="scss">
.desk {
    display: grid;
    grid-template: "details recordings" auto "file recordings" 1fr / minmax(280px, 360px) minmax(0, 1fr);
    gap: 40px 56px;
    margin-top: 32px;
}

.details {
    grid-area: details;
}

.recordings {
    grid-area: recordings;
}

.file {
    grid-area: file;
}

section {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 16px;
    // The header stays on top when a link leads to a section
    scroll-margin-top: 90px;

    > * {
        max-width: 100%;
    }

    > form,
     > ul,
     > .drop {
        width: 100%;
    }
}

h2 {
    margin: 0;
    font-size: 1.4rem;
}

p {
    margin: 0;
}

label {
    font-weight: 500;
}

.details form {
    display: flex;
    flex-direction: column;
    gap: 6px;

    input:not([type="checkbox"]) {
        margin-bottom: 10px;
    }

    .btn {
        margin-top: 14px;
        align-self: flex-start;
        min-width: 96px;
    }
}

.rows:empty {
    display: none;
}

.rows > li {
    display: grid;
    grid-template-columns: 280px minmax(0, 1fr);
    gap: 16px 24px;
    padding: 20px 0;
}

iframe {
    width: 100%;
    aspect-ratio: 16 / 9;
    border: 0;
    border-radius: 6px;
}

audio {
    width: 100%;
}

.about {
    display: flex;
    flex-direction: column;
    gap: 16px;

    .what {
        font-weight: 600;
        overflow-wrap: anywhere;
    }
}

.actions,
.copies {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;

    p,
    .separate-progress {
        flex-basis: 100%;
    }
}

progress {
    display: block;
    width: 100%;
    accent-color: var(--chord);
}

.add {
    display: flex;
    flex-direction: column;
    gap: 6px;

    div {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }

    input {
        flex: 1 1 200px;
        width: auto;
    }
}

code {
    color: inherit;
    font-family: var(--mono);
    overflow-wrap: anywhere;
}

@media (max-width: 999.98px) {
    .desk {
        grid-template: "details" "recordings" "file" / minmax(0, 1fr);
    }
}

@media (max-width: 599.98px) {
    .rows > li {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
