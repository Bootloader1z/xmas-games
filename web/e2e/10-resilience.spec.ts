import { test, expect } from '@playwright/test'
import { endRound, hostBtn, newPhone, nextBtn, openHost, openTv, phase, points, setup, skipAnim, startGame } from './helpers'

const side = (p: { page: import('@playwright/test').Page }, name: 'HEAD' | 'TAIL') => p.page.locator('.pickbtn', { hasText: name })

test('1 host + 1 TV + 4 phones: a full game, the TV leaderboard matches every phone, then the winner is shown', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const tv = await openTv(browser)
  const phones = [await newPhone(browser), await newPhone(browser), await newPhone(browser), await newPhone(browser)]
  await expect(tv.page.getByText('4 / 4 players')).toBeVisible()
  await expect(tv.page.locator('.chip')).toHaveCount(4)
  await startGame(host.page)
  for (const round of [1, 2]) {
    await expect(tv.page.getByText(`Round ${round} of 2`)).toBeVisible()
    await side(phones[0], 'HEAD').click(); await side(phones[1], 'HEAD').click()
    await side(phones[2], 'TAIL').click(); await side(phones[3], 'TAIL').click()
    await expect(tv.page.locator('.locked b')).toHaveText('4')
    await endRound(host.page); await skipAnim(host.page); await phase(host.page, 'reveal')
    for (const p of phones) await expect(tv.page.locator('.board li', { hasText: p.name }).locator('.sc')).toHaveText(String(await points(p)))
    await nextBtn(host.page)
  }
  await phase(host.page, 'final')
  const scores = await Promise.all(phones.map(points))
  await expect(tv.page.locator('.podium .r1 .sc')).toHaveText(String(Math.max(...scores)))
  await expect(tv.page.getByText('And the winners are…')).toBeVisible()
  for (const p of phones) await expect(p.page.getByText('Game over')).toBeVisible()
  await Promise.all([host.ctx.close(), tv.ctx.close(), ...phones.map((p) => p.ctx.close())])
})

test('the TV recovers after a refresh mid-round and keeps showing the same round and locked-in count', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const tv = await openTv(browser)
  const a = await newPhone(browser)
  await startGame(host.page)
  await side(a, 'HEAD').click()
  await expect(tv.page.locator('.locked b')).toHaveText('1')
  await tv.page.reload()
  await expect(tv.page.getByText('Round 1 of 2')).toBeVisible()
  await expect(tv.page.locator('.locked b')).toHaveText('1')
  await expect(tv.page.getByText('Head or Tail?').first()).toBeVisible()
  await Promise.all([host.ctx.close(), tv.ctx.close(), a.ctx.close()])
})

test('the TV shows a reconnecting banner when its connection drops, then recovers', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  // setOffline does not close a WebSocket that is already open on localhost, so cut the socket through the page's own route.
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  const page = await ctx.newPage()
  let down = false
  const open: import('@playwright/test').WebSocketRoute[] = []
  await page.routeWebSocket(/\/ws$/, (ws) => {
    if (down) { ws.close(); return } // while the "network" is down every reconnect attempt is refused
    ws.connectToServer()
    open.push(ws)
  })
  await page.goto('/tv')
  await expect(page.locator('h1')).toBeVisible()
  await expect(page.getByText('Reconnecting to the game…')).toBeHidden()
  down = true
  for (const ws of open) await ws.close()
  await expect(page.getByText('Reconnecting to the game…')).toBeVisible({ timeout: 8_000 })
  down = false
  await expect(page.getByText('Reconnecting to the game…')).toBeHidden({ timeout: 8_000 })
  await expect(page.getByText('players', { exact: false }).first()).toBeVisible() // live state is flowing again
  await Promise.all([host.ctx.close(), ctx.close()])
})

test('a host who refreshes mid-game is back in control without typing the PIN again', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const a = await newPhone(browser)
  await startGame(host.page)
  await host.page.reload()
  await phase(host.page, 'pick')
  await expect(hostBtn(host.page, 'Pause')).toBeVisible()
  await hostBtn(host.page, 'Pause').click()
  await expect(a.page.getByText('Paused. Back in a moment.')).toBeVisible()
  await Promise.all([host.ctx.close(), a.ctx.close()])
})

test('the host disconnecting does not stop the round; a new host session picks it up', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const tv = await openTv(browser)
  const a = await newPhone(browser)
  await startGame(host.page)
  await side(a, 'HEAD').click()
  await host.ctx.close() // laptop lid closed
  await expect(tv.page.getByText('Round 1 of 2')).toBeVisible()
  await expect(a.page.getByText('Locked in: HEAD')).toBeVisible() // the phone is not kicked out
  const again = await openHost(browser) // the 10 s pick timer and the 3.2 s coin toss run out on their own while no host is there
  await expect(again.page.locator('h1')).toContainText('reveal', { timeout: 20_000 })
  await nextBtn(again.page)
  await expect(tv.page.getByText('Round 2 of 2')).toBeVisible()
  await Promise.all([again.ctx.close(), tv.ctx.close(), a.ctx.close()])
})

test('a late joiner mid-game lands in the current round, can pick, and is counted', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const tv = await openTv(browser)
  const early = await newPhone(browser)
  await startGame(host.page)
  const late = await newPhone(browser)
  await expect(tv.page.getByText('2 / 4 players')).toBeVisible()
  await expect(late.page.locator('.pickbtn').first()).toBeEnabled()
  await side(late, 'TAIL').click()
  await expect(tv.page.locator('.locked b')).toHaveText('1')
  await expect(late.page.getByText('Locked in: TAIL')).toBeVisible()
  await Promise.all([host.ctx.close(), tv.ctx.close(), early.ctx.close(), late.ctx.close()])
})

test('unknown paths serve the player page, never a stack trace or server error', async ({ request }) => {
  for (const path of ['/room/ABCD', '/join/0000', '/nope.js', '/api/nope']) {
    const r = await request.get(path)
    const body = await r.text()
    expect(body, path).not.toMatch(/panicked|RUST_BACKTRACE|stack backtrace|at .*\.rs:\d+/)
    expect([200, 404], path).toContain(r.status())
  }
})
