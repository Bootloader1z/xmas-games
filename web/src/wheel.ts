// The game wheel: where the pointer is at each moment, and when each sound cue plays. Pure functions, no DOM and no audio,
// so the screens, the sound engine and the tests all work from one timeline.

/** The server holds the Spin phase this long. Must equal SPIN in src/room.rs. */
export const SPIN_MS = 8000
/** The wheel stops this early, so the landing (highlight, hit, buzz) has a moment before the rules screen replaces it. */
export const ANIM_MS = 7400
export const TURNS = 6
/** The last second before the landing is where the tension builds. */
export const CLOCK_FROM = 6400
export const RISE_FROM = 5400

/** Fast start, long slow crawl. At 6.4 s the wheel has under one segment left to turn. */
export const eased = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3

/** Degrees clockwise the wheel turns in total, so that the middle of segment `idx` ends under the pointer at the top. */
export function finalAngle(n: number, idx: number) {
  return TURNS * 360 + ((360 - ((idx + 0.5) * 360) / n) % 360)
}

export const angleAt = (ms: number, n: number, idx: number) => finalAngle(n, idx) * eased(ms / ANIM_MS)

export type Cue =
  | { at: number; kind: 'tick'; v: number }
  | { at: number; kind: 'clock'; v: number; f: number }
  | { at: number; kind: 'riser'; dur: number }
  | { at: number; kind: 'land' }

/** Offsets (ms after CLOCK_FROM) of the clock ticks: they come faster and louder until the wheel stops. */
const CLOCK = [0, 220, 410, 570, 700, 800, 880]

/**
 * Every sound of one spin. A `tick` is the pointer passing a peg (found from the same curve the wheel turns on, so sound and
 * picture agree). The last second adds a riser, a rising clock tick with a low thump under each, then the landing hit.
 */
export function soundPlan(n: number, idx: number): Cue[] {
  const seg = 360 / n
  const total = finalAngle(n, idx)
  const cues: Cue[] = []
  let last = -1e9
  for (let k = 1; k * seg < total; k++) {
    const at = ANIM_MS * (1 - (1 - (k * seg) / total) ** (1 / 3))
    if (at - last < 28) continue // faster than 28 ms is a buzz, not separate ticks
    last = at
    cues.push({ at, kind: 'tick', v: 0.3 + 0.45 * (at / ANIM_MS) })
  }
  cues.push({ at: RISE_FROM, kind: 'riser', dur: ANIM_MS - RISE_FROM })
  CLOCK.forEach((o, i) => cues.push({ at: CLOCK_FROM + o, kind: 'clock', v: 0.5 + (0.5 * i) / (CLOCK.length - 1), f: 1500 + i * 180 }))
  cues.push({ at: ANIM_MS, kind: 'land' })
  return cues.sort((a, b) => a.at - b.at)
}
