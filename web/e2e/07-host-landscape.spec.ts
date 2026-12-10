import { test, expect } from '@playwright/test'
import { PIN, TITLES } from './helpers'

// Phones held sideways, plus a tablet. In landscape the host page must fit one screen: no page scroll, and the game list should not need scrolling either.
const SIZES = [
  { name: 'iPhone SE landscape', w: 667, h: 375 },
  { name: 'iPhone 14 landscape', w: 844, h: 390 },
  { name: 'Pixel 7 landscape', w: 915, h: 412 },
  { name: 'iPad landscape', w: 1024, h: 768 },
]

for (const z of SIZES) {
  test(`host landscape ${z.name} ${z.w}x${z.h}: one screen, all ${TITLES.length} games reachable`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: z.w, height: z.h } })
    const page = await ctx.newPage()
    await page.goto('/host')
    await page.locator('#pin').fill(PIN)
    await page.getByRole('button', { name: 'Open controls' }).click()
    await expect(page.locator('h1')).toContainText('players')
    const m = await page.evaluate(() => {
      const list = document.querySelector('.scroll') as HTMLElement
      const left = document.querySelector('.left') as HTMLElement
      const tiles = [...document.querySelectorAll('button.tile')] as HTMLElement[]
      const r = list.getBoundingClientRect()
      return {
        pageOverflow: document.documentElement.scrollHeight - innerHeight,
        listOverflow: list.scrollHeight - list.clientHeight,
        leftOverflow: left.scrollHeight - left.clientHeight,
        tiles: tiles.length,
        tilesInsideBox: tiles.filter((t) => { const b = t.getBoundingClientRect(); return b.top >= r.top - 1 && b.bottom <= r.bottom + 1 }).length,
        smallest: Math.min(...tiles.map((t) => Math.min(t.getBoundingClientRect().height, t.getBoundingClientRect().width))),
        cols: getComputedStyle(document.querySelector('.cols')!).gridTemplateColumns.split(' ').length,
        textClipped: tiles.filter((t) => { const s = t.querySelector('.nm') as HTMLElement; return s.scrollWidth > s.clientWidth + 1 }).length,
      }
    })
    console.log(`LAYOUT ${z.name}: ${JSON.stringify(m)}`)
    expect(m.cols, 'controls left, games right').toBe(2)
    expect(m.pageOverflow, 'the page scrolls').toBeLessThanOrEqual(0)
    expect(m.tiles).toBe(TITLES.length)
    expect(m.smallest, 'a tile is smaller than 38 px').toBeGreaterThanOrEqual(38)
    expect(m.textClipped, 'game names cut off').toBe(0)
    // Every tile is either visible without scrolling, or the list scrolls: report which, and require the list to be fully visible on the larger screens.
    if (z.h >= 412) expect(m.listOverflow, `list needs ${m.listOverflow}px of scrolling`).toBeLessThanOrEqual(2)
    if (z.h >= 390) expect(m.leftOverflow, 'the left controls are cut off').toBeLessThanOrEqual(2)
    // The Start button and the last category are reachable.
    await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible()
    await page.locator('button.tile').last().scrollIntoViewIfNeeded()
    await expect(page.locator('button.tile').last()).toBeInViewport()
    await page.screenshot({ path: `/tmp/xg-shots/host-land-${z.w}x${z.h}.png` })
    await ctx.close()
  })
}

test('host portrait still stacks in one column (the landscape layout did not leak)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  await page.goto('/host')
  await page.locator('#pin').fill(PIN)
  await page.getByRole('button', { name: 'Open controls' }).click()
  await expect(page.locator('h1')).toContainText('players')
  const grid = await page.locator('.grid').first().evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length)
  expect(grid).toBe(2)
  const order = await page.evaluate(() => [...document.querySelectorAll('main section')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((s) => s.className.split(' ').find((c) => ['status', 'settings', 'games', 'mode'].includes(c))))
  expect(order).toEqual(['status', 'settings', 'games', 'mode'])
  await ctx.close()
})
