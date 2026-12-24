<script>
import { defineComponent } from "vue";
import { notify } from "@kyvg/vue3-notification";
import { baseURL, getSetting } from "../app.js";
import { isLoggedIn } from "../auth-client.js";
import TabItem from "../components/TabItem.vue";

export default defineComponent({
    components: {
        TabItem,
    },

    data() {
        return {
            tabList: [],
            ready: false,
            isLoggedIn: false,
            searchQuery: "",
            setting: {},
            recentLimit: 6,
        };
    },

    async mounted() {
        this.isLoggedIn = await isLoggedIn();
        this.setting = getSetting();

        if (!this.isLoggedIn) {
            this.$router.push({ path: "/login", query: { next: "/tabs" } });
            return;
        }

        try {
            const res = await fetch(baseURL + "/api/tabs", { credentials: "include" });
            const data = await res.json();
            // The API can return { ok: false } without a tabs array (e.g. an
            // expired session), so guard against assigning undefined.
            this.tabList = Array.isArray(data.tabs) ? data.tabs : [];
            this.ready = true;

            await this.$nextTick();
            this.$refs.searchInput?.focus();
        } catch (error) {
            notify({
                text: error.message,
                type: "error",
            });
        }
    },

    computed: {
        filteredTabList() {
            if (!this.searchQuery.trim()) return this.tabList;

            const query = this.searchQuery.trim().toLowerCase();

            return this.tabList.filter((tab) => {
                const title = (tab.title || "").toLowerCase();
                const artist = (tab.artist || "").toLowerCase();
                return title.includes(query) || artist.includes(query);
            });
        },

        favoritedTabs() {
            return this.tabList.filter((tab) => tab.fav);
        },

        // Tabs the user opened most recently (tracked via lastAccessAt in KV).
        recentTabs() {
            const opened = this.tabList
                .filter((tab) => tab.lastAccessAt)
                .sort((a, b) => new Date(b.lastAccessAt).getTime() - new Date(a.lastAccessAt).getTime());
            return opened.slice(0, this.recentLimit);
        },

        groupedTabs() {
            const groups = {};

            for (const tab of this.filteredTabList) {
                const rawArtist = tab.artist || "Unknown Artist";

                // Normalize for grouping (ignore case + trim)
                const key = rawArtist.trim().toLowerCase();

                if (!groups[key]) {
                    groups[key] = {
                        displayName: rawArtist.trim() || "Unknown Artist",
                        tabs: [],
                    };
                }

                groups[key].tabs.push(tab);
            }

            // Sort artists alphabetically
            const sortedArtists = Object.values(groups).sort((a, b) => a.displayName.localeCompare(b.displayName));

            // Sort songs alphabetically inside each artist
            sortedArtists.forEach((group) => {
                group.tabs.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
            });

            return sortedArtists;
        },
    },

    methods: {
        handleFavToggled() {
            // Force re-render by creating a new array reference
            this.tabList = [...this.tabList];
        },

        async deleteTab(id, title, artist) {
            if (!confirm(`Are you sure you want to delete ${artist} - ${title}?`)) return;

            try {
                const res = await fetch(baseURL + `/api/tab/${id}`, {
                    method: "DELETE",
                    credentials: "include",
                });

                if (res.status === 200) {
                    this.tabList = this.tabList.filter((tab) => tab.id !== id);

                    notify({
                        text: "Tab deleted successfully",
                        type: "success",
                    });
                } else {
                    const data = await res.json();
                    throw new Error(data.message || "Failed to delete tab");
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
    <main class="page">
        <p v-if="!ready" role="status" class="quiet">Loading your tabs</p>
        <div v-else-if="!tabList.length" class="empty home-col-tablist">
            <h1>No tabs yet</h1>
            <p>Paste a tab as text, or upload Guitar Pro and MusicXML files.</p>
            <div class="actions">
                <router-link class="btn btn-primary" to="/new-tab">Upload files</router-link>
                <router-link class="btn btn-secondary" to="/songs/new">Paste a tab</router-link>
            </div>
        </div>
        <div v-else class="columns">
            <section class="home-col-tablist" aria-label="All tabs">
                <div class="tools">
                    <div class="search">
                        <label for="tab-search">Search your tabs ({{ tabList.length }})</label>
                        <input id="tab-search" ref="searchInput" v-model="searchQuery" type="search" class="form-control" autocomplete="off">
                    </div>
                    <router-link class="btn btn-secondary" to="/new-tab">Upload files</router-link>
                    <router-link class="btn btn-secondary" to="/songs/new">Paste a tab</router-link>
                </div>
                <template v-if="setting.groupByArtist">
                    <div v-for="group in groupedTabs" :key="group.displayName" class="group">
                        <h2>{{ group.displayName }}</h2>
                        <div class="rows">
                            <TabItem v-for="tab in group.tabs" :key="tab.id" :tab="tab" :show-artist="false" @delete="deleteTab" @favToggled="handleFavToggled" />
                        </div>
                    </div>
                </template>
                <div v-else-if="filteredTabList.length" class="rows">
                    <TabItem v-for="tab in filteredTabList" :key="tab.id" :tab="tab" @delete="deleteTab" @favToggled="handleFavToggled" />
                </div>
                <p v-if="!filteredTabList.length" role="status" class="quiet">None of your tabs match “{{ searchQuery }}”.</p>
            </section>

            <div class="shelf">
                <section class="box box-left">
                    <h2>Opened last</h2>
                    <p v-if="!recentTabs.length" class="quiet">Tabs you open show up here.</p>
                    <div v-else class="rows">
                        <TabItem v-for="tab in recentTabs" :key="tab.id" :tab="tab" :actions="false" @favToggled="handleFavToggled" />
                    </div>
                </section>
                <section class="box box-right">
                    <h2>Favourites</h2>
                    <p v-if="!favoritedTabs.length" class="quiet">Tabs you mark with the star show up here.</p>
                    <div v-else class="rows">
                        <TabItem v-for="tab in favoritedTabs" :key="tab.id" :tab="tab" :actions="false" @favToggled="handleFavToggled" />
                    </div>
                </section>
            </div>
        </div>
    </main>
</template>

<style scoped lang="scss">
.columns {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: 48px;
    align-items: start;
}

.empty {
    max-width: 50ch;
    padding: 40px 0;

    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 24px;
    }
}

.tools {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px 8px;
    margin-bottom: 16px;

    .search {
        flex: 1 1 240px;
    }

    label {
        margin-bottom: 6px;
        font-weight: 500;
    }
}

h2 {
    margin: 0 0 12px;
    font-size: 1.35rem;
}

.group,
.box {
    margin-bottom: 40px;
}

@media (max-width: 767.98px) {
    .columns {
        display: flex;
        flex-direction: column-reverse;
        align-items: stretch;
        gap: 0;
    }
}
</style>
