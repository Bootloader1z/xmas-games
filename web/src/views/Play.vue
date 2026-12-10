<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { state, full, kicked, online, send, connect, avatars, reactions } from '../store'
import { GAMES, faceOf } from '../games'
import Timer from '../components/Timer.vue'
import Draw from '../components/Draw.vue'
import Opt from '../components/Opt.vue'
import Confetti from '../components/Confetti.vue'
import FreezeClock from '../components/FreezeClock.vue'
import Paused from '../components/Paused.vue'

const KEY = 'xmas-token'
connect(() => ({ t: 'join', token: localStorage.getItem(KEY) }), (m) => {
  if (m.t === 'joined') {
    localStorage.setItem(KEY, m.token)
    avatars.value = m.avatars ?? []
    reactions.value = m.reactions ?? []
  }
})

const g = computed(() => GAMES[state.value?.game ?? 'headtail'])
const label = (i: number | null) => (i === null ? '' : g.value.quiz ? `${LETTERS[i]}. ${state.value?.question?.a[i] ?? ''}` : g.value.opts[i])
const LETTERS = 'ABCD'

const editing = ref(false)
const draft = ref('')
watch(
  () => state.value?.you?.name,
  (n) => { if (!editing.value && n) draft.value = n },
  { immediate: true },
)
function save() {
  send({ t: 'rename', name: draft.value })
  editing.value = false
}
const pick = (c: number) => send({ t: 'pick', choice: c })
// Tap games: count locally so the number moves with every tap, and send each tap to the server, which scores them.
const taps = ref(0)
watch(() => `${state.value?.game_no}.${state.value?.round}`, () => (taps.value = 0))
function tap() {
  const k = g.value.kind
  if (k === 'tap' || (k === 'light' && state.value?.light === 'go' && !state.value.you?.out)) taps.value++
  send({ t: 'tap' })
}
const choosing = ref(false)
function choose(e: string) {
  send({ t: 'avatar', emoji: e })
  choosing.value = false
}
const out = computed(() => !!state.value?.you?.out)
const kindSummary = computed(() => {
  const y = state.value?.you
  if (!y) return ''
  if (g.value.kind === 'light') return y.out ? 'You tapped on red, so you are out.' : `You tapped ${y.taps} times on green.`
  if (g.value.kind === 'tap') return `You tapped ${y.taps} times.`
  if (y.ms === null) return 'You did not tap.'
  return `You tapped at ${(y.ms / 1000).toFixed(1)} s. The clock hit zero at ${((state.value?.target_ms ?? 0) / 1000).toFixed(1)} s.`
})
</script>

