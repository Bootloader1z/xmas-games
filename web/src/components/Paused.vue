<script setup lang="ts">
import { state } from '../store'
defineProps<{ big?: boolean }>()
</script>

<template>
  <div v-if="state?.paused" class="paused" :class="{ big }" role="status">Paused. Back in a moment.</div>
</template>

<style scoped>
.paused { padding: 10px 16px; border-radius: 16px; background: var(--gold); color: var(--ink); font-weight: 700; text-align: center; }
.paused.big { position: fixed; left: 50%; top: 24px; transform: translateX(-50%); z-index: 5; padding: 16px 48px; font-size: 44px; white-space: nowrap; border-radius: 28px; box-shadow: 0 8px 0 rgb(0 0 0 / 0.25); }
</style>
