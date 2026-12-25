<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { inWords } from "../../../shared/shapes.ts";
import { getSetting } from "../app.ts";

// One chord: its name, where the fingers go, and the other ways to play it.
const props = defineProps<{ chord: string; name: string; url: string; chart: boolean; defines: Record<string, string> }>();

const charts = shallowRef<typeof import("../charts.ts")>();
const failed = ref(false);
const found = computed(() => props.chart && charts.value ? charts.value.findShapes(props.chord, props.defines) : undefined);
const at = ref(0);
const shape = computed(() => found.value?.shapes[at.value]);
const board = ref<HTMLElement>();
const { leftHanded } = getSetting();

function turn(by: number) {
    const n = found.value!.shapes.length;
    at.value = (at.value + by + n) % n;
}

watch(() => props.chord, () => at.value = 0);
watch([board, shape], () => board.value && shape.value && charts.value!.draw(board.value, shape.value, leftHanded), { flush: "post" });
onMounted(async () => {
    if (props.chart) {
        try {
            charts.value = await import("../charts.ts");
        } catch {
            failed.value = true;
        }
    }
});
</script>

<template>
    <div class="chart" :class="{ drawn: chart }">
        <a v-if="url" class="name" :href="url" target="_blank" rel="noopener">{{ name }}</a>
        <span v-else class="name">{{ name }}</span>
        <template v-if="chart">
            <p v-if="failed" role="status">The chart didn't load. Check your connection and open it again.</p>
            <p v-else-if="found && !shape">No chart for this chord.</p>
            <div v-else ref="board" class="board" role="img" :aria-label="shape ? `${name}, from the lowest string: ${inWords(shape)}` : `Loading ${name}`"></div>
            <div v-if="found && found.shapes.length > 1" class="more">
                <button type="button" class="btn btn-secondary" :aria-label="`Previous shape for ${name}`" @click="turn(-1)">‹</button>
                <span aria-live="polite">{{ at + 1 }} of {{ found.shapes.length }}</span>
                <button type="button" class="btn btn-secondary" :aria-label="`Next shape for ${name}`" @click="turn(1)">›</button>
            </div>
            <p v-if="found?.without" class="without">Shown without the {{ name.split("/")[1] }} in the bass.</p>
        </template>
    </div>
</template>

<style scoped lang="scss">
.chart {
    display: flex;
    flex-direction: column;
    align-items: center;

    &.drawn {
        width: 148px;
    }
}

.name {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    font-family: var(--heading);
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--chord);
}

.board {
    width: 140px;
    // Keeps its room while the chart loads
    min-height: 130px;

    :deep(svg) {
        display: block;
        width: 100%;
        height: auto;
    }
}

p {
    margin: 0 0 8px;
    font-size: 0.95rem;
    color: var(--muted);
}

.without {
    margin: 8px 0 0;
}

.more {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    margin-top: 8px;
    font-size: 0.95rem;
    font-variant-numeric: tabular-nums;

    .btn {
        width: 44px;
        padding: 0;
        font-size: 1.2rem;
    }
}
</style>
