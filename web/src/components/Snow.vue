<script setup lang="ts">
// Fixed positions (not random) so a re-render never reshuffles the flakes. Hidden under prefers-reduced-motion.
const flakes = Array.from({ length: 26 }, (_, i) => ({
  left: (i * 41) % 100,
  size: 10 + ((i * 7) % 5) * 5,
  delay: -((i * 13) % 17) * 0.7,
  dur: 9 + (i % 6) * 2.2,
  drift: ((i * 29) % 9) - 4,
}))
</script>

<template>
  <div class="snow" aria-hidden="true">
    <i v-for="(f, k) in flakes" :key="k" :style="{ left: f.left + '%', width: f.size + 'px', height: f.size + 'px', animationDuration: f.dur + 's', animationDelay: f.delay + 's', '--dx': f.drift + 'vw' }" />
  </div>
</template>

<style scoped>
.snow { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: -1; }
i { position: absolute; top: -6vh; border-radius: 50%; background: var(--snow); opacity: 0.75; animation: snowfall linear infinite; }
@keyframes snowfall { to { transform: translate(var(--dx), 112vh); } }
@media (prefers-reduced-motion: reduce) { .snow { display: none; } }
</style>
