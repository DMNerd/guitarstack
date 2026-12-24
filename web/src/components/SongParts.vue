<script setup lang="ts">
// The order of a song, and what can be added to it.
defineProps<{ parts: string[]; active: number; chorus: string }>();
defineEmits<{ go: [index: number]; move: [index: number, by: number]; remove: [index: number]; add: [what: string]; close: [] }>();
</script>

<template>
    <nav aria-label="Parts of the song">
        <div class="top">
            <h2>Order</h2>
            <button type="button" class="btn btn-secondary close" @click="$emit('close')">Done</button>
        </div>
        <ol>
            <li v-for="(name, i) in parts" :key="i" :class="{ active: i === active }">
                <button type="button" class="name" :aria-current="i === active || undefined" @click="$emit('go', i)">{{ name }}</button>
                <button type="button" class="icon" :aria-label="`Move ${name} up`" :disabled="!i" @click="$emit('move', i, -1)">
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                        <path d="M5 12l5-5 5 5" />
                    </svg>
                </button>
                <button type="button" class="icon" :aria-label="`Move ${name} down`" :disabled="i === parts.length - 1" @click="$emit('move', i, 1)">
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                        <path d="M5 8l5 5 5-5" />
                    </svg>
                </button>
                <button type="button" class="icon" :aria-label="`Remove ${name}`" @click="$emit('remove', i)">
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                        <path d="M5 5l10 10M15 5L5 15" />
                    </svg>
                </button>
            </li>
        </ol>
        <h2 id="add-part">{{ parts.length > 1 ? "Add below the marked part" : "Add" }}</h2>
        <div class="add" role="group" aria-labelledby="add-part">
            <button v-for="n in ['Verse', 'Chorus', 'Bridge', 'Intro', 'Solo']" :key="n" type="button" class="btn btn-secondary" @click="$emit('add', n)">{{ n }}</button>
            <button v-if="chorus" type="button" class="btn btn-secondary" @click="$emit('add', 'repeat')">{{ chorus }} again</button>
            <button type="button" class="btn btn-secondary" @click="$emit('add', 'note')">Note</button>
        </div>
    </nav>
</template>

<style scoped lang="scss">
nav {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

h2 {
    margin: 0;
    font-family: inherit;
    font-size: 1rem;
    font-weight: 600;
    color: var(--muted);
}

.top {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.close {
    display: none;
}

ol {
    margin: 0;
    padding: 0;
    list-style: none;
}

li {
    display: flex;
    border-radius: 6px;

    &.active {
        background: var(--pick);

        .name {
            font-weight: 700;
        }
    }
}

.name,
.icon {
    min-height: 44px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--text);
}

.name {
    flex: 1;
    min-width: 0;
    padding-left: 10px;
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.icon {
    flex: none;
    width: 34px;
    color: var(--muted);

    &:hover:not(:disabled),
    &:focus-visible {
        color: var(--text);
    }

    &:disabled {
        opacity: 0.4;
    }

    svg {
        width: 20px;
        fill: none;
        stroke: currentColor;
        stroke-width: 2;
        stroke-linecap: round;
        stroke-linejoin: round;
    }
}

.add {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

@media (max-width: 1099.98px) {
    .close {
        display: inline-flex;
    }

    .icon {
        width: 44px;
    }

    ol {
        max-height: 34vh;
        overflow-y: auto;
    }
}
</style>
