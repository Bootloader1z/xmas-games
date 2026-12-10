<script setup lang="ts">
import { state } from '../store'
// Copyright notices for verse text. The packs are built from NKJV (English) and Magandang Balita Biblia (Tagalog).
// DESIGN.md has the NKJV wording to show. Check the MBB wording on the Philippine Bible Society page before the event.
const NOTICE = {
  en: 'Scripture taken from the New King James Version\u00AE. Copyright \u00A9 1982 by Thomas Nelson. Used by permission. All rights reserved.',
  tl: 'Magandang Balita Biblia \u00A9 Philippine Bible Society. Used by permission.',
}
</script>

<template>
  <p v-if="state && ['verses', 'bible'].includes(state.game ?? '') && state.phase !== 'lobby'" class="scr">{{ NOTICE[state.lang] }}</p>
</template>

<style scoped>
.scr { margin: 8px auto 0; max-width: 1500px; text-align: center; font-size: 20px; opacity: 0.85; }
</style>
