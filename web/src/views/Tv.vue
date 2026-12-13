<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { state, title, connect, online } from '../store'
import Timer from '../components/Timer.vue'
import Draw from '../components/Draw.vue'
import Opt from '../components/Opt.vue'
import Podium from '../components/Podium.vue'
import Confetti from '../components/Confetti.vue'
import FreezeClock from '../components/FreezeClock.vue'
import Board from '../components/Board.vue'
import Paused from '../components/Paused.vue'
import Snow from '../components/Snow.vue'
import Scripture from '../components/Scripture.vue'
import WheelSpin from '../components/WheelSpin.vue'
import { soundOn, unlock } from '../sound'
import { GAMES, faceOf } from '../games'

// Served by the Rust server at runtime, so bound as variables to keep Vite from resolving them.
const WIFI_QR = '/api/qr/wifi.svg'
const JOIN_QR = '/api/qr/join.svg'
// Emoji thrown by waiting players float up the lobby screen. Capped, and each one removes itself, so a long wait never piles up elements.
const floaters = ref<{ id: number; emoji: string; name: string; x: number }[]>([])
let fid = 0
connect(() => ({ t: 'tv' }), (m) => {
  if (m.t !== 'react' || typeof m.emoji !== 'string') return
  const f = { id: fid++, emoji: m.emoji, name: String(m.name ?? ''), x: 6 + Math.random() * 88 }
  floaters.value = [...floaters.value.slice(-29), f]
  setTimeout(() => (floaters.value = floaters.value.filter((x) => x.id !== f.id)), 3200)
})
const info = ref({ ssid: '', pass: '', url: '' })
// The server looks up its LAN IP on every request, so poll: if the laptop changes network the join address and QR follow without a restart.
const loadInfo = () => fetch('/api/info').then((r) => r.json()).then((i) => (info.value = i)).catch(() => {})
let poll = 0
onMounted(() => { loadInfo(); poll = window.setInterval(loadInfo, 5000) })
onUnmounted(() => clearInterval(poll))
const g = computed(() => GAMES[state.value?.game ?? 'headtail'])
const LETTERS = 'ABCD'

// The TV cannot scroll. The page is laid out for 1920x1080, so a bigger viewport (4K, or a TV at 100% browser zoom) scales it up
// to match, and long questions that would push the credit footer off the screen shrink it again just enough to fit.
// shortcut: the base scale is clamped to 0.4..4 and the shrink-to-fit stops at 60% of it; upgrade by shortening the text if a question needs more.
function fit() {
  const app = document.getElementById('app')!
  // zoom scales vh/vw too, so --vh/--vw are 1% of the real viewport in the zoomed page's own pixels.
  const set = (z: number) => {
    app.style.zoom = String(z)
    app.style.setProperty('--vh', `${innerHeight / 100 / z}px`)
    app.style.setProperty('--vw', `${innerWidth / 100 / z}px`)
    // :root resolved these with the unzoomed units, so they are set here again.
    app.style.setProperty('--safe-x', `${(innerWidth * 0.06) / z}px`)
    app.style.setProperty('--safe-y', `${(innerHeight * 0.05) / z}px`)
  }
  const base = Math.min(4, Math.max(0.4, Math.min(innerWidth / 1920, innerHeight / 1080)))
  set(base)
  for (let z = base; document.documentElement.scrollHeight > innerHeight && z > base * 0.6; ) set((z -= 0.02 * base))
}
// The QR image has no height until it loads, so fit again when any image finishes (load does not bubble: capture it).
// Browsers keep a page silent until someone clicks or presses a key on it. One click on the TV page turns the wheel sound on for good.
const armSound = () => unlock()
onMounted(() => { addEventListener('resize', fit); addEventListener('load', fit, true); addEventListener('pointerdown', armSound); addEventListener('keydown', armSound) })
onUnmounted(() => { removeEventListener('pointerdown', armSound); removeEventListener('keydown', armSound) })
// A QR that swaps in on a slide change has no height yet (and no load event if cached), so fit once more shortly after.
watch(state, () => { fit(); setTimeout(fit, 250) }, { flush: 'post' })
</script>

