<script setup lang="ts">
// Head and Tail are told apart by the letter and the shape, not by color alone.
defineProps<{ side: 0 | 1; size?: number }>()
</script>

<template>
  <svg :width="size ?? 96" :height="size ?? 96" viewBox="0 0 100 100" role="img" :aria-label="side === 0 ? 'Head' : 'Tail'">
    <circle cx="50" cy="50" r="46" :fill="side === 0 ? '#f6c343' : '#8fc1e8'" stroke="#14231e" stroke-width="5" />
    <text x="50" y="66" text-anchor="middle" font-size="48" font-weight="700" fill="#14231e">{{ side === 0 ? 'H' : 'T' }}</text>
  </svg>
</template>
