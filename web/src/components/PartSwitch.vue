<script setup lang="ts">
import { useRoute } from "vue-router";
import { songURL } from "../api.ts";

// Moves between the chords and the tab of one song. Back leaves the song, however often you switched.
defineProps<{ songId?: string; tabId?: string; now: "chords" | "tab"; onlyWords?: boolean }>();
const route = useRoute();
/** The set list it is played from stays. */
const to = (path: string) => ({ path, query: route.query.set ? { set: route.query.set } : {} });
</script>

<template>
    <nav v-if="songId && tabId" class="part-switch" aria-label="Parts of this song">
        <router-link :to="to(songURL(songId))" replace :aria-current="now === 'chords' ? 'page' : undefined">{{ onlyWords ? "Words" : "Chords" }}</router-link>
        <router-link :to="to(`/tab/${tabId}`)" replace :aria-current="now === 'tab' ? 'page' : undefined">Tab</router-link>
    </nav>
</template>

<style scoped lang="scss">
.part-switch {
    display: flex;
    width: fit-content;
    margin-top: 14px;
    border: 1px solid var(--edge);
    border-radius: 6px;
    overflow: hidden;

    a {
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 96px;
        min-height: 44px;
        padding: 0 20px;
        font-weight: 600;
        color: var(--text);
        text-decoration: none;

        &:hover {
            background: var(--panel);
        }

        &:focus-visible {
            outline-offset: -3px;
        }

        &[aria-current] {
            background: var(--text);
            color: var(--bg);
        }
    }
}
</style>
