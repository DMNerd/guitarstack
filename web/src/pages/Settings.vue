<script lang="ts">
import { defineComponent } from "vue";
import { SettingSchema } from "../zod.ts";
import { baseURL, checkFetch, generalError, getSetting, successMessage } from "../app.js";
import { ScrollMode } from "@coderline/alphatab";

export default defineComponent({
    computed: {
        ScrollMode() {
            return ScrollMode;
        },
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
            },
            isProcessing: false,
        };
    },
    mounted() {
        this.setting = getSetting();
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
    <div class="container my-container">
        <h1 class="mb-3">Settings</h1>

        <h2 class="mt-4 mb-4">Chord sheets</h2>
        <div class="mb-3">
            <label for="germanNotes" class="form-label">Note names</label>
            <select id="germanNotes" class="form-select" v-model="setting.germanNotes">
                <option :value="false">International (B, Bb, F#)</option>
                <option :value="true">Czech and German (H, B, Fis)</option>
            </select>
        </div>

        <h2 class="mt-5 mb-4">Tab player</h2>

        <!--     scoreStyle: z.enum(["tab", "score-tab", "score"]).default("tab"), -->
        <div class="mb-3">
            <label for="scoreStyle" class="form-label">Show music as</label>
            <select id="scoreStyle" class="form-select" v-model="setting.scoreStyle">
                <option value="tab">Tab</option>
                <option value="score">Score</option>
                <option value="score-tab">Tab and score</option>
                <option value="horizontal-tab">Tab on one long line</option>
            </select>
        </div>

        <!-- Score Color Dropdown -->
        <div class="mb-3">
            <label for="scoreColor" class="form-label">Colors</label>
            <select id="scoreColor" class="form-select" v-model="setting.scoreColor">
                <option value="auto">Same as the app</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
            </select>
        </div>

        <!-- Preferred Instrument -->
        <div class="mb-3">
            <label for="preferredInstrument" class="form-label">Instrument to open first</label>
            <select id="preferredInstrument" class="form-select" v-model="setting.preferredInstrument">
                <option value="none">The first in the file</option>
                <option value="bass">Bass</option>
                <option value="guitar">Guitar</option>
            </select>
        </div>

        <!-- Tab/Score Display Scale -->
        <div class="mb-3">
            <label for="scale" class="form-label">Size</label>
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

        <!-- Scroll Mode -->
        <div class="mb-3">
            <label for="scrollMode" class="form-label">Scrolling</label>
            <select id="scrollMode" class="form-select" v-model="setting.scrollMode" :disabled='setting.scoreStyle === "horizontal-tab"'
                :aria-describedby='setting.scoreStyle === "horizontal-tab" ? "scroll-help" : undefined'>
                <option :value="ScrollMode.Continuous">On</option>
                <option :value="ScrollMode.Off">Off</option>
                <option :value="ScrollMode.Smooth">Smooth</option>
            </select>
            <p v-if='setting.scoreStyle === "horizontal-tab"' id="scroll-help" class="quiet mt-2 mb-0">A tab on one long line always scrolls smoothly.</p>
        </div>

        <!-- Show Key Signature -->
        <div class="mb-3">
            <label for="showKeySignature" class="form-label">Show the key signature</label>
            <select id="showKeySignature" class="form-select" v-model="setting.showKeySignature">
                <option :value="true">Yes</option>
                <option :value="false">No</option>
            </select>
        </div>

        <!-- Show Sync Offset -->
        <div class="mb-3">
            <label for="showSyncOffset" class="form-label">Show the sync offset next to the tab</label>
            <select id="showSyncOffset" class="form-select" v-model="setting.showSyncOffset">
                <option :value="true">Yes</option>
                <option :value="false">No</option>
            </select>
        </div>

        <!-- Toolbar Auto-hide -->
        <div class="mb-3">
            <label for="toolbarAutoHide" class="form-label">Hide the toolbar while playing</label>
            <select id="toolbarAutoHide" class="form-select" v-model="setting.toolbarAutoHide">
                <option :value="false">No</option>
                <option :value="true">Yes</option>
            </select>
        </div>

        <h2 class="mt-5 mb-4">While playing</h2>

        <!-- Note Color refer to SettingSchema   noteColor: z.enum(["rocksmith", "none"]).default("none"), -->
        <div class="mb-3">
            <label for="noteColor" class="form-label">Colors of the tab numbers</label>
            <select id="noteColor" class="form-select" v-model="setting.noteColor">
                <option value="none">One color</option>
                <option value="rocksmith">Rocksmith 2014</option>
                <option value="louis-bass-v">Louis' 5-string bass</option>
            </select>
        </div>

        <!--     cursor: z.enum(["animated", "instant", "bar", "invisible"]).default("animated"),-->
        <div class="mb-3">
            <label for="cursor" class="form-label">Cursor</label>
            <select id="cursor" class="form-select" v-model="setting.cursor">
                <option value="invisible">None</option>
                <option value="animated">Line, moves smoothly</option>
                <option value="instant">Line, jumps to each note</option>
                <option value="bar">Whole bar</option>
            </select>
        </div>

        <p class="quiet">To check whether a recording is in sync, use the line that jumps to each note.</p>

        <h2 class="mt-5 mb-4">Song list</h2>

        <!-- Group by artist -->
        <div class="mb-3">
            <label for="groupByArtist" class="form-label">Group songs by artist</label>
            <select id="groupByArtist" class="form-select" v-model="setting.groupByArtist">
                <option :value="false">No</option>
                <option :value="true">Yes</option>
            </select>
        </div>

        <h2 class="mt-5 mb-4">Copy on the server</h2>

        <div class="mb-3">
            <p>These settings belong to this device. Keep a copy on the server to use them on another one.</p>

            <div class="d-flex flex-wrap gap-2">
                <button class="btn btn-secondary" :disabled="isProcessing" @click.prevent="loadFromServer">Load the copy</button>
                <button class="btn btn-secondary" :disabled="isProcessing" @click.prevent="saveToServer">Save a copy</button>
                <button class="btn btn-danger" :disabled="isProcessing" @click.prevent="resetToDefault">Reset to defaults</button>
            </div>
        </div>
    </div>
</template>

<style scoped lang="scss"></style>
