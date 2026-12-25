<script setup lang="ts">
import { type PlayedFrom, setSongURL } from "../set-list.ts";

// Moves through a set list. Back leads to the set list, however many songs were played.
defineProps<{ from: PlayedFrom }>();
</script>

<template>
    <nav class="set-nav" aria-label="Set list">
        <router-link class="set" :to="`/set-lists/${from.list.id}`">{{ from.list.name }}</router-link>
        <span v-if="from.at >= 0" class="quiet">{{ from.at + 1 }} of {{ from.songs.length }}</span>
        <!-- Both always keep their place, so that a second tap on Next never hits Previous -->
        <div v-if="from.at >= 0">
            <router-link v-if="from.previous" class="btn btn-secondary" :to="setSongURL(from.previous, from.list.id)" replace :aria-label="`Previous: ${from.previous.title}`">Previous</router-link>
            <button v-else type="button" class="btn btn-secondary" disabled>Previous</button>
            <router-link v-if="from.next" class="btn btn-secondary" :to="setSongURL(from.next, from.list.id)" replace :aria-label="`Next: ${from.next.title}`">Next</router-link>
            <button v-else type="button" class="btn btn-secondary" disabled>Next</button>
        </div>
    </nav>
</template>

<style scoped lang="scss">
.set-nav {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    margin-bottom: 16px;

    .set {
        display: inline-flex;
        align-items: center;
        min-height: 44px;
        font-weight: 500;
        overflow-wrap: anywhere;
    }

    .quiet {
        white-space: nowrap;
    }

    div {
        display: flex;
        gap: 8px;
        margin-left: auto;
    }
}
</style>
