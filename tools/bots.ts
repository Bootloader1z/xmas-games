// Load test: `bun tools/bots.ts [players=120] [host=127.0.0.1:8080] [pin]`. Plays every game in the playlist.
const N = Number(process.argv[2] ?? 120)
const HOST = process.argv[3] ?? '127.0.0.1:8080'
const PIN = process.argv[4] ?? process.env.XMAS_PIN ?? ''
// Games with a pick. Every quiz has 4 answers. Tap games (taprace, freeze, light) have no choices: see below.
const CHOICES: Record<string, number> = { headtail: 2, rps: 3, colors: 3, roulette: 3, majority: 2, christmas: 4, family: 4, kids: 4, bible: 4, odd: 4, carols: 4, newyear: 4, food: 4, verses: 4 }
const open = (hello: object, onMsg: (m: any) => void) => {
  const ws = new WebSocket(`ws://${HOST}/ws`)
  ws.onopen = () => ws.send(JSON.stringify(hello))
  ws.onmessage = (e) => onMsg(JSON.parse(String(e.data)))
  return ws
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

let joined = 0, full = 0, cheaters = 0
const lat: number[] = []
let hostState: any = null
const host = open({ t: 'host', pin: PIN }, (m) => { if (m.t === 'state') hostState = m })
const sig = () => `${hostState?.phase}/${hostState?.game_no}/${hostState?.round}`
const next = () => host.send(JSON.stringify({ t: 'next' }))
// Presses Next, then waits for the server's snapshot to change (it flushes on a 200 ms tick), instead of guessing a delay.
const nextAndWait = async () => {
  const before = sig()
  next()
  for (let i = 0; i < 30 && sig() === before; i++) await sleep(100)
}

await sleep(500)
if (!hostState) { console.log('host login failed (wrong PIN, or locked out for 30 s)'); process.exit(1) }
host.send(JSON.stringify({ t: 'mode', auto: false }))
host.send(JSON.stringify({ t: 'reset' }))
await sleep(300)

const bots = Array.from({ length: N }, () => {
  let sentAt = 0, armed = '', light = 'go'
  const cheat = Math.random() < 0.1 // one bot in ten taps on red too, to prove the server puts it out
  const ws: WebSocket = open({ t: 'join', token: null }, (m) => {
    if (m.t === 'state') light = m.light ?? light
    if (m.t === 'joined') { joined++; if (cheat) cheaters++ }
    else if (m.t === 'full') full++
    else if (m.t === 'state' && m.phase === 'pick' && m.you?.pick === null && armed !== `${m.game_no}.${m.round}`) {
      armed = `${m.game_no}.${m.round}` // one pick per round
      const n = CHOICES[m.game] ?? 2
      if (m.game === 'taprace') { // ~10 taps a second for 3 s, like a fast thumb
        let k = 0
        const iv = setInterval(() => { ws.send(JSON.stringify({ t: 'tap' })); if (++k >= 30) clearInterval(iv) }, 100)
        return
      }
      if (m.game === 'light') { // ~8 taps a second while the light is green; cheats tap on red as well
        let k = 0
        const iv = setInterval(() => { if (light === 'go' || cheat) ws.send(JSON.stringify({ t: 'tap' })); if (++k >= 90) clearInterval(iv) }, 125)
        return
      }
      if (m.game === 'freeze') { setTimeout(() => ws.send(JSON.stringify({ t: 'tap' })), 4000 + Math.random() * 4000); return }
      setTimeout(() => {
        sentAt = performance.now() // timed at the moment the tap is sent
        ws.send(JSON.stringify({ t: 'pick', choice: Math.floor(Math.random() * n) }))
      }, Math.random() * 3000)
    } else if (m.t === 'state' && m.you?.pick != null && sentAt) {
      lat.push(performance.now() - sentAt); sentAt = 0
    }
  })
  return ws
})

await sleep(2500)
console.log(`joined=${joined} refused_full=${full} lobby_count=${hostState?.count} red_light_cheaters=${cheaters}`)
next() // start

// Drive by phase, not by timers: Next ends a pick, lands the draw, then moves on.
const seen: string[] = []
let guard = 0
while (hostState?.phase !== 'final' && guard++ < 400) {
  const s = hostState
  const key = `${s?.game}#${s?.game_no} r${s?.round}`
  if (s?.phase === 'pick') {
    const tapGame = ['taprace', 'freeze', 'light'].includes(s.game)
    if (tapGame) {
      // These run to the end of their own timer. left_ms in a snapshot goes stale (the server only sends on change), so wait for the phase to flip.
      let last = hostState
      for (let i = 0; i < 150 && hostState.phase === 'pick'; i++) { last = hostState; await sleep(100) }
      console.log(`${key}: picked=${last.picked}/${last.count}${s.game === 'light' ? ` out=${last.out}` : ''}`)
    } else {
      await sleep(3500) // quizzes and picks are all in by then
      console.log(`${key}: picked=${hostState.picked}/${hostState.count}`)
      await nextAndWait() // end pick -> toss (quizzes and Majority go straight to reveal)
    }
    if (hostState.phase === 'reveal') {
      console.log(`${key}: result=${hostState.result} tally=${hostState.tally} top=${hostState.top?.[0]?.name}/${hostState.top?.[0]?.score}`)
      seen.push(key)
    }
  } else if (s?.phase === 'toss') {
    await nextAndWait() // land the draw
    if (hostState.phase === 'reveal') {
      const top = hostState.top?.[0]
      console.log(`${key}: result=${hostState.result} tally=${hostState.tally} top=${top?.name}/${top?.score}`)
      seen.push(key)
    }
  } else if (s?.phase === 'reveal' || s?.phase === 'between' || s?.phase === 'spin') {
    await nextAndWait()
  } else await sleep(200)
}
console.log(`final: phase=${hostState?.phase} rounds_played=${seen.length} games=${[...new Set(seen.map((k) => k.split('#')[0]))].join(',')}`)
lat.sort((a, b) => a - b)
const p = (q: number) => Math.round(lat[Math.min(lat.length - 1, Math.floor(lat.length * q))] ?? -1)
console.log(`pick->ack samples=${lat.length} p50=${p(0.5)}ms p99=${p(0.99)}ms (tap sent -> confirmation received; server batches on a 200ms tick)`)
bots.forEach((b) => b.close()); host.close()
process.exit(0)
