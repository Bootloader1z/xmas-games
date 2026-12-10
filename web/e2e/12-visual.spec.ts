import { test, expect } from '@playwright/test'
import { newPhone, openHost, PIN, setup, startGame } from './helpers'

// Visual regression for /tv and /host. Baselines live in e2e/12-visual.spec.ts-snapshots/ and are per OS and browser:
// regenerate with `bunx playwright test 12-visual --update-snapshots` after an intended design change, and review the diff.
// Reduced motion hides the snow and confetti; the footer year and the countdown are masked, everything else is compared.
const opts = (page: import('@playwright/test').Page) => ({ maxDiffPixelRatio: 0.01, animations: 'disabled' as const, mask: [page.locator('footer'), page.locator('[role=timer]')] })

async function hostAt(browser: import('@playwright/test').Browser, w: number, h: number) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  page.on('dialog', (d) => d.accept())
  await page.goto('/host')
  await page.locator('#pin').fill(PIN)
  await page.getByRole('button', { name: 'Open controls' }).click()
  await expect(page.locator('h1')).toContainText('players')
  return { ctx, page }
}

test('visual: /tv lobby (Wi-Fi slide, no players) at 1920x1080', async ({ browser }) => {
  const host = await hostAt(browser, 1024, 768)
  await setup(host.page, 'Head or Tail?')
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' })
  const tv = await ctx.newPage()
  await tv.goto('/tv')
  await expect(tv.locator('.qr img')).toBeVisible()
  await tv.waitForTimeout(500)
  await expect(tv).toHaveScreenshot('tv-lobby.png', opts(tv))
  await ctx.close(); await host.ctx.close()
})

test('visual: /host lobby at 1024x768 and in a phone portrait', async ({ browser }) => {
  const host = await hostAt(browser, 1024, 768)
  await setup(host.page, 'Head or Tail?')
  await expect(host.page).toHaveScreenshot('host-lobby-landscape.png', opts(host.page))
  const phoneHost = await hostAt(browser, 390, 844)
  await expect(phoneHost.page.getByRole('button', { name: 'Start game' })).toBeVisible()
  await expect(phoneHost.page).toHaveScreenshot('host-lobby-phone.png', { ...opts(phoneHost.page), fullPage: true })
  await phoneHost.ctx.close(); await host.ctx.close()
})

test('visual: /tv and /host during a Head or Tail round', async ({ browser }) => {
  const host = await hostAt(browser, 1024, 768)
  await setup(host.page, 'Head or Tail?')
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' })
  const tv = await ctx.newPage()
  await tv.goto('/tv')
  const phone = await newPhone(browser)
  await startGame(host.page)
  await expect(tv.locator('.locked b')).toHaveText('0')
  await tv.waitForTimeout(500)
  await expect(tv).toHaveScreenshot('tv-pick.png', opts(tv))
  await expect(host.page).toHaveScreenshot('host-pick.png', opts(host.page))
  await ctx.close(); await host.ctx.close(); await phone.ctx.close()
})
