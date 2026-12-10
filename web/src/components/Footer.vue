<script setup lang="ts">
const start = 2026
const now = new Date().getFullYear()
const years = now > start ? `${start}-${now}` : `${start}`
</script>

<template>
  <footer class="credit">Created by Matthew Laxamana @{{ years }}</footer>
</template>
