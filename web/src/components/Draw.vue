<script setup lang="ts">
// The server's draw, shown per game. `spin` plays the animation (lasts --toss, equal to TOSS in src/room.rs);
// without it the result sits landed. With animations off (reduced motion) it always shows the landed result.
import CoinToss from './CoinToss.vue'
import Opt from './Opt.vue'
import { COLORS, ROULETTE, ROULETTE_COLORS } from '../games'
const props = defineProps<{ game: string; result: number; spin?: boolean; size?: number }>()
const size = props.size ?? 200

const roulette = props.game === 'roulette'
const N = roulette ? ROULETTE.length : 3
const SPAN = 360 / N
const R = 46
const pt = (a: number, r = R): [number, number] => [50 + r * Math.sin((a * Math.PI) / 180), 50 - r * Math.cos((a * Math.PI) / 180)]
// Slice i spans [i*SPAN, (i+1)*SPAN] degrees clockwise from the top; its glyph sits at the middle.
// The glyph shape (circle, square, triangle) repeats the color, so the wheel reads without color vision.
const slices = Array.from({ length: N }, (_, i) => {
  const [x0, y0] = pt(i * SPAN)
  const [x1, y1] = pt((i + 1) * SPAN)
  const [gx, gy] = pt(i * SPAN + SPAN / 2, roulette ? 35 : 28)
  const kind = roulette ? ROULETTE[i] : i
  return { d: `M50 50 L${x0} ${y0} A${R} ${R} 0 0 1 ${x1} ${y1} Z`, gx, gy, kind, fill: (roulette ? ROULETTE_COLORS : COLORS)[kind] }
})
const u = roulette ? 3.6 : 8 // glyph half-size
const faceName = (r: number) => (roulette ? ['red', 'black', 'green'][ROULETTE[r]] : ['blue', 'yellow', 'red'][r])
// Rotating by -(middle of the result slice) puts it under the pointer at the top.
const rest = -(props.result * SPAN + SPAN / 2)
const end = 1800 + rest // five full turns, same final angle
</script>

<template>
  <CoinToss v-if="game === 'headtail'" :side="result as 0 | 1" :spin="spin" :size="size" />

  <div v-else-if="game === 'rps'" class="rps" :class="{ spin }" :style="{ width: size + 'px', height: size + 'px' }" role="img" :aria-label="spin ? 'The house is choosing' : 'House played ' + ['rock', 'paper', 'scissors'][result]">
    <div class="fist" aria-hidden="true"><Opt game="rps" :i="0" :size="size" /></div>
    <div class="shown" aria-hidden="true"><Opt game="rps" :i="result" :size="size" /></div>
  </div>

  <div v-else class="wheel" :class="{ spin }" :style="{ width: size + 'px', height: size + 'px', '--rest': rest + 'deg', '--end': end + 'deg' }" role="img" :aria-label="spin ? 'Wheel spinning' : 'Wheel stopped on ' + faceName(result)">
    <div class="ground" aria-hidden="true"></div>
    <svg class="disc" viewBox="0 0 100 100" aria-hidden="true" stroke="#14231e" stroke-width="3" stroke-linejoin="round">
      <path v-for="(s, i) in slices" :key="'p' + i" :d="s.d" :fill="s.fill" :stroke-width="roulette ? 1.5 : 3" />
      <circle v-if="roulette" cx="50" cy="50" r="46" fill="none" stroke="#fff9ec" stroke-width="2" />
      <template v-for="(s, i) in slices" :key="'g' + i">
        <circle v-if="s.kind === 0" :cx="s.gx" :cy="s.gy" :r="u" fill="#fff9ec" :stroke-width="roulette ? 0 : 3" />
        <rect v-else-if="s.kind === 1" :x="s.gx - u" :y="s.gy - u" :width="u * 2" :height="u * 2" fill="#fff9ec" :stroke-width="roulette ? 0 : 3" />
        <polygon v-else :points="`${s.gx},${s.gy - u * 1.1} ${s.gx + u * 1.1},${s.gy + u * 0.9} ${s.gx - u * 1.1},${s.gy + u * 0.9}`" fill="#fff9ec" :stroke-width="roulette ? 0 : 3" />
      </template>
    </svg>
    <svg class="ptr" viewBox="0 0 100 100" aria-hidden="true"><polygon points="41,-6 59,-6 50,13" fill="#f6c343" stroke="#14231e" stroke-width="4" stroke-linejoin="round" /></svg>
  </div>
</template>

<style scoped>
.rps { position: relative; margin: 0 auto; }
.rps > div { position: absolute; inset: 0; }
.fist { opacity: 0; }
/* Three shakes with a closed fist, then the real move pops in. */
.rps.spin .fist { animation: shake var(--toss) both; }
.rps.spin .shown { animation: show var(--toss) both; }
@keyframes shake {
  0% { opacity: 1; transform: translateY(0) rotate(0); }
  8%, 24%, 40% { transform: translateY(-14%) rotate(-8deg); }
  16%, 32%, 48% { transform: translateY(8%) rotate(6deg); }
  58% { opacity: 1; transform: translateY(0) rotate(0); }
  66%, 100% { opacity: 0; transform: translateY(0); }
}
@keyframes show {
  0%, 64% { opacity: 0; transform: scale(0.4); }
  78% { opacity: 1; transform: scale(1.18); }
  90%, 100% { opacity: 1; transform: scale(1); }
}

/* The shadow is its own still element behind the disc. A drop-shadow filter on the wrapper would re-blur the whole spinning disc every frame (30 fps on a weak TV). */
.wheel { position: relative; margin: 0 auto; }
.ground { position: absolute; inset: 2%; border-radius: 50%; box-shadow: 0 10px 14px rgb(0 0 0 / 0.35); }
.disc { position: relative; width: 100%; height: 100%; transform: rotate(var(--rest)); will-change: transform; }
.ptr { position: absolute; inset: 0; overflow: visible; }
.wheel.spin .disc { animation: spin var(--toss) cubic-bezier(0.12, 0.55, 0.1, 1) both; }
@keyframes spin { from { transform: rotate(0); } to { transform: rotate(var(--end)); } }
</style>
