<script lang="ts">
import { defineComponent } from "vue";
import { ScrollMode, SettingSchema } from "../zod.ts";
import { baseURL, checkFetch, generalError, getSetting, successMessage } from "../app.js";
import { canKeep, keptSongs, keptTabs } from "../offline.ts";

export default defineComponent({
    computed: {
        ScrollMode() {
            return ScrollMode;
        },
        tabsKept: () => keptTabs.value.size,
    },
    data() {
        return {
            setting: {
                scoreColor: "",
                noteColor: "",
                cursor: "",
                scoreStyle: "",
                groupByArtist: false,
                showKeySignature: false,
                showSyncOffset: true,
                scrollMode: "",
                scale: 1,
                toolbarAutoHide: false,
                preferredInstrument: "none",
                germanNotes: false,
                leftHanded: false,
                chartInstrument: "guitar",
            },
            isProcessing: false,
            canKeep,
            keptSongs: 0,
        };
    },
    mounted() {
        this.setting = getSetting();
        keptSongs().then((n) => this.keptSongs = n);
    },
    methods: {
        /**
         * Load the setting from the server
         */
        async loadFromServer() {
            const ok = window.confirm("This will overwrite your local settings. Are you sure?");
            if (!ok) {
                return;
            }

            try {
                this.isProcessing = true;
                const res = await fetch(baseURL + `/api/settings`, {
                    credentials: "include",
                });
                await checkFetch(res);
                const data = await res.json();
                const serverSetting = data.setting || {};
                const parsed = SettingSchema.parse(serverSetting);
                this.setting = parsed;
                localStorage.setItem("userSetting", JSON.stringify(parsed));
                successMessage("Settings loaded from server");
            } catch (e) {
                generalError(e);
            } finally {
                this.isProcessing = false;
            }
        },

        /**
         * Save the current setting to the server.
         */
        async saveToServer() {
            const ok = window.confirm("This will overwrite the settings stored on the server. Are you sure?");
            if (!ok) {
                return;
            }

            try {
                this.isProcessing = true;
                const parsedSetting = SettingSchema.parse(this.setting);
                const res = await fetch(baseURL + `/api/settings`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(parsedSetting),
                });
                await checkFetch(res);
                successMessage("Settings saved to server");
            } catch (e) {
                generalError(e);
            } finally {
                this.isProcessing = false;
            }
        },

        /**
         * Reset local/client settings to default values
         */
        async resetToDefault() {
            const ok = window.confirm("Are you sure you want to reset your local settings? This will not affect the settings stored on the server.");
            if (!ok) {
                return;
            }

            try {
                const defaults = SettingSchema.parse({});
                this.setting = defaults;
                localStorage.setItem("userSetting", JSON.stringify(defaults));
                successMessage("Reset to default settings successfully");
            } catch (e) {
                generalError(e);
            }
        },
    },
    watch: {
        setting: {
            handler(newSetting) {
                const parsedSetting = SettingSchema.parse(newSetting);
                localStorage.setItem("userSetting", JSON.stringify(parsedSetting));
            },
            deep: true,
        },
    },
});
</script>

