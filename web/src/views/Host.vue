<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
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
// Same join address and QR the TV shows. The server re-reads its LAN IP on each request, so poll like the TV does.
const JOIN_QR = '/api/qr/join.svg'
const info = ref({ url: '' })
const loadInfo = () => fetch('/api/info').then((r) => r.json()).then((i) => (info.value = i)).catch(() => {})
let poll = 0
onMounted(() => { loadInfo(); poll = window.setInterval(loadInfo, 5000) })
onUnmounted(() => clearInterval(poll))
function kick(id: number, name: string) {
  if (window.confirm(`Remove ${name} from the game? They cannot rejoin until you reset.`)) send({ t: 'kick', id })
}
function endGame() {
  if (window.confirm('End the game now and show the winners?')) send({ t: 'end' })
}
// One button, three states: Shuffled + wheel (the default) -> Fixed -> Shuffled -> back. The wheel only runs on a shuffled order.
const orderLabel = computed(() => (!state.value?.shuffle ? 'Fixed' : state.value.wheel_on ? 'Shuffled + wheel' : 'Shuffled'))
function cycleOrder() {
  const s = state.value
  if (!s) return
  if (s.shuffle && s.wheel_on) send({ t: 'shuffle', on: false })
  else if (!s.shuffle) { send({ t: 'shuffle', on: true }); send({ t: 'wheel', on: false }) }
  else send({ t: 'wheel', on: true })
}
const people = ref<HTMLDialogElement | null>(null)
const live = computed(() => ['spin', 'pick', 'toss', 'reveal', 'between'].includes(state.value?.phase ?? ''))
function reset() {
  if (window.confirm('Reset all scores and go back to the lobby?')) send({ t: 'reset' })
}
const label = () => (state.value?.phase === 'lobby' ? 'Start game' : state.value?.phase === 'pick' ? 'End round now' : state.value?.phase === 'spin' ? 'Skip the wheel' : state.value?.phase === 'toss' ? 'Skip the animation' : state.value?.phase === 'reveal' ? 'Next' : state.value?.phase === 'between' ? 'Start this game' : '')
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
            <p v-if="state.game && state.phase !== 'lobby' && state.phase !== 'final'">Game {{ state.game_no }} of {{ state.games }}: {{ GAMES[state.game]?.title ?? state.game }}<template v-if="state.phase !== 'between' && state.phase !== 'spin'"> · round {{ state.round }} of {{ state.rounds }}</template> <Timer /></p>
            <button v-if="['spin', 'pick', 'toss', 'reveal', 'between'].includes(state.phase)" :aria-pressed="state.paused" @click="send({ t: 'pause' })">{{ state.paused ? 'Resume' : 'Pause' }}</button>
            <button v-if="canSkip()" @click="send({ t: 'skip' })">Skip game</button>
            <button v-if="live" class="danger" @click="endGame">End game</button>
            <button v-if="label()" class="primary" @click="send({ t: 'next' })" :disabled="state.phase === 'lobby' && state.count === 0">{{ label() }}</button>
          </section>
          <section v-if="state.phase === 'lobby'" class="card stack settings">
            <h2>Session settings</h2>
            <button @click="send({ t: 'lang', lang: state.lang === 'en' ? 'tl' : 'en' })">Questions in: {{ state.lang === 'tl' ? 'Tagalog' : 'English' }}<span class="hint"> (tap to switch)</span></button>
            <button :aria-pressed="state.shuffle" @click="cycleOrder">Game order: {{ orderLabel }}<span class="hint"> (tap to switch)</span></button>
          </section>
          <section class="card stack mode">
            <button @click="send({ t: 'mode', auto: !state.auto })" :aria-pressed="state.auto">
              Mode: {{ state.auto ? 'AUTO' : 'MANUAL' }}<span class="hint"> {{ state.auto ? '(rolls on its own)' : '(you press Next)' }}</span>
            </button>
            <button v-if="state.phase === 'lobby'" @click="send({ t: 'slide', n: state.slide === 0 ? 1 : 0 })">
              TV shows: {{ state.slide === 0 ? 'Wi-Fi QR' : 'Game QR' }}<span class="hint"> (tap to switch)</span>
            </button>
            <button @click="people?.showModal()" aria-haspopup="dialog">Players {{ state.roster?.length ?? 0 }}/{{ state.max }}<span class="hint"> (join code, remove)</span></button>
            <button class="danger" @click="reset">Reset game</button>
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
                  <button v-for="c in g.games" :key="c.id" class="tile" :aria-pressed="c.on" @click="send({ t: 'toggle', game: c.id })">
                    <!-- No aria-label: the name is the visible text (WCAG 2.5.3), and aria-pressed says on or off. -->
                    <b class="st"><span>{{ c.on ? '✓' : '✗' }}</span><span class="w">{{ ' ' + (c.on ? 'On' : 'Off') }}</span></b>
                    <span class="nm">{{ GAMES[c.id]?.title ?? c.id }}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </template>
    <!-- Native modal: focus is trapped, Escape closes it, the page behind stays put. -->
    <dialog ref="people" class="people" aria-labelledby="people-h">
      <h2 id="people-h">Players</h2>
      <div class="stack join">
        <img v-if="info.url" :src="`${JOIN_QR}?u=${encodeURIComponent(info.url)}`" alt="QR code to join the game" />
        <p>Open <b>{{ info.url }}</b></p>
      </div>
      <p v-if="!state?.roster?.length" class="muted">Nobody yet. Players scan the code on the TV.</p>
      <ul v-else class="plist" aria-label="Connected players">
        <li v-for="p in state.roster" :key="p.id" :class="{ away: !p.online }">
          <span class="av" aria-hidden="true">{{ p.emoji }}</span>
          <span class="nm">{{ p.name }}<span v-if="!p.online" class="muted"> (offline)</span></span>
          <span class="sc">{{ p.score }}</span>
          <button class="kick" :aria-label="`Remove ${p.name}`" @click="kick(p.id, p.name)">Remove</button>
        </li>
      </ul>
      <button @click="people?.close()">Close</button>
    </dialog>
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
.join img { width: 160px; max-width: 100%; justify-self: center; background: #fff; border-radius: 12px; }
dialog.people { width: min(92vw, 460px); max-height: 90dvh; overflow-y: auto; border: 0; border-radius: 20px; padding: 20px; background: var(--card); color: var(--ink); display: none; }
dialog.people[open] { display: grid; gap: 12px; }
dialog.people::backdrop { background: rgb(0 0 0 / 0.6); }
dialog.people h2 { margin: 0; }
.join p { text-align: center; overflow-wrap: anywhere; }
.plist { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; max-height: 40dvh; overflow-y: auto; }
.plist li { display: grid; grid-template-columns: 36px 1fr auto auto; gap: 8px; align-items: center; padding: 4px 0; border-top: 1px solid #e3dcc6; }
.plist li:first-child { border-top: 0; }
.plist .nm { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.plist .away .nm { font-weight: 400; }
.plist .sc { font-variant-numeric: tabular-nums; }
.kick { min-height: 44px; padding: 0 12px; font-size: 14px; background: #f3d9d9; color: #7a1018; border: 2px solid #b3202a; }
.danger { background: #f3d9d9; color: #7a1018; border: 3px solid #b3202a; }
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
