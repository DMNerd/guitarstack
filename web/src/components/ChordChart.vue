<script lang="ts">
import { reactive } from "vue";

/** The shape picked for each chord, on this device. All charts of a chord show the same one. */
const chosen = reactive<Record<string, string>>(JSON.parse(localStorage.getItem("chord-shapes") ?? "{}"));
</script>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { inWords } from "../../../shared/shapes.ts";
import { getSetting } from "../app.ts";

// One chord: its name, where the fingers go, and the other ways to play it. In a row of charts, a tap on the
// chart shows the next way, so that the row stays low and the song in sight.
const props = defineProps<{ chord: string; name: string; url: string; chart: boolean; defines: Record<string, string>; inRow?: boolean }>();

const charts = shallowRef<typeof import("../charts.ts")>();
const failed = ref(false);
const found = computed(() => props.chart && charts.value ? charts.value.findShapes(props.chord, props.defines) : undefined);
const count = computed(() => found.value?.shapes.length ?? 0);
const at = computed(() => Math.max(0, found.value?.shapes.findIndex((s) => inWords(s) === chosen[props.chord]) ?? 0));
const shape = computed(() => found.value?.shapes[at.value]);
const says = computed(() => shape.value ? `${props.name}, from the lowest string: ${inWords(shape.value)}` : `Loading ${props.name}`);
const board = ref<HTMLElement>();
const { leftHanded } = getSetting();

function turn(by: number) {
    chosen[props.chord] = inWords(found.value!.shapes[(at.value + by + count.value) % count.value]);
    localStorage.setItem("chord-shapes", JSON.stringify(chosen));
}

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
    <div class="chart" :class="{ drawn: chart, 'in-row': inRow }">
        <a v-if="url" class="name" :href="url" target="_blank" rel="noopener">{{ name }}</a>
        <span v-else class="name">{{ name }}</span>
        <template v-if="chart">
            <p v-if="failed" role="status">The chart didn't load. Check your connection and open it again.</p>
            <p v-else-if="found && !shape">No chart for this chord.</p>
            <button v-else-if="inRow && count > 1" type="button" class="next" :aria-label="`${says}. Shape ${at + 1} of ${count}, show the next`" @click="turn(1)">
                <span ref="board" class="board"></span>
                <span class="count">{{ at + 1 }} of {{ count }} ›</span>
            </button>
            <div v-else ref="board" class="board" role="img" :aria-label="says"></div>
            <div v-if="!inRow && count > 1" class="more">
                <button type="button" class="btn btn-secondary" :aria-label="`Previous shape for ${name}`" @click="turn(-1)">‹</button>
                <span aria-live="polite">{{ at + 1 }} of {{ count }}</span>
                <button type="button" class="btn btn-secondary" :aria-label="`Next shape for ${name}`" @click="turn(1)">›</button>
            </div>
            <p v-if="found?.without">Without the {{ name.split("/")[1] }} in the bass.</p>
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

    &.in-row.drawn {
        width: 112px;
    }
}

.name {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 32px;
    font-family: var(--heading);
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--chord);
}

.board {
    display: block;
    width: 100%;
    // Keeps its room while the chart loads
    aspect-ratio: 400 / 372;

    :deep(svg) {
        display: block;
        width: 100%;
        height: auto;
    }
}

.next {
    width: 100%;
    padding: 0 0 6px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: inherit;

    &:hover {
        background: var(--pick);
    }
}

.count {
    font-size: 0.95rem;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
}

.next:hover .count {
    color: var(--text);
}

p {
    margin: 4px 0 0;
    font-size: 0.95rem;
    line-height: 1.3;
    text-align: center;
    color: var(--muted);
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
