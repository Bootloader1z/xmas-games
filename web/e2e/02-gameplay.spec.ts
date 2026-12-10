import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import { newPhone, openHost, openTv, setup, hostBtn, TITLES } from './helpers'

// Plays every game start to finish (all rounds, 3 phones) and saves a TV and phone screenshot per stage,
// so each screen can be reviewed. Run: SHOTS=/some/dir bunx playwright test 02-gameplay
const SHOTS = process.env.SHOTS ?? '/tmp/xg-shots'
fs.mkdirSync(SHOTS, { recursive: true })
const PHONE = { width: 390, height: 1110 }

const phaseOf = async (host: Page) => ((await host.locator('h1').textContent()) ?? '').split('·')[1]?.trim() ?? ''

/** One phone's move for the current round: tap games get taps, pick games get one pick. */
async function act(p: Page, i: number) {
  const tap = p.locator('.tapbtn')
  if (await tap.count()) {
    if (!(await tap.first().isEnabled())) return
    const cls = (await tap.first().getAttribute('class')) ?? ''
    if (cls.includes('stop') || cls.includes('isout')) return // Red Light: do not tap on red
    for (let k = 0; k < 3 + i; k++) await tap.first().click({ force: true }).catch(() => {})
    return
  }
  const opts = p.locator('.pickbtn:not([disabled])')
  const n = await opts.count()
  if (n) await opts.nth(i % n).click().catch(() => {})
}

TITLES.forEach((title, n) => {
  test(`gameplay ${String(n + 1).padStart(2, '0')}: ${title}`, async ({ browser }) => {
    const id = String(n + 1).padStart(2, '0')
    const host = await openHost(browser)
    await setup(host.page, title)
    const tv = await openTv(browser)
    const phones = [await newPhone(browser, PHONE), await newPhone(browser, PHONE), await newPhone(browser, PHONE)]
    const seen = new Set<string>()
    const shot = async (stage: string) => {
      await tv.page.screenshot({ path: `${SHOTS}/${id}-${stage}-tv.png` })
      await phones[0].page.screenshot({ path: `${SHOTS}/${id}-${stage}-ph.png` })
    }
    const overflow = async (stage: string) => {
      for (const [k, page] of [['tv', tv.page], ...phones.map((p, i) => [`ph${i}`, p.page] as const)] as const) {
        const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        expect(o, `${id} ${stage} ${k}: page is wider than the screen`).toBeLessThanOrEqual(0)
      }
      // The TV is not scrolled: the credit footer must sit fully inside 1080 px, with room for overscan.
      const { bottom, scroll } = await tv.page.evaluate(() => ({ bottom: document.querySelector('footer')!.getBoundingClientRect().bottom, scroll: document.documentElement.scrollHeight - innerHeight }))
      // 0.5 px allowance: fit() in Tv.vue works in whole pixels, and a 0.19 px overshoot was seen with the footer text 50 px inside the screen.
      expect.soft(bottom, `${id} ${stage} tv: footer bottom ${bottom.toFixed(2)}px is past the 1080px screen`).toBeLessThanOrEqual(1080.5)
      expect.soft(scroll, `${id} ${stage} tv: the page scrolls by ${scroll}px`).toBeLessThanOrEqual(0)
    }

    await hostBtn(host.page, 'Start game').click()
    for (let step = 0, rounds = 0; step < 40; step++) {
      await expect.poll(() => phaseOf(host.page), { timeout: 15_000 }).toMatch(/between|pick|toss|reveal|final/)
      const ph = await phaseOf(host.page)
      if (ph === 'final') break
      if (ph === 'between') {
        await expect(tv.page.getByText(title).first()).toBeVisible()
        await expect(phones[0].page.getByText(`Next: ${title}`)).toBeVisible()
        await shot('1-rules'); await overflow('rules')
        await hostBtn(host.page, 'Start this game').click()
        await expect.poll(() => phaseOf(host.page)).toBe('pick')
      } else if (ph === 'pick') {
        await expect(phones[0].page.locator('.pickbtn, .tapbtn').first()).toBeVisible()
        await Promise.all(phones.map((p, i) => act(p.page, i)))
        await tv.page.waitForTimeout(500)
        await shot(`2-pick${++rounds}`); await overflow('pick')
        await hostBtn(host.page, 'End round now').click()
        await expect.poll(() => phaseOf(host.page)).not.toBe('pick')
      } else if (ph === 'toss') {
        await tv.page.waitForTimeout(700)
        if (!seen.has('toss')) { seen.add('toss'); await shot('3-draw') }
        await hostBtn(host.page, 'Skip the animation').click()
        await expect.poll(() => phaseOf(host.page)).toBe('reveal')
      } else if (ph === 'reveal') {
        await tv.page.waitForTimeout(600)
        await expect(phones[0].page.locator('main section.card h1').first()).toBeVisible()
        await shot(`4-reveal${rounds}`); await overflow('reveal')
        await host.page.getByRole('button', { name: 'Next', exact: true }).click()
        await expect.poll(() => phaseOf(host.page)).not.toBe('reveal')
      }
    }
    expect(await phaseOf(host.page)).toBe('final')
    await tv.page.waitForTimeout(800)
    await expect(tv.page.getByText('And the winners are')).toBeVisible()
    await expect(phones[0].page.getByRole('heading', { name: 'Game over' })).toBeVisible()
    await shot('5-final'); await overflow('final')
    await Promise.all([host.ctx.close(), tv.ctx.close(), ...phones.map((p) => p.ctx.close())])
  })
})

test('lobby: both TV slides keep the credit footer on screen once the players are in', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const tv = await openTv(browser)
  const phones = [await newPhone(browser), await newPhone(browser), await newPhone(browser), await newPhone(browser)]
  for (const slide of [0, 1]) {
    if (slide) await host.page.getByRole('button', { name: /^TV shows:/ }).click()
    await expect(tv.page.locator('.qr img')).toBeVisible()
    await expect.poll(() => tv.page.evaluate(() => document.querySelector('footer')!.getBoundingClientRect().bottom), { timeout: 5000 }).toBeLessThanOrEqual(1080)
  }
  await Promise.all([host.ctx.close(), tv.ctx.close(), ...phones.map((p) => p.ctx.close())])
})
