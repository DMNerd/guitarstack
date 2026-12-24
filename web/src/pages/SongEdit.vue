<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api, message, songURL } from "../api.ts";
import { getSetting } from "../app.ts";
import ChordSheet from "../components/ChordSheet.vue";

const route = useRoute(), router = useRouter();
const id = String(route.params.id), url = `/song/${encodeURIComponent(id)}`;
const german = getSetting().germanNotes;
const content = ref<string | null>(null);
const error = ref("");
const saving = ref(false);

onMounted(async () => {
    try {
        content.value = (await api<{ content: string }>(url)).content;
    } catch (e) {
        error.value = message(e);
    }
});

async function save() {
    saving.value = true;
    error.value = "";
    try {
        await api(url, { content: content.value });
        await router.push(songURL(id));
    } catch (e) {
        error.value = message(e);
    }
    saving.value = false;
}
</script>

<template>
    <main class="page">
        <h1>Edit the song</h1>
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-if="content === null && !error" role="status" class="quiet">Loading the song</p>
        <form v-if="content !== null" @submit.prevent="save">
            <div>
                <label for="content">Song text</label>
                <textarea id="content" v-model="content" class="form-control" rows="24" spellcheck="false" autocapitalize="off" aria-describedby="content-help"></textarea>
                <p id="content-help" class="quiet">Chords stand in square brackets right before the word they fall on, like [Am]this. This is the ChordPro format.</p>
                <div class="actions">
                    <button class="btn btn-primary" type="submit" :disabled="saving">{{ saving ? "Saving" : "Save" }}</button>
                    <router-link class="btn btn-secondary" :to="songURL(id)">Cancel</router-link>
                </div>
            </div>
            <section aria-label="Preview">
                <ChordSheet :content="content" :german="german" />
            </section>
        </form>
    </main>
</template>

<style scoped lang="scss">
h1 {
    margin-bottom: 24px;
    font-size: 2.5rem;
}

form {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 48px;
    align-items: start;
}

label {
    margin-bottom: 6px;
    font-weight: 500;
}

textarea {
    font-family: var(--mono);
    font-size: 0.9rem;
}

.quiet {
    margin: 6px 0 20px;
}

.actions {
    display: flex;
    gap: 8px;
}

@media (max-width: 767.98px) {
    form {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 32px;
    }
}
</style>
