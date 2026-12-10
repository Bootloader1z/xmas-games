<script setup lang="ts">
// Fixed positions (not random) so a re-render never reshuffles the pieces.
const COLORS = ['#f6c343', '#e8505b', '#4fb286', '#8fc1e8', '#fff9ec']
const bits = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: (i % 7) * 90,
  dur: 1800 + (i % 5) * 250,
  color: COLORS[i % COLORS.length],
  rot: (i * 53) % 360,
}))
</script>

<template>
  <div class="confetti" aria-hidden="true">
    <i v-for="(b, i) in bits" :key="i" :style="{ left: b.left + '%', background: b.color, animationDelay: b.delay + 'ms', animationDuration: b.dur + 'ms', '--r': b.rot + 'deg' }" />
  </div>
</template>

<style scoped>
/* Behind the page text, so a piece never hides a letter. */
.confetti { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: -1; }
i { position: absolute; top: -4vh; width: max(10px, 1.1vmin); height: max(15px, 1.7vmin); border-radius: 3px; animation: fall linear both; }
@keyframes fall {
  from { transform: translateY(0) rotate(var(--r)); }
  to { transform: translateY(112vh) rotate(calc(var(--r) + 720deg)); }
}
@media (prefers-reduced-motion: reduce) { .confetti { display: none; } }
</style>
