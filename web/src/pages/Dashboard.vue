<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { message, offline } from "../api.ts";
import { generalError } from "../app.ts";
import { authClient, isLoggedIn } from "../auth-client.ts";
import { forget } from "../offline.ts";

const route = useRoute(), router = useRouter();
const loggedIn = ref<boolean | null>(null);
const fixedHeader = ref(false);
const places = [{ name: "Songs", to: "/songs" }, { name: "Set lists", to: "/set-lists" }, { name: "Find", to: "/find" }];

/** A song that is played from a set list belongs there. */
const here = computed(() => route.query.set ? "/set-lists" : /^\/(?:tab\/|new-tab|print)/.test(route.path) ? "/songs" : route.path);
const isHere = (to: string) => here.value.startsWith(to);

watch(route, () => fixedHeader.value = false);
async function checkLogin() {
    loggedIn.value = await isLoggedIn();
    // Shared tabs and settings are the only pages without a login. The page inside may have sent
    // the visitor to the login already.
    if (loggedIn.value === false && !/^\/(?:tab\/[^/]+$|settings|login)/.test(route.path) && !window.isDemo) {
        // What stands behind the # can be a whole song. The paste page has kept it, and it must not reach the server.
        const next = route.fullPath.split("#")[0];
        router.replace({ path: "/login", query: next === "/songs" ? {} : { next } });
    }
}
onMounted(checkLogin);
watch(offline, (now) => !now && checkLogin());

async function logOut() {
    // First, so that the songs are gone even when the rest fails
    await forget();
    const answer = await authClient.signOut().catch((e) => ({ error: { message: message(e) } }));
    if (answer.error) {
        generalError(new Error("You're still logged in, because Guitarstack can't be reached. The songs saved on this device are gone. Try again when you're online."));
        return;
    }
    // Once more, in case the song list was still loading and saved them again
    await forget();
    router.push("/login?out");
}
</script>

<template>
    <div class="shell" :class="{ 'fixed-header': fixedHeader }">
        <a class="skip" href="#content">Skip to the page</a>
        <header>
            <div class="top">
                <router-link class="name" to="/">Guitarstack</router-link>
                <div class="account">
                    <span role="status">{{ offline ? "Offline" : "" }}</span>
                    <router-link to="/settings">Settings</router-link>
                    <button v-if="loggedIn && !offline" type="button" @click="logOut">Log out</button>
                    <router-link v-else-if="loggedIn === false" :to="{ path: '/login', query: { next: route.fullPath } }">Log in</router-link>
                </div>
            </div>
            <div class="strings" aria-hidden="true"><i v-for="n in 6" :key="n"></i></div>
            <nav v-if="loggedIn !== false" aria-label="Main">
                <router-link v-for="p in places" :key="p.to" :to="p.to" :class="{ here: isHere(p.to) }" :aria-current="isHere(p.to) ? 'page' : undefined">{{ p.name }}</router-link>
            </nav>
        </header>
        <div id="content" tabindex="-1">
            <router-view v-slot="{ Component }">
                <!-- One tab after another in a set list: each needs a player of its own -->
                <component :is="Component" :key="route.name === 'tab' ? String(route.params.id) : undefined" @setFixedHeader="fixedHeader = $event" />
            </router-view>
        </div>
    </div>
</template>

<style lang="scss" scoped>
.skip {
    position: absolute;
    left: -999px;

    &:focus {
        left: 16px;
        top: 8px;
        z-index: 1100;
        padding: 8px 12px;
        background: var(--bg);
    }
}

#content:focus {
    outline: none;
}

header {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    background: var(--bg);
}

.top {
    display: contents;
}

.name {
    grid-column: 1;
    grid-row: 1;
    padding: 12px 32px;
    font-family: var(--heading);
    font-size: 1.6rem;
    font-weight: 700;
    color: var(--text);
    text-decoration: none;
}

nav {
    grid-column: 2;
    grid-row: 1;
    display: flex;

    a {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 64px;
        padding: 0 20px;
        font-size: 1.12rem;
        font-weight: 500;
        color: var(--muted);
        text-decoration: none;

        &:hover {
            color: var(--text);
        }

        &.here {
            font-weight: 600;
            color: var(--text);
        }

        // A fret dot on the strings marks the open section
        &.here::after {
            content: "";
            position: absolute;
            left: 50%;
            bottom: -21px;
            z-index: 1;
            width: 16px;
            height: 16px;
            margin-left: -8px;
            border-radius: 50%;
            background: var(--text);
            box-shadow: 0 0 0 3px var(--bg);
        }
    }
}

.account {
    grid-column: 3;
    grid-row: 1;
    display: flex;
    align-items: center;
    gap: 24px;
    padding: 0 32px;

    a,
    button {
        display: inline-flex;
        align-items: center;
        min-height: 44px;
        padding: 0;
        border: 0;
        background: none;
        color: var(--muted);
        text-decoration: none;

        &:hover {
            color: var(--text);
            text-decoration: underline;
        }
    }
}

.strings {
    grid-column: 1 / -1;
    grid-row: 2;
    display: flex;
    flex-direction: column;
    gap: 3px;

    i {
        height: 1px;
        background: var(--string);

        &:nth-child(4),
        &:nth-child(5) {
            height: 2px;
        }

        &:nth-child(6) {
            height: 3px;
        }
    }
}

.fixed-header {
    padding-top: 90px;

    header {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        z-index: 1000;
    }
}

@media (max-width: 767.98px) {
    .shell {
        padding-bottom: calc(100px + env(safe-area-inset-bottom));
    }

    .name {
        padding: 8px 20px;
    }

    .account {
        gap: 20px;
        padding: 0 20px;
    }

    // The sections move to the thumb: strings on top, names below
    .strings {
        position: fixed;
        bottom: calc(64px + env(safe-area-inset-bottom));
        left: 0;
        right: 0;
        z-index: 1001;
        background: var(--bg);
    }

    nav {
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        z-index: 1001;
        padding-bottom: env(safe-area-inset-bottom);
        background: var(--bg);

        a {
            flex: 1;

            &.here::after {
                top: -17px;
                bottom: auto;
            }
        }
    }

    .fixed-header {
        padding-top: 60px;
    }
}
</style>
