<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { returnAddress } from "../../../shared/common.ts";
import { message } from "../api.ts";
import { baseURL } from "../app.ts";
import { authClient, isLoggedIn } from "../auth-client.ts";

const route = useRoute(), router = useRouter();
const options = ref<{ sso: string | null; password: boolean } | null>(null);
const email = ref(""), password = ref(""), rememberMe = ref(true);
const busy = ref(false);
const error = ref(route.query.error ? "This account can't use Guitarstack. Ask the person who runs it for access." : "");

// Only paths of this site, so a link can't send someone elsewhere after the login
const wanted = String(route.query.next ?? "/");
const next = /^\/(?![/\\])/.test(wanted) ? wanted : "/";

const ask = async (path: string) => (await fetch(baseURL + path, { credentials: "include" })).json();

onMounted(async () => {
    try {
        // Single sign-on comes back here, and this page knows where to go on
        if (!route.query.error && await isLoggedIn()) {
            await router.replace(next);
            return;
        }
        options.value = await ask("/api/login-options");
        if (options.value!.password && !options.value!.sso && !await ask("/api/is-finish-setup")) {
            router.replace("/register");
        }
        if (options.value!.sso && !options.value!.password && !route.query.error && !("out" in route.query) && !justTried()) {
            await singleSignOn();
        }
    } catch {
        error.value = "Guitarstack can't be reached. Reload the page to try again.";
    }
});

/** True when the last automatic login was moments ago, so a login that doesn't stick can't go round in circles. */
function justTried() {
    const last = Number(sessionStorage.getItem("autoLogin"));
    sessionStorage.setItem("autoLogin", String(Date.now()));
    return Date.now() - last < 10_000;
}

async function singleSignOn() {
    busy.value = true;
    error.value = "";
    try {
        const res = await fetch(baseURL + "/api/auth/sign-in/oauth2", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ providerId: "oidc", callbackURL: returnAddress(next), errorCallbackURL: "/login" }),
        });
        const { url } = await res.json();
        if (!url) {
            throw new Error(`${options.value!.sso} can't be reached. Try again in a moment.`);
        }
        // The back button skips this page
        location.replace(url);
    } catch (e) {
        error.value = message(e);
        busy.value = false;
    }
}

async function submit() {
    busy.value = true;
    error.value = "";
    const answer = await authClient.signIn.email({ email: email.value, password: password.value, rememberMe: rememberMe.value });
    busy.value = false;
    if (answer.error) {
        error.value = answer.error.message ?? "The login didn't work. Try again.";
    } else {
        router.push(next);
    }
}
</script>

<template>
    <main class="login">
        <h1>Guitarstack</h1>
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-if="options?.sso && !options.password && busy" role="status">Opening {{ options.sso }}…</p>
        <button v-else-if="options?.sso" type="button" class="btn btn-primary w-100" :disabled="busy" @click="singleSignOn">Log in with {{ options.sso }}</button>
        <form v-if="options?.password" @submit.prevent="submit">
            <div>
                <label for="email">Email</label>
                <input id="email" v-model="email" type="email" class="form-control" autocomplete="username" required>
            </div>
            <div>
                <label for="password">Password</label>
                <input id="password" v-model="password" type="password" class="form-control" autocomplete="current-password" required>
            </div>
            <div class="form-check">
                <input id="remember" v-model="rememberMe" class="form-check-input" type="checkbox">
                <label class="form-check-label" for="remember">Remember me</label>
            </div>
            <button class="btn w-100" :class="options.sso ? 'btn-secondary' : 'btn-primary'" type="submit" :disabled="busy">Log in</button>
        </form>
    </main>
</template>

<style lang="scss">
.login {
    max-width: 380px;
    margin: 0 auto;
    padding: 12vh 20px 40px;

    h1 {
        margin-bottom: 24px;
        font-size: 2.5rem;
    }

    form {
        display: flex;
        flex-direction: column;
        gap: 16px;
    }

    .btn-primary + form {
        margin-top: 32px;
        padding-top: 24px;
        border-top: 1px solid var(--line);
    }

    label:not(.form-check-label) {
        margin-bottom: 6px;
        font-weight: 500;
    }
}
</style>
