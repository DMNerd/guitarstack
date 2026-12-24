<script>
import { defineComponent } from "vue";
import { notify } from "@kyvg/vue3-notification";
import { baseURL } from "../app.js";
import { supportedFormatList } from "../../../shared/common.ts";
import FileDrop from "../components/FileDrop.vue";

const alphaTab = await import("@coderline/alphatab");

export default defineComponent({
    components: { FileDrop },
    data() {
        return {
            supportedFormatList,
            isUploading: false,
        };
    },
    methods: {
        async upload(files) {
            this.isUploading = true;

            const uploadPromises = files.map(async (file) => {
                try {
                    // Try to parse the file with AlphaTab to ensure it's valid
                    const data = await file.arrayBuffer();

                    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(
                        new Uint8Array(data),
                        new alphaTab.Settings(),
                    );

                    // Upload to /api/new-tab
                    const formData = new FormData();
                    formData.append("file", file);
                    formData.append("title", score.title);
                    formData.append("artist", score.artist);

                    const res = await fetch(baseURL + "/api/new-tab", {
                        method: "POST",
                        credentials: "include",
                        body: formData,
                    });

                    if (!res.ok) {
                        const errorData = await res.json();
                        throw new Error(errorData.msg || "Upload failed");
                    }

                    const respData = await res.json();
                    notify({ text: `Uploaded: ${score.artist} - ${score.title}`, type: "success" });
                    return respData.id;
                } catch (err) {
                    notify({ text: `Error with ${file.name}: ${err.message}`, type: "error" });
                    return null;
                }
            });

            const results = await Promise.all(uploadPromises);

            const firstId = results.find((id) => id !== null);
            if (firstId) {
                this.$router.push(`/tab/${firstId}`);
            }

            this.isUploading = false;
        },
        async createEmpty(type) {
            this.isUploading = true;
            try {
                const res = await fetch(baseURL + `/api/new-tab/template/${type}`, {
                    method: "POST",
                    credentials: "include",
                });

                if (!res.ok) {
                    const err = await res.json().catch(() => ({}));
                    throw new Error(err.msg || "Failed to create tab from template");
                }

                const data = await res.json();
                notify({ text: `Created ${type} tab`, type: "success" });
                if (data.id) {
                    this.$router.push(`/tab/${data.id}`);
                }
            } catch (e) {
                notify({ text: e.message || "Unknown error", type: "error" });
            } finally {
                this.isUploading = false;
            }
        },
    },
});
</script>

<template>
    <main class="page">
        <h1>Upload tabs</h1>
        <div class="desk">
            <section>
                <FileDrop button="Choose files" label="Or drop Guitar Pro or MusicXML files here." :formats="supportedFormatList" :megabytes="500" multiple :busy="isUploading" @pick="upload" />

                <h2>Start with an empty tab</h2>
                <div class="empty">
                    <button type="button" class="btn btn-secondary" :disabled="isUploading" @click='createEmpty("guitar")'>Guitar</button>
                    <button type="button" class="btn btn-secondary" :disabled="isUploading" @click='createEmpty("bass")'>Bass</button>
                </div>
            </section>

            <section>
                <h2>Where to find tabs</h2>
                <ul class="rows">
                    <li><a class="row-link" href="https://www.ultimate-guitar.com/" target="_blank" rel="noopener"><span class="what"><span class="title">Ultimate Guitar</span>Some free Guitar Pro files</span></a></li>
                    <li><a class="row-link" href="https://www.911tabs.com/" target="_blank" rel="noopener"><span class="what"><span class="title">911Tabs</span>Searches many tab sites</span></a></li>
                    <li>
                        <a class="row-link" href="https://musescore.com/sheetmusic?instrument=72%2C73&recording_type=free-download" target="_blank" rel="noopener"><span class="what"><span
                                    class="title">MuseScore, free downloads</span>Some free MusicXML files</span></a>
                    </li>
                    <li><a class="row-link" href="https://gprotab.net/" target="_blank" rel="noopener"><span class="what"><span class="title">GProTab</span>Free Guitar Pro files</span></a></li>
                </ul>
            </section>
        </div>
    </main>
</template>

<style scoped lang="scss">
h1 {
    margin-bottom: 24px;
    font-size: 2.5rem;
}

h2 {
    margin-bottom: 12px;
    font-size: 1.4rem;
}

.desk {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
    gap: 40px 56px;
}

.drop {
    padding: 32px 24px;
    margin-bottom: 40px;
}

.empty {
    display: flex;
    gap: 8px;
}
</style>
