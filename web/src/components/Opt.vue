<script setup lang="ts">
// One pick option as an icon. Every option has a distinct shape, so color is never the only cue.
import Coin from './Coin.vue'
import { COLORS, GAMES, ROULETTE_COLORS } from '../games'
const props = defineProps<{ game: string; i: number; size?: number }>()
const palette = props.game === 'roulette' ? ROULETTE_COLORS : COLORS
</script>

<template>
  <Coin v-if="game === 'headtail'" :side="i as 0 | 1" :size="size" />
  <svg v-else :width="size ?? 96" :height="size ?? 96" viewBox="0 0 100 100" role="img" :aria-label="GAMES[game]?.opts[i]" :stroke="game === 'roulette' ? '#fff9ec' : '#14231e'" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
    <template v-if="game === 'rps'">
      <template v-if="i === 0">
        <path d="M14 64 C12 44 28 26 46 22 C64 18 86 30 88 52 C90 70 74 84 52 84 C32 84 16 80 14 64 Z" fill="#b9c2bd" />
        <ellipse cx="38" cy="42" rx="9" ry="5" transform="rotate(-30 38 42)" fill="#e6ece8" stroke="none" />
        <circle cx="64" cy="62" r="3" fill="#14231e" stroke="none" />
        <circle cx="46" cy="70" r="2.5" fill="#14231e" stroke="none" />
        <circle cx="72" cy="46" r="2" fill="#14231e" stroke="none" />
      </template>
      <template v-else-if="i === 1">
        <path d="M24 14 H60 L78 32 V88 H24 Z" fill="#fff9ec" />
        <path d="M60 14 V32 H78" fill="none" />
        <path d="M36 52 H66 M36 66 H66" fill="none" stroke-width="4" />
      </template>
      <template v-else>
        <polygon points="27,12 35,7 71,61 63,66" fill="#e8eef0" />
        <polygon points="73,12 65,7 29,61 37,66" fill="#e8eef0" />
        <circle cx="50" cy="40" r="4" fill="#14231e" stroke="none" />
        <circle cx="32" cy="77" r="11" fill="none" stroke="#d1343f" stroke-width="8" />
        <circle cx="68" cy="77" r="11" fill="none" stroke="#d1343f" stroke-width="8" />
      </template>
    </template>
    <template v-else>
      <circle v-if="i === 0" cx="50" cy="50" r="38" :fill="palette[0]" />
      <rect v-else-if="i === 1" x="14" y="14" width="72" height="72" rx="8" :fill="palette[1]" />
      <polygon v-else points="50,12 90,84 10,84" :fill="palette[2]" />
    </template>
  </svg>
</template>
