<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { state, badPin, locked, online, send, connect } from '../store'
import Timer from '../components/Timer.vue'
import { CATEGORIES, GAMES } from '../games'

const pin = ref(sessionStorage.getItem('xmas-pin') ?? '')
const authed = ref(false)
connect(() => ({ t: 'host', pin: pin.value }), () => {})
// Any state message means the server accepted the PIN.
watch(state, (s) => { if (s) { authed.value = true; sessionStorage.setItem('xmas-pin', pin.value) } })
function login() {
  badPin.value = false
  locked.value = false
  send({ t: 'host', pin: pin.value })
}
function reset() {
  if (window.confirm('Reset all scores and go back to the lobby?')) send({ t: 'reset' })
}
const label = () => (state.value?.phase === 'lobby' ? 'Start game' : state.value?.phase === 'pick' ? 'End round now' : state.value?.phase === 'toss' ? 'Skip the animation' : state.value?.phase === 'reveal' ? 'Next' : state.value?.phase === 'between' ? 'Start this game' : '')
// The catalog, grouped for the picker. Games the server has but CATEGORIES lacks land in "Other", so none can go missing.
const groups = computed(() => {
  const cat = state.value?.catalog ?? []
  const used = new Set<string>()
  const out = CATEGORIES.map((g) => {
    const games = g.ids.map((id) => cat.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c)
    games.forEach((c) => used.add(c.id))
    return { name: g.name, games }
  })
  const rest = cat.filter((c) => !used.has(c.id))
  if (rest.length) out.push({ name: 'Other', games: rest })
  return out.filter((g) => g.games.length)
})
const onCount = computed(() => (state.value?.catalog ?? []).filter((c) => c.on).length)
const gamesLayout = computed(() => state.value?.phase === 'lobby' && !!state.value?.catalog)
const canSkip = () => ['pick', 'toss', 'reveal'].includes(state.value?.phase ?? '')
</script>

