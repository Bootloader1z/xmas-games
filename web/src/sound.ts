import { ref } from 'vue'
import { soundPlan, type Cue } from './wheel'

// All sound is synthesized here (no audio files, no internet). Only the TV plays it; browsers need one click or key press first.
type Ctx = BaseAudioContext
const noise = (c: Ctx, secs: number) => {
  const b = c.createBuffer(1, Math.ceil(c.sampleRate * secs), c.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return b
}

function tick(c: Ctx, out: AudioNode, t: number, v: number, f = 1900) {
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = 'triangle'
  o.frequency.setValueAtTime(f, t)
  o.frequency.exponentialRampToValueAtTime(f * 0.5, t + 0.03)
  g.gain.setValueAtTime(v, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045)
  o.connect(g).connect(out)
  o.start(t)
  o.stop(t + 0.06)
}

function thump(c: Ctx, out: AudioNode, t: number, v: number, f: number, len: number) {
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = 'sine'
  o.frequency.setValueAtTime(f, t)
  o.frequency.exponentialRampToValueAtTime(f * 0.45, t + len)
  g.gain.setValueAtTime(v, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  o.connect(g).connect(out)
  o.start(t)
  o.stop(t + len + 0.02)
}

function riser(c: Ctx, out: AudioNode, t: number, secs: number) {
  const src = c.createBufferSource()
  src.buffer = noise(c, secs)
  const f = c.createBiquadFilter()
  f.type = 'bandpass'
  f.Q.value = 3
  f.frequency.setValueAtTime(300, t)
  f.frequency.exponentialRampToValueAtTime(5200, t + secs)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(0.55, t + secs)
  src.connect(f).connect(g).connect(out)
  src.start(t)
  src.stop(t + secs)
  const o = c.createOscillator() // a pitch climbing under the noise
  const og = c.createGain()
  o.type = 'sawtooth'
  o.frequency.setValueAtTime(110, t)
  o.frequency.exponentialRampToValueAtTime(660, t + secs)
  og.gain.setValueAtTime(0.0001, t)
  og.gain.linearRampToValueAtTime(0.12, t + secs)
  o.connect(og).connect(out)
  o.start(t)
  o.stop(t + secs)
}

function land(c: Ctx, out: AudioNode, t: number) {
  thump(c, out, t, 1, 90, 0.7)
  const src = c.createBufferSource()
  src.buffer = noise(c, 1.4)
  const hp = c.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = 2800
  const g = c.createGain()
  g.gain.setValueAtTime(0.55, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3)
  src.connect(hp).connect(g).connect(out)
  src.start(t)
  src.stop(t + 1.4)
  for (const f of [523.25, 659.25, 783.99]) { // C major, a short bright stab
    const o = c.createOscillator()
    const og = c.createGain()
    o.type = 'triangle'
    o.frequency.value = f
    og.gain.setValueAtTime(0.22, t)
    og.gain.exponentialRampToValueAtTime(0.0001, t + 1)
    o.connect(og).connect(out)
    o.start(t)
    o.stop(t + 1.05)
  }
}

/** Schedules every cue at or after `fromMs` so that `fromMs` lands on audio time `t0`. */
export function play(c: Ctx, out: AudioNode, cues: Cue[], fromMs: number, t0: number) {
  for (const q of cues) {
    if (q.at < fromMs && !(q.kind === 'riser' && fromMs < q.at + 200)) continue
    const t = t0 + Math.max(0, q.at - fromMs) / 1000
    if (q.kind === 'tick') tick(c, out, t, q.v)
    else if (q.kind === 'clock') { tick(c, out, t, q.v, q.f); thump(c, out, t, q.v * 0.9, 70, 0.16) }
    else if (q.kind === 'riser') riser(c, out, t, q.dur / 1000 - Math.max(0, fromMs - q.at) / 1000)
    else land(c, out, t)
  }
}

/** The shared output: a limiter so the loudest moment cannot clip, then one volume knob. */
function bus(c: Ctx, volume = 0.8) {
  const comp = c.createDynamicsCompressor()
  comp.threshold.value = -10
  comp.knee.value = 6
  comp.ratio.value = 12
  comp.attack.value = 0.002
  comp.release.value = 0.12
  const master = c.createGain()
  master.gain.value = volume
  comp.connect(master).connect(c.destination)
  return { input: comp, master }
}

let ctx: AudioContext | null = null
/** True once a click or key press has let the page make sound. */
export const soundOn = ref(false)

export function unlock() {
  ctx ??= new AudioContext()
  ctx.resume().then(() => { soundOn.value = ctx!.state === 'running' }).catch(() => {})
}

/** Starts the wheel's sound mid-way (`fromMs`) and returns a handle to pause, resume or cut it. Silent if the browser has not unlocked sound yet. */
export function startSound(n: number, idx: number, fromMs: number) {
  if (!ctx || ctx.state !== 'running') return null
  const c = ctx
  const b = bus(c)
  play(c, b.input, soundPlan(n, idx), fromMs, c.currentTime + 0.05)
  return {
    pause: (p: boolean) => (p ? c.suspend() : c.resume()),
    stop: () => {
      b.master.gain.setTargetAtTime(0, c.currentTime, 0.03) // a skipped wheel fades out instead of clicking off
      setTimeout(() => b.master.disconnect(), 400)
      if (c.state === 'suspended') c.resume()
    },
  }
}
