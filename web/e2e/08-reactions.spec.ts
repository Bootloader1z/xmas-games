import { test, expect } from '@playwright/test'
import { newPhone, openHost, openTv, setup, startGame } from './helpers'

test('lobby reactions float up on the TV, only from the lobby, and only the listed emoji', async ({ browser, baseURL }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const tv = await openTv(browser)
  const a = await newPhone(browser)
  const b = await newPhone(browser)
  await expect(a.page.getByRole('heading', { name: /Habang naghihintay/ })).toBeVisible()

  await a.page.getByRole('button', { name: 'Send 🎉 to the TV' }).click()
  const floater = tv.page.locator('.fl', { hasText: '🎉' })
  await expect(floater).toBeVisible()
  await expect(floater).toContainText(a.name) // the TV says who sent it
  await expect(floater).toHaveCount(0, { timeout: 6000 }) // it removes itself, so a long wait never piles up elements

  // A script cannot push other text onto the TV, and a hold-down flood is capped.
  const ws = new WebSocket(baseURL!.replace('http', 'ws') + '/ws')
  await new Promise<void>((r) => (ws.onopen = () => r()))
  ws.send(JSON.stringify({ t: 'join', token: null }))
  for (let i = 0; i < 40; i++) ws.send(JSON.stringify({ t: 'react', emoji: i % 2 ? '<img src=x>' : '🎄' }))
  await tv.page.waitForTimeout(600)
  expect(await tv.page.locator('.fl').count()).toBeLessThanOrEqual(5) // 150 ms gap per player: at most 4 in 600 ms
  expect(await tv.page.locator('.fl img').count()).toBe(0)
  ws.close()

  // Once a game starts the pad is gone from the phones.
  await startGame(host.page)
  await expect(a.page.getByRole('button', { name: 'Send 🎉 to the TV' })).toHaveCount(0)
  await Promise.all([host.ctx.close(), tv.ctx.close(), a.ctx.close(), b.ctx.close()])
})