<template>
  <main class="stack wrap">
    <div v-if="kicked" class="card center" role="alert"><h1>You were removed</h1><p>The host removed you from this game. Ask the host if this was a mistake.</p></div>
    <div v-else-if="full" class="card center"><h1>Room is full</h1><p>Please ask the host for help.</p></div>
    <div v-else-if="!state?.you" class="card center"><p>{{ online ? 'Joining…' : 'Connecting to the party…' }}</p></div>
    <template v-else>
      <p v-if="!online" class="card center" role="status">Reconnecting…</p>
      <Paused />

      <section class="card me">
        <span class="av" aria-hidden="true">{{ state.you.emoji }}</span>
        <div v-if="!editing" class="who">
          <strong>{{ state.you.name }}</strong>
          <span class="muted">{{ state.you.score }} points · #{{ state.you.rank }}</span>
        </div>
        <form v-else class="who" @submit.prevent="save">
          <label for="nm">Your name</label>
          <input id="nm" v-model="draft" type="text" maxlength="16" autocomplete="off" />
          <button type="submit">Save</button>
        </form>
        <button v-if="!editing" class="ghost" @click="editing = true">Edit name</button>
      </section>

      <section v-if="state.phase === 'lobby'" class="card center stack">
        <h1>You're in!</h1>
        <p>Watch the big screen. The game starts soon.</p>
        <div v-if="reactions.length" class="react">
          <h2>Habang naghihintay</h2>
          <p class="muted">While you wait: tap an emoji. It floats up on the big screen.</p>
          <div class="pad">
            <button v-for="e in reactions" :key="e" class="rx" :aria-label="`Send ${e} to the TV`" @click="send({ t: 'react', emoji: e })">{{ e }}</button>
          </div>
        </div>
        <button v-if="avatars.length" class="ghost" @click="choosing = !choosing" :aria-expanded="choosing">{{ choosing ? 'Close' : 'Change my picture' }}</button>
        <p v-if="choosing" class="muted">Tap the picture you want.</p>
        <div v-if="choosing" class="avs" role="listbox" aria-label="Pick your picture">
          <button v-for="e in avatars" :key="e" role="option" :aria-selected="e === state.you.emoji" class="av2" @click="choose(e)">{{ e }}</button>
        </div>
      </section>

      <section v-else-if="state.phase === 'spin'" class="card center stack" role="status">
        <p class="muted">Game {{ state.game_no }} of {{ state.games }}</p>
        <h1>🎡 Spinning the wheel…</h1>
        <p>Watch the TV. It is picking the next game.</p>
      </section>

      <section v-else-if="state.phase === 'between'" class="card center stack" role="status">
        <p class="muted">Game {{ state.game_no }} of {{ state.games }}</p>
        <h1>Next: {{ g.title }}</h1>
        <p>{{ g.rule }}</p>
        <div v-if="!g.quiz && !g.kind" class="opts"><Opt v-for="(_, i) in g.opts" :key="i" :game="g.id" :i="i" :size="64" /></div>
      </section>

      <section v-else-if="state.phase === 'pick'" class="stack">
        <div class="card center stack">
          <h1>{{ g.quiz ? state.question?.q : g.title }}</h1>
          <p class="muted rule">{{ g.tip ?? 'Tap one. Faster pick = more points.' }}</p>
          <div class="tm"><Timer /><span class="muted">seconds left · round {{ state.round }} of {{ state.rounds }}</span></div>
        </div>
        <div v-if="!g.kind" class="choices" :class="{ three: g.opts.length === 3 && !g.quiz, list: g.quiz }">
          <button v-for="(o, i) in g.opts" :key="i" class="pickbtn" :disabled="state.you.pick !== null" :aria-pressed="state.you.pick === i" @click="pick(i)">
            <template v-if="g.quiz"><b class="let">{{ o }}</b><span>{{ state.question?.a[i] }}</span></template>
            <template v-else><Opt :game="g.id" :i="i" :size="g.opts.length === 3 ? 64 : 96" /> {{ o }}</template>
          </button>
        </div>
        <div v-if="g.kind" class="stack">
          <FreezeClock v-if="g.kind === 'freeze'" class="fcm" />
          <button class="tapbtn" :class="g.kind === 'light' ? (out ? 'isout' : state.light) : ''" :disabled="(g.kind === 'freeze' && state.you.pick !== null) || out" @click="tap">
            <template v-if="g.kind === 'light'">
              <template v-if="out"><b>OUT</b><span>You tapped on red</span></template>
              <template v-else-if="state.light === 'stop'"><b>■</b><span>STOP! Do not tap</span></template>
              <template v-else><b>{{ Math.max(taps, state.you.taps) }}</b><span>GO! Tap!</span></template>
            </template>
            <template v-else-if="g.kind === 'tap'"><b>{{ Math.max(taps, state.you.taps) }}</b><span>TAP!</span></template>
            <span v-else-if="state.you.pick === null">TAP NOW</span>
            <template v-else><b>✓</b><span>Tapped at {{ ((state.you.ms ?? 0) / 1000).toFixed(1) }} s</span></template>
          </button>
        </div>
        <div v-if="state.you.pick !== null && !g.kind" class="card center stack wait" role="status">
          <strong>Locked in: {{ label(state.you.pick) }}</strong>
          <span class="muted">Waiting for everyone else. {{ state.picked }} of {{ state.count }} are in.</span>
        </div>
      </section>

      <section v-else-if="state.phase === 'toss' && state.result !== null" class="card center stack" role="status">
        <h1>{{ g.phoneDraw }}</h1>
        <Draw :game="g.id" :result="state.result" :size="150" spin />
        <p class="muted">You picked {{ state.you.pick === null ? 'nothing' : label(state.you.pick) }}.</p>
      </section>

      <section v-else-if="state.phase === 'reveal'" class="card center stack" role="status">
        <Confetti v-if="state.you.correct" />
        <Draw v-if="state.result !== null && !g.quiz && !g.kind" :game="g.id" :result="state.result" :size="140" class="mid" />
        <h1 v-if="g.kind">+{{ state.you.gain }} points</h1>
        <h1 v-else-if="state.you.correct">{{ g.win }} +{{ state.you.gain }}</h1>
        <h1 v-else-if="state.you.tie">A tie. +{{ state.you.gain }}</h1>
        <h1 v-else>{{ state.you.pick === null ? 'Too slow' : 'Not this time' }}</h1>
        <p class="muted">{{ state.result === null ? '' : g.kind ? kindSummary : g.quiz ? 'Answer: ' + label(state.result) + '.' : g.landed(g.opts[faceOf(g.id, state.result)]) }}{{ g.quiz && state.question?.r ? ' (' + state.question.r + ').' : '' }} You are #{{ state.you.rank }} with {{ state.you.score }} points.</p>
      </section>

      <section v-else class="card center stack">
        <Confetti v-if="state.you.rank <= 3" />
        <h1>Game over</h1>
        <p>You finished #{{ state.you.rank }} with {{ state.you.score }} points.</p>
      </section>
    </template>
  </main>
