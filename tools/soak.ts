// Soak test: `bun tools/soak.ts <server-pid> [minutes=15] [host=127.0.0.1:8320] [pin] [players=90] [stalled=5]`
// Plays every game over and over with N phones, some dropping and rejoining, some never reading. Samples the server's memory and CPU.
import net from 'node:net'
import { execSync } from 'node:child_process'
import { appendFileSync, writeFileSync } from 'node:fs'
const PID = process.argv[2]
const MIN = Number(process.argv[3] ?? 15)
const HOST = process.argv[4] ?? '127.0.0.1:8320'
const PIN = process.argv[5] ?? process.env.XMAS_PIN ?? ''
const N = Number(process.argv[6] ?? 90)
const STALLED = Number(process.argv[7] ?? 5)
const LOG = process.env.SOAK_LOG ?? '/tmp/xg-soak.csv'
const CHOICES: Record<string, number> = { headtail: 2, rps: 3, colors: 3, roulette: 3, majority: 2, christmas: 4, family: 4, kids: 4, bible: 4, odd: 4, carols: 4, newyear: 4, food: 4, verses: 4 }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const send = (ws: WebSocket, m: object) => ws.readyState === 1 && ws.send(JSON.stringify(m))

let full = 0, joins = 0, rejoins = 0, unexpected = 0, badMsgs = 0
let lat: number[] = []
let hostState: any = null
const host = new WebSocket(`ws://${HOST}/ws`)
host.onopen = () => send(host, { t: 'host', pin: PIN })
host.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.t === 'state') hostState = m }

function bot() {
  const b = { ws: null as unknown as WebSocket, token: null as string | null, expectClose: false, armed: false, sentAt: 0, light: 'go', cheat: Math.random() < 0.1 }
  const connect = () => {
    const ws = new WebSocket(`ws://${HOST}/ws`)
    b.ws = ws; b.expectClose = false
    ws.onopen = () => send(ws, { t: 'join', token: b.token })
    ws.onclose = () => { if (!b.expectClose) unexpected++ }
    ws.onmessage = (e) => {
      let m: any
      try { m = JSON.parse(String(e.data)) } catch { badMsgs++; return }
      if (m.t === 'joined') { b.token ? rejoins++ : joins++; b.token = m.token; return }
      if (m.t === 'full') { full++; return }
      if (m.t !== 'state') return
      b.light = m.light ?? b.light
      if (m.phase !== 'pick') { b.armed = false; return }
      if (b.armed || m.you?.pick !== null) { if (m.you?.pick != null && b.sentAt) { lat.push(performance.now() - b.sentAt); b.sentAt = 0 } return }
      b.armed = true // one action per pick phase
      if (m.game === 'taprace') { let k = 0; const iv = setInterval(() => { send(ws, { t: 'tap' }); if (++k >= 30) clearInterval(iv) }, 100); return }
      if (m.game === 'light') { let k = 0; const iv = setInterval(() => { if (b.light === 'go' || b.cheat) send(ws, { t: 'tap' }); if (++k >= 90) clearInterval(iv) }, 125); return }
      if (m.game === 'freeze') { setTimeout(() => send(ws, { t: 'tap' }), 4000 + Math.random() * 3000); return }
      setTimeout(() => { b.sentAt = performance.now(); send(ws, { t: 'pick', choice: Math.floor(Math.random() * (CHOICES[m.game] ?? 2)) }) }, Math.random() * 3000)
    }
  }
  connect()
  return { b, reconnect: connect }
}

// A phone whose radio stalled: completes the WebSocket handshake, joins, then never reads again.
function stalledPhone() {
  const [h, p] = HOST.split(':')
  const s = net.connect(Number(p), h, () => {
    s.write(`GET /ws HTTP/1.1\r\nHost: ${HOST}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${Buffer.from(String(Math.random())).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`)
    const body = Buffer.from(JSON.stringify({ t: 'join', token: null })), mask = Buffer.from([1, 2, 3, 4])
    s.write(Buffer.concat([Buffer.from([0x81, 0x80 | body.length]), mask, Buffer.from(body.map((c, i) => c ^ mask[i % 4]))]))
    s.pause()
  })
  s.on('error', () => {})
  return s
}

const rss = () => Number(execSync(`ps -o rss= -p ${PID}`).toString()) / 1024
const cpu = () => Number(execSync(`ps -o %cpu= -p ${PID}`).toString())
const fds = () => Number(execSync(`lsof -nP -p ${PID} 2>/dev/null | wc -l`).toString())