<template>
    <main class="container my-container">
        <h1>Settings</h1>
        <p class="quiet">Changes are kept on this device right away.</p>

        <h2>Songs and chords</h2>
        <div class="setting">
            <label for="germanNotes">Note names</label>
            <select id="germanNotes" class="form-select" v-model="setting.germanNotes">
                <option :value="false">International (B, Bb, F#)</option>
                <option :value="true">Czech and German (H, B, Fis)</option>
            </select>
        </div>
        <label class="switch setting" for="groupByArtist">
            Group the song list by artist
            <span class="form-check form-switch"><input id="groupByArtist" v-model="setting.groupByArtist" class="form-check-input" type="checkbox" role="switch"></span>
        </label>
        <div class="setting">
            <label for="chartInstrument">Chord charts for</label>
            <select id="chartInstrument" class="form-select" v-model="setting.chartInstrument">
                <option value="guitar">Guitar</option>
                <option value="ukulele">Ukulele</option>
                <option value="mandolin">Mandolin</option>
            </select>
        </div>
        <label class="switch setting" for="leftHanded">
            Left-handed chord charts
            <span class="form-check form-switch"><input id="leftHanded" v-model="setting.leftHanded" class="form-check-input" type="checkbox" role="switch"></span>
        </label>

        <h2>Without internet</h2>
        <p v-if="!canKeep">Songs can only be kept on this device when Guitarstack has an https address.</p>
        <p v-else-if="keptSongs">
            {{ keptSongs === 1 ? "1 song is" : `${keptSongs} songs are` }} saved on this device and will open without internet. Videos, recordings and editing still need it. Logging out removes everything
            from this device.
        </p>
        <p v-else>Your songs are saved on this device when you open the song list.</p>
        <p v-if="canKeep && tabsKept">{{ tabsKept === 1 ? "1 playable tab is" : `${tabsKept} playable tabs are` }} saved too. To save another, open it and choose Keep offline.</p>
        <p v-else-if="canKeep">To save a playable tab too, open it and choose Keep offline. The first one also saves the player, about 5 MB.</p>

        <h2>How tabs look</h2>
        <div class="setting">
            <label for="scoreStyle">Show music as</label>
            <select id="scoreStyle" class="form-select" v-model="setting.scoreStyle">
                <option value="tab">Tab</option>
                <option value="score">Score</option>
                <option value="score-tab">Tab and score</option>
                <option value="horizontal-tab">Tab on one long line</option>
            </select>
        </div>
        <div class="setting">
            <label for="scale">Size</label>
            <select id="scale" class="form-select" v-model.number="setting.scale">
                <option :value="0.8">80%</option>
                <option :value="1">100%</option>
                <option :value="1.1">110%</option>
                <option :value="1.2">120%</option>
                <option :value="1.3">130%</option>
                <option :value="1.4">140%</option>
                <option :value="1.5">150%</option>
                <option :value="2">200%</option>
                <option :value="3">300%</option>
            </select>
        </div>
        <div class="setting">
            <label for="scoreColor">Colors</label>
            <select id="scoreColor" class="form-select" v-model="setting.scoreColor">
                <option value="auto">Same as the app</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
            </select>
        </div>
        <div class="setting">
            <label for="noteColor">Colors of the tab numbers</label>
            <select id="noteColor" class="form-select" v-model="setting.noteColor">
                <option value="none">One color</option>
                <option value="rocksmith">Rocksmith 2014</option>
                <option value="louis-bass-v">Louis' 5-string bass</option>
            </select>
        </div>
        <label class="switch setting" for="showKeySignature">
            Show the key signature
            <span class="form-check form-switch"><input id="showKeySignature" v-model="setting.showKeySignature" class="form-check-input" type="checkbox" role="switch"></span>
        </label>

        <h2>Playing tabs</h2>
        <div class="setting">
            <label for="preferredInstrument">Instrument to open first</label>
            <select id="preferredInstrument" class="form-select" v-model="setting.preferredInstrument">
                <option value="none">The first in the file</option>
                <option value="guitar">Guitar</option>
                <option value="bass">Bass</option>
            </select>
        </div>
        <div class="setting">
            <label for="cursor">Cursor<span class="quiet">The line that jumps shows best whether a recording is in sync.</span></label>
            <select id="cursor" class="form-select" v-model="setting.cursor">
                <option value="animated">Line, moves smoothly</option>
                <option value="instant">Line, jumps to each note</option>
                <option value="bar">Whole bar</option>
                <option value="invisible">None</option>
            </select>
        </div>
        <div class="setting">
            <label for="scrollMode">Scrolling<span v-if='setting.scoreStyle === "horizontal-tab"' class="quiet">A tab on one long line always scrolls smoothly.</span></label>
            <select id="scrollMode" class="form-select" v-model="setting.scrollMode" :disabled='setting.scoreStyle === "horizontal-tab"'>
                <option :value="ScrollMode.Continuous">On</option>
                <option :value="ScrollMode.Smooth">Smooth</option>
                <option :value="ScrollMode.Off">Off</option>
            </select>
        </div>
        <label class="switch setting" for="showSyncOffset">
            Show the sync offset next to the tab
            <span class="form-check form-switch"><input id="showSyncOffset" v-model="setting.showSyncOffset" class="form-check-input" type="checkbox" role="switch"></span>
        </label>
        <label class="switch setting" for="toolbarAutoHide">
            Hide the toolbar while playing
            <span class="form-check form-switch"><input id="toolbarAutoHide" v-model="setting.toolbarAutoHide" class="form-check-input" type="checkbox" role="switch"></span>
        </label>

        <h2>Use them on another device</h2>
        <p>Save a copy on the server here, then load it there.</p>
        <div class="copies">
            <button type="button" class="btn btn-secondary" :disabled="isProcessing" @click="saveToServer">Save a copy</button>
            <button type="button" class="btn btn-secondary" :disabled="isProcessing" @click="loadFromServer">Load the copy</button>
            <button type="button" class="btn btn-secondary" :disabled="isProcessing" @click="resetToDefault">Reset to defaults</button>
        </div>
    </main>
</template>

<style scoped lang="scss">
h2 {
    margin: 40px 0 8px;
}

.setting {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 24px;
    padding: 10px 0;
    border-bottom: 1px solid var(--line);

    label {
        flex: 1 1 200px;
    }

    label .quiet {
        display: block;
        font-size: 0.95rem;
    }

    .form-select {
        flex: 0 1 290px;
    }

    &.switch {
        flex-wrap: nowrap;
        min-height: 65px;
    }
}

.copies {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

@media (max-width: 599.98px) {
    .setting .form-select {
        flex: 1 1 100%;
    }
}
</style>
