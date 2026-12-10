<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { state } from '../store'
import { GAMES } from '../games'
import { ANIM_MS, CLOCK_FROM, SPIN_MS, angleAt, finalAngle } from '../wheel'
import { soundOn, startSound } from '../sound'
import Confetti from './Confetti.vue'

// The server already chose the game (`landing`). This only animates it, and plays the sound on the TV.
const props = defineProps<{ ids: string[]; landing: string }>()
const n = computed(() => props.ids.length)
const idx = computed(() => Math.max(0, props.ids.indexOf(props.landing)))
const seg = computed(() => 360 / n.value)
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches

const elapsed = ref(Math.max(0, SPIN_MS - (state.value?.left_ms ?? SPIN_MS)))
const angle = computed(() => (reduce ? finalAngle(n.value, idx.value) : angleAt(Math.min(elapsed.value, ANIM_MS), n.value, idx.value)))
const landed = computed(() => elapsed.value >= ANIM_MS)
const tense = computed(() => !reduce && elapsed.value >= CLOCK_FROM && !landed.value)
// The segment under the pointer right now, shown large above the wheel so the names can be read from across the room.
const under = computed(() => Math.floor((((360 - (angle.value % 360)) % 360) / seg.value) % n.value))
const title = (id: string) => GAMES[id]?.title ?? id
const nowTitle = computed(() => (landed.value ? title(props.landing) : title(props.ids[under.value] ?? props.landing)))

const R = 290
// Bigger type for fewer segments; with all 17 the wedge is only ~100 units wide near the hub, so 25 is the most that does not touch its neighbours.
const font = computed(() => (n.value <= 6 ? 31 : n.value <= 10 ? 28 : 25))
const pt = (deg: number, r = R) => `${(300 + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(300 - r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`
const FILLS = ['#b3202a', '#1e7a4f', '#c99a1f'] // red, green, gold: white text is >= 4.5:1 on the first two, ink on gold
const segs = computed(() =>
  props.ids.map((id, i) => {
    const a0 = i * seg.value, a1 = (i + 1) * seg.value
    const mid = (a0 + a1) / 2
    const name = title(id)
    // third colour only when the count is not a multiple of 3, so two neighbours never share a colour (17 = 2 + 3 * 5).
    const fill = FILLS[i % 2 === 0 && i === n.value - 1 && n.value % 2 === 1 ? 2 : i % 2]
    return { id, d: `M300 300 L${pt(a0)} A${R} ${R} 0 0 1 ${pt(a1)} Z`, fill, dark: fill === FILLS[2], mid, name, long: name.length * font.value * 0.62 > 205 }
  }),
)

let raf = 0, last = performance.now()
function frame(t: number) {
  if (!state.value?.paused) elapsed.value = Math.min(SPIN_MS, elapsed.value + (t - last))
  last = t
  raf = requestAnimationFrame(frame)
}
let snd: ReturnType<typeof startSound> = null
function sound() {
  if (reduce || snd || landed.value) return
  snd = startSound(n.value, idx.value, elapsed.value)
}
watch(soundOn, sound)
watch(() => state.value?.paused, (p) => snd?.pause(!!p))
onMounted(() => { raf = requestAnimationFrame(frame); sound() })
onUnmounted(() => { cancelAnimationFrame(raf); snd?.stop() })
</script>

<template>
  <div class="wheelbox" :class="{ tense, landed }">
    <p class="now" role="status" :aria-label="landed ? `The next game is ${nowTitle}` : 'The wheel is spinning'">
      <template v-if="landed">Next game: <b class="win">{{ nowTitle }}</b></template>
      <template v-else><span class="spinning">Spinning for the next game…</span><b class="cur" aria-hidden="true">{{ nowTitle }}</b></template>
    </p>
    <svg class="wheel" viewBox="-10 -56 620 666" overflow="visible" role="img" :aria-label="`Game wheel with ${n} games`">
      <g :transform="`rotate(${angle} 300 300)`">
        <g v-for="(s, i) in segs" :key="s.id" class="seg" :class="{ hit: landed && i === idx }">
          <path :d="s.d" :fill="s.fill" stroke="#fff9ec" stroke-width="3" />
          <text :transform="`rotate(${s.mid - 90} 300 300)`" x="376" y="300" dominant-baseline="central" :fill="s.dark ? '#14231e' : '#fff'" :font-size="font"
            :textLength="s.long ? 205 : undefined" lengthAdjust="spacingAndGlyphs">{{ s.name }}</text>
        </g>
        <circle v-for="(_, i) in segs" :key="'p' + i" r="5" :cx="pt(i * seg, R - 4).split(' ')[0]" :cy="pt(i * seg, R - 4).split(' ')[1]" fill="#fff9ec" />
      </g>
      <circle cx="300" cy="300" r="46" fill="#14231e" stroke="#f6c343" stroke-width="8" />
      <text x="300" y="300" text-anchor="middle" dominant-baseline="central" font-size="44" aria-hidden="true">🎄</text>
      <polygon points="258,-46 342,-46 300,14" fill="#fff9ec" stroke="#14231e" stroke-width="6" stroke-linejoin="round" /><!-- the tip stops at the rim: labels run out to it and a pointer on top would hide the landed game's name -->
    </svg>
    <Confetti v-if="landed" />
  </div>
</template>

<style scoped>
.wheelbox { display: grid; justify-items: center; gap: 14px; }
.now { margin: 0; font-size: 36px; display: grid; justify-items: center; align-content: center; gap: 2px; height: 120px; } /* fixed: the landing must not change the page height, the TV only re-fits on server messages */
.now .cur { font-size: 56px; color: #fff; line-height: 1.1; }
.now .win { font-size: 64px; line-height: 1.1; color: var(--gold); animation: hit 600ms cubic-bezier(0.3, 1.5, 0.5, 1) both; }
.wheel { width: min(56vh * 0.93, 700px); height: auto; aspect-ratio: 620 / 666; filter: drop-shadow(0 12px 24px rgb(0 0 0 / 0.45)); }
.wheel text { font-weight: 700; }
.landed .seg:not(.hit) { opacity: 0.4; transition: opacity 400ms; }
.seg.hit path { stroke: #f6c343; stroke-width: 9; }
.tense .wheel { animation: heartbeat 0.46s ease-in-out infinite; }
.tense .now .spinning { color: #ffd6d9; }
.tense::after { content: ''; position: fixed; inset: 0; pointer-events: none; z-index: 1; box-shadow: inset 0 0 160px 30px rgb(179 32 42 / 0.55); animation: vignette 0.46s ease-in-out infinite; }
@keyframes heartbeat { 0%, 100% { transform: scale(1); } 40% { transform: scale(1.025); } }
@keyframes vignette { 0%, 100% { opacity: 0.35; } 40% { opacity: 1; } }
@keyframes hit { from { transform: scale(0.5); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .tense .wheel, .tense::after { animation: none; } }
</style>