await sleep(500)
if (!hostState) { console.log('host login failed'); process.exit(1) }
send(host, { t: 'mode', auto: false }); send(host, { t: 'reset' }); await sleep(300)
const bots = Array.from({ length: N - STALLED }, bot)
const stalled = Array.from({ length: STALLED }, stalledPhone)
await sleep(3000)
console.log(`start: players=${hostState.count}/${hostState.max} joins=${joins} full=${full} stalled=${STALLED} server_rss=${rss().toFixed(1)}MB`)
writeFileSync(LOG, 'min,rss_mb,cpu_pct,fds,players,cycles,rounds,p50_ms,p99_ms,unexpected_closes,full,rejoins\n')

const sig = () => `${hostState?.phase}/${hostState?.game_no}/${hostState?.round}`
const nextAndWait = async () => { const before = sig(); send(host, { t: 'next' }); for (let i = 0; i < 30 && sig() === before; i++) await sleep(100) }
let cycles = 0, rounds = 0
const t0 = Date.now(), end = t0 + MIN * 60_000
const samples: { min: number; rss: number }[] = []
let allLat: number[] = []

const sampler = setInterval(() => {
  const l = [...lat].sort((a, b) => a - b); allLat.push(...lat); lat = []
  const q = (x: number) => Math.round(l[Math.min(l.length - 1, Math.floor(l.length * x))] ?? -1)
  const min = (Date.now() - t0) / 60_000
  const r = rss(); samples.push({ min, rss: r })
  const row = [min.toFixed(1), r.toFixed(1), cpu(), fds(), hostState?.count, cycles, rounds, q(0.5), q(0.99), unexpected, full, rejoins].join(',')
  appendFileSync(LOG, row + '\n'); console.log(row)
}, 15_000)
// Churn: every 20 s, 5 phones lose their connection and come back with their token 1-3 s later.
const churn = setInterval(() => {
  for (const x of [...bots].sort(() => Math.random() - 0.5).slice(0, 5)) {
    x.b.expectClose = true; x.b.ws.close()
    setTimeout(x.reconnect, 1000 + Math.random() * 2000)
  }
}, 20_000)

console.log('min,rss_mb,cpu_pct,fds,players,cycles,rounds,p50_ms,p99_ms,unexpected_closes,full,rejoins')
send(host, { t: 'next' }) // start
while (Date.now() < end) {
  const s = hostState
  if (s?.phase === 'final') { cycles++; send(host, { t: 'reset' }); await sleep(600); send(host, { t: 'next' }); await sleep(600) }
  else if (s?.phase === 'pick') {
    if (['taprace', 'freeze', 'light'].includes(s.game)) { for (let i = 0; i < 150 && hostState.phase === 'pick'; i++) await sleep(100) }
    else { await sleep(3500); await nextAndWait() }
    rounds++
  } else if (s?.phase === 'lobby') { send(host, { t: 'next' }); await sleep(600) }
  else if (s?.phase === 'toss' || s?.phase === 'reveal' || s?.phase === 'between' || s?.phase === 'spin') await nextAndWait()
  else await sleep(200)
}
clearInterval(sampler); clearInterval(churn)

// Verdicts use limits fixed before the run. Each prints the number it was judged on.
const sorted = [...allLat].sort((a, b) => a - b)
const p = (x: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * x))] ?? -1)
const warm = samples.filter((s) => s.min >= 2), late = samples.slice(-4)
const base = warm[0]?.rss ?? 0, last = Math.max(...late.map((s) => s.rss))
const check = (name: string, ok: boolean | null, detail: string) => console.log(`${ok === null ? 'NOT JUDGED' : ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`)
const longEnough = MIN >= 8 // a short run has no minute-2 baseline and no full playthrough, so those two checks say nothing
console.log(`\nran ${MIN} min: cycles=${cycles} rounds=${rounds} latency samples=${sorted.length}`)
check('at least 2 full playthroughs of all 17 games', longEnough ? cycles >= 2 : null, `cycles=${cycles}`)
check('pick->ack p99 <= 400 ms (two server ticks)', p(0.99) <= 400, `p50=${p(0.5)} p99=${p(0.99)} ms`)
check('server memory flat: last minute <= 1.25x the level at minute 2', longEnough ? last <= base * 1.25 : null, `minute2=${base.toFixed(1)}MB end=${last.toFixed(1)}MB`)
check('no phone dropped by the server', unexpected === 0, `unexpected closes=${unexpected}`)
check('no malformed server messages', badMsgs === 0, `bad=${badMsgs}`)
check('rejoin always gets the old slot (no "room full" after churn)', full === 0, `full=${full} rejoins=${rejoins}`)
bots.forEach((x) => { x.b.expectClose = true; x.b.ws.close() }); stalled.forEach((s) => s.destroy()); host.close()
process.exit(0)
