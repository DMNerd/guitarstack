<script>
import { defineComponent } from "vue";
import { notify } from "@kyvg/vue3-notification";
import { baseURL } from "../app.js";

export default defineComponent({
    props: {
        tab: {
            type: Object,
            required: true,
        },
        showArtist: {
            type: Boolean,
            default: true,
        },
        /** Whether to show Edit and Delete. */
        actions: {
            type: Boolean,
            default: true,
        },
    },

    emits: ["delete", "favToggled"],

    methods: {
        handleEdit() {
            this.$router.push(`/tab/${this.tab.id}/edit/info`);
        },

        handleDelete() {
            this.$emit("delete", this.tab.id, this.tab.title, this.tab.artist);
        },

        async toggleFav() {
            const newFavStatus = !this.tab.fav;

            try {
                const res = await fetch(baseURL + `/api/tab/${this.tab.id}/fav`, {
                    method: "POST",
                    credentials: "include",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        fav: newFavStatus,
                    }),
                });

                if (res.status === 200) {
                    this.tab.fav = newFavStatus;
                    this.$emit("favToggled");
                } else {
                    const data = await res.json();
                    throw new Error(data.message || "Failed to update favorite status");
                }
            } catch (error) {
                notify({
                    text: error.message,
                    type: "error",
                });
            }
        },
    },
});
</script>

<template>
    <div class="tab-item">
        <router-link class="row-link info" :to="`/tab/${tab.id}`">
            <span class="what"><span class="title">{{ tab.title }}</span><span v-if="showArtist" class="quiet artist">{{ tab.artist }}</span></span>
        </router-link>
        <button type="button" class="icon fav-btn" :class="{ 'fav-active': tab.fav }" :aria-pressed="Boolean(tab.fav)" :aria-label="`Favourite: ${tab.title}`" @click="toggleFav">
            <font-awesome-icon :icon='tab.fav ? "star" : ["far", "star"]' />
        </button>
        <template v-if="actions">
            <button type="button" class="icon" :aria-label="`Edit ${tab.title}`" @click="handleEdit"><font-awesome-icon icon="pen" /></button>
            <button type="button" class="icon" :aria-label="`Delete ${tab.title}`" @click="handleDelete"><font-awesome-icon icon="trash" /></button>
        </template>
    </div>
</template>

<style scoped lang="scss">
.tab-item {
    display: flex;
    align-items: center;
    border-bottom: 1px solid var(--line);
}

.icon {
    flex: none;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--muted);

    &:hover {
        background: var(--pick);
        color: var(--text);
    }

    &.fav-active {
        color: var(--chord);
    }
}
</style>
