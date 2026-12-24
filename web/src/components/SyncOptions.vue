<script setup lang="ts">
import { useId } from "vue";

defineProps<{ syncMethod: string; simpleSync: number; advancedSync: string }>();
const emit = defineEmits<{ "update:syncMethod": [method: string]; "update:simpleSync": [ms: number]; "update:advancedSync": [points: string] }>();

const id = useId();
const setStart = (event: Event) => emit("update:simpleSync", Math.round((Number((event.target as HTMLInputElement).value) || 0) * 1000));
</script>

<template>
    <div class="sync">
        <div class="views" role="group" aria-label="How the tab follows the recording">
            <button type="button" :aria-pressed="syncMethod !== 'advanced'" @click="emit('update:syncMethod', 'simple')">One start time</button>
            <button type="button" :aria-pressed="syncMethod === 'advanced'" @click="emit('update:syncMethod', 'advanced')">Bar by bar</button>
        </div>

        <template v-if="syncMethod !== 'advanced'">
            <div class="start">
                <label :for="id">The first bar starts at</label>
                <input :id="id" type="number" class="form-control" step="0.1" :value="simpleSync / 1000" :aria-describedby="id + '-help'" @change="setStart">
                seconds
            </div>
            <p :id="id + '-help'" class="quiet">Enough for a recording with a steady tempo, when the tab has the same tempo.</p>
        </template>
        <template v-else>
            <label :for="id">Sync points</label>
            <textarea :id="id" class="form-control" rows="6" spellcheck="false" autocapitalize="off" :value="advancedSync" :placeholder="'Example:\n\\sync 0 0 36\n\\sync 16 0 35425'"
                :aria-describedby="id + '-help'"
                @input="emit('update:advancedSync', ($event.target as HTMLTextAreaElement).value)"></textarea>
            <p :id="id + '-help'" class="quiet">
                One point on each line: <code>\sync</code>, the bar (the first is 0), which time it is played (the first is 0), and the time in milliseconds.
                <a href="https://alphatab.net/docs/playground" target="_blank" rel="noopener">Make them in alphaTab's playground</a>
            </p>
        </template>
    </div>
</template>

<style scoped lang="scss">
.sync {
    display: flex;
    flex-direction: column;
    gap: 10px;

    .views {
        max-width: 320px;
    }

    .start {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;

        input {
            width: 84px;
        }
    }

    textarea {
        font-family: var(--mono);
        font-size: 0.9rem;
    }

    p {
        margin: 0;
    }

    code {
        color: inherit;
        font-family: var(--mono);
    }
}
</style>
