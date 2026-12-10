import { test, expect } from '@playwright/test'
import { openHost, openTv, setup } from './helpers'

test('the TV follows a changed server address within 6 s: the join text and the QR image URL both update', async ({ browser }) => {
  const host = await openHost(browser)
  await setup(host.page, 'Head or Tail?')
  await host.page.getByRole('button', { name: /^TV shows:/ }).click() // slide 2: join QR + address
  const tv = await openTv(browser)
  let url = 'http://10.0.0.5'
  await tv.page.route('**/api/info', async (r) => {
    const real = await (await r.fetch()).json()
    await r.fulfill({ json: { ...real, url } })
  })
  await tv.page.reload()
  await expect(tv.page.getByText('http://10.0.0.5', { exact: true })).toBeVisible()
  const qr = tv.page.locator('img[alt="Game QR code"]')
  expect(await qr.getAttribute('src')).toContain(encodeURIComponent('http://10.0.0.5'))
  url = 'http://192.168.9.9' // the laptop moved to another network
  await expect(tv.page.getByText('http://192.168.9.9', { exact: true })).toBeVisible({ timeout: 6500 })
  expect(await qr.getAttribute('src')).toContain(encodeURIComponent('http://192.168.9.9'))
  await Promise.all([host.ctx.close(), tv.ctx.close()])
})
