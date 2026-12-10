import { test, expect } from '@playwright/test'
import { hostBtn, newPhone, openHost, openTv, PIN, phase, setup, startGame } from './helpers'

// A "phone" that is really a script: it can send anything, so these tests show what the server accepts from a hostile or broken client.
function raw(baseURL: string) {
  const ws = new WebSocket(baseURL.replace('http', 'ws') + '/ws')
  const msgs: any[] = []
  ws.onmessage = (e) => { try { msgs.push(JSON.parse(String(e.data))) } catch { /* not JSON */ } }
  const ready = new Promise<void>((r) => (ws.onopen = () => r()))
  const send = (m: unknown) => ws.send(typeof m === 'string' ? m : JSON.stringify(m))
  const last = () => [...msgs].reverse().find((m) => m.t === 'state')
  return { ws, msgs, ready, send, last }
}
const HOST_ACTIONS = [
  { t: 'next' }, { t: 'skip' }, { t: 'reset' }, { t: 'pause' }, { t: 'mode', auto: true }, { t: 'lang', lang: 'tl' }, { t: 'shuffle', on: false }, { t: 'wheel', on: false }, { t: 'end' },
  { t: 'slide', n: 1 }, ...['headtail', 'rps', 'colors', 'roulette', 'majority', 'taprace', 'light', 'freeze', 'odd', 'christmas', 'carols', 'newyear', 'food', 'family', 'kids', 'bible', 'verses'].map((g) => ({ t: 'toggle', game: g })),
]

test('a player (or a stranger) cannot run host actions, in the lobby or mid-round', async ({ browser, baseURL }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const phone = await newPhone(browser)
  const player = raw(baseURL!); await player.ready; player.send({ t: 'join', token: null })
  const stranger = raw(baseURL!); await stranger.ready // never says hello
  for (const m of HOST_ACTIONS) { player.send(m); stranger.send(m) }
  await host.page.waitForTimeout(800) // several 200 ms ticks
  await expect(host.page.locator('h1')).toContainText('· lobby') // `next` would have moved it on, `reset` would have kicked
  await expect(hostBtn(host.page, /^Mode: MANUAL/)).toBeVisible()
  await expect(hostBtn(host.page, /^Questions in: English/)).toBeVisible()
  await expect(hostBtn(host.page, /^Game order: Shuffled \+ wheel/)).toBeVisible()
  await expect(hostBtn(host.page, /^TV shows: Wi-Fi QR/)).toBeVisible()
  await expect(host.page.locator('button.tile[aria-pressed="true"]')).toHaveCount(1)
  await startGame(host.page)
  for (const m of HOST_ACTIONS) player.send(m)
  await host.page.waitForTimeout(800)
  await phase(host.page, 'pick') // `skip`, `next` and `reset` from a player did not touch the round
  await expect(host.page.getByRole('button', { name: 'Pause' })).toBeVisible() // not paused
  await phone.ctx.close(); await host.ctx.close()
  player.ws.close(); stranger.ws.close()
})

test('bad picks are ignored: out of range, negative, fractional, wrong type, or before the round', async ({ browser, baseURL }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const p = raw(baseURL!); await p.ready; p.send({ t: 'join', token: null })
  await expect.poll(() => p.last()?.you?.name).toBeTruthy()
  p.send({ t: 'pick', choice: 0 }) // lobby: no round yet
  await startGame(host.page)
  for (const choice of [2, 200, -1, 1.5, '1', null, 1e30]) p.send(`{"t":"pick","choice":${JSON.stringify(choice)}}`)
  p.send({ t: 'tap' }) // Head or Tail is not a tap game
  await host.page.waitForTimeout(700)
  expect(p.last().you.pick).toBeNull()
  expect(p.last().you.taps).toBe(0)
  p.send({ t: 'pick', choice: 1 }) // a valid pick still works after all that
  await expect.poll(() => p.last().you.pick).toBe(1)
  await host.ctx.close(); p.ws.close()
})

