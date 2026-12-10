import { test, expect } from '@playwright/test'
import { ANIM_MS, CLOCK_FROM, SPIN_MS, angleAt, soundPlan } from '../src/wheel'
import { newPhone, openHost, openTv, phase, setup } from './helpers'

test('wheel timeline: the pointer ends on the chosen game for every size, and the sound is built from the same curve', () => {
  for (let n = 2; n <= 17; n++) {
    for (let idx = 0; idx < n; idx++) {
      const deg = angleAt(ANIM_MS, n, idx) % 360
      const under = Math.floor((((360 - deg) % 360) / (360 / n)) % n)
      expect(under, `n=${n} idx=${idx}`).toBe(idx)
    }
  }
  const cues = soundPlan(17, 5)
  const at = cues.map((c) => c.at)
  expect(at, 'cues are in time order').toEqual([...at].sort((a, b) => a - b))
  expect(ANIM_MS).toBeLessThan(SPIN_MS) // the landing has time to show before the server moves on
  const ticks = cues.filter((c) => c.kind === 'tick')
  expect(ticks.length, 'a tick for every peg that passes').toBeGreaterThan(60)
  const gaps = ticks.slice(1).map((c, i) => c.at - ticks[i].at)
  expect(Math.min(...gaps), 'ticks never blur into a buzz').toBeGreaterThanOrEqual(28)
  expect(gaps.at(-1)!, 'the wheel is slowing at the end').toBeGreaterThan(gaps[3])
  const clocks = cues.filter((c) => c.kind === 'clock')
  expect(clocks.length, 'the clock ticks in the last second').toBeGreaterThanOrEqual(6)
  expect(clocks[0].at).toBe(CLOCK_FROM)
  expect(clocks.every((c, i) => i === 0 || (c.at > clocks[i - 1].at && c.v > (clocks[i - 1] as { v: number }).v)), 'faster and louder').toBe(true)
  expect(clocks.at(-1)!.at).toBeLessThan(ANIM_MS)
  expect(cues.filter((c) => c.kind === 'land')).toEqual([{ at: ANIM_MS, kind: 'land' }])
  expect(cues.some((c) => c.kind === 'riser')).toBe(true)
})

test('a game starts with the wheel: TV spins and plays sound, phones wait, then the rules screen shows the game it landed on', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  for (const t of ['Rock Paper Scissors', 'Primary Colors']) await host.page.getByRole('button', { name: new RegExp(`^✗ Off: ${t}$`) }).click()
  await expect(host.page.locator('button.tile[aria-pressed="true"]')).toHaveCount(3)
  await expect(host.page.getByRole('button', { name: /^Game order: Shuffled \+ wheel/ })).toBeVisible()
  const tv = await openTv(browser)
  await tv.page.addInitScript(() => { // count what the TV synthesizes: oscillators for ticks, thumps and the riser
    const w = window as unknown as { __osc: number }
    w.__osc = 0
    const make = AudioContext.prototype.createOscillator
    AudioContext.prototype.createOscillator = function (this: AudioContext) { w.__osc++; return make.call(this) }
  })
  await tv.page.reload()
  const phone = await newPhone(browser)
  await expect(tv.page.getByText('🔇 Click this screen once')).toHaveCount(0) // only shown during the wheel
  await tv.page.mouse.click(300, 300) // the one click that lets the browser play sound
  await host.page.getByRole('button', { name: 'Start game' }).click()
  await phase(host.page, 'spin')
  await expect(tv.page.locator('svg.wheel')).toBeVisible()
  await expect(tv.page.locator('svg.wheel .seg text')).toHaveCount(3)
  await expect(phone.page.getByText('Spinning the wheel…')).toBeVisible()
  await expect(tv.page.getByText('Click this screen once')).toHaveCount(0) // already unlocked
  const win = tv.page.locator('.win')
  await expect(win).toBeVisible({ timeout: 10_000 }) // the landing: ~7.4 s after the start
  const landed = (await win.textContent())!.trim()
  const osc = await tv.page.evaluate(() => (window as unknown as { __osc: number }).__osc)
  expect(osc, 'ticks, clock thumps and the riser were scheduled').toBeGreaterThan(30) // 3 games: ~18 pegs + 7 clock ticks with a thump each + riser + landing
  await phase(host.page, 'between') // the server moves on by itself after 8 s
  await expect(tv.page.locator('.between .q')).toHaveText(landed) // the rules screen is the game the wheel showed
  await Promise.all([host.ctx.close(), tv.ctx.close(), phone.ctx.close()])
})

test('the wheel can be skipped, and a TV that refreshes mid-spin picks up the same wheel', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  for (const t of ['Rock Paper Scissors', 'Primary Colors']) await host.page.getByRole('button', { name: new RegExp(`^✗ Off: ${t}$`) }).click()
  const tv = await openTv(browser)
  const phone = await newPhone(browser)
  await host.page.getByRole('button', { name: 'Start game' }).click()
  await phase(host.page, 'spin')
  await expect(host.page.getByRole('button', { name: 'Skip the wheel' })).toBeVisible()
  await tv.page.reload()
  await expect(tv.page.locator('svg.wheel')).toBeVisible()
  await host.page.getByRole('button', { name: 'Skip the wheel' }).click()
  await phase(host.page, 'between')
  await expect(tv.page.locator('.between .q')).toBeVisible()
  await Promise.all([host.ctx.close(), tv.ctx.close(), phone.ctx.close()])
})

test('with the wheel off, a game goes straight to its rules screen', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  for (const t of ['Rock Paper Scissors', 'Primary Colors']) await host.page.getByRole('button', { name: new RegExp(`^✗ Off: ${t}$`) }).click()
  const order = host.page.getByRole('button', { name: /^Game order:/ })
  await order.click(); await expect(order).toContainText('Fixed')
  await order.click(); await expect(order).toHaveText(/Shuffled(?! \+)/) // shuffled, wheel off
  const phone = await newPhone(browser)
  await host.page.getByRole('button', { name: 'Start game' }).click()
  await phase(host.page, 'between')
  await expect(phone.page.getByText('Spinning the wheel…')).toHaveCount(0)
  await Promise.all([host.ctx.close(), phone.ctx.close()])
})
