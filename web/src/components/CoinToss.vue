<script setup lang="ts">
import Coin from './Coin.vue'
// `side` is the face that ends up on top. `spin` plays the throw; without it the coin sits landed.
// The throw lasts --toss (styles.css) and must equal TOSS in src/room.rs.
const props = defineProps<{ side: 0 | 1; spin?: boolean; size?: number }>()
const px = props.size ?? 220
</script>

<template>
  <div class="stage" :class="{ spin }" :style="{ '--s': px + 'px' }" role="img" :aria-label="spin ? 'Coin in the air' : side === 0 ? 'Head' : 'Tail'">
    <div class="arc" :class="{ spin }">
      <div class="coin" :class="[side === 0 ? 'h' : 't', { spin }]" aria-hidden="true">
        <div class="face"><Coin :side="0" :size="px" /></div>
        <div class="face back"><Coin :side="1" :size="px" /></div>
      </div>
    </div>
    <div class="shadow" :class="{ spin }" aria-hidden="true"></div>
  </div>
</template>

<style scoped>
.stage { position: relative; width: var(--s); height: var(--s); margin: 0 auto; }
/* Headroom for the flight, so the coin never covers the text above it. */
.stage.spin { margin-top: calc(var(--s) * 0.95); }
.arc { width: 100%; height: 100%; perspective: 900px; }
.coin { position: relative; width: 100%; height: 100%; transform-style: preserve-3d; }
/* The resting pose is the landed face, so reduced-motion users (animations off) still see the result. */
.coin.t { transform: rotateX(180deg); }
.face { position: absolute; inset: 0; backface-visibility: hidden; filter: drop-shadow(0 6px 0 rgb(0 0 0 / 0.22)); }
.face.back { transform: rotateX(180deg); }
.shadow { position: absolute; left: 14%; right: 14%; bottom: -9%; height: 10%; border-radius: 50%; background: rgb(0 0 0 / 0.35); filter: blur(5px); }

.arc.spin { animation: arc var(--toss) both; }
.coin.spin.h { animation: flip-h var(--toss) both; }
.coin.spin.t { animation: flip-t var(--toss) both; }
.shadow.spin { animation: shade var(--toss) both; }

/* Up fast and slowing, down gaining speed, then a small bounce. */
@keyframes arc {
  0% { transform: translateY(0) scale(1); animation-timing-function: cubic-bezier(0.2, 0.7, 0.3, 1); }
  45% { transform: translateY(calc(var(--s) * -0.85)) scale(1.15); animation-timing-function: cubic-bezier(0.6, 0, 0.9, 0.5); }
  78% { transform: translateY(0) scale(1); animation-timing-function: ease-out; }
  88% { transform: translateY(calc(var(--s) * -0.1)); animation-timing-function: ease-in; }
  100% { transform: translateY(0); }
}
/* Five full turns for Head, five and a half for Tail. Done spinning just after it lands. */
@keyframes flip-h {
  0% { transform: rotateX(0); animation-timing-function: cubic-bezier(0.25, 0.5, 0.35, 1); }
  84%, 100% { transform: rotateX(1800deg); }
}
@keyframes flip-t {
  0% { transform: rotateX(0); animation-timing-function: cubic-bezier(0.25, 0.5, 0.35, 1); }
  84%, 100% { transform: rotateX(1980deg); }
}
@keyframes shade {
  0%, 100% { transform: scale(1); opacity: 1; }
  45% { transform: scale(0.5); opacity: 0.35; }
  78% { transform: scale(1); opacity: 1; }
}
</style>