test('malformed, binary and huge messages do not crash the server or other players', async ({ browser, baseURL, request }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const phone = await newPhone(browser)
  const bad = raw(baseURL!); await bad.ready
  for (const m of ['', 'not json', '{', '[]', 'null', '{"t":"nope"}', '{"t":"join","token":42}', '{"t":"rename"}', '{"t":"pick","choice":"x"}', JSON.stringify({ t: 'rename', name: 'x'.repeat(2_000_000) }), '{"a":'.repeat(5000)]) bad.send(m)
  bad.ws.send(new Uint8Array([0, 255, 1, 2, 3]))
  await host.page.waitForTimeout(800)
  expect((await request.get('/api/info')).status()).toBe(200)
  await expect(phone.page.locator('.me .who strong')).toHaveText(phone.name) // the real phone is still connected and unchanged
  const fresh = await newPhone(browser) // new players can still join
  await expect(host.page.locator('h1')).toContainText('2 players')
  await Promise.all([phone.ctx.close(), fresh.ctx.close(), host.ctx.close()])
  bad.ws.close()
})

test('player names are shown as text: HTML and script in a name never run', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const tv = await openTv(browser)
  const phone = await newPhone(browser)
  const evil = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>'
  for (const p of [tv.page, host.page, phone.page]) {
    // The CSP blocks inline handlers, so the old flag can no longer trip. Count CSP violations as well: either one means injected script was attempted.
    await p.evaluate(() => { (window as any).__xss = 0; (window as any).__csp = 0; addEventListener('securitypolicyviolation', () => (window as any).__csp++) })
    // Canary: the same payload through innerHTML must trip a detector, or this test could never fail.
    await p.evaluate((h) => { const d = document.createElement('div'); d.id = 'canary'; document.body.append(d); d.innerHTML = h }, evil)
    await expect.poll(() => p.evaluate(() => (window as any).__xss + (window as any).__csp), { message: 'canary: the detector must see an injected onerror or a CSP block' }).toBeGreaterThan(0)
    await p.evaluate(() => { (window as any).__xss = 0; (window as any).__csp = 0; document.getElementById('canary')!.remove() })
  }
  await phone.page.getByRole('button', { name: 'Edit name' }).click()
  await phone.page.locator('#nm').fill(evil)
  await phone.page.getByRole('button', { name: 'Save' }).click()
  const shown = evil.slice(0, 16) // the server trims to 16 characters
  await expect(phone.page.locator('.me .who strong')).toHaveText(shown)
  await expect(tv.page.locator('.chip', { hasText: '<img src=x' })).toBeVisible() // visible as literal text
  await tv.page.waitForTimeout(500)
  for (const p of [tv.page, host.page, phone.page]) {
    expect(await p.evaluate(() => (window as any).__xss + (window as any).__csp)).toBe(0)
    expect(await p.locator('img[src="x"]').count()).toBe(0)
  }
  await Promise.all([tv.ctx.close(), phone.ctx.close(), host.ctx.close()])
})

test('the server never sends an answer early: no result and no answer index during a quiz round', async ({ browser, baseURL }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Christmas Trivia')
  const p = raw(baseURL!); await p.ready; p.send({ t: 'join', token: null })
  const tv = raw(baseURL!); await tv.ready; tv.send({ t: 'tv' })
  await expect.poll(() => p.last()?.you?.name).toBeTruthy()
  await startGame(host.page)
  await host.page.waitForTimeout(700)
  for (const [who, c] of [['phone', p], ['tv', tv]] as const) {
    const s = c.last()
    expect(s.phase, who).toBe('pick')
    expect(s.result, `${who}: result is sent during the pick`).toBeNull()
    expect(JSON.stringify(s.question), who).not.toContain('"c"')
    expect(JSON.stringify(s), who).not.toMatch(/"r":"/) // Bible reference
  }
  for (const m of [...p.msgs, ...tv.msgs]) expect(JSON.stringify(m)).not.toContain(PIN)
  await host.ctx.close(); p.ws.close(); tv.ws.close()
})

test('the public pages and API do not leak the host PIN', async ({ request }) => {
  for (const path of ['/api/info', '/', '/tv', '/host']) expect(await (await request.get(path)).text(), path).not.toContain(PIN)
})

test('static file paths cannot escape the web folder', async ({ request }) => {
  for (const path of ['/../Cargo.toml', '/..%2f..%2fCargo.toml', '/%2e%2e/%2e%2e/Cargo.toml', '/..\\Cargo.toml', '/assets/../../Cargo.toml', '/.env', '/%00']) {
    const r = await request.get(path, { maxRedirects: 0 })
    const body = await r.text()
    expect(body, path).not.toContain('[package]')
    expect(body, path).not.toContain('XMAS_PIN')
  }
})
