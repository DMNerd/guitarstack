<script setup lang="ts">
import { useRoute } from "vue-router";
import { Notifications } from "@kyvg/vue3-notification";
import { computed, ref } from "vue";
const route = useRoute();

// @ts-ignore
const version = ref(appVersion);
const hideFooter = computed(() => route.meta?.hideFooter);
</script>

<template>
    <div>
        <!-- A new address means a new page, except where the route has its own key -->
        <router-view :key="String(route.meta.key ?? route.fullPath)" />

        <footer v-if="!hideFooter" class="my-5">
            Guitarstack {{ version }}, <a href="https://github.com/DMNerd/guitarstack" target="_blank" rel="noopener">source code</a>
        </footer>

        <notifications position="bottom right" />
    </div>
</template>

<style lang="scss" scoped>
footer {
    padding: 0 20px;
    text-align: center;
    font-size: 0.9rem;
    color: var(--muted);

    a {
        color: inherit;
    }
}
</style>
