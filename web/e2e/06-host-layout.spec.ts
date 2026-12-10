import { test, expect } from '@playwright/test'
import { openHost, setup, TITLES } from './helpers'

test('host game picker: games are grouped in categories, in a grid, and only the list scrolls', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }) // a real phone screen, not the tall one other tests use
  const page = await ctx.newPage()
  page.on('dialog', (d) => d.accept())
  await page.goto('/host')
  await page.locator('#pin').fill(process.env.XG_PIN_UNUSED ?? (await import('./helpers')).PIN)
  await page.getByRole('button', { name: 'Open controls' }).click()
  await expect(page.locator('h1')).toContainText('players')

  const cats = await page.locator('.cat h3').evaluateAll((els) => els.map((e) => e.childNodes[0].textContent!.trim()))
  expect(cats).toEqual(['Luck', 'Reflex', 'Think', 'Christmas & New Year', 'Family', 'Bible'])
  expect(await page.locator('button.tile').count()).toBe(TITLES.length) // none lost, none doubled

  // Two columns: the first two tiles of a category sit side by side.
  const [a, b] = await page.locator('.cat').first().locator('button.tile').evaluateAll((els) => els.slice(0, 2).map((e) => e.getBoundingClientRect().top))
  expect(a).toBe(b)

  // The list scrolls inside its own box; the page is not stretched by it.
  const m = await page.locator('.scroll').evaluate((e) => ({ inner: e.scrollHeight, box: e.clientHeight, overflowY: getComputedStyle(e).overflowY }))
  expect(m.overflowY).toBe('auto')
  expect(m.inner, 'list should be taller than its box, otherwise nothing scrolls').toBeGreaterThan(m.box + 50)
  expect(m.box).toBeLessThanOrEqual(460)
  const before = await page.locator('.scroll').evaluate((e) => e.scrollTop)
  await page.locator('.scroll').hover() // Playwright may scroll the page to bring the list into view: measure the page only after this
  const pageBefore = await page.evaluate(() => window.scrollY)
  await page.mouse.wheel(0, 400)
  await expect.poll(() => page.locator('.scroll').evaluate((e) => e.scrollTop)).toBeGreaterThan(before)
  expect(await page.evaluate(() => window.scrollY), 'the wheel over the list also moved the whole page').toBe(pageBefore)

  // A tile in the last category is reachable and works from inside the scroller.
  const verses = page.getByRole('button', { name: /Name the Verse$/ })
  await verses.click()
  await expect(verses).toHaveAttribute('aria-pressed', 'false') // it started On, so the click turned it Off
  await expect(page.locator('.cat h3', { hasText: 'Bible' }).locator('.muted')).toHaveText('1/2')

  // Off tiles are told apart without color: the label says Off and the title is struck through.
  const off = page.locator('button.tile[aria-pressed="false"]').first()
  await expect(off.locator('.st')).toHaveText('✗ Off')
  expect(await off.locator('.nm').evaluate((e) => getComputedStyle(e).textDecorationLine)).toBe('line-through')
  await page.locator('.scroll').evaluate((e) => (e.scrollTop = e.scrollHeight))
  await page.locator('.games').screenshot({ path: '/tmp/xg-shots/host-grid-bottom.png' })
  await page.locator('.scroll').evaluate((e) => (e.scrollTop = 0))
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.locator('.games').screenshot({ path: '/tmp/xg-shots/host-grid-top.png' })
  await page.locator('.scroll').evaluate((e) => (e.scrollTop = 330))
  await page.locator('.games').screenshot({ path: '/tmp/xg-shots/host-grid-mid.png' })
  await ctx.close()
})

test('host game picker: the last game on cannot be switched off, and the counter shows it', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Bible Quiz')
  await expect(host.page.locator('.games h2 .muted')).toHaveText('1 of 17 on')
  await host.page.getByRole('button', { name: '✓ On: Bible Quiz' }).click()
  await expect(host.page.locator('.games h2 .muted')).toHaveText('1 of 17 on')
  await host.ctx.close()
})
