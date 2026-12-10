<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
// Counts from `from` up to `value`. With prefers-reduced-motion it shows the number at once.
const props = defineProps<{ value: number; from?: number }>()
const shown = ref(props.from ?? props.value)
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
let raf = 0
function run(to: number) {
  cancelAnimationFrame(raf)
  const from = shown.value
  if (reduce || from === to) { shown.value = to; return }
  const t0 = performance.now()
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / 700)
    shown.value = Math.round(from + (to - from) * (1 - (1 - k) ** 3))
    if (k < 1) raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
}
onMounted(() => run(props.value))
watch(() => props.value, run)
onUnmounted(() => cancelAnimationFrame(raf))
</script>

<template><span>{{ shown }}</span></template>
