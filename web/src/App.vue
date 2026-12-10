<script setup lang="ts">
import Tv from './views/Tv.vue'
import Host from './views/Host.vue'
import Play from './views/Play.vue'
import Footer from './components/Footer.vue'

const path = location.pathname.replace(/\/$/, '')
const view = path === '/tv' ? Tv : path === '/host' ? Host : Play
</script>

<template>
  <component :is="view" />
  <Footer />
</template>
