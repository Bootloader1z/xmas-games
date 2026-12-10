import { test, expect } from '@playwright/test'
import { newPhone, openHost, openTv, setup, PIN, TITLES } from './helpers'

test('TV lobby shows the .env title, the Wi-Fi QR, the Wi-Fi name and password, then the join QR', async ({ browser }) => {
  const tv = await openTv(browser)
  const p = tv.page
  await expect(p.locator('h1')).toHaveText('QA Games')
  await expect(p).toHaveTitle('QA Games')
  await expect(p.getByText('QA Wi-Fi')).toBeVisible()
  await expect(p.getByText('qa-pass')).toBeVisible()
  const qr = await p.request.get('/api/qr/wifi.svg')
  expect(qr.status()).toBe(200)
  expect(qr.headers()['content-type']).toContain('svg')
  expect(await p.locator('.qr img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(50)
  const host = await openHost(browser)
  await host.page.getByRole('button', { name: /^TV shows:/ }).click()
  await expect(p.getByRole('heading', { name: '2. Scan to play' })).toBeVisible()
  expect(await (await p.request.get('/api/qr/join.svg')).text()).toContain('<svg')
  await tv.ctx.close()
  await host.ctx.close()
})

test('the credit footer is on the TV, host and phone screens', async ({ browser }) => {
  const year = new Date().getFullYear()
  const credit = new RegExp(year > 2026 ? `Created by Matthew Laxamana @2026-${year}` : 'Created by Matthew Laxamana @2026')
  const tv = await openTv(browser)
  const host = await openHost(browser)
  const phone = await newPhone(browser)
  for (const p of [tv.page, host.page, phone.page]) await expect(p.locator('footer')).toHaveText(credit)
  await Promise.all([tv.ctx.close(), host.ctx.close(), phone.ctx.close()])
})

test('a phone joins with a generated name, and the TV and host count it', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const tv = await openTv(browser)
  const phone = await newPhone(browser)
  expect(phone.name).toMatch(/^\S+ \S+/)
  await expect(tv.page.locator('.chip', { hasText: phone.name })).toBeVisible()
  await expect(host.page.locator('h1')).toHaveText('1 players · lobby')
  await expect(tv.page.getByText('1 / 4 players')).toBeVisible()
  await Promise.all([tv.ctx.close(), host.ctx.close(), phone.ctx.close()])
})

test('the player cap is enforced: the 5th phone is told the room is full', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const phones = []
  for (let i = 0; i < 4; i++) phones.push(await newPhone(browser))
  await expect(host.page.locator('h1')).toHaveText('4 players · lobby')
  const ctx = await browser.newContext()
  const extra = await ctx.newPage()
  await extra.goto('/')
  await expect(extra.getByRole('heading', { name: 'Room is full' })).toBeVisible()
  await expect(host.page.locator('h1')).toHaveText('4 players · lobby') // the refused phone was not counted
  await ctx.close()
  for (const p of phones) await p.ctx.close()
  await host.ctx.close()
})

test('names are editable, trimmed to 16 characters, and a duplicate gets a number', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const a = await newPhone(browser)
  const b = await newPhone(browser)
  const rename = async (page: typeof a.page, name: string) => {
    await page.getByRole('button', { name: 'Edit name' }).click()
    await page.locator('#nm').fill(name)
    await page.getByRole('button', { name: 'Save' }).click()
  }
  await rename(a.page, 'Ate Joy')
  await expect(a.page.locator('.me .who strong')).toHaveText('Ate Joy')
  await rename(b.page, 'ate joy') // same name, different case
  await expect(b.page.locator('.me .who strong')).toHaveText('ate joy 2')
  await rename(a.page, 'A'.repeat(40))
  await expect(a.page.locator('.me .who strong')).toHaveText('A'.repeat(16))
  await a.ctx.close(); await b.ctx.close(); await host.ctx.close()
})

test('a player can change their picture, and the choice reaches the TV', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const tv = await openTv(browser)
  const phone = await newPhone(browser)
  await phone.page.getByRole('button', { name: 'Change my picture' }).click()
  await expect(phone.page.locator('.av2')).toHaveCount(20)
  const target = (await phone.page.locator('.av2').nth(7).textContent())!
  await phone.page.locator('.av2').nth(7).click()
  await expect(phone.page.locator('.me .av')).toHaveText(target)
  await expect(tv.page.locator('.chip', { hasText: phone.name }).locator('i')).toHaveText(target)
  await Promise.all([tv.ctx.close(), host.ctx.close(), phone.ctx.close()])
})

test('a phone that reloads rejoins as the same player', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const phone = await newPhone(browser)
  await phone.page.reload()
  await expect(phone.page.locator('.me .who strong')).toHaveText(phone.name)
  await expect(host.page.locator('h1')).toHaveText('1 players · lobby')
  await phone.ctx.close(); await host.ctx.close()
})

test('the host list has all 17 games, and the last game left on cannot be switched off', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Bible Quiz')
  const rows = host.page.locator('button.tile') // accessible name is "✓ On Title"; the visible text is split over two lines
  await expect(rows).toHaveCount(17)
  // The accessible name is the visible text (\"✓ On\" + title, or \"✓\" + title on small screens); aria-pressed carries the state.
  const names = await rows.evaluateAll((els) => els.map((e) => `${e.getAttribute('aria-pressed') === 'true' ? 'on' : 'off'}:${(e as HTMLElement).querySelector('.nm')!.textContent}`))
  expect([...names].sort()).toEqual(TITLES.map((t) => (t === 'Bible Quiz' ? 'on:' : 'off:') + t).sort()) // every game once, grouped by category so the order differs from TITLES
  await host.page.getByRole('button', { name: '✓ On Bible Quiz' }).click()
  await expect(host.page.getByRole('button', { name: '✓ On Bible Quiz' })).toBeVisible() // still on
  await host.ctx.close()
})

test('host login: a wrong PIN is refused, the right one works', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  await page.goto('/host')
  await page.locator('#pin').fill('000000')
  await page.getByRole('button', { name: 'Open controls' }).click()
  await expect(page.getByText('Wrong PIN. Try again.')).toBeVisible()
  await page.locator('#pin').fill(PIN)
  await page.getByRole('button', { name: 'Open controls' }).click()
  await expect(page.locator('h1')).toContainText('players')
  await ctx.close()
})
