import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

export const PIN = '424242'
export const TITLES = [
  'Head or Tail?', 'Rock Paper Scissors', 'Primary Colors', 'Color Roulette', 'Majority Rules', 'Tap Race', 'Red Light, Green Light',
  'Countdown Freeze', 'Odd One Out', 'Christmas Trivia', 'Christmas Carols', 'New Year Quiz', 'Noche Buena Quiz', 'Family Fun', 'Kids Easy',
  'Bible Quiz', 'Name the Verse',
]
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The question packs the server embeds, read from disk so tests check the UI against the source of truth. */
export function pack(name: string, lang: 'en' | 'tl'): { q: string; a: string[]; c: number; r?: string }[] {
  return JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../../packs/${name}.${lang}.json`), 'utf8'))
}

export interface Phone { ctx: BrowserContext; page: Page; name: string }

export async function newPhone(browser: Browser, size = { width: 390, height: 844 }): Promise<Phone> {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  await page.goto('/')
  const strong = page.locator('.me .who strong')
  await expect(strong).toBeVisible()
  return { ctx, page, name: (await strong.textContent())! }
}

export async function openTv(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  const page = await ctx.newPage()
  await page.goto('/tv')
  await expect(page.locator('h1')).toBeVisible()
  return { ctx, page }
}

export async function openHost(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 1600 } })
  const page = await ctx.newPage()
  page.on('dialog', (d) => d.accept()) // the Reset confirmation
  await page.goto('/host')
  await page.locator('#pin').fill(PIN)
  await page.getByRole('button', { name: 'Open controls' }).click()
  await expect(page.locator('h1')).toContainText('players')
  return { ctx, page }
}

export const phase = (host: Page, p: string) => expect(host.locator('h1')).toContainText(p)
const btn = (host: Page, name: string | RegExp) => host.getByRole('button', { name })

/** Back to a known room: lobby, scores 0, disconnected players gone, English, fixed manual mode, only `only` switched on. */
export async function setup(host: Page, only: string, lang: 'en' | 'tl' = 'en') {
  await btn(host, 'Reset game').click()
  await phase(host, 'lobby')
  const langBtn = btn(host, /^Questions in:/)
  if (!(await langBtn.textContent())!.includes(lang === 'en' ? 'English' : 'Tagalog')) await langBtn.click()
  // Game order lives on the server and survives Reset, so a test that switched it must not leak into the next one.
  const order = btn(host, /^Game order:/)
  for (let i = 0; i < 3 && !(await order.textContent())!.includes('+ wheel'); i++) { await order.click(); await host.waitForTimeout(150) } // Shuffled + wheel -> Fixed -> Shuffled -> back
  await expect(order).toContainText('Shuffled + wheel')
  const slide = btn(host, /^TV shows:/) // also kept by the server across Reset
  if (!(await slide.textContent())!.includes('Wi-Fi QR')) await slide.click()
  await expect(slide).toContainText('Wi-Fi QR')
  const mode = btn(host, /^Mode:/)
  if ((await mode.textContent())!.includes('AUTO')) await mode.click()
  // The On/Off word is hidden on landscape phones; aria-pressed still carries the state.
  const toggle = (t: string) => btn(host, new RegExp(`^(✓|✗)( On| Off)? ${esc(t)}$`))
  const on = async (t: string) => (await toggle(t).getAttribute('aria-pressed')) === 'true'
  if (!(await on(only))) await toggle(only).click()
  for (const t of TITLES) if (t !== only && (await on(t))) await toggle(t).click()
  // Check the wanted game by name too: a bare count of 1 can be true on the stale page, before the server's update lands.
  await expect(toggle(only)).toHaveAttribute('aria-pressed', 'true')
  await expect(host.locator('button.tile[aria-pressed="true"]')).toHaveCount(1)
}

export async function startGame(host: Page) {
  await btn(host, 'Start game').click()
  await phase(host, 'between')
  await btn(host, 'Start this game').click()
  await phase(host, 'pick')
}
export const endRound = async (host: Page) => btn(host, 'End round now').click()
export const skipAnim = async (host: Page) => btn(host, 'Skip the animation').click()
export const nextBtn = async (host: Page) => host.getByRole('button', { name: 'Next', exact: true }).click() // not the "Mode: ... press Next" button
export const hostBtn = btn

export const points = async (p: Phone) => Number(/(\d+) points/.exec((await p.page.locator('.me .muted').textContent())!)![1])
export const result = (p: Phone) => p.page.locator('main section.card h1').first()
