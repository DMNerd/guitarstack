<script>
import { defineComponent } from "vue";
import { authClient } from "../auth-client.ts";
import { notify } from "@kyvg/vue3-notification";
import { baseURL } from "../app.js";

export default defineComponent({
    data() {
        return {
            processing: false,
            email: "",
            password: "",
            repeatPassword: "",
        };
    },
    async mounted() {
        const res = await fetch(baseURL + "/api/is-finish-setup");
        const isFinishSetup = await res.json();
        if (isFinishSetup) {
            this.$router.push("/");
        }
    },
    methods: {
        async submit() {
            if (this.password !== this.repeatPassword) {
                notify({
                    title: "Passwords do not match",
                    type: "error",
                });
                return;
            }

            this.processing = true;
            const { data, error } = await authClient.signUp.email({
                email: this.email,
                name: "Admin",
                password: this.password,
            });

            if (error) {
                notify({
                    title: error.message,
                    type: "error",
                });
            } else {
                this.$router.push("/");
            }

            this.processing = false;
        },
    },
});
</script>

<template>
    <main class="login">
        <h1>Set up Guitarstack</h1>
        <p>Create the account you will log in with.</p>
        <form @submit.prevent="submit">
            <div>
                <label for="email">Email</label>
                <input id="email" v-model="email" type="email" class="form-control" autocomplete="username" required>
            </div>
            <div>
                <label for="password">Password, at least 8 characters</label>
                <input id="password" v-model="password" type="password" class="form-control" autocomplete="new-password" minlength="8" required>
            </div>
            <div>
                <label for="repeat">Password again</label>
                <input id="repeat" v-model="repeatPassword" type="password" class="form-control" autocomplete="new-password" required>
            </div>
            <button class="btn btn-primary w-100" type="submit" :disabled="processing">Create account</button>
        </form>
    </main>
</template>
