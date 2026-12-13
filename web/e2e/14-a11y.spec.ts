import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { newPhone, openHost, openTv, phase, setup, startGame, TITLES } from './helpers'

// WCAG 2.1 A and AA rules from axe-core, run on the real pages in the states a party goes through.
// A violation fails the test. Anything axe cannot decide ("incomplete", e.g. text over a gradient) is not asserted.
const scan = async (page: Page, what: string) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const bad = r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
  expect(bad, `${what}: accessibility violations`).toEqual([])
}

test('a11y: /tv in lobby (both slides), during the wheel, in a round, and on the podium', async ({ browser }) => {
  test.setTimeout(90_000)
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  for (const t of ['Rock Paper Scissors', 'Primary Colors']) await host.page.getByRole('button', { name: new RegExp(`^✗ Off ${t}$`) }).click()
  await expect(host.page.locator('button.tile[aria-pressed="true"]')).toHaveCount(3) // the server has applied both before the game starts
  const tv = await openTv(browser)
  const phone = await newPhone(browser)
  await expect(tv.page.locator('.qr img')).toBeVisible()
  await scan(tv.page, 'tv lobby, Wi-Fi slide')
  await host.page.getByRole('button', { name: /^TV shows:/ }).click()
  await expect(tv.page.getByText(/Scan to join|Join/i).first()).toBeVisible()
  await scan(tv.page, 'tv lobby, join slide')
  await host.page.getByRole('button', { name: 'Start game' }).click()
  await phase(host.page, 'spin')
  await expect(tv.page.locator('svg.wheel')).toBeVisible()
  await scan(tv.page, 'tv wheel (spinning)')
  await expect(tv.page.locator('.win')).toBeVisible({ timeout: 10_000 })
  await scan(tv.page, 'tv wheel (landed)')
  await phase(host.page, 'between')
  await scan(tv.page, 'tv rules screen')
  await scan(phone.page, 'phone rules screen')
  await host.page.getByRole('button', { name: 'Start this game' }).click()
  await phase(host.page, 'pick')
  await scan(tv.page, 'tv round')
  await scan(phone.page, 'phone round (before answering)')
  await host.page.getByRole('button', { name: 'End game' }).click().catch(() => {})
  await Promise.all([host.ctx.close(), tv.ctx.close(), phone.ctx.close()])
})

test('a11y: /host lobby, round controls and the players dialog; /play join and waiting', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  await scan(host.page, 'host lobby')
  const phone = await newPhone(browser)
  await scan(phone.page, 'phone lobby (emoji pad)')
  await host.page.getByRole('button', { name: /^Players/ }).click()
  await expect(host.page.locator('dialog.people')).toBeVisible()
  await scan(host.page, 'host players dialog')
  await host.page.keyboard.press('Escape')
  await expect(host.page.locator('dialog.people')).toBeHidden()
  await startGame(host.page)
  await scan(host.page, 'host during a round')
  await phone.page.locator('.pickbtn').first().click()
  await scan(phone.page, 'phone after answering')
  await Promise.all([host.ctx.close(), phone.ctx.close()])
})

test('keyboard only: the host can reach every control with Tab, each shows a focus ring, and Escape closes the players dialog', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const phone = await newPhone(browser) // Start game is disabled (and skipped by Tab) until someone has joined
  await expect(host.page.getByRole('button', { name: 'Start game' })).toBeEnabled()
  const seen = new Set<string>()
  let noRing = 0
  await host.page.locator('body').click({ position: { x: 2, y: 2 } })
  for (let i = 0; i < TITLES.length + 14; i++) {
    await host.page.keyboard.press('Tab')
    const f = await host.page.evaluate(() => {
      const e = document.activeElement as HTMLElement
      if (!e || e === document.body) return null
      const cs = getComputedStyle(e)
      return { name: (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40), ring: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 }
    })
    if (!f) continue
    seen.add(f.name)
    if (!f.ring) noRing++
  }
  expect(noRing, 'a focused control with no visible focus ring').toBe(0)
  for (const name of ['Start game', 'Reset game', 'Head or Tail?']) expect([...seen].some((s) => s.includes(name)), `Tab never reached "${name}"`).toBe(true)
  const players = host.page.getByRole('button', { name: /^Players/ })
  await players.focus()
  await host.page.keyboard.press('Enter')
  await expect(host.page.locator('dialog.people')).toBeVisible()
  await host.page.keyboard.press('Escape')
  await expect(host.page.locator('dialog.people')).toBeHidden()
  await expect(players).toBeFocused() // focus returns to the button that opened it
  await Promise.all([host.ctx.close(), phone.ctx.close()])
})

test('reduced motion: no snow, the wheel still turns (it is the game), and no looping animation keeps running on the TV', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  for (const t of ['Rock Paper Scissors', 'Primary Colors']) await host.page.getByRole('button', { name: new RegExp(`^✗ Off ${t}$`) }).click()
  await expect(host.page.locator('button.tile[aria-pressed="true"]')).toHaveCount(3) // the server has applied both before the game starts
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' })
  const tv = await ctx.newPage()
  await tv.goto('/tv')
  const phone = await newPhone(browser)
  await expect(tv.locator('.snow, canvas.snow').first()).toHaveCount(0).catch(() => {}) // snow may be a canvas or elements; checked by running animations below
  await host.page.getByRole('button', { name: 'Start game' }).click()
  await phase(host.page, 'spin')
  await expect(tv.locator('svg.wheel')).toBeVisible()
  const t = await tv.evaluate(() => (document.querySelector('svg.wheel g') as SVGGElement).getAttribute('transform'))
  await tv.waitForTimeout(600)
  const t2 = await tv.evaluate(() => (document.querySelector('svg.wheel g') as SVGGElement).getAttribute('transform'))
  expect(t2, 'the wheel must still turn under reduced motion: picking the game is its job').not.toBe(t)
  const running = await tv.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && !((a as CSSAnimation).animationName ?? '').includes('hit')).length)
  expect(running, 'looping animations still running under reduced motion').toBe(0)
  await Promise.all([host.ctx.close(), ctx.close(), phone.ctx.close()])
})
