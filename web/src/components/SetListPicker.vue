<script setup lang="ts">
import { onMounted, ref } from "vue";
import { isIn, type SetList, type SetSong } from "../../../shared/set-lists.ts";
import { api, message } from "../api.ts";

// Puts one song into set lists and takes it out again
const props = defineProps<{ song: SetSong; title: string; lists: SetList[] }>();
const emit = defineEmits<{ changed: []; close: [] }>();

const dialog = ref<HTMLDialogElement>();
const name = ref("");
const error = ref("");
const busy = ref(false);
onMounted(() => dialog.value!.showModal());

async function send(path: string, body: unknown): Promise<boolean> {
    if (busy.value) {
        return false;
    }
    busy.value = true;
    error.value = "";
    try {
        await api(path, body);
        return true;
    } catch (e) {
        error.value = message(e);
        return false;
    } finally {
        busy.value = false;
        emit("changed");
    }
}

async function toggle(list: SetList, e: Event) {
    const box = e.target as HTMLInputElement, inside = box.checked;
    if (!await send(`/set-lists/${list.id}/song`, { song: props.song, inside })) {
        box.checked = !inside;
    }
}

async function create() {
    if (await send("/set-lists", { name: name.value, songs: [props.song] })) {
        name.value = "";
    }
}
</script>

<template>
    <dialog ref="dialog" aria-labelledby="picker-title" @close="emit('close')">
        <h2 id="picker-title">Set lists with “{{ title }}”</h2>
        <ul v-if="lists.length">
            <li v-for="l in lists" :key="l.id">
                <label>
                    <input type="checkbox" class="form-check-input" :checked="isIn(l.songs, song)" @change="toggle(l, $event)">
                    {{ l.name }}
                </label>
            </li>
        </ul>
        <form @submit.prevent="create">
            <label for="picker-name">New set list</label>
            <div>
                <input id="picker-name" v-model="name" class="form-control" autocomplete="off" maxlength="100" required>
                <button class="btn btn-secondary">Create</button>
            </div>
        </form>
        <p v-if="error" role="alert">{{ error }}</p>
        <button type="button" class="btn btn-primary done" @click="dialog!.close()">Done</button>
    </dialog>
</template>

<style scoped lang="scss">
dialog {
    width: min(420px, calc(100vw - 40px));
    max-height: calc(100dvh - 40px);
    padding: 20px;
    border: 1px solid var(--edge);
    border-radius: 6px;
    background: var(--bg);
    color: var(--text);

    &::backdrop {
        background: rgb(0 0 0 / 50%);
    }
}

h2 {
    margin: 0 0 12px;
    font-size: 1.4rem;
    overflow-wrap: anywhere;
}

ul {
    margin: 0 0 16px;
    padding: 0;
    list-style: none;

    label {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 44px;
        cursor: pointer;
        overflow-wrap: anywhere;
    }

    input {
        flex: none;
        width: 1.5em;
        height: 1.5em;
        margin: 0;
    }
}

form {
    label {
        margin-bottom: 6px;
        font-weight: 500;
    }

    div {
        display: flex;
        gap: 8px;
    }
}

p {
    margin: 12px 0 0;
}

.done {
    width: 100%;
    margin-top: 20px;
}
</style>
