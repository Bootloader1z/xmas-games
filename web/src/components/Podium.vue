<script setup lang="ts">
import type { Row } from '../store'
const props = defineProps<{ rows: Row[] }>()
// Visual order: 2nd, 1st, 3rd.
const slots = [1, 0, 2].filter((i) => props.rows[i]).map((i) => ({ row: props.rows[i], rank: i + 1 }))
</script>

<template>
  <ol class="podium" aria-label="Top three">
    <li v-for="s in slots" :key="s.rank" :class="'r' + s.rank">
      <span class="av" aria-hidden="true">{{ s.row.emoji }}</span>
      <b class="nm">{{ s.row.name }}</b>
      <span class="sc">{{ s.row.score }}</span>
      <div class="bar"><span>{{ s.rank }}</span></div>
    </li>
  </ol>
</template>

<style scoped>
.podium { list-style: none; margin: 0; padding: 0; display: flex; align-items: flex-end; justify-content: center; gap: 16px; }
li { display: grid; justify-items: center; width: 31%; min-width: 0; text-align: center; }
.av { font-size: 64px; line-height: 1.1; }
.nm { font-size: 30px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc { font-size: 30px; margin-bottom: 8px; }
.bar { width: 100%; border-radius: 16px 16px 0 0; display: grid; place-items: start center; padding-top: 12px; color: var(--ink); font-size: 64px; font-weight: 700; transform-origin: bottom; animation: grow 700ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
.r1 .bar { height: 220px; background: var(--gold); animation-delay: 700ms; }
.r2 .bar { height: 160px; background: #d9e2dd; animation-delay: 350ms; }
.r3 .bar { height: 110px; background: #e0a96d; animation-delay: 0ms; }
@keyframes grow { from { transform: scaleY(0); } to { transform: scaleY(1); } }
</style>
