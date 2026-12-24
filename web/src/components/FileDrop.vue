<script setup lang="ts">
import { computed, ref } from "vue";

const props = defineProps<{ label: string; button: string; formats: string[]; megabytes: number; multiple?: boolean; busy?: boolean }>();
const emit = defineEmits<{ pick: [files: File[]] }>();

const over = ref(false), wrong = ref("");
const accept = computed(() => props.formats.map((f) => "." + f).join(", "));

function take(list: FileList | null | undefined) {
    const files = [...list ?? []];
    over.value = false;
    wrong.value = "";
    if (!files.length || props.busy) {
        return;
    }
    const other = files.find((f) => !props.formats.includes(f.name.split(".").pop()!.toLowerCase()));
    const big = files.find((f) => f.size > props.megabytes * 1024 * 1024);
    if (files.length > 1 && !props.multiple) {
        wrong.value = "Choose one file.";
    } else if (other) {
        wrong.value = `“${other.name}” can't be used. Choose a file that ends in ${accept.value}.`;
    } else if (big) {
        wrong.value = `“${big.name}” is larger than ${props.megabytes} MB.`;
    } else {
        emit("pick", files);
    }
}

function chosen(event: Event) {
    const input = event.target as HTMLInputElement;
    take(input.files);
    input.value = ""; // so that the same file can be chosen again
}
</script>

<template>
    <div class="drop" :class="{ over }" @dragover.prevent="over = !busy" @dragleave="over = false" @drop.prevent="take($event.dataTransfer?.files)">
        <label class="btn btn-secondary" :class="{ disabled: busy }">
            {{ busy ? "Uploading" : button }}
            <input type="file" class="visually-hidden" :accept="accept" :multiple="multiple" :disabled="busy" @change="chosen">
        </label>
        <p>{{ label }}<br><span class="quiet">{{ accept }}</span></p>
        <p v-if="wrong" role="alert">{{ wrong }}</p>
    </div>
</template>

<style scoped lang="scss">
.drop {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px 16px;
    padding: 16px;
    border: 1px dashed var(--edge);
    border-radius: 6px;

    &.over {
        border-color: var(--chord);
        background: var(--pick);
    }

    .btn {
        position: relative;

        &:focus-within {
            outline: 3px solid var(--chord);
            outline-offset: 2px;
        }
    }

    p {
        flex: 1 1 180px;
        margin: 0;
        overflow-wrap: anywhere;
    }

    [role="alert"] {
        flex-basis: 100%;
    }
}
</style>
