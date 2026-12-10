<script setup lang="ts">
// Countdown Freeze clock. It counts down to the hidden target, then hides for the second half so players must judge the time.
import { computed } from 'vue'
import { state, leftMs } from '../store'
defineProps<{ big?: boolean }>()
const elapsed = computed(() => (state.value?.limit_ms ?? 0) - (leftMs.value ?? 0))
const target = computed(() => state.value?.target_ms ?? 0)
const shown = computed(() => elapsed.value < target.value / 2)
const text = computed(() => (shown.value ? Math.max(0, (target.value - elapsed.value) / 1000).toFixed(1) : '?.?'))
</script>

<template>
  <div class="fc" :class="{ big, hidden: !shown }" role="timer" :aria-label="shown ? `${text} seconds` : 'The clock is hidden'">{{ text }}</div>
</template>

<style scoped>
.fc { display: inline-grid; place-items: center; min-width: 200px; padding: 8px 28px; border-radius: 28px; background: #fff; color: var(--ink); border: 6px solid var(--red); font-weight: 700; font-size: 56px; font-variant-numeric: tabular-nums; }
.fc.big { min-width: 420px; font-size: 150px; padding: 8px 48px; }
.fc.hidden { background: var(--bg-2); color: var(--gold); border-color: var(--gold); }
</style>