<template>
  <main class="tv">
    <Paused big />
    <Snow v-if="!state || state.phase === 'lobby' || state.phase === 'final'" />
    <div v-if="!online" class="offline" role="status">Reconnecting to the game…</div>
    <header>
      <h1>{{ title }}</h1>
      <span v-if="state" class="count">{{ state.count }} / {{ state.max }} players</span>
    </header>

    <section v-if="!state || state.phase === 'lobby'" class="lobby">
      <div class="card qr" v-if="!state || state.slide === 0">
        <h2>1. Join the Wi-Fi</h2>
        <img :src="WIFI_QR" alt="Wi-Fi QR code" />
        <p><b>{{ info.ssid }}</b><span v-if="info.pass"> · password <b>{{ info.pass }}</b></span></p>
      </div>
      <div class="card qr" v-else>
        <h2>2. Scan to play</h2>
        <img :src="`${JOIN_QR}?u=${encodeURIComponent(info.url)}`" alt="Game QR code" />
        <p>or open <b>{{ info.url }}</b></p>
      </div>
      <div class="floaters" aria-hidden="true">
        <span v-for="f in floaters" :key="f.id" class="fl" :style="{ left: f.x + '%' }"><b>{{ f.emoji }}</b><small>{{ f.name }}</small></span>
      </div>
      <div class="side">
        <ol class="steps"><li :class="{ now: state?.slide !== 1 }">Join the Wi-Fi</li><li :class="{ now: state?.slide === 1 }">Scan the game code</li><li>Tap an emoji while you wait</li></ol>
        <div class="players" aria-label="Players who joined">
          <span v-for="p in (state?.players ?? []).slice(0, 18)" :key="p.name" class="chip"><i aria-hidden="true">{{ p.emoji }}</i>{{ p.name }}</span>
          <span v-if="(state?.players?.length ?? 0) > 18" class="chip more">+{{ (state?.players?.length ?? 0) - 18 }} more</span>
        </div>
      </div>
    </section>

    <section v-else-if="state.phase === 'spin' && state.wheel" class="center">
      <p class="muted">Game {{ state.game_no }} of {{ state.games }}</p>
      <WheelSpin :key="state.game_no" :ids="state.wheel" :landing="state.game ?? ''" />
      <p v-if="!soundOn" class="nosound" role="status">🔇 Click this screen once to turn the sound on.</p>
    </section>

    <section v-else-if="state.phase === 'between'" class="center between">
      <p class="muted">Game {{ state.game_no }} of {{ state.games }}</p>
      <p class="q pop">{{ g.title }}</p>
      <p class="rulebig">{{ g.rule }}</p>
      <div v-if="!g.quiz && !g.kind" class="coins"><figure v-for="(o, i) in g.opts" :key="i"><Opt :game="g.id" :i="i" :size="150" /><figcaption>{{ o }}</figcaption></figure></div>
      <Timer v-if="state.left_ms !== null" big />
    </section>

    <section v-else-if="state.phase === 'pick'" class="center">
      <h2 class="where"><span v-if="g.quiz" class="cat">{{ g.title }}</span><span class="gm">Game {{ state.game_no }} of {{ state.games }}</span><span class="rd">Round {{ state.round }} of {{ state.rounds }}</span></h2>
      <p class="q" :class="{ qq: g.quiz || g.kind }">{{ g.quiz ? state.question?.q : g.title }}</p>
      <div v-if="g.quiz" class="answers">
        <div v-for="(a, i) in state.question?.a ?? []" :key="i" class="ans"><b>{{ LETTERS[i] }}</b><span>{{ a }}</span></div>
      </div>
      <ol v-else-if="g.kind === 'tap'" class="race" aria-label="Fastest tappers">
        <li v-for="(r, i) in state.race ?? []" :key="r.name"><span>{{ i + 1 }}</span><i aria-hidden="true">{{ r.emoji }}</i><b>{{ r.name }}</b><em>{{ r.taps }}</em></li>
      </ol>
      <div v-else-if="g.kind === 'light'" class="lights">
        <div class="lamp" :class="state.light ?? 'go'" role="img" :aria-label="state.light === 'stop' ? 'Red light: stop' : 'Green light: go'">
          <svg viewBox="0 0 100 100" aria-hidden="true"><polygon v-if="state.light !== 'stop'" points="30,20 80,50 30,80" /><rect v-else x="26" y="26" width="48" height="48" rx="6" /></svg>
          <b>{{ state.light === 'stop' ? 'STOP' : 'GO' }}</b>
        </div>
        <div>
          <p class="outs"><b>{{ state.out }}</b> out</p>
          <ol class="race small" aria-label="Fastest tappers">
            <li v-for="(r, i) in (state.race ?? []).slice(0, 3)" :key="r.name"><span>{{ i + 1 }}</span><i aria-hidden="true">{{ r.emoji }}</i><b>{{ r.name }}</b><em>{{ r.taps }}</em></li>
          </ol>
        </div>
      </div>
      <FreezeClock v-else-if="g.kind === 'freeze'" big class="fz" />
      <div v-else class="coins">
        <figure v-for="(o, i) in g.opts" :key="i"><Opt :game="g.id" :i="i" :size="g.opts.length === 3 ? 170 : 220" /><figcaption>{{ o }}</figcaption></figure>
      </div>
      <Timer v-if="g.kind !== 'freeze'" big />
      <div class="meter" role="progressbar" aria-label="Players locked in" aria-valuemin="0" :aria-valuemax="state.count" :aria-valuenow="state.picked">
        <div class="fill" :style="{ width: (state.count ? (100 * (state.picked ?? 0)) / state.count : 0) + '%' }"></div>
      </div>
      <p class="locked"><b>{{ state.picked }}</b> of {{ state.count }} locked in</p>
      <p v-if="state.count > 0 && state.picked === state.count" class="muted">Everyone is in. {{ g.hint }} when the clock hits zero.</p>
    </section>

    <section v-else-if="state.phase === 'toss' && state.result !== null" class="center toss">
      <p class="q">{{ g.tvDraw }}</p>
      <Draw :game="g.id" :result="state.result" :size="240" spin />
      <p class="muted">Round {{ state.round }} of {{ state.rounds }}</p>
    </section>

    <section v-else-if="state.phase === 'reveal'" class="reveal">
      <Confetti />
      <div class="center">
        <template v-if="g.quiz">
          <p class="muted">{{ state.question?.q }}</p>
          <p class="q pop qq">{{ g.reveal('') }} {{ state.result === null ? '' : LETTERS[state.result] + '. ' + state.question?.a[state.result] }}</p>
          <p v-if="state.question?.r" class="muted">{{ state.question.r }}</p>
        </template>
        <p v-else class="q pop">{{ state.result === null ? '' : g.kind ? g.reveal('') : g.reveal(g.opts[faceOf(g.id, state.result)]) }}</p>
        <p v-if="g.kind === 'freeze'" class="muted">The clock hit zero at {{ ((state.target_ms ?? 0) / 1000).toFixed(1) }} seconds.</p>
        <Draw v-if="state.result !== null && !g.quiz && !g.kind" :game="g.id" :result="state.result" :size="220" />
        <div class="tally">
          <span v-for="(o, i) in g.opts" :key="i" :class="{ win: state.result !== null && g.winner(state.result) === i }"><b>{{ state.tally?.[i] }}</b> picked {{ o.charAt(0) + o.slice(1).toLowerCase() }}</span>
        </div>
      </div>
      <Board :rows="state.top ?? []" big />
    </section>

    <section v-else class="final">
      <Confetti />
      <h2 class="center">And the winners are…</h2>
      <Podium :rows="state.top ?? []" />
      <Board v-if="(state.top?.length ?? 0) > 3" :rows="(state.top ?? []).slice(3, 7)" :start="4" big />
    </section>
    <Scripture />
  </main>
