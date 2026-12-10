import { test, expect } from '@playwright/test'
import { endRound, newPhone, openHost, openTv, phase, setup, startGame } from './helpers'

// Frame pacing of the TV during each animated draw. Gate: no frame gap over 100 ms (a visible stall) and a median under 50 ms (>= 20 fps).
// Thresholds come from the earlier baseline: max gap 67 ms at CPU x6 in headless Chromium, which has no GPU.
// CPU is throttled to imitate a weak TV box, and headless Chromium has no GPU, so absolute numbers are pessimistic. Compare before/after only.
const RATE = Number(process.env.XG_CPU ?? 6)
// A/B on the commit before the wheel showed the same specs failing 1 to 3 times out of 4 on a shared laptop: the 50 ms median sits on the limit. Two retries keep a real regression red (it fails 3 times in a row) without flaking on load.
test.describe.configure({ retries: 2 })

for (const game of ['Head or Tail?', 'Rock Paper Scissors', 'Primary Colors', 'Color Roulette']) {
  test(`PERF ${game}: frame gaps on the TV during the spin (CPU x${RATE})`, async ({ browser }) => {
    const host = await openHost(browser)
    await setup(host.page, game)
    const tv = await openTv(browser)
    const phone = await newPhone(browser)
    const cdp = await tv.ctx.newCDPSession(tv.page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE })
    await startGame(host.page)
    await phone.page.locator('.pickbtn').first().click()
    await tv.page.evaluate(() => {
      const w = window as any
      w.__gaps = []; w.__stop = false
      let last = performance.now()
      const loop = (t: number) => { w.__gaps.push(t - last); last = t; if (!w.__stop) requestAnimationFrame(loop) }
      requestAnimationFrame(loop)
    })
    await endRound(host.page)
    await phase(host.page, 'toss')
    await tv.page.waitForTimeout(3600) // the whole 3.2 s spin
    const gaps: number[] = await tv.page.evaluate(() => { (window as any).__stop = true; return (window as any).__gaps.slice(1) })
    const s = [...gaps].sort((a, b) => a - b)
    const q = (p: number) => s[Math.min(s.length - 1, Math.floor(s.length * p))]
    console.log(`PERF ${game} cpu x${RATE}: frames=${gaps.length} p50=${q(0.5).toFixed(1)}ms p95=${q(0.95).toFixed(1)}ms max=${s[s.length - 1].toFixed(1)}ms over50ms=${gaps.filter((g) => g > 50).length} over100ms=${gaps.filter((g) => g > 100).length}`)
    expect(gaps.length, 'too few frames recorded to judge').toBeGreaterThan(40)
    expect(gaps.filter((g) => g > 100).length, `${game}: frames stalled over 100 ms`).toBe(0)
    expect(q(0.5), `${game}: median frame gap`).toBeLessThan(50)
    await Promise.all([host.ctx.close(), tv.ctx.close(), phone.ctx.close()])
  })
}

test('PERF page weight and load: TV and phone pages are small and ready fast', async ({ browser, request }) => {
  const out: string[] = []
  for (const path of ['/tv', '/']) {
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    let bytes = 0
    page.on('response', async (r) => { bytes += Number((await r.allHeaders())['content-length'] ?? 0) })
    const t0 = Date.now()
    await page.goto(path, { waitUntil: 'load' })
    await page.locator('footer').waitFor()
    const ms = Date.now() - t0
    await page.waitForTimeout(300)
    out.push(`${path} ready=${ms}ms transferred=${(bytes / 1024).toFixed(0)}KB`)
    expect(ms, `${path} took too long to show the footer`).toBeLessThan(3000)
    expect(bytes, `${path} is heavier than 1 MB`).toBeLessThan(1024 * 1024)
    await ctx.close()
  }
  console.log('PERF ' + out.join(' | '))
})
