<script setup lang="ts">
import { secondsLeft } from '../store'
defineProps<{ big?: boolean }>()
</script>

<template>
  <div v-if="secondsLeft !== null" class="timer" :class="{ big }" role="timer" :aria-label="`${secondsLeft} seconds left`">
    {{ secondsLeft }}
  </div>
</template>

<style scoped>
.timer {
  display: inline-grid;
  place-items: center;
  min-width: 64px;
  height: 64px;
  border-radius: 999px;
  background: #fff;
  color: var(--ink);
  border: 6px solid var(--red);
  font-weight: 700;
  font-size: 32px;
}
.timer.big { min-width: 150px; height: 150px; font-size: 84px; }
</style>