</template>

<style scoped>
.wrap { max-width: 520px; margin: 0 auto; padding: 16px; }
h1 { margin: 0; font-size: 28px; }
p { margin: 0; }
.me { display: grid; grid-template-columns: 56px 1fr auto; gap: 12px; align-items: center; }
.me .av { font-size: 40px; }
.who { display: grid; gap: 4px; min-width: 0; }
.who strong { overflow: hidden; text-overflow: ellipsis; }
.who .muted { font-size: 16px; white-space: nowrap; }
.react + .ghost { margin-top: 12px; }
.me form { grid-column: 2 / 4; }
.choices { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
/* Three options: one full-width tile each is easier to hit than three narrow columns. */
.choices.three { grid-template-columns: 1fr; gap: 12px; }
.choices.three .pickbtn { min-height: 18vh; grid-auto-flow: column; justify-content: center; gap: 16px; }
.opts { display: flex; gap: 20px; justify-content: center; }
.rule { font-size: 20px; }
.tm { display: grid; justify-items: center; gap: 4px; }
.tm .muted { font-size: 18px; color: var(--ink); }
.pickbtn { min-height: 34vh; display: grid; place-items: center; align-content: center; gap: 8px; font-size: 32px; padding: 16px; background: var(--card); border: 4px solid var(--gold); box-shadow: 0 6px 0 #b98d1b; }
.pickbtn:active { box-shadow: 0 2px 0 #b98d1b; transform: translateY(4px); }
.pickbtn[aria-pressed='true'] { outline: 6px solid var(--green); outline-offset: -6px; opacity: 1; }
.pickbtn[aria-pressed='true']::after { content: '✓ Locked in'; font-size: 20px; color: var(--green); }
.choices.three .pickbtn[aria-pressed='true']::after { content: '✓'; font-size: 40px; }
.pickbtn[aria-pressed='false']:disabled { opacity: 0.35; box-shadow: none; }
.choices.list { grid-template-columns: 1fr; gap: 10px; }
.choices.list .pickbtn { min-height: 11vh; grid-auto-flow: column; justify-content: start; gap: 14px; font-size: 22px; text-align: left; }
.let { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: var(--gold); color: var(--ink); font-size: 24px; }
.choices.list .pickbtn[aria-pressed='true']::after { content: '✓'; font-size: 32px; margin-left: auto; }
.tapbtn { width: 100%; min-height: 38vh; display: grid; place-items: center; align-content: center; gap: 4px; font-size: 40px; background: var(--gold); border: 4px solid var(--ink); box-shadow: 0 6px 0 #b98d1b; touch-action: manipulation; user-select: none; -webkit-user-select: none; }
.tapbtn:active:not(:disabled) { transform: translateY(4px); box-shadow: 0 2px 0 #b98d1b; }
.tapbtn:disabled { opacity: 1; background: var(--card); border-color: var(--green); box-shadow: none; }
.tapbtn b { font-size: 96px; line-height: 1; }
.tapbtn span { text-wrap: balance; padding: 0 12px; }
.fcm { justify-self: center; }
.tapbtn.go { background: #1e7a4f; color: #fff; border-color: var(--ink); }
.tapbtn.stop { background: #d1343f; color: #fff; border-color: var(--ink); }
.tapbtn.isout { background: var(--card); color: var(--ink); border-color: #d1343f; }
.avs { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
.av2 { font-size: 30px; padding: 6px; min-height: 52px; }
.av2 { position: relative; }
.av2[aria-selected='true'] { outline: 4px solid var(--green); outline-offset: -4px; }
.av2[aria-selected='true']::after { content: '✓'; position: absolute; right: 2px; bottom: 0; font-size: 16px; font-weight: 700; color: var(--green); }
.mid { margin: 0 auto; }
.react h2 { margin: 0; font-size: 22px; }
.react .muted { font-size: 18px; }
.pad { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-top: 12px; }
.rx { font-size: 34px; min-height: 64px; padding: 0; touch-action: manipulation; user-select: none; -webkit-user-select: none; }
.wait { gap: 4px; border: 4px solid var(--green); animation: rise 300ms ease-out both; }
.wait strong { font-size: 26px; }
@keyframes rise { from { transform: translateY(12px); opacity: 0; } to { transform: none; opacity: 1; } }
</style>
