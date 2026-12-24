import { createRouter, createWebHistory, RouteRecordRaw } from "vue-router";

import Layout from "./layouts/Layout.vue";
import Dashboard from "./pages/Dashboard.vue";
import Find from "./pages/Find.vue";
import Songs from "./pages/Songs.vue";
import SongNew from "./pages/SongNew.vue";
import SongEdit from "./pages/SongEdit.vue";
import Register from "./pages/Register.vue";
import Login from "./pages/Login.vue";
import TabConfig from "./pages/TabConfig.vue";
import Settings from "./pages/Settings.vue";
import TabNew from "./pages/TabNew.vue";

const Tab = () => import("./pages/Tab.vue");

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
