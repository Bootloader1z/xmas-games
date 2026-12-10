import { test, expect } from '@playwright/test'
import { PIN } from './helpers'

// Last file on purpose: the lockout is room-wide, so it blocks the host login for 30 s.
test('5 wrong PINs lock the host login for 30 s, even for the right PIN, then it unlocks', async ({ baseURL }) => {
  const open = async () => {
    const ws = new WebSocket(baseURL!.replace('http', 'ws') + '/ws')
    const msgs: any[] = []
    ws.onmessage = (e) => msgs.push(JSON.parse(String(e.data)))
    await new Promise<void>((r) => (ws.onopen = () => r()))
    return { ws, msgs }
  }
  const a = await open()
  for (let i = 0; i < 5; i++) a.ws.send(JSON.stringify({ t: 'host', pin: '000000' }))
  await expect.poll(() => a.msgs.filter((m) => m.t === 'badpin').length).toBe(5)
  const b = await open()
  b.ws.send(JSON.stringify({ t: 'host', pin: PIN }))
  await expect.poll(() => b.msgs.map((m) => m.t)).toContain('locked')
  expect(b.msgs.map((m) => m.t)).not.toContain('state') // the right PIN was refused during the lock
  await new Promise((r) => setTimeout(r, 31_000))
  const c = await open()
  c.ws.send(JSON.stringify({ t: 'host', pin: PIN }))
  await expect.poll(() => c.msgs.map((m) => m.t)).toContain('state') // unlocked
  for (const x of [a, b, c]) x.ws.close()
})