<template>
  <main class="stack wrap" :class="{ host: authed && state }">
    <form v-if="!authed" class="card stack" @submit.prevent="login">
      <h1>Host</h1>
      <label for="pin">PIN (shown in the server terminal)</label>
      <input id="pin" v-model="pin" type="tel" inputmode="numeric" maxlength="6" autocomplete="off" />
      <p v-if="locked" role="alert">Too many wrong PINs. Wait 30 seconds, then try again.</p>
      <p v-else-if="badPin" role="alert">Wrong PIN. Try again.</p>
      <button type="submit">Open controls</button>
    </form>

    <template v-else-if="state">
      <p v-if="!online" class="card center" role="status">Reconnecting…</p>
      <!-- Portrait: one column, in the order status, settings, games, mode. Landscape: controls left, games right. -->
      <div class="cols" :class="{ wide: gamesLayout }">
        <div class="left">
          <section class="card stack status">
            <h1>{{ state.count }} players · {{ state.phase }}</h1>
            <p v-if="state.game && state.phase !== 'lobby' && state.phase !== 'final'">Game {{ state.game_no }} of {{ state.games }}: {{ GAMES[state.game]?.title ?? state.game }}<template v-if="state.phase !== 'between'"> · round {{ state.round }} of {{ state.rounds }}</template> <Timer /></p>
            <button v-if="['pick', 'toss', 'reveal', 'between'].includes(state.phase)" :aria-pressed="state.paused" @click="send({ t: 'pause' })">{{ state.paused ? 'Resume' : 'Pause' }}</button>
            <button v-if="canSkip()" @click="send({ t: 'skip' })">Skip game</button>
            <button v-if="label()" @click="send({ t: 'next' })" :disabled="state.phase === 'lobby' && state.count === 0">{{ label() }}</button>
          </section>
          <section v-if="state.phase === 'lobby'" class="card stack settings">
            <h2>Session settings</h2>
            <button @click="send({ t: 'lang', lang: state.lang === 'en' ? 'tl' : 'en' })">Questions in: {{ state.lang === 'tl' ? 'Tagalog' : 'English' }}<span class="hint"> (tap to switch)</span></button>
            <button :aria-pressed="state.shuffle" @click="send({ t: 'shuffle', on: !state.shuffle })">Game order: {{ state.shuffle ? 'Shuffled' : 'Fixed' }}<span class="hint"> {{ state.shuffle ? '' : '(list order)' }}</span></button>
          </section>
          <section class="card stack mode">
            <button @click="send({ t: 'mode', auto: !state.auto })" :aria-pressed="state.auto">
              Mode: {{ state.auto ? 'AUTO' : 'MANUAL' }}<span class="hint"> {{ state.auto ? '(rolls on its own)' : '(you press Next)' }}</span>
            </button>
            <button v-if="state.phase === 'lobby'" @click="send({ t: 'slide', n: state.slide === 0 ? 1 : 0 })">
              TV shows: {{ state.slide === 0 ? 'Wi-Fi QR' : 'Game QR' }}<span class="hint"> (tap to switch)</span>
            </button>
            <button @click="reset">Reset game</button>
          </section>
        </div>
        <div class="right">
          <section v-if="state.phase === 'lobby' && state.catalog" class="card games">
            <h2>Games in this session <span class="muted">{{ onCount }} of {{ state.catalog.length }} on</span></h2>
            <!-- Only this panel scrolls, and only when the screen is too small for all of it. -->
            <div class="scroll" tabindex="0" role="group" aria-label="Games, grouped by category">
              <div v-for="g in groups" :key="g.name" class="cat">
                <h3>{{ g.name }} <span class="muted">{{ g.games.filter((c) => c.on).length }}/{{ g.games.length }}</span></h3>
                <div class="grid">
                  <button v-for="c in g.games" :key="c.id" class="tile" :aria-pressed="c.on" :aria-label="`${c.on ? '✓ On' : '✗ Off'}: ${GAMES[c.id]?.title ?? c.id}`" @click="send({ t: 'toggle', game: c.id })">
                    <b class="st" aria-hidden="true"><span>{{ c.on ? '✓' : '✗' }}</span><span class="w">{{ ' ' + (c.on ? 'On' : 'Off') }}</span></b>
                    <span class="nm" aria-hidden="true">{{ GAMES[c.id]?.title ?? c.id }}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </template>
  </main>
</template>