</template>

<style scoped>
.tv { padding: var(--safe-y) var(--safe-x) 0; min-height: calc(100 * var(--vh) - 60px - var(--safe-y)); /* the credit footer: its ~59px plus the bottom padding of --safe-y */ }
.offline { position: fixed; left: 50%; bottom: calc(var(--safe-y) + 60px); transform: translateX(-50%); z-index: 6; padding: 16px 40px; border-radius: 999px; background: var(--red); color: #fff; font-size: var(--fs-tv); font-weight: 700; box-shadow: var(--shadow-card); }
.count { font-size: 36px; font-weight: 700; padding: 6px 28px; border-radius: 999px; background: var(--bg-2); border: 3px solid var(--gold); }
.where { display: flex; gap: 20px; justify-content: center; align-items: baseline; flex-wrap: wrap; font-size: 40px; }
.where .gm { font-size: 52px; color: var(--gold); }
.where .cat, .where .rd { font-weight: 400; }
.steps { margin: 0; padding: 0; list-style: none; counter-reset: s; display: grid; gap: 14px; font-size: 40px; font-weight: 700; }
.steps li:not(.now) { opacity: 0.7; }
.steps li { counter-increment: s; display: flex; align-items: center; gap: 18px; }
.steps li::before { content: counter(s); flex: none; display: grid; place-items: center; width: 64px; height: 64px; border-radius: 50%; background: var(--gold); color: var(--ink); }
.side { display: grid; gap: 36px; align-content: center; }
header { display: flex; justify-content: space-between; align-items: baseline; font-size: 32px; }
h1 { margin: 0; font-size: 56px; }
h2 { font-size: 44px; margin: 8px 0; }
.center { text-align: center; }
.q { font-size: 96px; font-weight: 700; margin: 0; }
.muted { font-size: 36px; }
.coins { display: flex; gap: 48px; justify-content: center; margin: 8px 0 28px; }
/* Equal columns, so a long label like SCISSORS does not push its neighbours off-center. */
figure { margin: 0; width: 340px; font-size: 44px; font-weight: 700; }
figcaption { margin-top: 4px; }
.qq { font-size: 64px; line-height: 1.15; max-width: 1500px; margin: 0 auto 28px; text-wrap: balance; }
.answers { display: grid; grid-template-columns: 1fr 1fr; gap: 20px 28px; max-width: 1500px; margin: 0 auto 24px; }
.ans { display: flex; align-items: center; gap: 20px; padding: 20px 28px; border-radius: 24px; background: var(--bg-2); border: 4px solid var(--gold); font-size: 52px; font-weight: 700; text-align: left; }
.ans b { flex: none; display: grid; place-items: center; width: 72px; height: 72px; border-radius: 50%; background: var(--gold); color: var(--ink); }
.race { list-style: none; margin: 0 auto 12px; padding: 0; display: grid; gap: 8px; align-content: start; min-height: 370px; width: min(calc(75 * var(--vw)), 1100px); font-size: 40px; font-weight: 700; }
.race li { display: grid; grid-template-columns: 56px 72px 1fr auto; align-items: center; text-align: left; padding: 4px 28px; height: 66px; border-radius: 18px; background: var(--bg-2); border: 3px solid var(--gold); }
.race i { font-style: normal; }
.race em { font-style: normal; color: var(--gold); }
.fz { margin: 16px 0 24px; }
.lights { display: flex; gap: 56px; justify-content: center; align-items: center; margin: 0 0 16px; }
.lamp { width: 250px; height: 250px; display: grid; place-items: center; align-content: center; color: #fff; border: 8px solid #fff9ec; transition: background 120ms; }
.lamp.go { background: #1e7a4f; border-radius: 50%; }
.lamp.stop { background: #d1343f; border-radius: 28px; }
.lamp svg { width: 110px; height: 110px; fill: #fff9ec; }
.lamp b { font-size: 64px; line-height: 1; }
.outs { margin: 0 0 8px; font-size: 44px; text-align: left; }
.race.small { min-height: 0; width: 760px; }
.locked { font-size: 52px; margin: 12px 0 0; }
.meter { width: min(calc(60 * var(--vw)), 900px); height: 28px; margin: 16px auto 0; border-radius: 999px; background: var(--bg-2); border: 3px solid var(--gold); overflow: hidden; }
.fill { height: 100%; background: var(--gold); border-radius: 999px; transition: width 400ms cubic-bezier(0.2, 0.7, 0.3, 1); }
.toss { padding-top: 24px; }
.nosound { margin: 0; font-size: 32px; color: #ffe9a8; }
.between { padding-top: 8px; }
.rulebig { font-size: 40px; max-width: 1300px; margin: 8px auto 0; text-wrap: balance; }
.final h2 { margin-bottom: 16px; }
.final > :deep(ol.board) { margin-top: 24px; }
.pop { animation: pop 500ms cubic-bezier(0.3, 1.5, 0.5, 1) both; }
@keyframes pop { from { transform: scale(0.6); opacity: 0; } to { transform: scale(1); opacity: 1; } }
.tally { display: flex; gap: 24px; justify-content: center; margin-top: 28px; font-size: 36px; }
.tally span { padding: 8px 20px; border-radius: 999px; background: var(--bg-2); border: 3px solid var(--gold); }
.tally .win { background: var(--gold); color: var(--ink); }
.lobby { display: grid; grid-template-columns: auto 1fr; gap: calc(5 * var(--vw)); align-items: center; margin-top: 8px; }
.qr { text-align: center; font-size: 44px; padding: 24px 40px; }
.qr h2 { color: var(--ink); }
.qr img { width: min(calc(48 * var(--vh)), 640px); background: #fff; border-radius: 16px; }
.qr h2 { margin: 0 0 12px; font-size: 52px; }
.qr p { margin: 12px 0 0; }
.players { display: flex; flex-wrap: wrap; gap: 12px; max-height: calc(34 * var(--vh)); overflow: hidden; }
.chip { background: var(--bg-2); border: 2px solid #3f8a76; border-radius: 999px; padding: 6px 20px; font-size: 34px; }
.chip.more { background: var(--gold); color: var(--ink); border-color: var(--gold); font-weight: 700; }
.chip i { font-style: normal; margin-right: 8px; }
.reveal { display: grid; grid-template-columns: 1fr 1.2fr; gap: 48px; align-items: start; }
.final { max-width: 1100px; margin: 0 auto; }
.floaters { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 2; }
.fl { position: absolute; bottom: -20px; display: grid; justify-items: center; animation: floatup 3.2s ease-out forwards; }
.fl b { font-size: 96px; line-height: 1; font-weight: 400; }
.fl small { font-size: 26px; background: var(--bg-2); border-radius: 999px; padding: 2px 14px; }
@keyframes floatup { from { transform: translateY(0); opacity: 1; } to { transform: translateY(-95vh); opacity: 0; } }
</style>
