import { computed, ref } from 'vue'

export interface Row { name: string; emoji: string; score?: number; gain?: number }
export interface You { name: string; emoji: string; score: number; rank: number; pick: number | null; gain: number; correct: boolean | null; tie: boolean; taps: number; ms: number | null; out: boolean }
export interface State {
  t: 'state'
  phase: 'lobby' | 'spin' | 'pick' | 'toss' | 'reveal' | 'between' | 'final'
  round: number
  rounds: number
  game: string | null // in 'between' this is the upcoming game
  game_no: number
  games: number
  left_ms: number | null
  auto: boolean
  slide: number
  count: number
  max: number
  result: number | null
  top?: Row[]
  picked?: number
  tally?: number[]
  limit_ms: number
  lang: 'en' | 'tl'
  paused: boolean
  shuffle: boolean
  wheel_on: boolean
  /** During `spin`: the games on the wheel (sorted, so the order they will be played in is not given away). `game` is where it lands. */
  wheel?: string[]
  light: 'go' | 'stop' | null // Red Light Green Light
  out: number // players out in the current Red Light round
  target_ms: number | null // Countdown Freeze: when the hidden clock reaches zero
  race?: { name: string; emoji: string; taps: number }[] // Tap Race: live top 5, TV only
  catalog?: { id: string; on: boolean }[] // lobby: which games the host has switched on
  /** Quiz and Majority Rules text. `r` (a Bible reference) only arrives with the reveal. */
  question?: { q: string; a: string[]; r?: string | null } | null
  players?: Row[]
  /** Host only: every player with the id the kick button needs. */
  roster?: { id: number; name: string; emoji: string; score: number; online: boolean }[]
  you?: You
}

export const state = ref<State | null>(null)
export const online = ref(false)
export const full = ref(false)
export const badPin = ref(false)
export const locked = ref(false)
export const kicked = ref(false)
/** Pictures a player can choose from. Sent once by the server in `joined`. */
export const avatars = ref<string[]>([])
/** Emoji a waiting player may throw onto the TV. Sent once by the server in `joined`. */
export const reactions = ref<string[]>([])
/** Event name from the server (XMAS_TITLE). The default shows until /api/info answers. */
export const title = ref('Party Games')

const deadline = ref(0)
const now = ref(performance.now())
// A paused room stops the local countdown too, otherwise the TV and phones keep counting while the server clock is stopped.
setInterval(() => { if (!state.value?.paused) now.value = performance.now() }, 100)
export const leftMs = computed(() => (state.value?.left_ms == null ? null : Math.max(0, deadline.value - now.value)))
export const secondsLeft = computed(() =>
  state.value?.left_ms == null ? null : Math.max(0, Math.ceil((deadline.value - now.value) / 1000)),
)

let ws: WebSocket | null = null

export function send(m: object) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m))
}

/** Opens the socket, sends `hello` on every (re)connect, and reconnects after drops. */
export function connect(hello: () => object, onMsg?: (m: any) => void) {
  fetch('/api/info').then((r) => r.json()).then((i) => (document.title = title.value = i.title)).catch(() => {})
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
    ws.onopen = () => {
      online.value = true
      const h: any = hello()
      // A blank PIN is a wrong guess that counts toward the lockout; wait for the user to type one.
      if (!(h.t === 'host' && !h.pin)) send(h)
    }
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.t === 'state') {
        state.value = m
        now.value = performance.now()
        deadline.value = now.value + (m.left_ms ?? 0)
      } else if (m.t === 'full') full.value = true
      else if (m.t === 'badpin') badPin.value = true
      else if (m.t === 'locked') locked.value = true
      else if (m.t === 'kicked') kicked.value = true
      onMsg?.(m)
    }
    ws.onclose = () => {
      online.value = false
      setTimeout(open, 1000)
    }
  }
  open()
  // Keeps Wi-Fi power-save and proxies from dropping an idle phone.
  setInterval(() => send({ t: 'ping' }), 20000)
}
