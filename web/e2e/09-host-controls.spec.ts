import { test, expect } from '@playwright/test'
import { newPhone, openHost, setup, startGame } from './helpers'

test('host sees join QR and every player, can remove one (who cannot rejoin), and can end the game', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  const a = await newPhone(browser)
  const b = await newPhone(browser)
  const h = host.page

  await expect(h.getByRole('button', { name: /^Players 2\/4/ })).toBeVisible() // live count on the button itself
  await h.getByRole('button', { name: /^Players/ }).click()
  await expect(h.getByRole('img', { name: 'QR code to join the game' })).toBeVisible()
  const list = h.getByRole('dialog', { name: 'Players' })
  await expect(list.getByText(a.name)).toBeVisible()
  await expect(list.getByText(b.name)).toBeVisible()

  await h.getByRole('button', { name: `Remove ${a.name}` }).click()
  await expect(list.getByText(a.name)).toHaveCount(0)
  await expect(a.page.getByRole('heading', { name: 'You were removed' })).toBeVisible()
  await a.page.reload() // the saved token is refused too
  await expect(a.page.getByRole('heading', { name: 'You were removed' })).toBeVisible()
  await expect(h.locator('h1')).toContainText('1 players')
  await h.keyboard.press('Escape') // the modal closes with Escape
  await expect(list).toBeHidden()

  await startGame(h)
  await h.getByRole('button', { name: 'End game' }).click()
  await expect(h.locator('h1')).toContainText('final')
  await expect(b.page.getByRole('heading', { name: 'Game over' })).toBeVisible()

  await h.getByRole('button', { name: 'Reset game' }).click() // a new game forgives the removed phone
  await expect(h.locator('h1')).toContainText('lobby')
  await a.page.reload()
  await expect(a.page.getByRole('heading', { name: "You're in!" })).toBeVisible()
  await Promise.all([host.ctx.close(), a.ctx.close(), b.ctx.close()])
})
