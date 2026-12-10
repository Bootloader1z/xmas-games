<script setup lang="ts">
import type { Row } from '../store'
import ScoreNum from './ScoreNum.vue'
defineProps<{ rows: Row[]; big?: boolean; start?: number }>()
</script>

<template>
  <ol class="board" :class="{ big }">
    <li v-for="(r, i) in rows" :key="r.name">
      <span class="rank">{{ i + (start ?? 1) }}</span>
      <span class="av" aria-hidden="true">{{ r.emoji }}</span>
      <span class="nm">{{ r.name }}</span>
      <span v-if="r.gain" class="gain">+{{ r.gain }}</span>
      <span class="sc"><ScoreNum :value="r.score ?? 0" :from="(r.score ?? 0) - (r.gain ?? 0)" /></span>
    </li>
  </ol>
</template>

<style scoped>
.board { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
li { display: grid; grid-template-columns: 40px 44px 1fr auto auto; gap: 12px; align-items: center; background: var(--card); color: var(--ink); border-radius: 16px; padding: 8px 16px; }
.rank { font-weight: 700; }
.av { font-size: 28px; }
.nm { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gain { color: var(--green); font-weight: 700; }
.sc { font-weight: 700; min-width: 3.5ch; text-align: right; }
.big { gap: 6px; }
.big li { font-size: 30px; padding: 4px 24px; grid-template-columns: 56px 60px 1fr auto auto; }
.big .av { font-size: 38px; }
</style>
