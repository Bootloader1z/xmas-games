import { test, expect } from '@playwright/test'
import { newPhone, openHost, PIN, setup } from './helpers'

// TV: 16:9 screens must not scroll and keep the footer on screen. Tablet and phone: no sideways scroll, controls inside the width.
const TVS = [{ w: 1920, h: 1080 }, { w: 1280, h: 720 }, { w: 3840, h: 2160 }]
const SMALL = [{ name: 'tablet portrait', w: 768, h: 1024 }, { name: 'tablet landscape', w: 1024, h: 768 }, { name: 'phone', w: 390, h: 844 }, { name: 'small phone', w: 360, h: 640 }]

for (const z of TVS) {
  test(`TV ${z.w}x${z.h}: lobby with 4 players (both slides) does not scroll and keeps the footer inside the screen`, async ({ browser }) => {
    const host = await openHost(browser)
    await setup(host.page, 'Head or Tail?')
    const phones = [await newPhone(browser), await newPhone(browser), await newPhone(browser), await newPhone(browser)]
    const ctx = await browser.newContext({ viewport: { width: z.w, height: z.h } })
    const tv = await ctx.newPage()
    await tv.goto('/tv')
    await expect(tv.locator('.chip')).toHaveCount(4)
    for (const slide of [0, 1]) {
      if (slide === 1) await host.page.getByRole('button', { name: /^TV shows:/ }).click()
      await expect(tv.locator('.qr img')).toBeVisible()
      await tv.waitForTimeout(400) // the fit routine runs 250 ms after each snapshot
      const m = await tv.evaluate(() => ({ bottom: document.querySelector('footer')!.getBoundingClientRect().bottom, scroll: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth, h: innerHeight }))
      expect(m.wide, `slide ${slide}: sideways scroll`).toBeLessThanOrEqual(0)
      expect(m.scroll, `slide ${slide}: the TV page scrolls`).toBeLessThanOrEqual(0)
      expect(m.bottom, `slide ${slide}: footer past the screen`).toBeLessThanOrEqual(m.h + 0.5)
    }
    await Promise.all([ctx.close(), host.ctx.close(), ...phones.map((p) => p.ctx.close())])
  })
}

for (const z of SMALL) {
  test(`${z.name} ${z.w}x${z.h}: player and host pages fit the width and their main buttons are on screen`, async ({ browser }) => {
    const setupHost = await openHost(browser) // Reset first: phones left by earlier tests keep their slots and would fill the 4-player cap
    await setup(setupHost.page, 'Head or Tail?')
    await setupHost.ctx.close()
    const phone = await newPhone(browser, { width: z.w, height: z.h })
    const over = (p: import('@playwright/test').Page) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(await over(phone.page), 'player page scrolls sideways').toBeLessThanOrEqual(0)
    await expect(phone.page.getByRole('button', { name: /Send 🎉/ })).toBeInViewport() // the emoji pad is reachable without scrolling
    const ctx = await browser.newContext({ viewport: { width: z.w, height: z.h } })
    const page = await ctx.newPage()
    await page.goto('/host')
    await page.locator('#pin').fill(PIN)
    await page.getByRole('button', { name: 'Open controls' }).click()
    await expect(page.locator('h1')).toContainText('players')
    expect(await over(page), 'host page scrolls sideways').toBeLessThanOrEqual(0)
    await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible()
    const small = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent && Math.min(b.getBoundingClientRect().height, b.getBoundingClientRect().width) < 38).map((b) => b.textContent?.trim()))
    expect(small, 'buttons smaller than 38 px').toEqual([])
    await Promise.all([ctx.close(), phone.ctx.close()])
  })
}