<style scoped>
.wrap { max-width: 520px; margin: 0 auto; padding: 16px; }
h1 { margin: 0; font-size: 26px; }
h2 { margin: 0; display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
h2 .muted, h3 .muted { font-size: 15px; font-weight: 400; white-space: nowrap; }
/* No top padding on the scroller: the sticky heading must sit flush with its edge, or tiles show through the gap above it. */
h3 { margin: 0 0 4px; font-size: 17px; display: flex; justify-content: space-between; position: sticky; top: 0; background: #fffdf6; padding: 10px 0 6px; z-index: 1; }
p { margin: 0; }
.cols, .left, .right { display: contents; }
.mode { order: 5; }
.games { display: grid; gap: 12px; }
/* The list gets a fixed share of the screen and scrolls inside it; the page itself stays short. */
.scroll { max-height: clamp(220px, 46dvh, 460px); overflow-y: auto; overscroll-behavior: contain; padding: 0 10px 12px; display: grid; gap: 4px; align-content: start;
  border: 2px solid #c9bfa5; border-radius: 14px; background: #fffdf6; }
/* Edge shadows appear only on a side that has more list beyond it, so the box reads as scrollable. */
.scroll { background:
  linear-gradient(#fffdf6 30%, transparent) top / 100% 24px no-repeat local,
  linear-gradient(transparent, #fffdf6 70%) bottom / 100% 24px no-repeat local,
  radial-gradient(farthest-side at 50% 0, rgb(0 0 0 / 0.22), transparent) top / 100% 10px no-repeat scroll,
  radial-gradient(farthest-side at 50% 100%, rgb(0 0 0 / 0.22), transparent) bottom / 100% 10px no-repeat scroll,
  #fffdf6; }
.grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.tile { display: grid; gap: 2px; align-content: center; justify-items: start; text-align: left; padding: 10px 14px; min-height: 64px; line-height: 1.2; border: 3px solid transparent; }
.tile .st { font-size: 14px; letter-spacing: 0.02em; }
.tile .nm { font-size: 17px; }
.tile[aria-pressed='false'] { background: #e8e1cf; color: var(--ink-soft); border-color: #c9bfa5; }
.tile[aria-pressed='false'] .nm { text-decoration: line-through; text-decoration-thickness: 1px; }

/* Landscape: the page is exactly one screen tall. Controls on the left, games on the right. */
@media (orientation: landscape) and (min-width: 640px) {
  .wrap.host { max-width: none; height: calc(100dvh - var(--footer-h, 58px)); padding: 4px 12px; display: flex; flex-direction: column; gap: 8px; }
  .cols { display: grid; flex: 1; min-height: 0; grid-template-columns: minmax(0, 520px); justify-content: center; gap: 10px; }
  .cols.wide { grid-template-columns: 232px minmax(0, 1fr); justify-content: stretch; }
  .left, .right { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
  .left { overflow-y: auto; }
  .mode { order: 0; }
  .card { padding: 10px; border-radius: 16px; }
  .stack { gap: 8px; }
  h1 { font-size: 21px; }
  .host button:not(.tile) { min-height: 44px; padding: 0 10px; font-size: 14px; line-height: 1.15; }
  .settings, .mode { grid-template-columns: 1fr 1fr; }
  .settings h2 { display: none; } /* the buttons say what they are */
  .hint { display: none; }
  .mode > :last-child:nth-child(odd) { grid-column: 1 / -1; }
  .games { flex: 1; min-height: 0; grid-template-rows: auto 1fr; gap: 6px; }
  .games h2 { font-size: 16px; }
  .scroll { max-height: none; min-height: 0; padding: 0 8px 4px; gap: 0; }
  .cat { display: grid; grid-template-columns: 62px 1fr; align-items: center; gap: 6px; padding: 2px 0; border-top: 1px solid #e3dcc6; }
  .cat:first-child { border-top: 0; }
  h3 { position: static; display: grid; gap: 0; margin: 0; padding: 0; font-size: 13px; line-height: 1.15; background: none; }
  h3 .muted { font-size: 12px; }
  .grid { grid-template-columns: repeat(4, 1fr); gap: 4px; }
  .tile { display: flex; align-items: center; gap: 4px; min-height: 40px; padding: 2px 6px; border-width: 2px; border-radius: 12px; }
  .tile .st { font-size: 14px; flex: none; }
  .tile .w { display: none; } /* the glyph and the strikethrough carry on/off here */
  .tile .nm { font-size: 12px; line-height: 1.05; overflow-wrap: anywhere; }
  /* Two-line names and a line through them are hard to read: Off is carried by the cross, the muted fill and the border. */
  .tile[aria-pressed='false'] .nm { text-decoration: none; }
  .tile[aria-pressed='false'] { color: #2f3d37; }
  /* A scrollbar that stays visible (touch browsers hide the default one), so a list that continues is obvious. */
  .scroll { scrollbar-width: thin; scrollbar-color: #8a7f5f #efe8d4; }
  .scroll::-webkit-scrollbar { width: 10px; }
  .scroll::-webkit-scrollbar-track { background: #efe8d4; border-radius: 6px; }
  .scroll::-webkit-scrollbar-thumb { background: #8a7f5f; border-radius: 6px; border: 2px solid #efe8d4; }
}
/* A narrow landscape screen: the label goes above its tiles, three to a row, and the list scrolls. */
@media (orientation: landscape) and (min-width: 640px) and (max-width: 759px) {
  .cat { grid-template-columns: 1fr; gap: 2px; }
  h3 { display: flex; justify-content: space-between; }
  .grid { grid-template-columns: repeat(3, 1fr); }
}
</style>
