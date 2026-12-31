import { createRouter, createWebHistory, RouteRecordRaw } from "vue-router";

import Layout from "./layouts/Layout.vue";
import Dashboard from "./pages/Dashboard.vue";
import Find from "./pages/Find.vue";
import Songs from "./pages/Songs.vue";
import SetLists from "./pages/SetLists.vue";
import SongBook from "./pages/SongBook.vue";
import SongNew from "./pages/SongNew.vue";
import SongEdit from "./pages/SongEdit.vue";
import Register from "./pages/Register.vue";
import Login from "./pages/Login.vue";
import Settings from "./pages/Settings.vue";
import { api, offline } from "./api.ts";

// These need alphaTab, which is large, so it loads only with them
const Tab = () => import("./pages/Tab.vue");
const TabConfig = () => import("./pages/TabConfig.vue");
const TabNew = () => import("./pages/TabNew.vue");

const routes: RouteRecordRaw[] = [
    {
        path: "/empty",
        component: Layout,
        children: [
            {
                path: "",
                component: Dashboard,
                children: [
                    // Songs come first. Searches had this address before.
                    { path: "/", redirect: (to) => to.query.q ? "/find" : "/songs" },
                    { path: "/find", component: Find, meta: { key: "find", title: "Find" } },
                    { path: "/songs", component: Songs, meta: { key: "songs", title: "Songs" } },
                    { path: "/songs/new", component: SongNew, meta: { title: "Paste a song" } },
                    { path: "/songs/write", component: SongEdit, meta: { title: "Write a song" } },
                    { path: "/songs/:id", component: Songs, meta: { key: "songs", title: "Songs" } },
                    { path: "/songs/:id/edit", component: SongEdit, meta: { title: "Edit the song" } },
                    { path: "/set-lists", component: SetLists, meta: { title: "Set lists" } },
                    { path: "/set-lists/:id", component: SetLists, meta: { title: "Set lists" } },
                    { path: "/print", component: SongBook, meta: { key: "print", title: "Print songs", hideFooter: true } },
                    { path: "/tabs", redirect: "/songs" },
                    {
                        path: "/tab/:id/edit/info",
                        component: TabConfig,
                        meta: { title: "Edit the tab" },
                    },
                    {
                        path: "/tab/:id/edit/audio",
                        component: TabConfig,
                        meta: { title: "Edit the tab" },
                    },
                    {
                        path: "/tab/:id/edit/tab-file",
                        component: TabConfig,
                        meta: { title: "Edit the tab" },
                    },
                    {
                        name: "tabNew",
                        path: "/new-tab",
                        component: TabNew,
                        meta: { title: "Upload tabs" },
                    },
                    {
                        name: "tab",
                        path: "/tab/:id",
                        component: Tab,
                        meta: { hideFooter: true },
                    },
                    {
                        name: "settings",
                        path: "/settings",
                        meta: { title: "Settings" },
                        component: Settings,
                    },
                ],
            },
            {
                name: "register",
                path: "/register",
                component: Register,
            },
            {
                name: "login",
                path: "/login",
                component: Login,
            },
        ],
    },
];

export const router = createRouter({
    linkActiveClass: "active",
    history: createWebHistory(),
    routes,
});

router.afterEach((to) => {
    document.title = to.meta.title ? `${to.meta.title} - Guitarstack` : "Guitarstack";
});

// The pages for tabs are only on the device when a tab is kept there, and an update of the server removes the older ones
router.onError(async (_, to) => {
    if (navigator.onLine) {
        // Finds out whether the server is there, see api.ts
        await api("/login-options", undefined, "GET", 4000).catch(() => {});
    } else {
        offline.value = true;
    }
    if (offline.value) {
        if (to.path !== "/songs") {
            router.replace("/songs");
        }
        return;
    }
    // Loads the newest app at that address. Not twice in a row, so that a page that never loads can't go round in circles.
    const last = Number(sessionStorage.getItem("loadedAfresh"));
    if (Date.now() - last > 10_000) {
        sessionStorage.setItem("loadedAfresh", String(Date.now()));
        location.assign(to.fullPath);
    }
});

// Demo mode navigation guard
router.beforeEach((to, from, next) => {
    if (window.isDemo === true) {
        // Allow access to Settings, Tab pages, and Register (setup) page only
        const isTabPage = to.path.startsWith("/tab/");
        const isSettingsPage = to.path === "/settings";
        const isRegisterPage = to.path === "/register";

        if (!isTabPage && !isSettingsPage && !isRegisterPage) {
            // Redirect to demo tab
            next("/tab/1?audio=youtube-VuKSlOT__9s&track=2");
        } else {
            next();
        }
    } else {
        next();
    }
});
